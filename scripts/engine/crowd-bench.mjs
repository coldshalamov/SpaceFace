// Synthetic worst fight (ENGINE_PLAN Phase 0): 60 moving ships, 300 rocks, 2,000 bullets alive,
// respawned as they expire/hit. Times only the core step (prevPos snapshot + integrate + grid +
// bullet sweep with the production limit/hit arithmetic) over the universal transform columns.
import { loadCrowdCore, FLAG_LIMITED } from '../../src/core/crowdCore/loader.js';

const STEPS = 600, WARM = 60, DT = 1 / 60, TARGET_BULLETS = 2000;
const core = await loadCrowdCore({ maxXf: 4096, maxShips: 64, maxRocks: 512, maxBullets: 2048, maxPickups: 16, maxHits: 4096,
  maxCellEntries: 32768, originX: -2000, originZ: -2000, cell: 100, cols: 40, rows: 40 });
const mem0 = core.memoryBytes();
const X = core.transformColumns();
let a = 12345;
const rnd = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const f = (lo, hi) => lo + rnd() * (hi - lo);
const shipXf = [];
for (let i = 0; i < 60; i++) {
  const s = core.xfAlloc(100 + i); shipXf.push(s);
  X.pos.x[s] = f(-1500, 1500); X.pos.z[s] = f(-1500, 1500); X.vel.x[s] = f(-200, 200); X.vel.z[s] = f(-200, 200);
  core.addShip(s, f(12, 35), 1, 0xff);
}
for (let i = 0; i < 300; i++) {
  const s = core.xfAlloc(1000 + i);
  X.pos.x[s] = f(-1900, 1900); X.pos.z[s] = f(-1900, 1900); X.vel.x[s] = f(-20, 20); X.vel.z[s] = f(-20, 20);
  core.addRock(s, f(8, 70), 2, 0xff);
}
let nextId = 5000;
const bulletXf = [];
function topUp() {
  // dead bullets: free their transform slots (their rows already left the table)
  for (let i = 0; i < core.count(5); i++) core.xfFree(core.deaths.xf[i]);
  while (core.count(2) < TARGET_BULLETS) {
    const sh = (rnd() * 60) | 0, ang = rnd() * 6.283185307179586, sp = f(700, 1100);
    const o = shipXf[sh], s = core.xfAlloc(nextId++);
    const px = X.pos.x[o], pz = X.pos.z[o];
    X.pos.x[s] = px; X.pos.z[s] = pz; X.vel.x[s] = Math.cos(ang) * sp; X.vel.z[s] = Math.sin(ang) * sp;
    core.addBullet(s, 100 + sh, 2, f(1.0, 2.5), FLAG_LIMITED, 8, 0xff, px, pz, 1200);
  }
}
const times = [], totals = []; let hits = 0;
for (let i = 0; i < WARM + STEPS; i++) {
  const t0 = performance.now();
  topUp();
  const t1 = performance.now();
  hits += core.step(DT);
  const t2 = performance.now();
  for (let k = 0; k < 60; k++) { const s = shipXf[k]; if (Math.abs(X.pos.x[s]) > 1900) X.vel.x[s] = -X.vel.x[s]; if (Math.abs(X.pos.z[s]) > 1900) X.vel.z[s] = -X.vel.z[s]; }
  if (i >= WARM) { times.push(t2 - t1); totals.push(t2 - t0); }
}
const pct = (arr, p) => { const s = [...arr].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
console.log(`crowd-core bench: ${STEPS} steps (+${WARM} warm), ${core.count(0)} ships, ${core.count(1)} rocks, ${core.count(2)} bullets alive, ${hits} hits, memory ${core.memoryBytes() === mem0 ? 'fixed' : 'GREW'}`);
console.log(`core step   p50 ${pct(times, 0.5).toFixed(3)} ms   p95 ${pct(times, 0.95).toFixed(3)} ms   max ${Math.max(...times).toFixed(3)} ms`);
console.log(`with spawns p50 ${pct(totals, 0.5).toFixed(3)} ms   p95 ${pct(totals, 0.95).toFixed(3)} ms`);
console.log(`target p95 <= 1.5 ms: ${pct(times, 0.95) <= 1.5 ? 'MET' : 'MISSED'}`);
