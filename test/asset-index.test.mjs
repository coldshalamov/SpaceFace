// The one build-time asset index (src/render/assetIndex.json). First-party assets verify at
// build time through scripts/build-asset-index.mjs; the runtime reads rows in O(1) through
// src/render/assetIndex.js — no generated pilot JS, no SHA-256 of the game's own files.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { ASSET_INDEX, assetIndexEntries, lookupAsset } from '../src/render/assetIndex.js';
import * as renderPackageLoaderExports from '../src/render/renderPackageLoader.js';
import { SECTORS } from '../src/data/sectors.js';
import { levelStackFor } from '../src/render/contentManifest.js';
import {
  ASSET_INDEX_SCHEMA, buildAssetIndex, readAssetIndexRows, serializeAssetIndex,
} from '../scripts/build-asset-index.mjs';

const HASH_RE = /^[a-f0-9]{64}$/;
const INDEX_FIELDS = Object.freeze([
  'assetId', 'bounds', 'bytes', 'hash', 'metadataUrl', 'releaseGlb', 'runtimeAssetId', 'slot',
  'sockets', 'sourceSha256', 'sourceUrl', 'tris',
]);
const FLIGHT_STATIC_FIELDS = Object.freeze([
  'assetId', 'bounds', 'bytes', 'flightStaticV3', 'hash', 'metadataUrl', 'releaseGlb',
  'runtimeAssetId', 'runtimeHash', 'slot', 'sockets', 'sourceSha256', 'sourceUrl', 'tris',
]);

test('assetIndex.json carries the closed schema, sorted keys and per-row fields', () => {
  assert.equal(ASSET_INDEX.schema, ASSET_INDEX_SCHEMA);
  const entries = Object.entries(ASSET_INDEX.assets);
  assert.equal(entries.length, 423);
  const keys = entries.map(([key]) => key);
  assert.deepEqual(keys, [...keys].sort(), 'asset keys must be sorted');
  for (const [key, row] of entries) {
    const fields = Object.keys(row);
    const expected = row.flightStaticV3 === true ? FLIGHT_STATIC_FIELDS : INDEX_FIELDS;
    assert.deepEqual(fields, expected, `row ${key} must carry exactly the schema fields, sorted`);
    assert.match(row.hash, HASH_RE);
    assert.match(row.sourceSha256, HASH_RE);
    assert.equal(typeof row.bytes, 'number');
    assert.equal(typeof row.tris, 'number');
    assert.ok(Number.isInteger(row.tris) && row.tris > 0);
    assert.ok(Array.isArray(row.bounds) && row.bounds.length === 6 && row.bounds.every(Number.isFinite));
    for (const bound of row.bounds) {
      assert.equal(bound, Math.round(bound * 10000) / 10000, 'bounds carry 4 decimal places');
    }
    assert.ok(Array.isArray(row.sockets), 'sockets is the sorted anchor nodeName list');
    for (let i = 1; i < row.sockets.length; i++) assert.ok(row.sockets[i - 1] <= row.sockets[i]);
    assert.match(row.sourceUrl, /\.glb$/, 'sourceUrl is the packaged GLB');
    assert.ok(ASSET_INDEX.assets[key].metadataUrl.endsWith('render-package.json'));
  }
});

test('only the configured flight-static packages pin a runtime hash', () => {
  const config = new URL('../assets/ships/render-packages/flight-static-v3.json', import.meta.url);
  const expected = JSON.parse(readFileSync(config, 'utf8')).packages.sort();
  const entries = Object.entries(ASSET_INDEX.assets);
  const flightStaticRows = entries.filter(([, row]) => row.flightStaticV3 === true);
  assert.deepEqual(flightStaticRows.map(([key]) => key), expected);
  for (const [, row] of flightStaticRows) assert.match(row.runtimeHash, HASH_RE);
  assert.deepEqual(entries.filter(([, row]) => row.runtimeHash !== undefined).map(([key]) => key), expected);
});

test('the committed assetIndex.json is byte-fresh against the packaged inputs', async () => {
  const committed = readFileSync(fileURLToPath(new URL('../src/render/assetIndex.json', import.meta.url)), 'utf8');
  const rows = await readAssetIndexRows();
  assert.equal(serializeAssetIndex(rows), committed);
  await assert.doesNotReject(() => buildAssetIndex({ check: true }));
  const lines = committed.trimEnd().split('\n');
  assert.equal(lines.length, 425, 'one header line, one line per asset, one closing line');
  assert.ok(lines[0].startsWith('{"schema":'));
  assert.equal(lines[424], '}}');
  for (const line of lines.slice(1, 424)) {
    assert.match(line, /^"[^"]+":\{.*\},?$/, 'one asset, one line');
  }
});

test('assetIndexEntries exposes frozen rows carrying their key, and renderPackageLoader re-exports the leaf', () => {
  const entries = assetIndexEntries();
  assert.equal(entries.length, 423);
  for (const row of entries) {
    assert.ok(Object.isFrozen(row));
    assert.ok(ASSET_INDEX.assets[row.key], 'every row carries its .key from the index');
  }
  for (const name of ['ASSET_INDEX', 'assetIndexEntries', 'lookupAsset']) {
    assert.ok(name in renderPackageLoaderExports, `renderPackageLoader must re-export ${name}`);
  }
});

test('every contentManifest files ref resolves to exactly one packaged row', () => {
  const refs = new Set();
  // The same walk the sector cast runs: every level stack's rows and their files.
  const stacks = [
    ...levelStackFor({ mode: 'swarm' }),
    ...levelStackFor({ mode: 'adventure', sectorId: null }),
    ...SECTORS.flatMap((sector) => levelStackFor({ mode: 'adventure', sectorId: sector.id })),
  ];
  for (const level of stacks) {
    for (const row of level.rows) {
      for (const file of row.files) {
        assert.equal(typeof file, 'string');
        refs.add(file);
      }
    }
  }
  // The brief's closed list floor (67 rel-paths, 2 runtime ids, 38 unprefixed SF_* ids,
  // 7 basenames = 114 at the time it was written); the cast may only grow deliberately.
  assert.ok(refs.size >= 114, 'the manifest walk still covers the whole closed cast');
  const misses = [...refs].filter((ref) => !lookupAsset(ref));
  assert.deepEqual(misses, [], 'every manifest file resolves through the asset index');
});

test('duplicate runtimeAssetIds resolve to the LOD0 row, never a LOD sibling', () => {
  const groups = new Map();
  for (const row of assetIndexEntries()) {
    const runtimeId = String(row.runtimeAssetId || '').toLowerCase();
    if (!groups.has(runtimeId)) groups.set(runtimeId, []);
    groups.get(runtimeId).push(row);
  }
  const duplicates = [...groups.values()].filter((rows) => rows.length > 1);
  assert.equal(duplicates.length, 35);
  for (const rows of duplicates) {
    const lod0 = rows.find((row) => !/-lod\d+$/.test(row.key));
    assert.ok(lod0, `group ${rows[0].runtimeAssetId} has an unsuffixed row`);
    for (const row of rows) {
      assert.equal(lookupAsset(row.runtimeAssetId), lod0);
      assert.equal(lookupAsset(String(row.runtimeAssetId).toLowerCase()), lod0);
    }
  }
});

test('unpackaged .glb references fail closed', () => {
  assert.equal(lookupAsset('wholeships/not_a_packaged_ship.glb'), null);
  assert.equal(lookupAsset('assets/ships/release/parts/wholeships/not_a_packaged_ship.glb'), null);
  assert.equal(lookupAsset('assets/ships/release/parts/wholeships/kestrel.glb#trim?v=2'), lookupAsset('assets/ships/release/parts/wholeships/kestrel.glb'));
  assert.ok(lookupAsset('assets/ships/release/parts/wholeships/kestrel.glb'));
  assert.equal(lookupAsset(''), null);
  assert.equal(lookupAsset(null), null);
  assert.equal(lookupAsset(42), null);
});

test('the leaf stays three-free and node-free; sim data may import it', () => {
  const source = readFileSync(fileURLToPath(new URL('../src/render/assetIndex.js', import.meta.url)), 'utf8');
  assert.ok(!/from ['"]three/.test(source), 'no Three import in the leaf');
  assert.ok(!/node:/.test(source), 'no node builtins in the leaf');
});
