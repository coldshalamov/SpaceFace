// The release cook's archetype tables: every Swarm 1-30 and Helios cast key has a finished record,
// no record is a stand-in, and the committed tables match a fresh cook byte for byte.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ARCHETYPE_PARTS_PATH, ARCHETYPE_TABLE_INDEX_PATH, buildArchetypeTables, levelFileName,
} from '../scripts/build-archetype-table.mjs';
import { manifestTierRows, LEVEL_MODE_SWARM, sectorLevelId } from '../src/render/contentManifest.js';

const ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)));
const readJson = (rel) => JSON.parse(readFileSync(resolve(ROOT, rel), 'utf8'));
const parts = readJson(ARCHETYPE_PARTS_PATH).assets;

function table(levelId) {
  const rel = `assets/cooked/${levelFileName(levelId)}`;
  assert.ok(existsSync(resolve(ROOT, rel)), `${rel} is missing; run node scripts/build-archetype-table.mjs`);
  return readJson(rel);
}

function assertCovered(levelId, tiers, opts = {}) {
  const records = table(levelId).records;
  let count = 0;
  for (const tier of tiers) {
    for (const row of manifestTierRows(tier, { levelId, ...opts })) {
      count += 1;
      const record = records[row.key];
      assert.ok(record, `${levelId}: ${row.key} has no archetype record`);
      if (row.files.length) {
        assert.equal(record.kind, 'authored', `${row.key} must be authored, not a stand-in`);
        assert.equal(record.assets.length, row.files.length, `${row.key} lost a file`);
        for (const asset of record.assets) {
          const packed = parts[asset.key];
          assert.ok(packed, `${row.key}: ${asset.file} references a missing package ${asset.key}`);
          assert.ok(existsSync(resolve(ROOT, packed.releaseGlb)), `${row.key}: ${packed.releaseGlb} is missing on disk`);
          assert.ok(packed.parts.length > 0, `${row.key}: ${asset.key} has no part rows`);
        }
      } else {
        assert.equal(record.kind, 'procedural');
      }
      assert.ok(record.budget > 0, `${row.key} has no budget`);
    }
  }
  assert.ok(count > 0, `${levelId} named no rows`);
}

test('every Swarm 1-30 cast key has a finished record', () => {
  assertCovered(LEVEL_MODE_SWARM, ['mode'], { maxWave: 30 });
});

test('every Helios Prime cast key has a finished record', () => {
  assertCovered(sectorLevelId('sector_helios_prime'), ['sector']);
});

test('the index names every table on disk', () => {
  const index = readJson(ARCHETYPE_TABLE_INDEX_PATH);
  assert.ok(index.levels.length > 1);
  for (const level of index.levels) {
    assert.ok(existsSync(resolve(ROOT, 'assets/cooked', level.file)), `${level.file} is missing`);
  }
});

test('the committed tables are fresh and no key is a stand-in', async () => {
  const result = await buildArchetypeTables({ check: true, repoRoot: ROOT });
  assert.equal(result.action, 'fresh');
});

test('the release bundle build runs the archetype cook check before it bundles, and ships the tables', async () => {
  const bundle = readFileSync(resolve(ROOT, 'scripts/build-bundle.mjs'), 'utf8');
  const gate = bundle.indexOf("runNodeGate('scripts/build-archetype-table.mjs', ['--check'])");
  assert.ok(gate > 0, 'build-bundle.mjs must run build-archetype-table.mjs --check as a prerequisite');
  assert.ok(gate < bundle.indexOf('esbuild.build('), 'the cook check must run before the bundle is built');
  const { RELEASE_COPY_MAPPINGS } = await import('../scripts/lib/releasePackaging.mjs');
  assert.ok(
    RELEASE_COPY_MAPPINGS.some((m) => m.source === 'assets/cooked' && m.destination === 'assets/cooked'),
    'assets/cooked must be copied into the release package like the other asset roots',
  );
});
