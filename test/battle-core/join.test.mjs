// The changes made when the first passes were joined, each proved with the real passes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { open, room, enemy, spawn, player, step, shoot, kindRow, kv, checker, enemies, crowd, DT, L } from './sim.mjs';

const run = (w, n, watch) => { const all = []; for (let t = 0; t < n; t++) { const ev = step(w); all.push(...ev); watch?.(ev, t); } return all; };
const offs = (ev) => ev.filter((e) => e[0] === L.E_LATCH && e[6] === 0).length;

test('a clamp lets go exactly once, however it ends', () => {
  const check = checker();
  const clamped = () => {
    const w = room(open(), { at: [0, 0] }), i = enemy(w, 4, 40, 0);
    kindRow(w, 4, { STRIKE: 0.5 });
    for (let t = 0; t < 200 && w.mark.PHASE[i] !== L.LATCHED; t++) { player(w, 0, 0); step(w); }
    assert.equal(w.mark.PHASE[i], L.LATCHED, 'never clamped');
    return { w, i };
  };
  const ways = {
    'killed by bt_hit between steps': ({ w, i }) => w.call.hit(i, w.mark.GEN[i], 999, L.C_SHOT, 1),
    'shot dead': ({ w, i }) => shoot(w, { X: w.body.X[i] + 40, Z: w.body.Z[i], VX: -900, LIFE: 1, DAMAGE: 999, R: 2 }),
    'blown up by a lob': ({ w, i }) => shoot(w, { X: w.body.X[i], Z: w.body.Z[i], LIFE: DT, DAMAGE: 999, STYLE: 2, BLAST: 40, TX: w.body.X[i], TZ: w.body.Z[i] }),
    'held by the Rope': ({ w, i }) => w.call.hold(i),
    'freed by JavaScript': ({ w, i }) => w.call.free(i),
    'thrown off': ({ w, i }) => w.call.push(i, 600, 0, 0.5, 4),
  };
  for (const [name, end] of Object.entries(ways)) {
    const t = clamped();
    end(t);
    const before = []; t.w.drain((...r) => before.push(r));
    const n = offs(before) + offs(run(t.w, 90, () => player(t.w, 0, 0)));
    check(name, n === 1, `${n} let-go rows`);
  }
  assert.deepEqual(check.bad, []);
});

test('two bodies overlapping at the muzzle are each struck once by a piercing shot', () => {
  const check = checker();
  for (const [name, gap, vx] of [['same spot', 0, 900], ['overlapping', 6, 900], ['slow round', 6, 60]]) {
    const w = room(open(), { at: [-999, 0] }); w.f[L.F_HUNT] = 0; kindRow(w, 1, { ACCEL: 0, DRAG: 0 });
    const ids = [spawn(w, 40, 0), spawn(w, 40 + gap, 0)];
    ids.forEach((i) => { w.body.HULL[i] = 99; w.body.INVM[i] = 0; }); w.drain(() => {});
    shoot(w, { X: 40, VX: vx, LIFE: 1, DAMAGE: 5, PIERCE: 9, R: 3 });
    const hurt = run(w, 60).filter((e) => e[0] === L.E_HURT);
    const lost = ids.map((i) => 99 - w.body.HULL[i]);
    check(name, hurt.length === 2 && lost.join() === '5,5', `${hurt.length} hits, hull lost ${lost.join()}`);
  }
  assert.deepEqual(check.bad, []);
});

test('a piercing shot never strikes a body again when it is thrown back in front', () => {
  const w = room(open(), { at: [-999, 0] }); w.f[L.F_HUNT] = 0; kindRow(w, 1, { ACCEL: 0, DRAG: 0 });
  const ids = [spawn(w, 40, 0), spawn(w, 70, 0)];
  ids.forEach((i) => { w.body.HULL[i] = 99; w.body.INVM[i] = 0; }); w.drain(() => {});
  shoot(w, { X: 0, VX: 600, LIFE: 1, DAMAGE: 5, PIERCE: 9, R: 2 });
  let moved = false;
  run(w, 60, () => { if (!moved && w.body.HULL[ids[1]] < 99) { w.body.X[ids[0]] = w.shot.Q_X[0] + 60; moved = true; } });
  assert.ok(moved);
  assert.deepEqual(ids.map((i) => 99 - w.body.HULL[i]), [5, 5]);
});

test('a thrown body eases down: no single-step brake', () => {
  const check = checker();
  for (const [name, rock, speed] of [['open space', false, 900], ['past a rock', true, 900], ['a short throw past a rock', true, 320]]) {
    const w = room(open(), { at: [0, 0] });
    if (rock) { Object.entries({ O_X: 420, O_Z: 37, O_R: 24, O_KIND: 4 }).forEach(([k, v]) => { w.out[k][1] = v; }); w.h[L.H_ON] = 2; }
    const i = spawn(w, 300, 0);
    w.call.push(i, speed, 0, 0.3, 4);
    const top = kv(w, 1, 'SPEED') * L.TOP;
    let worst = 0, last = speed, settled = -1;
    run(w, 240, (ev, t) => {
      player(w, 0, 0);
      const v = Math.hypot(w.body.VX[i], w.body.VZ[i]);
      if (last > top * 1.02) worst = Math.max(worst, last - v - (w.f[L.F_BLEED] + kv(w, 1, 'DRAG') * last) * DT);
      if (settled < 0 && v <= top * 1.01) settled = t;
      last = v;
    });
    check(name, worst < 0.5 && settled >= 0, `largest drop beyond bleed and drag ${worst.toFixed(2)} u/s in a step, at top speed after ${settled} steps`);
  }
  // Blasted, not flung: still over its top speed with a rock ahead. The mind must not lay its own thrust against it.
  const w = room(open(), { at: [0, 0] });
  Object.entries({ O_X: 420, O_Z: 30, O_R: 24, O_KIND: 4 }).forEach(([k, v]) => { w.out[k][1] = v; }); w.h[L.H_ON] = 2;
  const i = spawn(w, 300, 0, 600, 0);
  w.call.grid(); w.call.think();
  check('no thrust from the mind on a body over its top speed', w.body.AX[i] === 0 && w.body.AZ[i] === 0, `${w.body.AX[i].toFixed(0)}, ${w.body.AZ[i].toFixed(0)}`);
  assert.deepEqual(check.bad, []);
});

test('uncaused bumps wound and never kill (F_UNCAUSED 0.5)', () => {
  const check = checker();
  const w = room(open(), { at: [0, 0], wall: 500 }); w.f[L.F_UNCAUSED] = 0.5;
  const i = spawn(w, 400, 0, 500, 0); w.drain(() => {});
  let lost = 0; run(w, 30, (ev) => { for (const e of ev) if (e[0] === L.E_CRASH) lost = Math.max(lost, e[7]); });
  check('a wall slam takes at most F_UNCAUSEDMAX of the hull', lost > 0 && lost <= w.f[L.F_UNCAUSEDMAX] * w.body.HULLMAX[i] + 1e-4, `lost ${lost.toFixed(2)} of ${w.body.HULLMAX[i]}`);
  // 300 driven into one another for a minute, harder than the mind ever drives them.
  const c = room(open(), { at: [0, 0], wall: 320 }); c.f[L.F_UNCAUSED] = 0.5; c.f[L.F_HUNT] = 0;
  for (let n = 0; n < 300; n++) spawn(c, ((n * 37) % 600) - 300, ((n * 91) % 600) - 300, n % 2 ? 400 : -400, n % 3 ? 300 : -300, 1 + (n % 7));
  let bumps = 0, died = 0; const min = () => Math.min(...enemies(c).map((j) => c.body.HULL[j]));
  let low = 99;
  for (let t = 0; t < 3600; t++) {
    if (t % 90 === 0) for (const j of enemies(c)) { c.body.VX[j] += (j % 2 ? 1 : -1) * 300; c.body.VZ[j] += (j % 3 ? 1 : -1) * 250; }
    for (const e of step(c)) { if (e[0] === L.E_CRASH && e[7] > 0) bumps++; if (e[0] === L.E_DIED) died++; }
    if (t % 300 === 299) low = Math.min(low, min());
  }
  check('a minute of pile-ups: many wounds, no death', bumps > 100 && died === 0 && low >= 1 - 1e-4, `${bumps} wounding bumps, ${died} deaths, lowest hull ${low.toFixed(2)}`);
  assert.deepEqual(check.bad, []);
});

test('wreck pieces do not stop shots', () => {
  const w = room(open(), { at: [-999, 0] }); w.f[L.F_HUNT] = 0; kindRow(w, 1, { ACCEL: 0 });
  const piece = spawn(w, 40, 0, 0, 0, 9, L.PIECE), e = spawn(w, 80, 0);
  w.body.INVM[piece] = w.body.INVM[e] = 0;
  const hull = w.body.HULL[piece]; w.drain(() => {});
  shoot(w, { X: 0, VX: 900, LIFE: 1, DAMAGE: 5, R: 2 });
  run(w, 20);
  assert.equal(w.body.HULL[piece], hull);
  assert.equal(w.body.HULL[e], 11);
});

test('gunners, lobbers and layers keep flying while they attack; a ram does not get steered', () => {
  const check = checker();
  for (const [kind, name] of [[1, 'gun'], [3, 'spit'], [6, 'mines']]) {
    const w = room(open(), { at: [0, 0] }), i = enemy(w, kind, 150, 0);
    w.body.VZ[i] = 80;
    let steered = [0, 0], frames = [0, 0], path = 0, x = 150, z = 0;
    for (let t = 0; t < 150; t++) {
      player(w, 0, 0);
      const phase = w.mark.PHASE[i];
      if (phase === L.WINDUP || phase === L.STRIKE) {
        // What think alone writes on this state.
        w.body.AX[i] = w.body.AZ[i] = 0; w.call.grid(); w.call.think();
        frames[phase - 1]++; if (w.body.AX[i] || w.body.AZ[i]) steered[phase - 1]++;
        path += Math.hypot(w.body.X[i] - x, w.body.Z[i] - z);
      }
      x = w.body.X[i]; z = w.body.Z[i];
      step(w);
    }
    const all = frames[0] > 10 && steered[0] === frames[0] && (kind === 3 || (frames[1] > 10 && steered[1] === frames[1]));
    check(`${name} steers through its attack`, all && path > 15, `windup ${steered[0]}/${frames[0]}, strike ${steered[1]}/${frames[1]}, moved ${path.toFixed(0)}`);
  }
  const w = room(open(), { at: [0, 0] }), i = enemy(w, 2, 150, 0);
  let touched = 0, seen = 0;
  for (let t = 0; t < 90; t++) {
    player(w, 0, 0);
    if (w.mark.PHASE[i] === L.WINDUP || w.mark.PHASE[i] === L.STRIKE) { seen++; w.body.AX[i] = w.body.AZ[i] = 0; w.call.grid(); w.call.think(); if (w.body.AX[i] || w.body.AZ[i]) touched++; }
    step(w);
  }
  check('a ram is left to its dash', seen > 30 && touched === 0, `${touched} of ${seen}`);
  assert.deepEqual(check.bad, []);
});

test('the list of solids near a mind gives the same answer as looking at every solid', () => {
  // bt_grid lists them by square; g_solid's first start set to SOL_NONE makes bt_think walk every outside body.
  const w = open(), v = open();
  crowd(w, 500, { rocks: 300, ships: 8 });
  const solidAt = w.caps.cols * w.caps.cols + 2 + (w.caps.bodies + w.caps.outside) * 2 + w.caps.outside + w.caps.bodies;
  let differ = 0, rows = 0;
  for (let t = 0; t < 600; t++) {
    player(w, 200 * Math.sin(t / 90), 150 * Math.sin(t / 40), 130, 90);
    w.call.begin(); w.call.grid();
    for (const k of ['h', 'f', 'b', 'u', 'k', 'o', 'g', 'c']) v[k].set(w[k]);
    assert.notEqual(v.g[solidAt], L.SOL_NONE, 'the list overflowed, so this proves nothing');
    v.g[solidAt] = L.SOL_NONE;
    w.call.think(); v.call.think();
    for (const col of ['AX', 'AZ']) for (const i of enemies(w)) { rows++; if (w.body[col][i] !== v.body[col][i]) differ++; }
    for (const name of ['attack', 'collide', 'move', 'shots', 'reap', 'grid']) w.call[name]();
    w.drain(() => {});
  }
  console.log(`${rows} values, ${differ} differ`);
  assert.equal(differ, 0);
});

// Added by the checker: a ready latcher was held 24 outside its reach, so a slow one (the game's leecher is speed 54)
// or a short lunge parked there and never warned.
test('a slow or short-lunged latcher still clamps a parked pilot', () => {
  const check = checker();
  for (const [speed, windup, strike] of [[120, 0.6, 0.5], [54, 0.6, 0.5], [40, 0.6, 0.5], [120, 0.3, 0.2], [80, 0.4, 0.3], [54, 0.4, 0.3]]) {
    const w = room(open(), { at: [0, 0] }); w.f[L.F_BOWL] = 0; kindRow(w, 4, { SPEED: speed, WINDUP: windup, STRIKE: strike });
    const i = enemy(w, 4, 200, 0); let at = -1;
    for (let t = 0; t < 1200 && at < 0; t++) { player(w, 0, 0); for (const e of step(w)) if (e[0] === L.E_LATCH && e[6] === 1) at = t; }
    check(`speed ${speed}, windup ${windup}, strike ${strike}`, at >= 0 && at * DT < 10, at < 0 ? `never, parked at ${Math.hypot(w.body.X[i], w.body.Z[i]).toFixed(0)}` : `${(at * DT).toFixed(1)}s`);
  }
  assert.deepEqual(check.bad, []);
});

test('join: cruising shoves, ramming kills, and only the player\'s fire runs through a crowd', () => {
  const plough = (ram) => { const w = room(open(), { at: [0, 0] }); w.out.O_INVM[0] = 1 / 40; w.out.O_VX[0] = 200; w.out.O_CREDIT[0] = 1; w.out.O_RAM[0] = ram;
    const i = w.call.spawn(1, L.ENEMY, 14, 0, 0, 0, -1, 0); w.call.grid(); w.call.collide(); return { lost: 16 - w.body.HULL[i], speed: w.body.VX[i], tumble: w.body.TUMBLE[i] }; };
  const cruise = plough(0), ram = plough(4);
  assert.ok(cruise.lost === 0 && cruise.tumble === 0 && cruise.speed > 50, `cruising: ${JSON.stringify(cruise)}`);
  assert.ok(ram.lost === 16, `ramming: ${JSON.stringify(ram)}`);
  // The plough speed kills outright and costs the pilot nothing; a sturdier body or a slower pilot only bumps.
  const mow = (speed, limit) => { const w = room(open(), { at: [0, 0] }); w.out.O_INVM[0] = 1 / 40; w.out.O_VX[0] = speed; w.out.O_RAM[0] = 0; w.out.O_CREDIT[0] = 1; w.out.O_PLOUGH[0] = 28; w.out.O_PLOUGHHULL[0] = limit;
    const i = w.call.spawn(1, L.ENEMY, 14, 0, 0, 0, -1, 0); w.call.grid(); w.call.collide(); return w.body.HULL[i]; };
  assert.deepEqual([mow(29, 20) <= 0, mow(27, 20), mow(29, 16)], [true, 16, 16]);
  // A line of bodies an arm's length apart, the first one alight, long enough for a front to cross.
  const lit = (credit, slow) => { const w = room(open(), { at: [3000, 0] }); const row = [];
    for (let i = 0; i < 8; i++) row.push(w.call.spawn(1, L.ENEMY, i * 40, 0, 0, 0, 1, 0));
    for (let t = 0; t < 240; t++) { w.f[L.F_FIREMINE] = 1; w.body.BURN[row[0]] = 1; w.body.HEAT[row[0]] = 0.1; w.body.CREDIT[row[0]] = credit; if (slow) w.body.MIRE[row[0]] = 1; w.call.grid(); w.call.status(); }
    return row.filter((i) => w.body.BURN[i] > 0 || w.body.HULL[i] < 16).length; };
  assert.equal(lit(0), 1, 'unowned fire stays where it is');
  assert.ok(lit(5) >= 2, 'owned fire spreads');
  assert.ok(lit(5, true) >= 2, 'tar does not put it out');
});
