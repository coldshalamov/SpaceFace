// Telekinesis (right mouse) presentation. Read-only: it draws what src/data/telekinesis.js and the
// sim's `state.player.telekinesis` say, and never writes sim state.
//
// What the player sees while aiming:
//   - each box is hand-sprayed on the floor of the world, never a ring: a 6 percent cream fill under
//     four spray strokes on the very rectangle the fill covers (one edge, not a fill edge plus a
//     stroke edge). A stroke is a 3 px cream core (0.9 alpha) over a dark under-stroke, with a hashed
//     rough alpha edge and a 6 px overspray falloff; the sizes are nominal 720p pixels (see WU_PER_PX).
//     One cream throughout: box size never recolours the panel. The stroke, fill and brackets are
//     clipped segment by segment to the frame-inset rectangle (`getFrameInsets()`), so the box never
//     runs under the HUD panels, and both batches draw depth-test-off over the crates and the world.
//   - a dimmer panel follows the cursor from the right-press point while right mouse is held.
//   - the box corners wear cream brackets, and the living pointer's hands take hold of the caught bodies
//     (targetReticle.js draws them from `held()`). A plate in orbit still wears opposed surface pads.
//     The catch test is the sim's own (`telekinesisCatches` + `telekinesisEligible`), so what lights
//     up is what flies.
//   - during the left drag: a stick with an arrowhead from the press point to the cursor, and each
//     caught body's straight predicted path (deltaV x 0.5 s) ending in an arrowhead. Bodies that
//     barely move (heavies) read muted grey.
//   - slow time drains the room toward grey and deepens the vignette. The post mask keeps the
//     clipped box fills, player hull, lock and nearest caught bodies in colour.
//   - a box stencils in over 80 ms when it first appears (corner brackets from 1.6x scale and
//     nothing, ease-out, to full), so a press reads as a breath in instead of a pop.
//   - on release each panel flashes and collapses over 120 ms (ease-in) along the throw and onto
//     the bracket square of the bodies it caught (the pointer, when it caught none), then vanishes;
//     accepted bodies carry a short exit edge.
//
// Every stroke is a flat quad of constant world width (a GL line is always one pixel). Both batches
// are built once; nothing allocates per frame and nothing runs while telekinesis is idle.

import { createTransportTracks } from './vfx/actionPrimitives.js';
import * as timeEffects from '../core/timeEffects.js';
import { PACE_CROWD } from '../data/paceCrowd.js';
import { presentedXZ } from './frameView.js';
import { createVerbMarks } from './verbMarks.js';
import { createPointerRay } from '../core/pointerRay.js';
import { queryPhysicalBodies, PROMOTIONS_PER_TICK } from '../combat/physicalEffects.js';
import { frameInsetNdcRect, getFrameInsets } from '../core/frameInsets.js';
import {
  SLOW_TIME_BODY_LIMIT, SLOW_TIME_BOX_FLOATS, SLOW_TIME_BOX_LIMIT, SLOW_TIME_GREY,
  SLOW_TIME_MASK_THRESHOLD, SLOW_TIME_POST_UNIFORMS,
} from './post/compositeSlowTime.js';
import {
  TELEKINESIS_ORBIT_MAX_PLATES, telekinesisOrbitRadiusFor,
  TELEKINESIS_MAX_BOXES,
  TELEKINESIS_BASE_BOXES,
  TELEKINESIS_SCALE,
  TELEKINESIS_EASE_IN_MS,
  TELEKINESIS_EASE_OUT_MS,
  telekinesisBox,
  telekinesisBoxCatches,
  telekinesisBoxQuery,
  telekinesisCatches,
  telekinesisDeltaV, telekinesisBoxBudget,
  telekinesisDirection, telekinesisPointDirection,
  telekinesisEligible,
} from '../data/telekinesis.js';
import { haulTouched } from '../combat/haulState.js';
import { hasRelic } from '../data/relics.js';
import { clamp01 } from '../core/math.js';

export { SLOW_TIME_POST_UNIFORMS, SLOW_TIME_GREY };

const MAX_BODIES = 32;
const MAX_STREAKS = 24;
// Spray strokes are segmented along each edge (overspray + under-stroke + core per segment), so the
// panel batch is sized for six boxes of long edges, not the old five quads a box.
const GLOW_QUADS = 4096;
const MARK_QUADS = 512;
const PANEL_Y = 0.25;
const MARK_Y = 1.2;
// Nominal 720p scale: 1 px ≈ 0.6 world units (the scale the authored 1.8 wu edge strip already read
// at as a 3 px stroke). All spray/bracket sizes below are the brief's pixel sizes times this.
const WU_PER_PX = 0.6;
const STROKE_HALF_WU = 1.5 * WU_PER_PX;    // the 3 px cream core
const UNDER_HALF_WU = 2.5 * WU_PER_PX;     // the dark under-stroke the core sits on
const OVERSPRAY_HALF_WU = 4.5 * WU_PER_PX; // 3 px of falloff past the core on each side (6 px total)
const BRACKET_ARM_WU = 18 * WU_PER_PX;     // the 18 px corner-bracket arms
const SPRAY_SEG_WU = 11;                   // one hash cell per ~18 nominal px along a stroke
const SPRAY_MIN_SEGS = 4;
const SPRAY_MAX_SEGS = 20;
const FILL_ALPHA = 0.06;                   // inside fill: 6 percent cream
const BRACKET_HALF_WU = 0.6;
const PATH_HALF_WU = 0.5;
const STICK_HALF_WU = 0.7;
const ARROW_LEN_WU = 9;
const ARROW_HALF_WU = 4.5;
const PATH_SECONDS = 0.5;
const PATH_MAX_WU = 420;
/** A path shorter than this many body radii (plus a floor) is a heavy that barely moves: it reads muted. */
const MUTED_PATH_RADII = 2;
const MUTED_PATH_FLOOR_WU = 12;
/** Box entry beat: a new box stencils in over this long (wall seconds), brackets from 1.6x. */
export const BOX_ENTRY_S = 0.08;
/** Box release beat: the collapse onto the caught bodies hides the box after this long. */
export const BOX_RELEASE_S = 0.12;
const ENTRY_BRACKET_SCALE = 1.6;
const COLLAPSE_S = BOX_RELEASE_S;
const STREAK_S = 0.35;
const RECORD_MAX_S = 15;         // a released box the sim never confirms is dropped after this many wall seconds
const CATCH_QUERY_S = 1 / 20;    // the caught set is re-queried at 20 Hz; poses refresh every frame
const RUBBER_DIM = 0.45;
const MAX_WALL_DT = 0.1;

// One cream throughout (no heat colouring by box size), plus the dark under-stroke it is sprayed over.

const CREAM = [0.98, 0.94, 0.82];
const UNDER_STROKE = [0.10, 0.09, 0.07];
const MUTED = [0.56, 0.59, 0.65];

// The boxes this pilot may hold: the sim publishes it on the cast record (Wide Mind adds two).
function boxLimit(tk) {
  const n = tk && tk.maxBoxes;
  return n > 0 && n <= TELEKINESIS_MAX_BOXES ? n : TELEKINESIS_BASE_BOXES;
}

/**
 * Deterministic 0..1 hash of a stroke parameter (box, edge, segment): the spray roughness. Integer
 * mix, no texture and no per-frame seed, so a placed box's rough edge holds still while it is aimed.
 */
function sprayHash(n) {
  let h = (Math.imul(n >>> 0, 374761393) + 668265263) >>> 0;
  h = (h ^ (h >> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  h = (h ^ (h >> 16)) >>> 0;
  return h / 4294967296;
}

/** 0..1 how deep slow time is. Prefers the eased pacing scale the clock host exposes. */
export function slowTimeDepth(pacingScale, normalScale = 1) {
  if (!Number.isFinite(pacingScale)) return NaN;
  const crowd = normalScale * PACE_CROWD.scale; // the crowd's slower beat is not slow time
  return clamp01((crowd - pacingScale) / (crowd - TELEKINESIS_SCALE));
}

export function createTelekinesisVfx({
  THREE,
  scene,
  eventTarget = (typeof window !== 'undefined' ? window : null),
  raycast = null,        // helpers.raycastToPlane(ndc, out) -> { x, z } global world, or falsy
  cursorRay = createPointerRay(raycast), pointerScreen = null,
}) {
  const group = new THREE.Group();
  group.name = 'sf-telekinesis-root';
  group.visible = false;
  scene.add(group);

  const p0 = { x: 0, z: 0 };
  let toLocal = null;
  const loc = (x, z) => { if (toLocal) toLocal(x, z, p0); else { p0.x = x; p0.z = z; } return p0; };

  // Paint above the world. Submit the brackets after the dark under-stroke.
  const glow = createVerbMarks(THREE, group, loc, GLOW_QUADS, { y: PANEL_Y, renderOrder: 40 });
  const marks = createVerbMarks(THREE, group, loc, MARK_QUADS, { y: MARK_Y, renderOrder: 41 });

  // ---- frame-inset clip: the ground rectangle the uncovered screen projects to, recomputed per frame
  // from the camera as drawn now (the camera moves under a held drag). Corners outside the inset
  // rectangle are never drawn: the fill is intersected with it and every stroke segment is clipped
  // to it, so the box stops at the HUD panels instead of running underneath them. Without a raycast
  // there is no camera to project with, so nothing is clipped (tests without a camera, headless seams).
  const clip = { ok: false, x0: 0, z0: 0, x1: 0, z1: 0 };
  const clipNdcRect = { left: -1, right: 1, bottom: -1, top: 1 };
  const clipNdc = { x: 0, y: 0 };
  const clipHit = { x: 0, z: 0 };
  const clipCornersX = [0, 0, 0, 0];
  const clipCornersY = [0, 0, 0, 0];
  // Liang-Barsky segment clip against `clip`, endpoints written back through these scratch values.
  let clipAx = 0; let clipAz = 0; let clipBx = 0; let clipBz = 0;
  const clipEdges = [0, 0, 0, 0];
  const clipBounds = [0, 0, 0, 0];
  function clipSegmentToFrame(x0, z0, x1, z1) {
    let t0 = 0; let t1 = 1;
    const dx = x1 - x0; const dz = z1 - z0;
    // [p, q] per slab edge: boundary crossed at t = q / p.
    const edges = clipEdges; const bounds = clipBounds;
    edges[0] = -dx; edges[1] = dx; edges[2] = -dz; edges[3] = dz;
    bounds[0] = x0 - clip.x0; bounds[1] = clip.x1 - x0; bounds[2] = z0 - clip.z0; bounds[3] = clip.z1 - z0;
    for (let i = 0; i < 4; i++) {
      const p = edges[i]; const q = bounds[i];
      if (p === 0) { if (q < 0) return false; continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
      else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
    clipAx = x0 + dx * t0; clipAz = z0 + dz * t0;
    clipBx = x0 + dx * t1; clipBz = z0 + dz * t1;
    return true;
  }
  function computeFrameClip() {
    clip.ok = false;
    if (!raycast) return;
    frameInsetNdcRect(clipNdcRect, getFrameInsets());
    let minX = Infinity; let minZ = Infinity; let maxX = -Infinity; let maxZ = -Infinity;
    clipCornersX[0] = clipNdcRect.left; clipCornersX[1] = clipNdcRect.right;
    clipCornersX[2] = clipNdcRect.right; clipCornersX[3] = clipNdcRect.left;
    clipCornersY[0] = clipNdcRect.bottom; clipCornersY[1] = clipNdcRect.bottom;
    clipCornersY[2] = clipNdcRect.top; clipCornersY[3] = clipNdcRect.top;
    for (let i = 0; i < 4; i++) {
      clipNdc.x = clipCornersX[i]; clipNdc.y = clipCornersY[i];
      const h = raycast(clipNdc, clipHit);
      if (!h || !Number.isFinite(h.x) || !Number.isFinite(h.z)) return;
      if (h.x < minX) minX = h.x;
      if (h.x > maxX) maxX = h.x;
      if (h.z < minZ) minZ = h.z;
      if (h.z > maxZ) maxZ = h.z;
    }
    if (!(minX < maxX && minZ < maxZ)) return;
    clip.x0 = minX; clip.z0 = minZ; clip.x1 = maxX; clip.z1 = maxZ;
    clip.ok = true;
  }
  function insideFrameClip(x, z) {
    return !clip.ok || (x >= clip.x0 && x <= clip.x1 && z >= clip.z0 && z <= clip.z1);
  }

  // ---- main-thread cursor and button tracking (the sim's aimWorld lags at 0.1x slow time) ----
  const screen = pointerScreen || { x: 0, y: 0, has: false };
  const cursor = { x: 0, z: 0, ok: false };
  const right = { held: false, x: 0, z: 0, sx: 0, sy: 0, hasScreen: false };
  const left = { held: false, x: 0, z: 0 };
  let stateRef = null;

  function groundUnder(sx, sy, out, frame) {
    if (!(raycast && typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0)) return false;
    const h = cursorRay.screenToGround(sx, sy, window.innerWidth, window.innerHeight, stateRef, false, frame);
    if (!h || !Number.isFinite(h.x) || !Number.isFinite(h.z)) return false;
    out.x = h.x; out.z = h.z;
    return true;
  }

  function updateCursor(frame, event) {
    cursor.ok = false;
    if (Number.isFinite(event?.clientX) && Number.isFinite(event?.clientY)) {
      if (groundUnder(event.clientX, event.clientY, cursor)) { cursor.ok = true; return; }
    } else if (screen.has && groundUnder(screen.x, screen.y, cursor, frame)) { cursor.ok = true; return; }
    const aw = stateRef && stateRef.input && stateRef.input.aimWorld;
    if (aw && Number.isFinite(aw.x) && Number.isFinite(aw.z)) { cursor.x = aw.x; cursor.z = aw.z; cursor.ok = true; }
  }

  // A drag corner is a SCREEN point: the camera moves under a held drag (the entry zoom kiss, the chase
  // follow), so the press corner is re-projected with the camera as drawn now. A frozen world point
  // would skew the drawn box against the rectangle the player drew.
  function reseatRightCorner() {
    if (right.held && right.hasScreen) groundUnder(right.sx, right.sy, right);
  }

  // The just-released drag stays drawn as a full panel until the sim's box arrives in the mirror.
  // Our own record of every box the player has released, drawn at once (the sim ticks about twice a
  // wall second in near-freeze). A record retires when the mirrored boxes catch up to its `base`
  // (the mirrored count it expects once the sim has taken it). Backspace clears at once.
  const records = [];
  for (let i = 0; i < TELEKINESIS_MAX_BOXES; i++) records.push({ x0: 0, z0: 0, x1: 0, z1: 0, base: 0, age: 0 });
  const pending = { n: 0, hidden: 0 }; // records in use; mirrored boxes hidden after a cancel

  function onMove(e) {
    if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) { screen.x = e.clientX; screen.y = e.clientY; screen.has = true; }
  }
  function onDown(e) {
    if (!pointerScreen) onMove(e);
    if (e.button !== 2 && e.button !== 0) return;
    updateCursor(undefined, e);
    if (!cursor.ok) return;
    if (e.button === 2) {
      right.held = true; right.x = cursor.x; right.z = cursor.z;
      right.sx = e.clientX ?? screen.x; right.sy = e.clientY ?? screen.y;
      right.hasScreen = screen.has || (Number.isFinite(e.clientX) && Number.isFinite(e.clientY));
      return;
    }
    // The throw vector only exists while aiming: a held fire button must not arm a stale one.
    const tk = stateRef && stateRef.player && stateRef.player.telekinesis;
    if (tk && tk.phase === 'aim') { left.held = true; left.x = cursor.x; left.z = cursor.z; }
  }
  function onUp(e) {
    if (!pointerScreen) onMove(e);
    if (e.button === 2 && right.held) {
      updateCursor(undefined, e);
      reseatRightCorner();
      right.held = false;
      const tk = stateRef && stateRef.player && stateRef.player.telekinesis;
      if (cursor.ok && tk && tk.phase === 'aim') {
        const box = telekinesisBox(right, cursor);
        const mirrored = tk.boxes ? Math.max(0, tk.boxes.length - pending.hidden) : 0;
        if (box && mirrored + pending.n < boxLimit(tk)) {
          const r = records[pending.n++];
          r.x0 = box.x0; r.z0 = box.z0; r.x1 = box.x1; r.z1 = box.z1;
          r.base = mirrored + pending.n; r.age = 0;
        }
      }
    } else if (e.button === 0) left.held = false;
  }
  function onBlur() { right.held = false; left.held = false; }
  function onKey(e) {
    if (e.code !== 'Backspace' && e.key !== 'Backspace') return;
    const tk = stateRef && stateRef.player && stateRef.player.telekinesis;
    if (!tk || tk.phase !== 'aim') return;
    // Cancel: our record and every mirrored box vanish at once; the sim catches up on its next tick.
    pending.n = 0;
    pending.hidden = tk.boxes ? tk.boxes.length : 0;
    right.held = false; left.held = false;
  }
  const events = [['mousedown', onDown], ['mouseup', onUp], ['blur', onBlur], ['keydown', onKey]];
  if (!pointerScreen) events.push(['mousemove', onMove]);
  if (eventTarget && eventTarget.addEventListener) {
    for (const [type, fn] of events) eventTarget.addEventListener(type, fn, { passive: true, capture: true });
  }

  // ---- working data, all preallocated ----
  const boxPool = [];
  for (let i = 0; i < TELEKINESIS_MAX_BOXES + 1; i++) boxPool.push({ x0: 0, z0: 0, x1: 0, z1: 0 });
  const boxes = []; // the boxes drawn and caught this frame (pool members)
  const bodies = {
    n: 0,
    x: new Float64Array(MAX_BODIES), y: new Float32Array(MAX_BODIES), z: new Float64Array(MAX_BODIES), r: new Float64Array(MAX_BODIES),
    mass: new Float64Array(MAX_BODIES), life: new Array(MAX_BODIES),
    dv: new Float64Array(MAX_BODIES),
    ids: new Array(MAX_BODIES).fill(null),
  };
  // Catch tests and box corners stay in the control plane. Only the
  // hardware on a selected body follows its interpolated flight pose.
  const drawn = { x: 0, y: 0, z: 0 };
  function seatBody(i, body) {
    const pose = presentedXZ(stateRef, body, drawn) || body.pos;
    bodies.x[i] = pose.x; bodies.y[i] = pose.y || 0; bodies.z[i] = pose.z;
  }
  const maskInputs = {
    bodyIds: new Array(SLOW_TIME_BODY_LIMIT), bodyCount: 0,
    boxPositions: new Float32Array(SLOW_TIME_BOX_FLOATS), boxVertexCount: 0, boxCount: 0,
  };
  const maskDistance = new Float64Array(SLOW_TIME_BODY_LIMIT);
  let masking = false;
  // Like the producer's box ledger, retain the first occupant for the
  // duration of this selection. A fresh query must not adopt its successor.
  const selectionLives = new Map();
  let selectionSeq;
  const queryOut = [];
  const queryCenter = { center: { x: 0, z: 0 }, radius: 0 };
  let queryClock = 1;
  // Entry-beat ages, preallocated: last frame's drawn boxes (coords + age) so a box keeps its
  // stencil-in age across sources (drag -> released record -> sim mirror, same coords verbatim)
  // and a moving rubber band inherits the drag's age instead of restarting every frame.
  const ENTRY_SLOTS = TELEKINESIS_MAX_BOXES + 1;
  const entryPrevX0 = new Float64Array(ENTRY_SLOTS); const entryPrevZ0 = new Float64Array(ENTRY_SLOTS);
  const entryPrevX1 = new Float64Array(ENTRY_SLOTS); const entryPrevZ1 = new Float64Array(ENTRY_SLOTS);
  const entryPrevAge = new Float64Array(ENTRY_SLOTS);
  const entryCurX0 = new Float64Array(ENTRY_SLOTS); const entryCurZ0 = new Float64Array(ENTRY_SLOTS);
  const entryCurX1 = new Float64Array(ENTRY_SLOTS); const entryCurZ1 = new Float64Array(ENTRY_SLOTS);
  const entryCurAge = new Float64Array(ENTRY_SLOTS);
  let entryPrevN = 0; let entryPrevExtra = -1;
  const frame = { player: null, level: 1, playerId: null };

  function addMaskBody(body, reserved) {
    const ids = maskInputs.bodyIds;
    const n = maskInputs.bodyCount;
    for (let i = 0; i < n; i++) if (ids[i] === body.id) return;
    let distance = Infinity;
    for (const box of boxes) {
      if (!telekinesisBoxCatches(box, body)) continue;
      const dx = body.pos.x - (box.x0 + box.x1) * 0.5;
      const dz = body.pos.z - (box.z0 + box.z1) * 0.5;
      distance = Math.min(distance, dx * dx + dz * dz);
    }
    let i = n;
    while (i > reserved && distance < maskDistance[i - 1]) i--;
    const countLimit = reserved + SLOW_TIME_BODY_LIMIT - 2;
    if (i >= countLimit) return;
    const last = Math.min(n, countLimit - 1);
    for (let j = last; j > i; j--) {
      ids[j] = ids[j - 1]; maskDistance[j] = maskDistance[j - 1];
    }
    ids[i] = body.id;
    maskDistance[i] = distance;
    maskInputs.bodyCount = last + 1;
  }

  function resetMaskBodies(state) {
    maskInputs.bodyCount = 0;
    const playerId = state.playerId;
    const targetId = state.player?.targetId;
    if (playerId != null) maskInputs.bodyIds[maskInputs.bodyCount++] = playerId;
    if (targetId != null && targetId !== playerId) maskInputs.bodyIds[maskInputs.bodyCount++] = targetId;
    return maskInputs.bodyCount;
  }

  // The caught set is the sim's: the same spatial query (so dormant field rocks count), then the
  // rulebook's own eligibility and contains tests, once per body across all boxes.
  // Count the whole catch even when there are more bodies than arrows. Extra positions
  // refresh at the catch query rate. The first 32 follow the presented poses every frame.
  const overflow = new Set();
  let overflowX = 0, overflowZ = 0;
  function gatherCaught(state) {
    overflow.clear();
    overflowX = overflowZ = 0;
    const weightless = hasRelic(state, 'relic_counterweight');
    const boxBudget = telekinesisBoxBudget(state);
    bodies.n = 0;
    const reserved = masking ? resetMaskBodies(state) : 0;
    for (let b = 0; b < boxes.length; b++) {
      telekinesisBoxQuery(boxes[b], queryCenter);
      queryPhysicalBodies(state, queryCenter.center, queryCenter.radius, null, queryOut,
        { readOnly: true, lightRows: PROMOTIONS_PER_TICK });
      for (let k = 0; k < queryOut.length; k++) {
        const body = queryOut[k];
        if (!body || !body.pos || !telekinesisEligible(body, frame.playerId) || !telekinesisCatches(boxes, body)) continue;
        const life = body.occupantGeneration ?? body;
        if (selectionLives.has(body.id) && selectionLives.get(body.id) !== life) continue;
        if (masking) addMaskBody(body, reserved);
        if (body._haul) continue;
        let seen = false;
        for (let j = 0; j < bodies.n; j++) if (bodies.ids[j] === body.id) { seen = true; break; }
        if (seen) continue;
        if (bodies.n >= MAX_BODIES) {
          if (!plateIds.has(body.id) && !overflow.has(body.id)) {
            overflow.add(body.id);
            overflowX += body.pos.x;
            overflowZ += body.pos.z;
          }
          continue;
        }
        const i = bodies.n++;
        bodies.ids[i] = body.id;
        bodies.mass[i] = body.mass;
        bodies.life[i] = body.occupantGeneration ?? body;
        if (b < (state.player.telekinesis.boxes?.length || 0) && selectionLives.size < MAX_BODIES) {
          selectionLives.set(body.id, bodies.life[i]);
        }
        seatBody(i, body);
        bodies.r[i] = Number.isFinite(body.radius) && body.radius > 0 ? body.radius : 6;
        bodies.dv[i] = telekinesisDeltaV(frame.level, boxes, body, weightless, boxBudget);
      }
      queryOut.length = 0;
    }
  }
  function pointDirection(state, entities) {
    let x = overflowX, z = overflowZ, n = overflow.size;
    for (let i = 0; i < bodies.n; i++) {
      if (!grasp.free(i)) continue;
      x += bodies.x[i]; z += bodies.z[i]; n++;
    }
    const core = haulTouched(state, body => telekinesisCatches(boxes, body));
    if (core) { x += core.pos.x; z += core.pos.z; n++; }
    return n ? telekinesisPointDirection(cursor, entities?.get(state.playerId)?.pos, x, z, n) : null;
  }
  function refreshPoses(entities) {
    if (!entities) return;
    for (let i = 0; i < bodies.n; i++) {
      const live = entities.get(bodies.ids[i]) || stateRef?.render?.rowBody?.(bodies.ids[i]);
      if (!live?.pos || (live.occupantGeneration ?? live) !== bodies.life[i]
          || live._haul || !telekinesisEligible(live, frame.playerId) || !telekinesisCatches(boxes, live)) {
        bodies.ids[i] = null;
        continue;
      }
      seatBody(i, live);
    }
  }

  // release animation: panels collapse along the throw onto their caught bodies, thrown bodies
  // open their surface pads and streak. `tx0/tz0/tx1/tz1` is the release target snapshotted
  // at the cast: the union of the caught bodies' own bracket squares in that box, or a small
  // square on the pointer when it caught none. The cast record carries ids only, so poses come
  // from the live entities map.
  const collapse = {
    n: 0, t: 0, dirX: 1, dirZ: 0,
    box: boxPool.slice(0, TELEKINESIS_MAX_BOXES).map(() => ({ x0: 0, z0: 0, x1: 0, z1: 0, tx0: 0, tz0: 0, tx1: 0, tz1: 0, has: false })),
  };
  const streaks = [];
  for (let i = 0; i < MAX_STREAKS; i++) streaks.push({ id: null, age: STREAK_S, dirX: 1, dirZ: 0 });
  let seenCast = undefined; // lastCast.tick last seen (undefined = first sight: never flash on load)
  const tracks = createTransportTracks(TELEKINESIS_ORBIT_MAX_PLATES * 2);
  const plates = [];
  const plateIds = new Set();
  let fadingOrbit = false;
  let hadOrbit = false;
  let easedDepth = 0;
  let drew = false;

  function startRelease(cast, entities) {
    const dir = cast.dir;
    const cb = cast.boxes;
    const ids = cast.ids;
    collapse.n = 0;
    if (cb && dir && Number.isFinite(dir.x) && Number.isFinite(dir.z)) {
      // The pointer at the cast instant (the true screen cursor, not the slow-time-lagged aimWorld
      // the sim casts from): a box that caught nothing collapses onto it.
      updateCursor();
      const getBody = entities && typeof entities.get === 'function' ? (id) => entities.get(id) : null;
      for (let i = 0; i < cb.length && i < collapse.box.length; i++) {
        const s = collapse.box[i]; const b = cb[i];
        s.x0 = b.x0; s.z0 = b.z0; s.x1 = b.x1; s.z1 = b.z1;
        let ux0 = Infinity; let uz0 = Infinity; let ux1 = -Infinity; let uz1 = -Infinity; let cnt = 0;
        if (ids && getBody) {
          for (let k = 0; k < ids.length && k < MAX_STREAKS; k++) {
            const body = getBody(ids[k]);
            if (!body || !body.pos || !telekinesisCatches([b], body)) continue;
            const r = Number.isFinite(body.radius) && body.radius > 0 ? body.radius : 6;
            const e2 = r * 1.25 + 2.5;
            if (body.pos.x - e2 < ux0) ux0 = body.pos.x - e2;
            if (body.pos.x + e2 > ux1) ux1 = body.pos.x + e2;
            if (body.pos.z - e2 < uz0) uz0 = body.pos.z - e2;
            if (body.pos.z + e2 > uz1) uz1 = body.pos.z + e2;
            cnt++;
          }
        }
        if (cnt > 0) { s.tx0 = ux0; s.tz0 = uz0; s.tx1 = ux1; s.tz1 = uz1; s.has = true; }
        else if (cursor.ok) { s.tx0 = cursor.x - 6; s.tz0 = cursor.z - 6; s.tx1 = cursor.x + 6; s.tz1 = cursor.z + 6; s.has = true; }
        else { s.tx0 = (b.x0 + b.x1) / 2 - 6; s.tz0 = (b.z0 + b.z1) / 2 - 6; s.tx1 = (b.x0 + b.x1) / 2 + 6; s.tz1 = (b.z0 + b.z1) / 2 + 6; s.has = false; }
        collapse.n++;
      }
      collapse.dirX = dir.x; collapse.dirZ = dir.z; collapse.t = 0;
    }
    if (ids && dir) {
      for (let i = 0; i < MAX_STREAKS; i++) {
        const s = streaks[i];
        if (i < ids.length) {
          s.id = ids[i]; s.age = 0;
          const body = entities?.get(s.id);
          s.life = body?.occupantGeneration ?? body;
          if (selectionLives.has(s.id) && selectionLives.get(s.id) !== s.life) {
            s.age = STREAK_S;
            continue;
          }
          s.orbit = plateIds.has(s.id);
          if (s.orbit) fadingOrbit = true;
          const speed = Math.hypot(body?.vel?.x, body?.vel?.z);
          s.dirX = speed > 0.01 ? body.vel.x / speed : dir.x;
          s.dirZ = speed > 0.01 ? body.vel.z / speed : dir.z;
        } else s.age = STREAK_S;
      }
    }
  }

  // One sprayed stroke along (x0,z0)->(x1,z1): segmented so the hashed stroke parameter can roughen
  // the alpha and width cell by cell. Per segment, back to front: overspray falloff on both sides
  // (alpha fading to zero at the outer vertex), the dark under-stroke, then the cream core at up to
  // 0.9 alpha. Segments are clipped to the frame-inset rectangle, so a stroke that runs under a HUD
  // panel simply stops at the panel instead of drawing underneath it.
  function drawSprayEdge(x0, z0, x1, z1, seed, strength) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 1e-6 || strength <= 0) return;
    const ux = (x1 - x0) / len; const uz = (z1 - z0) / len;
    const nx = -uz; const nz = ux;
    let segs = Math.round(len / SPRAY_SEG_WU);
    if (segs < SPRAY_MIN_SEGS) segs = SPRAY_MIN_SEGS;
    if (segs > SPRAY_MAX_SEGS) segs = SPRAY_MAX_SEGS;
    for (let s = 0; s < segs; s++) {
      let ax = x0 + (x1 - x0) * (s / segs); let az = z0 + (z1 - z0) * (s / segs);
      let bx = x0 + (x1 - x0) * ((s + 1) / segs); let bz = z0 + (z1 - z0) * ((s + 1) / segs);
      if (clip.ok && !clipSegmentToFrame(ax, az, bx, bz)) continue;
      if (clip.ok) { ax = clipAx; az = clipAz; bx = clipBx; bz = clipBz; }
      const base = seed * 131 + s * 3;
      const hWidth = sprayHash(base);
      const hAlpha = sprayHash(base + 1);
      const hOver = sprayHash(base + 2);
      const coreHalf = STROKE_HALF_WU * (0.68 + 0.58 * hWidth);
      const coreA = 0.9 * strength * (0.58 + 0.42 * hAlpha);
      const overA = 0.38 * strength * (0.3 + 0.7 * hOver);
      // Overspray: inner vertices carry the cell's alpha, outer vertices fade to zero.
      glow.quad(ax + nx * coreHalf, az + nz * coreHalf, bx + nx * coreHalf, bz + nz * coreHalf,
        bx + nx * OVERSPRAY_HALF_WU, bz + nz * OVERSPRAY_HALF_WU, ax + nx * OVERSPRAY_HALF_WU, az + nz * OVERSPRAY_HALF_WU,
        CREAM[0], CREAM[1], CREAM[2], overA, overA, 0, 0);
      glow.quad(ax - nx * coreHalf, az - nz * coreHalf, bx - nx * coreHalf, bz - nz * coreHalf,
        bx - nx * OVERSPRAY_HALF_WU, bz - nz * OVERSPRAY_HALF_WU, ax - nx * OVERSPRAY_HALF_WU, az - nz * OVERSPRAY_HALF_WU,
        CREAM[0], CREAM[1], CREAM[2], overA, overA, 0, 0);
      glow.seg(ax, az, bx, bz, UNDER_HALF_WU * (0.85 + 0.35 * hWidth),
        UNDER_STROKE[0], UNDER_STROKE[1], UNDER_STROKE[2], 0.55 * strength);
      glow.seg(ax, az, bx, bz, coreHalf, CREAM[0], CREAM[1], CREAM[2], coreA);
    }
  }

  // A sprayed box: 6 percent cream fill on the rectangle, the four spray strokes on that same
  // rectangle's edges (the one cut-out edge), and bright corner brackets in the marks batch.
  // `seed` keeps a placed box's spray pattern still frame to frame. `bracketScale` is the entry
  // beat: the corner brackets sit scaled about the box centre (1.6x at first sight) and settle
  // onto the corners at 1.0x; the fill and strokes themselves never move.
  function drawBox(x0, z0, x1, z1, strength, seed, bracketScale = 1) {
    let fx0 = x0; let fz0 = z0; let fx1 = x1; let fz1 = z1;
    if (clip.ok) {
      fx0 = Math.max(fx0, clip.x0); fz0 = Math.max(fz0, clip.z0);
      fx1 = Math.min(fx1, clip.x1); fz1 = Math.min(fz1, clip.z1);
    }
    if (fx1 > fx0 && fz1 > fz0) {
      const fill = FILL_ALPHA * strength;
      glow.quad(fx0, fz0, fx1, fz0, fx1, fz1, fx0, fz1, CREAM[0], CREAM[1], CREAM[2], fill, fill, fill, fill);
      if (masking && maskInputs.boxCount < SLOW_TIME_BOX_LIMIT) {
        cx[0] = fx0; cz[0] = fz0; cx[1] = fx1; cz[1] = fz0;
        cx[2] = fx1; cz[2] = fz1; cx[3] = fx0; cz[3] = fz1;
        addMaskFill(cx, cz, 4);
      }
    }
    drawSprayEdge(x0, z0, x1, z0, seed * 4 + 0, strength);
    drawSprayEdge(x1, z0, x1, z1, seed * 4 + 1, strength);
    drawSprayEdge(x1, z1, x0, z1, seed * 4 + 2, strength);
    drawSprayEdge(x0, z1, x0, z0, seed * 4 + 3, strength);
    const bs = bracketScale > 0 ? bracketScale : 1;
    const arm = Math.min(BRACKET_ARM_WU, 0.45 * Math.min(Math.abs(x1 - x0), Math.abs(z1 - z0))) * bs;
    if (arm >= 1) {
      const a = 0.95 * strength;
      const mx = (x0 + x1) / 2; const mz = (z0 + z1) / 2;
      const c00x = mx + (x0 - mx) * bs; const c00z = mz + (z0 - mz) * bs;
      const c10x = mx + (x1 - mx) * bs;
      const c11x = c10x; const c11z = mz + (z1 - mz) * bs;
      const c01x = c00x; const c01z = c11z;
      if (insideFrameClip(c00x, c00z)) {
        marks.seg(c00x, c00z, c00x + arm, c00z, BRACKET_HALF_WU, CREAM[0], CREAM[1], CREAM[2], a);
        marks.seg(c00x, c00z, c00x, c00z + arm, BRACKET_HALF_WU, CREAM[0], CREAM[1], CREAM[2], a);
      }
      if (insideFrameClip(c10x, c00z)) {
        marks.seg(c10x, c00z, c10x - arm, c00z, BRACKET_HALF_WU, CREAM[0], CREAM[1], CREAM[2], a);
        marks.seg(c10x, c00z, c10x, c00z + arm, BRACKET_HALF_WU, CREAM[0], CREAM[1], CREAM[2], a);
      }
      if (insideFrameClip(c11x, c11z)) {
        marks.seg(c11x, c11z, c11x - arm, c11z, BRACKET_HALF_WU, CREAM[0], CREAM[1], CREAM[2], a);
        marks.seg(c11x, c11z, c11x, c11z - arm, BRACKET_HALF_WU, CREAM[0], CREAM[1], CREAM[2], a);
      }
      if (insideFrameClip(c01x, c01z)) {
        marks.seg(c01x, c01z, c01x + arm, c01z, BRACKET_HALF_WU, CREAM[0], CREAM[1], CREAM[2], a);
        marks.seg(c01x, c01z, c01x, c01z - arm, BRACKET_HALF_WU, CREAM[0], CREAM[1], CREAM[2], a);
      }
    }
  }

  // A box mid-collapse: each corner slides along the throw direction toward (and past) the leading edge.
  const cx = [0, 0, 0, 0]; const cz = [0, 0, 0, 0];

  function addMaskFill(xs, zs, count) {
    if (!masking || maskInputs.boxCount >= SLOW_TIME_BOX_LIMIT) return;
    maskInputs.boxCount++;
    for (let i = 1; i + 1 < count; i++) {
      addMaskVertex(xs[0], zs[0]);
      addMaskVertex(xs[i], zs[i]);
      addMaskVertex(xs[i + 1], zs[i + 1]);
    }
  }

  function addMaskVertex(x, z) {
    const p = loc(x, z);
    const offset = maskInputs.boxVertexCount++ * 3;
    maskInputs.boxPositions[offset] = p.x;
    maskInputs.boxPositions[offset + 1] = PANEL_Y;
    maskInputs.boxPositions[offset + 2] = p.z;
  }
  // Scratch polygons for clipping the collapse fill quad to the frame-inset rectangle
  // (Sutherland–Hodgman against the four clip planes; a quad clipped by a rect has at most 8 vertices).
  const fillPolyAX = new Float64Array(8); const fillPolyAZ = new Float64Array(8);
  const fillPolyBX = new Float64Array(8); const fillPolyBZ = new Float64Array(8);
  function clipFillPlane(srcX, srcZ, n, dstX, dstZ, plane) {
    const bound = plane === 0 ? clip.x0 : plane === 1 ? clip.x1 : plane === 2 ? clip.z0 : clip.z1;
    const onX = plane < 2;
    const keepNeg = plane === 1 || plane === 3; // planes 1/3 keep coord <= bound, 0/2 keep coord >= bound
    let m = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + n - 1) % n;
      const cxv = srcX[i]; const czv = srcZ[i];
      const pxv = srcX[j]; const pzv = srcZ[j];
      const cc = onX ? cxv : czv;
      const pc = onX ? pxv : pzv;
      const curIn = keepNeg ? cc <= bound : cc >= bound;
      const prevIn = keepNeg ? pc <= bound : pc >= bound;
      if (curIn !== prevIn) {
        const t = (bound - pc) / (cc - pc);
        dstX[m] = pxv + (cxv - pxv) * t; dstZ[m] = pzv + (czv - pzv) * t; m++;
      }
      if (curIn) { dstX[m] = cxv; dstZ[m] = czv; m++; }
    }
    return m;
  }
  // The collapse fill, intersected with the frame-inset rectangle exactly like the held box fill:
  // clipped at the boundary, and skipped entirely when the quad lies wholly outside it (the bright
  // release flash must never wash under a HUD panel either). Without a clip it is the plain quad.
  function drawClippedFill(fill) {
    if (!clip.ok) {
      glow.quad(cx[0], cz[0], cx[1], cz[1], cx[2], cz[2], cx[3], cz[3], CREAM[0], CREAM[1], CREAM[2], fill, fill, fill, fill);
      addMaskFill(cx, cz, 4);
      return;
    }
    for (let i = 0; i < 4; i++) { fillPolyAX[i] = cx[i]; fillPolyAZ[i] = cz[i]; }
    let srcX = fillPolyAX; let srcZ = fillPolyAZ;
    let dstX = fillPolyBX; let dstZ = fillPolyBZ;
    let n = 4;
    for (let plane = 0; plane < 4 && n > 0; plane++) {
      n = clipFillPlane(srcX, srcZ, n, dstX, dstZ, plane);
      const tx = srcX; srcX = dstX; dstX = tx;
      const tz = srcZ; srcZ = dstZ; dstZ = tz;
    }
    if (n < 3) return;
    addMaskFill(srcX, srcZ, n);
    for (let i = 1; i + 1 < n; i++) {
      glow.quad(srcX[0], srcZ[0], srcX[i], srcZ[i], srcX[i + 1], srcZ[i + 1], srcX[i + 1], srcZ[i + 1],
        CREAM[0], CREAM[1], CREAM[2], fill, fill, fill, fill);
    }
  }
  function drawCollapsing(b, k, reduced) {
    const dx = collapse.dirX; const dz = collapse.dirZ;
    const midX = (b.x0 + b.x1) / 2; const midZ = (b.z0 + b.z1) / 2;
    const hx = (b.x1 - b.x0) / 2; const hz = (b.z1 - b.z0) / 2;
    const reach = hx * Math.abs(dx) + hz * Math.abs(dz);
    // Ease-in: the box hangs for a breath, then snaps onto its target square (the caught bodies'
    // own brackets, or the pointer) over the 120 ms release beat, and vanishes there.
    const e = k * k;
    cx[0] = b.x0; cz[0] = b.z0; cx[1] = b.x1; cz[1] = b.z0; cx[2] = b.x1; cz[2] = b.z1; cx[3] = b.x0; cz[3] = b.z1;
    for (let i = 0; i < 4; i++) {
      const rx = cx[i] - midX; const rz = cz[i] - midZ;
      let px2; let pz2;
      if (b.has) {
        // Primary path: the corner itself travels to its target-bracket corner, with a small
        // throw-direction bulge mid-flight that returns to zero as it lands on the target.
        const txp = rx >= 0 ? b.tx1 : b.tx0;
        const tzp = rz >= 0 ? b.tz1 : b.tz0;
        const bulge = reach * 0.5 * e * (1 - e);
        px2 = cx[i] + (txp - cx[i]) * e + dx * bulge;
        pz2 = cz[i] + (tzp - cz[i]) * e + dz * bulge;
      } else {
        const u = rx * dx + rz * dz;
        const px = rx - u * dx; const pz = rz - u * dz;
        const u2 = u * (1 - e) + reach * 1.2 * e;
        const narrow = 1 - 0.35 * e;
        px2 = midX + dx * u2 + px * narrow;
        pz2 = midZ + dz * u2 + pz * narrow;
      }
      cx[i] = px2; cz[i] = pz2;
    }
    const fade = 1 - k;
    // The release flash is the same cream spray, brighter than the held 6 percent fill and fading
    // with the collapse; reduced motion keeps it at the held strength (no flash multiplier).
    const flash = reduced ? 1 : 1 + 1.6 * fade;
    const fill = Math.min(1, (0.06 + 0.5 * fade) * (reduced ? 1 : flash * 0.45));
    drawClippedFill(fill);
    const strength = Math.min(1, (0.9 * fade + 0.1) * (reduced ? 1 : 0.55 + 0.45 * flash));
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) & 3;
      drawSprayEdge(cx[i], cz[i], cx[j], cz[j], 900 + i, strength);
    }
  }

  let plateY = MARK_Y;
  function stroke(x,z,X,Z,w,rgb,a) {
    if (clip.ok) {
      if (!clipSegmentToFrame(x,z,X,Z)) return;
      x = clipAx; z = clipAz; X = clipBx; Z = clipBz;
    }
    marks.seg(x,z,X,Z,w,rgb[0],rgb[1],rgb[2],a,plateY);
  }

  // Two opposed shoes, with folded ends and a raised spine. The only
  // physical target in the plate picture is its spring slot.
  function pads(x,z,r,mass,ux,uz,rgb,a,tx,tz) {
    const error = Math.hypot(tx-x,tz-z);
    const weight = mass / (mass + 48);
    const load = clamp01(weight * 0.65 + error / (r + 16) * 0.35);
    const arm = Math.min(10, r * (0.46 + weight * 0.24));
    const offset = r + 1;
    for (let side = -1; side <= 1; side += 2) {
      const nx = -uz * side, nz = ux * side;
      const px = x+nx*offset, pz = z+nz*offset;
      const ax = ux*arm, az = uz*arm;
      stroke(px-ax,pz-az,px+ax,pz+az,0.72+load,rgb,a);
      stroke(px-ax*0.5+nx*2,pz-az*0.5+nz*2,px+ax*0.5+nx*2,pz+az*0.5+nz*2,0.5,rgb,a);
      for (let sign = -1; sign <= 1; sign += 2) {
        stroke(px+sign*ax,pz+sign*az,px+sign*ax*1.24-nx*1.5,pz+sign*az*1.24-nz*1.5,0.7,rgb,a);
      }
      if (error <= r + 1) continue;
      let bx = tx, bz = tz;
      const bow = Math.min(16,error * (side > 0 ? 0.32 : 0.19)) * (1 - load * 0.65);
      for (let j = 1; j <= 4; j++) {
        const f = j / 4, bend = 4*f*(1-f)*bow;
        const X = tx+(px-tx)*f+nx*bend, Z = tz+(pz-tz)*f+nz*bend;
        stroke(bx,bz,X,Z,0.42+load*0.36,rgb,a*0.8);
        bx = X; bz = Z;
      }
    }
  }

  let arcFade = 1;
  function arcLine(x,z,X,Z,w,k) { stroke(x,z,X,Z,w,CREAM,0.75*k*arcFade); }

  function orbit(tk, entities, playerId, reduced) {
    const pilot = entities?.get(playerId);
    tracks.begin();
    plates.length = 0;
    plateIds.clear();
    let total = 0;
    if (pilot?.pos && tk?.orbit) for (const entry of tk.orbit) {
      const body = entities.get(entry.id);
      if (!body?.pos || !telekinesisEligible(body,playerId) ||
          (body.occupantGeneration != null && entry.generation !== body.occupantGeneration)) continue;
      plates.push(entry); plateIds.add(entry.id);
      total += body.mass;
    }
    for (const entry of plates) {
      const b = entities.get(entry.id), pose = presentedXZ(stateRef, b, drawn) || b.pos;
      const x = pose.x, z = pose.z;
      plateY = (pose.y || 0) + MARK_Y;
      const radius = telekinesisOrbitRadiusFor(b,total/plates.length);
      const tx = pilot.pos.x + Math.cos(entry.angle)*radius;
      const tz = pilot.pos.z + Math.sin(entry.angle)*radius;
      const d = Math.hypot(tx-x,tz-z);
      pads(x,z,b.radius || 6,b.mass,d ? (tx-x)/d : 1,d ? (tz-z)/d : 0,CREAM,0.88,tx,tz);
      tracks.sample(b.id,entry.generation,x,z,b.radius,(b.vel?.x || 0)-(pilot.vel?.x || 0),
        (b.vel?.z || 0)-(pilot.vel?.z || 0),pilot.pos,reduced,arcLine);
    }
    if (fadingOrbit) {
      fadingOrbit = false;
      for (const s of streaks) {
        if (!s.orbit || s.age >= STREAK_S || plateIds.has(s.id)) continue;
        const b = entities?.get(s.id);
        if (!b?.pos || !telekinesisEligible(b,playerId) || (b.occupantGeneration ?? b) !== s.life) continue;
        fadingOrbit = true;
        arcFade = 1 - s.age/STREAK_S;
        const pose = presentedXZ(stateRef, b, drawn) || b.pos;
        plateY = (pose.y || 0) + MARK_Y;
        tracks.sample(b.id,b.occupantGeneration,pose.x,pose.z,b.radius,b.vel?.x || 0,b.vel?.z || 0,
          null,reduced,arcLine);
      }
      arcFade = 1;
    }
    tracks.end();
    hadOrbit = plates.length > 0;
  }

  function mutedBody(i) {
    return bodies.dv[i] * PATH_SECONDS < bodies.r[i] * MUTED_PATH_RADII + MUTED_PATH_FLOOR_WU;
  }

  // What the pointer's hands take hold of, read once a frame. Plates in orbit are not in them.
  let pulling = false;
  const grasp = {
    get n() { return bodies.n; }, x: bodies.x, y: bodies.y, z: bodies.z, r: bodies.r, cast: null,
    heavy: i => pulling && mutedBody(i),
    free: i => bodies.ids[i] != null && !plateIds.has(bodies.ids[i]),
  };

  const mutedColor = MUTED;
  const stickColor = CREAM;

  function drawStreak(entities, s, wallDt, reduced) {
    s.age += wallDt;
    if (s.age >= STREAK_S || s.id == null || !entities) return;
    const body = entities.get(s.id);
    if (!body?.pos || body.alive === false || (body.occupantGeneration ?? body) !== s.life) { s.age = STREAK_S; return; }
    const speed = Math.hypot(body.vel?.x, body.vel?.z);
    if (speed > 0.01) { s.dirX = body.vel.x/speed; s.dirZ = body.vel.z/speed; }
    const k = s.age / STREAK_S;
    const fade = 1 - k;
    const len = (s.orbit ? 5 : reduced ? 22 : 46) * (1 - 0.5 * k) + 6;
    const half = Math.max(1, Math.min(4, (body.radius || 6) * 0.35)) * (0.6 + 0.4 * fade);
    const gap = (body.radius || 6) + 1;
    const pose = presentedXZ(stateRef, body, drawn) || body.pos;
    const vy = body.vel?.y || 0;
    const total = Math.hypot(speed || 0, vy);
    const along = total > .01 ? (speed || 0) / total : 1;
    const lift = total > .01 ? vy / total : 0;
    const hx = pose.x - s.dirX * gap * along, hz = pose.z - s.dirZ * gap * along;
    const hy = (pose.y || 0) + MARK_Y - lift * gap;
    const tx = hx - s.dirX * len * along, tz = hz - s.dirZ * len * along;
    const nx = -s.dirZ * half; const nz = s.dirX * half;
    const tail = half * 0.2;
    const tnx = -s.dirZ * tail; const tnz = s.dirX * tail;
    const a = 0.85 * fade;
    marks.quad(tx + tnx, tz + tnz, hx + nx, hz + nz, hx - nx, hz - nz, tx - tnx, tz - tnz,
      CREAM[0], CREAM[1], CREAM[2], 0, a, a, 0, hy - lift * len, hy);
  }

  return {
    group,
    slowTimeMaskInputs: () => masking ? maskInputs : null,
    held() { grasp.cast = stateRef?.player?.telekinesis?.lastCast || null; return grasp; },
    /**
     * @param {object} state read-only main-thread mirror
     * @param {(x:number,z:number,out:{x:number,z:number})=>any} [localize] world -> render-local (floating origin)
     * @param {{ reduced?: boolean, wallDt?: number, rate?: number }} [opts] the frame clock's wall step and eased pacing rate
     * @returns {boolean} true while anything is drawn
     */
    update(state, localize = null, opts = null) {
      stateRef = state || null;
      toLocal = localize;
      const tk = state && state.player && state.player.telekinesis;
      const aiming = !!tk && tk.phase === 'aim';
      const cast = tk && tk.lastCast;
      // First sight of a cast only records it, so loading a save or reconnecting never flashes.
      if (cast) {
        if (seenCast === undefined) seenCast = cast.tick;
        else if (cast.tick !== seenCast) { seenCast = cast.tick; startRelease(cast, state.entities); }
      } else if (seenCast === undefined && tk) seenCast = null;

      const wallDt = Math.min(MAX_WALL_DT, Math.max(0, Number.isFinite(opts?.wallDt) ? opts.wallDt : 0));
      const busy = fadingOrbit || hadOrbit || tk?.orbit?.length || aiming || pending.n > 0 || collapse.n > 0 || easedDepth > 0.002
        || SLOW_TIME_POST_UNIFORMS.uSlowTime.value > 0.002 || drew || streakLive();
      if (!busy) {
        if (SLOW_TIME_POST_UNIFORMS.uSlowTime.value !== 0) SLOW_TIME_POST_UNIFORMS.uSlowTime.value = 0;
        masking = false;
        if (group.visible) group.visible = false;
        return false;
      }

      // The one frame clock (worldFrame.js frameClock): wall seconds for this overlay's animation
      // (the sim runs at 0.03x while aiming) and the eased pacing rate, both read once per frame.
      const reduced = !!(opts && opts.reduced);


      // Slow time: the eased pacing scale if the clock host exposes one, else our own ease to the same ends.
      const normalScale = timeEffects.normalizeGameSpeed(state?.settings?.gameplay?.gameSpeed);
      let depth = slowTimeDepth(opts?.rate, normalScale);
      if (!Number.isFinite(depth)) {
        const target = aiming ? 1 : 0;
        const rate = wallDt / ((aiming ? TELEKINESIS_EASE_IN_MS : TELEKINESIS_EASE_OUT_MS) / 1000);
        easedDepth += Math.max(-rate, Math.min(rate, target - easedDepth));
        depth = easedDepth;
      } else easedDepth = depth;
      SLOW_TIME_POST_UNIFORMS.uSlowTime.value = depth * SLOW_TIME_GREY;
      const wasMasking = masking;
      masking = (aiming || wasMasking)
        && depth * SLOW_TIME_GREY > SLOW_TIME_MASK_THRESHOLD;
      maskInputs.boxCount = 0;
      maskInputs.boxVertexCount = 0;
      if (masking && !wasMasking) resetMaskBodies(state);

      glow.reset(); marks.reset();
      computeFrameClip();
      const entities = state && state.entities && typeof state.entities.get === 'function' ? state.entities : null;

      if (tk?.orbit?.length || hadOrbit || fadingOrbit) orbit(tk,entities,state?.playerId,reduced);
      if (bodies.n && (!aiming || ((tk.boxes?.length || 0) <= pending.hidden && !pending.n && !right.held))) {
        bodies.n = 0;
        queryClock = 1;
      }
      if (!aiming || tk.castSeq !== selectionSeq || !tk.boxes?.length) {
        selectionLives.clear();
        selectionSeq = tk?.castSeq;
      }
      if (aiming) {
        updateCursor(opts?.frame);
        reseatRightCorner();
        // boxes: the sim's, then the one being dragged (or just released and not yet in the mirror)
        boxes.length = 0;
        const simBoxes = tk.boxes || null;
        const simLen = simBoxes ? simBoxes.length : 0;
        if (simLen < pending.hidden || simLen === 0) pending.hidden = 0; // the sim has caught up with a cancel
        let have = 0;
        for (let i = pending.hidden; i < simLen && have < boxLimit(tk); i++) {
          const b = boxPool[have++]; const s = simBoxes[i];
          b.x0 = s.x0; b.z0 = s.z0; b.x1 = s.x1; b.z1 = s.z1;
          boxes.push(b);
        }
        // retire records the mirror has caught up to, then draw the rest as placed boxes
        let kept = 0;
        for (let i = 0; i < pending.n; i++) {
          const r = records[i];
          r.age += wallDt;
          if (r.base <= have || r.age > RECORD_MAX_S) continue;
          if (kept !== i) { const d = records[kept]; d.x0 = r.x0; d.z0 = r.z0; d.x1 = r.x1; d.z1 = r.z1; d.base = r.base; d.age = r.age; }
          kept++;
        }
        pending.n = kept;
        for (let i = 0; i < kept && have < boxLimit(tk); i++) {
          const b = boxPool[have++]; const r = records[i];
          b.x0 = r.x0; b.z0 = r.z0; b.x1 = r.x1; b.z1 = r.z1;
          boxes.push(b);
        }
        let extra = null; let extraStrength = 1;
        if (right.held && cursor.ok && have < boxLimit(tk)) {
          const dragged = telekinesisBox(right, cursor);
          if (dragged) {
            extra = boxPool[have];
            extra.x0 = dragged.x0; extra.z0 = dragged.z0; extra.x1 = dragged.x1; extra.z1 = dragged.z1;
            extraStrength = RUBBER_DIM;
          }
        }
        if (extra) boxes.push(extra);

        // Entry beat: age each box from its first sighting, ease-out over 80 ms wall time (strength
        // carries the alpha stencil-in; bracket scale the 1.6x settle). Age is inherited across
        // sources three ways, in order: bit-exact coords against last frame's boxes (the common
        // drag -> record -> sim-mirror handoff), then the same slot index last frame (the handoff
        // crosses two float sets when the cursor/camera moved during the release, so coords shift
        // slightly — a settled box must not re-stencil), then the drag's age for the moving
        // rubber band. Slot stability is fenced: a cancel empties the frame and cast/idle reset
        // `entryPrevN`, so a genuinely new box never inherits a dead slot's age.
        const extraIdx = extra ? boxes.indexOf(extra) : -1;
        for (let i = 0; i < boxes.length; i++) {
          const b = boxes[i];
          let age = 0;
          let matched = false;
          for (let j = 0; j < entryPrevN; j++) {
            if (entryPrevX0[j] === b.x0 && entryPrevZ0[j] === b.z0 && entryPrevX1[j] === b.x1 && entryPrevZ1[j] === b.z1) {
              age = entryPrevAge[j]; matched = true; break;
            }
          }
          if (!matched && i < entryPrevN) { age = entryPrevAge[i]; matched = true; }
          if (!matched && i === extraIdx && entryPrevExtra >= 0) age = entryPrevAge[entryPrevExtra];
          age += wallDt;
          entryCurAge[Math.min(i, ENTRY_SLOTS - 1)] = age;
          entryCurX0[i] = b.x0; entryCurZ0[i] = b.z0; entryCurX1[i] = b.x1; entryCurZ1[i] = b.z1;
          const ek = clamp01(age / BOX_ENTRY_S);
          const eased = 1 - Math.pow(1 - ek, 3);
          const base = b === extra ? extraStrength : 1;
          drawBox(b.x0, b.z0, b.x1, b.z1, base * eased, i, ENTRY_BRACKET_SCALE + (1 - ENTRY_BRACKET_SCALE) * eased);
        }
        for (let i = 0; i < boxes.length && i < ENTRY_SLOTS; i++) {
          entryPrevX0[i] = entryCurX0[i]; entryPrevZ0[i] = entryCurZ0[i];
          entryPrevX1[i] = entryCurX1[i]; entryPrevZ1[i] = entryCurZ1[i];
          entryPrevAge[i] = entryCurAge[i];
        }
        entryPrevN = Math.min(boxes.length, ENTRY_SLOTS);
        entryPrevExtra = extraIdx;

        // caught bodies (re-queried at 20 Hz, poses refreshed every frame)
        if (!boxes.length) {
          bodies.n = 0;
          if (masking) resetMaskBodies(state);
        }
        else {
          queryClock += wallDt;
          if (queryClock >= CATCH_QUERY_S || extra || (masking && !wasMasking)) {
            queryClock = 0;
            frame.level = tk.level || 1;
            frame.playerId = state.playerId;
            gatherCaught(state);
          } else refreshPoses(entities);
        }
        const vf = left.held ? left : (tk.vectorFrom || null);
        const drag = vf && cursor.ok ? telekinesisDirection(vf, cursor) : null;
        const preview = boxes.length && cursor.ok && !right.held && !state.input?.aimFromStick
          && (screen.has || state.input?.aimIntentActive || left.held);
        const dir = drag || (preview ? pointDirection(state, entities) : null);
        pulling = !!dir;
        if (drag) {
          // The hand-drawn arrow only appears once a drag actually sets the direction.
          const tipX = cursor.x; const tipZ = cursor.z;
          marks.seg(vf.x, vf.z, tipX - dir.x * ARROW_LEN_WU * 0.5, tipZ - dir.z * ARROW_LEN_WU * 0.5,
            STICK_HALF_WU, stickColor[0], stickColor[1], stickColor[2], 0.9);
          marks.arrow(tipX, tipZ, dir.x, dir.z, ARROW_LEN_WU * 1.3, ARROW_HALF_WU * 1.2, stickColor[0], stickColor[1], stickColor[2], 0.95);
        }
        if (dir) {
          for (let i = 0; i < bodies.n; i++) {
            if (bodies.ids[i] == null || plateIds.has(bodies.ids[i])) continue;
            const muted = mutedBody(i);
            const len = Math.min(drag ? PATH_MAX_WU : bodies.r[i] * 1.25 + 55, bodies.dv[i] * PATH_SECONDS);
            const rgb = muted ? mutedColor : CREAM;
            const a = (muted ? 0.4 : 0.85) * (drag ? 1 : 0.72);
            const sx = bodies.x[i] + dir.x * (bodies.r[i] * 1.25 + 2.5);
            const sz = bodies.z[i] + dir.z * (bodies.r[i] * 1.25 + 2.5);
            const ex = bodies.x[i] + dir.x * len; const ez = bodies.z[i] + dir.z * len;
            if (len < bodies.r[i] * 1.25 + 2.5 + ARROW_LEN_WU) continue;
            marks.seg(sx, sz, ex - dir.x * ARROW_LEN_WU * 0.4, ez - dir.z * ARROW_LEN_WU * 0.4, PATH_HALF_WU, rgb[0], rgb[1], rgb[2], a * 0.8, bodies.y[i] + MARK_Y);
            marks.arrow(ex, ez, dir.x, dir.z, ARROW_LEN_WU, ARROW_HALF_WU, rgb[0], rgb[1], rgb[2], Math.min(1, a + 0.1), bodies.y[i] + MARK_Y);
          }
        }
      } else {
        // not aiming: stale drag state must not survive into the next aim
        if (right.held || left.held) { right.held = false; left.held = false; }
        pending.n = 0; pending.hidden = 0;
        bodies.n = 0;
        entryPrevN = 0; entryPrevExtra = -1;
      }

      if (collapse.n > 0) {
        collapse.t += wallDt;
        const k = collapse.t / (reduced ? COLLAPSE_S * 0.5 : COLLAPSE_S);
        if (k >= 1) collapse.n = 0;
        else for (let i = 0; i < collapse.n; i++) drawCollapsing(collapse.box[i], k, reduced);
      }
      for (let i = 0; i < MAX_STREAKS; i++) if (streaks[i].age < STREAK_S) drawStreak(entities, streaks[i], wallDt, reduced);

      const n = glow.flush() + marks.flush();
      drew = n > 0;
      group.visible = drew;
      return drew;
    },
    dispose() {
      if (eventTarget && eventTarget.removeEventListener) {
        for (const [type, fn] of events) eventTarget.removeEventListener(type, fn, { capture: true });
      }
      selectionLives.clear();
      scene.remove(group);
      masking = false;
      glow.dispose(); marks.dispose();
      SLOW_TIME_POST_UNIFORMS.uSlowTime.value = 0;
    },
    /** Test seam: the live pointer state. */
    _debug: { right, left, cursor, screen, pending, collapse, bodies, boxes, streaks, tracks, entryAge: entryCurAge },
  };

  function streakLive() {
    for (let i = 0; i < MAX_STREAKS; i++) if (streaks[i].age < STREAK_S) return true;
    return false;
  }
}
