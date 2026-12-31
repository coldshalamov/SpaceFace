import test from 'node:test';
import assert from 'node:assert/strict';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';
import { createLightTable } from '../../src/core/battle/lightTable.js';
import { createLightBodies } from '../../src/systems/lightBodies.js';
import { buildBroodKinds } from '../../src/data/broodKinds.js';
import * as L from '../../src/core/battle/battleLayout.js';

await preloadBattleCore();
const origin = { x: 50000.8125, z: -20000.5 };
const brood = buildBroodKinds({ first: 2 });
const kinds = { rows: [{}, {}, ...brood.rows], meta: [{}, { role: 'mass' }, ...brood.meta] };
const t = createLightTable({ kinds });
const { mark, body, caps, f, call } = t.world;
const state = { tick: 0 };
function room() {
  t.reset(225);
  t.follow(origin.x, origin.z);
  f[L.F_GX] = f[L.F_GZ] = -L.CELL * caps.cols / 2;
  return createLightBodies({ _table: t, state, kinds: () => kinds, packs: { tagAt: () => null } });
}
function add(x, z, cls = L.ENEMY, kind = 1, radius = 8) {
  const i = t.spawn(kind, cls, origin.x + x, origin.z + z);
  body.RAD[i] = radius;
  return i;
}

const id = i => 'light:' + i + ':' + mark.GEN[i];
const ids = a => a.map(row => row.id);

// Independent reference for the old full-list answer. The lock kept grid ties,
// the grab broke ties by slot, and only the grab counted a hull grazing the rim.
function reference(x, z, r, limit, grab, shipsOnly) {
  const slots = [];
  for (const i of t.disc(x, z, r)) {
    if (mark.CLASS[i] !== L.ENEMY && !(grab && mark.CLASS[i] === L.PIECE)) continue;
    if ((grab || shipsOnly) && kinds.meta[mark.KIND[i]].role === 'brood') continue;
    const d = (t.x(i) - x) ** 2 + (t.z(i) - z) ** 2;
    if (d <= (r + (grab ? body.RAD[i] : 0)) ** 2) slots.push({ d, i });
  }
  slots.sort((a, b) => a.d - b.d || (grab ? a.i - b.i : 0));
  return slots.slice(0, limit).map(a => id(a.i));
}

test('the bounded Blood picks match whole-disc order across the crowd, including Brood and moving world origins', () => {
  const rows = room();
  const classes = [L.PIECE, L.ENEMY, L.MINE, L.ENEMY, L.ENEMY];
  for (let j = 0; j < 512; j++) {
    const i = add((j * 439 % 619) - 309, (j * 41 % 461) - 230, classes[j % classes.length],
      j % 3 ? 1 : 2 + j % brood.rows.length, 2 + j % 11);
    if (j % 23 === 0) mark.FLAGS[i] |= L.FLAG_DEAD;
    else if (j % 29 === 0) mark.PHASE[i] = L.BURIED;
    else if (j % 31 === 0) t.hold(i);
  }
  call.grid();
  for (const limit of [1, 2, 8, 16, 24, 512]) {
    for (const r of [16, 110.9, 390, 900]) {
      for (const at of [origin, { x: origin.x + 35.8, z: origin.z - 125.499998 }]) {
        const { x, z } = at;
        assert.deepEqual(ids(rows.near(at, r, [], { limit })), reference(x, z, r, limit, true, false));
        for (const ships of [false, true]) {
          assert.deepEqual(ids(rows.hostiles(x, z, r, limit, ships)), reference(x, z, r, limit, false, ships));
        }
      }
    }
  }
});

test('one exact tie and one edge separate a Rope catch from a ship lock', () => {
  const rows = room();
  const right = add(20, 0), left = add(-20, 0);
  const wreck = add(0, 29, L.PIECE, 1, 9);
  const mite = add(8, 0, L.ENEMY, brood.indexOf('mite'));
  const link = add(-7, 0, L.ENEMY, brood.indexOf('tendril'));
  call.grid();
  const { x, z } = origin;
  assert.deepEqual(ids(rows.hostiles(x, z, 20, 4)), [link, mite, left, right].map(id));
  assert.deepEqual(ids(rows.hostiles(x, z, 20, 1, true)), [id(left)]);
  assert.deepEqual(ids(rows.near(origin, 20, [])), [right, left, wreck].map(id));
  assert.deepEqual(ids(rows.near(origin, 20 - 1e-8, [])), [right, left].map(id));
  const out = rows.near(origin, 20, [], { limit: 1, accept: row => row.type === 'wreck' });
  assert.deepEqual(ids(out), [id(wreck)], 'a power can pass over the nearest hulls');
  rows.hostiles(x, z, 30, 2);
  assert.equal(out[0].id, id(wreck), 'a new native query cannot mutate the previous answer');
  assert.equal(rows.under({ x: x + 19, z }), rows.record(id(right)));
});
