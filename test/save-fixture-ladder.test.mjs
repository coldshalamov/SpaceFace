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
import { fnv1a } from '../src/save/checksum.js';
import { sanitizeBoostForSave } from '../src/save/sanitize.js';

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
  [36, 'v36.json'],
  [37, 'v37.json'],
  [38, 'v38.json'],
  [39, 'v39.json'],
  [40, 'v40.json'],
  [41, 'v41.json'],
  [42, 'v42.json'],
  [43, 'v43.json'],
]);

const clone = (value) => JSON.parse(JSON.stringify(value));
const fixtureUrl = (name) => new URL(`./fixtures/save-migrations/${name}`, import.meta.url);

// The fixed field set every rung must land on after migrating to CURRENT_VERSION: the fields
// every serializer wrote and every migration preserves, with the restore lane defaulting or
// lifting them onto the current schema.
function assertLandedFields(data, envelope, version) {
  const at = `v${version}`;
  assert.ok(Array.isArray(data.player.gearCollection), `${at}: station equipment`);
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

// A press of boost used to have a wait and a price of its own. Now it takes a share of the tank, so a save from
// then has to come back with its charge and with neither: a wait nothing counts down would be carried for ever.
test('every older save comes back with its boost charge and without the old wait between presses', () => {
  let carried = 0;
  for (const [version, name] of LADDER) {
    const raw = readFileSync(fixtureUrl(name), 'utf8');
    const was = JSON.parse(raw).data.entities.player.boost, { boost } = save._prepareEnvelopeString(raw).data.entities.player;
    if (was && 'dashCd' in was) carried += 1;
    for (const key of ['dashCd', 'dashCdT', 'dashCost']) assert.equal(key in boost, false, `v${version}: ${key}`);
    assert.ok(boost.max > 0 && boost.dashImpulse > 0, `v${version}: it can still kick`);
    if (was) assert.ok(Math.abs(boost.energy / boost.max - Math.min(1, was.energy / was.max)) < 1e-9, `v${version}: charge`);
  }
  assert.ok(carried > 0, 'some of these saves do carry the old wait');
  const npc = sanitizeBoostForSave({ energy: 40, max: 100, dashCd: 2, dashCdT: 1.5, dashCost: 28 });
  assert.deepEqual(npc, { energy: 40, max: 100 }, 'any other ship loses it at the next save');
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

// FND-LIFE-65 repair: a checksum-valid but malformed salvage section must refuse
// loudly as invalid_salvage through the real prepare lane — never validate and
// then silently discard worked remainders at deserialize.
function tamperedV35(mutateSalvage) {
  const env = JSON.parse(readFileSync(fixtureUrl('v35.json'), 'utf8'));
  mutateSalvage(env.data);
  env.checksum = fnv1a(JSON.stringify(env.data)); // reseal exactly as the writer does
  return JSON.stringify(env);
}

test('schema-less populated salvage ledger is refused as invalid_salvage (FND-LIFE-65 repair)', () => {
  const raw = tamperedV35((data) => {
    data.salvage = {
      points: {
        'sector_ceres_belt|zone_ceres_derelict|zone_ceres_derelict:sal0': { remaining: { cmdty_food: 1 } },
      },
    };
  });
  assert.deepEqual(save._prepareEnvelopeString(raw), { ok: false, reason: 'invalid_salvage' },
    'a populated ledger without the recognized schema refuses the load');
});

test('present malformed salvage section is refused, not pre-replaced (FND-LIFE-65 repair)', () => {
  const raw = tamperedV35((data) => { data.salvage = 42; });
  assert.deepEqual(save._prepareEnvelopeString(raw), { ok: false, reason: 'invalid_salvage' },
    'a present non-object salvage section reaches the validator and refuses');
});

test('content-free salvage ledger entry is refused as invalid_salvage (FND-LIFE-65 repair)', () => {
  const raw = tamperedV35((data) => {
    data.salvage = {
      schema: 'spaceface.salvageSourceLedger.v1',
      sources: {},
      points: { 'sector_ceres_belt|zone_ceres_derelict|zone_ceres_derelict:sal0': {} },
    };
  });
  assert.deepEqual(save._prepareEnvelopeString(raw), { ok: false, reason: 'invalid_salvage' },
    'an entry with neither remaining nor pocket refuses the load');
});

// FND-LIFE-65 repair-2: the adjacent silent-discard shapes — malformed ledger
// keys, unknown/non-object source records, whitespace pocket commodity ids —
// each refuse as invalid_salvage through the same real prepare lane.
test('malformed authored-point ledger keys are refused as invalid_salvage (FND-LIFE-65 repair-2)', () => {
  const schema = 'spaceface.salvageSourceLedger.v1';
  const notComposite = tamperedV35((data) => {
    data.salvage = { schema, sources: {}, points: { 'bogus-key': { remaining: { cmdty_food: 1 } } } };
  });
  assert.deepEqual(save._prepareEnvelopeString(notComposite), { ok: false, reason: 'invalid_salvage' },
    'a key normalizePointLedger would skip refuses the load');
  const wrongZonePoint = tamperedV35((data) => {
    data.salvage = {
      schema, sources: {},
      points: { 'sector_ceres_belt|zone_ceres_derelict|zone_other:sal0': { remaining: { cmdty_food: 1 } } },
    };
  });
  assert.deepEqual(save._prepareEnvelopeString(wrongZonePoint), { ok: false, reason: 'invalid_salvage' },
    'a point id outside its zone prefix refuses the load');
});

test('unknown or non-object source records are refused as invalid_salvage (FND-LIFE-65 repair-2)', () => {
  const schema = 'spaceface.salvageSourceLedger.v1';
  const unknownKey = tamperedV35((data) => {
    data.salvage = {
      schema, points: {},
      sources: { 'salvage-point:bogus': { remainingPool: { cmdty_food: 1 } } },
    };
  });
  assert.deepEqual(save._prepareEnvelopeString(unknownKey), { ok: false, reason: 'invalid_salvage' },
    'a source key with no authored descriptor refuses the load');
  const nonObjectRecord = tamperedV35((data) => {
    data.salvage = {
      schema, points: {},
      sources: { 'salvage-point:sector_vesta_forge:zone_vesta_derelict:sal0': 42 },
    };
  });
  assert.deepEqual(save._prepareEnvelopeString(nonObjectRecord), { ok: false, reason: 'invalid_salvage' },
    'a non-object source record refuses the load');
});

test('whitespace-only pocket commodity id is refused as invalid_salvage (FND-LIFE-65 repair-2)', () => {
  const raw = tamperedV35((data) => {
    data.salvage = {
      schema: 'spaceface.salvageSourceLedger.v1',
      sources: {},
      points: {
        'sector_ceres_belt|zone_ceres_derelict|zone_ceres_derelict:sal0': {
          remaining: { cmdty_food: 1 },
          pocket: { commodityId: '   ', qty: 1, state: 'held' },
        },
      },
    };
  });
  assert.deepEqual(save._prepareEnvelopeString(raw), { ok: false, reason: 'invalid_salvage' },
    'a pocket claim the owner would trim to nothing refuses the load');
});

// FND-LIFE-65 repair-3: clonePlain discards isMesh bags and strips proto-family
// keys BEFORE section validation — the raw salvage section must refuse those
// shapes pre-clone in both prepare lanes instead of loading ledger-less.
test('isMesh-bag points refuse as invalid_salvage before the clone (FND-LIFE-65 repair-3)', async () => {
  const schema = 'spaceface.salvageSourceLedger.v1';
  const bagLevel = tamperedV35((data) => {
    data.salvage = { schema, sources: {}, points: { isMesh: { remaining: { cmdty_food: 1 } } } };
  });
  assert.deepEqual(save._prepareEnvelopeString(bagLevel), { ok: false, reason: 'invalid_salvage' },
    'an isMesh marker where the points bag belongs refuses on the raw section');
  assert.deepEqual(await save._prepareEnvelopeStringAsync(bagLevel), { ok: false, reason: 'invalid_salvage' },
    'the yielded prepare twin refuses the same raw shape');
  const nestedRecord = tamperedV35((data) => {
    data.salvage = {
      schema, points: {},
      sources: {
        'salvage-point:sector_vesta_forge:zone_vesta_derelict:sal0': {
          remainingPool: { cmdty_food: 2 }, isMesh: true,
        },
      },
    };
  });
  assert.deepEqual(save._prepareEnvelopeString(nestedRecord), { ok: false, reason: 'invalid_salvage' },
    'an isMesh marker inside a known source record refuses pre-clone (post-clone it would vanish silently)');
});

test('proto-family source keys refuse as invalid_salvage before the clone (FND-LIFE-65 repair-3)', () => {
  const schema = 'spaceface.salvageSourceLedger.v1';
  const constructorKey = tamperedV35((data) => {
    data.salvage = { schema, points: {}, sources: { constructor: { remainingPool: { cmdty_food: 1 } } } };
  });
  assert.deepEqual(save._prepareEnvelopeString(constructorKey), { ok: false, reason: 'invalid_salvage' },
    'a constructor source key refuses on the raw section, not stripped silently');
  const protoKey = tamperedV35((data) => {
    data.salvage = JSON.parse('{"schema":"spaceface.salvageSourceLedger.v1","points":{},"sources":{"__proto__":{"remainingPool":{"cmdty_food":1}}}}');
  });
  assert.deepEqual(save._prepareEnvelopeString(protoKey), { ok: false, reason: 'invalid_salvage' },
    'a __proto__ source key refuses on the raw section, not stripped silently');
});

// FND-LIFE-65 repair-4: the worker/campaign lane (_prepareValidatedEnvelope)
// structured-clones, so no stock is lost there — but refusal must still be
// lane-consistent with the clonePlain lanes for the same raw shapes.
test('nested-marker source record refuses on the worker/campaign lane too (FND-LIFE-65 repair-4)', async () => {
  const schema = 'spaceface.salvageSourceLedger.v1';
  const tampered = tamperedV35((data) => {
    data.salvage = {
      schema, points: {},
      sources: {
        'salvage-point:sector_vesta_forge:zone_vesta_derelict:sal0': {
          remainingPool: { cmdty_food: 2 }, isMesh: true,
        },
      },
    };
  });
  const prepared = await save._prepareValidatedEnvelope({ env: JSON.parse(tampered), version: CURRENT_VERSION });
  assert.deepEqual(prepared, { ok: false, reason: 'invalid_salvage' },
    'the same nested-marker record the clone lanes refuse refuses here');
});

test('legitimate salvage records still load on the worker/campaign lane (FND-LIFE-65 repair-4)', async () => {
  const env = JSON.parse(readFileSync(fixtureUrl('v35.json'), 'utf8'));
  env.data.salvage = {
    schema: 'spaceface.salvageSourceLedger.v1',
    sources: {
      'salvage-point:sector_vesta_forge:zone_vesta_derelict:sal0': { remainingPool: { cmdty_food: 2 } },
    },
    points: {
      'sector_ceres_belt|zone_ceres_derelict|zone_ceres_derelict:sal0': { remaining: { cmdty_food: 1 } },
    },
  };
  const prepared = await save._prepareValidatedEnvelope({ env, version: CURRENT_VERSION });
  // Success spreads the prepared envelope (no ok flag); refusal carries ok:false.
  assert.notEqual(prepared.ok, false, `legitimate records must load: ${prepared.reason || ''}`);
  assert.deepEqual(prepared.data.salvage.points, env.data.salvage.points);
});

test('the pre-window v25 fixture is refused as older_version', () => {
  const raw = readFileSync(fixtureUrl('v25.json'), 'utf8');
  const envelope = JSON.parse(raw);
  assert.equal(envelope.fmt, 'spaceface-save');
  assert.equal(envelope.version, OLDEST_SUPPORTED_SAVE_VERSION - 1);
  const prepared = save._prepareEnvelopeString(raw);
  assert.deepEqual(prepared, { ok: false, reason: 'older_version' });
});
