// FB-022 — arena props are bodies the Massline can move.
//
// The Cryo Drift's coolant tank / heat manifold are real dynamic bodies the room owns (the
// mines path's room-solid owner), tetherable and shootable. The law follows the body: a
// coolant tank thrown into a hot quadrant cools a window of it.
// fh2-x-swarm-rooms-cut: Storm Lattice and its relay bodies left Swarm.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import {
  CRYO_ARENA_ID,
  CRYO_PROP_VENT_TICKS,
  cryoZoneAt,
} from '../src/systems/cryoDriftArena.js';
import { mines } from '../src/systems/mines.js';
import {
  ARENA_FIELD_SLOT_IDS,
  survivalArena,
} from '../src/systems/survivalArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';

const SEED = 4242;
const ANCHOR = { x: 400, z: -120 };
const DT = 1 / 60;

function makeFakeFields() {
  const live = new Map();
  return {
    live,
    registerEnvironmental(spec) {
      const id = String(spec && spec.id != null ? spec.id : 'field');
      const record = { ...spec, id };
      live.set(id, record);
      return record;
    },
    registerExternal(spec) { return this.registerEnvironmental(spec); },
    unregisterExternal(id) { return live.delete(String(id)); },
    updateExternal(id, patch) {
      const record = live.get(String(id));
      if (record && patch) Object.assign(record, patch);
      return record || null;
    },
    hasExternal(id) { return live.has(String(id)); },
  };
}

function boot({ seed = SEED, anchor = ANCHOR } = {}) {
  const state = createGameState(seed);
  state.simTime = 0;
  const bus = createBus();
  const helpers = {
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = {
        ...spec,
        id,
        alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { ...spec.vel } : { x: 0, z: 0 },
      };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const player = {
    id: state.nextEntityId++,
    alive: true,
    type: 'ship',
    team: 0,
    pos: { ...anchor },
    vel: { x: 0, z: 0 },
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  const fakeFields = makeFakeFields();
  const registry = { get: (name) => (name === 'fields' ? fakeFields : null) };
  const ctx = { state, bus, helpers, registry };
  mines.init(ctx);
  survivalArena.init(ctx);
  return { state, bus, helpers, fakeFields, player };
}

function installWave(harness, { wave = 1, arenaId }) {
  const run = createRunState({ kind: 'survival', ruleset: 'scored', seed: SEED });
  run.arenaId = arenaId;
  run.phase = 'wave_intro';
  run.wave = wave;
  harness.state.run = run;
  const plan = planWave({ seed: SEED, arenaId, wave });
  assert.notEqual(plan.ok, false, `${arenaId} wave ${wave} must plan`);
  harness.bus.emit('run:wavePlanned', { wave, plan, tick: 0 });
  return plan;
}

function propBodies(state, role) {
  return state.entityList.filter((e) => e.data && e.data.propRole === role);
}

function tick(harness, n = 1) {
  for (let i = 0; i < n; i++) survivalArena.update(DT, harness.state);
}

test('cryo props materialize as real dynamic arena-owned bodies', () => {
  const h2 = boot();
  installWave(h2, { arenaId: CRYO_ARENA_ID });
  const coolant = propBodies(h2.state, 'coolant');
  const heat = propBodies(h2.state, 'heat');
  assert.equal(coolant.length, 1);
  assert.equal(heat.length, 1);
  assert.equal(coolant[0].physicsBody.dynamic, true);
  assert.equal(coolant[0].collides, true);
  assert.ok(coolant[0].mass > 0 && coolant[0].mass < 500, 'a throwable tank, not terrain');
});

test('cryo: a tank thrown into a hot quadrant cools a window of it, then is spent', () => {
  const h = boot();
  installWave(h, { arenaId: CRYO_ARENA_ID });
  const tank = h.state.entityList.find((e) => e.data && e.data.roomToyId === 'coolant_tank');
  const room = survivalArena._cryoRoom;
  assert.ok(tank && room);
  const home = { x: tank.pos.x, z: tank.pos.z };
  // The thermal map re-authored in 36fc8afd1a docks the tank on a warm lip: home reads
  // 'insulated', and the pocket only asserts 'cold' where it overrides a hot zone (plume).
  assert.equal(cryoZoneAt(room, home), 'insulated', 'the docked tank sits on the warm lip');

  // Throw it into the hot plume: the pocket rides the body; a point beside it still bakes.
  tank.pos.x = room.at.x + 690;
  tank.pos.z = room.at.z + 380;
  tick(h, 1);
  assert.equal(cryoZoneAt(room, tank.pos), 'cold', 'the pocket followed the thrown tank');
  const beside = { x: tank.pos.x + 100, z: tank.pos.z };
  assert.equal(cryoZoneAt(room, beside), 'hot', 'outside the pocket the quadrant still vents');
  const marker = h.fakeFields.live.get(ARENA_FIELD_SLOT_IDS[0]);
  assert.ok(Math.abs(marker.center.x - tank.pos.x) < 1e-9, 'the occupancy marker rides too');

  // The window is bounded: after the vent charge drains the pocket is spent debris.
  tick(h, CRYO_PROP_VENT_TICKS);
  assert.equal(cryoZoneAt(room, tank.pos), 'hot', 'a spent tank stops cooling the quadrant');
  assert.deepEqual(room.props.coolant, [], 'the room no longer lists a live coolant pocket');

  // Re-docking the body restores the authored pocket (replumbed at home).
  tank.pos.x = home.x;
  tank.pos.z = home.z;
  tick(h, 1);
  assert.equal(cryoZoneAt(room, home), 'insulated', 'a re-docked tank is back on the warm lip');
});

test('cryo: a dead prop body takes its pocket with it', () => {
  const h = boot();
  installWave(h, { arenaId: CRYO_ARENA_ID });
  const tank = h.state.entityList.find((e) => e.data && e.data.roomToyId === 'coolant_tank');
  const room = survivalArena._cryoRoom;
  // Displace the tank into the hot plume, where only its pocket makes the spot cold.
  tank.pos.x = room.at.x + 690;
  tank.pos.z = room.at.z + 380;
  tick(h, 1);
  assert.equal(cryoZoneAt(room, tank.pos), 'cold', 'the thrown tank cools its landing');
  // Shoot it dead: the pocket dies with the body — the wreck cools nothing.
  tank.alive = false;
  tick(h, 1);
  assert.deepEqual(room.props.coolant, [], 'a dead tank leaves no pocket');
  assert.equal(cryoZoneAt(room, tank.pos), 'hot', 'the wreck is just debris in the heat');
});

test('release: the room still owns teardown and prop bodies die with the room', () => {
  const h = boot();
  installWave(h, { arenaId: CRYO_ARENA_ID });
  const props = [...propBodies(h.state, 'coolant'), ...propBodies(h.state, 'heat')];
  assert.equal(props.length, 2);
  h.bus.emit('run:waveCleared', { wave: 1 });
  for (const prop of props) assert.equal(prop.alive, false, 'room release kills the props');
});
