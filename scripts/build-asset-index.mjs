// The one build-time asset index: src/render/assetIndex.json.
//
// Derived byte-for-byte from assets/ships/render-packages/pilots.json, flight-static-v3.json and
// each packaged render-package.json. First-party assets verify here, at build time; nothing at
// runtime hashes the game's own files (the loader trusts the pinned contentHash). `--check`
// re-derives the index from those inputs and compares bytes — no GLB recompile, no worker.
//
// Deterministic output: one line per asset, sorted keys, sorted fields, LF. Consumers read it
// through src/render/assetIndex.js (the three-free leaf), re-exported by renderPackageLoader.js.

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ASSET_INDEX_RELATIVE_PATH = 'src/render/assetIndex.json';
const WHOLE_SHIP_RELEASES = 'src/data/wholeShipReleases.json';
export const ASSET_INDEX_SCHEMA = 'spaceface.assetIndex.v1';

const REPO_ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)));
const DEFAULT_PILOTS_MANIFEST = 'assets/ships/render-packages/pilots.json';
const DEFAULT_FLIGHT_STATIC_MANIFEST = 'assets/ships/render-packages/flight-static-v3.json';

// Bounds carry four decimal places; a missing or non-finite component reads as 0 rather than
// poisoning the row with NaN.
function round4(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 10000) / 10000 : 0;
}

/**
 * One index row for one packaged asset. Fields are inserted in sorted order so
 * `JSON.stringify(row)` emits them sorted on its single line. `key` rides the row in memory
 * (the brief's rows carry `.key`) but is stripped on serialization — in the JSON the object
 * key is the key.
 */
export function assetIndexRow(pilot, metadata, { flightStaticV3 = false } = {}) {
  if (!pilot || typeof pilot !== 'object' || !metadata || typeof metadata !== 'object') {
    throw new Error('assetIndexRow requires a pilot and its compiled render-package metadata.');
  }
  const render = metadata.render || {};
  const runtime = metadata.runtime || {};
  const boundsMin = Array.isArray(runtime.bounds?.min) ? runtime.bounds.min : [];
  const boundsMax = Array.isArray(runtime.bounds?.max) ? runtime.bounds.max : [];
  let tris = 0;
  for (const geometry of metadata.geometry || []) {
    if (!geometry || geometry.materialPipelineKey === 'non-render') continue;
    tris += Math.floor((geometry.indexed ? geometry.indexCount : geometry.vertexCount) / 3);
  }
  const sockets = (metadata.anchors || [])
    .filter((anchor) => anchor?.kind === 'socket' && typeof anchor.nodeName === 'string' && anchor.nodeName !== '')
    .map((anchor) => anchor.nodeName)
    .sort();
  return {
    assetId: pilot.assetId,
    bounds: [
      round4(boundsMin[0]), round4(boundsMin[1]), round4(boundsMin[2]),
      round4(boundsMax[0]), round4(boundsMax[1]), round4(boundsMax[2]),
    ],
    bytes: render.bytes,
    ...(flightStaticV3 ? { flightStaticV3: true } : {}),
    hash: metadata.contentHash,
    key: pilot.key,
    metadataUrl: pilot.metadataUrl,
    releaseGlb: `${pilot.outputDir}/${render.uri}`,
    runtimeAssetId: pilot.runtimeAssetId,
    // Only the flight-static packages pin a runtime hash; the rest never bind one.
    ...(flightStaticV3 ? { runtimeHash: metadata.runtimeHash } : {}),
    slot: pilot.slot,
    sockets,
    sourceSha256: pilot.releaseSha256,
    sourceUrl: pilot.sourceUrl,
    tris,
  };
}

/** The exact bytes written to src/render/assetIndex.json. */
export function serializeAssetIndex(rows) {
  const sorted = [...rows].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const lines = sorted.map((row) => `${JSON.stringify(row.key)}:${JSON.stringify({ ...row, key: undefined })}`);
  return `{"schema":"${ASSET_INDEX_SCHEMA}","assets":{\n${lines.join(',\n')}\n}}\n`;
}

// Workers need to know which files exist and whether a hull still matches its
// measured collision model. Derive both answers from the same release rows.
export function serializeWholeShipReleases(rows) {
  const parts = 'assets/ships/release/parts/';
  const files = rows.filter(row => row.sourceUrl.startsWith(parts + 'wholeships/'))
    .map(row => [row.sourceUrl.slice(parts.length), row.sourceSha256])
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return JSON.stringify(Object.fromEntries(files), null, 2) + '\n';
}

async function readJson(repoRoot, relativePath) {
  return JSON.parse(await readFile(resolve(repoRoot, relativePath), 'utf8'));
}

/** Read pilots.json + every packaged render-package.json and derive the index rows. */
export async function readAssetIndexRows({ repoRoot = REPO_ROOT } = {}) {
  const pilotsManifest = await readJson(repoRoot, DEFAULT_PILOTS_MANIFEST);
  const flightStatic = await readJson(repoRoot, DEFAULT_FLIGHT_STATIC_MANIFEST);
  const flightStaticKeys = new Set(flightStatic.packages || []);
  return Promise.all(pilotsManifest.pilots.map(async (pilot) => {
    const metadata = await readJson(repoRoot, pilot.metadataUrl);
    return assetIndexRow(pilot, metadata, { flightStaticV3: flightStaticKeys.has(pilot.key) });
  }));
}

/**
 * Emit or verify src/render/assetIndex.json. `check: true` re-derives the index from the
 * packaged inputs and throws if the committed file differs by a single byte.
 */
export async function buildAssetIndex(options = {}) {
  const check = options.check === true;
  const repoRoot = resolve(options.repoRoot || REPO_ROOT);
  const rows = await readAssetIndexRows({ repoRoot });
  await publish(repoRoot, ASSET_INDEX_RELATIVE_PATH, serializeAssetIndex(rows), check);
  await publish(repoRoot, WHOLE_SHIP_RELEASES, serializeWholeShipReleases(rows), check);
  return Object.freeze({ count: rows.length, action: check ? 'fresh' : 'written' });
}

async function publish(repoRoot, path, source, check) {
  const target = resolve(repoRoot, path);
  if (check) {
    if (await readFile(target, 'utf8') !== source) {
      throw new Error(path + ' is stale. Run node scripts/build-asset-index.mjs.');
    }
    return;
  }
  // The dev server may be serving this module while packages publish. Replace a complete
  // sibling file instead of truncating the live module (also avoids Windows reader locks).
  await mkdir(dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  try {
    await writeFile(temporary, source, { flag: 'wx' });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}

export function parseAssetIndexArgs(argv) {
  const unknown = argv.filter((arg) => arg !== '--check');
  if (unknown.length) throw new Error(`Unknown asset-index option: ${unknown.join(', ')}`);
  return { check: argv.includes('--check') };
}

async function main() {
  const options = parseAssetIndexArgs(process.argv.slice(2));
  const result = await buildAssetIndex(options);
  console.log(`asset-index: ${result.action} ${result.count} assets at ${ASSET_INDEX_RELATIVE_PATH}`);
  // The archetype tables derive from this index; the release build writes (or checks) them every
  // time. Imported after the index is written so the cook reads the fresh bytes.
  const { buildArchetypeTables, ARCHETYPE_TABLE_DIR } = await import('./build-archetype-table.mjs');
  const tables = await buildArchetypeTables(options);
  console.log(`archetype-table: ${tables.action} ${tables.count} files in ${ARCHETYPE_TABLE_DIR}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error?.stack || error);
    process.exitCode = 1;
  });
}
