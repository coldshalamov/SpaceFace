// Fixture ladder: one committed save per released schema version in test/fixtures/saves/,
// each loaded through the real chain (parse -> checksum -> migrate -> normalize, the
// _prepareEnvelopeString lane) and checked for the same fixed set of fields. Real captures
// are reused where they exist; the missing versions (ladder-vNN, recipe:
// test/fixtures/saves/build-ladder.mjs) are the nearest older committed save migrated
// forward once through the real ladder and re-sealed.
// Run: node --test test/save-fixture-ladder.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { COORDINATE_SCHEMA } from '../src/core/coordinates.js';
import { runMigrations, save } from '../src/save/saveSystem.js';

// One fixture per released version, 1..CURRENT_VERSION. When CURRENT_VERSION moves, add the
// new rung (build-ladder.mjs writes ladder-vNN for the versions with no real capture).
const LADDER = new Map([
  [1, 'frozen-v01.json'],
  [2, 'ladder-v02.json'],
  [3, 'ladder-v03.json'],
  [4, 'ladder-v04.json'],
  [5, 'ladder-v05.json'],
  [6, 'ladder-v06.json'],
  [7, 'ladder-v07.json'],
  [8, 'ladder-v08.json'],
  [9, 'ladder-v09.json'],
  [10, 'ladder-v10.json'],
  [11, 'machine/v11-primary.json'],
  [12, 'frozen-v12.json'],
  [13, 'ladder-v13.json'],
  [14, 'machine/v14-primary.json'],
  [15, 'continue-v15-free.json'],
  [16, 'continue-v16-free.json'],
  [17, 'continue-v17-free.json'],
  [18, 'continue-v18-free.json'],
  [19, 'continue-v19-free.json'],
  [20, 'continue-v20-free.json'],
  [21, 'continue-v21-free.json'],
  [22, 'continue-v22-free.json'],
  [23, 'continue-v23-free.json'],
  [24, 'continue-v24-free.json'],
  [25, 'continue-v25-free.json'],
  [26, 'continue-v26-free.json'],
  [27, 'continue-v27-free.json'],
  [28, 'ladder-v28.json'],
  [29, 'adventure-rig-v29.json'],
  [30, 'ladder-v30.json'],
  [31, 'continue-v31-free.json'],
  [32, 'continue-v32-free.json'],
]);

const clone = (value) => JSON.parse(JSON.stringify(value));

// The fixed field set every rung must land on after migrating to CURRENT_VERSION. These are
// the fields every era's serializer actually wrote (and every migration preserves): the
// per-step seeded bags (aftermathWrecks, provenance, careerOrigins, sectorSim, npcJobs) are
// absent from real captures born after their seeding step — the serializer omits empty bags
// and their owners default them on restore — so the seeded shapes stay asserted on the
// v1..v14 minimal shells in test/fb-migration-ladder.test.mjs, not here.
function assertLandedFields(data, envelope, version) {
  const at = `v${version}`;
  assert.equal(typeof data.player.credits, 'number', `${at}: credits`);
  assert.equal(data.player.credits, envelope.data.player.credits, `${at}: credits survive migration`);
  assert.deepEqual(data.cargo.items, envelope.data.cargo?.items || {}, `${at}: hold cargo survives migration`);
  assert.ok(Number.isFinite(data.entities.player.pos.x) && Number.isFinite(data.entities.player.pos.z),
    `${at}: player position`);
  assert.equal(typeof data.crafting.queues, 'object', `${at}: crafting.queues`);
  assert.equal(data.combat.combatSchemaVersion, 1, `${at}: combat bag`);
  assert.ok('route' in data.nav && 'waypoint' in data.nav, `${at}: nav bag`);
  assert.equal(data.world.coordinateSchema, COORDINATE_SCHEMA, `${at}: global coords`);
  assert.deepEqual(data.world.frameOrigin, { x: 0, z: 0 }, `${at}: frameOrigin`);
  assert.equal(data.world.frameOriginSeq, 0, `${at}: frameOriginSeq`);
  assert.equal(data.uiScreenMemory.v, 1, `${at}: uiScreenMemory`);
}

test('one committed save exists for every released version 1..CURRENT_VERSION', () => {
  assert.deepEqual([...LADDER.keys()],
    Array.from({ length: CURRENT_VERSION }, (_, i) => i + 1),
    'the ladder has exactly one rung per released version');
  for (const [version, name] of LADDER) {
    assert.ok(existsSync(new URL(`./fixtures/saves/${name}`, import.meta.url)),
      `missing fixture for v${version}: test/fixtures/saves/${name}`);
  }
});

test('every released save version loads through the real chain and lands on the fixed fields', () => {
  for (const [version, name] of LADDER) {
    const raw = readFileSync(new URL(`./fixtures/saves/${name}`, import.meta.url), 'utf8');
    const envelope = JSON.parse(raw);
    assert.equal(envelope.fmt, 'spaceface-save', `v${version} (${name}): envelope format`);
    assert.equal(envelope.version, version, `v${version} (${name}): the file is the version it claims`);

    const prepared = save._prepareEnvelopeString(raw);
    assert.equal(prepared.ok, true, `v${version} (${name}) must prepare: ${prepared.reason || ''}`);
    assert.equal(prepared.version, version, `v${version}: prepare reports the version it migrated from`);
    assertLandedFields(prepared.data, envelope, version);

    // Re-running the chain on the migrated data is a no-op — the header contract.
    const rerun = clone(prepared.data);
    assert.equal(runMigrations(rerun, CURRENT_VERSION), true, `v${version}: re-run at current`);
    assert.deepEqual(rerun, prepared.data, `v${version}: re-running migrations must not mutate`);
  }
});
