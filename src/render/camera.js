// Tilted top-down chase camera (ARCHITECTURE §0.14): follows player POSITION only (never yaw,
// anti-nausea). CX-019: the camera never loses the fight, never shakes, and frames what matters.
// Framing is critically damped (velocity lead-ahead, threat-centroid bias, fight-extent zoom, and
// "the Line frames the swing") with all parameters in src/data/cameraFraming.js. Hard laws: zero
// camera shake, zero impact offsets, zero punch zoom on hits, zero camera rotation.
import * as THREE from 'three';
import { createTrailerStaging } from './trailerStaging.js';
import { representativePlayer } from './representativeCombatActors.js';
import { damp } from '../core/math.js';
import { globalToFrame } from '../core/coordinates.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { interpolateGlobalToFrame, readFrameOrigin } from './frameCoordinates.js';
import { adoptFlybyHandoffDirector, CAMERA_DIRECTOR_COMBAT_MAX_ZOOM, CameraDirectorMode, createCameraDirector } from './cameraDirector.js';
import { createCameraGlide, requiredSightlineCameraHeight, resetCameraGlide, stepCameraGlide } from './cameraGlide.js';
import { createFoundryOpeningCamera, FOUNDRY_OPENING_VIEW } from './foundryOpeningCamera.js';
import {
  readOwnedExceptionalSpeed,
  readVelocityLanguage,
  resolveExceptionalSpeed,
  VL_EXCEPTIONAL_SPEED_RATIO_MAX,
} from './velocityLanguage.js';
import { resolveGovernedCombatSpeed } from '../core/flight/propulsionCatalog.js';
import { COLLISION_CUE } from '../data/collisionCue.js';
import {
  CAMERA_FRAMING_CONFIG,
  normalizeCameraFramingOptions,
  resolveCameraFramingOptions,
} from '../data/cameraFraming.js';
import { screenShakeScale, traumaFromContact } from './feel.js';
import { entityWeaponBlocked } from '../combat/runtime.js';
import { laneWriteSetting } from '../core/simLaneSharedCommands.js';
import {
  createLatchSpring,
  stepBoostLag,
  stepLatchSpring,
} from '../presentation/flightOverheadMath.js';
import { resolveSteeringView, racingRigOf } from '../systems/racingSteer.js';
import { createRacingCameraBlend, stepRacingCameraBlend } from './racingCameraBlend.js';
import {
  clampFocusOffsetToScreenFraction,
  clampFocusToCentralView,
  createCameraFramingState,
  resetCameraFramingState,
  reprojectCameraFramingState,
  stepCameraFraming,
} from './cameraFraming.js';
// The settled chase-framing derivation (speed-zoom, threat/tether/gyre composition,
// safe-rect, zoom ceilings) lives in src/render/tabletopPolicy.js — a Three-free module
// the sim-lane projector (tableWorldToScreen) also consumes, so the worker's analytic
// frustum and this rig read ONE source. Re-exported here for every existing importer.
import {
  chaseCompositionMotionScale,
  ACTIVE_ATTACKER_LOOKAHEAD_SCALE,
  CAMERA_ZOOM_MIN,
  CAMERA_ZOOM_MAX,
  COMPOSITION_ZOOM_MAX,
  SPEED_ZOOM_SPEED_SMOOTHING_S,
  SPEED_ZOOM_MIN,
  resolveChaseBaseZoom,
  recenterBiasScale,
  resolveAimLead,
  clampFocusToPlayerSafeRect,
  resolveSpeedZoomFactor,
  resolveExceptionalSpeedZoomFactor,
  stepBoostZoomFactor,
  resolveInitialChaseZoom,
  playerHasActiveAttackerFraming,
  resolveCombatCompositionZoomCap,
  resolveChaseComposition,
  DEFAULT_ZOOM,
  CONTEXT_ZOOM_LERP,
  COMPOSITION_BIAS_LERP,
  COMPOSITION_BIAS_SLEW,
  LOOKAHEAD_LEAD_S,
  LOOKAHEAD_LEAD_MAX_WU,
  LOOKAHEAD_LEAD_SMOOTHING_S,
} from './tabletopPolicy.js';
export {
  chaseCompositionMotionScale,
  CONTEXT_ZOOM_MAX,
  resolveThreatZoomBias,
  CONTEXT_ZOOM_DAMP_HALF_LIFE_S,
  ACTIVE_ATTACKER_LOOKAHEAD_SCALE,
  COMPOSITION_THREAT_STICK_S,
  COMPOSITION_THREAT_STICK_CLOSER,
  CAMERA_ZOOM_MIN,
  CAMERA_ZOOM_MAX,
  COMPOSITION_ZOOM_MAX,
  GROUP_FIT_RANGE_WU,
  GYRE_COMPOSITION_ZOOM_MAX,
  GYRE_COMPOSITION_RELEASE_S,
  GYRE_BOWL_COMPOSITION_ZOOM_MAX,
  SPEED_ZOOM_SPEED_SMOOTHING_S,
  SPEED_ZOOM_SAMPLE_INTERVAL,
  SPEED_ZOOM_MIN,
  SPEED_ZOOM_MAX,
  PHYSICS_EARNED_SPEED_ZOOM_MAX,
  PHYSICS_EARNED_SPEED_RATIO_MAX,
  BOOST_CAMERA_ZOOM_TARGET,
  BOOST_CAMERA_ZOOM_RISE,
  BOOST_CAMERA_ZOOM_FALL,
  BOOST_CAMERA_ZOOM_LERP,
  CHASE_ZOOM_DEFAULT,
  CHASE_ZOOM_CLOSE,
  recenterBiasScale,
  clampFocusToPlayerSafeRect,
  resolveSpeedZoomFactor,
  resolveExceptionalSpeedZoomFactor,
  stepBoostZoomFactor,
  resolveInitialChaseZoom,
  playerHasActiveAttackerFraming,
  resolveCombatCompositionZoomCap,
  resolveChaseComposition,
} from './tabletopPolicy.js';

// M2 floating origin: chase focus / camera pose are frame-local. Entity.pos stays galactic-global.
const _frameOriginScratch = { x: 0, z: 0 };
const _playerLocalScratch = { x: 0, z: 0 };
const _playerLocalProxy = { pos: _playerLocalScratch };

/**
 * Resolve the frame-local anchor the chase camera tracks. The presented mesh pose (frame-local,
 * already interpolated across the same snapshot-fence span syncEntityViews used this frame) is the
 * only anchor that cannot disagree with the drawn hull: sim prevPos→pos covers exactly one tick,
 * while a presented pack can span several on a catch-up frame — anchoring to the narrower span reads
 * as the hull jigging forward/back against the camera. Without a presented pose, fall back to the
 * same prevPos→pos interpolation the fence would produce for a single-tick pack.
 */
function resolvePlayerAnchorLocal(p, alpha, frameOrigin, presentedLocal, out) {
  if (presentedLocal && Number.isFinite(presentedLocal.x) && Number.isFinite(presentedLocal.z)) {
    out.x = presentedLocal.x;
    out.z = presentedLocal.z;
    return out;
  }
  const prevValid = p.prevPos && Number.isFinite(p.prevPos.x) && Number.isFinite(p.prevPos.z);
  const distSq = prevValid ? (p.pos.x - p.prevPos.x) ** 2 + (p.pos.z - p.prevPos.z) ** 2 : 0;
  if (prevValid && alpha < 1 && distSq < 400 * 400) {
    return interpolateGlobalToFrame(p.prevPos, p.pos, alpha, frameOrigin, out);
  }
  return globalToFrame(p.pos, frameOrigin, out);
}

// Chase lookAt retain: follow() writes eye then lookAt every frame. Once focus/zoom/kick
// settle, eye+target are bit-identical and Three Object3D.lookAt still pays
// updateWorldMatrix + Matrix4.lookAt + setFromRotationMatrix. Cache the base look quat and
// restore it on unchanged eye/target; roll/shake still post-multiply after. Soft-GPU fps not claimed.
let CHASE_LOOKAT_RETAIN = true;
export function setChaseLookAtRetainForBench(enabled) {
  CHASE_LOOKAT_RETAIN = enabled !== false;
  return CHASE_LOOKAT_RETAIN;
}
export function getChaseLookAtRetainForBench() {
  return CHASE_LOOKAT_RETAIN !== false;
}

// Quiet chase drift used to miss lookAt retain every frame: eye/target floats creep
// by ≪ chase distance, so bit-identical keys never matched in flight (#72 settled-only).
// Quantize the retain KEY (not the lookAt inputs) to the same 0.25 WU cell as
// authored-instance / presentation-query / clearance-floor retain. Exact floats still
// drive Three lookAt on cell change. At typical chase distance (~100–300 WU) a one-cell
// delay is sub-degree. Soft-GPU fps not claimed.
const CHASE_LOOKAT_RETAIN_POS_QUANT_WU = 0.25;
let CHASE_LOOKAT_RETAIN_POS_QUANTIZE = true;
export function setChaseLookAtRetainPosQuantizeForBench(enabled) {
  CHASE_LOOKAT_RETAIN_POS_QUANTIZE = enabled !== false;
  return CHASE_LOOKAT_RETAIN_POS_QUANTIZE;
}
export function getChaseLookAtRetainPosQuantizeForBench() {
  return CHASE_LOOKAT_RETAIN_POS_QUANTIZE !== false;
}
function quantizeChaseLookAtRetainPos(value) {
  if (CHASE_LOOKAT_RETAIN_POS_QUANTIZE === false) return value;
  const q = CHASE_LOOKAT_RETAIN_POS_QUANT_WU;
  return Math.round(value / q) * q;
}

/**
 * Apply chase look-at. Caller must set cam.position to (eyeX,eyeY,eyeZ) first.
 * cache bag (per camera): { eyeX, eyeY, eyeZ, targetX, targetZ, baseQuat }.
 * Retain keys may be quantized (0.25 WU); lookAt always uses exact floats.
 * Returns true when Three lookAt ran; false when the cached base quat was restored.
 */
export function applyChaseLookAt(cam, eyeX, eyeY, eyeZ, targetX, targetZ, cache = null) {
  if (!cam) return false;
  const tx = Number.isFinite(targetX) ? targetX : 0;
  const tz = Number.isFinite(targetZ) ? targetZ : 0;
  const qEyeX = quantizeChaseLookAtRetainPos(eyeX);
  const qEyeY = quantizeChaseLookAtRetainPos(eyeY);
  const qEyeZ = quantizeChaseLookAtRetainPos(eyeZ);
  const qTx = quantizeChaseLookAtRetainPos(tx);
  const qTz = quantizeChaseLookAtRetainPos(tz);
  if (CHASE_LOOKAT_RETAIN && cache && cache.baseQuat
      && qEyeX === cache.eyeX && qEyeY === cache.eyeY && qEyeZ === cache.eyeZ
      && qTx === cache.targetX && qTz === cache.targetZ) {
    cam.quaternion.copy(cache.baseQuat);
    return false;
  }
  cam.lookAt(tx, 0, tz);
  if (cache) {
    if (!cache.baseQuat) cache.baseQuat = cam.quaternion.clone();
    else cache.baseQuat.copy(cam.quaternion);
    cache.eyeX = qEyeX;
    cache.eyeY = qEyeY;
    cache.eyeZ = qEyeZ;
    cache.targetX = qTx;
    cache.targetZ = qTz;
  }
  return true;
}
const SHAKE_POS_MAX = 1.55;
// Shake noise resample interval. Fixed so the shake's frequency content is the same on a 30 Hz and a
// 144 Hz display; only the amplitude envelope follows trauma decay. 32 Hz reads as a hard rattle
// without aliasing into a visible strobe at the low end.
const SHAKE_NOISE_STEP_S = 1 / 32;
const MOTION_REDUCE_SHAKE_SCALE = 0.25;
export const MASSLINE_RELEASE_ZOOM_MIN = 0.06;
export const MASSLINE_RELEASE_ZOOM_MAX = 0.14;
export const MASSLINE_RELEASE_ZOOM_DURATION_S = 0.65;
// G18-03 — the release beat is a directed pull along the throw: ~3 world units on the shared
// impact-kick envelope (the ~0.12 s pull the packet asks for), in every mode the Line works.
export const MASSLINE_RELEASE_PULL_WU = 3;
const TRAUMA_DECAY_PER_S = 1.8;
const MAX_MOMENTUM_TRAUMA = 0.5;
// PQ-159.00 impact kick: a DIRECTED, translational jolt — the whole frame slides a few world units
// in the direction the hull was knocked, then eases back. Scalar trauma shake cannot express a
// shove direction; this channel is fed only by the momentum-scaled collision beat in feel.js.
// Envelope/applied split mirrors the FOV punch doctrine: the authored impulse is the envelope, the
// camera-carried offset rises toward it at a bounded rate, and the envelope only decays once the
// applied offset has caught the peak — spectacle lands in full, the projection never thrashes.
export const IMPACT_KICK_RISE_WU_S = 110;   // applied offset rate limit; a max kick peaks in ~2 frames
export const IMPACT_KICK_DECAY_PER_S = 7.5; // envelope decay once the applied offset has caught it
export const IMPACT_KICK_WU_MAX = 4;        // absolute displacement ceiling, world units
// PQ-159.02 camera hold / death cam. Presentation-only: follow pose freezes, sim state is untouched.
export const CAMERA_HOLD_S = 0.15;
export const DEATH_CAM_HOLD_S = 1.2;
export const DEATH_CAM_PUSH_ZOOM = 0.22;

// PQ-159.03 photo mode. Free camera + exposure live on the chase controller; filters stay off
// unless the player turns them on. Capture lives on the pause surface.
export const PHOTO_EXPOSURE_DEFAULT = 1;
export const PHOTO_EXPOSURE_MIN = 0.35;
export const PHOTO_EXPOSURE_MAX = 2.2;
export const PHOTO_FILTERS_DEFAULT = false;
// FB-085 photo filters: the looks' authored parameters live in ONE place — PHOTO_FILTER_LOOKS in
// src/render/post/spaceRenderGraph.js, whose first entry is the default — and only the selection
// half (default id, cycle order) lives here beside the photo-mode state it feeds.
export const PHOTO_FILTER_LOOK_DEFAULT = 'chrome';
export const PHOTO_FILTER_LOOK_ORDER = Object.freeze(['chrome', 'warm', 'mono']);

/** The next authored look id in cycle order (photo overlay's Look control). */
export function cyclePhotoFilterLook(current) {
  const order = PHOTO_FILTER_LOOK_ORDER;
  const at = order.indexOf(current);
  return order[(at + 1 + order.length) % order.length];
}
export const PHOTO_PAN_SPEED_WU_S = 90;
export const PHOTO_MODE_SEED = 15903;
/** Open the chase frame a little so a store still has air around the hull. */
export const PHOTO_STORE_ZOOM_FACTOR = 1.18;
const _KICK_AXES = Object.freeze([
  Object.freeze({ env: 'envX', app: 'x' }),
  Object.freeze({ env: 'envZ', app: 'z' }),
]);

/**
 * Peak-preserving kick integrator (allocation-free; the kick record is mutated in place).
 * `kick = { envX, envZ, x, z }`: envelope is the summed authored impulse per axis, x/z are what the
 * camera carries. Envelope decay waits until applied has caught the peak; applied is rate-limited
 * toward the envelope in both directions so re-kicks and recovery share one slew ceiling.
 */
export function stepCameraKick(kick, dt) {
  if (!kick) return kick;
  const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
  const maxStep = IMPACT_KICK_RISE_WU_S * step;
  for (const axis of _KICK_AXES) {
    let env = Number.isFinite(kick[axis.env]) ? kick[axis.env] : 0;
    let app = Number.isFinite(kick[axis.app]) ? kick[axis.app] : 0;
    const caught = Math.abs(app - env) <= Math.max(1e-4, maxStep * 0.5);
    if (caught || Math.abs(app) >= Math.abs(env) - 1e-4) {
      env = damp(env, 0, IMPACT_KICK_DECAY_PER_S, step);
      if (Math.abs(env) < 0.001) env = 0;
    }
    if (env > app) app = Math.min(env, app + maxStep);
    else if (env < app) app = Math.max(env, app - maxStep);
    if (Math.abs(app) < 0.001) app = 0;
    kick[axis.env] = env;
    kick[axis.app] = app;
  }
  return kick;
}

export function isPhotoModeActive(state) {
  return !!(state && state.render && state.render.photoMode && state.render.photoMode.active);
}

/**
 * FB-085 — push the photo-mode filter truth onto the render graph's grade stage (the stage
 * itself: src/render/post/spaceRenderGraph.js setPhotoFilters). Reads only; safe when the graph
 * route is not the live one (no renderGraph published, an older graph, or a probe harness).
 * Exported for the focused pin (test/fb-photo-filters.test.mjs).
 */
export function syncPhotoFilterStage(state) {
  const graph = state && state.render && state.render.renderGraph;
  if (!graph || typeof graph.setPhotoFilters !== 'function') return;
  const photo = state.render.photoMode;
  graph.setPhotoFilters({
    enabled: !!(photo && photo.active && photo.filters === true),
    look: photo && typeof photo.filterLook === 'string' ? photo.filterLook : null,
  });
}

export function createPhotoModeState(state, overrides = {}) {
  const cam = state && state.camera;
  const focus = cam && cam.focus;
  const exposure = Number.isFinite(overrides.exposure)
    ? Math.max(PHOTO_EXPOSURE_MIN, Math.min(PHOTO_EXPOSURE_MAX, overrides.exposure))
    : PHOTO_EXPOSURE_DEFAULT;
  return {
    active: true,
    hideHud: true,
    freeCamera: overrides.freeCamera !== false,
    filters: overrides.filters === true,
    filterLook: typeof overrides.filterLook === 'string' ? overrides.filterLook : PHOTO_FILTER_LOOK_DEFAULT,
    exposure,
    focusX: focus && Number.isFinite(focus.x) ? focus.x : finiteOr(overrides.focusX, 0),
    focusZ: focus && Number.isFinite(focus.z) ? focus.z : finiteOr(overrides.focusZ, 0),
    zoom: finiteOr(overrides.zoom, finiteOr(cam && cam.zoom, DEFAULT_ZOOM)),
    inputX: 0,
    inputZ: 0,
    zoomInput: 0,
    panSpeed: PHOTO_PAN_SPEED_WU_S,
  };
}

export function applyPhotoPresentation(state, photo) {
  if (!state) return photo || null;
  if (!state.render) state.render = {};
  const next = photo || createPhotoModeState(state);
  next.active = true;
  next.hideHud = true;
  next.freeCamera = next.freeCamera !== false;
  next.filters = next.filters === true;
  if (!Number.isFinite(next.exposure)) next.exposure = PHOTO_EXPOSURE_DEFAULT;
  state.render.photoMode = next;
  const video = state.settings && (state.settings.video || (state.settings.video = {}));
  if (video) {
    if (!next._prevVideo) {
      next._prevVideo = {
        bloom: video.bloom,
        exposure: video.exposure,
        grade: video.grade,
        vignette: video.vignette,
        grain: video.grain,
      };
    }
    laneWriteSetting(state, 'settings.video.bloom', next.filters === true);
    laneWriteSetting(state, 'settings.video.exposure', next.exposure);
    if (next.filters !== true) {
      laneWriteSetting(state, 'settings.video.grade', 0);
      laneWriteSetting(state, 'settings.video.vignette', 0);
      laneWriteSetting(state, 'settings.video.grain', 0);
    }
  }
  composePhotoStoreFrame(state, next);
  return next;
}

/** Store-page composition: HUD-off, filters off, trauma cleared, frame opened so the still sells. */
export function composePhotoStoreFrame(state, photo) {
  const record = photo || (state && state.render && state.render.photoMode) || null;
  if (!record) return null;
  if (!record._storeComposed) {
    const base = finiteOr(record.zoom, finiteOr(state && state.camera && state.camera.zoom, DEFAULT_ZOOM));
    record.zoom = Math.max(
      CAMERA_ZOOM_MIN,
      Math.min(CAMERA_ZOOM_MAX, base * PHOTO_STORE_ZOOM_FACTOR),
    );
    record.filters = false;
    record._storeComposed = true;
  }
  record.hideHud = true;
  record.freeCamera = record.freeCamera !== false;
  if (!Number.isFinite(record.exposure)) record.exposure = PHOTO_EXPOSURE_DEFAULT;
  if (state && state.camera) state.camera.trauma = 0;
  return record;
}

export function restorePhotoPresentation(state) {
  const photo = state && state.render && state.render.photoMode;
  const video = state && state.settings && state.settings.video;
  if (photo && photo._prevVideo && video) {
    const prev = photo._prevVideo;
    laneWriteSetting(state, 'settings.video.bloom', prev.bloom);
    // Wire folds null for the absent-key restore (readers treat null like undefined).
    laneWriteSetting(state, 'settings.video.exposure', prev.exposure !== undefined ? prev.exposure : null);
    laneWriteSetting(state, 'settings.video.grade', prev.grade !== undefined ? prev.grade : null);
    laneWriteSetting(state, 'settings.video.vignette', prev.vignette !== undefined ? prev.vignette : null);
    laneWriteSetting(state, 'settings.video.grain', prev.grain !== undefined ? prev.grain : null);
  }
  if (state && state.render) {
    state.render.photoMode = { active: false, hideHud: false, freeCamera: false, filters: PHOTO_FILTERS_DEFAULT };
  }
  return state && state.render && state.render.photoMode;
}

export function stepPhotoFreeCamera(photo, input, dt) {
  if (!photo) return photo;
  const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
  const speed = finiteOr(photo.panSpeed, PHOTO_PAN_SPEED_WU_S);
  let ax = finiteOr(photo.inputX, 0);
  let az = finiteOr(photo.inputZ, 0);
  if (input && input.axes) {
    ax += finiteOr(input.axes.x, 0);
    az += finiteOr(input.axes.z, finiteOr(input.axes.y, 0));
  }
  photo.focusX = finiteOr(photo.focusX, 0) + ax * speed * step;
  photo.focusZ = finiteOr(photo.focusZ, 0) + az * speed * step;
  const zoomDelta = finiteOr(photo.zoomInput, 0);
  photo.zoom = Math.max(
    CAMERA_ZOOM_MIN,
    Math.min(CAMERA_ZOOM_MAX, finiteOr(photo.zoom, DEFAULT_ZOOM) + zoomDelta * 110 * step),
  );
  photo.zoomInput = 0;
  if (Number.isFinite(photo.exposure)) {
    photo.exposure = Math.max(PHOTO_EXPOSURE_MIN, Math.min(PHOTO_EXPOSURE_MAX, photo.exposure));
  }
  return photo;
}

const ZOOM_LERP = 4.0;              // /s — F5: the frame must open while the speed is still arriving
// Outward zoom rate cap: opens smoothly at 330 wu/s (at most 5.5 wu/frame at 60 Hz).
const ZOOM_OUT_RATE_MAX_WU_PER_S = 330;
const ZOOM_OUT_STEP_MAX_FRAME_DT = 0.1; // a stall must not turn the rate into an 80 wu cut
// Flyable-ship remaster stills must use this pose: tools/blender/spaceface_chase_camera.py
// (60° tilt, 50° vertical FOV, offset (0, D*sin60, -D*cos60)). Studio beauty cameras do not count.

export const CAMERA_TRAUMA_TUNING = Object.freeze({
  decayPerSecond: TRAUMA_DECAY_PER_S,
  maxMomentumTrauma: MAX_MOMENTUM_TRAUMA,
  motionReduceShakeScale: MOTION_REDUCE_SHAKE_SCALE,
  sources: Object.freeze({
    shieldBreak: 0.3,
    kill: 0.25,
    cruiseDrop: 0.2,
    slingshotRelease: 0.15,
    playerDeath: 1.0,
  }),
});

// G18-03 — the light kill nudge: about 2 world units along the kill direction, riding the
// shared impact-kick envelope (fast rise, ~0.4 s settle tail). Throw-weight ships <= 32 t die
// constantly, so their beat stays translational and small rather than borrowing the zoom kiss.
export const LIGHT_KILL_KICK_WU = 2;

// FB-084 — the kill camera beat scales with victim weight and agrees with the ear. The tier
// boundaries share COLLISION_CUE's acoustic-mass law with collision and kill audio.
// Light kills — the wasp and the throw-weight darts under the law's
// unknown-mass nominal — get the directed nudge (G18-03), not the zoom kiss; medium keeps the
// authored 0.96x/250 ms kiss verbatim; heavy and capital push deeper and hold longer, the
// capital hush already being the ear's side of the same tier.
export const KILL_BEAT_TUNING = Object.freeze({
  tiers: Object.freeze({
    light: Object.freeze({ factor: 0, durationS: 0, holdS: 0, kickWu: LIGHT_KILL_KICK_WU }),
    // The old one-size kill-cam kiss, kept verbatim as the medium tier.
    medium: Object.freeze({ factor: -0.04, durationS: 0.25, holdS: 0, kickWu: 0 }),
    heavy: Object.freeze({ factor: -0.07, durationS: 0.4, holdS: 0.2, kickWu: 0 }),
    capital: Object.freeze({ factor: -0.1, durationS: 0.7, holdS: 0.35, kickWu: 0 }),
  }),
});

/** Cap on the bounded kill-beat trail the camera exposes for probes and tests. */
export const KILL_BEAT_LOG_CAP = 8;

/** Tier from the victim's acoustic mass — the same boundaries COLLISION_CUE pitches by. */
export function resolveKillBeatTier(victimMass, capital = false) {
  if (capital === true) return 'capital';
  const mass = Number.isFinite(victimMass) && victimMass > 0
    ? victimMass
    : COLLISION_CUE.ACOUSTIC_MASS_UNKNOWN;
  if (mass >= COLLISION_CUE.MASS_HEAVY) return 'capital';
  if (mass >= COLLISION_CUE.TIER_HEAVY_MASS) return 'heavy';
  // The light swarm class (wasp 16 through the <=32 throw-weight darts) sits below the law's
  // unknown-mass nominal; those deaths get the small directed nudge, not the zoom kiss.
  if (mass >= COLLISION_CUE.ACOUSTIC_MASS_UNKNOWN) return 'medium';
  return 'light';
}

/**
 * Resolve one kill beat. `victimMass` is the acoustic mass the kill audio ladder keys on;
 * `opts.capital` forces the capital tier (the feel layer's class/radius capital test). Reduced
 * motion keeps the hold (a freeze is not vestibular motion) and drops the zoom.
 */
export function resolveKillBeat(victimMass, opts = {}) {
  const tier = resolveKillBeatTier(victimMass, opts.capital === true);
  const authored = KILL_BEAT_TUNING.tiers[tier];
  const reducedMotion = opts.reducedMotion === true;
  return {
    tier,
    factor: authored.factor,
    durationS: authored.durationS,
    holdS: authored.holdS,
    kickWu: authored.kickWu || 0,
    reducedMotion,
    zoom: !reducedMotion && authored.factor < 0,
    // The light-tier kick is pure vestibular motion like every impactKick — gone under reduce.
    kick: !reducedMotion && (authored.kickWu || 0) > 0,
  };
}

/**
 * Distance falloff for a camera shake raised by a WORLD event (a ship dying somewhere) rather than
 * by something happening to the player.
 *
 * Apply distance falloff to an admitted, positioned hero beat. Proximity does not give generic
 * world destruction a claim on the player's camera.
 *
 * Shape: full strength inside FULL_RADIUS, a 1/d rolloff beyond it, and a linear taper so the
 * contribution reaches exactly zero at CUTOFF_RADIUS instead of trailing off asymptotically. Trauma
 * is squared when it becomes shake amplitude, so mid-range values damp hard already.
 */
export const SHAKE_FULL_RADIUS_WU = 90;
export const SHAKE_CUTOFF_RADIUS_WU = 1200;

export function shakeDistanceAttenuation(distanceWu) {
  const d = Number.isFinite(distanceWu) ? Math.max(0, distanceWu) : 0;
  if (d <= SHAKE_FULL_RADIUS_WU) return 1;
  if (d >= SHAKE_CUTOFF_RADIUS_WU) return 0;
  const rolloff = SHAKE_FULL_RADIUS_WU / d;
  const taper = 1 - (d - SHAKE_FULL_RADIUS_WU) / (SHAKE_CUTOFF_RADIUS_WU - SHAKE_FULL_RADIUS_WU);
  return Math.max(0, Math.min(1, rolloff * taper));
}

/** Route the player's own cues and explicit hero events into the camera's shake budget. */
export function cameraShakeAmountForPlayer(payload, playerPos) {
  const amount = payload?.amount || 0.3;
  const at = payload?.position;
  if (at == null) return amount;
  if (payload.audience !== 'hero') return 0;
  if (!Number.isFinite(at.x) || !Number.isFinite(at.z) || !playerPos) return amount;
  return amount * shakeDistanceAttenuation(Math.hypot(at.x - playerPos.x, at.z - playerPos.z));
}

export function traumaFromMomentumExchange(dp, context = {}) {
  return traumaFromContact(dp, context);
}

export function decayCameraTrauma(trauma, dt) {
  const value = Number.isFinite(trauma) ? Math.max(0, trauma) : 0;
  const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
  return Math.max(0, value - TRAUMA_DECAY_PER_S * step);
}

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function readPlayerEntity(state) {
  const actor = representativePlayer(state);
  if (actor) return actor;
  const entities = state && state.entities;
  if (!entities || typeof entities.get !== 'function') return null;
  return entities.get(state.playerId) || null;
}

function clamp01(value) {
  return Math.max(0, Math.min(1, finiteOr(value, 0)));
}

function dampSlewed(current, target, lerp, maxSpeed, dt) {
  const desired = damp(current, target, lerp, dt);
  const maxStep = Math.max(0, maxSpeed * dt);
  const delta = desired - current;
  if (delta > maxStep) return current + maxStep;
  if (delta < -maxStep) return current - maxStep;
  return desired;
}

/** The OVH-06a camera gate (src/render/shakeAdmission.js), when the host attached one. */
function cameraGateOf(state) {
  const gate = state && state.render && state.render.cameraGate;
  return gate && typeof gate.motion === 'function' ? gate : null;
}

function isMotionReduced(state) {
  return !!(state && state.settings && (
    state.settings.video && state.settings.video.motionReduce
    || state.settings.accessibility && state.settings.accessibility.motionPreference === 'reduce'
  ));
}

export function resolveMasslineReleaseCameraCue(payload, motionReduced = false) {
  let exitSpeed = 0;
  if (payload) {
    if (Number.isFinite(payload.exitSpeed)) {
      exitSpeed = Math.max(0, payload.exitSpeed);
    } else if (Number.isFinite(payload.payloadSpeed)) {
      exitSpeed = Math.max(0, payload.payloadSpeed);
    } else if (payload.velocity && Number.isFinite(payload.velocity.x) && Number.isFinite(payload.velocity.z)) {
      exitSpeed = Math.hypot(payload.velocity.x, payload.velocity.z);
    } else if (Number.isFinite(payload.bonusDv)) {
      exitSpeed = Math.max(0, payload.bonusDv);
    } else if (Number.isFinite(payload.selfSlingBonusDv)) {
      exitSpeed = Math.max(0, payload.selfSlingBonusDv);
    }
  }
  const earned = !!(payload && payload.source === 'massline' && payload.physicsEarned && exitSpeed > 60);
  const strength = clamp01(exitSpeed / 165);
  // G18-03 — the throw direction: the self-sling receipt carries `exitAngle` (the release
  // velocity's azimuth); fall back to a normalized velocity vector when a different receipt
  // supplies one. No usable direction, no pull — the zoom beat still stands on its own.
  let pullDirX = 0;
  let pullDirZ = 0;
  const exitAngle = payload && payload.exitAngle;
  if (Number.isFinite(exitAngle)) {
    pullDirX = Math.cos(exitAngle);
    pullDirZ = Math.sin(exitAngle);
  } else {
    const v = payload && payload.velocity;
    const vx = finiteOr(v && v.x, 0);
    const vz = finiteOr(v && v.z, 0);
    const len = Math.hypot(vx, vz);
    if (len > 1e-6) {
      pullDirX = vx / len;
      pullDirZ = vz / len;
    }
  }
  const hasDir = pullDirX * pullDirX + pullDirZ * pullDirZ > 1e-12;
  return {
    source: 'massline',
    physicsEarned: earned,
    zoomFactor: motionReduced || !earned
      ? 0
      : MASSLINE_RELEASE_ZOOM_MIN
        + (MASSLINE_RELEASE_ZOOM_MAX - MASSLINE_RELEASE_ZOOM_MIN) * strength,
    durationS: motionReduced ? 0 : MASSLINE_RELEASE_ZOOM_DURATION_S,
    pullWu: motionReduced || !earned || !hasDir ? 0 : MASSLINE_RELEASE_PULL_WU,
    pullDirX,
    pullDirZ,
  };
}

export function applyMasslineReleaseCameraCue(cameraController, state, payload = {}) {
  // CX-019 hard laws: zero impact offsets and zero punch zoom on hits. The Line's smooth release
  // tail in cameraFraming.js carries the throw visually without jostling the frame. Adventure keeps
  // the shipped earned-release zoom (0.06..0.14) and recenter; Swarm does not.
  const cue = resolveMasslineReleaseCameraCue(payload, isMotionReduced(state));
  const survival = !!(state && state.run
    && (state.run.kind === 'survival' || state.run.ruleset === 'swarm' || state.run.ruleset === 'scored'));
  const applyCue = cue.physicsEarned && !survival;
  const receipt = {
    schema: 'spaceface.masslineReleaseCameraCue.v1',
    releaseId: payload.releaseId || null,
    source: cue.source,
    physicsEarned: cue.physicsEarned,
    zoomFactor: applyCue ? cue.zoomFactor : 0,
    durationS: applyCue ? cue.durationS : 0,
    pullWu: 0,
    tick: Math.max(0, Math.trunc(finiteOr(state && state.tick, 0))),
  };
  if (applyCue && cameraController && typeof cameraController.easeRecenter === 'function') {
    cameraController.easeRecenter(0.4);
  }
  if (applyCue && cue.zoomFactor > 0 && cameraController && typeof cameraController.pushZoom === 'function') {
    cameraController.pushZoom(cue.zoomFactor, cue.durationS);
  }
  if (state) {
    if (!state.render) state.render = {};
    state.render.lastMasslineReleaseCue = receipt;
  }
  return receipt;
}

// FB-082 — the best moment gets the room. The audio side admits a stunt hush (razor-rated
// release or slingshot apex, one per STUNT_HUSH_GAP_MS) and stamps the shared camera record
// with a tick-marked beat the same tick; the chase camera consumes the stamp once — a release
// push-zoom held for the hush's own envelope. Reduced motion keeps the hush and drops the
// zoom; the hold is a frozen frame, not vestibular motion, so it rides the killCam precedent
// and survives reduce. The beat is push-zoom + hold only: no trauma, no particles.
export const STUNT_HUSH_BEAT_ZOOM = 0.1;
export const STUNT_HUSH_BEAT_ZOOM_DURATION_S = 0.65;
// The hush envelope (HUSH.stunt in audioSystem.js): attack 0.35 + hold 0.28 + release 0.45.
// Audio publishes the total on the beat; this is the fallback when the stamp omits it.
export const STUNT_HUSH_BEAT_HOLD_S = 1.08;
// A beat is "the same tick" while the sim clock has not moved more than one tick past it;
// older stamps are swallowed so a hush can never zoom late.
export const STUNT_HUSH_BEAT_MAX_AGE_TICKS = 1;

export function resolveStuntHushCameraCue(beat, motionReduced = false) {
  const admitted = !!(beat && beat.kind === 'stunt' && Number.isFinite(beat.tick));
  const reduced = motionReduced === true;
  return {
    schema: 'spaceface.stuntHushCameraCue.v1',
    tick: admitted ? Math.trunc(beat.tick) : null,
    zoom: admitted && !reduced,
    zoomFactor: admitted && !reduced ? STUNT_HUSH_BEAT_ZOOM : 0,
    durationS: admitted && !reduced ? STUNT_HUSH_BEAT_ZOOM_DURATION_S : 0,
    holdS: admitted ? Math.max(0, finiteOr(beat.holdS, STUNT_HUSH_BEAT_HOLD_S)) : 0,
    reducedMotion: reduced,
  };
}


export function createChaseCamera(state, viewport = globalThis.window, projectionCamera = null, eventBus = null) {
  const trailerStaging = createTrailerStaging(state, eventBus);
  const foundryOpening = createFoundryOpeningCamera();
  const presentationNow = () => performance.now();
  // Far plane is deep (14k) so distant planets + far star layers render; fog still fades mid-distance.
  const cam = projectionCamera || new THREE.PerspectiveCamera(state.settings.video.fov || 50, viewport.innerWidth / viewport.innerHeight, 1, 14000);
  if (projectionCamera) {
    cam.fov = state.settings.video.fov || 50;
    cam.aspect = viewport.innerWidth / viewport.innerHeight;
    cam.near = 1;
    cam.far = 14000;
    cam.zoom = 1;
    cam.view = null;
    cam.updateProjectionMatrix();
  }
  const c = state.camera;
  c.zoom = resolveInitialChaseZoom(c.zoom);
  c.shakeOffset = new THREE.Vector3();
  c.kickOffset = new THREE.Vector3();
  c.focus = new THREE.Vector3();
  // CX-019 Settings-ready options bag (leadAhead on/off, zoomBand ±%). Kept on camera state so
  // Settings UI (CX-058) can bind straight to it without modifying UI files yet.
  c.options = normalizeCameraFramingOptions(c.options || c.framingOptions);
  const tiltRad = (c.tilt || 60) * Math.PI / 180;
  const offset = new THREE.Vector3();
  const computeOffset = (D) => {
    const distance = finiteOr(D, DEFAULT_ZOOM);
    return offset.set(0, distance * Math.sin(tiltRad), -distance * Math.cos(tiltRad));
  };
  computeOffset(c.zoom);
  cam.position.copy(offset);
  cam.lookAt(0, 0, 0);

  // CX-019 hard law: zero camera rotation. The old bank counter-lean roll and the rotational shake
  // (GR-6) are gone; the horizon and the heading never move.
  let camRoll = 0;
  const ROLL_MAX = 0;
  const ROLL_LERP = 3.6;
  // scratch: retained so applyChaseLookAt's post-lookAt path keeps its shape; never rotated now.
  const _rollQ = new THREE.Quaternion();
  const _FORWARD = new THREE.Vector3(0, 0, -1);
  const _camRight = new THREE.Vector3(1, 0, 0);

  // dynamic zoom — smoothly adapts camera distance to gameplay context
  function resolveBaseZoom() {
    return resolveChaseBaseZoom(c.zoom, state.settings?.video?.chaseClose);
  }
  let _dynamicZoom = resolveBaseZoom();
  // Last manual request seen by follow(). Manual zoom (wheel/pinch/keys/level) must feel
  // StarCraft-instant: when the requested base moves, the displayed distance carries the
  // same ratio immediately, so the ease below only handles AUTOMATIC drift (speed,
  // context, boost) and never lags the player's own hand. Direct state.camera.zoom
  // writes (mobile pinch, swarm level sets) ride the same path — no setZoom bypass.
  let _lastBaseZoom = _dynamicZoom;
  let _speedZoomFactor = SPEED_ZOOM_MIN;
  let _speedZoomSpeedEma = 0;
  let _speedZoomDisplayed = 1;
  let _boostZoomFactor = 1;
  let _velocityLeadX = 0;
  let _velocityLeadZ = 0;
  let _boostLag = 0;
  const _latchSpring = createLatchSpring();

  // Push-zoom: a transient multiplicative nudge to the camera distance for scripted moments (docking
  // fly-in, jump, cutscenes). set with pushZoom(factor, duration): the factor eases in then back out
  // over the duration, multiplying targetZoom during its active window. 0 = inactive. This cooperates
  // with the dynamic-zoom system (it biases the SAME _dynamicZoom the rest of the game uses) instead
  // of clobbering c.zoom the way the old uiRoot hard-set did.
  let _pushZoom = 0;          // current multiplicative offset added to the zoom factor (0 = none)
  let _pushZoomDecay = 0;     // per-second decay rate (derived from duration at push)
  let _pushZoomPeak = 0;      // rise target while easing in; 0 once the peak has been reached
  let _pushZoomRise = 0;      // per-second rise rate (derived from duration at push)
  let _pushZoomHoldS = 0;     // seconds an establishing push holds wide before it eases back
  // CX-019 hard law: zero camera shake. Trauma is still accepted at the API chokepoint so the
  // OVH-06a gate ledger keeps counting causes, but it never moves the camera again.
  let _shakeNoiseT = 0;
  const _shakeNoise = [0, 0, 0, 0];   // posX, posZ, roll, pitch — permanently zero (CX-019)
  // CX-019 hard law: zero impact offsets. The kick envelope still records the authored impulse (for
  // diagnostics), but the applied offset is never written to the camera pose.
  const _kick = { envX: 0, envZ: 0, x: 0, z: 0 };
  // CX-019: critically damped framing state (lead-ahead, threat bias, fight-extent zoom, Line framing).
  const _framing = createCameraFramingState(0, 0, _dynamicZoom);
  // FR-5: transient recenter after boost-release / tether-slingshot. While active, the lookahead +
  // aim + composition bias is scaled down so the frame glides to player-centered instead of the
  // sudden velocity change snapping the lookahead. Decays over its window with an ease-out.
  let _recenterT = 0;         // seconds remaining in the recenter window
  let _recenterDur = 0;       // total window length (for the ease fraction)
  let _snappedPlayerId = null;
  // Predictive obstacle glide (cameraGlide.js). Owns clearance via the column-addressable roof query.
  const _glide = createCameraGlide();
  let _sightlineLift = 0;
  const _racingBlend = createRacingCameraBlend();
  const _racingRig = {};
  const _racingMotion = { vx: NaN, vz: NaN };
  const _overheadPose = {};
  const _racingPose = {};
  let _exceptionalHold = 0;
  let _fieldBuildActive = false;
  let _fieldBuildBlend = 0;
  let _fieldBuildPanX = 0;
  let _fieldBuildPanZ = 0;
  let _fieldBuildZoomMult = 2.35;
  let _anchorHoldX = 0;
  let _anchorHoldZ = 0;
  let _anchorHoldSimX = 0;
  let _anchorHoldSimZ = 0;
  let _anchorHoldValid = false;
  // Retained chase lookAt base quat — see applyChaseLookAt.
  const _lookAtCache = {
    eyeX: NaN, eyeY: NaN, eyeZ: NaN, targetX: NaN, targetZ: NaN, baseQuat: null,
  };
  let _compositionBiasX = 0;
  let _compositionBiasZ = 0;
  // CX-019: the legacy composition still owns Flyby Focus and group fit. Its bias is carried
  // separately from the new framing's threat/Line bias so the two cannot clobber each other.
  let _legacyBiasX = 0;
  let _legacyBiasZ = 0;
  let _gyreBiasX = 0;
  let _gyreBiasZ = 0;
  let _contextZoomBias = 0;
  let _contextMinZoom = 0;
  let _contextZoomCap = COMPOSITION_ZOOM_MAX;
  let _gyreBowlActive = false;
  let _dynamicNear = cam.near;
  // U13 sticky composed-threat bag — keeps dense furball bias from thrashing every frame.
  const _compositionSticky = { id: null, remainS: 0, wasActive: false };
  const cameraDirector = createCameraDirector();
  adoptFlybyHandoffDirector(cameraDirector);
  let _holdT = 0;
  let _deathCam = false;
  // FB-084 bounded kill-beat trail (probe/test surface; never read by gameplay).
  const _killBeatLog = [];
  // FB-082 stunt-hush beats: last consumed stamp + bounded trail (same surface as the kill log).
  let _stuntHushTick = -1;
  const _stuntHushLog = [];
  let _directorFrame = cameraDirector.output;
  let _industrialZoomRevision = 0;
  const _directorView = {
    followX: 0,
    followZ: 0,
    playerLocalX: NaN,
    playerLocalZ: NaN,
    followZoom: DEFAULT_ZOOM,
    fov: cam.fov,
    baseFov: cam.fov,
    aspect: cam.aspect,
    tiltDeg: c.tilt || 60,
    dt: 0,
  };
  // FOLLOW runs every rendered frame. Keep its temporary value records camera-owned so ordinary
  // flight does not manufacture garbage merely to pass the same numbers between pure calculations.
  // Exported helpers still allocate by default; only this live route opts into reusable outputs.
  const _aimLeadScratch = { x: 0, z: 0 };
  const _compositionFocusScratch = { x: 0, z: 0 };
  const _compositionScratch = {
    x: 0,
    z: 0,
    nearbyEnemies: 0,
    hasThreatFocus: false,
    hasActiveAttacker: false,
    hasTetherFocus: false,
    zoomBias: 0,
    minZoom: 0,
  };
  const _tetherAnchorScratch = { x: 0, z: 0 };
  const _safeFocusInputScratch = { x: 0, z: 0 };
  const _safeFocusOptionsScratch = { zoom: DEFAULT_ZOOM, fov: cam.fov, aspect: cam.aspect };
  const _safeFocusScratch = { x: 0, z: 0, clamped: false, safeX: 0, safeZ: 0 };
  const _framingView = {
    frameOriginX: 0,
    frameOriginZ: 0,
    baseZoom: DEFAULT_ZOOM,
    fov: cam.fov,
    aspect: cam.aspect,
    tiltDeg: c.tilt || 60,
    motionReduced: false,
  };
  const _centralClampScratch = { x: 0, z: 0, clampedX: false, clampedZ: false, clamped: false };
  const _screenOffsetClampScratch = { x: 0, z: 0, clamped: false, screenFraction: 0, projection: {} };

  function snapToEntity(p) {
    if (!p || !p.pos || !Number.isFinite(p.pos.x) || !Number.isFinite(p.pos.z)) return false;
    const frameOrigin = readFrameOrigin(state, _frameOriginScratch);
    globalToFrame(p.pos, frameOrigin, _playerLocalScratch);
    const px = _playerLocalScratch.x;
    const pz = _playerLocalScratch.z;
    c.focus.set(px, 0, pz);
    _dynamicZoom = resolveBaseZoom();
    _lastBaseZoom = _dynamicZoom;
    _dynamicNear = 1;
    if (cam.near !== 1) {
      cam.near = 1;
      cam.updateProjectionMatrix();
    }
    _speedZoomFactor = 1;
    _speedZoomSpeedEma = 0;
    _speedZoomDisplayed = 1;
    _gyreBowlActive = false;
    _velocityLeadX = 0;
    _velocityLeadZ = 0;
    _legacyBiasX = 0;
    _legacyBiasZ = 0;
    resetCameraFramingState(_framing, px, pz, _dynamicZoom);
    // A snap is a teleport; any in-flight kick would read as the world sliding after a cut.
    _kick.envX = 0; _kick.envZ = 0; _kick.x = 0; _kick.z = 0;
    if (c.kickOffset) c.kickOffset.set(0, 0, 0);
    if (c.shakeOffset) c.shakeOffset.set(0, 0, 0);
    c.trauma = 0;
    resetCameraGlide(_glide);
    _exceptionalHold = 0;
    _anchorHoldValid = false;
    computeOffset(_dynamicZoom);
    cam.position.set(c.focus.x + offset.x, offset.y, c.focus.z + offset.z);
    cam.lookAt(c.focus.x, 0, c.focus.z);
    _lookAtCache.eyeX = NaN;
    cam.updateMatrixWorld(true);
    _directorFrame = cameraDirector.reset(px, pz, _dynamicZoom);
    _snappedPlayerId = p.id;
    return true;
  }

  // Sim-lane visibility transport (round-4): stamp the DISPLAYED pose every
  // follow — the frame-local eye, the post-lookAt/post-roll/post-shake
  // orientation, the steering view kind + eased blend, and the displayed
  // fov/near/far — plus the frame origin every local coordinate on the record
  // (c.focus, the eye) belongs to. appendCameraFrame ships the record
  // verbatim; because the origin travels with the frame it describes, a
  // floating-origin hop between stamp and apply can never shift the worker's
  // visibility answer. The scalar envelope above (displayedZoom, factor) is a
  // projection input, not a pose — this is the pose.
  function stampDisplayedPose(viewKind, viewMix) {
    const poseOrigin = readFrameOrigin(state, _frameOriginScratch);
    c.frameOriginX = poseOrigin.x;
    c.frameOriginZ = poseOrigin.z;
    c.viewKind = viewKind;
    c.viewMix = viewMix;
    c.eyeX = cam.position.x;
    c.eyeY = cam.position.y;
    c.eyeZ = cam.position.z;
    c.quatX = cam.quaternion.x;
    c.quatY = cam.quaternion.y;
    c.quatZ = cam.quaternion.z;
    c.quatW = cam.quaternion.w;
    c.displayFov = cam.fov;
    c.displayNear = cam.near;
    c.displayFar = cam.far;
    c.fieldRunwaySectorId = state.run?.kind === 'adventure' ? state.world?.currentSectorId ?? null : null;
    if (c.fieldRunwaySectorId != null) {
      c.fieldRunwayEnterSerial = state.world.enterSerial;
      c.fieldRunwayPlayerId = state.playerId;
      c.fieldRunwayPlayerGeneration = state.entities?.get(state.playerId)?.occupantGeneration;
    }
  }

  let lastOpeningZoomRequest = c.zoom;

  return {
    obj: cam,
    addTrauma(amount, cause) {
      let a = Number.isFinite(amount) ? Math.max(0, amount) : 0;
      if (a <= 0) return;
      // OVH-06a / R10: with the camera gate attached, every trauma names its cause and the
      // room's causes (and any untagged caller) are refused here, at the one chokepoint.
      const gate = cameraGateOf(state);
      if (gate) { a = gate.motion('trauma', cause, a, state.simTime); if (a <= 0) return; }
      // CX-019 hard law: zero camera shake. The gate still records the admission, but trauma never
      // reaches the camera pose again.
      c.trauma = 0;
    },
    // CX-019 hard law: zero impact offsets. The directed impact kick keeps its API and its gate
    // ledger entry (so refusal counters stay truthful), but never displaces the camera pose.
    impactKick(dirX, dirZ, magnitudeWu, cause) {
      const gate = cameraGateOf(state);
      if (gate) gate.refuse(cause || 'kick', state.simTime, 'kick');
      _kick.envX = 0;
      _kick.envZ = 0;
      _kick.x = 0;
      _kick.z = 0;
      if (c.kickOffset) c.kickOffset.set(0, 0, 0);
    },
    setFramingOptions(opts) {
      c.options = normalizeCameraFramingOptions(opts, c.options || CAMERA_FRAMING_CONFIG.defaultOptions);
      return { ...c.options };
    },
    getFramingOptions() {
      return resolveCameraFramingOptions(state);
    },
    setZoom(z, pilotControlled = true) {
      const next = Math.max(CAMERA_ZOOM_MIN, Math.min(CAMERA_ZOOM_MAX, finiteOr(z, c.zoom || DEFAULT_ZOOM)));
      if (next !== c.zoom) _industrialZoomRevision++;
      if (pilotControlled) foundryOpening.dismiss(state.run);
      c.zoom = next;
      lastOpeningZoomRequest = next;
    },
    applyZoomCommand({ level, delta } = {}) {
      // Swarm's focus owner installs/restores a baseline level. The public zoom controls
      // send deltas. Only a pilot command takes the shot away.
      if (level != null) this.setZoom(level, false);
      else if (delta) this.setZoom(c.zoom + delta);
    },
    snapToPlayer() {
      return snapToEntity(readPlayerEntity(state));
    },
    snapToRestoredPlayer() {
      // The opening frame holds game time. Clear the departing world's pan before
      // following the restored hull, so the same-life Field Build ease cannot carry over.
      _fieldBuildBlend = 0;
      _fieldBuildPanX = 0;
      _fieldBuildPanZ = 0;
      return this.snapToPlayer();
    },
    setFieldBuildMode(active) {
      _fieldBuildActive = !!active;
      if (!_fieldBuildActive && _fieldBuildBlend <= 0.001) {
        _fieldBuildPanX = 0;
        _fieldBuildPanZ = 0;
      }
    },
    panFieldBuild(dx, dz, reset = false) {
      if (reset) {
        _fieldBuildPanX = 0;
        _fieldBuildPanZ = 0;
        return;
      }
      const maxPan = 2200;
      _fieldBuildPanX = Math.max(-maxPan, Math.min(maxPan, _fieldBuildPanX + (Number.isFinite(dx) ? dx : 0)));
      _fieldBuildPanZ = Math.max(-maxPan, Math.min(maxPan, _fieldBuildPanZ + (Number.isFinite(dz) ? dz : 0)));
    },
    setFieldBuildZoomMult(mult) {
      if (Number.isFinite(mult)) _fieldBuildZoomMult = Math.max(1.25, Math.min(4.2, mult));
    },
    getFieldBuildState() {
      return {
        active: _fieldBuildActive,
        blend: _fieldBuildBlend,
        panX: _fieldBuildPanX,
        panZ: _fieldBuildPanZ,
        zoomMult: _fieldBuildZoomMult,
      };
    },
    // M2: on frameOriginSeq change, reproject local focus/camera so the frame does not one-frame jump.
    // Composition biases are relative and stay valid; director absolute focus is shifted by the same delta.
    reprojectFrame(dx, dz) {
      const ox = Number.isFinite(dx) ? dx : 0;
      const oz = Number.isFinite(dz) ? dz : 0;
      if (ox === 0 && oz === 0) return;
      if (c.focus) {
        c.focus.x += ox;
        c.focus.z += oz;
      }
      reprojectCameraFramingState(_framing, ox, oz);
      cam.position.x += ox;
      cam.position.z += oz;
      if (_anchorHoldValid) {
        _anchorHoldX += ox;
        _anchorHoldZ += oz;
      }
      if (cameraDirector && typeof cameraDirector.reprojectFrame === 'function') {
        cameraDirector.reprojectFrame(ox, oz);
      } else if (_directorFrame) {
        _directorFrame.focusX = finiteOr(_directorFrame.focusX, 0) + ox;
        _directorFrame.focusZ = finiteOr(_directorFrame.focusZ, 0) + oz;
      }
      cam.updateMatrixWorld(true);
    },
    composition() { return _directorFrame; },
    // Read-only snapshot of every term that fed this frame's chase zoom and focus. Diagnostic
    // surface for scripts/probe-body-scale.mjs; gameplay never reads it.
    zoomDiagnostics() {
      return {
        requestedZoom: c.zoom,
        baseZoom: resolveBaseZoom(),
        dynamicZoom: _dynamicZoom,
        composedZoom: c.composedZoom,
        speedZoomFactor: _speedZoomFactor,
        speedZoomDisplayed: _speedZoomDisplayed,
        speedEmaWu: _speedZoomSpeedEma,
        contextZoomBias: _contextZoomBias,
        contextMinZoom: _contextMinZoom,
        contextZoomCap: _contextZoomCap,
        boostZoomFactor: _boostZoomFactor,
        pushZoom: _pushZoom,
        holdS: _holdT,
        velocityLeadX: _velocityLeadX,
        velocityLeadZ: _velocityLeadZ,
        compositionBiasX: _compositionBiasX,
        compositionBiasZ: _compositionBiasZ,
        gyreBiasX: _gyreBiasX,
        gyreBiasZ: _gyreBiasZ,
        gyreBowl: _gyreBowlActive,
        legacyBiasX: _legacyBiasX,
        legacyBiasZ: _legacyBiasZ,
        boostLag: _boostLag,
        latchSpringX: _latchSpring.x,
        latchSpringZ: _latchSpring.z,
        kickX: c.kickOffset ? c.kickOffset.x : 0,
        kickZ: c.kickOffset ? c.kickOffset.z : 0,
        focusX: c.focus ? c.focus.x : 0,
        focusZ: c.focus ? c.focus.z : 0,
        framing: { ..._framing.output },
        options: resolveCameraFramingOptions(state),
        director: _directorFrame ? {
          mode: _directorFrame.mode,
          focusX: _directorFrame.focusX,
          focusZ: _directorFrame.focusZ,
          zoom: _directorFrame.zoom,
          requiredZoom: _directorFrame.requiredZoom,
          targetId: _directorFrame.targetId,
          nearPlane: _directorFrame.nearPlane,
        } : null,
      };
    },
    // pushZoom(factor, durationS): factor>0 pushes the camera OUT (wider), factor<0 pushes IN
    // (tighter) for `durationS`, easing in and out. e.g. pushZoom(0.25, 0.8) widens 25% over 0.8s;
    // pushZoom(-0.04, 0.25) tightens to 0.96x for 0.25s (kill-cam kiss). The effect is additive on
    // top of the dynamic zoom and decays smoothly.
    pushZoom(factor, durationS, opts = null) {
      const f = Number.isFinite(factor) ? factor : 0;
      const d = Math.max(0.05, durationS || 0.5);
      // `from: true` — an establishing shot: the view OPENS at the offset and eases back over
      // `durationS` (nothing to rise into; the first frame is already wide).
      if (opts && opts.from === true) {
        _pushZoom = f;
        _pushZoomPeak = 0;
        _pushZoomDecay = 3.0 / d;
        _pushZoomHoldS = Math.max(0, Number(opts.holdS) || 0);
        // Cut to the wide frame (the eased zoom would otherwise spend the shot widening out).
        if (Number.isFinite(_dynamicZoom) && _dynamicZoom > 0) _dynamicZoom *= (1 + f);
        return;
      }
      // Ease IN to the peak rather than jumping to it. The docstring above has always promised
      // "eases in then back out", but this used to be `_pushZoom = f` — a single-frame step. The
      // biggest caller is uiRoot.js's dock fly-in at pushZoom(-0.45, 1.2), so the camera snapped 45%
      // tighter in one frame and then eased out, which read as a cut rather than a move. The rise is
      // deliberately ~3x the decay rate so the peak still lands early in the window and the overall
      // envelope keeps its old shape; only the discontinuity is gone.
      _pushZoomPeak = f;
      _pushZoomRise = 12.0 / d;
      _pushZoomDecay = 4.0 / d;
    },
    killCam(victimMass, opts = {}) {
      // CX-019 hard laws: zero impact offsets and zero punch zoom on hits/kills.
      // Keep the bounded kill-beat trail for diagnostics, but never kick or zoom-punch the view.
      const beat = resolveKillBeat(victimMass, {
        capital: opts.capital === true,
        reducedMotion: isMotionReduced(state),
      });
      const killGate = cameraGateOf(state);
      const killCause = opts.cause === 'throwKillHeavy' ? 'throwKillHeavy' : 'kill';
      if (killGate) {
        killGate.refuse(killCause, state.simTime, 'killcam');
      }
      _killBeatLog.push({
        tier: beat.tier,
        zoom: false,
        holdS: 0,
        kick: false,
        tick: Number.isFinite(state && state.tick) ? state.tick | 0 : 0,
      });
      if (_killBeatLog.length > KILL_BEAT_LOG_CAP) _killBeatLog.shift();
      return { ...beat, zoom: false, kick: false, holdS: 0 };
    },
    // The bounded kill-beat trail the probe and tests read ("the camera log shows three distinct
    // kill beats"). Oldest first, at most KILL_BEAT_LOG_CAP entries.
    killBeatLog() { return _killBeatLog.slice(); },
    // CX-019: consume stunt-hush stamps without zoom punch or camera offset.
    stuntHushBeat(beat) {
      const cue = resolveStuntHushCameraCue(beat, isMotionReduced(state));
      if (cue.tick == null || cue.tick === _stuntHushTick) return null;
      _stuntHushTick = cue.tick;
      _stuntHushLog.push({ tick: cue.tick, zoom: false, holdS: 0 });
      if (_stuntHushLog.length > KILL_BEAT_LOG_CAP) _stuntHushLog.shift();
      return { ...cue, zoom: false, zoomFactor: 0, durationS: 0, holdS: 0 };
    },
    stuntHushLog() { return _stuntHushLog.slice(); },
    // PQ-159.02: freeze chase composition for `durationS` so a rated moment reads. Reduce-motion
    // skips the hold (same vestibular gate as the kick).
    hold(durationS, cause) {
      if (isMotionReduced(state)) return;
      let d = Math.max(0, finiteOr(durationS, CAMERA_HOLD_S));
      // OVH-06a / R10: hitstop belongs to hero beats only (40-60 ms, once per 0.8 s). A camera
      // hold is presentation-only - the simulation never pauses.
      const gate = cameraGateOf(state);
      if (gate) { d = gate.hitstop(cause, d, state.simTime); if (d <= 0) return false; }
      if (d > _holdT) _holdT = d;
    },
    holdRemaining() { return _holdT; },
    // PQ-159.02 death cam: hold the wreck and ease out so the kill is a picture, not a cut.
    deathCam() {
      // The picture goes overhead even when reduced motion skips the hold and the zoom.
      _deathCam = true;
      if (isMotionReduced(state)) return;
      _holdT = Math.max(_holdT, DEATH_CAM_HOLD_S); // the player's death picture is not collision hitstop
      this.pushZoom(DEATH_CAM_PUSH_ZOOM, DEATH_CAM_HOLD_S);
    },
    isDeathCam() { return _deathCam; },
    // PQ-159.02: the death cam belongs to one death. A new life ends it so the next flight frames normally.
    endDeathCam() {
      if (!_deathCam) return;
      _deathCam = false;
      _holdT = 0;
    },
    // FR-5: ease the camera back to a player-centered pose over durS after a boost-release or a
    // tether slingshot, instead of letting the sudden velocity change snap the lookahead. Respects
    // motionReduce (shortened). Cruise-drop settle stays owned by its own spec2/02 §1 path.
    easeRecenter(durS) {
      const base = Math.max(0.05, Number.isFinite(durS) ? durS : 0.4);
      _recenterDur = isMotionReduced(state) ? base * 0.25 : base;
      _recenterT = _recenterDur;
    },
    // clearanceAt(x, z, y): optional renderer callback returning the lowest world-space Y the
    // camera may occupy at that XZ (the roof of a containing structure) — -Infinity/NaN when the
    // volume above the play plane is free. The floor snaps up instantly and releases downward at
    // CAMERA_CLEARANCE_RELEASE_WU_S, so the camera never eases through geometry or jitters at a
    // roof boundary.
    // Two clocks (worldFrame.js). `dt` is the presented world-frame delta: world-attached motion —
    // impact shake and kick, the impact hold beat, the tether latch spring, the anchor travel
    // budget — integrates on it, so it slows in bullet time and holds when the world holds.
    // `wallDt` is the unscaled present step: the framing the player steers — follow spring, aim and
    // velocity lead, zoom, boost framing, composition — runs on it while the world advances, so the
    // view answers the stick at full speed in bullet time and during the level-up pick, and still
    // stops when the world holds. Photo's free camera runs on wall time while the world is paused.
    // Callers that pass no wall step get the world step for both (the old single-clock contract).
    follow(dt, alphaParam, presentedLocal, clearanceAt, wallDt, foundryCenter) {
      trailerStaging.step(this);
      // Phone pinch writes the request directly so it can use the phone's wider zoom range.
      if (c.zoom !== lastOpeningZoomRequest && state.mode === 'flight' && state.render?.veilLiftCost?.release === true) {
        foundryOpening.dismiss(state.run);
      }
      lastOpeningZoomRequest = c.zoom;
      const worldDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 1 / 15) : 0;
      const wallStepDt = Number.isFinite(wallDt) && wallDt > 0 ? Math.min(wallDt, 1 / 15) : worldDt;
      const frameDt = worldDt > 0 ? wallStepDt : 0;
      const alpha = Number.isFinite(alphaParam)
        ? Math.max(0, Math.min(1, alphaParam))
        : (state.render && Number.isFinite(state.render.interpolationAlpha)
          ? Math.max(0, Math.min(1, state.render.interpolationAlpha))
          : 1);
      const photo = state.render && state.render.photoMode;
      // FB-085: the photo filter stage lives on the render graph; the camera owns the photo-mode
      // state, so every frame it hands the same truth over. Off (the default and the state after
      // photo mode exits) is an idempotent no-op on the graph.
      syncPhotoFilterStage(state);
      // FB-082: an admitted stunt hush stamps the shared camera record the same tick — consume
      // the stamp here so the hush and the room land together, once per admission. A stamp
      // older than the same-tick window is swallowed so a hush can never zoom late.
      const stuntBeat = c.stuntHushBeat;
      if (stuntBeat && Number.isFinite(stuntBeat.tick)) {
        const beatTick = Math.trunc(stuntBeat.tick);
        const simTick = Number(state.tick);
        const age = Number.isFinite(simTick) ? Math.abs(simTick - beatTick) : Infinity;
        if (age <= STUNT_HUSH_BEAT_MAX_AGE_TICKS) {
          this.stuntHushBeat(stuntBeat);
        } else if (beatTick > _stuntHushTick) {
          _stuntHushTick = beatTick;
        }
      }
      if (photo && photo.active && photo.freeCamera !== false) {
        foundryOpening.dismiss(state.run);
        _racingBlend.mix = 0;
        stepPhotoFreeCamera(photo, state.input, wallStepDt);
        c.focus.x = finiteOr(photo.focusX, finiteOr(c.focus.x, 0));
        c.focus.z = finiteOr(photo.focusZ, finiteOr(c.focus.z, 0));
        _dynamicZoom = Math.max(CAMERA_ZOOM_MIN, Math.min(CAMERA_ZOOM_MAX, finiteOr(photo.zoom, _dynamicZoom)));
        computeOffset(_dynamicZoom);
        const renderer = state.render && state.render.renderer;
        if (renderer && Number.isFinite(photo.exposure)) {
          renderer.toneMappingExposure = photo.exposure;
        }
        cam.position.set(c.focus.x + offset.x, offset.y, c.focus.z + offset.z);
        cam.lookAt(c.focus.x, 0, c.focus.z);
        _lookAtCache.eyeX = NaN;
        if (_directorFrame) {
          _directorFrame.mode = CameraDirectorMode.FOLLOW;
          _directorFrame.focusX = c.focus.x;
          _directorFrame.focusZ = c.focus.z;
          _directorFrame.zoom = _dynamicZoom;
        }
        c.composedZoom = _dynamicZoom;
        // Same displayed-pose transport as the chase path: a photo frame is
        // overhead-kind, so the worker's projector answers this picture too.
        stampDisplayedPose('overhead', 0);
        return;
      }
      const packetPlayer = representativePlayer(state);
      const p = packetPlayer || readPlayerEntity(state);
      const playerPoseAlpha = packetPlayer ? 1 : alpha;
      let fx = finiteOr(c.focus.x, 0), fz = finiteOr(c.focus.z, 0);
      let bankForLean = 0;
      let playerSpeed = 0;
      let directorOwnsComposition = false;
      // SF-218: a RECOVER frame is the ended pair lease easing home, not an owning composition.
      // The chase policy keeps running on top of the ease (see the branch below) so "release near
      // another threat" hands the picture to the live attacker with the same damped containment a
      // fight that opens gets, instead of a 0.35 s window at exactly zero containment.
      let recoverEase = false;
      if (p && p.pos && Number.isFinite(p.pos.x) && Number.isFinite(p.pos.z)) {
        if (_snappedPlayerId !== p.id || !Number.isFinite(c.focus.x) || !Number.isFinite(c.focus.z)) {
          snapToEntity(p);
        }
        // Frame-local player target: composition biases stay relative (global deltas === local deltas).
        // Prefer the exact pose the hull was drawn at this frame (the presented mesh position); the
        // prevPos→pos fallback interpolates with render alpha so camera follow and safe-rect clamping
        // match the interpolated player mesh instead of stepping discretely on fixed 60 Hz sim ticks.
        const frameOrigin = readFrameOrigin(state, _frameOriginScratch);
        resolvePlayerAnchorLocal(p, playerPoseAlpha, frameOrigin, presentedLocal, _playerLocalScratch);
        _playerLocalProxy.pos = _playerLocalScratch;
        fx = _playerLocalScratch.x;
        fz = _playerLocalScratch.z;
        const vx = p.vel ? finiteOr(p.vel.x, 0) : 0;
        const vz = p.vel ? finiteOr(p.vel.z, 0) : 0;
        playerSpeed = Math.hypot(vx, vz);
        // A mesh swap can jump without the ship. After a sparse frame, the actual drawn
        // hull can instead be following the ship at a delay. Compare both positions and
        // their travel since the last accepted frame so that delay cannot strand the camera.
        let acceptAnchor = true;
        if (_anchorHoldValid) {
          const dx = fx - _anchorHoldX;
          const dz = fz - _anchorHoldZ;
          const budget = Math.max(120, playerSpeed * worldDt + 80);
          if (Math.hypot(dx, dz) > budget) {
            const simDx = p.pos.x - _anchorHoldSimX;
            const simDz = p.pos.z - _anchorHoldSimZ;
            const meshAgrees = Math.hypot(fx + frameOrigin.x - p.pos.x, fz + frameOrigin.z - p.pos.z) <= 80;
            acceptAnchor = meshAgrees || Math.hypot(dx - simDx, dz - simDz) <= budget;
          }
        }
        if (acceptAnchor) {
          _anchorHoldX = fx;
          _anchorHoldZ = fz;
          // The authority baseline stays global across frame-origin shifts.
          _anchorHoldSimX = p.pos.x;
          _anchorHoldSimZ = p.pos.z;
          _anchorHoldValid = true;
        } else {
          fx = _anchorHoldX;
          fz = _anchorHoldZ;
          _playerLocalScratch.x = fx;
          _playerLocalScratch.z = fz;
        }
        const focusGap = Math.hypot(c.focus.x - fx, c.focus.z - fz);
        if (_directorFrame.mode === CameraDirectorMode.FOLLOW
          && focusGap > Math.max(320, _dynamicZoom * 2.6)) {
          snapToEntity(p);
          // snapToEntity wrote the scratch from the raw pos; restore the presented anchor.
          resolvePlayerAnchorLocal(
            p,
            playerPoseAlpha,
            readFrameOrigin(state, _frameOriginScratch),
            presentedLocal,
            _playerLocalScratch,
          );
          fx = _playerLocalScratch.x;
          fz = _playerLocalScratch.z;
        }
        // Authored base FOV (settings) drives composition geometry.
        const baseFov = Math.max(
          10,
          Math.min(140, finiteOr(state.settings && state.settings.video && state.settings.video.fov, 50)),
        );
        const currentBaseZoom = resolveBaseZoom();
        // Manual-zoom fast path: carry explicit wheel/pinch/level ratio straight onto both
        // _dynamicZoom and the framing zoom spring so manual zoom never lags the player's hand.
        if (Number.isFinite(currentBaseZoom) && currentBaseZoom > 0
          && Number.isFinite(_lastBaseZoom) && _lastBaseZoom > 0
          && currentBaseZoom !== _lastBaseZoom) {
          const manualRatio = currentBaseZoom / _lastBaseZoom;
          if (Number.isFinite(manualRatio) && manualRatio > 0) {
            const zoomCeil = Math.max(COMPOSITION_ZOOM_MAX, currentBaseZoom * 1.25);
            _dynamicZoom = Math.max(CAMERA_ZOOM_MIN, Math.min(zoomCeil, _dynamicZoom * manualRatio));
            _framing.zoomSpring.value = Math.max(
              CAMERA_ZOOM_MIN,
              Math.min(zoomCeil, _framing.zoomSpring.value * manualRatio),
            );
          }
        }
        _lastBaseZoom = currentBaseZoom;

        // CX-019: critically damped B + C + E framing + "the Line frames the swing".
        _framingView.frameOriginX = frameOrigin.x;
        _framingView.frameOriginZ = frameOrigin.z;
        _framingView.baseZoom = currentBaseZoom;
        _framingView.fov = baseFov;
        _framingView.aspect = cam.aspect;
        _framingView.tiltDeg = c.tilt || 60;
        _framingView.motionReduced = isMotionReduced(state);
        _framingView.options = resolveCameraFramingOptions(state, _framingView.options);
        // Legacy compatibility: an explicit lookAhead of 0 disabled the old lead and is still
        // honoured by tests and any mode that wants a dead-centre frame. Production leaves it null.
        if (c.lookAhead === 0) _framingView.options.leadAhead = false;
        const framingOut = stepCameraFraming(
          _framing,
          state,
          p,
          _playerLocalScratch.x,
          _playerLocalScratch.z,
          _framingView,
          frameDt,
        );

        const activeAttacker = framingOut.imminentThreatCount > 0
          || playerHasActiveAttackerFraming(state, p, _compositionSticky);
        // Band-3 velocity lead (ADR D7): a few WU of camera lead along velocity at >5x combat
        // speed. READ from the one published record, never re-derived; motionReduce is already
        // applied by the producer. Under active-attacker framing it scales with ordinary
        // look-ahead so an extreme-speed fight stays readable.
        const combatLookaheadScale = activeAttacker ? ACTIVE_ATTACKER_LOOKAHEAD_SCALE : 1;
        const vl = readVelocityLanguage(state);
        const publishedLeadWU = vl && vl.drive && Number.isFinite(vl.drive.cameraLeadWU)
          ? vl.drive.cameraLeadWU
          : 0;
        if (!framingOut.lineActive && publishedLeadWU > 0 && playerSpeed > 1) {
          const lead = publishedLeadWU * combatLookaheadScale;
          const leadX = (vx / playerSpeed) * lead;
          const leadZ = (vz / playerSpeed) * lead;
          framingOut.focusX += leadX;
          framingOut.focusZ += leadZ;
          framingOut.leadX += leadX;
          framingOut.leadZ += leadZ;
        }
        // The cursor leads the frame (CX-019 proof 2). The old camera applied this before the
        // director; the new solver must keep it or a mouse player loses the thing they are aiming at.
        if (p && !framingOut.lineActive) {
          const aimLead = resolveAimLead(state.input, p, _aimLeadScratch);
          framingOut.focusX += aimLead.x;
          framingOut.focusZ += aimLead.z;
        }
        _velocityLeadX = framingOut.leadX;
        _velocityLeadZ = framingOut.leadZ;
        _compositionBiasX = framingOut.threatBiasX + framingOut.lineBiasX;
        _compositionBiasZ = framingOut.threatBiasZ + framingOut.lineBiasZ;

        // Flyby Focus and group fit remain the legacy composition's job; the new framing owns the
        // ordinary threat lean and the Line. Consume only its containment outputs, and only when it
        // asks for more than the new framing: a live Focus lease or a threat group that will not fit.
        // Give the composition a complete view first — its group-fit zoom depends on the real cap.
        _directorView.fov = baseFov;
        _directorView.baseFov = baseFov;
        _directorView.aspect = cam.aspect;
        _directorView.tiltDeg = c.tilt || 60;
        _directorView.dt = frameDt;
        _directorView.maxZoom = resolveCombatCompositionZoomCap(p, _directorView);
        // Seed at the player, not at the current (already biased) focus: the composition's bias is
        // relative to the player-centred base, and seeding it with its own output would chase a
        // moving target. The returned difference is the absolute offset the legacy frame wants.
        // Gyre SNARE owns the frame when it is live. Calling the legacy composition here as well
        // would double-step its release timer (the gyre branch below calls it again), shortening
        // the 1.6 s bowling payoff by half. Skip it and let the gyre branch be the only caller.
        const gyreActiveNow = !!(state.gyreSnare
          || (_compositionSticky.gyreComposition && _compositionSticky.gyreComposition.remaining > 0));
        _compositionFocusScratch.x = p.pos.x;
        _compositionFocusScratch.z = p.pos.z;
        const composition = gyreActiveNow ? null : resolveChaseComposition(
          state,
          p,
          _compositionFocusScratch,
          _directorView,
          _compositionScratch,
          null,
          _compositionSticky,
        );
        const leaseActive = !!(state.player && state.player.flybyFocus && state.player.flybyFocus.active);
        const groupFitZoom = composition ? Math.max(0, finiteOr(composition.minZoom, 0)) : 0;
        // Only a group that genuinely needs more than double the player's base distance overrides
        // the preferred ±zoomBand. A normal 1-2 attacker fight stays inside the new framing's band;
        // the legacy group fit is the containment backstop for a crowd that cannot fit there.
        const groupOverBand = !!composition
          && groupFitZoom > currentBaseZoom * 2
          && framingOut.fightExtent > 1
          && composition.nearbyEnemies >= 3;
        // An active attacker outside the new framing's imminent set is exactly the old containment
        // contract: keep the thing shooting at you visible even while you work a utility tether.
        const legacyActiveThreat = !!composition
          && composition.hasActiveAttacker
          && groupFitZoom > currentBaseZoom * 2
          && framingOut.imminentThreatCount === 0;
        const needsLegacyContainment = !gyreActiveNow
          && (leaseActive || groupOverBand || legacyActiveThreat);
        if (needsLegacyContainment) {
          const compositionScale = chaseCompositionMotionScale(composition, isMotionReduced(state));
          // The old composition returns an absolute galactic focus that balances player and the
          // leased/grouped bodies. Carry it as an offset from the player, not as a delta on the new
          // framing's already-biased focus (that would double-bias and push the player to the edge).
          const desiredBiasX = (composition.x - p.pos.x) * compositionScale;
          const desiredBiasZ = (composition.z - p.pos.z) * compositionScale;
          _legacyBiasX = dampSlewed(
            _legacyBiasX,
            desiredBiasX,
            COMPOSITION_BIAS_LERP,
            COMPOSITION_BIAS_SLEW,
            frameDt,
          );
          _legacyBiasZ = dampSlewed(
            _legacyBiasZ,
            desiredBiasZ,
            COMPOSITION_BIAS_LERP,
            COMPOSITION_BIAS_SLEW,
            frameDt,
          );
          framingOut.focusX = _playerLocalScratch.x + _legacyBiasX;
          framingOut.focusZ = _playerLocalScratch.z + _legacyBiasZ;
          _contextMinZoom = damp(_contextMinZoom, groupFitZoom, CONTEXT_ZOOM_LERP, frameDt);
          _contextZoomCap = Math.max(COMPOSITION_ZOOM_MAX, groupFitZoom, _contextMinZoom);
        } else {
          _legacyBiasX = damp(_legacyBiasX, 0, COMPOSITION_BIAS_LERP, frameDt);
          _legacyBiasZ = damp(_legacyBiasZ, 0, COMPOSITION_BIAS_LERP, frameDt);
          if (Math.abs(_legacyBiasX) < 0.01) _legacyBiasX = 0;
          if (Math.abs(_legacyBiasZ) < 0.01) _legacyBiasZ = 0;
          // Gyre SNARE owns _contextMinZoom through its own branch below; do not fight it with a
          // second damper toward zero in the same frame.
          if (!gyreActiveNow) {
            _contextMinZoom = damp(_contextMinZoom, 0, CONTEXT_ZOOM_LERP, frameDt);
            if (_contextMinZoom < 0.01) _contextMinZoom = 0;
          }
        }

        // Speed and boost survive the CX-019 rewrite inside the same ±zoomBand envelope as the
        // fight-extent zoom. The resting frame is the calibrated CHASE_ZOOM_DEFAULT (the old
        // speed-zoom's at-cap distance is baked into it), so speed never tightens the picture;
        // physics-earned overspeed and boost only open it, capped at the band.
        _speedZoomSpeedEma = damp(
          _speedZoomSpeedEma,
          playerSpeed,
          1 / SPEED_ZOOM_SPEED_SMOOTHING_S,
          frameDt,
        );
        const rawExceptional = isMotionReduced(state) ? 0 : readOwnedExceptionalSpeed(state);
        if (rawExceptional > 0) {
          _exceptionalHold = Math.min(0.40, _exceptionalHold + frameDt);
        } else {
          _exceptionalHold = 0;
        }
        const exceptionalSpeed = _exceptionalHold >= 0.40 ? rawExceptional : 0;
        _speedZoomFactor = Math.max(1, resolveExceptionalSpeedZoomFactor(exceptionalSpeed, 1));
        _boostZoomFactor = stepBoostZoomFactor(
          _boostZoomFactor,
          !!(p.flags && p.flags.boosting),
          frameDt,
          isMotionReduced(state),
        );
        _contextZoomBias = 0;

        _directorView.followX = framingOut.focusX;
        _directorView.followZ = framingOut.focusZ;
        _directorView.playerLocalX = _playerLocalScratch.x;
        _directorView.playerLocalZ = _playerLocalScratch.z;
        _directorView.followZoom = framingOut.zoom * _speedZoomFactor;
        _directorView.fov = baseFov;
        _directorView.baseFov = baseFov;
        _directorView.aspect = cam.aspect;
        _directorView.tiltDeg = c.tilt || 60;
        _directorView.dt = frameDt;
        _directorView.maxZoom = resolveCombatCompositionZoomCap(p, _directorView);
        _directorView.manualZoomRevision = _industrialZoomRevision;
        _directorView.industrialBlocked = activeAttacker || _deathCam
          || resolveSteeringView(state, { death: _deathCam }) === 'racing';
        // Seed pair entry from the pose the player actually saw last frame, not the director's
        // undamped FOLLOW request. Functional pair framing is identical under reduced motion.
        if (_directorFrame.mode === CameraDirectorMode.FOLLOW) {
          _directorFrame = cameraDirector.syncFollow(c.focus.x, c.focus.z, _dynamicZoom);
        }
        _directorFrame = cameraDirector.step(frameDt, state, p, _directorView);
        recoverEase = _directorFrame.mode === CameraDirectorMode.RECOVER;
        directorOwnsComposition = _directorFrame.mode !== CameraDirectorMode.FOLLOW;
        if (directorOwnsComposition) {
          fx = _directorFrame.focusX;
          fz = _directorFrame.focusZ;
          _contextMinZoom = 0;
          if (recoverEase || _directorFrame.mode === CameraDirectorMode.TETHER_PAIR) {
            const clampedDir = clampFocusToCentralView(
              fx,
              fz,
              _playerLocalScratch.x,
              _playerLocalScratch.z,
              finiteOr(_directorFrame.zoom, _dynamicZoom),
              baseFov,
              cam.aspect,
              c.tilt || 60,
              CAMERA_FRAMING_CONFIG,
              _centralClampScratch,
            );
            fx = clampedDir.x;
            fz = clampedDir.z;
          }
        } else {
          fx = framingOut.focusX;
          fz = framingOut.focusZ;
          // Preserve Gyre Snare power composition when the player is actively beaming/holding or
          // bowling a Gyre clump (mouth sits 200+ WU ahead of the ship). Inactive in ordinary flight.
          const hasGyreState = !!(state.gyreSnare || (_compositionSticky.gyreComposition && _compositionSticky.gyreComposition.remaining > 0));
          if (hasGyreState) {
            _compositionFocusScratch.x = fx + frameOrigin.x;
            _compositionFocusScratch.z = fz + frameOrigin.z;
            const gyreComp = resolveChaseComposition(
              state,
              p,
              _compositionFocusScratch,
              _directorView,
              _compositionScratch,
              _tetherAnchorScratch,
              _compositionSticky,
            );
            if (gyreComp.hasGyreFocus) {
              const desiredGyreX = gyreComp.x - _compositionFocusScratch.x;
              const desiredGyreZ = gyreComp.z - _compositionFocusScratch.z;
              const gyreRate = gyreComp.hasGyreBowlFocus ? 30 : COMPOSITION_BIAS_LERP;
              const gyreSlew = gyreComp.hasGyreBowlFocus ? 1800 : COMPOSITION_BIAS_SLEW;
              _gyreBiasX = dampSlewed(_gyreBiasX, desiredGyreX, gyreRate, gyreSlew, frameDt);
              _gyreBiasZ = dampSlewed(_gyreBiasZ, desiredGyreZ, gyreRate, gyreSlew, frameDt);
              // Open to the authored gyre ceiling while the snare owns the frame. Holding needs the
              // mouth and payload; the bowling payoff needs the ball's whole flight. Using the
              // ceiling for both gives the launch the head start the 330 WU/s rate limit needs.
              const gyreZoomTarget = Math.max(
                Math.max(0, finiteOr(gyreComp.minZoom, 0)),
                Math.max(0, finiteOr(gyreComp.maxZoom, 0)),
              );
              _contextMinZoom = damp(
                _contextMinZoom,
                gyreZoomTarget,
                gyreComp.hasGyreBowlFocus ? 10 : CONTEXT_ZOOM_LERP,
                frameDt,
              );
              _contextZoomCap = Math.max(_directorView.maxZoom, gyreComp.maxZoom || 0, _contextMinZoom);
              _gyreBowlActive = gyreComp.hasGyreBowlFocus === true
                && !!(state.gyreSnare && state.gyreSnare.phase === 'launching');
              fx += _gyreBiasX;
              fz += _gyreBiasZ;
              // The launched ball is the payoff. Bias the frame to the player/ball midpoint while
              // the ball is live so a shot crossing the edge cannot leave the picture between the
              // composition's fit steps.
              const bowlBall = state.gyreSnare && state.gyreSnare.ballPos;
              if (gyreComp.hasGyreBowlFocus && bowlBall
                && Number.isFinite(bowlBall.x) && Number.isFinite(bowlBall.z)) {
                const midX = (fx + (bowlBall.x - frameOrigin.x)) * 0.5;
                const midZ = (fz + (bowlBall.z - frameOrigin.z)) * 0.5;
                fx = dampSlewed(fx, midX, 20, 1200, frameDt);
                fz = dampSlewed(fz, midZ, 20, 1200, frameDt);
              }
            } else {
              _gyreBiasX = damp(_gyreBiasX, 0, CONTEXT_ZOOM_LERP, frameDt);
              _gyreBiasZ = damp(_gyreBiasZ, 0, CONTEXT_ZOOM_LERP, frameDt);
              _gyreBowlActive = false;
              _contextMinZoom = damp(_contextMinZoom, 0, CONTEXT_ZOOM_LERP, frameDt);
              if (_contextMinZoom < 0.01) _contextMinZoom = 0;
              if (Math.abs(_gyreBiasX) < 0.01) _gyreBiasX = 0;
              if (Math.abs(_gyreBiasZ) < 0.01) _gyreBiasZ = 0;
              fx += _gyreBiasX;
              fz += _gyreBiasZ;
            }
          } else {
            _gyreBiasX = 0;
            _gyreBiasZ = 0;
            _gyreBowlActive = false;
            // Legacy Focus/group-fit containment owns _contextMinZoom when it is active; its
            // own branch decays it to zero when it is not. Do not zero it here.
          }
          // The player's hull must never enter the instrument panel or minimap boxes because of
          // the camera's own offset (CX-019 proof 3). This is the shipped safe-rect owner, restored.
          // A live Line owns the frame (both ends must stay in view), so its swing is exempt: the
          // Line framing test is the stronger containment there.
          if (!framingOut.lineActive) {
            _safeFocusInputScratch.x = fx;
            _safeFocusInputScratch.z = fz;
            _safeFocusOptionsScratch.zoom = _dynamicZoom;
            _safeFocusOptionsScratch.fov = baseFov;
            _safeFocusOptionsScratch.aspect = cam.aspect;
            const safeFocus = clampFocusToPlayerSafeRect(
              _safeFocusInputScratch,
              _playerLocalProxy,
              _safeFocusOptionsScratch,
              _safeFocusScratch,
            );
            fx = safeFocus.x;
            fz = safeFocus.z;
          }
        }
        // CX-019 hard law: zero camera rotation (bankForLean is permanently 0).
        bankForLean = 0;
      }
      const holding = _holdT > 0;
      if (holding) {
        _holdT = Math.max(0, _holdT - worldDt);
        fx = finiteOr(c.focus.x, fx);
        fz = finiteOr(c.focus.z, fz);
      }
      fx = finiteOr(fx, finiteOr(c.focus.x, 0));
      fz = finiteOr(fz, finiteOr(c.focus.z, 0));
      // Focus is already critically damped by _framing.focusSpring (FOLLOW) or eased by
      // cameraDirector; write directly without double-damping.
      c.focus.x = fx;
      c.focus.z = fz;
      if (!Number.isFinite(c.focus.x)) c.focus.x = fx;
      if (!Number.isFinite(c.focus.z)) c.focus.z = fz;

      // --- dynamic zoom ---
      const baseZoom = resolveBaseZoom();
      if (!(p && p.pos)) {
        if (Number.isFinite(baseZoom) && baseZoom > 0
          && Number.isFinite(_lastBaseZoom) && _lastBaseZoom > 0
          && baseZoom !== _lastBaseZoom) {
          const manualRatio = baseZoom / _lastBaseZoom;
          if (Number.isFinite(manualRatio) && manualRatio > 0) {
            _dynamicZoom = Math.max(
              CAMERA_ZOOM_MIN,
              Math.min(COMPOSITION_ZOOM_MAX, _dynamicZoom * manualRatio),
            );
          }
        }
        _lastBaseZoom = baseZoom;
      }
      // Compose the displayed speed/boost factor separately so a provenance clear eases through
      // the same chase damping as a speed change, not as a one-frame snap. Fight-extent zoom is
      // already critically damped inside the framing solver.
      // The fight-extent zoom stays inside its authored band. Speed and boost are a separate,
      // owner-approved opening (1.4x at 2x cruise, 1.8x at 3x; cap 2.5) and must not be flattened
      // into the fight band, or the nimble hull loses the frame it was tuned for.
      const targetSpeedBoost = _speedZoomFactor
        * (directorOwnsComposition ? 1 : _boostZoomFactor);
      _speedZoomDisplayed = damp(_speedZoomDisplayed, targetSpeedBoost, ZOOM_LERP, frameDt);
      // stepCameraFraming already owns the floor, ordinary band, Line exception and critically
      // damped live value. Clamping again here would snap the displayed zoom when the Line
      // exception ends, exactly the release-edge jump CX-019 forbids.
      const framedTarget = _framing.output.targetZoom;
      const framedLive = _framing.output.zoom;
      let targetZoom = (p && p.pos) ? framedTarget * targetSpeedBoost : baseZoom;
      let nextFollowZoom = (p && p.pos) ? framedLive * _speedZoomDisplayed : baseZoom;
      // Scripted non-hit push-zoom (dock fly-in / establishing transitions / death cam).
      if (Math.abs(_pushZoom) > 0.0001 || Math.abs(_pushZoomPeak) > 0.0001) {
        if (!directorOwnsComposition) {
          targetZoom *= (1 + _pushZoom);
          nextFollowZoom *= (1 + _pushZoom);
        }
        if (Math.abs(_pushZoomPeak) > 0.0001) {
          _pushZoom = damp(_pushZoom, _pushZoomPeak, _pushZoomRise, frameDt);
          if (Math.abs(_pushZoomPeak - _pushZoom) <= Math.abs(_pushZoomPeak) * 0.06) _pushZoomPeak = 0;
        } else if (_pushZoomHoldS > 0) {
          _pushZoomHoldS = Math.max(0, _pushZoomHoldS - frameDt);
        } else {
          _pushZoom = damp(_pushZoom, 0, _pushZoomDecay, frameDt);
          if (Math.abs(_pushZoom) < 0.0001) _pushZoom = 0;
        }
      }
      _fieldBuildBlend = damp(_fieldBuildBlend, _fieldBuildActive ? 1 : 0, 7.5, frameDt);
      if (!_fieldBuildActive && _fieldBuildBlend < 0.005) {
        _fieldBuildBlend = 0;
        _fieldBuildPanX = 0;
        _fieldBuildPanZ = 0;
      }
      if (_fieldBuildBlend > 0) {
        const fbMult = 1 + (_fieldBuildZoomMult - 1) * _fieldBuildBlend;
        targetZoom *= fbMult;
        nextFollowZoom *= fbMult;
      }
      if (holding && !_deathCam) {
        // PQ-159.02 camera hold: freeze distance as well as look-at.
      } else if (directorOwnsComposition) {
        _dynamicZoom = finiteOr(_directorFrame.zoom, _dynamicZoom);
        if (_deathCam && Math.abs(_pushZoom) > 0.0001) _dynamicZoom *= (1 + _pushZoom);
        // Keep the critically damped framing state continuous across director handoffs by storing
        // only the residual offset from the active framing springs into the handoff decay spring.
        const desiredFollowX = _playerLocalScratch.x + _framing.leadSpring.x
          + _framing.threatSpring.x + _framing.lineSpring.x;
        const desiredFollowZ = _playerLocalScratch.z + _framing.leadSpring.z
          + _framing.threatSpring.z + _framing.lineSpring.z;
        _framing.focusSpring.x = c.focus.x - desiredFollowX;
        _framing.focusSpring.z = c.focus.z - desiredFollowZ;
        _framing.focusSpring.vx = 0;
        _framing.focusSpring.vz = 0;
        _framing.zoomSpring.value = _dynamicZoom;
        _framing.zoomSpring.velocity = 0;
      } else {
        let desiredZoom = Math.max(CAMERA_ZOOM_MIN, nextFollowZoom);
        if (_contextMinZoom > 0) {
          const baseGoal = Math.max(CAMERA_ZOOM_MIN, targetZoom);
          const gyreTarget = Math.min(Math.max(baseGoal, _contextMinZoom), Math.max(baseGoal, _contextZoomCap));
          const zoomRate = (_gyreBowlActive && gyreTarget > _dynamicZoom)
            ? ZOOM_OUT_RATE_MAX_WU_PER_S * 2
            : ZOOM_OUT_RATE_MAX_WU_PER_S;
          const stepCap = zoomRate
            * Math.min(Math.max(finiteOr(frameDt, 0), 0), ZOOM_OUT_STEP_MAX_FRAME_DT);
          let nextZoom = damp(_dynamicZoom, gyreTarget, ZOOM_LERP, frameDt);
          if (nextZoom > _dynamicZoom) nextZoom = Math.min(nextZoom, _dynamicZoom + stepCap);
          else if (nextZoom < _dynamicZoom) nextZoom = Math.max(nextZoom, _dynamicZoom - stepCap);
          _dynamicZoom = nextZoom;
          _framing.zoomSpring.value = _dynamicZoom;
          _framing.zoomSpring.velocity = 0;
        } else {
          _dynamicZoom = desiredZoom;
        }
      }
      // Sim-lane visibility transport: the worker's projector (tableChaseFraming)
      // consumes the DISPLAYED envelope — the eased distance actually placed this
      // frame and the damped speed-zoom factor — never the commanded base zoom or
      // the instantaneous speed, which disagree mid-accel. c.focus above already
      // carries the settled look-at. Plain scalars on state.camera; the lane
      // bridge ships them per directive (the 'camera' command envelope).
      c.displayedZoom = _dynamicZoom;
      c.speedZoomFactor = _speedZoomFactor;
      // The zoom the picture is opening toward, before damping arrives. Residency
      // prefetches this so the rim of a zoom-out is already built when it lands.
      c.composedZoom = directorOwnsComposition
        ? (recoverEase
          ? _dynamicZoom
          : _directorFrame?.mode === CameraDirectorMode.INDUSTRIAL
            ? Math.max(_dynamicZoom, finiteOr(_directorFrame.requiredZoom, _dynamicZoom))
            : finiteOr(_directorFrame && _directorFrame.zoom, _dynamicZoom))
        : targetZoom;
      // Oversized authored gates can physically surround the chase camera even while the aperture
      // is correctly composed. The director derives a conservative near plane from the mounted
      // gate's real depth bounds; easing is owned by the same 0.35 s transition as focus/zoom.
      // Ordinary chase, manual flight, and Flyby Focus all remain at the canonical 1 wu near plane.
      const nextNear = directorOwnsComposition ? finiteOr(_directorFrame.nearPlane, 1) : 1;
      const nearTarget = Math.max(1, Math.min(160, nextNear));
      _dynamicNear = damp(_dynamicNear, nearTarget, 1 / 0.35, frameDt);
      if (Math.abs(cam.near - _dynamicNear) > 0.01) {
        cam.near = _dynamicNear;
        cam.updateProjectionMatrix();
      }
      if (p && p.pos && !directorOwnsComposition) {
        // CX-019: final central-70% player containment clamp at the actual applied zoom. It must
        // run under a live containment floor too: the solver clamps at its own zoom spring before
        // the aim/velocity lead lands, while the applied distance can still be damping toward that
        // floor, so a north Line plus cursor lead is enough to push the hull off the picture.
        const safeBaseFov = Math.max(
          10,
          Math.min(140, finiteOr(state.settings && state.settings.video && state.settings.video.fov, 50)),
        );
        const finalSafe = clampFocusToCentralView(
          c.focus.x,
          c.focus.z,
          _playerLocalScratch.x,
          _playerLocalScratch.z,
          _dynamicZoom,
          safeBaseFov,
          cam.aspect,
          c.tilt || 60,
          CAMERA_FRAMING_CONFIG,
          _centralClampScratch,
        );
        if (finalSafe.clamped) {
          c.focus.x = finalSafe.x;
          c.focus.z = finalSafe.z;
        }
        // CX-019 caps the combined ordinary Swarm frame (solver + velocity + aim lead) after
        // every focus contribution has landed. Measure the player's exact tilted projection at
        // the applied zoom; Adventure and authored/director compositions keep their own framing.
        if (state.run?.kind === 'survival' && state.run.ruleset === 'swarm' && !_framing.output.lineActive) {
          const cappedFocus = clampFocusOffsetToScreenFraction(
            c.focus.x,
            c.focus.z,
            _playerLocalScratch.x,
            _playerLocalScratch.z,
            _dynamicZoom,
            safeBaseFov,
            cam.aspect,
            c.tilt || 60,
            0.20,
            _screenOffsetClampScratch,
          );
          if (cappedFocus.clamped) {
            c.focus.x = cappedFocus.x;
            c.focus.z = cappedFocus.z;
          }
        }
      }
      if (!directorOwnsComposition) {
        _directorFrame = cameraDirector.syncFollow(c.focus.x, c.focus.z, _dynamicZoom);
      }
      // CX-019 hard laws: zero camera shake, zero impact offsets, zero camera rotation.
      c.trauma = 0;
      c.shakeOffset.set(0, 0, 0);
      _kick.envX = 0;
      _kick.envZ = 0;
      _kick.x = 0;
      _kick.z = 0;
      c.kickOffset.set(0, 0, 0);
      const reduced = isMotionReduced(state);
      const stern = !!p && !_deathCam && resolveSteeringView(state, { death: _deathCam }) === 'racing';
      const openingWeight = p && p.alive !== false ? foundryOpening.weight(state, foundryCenter,
        !reduced && !state.settings?.accessibility?.motionReduce && !stern && !_deathCam
          && !photo?.active && !_fieldBuildActive && !directorOwnsComposition && cam.aspect >= 1.6,
        presentationNow) : 0;
      let displayedDistance = _dynamicZoom;
      if (openingWeight > 0) {
        const origin = readFrameOrigin(state, _frameOriginScratch);
        const x = foundryCenter.x - origin.x + FOUNDRY_OPENING_VIEW.x;
        const z = foundryCenter.z - origin.z + FOUNDRY_OPENING_VIEW.z;
        c.focus.x += (x - c.focus.x) * openingWeight;
        c.focus.z += (z - c.focus.z) * openingWeight;
        displayedDistance += (FOUNDRY_OPENING_VIEW.distance - displayedDistance) * openingWeight;
        c.displayedZoom = displayedDistance;
        c.composedZoom = displayedDistance;
      }
      computeOffset(displayedDistance);
      const panX = _fieldBuildPanX * _fieldBuildBlend;
      const panZ = _fieldBuildPanZ * _fieldBuildBlend;
      _overheadPose.eyeX = c.focus.x + panX + offset.x;
      _overheadPose.eyeZ = c.focus.z + panZ + offset.z;
      _overheadPose.eyeY = offset.y;
      _overheadPose.lookX = c.focus.x + panX;
      _overheadPose.lookZ = c.focus.z + panZ;
      racingRigOf(state && state.settings, _racingRig);
      const hullRadius = p && Number.isFinite(p.radius) ? Math.max(0, p.radius) : 0;
      _racingRig.distance = Math.max(_racingRig.distance, hullRadius * 2.2);
      _racingRig.height = Math.max(_racingRig.height, hullRadius * 0.8);
      _racingMotion.vx = p && p.vel ? p.vel.x : NaN;
      _racingMotion.vz = p && p.vel ? p.vel.z : NaN;
      const pose = stepRacingCameraBlend(_racingBlend, frameDt, stern,
        p ? _playerLocalScratch : c.focus, p && p.rot, playerSpeed,
        _racingRig, _overheadPose, reduced, _racingPose,
        _deathCam || !!(photo && photo.active) || _fieldBuildBlend > 0.05, _racingMotion);
      // BOTH views use the same predictive solid-clearance solver. The stern rig is anchored
      // to the presented hull, not the overhead camera's velocity/threat-biased focus.
      let camX = pose.eyeX, camY = pose.eyeY, camZ = pose.eyeZ;
      if (typeof clearanceAt === 'function' && typeof clearanceAt.roofAt === 'function') {
        const rx = camX - pose.lookX, rz = camZ - pose.lookZ;
        const ceiling = Number.isFinite(cam.far) && cam.far > 0 ? cam.far : 14000;
        const scale = stepCameraGlide(_glide, frameDt, pose.lookX, pose.lookZ,
          rx, camY, rz, clearanceAt.roofAt, ceiling);
        camX += rx * (scale - 1); camZ += rz * (scale - 1); camY *= scale;
        if (p && p.pos) {
          let requiredY = requiredSightlineCameraHeight(
            clearanceAt.roofAt,
            camX,
            camY,
            camZ,
            _playerLocalScratch.x,
            _playerLocalScratch.z,
            2,
            5,
          );
          if (foundryCenter && Number.isFinite(foundryCenter.x) && Number.isFinite(foundryCenter.z)) {
            const origin = readFrameOrigin(state, _frameOriginScratch);
            requiredY = Math.max(requiredY, requiredFoundrySightlineCameraHeight(
              camX + origin.x - foundryCenter.x,
              camY,
              camZ + origin.z - foundryCenter.z,
              _playerLocalScratch.x + origin.x - foundryCenter.x,
              _playerLocalScratch.z + origin.z - foundryCenter.z,
              3,
              6,
            ));
          }
          const targetLift = Math.max(0, requiredY - camY);
          // Dropping out of occlusion is urgent; returning to the authored shot is leisurely.
          _sightlineLift = damp(_sightlineLift, targetLift, targetLift > _sightlineLift ? 10 : 2.2, frameDt);
          if (_sightlineLift < 0.01) _sightlineLift = 0;
          camY += _sightlineLift;
        } else {
          _sightlineLift = 0;
        }
        c.clearanceScale = scale;
        c.clearanceSightlineLift = _sightlineLift;
        c.clearanceDiag = _glide.diag;
      }
      cam.position.set(camX, camY, camZ);
      applyChaseLookAt(
        cam, camX, camY, camZ,
        pose.lookX,
        pose.lookZ,
        _lookAtCache,
      );
      // CX-019 hard law: zero camera rotation — no bank counter-lean roll, no rotational shake.
      camRoll = 0;
      // The pose is final — publish it for the sim-lane visibility transport.
      // viewKind follows the steering view the player selected; viewMix is the
      // eased blend so a mid-transition frame still reads as the pose it is.
      stampDisplayedPose(stern ? 'racing' : 'overhead', _racingBlend.mix);
    },
    onResize() {
      cam.aspect = viewport.innerWidth / viewport.innerHeight;
      cam.updateProjectionMatrix();
    },
  };
}
