// The way round walls (engine/battle/route.blood): nobody is left pressing against a wall with the pilot behind it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { open, room, player, spawn, step, enemies, L } from './sim.mjs';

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
