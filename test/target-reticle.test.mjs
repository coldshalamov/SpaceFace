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
  assert.equal(geometry.instanceCount, 13, 'the clock shares its draw with four three-tooth trains');
  assert.equal(geometry.attributes.aMark.getW(12), 3, 'the clock is above the motes');
  const { aMark, aColor } = geometry.attributes;
  for (let i = 0; i < 8; i++) {
    assert.ok(aColor.getW(i) < 0, 'the handoff uses filaments');
    assert.equal(aMark.getZ(i), aMark.getX(i + 4), 'successive arcs share the same endpoint');
    assert.equal(aMark.getW(i), aMark.getY(i + 4));
  }
  const before = geometry.attributes.aMark.getX(0);
  run(0.1);
  assert.notEqual(geometry.attributes.aMark.getX(0), before, 'teeth travel even at rest');
  run(STEP, { reduced: true });
  assert.equal(geometry.instanceCount, 1, 'reduced motion keeps the still clock');
  assert.equal(d.pointerVisible, true, 'the free pointer draws while the platform cursor is handed over');
  assert.ok(!reticle.sigil.mesh.visible, 'no circle without a lock');
  reticle.dispose();
});

test('hidden outside flight: no cursor claimed, so the platform cursor stays', () => {
  flight = false;
  const { reticle, state, move, run } = rig();
  move(800, 400);
  run(0.1);
  assert.equal(reticle._debug.points.visible, false);
  assert.ok(!state.render.worldPointerLive);
  flight = true;
  reticle.dispose();
});

test('a lock sweeps the core to the target in about 150 ms, then the circle assembles', () => {
  flight = true;
  const { reticle, move, run, lock } = rig();
  move(800, 400);
  run(0.1);
  lock(hostile(7, -30, 20));
  run(STEP);
  assert.equal(reticle._debug.mode, 'sweep');
  const { geometry } = reticle._debug.points;
  assert.ok(geometry.instanceCount > 1);
  assert.equal(geometry.attributes.aMark.getW(0), -1, 'under-strokes first');
  assert.equal(geometry.attributes.aMark.getW(geometry.instanceCount - 1), 3, 'pointer over the sweep');
  assert.ok(geometry.instanceCount <= RETICLE_PARTICLES);
  assert.ok(!reticle.sigil.mesh.visible, 'the circle waits for the core');
  run(RETICLE.sweepS + 2 * STEP);
  const d = reticle._debug;
  assert.equal(d.mode, 'locked');
  assert.ok(Math.hypot(d.core.x + 30, d.core.z - 20) < 0.5, 'the core is on the target');
  assert.ok(reticle.sigil.mesh.visible);
  assert.equal(reticle.sigil.inspect().klass, SIGIL_CLASS.HOSTILE);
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
  assert.equal(reticle._debug.colorMix, 1, 'the colour does not change while the leash holds');
  reticle.dispose();
});

test('a dropped lock folds the circle and the core returns to the pointer, turning neutral', () => {
  flight = true;
  const { reticle, state, move, run, lock } = rig();
  move(900, 400); run(0.05);
  lock(hostile(7, 0, 0));
  run(0.5);
  state.render.pointerLeash = { x: 120, y: 0, max: 170 };
  run(0.2);
  lock(null);
  run(STEP);
  assert.equal(reticle._debug.mode, 'free');
  assert.ok(reticle._debug.core.x < 80, 'it leaves from the lean, not from the pointer');
  assert.ok(reticle._debug.colorMix > 0.5, 'still the lock colour as it leaves');
  run(0.8);
  const d = reticle._debug;
  assert.ok(Math.abs(d.core.x - 80) < 0.5, 'back on the pointer');
  assert.equal(d.colorMix, 0, 'neutral again');
  assert.ok(!reticle.sigil.mesh.visible, 'the circle folded away');
  reticle.dispose();
});

test('reduced motion: the lock is instant', () => {
  flight = true;
  const { reticle, move, run, lock } = rig();
  move(800, 400); run(0.05, { reduced: true });
  lock(hostile(7, -30, 20));
  run(STEP, { reduced: true });
  assert.equal(reticle._debug.mode, 'locked');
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
  assert.equal(geometry.instanceCount, 1, 'a settled lock only submits its lead glyph');
  assert.equal(before.updateRanges[0].count, 8);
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
