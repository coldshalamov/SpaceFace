// Track C1: wrapper-free batch body I/O must read and write exactly what the Rapier class
// accessors read and write, and leave stepped worlds byte-identical.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRapierCompatRuntime, rapierRawWasmExports } from '../src/core/rapierCompatRuntime.js';
import {
  BODY_ALL, BODY_ANGVEL, BODY_LINVEL, BODY_ROTATION, BODY_TRANSLATION, PLANAR_STRIDE,
  RAW_BOX_PAYLOAD_BYTE_OFFSET, bindRapierBatchIO, rapierBatchIOAvailable, rapierBatchIOFor,
  readPlanar, writePlanar, bodyTranslation, bodyRotation, bodyLinvel, bodyAngvel, querySolverPair,
  setBodyTranslation, setBodyRotation, setBodyLinvel, setBodyAngvel, applyBodyImpulse, bodyVelocityAtPoint, castProjectileBall,
} from '../src/core/rapierBodyIO.js';

const R = await loadRapierCompatRuntime();

function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A planar-ish world: dynamic hulls, a few kinematic and fixed bodies, mixed shapes.
function buildWorld(seed, count = 64) {
  const rnd = prng(seed), span = (a) => (rnd() * 2 - 1) * a;
  const world = new R.World({ x: 0, y: 0, z: 0 });
  const bodies = [];
  for (let i = 0; i < count; i++) {
    const kind = i % 11 === 0 ? 'fixed' : i % 7 === 0 ? 'kinematic' : 'dynamic';
    const desc = kind === 'fixed' ? R.RigidBodyDesc.fixed()
      : kind === 'kinematic' ? R.RigidBodyDesc.kinematicVelocityBased() : R.RigidBodyDesc.dynamic();
    const yaw = span(Math.PI);
    desc.setTranslation(span(60), span(0.5), span(60))
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
      .setLinvel(span(9), 0, span(9)).setAngvel({ x: 0, y: span(2), z: 0 });
    const body = world.createRigidBody(desc);
    const collider = i % 3 === 0 ? R.ColliderDesc.ball(0.5 + rnd() * 2)
      : i % 3 === 1 ? R.ColliderDesc.cuboid(0.5 + rnd(), 0.5, 0.5 + rnd())
      : R.ColliderDesc.capsule(0.5 + rnd(), 0.4 + rnd() * 0.5);
    world.createCollider(collider, body);
    bodies.push(body);
  }
  return { world, bodies, handles: Float64Array.from(bodies, (b) => b.handle) };
}

function classRead(bodies) {
  const out = new Float64Array(bodies.length * PLANAR_STRIDE);
  bodies.forEach((b, i) => {
    const o = i * PLANAR_STRIDE, t = b.translation(), q = b.rotation(), v = b.linvel(), w = b.angvel();
    out.set([t.x, t.y, t.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, w.x, w.y, w.z], o);
  });
  return out;
}

function sameBits(a, b, label) {
  assert.equal(a.length, b.length, `${label}: length`);
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) assert.fail(`${label}: slot ${i} differs (${a[i]} vs ${b[i]})`);
  }
}

function snapshotBytes(world) { return Buffer.from(world.takeSnapshot()); }

test('the runtime loads the vendored bundle first and exposes its raw wasm exports', () => {
  const exports = rapierRawWasmExports(R);
  assert.ok(exports, 'vendored bundle must win the loader (package fallback has no raw exports)');
  assert.equal(rapierRawWasmExports(R.World), exports);
  assert.equal(R.version(), '0.19.3');
  const io = bindRapierBatchIO(exports);
  assert.ok(io);
  assert.equal(io.direct, true, 'memory layout self-check must pass on the pinned build');
});

test('raw box layout is pinned: 4-byte WasmRefCell borrow flag, then f32 payload', () => {
  const X = rapierRawWasmExports(R);
  assert.equal(RAW_BOX_PAYLOAD_BYTE_OFFSET, 4);
  const v = X.rawvector_new(1.5, -2.25, 8.125) >>> 0;
  const q = X.rawrotation_new(0.25, -0.5, 0.125, 0.8) >>> 0;
  try {
    const f = new Float32Array(X.memory.buffer), u = new Uint32Array(X.memory.buffer);
    assert.equal(u[v >>> 2], 0, 'borrow flag is idle');
    assert.deepEqual(Array.from(f.subarray((v + 4) >>> 2, (v + 16) >>> 2)), [1.5, -2.25, 8.125]);
    assert.deepEqual(Array.from(f.subarray((q + 4) >>> 2, (q + 20) >>> 2)),
      [0.25, -0.5, 0.125, Math.fround(0.8)]);
  } finally {
    X.__wbg_rawvector_free(v, 0);
    X.__wbg_rawrotation_free(q, 0);
  }
});

test('readPlanar matches the class getters bit for bit, before and after stepping', () => {
  for (const seed of [1, 7, 42]) {
    const { world, bodies, handles } = buildWorld(seed);
    try {
      for (let step = 0; step < 30; step++) {
        const out = new Float64Array(bodies.length * PLANAR_STRIDE);
        readPlanar(world, handles, bodies.length, out);
        sameBits(out, classRead(bodies), `seed ${seed} step ${step}`);
        const out32 = new Float32Array(bodies.length * PLANAR_STRIDE);
        readPlanar(world, handles, bodies.length, out32);
        sameBits(Float64Array.from(out32), out, `seed ${seed} step ${step} f32 out`);
        world.step();
      }
    } finally { world.free(); }
  }
});

test('readPlanar leaves unmasked slots untouched', () => {
  const { world, bodies, handles } = buildWorld(3, 8);
  try {
    const ref = classRead(bodies);
    for (const mask of [BODY_TRANSLATION, BODY_ROTATION, BODY_LINVEL, BODY_ANGVEL, BODY_TRANSLATION | BODY_ANGVEL]) {
      const out = new Float64Array(bodies.length * PLANAR_STRIDE).fill(-777);
      readPlanar(world, handles, bodies.length, out, mask);
      for (let i = 0; i < out.length; i++) {
        const f = i % PLANAR_STRIDE;
        const bit = f < 3 ? BODY_TRANSLATION : f < 7 ? BODY_ROTATION : f < 10 ? BODY_LINVEL : BODY_ANGVEL;
        if (mask & bit) assert.ok(Object.is(out[i], ref[i]), `mask ${mask} slot ${i}`);
        else assert.equal(out[i], -777, `mask ${mask} slot ${i} must stay untouched`);
      }
    }
  } finally { world.free(); }
});

test('writePlanar through the raw exports leaves twin worlds byte-identical to class setters', () => {
  for (const seed of [5, 11, 99]) {
    const a = buildWorld(seed), b = buildWorld(seed);
    const rnd = prng(seed ^ 0x5eed), span = (s) => (rnd() * 2 - 1) * s;
    const n = a.bodies.length;
    try {
      assert.ok(snapshotBytes(a.world).equals(snapshotBytes(b.world)), 'twins start identical');
      for (let step = 0; step < 90; step++) {
        const data = new Float64Array(n * PLANAR_STRIDE);
        const masks = new Uint8Array(n), wakes = new Uint8Array(n);
        for (let i = 0; i < n; i++) {
          masks[i] = rnd() < 0.35 ? Math.floor(rnd() * 16) : 0;
          wakes[i] = rnd() < 0.8 ? 1 : 0;
          const o = i * PLANAR_STRIDE, yaw = span(Math.PI);
          // Values that are not f32-representable, so both paths must round the same way.
          data.set([span(80) + 1e-9, span(0.3), span(80) - 1e-9, 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2),
            span(12) + 1e-10, 0, span(12), 0, span(3) + 1e-11, 0], o);
        }
        // Class path, same per-body field order: translation, rotation, linvel, angvel.
        for (let i = 0; i < n; i++) {
          const m = masks[i], w = wakes[i] === 1, body = a.bodies[i], o = i * PLANAR_STRIDE;
          if (m & BODY_TRANSLATION) body.setTranslation({ x: data[o], y: data[o + 1], z: data[o + 2] }, w);
          if (m & BODY_ROTATION) body.setRotation({ x: data[o + 3], y: data[o + 4], z: data[o + 5], w: data[o + 6] }, w);
          if (m & BODY_LINVEL) body.setLinvel({ x: data[o + 7], y: data[o + 8], z: data[o + 9] }, w);
          if (m & BODY_ANGVEL) body.setAngvel({ x: data[o + 10], y: data[o + 11], z: data[o + 12] }, w);
        }
        writePlanar(b.world, b.handles, n, data, masks, wakes);
        a.world.step();
        b.world.step();
        if (step % 15 === 14) {
          assert.ok(snapshotBytes(a.world).equals(snapshotBytes(b.world)), `seed ${seed} step ${step}: snapshots diverged`);
        }
        const readB = new Float64Array(n * PLANAR_STRIDE);
        readPlanar(b.world, b.handles, n, readB);
        sameBits(readB, classRead(a.bodies), `seed ${seed} step ${step} stepped state`);
      }
    } finally { a.world.free(); b.world.free(); }
  }
});

test('uniform mask and wake arguments behave like per-body arrays', () => {
  const a = buildWorld(21, 16), b = buildWorld(21, 16), n = 16;
  try {
    const data = new Float64Array(n * PLANAR_STRIDE);
    readPlanar(a.world, a.handles, n, data);
    for (let i = 0; i < n; i++) data[i * PLANAR_STRIDE + 7] += 1.5;
    writePlanar(a.world, a.handles, n, data, BODY_LINVEL | BODY_TRANSLATION, true);
    writePlanar(b.world, b.handles, n, data, new Uint8Array(n).fill(BODY_LINVEL | BODY_TRANSLATION), new Uint8Array(n).fill(1));
    a.world.step(); b.world.step();
    assert.ok(snapshotBytes(a.world).equals(snapshotBytes(b.world)));
    // A numeric scalar wake is uniform truthiness, never mistaken for a per-body array.
    for (const b2 of b.bodies) b2.sleep();
    for (let i = 0; i < n; i++) data[i * PLANAR_STRIDE + 7] += 2;
    writePlanar(b.world, b.handles, n, data, BODY_LINVEL, 1);
    assert.ok(b.bodies.every((body) => !body.isDynamic() || !body.isSleeping()), 'wake=1 wakes every dynamic body');
  } finally { a.world.free(); b.world.free(); }
});

test('indexed writes visit only the dirty rows in submission order', () => {
  const a = buildWorld(21, 16), b = buildWorld(21, 16);
  try {
    const rows = Int32Array.of(13, 2, 7);
    const masks = Uint8Array.of(BODY_TRANSLATION, BODY_LINVEL, BODY_ROTATION | BODY_ANGVEL);
    const data = new Float64Array(a.bodies.length * PLANAR_STRIDE).fill(99);
    const velocity = { x: 4.12500007, y: 0, z: -2.5 };
    const rotation = { x: 0, y: 0.6, z: 0, w: 0.8 };
    data.set([3.5, 0, -20.75], 13 * PLANAR_STRIDE);
    data.set([velocity.x, velocity.y, velocity.z], 2 * PLANAR_STRIDE + 7);
    data.set([rotation.x, rotation.y, rotation.z, rotation.w], 7 * PLANAR_STRIDE + 3);
    data.set([0, 1.1, 0], 7 * PLANAR_STRIDE + 10);
    a.bodies[13].setTranslation({ x: 3.5, y: 0, z: -20.75 }, true);
    a.bodies[2].setLinvel(velocity, true);
    a.bodies[7].setRotation(rotation, true);
    a.bodies[7].setAngvel({ x: 0, y: 1.1, z: 0 }, true);
    writePlanar(b.world, b.handles, rows.length, data, masks, true, rows);
    assert.ok(snapshotBytes(a.world).equals(snapshotBytes(b.world)));

    const out = new Float32Array(data.length).fill(-777);
    rapierBatchIOFor(b.world).readRow(b.world, b.handles, 2, out, BODY_LINVEL);
    assert.equal(out[2 * PLANAR_STRIDE + 7], Math.fround(velocity.x));
    assert.equal(out[13 * PLANAR_STRIDE + 7], -777);
  } finally { a.world.free(); b.world.free(); }
});

test('wake flags pass through: sleeping bodies sleep and wake exactly as with class setters', () => {
  const make = () => {
    const world = new R.World({ x: 0, y: 0, z: 0 });
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic());
    world.createCollider(R.ColliderDesc.ball(1), body);
    body.sleep();
    return { world, body };
  };
  const a = make(), b = make();
  try {
    const ops = [
      [BODY_LINVEL | BODY_TRANSLATION, false, 0.25, 3],
      [BODY_LINVEL, true, 0.75, 3],
      ['sleep'],
      [BODY_TRANSLATION, false, 0.75, 4],
      [BODY_TRANSLATION, true, 0.75, 5],
      ['sleep'],
      [BODY_ANGVEL | BODY_ROTATION, true, 0.75, 5],
    ];
    let sawAsleepAfterWrite = false, sawWoken = false;
    for (const op of ops) {
      if (op[0] === 'sleep') { a.body.sleep(); b.body.sleep(); continue; }
      const [mask, wake, vel, x] = op;
      const data = new Float64Array(PLANAR_STRIDE);
      data.set([x, 0, 0, 0, 0.6, 0, 0.8, vel, 0, 0, 0, vel, 0]);
      const wasAsleep = a.body.isSleeping();
      if (mask & BODY_TRANSLATION) a.body.setTranslation({ x, y: 0, z: 0 }, wake);
      if (mask & BODY_ROTATION) a.body.setRotation({ x: 0, y: 0.6, z: 0, w: 0.8 }, wake);
      if (mask & BODY_LINVEL) a.body.setLinvel({ x: vel, y: 0, z: 0 }, wake);
      if (mask & BODY_ANGVEL) a.body.setAngvel({ x: 0, y: vel, z: 0 }, wake);
      writePlanar(b.world, [b.body.handle], 1, data, mask, wake);
      assert.equal(b.body.isSleeping(), a.body.isSleeping(), `mask ${mask} wake ${wake}`);
      if (wasAsleep && !wake && b.body.isSleeping()) sawAsleepAfterWrite = true;
      if (wasAsleep && wake && !b.body.isSleeping()) sawWoken = true;
      assert.ok(snapshotBytes(a.world).equals(snapshotBytes(b.world)));
    }
    assert.ok(sawAsleepAfterWrite, 'a wake=false write kept a sleeping body asleep');
    assert.ok(sawWoken, 'a wake=true write woke a sleeping body');
  } finally { a.world.free(); b.world.free(); }
});

test('reads stay correct across wasm memory growth and do not leak', () => {
  const X = rapierRawWasmExports(R);
  const { world, bodies, handles } = buildWorld(8, 200);
  try {
    const n = bodies.length, out = new Float64Array(n * PLANAR_STRIDE);
    readPlanar(world, handles, n, out);
    const settled = X.memory.buffer.byteLength;
    for (let k = 0; k < 1000; k++) readPlanar(world, handles, n, out); // 200k body reads, 800k boxes
    assert.equal(X.memory.buffer.byteLength, settled, 'batch reads must free every box they receive');
    sameBits(out, classRead(bodies), 'after 200k reads');

    const before = X.memory.buffer;
    const extra = [];
    while (X.memory.buffer === before) {
      const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(extra.length, 0, 0));
      world.createCollider(R.ColliderDesc.cuboid(1, 1, 1), body);
      extra.push(body);
      if (extra.length > 200000) assert.fail('memory never grew');
    }
    readPlanar(world, handles, n, out);
    sameBits(out, classRead(bodies), 'after memory growth');
    const all = bodies.concat(extra.slice(0, 50));
    const outAll = new Float64Array(all.length * PLANAR_STRIDE);
    readPlanar(world, Float64Array.from(all, (b) => b.handle), all.length, outAll);
    sameBits(outAll, classRead(all), 'new bodies after growth');
    const data = classRead(all);
    for (let i = 0; i < all.length; i++) data[i * PLANAR_STRIDE + 7] = i * 0.5;
    writePlanar(world, Float64Array.from(all, (b) => b.handle), all.length, data, BODY_LINVEL, true);
    all.forEach((b, i) => { if (b.isDynamic()) assert.equal(b.linvel().x, i * 0.5); });
  } finally { world.free(); }
});

test('batch I/O reports itself unavailable for worlds outside the vendored runtime', () => {
  class ForeignWorld {}
  assert.equal(rapierBatchIOAvailable(new ForeignWorld()), false);
  assert.equal(rapierBatchIOAvailable(null), false);
  assert.equal(bindRapierBatchIO({ memory: {} }), null);
  assert.throws(() => readPlanar(new ForeignWorld(), [], 0, new Float64Array(0)), /not from the vendored Rapier runtime/);
  const world = new R.World({ x: 0, y: 0, z: 0 });
  assert.ok(rapierBatchIOFor(world));
  world.free();
  assert.throws(() => readPlanar(world, [], 0, new Float64Array(0)), /no live rigid-body set/);
});

test('the vendored glue and separate wasm reproduce the pinned npm 0.19.3 extraction', async () => {
  const { verifyVendored, applyExportEdit, pins } = await import('../scripts/engine/build-rapier-bulk.mjs');
  assert.deepEqual(verifyVendored(), []);
  assert.throws(() => applyExportEdit('no anchor here'), /exactly once/);
  assert.throws(() => applyExportEdit(`a${pins.vendoredBundle.edit.anchor}b${pins.vendoredBundle.edit.anchor}`), /exactly once/);
});

test('single body reads and writes match the class boundary', () => {
  const a = buildWorld(7, 2), b = buildWorld(7, 2);
  try {
    rapierBatchIOFor(b.world);
    const left = a.bodies[1], right = b.bodies[1];
    const p = { x: 12.25, y: -1.5, z: 8.75 };
    const q = { x: 0, y: 0.5, z: 0, w: 0.8660254 };
    const v = { x: 4.25, y: -3.5, z: 2.75 };
    left.setTranslation(p, true); setBodyTranslation(right, p, true);
    left.setRotation(q, true); setBodyRotation(right, q, true);
    left.setLinvel(v, true); setBodyLinvel(right, v, true);
    left.setAngvel(v, true); setBodyAngvel(right, v, true);
    assert.deepEqual(bodyTranslation(right), { ...left.translation() });
    assert.deepEqual(bodyRotation(right), { ...left.rotation() });
    assert.deepEqual(bodyLinvel(right), { ...left.linvel() });
    assert.deepEqual(bodyAngvel(right), { ...left.angvel() });
    assert.deepEqual(snapshotBytes(b.world), snapshotBytes(a.world));
    const at = { x: -3.2539, y: 1.754, z: 3.552 };
    const read = {};
    for (const wake of [false, true]) {
      left.applyImpulse(v, wake); applyBodyImpulse(right, v, wake);
      left.applyImpulseAtPoint(v, at, wake); applyBodyImpulse(right, v, wake, at);
      assert.equal(bodyVelocityAtPoint(right, at, read), read);
      assert.deepEqual(read, { ...left.velocityAtPoint(at) });
      a.world.step(); b.world.step();
      assert.ok(snapshotBytes(b.world).equals(snapshotBytes(a.world)), 'impulses keep the same native state');
    }
  } finally { a.world.free(); b.world.free(); }
});

test('borrowed contact vectors match the public event and manifold without consuming them', () => {
  const world = new R.World({ x: 0, y: 0, z: 0 });
  const queue = new R.EventQueue(true);
  try {
    const io = rapierBatchIOFor(world), out = {};
    const mover = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(-1.8, 0.3, -0.4).setLinvel(7, 0, 1));
    const a = world.createCollider(R.ColliderDesc.ball(1).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS), mover);
    const b = world.createCollider(R.ColliderDesc.ball(1), world.createRigidBody(R.RigidBodyDesc.fixed()));
    world.step(queue);
    let direction, expectedDirection, expectedPoint;
    queue.drainContactForceEvents((event) => {
      direction = io.maxForceDirection(event, out);
      expectedDirection = { ...event.maxForceDirection() };
    });
    assert.equal(direction, out);
    assert.deepEqual(direction, expectedDirection);
    assert.equal(typeof io.queryPair, 'function');
    assert.equal(querySolverPair(world, a, b, out), true);
    assert.equal(querySolverPair(world, b, a), true);
    assert.equal(querySolverPair(world, a, a), false);
    world.contactPair(a, b, (manifold) => {
      if (!manifold.numSolverContacts()) return;
      expectedPoint = { ...manifold.solverContactPoint(0) };
    });
    assert.deepEqual(out, expectedPoint);
  } finally { queue.free(); world.free(); }
});

test('floor projectile casts match Rapier time and normal through misses, overlap and radius changes', () => {
  const still = { x: 0, y: 0, z: 0 }, identity = { ...still, w: 1 };
  const world = new R.World(still);
  try {
    const collider = world.createCollider(R.ColliderDesc.roundCuboid(2, 3, 4, 0.25));
    const out = {};
    for (const [x, y, z, dx, dz, radius] of [
      [-8, 0, 2, 12, 0, 0.5], [-8, 8, 2, 12, 0, 0.5], [0, 0, 0, 1, 3, 0.5],
      [-7, 1, -8, 10, 8, 2.75], [2, 0, 8, 0, -6, 0], [6, 2, 0, -4, -3, 0.5],
    ]) {
      const hit = collider.castShape(still, new R.Ball(radius), { x, y, z }, identity, { x: dx, y: 0, z: dz }, 0, 1, true);
      assert.equal(castProjectileBall(R, collider, x, y, z, dx, dz, radius, out), !!hit);
      if (hit) assert.deepEqual([out.t, out.nx, out.nz], [hit.time_of_impact, hit.normal2.x, hit.normal2.z]);
    }
    // A round between two steps does not move. It is still inside what it is crossing, so one crossing pays once:
    // a railgun round used to kick a 20 t billet on every step it spent inside, up to 409 units/s (round 11, seed 1).
    assert.equal(castProjectileBall(R, collider, 1, 0, 1, 0, 0, 0.5, out), true, 'inside');
    assert.equal(castProjectileBall(R, collider, 2.6, 0, 0, 0, 0, 0.5, out), true, 'touching the skin');
    assert.equal(castProjectileBall(R, collider, 9, 0, 0, 0, 0, 0.5, out), false, 'clear of it');
  } finally { world.free(); }
});

test('swept wake predicate agrees with full Rapier casts on a hit, a miss and a short sweep', () => {
  const world = new R.World({ x: 0, y: 0, z: 0 });
  try {
    const io = rapierBatchIOFor(world);
    const a = world.createCollider(R.ColliderDesc.ball(1), world.createRigidBody(R.RigidBodyDesc.dynamic()));
    const b = world.createCollider(R.ColliderDesc.cuboid(1, 1, 1), world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(5, 0, 0)));
    const still = { x: 0, y: 0, z: 0 };
    for (const [x, y, z, hit] of [[6, 0, 0, true], [6, -6, 2, false], [1, 0, 0, false]]) {
      const delta = { x, y, z };
      assert.equal(!!a.castCollider(delta, b, still, 0, 1, false), hit);
      assert.equal(io.sweepHits(a, delta, b, still), hit);
    }
  } finally { world.free(); }
});

test('fracture probe keeps exact native separation with one reusable shape', () => {
  const { world, bodies } = buildWorld(7, 12);
  const io = rapierBatchIOFor(world), probe = io.ballProbe(world, 1.75);
  const shape = new R.Ball(1.75), rotation = { x: 0, y: 0, z: 0, w: 1 };
  try {
    for (const body of bodies) {
      const c = body.collider(0);
      const pos = io.translationInto(world, body.handle, {});
      assert.deepEqual(pos, { ...body.translation() });
      for (const offset of [0, 1.75, 2.5, 8]) {
        const at = { ...pos, x: pos.x + offset };
        assert.equal(probe.touches(c, at), c.contactShape(shape, at, rotation, 0)?.distance <= 0);
      }
    }
  } finally { probe.free(); world.free(); }
});
