// Tilted top-down chase camera (ARCHITECTURE §0.14): follows player POSITION only (never yaw,
// anti-nausea). CX-019: the camera never loses the fight and frames what matters. Framing is
// critically damped (velocity lead-ahead, threat-centroid bias, fight-extent zoom, and
// "the Line frames the swing") with all parameters in src/data/cameraFraming.js. Hard law: zero
// camera rotation. R10: a hero impact adds a short, directed translation after framing.
import * as THREE from 'three';
import { createFoundryArrival } from './foundryArrival.js';
import { createTrailerStaging } from './trailerStaging.js';
import { frameViewOf } from './frameView.js';
import { getWorldFrame } from './worldFrame.js';
import { presentedAlpha, readPresentedRot } from './presentedFrameRecord.js';
import { motionReducedFromSettings } from './vfxAccessibility.js';
import { beatEffectsAllowed } from './timeBeats.js';
import { screenShakeScale } from './feel.js';
import { damp, finiteOr } from '../core/math.js';
import { globalToFrame } from '../core/coordinates.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { interpolateGlobalToFrame, readFrameOrigin } from './frameCoordinates.js';
import { bindFlybyFocusHandoff, CAMERA_DIRECTOR_COMBAT_MAX_ZOOM, CameraDirectorMode, createCameraDirector } from './cameraDirector.js';
import { createCameraGlide, resetCameraGlide, stepCameraGlide } from './cameraGlide.js';
import { readOwnedExceptionalSpeed, readOwnedCameraLead } from '../presentation/flightOverheadMath.js';
import { resolveGovernedCombatSpeed } from '../core/flight/propulsionCatalog.js';
import { isSwarmControls } from '../data/swarmControls.js';
import {
  CAMERA_FRAMING_CONFIG,
  OVERHEAD_TILT_DEG,
  normalizeCameraFramingOptions,
  resolveCameraFramingOptions,
} from '../data/cameraFraming.js';
import { entityWeaponBlocked } from '../combat/runtime.js';
import { laneWriteSetting } from '../core/simLaneSharedCommands.js';
import { activeSteerLock, resolveSteeringView, racingRigOf } from '../systems/racingSteer.js';
import { createRacingCameraBlend, launchCameraHeading, stepRacingCameraBlend, followFlightHeight, swingRide } from './racingCameraBlend.js';
import { frameCrest, lowPassageEye, passageApproach, seatWreckEye } from './flightPassageView.js';
import {
  clampFocusOffsetToScreenFraction,
  glideHullOnGlass,
  resetCriticalSpring2D,
  clampFocusToCentralView,
  createCameraFramingState,
  fitHudLead,
  noteThrowImpact,
  noteHaulAboard,
  noteHaulBurst,
  noteHaulCaught,
  noteHaulDropped,
  noteHaulLaunched,
  noteHaulShed,
  noteThrowRelease,
  resetCameraFramingState,
  reprojectCameraFramingState,
  stepCameraFraming,
} from './cameraFraming.js';
export { composeChaseZoom, readableHullZoomCeiling, HOSTILE_HULL_MIN_SCREEN_FRACTION } from './cameraFraming.js';
// The settled chase-framing derivation (speed-zoom, threat/tether composition,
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
  BOOST_CAMERA_ZOOM_TARGET,
  resolveChaseBaseZoom,
  recenterBiasScale,
  clampFocusToPlayerSafeRect,
  resolveSpeedZoomFactor,
  resolveExceptionalSpeedZoomFactor,
  stepBoostZoomFactor,
  resolveInitialChaseZoom,
  playerHasActiveAttackerFraming,
  resolveCombatCompositionZoomCap,
  DEFAULT_ZOOM,
  LOOKAHEAD_LEAD_S,
  LOOKAHEAD_LEAD_MAX_WU,
  LOOKAHEAD_LEAD_SMOOTHING_S,
  resolveDoorZoom,
  resolvePinchZoomTarget,
  SWARM_ZOOM,
  swarmPackCap,
  swarmRopeCap,
  swarmNearFloor,
} from './tabletopPolicy.js';
export {
  SWARM_CHASE_ZOOM,
  resolveDoorZoom,
  chaseCompositionMotionScale,
  CONTEXT_ZOOM_MAX,
  resolveThreatZoomBias,
  ACTIVE_ATTACKER_LOOKAHEAD_SCALE,
  COMPOSITION_THREAT_STICK_S,
  CAMERA_ZOOM_MIN,
  CAMERA_ZOOM_MAX,
  COMPOSITION_ZOOM_MAX,
  GROUP_FIT_RANGE_WU,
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
} from './tabletopPolicy.js';

// M2 floating origin: chase focus / camera pose are frame-local. Entity.pos stays galactic-global.
const _frameOriginScratch = { x: 0, z: 0 };
const _playerLocalScratch = { x: 0, y: 0, z: 0 };
const _playerLocalProxy = { pos: _playerLocalScratch };
// The drawn pose of the followed hull, read through the frame record's one reader (presented()).
const _drawnGlobalScratch = { x: 0, z: 0, rot: 0 };
const _drawnLocalScratch = { x: 0, z: 0 };

/**
 * Frame-local drawn position of the followed hull when the renderer did not hand one in:
 * the frame record's presented(id) answers where the hull was drawn this frame.
 */
function readDrawnLocal(state, p, frameOrigin) {
  const rec = frameViewOf(state);
  if (!rec || !p) return null;
  const drawn = rec.presented(p.id, _drawnGlobalScratch);
  if (!drawn || !Number.isFinite(drawn.x) || !Number.isFinite(drawn.z)) return null;
  _drawnLocalScratch.y = drawn.y;
  return globalToFrame(drawn, frameOrigin, _drawnLocalScratch);
}

/**
 * Resolve the frame-local anchor the chase camera tracks. The presented mesh pose (frame-local,
 * already interpolated across the same snapshot-fence span syncEntityViews used this frame) is the
 * only anchor that cannot disagree with the drawn hull: sim prevPos→pos covers exactly one tick,
 * while a presented pack can span several on a catch-up frame — anchoring to the narrower span reads
 * as the hull jigging forward/back against the camera. Without a presented pose, fall back to the
 * same prevPos→pos interpolation the fence would produce for a single-tick pack.
 */
function resolvePlayerAnchorLocal(p, alpha, frameOrigin, presentedLocal, out) {
  out.y = Number.isFinite(presentedLocal?.y) ? presentedLocal.y : p.pos.y || 0;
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

// Chase lookAt retain: follow() writes eye then lookAt every frame. Once focus/zoom
// settle, eye+target are bit-identical and Three Object3D.lookAt still pays
// updateWorldMatrix + Matrix4.lookAt + setFromRotationMatrix. Cache the base look quat and
// restore it on unchanged eye/target; roll/shake still post-multiply after. Soft-GPU fps not claimed.
// The retain is the shipped path: unchanged eye/target restore the cached quat.

// Quiet chase drift used to miss lookAt retain every frame: eye/target floats creep
// by ≪ chase distance, so bit-identical keys never matched in flight (#72 settled-only).
// Quantize the retain KEY (not the lookAt inputs) to the same 0.25 WU cell as
// authored-instance / presentation-query / clearance-floor retain. Exact floats still
// drive Three lookAt on cell change. At typical chase distance (~100–300 WU) a one-cell
// delay is sub-degree. Soft-GPU fps not claimed.
const CHASE_LOOKAT_RETAIN_POS_QUANT_WU = 0.25;
function quantizeChaseLookAtRetainPos(value) {
  const q = CHASE_LOOKAT_RETAIN_POS_QUANT_WU;
  return Math.round(value / q) * q;
}

/**
 * Apply chase look-at. Caller must set cam.position to (eyeX,eyeY,eyeZ) first.
 * cache bag (per camera): { eyeX, eyeY, eyeZ, targetX, targetZ, baseQuat }.
 * Retain keys may be quantized (0.25 WU); lookAt always uses exact floats.
 * Returns true when Three lookAt ran; false when the cached base quat was restored.
 */
export function applyChaseLookAt(cam, eyeX, eyeY, eyeZ, targetX, targetZ, cache = null, targetY = 0) {
  if (!cam) return false;
  const tx = Number.isFinite(targetX) ? targetX : 0;
  const tz = Number.isFinite(targetZ) ? targetZ : 0;
  const qEyeX = quantizeChaseLookAtRetainPos(eyeX);
  const qEyeY = quantizeChaseLookAtRetainPos(eyeY);
  const qEyeZ = quantizeChaseLookAtRetainPos(eyeZ);
  const qTx = quantizeChaseLookAtRetainPos(tx);
  const qTz = quantizeChaseLookAtRetainPos(tz);
  if (cache && cache.baseQuat
      && qEyeX === cache.eyeX && qEyeY === cache.eyeY && qEyeZ === cache.eyeZ
      && qTx === cache.targetX && qTz === cache.targetZ && targetY === (cache.targetY || 0)) {
    cam.quaternion.copy(cache.baseQuat);
    return false;
  }
  cam.lookAt(tx, targetY, tz);
  if (cache) {
    if (!cache.baseQuat) cache.baseQuat = cam.quaternion.clone();
    else cache.baseQuat.copy(cam.quaternion);
    cache.eyeX = qEyeX;
    cache.eyeY = qEyeY;
    cache.eyeZ = qEyeZ;
    cache.targetX = qTx;
    cache.targetY = targetY;
    cache.targetZ = qTz;
  }
  return true;
}
// PQ-159.02 death cam. Presentation-only: follow pose freezes, sim state is untouched.
// (The general camera hold is gone: hero beats bend time through timeBeats.js, and nothing
// holds the camera alone any more. The death hold below is the one deliberate exception.)
export const DEATH_CAM_HOLD_S = 1.2;

const HERO_KICK_WU = 0.18;
const HERO_KICK_DURATION_MS = 120;

// PQ-159.03 photo mode. Free camera + exposure live on the chase controller; a photo starts
// with the first Look (chrome) applied. Capture lives on the pause surface.
export const PHOTO_EXPOSURE_DEFAULT = 1;
export const PHOTO_EXPOSURE_MIN = 0.35;
export const PHOTO_EXPOSURE_MAX = 2.2;
// FB-085 photo filters: the looks' authored parameters live in ONE place — PHOTO_FILTER_LOOKS in
// src/render/post/spaceRenderGraph.js, whose first entry is the default — and only the selection
// half (default id, cycle order) lives here beside the photo-mode state it feeds. The cycle ends
// in 'off' (no grade), so a player can take the Look back off entirely.
export const PHOTO_FILTER_LOOK_DEFAULT = 'chrome';
export const PHOTO_FILTER_LOOK_ORDER = Object.freeze(['chrome', 'warm', 'mono', 'off']);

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
  const enabled = !!(photo && photo.active && photo.filters === true && photo.filterLook !== 'off');
  graph.setPhotoFilters({
    enabled,
    look: enabled && typeof photo.filterLook === 'string' ? photo.filterLook : null,
  });
}

export function createPhotoModeState(state, overrides = {}) {
  const cam = state && state.camera;
  const focus = cam && cam.focus;
  const exposure = Number.isFinite(overrides.exposure)
    ? Math.max(PHOTO_EXPOSURE_MIN, Math.min(PHOTO_EXPOSURE_MAX, overrides.exposure))
    : PHOTO_EXPOSURE_DEFAULT;
  const filterLook = typeof overrides.filterLook === 'string' ? overrides.filterLook : PHOTO_FILTER_LOOK_DEFAULT;
  return {
    active: true,
    hideHud: true,
    freeCamera: overrides.freeCamera !== false,
    // A photo starts with the first Look applied; 'off' (or an explicit filters:false) is the
    // only way in with no grade.
    filters: overrides.filters === false || filterLook === 'off' ? false : true,
    filterLook,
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
  next.filters = next.filters === true && next.filterLook !== 'off';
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

/** Store-page composition: HUD-off, frame opened so the still sells. The player's chosen Look
 *  is theirs, not the store composition's: it never forces the grade off. */
export function composePhotoStoreFrame(state, photo) {
  const record = photo || (state && state.render && state.render.photoMode) || null;
  if (!record) return null;
  if (!record._storeComposed) {
    const base = finiteOr(record.zoom, finiteOr(state && state.camera && state.camera.zoom, DEFAULT_ZOOM));
    record.zoom = Math.max(
      CAMERA_ZOOM_MIN,
      Math.min(CAMERA_ZOOM_MAX, base * PHOTO_STORE_ZOOM_FACTOR),
    );
    record._storeComposed = true;
  }
  record.hideHud = true;
  record.freeCamera = record.freeCamera !== false;
  if (!Number.isFinite(record.exposure)) record.exposure = PHOTO_EXPOSURE_DEFAULT;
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
    state.render.photoMode = { active: false, hideHud: false, freeCamera: false, filters: false };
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

// ONE ZOOM (fh2-x-read-the-enemy). Each door has one default distance (SWARM_CHASE_ZOOM, the rest
// distance in SWARM_ZOOM, for a live Swarm run; DEFAULT_ZOOM 144 for Adventure; tabletopPolicy owns
// both, and the Swarm floor and caps, so the sim lane derives the same numbers). The camera alone
// installs it when the door changes or a run restarts; the wheel, keys and pinch write the same
// request (state.camera.zoom) and the pilot's own choice in a door sticks for the session. The fit,
// speed/boost opening, build view and the one readable-hull floor compose into ONE target that ONE
// critically damped spring glides to (stepCameraFraming).
// Flyable-ship remaster stills must use this pose: tools/blender/spaceface_chase_camera.py
// (OVERHEAD_TILT_DEG, 50° vertical FOV, offset (0, D*sin(tilt), -D*cos(tilt))). Studio beauty cameras do not count.

function readPlayerEntity(state) {
  const entities = state && state.entities;
  if (!entities || typeof entities.get !== 'function') return null;
  return entities.get(state.playerId) || null;
}

export function applyMasslineReleaseCameraCue(cameraController, state, payload = {}) {
  // fh2-feel-frame-11: the Adventure-only earned-release zoom (0.06..0.14 plus recenter) is
  // deleted. A massline throw arms the throw tail on the controller when it offers
  // noteThrowRelease: the lead thrown body becomes the frame's second point until impact, in
  // Swarm and Adventure alike (cameraFraming throwFraming). A self-sling carries no thrown
  // body (payloadId absent) and moves nothing. The receipt stays for probes, always still.
  let exitSpeed = 0;
  if (payload) {
    if (Number.isFinite(payload.exitSpeed)) exitSpeed = Math.max(0, payload.exitSpeed);
    else if (Number.isFinite(payload.payloadSpeed)) exitSpeed = Math.max(0, payload.payloadSpeed);
    else if (payload.velocity && Number.isFinite(payload.velocity.x) && Number.isFinite(payload.velocity.z)) {
      exitSpeed = Math.hypot(payload.velocity.x, payload.velocity.z);
    } else if (Number.isFinite(payload.bonusDv)) exitSpeed = Math.max(0, payload.bonusDv);
    else if (Number.isFinite(payload.selfSlingBonusDv)) exitSpeed = Math.max(0, payload.selfSlingBonusDv);
  }
  const bodyId = payload && payload.payloadId != null ? payload.payloadId : null;
  let lead = null;
  if (bodyId != null && cameraController && typeof cameraController.noteThrowRelease === 'function') {
    lead = cameraController.noteThrowRelease(bodyId) || null;
  }
  const receipt = {
    schema: 'spaceface.masslineReleaseCameraCue.v1',
    releaseId: payload.releaseId || null,
    source: 'massline',
    physicsEarned: !!(payload && payload.source === 'massline' && payload.physicsEarned && exitSpeed > 60),
    throwTargetId: lead && lead.id != null ? lead.id : null,
    zoomFactor: 0,
    durationS: 0,
    pullWu: 0,
    tick: Math.max(0, Math.trunc(finiteOr(state && state.tick, 0))),
  };
  if (state) {
    if (!state.render) state.render = {};
    state.render.lastMasslineReleaseCue = receipt;
  }
  return receipt;
}

// Rendered frames pass their exact CSS rectangle. Standalone camera owners
// (including the headless projector) can also supply a window-like viewport.
function cameraViewport(source) {
  const width = source?.innerWidth ?? source?.width;
  const height = source?.innerHeight ?? source?.height;
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) return null;
  return source.width === width && source.height === height ? source : { width, height };
}

export function createChaseCamera(state, viewport = globalThis.window, projectionCamera = null, eventBus = null) {
  const trailerStaging = createTrailerStaging(state, eventBus);
  // The loading veil stamps its lift in page-relative milliseconds.
  // Far plane is deep (14k) so distant planets + far star layers render; fog still fades mid-distance.
  // The desktop host may create a run while the surface is minimized.
  // Never put a singular projection into the shared camera, even at startup.
  let frameViewport = cameraViewport(viewport);
  const initialAspect = frameViewport ? frameViewport.width / frameViewport.height
    : (projectionCamera?.aspect > 0 && Number.isFinite(projectionCamera.aspect) ? projectionCamera.aspect : 1);
  const cam = projectionCamera || new THREE.PerspectiveCamera(state.settings.video.fov || 50, initialAspect, 1, 14000);
  if (projectionCamera) {
    cam.fov = state.settings.video.fov || 50;
    cam.aspect = initialAspect;
    cam.near = 1;
    cam.far = 14000;
    cam.zoom = 1;
    cam.view = null;
    cam.updateProjectionMatrix();
  }
  const c = state.camera;
  c.zoom = resolveInitialChaseZoom(c.zoom);
  c.focus = new THREE.Vector3();
  // CX-019 Settings-ready options bag (leadAhead on/off, zoomBand ±%). Kept on camera state so
  // Settings UI (CX-058) can bind straight to it without modifying UI files yet.
  c.options = normalizeCameraFramingOptions(c.options || c.framingOptions);
  c.tilt ||= OVERHEAD_TILT_DEG;
  const tiltRad = c.tilt * Math.PI / 180;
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
  const _heroKickNormal = new THREE.Vector3();
  const _heroKickOffset = new THREE.Vector3();
  const _heroKickViewInverse = new THREE.Quaternion();
  let _heroKickAmount = 0;
  let _heroKickAt = null;

  // dynamic zoom — smoothly adapts camera distance to gameplay context
  function resolveBaseZoom() {
    return resolveChaseBaseZoom(c.zoom, state.settings?.video?.chaseClose);
  }
  let _dynamicZoom = resolveBaseZoom();
  // Last manual request seen by follow(). Manual zoom (wheel/pinch/keys/level) must feel
  // StarCraft-instant: when the requested base moves, the displayed distance carries the
  // same ratio immediately, so the ease below only handles AUTOMATIC drift (speed,
  // context, boost) and never lags the player's own hand. Direct state.camera.zoom
  // writes (phone layout, swarm level sets) ride the same path.
  let _lastBaseZoom = _dynamicZoom;
  let _speedZoomFactor = SPEED_ZOOM_MIN;
  let _speedZoomSpeedEma = 0;
  let _boostZoomFactor = 1;
  let _velocityLeadX = 0;
  let _velocityLeadZ = 0;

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
  // CX-019: critically damped framing state (lead-ahead, threat bias, fight-extent zoom, Line framing).
  const _framing = createCameraFramingState(0, 0, _dynamicZoom);
  // FR-5: transient recenter after boost-release / tether-slingshot. While active, the lookahead +
  // aim + composition bias is scaled down so the frame glides to player-centered instead of the
  // sudden velocity change snapping the lookahead. Decays over its window with an ease-out.
  let _recenterT = 0;         // seconds remaining in the recenter window
  let _recenterDur = 0;       // total window length (for the ease fraction)
  let _snappedPlayerId = null;
  let _followLifecycle = null;
  let _followAdmission = null;
  // Predictive obstacle glide (cameraGlide.js). Owns clearance via the column-addressable roof query.
  const _glide = createCameraGlide();
  let _racingBlend = createRacingCameraBlend();
  // Zoom pushed past a view stop (+ inward at the closest overhead stop, - outward behind
  // the ship). The view crosses at VIEW_PUSH.
  const VIEW_PUSH = 0.06;
  let _viewPush = 0;
  const _racingRig = {};
  const _racingMotion = { vx: NaN, vz: NaN };
  const _racingAnchor = { x: 0, z: 0, vaultId: null, arm: 1 };
  const _overheadPose = {};
  const seatFoundry = createFoundryArrival();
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
  let _dynamicNear = cam.near;
  // U13 sticky composed-threat bag — keeps dense furball bias from thrashing every frame.
  const _compositionSticky = { id: null, remainS: 0, wasActive: false };
  const cameraDirector = createCameraDirector();
  bindFlybyFocusHandoff(cameraDirector, eventBus);
  let _holdT = 0;
  let _deathCam = false;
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
    tiltDeg: c.tilt,
    dt: 0,
    wallDt: 0,
    worldRate: 1,
    ropeInFraming: false,
  };
  // FOLLOW runs every rendered frame. Keep its temporary value records camera-owned so ordinary
  // flight does not manufacture garbage merely to pass the same numbers between pure calculations.
  // Exported helpers still allocate by default; only this live route opts into reusable outputs.
  const _safeFocusInputScratch = { x: 0, z: 0 };
  const _safeFocusOptionsScratch = { zoom: DEFAULT_ZOOM, fov: cam.fov, aspect: cam.aspect };
  const _safeFocusScratch = { x: 0, z: 0, clamped: false, safeX: 0, safeZ: 0 };
  const _framingView = {
    snap: true,
    worldRate: 1,
    frameOriginX: 0,
    frameOriginZ: 0,
    baseZoom: DEFAULT_ZOOM,
    fov: cam.fov,
    aspect: cam.aspect,
    tiltDeg: c.tilt,
    motionReduced: false,
    groupFitZoomCap: COMPOSITION_ZOOM_MAX,
    ropeZoomCap: 0,
    nearZoomFloor: 0,
  };
  const _centralClampScratch = { x: 0, z: 0, clampedX: false, clampedZ: false, clamped: false };
  const _screenOffsetClampScratch = { x: 0, z: 0, clamped: false, screenFraction: 0, projection: {} };

  function snapToEntity(p, preserveWaitingFraming = false) {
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
    _boostZoomFactor = 1;
    _velocityLeadX = 0;
    _velocityLeadZ = 0;
    resetCameraFramingState(_framing, px, pz, _dynamicZoom);
    // Entry, start, respawn and restore all land here. The first follow has
    // the drawn hull, live subjects and lens needed to solve the actual shot.
    _framingView.snap = true;
    resetCameraGlide(_glide);
    // A sector change moves the ship, never the old launch post or swing.
    // Preserve an established Chase view without replaying the entry dive.
    const seated = _racingBlend.mix === 1 && resolveSteeringView(state, { death: _deathCam }) === 'racing';
    _racingBlend = createRacingCameraBlend();
    if (seated) _racingBlend.phase = _racingBlend.mix = 1;
    _racingAnchor.vaultId = null;
    _racingAnchor.arm = 1;
    _exceptionalHold = 0;
    _anchorHoldValid = false;
    computeOffset(_dynamicZoom);
    cam.position.set(c.focus.x + offset.x, offset.y, c.focus.z + offset.z);
    cam.lookAt(c.focus.x, 0, c.focus.z);
    _lookAtCache.eyeX = NaN;
    cam.updateMatrixWorld(true);
    _directorFrame = cameraDirector.reset(px, pz, _dynamicZoom, preserveWaitingFraming);
    _snappedPlayerId = p.id;
    return true;
  }

  // Sim-lane visibility transport (round-4): stamp the DISPLAYED pose every
  // follow — the frame-local eye including any hero kick, the lookAt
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
  // ONE ZOOM: the door the camera last framed and the request the pilot left in each door.
  let _door = null;
  let _doorRun = state.meta;
  const _doorRequest = { swarm: null, adventure: null };
  function syncDoorZoom() {
    const door = isSwarmControls(state) ? 'swarm' : 'adventure';
    // A run reset (Again, a new run) swaps state.meta and rewrites the request to the fresh 144
    // before this frame: that 144 is the reset's, not the pilot's, so it is never kept.
    const newRun = state.meta !== _doorRun;
    _doorRun = state.meta;
    // Keep the chosen distance, never an unfinished push past the zoom stop.
    if (state.ui?.docked) _viewPush = 0;
    if (door === _door && !newRun) {
      _doorRequest[door] = c.zoom;
      return;
    }
    const leaving = _door;
    if (leaving != null) { c.zoomView = null; _viewPush = 0; }
    _door = door;
    if (leaving != null && !newRun) _doorRequest[leaving] = c.zoom;
    // The first door keeps the request the camera was built with (a restored or phone-seeded
    // Adventure frame), and so does an Adventure restart; Swarm always opens on its own distance
    // or the pilot's earlier Swarm choice, on entry and on every retry.
    if (door !== 'swarm' && (leaving == null || leaving === door)) return;
    const next = _doorRequest[door] ?? resolveDoorZoom(state);
    c.zoom = Math.max(CAMERA_ZOOM_MIN, Math.min(CAMERA_ZOOM_MAX, finiteOr(next, DEFAULT_ZOOM)));
    // A door default is not a pilot zoom: the establishing look survives it.
    lastOpeningZoomRequest = c.zoom;
  }

  // Throw-release framing (fh2-feel-frame-11): release receipts arm the throw tail in the
  // framing state — telekinesis:cast reads the live lastCast ids the TK system just wrote,
  // massline:throw carries its payloadId, a rope let-go carries its tether:released targetId.
  // combat:damage ends the tail when its impactorId is the lead body (the presentation feed,
  // the same one uiRoot reads hit ticks from). The cameraFraming throw tail is the SOLE owner
  // of this shot — it alone knows the impact, slow-flight, duration and lock-pause endings —
  // so no look is ever issued to the request queue for a throw.
  function armThrowTail(candidates) {
    return noteThrowRelease(_framing, state, candidates);
  }
  if (eventBus && typeof eventBus.on === 'function') {
    eventBus.on('settings:changed', ({ section, key } = {}) => {
      if (section === 'gameplay' && key === 'steeringView') { c.zoomView = null; _viewPush = 0; }
    });
    // The zoom-chosen view belongs to one flight. A new game or a load opens on the saved view
    // (state.meta keeps its identity on the mirrored presentation lane, so syncDoorZoom cannot see it).
    for (const event of ['game:started', 'save:loaded']) {
      eventBus.on(event, () => { c.zoomView = null; _viewPush = 0; noteHaulAboard(_framing, 0, 0); });
    }
    eventBus.on('telekinesis:cast', () => {
      const tk = state.player && state.player.telekinesis;
      const lastCast = tk && tk.lastCast;
      if (lastCast && Array.isArray(lastCast.ids) && lastCast.ids.length) armThrowTail(lastCast.ids);
    });
    eventBus.on('massline:throw', (payload) => {
      if (payload && payload.payloadId != null) armThrowTail(payload.payloadId);
    });
    eventBus.on('tether:released', (payload) => {
      if (payload && payload.targetId != null) armThrowTail(payload.targetId);
    });
    eventBus.on('combat:damage', (payload) => {
      noteThrowImpact(_framing, payload);
    }, { presentation: true });
    // The haul (src/systems/haul.js): from three aboard the view shows the whole lap, and once it is
    // let go the same throw tail follows the lump until it has burst.
    eventBus.on('haul:grew', (payload) => noteHaulAboard(_framing, payload.count, payload.lumpRadius));
    eventBus.on('haul:shed', (payload) => noteHaulShed(_framing, payload));
    eventBus.on('haul:launched', (payload) => noteHaulLaunched(_framing, payload));
    eventBus.on('haul:burst', (payload) => noteHaulBurst(_framing, payload));
    eventBus.on('haul:caught', (payload) => noteHaulCaught(_framing, payload));
    eventBus.on('haul:dropped', (payload) => noteHaulDropped(_framing, payload));
  }

  return {
    obj: cam,
    setFramingOptions(opts) {
      c.options = normalizeCameraFramingOptions(opts, c.options || CAMERA_FRAMING_CONFIG.defaultOptions);
      return { ...c.options };
    },
    getFramingOptions() {
      return resolveCameraFramingOptions(state);
    },
    setZoom(z, pilotControlled = true, pinchDefault = null) {
      const next = pinchDefault > 0
        ? resolvePinchZoomTarget(c.zoom, z / c.zoom, pinchDefault)
        : resolveInitialChaseZoom(finiteOr(z, c.zoom));
      if (next !== c.zoom) _industrialZoomRevision++;
      if (pilotControlled) cameraDirector.cancelLookKind('framing');
      c.zoom = next;
      lastOpeningZoomRequest = next;
    },
    applyZoomCommand({ level, delta, pinchDefault } = {}) {
      // Absolute requests (captures and restores) never select a view.
      if (level != null) return this.setZoom(level, false);
      if (!Number.isFinite(delta) || !delta) return;
      const flight = state.mode === 'flight' && !state.ui?.docked && !state.render?.photoMode?.active
        && !_deathCam && !_fieldBuildActive && readPlayerEntity(state)?.alive !== false;
      const stern = flight && resolveSteeringView(state) === 'racing';
      const previous = c.zoom;
      // Push against the stop, as a share of the distance. One wheel notch or key step is
      // more than VIEW_PUSH, so it crosses at once; finger and trackpad jitter of a few
      // percent never flickers the view in and out.
      const push = -delta / Math.max(1, previous);
      // Stay at the last overhead distance while behind the ship. The first outward
      // notch spends itself climbing back to that exact frame, even during the glide.
      if (stern) {
        if (delta < 0 || activeSteerLock(state)) { _viewPush = 0; return; }
        _viewPush = Math.min(0, _viewPush) + push;
      } else {
        // A reciprocal wheel step can leave 45.00000000000001. Snap that
        // residue to the stop so a round trip never costs another notch.
        const target = previous + delta;
        this.setZoom(target < CAMERA_ZOOM_MIN + 1e-9 ? CAMERA_ZOOM_MIN : target, true, pinchDefault);
        // The first step to reach the stop is ordinary zoom. Pushing on past it requests chase,
        // including at a phone's aspect-dependent close stop.
        _viewPush = flight && delta < 0 && c.zoom === previous ? Math.max(0, _viewPush) + push : 0;
      }
      if (flight && Math.abs(_viewPush) >= VIEW_PUSH) {
        _viewPush = 0;
        const view = stern ? 'overhead' : 'racing';
        c.zoomView = null;
        if (resolveSteeringView(state) !== view) c.zoomView = view;
      }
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
      if (_glide.hasLast) {
        _glide.lastX += ox;
        _glide.lastZ += oz;
      }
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
        zoomOpening: _speedZoomFactor * _boostZoomFactor,
        fitZoom: _framing.output.fitZoom,
        speedEmaWu: _speedZoomSpeedEma,
        boostZoomFactor: _boostZoomFactor,
        pushZoom: _pushZoom,
        holdS: _holdT,
        velocityLeadX: _velocityLeadX,
        velocityLeadZ: _velocityLeadZ,
        compositionBiasX: _compositionBiasX,
        compositionBiasZ: _compositionBiasZ,
        boostLag: _framing.boostLag,
        latchSpringX: _framing.latchSpring.x,
        latchSpringZ: _framing.latchSpring.z,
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
          look: typeof cameraDirector.lookState === 'function' ? cameraDirector.lookState() : null,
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
    // Throw tail (fh2-feel-frame-11): arm/end the second-point throw framing from a release
    // receipt. Candidates are body ids (a single id, an id array, or an entity). Returns the
    // lead body armed, or null. The bus subscriptions above call the same arming path.
    noteThrowRelease(candidates) {
      const ids = candidates && !Array.isArray(candidates) && typeof candidates === 'object'
        && candidates.id != null && candidates.pos
        ? [candidates.id]
        : candidates;
      return armThrowTail(ids);
    },
    noteThrowImpact(payload) {
      return noteThrowImpact(_framing, payload);
    },
    // The time-beat subscriber calls this once with the collision's world-space normal.
    // The kick is scaled by the Screen shake slider before it enters the gate: 0% is no kick.
    kickForHeroBeat(beat) {
      const normal = beat?.impactNormal;
      const length = Math.hypot(normal?.x, normal?.z);
      if (!(length > 0) || !Number.isFinite(length)) return;
      const amount = state.render?.cameraGate?.motion('kick', beat.cause,
        HERO_KICK_WU * screenShakeScale(state.settings), getWorldFrame().wallNowMs / 1000);
      if (!amount) return;
      _heroKickNormal.set(normal.x / length, 0, normal.z / length);
      _heroKickAmount = amount;
      _heroKickAt = null;
    },
    // No general camera hold: a hero beat bends the whole world through timeBeats.js, never
    // the camera alone. holdRemaining still reads the death-cam hold (_holdT), which is armed
    // by the death look / deathCam below and nowhere else.
    holdRemaining() { return _holdT; },
    // fh2-feel-frame-10: the director's request queue answers looks (bossBreak from
    // feel.js arrives verbatim here). The death kind additionally arms the death-cam
    // picture below, so the Run Over card opens over a held frame.
    requestLook(req = {}) {
      const accepted = cameraDirector.requestLook(req);
      if (req && req.kind === 'death') {
        _deathCam = true;
        if (!motionReducedFromSettings(state?.settings)) {
          _holdT = Math.max(_holdT, DEATH_CAM_HOLD_S); // the player's death picture is not collision hitstop
        }
      }
      return accepted;
    },
    lookState() {
      return typeof cameraDirector.lookState === 'function' ? cameraDirector.lookState() : null;
    },
    // PQ-159.02 death cam, now a queued death look (fh2-feel-frame-10): the frame
    // HOLDS its last composition for DEATH_CAM_HOLD_S and stays held — no pull toward
    // the dead ship and no fit change (the old death push-zoom widening is gone).
    deathCam() {
      // The picture goes overhead even when reduced motion skips the hold.
      _deathCam = true;
      if (!motionReducedFromSettings(state?.settings)) {
        _holdT = Math.max(_holdT, DEATH_CAM_HOLD_S); // the player's death picture is not collision hitstop
      }
      cameraDirector.requestLook({ kind: 'death', subject: null, priority: 3, holdS: DEATH_CAM_HOLD_S, returnS: 0 });
    },
    isDeathCam() { return _deathCam; },
    // PQ-159.02: the death cam belongs to one death. A new life ends it so the next flight frames normally.
    endDeathCam() {
      if (cameraDirector.cancelLookKind) cameraDirector.cancelLookKind('death');
      if (!_deathCam) return;
      _deathCam = false;
      _holdT = 0;
    },
    // FR-5: ease the camera back to a player-centered pose over durS after a boost-release or a
    // tether slingshot, instead of letting the sudden velocity change snap the lookahead. Respects
    // motionReduce (shortened). Cruise-drop settle stays owned by its own spec2/02 §1 path.
    easeRecenter(durS) {
      const base = Math.max(0.05, Number.isFinite(durS) ? durS : 0.4);
      _recenterDur = motionReducedFromSettings(state?.settings) ? base * 0.25 : base;
      _recenterT = _recenterDur;
    },
    // clearanceAt(x, z, y): optional renderer callback returning the lowest world-space Y the
    // camera may occupy at that XZ (the roof of a containing structure) — -Infinity/NaN when the
    // volume above the play plane is free. The floor snaps up instantly and releases downward at
    // CAMERA_CLEARANCE_RELEASE_WU_S, so the camera never eases through geometry or jitters at a
    // roof boundary.
    // World travel, steering (including timed stops), and unpaused photo motion
    // are all stamped on the record that supplied the drawn hull.
    follow(frame = getWorldFrame(), alphaParam, presentedLocal, clearanceAt) {
      const { gameDt: worldDt = 0, steerDt: frameDt = 0, wallDt = 0, wallNowMs = 0,
        rate = 1, lifecycleGeneration = 0, admissionGeneration = 0 } = frame;
      const newRun = state.meta !== _doorRun;
      if (newRun || (_followLifecycle !== null && (_followLifecycle !== lifecycleGeneration
        || _followAdmission !== admissionGeneration))) {
        // A restored page can keep the same pilot and active look. Re-seed
        // the chase from the first displayed pose, even on a held frame.
        _anchorHoldValid = false;
        _framingView.snap = true;
        _heroKickAmount = 0;
        _heroKickAt = null;
      }
      _followLifecycle = lifecycleGeneration;
      _followAdmission = admissionGeneration;
      if (newRun) {
        // A new pilot can reuse the previous run's numeric entity id.
        _snappedPlayerId = null;
        _pushZoom = _pushZoomPeak = _pushZoomHoldS = 0;
      }
      trailerStaging.step(this);
      syncDoorZoom();
      // A phone layout or run setup can seed the request outside the pilot controls.
      if (c.zoom !== lastOpeningZoomRequest && state.mode === 'flight') cameraDirector.cancelLookKind('framing');
      lastOpeningZoomRequest = c.zoom;
      const alpha = Number.isFinite(alphaParam)
        ? Math.max(0, Math.min(1, alphaParam))
        : presentedAlpha(state);
      const photo = state.render && state.render.photoMode;
      // FB-085: the photo filter stage lives on the render graph; the camera owns the photo-mode
      // state, so every frame it hands the same truth over. Off (the default and the state after
      // photo mode exits) is an idempotent no-op on the graph.
      syncPhotoFilterStage(state);
      if (photo && photo.active && photo.freeCamera !== false) {
        cameraDirector.cancelLookKind('framing');
        _racingBlend.mix = 0;
        stepPhotoFreeCamera(photo, state.input, wallDt);
        c.focus.x = finiteOr(photo.focusX, finiteOr(c.focus.x, 0));
        c.focus.z = finiteOr(photo.focusZ, finiteOr(c.focus.z, 0));
        _dynamicZoom = Math.max(CAMERA_ZOOM_MIN, Math.min(CAMERA_ZOOM_MAX, finiteOr(photo.zoom, _dynamicZoom)));
        _framing.zoomSpring.value = _dynamicZoom;
        _framing.zoomSpring.velocity = 0;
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
      _fieldBuildBlend = damp(_fieldBuildBlend, _fieldBuildActive ? 1 : 0, 7.5, frameDt);
      if (!_fieldBuildActive && _fieldBuildBlend < 0.005) {
        _fieldBuildBlend = 0;
        _fieldBuildPanX = 0;
        _fieldBuildPanZ = 0;
      }
      const fbMult = _fieldBuildBlend > 0 ? 1 + (_fieldBuildZoomMult - 1) * _fieldBuildBlend : 1;
      const p = readPlayerEntity(state);
      const playerPoseAlpha = alpha;
      let fx = finiteOr(c.focus.x, 0), fz = finiteOr(c.focus.z, 0);
      let bankForLean = 0;
      let playerSpeed = 0;
      let directorOwnsComposition = false;
      let snap = false;
      // SF-218: a RECOVER frame is the ended pair lease easing home, not an owning composition.
      // The chase policy keeps running on top of the ease (see the branch below) so "release near
      // another threat" hands the picture to the live attacker with the same damped containment a
      // fight that opens gets, instead of a 0.35 s window at exactly zero containment.
      let recoverEase = false;
      if (p && p.pos && Number.isFinite(p.pos.x) && Number.isFinite(p.pos.z)) {
        if (_snappedPlayerId !== p.id || !Number.isFinite(c.focus.x) || !Number.isFinite(c.focus.z)) {
          snapToEntity(p, true);
        }
        // Frame-local player target: composition biases stay relative (global deltas === local deltas).
        // Prefer the exact pose the hull was drawn at this frame (the presented mesh position); the
        // prevPos→pos fallback interpolates with render alpha so camera follow and safe-rect clamping
        // match the interpolated player mesh instead of stepping discretely on fixed 60 Hz sim ticks.
        const frameOrigin = readFrameOrigin(state, _frameOriginScratch);
        const anchorLocal = presentedLocal && Number.isFinite(presentedLocal.x) && Number.isFinite(presentedLocal.z)
          ? presentedLocal : readDrawnLocal(state, p, frameOrigin);
        resolvePlayerAnchorLocal(p, playerPoseAlpha, frameOrigin, anchorLocal, _playerLocalScratch);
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
        if (!acceptAnchor) {
          fx = _anchorHoldX;
          fz = _anchorHoldZ;
          _playerLocalScratch.x = fx;
          _playerLocalScratch.z = fz;
        }
        const focusGap = Math.hypot(c.focus.x - fx, c.focus.z - fz);
        if (_directorFrame.mode === CameraDirectorMode.FOLLOW
          && focusGap > Math.max(320, _dynamicZoom * 2.6)) {
          // Adventure seats the pilot after sector:enter, before the opening look starts.
          snapToEntity(p, true);
          // snapToEntity wrote the scratch from the raw pos; restore the presented anchor.
          resolvePlayerAnchorLocal(
            p,
            playerPoseAlpha,
            readFrameOrigin(state, _frameOriginScratch),
            anchorLocal,
            _playerLocalScratch,
          );
          fx = _playerLocalScratch.x;
          fz = _playerLocalScratch.z;
        }
        // Record after any arrival snap so the next frame knows where travel began.
        if (acceptAnchor) {
          // Carry the spring with the drawn hull along its course, even when a
          // presentation spans several ticks. Only corrections across the course
          // (or a reposition while stopped) need the follow spring to catch up.
          if (_anchorHoldValid && playerSpeed > 0) {
            const travel = ((fx - _anchorHoldX) * vx + (fz - _anchorHoldZ) * vz) / (playerSpeed * playerSpeed);
            _framing.playerSpring.x += travel * vx;
            _framing.playerSpring.z += travel * vz;
          }
          _anchorHoldX = fx;
          _anchorHoldZ = fz;
          // The authority baseline stays global across frame-origin shifts.
          _anchorHoldSimX = p.pos.x;
          _anchorHoldSimZ = p.pos.z;
          _anchorHoldValid = true;
        }
        // Authored base FOV (settings) drives composition geometry.
        const baseFov = Math.max(
          10,
          Math.min(140, finiteOr(state.settings && state.settings.video && state.settings.video.fov, 50)),
        );
        const currentBaseZoom = resolveBaseZoom();
        // Manual-zoom fast path: carry explicit wheel/pinch/level ratio straight onto both
        // _dynamicZoom and the framing zoom spring so manual zoom never lags the player's hand.
        // While climbing out, feed further scroll into the existing spring. An instant
        // change to the overhead endpoint would yank the eye sideways mid-orbit.
        if (_racingBlend.mix === 0 && Number.isFinite(currentBaseZoom) && currentBaseZoom > 0
          && Number.isFinite(_lastBaseZoom) && _lastBaseZoom > 0
          && currentBaseZoom !== _lastBaseZoom) {
          // A haul has already opened the view to what it needs. Only the part of a turn past that moves
          // the picture now; the rest is the distance it goes home to.
          const haulZoom = _framing.output.haulZoom;
          const manualRatio = Math.max(currentBaseZoom, haulZoom) / Math.max(_lastBaseZoom, haulZoom);
          if (Number.isFinite(manualRatio) && manualRatio > 0) {
            const zoomCeil = Math.max(COMPOSITION_ZOOM_MAX, currentBaseZoom * 1.25);
            const zoomBefore = _dynamicZoom;
            _dynamicZoom = Math.max(CAMERA_ZOOM_MIN, Math.min(zoomCeil, _dynamicZoom * manualRatio));
            _framing.zoomSpring.value = Math.max(
              CAMERA_ZOOM_MIN,
              Math.min(zoomCeil, _framing.zoomSpring.value * manualRatio),
            );
            // The hand moves the picture itself: that is no slide to ease. The last place goes along to the
            // new distance, inside the pilot's clamp.
            _framing.shownZoom *= _dynamicZoom / zoomBefore;
            const kept = clampFocusToCentralView(_framing.shownRelX, _framing.shownRelZ, 0, 0,
              _framing.shownZoom, baseFov, cam.aspect, c.tilt, undefined, _safeFocusScratch);
            _framing.shownRelX = kept.x;
            _framing.shownRelZ = kept.z;
          }
        }
        _lastBaseZoom = currentBaseZoom;

        // CX-019: critically damped B + C + E framing + "the Line frames the swing".
        // The veil requests one complete frame before uncovering it. Its world
        // step can be zero, and earlier opening submits may have consumed a snap.
        const veil = state.render?.loadSession?.veil;
        snap = _framingView.snap || !!veil?.reveal || veil?.holdsSim === true;
        _framingView.snap = snap;
        _framingView.worldRate = rate;
        _framingView.worldDt = worldDt;
        _framingView.frameOriginX = frameOrigin.x;
        _framingView.frameOriginZ = frameOrigin.z;
        _framingView.baseZoom = currentBaseZoom;
        _framingView.fov = baseFov;
        _framingView.aspect = cam.aspect;
        _framingView.tiltDeg = c.tilt;
        _framingView.motionReduced = motionReducedFromSettings(state?.settings);
        // Speed and boost are an owner-approved opening (1.4x at 2x cruise, 1.8x at 3x; cap 2.5)
        // outside the fight band. They feed the framing's ONE composed target with the fit and the
        // build view, so a fit falling while boost rises glides through one spring instead of
        // kinking where two separately damped values cross. Physics-earned overspeed and boost
        // only open the frame; the resting frame is the calibrated door distance.
        _speedZoomSpeedEma = snap ? playerSpeed : damp(
          _speedZoomSpeedEma,
          playerSpeed,
          1 / SPEED_ZOOM_SPEED_SMOOTHING_S,
          frameDt,
        );
        const rawExceptional = _framingView.motionReduced ? 0 : readOwnedExceptionalSpeed(state);
        if (rawExceptional > 0) {
          _exceptionalHold = snap ? 0.40 : Math.min(0.40, _exceptionalHold + frameDt);
        } else {
          _exceptionalHold = 0;
        }
        const exceptionalSpeed = _exceptionalHold >= 0.40 ? rawExceptional : 0;
        _speedZoomFactor = Math.max(1, resolveExceptionalSpeedZoomFactor(exceptionalSpeed, 1));
        _boostZoomFactor = snap
          ? (p.flags?.boosting && !_framingView.motionReduced ? BOOST_CAMERA_ZOOM_TARGET : 1)
          : stepBoostZoomFactor(_boostZoomFactor, !!p.flags?.boosting, frameDt, _framingView.motionReduced);
        _framingView.zoomOpening = _speedZoomFactor * _boostZoomFactor;
        _framingView.zoomFieldBuild = fbMult;
        // Group fit (fh2-feel-frame-07) spends the same combat-composition ceiling the legacy
        // fit used: hull-size-aware, never past COMPOSITION_ZOOM_MAX, and in a Swarm run never
        // past the close fight distance.
        _framingView.racing = resolveSteeringView(state, { death: _deathCam }) === 'racing';
        _framingView.groupFitZoomCap = swarmPackCap(state, resolveCombatCompositionZoomCap(p, {
          fov: baseFov, aspect: cam.aspect, tiltDeg: c.tilt,
        }), currentBaseZoom);
        _framingView.ropeZoomCap = isSwarmControls(state)
          ? swarmRopeCap(state, Infinity, currentBaseZoom) : 0;
        // c.zoom is the request currentBaseZoom came from. The floor turns on at nearRangeWU and
        // off only when nothing is within nearLeaveWU, so a ship on the line never pumps it.
        _framingView.nearZoomFloor = swarmNearFloor(state, p, c.zoom,
          _framing.nearZoomOn ? SWARM_ZOOM.nearLeaveWU : SWARM_ZOOM.nearRangeWU);
        _framingView.passageX = _framingView.passageZ = 0;
        if (!_framingView.racing && !_deathCam && !_framingView.motionReduced
            && currentBaseZoom === DEFAULT_ZOOM && !_industrialZoomRevision && !_framingView.nearZoomFloor) {
          const approach = passageApproach(state, p, _framingView);
          // On a tilted table the near edge cuts across an oncoming deck
          // much sooner than the far edge. Widen more for that bearing.
          if (approach > 0) _framingView.nearZoomFloor = DEFAULT_ZOOM + 220 * approach
            + Math.max(_framingView.passageZ * .3, -_framingView.passageZ * 2);
        }
        _framing.nearZoomOn = _framingView.nearZoomFloor > 0;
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
        _framingView.snap = false;

        const activeAttacker = framingOut.imminentThreatCount > 0
          || playerHasActiveAttackerFraming(state, p, _compositionSticky);
        // Band-3 velocity lead (ADR D7): a few WU of camera lead along velocity at >5x combat
        // speed. Only the current pilot's record can contribute. Under attack it scales with ordinary
        // look-ahead so an extreme-speed fight stays readable.
        const combatLookaheadScale = activeAttacker ? ACTIVE_ATTACKER_LOOKAHEAD_SCALE : 1;
        const publishedLeadWU = readOwnedCameraLead(state, _framingView.motionReduced);
        if (!framingOut.lineActive && publishedLeadWU > 0 && playerSpeed > 1) {
          const lead = publishedLeadWU * combatLookaheadScale * _framingView.worldRate;
          const leadX = (vx / playerSpeed) * lead;
          const leadZ = (vz / playerSpeed) * lead;
          framingOut.focusX += leadX;
          framingOut.focusZ += leadZ;
          framingOut.leadX += leadX;
          framingOut.leadZ += leadZ;
        }
        // Only a lock frames: the free pointer never pulls the view. (Telekinesis aim has its own
        // framing, telekinesisFraming; nothing else reads the cursor here.)
        _velocityLeadX = framingOut.leadX;
        _velocityLeadZ = framingOut.leadZ;
        _compositionBiasX = framingOut.threatBiasX + framingOut.lineBiasX;
        _compositionBiasZ = framingOut.threatBiasZ + framingOut.lineBiasZ;

        // Group fit is framing-owned (fh2-feel-frame-07): stepCameraFraming already widened
        // the zoom and biased the focus for a pack that cannot fit the band
        // (framingOut.groupFit), subordinate to any Line/lock/flyby subject inside the
        // framing and to the director queue below. The legacy chase-composition override
        // that replaced focus/zoom here is deleted (fh2-feel-frame-08).
        _directorView.followX = framingOut.focusX;
        _directorView.followZ = framingOut.focusZ;
        _directorView.playerLocalX = _playerLocalScratch.x;
        _directorView.playerLocalZ = _playerLocalScratch.z;
        _directorView.followZoom = framingOut.zoom;
        _directorView.fov = baseFov;
        _directorView.baseFov = baseFov;
        _directorView.aspect = cam.aspect;
        _directorView.tiltDeg = c.tilt;
        _directorView.dt = frameDt;
        // The rest look eases on the wall presentation step: it must recentre while
        // the world (and frameDt) is held open behind the hand of cards.
        _directorView.wallDt = wallDt;
        _directorView.worldRate = rate;
        _directorView.maxZoom = resolveCombatCompositionZoomCap(p, _directorView);
        // One Rope camera in Swarm: the framing above owns it (its cap is SWARM_ZOOM.rope), so the
        // director takes no pair shot of its own there.
        _directorView.ropeInFraming = isSwarmControls(state);
        _directorView.manualZoomRevision = _industrialZoomRevision;
        _directorView.industrialBlocked = activeAttacker || _deathCam
          || _framingView.racing;
        // Seed pair entry from the pose the player actually saw last frame, not the director's
        // undamped FOLLOW request. Functional pair framing is identical under reduced motion.
        const fromFollow = _directorFrame.mode === CameraDirectorMode.FOLLOW;
        if (fromFollow) {
          _directorFrame = cameraDirector.syncFollow(c.focus.x, c.focus.z, _dynamicZoom);
        }
        _directorFrame = cameraDirector.step(frameDt, state, p, _directorView);
        recoverEase = _directorFrame.mode === CameraDirectorMode.RECOVER;
        directorOwnsComposition = _directorFrame.mode !== CameraDirectorMode.FOLLOW;
        // The shot starts from that picture: what was left of the hull's glide is already in it.
        if (fromFollow && directorOwnsComposition) resetCriticalSpring2D(_framing.hullGlide, 0, 0);
        if (directorOwnsComposition) {
          fx = _directorFrame.focusX;
          fz = _directorFrame.focusZ;
          if (recoverEase || _directorFrame.mode === CameraDirectorMode.TETHER_PAIR) {
            const clampedDir = clampFocusToCentralView(
              fx,
              fz,
              _playerLocalScratch.x,
              _playerLocalScratch.z,
              finiteOr(_directorFrame.zoom, _dynamicZoom),
              baseFov,
              cam.aspect,
              c.tilt,
              CAMERA_FRAMING_CONFIG,
              _centralClampScratch,
            );
            fx = clampedDir.x;
            fz = clampedDir.z;
          }
        } else {
          fx = framingOut.focusX;
          fz = framingOut.focusZ;
          // Keep the calibrated chase travel limits. Actual HUD clearance depends on the
          // final distance and the presented hull, so it is applied after zoom below.
          // A live Line owns the frame (both ends must stay in view), so its swing is exempt: the
          // Line framing test is the stronger containment there. A flyby pair fit is exempt the
          // same way (fh2-feel-frame-06): it is solved at the framing's own clamped focus, and
          // re-clamping here would pull the focus off that fit and crop the leased contact. A Tab
          // lock is a bounded pull, so the HUD-safe rect still applies to it.
          // A boss fit already clamps the pilot at the solved distance.
          if (!framingOut.bossFit && (!framingOut.lineActive || framingOut.lockFit)) {
            _safeFocusInputScratch.x = fx;
            _safeFocusInputScratch.z = fz;
            _safeFocusOptionsScratch.zoom = snap ? framingOut.zoom : _dynamicZoom;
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
      // Scripted non-hit push-zoom (dock fly-in / establishing transitions / death cam): a
      // transient multiplier on the glided distance, never a second spring input.
      const pushMult = !directorOwnsComposition
        && (Math.abs(_pushZoom) > 0.0001 || Math.abs(_pushZoomPeak) > 0.0001) ? 1 + _pushZoom : 1;
      if (Math.abs(_pushZoom) > 0.0001 || Math.abs(_pushZoomPeak) > 0.0001) {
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
      // stepCameraFraming composed the fit, the speed/boost opening, the build view and the
      // readable-hull ceiling into one target and glided its one critically damped spring there.
      const followed = !!(p && p.pos);
      const targetZoom = followed
        ? _framing.output.targetZoom * pushMult
        : baseZoom * pushMult * fbMult;
      const nextFollowZoom = followed
        ? _framing.output.zoom * pushMult
        : baseZoom * pushMult * fbMult;
      if (holding && !_deathCam) {
        // PQ-159.02 camera hold: freeze distance as well as look-at. The spring holds with it, so
        // the release glides from the held frame instead of jumping to where the spring ran on.
        _framing.zoomSpring.value = _dynamicZoom / pushMult;
        _framing.zoomSpring.velocity = 0;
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
        // A LOOK eases back to the live follow spring. Feeding its shot into
        // that spring would multiply a relative zoom again on every frame.
        if (_directorFrame.mode !== CameraDirectorMode.LOOK) {
          _framing.zoomSpring.value = _dynamicZoom;
          _framing.zoomSpring.velocity = 0;
        }
      } else {
        _dynamicZoom = Math.max(CAMERA_ZOOM_MIN, nextFollowZoom);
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
      // The gate plane fits the distant overhead lens, but can cut right
      // through the player's hull as the eye drops behind the engines.
      _dynamicNear = _framingView.racing || _racingBlend.mix > 0
        ? 1 : damp(_dynamicNear, nearTarget, 1 / 0.35, frameDt);
      if (Math.abs(cam.near - _dynamicNear) > 0.01) {
        cam.near = _dynamicNear;
        cam.updateProjectionMatrix();
      }
      const hullRadius = p && Number.isFinite(p.radius) ? Math.max(0, p.radius) : 0;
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
          c.tilt,
          CAMERA_FRAMING_CONFIG,
          _centralClampScratch,
        );
        if (finalSafe.clamped) {
          c.focus.x = finalSafe.x;
          c.focus.z = finalSafe.z;
        }
        // CX-019 caps the combined ordinary Swarm frame (solver + velocity) after
        // every focus contribution has landed. Measure the player's exact tilted projection at
        // the applied zoom; Adventure and authored/director compositions keep their own framing.
        if (state.run?.kind === 'survival' && state.run.ruleset === 'swarm' && !_framing.output.lineActive && !_framing.output.bossFit) {
          const cappedFocus = clampFocusOffsetToScreenFraction(
            c.focus.x,
            c.focus.z,
            _playerLocalScratch.x,
            _playerLocalScratch.z,
            _dynamicZoom,
            safeBaseFov,
            cam.aspect,
            c.tilt,
            0.20,
            _screenOffsetClampScratch,
          );
          if (cappedFocus.clamped) {
            c.focus.x = cappedFocus.x;
            c.focus.z = cappedFocus.z;
          }
        }
        // Fit the complete chase lead, including overspeed and the follow spring's
        // turn lag. As above, leave authored Line and flyby compositions alone.
        if (!_framing.output.bossFit && (!_framing.output.lineActive || _framing.output.lockFit)) {
          const dx = c.focus.x - _playerLocalScratch.x;
          const dz = c.focus.z - _playerLocalScratch.z;
          // Lead is authored at baseZoom. Don't spend an automatic zoom-out on
          // extra lead (that can reverse a settling offset), but honour any closer view.
          const leadZoom = Math.min(baseZoom, _dynamicZoom);
          const fit = fitHudLead(dx, dz, hullRadius, leadZoom, cam.fov, tiltRad, frameViewport, _safeFocusInputScratch);
          if (fit.x !== dx) c.focus.x = _playerLocalScratch.x + fit.x;
          if (fit.z !== dz) c.focus.z = _playerLocalScratch.z + fit.z;
        }
      }
      if (p && p.pos) {
        // Every limit has landed. Only a director's look and a held picture place the hull themselves.
        const placed = holding || (directorOwnsComposition && !recoverEase
          && _directorFrame.mode !== CameraDirectorMode.TETHER_PAIR);
        const glided = _safeFocusScratch;
        glideHullOnGlass(_framing, c.focus.x - _playerLocalScratch.x, c.focus.z - _playerLocalScratch.z, _dynamicZoom,
          _framingView.fov, cam.aspect, c.tilt, frameDt, snap || placed, glided);
        c.focus.x = _playerLocalScratch.x + glided.x;
        c.focus.z = _playerLocalScratch.z + glided.z;
      }
      if (!directorOwnsComposition) {
        _directorFrame = cameraDirector.syncFollow(c.focus.x, c.focus.z, _dynamicZoom);
      }
      const reduced = motionReducedFromSettings(state?.settings);
      const stern = !!p && !_deathCam && resolveSteeringView(state, { death: _deathCam }) === 'racing';
      computeOffset(_dynamicZoom);
      const panX = _fieldBuildPanX * _fieldBuildBlend;
      const panZ = _fieldBuildPanZ * _fieldBuildBlend;
      _overheadPose.eyeX = c.focus.x + panX + offset.x;
      _overheadPose.eyeZ = c.focus.z + panZ + offset.z;
      _overheadPose.eyeY = offset.y;
      _overheadPose.lookX = c.focus.x + panX;
      _overheadPose.lookZ = c.focus.z + panZ;
      seatFoundry(_overheadPose, state, frame, p?.pos ? _playerLocalScratch : null,
        playerSpeed > 18 || state.input?.fire || state.input?.manualFlightInput || state.input?.moveX || state.input?.moveZ,
        reduced || stern || _deathCam || _fieldBuildBlend > .05 || directorOwnsComposition || c.zoom !== SWARM_ZOOM.rest);
      racingRigOf(state && state.settings, _racingRig);
      if (stern && !reduced) frameCrest(state, p, _racingRig);
      _racingRig.distance = Math.max(_racingRig.distance, hullRadius * 2.2);
      _racingRig.height = Math.max(_racingRig.height, hullRadius * 0.8);
      _racingMotion.vx = p && p.vel ? p.vel.x : NaN;
      _racingMotion.vz = p && p.vel ? p.vel.z : NaN;
      // Follow the heading drawn with this anchor, including while climbing back out.
      const behind = p && (stern || _racingBlend.mix > 0);
      const ride = behind ? state.player?.launchTotem || swingRide(_racingBlend, state, p, playerPoseAlpha, frameDt) : null;
      _racingAnchor.x = _playerLocalScratch.x; _racingAnchor.z = _playerLocalScratch.z;
      const launching = behind ? launchCameraHeading(_racingBlend, frameDt, ride, _racingAnchor,
        readFrameOrigin(state, _frameOriginScratch), _racingRig) : null;
      const heading = launching ?? (behind ? readPresentedRot(p, playerPoseAlpha, -1, state) : 0);
      const pose = stepRacingCameraBlend(_racingBlend, frameDt, stern,
        p ? _racingAnchor : c.focus, heading, playerSpeed,
        _racingRig, _overheadPose, reduced, _racingPose,
        _deathCam || !!(photo && photo.active) || _fieldBuildBlend > 0.05,
        launching == null ? _racingMotion : null);
      // BOTH views use the same predictive solid-clearance solver. The stern rig is anchored
      // to the presented hull, not the overhead camera's velocity/threat-biased focus.
      let lookY = behind && launching == null ? followFlightHeight(pose, _playerLocalScratch,
        p.pitch, _racingBlend.mix, reduced) : 0;
      if (behind && launching == null && _playerLocalScratch.y < -20) {
        lowPassageEye(pose, _playerLocalScratch.y, _racingBlend.mix, passageApproach(state, p));
      }
      const hold = behind && launching == null && _playerLocalScratch.y < -20
        ? seatWreckEye(state, _racingAnchor, _playerLocalScratch, _frameOriginScratch, pose, frameDt, _racingBlend.mix) : null;
      if (hold && !_racingAnchor.vaultId) resetCameraGlide(_glide);
      _racingAnchor.vaultId = hold;
      // Keep the ship in frame as the lens descends past the deck.
      if (hold) lookY += (_playerLocalScratch.y - lookY) * 4 * _racingBlend.mix * (1 - _racingBlend.mix);
      let camX = pose.eyeX, camY = pose.eyeY - lookY, camZ = pose.eyeZ;
      if (typeof clearanceAt === 'function' && typeof clearanceAt.roofAt === 'function') {
        const rx = camX - pose.lookX, rz = camZ - pose.lookZ;
        const ceiling = Number.isFinite(cam.far) && cam.far > 0 ? cam.far : 14000;
        const scale = stepCameraGlide(_glide, worldDt, pose.lookX, pose.lookZ,
          rx, camY, rz, clearanceAt.roofAt, ceiling, _racingBlend.mix,
          launching == null ? _racingMotion : null,
          p && !_deathCam && !photo?.active && launching == null ? _racingAnchor : null, lookY);
        camX += rx * (scale - 1); camZ += rz * (scale - 1); camY *= scale;
        c.clearanceScale = scale;
        c.clearanceDiag = _glide.diag;
      }
      camY += lookY;
      cam.position.set(camX, camY, camZ);
      applyChaseLookAt(
        cam, camX, camY, camZ,
        pose.lookX,
        pose.lookZ,
        // The close orbit needs the exact look ray, even on its first sub-cell step.
        _racingBlend.mix > 0 ? null : _lookAtCache, lookY,
      );
      // CX-019 hard law: zero camera rotation — no bank counter-lean roll, no rotational shake.
      camRoll = 0;
      if (_heroKickAmount > 0) {
        // A worker receipt can arrive after the camera frame. Show the full kick on the next one.
        _heroKickAt ??= wallNowMs;
        const elapsed = wallNowMs - _heroKickAt;
        if (elapsed >= HERO_KICK_DURATION_MS || !beatEffectsAllowed(state)) {
          _heroKickAmount = 0;
        } else {
          // Critically damped return from rest, on wall time even during the hero stop.
          const t = 8 * elapsed / HERO_KICK_DURATION_MS;
          const strength = _heroKickAmount * (1 + t) * Math.exp(-t);
          // Project onto the current screen plane after lookAt so the kick never rotates the view.
          _heroKickViewInverse.copy(cam.quaternion).invert();
          _heroKickOffset.copy(_heroKickNormal).applyQuaternion(_heroKickViewInverse);
          _heroKickOffset.z = 0;
          _heroKickOffset.setLength(strength).applyQuaternion(cam.quaternion);
          cam.position.add(_heroKickOffset);
        }
      }
      // The pose is final — publish it for the sim-lane visibility transport.
      // viewKind follows the steering view the player selected; viewMix is the
      // eased blend so a mid-transition frame still reads as the pose it is.
      stampDisplayedPose(stern ? 'racing' : 'overhead', _racingBlend.mix);
    },
    get viewport() { return frameViewport; },
    onResize(source = viewport) {
      const next = cameraViewport(source);
      if (!next) return;
      frameViewport = next;
      const aspect = next.width / next.height;
      if (cam.aspect === aspect) return;
      cam.aspect = aspect;
      cam.updateProjectionMatrix();
    },
  };
}
