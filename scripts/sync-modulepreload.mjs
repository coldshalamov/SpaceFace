#!/usr/bin/env node
// Keep the browser's preload hints on the same dependency graph as the title
// loader. Hints trigger fetch and compile only. The boot entries still own evaluation.
// Run with --check for a read-only comparison.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { sourceModulePath, titleClosure } from './gen-game-graph-waves.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const INDEX = join(root, 'index.html');
const BEGIN = '<!-- modulepreload:registry:begin -->';
const END = '<!-- modulepreload:registry:end -->';

function preloadedHrefs(html) {
  const set = new Set();
  for (const m of html.matchAll(/<link\s+rel="modulepreload"(?:\s+fetchpriority="[^"]+")?\s+href="([^"]+)"\s*\/>/g)) {
    set.add(m[1]);
  }
  return set;
}

const html = readFileSync(INDEX, 'utf8');
// The managed block must not count itself as coverage — compute main-wave hrefs from the
// document with the generated block removed.
const beginIdx = html.indexOf(BEGIN);
const endIdx = html.indexOf(END);
const htmlSansBlock = beginIdx !== -1 && endIdx > beginIdx
  ? html.slice(0, beginIdx) + html.slice(endIdx + END.length)
  : html;
// The document importmap is the specifiers' source of truth — bare imports resolve through
// it exactly as the browser resolves them, so the walker covers the same graph.
const seen = preloadedHrefs(htmlSansBlock);
const wanted = [];
const installed = existsSync(sourceModulePath('node_modules/'));
for (const path of titleClosure()) {
  const href = './' + path;
  if (seen.has(href)) continue;
  if (!existsSync(sourceModulePath(path))) {
    if (!installed && path.startsWith('node_modules/')) continue;
    throw new Error('Missing title module ' + path);
  }
  seen.add(href);
  wanted.push(href);
}
const hasBlock = beginIdx !== -1 && endIdx > beginIdx;
const normLines = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
const beginLine = hasBlock ? html.lastIndexOf('\n', beginIdx) + 1 : 0;
const current = hasBlock ? html.slice(beginLine, endIdx + END.length) : '';

// A deps-absent machine cannot resolve /node_modules/ targets — every committed node_modules
// href would read as 'stale' and a rewrite would silently drop the hints. Preserve the
// committed set verbatim (rewrites keep it, --check exempts it from drift); the walk still
// covers the /src/ + /vendor/ closure, and the warning flags the run as non-authoritative.
if (!installed) {
  if (hasBlock) {
    const preserved = [...current.matchAll(/href="([^"]+)"/g)]
      .map((m) => m[1])
      .filter((href) => href.includes('/node_modules/'));
    for (const href of preserved) {
      if (!seen.has(href)) {
        seen.add(href);
        wanted.push(href);
      }
    }
  }
  console.warn('[modulepreload] node_modules absent — /node_modules/ hrefs unverifiable; preserving committed entries. Re-run with dependencies installed for an authoritative sync.');
}

// Emit the block sorted: its content becomes a pure function of the covered set, so a
// regeneration on an identical set (e.g. a PR merge ref whose src tree only reorders
// discovery) cannot produce order-only drift.
wanted.sort();

const block = [
  `  ${BEGIN}`,
  ...wanted.map((href) => `  <link rel="modulepreload" fetchpriority="low" href="${href}" />`),
  `  ${END}`,
].join('\n');

const drift = normLines(current) !== normLines(block);
const check = process.argv.includes('--check');

if (check) {
  if (drift) {
    const wantedSet = new Set(wanted);
    const currentSet = new Set([...current.matchAll(/href="([^"]+)"/g)].map((m) => m[1]));
    for (const href of wantedSet) if (!currentSet.has(href)) console.error(`[modulepreload] missing source-closure import: ${href}`);
    for (const href of currentSet) if (!wantedSet.has(href)) console.error(`[modulepreload] stale source-closure preload: ${href}`);
    if (!hasBlock) console.error('[modulepreload] no managed source-closure block found');

    console.error('[modulepreload] run `node scripts/sync-modulepreload.mjs` to regenerate.');
    process.exit(1);
  }
  console.log(`[modulepreload] in sync — ${wanted.length} source-closure imports covered.`);
  process.exit(0);
}

if (!drift) {
  console.log(`[modulepreload] already in sync (${wanted.length} eager source imports).`);
  process.exit(0);
}

let next;
if (hasBlock) {
  next = html.slice(0, beginLine) + block + html.slice(endIdx + END.length);
} else {
  // First install: anchor the generated block just before </head>.
  next = html.replace('</head>', `${block}\n</head>`);
}
writeFileSync(INDEX, next);
console.log(`[modulepreload] wrote ${wanted.length} source-closure preloads to index.html.`);
