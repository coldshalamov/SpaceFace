// The pointer: ONE world-space object that is the mouse cursor in flight and, on a lock, becomes the
// selection circle (owner, sel.targeting S4). Read-only: it draws what the sim selected
// (`state.player.targetId`) and what the input layer reports about the leash
// (`state.render.pointerLeash`), and never writes sim state.
//
//   free     the blue neon-clockwork pointer instrument (freePointer.js) at the mouse position, shown only
//            once the mouse has one. It replaces the platform cursor (the OS image is hidden while this
//            draws; `state.render.worldPointerLive` tells the UI layer so).
//   sweep    on a new lock the core flies to the target (~150 ms, ease-out), the crosshair arms
//            gathering into it.
//   locked   the spark has dissolved into the circle: no core, no halo. The selection sigil assembles
//            outward under the hull (hostile red, object gray, game focus blue) and a HARD lead glyph
//            (thin cross inside a diamond, dark under-stroke) sits where the guns meet the target:
//            the target's presented position plus the sim's `state.player.aimLead` (dx, dz), or the
//            target centre when there is no lead. The glyph leans along the leash offset with a
//            stretched tail back to the centre. Hit ticks (shield white, hull red, kill lamp-hot; 130
//            ms, kill 240 ms) flash on the glyph, or on the free pointer when nothing is locked.
//   leave    when the lock drops (break, clear, death) the sigil folds, the core turns neutral and
//            returns to the live pointer, carrying the direction it was dragged.
//
// One Points draw. Every buffer is built once; nothing allocates per frame.

import * as THREE from 'three';
import { POINTER_LEASH, leashBreakPx } from '../ui/pointerLeash.js';
import { presentedXZ } from './frameView.js';
import { createFreePointer } from './freePointer.js';
import { createMarksFade } from './frameMarks.js';
import { PALETTE, SelectionSigil, SIGIL_CLASS, resolveSelectionSigil, sigilRadius } from './selectionSigil.js';

// The leash numbers live in one table beside the spring that uses them (src/ui/pointerLeash.js). The
// input layer writes `state.render.pointerLeash = { x, y, max }` each frame: the offset of the pointer
// from the lock point in screen pixels (y down) and the break distance in pixels.
export { POINTER_LEASH, leashBreakPx };

export const RETICLE = Object.freeze({
  sweepS: 0.15,
  burstS: 0.3,
  leaveTauS: 0.07,
  leaveColorS: 0.2,
  y: 3,
  renderOrder: 46,
});

const N_CORE = 1;
const ARMS = 4;
const ARM_STEPS = 3;
const N_ARM = ARMS * ARM_STEPS;
const N_TRAIL = 6;
const N_TAIL = 14;
const N_BURST = 48;
const I_CORE = 0;
const I_ARM = N_CORE;
const I_TRAIL = I_ARM + N_ARM;
const I_TAIL = I_TRAIL + N_TRAIL;
const I_BURST = I_TAIL + N_TAIL;
const I_GLYPH = I_BURST + N_BURST;
const I_TICK = I_GLYPH + 1;
const N_LIT = I_TICK + 1;
// Every lit particle has a dark twin at the same place, 1.6x its size, drawn first in the same draw
// (contrast comes from outline, not glow, so it reads on a light shaft and on tan decking alike).
const DARK_AT = N_LIT;
const UNDER_SCALE = 1.6;
const UNDER_ALPHA = 0.78;
export const RETICLE_PARTICLES = N_LIT * 2;

const ARM_PX = [11, 16.5, 22];
const CORE_PX = 7.5;
// The lead glyph and its hit ticks are one point sprite each, drawn by shape id in the same shader.
const SHAPE_DISC = 0; const SHAPE_GLYPH = 1; const SHAPE_TICK = 2;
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
const ARM_SIZE_PX = 3.6;
const NEUTRAL = new THREE.Color(0.72, 0.95, 1.0);
const TAU = Math.PI * 2;
/** Particle sizes above are in nominal px; the soft falloff of a point sprite needs about this much to read. */
const SIZE_SCALE = 2.6;

const POINT_VERT = /* glsl */`
attribute float aAlpha;
attribute float aSize;
attribute vec3 aTint;
attribute float aDark;
attribute float aShape;
uniform float uDpr;
varying float vDark;
varying float vShape;
varying float vPx;
varying float vAlpha;
varying vec3 vTint;
varying float vHot;
void main() {
  vAlpha = aAlpha;
  vTint = aTint;
  vDark = aDark;
  vShape = aShape;
  vPx = aSize;
  vHot = aSize > 14.0 ? 1.0 : 0.0;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uDpr;
}
`;

const POINT_FRAG = /* glsl */`
precision highp float;
varying float vAlpha;
varying vec3 vTint;
varying float vHot;
varying float vDark;
varying float vShape;
varying float vPx;
uniform float uDpr;
// Distance (in CSS px) from p to the segment a-b.
float segPx(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a; vec2 ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
void main() {
  if (vShape > 0.5) {
    // Hard glyphs: coverage from exact line distances, a firm dark under-stroke around a lit line,
    // so they read on a light shaft and on tan decking alike. Lit adds light, ink takes it away.
    vec2 p = (gl_PointCoord - 0.5) * vPx; p.y = -p.y;   // CSS px from the centre, y up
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
  vec2 q = gl_PointCoord - 0.5;
  float d = length(q) * 2.0;
  if (d > 1.0 || vAlpha <= 0.002) discard;
  if (vDark > 0.5) {
    // The under-stroke: a firm dark disc that darkens what is under it (premultiplied: ink colour, alpha = ink).
    float ink = vAlpha * smoothstep(1.0, 0.62, d);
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
  resolve = resolveSelectionSigil, // who is selected: (state) => {id, x, z, radius, klass} | null
  onLockCue = null,      // (phase, {id, klass}) on a lock transition: 'sweep' | 'land' | 'break'
} = {}) {
  const sigil = new SelectionSigil(scene);
  // The hand-open / death hide (frameMarks.js): one fade scalar for the sigil, pointer and lead glyph.
  const marksFade = createMarksFade();

  // ---- the one Points draw ----
  const positions = new Float32Array(RETICLE_PARTICLES * 3);
  const tints = new Float32Array(RETICLE_PARTICLES * 3);
  const alphas = new Float32Array(RETICLE_PARTICLES);
  const sizes = new Float32Array(RETICLE_PARTICLES);
  const darks = new Float32Array(RETICLE_PARTICLES);
  darks.fill(1, DARK_AT);
  // Dark twins first, lit particles on top: one indexed draw, no second call.
  const order = new Uint16Array(RETICLE_PARTICLES);
  for (let i = 0; i < N_LIT; i++) { order[i] = DARK_AT + i; order[DARK_AT + i] = i; }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(new THREE.BufferAttribute(order, 1));
  geometry.setAttribute('aDark', new THREE.BufferAttribute(darks, 1));
  const shapes = new Float32Array(RETICLE_PARTICLES);
  shapes[I_GLYPH] = SHAPE_GLYPH; shapes[I_TICK] = SHAPE_TICK;
  geometry.setAttribute('aShape', new THREE.BufferAttribute(shapes, 1));
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aTint', new THREE.BufferAttribute(tints, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
  const material = new THREE.ShaderMaterial({
    name: 'sf-target-reticle',
    uniforms: { uDpr: { value: 1 } },
    vertexShader: POINT_VERT,
    fragmentShader: POINT_FRAG,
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
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = RETICLE.renderOrder;
  points.visible = false;
  points.name = 'sf-target-reticle';
  const group = new THREE.Group();
  group.name = 'sf-target-reticle-group';
  group.add(points);
  const pointer = createFreePointer({ renderOrder: RETICLE.renderOrder });
  group.add(pointer.mesh);
  if (scene && scene.add) scene.add(group);

  // ---- main-thread pointer (the sim's aimWorld lags at near-freeze) ----
  const screen = { x: 0, y: 0, has: false };
  const ndc = { x: 0, y: 0 };
  const hit = { x: 0, z: 0 };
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
  const events = [['mousemove', onMove], ['mousedown', onMove], ['blur', onLeave]];
  if (eventTarget && eventTarget.addEventListener) {
    for (const [type, fn] of events) eventTarget.addEventListener(type, fn, { passive: true, capture: true });
  }

  function updateCursor() {
    cursor.ok = false;
    if (!raycast || !screen.has || typeof window === 'undefined' || !(window.innerWidth > 0) || !(window.innerHeight > 0)) return;
    // The same cursor-to-ndc rule the sim lane uses (core/simLaneMain.js raycastCursor).
    const st = stateRef;
    const mouse = st && st.settings && st.settings.controls && st.settings.controls.mouse;
    const sens = mouse && Number.isFinite(mouse.sensitivity) && mouse.sensitivity > 0 ? mouse.sensitivity : 1;
    ndc.x = (screen.x / window.innerWidth * 2 - 1) * sens;
    ndc.y = (1 - screen.y / window.innerHeight * 2) * sens * (mouse && mouse.invertY ? -1 : 1);
    const h = raycast(ndc, hit);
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
  let mode = 'free';           // free | sweep | locked
  let lockId = null;
  let lockKlass = SIGIL_CLASS.HOSTILE;
  let lockRadius = 6;
  let sweepT = 1;
  let startX = 0; let startZ = 0;
  let cx = 0; let cz = 0;      // the core, local frame
  let px = 0; let pz = 0;      // previous core, for the comet tail
  let offX = 0; let offZ = 0;  // free-mode offset from the pointer, decaying
  let leanX = 0; let leanZ = 0;
  let burstT = 9;
  let colorMix = 1;            // 1 = lock colour, 0 = neutral (leaving)
  let leaveT = 9;
  let clock = 0;               // the frame clock's wall time (opts.wallT), copied in each update
  let sigilOn = false;
  let hasPos = false;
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
  const lockSecondary = new THREE.Color();
  const tint = new THREE.Color();
  const tint2 = new THREE.Color();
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
    noteHit(p.shieldHit && p.shieldDamage > 0 ? 'shield' : 'hull');
  }
  function noteKilled(p) {
    const me = stateRef && stateRef.playerId;
    if (!p || me == null || p.killerId !== me || p.id === me) return;
    noteHit('kill');
  }

  function setLockColors(klass) {
    // The sigil owns the palette; read it back from its uniforms after the first setSubject, and
    // use the same hexes here so the particles and the circle are one colour.
    const pal = PALETTE[klass] || PALETTE[SIGIL_CLASS.CARGO];
    lockPrimary.setHex(pal.primary); lockSecondary.setHex(pal.secondary);
  }
  setLockColors(lockKlass);

  function put(i, x, z, a, s, c) {
    const k = i * 3;
    positions[k] = x; positions[k + 1] = RETICLE.y; positions[k + 2] = z;
    tints[k] = c.r; tints[k + 1] = c.g; tints[k + 2] = c.b;
    alphas[i] = a; sizes[i] = s * SIZE_SCALE;
    const j = DARK_AT + i; const m = j * 3;
    tints[m] = 8 / 255; tints[m + 1] = 10 / 255; tints[m + 2] = 16 / 255;
    positions[m] = x; positions[m + 1] = RETICLE.y; positions[m + 2] = z;
    alphas[j] = i >= I_BURST ? 0 : a * UNDER_ALPHA; sizes[j] = s * SIZE_SCALE * UNDER_SCALE;
  }
  function putShape(i, x, z, a, px, c) {
    const k = i * 3;
    positions[k] = x; positions[k + 1] = RETICLE.y; positions[k + 2] = z;
    tints[k] = c.r; tints[k + 1] = c.g; tints[k + 2] = c.b;
    alphas[i] = a; sizes[i] = px;
    alphas[DARK_AT + i] = 0;
  }
  function hideRange(from, n) { for (let i = from; i < from + n; i++) { alphas[i] = 0; alphas[DARK_AT + i] = 0; } }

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
  // frame; only a lock the player let go of folds away. `prevId` is the lock the frame began with.
  function dropSigil(state, prevId, step) {
    const settings = state.settings;
    const stillPicked = prevId != null && state.player && state.player.targetId === prevId;
    const body = prevId != null && state.entities && state.entities.get ? state.entities.get(prevId) : null;
    const drawn = body && body.alive !== false && presentedXZ(state, body, tl);
    sigil.clear(stillPicked || !drawn ? 0 : step, settings);
    if (!sigil.mesh || !sigil.mesh.visible) sigilOn = false;
  }

  function hide() {
    if (points.visible) points.visible = false;
    pointer.hide();
    if (sigilOn) { sigil.clear(0, null); sigilOn = false; }
    mode = 'free'; lockId = null; lockLanded = false; hasPos = false; colorMix = 1; offX = offZ = 0; leanX = leanZ = 0;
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
    material.uniforms.uDpr.value = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    const flightOn = typeof document !== 'undefined' && document.body
      && document.body.classList.contains('sf-flight-pointer');
    if (hitKind) hitT += step;   // ages on wall time whether or not the world pointer is drawn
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
      pointer.hide();
      // No mouse pointer to draw (stick or auto-target play, an unfocused page, a pad), but a
      // selection still owns its circle: the lock is the selection's, not the cursor's.
      live = false;
      if (render && render.worldPointerLive) render.worldPointerLive = false;
      if (render && render.pointerWorld) render.pointerWorld.ok = false;
      const only = resolveSubject(state, localize);
      if (only) {
        // No pointer, no sweep to hear: the lock lands with the sigil, once per lock.
        if (only.id !== lockId) { lockId = only.id; lockKlass = only.klass; lockRadius = only.radius; setLockColors(lockKlass); lockLanded = false; landLock(); }
        mode = 'locked'; cx = only.x; cz = only.z; px = cx; pz = cz; hasPos = true; colorMix = 1;
        offX = offZ = 0; leanX = leanZ = 0;
        sigil.setSubject({ id: only.id, radius: only.radius, klass: only.klass, reach: only.reach, fKey: only.fKey, hailGlyph: only.hailGlyph === true }, only.x, only.z, step, state.settings);
        sigilOn = true;
        // Pad, touch and combat-stick play: no pointer to draw, but the lock still shows where the
        // guns meet the target and flashes landed hits, on the same glyph the mouse sees.
        alphas.fill(0);
        placeGlyph(only, reduced, marks);
        points.visible = true;
        for (const name of ['position', 'aTint', 'aAlpha', 'aSize']) geometry.attributes[name].needsUpdate = true;
      } else {
        const prevId = lockId;
        const aw = state.input && state.input.aimWorld;
        const flashing = hitKind && hitT < HIT_TICK_S[hitKind] && aw && Number.isFinite(aw.x) && Number.isFinite(aw.z);
        if (flashing) {
          // No lock, but a landed hit still confirms at the gunsight (pad, stick, autofire).
          localize(aw.x, aw.z, pl); cx = pl.x; cz = pl.z; mode = 'free';
          alphas.fill(0);
          placeGlyph(null, reduced, marks);
          points.visible = true;
          for (const name of ['position', 'aTint', 'aAlpha', 'aSize']) geometry.attributes[name].needsUpdate = true;
        } else if (points.visible) points.visible = false;
        if (lockId != null) { fireLockCue('break', prevId); lockId = null; lockLanded = false; mode = 'free'; hasPos = false; colorMix = 1; offX = offZ = leanX = leanZ = 0; }
        if (sigilOn) dropSigil(state, prevId, step);
      }
      return false;
    }
    if (opts && Number.isFinite(opts.wallT)) clock = opts.wallT;
    updateCursor();
    if (cursor.ok) localize(cursor.x, cursor.z, pl);
    // The world point under the pointer, for the camera's telekinesis framing (global, wall time).
    if (render) {
      const pw = render.pointerWorld || (render.pointerWorld = { x: 0, z: 0, ok: false });
      pw.ok = cursor.ok; if (cursor.ok) { pw.x = cursor.x; pw.z = cursor.z; }
    }

    const sub = resolveSubject(state, localize);
    let droppedId = null;

    if (sub && sub.id !== lockId) {
      // A new lock: the core sweeps from wherever it is to the new target.
      startX = hasPos ? cx : (cursor.ok ? pl.x : sub.x);
      startZ = hasPos ? cz : (cursor.ok ? pl.z : sub.z);
      sweepT = reduced ? 1 : 0;
      mode = reduced ? 'locked' : 'sweep';
      lockId = sub.id; lockKlass = sub.klass; lockRadius = sub.radius;
      setLockColors(lockKlass);
      lockLanded = false;
      // The sweep is the sound of the core flying out; reduced motion flies nowhere, so the
      // lock is heard landing with the sigil instead.
      if (reduced) landLock(); else fireLockCue('sweep');
      colorMix = 1; burstT = reduced ? 9 : 0;
      offX = offZ = 0;
      if (sigilOn) { sigil.clear(0.016, state.settings); }
    } else if (!sub && lockId != null) {
      droppedId = lockId;
      // The lock dropped: fly back to the pointer from where the core was, carrying its lean.
      // Heard once, as the sigil retracts — a lock switched mid-sweep lands here too, unpaired.
      fireLockCue('break', droppedId);
      lockId = null; lockLanded = false; mode = 'free';
      offX = cx - (cursor.ok ? pl.x : cx);
      offZ = cz - (cursor.ok ? pl.z : cz);
      leaveT = 0;
    }

    // ---- the core ----
    const wpp = cursor.wpp;
    if (mode === 'free') {
      const tx = cursor.ok ? pl.x : cx;
      const tz = cursor.ok ? pl.z : cz;
      if (leaveT < 9) {
        leaveT += step;
        const k = reduced ? 0 : Math.exp(-step / RETICLE.leaveTauS);
        offX *= k; offZ *= k;
        colorMix = Math.max(0, 1 - leaveT / RETICLE.leaveColorS);
        if (leaveT > 0.6) { offX = offZ = 0; leaveT = 9; colorMix = 0; }
      } else colorMix = 0;
      px = cx; pz = cz;
      cx = tx + offX; cz = tz + offZ;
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
      px = cx; pz = cz;
      if (mode === 'sweep') {
        sweepT = Math.min(1, sweepT + step / RETICLE.sweepS);
        const e = easeOut(sweepT);
        cx = startX + (sub.x + leanX - startX) * e;
        cz = startZ + (sub.z + leanZ - startZ) * e;
        if (sweepT >= 1) { mode = 'locked'; burstT = 0; landLock(); }
      } else {
        cx = sub.x + leanX; cz = sub.z + leanZ;
      }
    }
    if (!hasPos) { px = cx; pz = cz; hasPos = true; }

    // ---- the sigil ----
    if (mode === 'locked') {
      sigil.setSubject({ id: sub.id, radius: sub.radius, klass: sub.klass, reach: sub.reach, fKey: sub.fKey, hailGlyph: sub.hailGlyph === true }, sub.x, sub.z, step, state.settings);
      sigilOn = true;
    } else if (sigilOn) {
      dropSigil(state, droppedId != null ? droppedId : lockId, step);
    }

    // ---- particles ----
    draw(step, reduced, wpp, sub, marks);
    for (const name of ['position', 'aTint', 'aAlpha', 'aSize']) geometry.attributes[name].needsUpdate = true;
    const show = cursor.ok || mode !== 'free';
    points.visible = show;
    live = show && cursor.ok;
    if (render) render.worldPointerLive = live;
    return show;
  }

  // The hard lead glyph: where the guns meet the target (presented position + the sim's lead), the
  // target centre when there is no lead, plus the leash lean. Hit ticks ride the glyph, or the free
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
      putShape(I_GLYPH, glyph.x, glyph.z, Math.min(1, burstT / 0.1 + 0.4) * marks, GLYPH_PX, GLYPH_COLOR);
    } else alphas[I_GLYPH] = 0;
    const tickLen = hitKind ? HIT_TICK_S[hitKind] : 0;
    if (hitKind && hitT < tickLen && (glyph.on || mode === 'free')) {
      const fade = (reduced ? 1 : 1 - (hitT / tickLen) * 0.6) * marks;
      putShape(I_TICK, glyph.on ? glyph.x : cx, glyph.on ? glyph.z : cz, fade, TICK_PX, HIT_COLOR[hitKind]);
    } else {
      alphas[I_TICK] = 0;
      if (hitKind && hitT >= tickLen) hitKind = null;
    }
  }

  function draw(step, reduced, wpp, sub, marks = 1) {
    // The core colour: the lock colour while locked, neutral once it is leaving.
    tint.copy(NEUTRAL).lerp(lockSecondary, colorMix);
    tint2.copy(NEUTRAL).lerp(lockPrimary, colorMix);
    const sweeping = mode === 'sweep';
    const gather = mode === 'free' ? 1 : sweeping ? 1 - easeOut(sweepT) : 0;
    // The spark: the live pointer in free mode, flying to the target in sweep, dissolving into the
    // circle at the end of the sweep. Locked, there is no core and no halo (the glyph is the sight).
    const sparkA = mode === 'free' ? 1 : sweeping ? 1 - Math.min(1, Math.max(0, (sweepT - 0.6) / 0.4)) : 0;
    // Free mode draws the neon-clockwork pointer (freePointer.js); the spark remains for the sweep and the leave.
    const showSpark = mode !== 'free' || colorMix > 0.02;
    put(I_CORE, cx, cz, showSpark ? sparkA : 0, CORE_PX, tint);
    const ptrA = (cursor.ok || mode !== 'free') && gather > 0.02 ? Math.min(1, gather * 1.4) : 0;
    const flashCalm = !!(stateRef && stateRef.settings && stateRef.settings.video && stateRef.settings.video.flashReduce);
    pointer.draw(cx, RETICLE.y, cz, screen.x, screen.y, step, clock, ptrA * marks, 0.45 + 0.55 * gather, reduced, flashCalm);

    // The old crosshair arms are retired: the free pointer is drawn by freePointer.js.
    hideRange(I_ARM, N_ARM);

    // Comet tail behind the core while it moves (free and sweep).
    const vx = cx - px; const vz = cz - pz;
    const sp = Math.hypot(vx, vz);
    const moving = !reduced && mode === 'sweep' && sp > 0.4 * wpp;
    for (let t = 0; t < N_TRAIL; t++) {
      const i = I_TRAIL + t;
      if (!moving) { alphas[i] = 0; alphas[DARK_AT + i] = 0; continue; }
      const k = (t + 1) / (N_TRAIL + 1);
      const len = Math.min(sp * 5, 70 * wpp);
      put(i, cx - (vx / sp) * len * k, cz - (vz / sp) * len * k, 0.8 * (1 - k), 3.2 * (1 - k * 0.6), tint2);
    }

    // Leash tail: a stretched run of motes from the sigil centre to the leaning core.
    const lean = Math.hypot(leanX, leanZ);
    const leashOn = mode === 'locked' && sub && lean > 0.35 * wpp;
    const tailLed = leashOn ? leadOffset(sub) : null;
    const tx = leanX + (tailLed ? tailLed.dx : 0); const tz = leanZ + (tailLed ? tailLed.dz : 0);
    for (let t = 0; t < N_TAIL; t++) {
      const i = I_TAIL + t;
      if (!leashOn) { alphas[i] = 0; alphas[DARK_AT + i] = 0; continue; }
      const k = t / N_TAIL;
      // The spring sags slightly: motes bow sideways in proportion to the stretch, a little more at the middle.
      const bow = Math.sin(k * Math.PI) * Math.min(0.12, lean * 0.0015);
      const nx = -leanZ / lean; const nz = leanX / lean;
      put(i, sub.x + tx * k + nx * bow * lean, sub.z + tz * k + nz * bow * lean,
        (0.4 + 0.6 * k) * Math.min(1, lean / (6 * wpp + 1e-6)), 3 + 3 * k, tint2);
    }

    placeGlyph(sub, reduced, marks);

    // Assembly burst: motes run out from the centre to the rim as the circle draws itself.
    const burstOn = mode === 'locked' && burstT < RETICLE.burstS && sub;
    if (burstOn) burstT += step;
    for (let b = 0; b < N_BURST; b++) {
      const i = I_BURST + b;
      if (!burstOn || burstT >= RETICLE.burstS) { alphas[i] = 0; alphas[DARK_AT + i] = 0; continue; }
      const u = burstT / RETICLE.burstS;
      const rim = sigilRadius(sub.radius, lockKlass === SIGIL_CLASS.CARGO ? 2.4 : 3) * 0.92;
      const ang = b * 2.399963 + (b & 1 ? 0.5 : 0);
      const r = rim * easeOut(u) * (0.55 + 0.45 * ((b * 37) % 11) / 10);
      put(i, sub.x + Math.cos(ang) * r, sub.z + Math.sin(ang) * r, (1 - u) * 0.9, 3 * (1 - 0.5 * u), tint2);
    }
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
      cx += dx; cz += dz; px += dx; pz += dz; startX += dx; startZ += dz;
      sigil.reproject(dx, dz);
    },
    dispose() {
      if (eventTarget && eventTarget.removeEventListener) {
        for (const [type, fn] of events) eventTarget.removeEventListener(type, fn, { capture: true });
      }
      group.removeFromParent();
      pointer.dispose();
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
      get colorMix() { return colorMix; },
      get glyph() { return { x: glyph.x, z: glyph.z, on: glyph.on, alpha: alphas[I_GLYPH] }; },
      get tick() { return { kind: hitKind, t: hitT, alpha: alphas[I_TICK] }; },
      I_GLYPH, I_TICK, I_CORE,
      points,
      alphas,
      sizes,
      positions,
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
