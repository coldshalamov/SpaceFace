// The pointer: ONE world-space object that is the mouse cursor in flight and, on a lock, becomes the
// selection circle (owner, sel.targeting S4). Read-only: it draws what the sim selected
// (`state.player.targetId`) and what the input layer reports about the leash
// (`state.render.pointerLeash`), and never writes sim state.
//
// The marks are the truth and never ease; only the light between them travels.
//
//   free     the blue neon-clockwork pointer instrument (freePointer.js) at the mouse position, shown only
//            once the mouse has one. It replaces the platform cursor (the OS image is hidden while this
//            draws; `state.render.worldPointerLive` tells the UI layer so).
//   sweep    the first 120 ms of a lock. The sigil's rim and the lead glyph are already on the target; a
//            tapered stroke runs to the rim, the teeth close round from where it lands, and the pointer
//            folds to its centre point, which stays at the mouse because the rope still reads it.
//   locked   the selection sigil under the hull (hostile red, object gray, game focus blue) and a HARD
//            lead glyph (thin cross inside a diamond, dark under-stroke) where the guns meet the target:
//            the target's presented position plus the sim's `state.player.aimLead` (dx, dz), or the
//            target centre when there is no lead. Dragging the leash pulls a taut strand out of the
//            glyph; the glyph itself stays on the aim. Hit ticks (shield white, hull red, kill lamp-hot;
//            130 ms, kill 240 ms) flash on the glyph, or on the free pointer when nothing is locked.
//   let go   the whole instrument is open at the mouse the same frame while the sigil folds away.
//
// While telekinesis is aiming, the mouse is the aim: the instrument opens there and the glyph leaves.
// Nothing travels across frames the player did not see (menu, pad, cards, death).
//
// One instanced quad draw above the world, with the sigil's own ink and light below the hull.

import * as THREE from 'three';
import { resolveVfxAccessibilityProfile } from './vfxAccessibility.js';
import { createPointerRay } from '../core/pointerRay.js';
import { POINTER_LEASH, leashBreakPx } from '../ui/pointerLeash.js';
import { presentedXZ } from './frameView.js';
import { createFreePointer, FREE_POINTER, POINTER_INK } from './freePointer.js';
import { createSightMarks } from './verbMarks.js';
import { createMarksFade } from './frameMarks.js';
import {
  PALETTE, SelectionSigil, SIGIL_CLASS, SIGIL_OBJECT_SCALE, SIGIL_RADIUS_SCALE, resolveSelectionSigil,
  sigilRadius,
} from './selectionSigil.js';

// The leash numbers live in one table beside the spring that uses them (src/ui/pointerLeash.js). The
// input layer writes `state.render.pointerLeash = { x, y, max }` each frame: the offset of the pointer
// from the lock point in screen pixels (y down) and the break distance in pixels.
export { POINTER_LEASH, leashBreakPx };

export const RETICLE = Object.freeze({
  sweepS: 0.12,
  y: 0, // the plane the mouse ray and the guns both use, so a tilted camera cannot shift the mark
  renderOrder: 46,
});

const N_STROKE = 8;
const N_FLECK = 6;
const N_TAIL = 14;
const I_STROKE = 0;
const I_FLECK = I_STROKE + N_STROKE;
const I_TAIL = I_FLECK + N_FLECK;
const I_GLYPH = I_TAIL + N_TAIL;
const I_TICK = I_GLYPH + 1;
const N_LIT = I_TICK + 1;
export const RETICLE_PARTICLES = N_LIT + 1; // one final slot for the free pointer
// Where each fleck leaves the stroke (0 tail, 1 head), how far it shears off, and its length.
const FLECKS = Object.freeze([
  [0.97, 0.30, 0.9], [0.90, -0.85, 0.5], [0.80, 1.0, 0.7],
  [0.71, -0.45, 1.0], [0.60, 0.65, 0.35], [0.46, -1.0, 0.6],
]);

const SHAPE_GLYPH = 1, SHAPE_TICK = 2, SHAPE_POINTER = 3;
const GLYPH_PX = 34;
const TICK_PX = 54;
export const HIT_TICK_S = Object.freeze({ shield: 0.13, hull: 0.13, kill: 0.24 });
const HIT_RANK = { shield: 1, hull: 2, kill: 3 };
const HIT_COLOR = {
  shield: new THREE.Color(0.86, 0.96, 1.0),
  hull: new THREE.Color(1.0, 0.24, 0.2),
  kill: new THREE.Color(1.0, 0.85, 0.55),
};
const GLYPH_COLOR = new THREE.Color(0.9, 0.98, 1.0);

const MARK_VERT = /* glsl */`
attribute vec4 aMark;
attribute vec4 aColor;
uniform vec2 uRes;
uniform vec2 uPixelScale;
varying vec2 vCorner;
varying float vShape;
varying float vPx;
varying float vAlpha;
varying vec3 vTint;
void main() {
  vAlpha = aColor.w;
  vTint = aColor.rgb;
  vShape = aMark.w;
  vPx = aMark.z;
  vCorner = position.xy;
  vec4 world = vec4(aMark.x, ${RETICLE.y.toFixed(1)}, aMark.y, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * world;
  if (aColor.w < 0.0) {
    vec4 tip = projectionMatrix * modelViewMatrix * vec4(aMark.z, world.y, aMark.w, 1.0);
    vec2 span = (tip.xy / tip.w - gl_Position.xy / gl_Position.w) / uPixelScale;
    vec2 across = vec2(-span.y, span.x) / max(length(span), .001);
    gl_Position = mix(gl_Position, tip, position.x * .5 + .5);
    // A brighter span is a wider one, so a stroke tapers with its light.
    gl_Position.xy += across * position.y * mix(3.2, 6.0, min(1.0, -aColor.w)) * uPixelScale * gl_Position.w;
    return;
  }
  if (vShape > 2.5) {
    // The pointer is placed on the glass, at the very pixel the mouse is on.
    gl_Position = vec4(aMark.xy + vCorner * vPx / uRes, 0.0, 1.0);
    return;
  }
  gl_Position.xy += vCorner * vPx * uPixelScale * gl_Position.w;
}
`;

const MARK_FRAG = /* glsl */`
precision highp float;
varying float vAlpha;
varying vec3 vTint;
varying vec2 vCorner;
varying float vShape;
varying float vPx;
uniform float uDpr;
${POINTER_INK}
// Distance (in CSS px) from p to the segment a-b.
float segPx(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a; vec2 ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
void main() {
  if (vAlpha < 0.0) {
    // Constant screen-space width. Interpolated endpoints meet exactly,
    // and the penumbra keeps the current legible against white metal.
    float d = abs(vCorner.y);
    float aa = max(.035, .5 * fwidth(vCorner.y));
    float filament = 1.0 - smoothstep(.17-aa, .17+aa, d);
    float scatter = exp(-d*d*5.8);
    float ink = (1.0-smoothstep(.27, .88, d)) * .62;
    gl_FragColor = vec4(vTint * (.56*scatter + .93*filament) + .26*filament, ink) * -vAlpha;
    return;
  }
  if (vShape > 2.5) {
    drawPointer(vec2(vCorner.x, -vCorner.y) * (0.5 * vPx));
    return;
  }
  // Hard glyphs: coverage from exact line distances, a firm dark under-stroke around a lit line,
  // so they read on a light shaft and on tan decking alike. Lit adds light, ink takes it away.
  vec2 p = vCorner * (0.5 * vPx); // CSS px from the centre, y up
  float aa = 0.75 / uDpr;
  float lit = 0.0;
  float ink = 0.0;
  float dia = abs(abs(p.x) + abs(p.y) - 13.0) * 0.70710678;
  if (vShape < 1.5) {
    // Lead glyph: thin cross (arms 5 px, 2 px gap at the centre) inside a diamond.
    vec2 ap = abs(p);
    float arm = min(segPx(ap, vec2(2.0, 0.0), vec2(7.0, 0.0)), segPx(ap, vec2(0.0, 2.0), vec2(0.0, 7.0)));
    float d = min(dia, arm);
    lit = 1.0 - smoothstep(0.75 - aa, 0.75 + aa, d);
    ink = (1.0 - smoothstep(2.25 - aa, 2.25 + aa, d)) * 0.88;
  } else {
    // Hit ticks: three short marks standing off the diamond, and the diamond itself flashed.
    float t = 1e3;
    for (int i = 0; i < 3; i++) {
      float ang = -1.5707963 + float(i) * 2.0943951;
      vec2 dir = vec2(cos(ang), sin(ang));
      t = min(t, segPx(p, dir * 17.0, dir * 22.0));
    }
    float d = min(dia, t);
    lit = 1.0 - smoothstep(1.1 - aa, 1.1 + aa, d);
    ink = (1.0 - smoothstep(2.6 - aa, 2.6 + aa, d)) * 0.7;
  }
  if (vAlpha <= 0.002 || (lit <= 0.002 && ink <= 0.002)) discard;
  gl_FragColor = vec4(vTint * lit * vAlpha, ink * vAlpha);
}
`;

function easeOut(t) { const u = 1 - Math.min(1, Math.max(0, t)); return 1 - u * u * u; }

export function createTargetReticle({
  scene = null,
  eventTarget = (typeof window !== 'undefined' ? window : null),
  raycast = null,        // helpers.raycastToPlane(ndc, out) -> { x, z } global world, or falsy
  cursorRay = createPointerRay(raycast), pointerScreen = null,
  resolve = resolveSelectionSigil, // who is selected: (state) => {id, x, z, radius, klass} | null
  onLockCue = null,      // (phase, {id, klass}) on a lock transition: 'sweep' | 'land' | 'break'
} = {}) {
  const sigil = new SelectionSigil(scene);
  // The hand-open / death hide (frameMarks.js): one fade scalar for the sigil, pointer and lead glyph.
  const marksFade = createMarksFade();

  const pointer = createFreePointer();
  const sight = createSightMarks(THREE, RETICLE_PARTICLES);
  const { geometry } = sight;
  const alphas = new Float32Array(N_LIT);
  const viewport = new THREE.Vector4();
  const pixelScale = new THREE.Vector2(1 / 1280, 1 / 800);
  const material = new THREE.ShaderMaterial({
    name: 'sf-target-reticle',
    uniforms: { ...pointer.uniforms, uPixelScale: { value: pixelScale } },
    vertexShader: MARK_VERT,
    fragmentShader: MARK_FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    // Premultiplied "over": light adds, and each mark's dark under-stroke writes alpha, so it takes
    // light away. Nothing flips with the background.
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    toneMapped: false,
  });
  const points = new THREE.Mesh(geometry, material);
  // Match point-sprite sizing even when the flight render target is scaled.
  points.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(viewport);
    const dpr = material.uniforms.uDpr.value;
    pixelScale.set(dpr / Math.max(1, viewport.z), dpr / Math.max(1, viewport.w));
  };
  points.frustumCulled = false;
  points.renderOrder = RETICLE.renderOrder;
  points.visible = false;
  points.name = 'sf-target-reticle';
  const group = new THREE.Group();
  group.name = 'sf-target-reticle-group';
  group.add(points);
  if (scene && scene.add) scene.add(group);

  // ---- main-thread pointer (the sim's aimWorld lags at near-freeze) ----
  const screen = pointerScreen || { x: 0, y: 0, has: false };
  const ndc = cursorRay.ndc;
  const hit2 = { x: 0, z: 0 };
  const cursor = { x: 0, z: 0, nx: 0, ny: 0, ok: false, wpp: 0.5 }; // ground hit, and the ray's own NDC
  const pl = { x: 0, z: 0 };       // pointer, local frame
  const tl = { x: 0, z: 0 };       // target, local frame
  const subject = { id: null, x: 0, z: 0, radius: 6, klass: SIGIL_CLASS.CARGO, hailGlyph: false };
  let stateRef = null;
  function onMove(e) {
    if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) { screen.x = e.clientX; screen.y = e.clientY; screen.has = true; }
  }
  function onLeave() { screen.has = false; }
  const events = pointerScreen ? [] : [['mousemove', onMove], ['mousedown', onMove], ['blur', onLeave]];
  if (eventTarget && eventTarget.addEventListener) {
    for (const [type, fn] of events) eventTarget.addEventListener(type, fn, { passive: true, capture: true });
  }

  function updateCursor(frame) {
    cursor.ok = false;
    if (!raycast || !screen.has || typeof window === 'undefined' || !(window.innerWidth > 0) || !(window.innerHeight > 0)) return;
    const h = cursorRay.screenToGround(screen.x, screen.y,
      window.innerWidth, window.innerHeight, stateRef, false, frame);
    if (!h || !Number.isFinite(h.x) || !Number.isFinite(h.z)) return;
    cursor.x = h.x; cursor.z = h.z; cursor.ok = true;
    cursor.nx = ndc.x; cursor.ny = ndc.y;
    // World units per screen pixel at the pointer: one more ground hit a pixel to the right.
    ndc.x += 2 / window.innerWidth;
    const h2 = raycast(ndc, hit2);
    if (h2 && Number.isFinite(h2.x) && Number.isFinite(h2.z)) {
      const w = Math.hypot(h2.x - cursor.x, h2.z - cursor.z);
      if (w > 1e-4) cursor.wpp += (w - cursor.wpp) * 0.5;
    }
  }

  // ---- state machine ----
  let mode = 'free';           // free | sweep | locked
  let lockId = null;
  let lockKlass = SIGIL_CLASS.HOSTILE;
  let lockRadius = 6;
  let sweepT = 1;
  let startX = 0; let startZ = 0;
  let cx = 0; let cz = 0;      // the pointer when free, the stroke's head in a sweep, else target + lean
  let leanX = 0; let leanZ = 0;
  let fold = 0;                // 0 the whole instrument at the mouse, 1 only its centre point
  let unseen = false;          // the last frame drew no pointer, so nothing may travel out of it
  let clock = 0;               // the frame clock's wall time (opts.wallT), copied in each update
  let sigilOn = false;
  let foldId = null;           // the lock whose circle is folding away
  // The lock's sound twin: 'land' heard exactly once per lock (the sigil bloom), no matter how
  // many frames the lock is held. Reset on every new lock and drop.
  let lockLanded = false;
  function fireLockCue(phase, id) {
    if (typeof onLockCue !== 'function') return;
    try { onLockCue(phase, { id: id === undefined ? lockId : id, klass: lockKlass }); }
    catch (_) { /* a cue must never break the pointer */ }
  }
  function landLock() {
    if (lockLanded) return;
    lockLanded = true;
    fireLockCue('land');
  }
  const lockPrimary = new THREE.Color();
  let live = false;
  let hitKind = null; let hitT = 9;     // the last landed hit and its age (wall seconds)
  const glyph = { x: 0, z: 0, on: false };
  const stroke = { x: 0, z: 0 };        // where the acquisition stroke meets the rim, this frame

  /** A hit the player landed (combat:damage / entity:killed receipts): flash the ticks on the glyph. */
  function noteHit(kind) {
    const rank = HIT_RANK[kind];
    if (!rank) return;
    const live = hitKind && hitT < HIT_TICK_S[hitKind];
    if (live && HIT_RANK[hitKind] > rank) return;
    hitKind = kind; hitT = 0;
  }
  function noteDamage(p) {
    const me = stateRef && stateRef.playerId;
    if (!p || me == null || p.attackerId !== me || p.targetId === me) return;
    if (p.applied === 0 && !(p.shieldDamage > 0)) return;
    noteHit(p.shieldHit && p.shieldDamage > 0 ? 'shield' : 'hull');
  }
  function noteKilled(p) {
    const me = stateRef && stateRef.playerId;
    if (!p || me == null || p.killerId !== me || p.id === me) return;
    noteHit('kill');
  }

  function setLockColors(klass) {
    // The sigil owns the palette; the stroke and the strand use the same hex, so all of it is one colour.
    lockPrimary.setHex((PALETTE[klass] || PALETTE[SIGIL_CLASS.CARGO]).primary);
  }
  setLockColors(lockKlass);

  function putShape(i, x, z, a, px, c) {
    alphas[i] = a;
    sight.add(x, z, px, i === I_GLYPH ? SHAPE_GLYPH : SHAPE_TICK, c.r, c.g, c.b, a);
  }

  function resolveSubject(st, localize) {
    const s = resolve(st);
    if (!s) return null;
    subject.id = s.id; subject.radius = s.radius; subject.klass = s.klass; subject.reach = s.reach || null;
    subject.hailGlyph = s.hailGlyph === true; // the blue sigil's broadcast glyph rides the same verdict
    subject.fKey = s.fKey === true; // the sigil lights the rope-prompt F only when F is the key the player can press
    localize(s.x, s.z, tl);
    subject.x = tl.x; subject.z = tl.z;
    return subject;
  }

  // A lock that ends because the body is gone (dead, removed, cloaked, no longer drawn) drops this
  // frame; only a lock the player let go of folds away, still riding its body. `foldId` is that lock.
  function dropSigil(state, localize, step) {
    const settings = state.settings;
    const stillPicked = foldId != null && state.player && state.player.targetId === foldId;
    const body = foldId != null && state.entities && state.entities.get ? state.entities.get(foldId) : null;
    const drawn = body && body.alive !== false && presentedXZ(state, body, tl);
    if (drawn) { localize(tl.x, tl.z, tl); sigil.moveTo(tl.x, tl.z); }
    sigil.clear(stillPicked || !drawn ? 0 : step, settings);
    if (!sigil.mesh || !sigil.mesh.visible) { sigilOn = false; foldId = null; }
  }

  function hide() {
    if (points.visible) points.visible = false;
    pointer.hide();
    if (sigilOn) { sigil.clear(0, null); sigilOn = false; }
    freeNow();
  }

  function freeNow() {
    mode = 'free'; lockId = null; lockLanded = false; sweepT = 1; fold = 0; leanX = leanZ = 0;
  }

  function adoptLock(sub) {
    lockId = sub.id; lockKlass = sub.klass; lockRadius = sub.radius;
    setLockColors(lockKlass);
    lockLanded = false; leanX = leanZ = 0;
  }

  let lastState = null;
  let updates = 0; let lastFlightOn = false;
  function update(state, localize, opts = null) {
    stateRef = state;
    lastState = state;
    updates++;
    const reduced = !!(opts && opts.reduced);
    // The one frame clock (worldFrame.js frameClock): this is a UI piece, so it steps on wall time and
    // stays live while the world is held or in slow time. No private clock.
    const step = Math.min(Math.max(Number(opts && opts.wallDt) || 0, 0), 0.1);
    // The card-screen hide: one verdict for the sigil, the free pointer and the hard lead glyph. The
    // fade is stepped on the same wall clock so it leaves while the world is held behind the cards.
    const marks = marksFade.update(state, step);
    sigil.setFade(marks);
    sight.reset();
    alphas.fill(0);
    if (opts && Number.isFinite(opts.wallT)) clock = opts.wallT;
    sigil.setBeat(opts && opts.wallT);
    const toolAim = !!(state && state.player && state.player.telekinesis?.phase === 'aim');
    material.uniforms.uDpr.value = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    const flightOn = typeof document !== 'undefined' && document.body
      && document.body.classList.contains('sf-flight-pointer');
    if (hitKind) hitT += step;   // ages on wall time whether or not the world pointer is drawn
    const render = state && state.render;
    lastFlightOn = !!flightOn;
    if (!state || !state.player) {
      pointer.hide();
      if (live || points.visible || sigilOn) hide();
      live = false; unseen = true;
      if (render && render.worldPointerLive) render.worldPointerLive = false;
      if (render && render.pointerWorld) render.pointerWorld.ok = false;
      return false;
    }
    if (!flightOn) {
      pointer.hide();
      // No mouse pointer to draw (stick or auto-target play, an unfocused page, a pad), but a
      // selection still owns its circle: the lock is the selection's, not the cursor's.
      live = false; unseen = true;
      if (render && render.worldPointerLive) render.worldPointerLive = false;
      if (render && render.pointerWorld) render.pointerWorld.ok = false;
      const only = resolveSubject(state, localize);
      if (only) {
        // No pointer, no sweep to hear: the lock lands with the sigil, once per lock.
        if (only.id !== lockId) adoptLock(only);
        landLock(); // also a lock whose sweep the menu or the pad cut short
        mode = 'locked'; cx = only.x; cz = only.z;
        sweepT = 1; fold = 1; leanX = leanZ = 0;
        sigil.setSubject(only, only.x, only.z, step, state.settings);
        sigilOn = true;
        // Pad, touch and combat-stick play: no pointer to draw, but the lock still shows where the
        // guns meet the target and flashes landed hits, on the same glyph the mouse sees.
        placeGlyph(only, reduced, marks, toolAim);
        points.visible = sight.flush();
      } else {
        const aw = state.input && state.input.aimWorld;
        const flashing = hitKind && hitT < HIT_TICK_S[hitKind] && aw && Number.isFinite(aw.x) && Number.isFinite(aw.z);
        if (flashing) {
          // No lock, but a landed hit still confirms at the gunsight (pad, stick, autofire).
          localize(aw.x, aw.z, pl); cx = pl.x; cz = pl.z; mode = 'free';
          placeGlyph(null, reduced, marks);
          points.visible = sight.flush();
        } else if (points.visible) points.visible = false;
        if (lockId != null) { foldId = lockId; fireLockCue('break', foldId); freeNow(); }
        if (sigilOn) dropSigil(state, localize, step);
      }
      return false;
    }
    // Coming back from a menu, the pad, the cards or a death shows the current marks at once.
    const snap = reduced || unseen || marks < 1;
    unseen = marks < 1;
    updateCursor(opts?.frame);
    if (cursor.ok) localize(cursor.x, cursor.z, pl);
    // The world point under the pointer, for the camera's telekinesis framing (global, wall time).
    if (render) {
      const pw = render.pointerWorld || (render.pointerWorld = { x: 0, z: 0, ok: false });
      pw.ok = cursor.ok; if (cursor.ok) { pw.x = cursor.x; pw.z = cursor.z; }
    }

    const sub = resolveSubject(state, localize);

    if (sub && sub.id !== lockId) {
      // A new lock: the stroke leaves the mouse, or wherever the last one had got to.
      const fromMouse = mode === 'free';
      startX = fromMouse ? (cursor.ok ? pl.x : sub.x) : cx;
      startZ = fromMouse ? (cursor.ok ? pl.z : sub.z) : cz;
      adoptLock(sub);
      sweepT = snap ? 1 : 0;
      mode = snap ? 'locked' : 'sweep';
      sigil.setEntry(startX - sub.x, startZ - sub.z);
      // The sweep is the sound of the stroke flying out; with nothing flying, the lock is heard
      // landing with the sigil instead.
      if (snap) landLock(); else fireLockCue('sweep');
    } else if (!sub && lockId != null) {
      // The lock dropped. The instrument is whole at the mouse this frame; only the sigil folds.
      foldId = lockId;
      fireLockCue('break', foldId);
      freeNow();
    } else if (sub && sub.klass !== lockKlass) {
      lockKlass = sub.klass; setLockColors(lockKlass); // a held contact turned hostile, or stood down
    }

    const wpp = cursor.wpp;
    if (mode === 'free') {
      if (cursor.ok) { cx = pl.x; cz = pl.z; }
    } else {
      // Leash lean: the reported offset (screen px, y down) read through a short follow.
      const lp = render && render.pointerLeash;
      let lx = 0; let lz = 0;
      if (lp && Number.isFinite(lp.x) && Number.isFinite(lp.y)) { lx = lp.x * wpp; lz = lp.y * wpp; }
      const cap = sigilRadius(lockRadius, lockKlass === SIGIL_CLASS.CARGO ? SIGIL_RADIUS_SCALE * SIGIL_OBJECT_SCALE : SIGIL_RADIUS_SCALE) * POINTER_LEASH.leanMaxRadii;
      const m = Math.hypot(lx, lz);
      if (m > cap && m > 1e-6) { lx *= cap / m; lz *= cap / m; }
      const f = reduced ? 1 : 1 - Math.exp(-step / POINTER_LEASH.followTauS);
      leanX += (lx - leanX) * f; leanZ += (lz - leanZ) * f;
      if (mode === 'sweep') {
        sweepT = snap ? 1 : Math.min(1, sweepT + step / RETICLE.sweepS);
        // The stroke lands on the rim nearest to where it came from, on the body as drawn now.
        const dx = startX - sub.x; const dz = startZ - sub.z;
        const dist = Math.hypot(dx, dz);
        const rim = Math.min(1, sigilRadius(lockRadius, lockKlass === SIGIL_CLASS.CARGO ? SIGIL_RADIUS_SCALE * SIGIL_OBJECT_SCALE : SIGIL_RADIUS_SCALE) * 0.93 / Math.max(dist, 1e-6));
        stroke.x = sub.x + dx * rim; stroke.z = sub.z + dz * rim;
        const e = easeOut(sweepT);
        cx = startX + (stroke.x - startX) * e;
        cz = startZ + (stroke.z - startZ) * e;
        if (sweepT >= 1) { mode = 'locked'; landLock(); }
      }
      if (mode === 'locked') { cx = sub.x + leanX; cz = sub.z + leanZ; }
    }
    fold = mode === 'free' || toolAim ? 0 : snap ? 1 : Math.min(1, fold + step / RETICLE.sweepS);

    // ---- the sigil ----
    if (sub) {
      sigil.setSubject(sub, sub.x, sub.z, step, state.settings);
      sigilOn = true;
    } else if (sigilOn) {
      dropSigil(state, localize, snap ? 0 : step);
    }

    // ---- the marks, in painter order: travelling light, the glyph, then the pointer ----
    draw(step, reduced, wpp, sub, marks, toolAim);
    if (pointer.visible) sight.add(cursor.nx, cursor.ny, 2 * FREE_POINTER.halfPx, SHAPE_POINTER, 1, 1, 1, 1);
    const show = cursor.ok || mode !== 'free';
    points.visible = sight.flush() && show;
    // Only what is drawn may replace the platform cursor: over the cards or a dead ship it comes back.
    live = pointer.visible;
    if (render) render.worldPointerLive = live;
    return show;
  }

  // The hard lead glyph: where the guns meet the target (presented position + the sim's lead), the
  // target centre when there is no lead. It is there at full strength on the first frame of a lock and
  // never moves with the leash, because the guns do not. It leaves while telekinesis is aiming. Hit
  // ticks ride the same point, or the free pointer when nothing is locked.
  function leadOffset(sub) {
    const rec = lastState && lastState.player && lastState.player.aimLead;
    const led = rec && rec.valid === true && rec.targetId === sub.id && Number.isFinite(rec.dx) && Number.isFinite(rec.dz);
    return led ? rec : null;
  }
  function placeGlyph(sub, reduced, marks = 1, toolAim = false) {
    glyph.on = !!sub && !toolAim;
    if (sub) {
      const led = leadOffset(sub);
      glyph.x = sub.x + (led ? led.dx : 0);
      glyph.z = sub.z + (led ? led.dz : 0);
    }
    if (glyph.on) putShape(I_GLYPH, glyph.x, glyph.z, marks, GLYPH_PX, GLYPH_COLOR);
    else alphas[I_GLYPH] = 0;
    const tickLen = hitKind ? HIT_TICK_S[hitKind] : 0;
    if (hitKind && hitT < tickLen) {
      const fade = (reduced ? 1 : 1 - (hitT / tickLen) * 0.6) * marks;
      putShape(I_TICK, sub ? glyph.x : cx, sub ? glyph.z : cz, fade, TICK_PX, HIT_COLOR[hitKind]);
    } else {
      alphas[I_TICK] = 0;
      if (hitKind && hitT >= tickLen) hitKind = null;
    }
  }

  function draw(step, reduced, wpp, sub, marks, toolAim) {
    const flashCalm = resolveVfxAccessibilityProfile(stateRef?.settings).flashOpacityScale < 1;
    if (cursor.ok) {
      pointer.draw((cursor.nx + 1) / 2 * window.innerWidth, (1 - cursor.ny) / 2 * window.innerHeight,
        step, clock, marks, fold, reduced, flashCalm);
    } else pointer.hide();

    const gain = (flashCalm ? .48 : 1) * marks;
    if (mode === 'sweep') {
      // One tapered stroke from the mouse to the rim. Its tail leaves late and arrives with the head,
      // where the sigil's teeth take over. Flecks shear off behind the head and fall away.
      const head = easeOut(sweepT), tail = easeOut((sweepT - .35) / .65);
      const dx = stroke.x - startX, dz = stroke.z - startZ, reach = Math.hypot(dx, dz);
      if (reach * (head - tail) > .4 * wpp) {
        let x = startX + dx * tail, z = startZ + dz * tail;
        for (let t = 0; t < N_STROKE; t++) {
          const k = (t + 1) / N_STROKE, at = tail + (head - tail) * k;
          const ex = startX + dx * at, ez = startZ + dz * at;
          const a = alphas[I_STROKE + t] = gain * .95 * k;
          sight.filament(x, z, ex, ez, lockPrimary, a);
          x = ex; z = ez;
        }
        const ux = dx / reach, uz = dz / reach;
        for (let f = 0; f < N_FLECK; f++) {
          const fleck = FLECKS[f], place = fleck[0], shear = fleck[1], size = fleck[2];
          const at = tail + (head - tail) * place;
          const off = shear * wpp * (3 + 11 * sweepT), length = size * wpp * (9 - 5 * sweepT);
          const fx = startX + dx * at - uz * off, fz = startZ + dz * at + ux * off;
          const a = alphas[I_FLECK + f] = gain * (.35 + .5 * size) * (1 - sweepT);
          sight.filament(fx, fz, fx - (ux + uz * shear * .4) * length, fz - (uz - ux * shear * .4) * length, lockPrimary, a);
        }
      }
    }

    // A dragged leash pulls a bowed strand out of the aim point. Current runs back toward the aim,
    // and the last span ends exactly on the glyph.
    const lean = Math.hypot(leanX, leanZ);
    if (mode === 'locked' && sub && !toolAim && lean > .35 * wpp) {
      const led = leadOffset(sub);
      const aimX = sub.x + (led?.dx || 0), aimZ = sub.z + (led?.dz || 0);
      const sag = Math.min(.12, lean * .0015);
      const load = gain * Math.min(1, lean / (6 * wpp + 1e-6));
      let x = aimX + leanX, z = aimZ + leanZ;
      for (let t = 0; t < N_TAIL; t++) {
        const k = (t + 1) / N_TAIL;
        const bow = Math.sin(k * Math.PI) * sag;
        const ex = aimX + leanX * (1 - k) - leanZ * bow, ez = aimZ + leanZ * (1 - k) + leanX * bow;
        const wave = reduced ? .5 : .5 + .5 * Math.cos(6.283185 * k - clock * 6);
        const a = alphas[I_TAIL + t] = load * (.29 + .24 * k + .37 * wave * wave);
        sight.filament(x, z, ex, ez, lockPrimary, a);
        x = ex; z = ez;
      }
    }

    placeGlyph(sub, reduced, marks, toolAim);
  }

  return {
    group,
    sigil,
    update,
    noteDamage,
    noteKilled,
    /** World rebase: the local frame moved under everything this owns. */
    reproject(dx, dz) {
      if (!dx && !dz) return;
      cx += dx; cz += dz; startX += dx; startZ += dz;
      sigil.reproject(dx, dz);
    },
    dispose() {
      if (eventTarget && eventTarget.removeEventListener) {
        for (const [type, fn] of events) eventTarget.removeEventListener(type, fn, { capture: true });
      }
      group.removeFromParent();
      geometry.dispose();
      material.dispose();
      sigil.dispose();
    },
    _debug: {
      get mode() { return mode; },
      get lockId() { return lockId; },
      get updates() { return updates; },
      get holds() { const h = lastState && lastState.render && lastState.render.loadSession && lastState.render.loadSession.holds; return h ? { vfxFrozen: h.vfxFrozen === true } : null; },
      get flightOn() { return lastFlightOn; },
      get sigilOn() { return sigilOn; },
      get core() { return { x: cx, z: cz }; },
      get lean() { return { x: leanX, z: leanZ }; },
      get fold() { return fold; },
      get glyph() { return { x: glyph.x, z: glyph.z, on: glyph.on, alpha: alphas[I_GLYPH] }; },
      get tick() { return { kind: hitKind, t: hitT, alpha: alphas[I_TICK] }; },
      I_STROKE, I_FLECK, I_TAIL, I_GLYPH, I_TICK,
      points,
      alphas,
      get pointerVisible() { return pointer.visible; },
      screen,
    },
  };
}

/**
 * One throwaway pointer + selection circle for the startup shader warm-up (vfx.js salvo): the real
 * materials, every part visible, so the programs link before the first Tab instead of inside the
 * frame that draws the lock.
 */
export function createTargetReticlePrecompile() {
  const reticle = createTargetReticle({ scene: null, eventTarget: null });
  const group = new THREE.Group();
  group.name = 'SF_Precompile_TargetReticle';
  reticle._debug.points.visible = true;
  group.add(reticle.group);
  reticle.sigil.setSubject({ id: -1, radius: 8, klass: SIGIL_CLASS.HOSTILE }, 0, 0, 0, null);
  if (reticle.sigil.mesh) group.add(reticle.sigil.mesh);
  return group;
}
