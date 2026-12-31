// CX-019: Critically damped chase-camera framing solver (B + C + E + Line frames the swing).
//
// Pure math + state steppers: no Three.js, no DOM, no simulation writes, allocation-free per frame.
// Reads all tuning from src/data/cameraFraming.js.

import { clamp, finiteOr } from '../core/math.js';
import {
  CAMERA_FRAMING_CONFIG,
  resolveCameraFramingOptions,
  velocityLeadFraction,
} from '../data/cameraFraming.js';
import { createLatchSpring, stepLatchSpring } from '../presentation/flightOverheadMath.js';
import { entityWeaponBlocked } from '../combat/runtime.js';
import { resolveGovernedCombatSpeed } from '../core/flight/propulsionCatalog.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { entityIndexLane } from '../core/entityIndexRead.js';
import { lineBodyFixed, lineBodyMassT } from '../core/flight/lineRelation.js';
import { presentedXZ } from './frameView.js';
import { selectionSigilDrawn } from './selectionSigil.js';
import { frameInsetNdcRect, getFrameInsets } from '../core/frameInsets.js';
// Group-fit solver (fh2-feel-frame-07): the pure pack-fit math is exported from
// tabletopPolicy (the Three-free policy module the sim-lane projector shares) because a
// static tabletopPolicy -> cameraFraming edge reorders module init and breaks contactHail
// (TRAFFIC_ROLES TDZ) on the camera.js entry. Framing already reached tabletopPolicy
// transitively via selectionSigil -> presentationSources; this direct edge only completes
// it earlier. The live group fit runs in stepCameraFraming below, re-exported here.
import {
  resolveGroupFit, GROUP_FIT_RANGE_WU, GROUP_MEMBER_STICK_S, GYRE_COMPOSITION_ZOOM_MAX, GYRE_COMPOSITION_RELEASE_S,
  GYRE_BOWL_COMPOSITION_ZOOM_MAX, DEFAULT_ZOOM, SWARM_ZOOM, swarmBossBodies, CAMERA_ZOOM_MIN as CAMERA_ZOOM_FLOOR, CAMERA_ZOOM_MAX as CAMERA_ZOOM_CEILING,
} from './tabletopPolicy.js';
export { resolveGroupFit, GROUP_FIT_RANGE_WU };

// Analytic critically damped spring: x'' + 2*w*x' + w^2*(x - target) = 0.
// For a unit step from rest, (1 + w*t) * exp(-w*t) = 0.10 at w*t = 3.88972017 (90% settled).
export const CRITICAL_SETTLE_90 = 3.88972016986743;

const DEFAULT_FOV = 50;
const DEFAULT_ASPECT = 16 / 9;
const DEFAULT_TILT_DEG = 60;
// The chase distances (default 144, floor 45, ceiling CAMERA_ZOOM_MAX) are tabletopPolicy's: one table, not a copy.

function ascending(a, b) {
  return a - b;
}

function medianOf(sorted) {
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
}

function clamp01(value) {
  return value <= 0 ? 0 : (value >= 1 ? 1 : value);
}

// ONE FLOOR (fh2-x-read-the-enemy-2): every automatic widening — the fight fit, a pack, the Line,
// a lock, a throw, a flyby, speed — stops before the hull it frames falls under 28 px at
// 720p: 28/720 of the short screen side, so the rule holds at every resolution and on a portrait
// phone. One number for the whole camera; the lock's old 22 px row is folded into it.
export const HOSTILE_HULL_MIN_SCREEN_FRACTION = 28 / 720;

/**
 * The furthest the chase camera may stand before a hull of `radius` falls under
 * HOSTILE_HULL_MIN_SCREEN_FRACTION of the short screen side. No hull = no ceiling.
 */
export function readableHullZoomCeiling(radius, fovDeg = DEFAULT_FOV, aspect = 1) {
  const r = Number(radius);
  if (!(r > 0)) return Infinity;
  const fov = clamp(finiteOr(fovDeg, DEFAULT_FOV), 10, 140);
  const shortSide = Math.min(1, Number.isFinite(aspect) && aspect > 0 ? aspect : 1);
  return r / (Math.tan(fov * Math.PI / 360) * HOSTILE_HULL_MIN_SCREEN_FRACTION * shortSide);
}

/**
 * The one function that decides the chase distance the zoom spring glides to. `baseZoom` is the
 * door default or the pilot's request; `framedZoom` the solver's fit (fight extent, group fit,
 * Line, lock, throw, flyby, gyre); `opening` the speed opening; `fieldBuild` the build-tool
 * view. Wideners do not stack: the frame opens to the largest one that asks, a fit below base (the
 * idle tighten) still scales with an opening, and the readable-hull ceiling clamps last — never
 * below the pilot's own base, so the wheel always wins. The result is a TARGET: stepCameraFraming
 * runs it through one critically damped spring, so where two inputs cross the zoom rate stays
 * continuous instead of kinking.
 */
export function composeChaseZoom(baseZoom, framedZoom, opening = 1, fieldBuild = 1, hullCeiling = Infinity) {
  const base = Math.max(1, finiteOr(baseZoom, DEFAULT_ZOOM));
  const fit = Math.max(0, finiteOr(framedZoom, base)) / base;
  const open = Math.max(1, finiteOr(opening, 1), finiteOr(fieldBuild, 1));
  const ratio = fit < 1 ? fit * open : Math.max(fit, open);
  const ceiling = Number.isNaN(hullCeiling) ? Infinity : Math.max(base, hullCeiling);
  return Math.max(CAMERA_ZOOM_FLOOR, Math.min(base * ratio, ceiling));
}

/** 1D critically damped spring state. */
export function createCriticalSpring(initial = 0) {
  const v = finiteOr(initial, 0);
  return { value: v, velocity: 0 };
}

export function resetCriticalSpring(spring, value = 0) {
  spring.value = finiteOr(value, 0);
  spring.velocity = 0;
  return spring;
}

/**
 * Advance a 1D critically damped spring toward `target` using the exact closed-form solution.
 * Guaranteed zero overshoot from rest and unconditionally stable at any finite dt >= 0.
 */
export function stepCriticalSpring(spring, target, settleS, dt, maxSpeed = Infinity) {
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const cur = finiteOr(spring.value, 0);
  const tgt = finiteOr(target, cur);
  if (step <= 0) {
    spring.value = cur;
    return cur;
  }
  const tau = Math.max(1e-3, finiteOr(settleS, 0.4));
  const w = CRITICAL_SETTLE_90 / tau;
  const dx = cur - tgt;
  const vel = finiteOr(spring.velocity, 0);
  const temp = (vel + w * dx) * step;
  const exp = Math.exp(-w * step);
  let nextVel = (vel - w * temp) * exp;
  let nextVal = tgt + (dx + temp) * exp;

  if (Number.isFinite(maxSpeed) && maxSpeed > 0) {
    const maxDelta = maxSpeed * step;
    const delta = nextVal - cur;
    if (delta > maxDelta) {
      nextVal = cur + maxDelta;
      nextVel = Math.min(nextVel, maxSpeed);
    } else if (delta < -maxDelta) {
      nextVal = cur - maxDelta;
      nextVel = Math.max(nextVel, -maxSpeed);
    }
  }
  if (Math.abs(nextVal - tgt) < 1e-6 && Math.abs(nextVel) < 1e-6) {
    nextVal = tgt;
    nextVel = 0;
  }
  spring.value = nextVal;
  spring.velocity = nextVel;
  return nextVal;
}

/** 2D critically damped spring state (XZ ground plane). */
export function createCriticalSpring2D(x = 0, z = 0) {
  return {
    x: finiteOr(x, 0),
    z: finiteOr(z, 0),
    vx: 0,
    vz: 0,
  };
}

export function resetCriticalSpring2D(spring, x = 0, z = 0) {
  spring.x = finiteOr(x, 0);
  spring.z = finiteOr(z, 0);
  spring.vx = 0;
  spring.vz = 0;
  return spring;
}

export function stepCriticalSpring2D(spring, targetX, targetZ, settleS, dt, maxSpeed = Infinity) {
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const cx = finiteOr(spring.x, 0);
  const cz = finiteOr(spring.z, 0);
  const tx = finiteOr(targetX, cx);
  const tz = finiteOr(targetZ, cz);
  if (step <= 0) {
    spring.x = cx;
    spring.z = cz;
    return spring;
  }
  const tau = Math.max(1e-3, finiteOr(settleS, 0.4));
  const w = CRITICAL_SETTLE_90 / tau;
  const exp = Math.exp(-w * step);

  const dx = cx - tx;
  const dz = cz - tz;
  const vx = finiteOr(spring.vx, 0);
  const vz = finiteOr(spring.vz, 0);
  const tempX = (vx + w * dx) * step;
  const tempZ = (vz + w * dz) * step;

  let nextVx = (vx - w * tempX) * exp;
  let nextVz = (vz - w * tempZ) * exp;
  let nextX = tx + (dx + tempX) * exp;
  let nextZ = tz + (dz + tempZ) * exp;

  if (Number.isFinite(maxSpeed) && maxSpeed > 0) {
    const moveX = nextX - cx;
    const moveZ = nextZ - cz;
    const moveDist = Math.hypot(moveX, moveZ);
    const maxDelta = maxSpeed * step;
    if (moveDist > maxDelta && moveDist > 1e-9) {
      const s = maxDelta / moveDist;
      nextX = cx + moveX * s;
      nextZ = cz + moveZ * s;
      const vLen = Math.hypot(nextVx, nextVz);
      if (vLen > maxSpeed) {
        const vs = maxSpeed / vLen;
        nextVx *= vs;
        nextVz *= vs;
      }
    }
  }
  if (Math.abs(nextX - tx) < 1e-6 && Math.abs(nextVx) < 1e-6) { nextX = tx; nextVx = 0; }
  if (Math.abs(nextZ - tz) < 1e-6 && Math.abs(nextVz) < 1e-6) { nextZ = tz; nextVz = 0; }
  spring.x = nextX;
  spring.z = nextZ;
  spring.vx = nextVx;
  spring.vz = nextVz;
  return spring;
}

/**
 * Ground-plane screen span at the focus plane for the tilted top-down chase camera.
 * Camera sits at (focusX, D*sin(tilt), focusZ - D*cos(tilt)) looking at (focusX, 0, focusZ).
 */
export function groundScreenSpanAtFocus(zoom, fovDeg = DEFAULT_FOV, aspect = DEFAULT_ASPECT, tiltDeg = DEFAULT_TILT_DEG, out = null) {
  const dst = out || { halfW: 0, halfH: 0, screenW: 0, screenH: 0 };
  const D = Math.max(1, finiteOr(zoom, DEFAULT_ZOOM));
  const fov = clamp(finiteOr(fovDeg, DEFAULT_FOV), 10, 140);
  const asp = Math.max(0.25, finiteOr(aspect, DEFAULT_ASPECT));
  const tilt = clamp(finiteOr(tiltDeg, DEFAULT_TILT_DEG), 5, 89) * Math.PI / 180;
  const tanHalf = Math.tan((fov * Math.PI / 180) * 0.5);
  const sinTilt = Math.sin(tilt);
  const halfW = D * tanHalf * asp;
  const halfH = (D * tanHalf) / Math.max(0.15, sinTilt);
  dst.halfW = halfW;
  dst.halfH = halfH;
  dst.screenW = halfW * 2;
  dst.screenH = halfH * 2;
  return dst;
}

/**
 * Exact analytic NDC projection of a ground-plane point (x, 0, z) under the tilted chase camera
 * with zero roll/rotation. Matches Three.js PerspectiveCamera.project() for lookAt(focusX, 0, focusZ).
 */
export function projectGroundPointNdc(
  x, z, focusX, focusZ, zoom, fovDeg = DEFAULT_FOV, aspect = DEFAULT_ASPECT, tiltDeg = DEFAULT_TILT_DEG, out = null,
) {
  const dst = out || { ndcX: 0, ndcY: 0, depth: 0, onScreen: false };
  const D = Math.max(1, finiteOr(zoom, DEFAULT_ZOOM));
  const fov = clamp(finiteOr(fovDeg, DEFAULT_FOV), 10, 140);
  const asp = Math.max(0.25, finiteOr(aspect, DEFAULT_ASPECT));
  const tilt = clamp(finiteOr(tiltDeg, DEFAULT_TILT_DEG), 5, 89) * Math.PI / 180;
  const tanHalf = Math.tan((fov * Math.PI / 180) * 0.5);
  const dx = finiteOr(x, 0) - finiteOr(focusX, 0);
  const dz = finiteOr(z, 0) - finiteOr(focusZ, 0);
  const depth = D + Math.cos(tilt) * dz;
  if (!(depth > 1e-4) || !(tanHalf > 1e-6)) {
    dst.ndcX = Infinity;
    dst.ndcY = Infinity;
    dst.depth = depth;
    dst.onScreen = false;
    return dst;
  }
  const ndcX = (-dx / depth) / (tanHalf * asp);
  const ndcY = (Math.sin(tilt) * dz / depth) / tanHalf;
  dst.ndcX = ndcX;
  dst.ndcY = ndcY;
  dst.depth = depth;
  dst.onScreen = Math.abs(ndcX) <= 1 && Math.abs(ndcY) <= 1;
  return dst;
}


/**
 * Smallest camera distance at which both ends of the active Line, their body radii and a local
 * swing-arc margin fit inside the safe NDC frame. Projection is the exact tilted chase projection;
 * the solve is monotonic for a fixed focus, so a bounded binary search is exact enough for
 * presentation and allocation-free.
 */
export function requiredLineSwingZoom(
  playerX, playerZ, playerRadius, targetX, targetZ, targetRadius,
  focusX, focusZ, baseZoom, fovDeg = DEFAULT_FOV, aspect = DEFAULT_ASPECT,
  tiltDeg = DEFAULT_TILT_DEG, safeNdc = 0.82, arcMarginFraction = 0.18,
  maxZoom = CAMERA_ZOOM_CEILING, out = null, insets = null,
) {
  const dst = out || { zoom: 0, fitsAtBase: false, fitsAtMax: true, marginWu: 0 };
  dst.fitsAtMax = true;
  const px = finiteOr(playerX, 0);
  const pz = finiteOr(playerZ, 0);
  const tx = finiteOr(targetX, px);
  const tz = finiteOr(targetZ, pz);
  const fx = finiteOr(focusX, px);
  const fz = finiteOr(focusZ, pz);
  const base = Math.max(1, finiteOr(baseZoom, DEFAULT_ZOOM));
  const ceiling = Math.max(base, finiteOr(maxZoom, CAMERA_ZOOM_CEILING));
  const safe = clamp(finiteOr(safeNdc, 0.82), 0.35, 0.98);
  // Asymmetric safe frame: the symmetric safe half-extent pulled in by the HUD insets per side.
  const insTop = insets ? Math.max(0, finiteOr(insets.top, 0)) : 0;
  const insBottom = insets ? Math.max(0, finiteOr(insets.bottom, 0)) : 0;
  const insLeft = insets ? Math.max(0, finiteOr(insets.left, 0)) : 0;
  const insRight = insets ? Math.max(0, finiteOr(insets.right, 0)) : 0;
  const safeTop = Math.max(0.1, safe - insTop);
  const safeBottom = Math.max(0.1, safe - insBottom);
  const safeLeft = Math.max(0.1, safe - insLeft);
  const safeRight = Math.max(0.1, safe - insRight);
  const span = Math.hypot(tx - px, tz - pz);
  const arcMargin = span * Math.max(0, finiteOr(arcMarginFraction, 0));
  const pr = Math.max(0, finiteOr(playerRadius, 0));
  const tr = Math.max(0, finiteOr(targetRadius, 0));
  dst.marginWu = arcMargin;

  const fov = clamp(finiteOr(fovDeg, DEFAULT_FOV), 10, 140);
  const asp = Math.max(0.25, finiteOr(aspect, DEFAULT_ASPECT));
  const tilt = clamp(finiteOr(tiltDeg, DEFAULT_TILT_DEG), 5, 89) * Math.PI / 180;
  const sinTilt = Math.sin(tilt);
  const cosTilt = Math.cos(tilt);
  const tanHalf = Math.tan((fov * Math.PI / 180) * 0.5);

  const fits = (zoom) => {
    let ok = true;
    for (let i = 0; i < 2; i++) {
      const x = i === 0 ? px : tx;
      const z = i === 0 ? pz : tz;
      const bodyR = (i === 0 ? pr : tr) + arcMargin;
      const dx = x - fx;
      const dz = z - fz;
      const depth = zoom + cosTilt * dz;
      if (!(depth > 1e-4) || !(tanHalf > 1e-6)) return false;
      const ndcX = (-dx / depth) / (tanHalf * asp);
      const ndcY = (sinTilt * dz / depth) / tanHalf;
      const rx = bodyR / (depth * tanHalf * asp);
      const ry = bodyR / (depth * tanHalf);
      // ndcX is mirrored (-dx), so screen-left is negative ndcX; screen-up is positive ndcY.
      if (ndcX - rx < -safeLeft || ndcX + rx > safeRight || ndcY - ry < -safeBottom || ndcY + ry > safeTop) ok = false;
    }
    return ok;
  };

  if (fits(base)) {
    dst.zoom = base;
    dst.fitsAtBase = true;
    return dst;
  }
  let lo = base;
  let hi = ceiling;
  if (!fits(hi)) {
    dst.zoom = hi;
    dst.fitsAtBase = false;
    dst.fitsAtMax = false;
    return dst;
  }
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) * 0.5;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  dst.zoom = hi;
  dst.fitsAtBase = false;
  return dst;
}

const HUD_CLEARANCE_PX = 24;
/** Winding up on a launch totem, the view holds this much floor round the post. */
const LAUNCH_VIEW_WU = 190;
const hudRect = {};

// A padded screen edge is a plane through the eye. Keep the hull sphere
// inside. Ease into the limit over at most six CSS pixels.
function edgeRoom(slope, depth, radius) {
  return Math.max(0, slope * depth - radius * Math.sqrt(1 + slope * slope));
}

function fitLead(value, room, softness) {
  const size = Math.abs(value);
  const ease = Math.min(0.1 * size, softness);
  if (size + ease <= room) return value;
  if (size - ease >= room) return Math.sign(value) * room;
  return Math.sign(value) * (room - (room + ease - size) ** 2 / (4 * ease));
}

/** Fit depth first. A turn parallel to a close instrument band must not
 * pull the whole horizontal lead in and out as the ship brushes its edge. */
export function fitHudLead(dx, dz, radius, zoom, fov, tiltRad, viewport, out) {
  out.x = dx; out.z = dz;
  if (!viewport || (!dx && !dz)) return out;
  const rect = frameInsetNdcRect(hudRect);
  const halfY = Math.tan(fov * Math.PI / 360);
  const pixel = 2 * halfY / viewport.height;
  const halfX = pixel * viewport.width * 0.5;
  const pad = HUD_CLEARANCE_PX * pixel;
  const cos = Math.cos(tiltRad), sin = Math.sin(tiltRad);
  const top = rect.top * halfY - pad, bottom = -rect.bottom * halfY - pad;
  const sign = Math.sign(dz);
  const towardTop = sign * (top * cos - sin);
  const towardBottom = sign * (bottom * cos + sin);
  const reach = Math.min(
    towardTop > 0 ? edgeRoom(top, zoom, radius) / towardTop : Infinity,
    towardBottom > 0 ? edgeRoom(bottom, zoom, radius) / towardBottom : Infinity,
  );
  out.z = fitLead(dz, reach, 6 * pixel * zoom);
  // Chase mirrors X. Horizontal lead is independent at this solved depth.
  const depth = zoom - out.z * cos;
  const side = (dx < 0 ? -rect.left : rect.right) * halfX - pad;
  out.x = fitLead(dx, edgeRoom(side, depth, radius), 6 * pixel * depth);
  return out;
}

/**
 * Cap the player's projected displacement from screen center by moving the focus along the
 * player-to-focus segment. NDC is converted to viewport-width/height fractions before measuring
 * the radial screen displacement, so 0.20 means 20% of the picture from center.
 */
export function clampFocusOffsetToScreenFraction(
  focusX, focusZ, playerX, playerZ, zoom, fovDeg = DEFAULT_FOV, aspect = DEFAULT_ASPECT,
  tiltDeg = DEFAULT_TILT_DEG, maxScreenFraction = 0.20, out = null,
) {
  const dst = out || { x: 0, z: 0, clamped: false, screenFraction: 0, projection: {} };
  const px = finiteOr(playerX, 0);
  const pz = finiteOr(playerZ, 0);
  const fx = finiteOr(focusX, px);
  const fz = finiteOr(focusZ, pz);
  const cap = Math.max(0, finiteOr(maxScreenFraction, 0.20));
  const projection = dst.projection || (dst.projection = {});
  const D = Math.max(1, finiteOr(zoom, DEFAULT_ZOOM));
  projectGroundPointNdc(px, pz, fx, fz, D, fovDeg, aspect, tiltDeg, projection);
  const fullFraction = Math.hypot(projection.ndcX * 0.5, projection.ndcY * 0.5);
  if (Number.isFinite(fullFraction) && fullFraction <= cap) {
    dst.x = fx;
    dst.z = fz;
    dst.clamped = false;
    dst.screenFraction = fullFraction;
    return dst;
  }
  const ox = fx - px;
  const oz = fz - pz;
  // Along focus=P+t*offset, the projected numerator is a*t and camera depth is D+b*t.
  // Reuse the one exact projection for a whenever its depth is in front of the near plane.
  const b = projection.depth - D;
  let a = Number.isFinite(fullFraction) && projection.depth > 1e-4
    ? fullFraction * projection.depth
    : 0;
  if (!(a > 0) && (ox !== 0 || oz !== 0)) {
    // A target behind the camera has no finite projected NDC, but its ray still has the same
    // affine numerator. Derive that numerator directly so the solve moves it back in front.
    const fov = clamp(finiteOr(fovDeg, DEFAULT_FOV), 10, 140);
    const asp = Math.max(0.25, finiteOr(aspect, DEFAULT_ASPECT));
    const tilt = clamp(finiteOr(tiltDeg, DEFAULT_TILT_DEG), 5, 89) * Math.PI / 180;
    const tanHalf = Math.tan((fov * Math.PI / 180) * 0.5);
    a = Math.hypot(ox / (2 * tanHalf * asp), Math.sin(tilt) * oz / (2 * tanHalf));
  }
  const denominator = a - cap * b;
  const t = denominator > 0 ? Math.max(0, Math.min(1, (cap * D) / denominator)) : 0;
  const depth = D + b * t;
  dst.x = px + ox * t;
  dst.z = pz + oz * t;
  dst.clamped = true;
  dst.screenFraction = depth > 1e-4 ? (t * a) / depth : cap;
  return dst;
}

/**
 * Exact tilted-projection clamp guaranteeing the player ship stays inside the central 70% of the view
 * (|ndcX| <= clampNdcX, |ndcY| <= clampNdcY, where central 70% = [-0.70, +0.70]).
 * Handles perspective foreshortening asymmetry along Z so neither north nor south motion can escape.
 * With `pointNdc` it keeps a second subject inside that limit, allowing for its radius.
 */
export function clampFocusToCentralView(
  focusX, focusZ, playerX, playerZ, zoom, fovDeg = DEFAULT_FOV, aspect = DEFAULT_ASPECT,
  tiltDeg = DEFAULT_TILT_DEG, config = CAMERA_FRAMING_CONFIG, out = null, pointNdc = null, radius = 0,
) {
  const dst = out || { x: 0, z: 0, clampedX: false, clampedZ: false, clamped: false };
  const px = finiteOr(playerX, 0);
  const pz = finiteOr(playerZ, 0);
  let fx = finiteOr(focusX, px);
  let fz = finiteOr(focusZ, pz);

  const D = Math.max(1, finiteOr(zoom, DEFAULT_ZOOM));
  const fov = clamp(finiteOr(fovDeg, DEFAULT_FOV), 10, 140);
  const asp = Math.max(0.25, finiteOr(aspect, DEFAULT_ASPECT));
  const tilt = clamp(finiteOr(tiltDeg, DEFAULT_TILT_DEG), 5, 89) * Math.PI / 180;
  const tanHalf = Math.tan((fov * Math.PI / 180) * 0.5);
  const sinTilt = Math.sin(tilt);
  const cosTilt = Math.cos(tilt);

  const safeCfg = (config && config.playerSafeZone) || CAMERA_FRAMING_CONFIG.playerSafeZone;
  const capX = pointNdc ?? clamp(finiteOr(safeCfg.clampNdcX, 0.64), 0.1, 0.69);
  const capY = pointNdc ?? clamp(finiteOr(safeCfg.clampNdcY, 0.64), 0.1, 0.69);
  const ky = capY * tanHalf;

  // Player relative Z: dz = pz - fz.
  // North bound (dz > 0 => player near top): sinTilt*dz <= ky*(D + cosTilt*dz)
  //   => dz <= (ky*D) / (sinTilt - ky*cosTilt)  => fz >= pz - maxNorthDz
  // South bound (dz < 0 => player near bottom): -sinTilt*dz <= ky*(D + cosTilt*dz)
  //   => -dz <= (ky*D) / (sinTilt + ky*cosTilt) => fz <= pz + maxSouthDz
  const northDenom = Math.max(0.05, sinTilt - ky * cosTilt);
  const southDenom = Math.max(0.05, sinTilt + ky * cosTilt);
  const maxNorthDz = Math.max(0, (ky * D) / northDenom - radius);
  const maxSouthDz = Math.max(0, (ky * D) / southDenom - radius);

  let clampedZ = false;
  const minFz = pz - maxNorthDz;
  const maxFz = pz + maxSouthDz;
  if (fz < minFz) { fz = minFz; clampedZ = true; }
  else if (fz > maxFz) { fz = maxFz; clampedZ = true; }

  // Horizontal bound at the player's actual camera depth after Z clamp.
  const playerDepth = Math.max(1, D + cosTilt * (pz - fz));
  const maxDx = Math.max(0, capX * tanHalf * asp * playerDepth - radius);
  let clampedX = false;
  const minFx = px - maxDx;
  const maxFx = px + maxDx;
  if (fx < minFx) { fx = minFx; clampedX = true; }
  else if (fx > maxFx) { fx = maxFx; clampedX = true; }

  dst.x = fx;
  dst.z = fz;
  dst.clampedX = clampedX;
  dst.clampedZ = clampedZ;
  dst.clamped = clampedX || clampedZ;
  return dst;
}

/**
 * Camera distance that shows the whole circle of `reach` (the Rope and the ball's radius) round the
 * pilot, with the look point resting `lookDown` below him. The lowest and the highest point decide the
 * height of the picture, and the point that sits widest in perspective decides its width.
 */
function requiredHaulLapZoom(reach, lookDown, fovDeg, aspect, tiltDeg, safeNdc) {
  const tilt = tiltDeg * Math.PI / 180;
  const cosTilt = Math.cos(tilt);
  const ky = safeNdc * Math.tan(fovDeg * Math.PI / 360);
  const slope = Math.sin(tilt) / ky;
  return Math.max(
    (reach - lookDown) * (slope + cosTilt),
    (reach + lookDown) * (slope - cosTilt),
    reach * Math.hypot(1 / (ky * aspect), cosTilt) - cosTilt * lookDown,
  );
}

const _ropeLap = { share: 0, lookDown: 0, zoom: 0 };
/**
 * One picture for the whole lap of a Rope of `length`. Ship and load circle the point the load's `share` of
 * the way from the ship, so the distance that shows both circles is the same at every angle. The ship's
 * circle stays inside the pilot's own limit, or the last clamp would pull the look point about once a lap.
 * Where `maxZoom` cannot show both, the point leans towards the end that would be lost, the pilot first.
 * `lookDown` rests the look point a little under the pivot: the lower half of a tilted picture is nearer.
 */
function solveRopeLap(share, length, loadRadius, maxZoom, fovDeg, aspect, tiltDeg, cfg) {
  const lap = _ropeLap;
  const cosTilt = Math.cos(tiltDeg * Math.PI / 180);
  const shipNdc = cfg.playerSafeZone.clampNdcY;
  const loadNdc = cfg.lineFraming.loadNdc;
  // For a circle of one: how far under its middle the look point rests, and the distance that shows it.
  const shipDown = cosTilt * shipNdc * Math.tan(fovDeg * Math.PI / 360) / Math.sin(tiltDeg * Math.PI / 180);
  const loadDown = shipDown * loadNdc / shipNdc;
  const shipFar = requiredHaulLapZoom(1, shipDown, fovDeg, aspect, tiltDeg, shipNdc);
  const loadFar = requiredHaulLapZoom(1, loadDown, fovDeg, aspect, tiltDeg, loadNdc);
  const reach = Math.max(1, length);
  const loadLeast = 1 - (maxZoom / loadFar - loadRadius) / reach;
  lap.share = clamp01(Math.min(Math.max(share, loadLeast), maxZoom / shipFar / reach));
  const shipReach = lap.share * reach;
  const loadReach = reach - shipReach + loadRadius;
  lap.lookDown = shipReach * shipFar > loadReach * loadFar ? shipReach * shipDown : loadReach * loadDown;
  lap.zoom = Math.max(
    requiredHaulLapZoom(shipReach, lap.lookDown, fovDeg, aspect, tiltDeg, shipNdc),
    requiredHaulLapZoom(loadReach, lap.lookDown, fovDeg, aspect, tiltDeg, loadNdc),
  );
  return lap;
}

/**
 * Camera distance that shows the ship and a let-go load, `aheadS` from now, with the ship at the pilot's limit
 * on one side and the load at the safe edge on the other: the least that can show both, wherever the look
 * point is.
 */
function zoomToHoldThrow(line, framingState, px, pz, aheadS, fovDeg, aspect, tiltDeg, cfg) {
  const relX = line.x + framingState.loadVelX * aheadS - px;
  const relZ = line.z + framingState.loadVelZ * aheadS - pz;
  const dx = Math.abs(relX) + line.radius;
  const dz = relZ + Math.sign(relZ) * line.radius;
  const tilt = tiltDeg * Math.PI / 180;
  const sinTilt = Math.sin(tilt);
  const cosTilt = Math.cos(tilt);
  const tanHalf = Math.tan(fovDeg * Math.PI / 360);
  const ship = cfg.playerSafeZone.clampNdcY * tanHalf;
  const load = cfg.lineFraming.loadNdc * tanHalf;
  const up = dz > 0 ? load : ship;
  const down = dz > 0 ? ship : load;
  return Math.max(
    Math.abs(dz) / (up / (sinTilt - up * cosTilt) + down / (sinTilt + down * cosTilt)),
    dx / ((ship + load) * aspect) + cosTilt * Math.abs(dz) * 0.5,
  );
}

/** Allocation-free solver state owned by the chase camera controller. */
export function createCameraFramingState(initialFocusX = 0, initialFocusZ = 0, initialZoom = DEFAULT_ZOOM) {
  const threatPoolSize = CAMERA_FRAMING_CONFIG.threatBias.maxThreatsConsidered;
  const threats = new Array(threatPoolSize);
  for (let i = 0; i < threatPoolSize; i++) {
    threats[i] = { x: 0, z: 0, radius: 0, imminent: false };
  }
  return {
    // The presented player anchor is itself a wall-clock spring: it answers at full speed in
    // slow motion and holds exactly still when no new world frame arrives.
    playerSpring: createCriticalSpring2D(initialFocusX, initialFocusZ),
    // Critically damped residual handoff decay spring (zero steady-state ramp lag in FOLLOW).
    focusSpring: createCriticalSpring2D(0, 0),
    leadSpring: createCriticalSpring2D(0, 0),
    threatSpring: createCriticalSpring2D(0, 0),
    groupSpring: createCriticalSpring2D(0, 0),
    lineSpring: createCriticalSpring2D(0, 0),
    crowd: null, // the light swarm eased as one mass (stepCrowdFraming)
    surge: createSurge(), latchSpring: createLatchSpring(),
    latch: { latched: false, heavy: false, anchorX: 0, anchorZ: 0, playerX: 0, playerZ: 0, motionReduced: false },
    zoomSpring: createCriticalSpring(initialZoom),
    // True while a living hostile holds the Swarm near floor: it turns on closer than it turns
    // off, and the camera keeps that one bit here.
    nearZoomOn: false,
    // Whether the pack fit owned the last focus.
    packOwnsFocus: false,
    bossInRange: false,
    _bosses: [],
    // Where the last picture stood from the pilot, at what distance, and how far the hull still has
    // to glide to its place on the glass (glideHullOnGlass writes all three).
    shownRelX: 0,
    shownRelZ: 0,
    shownZoom: finiteOr(initialZoom, DEFAULT_ZOOM),
    hullGlide: createCriticalSpring2D(0, 0),
    // Smooth release tail for "the Line frames the swing" on wrecking-ball throws.
    lineTailRemainS: 0,
    lineLastRelX: 0,
    lineLastRelZ: 0,
    lineLastRadius: 0,
    lineLastTargetId: null,
    tkReturnRemainS: 0,
    // Flyby lease return hold (fh2-feel-frame-06): while a lease owns the frame this holds the
    // return settle; after expiry it counts down so the line spring eases home at returnS.
    flybyReturnRemainS: 0,
    // Throw-release tail (fh2-feel-frame-11): the lead thrown body is the frame's second point
    // until impact, slow flight or the duration cap. Armed by noteThrowRelease (the camera
    // controller's release receipts), ended by noteThrowImpact or the stepper's own clocks.
    throwTargetId: null,
    throwRemainS: 0,
    throwImpacted: false,
    // The widest picture allowed could not hold it any more: nothing is left to follow.
    throwLost: false,
    // The body in the throw tail is a whole haul (noteHaulLaunched): the lump's radius, and where it
    // was last drawn or, once throwBurst, where it burst, in world numbers.
    throwIsHaul: false,
    throwBurst: false,
    throwX: 0,
    throwZ: 0,
    throwRadius: 0,
    loadVelX: 0, // the load's drawn speed past the pilot, on the Rope and in the air
    loadVelZ: 0,
    // The haul on the Rope: ships aboard, the lump's radius, and how long its look point still moves at
    // its own pace.
    haulAboard: 0,
    haulRadius: 0,
    haulLookRemainS: 0,
    // How far a fast swing has lately stretched the Rope, past what length, and the load's share of the
    // pair's weight.
    ropeStretch: 0,
    ropeRest: 0,
    lineShare: 0,
    // Gyre Snare subject memory (fh2-feel-frame-09): the last live subject's player-relative
    // disc and payload id, held through the authored release window after the beam drops and
    // matched against the launched ball while it flies (the legacy composition memory, now framing-owned).
    gyreRemainS: 0,
    gyreSubjRelX: 0,
    gyreSubjRelZ: 0,
    gyreSubjRadius: 0,
    gyreCoreId: null,
    gyreBallRadius: 0,
    // Group fit (fh2-feel-frame-07): per-member sticky holds (id -> remainS) ported from the
    // legacy composition bag, plus reused attacker/member scratch rows for resolveGroupFit.
    groupHolds: new Map(),
    _groupAttackers: [],
    _groupWork: [],
    // Radii of the hostiles the threat pass saw this frame; their median sizes the readable-hull floor.
    _hostileRadii: [],
    _groupFit: { focusX: 0, focusZ: 0, minZoom: 0, active: false, memberCount: 0 },
    // Reusable scratch records (zero per-frame heap allocations).
    _options: { leadAhead: true, zoomBand: CAMERA_FRAMING_CONFIG.defaultOptions.zoomBand },
    _span: { halfW: 0, halfH: 0, screenW: 0, screenH: 0 },
    _line: { active: false, latched: false, selection: false, hailHold: false, tk: false, flyby: false, throwTail: false, haul: false, gyre: false, gyreBowl: false, largeSubject: false, maxMult: 1, x: 0, z: 0, radius: 0, blend: 0, targetId: null, share: null },
    _large: { x: 0, z: 0, radius: 0, large: false },
    _lineZoom: { zoom: 0, fitsAtBase: false, fitsAtMax: true, marginWu: 0 },
    _clamp: { x: 0, z: 0, clampedX: false, clampedZ: false, clamped: false },
    _proj: { ndcX: 0, ndcY: 0, depth: 0, onScreen: false },
    _threats: threats,
    // Diagnostics snapshot (read by camera.zoomDiagnostics and tests).
    output: {
      focusX: finiteOr(initialFocusX, 0),
      focusZ: finiteOr(initialFocusZ, 0),
      zoom: finiteOr(initialZoom, DEFAULT_ZOOM),
      targetZoom: finiteOr(initialZoom, DEFAULT_ZOOM),
      fitZoom: finiteOr(initialZoom, DEFAULT_ZOOM),
      leadX: 0,
      leadZ: 0,
      threatBiasX: 0,
      threatBiasZ: 0,
      lineBiasX: 0,
      lineBiasZ: 0,
      activeThreatCount: 0,
      imminentThreatCount: 0,
      lineLatched: false,
      lineActive: false,
      fightExtent: 0,
      zoomMultiplier: 1,
      clampedToSafeZone: false,
      targetOffFrame: false,
      loadShare: 0,
      haulZoom: 0, // what the haul's shot asks for whatever the wheel says, 0 when it is not the shot
      lockFit: false,
      largeSubject: false,
      throwTailActive: false,
      throwTargetId: null,
      flybyFit: false,
      flybyTargetId: null,
      gyreFit: false,
      gyreBowl: false,
      bossFit: false,
      groupFit: false,
      groupFitZoom: 0,
      medianHostileRadius: 0,
      groupFitMemberCount: 0,
      groupFocusX: 0,
      groupFocusZ: 0,
    },
  };
}

/**
 * The one push forward: `x`, `z` in picture heights, from where it stood at the press to its peak and home.
 * `backX`, `backZ` are how far it has the look point stepped back in the picture shown.
 */
function createSurge() {
  return { x: 0, z: 0, fromX: 0, fromZ: 0, peakX: 0, peakZ: 0, ageS: Infinity, backX: 0, backZ: 0 };
}

/** A second push takes over from where the first one stands: it never adds to it. */
function startSurge(surge, dirX, dirZ, height) {
  const length = Math.hypot(dirX, dirZ);
  if (!(length > 0) || !(height > 0)) return;
  surge.fromX = surge.x;
  surge.fromZ = surge.z;
  surge.peakX = dirX / length * height;
  surge.peakZ = dirZ / length * height;
  surge.ageS = 0;
}

/**
 * ship:dash and ship:boostStart: the pilot's own boost. One press sends both in the same tick, which is still
 * one push, along the way the keys chose. On the Rope a boost drives the ship along its arc.
 */
export function noteBoostSurge(framingState, state, payload, share = 1, config = CAMERA_FRAMING_CONFIG) {
  const pilot = payload?.shipId === state.playerId ? state.entities.get(state.playerId) : null;
  if (!pilot) return;
  const { x = 0, z = 0 } = pilot.vel ?? {};
  const chosen = payload.heading ?? payload.burnDir;
  const along = chosen == null && state.player?.tether?.active
    && Math.hypot(x, z) > config.velocityLead.minSpeedWu;
  const heading = chosen ?? finiteOr(pilot.rot, 0);
  startSurge(framingState.surge, along ? x : Math.cos(heading), along ? z : Math.sin(heading),
    config.surge.boost * share * (payload.power ?? 1)); // a part-full tank kicks less, and looks it
}

/** tether:cut: the push the Rope gave the ship, along the way it left. A slack let-go gives none. */
export function noteLaunchSurge(framingState, payload, share = 1, config = CAMERA_FRAMING_CONFIG) {
  const { launch, launchFullDv } = config.surge;
  startSurge(framingState.surge, finiteOr(payload?.velocity?.x, 0), finiteOr(payload?.velocity?.z, 0),
    launch * share * Math.min(1, finiteOr(payload?.launchDv, 0) / launchFullDv));
}

/** massline:sling: up to a boost and a half, the better the timing the more. */
export function noteSlingSurge(framingState, state, payload, share = 1, config = CAMERA_FRAMING_CONFIG) {
  if (payload?.shipId !== state.playerId) return;
  startSurge(framingState.surge, Math.cos(payload.heading), Math.sin(payload.heading), config.surge.boost * share * (0.5 + payload.grade));
}

function stepSurge(surge, dt, off, cfg) {
  surge.ageS += dt;
  if (off || surge.ageS >= cfg.outS + cfg.homeS) {
    surge.x = surge.z = 0;
    surge.ageS = Infinity;
    return surge;
  }
  const out = clamp01(surge.ageS / cfg.outS);
  const home = clamp01((surge.ageS - cfg.outS) / cfg.homeS);
  const rise = out * out * (3 - 2 * out);
  const left = 1 - home * home * (3 - 2 * home);
  surge.x = (surge.fromX + (surge.peakX - surge.fromX) * rise) * left;
  surge.z = (surge.fromZ + (surge.peakZ - surge.fromZ) * rise) * left;
  return surge;
}

/** How much of a surge fits before it would push the load in the shot off the glass. */
function surgeRoomForLoad(load, focusX, focusZ, backX, backZ, zoom, fovDeg, aspect, tiltDeg, limit) {
  const before = projectGroundPointNdc(load.x, load.z, focusX, focusZ, zoom, fovDeg, aspect, tiltDeg, _surgeBefore);
  const after = projectGroundPointNdc(load.x, load.z, focusX + backX, focusZ + backZ, zoom, fovDeg, aspect, tiltDeg, _surgeAfter);
  let share = 1;
  for (const axis of ['ndcX', 'ndcY']) {
    const was = Math.abs(before[axis]), would = Math.abs(after[axis]);
    if (would > limit && would > was) share = Math.min(share, clamp01((limit - was) / (would - was)));
  }
  return share;
}

export function resetCameraFramingState(framingState, focusX = 0, focusZ = 0, zoom = DEFAULT_ZOOM) {
  if (!framingState) return framingState;
  const fx = finiteOr(focusX, 0);
  const fz = finiteOr(focusZ, 0);
  const z = finiteOr(zoom, DEFAULT_ZOOM);
  resetCriticalSpring2D(framingState.playerSpring, fx, fz);
  resetCriticalSpring2D(framingState.focusSpring, 0, 0);
  resetCriticalSpring2D(framingState.leadSpring, 0, 0);
  resetCriticalSpring2D(framingState.threatSpring, 0, 0);
  if (framingState.groupSpring) resetCriticalSpring2D(framingState.groupSpring, 0, 0);
  if (framingState.groupHolds) framingState.groupHolds.clear();
  resetCriticalSpring2D(framingState.lineSpring, 0, 0);
  framingState.crowd = null;
  framingState.surge = createSurge();
  framingState.latchSpring = createLatchSpring();
  resetCriticalSpring(framingState.zoomSpring, z);
  framingState.nearZoomOn = false;
  framingState.packOwnsFocus = false;
  framingState.bossInRange = false;
  framingState._bosses.length = 0;
  framingState.shownRelX = 0;
  framingState.shownRelZ = 0;
  framingState.shownZoom = z;
  resetCriticalSpring2D(framingState.hullGlide, 0, 0);
  framingState.lineTailRemainS = 0;
  framingState.lineLastRelX = 0;
  framingState.lineLastRelZ = 0;
  framingState.lineLastRadius = 0;
  framingState.lineLastTargetId = null;
  framingState.tkReturnRemainS = 0;
  endThrowTail(framingState);
  framingState.haulLookRemainS = 0;
  framingState.gyreRemainS = 0;
  framingState.gyreSubjRelX = 0;
  framingState.gyreSubjRelZ = 0;
  framingState.gyreSubjRadius = 0;
  framingState.gyreCoreId = null;
  framingState.gyreBallRadius = 0;
  framingState.flybyReturnRemainS = 0;
  framingState.output.focusX = fx;
  framingState.output.focusZ = fz;
  framingState.output.zoom = z;
  framingState.output.targetZoom = z;
  framingState.output.fitZoom = z;
  framingState.output.leadX = 0;
  framingState.output.leadZ = 0;
  framingState.output.threatBiasX = 0;
  framingState.output.threatBiasZ = 0;
  framingState.output.lineBiasX = 0;
  framingState.output.lineBiasZ = 0;
  framingState.output.activeThreatCount = 0;
  framingState.output.imminentThreatCount = 0;
  framingState.output.lineLatched = false;
  framingState.output.lineActive = false;
  framingState.output.fightExtent = 0;
  framingState.output.zoomMultiplier = 1;
  framingState.output.clampedToSafeZone = false;
  framingState.output.targetOffFrame = false;
  framingState.output.loadShare = 0;
  framingState.output.haulZoom = 0;
  framingState.output.lockFit = false;
  framingState.output.largeSubject = false;
  framingState.output.throwTailActive = false;
  framingState.output.throwTargetId = null;
  framingState.output.flybyFit = false;
  framingState.output.flybyTargetId = null;
  framingState.output.gyreFit = false;
  framingState.output.gyreBowl = false;
  framingState.output.bossFit = false;
  framingState.output.groupFit = false;
  framingState.output.groupFitZoom = 0;
  framingState.output.medianHostileRadius = 0;
  framingState.output.groupFitMemberCount = 0;
  framingState.output.groupFocusX = 0;
  framingState.output.groupFocusZ = 0;
  return framingState;
}

/**
 * The light swarm as one mass (render/lightCrowd.js), eased so that bodies dying and arriving never move the
 * frame in steps. Returns null when there is no crowd and nothing left to fade: the frame is then exactly the
 * one without a swarm.
 */
function stepCrowdFraming(framingState, crowd, dt, snap, cfg) {
  const live = !!crowd && crowd.total > 0;
  let held = framingState.crowd;
  if (!live && !held) return null;
  held ||= framingState.crowd = { mass: 0, x: 0, z: 0, reach: [0, 0, 0, 0] };
  const k = snap ? 1 : 1 - Math.exp(-dt / cfg.settleS);
  if (live && crowd.mass > 0) {
    held.x += (crowd.massX - held.x) * k;
    held.z += (crowd.massZ - held.z) * k;
  }
  held.mass += ((live ? crowd.mass : 0) - held.mass) * k;
  let reach = 0;
  for (let side = 0; side < 4; side++) {
    const n = live ? crowd.sideCount[side] : 0;
    // A lone straggler on one side asks for little; the ask grows with the bodies there.
    const want = n ? crowd.reach[side] * n / (n + cfg.halfCount) : 0;
    held.reach[side] += (want - held.reach[side]) * k;
    reach = Math.max(reach, held.reach[side]);
  }
  if (!live && held.mass < 0.02 && reach < 1) return (framingState.crowd = null);
  return held;
}

/**
 * The last word on where the pilot's hull stands on the glass. Subjects come and go in one frame, and
 * with them the limits on the look point, so its place can be a third of a picture away from the last
 * one. The hull never slides faster than springs.hullGlassSpeed: what is left over is carried and
 * eased out. `relX/relZ` is the look point from the pilot after every limit; `cut` takes it as it is.
 * Writes the look point to show, from the pilot, into `out`.
 */
export function glideHullOnGlass(framingState, relX, relZ, zoom, fov, aspect, tiltDeg, dt, cut, out) {
  const { hullGlassSpeed, handoffSettleS } = CAMERA_FRAMING_CONFIG.springs;
  const glide = framingState.hullGlide;
  const proj = framingState._proj;
  // In half-heights of the picture, so that both axes are as long as they look.
  projectGroundPointNdc(0, 0, framingState.shownRelX, framingState.shownRelZ, framingState.shownZoom, fov, aspect, tiltDeg, proj);
  const lastX = proj.ndcX * aspect, lastY = proj.ndcY;
  projectGroundPointNdc(0, 0, relX, relZ, zoom, fov, aspect, tiltDeg, proj);
  const placeX = proj.ndcX * aspect, placeY = proj.ndcY;
  out.x = relX;
  out.z = relZ;
  if (cut || !Number.isFinite(lastX + lastY + placeX + placeY)) resetCriticalSpring2D(glide, 0, 0);
  else {
    stepCriticalSpring2D(glide, 0, 0, handoffSettleS, dt);
    if (Math.hypot(glide.x, glide.z) < 5e-4) resetCriticalSpring2D(glide, 0, 0); // a fifth of a pixel left
    const dx = placeX + glide.x - lastX, dy = placeY + glide.z - lastY;
    const far = Math.hypot(dx, dy), reach = 2 * hullGlassSpeed * dt;
    if (far > reach) {
      glide.x = lastX + dx * reach / far - placeX;
      glide.z = lastY + dy * reach / far - placeY;
      // It goes on at this pace, or slower when it is nearly there, so it never runs past its place.
      const pace = Math.min(2 * hullGlassSpeed / Math.max(1e-6, Math.hypot(glide.x, glide.z)), CRITICAL_SETTLE_90 / handoffSettleS);
      glide.vx = -glide.x * pace;
      glide.vz = -glide.z * pace;
    }
    if (glide.x || glide.z) {
      // The ground point whose picture is that place: projectGroundPointNdc turned round.
      const tilt = tiltDeg * Math.PI / 180, tanHalf = Math.tan(fov * Math.PI / 360);
      const y = (placeY + glide.z) * tanHalf;
      const dz = y * zoom / (Math.sin(tilt) - y * Math.cos(tilt));
      out.x = (placeX + glide.x) * tanHalf * (zoom + Math.cos(tilt) * dz);
      out.z = -dz;
    }
  }
  framingState.shownRelX = out.x;
  framingState.shownRelZ = out.z;
  framingState.shownZoom = zoom;
}

/** Shift frame-local coordinates on floating-origin rebase without disturbing relative springs. */
export function reprojectCameraFramingState(framingState, dx, dz) {
  if (!framingState) return;
  const ox = finiteOr(dx, 0);
  const oz = finiteOr(dz, 0);
  if (ox === 0 && oz === 0) return;
  framingState.playerSpring.x += ox;
  framingState.playerSpring.z += oz;
  framingState.output.focusX += ox;
  framingState.output.focusZ += oz;
}

function threatCandidates(state) {
  const shipLike = entityIndexLane(state, 'shipLike');
  if (shipLike) {
    return shipLike;
  }
  return state && state.entities && typeof state.entities.values === 'function'
    ? state.entities.values()
    : [];
}

// The one reader of a body's position for framing: the pose the hull is DRAWN at this frame
// (frameView.presentedXZ), the same instant the ship and the sigil use. Returns the live entity and
// writes the drawn x/z into _presented, or null when the body is gone (dead, removed, not drawn).
const _presented = { x: 0, z: 0 };
const _surgeBefore = {};
const _surgeAfter = {};
function resolveEntityById(state, id) {
  if (id == null || !state || !state.entities || typeof state.entities.get !== 'function') return null;
  const ent = state.entities.get(id);
  if (!ent || ent.alive === false || !ent.pos) return null;
  if (!presentedXZ(state, ent, _presented)) return null;
  if (!Number.isFinite(_presented.x) || !Number.isFinite(_presented.z)) return null;
  return ent;
}

/**
 * Large-subject clamp (boss framing, fh2-feel-frame-34): when a fitted hull's radius exceeds
 * largeHullFraction of the fit's maximum visible half-span, fitting the whole hull around the
 * player is a lost cause — the camera would slam its ceiling and the hull would fill the screen.
 * The fit instead uses the hull point nearest the player (the engagement edge the pilot is
 * actually fighting at) with the radius capped at engagementRadiusFraction of the same half-span.
 * Ordinary hulls pass through unchanged. Pure: writes the answer into `out` when given.
 */
export function resolveLargeSubjectAnchor(
  playerX, playerZ, targetX, targetZ, targetRadius, maxHalfSpan,
  config = CAMERA_FRAMING_CONFIG, out = null,
) {
  const dst = out || { x: 0, z: 0, radius: 0, large: false };
  const px = finiteOr(playerX, 0);
  const pz = finiteOr(playerZ, 0);
  const tx = finiteOr(targetX, px);
  const tz = finiteOr(targetZ, pz);
  const tr = Math.max(0, finiteOr(targetRadius, 0));
  const halfSpan = Math.max(0, finiteOr(maxHalfSpan, 0));
  const cfg = config && config.bossFraming;
  dst.x = tx;
  dst.z = tz;
  dst.radius = tr;
  dst.large = false;
  if (!cfg || cfg.enabled === false || !(halfSpan > 0) || !(tr > 0)) return dst;
  const largeHull = Math.max(0, finiteOr(cfg.largeHullFraction, 0.35));
  if (tr <= largeHull * halfSpan) return dst;
  const dx = tx - px;
  const dz = tz - pz;
  const dist = Math.hypot(dx, dz);
  // Nearest hull point toward the player along the centre line; at the player when the hull
  // already covers the ship (no engagement edge to aim at).
  const edgeDist = dist > 1e-6 ? Math.max(0, dist - tr) : 0;
  const ux = dist > 1e-6 ? dx / dist : 1;
  const uz = dist > 1e-6 ? dz / dist : 0;
  dst.x = px + ux * edgeDist;
  dst.z = pz + uz * edgeDist;
  dst.radius = Math.min(tr, Math.max(0, finiteOr(cfg.engagementRadiusFraction, 0.30)) * halfSpan);
  dst.large = true;
  return dst;
}

/** A body's weight, for picking the lead of several thrown at once: a body with none is ranked by its size. */
function throwBodyMass(ent) {
  return lineBodyMassT(ent) || Math.max(0, finiteOr(ent.radius, 6)) ** 3;
}

/**
 * The load's share of the pair's weight, held between the two limits: where the look point rests on the way
 * from ship to load. Half way when either weight is unknown.
 */
export function loadShareOfPair(player, load, cfg = CAMERA_FRAMING_CONFIG.lineFraming) {
  if (lineBodyFixed(load)) return cfg.maxLoadShare;
  const ship = lineBodyMassT(player);
  const weight = lineBodyMassT(load);
  return ship && weight ? clamp(weight / (ship + weight), cfg.minLoadShare, cfg.maxLoadShare) : 0.5;
}

function throwBodySpeed(ent) {
  if (!ent || !ent.vel) return 0;
  return Math.hypot(finiteOr(ent.vel.x, 0), finiteOr(ent.vel.z, 0));
}

/**
 * The lead thrown body among `candidateIds`: the largest mass x speed at release (the body the
 * player actually authored the hit with). Returns the live entity, or null when no candidate
 * resolves to a body in the graph.
 */
export function pickThrowLeadBody(state, candidateIds) {
  if (!state || !state.entities || typeof state.entities.get !== 'function' || !candidateIds) return null;
  const ids = Array.isArray(candidateIds) ? candidateIds : [candidateIds];
  let lead = null;
  let leadScore = -1;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (id == null) continue;
    const ent = state.entities.get(id);
    if (!ent || ent.alive === false || !ent.pos) continue;
    const score = throwBodyMass(ent) * throwBodySpeed(ent);
    if (score > leadScore) {
      leadScore = score;
      lead = ent;
    }
  }
  return lead;
}

/**
 * Arm the throw tail from a release receipt (telekinesis:cast's lastCast ids, a massline:throw
 * payloadId, a tether:released targetId). The lead body becomes the frame's second point until
 * impact, slow flight or the duration cap. Re-arming the body already tracked (a massline throw
 * and its tether:released echo) keeps the running clock instead of restarting it.
 */
export function noteThrowRelease(framingState, state, candidateIds, config = CAMERA_FRAMING_CONFIG) {
  if (!framingState || !state) return null;
  const cfg = config && config.throwFraming;
  if (!cfg || cfg.enabled === false) return null;
  const lead = pickThrowLeadBody(state, candidateIds);
  if (!lead) return null;
  if (framingState.throwTargetId === lead.id && framingState.throwRemainS > 0) return lead;
  framingState.throwTargetId = lead.id;
  framingState.throwRemainS = cfg.durationS;
  framingState.throwImpacted = false;
  framingState.throwLost = false;
  framingState.throwIsHaul = false;
  return lead;
}

function endThrowTail(framingState) {
  framingState.throwTargetId = null;
  framingState.throwRemainS = 0;
  framingState.throwImpacted = false;
  framingState.throwLost = false;
  framingState.throwIsHaul = false;
}

/** The haul on the Rope has `count` ships aboard, within `radius` of its core. */
export function noteHaulAboard(framingState, count, radius) {
  framingState.haulAboard = Math.max(0, count);
  framingState.haulRadius = radius;
}

/** haul:shed: a knock took ships off the haul on the Rope. */
export function noteHaulShed(framingState, { count, lumpRadius }) {
  noteHaulAboard(framingState, framingState.haulAboard - count, lumpRadius);
}

/**
 * haul:launched: the throw tail follows the whole lump until it has burst. The release itself has
 * usually armed the same body a moment earlier, as an ordinary throw.
 */
export function noteHaulLaunched(framingState, { coreId, x, z, radius }, config = CAMERA_FRAMING_CONFIG) {
  framingState.haulAboard = 0;
  const cfg = config.throwFraming;
  if (cfg.enabled === false) return;
  framingState.throwTargetId = coreId;
  framingState.throwRemainS = cfg.durationS;
  framingState.throwImpacted = false;
  framingState.throwIsHaul = true;
  framingState.throwBurst = false;
  framingState.throwX = x;
  framingState.throwZ = z;
  framingState.throwRadius = radius;
}

/** haul:burst: hold the place for a moment. The burst of any other haul changes nothing. */
export function noteHaulBurst(framingState, { coreId, x, z }, config = CAMERA_FRAMING_CONFIG) {
  if (!framingState.throwIsHaul || coreId !== framingState.throwTargetId) return;
  framingState.throwBurst = true;
  framingState.throwRemainS = config.throwFraming.hitHoldS;
  framingState.throwX = x;
  framingState.throwZ = z;
}

/** haul:caught: the Rope has the haul in the air again, all of it. */
export function noteHaulCaught(framingState, { count }) {
  // The event does not carry the size: it is the lump that was let go.
  if (framingState.throwIsHaul) endThrowTail(framingState);
  noteHaulAboard(framingState, count, framingState.throwRadius);
}

/** haul:dropped: a haul was put down with nobody throwing it, the one in the air or the one on the Rope. */
export function noteHaulDropped(framingState, { coreId }) {
  if (framingState.throwIsHaul && coreId === framingState.throwTargetId) endThrowTail(framingState);
  else framingState.haulAboard = 0;
}

/** How fast the load is drawn moving past the pilot. */
function readLoadSpeed(framingState, load, player, dt, worldDt) {
  const drawnRate = load && dt > 0 ? worldDt / dt : 0;
  framingState.loadVelX = drawnRate * (finiteOr(load?.vel?.x, 0) - finiteOr(player.vel?.x, 0));
  framingState.loadVelZ = drawnRate * (finiteOr(load?.vel?.z, 0) - finiteOr(player.vel?.z, 0));
}

/** One frame of a flying haul's shot. It runs whatever owns the frame, so an old burst never comes back. */
function stepHaulTail(framingState, state, player, dt, worldDt) {
  // The flight is counted in the world's time, like the haul's own; the look at the burst in the pilot's.
  framingState.throwRemainS -= framingState.throwBurst ? dt : worldDt;
  if (framingState.throwRemainS <= 0) { endThrowTail(framingState); return; }
  // A core that is gone before word of its burst has come keeps the place it was last drawn in.
  const core = framingState.throwBurst ? null : resolveEntityById(state, framingState.throwTargetId);
  if (core) {
    framingState.throwX = _presented.x;
    framingState.throwZ = _presented.z;
  }
  readLoadSpeed(framingState, core, player, dt, worldDt);
}

/**
 * The thrown body has landed: true when this combat:damage receipt is the first in which it struck something
 * other than the pilot, or something struck it (damage.js sets impactorId from the collision). The throw tail
 * then holds the place for hitHoldS and goes home.
 */
export function noteThrowImpact(framingState, payload, pilotId = null, config = CAMERA_FRAMING_CONFIG) {
  const thrownId = framingState?.throwTargetId;
  if (thrownId == null || payload?.impactorId == null || framingState.throwImpacted) return false;
  const struck = payload.impactorId === thrownId;
  if (!struck && payload.targetId !== thrownId) return false;
  if (pilotId != null && (struck ? payload.targetId : payload.impactorId) === pilotId) return false;
  framingState.throwImpacted = true;
  if (!framingState.throwIsHaul) framingState.throwRemainS = config.throwFraming.hitHoldS;
  return true;
}

/**
 * Resolve the active Line endpoint in frame-local coordinates so both ends of the Line
 * (player ship + latched rock/wreck/enemy/totem) stay cleanly in frame during hummingbird
 * orbits and wrecking-ball throws.
 */
function resolveLineTargetLocal(state, player, playerLocalX, playerLocalZ, frameOriginX, frameOriginZ, framingState, dt, worldDt, config, out) {
  const lineCfg = config.lineFraming;
  framingState.latch.latched = false;
  out.active = false;
  out.latched = false;
  out.x = playerLocalX;
  out.z = playerLocalZ;
  out.radius = 0;
  out.blend = 0;
  out.targetId = null;
  out.share = null;
  out.selection = false;
  out.hailHold = false;
  out.largeSubject = false;
  out.tk = false;
  out.flyby = false;
  out.throwTail = false;
  out.haul = false;
  out.gyre = false;
  out.gyreBowl = false;
  out.maxMult = lineCfg ? lineCfg.maxZoomMultiplier : 1;
  if (!lineCfg || lineCfg.enabled === false || !state || !player) return out;
  if (framingState.throwIsHaul) stepHaulTail(framingState, state, player, dt, worldDt);

  // 1. Check active player tether or combat attachment.
  let targetEntity = null;
  const tether = state.player && state.player.tether;
  if (tether && tether.active && tether.targetId != null) {
    targetEntity = resolveEntityById(state, tether.targetId);
  }
  if (!targetEntity) {
    const attachments = state.combat && state.combat.attachments && state.combat.attachments.byId;
    if (attachments) {
      for (const id in attachments) {
        if (!Object.prototype.hasOwnProperty.call(attachments, id)) continue;
        const att = attachments[id];
        if (!att || att.state !== 'active') continue;
        let otherId = null;
        if (att.ownerId === player.id) otherId = att.targetId;
        else if (att.targetId === player.id) otherId = att.ownerId;
        if (otherId == null) continue;
        const candidate = resolveEntityById(state, otherId);
        if (candidate) {
          targetEntity = candidate;
          break;
        }
      }
    }
  }

  if (targetEntity) {
    // "The Line frames the swing" is for a body the player is swinging or towing as a weapon or
    // cargo. A utility line onto a live asteroid (mining) keeps the ordinary chase composition; it
    // must not midpoint-lock the camera between the ship and the rock. The discriminator is the
    // sim's own tetherPayload flag (set on throwable rocks, wrecks, pods and chunks), not a new
    // camera-side heuristic; hostile bodies and non-asteroid hulls are swingable by nature.
    const swarmRun = state.run && (state.run.kind === 'survival' || state.run.ruleset === 'swarm');
    const swingable = (targetEntity.data && targetEntity.data.tetherPayload === true)
      || targetEntity.type !== 'asteroid'
      || swarmRun
      || isHostileToPlayer(targetEntity, player.team, state);
    if (swingable) {
      const tx = _presented.x - frameOriginX;
      const tz = _presented.z - frameOriginZ;
      const radius = state.player.launchTotem?.id === targetEntity.id
        ? LAUNCH_VIEW_WU // winding up on a launch totem: stand back far enough to pick a way to go
        : Math.max(0, finiteOr(targetEntity.radius, 6));
      framingState.lineTailRemainS = lineCfg.releaseTailS;
      framingState.lineLastRelX = tx - playerLocalX;
      framingState.lineLastRelZ = tz - playerLocalZ;
      framingState.lineLastRadius = radius;
      framingState.lineLastTargetId = targetEntity.id;
      readLoadSpeed(framingState, targetEntity, player, dt, worldDt);
      out.active = true;
      out.latched = true;
      out.share = framingState.lineShare = loadShareOfPair(player, targetEntity, lineCfg);
      out.x = tx;
      out.z = tz;
      out.radius = radius;
      out.blend = 1;
      out.targetId = targetEntity.id;
      return out;
    }
    const latch = framingState.latch;
    latch.latched = tether?.active === true && tether.targetId === targetEntity.id;
    latch.heavy = lineBodyMassT(targetEntity) >= Math.max(1, lineBodyMassT(player) * 2);
    latch.anchorX = _presented.x - frameOriginX;
    latch.anchorZ = _presented.z - frameOriginZ;
  }

  // 1a. Telekinesis aim: the pointer is the Line's far end, so the boxes you can draw and the bodies
  //     near it stay in frame. The pointer's world point is published by the reticle (wall time).
  const tkCfg = config.telekinesisFraming;
  const tkState = state.player && state.player.telekinesis;
  const ptr = state.render && state.render.pointerWorld;
  if (!targetEntity && tkCfg && tkCfg.enabled !== false && tkState && tkState.phase === 'aim'
    && ptr && ptr.ok === true) {
    out.active = true;
    out.latched = false;
    out.selection = true;
    out.tk = true;
    out.maxMult = tkCfg.maxZoomMultiplier;
    out.x = ptr.x - frameOriginX;
    out.z = ptr.z - frameOriginZ;
    out.radius = tkCfg.pointerRadiusWu;
    out.blend = 1;
    out.targetId = null;
    return out;
  }

  // 1a2. Gyre Snare (fh2-feel-frame-09): while the snare beams/holds, its mouth — and the
  //      clump orbiting it — is the frame's second point, through the same Line two-point fit
  //      as a lock (midpoint weights, safe-NDC fit; the authored 640/840 ceilings are solved
  //      in the main step). Priority: below a latched Line and telekinesis aim, above a held
  //      lock/hail, the flyby lease and the throw tail; the director queue above this step
  //      still outranks it. The mirror publishes global maw/core/ball points: the subject is
  //      the disc enclosing mouth+clump while holding, the led ball while it flies (only the
  //      ball the last live hold launched), and the remembered disc through the release
  //      window after the beam drops.
  const gyre = state.gyreSnare;
  if (gyre && typeof gyre === 'object') {
    const gyreLive = (gyre.phase === 'beaming' || gyre.phase === 'holding')
      && Number.isFinite(gyre.maw?.x) && Number.isFinite(gyre.maw?.z);
    if (gyreLive) {
      const mouthX = gyre.maw.x - frameOriginX;
      const mouthZ = gyre.maw.z - frameOriginZ;
      const mouthR = Math.max(0, finiteOr(gyre.endRadius, 86)) + 10;
      const payload = gyre.coreId != null && Number.isFinite(gyre.corePos?.x) && Number.isFinite(gyre.corePos?.z);
      let subjX = mouthX;
      let subjZ = mouthZ;
      let subjR = mouthR;
      if (payload) {
        const coreX = gyre.corePos.x - frameOriginX;
        const coreZ = gyre.corePos.z - frameOriginZ;
        const coreR = Math.max(0, finiteOr(gyre.clumpRadius, 0)) + 10;
        subjX = (mouthX + coreX) * 0.5;
        subjZ = (mouthZ + coreZ) * 0.5;
        subjR = Math.hypot(coreX - mouthX, coreZ - mouthZ) * 0.5 + Math.max(mouthR, coreR);
        framingState.gyreBallRadius = coreR;
      } else {
        framingState.gyreBallRadius = 0;
      }
      framingState.gyreRemainS = payload ? GYRE_COMPOSITION_RELEASE_S : 0.4;
      framingState.gyreSubjRelX = subjX - playerLocalX;
      framingState.gyreSubjRelZ = subjZ - playerLocalZ;
      framingState.gyreSubjRadius = subjR;
      framingState.gyreCoreId = payload ? gyre.coreId : null;
      out.active = true;
      out.gyre = true;
      out.x = subjX;
      out.z = subjZ;
      out.radius = subjR;
      out.blend = 1;
      out.targetId = null;
      return out;
    }
    // Any non-live phase: 'launching' lasts only the windup+burst ticks while the ball flies
    // on in 'off', so the ball is tracked by its launched id, not by the phase name.
    const bowlBall = framingState.gyreCoreId != null
      && gyre.launchedId === framingState.gyreCoreId
      && Number.isFinite(gyre.ballPos?.x) && Number.isFinite(gyre.ballPos?.z);
    if (bowlBall) {
      framingState.gyreRemainS = Math.max(0, finiteOr(framingState.gyreRemainS, 0) - dt);
      const ballX = gyre.ballPos.x - frameOriginX;
      const ballZ = gyre.ballPos.z - frameOriginZ;
      const ballRelX = ballX - playerLocalX;
      const ballRelZ = ballZ - playerLocalZ;
      if (framingState.gyreRemainS > 0 && ballRelX * ballRelX + ballRelZ * ballRelZ <= 700 * 700) {
        // Open ahead of the moving ball so the zoom slew reaches the impact before the ball does.
        let leadX = finiteOr(gyre.ballVx, 0) * 0.3;
        let leadZ = finiteOr(gyre.ballVz, 0) * 0.3;
        const lead = Math.hypot(leadX, leadZ);
        if (lead > 100) { leadX *= 100 / lead; leadZ *= 100 / lead; }
        out.active = true;
        out.gyre = true;
        out.gyreBowl = true;
        out.x = ballX + leadX;
        out.z = ballZ + leadZ;
        out.radius = framingState.gyreBallRadius > 0
          ? framingState.gyreBallRadius
          : Math.max(0, finiteOr(gyre.clumpRadius, 64)) + 10;
        out.blend = 1;
        out.targetId = null;
        return out;
      }
    } else if (finiteOr(framingState.gyreRemainS, 0) > 0) {
      framingState.gyreRemainS = Math.max(0, framingState.gyreRemainS - dt);
      if (framingState.gyreRemainS > 0) {
        out.active = true;
        out.gyre = true;
        out.x = playerLocalX + framingState.gyreSubjRelX;
        out.z = playerLocalZ + framingState.gyreSubjRelZ;
        out.radius = framingState.gyreSubjRadius;
        out.blend = 1;
        out.targetId = null;
        return out;
      }
    }
    if (finiteOr(framingState.gyreRemainS, 0) <= 0) framingState.gyreCoreId = null;
  }

  // 1b0. A whole haul in the air is the throw tail (1d), and the one throw that outranks a lock, a hail
  //      and a flyby lease: what the pilot let go of is the shot. The lock itself stays on.
  if (!targetEntity && framingState.throwIsHaul) {
    out.active = true;
    out.throwTail = true;
    out.haul = true;
    out.x = framingState.throwX - frameOriginX;
    out.z = framingState.throwZ - frameOriginZ;
    out.radius = framingState.throwRadius;
    out.blend = 1;
    out.targetId = framingState.throwTargetId;
    // The view goes home (2) from the place of the burst, not from wherever the core has flown since.
    framingState.lineTailRemainS = lineCfg.releaseTailS;
    framingState.lineLastRelX = out.x - playerLocalX;
    framingState.lineLastRelZ = out.z - playerLocalZ;
    framingState.lineLastRadius = out.radius;
    framingState.lineLastTargetId = null;
    return out;
  }
  // Only a haul leaves a release tail with a place and no body. A lock or a flyby waits for it to end:
  // both hold the pilot nearer the middle, so taking the frame straight from the burst would be a cut.
  const haulGoesHome = framingState.throwTargetId == null && framingState.lineTailRemainS > 0
    && framingState.lineLastTargetId == null;

  // 1b. A held selection (Tab lock) is framed like the Line's far end, within a tighter clamp.
  // No lock held but a hail is live: the hailed contact (player.hailTargetId, the scanner's
  // published mirror) takes the same selection branch — same two-point fit, same hull-size
  // ceiling, same insets — so the conversation holds ship and contact in one shot. A real
  // lock present always wins (lockId ?? hailTargetId); the sigil subject must agree, so the
  // frame releases on the frame the circle does, and clearing the hail falls back through
  // the ordinary zoom-in settle on its own.
  const selCfg = config.selectionFraming;
  const lockId = state.player ? state.player.targetId : null;
  const subjectId = lockId ?? (state.player ? state.player.hailTargetId : null);
  if (!targetEntity && !haulGoesHome && selCfg && selCfg.enabled !== false && state.player && subjectId != null
    && subjectId !== player.id) {
    // Same drop rule as the sigil: the pull releases on the frame the mark does.
    const sel = selectionSigilDrawn(state);
    if (sel && sel.id === subjectId) {
      out.active = true;
      out.latched = false;
      out.selection = true;
      // A hail holds the conversation, not just the lock: while the contact answers (the sigil's
      // own hail verdict) or the hail radial is open on this lock, the frame balances ship and
      // contact instead of weighting the ship (see the lock bias in stepCameraFraming).
      out.hailHold = sel.hailGlyph === true
        || !!(state.ui && state.ui.commsRadialOpen === true);
      out.maxMult = 1; // unused: a lock's ceiling is a minimum hull size, solved in the main step
      out.x = sel.x - frameOriginX;
      out.z = sel.z - frameOriginZ;
      out.radius = Math.max(0, finiteOr(sel.radius, 6));
      out.blend = 1;
      out.targetId = sel.id;
      return out;
    }
  }

  // 1c. Flyby Focus lease (fh2-feel-frame-06): the game's own pointing at a closing contact
  //     (state.player.flybyFocus, granted by src/systems/flybyFocus.js on pass geometry) is one
  //     more subject of this framing — same two-point fit as a lock, at the Line's midpoint
  //     weights, on the flyby spring timing. Priority is Line > telekinesis > lock > flyby: it
  //     never runs while the player holds any of those. A stale lease naming a non-ship hull or a
  //     contact that is neither hostile nor the flagged onboarding trainer fails closed here,
  //     exactly as the sigil and the lease producer read it. The throw tail below keeps its
  //     clock paused under a lease (it only runs when reached) and resumes when the lease ends.
  const flybyCfg = config.flybyFraming;
  const flybyLease = state.player && state.player.flybyFocus;
  if (!targetEntity && !haulGoesHome && flybyLease && flybyLease.active === true && flybyLease.targetId != null
    && flybyLease.targetId !== player.id
    && (!flybyCfg || flybyCfg.enabled !== false)) {
    const leasedEnt = resolveEntityById(state, flybyLease.targetId);
    if (leasedEnt && (leasedEnt.type === 'ship' || leasedEnt.type === 'drone')
      && (isHostileToPlayer(leasedEnt, player.team, state)
        || (leasedEnt.data && leasedEnt.data.onboardingTraining === true
          && leasedEnt.data.trainingFocusEligible === true))) {
      out.active = true;
      out.latched = false;
      out.flyby = true;
      out.x = _presented.x - frameOriginX;
      out.z = _presented.z - frameOriginZ;
      out.radius = Math.max(0, finiteOr(leasedEnt.radius, 6));
      out.blend = 1;
      out.targetId = leasedEnt.id;
      return out;
    }
  }

  // 1d. Throw release (fh2-feel-frame-11): the lead thrown body is the frame's second point
  //     through the Line fit until it lands. A lock above already took the frame (the throw is
  //     aimed at it), so the throw clock only runs here, with no latch, aim or lock held; when
  //     a lock drops mid-flight the tail resumes. Ends at impact (noteThrowImpact), slow flight
  //     or the duration cap, then the ordinary springs settle the frame home.
  const throwCfg = config.throwFraming;
  if (!targetEntity && throwCfg && throwCfg.enabled !== false && framingState.throwTargetId != null) {
    framingState.throwRemainS = Math.max(0, finiteOr(framingState.throwRemainS, 0) - dt);
    const thrown = resolveEntityById(state, framingState.throwTargetId);
    if (thrown) {
      framingState.throwX = _presented.x;
      framingState.throwZ = _presented.z;
      framingState.throwRadius = Math.max(0, finiteOr(thrown.radius, 6));
      framingState.lineShare = loadShareOfPair(player, thrown, lineCfg);
    }
    readLoadSpeed(framingState, thrown, player, dt, worldDt);
    if (framingState.throwRemainS > 0 && !framingState.throwLost
      && (framingState.throwImpacted || thrown && throwBodySpeed(thrown) >= throwCfg.minSpeedWu)) {
      out.active = true;
      out.throwTail = true;
      out.share = framingState.lineShare;
      out.x = framingState.throwX - frameOriginX;
      out.z = framingState.throwZ - frameOriginZ;
      out.radius = framingState.throwRadius;
      out.blend = 1;
      out.targetId = framingState.throwTargetId;
      // The view goes home (2) from here.
      framingState.lineTailRemainS = lineCfg.releaseTailS;
      framingState.lineLastRelX = out.x - playerLocalX;
      framingState.lineLastRelZ = out.z - playerLocalZ;
      framingState.lineLastRadius = out.radius;
      framingState.lineLastTargetId = out.targetId;
      return out;
    }
    endThrowTail(framingState);
  }

  // 2. Brief smooth release tail so wrecking-ball throws glide off the swing instead of snapping.
  if (framingState.lineTailRemainS > 0 && lineCfg.releaseTailS > 0) {
    framingState.lineTailRemainS = Math.max(0, framingState.lineTailRemainS - dt);
    const blend = clamp01(framingState.lineTailRemainS / lineCfg.releaseTailS);
    if (blend > 0.001) {
      const thrown = resolveEntityById(state, framingState.lineLastTargetId);
      if (thrown) {
        framingState.lineLastRelX = (_presented.x - frameOriginX) - playerLocalX;
        framingState.lineLastRelZ = (_presented.z - frameOriginZ) - playerLocalZ;
        framingState.lineLastRadius = Math.max(0, finiteOr(thrown.radius, framingState.lineLastRadius));
      }
      out.active = true;
      out.latched = false;
      // A burst haul goes home from the middle, as it was held.
      out.share = framingState.lineLastTargetId == null ? null : framingState.lineShare;
      out.x = playerLocalX + framingState.lineLastRelX;
      out.z = playerLocalZ + framingState.lineLastRelZ;
      out.radius = framingState.lineLastRadius;
      out.blend = blend;
      out.targetId = framingState.lineLastTargetId;
    } else {
      framingState.lineLastTargetId = null;
    }
  }
  return out;
}

/**
 * Compute one frame of CX-019 critically damped framing (B + C + E + Line frames the swing).
 * Mutates `framingState` in place and returns `framingState.output`.
 */
export function stepCameraFraming(
  framingState,
  state,
  player,
  playerLocalX,
  playerLocalZ,
  view = {},
  dt = 0,
  config = CAMERA_FRAMING_CONFIG,
) {
  const cfg = config || CAMERA_FRAMING_CONFIG;
  const out = framingState.output;
  // A cut uses this same composition solve, including the real target of each
  // spring. Reset also clears momentum, even on a held (zero-dt) reveal.
  const snap = view.snap === true;
  const track = snap ? resetCriticalSpring2D : stepCriticalSpring2D;
  const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
  const px = finiteOr(playerLocalX, 0);
  const pz = finiteOr(playerLocalZ, 0);
  const frameOriginX = finiteOr(view.frameOriginX, 0);
  const frameOriginZ = finiteOr(view.frameOriginZ, 0);
  const baseZoom = Math.max(CAMERA_ZOOM_FLOOR, finiteOr(view.baseZoom, DEFAULT_ZOOM));
  const fov = clamp(finiteOr(view.fov, DEFAULT_FOV), 10, 140);
  const aspect = Math.max(0.25, finiteOr(view.aspect, DEFAULT_ASPECT));
  const tiltDeg = clamp(finiteOr(view.tiltDeg, DEFAULT_TILT_DEG), 5, 89);
  const motionReduced = view.motionReduced === true;

  // Settings-ready options (leadAhead on/off, zoomBand ±%).
  const opts = resolveCameraFramingOptions(state, framingState._options);
  if (view.options && typeof view.options === 'object') {
    if (typeof view.options.leadAhead === 'boolean') opts.leadAhead = view.options.leadAhead;
    if (Number.isFinite(view.options.zoomBand)) opts.zoomBand = clamp(view.options.zoomBand, 0, 0.25);
  }
  const zoomBand = opts.zoomBand;

  // Reference screen span at baseZoom so range/fraction thresholds cannot self-oscillate.
  const baseSpan = groundScreenSpanAtFocus(baseZoom, fov, aspect, tiltDeg, framingState._span);
  const screenW = Math.max(1, baseSpan.screenW);
  const screenH = Math.max(1, baseSpan.screenH);

  const pvx = player && player.vel && Number.isFinite(player.vel.x) ? player.vel.x : 0;
  const pvz = player && player.vel && Number.isFinite(player.vel.z) ? player.vel.z : 0;
  const playerSpeed = Math.hypot(pvx, pvz);
  const playerRadius = Math.max(0, finiteOr(player && player.radius, 6));

  // 1. "The Line frames the swing" — smoothly include both ends of the Line while latched.
  //    Account for 60° tilt foreshortening along Z so both ends sit symmetrically in view.
  const line = resolveLineTargetLocal(
    state, player, px, pz, frameOriginX, frameOriginZ, framingState, step, finiteOr(view.worldDt, step), cfg, framingState._line,
  );
  const haulCfg = cfg.haulFraming;
  const rope = state && state.player && state.player.tether;
  const haulHeld = line.latched && !!rope && rope.active === true && view.ropeZoomCap > 0
    && framingState.haulAboard >= haulCfg.fromCount;
  const haulShot = haulHeld || line.haul;
  const lockFit = line.active && line.selection && !line.tk;
  const flybyFit = line.active && line.flyby === true;
  // The lock's hull-size ceiling is known before the bias, so the bias can be capped by what the
  // ceiling frame can show: the ship never settles further out than lockShipNdcCap from centre.
  const lockCeilingFor = (radius) => {
    // The ceiling is the one readable-hull floor: the smaller hull may not shrink below 28/720 of
    // the short screen side.
    const minR = Math.max(1, Math.min(playerRadius, radius));
    return clamp(readableHullZoomCeiling(minR, fov, aspect), baseZoom, CAMERA_ZOOM_CEILING);
  };
  let lockCeilingZoom = CAMERA_ZOOM_CEILING;
  if (lockFit) lockCeilingZoom = lockCeilingFor(line.radius);
  // The Gyre subject's ceiling is its authored composition cap (640 holding, 840 bowling),
  // not the lock minimum-hull ceiling: the mouth disc is wide and the ball must stay whole.
  const gyreFit = line.active && line.gyre === true;
  const gyreBowl = gyreFit && line.gyreBowl === true;
  const gyreCeilingZoom = gyreBowl ? GYRE_BOWL_COMPOSITION_ZOOM_MAX : GYRE_COMPOSITION_ZOOM_MAX;
  // An ordinary Rope is the latched Line itself, its release tail and a throw it sent: every
  // line subject that is not a lock, a flyby, the Gyre or the telekinesis pointer. view.ropeZoomCap
  // is the only limit on it (0 = none); it is applied everywhere below that can open the frame for
  // it, because the last clamp is the engine ceiling. A haul may open it to SWARM_ZOOM.open, and only
  // while it is what the frame shows. The pilot's own wheel is already in view.ropeZoomCap.
  const ordinaryRope = line.active && !lockFit && !flybyFit && !gyreFit && !line.tk;
  const ropeCap = !(ordinaryRope && view.ropeZoomCap > 0) ? Infinity
    : haulShot ? Math.max(view.ropeZoomCap, SWARM_ZOOM.open) : view.ropeZoomCap;
  // A haul on the Rope is framed for the whole circle it swings through, and its look point rests below
  // the pilot: neither moves with the lap. Where the ceiling cannot show that circle the look point
  // leans to the ball instead, the more the further it falls short, so a Rope wound in or out glides.
  let haulLapZoom = 0;
  let ropeLength = 0;
  if (line.latched) {
    // A fast swing stretches the Rope, all the way round: take it at once and forget it slowly, over
    // more than a lap, so that the picture holds still.
    const restLength = rope?.active === true && rope.targetId === line.targetId ? finiteOr(rope.restLength, 0) : 0;
    // An enemy's line has no length here and is all stretch: none of that is the pilot's own Rope's.
    if (restLength > 0 && framingState.ropeRest === 0) framingState.ropeStretch = 0;
    framingState.ropeRest = restLength;
    framingState.ropeStretch = Math.max(0, Math.hypot(line.x - px, line.z - pz) - restLength,
      framingState.ropeStretch * Math.exp(-step / cfg.lineFraming.stretchFadeS));
    ropeLength = restLength + framingState.ropeStretch;
    if (haulHeld) {
      haulLapZoom = requiredHaulLapZoom(ropeLength + framingState.haulRadius,
        haulCfg.lookDownWu, fov, aspect, tiltDeg, haulCfg.safeNdc);
    }
  } else framingState.ropeStretch = framingState.ropeRest = 0;
  const haulLean = clamp01((haulLapZoom / ropeCap - haulCfg.leanFrom) / (haulCfg.leanFull - haulCfg.leanFrom));
  // A body let go of has the same minimum-hull ceiling (frame-02), in the throw tail and in the
  // fade that ends it: the smaller of the ship and the thrown body may not shrink below the
  // readable size while the shot follows it.
  const letGo = ordinaryRope && !line.latched;
  const ropeCeilingZoom = Math.min(ropeCap, letGo ? lockCeilingFor(line.radius) : baseZoom * line.maxMult);
  // The flyby lease takes the lock's minimum-hull ceiling (frame-02): the smaller of ship and
  // leased contact may not shrink below readable size while the lesson holds the frame.
  let flybyCeilingZoom = CAMERA_ZOOM_CEILING;
  if (flybyFit) flybyCeilingZoom = lockCeilingFor(line.radius);
  // Large subject (boss framing): a lock or latched Line on a boss-sized hull frames the
  // engagement edge, never the whole hull. One clamp on the fitted anchor and radius, before the
  // bias, extent and fit all read the same point — no second path. The telekinesis pointer and
  // the release tail keep their existing anchors. The reference span is the fit's maximum visible
  // half-span (at its zoom ceiling); ground span scales linearly with zoom.
  if (line.active && !line.tk && !haulHeld && (line.latched || lockFit || flybyFit)) {
    const fitMaxZoom = lockFit ? lockCeilingZoom : flybyFit ? flybyCeilingZoom
      : Math.min(ropeCap, baseZoom * Math.max(1, line.maxMult));
    const maxHalfSpan = Math.max(screenW, screenH) * 0.5 * (fitMaxZoom / baseZoom);
    const largeScratch = framingState._large || (framingState._large = { x: 0, z: 0, radius: 0, large: false });
    const clamped = resolveLargeSubjectAnchor(px, pz, line.x, line.z, line.radius, maxHalfSpan, cfg, largeScratch);
    if (clamped.large) {
      line.x = clamped.x;
      line.z = clamped.z;
      line.radius = clamped.radius;
      line.largeSubject = true;
      ropeLength = Math.hypot(line.x - px, line.z - pz);
      if (lockFit) lockCeilingZoom = lockCeilingFor(line.radius);
      if (flybyFit) flybyCeilingZoom = lockCeilingFor(line.radius);
    }
  }
  const lap = line.latched && !haulHeld
    ? solveRopeLap(line.share, ropeLength, line.radius, ropeCeilingZoom, fov, aspect, tiltDeg, cfg) : null;
  // The ordinary throw: the wreck is followed, only as far as it takes to keep it in the picture.
  const throwShot = line.throwTail && !line.haul;
  // Reduced motion keeps that at full pace: a slow look point would lose the wreck.
  const lineSettleS = motionReduced && !throwShot
    ? cfg.springs.lineSettleS * cfg.springs.reducedMotionLineSettleScale : cfg.springs.lineSettleS;
  // The resting look point comes and goes at its own pace, a leaning one keeps up with the ball.
  const haulSettleS = haulCfg.lookSettleS + (lineSettleS - haulCfg.lookSettleS) * haulLean;
  let targetLineBiasX = 0;
  let targetLineBiasZ = 0;
  if (line.active) {
    let ldx = line.x - px;
    let ldz = line.z - pz;
    if (line.tk) {
      // Cap the pointer's pull on the focus (zoom still sees the real pointer).
      const reach = Math.max(screenW, screenH) * cfg.telekinesisFraming.reachScreens;
      const rd = Math.hypot(ldx, ldz);
      if (rd > reach && rd > 1e-6) { ldx *= reach / rd; ldz *= reach / rd; }
    }
    // A lock holds a ship-weighted two-fighter frame; the Line keeps its midpoint weights.
    // A hail hold is a conversation: ship and contact share the frame on the Line's midpoint
    // weights (the hail verdict and the open radial arrive through resolveLineTargetLocal).
    const lockScale = lockFit && line.hailHold ? 1
      : lockFit ? (1 - cfg.selectionFraming.shipWeight) / cfg.lineFraming.midpointWeight : 1;
    // A pair on the Rope, or just off it, balances on the load's share of the weight. So does its picture.
    const pivot = lap ? lap.share : !haulHeld && line.share;
    const wx = pivot ? pivot * line.blend : cfg.lineFraming.midpointWeight * lockScale * line.blend;
    const wz = pivot ? wx
      : (ldz < 0 ? cfg.lineFraming.southZWeight : cfg.lineFraming.northZWeight) * lockScale * line.blend;
    targetLineBiasX = ldx * wx;
    targetLineBiasZ = ldz * wz;
    if (line.latched || (line.haul && !framingState.throwBurst)) {
      // The look point trails a moving target by its spring's own lag, so aim that far ahead of the
      // load: the picture then keeps level with it, with reduced motion too.
      const lagS = 2 * (haulHeld ? haulSettleS : lineSettleS) / CRITICAL_SETTLE_90;
      targetLineBiasX += framingState.loadVelX * lagS * wx;
      targetLineBiasZ += framingState.loadVelZ * lagS * wz;
    }
    if (lap) targetLineBiasZ -= lap.lookDown;
    if (lap && lap.zoom > ropeCeilingZoom && ordinaryRope && !line.largeSubject) {
      // A long tow can fit across the glass even when its entire orbit cannot.
      // Aim the existing spring just far enough to keep the load's outer rim.
      // Use the settled zoom so the catch doesn't chase a moving scale. The pilot
      // clamp below still wins if the two bodies simply cannot fit together.
      const held = clampFocusToCentralView(px + targetLineBiasX, pz + targetLineBiasZ,
        line.x, line.z, ropeCeilingZoom, fov, aspect, tiltDeg, cfg, framingState._clamp,
        cfg.lineFraming.loadNdc, line.radius);
      targetLineBiasX = held.x - px;
      targetLineBiasZ = held.z - pz;
    }
    if (throwShot) {
      // Slide on from the balance point towards the wreck, no further than it takes to show it.
      const zoom = framingState.zoomSpring.value;
      const aheadS = 2 * lineSettleS / CRITICAL_SETTLE_90;
      const held = clampFocusToCentralView(px + targetLineBiasX, pz + targetLineBiasZ,
        line.x + framingState.loadVelX * aheadS, line.z + framingState.loadVelZ * aheadS,
        zoom, fov, aspect, tiltDeg, cfg, framingState._clamp, cfg.lineFraming.loadNdc);
      const shown = clampFocusToCentralView(held.x, held.z, px, pz, zoom, fov, aspect, tiltDeg, cfg, framingState._clamp);
      targetLineBiasX = shown.x - px;
      targetLineBiasZ = shown.z - pz;
    } else if (ordinaryRope) {
      // The frame stops opening while a thrown body flies on. Hold the full pull to what the widest
      // frame can show, then fade it: an unbounded pull winds the spring up behind the pilot clamp,
      // so the picture sits still through the release tail and then rushes back when the tail ends.
      const shown = clampFocusToCentralView(
        px + targetLineBiasX / line.blend, pz + targetLineBiasZ / line.blend, px, pz,
        ropeCeilingZoom, fov, aspect, tiltDeg, cfg, framingState._clamp,
      );
      targetLineBiasX = (shown.x - px) * line.blend;
      targetLineBiasZ = (shown.z - pz) * line.blend;
    }
    if (haulHeld) {
      targetLineBiasX *= haulLean;
      targetLineBiasZ = targetLineBiasZ * haulLean - haulCfg.lookDownWu * (1 - haulLean);
    }
    if (lockFit) {
      // Clamp before the spring so it never winds up past what is shown (no pump when the Line
      // takes the frame); the target may leave the frame, the off-frame marker shows it.
      const zoomRatio = lockCeilingZoom / baseZoom;
      const capX = cfg.selectionFraming.shipNdcCap * 0.5 * screenW * zoomRatio;
      const capZ = cfg.selectionFraming.shipNdcCap * 0.5 * screenH * zoomRatio;
      targetLineBiasX = clamp(targetLineBiasX, -capX, capX);
      targetLineBiasZ = clamp(targetLineBiasZ, -capZ, capZ);
    }
  }
  // Telekinesis aim eases out and back on the wall clock; the return is the fast one.
  const tkCfgS = cfg.telekinesisFraming;
  if (line.tk) framingState.tkReturnRemainS = tkCfgS.returnHoldS;
  else if (framingState.tkReturnRemainS > 0) framingState.tkReturnRemainS = Math.max(0, framingState.tkReturnRemainS - step);
  const tkReturning = !line.tk && framingState.tkReturnRemainS > 0;
  // Flyby lease timing (fh2-feel-frame-06): its own glide in (settleS) and ease home (returnS)
  // after the lease ends, mirroring the telekinesis return hold above.
  const flybyCfgS = cfg.flybyFraming || { settleS: 0.45, returnS: 0.6 };
  if (flybyFit) framingState.flybyReturnRemainS = Math.max(0, finiteOr(flybyCfgS.returnS, 0.6));
  else if (framingState.flybyReturnRemainS > 0) framingState.flybyReturnRemainS = Math.max(0, framingState.flybyReturnRemainS - step);
  const flybyReturning = !flybyFit && framingState.flybyReturnRemainS > 0;
  // The resting look point goes back at its own pace too, but never once the haul flies.
  if (haulHeld) framingState.haulLookRemainS = haulCfg.lookSettleS * (1 - haulLean);
  else framingState.haulLookRemainS = line.haul ? 0 : Math.max(0, framingState.haulLookRemainS - step);
  track(
    framingState.lineSpring,
    targetLineBiasX,
    targetLineBiasZ,
    tkReturning ? tkCfgS.returnSettleS
      : flybyFit ? Math.max(1e-3, finiteOr(flybyCfgS.settleS, 0.45))
      : flybyReturning ? Math.max(1e-3, finiteOr(flybyCfgS.returnS, 0.6))
      : haulHeld ? haulSettleS
      : framingState.haulLookRemainS > 0 ? haulCfg.lookSettleS
      : lineSettleS,
    step,
    cfg.springs.maxFocusSpeedWu,
  );

  // 2. Approach C: Active threats within 1.2 screens -> weighted centroid bias up to 10% of screen.
  //    Accumulate the centroid in perspective screen-fraction units (from exact tilted NDC) so a
  //    foreshortened southern (-Z) threat near the bottom edge carries honest visual weight against
  //    a deeper northern (+Z) threat.
  const threats = framingState._threats;
  let threatCount = 0;
  let threatWeightSum = 0;
  let threatSumScreenX = 0;
  let threatSumScreenZ = 0;
  let threatSumDx = 0;
  let threatSumDz = 0;
  let imminentCount = 0;

  const flyby = state && state.player && state.player.flybyFocus;
  const leasedId = flyby && flyby.active === true && flyby.targetId != null ? flyby.targetId : null;
  const rangeScreens = cfg.threatBias.rangeScreens;
  const maxConsidered = Math.min(cfg.threatBias.maxThreatsConsidered, threats.length);
  const threatProj = framingState._proj;
  // Group-fit inputs collected in this same scan (fh2-feel-frame-07): hostiles inside the
  // legacy 600 WU compose range and attackers
  // inside GROUP_FIT_RANGE_WU (actively shooting at the player, or the flyby lease contact —
  // the lease promotion the legacy composition kept for this move). The scan previously
  // skipped everything past 1.2 screens before the hostility read; the 600 WU disc is the
  // wider gate that replaces it, still a cheap distance prefilter for the quiet majority.
  const groupAttackers = framingState._groupAttackers;
  let groupAttackerCount = 0;
  let nearestAttackerD2 = Infinity;
  let nearestAttackerX = px;
  let nearestAttackerZ = pz;
  let nearestRadius = playerRadius;
  const hostileRadii = framingState._hostileRadii;
  let hostileRadiusCount = 0;

  if (state && player && player.pos) {
    for (const ent of threatCandidates(state)) {
      if (ent === player || !ent || ent.alive === false || !ent.pos) continue;
      if (ent.type !== 'ship' && ent.type !== 'drone') continue;
      if (ent.hull != null && ent.hull <= 0) continue;
      if (!Number.isFinite(ent.pos.x) || !Number.isFinite(ent.pos.z)) continue;

      const tx = ent.pos.x - frameOriginX;
      const tz = ent.pos.z - frameOriginZ;
      const dx = tx - px;
      const dz = tz - pz;
      const sx = dx / screenW;
      const sz = dz / screenH;
      const screenDist = Math.hypot(sx, sz);
      const dist2Wu = dx * dx + dz * dz;
      const inThreatRange = screenDist <= rangeScreens;
      const inNearbyRange = dist2Wu < 600 * 600;
      if (!inThreatRange && !inNearbyRange) continue;
      if (!isHostileToPlayer(ent, player.team, state)) continue;
      hostileRadii[hostileRadiusCount++] = Math.max(0, finiteOr(ent.radius, 6));

      const combat = ent.data && ent.data.combat;
      const locked = !!(combat && (combat.targetId === player.id || combat.lockTarget === player.id))
        && !entityWeaponBlocked(state, ent);
      const leased = leasedId != null && ent.id === leasedId;
      const evx = ent.vel && Number.isFinite(ent.vel.x) ? ent.vel.x : 0;
      const evz = ent.vel && Number.isFinite(ent.vel.z) ? ent.vel.z : 0;
      const dist = Math.hypot(dx, dz);
      const closing = dist > 1e-3 ? -((dx * (evx - pvx) + dz * (evz - pvz)) / dist) : 0;
      const radius = Math.max(0, finiteOr(ent.radius, 6));
      const etaS = closing > 12 ? Math.max(0, dist - radius - playerRadius) / closing : Infinity;
      const intentFire = !!(ent.data && ent.data.intent && ent.data.intent.fire && locked);
      const imminent = intentFire || leased || locked || etaS <= cfg.threatBias.imminentTimeS;

      // imminentThreatCount stays the in-range threat-pool count (the legacy active-threat
      // gate reads "outside the imminent set" as exactly a far attacker like this one).
      if (imminent && inThreatRange) imminentCount++;

      // Group-fit membership: an attacker is locked on the player with a working weapon, or
      // is the flyby-lease contact (the same promotion the legacy composition applied).
      if ((locked || leased) && dist2Wu <= GROUP_FIT_RANGE_WU * GROUP_FIT_RANGE_WU) {
        let slot = groupAttackers[groupAttackerCount++];
        if (!slot) {
          slot = { id: null, x: 0, z: 0, radius: 0, locked: false };
          groupAttackers[groupAttackerCount - 1] = slot;
        }
        slot.id = ent.id;
        slot.locked = locked;
        slot.x = tx;
        slot.z = tz;
        slot.radius = radius;
        if (dist2Wu < nearestAttackerD2) {
          nearestAttackerD2 = dist2Wu;
          nearestAttackerX = tx;
          nearestAttackerZ = tz;
          nearestRadius = radius;
        }
      }
      if (!inThreatRange) continue;

      // Perspective-aware screen-fraction offset and edge urgency: world +X maps to -ndcX,
      // world +Z maps to +ndcY, and NDC ±1 is ±0.5 screens from center.
      projectGroundPointNdc(tx, tz, px, pz, baseZoom, fov, aspect, tiltDeg, threatProj);
      const validProj = threatProj.depth > 1 && Number.isFinite(threatProj.ndcX) && Number.isFinite(threatProj.ndcY);
      const perspScreenX = validProj ? clamp(-threatProj.ndcX * 0.5, -1.5, 1.5) : sx;
      const perspScreenZ = validProj ? clamp(threatProj.ndcY * 0.5, -1.5, 1.5) : sz;
      const ndcStress = validProj ? Math.max(Math.abs(threatProj.ndcX), Math.abs(threatProj.ndcY)) : 0;
      const edgeUrgency = ndcStress > 0.65
        ? 1 + Math.min(1, (ndcStress - 0.65) / 0.55) * cfg.threatBias.edgeUrgencyBoost
        : 1;

      const baseWeight = imminent
        ? cfg.threatBias.imminentWeight
        : (locked ? cfg.threatBias.activeWeight : cfg.threatBias.ambientWeight);
      const proximityBoost = 1 / (0.35 + screenDist);
      const w = baseWeight * proximityBoost * edgeUrgency;
      threatWeightSum += w;
      threatSumScreenX += perspScreenX * w;
      threatSumScreenZ += perspScreenZ * w;
      threatSumDx += dx * w;
      threatSumDz += dz * w;

      if (threatCount < maxConsidered) {
        const slot = threats[threatCount++];
        slot.x = tx;
        slot.z = tz;
        slot.radius = radius;
        slot.imminent = imminent;
      }
    }
  }

  // The crowd joins the same centroid as one more subject, before the cap, so it can never drown the rest.
  // The bearing the velocity lead reads stays the ships' own: a surrounding crowd has its mass almost on the
  // pilot, and the direction of so short a vector swings freely.
  const shipSumDx = threatSumDx, shipSumDz = threatSumDz, shipWeightSum = threatWeightSum;
  const crowdCfg = cfg.threatBias.crowd;
  const crowd = stepCrowdFraming(framingState, state && state.render && state.render.lightCrowd, step, snap, crowdCfg);
  if (crowd && !haulShot) {
    const share = crowd.mass / (crowd.mass + crowdCfg.halfMass);
    projectGroundPointNdc(px + crowd.x, pz + crowd.z, px, pz, baseZoom, fov, aspect, tiltDeg, threatProj);
    if (threatProj.depth > 1 && Number.isFinite(threatProj.ndcX) && Number.isFinite(threatProj.ndcY)) {
      const sx = clamp(-threatProj.ndcX * 0.5, -1.5, 1.5);
      const sz = clamp(threatProj.ndcY * 0.5, -1.5, 1.5);
      const w = crowdCfg.weight * share / (0.35 + Math.hypot(crowd.x / screenW, crowd.z / screenH));
      // The pull itself is scaled by the share too: a lone mite alone must not pull like a fleet.
      threatWeightSum += w;
      threatSumScreenX += sx * share * w;
      threatSumScreenZ += sz * share * w;
      threatSumDx += crowd.x * share * w;
      threatSumDz += crowd.z * share * w;
    }
  }

  let targetThreatBiasX = 0;
  let targetThreatBiasZ = 0;
  let centroidDirX = 0;
  let centroidDirZ = 0;
  let hasCentroidDir = false;
  // A haul needs nearly all of the glass, so its shot leaves no room for the threat pull or the lead.
  if (threatWeightSum > 0 && !haulShot) {
    const cx = shipWeightSum > 0 ? shipSumDx / shipWeightSum : 0;
    const cz = shipWeightSum > 0 ? shipSumDz / shipWeightSum : 0;
    const cLen = Math.hypot(cx, cz);
    if (cLen > 1e-3) {
      centroidDirX = cx / cLen;
      centroidDirZ = cz / cLen;
      hasCentroidDir = true;
    }
    let bsx = (threatSumScreenX / threatWeightSum) * cfg.threatBias.centroidGain;
    let bsz = (threatSumScreenZ / threatWeightSum) * cfg.threatBias.centroidGain;
    const mag = Math.hypot(bsx, bsz);
    const cap = cfg.threatBias.maxScreenFraction;
    if (mag > cap && mag > 1e-9) {
      const s = cap / mag;
      bsx *= s;
      bsz *= s;
    }
    const lineThreatScale = line.latched ? cfg.lineFraming.threatBiasScaleWhileLatched : 1;
    const mrThreatScale = (motionReduced && imminentCount === 0) ? cfg.threatBias.reducedMotionScale : 1;
    targetThreatBiasX = bsx * screenW * lineThreatScale * mrThreatScale;
    targetThreatBiasZ = bsz * screenH * lineThreatScale * mrThreatScale;
  }
  track(
    framingState.threatSpring,
    targetThreatBiasX,
    targetThreatBiasZ,
    cfg.springs.threatSettleS,
    step,
    cfg.springs.maxFocusSpeedWu,
  );

  // 2b. Group fit (fh2-feel-frame-07): the pack widening the legacy chase backstop used to
  //     own. Members are this scan's attackers inside GROUP_FIT_RANGE_WU plus per-member
  //     sticky holds (0.8 s) so a juggled targetId cannot pump the frame — the same hold
  //     semantics the deleted chase composition ran. Priority is absolute: any Line subject
  //     (latched swing, telekinesis aim, live Gyre snare, held lock/hail, flyby lease,
  //     throw tail) owns the frame and group fit stands down entirely; the director queue in
  //     camera.js sits above this whole step and overrides it when it owns the picture.
  //     The fit widens past the ordinary band when it needs more than the band ceiling AND
  //     (the fight extent is still past the frame at that ceiling — two armed ships closing
  //     on opposite flanks count here, whatever the pack size — or an active attacker sits
  //     outside the imminent set, whose hull the threat pool never sees). Entry/exit glide
  //     through groupSpring + the zoom spring below.
  const currentAttackerCount = groupAttackerCount;
  const groupFitOut = framingState._groupFit;
  groupFitOut.active = false;
  groupFitOut.memberCount = 0;
  groupFitOut.minZoom = 0;
  let groupGatePass = false;
  if (currentAttackerCount > 0 || framingState.groupHolds.size > 0) {
    const holds = framingState.groupHolds;
    for (const [holdId, holdRemain] of holds) {
      const next = holdRemain - step;
      if (next <= 0) holds.delete(holdId);
      else holds.set(holdId, next);
    }
    for (let i = 0; i < currentAttackerCount; i++) {
      // A lease ends once and for all: held on here, its contact would take the frame it just gave back.
      if (groupAttackers[i].locked) holds.set(groupAttackers[i].id, GROUP_MEMBER_STICK_S);
    }
    const work = framingState._groupWork;
    work.length = 0;
    for (let i = 0; i < currentAttackerCount; i++) work.push(groupAttackers[i]);
    let poolCount = currentAttackerCount;
    for (const holdId of holds.keys()) {
      let isCurrent = false;
      for (let i = 0; i < currentAttackerCount; i++) {
        if (groupAttackers[i].id === holdId) { isCurrent = true; break; }
      }
      if (isCurrent) continue;
      const held = state && state.entities && typeof state.entities.get === 'function'
        ? state.entities.get(holdId) : null;
      if (!held || held === player || held.alive === false || held.hull <= 0 || !held.pos
        || (held.type !== 'ship' && held.type !== 'drone')
        || !isHostileToPlayer(held, player.team, state)) {
        holds.delete(holdId);
        continue;
      }
      const hx = held.pos.x - frameOriginX;
      const hz = held.pos.z - frameOriginZ;
      const hdx = hx - px;
      const hdz = hz - pz;
      if (hdx * hdx + hdz * hdz > GROUP_FIT_RANGE_WU * GROUP_FIT_RANGE_WU) continue;
      let slot = groupAttackers[poolCount++];
      if (!slot) {
        slot = { id: null, x: 0, z: 0, radius: 0, locked: false };
        groupAttackers[poolCount - 1] = slot;
      }
      slot.id = holdId;
      slot.x = hx;
      slot.z = hz;
      slot.radius = Math.max(0, finiteOr(held.radius, 4));
      work.push(slot);
    }
    const hasNearestAttacker = nearestAttackerD2 < Infinity;
    if (!line.active && work.length > 0) {
      const groupTanHalf = Math.tan((fov * Math.PI / 180) * 0.5);
      // Single-attacker seed = the legacy pair midpoint (player + nearest attacker) / 2.
      const seedX = hasNearestAttacker ? px + (nearestAttackerX - px) * 0.5 : px;
      const seedZ = hasNearestAttacker ? pz + (nearestAttackerZ - pz) * 0.5 : pz;
      // Pair seed: the legacy solver's minZoomSeed was its active-pair containment floor
      // (0.55 safe NDC, fit at both the pair midpoint and the player, capped at the
      // manual ceiling) — a lone far attacker must widen to that floor, not merely to the
      // looser 0.95 group fit. Ported from extendCompositionMinZoom.
      let pairSeed = 0;
      const groupCap = clamp(finiteOr(view.groupFitZoomCap, GROUP_FIT_RANGE_WU), CAMERA_ZOOM_FLOOR, GROUP_FIT_RANGE_WU);
      if (hasNearestAttacker) {
        const tiltRad = tiltDeg * Math.PI / 180;
        const sinT = Math.sin(tiltRad), cosT = Math.cos(tiltRad);
        const pairNeed = (ix, iz, ir, fx, fz) => {
          const dxa = Math.abs(ix - fx);
          const dza = Math.abs(iz - fz);
          return Math.max(
            cosT * dza + ir + (dxa + ir) / (groupTanHalf * aspect * 0.55),
            cosT * dza + ir + (sinT * dza + ir) / (groupTanHalf * 0.55),
          );
        };
        let need = pairNeed(px, pz, playerRadius, seedX, seedZ);
        need = Math.max(need, pairNeed(nearestAttackerX, nearestAttackerZ, nearestRadius, seedX, seedZ));
        need = Math.max(need, pairNeed(px, pz, playerRadius, px, pz));
        need = Math.max(need, pairNeed(nearestAttackerX, nearestAttackerZ, nearestRadius, px, pz));
        pairSeed = Math.min(CAMERA_ZOOM_CEILING, groupCap, need);
      }
      resolveGroupFit({
        playerX: px, playerZ: pz, playerRadius,
        members: work,
        seedX, seedZ, groupBaseX: px, groupBaseZ: pz,
        minZoomSeed: pairSeed,
        hasActiveAttacker: currentAttackerCount > 0,
        zoomCap: clamp(finiteOr(view.groupFitZoomCap, GROUP_FIT_RANGE_WU), CAMERA_ZOOM_FLOOR, GROUP_FIT_RANGE_WU),
        tanHalf: groupTanHalf, aspect, tiltRad: tiltDeg * Math.PI / 180,
      }, groupFitOut);
      if (groupFitOut.active && groupFitOut.minZoom > baseZoom * (1 + zoomBand)) {
        // Provisional group-roster extent at the band-ceiling frame, player-centred (the legacy
        // gate read the extent at the biased focus; player-centred is the conservative
        // superset and is what the extent step below recomputes for output). The roster is
        // `work` — current attackers plus sticky holds — not the smaller threat pool: a
        // wide flanker past 1.2 screens is a member here even when a close attacker's
        // imminence would otherwise reject the fit. Past the frame
        // even at the widest ordinary zoom is the line the group fit exists to hold: inside
        // it, the band zoom already frames the pack and the fit stands down.
        let provMaxAbs = 0;
        const provProj = framingState._proj;
        const provInclude = (ax, az, ar) => {
          projectGroundPointNdc(ax, az, px, pz, baseZoom * (1 + zoomBand), fov, aspect, tiltDeg, provProj);
          if (!(provProj.depth > 1)) return;
          const rNX = ar / (provProj.depth * groupTanHalf * aspect);
          const rNY = ar / (provProj.depth * groupTanHalf);
          const edge = Math.max(
            Math.abs(provProj.ndcX - rNX), Math.abs(provProj.ndcX + rNX),
            Math.abs(provProj.ndcY - rNY), Math.abs(provProj.ndcY + rNY));
          if (edge > provMaxAbs) provMaxAbs = edge;
        };
        provInclude(px, pz, playerRadius);
        for (let i = 0; i < work.length; i++) provInclude(work[i].x, work[i].z, work[i].radius);
        groupGatePass = provMaxAbs > 1
          || (currentAttackerCount > 0 && imminentCount === 0);
      }
    }
  }
  // A large hull can spend the outer glass. Locks, special shots and the haul keep
  // their own composition. Compact the scratch roster in place before fitting.
  const bosses = swarmBossBodies(state, framingState._bosses);
  const range = framingState.bossInRange ? 480 : 420;
  let count = 0;
  for (const boss of bosses) {
    if (!boss.pos) continue;
    const dx = boss.pos.x - frameOriginX - px;
    const dz = boss.pos.z - frameOriginZ - pz;
    if (dx * dx + dz * dz <= range * range) bosses[count++] = boss;
  }
  bosses.length = count;
  framingState.bossInRange = count > 0;
  const bossFit = count > 0 && !view.racing && !haulShot && (!line.active || ordinaryRope);
  if (bossFit) {
    const bodies = count + 1 + Number(ordinaryRope);
    let left = Infinity, right = -Infinity, top = -Infinity, bottom = Infinity;
    const cap = Math.max(baseZoom, clamp(finiteOr(view.groupFitZoomCap, SWARM_ZOOM.open),
      CAMERA_ZOOM_FLOOR, SWARM_ZOOM.open));
    let lo = Math.min(SWARM_ZOOM.near, cap), hi = cap;
    const tanHalf = Math.tan(fov * Math.PI / 360);
    const focus = framingState._clamp;
    const proj = framingState._proj;
    // First pass finds the box. Try the floor, then bisect ten times and
    // recompute the clamped focus at the winning distance (cap if none fit).
    for (let pass = -1; pass <= 11; pass++) {
      const distance = pass === 0 ? lo : pass === 11 ? hi : (lo + hi) / 2;
      if (pass >= 0) clampFocusToCentralView((left + right) / 2, (top + bottom) / 2,
        px, pz, distance, fov, aspect, tiltDeg, cfg, focus);
      if (pass === 11) break;
      let fits = true;
      for (let i = 0; i < bodies; i++) {
        const boss = bosses[i];
        const x = boss ? boss.pos.x - frameOriginX : i === count ? px : line.x;
        const z = boss ? boss.pos.z - frameOriginZ : i === count ? pz : line.z;
        const r = boss ? boss.radius : i === count ? playerRadius : line.radius;
        if (pass < 0) {
          left = Math.min(left, x - r);
          right = Math.max(right, x + r);
          top = Math.max(top, z + r);
          bottom = Math.min(bottom, z - r);
          continue;
        }
        projectGroundPointNdc(x, z, focus.x, focus.z, distance, fov, aspect, tiltDeg, proj);
        const radiusY = r / (proj.depth * tanHalf);
        if (proj.depth <= 1 || Math.abs(proj.ndcX) + radiusY / aspect > .95
            || Math.abs(proj.ndcY) + radiusY > .95) {
          fits = false;
          break;
        }
        // At the lower edge, the near rim projects closer than the centre-depth
        // radius estimate. Check the actual ground point too.
        if (z < focus.z) {
          projectGroundPointNdc(x, z - r, focus.x, focus.z, distance, fov, aspect, tiltDeg, proj);
          if (proj.depth <= 1 || Math.abs(proj.ndcY) > .95) {
            fits = false;
            break;
          }
        }
      }
      if (pass < 0) continue;
      if (fits) hi = distance;
      else lo = distance;
      if (hi === lo) break;
    }
    groupFitOut.focusX = focus.x;
    groupFitOut.focusZ = focus.z;
    groupFitOut.minZoom = hi;
    groupFitOut.memberCount = bodies;
    groupFitOut.active = groupGatePass = true;
  }
  track(
    framingState.groupSpring,
    groupGatePass ? groupFitOut.focusX - px : 0,
    groupGatePass ? groupFitOut.focusZ - pz : 0,
    cfg.springs.zoomOutSettleS,
    step,
    cfg.springs.maxFocusSpeedWu,
  );

  // 3. Approach B: a small velocity lead-ahead in the travel direction.
  let targetLeadX = 0;
  let targetLeadZ = 0;
  const presentedSpeed = playerSpeed * finiteOr(view.worldRate, 1);
  if (opts.leadAhead && !haulShot && presentedSpeed > cfg.velocityLead.minSpeedWu) {
    const governed = player
      ? resolveGovernedCombatSpeed(player, state, player.maxSpeed || 120)
      : 120;
    const dirX = pvx / playerSpeed;
    const dirZ = pvz / playerSpeed;

    // Temper lead when retreating away from active threats so pursuers stay on screen.
    let threatLeadScale = 1;
    if (threatCount > 0 && hasCentroidDir) {
      const alignment = dirX * centroidDirX + dirZ * centroidDirZ; // -1 retreating .. +1 charging
      const t = clamp01((alignment + 1) * 0.5);
      threatLeadScale = cfg.velocityLead.opposingThreatScale
        + (cfg.velocityLead.alignedThreatScale - cfg.velocityLead.opposingThreatScale) * t;
    }
    const lineLeadScale = line.latched || throwShot ? cfg.lineFraming.leadScaleWhileLatched : 1;
    const leadFrac = velocityLeadFraction(presentedSpeed, governed, cfg.velocityLead) * threatLeadScale * lineLeadScale;

    targetLeadX = dirX * leadFrac * screenW;
    targetLeadZ = dirZ * leadFrac * screenH;
  }
  if ((view.passageX || view.passageZ) && opts.leadAhead && !motionReduced
    && !line.active && !groupGatePass && !imminentCount) {
    // At rest frame the fork. As the pilot accelerates let their chosen
    // direction take over, through the same spring as ordinary flight.
    const approach = 1 - clamp01(presentedSpeed / 135);
    targetLeadX += view.passageX * approach;
    targetLeadZ += view.passageZ * approach;
  }
  track(
    framingState.leadSpring,
    targetLeadX,
    targetLeadZ,
    cfg.springs.leadSettleS,
    step,
    cfg.springs.maxFocusSpeedWu,
  );

  // 4. Follow the drawn position. Travel has already carried the spring with
  // the hull, so there is no ramp lag to predict or add to the velocity lead.
  track(
    framingState.playerSpring,
    px,
    pz,
    cfg.springs.followSettleS,
    step,
    cfg.springs.maxFocusSpeedWu,
  );
  // A utility latch tugs once, unlike a swinging payload that needs both ends
  // continuously framed. Never spend either offset inside a pair or pack fit.
  const solo = !motionReduced && !line.active && !groupGatePass;
  const latch = framingState.latch;
  latch.playerX = px;
  latch.playerZ = pz;
  latch.motionReduced = !solo;
  if (snap) {
    // A latch already present on entry is not a fresh impact.
    const spring = framingState.latchSpring;
    spring.x = spring.z = spring.targetX = spring.targetZ = spring.hold = 0;
    spring.wasLatched = latch.latched && latch.heavy && solo;
  }
  const tug = stepLatchSpring(framingState.latchSpring, latch, finiteOr(view.worldDt, step));
  const pull = solo ? Math.min(1, 0.05 * screenH / Math.max(1, Math.hypot(tug.x, tug.z))) : 0;
  // A passing group fit owns the focus outright (the legacy override replaced the biased
  // focus with player + pack bias): player anchor + group spring only, no lead/threat pull.
  const rawFocusX = groupGatePass
    ? framingState.playerSpring.x + framingState.groupSpring.x
    : framingState.playerSpring.x + framingState.leadSpring.x + framingState.threatSpring.x + framingState.lineSpring.x
      + tug.x * pull;
  const rawFocusZ = groupGatePass
    ? framingState.playerSpring.z + framingState.groupSpring.z
    : framingState.playerSpring.z + framingState.leadSpring.z + framingState.threatSpring.z + framingState.lineSpring.z
      + tug.z * pull;
  const clampedTarget = clampFocusToCentralView(
    rawFocusX, rawFocusZ, px, pz, framingState.zoomSpring.value, fov, aspect, tiltDeg, cfg, framingState._clamp,
  );
  // A live Line owns the composition. The ordinary central-player clamp would pull the focus back
  // toward the hull before the zoom has opened, making the containment solve self-defeating; the
  // exact Line fit below keeps the player even safer than that clamp once both ends fit.
  // A flyby fit is solved at the clamped focus, not the raw midpoint: the central-70% clamp will
  // pull the focus back toward the ship at the live zoom, and a fit solved at the midpoint would
  // then crop the leased contact. Solving at the clamped point converges to the fixed point where
  // the ship sits at the clamp boundary and both ends fit. (A latched Line is
  // solved at the raw focus; the pilot clamp at the end holds it only when the zoom cannot show both ends.)
  const targetFocusX = groupGatePass ? clampedTarget.x : line.active && !flybyFit ? rawFocusX : clampedTarget.x;
  const targetFocusZ = groupGatePass ? clampedTarget.z : line.active && !flybyFit ? rawFocusZ : clampedTarget.z;

  // The pack fit drops the lead, threat and Line pulls and every other shot drops the pack's, so the
  // focus cuts when one takes over from the other. From close up, with no director shot easing a
  // catch, that cut crosses a fifth of the glass: carry the step in the hand-off spring instead.
  if (groupGatePass !== framingState.packOwnsFocus) {
    framingState.packOwnsFocus = groupGatePass;
    // A surge comes on top of it below, so its share of that picture stays out.
    resetCriticalSpring2D(framingState.focusSpring,
      px + framingState.shownRelX - framingState.surge.backX - targetFocusX,
      pz + framingState.shownRelZ - framingState.surge.backZ - targetFocusZ);
    // That step starts from the picture shown, so what was left of the glide is already in it.
    resetCriticalSpring2D(framingState.hullGlide, 0, 0);
  }

  // 5. Approach E: Fight-extent zoom — measure player + active threats + Line target at baseZoom.
  //    Smoothly zoom out over ~0.8 s when fight extent exceeds 80% of the view, clamped within ±zoomBand.
  let minNdcX = Infinity;
  let maxNdcX = -Infinity;
  let minNdcY = Infinity;
  let maxNdcY = -Infinity;
  let maxAbsNdc = 0;

  const tanHalf = Math.tan((fov * Math.PI / 180) * 0.5);
  const proj = framingState._proj;

  const includeActorInExtent = (ax, az, ar) => {
    projectGroundPointNdc(ax, az, targetFocusX, targetFocusZ, baseZoom, fov, aspect, tiltDeg, proj);
    if (!(proj.depth > 1)) return;
    const rNdcX = ar / (proj.depth * tanHalf * aspect);
    const rNdcY = ar / (proj.depth * tanHalf);
    const loX = proj.ndcX - rNdcX;
    const hiX = proj.ndcX + rNdcX;
    const loY = proj.ndcY - rNdcY;
    const hiY = proj.ndcY + rNdcY;
    if (loX < minNdcX) minNdcX = loX;
    if (hiX > maxNdcX) maxNdcX = hiX;
    if (loY < minNdcY) minNdcY = loY;
    if (hiY > maxNdcY) maxNdcY = hiY;
    const absEdge = Math.max(Math.abs(loX), Math.abs(hiX), Math.abs(loY), Math.abs(hiY));
    if (absEdge > maxAbsNdc) maxAbsNdc = absEdge;
  };

  // The whole lap is already in the picture: there the band is for the ships and the crowd around it.
  if (!lap && !throwShot) includeActorInExtent(px, pz, playerRadius);
  if (crowd && !haulShot) {
    // The crowd's edge on each screen side (top, right, bottom, left); screen right is world -X.
    includeActorInExtent(px, pz + crowd.reach[0], 0);
    includeActorInExtent(px - crowd.reach[1], pz, 0);
    includeActorInExtent(px, pz - crowd.reach[2], 0);
    includeActorInExtent(px + crowd.reach[3], pz, 0);
  }
  for (let i = 0; i < threatCount; i++) {
    const t = threats[i];
    includeActorInExtent(t.x, t.z, t.radius);
  }
  if (line.active && !lap && line.share == null) {
    includeActorInExtent(line.x, line.z, line.radius);
  }

  const spanX = Number.isFinite(maxNdcX - minNdcX) ? (maxNdcX - minNdcX) * 0.5 : 0;
  const spanY = Number.isFinite(maxNdcY - minNdcY) ? (maxNdcY - minNdcY) * 0.5 : 0;
  const fightExtent = Math.max(maxAbsNdc, spanX, spanY);

  let zoomMultiplier = 1.0;
  if (zoomBand > 0 && !haulHeld) {
    if (fightExtent > cfg.extentZoom.triggerViewFraction) {
      const desired = fightExtent / Math.max(0.1, cfg.extentZoom.targetViewFraction);
      zoomMultiplier = clamp(desired, 1 - zoomBand, 1 + zoomBand);
    } else if (threatCount === 0 && !line.active && playerSpeed < cfg.extentZoom.idleSpeedCeilingWu) {
      zoomMultiplier = Math.max(1 - zoomBand, 1 - cfg.extentZoom.idleTightenFraction);
    }
  }
  let targetOffFrame = false;
  let haulZoom = 0;
  if (haulHeld) {
    haulZoom = haulLapZoom;
    zoomMultiplier = Math.max(1, Math.min(haulLapZoom, ropeCap) / baseZoom);
  } else if (lap) {
    zoomMultiplier = Math.max(1, zoomMultiplier, Math.min(lap.zoom, ropeCeilingZoom) / baseZoom);
  } else if (throwShot) {
    // The view only opens while the wreck flies, ahead of it by one and a half of the zoom spring's own lag
    // (it starts from rest), and closes once it is over.
    const aheadS = 3 * cfg.throwFraming.zoomOutSettleS / CRITICAL_SETTLE_90;
    zoomMultiplier = Math.min(ropeCeilingZoom, Math.max(framingState.zoomSpring.value,
      zoomToHoldThrow(line, framingState, px, pz, aheadS, fov, aspect, tiltDeg, cfg))) / baseZoom;
    if (zoomToHoldThrow(line, framingState, px, pz, 0, fov, aspect, tiltDeg, cfg) > ropeCeilingZoom) {
      projectGroundPointNdc(line.x, line.z, px + framingState.shownRelX, pz + framingState.shownRelZ,
        framingState.shownZoom, fov, aspect, tiltDeg, proj);
      if (Math.abs(proj.ndcX) > 1 || Math.abs(proj.ndcY) > 1) framingState.throwLost = true;
    }
  } else if (line.active && line.share == null) {
    const lineZoom = requiredLineSwingZoom(
      px, pz, playerRadius, line.x, line.z, line.radius,
      targetFocusX, targetFocusZ, line.haul ? CAMERA_ZOOM_FLOOR : baseZoom, fov, aspect, tiltDeg,
      cfg.lineFraming.safeNdc,
      (lockFit || flybyFit) ? 0 : cfg.lineFraming.arcMarginFraction,
      lockFit ? lockCeilingZoom : flybyFit ? flybyCeilingZoom : gyreFit ? gyreCeilingZoom : ropeCeilingZoom, framingState._lineZoom,
      (lockFit || flybyFit) ? getFrameInsets() : null,
    );
    if (lockFit || flybyFit || gyreFit) targetOffFrame = lineZoom.fitsAtMax === false;
    if (line.haul) haulZoom = lineZoom.zoom;
    zoomMultiplier = Math.max(zoomMultiplier, lineZoom.zoom / baseZoom);
  }
  // Group fit floor (section 2b): the pack fit may exceed the ±band ceiling up to its cap;
  // the zoom spring glides there on the ordinary zoom-out settle and back on zoom-in.
  if (groupGatePass) {
    zoomMultiplier = Math.max(zoomMultiplier, groupFitOut.minZoom / baseZoom);
  }
  // A living hostile close by holds the frame at the Swarm fight distance (swarmNearFloor).
  if (view.nearZoomFloor > 0) zoomMultiplier = Math.max(zoomMultiplier, view.nearZoomFloor / baseZoom);
  const zoomMaxBound = lockFit
    ? Math.max(lockCeilingZoom, baseZoom * (1 + zoomBand))
    : flybyFit
    ? Math.max(flybyCeilingZoom, baseZoom * (1 + zoomBand))
    : gyreFit
    ? Math.max(gyreCeilingZoom, baseZoom * (1 + zoomBand))
    : letGo
    ? Math.min(ropeCap, Math.max(ropeCeilingZoom, baseZoom * (1 + zoomBand)))
    : line.active
    ? Math.min(ropeCap, Math.max(CAMERA_ZOOM_CEILING, baseZoom * line.maxMult))
    : Math.max(CAMERA_ZOOM_CEILING, baseZoom * (1 + zoomBand));
  const fitZoom = clamp(baseZoom * zoomMultiplier, CAMERA_ZOOM_FLOOR,
    groupGatePass ? Math.max(zoomMaxBound, groupFitOut.minZoom) : zoomMaxBound);
  // One spring, one target: the fit, the speed opening and the build view compose BEFORE
  // the spring, under the median hostile's readable-hull ceiling (fh2-x-read-the-enemy-2).
  hostileRadii.length = hostileRadiusCount;
  const medianHostileRadius = hostileRadiusCount > 0 ? medianOf(hostileRadii.sort(ascending)) : 0;
  const targetZoom = composeChaseZoom(
    baseZoom,
    fitZoom,
    finiteOr(view.zoomOpening, 1),
    finiteOr(view.zoomFieldBuild, 1),
    readableHullZoomCeiling(medianHostileRadius, fov, aspect),
  );

  const zoomSettleS = line.tk && targetZoom > framingState.zoomSpring.value
    ? tkCfgS.zoomOutSettleS
    : tkReturning && targetZoom < framingState.zoomSpring.value
    ? tkCfgS.returnSettleS
    : flybyFit && targetZoom > framingState.zoomSpring.value
    ? Math.max(1e-3, finiteOr(flybyCfgS.settleS, 0.45))
    : flybyReturning && targetZoom < framingState.zoomSpring.value
    ? Math.max(1e-3, finiteOr(flybyCfgS.returnS, 0.6))
    : line.selection && targetZoom > framingState.zoomSpring.value
    ? cfg.selectionFraming.zoomOutSettleS
    : line.throwTail && targetZoom > framingState.zoomSpring.value
    ? cfg.throwFraming.zoomOutSettleS
    : targetZoom > framingState.zoomSpring.value
    ? cfg.springs.zoomOutSettleS
    : cfg.springs.zoomInSettleS;
  const liveZoom = snap ? resetCriticalSpring(framingState.zoomSpring, targetZoom).value : stepCriticalSpring(
    framingState.zoomSpring,
    targetZoom,
    zoomSettleS,
    step,
    line.tk || tkReturning ? tkCfgS.maxZoomRateWuPerS
      : (gyreBowl || throwShot) && targetZoom > framingState.zoomSpring.value ? cfg.springs.maxZoomRateWuPerS * 2
      : cfg.springs.maxZoomRateWuPerS,
  );

  // 6. Single-stage critically damped assembly (leadSpring + threatSpring + lineSpring are each
  //    critically damped; focusSpring decays any residual director-handoff offset smoothly to 0
  //    without adding a second cascaded lag stage), then enforce the central-70% hard clamp.
  track(
    framingState.focusSpring,
    0,
    0,
    cfg.springs.handoffSettleS,
    step,
    cfg.springs.maxFocusSpeedWu,
  );
  let rawFinalX = targetFocusX + framingState.focusSpring.x;
  let rawFinalZ = targetFocusZ + framingState.focusSpring.z;
  // The ship surges forward on the glass, so the look point steps back. A haul keeps its own fixed picture.
  const surge = stepSurge(framingState.surge, finiteOr(view.worldDt, step), motionReduced || snap, cfg.surge);
  surge.backX = surge.backZ = 0;
  if ((surge.x || surge.z) && !line.haul) {
    const span = 2 * tanHalf * liveZoom;
    const backX = -surge.x * span;
    const backZ = -surge.z * span / Math.sin(tiltDeg * Math.PI / 180);
    const share = lap || throwShot && !framingState.throwLost
      ? surgeRoomForLoad(line, rawFinalX, rawFinalZ, backX, backZ, liveZoom, fov, aspect, tiltDeg, cfg.surge.loadNdc) : 1;
    rawFinalX += surge.backX = backX * share;
    rawFinalZ += surge.backZ = backZ * share;
  }
  const finalClamp = clampFocusToCentralView(
    rawFinalX,
    rawFinalZ,
    px,
    pz,
    liveZoom,
    fov,
    aspect,
    tiltDeg,
    cfg,
    framingState._clamp,
  );
  // Every subject is clamped: when the zoom cannot show both ends, the pilot is the end that stays.
  out.focusX = finalClamp.x;
  out.focusZ = finalClamp.z;
  out.zoom = liveZoom;
  out.targetZoom = targetZoom;
  out.fitZoom = fitZoom;
  out.leadX = framingState.leadSpring.x;
  out.leadZ = framingState.leadSpring.z;
  out.threatBiasX = framingState.threatSpring.x;
  out.threatBiasZ = framingState.threatSpring.z;
  out.lineBiasX = framingState.lineSpring.x;
  out.lineBiasZ = framingState.lineSpring.z;
  out.activeThreatCount = threatCount;
  out.imminentThreatCount = imminentCount;
  out.lineLatched = line.latched;
  out.lineActive = line.active;
  out.fightExtent = fightExtent;
  out.zoomMultiplier = zoomMultiplier;
  out.clampedToSafeZone = finalClamp.clamped;
  out.targetOffFrame = targetOffFrame;
  out.loadShare = lap ? lap.share : 0; // where the look point rests on a held Rope, 0 when it does not
  out.haulZoom = Math.min(haulZoom, SWARM_ZOOM.open);
  out.lockFit = lockFit;
  out.largeSubject = line.largeSubject === true;
  out.hailHold = lockFit && line.hailHold === true;
  out.throwTailActive = line.throwTail === true;
  out.throwTargetId = line.throwTail ? line.targetId : null;
  out.flybyFit = flybyFit;
  out.flybyTargetId = flybyFit ? line.targetId : null;
  out.gyreFit = gyreFit;
  out.gyreBowl = gyreBowl;
  out.bossFit = bossFit;
  out.groupFit = groupGatePass;
  out.groupFitZoom = groupGatePass ? groupFitOut.minZoom : 0;
  out.medianHostileRadius = medianHostileRadius;
  out.groupFitMemberCount = groupGatePass ? groupFitOut.memberCount : 0;
  out.groupFocusX = groupFitOut.focusX;
  out.groupFocusZ = groupFitOut.focusZ;

  return out;
}
