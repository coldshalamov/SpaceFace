import test from 'node:test';
import assert from 'node:assert/strict';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';
import { createLightTable } from '../../src/core/battle/lightTable.js';
import { createPackFront, LIGHT_BLAST, slowOf } from '../../src/core/battle/packFront.js';
import { burnOf } from '../../src/data/lightKinds.js';
import { bombSurfaceFalloff } from '../../src/combat/bombDynamics.js';
import { rng } from './sim.mjs';
import * as L from '../../src/core/battle/battleLayout.js';

await preloadBattleCore();
const t = createLightTable({ kinds: { rows: [] } });
const w = t.world;
const pos = { x: 50000.8125, z: -20000.5 };
function spawn(count) {
  t.reset(47);
  t.follow(pos.x, pos.z);
  w.f[L.F_GX] = w.f[L.F_GZ] = -L.CELL * w.caps.cols / 2;
  for (let j = 0; j < count; j++) {
    const x = j ? (j * 73 % 149) - 74 : 0;
    const z = j ? (j * 47 % 121) - 60 : 0;
    const i = t.spawn(1, j % 7 ? L.ENEMY : L.MINE, pos.x + x, pos.z + z, j % 17, -(j % 13));
    w.body.RAD[i] = 2 + j % 5;
    w.body.HULL[i] = w.body.HULLMAX[i] = 45;
  }
  w.call.grid();
}

// ---- The present JavaScript loop, copied as the reference (packFront strikeRows before Blood took it) ----
const causeOfRef = (cause) => cause === 'explosive' ? L.C_BLAST : cause === 'collision' ? L.C_CRASH
  : cause === 'fire' ? L.C_FIRE : cause === 'tether' ? L.C_ROPE : L.C_SHOT;
function targetableRef(table, i) {
  const c = table.world.mark.CLASS[i];
  return (c === L.ENEMY || c === L.MINE) && !table.dead(i) && table.world.mark.PHASE[i] !== L.BURIED;
}
function afflictRef(table, i, statuses) {
  for (const status of statuses) {
    const fire = burnOf({ statuses: [status] });
    if (fire.seconds > 0) table.burn(i, fire.seconds, fire.heat);
    else if (status.id === 'status_tumbling') table.tumble(i, LIGHT_BLAST.tumbleS);
    else table.mire(i, slowOf(status.id));
  }
}
function strikeRowsRef(table, { pos, radius, damage = 0, dv = 0, flingS = 0, edge = 1, cause = 'direct', dir = null,
  halfAngleDeg = 0, maxHits = Infinity, tangent = 0, statuses = null, fullRadius = 0 }, onBlastKill) {
  const blast = cause === 'explosive';
  const found = [];
  for (const i of table.disc(pos.x, pos.z, radius)) {
    if (!targetableRef(table, i)) continue;
    const dx = table.x(i) - pos.x, dz = table.z(i) - pos.z;
    const r = table.world.body.RAD[i];
    const d = Math.hypot(dx, dz);
    if (d > radius + r) continue;
    if (dir && d > r) {
      const off = Math.abs(Math.atan2(dir.x * dz - dir.z * dx, dir.x * dx + dir.z * dz));
      if (off > halfAngleDeg * Math.PI / 180 + Math.asin(Math.min(1, r / d))) continue;
    }
    found.push({ i, d, nx: d > 1e-4 ? dx / d : 0, nz: d > 1e-4 ? dz / d : 1,
      share: edge + (1 - edge) * bombSurfaceFalloff(d, r, radius) });
  }
  if (found.length > maxHits) {
    found.sort((a, b) => a.d - b.d || a.i - b.i);
    found.length = maxHits;
  }
  let killed = 0;
  for (const hit of found) {
    const push = dv * hit.share;
    if (push) {
      const norm = Math.hypot(1, tangent);
      const x = (hit.nx - hit.nz * tangent) / norm, z = (hit.nz + hit.nx * tangent) / norm;
      table.push(hit.i, x * push, z * push, blast ? Math.max(flingS, LIGHT_BLAST.flingS) : flingS, true);
      if (blast) table.tumble(hit.i, LIGHT_BLAST.tumbleS);
    }
    if (statuses) afflictRef(table, hit.i, statuses);
    if (damage > 0) {
      const share = fullRadius > 0 && radius > fullRadius ? Math.min(1, hit.share * radius / (radius - fullRadius)) : hit.share;
      table.hit(hit.i, damage * share, causeOfRef(cause), true);
      if (table.dead(hit.i)) { killed++; if (blast) onBlastKill(hit.i, table.world.mark.GEN[hit.i], { x: pos.x, z: pos.z }); }
    }
  }
  return { hits: found.length, killed };
}

const views = [w.h, w.u, w.b, w.e, w.f, w.g];
const snapViews = () => views.map((v) => v.slice());
const restoreViews = (s) => views.forEach((v, i) => v.set(s[i]));
const viewBytes = () => views.map((v) => Buffer.from(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)));

/** A seeded crowd of 500 on the spawn() table, jittered and flagged so every refusal and filter has work. */
function crowd(seed) {
  spawn(500);
  const R = rng(seed);
  w.k[1 * L.K_W + L.K_BURNS] = 1; // the test kinds carry no row: let fire be able to land where it may
  for (let i = 0; i < 500; i++) {
    w.body.X[i] += R() * 8 - 4;
    w.body.Z[i] += R() * 8 - 4;
    w.body.RAD[i] = 1 + R() * 9;
    w.body.HULL[i] = w.body.HULLMAX[i] = 5 + R() * 115;
    w.body.SHIELD[i] = R() < 0.15 ? R() * 20 : 0;
    w.body.COLD[i] = R() < 0.1 ? 1 : 0;
    w.body.BURN[i] = R() < 0.3 ? R() * 3 : 0;
    w.body.HEAT[i] = R() < 0.3 ? R() * 10 : 0;
    w.body.MIRE[i] = R() < 0.3 ? R() * 0.5 : 0;
    w.body.TUMBLE[i] = R() < 0.3 ? R() : 0;
    w.body.SPIN[i] = R() * 4 - 2;
    w.body.VX[i] = R() * 20 - 10;
    w.body.VZ[i] = R() * 20 - 10;
    w.body.CREDIT[i] = R() < 0.3 ? R() * 3 : 0;
    w.body.SWELL[i] = R() < 0.03 ? 1 : 0;
    if (R() < 0.05) w.mark.FLAGS[i] |= L.FLAG_SHIELDED;
    if (R() < 0.03) w.mark.FLAGS[i] |= L.FLAG_DEAD;
    if (R() < 0.03) w.mark.PHASE[i] = L.BURIED;
    if (R() < 0.05) w.mark.WARD[i] |= 1 << L.C_FIRE;
    if (R() < 0.05) w.mark.WARD[i] |= 1 << L.C_BLAST;
    if (R() < 0.05) w.mark.CLASS[i] = [L.PIECE, L.ROCK, L.PICKUP, L.HELD][(R() * 4) | 0];
  }
  w.call.grid();
}

/** Smallest |off - (half + asin(r/d))| over cone candidates; the seeds keep it clear of the edge. */
function coneMargin(req) {
  let m = Infinity;
  const half = req.halfAngleDeg * Math.PI / 180;
  for (const i of t.disc(req.pos.x, req.pos.z, req.radius)) {
    if (!targetableRef(t, i)) continue;
    const dx = t.x(i) - req.pos.x, dz = t.z(i) - req.pos.z, r = w.body.RAD[i], d = Math.hypot(dx, dz);
    if (d > req.radius + r || d <= r) continue;
    const off = Math.abs(Math.atan2(req.dir.x * dz - req.dir.z * dx, req.dir.x * dx + req.dir.z * dz));
    m = Math.min(m, Math.abs(off - (half + Math.asin(Math.min(1, r / d)))));
  }
  return m;
}

const FIRE_A = { id: 'status_burning' };
const FIRE_B = { id: 'status_burning', durationTicks: 300, stacks: 2 };
const FIRE_C = { id: 'status_burning', durationTicks: 60, stacks: 1 };
const TUMBLE_S = { id: 'status_tumbling' };
const GOO = { id: 'status_goo' };
const CRYO = { id: 'status_cryo_lock' };
const UNKNOWN = { id: 'status_nope' };
const STATUS_POOL = [null, [], [FIRE_A], [FIRE_B, FIRE_A], [TUMBLE_S], [GOO], [CRYO], [GOO, CRYO],
  [FIRE_A, TUMBLE_S, GOO], [UNKNOWN], [FIRE_C, FIRE_B, CRYO, TUMBLE_S], [GOO, GOO]];

test('500-body pulls and blasts each cross into Blood once', () => {
  spawn(500);
  const pack = createPackFront({ table: () => t, credited: () => true });
  const saved = w.call, calls = [];
  w.call = Object.fromEntries(Object.entries(saved).map(([name, fn]) =>
    [name, (...args) => { calls.push(name); return fn(...args); }]));
  try {
    assert.deepEqual(pack.strike({ pos, radius: 120, dv: -6, edge: 0 }), { hits: 500, killed: 0 });
    assert.deepEqual(pack.blast({ pos, radius: 120, damage: 300, dv: 10 }), { hits: 500, killed: 500 });
    assert.equal(calls.length, 2);
    assert.deepEqual(calls, ['strike', 'strike']);
  } finally { w.call = saved; }
});

test('a card burst gives the rim a minimum hit without buffing the middle or pulling in a miss', () => {
  const pack = createPackFront({ table: () => t, credited: () => true });
  const run = (minShare) => {
    spawn(4);
    const { X, Z, VX, VZ, RAD, HULL } = w.body;
    X.set([5, 55, 105, 105.125]); // near sides at zero, half, exactly the rim and a clean miss
    Z.fill(0, 0, 4);
    VX.fill(0, 0, 4);
    VZ.fill(0, 0, 4);
    RAD.fill(5, 0, 4);
    w.call.grid();
    assert.deepEqual(pack.blast({ pos, radius: 100, damage: 20, dv: 120, minShare }), { hits: 3, killed: 0 });
    return [[...VX.slice(0, 4)], [...HULL.slice(0, 4)]];
  };
  assert.deepEqual(run(0.3), [[120, 60, 36, 0], [25, 35, 39, 45]]);
  assert.deepEqual(run(), [[120, 60, 0, 0], [25, 35, 45, 45]]);
});

test('a cone and a capped status strike retain their own selection and order', () => {
  spawn(5);
  // A nearer body behind the caster, a tie in front and a farther body.
  w.body.X.set([-9, 20, 20, 41, 0]);
  w.body.Z.set([0, 1, -1, 0, -30]);
  w.call.grid();
  const pack = createPackFront({ table: () => t, credited: () => true });
  const cone = pack.strike({ pos, radius: 60, dir: { x: 1, z: 0 }, halfAngleDeg: 10, damage: 5 });
  assert.deepEqual(cone, { hits: 3, killed: 0 });
  assert.deepEqual([...w.body.HULL.slice(0, 5)], [45, 40, 40, 40, 45]);
  const capped = pack.strike({ pos, radius: 60, maxHits: 2, statuses: [{ id: 'status_tumbling' }] });
  assert.equal(capped.hits, 2);
  assert.deepEqual([...w.body.TUMBLE.slice(0, 5)].map(Boolean), [true, true, false, false, false]);
});

test('a fire cone skips its pierced life and distinguishes a fighter from a mine, Brood and ward', () => {
  spawn(6); // 0 is a mine. 1 the pierced ship, 2 a fighter, 3 Brood, 4 warded, 5 behind the source.
  const pack = createPackFront({ table: () => t, credited: id => id === 1 });
  const { body, mark, k } = w;
  body.X.set([14, 10, 30, 40, 50, -45]);
  body.Z.fill(0, 0, 6);
  mark.KIND[3] = 2;
  mark.WARD[4] = (1 << L.C_FIRE) | (1 << L.C_SHOT);
  w.call.grid();
  const saved = k.slice();
  try {
    k[L.K_W + L.K_BURNS] = k[2 * L.K_W + L.K_BURNS] = 1;
    k[2 * L.K_W + L.K_BITS] = L.B_BROOD;
    const key = i => `light:${i}:${mark.GEN[i]}`;
    const req = { pos, radius: 80, dir: { x: 1, z: 0 }, halfAngleDeg: 24, damage: 12, broodDamage: 4,
      cause: 'fire', statuses: [FIRE_C], ownerId: 1 };
    pack.strike({ ...req, excludeId: key(1) });
    assert.deepEqual([...body.HULL.slice(0, 6)], [41, 45, 33, 41, 45, 45]);
    assert.deepEqual([...body.BURN.slice(0, 6)], [0, 0, 1, 0, 0, 0]);
    const stale = `light:1:${mark.GEN[1] + 1}`;
    pack.strike({ ...req, excludeId: stale });
    assert.equal(body.HULL[1], 33, 'a stale skip cannot protect the current ship');
    for (const id of [stale, key(0), key(3), key(4)]) assert.equal(pack.lanceTarget(id, 5, 1), false);
    assert.equal(pack.lanceTarget(key(1), 5, 2), false);
    assert.equal(pack.lanceTarget(key(1), 5, 1), true);
    assert.equal(body.HULL[1], 28);
    assert.equal(body.TUMBLE[4], 0);
  } finally { k.set(saved); }
});

test('only the lethal blast owned by the pilot stamps its Bomb generation', () => {
  const kills = [];
  const pack = createPackFront({ table: () => t, credited: id => id === 1,
    blastKill: (slot, gen, source) => kills.push([slot, gen, source.daisyGen]) });
  for (const [ownerId, daisyGen, expected] of [[1, 2, 2], [99, 1, undefined], [1, undefined, undefined]]) {
    spawn(2);
    kills.length = 0;
    const blast = { pos, radius: 100, fullRadius: 100 };
    pack.blast({ ...blast, damage: 10, ownerId: 1, daisyGen: 1 });
    assert.equal(kills.length, 0);
    pack.blast({ ...blast, damage: 100, ownerId, daisyGen });
    assert.ok(kills.length > 0);
    for (const [slot, gen, planted] of kills) {
      assert.equal(w.mark.GEN[slot], gen);
      assert.equal(planted, expected, 'a nonlethal earlier Bomb must not claim the kill');
    }
  }
});

test('radial strikes match the ordered per-body path, including event bytes and nested kill queries', () => {
  spawn(500);
  w.mark.FLAGS[1] |= L.FLAG_SHIELDED;
  w.mark.FLAGS[2] |= L.FLAG_DEAD;
  w.mark.PHASE[3] = L.BURIED;
  w.mark.WARD[4] = 1 << L.C_BLAST;
  w.mark.CLASS[5] = L.PIECE;
  w.mark.CLASS[6] = L.HELD;
  w.body.SHIELD[7] = 7;
  w.body.SWELL[8] = 1;
  w.body.CREDIT[9] = 1;
  // Include the exact near-side boundary and a cell mate just outside it.
  w.body.X[10] = w.body.X[11] = 80;
  w.body.Z[10] = 0;
  w.body.Z[11] = 0.01;
  w.body.RAD[10] = w.body.RAD[11] = 4;
  w.call.grid();
  const notices = [];
  const pack = createPackFront({ table: () => t, credited: id => id === 1,
    blastKill(slot, gen, center) {
      notices.push([slot, gen, center.x, center.z]);
      if (notices.length === 1) t.disc(pos.x + 50, pos.z, 40); // spends the native answer buffer
    },
  });
  const arrays = [w.h, w.u, w.b, w.e];
  const before = arrays.map(view => view.slice());
  function run(maxHits) {
    arrays.forEach((view, i) => view.set(before[i]));
    notices.length = 0;
    const common = { pos, radius: 76, maxHits };
    const results = [
      pack.strike({ ...common, ownerId: 1, dv: -0.12, edge: 0 }),
      pack.blast({ ...common, ownerId: 99, dv: 19.125, tangent: -0.62, damage: 52, fullRadius: 17.5 }),
      pack.strike({ ...common, ownerId: 1, cause: 'collision', damage: 110, dv: -15, edge: 0.3, flingS: 2 }),
    ];
    assert.ok(results[1].killed > 1 && results[1].killed === notices.length);
    return { results, notices: notices.slice(), bytes: arrays.map(view => Buffer.from(new Uint8Array(view.buffer, view.byteOffset, view.byteLength))) };
  }
  // A limit at capacity cannot truncate or reorder even a full table, capped or not.
  const old = run(w.caps.bodies), next = run(Infinity);
  assert.deepEqual(next.results, old.results);
  assert.deepEqual(next.notices, old.notices);
  for (const [i, key] of ['header', 'marks', 'bodies', 'events'].entries()) {
    assert.ok(next.bytes[i].equals(old.bytes[i]), `${key} differ`);
  }
});

test('cone, capped and status strikes match the copied JavaScript loop bit for bit', () => {
  const kills = [];
  const pack = createPackFront({ table: () => t, credited: () => true,
    blastKill: (i, g, c) => kills.push([i, g, c.x, c.z]) });
  const picks = (R, xs) => xs[(R() * xs.length) | 0];
  function request(R, round) {
    const at = { x: pos.x + R() * 80 - 40, z: pos.z + R() * 80 - 40 };
    const radius = 20 + R() * 140;
    const base = { pos: at, radius, ownerId: 1 };
    if (round === 0) return { ...base, cause: 'explosive', edge: 0, dv: 5 + R() * 25, damage: 20 + R() * 120,
      maxHits: picks(R, [0, 1, 2, 16, 50, 500]), statuses: picks(R, STATUS_POOL),
      dir: { x: Math.cos(R() * 6.283) * (R() < 0.5 ? 3 : 1), z: 0 }, halfAngleDeg: 0 };
    if (round === 1) return { ...base, cause: picks(R, ['direct', 'fire', 'collision']), edge: R(),
      damage: R() * 80, dir: null, halfAngleDeg: 0 };
    if (round === 2) return { ...base, cause: picks(R, ['direct', 'explosive']), edge: R(), dv: 0,
      damage: 10 + R() * 100, tangent: R() * 2 - 1, flingS: R() * 2, fullRadius: R() * radius * 0.8,
      maxHits: picks(R, [1, 16, 499, 500, 4096, Infinity]), statuses: picks(R, STATUS_POOL) };
    return { ...base, cause: 'explosive', edge: picks(R, [0, 0.3, 1]), dv: R() * 40 - 20, damage: R() * 150,
      tangent: R() * 2 - 1, flingS: R() * 2, fullRadius: R() < 0.5 ? R() * radius * 0.8 : 0 };
  }
  function withCone(R, req) {
    for (let tries = 0; tries < 24; tries++) {
      const a = R() * 6.283, scale = picks(R, [1, 1, 0.1, 7]);
      const dressed = { ...req, dir: { x: Math.cos(a) * scale, z: Math.sin(a) * scale },
        halfAngleDeg: picks(R, [0, 5, 24, 45, 90, 135, 179, R() * 180]) };
      if (coneMargin(dressed) > 1e-7) return dressed;
    }
    return { ...req, dir: null, halfAngleDeg: 0 };
  }
  let pairs = 0;
  for (let seed = 1; seed <= 40; seed++) {
    crowd(1000 + seed);
    const R = rng(5000 + seed);
    for (let round = 0; round < 4; round++) {
      let req = request(R, round);
      if (round === 0 || round === 1) req = withCone(R, req);
      if (round === 1 && R() < 0.3) req = { ...req, damage: 0 };
      const at = `seed ${seed} round ${round}`;
      const before = snapViews();
      restoreViews(before);
      const refKills = [];
      const ref = strikeRowsRef(t, req, (i, g, c) => refKills.push([i, g, c.x, c.z]));
      const refBytes = viewBytes();
      restoreViews(before);
      kills.length = 0;
      const got = pack.strike(req);
      const gotBytes = viewBytes();
      pairs++;
      assert.deepEqual(got, ref, `${at} result`);
      assert.deepEqual(kills, refKills, `${at} blastKill`);
      for (const [i, key] of ['header', 'marks', 'bodies', 'events', 'floats'].entries()) {
        assert.ok(gotBytes[i].equals(refBytes[i]), `${at} ${key} bytes differ`);
      }
    }
  }
  assert.equal(pairs, 160);
});

test('a cone, capped, status strike crosses into Blood once', () => {
  spawn(50);
  const pack = createPackFront({ table: () => t, credited: () => true });
  const saved = w.call, calls = [];
  w.call = Object.fromEntries(Object.entries(saved).map(([name, fn]) =>
    [name, (...args) => { calls.push(name); return fn(...args); }]));
  try {
    pack.strike({ pos, radius: 80, dir: { x: 1, z: 0 }, halfAngleDeg: 30, damage: 5, maxHits: 7,
      statuses: [{ id: 'status_burning' }], cause: 'explosive', dv: 3 });
    assert.deepEqual(calls, ['strike']);
  } finally { w.call = saved; }
});
