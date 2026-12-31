// The way round walls (engine/battle/route.blood): nobody is left pressing against a wall with the pilot behind it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { open, room, player, spawn, step, enemies, kindRow, walls, L } from './sim.mjs';
import { battle } from '../../src/systems/battle.js';

/** A fixed wall box: centre, half sizes, turn. */
function wall(w, x, z, hx, hz, turn = 0) {
  const i = w.h[L.H_ON]++, o = w.out;
  o.O_X[i] = x; o.O_Z[i] = z; o.O_VX[i] = o.O_VZ[i] = 0; o.O_R[i] = Math.hypot(hx, hz); o.O_INVM[i] = 0; o.O_KIND[i] = 4;
  o.O_TEAM[i] = 0; o.O_HX[i] = hx; o.O_HZ[i] = hz; o.O_COS[i] = Math.cos(turn); o.O_SIN[i] = Math.sin(turn);
  o.O_CREDIT[i] = o.O_RAM[i] = o.O_PLOUGH[i] = o.O_PLOUGHHULL[i] = o.O_Y[i] = o.O_BEAM[i] = 0;
}
const build = async (at, seed = 3) => { const w = room(await open(), { at, seed }); w.h[L.H_ON] = 1; return w; };
const nearest = (w, at) => enemies(w).map((i) => Math.hypot(w.body.X[i] - at[0], w.body.Z[i] - at[1]));
function chase(w, at, seconds) { for (let s = 0; s < seconds * 60; s++) { player(w, ...at); step(w); } return nearest(w, at); }
function crowdAt(w, x, z, count = 24) { for (let i = 0; i < count; i++) spawn(w, x + (i % 6) * 26, z + Math.floor(i / 6) * 26); }

function rock(w, x, z, radius, mass) {
  const i = w.h[L.H_ON]++, o = w.out;
  o.O_X[i] = x; o.O_Z[i] = z; o.O_R[i] = radius;
  o.O_KIND[i] = 3; o.O_BEAM[i] = 1; o.O_INVM[i] = 1 / mass;
  return i;
}

test('a Wasp in the Foundry rock stack gets clear and can hit the pilot', async () => {
  const kinds = battle.kinds(), wasp = kinds.rows[kinds.indexOf('wasp_swarmer', true)];
  // Seed 73311, R2. Two openings along the grid. Both flanks are
  // physically open to a 24 WU hull, too tight for two steering margins.
  const at = [-172, 203];
  for (const [x, z, seed, serial] of [[-360, 314, .981, 75], [-356, 338, .861, 82], [-355, 378, .845, 13]]) {
    const w = await build(at, 73311);
    walls(w, 2200);
    wall(w, 1200, -800, 10, 120);
    for (const rx of [-308, -384, -460]) for (const rz of [270, 346, 422]) {
      rock(w, rx, rz, rx === -384 ? 13 : 34, rx === -384 ? 720 : 1560);
    }
    kindRow(w, 1, { ...wasp, PATTERN: L.P_GUN });
    const i = spawn(w, x, z);
    w.mark.SERIAL[i] = serial;
    w.body.SEED[i] = seed;
    w.body.COOL[i] = wasp.COOLDOWN * .65 * seed;
    let hit = false;
    for (let tick = 0; tick < 12 * 60 && !hit; tick++) {
      player(w, ...at);
      hit = step(w).some(e => e[0] === L.E_SHOTHIT && e[5] === 0);
    }
    assert.ok(hit, `Wasp ${serial} stayed behind the rocks`);
    assert.equal(w.mark.CLASS[i], L.ENEMY);
  }
});

test('a stone moved or thrown out of a lane gives it back on the next decision', async () => {
  async function vector({ move = false, lift = false, loose = false, open = false, fast = false } = {}) {
    const w = await build([0, 0]);
    if (!open) walls(w, 2200);
    wall(w, 1200, -800, 10, 120);
    const j = rock(w, 135, 0, 48, 1560);
    if (loose) w.out.O_BEAM[j] = 0;
    if (fast) w.out.O_VZ[j] = 110;
    const i = spawn(w, 260, 0);
    for (let n = 0; n < 24; n++) { w.call.begin(); w.call.grid(); }
    if (move) w.out.O_Z[j] += 500;
    if (lift) w.out.O_VZ[j] = 110;
    w.call.think();
    return [w.body.AX[i], w.body.AZ[i]];
  }
  assert.deepEqual(await vector({ move: true }), await vector({ move: true, loose: true }));
  assert.deepEqual(await vector({ lift: true }), await vector({ fast: true, loose: true }));
  assert.deepEqual(await vector({ open: true }), await vector({ open: true, loose: true }));
  assert.notDeepEqual(await vector(), await vector({ loose: true }), 'a parked stone participates in the room route');
});

test('a crowd behind a long wall comes round its far end', async () => {
  const at = [0, 0], w = await build(at);
  wall(w, 300, -500, 8, 900);              // thin, open only past z = 400
  crowdAt(w, 420, -300);
  const d = chase(w, at, 25);
  assert.equal(d.length, 24);
  assert.ok(d.every((v) => v < 300), `left behind: ${d.filter((v) => v >= 300).map(Math.round)}`);
});

test('turning the same wall end for end preserves the steering at its corner', async () => {
  async function corner(cos) {
    const w = await build([0, 0]);
    wall(w, 300, -500, 8, 900);
    w.out.O_COS[1] = cos;
    const i = spawn(w, 345, 415);
    // Finish the incremental route map without moving the ship away from its corner.
    for (let n = 0; n < 20; n++) { w.call.begin(); w.call.grid(); }
    w.call.think();
    return [w.body.AX[i], w.body.AZ[i]];
  }
  const turn = await corner(1);
  assert.deepEqual(await corner(-1), turn);
  assert.ok(turn[0] < 0 && turn[1] > 0, 'go around the free end');
});

test('a narrow passage beam lying between two rows of cells still sends ships around its end', async () => {
  const at = [0, 0], w = await build(at);
  wall(w, 6 * L.CELL, -500, 900, 0, Math.PI / 2);
  w.out.O_ROUND[1] = 8;
  w.out.O_R[1] = 908;
  crowdAt(w, 420, -300);
  const d = chase(w, at, 25);
  assert.equal(d.length, 24);
  assert.ok(d.every(v => v < 300), `stranded: ${d.filter(v => v >= 300).length}`);
});

test('a crowd shut in a yard leaves by the one gate, which faces away from the pilot', async () => {
  const at = [0, 0], w = await build(at);
  wall(w, 400, 0, 10, 300); wall(w, 700, -300, 300, 10); wall(w, 700, 300, 300, 10);
  wall(w, 1000, -190, 10, 110); wall(w, 1000, 190, 10, 110);   // the gate is 160 wide, on the far side
  crowdAt(w, 480, -60);
  const d = chase(w, at, 40);
  assert.ok(d.every((v) => v < 320), `left behind: ${d.filter((v) => v >= 320).map(Math.round)}`);
});

test('a thin slanting wall leaks nowhere, and a pilot pressed to its other side is still found', async () => {
  const turn = Math.PI / 5, at = [-14 * Math.cos(turn), -14 * Math.sin(turn)], w = await build(at);
  wall(w, 0, 0, 3, 600, turn);
  crowdAt(w, 150, 60);
  const d = chase(w, at, 25);
  assert.ok(d.every((v) => v < 300), `left behind: ${d.filter((v) => v >= 300).map(Math.round)}`);
});

test('with a wall in the world but not in the way, and with none, the crowd flies exactly the same', async () => {
  const fly = async (far) => {
    const at = [0, 0], w = await build(at);
    if (far) wall(w, -1500, 0, 10, 100);
    crowdAt(w, 500, 100);
    chase(w, at, 6);
    return enemies(w).map((i) => [w.body.X[i], w.body.Z[i]]);
  };
  assert.deepEqual(await fly(true), await fly(false));
});

test('a sealed box is no trouble: they wait at the wall and nothing breaks', async () => {
  const at = [0, 0], w = await build(at);
  for (const s of [-1, 1]) { wall(w, s * 200, 0, 10, 210); wall(w, 0, s * 200, 210, 10); }
  crowdAt(w, 400, 0);
  const d = chase(w, at, 5);
  assert.ok(d.every((v) => Number.isFinite(v) && v < 900));
  let shut = 0, map = w.g.length - 4 * w.caps.cols * w.caps.cols;
  for (let i = 0; i < 2 * w.caps.cols * w.caps.cols; i++) if (w.g[map + i] === 1073741824) shut++;
  assert.ok(shut > 0);
});
