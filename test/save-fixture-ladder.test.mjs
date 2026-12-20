// Fixture ladder: one committed save per supported schema version in
// test/fixtures/save-migrations/ (26..CURRENT_VERSION), each loaded through the real chain
// (parse -> checksum -> migrate -> normalize, the _prepareEnvelopeString lane) and checked
// for the same fixed set of fields. Saves below the supported window are refused as
// older_version ("Older version, can't be continued") before any migration runs.
// Run: node --test test/save-fixture-ladder.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { OLDEST_SUPPORTED_SAVE_VERSION } from '../src/save/saveVersionWindow.js';
import { COORDINATE_SCHEMA } from '../src/core/coordinates.js';
import { createGameState } from '../src/core/gameState.js';
import { runMigrations, save } from '../src/save/saveSystem.js';

// Section validation reads the save owner's live state (registered random streams).
if (!save.state) save.state = createGameState(47);

// One fixture per supported version, OLDEST_SUPPORTED_SAVE_VERSION..CURRENT_VERSION. When
// CURRENT_VERSION moves, add the new rung; when a Play release advances the floor, delete
// the retired rung and its fixture.
const LADDER = new Map([
  [26, 'v26.json'],
  [27, 'v27.json'],
  [28, 'v28.json'],
  [29, 'v29.json'],
  [30, 'v30.json'],
  [31, 'v31.json'],
  [32, 'v32.json'],
  [33, 'v33.json'],
  [34, 'v34.json'],
  [35, 'v35.json'],
]);

const clone = (value) => JSON.parse(JSON.stringify(value));
const fixtureUrl = (name) => new URL(`./fixtures/save-migrations/${name}`, import.meta.url);

// The fixed field set every rung must land on after migrating to CURRENT_VERSION: the fields
// every serializer wrote and every migration preserves, with the restore lane defaulting or
// lifting them onto the current schema.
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

test('one committed save exists for every supported version 26..CURRENT_VERSION', () => {
  assert.equal(OLDEST_SUPPORTED_SAVE_VERSION, 26);
  assert.deepEqual([...LADDER.keys()],
    Array.from({ length: CURRENT_VERSION - OLDEST_SUPPORTED_SAVE_VERSION + 1 },
      (_, i) => OLDEST_SUPPORTED_SAVE_VERSION + i),
    'the ladder has exactly one rung per supported version');
  for (const [version, name] of LADDER) {
    assert.ok(existsSync(fixtureUrl(name)),
      `missing fixture for v${version}: test/fixtures/save-migrations/${name}`);
  }
});

test('every supported save version loads through the real chain and lands on the fixed fields', () => {
  for (const [version, name] of LADDER) {
    const raw = readFileSync(fixtureUrl(name), 'utf8');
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

test('the v34 fixture migrates to v35 with an empty authored-point salvage ledger (FND-LIFE-65)', () => {
  const raw = readFileSync(fixtureUrl('v34.json'), 'utf8');
  const prepared = save._prepareEnvelopeString(raw);
  assert.equal(prepared.ok, true, `v34 must prepare: ${prepared.reason || ''}`);
  assert.equal(prepared.version, 34, 'prepare reports the version it migrated from');
  assert.deepEqual(prepared.data.salvage?.points, {},
    'v34 never wrote the authored-point ledger — the migration seeds it empty, untouched points re-roll authored');
  // And the migration is pure: re-running the chain at current must not mutate.
  const rerun = clone(prepared.data);
  assert.equal(runMigrations(rerun, CURRENT_VERSION), true);
  assert.deepEqual(rerun, prepared.data);
});

test('the pre-window v25 fixture is refused as older_version', () => {
  const raw = readFileSync(fixtureUrl('v25.json'), 'utf8');
  const envelope = JSON.parse(raw);
  assert.equal(envelope.fmt, 'spaceface-save');
  assert.equal(envelope.version, OLDEST_SUPPORTED_SAVE_VERSION - 1);
  const prepared = save._prepareEnvelopeString(raw);
  assert.deepEqual(prepared, { ok: false, reason: 'older_version' });
});
