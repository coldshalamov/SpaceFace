#!/usr/bin/env node
// Rewrites `Math.<fn>(` -> `detMath.<fn>(` in the simulation so it uses src/core/detMath.js
// (bit-identical to V8, and to Safari / the Rust core).
//
//   node scripts/engine/det-math-codemod.mjs            dry run (default): prints per-file call counts
//   node scripts/engine/det-math-codemod.mjs --write    apply
//   node scripts/engine/det-math-codemod.mjs --list     also print every rewritten call site
//
// Scope: every .js under src/core, src/systems, src/sim, src/ai, src/combat, plus the files under
// src/world and src/runtime that the simulation worker (src/core/wholeSimBrowserWorker.js) reaches
// through its import graph. Other files in the graph (render, ui, ...) are reported but not touched.
//
// Only calls are rewritten (comments, strings and template text are skipped). References that are not
// calls (e.g. `const f = Math.sin`) are counted and reported, not rewritten. Files that shadow `Math`
// are skipped. detMath.js itself is never touched.
//
// Note: Math.pow / `**` are NOT rewritten by default. V8 13.x runs Math.pow on the platform libm
// (std::pow), so detMath.pow (fdlibm) changes bits there and needs a golden re-record. Pass
// --include-pow to rewrite Math.pow( calls as well (`**` is never rewritten).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.join(ROOT, 'src');
const DETMATH = path.join(SRC, 'core', 'detMath.js');
const ENTRY = path.join(SRC, 'core', 'wholeSimBrowserWorker.js');
const DIRS = ['core', 'systems', 'sim', 'ai', 'combat'];
const GRAPH_DIRS = ['world', 'runtime'];

const args = new Set(process.argv.slice(2));
const WRITE = args.has('--write');
const LIST = args.has('--list');
const FNS = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'exp', 'expm1', 'log', 'log1p', 'log2', 'log10', 'cbrt', 'tanh', 'hypot'];
if (args.has('--include-pow')) FNS.push('pow');

// ---- helpers --------------------------------------------------------------------------------
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile() && p.endsWith('.js')) out.push(p);
  }
  return out;
}

function resolveImport(from, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(from), spec);
  for (const c of [base, base + '.js', base + '.mjs', path.join(base, 'index.js')]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

/** Marks every character that is code (1) vs comment / string / template text / regex (0). */
function codeMask(src) {
  const n = src.length;
  const mask = new Uint8Array(n);
  const tmpl = []; // brace depth stack for template ${ }
  let depth = 0;
  let i = 0;
  let prev = ''; // previous significant code char (for regex detection)
  let prevWord = '';
  const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'instanceof', 'yield', 'await']);
  const canStartRegex = () => prev === '' || '(,=:[!&|?{};+-*%<>~^'.includes(prev) || (/[A-Za-z_$]/.test(prev) && REGEX_AFTER_WORD.has(prevWord));
  const readTemplate = () => {
    // at i just after ` or after the closing } of ${ }
    while (i < n) {
      const c = src[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '`') { i++; return; }
      if (c === '$' && src[i + 1] === '{') {
        i += 2;
        tmpl.push(depth);
        depth++;
        return 'expr';
      }
      i++;
    }
  };
  while (i < n) {
    const c = src[i];
    const c2 = src[i + 1];
    if (c === '/' && c2 === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && c2 === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
    if (c === '"' || c === "'") {
      i++;
      while (i < n && src[i] !== c && src[i] !== '\n') { if (src[i] === '\\') i++; i++; }
      i++;
      prev = '"'; prevWord = '';
      continue;
    }
    if (c === '`') { i++; const r = readTemplate(); if (r !== 'expr') { prev = '"'; prevWord = ''; } continue; }
    if (c === '/' && canStartRegex()) {
      i++;
      let inClass = false;
      while (i < n && src[i] !== '\n') {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === '[') inClass = true;
        else if (src[i] === ']') inClass = false;
        else if (src[i] === '/' && !inClass) break;
        i++;
      }
      i++;
      while (i < n && /[a-z]/.test(src[i])) i++;
      prev = '"'; prevWord = '';
      continue;
    }
    if (c === '{') depth++;
    if (c === '}') {
      depth--;
      if (tmpl.length && tmpl[tmpl.length - 1] === depth) {
        tmpl.pop();
        i++;
        const r = readTemplate();
        if (r !== 'expr') { prev = '"'; prevWord = ''; }
        continue;
      }
    }
    mask[i] = 1;
    if (!/\s/.test(c)) {
      if (/[A-Za-z_$0-9]/.test(c)) {
        let j = i;
        while (j < n && /[A-Za-z_$0-9]/.test(src[j])) { mask[j] = 1; j++; }
        prevWord = src.slice(i, j);
        prev = c;
        i = j;
        continue;
      }
      prev = c;
      prevWord = '';
    }
    i++;
  }
  return mask;
}

function shadowsMath(src, mask) {
  // declarations / parameters / bindings named Math in code
  let code = '';
  for (let i = 0; i < src.length; i++) code += mask[i] ? src[i] : (src[i] === '\n' ? '\n' : ' ');
  if (/\b(?:const|let|var|function|class)\s+Math\b/.test(code)) return true;
  if (/\bimport\b[^;]*\bMath\b[^;]*\bfrom\b/.test(code)) return true;
  if (/[({,]\s*Math\s*[,)}=]/.test(code) && /(?:=>|function\b|\bcatch\b)/.test(code)) {
    // Math used as a parameter / destructured binding: be conservative and treat as shadowing
    if (/(?:\(|,)\s*Math\s*(?:,|\)\s*(?:=>|\{))/.test(code) || /\(\s*\{[^}]*\bMath\b[^}]*\}\s*\)/.test(code)) return true;
  }
  return false;
}

function rewrite(src) {
  const mask = codeMask(src);
  const shadow = shadowsMath(src, mask);
  const re = new RegExp(`(?<![\\w$.])Math\\.(${FNS.join('|')})(\\s*)\\(`, 'g');
  const reRef = new RegExp(`(?<![\\w$.])Math\\.(${FNS.join('|')})(?![\\w$])(?!\\s*\\()`, 'g');
  const counts = {};
  const sites = [];
  let nonCall = 0;
  let out = '';
  let last = 0;
  let m;
  while ((m = re.exec(src))) {
    if (!mask[m.index]) continue;
    out += src.slice(last, m.index) + 'detMath.' + m[1] + m[2] + '(';
    last = m.index + m[0].length;
    counts[m[1]] = (counts[m[1]] || 0) + 1;
    sites.push({ index: m.index, name: m[1] });
  }
  out += src.slice(last);
  while ((m = reRef.exec(src))) if (mask[m.index]) nonCall++;
  return { out, counts, total: sites.length, sites, shadow, nonCall };
}

function addImport(src, file) {
  if (/\bdetMath\b[^;\n]*from\s*['"][^'"]*detMath(?:\.js)?['"]/.test(src)) return src;
  let rel = path.relative(path.dirname(file), DETMATH).split(path.sep).join('/');
  if (!rel.startsWith('.')) rel = './' + rel;
  const eol = src.includes('\r\n') ? '\r\n' : '\n';
  const line = `import { detMath } from '${rel}';`;
  const mask = codeMask(src);
  const re = /^import\b[\s\S]*?(?:from\s*)?(['"])[^'"\n]+\1\s*;?[ \t]*(?:\r?\n|$)/gm;
  let end = -1;
  let m;
  while ((m = re.exec(src))) if (mask[m.index]) end = m.index + m[0].length;
  if (end >= 0) {
    const sep = src.slice(0, end).endsWith('\n') ? '' : eol;
    return src.slice(0, end) + sep + line + eol + src.slice(end);
  }
  // no imports: after a shebang / 'use strict' / leading comment block
  let pos = 0;
  const lead = /^(?:#![^\n]*\r?\n)?(?:\s*(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/|['"]use strict['"];?)[ \t]*\r?\n)*/.exec(src);
  if (lead) pos = lead[0].length;
  return src.slice(0, pos) + line + eol + src.slice(pos);
}

// ---- import graph from the sim worker entry ---------------------------------------------------
function importGraph(entry) {
  const seen = new Set();
  const stack = [entry];
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f) || !f.startsWith(SRC)) continue;
    seen.add(f);
    const src = fs.readFileSync(f, 'utf8');
    const mask = codeMask(src);
    const re = /(?:\bimport\s*(?:[\w${},*\s]+\s*from\s*)?|\bexport\s*(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*|\bimport\s*\(\s*)(['"])(\.[^'"\n]+)\1/g;
    let m;
    while ((m = re.exec(src))) {
      if (!mask[m.index]) continue;
      const r = resolveImport(f, m[2]);
      if (r && !seen.has(r)) stack.push(r);
    }
  }
  return seen;
}

// ---- main -------------------------------------------------------------------------------------
const graph = importGraph(ENTRY);
const targets = new Set();
for (const d of DIRS) for (const f of walk(path.join(SRC, d))) targets.add(f);
const graphExtra = [];
for (const f of graph) {
  const rel = path.relative(SRC, f).split(path.sep);
  if (GRAPH_DIRS.includes(rel[0])) targets.add(f);
  else if (!DIRS.includes(rel[0])) graphExtra.push(path.relative(ROOT, f).split(path.sep).join('/'));
}
targets.delete(DETMATH);

let totalCalls = 0;
let filesChanged = 0;
const perFn = {};
const skipped = [];
let nonCallTotal = 0;
const rows = [];
for (const f of [...targets].sort()) {
  const src = fs.readFileSync(f, 'utf8');
  if (!/\bMath\./.test(src)) continue;
  const r = rewrite(src);
  if (r.total === 0 && r.nonCall === 0) continue;
  const rel = path.relative(ROOT, f).split(path.sep).join('/');
  if (r.shadow) { skipped.push(`${rel} (shadows Math, ${r.total} calls)`); continue; }
  nonCallTotal += r.nonCall;
  if (r.total === 0) { if (r.nonCall) rows.push({ rel, total: 0, nonCall: r.nonCall }); continue; }
  rows.push({ rel, total: r.total, nonCall: r.nonCall, counts: r.counts });
  for (const [k, v] of Object.entries(r.counts)) perFn[k] = (perFn[k] || 0) + v;
  totalCalls += r.total;
  filesChanged++;
  if (LIST) {
    const lines = src.split('\n');
    for (const s of r.sites) {
      const ln = src.slice(0, s.index).split('\n').length;
      console.log(`  ${rel}:${ln}: ${lines[ln - 1].trim().slice(0, 110)}`);
    }
  }
  if (WRITE) fs.writeFileSync(f, addImport(r.out, f));
}

for (const r of rows) {
  if (r.total === 0) { console.log(`${String(0).padStart(5)}  ${r.rel}  (${r.nonCall} non-call reference(s) left alone)`); continue; }
  const detail = Object.entries(r.counts).map(([k, v]) => `${k}:${v}`).join(' ');
  console.log(`${String(r.total).padStart(5)}  ${r.rel}  [${detail}]${r.nonCall ? `  (+${r.nonCall} non-call refs left alone)` : ''}`);
}
console.log('');
console.log(`${WRITE ? 'WROTE' : 'DRY RUN'}: ${totalCalls} calls in ${filesChanged} files (of ${targets.size} files in scope; ${graph.size} files in the sim-worker import graph)`);
console.log('per function: ' + (Object.entries(perFn).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}=${v}`).join(' ') || 'none'));
if (nonCallTotal) console.log(`non-call references left alone: ${nonCallTotal}`);
if (skipped.length) console.log('skipped (shadow Math):\n  ' + skipped.join('\n  '));
if (graphExtra.length) console.log(`in the sim import graph but outside the rewrite scope (${graphExtra.length}); not touched. Examples:\n  ` + graphExtra.slice(0, 8).join('\n  '));
if (!WRITE) console.log('\n(dry run: nothing written; pass --write to apply)');
