// Shove as the swarm draws it (src/render/friendShove.js): plain sums, no scene.
import test from 'node:test';
import assert from 'node:assert/strict';
import { branch, createVolley, SHOVE } from '../src/render/friendShove.js';

const env = { ship: { x: 0, y: 0, z: 0, r: 15 }, winch: { x: 0, y: 2, z: 0 }, wpp: 0.31, scale: 1, still: false };
const hit = (id, gx, gz, mass = 20, r = 6) => ({ id, gen: 1, gx, gz, y: 0, r, mass });
function cast(hits, more) {
  const v = createVolley();
  v.begin({ gx: 0, gz: 0, reach: 170, axis: 0.5, ...more });
  v.aim(hits);
  return v;
}
/** Everything it draws `age` seconds in, as the drawing does it. */
function specks(v, age, e = env) {
  const out = [];
  v.age = age;
  for (let i = 0; i < v.n; i++) { v.x[i] = v.gx[i]; v.z[i] = v.gz[i]; }
  for (let i = 0; i < v.n; i++) {
    if (!v.stroke(i, e)) continue;
    for (let k = 0; k < SHOVE.grains; k++) {
      const o = v.speck({}, k);
      if (o.a > 0.02) out.push({ ...o, i, k, far: Math.hypot(o.x, o.z), long: Math.hypot(o.hx, o.hy, o.hz) * 2 });
    }
  }
  return out;
}
const ages = Array.from({ length: 80 }, (_, i) => i / 60);

test('everything it draws is a real number, in reach, and short', () => {
  const v = cast([hit(1, 60, 10), hit(2, -20, 90, 300, 30), hit(3, 0.1, 0), hit(4, 150, -60)]);
  for (const age of ages) for (const o of specks(v, age)) {
    for (const key of ['x', 'y', 'z', 'hx', 'hy', 'hz', 'w', 'a', 'heat', 'violet', 'cyan']) assert.ok(Number.isFinite(o[key]), `${key} at ${age}`);
    assert.ok(o.far < 215, `${o.far} at ${age}`);
    assert.ok(o.long < 10, `specks, never sticks: ${o.long} at ${age}`);
  }
});

test('it stands out of your hull in its first frame, strongest at the head', () => {
  const first = specks(cast([hit(1, 90, 0)]), 0);
  assert.ok(Math.max(...first.map((o) => o.far)) > env.ship.r + 8);
  for (let i = 0; i < 5; i++) {
    const of = first.filter((o) => o.i === i), head = of.find((o) => o.k === 0), root = of.at(-1);
    assert.ok(Math.abs(head.w) > Math.abs(root.w) * 1.5, 'it tapers');
  }
});

test('each lands as the force reaches it, white for a moment, violet while it holds, and is home in time', () => {
  const v = cast([hit(1, 60, 0), hit(2, 0, 150)]);
  let white = 0;
  for (const age of ages) { const all = specks(v, age); if (all.some((o) => o.white && o.i === 0)) white++; }
  for (const i of [0, 1]) assert.ok(Math.abs(v.land[i] - (v.far[i] / 170) * SHOVE.frontS) < 0.06, `${v.land[i]}`);
  assert.ok(white >= 4 && white <= 8, `${white} white frames`);
  assert.equal(specks(v, SHOVE.total).length, 0);
  const w = cast([hit(1, 60, 0)]);
  for (const age of ages.slice(0, 20)) specks(w, age);
  const held = specks(w, 20 / 60).filter((o) => o.i === 0 && Math.hypot(o.x - 60, o.z) < 10 && o.violet > 0.8);
  assert.ok(held.length >= 8, `${held.length} hold it`);
  assert.ok(held.reduce((n, o) => n + o.x, 0) / held.length < 60, 'by the side you hit');
});

test('nobody there: twenty, evenly, all the way to the edge', () => {
  const v = cast([]);
  assert.equal(v.n, SHOVE.spares);
  const at = [...v.bearing].slice(0, v.n).map((a) => (a + Math.PI * 4) % (Math.PI * 2)).sort((a, b) => a - b);
  for (let i = 1; i < at.length; i++) assert.ok(Math.abs(at[i] - at[i - 1] - Math.PI / 10) < 1e-4);
  for (const age of ages.slice(0, 23)) specks(v, age);
  const out = specks(v, 23 / 60);
  for (let i = 0; i < v.n; i++) assert.ok(Math.max(...out.filter((o) => o.i === i).map((o) => o.far)) > 160);
});

test('strokes leave in a few limbs, bowed alike either side of the line to your hand', () => {
  const even = Array.from({ length: 20 }, (_, i) => (i + 0.5) * Math.PI / 10), { root, side } = branch(even, 0);
  assert.ok(new Set(root.map((a) => a.toFixed(3))).size <= 7);
  assert.ok(side.includes(1) && side.includes(-1));
  for (let i = 0; i < 20; i++) assert.ok(Math.abs(Math.atan2(Math.sin(root[i] - even[i]), Math.cos(root[i] - even[i]))) < 0.9);
  for (let i = 0; i < 20; i++) assert.equal(side[i], Math.sin(root[i]) < -1e-6 ? -1 : 1);
});

test('with a crowd there every stroke is for somebody, and none asks for a twenty-fifth', () => {
  const v = cast(Array.from({ length: 40 }, (_, i) => hit(i + 1, Math.cos(i * 2.4) * (40 + i * 3), Math.sin(i * 2.4) * (40 + i * 3))));
  assert.equal(v.n, SHOVE.strokes);
  assert.ok([...v.hit].every(Boolean));
  assert.equal(v.id[0], 1);
});

test('with motion reduced the hands are simply on what was hit: no flight, no white', () => {
  const still = { ...env, still: true }, v = cast([hit(1, 60, 0), hit(2, -90, 20)]);
  const a = specks(v, 0, still), b = specks(v, 0.3, still);
  assert.deepEqual(a, b);
  assert.ok(a.length > 30 && a.every((o) => o.i < 2 && !o.white));
  assert.ok(specks(cast([]), 0, still).length > 30, 'an empty one still shows its reach');
});
