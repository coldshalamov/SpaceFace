// Plants that gained the shared see-off (sendOff/stepLeaving in plantSupport): a stranger
// ship comes from out of sight awake (transitCritical), speaks on arrival, and is removed
// only out of sight — never popped in or out at the pilot's shoulder.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { hash32 } from '../src/core/rng.js';
import {
  SHARED_CAB_EVENT, SHARED_CAB_TUNING, sharedCabPlant,
} from '../src/systems/plants/sharedCab.js';
import {
  SHADOW_PILOT_EVENT, SHADOW_PILOT_TUNING, shadowPilotPlant,
} from '../src/systems/plants/shadowPilotPlant.js';
import {
  SAME_TIME_TOMORROW_EVENT, SAME_TIME_TOMORROW_TUNING, sameTimeTomorrowPlant,
} from '../src/systems/plants/sameTimeTomorrowPlant.js';
import {
  RESCUE_DIVIDEND_EVENT, RESCUE_DIVIDEND_TUNING, recordRescue, rescueDividendPlant,
} from '../src/systems/plants/rescueDividend.js';
import { pl84GoodTurn, PL84_PUSHED_EVENT } from '../src/systems/plants/pl84GoodTurn.js';
import { pl86Itemised, PL86_ARRIVED_EVENT, PL86_PAID_EVENT } from '../src/systems/plants/pl86Itemised.js';
import {
  pl87Copycat, PL87_TRIED_EVENT, PL87_LANDED_EVENT, PL87_APPLAUD_EVENT,
} from '../src/systems/plants/pl87Copycat.js';
import { pl96SomethingBig } from '../src/systems/plants/pl96SomethingBig.js';
import {
  PLANTS_WRONG_WAY_TUG_EVENT, WRONG_WAY_TUNING, wrongWayOps,
} from '../src/systems/plants/wrongWay.js';
import { makeShip, makePlayer as fixturePlayer, makeState as fixtureState, makeHost } from './helpers/plantsWorldFixtures.mjs';

let idSeq = 31000;

function makeState(opts = {}) {
  return {
    mode: 'flight', simTime: 300, tick: 6000, playerId: 'p1',
    entities: new Map(), entityIndex: { stations: [] },
    world: { currentSectorId: 's1', activeSector: { hazards: [], stations: [] } },
    meta: { seed: 1 }, entityList: [], run: null,
    combat: { attachments: { byId: {} } },
    ...opts,
  };
}

function makePlayer(state, pos = { x: 0, z: 0 }, vel = { x: 0, z: 0 }) {
  const player = {
    id: state.playerId, alive: true, type: 'ship', isPlayer: true,
    pos: { ...pos }, vel: { ...vel }, rot: 0, radius: 6, mass: 12,
    hull: 100, hullMax: 100, data: {},
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  return player;
}

function makeHarness(state) {
  const rec = { spawns: [], removes: [], voice: [], events: [] };
  const bus = createBus();
  const origEmit = bus.emit.bind(bus);
  bus.emit = (event, payload) => { rec.events.push({ event, payload }); return origEmit(event, payload); };
  const helpers = {
    spawnEntity(spec) {
      const ent = {
        id: spec.id ?? `ent_${idSeq++}`, alive: true, ...spec,
        pos: { ...(spec.pos || { x: 0, z: 0 }) }, vel: { ...(spec.vel || { x: 0, z: 0 }) },
      };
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

const distTo = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);

function fixtureStation(state, id, pos, data = {}) {
  const st = { id, type: 'station', alive: true, pos: { ...pos }, radius: 72, data: { stationId: id, ...data } };
  state.entityIndex.stations.push(st);
  state.entities.set(id, st);
  state.entityList.push(st);
  return st;
}

test('PL-301 shared cab: pair flies off out of sight at the junction', () => {
  const state = makeState({ meta: { seed: seedWithRoll('pl301', SHARED_CAB_TUNING.spawnChancePct) } });
  const player = makePlayer(state);
  const gate = fixtureStation(state, 'junction9', { x: 1200, z: 0 }, { isGate: true });
  const h = makeHarness(state);
  sharedCabPlant.init({ state, bus: h.bus, helpers: h.helpers });
  h.bus.emit('sector:enter', { sectorId: 's1' });
  const lead = spawnedBy(h.rec, 'pl301', 'lead')[0];
  const trail = spawnedBy(h.rec, 'pl301', 'trail')[0];
  assert.ok(lead && trail, 'the pair forms');
  assert.equal(lead.data.transitCritical, true, 'lead stays awake flying off');
  assert.equal(trail.data.transitCritical, true, 'trail stays awake flying off');
  player.pos = { x: gate.pos.x, z: gate.pos.z };
  sweep(sharedCabPlant, state, 1);
  assert.equal(h.rec.removes.includes(lead.id), false, 'pair not removed in view at the junction');
  lead.pos = { x: player.pos.x + 700, z: player.pos.z };
  trail.pos = { x: player.pos.x + 700, z: player.pos.z + 20 };
  sweep(sharedCabPlant, state, 1);
  assert.ok(h.rec.removes.includes(lead.id) && h.rec.removes.includes(trail.id), 'pair gone once out of sight');
});

test('PL-133 shadow pilot: the rookie flies off out of sight when the window closes', () => {
  const state = makeState({ meta: { seed: seedWithRoll('pl133', SHADOW_PILOT_TUNING.spawnChancePct) } });
  const player = makePlayer(state);
  const h = makeHarness(state);
  shadowPilotPlant.init({ state, bus: h.bus, helpers: h.helpers });
  h.bus.emit('sector:enter', { sectorId: 's1' });
  const rookie = spawnedBy(h.rec, 'pl133', 'rookie')[0];
  assert.ok(rookie, 'the rookie latches on');
  assert.equal(rookie.data.transitCritical, true, 'rookie stays awake flying off');
  h.bus.emit('dock:range', { inRange: true, stationId: 'st1' });
  assert.equal(eventsOf(h.rec, SHADOW_PILOT_EVENT, 'window_closed').length, 1, 'window closes on the dock');
  assert.equal(h.rec.removes.includes(rookie.id), false, 'rookie not removed in view');
  rookie.pos = { x: player.pos.x + 700, z: player.pos.z };
  sweep(shadowPilotPlant, state, 1);
  assert.ok(h.rec.removes.includes(rookie.id), 'rookie gone once out of sight');
});

test('PL-208 same time tomorrow: the crossing stranger flies off on the yield', () => {
  const state = makeState({ meta: { seed: seedWithRoll('pl208', SAME_TIME_TOMORROW_TUNING.spawnChancePct) } });
  const player = makePlayer(state);
  const h = makeHarness(state);
  sameTimeTomorrowPlant.init({ state, bus: h.bus, helpers: h.helpers });
  h.bus.emit('sector:enter', { sectorId: 's1' });
  const stranger = spawnedBy(h.rec, 'pl208', 'stranger')[0];
  const beacon = h.rec.spawns.find((e) => e.data && e.data.storyPropKind === 'same_time_beacon');
  assert.ok(stranger && beacon, 'the crossing is set');
  assert.equal(stranger.data.transitCritical, true, 'stranger stays awake flying off');
  player.pos = { x: beacon.pos.x, z: beacon.pos.z };
  sweep(sameTimeTomorrowPlant, state, 1);
  assert.equal(eventsOf(h.rec, SAME_TIME_TOMORROW_EVENT, 'appointment_made').length, 1, 'the yield names the appointment');
  assert.equal(h.rec.removes.includes(stranger.id), false, 'stranger not removed in view');
  stranger.pos = { x: player.pos.x + 700, z: player.pos.z };
  sweep(sameTimeTomorrowPlant, state, 1);
  assert.ok(h.rec.removes.includes(stranger.id), 'stranger gone once out of sight');
});

test('PL-299 rescue dividend: the rescuer comes from out of sight and leaves the same way', () => {
  const state = makeState();
  const player = makePlayer(state);
  fixtureStation(state, 'st1', { x: 300, z: 0 });
  const h = makeHarness(state);
  rescueDividendPlant.init({ state, bus: h.bus, helpers: h.helpers });
  recordRescue(rescueDividendPlant._ledger, 'old_stranger', 4001, state.simTime - 1000);
  sweep(rescueDividendPlant, state, 4, 1);
  const rescuer = spawnedBy(h.rec, 'pl299', 'dividend_rescuer')[0];
  assert.ok(rescuer, 'the rescuer is coming');
  assert.ok(distTo(rescuer, player) > 480, `rescuer from out of sight (${Math.round(distTo(rescuer, player))})`);
  assert.equal(rescuer.data.transitCritical, true, 'rescuer stays awake flying in');
  player.pos = { x: 280, z: 0 };
  rescuer.pos = { x: player.pos.x + 50, z: player.pos.z };
  sweep(rescueDividendPlant, state, 1, 1 / 60);
  assert.equal(eventsOf(h.rec, RESCUE_DIVIDEND_EVENT, 'dividend_paid').length, 1, 'the pool quotes your number at the doorstep');
  assert.equal(h.rec.removes.includes(rescuer.id), false, 'rescuer not removed in view');
  rescuer.pos = { x: player.pos.x + 700, z: player.pos.z };
  sweep(rescueDividendPlant, state, 1, 1 / 60);
  assert.ok(h.rec.removes.includes(rescuer.id), 'rescuer gone once out of sight');
});

function bootRaw(plant, sectorId) {
  const state = makeState({ simTime: 30, world: { currentSectorId: sectorId, activeSector: { hazards: [], stations: [] } } });
  state.playerId = 1;
  const h = makeHarness(state);
  const inst = Object.assign(Object.create(Object.getPrototypeOf(plant)), plant);
  inst.init({ state, bus: h.bus, helpers: h.helpers });
  const player = h.helpers.spawnEntity({ id: 1, type: 'ship', team: 1, mass: 60, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } });
  player.hull = 100;
  player.hullMax = 100;
  return { state, player, inst, ...h };
}

test('PL-84 good turn: the tug comes from out of sight, pushes on arrival, leaves the same way', () => {
  const h = bootRaw(pl84GoodTurn, 'sector_tethys_junction');
  h.state.world.activeSector.stations = [{ id: 900, stationId: 'station_test', pos: { x: 500, z: 500 } }];
  h.bus.emit('plants:pl36:rescued', {});
  h.bus.emit('plants:pl71:saved', {});
  h.bus.emit('plants:pl43:helpedAndSplit', {});
  h.player.hull = 5;
  h.player.vel = { x: 0, z: 0 };
  h.inst.update(0.2, h.state);
  const tug = h.rec.spawns.find((e) => e.data && e.data.pl84GoodTurnTug);
  assert.ok(tug, 'a passing tug is sent for');
  assert.ok(distTo(tug, h.player) > 480, 'the tug comes from out of sight');
  assert.equal(tug.data.transitCritical, true, 'tug stays awake flying in');
  assert.equal(eventsOf(h.rec, PL84_PUSHED_EVENT).length, 0, 'no push until it arrives');
  tug.pos = { x: 40, z: 0 };
  h.inst.update(0.2, h.state);
  assert.equal(eventsOf(h.rec, PL84_PUSHED_EVENT).length, 1, 'the tug pushes on arrival');
  assert.equal(h.rec.removes.includes(tug.id), false, 'tug not removed in view');
  tug.pos = { x: h.player.pos.x + 700, z: h.player.pos.z };
  h.inst.update(0.2, h.state);
  assert.ok(h.rec.removes.includes(tug.id), 'tug gone once out of sight');
  h.inst.destroy();
});

test('PL-86 itemised: Tolliver comes from out of sight, settles, and flies off', () => {
  const h = bootRaw(pl86Itemised, 'sector_ceres_belt');
  for (let i = 0; i < 3; i++) h.bus.emit('entity:killed', { id: 900 + i, killerId: 1, parked: true });
  h.inst.update(0.2, h.state);
  const tol = h.rec.spawns.find((e) => e.data && e.data.pl86Tolliver);
  assert.ok(tol, 'Tolliver is sent for');
  assert.ok(distTo(tol, h.player) > 480, 'Tolliver comes from out of sight');
  assert.equal(tol.data.transitCritical, true, 'Tolliver stays awake flying in');
  assert.equal(eventsOf(h.rec, PL86_ARRIVED_EVENT).length, 0, 'no arrival until he falls in');
  tol.pos = { x: 100, z: 0 };
  h.inst.update(0.2, h.state);
  assert.equal(eventsOf(h.rec, PL86_ARRIVED_EVENT).length, 1, 'Tolliver arrives alongside');
  h.bus.emit('dock:docked', { entityId: 1 });
  assert.equal(eventsOf(h.rec, PL86_PAID_EVENT).length, 1, 'settled at the dock');
  assert.equal(h.rec.removes.includes(tol.id), false, 'Tolliver not removed in view');
  tol.pos = { x: h.player.pos.x + 700, z: h.player.pos.z };
  h.inst.update(0.2, h.state);
  assert.ok(h.rec.removes.includes(tol.id), 'Tolliver gone once out of sight');
  h.inst.destroy();
});

test('PL-87 copycat: the kid comes from out of sight, lands it, and flies off applauded', () => {
  const h = bootRaw(pl87Copycat, 'sector_ceres_belt');
  h.state.simTime = 25;
  h.bus.emit('entity:killed', { killerId: 1, targetId: 999, thrownByPlayer: true });
  h.inst.update(0.2, h.state);
  const kid = h.rec.spawns.find((e) => e.data && e.data.pl87CopycatKid);
  assert.ok(kid, 'the kid is coming to watch');
  assert.ok(distTo(kid, h.player) > 480, 'the kid comes from out of sight');
  assert.equal(kid.data.transitCritical, true, 'kid stays awake flying in');
  assert.equal(eventsOf(h.rec, PL87_TRIED_EVENT).length, 0, 'no try until the kid arrives');
  kid.pos = { x: 100, z: 0 };
  h.inst.update(0.2, h.state);
  assert.equal(eventsOf(h.rec, PL87_TRIED_EVENT).length, 1, 'tries and spins out on arrival');
  h.state.world.currentSectorId = 'sector_vesta_forge';
  h.inst.update(0.2, h.state);
  assert.equal(eventsOf(h.rec, PL87_LANDED_EVENT).length, 1, 'lands it later, alongside');
  h.bus.emit('plants:pl87:applaud', {});
  assert.equal(eventsOf(h.rec, PL87_APPLAUD_EVENT).length, 1, 'applauded');
  assert.equal(h.rec.removes.includes(kid.id), false, 'kid not removed in view');
  kid.pos = { x: h.player.pos.x + 700, z: h.player.pos.z };
  h.inst.update(0.2, h.state);
  assert.ok(h.rec.removes.includes(kid.id), 'kid gone once out of sight');
  h.inst.destroy();
});

test('PL-96 something big: the mass stays awake on its drift', () => {
  const h = bootRaw(pl96SomethingBig, 'sector_triton_wake');
  h.state.world.pl96ForceWindow = true;
  h.inst.update(0.1, h.state);
  const mass = h.rec.spawns.find((e) => e.data && e.data.pl96Leviathan);
  assert.ok(mass, 'something big is spawned');
  assert.equal(mass.data.transitCritical, true, 'the mass stays awake drifting far out');
  const x0 = mass.pos.x;
  h.inst.update(0.5, h.state);
  h.inst.update(0.5, h.state);
  assert.ok(mass.pos.x > x0, `the mass drifts on (${Math.round(mass.pos.x - x0)} WU)`);
  h.inst.destroy();
});

test('PL-154 wrong way: the tug comes from out of sight and flies off on the stand-down', () => {
  const bus = createBus();
  const tugEvents = [];
  bus.on(PLANTS_WRONG_WAY_TUG_EVENT, (p) => tugEvents.push(p));
  const player = fixturePlayer({ vx: 120 });
  const haulers = [];
  const entities = new Map([['p1', player]]);
  for (let i = 0; i < 4; i += 1) {
    const hh = makeShip(`wh${i}`, { x: 250 + i * 15, z: 0, vx: -40, data: { trafficRole: 'hauler', cargo: { ore: 4 } } });
    haulers.push(hh);
    entities.set(hh.id, hh);
  }
  const state = fixtureState({ simTime: 5, entities });
  state.playerId = 'p1';
  const { host, spawns, removed } = makeHost(bus, state, wrongWayOps, (hh) => hh._initWrongWay());
  for (const hh of haulers) host._reactWrongWay(hh, { role: 'hauler' }, [], state, player);
  assert.equal(spawns.length, 1, 'a tug is sent for');
  const tug = spawns[0];
  assert.ok(Math.hypot(tug.pos.x - player.pos.x, tug.pos.z - player.pos.z) > 480, 'the tug comes from out of sight');
  assert.equal(tug.data.transitCritical, true, 'tug stays awake flying in');
  assert.equal(tugEvents.length, 0, 'the tug announces itself on arrival');
  tug.pos = { x: player.pos.x + WRONG_WAY_TUNING.tugAheadWu, z: player.pos.z };
  host._stepWrongWayTurnaround(state, player);
  assert.equal(tugEvents.length, 1, 'the tug waits nose-on');
  for (const hh of haulers) hh.vel = { x: 40, z: 0 };
  state.simTime = 10;
  host._stepWrongWayTurnaround(state, player);
  state.simTime = 17;
  host._stepWrongWayTurnaround(state, player);
  assert.equal(removed.includes(tug.id), false, 'tug not removed in view on the stand-down');
  tug.pos = { x: player.pos.x + 700, z: player.pos.z };
  host._stepWrongWayTurnaround(state, player);
  assert.ok(removed.includes(tug.id), 'tug gone once out of sight');
});
