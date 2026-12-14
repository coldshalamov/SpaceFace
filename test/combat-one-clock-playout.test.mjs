// Move one fight through the same demand clock, committed pair, combat rows
// and cue release as flight. A late worker can hold the whole picture. A bolt
// must never stall independently of its ship or dispatch a cue ahead of it.
//
// COMBAT_CLOCK_TABLE=1 prints the measured table.
import assert from 'node:assert/strict';
import test from 'node:test';

import { displayFixture } from './helpers/displaySample.mjs';
import { DisplayClock } from '../src/core/clock.js';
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
        // This fixture meets exactly after 41 steps. Round-off in shipX
        // must not schedule a spurious extra step past the contact.
        const gap = shipX(victim, t) - bolt.pos.x;
        const reached = bolt.ownerId === PLAYER ? gap <= 1e-9 : gap >= -1e-9;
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


function measure(hz, {
  seconds = 8, tickOrigin = 0, simOrigin = 0, pauseAt = null, silence = null, block = null,
  measureFrom = 1.5,
} = {}) {
  const fight = createFight({ tickOrigin, simOrigin });
  const { display: fence, publish } = displayFixture();
  const clock = new DisplayClock();
  const writer = createCombatDrawPacketWriter(null, { capacity: 256 });
  const fill = createProjectileDrawWriter();
  const view = createCommittedCombatFrameView();
  view.setTableFed(true);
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
  let completed = 0, delivered = 0, deliveredTime = simOrigin;
  let nextDeadline = DT, deliveredWallMs = 0, publishedMs = 0;
  const records = [];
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
    // Independent fixed deadlines. Silencing delivery only skips pictures.
    const blocked = block && wall >= block[0] && wall < block[0] + block[1];
    const silent = silence && wall >= silence[0] && wall < silence[1];
    if (paused || blocked) nextDeadline += frameDt;
    while (!paused && !blocked && nextDeadline <= wall) {
      publishedMs = WALL_ORIGIN_MS + nextDeadline * 1000;
      nextDeadline += DT;
      completed++;
      for (const event of fight.step()) {
        records.push({ ...event, sequence: ++sequence, gameplayCommit: fight.state.tick });
      }
      const { state } = fight;
      assert.ok(writer.write({
        schema: COMBAT_DRAW_PACKET_SCHEMA, epoch: 1, contentVersion: 1,
        scope: REPRESENTATIVE_COMBAT_SCOPE, admissionGeneration: 2, lifecycleGeneration: 0,
        adventureSceneRevision: 0, coverageTick: state.tick, gameplayCommit: state.tick,
        physicsCommit: state.tick, simTime: state.simTime, timeOrigin: WALL_ORIGIN_MS,
        monotonicMs: publishedMs - WALL_ORIGIN_MS, resolvedInputSequence: state.tick,
        outcomeSequence: sequence, playerId: PLAYER,
      }, columns => fill(state, columns)));
      assert.ok(writer.returnCredit(reader.acceptTransfer(writer.takeTransfer())));
    }
    if (!silent && delivered < completed) {
      delivered = completed;
      deliveredTime = fight.state.simTime;
      deliveredWallMs = publishedMs;
      const accepted = reader.read();
      assert.equal(view.applyAccepted(accepted, 2), true);
      feedCombatTable(view, accepted);
      if (records.length) consumer.accept({ epoch: 1, records });
      records.length = 0;
      const t = fight.state.simTime - simOrigin;
      const ship = id => ({ id, alive: true, type: 'ship', occupantGeneration: id,
        pos: { x: fight.shipX(id, t), y: 0, z: 0 } });
      publish([ship(PLAYER), ship(TARGET)], fight.state.simTime);
    }
    const time = paused ? lastPresented : clock.timeOf({
      valid: delivered > 0, wallStampMs: deliveredWallMs, simTime: deliveredTime,
    }, WALL_ORIGIN_MS + wall * 1000);
    if (delivered) {
      view.presentOnClock(time);
      fence.sample(time);
    }
    cover();
    // The drawn-clock seam between prepareFrame and the VFX update.
    if (view.presentOnClock(fence.presentedTimeS)) cover();

    if (!delivered) continue;
    const presented = fence.presentedTimeS;
    const lead = Number.isFinite(fence.leadTimeS) ? fence.leadTimeS : presented;
    if (presented < lastPresented - 1e-12 || lead < lastLead - 1e-12) stats.clockBackwards++;
    const presentedMoved = presented > lastPresented + 1e-9;
    const leadMoved = lead > lastLead + 1e-9;
    lastPresented = presented;
    lastLead = lead;
    const shipMoment = (id) => {
      const drawn = fence.presentedPose(id, pose);
      return drawn ? (drawn.x - (id === PLAYER ? 0 : RANGE)) / SHIP_VX : NaN;
    };
    const playerMoment = shipMoment(PLAYER);
    const targetMoment = shipMoment(TARGET);
    for (const bolt of view.projectiles.entities) {
      const shot = fight.shots.get(bolt.id);
      // The projectile presenter retains its last card at the exact point
      // of impact for that tick. Its flight ends as the hit cue plays.
      if (bolt.terminal) {
        assert.equal(bolt.pos.x, fight.shipX(shot.ownerId === PLAYER ? TARGET : PLAYER, shot.hitStep * DT));
        continue;
      }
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
    // An on-time worker at any refresh rate gives evenly spaced heads.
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

test('a long delivery silence leaves the fight on its clock afterwards', () => {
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
  ['a 400 ms delivery delay', { silence: [3, 3.4] }],
  ['a 1200 ms delivery delay', { silence: [3, 4.2] }],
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
