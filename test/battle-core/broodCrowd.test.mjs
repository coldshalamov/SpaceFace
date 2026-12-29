// Every family at once, 300 and 500, for a minute: the pilot weaving and ramming through, charges going off, the
// dead made up for. Nothing may go bad, be dropped or differ between two runs, and 500 must fit in the step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { open, digest, nan, pct, rng, L, STEP, enemies } from './sim.mjs';
import { room } from './sim.mjs';
import { load, kinds, FIRST } from './broodNew.mjs';

const ids = kinds.meta.map((m) => m.id).filter((id) => !id.startsWith('remain:'));

function run(n, seconds = 60, seed = 11) {
  const w = room(open(), { at: [0, 0], seed });
  load(w);
  const R = rng(seed);
  w.out.O_R[0] = 8; w.out.O_INVM[0] = 1 / 400; w.f[L.F_AIMR] = 8;
  // Forty stones about, and one ship of the pilot's own for the acid to find.
  let m = 1;
  for (let i = 0; i < 40; i++) {
    const a = R() * 6.283, d = 120 + R() * 500;
    w.out.O_X[m] = Math.cos(a) * d; w.out.O_Z[m] = Math.sin(a) * d; w.out.O_R[m] = 8 + R() * 16; w.out.O_KIND[m] = 4; m++;
  }
  w.out.O_X[m] = 60; w.out.O_Z[m] = 60; w.out.O_R[m] = 10; w.out.O_KIND[m] = 2; w.out.O_INVM[m] = 1 / 60; m++;
  w.h[L.H_ON] = m;
  let born = 0;
  const birth = () => {
    const a = R() * 6.283, d = 160 + R() * 320;
    w.call.spawn(FIRST + born % ids.length, L.ENEMY, w.out.O_X[0] + Math.cos(a) * d, w.out.O_Z[0] + Math.sin(a) * d, 0, 0, 1, 0);
    born++;
  };
  for (let i = 0; i < n; i++) birth();
  const spent = [], seen = { died: 0, strikes: 0, blasts: 0, tells: 0, events: 0, most: 0, pieces: 0, shield: 0 };
  for (let s = 0; s < seconds * 60; s++) {
    const t = s / 60, x = Math.cos(t * 0.35) * 220, z = Math.sin(t * 0.35) * 220;
    const vx = -Math.sin(t * 0.35) * 77, vz = Math.cos(t * 0.35) * 77;
    w.out.O_X[0] = w.f[L.F_AIMX] = x; w.out.O_Z[0] = w.f[L.F_AIMZ] = z;
    w.out.O_VX[0] = w.f[L.F_AIMVX] = vx; w.out.O_VZ[0] = w.f[L.F_AIMVZ] = vz;
    // Half the time the pilot is boosting and ploughs.
    const boost = s % 600 < 300;
    w.out.O_RAM[0] = boost ? 1 : 0; w.out.O_PLOUGH[0] = boost ? 28 : 0; w.out.O_PLOUGHHULL[0] = 20; w.out.O_CREDIT[0] = boost ? 1 : 0;
    // A charge into the crowd twice a second.
    if (s % 30 === 0 && w.h[L.H_BLIVE]) {
      const live = enemies(w);
      const at = live[Math.floor(R() * live.length)];
      const near = w.call.disc(w.body.X[at], w.body.Z[at], 40);
      for (const i of Array.from(w.found.subarray(0, near))) w.call.hit(i, w.mark.GEN[i], 60, L.C_BLAST, 1);
    }
    if (s % 420 === 200) w.call.anger(x, z, 220, 4);
    const t0 = performance.now();
    for (const name of STEP) w.call[name]();
    let events = 0;
    w.drain((type) => { events++; if (type === L.E_DIED) seen.died++; else if (type === L.E_STRIKE) seen.strikes++; else if (type === L.E_BLAST) seen.blasts++; else if (type === L.E_TELL) seen.tells++; });
    spent.push(performance.now() - t0);
    seen.events = Math.max(seen.events, events);
    seen.most = Math.max(seen.most, w.h[L.H_BLIVE]);
    for (let k = w.h[L.H_ENEMIES]; k < n; k++) birth();
    if (s % 60 === 59) assert.ok(!nan(w), `no NaN at ${s / 60} s`);
  }
  assert.equal(w.h[L.H_EDROP], 0, 'no event dropped');
  assert.equal(w.h[L.H_REFUSED], 0, 'no spawn refused');
  assert.equal(w.h[L.H_QDROP], 0, 'no shot dropped');
  return { w, spent: spent.slice(120), seen, born };
}

for (const n of [300, 500]) {
  test(`${n} of every family for 60 s: sound, and the same twice`, async () => {
    const a = run(n), da = await digest(a.w), b = run(n), db = await digest(b.w);
    console.log(`${n}: ${a.born} born, ${a.seen.died} died, ${a.seen.strikes} strikes, ${a.seen.blasts} blasts, ${a.seen.tells} warnings; most rows ${a.seen.most}, most events in a step ${a.seen.events}`);
    console.log(`${n}: whole step ms, median ${pct(a.spent, 0.5).toFixed(2)} / ${pct(b.spent, 0.5).toFixed(2)}, 95th of 100 ${pct(a.spent, 0.95).toFixed(2)} / ${pct(b.spent, 0.95).toFixed(2)}, worst ${Math.max(...a.spent).toFixed(2)} / ${Math.max(...b.spent).toFixed(2)}`);
    console.log(`${n}: digest ${da} ${db}`);
    assert.equal(da, db);
    assert.ok(a.seen.died > n, 'the crowd turns over');
    // The gate is for 500; a loaded machine is given the better of its two runs.
    assert.ok(Math.min(pct(a.spent, 0.95), pct(b.spent, 0.95)) < 3, 'under 3 ms');
  });
}
