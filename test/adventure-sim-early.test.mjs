// engine.adventure-sim-early: spinning props stop moving the physics version, ambient flight
// plants run hashed at 6 Hz, and the stunt-witness sweep prefilters by range and caps its rays.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import {
  dressingPhysicsDirtyYawRows,
  dressingPhysicsVersion,
  insertDressingRow,
  markDressingRowPoseDirty,
  markDressingRowVisualDirty,
  markDressingRowYawDirty,
} from '../src/world/dressingTable.js';
import { dressingDirtyYawRowsForLayer, dressingStaticLayerFor } from '../src/world/solidDressing.js';
import { plantsRuntime, FLIGHT_PLANT_STRIDE, flightPlantPhase } from '../src/systems/plants/plantsRuntime.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { bindStuntEvidence, bodyLife, journalFor } from '../src/combat/stuntEvidence.js';
import {
  MAX_LOS_CHECKS_PER_PASS,
  MAX_WITNESS_RANGE,
  observeStuntWitnesses,
  witnessPassStats,
  witnessState,
} from '../src/combat/stuntWitnesses.js';

const DT = 1 / 60;
const ROSTER = [];

// ---- (b) spinning solid dressing -------------------------------------------------------------

function solidSpec(x, z) {
  return {
    pos: { x, z }, radius: 6, collides: true,
    physicsBody: { schemaVersion: 1, radius: 6, mass: 24, inertiaY: 48, dynamic: false, ccd: false, revision: 0 },
  };
}

test('a yaw-only spin never moves the dressing physics version; pose writes do; visual writes do not', () => {
  const state = createGameState(9101);
  const row = insertDressingRow(state, solidSpec(10, 10));
  const table = state.world.dressing;
  const layer = dressingStaticLayerFor(state, ROSTER, 0);
  const version = dressingPhysicsVersion(table);
  const visual = table.version;

  for (let i = 0; i < 60; i++) {
    row.rot += 0.01;
    assert.equal(markDressingRowYawDirty(state, row.id), true);
  }
  assert.equal(dressingPhysicsVersion(table), version, 'sixty spin ticks leave the physics version alone');
  assert.equal(dressingStaticLayerFor(state, ROSTER, 0), layer, 'and the folded layer keeps its identity');
  assert.equal(table.version, visual + 60, 'the renderer pose gate still sees every tick');
  assert.ok(dressingPhysicsDirtyYawRows(table).has(row));
  assert.equal(dressingDirtyYawRowsForLayer(layer.statics), dressingPhysicsDirtyYawRows(table));
  assert.equal(dressingDirtyYawRowsForLayer([]), null);

  markDressingRowVisualDirty(state, row.id);
  assert.equal(dressingPhysicsVersion(table), version, 'a visual write is not a physics change');
  assert.equal(table.version, visual + 61);

  row.pos.x = 99;
  markDressingRowPoseDirty(state, row.id);
  assert.ok(dressingPhysicsVersion(table) > version, 'a moved row still rebuilds the static layers');

  const afterMove = dressingPhysicsVersion(table);
  row.collides = false;
  markDressingRowYawDirty(state, row.id);
  assert.ok(dressingPhysicsVersion(table) > afterMove, 'a solidity flip through the yaw mark publishes');
  assert.equal(dressingPhysicsDirtyYawRows(table).has(row), false);
});

test('the owner rotates a retained fixed body for a spin with no static reconcile', async () => {
  const state = createGameState(9102);
  const row = insertDressingRow(state, solidSpec(10, 10));
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const layer = dressingStaticLayerFor(state, ROSTER, 0);
    owner.syncFromEntityLayers(layer.statics, [], layer.staticVersion, null, { budgetMints: false });
    const rec = owner.records.get(row.id);
    assert.ok(rec, 'the row minted a fixed body');
    let reconciles = 0;
    const reuse = owner._reuseUnchangedStaticRecord.bind(owner);
    owner._reuseUnchangedStaticRecord = (...args) => { reconciles++; return reuse(...args); };
    const before = rec.body.rotation();
    for (let i = 0; i < 60; i++) {
      row.rot += 0.02;
      markDressingRowYawDirty(state, row.id);
      const next = dressingStaticLayerFor(state, ROSTER, 0);
      assert.equal(next, layer);
      owner.syncFromEntityLayers(next.statics, [], next.staticVersion, null, { budgetMints: false });
    }
    assert.equal(reconciles, 0, 'no static reconcile for sixty spin ticks');
    assert.notDeepEqual(rec.body.rotation(), before, 'the collider turned with the prop');
    assert.equal(dressingPhysicsDirtyYawRows(state.world.dressing).size, 0, 'applied rows leave the dirty set');
  } finally {
    owner.dispose();
  }
});

// ---- (c) hashed flight plants ---------------------------------------------------------------

function bootPlants() {
  const bus = createBus();
  const state = {
    mode: 'flight', tick: 1000, simTime: 1, playerId: 1, run: null,
    world: { currentSectorId: 'sector_helios_prime' }, entities: new Map(), entityList: [],
  };
  const helpers = new Proxy({}, { get: () => () => undefined });
  const rt = Object.create(plantsRuntime);
  rt.init({ state, bus, helpers });
  return { rt, state, bus };
}

test('each active flight plant runs once per stride with conserved dt; Swarm stays at 60 Hz', () => {
  const { rt, state, bus } = bootPlants();
  const flight = rt._plantsByDoor.flight;
  const swarm = rt._plantsByDoor.swarm;
  const runs = new Map();
  const originals = new Map();
  const spy = (plant) => {
    plant.update = (dt) => { const r = runs.get(plant) || { n: 0, dt: 0 }; r.n++; r.dt += dt; runs.set(plant, r); };
  };
  for (const plant of new Set([...flight, ...swarm])) {
    originals.set(plant, plant.update);
    spy(plant);
  }
  try {
    const phases = flight.map((p, i) => flightPlantPhase(p, i));
    assert.deepEqual(phases, flight.map((p, i) => flightPlantPhase(p, i)), 'phases are deterministic');
    assert.ok(phases.every((p) => p >= 0 && p < FLIGHT_PLANT_STRIDE));
    assert.ok(new Set(phases).size > FLIGHT_PLANT_STRIDE / 2, 'plants spread over the slots');

    const ticks = FLIGHT_PLANT_STRIDE * 60;
    for (let i = 0; i < ticks; i++) { state.tick = 1000 + i; rt.update(DT, state); }
    const active = flight.filter((p) => !p.sectors || p.sectors.includes('sector_helios_prime'));
    for (const plant of active) {
      const r = runs.get(plant);
      assert.equal(r.n, ticks / FLIGHT_PLANT_STRIDE, `${plant.name} runs once per stride`);
      const owed = rt._flightPhaseAccumDt[flightPlantPhase(plant, flight.indexOf(plant))];
      assert.ok(Math.abs(r.dt + owed - ticks * DT) < 1e-9, `${plant.name} dt is conserved`);
    }

    // A sector change and a load event both drop the owed time.
    state.tick++;
    state.world.currentSectorId = 'sector_ceres_belt';
    rt.update(DT, state);
    const owedAfterJump = Array.from(rt._flightPhaseAccumDt);
    assert.ok(owedAfterJump.every((v) => v <= DT * 1.0000001 + 1e-12), 'a sector change restarts the owed time');
    state.tick++;
    rt.update(DT, state);
    bus.emit('save:restoring', {});
    assert.ok(Array.from(rt._flightPhaseAccumDt).every((v) => v === 0), 'a load zeroes the owed time');
    for (const plant of originals.keys()) spy(plant); // the load booted every moment afresh
    state.tick -= 500;
    rt.update(DT, state);
    assert.ok(Array.from(rt._flightPhaseAccumDt).every((v) => v <= DT * 1.0000001 + 1e-12), 'a rewound clock restarts it');

    // Swarm: every tick, full dt.
    runs.clear();
    state.run = { kind: 'survival', ruleset: SWARM_RULESET };
    for (let i = 0; i < 20; i++) { state.tick = 3000 + i; rt.update(DT, state); }
    for (const plant of swarm) assert.equal(runs.get(plant).n, 20, `${plant.name} runs every Swarm tick`);

    // Events still reach plants inside the emit, not on a later slot.
    const hub = rt._eventHub;
    assert.ok(hub && hub.size > 0);
    const [event, channel] = [...hub.entries()].find(([, c]) => c.all.length > 0 || c.flight.length > 0);
    const list = channel.all.length > 0 ? channel.all : channel.flight;
    let hit = 0;
    const saved = list[0].fn;
    list[0].fn = () => { hit++; };
    state.run = null;
    bus.emit(event, {});
    list[0].fn = saved;
    assert.equal(hit, 1, 'event listeners stay immediate');
  } finally {
    for (const [plant, fn] of originals) plant.update = fn;
    rt.destroy();
  }
});

// ---- (d) stunt witnesses --------------------------------------------------------------------

function ship(id, x, z, extra = {}) {
  return {
    id, type: 'ship', alive: true, collides: true, radius: 2, mass: 100, hull: 100, hullMax: 100, team: 1,
    pos: { x, z }, vel: { x: 0, z: 0 }, data: { displayName: `Hull ${id}`, encounterId: 'encounter:1' }, ...extra,
  };
}

function witnessScene({ roots, near, far }) {
  const player = ship(0, 0, 0, { team: 0 });
  const all = [player];
  const sources = [];
  for (let i = 0; i < roots; i++) { const s = ship(100 + i, 20 + i, 5); sources.push(s); all.push(s); }
  for (let i = 0; i < near; i++) all.push(ship(10 + i, 30 + i * 5, 60 + i));
  for (let i = 0; i < far; i++) all.push(ship(500 + i, MAX_WITNESS_RANGE + 50 + i, 0));
  const state = {
    tick: 100, simTime: 100 / 60, mode: 'flight', playerId: 0, player: {},
    entities: new Map(all.map((e) => [e.id, e])), meta: { seed: 17 }, world: { currentSectorId: 'sector:a' },
    settings: {},
  };
  bindStuntEvidence(state);
  const journal = journalFor(state);
  sources.forEach((s, i) => {
    journal.roots.set(`root:${i}`, {
      id: `root:${i}`, actorId: 0, tick: 90 + i % 8, sourceId: s.id, sourceLife: bodyLife(s, state).id, nodes: [],
    });
  });
  return { state, sources };
}

test('the witness sweep profiles only candidates inside the range, and caps rays newest-first', () => {
  const { state } = witnessScene({ roots: 1, near: 3, far: 25 });
  observeStuntWitnesses(state);
  assert.ok(witnessPassStats.profiles <= 4, `only the source and the 3 near hulls are profiled (saw ${witnessPassStats.profiles})`);

  const burst = witnessScene({ roots: 32, near: 8, far: 4 });
  observeStuntWitnesses(burst.state);
  assert.ok(witnessPassStats.losChecks > 0);
  assert.ok(witnessPassStats.losChecks <= MAX_LOS_CHECKS_PER_PASS, `a 32 x 8 burst casts at most ${MAX_LOS_CHECKS_PER_PASS} rays`);
  const episodes = witnessState(burst.state).episodes;
  const newest = [...journalFor(burst.state).roots.values()].sort((a, b) => b.tick - a.tick || String(b.id).localeCompare(String(a.id)))[0];
  const rows = Object.values(episodes[newest.id].observers);
  assert.ok(rows.length > 0, 'the newest root was served first');
  assert.ok(rows.some((r) => (r.sourceTicks || 0) > 0 || (r.transferTicks || 0) >= 0));
});

test('malformed restored episodes are still replaced when no observer is near', () => {
  const { state } = witnessScene({ roots: 1, near: 0, far: 3 });
  witnessState(state).episodes['root:0'] = 7;
  observeStuntWitnesses(state);
  const episode = witnessState(state).episodes['root:0'];
  assert.equal(typeof episode, 'object');
  assert.equal(Object.getPrototypeOf(episode.observers), null);
});
