// The pointer (src/render/targetReticle.js, livingPointer.js): the exact centre on the mouse, the loose
// swarm round it, and the same grains flying out to close a mark under a lock. Driven with a hand-built state and a stub ground raycast; no game boots.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { createTargetReticle, POINTER_LEASH, RETICLE, leashBreakPx } from '../src/render/targetReticle.js';
import { GRAINS, POINTER_ROLE } from '../src/render/livingPointer.js';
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
// What the one draw holds: shape 0 a grain, 1 the centre, 2 the lead glyph, 3 the hit tick.
function drawn(reticle, shape) {
  const { geometry } = reticle.mesh, { aAt, aGlass } = geometry.attributes, out = [];
  for (let i = 0; i < geometry.instanceCount; i++) if (aAt.getW(i) === shape) out.push({ i, x: aAt.getX(i), z: aAt.getZ(i), nx: aGlass.getX(i), ny: aGlass.getY(i) });
  return out;
}
const centre = (reticle) => drawn(reticle, 1)[0];
const hostile = (id = 7, x = 40, z = -20) => ({ id, x, z, radius: 10, klass: SIGIL_CLASS.HOSTILE });

test('Swarm holds aim and the cable while the selected Wasp waits for its own visible hull', () => {
  const { state, move, lock, run, reticle } = rig();
  const ship = { id: 393, type: 'ship', occupantGeneration: 489, alive: true,
    pos: { x: 40, z: -20 }, presentationAdmission: 'pending' };
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 2 };
  state.entities.set(ship.id, ship);
  state.render.meshes = new Map();
  const cable = { wasActive: true, lastTargetId: ship.id, lastTargetGeneration: 489, mesh: { visible: true } };
  move(750, 350);
  lock(hostile(ship.id));
  run(0.3, { cable });
  const d = reticle._debug;
  assert.equal(d.frame.mark.on, false);
  assert.equal(d.frame.grip.on, false);
  assert.equal(d.lockId, ship.id);
  assert.equal(d.frame.glyph.on, true);
  assert.equal(d.pointerVisible, true);
  assert.equal(cable.mesh.visible, true);
  const root = { visible: true, userData: { presentationEntityId: ship.id, presentationOccupantGeneration: 488 },
    __sfStandInRow: { drawn: true } };
  state.render.meshes.set(ship.id, root);
  run(STEP, { cable });
  assert.equal(d.frame.mark.on, false, 'the previous occupant cannot admit the new mark');
  root.userData.presentationOccupantGeneration = 489;
  run(STEP, { cable });
  assert.equal(d.frame.mark.on, true, 'a visible stand-in is enough');
  assert.equal(d.frame.grip.on, true);
  root.__sfStandInRow.drawn = false;
  run(STEP, { cable });
  assert.equal(d.frame.mark.on, false, 'a pending container alone is empty');
  state.render.combatActors = { active: true, entities: new Map([[ship.id, { ...ship, presentationAdmission: 'ready' }]]) };
  run(STEP, { cable });
  assert.equal(d.frame.mark.on, true, 'the actor may be ready while the mirror is pending');
  root.visible = false;
  run(STEP, { cable });
  assert.equal(d.frame.mark.on, false);
  assert.equal(d.frame.grip.on, false);
  assert.equal(d.lockId, ship.id);
  reticle.dispose();
});

test('free: the centre is on the mouse the same frame, the swarm is round it, platform cursor handed over', () => {
  flight = true;
  const { reticle, state, move, run } = rig();
  run(0.2);
  assert.equal(reticle._debug.pointerVisible, false, 'no mouse position yet: no pointer, no stale point');
  assert.equal(reticle.mesh.visible, false);
  move(800, 400);
  run(0.2);
  const d = reticle._debug;
  assert.equal(d.mode, 'free');
  assert.ok(Math.abs(d.core.x - 60) < 0.5 && Math.abs(d.core.z) < 0.5, 'the core is on the pointer');
  assert.equal(state.render.worldPointerLive, true, 'the UI layer is told it may hide the platform cursor');
  assert.equal(reticle.group.children.length, 1, 'everything the pointer is shares one draw');
  assert.ok(reticle.mesh.geometry.isInstancedBufferGeometry);
  assert.ok(drawn(reticle, 0).length > GRAINS * 0.8 && drawn(reticle, 0).length <= GRAINS);
  for (const x of [840, 300, 950, 410]) {
    move(x, 400); run(STEP);
    assert.ok(Math.abs(centre(reticle).nx - (x / 500 - 1)) < 1e-6, 'the centre never trails the hand');
    assert.equal(centre(reticle).i, reticle.mesh.geometry.instanceCount - 1, 'nothing is drawn over it');
  }
  const mean = () => { const g = drawn(reticle, 0); return g.reduce((n, p) => n + p.nx, 0) / g.length; };
  assert.ok(mean() - centre(reticle).nx > 0.002, 'the loose part streams behind a fast hand');
  assert.ok(drawn(reticle, 0).every((p) => Math.hypot((p.nx - centre(reticle).nx) * 500, (p.ny - centre(reticle).ny) * 400) < 140), 'and never far');
  run(1);
  assert.ok(Math.abs(mean() - centre(reticle).nx) * 500 < 14, 'then it is round the hand again');
  run(2, { reduced: true });
  const still = drawn(reticle, 0).map((p) => p.nx);
  run(0.5, { reduced: true });
  assert.deepEqual(drawn(reticle, 0).map((p) => p.nx), still, 'reduced motion holds it still');
  assert.equal(reticle.mark.inspect().visible, false, 'no mark without a lock');
  reticle.dispose();
});

test('specks in front of the centre are drawn after those behind it', () => {
  flight = true;
  const { reticle, move, run } = rig();
  move(700, 300); run(0.7);
  const { aRun, aTint } = reticle.mesh.geometry.attributes, g = drawn(reticle, 0), half = g.length >> 1;
  const bright = (list) => list.reduce((n, p) => n + Math.abs(aRun.getW(p.i)) * aTint.getW(p.i), 0) / list.length;
  assert.ok(bright(g.slice(half)) > bright(g.slice(0, half)) * 1.3, 'near ones bigger and brighter');
  reticle.dispose();
});

test('casts take twelve grains and read by different outlines even in a monochrome pilot sight', () => {
  flight = true;
  const { reticle, state, move, run } = rig();
  state.camera = { viewMix: 1 };
  move(760, 260);
  run(0.25);
  const at = centre(reticle), shapes = new Set();
  const outlines = () => drawn(reticle, 0).map(p => {
    const run = reticle.mesh.geometry.attributes.aRun;
    const x = (p.nx - at.nx) * 500, y = (p.ny - at.ny) * 400;
    const dx = run.getX(p.i), dy = run.getY(p.i);
    const t = Math.max(-1, Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy)));
    assert.ok(Math.hypot(x + dx * t, y + dy * t) > 3, 'open centre for the aim pip');
    return [x, y, dx, dy].map(Math.round);
  });
  for (const power of ['pull', 'shove', 'pin', 'bomb', 'rig']) {
    reticle.notePower({ power, accepted: true });
    run(STEP);
    assert.equal(reticle.swarm.count(POINTER_ROLE.CAST), 12);
    const start = outlines();
    assert.equal(start.length, 12);
    shapes.add(JSON.stringify(start));
    run(0.21);
    assert.notDeepEqual(outlines(), start);
    if (power === 'shove') {
      const end = outlines();
      for (const [i, [x, y]] of end.entries()) {
        assert.ok(Math.hypot(x, y) > Math.hypot(...start[i].slice(0, 2)) + 4);
      }
      for (const axis of [0, 1]) assert.ok(Math.abs(end.reduce((s, p) => s + p[axis], 0)) <= 6,
        'the radial pressure fronts stay centred on the sight');
    }
    assert.equal(centre(reticle).nx, at.nx);
    assert.equal(centre(reticle).ny, at.ny);
    run(0.3);
    assert.equal(reticle.mesh.geometry.instanceCount, 1, 'recover to the bare sight');
  }
  assert.equal(shapes.size, 5);
  run(STEP, { preview: { power: 'pull', blocked: 'empty' } });
  assert.equal(reticle.swarm.count(POINTER_ROLE.CAST), 0);
  run(STEP, { preview: { power: 'pull' } });
  assert.equal(reticle.swarm.count(POINTER_ROLE.CAST), 12);
  reticle.notePower({ power: 'pull', accepted: false });
  run(STEP);
  assert.equal(reticle.swarm.count(POINTER_ROLE.CAST), 0);
  reticle.notePower({ power: 'bomb', accepted: true });
  run(STEP, { reduced: true });
  const quiet = outlines();
  run(0.25, { reduced: true });
  assert.deepEqual(outlines(), quiet);
  reticle.dispose();
});

test('the displayed camera retracts the companion into a pilot sight without moving aim or hiding a power', () => {
  flight = true;
  const { reticle, state, move, run, lock } = rig();
  move(725, 300);
  state.camera = { viewKind: 'racing', viewMix: 0 };
  run(0.2);
  const glass = reticle.mesh.geometry.attributes.aGlass;
  const loose = () => drawn(reticle, 0).filter(p => glass.getZ(p.i) === 0);
  assert.ok(loose().length > 100, 'overhead until the camera actually moves');
  const at = centre(reticle);
  state.camera.viewMix = 1;
  run(STEP);
  assert.equal(reticle.mesh.geometry.instanceCount, 1, 'a solo gunsight in chase');
  assert.equal(centre(reticle).nx, at.nx);
  assert.equal(centre(reticle).ny, at.ny);
  assert.equal(state.render.worldPointerLive, true);
  lock(hostile());
  const held = { n: 1, x: [12], z: [15], r: [6], free: () => true, heavy: () => false };
  run(STEP, { held });
  assert.equal(reticle.mark.inspect().landed, 1, 'pilot sees the lock without a swarm crossing the camera');
  assert.ok(reticle.swarm.count(POINTER_ROLE.HAND) > 0, 'power still reaches the held object');
  assert.equal(loose().length, 0);
  state.camera.viewMix = 0;
  run(STEP, { held });
  assert.ok(loose().length > 30);
  assert.equal(centre(reticle).nx, at.nx);
  assert.equal(centre(reticle).ny, at.ny);
  assert.equal(reticle.mark.inspect().x, 40);
  reticle.dispose();
});

test('on the way into chase the loose filaments retreat to the projected hull independently of the pinpoint', () => {
  flight = true;
  const { reticle, state, move, run } = rig();
  state.playerId = 1;
  state.entities.set(1, { id: 1, alive: true, pos: { x: -20, z: 0 } });
  const camera = state.render.camera = new THREE.PerspectiveCamera(60, 1.25, 1, 1000);
  camera.position.set(0, 100, 0);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  move(780, 300);
  state.camera = { viewMix: 0 };
  run(0.25);
  const point = centre(reticle);
  state.camera.viewMix = 0.5;
  run(STEP);
  assert.ok(drawn(reticle, 0).some(p => p.nx < 0.1), 'some grains are halfway home');
  assert.equal(centre(reticle).nx, point.nx);
  assert.equal(centre(reticle).ny, point.ny);
  run(STEP, { reduced: true });
  assert.ok(drawn(reticle, 0).every(p => p.nx > 0.4), 'reduced motion just fades the hand');
  reticle.dispose();
});

test('the companion returns to the drawn ship above the arena and grips the steep cable and caught plate', t => {
  flight = true;
  const { reticle, state, move, run } = rig();
  t.after(() => reticle.dispose());
  const camera = state.render.camera = new THREE.PerspectiveCamera(60, 1.25, 1, 1000);
  camera.position.set(0, 65, 140);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  state.playerId = 1;
  state.entities.set(1, { id: 1, alive: true, pos: { x: -22, y: 5, z: 0 } });
  state.entities.set(2, { id: 2, alive: true, pos: { x: 0, y: 5, z: 0 }, radius: 6 });
  const pilot = new THREE.Vector3(-20, 36, 0);
  const rock = new THREE.Vector3(0, -12, 0);
  state.render.frameRecord = { frame: 23, presented(id, out) { return Object.assign(out, id === 1 ? pilot : rock); } };
  move(781, 302);
  state.camera = { viewMix: 0 };
  run(.25);
  const point = centre(reticle);
  state.camera.viewMix = .5;
  const held = { n: 1, free: () => true, heavy: () => false, x: [35], z: [2], y: [30], r: [8] };
  const cable = { wasActive: true, lastTargetId: 2, sourcePose: pilot };
  run(STEP, { held, cable });
  const f = reticle._debug.frame;
  const sight = pilot.clone().project(camera);
  assert.ok(f.ship.stowing && Math.abs(f.ship.ny - sight.y) < 1e-6);
  assert.equal(f.hands.y[0], 30);
  const grip = f.grip;
  assert.ok(grip.on && Math.abs(grip.reach - 52) < 1e-6);
  assert.ok(Math.abs(grip.y) < 1e-5 && Math.abs(grip.x + 5) < 1e-5);
  // Sample the same rising line on the next frame, including its drawn length.
  cable.centerline = { segments: 2, x: [-20, -10, 0], z: [0, 0, 0], along: [0, .5, 1],
    length: 20, ay: 36, dy: -48 };
  run(STEP, { held, cable });
  assert.ok(Math.abs(grip.y) < 1e-5 && Math.abs(grip.x + 5) < 1e-5);
  assert.ok(Math.abs(grip.reach - 52) < 1e-5);
  assert.equal(centre(reticle).nx, point.nx);
  assert.equal(centre(reticle).ny, point.ny);
});

test('five follow a real fling once, never a hidden cable, re-grip, quiet drop or recycled slot', t => {
  flight = true;
  const { reticle, state, move, run } = rig();
  t.after(() => reticle.dispose());
  state.playerId = 1;
  state.entities.set(1, { id: 1, alive: true, pos: { x: -30, z: 0 } });
  const plate = { id: 2, alive: true, occupantGeneration: 6, pos: { x: 35, z: 8 }, vel: { x: 100, z: 0 } };
  state.entities.set(2, plate);
  const cable = { wasActive: true, lastTargetId: 2, lastTargetGeneration: 6, sourcePose: { x: -30, z: 0 } };
  const runtime = (state.massline2 = { throw: {} }).throw;
  const frame = reticle._debug.frame;
  move(781, 302);
  run(.25, { cable });
  assert.ok(frame.grip.on);
  run(STEP, { cable: { ...cable, mesh: { visible: false } } });
  assert.equal(frame.chase.on, false);
  run(STEP, { cable });
  runtime.lastThrow = { releaseId: 'massline:throw:20:2', payloadId: 2, payloadGeneration: 6 };
  run(STEP);
  assert.equal(frame.chase.on, true);
  assert.equal(reticle.swarm.count(POINTER_ROLE.CHASER), 5);
  run(STEP, { cable });
  assert.equal(frame.chase.on, false);
  run(STEP);
  assert.equal(frame.chase.on, false, 'old fling cannot author a quiet release');
  run(STEP, { cable });
  runtime.lastThrow = { ...runtime.lastThrow, releaseId: 'massline:throw:24:2' };
  plate.occupantGeneration++;
  run(STEP);
  assert.equal(frame.chase.on, false);
  cable.lastTargetGeneration++;
  run(STEP, { cable });
  run(STEP);
  assert.equal(frame.chase.on, false);
  runtime.lastThrow = { releaseId: 'massline:throw:28:2', payloadId: 2, tick: 28 };
  run(STEP);
  assert.equal(frame.chase.on, true, 'compact worker receipt may arrive a frame behind the line');
});

test('on a stick it is where the player points; at rest it waits off the bow, never at a parked mouse', () => {
  flight = false;
  const { reticle, state, move, run } = rig();
  const camera = new THREE.OrthographicCamera(-100, 100, 80, -80, 1, 1000);
  camera.position.set(0, 500, 0); camera.up.set(0, 0, -1); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  state.mode = 'flight'; state.render.camera = camera; state.playerId = 1;
  state.entities.set(1, { id: 1, alive: true, pos: { x: 0, z: 0 }, radius: 8 });
  move(900, 700);
  state.input = { aimWorld: { x: 60, z: 0 }, aimFromStick: true, tetherPointer: { x: 50, z: 30, active: true }, aimAngle: 0 };
  run(0.1);
  assert.ok(Math.abs(centre(reticle).nx - 0.5) < 1e-6 && Math.abs(centre(reticle).ny + 0.375) < 1e-6, 'where the Rope will reach, not where the guns were helped to');
  flight = true; // the stick springs back: the page is in mouse mode again, with the mouse where it was left
  state.input = { aimWorld: { x: 60, z: 0 }, aimFromIdleStick: true, aimAngle: Math.PI };
  run(0.1);
  assert.equal(centre(reticle).nx, -1, 'off the bow, pinned to the glass');
  assert.ok(Math.abs(centre(reticle).ny) < 1e-6);
  assert.equal(state.render.worldPointerLive, true, 'the parked platform cursor is not left behind');
  reticle.dispose();
});

test('the held controller sight uses flight height through a camera blend and drops it on a planar aim', t => {
  flight = false;
  const { reticle, state, run } = rig();
  t.after(() => { flight = true; reticle.dispose(); });
  state.mode = 'flight';
  state.camera = { viewMix: .43 };
  const camera = state.render.camera = new THREE.PerspectiveCamera(65, 1.25, 1, 1000);
  camera.position.set(0, 70, 138);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const aim = { x: 31, y: 34, z: -22 };
  state.input = { viewAimHeld: true, aimWorld: aim };
  for (const y of [34, 0]) {
    if (!y) delete aim.y;
    run(STEP);
    const pos = new THREE.Vector3(aim.x, y, aim.z).project(camera);
    assert.ok(Math.abs(centre(reticle).nx - pos.x) < 1e-6);
    assert.ok(Math.abs(centre(reticle).ny - pos.y) < 1e-6);
    assert.equal(reticle._debug.frame.core.y, y);
  }
});

test('hidden outside flight: no cursor claimed, so the platform cursor stays', () => {
  flight = false;
  const { reticle, state, move, run } = rig();
  move(800, 400);
  run(0.1);
  assert.equal(reticle.mesh.visible, false);
  assert.ok(!state.render.worldPointerLive);
  flight = true;
  reticle.dispose();
});

test('a lock shows its aim on the first frame, and grains fly out and close the mark in about 120 ms', () => {
  flight = true;
  const { reticle, move, run, lock } = rig();
  move(800, 400);
  run(0.1);
  lock(hostile(7, -30, 20));
  run(STEP);
  assert.equal(reticle._debug.mode, 'sweep');
  assert.ok(Math.abs(centre(reticle).nx - 0.6) < 1e-6, 'the centre stays on the mouse');
  const g = reticle._debug.glyph;
  assert.ok(g.on && g.alpha === 1 && g.x === -30 && g.z === 20, 'the aim does not wait');
  assert.ok(reticle.mark.inspect().landed < 0.6, 'the grains are still on their way');
  run(RETICLE.sweepS + 2 * STEP);
  const m = reticle.mark.inspect();
  assert.equal(reticle._debug.mode, 'locked');
  assert.equal(m.landed, 1); assert.ok(m.visible && m.grains > 40);
  assert.equal(m.klass, SIGIL_CLASS.HOSTILE);
  assert.ok(reticle.swarm.count(POINTER_ROLE.LOOSE) >= 28, 'some always stay with the hand');
  const { aGlass, aAt } = reticle.mesh.geometry.attributes;
  const teeth = drawn(reticle, 0).filter(p => aGlass.getZ(p.i) === 2);
  assert.equal(teeth.length, m.grains, 'the hull can hide the mark');
  assert.ok(teeth.every(p => Math.abs(p.x + 30) > 5), 'no ring across the target');
  const ys = teeth.map(p => aAt.getY(p.i));
  assert.ok(Math.min(...ys) < -5 && Math.max(...ys) > 5, 'the teeth lean through the hull');
  reticle.dispose();
});

test('object locks draw the gray 0.8x brackets; a game focus draws blue', () => {
  flight = true;
  const a = rig();
  a.move(500, 400); a.run(0.05);
  a.lock({ id: 3, x: 0, z: 0, radius: 10, klass: SIGIL_CLASS.CARGO });
  a.run(0.4);
  const obj = a.reticle.mark.inspect();
  const b = rig();
  b.move(500, 400); b.run(0.05);
  b.lock(hostile(4, 0, 0));
  b.run(0.4);
  const hos = b.reticle.mark.inspect();
  assert.equal(obj.klass, SIGIL_CLASS.CARGO);
  assert.ok(Math.abs(obj.radius / hos.radius - 0.8) < 1e-6, 'objects wear a 0.8x circle');
  const c = rig();
  c.move(500, 400); c.run(0.05);
  c.lock({ id: 5, x: 0, z: 0, radius: 10, klass: SIGIL_CLASS.FRIENDLY });
  c.run(0.4);
  assert.equal(c.reticle.mark.inspect().klass, SIGIL_CLASS.FRIENDLY);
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

test('the mark rides the presented hull while the diamond and hit tick share absolute intercept height', () => {
  const { reticle, state, run, move, lock } = liveLock(10, 'hostile', { pos: { x: 0, y: 92, z: 0 } });
  let height = 45;
  state.render.frameRecord = {
    frame: 8, alpha: .5,
    presented(id, out) {
      out.x = id === 7 ? 40 : 0;
      out.z = id === 7 ? -20 : 0;
      if ('y' in out) out.y = id === 7 ? height : 0;
      return out;
    },
  };
  move(800, 300); lock(); run(.3);
  const { aAt, aGlass } = reticle.mesh.geometry.attributes;
  const anchor = shape => aAt.getY(drawn(reticle, shape)[0].i);
  assert.equal(anchor(4), 45);
  assert.equal(anchor(2), 45);
  const facets = drawn(reticle, 0).filter(p => aGlass.getZ(p.i) === 2);
  assert.ok(facets.length && facets.every(p => Math.abs(aAt.getY(p.i) - 45) < 10));
  state.player.aimLead = { targetId: 7, valid: true, dx: 1, dz: -2, aimY: 0 };
  reticle.noteDamage({ attackerId: 1, targetId: 7, applied: 5 });
  run(STEP);
  const diamond = drawn(reticle, 2)[0];
  assert.deepEqual([diamond.x, anchor(2), diamond.z], [41, 0, -22]);
  assert.equal(aGlass.getW(diamond.i), 1, 'a vertical lead alone clears the hull');
  assert.equal(anchor(3), 0);
  height = -30;
  state.player.aimLead.aimY = -65;
  run(STEP);
  assert.equal(anchor(4), -30);
  assert.equal(anchor(2), -65);
  assert.equal(anchor(3), -65);
  state.player.aimLead.targetId = 8;
  run(STEP);
  assert.equal(anchor(2), -30, 'a different target cannot lend its intercept');
  assert.equal(anchor(3), -30);
  assert.ok(Math.abs(centre(reticle).nx - .6) < 1e-6 && Math.abs(centre(reticle).ny - .25) < 1e-6);
  reticle.dispose();
});

test('the pilot sight draws its twelve corners at the hull height without moving the mouse', () => {
  const { reticle, state, run, move, lock } = liveLock(10, 'hostile', { pos: { x: 0, y: 35, z: 0 } });
  state.camera = { viewMix: 1 };
  move(650, 200); lock(); run(.3);
  const { aAt } = reticle.mesh.geometry.attributes;
  const corners = drawn(reticle, 0);
  assert.equal(corners.length, 12);
  assert.ok(corners.every(p => aAt.getY(p.i) === 35));
  assert.ok(Math.abs(centre(reticle).nx - .3) < 1e-6 && centre(reticle).ny === .5);
  reticle.dispose();
});

test('the drawn circle hugs the pick: two radii on a ship, 1.6 on a cargo pod, inside 6 to 80', () => {
  for (const [radius, kind, size] of [
    [12, 'hostile', 24], [10, 'object', 16],
    [2, 'hostile', 6], [2, 'object', 6],
    [60, 'hostile', 80], [60, 'object', 80],
  ]) {
    const { reticle, run, lock } = liveLock(radius, kind);
    lock(); run(0.3);
    const what = `${kind} of radius ${radius}`;
    const { radius: got, visible } = reticle.mark.inspect();
    assert.ok(visible, what);
    assert.equal(reticle.mark.inspect().klass, kind === 'hostile' ? SIGIL_CLASS.HOSTILE : SIGIL_CLASS.CARGO, what);
    assert.ok(Math.abs(got - size) < 1e-9, `${what}: drawn ${got}, wanted ${size}`);
    reticle.dispose();
  }
});

test('the leash stops against the drawn mark, ship and cargo alike', () => {
  for (const [radius, kind] of [[12, 'hostile'], [10, 'object']]) {
    const { reticle, state, run, move, lock } = liveLock(radius, kind);
    move(800, 400); run(0.05); // the mouse sits 60 WU to the side of the body
    lock(); run(0.5);
    state.render.pointerLeash = { x: 5000, y: 0, max: 170 };
    run(1.5);
    const cap = reticle.mark.inspect().radius * POINTER_LEASH.leanMaxRadii;
    assert.ok(Math.abs(reticle._debug.core.x - cap) < 1e-6,
      `${kind}: leans ${reticle._debug.core.x}, the mark allows ${cap}`);
    reticle.dispose();
  }
});

test('the hail mark on a ship that answers stands clear of its hull', () => {
  const { reticle, run, lock } = liveLock(12, 'object', {
    type: 'ship', team: 2, data: { trafficRole: 'hauler', ai: { passive: true } },
  });
  lock(); run(0.3);
  assert.equal(reticle.mark.inspect().hailGlyph, true, 'the channel answers and the mark is lit');
  const { aGlass, aAt } = reticle.mesh.geometry.attributes;
  const ink = drawn(reticle, 0).filter((p) => aGlass.getZ(p.i) === 1 && Math.abs(aAt.getZ(p.i)) > 12);
  assert.ok(ink.length >= 11, 'the point and both arcs are off the hull and over everything');
  reticle.dispose();
});

test('a same-team pilot is blue without claiming a hail channel, a tagged crate stays grey', () => {
  for (const [type, klass] of [['ship', SIGIL_CLASS.FRIENDLY], ['payload', SIGIL_CLASS.CARGO]]) {
    const { reticle, run, lock, state } = liveLock(9, 'object', { type, team: 0 });
    state.player.pos = { x: 100, z: 0 };
    lock(); run(0.3);
    const mark = reticle.mark.inspect();
    assert.equal(mark.klass, klass);
    assert.equal(mark.hailGlyph, false);
    assert.equal(mark.rope, 'lit', 'a colour change never costs the real Rope prompt');
    reticle.dispose();
  }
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
    assert.ok(Math.abs(centre(reticle).nx - (x / 500 - 1)) < 1e-6, `pointer on the mouse, frame ${i}`);
    assert.equal(d.glyph.on, !!sub);
    if (!sub) return;
    assert.ok(d.glyph.x === sub.x + 6 && d.glyph.z === sub.z - 4, `glyph on the live aim, frame ${i}`);
    assert.equal(reticle.mark.inspect().x, sub.x, 'one mark, on the live body');
  };
  let i = 0;
  while (i < 5) frame(i++, null);
  lock(body); while (i < 9) frame(i++, body);
  lock(other); while (i < 22) frame(i++, other); // switched while they were still flying
  lock(null); while (i < 30) frame(i++, null);
  reticle.dispose();
});

test('nothing travels across frames the player did not see', () => {
  flight = true;
  const { reticle, state, move, run, lock } = rig();
  move(200, 400); run(0.1);
  lock(hostile(7, 40, 0)); run(2 * STEP);
  assert.ok(reticle.mark.inspect().landed < 1, 'the grains are in flight');
  flight = false; run(STEP);               // the menu opens on the way
  assert.equal(state.render.worldPointerLive, false, 'the platform cursor is back for the menu');
  assert.equal(drawn(reticle, 1).length, 0);
  move(900, 700);
  flight = true; run(STEP);
  assert.equal(reticle.mark.inspect().landed, 1, 'the same lock does not replay');
  flight = false; lock(hostile(8, -40, 10)); lock(null); run(STEP);
  lock(hostile(8, -40, 10)); flight = true; run(STEP);
  assert.equal(reticle._debug.mode, 'locked', 'a lock first seen on return is simply there');
  assert.equal(reticle.mark.inspect().landed, 1);
  reticle.dispose();
});

test('telekinesis aims with the mouse, so the gun glyph leaves', () => {
  flight = true;
  const { reticle, state, move, run, lock } = rig();
  move(700, 400); run(0.05);
  lock(hostile()); run(0.3);
  state.player.telekinesis = { phase: 'aim' };
  run(STEP);
  assert.equal(reticle._debug.glyph.on, false);
  assert.ok(centre(reticle), 'the pointer is what aims');
  assert.ok(reticle.mark.inspect().visible, 'the selection is still marked');
  state.player.telekinesis.phase = 'idle';
  run(0.2);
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
  const cap = reticle.mark.inspect().radius * POINTER_LEASH.leanMaxRadii;
  assert.ok(reticle._debug.core.x <= cap + 1e-6, 'the lean is clamped to the sigil');
  const { glyph } = reticle._debug;
  assert.ok(reticle.swarm.count(POINTER_ROLE.STRAND) > 0, 'the stretched strand is drawn');
  assert.ok(glyph.x === 0 && glyph.z === 0, 'the glyph stays where the guns aim');
  reticle.dispose();
});

test('a dropped lock gives the pointer back the same frame while its grains fly home', () => {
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
  assert.ok(Math.abs(d.core.x - 80) < 1e-4, 'on the pointer at once, whatever the lean was');
  assert.equal(reticle.mark.inspect().visible, false, 'nothing claims to be marked');
  assert.equal(drawn(reticle, 2).length, 0, 'no glyph left behind');
  const { aGlass } = reticle.mesh.geometry.attributes;
  const away = () => drawn(reticle, 0).filter((p) => aGlass.getZ(p.i) !== 0).length;
  assert.ok(away() > 40, 'they are on their way back');
  run(0.6);
  assert.equal(away(), 0, 'and home');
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

test('the leash scales with the short side and leaves room for a correction on small views', () => {
  assert.equal(leashBreakPx(1920, 1080), 1080 * POINTER_LEASH.breakShortSideFrac);
  assert.equal(leashBreakPx(800, 500), POINTER_LEASH.breakPx);
  assert.ok(leashBreakPx(800, 500) > 60 && leashBreakPx(800, 500) < 100);
});

test('one buffer, filled in place: a frame uploads only what it draws', () => {
  flight = true;
  const { reticle, move, run, lock } = rig();
  move(800, 400); run(0.05);
  lock(hostile());
  run(0.5);
  const { geometry } = reticle.mesh, before = geometry.attributes.aAt.data, array = before.array;
  run(0.2);
  assert.equal(geometry.attributes.aAt.data, before);
  assert.equal(before.array, array);
  assert.equal(before.updateRanges[0].count, geometry.instanceCount * before.stride);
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
      const m = reticle.mark.inspect();
      assert.ok(m.visible, `circle visible (${type}, pointer ${pointer})`);
      assert.ok(Math.abs(m.x - 55) < 1e-6 && Math.abs(m.z + 35) < 1e-6, 'at the body');
      assert.equal(reticle.mark.inspect().klass, klass);
      state.player.targetId = null;
      for (let i = 0; i < 60; i++) reticle.update(state, localize, { wallDt: STEP, wallT: (50 + i) * STEP });
      assert.ok(!reticle.mark.inspect().visible, 'gone when the lock drops');
      reticle.dispose();
    }
  }
});

test('the ring follows the mouse in the second run of a sitting, when a new worker brings a new pointer record', async () => {
  const { liveFlightPointer } = await import('../src/render/vfx/updates/worldUpdates.js');
  const state = { render: { flightPointer: { x: 10, y: 20, has: true } } };
  const held = liveFlightPointer(state);
  assert.deepEqual([held.x, held.y, held.has], [10, 20, true]);
  state.render.flightPointer = { x: 700, y: 300, has: true };
  assert.deepEqual([held.x, held.y, held.has], [700, 300, true]);
  delete state.render.flightPointer;
  assert.equal(held.has, false);
});
