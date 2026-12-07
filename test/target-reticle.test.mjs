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
    scene, eventTarget: target, raycast, resolve: () => sel, pacing: () => (opts.pace ?? 1),
    selectNext: opts.selectNext || null,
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

test('free: one neutral particle crosshair at the pointer, platform cursor handed over', () => {
  flight = true;
  const { reticle, state, move, run } = rig();
  move(800, 400);
  run(0.2);
  const d = reticle._debug;
  assert.ok(d.points.visible);
  assert.equal(d.mode, 'free');
  assert.ok(Math.abs(d.core.x - 60) < 0.5 && Math.abs(d.core.z) < 0.5, 'the core is on the pointer');
  assert.equal(state.render.worldPointerLive, true, 'the UI layer is told it may hide the platform cursor');
  assert.equal(d.positions.length, RETICLE_PARTICLES * 3, 'one fixed buffer, a few hundred particles at most');
  assert.ok(RETICLE_PARTICLES <= 300);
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
  assert.ok(reticle._debug.alphas.some((a, i) => i >= 1 + 12 + 6 && i < 1 + 12 + 6 + 14 && a > 0), 'the stretched tail is drawn');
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

test('near-freeze: Tab is predicted with the sim chooser and drawn at once; the sim then confirms', () => {
  flight = true;
  const calls = [];
  const { reticle, state, move, run, lock } = rig({
    pace: 0.03,
    selectNext: (st, kind, pointer, cycle) => { calls.push({ kind, pointer: { x: pointer.x, z: pointer.z }, cycle }); return { id: 9, kind, cycle: { kind, ids: [9], index: 0, until: 1 } }; },
  });
  state.entities.set(9, { id: 9, alive: true, pos: { x: 10, z: 10 }, radius: 8 });
  move(800, 400); run(0.1);
  reticle._debug.pressTab(false);
  run(RETICLE.sweepS + 3 * STEP);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].kind, 'hostile');
  assert.ok(Math.abs(calls[0].pointer.x - 60) < 0.5, 'chosen from the pointer');
  assert.equal(reticle._debug.predicted, 9);
  assert.equal(reticle._debug.mode, 'locked', 'drawn before the sim has ticked');
  lock(hostile(9, 10, 10));
  run(STEP);
  assert.equal(reticle._debug.predicted, null, 'the sim confirmed');
  assert.equal(reticle._debug.mode, 'locked');
  reticle.dispose();
});

test('at normal pace nothing is predicted: the sim answers within a tick', () => {
  flight = true;
  let n = 0;
  const { reticle, move, run } = rig({ pace: 1, selectNext: () => { n++; return { id: 9, kind: 'hostile', cycle: null }; } });
  move(800, 400); run(0.1);
  reticle._debug.pressTab(false);
  run(0.1);
  assert.equal(n, 0);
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
  const before = reticle._debug.positions;
  run(0.2);
  assert.equal(reticle._debug.positions, before);
  reticle.dispose();
});
