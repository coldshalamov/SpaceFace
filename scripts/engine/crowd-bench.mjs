// Synthetic worst fight (ENGINE_PLAN Phase 0): 60 moving ships, 300 rocks, 2,000 bullets alive,
// respawned as they expire/hit. Times only the core step (integrate + grid + bullet sweep).
import { loadCrowdCore } from '../../src/core/crowdCore/loader.js';

const STEPS = 600, WARM = 60, DT = 1 / 60, TARGET_BULLETS = 2000;
const core = await loadCrowdCore({ maxShips: 64, maxRocks: 512, maxBullets: 2048, maxHits: 4096,
  maxCellEntries: 32768, originX: -2000, originY: -2000, cell: 100, cols: 40, rows: 40 });
let a = 12345;
const rnd = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const f = (lo, hi) => lo + rnd() * (hi - lo);
for (let i = 0; i < 60; i++) core.addShip(100 + i, f(-1500, 1500), f(-1500, 1500), f(-200, 200), f(-200, 200), f(12, 35));
for (let i = 0; i < 300; i++) core.addRock(1000 + i, f(-1900, 1900), f(-1900, 1900), f(-20, 20), f(-20, 20), f(8, 70));
const S = core.ships;
function topUp() {
  while (core.count(2) < TARGET_BULLETS) {
    const s = (rnd() * 60) | 0, ang = rnd() * 6.283185307179586, sp = f(700, 1100);
    core.spawnBullet(100 + s, S.x[s], S.y[s], Math.cos(ang) * sp, Math.sin(ang) * sp, 2, f(1.0, 2.5), 0);
  }
}
const times = [], totals = []; let hits = 0;
for (let i = 0; i < WARM + STEPS; i++) {
  const t0 = performance.now();
  topUp();
  const t1 = performance.now();
  hits += core.step(DT);
  const t2 = performance.now();
  // ships bounce off the world edge (JS-side game logic stand-in)
  for (let s = 0; s < 60; s++) { if (Math.abs(S.x[s]) > 1900) S.vx[s] = -S.vx[s]; if (Math.abs(S.y[s]) > 1900) S.vy[s] = -S.vy[s]; }
  if (i >= WARM) { times.push(t2 - t1); totals.push(t2 - t0); }
}
const pct = (arr, p) => { const s = [...arr].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
console.log(`crowd-core bench: ${STEPS} steps (+${WARM} warm), ${core.count(0)} ships, ${core.count(1)} rocks, ${core.count(2)} bullets alive, ${hits} hits`);
console.log(`core step   p50 ${pct(times, 0.5).toFixed(3)} ms   p95 ${pct(times, 0.95).toFixed(3)} ms   max ${Math.max(...times).toFixed(3)} ms`);
console.log(`with spawns p50 ${pct(totals, 0.5).toFixed(3)} ms   p95 ${pct(totals, 0.95).toFixed(3)} ms`);
console.log(`target p95 <= 1.5 ms: ${pct(times, 0.95) <= 1.5 ? 'MET' : 'MISSED'}`);
