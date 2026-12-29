// Core memory tidy (packet H-ROUTE): one grid per step, a capped answer area, a sized flight block, no dead maths.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { load, compiled, crowd, rng, L } from './host.mjs';
import { player } from './sim.mjs';
import { createBattleCore, preloadBattleCore } from '../../src/core/battle/battleCore.js';
import { createLightTable } from '../../src/core/battle/lightTable.js';

const WASM = new URL('../../src/core/battle/battle.wasm', import.meta.url);
// Read the exact a3c548ddca battle.wasm from local history. A shallow checkout
// may lack it. Never download it or require another builder's scratch tree.
const baseBlob = spawnSync('git', ['--no-lazy-fetch', 'cat-file', 'blob', '7e9e04214d84ba38901f8707ead5c03853324d3f'],
  { cwd: new URL('../../', import.meta.url), windowsHide: true });
const baseModule = baseBlob.status === 0 ? new WebAssembly.Module(baseBlob.stdout) : null;
const fr = Math.fround;

/** A fixed wall box in the dense outside list, as route.test.mjs writes them. */
function wall(w, x, z, hx, hz, turn = 0) {
  const i = w.h[L.H_ON]++, o = w.out;
  o.O_X[i] = x; o.O_Z[i] = z; o.O_VX[i] = o.O_VZ[i] = 0; o.O_R[i] = Math.hypot(hx, hz); o.O_INVM[i] = 0; o.O_KIND[i] = 4;
  o.O_TEAM[i] = 0; o.O_HX[i] = hx; o.O_HZ[i] = hz; o.O_COS[i] = Math.cos(turn); o.O_SIN[i] = Math.sin(turn);
  o.O_CREDIT[i] = o.O_RAM[i] = o.O_PLOUGH[i] = o.O_PLOUGHHULL[i] = o.O_Y[i] = o.O_BEAM[i] = 0;
}
function room120(w) {
  crowd(w, 80, { seed: 5, rocks: 0 });
  const R = rng(99);
  for (let i = 0; i < 120; i++) wall(w, R() * 4800 - 2400, R() * 3600 - 1800, 20 + R() * 120, 20 + R() * 120, R() * Math.PI);
  w.drain(() => {});
  return w;
}
const words = (view) => new Uint32Array(view.buffer, view.byteOffset, view.length);

test('bt_regrid exists and grid+regrid lands where two old grids landed', (t) => {
  const w = room120(load(WASM));
  assert.equal(typeof w.exports.bt_regrid, 'function', 'the wasm has no bt_regrid');
  assert.equal(w.exports.bt_regrid.length, w.exports.bt_grid.length, 'bt_regrid takes the same shared blocks as bt_grid');
  assert.equal(typeof w.call.regrid, 'function');
  if (!baseModule) return t.skip('BASE-A3C wasm not present in local Git history');
  const base = room120(createBattleCore(baseModule));
  w.call.grid(); w.call.regrid();
  base.call.grid(); base.call.grid();
  assert.deepEqual(Array.from(w.g), Array.from(base.g), 'whole grid block differs after grid+regrid vs grid+grid');
});

test('regrid refreshes the body lists after a move', () => {
  const w = room120(load(WASM));
  w.call.grid();
  const slot = 0;
  w.body.X[slot] = 10000; w.body.Z[slot] = 10000;
  assert.equal(w.call.disc(10000, 10000, 60), 0, 'stale grid still answers from the old place');
  w.call.regrid();
  const atEdge = w.call.disc(10000, 10000, 60);
  assert.ok(Array.from(w.found.subarray(0, atEdge)).includes(slot), 'regrid did not refile the moved body (edge cell)');
  w.body.X[slot] = w.f[L.F_GX] + 100; w.body.Z[slot] = w.f[L.F_GZ] + 100;
  w.call.regrid();
  const found = w.call.disc(w.f[L.F_GX] + 100, w.f[L.F_GZ] + 100, 60);
  assert.ok(Array.from(w.found.subarray(0, found)).includes(slot), 'moved body not found after regrid');
});

function compareGrids(base, ours, rebuild) {
  const spots = [[0, 0], [900, -700], [-1200, 800], [1500, 1200], [-600, -1400], [400, 300]];
  const step = (w, grid) => {
    w.call.begin(); grid('grid');
    for (const n of ['think', 'attack', 'zones', 'collide', 'move', 'shots', 'status', 'reap']) w.call[n]();
    grid('regrid'); w.call.publish();
    const ev = []; w.drain((...r) => ev.push(r)); return ev;
  };
  const full = () => base.call.grid();
  const diff = (a, b, what, at) => {
    assert.equal(a.length, b.length, what);
    if (Buffer.compare(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), new Uint8Array(b.buffer, b.byteOffset, b.byteLength)) === 0) return;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) assert.fail(`${what} differs at step ${at} word ${i}: ${a[i]} != ${b[i]}`);
  };
  for (let s = 0; s < 600; s++) {
    if (s % 61 === 0) { const [x, z] = spots[(s / 61 | 0) % spots.length]; player(ours, x, z); player(base, x, z); }
    const evNew = step(ours, rebuild), evOld = step(base, full);
    assert.deepEqual(evNew, evOld, `events differ at step ${s}`);
    diff(ours.h, base.h, 'header', s);
    diff(words(ours.b), words(base.b), 'body columns', s);
    diff(ours.u, base.u, 'mark columns', s);
    diff(words(ours.q), words(base.q), 'shot columns', s);
    diff(ours.g, base.g, 'grid including route head+maps', s);
    diff(words(ours.c), words(base.c), 'grid columns', s);
  }
}

test('600 current steps: regrid matches a second full grid, every row and event', () => {
  const ours = room120(load(WASM));
  compareGrids(room120(load(WASM)), ours, name => ours.call[name]());
});

test('600 BASE-A3C steps: current grid and regrid preserve historical routes, rows and events', (t) => {
  if (!baseModule) return t.skip('BASE-A3C wasm not present in local Git history');
  // Keep both campaigns on the historical steering and combat rules. Substitute only
  // the current two grid passes on one side, across their separate WASM memories.
  const ours = room120(createBattleCore(baseModule)), index = load(WASM);
  compareGrids(room120(createBattleCore(baseModule)), ours, name => {
    for (const key of ['h', 'f', 'b', 'u', 'o', 'g', 'c']) index[key].set(ours[key]);
    index.call[name]();
    for (const key of ['h', 'g', 'c']) ours[key].set(index[key]);
  });
});

test('world.found ends at caps.bodies and filling it leaves the solids block untouched', () => {
  const caps = { bodies: 256, outside: 64, shots: 128, zones: 16, events: 1024, picture: 128, kinds: 16, cols: 32 };
  const w = crowd(load(WASM, caps), 0, { rocks: 0, seed: 3 });
  for (let i = 0; i < caps.bodies; i++) w.call.spawn(1, L.ENEMY, 10, 10, 0, 0, 1, 0);
  const gOut = caps.cols * caps.cols + 2 + (caps.bodies + caps.outside) * 2 + caps.outside;
  const gSolid = gOut + caps.bodies;
  w.call.grid();
  const solidsBefore = Array.from(w.g.subarray(gSolid, gSolid + 128));
  const n = w.call.disc(10, 10, 10000);
  assert.equal(n, caps.bodies, 'disc should find every spawned body');
  assert.equal(w.found.length, caps.bodies, `found view runs ${w.found.length} words, want ${caps.bodies}`);
  assert.deepEqual(Array.from(w.g.subarray(gSolid, gSolid + 128)), solidsBefore, 'disc overwrote the solids block');
  w.found.fill(777);
  assert.deepEqual(Array.from(w.g.subarray(gSolid, gSolid + 128)), solidsBefore, 'filling found overwrote the solids block');
});

test('flight block is four columns at offset 0 and fb_fly takes no integer block', () => {
  assert.equal(L.FULL_W_FLY_X, 0);
  assert.equal(L.FULL_W_FLY_Z, L.FULL_FLY_CAP);
  assert.equal(L.FULL_W_FLY_VX, 2 * L.FULL_FLY_CAP);
  assert.equal(L.FULL_W_FLY_VZ, 3 * L.FULL_FLY_CAP);
  assert.equal(L.FULL_W_LEN, 4 * L.FULL_FLY_CAP);
  assert.equal(L.FULL_J_LEN, undefined, 'FULL_J_LEN should be gone from the layout');
  const w = load(WASM);
  assert.equal(w.full.w.length, 4 * L.FULL_FLY_CAP);
  assert.equal(w.full.j, undefined, 'the integer block should not be allocated');
  assert.equal(w.exports.fb_fly.length, 8, `fb_fly takes ${w.exports.fb_fly.length} args, want 8 (x,w pairs + 4 own)`);
  // The kernel itself still matches the JS reference bit for bit through the new offsets.
  const N = 4;
  for (let i = 0; i < N; i++) { w.fly.x[i] = 100 + i; w.fly.z[i] = -50 + i * 3; w.fly.vx[i] = 12.5 - i; w.fly.vz[i] = -7.25 + i; }
  const want = [];
  for (let i = 0; i < N; i++) {
    let px = fr(w.fly.x[i]), pz = fr(w.fly.z[i]);
    const ax = fr(w.fly.vx[i]), az = fr(w.fly.vz[i]), h = fr(1 / 60);
    for (let s = 0; s < 3; s++) for (let k = 0; k < 2; k++) { px = fr(px + fr(ax * h)); pz = fr(pz + fr(az * h)); }
    want.push([px, pz]);
  }
  w.fly.run(N, 3, 2, 1 / 60);
  for (let i = 0; i < N; i++) assert.deepEqual([w.fly.x[i], w.fly.z[i]], want[i], `fly row ${i}`);
});

test('maths doors are gone: no mx_* exports', () => {
  const w = load(WASM);
  for (const name of ['mx_cos', 'mx_sin', 'mx_atan2', 'mx_hypot']) assert.equal(w.exports[name], undefined, `${name} still exported`);
});

test('lightTable passes end in regrid and run() steps clean', async () => {
  const world = await preloadBattleCore(compiled(WASM));
  const table = createLightTable({ kinds: { rows: [] }, seed: 1 });
  assert.deepEqual(table.passes, ['grid', 'think', 'attack', 'zones', 'collide', 'move', 'shots', 'status', 'reap', 'regrid']);
  world.f[L.F_DT] = 1 / 60;
  table.run();
  table.run();
});
