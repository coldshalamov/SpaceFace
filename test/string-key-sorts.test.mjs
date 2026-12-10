// fh2-engine-sim-34 — tick-path id sorts are decorate-once, order unchanged.
//
// The ids below are chosen so that insertion order, numeric order and the
// lexicographic String(id) order are all different ([11,3,100,20] inserted,
// numeric [3,11,20,100], string "100"<"11"<"20"<"3"). Both drives go through
// the live producers (fields._detectWellGrind and readFieldFamily), so the
// pinned sequences are the exact orders the old per-comparison String
// comparators emitted — a numeric or insertion-order sort fails these.
import test from 'node:test';
import assert from 'node:assert/strict';

import { FIELD_KINDS, WELL_GRIND } from '../src/data/fields.js';
import { normalizeField } from '../src/core/fields/fieldKernel.js';
import { fields, readFieldFamily } from '../src/systems/fields.js';

function body(id, type = 'ship') {
  return {
    id, type, alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 14, mass: 16, team: 1,
  };
}

test('well grind emits pairs in the old String(id) order regardless of insertion order', () => {
  const inserted = [11, 3, 100, 20].map((id) => body(id));
  const system = Object.create(fields);
  const emitted = [];
  system.bus = { emit(name, payload) { emitted.push({ name, payload }); } };
  system._grindPairs = new Map();
  system._grindScratch = [];
  system._wellBodies = new Set(inserted);
  system._wellAccum = new WeakMap(
    inserted.map((e) => [e, { touched: true, fieldId: 'field_well_test' }]),
  );
  const state = { tick: 0 };

  for (let i = 0; i < WELL_GRIND.ticks - 1; i++) {
    state.tick = i;
    system._detectWellGrind(state);
  }
  assert.equal(emitted.filter((e) => e.name === 'well:grind').length, 0,
    'no grind before the consecutive-contact streak completes');

  state.tick = WELL_GRIND.ticks - 1;
  system._detectWellGrind(state);
  const pairs = emitted
    .filter((e) => e.name === 'well:grind')
    .map((e) => [e.payload.aId, e.payload.bId]);
  assert.deepEqual(pairs, [
    [100, 11], [100, 20], [100, 3],
    [11, 20], [11, 3],
    [20, 3],
  ], 'pair scan and emission order stay the lexicographic String(id) order of the old sort');
});

test('family read pins held, watched and released rows in String(id) order', () => {
  const field = normalizeField({
    id: 'field_pin_test',
    kind: FIELD_KINDS.WELL,
    center: { x: 0, z: 0 },
    radius: 200,
    strength: 200,
    damping: 10,
    falloff: 1.5,
    durationS: Infinity,
    ownerId: 999,
  });

  const held = [20, 100, 3].map((id) => body(id));
  const massFields = new Map(held.map((e) => [e, field]));
  const watch = [body(4, 'fx'), body(30, 'fx')];
  watch[0].pos = { x: 10, z: 0 };
  watch[1].pos = { x: 20, z: 0 };
  const player = { ...body(1), pos: { x: 500, z: 500 } };
  const entities = new Map(
    [player, ...held, ...watch].map((e) => [e.id, e]),
  );
  const state = {
    tick: 10,
    simTime: 1,
    playerId: player.id,
    entities,
    entityList: [...entities.values()],
  };
  const prevPins = new Set([9, 15]);

  const out = readFieldFamily({
    state,
    fields: [field],
    now: 1,
    dt: 1 / 60,
    massFields,
    pinWatch: watch,
    prevPins,
  });

  const rows = out.pin.rows;
  assert.deepEqual(
    rows.filter((r) => r.phase === 'held').map((r) => r.id),
    [100, 20, 3],
    'held pins follow the old cmpEntityId String order, not Map insertion or numeric order',
  );
  assert.deepEqual(
    rows.filter((r) => r.reason === 'ineligible_type').map((r) => r.id),
    [30, 4],
    'watched pins follow the same String order ("30" < "4")',
  );
  assert.deepEqual(
    rows.filter((r) => r.phase === 'released').map((r) => r.id),
    [15, 9],
    'released pins follow the String order of the raw ids ("15" < "9")',
  );
});
