// The grid answers must equal a brute-force look at every body, for scattered, edge and stacked crowds.
import { load, crowd, rng, L } from './host.mjs';
const file = process.argv[2] || new URL('../../src/core/battle/battle.wasm', import.meta.url);
const w = load(file); const R = rng(3); let cases = 0, bad = 0;
for (let round = 0; round < 60; round++) {
  crowd(w, 300 + round * 20, { seed: round + 1, ships: 20 });
  if (round % 3 === 1) for (let i = 0; i < 200; i++) { w.body.X[i] = 50 + R(); w.body.Z[i] = 50 + R(); }
  if (round % 3 === 2) for (let i = 0; i < 100; i++) { w.body.X[i] = 5000 + R() * 900; w.body.Z[i] = -5000; }
  for (let i = 0; i < 40; i++) { const s = (R() * 300) | 0; if (i % 2) w.call.hold(s); else w.mark.FLAGS[s] |= L.FLAG_DEAD; }
  w.call.grid();
  for (let t = 0; t < 400; t++) {
    const x = Math.fround(R() * 4000 - 2000), z = Math.fround(R() * 4000 - 2000), r = Math.fround(R() * R() * 500); cases++;
    const n = w.call.disc(x, z, r), got = new Set(w.found.subarray(0, n)); if (got.size !== n) bad++;
    let want = 0, near = -1, best = Math.fround(r * r);
    for (let i = 0; i < w.h[L.H_BHIGH]; i++) {
      const c = w.mark.CLASS[i]; if (!c || c === L.HELD || w.mark.FLAGS[i] & L.FLAG_DEAD) continue;
      const f = Math.fround, dx = f(w.body.X[i] - x), dz = f(w.body.Z[i] - z), dd = f(f(dx * dx) + f(dz * dz)), gap = f(r + w.body.RAD[i]);
      if (dd <= f(gap * gap)) { want++; if (!got.has(i)) bad++; }
      if (c === L.ENEMY && (dd < best || (dd === best && (near < 0 || w.mark.SERIAL[i] < w.mark.SERIAL[near])))) { best = dd; near = i; }
    }
    if (want !== n) bad++; if (w.call.nearest(x, z, r) !== near) bad++;
  }
}
console.log(cases, 'cases', bad, 'mismatches'); process.exit(bad ? 1 : 0);
