// Stranger ships that pace or convoy beside the pilot must leave the same way they
// came: awake in transit (transitCritical) and removed only out of sight (480+ WU).

import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { hash32 } from '../src/core/rng.js';
import {
  MEASURING_HULL_EVENT, MEASURING_HULL_TUNING, measuringHullPlant,
} from '../src/systems/plants/measuringHullPlant.js';
import {
  EMPTY_BERTH_EVENT, EMPTY_BERTH_TUNING, emptyBerthSlotPoint, emptyBerthPlant,
} from '../src/systems/plants/emptyBerthPlant.js';

let idSeq = 9000;

function makeState(opts = {}) {
  return {
    mode: 'flight', simTime: 300, tick: 6000, playerId: 'p1',
    entities: new Map(), entityIndex: { stations: [] },
    world: { currentSectorId: 's1', activeSector: { hazards: [] } },
    meta: { seed: 1 }, entityList: [], ...opts,
  };
}

function makePlayer(state, pos = { x: 0, z: 0 }, vel = { x: 0, z: 0 }) {
  const player = {
    id: state.playerId, alive: true, type: 'ship', isPlayer: true,
    pos: { ...pos }, vel: { ...vel }, rot: 0, radius: 6, mass: 12,
    hull: 10, hullMax: 10, cargo: { usedMass: 0 }, data: {},
  };
  state.entities.set(player.id, player);
  return player;
}

function makeHarness(state) {
  const rec = { spawns: [], removes: [], voice: [], events: [] };
  const bus = createBus();
  const origEmit = bus.emit.bind(bus);
  bus.emit = (event, payload) => { rec.events.push({ event, payload }); return origEmit(event, payload); };
  const helpers = {
    spawnEntity(spec) {
      const ent = { id: `ent_${idSeq++}`, alive: true, ...spec, pos: { ...(spec.pos || { x: 0, z: 0 }) }, vel: { ...(spec.vel || { x: 0, z: 0 }) } };
      ent.pos.set = (x, y, z) => { ent.pos.x = x; if (y !== undefined) ent.pos.y = y; ent.pos.z = z; };
      ent.data = spec.data ? { ...spec.data } : {};
      rec.spawns.push(ent);
      state.entities.set(ent.id, ent);
      state.entityList.push(ent);
      return ent;
    },
    removeEntity(id) {
      rec.removes.push(id);
      state.entities.delete(id);
      const i = state.entityList.findIndex((e) => e && e.id === id);
      if (i >= 0) state.entityList.splice(i, 1);
    },
    voice: { say(u) { rec.voice.push(u); } },
  };
  return { rec, bus, helpers };
}

function seedWithRoll(plId, chancePct) {
  for (let seed = 1; seed < 50000; seed++) {
    if (hash32(seed, 's1', plId, 'spawn') % 100 < chancePct) return seed;
  }
  throw new Error(`no seed for ${plId}`);
}

function sweep(mod, state, steps = 1, dt = 1) {
  for (let i = 0; i < steps; i++) {
    state.simTime += dt;
    state.tick += Math.round(dt * 60);
    mod.update(dt);
  }
}

function spawnedBy(rec, plId, role) {
  return rec.spawns.filter((e) => e.data && e.data.plants && e.data.plants[plId] && e.data.plants[plId].role === role);
}

function eventsOf(rec, name, kind) {
  return rec.events.filter((e) => e.event === name && e.payload && e.payload.kind === kind);
}

test('PL-206 measuring hull: awake in transit, and lost only out of sight', () => {
  const state = makeState({ meta: { seed: seedWithRoll('pl206', MEASURING_HULL_TUNING.spawnChancePct) } });
  const player = makePlayer(state, { x: 0, z: 0 }, { x: 100, z: 0 });
  const h = makeHarness(state);
  measuringHullPlant.init({ state, bus: h.bus, helpers: h.helpers });
  h.bus.emit('sector:enter', { sectorId: 's1' });
  const hull = spawnedBy(h.rec, 'pl206', 'unmarked')[0];
  assert.ok(hull, 'the unmarked hull paces in');
  assert.equal(hull.data.transitCritical, true, 'hull stays awake flying in and out');
  player.vel = { x: 200, z: 0 };
  sweep(measuringHullPlant, state, MEASURING_HULL_TUNING.breakHoldS + 1);
  assert.equal(eventsOf(h.rec, MEASURING_HULL_EVENT, 'lost_them').length, 1, 'broke off and lost them');
  assert.equal(h.rec.removes.includes(hull.id), false, 'hull not removed in view');
  hull.pos = { x: player.pos.x + 700, z: player.pos.z };
  sweep(measuringHullPlant, state, 1);
  assert.ok(h.rec.removes.includes(hull.id), 'hull gone once out of sight');
});

test('PL-157 empty berth: convoy awake in transit, and departs out of sight at the far dock', () => {
  const state = makeState({ meta: { seed: seedWithRoll('pl157', EMPTY_BERTH_TUNING.spawnChancePct) } });
  const player = makePlayer(state);
  const h = makeHarness(state);
  emptyBerthPlant.init({ state, bus: h.bus, helpers: h.helpers });
  h.bus.emit('sector:enter', { sectorId: 's1' });
  const convoy = spawnedBy(h.rec, 'pl157', 'convoy');
  const farBeacon = h.rec.spawns.find((e) => e.data.storyPropKind === 'convoy_route_beacon' && e.pos.z < 0);
  assert.equal(convoy.length, EMPTY_BERTH_TUNING.convoyShips, 'three ships, one gap');
  assert.equal(convoy[0].data.transitCritical, true, 'convoy stays awake flying the line out');
  const lead = convoy[0];
  const slot0 = emptyBerthSlotPoint(lead.pos, 0, -1, 0);
  player.pos = { x: slot0.x, z: slot0.z };
  sweep(emptyBerthPlant, state);
  lead.pos.z -= EMPTY_BERTH_TUNING.beaconSpacingWu * EMPTY_BERTH_TUNING.holdBeaconsMin;
  const slot = emptyBerthSlotPoint(lead.pos, 0, -1, 0);
  player.pos = { x: slot.x, z: slot.z };
  sweep(emptyBerthPlant, state);
  assert.equal(eventsOf(h.rec, EMPTY_BERTH_EVENT, 'lamps_synced').length, 1, 'lamps sync');
  lead.pos.z = farBeacon.pos.z + 50;
  player.pos = { x: lead.pos.x, z: lead.pos.z + EMPTY_BERTH_TUNING.shipSpacingWu + 30 };
  sweep(emptyBerthPlant, state);
  assert.equal(eventsOf(h.rec, EMPTY_BERTH_EVENT, 'share_taken').length, 1, 'fourth share taken');
  assert.equal(h.rec.removes.includes(lead.id), false, 'convoy not removed in view');
  for (const ship of convoy) ship.pos = { x: player.pos.x + 700, z: player.pos.z };
  sweep(emptyBerthPlant, state);
  assert.ok(h.rec.removes.includes(lead.id), 'convoy gone once out of sight');
});
