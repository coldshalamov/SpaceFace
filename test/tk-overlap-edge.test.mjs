// Delayed telekinesis release under an overlapping weaker finite boss beat:
// the worker pull gate must key on the open-ended pace holder (telekinesis
// 0.03 set), not on "no finite deadline exists" (the 0.35 / 600 ms boss hold
// in src/render/timeBeats.js). A stronger finite hold (0.001 hero stop) and a
// true pause (scale 0) still block the pull.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FixedStepClock, PacingRamp, SIM_DT, INSTANT_EDGE_PACING_BELOW } from '../src/core/clock.js';
import {
  createTimeEffects, hasOpenEndedTimeEffectAtOrBelow, nextTimeEffectDeadline,
  applyRemoteTimeEffectsSnapshot, readLocalTimeEffectsSnapshot,
} from '../src/core/timeEffects.js';

const TK_SOURCE = 'player:bullet-time';
const BOSS_SOURCE = 'beat:boss';
const HERO_SOURCE = 'beat:hero';

// The worker gate, composed from the same real primitives it calls:
// pace below the instant-edge threshold and an open-ended holder at/below pace.
function gatePasses(state, fx, pace = fx.getEffectiveScale()) {
  return pace < INSTANT_EDGE_PACING_BELOW && hasOpenEndedTimeEffectAtOrBelow(state, pace);
}

function pullAccumulator() {
  const clock = new FixedStepClock();
  clock.accumulator = 0.004;
  return clock;
}

test('weaker finite boss hold over telekinesis no longer delays the release pull', () => {
  const state = {};
  const fx = createTimeEffects(state);
  fx.holdFor(BOSS_SOURCE, { scale: 0.35, holdMs: 600, easeOutMs: 150 });
  fx.set(TK_SOURCE, { scale: 0.03, easeMs: 200, releaseEaseMs: 120 });
  assert.equal(fx.getEffectiveScale(), 0.03, 'telekinesis is the pace holder');
  assert.ok(Number.isFinite(nextTimeEffectDeadline(state)), 'the boss hold leaves a finite deadline (the old blocking condition)');
  assert.equal(gatePasses(state, fx), true, 'open-ended telekinesis at/below pace pulls despite the finite boss hold');
  const clock = pullAccumulator();
  clock.pullNextTick();
  assert.equal(clock.accumulator, SIM_DT, 'the edge is read this frame, not after the next 0.03x step');
});

test('a boss hold mirrored from presentation still does not block telekinesis', () => {
  const sim = {};
  const fx = createTimeEffects(sim);
  const main = {};
  const mainFx = createTimeEffects(main);
  mainFx.holdFor(BOSS_SOURCE, { scale: 0.35, holdMs: 600, easeOutMs: 150 });
  assert.ok(applyRemoteTimeEffectsSnapshot(sim, 'main', readLocalTimeEffectsSnapshot(main)));
  fx.set(TK_SOURCE, { scale: 0.03 });
  assert.equal(fx.getEffectiveScale(), 0.03);
  assert.equal(gatePasses(sim, fx), true);
});

test('telekinesis alone still pulls (previous behaviour preserved)', () => {
  const state = {};
  const fx = createTimeEffects(state);
  fx.set(TK_SOURCE, { scale: 0.03 });
  assert.equal(nextTimeEffectDeadline(state), Infinity);
  assert.equal(gatePasses(state, fx), true);
});

test('the gate holds while the telekinesis ease-in passes below the threshold', () => {
  const state = {};
  const fx = createTimeEffects(state);
  fx.set(TK_SOURCE, { scale: 0.03, easeMs: 200 });
  fx.holdFor(BOSS_SOURCE, { scale: 0.35, holdMs: 600 });
  const ramp = new PacingRamp(1);
  ramp.retarget(0.03, 200, 0);
  const pace = ramp.value(160);
  assert.ok(pace < INSTANT_EDGE_PACING_BELOW && pace > 0.03, `mid-ease pace ${pace}`);
  assert.equal(gatePasses(state, fx, pace), true, 'holder scale is at/below the eased pace');
});

test('an unrelated stronger finite hero hold is respected', () => {
  const state = {};
  const fx = createTimeEffects(state);
  fx.holdFor(HERO_SOURCE, { scale: 0.001, holdMs: 45, easeOutMs: 15 });
  assert.equal(gatePasses(state, fx), false, 'finite hero stop alone never pulls');
  fx.set(TK_SOURCE, { scale: 0.03 });
  assert.equal(fx.getEffectiveScale(), 0.001, 'the hero stop is stronger than telekinesis');
  assert.equal(gatePasses(state, fx, 0.05), false, 'respect the stronger hold even during ease-in');
  assert.equal(gatePasses(state, fx), false, 'telekinesis 0.03 is not at/below the 0.001 pace');
});

test('a true pause is respected', () => {
  const state = {};
  const fx = createTimeEffects(state);
  fx.set(TK_SOURCE, { scale: 0.03 });
  fx.set('menu:pause', { scale: 0 });
  assert.equal(fx.getEffectiveScale(), 0);
  assert.equal(gatePasses(state, fx), false, 'pace 0 never passes');
  assert.equal(hasOpenEndedTimeEffectAtOrBelow(state, 0), false, 'a scale-0 request is not a positive pace holder');
});

test('the boss beat alone does not pull', () => {
  const state = {};
  const fx = createTimeEffects(state);
  fx.holdFor(BOSS_SOURCE, { scale: 0.35, holdMs: 600, easeOutMs: 150 });
  assert.equal(fx.getEffectiveScale(), 0.35);
  assert.equal(gatePasses(state, fx), false, 'pace is above the instant-edge threshold and the hold is finite');
});
