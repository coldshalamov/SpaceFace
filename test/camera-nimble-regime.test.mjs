import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';

import {
  CHASE_ZOOM_DEFAULT,
  SPEED_ZOOM_MAX,
  PHYSICS_EARNED_SPEED_ZOOM_MAX,
  SPEED_ZOOM_MIN,
  createChaseCamera,
  resolveSpeedZoomFactor,
  resolveExceptionalSpeedZoomFactor,
} from '../src/render/camera.js';
import { resolveGovernedCombatSpeed } from '../src/core/flight/propulsionCatalog.js';
import { deriveFrameOrigin } from '../src/core/coordinates.js';
import { feel } from '../src/render/feel.js';
import { readOwnedExceptionalSpeed } from '../src/render/velocityLanguage.js';
import {
  chaseCameraRefs,
  screenDepthWuAtSpeed,
  sampleOpeningCurve,
} from '../scripts/lib/bench/scenarios/feel.screen_crossing.mjs';
import { groundScreenSpanAtFocus } from '../src/render/cameraFraming.js';

const VISION_SENTENCE =
  'Nimble in a fight. Zip around, stay in control of the combat area, turn NOW when I twitch, stop when I brake, drift when I choose to. Response starts instantly. The ship feels like a controllable mass, not a cursor.';

const HITCH_LEGACY_MAX = 172.07;
const HITCH_GOVERNED_CRUISE = 95;
const FOV_DEG = 50;
const EPS = 1e-9;

function hitchPlayer(speed, { physicsEarned = true, motionReduce = false } = {}) {
  const player = {
    id: 1,
    type: 'ship',
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: speed, z: 0 },
    radius: 14,
    maxSpeed: HITCH_LEGACY_MAX,
    propulsion: {
      family: 'reaction',
      combatSpeed: HITCH_GOVERNED_CRUISE,
      maxSpeed: HITCH_GOVERNED_CRUISE,
    },
    flags: { boosting: false },
    _flightFrame: { governor: { physicsEarned } },
  };
  const state = {
    playerId: player.id,
    entities: new Map([[player.id, player]]),
    player: { tether: { active: false, targetId: null } },
    camera: {
      zoom: CHASE_ZOOM_DEFAULT,
      tilt: 60,
      lookAhead: 0,
      lerp: 6,
      trauma: 0,
    },
    settings: { video: { fov: FOV_DEG, motionReduce } },
    render: {},
    world: { frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0 },
    input: { aimWorld: null },
  };
  return { player, state };
}

function settleChaseDistance(speed, options = {}) {
  if (!globalThis.window) globalThis.window = { innerWidth: 1600, innerHeight: 900 };
  const published = publishHitchFeel(speed, options);
  const camera = createChaseCamera(published.state);
  camera.snapToPlayer();
  const dt = 1 / 60;
  for (let i = 0; i < 360; i++) camera.follow({ gameDt: dt, wallDt: dt, steerDt: dt });
  return camera.obj.position.distanceTo(published.state.camera.focus);
}

function publishHitchFeel(speed, options = {}) {
  const { player, state } = hitchPlayer(speed, options);
  const system = Object.create(feel);
  system.state = state;
  system._slCanvas = { isConnected: true, style: { opacity: '0' } };
  system._slCtx = {};
  system._slOpacity = 0;
  system._slGrain = 0;
  system._updateSpeedLines(0);
  return { player, state, exceptional: readOwnedExceptionalSpeed(state) };
}

test('chase keeps the delayed drawn hull in frame through a hitch and an origin shift', () => {
  const { player, state } = hitchPlayer(570);
  const camera = createChaseCamera(state, { innerWidth: 960, innerHeight: 540 });
  const projected = new Vector3();
  const start = 7800;
  function present(simX, drawnX, dt) {
    player.pos.x = simX;
    const oldOrigin = state.world.frameOrigin;
    const nextOrigin = deriveFrameOrigin(player.pos, oldOrigin);
    if (oldOrigin.x !== nextOrigin.x) {
      state.world.frameOrigin = nextOrigin;
      state.world.frameOriginSeq += 1;
      camera.reprojectFrame(oldOrigin.x - nextOrigin.x, 0);
    }
    const localX = drawnX - nextOrigin.x;
    camera.follow({ gameDt: dt, wallDt: dt, steerDt: dt }, 1, { x: localX, z: 0 });
    camera.obj.updateMatrixWorld(true);
    projected.set(localX, 0, 0).project(camera.obj);
    assert.ok(Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1 && Math.abs(projected.z) < 1,
      `drawn hull should stay in view at sim x=${simX}, drawn x=${drawnX}, ndc=${projected.toArray()}`);
  }

  present(start, start, 1 / 60);
  // The raw advance exceeds the jump budget and the fence is 90 WU behind authority.
  present(start + 225, start + 135, 0.4);
  for (let i = 1; i <= 60; i++) {
    present(start + 225 + 9.5 * i, start + 135 + 9.5 * i, 1 / 60);
  }
  assert.equal(state.world.frameOriginSeq, 1);
  // The draw can catch up on a frame without any authoritative movement.
  present(start + 795, start + 795, 1 / 60);
});

test('chase rejects a drawn mesh hop while the ship is stationary', () => {
  const { state } = hitchPlayer(0);
  const camera = createChaseCamera(state, { innerWidth: 960, innerHeight: 540 });
  camera.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 }, 1, { x: 0, z: 0 });
  camera.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 }, 1, { x: 1500, z: 0 });
  assert.equal(state.camera.focus.x, 0);
  camera.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 }, 1, { x: 0, z: 0 });
  assert.equal(state.camera.focus.x, 0);
});

test('boost depletion keeps a fast ship in its speed frame', () => {
  if (!globalThis.window) globalThis.window = { innerWidth: 1600, innerHeight: 900 };
  const { player, state } = publishHitchFeel(HITCH_GOVERNED_CRUISE * 2);
  player.flags.boosting = true;
  const camera = createChaseCamera(state);
  camera.snapToPlayer();
  const dt = 1 / 60;
  for (let i = 0; i < 120; i++) camera.follow({ gameDt: dt, wallDt: dt, steerDt: dt });
  const boostedDistance = camera.obj.position.distanceTo(state.camera.focus);
  player.flags.boosting = false;
  camera.follow({ gameDt: dt, wallDt: dt, steerDt: dt });
  const firstReleaseDistance = camera.obj.position.distanceTo(state.camera.focus);
  for (let i = 0; i < 60; i++) camera.follow({ gameDt: dt, wallDt: dt, steerDt: dt });
  const coastingDistance = camera.obj.position.distanceTo(state.camera.focus);
  assert.ok(firstReleaseDistance >= boostedDistance * 0.99,
    `depletion should not snap the frame inward (${boostedDistance} -> ${firstReleaseDistance})`);
  assert.ok(coastingDistance >= boostedDistance * 0.9,
    `unchanged speed should keep most of the wide frame (${boostedDistance} -> ${coastingDistance})`);
});

function visibleDepthFromLiveCamera(exceptional) {
  // CX-019: the resting distance is CHASE_ZOOM_DEFAULT and only physics-earned overspeed opens
  // it (base 1). The visible depth is the camera module's own ground-plane span; the old 0.72 was
  // the safe-rect focus clamp, not the picture.
  const factor = Math.max(1, resolveExceptionalSpeedZoomFactor(exceptional, 1));
  return groundScreenSpanAtFocus(CHASE_ZOOM_DEFAULT * factor, FOV_DEG, 16 / 9, 60).screenH;
}

test('camera and instrument key off governed combat speed rather than legacy maxSpeed', () => {
  const dummyState = { settings: { video: { fov: FOV_DEG } } };
  const player = {
    maxSpeed: HITCH_LEGACY_MAX,
    propulsion: {
      family: 'reaction',
      combatSpeed: HITCH_GOVERNED_CRUISE,
      maxSpeed: HITCH_GOVERNED_CRUISE,
    },
  };

  const governedCap = resolveGovernedCombatSpeed(player, dummyState, player.maxSpeed || 120);
  assert.equal(
    governedCap,
    HITCH_GOVERNED_CRUISE,
    `${VISION_SENTENCE}: Hitch governed combat speed must resolve to ${HITCH_GOVERNED_CRUISE}, not legacy maxSpeed (${HITCH_LEGACY_MAX})`,
  );

  const refs = chaseCameraRefs(dummyState, player);
  assert.equal(
    refs.maxSpeedRef,
    HITCH_GOVERNED_CRUISE,
    `${VISION_SENTENCE}: bench instrument chaseCameraRefs must re-key to Hitch governed cruise (${HITCH_GOVERNED_CRUISE})`,
  );
  assert.equal(
    refs.earnedRef,
    undefined,
    `${VISION_SENTENCE}: the screen-crossing instrument must not keep a second legacy earnedRef`,
  );

  const factorAtCruiseGoverned = resolveSpeedZoomFactor(HITCH_GOVERNED_CRUISE, governedCap, false);
  assert.equal(
    factorAtCruiseGoverned,
    SPEED_ZOOM_MAX,
    `${VISION_SENTENCE}: at ${HITCH_GOVERNED_CRUISE} WU/s the governed reference must reach ordinary framing (${SPEED_ZOOM_MAX})`,
  );

  const factorAtCruiseLegacy = resolveSpeedZoomFactor(HITCH_GOVERNED_CRUISE, HITCH_LEGACY_MAX, false);
  assert.ok(
    factorAtCruiseLegacy < SPEED_ZOOM_MAX,
    `${VISION_SENTENCE}: at ${HITCH_GOVERNED_CRUISE} WU/s a legacy ${HITCH_LEGACY_MAX} reference leaves the frame too tight (got ${factorAtCruiseLegacy} < ${SPEED_ZOOM_MAX})`,
  );
  assert.ok(
    factorAtCruiseLegacy > SPEED_ZOOM_MIN,
    `${VISION_SENTENCE}: the legacy-keyed cruise frame must still be above idle (${SPEED_ZOOM_MIN})`,
  );
});

test('feel publisher at 2x and 3x Hitch cruise opens the frame for B3', () => {
  const cap = HITCH_GOVERNED_CRUISE;

  assert.equal(
    SPEED_ZOOM_MAX,
    1.35,
    `${VISION_SENTENCE}: SPEED_ZOOM_MAX must be 1.35`,
  );
  assert.equal(
    PHYSICS_EARNED_SPEED_ZOOM_MAX,
    2.5,
    `${VISION_SENTENCE}: PHYSICS_EARNED_SPEED_ZOOM_MAX must be 2.5 (owner-approved Smooth Program tradeoff 2026-11-05 — was 3.5, capped to cut peak drawables ~2x at max boost)`,
  );

  const published2x = publishHitchFeel(2 * cap);
  const published3x = publishHitchFeel(3 * cap);
  assert.ok(
    Math.abs(published2x.exceptional - 0.5) <= EPS,
    `${VISION_SENTENCE}: feel publisher at 2x Hitch cruise must emit exceptional 0.5 (got ${published2x.exceptional})`,
  );
  assert.ok(
    Math.abs(published3x.exceptional - 1) <= EPS,
    `${VISION_SENTENCE}: feel publisher at 3x Hitch cruise must emit exceptional 1.0 (got ${published3x.exceptional})`,
  );

  const depthCruise = screenDepthWuAtSpeed(cap, { fovDeg: FOV_DEG, maxSpeedRef: cap, physicsEarned: false });
  const depth2x = visibleDepthFromLiveCamera(published2x.exceptional);
  const depth3x = visibleDepthFromLiveCamera(published3x.exceptional);

  const growth2x = depth2x / depthCruise;
  const growth3x = depth3x / depthCruise;

  assert.ok(
    growth2x >= 1.4,
    `${VISION_SENTENCE}: visible depth growth at 2x cruise must be >= 1.4x (got ${growth2x.toFixed(4)}x) — owner-approved cap tradeoff 2026-11-05`,
  );
  assert.ok(
    growth3x >= 1.8,
    `${VISION_SENTENCE}: visible depth growth at 3x cruise must be >= 1.8x (got ${growth3x.toFixed(4)}x) — owner-approved cap tradeoff 2026-11-05`,
  );

  const helper2x = screenDepthWuAtSpeed(2 * cap, { fovDeg: FOV_DEG, maxSpeedRef: cap, physicsEarned: true });
  const helper3x = screenDepthWuAtSpeed(3 * cap, { fovDeg: FOV_DEG, maxSpeedRef: cap, physicsEarned: true });
  assert.ok(
    Math.abs(helper2x - depth2x) <= EPS,
    `${VISION_SENTENCE}: the screen-crossing helper at 2x must match the live camera path`,
  );
  assert.ok(
    Math.abs(helper3x - depth3x) <= EPS,
    `${VISION_SENTENCE}: the screen-crossing helper at 3x must match the live camera path`,
  );

  const starterHullWidthWu = 28; // 2 * radius 14
  const curve = sampleOpeningCurve({
    fromSpeed: cap,
    toSpeed: 3 * cap,
    fovDeg: FOV_DEG,
    maxSpeedRef: cap,
    hullWidthWu: starterHullWidthWu,
  });

  assert.ok(
    curve.monotonic,
    `${VISION_SENTENCE}: camera opening curve above cap must be monotonic`,
  );
  assert.ok(
    curve.minHullFramePct >= 4.0,
    `${VISION_SENTENCE}: smallest hull share of frame width must be >= 4% (got ${curve.minHullFramePct.toFixed(2)}%)`,
  );
});

test('shipping chase camera opens 1.4x and 1.8x at 2x and 3x Hitch cruise', () => {
  const cruiseDistance = settleChaseDistance(HITCH_GOVERNED_CRUISE);
  const distance2x = settleChaseDistance(2 * HITCH_GOVERNED_CRUISE);
  const distance3x = settleChaseDistance(3 * HITCH_GOVERNED_CRUISE);
  const growth2x = distance2x / cruiseDistance;
  const growth3x = distance3x / cruiseDistance;
  assert.ok(
    growth2x >= 1.4,
    `${VISION_SENTENCE}: live chase distance at 2x cruise must be >= 1.4x (got ${growth2x.toFixed(4)}x, ${distance2x.toFixed(2)} vs ${cruiseDistance.toFixed(2)} WU) — owner-approved cap tradeoff 2026-11-05`,
  );
  assert.ok(
    growth3x >= 1.8,
    `${VISION_SENTENCE}: live chase distance at 3x cruise must be >= 1.8x (got ${growth3x.toFixed(4)}x, ${distance3x.toFixed(2)} vs ${cruiseDistance.toFixed(2)} WU) — owner-approved cap tradeoff 2026-11-05`,
  );
});
