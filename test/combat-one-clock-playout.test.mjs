// One presentation clock for the fight, measured on the real snapshot fence.
//
// A 60 Hz fight (the player's ship firing forward at a moving target that fires back) is committed
// with wall jitter and periodic stalls, so the main thread sees late and coalesced packets. Each
// display frame runs the production order: read the newest combat packet and outcome batch, present
// the combat view (the sim lane's pose projection), pack and sample the fence (the renderer's
// prepareFrame), take the drawn-clock seam, then read what the weapon presenter would draw.
//
// Contract, at 60 / 90 / 144 Hz display:
//   - a flying bolt holds still on at most 2 % of frames;
//   - bolts sit on the same presented moment as the ship they belong with: the player's bolts on
//     the one fence clock that draws the player's ship and everyone else at the same moment;
//   - the muzzle cue fires the frame its bolt appears, and the hit cue the frame its bolt is gone.
//
// COMBAT_CLOCK_TABLE=1 prints the measured table.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSnapshotFence } from '../src/render/snapshotFence.js';
import { COMBAT_DRAW_PACKET_SCHEMA, createCombatDrawPacketWriter } from '../src/runtime/combatDrawPacket.js';
import { createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import { createProjectileDrawWriter } from '../src/runtime/projectileDrawFrames.js';
import { REPRESENTATIVE_COMBAT_SCOPE } from '../src/runtime/representativeCombatActors.js';
import {
  combatCueRidesLeadClock,
  createRequiredCombatOutcomeConsumer,
} from '../src/runtime/requiredCombatOutcomes.js';
import { feedCombatTable } from './helpers/combatTableFeed.mjs';

const DT = 1 / 60;
const PLAYER = 1;
const TARGET = 2;
const SHIP_VX = 150;
const BOLT_SPEED = 600;
const MUZZLE = 10;
const RANGE = 420;
const WALL_ORIGIN_MS = 10000;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The fight: constant-velocity ships and bolts, so every drawn position names one sim moment. */
function createFight({ tickOrigin = 0, simOrigin = 0 } = {}) {
  let step = 0;
  let nextId = 100;
  const live = [];
  const shots = new Map();
  const shipX = (id, t) => (id === PLAYER ? 0 : RANGE) + SHIP_VX * t;
  const state = {
    tick: tickOrigin, simTime: simOrigin, playerId: PLAYER,
    entityIndex: { ready: true, projectiles: live },
  };
  return {
    state, shots, shipX,
    /** Advance one fixed step; returns the presentation events of that step. */
    step() {
      step++;
      const t = step * DT;
      state.tick = tickOrigin + step;
      state.simTime = simOrigin + t;
      const events = [];
      for (let i = live.length - 1; i >= 0; i--) {
        const bolt = live[i];
        bolt.pos.x += bolt.vel.x * DT;
        const victim = bolt.ownerId === PLAYER ? TARGET : PLAYER;
        const reached = bolt.ownerId === PLAYER
          ? bolt.pos.x >= shipX(TARGET, t) : bolt.pos.x <= shipX(PLAYER, t);
        if (!reached) continue;
        live.splice(i, 1);
        shots.get(bolt.id).hitStep = step;
        events.push({ kind: 'projectile:hit', tick: state.tick,
          payload: { targetId: victim, projectileId: bolt.id, ownerId: bolt.ownerId,
            pos: { x: shipX(victim, t), z: 0 } } });
      }
      const fire = (ownerId, direction) => {
        const x = shipX(ownerId, t) + direction * MUZZLE;
        const id = nextId++;
        const vx = SHIP_VX + direction * BOLT_SPEED;
        live.push({ id, occupantGeneration: 1, type: 'projectile', alive: true, ownerId, radius: 0.5,
          team: ownerId, pos: { x, y: 0, z: 0 }, vel: { x: vx, y: 0, z: 0 },
          data: { weaponId: 'wpn_pulse_laser_m' } });
        shots.set(id, { id, ownerId, fireStep: step, muzzleX: x, vx, hitStep: null });
        events.push({ kind: 'combat:fire', tick: state.tick,
          payload: { ownerId, projectileId: id, weaponId: 'wpn_pulse_laser_m', from: { x, z: 0 } } });
      };
      if (step % 5 === 0) fire(PLAYER, 1);
      if (step % 7 === 0) fire(TARGET, -1);
      return events;
    },
  };
}

/** Wall time each step's commit reaches the main thread: jitter plus a stall every ~0.6 s. */
function arrivalSchedule(steps, seed, silence = null, block = null) {
  const random = mulberry32(seed);
  const arrivals = new Float64Array(steps + 1);
  let stalledUntil = 0;
  for (let step = 1; step <= steps; step++) {
    let at = step * DT + (random() - 0.5) * 0.006;
    if (step % 37 === 0) stalledUntil = at + 0.025 + random() * 0.02;
    if (at < stalledUntil) at = stalledUntil;
    // A long delivery silence: the sim kept running and the whole backlog lands at once.
    if (silence && at >= silence[0] && at < silence[1]) at = silence[1];
    // A blocked worker: no sim time passes, and the stream resumes where it stopped.
    if (block && step * DT >= block[0]) at += block[1];
    arrivals[step] = Math.max(arrivals[step - 1], at);
  }
  return arrivals;
}

function measure(hz, {
  seconds = 8, seed = 7, tickOrigin = 0, simOrigin = 0, pauseAt = null, silence = null, block = null,
  measureFrom = 1.5,
} = {}) {
  const fight = createFight({ tickOrigin, simOrigin });
  const steps = Math.ceil(seconds * 60) + 30;
  const arrivals = arrivalSchedule(steps, seed, silence, block);
  const fence = createSnapshotFence({ capacity: 4 });
  const writer = createCombatDrawPacketWriter(null, { capacity: 256 });
  const fill = createProjectileDrawWriter();
  const view = createCommittedCombatFrameView();
  const reader = view.createReader(() => 2, () => 0);
  const cueFrames = { fire: new Map(), hit: new Map() };
  let frame = 0;
  const consumer = createRequiredCombatOutcomeConsumer({
    capacity: 256,
    dispatch: (record) => {
      const frames = record.kind === 'combat:fire' ? cueFrames.fire : cueFrames.hit;
      frames.set(record.payload.projectileId, frame);
      return true;
    },
    ridesLeadClock: (record) => combatCueRidesLeadClock(record.kind, record.payload, PLAYER),
    onAccept: (record) => view.noteOutcome(record),
  });
  consumer.reset(1);

  let sequence = 0;
  let delivered = 0;
  const cover = () => {
    const shown = view.observation;
    if (!shown) return;
    consumer.cover(view.outcomeCoverage(shown));
  };
  const pose = {};
  const frameDt = 1 / hz;
  const frames = Math.floor(seconds * hz);
  const seen = new Map();
  const warmup = Math.ceil(hz * measureFrom);
  const stats = {
    pairs: 0, holds: 0, rate: [], playerGapMs: [], otherGapMs: [],
    clockBackwards: 0, pausedMoves: 0, frozen: 0,
  };
  let lastPresented = -Infinity;
  let lastLead = -Infinity;

  for (frame = 0; frame < frames; frame++) {
    const wall = (frame + 0.37) * frameDt;
    const paused = pauseAt != null && wall >= pauseAt[0] && wall < pauseAt[1];
    // The worker commits every step; the main thread only ever reads the newest packet and table.
    let fresh = false;
    const records = [];
    while (!paused && delivered < steps && arrivals[delivered + 1] + (pauseAt && wall >= pauseAt[1]
      ? pauseAt[1] - pauseAt[0] : 0) <= wall) {
      delivered++;
      for (const event of fight.step()) {
        records.push({ ...event, sequence: ++sequence, gameplayCommit: fight.state.tick });
      }
      const { state } = fight;
      assert.ok(writer.write({
        schema: COMBAT_DRAW_PACKET_SCHEMA, epoch: 1, contentVersion: 1,
        scope: REPRESENTATIVE_COMBAT_SCOPE, admissionGeneration: 2, lifecycleGeneration: 0,
        adventureSceneRevision: 0, coverageTick: state.tick, gameplayCommit: state.tick,
        physicsCommit: state.tick, simTime: state.simTime, timeOrigin: WALL_ORIGIN_MS,
        monotonicMs: arrivals[delivered] * 1000, resolvedInputSequence: state.tick,
        outcomeSequence: sequence, playerId: PLAYER,
      }, columns => fill(state, columns)));
      assert.ok(writer.returnCredit(reader.acceptTransfer(writer.takeTransfer())));
      fresh = true;
    }
    if (fresh) {
      const accepted = reader.read();
      assert.equal(view.applyAccepted(accepted, 2), true);
      feedCombatTable(view, accepted);
      if (records.length) consumer.accept({ epoch: 1, records });
    }
    // Sim lane pose projection, before the renderer runs.
    view.present(WALL_ORIGIN_MS + wall * 1000, paused ? 0 : 1, true);
    cover();
    // Renderer prepareFrame: pack the newest poses, then sample the playout clock.
    if (fresh) {
      const t = fight.state.simTime - simOrigin;
      const pack = fence.beginPack(2, fight.state.simTime, 0);
      pack.write(PLAYER, 0, fight.shipX(PLAYER, t), 0, 0, 0, 0, 0, 1, 1, 1, 1, 0);
      pack.write(TARGET, 0, fight.shipX(TARGET, t), 0, 0, 0, 0, 0, 1, 1, 1, 1, 0);
      fence.commit();
    }
    fence.samplePresentationAlpha(paused ? 0 : frameDt, 0, DT, 1, frameDt);
    // The drawn-clock seam between prepareFrame and the VFX update.
    if (view.presentOnClock(fence.presentedTimeS, fence.leadTimeS)) cover();

    if (!delivered) continue;
    const presented = fence.presentedTimeS;
    const lead = Number.isFinite(fence.leadTimeS) ? fence.leadTimeS : presented;
    if (presented < lastPresented - 1e-12 || lead < lastLead - 1e-12) stats.clockBackwards++;
    const presentedMoved = presented > lastPresented + 1e-9;
    const leadMoved = lead > lastLead + 1e-9;
    lastPresented = presented;
    lastLead = lead;
    const shipMoment = (id) => {
      const drawn = fence.presentedRawPose(id, pose);
      return drawn ? (drawn.x - (id === PLAYER ? 0 : RANGE)) / SHIP_VX : NaN;
    };
    const playerMoment = shipMoment(PLAYER);
    const targetMoment = shipMoment(TARGET);
    for (const bolt of view.projectiles.entities) {
      const shot = fight.shots.get(bolt.id);
      const record = seen.get(bolt.id) ?? { first: frame, last: frame, x: NaN, frame: -2 };
      const x = bolt.pos.x;
      // Bolt and ship both fly at constant velocity, so each drawn position is a sim moment.
      const moment = shot.fireStep * DT + (x - shot.muzzleX) / shot.vx;
      if (frame >= warmup) {
        if (record.frame === frame - 1) {
          stats.pairs++;
          const moved = Math.abs(x - record.x);
          if (paused) {
            if (moved > 1e-6) stats.pausedMoves++;
          } else {
            if (moved < 1e-6) stats.holds++;
            // The fence may slow or hold through a stall; a bolt may only stop when its clock does.
            if (moved < 1e-6 && (shot.ownerId === PLAYER ? leadMoved : presentedMoved)) stats.frozen++;
            stats.rate.push(moved / (BOLT_SPEED + (shot.ownerId === PLAYER ? SHIP_VX : -SHIP_VX)) / frameDt);
          }
        }
        // The owner's ship is the muzzle the bolt left; it must stay on that ship's drawn moment.
        if (!paused) {
          if (shot.ownerId === PLAYER) stats.playerGapMs.push((moment - playerMoment) * 1000);
          else stats.otherGapMs.push((moment - targetMoment) * 1000);
        }
      }
      record.last = frame;
      record.x = x;
      record.frame = frame;
      seen.set(bolt.id, record);
    }
  }

  const spread = (values) => {
    if (!values.length) return { mean: NaN, sd: NaN, min: NaN, max: NaN };
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
    return { mean, sd, min: Math.min(...values), max: Math.max(...values) };
  };
  let hits = 0;
  let hitsOffFrame = 0;
  let hitGapMax = 0;
  let fires = 0;
  let firesOffFrame = 0;
  let fireGapMax = 0;
  for (const [id, record] of seen) {
    if (record.first < warmup) continue;
    const shot = fight.shots.get(id);
    if (cueFrames.fire.has(id)) {
      fires++;
      const gap = record.first - cueFrames.fire.get(id);
      if (gap !== 0) firesOffFrame++;
      fireGapMax = Math.max(fireGapMax, Math.abs(gap));
    }
    if (shot.hitStep != null && cueFrames.hit.has(id) && record.last < frames - 1) {
      hits++;
      const gap = cueFrames.hit.get(id) - (record.last + 1);
      if (gap !== 0) hitsOffFrame++;
      hitGapMax = Math.max(hitGapMax, Math.abs(gap));
    }
  }
  const rate = spread(stats.rate);
  return {
    hz,
    holdPct: stats.pairs ? 100 * stats.holds / stats.pairs : NaN,
    frozen: stats.frozen,
    stepCv: rate.sd / rate.mean,
    playerGap: spread(stats.playerGapMs),
    otherGap: spread(stats.otherGapMs),
    fires, firesOffFrame, fireGapMax,
    hits, hitsOffFrame, hitGapMax,
    clockBackwards: stats.clockBackwards,
    pausedMoves: stats.pausedMoves,
    undispatched: consumer.getStats().waiting,
  };
}

function row(result) {
  const f = (v, d = 2) => Number.isFinite(v) ? v.toFixed(d) : 'n/a';
  return `${String(result.hz).padStart(3)} Hz | holds ${f(result.holdPct)} % | step CV ${f(result.stepCv, 3)}`
    + ` | own bolt vs own ship ${f(result.playerGap.mean)} ms (sd ${f(result.playerGap.sd)}, `
    + `${f(result.playerGap.min)}..${f(result.playerGap.max)})`
    + ` | enemy bolt vs enemy ship ${f(result.otherGap.mean)} ms (sd ${f(result.otherGap.sd)})`
    + ` | muzzle cue off-frame ${result.firesOffFrame}/${result.fires} (max ${result.fireGapMax} fr)`
    + ` | hit cue off-frame ${result.hitsOffFrame}/${result.hits} (max ${result.hitGapMax} fr)`;
}

for (const hz of [60, 90, 144]) {
  test(`bolts, ships and hit cues share one presented clock at ${hz} Hz`, () => {
    const result = measure(hz);
    if (process.env.COMBAT_CLOCK_TABLE) console.log(row(result));
    assert.ok(result.fires > 40 && result.hits > 40, 'the fight fired and landed bolts');
    assert.ok(result.holdPct <= 2, `${hz} Hz: bolts held still on ${result.holdPct.toFixed(2)} % of frames`);
    // What is left is the fence's own playout servo bending its rate; ships bend with it.
    assert.ok(result.stepCv < 0.08, `${hz} Hz: head spacing varies by ${(result.stepCv * 100).toFixed(1)} %`);
    assert.ok(Math.abs(result.playerGap.mean) < 0.01 && result.playerGap.sd < 0.01,
      `${hz} Hz: the player's bolts ride the player's ship clock (${result.playerGap.mean} ms, sd ${result.playerGap.sd})`);
    assert.ok(Math.abs(result.otherGap.mean) < 0.01 && result.otherGap.sd < 0.01,
      `${hz} Hz: enemy bolts ride the fence presented clock (${result.otherGap.mean} ms, sd ${result.otherGap.sd})`);
    assert.equal(result.firesOffFrame, 0, `${hz} Hz: every muzzle cue fires the frame its bolt appears`);
    assert.equal(result.hitsOffFrame, 0, `${hz} Hz: every hit cue fires the frame its bolt is gone`);
    assert.equal(result.clockBackwards, 0, 'presented time never runs backwards');
  });
}

test('cue ticks follow the committed samples when the tick counter and sim clock disagree', () => {
  // Frozen keepalive ticks advance the tick counter without advancing sim time, so tick / 60 is
  // not sim time. Cues are timed against the ticks the history carries, never against time * 60.
  const result = measure(90, { tickOrigin: 9000, simOrigin: 20 });
  assert.ok(result.hits > 40);
  assert.equal(result.hitsOffFrame, 0);
  assert.equal(result.firesOffFrame, 0);
  assert.equal(result.undispatched <= 4, true, `cues are not left waiting (${result.undispatched})`);
});

test('a delivery silence long enough to re-seat the fence leaves the fight on its clocks afterwards', () => {
  // 2.6 s without a commit, then the backlog at once: the fence coasts, holds, and re-seats on
  // the newest pack. The combat view follows the re-seat instead of clamping to its old moment.
  const result = measure(90, { silence: [3, 5.6], measureFrom: 6.2 });
  assert.ok(result.hits > 10 && result.fires > 10);
  assert.ok(Math.abs(result.playerGap.mean) < 0.01 && result.playerGap.sd < 0.01,
    `player bolts stay on the one presented clock (${result.playerGap.mean} ms, sd ${result.playerGap.sd})`);
  assert.ok(Math.abs(result.otherGap.mean) < 0.01 && result.otherGap.sd < 0.01);
  assert.ok(result.holdPct <= 2);
  assert.equal(result.hitsOffFrame, 0);
  assert.ok(result.undispatched <= 4, `cues are not left waiting (${result.undispatched})`);
});

for (const [label, options] of [
  ['a 300 ms worker block', { block: [3, 0.3] }],
  ['a 700 ms worker block', { block: [3, 0.7] }],
  ['a 1500 ms worker block', { block: [3, 1.5] }],
  ['a 400 ms delivery burst', { silence: [3, 3.4] }],
  ['a 1200 ms delivery burst', { silence: [3, 4.2] }],
]) {
  test(`through ${label} no bolt hangs still while its clock is moving`, () => {
    for (const hz of [60, 144]) {
      const result = measure(hz, options);
      assert.equal(result.frozen, 0, `${hz} Hz: ${result.frozen} bolt frames stood still on a moving clock`);
      assert.equal(result.clockBackwards, 0);
      assert.ok(result.undispatched <= 4, `${hz} Hz: cues are not left waiting (${result.undispatched})`);
    }
  });
}

test('a pause holds the fight still and resume carries on without a hold or a rewind', () => {
  const result = measure(90, { pauseAt: [3, 3.6] });
  assert.equal(result.pausedMoves, 0, 'nothing moves while paused');
  assert.equal(result.clockBackwards, 0);
  assert.ok(result.holdPct <= 2, `bolts held still on ${result.holdPct.toFixed(2)} % of live frames`);
  assert.equal(result.hitsOffFrame, 0);
});
