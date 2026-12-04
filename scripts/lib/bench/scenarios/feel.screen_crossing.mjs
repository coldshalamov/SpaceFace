// B3 — the fight stays on screen. Crossing time at cruise and the camera-open clause
// above the cap, measured on the real path (bootRealPath + flightV3 + rapier-dynamic).
import {
  CHASE_ZOOM_DEFAULT,
  resolveExceptionalSpeedZoomFactor,
} from '../../../../src/render/camera.js';
import { groundScreenSpanAtFocus } from '../../../../src/render/cameraFraming.js';
import { resolveExceptionalSpeed } from '../../../../src/render/velocityLanguage.js';
import { queuePhysicsImpulse } from '../../../../src/core/physicsAuthority.js';
import { resolveGovernedCombatSpeed } from '../../../../src/core/flight/propulsionCatalog.js';
import { bootRealPath, OPEN_SPACE_BOUNDS, writeRealPathInput } from '../realPath.mjs';

const SETTLE_TICKS = 18;
const CRUISE_HOLD_TICKS = 900;
const HULL_ID = 'ship_kestrel';
const HULL_NAME = 'Hitch (starter)';
/** The camera's own default aspect (src/render/cameraFraming.js groundScreenSpanAtFocus). */
const FRAME_ASPECT = 16 / 9;
/** The camera's own default tilt (GameState `camera.tilt`). */
const FRAME_TILT_DEG = 60;
/** Floating-point slack when asking "did the depth ever go backwards as speed rose?". */
const MONOTONIC_EPSILON_WU = 1e-9;
/**
 * The 3x impulse lands within ~0.002 WU/s of 3x cruise, so the camera's growth can read 2.49999998
 * against a 2.5 bar. A 1e-6 measurement tolerance keeps that float noise from reading as a camera
 * regression; a real undershoot (0.1% is ~0.0025x) still fails.
 */
export const GROWTH_THRESHOLD_TOLERANCE = 1e-6;
/**
 * FEEL_CONTRACT B2/B3 reference cruise (WU/s): the governed cruise the clauses were authored
 * at (2026-09-03). Owner 2026-09-16 then ruled ships build real speed and 2026-09-27 kept it
 * ("the ship flies fine"), so the turn-radius and crossing clauses are restated per this
 * reference and scale with the live governed cruise — the bars mean the same thing at any
 * speed the owner tunes (ledger D66 close).
 */
export const FEEL_CONTRACT_REFERENCE_CRUISE_WU_S = 95;

/**
 * The live chase camera's visible ground-plane span in WU at a given player speed.
 *
 * CX-019 (`src/render/camera.js` follow) baked the old at-cap speed-zoom distance into
 * CHASE_ZOOM_DEFAULT, so the live speed factor is 1 at and below cruise and ONLY physics-earned
 * overspeed opens it, from base 1 toward PHYSICS_EARNED_SPEED_ZOOM_MAX. Modeling the retired
 * ordinary ramp here would double-count 1.35x at cruise and understate the opening above it.
 *
 * The depth is the camera module's own ground-plane screen span, not a hand-copied fraction of
 * the safe-rect: `clampFocusToPlayerSafeRect`'s 0.72 is a focus clamp, not the picture.
 */
export function screenSpanWuAtSpeed(speed, {
  fovDeg,
  maxSpeedRef,
  physicsEarned = false,
  aspect = FRAME_ASPECT,
  tiltDeg = FRAME_TILT_DEG,
} = {}) {
  const exceptional = physicsEarned ? resolveExceptionalSpeed(speed, maxSpeedRef, true) : 0;
  const factor = Math.max(1, resolveExceptionalSpeedZoomFactor(exceptional, 1));
  return groundScreenSpanAtFocus(CHASE_ZOOM_DEFAULT * factor, fovDeg, aspect, tiltDeg);
}

/** Visible chase-camera ground depth in WU at a given player speed, from the live camera code. */
export function screenDepthWuAtSpeed(speed, options = {}) {
  return screenSpanWuAtSpeed(speed, options).screenH;
}

export const scenario = {
  id: 'feel.screen_crossing',
  label: 'B3 The fight stays on screen — crossing time at cruise and the camera-open clause above the cap (real path)',
  async run(seed) {
    const eventTrace = [];
    const host = await bootPlayer(seed, HULL_ID);
    try {
      const player = host.player;
      settle(host);
      pushTrace(eventTrace, host, 'settle:end');

      const samples = [];
      host.step(CRUISE_HOLD_TICKS, {
        before: ({ state }) => { writeRealPathInput(state, { moveZ: 1 }); },
        after: ({ state, host: h }) => {
          samples.push({ simTime: state.simTime, speed: planarSpeed(h.player) });
        },
      });
      const cruiseSpeed = samples.length ? samples[samples.length - 1].speed : 0;
      const { fovDeg, maxSpeedRef } = chaseCameraRefs(host.state, player);
      const screenDepthAtCruiseWu = screenDepthWuAtSpeed(cruiseSpeed, {
        fovDeg,
        maxSpeedRef,
        physicsEarned: false,
      });
      const crossingAtCruiseS = cruiseSpeed > 0 ? screenDepthAtCruiseWu / cruiseSpeed : null;
      pushTrace(eventTrace, host, 'cruise:sampled', { cruiseSpeed, screenDepthAtCruiseWu, crossingAtCruiseS });

      // ---- the camera-band clause (FEEL_CONTRACT B3, rewritten 2026-09-03) ----------------------
      // "Above the cap the camera opens with speed: visible depth grows monotonically, reaches
      //  >= 1.5x the at-cruise depth at 2x cruise and >= 2.5x at 3x cruise, and the starter hull
      //  never falls below 4 % of frame width."
      // Both exit speeds are REACHED by a physics impulse through the authority, never written.
      host.step(1, {
        before: ({ state, host: h }) => {
          writeRealPathInput(state, { moveZ: 1 });
          queueCruiseMultipleImpulse(h.player, cruiseSpeed, 2);
        },
      });
      const exitSpeed2x = planarSpeed(player);
      const depthAt2xWu = screenDepthWuAtSpeed(exitSpeed2x, { fovDeg, maxSpeedRef, physicsEarned: true });
      pushTrace(eventTrace, host, 'exit2x:sampled', { exitSpeed: exitSpeed2x, depthWu: depthAt2xWu });

      host.step(1, {
        before: ({ state, host: h }) => {
          writeRealPathInput(state, { moveZ: 1 });
          queueCruiseMultipleImpulse(h.player, cruiseSpeed, 3);
        },
      });
      const exitSpeed3x = planarSpeed(player);
      const depthAt3xWu = screenDepthWuAtSpeed(exitSpeed3x, { fovDeg, maxSpeedRef, physicsEarned: true });
      pushTrace(eventTrace, host, 'exit3x:sampled', { exitSpeed: exitSpeed3x, depthWu: depthAt3xWu });

      // The opening curve between the cap and the fastest speed reached, straight off the live
      // camera functions: monotonic growth, and the hull's smallest share of the frame.
      const hullWidthWu = hullWidthOf(player);
      const sweep = sampleOpeningCurve({
        fromSpeed: cruiseSpeed,
        toSpeed: exitSpeed3x,
        fovDeg,
        maxSpeedRef,
        hullWidthWu,
      });

      const growth2x = screenDepthAtCruiseWu > 0 ? depthAt2xWu / screenDepthAtCruiseWu : null;
      const growth3x = screenDepthAtCruiseWu > 0 ? depthAt3xWu / screenDepthAtCruiseWu : null;

      const bars = [
        {
          bar: 'B3',
          label: `seconds to cross the visible depth at cruise, ${HULL_NAME}`,
          value: crossingAtCruiseS,
          unit: 's',
          met: Number.isFinite(crossingAtCruiseS)
            && crossingAtCruiseS >= 1.2 * (FEEL_CONTRACT_REFERENCE_CRUISE_WU_S / Math.max(cruiseSpeed, 1e-6)),
          note: `screen depth ${screenDepthAtCruiseWu} WU from the live chase camera's own ground span at cruise ${cruiseSpeed} WU/s; crossing bar is 1.2 s scaled by reference cruise ${FEEL_CONTRACT_REFERENCE_CRUISE_WU_S} (D66 speed-normalized); the live chase camera keys to governed combat speed ${maxSpeedRef}`,
        },
        {
          bar: 'B3',
          label: `visible depth at 2x cruise, as a multiple of the at-cruise depth, ${HULL_NAME}`,
          value: growth2x,
          unit: 'x at-cruise depth',
          met: Number.isFinite(growth2x) && growth2x >= 1.5 - GROWTH_THRESHOLD_TOLERANCE,
          note: `reached ${exitSpeed2x} WU/s by a physics impulse (target 2x cruise = ${2 * cruiseSpeed}); depth ${depthAt2xWu} WU vs ${screenDepthAtCruiseWu} WU at cruise; one live speed-zoom stage keyed to governed combat speed ${maxSpeedRef}`,
        },
        {
          bar: 'B3',
          label: `visible depth at 3x cruise, as a multiple of the at-cruise depth, ${HULL_NAME}`,
          value: growth3x,
          unit: 'x at-cruise depth',
          met: Number.isFinite(growth3x) && growth3x >= 2.5 - GROWTH_THRESHOLD_TOLERANCE,
          note: `reached ${exitSpeed3x} WU/s by a physics impulse (target 3x cruise = ${3 * cruiseSpeed}); depth ${depthAt3xWu} WU; one live speed-zoom stage keyed to governed combat speed ${maxSpeedRef}`,
        },
        {
          bar: 'B3',
          label: `visible depth grows monotonically from cruise to 3x cruise, ${HULL_NAME}`,
          value: sweep.monotonic ? 1 : 0,
          unit: 'bool',
          met: sweep.monotonic === true,
          note: `${sweep.samples} samples of the live camera depth between ${cruiseSpeed} and ${exitSpeed3x} WU/s; largest backward step ${sweep.worstBackstepWu} WU`,
        },
        {
          bar: 'B3',
          label: `smallest share of frame width the starter hull ever falls to, ${HULL_NAME}`,
          value: sweep.minHullFramePct,
          unit: '% of frame width',
          met: Number.isFinite(sweep.minHullFramePct) && sweep.minHullFramePct >= 4,
          note: `hull ${hullWidthWu} WU (2 x collisionRadius) against the camera's own ground frame width at the same speed (groundScreenSpanAtFocus, aspect ${FRAME_ASPECT}); worst case at ${sweep.minHullFrameSpeed} WU/s`,
        },
      ];

      return {
        eventTrace,
        metrics: {
          seed,
          cruiseSpeed,
          maxSpeedRef,
          fovDeg,
          hullWidthWu,
          frameAspect: FRAME_ASPECT,
          screenDepthAtCruiseWu,
          crossingAtCruiseS,
          exitSpeed2x,
          depthAt2xWu,
          depthGrowthAt2x: growth2x,
          exitSpeed3x,
          depthAt3xWu,
          depthGrowthAt3x: growth3x,
          openingMonotonic: sweep.monotonic,
          openingWorstBackstepWu: sweep.worstBackstepWu,
          minHullFramePct: sweep.minHullFramePct,
          minHullFrameSpeed: sweep.minHullFrameSpeed,
          realPathProof: host.proof(),
          bars,
        },
      };
    } finally {
      host.dispose();
    }
  },
};

export function bootPlayer(seed, hullId = HULL_ID) {
  return bootRealPath({
    seed,
    systems: ['actions', 'flightV3', 'physics'],
    hulls: [{ hullId, pos: { x: 0, z: 0 }, rot: 0, isPlayer: true, factionId: 'faction_free' }],
    profileId: 'production',
    // These tapes measure open-space flight (2x/3x cruise exits, 10 s holds): post-retune the
    // boot-default 2600 WU lab disk cannot contain the run and the sector fence would consume
    // the impulse as containment. OPEN_SPACE_BOUNDS keeps the real fence beyond reach.
    bounds: OPEN_SPACE_BOUNDS,
  });
}

export function settle(host) {
  host.step(SETTLE_TICKS, {
    before: ({ state }) => { writeRealPathInput(state, {}); },
  });
}

export function planarSpeed(entity) {
  const vel = entity && entity.vel;
  return Math.hypot((vel && vel.x) || 0, (vel && vel.z) || 0);
}

export function chaseCameraRefs(state, player) {
  const fov = state && state.settings && state.settings.video && Number.isFinite(state.settings.video.fov)
    ? state.settings.video.fov
    : 50;
  const fallback = player && Number.isFinite(player.maxSpeed) && player.maxSpeed > 0
    ? player.maxSpeed
    : 120;
  // Ordinary speed-zoom and the above-cap exceptional-speed record both key to governed combat
  // speed. `player.maxSpeed` is the legacy derived stat and is only the catalog fallback.
  const maxSpeedRef = resolveGovernedCombatSpeed(player, state, fallback);
  return { fovDeg: fov, maxSpeedRef };
}

/**
 * Physics-earned momentum along the ship's own velocity, delivered through the physics authority
 * (never a velocity write), sized to land the hull at `multiple` x its governed cruise.
 */
export function queueCruiseMultipleImpulse(player, cruiseSpeed, multiple) {
  const v = planarSpeed(player);
  const targetV = multiple * cruiseSpeed;
  const m = Number.isFinite(player.mass) && player.mass > 0 ? player.mass : 1;
  if (!(v > 0)) return;
  const k = (targetV - v) * m / v;
  queuePhysicsImpulse(player, { x: player.vel.x * k, y: 0, z: player.vel.z * k });
}

/** Back-compat name used by feel.earned_speed_kept.mjs (B1 exits the cap at 2x cruise). */
export function queueDoubleCruiseImpulse(player, cruiseSpeed) {
  return queueCruiseMultipleImpulse(player, cruiseSpeed, 2);
}

/**
 * The hull's on-screen width in WU, from the live entity — never a hardcoded ship size. The
 * spawned entity carries `radius` (the same 14 WU the rapier capsule body uses); the drawn hull is
 * two of those across.
 */
export function hullWidthOf(entity) {
  if (!entity) return 0;
  const candidates = [
    entity.radius,
    entity.collisionRadius,
    entity.physicsBody && entity.physicsBody.radius,
    entity.data && entity.data.derived && entity.data.derived.radius,
  ];
  for (const c of candidates) if (Number.isFinite(c) && c > 0) return c * 2;
  return 0;
}

/**
 * Samples the LIVE camera's visible depth across the earned-speed band and reports the two
 * properties FEEL_CONTRACT B3 asks for: that the opening is monotonic, and the smallest share of
 * frame width the hull ever falls to. Depth and width both come from the camera module's own
 * ground-plane span at the camera's default aspect and tilt because a headless bench has no window.
 */
export function sampleOpeningCurve({ fromSpeed, toSpeed, fovDeg, maxSpeedRef, hullWidthWu, samples = 61 }) {
  if (!(toSpeed > fromSpeed) || !(fromSpeed > 0)) {
    return { monotonic: false, worstBackstepWu: null, minHullFramePct: null, minHullFrameSpeed: null, samples: 0 };
  }
  let prevDepth = null;
  let worstBackstep = 0;
  let minPct = Infinity;
  let minPctSpeed = null;
  for (let i = 0; i < samples; i++) {
    const speed = fromSpeed + ((toSpeed - fromSpeed) * i) / (samples - 1);
    const span = screenSpanWuAtSpeed(speed, { fovDeg, maxSpeedRef, physicsEarned: true });
    const depth = span.screenH;
    if (prevDepth != null && depth < prevDepth) {
      const back = prevDepth - depth;
      if (back > worstBackstep) worstBackstep = back;
    }
    prevDepth = depth;
    const frameWidth = span.screenW;
    const pct = frameWidth > 0 && hullWidthWu > 0 ? (hullWidthWu / frameWidth) * 100 : null;
    if (Number.isFinite(pct) && pct < minPct) {
      minPct = pct;
      minPctSpeed = speed;
    }
  }
  return {
    monotonic: worstBackstep <= MONOTONIC_EPSILON_WU,
    worstBackstepWu: worstBackstep,
    minHullFramePct: Number.isFinite(minPct) ? minPct : null,
    minHullFrameSpeed: minPctSpeed,
    samples,
  };
}

function pushTrace(eventTrace, host, type, extra = {}) {
  const state = host.state;
  eventTrace.push({
    tick: state.tick | 0,
    simTime: state.simTime,
    type,
    ...extra,
  });
}
