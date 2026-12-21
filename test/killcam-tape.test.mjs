// The instant kill-cam tape (DEMO_READINESS_2026-09-20 §4): the recorder's bounds, the
// round-end handoff, and the screen's stage-request gates. Fixture frames are analytic —
// linear motion with known positions — so every assertion is a number, not a vibe.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  KILLCAM_MAX_ROUNDS,
  KILLCAM_MAX_SHIPS,
  KILLCAM_RELAY_AFTERMATH_SAMPLES,
  KILLCAM_SAMPLE_COUNT,
  KILLCAM_SAMPLE_RATE,
  KILLCAM_TAPE_SCHEMA,
  KILLCAM_WINDOW_S,
  clearKillcamTape,
  createKillcamRecorder,
  decodeKillcamTape,
  encodeKillcamTape,
  isKillcamTape,
  killcamRecorder,
  killcamSessionCensus,
  killcamStageRequestFor,
  retainedRelayTape,
  skipKillcamPlayback,
  killcamPlaybackSkipped,
  takeKillcamTape,
} from '../src/sim/killcamTape.js';
import { createBus } from '../src/core/eventBus.js';

const STRIDE = 2; // the recorder's sim ticks between samples (60 Hz sim, 30 Hz tape)

/** A minimal fake world: analytic linear motion, one entity list, a fixed tick. */
function fixtureWorld() {
  const player = {
    id: 'player', type: 'ship', team: 0, alive: true, radius: 6,
    data: { defId: 'kestrel', silhouette: 'kestrel' },
    pos: { x: 0, z: 0 }, rot: 0,
  };
  const hostile = {
    id: 'hostile', type: 'ship', team: 1, alive: true, radius: 5,
    data: { lootTableId: 'wasp_swarmer', silhouette: 'dart' },
    pos: { x: 0, z: 0 }, rot: 0,
  };
  const bolt = {
    id: 'bolt', type: 'projectile', team: 0, alive: true, radius: 0.5, data: {},
    pos: { x: 0, z: 0 },
  };
  const state = {
    tick: 0,
    playerId: 'player',
    entityList: [player, hostile, bolt],
    run: { kind: 'survival', phase: 'active' },
  };
  // Both hulls fly +x at 30 wu/s; the bolt flies +x at 120 wu/s. Deterministic.
  function stepTo(tick) {
    const t = tick / 60;
    player.pos.x = 30 * t; player.pos.z = 0; player.rot = 0;
    hostile.pos.x = 10 + 30 * t; hostile.pos.z = 4; hostile.rot = Math.PI;
    bolt.pos.x = 120 * t; bolt.pos.z = 0;
    state.tick = tick;
  }
  return { state, stepTo, player, hostile, bolt };
}

function recordWindow(recorder, world, fromTick, toTick, dieAt = Infinity) {
  for (let tick = fromTick; tick <= toTick; tick++) {
    world.stepTo(tick);
    if (tick === dieAt) world.hostile.alive = false;
    recorder.note(world.state);
  }
}

test('the tape window is capped at five seconds however long the round ran', () => {
  const world = fixtureWorld();
  const recorder = createKillcamRecorder();
  // 20 seconds at 60 Hz — four times the window.
  recordWindow(recorder, world, 1, 20 * 60);
  const tape = encodeKillcamTape(recorder, { seed: 4242 });
  assert.ok(isKillcamTape(tape));
  assert.equal(tape.samples, KILLCAM_SAMPLE_COUNT);
  assert.equal(KILLCAM_SAMPLE_COUNT, KILLCAM_WINDOW_S * KILLCAM_SAMPLE_RATE);
  for (const ship of tape.ships) assert.equal(ship.n, KILLCAM_SAMPLE_COUNT);
  // The tape ends at the present, so its first sample is exactly one window back.
  assert.equal(tape.endSample, (20 * 60) / STRIDE);
  assert.equal(tape.ships[0].b, 0);
});

test('the ring wraps without tearing a track: analytic positions survive the wrap', () => {
  const world = fixtureWorld();
  const recorder = createKillcamRecorder();
  recordWindow(recorder, world, 1, 20 * 60); // far past the 150-sample ring
  const tape = encodeKillcamTape(recorder, {});
  const player = tape.ships.find((s) => s.player);
  assert.ok(player, 'the player hull is on the tape');
  for (let i = 0; i < player.n; i++) {
    const globalSample = tape.endSample - player.n + 1 + i;
    const expectedX = 30 * (globalSample * STRIDE / 60);
    assert.ok(Math.abs(player.x[i] - expectedX) < 1e-3, `sample ${i}: ${player.x[i]} vs ${expectedX}`);
  }
});

test('clear is the round boundary: nothing survives it', () => {
  const world = fixtureWorld();
  const recorder = createKillcamRecorder();
  recordWindow(recorder, world, 1, 300);
  assert.ok(recorder.census().ships >= 2);
  recorder.clear();
  assert.deepEqual(recorder.census(), { ships: 0, rounds: 0, flashes: 0, sampleSeq: 0 });
  const tape = encodeKillcamTape(recorder, {});
  assert.equal(isKillcamTape(tape), false, 'an empty recording is not a playable tape');
});

test('the bounded entity set holds even when a wave outspawns the pools', () => {
  const state = {
    tick: 0, playerId: 'player', entityList: [],
    run: { kind: 'survival', phase: 'active' },
  };
  const recorder = createKillcamRecorder();
  let nextId = 0;
  for (let tick = 0; tick <= 60; tick += 2) {
    state.tick = tick;
    // Two fresh hostiles every sampled tick: far more lives than the ship pool.
    state.entityList = [{
      id: `swarm${nextId++}`, type: 'ship', team: 1, alive: true, radius: 4,
      data: {}, pos: { x: tick, z: 0 }, rot: 0,
    }, {
      id: `swarm${nextId++}`, type: 'ship', team: 1, alive: true, radius: 4,
      data: {}, pos: { x: tick, z: 1 }, rot: 0,
    }];
    recorder.note(state);
  }
  const census = recorder.census();
  assert.ok(census.ships <= KILLCAM_MAX_SHIPS, `ship pool bound: ${census.ships}`);
  assert.equal(census.rounds, 0);
});

test('round end hands over a well-formed tape: hulls, rounds, one honest kill flash', () => {
  const world = fixtureWorld();
  const recorder = createKillcamRecorder();
  // 6 seconds: past the window, so the handoff proves the 5-second tail; the hostile
  // dies at tick 240 with its last recorded pose and a flash.
  recordWindow(recorder, world, 1, 6 * 60, 240);
  const tape = encodeKillcamTape(recorder, { seed: 31337 });

  assert.equal(tape.schema, KILLCAM_TAPE_SCHEMA);
  assert.equal(tape.seed, 31337);
  assert.equal(tape.tickRate, 60);
  assert.equal(tape.sampleRate, KILLCAM_SAMPLE_RATE);
  assert.equal(tape.samples, KILLCAM_SAMPLE_COUNT);

  const player = tape.ships.find((s) => s.player);
  const hostile = tape.ships.find((s) => s.team === 1);
  assert.ok(player && hostile, 'both hulls ride the tape');
  assert.equal(player.visual, 'kestrel');
  assert.equal(hostile.visual, 'wasp_swarmer');
  // The hostile died mid-window: its track stops at its last LIVE sample (the recorder
  // never invents a pose after the sim stopped moving the hull), and d names that sample.
  const firstSample = tape.endSample - tape.samples + 1;
  const deathSample = (240 / STRIDE) - 1 - firstSample; // last sampled tick it was alive
  assert.equal(hostile.d, deathSample);
  assert.equal(hostile.n, deathSample + 1);
  // The death pose is the analytic one at that last live tick, and the flash carries it.
  const deathT = ((deathSample + firstSample) * STRIDE) / 60;
  assert.ok(Math.abs(hostile.x[hostile.n - 1] - (10 + 30 * deathT)) < 1e-3);
  assert.equal(tape.flashes.length, 1);
  assert.equal(tape.flashes[0].s, deathSample);
  assert.ok(Math.abs(tape.flashes[0].x - (10 + 30 * deathT)) < 1e-3);

  // The bolt's track is on the tape as a round.
  assert.equal(tape.rounds.length, 1);
  assert.equal(tape.rounds[0].team, 0);

  // The decode is a playable film: interpolation between fixture frames lands between them.
  const film = decodeKillcamTape(tape);
  assert.equal(film.total, KILLCAM_SAMPLE_COUNT);
  const mid = film.ships.find((s) => s.ship.player).poseAt(film.total / 2);
  assert.ok(mid.x > 0 && mid.z === 0);
});

test('the registered system records only a live survival run and clears on run:started', () => {
  const bus = createBus();
  const world = fixtureWorld();
  const state = world.state;
  killcamRecorder.init({ state, bus });
  try {
    killcamRecorder.update(1 / 60, state);
    assert.ok(killcamSessionCensus().ships >= 2, 'the fixture run is survival/active — it records');

    // Anything but a live survival run reads as nothing.
    const idle = { ...state, run: { kind: 'survival', phase: 'inactive' }, tick: 1000, entityList: state.entityList };
    killcamRecorder.update(1 / 60, idle);
    assert.equal(killcamSessionCensus().sampleSeq, (state.tick - (state.tick % STRIDE)) / STRIDE,
      'the inactive tick never landed');

    // The round boundary: run:started wipes ring, seal, and skip.
    recordWindowInline(killcamRecorder, world);
    assert.ok(isKillcamTape(takeKillcamTape({ seed: 1 })));
    bus.emit('run:started', {});
    assert.deepEqual(killcamSessionCensus(), { ships: 0, rounds: 0, flashes: 0, sampleSeq: 0 });
    assert.equal(isKillcamTape(takeKillcamTape({})), false);
  } finally {
    killcamRecorder.destroy();
    clearKillcamTape();
  }
});

function recordWindowInline(system, world) {
  for (let tick = 2000; tick <= 2000 + 120; tick++) {
    world.stepTo(tick);
    system.update(1 / 60, world.state);
  }
}

test('the results screen stage request gates on tape, motion, and skip', () => {
  const world = fixtureWorld();
  const recorder = createKillcamRecorder();
  recordWindow(recorder, world, 1, 300);
  clearKillcamTape(); // reset the session, then refill it through the sealed path
  // Refill the session recorder through the system-shaped seam:
  refillSession(world);
  try {
    assert.deepEqual(killcamStageRequestFor({ settings: { video: { motionReduce: false } } }),
      { scene: 'crucible-killcam' });
    // Reduced motion defaults to skipped/still — no request at all.
    assert.equal(killcamStageRequestFor({ settings: { video: { motionReduce: true } } }), null);
    // The visible SKIP latches: the still comes back and stays back.
    skipKillcamPlayback();
    assert.equal(killcamPlaybackSkipped(), true);
    assert.equal(killcamStageRequestFor({ settings: { video: { motionReduce: false } } }), null);
  } finally {
    clearKillcamTape();
    assert.equal(killcamPlaybackSkipped(), false, 'clear resets the skip latch');
  }
});

function refillSession(world) {
  // The session recorder is fed by the registry system in the live game; drive it the
  // same way here so the request gate reads a real sealed tape.
  killcamRecorder.init({ state: world.state, bus: createBus() });
  for (let tick = 1; tick <= 300; tick++) {
    world.stepTo(tick);
    killcamRecorder.update(1 / 60, world.state);
  }
  killcamRecorder.destroy();
}

// --- Shared liveness pass (PH01) -------------------------------------------------
// Analytic fixtures: every ship steps +1 x per sample (vx = 30 at the 30 Hz tape
// rate), every round steps +4 x, so death drift and flash poses are exact numbers.

function tapeShip(id, x, z, { team = 1, radius = 5, rot = 0, silhouette = id } = {}) {
  return {
    id, type: 'ship', team, alive: true, radius, rot,
    data: { silhouette, defId: silhouette }, pos: { x, z },
  };
}

function tapeRound(id, x, z) {
  return {
    id, type: 'projectile', team: 0, alive: true, radius: 0.5,
    data: { weaponId: 'bolt' }, pos: { x, z },
  };
}

/** Proxy counting only indexed reads (list[3] gets), not length/symbol probes. */
function countingList(list, counter) {
  return new Proxy(list, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && /^(0|[1-9]\d*)$/.test(prop)) counter.reads++;
      return Reflect.get(target, prop, receiver);
    },
  });
}

function assertFlash(actual, expected) {
  assert.equal(actual.s, expected.s, 'flash sample');
  assert.ok(Math.abs(actual.x - expected.x) < 1e-3, `flash x ${actual.x} vs ${expected.x}`);
  assert.ok(Math.abs(actual.z - expected.z) < 1e-3, `flash z ${actual.z} vs ${expected.z}`);
  assert.ok(Math.abs(actual.size - expected.size) < 1e-3, `flash size ${actual.size} vs ${expected.size}`);
}

test('mass disappearance: one shared liveness scan, byId-order closes, exact tape', () => {
  const recorder = createKillcamRecorder();
  const shots = 12;
  const frame = (step) => [
    tapeShip('player', step, 0, { team: 0, radius: 6 }),
    tapeShip('hostile-b', 20 + step, 10, { rot: step * 0.1 }),
    tapeShip('hostile-a', 10 + step, 0),
    tapeShip('hostile-c', 30 + step, 20, { radius: 4 }),
    tapeShip('nopose', 40 + step, 40),
    tapeShip('morph', 50 + step, 50),
    tapeShip('dup', 60 + step, 60),
    tapeShip(NaN, 70 + step, 70, { radius: 3, silhouette: 'nan-ship' }),
    ...Array.from({ length: shots }, (_, i) => tapeRound(`shot-${i}`, i * 10 + step * 4, 5)),
  ];
  recorder.note({ tick: 0, playerId: 'player', entityList: frame(0) });
  recorder.note({ tick: 2, playerId: 'player', entityList: frame(1) });

  // Tick 4 (seq 2): hostiles a/b swept, hostile-c alive:false, all 12 rounds gone.
  // nopose is alive with no pose, morph is alive as another type, dup is a false
  // entry ahead of a live no-pose entry, nan-ship is alive with no pose but a NaN
  // id (strict === never matches NaN, so it must still close). The player samples.
  const finalList = [
    tapeShip('player', 2, 0, { team: 0, radius: 6 }),
    { id: 'dup', type: 'ship', alive: false },
    { id: 'nopose', type: 'ship', alive: true },
    { id: 'morph', type: 'rock', alive: true, pos: { x: 999, z: 999 }, rot: 9 },
    { id: 'dup', type: 'ship', alive: true },
    { id: 'hostile-c', type: 'ship', alive: false, pos: { x: 999, z: 999 } },
    { id: NaN, type: 'ship', alive: true },
  ];
  const counter = { reads: 0 };
  recorder.note({ tick: 4, playerId: 'player', entityList: countingList(finalList, counter) });
  // Sampling pass + at most one liveness pass, however many tracks went missing
  // (19 pending here: 7 ships and 12 rounds) against a 7-entry list.
  assert.ok(counter.reads >= finalList.length, 'the sampling pass read the list');
  assert.ok(counter.reads <= 2 * finalList.length,
    `indexed reads ${counter.reads} must be <= 2 passes (${2 * finalList.length})`);

  const tape = encodeKillcamTape(recorder, { seed: 7 });
  assert.ok(isKillcamTape(tape));
  assert.equal(tape.endSample, 2);
  assert.equal(tape.samples, 3);
  const bySilhouette = (name) => tape.ships.find((s) => s.silhouette === name);

  const player = bySilhouette('player');
  assert.equal(player.n, 3);
  assert.equal(player.d, -1);
  assert.deepEqual([...player.x], [0, 1, 2]);
  assert.deepEqual([...player.z], [0, 0, 0]);

  // Simultaneous ship deaths close in byId insertion order (b before a before c,
  // as first sampled), then nan-ship; rounds close silently. Death drift is the
  // finite difference of the last two accepted samples: +1 x per 1/30 s = 30.
  const hostileB = bySilhouette('hostile-b');
  assert.equal(hostileB.n, 2);
  assert.equal(hostileB.d, 1);
  assert.deepEqual([...hostileB.x], [20, 21]);
  assert.deepEqual([...hostileB.z], [10, 10]);
  assert.ok(Math.abs(hostileB.vx - 30) < 1e-3, `hostile-b vx ${hostileB.vx}`);
  assert.ok(Math.abs(hostileB.vz) < 1e-3);
  assert.ok(Math.abs(hostileB.wz - 3) < 1e-3, `hostile-b wz ${hostileB.wz}`); // 0.1 rad/sample

  const hostileA = bySilhouette('hostile-a');
  assert.equal(hostileA.n, 2);
  assert.equal(hostileA.d, 1);
  assert.deepEqual([...hostileA.x], [10, 11]);
  assert.ok(Math.abs(hostileA.vx - 30) < 1e-3);
  assert.ok(Math.abs(hostileA.wz) < 1e-3);

  const hostileC = bySilhouette('hostile-c');
  assert.equal(hostileC.n, 2);
  assert.equal(hostileC.d, 1);
  assert.deepEqual([...hostileC.x], [30, 31]);
  assert.deepEqual([...hostileC.z], [20, 20]);
  assert.ok(Math.abs(hostileC.vx - 30) < 1e-3);

  // Saved by the shared scan: alive-without-pose, alive-as-another-type, and the
  // live entry behind a false duplicate all stay open (d === -1, no flash).
  for (const [name, xs] of [['nopose', [40, 41]], ['morph', [50, 51]], ['dup', [60, 61]]]) {
    const ship = bySilhouette(name);
    assert.equal(ship.n, 2, `${name} samples`);
    assert.equal(ship.d, -1, `${name} must not close`);
    assert.deepEqual([...ship.x], xs, `${name} x (no pose may be invented)`);
  }

  // NaN never matches under ===, so the NaN-id ship closes despite its alive entry.
  const nanShip = bySilhouette('nan-ship');
  assert.equal(nanShip.n, 2);
  assert.equal(nanShip.d, 1);
  assert.deepEqual([...nanShip.x], [70, 71]);
  assert.ok(Math.abs(nanShip.vx - 30) < 1e-3);

  // Exact ordered flashes: b, a, c, nan-ship — no round flashes, no saved-ship flashes.
  assert.equal(tape.flashes.length, 4);
  assertFlash(tape.flashes[0], { s: 1, x: 21, z: 10, size: 13 });
  assertFlash(tape.flashes[1], { s: 1, x: 11, z: 0, size: 13 });
  assertFlash(tape.flashes[2], { s: 1, x: 31, z: 20, size: 10.4 });
  assertFlash(tape.flashes[3], { s: 1, x: 71, z: 70, size: 7.8 });

  // Every expired round is encoded with exactly its two sampled poses.
  assert.equal(tape.rounds.length, shots);
  for (let i = 0; i < shots; i++) {
    assert.equal(tape.rounds[i].n, 2, `shot-${i} samples`);
    assert.deepEqual([...tape.rounds[i].x], [i * 10, i * 10 + 4], `shot-${i} x`);
    assert.deepEqual([...tape.rounds[i].z], [5, 5], `shot-${i} z`);
  }
});

test('liveness scan stops early once every missing track is found alive', () => {
  const recorder = createKillcamRecorder();
  const frame = (step, ghostEntry) => [
    tapeShip('player', step, 0, { team: 0, radius: 6 }),
    ghostEntry,
    ...Array.from({ length: 5 }, (_, i) => ({
      id: `pad-${i}`, type: 'rock', alive: true, pos: { x: i, z: i },
    })),
  ];
  recorder.note({
    tick: 0, playerId: 'player',
    entityList: frame(0, tapeShip('ghost', 5, 5)),
  });
  recorder.note({
    tick: 2, playerId: 'player',
    entityList: frame(1, tapeShip('ghost', 6, 5)),
  });
  // The ghost leads the final list as a live rock: sampling reads all 7 entries,
  // the liveness scan deletes the ghost on the very first read and stops.
  const finalList = [
    { id: 'ghost', type: 'rock', alive: true, pos: { x: 999, z: 999 } },
    tapeShip('player', 2, 0, { team: 0, radius: 6 }),
    ...Array.from({ length: 5 }, (_, i) => ({
      id: `pad-${i}`, type: 'rock', alive: true, pos: { x: i, z: i },
    })),
  ];
  const counter = { reads: 0 };
  recorder.note({ tick: 4, playerId: 'player', entityList: countingList(finalList, counter) });
  assert.ok(counter.reads <= finalList.length + 1,
    `indexed reads ${counter.reads}: sampling pass plus a stopped scan`);

  const tape = encodeKillcamTape(recorder, {});
  const ghost = tape.ships.find((s) => s.silhouette === 'ghost');
  assert.equal(ghost.n, 2);
  assert.equal(ghost.d, -1, 'a live other-type entry keeps the track open');
  assert.deepEqual([...ghost.x], [5, 6]);
  assert.equal(tape.flashes.length, 0);
});

test('absent entity list closes stale tracks, and clear() resets for the next round', () => {
  const recorder = createKillcamRecorder();
  const frame = (step) => [
    tapeShip('player', step, 0, { team: 0, radius: 6 }),
    tapeShip('hostile', 10 + step, 0),
    tapeRound('shot-0', step * 4, 5),
  ];
  recorder.note({ tick: 0, playerId: 'player', entityList: frame(0) });
  recorder.note({ tick: 2, playerId: 'player', entityList: frame(1) });
  // No entityList at all: nothing can be found alive, so every stale track closes.
  recorder.note({ tick: 4, playerId: 'player' });

  const tape = encodeKillcamTape(recorder, {});
  assert.ok(isKillcamTape(tape));
  assert.equal(tape.endSample, 2);
  assert.equal(tape.samples, 3);
  const player = tape.ships.find((s) => s.silhouette === 'player');
  const hostile = tape.ships.find((s) => s.silhouette === 'hostile');
  assert.equal(player.n, 2);
  assert.equal(player.d, 1);
  assert.ok(Math.abs(player.vx - 30) < 1e-3);
  assert.equal(hostile.n, 2);
  assert.equal(hostile.d, 1);
  assert.deepEqual([...hostile.x], [10, 11]);
  assert.equal(tape.rounds.length, 1);
  assert.equal(tape.rounds[0].n, 2);
  assert.deepEqual([...tape.rounds[0].x], [0, 4]);
  assert.equal(tape.flashes.length, 2);
  assertFlash(tape.flashes[0], { s: 1, x: 1, z: 0, size: 15.6 });
  assertFlash(tape.flashes[1], { s: 1, x: 11, z: 0, size: 13 });
  assert.deepEqual(recorder.census(), { ships: 2, rounds: 1, flashes: 2, sampleSeq: 2 });

  // Round reset: nothing — tracks, flashes, or pending liveness — survives clear().
  recorder.clear();
  assert.deepEqual(recorder.census(), { ships: 0, rounds: 0, flashes: 0, sampleSeq: 0 });
  assert.equal(isKillcamTape(encodeKillcamTape(recorder, {})), false);

  recorder.note({
    tick: 0, playerId: 'player',
    entityList: [tapeShip('fresh', 100, 100)],
  });
  recorder.note({
    tick: 2, playerId: 'player',
    entityList: [tapeShip('fresh', 101, 100)],
  });
  const fresh = encodeKillcamTape(recorder, {});
  assert.equal(fresh.ships.length, 1);
  assert.equal(fresh.ships[0].silhouette, 'fresh');
  assert.equal(fresh.ships[0].n, 2);
  assert.equal(fresh.ships[0].d, -1);
  assert.deepEqual([...fresh.ships[0].x], [100, 101]);
  assert.equal(fresh.rounds.length, 0);
  assert.equal(fresh.flashes.length, 0);
});

// --- Retained relay clip (FND-PLAY-REEL) -------------------------------------
// The run's best relay is cut from the live ring the moment its aftermath is
// recorded, as ONE detached tape for exactly its actors — so it is still
// playable rounds later, after the ring has rolled clean past it.

function relayFixture() {
  const lane = (id, team, z, silhouette) => ({
    id, type: 'ship', team, alive: true, radius: 5, rot: 0,
    data: { silhouette, defId: silhouette }, pos: { x: 0, z },
  });
  const player = lane('player', 0, 0, 'kestrel');
  const mid = lane('mid', 1, 5, 'mule');
  const source = lane('ram', 1, 9, 'ram');
  const target = lane('victim', 1, 3, 'wasp');
  const ships = [[player, 0], [mid, 10], [source, 20], [target, 30]];
  const state = {
    tick: 0, playerId: 'player', entityList: [player, mid, source, target],
    run: { kind: 'survival', phase: 'active', seed: 9, ruleset: 'swarm' },
    settings: { video: { motionReduce: false } },
  };
  const stepTo = (tick) => {
    state.tick = tick;
    for (const [ship, base] of ships) { ship.pos.x = base + tick * 0.5; }
    killcamRecorder.update(1 / 60, state);
  };
  // A relay whose killing blow lands at tick 120 (sample 60), rooted at tick
  // 100 (sample 50): actor player, bodies victim <- mid <- ram.
  const relay = {
    actorId: 'player', targetId: 'victim', bodyIds: ['victim', 'mid', 'ram'],
    sourceId: 'ram', rootTick: 100, tick: 120, depth: 3, bodies: 3,
  };
  return { state, stepTo, relay, target };
}

test('a retained relay clip waits for its aftermath, then seals exactly its actors', () => {
  const { state, stepTo, relay, target } = relayFixture();
  killcamRecorder.init({ state, bus: createBus() });
  try {
    for (let tick = 0; tick <= 120; tick++) stepTo(tick);
    target.alive = false; // the blow lands; the victim's track closes next sample
    for (let tick = 121; tick <= 130; tick++) stepTo(tick);
    // Sample 65 < hit 60 + 12 aftermath: the retention path refuses a
    // frame-truncated cut. The unconstrained fallback still seals (end-of-run).
    assert.equal(retainedRelayTape(state, relay, { requireAftermath: true }), null,
      'no clip before the aftermath is recorded');
    assert.ok(isKillcamTape(retainedRelayTape(state, relay)), 'the end-of-run fallback is unchanged');

    const matureTick = (relay.tick / STRIDE + KILLCAM_RELAY_AFTERMATH_SAMPLES) * STRIDE;
    for (let tick = 131; tick <= matureTick; tick++) stepTo(tick);
    const tape = retainedRelayTape(state, relay, { requireAftermath: true });
    assert.ok(isKillcamTape(tape), 'the clip seals once the aftermath is on the ring');
    assert.equal(tape.ships.length, 4, 'actor + the three relay bodies, nobody else');
    const dead = tape.ships.filter((s) => s.d >= 0);
    assert.equal(dead.length, 1, 'only the victim dies on this tape');
    assert.equal(dead[0].silhouette, 'wasp');
    // Detached: recording on (and the ring rolling far past the incident)
    // cannot reach back into the sealed samples.
    const firstX = tape.ships[0].x[0];
    for (let tick = matureTick + 1; tick <= matureTick + 600; tick++) stepTo(tick);
    assert.equal(tape.ships[0].x[0], firstX, 'sealed samples never move');
    assert.equal(retainedRelayTape(state, relay), null,
      'after the roll the live ring itself has forgotten the incident — only the detached copy remains');
  } finally {
    killcamRecorder.destroy();
    clearKillcamTape();
  }
});

test('a relay clip refuses a foreign generation and any missing actor', () => {
  const { state, stepTo, relay, target } = relayFixture();
  killcamRecorder.init({ state, bus: createBus() });
  try {
    for (let tick = 0; tick <= 120; tick++) stepTo(tick);
    target.alive = false;
    const matureTick = (relay.tick / STRIDE + KILLCAM_RELAY_AFTERMATH_SAMPLES) * STRIDE;
    for (let tick = 121; tick <= matureTick; tick++) stepTo(tick);

    assert.equal(retainedRelayTape({ ...state }, relay), null,
      'a state that is not the recorder\'s own generation cuts nothing');
    assert.equal(
      retainedRelayTape(state, { ...relay, bodyIds: [...relay.bodyIds, 'ghost'] }),
      null, 'one unrecorded body refuses the whole clip — never a partial cast');
    assert.equal(retainedRelayTape(state, { ...relay, tick: relay.tick + 400 }), null,
      'a hit the ring has not reached (or has rolled past) refuses');
    assert.ok(isKillcamTape(retainedRelayTape(state, relay, { requireAftermath: true })));
  } finally {
    killcamRecorder.destroy();
    clearKillcamTape();
  }
});
