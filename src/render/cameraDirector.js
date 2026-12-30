import { globalToFrame } from '../core/coordinates.js';
import { isLocalGate } from '../presentation/gateIdentity.js';
import { entityWeaponBlocked } from '../combat/runtime.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { resolveEntitySelection } from '../ui/sim/stableSelection.js';
import { resolvePlottedSeamWorkpoint, resolveWaypointPresentationEntity } from '../ui/navigationWaypoint.js';
import { pilotInterruptsHeliosArrival } from '../runtime/adventureArrival.js';
import { readFrameOrigin } from './frameCoordinates.js';
import { CAMERA_DIRECTOR_COMBAT_MAX_ZOOM, CAMERA_ZOOM_MAX, CAMERA_ZOOM_MIN, DEFAULT_ZOOM } from './tabletopPolicy.js';
import { CAMERA_FRAMING_CONFIG } from '../data/cameraFraming.js';
import { runHandUp } from '../data/swarmFloor.js';
import { ORCHARD_GEOMETRY } from '../data/anvilOrchardBody.js';
import { stableEntityKey } from '../data/interactionDescriptorCatalog.js';
import { presentationAllowsPlayerFacingAction } from '../core/presentationAdmission.js';
import { indexedWorldRecordEntity } from '../world/livingWorldViews.js';
import { CERES_WORKFLEET_CONTRACT as CERES_WORKFLEET } from '../data/ceresWorkfleet.js';
import { entityIndexLane } from '../core/entityIndexRead.js';
import { finiteOr, clampNumber } from '../core/math.js';

// The combat zoom ceiling is defined in tabletopPolicy.js (the shared, Three-free
// framing policy the sim-lane projector also reads) and re-exported here so the
// director stays the import site every consumer already uses.
export { CAMERA_DIRECTOR_COMBAT_MAX_ZOOM };

export const CAMERA_DIRECTOR_MIN_ZOOM = 58;
// 58-180 is the authored pair envelope. A wider exact pair may use the chase camera's legal
// manual zoom ceiling rather than crop either ship, but must report that authored-envelope overflow.
export const CAMERA_DIRECTOR_MAX_ZOOM = 180;
export const CAMERA_DIRECTOR_ENGINE_MAX_ZOOM = CAMERA_ZOOM_MAX;
// Standard combat-pair margin: content stays inside NDC +/-0.80 → 10% context each side.
export const CAMERA_DIRECTOR_SAFE_NDC = 0.8;
// Focus shares the same 10% functional safe frame; extra cinematic tightening must never push an
// otherwise valid flyby outside the authored 58-180 envelope.
export const CAMERA_DIRECTOR_FOCUS_SAFE_NDC = CAMERA_DIRECTOR_SAFE_NDC;
export const CAMERA_DIRECTOR_EASE_S = 0.35;
export const INDUSTRIAL_SELECTION_HOLD_S = 0.8;
const INDUSTRIAL_EASE_S = 1.0;
const INDUSTRIAL_ENTER_RANGE = 320;
const INDUSTRIAL_EXIT_RANGE = 380;
const INDUSTRIAL_ENTER_SPEED = 55;
const INDUSTRIAL_EXIT_SPEED = 75;
const INDUSTRIAL_SAFE_NDC = 0.72;
const SEAM_MARKER_ID = 'onboarding:seam';
const RAID_MARKER_ID = 'onboarding:raid';
// Gate approach is a presentation-only cinematic envelope. Authored gates can be much larger than
// combat contacts; this ceiling matches the legal chase zoom limit and is never reachable outside
// an active entity-targeted gate autopilot lease.
export const CAMERA_DIRECTOR_GATE_MAX_ZOOM = 720;
export const CAMERA_DIRECTOR_GATE_SAFE_NDC = 0.78;

// Nearby active hostiles expand Focus/combat-tether zoom so attackers are not cropped off-frame.
export const CAMERA_DIRECTOR_THREAT_CONTEXT_RANGE = 280;
// Look into the immediate crossing corridor without abandoning the current pair. The horizon is
// scaled by the effective sim rate (Focus/bullet time) and each entity's displacement is bounded,
// so fast passes read ahead without the camera running away from ships already on screen.
export const CAMERA_DIRECTOR_PREDICT_S = 0.42;
export const CAMERA_DIRECTOR_PREDICT_MAX_WU = 64;
export const CAMERA_DIRECTOR_PREDICT_MIN_REL_SPEED = 72;

// Pair framing is functional geometry, so motion-reduction preferences do not alter its pose.
// Decorative shake remains outside the director in the chase-camera presentation layer.
// M2: focus outputs are frame-local; entity.pos is read as galactic-global and projected here.
//
// CAMERA-FOCUS-SEPARATION: ordinary mining/asteroid/non-hostile tether never enters combat pair
// modes (TETHER_PAIR / FOCUS_PAIR) — and since the 2026-09-16 owner feel verdict it never enters
// TWO_BODY either (see resolveTwoBodyLinePair); the chase camera's damped tether composition owns
// those. Hostile ship/drone massline owns TETHER_PAIR; FOCUS_PAIR is now
// reserved for the explicitly flagged onboarding trainer pair (see step()). Everything else,
// including a hostile Flyby Focus lease, stays FOLLOW so chase composition can apply its damped
// bias + threat-aware zoom-out instead of a discrete mode switch.

export const CameraDirectorMode = Object.freeze({
  FOLLOW: 'FOLLOW',
  FOCUS_PAIR: 'FOCUS_PAIR',
  TETHER_PAIR: 'TETHER_PAIR',
  // fh2-feel-frame-10: one queued look (boss entrance/break, hero beat, dock,
  // death, rest) owns the frame through the request queue below. Empty queue = no LOOK
  // frame anywhere, so lock/pair framing above is byte-identical when nothing asks.
  LOOK: 'LOOK',
  // PQ-159.01: twin bridle. Not a combat pair. Originally any taut line qualified, but a towed
  // body on a spring crosses the taut threshold constantly, so the mode flapped and the camera
  // re-took composition over and over (owner feel verdict 2026-09-16). Only the bridle — a
  // discrete player-chosen attachment — owns TWO_BODY now; see resolveTwoBodyLinePair.
  TWO_BODY: 'TWO_BODY',
  GATE_APPROACH: 'GATE_APPROACH',
  INDUSTRIAL: 'INDUSTRIAL',
  RECOVER: 'RECOVER',
});

// Owner feel verdict 2026-09-16: slow, purposeful zoom changes are welcome (speed framing,
// widening to hold a whole battle in frame); FRENETIC re-takes are not. The governor below is
// the family-wide safety net for that verdict, dosed by FREQUENCY, not by a single gap: a
// one-off immediate re-latch is a legitimate continuity contract (camera-focus-separation
// "same-target re-latch remains continuous"), but FAMILY_ENTRY_TRIP_ENTRIES takeovers inside
// FAMILY_ENTRY_WINDOW_S is flapping, and flapping loses camera authority for
// CAMERA_DIRECTOR_GOVERNOR_LOCK_S. Designed triggers are discrete and hysteretic and never
// trip it (docs/CAMERA_AUTO_MODES.md §1); the governor contains the damage if a future
// continuous trigger slips through anyway.
export const CAMERA_DIRECTOR_FLAP_WINDOW_S = 3.0;
export const CAMERA_DIRECTOR_FLAP_TRIP_ENTRIES = 3;
export const CAMERA_DIRECTOR_GOVERNOR_LOCK_S = 4.0;

// fh2-feel-frame-10 — the one camera request queue (R23). Other systems ask for a look
// through requestLook({ kind, subject, priority, holdS, returnS }); the director answers
// one at a time. Priorities per the brief: boss entrance 3, hero beat 2, dock 2,
// plus the landed bossBreak seam (frame-34: priority 3, hold 0.9, return 0.6, read from
// the one data row so caller and queue can never drift) and the two sticky kinds — death
// (the frame HOLDS its last composition, no fit change, until a new life) and rest (the
// hand of 3 / round end: ease to the ship over followSettleS and stay). A higher priority
// preempts a lower active look; the rest wait up to CAMERA_LOOK_WAIT_S then drop. A held
// lock (Tab selection) or the Line outranks every look in a fight (R10) — looks queue
// behind them except boss entrance (and the sticky death/rest beats, which are not fight
// looks: the player is dead or the cards are open).
export const CAMERA_LOOK_WAIT_S = 1.5;
const LOOK_FOLLOW_SETTLE_S = CAMERA_FRAMING_CONFIG.springs.followSettleS;
const LOOK_BOSS_BREAK = CAMERA_FRAMING_CONFIG.bossFraming;
export const CAMERA_LOOK_KINDS = Object.freeze({
  bossEntrance: Object.freeze({ priority: 3, holdS: 1.2, returnS: LOOK_FOLLOW_SETTLE_S, zoomFactor: 0.12 }),
  bossBreak: Object.freeze({
    priority: 3,
    holdS: LOOK_BOSS_BREAK.breakHoldS,
    returnS: LOOK_BOSS_BREAK.breakReturnS,
    zoomFactor: LOOK_BOSS_BREAK.breakZoomFactor,
  }),
  heroBeat: Object.freeze({ priority: 2, holdS: 0.5, returnS: LOOK_FOLLOW_SETTLE_S, zoomFactor: 0 }),
  dock: Object.freeze({ priority: 2, holdS: 0.9, returnS: LOOK_FOLLOW_SETTLE_S, zoomFactor: 0.25 }),
  death: Object.freeze({ priority: 3, holdS: 1.2, returnS: 0, zoomFactor: 0, sticky: true }),
  rest: Object.freeze({ priority: 3, holdS: 0, returnS: LOOK_FOLLOW_SETTLE_S, zoomFactor: 0, sticky: true }),
  framing: Object.freeze({ priority: 0, holdS: 4, returnS: LOOK_FOLLOW_SETTLE_S, zoomFactor: 0 }),
});
const LOOK_BYPASS_FIGHT_KINDS = new Set(['bossEntrance', 'death', 'rest']);

/** The takeover modes the flap governor doses. RECOVER is an exit ease, not a takeover. */
function isPairFamilyMode(mode) {
  return mode === CameraDirectorMode.TETHER_PAIR
    || mode === CameraDirectorMode.FOCUS_PAIR
    || mode === CameraDirectorMode.TWO_BODY
    || mode === CameraDirectorMode.GATE_APPROACH;
}

export const TWO_BODY_SEED = 15901;
export const TWIN_BRIDLE_DEF_ID = 'attachment_twin_bridle';
export const TWIN_BRIDLE_HEAD_ID = 'twin_bridle';
export const TAUT_LINE_PHASES = Object.freeze(['loaded', 'overload']);
export const TAUT_LINE_LOAD = 0.5;
export const TAUT_LINE_RATIO = 0.92;
export const TWO_BODY_SAFE_NDC = CAMERA_DIRECTOR_SAFE_NDC;

const DEFAULT_FOV = 50;
const DEFAULT_ASPECT = 16 / 9;
const DEFAULT_TILT_DEG = 60;
// The chase default (144) and floor (45) are tabletopPolicy's; the director never carries its own.
const DEFAULT_RADIUS = 4;
const FOLLOW_MIN_ZOOM = CAMERA_ZOOM_MIN;
const FIT_SEARCH_STEPS = 24;
const CONTEXT_ZOOM_OUT_STEP_MAX_WU = 5.5;

const _frameOriginScratch = { x: 0, z: 0 };
const _entityLocalA = { x: 0, z: 0 };
const _entityLocalB = { x: 0, z: 0 };
const _entityLocalThreat = { x: 0, z: 0 };
const _gateMetricsByVisualRoot = new WeakMap();

/** Photo mode owns the look-at; pair/gate modes must not steal a store still. */
export function photoModeHoldsDirector(state) {
  return !!(state && state.render && state.render.photoMode && state.render.photoMode.active);
}

function smoothstep01(value) {
  const t = clampNumber(finiteOr(value, 0), 0, 1);
  return t * t * (3 - 2 * t);
}

function entityFor(state, id) {
  if (id == null || !state || !state.entities || typeof state.entities.get !== 'function') return null;
  const entity = state.entities.get(id);
  if (!entity || entity.alive === false || !entity.pos) return null;
  if (!Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)) return null;
  return entity;
}

function entityRadius(entity) {
  return Math.max(0, finiteOr(entity && entity.radius, DEFAULT_RADIUS));
}

// Resolve only explicitly selected, currently actionable industrial identities. The Orchard's
// socket belongs to its frame; world-site support sensors are separately owned live entities.
// `out` is director-owned scratch, so the rendered frame does not allocate target records.
export function resolveIndustrialWorkpoint(state, player, out = {}) {
  const selected = entityFor(state, state?.player?.targetId);
  const data = selected?.data;
  if (!selected || !player?.pos || !data || data.worldSiteTargetable !== true
      || !presentationAllowsPlayerFacingAction(selected, state)) return null;
  let x = selected.pos.x, z = selected.pos.z, component = data.worldSiteComponentId || '';
  if (data.orchardId === 'anvil_storm_orchard' && data.orchardKind === 'frame'
      && data.worldRecordId === ORCHARD_GEOMETRY.worldRecordId
      && data.placeId === 'place_anvil_storm_orchard') {
    const choice = state.ui?.componentSelection;
    if (!choice || choice.targetId !== selected.id || choice.stableKey !== stableEntityKey(selected)) return null;
    const slot = choice.componentId === 'orchard_socket_0' ? 0
      : choice.componentId === 'orchard_socket_1' ? 1
        : choice.componentId === 'orchard_socket_2' ? 2 : -1;
    if (slot < 0) return null;
    const socket = ORCHARD_GEOMETRY.sockets[slot].position;
    const rot = finiteOr(selected.rot, 0), c = Math.cos(rot), s = Math.sin(rot);
    x += c * socket[0] - s * socket[2];
    z += s * socket[0] + c * socket[2];
    component = choice.componentId;
  } else if (data.worldSiteId && data.worldSiteComponentId
      && (data.role === 'world_site_component' || data.worldSiteStructural === true)) {
    if (data.worldSiteStructural === true) {
      // The near edge is the piece the pilot can reach; do not fit an entire enormous hull.
      const dx = player.pos.x - x, dz = player.pos.z - z, d = Math.hypot(dx, dz);
      const edge = Math.min(Math.max(0, entityRadius(selected) - 8), d);
      if (d > 0) { x += dx / d * edge; z += dz / d * edge; }
    }
  } else return null;
  out.entity = selected; out.component = component; out.x = x; out.z = z;
  return out;
}

// A lesson can frame its live rock before the pilot can aim at it. The marker supplies the
// occupant generation, so a reused ID cannot take the view.
function resolveTrainingRockWorkpoint(state, out) {
  const waypoint = resolvePlottedSeamWorkpoint(state) || state?.nav?.waypoint;
  if (waypoint?.onboarding !== true || (waypoint.markerId !== SEAM_MARKER_ID && waypoint.markerId !== RAID_MARKER_ID)
      || waypoint.presentationEntityGeneration == null || state.ui?.fieldBuildActive) return null;
  const rock = resolveWaypointPresentationEntity(state, waypoint);
  if (rock?.type !== 'asteroid' || !Number.isFinite(rock.pos?.x) || !Number.isFinite(rock.pos?.z)
      || !presentationAllowsPlayerFacingAction(rock, state)) return null;
  let held = null;
  if (waypoint.markerId === RAID_MARKER_ID) {
    const raid = state.onboarding?.raid;
    const line = state.player?.tether;
    if (!raid?.active || !line?.active || line.targetId !== raid.ids?.raider || rock.id !== raid.ids?.throwRock
        || rock.data?.raidRole !== 'throwRock') return null;
    held = entityFor(state, line.targetId);
    if (held?.data?.onboardingRaid !== true) return null;
  }
  out.entity = rock;
  out.component = waypoint.markerId;
  out.x = rock.pos.x;
  out.z = rock.pos.z;
  out.held = held;
  return out;
}

function readBodyXZ(body) {
  if (!body) return null;
  if (Number.isFinite(body.x) && Number.isFinite(body.z)) return { x: body.x, z: body.z };
  const pos = body.pos;
  if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) return { x: pos.x, z: pos.z };
  return null;
}

/** True when the HUD-facing tether mirror is a taut line (loaded/overload, or a high load/ratio). */
export function isLineTaut(tether) {
  if (!tether || tether.active === false) return false;
  const phase = String(tether.phase || '');
  if (TAUT_LINE_PHASES.includes(phase)) return true;
  const load = Number(tether.load);
  if (Number.isFinite(load) && load >= TAUT_LINE_LOAD) return true;
  const ratio = Number(tether.ratio ?? tether.stretchRatio ?? tether.tautRatio);
  return Number.isFinite(ratio) && ratio >= TAUT_LINE_RATIO;
}

function attachmentLooksLikeBridle(attachment) {
  if (!attachment || attachment.state === 'broken' || attachment.state === 'idle') return false;
  if (attachment.state && attachment.state !== 'active') return false;
  const defId = String(attachment.defId || attachment.attachmentDefId || '');
  const headId = String(attachment.headId || '');
  return defId === TWIN_BRIDLE_DEF_ID
    || headId === TWIN_BRIDLE_HEAD_ID
    || attachment.bridle === true;
}

function bridlePairFromIds(state, sourceId, targetId, attachmentId) {
  const a = entityFor(state, sourceId);
  const b = entityFor(state, targetId);
  if (!a || !b || a === b) return null;
  return { a, b, kind: 'bridle', attachmentId: attachmentId || null };
}

/** Twin-bridle world pair (the two chosen bodies). Player is not a third endpoint. */
export function resolveBridlePair(state) {
  // Live seam: tetherGameplay writes the player's bridle to player.remoteMassline.
  const remote = state && state.player && state.player.remoteMassline;
  if (remote && remote.active && (
    remote.kind === TWIN_BRIDLE_HEAD_ID
    || remote.headId === TWIN_BRIDLE_HEAD_ID
    || remote.bridle === true
  )) {
    const fromMirror = bridlePairFromIds(state, remote.sourceId, remote.targetId, remote.attachmentId);
    if (fromMirror) return fromMirror;
  }
  const attachments = state && state.combat && state.combat.attachments && state.combat.attachments.byId;
  if (attachments && typeof attachments === 'object') {
    const preferredId = remote && remote.attachmentId != null ? String(remote.attachmentId) : null;
    if (preferredId && Object.prototype.hasOwnProperty.call(attachments, preferredId)) {
      const preferred = attachments[preferredId];
      if (attachmentLooksLikeBridle(preferred)) {
        const fromPreferred = bridlePairFromIds(
          state, preferred.ownerId, preferred.targetId, preferred.id || preferredId,
        );
        if (fromPreferred) return fromPreferred;
      }
    }
    for (const key in attachments) {
      if (!Object.prototype.hasOwnProperty.call(attachments, key)) continue;
      const attachment = attachments[key];
      if (!attachmentLooksLikeBridle(attachment)) continue;
      const fromAttachment = bridlePairFromIds(
        state, attachment.ownerId, attachment.targetId, attachment.id || key,
      );
      if (fromAttachment) return fromAttachment;
    }
  }
  const tether = state && state.player && state.player.tether;
  if (tether && tether.active !== false && (
    tether.bridle === true
    || tether.headId === TWIN_BRIDLE_HEAD_ID
    || tether.attachmentId === TWIN_BRIDLE_DEF_ID
  )) {
    const player = entityFor(state, state.playerId);
    const other = entityFor(state, tether.targetId);
    if (player && other) return { a: player, b: other, kind: 'bridle', attachmentId: tether.attachmentId };
  }
  return null;
}

export function isTautOrBridle(tether, state) {
  if (state && resolveBridlePair(state)) return true;
  if (tether && (tether.bridle === true
    || tether.headId === TWIN_BRIDLE_HEAD_ID
    || tether.attachmentId === TWIN_BRIDLE_DEF_ID)) {
    return tether.active !== false;
  }
  return isLineTaut(tether);
}

/**
 * The two bodies a live twin bridle puts on the frame diagonal.
 *
 * Owner feel verdict (2026-09-16): a plain taut massline no longer takes the camera. The old
 * taut-line trigger fired on `phase === 'loaded'`, and the attachment spring crosses its stretch
 * epsilon constantly under tow — so the director entered and left TWO_BODY on every slack/taut
 * flip, each entry restarting the 0.35 s ease. Towing anything swung the view between a wide
 * pair-fit and the chase shot faster than the player could fly, with no way to control it.
 * Ordinary mining/tow tethers stay FOLLOW, where the one framing (stepCameraFraming) biases
 * the view toward the line's anchor continuously and damped. TWO_BODY remains for the twin bridle: a discrete
 * player-chosen attachment whose active state cannot flicker with spring stretch.
 */
export function resolveTwoBodyLinePair(state, player) {
  return resolveBridlePair(state);
}

/**
 * Frame two bodies so the taut line is the frame diagonal: AABB midpoint is the look-at, zoom
 * fits both radii inside the safe NDC. No-yaw chase camera cannot rotate onto the screen
 * diagonal, so the bounding box of the segment is the composition. Allocation-free when `out`
 * is provided.
 */
export function frameTwoBodyLine(a, b, view = {}, out = null) {
  const result = out || {
    focusX: 0,
    focusZ: 0,
    zoom: DEFAULT_ZOOM,
    requiredZoom: DEFAULT_ZOOM,
    overflow: false,
    ax: 0,
    az: 0,
    bx: 0,
    bz: 0,
  };
  const pa = readBodyXZ(a);
  const pb = readBodyXZ(b);
  if (!pa || !pb) {
    result.focusX = 0;
    result.focusZ = 0;
    result.zoom = DEFAULT_ZOOM;
    result.requiredZoom = DEFAULT_ZOOM;
    result.overflow = false;
    return result;
  }
  const ar = Math.max(0, finiteOr(a && a.radius, DEFAULT_RADIUS));
  const br = Math.max(0, finiteOr(b && b.radius, DEFAULT_RADIUS));
  const minX = Math.min(pa.x - ar, pb.x - br);
  const maxX = Math.max(pa.x + ar, pb.x + br);
  const minZ = Math.min(pa.z - ar, pb.z - br);
  const maxZ = Math.max(pa.z + ar, pb.z + br);
  const focusX = (minX + maxX) * 0.5;
  const focusZ = (minZ + maxZ) * 0.5;
  const fov = clampNumber(finiteOr(view.fov, DEFAULT_FOV), 10, 140);
  const aspect = Math.max(0.25, finiteOr(view.aspect, DEFAULT_ASPECT));
  const tilt = clampNumber(finiteOr(view.tiltDeg, DEFAULT_TILT_DEG), 1, 89) * Math.PI / 180;
  const tanHalfFov = Math.tan(fov * Math.PI / 360);
  const sinTilt = Math.sin(tilt);
  const cosTilt = Math.cos(tilt);
  const safeNdc = Math.max(0.2, finiteOr(view.safeNdc, TWO_BODY_SAFE_NDC));
  const zoomMax = Math.max(CAMERA_DIRECTOR_MIN_ZOOM, finiteOr(view.zoomMax, CAMERA_DIRECTOR_ENGINE_MAX_ZOOM));
  const required = Math.max(
    requiredZoomForLocal(pa.x, pa.z, ar, focusX, focusZ, tanHalfFov, aspect, sinTilt, cosTilt, safeNdc),
    requiredZoomForLocal(pb.x, pb.z, br, focusX, focusZ, tanHalfFov, aspect, sinTilt, cosTilt, safeNdc),
  );
  result.ax = pa.x;
  result.az = pa.z;
  result.bx = pb.x;
  result.bz = pb.z;
  result.focusX = focusX;
  result.focusZ = focusZ;
  result.requiredZoom = required;
  result.overflow = required > CAMERA_DIRECTOR_MAX_ZOOM + 1e-9;
  result.zoom = clampNumber(required, CAMERA_DIRECTOR_MIN_ZOOM, zoomMax);
  return result;
}

/** NDC extent of a body under the chase tilt/FOV used by the director (same contract as pair tests). */
export function projectBodyNdc(body, frame, view = {}) {
  const pos = readBodyXZ(body);
  if (!pos || !frame) return { x: Infinity, y: Infinity, depth: 0 };
  const fov = clampNumber(finiteOr(view.fov, DEFAULT_FOV), 10, 140);
  const aspect = Math.max(0.25, finiteOr(view.aspect, DEFAULT_ASPECT));
  const tilt = clampNumber(finiteOr(view.tiltDeg, DEFAULT_TILT_DEG), 1, 89) * Math.PI / 180;
  const tanHalf = Math.tan(fov * Math.PI / 360);
  const radius = Math.max(0, finiteOr(body && body.radius, DEFAULT_RADIUS));
  const dx = pos.x - finiteOr(frame.focusX, 0);
  const dz = pos.z - finiteOr(frame.focusZ, 0);
  const zoom = Math.max(1e-3, finiteOr(frame.zoom, DEFAULT_ZOOM));
  const nearestDepth = zoom - (Math.cos(tilt) * Math.abs(dz) + radius);
  const depth = Math.max(1e-3, nearestDepth);
  return {
    x: (Math.abs(dx) + radius) / (depth * tanHalf * aspect),
    y: (Math.sin(tilt) * Math.abs(dz) + radius) / (depth * tanHalf),
    depth: nearestDepth,
  };
}

export function bodyInsideDirectorFrame(body, frame, view = {}, limit = 1) {
  const ndc = projectBodyNdc(body, frame, view);
  if (!(ndc.depth > 0)) return false;
  const cap = Math.max(0.2, finiteOr(limit, 1));
  return ndc.x <= cap + 1e-6 && ndc.y <= cap + 1e-6;
}

function boundedPredictionOffset(entity, horizonS, out) {
  const vx = finiteOr(entity && entity.vel && entity.vel.x, 0);
  const vz = finiteOr(entity && entity.vel && entity.vel.z, 0);
  let x = vx * horizonS;
  let z = vz * horizonS;
  const distance = Math.hypot(x, z);
  if (distance > CAMERA_DIRECTOR_PREDICT_MAX_WU && distance > 1e-9) {
    const scale = CAMERA_DIRECTOR_PREDICT_MAX_WU / distance;
    x *= scale;
    z *= scale;
  }
  out.x = x;
  out.z = z;
  return out;
}

function resolvePairPrediction(worldRate, player, target, playerX, playerZ, targetX, targetZ, out) {
  const pvx = finiteOr(player && player.vel && player.vel.x, 0);
  const pvz = finiteOr(player && player.vel && player.vel.z, 0);
  const tvx = finiteOr(target && target.vel && target.vel.x, 0);
  const tvz = finiteOr(target && target.vel && target.vel.z, 0);
  const relativeSpeed = Math.hypot(tvx - pvx, tvz - pvz);
  const horizonS = relativeSpeed >= CAMERA_DIRECTOR_PREDICT_MIN_REL_SPEED
    ? CAMERA_DIRECTOR_PREDICT_S * clampNumber(finiteOr(worldRate, 1), 0, 1)
    : 0;
  boundedPredictionOffset(player, horizonS, out.playerOffset);
  boundedPredictionOffset(target, horizonS, out.targetOffset);
  out.horizonS = horizonS;
  out.playerX = playerX + out.playerOffset.x;
  out.playerZ = playerZ + out.playerOffset.z;
  out.targetX = targetX + out.targetOffset.x;
  out.targetZ = targetZ + out.targetOffset.z;
  return out;
}

function visualBoundsFromRoot(root) {
  if (!root || typeof root !== 'object') return null;
  const queue = [root];
  const seen = new Set();
  // Authored-place boundaries normally expose the active root through userData.hull. The bounded
  // walk also tolerates HLOD wrappers and loading/fallback roots without importing Three.js here.
  for (let i = 0; i < queue.length && i < 32; i++) {
    const node = queue[i];
    if (!node || seen.has(node)) continue;
    seen.add(node);
    const data = node.userData || {};
    const bounds = data.visualBounds;
    const size = bounds && bounds.size;
    if (Array.isArray(size) && size.length >= 3 && size.every((value) => Number.isFinite(Number(value)) && Number(value) > 0)) {
      return {
        center: Array.isArray(bounds.center) ? bounds.center.map((value) => finiteOr(Number(value), 0)) : [0, 0, 0],
        size: size.map((value) => Number(value)),
      };
    }
    if (data.hull && data.hull !== node) queue.push(data.hull);
    if (Array.isArray(node.children)) queue.push(...node.children);
  }
  return null;
}

/**
 * Read the mounted authored gate's actual runtime bounds. During async asset upgrade the procedural
 * fallback has no recorded AABB, so dockRadius supplies a conservative aperture-sized fallback.
 * This is render metadata only; it never mutates the deterministic entity/sim state.
 */
export function resolveGateVisualMetrics(gate) {
  if (!gate || !gate.data || (!gate.data.isGate && !gate.data.isWormhole)) return null;
  const root = gate.view && gate.view.root || gate.mesh || null;
  // Runtime upgrades replace userData.hull, so the cache naturally invalidates when the authored
  // GLB takes over without polling mutable asset state or allocating AABB helpers every frame.
  const visualRoot = root && root.userData && root.userData.hull || root;
  const cached = visualRoot && _gateMetricsByVisualRoot.get(visualRoot);
  if (cached) return cached;
  const bounds = visualBoundsFromRoot(root);
  if (bounds) {
    const sx = bounds.size[0];
    const sy = bounds.size[1];
    const sz = bounds.size[2];
    // Gate assets are authored with one shallow depth axis and two aperture-plane axes. Sorting
    // makes the metric independent of the gate's yaw and of whether the source uses X or Z forward.
    const axes = [sx, sy, sz].sort((a, b) => a - b);
    const depthHalf = axes[0] * 0.5;
    const apertureRadius = Math.max(16, Math.min(axes[1], axes[2]) * 0.38);
    const metrics = {
      source: 'authored',
      center: bounds.center,
      size: bounds.size,
      boundsRadius: Math.hypot(sx, sy, sz) * 0.5,
      apertureRadius,
      depthHalf,
    };
    if (visualRoot) _gateMetricsByVisualRoot.set(visualRoot, metrics);
    return metrics;
  }

  const dockRadius = Math.max(16, finiteOr(Number(gate.data.dockRadius), entityRadius(gate) * 2));
  const metrics = {
    source: 'fallback',
    center: [0, 0, 0],
    size: [dockRadius * 0.42, dockRadius * 2.1, dockRadius * 2.1],
    boundsRadius: dockRadius * 1.52,
    apertureRadius: dockRadius * 0.72,
    depthHalf: dockRadius * 0.21,
  };
  if (visualRoot) _gateMetricsByVisualRoot.set(visualRoot, metrics);
  return metrics;
}

export function resolveGateApproachTarget(state, player, activeGateId = null) {
  if (!player?.pos) return null;
  const autopilot = state?.nav?.autopilot;
  const jump = state?.jump;
  let gate;
  if (jump?.via === 'gate' && jump.targetSectorId
      && (jump.state === 'CHARGING' || jump.state === 'JUMPING')) {
    // AP releases at the dock radius, often just before the burn. Keep this
    // mouth in frame through the charge even on a manual approach.
    const gates = entityIndexLane(state, 'gates') || state.entities?.values() || [];
    for (const candidate of gates) {
      if (isLocalGate(state, candidate, jump.targetSectorId)
          && Number.isFinite(candidate.pos?.x) && Number.isFinite(candidate.pos?.z)) {
        gate = candidate;
        break;
      }
    }
  } else {
    if (!autopilot?.active || (autopilot.targetEntityId == null && !autopilot.stable)) return null;
    // A durable selection follows a rematerialized gate across sector re-entry.
    gate = autopilot.stable
      ? resolveEntitySelection(state, autopilot.stable)
      : entityFor(state, autopilot.targetEntityId);
  }
  // The stable path proves identity but not position — a live gate still composing its body
  // mid-rematerialize resolves yet has no pos, and the metric math below dereferences it.
  if (!gate || !gate.pos || !Number.isFinite(gate.pos.x) || !Number.isFinite(gate.pos.z)) return null;
  if (!gate.data || (!gate.data.isGate && !gate.data.isWormhole)) return null;
  const metrics = resolveGateVisualMetrics(gate);
  if (!metrics) return null;
  const distance = Math.hypot(gate.pos.x - player.pos.x, gate.pos.z - player.pos.z);
  // Acquire early enough to reveal the aperture before the oversized shell reaches the camera.
  // A modest hysteresis band prevents steering/avoidance corrections from chattering at the edge.
  const acquireRange = clampNumber(metrics.apertureRadius * 2, 280, 520);
  const releaseRange = acquireRange * 1.18;
  const sameLease = activeGateId != null && String(activeGateId) === String(gate.id);
  if (distance > (sameLease ? releaseRange : acquireRange)) return null;
  const zoomMax = clampNumber(metrics.apertureRadius * 3.4, CAMERA_DIRECTOR_ENGINE_MAX_ZOOM, CAMERA_DIRECTOR_GATE_MAX_ZOOM);
  const rangeT = clampNumber(distance / acquireRange, 0, 1);
  const visualFloor = clampNumber(metrics.apertureRadius * (1.15 + rangeT * 0.48), 120, zoomMax);
  const nearPlane = clampNumber(metrics.depthHalf * 0.9, 1, Math.min(160, visualFloor * 0.34));
  return { gate, targetId: gate.id, metrics, distance, acquireRange, releaseRange, zoomMax, visualFloor, nearPlane };
}

/** Hostile ship/drone massline may request combat pair framing; asteroids, civilians, and clean-law
 * patrols may not. Keep this presentation classification aligned with the live team model without
 * importing a sim system into render code. */
export function isCombatPairTetherTarget(state, player, target) {
  if (!target || target.alive === false) return false;
  if (target.type !== 'ship' && target.type !== 'drone') return false;
  const pTeam = player && player.team;
  if (pTeam == null) return false;
  // Share the same fresh hostility oracle as Flyby Focus acquisition and the contact strip. A raw
  // team mismatch is not authorization: traders, parleying raiders, and clean patrols stay neutral.
  return isHostileToPlayer(target, pTeam, state);
}

function isExplicitTrainingFocusTarget(player, target) {
  if (!target || target.alive === false || target === player) return false;
  if (target.type !== 'ship' && target.type !== 'drone') return false;
  return target.data?.onboardingTraining === true
    && target.data?.trainingFocusEligible === true;
}

function isActiveHostileThreat(state, player, entity, primaryTarget) {
  if (!entity || entity === player || entity === primaryTarget) return false;
  if (entity.alive === false || !entity.pos) return false;
  if (entity.type !== 'ship' && entity.type !== 'drone') return false;
  if (entity.hull != null && entity.hull <= 0) return false;
  const pTeam = player && player.team;
  return pTeam != null && isHostileToPlayer(entity, pTeam, state);
}

function requiredZoomForLocal(
  localX, localZ, radius, focusX, focusZ, tanHalfFov, aspect, sinTilt, cosTilt,
  safeNdc = CAMERA_DIRECTOR_SAFE_NDC,
) {
  const r = Math.max(0, finiteOr(radius, DEFAULT_RADIUS));
  const safe = Math.max(0.2, finiteOr(safeNdc, CAMERA_DIRECTOR_SAFE_NDC));
  const dx = Math.abs(localX - focusX) + r;
  const dz = Math.abs(localZ - focusZ);
  // Treat entity.radius as a sphere, not a ground-plane disc. A sphere can consume one full radius
  // along both the camera-up and camera-depth axes regardless of chase tilt.
  const depthReserve = cosTilt * dz + r;
  const horizontal = dx / (safe * tanHalfFov * aspect) + depthReserve;
  const vertical = (sinTilt * dz + r) / (safe * tanHalfFov) + depthReserve;
  return Math.max(horizontal, vertical, CAMERA_DIRECTOR_MIN_ZOOM);
}

function requiredZoomForEntity(
  entity, focusX, focusZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin, localOut,
  safeNdc = CAMERA_DIRECTOR_SAFE_NDC,
) {
  const local = globalToFrame(entity.pos, frameOrigin, localOut || _entityLocalA);
  return requiredZoomForLocal(
    local.x, local.z, entityRadius(entity),
    focusX, focusZ, tanHalfFov, aspect, sinTilt, cosTilt, safeNdc,
  );
}

function cameraThreatCandidates(state) {
  const index = state && state.entityIndex;
  if (entityIndexLane(state, 'shipLike')) {
    return index.shipLike;
  }
  return state && state.entities && typeof state.entities.values === 'function'
    ? state.entities.values()
    : [];
}

function requiredThreatContextZoom(
  state, player, primaryTarget, focusX, focusZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin,
  safeNdc = CAMERA_DIRECTOR_SAFE_NDC, activeOnly = false,
) {
  if (!state || !player || !player.pos || !state.entities || typeof state.entities.values !== 'function') {
    return CAMERA_DIRECTOR_MIN_ZOOM;
  }
  const range = CAMERA_DIRECTOR_THREAT_CONTEXT_RANGE;
  const range2 = range * range;
  let required = CAMERA_DIRECTOR_MIN_ZOOM;
  for (const ent of cameraThreatCandidates(state)) {
    if (!isActiveHostileThreat(state, player, ent, primaryTarget)) continue;
    if (activeOnly) {
      const combat = ent.data && ent.data.combat;
      if (!(combat && (combat.targetId === player.id || combat.lockTarget === player.id))
        || entityWeaponBlocked(state, ent)) continue;
    }
    const dx = ent.pos.x - player.pos.x;
    const dz = ent.pos.z - player.pos.z;
    if (dx * dx + dz * dz > range2) continue;
    required = Math.max(
      required,
      requiredZoomForEntity(
        ent, focusX, focusZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin,
        _entityLocalThreat, safeNdc,
      ),
    );
  }
  return required;
}

export function createCameraDirector() {
  const output = {
    mode: CameraDirectorMode.FOLLOW,
    focusX: 0,
    focusZ: 0,
    zoom: DEFAULT_ZOOM,
    targetId: null,
    overflow: false,
    preferredBandExceeded: false,
    requiredZoom: DEFAULT_ZOOM,
    nearPlane: 1,
    gateBoundsRadius: 0,
    gateApertureRadius: 0,
    predictiveHorizonS: 0,
    predictiveLeadX: 0,
    predictiveLeadZ: 0,
    // Seconds of flap-governor lockout remaining (0 = takeovers allowed). Diagnostics for the
    // runtime witness; the lock itself lives in closure state.
    governorLockS: 0,
  };
  const pairPrediction = {
    horizonS: 0,
    playerX: 0,
    playerZ: 0,
    targetX: 0,
    targetZ: 0,
    playerOffset: { x: 0, z: 0 },
    targetOffset: { x: 0, z: 0 },
  };
  const twoBodyPose = {
    focusX: 0,
    focusZ: 0,
    zoom: DEFAULT_ZOOM,
    requiredZoom: DEFAULT_ZOOM,
    overflow: false,
    ax: 0,
    az: 0,
    bx: 0,
    bz: 0,
  };
  const twoBodyA = { x: 0, z: 0, radius: 0 };
  const twoBodyB = { x: 0, z: 0, radius: 0 };
  const twoBodyView = { fov: DEFAULT_FOV, aspect: DEFAULT_ASPECT, tiltDeg: DEFAULT_TILT_DEG, safeNdc: TWO_BODY_SAFE_NDC };
  // Geometry only: the chase camera has already resolved the hull's drawn pose.
  // Hostility, target authority, and threat membership still read the real sim entity.
  const presentedPlayer = { pos: { x: 0, z: 0 }, radius: 0, vel: null };
  let initialized = false;
  let transitionStartX = 0;
  let transitionStartZ = 0;
  let transitionStartZoom = DEFAULT_ZOOM;
  let transitionStartNear = 1;
  let transitionElapsed = CAMERA_DIRECTOR_EASE_S;
  // The camera switch cooldown measures wall seconds, including during slow motion.
  let clockS = 0;
  let governorLockUntilS = -Infinity;
  const pairFamilyEntryClocks = [];
  // Keep one continuous shot of the physical sling after the rope goes away. The existing
  // masslineImpacts observer owns the bounded ballistic lifetime and its impact receipt;
  // the camera only reads it, and never creates a second throw tracker in simulation state.
  let lastTetherTick = -Infinity;
  const industrialPoint = { entity: null, component: '', x: 0, z: 0, held: null };
  let industrialCandidate = null, industrialComponent = '', industrialGeneration = null;
  let industrialHeldS = 0, industrialZoomRevision = null, industrialZoomOverride = null;
  let industrialCutter = null, industrialCutterScanAt = -Infinity;
  // Request-queue records: four preallocated slots, written in place by requestLook and
  // ticked by step() on the presentation clock (clockS — never wall time, never simTime).
  // No clock runs while a look is suppressed behind a lock/Line/pair mode; instead the
  // record ages out after CAMERA_LOOK_WAIT_S of suppression, like a waiting look.
  function newLookRecord() {
    return {
      used: false, kind: '', subjectRef: null, subjectId: null,
      priority: 1, holdS: 0, returnS: LOOK_FOLLOW_SETTLE_S, zoomFactor: 0, sticky: false,
      enqueuedAtS: 0, phase: 'waiting', elapsedS: 0, suppressedS: 0, wasSuppressed: false, blend: 0,
      entryX: 0, entryZ: 0, entryZoom: DEFAULT_ZOOM,
      retX: 0, retZ: 0, retZoom: DEFAULT_ZOOM,
      lastX: 0, lastZ: 0, lastZoom: DEFAULT_ZOOM,
    };
  }
  const lookSlots = [newLookRecord(), newLookRecord(), newLookRecord(), newLookRecord()];
  let lookActiveIdx = -1;
  const lookA = { x: 0, z: 0 };
  const lookB = { x: 0, z: 0 };

  function freeLookRecord(index) {
    const rec = lookSlots[index];
    rec.used = false; rec.kind = ''; rec.subjectRef = null; rec.subjectId = null;
    rec.phase = 'waiting'; rec.elapsedS = 0; rec.suppressedS = 0; rec.wasSuppressed = false; rec.blend = 0;
    if (lookActiveIdx === index) lookActiveIdx = -1;
  }

  function allocLookSlot() {
    for (let i = 0; i < lookSlots.length; i++) {
      if (!lookSlots[i].used) return i;
    }
    return -1;
  }

  function fillLookRecord(index, kind, subject, subjectId, priority, holdS, returnS, zoomFactor, sticky) {
    const rec = lookSlots[index];
    rec.used = true;
    rec.kind = kind;
    rec.subjectRef = subject;
    rec.subjectId = subjectId;
    rec.priority = priority;
    rec.holdS = holdS;
    rec.returnS = returnS;
    rec.zoomFactor = zoomFactor;
    rec.sticky = sticky;
    rec.enqueuedAtS = clockS;
    rec.phase = 'waiting';
    rec.elapsedS = 0;
    rec.suppressedS = 0;
    rec.wasSuppressed = false;
    rec.blend = 0;
    return rec;
  }

  function requestLook(req = {}) {
    // Every live producer names its kind; a kindless request takes the hero-beat row.
    const kind = typeof req.kind === 'string' && req.kind ? req.kind : 'heroBeat';
    const spec = CAMERA_LOOK_KINDS[kind] || null;
    const priority = clampNumber(finiteOr(Number(req.priority), spec ? spec.priority : 1), 0, 3);
    const holdS = Math.max(0, finiteOr(Number(req.holdS), spec ? spec.holdS : 0.8));
    const returnS = Math.max(0, finiteOr(Number(req.returnS), spec ? spec.returnS : LOOK_FOLLOW_SETTLE_S));
    const zoomFactor = finiteOr(Number(req.zoomFactor), spec ? spec.zoomFactor : 0);
    let subject = null;
    let subjectId = req.subjectId != null ? req.subjectId : null;
    if (req.subject && typeof req.subject === 'object') {
      subject = req.subject;
      if (subjectId == null && subject.id != null) subjectId = subject.id;
    } else if (req.subject != null && subjectId == null) {
      subjectId = req.subject;
    }
    // One active look: a strictly higher priority preempts a lower active one (the
    // displaced look is dropped, not resumed — its beat has passed). Equal priority
    // never preempts, so death/rest (3) cannot be displaced by another priority-3 beat.
    if (lookActiveIdx >= 0 && priority > lookSlots[lookActiveIdx].priority) {
      freeLookRecord(lookActiveIdx);
    }
    let index = allocLookSlot();
    if (index < 0) {
      // Full: only a strictly higher priority than the weakest waiting look evicts it.
      let worstIdx = -1;
      let worstPriority = Infinity;
      for (let i = 0; i < lookSlots.length; i++) {
        const rec = lookSlots[i];
        if (rec.used && i !== lookActiveIdx && rec.priority < worstPriority) {
          worstPriority = rec.priority;
          worstIdx = i;
        }
      }
      if (worstIdx < 0 || !(priority > worstPriority)) return false;
      freeLookRecord(worstIdx);
      index = worstIdx;
    }
    fillLookRecord(index, kind, subject, subjectId, priority, holdS, returnS, zoomFactor,
      spec ? spec.sticky === true : false);
    return true;
  }

  function cancelLookKind(kind) {
    let freed = false;
    for (let i = 0; i < lookSlots.length; i++) {
      if (lookSlots[i].used && lookSlots[i].kind === kind) {
        freeLookRecord(i);
        freed = true;
      }
    }
    return freed;
  }

  function lookState() {
    const active = lookActiveIdx >= 0 ? lookSlots[lookActiveIdx] : null;
    let waiting = 0;
    for (let i = 0; i < lookSlots.length; i++) {
      if (lookSlots[i].used && i !== lookActiveIdx) waiting++;
    }
    return {
      active: active ? {
        kind: active.kind, priority: active.priority, holdS: active.holdS,
        returnS: active.returnS, blend: active.blend, phase: active.phase,
        subjectId: active.subjectId,
      } : null,
      waiting,
    };
  }

  function lookFightSuppressed(state, rec) {
    if (LOOK_BYPASS_FIGHT_KINDS.has(rec.kind)) return false;
    const pl = state && state.player;
    if (!pl) return false;
    // A held Tab lock or the Line outranks every fight look (R10): the frame the lock
    // framing owns is never taken by a queued beat.
    if (pl.targetId != null) return true;
    // A boss is usually killed with the Rope in hand, so the Line alone does not hold back its fall.
    return pl.tether?.active === true && rec.kind !== 'bossBreak';
  }

  function resolveLookSubject(state, rec) {
    // A captured subject object is read directly: the boss-break subject is a dead hull
    // captured at emit time, alive===false and possibly already reaped from the graph.
    const ref = rec.subjectRef;
    if (ref && ref.pos && Number.isFinite(ref.pos.x) && Number.isFinite(ref.pos.z)) return ref;
    if (rec.subjectId != null) return entityFor(state, rec.subjectId);
    return null;
  }

  function findLookRecord(kind) {
    for (let i = 0; i < lookSlots.length; i++) {
      if (lookSlots[i].used && lookSlots[i].kind === kind) return i;
    }
    return -1;
  }

  // Age out waiters past CAMERA_LOOK_WAIT_S (the active record is exempt). Called
  // after promotion on the ordinary tick — so a look completing this tick promotes
  // its waiter before expiry can race it (mutual-kill death) — and inside the
  // suppressed branch below, so waiters queued behind a suppressed active still age
  // out during a long lock instead of resurrecting stale on unlock.
  function ageOutExpiredWaiters(now) {
    for (let i = 0; i < lookSlots.length; i++) {
      const rec = lookSlots[i];
      if (rec.used && i !== lookActiveIdx && now - rec.enqueuedAtS > CAMERA_LOOK_WAIT_S) {
        freeLookRecord(i);
      }
    }
  }

  // The queue tick (step is its only caller): advances the active look's hold/return
  // clocks, promotes the strongest waiting look when the frame is free, and only then
  // ages the remaining waiters out after CAMERA_LOOK_WAIT_S — expiry judged after
  // promotion, so a look completing this tick hands the frame to its waiter instead of
  // the waiter's expiry racing it (mutual-kill death). Returns true when an active look
  // may render this frame. The rest kind is raised/cleared by the one live signal —
  // the hand of 3 is up (runHandUp) — through the same records.
  function advanceLookQueue(frameDt, wallDt, state, pairModeOwns) {
    const now = clockS;
    const restWanted = runHandUp(state?.run);
    let restIdx = findLookRecord('rest');
    if (restWanted && restIdx < 0) {
      const slot = allocLookSlot();
      if (slot >= 0) {
        const spec = CAMERA_LOOK_KINDS.rest;
        fillLookRecord(slot, 'rest', null, null, spec.priority, spec.holdS, spec.returnS, 0, true);
        restIdx = slot;
      }
    }
    if (restIdx >= 0 && !restWanted) {
      if (restIdx === lookActiveIdx && lookSlots[restIdx].phase === 'hold') {
        const rec = lookSlots[restIdx];
        rec.phase = 'return';
        rec.elapsedS = 0;
        rec.retX = rec.lastX; rec.retZ = rec.lastZ; rec.retZoom = rec.lastZoom;
      } else if (restIdx !== lookActiveIdx) {
        freeLookRecord(restIdx);
      }
    }
    if (lookActiveIdx >= 0) {
      const rec = lookSlots[lookActiveIdx];
      const suppressed = pairModeOwns || lookFightSuppressed(state, rec);
      if (suppressed) {
        rec.wasSuppressed = true;
        rec.suppressedS += frameDt;
        if (rec.suppressedS > CAMERA_LOOK_WAIT_S) freeLookRecord(lookActiveIdx);
        ageOutExpiredWaiters(now);
        return false;
      }
      rec.suppressedS = 0;
      if (rec.wasSuppressed) {
        // Resume after a lock/pair took the frame: the stale blend origin (entry/ret
        // pose from before suppression) would teleport the shot back to it. Recapture
        // the origin from the pose actually on screen now and re-ease from there.
        // Death is exempt — its entry pose IS the held composition.
        rec.wasSuppressed = false;
        if (rec.kind !== 'death') {
          rec.elapsedS = 0;
          if (rec.phase === 'return') {
            rec.retX = output.focusX; rec.retZ = output.focusZ; rec.retZoom = output.zoom;
          } else {
            rec.entryX = output.focusX; rec.entryZ = output.focusZ; rec.entryZoom = output.zoom;
          }
          rec.lastX = output.focusX; rec.lastZ = output.focusZ; rec.lastZoom = output.zoom;
        }
      }
      const advDt = (rec.kind === 'rest' || rec.kind === 'dock') && Number.isFinite(wallDt) && wallDt >= 0 ? wallDt : frameDt;
      if (rec.sticky && rec.phase === 'hold') {
        rec.elapsedS += advDt;
      } else if (rec.sticky && rec.phase === 'return') {
        // Only rest returns (the hand closes); death never enters return.
        rec.elapsedS += advDt;
        if (rec.elapsedS >= Math.max(rec.returnS, 1e-3)) freeLookRecord(lookActiveIdx);
      } else if (rec.phase === 'hold') {
        if (rec.kind !== 'framing' || state?.mode === 'flight') rec.elapsedS += advDt;
        if (rec.elapsedS >= rec.holdS) {
          rec.phase = 'return';
          rec.elapsedS = 0;
          rec.retX = rec.lastX; rec.retZ = rec.lastZ; rec.retZoom = rec.lastZoom;
        }
      } else {
        rec.elapsedS += advDt;
        if (rec.elapsedS >= Math.max(rec.returnS, 1e-3)) freeLookRecord(lookActiveIdx);
      }
    }
    if (lookActiveIdx < 0 && !pairModeOwns) {
      let bestIdx = -1;
      for (let i = 0; i < lookSlots.length; i++) {
        const rec = lookSlots[i];
        if (!rec.used || lookFightSuppressed(state, rec)) continue;
        if (bestIdx < 0
          || rec.priority > lookSlots[bestIdx].priority
          || (rec.priority === lookSlots[bestIdx].priority
            && rec.enqueuedAtS < lookSlots[bestIdx].enqueuedAtS)) {
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) {
        const rec = lookSlots[bestIdx];
        rec.phase = 'hold';
        rec.elapsedS = 0;
        rec.suppressedS = 0;
        rec.wasSuppressed = false;
        rec.blend = 0;
        rec.entryX = output.focusX; rec.entryZ = output.focusZ; rec.entryZoom = output.zoom;
        rec.lastX = rec.entryX; rec.lastZ = rec.entryZ; rec.lastZoom = rec.entryZoom;
        lookActiveIdx = bestIdx;
      }
    }
    ageOutExpiredWaiters(now);
    return lookActiveIdx >= 0;
  }

  function syncFollow(focusX = 0, focusZ = 0, zoom = DEFAULT_ZOOM) {
    output.mode = CameraDirectorMode.FOLLOW;
    output.focusX = finiteOr(focusX, 0);
    output.focusZ = finiteOr(focusZ, 0);
    output.zoom = finiteOr(zoom, DEFAULT_ZOOM);
    output.targetId = null;
    output.overflow = false;
    output.preferredBandExceeded = false;
    output.requiredZoom = output.zoom;
    output.nearPlane = 1;
    output.gateBoundsRadius = 0;
    output.gateApertureRadius = 0;
    output.predictiveHorizonS = 0;
    output.predictiveLeadX = 0;
    output.predictiveLeadZ = 0;
    output.governorLockS = Math.max(0, governorLockUntilS - clockS);
    transitionStartX = output.focusX;
    transitionStartZ = output.focusZ;
    transitionStartZoom = output.zoom;
    transitionStartNear = output.nearPlane;
    transitionElapsed = CAMERA_DIRECTOR_EASE_S;
    initialized = true;
    return output;
  }

  function reset(focusX = 0, focusZ = 0, zoom = DEFAULT_ZOOM, preserveWaitingFraming = false) {
    lastTetherTick = -Infinity;
    industrialCandidate = null; industrialHeldS = 0; industrialZoomOverride = null;
    industrialZoomRevision = null;
    industrialCutter = null; industrialCutterScanAt = -Infinity;
    for (let i = 0; i < lookSlots.length; i++) {
      const rec = lookSlots[i];
      if (preserveWaitingFraming && rec.kind === 'framing' && rec.phase === 'waiting') continue;
      freeLookRecord(i);
    }
    return syncFollow(focusX, focusZ, zoom);
  }

  function beginTransition() {
    transitionStartX = output.focusX;
    transitionStartZ = output.focusZ;
    transitionStartZoom = output.zoom;
    transitionStartNear = finiteOr(output.nearPlane, 1);
    transitionElapsed = 0;
  }

  function requiredPairZoom(
    first, second, focusX, focusZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin, safeNdc,
    prediction = null,
  ) {
    let required = Math.max(
      requiredZoomForEntity(first, focusX, focusZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin, _entityLocalA, safeNdc),
      requiredZoomForEntity(second, focusX, focusZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin, _entityLocalB, safeNdc),
    );
    if (prediction && prediction.horizonS > 0) {
      required = Math.max(
        required,
        requiredZoomForLocal(
          prediction.playerX, prediction.playerZ, entityRadius(first), focusX, focusZ,
          tanHalfFov, aspect, sinTilt, cosTilt, safeNdc,
        ),
        requiredZoomForLocal(
          prediction.targetX, prediction.targetZ, entityRadius(second), focusX, focusZ,
          tanHalfFov, aspect, sinTilt, cosTilt, safeNdc,
        ),
      );
    }
    return required;
  }

  function requiredCombatZoom(
    state, player, target, focusX, focusZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin, pairSafeNdc,
    prediction = null, threatPlayer = player, activeOnly = false,
  ) {
    const pairRequired = requiredPairZoom(
      player, target, focusX, focusZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin, pairSafeNdc,
      prediction,
    );
    const threatRequired = requiredThreatContextZoom(
      state, threatPlayer, target, focusX, focusZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin,
      activeOnly ? 0.95 : CAMERA_DIRECTOR_SAFE_NDC, activeOnly,
    );
    return Math.max(pairRequired, threatRequired);
  }

  return {
    output,
    reset,
    syncFollow,
    requestLook,
    lookState,
    cancelLookKind,
    /** PIC-23 — end and cancel both land here. One path back to FOLLOW. */
    handoffToFollow() {
      return syncFollow(output.focusX, output.focusZ, output.zoom);
    },
    reprojectFrame(dx, dz) {
      const ox = Number.isFinite(dx) ? dx : 0;
      const oz = Number.isFinite(dz) ? dz : 0;
      if (ox === 0 && oz === 0) return;
      output.focusX += ox;
      output.focusZ += oz;
      transitionStartX += ox;
      transitionStartZ += oz;
    },
    step(dt, state, player, view = {}) {
      const frameOrigin = readFrameOrigin(state, _frameOriginScratch);
      // view.followX/Z are already frame-local from the chase camera. Fallback converts player global.
      let followX = finiteOr(view.followX, NaN);
      let followZ = finiteOr(view.followZ, NaN);
      if (!Number.isFinite(followX) || !Number.isFinite(followZ)) {
        if (player && player.pos) {
          globalToFrame(player.pos, frameOrigin, _entityLocalA);
          followX = _entityLocalA.x;
          followZ = _entityLocalA.z;
        } else {
          followX = 0;
          followZ = 0;
        }
      }
      const followZoom = finiteOr(view.followZoom, DEFAULT_ZOOM);
      const frameDt = clampNumber(finiteOr(dt, 0), 0, 0.1);
      if (!initialized) reset(followX, followZ, followZoom);
      clockS += frameDt;

      const framingIdx = findLookRecord('framing');
      if (framingIdx >= 0 && state?.mode === 'flight'
        && pilotInterruptsHeliosArrival(state.input, lookSlots[framingIdx].subjectRef?.inputSequence ?? 0)) {
        freeLookRecord(framingIdx);
      }

      const photo = state && state.render && state.render.photoMode;
      if (photo && photo.active) {
        return syncFollow(
          finiteOr(photo.focusX, followX),
          finiteOr(photo.focusZ, followZ),
          finiteOr(photo.zoom, followZoom),
        );
      }

      // A Swarm Rope is framed by the chase camera's own Line fit (camera.js sets this), so the
      // director sees no tether there and never opens a pair shot past the Swarm Rope distance.
      const tether = view.ropeInFraming ? null : state && state.player && state.player.tether;
      const focus = state && state.player && state.player.flybyFocus;
      let requestedMode = CameraDirectorMode.FOLLOW;
      let targetId = null;
      let target = null;
      let pairSafeNdc = CAMERA_DIRECTOR_FOCUS_SAFE_NDC;
      let trainingFocusPair = false;
      let gateApproach = null;
      let twoBodyPair = null;
      let slingPair = false;

      // A HOSTILE Flyby Focus lease no longer takes the camera.
      //
      // It used to: any active lease switched the director into FOCUS_PAIR for its authored three
      // seconds. That meant an involuntary lateral pan to the pair midpoint — up to ~140 wu at the
      // 280 wu acquisition envelope, covered in the 0.35 s ease, so ~400 wu/s of camera motion the
      // player did not ask for — followed by a continuously sliding midpoint and a zoom that
      // shrinks as the pass converges and grows as it separates, then the whole thing unwinds on
      // release. Twice per flyby, on top of 50% slow time, on a 60-degree top-down camera whose
      // entire value is that the geometry holds still enough to read.
      //
      // Nothing is lost by dropping it, because the ordinary chase camera already does the same job
      // better: the one framing (stepCameraFraming) biases focus toward an active
      // attacker — at the pair midpoint when that attacker is targeting the
      // player — and the group-fit floor computed from the live fov/aspect/tilt keeps
      // both ships stay inside the frame. It does that continuously and damped, instead of by
      // switching modes. Combat massline still owns TETHER_PAIR below: that is a state the player
      // chose and holds, not a three-second lurch he did not ask for.
      //
      // The one surviving pair-camera Focus is the authored onboarding trainer, gated on two
      // explicit data flags. It is a slow, once-per-game, deliberately composed shot against a
      // friendly drone — and the framing above cannot substitute for it, because that
      // path only composes hostiles.
      let focusHoldsAuthority = false;
      if (focus && focus.active) {
        const focusTarget = entityFor(state, focus.targetId);
        const trainingFocus = isExplicitTrainingFocusTarget(player, focusTarget);
        // A hostile lease no longer takes the camera, but it still OUTRANKS the scenic gate
        // cinematic below. Bullet time plus a contact closing on the player must never be replaced
        // by a gate approach shot; suppressing GATE_APPROACH leaves FOLLOW, whose chase composition
        // is threat-aware. Fails closed on a stale or corrupt lease, exactly as the pair branch does.
        focusHoldsAuthority = trainingFocus
          || (!!focusTarget && isCombatPairTetherTarget(state, player, focusTarget));
        // Fails closed on a stale or corrupt lease: an unflagged ally, civilian, mining clutter or
        // clean lawful traffic never gets one pair-camera takeover frame while the sim catches up.
        if (trainingFocus) {
          targetId = focus.targetId;
          target = focusTarget;
          requestedMode = CameraDirectorMode.FOCUS_PAIR;
          trainingFocusPair = true;
          // The deterministic onboarding pass can separate farther than a combat Focus before its
          // three-second lesson ends; the public 10% margin contract keeps that authored training
          // shot inside the 58-180 band.
          pairSafeNdc = CAMERA_DIRECTOR_SAFE_NDC;
        }
      }
      if (requestedMode === CameraDirectorMode.FOLLOW && tether && tether.active) {
        targetId = tether.targetId;
        target = entityFor(state, targetId);
        if (target && isCombatPairTetherTarget(state, player, target)) {
          requestedMode = CameraDirectorMode.TETHER_PAIR;
          pairSafeNdc = CAMERA_DIRECTOR_FOCUS_SAFE_NDC;
          lastTetherTick = finiteOr(state && state.tick, -Infinity);
        } else {
          // Non-combat tether: drop pair intent; keep FOLLOW.
          targetId = null;
          target = null;
        }
      } else if (
        requestedMode === CameraDirectorMode.FOCUS_PAIR
        && tether && tether.active
        && tether.targetId === focus.targetId
        && isCombatPairTetherTarget(state, player, target)
      ) {
        // Same-target Focus→tether handoff: combat massline takes pair ownership without a jump.
        // Only reachable for a training-flagged target that is ALSO live-hostile — rare, but a
        // scripted lesson may stage one, and the handoff must not jump the camera when it does.
        requestedMode = CameraDirectorMode.TETHER_PAIR;
        pairSafeNdc = CAMERA_DIRECTOR_FOCUS_SAFE_NDC;
        lastTetherTick = finiteOr(state && state.tick, -Infinity);
      }

      // AL-HF-05: cutting a moving hostile loose is the start of the payoff, not the end
      // of its shot. Continue the exact held pair (no fresh takeover/governor entry) until
      // its first post-release impact, expiry, death, or a new player-chosen attachment.
      const impacts = state && state.player && state.player.masslineImpacts;
      if (requestedMode === CameraDirectorMode.FOLLOW
          && !(tether && tether.active) && state && state.mode === 'flight'
          && output.mode === CameraDirectorMode.TETHER_PAIR
          && impacts && impacts.tracking && impacts.slung
          && impacts.massId === output.targetId) {
        const latest = impacts.latest;
        const hit = latest && latest.slung && latest.targetId === output.targetId
          && finiteOr(latest.tick, -Infinity) > lastTetherTick;
        const slung = entityFor(state, output.targetId);
        if (!hit && slung && isCombatPairTetherTarget(state, player, slung)) {
          requestedMode = CameraDirectorMode.TETHER_PAIR;
          targetId = slung.id;
          target = slung;
          pairSafeNdc = CAMERA_DIRECTOR_FOCUS_SAFE_NDC;
          slingPair = true;
        }
      }

      // PQ-159.01: a live twin bridle owns TWO_BODY (the line as the frame diagonal). A plain
      // taut massline does not — its spring flips slack/loaded constantly under tow, which used
      // to flap this takeover on every flip (owner verdict 2026-09-16; see
      // resolveTwoBodyLinePair). Lower than combat TETHER_PAIR / training FOCUS_PAIR so
      // CAMERA-FOCUS-SEPARATION holds; higher than GATE_APPROACH so a bridle is not replaced by
      // a scenic gate shot.
      if (requestedMode === CameraDirectorMode.FOLLOW) {
        const pair = resolveTwoBodyLinePair(state, player);
        if (pair && pair.a && pair.b) {
          twoBodyPair = pair;
          requestedMode = CameraDirectorMode.TWO_BODY;
          targetId = pair.b.id != null ? pair.b.id : pair.a.id;
          target = pair.b;
          pairSafeNdc = TWO_BODY_SAFE_NDC;
        }
      }

      // Gate approach is lower authority than Flyby Focus, combat tether, and taut-line TWO_BODY.
      // The flight computer or an active gate charge must name a specific mouth. Free flight
      // remains pure FOLLOW.
      if (requestedMode === CameraDirectorMode.FOLLOW && !focusHoldsAuthority) {
        const activeGateId = output.mode === CameraDirectorMode.GATE_APPROACH ? output.targetId : null;
        gateApproach = resolveGateApproachTarget(state, player, activeGateId);
        if (gateApproach) {
          requestedMode = CameraDirectorMode.GATE_APPROACH;
          targetId = gateApproach.targetId;
          target = gateApproach.gate;
        }
      }

      const work = resolveIndustrialWorkpoint(state, player, industrialPoint)
        || resolveTrainingRockWorkpoint(state, industrialPoint);
      const raidWork = work?.component === RAID_MARKER_ID;
      const workChanged = work?.entity !== industrialCandidate
        || (work?.component || '') !== industrialComponent
        || (work?.entity?.occupantGeneration ?? null) !== industrialGeneration;
      if (workChanged) {
        industrialCandidate = work?.entity || null;
        industrialComponent = work?.component || '';
        industrialGeneration = work?.entity?.occupantGeneration ?? null;
        industrialHeldS = 0; industrialZoomOverride = null;
      }
      const revision = finiteOr(view.manualZoomRevision, 0);
      if (industrialZoomRevision != null && revision !== industrialZoomRevision && industrialCandidate) {
        industrialZoomOverride = industrialCandidate;
      }
      industrialZoomRevision = revision;
      const industrialActive = output.mode === CameraDirectorMode.INDUSTRIAL
        && output.targetId === work?.entity?.id && !workChanged;
      const workDistance = work && player?.pos ? Math.hypot(work.x - player.pos.x, work.z - player.pos.z) : Infinity;
      const workSpeed = Math.hypot(finiteOr(player?.vel?.x, 0), finiteOr(player?.vel?.z, 0));
      const workEligible = work && state?.mode === 'flight' && !view.industrialBlocked
        && !focusHoldsAuthority && requestedMode === CameraDirectorMode.FOLLOW
        && (output.mode === CameraDirectorMode.FOLLOW || output.mode === CameraDirectorMode.INDUSTRIAL)
        && industrialZoomOverride !== work.entity
        && workDistance <= (industrialActive ? INDUSTRIAL_EXIT_RANGE : INDUSTRIAL_ENTER_RANGE)
        && (raidWork || workSpeed <= (industrialActive ? INDUSTRIAL_EXIT_SPEED : INDUSTRIAL_ENTER_SPEED));
      industrialHeldS = workEligible ? industrialHeldS + frameDt : 0;
      if (workEligible && (industrialActive || industrialHeldS >= INDUSTRIAL_SELECTION_HOLD_S)) {
        requestedMode = CameraDirectorMode.INDUSTRIAL;
        targetId = work.entity.id;
        target = work.entity;
      }

      // Flap governor (owner feel verdict 2026-09-16 — see the constants above). A fresh entry
      // into the takeover family — the previously applied frame was outside it — is counted;
      // entries older than the window are pruned. One or two entries are ordinary play (an
      // immediate same-target re-latch is a continuity contract, not a flap). Reaching the trip
      // count inside the window means the trigger itself is oscillating: that entry is denied
      // and every further request degrades to FOLLOW for the lock window, so the chase camera's
      // damped composition owns the view. Staying INSIDE the family (held stable mode, or
      // authority handoffs like FOCUS_PAIR→TETHER_PAIR on the same target) never counts.
      const freshPairEntry = isPairFamilyMode(requestedMode)
        && !isPairFamilyMode(output.mode);
      // While a lock is active, denied requests must NOT count as entries — otherwise a
      // continuously-live trigger re-trips every few frames and the lock never expires. The
      // lock runs its full window, then admits exactly one entry; if THAT still flaps, the
      // count rebuilds and trips again.
      if (freshPairEntry && clockS >= governorLockUntilS) {
        while (pairFamilyEntryClocks.length
          && clockS - pairFamilyEntryClocks[0] > CAMERA_DIRECTOR_FLAP_WINDOW_S) {
          pairFamilyEntryClocks.shift();
        }
        if (pairFamilyEntryClocks.length + 1 >= CAMERA_DIRECTOR_FLAP_TRIP_ENTRIES) {
          pairFamilyEntryClocks.length = 0;
          governorLockUntilS = clockS + CAMERA_DIRECTOR_GOVERNOR_LOCK_S;
        } else {
          pairFamilyEntryClocks.push(clockS);
        }
      }
      output.governorLockS = Math.max(0, governorLockUntilS - clockS);
      if (isPairFamilyMode(requestedMode) && output.governorLockS > 0) {
        requestedMode = CameraDirectorMode.FOLLOW;
        targetId = null;
        target = null;
        gateApproach = null;
        twoBodyPair = null;
        trainingFocusPair = false;
        focusHoldsAuthority = false;
      }

      const playerValid = !!(player && player.pos && Number.isFinite(player.pos.x) && Number.isFinite(player.pos.z));

      // Request queue (fh2-feel-frame-10): ticked every frame on the presentation
      // clock, but rendered only when no pair/gate/industrial mode owns the frame and
      // no lock/Line suppresses it — an empty queue leaves every mode above untouched.
      const lookWallDt = finiteOr(view.wallDt, frameDt);
      const lookRenderable = advanceLookQueue(
        frameDt, lookWallDt, state, requestedMode !== CameraDirectorMode.FOLLOW,
      );
      if (lookRenderable && requestedMode === CameraDirectorMode.FOLLOW && lookActiveIdx >= 0) {
        const rec = lookSlots[lookActiveIdx];
        const fov = clampNumber(finiteOr(view.fov, DEFAULT_FOV), 10, 140);
        const aspect = Math.max(0.25, finiteOr(view.aspect, DEFAULT_ASPECT));
        const tilt = clampNumber(finiteOr(view.tiltDeg, DEFAULT_TILT_DEG), 1, 89) * Math.PI / 180;
        const tanHalfFov = Math.tan(fov * Math.PI / 360);
        const sinTilt = Math.sin(tilt);
        const cosTilt = Math.cos(tilt);
        let desiredX = followX;
        let desiredZ = followZ;
        let desiredZoom = followZoom;
        let required = followZoom;
        let lookTargetId = null;
        if (rec.kind === 'death') {
          // Hold the last composition exactly: no pull toward the dead ship, no fit change.
          desiredX = rec.entryX; desiredZ = rec.entryZ; desiredZoom = rec.entryZoom;
          required = rec.entryZoom;
        } else if (rec.kind === 'rest') {
          desiredX = Number.isFinite(view.playerLocalX) ? view.playerLocalX : followX;
          desiredZ = Number.isFinite(view.playerLocalZ) ? view.playerLocalZ : followZ;
          desiredZoom = followZoom;
          required = followZoom;
        } else if (rec.kind === 'framing' && rec.subjectRef?.pos) {
          const { pos, screenX, focusZOffset, distance } = rec.subjectRef;
          globalToFrame(pos, frameOrigin, lookB);
          // The chase camera looks down +Z, so screen-right is world -X.
          desiredZoom = clampNumber(distance * Math.tan(DEFAULT_FOV * Math.PI / 360) / tanHalfFov,
            CAMERA_DIRECTOR_MIN_ZOOM, CAMERA_DIRECTOR_GATE_MAX_ZOOM);
          const depth = desiredZoom - focusZOffset * cosTilt;
          desiredX = lookB.x + (2 * screenX - 1) * depth * tanHalfFov * aspect;
          desiredZ = lookB.z + focusZOffset;
          required = desiredZoom;
        } else {
          const subject = resolveLookSubject(state, rec);
          if (subject && playerValid && subject.pos
            && Number.isFinite(subject.pos.x) && Number.isFinite(subject.pos.z)) {
            globalToFrame(player.pos, frameOrigin, lookA);
            globalToFrame(subject.pos, frameOrigin, lookB);
            const pr = entityRadius(player);
            const sr = entityRadius(subject);
            desiredX = (
              Math.min(lookA.x - pr, lookB.x - sr) + Math.max(lookA.x + pr, lookB.x + sr)
            ) * 0.5;
            desiredZ = (
              Math.min(lookA.z - pr, lookB.z - sr) + Math.max(lookA.z + pr, lookB.z + sr)
            ) * 0.5;
            required = requiredPairZoom(
              player, subject, desiredX, desiredZ, tanHalfFov, aspect, sinTilt, cosTilt,
              frameOrigin, CAMERA_DIRECTOR_SAFE_NDC, null,
            );
            desiredZoom = clampNumber(required, CAMERA_DIRECTOR_MIN_ZOOM, CAMERA_DIRECTOR_ENGINE_MAX_ZOOM);
            lookTargetId = rec.subjectId != null ? rec.subjectId
              : (subject.id != null ? subject.id : null);
          } else {
            // No resolvable subject (e.g. a null-subject break beat): widen by the
            // kind's authored factor over the follow frame, then return.
            desiredZoom = clampNumber(followZoom * (1 + rec.zoomFactor), CAMERA_DIRECTOR_MIN_ZOOM, CAMERA_DIRECTOR_ENGINE_MAX_ZOOM);
            required = desiredZoom;
            lookTargetId = rec.subjectId;
          }
        }
        let poseX;
        let poseZ;
        let poseZoom;
        if (rec.kind === 'death') {
          poseX = rec.entryX; poseZ = rec.entryZ; poseZoom = rec.entryZoom;
          rec.blend = 1;
        } else if (rec.phase === 'return') {
          const k = 1 - smoothstep01(rec.elapsedS / Math.max(rec.returnS, 1e-3));
          poseX = followX + (rec.retX - followX) * k;
          poseZ = followZ + (rec.retZ - followZ) * k;
          poseZoom = followZoom + (rec.retZoom - followZoom) * k;
          rec.blend = k;
        } else {
          const easeInS = rec.kind === 'rest' ? Math.max(rec.returnS, 1e-3) : CAMERA_DIRECTOR_EASE_S;
          const k = rec.kind === 'framing' ? 1 : smoothstep01(rec.elapsedS / easeInS);
          poseX = rec.entryX + (desiredX - rec.entryX) * k;
          poseZ = rec.entryZ + (desiredZ - rec.entryZ) * k;
          poseZoom = rec.entryZoom + (desiredZoom - rec.entryZoom) * k;
          rec.blend = k;
        }
        rec.lastX = poseX; rec.lastZ = poseZ; rec.lastZoom = poseZoom;
        output.mode = CameraDirectorMode.LOOK;
        output.focusX = poseX;
        output.focusZ = poseZ;
        output.zoom = clampNumber(poseZoom, CAMERA_DIRECTOR_MIN_ZOOM, CAMERA_DIRECTOR_GATE_MAX_ZOOM);
        output.targetId = lookTargetId;
        output.requiredZoom = required;
        output.overflow = required > CAMERA_DIRECTOR_MAX_ZOOM + 1e-9;
        output.preferredBandExceeded = output.zoom > CAMERA_DIRECTOR_MAX_ZOOM + 1e-9;
        output.nearPlane = 1;
        output.gateBoundsRadius = 0;
        output.gateApertureRadius = 0;
        output.predictiveHorizonS = 0;
        output.predictiveLeadX = 0;
        output.predictiveLeadZ = 0;
        return output;
      }

      if (requestedMode === CameraDirectorMode.INDUSTRIAL && playerValid && work) {
        const same = output.mode === CameraDirectorMode.INDUSTRIAL && output.targetId === targetId && !workChanged;
        if (!same) beginTransition();
        const fov = clampNumber(finiteOr(view.fov, DEFAULT_FOV), 10, 140);
        const aspect = Math.max(0.25, finiteOr(view.aspect, DEFAULT_ASPECT));
        const tilt = clampNumber(finiteOr(view.tiltDeg, DEFAULT_TILT_DEG), 1, 89) * Math.PI / 180;
        const tanHalf = Math.tan(fov * Math.PI / 360), sinTilt = Math.sin(tilt), cosTilt = Math.cos(tilt);
        const px = Number.isFinite(view.playerLocalX) ? view.playerLocalX : player.pos.x - frameOrigin.x;
        const pz = Number.isFinite(view.playerLocalZ) ? view.playerLocalZ : player.pos.z - frameOrigin.z;
        const wx = work.x - frameOrigin.x, wz = work.z - frameOrigin.z;
        const safeNdc = raidWork ? CAMERA_DIRECTOR_SAFE_NDC : INDUSTRIAL_SAFE_NDC;
        // Site lamps and Orchard socket guides sit above their planar sensor positions. A
        // conservative 24-WU sphere keeps that visible work cue inside the same fit.
        const pr = entityRadius(player);
        const wr = (raidWork || work.component === SEAM_MARKER_ID) ? Math.max(24, entityRadius(work.entity)) : 24;
        let minX = Math.min(px - pr, wx - wr), maxX = Math.max(px + pr, wx + wr);
        let minZ = Math.min(pz - pr, wz - wr), maxZ = Math.max(pz + pr, wz + wr);
        let desiredX = (minX + maxX) * .5, desiredZ = (minZ + maxZ) * .5;
        let required = Math.max(
          requiredZoomForLocal(px, pz, pr, desiredX, desiredZ, tanHalf, aspect, sinTilt, cosTilt, safeNdc),
          requiredZoomForLocal(wx, wz, wr, desiredX, desiredZ, tanHalf, aspect, sinTilt, cosTilt, safeNdc),
        );
        // A held Raider completes the lesson's three-body composition. Ordinary work shots
        // still include only a nearby payload edge and respect the existing zoom ceiling.
        const tether = state?.player?.tether;
        const held = raidWork ? work.held : (tether?.active ? entityFor(state, tether.targetId) : null);
        const workPayload = held && (held.type === 'payload' || held.data?.tetherPayload === true)
          && Math.hypot(held.pos.x - work.x, held.pos.z - work.z) <= 220;
        if (held && (raidWork || workPayload)) {
          const dx = player.pos.x - held.pos.x, dz = player.pos.z - held.pos.z, d = Math.hypot(dx, dz);
          const edge = raidWork ? 0 : Math.min(Math.max(0, entityRadius(held) - 8), d);
          const hr = raidWork ? entityRadius(held) : 8;
          const hx = held.pos.x - frameOrigin.x + (d > 0 ? dx / d * edge : 0);
          const hz = held.pos.z - frameOrigin.z + (d > 0 ? dz / d * edge : 0);
          const x0 = Math.min(minX, hx - hr), x1 = Math.max(maxX, hx + hr);
          const z0 = Math.min(minZ, hz - hr), z1 = Math.max(maxZ, hz + hr);
          const fx = (x0 + x1) * .5, fz = (z0 + z1) * .5;
          const fit = Math.max(
            requiredZoomForLocal(px, pz, pr, fx, fz, tanHalf, aspect, sinTilt, cosTilt, safeNdc),
            requiredZoomForLocal(wx, wz, wr, fx, fz, tanHalf, aspect, sinTilt, cosTilt, safeNdc),
            requiredZoomForLocal(hx, hz, hr, fx, fz, tanHalf, aspect, sinTilt, cosTilt, safeNdc),
          );
          if (fit <= CAMERA_DIRECTOR_ENGINE_MAX_ZOOM) {
            minX = x0; maxX = x1; minZ = z0; maxZ = z1;
            desiredX = fx; desiredZ = fz; required = fit;
          }
        }
        // A real nearby cutter can add the working relationship, without pulling the camera
        // to a shelved, unavailable, displaced, or merely planned machine. Resolve at most once
        // per second; lifetime and admission are still checked against the live map each frame.
        if (work.entity.data?.worldSiteId === CERES_WORKFLEET.siteId) {
          if (clockS >= industrialCutterScanAt) {
            industrialCutter = indexedWorldRecordEntity(state, CERES_WORKFLEET.identities.cutterHead);
            industrialCutterScanAt = clockS + 1;
          }
          const cutter = industrialCutter;
          if (cutter && state.entities?.get(cutter.id) === cutter && cutter.alive !== false
              && cutter.type === 'wreck' && cutter.data?.ceresWorkfleetRole === 'cutterHead'
              && cutter.data?.placeId === CERES_WORKFLEET.assets.cutterHead.id && cutter.pos
              && presentationAllowsPlayerFacingAction(cutter, state)
              && Math.hypot(cutter.pos.x - work.x, cutter.pos.z - work.z) <= 180) {
            const hx = cutter.pos.x - frameOrigin.x, hz = cutter.pos.z - frameOrigin.z, hr = Math.min(12, entityRadius(cutter));
            const x0 = Math.min(minX, hx - hr), x1 = Math.max(maxX, hx + hr);
            const z0 = Math.min(minZ, hz - hr), z1 = Math.max(maxZ, hz + hr);
            const fx = (x0 + x1) * .5, fz = (z0 + z1) * .5;
            const fit = Math.max(
              requiredZoomForLocal(px, pz, pr, fx, fz, tanHalf, aspect, sinTilt, cosTilt, INDUSTRIAL_SAFE_NDC),
              requiredZoomForLocal(wx, wz, wr, fx, fz, tanHalf, aspect, sinTilt, cosTilt, INDUSTRIAL_SAFE_NDC),
              requiredZoomForLocal(hx, hz, hr, fx, fz, tanHalf, aspect, sinTilt, cosTilt, INDUSTRIAL_SAFE_NDC),
            );
            // If a real held edge already participated, the expanded bounds include it; the
            // conservative bounds corners keep it fitted without tracking a second fake body.
            const boundsFit = Math.max(
              requiredZoomForLocal(minX, minZ, 0, fx, fz, tanHalf, aspect, sinTilt, cosTilt, INDUSTRIAL_SAFE_NDC),
              requiredZoomForLocal(maxX, maxZ, 0, fx, fz, tanHalf, aspect, sinTilt, cosTilt, INDUSTRIAL_SAFE_NDC),
            );
            if (Math.max(fit, boundsFit) <= CAMERA_DIRECTOR_ENGINE_MAX_ZOOM) {
              desiredX = fx; desiredZ = fz; required = Math.max(fit, boundsFit);
            }
          }
        }
        const impossible = required > CAMERA_DIRECTOR_ENGINE_MAX_ZOOM;
        const desiredZoom = clampNumber(Math.max(followZoom, required), CAMERA_DIRECTOR_MIN_ZOOM, CAMERA_DIRECTOR_ENGINE_MAX_ZOOM);
        transitionElapsed = Math.min(INDUSTRIAL_EASE_S, transitionElapsed + frameDt);
        const ease = smoothstep01(transitionElapsed / INDUSTRIAL_EASE_S);
        const alpha = 1 - Math.exp(-frameDt / INDUSTRIAL_EASE_S);
        let fx = transitionElapsed < INDUSTRIAL_EASE_S ? transitionStartX + (desiredX - transitionStartX) * ease : output.focusX + (desiredX - output.focusX) * alpha;
        let fz = transitionElapsed < INDUSTRIAL_EASE_S ? transitionStartZ + (desiredZ - transitionStartZ) * ease : output.focusZ + (desiredZ - output.focusZ) * alpha;
        const zoom = transitionElapsed < INDUSTRIAL_EASE_S ? transitionStartZoom + (desiredZoom - transitionStartZoom) * ease : output.zoom + (desiredZoom - output.zoom) * alpha;
        // During the ease and on narrow screens, the piloted ship always wins over an unfitted
        // remote point. The normal target cue remains honest when the work point cannot fit.
        const safeTan = safeNdc * tanHalf, depth = Math.max(0, zoom - pr);
        const maxDz = Math.max(0, (safeTan * depth - pr) / (sinTilt + safeTan * cosTilt));
        fz = clampNumber(fz, pz - maxDz, pz + maxDz);
        const remain = Math.max(0, depth - cosTilt * Math.abs(fz - pz));
        const maxDx = Math.max(0, safeTan * aspect * remain - pr);
        fx = clampNumber(fx, px - maxDx, px + maxDx);
        output.mode = CameraDirectorMode.INDUSTRIAL; output.targetId = targetId;
        output.focusX = fx; output.focusZ = fz;
        // A wider pre-existing view eases down; acquiring a work target never cuts it to 330.
        output.zoom = clampNumber(zoom, CAMERA_DIRECTOR_MIN_ZOOM, Math.max(CAMERA_DIRECTOR_ENGINE_MAX_ZOOM, transitionStartZoom));
        output.requiredZoom = Math.min(CAMERA_DIRECTOR_ENGINE_MAX_ZOOM, Math.max(followZoom, required));
        output.overflow = impossible; output.preferredBandExceeded = output.zoom > CAMERA_DIRECTOR_MAX_ZOOM;
        output.nearPlane = 1; output.gateBoundsRadius = 0; output.gateApertureRadius = 0;
        output.predictiveHorizonS = 0; output.predictiveLeadX = 0; output.predictiveLeadZ = 0;
        return output;
      }
      if (requestedMode === CameraDirectorMode.GATE_APPROACH && playerValid && gateApproach) {
        const wasSameGate = output.mode === CameraDirectorMode.GATE_APPROACH && output.targetId === targetId;
        if (!wasSameGate) beginTransition();

        const fov = clampNumber(finiteOr(view.fov, DEFAULT_FOV), 10, 140);
        const aspect = Math.max(0.25, finiteOr(view.aspect, DEFAULT_ASPECT));
        const tilt = clampNumber(finiteOr(view.tiltDeg, DEFAULT_TILT_DEG), 1, 89) * Math.PI / 180;
        const tanHalfFov = Math.tan(fov * Math.PI / 360);
        const sinTilt = Math.sin(tilt);
        const cosTilt = Math.cos(tilt);
        globalToFrame(player.pos, frameOrigin, _entityLocalA);
        globalToFrame(target.pos, frameOrigin, _entityLocalB);
        const pLx = _entityLocalA.x;
        const pLz = _entityLocalA.z;
        const tLx = _entityLocalB.x;
        const tLz = _entityLocalB.z;
        // Keep the player slightly dominant while still showing the aperture and approach vector.
        // At close range this naturally settles back toward the player rather than midpoint-locking.
        const focusWeight = 0.45;
        const desiredX = pLx + (tLx - pLx) * focusWeight;
        const desiredZ = pLz + (tLz - pLz) * focusWeight;
        const apertureMarkerRadius = Math.ceil(clampNumber(gateApproach.metrics.apertureRadius * 0.88, 16, 64));
        const pointRequired = Math.max(
          requiredZoomForLocal(
            pLx, pLz, entityRadius(player), desiredX, desiredZ,
            tanHalfFov, aspect, sinTilt, cosTilt, CAMERA_DIRECTOR_GATE_SAFE_NDC,
          ),
          requiredZoomForLocal(
            tLx, tLz, apertureMarkerRadius, desiredX, desiredZ,
            tanHalfFov, aspect, sinTilt, cosTilt, CAMERA_DIRECTOR_GATE_SAFE_NDC,
          ),
        );
        const threatRequired = requiredThreatContextZoom(
          state, player, target, desiredX, desiredZ,
          tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin,
        );
        const desiredRequired = Math.max(pointRequired, threatRequired, gateApproach.visualFloor);
        const desiredZoom = clampNumber(desiredRequired, CAMERA_DIRECTOR_MIN_ZOOM, gateApproach.zoomMax);
        const desiredNear = Math.min(gateApproach.nearPlane, desiredZoom * 0.34);
        const impossible = desiredRequired > gateApproach.zoomMax + 1e-9;

        let candidateX;
        let candidateZ;
        let candidateZoom;
        let candidateNear;
        if (transitionElapsed < CAMERA_DIRECTOR_EASE_S) {
          transitionElapsed = Math.min(CAMERA_DIRECTOR_EASE_S, transitionElapsed + frameDt);
          const ease = smoothstep01(transitionElapsed / CAMERA_DIRECTOR_EASE_S);
          candidateX = transitionStartX + (desiredX - transitionStartX) * ease;
          candidateZ = transitionStartZ + (desiredZ - transitionStartZ) * ease;
          candidateZoom = transitionStartZoom + (desiredZoom - transitionStartZoom) * ease;
          candidateNear = transitionStartNear + (desiredNear - transitionStartNear) * ease;
        } else {
          const followAlpha = 1 - Math.exp(-frameDt / CAMERA_DIRECTOR_EASE_S);
          candidateX = output.focusX + (desiredX - output.focusX) * followAlpha;
          candidateZ = output.focusZ + (desiredZ - output.focusZ) * followAlpha;
          candidateZoom = output.zoom + (desiredZoom - output.zoom) * followAlpha;
          candidateNear = output.nearPlane + (desiredNear - output.nearPlane) * followAlpha;
        }

        output.mode = CameraDirectorMode.GATE_APPROACH;
        output.focusX = candidateX;
        output.focusZ = candidateZ;
        // Unlike combat framing, approach acquisition may reveal context over the authored 0.35 s
        // ease instead of snapping immediately to the final fit. The gate is acquired early enough
        // that this transition completes before the shell reaches the camera.
        output.zoom = clampNumber(candidateZoom, CAMERA_DIRECTOR_MIN_ZOOM, gateApproach.zoomMax);
        output.targetId = targetId;
        output.overflow = impossible;
        output.preferredBandExceeded = output.zoom > CAMERA_DIRECTOR_MAX_ZOOM + 1e-9;
        output.requiredZoom = desiredRequired;
        output.nearPlane = clampNumber(candidateNear, 1, 160);
        output.gateBoundsRadius = gateApproach.metrics.boundsRadius;
        output.gateApertureRadius = gateApproach.metrics.apertureRadius;
        output.predictiveHorizonS = 0;
        output.predictiveLeadX = 0;
        output.predictiveLeadZ = 0;
        return output;
      }

      if (requestedMode !== CameraDirectorMode.FOLLOW && playerValid) {
        const wasSamePair = (output.mode === CameraDirectorMode.FOCUS_PAIR
          || output.mode === CameraDirectorMode.TETHER_PAIR
          || output.mode === CameraDirectorMode.TWO_BODY)
          && output.targetId === targetId;
        if (!wasSamePair) beginTransition();

        const fov = clampNumber(finiteOr(view.fov, DEFAULT_FOV), 10, 140);
        const aspect = Math.max(0.25, finiteOr(view.aspect, DEFAULT_ASPECT));
        const tilt = clampNumber(finiteOr(view.tiltDeg, DEFAULT_TILT_DEG), 1, 89) * Math.PI / 180;
        const tanHalfFov = Math.tan(fov * Math.PI / 360);
        const sinTilt = Math.sin(tilt);
        const cosTilt = Math.cos(tilt);
        let pairA = (requestedMode === CameraDirectorMode.TWO_BODY && twoBodyPair) ? twoBodyPair.a : player;
        if (requestedMode === CameraDirectorMode.TETHER_PAIR
            && Number.isFinite(view.playerLocalX) && Number.isFinite(view.playerLocalZ)) {
          presentedPlayer.pos.x = view.playerLocalX + frameOrigin.x;
          presentedPlayer.pos.z = view.playerLocalZ + frameOrigin.z;
          presentedPlayer.radius = player.radius;
          presentedPlayer.vel = player.vel;
          pairA = presentedPlayer;
        }
        const pairB = (requestedMode === CameraDirectorMode.TWO_BODY && twoBodyPair) ? twoBodyPair.b : target;
        const pairOnlyZoom = trainingFocusPair;
        const playerRadius = entityRadius(pairA);
        const targetRadius = entityRadius(pairB);
        globalToFrame(pairA.pos, frameOrigin, _entityLocalA);
        globalToFrame(pairB.pos, frameOrigin, _entityLocalB);
        const pLx = _entityLocalA.x;
        const pLz = _entityLocalA.z;
        const tLx = _entityLocalB.x;
        const tLz = _entityLocalB.z;
        if (requestedMode === CameraDirectorMode.TWO_BODY) {
          pairPrediction.horizonS = 0;
          pairPrediction.playerX = pLx;
          pairPrediction.playerZ = pLz;
          pairPrediction.targetX = tLx;
          pairPrediction.targetZ = tLz;
          pairPrediction.playerOffset.x = 0;
          pairPrediction.playerOffset.z = 0;
          pairPrediction.targetOffset.x = 0;
          pairPrediction.targetOffset.z = 0;
        } else {
          resolvePairPrediction(view.worldRate, pairA, pairB, pLx, pLz, tLx, tLz, pairPrediction);
        }
        // Primary composition owns the current exact pair plus a bounded immediate motion corridor.
        // Nearby hostiles can widen zoom, but never pull focus away from this authored pair.
        // TWO_BODY uses the taut-line helper so the segment itself is the frame diagonal.
        const currentMidX = (
          Math.min(pLx - playerRadius, tLx - targetRadius)
          + Math.max(pLx + playerRadius, tLx + targetRadius)
        ) * 0.5;
        const currentMidZ = (
          Math.min(pLz - playerRadius, tLz - targetRadius)
          + Math.max(pLz + playerRadius, tLz + targetRadius)
        ) * 0.5;
        let desiredX;
        let desiredZ;
        let twoBodyRequired = 0;
        if (requestedMode === CameraDirectorMode.TWO_BODY) {
          twoBodyA.x = pLx; twoBodyA.z = pLz; twoBodyA.radius = playerRadius;
          twoBodyB.x = tLx; twoBodyB.z = tLz; twoBodyB.radius = targetRadius;
          twoBodyView.fov = fov;
          twoBodyView.aspect = aspect;
          twoBodyView.tiltDeg = finiteOr(view.tiltDeg, DEFAULT_TILT_DEG);
          twoBodyView.safeNdc = pairSafeNdc;
          const pose = frameTwoBodyLine(twoBodyA, twoBodyB, twoBodyView, twoBodyPose);
          desiredX = pose.focusX;
          desiredZ = pose.focusZ;
          twoBodyRequired = pose.requiredZoom;
        } else {
          desiredX = (
            Math.min(
              pLx - playerRadius,
              tLx - targetRadius,
              pairPrediction.playerX - playerRadius,
              pairPrediction.targetX - targetRadius,
            )
            + Math.max(
              pLx + playerRadius,
              tLx + targetRadius,
              pairPrediction.playerX + playerRadius,
              pairPrediction.targetX + targetRadius,
            )
          ) * 0.5;
          desiredZ = (
            Math.min(
              pLz - playerRadius,
              tLz - targetRadius,
              pairPrediction.playerZ - playerRadius,
              pairPrediction.targetZ - targetRadius,
            )
            + Math.max(
              pLz + playerRadius,
              tLz + targetRadius,
              pairPrediction.playerZ + playerRadius,
              pairPrediction.targetZ + targetRadius,
            )
          ) * 0.5;
        }
        const twoBodyThreatRequired = requestedMode === CameraDirectorMode.TWO_BODY
          ? requiredThreatContextZoom(state, player, pairB, desiredX, desiredZ,
            tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin, 0.95, true)
          : CAMERA_DIRECTOR_MIN_ZOOM;
        const desiredRequired = requestedMode === CameraDirectorMode.TWO_BODY
          ? Math.max(twoBodyRequired, twoBodyThreatRequired)
          : pairOnlyZoom
            ? requiredPairZoom(
              pairA, pairB, desiredX, desiredZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin, pairSafeNdc,
              pairPrediction,
            )
            : requiredCombatZoom(
              state, pairA, pairB, desiredX, desiredZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin, pairSafeNdc,
              pairPrediction, player,
            );
        let pairZoomMax = CAMERA_DIRECTOR_ENGINE_MAX_ZOOM;
        if (slingPair) {
          // Ballistic separation can exceed the rope envelope. Use the already-authored
          // combat framing budget, still bounded by the player's hull legibility ceiling.
          pairZoomMax = Math.max(pairZoomMax, Math.min(
            CAMERA_DIRECTOR_COMBAT_MAX_ZOOM,
            finiteOr(view.maxZoom, CAMERA_DIRECTOR_ENGINE_MAX_ZOOM),
          ));
        }
        if (requestedMode === CameraDirectorMode.TWO_BODY && twoBodyThreatRequired > CAMERA_DIRECTOR_MIN_ZOOM) {
          const playerLocalZ = player.pos.z - frameOrigin.z;
          const playerRadiusForContext = Math.max(0, finiteOr(player.radius, 0));
          const maxPlayerDepth = playerRadiusForContext * 0.99 / (tanHalfFov * aspect * 0.04);
          const depthOffset = cosTilt * Math.max(0, playerLocalZ - desiredZ, playerLocalZ - output.focusZ);
          pairZoomMax = Math.max(CAMERA_DIRECTOR_ENGINE_MAX_ZOOM, Math.min(
            CAMERA_DIRECTOR_COMBAT_MAX_ZOOM,
            finiteOr(view.maxZoom, CAMERA_DIRECTOR_ENGINE_MAX_ZOOM),
            maxPlayerDepth - depthOffset,
          ));
        }
        // Overflow describes the best authored pair pose, not the transient pose during its ease.
        // Publish it immediately so a 245-wu requirement can never masquerade as a successful
        // 180-wu fit while the visible camera is still moving.
        const impossible = desiredRequired > CAMERA_DIRECTOR_MAX_ZOOM + 1e-9;
        const engineOverflow = desiredRequired > pairZoomMax + 1e-9;

        let candidateX;
        let candidateZ;
        let candidateZoom;
        const easingEntry = transitionElapsed < CAMERA_DIRECTOR_EASE_S;
        if (easingEntry) {
          transitionElapsed = Math.min(CAMERA_DIRECTOR_EASE_S, transitionElapsed + frameDt);
          const ease = smoothstep01(transitionElapsed / CAMERA_DIRECTOR_EASE_S);
          candidateX = transitionStartX + (desiredX - transitionStartX) * ease;
          candidateZ = transitionStartZ + (desiredZ - transitionStartZ) * ease;
          const desiredZoom = clampNumber(desiredRequired, CAMERA_DIRECTOR_MIN_ZOOM, pairZoomMax);
          candidateZoom = transitionStartZoom + (desiredZoom - transitionStartZoom) * ease;
        } else {
          const followAlpha = 1 - Math.exp(-frameDt / CAMERA_DIRECTOR_EASE_S);
          candidateX = output.focusX + (desiredX - output.focusX) * followAlpha;
          candidateZ = output.focusZ + (desiredZ - output.focusZ) * followAlpha;
          candidateZoom = output.zoom + (clampNumber(desiredRequired, CAMERA_DIRECTOR_MIN_ZOOM, pairZoomMax) - output.zoom) * followAlpha;
        }

        let required = pairOnlyZoom
          ? requiredPairZoom(
            pairA, pairB, candidateX, candidateZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin, pairSafeNdc,
            pairPrediction,
          )
          : requiredCombatZoom(
            state, pairA, pairB, candidateX, candidateZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin, pairSafeNdc,
            pairPrediction, player, requestedMode === CameraDirectorMode.TWO_BODY,
          );
        // Do not move the focus ahead of the authored 0.35-second composition ease just to make an
        // intermediate frame look settled. Once acquired, the bounded search may keep a moving,
        // in-envelope pair fitted without changing its exact target authority.
        if (!easingEntry && !engineOverflow && required > pairZoomMax) {
          const startX = candidateX;
          const startZ = candidateZ;
          let lo = 0;
          let hi = 1;
          for (let i = 0; i < FIT_SEARCH_STEPS; i++) {
            const mid = (lo + hi) * 0.5;
            const probeX = startX + (desiredX - startX) * mid;
            const probeZ = startZ + (desiredZ - startZ) * mid;
            const probeRequired = pairOnlyZoom
              ? requiredPairZoom(
                pairA, pairB, probeX, probeZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin, pairSafeNdc,
                pairPrediction,
              )
              : requiredCombatZoom(
                state, pairA, pairB, probeX, probeZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin, pairSafeNdc,
                pairPrediction, player, requestedMode === CameraDirectorMode.TWO_BODY,
              );
            if (probeRequired <= pairZoomMax) hi = mid;
            else lo = mid;
          }
          candidateX = startX + (desiredX - startX) * hi;
          candidateZ = startZ + (desiredZ - startZ) * hi;
          required = pairOnlyZoom
            ? requiredPairZoom(
              pairA, pairB, candidateX, candidateZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin, pairSafeNdc,
              pairPrediction,
            )
            : requiredCombatZoom(
              state, pairA, pairB, candidateX, candidateZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin, pairSafeNdc,
              pairPrediction, player, requestedMode === CameraDirectorMode.TWO_BODY,
            );
        }

        output.mode = requestedMode;
        output.focusX = candidateX;
        output.focusZ = candidateZ;
        // During acquisition, preserve the real pose we started from (including a wider legal
        // FOLLOW shot) and ease to the pair envelope. After acquisition, keep an in-envelope moving
        // pair fitted immediately; impossible pairs remain clamped and explicitly reported.
        // TWO_BODY is a taut-line picture: ease the look-at so the takeover is not a cut, but never
        // stay tighter than the current-focus fit. Zooming out is not a cut; cropping the rock is.
        let appliedZoom = (easingEntry && requestedMode !== CameraDirectorMode.TWO_BODY && !slingPair)
          ? candidateZoom
          : Math.max(candidateZoom, required);
        if (requestedMode === CameraDirectorMode.TWO_BODY) {
          const pairRequiredNow = requiredPairZoom(
            pairA, pairB, candidateX, candidateZ, tanHalfFov, aspect, sinTilt, cosTilt, frameOrigin,
            pairSafeNdc, pairPrediction,
          );
          const desiredApplied = Math.max(candidateZoom, Math.min(required, pairZoomMax));
          appliedZoom = twoBodyThreatRequired > CAMERA_DIRECTOR_MIN_ZOOM
            ? Math.max(Math.min(pairRequiredNow, pairZoomMax),
              Math.min(desiredApplied, output.zoom + CONTEXT_ZOOM_OUT_STEP_MAX_WU))
            : desiredApplied;
        }
        const transitionZoomMax = easingEntry
          ? Math.max(pairZoomMax, transitionStartZoom)
          : requestedMode === CameraDirectorMode.TWO_BODY
            ? Math.max(pairZoomMax, output.zoom)
            : pairZoomMax;
        output.zoom = clampNumber(appliedZoom, CAMERA_DIRECTOR_MIN_ZOOM, transitionZoomMax);
        if (requestedMode === CameraDirectorMode.TETHER_PAIR) {
          // An overlong rope cannot fit both ends below the zoom ceiling. Acquisition
          // can also move focus faster than zoom opens. Constrain only that unfitted
          // focus using the same sphere/projection geometry as requiredZoomForLocal;
          // the ship the player controls must stay visible through either case.
          const safeTan = pairSafeNdc * tanHalfFov;
          const safeDepth = Math.max(0, output.zoom - playerRadius);
          const maxDz = Math.max(0, (safeTan * safeDepth - playerRadius)
            / (sinTilt + safeTan * cosTilt));
          output.focusZ = clampNumber(output.focusZ, pLz - maxDz, pLz + maxDz);
          const remainingDepth = Math.max(0,
            safeDepth - cosTilt * Math.abs(output.focusZ - pLz));
          const maxDx = Math.max(0, safeTan * aspect * remainingDepth - playerRadius);
          output.focusX = clampNumber(output.focusX, pLx - maxDx, pLx + maxDx);
        }
        output.targetId = targetId;
        output.overflow = impossible;
        output.preferredBandExceeded = output.zoom > CAMERA_DIRECTOR_MAX_ZOOM + 1e-9;
        output.requiredZoom = desiredRequired;
        output.nearPlane = transitionElapsed < CAMERA_DIRECTOR_EASE_S
          ? transitionStartNear + (1 - transitionStartNear) * smoothstep01(transitionElapsed / CAMERA_DIRECTOR_EASE_S)
          : 1;
        output.gateBoundsRadius = 0;
        output.gateApertureRadius = 0;
        output.predictiveHorizonS = pairPrediction.horizonS;
        output.predictiveLeadX = desiredX - currentMidX;
        output.predictiveLeadZ = desiredZ - currentMidZ;
        return output;
      }

      const leavingPair = output.mode === CameraDirectorMode.FOCUS_PAIR
        || output.mode === CameraDirectorMode.TETHER_PAIR
        || output.mode === CameraDirectorMode.TWO_BODY
        || output.mode === CameraDirectorMode.GATE_APPROACH
        || output.mode === CameraDirectorMode.INDUSTRIAL;
      if (leavingPair) beginTransition();
      if (leavingPair || output.mode === CameraDirectorMode.RECOVER) {
        transitionElapsed = Math.min(CAMERA_DIRECTOR_EASE_S, transitionElapsed + frameDt);
        const ease = smoothstep01(transitionElapsed / CAMERA_DIRECTOR_EASE_S);
        output.mode = transitionElapsed >= CAMERA_DIRECTOR_EASE_S
          ? CameraDirectorMode.FOLLOW
          : CameraDirectorMode.RECOVER;
        output.focusX = transitionStartX + (followX - transitionStartX) * ease;
        output.focusZ = transitionStartZ + (followZ - transitionStartZ) * ease;
        output.zoom = clampNumber(
          transitionStartZoom + (followZoom - transitionStartZoom) * ease,
          FOLLOW_MIN_ZOOM,
          CAMERA_DIRECTOR_GATE_MAX_ZOOM,
        );
        output.targetId = null;
        output.overflow = false;
        output.preferredBandExceeded = output.mode === CameraDirectorMode.RECOVER
          && output.zoom > CAMERA_DIRECTOR_MAX_ZOOM + 1e-9;
        output.requiredZoom = output.zoom;
        output.nearPlane = transitionStartNear + (1 - transitionStartNear) * ease;
        output.gateBoundsRadius = 0;
        output.gateApertureRadius = 0;
        output.predictiveHorizonS = 0;
        output.predictiveLeadX = 0;
        output.predictiveLeadZ = 0;
        return output;
      }

      output.mode = CameraDirectorMode.FOLLOW;
      output.focusX = followX;
      output.focusZ = followZ;
      output.zoom = clampNumber(followZoom, FOLLOW_MIN_ZOOM, CAMERA_DIRECTOR_ENGINE_MAX_ZOOM);
      output.targetId = null;
      output.overflow = false;
      output.preferredBandExceeded = false;
      output.requiredZoom = output.zoom;
      output.nearPlane = 1;
      output.gateBoundsRadius = 0;
      output.gateApertureRadius = 0;
      output.predictiveHorizonS = 0;
      output.predictiveLeadX = 0;
      output.predictiveLeadZ = 0;
      return output;
    },
  };
}

// Follow the camera’s own run. A worker can only communicate through the bus.
export function bindFlybyFocusHandoff(director, bus) {
  if (!bus || typeof bus.on !== 'function') return () => {};
  const hear = () => {
    if (director && typeof director.handoffToFollow === 'function') director.handoffToFollow();
  };
  const offEnd = bus.on('flybyFocus:end', hear);
  const offCancel = bus.on('flybyFocus:cancel', hear);
  return () => {
    if (typeof offEnd === 'function') offEnd();
    if (typeof offCancel === 'function') offCancel();
  };
}
