#!/usr/bin/env node
// head-link-check: does the COMMITTED tree link? Reads every src/**/*.js|mjs at a git revision (default
// HEAD) straight from git objects, so other agents' uncommitted edits in the shared folder cannot hide or
// cause a red. For each static relative import it checks that the target file exists at that revision and
// that every named import is exported by it (export function/const/let/class/async function, export { a as b },
// export * re-exports are followed). It is the push gate's "HEAD loads" check: seconds, no boot.
//   node scripts/fleet/head-link-check.mjs [rev]        exit 0 = links, 1 = broken links listed
import { execFileSync } from 'node:child_process';
import { posix as path } from 'node:path';

const rev = process.argv[2] || 'HEAD';
const git = (args, input) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 30, input });

const files = git(['ls-tree', '-r', '--name-only', rev, '--', 'src'])
  .split('\n').filter((f) => /\.(m?js)$/.test(f));
const fileSet = new Set(files);
const blobs = git(['cat-file', '--batch'], files.map((f) => `${rev}:${f}`).join('\n') + '\n');

// Parse the --batch stream: "<sha> blob <size>\n<content>\n" per object.
const src = new Map();
{
  let k = 0;
  const buf = blobs;
  let pos = 0;
  while (pos < buf.length && k < files.length) {
    const nl = buf.indexOf(10, pos);
    const header = buf.slice(pos, nl).toString('utf8');
    const size = Number(header.split(' ')[2]);
    src.set(files[k], buf.slice(nl + 1, nl + 1 + size).toString('utf8'));
    pos = nl + 1 + size + 1; k += 1;
  }
}

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
const exportsCache = new Map();
function exportsOf(file, seen = new Set()) {
  if (exportsCache.has(file)) return exportsCache.get(file);
  if (seen.has(file)) return { names: new Set(), open: true };
  seen.add(file);
  const text = stripComments(src.get(file) || '');
  const names = new Set(); let open = false;
  for (const m of text.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  for (const m of text.matchAll(/export\s+(?:const|let|var)\s*\{([^}]*)\}/g)) for (const p of m[1].split(',')) { const n = p.split(':').pop().trim().split('=')[0].trim(); if (n) names.add(n); }
  if (/export\s+default\b/.test(text)) names.add('default');
  for (const m of text.matchAll(/export\s*\{([^}]*)\}(?:\s*from\s*['"]([^'"]+)['"])?/g)) {
    for (const p of m[1].split(',')) { const parts = p.trim().split(/\s+as\s+/); const n = (parts[1] || parts[0] || '').trim(); if (n) names.add(n); }
  }
  for (const m of text.matchAll(/export\s*\*\s*(?:as\s+([A-Za-z_$][\w$]*)\s*)?from\s*['"]([^'"]+)['"]/g)) {
    if (m[1]) { names.add(m[1]); continue; }
    const target = resolve(file, m[2]);
    if (!target || !fileSet.has(target)) { open = true; continue; }
    const sub = exportsOf(target, seen);
    for (const n of sub.names) if (n !== 'default') names.add(n);
    if (sub.open) open = true;
  }
  const out = { names, open };
  exportsCache.set(file, out);
  return out;
}
function resolve(from, spec) {
  if (!spec.startsWith('.')) return null;
  return path.normalize(path.join(path.dirname(from), spec));
}

const broken = [];
for (const file of files) {
  const text = stripComments(src.get(file) || '');
  for (const m of text.matchAll(/import\s+([\s\S]*?)\s+from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|export\s*(?:\*|\{[^}]*\})\s*from\s*['"]([^'"]+)['"]/g)) {
    const spec = m[2] || m[3] || m[4];
    const target = resolve(file, spec);
    if (!target) continue;
    if (!fileSet.has(target)) {
      if (/\.(m?js)$/.test(target)) broken.push(`${file}: missing module ${spec}`);
      continue;
    }
    if (!m[1]) continue;
    const brace = /\{([\s\S]*)\}/.exec(m[1]);
    const wanted = [];
    if (brace) for (const p of brace[1].split(',')) { const n = p.trim().split(/\s+as\s+/)[0].trim(); if (n && n !== 'default' && !n.startsWith('type ')) wanted.push(n); }
    const head = m[1].replace(/\{[\s\S]*\}/, '').replace(/\*\s+as\s+[\w$]+/, '').replace(/,/g, ' ').trim();
    if (head) wanted.push('default');
    if (!wanted.length) continue;
    const ex = exportsOf(target);
    if (ex.open) continue;
    for (const n of wanted) if (!ex.names.has(n)) broken.push(`${file}: ${target} has no export "${n}"`);
  }
}
if (broken.length) {
  console.log(`head-link-check ${rev}: ${broken.length} broken link(s)`);
  for (const b of broken.slice(0, 200)) console.log('  ' + b);
  process.exit(1);
}
console.log(`head-link-check ${rev}: ${files.length} files link`);
