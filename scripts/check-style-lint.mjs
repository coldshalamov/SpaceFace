#!/usr/bin/env node
// The style lint. One token system (src/ui/deckplate/tokens.js: spacing --dp-sp-*, type --dp-fs-*,
// text tones --dp-text-*, lamp roles) and this check that keeps screens on it.
//
// HOW IT FAILS (owner-visible rule, lead 2026-12-06): there is no baseline and no ratchet.
//   - Files in MOVED (screens that have already moved onto the system) hard-fail on a raw colour,
//     an off-scale padding or gap, a px font size, and lamp text on a lamp-tinted fill.
//   - Every other file is only REPORTED. z-index, private <style> tags and !important are report-only
//     everywhere (a screen job removes them as it moves its file onto the system).
// A screen job adds its files to MOVED below, in the same commit that moves them.
//
//   node scripts/check-style-lint.mjs          report totals, fail on MOVED violations
//   node scripts/check-style-lint.mjs --list   totals per rule, z-index histogram, --k-/--orr- reads per file
//   node scripts/check-style-lint.mjs --files  every file with a count, per rule

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Repo-relative paths of files that have moved onto the token system. Each screen job appends here. */
export const MOVED = ['src/ui/kit/card.js'];

/** Rules that hard-fail inside MOVED files. The rest are report-only everywhere. */
export const HARD_RULES = ['raw-colour', 'off-scale-space', 'px-font', 'lamp-text-on-tint'];

/** The spacing scale, px. Mirrors --dp-sp-1..7 in src/ui/deckplate/tokens.js (test/style-tokens.test.mjs pins both). */
export const SPACE_SCALE_PX = [0, 4, 8, 12, 16, 24, 32, 48];

/** Where a value is allowed to live: the token sources themselves. */
const TOKEN_SOURCES = new Set(['src/ui/deckplate/tokens.js', 'src/ui/orrery/tokens.js']);
/** Sanctioned style tags: the shared injector every component calls (ensureStyle), the orrery token
 *  layer and its sidecar loader. Anything else creating a <style> is a private copy to move onto ensureStyle. */
const STYLE_TAG_OK = new Set(['src/ui/kit/style.js', 'src/ui/orrery/tokens.js', 'src/ui/orrery/cssSidecar.js']);
/** Vendored token roots no one may add to: --fh-* lives in assets/ui/kit/tokens/tokens.css, never linted. */
export const KNOWN_ROOTS = ['--dp-', '--k-', '--orr-', '--sf-', '--fh-'];

const COLOUR_PROP = /^(?:color|background(?:-color|-image)?|border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?(?:-color)?|outline(?:-color)?|fill|stroke|box-shadow|text-shadow|caret-color|accent-color|text-decoration-color|filter)$/i;
const COLOUR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(\s*[\d.]|color-mix\([^)]*(?:#[0-9a-fA-F]{3,8}|\brgba?\(|\bhsla?\()/;
const SPACE_PROP = /^(?:padding(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?|gap|row-gap|column-gap|grid-gap)$/i;
const LAMP_TEXT = /^\s*color\s*:\s*[^;]*(?:--dp-lamp(?:-hot|-text|-now)?\b|--k-gold\b|--dp-fin-lamp\b|#f2b950|#ffd98c)/i;
const LAMP_TINT = /background(?:-color|-image)?\s*:[^;]*(?:--dp-lamp-tint|--dp-lamp-bloom(?:-soft)?|rgb\(\s*242\s+185\s+80\s*\/|rgba\(\s*242\s*,\s*185\s*,\s*80|color-mix\([^)]*--dp-lamp\b[^)]*(?:transparent|%))/i;

/** A CSS declaration shaped line: `prop: value` (an optional trailing `;`, a `}` or a `{`). */
const DECL = /^\s*(?:[^{};]*\{\s*)?(-{0,2}[a-zA-Z][\w-]*)\s*:\s*([^;{}]*?)\s*(?:;|\}|$)/;

function splitDecls(line) {
  // One physical line may carry several declarations (minified rules in JS templates).
  const out = [];
  const body = line.includes('{') ? line.slice(line.lastIndexOf('{') + 1) : line;
  for (const part of body.split(/;(?![^(]*\))/)) {
    const m = /^\s*(-{0,2}[a-zA-Z][\w-]*)\s*:\s*(.*?)\s*\}?\s*$/.exec(part);
    if (m) out.push({ prop: m[1], value: m[2] });
  }
  return out;
}

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

function pxNumbers(value) {
  const stripped = value.replace(/var\([^)]*\)/g, ' ').replace(/calc\([^)]*var\(/g, ' ');
  return [...stripped.matchAll(/(-?\d*\.?\d+)px\b/g)].map((m) => Math.abs(Number(m[1])));
}

/**
 * Lint file contents. `files` is { repoRelativePath: text }.
 * Returns { rule: { path: { count, lines: [{line, text}] } } } with only non-zero entries.
 */
export function lintSources(files) {
  const result = {};
  const add = (rule, path, line, text) => {
    const byFile = (result[rule] ||= {});
    const entry = (byFile[path] ||= { count: 0, lines: [] });
    entry.count += 1;
    if (entry.lines.length < 3) entry.lines.push({ line, text: text.trim().slice(0, 140) });
  };
  for (const [path, raw] of Object.entries(files)) {
    const isCss = path.endsWith('.css');
    const isTokenSource = TOKEN_SOURCES.has(path);
    const text = stripComments(raw);
    const lines = text.split('\n');
    // Brace tracking for the layered !important exemption and for kit.css :root blocks.
    let layerDepth = 0; const layerStack = []; let depth = 0; let rootDepth = -1;
    let block = null;   // { start, text } of the current innermost rule, for the lamp-on-tint check
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const n = i + 1;
      if (/\bcreateElement\(\s*['"]style['"]\s*\)/.test(line) && path.startsWith('src/') && !STYLE_TAG_OK.has(path)) {
        add('private-style', path, n, line);
      }
      const opensLayer = /@layer\s+(sf-finish|overrides)\s*\{/.test(line);
      const inRoot = isCss && rootDepth >= 0;
      if (isCss && /(^|[,\s])(?::root|html)\s*\{/.test(line) && rootDepth < 0 && /(^|\s):root\s*\{/.test(line)) rootDepth = depth;
      for (const ch of line) {
        if (ch === '{') depth += 1;
        else if (ch === '}') {
          depth -= 1;
          if (rootDepth >= 0 && depth <= rootDepth) rootDepth = -1;
          while (layerStack.length && depth <= layerStack[layerStack.length - 1]) { layerStack.pop(); layerDepth = layerStack.length; }
        }
      }
      if (opensLayer) { layerStack.push(depth - 1); layerDepth = layerStack.length; }
      if (!isCss && !/^\s*[-\w]+\s*:/.test(line) && !/[{;]\s*[-\w]+\s*:/.test(line) && !line.includes('!important')) continue;
      if (/!important/.test(line) && layerDepth === 0 && !(opensLayer)) add('important', path, n, line);
      const decls = splitDecls(line);
      for (const { prop, value } of decls) {
        const isCustom = prop.startsWith('--');
        if (isCustom) continue;
        const exempt = isTokenSource || inRoot;
        if (/^z-index$/i.test(prop) && /^-?\d+/.test(value) && !exempt) add('z-index', path, n, line);
        if (/^(?:transition|animation)(?:-duration|-delay)?$/i.test(prop) && /\d(?:ms|s)\b/.test(value.replace(/var\([^)]*\)/g, '')) && !exempt) {
          add('duration', path, n, line);
        }
        if (exempt) continue;
        if (/^font-size$/i.test(prop) && /\d+(?:\.\d+)?px\b/.test(value.replace(/var\([^)]*\)/g, '')) && !/^0(px)?$/.test(value)) {
          add('px-font', path, n, line);
        } else if (/^font$/i.test(prop) && /(?:^|\s)\d+(?:\.\d+)?px\b/.test(value.replace(/var\([^)]*\)/g, '')) ) {
          add('px-font', path, n, line);
        }
        if (COLOUR_PROP.test(prop) && COLOUR_LITERAL.test(value)) add('raw-colour', path, n, line);
        if (SPACE_PROP.test(prop)) {
          const bad = pxNumbers(value).filter((px) => !SPACE_SCALE_PX.includes(px));
          if (bad.length) add('off-scale-space', path, n, line);
        }
      }
      // Lamp text on a lamp tint, one rule at a time (a `{ ... }` on one line or across lines).
      if (isCss) {
        if (line.includes('{')) block = { start: n, text: '' };
        if (block) block.text += `${line}\n`;
        if (block && line.includes('}')) {
          const t = block.text;
          if (t.split('\n').some((l) => LAMP_TEXT.test(l.replace(/^[^{]*\{/, ''))) && LAMP_TINT.test(t)) {
            add('lamp-text-on-tint', path, block.start, t.split('\n')[0]);
          }
          block = null;
        }
      }
    }
  }
  return result;
}

/** MOVED files with hard-rule hits: [{ rule, path, count, lines }]. */
export function movedFailures(result, moved = MOVED) {
  const set = new Set(moved);
  const out = [];
  for (const rule of HARD_RULES) {
    for (const [path, entry] of Object.entries(result[rule] || {})) {
      if (set.has(path)) out.push({ rule, path, count: entry.count, lines: entry.lines });
    }
  }
  return out;
}

export function totals(result) {
  const out = {};
  for (const [rule, byFile] of Object.entries(result)) {
    out[rule] = { sites: Object.values(byFile).reduce((a, e) => a + e.count, 0), files: Object.keys(byFile).length };
  }
  return out;
}

/** The z-index histogram: literal value -> sites. */
export function zHistogram(files) {
  const hist = new Map();
  for (const [path, text] of Object.entries(files)) {
    if (TOKEN_SOURCES.has(path)) continue;
    for (const m of stripComments(text).matchAll(/z-index\s*:\s*(-?\d+)\b/gi)) hist.set(m[1], (hist.get(m[1]) || 0) + 1);
  }
  return [...hist.entries()].sort((a, b) => b[1] - a[1]);
}

/** Informational: reads of the legacy token names per file, until each screen job moves off them. */
export function legacyReads(files) {
  const out = {};
  for (const [path, text] of Object.entries(files)) {
    const k = (text.match(/var\(\s*--k-/g) || []).length;
    const orr = (text.match(/var\(\s*--orr-/g) || []).length;
    if (k || orr) out[path] = { k, orr };
  }
  return out;
}

export function collectFiles(root = fileURLToPath(new URL('../', import.meta.url))) {
  const listed = execFileSync('git', ['ls-files', 'src', 'styles', 'index.html'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\n').filter(Boolean);
  const wanted = listed.filter((p) => (p.startsWith('src/') && p.endsWith('.js')) || (p.startsWith('styles/') && p.endsWith('.css') && !p.endsWith('.generated.css')));
  const files = {};
  for (const p of wanted) {
    try { files[p] = readFileSync(`${root}/${p}`, 'utf8'); } catch { /* deleted in the working tree */ }
  }
  return files;
}

function main() {
  const argv = process.argv.slice(2);
  const files = collectFiles();
  const result = lintSources(files);
  const failures = movedFailures(result);
  if (argv.includes('--list') || argv.includes('--files')) {
    console.log('rule                    sites  files');
    for (const [rule, t] of Object.entries(totals(result)).sort()) console.log(`${rule.padEnd(22)} ${String(t.sites).padStart(6)} ${String(t.files).padStart(6)}`);
    if (argv.includes('--list')) {
      console.log('\nz-index values in use (value, sites):');
      for (const [v, n] of zHistogram(files).slice(0, 24)) console.log(`  ${v.padStart(6)}  ${n}`);
      const reads = legacyReads(files);
      const sum = Object.values(reads).reduce((a, r) => ({ k: a.k + r.k, orr: a.orr + r.orr }), { k: 0, orr: 0 });
      console.log(`\nlegacy token reads (info only): --k-* ${sum.k}, --orr-* ${sum.orr}, in ${Object.keys(reads).length} files`);
    }
    if (argv.includes('--files')) {
      for (const [rule, byFile] of Object.entries(result).sort()) {
        console.log(`\n${rule}`);
        for (const [path, e] of Object.entries(byFile).sort((a, b) => b[1].count - a[1].count).slice(0, 40)) console.log(`  ${String(e.count).padStart(5)}  ${path}`);
      }
    }
  } else {
    const t = totals(result);
    console.log(`style lint (report): ${Object.entries(t).sort().map(([r, v]) => `${r} ${v.sites}`).join(', ') || 'clean'}`);
    console.log(`moved files: ${MOVED.length}`);
  }
  if (failures.length) {
    for (const f of failures) {
      console.error(`FAIL ${f.rule} in moved file ${f.path}: ${f.count}`);
      for (const l of f.lines) console.error(`    ${l.line}: ${l.text}`);
    }
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
