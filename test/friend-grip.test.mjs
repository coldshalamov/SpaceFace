// Telekinesis as the swarm draws it (src/render/friendGrip.js): plain sums, no scene.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cordWidth, createGrip, GRIP, GRIP_GRAINS, handGrains, sideGrains } from '../src/render/friendGrip.js';

const env = { hand: { x: 60, y: 8, z: 60 }, ship: { x: -300, y: 0, z: 0, r: 15 }, wpp: 0.31, scale: 1, still: false };
const STEP = 1 / 60;
function frame(g, e = env, dt = STEP) {
  const out = [];
  g.draw(e, dt, {}, (o) => out.push({ ...o, long: 2 * Math.hypot(o.hx, o.hy, o.hz) }));
  return out;
}
/** One aiming frame: these boxes, these bodies `[id, x, z, r, heavy, long]`. */
function aim(g, boxes, bodies = [], more = {}) {
  g.aim();
  boxes.forEach((b, i) => g.seat(i, ...b));
  Object.assign(g, more);
  for (const [id, x, z, r = 7, heavy = false, long = 40] of bodies) g.hold(id, null, x, 0, z, r, heavy, long);
  g.sealed(boxes.length);
}
const settle = (g, seconds, ...rest) => { let last; for (let t = 0; t < seconds; t += STEP) { aim(g, ...rest); last = frame(g); } return last; };
const near = (all, x, z, r) => all.filter((o) => Math.hypot(o.x - x, o.z - z) < r);
const onEdge = (o, [x0, z0, x1, z1], by) => Math.min(Math.abs(o.x - x0), Math.abs(o.x - x1), Math.abs(o.z - z0), Math.abs(o.z - z1)) < by;

test('whatever you draw: real numbers, short specks, and never more than there is room for', () => {
  for (const [boxes, bodies] of [[0, 0], [1, 0], [2, 5], [4, 32], [7, 40]]) {
    const g = createGrip(), list = Array.from({ length: boxes }, (_, b) => [b * 80, 0, b * 80 + 30 + b * 6, 50]);
    const held = Array.from({ length: bodies }, (_, i) => [i + 2, (i * 37) % (boxes * 80), (i * 13) % 50, i % 7 ? 7 : 26, i % 7 === 0]);
    for (let t = 0; t < 2; t += STEP) {
      if (t < 1) aim(g, list, held, { aimed: t > 0.5, ux: 0.6, uz: 0.8, windup: { on: t > 0.7, x: -20, z: 0 } });
      else if (g.aiming) { g.release(true, 0.6, 0.8); for (const [id] of held) g.went(g.slot(id)); }
      const all = frame(g);
      assert.ok(all.length <= GRIP_GRAINS, `${all.length} of ${GRIP_GRAINS}`);
      for (const o of all) {
        for (const key of ['x', 'y', 'z', 'hx', 'hy', 'hz', 'w', 'a', 'heat', 'violet', 'cyan']) assert.ok(Number.isFinite(o[key]), `${key} at ${t}`);
        assert.ok(o.long < 9, `specks, never sticks: ${o.long}`);
      }
    }
    assert.equal(g.on, false, 'and it is all home');
  }
  for (let n = 1; n <= GRIP.boxes; n++) assert.ok(n * sideGrains(n) <= GRIP.boxes * 58, `${n}`);
  assert.ok(handGrains(1) > handGrains(32));
});

test('the sides are the very edge of the box, and it is there in the first frame it is drawn', () => {
  const g = createGrip(), box = [0, 0, 60, 60];
  aim(g, [box], [], { drawing: true });
  const first = frame(g).filter((o) => o.y < 4);
  assert.ok(first.length > 120);
  for (const o of first) assert.ok(o.x > -0.01 && o.x < 60.01 && o.z > -0.01 && o.z < 60.01, 'nothing promises more than the box');
  for (const [x, z] of [[0, 0], [60, 0], [0, 60], [60, 60], [30, 0], [0, 30]]) assert.ok(near(first, x, z, 6).length > 0, `a speck by ${x}, ${z}`);
  assert.ok(first.filter((o) => onEdge(o, box, 0.01)).length > 40);
});

test('thick in a small box, thin in a wide one', () => {
  assert.ok(cordWidth(30, 30) > cordWidth(70, 70) && cordWidth(70, 70) > cordWidth(200, 140) * 1.5);
  const bright = (w) => { const g = createGrip(), all = settle(g, 0.3, [[0, 0, w, w]]).filter((o) => onEdge(o, [0, 0, w, w], 12)); return all.reduce((n, o) => n - o.w * o.a, 0) / (4 * w); };
  assert.ok(bright(40) > bright(160) * 3, `${bright(40)} ${bright(160)}`);
});

test('a hand on each thing inside, feelers where there is nothing', () => {
  const g = createGrip(), boxes = [[0, 0, 60, 60], [100, 0, 160, 60]];
  const all = settle(g, 0.4, boxes, [[2, 30, 30]]);
  assert.ok(near(all, 30, 30, 9).filter((o) => o.violet > 0.4).length >= 15);
  assert.equal(near(all, 130, 30, 9).length, 0);
  assert.ok(all.some((o) => o.x > 112 && o.x < 148 && o.z > 8 && o.z < 30), 'feeling about');
  const gone = settle(g, GRIP.letS + 0.05, boxes);
  assert.equal(near(gone, 30, 30, 8).length, 0, 'out of the box, out of its hands');
  assert.equal(g.holds(2), false);
});

test('with a throw to come the palms go behind, and a few run ahead just as far as it will go', () => {
  const g = createGrip(), all = settle(g, 0.5, [[0, 0, 60, 60]], [[2, 30, 30, 7, false, 80]], { aimed: true, ux: 1, uz: 0 });
  const ahead = Math.max(...all.filter((o) => Math.abs(o.z - 30) < 0.01 && o.x > 30).map((o) => o.x));
  assert.ok(ahead > 95 && ahead <= 110.01, `${ahead}`);
  const palm = near(all, 30, 30, 9).filter((o) => -o.w > 1.9);
  assert.ok(palm.reduce((n, o) => n + o.x, 0) / palm.length < 29, 'behind it');
});

test('thrown: everything of a box goes out behind who went, and then to the eye', () => {
  const g = createGrip();
  settle(g, 0.4, [[0, 0, 60, 60]], [[2, 30, 30]], { aimed: true, ux: 1, uz: 0 });
  g.release(true, 1, 0); g.went(g.slot(2));
  let all; for (let t = 0; t < 0.2; t += STEP) { g.x[0] += 4; all = frame(g); }
  assert.ok(all.length > 150);
  assert.ok(all.filter((o) => Math.abs(o.z - 30) < 14 && o.x < g.x[0] + 12).length > all.length * 0.95, 'one arm, not a shower');
  const gap = (list) => list.reduce((n, o) => n + Math.hypot(o.x - env.hand.x, o.z - env.hand.z), 0) / list.length;
  const before = gap(all); for (let t = 0; t < 0.58; t += STEP) { g.x[0] += 4; all = frame(g); }
  assert.ok(gap(all) < before * 0.7, 'on the way home');
});

test('let go without a throw, it only comes home; with motion reduced it is simply gone', () => {
  for (const still of [false, true]) {
    const g = createGrip(), e = { ...env, still };
    aim(g, [[0, 0, 60, 60]], [[2, 30, 30]]); const a = frame(g, e);
    aim(g, [[0, 0, 60, 60]], [[2, 30, 30]]); const b = frame(g, e);
    if (still) assert.deepEqual(a.map((o) => o.x), b.map((o) => o.x), 'it holds still');
    g.release(false);
    const c = frame(g, e);
    if (still) assert.equal(c.length, 0); else assert.ok(c.every((o) => o.x < 62 && o.z < 62));
  }
});

test('nothing of it goes under the bar at the bottom', () => {
  const g = createGrip();
  g.clip.ok = true; Object.assign(g.clip, { x0: -500, z0: -500, x1: 500, z1: 40 });
  const all = settle(g, 0.3, [[0, 0, 60, 60]]);
  assert.ok(all.length > 50 && all.every((o) => o.z <= 40));
});
