// Chance-meeting plants (design/program/INFERENCE_PLANTS.md section D) —
// PL-108 109 110 131 132 133 156 157 158 159 184 206 207 208 220 221 249.
//
// Each module is tested on its own seams: a real createBus, a minimal flight state, fake
// helpers that record spawns/removes/voice, and event payloads matching the canonical
// emitters (physics:impact, tether:snapCatch, pickup:collected, dock:range, entity:killed,
// npcjobs:lotClaimed, sector:enter/exit). Determinism smoke: the same scenario twice
// yields identical event sequences. No DOM, no Three.js, no Math.random.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { hash32 } from '../src/core/rng.js';
import { spawnJettisonedCargoPod } from '../src/systems/lootShards.js';

import {
  SHADOW_PILOT_EVENT, SHADOW_PILOT_ECHO_EVENT, SHADOW_PILOT_TUNING,
  SHADOW_PILOT_PARK_LINE, SHADOW_PILOT_ECHO_GOOD, SHADOW_PILOT_ECHO_MANIAC,
  shadowPilotStyle, shadowPilotPlant,
} from '../src/systems/plants/shadowPilotPlant.js';
import {
  EMPTY_BERTH_EVENT, EMPTY_BERTH_TUNING, emptyBerthSlotPoint, emptyBerthPlant,
} from '../src/systems/plants/emptyBerthPlant.js';
import {
  MEASURING_HULL_EVENT, MEASURING_HULL_TUNING, pacePoint, isConfronting, measuringHullPlant,
} from '../src/systems/plants/measuringHullPlant.js';
import {
  WELDERS_SPARKS_EVENT, WELDERS_SPARKS_TUNING, WELDERS_SPARKS_ENGRAVED_LINE,
  WELDERS_SPARKS_MENDED_LINE, WELDERS_SPARKS_CALLSIGN, classifyStashPod, weldersSparksPlant,
} from '../src/systems/plants/weldersSparksPlant.js';
import {
  SAME_TIME_TOMORROW_EVENT, SAME_TIME_TOMORROW_TUNING, SAME_TIME_TOMORROW_LATE_LINE,
  appointmentWindow, isGivingWay, sameTimeTomorrowPlant,
} from '../src/systems/plants/sameTimeTomorrowPlant.js';
import {
  WAITING_LINE_EVENT, WAITING_LINE_TUNING, segmentCrossesLine, waitingLinePlant,
} from '../src/systems/plants/waitingLinePlant.js';
import {
  PLANTS_BAD_MAGNET_EVENT, badMagnetPlant,
} from '../src/systems/plants/badMagnetPlant.js';
import {
  GLASS_TUNING, glassPaysPlant,
} from '../src/systems/plants/glassPays.js';
import { createCoatRack, rackPointFor, COAT_RACK_TUNING, PL_282_DEPOSIT_EVENT } from '../src/systems/plants/coatRack.js';
import { plantStationById } from '../src/systems/plantEntityViews.js';

// ---- harness --------------------------------------------------------------------------------

let idSeq = 100;

function makeState(opts = {}) {
  const entities = new Map();
  const state = {
    mode: 'flight',
    simTime: 300, // dayT 300 on a 600 s day -> hour 12 (PL-208 appointments)
    tick: 6000,
    playerId: 'p1',
    entities,
    entityIndex: { stations: [] },
    world: { currentSectorId: 's1' },
    meta: { seed: 1 },
    entityList: [],
    ...opts,
  };
  state.entities = entities;
  return state;
}

function makePlayer(state, pos = { x: 0, z: 0 }, vel = { x: 0, z: 0 }) {
  const player = {
    id: state.playerId, alive: true, type: 'ship', isPlayer: true,
    pos: { ...pos }, vel: { ...vel }, rot: 0, radius: 6, mass: 12, data: {},
  };
  state.entities.set(player.id, player);
  return player;
}

function makeHarness(state) {
  const rec = { spawns: [], removes: [], voice: [], events: [] };
  const bus = createBus();
  const origEmit = bus.emit.bind(bus);
  bus.emit = (event, payload) => {
    rec.events.push({ event, payload });
    return origEmit(event, payload);
  };
  const helpers = {
    spawnEntity(spec) {
      const ent = { id: `ent_${idSeq++}`, alive: true, ...spec, pos: { ...(spec.pos || { x: 0, z: 0 }) }, vel: { ...(spec.vel || { x: 0, z: 0 }) } };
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

/** First seed whose pl<id> spawn roll passes (or fails) with the module's own chance. */
function seedWithRoll(plId, wantPass, chancePct) {
  for (let seed = 1; seed < 50000; seed++) {
    const pass = hash32(seed, 's1', plId, 'spawn') % 100 < chancePct;
    if (pass === wantPass) return seed;
  }
  throw new Error(`no seed found for ${plId} wantPass=${wantPass}`);
}

function enterSector(bus, sectorId = 's1') {
  bus.emit('sector:enter', { sectorId });
}

function sweep(mod, state, steps = 1, dt = 1) {
  for (let i = 0; i < steps; i++) {
    state.simTime += dt;
    state.tick += Math.round(dt * 60);
    mod.update(dt);
  }
}

function spawnedBy(rec, plId, role = null) {
  return rec.spawns.filter((e) => e.data && e.data.plants && e.data.plants[plId]
    && (role == null || e.data.plants[plId].role === role));
}

function eventsOf(rec, name, kind = null) {
  return rec.events.filter((e) => e.event === name && (kind == null || (e.payload && e.payload.kind === kind)));
}

function commsOf(rec, text) {
  return rec.events.filter((e) => e.event === 'comms:popup' && e.payload && e.payload.text === text);
}

function voiceOf(rec, text) {
  return rec.voice.filter((v) => v.text === text);
}

function fixtureStation(state, id, pos, extraData = {}) {
  const st = { id, type: 'station', alive: true, pos: { ...pos }, radius: 72, data: { stationId: id, ...extraData } };
  state.entityIndex.stations.push(st);
  state.entities.set(id, st);
  return st;
}

function makePod(state, pos, ownerId, data = {}, helpers = null) {
  const pod = spawnJettisonedCargoPod(state, {
    commodityId: 'cmdty_ore_iron', amount: 1, radius: 5,
    pos: { ...pos }, vel: { x: 0, z: 0 }, ownerId, ownerName: 'FIXTURE',
  }, helpers);
  pod.data = { ...(pod.data || {}), ...data };
  return pod;
}

// Every module: the shared family contract.
test('family contract: frozen tuning with memoryCap, standalone system shape', () => {
  const families = [
    [shadowPilotPlant, SHADOW_PILOT_TUNING],
    [emptyBerthPlant, EMPTY_BERTH_TUNING],
    [measuringHullPlant, MEASURING_HULL_TUNING],
    [weldersSparksPlant, WELDERS_SPARKS_TUNING], [sameTimeTomorrowPlant, SAME_TIME_TOMORROW_TUNING],
    [waitingLinePlant, WAITING_LINE_TUNING],
  ];
  for (const [mod, tuning] of families) {
    assert.equal(typeof mod.init, 'function', `${mod.name}: init`);
    assert.equal(typeof mod.update, 'function', `${mod.name}: update`);
    assert.equal(typeof mod.destroy, 'function', `${mod.name}: destroy`);
    assert.match(mod.name, /^plants\d+$/, `${mod.name}: registry name`);
    assert.equal(Object.isFrozen(tuning), true, `${mod.name}: tuning frozen`);
    assert.ok(Number.isInteger(tuning.memoryCap) && tuning.memoryCap > 0, `${mod.name}: memoryCap`);
  }
});

test('family contract: destroy despawns owned bodies and detaches listeners', () => {
  for (const [mod, tuning] of [[shadowPilotPlant, SHADOW_PILOT_TUNING], [emptyBerthPlant, EMPTY_BERTH_TUNING], [waitingLinePlant, WAITING_LINE_TUNING]]) {
    const state = makeState({ meta: { seed: seedWithRoll(tuning.plId, true, tuning.spawnChancePct) } });
    makePlayer(state);
    const { rec, bus, helpers } = makeHarness(state);
    mod.init({ state, bus, helpers });
    enterSector(bus);
    const spawned = rec.spawns.length;
    assert.ok(spawned > 0, `${mod.name}: encounter spawned for destroy test`);
    mod.destroy();
    assert.equal(rec.removes.length >= spawned, true, `${mod.name}: destroy despawns`);
    const after = rec.spawns.length;
    enterSector(bus); // listeners are gone: no re-spawn
    assert.equal(rec.spawns.length, after, `${mod.name}: no spawns after destroy`);
  }
});

test('family contract: nothing spawns or acts while docked', () => {
  const state = makeState({ mode: 'docked', meta: { seed: seedWithRoll('pl221', true, WAITING_LINE_TUNING.spawnChancePct) } });
  makePlayer(state);
  const { rec, bus, helpers } = makeHarness(state);
  waitingLinePlant.init({ state, bus, helpers });
  enterSector(bus);
  assert.equal(rec.spawns.length, 0, 'docked sector:enter spawns nothing');
  sweep(waitingLinePlant, state, 3);
  assert.equal(rec.spawns.length, 0, 'docked update spawns nothing');
  assert.equal(eventsOf(rec, WAITING_LINE_EVENT).length, 0);
});

// ---- PL-133 The shadow pilot ----------------------------------------------------------------

function pl133Setup(seedOverride = null) {
  const state = makeState({ meta: { seed: seedOverride ?? seedWithRoll('pl133', true, SHADOW_PILOT_TUNING.spawnChancePct) } });
  const player = makePlayer(state, { x: 0, z: 0 }, { x: 120, z: 0 });
  const h = makeHarness(state);
  shadowPilotPlant.init({ state, bus: h.bus, helpers: h.helpers });
  enterSector(h.bus);
  const rookie = spawnedBy(h.rec, 'pl133', 'rookie')[0];
  return { state, player, ...h, rookie };
}

test('PL-133: the rookie copies the wake on a leased intent and parks badly at your dock', () => {
  const { state, rec, bus, rookie } = pl133Setup();
  sweep(shadowPilotPlant, state);
  assert.ok(rookie.data.intent, 'wake copying flies through the lease');
  assert.equal(typeof rookie.data.intent.aimAngle, 'number');
  bus.emit('dock:range', { stationId: 'st1', inRange: true });
  assert.equal(commsOf(rec, SHADOW_PILOT_PARK_LINE).length, 1, 'parks behind you, badly');
  assert.equal(eventsOf(rec, SHADOW_PILOT_EVENT, 'parked_badly').length, 1);
  assert.equal(eventsOf(rec, SHADOW_PILOT_EVENT, 'window_closed').length, 1, 'window closes at the dock');
});

test('PL-133: fly like a maniac and meet that instead, three towns later', () => {
  const { state, rec, bus } = pl133Setup();
  bus.emit('physics:impact', { aId: 'p1', bId: 'rock1', impulse: 30, tick: state.tick });
  bus.emit('physics:impact', { aId: 'rock2', bId: 'p1', impulse: 30, tick: state.tick });
  bus.emit('dock:range', { stationId: 'st1', inRange: true }); // closes the window: maniac
  const closed = eventsOf(rec, SHADOW_PILOT_EVENT, 'window_closed');
  assert.equal(closed[0].payload.style, 'maniac');
  bus.emit('dock:range', { stationId: 'st2', inRange: true });
  bus.emit('dock:range', { stationId: 'st3', inRange: true });
  assert.equal(eventsOf(rec, SHADOW_PILOT_ECHO_EVENT).length, 0, 'echo waits for the third town');
  bus.emit('dock:range', { stationId: 'st4', inRange: true });
  const echo = eventsOf(rec, SHADOW_PILOT_ECHO_EVENT);
  assert.equal(echo.length, 1, 'third town: the echo meeting');
  assert.equal(echo[0].payload.style, 'maniac');
  assert.equal(commsOf(rec, SHADOW_PILOT_ECHO_MANIAC).length, 1, 'maniac echo line');
});

test('PL-133: fly well and the echo flies well too; window timeout also closes', () => {
  const { state, rec, bus } = pl133Setup();
  bus.emit('dock:range', { stationId: 'st1', inRange: true }); // clean window
  assert.equal(eventsOf(rec, SHADOW_PILOT_EVENT, 'window_closed')[0].payload.style, 'well');
  bus.emit('dock:range', { stationId: 'st2', inRange: true });
  bus.emit('dock:range', { stationId: 'st3', inRange: true });
  bus.emit('dock:range', { stationId: 'st4', inRange: true });
  assert.equal(commsOf(rec, SHADOW_PILOT_ECHO_GOOD).length, 1, 'well echo line');

  const s2 = pl133Setup();
  sweep(s2.shadowPilotPlant ?? s2.plant ?? shadowPilotPlant, s2.state, 1, SHADOW_PILOT_TUNING.shadowWindowS + 2);
  const closed = eventsOf(s2.rec, SHADOW_PILOT_EVENT, 'window_closed');
  assert.equal(closed.length, 1);
  assert.equal(closed[0].payload.reason, 'window_elapsed');
});

test('PL-133: style verdict is pure; no roll no rookie', () => {
  assert.equal(shadowPilotStyle(0), 'well');
  assert.equal(shadowPilotStyle(SHADOW_PILOT_TUNING.styleImpactsForManiac), 'maniac');
  const { rec } = pl133Setup(seedWithRoll('pl133', false, SHADOW_PILOT_TUNING.spawnChancePct));
  assert.equal(rec.spawns.length, 0);
});

// ---- PL-157 The empty berth -----------------------------------------------------------------

function pl157Setup(seedOverride = null) {
  const state = makeState({ meta: { seed: seedOverride ?? seedWithRoll('pl157', true, EMPTY_BERTH_TUNING.spawnChancePct) } });
  const player = makePlayer(state);
  const h = makeHarness(state);
  emptyBerthPlant.init({ state, bus: h.bus, helpers: h.helpers });
  enterSector(h.bus);
  const convoy = spawnedBy(h.rec, 'pl157', 'convoy');
  const farBeacon = h.rec.spawns.find((e) => e.data.storyPropKind === 'convoy_route_beacon' && e.pos.z < 0);
  if (convoy.length) {
    const slot = emptyBerthSlotPoint(convoy[0].pos, 0, -1, 0);
    player.pos = { x: slot.x, z: slot.z }; // in the gap where the fourth should fly
  }
  return { state, player, ...h, convoy, farBeacon };
}

// Holding the slot across beacons: the convoy's line flight is asserted as the leased
// intent receipt; beacons pass via ONE physics stand-in placement of the lead.
function pl157HoldSlot(ctx) {
  const { state, player, convoy, farBeacon } = ctx;
  const lead = convoy[0];
  sweep(emptyBerthPlant, state); // holding the starting slot
  const aim = lead.data.intent?.aimAngle;
  const expectedAim = Math.atan2(farBeacon.pos.z - lead.pos.z, farBeacon.pos.x - lead.pos.x);
  assert.ok(Number.isFinite(aim) && Math.abs(aim - expectedAim) < 1e-6, 'the line flight is a leased intent at the far beacon');
  // Physics stand-in (one placement): the convoy has ridden two beacon spacings down the line.
  lead.pos.z -= EMPTY_BERTH_TUNING.beaconSpacingWu * EMPTY_BERTH_TUNING.holdBeaconsMin;
  const slot = emptyBerthSlotPoint(lead.pos, 0, -1, 0);
  player.pos = { x: slot.x, z: slot.z };
  sweep(emptyBerthPlant, state);
  return eventsOf(ctx.rec, EMPTY_BERTH_EVENT, 'lamps_synced').length;
}

test('PL-157: filling the gap syncs the lamps and the far dock tips the fourth share', () => {
  const { state, player, rec, convoy, farBeacon } = pl157Setup();
  assert.equal(convoy.length, EMPTY_BERTH_TUNING.convoyShips, 'three ships, one gap');
  const synced = pl157HoldSlot({ state, player, rec, convoy, farBeacon });
  assert.equal(synced, 1, 'lamps sync after holding through the beacons');
  for (const ship of convoy) assert.equal(ship.data.lampsFlashing, true, 'all convoy lamps flash');

  const lead = convoy[0];
  lead.pos.z = farBeacon.pos.z + 50; // still holding, ride to the far dock
  player.pos = { x: lead.pos.x, z: lead.pos.z + EMPTY_BERTH_TUNING.shipSpacingWu + 30 };
  sweep(emptyBerthPlant, state);
  const share = eventsOf(rec, EMPTY_BERTH_EVENT, 'share_taken');
  assert.equal(share.length, 1, 'fourth share taken');
  assert.ok(share[0].payload.podId, 'share is a real pod');
  assert.equal(rec.removes.includes(convoy[0].id), false, 'convoy departs politely, not removed in view');
  for (const ship of convoy) ship.pos = { x: player.pos.x + 700, z: player.pos.z };
  sweep(emptyBerthPlant, state);
  assert.ok(rec.removes.includes(convoy[0].id), 'convoy gone once out of sight');
});

test('PL-157: fly sloppy and be boxed out halfway with no share', () => {
  const { state, player, rec, convoy, farBeacon } = pl157Setup();
  pl157HoldSlot({ state, player, rec, convoy, farBeacon });
  // Sloppy after the sync: three deviations past the sloppy ring close the berth.
  const lead = convoy[0];
  for (let i = 0; i < EMPTY_BERTH_TUNING.sloppyStrikesMax; i++) {
    const slot = emptyBerthSlotPoint(lead.pos, 0, -1, 0);
    player.pos = { x: slot.x, z: slot.z + EMPTY_BERTH_TUNING.sloppyRangeWu + 50 };
    sweep(emptyBerthPlant, state);
    if (i < EMPTY_BERTH_TUNING.sloppyStrikesMax - 1) {
      lead.pos.z -= EMPTY_BERTH_TUNING.beaconSpacingWu;
      const back = emptyBerthSlotPoint(lead.pos, 0, -1, 0);
      player.pos = { x: back.x, z: back.z };
      sweep(emptyBerthPlant, state);
    }
  }
  assert.equal(eventsOf(rec, EMPTY_BERTH_EVENT, 'boxed_out').length, 1, 'boxed out');
  assert.equal(eventsOf(rec, EMPTY_BERTH_EVENT, 'share_taken').length, 0, 'no share');
  assert.equal(rec.removes.includes(convoy[0].id), false, 'the berth closed, convoy not removed in view');
  for (const ship of convoy) ship.pos = { x: player.pos.x + 700, z: player.pos.z };
  sweep(emptyBerthPlant, state);
  assert.ok(rec.removes.includes(convoy[0].id), 'convoy gone once out of sight');
});

test('PL-157: the convoy flies a line clear of rock, and stays away when there is none', () => {
  const setup = (rocks) => {
    const state = makeState({ meta: { seed: seedWithRoll('pl157', true, EMPTY_BERTH_TUNING.spawnChancePct) } });
    makePlayer(state);
    const h = makeHarness(state);
    for (const [id, x, z, radius] of rocks) {
      const rock = { id, type: 'asteroid', alive: true, pos: { x, z }, vel: { x: 0, z: 0 }, radius, data: {} };
      state.entities.set(id, rock); state.entityList.push(rock);
    }
    emptyBerthPlant.init({ state, bus: h.bus, helpers: h.helpers });
    enterSector(h.bus);
    return spawnedBy(h.rec, 'pl157');
  };
  // The Ceres seam rock, where three Mules used to hit it.
  const ceres = setup([['seam', 410, -450, 22]]);
  const ships = ceres.filter((e) => e.data.plants.pl157.role === 'convoy');
  assert.equal(ships.length, EMPTY_BERTH_TUNING.convoyShips);
  const beacons = ceres.filter((e) => e.data.storyPropKind === 'convoy_route_beacon');
  const ends = beacons.map((e) => e.pos.z);
  for (const body of [...ships, ...beacons]) {
    const onLine = Math.abs(body.pos.x - 410) < 60 && Math.min(...ends) < -450 && Math.max(...ends) > -450;
    assert.equal(onLine, false, 'the line misses the rock');
  }
  assert.equal(setup([['a', 400, 0, 90], ['b', -400, 0, 90]]).length, 0, 'closed in on both sides, it does not come');
});

test('PL-157: slot geometry is pure; no roll no convoy', () => {
  const slot = emptyBerthSlotPoint({ x: 0, z: 0 }, 0, -1, 0);
  assert.equal(slot.x, 0);
  assert.equal(slot.z, EMPTY_BERTH_TUNING.convoyShips * EMPTY_BERTH_TUNING.shipSpacingWu);
  const { rec } = pl157Setup(seedWithRoll('pl157', false, EMPTY_BERTH_TUNING.spawnChancePct));
  assert.equal(rec.spawns.length, 0);
});

// ---- PL-206 The measuring hull --------------------------------------------------------------

function pl206Setup(seedOverride = null) {
  const state = makeState({ meta: { seed: seedOverride ?? seedWithRoll('pl206', true, MEASURING_HULL_TUNING.spawnChancePct) } });
  const player = makePlayer(state, { x: 0, z: 0 }, { x: 100, z: 0 });
  const h = makeHarness(state);
  measuringHullPlant.init({ state, bus: h.bus, helpers: h.helpers });
  enterSector(h.bus);
  const hull = spawnedBy(h.rec, 'pl206', 'unmarked')[0];
  return { state, player, ...h, hull };
}

test('PL-206: the hull paces your wake without closing; never changes identity', () => {
  const { state, rec, hull } = pl206Setup();
  assert.equal(hull.data.callsign, undefined, 'no markings, no callsign');
  assert.equal(hull.data.scanLabel, 'UNMARKED HULL');
  sweep(measuringHullPlant, state);
  assert.ok(hull.data.intent, 'pacing flies through the lease');
});

test('PL-206: break off and lose them', () => {
  const { state, player, rec, hull } = pl206Setup();
  player.vel = { x: 200, z: 0 }; // hull glides at ~0 in the harness: well above pace + margin
  sweep(measuringHullPlant, state, MEASURING_HULL_TUNING.breakHoldS - 1);
  assert.equal(eventsOf(rec, MEASURING_HULL_EVENT, 'lost_them').length, 0, 'sustained break not yet');
  sweep(measuringHullPlant, state, 2);
  const lost = eventsOf(rec, MEASURING_HULL_EVENT, 'lost_them');
  assert.equal(lost.length, 1);
  assert.equal(lost[0].payload.reason, 'broke_off');
  assert.equal(rec.removes.includes(hull.id), false, 'lost them, but not removed in view');
  hull.pos = { x: player.pos.x + 700, z: player.pos.z };
  sweep(measuringHullPlant, state);
  assert.ok(rec.removes.includes(hull.id), 'gone once out of sight');
});

test('PL-206: turn and confront and they bolt', () => {
  const { state, player, rec, hull } = pl206Setup();
  player.pos = { x: hull.pos.x + 60, z: hull.pos.z };
  player.vel = { x: -100, z: 0 }; // heading straight at the hull
  sweep(measuringHullPlant, state);
  assert.equal(eventsOf(rec, MEASURING_HULL_EVENT, 'bolted').length, 1, 'they bolt');
  assert.ok(hull.data.intent.boost === true, 'bolting on a boosted lease');
  sweep(measuringHullPlant, state, 1, MEASURING_HULL_TUNING.boltIntentS + 1);
  assert.equal(rec.removes.includes(hull.id), false, 'bolted away, not removed in view');
  hull.pos = { x: player.pos.x + 700, z: player.pos.z };
  sweep(measuringHullPlant, state);
  assert.ok(rec.removes.includes(hull.id), 'gone once out of sight after the bolt');
});

test('PL-206: let them follow and the sector ends with a wondering receipt', () => {
  const { state, rec, bus, hull } = pl206Setup();
  sweep(measuringHullPlant, state, 3);
  bus.emit('sector:exit', {});
  assert.equal(eventsOf(rec, MEASURING_HULL_EVENT, 'measured').length, 1, 'measured');
  assert.equal(commsOf(rec, 'What were they measuring?').length, 1);
  assert.ok(rec.removes.includes(hull.id), 'the meeting ends at the sector line');
});

test('PL-206: pace and confront geometry are pure; no roll no pacer', () => {
  const p = pacePoint({ x: 0, z: 0 }, { x: 100, z: 0 }, 180);
  assert.deepEqual(p, { x: -180, z: 0 });
  const hull = { pos: { x: -50, z: 0 } };
  const player = { pos: { x: 0, z: 0 }, vel: { x: -100, z: 0 } };
  assert.equal(isConfronting(player, hull, 90), true, 'close and heading at them');
  player.vel = { x: 100, z: 0 };
  assert.equal(isConfronting(player, hull, 90), false, 'facing away is not confronting');
  const { rec } = pl206Setup(seedWithRoll('pl206', false, MEASURING_HULL_TUNING.spawnChancePct));
  assert.equal(rec.spawns.length, 0);
});

// ---- PL-207 The welder sparks ---------------------------------------------------------------

function pl207Setup(seedOverride = null) {
  const state = makeState({ meta: { seed: seedOverride ?? seedWithRoll('pl207', true, WELDERS_SPARKS_TUNING.spawnChancePct) } });
  const player = makePlayer(state, { x: 420, z: 120 });
  const h = makeHarness(state);
  weldersSparksPlant.init({ state, bus: h.bus, helpers: h.helpers });
  enterSector(h.bus);
  const slate = spawnedBy(h.rec, 'pl207', 'slate')[0];
  return { state, player, ...h, slate };
}

test('PL-207: the sparks tick on the work spot while Slate fixes', () => {
  const { state, rec, slate } = pl207Setup();
  assert.equal(slate.data.callsign, WELDERS_SPARKS_CALLSIGN);
  sweep(weldersSparksPlant, state, 1);
  const sparks = rec.events.filter((e) => e.event === 'audio:cue' && e.payload.id === 'sfx_vent_chime');
  assert.equal(sparks.length, 0, 'not yet due');
  state.simTime += WELDERS_SPARKS_TUNING.sparkIntervalS;
  sweep(weldersSparksPlant, state, 1, 1);
  assert.equal(rec.events.filter((e) => e.event === 'audio:cue' && e.payload.id === 'sfx_vent_chime').length >= 1, true, 'sparks tick');
  const prop = rec.spawns.find((e) => e.data.storyPropKind === 'welder_work');
  assert.equal(prop.data.lampsFlashing, true, 'the work spot flashes with the sparks');
});

test('PL-207: leave anything broken by the sparks and it comes back mended', () => {
  const { state, rec, bus, helpers, slate } = pl207Setup();
  // A pod the player actually left: the ordinary jettison path's player-origin stamp,
  // resting broken in the ring. Detection is the module's own — no test-only API.
  const pod = makePod(state, { x: slate.pos.x + 30, z: slate.pos.z }, 'p1',
    { playerJettisonOrigin: { version: 1, ownerId: 'p1' }, hull: 20, hullMax: 100 }, helpers);
  sweep(weldersSparksPlant, state);
  assert.equal(eventsOf(rec, WELDERS_SPARKS_EVENT, 'stashed').length, 1, 'registered by the sparks');
  sweep(weldersSparksPlant, state, 1, WELDERS_SPARKS_TUNING.repairNightS + 1);
  const mended = eventsOf(rec, WELDERS_SPARKS_EVENT, 'mended');
  assert.equal(mended.length, 1, 'mended overnight');
  assert.equal(pod.hull, 100, 'hull restored');
  assert.equal(commsOf(rec, WELDERS_SPARKS_MENDED_LINE).length, 1);
});

test('PL-207: leave something stolen and it comes back engraved with its owner tag', () => {
  const { state, rec, bus, helpers, slate } = pl207Setup();
  // A pod that arrived under tow and was left here: an owner stamp naming somebody else.
  const pod = makePod(state, { x: slate.pos.x + 25, z: slate.pos.z + 10 }, 'npc9', { ownerName: 'ORE RUNNER' }, helpers);
  sweep(weldersSparksPlant, state);
  const stashed = eventsOf(rec, WELDERS_SPARKS_EVENT, 'stashed');
  assert.equal(stashed.length, 1);
  assert.equal(stashed[0].payload.stolen, true, 'read as stolen');
  sweep(weldersSparksPlant, state, 1, WELDERS_SPARKS_TUNING.repairNightS + 1);
  const engraved = eventsOf(rec, WELDERS_SPARKS_EVENT, 'mended_engraved');
  assert.equal(engraved.length, 1, 'mended and engraved');
  assert.equal(pod.data.engravedTag, 'ORE RUNNER', 'the owner tag');
  assert.equal(commsOf(rec, WELDERS_SPARKS_ENGRAVED_LINE).length, 1);
});

test('PL-207: the stash ledger is bounded; pure stash helper', () => {
  const { state, rec, helpers, slate } = pl207Setup();
  for (let i = 0; i < 8; i++) {
    makePod(state, { x: slate.pos.x + 20 + i, z: slate.pos.z }, 'p1',
      { playerJettisonOrigin: { version: 1, ownerId: 'p1' } }, helpers);
  }
  sweep(weldersSparksPlant, state);
  assert.equal(eventsOf(rec, WELDERS_SPARKS_EVENT, 'stashed').length, WELDERS_SPARKS_TUNING.maxStashRows, 'ledger capped');
  assert.equal(classifyStashPod({ alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: { playerJettisonOrigin: { version: 1 } } },
    { x: 0, z: 0 }, 90), 'mine', 'a resting player-left pod reads as mine');
  assert.equal(classifyStashPod({ alive: true, pos: { x: 500, z: 0 }, vel: { x: 0, z: 0 }, data: { playerJettisonOrigin: { version: 1 } } },
    { x: 0, z: 0 }, 90), null, 'out of the ring reads as nothing');
  assert.equal(classifyStashPod(null, { x: 0, z: 0 }, 90), null);
});

// ---- PL-208 Same time tomorrow --------------------------------------------------------------

function pl208Setup(seedOverride = null) {
  const state = makeState({ simTime: 300, meta: { seed: seedOverride ?? seedWithRoll('pl208', true, SAME_TIME_TOMORROW_TUNING.spawnChancePct) } });
  const player = makePlayer(state);
  const h = makeHarness(state);
  sameTimeTomorrowPlant.init({ state, bus: h.bus, helpers: h.helpers });
  enterSector(h.bus);
  const beacon = h.rec.spawns.find((e) => e.data.storyPropKind === 'same_time_beacon');
  const stranger = spawnedBy(h.rec, 'pl208', 'stranger')[0];
  if (beacon) player.pos = { ...beacon.pos }; // stopped right at the beacon
  return { state, player, ...h, beacon, stranger };
}

test('PL-208: give way once and an appointment nobody named exists', () => {
  const { state, player, rec, beacon, stranger } = pl208Setup();
  player.vel = { x: 0, z: 0 };
  assert.ok(beacon && stranger, 'the crossing stranger is at the beacon');
  sweep(sameTimeTomorrowPlant, state);
  const made = eventsOf(rec, SAME_TIME_TOMORROW_EVENT, 'appointment_made');
  assert.equal(made.length, 1, 'the appointment exists');
  assert.equal(made[0].payload.hour, 12, 'at the hour of the yield');
});

test('PL-208: keep it and they hold the beacon at that hour; miss and no grudge', () => {
  const { state, player, rec, beacon } = pl208Setup();
  sweep(sameTimeTomorrowPlant, state); // appointment made at hour 12, day 0

  // Next day, same hour, arrive inside the window: kept.
  state.simTime = 300 + SAME_TIME_TOMORROW_TUNING.dayS;
  player.pos = { ...beacon.pos };
  sweep(sameTimeTomorrowPlant, state);
  assert.equal(eventsOf(rec, SAME_TIME_TOMORROW_EVENT, 'kept').length, 1, 'kept');
  const held = spawnedBy(rec, 'pl208', 'stranger');
  assert.ok(held.length >= 1, 'they are there');

  // Miss a whole day: day 2's late window passes without you.
  state.simTime = 300 + SAME_TIME_TOMORROW_TUNING.dayS * 2 + SAME_TIME_TOMORROW_TUNING.appointmentGraceS + 5;
  player.pos = { x: 9000, z: 9000 };
  sweep(sameTimeTomorrowPlant, state);
  assert.equal(eventsOf(rec, SAME_TIME_TOMORROW_EVENT, 'missed').length, 1, 'the miss is stamped');

  // The next day they wave you through late, no grudge.
  state.simTime = 300 + SAME_TIME_TOMORROW_TUNING.dayS * 3;
  player.pos = { ...beacon.pos };
  sweep(sameTimeTomorrowPlant, state);
  assert.equal(eventsOf(rec, SAME_TIME_TOMORROW_EVENT, 'kept_late').length, 1, 'waved through late');
  assert.equal(commsOf(rec, SAME_TIME_TOMORROW_LATE_LINE).length, 1, 'no grudge');
});

test('PL-208: window and yield math are pure; no roll no crossing', () => {
  const row = { hour: 12 };
  const win = appointmentWindow(300, row, SAME_TIME_TOMORROW_TUNING);
  assert.equal(win.inWindow, true);
  assert.equal(appointmentWindow(300 + SAME_TIME_TOMORROW_TUNING.appointmentGraceS + 50, row, SAME_TIME_TOMORROW_TUNING).late, true);
  assert.equal(appointmentWindow(300, null).inWindow, false);
  assert.equal(isGivingWay(10, 100, 150), true);
  assert.equal(isGivingWay(50, 100, 150), false, 'too fast is not giving way');
  assert.equal(isGivingWay(10, SAME_TIME_TOMORROW_TUNING.yieldRangeWu + 1, 150), false);
  const { rec } = pl208Setup(seedWithRoll('pl208', false, SAME_TIME_TOMORROW_TUNING.spawnChancePct));
  assert.equal(rec.spawns.length, 0);
});

// ---- PL-221 The waiting line ----------------------------------------------------------------

function pl221Setup(seedOverride = null) {
  const state = makeState({ meta: { seed: seedOverride ?? seedWithRoll('pl221', true, WAITING_LINE_TUNING.spawnChancePct) } });
  const player = makePlayer(state);
  const h = makeHarness(state);
  waitingLinePlant.init({ state, bus: h.bus, helpers: h.helpers });
  enterSector(h.bus);
  const buoys = h.rec.spawns.filter((e) => e.data.storyPropKind === 'waiting_line_buoy');
  const lineX = buoys.length ? buoys[0].pos.x : 0;
  player.pos = { x: lineX - 20, z: 0 };
  player.vel = { x: 200, z: 0 }; // crossing speed
  return { state, player, ...h, buoys, lineX };
}

test('PL-221: cross the waiting line at speed and it snags; slow and it lets go', () => {
  const { state, player, rec, lineX } = pl221Setup();
  assert.equal(pl221Buoys(rec).length, 2, 'the line ends are real props');
  sweep(waitingLinePlant, state); // records the first position, no snag yet
  assert.equal(eventsOf(rec, WAITING_LINE_EVENT, 'snagged').length, 0);
  player.pos = { x: lineX + 20, z: 0 }; // crossed the line between ticks at speed
  sweep(waitingLinePlant, state);
  assert.equal(eventsOf(rec, WAITING_LINE_EVENT, 'snagged').length, 1, 'snagged');
  sweep(waitingLinePlant, state, 3); // full boost: it holds on (inside hold-on max)
  assert.equal(eventsOf(rec, WAITING_LINE_EVENT, 'let_go').length, 0, 'holds on while boosting');
  player.vel = { x: 10, z: 0 }; // slow down
  sweep(waitingLinePlant, state);
  assert.equal(eventsOf(rec, WAITING_LINE_EVENT, 'let_go').length, 1, 'lets go the moment you slow');
  assert.equal(eventsOf(rec, WAITING_LINE_EVENT, 'let_go')[0].payload.reason, 'slowed');
  sweep(waitingLinePlant, state, 5);
  assert.equal(eventsOf(rec, WAITING_LINE_EVENT, 'snagged').length, 1, 'once, per sector');
});

test('PL-221: run full boost long enough and it lets go on its own', () => {
  const { state, player, rec, lineX } = pl221Setup();
  sweep(waitingLinePlant, state);
  player.pos = { x: lineX + 20, z: 0 };
  sweep(waitingLinePlant, state);
  sweep(waitingLinePlant, state, 1, WAITING_LINE_TUNING.holdOnMaxS + 1);
  const letGo = eventsOf(rec, WAITING_LINE_EVENT, 'let_go');
  assert.equal(letGo.length, 1);
  assert.equal(letGo[0].payload.reason, 'held_on_max', 'it held on a while');
});

test('PL-221: segment crossing is pure; no roll no line', () => {
  assert.equal(segmentCrossesLine(180, 0, 220, 0, 200, -210, 200, 210), true);
  assert.equal(segmentCrossesLine(180, 300, 220, 300, 200, -210, 200, 210), false, 'passes beyond the ends');
  assert.equal(segmentCrossesLine(100, 0, 140, 0, 200, -210, 200, 210), false, 'never reached it');
  const { rec } = pl221Setup(seedWithRoll('pl221', false, WAITING_LINE_TUNING.spawnChancePct));
  assert.equal(rec.spawns.length, 0);
});

function pl221Buoys(rec) {
  return rec.spawns.filter((e) => e.data.storyPropKind === 'waiting_line_buoy');
}

// ---- indexed actor lookups ------------------------------------------------------------------

test('indexed actor lookups keep the same eligible body after an unrelated death', t => {
  const sim = createSimulation({ seed: 9, systems: [badMagnetPlant] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  state.run = { kind: 'survival', ruleset: 'swarm', seed: 9, arenaId: 'helios_core', phase: 'active', wave: 2 };
  state.playerId = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 6 }).id;
  const unrelated = sim.spawn({ type: 'ship', pos: { x: 20, z: 0 }, radius: 6 });
  const first = sim.spawn({ type: 'debris', pos: { x: 300, z: 0 }, radius: 3, data: { volatileBarrel: true } });
  const second = sim.spawn({ type: 'debris', pos: { x: -300, z: 0 }, radius: 3, data: { volatileBarrel: true } });
  const pulled = [];
  bus.on(PLANTS_BAD_MAGNET_EVENT, p => { if (p.kind === 'barrel_pulled') pulled.push(p.barrelId); });
  const drop = id => bus.emit('swarm:dropCollected', { id, dropId: 'magnet', name: 'Magnet', wave: 2 });
  drop(90);
  assert.deepEqual(pulled, [second.id], 'the last equally close barrel wins in Map order');
  assert.ok(sim.helpers.removeEntity(unrelated.id, { immediate: true }));
  assert.ok(state.entityList.indexOf(second) < state.entityList.indexOf(first), 'the removal reversed list order');
  drop(91);
  assert.deepEqual(pulled, [second.id, second.id], 'a swap-pop cannot change the winner');
  assert.equal(second.data.lampsFlashing, true);
});

test('station consumers keep array-only fixtures and live keyed reads working', t => {
  const station = {
    id: 'station_haumea_rift', type: 'station', alive: true, pos: { x: 0, z: 0 },
    radius: 60, data: { stationId: 'station_haumea_rift' },
  };
  const player = {
    id: 'p1', alive: true, type: 'ship', pos: { x: 10, z: 0 }, vel: { x: 0, z: 0 }, data: {},
  };
  const state = makeState({
    simTime: 1000,
    world: { currentSectorId: GLASS_TUNING.sectorId },
    meta: { seed: 7 },
  });
  state.entities.set('p1', player);
  state.entityList = [player];
  state.entityIndex = { stations: [station] };
  assert.equal(plantStationById(state, GLASS_TUNING.stationId), station,
    'an unmarked array-only station bucket still answers keyed reads');
  const { rec, bus, helpers } = makeHarness(state);
  glassPaysPlant.init({ state, bus, helpers });
  bus.emit('pickup:collected', { commodityId: 'cmdty_ice_shard' });
  assert.equal(eventsOf(rec, 'economy:grantCredits').length, 1, 'the live station anchor pays the shard');
  glassPaysPlant.destroy();

  const emptyStations = makeState({
    simTime: 1000,
    world: { currentSectorId: GLASS_TUNING.sectorId },
    meta: { seed: 7 },
  });
  emptyStations.stations = [];
  emptyStations.entities.set('p1', player);
  emptyStations.entities.set(station.id, station);
  emptyStations.entityList = [player, station];
  assert.equal(plantStationById(emptyStations, GLASS_TUNING.stationId), station,
    'an empty legacy stations array falls back to the live list');

  const sim = createSimulation({ seed: 7, systems: [glassPaysPlant] });
  t.after(() => sim.dispose());
  const fresh = sim.state;
  fresh.mode = 'flight';
  fresh.simTime = 1000;
  fresh.world.currentSectorId = GLASS_TUNING.sectorId;
  fresh.playerId = sim.spawn({ type: 'ship', pos: { x: 10, z: 0 }, radius: 6 }).id;
  const poi = sim.spawn({ type: 'fx', pos: { x: 0, z: 0 }, radius: 1, data: { poiId: GLASS_TUNING.poiId } });
  fresh.world.activeSector = { pois: [{ id: poi.id, poiId: GLASS_TUNING.poiId }] };
  const port = sim.spawn({ type: 'station', pos: { x: 5000, z: 0 }, radius: 60, data: station.data });
  assert.ok(plantStationById(fresh, GLASS_TUNING.stationId) === port);
  const payments = [];
  sim.bus.on('economy:grantCredits', p => payments.push(p));
  sim.bus.emit('pickup:collected', { commodityId: 'cmdty_ice_shard' });
  assert.equal(payments.length, 1, 'only the indexed fissure is within reach');
  assert.ok(sim.helpers.removeEntity(poi.id, { immediate: true }));
  fresh.simTime += GLASS_TUNING.cooldownS + 1;
  sim.bus.emit('pickup:collected', { commodityId: 'cmdty_ice_shard' });
  assert.equal(payments.length, 1, 'the retired marker no longer pays');
});

test('PL-282 the rack claims the first eligible spare in range after an unrelated removal', t => {
  const rack = createCoatRack();
  const sim = createSimulation({ seed: 14, systems: [rack] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = COAT_RACK_TUNING.sectorId;
  state.playerId = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 6 }).id;
  const station = sim.spawn({ type: 'station', pos: { x: 0, z: 0 }, radius: 60,
    data: { stationId: COAT_RACK_TUNING.stationId } });
  const point = rackPointFor(station);
  const unrelated = sim.spawn({ type: 'debris', pos: { x: 500, z: 500 }, radius: 1 });
  const spare = type => sim.spawn({ type, pos: { ...point }, radius: 1, data: { masslineTetherable: true } });
  const first = spare('payload');
  spare('wreck');
  assert.ok(sim.helpers.removeEntity(unrelated.id, { immediate: true }));
  const deposits = [];
  bus.on(PL_282_DEPOSIT_EVENT, p => deposits.push(p.depositedId));
  sim.step();
  state.simTime += COAT_RACK_TUNING.leaveS + 1;
  sim.step();
  assert.deepEqual(deposits, [first.id]);
});

// ---- determinism ----------------------------------------------------------------------------

test('determinism: identical scenarios produce identical event sequences', () => {
  function scenario() {
    const state = makeState({ meta: { seed: seedWithRoll('pl133', true, SHADOW_PILOT_TUNING.spawnChancePct) } });
    const player = makePlayer(state, { x: 500, z: 60 }, { x: 60, z: 0 });
    fixtureStation(state, 'st1', { x: 900, z: 0 });
    const { rec, bus, helpers } = makeHarness(state);
    shadowPilotPlant.init({ state, bus, helpers });
    enterSector(bus);
    for (let i = 0; i < 20; i += 1) { player.pos.x += 60; sweep(shadowPilotPlant, state, 1); }
    bus.emit('dock:range', { stationId: 'st1', inRange: true });
    sweep(shadowPilotPlant, state, 3);
    return {
      events: rec.events.filter((e) => e.event.startsWith('plants:')).map((e) => `${e.event}:${e.payload.kind ?? ''}`),
      voice: rec.voice.map((v) => v.text),
      at: rec.spawns.map((e) => ({ ...e.pos })),
    };
  }
  const a = scenario();
  assert.ok(a.events.length > 0 && a.at.length > 0, 'the scenario does something');
  assert.deepEqual(scenario(), a);
});

test('determinism: the same seed rolls the same spawn decision on every sector entry', () => {
  const seed = seedWithRoll('pl221', true, WAITING_LINE_TUNING.spawnChancePct);
  const counts = [];
  for (let run = 0; run < 3; run++) {
    const state = makeState({ meta: { seed } });
    makePlayer(state);
    const { rec, bus, helpers } = makeHarness(state);
    waitingLinePlant.init({ state, bus, helpers });
    enterSector(bus);
    counts.push(rec.spawns.length);
  }
  assert.deepEqual(counts, [counts[0], counts[0], counts[0]], 'same seed, same world');
});
