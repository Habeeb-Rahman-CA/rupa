import { Injectable, inject } from '@angular/core';
import { AiConsentService } from './ai-consent.service';
import { Category } from '../../core/models/domain.models';
import { DEFAULT_EXTRACTION_PROMPT, buildCategoryAwarePrompt } from './prompts';
import { TIMEOUTS } from '../time/timeouts';
import { AiFailoverService, AiTarget } from './ai-failover.service';
import {
  GeminiResponsePayload,
  extractGeminiText,
  geminiEndpoint,
  geminiHeaders,
  toGeminiBillPayload,
} from './gemini-api';

export interface ExtractionResult {
  title: string | null;
  total_amount: string | null;
  category_name: string | null;
  category_alternatives: string[];
  raw_output: string;
  /** Provider's finish_reason (stop / length / content_filter / …) — surfaced when nothing could be extracted. */
  finish_reason?: string | null;
  /** Size of the image actually uploaded (post-conversion) — a tiny value means a blank decode. */
  image_bytes?: number;
  latency_ms: number;
  parsed_json: Record<string, any> | null;
}

export interface ExtractOptions {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  categories?: Category[];
}

/**
 * Built-in AI provider fallbacks, used only when the matching column on the
 * shared `app_settings` row (owner_id IS NULL, migration 0028) is NULL — the
 * runtime values come from that row (ai_base_url / ai_model / ai_api_key /
 * ai_headers, migration 0023), identical for every user, so changing provider
 * or model is a row update — no code change.
 *
 * Any OpenAI-compatible provider works: the app always POSTs to
 * `{base_url}/chat/completions` with `Authorization: Bearer <key>`.
 */
export const DEFAULT_AI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';
export const DEFAULT_AI_MODEL = 'gemini-3.5-flash-lite';

const HEIC_MIME_TYPES = new Set([
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
]);

/** ISO-BMFF `ftyp` brands that carry HEIF/HEIC (or AVIF) images. */
const HEIF_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'mif1',
  'msf1',
  'miaf',
  'avif',
  'avis',
]);

/**
 * Images larger than this are downscaled before upload — base64 inflates the
 * payload by a third, and multi-MB uploads are slow on mobile for no benefit
 * when the provider downsamples them anyway.
 */
const MAX_INLINE_IMAGE_BYTES = 1_500_000;

const PRIORITY_AMOUNT_KEYS = [
  'total_amount',
  'grand_total',
  'total_expense',
  'total',
  'total_price',
  'amount',
  'expense',
  'price',
];

@Injectable({
  providedIn: 'root',
})
export class BillScannerService {
  private readonly consent = inject(AiConsentService);
  private readonly failover = inject(AiFailoverService);

  /**
   * Scans a bill image (File or Blob) using the configured AI provider(s).
   * its OpenAI-compatible chat completions endpoint. Provider endpoint, model
   * and extra headers come from the shared `app_settings` row (see
   * `AppSettingsService`); per-call `options` override them for tests.
   */
  async extractBill(
    file: File | Blob,
    prompt: string = DEFAULT_EXTRACTION_PROMPT,
    options: ExtractOptions = {},
  ): Promise<ExtractionResult> {
    // Hard consent gate: never upload a receipt image to the external AI
    // provider unless the user has explicitly allowed it. This runs before
    // any network/decode work so a blocked scan sends nothing.
    if (!this.consent.granted()) {
      throw new Error(
        'AI scanning is turned off. Allow sending receipt images to the AI provider to scan bills.',
      );
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('You are offline. AI bill scanning requires an active internet connection.');
    }

    const targets = this.failover.resolveTargets(DEFAULT_AI_BASE_URL, DEFAULT_AI_MODEL, {
      apiKey: options.apiKey,
      baseUrl: options.baseUrl,
      model: options.model,
    });
    if (targets.length === 0) {
      throw new Error('Bill scanning is not configured for this app.');
    }

    // When categories are supplied and no custom prompt was given, use the
    // category-aware prompt so the model picks from the user's categories.
    const effectivePrompt =
      options.categories && options.categories.length > 0 && prompt === DEFAULT_EXTRACTION_PROMPT
        ? buildCategoryAwarePrompt(options.categories)
        : prompt;

    const image = await this.normalizeImage(file);
    const imageUrl = await this.toDataUrl(image);

    const startTime = performance.now();
    const { rawOutput, finishReason, model } = await this.runWithFailover(
      targets,
      effectivePrompt,
      imageUrl,
    );

    const latencyMs = performance.now() - startTime;

    let title: string | null = null;
    let totalAmount: string | null = null;
    let categoryName: string | null = null;
    let categoryAlternatives: string[] = [];

    const parsed = this.extractJsonFromText(rawOutput);
    if (parsed) {
      title =
        parsed['title'] ||
        parsed['merchant_name'] ||
        parsed['store_name'] ||
        parsed['customer_name'] ||
        null;
      if (title !== null) {
        title = String(title);
      }
      totalAmount = this.findAmountInJson(parsed);

      const cat = parsed['category'];
      if (cat !== null && cat !== undefined) {
        categoryName = String(cat);
      }
      const alts = parsed['category_alternatives'];
      if (Array.isArray(alts)) {
        categoryAlternatives = alts
          .filter((a): a is string => typeof a === 'string')
          .map((a) => a.trim())
          .slice(0, 2);
      }
    }

    // Salvage from prose: models occasionally ignore the JSON-only
    // instruction and answer "The total is ₹450". Only unambiguous figures
    // are used — one anchored on a total-ish keyword, or a reply that
    // mentions exactly one distinct money amount.
    if (totalAmount === null || totalAmount === '') {
      totalAmount = this.findAmountInText(rawOutput);
    }

    if (!title && !totalAmount) {
      // The UI toast stays human-friendly; the raw reply logged here is
      // what actually diagnoses a non-JSON answer
      // (Safari: Develop → Web Inspector → Console).
      console.warn('[bill-scan] no title or amount in model reply', {
        model,
        reply: rawOutput,
        finishReason,
        imageBytes: image.size,
        latencyMs: Math.round(latencyMs),
      });
    }

    return {
      title,
      total_amount: totalAmount,
      category_name: categoryName,
      category_alternatives: categoryAlternatives,
      raw_output: rawOutput,
      finish_reason: finishReason,
      image_bytes: image.size,
      latency_ms: latencyMs,
      parsed_json: parsed,
    };
  }

  /**
   * One diagnosable line for a scan that came back empty: the model's actual
   * reply (truncated so it fits a phone screen), its finish_reason and the
   * image size — everything needed to tell "bad photo" from "provider error"
   * in a screenshot, with no devtools. Returns null when the result carries
   * an amount or a title, i.e. the scan succeeded.
   */
  scanFailureText(result: ExtractionResult): string | null {
    if (result.total_amount || result.title) return null;

    // Nothing usable came back — show the model's actual reply inline. The
    // line is always present (even for an empty reply) so an old cached
    // build is unmistakable.
    const reply = (result.raw_output ?? '').replace(/\s+/g, ' ').trim();
    const emptyNote = `empty response${result.finish_reason ? `, finish_reason=${result.finish_reason}` : ''}`;
    const excerpt = reply
      ? reply.slice(0, 140) + (reply.length > 140 ? '…' : '')
      : `(${emptyNote})`;
    const kb =
      result.image_bytes != null
        ? ` · image ${result.image_bytes >= 1024 ? Math.round(result.image_bytes / 1024) + ' KB' : result.image_bytes + ' B'}`
        : '';
    return `Bill scanned, but details could not be parsed automatically.\nModel replied: "${excerpt}"${kb}`;
  }

  /**
   * Extracts the assistant's text from an OpenAI-compatible completion,
   * tolerating the shapes different providers use: a plain string `content`,
   * an array of content parts, or — for reasoning models that leave `content`
   * empty — `reasoning_content` / `reasoning`.
   */
  private static replyText(data: any): string {
    const message = data?.choices?.[0]?.message;
    for (const candidate of [message?.content, message?.reasoning_content, message?.reasoning]) {
      const text = BillScannerService.textOf(candidate);
      if (text) return text;
    }
    return '';
  }

  private static textOf(value: unknown): string {
    if (typeof value === 'string') return value.trim();
    if (Array.isArray(value)) {
      return value
        .map((part: any) =>
          typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : '',
        )
        .join('')
        .trim();
    }
    return '';
  }

  private static finishReason(data: any): string | null {
    const reason = data?.choices?.[0]?.finish_reason;
    return typeof reason === 'string' && reason.length > 0 ? reason : null;
  }

  /**
   * POSTs to the chat-completions endpoint, retrying transient capacity
   * errors (429/503) with a short backoff. Gemini demand spikes usually
   * clear within a couple of seconds, and the scan is a read-only call,
   * so retrying is safe.
   */
  private async runWithFailover(
    targets: AiTarget[],
    prompt: string,
    imageUrl: string,
  ): Promise<{ rawOutput: string; finishReason: string | null; model: string }> {
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      const hasFallback = i < targets.length - 1;
      const gemini = target.kind === 'gemini';
      const endpoint = gemini
        ? geminiEndpoint(target.baseUrl, target.model)
        : `${target.baseUrl}/chat/completions`;
      const headers: Record<string, string> = gemini
        ? geminiHeaders(target.apiKey, target.headers)
        : {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${target.apiKey}`,
            ...(target.headers ?? {}),
          };
      const payload = gemini
        ? toGeminiBillPayload(prompt, imageUrl)
        : {
            model: target.model,
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'image_url', image_url: { url: imageUrl } },
                  { type: 'text', text: prompt },
                ],
              },
            ],
          };

      let response: Response;
      try {
        response = await this.postChat(endpoint, headers, JSON.stringify(payload), hasFallback);
      } catch (err) {
        if (hasFallback) {
          this.failover.markBusy(target.kind, 503);
          continue;
        }
        throw err;
      }

      if (!response.ok) {
        const errorBody = await response.text();
        if (this.failover.isFailoverStatus(response.status)) {
          this.failover.markBusy(target.kind, response.status, response.headers.get('retry-after'));
          if (hasFallback) continue;
          throw new Error('The AI service is busy right now. Please try again in a moment.');
        }
        throw new Error(
          `AI provider error (${response.status} ${response.statusText}): ${errorBody}`,
        );
      }

      this.failover.clearCooldown(target.kind);
      let data: any = await response.json();
      if (gemini) {
        const extracted = extractGeminiText(data as GeminiResponsePayload);
        return {
          rawOutput: extracted.text,
          finishReason: extracted.finishReason ?? null,
          model: target.model,
        };
      }

      let rawOutput = BillScannerService.replyText(data);
      let finishReason = BillScannerService.finishReason(data);
      if (!rawOutput && finishReason === 'length') {
        try {
          const retry = await this.postChat(
            endpoint,
            headers,
            JSON.stringify({ ...payload, max_tokens: 8192 }),
            hasFallback,
          );
          if (retry.ok) {
            data = await retry.json();
            rawOutput = BillScannerService.replyText(data);
            finishReason = BillScannerService.finishReason(data);
          }
        } catch {
          // Keep the first (empty) reply — reported below like any other miss.
        }
      }
      return { rawOutput, finishReason, model: target.model };
    }

    throw new Error('The AI service is busy right now. Please try again in a moment.');
  }

  private async postChat(
    url: string,
    headers: Record<string, string>,
    body: string,
    hasFallback = false,
  ): Promise<Response> {
    const maxAttempts = hasFallback ? 1 : 3;
    for (let attempt = 1; ; attempt++) {
      const response = await fetch(url, { method: 'POST', headers, body });
      const retriable = response.status === 429 || response.status === 503;
      if (response.ok || !retriable || attempt >= maxAttempts) {
        return response;
      }
      // Release the unread error body before retrying on this connection.
      void response.body?.cancel();
      await new Promise((resolve) => setTimeout(resolve, attempt * TIMEOUTS.RETRY_BASE_MS));
    }
  }

  /**
   * HEIC/HEIF (the default camera format on iPhone) is transcoded to JPEG
   * in the browser before upload, because providers don't reliably decode
   * `data:image/heic` payloads — they silently return unusable output while
   * plain JPEG works. Oversized images (any format) are downscaled too; a
   * small JPEG passes through untouched.
   *
   * HEIC detection does NOT trust the picker: iOS Safari can hand a file
   * with an unexpected name/MIME, in which case the raw 4MB HEIC used to be
   * uploaded and the provider answered with nothing. The bytes are sniffed
   * (`ftyp` box) as a final authority.
   *
   * Order: native decode (iOS Safari, recent Android Chrome — also
   * downscales to ≤2048px) → heic-decode (modern libheif WASM; handles
   * current phone variants incl. AVIF-in-HEIF) → heic2any (older libheif,
   * last resort) → error listing exactly which step failed.
   */
  private async normalizeImage(file: File | Blob): Promise<Blob> {
    const heicFile = await this.isHeic(file);
    if (!heicFile) {
      // Not HEIC: only intervene when the payload is oversized. If the
      // browser can't decode it, send it untouched rather than fail the scan.
      if (file.size <= MAX_INLINE_IMAGE_BYTES) return file;
      const scaled = await this.transcodeViaCanvas(file);
      return scaled.blob ?? file;
    }

    const failures: string[] = [];

    // 1) Native browser decode — free and fast where supported.
    const native = await this.transcodeViaCanvas(file);
    if (native.blob) return native.blob;
    if (native.error) failures.push(`browser decoder: ${native.error}`);

    // 2) Modern libheif (WASM), lazy-loaded only when we get here.
    // Timeout covers the ~2MB lazy chunk download + WASM decode — without
    // it a stalled load would hang the scan spinner forever.
    const modern = await this.withTimeout(this.heicDecodeToJpeg(file), 30000, 'heic-decode').catch(
      (err) => ({ blob: null, error: this.errText(err) }),
    );
    if (modern.blob) return modern.blob;
    if (modern.error) failures.push(`heic-decode: ${modern.error}`);

    // 3) heic2any — older libheif; still works for classic HEIC files.
    // Under a CSP without 'unsafe-eval' its emscripten glue throws inside a
    // callback and the promise never settles — the timeout prevents a hang.
    try {
      const out = await this.withTimeout(
        (async () => {
          const { default: heic2any } = await import('heic2any');
          return heic2any({ blob: file, toType: 'image/jpeg', quality: 0.85 });
        })(),
        15000,
        'heic2any',
      );
      const converted = Array.isArray(out) ? out[0] : out;
      if (converted) return converted;
      failures.push('heic2any: no output');
    } catch (err) {
      failures.push(`heic2any: ${this.errText(err)}`);
    }

    throw new Error(
      `This HEIC/HEIF photo could not be converted (${failures.join(' | ')}). ` +
        'Convert it to JPEG (or re-take the photo as JPEG) and try again.',
    );
  }

  /**
   * HEIC/HEIF detection — MIME, then file extension, then the file's own
   * bytes. The `ftyp` brand sniff is the authority: iOS Safari's photo
   * picker has been observed delivering a HEIC whose name/MIME our check
   * didn't recognize, which let the raw file through to the provider.
   */
  private async isHeic(file: File | Blob): Promise<boolean> {
    const type = (file as File).type?.toLowerCase() ?? '';
    if (HEIC_MIME_TYPES.has(type)) return true;

    // Some pickers report an empty type — try the file extension.
    const name = (file as File).name ?? '';
    if (/\.hei[cf]$/i.test(name)) return true;

    // Last resort: bytes 4..8 must be 'ftyp' and bytes 8..12 a HEIF brand.
    try {
      const head = new Uint8Array(await this.toArrayBuffer(file.slice(0, 12)));
      if (head.length < 12) return false;
      const box = String.fromCharCode(head[4], head[5], head[6], head[7]);
      if (box !== 'ftyp') return false;
      const brand = String.fromCharCode(head[8], head[9], head[10], head[11])
        .replace('\0', ' ')
        .trim()
        .toLowerCase();
      return HEIF_BRANDS.has(brand);
    } catch {
      return false;
    }
  }

  /**
   * Step 2 of normalizeImage: decode with heic-decode (modern libheif WASM).
   *
   * The buffer MUST be a Uint8Array — heic-decode reads the file brand via
   * `String.fromCharCode(...buffer.slice(8, 12))`, and spreading an
   * ArrayBuffer throws "Spread syntax requires ...iterable[Symbol.iterator]
   * to be a function" before it ever attempts to parse the file.
   */
  private async heicDecodeToJpeg(file: Blob): Promise<{ blob: Blob | null; error?: string }> {
    try {
      const { default: heicDecode } = await import('heic-decode');
      const bytes = new Uint8Array(await this.toArrayBuffer(file));
      const { width, height, data } = await heicDecode({ buffer: bytes });
      const jpeg = await this.rgbaToJpeg(width, height, data);
      return jpeg ? { blob: jpeg } : { blob: null, error: 'decoded, but JPEG encoding failed' };
    } catch (err) {
      return { blob: null, error: this.errText(err) };
    }
  }

  /**
   * Decodes the image via an <img> element and re-encodes it as JPEG on a
   * canvas (downscaling to ≤2048px so multi-megapixel photos don't bloat
   * the payload). Resolves `{ blob: null, error }` with the reason when the
   * browser can't decode the format, so the final error can show it.
   */
  private transcodeViaCanvas(file: Blob): Promise<{ blob: Blob | null; error?: string }> {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      let settled = false;
      const finish = (result: { blob: Blob | null; error?: string }): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        resolve(result);
      };
      // Some browsers neither load nor error on undecodable formats — never
      // leave the scan spinner hanging.
      const timer = setTimeout(
        () => finish({ blob: null, error: 'decode timed out' }),
        TIMEOUTS.HEIC_DECODE_MS,
      );

      img.onload = () => {
        try {
          // A decode that reports no dimensions would otherwise silently
          // produce a 1×1 blank JPEG — useless to the provider, which then
          // answers with nothing. Treat it as a miss so the WASM decoders
          // (the path that works everywhere) take over.
          const nw = img.naturalWidth;
          const nh = img.naturalHeight;
          if (!nw || !nh) {
            finish({ blob: null, error: 'decoded with no dimensions' });
            return;
          }
          const maxDim = 2048;
          const scale = Math.min(1, maxDim / Math.max(nw, nh));
          const width = Math.max(1, Math.round(nw * scale));
          const height = Math.max(1, Math.round(nh * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            finish({ blob: null, error: 'no canvas context' });
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          canvas.toBlob(
            (blob) => {
              // A real downscale is always several KB; a sub-1KB JPEG means
              // the encoder produced something blank — fall through instead
              // of uploading it.
              if (blob && blob.size >= 1024) {
                finish({ blob });
              } else {
                finish({
                  blob: null,
                  error: blob ? 'blank encode (too small)' : 'JPEG encode failed',
                });
              }
            },
            'image/jpeg',
            0.85,
          );
        } catch (err) {
          finish({ blob: null, error: this.errText(err) });
        }
      };
      img.onerror = () => finish({ blob: null, error: 'image could not be decoded' });
      img.src = url;
    });
  }

  /** Renders decoded RGBA pixels to a JPEG blob (downscaled ≤2048px). */
  private async rgbaToJpeg(
    width: number,
    height: number,
    data: Uint8ClampedArray,
  ): Promise<Blob | null> {
    try {
      const source = document.createElement('canvas');
      source.width = width;
      source.height = height;
      const ctx = source.getContext('2d');
      if (!ctx) return null;
      // heic-decode returns an ArrayBuffer-backed view (never SharedArrayBuffer).
      ctx.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);

      const maxDim = 2048;
      if (Math.max(width, height) <= maxDim) return this.canvasToJpeg(source);

      const scale = maxDim / Math.max(width, height);
      const target = document.createElement('canvas');
      target.width = Math.max(1, Math.round(width * scale));
      target.height = Math.max(1, Math.round(height * scale));
      const tctx = target.getContext('2d');
      if (!tctx) return null;
      tctx.drawImage(source, 0, 0, target.width, target.height);
      return this.canvasToJpeg(target);
    } catch (err) {
      console.error('HEIC pixel-to-JPEG conversion failed', err);
      return null;
    }
  }

  private canvasToJpeg(canvas: HTMLCanvasElement): Promise<Blob | null> {
    return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85));
  }

  private toArrayBuffer(file: Blob): Promise<ArrayBuffer> {
    if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error ?? new Error('Could not read file'));
      reader.readAsArrayBuffer(file);
    });
  }

  /** Human-readable text for thrown values incl. libheif's {code, message}. */
  private errText(err: unknown): string {
    if (err instanceof Error) return err.message;
    if (err && typeof err === 'object') {
      const e = err as { message?: unknown; code?: unknown };
      const parts = [
        typeof e.message === 'string' ? e.message : null,
        e.code != null ? `code ${String(e.code)}` : null,
      ].filter((p): p is string => p !== null);
      if (parts.length > 0) return parts.join(' ');
    }
    return String(err);
  }

  /**
   * Rejects with a descriptive error if `promise` hasn't settled within `ms`.
   * Guards the WASM conversion steps: a blocked worker or stalled lazy-chunk
   * download can leave their promises pending forever (observed under a CSP
   * that blocks blob workers), which would hang the scan spinner.
   */
  private withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`${label} timed out after ${ms / 1000}s`)),
        ms,
      );
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        },
      );
    });
  }

  /**
   * Helper to convert browser File / Blob into base64 Data URL.
   */
  private toDataUrl(file: File | Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(file);
    });
  }

  /**
   * Robustly extract the first valid JSON object embedded in model text output.
   */
  private extractJsonFromText(text: string): Record<string, any> | null {
    if (!text) return null;
    const start = text.indexOf('{');
    if (start === -1) return null;

    let depth = 0;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(text.slice(start, i + 1));
          } catch {
            return null;
          }
        }
      }
    }
    return null;
  }

  /**
   * Recursively search object for total expense / total amount keys.
   */
  /**
   * Best-effort total extraction from a PROSE model reply — used only when
   * the reply contained no usable JSON. Anchors on a total-ish keyword
   * first ("Grand total: ₹450"), then accepts the reply's single distinct
   * money amount; multiple different amounts means it's ambiguous, so we
   * return null rather than guess and pre-fill a wrong figure.
   */
  private findAmountInText(text: string): string | null {
    if (!text) return null;

    const anchored =
      /\b(?:grand\s+)?total(?:\s+(?:amount|payable|due|paid))?\b[^0-9₹]{0,40}(?:₹|\bRs\.?\s*|\bINR\s*)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i.exec(
        text,
      );
    if (anchored) return anchored[1];

    const seen = new Set<string>();
    for (const match of text.matchAll(
      /(?:₹|\bRs\.?\s*|\bINR\s*)([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi,
    )) {
      seen.add(match[1]);
      if (seen.size > 1) return null; // ambiguous — don't guess
    }
    return seen.size === 1 ? [...seen][0] : null;
  }

  private findAmountInJson(obj: any): string | null {
    if (!obj || typeof obj !== 'object') return null;

    if (Array.isArray(obj)) {
      for (const item of obj) {
        if (typeof item === 'object' && item !== null) {
          const found = this.findAmountInJson(item);
          if (found !== null) return found;
        }
      }
      return null;
    }

    const lowerKeyMap = new Map<string, any>();
    for (const [key, value] of Object.entries(obj)) {
      lowerKeyMap.set(key.toLowerCase(), value);
    }

    for (const key of PRIORITY_AMOUNT_KEYS) {
      const val = lowerKeyMap.get(key);
      if (val !== undefined && val !== null && typeof val !== 'object') {
        return String(val);
      }
    }

    for (const value of Object.values(obj)) {
      if (typeof value === 'object' && value !== null) {
        const found = this.findAmountInJson(value);
        if (found !== null) return found;
      }
    }

    return null;
  }
}
