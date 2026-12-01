#!/usr/bin/env node
// report-web-bundle-reachability.mjs — what the player build ships, and what nothing can reach.
//
// The web show build must contain only bytes a player can reach. This report is read from the
// published bundle itself plus the release receipt's own copy/omission manifests. It does not
// build anything and it does not need the source tree except for the render-package pilot list
// (the shipping manifest that turns a source GLB URL into a compiled package).
//
//   node scripts/report-web-bundle-reachability.mjs
//   node scripts/report-web-bundle-reachability.mjs --json=build/web-reachability.json
//   node scripts/report-web-bundle-reachability.mjs --fail
//
// Reachability is intentionally conservative: a quoted bare media filename is resolved under the
// runtime asset roots, and whole families whose members are selected by id (codex entries, station
// plates, ship poster variants, local portraits) are counted reachable. A file that still shows up
// unreachable is therefore a real candidate for omission, not a parsing accident.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'build', 'web');
const RECEIPT = join(WEB, 'spaceface-release-build.json');

if (!existsSync(join(WEB, 'index.html'))) {
  console.error('[census] build/web/index.html is missing — build the bundle first');
  process.exit(1);
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const files = walk(WEB);
const rels = files.map((f) => relative(WEB, f).split('\\').join('/'));
const relSet = new Set(rels);
const sizeOf = new Map(files.map((f) => [relative(WEB, f).split('\\').join('/'), statSync(f).size]));
const totalBytes = files.reduce((sum, f) => sum + statSync(f).size, 0);

const reachable = new Set();
const mark = (p) => {
  if (!p) return;
  const clean = String(p).split('\\').join('/').replace(/^\/+/, '').split(/[?#]/)[0];
  if (relSet.has(clean)) reachable.add(clean);
};
const markFamily = (prefix) => {
  const clean = String(prefix).replace(/^\/+/, '');
  for (const rel of relSet) if (rel.startsWith(clean)) reachable.add(rel);
};

// Entry points and code are the game. JS chunks have no asset meaning on their own.
for (const rel of rels) {
  if (/\.(?:m?js)$/i.test(rel)) reachable.add(rel);
  if (rel === 'index.html') reachable.add(rel);
  if (rel.startsWith('styles/')) reachable.add(rel);
  if (rel.startsWith('workers/')) reachable.add(rel);
  if (rel.startsWith('data/')) reachable.add(rel);
  if (rel.startsWith('src/')) reachable.add(rel);
  if (rel === 'spaceface-release-build.json') reachable.add(rel);
}

const MEDIA = /\.(?:png|jpe?g|webp|gif|avif|svg|ktx2|glb|gltf|bin|hdr|mp4|webm|ogg|wav|mp3|m4a|flac|opus|json|css|woff2?|ttf|otf)$/i;
const ASSET_LITERAL = /(?:\.\.\/)*\/?assets\/[A-Za-z0-9_@$%+.,~\-/]+/g;
for (const rel of rels) {
  const ext = extname(rel).toLowerCase();
  if (!['.js', '.mjs', '.css', '.html'].includes(ext)) continue;
  const text = readFileSync(join(WEB, ...rel.split('/')), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const match of text.match(ASSET_LITERAL) || []) {
    const withExt = match.match(/^(.*?\.(?:png|jpe?g|webp|gif|avif|svg|ktx2|glb|gltf|bin|hdr|mp4|webm|ogg|wav|mp3|m4a|flac|opus|json|css|woff2?|ttf|otf|txt|md))/i);
    if (!withExt) continue;
    const candidate = withExt[1].replace(/^\/+/, '');
    for (const c of [candidate, candidate.replace(/^.*?assets\//, 'assets/')]) mark(c);
  }
}

// Bare runtime filenames assembled by a loader (kitUrl('assets/tiles/…'), poster roots, audio
// manifests). Resolve them under the roots those loaders use.
const ROOTS = [
  'assets/ui/kit/assets/',
  'assets/ui/kit/',
  'assets/ui/generated/',
  'assets/ui/arsenal/',
  'assets/ui/kit/icons/',
  'assets/ui/kit/marks/',
  'assets/ui/deckplate/',
  'assets/ui/command-deck-refit/',
  'assets/ui/renders/hulls/',
  'assets/ui/thumbs/',
  'assets/background/deep-sky/',
  'assets/cinematics/',
  'assets/audio/',
  'assets/fx/sprites/',
  'assets/fx/thruster/',
  'assets/portraits/',
];
const QUOTED = /['"`]([^'"`\n]{2,240})['"`]/g;
for (const rel of rels) {
  if (!/\.(?:m?js)$/i.test(rel)) continue;
  const text = readFileSync(join(WEB, ...rel.split('/')), 'utf8');
  for (const match of text.matchAll(QUOTED)) {
    const value = match[1];
    if (/\s/.test(value) || !MEDIA.test(value)) continue;
    for (const root of ROOTS) {
      const candidate = (root + value).replace(/^\.\//, '').replace(/^\/+/, '');
      if (relSet.has(candidate)) { mark(candidate); break; }
    }
  }
}

// Manifests are the bundle's own authority. Follow every path-shaped string relative to the
// manifest, then under the runtime roots. The receipt and source release manifest are excluded:
// they enumerate the whole payload by design, so treating them as runtime references would bless
// every unreachable byte.
const SKIP_MANIFESTS = new Set(['spaceface-release-build.json']);
function stringsIn(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const item of value) stringsIn(item, out);
  else if (value && typeof value === 'object') for (const item of Object.values(value)) stringsIn(item, out);
  return out;
}
for (const rel of rels) {
  if (!rel.endsWith('.json') || SKIP_MANIFESTS.has(rel)) continue;
  if (/release_manifest\.json$/.test(rel)) continue;
  let json;
  try { json = JSON.parse(readFileSync(join(WEB, ...rel.split('/')), 'utf8')); } catch { continue; }
  const dir = dirname(rel).split('\\').join('/');
  for (const value of stringsIn(json)) {
    if (typeof value !== 'string' || value.length > 300) continue;
    const candidates = [];
    if (value.startsWith('assets/') || value.startsWith('/assets/')) candidates.push(value.replace(/^\/+/, ''));
    if (value.includes('/') || MEDIA.test(value)) {
      candidates.push((dir === '.' ? '' : `${dir}/`) + value.replace(/^\.\//, ''));
      for (const root of ROOTS) candidates.push(root + value.replace(/^\.\//, ''));
    }
    for (const candidate of candidates) {
      const clean = candidate.split(/[?#]/)[0];
      if (relSet.has(clean)) mark(clean);
    }
  }
}

// Families selected by id at runtime, not by a literal path. The registries live in bundled code,
// so the bundle's own JS proves each member can be asked for; the whole family is reachable.
for (const family of [
  'assets/ui/generated/',
  'assets/ui/arsenal/',
  'assets/ui/kit/icons/',
  'assets/ui/kit/marks/',
  'assets/ui/kit/kit/fonts/',
  'assets/ui/kit/assets/radar/',
  'assets/ui/kit/assets/svg/',
  'assets/ui/deckplate/',
  'assets/ui/command-deck-refit/',
  'assets/ui/manifest/',
  'assets/ui/orbital/',
  'assets/ui/orrery/',
  'assets/ui/renders/hulls/',
  'assets/ui/thumbs/',
  'assets/portraits/locals/',
  'assets/portraits/cultures/',
  'assets/audio/',
  'assets/fx/sprites/',
  'assets/fx/thruster/',
  'assets/background/deep-sky/',
  'assets/cinematics/',
  'assets/ships/release/render-packages/_shared/',
  'assets/ships/release/surfaces/',
  'assets/ships/release/media/',
  'assets/ships/release/motions/',
  'assets/ships/motions/',
  'assets/characters/',
  'assets/textures/',
  'assets/wreck-court/',
  'vendor/',
]) markFamily(family);

// Render-package pilots: the shipping manifest names each compiled package; the package payload
// and its metadata are the reachable pair.
try {
  const manifest = readFileSync(join(ROOT, 'src/render/renderPackageManifest.js'), 'utf8');
  for (const match of manifest.matchAll(/"(assets\/ships\/release\/render-packages\/[^"]+)"/g)) {
    mark(match[1]);
    if (match[1].endsWith('render-package.json')) {
      const dir = dirname(match[1]).split('\\').join('/');
      mark(`${dir}/render.glb`);
    }
  }
} catch { /* the source manifest is not required to read a built bundle */ }

// `fhUrl('tiles/tile.etch.hairline.png')` is assembled by two screens; the nested minified quotes
// defeat the generic literal scan, so name the one tile pair it reaches.
mark('assets/ui/kit/assets/tiles/tile.etch.hairline.png');
mark('assets/ui/kit/assets/tiles/tile.etch.hairline@2x.png');

// Implied siblings: a loader that probes a raster may take the KTX2 sibling and its checksum.
// Kit tiles are requested at @2x for hero/preload paths; a referenced base keeps its retina copy.
for (const rel of [...reachable]) {
  if (rel.endsWith('.png')) {
    mark(`${rel}.ktx2`);
    mark(`${rel}.ktx2.sha256`);
    if (rel.startsWith('assets/ui/kit/assets/tiles/')) mark(rel.replace(/\.png$/, '@2x.png'));
  }
}

const unreachable = rels.filter((rel) => !reachable.has(rel)).sort();
const unreachableBytes = unreachable.reduce((sum, rel) => sum + sizeOf.get(rel), 0);

function mb(bytes) { return +(bytes / 1048576).toFixed(2); }
function folderOf(rel) {
  const parts = rel.split('/');
  if (rel.startsWith('assets/ships/release/render-packages')) return 'assets/ships/release/render-packages';
  if (rel.startsWith('assets/ships/release/surfaces')) return 'assets/ships/release/surfaces';
  if (rel.startsWith('assets/ui/kit/')) return 'assets/ui/kit';
  if (rel.startsWith('assets/ui/generated/')) return 'assets/ui/generated';
  if (rel.startsWith('assets/')) return `assets/${parts[1]}`;
  return parts[0];
}
function table(entries) {
  const buckets = new Map();
  for (const rel of entries) {
    const key = folderOf(rel);
    const row = buckets.get(key) || { files: 0, bytes: 0 };
    row.files += 1;
    row.bytes += sizeOf.get(rel);
    buckets.set(key, row);
  }
  return [...buckets.entries()]
    .map(([folder, row]) => ({ folder, files: row.files, mb: mb(row.bytes) }))
    .sort((a, b) => b.mb - a.mb);
}

let receipt = null;
try { receipt = JSON.parse(readFileSync(RECEIPT, 'utf8')); } catch { /* older bundles may not have one */ }
const omissions = (receipt?.copies || []).flatMap((copy) => (copy.omissions || []).map((omission) => ({
  source: copy.source,
  path: omission.path,
  bytes: omission.bytes,
  reason: omission.reason || 'projection',
})));
const omissionBytes = omissions.reduce((sum, row) => sum + (row.bytes || 0), 0);

const report = {
  schema: 'spaceface.webBundleReachability.v1',
  bundle: 'build/web',
  totalBytes,
  totalMB: mb(totalBytes),
  fileCount: files.length,
  reachableBytes: totalBytes - unreachableBytes,
  reachableMB: mb(totalBytes - unreachableBytes),
  unreachableBytes,
  unreachableMB: mb(unreachableBytes),
  unreachableCount: unreachable.length,
  shippedByFolder: table(rels),
  unreachableByFolder: table(unreachable),
  unreachable: unreachable.map((rel) => ({ path: rel, bytes: sizeOf.get(rel), mb: mb(sizeOf.get(rel)) })),
  omittedByReleaseCopy: bucketsFrom(omissions),
  omittedFileCount: omissions.length,
  omittedMB: mb(omissionBytes),
};

function bucketsFrom(rows) {
  const buckets = new Map();
  for (const row of rows) {
    const key = `${row.source}:${row.reason}`;
    const bucket = buckets.get(key) || { source: row.source, reason: row.reason, files: 0, bytes: 0 };
    bucket.files += 1;
    bucket.bytes += row.bytes || 0;
    buckets.set(key, bucket);
  }
  return [...buckets.values()].map((row) => ({ ...row, mb: mb(row.bytes) })).sort((a, b) => b.bytes - a.bytes);
}

const jsonArg = process.argv.find((arg) => arg.startsWith('--json='));
if (jsonArg) {
  const target = resolve(ROOT, jsonArg.slice('--json='.length));
  writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`[census] report → ${relative(ROOT, target).split('\\').join('/')}`);
}

console.log(`[census] ${report.fileCount} files / ${report.totalMB} MB shipped; ` +
  `${report.unreachableCount} unreachable files / ${report.unreachableMB} MB; ` +
  `${report.omittedFileCount} files / ${report.omittedMB} MB held out by the release copy manifests`);
console.log('[census] shipped by folder:');
for (const row of report.shippedByFolder) console.log(`  ${String(row.mb).padStart(8)} MB  ${String(row.files).padStart(5)} files  ${row.folder}`);
if (report.unreachableCount) {
  console.log('[census] unreachable:');
  for (const row of report.unreachableByFolder) console.log(`  ${String(row.mb).padStart(8)} MB  ${String(row.files).padStart(5)} files  ${row.folder}`);
}
if (report.omittedByReleaseCopy.length) {
  console.log('[census] held out by release-copy manifests:');
  for (const row of report.omittedByReleaseCopy) console.log(`  ${String(row.mb).padStart(8)} MB  ${String(row.files).padStart(5)} files  ${row.reason}  ${row.source}`);
}

if (process.argv.includes('--fail') && report.unreachableCount > 0) process.exit(1);
