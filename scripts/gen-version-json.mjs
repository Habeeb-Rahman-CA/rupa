#!/usr/bin/env node
/**
 * Writes `public/version.json` from `src/app/core/app-version.ts` — the single
 * source of truth for the version being shipped and its release notes.
 *
 * Why this file exists: the update banner ("New version … / What's new") is
 * rendered by the bundle that is ALREADY running, so its compiled-in constants
 * always describe the *previous* release. PwaUpdateService reads this JSON
 * from the server instead (fetched with `cache: no-store`), which makes the
 * banner show the incoming build's version and notes while the old build is
 * still on screen.
 *
 * Run automatically by the `prebuild` / `prestart` npm hooks, so it can never
 * drift from app-version.ts — bump the version, build, done. The build fails
 * if package.json and app-version.ts disagree, because CI announces the
 * package.json version in the release notification.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = join(root, 'src', 'app', 'core', 'app-version.ts');
const outPath = join(root, 'public', 'version.json');

// app-version.ts has no imports, so transpiling it to CommonJS and evaluating
// it gives us the real values (quotes, escapes, comments) without a parser.
const source = readFileSync(sourcePath, 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

const compiled = { exports: {} };
new Function('exports', 'module', outputText)(compiled.exports, compiled);

const { APP_VERSION, APP_CHANNEL, RELEASE_NOTES } = compiled.exports;

if (typeof APP_VERSION !== 'string' || !/^\d+\.\d+\.\d+/.test(APP_VERSION)) {
  throw new Error(`APP_VERSION is not a semver-ish string: ${String(APP_VERSION)}`);
}

// CI announces `package.json`'s version in the release push notification, so
// the two must never drift — a mismatch means the notification and the app
// disagree about which release shipped.
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
if (pkg.version !== APP_VERSION) {
  throw new Error(
    `Version mismatch: package.json is v${pkg.version} but app-version.ts is v${APP_VERSION}. ` +
      'Bump both together (the release notification reads package.json).',
  );
}
if (
  !Array.isArray(RELEASE_NOTES) ||
  RELEASE_NOTES.some((note) => typeof note?.title !== 'string')
) {
  throw new Error('RELEASE_NOTES must be an array of { title, body? } entries.');
}

const payload = {
  version: APP_VERSION,
  channel: APP_CHANNEL,
  notes: RELEASE_NOTES,
};

writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`);
console.log(`version.json -> v${APP_VERSION} (${RELEASE_NOTES.length} release notes)`);
