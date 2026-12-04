import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCrowdCore, FLAG_PIERCE, FLAG_SKIP_ROCKS } from '../src/core/crowdCore/loader.js';

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function segCircle(x0, y0, dx, dy, cx, cy, rr) {
  const fx = x0 - cx, fy = y0 - cy;
  const c = fx * fx + fy * fy - rr * rr;
  if (c <= 0) return 0;
  const a = dx * dx + dy * dy;
  if (a <= 0) return null;
  const b = fx * dx + fy * dy;
  if (b >= 0) return null;
  const disc = b * b - a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / a;
  return t <= 1 ? t : null;
}

test('crowd-core wasm hits equal a pure-JS brute force', async () => {
  const core = await loadCrowdCore({ maxShips: 64, maxRocks: 300, maxBullets: 600, originX: -1000, originY: -1000, cols: 20, rows: 20 });
  const rnd = mulberry32(99);
  const f = (lo, hi) => lo + rnd() * (hi - lo);
  for (let i = 0; i < 60; i++) core.addShip(100 + i, f(-900, 900), f(-900, 900), f(-50, 50), f(-50, 50), f(10, 30));
  for (let i = 0; i < 300; i++) core.addRock(1000 + i, f(-1100, 1100), f(-1100, 1100), f(-5, 5), f(-5, 5), f(5, 60));
  for (let i = 0; i < 500; i++) {
    const fl = i % 5 === 0 ? FLAG_PIERCE : i % 7 === 0 ? FLAG_SKIP_ROCKS : 0;
    core.spawnBullet(100 + (i % 60), f(-1000, 1000), f(-1000, 1000), f(-1500, 1500), f(-1500, 1500), f(0.5, 3), f(0.5, 3), fl);
  }
  const dt = 1 / 60;
  let total = 0;
  for (let step = 0; step < 5; step++) {
    // reference from the pre-step columns
    const S = core.ships, R = core.rocks, B = core.bullets;
    const want = [];
    for (let b = 0; b < core.high(2); b++) {
      if (!B.alive[b]) continue;
      const x0 = B.x[b], y0 = B.y[b], dx = B.vx[b] * dt, dy = B.vy[b] * dt;
      const cand = [];
      for (let fam = 0; fam < 2; fam++) {
        const T = fam === 0 ? S : R;
        if (fam === 1 && (B.flags[b] & FLAG_SKIP_ROCKS)) continue;
        for (let s = 0; s < core.high(fam); s++) {
          if (!T.alive[s]) continue;
          if (fam === 0 && T.id[s] === B.owner[b]) continue;
          const t = segCircle(x0, y0, dx, dy, T.x[s] + T.vx[s] * dt, T.y[s] + T.vy[s] * dt, T.r[s] + B.r[b]);
          if (t !== null) cand.push({ t, fam, s, id: T.id[s] });
        }
      }
      cand.sort((p, q) => p.t - q.t || p.fam - q.fam || p.s - q.s);
      const keep = (B.flags[b] & FLAG_PIERCE) ? cand : cand.slice(0, 1);
      for (const c of keep) want.push({ bid: B.id[b], fam: c.fam, tid: c.id, t: c.t, x: x0 + dx * c.t, y: y0 + dy * c.t });
    }
    const n = core.step(dt);
    assert.equal(n, want.length, `step ${step} hit count`);
    const H = core.hits;
    for (let i = 0; i < n; i++) {
      const w = want[i];
      assert.equal(H.bulletId[i], w.bid);
      assert.equal(H.family[i], w.fam);
      assert.equal(H.targetId[i], w.tid);
      assert.ok(Object.is(H.t[i], w.t) && Object.is(H.x[i], w.x) && Object.is(H.y[i], w.y), `bit-exact hit ${i}`);
    }
    total += n;
  }
  assert.ok(total > 50, `scenario too sparse: ${total}`);
});
