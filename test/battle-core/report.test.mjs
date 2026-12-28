// What bt_zones tells of the pilot's wells and repulsors, against the law: each field sampled alone by
// core/fields/fieldKernel.js over every Brood row, which battle.js did in JavaScript until it was told.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, rng, settings, zone, testKinds, L } from './host.mjs';
import { zoneOf } from '../../src/systems/battle.js';
import { normalizeField, sampleFieldAcceleration } from '../../src/core/fields/fieldKernel.js';
import { FIELD_DEFS } from '../../src/data/fields.js';

const w = load(new URL('../../src/core/battle/battle.wasm', import.meta.url));
const BROOD = 30;
const MASSES = [2.4, 12, 26, 160, 2400];
const body = (mass) => ({ mass, type: 'drone', team: 1, fieldResponseMult: 1, id: null, dynamic: true });

test('every push told is the field alone, for Brood rows it pushes and no others', () => {
  const R = rng(5);
  let pairs = 0, capped = 0;
  for (let scene = 0; scene < 200; scene++) {
    w.call.reset(1); testKinds(w); settings(w); w.z.fill(0);
    MASSES.forEach((mass, j) => {
      for (const kind of [1 + j, BROOD + j]) {
        const at = kind * L.K_W;
        w.k.fill(0, at, at + L.K_W);
        Object.assign(w.k, { [at + L.K_MASS]: mass, [at + L.K_RADIUS]: 8, [at + L.K_SPEED]: 5000, [at + L.K_HULL]: 1e6 });
      }
    });
    w.f[L.F_DT] = 1 / 60; w.f[L.F_GX] = w.f[L.F_GZ] = -L.CELL * w.caps.cols / 2;
    w.f[L.F_MINX] = w.f[L.F_MAXX] = 0; w.f[L.F_REPORTKIND] = BROOD; w.h[L.H_ON] = 0;
    // Up to four wells and repulsors piled on one another, so their sum passes the cap, and one that reports nothing.
    const fields = Array.from({ length: 1 + (scene % 4) }, (_, n) => {
      const def = R() < 0.5 ? FIELD_DEFS.well : FIELD_DEFS.repulsor;
      return normalizeField({ ...def, id: `f${n}`, strength: def.strength * (scene % 5 === 0 ? 6 : 1),
        center: { x: Math.fround(R() * 80 - 40), z: Math.fround(R() * 80 - 40) } });
    });
    const silent = normalizeField({ ...FIELD_DEFS.well, id: 'other', center: { x: 0, z: 0 } });
    [...fields, silent].forEach((field, n) => zone(w, n, { ...zoneRow(field), REPORT: field === silent ? 0 : 1 }));
    w.h[L.H_ZN] = fields.length + 1;
    const rows = [];
    for (let n = 0; n < 120; n++) {
      const j = (R() * MASSES.length) | 0, brood = n % 3 !== 0;
      const centre = n === 1 ? fields[0].center : null; // one body dead on a centre
      const i = w.call.spawn((brood ? BROOD : 1) + j, L.ENEMY, centre?.x ?? R() * 600 - 300, centre?.z ?? R() * 600 - 300,
        R() * 160 - 80, R() * 160 - 80, 1, 0);
      if (n % 17 === 2) w.mark.PHASE[i] = L.LATCHED;
      if (n % 19 === 3) w.mark.FLAGS[i] |= L.FLAG_DEAD;
      rows.push({ i, brood, x: w.body.X[i], z: w.body.Z[i], vel: { x: w.body.VX[i], z: w.body.VZ[i] },
        mass: 1 / w.body.INVM[i], pushed: n % 17 !== 2 && n % 19 !== 3 });
    }
    w.call.grid(); w.call.zones();
    const told = new Map();
    for (let n = 0; n < w.f[L.F_TOLDN]; n++) {
      const at = L.F_TOLD + n * L.TOLD_W, key = `${w.f[at]}:${w.f[at + 1]}`;
      assert.ok(!told.has(key), `told twice ${key}`);
      told.set(key, [w.f[at + 2], w.f[at + 3]]);
    }
    let expected = 0;
    for (const row of rows) {
      fields.forEach((field, z) => {
        const want = sampleFieldAcceleration(row, row.vel, [field], 0, body(row.mass));
        const got = told.get(`${z}:${row.i}`);
        const size = Math.hypot(want.ax, want.az);
        if (!row.brood || !row.pushed || size < 1e-3) {
          if (!row.brood || !row.pushed) assert.equal(got, undefined, `scene ${scene}: a row that is not pushed was told`);
          if (got) expected++;
          return;
        }
        expected++; pairs++;
        if (size > 819.9) capped++;
        assert.ok(got && Math.hypot(got[0] - want.ax, got[1] - want.az) < 0.5 + size * 0.003,
          `scene ${scene} zone ${z} row ${row.i}: ${got} want ${want.ax},${want.az}`);
      });
    }
    assert.equal(told.size, expected, `scene ${scene}: nothing told beyond the pilot's zones`);
  }
  assert.ok(pairs > 2000 && capped > 0, `thin: ${pairs} pairs, ${capped} capped`);
  console.log({ pairs, capped });
});

/** The zone numbers zoneOf gives a field, in the test host's column names. */
function zoneRow(field) {
  const z = zoneOf(field, 0);
  return { X: field.center.x, Z: field.center.z, R: field.radius, PULL: z.pull, FALL: z.fall, POW: z.pow, DAMP: z.damp };
}
