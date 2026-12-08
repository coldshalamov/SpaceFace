// Telekinesis (right mouse) presentation. Read-only: it draws what src/data/telekinesis.js and the
// sim's `state.player.telekinesis` say, and never writes sim state.
//
// What the player sees while aiming:
//   - each box is a lit panel on the floor of the world with bright edge strips (never a ring). Its
//     brightness follows the budget density on a log scale: a tiny box is hot white-amber, a big one a
//     faint cool wash. It breathes slowly; reduced motion holds it still.
//   - a dimmer panel follows the cursor from the right-press point while right mouse is held.
//   - every body the boxes catch wears four corner brackets in the panel colour. The catch test is
//     the sim's own (`telekinesisCatches` + `telekinesisEligible`), so what lights up is what flies.
//   - during the left drag: a stick with an arrowhead from the press point to the cursor, and each
//     caught body's straight predicted path (deltaV x 0.5 s) ending in an arrowhead. Bodies that
//     barely move (heavies) read muted grey.
//   - slow time drains the picture toward grey and deepens the vignette (one uniform on both post
//     composites, `SLOW_TIME_POST_UNIFORMS`).
//   - on release each panel flashes and collapses along the throw in ~150 ms and thrown bodies get a
//     short streak.
//
// Every stroke is a flat quad of constant world width (a GL line is always one pixel). Both batches
// are built once; nothing allocates per frame and nothing runs while telekinesis is idle.

import * as timeEffects from '../core/timeEffects.js';
import { queryPhysicalBodies } from '../combat/physicalEffects.js';
import {
  TELEKINESIS_MAX_BOXES,
  TELEKINESIS_BASE_BOXES,
  TELEKINESIS_SCALE,
  TELEKINESIS_EASE_IN_MS,
  TELEKINESIS_EASE_OUT_MS,
  telekinesisBox,
  telekinesisBoxQuery,
  telekinesisCatches,
  telekinesisDeltaV,
  telekinesisDensity,
  telekinesisDirection,
  telekinesisEligible,
} from '../data/telekinesis.js';

/** Shared with both post composites (bloom.js and post/spaceRenderGraph.js): 0 = normal, 1 = full slow grey. */
export const SLOW_TIME_POST_UNIFORMS = Object.freeze({ uSlowTime: { value: 0 } });
/** Share of colour drained at full slow time ("about 65% grey"). */
export const SLOW_TIME_GREY = 0.65;

const MAX_BODIES = 32;
const MAX_STREAKS = 24;
const GLOW_QUADS = 96;
const MARK_QUADS = 512;
const PANEL_Y = 0.25;
const MARK_Y = 1.2;
const EDGE_HALF_WU = 0.9;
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
const COLLAPSE_S = 0.15;
const STREAK_S = 0.35;
const RECORD_MAX_S = 15;         // a released box the sim never confirms is dropped after this many wall seconds
const CATCH_QUERY_S = 1 / 20;    // the caught set is re-queried at 20 Hz; poses refresh every frame
const BREATH_PERIOD_S = 2.6;
const RUBBER_DIM = 0.45;
const MAX_WALL_DT = 0.1;

// One warm family: a faint wash of low amber for a big box, amber, then hot white-amber for a tiny one.
const COOL = [0.80, 0.52, 0.22];
const AMBER = [1.0, 0.68, 0.24];
const HOT = [1.0, 0.94, 0.78];
const MUTED = [0.56, 0.59, 0.65];
const STICK = [1.0, 0.86, 0.55];

function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
function lerp(a, b, t) { return a + (b - a) * t; }

/** 0 = a huge faint box, 1 = a tiny hot one. Log scale over the density range the rulebook produces. */
// The boxes this pilot may hold: the sim publishes it on the cast record (Wide Mind adds two).
function boxLimit(tk) {
  const n = tk && tk.maxBoxes;
  return n > 0 && n <= TELEKINESIS_MAX_BOXES ? n : TELEKINESIS_BASE_BOXES;
}

export function telekinesisHeat(density) {
  const d = Number.isFinite(density) && density > 0 ? density : 1;
  return clamp01((Math.log10(d) + 1.3) / 2.3);
}

/** Panel colour for a heat value, written into `out` ([r, g, b]). */
export function telekinesisHeatColor(heat, out) {
  const t = clamp01(heat);
  if (t < 0.55) {
    const k = t / 0.55;
    out[0] = lerp(COOL[0], AMBER[0], k); out[1] = lerp(COOL[1], AMBER[1], k); out[2] = lerp(COOL[2], AMBER[2], k);
  } else {
    const k = (t - 0.55) / 0.45;
    out[0] = lerp(AMBER[0], HOT[0], k); out[1] = lerp(AMBER[1], HOT[1], k); out[2] = lerp(AMBER[2], HOT[2], k);
  }
  return out;
}

/** 0..1 how deep slow time is. Prefers the eased pacing scale the clock host exposes. */
export function slowTimeDepth(pacingScale) {
  if (!Number.isFinite(pacingScale)) return NaN;
  return clamp01((1 - pacingScale) / (1 - TELEKINESIS_SCALE));
}

export function createTelekinesisVfx({
  THREE,
  scene,
  eventTarget = (typeof window !== 'undefined' ? window : null),
  raycast = null,        // helpers.raycastToPlane(ndc, out) -> { x, z } global world, or falsy
}) {
  const group = new THREE.Group();
  group.name = 'sf-telekinesis-root';
  group.visible = false;
  scene.add(group);

  const p0 = { x: 0, z: 0 };
  let toLocal = null;
  const loc = (x, z) => { if (toLocal) toLocal(x, z, p0); else { p0.x = x; p0.z = z; } return p0; };

  // ---- batches: one position + one rgba colour buffer, quads written front to back each frame ----
  function makeBatch(maxQuads, { additive, y, depthTest, renderOrder }) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(maxQuads * 12);
    const col = new Float32Array(maxQuads * 16);
    const index = new Uint16Array(maxQuads * 6);
    for (let q = 0; q < maxQuads; q++) {
      const a = q * 4;
      index[q * 6] = a; index[q * 6 + 1] = a + 1; index[q * 6 + 2] = a + 2;
      index[q * 6 + 3] = a; index[q * 6 + 4] = a + 2; index[q * 6 + 5] = a + 3;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, depthTest, side: THREE.DoubleSide,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false; // rewritten every frame; bounds are never recomputed
    mesh.renderOrder = renderOrder;
    mesh.visible = false;
    group.add(mesh);
    const batch = {
      mesh, quads: 0, max: maxQuads,
      reset() { this.quads = 0; },
      quad(x0, z0, x1, z1, x2, z2, x3, z3, r, g, b, a0, a1, a2, a3) {
        if (this.quads >= this.max) return;
        const q = this.quads++;
        const pi = q * 12; const ci = q * 16;
        let p = loc(x0, z0); pos[pi] = p.x; pos[pi + 1] = y; pos[pi + 2] = p.z;
        p = loc(x1, z1); pos[pi + 3] = p.x; pos[pi + 4] = y; pos[pi + 5] = p.z;
        p = loc(x2, z2); pos[pi + 6] = p.x; pos[pi + 7] = y; pos[pi + 8] = p.z;
        p = loc(x3, z3); pos[pi + 9] = p.x; pos[pi + 10] = y; pos[pi + 11] = p.z;
        for (let v = 0; v < 4; v++) {
          col[ci + v * 4] = r; col[ci + v * 4 + 1] = g; col[ci + v * 4 + 2] = b;
        }
        col[ci + 3] = a0; col[ci + 7] = a1; col[ci + 11] = a2; col[ci + 15] = a3;
      },
      seg(x0, z0, x1, z1, half, r, g, b, a) {
        let nx = -(z1 - z0); let nz = x1 - x0;
        const len = Math.hypot(nx, nz);
        if (len < 1e-6) return;
        nx = (nx / len) * half; nz = (nz / len) * half;
        this.quad(x0 + nx, z0 + nz, x1 + nx, z1 + nz, x1 - nx, z1 - nz, x0 - nx, z0 - nz, r, g, b, a, a, a, a);
      },
      // Solid arrowhead whose tip is at (x, z) pointing along unit (ux, uz).
      arrow(x, z, ux, uz, len, half, r, g, b, a) {
        const bx = x - ux * len; const bz = z - uz * len;
        const lx = bx - uz * half; const lz = bz + ux * half;
        const rx = bx + uz * half; const rz = bz - ux * half;
        this.quad(x, z, lx, lz, rx, rz, rx, rz, r, g, b, a, a, a, a);
      },
      flush() {
        const n = this.quads;
        mesh.visible = n > 0;
        geo.setDrawRange(0, n * 6);
        if (n > 0) {
          geo.attributes.position.needsUpdate = true;
          geo.attributes.color.needsUpdate = true;
        }
        return n;
      },
    };
    return batch;
  }
  const glow = makeBatch(GLOW_QUADS, { additive: true, y: PANEL_Y, depthTest: true, renderOrder: 40 });
  const marks = makeBatch(MARK_QUADS, { additive: false, y: MARK_Y, depthTest: false, renderOrder: 41 });

  // ---- main-thread cursor and button tracking (the sim's aimWorld lags at 0.1x slow time) ----
  const screen = { x: 0, y: 0, has: false };
  const cursor = { x: 0, z: 0, ok: false };
  const ndc = { x: 0, y: 0 };
  const hit = { x: 0, z: 0 };
  const right = { held: false, x: 0, z: 0, sx: 0, sy: 0, hasScreen: false };
  const left = { held: false, x: 0, z: 0 };
  let stateRef = null;

  // The same cursor-to-ndc rule the sim lane uses (core/simLaneMain.js raycastCursor): a screen point
  // to the ground point under it, with the camera as it is drawn right now. Returns false on a miss.
  function groundUnder(sx, sy, out) {
    if (!(raycast && typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0)) return false;
    const mouse = stateRef && stateRef.settings && stateRef.settings.controls && stateRef.settings.controls.mouse;
    const sens = mouse && Number.isFinite(mouse.sensitivity) && mouse.sensitivity > 0 ? mouse.sensitivity : 1;
    const centered = !!(stateRef && stateRef.input && stateRef.input.autoFire);
    ndc.x = centered ? 0 : (sx / window.innerWidth * 2 - 1) * sens;
    ndc.y = centered ? 0 : (1 - sy / window.innerHeight * 2) * sens * (mouse && mouse.invertY ? -1 : 1);
    const h = raycast(ndc, hit);
    if (!h || !Number.isFinite(h.x) || !Number.isFinite(h.z)) return false;
    out.x = h.x; out.z = h.z;
    return true;
  }

  function updateCursor() {
    cursor.ok = false;
    if (screen.has && groundUnder(screen.x, screen.y, cursor)) { cursor.ok = true; return; }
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
    onMove(e);
    if (e.button !== 2 && e.button !== 0) return;
    updateCursor();
    if (!cursor.ok) return;
    if (e.button === 2) { right.held = true; right.x = cursor.x; right.z = cursor.z; right.sx = screen.x; right.sy = screen.y; right.hasScreen = screen.has; return; }
    // The throw vector only exists while aiming: a held fire button must not arm a stale one.
    const tk = stateRef && stateRef.player && stateRef.player.telekinesis;
    if (tk && tk.phase === 'aim') { left.held = true; left.x = cursor.x; left.z = cursor.z; }
  }
  function onUp(e) {
    onMove(e);
    if (e.button === 2 && right.held) {
      updateCursor();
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
  const events = [['mousemove', onMove], ['mousedown', onDown], ['mouseup', onUp], ['blur', onBlur], ['keydown', onKey]];
  if (eventTarget && eventTarget.addEventListener) {
    for (const [type, fn] of events) eventTarget.addEventListener(type, fn, { passive: true, capture: true });
  }

  // ---- working data, all preallocated ----
  const boxPool = [];
  for (let i = 0; i < TELEKINESIS_MAX_BOXES + 1; i++) boxPool.push({ x0: 0, z0: 0, x1: 0, z1: 0 });
  const boxes = []; // the boxes drawn and caught this frame (pool members)
  const bodies = {
    n: 0,
    x: new Float64Array(MAX_BODIES), z: new Float64Array(MAX_BODIES), r: new Float64Array(MAX_BODIES),
    dv: new Float64Array(MAX_BODIES),
    ids: new Array(MAX_BODIES).fill(null),
  };
  const queryOut = [];
  const queryCenter = { center: { x: 0, z: 0 }, radius: 0 };
  let queryClock = 1;
  const color = [1, 1, 1];
  const frame = { player: null, level: 1, playerId: null };

  // The caught set is the sim's: the same spatial query (so dormant field rocks count), then the
  // rulebook's own eligibility and contains tests, once per body across all boxes.
  function gatherCaught(state) {
    bodies.n = 0;
    for (let b = 0; b < boxes.length && bodies.n < MAX_BODIES; b++) {
      telekinesisBoxQuery(boxes[b], queryCenter);
      queryPhysicalBodies(state, queryCenter.center, queryCenter.radius, null, queryOut, { readOnly: true });
      for (let k = 0; k < queryOut.length && bodies.n < MAX_BODIES; k++) {
        const body = queryOut[k];
        if (!body || !body.pos || !telekinesisEligible(body, frame.playerId) || !telekinesisCatches(boxes, body)) continue;
        let seen = false;
        for (let j = 0; j < bodies.n; j++) if (bodies.ids[j] === body.id) { seen = true; break; }
        if (seen) continue;
        const i = bodies.n++;
        bodies.ids[i] = body.id;
        bodies.x[i] = body.pos.x; bodies.z[i] = body.pos.z;
        bodies.r[i] = Number.isFinite(body.radius) && body.radius > 0 ? body.radius : 6;
        bodies.dv[i] = telekinesisDeltaV(frame.level, boxes, body);
      }
      queryOut.length = 0;
    }
  }
  function refreshPoses(entities) {
    if (!entities) return;
    for (let i = 0; i < bodies.n; i++) {
      const live = entities.get(bodies.ids[i]);
      if (live && live.pos) { bodies.x[i] = live.pos.x; bodies.z[i] = live.pos.z; }
    }
  }

  // release animation: panels collapse along the throw, thrown bodies streak
  const collapse = {
    n: 0, t: 0, dirX: 1, dirZ: 0, heat: 0,
    box: boxPool.slice(0, TELEKINESIS_MAX_BOXES).map(() => ({ x0: 0, z0: 0, x1: 0, z1: 0 })),
  };
  const streaks = [];
  for (let i = 0; i < MAX_STREAKS; i++) streaks.push({ id: null, age: STREAK_S, dirX: 1, dirZ: 0 });
  let seenCast = undefined; // lastCast.tick last seen (undefined = first sight: never flash on load)
  let breath = 0;
  let easedDepth = 0;
  let drew = false;

  function startRelease(cast, entities) {
    const dir = cast.dir;
    const cb = cast.boxes;
    collapse.n = 0;
    if (cb && dir && Number.isFinite(dir.x) && Number.isFinite(dir.z)) {
      for (let i = 0; i < cb.length && i < collapse.box.length; i++) {
        const s = collapse.box[i]; const b = cb[i];
        s.x0 = b.x0; s.z0 = b.z0; s.x1 = b.x1; s.z1 = b.z1;
        collapse.n++;
      }
      collapse.dirX = dir.x; collapse.dirZ = dir.z; collapse.t = 0;
      collapse.heat = telekinesisHeat(telekinesisDensity(cb));
    }
    const ids = cast.ids;
    if (ids && dir) {
      for (let i = 0; i < MAX_STREAKS; i++) {
        const s = streaks[i];
        if (i < ids.length) { s.id = ids[i]; s.age = 0; s.dirX = dir.x; s.dirZ = dir.z; } else s.age = STREAK_S;
      }
    }
    void entities;
  }

  function drawPanel(x0, z0, x1, z1, heat, strength, breathMul, flashMul) {
    telekinesisHeatColor(heat, color);
    const fill = (0.05 + 0.34 * heat) * strength * breathMul * flashMul;
    const edge = (0.34 + 0.66 * heat) * strength * breathMul * flashMul;
    glow.quad(x0, z0, x1, z0, x1, z1, x0, z1, color[0], color[1], color[2], fill, fill, fill, fill);
    glow.seg(x0, z0, x1, z0, EDGE_HALF_WU, color[0], color[1], color[2], edge);
    glow.seg(x1, z0, x1, z1, EDGE_HALF_WU, color[0], color[1], color[2], edge);
    glow.seg(x1, z1, x0, z1, EDGE_HALF_WU, color[0], color[1], color[2], edge);
    glow.seg(x0, z1, x0, z0, EDGE_HALF_WU, color[0], color[1], color[2], edge);
  }

  // A box mid-collapse: each corner slides along the throw direction toward (and past) the leading edge.
  const cx = [0, 0, 0, 0]; const cz = [0, 0, 0, 0];
  function drawCollapsing(b, k, reduced) {
    const dx = collapse.dirX; const dz = collapse.dirZ;
    const midX = (b.x0 + b.x1) / 2; const midZ = (b.z0 + b.z1) / 2;
    const hx = (b.x1 - b.x0) / 2; const hz = (b.z1 - b.z0) / 2;
    const reach = hx * Math.abs(dx) + hz * Math.abs(dz);
    const e = k * k * (3 - 2 * k);
    cx[0] = b.x0; cz[0] = b.z0; cx[1] = b.x1; cz[1] = b.z0; cx[2] = b.x1; cz[2] = b.z1; cx[3] = b.x0; cz[3] = b.z1;
    for (let i = 0; i < 4; i++) {
      const rx = cx[i] - midX; const rz = cz[i] - midZ;
      const u = rx * dx + rz * dz;
      const px = rx - u * dx; const pz = rz - u * dz;
      const u2 = u * (1 - e) + reach * 1.2 * e;
      const narrow = 1 - 0.35 * e;
      cx[i] = midX + dx * u2 + px * narrow;
      cz[i] = midZ + dz * u2 + pz * narrow;
    }
    telekinesisHeatColor(collapse.heat, color);
    const fade = 1 - k;
    // The flash scales with the box's own heat: a big faint wash gives a faint flash, never a white-out.
    const flash = reduced ? 1 : 1 + 1.6 * fade * (0.25 + 0.75 * collapse.heat);
    const fill = (0.2 + 0.5 * fade) * flash;
    const edge = (0.9 * fade + 0.1) * flash;
    glow.quad(cx[0], cz[0], cx[1], cz[1], cx[2], cz[2], cx[3], cz[3], color[0], color[1], color[2], fill, fill, fill, fill);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) & 3;
      glow.seg(cx[i], cz[i], cx[j], cz[j], EDGE_HALF_WU, color[0], color[1], color[2], edge);
    }
  }

  function drawBrackets(x, z, r, rgb, alpha) {
    const e = r * 1.25 + 2.5;
    const arm = Math.max(3, e * 0.5);
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sz = -1; sz <= 1; sz += 2) {
        const px = x + sx * e; const pz = z + sz * e;
        marks.seg(px + sx * BRACKET_HALF_WU, pz, px - sx * arm, pz, BRACKET_HALF_WU, rgb[0], rgb[1], rgb[2], alpha);
        marks.seg(px, pz + sz * BRACKET_HALF_WU, px, pz - sz * arm, BRACKET_HALF_WU, rgb[0], rgb[1], rgb[2], alpha);
      }
    }
  }

  function mutedBody(i) {
    return bodies.dv[i] * PATH_SECONDS < bodies.r[i] * MUTED_PATH_RADII + MUTED_PATH_FLOOR_WU;
  }

  const mutedColor = MUTED;
  const stickColor = STICK;

  function drawStreak(entities, s, wallDt, reduced) {
    s.age += wallDt;
    if (s.age >= STREAK_S || s.id == null || !entities) return;
    const body = entities.get(s.id);
    if (!body || !body.pos) { s.age = STREAK_S; return; }
    const k = s.age / STREAK_S;
    const fade = 1 - k;
    const len = (reduced ? 22 : 46) * (1 - 0.5 * k) + 6;
    const half = Math.max(1, Math.min(4, (body.radius || 6) * 0.35)) * (0.6 + 0.4 * fade);
    const hx = body.pos.x; const hz = body.pos.z;
    const tx = hx - s.dirX * len; const tz = hz - s.dirZ * len;
    const nx = -s.dirZ * half; const nz = s.dirX * half;
    const tail = half * 0.2;
    const tnx = -s.dirZ * tail; const tnz = s.dirX * tail;
    const a = 0.85 * fade;
    marks.quad(tx + tnx, tz + tnz, hx + nx, hz + nz, hx - nx, hz - nz, tx - tnx, tz - tnz,
      HOT[0], HOT[1], HOT[2], 0, a, a, 0);
  }

  return {
    group,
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

      const busy = aiming || pending.n > 0 || collapse.n > 0 || easedDepth > 0.002
        || SLOW_TIME_POST_UNIFORMS.uSlowTime.value > 0.002 || drew || streakLive();
      if (!busy) {
        if (SLOW_TIME_POST_UNIFORMS.uSlowTime.value !== 0) SLOW_TIME_POST_UNIFORMS.uSlowTime.value = 0;
        if (group.visible) group.visible = false;
        return false;
      }

      // The one frame clock (worldFrame.js frameClock): wall seconds for this overlay's animation
      // (the sim runs at 0.03x while aiming) and the eased pacing rate, both read once per frame.
      let wallDt = opts && Number.isFinite(opts.wallDt) ? opts.wallDt : 0;
      if (!(wallDt >= 0)) wallDt = 0;
      if (wallDt > MAX_WALL_DT) wallDt = MAX_WALL_DT;
      const reduced = !!(opts && opts.reduced);

      // Slow time: the eased pacing scale if the clock host exposes one, else our own ease to the same ends.
      let depth = slowTimeDepth(opts && Number.isFinite(opts.rate) ? opts.rate : NaN);
      if (!Number.isFinite(depth)) {
        const target = aiming ? 1 : 0;
        const rate = wallDt / ((aiming ? TELEKINESIS_EASE_IN_MS : TELEKINESIS_EASE_OUT_MS) / 1000);
        easedDepth += Math.max(-rate, Math.min(rate, target - easedDepth));
        depth = easedDepth;
      } else easedDepth = depth;
      SLOW_TIME_POST_UNIFORMS.uSlowTime.value = depth * SLOW_TIME_GREY;

      glow.reset(); marks.reset();
      const entities = state && state.entities && typeof state.entities.get === 'function' ? state.entities : null;

      if (aiming) {
        breath = reduced ? 0 : (breath + wallDt / BREATH_PERIOD_S) % 1;
        const breathMul = reduced ? 1 : 1 + 0.14 * Math.sin(breath * Math.PI * 2);
        updateCursor();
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

        const density = telekinesisDensity(boxes);
        const heat = boxes.length ? telekinesisHeat(density) : 0;
        for (let i = 0; i < boxes.length; i++) {
          const b = boxes[i];
          drawPanel(b.x0, b.z0, b.x1, b.z1, heat, b === extra ? extraStrength : 1, breathMul, 1);
        }

        // caught bodies (re-queried at 20 Hz, poses refreshed every frame)
        if (!boxes.length) bodies.n = 0;
        else {
          queryClock += wallDt;
          if (queryClock >= CATCH_QUERY_S || extra) {
            queryClock = 0;
            frame.level = tk.level || 1;
            frame.playerId = state.playerId;
            gatherCaught(state);
          } else refreshPoses(entities);
        }
        telekinesisHeatColor(heat, color);
        const vf = left.held ? left : (tk.vectorFrom || null);
        const dir = vf && cursor.ok ? telekinesisDirection(vf, cursor, null) : null;
        for (let i = 0; i < bodies.n; i++) {
          const muted = dir && mutedBody(i);
          drawBrackets(bodies.x[i], bodies.z[i], bodies.r[i], muted ? mutedColor : color, muted ? 0.5 : 0.95);
        }
        if (dir) {
          // the vector, press point to cursor, then every body's straight path
          const tipX = cursor.x; const tipZ = cursor.z;
          marks.seg(vf.x, vf.z, tipX - dir.x * ARROW_LEN_WU * 0.5, tipZ - dir.z * ARROW_LEN_WU * 0.5,
            STICK_HALF_WU, stickColor[0], stickColor[1], stickColor[2], 0.9);
          marks.arrow(tipX, tipZ, dir.x, dir.z, ARROW_LEN_WU * 1.3, ARROW_HALF_WU * 1.2, stickColor[0], stickColor[1], stickColor[2], 0.95);
          telekinesisHeatColor(heat, color);
          for (let i = 0; i < bodies.n; i++) {
            const muted = mutedBody(i);
            const len = Math.min(PATH_MAX_WU, bodies.dv[i] * PATH_SECONDS);
            const rgb = muted ? mutedColor : color;
            const a = muted ? 0.4 : 0.85;
            const sx = bodies.x[i] + dir.x * (bodies.r[i] * 1.25 + 2.5);
            const sz = bodies.z[i] + dir.z * (bodies.r[i] * 1.25 + 2.5);
            const ex = bodies.x[i] + dir.x * len; const ez = bodies.z[i] + dir.z * len;
            if (len < ARROW_LEN_WU * 1.5) continue;
            marks.seg(sx, sz, ex - dir.x * ARROW_LEN_WU * 0.4, ez - dir.z * ARROW_LEN_WU * 0.4, PATH_HALF_WU, rgb[0], rgb[1], rgb[2], a * 0.8);
            marks.arrow(ex, ez, dir.x, dir.z, ARROW_LEN_WU, ARROW_HALF_WU, rgb[0], rgb[1], rgb[2], Math.min(1, a + 0.1));
          }
        }
      } else {
        // not aiming: stale drag state must not survive into the next aim
        if (right.held || left.held) { right.held = false; left.held = false; }
        pending.n = 0; pending.hidden = 0;
        bodies.n = 0;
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
      scene.remove(group);
      for (const m of [glow.mesh, marks.mesh]) { m.geometry.dispose(); m.material.dispose(); }
      SLOW_TIME_POST_UNIFORMS.uSlowTime.value = 0;
    },
    /** Test seam: the live pointer state. */
    _debug: { right, left, cursor, screen, pending, collapse, bodies, boxes },
  };

  function streakLive() {
    for (let i = 0; i < MAX_STREAKS; i++) if (streaks[i].age < STREAK_S) return true;
    return false;
  }
}
