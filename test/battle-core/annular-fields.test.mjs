// Ring-shaped fields on the light table, against what a full hull feels from the same field. The rows go through
// the game's own _writeZones, because rows made by hand here are how the ring law was once wrong unseen.
// Belongs at test/battle-core/annular-fields.test.mjs; its imports are relative to that folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WASM, load, rng, settings, testKinds, L } from './host.mjs';
import { battle, zoneOf } from '../../src/systems/battle.js';
import { fieldContainsPoint, normalizeField, sampleFieldAcceleration } from '../../src/core/fields/fieldKernel.js';
import { VESTA_ORE_WINNOW, WEATHER_VOLUMES } from '../../src/data/environmentalMachinery.js';
import { FIELD_DEFS } from '../../src/data/fields.js';
import { LAGRANGE_PLANET } from '../../src/data/lagrangeLevel.js';
import { PLANET_SITE } from '../../src/data/planets.js';
import { SWARM_FORTIFY_DEVICES } from '../../src/data/swarmFortify.js';

const w = load(WASM), DT = Math.fround(1 / 60), PILOT = 7;
const MASSES = [2.4, 12, 16, 60, 420];
const KIND = 20;

const ring = (spec) => normalizeField({ kind: 'well', id: 'ring', ...spec, center: spec.at || { x: 40, z: -25 } });
const BEACON = SWARM_FORTIFY_DEVICES.gravity_beacon.field;
const RINGS = {
  'Gravity Beacon': ring(BEACON),
  'Lagrange planet': ring({ ...LAGRANGE_PLANET, radius: LAGRANGE_PLANET.fieldRadius, falloff: 1.2 }),
  'Tethys planet': ring(PLANET_SITE.field),
  'ore winnow': ring(VESTA_ORE_WINNOW.fields.find((field) => field.kind === 'well')),
  'radiation belt': ring(WEATHER_VOLUMES.find((volume) => volume.role === 'radiation_belt').field),
  'hard inner edge': ring({ radius: 300, innerRadius: 100, strength: 200, falloff: 1.5, damping: 2 }),
  'ring that pushes': ring({ kind: 'repulsor', radius: 300, innerRadius: 90, innerSoft: 60, strength: 200, falloff: 1.3, damping: 1 }),
};

function reset() {
  w.call.reset(1); testKinds(w); settings(w); w.z.fill(0);
  MASSES.forEach((mass, j) => {
    const at = (KIND + j) * L.K_W;
    w.k.fill(0, at, at + L.K_W);
    Object.assign(w.k, { [at + L.K_MASS]: mass, [at + L.K_RADIUS]: 8, [at + L.K_SPEED]: 5000, [at + L.K_HULL]: 1e6 });
  });
  w.f[L.F_DT] = DT; w.f[L.F_GX] = w.f[L.F_GZ] = -L.CELL * w.caps.cols / 2;
  w.f[L.F_MINX] = w.f[L.F_MAXX] = 0; w.h[L.H_ON] = 0;
}

/** The fields as the battle system writes them this step. */
function write(...fields) {
  const self = { _kinds: { broodFirst: 0 }, _areasLost: 0, helpers: {}, registry: { get: () => ({ kernelList: () => fields }) } };
  battle._writeZones.call(self, { world: w, F: w.f, origin: { x: 0, z: 0 } }, { playerId: PILOT, simTime: 0 });
  return w.h[L.H_ZN];
}
const column = (name, row = 0) => w.z[row * L.Z_W + L[`Z_${name}`]];

const CLASSES = [
  // The velocity term is for craft only, as in core/fields/fieldStepAccelerator.js (velSample).
  { cls: L.ENEMY, profile: (b) => ({ mass: b.mass, type: 'drone', team: 1, fieldResponseMult: 1, id: null, dynamic: true }), drag: true },
  { cls: L.PICKUP, profile: (b) => ({ mass: b.mass, type: 'pickup' }), drag: false },
  { cls: L.PIECE, profile: (b) => ({ mass: b.mass, type: 'wreck', radius: b.radius }), drag: false },
];

test('the core and its layout know a ring', () => {
  assert.equal(L.SHAPE_RING, 5, 'rebuild the battle core: node scripts/engine/build-battle.mjs');
  assert.equal(L.Z_W, 19, 'a ring needs no column of its own');
});

for (const [name, field] of Object.entries(RINGS)) {
  test(`${name}: a light body feels what a full hull feels, in the hole, the soft edge, the ring and past the rim`, () => {
    const { radius: R, innerRadius: hole, innerSoft: soft, center } = field;
    const radii = [0, 0.3, 0.7, 0.999].map((k) => hole * k)
      .concat([0.02, 0.3, 0.6, 1].map((k) => hole + Math.max(soft * k, 0.5)))
      .concat([0.4, 0.8, 0.97].map((k) => hole + soft + (R - hole - soft) * k), R * 1.01);
    reset();
    assert.equal(write(field), 1);
    const random = rng(name.length * 977), bodies = [];
    for (const r of radii) for (const kind of CLASSES) MASSES.forEach((mass, j) => {
      const a = random() * 6.2832, still = j === 0;
      const s = w.call.spawn(KIND + j, kind.cls, center.x + Math.cos(a) * r, center.z + Math.sin(a) * r,
        still ? 0 : random() * 160 - 80, still ? 0 : random() * 160 - 80, 1, 0);
      w.body.RAD[s] = 3 + random() * 20;
      bodies.push({ s, r, kind, mass, radius: w.body.RAD[s], x: w.body.X[s], z: w.body.Z[s], vx: w.body.VX[s], vz: w.body.VZ[s] });
    });
    w.call.grid(); w.call.zones(); w.h[L.H_EN] = 0;

    let empty = 0, pushed = 0, strongest = 0;
    for (const b of bodies) {
      const where = `${name} r ${b.r.toFixed(2)} class ${b.kind.cls} mass ${b.mass}`;
      // The force pass asks fieldContainsPoint first, so a hull in the hole never reaches the kernel's sample.
      if (!fieldContainsPoint(field, b.x, b.z)) {
        empty++;
        assert.deepEqual([w.body.VX[b.s], w.body.VZ[b.s]], [b.vx, b.vz], `${where}: untouched`);
        continue;
      }
      const want = sampleFieldAcceleration(b, b.kind.drag ? { x: b.vx, z: b.vz } : null, [field], 0, b.kind.profile(b));
      const got = [(w.body.VX[b.s] - b.vx) / DT, (w.body.VZ[b.s] - b.vz) / DT];
      // z1_pow reads the exponent to 1/256: under 0.0015 of the falloff for the exponents here, at the most coupling.
      const limit = 0.02 + 0.0015 * 1.25 * (field.strength + field.damping * Math.hypot(b.vx, b.vz));
      const off = Math.hypot(got[0] - want.ax, got[1] - want.az);
      assert.ok(off <= limit, `${where}: ${got} want ${want.ax},${want.az}, off by ${off.toFixed(4)} of ${limit.toFixed(4)}`);
      pushed++; strongest = Math.max(strongest, Math.hypot(want.ax, want.az));
    }
    // Four radii in the hole and one past the rim. The rest are in the ring, and the ring is not weak.
    assert.equal(empty, 5 * CLASSES.length * MASSES.length);
    assert.equal(pushed, 7 * CLASSES.length * MASSES.length);
    assert.ok(strongest > 15, `${name} pushes at most ${strongest}`);
  });
}

test('a ring with no strength yet has no row, as the kernel gives it no drag', () => {
  const field = ring({ ...BEACON, strength: 0 });
  assert.equal(zoneOf(field), null);
  reset();
  assert.equal(write(field), 0);
});

test('the pilot\'s own ring holds and claims ships in the ring, and nothing in the hole', () => {
  const field = ring({ at: { x: 0, z: 0 }, ownerId: PILOT, radius: 200, innerRadius: 100, innerSoft: 50, strength: 100, falloff: 1, damping: 0 });
  reset();
  write(field);
  // At 125 the gate is half open, at 150 it is open, at 190 the hold is nearly gone.
  const ships = [[50, 1], [125, 0.625], [150, 0.5], [190, 0.9]].map(([r, free]) => {
    const s = w.call.spawn(KIND, L.ENEMY, r, 0, 0, 0, 1, 0);
    w.body.AX[s] = 96; w.body.AZ[s] = 12; w.body.CREDIT[s] = 0;
    return { s, r, free };
  });
  w.call.grid(); w.call.zones();
  for (const { s, r, free } of ships) {
    assert.ok(Math.abs(w.body.AX[s] - 96 * free) < 0.01 && Math.abs(w.body.AZ[s] - 12 * free) < 0.01,
      `at ${r} it keeps ${w.body.AX[s]}, ${w.body.AZ[s]} of 96, 12`);
    assert.equal(w.body.CREDIT[s], r > 100 ? 5 : 0, `claimed at ${r}`);
  }
  const told = Array.from({ length: w.f[L.F_TOLDN] }, (_, n) => w.f[L.F_TOLD + n * L.TOLD_W + 1]);
  assert.deepEqual(told.sort((a, b) => a - b), ships.slice(1).map(({ s }) => s).sort((a, b) => a - b));
});

test('a disc and a cone keep the rows they had', () => {
  const well = normalizeField({ ...FIELD_DEFS.well, id: 'a', center: { x: 0, z: 0 } });
  const cone = normalizeField({ ...FIELD_DEFS.cone, id: 'b', center: { x: 0, z: 0 }, dir: { x: 0, z: 1 } });
  reset();
  assert.equal(write(well, cone), 2);
  const row = (n) => Object.fromEntries(['PULL', 'FALL', 'POW', 'DAMP', 'SHAPE', 'HALF', 'SOFT', 'CONEX', 'CONEZ', 'CONEC'].map((c) => [c, column(c, n)]));
  const half = cone.halfAngleRad, f = Math.fround;
  assert.deepEqual(row(0), { PULL: f(well.strength), FALL: 0, POW: f(well.falloff), DAMP: f(well.damping), SHAPE: 0, HALF: 0, SOFT: 0, CONEX: 0, CONEZ: 0, CONEC: 0 });
  assert.deepEqual(row(1), { PULL: f(-cone.strength), FALL: 0, POW: f(cone.falloff), DAMP: 0, SHAPE: 0, HALF: 0,
    SOFT: f(Math.cos(half) - Math.cos(half + cone.edgeSoftRad)), CONEX: 0, CONEZ: 1, CONEC: f(Math.cos(half)) });
});
