import { ChatToolCall, ChatToolSpec } from './ai-chat-tools';

export const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export interface GeminiMessageInput {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  /** Raw model parts preserved across turns (e.g. Gemini 2.5 thoughtSignature). */
  geminiParts?: unknown[];
}

export interface GeminiPart {
  text?: unknown;
  thought?: unknown;
  thoughtSignature?: unknown;
  functionCall?: { name?: unknown; args?: unknown };
}

export interface GeminiCandidate {
  content?: { role?: string; parts?: GeminiPart[] };
  finishReason?: unknown;
}

export interface GeminiResponsePayload {
  error?: { message?: string; code?: unknown; status?: unknown };
  candidates?: GeminiCandidate[];
}

/**
 * True when the session should use Google's native Gemini REST API (`x-goog-api-key`
 * + `generateContent`/`streamGenerateContent`). Explicitly honours `provider === 'gemini'`
 * and also routes `AQ.` auth keys on Google endpoints away from `Bearer` auth.
 */
export function isGeminiProvider(
  provider: string | null | undefined,
  baseUrl: string | null | undefined,
  apiKey: string,
): boolean {
  if (provider?.trim().toLowerCase() === 'gemini') return true;
  const url = (baseUrl ?? '').trim().toLowerCase();
  if (!url.includes('generativelanguage.googleapis.com')) return false;
  return !url.includes('/openai') || apiKey.trim().startsWith('AQ.');
}

/** Builds the native Gemini REST endpoint URL for `generateContent` or SSE streaming. */
export function geminiEndpoint(
  baseUrl: string | null | undefined,
  model: string,
  stream = false,
): string {
  const raw = (baseUrl || DEFAULT_GEMINI_BASE_URL).trim().replace(/\/+$/, '');
  const base = raw.endsWith('/openai') ? raw.slice(0, -'/openai'.length) : raw;
  const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
  return `${base}/models/${encodeURIComponent(model)}:${action}`;
}

/** Headers for native Gemini REST requests (`x-goog-api-key` supports `AQ.` and `AIza` keys). */
export function geminiHeaders(
  apiKey: string,
  extra?: Record<string, string> | null,
): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'x-goog-api-key': apiKey,
    ...(extra ?? {}),
  };
}

/**
 * Converts `CHAT_TOOL_SPECS` to Gemini `functionDeclarations`, omitting
 * `additionalProperties` which the Gemini REST schema parser rejects with 400.
 */
export function toGeminiFunctionDeclarations(
  specs: readonly ChatToolSpec[],
): Array<Record<string, unknown>> {
  return specs.map((spec) => ({
    name: spec.name,
    description: spec.description,
    parameters: {
      type: 'object',
      properties: spec.parameters.properties,
      ...(spec.parameters.required?.length ? { required: spec.parameters.required } : {}),
    },
  }));
}

/** Converts OpenAI-shaped conversation messages + tools into a Gemini `generateContent` payload. */
export function toGeminiChatPayload(
  messages: readonly GeminiMessageInput[],
  tools?: readonly ChatToolSpec[],
  jsonMode = false,
): Record<string, unknown> {
  const systemParts: Array<{ text: string }> = [];
  const contents: Array<{ role: 'user' | 'model'; parts: unknown[] }> = [];
  const callIdToName = new Map<string, string>();

  for (const msg of messages) {
    if (msg.role === 'system') {
      if (msg.content?.trim()) systemParts.push({ text: msg.content });
      continue;
    }

    if (msg.role === 'user') {
      contents.push({ role: 'user', parts: [{ text: msg.content ?? '' }] });
      continue;
    }

    if (msg.role === 'assistant') {
      if (msg.tool_calls?.length) {
        for (const tc of msg.tool_calls) callIdToName.set(tc.id, tc.function.name);
      }
      if (msg.geminiParts?.length) {
        contents.push({ role: 'model', parts: msg.geminiParts });
        continue;
      }
      const parts: unknown[] = [];
      if (msg.content) parts.push({ text: msg.content });
      if (msg.tool_calls?.length) {
        for (const tc of msg.tool_calls) {
          parts.push({
            functionCall: { name: tc.function.name, args: safeJsonObject(tc.function.arguments) },
          });
        }
      }
      if (parts.length > 0) contents.push({ role: 'model', parts });
      continue;
    }

    if (msg.role === 'tool') {
      const name = (msg.tool_call_id ? callIdToName.get(msg.tool_call_id) : undefined) || 'tool';
      const parsed = safeJsonObject(msg.content ?? '{}');
      const part = { functionResponse: { name, response: parsed } };
      const prev = contents[contents.length - 1];
      if (prev && prev.role === 'user' && prev.parts.every(isFunctionResponsePart)) {
        prev.parts.push(part);
      } else {
        contents.push({ role: 'user', parts: [part] });
      }
    }
  }

  const payload: Record<string, unknown> = { contents };
  if (systemParts.length > 0) payload['systemInstruction'] = { parts: systemParts };
  if (tools?.length)
    payload['tools'] = [{ functionDeclarations: toGeminiFunctionDeclarations(tools) }];
  if (jsonMode) payload['generationConfig'] = { responseMimeType: 'application/json' };
  return payload;
}

/** Converts a bill image (`data:<mime>;base64,...`) + prompt into a Gemini payload. */
export function toGeminiBillPayload(prompt: string, imageDataUrl: string): Record<string, unknown> {
  const match = /^data:([^;]+);base64,(.+)$/i.exec(imageDataUrl);
  const parts: unknown[] = match
    ? [{ inlineData: { mimeType: match[1], data: match[2] } }, { text: prompt }]
    : [{ text: prompt }];
  return { contents: [{ role: 'user', parts }] };
}

/** Converts voice-expense system + utterance strings into a Gemini payload. */
export function toGeminiVoicePayload(
  systemPrompt: string,
  utterance: string,
): Record<string, unknown> {
  return {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: 'user', parts: [{ text: utterance }] }],
    generationConfig: { temperature: 0.2 },
  };
}

/**
 * Extracts non-thought text, `functionCall` invocations, raw model parts
 * (preserving `thoughtSignature`), and `finishReason` from a Gemini response chunk.
 */
export function parseGeminiCandidate(
  data: GeminiResponsePayload,
  callPrefix = 'gemini-call',
): {
  rawText: string;
  toolCalls: ChatToolCall[];
  rawParts: unknown[];
  finishReason?: string;
} {
  const candidate = data.candidates?.[0];
  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  let rawText = '';
  const toolCalls: ChatToolCall[] = [];
  const rawParts: unknown[] = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part || typeof part !== 'object') continue;
    rawParts.push(part);

    if (typeof part.text === 'string' && part.thought !== true) {
      rawText += part.text;
    }

    if (
      part.functionCall &&
      typeof part.functionCall.name === 'string' &&
      part.functionCall.name.trim()
    ) {
      const args =
        part.functionCall.args &&
        typeof part.functionCall.args === 'object' &&
        !Array.isArray(part.functionCall.args)
          ? (part.functionCall.args as Record<string, unknown>)
          : {};
      toolCalls.push({
        id: `${callPrefix}-${Date.now()}-${i}`,
        name: part.functionCall.name.trim(),
        arguments: args,
      });
    }
  }

  const finishReason =
    typeof candidate?.finishReason === 'string' ? candidate.finishReason : undefined;
  return { rawText, toolCalls, rawParts, finishReason };
}

/** Convenience helper for text-only Gemini responses (bill scan / voice parser). */
export function extractGeminiText(data: GeminiResponsePayload): {
  text: string;
  finishReason?: string;
} {
  const parsed = parseGeminiCandidate(data);
  return { text: parsed.rawText.trim(), finishReason: parsed.finishReason };
}

function isFunctionResponsePart(part: unknown): boolean {
  return !!part && typeof part === 'object' && 'functionResponse' in part;
}

function safeJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fall through to wrapped value.
  }
  return { result: raw };
}
