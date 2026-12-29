// A whole fight, measured. The crowd is held at n (the dead are replaced at the edge), rocks follow the pilot, and
// the pilot either stands, weaves, runs, or weaves and steps out of warned attacks.
import { open, crowd, player, walls, rng, L, DT, STEP, pct } from './sim.mjs';

export const PILOTS = ['still', 'weave', 'run', 'dodge'];
const KINDS = [1, 1, 1, 2, 3, 4, 5, 6, 7];
const PR = 12;
const weaveAt = (t) => ({ x: 250 * Math.sin(0.4 * t), z: 150 * Math.sin(0.9 * t), vx: 100 * Math.cos(0.4 * t), vz: 135 * Math.cos(0.9 * t) });

/** Where a warned attack or a round in flight would catch the pilot: the direction to step, or nothing. */
function threat(w, x, z) {
  let ax = 0, az = 0;
  const b = w.body, m = w.mark;
  const away = (fx, fz, r) => { const dx = x - fx, dz = z - fz, d = Math.hypot(dx, dz) || 1; if (d < r) { ax += dx / d; az += dz / d; } };
  const line = (x0, z0, x1, z1, r) => {
    const lx = x1 - x0, lz = z1 - z0, len = Math.hypot(lx, lz) || 1, ux = lx / len, uz = lz / len, along = (x - x0) * ux + (z - z0) * uz;
    const side = (x - x0) * -uz + (z - z0) * ux;
    if (along > -r && along < len + 60 && Math.abs(side) < r) { const s = side < 0 ? -1 : 1; ax += -uz * s; az += ux * s; }
  };
  for (let i = 0; i < w.h[L.H_BHIGH]; i++) {
    if (!m.CLASS[i]) continue;
    const ph = m.PHASE[i];
    if (ph !== L.WINDUP && ph !== L.STRIKE) continue;
    const r = m.KIND[i] * L.K_W, pat = m.CLASS[i] === L.MINE ? L.P_MINES : w.k[r + L.K_PATTERN];
    if (pat === L.P_RAM || pat === L.P_SNIPE) line(b.X[i], b.Z[i], b.TELEX[i], b.TELEZ[i], PR + b.RAD[i] + 14);
    else if (pat === L.P_SPIT) away(b.TELEX[i], b.TELEZ[i], w.k[r + L.K_BLAST] + PR + 10);
    else if (pat === L.P_DETONATE || m.CLASS[i] === L.MINE) away(b.X[i], b.Z[i], w.k[r + L.K_BLAST] + PR + 10);
    else if (pat === L.P_LATCH) away(b.X[i], b.Z[i], 90);
  }
  const q = w.shot;
  for (let s = 0; s < w.h[L.H_QN]; s++) {
    if (q.Q_TEAM[s] !== 1) continue;
    if (q.Q_STYLE[s] === 2) away(q.Q_TX[s], q.Q_TZ[s], q.Q_BLAST[s] + PR + 8);
    else if (Math.hypot(q.Q_X[s] - x, q.Q_Z[s] - z) < 160) line(q.Q_X[s], q.Q_Z[s], q.Q_X[s] + q.Q_VX[s] * 0.45, q.Q_Z[s] + q.Q_VZ[s] * 0.45, PR + 10);
  }
  const l = Math.hypot(ax, az);
  return l > 0.01 ? [ax / l, az / l] : null;
}

export function fight({ n, pilot, seconds = 60, seed = 7, wasm, rocks = 200, timed = false, plough = true }) {
  const w = crowd(open(wasm), n, { seed, rocks, kinds: KINDS });
  const R = rng(seed * 13 + 1), b = w.body, m = w.mark, o = w.out;
  if (!plough) w.f[L.F_BOWL] = 0;   // to see how much of the fight the pilot simply flies through
  const steps = Math.round(seconds / DT), settle = Math.min(steps >> 1, 600);
  if (pilot === 'run') walls(w, 0);
  let x = 0, z = 0, vx = 0, vz = 0;
  // The mix is held too: a detonator that goes off is replaced by a detonator.
  const want = {}, have = {};
  for (let i = 0; i < n; i++) want[KINDS[i % KINDS.length]] = (want[KINDS[i % KINDS.length]] || 0) + 1;
  const info = new Map();           // slot:gen -> what that life has done
  const life = (i) => { const key = `${i}:${m.GEN[i]}`; let v = info.get(key); if (!v) info.set(key, v = { kind: m.KIND[i], born: -1, arrived: -1, first: -1, acted: -1, out: 0, outMax: 0, idle: 0, idleMax: 0, hist: [] }); return v; };
  const attacks = new Map(), current = new Map(), rounds = [];   // attack id -> {pattern, hit}
  let nextAttack = 0, lastTell = 0, quiet = 0, tells = 0, hits = 0, damage = 0;
  const slices = new Array(12).fill(0), died = {}, times = [], per = {};
  const sum = { near: 0, samples: 0, deep: 0, gap: 0, rock: 0, stuck: 0, stuckN: 0, tumble: 0, bodyN: 0 };

  const settleHit = (id) => { const a = attacks.get(id); if (a) a.hit = true; };
  for (let t = 0; t < steps; t++) {
    const now = t * DT;
    // ---- the pilot
    if (pilot === 'weave') ({ x, z, vx, vz } = weaveAt(now));
    else if (pilot === 'run') { vx = 205 - 45 * Math.cos(now * Math.PI / 15); vz = 0; x += vx * DT; }
    else if (pilot === 'dodge') {
      const base = weaveAt(now), th = threat(w, x, z);
      // Ordinary flight pulls back onto the weave; a threat overrides it. 500 a second a second, 180 at most.
      let wx = base.vx + (base.x - x), wz = base.vz + (base.z - z);
      if (th) { wx = th[0] * 180; wz = th[1] * 180; }
      const s = Math.hypot(wx, wz); if (s > 180) { wx *= 180 / s; wz *= 180 / s; }
      const dx = wx - vx, dz = wz - vz, d = Math.hypot(dx, dz), most = 500 * DT;
      vx += d > most ? dx / d * most : dx; vz += d > most ? dz / d * most : dz;
      x += vx * DT; z += vz * DT;
    }
    player(w, x, z, vx, vz);
    if (pilot === 'run') for (let i = 1; i < w.h[L.H_ON]; i++) if (o.O_X[i] < x - 1500) o.O_X[i] += 3000;
    // ---- hold the crowd at n
    if (w.h[L.H_ENEMIES] < n) {
      for (const k in want) have[k] = 0;
      for (let i = 0; i < w.h[L.H_BHIGH]; i++) if (m.CLASS[i] === L.ENEMY) have[m.KIND[i]]++;
      for (const k in want) while (have[k]++ < want[k]) {
        const a = R() * 6.283, d = 550 + R() * 350;
        if (w.call.spawn(+k, L.ENEMY, x + Math.cos(a) * d, z + Math.sin(a) * d, 0, 0, 1, 0) < 0) break;
      }
    }
    // ---- the step
    const t0 = timed ? performance.now() : 0;
    for (const name of STEP) { if (timed) { const s = performance.now(); w.call[name](); (per[name] ||= []).push(performance.now() - s); } else w.call[name](); }
    if (timed) times.push(performance.now() - t0);
    w.drain((type, slot, gen, ex, ez, a, bb, c, kind, dx, dz) => {
      const key = `${slot}:${gen}`;
      if (type === L.E_DIED) { if (info.has(key) || c !== 9) died[a] = (died[a] || 0) + (c !== 9 && c !== 10 ? 1 : 0); return; }
      if (type === L.E_TELL) {
        const id = nextAttack++; attacks.set(id, { pattern: a, hit: false, at: t }); current.set(key, id);
        if (c !== 10) {
          tells++; quiet = Math.max(quiet, t - lastTell); lastTell = t;
          const ang = Math.atan2(ez - z, ex - x); slices[((Math.floor(ang / (Math.PI / 6)) % 12) + 12) % 12]++;
          const v = life(slot); if (v.first < 0) v.first = t; v.idle = 0;
        }
        return;
      }
      if (type === L.E_FIRED) { rounds.push({ id: current.get(key), dx: a, dz: bb, kind: c }); if (rounds.length > 6000) rounds.splice(0, 3000); return; }
      if (type === L.E_STRIKE && a === 0) { hits++; damage += bb; settleHit(current.get(key)); }
      if (type === L.E_LATCH && bb === 1) { hits++; settleHit(current.get(key)); const v = info.get(key); if (v && v.acted < 0) v.acted = t; }
      if (type === L.E_SHOTHIT && a === 0) {
        hits++; damage += bb;
        for (let r = rounds.length - 1; r >= 0; r--) if (rounds[r].kind === kind && Math.abs(rounds[r].dx - dx) < 1e-4 && Math.abs(rounds[r].dz - dz) < 1e-4) { settleHit(rounds[r].id); break; }
      }
      if (type === L.E_BLAST) {
        const v = info.get(key); if (v && v.acted < 0) v.acted = t;
        const caught = Math.hypot(ex - x, ez - z) <= a + PR;
        // A lob has no body: its round names the attack.
        let id = current.get(key);
        if (slot < 0) { let best = 4; for (let r = rounds.length - 1; r >= 0 && r > rounds.length - 3000; r--) { const at = rounds[r]; if (at.kind !== kind || at.used) continue; const at2 = attacks.get(at.id); if (!at2) continue; const off = Math.hypot(at2.tx - ex, at2.tz - ez); if (off < best) { best = off; id = at.id; at.used = true; break; } } }
        if (caught) { hits++; damage += bb; settleHit(id); }
      }
    });
    // Where each lob will land, so its burst can be matched to the attack that threw it.
    for (const [key, id] of current) { const i = +key.slice(0, key.indexOf(':')); const a = attacks.get(id); if (a && a.pattern === L.P_SPIT && a.tx === undefined && m.PHASE[i] === L.RECOVER) { a.tx = b.TELEX[i]; a.tz = b.TELEZ[i]; } }
    // ---- look at everybody
    const sample = t >= settle && t % 30 === 0;
    const live = [];
    for (let i = 0; i < w.h[L.H_BHIGH]; i++) {
      if (m.CLASS[i] !== L.ENEMY) continue;
      live.push(i);
      const v = life(i), r = m.KIND[i] * L.K_W, d = Math.hypot(b.X[i] - x, b.Z[i] - z), inside = d <= w.k[r + L.K_RING] + 150;
      if (v.born < 0) v.born = t;
      if (inside && v.arrived < 0) v.arrived = t;
      v.out = inside ? 0 : v.arrived >= 0 || t - v.born > 600 ? v.out + 1 : 0;
      v.outMax = Math.max(v.outMax, v.out);
      v.idle++; v.idleMax = Math.max(v.idleMax, v.idle);
      if (t % 30 === 0) {
        v.hist.push([b.X[i], b.Z[i], m.PHASE[i] === L.LATCHED]);
        if (v.hist.length > 6) {
          const [hx, hz] = v.hist.shift();
          if (t >= settle) { sum.stuckN++; if (!v.hist.some((p) => p[2]) && v.hist.every((p) => Math.hypot(p[0] - hx, p[1] - hz) < 20)) sum.stuck++; }
        }
      }
      if (t >= settle) { sum.bodyN++; if (b.TUMBLE[i] > 0) sum.tumble++; }
      if (sample) {
        if (inside) sum.near++; sum.samples++;
      }
    }
    if (sample) {
      // Nearest neighbour over the two radii, through a coarse hash so 500 stay cheap.
      const cells = new Map();
      for (const i of live) { const k = `${Math.floor(b.X[i] / 48)},${Math.floor(b.Z[i] / 48)}`; (cells.get(k) || cells.set(k, []).get(k)).push(i); }
      for (const i of live) {
        let best = 2;
        const cx = Math.floor(b.X[i] / 48), cz = Math.floor(b.Z[i] / 48);
        for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (const j of cells.get(`${cx + u},${cz + v}`) || []) if (j !== i) best = Math.min(best, Math.hypot(b.X[i] - b.X[j], b.Z[i] - b.Z[j]) / (b.RAD[i] + b.RAD[j]));
        sum.gap += best; if (best < 0.75) sum.deep++;
        for (let k = 1; k < w.h[L.H_ON]; k++) if (Math.abs(b.X[i] - o.O_X[k]) < 80 && Math.hypot(b.X[i] - o.O_X[k], b.Z[i] - o.O_Z[k]) < o.O_R[k] + b.RAD[i] - 2) { sum.rock++; break; }
      }
    }
  }
  quiet = Math.max(quiet, steps - 1 - lastTell);
  const lives = [...info.values()].filter((v) => v.born >= 0);
  const waited = lives.filter((v) => v.arrived >= 0 && v.first >= 0).map((v) => Math.max(0, v.first - v.arrived) * DT);
  const never = lives.filter((v) => v.arrived >= 0 && v.first < 0 && steps - v.arrived > 600).length;
  // The ones that must touch: of those that have had 15 seconds (or did it sooner), how many got there.
  const touch = {};
  for (const v of lives) {
    const pat = w.k[v.kind * L.K_W + L.K_PATTERN];
    if ((pat !== L.P_LATCH && pat !== L.P_DETONATE) || (v.acted < 0 && steps - v.born < 900)) continue;
    const c = (touch[pat] ||= { n: 0, did: 0, secs: [] }); c.n++; if (v.acted >= 0) { c.did++; c.secs.push((v.acted - v.born) * DT); }
  }
  const by = {};
  for (const a of attacks.values()) { if (a.pattern === L.P_MINES || a.at > steps - 180) continue; const c = (by[a.pattern] ||= [0, 0]); c[0]++; if (!a.hit) c[1]++; }
  const all = Object.values(by).reduce((s, c) => [s[0] + c[0], s[1] + c[1]], [0, 0]);
  const share = (a, bb) => (bb ? a / bb : 0);
  return {
    w, times, per, n, pilot,
    near: share(sum.near, sum.samples), tellsPerSec: tells / seconds, sliceMin: Math.min(...slices) / (tells || 1), sliceMax: Math.max(...slices) / (tells || 1),
    quiet: quiet * DT, outP95: pct(lives.map((v) => v.outMax * DT), 0.95), idleP95: pct(lives.map((v) => v.idleMax * DT), 0.95),
    stuck: share(sum.stuck, sum.stuckN), deep: share(sum.deep, sum.samples), gap: share(sum.gap, sum.samples), rock: share(sum.rock, sum.samples),
    tumble: share(sum.tumble, sum.bodyN), firstWait: waited.reduce((s, v) => s + v, 0) / (waited.length || 1), never,
    avoided: share(all[1], all[0]), by, hitsPerSec: hits / seconds, damagePerSec: damage / seconds, died,
    closers: Object.fromEntries(Object.entries(touch).map(([p, c]) => [p, { did: share(c.did, c.n), n: c.n, secs: c.secs.length ? pct(c.secs, 0.5) : -1 }])),
    lost: [w.h[L.H_EDROP], w.h[L.H_REFUSED], w.h[L.H_QDROP]],
  };
}

const pc = (v) => `${(v * 100).toFixed(1)}%`;
export function line(r) {
  const c = r.closers, pats = { 1: 'ram', 2: 'gun', 3: 'spit', 4: 'latch', 5: 'snipe', 7: 'det' };
  return `${String(r.n).padStart(4)} ${r.pilot.padEnd(5)} near ${pc(r.near)} warn/s ${r.tellsPerSec.toFixed(1)} slice ${pc(r.sliceMin)}-${pc(r.sliceMax)} quiet ${r.quiet.toFixed(2)}s out95 ${r.outP95.toFixed(1)}s idle95 ${r.idleP95.toFixed(1)}s stuck ${pc(r.stuck)} inside ${pc(r.deep)} gap ${r.gap.toFixed(2)} rock ${pc(r.rock)} spin ${pc(r.tumble)} first ${r.firstWait.toFixed(2)}s never ${r.never}\n` +
    `           avoided ${pc(r.avoided)} [${Object.entries(r.by).map(([p, [a, miss]]) => `${pats[p] || p} ${pc(miss / a)} of ${a}`).join(', ')}] hits/s ${r.hitsPerSec.toFixed(1)} dmg/s ${r.damagePerSec.toFixed(0)} died by cause ${JSON.stringify(r.died)} latchers clamped ${pc(c[L.P_LATCH]?.did ?? 0)} of ${c[L.P_LATCH]?.n ?? 0} (median ${(c[L.P_LATCH]?.secs ?? -1).toFixed(1)}s) detonators went off ${pc(c[L.P_DETONATE]?.did ?? 0)} of ${c[L.P_DETONATE]?.n ?? 0} (median ${(c[L.P_DETONATE]?.secs ?? -1).toFixed(1)}s) lost ${r.lost}`;
}
