// A multi-step present used to draw the stale previous pack: the render alpha is normalized to
// ONE sim tick (accumulator/fixedDt), but on any frame that completes k > 1 steps (missed vsync,
// long frame, present-first recovery) the previous pack sits k ticks behind the latest, so the
// one-tick alpha landed near the stale pose — the hull froze for a present, then snapped the whole
// span forward. The span-normalized blend is the contract under test: it must reduce to the legacy
// alpha for one-tick spans and spread catch-up motion across the real span otherwise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';

import {
  applySnapshotPoseToMesh,
  coastAlpha,
  createSnapshotFence,
  EXTRAPOLATION_DECAY_TAU_S,
  poseSpanAlpha,
  snapshotIndexOf,
} from '../src/render/snapshotFence.js';

const PLAYER_ID = 1;
const DT = 1 / 60;

function packOne(fence, { x, z = 0, yaw = 0, simTime = 0, poseEpoch = 0 }) {
  const snapshot = fence.beginPack(1, simTime, poseEpoch);
  snapshot.write(PLAYER_ID, 0, x, 0, z, 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2), 1, 1, 1, 0);
  fence.commit();
}

function meshStub() {
  return { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, userData: {} };
}

function twoPackFence(spanTicks, x0 = 0, x1 = 20) {
  const fence = createSnapshotFence({ capacity: 4 });
  packOne(fence, { x: x0, simTime: 0 });
  packOne(fence, { x: x1, simTime: spanTicks * DT });
  return fence;
}

test('turning across wrapped yaw draws the short turn in both the hull and its anchors', () => {
  for (const direction of [-1, 1]) {
    const fence = createSnapshotFence({ capacity: 4 });
    packOne(fence, { x: 0, yaw: direction * (Math.PI - 0.03) });
    packOne(fence, { x: 3, yaw: direction * (-Math.PI + 0.03), simTime: DT });
    fence.samplePresentationAlpha(DT, 0, DT);
    const mesh = meshStub();
    for (const fraction of [0.25, 0.5, 0.75, 1.25]) {
      const alpha = fence.resolvePresentedBracket(DT * fraction);
      applySnapshotPoseToMesh(mesh, fence.latestSnapshot(), PLAYER_ID, { x: 0, z: 0 },
        fence.previousSnapshot(), alpha);
      const anchor = fence.presentedPose(PLAYER_ID);
      // Past the newest pack the pose coasts (ENGINE slice 1): the effective fraction decays.
      const effective = fraction > 1 ? coastAlpha((fraction - 1) * DT, DT) : fraction;
      const expected = -direction * (Math.PI - 0.03 + 0.06 * effective);
      assert.ok(Math.abs(Math.sin(mesh.rotation.y - expected)) < 0.0001);
      assert.ok(Math.cos(mesh.rotation.y - expected) > 0.9999, `hull turned away at ${fraction}`);
      assert.equal(anchor.rot, mesh.rotation.y);
      assert.ok(Math.abs(mesh.position.x - 3 * effective) < 1e-9);
    }
  }
});

test('a one-tick span reduces to the legacy accumulator alpha', () => {
  const fence = twoPackFence(1);
  const latest = fence.latestSnapshot();
  const previous = fence.previousSnapshot();
  for (const acc of [0, 0.25 * DT, 0.5 * DT, 0.9 * DT]) {
    assert.ok(
      Math.abs(poseSpanAlpha(latest, previous, acc, DT, 0.42) - acc / DT) < 1e-12,
      `span=1 tick, acc=${acc}: must equal accumulator/fixedDt`,
    );
  }
});

test('a multi-step catch-up present no longer draws the stale previous pose', () => {
  // The ship moved 40 WU over two ticks (1200 WU/s — inside the fence's teleport guard);
  // the present after both steps must draw mid-span, not hold the previous pose (legacy
  // behavior with acc≈0) nor overshoot onto the latest.
  const fence = twoPackFence(2, 0, 40);
  const latest = fence.latestSnapshot();
  const previous = fence.previousSnapshot();
  const t = poseSpanAlpha(latest, previous, 0, DT, 0);
  assert.ok(Math.abs(t - 0.5) < 1e-12, `acc=0 across a 2-tick span must blend 0.5, got ${t}`);
  const mesh = meshStub();
  applySnapshotPoseToMesh(mesh, latest, PLAYER_ID, { x: 0, z: 0 }, previous, t);
  assert.ok(Math.abs(mesh.position.x - 20) < 1e-9, `hull mid-span at 20, got ${mesh.position.x}`);
});

test('the blended pose always lands at latest.simTime + accumulator - fixedDt', () => {
  // renderTime = prev.simTime + t*span must equal the moment one tick behind the newest
  // completed state, for every catch-up depth and accumulator phase.
  for (let spanTicks = 1; spanTicks <= 4; spanTicks++) {
    const fence = twoPackFence(spanTicks, 0, 100);
    const latest = fence.latestSnapshot();
    const previous = fence.previousSnapshot();
    // The live accumulator is always a sub-tick leftover after advance; sweep exactly that domain.
    for (let accTicks = 0; accTicks < 1; accTicks += 0.25) {
      const acc = accTicks * DT;
      const t = poseSpanAlpha(latest, previous, acc, DT, 0);
      const renderedT = previous.simTime + t * (latest.simTime - previous.simTime);
      const expectedT = latest.simTime + acc - DT;
      assert.ok(
        Math.abs(renderedT - expectedT) < 1e-9,
        `span=${spanTicks} acc=${acc}: rendered ${renderedT}, expected ${expectedT}`,
      );
    }
  }
});

test('degenerate spans fall back to the raw alpha', () => {
  const fence = twoPackFence(1);
  const latest = fence.latestSnapshot();
  // No predecessor (first pack, or across a pose epoch).
  assert.equal(poseSpanAlpha(latest, null, 0.5 * DT, DT, 0.42), 0.42);
  assert.equal(poseSpanAlpha(null, latest, 0.5 * DT, DT, 0.42), 0.42);
  // Same stamp twice (a repack with no completed tick between) has no blend geometry.
  assert.equal(poseSpanAlpha(latest, latest, 0.5 * DT, DT, 0.42), 0.42);
  // A caller without a usable fixed dt cannot normalize anything.
  const previous = fence.previousSnapshot();
  assert.equal(poseSpanAlpha(latest, previous, 0.5 * DT, NaN, 0.42), 0.42);
  assert.equal(poseSpanAlpha(latest, previous, 0.5 * DT, 0, 0.42), 0.42);
});

test('the blend parameter stays inside [0, 1] for hostile inputs', () => {
  const fence = twoPackFence(4);
  const latest = fence.latestSnapshot();
  const previous = fence.previousSnapshot();
  for (const [acc, dt] of [[-1, DT], [10, DT], [0.5 * DT, 1e-9], [0.5 * DT, -DT]]) {
    const t = poseSpanAlpha(latest, previous, acc, dt, 0.5);
    assert.ok(t >= 0 && t <= 1, `acc=${acc} dt=${dt}: ${t} out of range`);
    assert.ok(Number.isFinite(t));
  }
});

test('a spawned entity absent from the previous pack draws at its latest pose', () => {
  // poseSpanAlpha only gates the blend parameter; entities the previous pack never saw must
  // still resolve exactly at the latest pose (applySnapshotPoseToMesh fails closed to latest).
  const fence = twoPackFence(2, 0, 500);
  const mesh = meshStub();
  applySnapshotPoseToMesh(
    mesh,
    fence.latestSnapshot(),
    PLAYER_ID + 7,
    { x: 0, z: 0 },
    fence.previousSnapshot(),
    0.5,
  );
  assert.equal(mesh.position.x, 0, 'unknown ids pose nothing rather than guessing');
  assert.equal(snapshotIndexOf(fence.latestSnapshot(), PLAYER_ID + 7), -1);
});

test('delayed worker replies never replay a forward-moving hull backwards', async () => {
  const posts = [];
  let receive;
  const state = { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1, ui: { screenStack: [] } };
  const lane = createSimLaneRuntime({
    state, registry: {}, flags: { lane: 'worker', warnings: [], sab: false },
    channelFactory: () => ({
      post: (message) => posts.push(message),
      onMessage: (handler) => { receive = handler; },
      terminate() {},
    }),
  });
  try {
    // The lean worker answers with ring records plus one durable message; the harness is that side.
    const lean = createLeanWorkerHarness({ init: posts[0], host: null });
    receive({ kind: 'ready', seq: posts[0].seq, leanTransport: lean.ready });
    await lane.readyPromise;
    lane.runner.stepOnce();
    lean.publish({ tick: 1, stateTick: 1, simTime: DT, commandSequence: 0 }, { deliver: receive });
    pumpLane(lane);
    lane.runner.consumeLatestCompletedTick({});
    const fence = twoPackFence(1, 0, 210 * DT);
    const mesh = meshStub();
    const drawn = [];
    // Three 25 fps frames pass before another worker reply arrives. The old blend
    // drew x=1.4, 2.8, 0.7 as the accumulator wrapped under the unchanged pack.
    for (let i = 0; i < 3; i++) {
      lane.runner.advance(0.04, 1);
      assert.equal(lane.runner.consumeLatestCompletedTick({}), 0);
      const alpha = fence.samplePresentationAlpha(0.04, state.accumulator, DT, lane.runner.interpolationAlpha());
      applySnapshotPoseToMesh(mesh, fence.latestSnapshot(), PLAYER_ID, { x: 0, z: 0 }, fence.previousSnapshot(), alpha);
      drawn.push(mesh.position.x);
    }
    assert.ok(drawn[1] > drawn[0], 'the pending hull continues toward its completed pose');
    assert.ok(drawn[2] >= drawn[1], `the pending hull must not rewind: ${drawn}`);
    // Bounded extrapolation: silence may carry the hull at most 100 ms of its own velocity
    // (210 WU per sim second) past the completed pose, then it holds.
    assert.ok(drawn.every((x) => x <= 210 * (DT + 0.1) + 1e-6), `extrapolation is bounded: ${drawn}`);
    assert.ok(drawn[2] > 210 * DT + 1e-6, 'worker silence extrapolates instead of freezing the hull');
    packOne(fence, { x: 210 * 5 * DT, simTime: 5 * DT });
    const alpha = fence.samplePresentationAlpha(0.04, state.accumulator, DT);
    applySnapshotPoseToMesh(mesh, fence.latestSnapshot(), PLAYER_ID, { x: 0, z: 0 }, fence.previousSnapshot(), alpha);
    assert.ok(mesh.position.x > drawn.at(-1), 'a completed catch-up pack resumes forward motion');
  } finally {
    lane.close();
  }
});

test('the presentation clock respects pause, pose epochs, and a restarted simulation', () => {
  const fence = twoPackFence(1, 0, 10);
  const alpha = fence.samplePresentationAlpha(0.01, 0.5 * DT, DT);
  assert.equal(fence.samplePresentationAlpha(0, 0.5 * DT, DT), alpha, 'pause holds the drawn moment');
  packOne(fence, { x: -1000, simTime: 20, poseEpoch: 1 });
  assert.equal(fence.samplePresentationAlpha(0.02, 0, DT), 1, 'a teleport starts a new pose stream without blending sectors');
  // A restarted simulation rewinds the pack clock. E1 playout: the presented moment
  // re-seats at (newest − playoutDelay), clamped to the oldest history — inside the new
  // stream, finite, never blending the pre-restart packs — and then advances monotonically.
  packOne(fence, { x: 0, simTime: 0, poseEpoch: 1 });
  packOne(fence, { x: 10, simTime: DT, poseEpoch: 1 });
  const restarted = fence.samplePresentationAlpha(0.01, 0.5 * DT, DT);
  assert.equal(restarted, 0,
    'the rewind snaps to the delayed target, which is behind the oldest new-stream pack');
  const again = fence.samplePresentationAlpha(0.01, 0.5 * DT, DT);
  assert.equal(again, 0, 'the clamped clock still serves the oldest new-stream pack — never the old stream');
  assert.ok(fence.latestSnapshot().simTime <= DT,
    'the served pack belongs to the restarted simulation');
  let advanced = again;
  for (let i = 0; i < 8; i++) advanced = fence.samplePresentationAlpha(0.01, 0.5 * DT, DT);
  assert.ok(advanced > 0 && Number.isFinite(advanced),
    `once the clock passes the oldest pack it advances inside the new stream: ${advanced}`);
  assert.ok(fence.latestSnapshot().simTime <= DT,
    'the newer served pack still belongs to the restarted simulation');
  assert.ok(fence.previousSnapshot().simTime <= fence.latestSnapshot().simTime,
    'the served pair is ordered older -> newer after the restart');
});

test('worker silence keeps motion continuous, bounded, and eases back without rewinding', () => {
  const fence = createSnapshotFence({ capacity: 4 });
  packOne(fence, { x: 0, simTime: 0 });
  packOne(fence, { x: 100, simTime: 0.5 }); // 200 WU / sim second
  const mesh = meshStub();
  const xs = [];
  const frame = (elapsed) => {
    const a = fence.samplePresentationAlpha(elapsed, 0.2 * DT, DT);
    applySnapshotPoseToMesh(mesh, fence.latestSnapshot(), PLAYER_ID, { x: 0, z: 0 }, fence.previousSnapshot(), a);
    xs.push(mesh.position.x);
  };
  frame(0.016);
  for (let i = 0; i < 20; i++) frame(0.016); // 320 ms of silence
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] >= xs[i - 1] - 1e-9, `no rewind: ${xs}`);
  // ENGINE slice 1: past the newest sample the hull COASTS — its pair velocity decays with
  // EXTRAPOLATION_DECAY_TAU_S, so however long the silence, it never runs past tau of velocity.
  assert.ok(xs.at(-1) <= 100 + 200 * EXTRAPOLATION_DECAY_TAU_S + 1e-6, 'never beyond tau of velocity');
  assert.ok(xs.at(-1) > 100, 'ran past the completed pose');
  // A real reply lands that is BEHIND the extrapolated pose. E1's contract is no rewind: the
  // presented clock re-seats smoothly and the hull never steps backwards, even by a fraction
  // of a world unit (the old assertion allowed 0.5 wu, which hid a real backward blend).
  const before = xs.at(-1);
  packOne(fence, { x: 103.3, simTime: 0.5 + DT });
  for (let i = 0; i < 6; i++) frame(0.016);
  for (let i = xs.length - 6; i < xs.length; i++) {
    assert.ok(xs[i] >= before - 1e-9, `no backward pose step: ${xs.slice(-6)}`);
  }
  for (let i = xs.length - 5; i < xs.length; i++) {
    assert.ok(xs[i] >= xs[i - 1] - 1e-9, `the re-seat is monotone: ${xs.slice(-6)}`);
  }
});

test('teleport-sized hops are never extrapolated', () => {
  const fence = createSnapshotFence({ capacity: 4 });
  packOne(fence, { x: 0, simTime: 0 });
  packOne(fence, { x: 5000, simTime: DT });
  const mesh = meshStub();
  applySnapshotPoseToMesh(mesh, fence.latestSnapshot(), PLAYER_ID, { x: 0, z: 0 }, fence.previousSnapshot(), 7);
  assert.equal(mesh.position.x, 5000);
});
