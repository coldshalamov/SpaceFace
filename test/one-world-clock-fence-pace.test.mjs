// ONE WORLD CLOCK: the presented clock every world layer takes its delta from stays close to 1x.
// It coasts at most ~100 ms past the newest pack and then HOLDS (the whole world holds with it),
// it never fast-forwards a backlog at 2x, and a backlog it cannot close near 1x re-seats instead.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSnapshotFence,
  PRESENTATION_EXTRAPOLATION_S,
  PLAYOUT_CATCHUP_RATE_MAX,
  PLAYOUT_RESEAT_GAP_S,
  PLAYOUT_BACKLOG_RESEAT_S,
} from '../src/render/snapshotFence.js';
import { beginWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';

const DT = 1 / 60;
const PLAYER_ID = 1;

function pack(fence, tick, speedWu = 1) {
  const snapshot = fence.beginPack(1, tick * DT, 0);
  snapshot.write(PLAYER_ID, 0, tick * speedWu, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0);
  fence.commit();
}

function steadyFence(ticks = 240) {
  const fence = createSnapshotFence({ capacity: 4 });
  for (let tick = 0; tick <= ticks; tick++) {
    pack(fence, tick);
    fence.samplePresentationAlpha(DT, 0, DT, 1, DT);
  }
  return fence;
}

test('the pacing constants say what the world does', () => {
  assert.ok(PRESENTATION_EXTRAPOLATION_S <= 0.12, 'one extrapolation owner, capped near 100 ms');
  assert.ok(PLAYOUT_CATCHUP_RATE_MAX <= 1.25, 'no 2x replay of a backlog');
  assert.ok(PLAYOUT_RESEAT_GAP_S <= 0.5 && PLAYOUT_BACKLOG_RESEAT_S <= 0.5,
    'a backlog the capped servo cannot close quickly re-seats');
});

test('a worker silence coasts about 100 ms, then the presented clock holds', () => {
  const fence = steadyFence();
  const newest = 240 * DT;
  let last = fence.presentedTimeS;
  let heldFrames = 0;
  for (let frame = 0; frame < 90; frame++) {
    fence.samplePresentationAlpha(DT, 0, DT, 1, DT);
    const now = fence.presentedTimeS;
    assert.ok(now >= last, 'the clock never rewinds');
    assert.ok(now <= newest + PRESENTATION_EXTRAPOLATION_S + 1e-9, 'never more than the coast window past the newest pack');
    if (now === last) heldFrames++;
    last = now;
  }
  assert.ok(heldFrames >= 60, `the world holds for the rest of the silence (${heldFrames} held frames)`);
  assert.ok(last > newest, 'the coast is real');
});

test('after a stall the presented clock rejoins near 1x: no fast-forward burst', () => {
  const fence = steadyFence();
  // 0.3 s of silence, during which the worker kept simulating; then its packs arrive at once.
  for (let frame = 0; frame < 18; frame++) fence.samplePresentationAlpha(DT, 0, DT, 1, DT);
  for (let tick = 241; tick <= 258; tick++) pack(fence, tick);
  resetWorldFrame();
  let last = fence.presentedTimeS;
  beginWorldFrame({ wallDt: DT, presentedS: last });
  let fastest = 0;
  let tick = 258;
  for (let frame = 0; frame < 240; frame++) {
    pack(fence, ++tick);
    const resets = fence.gapResets;
    fence.samplePresentationAlpha(DT, 0, DT, 1, DT);
    const now = fence.presentedTimeS;
    const world = beginWorldFrame({ wallDt: DT, presentedS: now, jumped: fence.gapResets !== resets });
    // What every world layer integrates this frame, as a multiple of real time.
    fastest = Math.max(fastest, world.dt / DT);
    assert.ok(now >= last);
    last = now;
  }
  assert.ok(fastest <= PLAYOUT_CATCHUP_RATE_MAX * 1.1 + 1e-6,
    `world layers never advance faster than the capped catch-up (${fastest.toFixed(3)}x)`);
  assert.ok(tick * DT - last < 0.2, 'and the picture is back within its normal playout delay');
});

test('a backlog too deep to close near 1x re-seats, and the world frame does not integrate the leap', () => {
  const fence = steadyFence();
  const before = fence.gapResets;
  for (let frame = 0; frame < 60; frame++) fence.samplePresentationAlpha(DT, 0, DT, 1, DT);
  // A whole second of sim lands in one frame.
  for (let tick = 241; tick <= 300; tick++) pack(fence, tick);
  resetWorldFrame();
  beginWorldFrame({ wallDt: DT, presentedS: fence.presentedTimeS });
  fence.samplePresentationAlpha(DT, 0, DT, 1, DT);
  assert.equal(fence.gapResets, before + 1, 'the fence re-seats instead of replaying a second of history');
  const world = beginWorldFrame({ wallDt: DT, presentedS: fence.presentedTimeS, jumped: true });
  assert.equal(world.jumped, true);
  assert.ok(Math.abs(world.dt - DT) < 1e-9, 'particles, trails and plumes advance one frame, not one second');
  assert.ok(300 * DT - fence.presentedTimeS < 0.15, 'the presented moment is back at the newest pack minus its delay');
});
