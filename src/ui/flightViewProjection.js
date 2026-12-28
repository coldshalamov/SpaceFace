// Camera-space HUD geometry. Never infer a chase bearing from fixed world axes: the stern
// view turns with the hull, and perspective divides mirror contacts behind the camera.
import { flightViewYaw } from '../systems/racingSteer.js';
import { getFrameInsets } from '../core/frameInsets.js';

// Project a radius perpendicular to the sight line. A world-X sample instead
// collapses to almost zero when a chase camera looks down that axis.
export function projectHullRim(camera, projections, entity, pos, radius, world, screen) {
  const basis = camera?.matrixWorld?.elements;
  const dx = basis ? basis[0] * radius : radius;
  const dy = basis ? basis[1] * radius : 0;
  const dz = basis ? basis[2] * radius : 0;
  world.x = pos.x + dx;
  world.y = (pos.y || 0) + dy;
  world.z = pos.z + dz;
  return typeof projections === 'function'
    ? projections(world, screen)
    : projections.project(world, screen, entity, dx, dz, dy);
}

export function flightBearingAngle(state, player, target) {
  if (!player?.pos || !target) return null;
  const dx = Number(target.x) - Number(player.pos.x);
  const dz = Number(target.z) - Number(player.pos.z);
  if (!Number.isFinite(dx) || !Number.isFinite(dz) || Math.hypot(dx, dz) < 0.001) return null;
  const yaw = flightViewYaw(state, player);
  const forward = Math.cos(yaw) * dx + Math.sin(yaw) * dz;
  const right = -Math.sin(yaw) * dx + Math.cos(yaw) * dz;
  return Math.atan2(right, forward);
}

export function resolveFlightEdgePlacement(width, height, projected, margin = 34, out = {}) {
  if (!projected || !Number.isFinite(projected.x) || !Number.isFinite(projected.y)) return null;
  const w = Math.max(320, Number(width) || 1280);
  const h = Math.max(240, Number(height) || 720);
  const sign = projected.behind === true ? -1 : 1;
  let dx = (projected.x - w / 2) * sign;
  let dy = (projected.y - h / 2) * sign;
  if (Math.hypot(dx, dy) < 0.001) {
    dx = 0;
    dy = projected.behind === true ? 1 : -1;
  }
  const mx = Math.max(24, w / 2 - margin);
  const my = Math.max(24, h / 2 - margin);
  const tx = Math.abs(dx) > 0.001 ? mx / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 0.001 ? my / Math.abs(dy) : Infinity;
  const t = Math.min(tx, ty);
  out.x = w / 2 + dx * t;
  out.y = h / 2 + dy * t;
  out.edge = tx < ty ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'top' : 'bottom');
  out.angleRad = Math.atan2(dy, dx);
  return out;
}

// A target need not be armed, hostile, or inside scanner range to keep its selected marker.
// Selection already owns whether it is known; this consumes only that selected live entity.
//
// Framing predicts the fit at the end of a camera move. Keep pointing to a ship outside
// today's viewport until it actually arrives. A failed fit still needs an arrow under a
// HUD inset, but cannot hide a lock already in the open part of the picture.
export function resolveSelectedTargetMarker(player, target, projected, width, height, out = {}, targetOffFrame = undefined) {
  if (!player?.pos || !target?.pos || target.alive === false || !projected) return null;
  if (!Number.isFinite(projected.x) || !Number.isFinite(projected.y)) return null;
  const inset = getFrameInsets();
  out.offscreen = projected.onScreen !== true || (targetOffFrame === true && (
    projected.x < inset.left * width || projected.x > (1 - inset.right) * width
    || projected.y < inset.top * height || projected.y > (1 - inset.bottom) * height));
  out.targetOffFrame = out.offscreen;
  if (out.offscreen) {
    if (!resolveFlightEdgePlacement(width, height, projected, 66, out)) return null;
  } else {
    out.x = projected.x;
    out.y = projected.y;
    out.edge = null;
    out.angleRad = 0;
  }
  const dx = target.pos.x - player.pos.x, dz = target.pos.z - player.pos.z;
  const yaw = Number.isFinite(player.rot) ? player.rot : 0;
  const dy = (target.pos.y ?? 0) - (player.pos.y ?? 0);
  // AFT follows the hull's nose even at rest. Bank rolls around that axis.
  const pitch = Number.isFinite(player.pitch) ? player.pitch : 0;
  const forward = dx * Math.cos(yaw) + dz * Math.sin(yaw);
  out.aft = forward * Math.cos(pitch) + dy * Math.sin(pitch) < 0;
  out.distance = dy ? Math.hypot(dx, dy, dz) : Math.hypot(dx, dz);
  return out;
}

/**
 * The lock class the edge arrow wears, in the selection sigil's palette classes: hostile (red),
 * object/cargo (grey), friendly (blue). The selection's own verdict wins first — the sim's
 * chooser stamped player.targetKind ('hostile' Tab lock, 'object' Shift-Tab pick) on the pick,
 * exactly as the sigil reads it — and the contact relation (classifyContact's verdict) answers
 * for a selected body with no stamped kind.
 */
export function resolveTargetEdgeLockClass(targetKind, relation) {
  if (targetKind === 'hostile') return 'hostile';
  if (targetKind === 'object') return 'object';
  if (relation === 'hostile') return 'hostile';
  if (relation === 'friendly' || relation === 'self') return 'friendly';
  return 'object';
}

/**
 * An off-screen target pinned to the bottom edge must sit above the command deck's key row.
 * The generic edge margin (66 px) put the readout and its chevron over the last row of keys and
 * the More key. The reserve scales with the frame so short screens keep their deck too.
 */
export function clampSelectedTargetMarkerY(marker, height) {
  if (!marker || marker.edge !== 'bottom') return marker;
  const h = Math.max(240, Number(height) || 720);
  const reserve = Math.min(200, Math.max(112, h * 0.16));
  marker.y = Math.min(marker.y, h - reserve);
  return marker;
}

// Each synchronous presentation is a fresh namespace for the session, selected
// sample, committed camera and viewport, even on a paused tick or after restore.
// Only scalar copies survive a call. The renderer and readers both lend scratch.
export function createScreenProjectionMemo(initialProjector = null) {
  const fixed = new Map(), live = new Map(), pool = [];
  const scratch = {};
  let projector = initialProjector, state, used = 0, ox, oz;
  function invalidate() {
    fixed.clear();
    live.clear();
    used = 0;
    ox = state?.world?.frameOrigin?.x;
    oz = state?.world?.frameOrigin?.z;
    if (globalThis.window?.innerWidth > 0 && window.innerHeight > 0) {
      frame.width = window.innerWidth;
      frame.height = window.innerHeight;
    }
  }
  function project(point, out = {}, entity = null, dx = 0, dz = 0, dy = 0) {
    if (!projector) return null;
    if (!frame.active || !point) return projector(point, out);
    const origin = state?.world?.frameOrigin;
    if (origin?.x !== ox || origin?.z !== oz) invalidate();
    const { x, z } = point;
    const y = Number.isFinite(point.y) ? point.y : 0;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return projector(point, out);
    // Keep ids typed. A hull usually has only centre and radius samples.
    // Compare the final point too so a refit cannot inherit a previous seat.
    const map = entity ? live : fixed;
    const key = entity ? entity.id : x;
    const generation = entity?.occupantGeneration;
    const head = map.get(key);
    let row = head;
    while (row && (row.x !== x || row.y !== y || row.z !== z || row.generation !== generation
      || row.dx !== dx || row.dy !== dy || row.dz !== dz)) row = row.next;
    if (!row) {
      scratch.x = scratch.y = undefined;
      scratch.behind = false;
      scratch.onScreen = undefined;
      const result = projector(point, scratch);
      row = pool[used] || (pool[used] = {});
      used++;
      row.next = head;
      row.x = x; row.y = y; row.z = z;
      row.generation = generation;
      row.dx = dx; row.dy = dy; row.dz = dz;
      row.valid = !!result;
      row.sx = result?.x; row.sy = result?.y;
      row.onScreen = result?.onScreen; row.behind = result?.behind === true;
      map.set(key, row);
    }
    if (!row.valid) return null;
    out.x = row.sx; out.y = row.sy;
    out.onScreen = row.onScreen; out.behind = row.behind;
    return out;
  }
  const frame = {
    width: 1280, height: 720, active: false, project, invalidate,
    begin(callback, currentState) {
      projector = callback;
      state = currentState;
      frame.active = true;
      invalidate();
    },
    end() { frame.active = false; },
  };
  return frame;
}
