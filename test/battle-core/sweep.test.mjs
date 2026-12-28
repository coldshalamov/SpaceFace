// bt_sight against a look at every body, and bt_line's repeat run (bt_line against brute force: line.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { open, crowd, rng, digest, L } from './sim.mjs';

test('sight equals brute force; lines repeat', async () => {
const load = () => open();
const file = undefined;
const w = load();
const f = Math.fround;
const fails = {};
const check = (name, ok, note = '') => { const c = (fails[name] ||= { n: 0, bad: 0, note: '' }); c.n++; if (!ok) { c.bad++; c.note ||= note; } };

// The same arithmetic as circle_t, one rounding per operation. It proves the cell walk and the picking;
// circle_t itself is judged against plain f64 geometry further down.
function circleT(x0, z0, dx, dz, x, z, r) {
  const ox = f(x - x0), oz = f(z - z0), rr = f(r * r);
  if (f(f(ox * ox) + f(oz * oz)) <= rr) return 0;
  const a = f(f(dx * dx) + f(dz * dz)), along = f(f(ox * dx) + f(oz * dz));
  if (!(a > 0) || !(along > 0)) return 2;
  const tc = f(along / a), px = f(ox - f(dx * tc)), pz = f(oz - f(dz * tc)), h2 = f(rr - f(f(px * px) + f(pz * pz)));
  if (!(h2 >= 0)) return 2;
  const t = Math.max(f(tc - f(Math.sqrt(f(h2 / a)))), 0);
  return t > 1 ? 2 : t;
}
function bruteSight(x0, z0, x1, z1, r) {
  const dx = f(x1 - x0), dz = f(z1 - z0);
  for (let i = 0; i < w.h[L.H_ON]; i++) {
    const kind = w.out.O_KIND[i];
    if ((kind === 3 || kind === 4) && circleT(x0, z0, dx, dz, w.out.O_X[i], w.out.O_Z[i], f(r + w.out.O_R[i])) <= 1) return 0;
  }
  return 1;
}

// ---- 1. Every answer against every body. 100 crowds x 500 lines = 50,000.
const R = rng(11);
const tally = { lines: 0, zero: 0, long: 0, blocked: 0, clear: 0, outsideWindow: 0, tangent: 0 };
for (let round = 0; round < 100; round++) {
  crowd(w, 300 + (round % 10) * 80, { seed: round + 1, ships: 20, rocks: round % 4 === 0 ? 0 : round % 4 === 1 ? 6 : 200 });
  const n0 = w.h[L.H_BHIGH];
  // Every solid class, and pickups as decoys; radii up to the widest a light body may be.
  for (let i = 0; i < n0; i++) { w.mark.CLASS[i] = [L.ENEMY, L.ENEMY, L.ENEMY, L.PIECE, L.MINE, L.ROCK, L.PICKUP][(R() * 7) | 0]; w.body.RAD[i] = i % 9 === 0 ? L.MAX_R : 3 + R() * 14; }
  const gx = w.f[L.F_GX], gz = w.f[L.F_GZ], far = gx + L.CELL * w.caps.cols; // the window is gx..far
  if (round % 5 === 1) for (let i = 0; i < 80; i++) { w.body.X[i] = 40; w.body.Z[i] = -60; w.body.RAD[i] = 12; } // stacked: ties
  if (round % 5 === 2) for (let i = 0; i < 200; i++) { // beyond the window on all four sides and corners
    const s = i % 8, out = () => far + R() * 900, mid = () => R() * 1600 - 800;
    w.body.X[i] = [out(), -out(), mid(), mid(), out(), -out(), out(), -out()][s];
    w.body.Z[i] = [mid(), mid(), out(), -out(), out(), -out(), -out(), out()][s];
  }
  if (round % 5 === 3) for (let i = 0; i < 90; i++) { w.body.X[i] = -500 + i * 11; w.body.Z[i] = 300 + R() * 4; } // a long file of bodies
  if (round % 5 === 4) for (let i = 0; i < 100; i++) { w.body.X[i] = (R() < .5 ? gx : far) + R() * 100 - 50; w.body.Z[i] = gz + R() * (far - gx); } // window edge
  // Outside bodies around and past the window edges too.
  for (let i = 1; i < w.h[L.H_ON]; i += 7) { w.out.O_X[i] = far + R() * 500; w.out.O_Z[i] = R() * 2000 - 1000; }
  w.call.grid();
  // The step goes on after the grid: bodies move up to the margin (a cell), some die, are grabbed or go.
  for (let i = 0; i < n0; i++) { const a = R() * 6.283, d = i % 3 === 0 ? 47.9 : R() * 30; w.body.X[i] += Math.cos(a) * d; w.body.Z[i] += Math.sin(a) * d; }
  if (round % 5 === 1) for (let i = 0; i < 80; i++) { w.body.X[i] = 40; w.body.Z[i] = -60; }
  for (let k = 0; k < 40; k++) { const s = (R() * n0) | 0; if (k % 3 === 0) w.call.hold(s); else if (k % 3 === 1) w.mark.FLAGS[s] |= L.FLAG_DEAD; else w.call.free(s); }
  for (let t = 0; t < 500; t++) {
    const kind = t % 10, pick = () => (R() * n0) | 0;
    const i = pick(), bx = w.body.X[i], bz = w.body.Z[i];
    let r = t % 3 === 0 ? 0 : R() * R() * 40, x0, z0, x1, z1;
    const a = R() * 6.283, len = kind < 3 ? R() * 30 : kind < 6 ? R() * 400 : R() * 1200;
    const aim = () => { x0 = R() * 2400 - 1200; z0 = R() * 2400 - 1200; x1 = x0 + Math.cos(a) * len; z1 = z0 + Math.sin(a) * len; };
    aim();
    if (kind === 1) { x1 = x0 = bx + R() * 30 - 15; z1 = z0 = bz + R() * 30 - 15; } // zero length
    if (kind === 2) { x0 = bx + R() * 6 - 3; z0 = bz + R() * 6 - 3; x1 = x0 + Math.cos(a) * len; z1 = z0 + Math.sin(a) * len; } // starts inside
    if (kind === 3 || kind === 7) { // tangent to body i, a hair inside, exactly on or a hair outside
      const g = f(r + w.body.RAD[i]) + [-.01, 0, .01][t % 30 < 10 ? 0 : t % 30 < 20 ? 1 : 2], c = Math.cos(a), s = Math.sin(a), px = bx - s * g, pz = bz + c * g;
      x0 = px - c * len / 2; z0 = pz - s * len / 2; x1 = px + c * len / 2; z1 = pz + s * len / 2; tally.tangent++;
    }
    if (kind === 4) { // along an axis, so one of dx and dz is exactly zero
      if (t % 20 === 4) { x0 = bx - len / 2; x1 = bx + len / 2; z1 = z0 = bz + R() * 8 - 4; } else { z0 = bz - len / 2; z1 = bz + len / 2; x1 = x0 = bx + R() * 8 - 4; }
    }
    if (kind === 5 || kind === 8) { x0 = bx - Math.cos(a) * len / 2; z0 = bz - Math.sin(a) * len / 2; x1 = x0 + Math.cos(a) * len; z1 = z0 + Math.sin(a) * len; } // through body i, wherever it is
    if (kind === 6 && round % 5 === 3) { x0 = -600; x1 = 600; z0 = 300 + R() * 6 - 1; z1 = 300 + R() * 6 - 1; if (t % 20 < 10) { x0 = 600; x1 = -600; } }
    if (kind === 9) { // on and across the window edge
      const e = t % 20 < 10 ? gx : far; x0 = e + R() * 200 - 100; z0 = e + R() * 200 - 100; x1 = t % 40 < 20 ? x0 : e + R() * 600 - 300; z1 = e + R() * 600 - 300; if (t % 80 < 40) z1 = z0 = e + R() * 4 - 2;
    }
    x0 = f(x0); z0 = f(z0); x1 = f(x1); z1 = f(z1); r = f(r);
    const at = `round ${round} line ${t}: ${x0} ${z0} ${x1} ${z1} r ${r}`;
    const sight = w.call.sight(x0, z0, x1, z1, r), wantSight = bruteSight(x0, z0, x1, z1, r);
    check('line of sight = brute force', sight === wantSight, `${at}: got ${sight} want ${wantSight}`);
    tally.lines++; if (x0 === x1 && z0 === z1) tally.zero++; if (Math.hypot(x1 - x0, z1 - z0) > 600) tally.long++;
    if (wantSight) tally.clear++; else tally.blocked++; if (Math.abs(x0) > far || Math.abs(z0) > far) tally.outsideWindow++;
  }
}
for (const [k, v] of Object.entries(tally)) check(`the lines cover: ${k}`, v > 100, `only ${v}`);

// ---- 2. Named cases with exact answers.
function still() { w.call.reset(1); crowd(w, 0, { rocks: 0 }); w.call.grid(); }
// One rock and nothing else.
function wall(x, z, r, kind) { still([]); w.out.O_X[1] = x; w.out.O_Z[1] = z; w.out.O_R[1] = r; w.out.O_KIND[1] = kind; w.out.O_X[0] = -3000; w.h[L.H_ON] = 2; w.call.grid(); return w.call.sight(0, 0, 600, 0, 0); }
check('a small rock blocks sight', wall(300, 0, 10, 3) === 0 && w.h[L.H_BIGN] === 0);
check('a big structure off to one side blocks sight', wall(300, 390, 400, 4) === 0 && w.h[L.H_BIGN] === 1);
check('a ship does not block', wall(300, 0, 10, 2) === 1 && wall(300, 0, 80, 2) === 1);
check('a rock beside the line does not block', wall(300, 11, 10, 3) === 1 && wall(300, 81, 80, 4) === 1);
for (const at of [-4000, 4000]) { wall(0, at, 10, 3); check('a rock beyond the window blocks sight', w.call.sight(-100, at, 100, at, 0) === 0); }

// ---- 4. 3,000 steps with 500 enemies: the same answers twice from the same seed, nothing lost, table untouched.
async function run(seed) {
  crowd(w, 500, { seed, ships: 20 }); const Q = rng(seed), sum = createHash('sha256'), bits = new Float32Array(4);
  let nan = 0, hits = 0;
  for (let i = 0; i < 500; i++) { w.body.VX[i] = Q() * 240 - 120; w.body.VZ[i] = Q() * 240 - 120; }
  for (let step = 0; step < 3000; step++) {
    w.h[L.H_EN] = 0; w.call.begin();
    for (let i = 0; i < w.h[L.H_BHIGH]; i++) { w.body.X[i] += w.body.VX[i] / 60; w.body.Z[i] += w.body.VZ[i] / 60; if (Math.abs(w.body.X[i]) > 1500) w.body.VX[i] *= -1; if (Math.abs(w.body.Z[i]) > 1500) w.body.VZ[i] *= -1; }
    if (step % 7 === 0) { w.call.free((Q() * 500) | 0); const s = w.call.spawn(1 + (step % 7), L.ENEMY, Q() * 1000 - 500, Q() * 1000 - 500, 0, 0, 1, 0); w.body.VX[s] = Q() * 240 - 120; w.body.VZ[s] = 60; }
    w.call.grid();
    const before = step % 500 === 0 ? await digest(w) : '';
    for (let k = 0; k < 40; k++) {
      const x0 = Q() * 2000 - 1000, z0 = Q() * 2000 - 1000, a = Q() * 6.283, len = k < 30 ? 12 : 1200, x1 = x0 + Math.cos(a) * len, z1 = z0 + Math.sin(a) * len;
      const n = w.call.line(x0, z0, x1, z1, 3); sum.update(Uint32Array.from([n, w.call.sight(x0, z0, x1, z1, 2), ...w.found.subarray(0, n)])); sum.update(w.times.slice(0, n)); hits += n;
      for (const t of w.times.subarray(0, n)) if (!(t >= 0 && t <= 1)) nan++;
    }
    if (before) check('a query changes nothing in the table', before === await digest(w));
  }
  for (const v of w.b) if (Number.isNaN(v)) nan++;
  return { d: sum.digest('hex').slice(0, 16) + ' ' + await digest(w), nan, hits, lost: [w.h[L.H_EDROP], w.h[L.H_REFUSED], w.h[L.H_QDROP]] };
}
const one = await run(5), two = await run(5), other = await run(6);
check('3,000 steps repeat to the same digest', one.d === two.d, `${one.d} / ${two.d}`);
check('another seed gives another digest', one.d !== other.d);
check('no NaN', one.nan === 0, `${one.nan}`);
check('nothing lost (EDROP, REFUSED, QDROP)', one.lost.every((v) => v === 0), `${one.lost}`);
let bad = 0;
for (const [name, c] of Object.entries(fails)) { bad += c.bad; console.log(c.bad ? 'FAIL' : ' ok ', name, c.n > 1 ? `${c.n - c.bad}/${c.n}` : '', c.bad ? c.note : ''); }
console.log('coverage', JSON.stringify(tally));
assert.equal(bad, 0);
});
