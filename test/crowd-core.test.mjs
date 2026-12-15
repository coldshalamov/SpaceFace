// The standalone crowd step integrates free bodies in f64. Feed identical
// segments to the production projectile sweep. Live Rapier uses f32 substeps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCrowdCore, FLAG_LIMITED, DEATH_HIT } from '../src/core/crowdCore/loader.js';
import { compilePhysicsAsset, PHYSICS_ASSETS } from '../src/core/physicsModules.js';
import { CoreTransformTable } from '../src/core/crowdCore/coreTransformTable.js';
import { TransformTable, ColumnVec3 } from '../src/core/transformTable.js';
import { physics } from '../src/core/physics.js';
import { makeEntity, Masks } from '../src/core/entity.js';
import { createBus } from '../src/core/eventBus.js';
import { projectileTravelLimit } from '../src/combat/projectileFlight.js';

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const same = Object.is; // All inputs are finite. Preserve the sign of zero.

test('Node and a cloned crowd module each instantiate fresh transform storage', async () => {
  const code = compilePhysicsAsset(PHYSICS_ASSETS.crowd);
  assert.equal(compilePhysicsAsset(PHYSICS_ASSETS.crowd), code);
  const a = await loadCrowdCore();
  const b = await loadCrowdCore({}, structuredClone(await code));
  assert.notEqual(a.memory, b.memory);
  const slot = a.xfAlloc(47);
  a.transformColumns().pos.x[slot] = 42;
  assert.equal(b.xfAlloc(47), slot);
  assert.equal(b.transformColumns().pos.x[slot], 0);
});

// maskOf() from physics.js for the types used here
const CATEGORY = { ship: Masks.SHIP, asteroid: Masks.ASTEROID, station: Masks.STATION, drone: Masks.DRONE };

function world(core, rnd, counts) {
  const f = (lo, hi) => lo + rnd() * (hi - lo);
  const state = { tick: 10, simTime: 10 / 60, world: {}, entities: new Map(), entityList: [], nextEntityId: 1 };
  const helpers = { spawnEntity(spec) {
    const e = makeEntity({ ...spec, id: state.nextEntityId++ });
    state.entities.set(e.id, e); state.entityList.push(e); return e;
  } };
  const bus = createBus();
  const payloads = [];
  bus.on('projectile:hit', (p) => payloads.push(p));
  const host = Object.create(physics);
  host.init({ state, bus, helpers });
  const X = core.transformColumns();
  const targets = [];
  const kinds = [['ship', 'ship'], ['asteroid', 'rock'], ['station', 'ship'], ['drone', 'ship']];
  for (let i = 0; i < counts.targets; i++) {
    const [type, fam] = kinds[i % 4 === 0 ? (i % 8 === 0 ? 2 : 3) : (i % 2 ? 0 : 1)];
    const radius = fam === 'rock' ? f(8, 70) : f(10, 40);
    const px = f(-1700, 1700), pz = f(-1700, 1700);
    const vx = type === 'station' ? 0 : f(-60, 60), vz = type === 'station' ? 0 : f(-60, 60);
    const e = helpers.spawnEntity({ type, radius, collides: true, pos: { x: px, y: 0, z: pz }, vel: { x: vx, y: 0, z: vz } });
    const s = core.xfAlloc(e.id);
    X.pos.x[s] = px; X.pos.z[s] = pz; X.vel.x[s] = vx; X.vel.z[s] = vz;
    const mask = e.collisionMask >>> 0;
    if (fam === 'rock') core.addRock(s, radius, CATEGORY[type], mask); else core.addShip(s, radius, CATEGORY[type], mask);
    targets.push({ e, s });
  }
  return { state, helpers, host, payloads, X, targets, f };
}

function spawnBullet(core, W, rnd) {
  const { f, X, targets, helpers } = W;
  const tgt = targets[(rnd() * targets.length) | 0];
  const inside = rnd() < 0.08;
  const px = inside ? tgt.e.pos.x + f(-1, 1) * tgt.e.radius * 0.8 : f(-1800, 1800);
  const pz = inside ? tgt.e.pos.z + f(-1, 1) * tgt.e.radius * 0.8 : f(-1800, 1800);
  const sp = rnd() < 0.03 ? 0 : f(300, 1500), ang = rnd() * Math.PI * 2;
  const vx = Math.cos(ang) * sp, vz = Math.sin(ang) * sp;
  const radius = f(0.3, 4);
  const data = { damage: 1 };
  const r = rnd();
  if (r < 0.6) {
    const off = rnd() < 0.3 ? 40 : 0; // start already past the limit -> retire without moving
    data.spawnPos = { x: px + off, z: pz };
    data.flightDistance = rnd() < 0.1 ? f(0.5, 8) : f(20, 1600);
  }
  const ttl = rnd() < 0.05 ? Infinity : f(0.2, 5);
  const ownerE = rnd() < 0.5 ? tgt.e : null;
  const e = helpers.spawnEntity({ type: 'projectile', radius, collides: true, pos: { x: px, y: 0, z: pz },
    vel: { x: vx, y: 0, z: vz }, ownerId: ownerE ? ownerE.id : 9e6, ttl, data });
  const s = core.xfAlloc(e.id);
  X.pos.x[s] = px; X.pos.z[s] = pz; X.vel.x[s] = vx; X.vel.z[s] = vz;
  const lim = projectileTravelLimit(data);
  const org = data.spawnPos;
  const limited = !!org && Number.isFinite(org.x) && Number.isFinite(org.z) && lim > 0;
  core.addBullet(s, e.ownerId, radius, ttl, limited ? FLAG_LIMITED : 0, Masks.PROJECTILE, e.collisionMask >>> 0,
    limited ? org.x : 0, limited ? org.z : 0, limited ? lim : 0);
  return { e, s };
}

test('crowd free flight matches scalar integration and the production projectile sweep', async (t) => {
  const TARGET_STEPS = Number(process.env.CROWD_BULLET_STEPS || 100000);
  const core = await loadCrowdCore({ maxXf: 2048, maxShips: 128, maxRocks: 128, maxBullets: 512, maxPickups: 8,
    maxHits: 2048, maxCellEntries: 32768, originX: -2000, originZ: -2000, cell: 100, cols: 40, rows: 40 });
  const mem0 = core.memoryBytes(), buf0 = core.memory.buffer;
  const rnd = mulberry32(20261204);
  const W = world(core, rnd, { targets: 90 });
  const { state, host, payloads, X } = W;
  const dt = 1 / 60;
  let bullets = [];
  let bulletSteps = 0, hits = 0, expired = 0, retired = 0, inside = 0, ttlDeaths = 0, step = 0;
  while (bulletSteps < TARGET_STEPS) {
    while (bullets.length < 150) bullets.push(spawnBullet(core, W, rnd));
    for (const e of state.entityList) {
      e.prevPos.copy(e.pos);
      e.pos.x += e.vel.x * dt;
      e.pos.z += e.vel.z * dt;
    }
    state.tick++;
    payloads.length = 0;
    host.sweepProjectiles(dt, state);
    for (const b of bullets) if (b.e.alive && b.e.ttl !== Infinity) { b.e.ttl -= dt; if (b.e.ttl <= 0) b.e.alive = false; }
    const nHits = core.step(dt);
    bulletSteps += bullets.length;
    step++;
    // hit lists
    assert.equal(nHits, payloads.length, `step ${step}: hit count`);
    for (let i = 0; i < nHits; i++) {
      const p = payloads[i], H = core.hits;
      assert.equal(X.entityIds[H.bulletXf[i]], p.projectileId, `step ${step} hit ${i} bullet`);
      assert.equal(X.entityIds[H.targetXf[i]], p.targetId, `step ${step} hit ${i} target`);
      assert.ok(same(H.x[i], p.pos.x) && same(H.z[i], p.pos.z), `step ${step} hit ${i} point`);
      if (H.t[i] === 0) inside++;
    }
    hits += nHits;
    // positions + liveness of every bullet, dead ones included (write-backs)
    const dead = new Map();
    for (let i = 0; i < core.count(5); i++) dead.set(core.deaths.xf[i], core.deaths.reason[i]);
    for (const b of bullets) {
      const s = b.s;
      assert.ok(same(X.pos.x[s], b.e.pos.x) && same(X.pos.z[s], b.e.pos.z),
        `step ${step} bullet ${b.e.id} pos ${X.pos.x[s]},${X.pos.z[s]} vs ${b.e.pos.x},${b.e.pos.z}`);
      assert.ok(same(X.prevPos.x[s], b.e.prevPos.x) && same(X.prevPos.z[s], b.e.prevPos.z), `step ${step} prevPos`);
      assert.equal(!dead.has(s), b.e.alive, `step ${step} bullet ${b.e.id} alive (${dead.get(s)})`);
      const reason = dead.get(s);
      if (reason === 2) ttlDeaths++; else if (reason === 3) retired++; else if (reason === 4) expired++;
    }
    for (const w of W.targets) {
      assert.ok(same(X.pos.x[w.s], w.e.pos.x) && same(X.pos.z[w.s], w.e.pos.z), `step ${step} target pos`);
    }
    // retire dead bullets exactly like the lane sweep
    const keep = [];
    for (const b of bullets) {
      if (b.e.alive) keep.push(b); else { core.xfFree(b.s); const i = state.entityList.indexOf(b.e); state.entityList.splice(i, 1); state.entities.delete(b.e.id); }
    }
    bullets = keep;
  }
  console.log(`bit-equal over ${bulletSteps} bullet steps (${step} steps): ${hits} hits (${inside} start-inside), ${ttlDeaths} ttl, ${retired} limit-retire, ${expired} limit-end; mismatches 0`);
  assert.ok(hits > 300 && inside > 50 && retired > 15 && expired > 50 && ttlDeaths > 50, 'scenario must cover every branch');
  assert.equal(core.memoryBytes(), mem0, 'linear memory grew during play');
  assert.equal(core.memory.buffer, buf0, 'memory buffer detached');
  assert.equal(buf0.byteLength, core.memory.buffer.byteLength);
});

test('segment hit normal and point match _bestProjectileTarget exactly', async () => {
  const core = await loadCrowdCore({ maxXf: 1024, maxShips: 128, maxRocks: 128, maxBullets: 8, maxPickups: 1, maxHits: 64,
    originX: -2000, originZ: -2000, cell: 100, cols: 40, rows: 40 });
  const rnd = mulberry32(5);
  const W = world(core, rnd, { targets: 40 });
  const { state, host, X } = W;
  const list = state.entityList.slice();
  let checked = 0, hitsSeen = 0;
  for (let n = 0; n < 6000; n++) {
    core.reset();
    // re-seed core with the same targets (reset empties the tables)
    const slots = list.map((e) => {
      const s = core.xfAlloc(e.id);
      X.pos.x[s] = e.pos.x; X.pos.z[s] = e.pos.z;
      const rock = e.type === 'asteroid';
      if (rock) core.addRock(s, e.radius, CATEGORY[e.type], e.collisionMask >>> 0);
      else core.addShip(s, e.radius, CATEGORY[e.type], e.collisionMask >>> 0);
      return s;
    });
    const f = W.f;
    const tg = list[(rnd() * list.length) | 0];
    const start = { x: tg.pos.x + f(-120, 120), z: tg.pos.z + f(-120, 120) };
    const end = { x: start.x + f(-40, 40), z: start.z + f(-40, 40) };
    const radius = f(0.2, 3);
    const proj = { id: -1, type: 'projectile', radius, collisionMask: Masks.SHIP | Masks.ASTEROID | Masks.STATION | Masks.DRONE, ownerId: 9e6, data: {} };
    const jsHost = { _segmentHitScratch: {}, _bestSegmentHitScratch: {} };
    const best = physics._bestProjectileTarget.call(jsHost, proj, start, end, list, null, true);
    // core: one bullet whose prev = start, pos = end, vel = 0 and no integration
    core.setIntegrate(2, 0);
    const bs = core.xfAlloc(7e6);
    X.pos.x[bs] = end.x; X.pos.z[bs] = end.z; X.prevPos.x[bs] = start.x; X.prevPos.z[bs] = start.z;
    core.addBullet(bs, 9e6, radius, 10, 0, Masks.PROJECTILE, proj.collisionMask, 0, 0, 0);
    const nh = core.step(1 / 60);
    // targets integrate with zero velocity: positions unchanged
    assert.equal(nh, best ? 1 : 0, `case ${n}`);
    if (best) {
      const sb = jsHost._bestSegmentHitScratch, H = core.hits;
      assert.equal(X.entityIds[H.targetXf[0]], best.id);
      for (const [k, v] of [['t', sb.t], ['x', sb.x], ['z', sb.z], ['nx', sb.nx], ['nz', sb.nz]]) {
        assert.ok(same(H[k][0], v), `case ${n} ${k}: ${H[k][0]} vs ${v}`);
      }
      hitsSeen++;
    }
    checked++;
    void slots; void tg;
  }
  assert.ok(hitsSeen > 400, `hits seen ${hitsSeen}`);
  console.log(`_bestProjectileTarget parity: ${checked} segments, ${hitsSeen} hits, t/x/z/nx/nz bit-equal`);
});

test('core transform table obeys TransformTable slot and order rules, ColumnVec3 views write core memory', async () => {
  const core = await loadCrowdCore({ maxXf: 256 });
  const ours = new CoreTransformTable(core);
  const ref = new TransformTable({ capacity: 256 });
  const rnd = mulberry32(3);
  const live = [];
  for (let i = 0; i < 20000; i++) {
    if (live.length < 256 && (live.length === 0 || rnd() < 0.52)) {
      const a = ours.allocSlot(i + 1), b = ref.allocSlot(i + 1);
      assert.equal(a, b); live.push(a);
    } else {
      const k = (rnd() * live.length) | 0; const s = live.splice(k, 1)[0];
      assert.equal(ours.freeSlot(s), ref.freeSlot(s));
      assert.equal(ours.freeSlot(s), ref.freeSlot(s)); // double free false in both
    }
    if (i % 97 === 0) {
      assert.deepEqual([...ours], [...ref]);
      assert.equal(ours.count, ref.count); assert.equal(ours.head, ref.head); assert.equal(ours.tail, ref.tail);
      for (const s of live) assert.equal(ours.nextOf(s), ref.nextOf(s));
    }
  }
  const s = ours.allocSlot(99);
  const pos = ours.vec('pos', s);
  assert.ok(pos instanceof ColumnVec3);
  pos.set(1.5, 2.5, 3.5);
  const X = core.transformColumns();
  assert.equal(X.pos.x[s], 1.5); assert.equal(X.pos.y[s], 2.5); assert.equal(X.pos.z[s], 3.5);
  X.vel.z[s] = 7;
  assert.equal(ours.vec('vel', s).z, 7);
  assert.equal(ours.entityIds[s], 99);
  assert.equal(ours.pos.x.buffer, core.memory.buffer);
  assert.equal(TransformTable.byteLength(256), 10 * 256 * 8);
});

test('family tables iterate in spawn order, not slot order; reset keeps views valid', async () => {
  const core = await loadCrowdCore({ maxXf: 64, maxShips: 16, maxRocks: 4, maxBullets: 4, maxPickups: 4 });
  const slots = [0, 1, 2, 3, 4].map((i) => core.xfAlloc(i + 1));
  const rows = slots.map((s) => core.addShip(s, 5, 1, 1));
  core.removeShip(rows[1]);
  const again = core.addShip(slots[1], 5, 1, 1); // takes the lowest free row (1) but spawns last
  assert.equal(again, 1);
  const order = []; for (let r = core.head(0); r >= 0; r = core.ships.next[r]) order.push(r);
  assert.deepEqual(order, [0, 2, 3, 4, 1]);
  const view = core.transformColumns().pos.x, buf = core.memory.buffer;
  core.reset();
  assert.equal(core.count(0), 0); assert.equal(core.count(6), 0);
  assert.equal(core.memory.buffer, buf); assert.equal(view.buffer, buf);
  assert.equal(core.xfAlloc(1), 0);
});

test('capacity is fixed: overflow traps, memory never grows', async () => {
  const core = await loadCrowdCore({ maxXf: 4, maxShips: 4, maxRocks: 1, maxBullets: 1, maxPickups: 1 });
  const bytes = core.memoryBytes();
  for (let i = 0; i < 4; i++) core.xfAlloc(i);
  assert.throws(() => core.xfAlloc(9), /unreachable|RuntimeError/);
  assert.equal(core.memoryBytes(), bytes);
});
