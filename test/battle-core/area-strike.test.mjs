import test from 'node:test';
import assert from 'node:assert/strict';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';
import { createLightTable } from '../../src/core/battle/lightTable.js';
import { createPackFront } from '../../src/core/battle/packFront.js';
import * as L from '../../src/core/battle/battleLayout.js';

await preloadBattleCore();
const t = createLightTable({ kinds: { rows: [] } });
const w = t.world;
const pos = { x: 50000.8125, z: -20000.5 };
function spawn(count) {
  t.reset(47);
  t.follow(pos.x, pos.z);
  w.f[L.F_GX] = w.f[L.F_GZ] = -L.CELL * w.caps.cols / 2;
  for (let j = 0; j < count; j++) {
    const x = j ? (j * 73 % 149) - 74 : 0;
    const z = j ? (j * 47 % 121) - 60 : 0;
    const i = t.spawn(1, j % 7 ? L.ENEMY : L.MINE, pos.x + x, pos.z + z, j % 17, -(j % 13));
    w.body.RAD[i] = 2 + j % 5;
    w.body.HULL[i] = w.body.HULLMAX[i] = 45;
  }
  w.call.grid();
}

test('500-body pulls and blasts each cross into Blood once', () => {
  spawn(500);
  const pack = createPackFront({ table: () => t, credited: () => true });
  const saved = w.call, calls = [];
  w.call = Object.fromEntries(Object.entries(saved).map(([name, fn]) =>
    [name, (...args) => { calls.push(name); return fn(...args); }]));
  try {
    assert.deepEqual(pack.strike({ pos, radius: 120, dv: -6, edge: 0 }), { hits: 500, killed: 0 });
    assert.deepEqual(pack.blast({ pos, radius: 120, damage: 300, dv: 10 }), { hits: 500, killed: 500 });
    assert.equal(calls.length, 2);
    assert.deepEqual(calls, ['strike', 'strike']);
  } finally { w.call = saved; }
});

test('a cone and a capped status strike retain their own selection and order', () => {
  spawn(5);
  // A nearer body behind the caster, a tie in front and a farther body.
  w.body.X.set([-9, 20, 20, 41, 0]);
  w.body.Z.set([0, 1, -1, 0, -30]);
  w.call.grid();
  const pack = createPackFront({ table: () => t, credited: () => true });
  const cone = pack.strike({ pos, radius: 60, dir: { x: 1, z: 0 }, halfAngleDeg: 10, damage: 5 });
  assert.deepEqual(cone, { hits: 3, killed: 0 });
  assert.deepEqual([...w.body.HULL.slice(0, 5)], [45, 40, 40, 40, 45]);
  const capped = pack.strike({ pos, radius: 60, maxHits: 2, statuses: [{ id: 'status_tumbling' }] });
  assert.equal(capped.hits, 2);
  assert.deepEqual([...w.body.TUMBLE.slice(0, 5)].map(Boolean), [true, true, false, false, false]);
});

test('radial strikes match the ordered per-body path, including event bytes and nested kill queries', () => {
  spawn(500);
  w.mark.FLAGS[1] |= L.FLAG_SHIELDED;
  w.mark.FLAGS[2] |= L.FLAG_DEAD;
  w.mark.PHASE[3] = L.BURIED;
  w.mark.WARD[4] = 1 << L.C_BLAST;
  w.mark.CLASS[5] = L.PIECE;
  w.mark.CLASS[6] = L.HELD;
  w.body.SHIELD[7] = 7;
  w.body.SWELL[8] = 1;
  w.body.CREDIT[9] = 1;
  // Include the exact near-side boundary and a cell mate just outside it.
  w.body.X[10] = w.body.X[11] = 80;
  w.body.Z[10] = 0;
  w.body.Z[11] = 0.01;
  w.body.RAD[10] = w.body.RAD[11] = 4;
  w.call.grid();
  const notices = [];
  const pack = createPackFront({ table: () => t, credited: id => id === 1,
    blastKill(slot, gen, center) {
      notices.push([slot, gen, center.x, center.z]);
      if (notices.length === 1) t.disc(pos.x + 50, pos.z, 40); // spends the native answer buffer
    },
  });
  const arrays = [w.h, w.u, w.b, w.e];
  const before = arrays.map(view => view.slice());
  function run(maxHits) {
    arrays.forEach((view, i) => view.set(before[i]));
    notices.length = 0;
    const common = { pos, radius: 76, maxHits };
    const results = [
      pack.strike({ ...common, ownerId: 1, dv: -0.12, edge: 0 }),
      pack.blast({ ...common, ownerId: 99, dv: 19.125, tangent: -0.62, damage: 52, fullRadius: 17.5 }),
      pack.strike({ ...common, ownerId: 1, cause: 'collision', damage: 110, dv: -15, edge: 0.3, flingS: 2 }),
    ];
    assert.ok(results[1].killed > 1 && results[1].killed === notices.length);
    return { results, notices: notices.slice(), bytes: arrays.map(view => Buffer.from(new Uint8Array(view.buffer, view.byteOffset, view.byteLength))) };
  }
  // A finite limit keeps the selection path. Here it cannot truncate or reorder even a full table.
  const old = run(w.caps.bodies), next = run(Infinity);
  assert.deepEqual(next.results, old.results);
  assert.deepEqual(next.notices, old.notices);
  for (const [i, key] of ['header', 'marks', 'bodies', 'events'].entries()) {
    assert.ok(next.bytes[i].equals(old.bytes[i]), `${key} differ`);
  }
});
