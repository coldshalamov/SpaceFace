// Pull as the swarm draws it (src/render/friendPull.js): plain sums, no scene.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHaul, HAUL_GRAINS, lineGrains, PULL } from '../src/render/friendPull.js';

const env = { hand: { x: -120, y: 8, z: 10 }, arm: true, ship: { x: -200, y: 0, z: 0, r: 15 }, wpp: 0.31, scale: 1, still: false };
const body = (id, gx, gz, mass = 20, r = 7) => ({ id, gen: 1, gx, gz, y: 0, r, mass });
function cast(bodies, more) {
  const v = createHaul();
  v.begin({ gx: 0, gz: 0, reach: 190, axis: 0.5, born: 1, ...more });
  for (const b of bodies) v.feed(v.take(b), 4);
  return v;
}
/** Everything it draws on one frame, `age` seconds in. */
function frame(v, age, e = env) {
  const out = [];
  v.age = age;
  for (let i = 0; i < PULL.lines; i++) { v.x[i] = v.gx[i]; v.z[i] = v.gz[i]; }
  v.draw(e, {}, (o) => out.push({ ...o, long: 2 * Math.hypot(o.hx, o.hy, o.hz), far: Math.hypot(o.x, o.z) }));
  return out;
}
const play = (v, from, to, e, each) => { let last; for (let t = from; t <= to + 1e-6; t += 1 / 60) { each?.(t); last = frame(v, t, e); } return last; };
const near = (all, x, z, r) => all.filter((o) => Math.hypot(o.x - x, o.z - z) < r);

test('everything it draws is a real number, within reach, short, and fits its room', () => {
  for (const n of [0, 1, 7, 12, 24]) {
    const v = cast(Array.from({ length: n }, (_, i) => body(i + 2, Math.cos(i * 2.4) * (40 + i * 6), Math.sin(i * 2.4) * (40 + i * 6), i % 5 ? 20 : 400, i % 5 ? 7 : 25)));
    for (let t = 0; t < 2; t += 1 / 60) {
      if (t > 1.1 && v.letGo < 0) v.letGo = t;
      const all = frame(v, t);
      assert.ok(all.length <= HAUL_GRAINS, `${all.length}`);
      for (const o of all) {
        for (const key of ['x', 'y', 'z', 'hx', 'hy', 'hz', 'w', 'a', 'heat', 'violet', 'cyan']) assert.ok(Number.isFinite(o[key]), `${key} at ${t} with ${n}`);
        assert.ok(o.far < 225, `${o.far}`);
        assert.ok(o.long < 6, `specks, never sticks: ${o.long}`);
      }
    }
  }
  for (let n = 0; n <= PULL.lines; n++) assert.ok(n * lineGrains(n) <= PULL.pool, `${n}`);
});

test('the first frame is already out, and the nearest body is held first', () => {
  const v = cast([body(2, 50, 0), body(3, 0, 170)]);
  const first = frame(v, 0);
  assert.ok(first.length > 200 && first.some((o) => o.far > 40));
  let t = 0; while (v.land[0] < 0) frame(v, t += 1 / 60);
  assert.ok(t < 0.12 && v.land[1] < 0);
  while (v.land[1] < 0) frame(v, t += 1 / 60);
  assert.ok(t < 0.2);
  const held = play(v, t, t + 0.2);
  for (const [x, z] of [[50, 0], [0, 170]]) assert.ok(near(held, x, z, 11).filter((o) => o.violet > 0.5).length >= 15, 'five fingers on it');
  assert.ok(near(held, 50, 0, 10).some((o) => o.x > 51), 'and they reach round it');
});

test('a line with the force on it is straight, a slack one is not', () => {
  const v = cast([body(2, 120, 0)]);
  const off = (all) => { const mid = all.filter((o) => o.x > 55 && o.x < 95 && Math.abs(o.z) < 40); return mid.reduce((n, o) => n + Math.abs(o.z), 0) / mid.length; };
  play(v, 0, 0.7, env, () => v.feed(0, 4));
  assert.ok(v.taut[0] > 0.9); const tight = off(frame(v, 0.71));
  play(v, 0.72, 2); // nothing pulls it and it does not come
  assert.ok(v.taut[0] < 0.25);
  assert.ok(off(frame(v, 2.02)) > tight * 1.5 + 0.5, 'it sags');
});

test('a heavy body drags the fingers back again and again, a light one never', () => {
  const where = (mass) => {
    const v = cast([body(2, 90, 0, mass, 20)]), xs = [];
    play(v, 0, 0.3);
    for (let t = 0.3; t < 1.8; t += 1 / 60) { v.feed(0, 1); const on = frame(v, t).filter((o) => Math.hypot(o.x - 90, o.z) < 21 && o.violet > 0.5); xs.push(on.reduce((n, o) => n + o.x, 0) / on.length); }
    return Math.max(...xs) - Math.min(...xs);
  };
  assert.ok(where(600) > 2 && where(600) > where(18) * 2, `${where(600)} against ${where(18)}`);
});

test('nobody there: feelers go to the true edge and no further', () => {
  const all = play(cast([]), 0, 0.6);
  const far = Math.max(...all.filter((o) => o.a > 0.05).map((o) => o.far));
  assert.ok(far > 180 && far <= 196, `${far}`);
});

test('one that breaks or gets away is let go alone, and its place can be used again', () => {
  const v = cast([body(2, 60, 0), body(3, -60, 0)]);
  play(v, 0, 0.5);
  v.drop(0);
  assert.equal(v.holds(2), false); assert.equal(v.holds(3), true);
  assert.ok(near(play(v, 0.5, 0.5 + PULL.letS + 0.05), 60, 0, 9).length < 12);
  assert.equal(v.used[0], 0);
  assert.equal(v.take(body(4, 20, 70)), 0);
});

test('let go, it all runs home to your hand; with no hand out it goes back into its knot', () => {
  for (const free of [false, true]) {
    const v = cast([body(2, 90, 30), body(3, -40, 90)], { free });
    play(v, 0, 1); v.letGo = 1;
    const late = play(v, 1, 1.45).filter((o) => o.a > 0.05), to = free ? { x: 0, z: 0 } : env.hand;
    assert.ok(late.length > 40);
    const gap = (all) => all.reduce((n, o) => n + Math.hypot(o.x - to.x, o.z - to.z), 0) / all.length;
    assert.ok(gap(play(v, 1.46, 1.6)) < gap(late), 'closer and closer');
    assert.equal(frame(v, 1 + PULL.total).filter((o) => o.a > 0.02).length, 0);
  }
});

test('your own ship is never under it, and a held world holds it still', () => {
  const v = cast([body(2, 90, 0)]), e = { ...env, ship: { x: 45, y: 0, z: 2, r: 15 } };
  play(v, 0, 0.5, e);
  const a = frame(v, 0.5, e), b = frame(v, 0.5, e);
  assert.ok(near(a, 45, 2, 14).length === 0);
  assert.deepEqual(a, b);
});

test('with motion reduced the hands are simply on what is held, and then gone', () => {
  const v = cast([body(2, 60, 0)]), e = { ...env, still: true }, a = frame(v, 0, e);
  assert.ok(near(a, 60, 0, 11).length >= 15 && a.every((o) => !o.white));
  assert.deepEqual(frame(v, 0.4, e).map((o) => o.x), a.map((o) => o.x));
  v.letGo = 0.5;
  assert.equal(frame(v, 0.5, e).length, 0);
});
