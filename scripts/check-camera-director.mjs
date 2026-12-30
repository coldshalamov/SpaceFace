// CAMERA-FOCUS-SEPARATION (Lane 4, 2026-07-27): a hostile Flyby Focus lease no longer takes the
// camera. It used to switch the director into FOCUS_PAIR for its authored three seconds, which was
// the nausea source and fought the 60-degree top-down readability the camera exists for.
//
// Every assertion in this file that used to read `mode === FOCUS_PAIR` under a hostile lease has
// been re-expressed, not weakened:
//   * the pair-composition geometry (ease, fit search, threat context, prediction, overflow
//     reporting, frame-rate invariance, recovery) is identical code and is now driven through
//     TETHER_PAIR, which is the pair mode a hostile contact can still legitimately reach;
//   * the removed behaviour is encoded positively below as "a live hostile lease leaves the
//     director output bit-identical to no lease at all", with a combat-tether positive control so
//     the new assertions cannot pass by inspecting an inert fixture;
//   * FOCUS_PAIR survives only for the explicitly flagged onboarding trainer, and that is asserted
//     in both directions.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  CAMERA_DIRECTOR_EASE_S,
  CAMERA_DIRECTOR_ENGINE_MAX_ZOOM,
  CAMERA_DIRECTOR_FOCUS_SAFE_NDC,
  CAMERA_DIRECTOR_MAX_ZOOM,
  CAMERA_DIRECTOR_MIN_ZOOM,
  CAMERA_DIRECTOR_SAFE_NDC,
  CameraDirectorMode,
  createCameraDirector,
} from '../src/render/cameraDirector.js';
import { clampFocusToCentralView } from '../src/render/cameraFraming.js';
import { createChaseCamera } from '../src/render/camera.js';
import { createTimeEffects } from '../src/core/timeEffects.js';

const FOV = 50;
const ASPECT = 16 / 9;
const TILT = 60;

function entity(id, x, z, radius = 6, extra = {}) {
  return {
    id,
    type: 'ship',
    alive: true,
    hull: 100,
    pos: { x, z },
    radius,
    data: { encounter: { id: 'camera-director-check-hostile' } },
    ...extra,
  };
}

function stateFor(player, others = [], options = {}) {
  return {
    playerId: player.id,
    entities: new Map([player, ...others].map((item) => [item.id, item])),
    player: {
      targetId: options.targetId ?? null,
      flybyFocus: {
        active: !!options.focusActive,
        targetId: options.focusTargetId ?? null,
      },
      tether: {
        active: !!options.tetherActive,
        targetId: options.tetherTargetId ?? null,
      },
    },
  };
}

function view(overrides = {}) {
  return {
    followX: 0,
    followZ: 0,
    followZoom: 72,
    fov: FOV,
    aspect: ASPECT,
    tiltDeg: TILT,
    ...overrides,
  };
}

function assertCameraConsumesComposition(state, camera, label) {
  const frame = camera.composition();
  const cam = camera.obj;
  const focus = state.camera.focus;
  const effectiveZoom = Math.hypot(
    cam.position.x - focus.x,
    cam.position.y,
    cam.position.z - focus.z,
  );
  const direction = cam.getWorldDirection(cam.position.clone().set(0, 0, 0));
  const groundT = -cam.position.y / direction.y;
  const lookX = cam.position.x + direction.x * groundT;
  const lookZ = cam.position.z + direction.z * groundT;

  assert.ok(Math.abs(focus.x - frame.focusX) < 1e-9, `${label}: applied target X consumes director output`);
  assert.ok(Math.abs(focus.z - frame.focusZ) < 1e-9, `${label}: applied target Z consumes director output`);
  assert.ok(Math.abs(effectiveZoom - frame.zoom) < 1e-9, `${label}: Three.js position consumes director zoom`);
  assert.ok(Math.abs(lookX - frame.focusX) < 1e-8, `${label}: Three.js quaternion targets director X`);
  assert.ok(Math.abs(lookZ - frame.focusZ) < 1e-8, `${label}: Three.js quaternion targets director Z`);
}

function projectedBounds(item, frame) {
  const tilt = TILT * Math.PI / 180;
  const tanHalf = Math.tan(FOV * Math.PI / 360);
  const dx = item.pos.x - frame.focusX;
  const dz = item.pos.z - frame.focusZ;
  // A sphere may extend toward the camera in both ground-Z and world-Y. Using a full radius for
  // camera-depth and camera-vertical support keeps the proof conservative for real ship bounds.
  const nearestDepth = frame.zoom - (Math.cos(tilt) * Math.abs(dz) + item.radius);
  return {
    x: (Math.abs(dx) + item.radius) / (nearestDepth * tanHalf * ASPECT),
    y: (Math.sin(tilt) * Math.abs(dz) + item.radius) / (nearestDepth * tanHalf),
  };
}

function runFor(director, seconds, dt, state, player, cameraView = view()) {
  let frame = null;
  for (let elapsed = 0; elapsed < seconds - 1e-12; elapsed += dt) {
    frame = director.step(Math.min(dt, seconds - elapsed), state, player, cameraView);
  }
  return frame;
}

assert.equal(CAMERA_DIRECTOR_MIN_ZOOM, 58, 'pair camera minimum is locked to 58');
assert.equal(CAMERA_DIRECTOR_MAX_ZOOM, 180, 'pair camera preferred maximum is locked to 180');
assert.equal(CAMERA_DIRECTOR_SAFE_NDC, 0.8, 'standard pair threat context uses 10 percent margins (NDC +/-0.80)');
assert.equal(CAMERA_DIRECTOR_FOCUS_SAFE_NDC, CAMERA_DIRECTOR_SAFE_NDC,
  'Focus uses the authored 10 percent functional safe frame');
assert.equal(CAMERA_DIRECTOR_EASE_S, 0.35, 'composition ease is locked to 0.35 seconds');

const player = entity(1, 0, 0, 7, { team: 0 });
const exact = entity(9, 150, 0, 8, { team: 1 });
const nearer = entity(2, 25, 0, 6, { team: 1 });
const pairState = stateFor(player, [nearer, exact], {
  targetId: exact.id,
  tetherActive: true,
  tetherTargetId: exact.id,
});
const director = createCameraDirector();
const first = director.step(1 / 60, pairState, player, view());
assert.equal(first.mode, CameraDirectorMode.TETHER_PAIR, 'combat massline enters exact two-ship composition');
assert.equal(first.targetId, exact.id, 'the attached hostile beats a nearer hostile for pair authority');
assert.equal(first.overflow, false, '150-unit pair fits inside the zoom ceiling');
assert.ok(first.zoom > 72 && first.zoom < first.requiredZoom,
  'first pair frame advances one authored ease step instead of snapping to the final fit');
assert.ok(first.zoom >= CAMERA_DIRECTOR_MIN_ZOOM && first.zoom <= CAMERA_DIRECTOR_ENGINE_MAX_ZOOM,
  'lateral pair stays inside legal chase zoom (preferred band may yield to the pair context margin)');
assert.equal(first.preferredBandExceeded, first.zoom > CAMERA_DIRECTOR_MAX_ZOOM + 1e-9,
  'preferred-band flag matches actual zoom vs 180');

const settledPair = runFor(director, CAMERA_DIRECTOR_EASE_S, 1 / 60, pairState, player);
for (const item of [player, exact]) {
  const bounds = projectedBounds(item, settledPair);
  assert.ok(bounds.x <= CAMERA_DIRECTOR_FOCUS_SAFE_NDC + 1e-9, `${item.id} horizontal bounds remain in the pair safe frame`);
  assert.ok(bounds.y <= CAMERA_DIRECTOR_FOCUS_SAFE_NDC + 1e-9, `${item.id} vertical bounds remain in the pair safe frame`);
}

for (let i = 0; i < 16; i++) {
  const angle = i * Math.PI * 2 / 16;
  const sweepTarget = entity(200 + i, Math.cos(angle) * 150, Math.sin(angle) * 150, 8);
  const sweepState = stateFor(player, [sweepTarget], {
    targetId: sweepTarget.id,
    tetherActive: true,
    tetherTargetId: sweepTarget.id,
  });
  const sweepFrame = runFor(createCameraDirector(), CAMERA_DIRECTOR_EASE_S, 1 / 60, sweepState, player, view());
  assert.equal(sweepFrame.overflow, sweepFrame.requiredZoom > CAMERA_DIRECTOR_MAX_ZOOM + 1e-9,
    `150-unit acquisition azimuth ${i} reports authored-envelope overflow truthfully`);
  assert.ok(sweepFrame.zoom >= CAMERA_DIRECTOR_MIN_ZOOM && sweepFrame.zoom <= CAMERA_DIRECTOR_ENGINE_MAX_ZOOM,
    `150-unit acquisition azimuth ${i} stays inside legal chase zoom`);
  for (const item of [player, sweepTarget]) {
    const bounds = projectedBounds(item, sweepFrame);
    assert.ok(bounds.x <= CAMERA_DIRECTOR_FOCUS_SAFE_NDC + 1e-9,
      `azimuth ${i} entity ${item.id} horizontal bounds remain in the pair safe frame`);
    assert.ok(bounds.y <= CAMERA_DIRECTOR_FOCUS_SAFE_NDC + 1e-9,
      `azimuth ${i} entity ${item.id} vertical bounds remain in the pair safe frame`);
  }
  assert.equal(sweepFrame.preferredBandExceeded, sweepFrame.zoom > CAMERA_DIRECTOR_MAX_ZOOM + 1e-9,
    `azimuth ${i} truthfully reports preferred-band use`);
}

const sameFrame = director.step(1 / 60, pairState, player, view());
assert.equal(sameFrame, first, 'render hot path reuses one output object');

const stateBefore = JSON.stringify(pairState.player);
director.step(1 / 60, pairState, player, view());
assert.equal(JSON.stringify(pairState.player), stateBefore, 'director never writes gameplay or sim state');

const fine = createCameraDirector();
const coarse = createCameraDirector();
const fineFrame = runFor(fine, 0.2, 1 / 60, pairState, player);
const coarseFrame = runFor(coarse, 0.2, 0.05, pairState, player);
assert.ok(Math.abs(fineFrame.focusX - coarseFrame.focusX) < 1e-9, 'focus ease is frame-rate independent');
assert.ok(Math.abs(fineFrame.focusZ - coarseFrame.focusZ) < 1e-9, 'focus Z ease is frame-rate independent');
assert.ok(Math.abs(fineFrame.zoom - coarseFrame.zoom) < 1e-9, 'fit-preserving zoom ease is frame-rate independent');

const reduced = createCameraDirector();
const standard = createCameraDirector();
const reducedFrame = runFor(reduced, 0.2, 1 / 60, pairState, player, view());
const standardFrame = runFor(standard, 0.2, 1 / 60, pairState, player, view());
assert.deepEqual(
  { x: reducedFrame.focusX, z: reducedFrame.focusZ, zoom: reducedFrame.zoom, overflow: reducedFrame.overflow },
  { x: standardFrame.focusX, z: standardFrame.focusZ, zoom: standardFrame.zoom, overflow: standardFrame.overflow },
  'reduced motion preserves identical functional geometry',
);

// A fast crossing pass needs composition lead, not merely a midpoint of stale/current positions.
// The lead is a bounded corridor: current player + target remain framed while the immediate crossing
// path is also visible. Bullet time scales the screen-space horizon down because sim motion is slower.
const crossingPlayer = entity(601, 0, 0, 7, { team: 0, vel: { x: 100, z: 0 } });
const crossingTarget = entity(602, 120, 0, 8, { team: 1, vel: { x: 0, z: 120 } });
const crossingState = stateFor(crossingPlayer, [crossingTarget], {
  targetId: crossingTarget.id,
  tetherActive: true,
  tetherTargetId: crossingTarget.id,
});
createTimeEffects(crossingState);
const crossingFrame = runFor(createCameraDirector(), CAMERA_DIRECTOR_EASE_S, 1 / 60,
  crossingState, crossingPlayer);
assert.equal(crossingFrame.mode, CameraDirectorMode.TETHER_PAIR);
assert.ok(crossingFrame.predictiveHorizonS > 0, 'pair framing exposes a positive predictive horizon');
assert.ok(crossingFrame.predictiveLeadZ > 10,
  `crossing target leads composition into its path (leadZ=${crossingFrame.predictiveLeadZ})`);
for (const item of [crossingPlayer, crossingTarget]) {
  const bounds = projectedBounds(item, crossingFrame);
  assert.ok(bounds.x <= CAMERA_DIRECTOR_FOCUS_SAFE_NDC + 1e-9, `${item.id} current X remains framed during lead`);
  assert.ok(bounds.y <= CAMERA_DIRECTOR_FOCUS_SAFE_NDC + 1e-9, `${item.id} current Y remains framed during lead`);
}
const predictedTarget = {
  ...crossingTarget,
  pos: {
    x: crossingTarget.pos.x + crossingTarget.vel.x * crossingFrame.predictiveHorizonS,
    z: crossingTarget.pos.z + crossingTarget.vel.z * crossingFrame.predictiveHorizonS,
  },
};
const predictedBounds = projectedBounds(predictedTarget, crossingFrame);
assert.ok(predictedBounds.x <= CAMERA_DIRECTOR_FOCUS_SAFE_NDC + 1e-9,
  'predicted crossing target X stays inside the Focus safe frame');
assert.ok(predictedBounds.y <= CAMERA_DIRECTOR_FOCUS_SAFE_NDC + 1e-9,
  'predicted crossing target Y stays inside the Focus safe frame');

const bulletCrossingState = stateFor(crossingPlayer, [crossingTarget], {
  targetId: crossingTarget.id,
  tetherActive: true,
  tetherTargetId: crossingTarget.id,
});
createTimeEffects(bulletCrossingState).set('camera-director-check:bullet-time', { scale: 0.35 });
const bulletCrossingFrame = runFor(createCameraDirector(), CAMERA_DIRECTOR_EASE_S, 1 / 60,
  bulletCrossingState, crossingPlayer, { ...view(), worldRate: 0.35 });
assert.ok(bulletCrossingFrame.predictiveHorizonS < crossingFrame.predictiveHorizonS,
  'bullet time shortens the real-screen predictive horizon');
assert.ok(bulletCrossingFrame.predictiveLeadZ > 0
  && bulletCrossingFrame.predictiveLeadZ < crossingFrame.predictiveLeadZ,
  'bullet time retains useful lead without over-leading slowed motion');

const refreshFrames = [60, 144, 240].map((hz) => runFor(
  createCameraDirector(), CAMERA_DIRECTOR_EASE_S, 1 / hz,
  crossingState, crossingPlayer,
));
for (const frame of refreshFrames.slice(1)) {
  assert.ok(Math.abs(frame.focusX - refreshFrames[0].focusX) < 1e-9,
    'predictive pair X is invariant at 60/144/240 Hz');
  assert.ok(Math.abs(frame.focusZ - refreshFrames[0].focusZ) < 1e-9,
    'predictive pair Z is invariant at 60/144/240 Hz');
  assert.ok(Math.abs(frame.zoom - refreshFrames[0].zoom) < 1e-9,
    'predictive pair zoom is invariant at 60/144/240 Hz');
}

// ---------------------------------------------------------------------------
// CAMERA-FOCUS-SEPARATION: a hostile Flyby Focus lease is a gameplay lease, not a camera event.
// This replaces the five FOCUS_PAIR-under-hostile-lease assertions that used to live here. It is
// strictly stronger than a mode check: the whole director output must be bit-identical to the same
// frame with no lease at all, and a combat-tether control proves the fixture is not simply inert.
// ---------------------------------------------------------------------------
const leaseView = view({ followX: 5, followZ: 3, followZoom: 70 });
const leaseOnlyState = stateFor(player, [nearer, exact], {
  targetId: exact.id,
  focusActive: true,
  focusTargetId: exact.id,
});
const noLeaseState = stateFor(player, [nearer, exact], { targetId: exact.id });
const leaseOnly = createCameraDirector();
const noLease = createCameraDirector();
leaseOnly.syncFollow(5, 3, 70);
noLease.syncFollow(5, 3, 70);
const leaseFrame = runFor(leaseOnly, 0.5, 1 / 60, leaseOnlyState, player, leaseView);
const noLeaseFrame = runFor(noLease, 0.5, 1 / 60, noLeaseState, player, leaseView);
assert.equal(leaseFrame.mode, CameraDirectorMode.FOLLOW, 'a live hostile Focus lease does not enter a pair mode');
assert.equal(leaseFrame.targetId, null, 'a live hostile Focus lease claims no camera pair target');
assert.equal(leaseFrame.focusX, 5, 'a live hostile Focus lease does not pan the camera off the follow point');
assert.equal(leaseFrame.focusZ, 3, 'a live hostile Focus lease does not pan the camera laterally');
assert.equal(leaseFrame.zoom, 70, 'a live hostile Focus lease does not pump the zoom');
assert.deepEqual({ ...leaseFrame }, { ...noLeaseFrame },
  'the whole director output under a hostile Focus lease is identical to no lease at all');

const leaseTetherState = stateFor(player, [nearer, exact], {
  targetId: exact.id,
  focusActive: true,
  focusTargetId: exact.id,
  tetherActive: true,
  tetherTargetId: exact.id,
});
const tetherOnlyState = stateFor(player, [nearer, exact], {
  targetId: exact.id,
  tetherActive: true,
  tetherTargetId: exact.id,
});
const leaseTether = createCameraDirector();
const tetherOnly = createCameraDirector();
leaseTether.syncFollow(5, 3, 70);
tetherOnly.syncFollow(5, 3, 70);
const leaseTetherFrame = runFor(leaseTether, 0.5, 1 / 60, leaseTetherState, player, leaseView);
const tetherOnlyFrame = runFor(tetherOnly, 0.5, 1 / 60, tetherOnlyState, player, leaseView);
// Positive control: pair framing really does move this camera, so the FOLLOW assertions above are
// not passing because the geometry happens to sit on the follow point.
assert.equal(tetherOnlyFrame.mode, CameraDirectorMode.TETHER_PAIR,
  'control: the same hostile under a combat massline still owns the camera');
assert.ok(tetherOnlyFrame.focusX > 60,
  `control: pair framing moves focus to the pair midpoint (${tetherOnlyFrame.focusX})`);
assert.ok(tetherOnlyFrame.zoom > 70, 'control: pair framing widens well past the ordinary follow zoom');
assert.deepEqual({ ...leaseTetherFrame }, { ...tetherOnlyFrame },
  'a massline latch made during a live Focus lease composes exactly as it does without one');

// FOCUS_PAIR survives for exactly one thing: the explicitly flagged onboarding trainer pair.
const trainer = entity(15, 140, 12, 8, {
  type: 'drone',
  team: 0,
  data: { onboardingTraining: true, trainingFocusEligible: true, ai: { passive: true } },
});
const trainerState = stateFor(player, [trainer], {
  targetId: trainer.id,
  focusActive: true,
  focusTargetId: trainer.id,
});
const trainerFrame = runFor(createCameraDirector(), 0.5, 1 / 60, trainerState, player, leaseView);
assert.equal(trainerFrame.mode, CameraDirectorMode.FOCUS_PAIR,
  'the two explicit onboarding flags still authorize the authored trainer pair shot');
assert.equal(trainerFrame.targetId, trainer.id, 'the authored trainer shot keeps its exact pair target');

exact.alive = false;
const recover = tetherOnly.step(1 / 60, tetherOnlyState, player, view({ followX: 12, followZ: -4, followZoom: 68 }));
assert.equal(recover.mode, CameraDirectorMode.RECOVER, 'invalid tether target enters recovery instead of retaining stale geometry');
const recovered = runFor(tetherOnly, 0.5, 1 / 60, tetherOnlyState, player, view({ followX: 12, followZ: -4, followZoom: 68 }));
assert.equal(recovered.mode, CameraDirectorMode.FOLLOW, 'recovery returns to normal follow after its ease');

const recoverPlayer = entity(301, 0, 0, 7, { team: 0 });
const recoverTarget = entity(302, 150, 0, 8);
const recoverState = stateFor(recoverPlayer, [recoverTarget], {
  targetId: recoverTarget.id,
  tetherActive: true,
  tetherTargetId: recoverTarget.id,
});
const recoverFine = createCameraDirector();
const recoverCoarse = createCameraDirector();
const recoverFineStart = runFor(recoverFine, 0.2, 1 / 60, recoverState, recoverPlayer).zoom;
const recoverCoarseStart = runFor(recoverCoarse, 0.2, 0.05, recoverState, recoverPlayer).zoom;
assert.ok(Math.abs(recoverFineStart - recoverCoarseStart) < 1e-9,
  'entry pose before recovery is frame-rate independent');
recoverTarget.alive = false;
const highFine = runFor(recoverFine, 0.2, 1 / 60, recoverState, recoverPlayer, view({ followZoom: 220 }));
const highCoarse = runFor(recoverCoarse, 0.2, 0.05, recoverState, recoverPlayer, view({ followZoom: 220 }));
assert.equal(highFine.mode, CameraDirectorMode.RECOVER, 'high ordinary follow zoom remains in smooth recovery mid-ease');
assert.ok(Math.abs(highFine.zoom - highCoarse.zoom) < 1e-9, 'high-zoom recovery is frame-rate independent');
assert.ok(highFine.zoom > recoverFineStart && highFine.zoom < 220,
  'mid-recovery advances smoothly toward the wider ordinary follow pose');
assert.equal(highFine.preferredBandExceeded, highFine.zoom > CAMERA_DIRECTOR_MAX_ZOOM,
  'mid-recovery band flag matches the actual eased pose');
const highRecovered = runFor(recoverFine, 0.15, 1 / 60, recoverState, recoverPlayer, view({ followZoom: 220 }));
assert.equal(highRecovered.mode, CameraDirectorMode.FOLLOW, 'high-zoom recovery returns to FOLLOW');
assert.equal(highRecovered.zoom, 220, 'recovery reaches the legal ordinary follow zoom without clamping');
assert.equal(highRecovered.preferredBandExceeded, false, 'ordinary FOLLOW zoom is not mislabeled as a pair-band exception');
const afterHighRecovery = recoverFine.step(1 / 60, recoverState, recoverPlayer, view({ followZoom: 220 }));
assert.equal(afterHighRecovery.zoom, highRecovered.zoom, 'FOLLOW has no post-recovery zoom jump');

const impossible = entity(99, 900, 0, 20);
const impossibleState = stateFor(player, [impossible], {
  targetId: impossible.id,
  tetherActive: true,
  tetherTargetId: impossible.id,
});
const overflow = runFor(createCameraDirector(), CAMERA_DIRECTOR_EASE_S, 1 / 60, impossibleState, player, view());
assert.equal(overflow.mode, CameraDirectorMode.TETHER_PAIR, 'valid distant target still produces pair intent');
assert.ok(overflow.zoom > CAMERA_DIRECTOR_MAX_ZOOM && overflow.zoom <= CAMERA_DIRECTOR_ENGINE_MAX_ZOOM + 1e-9,
  'impossible geometry clamps at the legal chase zoom ceiling without exceeding it');
assert.equal(overflow.overflow, true, 'impossible geometry is reported instead of silently claiming fit');
assert.ok(overflow.requiredZoom > CAMERA_DIRECTOR_MAX_ZOOM, 'overflow exposes the zoom actually required to fit');

const follow = createCameraDirector().step(1 / 60, stateFor(player), player, view({ followX: 5, followZ: 3, followZoom: 70 }));
assert.equal(follow.mode, CameraDirectorMode.FOLLOW, 'no authoritative pair remains normal follow');
assert.equal(follow.targetId, null, 'follow mode has no stale target');

function chaseState(reducedMotion) {
  const chasePlayer = entity(101, 0, 0, 7, { team: 0, vel: { x: 0, z: 0 }, maxSpeed: 120 });
  const chaseNearer = entity(102, 24, 0, 6, { team: 1, vel: { x: 0, z: 0 } });
  const chaseExact = entity(109, 150, 0, 8, { team: 1, vel: { x: -100, z: 0 } });
  const state = stateFor(chasePlayer, [chaseNearer, chaseExact], {
    targetId: chaseExact.id,
    tetherActive: true,
    tetherTargetId: chaseExact.id,
  });
  state.settings = { video: { fov: FOV, motionReduce: reducedMotion } };
  state.camera = { zoom: 72, tilt: TILT, lookAhead: 18, lerp: 6, trauma: 0 };
  state.input = { aimWorld: null };
  return { state, player: chasePlayer, exact: chaseExact };
}

function transitioningChaseState(reducedMotion) {
  const chasePlayer = entity(401, 0, 0, 7, { team: 0, vel: { x: 100, z: 0 }, maxSpeed: 120 });
  const chaseExact = entity(409, 40, 0, 8, { team: 1, vel: { x: 0, z: 0 } });
  const state = stateFor(chasePlayer, [chaseExact], {
    targetId: null,
    focusActive: false,
    focusTargetId: null,
  });
  state.settings = { video: { fov: FOV, motionReduce: reducedMotion } };
  state.camera = { zoom: 98, tilt: TILT, lookAhead: 18, lerp: 6, trauma: 0 };
  state.input = { aimWorld: null };
  return { state, player: chasePlayer, exact: chaseExact };
}

globalThis.window = { innerWidth: 1600, innerHeight: 900 };
const liveStandard = chaseState(false);
const liveReduced = chaseState(true);
const standardCamera = createChaseCamera(liveStandard.state);
const reducedCamera = createChaseCamera(liveReduced.state);
standardCamera.snapToPlayer();
reducedCamera.snapToPlayer();
// The view may slide the hull only so fast (springs.hullGlassSpeed), so on a fast entry the applied
// target follows the director's for a moment. It moves straight to it and ends where the pilot's own
// clamp puts the director's look point.
const transitions = [[liveStandard, standardCamera, 'standard'], [liveReduced, reducedCamera, 'reduced']];
for (let i = 0; i < 120; i++) {
  for (const [{ state, player }, camera, label] of transitions) {
    const from = state.camera.focus.x;
    camera.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 });
    const to = camera.composition().focusX;
    const at = state.camera.focus.x;
    assert.ok(at >= Math.min(from, to) - 1e-6 && at <= Math.max(from, to) + 1e-6,
      `${label} transition frame ${i}: ${at} is on the way from ${from} to ${to}`);
    if (i < 119) continue;
    const { focusX, focusZ, zoom } = camera.composition();
    const rest = clampFocusToCentralView(focusX, focusZ, player.pos.x, player.pos.z, zoom, FOV, 1600 / 900, TILT);
    assert.ok(Math.hypot(at - rest.x, state.camera.focus.z - rest.z) < 1e-9, `${label} pair rests on the director's point`);
  }
}
assert.equal(typeof standardCamera.composition, 'function', 'live chase camera exposes the installed director output');
assert.equal(typeof reducedCamera.composition, 'function', 'reduced-motion chase camera exposes the same director seam');
const standardComposition = standardCamera.composition();
const reducedComposition = reducedCamera.composition();
assert.equal(standardComposition.mode, CameraDirectorMode.TETHER_PAIR, 'live chase camera installs the combat pair director');
assert.equal(standardComposition.targetId, liveStandard.exact.id, 'live chase camera frames the exact attached hostile');
assert.equal(standardComposition.overflow, false, 'live 150-unit combat pair fits without overflow');
assert.deepEqual(
  {
    x: standardComposition.focusX,
    z: standardComposition.focusZ,
    zoom: standardComposition.zoom,
    targetId: standardComposition.targetId,
  },
  {
    x: reducedComposition.focusX,
    z: reducedComposition.focusZ,
    zoom: reducedComposition.zoom,
    targetId: reducedComposition.targetId,
  },
  'live reduced-motion camera preserves the same pair composition geometry',
);

const transitionLive = transitioningChaseState(false);
const transitionCamera = createChaseCamera(transitionLive.state);
transitionCamera.snapToPlayer();
for (let i = 0; i < 8; i++) transitionCamera.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 });
const beforePair = {
  x: transitionLive.state.camera.focus.x,
  z: transitionLive.state.camera.focus.z,
  zoom: Math.hypot(
    transitionCamera.obj.position.x - transitionLive.state.camera.focus.x,
    transitionCamera.obj.position.y,
    transitionCamera.obj.position.z - transitionLive.state.camera.focus.z,
  ),
};
transitionLive.state.player.tether.active = true;
transitionLive.state.player.tether.targetId = transitionLive.exact.id;
transitionCamera.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 });
const enteredPair = transitionCamera.composition();
const firstEaseT = (1 / 60) / CAMERA_DIRECTOR_EASE_S;
const firstEase = firstEaseT * firstEaseT * (3 - 2 * firstEaseT);
const desiredPairX = 20.5;
const expectedFirstX = beforePair.x
  + (desiredPairX + enteredPair.predictiveLeadX - beforePair.x) * firstEase;
// Predict the first pair frame from the same pose the chase camera just applied.
const predictedPair = createCameraDirector();
predictedPair.syncFollow(beforePair.x, beforePair.z, beforePair.zoom);
const predictedFrame = predictedPair.step(1 / 60, transitionLive.state, transitionLive.player, {
  followX: beforePair.x,
  followZ: beforePair.z,
  followZoom: beforePair.zoom,
  fov: FOV,
  aspect: ASPECT,
  tiltDeg: TILT,
});
assert.equal(enteredPair.mode, CameraDirectorMode.TETHER_PAIR, 'live FOLLOW enters pair mode');
assert.ok(Math.abs(enteredPair.focusX - expectedFirstX) < 1e-9,
  'FOLLOW-to-pair transition seeds from the actually applied damped focus');
assert.ok(Math.abs(enteredPair.focusX - predictedFrame.focusX) < 1e-6,
  'live first pair focus matches director prediction from applied pose');
assert.ok(Math.abs(enteredPair.zoom - predictedFrame.zoom) < 1e-3,
  'FOLLOW-to-pair zoom eases from the applied pose toward the pair context fit');
assert.ok(enteredPair.requiredZoom >= CAMERA_DIRECTOR_MIN_ZOOM,
  'first pair frame reports a legal required zoom');
assert.ok(Math.abs(enteredPair.zoom - beforePair.zoom) <= Math.abs(beforePair.zoom - enteredPair.requiredZoom) * firstEase + 0.5,
  'first pair zoom does not snap beyond one ease step from the applied pose');
assertCameraConsumesComposition(transitionLive.state, transitionCamera, 'first live pair frame');

const directorSource = readFileSync(new URL('../src/render/cameraDirector.js', import.meta.url), 'utf8');
const cameraSource = readFileSync(new URL('../src/render/camera.js', import.meta.url), 'utf8');
assert.doesNotMatch(directorSource, /reducedMotion/,
  'pair framing API is motion-invariant and has no dead reduced-motion flag');
assert.doesNotMatch(cameraSource, /_directorView\.reducedMotion/,
  'live camera does not pass a dead reduced-motion flag into pair framing');
assert.doesNotMatch(directorSource, /requestAnimationFrame\s*\(/,
  'camera director remains inside the existing render loop with no second rAF');

console.log('Camera director checks OK');
