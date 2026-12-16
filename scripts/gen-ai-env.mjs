#!/usr/bin/env node
/**
 * Reads local AI provider overrides from `.env` (gitignored) and writes
 * `public/ai-env.json` (also gitignored) for local development (`npm start`).
 *
 * Pass `--clear` (used by production `prebuild`) so a local `.env` API key
 * is never copied into `dist/`.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envPath = join(root, '.env');
const outPath = join(root, 'public', 'ai-env.json');

if (process.argv.includes('--clear') || !existsSync(envPath)) {
  rmSync(outPath, { force: true });
  process.exit(0);
}

const vars = parseEnv(readFileSync(envPath, 'utf8'));
const defaultProvider = parseDefaultProvider(vars['DEFAULT_AI_PROVIDER'], vars['AI_PROVIDER']);

const geminiApiKey = (vars['GEMINI_API_KEY'] || '').trim();
const geminiModel = (vars['GEMINI_MODEL'] || '').trim();
const geminiBaseUrl = (vars['GEMINI_BASE_URL'] || '').trim();

const openAiApiKey = (vars['OPENROUTER_API_KEY'] || vars['AI_API_KEY'] || '').trim();
const openAiBaseUrl = (vars['AI_BASE_URL'] || '').trim();
const openAiModel = (vars['AI_MODEL'] || '').trim();

const payload = {
  ...(defaultProvider !== null ? { defaultProvider } : {}),
  ...(geminiApiKey ? { geminiApiKey } : {}),
  ...(geminiModel ? { geminiModel } : {}),
  ...(geminiBaseUrl ? { geminiBaseUrl } : {}),
  ...(openAiApiKey ? { apiKey: openAiApiKey } : {}),
  ...(openAiBaseUrl ? { baseUrl: openAiBaseUrl } : {}),
  ...(openAiModel ? { model: openAiModel } : {}),
};

if (Object.keys(payload).length === 0) {
  rmSync(outPath, { force: true });
  process.exit(0);
}

writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`);
const summary = [
  defaultProvider !== null ? `default=${defaultProvider === 0 ? 'gemini' : 'openrouter'}` : null,
  geminiApiKey ? `geminiModel=${geminiModel || 'default'}` : null,
  openAiApiKey ? 'openrouter=override' : null,
]
  .filter(Boolean)
  .join(' ');
console.log(`ai-env.json -> ${summary || 'configured'}`);

function parseDefaultProvider(rawDefault, rawLegacy) {
  const value = (rawDefault ?? '').trim().toLowerCase();
  if (value === '0' || value === 'gemini') return 0;
  if (value === '1' || value === 'openrouter' || value === 'openai') return 1;

  const legacy = (rawLegacy ?? '').trim().toLowerCase();
  if (legacy === 'gemini') return 0;
  if (legacy === 'openrouter' || legacy === 'openai') return 1;
  return null;
}

function parseEnv(content) {
  const result = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}
