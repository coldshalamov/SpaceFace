// Telekinesis (right mouse) for the eye. Read-only: it works out what src/data/telekinesis.js and the sim's
// `state.player.telekinesis` say, and never writes sim state.
//
// It knows the boxes (the one under the hand, those just let go and not yet in the mirror, the sim's own), who
// is really caught in them, and how far each would really go. The friend draws all of that (friendGrip.js),
// reading it once a frame from `held()`. The catch test is the sim's own (`telekinesisCatches` +
// `telekinesisEligible`), so what is held is what flies.
//
// What is drawn here:
//   - slow time drains the room toward grey and deepens the vignette. The post mask keeps the inside of the
//     boxes, player hull, lock and nearest caught bodies in colour.
//   - a plate in orbit wears opposed surface pads.
//
// Nothing allocates per frame and nothing runs while telekinesis is idle.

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
const MARK_QUADS = 512;
const PANEL_Y = 0.25;
const MARK_Y = 1.2;
const PATH_SECONDS = 0.5;
const PATH_MAX_WU = 420;
/** A path shorter than this many body radii (plus a floor) is a heavy that barely moves: it reads muted. */
const MUTED_PATH_RADII = 2;
const MUTED_PATH_FLOOR_WU = 12;
/** A thrown box stays in colour this long. */
export const BOX_RELEASE_S = 0.12;
const STREAK_S = 0.35;
const RECORD_MAX_S = 15;         // a released box the sim never confirms is dropped after this many wall seconds
const CATCH_QUERY_S = 1 / 20;    // the caught set is re-queried at 20 Hz; poses refresh every frame
const MAX_WALL_DT = 0.1;

const CREAM = [0.98, 0.94, 0.82];

// The boxes this pilot may hold: the sim publishes it on the cast record (Wide Mind adds two).
function boxLimit(tk) {
  const n = tk && tk.maxBoxes;
  return n > 0 && n <= TELEKINESIS_MAX_BOXES ? n : TELEKINESIS_BASE_BOXES;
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

  const marks = createVerbMarks(THREE, group, loc, MARK_QUADS, { y: MARK_Y, renderOrder: 41 });

  // ---- frame-inset clip: the ground rectangle the uncovered screen projects to, recomputed per frame
  // from the camera as drawn now (the camera moves under a held drag). Corners outside the inset
  // rectangle are never drawn, so a box stops at the HUD panels instead of running underneath them. Without a raycast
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

  // The boxes of the last throw, in colour a moment longer, and the plates that left their orbit with it.
  const thrown = { n: 0, t: 0, box: boxPool.slice(0, TELEKINESIS_MAX_BOXES).map(() => ({ x0: 0, z0: 0, x1: 0, z1: 0 })) };
  const streaks = [];
  for (let i = 0; i < MAX_STREAKS; i++) streaks.push({ id: null, age: STREAK_S });
  let seenCast = undefined; // lastCast.tick last seen (undefined = first sight: never flash on load)
  const tracks = createTransportTracks(TELEKINESIS_ORBIT_MAX_PLATES * 2);
  const plates = [];
  const plateIds = new Set();
  let fadingOrbit = false;
  let hadOrbit = false;
  let easedDepth = 0;
  let drew = false;

  function startRelease(cast, entities) {
    const ids = cast.ids;
    thrown.n = Math.min(cast.boxes?.length || 0, thrown.box.length); thrown.t = 0;
    for (let i = 0; i < thrown.n; i++) Object.assign(thrown.box[i], cast.boxes[i]);
    if (ids) {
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
        } else s.age = STREAK_S;
      }
    }
  }

  /** The inside of a box keeps its colour. */
  function colourBox(b) {
    let { x0, z0, x1, z1 } = b;
    if (clip.ok) { x0 = Math.max(x0, clip.x0); z0 = Math.max(z0, clip.z0); x1 = Math.min(x1, clip.x1); z1 = Math.min(z1, clip.z1); }
    if (!(x1 > x0 && z1 > z0)) return;
    cx[0] = x0; cz[0] = z0; cx[1] = x1; cz[1] = z0; cx[2] = x1; cz[2] = z1; cx[3] = x0; cz[3] = z1;
    addMaskFill(cx, cz, 4);
  }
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

  // All the friend needs to know, read once a frame. Plates in orbit are not in its hands.
  let pulling = false;
  const way = { x: 1, z: 0 }, windup = { x: 0, z: 0, on: false };
  const grasp = {
    get n() { return bodies.n; }, x: bodies.x, y: bodies.y, z: bodies.z, r: bodies.r, ids: bodies.ids, cast: null,
    aiming: false, boxes, clip, windup, way,
    /** The last box is still under the hand. */
    drawing: false,
    get aimed() { return pulling; },
    heavy: i => pulling && mutedBody(i),
    free: i => bodies.ids[i] != null && !plateIds.has(bodies.ids[i]),
    life: i => (typeof bodies.life[i] === 'object' ? null : bodies.life[i]),
    /** How far it will really go in the first half second. */
    reach: i => Math.min(windup.on ? PATH_MAX_WU : bodies.r[i] * 1.25 + 55, bodies.dv[i] * PATH_SECONDS),
  };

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
      const busy = fadingOrbit || hadOrbit || tk?.orbit?.length || aiming || pending.n > 0 || thrown.n > 0 || easedDepth > 0.002
        || SLOW_TIME_POST_UNIFORMS.uSlowTime.value > 0.002 || drew || streakLive();
      if (!busy) {
        if (SLOW_TIME_POST_UNIFORMS.uSlowTime.value !== 0) SLOW_TIME_POST_UNIFORMS.uSlowTime.value = 0;
        masking = grasp.aiming = false;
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

      marks.reset();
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
        let extra = null;
        if (right.held && cursor.ok && have < boxLimit(tk)) {
          const dragged = telekinesisBox(right, cursor);
          if (dragged) {
            extra = boxPool[have];
            extra.x0 = dragged.x0; extra.z0 = dragged.z0; extra.x1 = dragged.x1; extra.z1 = dragged.z1;
          }
        }
        if (extra) boxes.push(extra);

        grasp.drawing = !!extra;
        for (const b of boxes) colourBox(b);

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
        windup.on = !!drag;
        if (drag) { windup.x = vf.x; windup.z = vf.z; }
        if (dir) { way.x = dir.x; way.z = dir.z; }
      } else {
        // not aiming: stale drag state must not survive into the next aim
        if (right.held || left.held) { right.held = false; left.held = false; }
        pending.n = 0; pending.hidden = 0;
        bodies.n = boxes.length = 0;
        grasp.drawing = windup.on = pulling = false;
      }

      grasp.aiming = aiming;
      if (thrown.n > 0) {
        thrown.t += wallDt;
        if (thrown.t >= (reduced ? BOX_RELEASE_S * 0.5 : BOX_RELEASE_S)) thrown.n = 0;
        else for (let i = 0; i < thrown.n; i++) colourBox(thrown.box[i]);
      }
      for (let i = 0; i < MAX_STREAKS; i++) if (streaks[i].age < STREAK_S) streaks[i].age += wallDt;

      const n = marks.flush();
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
      marks.dispose();
      SLOW_TIME_POST_UNIFORMS.uSlowTime.value = 0;
    },
    /** Test seam: the live pointer state. */
    _debug: { right, left, cursor, screen, pending, thrown, bodies, boxes, streaks, tracks },
  };

  function streakLive() {
    for (let i = 0; i < MAX_STREAKS; i++) if (streaks[i].age < STREAK_S) return true;
    return false;
  }
}
