// bt_line, through the door the game uses, against the segment test packFront did in JavaScript until it did.
import test from 'node:test';
import assert from 'node:assert/strict';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';
import { createLightTable } from '../../src/core/battle/lightTable.js';
import { createPackFront } from '../../src/core/battle/packFront.js';
import { rng } from './sim.mjs';
import * as L from '../../src/core/battle/battleLayout.js';

await preloadBattleCore();
const table = createLightTable({ kinds: { rows: [] } });
const { world } = table;
const bolt = { type: 'projectile' };
const pack = createPackFront({ table: () => table, credited: () => true, getEntity: () => bolt,
  spawn: () => false, queued: () => 0 });

/** The old rule, in f64: first contact 0..1 of a circle moving from -> to, over every enemy and mine row. */
function old(from, to, radius) {
  const dx = to.x - from.x, dz = to.z - from.z, len2 = dx * dx + dz * dz, hits = [];
  let grazing = false;
  for (let i = 0; i < world.h[L.H_BHIGH]; i++) {
    const c = world.mark.CLASS[i];
    if ((c !== L.ENEMY && c !== L.MINE) || table.dead(i)) continue;
    const rx = from.x - table.x(i), rz = from.z - table.z(i), reach = radius + world.body.RAD[i];
    const near = len2 > 0 ? Math.max(0, Math.min(1, -(rx * dx + rz * dz) / len2)) : 0;
    if (Math.abs(Math.hypot(rx + dx * near, rz + dz * near) - reach) < 0.02
      || Math.abs(Math.hypot(rx, rz) - reach) < 0.02 || Math.abs(Math.hypot(rx + dx, rz + dz) - reach) < 0.02) grazing = true;
    const cc = rx * rx + rz * rz - reach * reach;
    let at = 0;
    if (cc > 0) {
      const b = rx * dx + rz * dz, disc = b * b - len2 * cc;
      if (len2 <= 0 || b >= 0 || disc < 0) continue;
      at = (-b - Math.sqrt(disc)) / len2;
      if (at > 1) continue;
    }
    hits.push({ i, t: at });
  }
  return { grazing, hits: hits.sort((a, b) => a.t - b.t || a.i - b.i) };
}

const OX = 50000, OZ = -20000;
function room() {
  table.reset(1);
  table.follow(OX, OZ);
  world.f[L.F_GX] = world.f[L.F_GZ] = -L.CELL * world.caps.cols / 2;
}
function put(x, z, cls = L.ENEMY, radius = 8) {
  const i = table.spawn(1, cls, OX + x, OZ + z);
  world.body.RAD[i] = radius;
  world.body.HULL[i] = world.body.HULLMAX[i] = 100;
  return i;
}

test('20,000 lines: the same bodies, in the same order, at the same time', () => {
  const R = rng(91);
  let lines = 0, grazing = 0, hits = 0, inside = 0;
  for (let scene = 0; scene < 50; scene++) {
    room();
    const slots = [];
    for (let n = 0; n < 420; n++) {
      const cls = [L.ENEMY, L.ENEMY, L.ENEMY, L.MINE, L.PIECE, L.ROCK, L.PICKUP][(R() * 7) | 0];
      const stacked = n < 20; // same place: the lower slot first
      slots.push(put(stacked ? 40 : R() * 1400 - 700, stacked ? -60 : R() * 1400 - 700, cls, 3 + R() * 20));
    }
    world.call.grid();
    for (let k = 0; k < 40; k++) {
      const s = slots[(R() * slots.length) | 0];
      if (k % 2) world.mark.FLAGS[s] |= L.FLAG_DEAD; else table.hold(s);
    }
    for (let q = 0; q < 400; q++) {
      const i = slots[(R() * slots.length) | 0];
      let from = { x: OX + R() * 1600 - 800, z: OZ + R() * 1600 - 800 };
      if (q % 8 === 0) from = { x: table.x(i) + R() * 4 - 2, z: table.z(i) + R() * 4 - 2 };
      const a = R() * 6.283, len = q % 8 === 1 ? 0 : q % 2 ? R() * 40 : R() * 900;
      const to = { x: from.x + Math.cos(a) * len, z: from.z + Math.sin(a) * len }, radius = q % 3 ? R() * 12 : 0;
      const want = old(from, to, radius);
      lines++;
      if (want.grazing) { grazing++; continue; }
      const n = table.line(from.x, from.z, to.x, to.z, radius);
      const at = `scene ${scene} line ${q}`;
      assert.equal(n, Math.min(want.hits.length, L.LINE_MAX), at);
      for (let h = 0; h < n; h++) {
        assert.ok(Math.abs(world.times[h] - want.hits[h].t) < 1e-3, `${at} time ${world.times[h]} ${want.hits[h].t}`);
        // Two contacts closer in time than f32 can tell apart may swap.
        if (world.found[h] !== want.hits[h].i) {
          assert.ok(want.hits.some((w) => w.i === world.found[h] && Math.abs(w.t - want.hits[h].t) < 1e-5), `${at} order`);
        }
      }
      hits += n;
      if (want.hits[0]?.t === 0) inside++;
    }
  }
  assert.ok(grazing < lines * 0.01, `${grazing} grazing lines left out of ${lines}`);
  assert.ok(hits > 5000 && inside > 1000, `thin test: ${hits} hits, ${inside} starting inside`);
  console.log({ lines, grazing, hits, inside });
});

test('past LINE_MAX the nearest are kept', () => {
  room();
  const slots = Array.from({ length: 300 }, (_, n) => put(1400 - n * 4, 0, L.ENEMY, 1));
  world.call.grid();
  assert.equal(table.line(OX, OZ, OX + 1500, OZ, 0), L.LINE_MAX);
  assert.deepEqual([...world.found.subarray(0, L.LINE_MAX)], slots.slice().reverse().slice(0, L.LINE_MAX));
});

/** The present pack.line loop, copied as the reference: bt_line finds, JavaScript hits the prefix. */
function lineRef(table, { from, to, radius = 0, damage, cause = 'direct', maxTargets = 4 }, credited) {
  const causeOf = (c) => c === 'explosive' ? L.C_BLAST : c === 'collision' ? L.C_CRASH
    : c === 'fire' ? L.C_FIRE : c === 'tether' ? L.C_ROPE : L.C_SHOT;
  let hits = 0, killed = 0;
  if (damage > 0) {
    const n = table.line(from.x, from.z, to.x, to.z, radius);
    if (n) {
      const slots = table.world.found.subarray(0, n).slice(0, maxTargets);
      for (const i of slots) {
        table.hit(i, damage, causeOf(cause), credited);
        hits++;
        if (table.dead(i)) killed++;
      }
    }
  }
  return { hits, killed };
}

test('cuts and bolts: nearest first, four a cut, never one body twice for a bolt', () => {
  room();
  const slots = Array.from({ length: 6 }, (_, n) => put(100 + n * 30, 0));
  world.call.grid();
  const from = { x: OX, z: OZ }, to = { x: OX + 400, z: OZ };
  assert.equal(pack.targetOnLine({ from, to }).id, `light:${slots[0]}:${world.mark.GEN[slots[0]]}`);
  assert.deepEqual(pack.line({ from, to, damage: 10, ownerId: 1 }), { hits: 4, killed: 0 });
  assert.deepEqual(slots.map((i) => world.body.HULL[i]), [90, 90, 90, 90, 100, 100]);
  const seen = [];
  for (let hit; (hit = pack.sweep({ from, to, projectile: bolt }));) {
    assert.ok(Math.abs(hit.x - (OX + 92 + slots.indexOf(hit.slot) * 30)) < 0.01);
    assert.equal(pack.commit(hit, { projectileId: 1, ownerId: 1, damage: 1 }).ok, true);
    seen.push(hit.slot);
  }
  assert.deepEqual(seen, slots);
});

test('a beam hits its ordered prefix in one Blood call', () => {
  room();
  const slots = Array.from({ length: 16 }, (_, n) => put(80 + n * 20, 0));
  world.call.grid();
  const from = { x: OX, z: OZ }, to = { x: OX + 460, z: OZ };
  const saved = world.call, calls = [];
  world.call = Object.fromEntries(Object.entries(saved).map(([name, fn]) =>
    [name, (...args) => { calls.push(name); return fn(...args); }]));
  const door = createPackFront({ table: () => table, credited: () => true });
  try {
    assert.deepEqual(door.line({ from, to, damage: 1, maxTargets: 3 }), { hits: 3, killed: 0 });
    assert.deepEqual(calls, ['linehit']);
  } finally { world.call = saved; }
  assert.deepEqual(slots.map((i) => world.body.HULL[i]),
    [...slots.slice(0, 3).map(() => 99), ...slots.slice(3).map(() => 100)]);
  // The look-only door still answers, in reverse order, after the cut.
  assert.equal(door.targetOnLine({ from: to, to: from }).id,
    `light:${slots.at(-1)}:${world.mark.GEN[slots.at(-1)]}`);
});

test('lines match the copied pack.line loop bit for bit', () => {
  const views = [world.h, world.u, world.b, world.e, world.f, world.g];
  const snap = () => views.map((v) => v.slice());
  const restore = (s) => views.forEach((v, i) => v.set(s[i]));
  const bytes = () => views.map((v) => Buffer.from(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)));
  let credited = true;
  const door = createPackFront({ table: () => table, credited: () => credited });
  const picks = (R, xs) => xs[(R() * xs.length) | 0];
  let pairs = 0;
  for (let seed = 1; seed <= 40; seed++) {
    room();
    const R = rng(7000 + seed);
    for (let n = 0; n < 300; n++) {
      const i = put(R() * 1600 - 800, R() * 1600 - 800,
        picks(R, [L.ENEMY, L.ENEMY, L.ENEMY, L.MINE, L.PIECE]), 2 + R() * 18);
      world.body.HULL[i] = world.body.HULLMAX[i] = 5 + R() * 200;
      if (R() < 0.15) world.body.SHIELD[i] = R() * 30;
      if (R() < 0.05) world.mark.FLAGS[i] |= L.FLAG_SHIELDED;
      if (R() < 0.05) world.mark.WARD[i] |= 1 << L.C_SHOT;
      if (R() < 0.03) world.body.SWELL[i] = 1;
    }
    world.call.grid();
    const before = snap();
    for (let round = 0; round < 5; round++) {
      const a = R() * 6.283, len = R() * 1200;
      const req = {
        from: { x: OX + R() * 1600 - 800, z: OZ + R() * 1600 - 800 },
        radius: picks(R, [0, 3, 12]),
        damage: picks(R, [0, 5, 50, 1000]),
        cause: picks(R, ['direct', 'collision', 'fire', 'explosive']),
        maxTargets: picks(R, [0, 1, 4, 16, 256, 300, Infinity]),
        ownerId: 1,
      };
      req.to = { x: req.from.x + Math.cos(a) * len, z: req.from.z + Math.sin(a) * len };
      credited = R() < 0.8;
      const at = `seed ${seed} round ${round}`;
      restore(before);
      const ref = lineRef(table, req, credited);
      const refBytes = bytes();
      restore(before);
      const got = door.line(req);
      const gotBytes = bytes();
      pairs++;
      assert.deepEqual(got, ref, `${at} result`);
      for (const [i, key] of ['header', 'marks', 'bodies', 'events', 'floats', 'grid'].entries()) {
        assert.ok(gotBytes[i].equals(refBytes[i]), `${at} ${key} bytes differ`);
      }
    }
  }
  assert.equal(pairs, 200);
});
