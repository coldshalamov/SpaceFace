#!/usr/bin/env node
// head-link-check: does the COMMITTED tree link? Reads the static/re-export closure of src/**/*.js|mjs
// at a git revision (default HEAD) straight from git objects, so other agents' uncommitted edits in the
// shared folder cannot hide or cause a red. The closure may leave src/: JS modules reached through static
// imports or re-exports are lexed and checked wherever they live in the repo. Non-JS static targets (for
// example JSON) and dynamic imports are existence-only; dynamic expressions without one plain string are
// skipped, and unrelated modules outside the closure are never lexed. It is the push gate's "HEAD loads"
// check: seconds, no boot.
//   node scripts/fleet/head-link-check.mjs [rev]        exit 0 = links, 1 = broken links listed
// Parsing is es-module-lexer (a real lexer): the earlier regex version mis-read comments inside strings and,
// reading git's byte-sized blob stream as a string, passed a HEAD whose telekinesis system imported three
// names nobody exported (12-07).
import { execFileSync } from 'node:child_process';
import { posix as path } from 'node:path';
import { init, parse } from 'es-module-lexer';

const rev = process.argv[2] || 'HEAD';
await init();

const allRepoFiles = execFileSync('git', ['-c', 'core.quotepath=false', 'ls-tree', '-r', '--name-only', '--full-tree', rev], { encoding: 'utf8', maxBuffer: 1 << 30 })
  .split(/\r?\n/).filter(Boolean);
const isJs = (f) => /\.(m?js)$/.test(f);
const repoFiles = new Set(allRepoFiles);
const files = allRepoFiles.filter((f) => f.startsWith('src/') && isJs(f));
const fileSet = new Set(files);
const src = new Map();

// Raw bytes: <size> in the --batch header is in BYTES.
function fetchBlobs(paths) {
  if (!paths.length) return;
  const blobs = execFileSync('git', ['cat-file', '--batch'], { maxBuffer: 1 << 30, input: paths.map((f) => `${rev}:${f}`).join('\n') + '\n' });
  let k = 0; let pos = 0;
  while (pos < blobs.length && k < paths.length) {
    const nl = blobs.indexOf(0x0a, pos);
    if (nl < 0) break;
    const header = blobs.subarray(pos, nl).toString('utf8');
    if (header.endsWith(' missing')) { pos = nl + 1; k += 1; continue; }
    const size = Number(header.split(' ')[2]);
    src.set(paths[k], blobs.subarray(nl + 1, nl + 1 + size).toString('utf8'));
    pos = nl + 1 + size + 1; k += 1;
  }
}

const parsed = new Map();
const unparsable = [];
function lex(file) {
  if (parsed.has(file)) return parsed.get(file);
  let out = null;
  try { const [imports, exports] = parse(src.get(file) || '', file); out = { imports, exports }; } catch (e) { unparsable.push(`${file}: ${e.message}`); }
  parsed.set(file, out);
  return out;
}
const resolve = (from, spec) => (spec && spec.startsWith('.') ? path.normalize(path.join(path.dirname(from), spec)) : null);

// Static imports and re-exports pull JS modules anywhere in the committed tree into the checked closure.
let cursor = 0;
while (cursor < files.length) {
  const batch = files.slice(cursor); cursor = files.length;
  fetchBlobs(batch);
  for (const file of batch) {
    const p = lex(file); if (!p) continue;
    const enqueue = (specifier) => {
      const target = resolve(file, specifier);
      if (target && !fileSet.has(target) && isJs(target) && repoFiles.has(target)) {
        fileSet.add(target);
        files.push(target);
      }
    };
    for (const im of p.imports) {
      if (im.type === 'static' || im.type === 'reexport-star') enqueue(im.specifier);
    }
    for (const e of p.exports) {
      if ((e.type === 'reexport' || e.type === 'reexport-all') && e.from) enqueue(e.from);
    }
  }
}

const exportsCache = new Map();
function exportsOf(file, seen = new Set()) {
  if (exportsCache.has(file)) return exportsCache.get(file);
  if (seen.has(file)) return { names: new Set(), open: true };
  seen.add(file);
  const names = new Set(); let open = false;
  const p = lex(file);
  if (!p) open = true;
  else {
    for (const e of p.exports) {
      if (e.type === 'reexport-all') {
        const t = resolve(file, e.from);
        if (!t || !fileSet.has(t)) { open = true; continue; }
        const sub = exportsOf(t, seen);
        for (const n of sub.names) if (n !== 'default') names.add(n);
        if (sub.open) open = true;
      } else if (e.name) names.add(e.name);
    }
  }
  const out = { names, open };
  exportsCache.set(file, out);
  return out;
}

// Names an `import <clause> from '...'` statement asks for.
function importedNames(clause) {
  // The clause is one exact statement (lexer ranges), so comments inside it are safe to strip.
  const c = clause.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')
    .replace(/^import\s+/, '').replace(/\s+from\s*$/, '').trim();
  if (!c || /^type\s/.test(c)) return [];
  const wanted = [];
  const brace = /\{([\s\S]*)\}/.exec(c);
  if (brace) for (const p of brace[1].split(',')) { const n = p.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim(); if (n) wanted.push(n.replace(/^['"]|['"]$/g, '')); }
  const head = c.replace(/\{[\s\S]*\}/, '').replace(/\*\s*as\s+[\w$]+/, '').replace(/,/g, ' ').trim();
  if (head) wanted.push('default');
  return wanted;
}

const broken = [];
for (const file of files) {
  const p = lex(file);
  if (!p) continue;
  const text = src.get(file);
  for (const im of p.imports) {
    if (im.type === 'dynamic') {
      if (!im.specifier || im.glob) continue;
      const target = resolve(file, im.specifier);
      if (target && !repoFiles.has(target)) broken.push(`${file}: missing module ${im.specifier}`);
      continue;
    }
    if (im.type !== 'static' && im.type !== 'reexport-star') continue;
    const target = resolve(file, im.specifier);
    if (!target) continue;
    if (!fileSet.has(target)) {
      if (!repoFiles.has(target)) broken.push(`${file}: missing module ${im.specifier}`);
      continue;   // outside the JS closure (for example JSON): existence only
    }
    const stmt = text.slice(im.importStart, im.start - 1);
    if (!/^import\b/.test(stmt)) continue;   // export ... from: checked through the re-export records below
    const wanted = importedNames(stmt);
    if (!wanted.length) continue;
    const ex = exportsOf(target);
    if (ex.open) continue;
    for (const n of wanted) if (!ex.names.has(n)) broken.push(`${file}: ${target} has no export "${n}"`);
  }
  for (const e of p.exports) {
    if (e.type !== 'reexport' || !e.importName) continue;
    const target = resolve(file, e.from);
    if (!target || !fileSet.has(target)) continue;
    const ex = exportsOf(target);
    if (!ex.open && !ex.names.has(e.importName)) broken.push(`${file}: re-exports "${e.importName}" that ${target} does not export`);
  }
}
for (const u of unparsable) broken.push(`unparsable ${u}`);
if (broken.length) {
  console.log(`head-link-check ${rev}: ${broken.length} broken link(s)`);
  for (const b of broken.slice(0, 200)) console.log('  ' + b);
  process.exit(1);
}
console.log(`head-link-check ${rev}: ${files.length} files link`);
