// A crowd a gravity well has pulled together: what one step of it costs is counted in bodies looked at, not in
// milliseconds, so this says the same on a busy laptop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { open, room, spawn, step, enemies, nan, walls, L } from './sim.mjs';
import { zone } from './host.mjs';

const world = open();
/** n attackers in a disc, `spread` wide, with the pilot beside it. */
function pile(n, spread, { at = [400, 0], seed = 3 } = {}) {
  const w = room(world, { at: [0, 0], seed });
  w.h[L.H_ZN] = 0;
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n) * spread, a = i * 2.399963;
    spawn(w, at[0] + Math.cos(a) * r, at[1] + Math.sin(a) * r);
  }
  return w;
}
const centre = (w, a) => a.reduce(([x, z], i) => [x + w.body.X[i] / a.length, z + w.body.Z[i] / a.length], [0, 0]);
const touching = (w, a) => {
  let deep = 0;
  for (const i of a) if (a.some((j) => j !== i && Math.hypot(w.body.X[i] - w.body.X[j], w.body.Z[i] - w.body.Z[j]) < (w.body.RAD[i] + w.body.RAD[j]) * 0.5)) deep++;
  return deep / a.length;
};

test('steering in a pile looks at each body once, however many are in it', () => {
  const perBody = [125, 250, 500, 1000].map((n) => {
    const w = pile(n, 20);
    w.call.begin(); w.call.grid(); w.call.think();
    return { seen: w.h[L.H_SEEN] / n, flown: w.h[L.H_FLOWN] / n };
  });
  for (const row of perBody) assert.deepEqual(row, { seen: 0, flown: 1 });
});

test('a loose crowd never asks the crowd map, and the map is left empty', () => {
  const w = pile(40, 200);
  w.call.begin(); w.call.grid(); w.call.think();
  assert.equal(w.h[L.H_FLOWN], 0);
  assert.ok(w.h[L.H_SEEN] > 0);
  const dense = pile(500, 60);
  dense.call.begin(); dense.call.grid(); dense.call.think();
  const map = dense.c.subarray(L.C_COLS * (dense.caps.bodies + dense.caps.outside));
  assert.equal(map.length, L.FLOW_W * (2 * dense.caps.cols) ** 2);
  assert.ok(map.every((v) => v === 0));
});

test('five hundred bodies on one point come apart, stay finite and kill nobody', () => {
  const w = pile(500, 0);
  const died = [];
  let worst = 0;
  for (let t = 0; t < 180; t++) {
    for (const e of step(w)) if (e[0] === L.E_DIED) died.push(e);
    for (const i of enemies(w)) worst = Math.max(worst, Math.hypot(w.body.VX[i], w.body.VZ[i]));
  }
  assert.equal(nan(w), false);
  assert.equal(died.length, 0);
  assert.equal(enemies(w).length, 500);
  assert.ok(touching(w, enemies(w)) < 0.05, `half inside another: ${touching(w, enemies(w))}`);
  assert.ok(worst <= 120 * L.TOP + 1, `no free speed: ${worst}`);
});

test('the push out of a pile is even: it has no favourite side', () => {
  const w = pile(300, 70);
  w.call.begin(); w.call.grid();
  w.f[L.F_HUNT] = 0;
  w.call.think();
  let left = 0, right = 0;
  for (const i of enemies(w)) {
    const out = Math.hypot(w.body.X[i] - 400, w.body.Z[i]);
    if (out < 45) continue;
    // The rim is pushed outward on every side, over and above the pull toward the pilot on its left.
    const push = (w.body.AX[i] * (w.body.X[i] - 400) + w.body.AZ[i] * w.body.Z[i]) / out;
    if (Math.abs(w.body.Z[i]) > Math.abs(w.body.X[i] - 400)) { if (w.body.Z[i] > 0) right += push; else left += push; }
  }
  assert.ok(left > 0 && right > 0, `${left} ${right}`);
  assert.ok(Math.abs(left - right) < 0.35 * Math.max(left, right), `${left} ${right}`);
});

test('a well gathers a crowd, holds it, and lets it go to fight again', () => {
  const w = pile(300, 260);
  // The pilot's own Well power, as data/fields.js has it, for the nine seconds it lasts.
  const well = { X: 400, Z: 0, R: 190, PULL: 240, FALL: 0, POW: 1.6, DAMP: 5.3333, CREDIT: 1 };
  zone(w, 0, well);
  w.h[L.H_ZN] = 1;
  const inside = () => enemies(w).filter((i) => Math.hypot(w.body.X[i] - 400, w.body.Z[i]) < 95).length;
  const before = inside();
  let flown = 0, seen = 0, pairs = 0;
  for (let t = 0; t < 540; t++) { step(w); flown = Math.max(flown, w.h[L.H_FLOWN]); seen = Math.max(seen, w.h[L.H_SEEN]); pairs = Math.max(pairs, w.h[L.H_PAIRS]); }
  console.log(`held ${before} -> ${inside()} of ${enemies(w).length}; most a step: by map ${flown}, bodies looked at ${seen}, pairs ${pairs}`);
  assert.ok(inside() > before, `${before} -> ${inside()}`);
  assert.ok(seen <= 300 * 48, 'nobody looks at more than CROWD_HI others');
  assert.equal(nan(w), false);
  const caught = enemies(w).filter((i) => Math.hypot(w.body.X[i] - 400, w.body.Z[i]) < 95), [cx, cz] = centre(w, caught);
  assert.ok(Math.hypot(cx - 400, cz) < 30, `the catch sits on the well: ${cx} ${cz}`);
  w.h[L.H_ZN] = 0;
  let tells = 0;
  for (let t = 0; t < 600; t++) for (const e of step(w)) if (e[0] === L.E_TELL) tells++;
  assert.ok(tells > 100, `free again they attack: ${tells}`);
});

test('a wreck thrown through a pile held against a wall kills a lane of it, once each, all to the pilot', () => {
  const w = pile(500, 70);
  walls(w, 480); // 80 past the middle of the pile: its far side leans on the wall
  zone(w, 0, { X: 400, Z: 0, R: 190, PULL: 240, FALL: 0, POW: 1.6, DAMP: 5.3333, CREDIT: 1 });
  w.h[L.H_ZN] = 1;
  for (let t = 0; t < 120; t++) step(w);
  const R = 18, ships = new Set(enemies(w).map((i) => `${i}:${w.mark.GEN[i]}`)); // what breaks off them dies too, later
  let x = 400, z = -230, lane = 0;
  for (const i of enemies(w)) if (Math.abs(w.body.X[i] - x) < R) lane++;
  Object.entries({ X: x, Z: z, VX: 0, VZ: 300, R, INVM: 1 / 400, KIND: 3, TEAM: 0, CREDIT: 1, RAM: 1, PLOUGH: 90, PLOUGHHULL: 1000 })
    .forEach(([k, v]) => { w.out[`O_${k}`][1] = v; });
  w.h[L.H_ON] = 2;
  const dead = new Map();
  let paid = 0, most = 0;
  for (let t = 0; t < 90; t++) {
    let now = 0;
    for (const e of step(w)) {
      const who = `${e[1]}:${e[2]}`;
      if (e[0] !== L.E_DIED || !ships.has(who)) continue;
      dead.set(who, (dead.get(who) || 0) + 1); paid += e[6]; now++;
    }
    most = Math.max(most, now);
    z += 300 / 60;
    w.out.O_Z[1] = z;
  }
  console.log(`${lane} stood in the lane, ${dead.size} died, ${most} in the fullest step, ${enemies(w).length} left`);
  assert.equal(nan(w), false);
  assert.ok([...dead.values()].every((n) => n === 1), 'nobody dies twice');
  assert.equal(ships.size - dead.size, enemies(w).length, 'and nobody leaves without a death');
  assert.equal(paid, dead.size, 'every one of them is the pilot\'s');
  assert.ok(dead.size > lane * 0.7, `${dead.size} of ${lane}`);
  for (const i of enemies(w)) assert.ok(w.body.X[i] <= 480 + 1, `nobody is squeezed through the wall: ${w.body.X[i]}`);
});

test('a group far off the map is never pushed by another one there', () => {
  const run = (second) => {
    const w = room(world, { at: [0, 0] });
    w.h[L.H_ZN] = 0;
    for (let i = 0; i < 100; i++) spawn(w, 9000 + (i % 10) * 26, Math.floor(i / 10) * 26);
    if (second) for (let i = 0; i < 100; i++) spawn(w, 14000 + (i % 10) * 26, Math.floor(i / 10) * 26);
    w.call.begin(); w.call.grid(); w.call.think();
    return [...w.body.AX.slice(0, 100), ...w.body.AZ.slice(0, 100)];
  };
  // The ranks stand deeper in a bigger crowd, so only what elbow room adds is compared.
  const a = run(true), b = run(true);
  assert.deepEqual(a, b);
  assert.equal(world.h[L.H_FLOWN], 0, 'off the map everybody asks its own neighbours');
});
