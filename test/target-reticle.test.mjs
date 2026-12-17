// The pointer (src/render/targetReticle.js): the world-space cursor that becomes the selection circle
// on a lock. Driven with a hand-built state and a stub ground raycast; no game boots.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  createTargetReticle, POINTER_LEASH, RETICLE, RETICLE_PARTICLES, leashBreakPx,
} from '../src/render/targetReticle.js';
import { SIGIL_CLASS } from '../src/render/selectionSigil.js';

let flight = true;
globalThis.window = globalThis.window || { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1 };
globalThis.document = { body: { classList: { contains: (c) => flight && c === 'sf-flight-pointer' } } };

// ground = screen: x = (clientX - 500) / 5 world units, z = (clientY - 400) / 5; 5 px per unit.
const raycast = (ndc, out) => { out.x = ndc.x * 100; out.z = -ndc.y * 80; return out; };
const localize = (x, z, out) => { out.x = x; out.z = z; return out; };
const STEP = 1 / 60;

function rig(opts = {}) {
  const scene = new THREE.Scene();
  const target = new EventTarget();
  let sel = null;
  const reticle = createTargetReticle({
    scene, eventTarget: target, raycast, resolve: () => sel,
  });
  const state = { player: { targetId: null }, settings: { video: {}, accessibility: {} }, render: {}, entities: new Map() };
  const move = (x, y) => { const e = new Event('mousemove'); e.clientX = x; e.clientY = y; target.dispatchEvent(e); };
  let wallT = 0;
  const run = (seconds, o = { reduced: false }) => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      wallT += STEP; // the frame clock's wall step and phase (worldFrame.js frameClock)
      reticle.update(state, localize, { ...o, wallDt: STEP, wallT });
    }
  };
  const lock = (s) => { sel = s; state.player.targetId = s ? s.id : null; };
  return { reticle, state, move, run, lock, target };
}
const hostile = (id = 7, x = 40, z = -20) => ({ id, x, z, radius: 10, klass: SIGIL_CLASS.HOSTILE });

test('free: the blue neon-clockwork pointer at the mouse, platform cursor handed over', () => {
  flight = true;
  const { reticle, state, move, run } = rig();
  run(0.2);
  assert.equal(reticle._debug.pointerVisible, false, 'no mouse position yet: no pointer, no stale point');
  move(800, 400);
  run(0.2);
  const d = reticle._debug;
  assert.ok(d.points.visible);
  assert.equal(d.mode, 'free');
  assert.ok(Math.abs(d.core.x - 60) < 0.5 && Math.abs(d.core.z) < 0.5, 'the core is on the pointer');
  assert.equal(state.render.worldPointerLive, true, 'the UI layer is told it may hide the platform cursor');
  assert.equal(reticle.group.children.length, 1, 'the clock and lead marks share a single draw');
  const { geometry } = d.points;
  assert.ok(geometry.isInstancedBufferGeometry);
  assert.equal(geometry.attributes.aMark.count, RETICLE_PARTICLES);
  assert.equal(geometry.instanceCount, 1, 'one analytic instrument; no second decoration orbits it');
  assert.equal(geometry.attributes.aMark.getW(0), 3);
  run(STEP, { reduced: true });
  assert.equal(geometry.instanceCount, 1, 'reduced motion keeps the still clock');
  assert.equal(d.pointerVisible, true, 'the free pointer draws while the platform cursor is handed over');
  assert.ok(!reticle.sigil.mesh.visible, 'no circle without a lock');
  reticle.dispose();
});

test('the stroke runs through the actual recent samples, sheds dust, and cools at rest', () => {
  flight = true;
  const { reticle, move, run } = rig();
  move(500, 400); run(0.1);
  for (let i = 0; i < 6; i++) { move(500 + (i + 1) * 12, 400); run(STEP); }
  const stroke = reticle._debug.stroke;
  const live = stroke.filter(v => v.z < 1 && Math.hypot(v.x, v.y) > 1);
  assert.ok(live.length >= 4, 'several actual samples behind the pointer are in the stroke');
  for (const v of live) {
    assert.ok(v.x < 0 && Math.abs(v.y) < 1e-6, 'every sample lies on the real path, behind the pointer');
    assert.ok(Math.abs(v.x % 12) < 1e-6, 'samples are positions the pointer really had, not interpolated');
  }
  const ages = live.map(v => v.z);
  for (let i = 1; i < ages.length; i++) assert.ok(ages[i] >= ages[i - 1], 'newest first, ageing toward the tail');
  assert.equal(new Set(live.map(v => v.w)).size, live.length, 'each sample keeps its own fleck seed');
  assert.equal(reticle._debug.points.material.uniforms.uStreak.value, 1);
  run(0.3);
  assert.equal(reticle._debug.points.material.uniforms.uStreak.value, 0, 'at rest the stroke cools away');
  reticle.dispose();
});

test('a lock carries a tapered stroke to the rim in about 120 ms; the aim instrument never moves', () => {
  flight = true;
  const { reticle, move, run, lock } = rig();
  move(800, 400);
  run(0.1);
  lock(hostile(7, -30, 20));
  run(STEP);
  const d = reticle._debug;
  assert.equal(d.mode, 'sweep');
  const { geometry } = d.points;
  const { aMark, aColor } = geometry.attributes;
  assert.ok(geometry.instanceCount > 1);
  assert.equal(aMark.getW(0), -1, 'the head spark\'s under-stroke first');
  const last = geometry.instanceCount - 1;
  assert.equal(aMark.getW(last), 3, 'the instrument over the carry');
  assert.ok(Math.abs(aMark.getX(last) - 60) < 1e-4 && Math.abs(aMark.getY(last)) < 1e-4, 'drawn on the true pointer');
  assert.ok(geometry.instanceCount <= RETICLE_PARTICLES);
  assert.ok(!reticle.sigil.mesh.visible, 'the circle waits for the stroke');
  assert.ok(Math.abs(d.entry - Math.atan2(0 - 20, 60 + 30)) < 1e-6, 'it lands on the rim facing the pointer');
  run(STEP * 3);
  // The stroke narrows from head to tail: the taper rides in each span's packed record.
  const tapers = [];
  for (let i = 0; i < geometry.instanceCount; i++) if (aColor.getW(i) < 0) tapers.push(Math.floor(-aColor.getW(i)));
  assert.ok(tapers.length >= 8, 'stroke spans and flecks are filaments');
  assert.ok(tapers[0] < tapers[7], 'the head is wider than the tail');
  for (let i = 0; i < 4; i++) {
    run(STEP);
    assert.ok(Math.abs(d.aim.x - 60) < 1e-6 && Math.abs(d.aim.z) < 1e-6, 'true aim never interpolates toward the lock');
  }
  run(RETICLE.sweepS);
  assert.equal(d.mode, 'locked', 'landed within the clamp');
  assert.ok(Math.hypot(d.core.x + 30, d.core.z - 20) < 0.5, 'the lock point is the target');
  assert.ok(reticle.sigil.mesh.visible);
  assert.equal(reticle.sigil.inspect().klass, SIGIL_CLASS.HOSTILE);
  assert.ok(Math.abs(reticle.sigil._u.uEntry.value - d.entry) < 1e-6, 'the teeth assemble from where the stroke landed');
  assert.equal(d.pointerVisible, true, 'the aim instrument stays on the pointer while locked');
  reticle.dispose();
});

test('a switch drops the old circle at once and a rapid change restarts from the present head', () => {
  flight = true;
  const { reticle, move, run, lock } = rig();
  move(800, 400); run(0.05);
  lock(hostile(7, -30, 20));
  run(0.3);
  assert.ok(reticle.sigil.mesh.visible);
  lock(hostile(8, 40, 60));
  run(STEP);
  assert.ok(!reticle.sigil.mesh.visible, 'one selected life: the old circle is gone the frame the switch lands');
  run(STEP * 3);
  const head = { ...reticle._debug.core };
  assert.equal(reticle._debug.mode, 'sweep');
  lock(hostile(9, -60, -40));
  run(STEP);
  const want = Math.atan2(head.z + 40, head.x + 60);
  assert.ok(Math.abs(reticle._debug.entry - want) < 1e-6, 'the new carry leaves from where the last one was, not from the pointer');
  run(RETICLE.sweepS + STEP);
  assert.equal(reticle._debug.lockId, 9);
  assert.equal(reticle._debug.mode, 'locked');
  reticle.dispose();
});

test('object locks draw the gray 0.8x circle; a game focus draws blue', () => {
  flight = true;
  const a = rig();
  a.move(500, 400); a.run(0.05);
  a.lock({ id: 3, x: 0, z: 0, radius: 10, klass: SIGIL_CLASS.CARGO });
  a.run(0.4);
  const obj = a.reticle.sigil.inspect();
  const b = rig();
  b.move(500, 400); b.run(0.05);
  b.lock(hostile(4, 0, 0));
  b.run(0.4);
  const hos = b.reticle.sigil.inspect();
  assert.equal(obj.klass, SIGIL_CLASS.CARGO);
  assert.ok(Math.abs(obj.radius / hos.radius - 0.8) < 1e-6, 'objects wear a 0.8x circle');
  const c = rig();
  c.move(500, 400); c.run(0.05);
  c.lock({ id: 5, x: 0, z: 0, radius: 10, klass: SIGIL_CLASS.FRIENDLY });
  c.run(0.4);
  assert.equal(c.reticle.sigil.inspect().klass, SIGIL_CLASS.FRIENDLY);
  for (const r of [a, b, c]) r.reticle.dispose();
});

test('the leash leans the core off the centre, clamped, and the tail appears; colour holds', () => {
  flight = true;
  const { reticle, state, move, run, lock } = rig();
  move(500, 400); run(0.05);
  lock(hostile(7, 0, 0));
  run(0.5);
  const centred = reticle._debug.core;
  assert.ok(Math.hypot(centred.x, centred.z) < 0.5);
  state.render.pointerLeash = { x: 60, y: 0, max: 170 };
  run(0.4);
  const d = reticle._debug;
  assert.ok(d.core.x > 5, 'leans along the drag');
  assert.equal(d.mode, 'locked', 'a short drag never breaks the lock');
  state.render.pointerLeash = { x: 5000, y: 0, max: 170 };
  run(0.4);
  const cap = reticle.sigil.inspect().radius * POINTER_LEASH.leanMaxRadii;
  assert.ok(reticle._debug.core.x <= cap + 1e-6, 'the lean is clamped to the sigil');
  const { alphas, I_TAIL, I_BURST } = reticle._debug;
  assert.ok(alphas.slice(I_TAIL, I_BURST).some(a => a > 0), 'the stretched tail is drawn');
  assert.ok(Math.hypot(reticle._debug.aim.x, reticle._debug.aim.z) < 1e-6, 'the aim instrument stays on the pointer');
  reticle.dispose();
});

test('a released lock folds in about 120 ms; nothing flies back, the pointer was never moved', () => {
  flight = true;
  const { reticle, state, move, run, lock } = rig();
  move(900, 400); run(0.05);
  lock(hostile(7, 0, 0));
  run(0.5);
  state.render.pointerLeash = { x: 120, y: 0, max: 170 };
  run(0.2);
  lock(null);
  run(STEP);
  const d = reticle._debug;
  assert.equal(d.mode, 'free');
  assert.ok(Math.abs(d.core.x - 80) < 0.5, 'the aim mark is on the pointer the same frame');
  assert.equal(d.alphas[d.I_CORE], 0, 'no spark flies back');
  run(0.12);
  assert.ok(!reticle.sigil.mesh.visible, 'the circle folded away within the clamp');
  reticle.dispose();
});

test('a lock made behind a menu shows its circle on return with no carry across the hidden frames', () => {
  flight = false;
  const { reticle, move, run, lock } = rig();
  move(800, 400); run(0.1);
  lock(hostile(7, -30, 20));
  run(0.2);
  flight = true;
  run(STEP);
  const d = reticle._debug;
  assert.equal(d.mode, 'locked', 'no trajectory drawn through the menu');
  assert.ok(reticle.sigil.mesh.visible);
  assert.equal(d.headOn, false);
  for (const v of d.stroke) assert.ok(v.z >= 1 || Math.hypot(v.x, v.y) < 1e-6, 'no stroke history from before the menu');
  reticle.dispose();
});

test('a fading screen (death, the hand of cards) cuts a carry short instead of drawing it on', () => {
  flight = true;
  const { reticle, state, move, run, lock } = rig();
  move(800, 400); run(0.05);
  lock(hostile(7, -30, 20));
  run(STEP);
  assert.equal(reticle._debug.mode, 'sweep');
  state.player.alive = false;
  run(STEP);
  assert.equal(reticle._debug.mode, 'locked');
  assert.equal(reticle._debug.headOn, false);
  reticle.dispose();
});

test('reduced motion: the lock is instant, on the closed mechanism', () => {
  flight = true;
  const { reticle, state, move, run, lock } = rig();
  state.settings = { video: { motionReduce: true }, accessibility: {} };
  move(800, 400); run(0.05, { reduced: true });
  lock(hostile(7, -30, 20));
  run(STEP, { reduced: true });
  assert.equal(reticle._debug.mode, 'locked');
  assert.ok(reticle.sigil.mesh.visible, 'selected on the first frame');
  assert.equal(reticle.sigil._u.uInstant.value, 1, 'the mechanism is shown closed');
  reticle.dispose();
});

test('the leash numbers live in one table and the break distance is the larger of 170 px and 16%', () => {
  assert.equal(POINTER_LEASH.breakPx, 170);
  assert.equal(leashBreakPx(1920, 1080), Math.max(170, 1080 * 0.16));
  assert.equal(leashBreakPx(800, 500), 170);
});

test('a steady frame allocates nothing: the update is built on preallocated buffers', () => {
  flight = true;
  const { reticle, move, run, lock } = rig();
  move(800, 400); run(0.05);
  lock(hostile());
  run(0.5);
  const geometry = reticle._debug.points.geometry;
  const before = geometry.attributes.aMark.data;
  run(0.2);
  assert.equal(geometry.attributes.aMark.data, before);
  assert.equal(geometry.attributes.aColor.data, before);
  assert.equal(geometry.instanceCount, 2, 'a settled lock submits its lead glyph and the aim instrument');
  assert.equal(before.updateRanges[0].count, 16);
  reticle.dispose();
});

test('blue focus: the flyby-focus trainer body is drawn blue while no Tab lock is held, and a Tab lock wins', async () => {
  const { resolveSelectionSigil } = await import('../src/render/selectionSigil.js');
  const trainer = { id: 31, alive: true, type: 'drone', pos: { x: 40, z: 20 }, radius: 9, data: { onboardingTraining: true, trainingFocusEligible: true } };
  const rock = { id: 32, alive: true, type: 'asteroid', pos: { x: -10, z: 5 }, radius: 12, data: {} };
  const state = { tick: 1, player: { id: 1, team: 0, targetId: null, flybyFocus: { active: true, targetId: 31 } }, entities: new Map([[31, trainer], [32, rock]]) };
  const free = resolveSelectionSigil(state);
  assert.ok(free, 'the trainer is the subject');
  assert.equal(free.id, 31);
  assert.equal(free.klass, SIGIL_CLASS.FRIENDLY);
  state.player.targetId = 32;
  const locked = resolveSelectionSigil(state);
  assert.equal(locked && locked.id, 32, 'a Tab lock always wins');
  assert.notEqual(locked && locked.klass, SIGIL_CLASS.FRIENDLY);
});

test('mirror-shaped state, real resolver, no mouse pointer: a Tab lock still draws the circle at the body', () => {
  // The T4 play showed targetId set on the main mirror and no circle: the reticle returned early
  // whenever the mouse-pointer body class was absent (stick play, auto-target mode, an unfocused page).
  for (const [id, type, team, klass] of [[335, 'ship', 2, SIGIL_CLASS.HOSTILE], [331, 'asteroid', null, SIGIL_CLASS.CARGO]]) {
    for (const pointer of [false, true]) {
      flight = pointer;
      const scene = new THREE.Scene();
      const reticle = createTargetReticle({ scene, eventTarget: new EventTarget(), raycast });
      const body = { id, type, team, alive: true, pos: { x: 55, z: -35 }, radius: 12, data: {} };
      const state = {
        tick: 5, playerId: 1,
        player: { id: 1, team: 0, targetId: id, targetKind: type === 'ship' ? 'hostile' : 'object' },
        settings: { video: {}, accessibility: {} }, render: {}, entities: new Map([[1, { id: 1, type: 'ship', team: 0, pos: { x: 0, z: 0 }, alive: true }], [id, body]]),
      };
      for (let i = 0; i < 40; i++) reticle.update(state, localize, { wallDt: STEP, wallT: (i + 1) * STEP });
      const m = reticle.sigil.mesh;
      assert.ok(m.visible, `circle visible (${type}, pointer ${pointer})`);
      assert.ok(Math.abs(m.position.x - 55) < 1e-6 && Math.abs(m.position.z + 35) < 1e-6, 'at the body');
      assert.equal(reticle.sigil.inspect().klass, klass);
      state.player.targetId = null;
      for (let i = 0; i < 60; i++) reticle.update(state, localize, { wallDt: STEP, wallT: (50 + i) * STEP });
      assert.ok(!m.visible, 'folds away when the lock drops');
      reticle.dispose();
    }
  }
});
