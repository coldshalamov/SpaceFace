// Camera-space HUD geometry. Never infer a chase bearing from fixed world axes: the stern
// view turns with the hull, and perspective divides mirror contacts behind the camera.
import { resolveSteeringView } from '../systems/racingSteer.js';
import { getFrameInsets } from '../core/frameInsets.js';

export function flightBearingAngle(state, player, target) {
  if (!player?.pos || !target) return null;
  const dx = Number(target.x) - Number(player.pos.x);
  const dz = Number(target.z) - Number(player.pos.z);
  if (!Number.isFinite(dx) || !Number.isFinite(dz) || Math.hypot(dx, dz) < 0.001) return null;
  if (resolveSteeringView(state) !== 'racing') return Math.atan2(-dx, dz);
  const m = state?.camera?.obj?.matrixWorld?.elements;
  const yaw = m && Math.hypot(m[8], m[10]) > 1e-8
    ? Math.atan2(-m[10], -m[8]) : (Number.isFinite(player.rot) ? player.rot : 0);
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
  out.aft = dx * Math.cos(yaw) + dz * Math.sin(yaw) < 0;
  out.distance = Math.hypot(dx, dz);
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

// FX-18: one projection per displayed HUD anchor per presented frame.
//
// The flight UI frame (uiRoot.frame → hud.frame and every marker family under it) runs after the
// world draw, so the camera, the display rectangle and the frame origin cannot change inside it.
// Every reader of the same world point in that frame — the lock, its bars, the threat bearing,
// floating words, contact marks, markerCanvas, the pad sight — gets the one answer the renderer
// gave the first reader, copied into its own record. The key is the exact presented world point
// (x, y, z), not the entity id: a reused id with a new hull is a new point and so a new
// projection, a captured impact or a fixed damage source is projected by its own point whatever
// now occupies its old id, and two different samples of one body (sim pose and drawn mesh) are
// never folded together. Entries live for one frame only; a resize, a frame-origin rebase or a
// save restore drops them at once, even mid-frame. Outside an open frame every call passes
// straight through, so event handlers never read a stale frame's answer.
const PROJECTION_SLOTS = 512; // power of two; a crowded Swarm fight projects ~60 distinct points
const PROJECTION_FILL_LIMIT = PROJECTION_SLOTS * 0.7;
const _hashF64 = new Float64Array(1);
const _hashU32 = new Uint32Array(_hashF64.buffer);

function mixCoordinate(h, v) {
  _hashF64[0] = v === 0 ? 0 : v; // -0 and 0 project identically; give them one key
  h = Math.imul(h ^ _hashU32[0], 0x9e3779b1);
  h = Math.imul(h ^ _hashU32[1], 0x85ebca77);
  return h ^ (h >>> 15);
}

function packFlag(value) { return value === true ? 1 : value === false ? 2 : 0; }
function unpackFlag(bits) { return (bits & 3) === 1 ? true : (bits & 3) === 2 ? false : undefined; }

function writeProjection(out, x, y, onScreen, behind) {
  if (out && typeof out === 'object') {
    out.x = x; out.y = y; out.onScreen = onScreen; out.behind = behind;
    return out;
  }
  return { x, y, onScreen, behind };
}

/**
 * @param {{ helpers: object|(() => object), state?: object|(() => object) }} source
 *   `helpers` is read on every call (benches and tests swap helpers.worldToScreen after mount).
 */
export function createFlightProjectionCache(source = {}) {
  const readHelpers = typeof source.helpers === 'function' ? source.helpers : () => source.helpers;
  const readState = typeof source.state === 'function' ? source.state : () => source.state;
  const keyX = new Float64Array(PROJECTION_SLOTS);
  const keyY = new Float64Array(PROJECTION_SLOTS);
  const keyZ = new Float64Array(PROJECTION_SLOTS);
  const valX = new Float64Array(PROJECTION_SLOTS);
  const valY = new Float64Array(PROJECTION_SLOTS);
  // Flags keep each boolean's three states (true, false, absent) so a legacy projector that never
  // reports `behind` or `onScreen` reads back exactly as it answered.
  const valFlags = new Uint8Array(PROJECTION_SLOTS);
  const stamp = new Uint32Array(PROJECTION_SLOTS);
  const scratch = { x: 0, y: 0, onScreen: false, behind: false };
  let epoch = 1;
  let filled = 0;
  let open = false;
  let originSeq = 0;
  const stats = { frames: 0, projections: 0, hits: 0, frameProjections: 0, frameHits: 0 };

  function invalidate() {
    epoch = epoch >= 0xfffffffe ? 1 : epoch + 1;
    if (epoch === 1) stamp.fill(0);
    filled = 0;
  }

  function readOriginSeq() {
    const seq = readState()?.world?.frameOriginSeq;
    return Number.isSafeInteger(seq) ? seq : 0;
  }

  // Returns true when this call opened the frame (the opener closes it); a nested owner
  // (hud.frame under uiRoot.frame) shares the frame its caller already opened.
  function beginFrame() {
    if (open) return false;
    open = true;
    invalidate();
    originSeq = readOriginSeq();
    stats.frames++;
    stats.frameProjections = 0;
    stats.frameHits = 0;
    return true;
  }

  function endFrame() {
    open = false;
    invalidate();
  }

  function worldToScreen(world, out) {
    const helpers = readHelpers();
    if (!helpers || typeof helpers.worldToScreen !== 'function') return null;
    if (!open || !world) return helpers.worldToScreen(world, out);
    const x = Number(world.x), z = Number(world.z);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return helpers.worldToScreen(world, out);
    const y = Number.isFinite(world.y) ? world.y : 0;
    const seq = readOriginSeq();
    if (seq !== originSeq) { originSeq = seq; invalidate(); }
    let slot = mixCoordinate(mixCoordinate(mixCoordinate(0x2545f491, x), y), z) & (PROJECTION_SLOTS - 1);
    while (stamp[slot] === epoch) {
      if (keyX[slot] === x && keyZ[slot] === z && keyY[slot] === y) {
        stats.hits++; stats.frameHits++;
        const flags = valFlags[slot];
        return writeProjection(out, valX[slot], valY[slot], unpackFlag(flags), unpackFlag(flags >> 2));
      }
      slot = (slot + 1) & (PROJECTION_SLOTS - 1);
    }
    stats.projections++; stats.frameProjections++;
    // Project into our own record, then copy out: the renderer and legacy helpers may lend a
    // shared scratch that the next projection overwrites.
    scratch.x = 0; scratch.y = 0; scratch.onScreen = false; scratch.behind = false;
    const r = helpers.worldToScreen(world, scratch);
    if (!r) return r;
    const rx = r.x, ry = r.y, onScreen = r.onScreen, behind = r.behind;
    if (filled < PROJECTION_FILL_LIMIT) {
      keyX[slot] = x; keyY[slot] = y; keyZ[slot] = z;
      valX[slot] = rx; valY[slot] = ry;
      valFlags[slot] = packFlag(onScreen) | (packFlag(behind) << 2);
      stamp[slot] = epoch;
      filled++;
    }
    return writeProjection(out, rx, ry, onScreen, behind);
  }

  // A helpers-shaped view for consumers that take `helpers` (floating words, damage directions):
  // worldToScreen exists exactly when the source projector does, so their guards read the same.
  const helpersView = {
    get worldToScreen() {
      const helpers = readHelpers();
      return helpers && typeof helpers.worldToScreen === 'function' ? worldToScreen : undefined;
    },
  };

  return { worldToScreen, helpers: helpersView, beginFrame, endFrame, invalidate, stats, isOpen: () => open };
}
