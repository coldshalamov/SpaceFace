// Free flight (engine/crowd-core/src/flight.rs cc_free_*, JS twin src/core/crowdCore/coreFreeFlight.js)
// against Rapier itself: one standalone Rapier world per case, a planar dynamic body set up the way
// the SG-02 owner builds one (Y translation and X/Z rotation locked, density-0 collider, additional
// mass properties, no gravity, 6 solver iterations at 60 Hz), 600 steps, bit-equal on x, z, vx, vz,
// wy and the rotation quaternion after every step. Then the wasm kernel against the JS twin.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';

import {
  createFreeTable, freeQuatFromYaw, freeYawOf, loadFreeFlightCore, FREE_NO_XF,
} from '../src/core/crowdCore/coreFreeFlight.js';

const fr = Math.fround;
const DT = 1 / 60;
const N = 6;
const H = fr(fr(DT) / N);
const STEPS = 600;

function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

let rapierReady = null;
function rapier() {
  if (!rapierReady) {
    const warn = console.warn; console.warn = () => {};
    rapierReady = RAPIER.init({}).finally(() => { console.warn = warn; });
  }
  return rapierReady;
}

/** A random case: spin/drift/damping ranges cover resting, drifting, thrown and fast-spinning bodies. */
function makeCase(r, i) {
  const kind = i % 6;
  const speed = [0, 2, 20, 120, 8, 40][kind];
  const spin = [0, 0.5, 6, 40, 0, 200][kind];
  return {
    x: (r() - 0.5) * 4000, z: (r() - 0.5) * 4000, yaw: (r() - 0.5) * 2 * Math.PI,
    vx: (r() - 0.5) * 2 * speed, vz: (r() - 0.5) * 2 * speed, wy: (r() - 0.5) * 2 * spin,
    linDamp: kind === 0 || i % 4 === 1 ? 0 : r() * 2, angDamp: i % 5 === 2 ? 0 : r() * 3,
    mass: 0.2 + r() * 80, inertiaY: 0.05 + r() * 60,
    // impulses: [tick, jx, jz, torque] from tick 1 (a fresh rapier-compat body has no mass before its
    // first step); odd cases kick yaw the SG-02 owner's way (read angvel, setAngvel(wy - t/I))
    kicks: i % 3 === 0 ? [] : Array.from({ length: 1 + (i % 4) }, () => [1 + Math.floor(r() * (STEPS - 1)), (r() - 0.5) * 200, (r() - 0.5) * 200, (r() - 0.5) * 40]),
    ownerKick: i % 2 === 1,
  };
}

function rapierRun(c) {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  world.timestep = DT;
  world.integrationParameters.numSolverIterations = N;
  world.integrationParameters.normalizedPredictionDistance = 3.5;
  world.integrationParameters.contact_natural_frequency = 240;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(c.x, 0, c.z)
    .setRotation({ x: 0, y: -Math.sin(c.yaw / 2), z: 0, w: Math.cos(c.yaw / 2) })
    .setLinvel(c.vx, 0, c.vz)
    .setAngvel({ x: 0, y: c.wy, z: 0 })
    .enabledTranslations(true, false, true)
    .enabledRotations(false, true, false)
    .setCanSleep(false)
    .setLinearDamping(c.linDamp)
    .setAngularDamping(c.angDamp)
    .setAdditionalMassProperties(c.mass, { x: 0, y: 0, z: 0 }, { x: 1, y: c.inertiaY, z: 1 }, { x: 0, y: 0, z: 0, w: 1 }));
  world.createCollider(RAPIER.ColliderDesc.ball(1).setDensity(0), body);
  const read = () => {
    const t = body.translation(), q = body.rotation(), v = body.linvel(), w = body.angvel();
    return { x: t.x, z: t.z, qy: q.y, qw: q.w, vx: v.x, vz: v.z, wy: w.y, off: t.y !== 0 || q.x !== 0 || q.z !== 0 || w.x !== 0 || w.z !== 0 || v.y !== 0 };
  };
  const tape = [read()];
  for (let s = 0; s < STEPS; s++) {
    for (const [tick, jx, jz, torque] of c.kicks) {
      if (tick !== s) continue;
      body.applyImpulse({ x: jx, y: 0, z: jz }, true);
      if (c.ownerKick) body.setAngvel({ x: 0, y: body.angvel().y - torque / c.inertiaY, z: 0 }, true);
      else body.applyTorqueImpulse({ x: 0, y: torque, z: 0 }, true);
    }
    world.step();
    tape.push(read());
  }
  world.free();
  return tape;
}

const FIELDS = ['x', 'z', 'qy', 'qw', 'vx', 'vz', 'wy'];

function flyCase(table, c, tape, label) {
  const q0 = tape[0];
  // the body as Rapier holds it at creation (f32 pose, normalised quaternion)
  const row = table.add(7, c.x, c.z, q0.qy, q0.qw, c.vx, c.vz, c.wy, c.linDamp, c.angDamp, fr(1 / fr(c.mass)), fr(1 / fr(c.inertiaY)));
  const t = table.cols;
  for (const f of FIELDS) assert.ok(Object.is(t[f][row], q0[f]), `${label} creation ${f}: ${t[f][row]} vs ${q0[f]}`);
  for (let s = 0; s < STEPS; s++) {
    for (const [tick, jx, jz, torque] of c.kicks) {
      if (tick !== s) continue;
      table.impulse(row, jx, jz);
      if (c.ownerKick) table.yawKick(row, torque, c.inertiaY);
      else table.torqueImpulse(row, torque);
    }
    table.fly(row + 1, 1, N, H, DT);
    const want = tape[s + 1];
    assert.equal(want.off, false, `${label} step ${s + 1}: Rapier left the plane`);
    for (const f of FIELDS) {
      if (!Object.is(t[f][row], want[f])) assert.fail(`${label} step ${s + 1} ${f}: core ${t[f][row]} Rapier ${want[f]}`);
    }
  }
  table.remove(row);
}

test('free flight equals Rapier bit for bit (JS twin): 600 steps per case, drift, spin, damping, impulses, owner yaw kicks', async () => {
  await rapier();
  const r = rng(20261204);
  const table = createFreeTable(4);
  for (let i = 0; i < 36; i++) {
    const c = makeCase(r, i);
    flyCase(table, c, rapierRun(c), `case ${i}`);
  }
});

test('free flight equals Rapier bit for bit (wasm kernel cc_free_fly)', async () => {
  await rapier();
  const r = rng(77);
  const table = await loadFreeFlightCore(16);
  assert.equal(table.backend, 'wasm');
  for (let i = 0; i < 24; i++) {
    const c = makeCase(r, i);
    flyCase(table, c, rapierRun(c), `wasm case ${i}`);
  }
});

test('the wasm kernel and the JS twin agree on a large batch with multi-step flights, kicks and removals', async () => {
  const r = rng(9);
  const wasm = await loadFreeFlightCore(512);
  const js = createFreeTable(512);
  const add = () => {
    const q = freeQuatFromYaw((r() - 0.5) * 7);
    const args = [Math.floor(r() * 1000), fr((r() - 0.5) * 8000), fr((r() - 0.5) * 8000), q.qy, q.qw,
      fr((r() - 0.5) * 300), fr((r() - 0.5) * 300), fr((r() - 0.5) * 80), fr(r() * 3), fr(r() * 3), fr(1 / fr(0.1 + r() * 90)), fr(1 / fr(0.05 + r() * 70))];
    assert.equal(wasm.add(...args), js.add(...args));
  };
  for (let i = 0; i < 400; i++) add();
  const mem = wasm.cols.x.buffer.byteLength;
  for (let tick = 0; tick < 300; tick++) {
    const n = js.count();
    const kick = Math.floor(r() * n), jx = (r() - 0.5) * 500, jz = (r() - 0.5) * 500, torque = (r() - 0.5) * 90;
    wasm.impulse(kick, jx, jz); js.impulse(kick, jx, jz);
    wasm.torqueImpulse(kick, torque); js.torqueImpulse(kick, torque);
    wasm.yawKick(kick, torque, 0.3 + tick); js.yawKick(kick, torque, 0.3 + tick);
    if (tick % 7 === 3 && n > 50) { const row = Math.floor(r() * n); assert.equal(wasm.remove(row), js.remove(row)); }
    if (tick % 11 === 5 && n < 510) add();
    const steps = tick % 13 === 0 ? 2 : 1;
    wasm.fly(wasm.count(), steps, N, H, DT);
    js.fly(js.count(), steps, N, H, DT);
    assert.equal(wasm.count(), js.count());
    for (const f of Object.keys(js.cols)) {
      for (let i = 0; i < js.count(); i++) {
        if (!Object.is(wasm.cols[f][i], js.cols[f][i])) assert.fail(`tick ${tick} row ${i} ${f}: wasm ${wasm.cols[f][i]} js ${js.cols[f][i]}`);
      }
    }
  }
  assert.equal(wasm.cols.x.buffer.byteLength, mem, 'linear memory grew during flight');
});

test('removal moves the last row into the hole and reports its transform slot', async () => {
  for (const table of [createFreeTable(8), await loadFreeFlightCore(8)]) {
    for (let i = 0; i < 4; i++) table.add(100 + i, i, -i, 0, 1, i, 0, 0, 0, 0, 1, 1);
    assert.equal(table.remove(1), 103, table.backend);
    assert.equal(table.cols.xf[1], 103);
    assert.equal(table.cols.x[1], 3);
    assert.equal(table.remove(2), FREE_NO_XF, table.backend); // the last row: nothing moved
    assert.equal(table.count(), 2);
    assert.deepEqual([...table.cols.xf.slice(0, 2)], [100, 103]);
    table.reset();
    assert.equal(table.count(), 0);
  }
});

test('the game yaw round-trips through the quaternion Rapier holds (desc: as given; setRotation: normalised)', async () => {
  await rapier();
  const r = rng(3);
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  for (let i = 0; i < 400; i++) {
    const yaw = (r() - 0.5) * 2 * Math.PI;
    const quat = { x: 0, y: -Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setRotation(quat));
    const raw = freeQuatFromYaw(yaw, false);
    assert.ok(Object.is(raw.qy, body.rotation().y) && Object.is(raw.qw, body.rotation().w), `desc yaw ${yaw}`);
    body.setRotation(quat, true);
    const mine = freeQuatFromYaw(yaw);
    assert.ok(Object.is(mine.qy, body.rotation().y) && Object.is(mine.qw, body.rotation().w), `setRotation yaw ${yaw}`);
    assert.ok(Math.abs(freeYawOf(mine.qy, mine.qw) - yaw) < 1e-6);
    world.removeRigidBody(body);
  }
  world.free();
});
