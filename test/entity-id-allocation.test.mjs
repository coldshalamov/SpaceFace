// The entity id allocator must never publish an id that still addresses a live entity or a
// world-ledger row. It skipped ledger ids but not state.entities: a reserved spawn
// (spawn({id})) leaves nextEntityId untouched, so the very next default spawn re-issued the
// reserved id — silently rebinding the Map to a different object while entityList kept both
// corpses. Free-list entries must also be validated: corrupt saves or foreign writers can
// leave non-integer garbage that must never become an entity id.
//   node --test test/entity-id-allocation.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { allocateEntityId } from '../src/core/entity.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { demoteOpticAsteroidToField } from '../src/world/asteroidField.js';

function bareState(overrides = {}) {
  return {
    entities: new Map(),
    freeIds: [],
    nextEntityId: 1,
    world: {},
    ...overrides,
  };
}

test('a reserved spawn cannot be overwritten by the next default spawn', () => {
  const sim = createSimulation({ seed: 1, systems: [] });
  try {
    const first = sim.spawn({ id: 1, type: 'fx' });
    const second = sim.spawn({ type: 'fx' });
    assert.equal(first.id, 1);
    assert.notEqual(second.id, first.id, 'the default spawn must skip the live reserved id');
    assert.equal(sim.state.entities.size, 2, 'both occupants stay addressable');
    assert.equal(sim.state.entities.get(1), first, 'the reserved occupant still owns id 1');
    assert.equal(sim.state.entities.get(second.id), second);
    const ids = sim.state.entityList.map((e) => e.id);
    assert.equal(new Set(ids).size, ids.length, 'entityList ids stay unique');
    const index = sim.state.entityIndex;
    assert.equal(index._indexedIds.has(first.id), true);
    assert.equal(index._indexedIds.has(second.id), true);
    assert.equal(sim.state.entityList.filter((e) => e.type === 'fx').length, 2);
  } finally {
    sim.dispose();
  }
});

test('reserved spawns do not consume the advancing allocator', () => {
  const sim = createSimulation({ seed: 1, systems: [] });
  try {
    const reserved = sim.spawn({ id: 40, type: 'fx' });
    assert.equal(reserved.id, 40);
    const next = sim.spawn({ type: 'fx' });
    assert.equal(next.id, 1, 'the reserved id leaves nextEntityId alone');
    assert.equal(sim.state.entities.size, 2);
  } finally {
    sim.dispose();
  }
});

test('the advancing allocator skips live entity ids and all three world ledgers', () => {
  const state = bareState({
    nextEntityId: 4,
    entities: new Map([[4, {}], [5, {}]]),
    world: {
      farActors: { byId: new Map([[6, {}]]) },
      dressing: { byId: new Map([[7, {}]]) },
      asteroidField: { byId: new Map([[8, {}]]) },
    },
  });
  const id = allocateEntityId(state);
  assert.equal(id, 9, 'live ids 4-5 and ledger ids 6-8 are all skipped');
  assert.equal(state.nextEntityId, 10);
});

test('each world ledger reserves its ids on the free-list and advancing paths', () => {
  for (const name of ['farActors', 'dressing', 'asteroidField']) {
    const held = { byId: new Map([[3, {}]]) };
    const freeList = bareState({ freeIds: [3], nextEntityId: 3, world: { [name]: held } });
    assert.equal(allocateEntityId(freeList), 4, `${name} id skipped on the free list`);
    const advancing = bareState({ nextEntityId: 3, world: { [name]: held } });
    assert.equal(allocateEntityId(advancing), 4, `${name} id skipped while advancing`);
  }
});

test('a free-list id whose occupant is still live is skipped', () => {
  const state = bareState({ freeIds: [5], nextEntityId: 9 });
  state.entities.set(5, {});
  assert.equal(allocateEntityId(state), 9, 'live ids drain to the canonical next id');
});

test('a duplicate free-list id is skipped once its earlier pop went live', () => {
  const state = bareState({ freeIds: [4, 4], nextEntityId: 7 });
  assert.equal(allocateEntityId(state), 4, 'the first pop is free');
  state.entities.set(4, {});
  assert.equal(allocateEntityId(state), 7, 'the duplicate no longer counts as free');
});

test('valid free-list ids keep LIFO ordering ahead of the advancing counter', () => {
  const state = bareState({ freeIds: [7, 3], nextEntityId: 20 });
  assert.equal(allocateEntityId(state), 3, 'last pushed id returns first');
  assert.equal(allocateEntityId(state), 7);
  assert.equal(allocateEntityId(state), 20, 'the free list drains before advancing');
  assert.equal(state.nextEntityId, 21);
});

test('malformed free-list entries are never published as entity ids', () => {
  const state = bareState({ freeIds: [0, -1, NaN, Infinity, 1.5, '2'], nextEntityId: 2 });
  const id = allocateEntityId(state);
  assert.equal(id, 2, 'every malformed entry is skipped to the canonical id');
  assert.equal(Number.isSafeInteger(id) && id > 0, true);
  assert.equal(state.freeIds.length, 0, 'malformed entries are consumed, not re-published');
});

test('the advancing allocator still rejects a corrupt nextEntityId', () => {
  assert.throws(() => allocateEntityId(bareState({ nextEntityId: 0 })), /positive integer/);
  assert.throws(() => allocateEntityId(bareState({ nextEntityId: 1.5 })), /positive integer/);
  assert.throws(() => allocateEntityId(null), TypeError);
});

test('an occupied maximum safe id fails closed instead of publishing an unsafe id', () => {
  const live = bareState({ nextEntityId: Number.MAX_SAFE_INTEGER });
  live.entities.set(Number.MAX_SAFE_INTEGER, {});
  assert.throws(() => allocateEntityId(live), RangeError,
    'skipping a live MAX_SAFE_INTEGER occupant must not return 2^53');
  const ledgerHeld = bareState({
    nextEntityId: Number.MAX_SAFE_INTEGER,
    world: { dressing: { byId: new Map([[Number.MAX_SAFE_INTEGER, {}]]) } },
  });
  assert.throws(() => allocateEntityId(ledgerHeld), RangeError,
    'a ledger-held MAX_SAFE_INTEGER must not return 2^53 either');
});

test('the maximum safe id itself is still a valid final allocation', () => {
  const state = bareState({ nextEntityId: Number.MAX_SAFE_INTEGER });
  assert.equal(allocateEntityId(state), Number.MAX_SAFE_INTEGER,
    'the top of the safe range is allocatable');
  assert.throws(() => allocateEntityId(state), TypeError,
    'the counter lands past the safe range and the next allocation fails closed');
});

test('a recycled id cannot inherit the player target lock', () => {
  const sim = createSimulation({ seed: 7, systems: [] });
  try {
    const npc = sim.spawn({ type: 'ship', pos: { x: 30, z: 0 } });
    const npcId = npc.id;
    sim.state.player.targetId = npcId;

    npc.alive = false;
    sim.step(SIM_DT);

    assert.equal(sim.state.entities.get(npcId), undefined);
    assert.ok(sim.state.freeIds.includes(npcId), 'the id re-enters the pool');
    assert.equal(sim.state.player.targetId, null,
      'the lock must drop before the id can address a different entity');

    const heir = sim.spawn({ type: 'ship', pos: { x: 31, z: 0 } });
    assert.equal(heir.id, npcId, 'the pool hands the id to the next spawn');
    assert.equal(sim.state.player.targetId, null,
      'the new occupant must not inherit the stale lock');
  } finally {
    sim.dispose();
  }
});

test('the batch corpse path drops the lock the same way', () => {
  const sim = createSimulation({ seed: 8, systems: [] });
  try {
    const a = sim.spawn({ type: 'ship', pos: { x: 30, z: 0 } });
    const b = sim.spawn({ type: 'ship', pos: { x: 40, z: 0 } });
    sim.state.player.targetId = b.id;

    a.alive = false;
    b.alive = false;
    sim.step(SIM_DT);

    assert.equal(sim.state.entities.get(b.id), undefined);
    assert.ok(sim.state.freeIds.includes(b.id));
    assert.equal(sim.state.player.targetId, null);
  } finally {
    sim.dispose();
  }
});

test('a ledger-held removal keeps the lock — the shelved row still resolves', () => {
  const sim = createSimulation({ seed: 9, systems: [] });
  try {
    const npc = sim.spawn({ type: 'ship', pos: { x: 30, z: 0 } });
    const npcId = npc.id;
    sim.state.player.targetId = npcId;
    sim.state.world.farActors = { byId: new Map([[npcId, { id: npcId, alive: true }]]) };

    npc.alive = false;
    sim.step(SIM_DT);

    assert.equal(sim.state.entities.get(npcId), undefined);
    assert.ok(!sim.state.freeIds.includes(npcId), 'the ledger still owns the id');
    assert.equal(sim.state.player.targetId, npcId,
      'a shelved target keeps its lock — the presentation resolver still finds the row');
  } finally {
    sim.dispose();
  }
});

test('an optic-asteroid demote keeps the lock — the field row re-claims the same id', () => {
  // demoteOpticAsteroidToField removes the body before the row can take its id (the reserved
  // claim requires entities.get(id) gone first), so the removal path sees a recyclable id
  // and drops the lock — the demote re-arms it on the row that still resolves.
  const sim = createSimulation({ seed: 10, systems: [] });
  try {
    // Ordinary ore carries an opticMaterial surface tag too; only lattice cells (opticStructureId) shelve.
    const ore = sim.spawn({
      type: 'asteroid', pos: { x: 90, z: 0 }, radius: 8,
      data: { opticMaterial: 'metal' },
    });
    assert.equal(demoteOpticAsteroidToField(sim.state, ore, sim.helpers), null,
      'a surface-tagged ore rock is not a lattice cell and stays live');
    assert.ok(sim.state.entities.get(ore.id), 'the ore body is untouched');

    const rock = sim.spawn({
      type: 'asteroid', pos: { x: 60, z: 0 }, radius: 8,
      data: { opticMaterial: 'sf_ice', opticStructureId: 'test_lattice_cell' },
    });
    const rockId = rock.id;
    sim.state.player.targetId = rockId;

    const row = demoteOpticAsteroidToField(sim.state, rock, sim.helpers);
    assert.ok(row && row.id === rockId, 'the field row keeps the shelved id');
    assert.equal(sim.state.entities.get(rockId), undefined, 'the live body is gone');
    assert.ok(sim.state.world.asteroidField.byId.has(rockId), 'the ledger holds the id');
    assert.equal(sim.state.player.targetId, rockId,
      'a shelved lock keeps its target — the row still resolves it');
    assert.ok(!sim.state.freeIds.includes(rockId), 'the id never entered the pool');
  } finally {
    sim.dispose();
  }
});

test('the number of an encounter\'s dead member is not reused while the encounter runs', () => {
  const sim = createSimulation({ seed: 1, systems: [] });
  const die = (body) => { body.alive = false; sim.step(SIM_DT); assert.equal(sim.state.entities.has(body.id), false); };
  try {
    sim.state.encounterDirector = { live: { garden: { id: 'garden' } } };
    const mine = sim.spawn({ type: 'fx', data: { encounterId: 'garden' } });
    const layer = sim.spawn({ type: 'fx', data: { ai: { encounterId: 'garden' } } });
    die(mine); die(layer);
    const stranger = sim.spawn({ type: 'fx' });
    assert.ok(stranger.id !== mine.id && stranger.id !== layer.id, 'a stranger would pass for the living mine');

    // An old roster row for the same number, left by an encounter that is over, hides nothing.
    const relaid = sim.spawn({ type: 'fx', data: { encounterId: 'garden' } });
    sim.state.encounterDirector.squadMembership = { [relaid.id]: 'long over' };
    die(relaid);
    assert.notEqual(sim.spawn({ type: 'fx' }).id, relaid.id);

    delete sim.state.encounterDirector.live.garden;
    const late = sim.spawn({ type: 'fx', data: { encounterId: 'garden' } });
    die(late);
    assert.equal(sim.spawn({ type: 'fx' }).id, late.id, 'an encounter that is over holds nothing');
  } finally {
    sim.dispose();
  }
});
