// fh2-engine-sim-34 — arena toy pass keeps the old String(id) body order.
//
// The Lagrange throat crushes every pilot-thrown hull dwelling inside it, in
// liveArenaBodies order, and says so per hull on `combat:crushed`. The
// ids are chosen so insertion order, numeric order and lexicographic
// String(id) order all differ; two different spawn orders must both emit
// the String order ("100"<"11"<"20"<"3") — the order the old
// compareEntityIds comparator produced on every replay — proving the
// decorate-once sort changed the cost, not the sequence.
import test from 'node:test';
import assert from 'node:assert/strict';

import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { createBus } from '../src/core/eventBus.js';
import { createRunState } from '../src/core/runState.js';
import { LAGRANGE_ARENA_ID } from '../src/systems/lagrangeCrucible.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';

const SEED = 17501;
const ANCHOR = { x: 400, z: -120 };
const DT = 1 / 60;

function makeFakeFields() {
  const live = new Map();
  return {
    name: 'fields',
    live,
    registerEnvironmental(spec) {
      const id = String(spec && spec.id != null ? spec.id : 'field');
      const record = { ...spec, id, tag: 'environmental', durationS: Infinity };
      live.set(id, record);
      return record;
    },
    registerExternal(spec) { return this.registerEnvironmental(spec); },
    unregisterExternal(id) { return live.delete(String(id)); },
    updateExternal(id, patch) {
      const record = live.get(String(id));
      if (!record || !patch) return null;
      Object.assign(record, patch);
      return record;
    },
    hasExternal(id) { return live.has(String(id)); },
  };
}

function boot() {
  const plan = planWave({ seed: SEED, arenaId: LAGRANGE_ARENA_ID, wave: 1, ruleset: 'swarm' });
  assert.notEqual(plan.ok, false, 'lagrange wave 1 must plan');
  const state = {
    run: null,
    tick: 0,
    simTime: 0,
    playerId: 1,
    nextEntityId: 2,
    entities: new Map(),
    entityList: [],
  };
  const player = {
    id: 1, type: 'ship', alive: true, team: 0,
    pos: { ...ANCHOR }, vel: { x: 0, z: 0 }, mass: 16, radius: 6,
  };
  state.entities.set(1, player);
  state.entityList.push(player);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off ? raw.off.bind(raw) : () => {},
    once: raw.once ? raw.once.bind(raw) : () => {},
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  const fakeFields = makeFakeFields();
  const registry = { get: (name) => (name === 'fields' ? fakeFields : null) };
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED });
  run.arenaId = LAGRANGE_ARENA_ID;
  run.phase = 'active';
  run.wave = 1;
  state.run = run;
  const system = Object.create(survivalArena);
  system.init({ state, bus, registry, helpers: {} });
  bus.emit('run:wavePlanned', { wave: 1, plan, tick: 0 });
  return { system, state, emitted };
}

function crushedOrder(insertionIds) {
  const h = boot();
  try {
    const throat = h.system._toys.find((toy) => toy.fieldKind === 'well');
    assert.ok(throat, `lagrange throat installed, toys=${JSON.stringify(h.system._toys.map((t) => t.kind))}`);
    const offsets = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    insertionIds.forEach((id, i) => {
      const [ux, uz] = offsets[i % offsets.length];
      const ship = {
        id, type: 'ship', team: 3, alive: true, data: {},
        pos: { x: throat.pos.x + ux * throat.radius, z: throat.pos.z + uz * throat.radius },
        vel: { x: -ux * 60, z: -uz * 60 }, vx: 0, vz: 0,
        mass: 16, radius: 6, hull: 300, hullMax: 300,
      };
      // In Swarm the machines only take hulls the pilot moved: give every
      // hull the same player-caused throw, exactly as a rope throw would.
      recordImpulseProvenance(ship, {
        actorId: h.state.playerId, tag: 'massline_throw', appliedTick: 0, magnitude: 960,
      });
      h.state.entities.set(id, ship);
      h.state.entityList.push(ship);
    });
    h.system._deferredFields = null;
    for (let i = 0; i < 20; i++) {
      h.system._tickToys(DT, h.state);
      h.state.tick += 1;
      h.state.simTime += DT;
    }
    const order = [];
    for (const e of h.emitted) {
      if (e.event !== 'combat:crushed') continue;
      if (!order.includes(e.payload.entityId)) order.push(e.payload.entityId);
    }
    return { order, events: h.emitted.map((e) => e.event) };
  } finally {
    h.system.destroy();
  }
}

test('throat crush order is the String(id) order for both spawn orders', () => {
  const expected = [100, 11, 20, 3];
  const first = crushedOrder([11, 3, 100, 20]);
  assert.deepEqual(first.order, expected,
    `first spawn order still delivers in the old comparator order (events: ${first.events.join(',')})`);
  const second = crushedOrder([20, 100, 3, 11]);
  assert.deepEqual(second.order, expected,
    'a different spawn order delivers the identical sequence — insertion order is not behaviour');
});
