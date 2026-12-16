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
const provider = normalizeProvider(vars['AI_PROVIDER']);

let apiKey = (vars['AI_API_KEY'] || '').trim();
let baseUrl = (vars['AI_BASE_URL'] || '').trim();
let model = (vars['AI_MODEL'] || '').trim();

if (provider === 'gemini') {
  apiKey = apiKey || (vars['GEMINI_API_KEY'] || '').trim();
  model = model || (vars['GEMINI_MODEL'] || '').trim() || 'gemini-3.5-flash-lite';
  baseUrl = baseUrl || 'https://generativelanguage.googleapis.com/v1beta';
} else if (provider === 'openai') {
  apiKey = apiKey || (vars['OPENROUTER_API_KEY'] || '').trim();
  if ((vars['AI_PROVIDER'] || '').trim().toLowerCase() === 'openrouter') {
    baseUrl = baseUrl || 'https://openrouter.ai/api/v1';
  }
}

if (!provider && !apiKey && !baseUrl && !model) {
  rmSync(outPath, { force: true });
  process.exit(0);
}

const payload = {
  ...(provider ? { provider } : {}),
  ...(apiKey ? { apiKey } : {}),
  ...(baseUrl ? { baseUrl } : {}),
  ...(model ? { model } : {}),
};

writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`);
console.log(
  `ai-env.json -> provider=${payload.provider ?? 'remote'}${payload.model ? ` model=${payload.model}` : ''}`,
);

function normalizeProvider(raw) {
  const value = (raw || '').trim().toLowerCase();
  if (value === 'gemini') return 'gemini';
  if (value === 'openrouter' || value === 'openai') return 'openai';
  return '';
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
