// Who dies when nobody shoots, by cause and credit, and the honest speed: the crowd is topped up to n every step.
import { load, crowd, step, pct, rng, L } from './host.mjs';
const names = ['none', 'shot', 'blast', 'crash', 'fire', 'zone', 'rope', 'self', 'clear'];
for (const n of [100, 300, 500, 1000, 2000]) for (const top of [false, true]) {
  const w = crowd(load(new URL('../../src/core/battle/battle.wasm', import.meta.url)), n), R = rng(3), kinds = [1, 1, 1, 2, 3, 4, 5, 6, 7], dead = {}, t95 = []; let k = 0;
  for (let t = 0; t < 1800; t++) {
    const a = t / 200, px = Math.cos(a) * 300, pz = Math.sin(a * 1.3) * 300;
    w.out.O_X[0] = w.f[L.F_AIMX] = px; w.out.O_Z[0] = w.f[L.F_AIMZ] = pz; w.out.O_VX[0] = w.f[L.F_AIMVX] = -Math.sin(a) * 90; w.out.O_VZ[0] = w.f[L.F_AIMVZ] = Math.cos(a * 1.3) * 117;
    if (top) while (w.h[L.H_ENEMIES] < n) { const q = R() * 6.283; w.call.spawn(kinds[k++ % 9], L.ENEMY, px + Math.cos(q) * 700, pz + Math.sin(q) * 700, 0, 0, 1, 0); }
    const t0 = performance.now(); step(w, null, (type, s, g, x, z, a1, b1, c1) => { if (type === L.E_DIED && c1 < 9) { const key = names[a1] + (b1 ? '+' : ''); dead[key] = (dead[key] || 0) + 1; } }); t95.push(performance.now() - t0);
  }
  console.log(`${n}${top ? ' topped up' : ''}: alive ${w.h[L.H_ENEMIES]} rows ${w.h[L.H_BLIVE]} step ${pct(t95, .5).toFixed(2)}/${pct(t95, .95).toFixed(2)} ms enemy deaths ${JSON.stringify(dead)} drops ${w.h[L.H_EDROP]} ${w.h[L.H_REFUSED]} ${w.h[L.H_QDROP]}`);
}
