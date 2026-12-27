// bt_publish: every row against a second reading of the same columns (was build/D1/proof.mjs). JavaScript churns
// births, deaths, grabs, warnings and shots; the real think, collide and move passes carry the bodies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createBattleCore, BATTLE_CAPS } from '../../src/core/battle/battleCore.js';
import { WASM, open, crowd, rng, L } from './sim.mjs';

const f32 = Math.fround;

test('show: the picture equals the table', async () => {
function run(seed, steps = 3000, enemies = 500) {
  const w = crowd(open(), enemies, { seed });
  const R = rng(seed * 31 + 1), n = w.caps.bodies, B = w.body, M = w.mark, Q = w.shot, h = w.h;
  for (const kind of [1, 3, 5]) w.k[kind * L.K_W + L.K_SHIELD] = 10;
  w.drain(() => {});
  const hash = createHash('sha256');
  const seen = { rows: 0, shotRows: 0, held: 0, dead: 0, reused: 0, warnLow: 0, warnHigh: 0, tumbling: 0, shielded: 0, cold: 0, burning: 0, shieldPart: 0, patterns: new Set(), classes: new Set() };
  const firstGen = new Map();
  const bits = new Float32Array(1), word = new Uint32Array(bits.buffer);
  for (let step = 0; step < steps; step++) {
    w.call.begin();
    let enemiesNow = h[L.H_ENEMIES];
    for (let i = 0; i < h[L.H_BHIGH]; i++) {
      const cls = M.CLASS[i];
      if (!cls) continue;
      if (cls === L.HELD) { if (R() < 0.05) w.call.release(i, B.X[i] + 3, B.Z[i], 0, 0, 1, 0, B.HULL[i]); continue; }
      if (M.FLAGS[i] & L.FLAG_DEAD) { w.call.free(i); continue; }
      B.TURNED[i] = (B.TURNED[i] + 0.03) % 1;
      if (M.PHASE[i] === L.WINDUP) { B.CLOCK[i] -= 1 / 60; if (B.CLOCK[i] <= 0) M.PHASE[i] = L.STRIKE; }
      const roll = R();
      if (roll < 0.01) { M.PHASE[i] = L.WINDUP; B.PLAN[i] = 0.5 + R(); B.CLOCK[i] = B.PLAN[i]; B.TELEX[i] = B.X[i] + 100; B.TELEZ[i] = B.Z[i]; }
      else if (roll < 0.013) M.PHASE[i] = L.IDLE;
      else if (roll < 0.016) B.TUMBLE[i] = R() < 0.5 ? R() : 0;
      else if (roll < 0.019) B.COLD[i] = R() < 0.5 ? R() : 0;
      else if (roll < 0.022) B.BURN[i] = R() * 3 - 0.5;
      else if (roll < 0.025) B.SHIELD[i] = R() * 14 - 2;
      else if (roll < 0.028) B.HULL[i] = R() * 20 - 2;
      else if (roll < 0.030) M.FLAGS[i] ^= L.FLAG_SHIELDED;
      else if (roll < 0.0315) M.FLAGS[i] |= L.FLAG_DEAD;
      else if (roll < 0.0325 && cls === L.ENEMY) w.call.hold(i);
      else if (roll < 0.0335) w.call.free(i);
    }
    for (enemiesNow = h[L.H_ENEMIES]; enemiesNow < enemies; enemiesNow++) {
      w.call.spawn(1 + Math.floor(R() * 7), L.ENEMY, R() * 1000 - 500, R() * 1000 - 500, 0, 0, 0, 1);
    }
    let pieces = 0;
    for (let i = 0; i < h[L.H_BHIGH]; i++) if (M.CLASS[i] === L.PIECE) pieces++;
    if (pieces < 60 && R() < 0.5) w.call.spawn(9, L.PIECE, R() * 100, R() * 100, 0, 0, 1, 0);
    // Shots: a dense list, born at the end, swap-removed.
    while (h[L.H_QN] < 200 && R() < 0.8) {
      const s = h[L.H_QN]++;
      Q.Q_X[s] = R() * 600 - 300; Q.Q_Z[s] = R() * 600 - 300; Q.Q_VX[s] = R() * 400 - 200; Q.Q_VZ[s] = R() * 400 - 200;
      Q.Q_TEAM[s] = R() < 0.5 ? 0 : 1; Q.Q_STYLE[s] = Math.floor(R() * 3); Q.Q_LIFE[s] = R(); Q.Q_R[s] = 1 + R() * 3;
    }
    for (let s = h[L.H_QN] - 1; s >= 0; s--) {
      if (R() > 0.02) continue;
      const last = --h[L.H_QN];
      for (const c of Object.values(Q)) c[s] = c[last];
    }
    w.call.grid(); w.call.think(); w.call.collide(); w.call.move(); w.call.grid();
    w.p.fill(-12345);
    w.call.publish();

    // ---- the second reading
    let row = 0;
    for (let i = 0; i < h[L.H_BHIGH]; i++) {
      const cls = M.CLASS[i];
      if (cls === L.HELD) { seen.held++; continue; }
      if (!cls) continue;
      if (M.FLAGS[i] & L.FLAG_DEAD) { seen.dead++; continue; }
      const k = M.KIND[i] * L.K_W, pattern = w.k[k + L.K_PATTERN], full = w.k[k + L.K_SHIELD];
      const tumbling = B.TUMBLE[i] > 0, shielded = (M.FLAGS[i] & L.FLAG_SHIELDED) !== 0, cold = B.COLD[i] > 0;
      const clamp = (v) => Math.min(1, Math.max(0, v));
      const want = [i, M.GEN[i], B.X[i], B.Z[i], B.HX[i], B.HZ[i], M.SKIN[i],
        cls + 8 * M.PHASE[i] + 64 * pattern + (tumbling ? 1024 : 0) + (shielded ? 2048 : 0) + (cold ? 4096 : 0),
        B.HULLMAX[i] > 0 ? clamp(f32(B.HULL[i] / B.HULLMAX[i])) : 1,
        B.SHIELD[i] > 0 ? (full > 0 ? Math.min(1, f32(B.SHIELD[i] / full)) : 1) : 0,
        M.PHASE[i] === L.WINDUP && B.PLAN[i] > 0 ? clamp(f32(1 - f32(B.CLOCK[i] / B.PLAN[i]))) : 0,
        B.TELEX[i], B.TELEZ[i], B.TURNED[i], clamp(B.BURN[i]), B.RAD[i], B.THRUST[i],
        cls === L.MINE || pattern === L.P_DETONATE || pattern === L.P_SPIT ? w.k[k + L.K_BLAST] + w.out.O_R[0] : pattern === L.P_RAM ? B.RAD[i] + w.out.O_R[0] : 0,
        clamp(B.COLD[i]), Math.max(0, B.TUMBLE[i])];
      for (let c = 0; c < L.P_W; c++) {
        const got = w.p[row * L.P_W + c];
        if (got !== f32(want[c])) assert.fail(`step ${step} row ${row} slot ${i} column ${c}: published ${got}, table says ${f32(want[c])}`);
      }
      row++;
      seen.classes.add(cls); seen.patterns.add(pattern);
      if (tumbling) seen.tumbling++; if (shielded) seen.shielded++; if (cold) seen.cold++;
      if (want[10] > 0 && want[10] < 0.1) seen.warnLow++; if (want[10] > 0.9) seen.warnHigh++;
      if (want[14] > 0) seen.burning++; if (want[9] > 0 && want[9] < 1) seen.shieldPart++;
      const g = firstGen.get(i);
      if (g === undefined) firstGen.set(i, M.GEN[i]); else if (g !== M.GEN[i]) { seen.reused++; firstGen.set(i, M.GEN[i]); }
    }
    assert.equal(h[L.H_PN], row, `step ${step}: H_PN`);
    assert.equal(w.p[row * L.P_W], -12345, `step ${step}: nothing written past the last row`);
    for (let s = 0; s < h[L.H_QN]; s++) {
      const at = w.caps.picture * L.P_W + s * L.PS_W;
      const want = [Q.Q_X[s], Q.Q_Z[s], Q.Q_VX[s], Q.Q_VZ[s], Q.Q_TEAM[s], Q.Q_STYLE[s], Q.Q_LIFE[s], Q.Q_R[s],
        Q.Q_STYLE[s] === 2 ? Q.Q_BLAST[s] + w.out.O_R[0] : 0, Q.Q_SPAN[s]];
      for (let c = 0; c < L.PS_W; c++) assert.equal(w.p[at + c], want[c], `step ${step} shot ${s} column ${c}`);
    }
    seen.rows += row; seen.shotRows += h[L.H_QN];
    const body = w.p.subarray(0, row * L.P_W), shots = w.p.subarray(w.caps.picture * L.P_W, w.caps.picture * L.P_W + h[L.H_QN] * L.PS_W);
    for (const v of body) assert.ok(Number.isFinite(v), 'no NaN or infinity in a body row');
    for (const v of shots) assert.ok(Number.isFinite(v), 'no NaN or infinity in a shot row');
    hash.update(new Uint8Array(body.slice().buffer)); hash.update(new Uint8Array(shots.slice().buffer));
    w.drain(() => {});
    assert.equal(h[L.H_EDROP] + h[L.H_REFUSED] + h[L.H_QDROP], 0, `step ${step}: lost events, spawns or shots`);
  }
  return { digest: hash.digest('hex').slice(0, 16), seen, lost: [h[L.H_EDROP], h[L.H_REFUSED], h[L.H_QDROP]], bytes: w.memory.buffer.byteLength === w.bytes };
}

const a = run(7), again = run(7), other = run(8, 300);
assert.equal(again.digest, a.digest, 'same seed, same pictures');
assert.notEqual(run(7, 300).digest, other.digest, 'the digest does see the seed');
const s = a.seen;
for (const [name, value] of Object.entries(s)) if (typeof value === 'number') assert.ok(value > 0, `the churn never exercised: ${name}`);
assert.ok(a.bytes, 'memory did not grow');

// A picture smaller than the crowd must stop, not run into the shots.
const small = createBattleCore(new WebAssembly.Module(readFileSync(WASM)), { ...BATTLE_CAPS, picture: 8 });
small.call.reset(1);
for (let i = 0; i < 8; i++) small.call.spawn(1, L.ENEMY, i, 0, 0, 0, 1, 0);
small.call.publish();
assert.equal(small.h[L.H_PN], 8, 'exactly full is allowed');
small.call.spawn(1, L.ENEMY, 9, 0, 0, 0, 1, 0);
assert.throws(() => small.call.publish(), WebAssembly.RuntimeError);
});
