// bt_zones against the game's own force law: core/fields/fieldKernel.js in the worktree (read only).
import { load, rng, settings, zone, testKinds, L } from './host.mjs';
const { sampleFieldAcceleration, normalizeField } = await import('../../src/core/fields/fieldKernel.js');
const { FIELD_DEFS } = await import('../../src/data/fields.js');

const wasm = process.argv[2] || new URL('../../src/core/battle/battle.wasm', import.meta.url);
const w = load(wasm); const DT = Math.fround(1 / 60);
const MASSES = [2.4, 4, 8, 12, 16, 26, 60, 160, 420, 2400];
function reset() {
  w.call.reset(1); testKinds(w); settings(w); w.z.fill(0);
  // Kinds 20.. : one per mass, no drag, a top speed nothing here reaches, a hull nothing here empties.
  MASSES.forEach((mass, j) => { const at = (20 + j) * L.K_W; w.k.fill(0, at, at + L.K_W); w.k[at + L.K_MASS] = mass; w.k[at + L.K_RADIUS] = 8; w.k[at + L.K_SPEED] = 5000; w.k[at + L.K_HULL] = 1e6; });
  w.f[L.F_DT] = DT; w.f[L.F_GX] = w.f[L.F_GZ] = -L.CELL * w.caps.cols / 2; w.f[L.F_MINX] = w.f[L.F_MAXX] = 0; w.h[L.H_ON] = 0;
}
/** A kernel field and the zone row that stands for it. */
function make(kind, def, x, z, dir = { x: 1, z: 0 }) {
  const field = normalizeField({ ...def, id: `f${Math.random()}`, center: { x, z }, dir });
  const row = { X: x, Z: z, R: field.radius, POW: field.falloff, DAMP: field.damping };
  if (field.kind === 'well') row.PULL = field.strength;
  if (field.kind === 'repulsor') row.PULL = -field.strength;
  if (field.kind === 'curl') { row.SWIRL = field.strength; row.POW = 1; row.DAMP = 0; }
  if (field.kind === 'cone') { const h = field.halfAngleRad, s = field.edgeSoftRad; Object.assign(row, { PULL: -field.strength, CONEX: field.dir.x, CONEZ: field.dir.z, CONEC: Math.cos(h), SOFT: Math.cos(h) - Math.cos(h + s), DAMP: 0 }); }
  // Sheets, lanes and planes: a shape, an axis and a half width.
  const axis = { CONEX: field.dir.x, CONEZ: field.dir.z, HALF: field.halfWidth, DAMP: 0 };
  if (field.kind === 'sheet') Object.assign(row, axis, { SHAPE: L.SHAPE_SHEET, PULL: field.strength });
  if (field.kind === 'lane') Object.assign(row, axis, { SHAPE: L.SHAPE_LANE, PULL: field.strength });
  if (field.kind === 'plane') Object.assign(row, axis, { SHAPE: L.SHAPE_PLANE, DAMP: field.damping });
  return { field, row };
}
const CURL = { kind: 'curl', radius: 200, strength: 220 };
const profileOf = (b) => b.cls === L.ENEMY ? { mass: b.mass, type: 'drone', team: 'brood', fieldResponseMult: 1, id: null }
  : b.cls === L.PICKUP ? { mass: b.mass, type: 'pickup' } : { mass: b.mass, type: 'wreck', radius: b.radius };

let cases = 0, fail = 0;
function single(name, pick, rounds, limit, classes = [L.ENEMY]) {
  const R = rng(name.length * 977 + rounds); let worst = 0, sum = 0, n = 0, biggest = 0, capped = 0;
  for (let round = 0; round < rounds; round++) {
    reset(); const fields = pick(R, round); fields.forEach((f, i) => zone(w, i, f.row)); w.h[L.H_ZN] = fields.length;
    const bodies = [];
    for (let i = 0; i < 100; i++) {
      const j = Math.floor(R() * MASSES.length), cls = classes[i % classes.length], radius = 3 + R() * 20;
      const f = fields[Math.floor(R() * fields.length)].field, a = R() * 6.2832, d = Math.sqrt(R()) * f.radius * 1.1;
      const s = w.call.spawn(20 + j, cls, f.center.x + Math.cos(a) * d, f.center.z + Math.sin(a) * d, R() * 160 - 80, R() * 160 - 80, 1, 0);
      w.body.RAD[s] = radius;
      bodies.push({ s, cls, mass: MASSES[j], radius: w.body.RAD[s], x: w.body.X[s], z: w.body.Z[s], vx: w.body.VX[s], vz: w.body.VZ[s] });
    }
    w.call.grid(); w.call.zones(); w.h[L.H_EN] = 0;
    for (const b of bodies) {
      // The kernel reads the zone numbers as f32 too, so only the law differs.
      const got = [(w.body.VX[b.s] - b.vx) / DT, (w.body.VZ[b.s] - b.vz) / DT];
      // The game gives the velocity term to craft only (core/fields/fieldStepAccelerator.js, velSample): loose
      // wrecks, mines, rocks and pickups keep the positional pull. An enemy row is a drone.
      const want = sampleFieldAcceleration({ x: b.x, z: b.z }, b.cls === L.ENEMY ? { x: b.vx, z: b.vz } : null, fields.map((f) => f.field), 0, profileOf(b));
      const d = Math.hypot(got[0] - want.ax, got[1] - want.az);
      cases++; n++; sum += d; worst = Math.max(worst, d); biggest = Math.max(biggest, Math.hypot(want.ax, want.az));
      if (Math.hypot(want.ax, want.az) > 819.9) capped++;
      if (d > limit) fail++;
    }
  }
  console.log(`${name.padEnd(34)} ${String(n).padStart(6)} bodies  mean ${(sum / n).toFixed(4)}  worst ${worst.toFixed(4)}  (largest accel ${biggest.toFixed(0)}, at cap ${capped})  limit ${limit}`);
}
const at = (R) => [R() * 600 - 300, R() * 600 - 300];
const aimed = (kind, def) => (R) => { const a = R() * 6.2832; return [make(kind, def, ...at(R), { x: Math.cos(a), z: Math.sin(a) })]; };
single('scoop sheet (collects to the line)', aimed('sheet', { kind: 'sheet', radius: 260, halfWidth: 70, strength: 400, falloff: 1.3 }), 40, 1.5);
single('lane (carries along)', aimed('lane', { kind: 'lane', radius: 300, halfWidth: 60, strength: 300 }), 40, 0.05);
single('plane (stops speed into its face)', aimed('plane', { kind: 'plane', radius: 180, strength: 1, damping: 3 }), 40, 0.5);
single('gravity well (240, damp, pow 1.6)', (R) => [make('well', FIELD_DEFS.well, ...at(R))], 50, 1.5);
single('anchor snare (185, pow 1.15)', (R) => [make('well', FIELD_DEFS.anchorSnare, ...at(R))], 20, 1.5);
single('repulsor push (300, pow 1.3)', (R) => [make('repulsor', FIELD_DEFS.repulsor, ...at(R))], 50, 1.5);
single('repulsor cone (260, 32 deg)', (R) => { const a = R() * 6.2832; return [make('cone', FIELD_DEFS.cone, ...at(R), { x: Math.cos(a), z: Math.sin(a) })]; }, 50, 8);
single('curl (sideways)', (R) => [make('curl', CURL, ...at(R))], 20, 0.05);
single('six overlapping, over the 820 cap', (R) => Array.from({ length: 6 }, (_, i) => make(i % 2 ? 'repulsor' : 'well', { ...(i % 2 ? FIELD_DEFS.repulsor : FIELD_DEFS.well), strength: 900 }, R() * 60, R() * 60)), 40, 6);
single('pieces, mines, rocks, pickups', (R) => [make('well', FIELD_DEFS.well, ...at(R))], 30, 1.5, [L.PIECE, L.MINE, L.ROCK, L.PICKUP]);

// The whole motion: a body left in the field for 4 s, zones then move, against the same Euler steps on the kernel.
for (const [name, field, start] of [['well', make('well', FIELD_DEFS.well, 0, 0), [150, 20]], ['repulsor', make('repulsor', FIELD_DEFS.repulsor, 0, 0), [25, 10]], ['cone', make('cone', FIELD_DEFS.cone, 0, 0), [30, 3]]]) {
  for (const mass of [8, 60, 420]) {
    reset(); zone(w, 0, field.row); w.h[L.H_ZN] = 1;
    const s = w.call.spawn(20 + MASSES.indexOf(mass), L.ENEMY, start[0], start[1], 0, 0, 1, 0);
    let x = start[0], z = start[1], vx = 0, vz = 0, worst = 0, top = 0;
    for (let t = 0; t < 240; t++) {
      w.call.grid(); w.call.zones(); w.call.move(); w.h[L.H_EN] = 0;
      const a = sampleFieldAcceleration({ x, z }, { x: vx, z: vz }, [field.field], 0, { mass, type: 'drone', team: 'brood', fieldResponseMult: 1, id: null });
      vx += a.ax * DT; vz += a.az * DT; x += vx * DT; z += vz * DT;
      worst = Math.max(worst, Math.hypot(w.body.X[s] - x, w.body.Z[s] - z)); top = Math.max(top, Math.hypot(vx, vz));
    }
    cases += 240; if (worst > 2) fail++;
    console.log(`4 s in the ${name.padEnd(8)} mass ${String(mass).padStart(3)}: ends ${Math.hypot(x, z).toFixed(1)} from the middle (top speed ${top.toFixed(0)}), light body never more than ${worst.toFixed(3)} units off`);
  }
}
// A hurting floor: today hull per second through the damage owner; here the same total in a few rows.
{ reset(); zone(w, 0, { X: 0, Z: 0, R: 100, HURT: 12 }); w.h[L.H_ZN] = 1;
  const s = w.call.spawn(20, L.ENEMY, 10, 0, 0, 0, 1, 0); w.h[L.H_EN] = 0; let rows = 0;
  for (let t = 0; t < 600; t++) { w.f[L.F_DT] = DT; w.call.begin(); w.call.grid(); w.call.zones(); w.drain((type) => { if (type === L.E_HURT) rows++; }); }
  const lost = 1e6 - w.body.HULL[s] + w.body.SORE[s]; if (Math.abs(lost - 120) > 0.2 || rows > 41) fail++; cases += 600;
  console.log(`hurting floor 12/s for 10 s: ${lost.toFixed(2)} hull (want 120), ${rows} E_HURT rows`); }
console.log(`${cases} cases, ${fail} over limit`);
process.exit(fail ? 1 : 0);
