#!/usr/bin/env node
/**
 * Ratchet against copy-pasted component CSS.
 *
 * Every standalone component in this app declares its own `styles: [ … ]`
 * block, so the same rule (`.cancel-btn { … }`, `.dialog-header { … }`, …)
 * happily gets pasted into a dozen files. That is invisible in review — the
 * rules live in different files — and it is exactly how the dialog/sheet
 * shells grew their duplicated headers, action rows and cancel buttons.
 *
 * This script normalises every CSS rule found inside a component's `styles`
 * array and fails when the *same* selector+declarations appear in more than
 * one component. Components are compared as text: whitespace and indentation
 * are collapsed, but the declarations themselves must match exactly, so
 * genuinely different rules (a `.row` that is a grid here and a flex row
 * there) never collide.
 *
 * The allowed count is a ratchet: it starts at the current number of
 * duplicated rules and only ever moves down. Extracting a shared shell in
 * Phase 3 drops the count, and lowering the constant here keeps the win from
 * regressing. Never raise it to make CI pass — extract the component instead.
 *
 * Run: `npm run lint` (wired in) or `node scripts/check-duplicate-styles.mjs`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'src');

/**
 * Highest number of rules that may still be duplicated across components.
 * Lower this as shells are extracted; never raise it.
 */
const MAX_DUPLICATED_RULES = 31;

/** Walks `dir` collecting every `.ts` file that is not a spec. */
function collectSources(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      collectSources(path, out);
    } else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) {
      out.push(path);
    }
  }
  return out;
}

/**
 * Pulls the `styles: [ … ]` array out of a component source file.
 * Returns an empty string when the component declares no styles.
 */
function extractStyles(source) {
  const match = /styles:\s*\[([\s\S]*?)\n\s*\],/.exec(source);
  return match ? match[1] : '';
}

/**
 * Splits a CSS block into normalised `selector{declarations}` rules.
 * At-rules (@media, @keyframes) are skipped: their inner rules are still
 * reachable through the plain-rule pass for the common case, and unwrapping
 * them would attribute nested rules to the wrong file.
 */
function parseRules(css) {
  const rules = [];
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = ruleRe.exec(css))) {
    const selector = match[1].replace(/\s+/g, ' ').trim();
    const declarations = match[2]
      .split(';')
      .map((decl) => decl.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .sort()
      .join('; ');
    if (!selector || !declarations) continue;
    if (selector.startsWith('@') || selector.startsWith('/*')) continue;
    rules.push(`${selector} { ${declarations} }`);
  }
  return rules;
}

/** selector+declarations → the components that define it */
const definitions = new Map();

for (const file of collectSources(srcDir)) {
  const styles = extractStyles(readFileSync(file, 'utf8'));
  if (!styles) continue;
  const relPath = relative(root, file);
  for (const rule of parseRules(styles)) {
    if (!definitions.has(rule)) definitions.set(rule, new Set());
    definitions.get(rule).add(relPath);
  }
}

const duplicated = [...definitions.entries()]
  .filter(([, files]) => files.size > 1)
  .sort((a, b) => b[1].size - a[1].size);

if (duplicated.length > MAX_DUPLICATED_RULES) {
  console.error(
    `✗ ${duplicated.length} CSS rules are duplicated across components ` +
      `(budget: ${MAX_DUPLICATED_RULES}).\n` +
      `  Extract the shared rule into a component or styles.scss instead of raising the budget.\n`,
  );
  for (const [rule, files] of duplicated.slice(0, 15)) {
    console.error(`  ${files.size}× ${rule}`);
    for (const file of files) console.error(`      ${file}`);
  }
  process.exit(1);
}

console.log(
  `✓ duplicate CSS rules: ${duplicated.length}/${MAX_DUPLICATED_RULES} ` +
    `(budget — lower it as shells are extracted)`,
);
