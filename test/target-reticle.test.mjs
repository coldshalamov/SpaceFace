// The pointer (src/render/targetReticle.js): the world-space cursor that becomes the selection circle
// on a lock. Driven with a hand-built state and a stub ground raycast; no game boots.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  createTargetReticle, POINTER_LEASH, RETICLE, RETICLE_PARTICLES, leashBreakPx,
} from '../src/render/targetReticle.js';
import { SIGIL_CLASS, SIGIL_HAIL_ARC, SIGIL_HAIL_AT } from '../src/render/selectionSigil.js';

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
  const { geometry, material } = d.points;
  assert.ok(geometry.isInstancedBufferGeometry);
  assert.equal(geometry.attributes.aMark.count, RETICLE_PARTICLES);
  assert.equal(geometry.instanceCount, 1, 'one instrument, nothing circling it');
  assert.equal(geometry.attributes.aMark.getW(0), 3);
  assert.equal(d.fold, 0, 'the whole mechanism is open');
  assert.equal(material.uniforms.uStreak.value, 0, 'no streak at rest');
  move(840, 400);
  run(STEP);
  assert.equal(material.uniforms.uStreak.value, 1, 'real motion sheds the streak');
  assert.ok(Math.abs(geometry.attributes.aMark.getX(0) - 0.68) < 1e-6, 'the mark is on the mouse the same frame');
  for (const s of material.uniforms.uTrail.value) assert.ok(s.z >= 0 && s.z <= 1, 'no sample outlives the streak');
  run(0.2);
  assert.equal(material.uniforms.uStreak.value, 0, 'and it is gone once the hand stops');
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

test('a lock shows its marks on the first frame while the stroke travels for about 120 ms', () => {
  flight = true;
  const { reticle, move, run, lock } = rig();
  move(800, 400);
  run(0.1);
  lock(hostile(7, -30, 20));
  run(STEP);
  assert.equal(reticle._debug.mode, 'sweep');
  const { geometry } = reticle._debug.points;
  const { aMark, aColor } = geometry.attributes;
  assert.ok(geometry.instanceCount > 2 && geometry.instanceCount <= RETICLE_PARTICLES);
  for (let i = 0; i < 7; i++) {
    assert.ok(aColor.getW(i) < 0, 'the stroke is filaments');
    assert.ok(aColor.getW(i + 1) < aColor.getW(i), 'brighter toward its head');
    assert.equal(aMark.getZ(i), aMark.getX(i + 1), 'successive spans share an endpoint');
    assert.equal(aMark.getW(i), aMark.getY(i + 1));
  }
  assert.equal(aMark.getW(geometry.instanceCount - 1), 3, 'pointer over the stroke');
  assert.ok(Math.abs(aMark.getX(geometry.instanceCount - 1) - 0.6) < 1e-6, 'and still on the mouse');
  assert.ok(reticle.sigil.mesh.visible, 'the circle does not wait for the stroke');
  const g = reticle._debug.glyph;
  assert.ok(g.on && g.alpha === 1 && g.x === -30 && g.z === 20, 'nor does the aim');
  run(RETICLE.sweepS + 2 * STEP);
  const d = reticle._debug;
  assert.equal(d.fold, 1, 'one full mechanism: the pointer keeps only its centre');
  assert.equal(geometry.instanceCount, 2, 'the glyph and the folded pointer');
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

// A Tab (hostile) or Shift-Tab (object) lock through the real resolver and the real reticle: no stub
// subject, so the radius is the one a player is drawn.
function liveLock(radius, targetKind, as = {}) {
  flight = true;
  const target = new EventTarget();
  const reticle = createTargetReticle({ scene: new THREE.Scene(), eventTarget: target, raycast });
  const ship = targetKind === 'hostile';
  const body = { id: 7, type: ship ? 'ship' : 'payload', team: ship ? 2 : null, alive: true, pos: { x: 0, z: 0 }, radius, data: {}, ...as };
  const state = {
    mode: 'flight', tick: 5, playerId: 1, player: { id: 1, team: 0, targetId: null, targetKind: null },
    settings: { video: {}, accessibility: {} }, render: {},
    entities: new Map([[1, { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 } }], [7, body]]),
  };
  let wallT = 0;
  const run = (seconds) => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      wallT += STEP;
      reticle.update(state, localize, { wallDt: STEP, wallT });
    }
  };
  const move = (x, y) => { const e = new Event('mousemove'); e.clientX = x; e.clientY = y; target.dispatchEvent(e); };
  const lock = () => { state.player.targetId = body.id; state.player.targetKind = targetKind; };
  return { reticle, state, run, move, lock };
}

test('the drawn circle hugs the pick: two radii on a ship, 1.6 on a cargo pod, inside 6 to 80', () => {
  for (const [radius, kind, drawn] of [
    [12, 'hostile', 24], [10, 'object', 16],
    [2, 'hostile', 6], [2, 'object', 6],
    [60, 'hostile', 80], [60, 'object', 80],
  ]) {
    const { reticle, run, lock } = liveLock(radius, kind);
    lock(); run(0.3);
    const what = `${kind} of radius ${radius}`;
    const { mesh } = reticle.sigil;
    assert.ok(mesh.visible, what);
    assert.equal(reticle.sigil.inspect().klass, kind === 'hostile' ? SIGIL_CLASS.HOSTILE : SIGIL_CLASS.CARGO, what);
    assert.ok(Math.abs(mesh.scale.x - drawn) < 1e-9 && Math.abs(mesh.scale.z - drawn) < 1e-9,
      `${what}: drawn ${mesh.scale.x}, wanted ${drawn}`);
    reticle.dispose();
  }
});

test('the stroke lands on the drawn rim and the leash stops against it, ship and cargo alike', () => {
  for (const [radius, kind] of [[12, 'hostile'], [10, 'object']]) {
    const { reticle, state, run, move, lock } = liveLock(radius, kind);
    move(800, 400); run(0.05); // the mouse sits 60 WU to the side of the body
    lock(); run(STEP);
    const drawn = reticle.sigil.mesh.scale.x;
    const travelled = 1 - (1 - STEP / RETICLE.sweepS) ** 3; // the stroke's ease-out, one frame in
    const head = 60 + (drawn * 0.93 - 60) * travelled;
    assert.ok(Math.abs(reticle._debug.core.x - head) < 1e-6, `${kind}: the stroke heads for the rim`);
    run(0.5);
    state.render.pointerLeash = { x: 5000, y: 0, max: 170 };
    run(1.5);
    const cap = drawn * POINTER_LEASH.leanMaxRadii;
    assert.ok(Math.abs(reticle._debug.core.x - cap) < 1e-6,
      `${kind}: leans ${reticle._debug.core.x}, the circle allows ${cap}`);
    reticle.dispose();
  }
});

test('the hail mark on a ship that answers stands clear of its hull', () => {
  const { reticle, run, lock } = liveLock(12, 'object', {
    type: 'ship', team: 2, data: { trafficRole: 'hauler', ai: { passive: true } },
  });
  lock(); run(0.3);
  assert.equal(reticle.sigil._u.uHail.value, 1, 'the channel answers and the mark is lit');
  const inner = (SIGIL_HAIL_AT + SIGIL_HAIL_ARC) * reticle.sigil.mesh.scale.x;
  assert.ok(inner > 12, `the first arc is ${inner} out from the centre of a radius-12 hull`);
  reticle.dispose();
});

test('the marks stay on the mouse and the moving target through lock, switch and release', () => {
  flight = true;
  const { reticle, state, move, run, lock } = rig();
  const body = hostile(7, -30, 20);
  const other = hostile(8, 60, -40);
  const frame = (i, sub) => {
    const x = 300 + i * 9;
    move(x, 420);
    if (sub) { sub.x += 1.5; sub.z -= 0.5; state.player.aimLead = { targetId: sub.id, dx: 6, dz: -4, valid: true }; }
    run(STEP);
    const d = reticle._debug;
    const { geometry: { attributes: { aMark }, instanceCount } } = d.points;
    assert.equal(aMark.getW(instanceCount - 1), 3);
    assert.ok(Math.abs(aMark.getX(instanceCount - 1) - (x / 500 - 1)) < 1e-6, `pointer on the mouse, frame ${i}`);
    assert.equal(d.glyph.on, !!sub);
    if (!sub) return;
    assert.ok(d.glyph.x === sub.x + 6 && d.glyph.z === sub.z - 4, `glyph on the live aim, frame ${i}`);
    assert.equal(reticle.sigil.inspect().x, sub.x, 'one circle, on the live body');
  };
  let i = 0;
  while (i < 5) frame(i++, null);
  lock(body); while (i < 9) frame(i++, body);
  lock(other); while (i < 22) frame(i++, other); // switched mid-stroke
  lock(null); while (i < 30) frame(i++, null);
  reticle.dispose();
});

test('nothing travels across frames the player did not see', () => {
  flight = true;
  const { reticle, state, move, run, lock } = rig();
  const filaments = () => {
    const { instanceCount, attributes: { aColor } } = reticle._debug.points.geometry;
    let n = 0; for (let i = 0; i < instanceCount; i++) if (aColor.getW(i) < 0) n++;
    return n;
  };
  move(200, 400); run(0.1);
  lock(hostile(7, 40, 0)); run(2 * STEP);
  assert.ok(filaments() > 0, 'the stroke is in flight');
  flight = false; run(STEP);               // the menu opens mid-stroke
  assert.equal(filaments(), 0);
  assert.equal(state.render.worldPointerLive, false, 'the platform cursor is back for the menu');
  move(900, 700);
  flight = true; run(STEP);
  assert.equal(filaments(), 0, 'the same lock does not replay');
  assert.equal(reticle._debug.points.material.uniforms.uStreak.value, 0, 'no streak from the old place');
  flight = false; lock(hostile(8, -40, 10)); lock(null); run(STEP);
  lock(hostile(8, -40, 10)); flight = true; run(STEP);
  assert.equal(reticle._debug.mode, 'locked', 'a lock first seen on return is simply there');
  assert.equal(filaments(), 0);
  reticle.dispose();
});

test('telekinesis aims with the mouse, so the instrument opens there and the gun glyph leaves', () => {
  flight = true;
  const { reticle, state, move, run, lock } = rig();
  move(700, 400); run(0.05);
  lock(hostile()); run(0.3);
  state.player.telekinesis = { phase: 'aim' };
  run(STEP);
  assert.equal(reticle._debug.fold, 0);
  assert.equal(reticle._debug.glyph.on, false);
  assert.ok(reticle.sigil.mesh.visible, 'the selection is still marked');
  state.player.telekinesis.phase = 'idle';
  run(0.2);
  assert.equal(reticle._debug.fold, 1);
  assert.equal(reticle._debug.glyph.on, true);
  reticle.dispose();
});

test('the leash pulls a strand off the centre, clamped; the aim does not move', () => {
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
  const { alphas, I_TAIL, I_GLYPH, glyph } = reticle._debug;
  assert.ok(alphas.slice(I_TAIL, I_GLYPH).some(a => a > 0), 'the stretched strand is drawn');
  assert.ok(glyph.x === 0 && glyph.z === 0, 'the glyph stays where the guns aim');
  reticle.dispose();
});

test('a dropped lock gives the whole pointer back the same frame while the circle folds', () => {
  flight = true;
  const { reticle, state, move, run, lock } = rig();
  move(900, 400); run(0.05);
  lock(hostile(7, 0, 0));
  run(0.5);
  state.render.pointerLeash = { x: 120, y: 0, max: 170 };
  run(0.2);
  state.entities.set(7, { id: 7, alive: true, pos: { x: 3, z: 0 } }); // the body is still flying
  lock(null);
  run(STEP);
  const d = reticle._debug;
  assert.equal(d.mode, 'free');
  assert.ok(Math.abs(d.core.x - 80) < 1e-4, 'on the pointer at once, whatever the lean was');
  assert.equal(d.fold, 0, 'whole at once');
  assert.equal(d.points.geometry.instanceCount, 1, 'no strand or glyph left behind');
  run(2 * STEP);
  assert.ok(reticle.sigil.mesh.visible, 'the circle folds over a few frames');
  assert.equal(reticle.sigil.inspect().x, 3, 'riding its body');
  run(0.2);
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
  assert.equal(geometry.instanceCount, 2, 'a settled lock only submits its lead glyph and the folded pointer');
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

test('the ring follows the mouse in the second run of a sitting, when a new worker brings a new pointer record', async () => {
  const { liveFlightPointer } = await import('../src/render/vfx.js');
  const state = { render: { flightPointer: { x: 10, y: 20, has: true } } };
  const held = liveFlightPointer(state);
  assert.deepEqual([held.x, held.y, held.has], [10, 20, true]);
  state.render.flightPointer = { x: 700, y: 300, has: true };
  assert.deepEqual([held.x, held.y, held.has], [700, 300, true]);
  delete state.render.flightPointer;
  assert.equal(held.has, false);
});
