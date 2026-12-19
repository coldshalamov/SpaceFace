// The pointer: the mouse's aim instrument in flight, and the hand that carries a selection into the
// selection circle (owner, sel.targeting S4; FX-50). Read-only: it draws what the sim selected
// (`state.player.targetId`) and what the input layer reports about the leash
// (`state.render.pointerLeash`), and never writes sim state.
//
//   aim      the blue neon-clockwork pointer instrument (freePointer.js) sits on the true pointer
//            position in EVERY state, locked or not: the guns aim at the cursor (targetTruth.js), so
//            the instrument never leaves it. It replaces the platform cursor (the OS image is hidden
//            while this draws; `state.render.worldPointerLive` tells the UI layer so). It trails one
//            tapered neon stroke through the pointer's actual recent samples, shedding metal dust.
//   carry    on a new lock one tapered stroke runs from the pointer (or, on a rapid change, from
//            wherever the previous carry's head is now) to the rim of the selected body, ~120 ms,
//            shedding flecks. Nothing about aim moves: the input origin and its hit test are not
//            touched. Reduced motion, a hidden frame or a fading screen skip the carry.
//   locked   the stroke has landed: the selection sigil's own teeth assemble from the landing point
//            behind one capture wave (selectionSigil.js), hostile red, object gray, game focus blue.
//            A HARD lead glyph (thin cross inside a diamond, dark under-stroke) sits where the guns
//            meet the target: the target's presented position plus the sim's `state.player.aimLead`
//            (dx, dz), or the target centre when there is no lead. The glyph leans along the leash
//            offset with a stretched tail back to the centre. Hit ticks (shield white, hull red, kill
//            lamp-hot; 130 ms, kill 240 ms) flash on the glyph, or on the pointer when nothing is locked.
//   leave    on a switch the old circle goes at once; on a release it folds in ~120 ms. Nothing flies
//            back: the aim instrument was on the pointer all along.
//
// One instanced quad draw above the world, with separate depth-tested ink and light under the hull.

import * as THREE from 'three';
import { resolveVfxAccessibilityProfile } from './vfxAccessibility.js';
import { createPointerRay } from '../core/pointerRay.js';
import { POINTER_LEASH, leashBreakPx } from '../ui/pointerLeash.js';
import { presentedXZ } from './frameView.js';
import { createFreePointer, FREE_POINTER, POINTER_INK } from './freePointer.js';
import { createSightMarks } from './verbMarks.js';
import { createMarksFade } from './frameMarks.js';
import { PALETTE, SelectionSigil, SIGIL_CLASS, resolveSelectionSigil, sigilRadius } from './selectionSigil.js';

// The leash numbers live in one table beside the spring that uses them (src/ui/pointerLeash.js). The
// input layer writes `state.render.pointerLeash = { x, y, max }` each frame: the offset of the pointer
// from the lock point in screen pixels (y down) and the break distance in pixels.
export { POINTER_LEASH, leashBreakPx };

export const RETICLE = Object.freeze({
  sweepS: 0.12,        // the carry: pointer to rim, the whole decorative travel
  y: 3,
  renderOrder: 46,
});

const N_CORE = 1;
const N_TRAIL = 8;     // carry stroke spans, head first, tapering
const N_TAIL = 14;     // the leash load path
const N_DUST = 8;      // flecks sheared off the carry stroke
const I_CORE = 0;
const I_TRAIL = N_CORE;
const I_TAIL = I_TRAIL + N_TRAIL;
const I_DUST = I_TAIL + N_TAIL;
const I_GLYPH = I_DUST + N_DUST;
const I_TICK = I_GLYPH + 1;
const N_LIT = I_TICK + 1;
// Only the stroke's head spark needs separate ink. Filaments and glyphs carry their own keyline.
const UNDER_SCALE = 1.6;
const UNDER_ALPHA = 0.78;
export const RETICLE_PARTICLES = N_CORE + N_LIT + 1; // one final slot for the pointer instrument

const CORE_PX = 6;
const SHAPE_INK = -1, SHAPE_DISC = 0, SHAPE_GLYPH = 1, SHAPE_TICK = 2, SHAPE_POINTER = 3;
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
const SIZE_SCALE = 2.6;
// The sigil's gear lip, as a fraction of its radius: the carry lands on it, not on the hull.
const RIM_FRAC = 0.926;

// Deterministic per-slot scatter for the flecks (presentation only; no Math.random outside vfx/feel).
function fleckHash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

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
varying float vHot;
void main() {
  vAlpha = aColor.w;
  vTint = aColor.rgb;
  vShape = aMark.w;
  vPx = aMark.z;
  vCorner = position.xy;
  vHot = vPx > 14.0 ? 1.0 : 0.0;
  vec4 world = vec4(aMark.x, ${RETICLE.y.toFixed(1)}, aMark.y, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * world;
  if (aColor.w < 0.0) {
    // Integer part: taper step (narrower line); fraction: opacity (verbMarks.js filament).
    float packed = -aColor.w;
    float taper = floor(packed);
    vAlpha = -(packed - taper);
    float halfPx = 6.0 * (1.0 - taper * .11);
    vec4 tip = projectionMatrix * modelViewMatrix * vec4(aMark.z, world.y, aMark.w, 1.0);
    vec2 span = (tip.xy / tip.w - gl_Position.xy / gl_Position.w) / uPixelScale;
    vec2 across = vec2(-span.y, span.x) / max(length(span), .001);
    gl_Position = mix(gl_Position, tip, position.x * .5 + .5);
    gl_Position.xy += across * position.y * halfPx * uPixelScale * gl_Position.w;
    return;
  }
  vec2 scale = vShape > 2.5 ? 1.0 / uRes : uPixelScale;
  gl_Position.xy += vCorner * vPx * scale * gl_Position.w;
}
`;

const MARK_FRAG = /* glsl */`
precision highp float;
varying float vAlpha;
varying vec3 vTint;
varying float vHot;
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
  if (vShape > 0.5) {
    // Hard glyphs: coverage from exact line distances, a firm dark under-stroke around a lit line,
    // so they read on a light shaft and on tan decking alike. Lit adds light, ink takes it away.
    vec2 p = vCorner * (0.5 * vPx); // CSS px from the centre, y up
    float aa = 0.75 / uDpr;
    float lit = 0.0;
    float ink = 0.0;
    if (vShape < 1.5) {
      // Lead glyph: thin cross (arms 5 px, 2 px gap at the centre) inside a diamond.
      float dia = abs(abs(p.x) + abs(p.y) - 13.0) * 0.70710678;
      vec2 ap = abs(p);
      float arm = min(segPx(ap, vec2(2.0, 0.0), vec2(7.0, 0.0)), segPx(ap, vec2(0.0, 2.0), vec2(0.0, 7.0)));
      float d = min(dia, arm);
      lit = 1.0 - smoothstep(0.75 - aa, 0.75 + aa, d);
      ink = (1.0 - smoothstep(2.25 - aa, 2.25 + aa, d)) * 0.88;
    } else {
      // Hit ticks: three short marks standing off the diamond, and the diamond itself flashed.
      float dia = abs(abs(p.x) + abs(p.y) - 13.0) * 0.70710678;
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
    return;
  }
  float d = length(vCorner);
  if (d > 1.0 || vAlpha <= 0.002) discard;
  if (vShape < -0.5) {
    // The under-stroke: a firm dark disc that darkens what is under it (premultiplied: ink colour, alpha = ink).
    float ink = vAlpha * (1.0 - smoothstep(0.62, 1.0, d));
    gl_FragColor = vec4(vTint * ink, ink);
    return;
  }
  float halo = exp(-d * d * 2.4);
  float core = exp(-d * d * 14.0);
  vec3 c = vTint * halo + vec3(1.0) * core * (0.55 + 0.45 * vHot);
  gl_FragColor = vec4(c * vAlpha, 0.0);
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
  const sight = createSightMarks(THREE, N_CORE, N_LIT + 1);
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
    // Premultiplied "over": lit particles write alpha 0 (so they add light exactly as before), the dark
    // under-strokes write alpha only (so they take light away). Nothing flips with the background.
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
  const cursor = { x: 0, z: 0, ok: false, wpp: 0.5 };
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
    // World units per screen pixel at the pointer: one more ground hit a pixel to the right.
    ndc.x += 2 / window.innerWidth;
    const h2 = raycast(ndc, hit2);
    if (h2 && Number.isFinite(h2.x) && Number.isFinite(h2.z)) {
      const w = Math.hypot(h2.x - cursor.x, h2.z - cursor.z);
      if (w > 1e-4) cursor.wpp += (w - cursor.wpp) * 0.5;
    }
  }

  // ---- state machine ----
  let mode = 'free';           // free | sweep (the carry) | locked
  let lockId = null;
  let lockKlass = SIGIL_CLASS.HOSTILE;
  let lockRadius = 6;
  let sweepT = 1;
  let startX = 0; let startZ = 0;  // where the carry left from (local frame)
  let entry = Math.PI / 2;         // carry landing angle on the rim, plane space (atan2(z, x))
  let cx = 0; let cz = 0;      // pointer (free), the carry's head (sweep), lock + lean (locked); local
  let headOn = false;          // the carry head was drawn last frame (a rapid change restarts from it)
  let leanX = 0; let leanZ = 0;
  let landT = 9;               // seconds since the carry landed (glyph fade-in)
  let foldId = null;           // the released lock whose circle is still folding
  let clock = 0;               // the frame clock's wall time (opts.wallT), copied in each update
  let sigilOn = false;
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
    landT = 0;
    fireLockCue('land');
  }
  const lockPrimary = new THREE.Color();
  const lockSecondary = new THREE.Color();
  let live = false;
  let hitKind = null; let hitT = 9;     // the last landed hit and its age (wall seconds)
  const glyph = { x: 0, z: 0, on: false };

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
    // The sigil owns the palette; the stroke uses the same hexes so the carry and the circle are one colour.
    const pal = PALETTE[klass] || PALETTE[SIGIL_CLASS.CARGO];
    lockPrimary.setHex(pal.primary); lockSecondary.setHex(pal.secondary);
  }
  setLockColors(lockKlass);

  function put(i, x, z, a, s, c) {
    alphas[i] = a;
    if (a <= 0.002) return;
    const px = s * SIZE_SCALE;
    if (i === I_CORE) sight.add(x, z, px * UNDER_SCALE, SHAPE_INK, 8 / 255, 10 / 255, 16 / 255, a * UNDER_ALPHA);
    sight.add(x, z, px, SHAPE_DISC, c.r, c.g, c.b, a);
  }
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
  const sigilSubject = { id: null, radius: 6, klass: SIGIL_CLASS.CARGO, reach: null, fKey: false, hailGlyph: false, entry: null };
  function showSigil(sub, step, settings) {
    sigilSubject.id = sub.id; sigilSubject.radius = sub.radius; sigilSubject.klass = sub.klass;
    sigilSubject.reach = sub.reach; sigilSubject.fKey = sub.fKey; sigilSubject.hailGlyph = sub.hailGlyph === true;
    sigilSubject.entry = entry;
    sigil.setBeat(clock);
    sigil.setSubject(sigilSubject, sub.x, sub.z, step, settings);
    sigilOn = true;
    foldId = null;
  }
  function rimRadius(sub) {
    return sigilRadius(sub.radius, sub.klass === SIGIL_CLASS.CARGO ? 2.4 : 3) * RIM_FRAC;
  }

  // A lock that ends because the body is gone (dead, removed, cloaked, no longer drawn) drops this
  // frame; only a lock the player let go of folds away (~120 ms).
  function dropSigil(state, step) {
    const settings = state.settings;
    const prevId = foldId;
    const stillPicked = prevId != null && state.player && state.player.targetId === prevId;
    const body = prevId != null && state.entities && state.entities.get ? state.entities.get(prevId) : null;
    const drawn = body && body.alive !== false && presentedXZ(state, body, tl);
    sigil.clear(stillPicked || !drawn ? 0 : step, settings);
    if (!sigil.mesh || !sigil.mesh.visible) { sigilOn = false; foldId = null; }
  }
  // Release: the old decoration collapses now; nothing flies back (the aim was never moved).
  function release(id) {
    fireLockCue('break', id);
    lockId = null; lockLanded = false; mode = 'free'; sweepT = 1; headOn = false;
    leanX = leanZ = 0;
    if (sigilOn) foldId = id;
  }

  function hide() {
    if (points.visible) points.visible = false;
    pointer.hide();
    if (sigilOn) { sigil.clear(0, null); sigilOn = false; }
    mode = 'free'; lockId = null; lockLanded = false; headOn = false; foldId = null; leanX = leanZ = 0;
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
    if (opts && Number.isFinite(opts.wallT)) clock = opts.wallT;
    // The card-screen hide: one verdict for the sigil, the pointer and the hard lead glyph. The
    // fade is stepped on the same wall clock so it leaves while the world is held behind the cards.
    const marks = marksFade.update(state, step);
    sigil.setFade(marks);
    sight.reset();
    alphas.fill(0);
    material.uniforms.uDpr.value = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    const flightOn = typeof document !== 'undefined' && document.body
      && document.body.classList.contains('sf-flight-pointer');
    if (hitKind) hitT += step;   // ages on wall time whether or not the world pointer is drawn
    if (landT < 9) landT += step;
    const render = state && state.render;
    lastFlightOn = !!flightOn;
    if (!state || !state.player) {
      pointer.hide();
      if (live || points.visible || sigilOn) hide();
      live = false;
      if (render && render.worldPointerLive) render.worldPointerLive = false;
      if (render && render.pointerWorld) render.pointerWorld.ok = false;
      return false;
    }
    if (!flightOn) {
      // A menu, pad or stick play, an unfocused page: no mouse pointer to draw, and no carry runs
      // through these frames (the stroke history is dropped with the pointer). A selection still owns
      // its circle: the lock is the selection's, not the cursor's.
      pointer.hide();
      headOn = false;
      live = false;
      if (render && render.worldPointerLive) render.worldPointerLive = false;
      if (render && render.pointerWorld) render.pointerWorld.ok = false;
      const only = resolveSubject(state, localize);
      if (only) {
        // No pointer, no carry to hear: the lock lands with the sigil, once per lock.
        if (only.id !== lockId) {
          if (sigilOn && sigil._id !== only.id) sigil.clear(0, state.settings);
          lockId = only.id; lockKlass = only.klass; lockRadius = only.radius; setLockColors(lockKlass);
          lockLanded = false; entry = Math.PI / 2; landLock();
        } else if (mode === 'sweep') { sweepT = 1; landLock(); }
        mode = 'locked'; cx = only.x; cz = only.z;
        leanX = leanZ = 0;
        showSigil(only, step, state.settings);
        // Pad, touch and combat-stick play: no pointer to draw, but the lock still shows where the
        // guns meet the target and flashes landed hits, on the same glyph the mouse sees.
        placeGlyph(only, reduced, marks);
        points.visible = sight.flush();
      } else {
        const aw = state.input && state.input.aimWorld;
        const flashing = hitKind && hitT < HIT_TICK_S[hitKind] && aw && Number.isFinite(aw.x) && Number.isFinite(aw.z);
        if (lockId != null) release(lockId);
        if (flashing) {
          // No lock, but a landed hit still confirms at the gunsight (pad, stick, autofire).
          localize(aw.x, aw.z, pl); cx = pl.x; cz = pl.z;
          placeGlyph(null, reduced, marks);
          points.visible = sight.flush();
        } else if (points.visible) points.visible = false;
        if (sigilOn) dropSigil(state, step);
      }
      return false;
    }
    updateCursor(opts?.frame);
    if (cursor.ok) localize(cursor.x, cursor.z, pl);
    // The world point under the pointer, for the camera's telekinesis framing (global, wall time).
    if (render) {
      const pw = render.pointerWorld || (render.pointerWorld = { x: 0, z: 0, ok: false });
      pw.ok = cursor.ok; if (cursor.ok) { pw.x = cursor.x; pw.z = cursor.z; }
    }

    const sub = resolveSubject(state, localize);

    if (sub && sub.id !== lockId) {
      // A new lock, or a switch. The old circle goes now (no duplicate reticles); the carry leaves
      // from the present state: the previous carry's head if one is in flight, else the pointer.
      if (sigilOn) { sigil.clear(0, state.settings); sigilOn = false; foldId = null; }
      const fromHead = mode === 'sweep' && headOn;
      lockId = sub.id; lockKlass = sub.klass; lockRadius = sub.radius;
      setLockColors(lockKlass);
      lockLanded = false;
      // With no pointer on the glass yet the light springs from the body's own centre to its rim.
      startX = fromHead ? cx : cursor.ok ? pl.x : sub.x;
      startZ = fromHead ? cz : cursor.ok ? pl.z : sub.z;
      const ex = startX - sub.x, ez = startZ - sub.z;
      entry = Math.hypot(ex, ez) > 1e-4 ? Math.atan2(ez, ex) : Math.PI / 2;
      if (!reduced && marks >= 1) {
        mode = 'sweep'; sweepT = 0; headOn = false;
        // The carry is the sound of the light flying out; with no carry the lock is heard landing.
        fireLockCue('sweep');
      } else {
        mode = 'locked'; sweepT = 1;
        landLock();
      }
    } else if (!sub && lockId != null) {
      release(lockId);
    }
    // A carry never runs through a fading screen (death, the hand of cards) or reduced motion.
    if (mode === 'sweep' && (reduced || marks < 1)) { mode = 'locked'; sweepT = 1; headOn = false; landLock(); }

    // ---- the aim point, the carry head, the lock point ----
    const wpp = cursor.wpp;
    if (mode === 'free') {
      if (cursor.ok) { cx = pl.x; cz = pl.z; }
      leanX = leanZ = 0;
    } else {
      // Leash lean: the reported offset (screen px, y down) read through a short follow.
      const lp = render && render.pointerLeash;
      let lx = 0; let lz = 0;
      if (lp && Number.isFinite(lp.x) && Number.isFinite(lp.y)) { lx = lp.x * wpp; lz = lp.y * wpp; }
      const cap = sigilRadius(lockRadius, lockKlass === SIGIL_CLASS.CARGO ? 2.4 : 3) * POINTER_LEASH.leanMaxRadii;
      const m = Math.hypot(lx, lz);
      if (m > cap && m > 1e-6) { lx *= cap / m; lz *= cap / m; }
      const f = reduced ? 1 : 1 - Math.exp(-step / POINTER_LEASH.followTauS);
      leanX += (lx - leanX) * f; leanZ += (lz - leanZ) * f;
      if (mode === 'sweep') {
        sweepT = Math.min(1, sweepT + step / RETICLE.sweepS);
        if (sweepT >= 1) { mode = 'locked'; headOn = false; landLock(); }
      }
      if (mode === 'locked') { cx = sub.x + leanX; cz = sub.z + leanZ; }
    }

    // ---- the sigil ----
    if (mode === 'locked') showSigil(sub, step, state.settings);
    else if (sigilOn) dropSigil(state, step);

    // ---- marks ----
    draw(step, reduced, wpp, sub, marks);
    // The aim instrument sits on the true pointer in every state.
    if (pointer.visible) sight.add(pl.x, pl.z, 2 * FREE_POINTER.halfPx, SHAPE_POINTER, 1, 1, 1, 1);
    const show = cursor.ok || mode !== 'free';
    points.visible = sight.flush() && show;
    live = show && cursor.ok;
    if (render) render.worldPointerLive = live;
    return show;
  }

  // The hard lead glyph: where the guns meet the target (presented position + the sim's lead), the
  // target centre when there is no lead, plus the leash lean. Hit ticks ride the glyph, or the
  // pointer when nothing is locked.
  function leadOffset(sub) {
    const rec = lastState && lastState.player && lastState.player.aimLead;
    const led = rec && rec.valid === true && rec.targetId === sub.id && Number.isFinite(rec.dx) && Number.isFinite(rec.dz);
    return led ? rec : null;
  }
  function placeGlyph(sub, reduced, marks = 1) {
    glyph.on = mode === 'locked' && !!sub;
    if (glyph.on) {
      const led = leadOffset(sub);
      glyph.x = sub.x + (led ? led.dx : 0) + leanX;
      glyph.z = sub.z + (led ? led.dz : 0) + leanZ;
      const rise = reduced ? 1 : Math.min(1, landT / 0.08 + 0.4);
      putShape(I_GLYPH, glyph.x, glyph.z, rise * marks, GLYPH_PX, GLYPH_COLOR);
    } else alphas[I_GLYPH] = 0;
    const tickLen = hitKind ? HIT_TICK_S[hitKind] : 0;
    if (hitKind && hitT < tickLen && (glyph.on || mode !== 'locked')) {
      const fade = (reduced ? 1 : 1 - (hitT / tickLen) * 0.6) * marks;
      putShape(I_TICK, glyph.on ? glyph.x : cx, glyph.on ? glyph.z : cz, fade, TICK_PX, HIT_COLOR[hitKind]);
    } else {
      alphas[I_TICK] = 0;
      if (hitKind && hitT >= tickLen) hitKind = null;
    }
  }

  // A point on the carry: from the start to the landing point on the rim, bowed a little to one side
  // so it reads as thrown light, not a ruler line. `out` gets the local XZ.
  const _on = { x: 0, z: 0 };
  function carryPoint(sub, u, out) {
    const rim = rimRadius(sub);
    const lx = sub.x + Math.cos(entry) * rim, lz = sub.z + Math.sin(entry) * rim;
    const dx = lx - startX, dz = lz - startZ;
    const bow = Math.sin(u * Math.PI) * 0.08;
    out.x = startX + dx * u + dz * bow;
    out.z = startZ + dz * u - dx * bow;
    return out;
  }

  function draw(step, reduced, wpp, sub, marks = 1) {
    const flashCalm = resolveVfxAccessibilityProfile(stateRef?.settings).flashOpacityScale < 1;
    pointer.draw(screen.x, screen.y, step, clock, cursor.ok ? marks : 0, 1, reduced, flashCalm);
    const gainScale = (flashCalm ? .48 : 1) * marks;

    // The carry: one tapered stroke whose head runs to the rim while its tail is drawn in after it,
    // so at the landing the stroke has been wound into the receiver. Flecks shear off behind the head.
    headOn = false;
    if (mode === 'sweep' && sub && !reduced) {
      const head = easeOut(sweepT);
      const tail = Math.pow(Math.min(1, Math.max(0, (sweepT - 0.2) / 0.8)), 1.6);
      carryPoint(sub, head, _on);
      cx = _on.x; cz = _on.z; headOn = true;
      put(I_CORE, cx, cz, gainScale * (1 - Math.max(0, (sweepT - 0.75) / 0.25)), CORE_PX, lockSecondary);
      let x = cx, z = cz;
      for (let t = 0; t < N_TRAIL; t++) {
        const k = (t + 1) / N_TRAIL;
        carryPoint(sub, head + (tail - head) * k, _on);
        const a = alphas[I_TRAIL + t] = gainScale * .9 * (1 - .62 * k);
        sight.filament(x, z, _on.x, _on.z, t < 2 ? lockSecondary : lockPrimary, a, Math.round(k * 5));
        x = _on.x; z = _on.z;
      }
      // Metal dust: each fleck is born where the head passed, peels off to one side and forward, and
      // cools; lengths and fades differ per fleck.
      const span = Math.max(1e-6, Math.hypot(cx - startX, cz - startZ));
      const ux = (cx - startX) / span, uz = (cz - startZ) / span;
      const dustGain = (flashCalm ? .35 : 1) * gainScale;
      for (let j = 0; j < N_DUST; j++) {
        const born = (j + 0.5) / N_DUST * 0.8;
        const age = (sweepT - born) / 0.35;
        if (age <= 0 || age >= 1) { alphas[I_DUST + j] = 0; continue; }
        const h1 = fleckHash(j + 1), h2 = fleckHash(j + 17), h3 = fleckHash(j + 41);
        carryPoint(sub, easeOut(born), _on);
        const side = h1 < 0.5 ? -1 : 1;
        const off = wpp * (3 + age * (8 + 10 * h3));
        const fx = _on.x - uz * side * off + ux * wpp * age * 9 * h2;
        const fz = _on.z + ux * side * off + uz * wpp * age * 9 * h2;
        const len = wpp * (2 + 6 * h3) * (1 - 0.5 * age);
        const a = alphas[I_DUST + j] = dustGain * .8 * Math.pow(1 - age, 1.2 + 1.5 * h2);
        sight.filament(fx - ux * len, fz - uz * len, fx, fz, lockSecondary, a, 3);
      }
    }

    // A bowed load path to the lead glyph. Current travels toward the aim point.
    const lean = Math.hypot(leanX, leanZ);
    if (mode === 'locked' && sub && lean > .35 * wpp) {
      const led = leadOffset(sub);
      const tx = leanX + (led?.dx || 0), tz = leanZ + (led?.dz || 0);
      const sag = Math.min(.12, lean * .0015);
      const load = gainScale * Math.min(1, lean / (6 * wpp + 1e-6));
      let x = sub.x, z = sub.z;
      for (let t = 0; t < N_TAIL; t++) {
        const k = (t + 1) / N_TAIL;
        const bow = Math.sin(k * Math.PI) * sag;
        const ex = sub.x + tx * k - leanZ * bow, ez = sub.z + tz * k + leanX * bow;
        const wave = reduced ? .5 : .5 + .5 * Math.cos(6.283185 * k - clock * 6);
        const a = alphas[I_TAIL + t] = load * (.29 + .24 * k + .37 * wave * wave);
        sight.filament(x, z, ex, ez, lockPrimary, a);
        x = ex; z = ez;
      }
    }

    placeGlyph(sub, reduced, marks);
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
      get aim() { return { x: pl.x, z: pl.z, ok: cursor.ok }; },
      get entry() { return entry; },
      get headOn() { return headOn; },
      get glyph() { return { x: glyph.x, z: glyph.z, on: glyph.on, alpha: alphas[I_GLYPH] }; },
      get tick() { return { kind: hitKind, t: hitT, alpha: alphas[I_TICK] }; },
      I_GLYPH, I_TICK, I_CORE,
      points,
      alphas,
      get pointerVisible() { return pointer.visible; },
      I_TRAIL, I_TAIL, I_DUST,
      get stroke() { return pointer.stroke; },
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
