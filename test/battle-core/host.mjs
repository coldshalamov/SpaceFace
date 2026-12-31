// For builders' proofs: load any built battle.wasm with the game's own loader, plus a seeded crowd.
import { readFileSync } from 'node:fs';
import { createBattleCore } from '../../src/core/battle/battleCore.js';
import * as L from '../../src/core/battle/battleLayout.js';
import { PHYSICS_ASSETS } from '../../src/core/physicsModules.js';
export { L };
// The core under test is the one the game's own table names, so tests that load it through the game use the same.
// `node scripts/engine/build-battle.mjs --dev <tests>` puts a fresh build in that table.
if (process.env.BATTLE_WASM) throw new Error('BATTLE_WASM reached only some tests; use scripts/engine/build-battle.mjs --dev <tests>');
export const WASM = new URL(PHYSICS_ASSETS.battle.source, new URL('../../', import.meta.url));
export const compiled = (file) => new WebAssembly.Module(readFileSync(file));
export const load = (file, caps) => createBattleCore(compiled(file), caps);
export const rng = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
/** Everything that can differ between two runs, as one string. */
export const digest = async (w) => { const { createHash } = await import('node:crypto'); const d = createHash('sha256');
  // Generations climb across resets on purpose, and freed rows keep stale numbers, so only live rows count.
  const n = w.caps.bodies, live = []; for (let i = 0; i < w.h[L.H_BHIGH]; i++) if (w.mark.CLASS[i]) live.push(i);
  const row = new Float64Array(L.B_COLS + L.U_COLS); d.update(new Uint32Array(live));
  for (const i of live) { for (let c = 0; c < L.B_COLS; c++) row[c] = w.b[c * n + i]; for (let c = 0; c < L.U_COLS; c++) row[L.B_COLS + c] = c === L.GEN || c === L.NEXT ? 0 : w.u[c * n + i]; d.update(new Uint8Array(row.buffer)); }
  // Shots are packed and a spent one is swapped out, so the rows past H_QN are leftovers of an earlier run.
  // A shot also carries its shooter's generation, which climbs across resets like the body's own.
  const cap = w.caps.shots, shots = w.h[L.H_QN]; for (let c = 0; c < L.Q_COLS; c++) if (c !== L.Q_SHOOTER_GEN) d.update(new Uint8Array(w.q.slice(c * cap, c * cap + shots).buffer));
  d.update(new Uint32Array([w.h[L.H_RNG], w.h[L.H_BLIVE], w.h[L.H_QN], w.h[L.H_SERIAL]])); return d.digest('hex').slice(0, 16); };
export const pct = (a, p) => [...a].sort((x, y) => x - y)[Math.floor(a.length * p)];
/** Zone and fire settings at today's numbers (spread chance and wait are this job's choice). */
export function settings(w) {
  for (const [n, v] of Object.entries({ FIELDREF: 12, FIELDMIN: 0.05, FIELDMAX: 820, ENVRADIUS: 16, ENVMIN: 0.55, ENVMAX: 1.25, PICKCOUPLE: 1.25, ZONETICK: 0.25,
    FIRESECONDS: 2, FIREHEAT: 8, FIREEDGE: 30, FIREBEAT: 0.1, FIRECHANCE: 0, FIREMINE: 0.1, FIREWAIT: 0.4, FIREASH: 6, FIRETICK: 0.5 })) w.f[L[`F_${n}`]] = v;
}
/** One zone row, dense. */
export function zone(w, i, o) {
  w.z.fill(0, i * L.Z_W, (i + 1) * L.Z_W);
  for (const [n, v] of Object.entries(o)) w.z[i * L.Z_W + L[`Z_${n}`]] = v;
}
/** Kind rows for tests only. The game fills them from its content tables. */
export function testKinds(w) {
  const row = (i, o) => { for (const [n, v] of Object.entries(o)) w.k[i * L.K_W + L[`K_${n}`]] = v; };
  const base = { HULL: 16, SPEED: 120, ACCEL: 96, TURN: 2.4, MASS: 16, RADIUS: 12, RING: 120, ORBIT: .6, GAP: 1.2, RANGE: 210, WINDUP: .6, STRIKE: .5, RECOVER: .8, COOLDOWN: 2.4,
    DAMAGE: 6, SHOTSPEED: 380, SHOTLIFE: .8, SHOTS: 3, PUSH: 40, BLAST: 0, CRASHSPEED: 90, CRASHHURT: .12, BURNS: 1, PIECES: 3, PIECEKIND: 9, MINEKIND: 10, SHOTR: 3, BOUNCE: .3, DASHSPEED: 260, DRAG: .4 };
  row(1, { ...base, PATTERN: L.P_GUN, SKIN: 1 });
  row(2, { ...base, PATTERN: L.P_RAM, SPEED: 140, STRIKE: 1, RING: 170, SKIN: 2 });
  row(3, { ...base, PATTERN: L.P_SPIT, RING: 200, BLAST: 30, SHOTS: 1, SKIN: 3 });
  row(4, { ...base, PATTERN: L.P_LATCH, RING: 10, SKIN: 4 });
  row(5, { ...base, PATTERN: L.P_SNIPE, RING: 320, RANGE: 420, WINDUP: 1.2, SHOTSPEED: 700, SHOTS: 1, DAMAGE: 20, SKIN: 5 });
  row(6, { ...base, PATTERN: L.P_MINES, RING: 220, SKIN: 6, SHOTS: 2 });
  row(7, { ...base, PATTERN: L.P_DETONATE, RING: 10, RANGE: 60, BLAST: 96, DAMAGE: 30, PUSH: 160, DASHSPEED: 90, SKIN: 7 });
  row(9, { HULL: 12, MASS: 4, RADIUS: 5, LIFE: 6, CRASHSPEED: 120, CRASHHURT: .1, BOUNCE: .5, DRAG: .15, SKIN: 9, BURNS: .5 });
  row(10, { HULL: 4, MASS: 6, RADIUS: 5, LIFE: 14, COOLDOWN: 1, BLAST: 60, DAMAGE: 24, PUSH: 140, RANGE: 40, WINDUP: .5, SKIN: 10, DRAG: 2 });
}
/** A repeatable crowd: n enemies of mixed kinds in a ring, the player at 0,0, rocks around. */
export function crowd(w, n, { seed = 7, rocks = 200, ships = 0, kinds = [1, 1, 1, 2, 3, 4, 5, 6, 7] } = {}) {
  const R = rng(seed); w.call.reset(seed); testKinds(w);
  w.out.O_HAUL.fill(0); // A reused crowd starts with independent bodies.
  w.f[L.F_DT] = 1 / 60; w.f[L.F_GX] = w.f[L.F_GZ] = -L.CELL * w.caps.cols / 2; w.f[L.F_HUNT] = 1; w.f[L.F_AIMR] = 12;
  w.f[L.F_BOWL] = 26; w.f[L.F_TUMBLE] = 1.2; w.f[L.F_SHOVE] = 46; w.f[L.F_SPREAD] = 140; w.f[L.F_UNCAUSED] = 0; w.f[L.F_UNCAUSEDMAX] = .15; w.f[L.F_BLEED] = 420;
  w.f[L.F_MINX] = -2600; w.f[L.F_MAXX] = 2600; w.f[L.F_MINZ] = -2000; w.f[L.F_MAXZ] = 2000;
  settings(w);
  let m = 0; const out = (x, z, r, invm, kind, team) => { w.out.O_X[m] = x; w.out.O_Z[m] = z; w.out.O_R[m] = r; w.out.O_INVM[m] = invm; w.out.O_KIND[m] = kind; w.out.O_TEAM[m] = team; w.out.O_RAM[m] = 1; m++; };
  out(0, 0, 12, 1 / 40, 1, 0); w.out.O_RAM[0] = 0; // the pilot cruises; a test that rams sets this
  for (let i = 0; i < ships; i++) out(R() * 1200 - 600, R() * 1200 - 600, 18, 1 / 60, 2, 1);
  for (let i = 0; i < rocks; i++) { const a = R() * 6.283, d = 160 + R() * 1700; out(Math.cos(a) * d, Math.sin(a) * d, 8 + R() * 40, R() < .5 ? 0 : 1 / 200, R() < .5 ? 4 : 3, 0); }
  w.h[L.H_ON] = m;
  for (let i = 0; i < n; i++) { const a = R() * 6.283, d = 260 + R() * 900; w.call.spawn(kinds[i % kinds.length], L.ENEMY, Math.cos(a) * d, Math.sin(a) * d, 0, 0, 1, 0); }
  return w;
}

/** The whole step in the agreed order, one pass at a time so each can be timed. */
export const STEP = ['begin', 'grid', 'think', 'attack', 'zones', 'collide', 'move', 'shots', 'status', 'reap', 'regrid', 'publish'];
export function step(w, spent, visit = () => {}) {
  for (const name of STEP) { const t = performance.now(); w.call[name](); if (spent) spent[name] = (spent[name] || 0) + performance.now() - t; }
  return w.drain(visit);
}
