// Plants that send a stranger ship to the pilot: it must come from out of sight
// (far enough to stay awake in transit) and leave the same way, never popping
// in or out at the pilot's shoulder. Pattern copied from silentMechanics (PL-293).

import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { hash32 } from '../src/core/rng.js';
import {
  BORROWED_BOOST_EVENT, BORROWED_BOOST_TUNING, borrowedBoostPlant,
} from '../src/systems/plants/borrowedBoost.js';
import {
  AFTER_HOURS_COACH_EVENT, AFTER_HOURS_COACH_TUNING, afterHoursCoachPlant,
} from '../src/systems/plants/afterHoursCoach.js';
import {
  CONVOY_GODMOTHER_EVENT, CONVOY_GODMOTHER_TUNING, convoyGodmotherPlant,
} from '../src/systems/plants/convoyGodmother.js';

let idSeq = 5000;

function makeState(opts = {}) {
  const state = {
    mode: 'flight', simTime: 300, tick: 6000, playerId: 'p1',
    entities: new Map(), entityIndex: { stations: [] },
    world: { currentSectorId: 's1', activeSector: { hazards: [] } },
    meta: { seed: 1 }, entityList: [], ...opts,
  };
  return state;
}

function makePlayer(state, pos = { x: 0, z: 0 }) {
  const player = {
    id: state.playerId, alive: true, type: 'ship', isPlayer: true,
    pos: { ...pos }, vel: { x: 0, z: 0 }, rot: 0, radius: 6, mass: 12,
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

function seedWithRoll(plId, chancePct, tag = 'spawn') {
  for (let seed = 1; seed < 50000; seed++) {
    if (hash32(seed, 's1', plId, tag) % 100 < chancePct) return seed;
  }
  throw new Error(`no seed for ${plId} ${tag}`);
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

function fixtureGate(state, id, pos) {
  const st = { id, type: 'station', alive: true, pos: { ...pos }, radius: 72, data: { stationId: id, isGate: true } };
  state.entityIndex.stations.push(st);
  state.entities.set(id, st);
  return st;
}

const distTo = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);

test('PL-296 borrowed boost: racer comes from out of sight awake, and flies off out of sight', () => {
  const state = makeState({ meta: { seed: seedWithRoll('pl296', BORROWED_BOOST_TUNING.spawnChancePct, 'queue') } });
  const player = makePlayer(state);
  fixtureGate(state, 'gate1', { x: 200, z: 0 });
  const h = makeHarness(state);
  borrowedBoostPlant.init({ state, bus: h.bus, helpers: h.helpers });
  sweep(borrowedBoostPlant, state, 4, 1);
  const racer = spawnedBy(h.rec, 'pl296', 'racer')[0];
  assert.ok(racer, 'racer spawns at the queue');
  assert.ok(distTo(racer, player) > 480, `racer out of sight at spawn (${Math.round(distTo(racer, player))})`);
  assert.equal(racer.data.transitCritical, true, 'racer stays awake flying in');
  racer.pos = { x: player.pos.x - 120, z: player.pos.z };
  player.vel = { x: 0, z: 60 };
  sweep(borrowedBoostPlant, state, 1, 1 / 60);
  assert.equal(eventsOf(h.rec, BORROWED_BOOST_EVENT, 'ride_started').length, 1, 'ride engages');
  sweep(borrowedBoostPlant, state, 3, 1);
  assert.equal(eventsOf(h.rec, BORROWED_BOOST_EVENT, 'ride_over').length, 1, 'ride ends');
  assert.equal(h.rec.removes.includes(racer.id), false, 'racer not removed in view');
  racer.pos = { x: player.pos.x + 700, z: player.pos.z };
  sweep(borrowedBoostPlant, state, 1, 1);
  assert.ok(h.rec.removes.includes(racer.id), 'racer gone once out of sight');
});

test('PL-304 after-hours coach: coach comes from out of sight awake, and waves off out of sight', () => {
  const state = makeState({
    simTime: 450,
    meta: { seed: seedWithRoll('pl304', AFTER_HOURS_COACH_TUNING.spawnChancePct, 'mouth') },
  });
  const player = makePlayer(state);
  fixtureGate(state, 'mouth1', { x: 200, z: 0 });
  const h = makeHarness(state);
  afterHoursCoachPlant.init({ state, bus: h.bus, helpers: h.helpers });
  sweep(afterHoursCoachPlant, state, 4, 1);
  const coach = spawnedBy(h.rec, 'pl304', 'retired_pilot')[0];
  assert.ok(coach, 'coach spawns at the mouth');
  assert.ok(distTo(coach, player) > 480, `coach out of sight at spawn (${Math.round(distTo(coach, player))})`);
  assert.equal(coach.data.transitCritical, true, 'coach stays awake flying in');
  coach.pos = { x: player.pos.x + 90, z: player.pos.z };
  player.vel = { x: 60, z: 0 };
  sweep(afterHoursCoachPlant, state, 1, 1 / 60);
  assert.equal(eventsOf(h.rec, AFTER_HOURS_COACH_EVENT, 'clean_takeoff').length, 1, 'clean takeoff registers');
  sweep(afterHoursCoachPlant, state, 6, 1);
  assert.equal(eventsOf(h.rec, AFTER_HOURS_COACH_EVENT, 'paced_out').length, 1, 'coach paces out and waves');
  assert.equal(h.rec.removes.includes(coach.id), false, 'coach not removed in view');
  coach.pos = { x: player.pos.x + 700, z: player.pos.z };
  sweep(afterHoursCoachPlant, state, 1, 1);
  assert.ok(h.rec.removes.includes(coach.id), 'coach gone once out of sight');
});

test('PL-292 convoy godmother: freighters stay awake flying off and are not removed at the junction', () => {
  const state = makeState({ meta: { seed: seedWithRoll('pl292', CONVOY_GODMOTHER_TUNING.spawnChancePct) } });
  const player = makePlayer(state, { x: 0, z: 0 }, );
  player.hull = 4;
  const h = makeHarness(state);
  convoyGodmotherPlant.init({ state, bus: h.bus, helpers: h.helpers });
  h.bus.emit('sector:enter', { sectorId: 's1' });
  const lead = spawnedBy(h.rec, 'pl292', 'lead')[0];
  const wing = spawnedBy(h.rec, 'pl292', 'wing')[0];
  assert.ok(lead && wing, 'convoy adopts the struggling stranger');
  assert.equal(lead.data.transitCritical, true, 'lead stays awake flying off');
  assert.equal(wing.data.transitCritical, true, 'wing stays awake flying off');
  player.pos = { x: lead.pos.x + 60, z: lead.pos.z };
  sweep(convoyGodmotherPlant, state, 5, 1);
  fixtureGate(state, 'junction1', { x: player.pos.x + 200, z: player.pos.z });
  sweep(convoyGodmotherPlant, state, 1, 1);
  assert.equal(eventsOf(h.rec, CONVOY_GODMOTHER_EVENT, 'waved_off').length, 1, 'wave-off at the junction');
  assert.equal(h.rec.removes.includes(lead.id), false, 'lead not removed in view');
  assert.equal(h.rec.removes.includes(wing.id), false, 'wing not removed in view');
  lead.pos = { x: player.pos.x + 700, z: player.pos.z };
  wing.pos = { x: player.pos.x + 700, z: player.pos.z + 20 };
  sweep(convoyGodmotherPlant, state, 1, 1);
  assert.ok(h.rec.removes.includes(lead.id), 'lead gone once out of sight');
  assert.ok(h.rec.removes.includes(wing.id), 'wing gone once out of sight');
});
