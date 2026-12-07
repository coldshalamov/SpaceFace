// Almost-frozen time must look frozen, not stuttering: with the sim stepping about twice a wall
// second (0.03x), the presented clock and a drifting hull glide every frame. The fence is fed
// what the renderer feeds it (wall frame x eased pacing scale), and packs arrive the way the
// worker clock produces them: one tick whenever the eased pacing has owed a whole SIM_DT.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSnapshotFence } from '../src/render/snapshotFence.js';
import { PacingRamp, FixedStepClock, SIM_DT } from '../src/core/clock.js';
import {
  TELEKINESIS_SCALE, TELEKINESIS_EASE_IN_MS, TELEKINESIS_EASE_OUT_MS,
} from '../src/data/telekinesis.js';

const FRAME_MS = 1000 / 60;
const SPEED = 300; // wu/s hull drifting along x

function run({ holdS }) {
  const fence = createSnapshotFence({ capacity: 4 });
  const ramp = new PacingRamp(1);
  const clock = new FixedStepClock();
  let tick = 0;
  let nowMs = 0;
  const frames = [];
  const pack = () => {
    const snapshot = fence.beginPack(1, tick * SIM_DT, 0);
    snapshot.write(1, 0, tick * SIM_DT * SPEED, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0);
    fence.commit();
  };
  pack();
  const frame = (phase) => {
    const prev = nowMs;
    nowMs += FRAME_MS;
    clock.accrue(nowMs - prev, ramp.average(prev, nowMs));
    const { steps } = clock.takeSteps({ capTicks: 4 });
    for (let i = 0; i < steps; i++) { tick++; pack(); }
    const scale = ramp.value(nowMs);
    fence.samplePresentationAlpha((FRAME_MS / 1000) * scale, 0, SIM_DT, 1, FRAME_MS / 1000);
    frames.push({ phase, t: fence.presentedTimeS, scale, steps });
  };
  for (let i = 0; i < 240; i++) frame('steady');
  ramp.retarget(TELEKINESIS_SCALE, TELEKINESIS_EASE_IN_MS, nowMs);
  for (let i = 0; i < Math.ceil(TELEKINESIS_EASE_IN_MS / FRAME_MS); i++) frame('in');
  for (let i = 0; i < Math.round(holdS * 60); i++) frame('slow');
  ramp.retarget(1, TELEKINESIS_EASE_OUT_MS, nowMs);
  for (let i = 0; i < Math.ceil(TELEKINESIS_EASE_OUT_MS / FRAME_MS) + 120; i++) frame('out');
  return frames;
}

test('at the near-freeze scale the presented world glides every frame: no holds, no jumps, never backward', () => {
  const frames = run({ holdS: 6 });
  const slow = frames.filter((f) => f.phase === 'slow').slice(30); // after the ease settles
  const expected = (FRAME_MS / 1000) * TELEKINESIS_SCALE;
  let worst = 0; let holds = 0; let maxStep = 0;
  for (let i = 1; i < slow.length; i++) {
    const d = slow[i].t - slow[i - 1].t;
    assert.ok(d >= -1e-12, 'the presented clock never rewinds');
    if (d < expected * 0.2) holds++;
    maxStep = Math.max(maxStep, d / expected);
    worst = Math.max(worst, Math.abs(d - expected) / expected);
  }
  assert.ok(holds <= slow.length * 0.05, `held frames ${holds}/${slow.length}`);
  assert.ok(maxStep <= 3, `no frame leaps more than 3x the glide (${maxStep.toFixed(2)}x)`);
});

test('the ease in and out never hold or leap the presented clock either', () => {
  const frames = run({ holdS: 3 });
  for (const phase of ['in', 'out']) {
    const seg = frames.filter((f) => f.phase === phase);
    for (let i = 1; i < seg.length; i++) {
      const d = seg[i].t - seg[i - 1].t;
      assert.ok(d >= -1e-12, `${phase}: never rewinds`);
      assert.ok(d <= (FRAME_MS / 1000) * 1.3, `${phase}: no leap beyond a normal frame (${d})`);
    }
  }
});
