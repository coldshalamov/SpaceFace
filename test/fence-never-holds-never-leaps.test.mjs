// ONE WORLD CLOCK — the picture coasts briefly, holds TOGETHER, and never leaps. A body cruising
// and turning at 195 wu/s through a worker silence of 100 / 300 / 700 / 1500 ms (the worker
// blocked: no sim time passes, the stream resumes where it stopped) and through a 400 ms delivery
// burst (the sim kept running, the backlog lands at once) is drawn the way the renderer draws it:
// fence pose plus the fence's correction blend.
// Contract (replaces ENGINE slice 1's one-second coast): the fence is the one extrapolation owner
// and coasts about 100 ms; a longer silence then HOLDS the presented clock, which every world layer
// takes its delta from, so ships, bolts, particles and trails stop and resume as one picture. The
// hold ends the frame the stream resumes, there is no per-frame jump beyond the body's own
// continuation by more than a few wu, and no re-seat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applySnapshotPoseToMesh, createSnapshotFence } from '../src/render/snapshotFence.js';

const ID = 7;
const DT = 1 / 60;
const SPEED = 195;
const FPS = 30;

function run({ silenceMs = 0, burstMs = 0 }) {
  const fence = createSnapshotFence({ capacity: 4 });
  const mesh = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, userData: {} };
  let sim = 0;
  let x = 0;
  let z = 0;
  let heading = 0;
  const pack = () => {
    const s = fence.beginPack(1, sim, 0);
    s.write(ID, 0, x, 0, z, 0, Math.sin(-heading / 2), 0, Math.cos(-heading / 2), 1, 1, 1, 1, 0);
    fence.commit();
  };
  const stepSim = () => {
    if (sim > 2.5) heading += 1.2 * DT;
    x += Math.cos(heading) * SPEED * DT;
    z += Math.sin(heading) * SPEED * DT;
    sim += DT;
  };
  const wdt = 1 / FPS;
  let wall = 0;
  let prev = null;
  let prevStep = null;
  let stillMs = 0;
  let maxStillMs = 0;
  let maxShock = 0;
  const scratch = {};
  for (let frame = 0; frame < FPS * 8; frame++) {
    wall += wdt;
    const inSilence = silenceMs > 0 && wall >= 3 && wall < 3 + silenceMs / 1000;
    const inBurst = burstMs > 0 && wall >= 3 && wall < 3 + burstMs / 1000;
    if (!inSilence) {
      for (let k = 0; k < 2; k++) stepSim();
      if (!inBurst) pack();
    }
    const alpha = fence.samplePresentationAlpha(wdt, 0, DT, 1, wdt);
    applySnapshotPoseToMesh(mesh, fence.latestSnapshot(), ID, { x: 0, z: 0 }, fence.previousSnapshot(), alpha);
    fence.beginBlendFrame();
    const drawn = fence.blendDrawnPose(ID, 0, mesh.position.x, mesh.position.z, mesh.rotation.y, scratch);
    if (prev) {
      const sx = drawn.x - prev[0];
      const sz = drawn.z - prev[1];
      if (prevStep && wall > 1.5) maxShock = Math.max(maxShock, Math.hypot(sx - prevStep[0], sz - prevStep[1]));
      if (Math.hypot(sx, sz) < 0.01) {
        stillMs += wdt * 1000;
        maxStillMs = Math.max(maxStillMs, stillMs);
      } else {
        stillMs = 0;
      }
      prevStep = [sx, sz];
    }
    prev = [drawn.x, drawn.z];
  }
  return { maxStillMs, maxShock, gapResets: fence.getPlayoutDiagnostics().gapResets };
}

test('a 100 ms worker silence is covered by the coast: nothing visibly holds', () => {
  const r = run({ silenceMs: 100 });
  assert.ok(r.maxStillMs < 70, `held ${r.maxStillMs} ms`);
  assert.ok(r.maxShock < 3, `worst per-frame jump beyond continuation ${r.maxShock.toFixed(2)} wu`);
  assert.equal(r.gapResets, 0);
});

for (const silenceMs of [300, 700, 1500]) {
  test(`a ${silenceMs} ms worker silence coasts ~100 ms, holds, and resumes at once: never a leap`, () => {
    const r = run({ silenceMs });
    // The hold is the silence minus the coast and the playout reserve, never longer than the silence.
    assert.ok(r.maxStillMs <= silenceMs - 150, `held ${r.maxStillMs} ms of a ${silenceMs} ms silence`);
    assert.ok(r.maxStillMs >= silenceMs - 320, `the world really held (${r.maxStillMs} ms), it did not invent a second of motion`);
    // One frame of cruise is 6.5 wu; a turning body's own frame-to-frame change is ~1.3 wu.
    assert.ok(r.maxShock < 3, `worst per-frame jump beyond continuation ${r.maxShock.toFixed(2)} wu`);
    assert.equal(r.gapResets, 0);
  });
}

test('a 400 ms delivery burst is caught up near 1x, not re-seated or leapt', () => {
  const r = run({ burstMs: 400 });
  assert.ok(r.maxStillMs <= 250, `held ${r.maxStillMs} ms`);
  // The burst's coast-to-truth offset heals exponentially (first heal frame is the largest);
  // bound it well under a one-frame re-seat (~60+ wu at this speed).
  assert.ok(r.maxShock < 4.5, `worst per-frame jump beyond continuation ${r.maxShock.toFixed(2)} wu`);
  assert.equal(r.gapResets, 0);
});

test('an 800 ms backlog is too deep to close near 1x: it re-seats once and the drawn pose heals, no teleport', () => {
  const r = run({ burstMs: 800 });
  assert.equal(r.gapResets, 1, 'the presented moment re-seats instead of replaying 0.8 s at 2x');
  // The body really is ~125 wu further on. The drawn pose keeps last frame's place and the
  // correction blend carries it there over a few frames (it snapped the whole way before).
  assert.ok(r.maxShock < 25, `worst per-frame jump beyond continuation ${r.maxShock.toFixed(2)} wu`);
});

// ENGINE slice 3 — the player's ship (the lead body) is drawn at the stream's estimated now, a
// whole playout delay ahead of the interpolated world. Through a silence it holds with the world
// (same coast bound) and never steps back or leaps.
test('the player and every other body are drawn at one presented moment', () => {
  const fence = createSnapshotFence({ capacity: 4 });
  const OTHER = 9;
  let sim = 0;
  const pack = () => {
    const s = fence.beginPack(2, sim, 0);
    s.write(ID, 0, SPEED * sim, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0);
    s.write(OTHER, 0, SPEED * sim, 0, 50, 0, 0, 0, 1, 1, 1, 1, 0);
    fence.commit();
  };
  const wdt = 1 / FPS;
  let prev = null;
  let maxStillMs = 0;
  let still = 0;
  for (let frame = 0; frame < FPS * 6; frame++) {
    const silent = frame >= FPS * 3 && frame < FPS * 3 + 45; // a 1500 ms worker silence
    if (!silent) { sim += 2 * DT; pack(); }
    fence.samplePresentationAlpha(wdt, 0, DT, 1, wdt);
    fence.beginBlendFrame();
    const me = fence.presentedRawPose(ID, {});
    const other = fence.presentedRawPose(OTHER, {});
    assert.equal(fence.leadTimeS, fence.presentedTimeS, 'combat and the player read the presented moment');
    assert.ok(Math.abs(me.x - other.x) < 1e-6,
      `player and enemy positions name the same moment (${me.x} vs ${other.x})`);
    const d = fence.blendDrawnPose(ID, 0, me.x, me.z, me.rot, {});
    if (prev !== null && frame > FPS) {
      if (d.x - prev < 0.01) { still += wdt * 1000; maxStillMs = Math.max(maxStillMs, still); } else still = 0;
      assert.ok(d.x - prev > -1e-6, `the player never steps back (frame ${frame})`);
    }
    prev = d.x;
  }
  assert.ok(maxStillMs <= 1500 - 150, `the player held ${maxStillMs} ms of a 1500 ms silence`);
});

test('correction blend healing is frozen when the presented clock does not advance', () => {
  const fence = createSnapshotFence({ capacity: 4 });
  const write = (sim, x) => {
    const s = fence.beginPack(1, sim, 0);
    s.write(ID, 0, x, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0);
    fence.commit();
  };
  write(0, 0);
  fence.samplePresentationAlpha(DT, 0, DT, 1, DT);
  fence.beginBlendFrame();
  let pose = fence.presentedRawPose(ID, {});
  fence.blendDrawnPose(ID, 0, pose.x, pose.z, pose.rot, {});
  // Simulate the previously drawn pose disagreeing with the history that arrives next:
  // the new pack's re-evaluation at the last drawn moment must become a correction offset.
  fence.blendDrawnPose(ID, 0, pose.x + 2, pose.z, pose.rot, {});

  write(DT, 0);
  fence.samplePresentationAlpha(DT, 0, DT, 1, DT);
  fence.beginBlendFrame();
  pose = fence.presentedRawPose(ID, {});
  fence.blendDrawnPose(ID, 0, pose.x, pose.z, pose.rot, {});
  const offset = fence.drawnOffset(ID);
  assert.ok(offset > 0, 'the new history created a correction offset');

  fence.samplePresentationAlpha(0, 0, DT, 1, 0);
  fence.beginBlendFrame();
  pose = fence.presentedRawPose(ID, {});
  fence.blendDrawnPose(ID, 0, pose.x, pose.z, pose.rot, {});
  assert.equal(fence.drawnOffset(ID), offset, 'zero presented dt means zero blend healing');
});
