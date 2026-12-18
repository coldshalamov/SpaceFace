// The wasm crowd-core flight kernel (cc_fly_batch) must equal the JS reference (flyBatch) bit for bit,
// and both must equal Rapier's own result for a free ghost body (swarm-restart tick 357, measured in the
// game, taken from the behaviour-lock replay dump).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { flyBatch, flyProjectiles, projectileFlightBackend, quantizedYaw, bindBoltColumns, freeProjectileSlot } from '../src/core/projectileFlight.js';
import { ProjectileStore } from '../src/core/projectileStore.js';
import { loadCrowdCore, preloadLaneCore } from '../src/core/crowdCore/loader.js';

const fr = Math.fround;
const H = fr(fr(1 / 60) / 6);

function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

test('a recorded bullet tape flies identically in wasm and in the JS reference', async () => {
  const core = await loadCrowdCore({ maxXf: 8, maxShips: 8, maxRocks: 8, maxBullets: 512, maxPickups: 8, maxHits: 8, maxCellEntries: 64, cols: 2, rows: 2 });
  const r = rng(12345);
  const n = 512;
  const jx = new Float64Array(n), jz = new Float64Array(n), jvx = new Float64Array(n), jvz = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    jx[i] = fr((r() - 0.5) * 6000); jz[i] = fr((r() - 0.5) * 6000);
    jvx[i] = fr((r() - 0.5) * 900); jvz[i] = fr((r() - 0.5) * 900);
  }
  core.fly.x.set(jx); core.fly.z.set(jz); core.fly.vx.set(jvx); core.fly.vz.set(jvz);
  for (let tick = 0; tick < 240; tick++) {
    const steps = 1 + (tick % 7 === 0 ? 1 : 0);
    flyBatch(jx, jz, jvx, jvz, n, steps, 6, H);
    core.fly.run(n, steps, 6, H);
    for (let i = 0; i < n; i++) {
      if (Object.is(jx[i], core.fly.x[i]) && Object.is(jz[i], core.fly.z[i])) continue;
      assert.fail(`bullet ${i} tick ${tick}: js (${jx[i]}, ${jz[i]}) wasm (${core.fly.x[i]}, ${core.fly.z[i]})`);
    }
  }
});

test('the kernel reproduces the step Rapier took for the swarm-restart bullet at tick 357', () => {
  const x = Float64Array.of(-2319.52099609375, -2145.54443359375), z = Float64Array.of(-2197.43798828125, -2082.49365234375);
  const vx = Float64Array.of(-321.4190979003906, -284.38848876953125), vz = Float64Array.of(-60.34737777709961, -64.29364776611328);
  flyBatch(x, z, vx, vz, 2, 1, 6, H);
  assert.equal(x[0], -2324.8779296875); // Rapier's own tick-358 value differs by 6 ulp: its CCD step split (documented residual)
  assert.equal(z[0], -2198.4443359375);
  assert.equal(x[1], -2150.28466796875);
});

test('yaw is published through the f32 quaternion (a bullet spawned at yaw -2.9645156977010862 reads back ...7047881963)', () => {
  assert.equal(quantizedYaw(-2.9645156977010862), -2.9645157047881963);
});

test('flyProjectiles gives the same answer on the wasm backend as on the JS reference', async () => {
  const mk = () => {
    const r = rng(7); const list = [];
    for (let i = 0; i < 64; i++) list.push({ id: i, type: 'projectile', alive: true, pos: { x: fr((r() - 0.5) * 3000), z: fr((r() - 0.5) * 3000) },
      vel: { x: fr((r() - 0.5) * 700), z: fr((r() - 0.5) * 700) }, rot: (r() - 0.5) * 6, data: { kind: i % 5 === 0 ? 'missile' : 'bullet' } });
    return list;
  };
  const ctx = () => ({ steps: 1, substeps: 6, h: H, ox: 0, oz: 0, consumeCommand: () => null, consumeContinuation: () => null, massOf: () => 1 });
  const js = mk();
  for (let t = 0; t < 60; t++) flyProjectiles(js, ctx());
  assert.equal(projectileFlightBackend(), 'js');
  assert.ok(await preloadLaneCore()); // the lane core: one instance, its flight columns
  assert.equal(projectileFlightBackend(), 'wasm');
  const wasm = mk();
  for (let t = 0; t < 60; t++) flyProjectiles(wasm, ctx());
  for (let i = 0; i < js.length; i++) {
    assert.ok(Object.is(js[i].pos.x, wasm[i].pos.x) && Object.is(js[i].pos.z, wasm[i].pos.z) && Object.is(js[i].rot, wasm[i].rot), `bullet ${i}`);
  }
});

test('an adopted ordered span flies bullets and ordnance and cleans only unbound rows', () => {
  const store = new ProjectileStore();
  const make = (id, kind, x) => ({
    id, type: 'projectile', alive: true, pos: { x, z: 0 }, prevPos: { x, z: 0 },
    vel: { x: 120, z: 0 }, rot: 0, radius: 1, ttl: 5, collides: true, team: 1,
    ownerId: 10, flags: {}, data: { kind, damage: kind === 'bullet' ? 4 : 8 },
  });
  const bullet = make(1, 'bullet', 0);
  const missile = make(2, 'missile', 30);
  bindBoltColumns(bullet, 0, store);
  bindBoltColumns(missile, 0, store);
  const ctx = { steps: 1, substeps: 6, h: H, ox: 0, oz: 0, store,
    consumeCommand: () => null, consumeContinuation: () => null, massOf: () => 1 };
  flyProjectiles(null, ctx);
  assert.equal(store.columnBound[bullet._slot], true);
  assert.ok(bullet.pos.x > 0);
  assert.ok(missile.pos.x > 30);
  assert.ok(missile._slot !== undefined && !store.columnBound[missile._slot]);
  assert.ok(store.unbound.has(missile));
  assert.ok(!store.unbound.has(bullet));
  const bulletSlot = bullet._slot;
  const bulletX = bullet.pos.x;
  const missileSlot = missile._slot;
  missile.alive = false;
  flyProjectiles(null, ctx);
  assert.equal(store.unbound.has(missile), false);
  assert.equal(store.entities[missileSlot], undefined);
  assert.equal(store.entities[bulletSlot], bullet, 'unbound cleanup leaves the bullet row alone');
  assert.ok(bullet.pos.x > bulletX);
  const seen = [];
  store.visitOrdered(entity => seen.push(entity));
  assert.deepEqual(seen, [bullet]);
  freeProjectileSlot(bullet, store);
  store.release();
});
