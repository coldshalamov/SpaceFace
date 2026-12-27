// bt_attack, bt_shots and bt_hit with every real pass running (was build/A2/proof.mjs, which moved and reaped in
// JavaScript).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { open, room, enemy, player, step as real, kindRow as set, kv, crowd, rng, digest, checker, DT, L } from './sim.mjs';

const world = () => open();
/** What the test kinds lack: a small round (the layer's mines are K_MINEKIND now) and a mine's arming time. */
function tune(w) { for (let i = 1; i < 11; i++) set(w, i, { SHOTR: 2 }); set(w, 10, { COOLDOWN: 1, SPEED: 0 }); }
function bare(w, seed = 3) { room(w, { at: [0, 0], seed }); tune(w); return w; }
function step(w, onPass) {
  if (!onPass) return real(w);
  throw new Error('no per-pass timing here');
}
const KINDS = [1, 1, 1, 2, 3, 4, 5, 6, 7];
/** A full fight: n enemies of every pattern held at n, a moving player who shoots back, rocks, tumbles, one origin shift. */
export function battle(n, steps, { seed = 11, rocks = 200, onPass, onStep } = {}) {
  const w = world(); crowd(w, n, { seed, rocks, kinds: KINDS }); tune(w);
  w.f[L.F_BOWL] = 0;       // this pilot does not plough: A2 asks about attacks, and a ploughing pilot kills the ones that close in
  const R = rng(seed * 7 + 1), hash = createHash('sha256');
  // Close enough that the whole crowd is in the fight.
  for (let i = 0; i < w.h[L.H_BHIGH]; i++) { const a = R() * 6.283, d = 60 + R() * 420; w.body.X[i] = Math.cos(a) * d; w.body.Z[i] = Math.sin(a) * d; }
  w.drain(() => {});
  let px = 0, pz = 0, vx = 120, vz = 0, born = n;
  for (let t = 0; t < steps; t++) {
    if (t % 90 === 0) { const a = R() * 6.283, s = t % 180 ? 200 : 60; vx = Math.cos(a) * s; vz = Math.sin(a) * s; }
    if (Math.abs(px + vx * DT) > 500) vx = -vx;
    if (Math.abs(pz + vz * DT) > 400) vz = -vz;
    px += vx * DT; pz += vz * DT;
    player(w, px, pz, vx, vz);
    if (t % 6 === 0 && w.h[L.H_QN] < 4000) {
      for (let s = 0; s < 4; s++) {
        const at = w.h[L.H_QN]++, a = R() * 6.283, q = w.shot;
        for (let c = 0; c < L.Q_COLS; c++) w.q[c * w.caps.shots + at] = 0;
        q.Q_X[at] = px; q.Q_Z[at] = pz; q.Q_VX[at] = Math.cos(a) * 900; q.Q_VZ[at] = Math.sin(a) * 900;
        q.Q_LIFE[at] = 0.8; q.Q_DAMAGE[at] = 6; q.Q_R[at] = 2; q.Q_PUSH[at] = 30; q.Q_PIERCE[at] = s; q.Q_FIRE[at] = s === 3 ? 2 : 0;
      }
    }
    if (t % 50 === 0) for (let s = 0; s < 10; s++) { const i = (R() * w.h[L.H_BHIGH]) | 0; if (w.mark.CLASS[i] === L.ENEMY) w.body.TUMBLE[i] = 0.7; }
    if (t === 1500) w.call.shift(0, 0);
    while (w.h[L.H_ENEMIES] < n) {
      const a = R() * 6.283, d = 300 + R() * 300, i = w.call.spawn(KINDS[born++ % KINDS.length], L.ENEMY, px + Math.cos(a) * d, pz + Math.sin(a) * d, 0, 0, 1, 0);
      if (i < 0) break;
    }
    const events = step(w, onPass);
    for (const e of events) hash.update(new Float32Array(e));
    onStep?.(w, t, events);
  }
  return { w, events: hash.digest('hex').slice(0, 16) };
}

test('attack: warnings, dodges, shots, the crowd', async () => {
const chk = checker();
const check = (ok, text) => chk(text, ok);
const ticksOf = (s) => Math.round(s / DT);
const PR = 12;

// ---- one attacker, one target
const NAMES = { 1: 'gun', 2: 'ram', 3: 'spit', 4: 'latch', 5: 'snipe', 6: 'mines', 7: 'detonate' };
const PLACE = { 1: 150, 2: 140, 3: 180, 4: 40, 5: 320, 6: 25, 7: 50 };
const set = (w, kind, o) => { for (const [n, v] of Object.entries(o)) w.k[kind * L.K_W + L[`K_${n}`]] = v; };

/** Did this event touch the player? */
function touches(w, [type, , , x, z, a, b]) {
  if (type === L.E_STRIKE || type === L.E_SHOTHIT) return a === 0;
  if (type === L.E_LATCH) return b === 1;
  if (type === L.E_BLAST) return Math.hypot(w.out.O_X[0] - x, w.out.O_Z[0] - z) <= a + PR;
  return false;
}

/** Run one attack. dodge: stand still until the warning, then step aside at 120. */
function duel(kind, { dodge = false, steps = 420 } = {}) {
  const w = bare(world()), id = enemy(w, kind, PLACE[kind], 0);
  let z = 0, tell = -1, warn = 0, hits = [], first = -1, strikes = 0, early = 0, dashed = false, born = -1;
  if (kind === 6) set(w, 6, { ACCEL: 0 });   // stays put, so what it drops lands by the player
  for (let t = 0; t < steps; t++) {
    const moving = dodge && tell >= 0;
    if (moving) z += 120 * DT;
    player(w, 0, z, 0, moving ? 120 : 0);
    for (const e of step(w)) {
      if (e[0] === L.E_TELL && tell < 0) { tell = t; warn = e[6]; }
      if (e[0] === L.E_BORN && e[5] === L.MINE && born < 0) born = t;
      const acts = (e[0] === L.E_BORN && e[5] === L.MINE) || e[0] === L.E_FIRED || e[0] === L.E_STRIKE || e[0] === L.E_BLAST || (e[0] === L.E_LATCH && e[6] === 1);
      if (acts && first < 0) first = t;
      if (acts && tell < 0) early++;
      if (e[0] === L.E_STRIKE) strikes++;
      if (touches(w, e)) hits.push(t);
    }
    // A ram's first action is the dash itself, hit or not.
    if (kind === 2 && first < 0 && w.mark.PHASE[id] === L.STRIKE) { first = t; dashed = true; }
    // One attack only. (Not by F_HUNT: that would stop the dropped mines warning.)
    if (tell >= 0) set(w, kind, { COOLDOWN: 999 });
  }
  return { tell, warn, first, hits, strikes, early, dashed, born, w, id };
}

for (const kind of [2, 1, 3, 4, 5, 6, 7]) {
  const name = NAMES[kind], r = duel(kind), windKind = kind === 6 ? 10 : kind;
  const windup = kv(r.w, kind, 'WINDUP'), need = ticksOf(windup);
  const warned = r.first - r.tell, toHit = r.hits.length ? r.hits[0] - r.tell : -1;
  check(r.tell >= 0 && r.early === 0 && warned >= need, `${name}: warning first; ${warned} steps to the first action, K_WINDUP = ${need}`);
  check(r.hits.length > 0 && toHit >= need, `${name}: a still target is hit ${toHit} steps after the warning (${r.hits.length} hit${r.hits.length === 1 ? '' : 's'})`);
  if (kind === 6) {
    // The mine's own arming and warning, separate from the layer's.
    const w = bare(world()); set(w, 6, { ACCEL: 0 }); enemy(w, 6, 25, 0);
    let dropped = -1, tell = -1, boom = -1;
    for (let t = 0; t < 400; t++) {
      player(w, 0, 0, 0, 0);
      for (const e of step(w)) {
        if (e[0] === L.E_BORN && e[5] === L.MINE && dropped < 0) { dropped = t; set(w, 6, { COOLDOWN: 999 }); }
        if (e[0] === L.E_TELL && e[7] === 10 && tell < 0) tell = t;
        if (e[0] === L.E_BLAST && boom < 0) boom = t;
      }
    }
    const arm = ticksOf(kv(w, 10, 'COOLDOWN')), wind = ticksOf(kv(w, 10, 'WINDUP'));
    check(tell - dropped >= arm && boom - tell >= wind, `mine: warns ${tell - dropped} steps after it is dropped (arming ${arm}), blasts ${boom - tell} after the warning (K_WINDUP = ${wind})`);
  }
  if (kind === 2) check(r.strikes === 1, `ram: ${r.strikes} hit in one dash`);
  if (kind === 2 || kind === 3 || kind === 5) {
    const d = duel(kind, { dodge: true });
    check(d.tell >= 0 && d.first >= 0 && (kind !== 2 || d.dashed) && d.hits.length === 0, `${name}: stepping aside at 120 u/s from the warning is missed (${d.hits.length} hits)`);
  }
}

// ---- gun: exactly K_SHOTS rounds, spaced out
{
  const w = bare(world()); enemy(w, 1, 150, 0); const at = [];
  for (let t = 0; t < 150; t++) { player(w, 0, 0, 0, 0); for (const e of step(w)) { if (e[0] === L.E_FIRED) at.push(t); if (e[0] === L.E_TELL) w.f[L.F_HUNT] = 0; } }
  const gaps = at.slice(1).map((t, i) => (t - at[i]) * DT * kv(w, 1, 'SHOTSPEED'));
  check(at.length === 3 && Math.min(...gaps) > 2 * (PR + 2), `gun: ${at.length} rounds, ${gaps.map((g) => g.toFixed(0)).join('/')} units apart in flight`);
}

// ---- snipe: the line follows, then holds for the last third
{
  const w = bare(world()), id = enemy(w, 5, 320, 0), seen = [];
  for (let t = 0; t < 90; t++) { player(w, 0, t, 0, 60); step(w); if (w.mark.PHASE[id] === L.WINDUP) seen.push(w.body.TELEZ[id]); }
  const moved = seen.slice(1).filter((v, i) => v !== seen[i]).length;
  check(seen.length >= 72 && moved >= 45 && moved <= 49, `snipe: line followed for ${moved} of ${seen.length} warned steps, then held`);
}

// ---- latch: brakes, never reverses, stacks limited, thrown off by speed
{
  const w = bare(world()); for (let i = 0; i < 12; i++) enemy(w, 4, 75, 0);   // the player flies into them
  w.f[L.F_BOWL] = 0;       // without the plough (bt_collide): ramming a winding clamp tumbles it, which is another check
  let vx = 100, x = 0, most = 0, rows = 0, latched = 0, off = 0, backwards = false;
  for (let t = 0; t < 600; t++) {       // real bodies take several lunges to get there (the stand-in's did it in one)
    if (t % 120 === 0) vx = 100;       // the pilot thrusts up again after being braked
    player(w, x, 0, vx, 0); let here = 0;
    for (const e of step(w)) {
      if (e[0] === L.E_LATCH) e[6] ? latched++ : off++;
      if (e[0] === L.E_SHOVE) { here++; const dv = e[6] * w.out.O_INVM[0]; most = Math.max(most, -dv); if (vx + dv < -1e-3) backwards = true; vx += dv; }
    }
    rows = Math.max(rows, here); x += vx * DT;
  }
  const cap = kv(w, 4, 'PUSH') * kv(w, 4, 'SHOTS') * DT;
  check(latched >= 10 && rows >= 1 && rows <= 2 && !backwards && most <= cap + 1e-4, `latch: ${latched} clamps, ${rows} shove row a step, at most ${(most / DT).toFixed(0)} u/s2 (${(cap / DT).toFixed(0)} allowed), never backwards`);
  player(w, x, 0, 300, 0); for (const e of step(w)) if (e[0] === L.E_LATCH && !e[6]) off++;
  check(off === latched, `latch: ${off} of ${latched} let go (timer or a fast player)`);
}

// ---- dropped attacks and hold fire
{
  for (const [what, spoil] of [['tumbling', (w, i) => { w.body.TUMBLE[i] = 3; }], ['flung', (w, i) => { w.body.FLUNG[i] = 3; }],
    ['dead', (w, i) => { w.mark.FLAGS[i] |= L.FLAG_DEAD; }], ['held', (w, i) => { w.call.hold(i); }], ['nosteer', (w, i) => { w.mark.FLAGS[i] |= L.FLAG_NOSTEER; }]]) {
    let actions = 0, ok = true, offs = 0;
    for (const kind of [1, 2, 3, 5, 6, 7]) {
      const w = bare(world()), i = enemy(w, kind, PLACE[kind], 0);
      player(w, 0, 0, 0, 0); step(w); ok &&= w.mark.PHASE[i] === L.WINDUP; spoil(w, i);
      w.call.begin(); w.call.grid(); w.call.attack(); w.drain((t) => { if (t === L.E_FIRED || t === L.E_STRIKE || t === L.E_BLAST) actions++; });
      ok &&= w.mark.PHASE[i] === L.IDLE;
    }
    const w = bare(world()), i = enemy(w, 4, 30, 0);
    for (let t = 0; t < 60 && w.mark.PHASE[i] !== L.LATCHED; t++) { player(w, 0, 0, 0, 0); step(w); }
    spoil(w, i); w.call.begin(); w.call.grid(); w.call.attack(); w.drain((t, s, g, x, z, a, b) => { if (t === L.E_LATCH && !b) offs++; });
    check(ok && actions === 0 && offs === 1 && w.mark.PHASE[i] === L.IDLE, `${what}: every warning and a clamp dropped (${actions} actions, ${offs} let-go row)`);
  }
  const w = bare(world()); w.f[L.F_HUNT] = 0; for (const k of [1, 2, 3, 4, 5, 6, 7]) enemy(w, k, PLACE[k], 0);
  let tells = 0; for (let t = 0; t < 300; t++) { player(w, 0, 0, 0, 0); tells += step(w).filter((e) => e[0] === L.E_TELL).length; }
  check(tells === 0, `hold fire: ${tells} warnings in 300 steps`);
}

// ---- hold fire keeps the spread: nothing comes due while it is held
{
  const w = bare(world());
  for (let n = 0; n < 100; n++) { const a = n * 0.0628, i = w.call.spawn(1, L.ENEMY, Math.cos(a) * 150, Math.sin(a) * 150, 0, 0, 1, 0); w.body.INVM[i] = 0; }
  set(w, 1, { ACCEL: 0 }); w.drain(() => {}); w.f[L.F_HUNT] = 0;
  for (let t = 0; t < 300; t++) { player(w, 0, 0, 0, 0); step(w); }
  w.f[L.F_HUNT] = 1; const per = new Map();
  for (let t = 0; t < 200; t++) { player(w, 0, 0, 0, 0); for (const e of step(w)) if (e[0] === L.E_TELL && per.size < 1e9) per.set(e[1], per.get(e[1]) ?? t); }
  const count = {}; for (const t of per.values()) count[t] = (count[t] || 0) + 1;
  const most = Math.max(...Object.values(count)), steps = Object.keys(count).length;
  check(per.size === 100 && steps > 40 && most < 10, `after 5 s of held fire: 100 first warnings spread over ${steps} steps, at most ${most} on one`);
}

// ---- the spread holds when a wave flies in from out of range, and after many attacks are broken at once
{
  const first = (w, steps, at) => { const seen = new Map(); for (let t = 0; t < steps; t++) { at(t); for (const e of step(w)) if (e[0] === L.E_TELL && !seen.has(e[1])) seen.set(e[1], t); }
    const count = {}; for (const t of seen.values()) count[t] = (count[t] || 0) + 1; return { n: seen.size, steps: Object.keys(count).length, most: Math.max(...Object.values(count)) }; };
  const w = bare(world()); for (let n = 0; n < 100; n++) w.body.INVM[w.call.spawn(1, L.ENEMY, 1000 + Math.cos(n * 0.0628) * 5, Math.sin(n * 0.0628) * 5, 0, 0, 1, 0)] = 0;
  set(w, 1, { ACCEL: 0 }); w.drain(() => {});
  const a = first(w, 900, (t) => player(w, Math.min(1000, t * 2), 0, t < 500 ? 120 : 0, 0));
  check(a.n === 100 && a.steps > 30 && a.most <= 10, `arrival from out of range: 100 first warnings over ${a.steps} steps, at most ${a.most} on one`);
  const v = bare(world()); set(v, 1, { ACCEL: 0 }); const ids = [];
  for (let n = 0; n < 100; n++) ids.push(enemy(v, 1, Math.cos(n * 0.0628) * 150, Math.sin(n * 0.0628) * 150));
  v.drain(() => {}); player(v, 0, 0, 0, 0); step(v); ids.forEach((i) => { v.body.TUMBLE[i] = 0.5; });
  const b = first(v, 600, () => player(v, 0, 0, 0, 0));
  check(b.n === 100 && b.steps > 40 && b.most <= 10, `100 warnings broken on one step: back over ${b.steps} steps, at most ${b.most} on one`);
}

// ---- rams whose led point is out of reach (a fleeing target) must not all charge when it stops
{
  const w = bare(world()); for (let n = 0; n < 100; n++) { const d = 100 + n % 100; w.body.INVM[w.call.spawn(2, L.ENEMY, Math.cos(n * 0.0628) * d, Math.sin(n * 0.0628) * d, 0, 0, 1, 0)] = 0; }
  set(w, 2, { ACCEL: 0 }); w.drain(() => {}); const seen = new Map(); let fleeing = 0;
  for (let t = 0; t < 600; t++) { player(w, 0, 0, 0, 0); if (t < 300) w.f[L.F_AIMVX] = 400; for (const e of step(w)) if (e[0] === L.E_TELL && !seen.has(e[1])) { seen.set(e[1], t); if (t < 300) fleeing++; } }
  const count = {}; for (const t of seen.values()) count[t] = (count[t] || 0) + 1; const steps = Object.keys(count).length, most = Math.max(...Object.values(count));
  check(seen.size === 100 && fleeing === 0 && steps > 30 && most <= 10, `rams held off by a fleeing target: 100 first warnings over ${steps} steps once it stops, at most ${most} on one`);
}

// ---- a latcher goes for the lure, not the player
{
  const w = bare(world()), i = enemy(w, 4, 430, 0); let steps = 0, atLure = 0, clamps = 0;
  for (let t = 0; t < 120; t++) { player(w, 0, 0, 0, 0); w.f[L.F_AIMX] = 400; for (const e of step(w)) if (e[0] === L.E_LATCH) clamps++;
    if (w.mark.PHASE[i] === L.WINDUP || w.mark.PHASE[i] === L.STRIKE) { steps++; if (w.body.TELEX[i] === 400) atLure++; } }
  check(steps > 36 && atLure === steps && clamps === 0, `lure: a latcher aims at it, not the player (${atLure} of ${steps} attacking steps, ${clamps} clamps)`);
}

// ---- no tunnelling: 900 u/s (15 units a step) against small bodies, across grid cell edges
{
  let want = 0, got = 0, wantOut = 0, gotOut = 0, wrong = 0;
  for (const radius of [6, 12]) {
    for (let n = 0; n < 200; n++) {
      const w = bare(world()); set(w, 1, { ACCEL: 0, DRAG: 0, SPEED: 1000 }); const far = 40 + (n % 17) * 3.1, off = ((n % 41) - 20) / 20 * (radius + 6), bx = 37 + (n * 13) % 97, closing = n % 3 ? 0 : 400;
      const i = w.call.spawn(1, L.ENEMY, bx + far + closing * 0.2, off, -closing, 0, 1, 0); w.body.RAD[i] = radius; w.body.HULL[i] = 999; w.drain(() => {});
      const shoot = (team, x, z, vx) => { const at = w.h[L.H_QN]++; for (let c = 0; c < L.Q_COLS; c++) w.q[c * w.caps.shots + at] = 0; w.shot.Q_X[at] = x; w.shot.Q_Z[at] = z; w.shot.Q_VX[at] = vx; w.shot.Q_LIFE[at] = 1; w.shot.Q_DAMAGE[at] = 1; w.shot.Q_TEAM[at] = team; };
      shoot(0, bx, 0, 900);
      let light = 0;
      w.f[L.F_HUNT] = 0; player(w, -999, 0, 0, 0);
      for (let t = 0; t < 30; t++) light += step(w).filter((e) => e[0] === L.E_HURT).length;
      const inside = Math.abs(off) < radius - 0.01; if (inside) { want++; if (light === 1) got++; }
      if (Math.abs(off) > radius + 0.01 && light) wrong++;
      // the same against an outside body (the player) of that size
      w.call.free(i); w.h[L.H_QN] = 0; w.out.O_R[0] = radius; player(w, bx + far, off, 0, 0);
      shoot(1, bx, 0, 900);
      let out = 0; for (let t = 0; t < 30; t++) out += step(w).filter((e) => e[0] === L.E_SHOTHIT).length;
      if (inside) { wantOut++; if (out === 1) gotOut++; }
    }
  }
  check(got === want && gotOut === wantOut && wrong === 0, `900 u/s: ${got}/${want} light and ${gotOut}/${wantOut} outside bodies hit once, ${wrong} false hits`);
}

// ---- pierce, solids, lobs on light bodies, full table, outside damage
{
  const shoot = (w, o) => { const at = w.h[L.H_QN]++; for (let c = 0; c < L.Q_COLS; c++) w.q[c * w.caps.shots + at] = 0; for (const [k, v] of Object.entries(o)) w.shot[`Q_${k}`][at] = v; };
  const w = bare(world()); w.f[L.F_HUNT] = 0; player(w, -999, 0, 0, 0);
  set(w, 1, { ACCEL: 0, DRAG: 0 });
  const ids = [30, 36, 60, 90].map((x) => w.call.spawn(1, L.ENEMY, x, 0, 0, 0, 1, 0)); ids.forEach((i) => { w.body.HULL[i] = 99; w.body.INVM[i] = 0; }); w.drain(() => {});
  shoot(w, { X: 0, VX: 900, LIFE: 1, DAMAGE: 5, PIERCE: 2 });
  for (let t = 0; t < 30; t++) step(w);
  const hulls = ids.map((i) => 99 - w.body.HULL[i]);
  check(hulls.join() === '5,5,5,0' && w.h[L.H_QN] === 0, `pierce 2: three bodies struck once each, the fourth not (${hulls.join()})`);
  // A collision can throw a pierced body back in front of the same shot; it must not be struck a second time.
  { const v = bare(world()); v.f[L.F_HUNT] = 0; set(v, 1, { ACCEL: 0, DRAG: 0 }); player(v, -999, 0, 0, 0);
    const i = v.call.spawn(1, L.ENEMY, 40, 0, 0, 0, 1, 0); v.body.HULL[i] = 99; v.drain(() => {});
    shoot(v, { X: 0, VX: 900, LIFE: 1, DAMAGE: 5, PIERCE: 9 });
    let hurts = 0; for (let t = 0; t < 60; t++) { const now = step(v).filter((e) => e[0] === L.E_HURT).length; if (now && !hurts) v.body.X[i] = v.shot.Q_X[0] + 40; hurts += now; }
    check(hurts === 1, `pierce: a body thrown back in front of the shot is struck ${hurts} time(s)`); }
  w.out.O_X[1] = 45; w.out.O_Z[1] = 0; w.out.O_R[1] = 8; w.out.O_KIND[1] = 4; w.h[L.H_ON] = 2;
  shoot(w, { X: 0, VX: 900, LIFE: 1, DAMAGE: 5, PIERCE: 9 });
  let solid = 0; for (let t = 0; t < 30; t++) solid += step(w).filter((e) => e[0] === L.E_SHOTHIT && e[5] === 1).length;
  const after = ids.map((i) => 99 - w.body.HULL[i]);
  check(solid === 1 && after.join() === '10,10,5,0' && w.h[L.H_QN] === 0, `a solid stops a piercing shot: in front struck again, behind not (${after.join()})`);
  w.h[L.H_ON] = 1;
  // The rock pushed the near pair aside (real collisions); put them back for the lob.
  ids.forEach((i, at) => { w.body.X[i] = [30, 36, 60, 90][at]; w.body.Z[i] = 0; w.body.VX[i] = 0; });
  shoot(w, { X: 0, VX: 300, LIFE: 0.2, DAMAGE: 7, STYLE: 2, BLAST: 14, TX: 60, TZ: 0 });
  let landed = -1, where = null; for (let t = 0; t < 30; t++) for (const e of step(w)) if (e[0] === L.E_BLAST) { landed = t + 1; where = [e[3], e[4]]; check(e[1] === -1 && e[11] === 0, `lob burst names no body (slot ${e[1]}) and its team (${e[11]})`); }
  const lob = ids.map((i) => 99 - w.body.HULL[i]);
  check(landed === 12 && where.join() === '60,0' && lob.join() === '10,17,12,0', `lob: lands after ${landed} steps at ${where}, hurts only inside its radius (${lob.join()})`);
  const i = ids[3], gen = w.mark.GEN[i];
  check(w.call.hit(i, gen, 9, L.C_SHOT, 1) === 9 && w.body.CREDIT[i] === 5, 'bt_hit: returns hull lost and credits');
  w.call.free(i); const j = w.call.spawn(1, L.ENEMY, 0, 0, 0, 0, 1, 0);
  check(j === i && w.call.hit(i, gen, 9, L.C_SHOT, 1) === 0 && w.body.HULL[j] === 16, 'bt_hit: a stale gen is refused after the row is reused');
  const full = bare(world()); for (let n = 0; n < full.caps.shots; n++) shoot(full, { X: 9999, LIFE: 99 }); enemy(full, 1, 150, 0);
  for (let t = 0; t < 90; t++) { player(full, 0, 0, 0, 0); step(full); }
  check(full.h[L.H_QDROP] === 3, `full shot table: ${full.h[L.H_QDROP]} refused rounds counted`);
}

// ---- the crowd: 500 of all patterns for 3,000 steps
function long() {
  const told = new Map(), acting = [], bad = { nan: 0, unwarned: 0, short: 0 }, seen = {};
  let peakTell = 0, peakAct = 0, peakBusy = 0, actions = 0;
  const tells = [];
  const r = battle(500, 3000, {
    onStep: (w, t, events) => {
      for (const e of events) {
        const [type, slot, gen, , , a, b, c] = e, key = `${slot}:${gen}`;
        if (type === L.E_TELL) { told.set(key, { t, need: b }); tells.push([t, key]); seen[a] = (seen[a] || 0) + 1; }
        // A lob's burst has no body of its own; its E_FIRED was checked.
        const blast = type === L.E_BLAST && a !== kv(w, 3, 'BLAST');
        if (type === L.E_FIRED || type === L.E_STRIKE || blast || (type === L.E_LATCH && b === 1)) {
          const x = told.get(key); actions++; acting.push([t, key]);
          if (!x) bad.unwarned++; else if ((t - x.t) * DT < x.need - 1e-6) bad.short++;
        }
      }
      // A warning covers one attack: once the body is idle or resting again, the next action needs a new one.
      for (let i = 0; i < w.h[L.H_BHIGH]; i++) if (w.mark.PHASE[i] === L.IDLE || w.mark.PHASE[i] === L.RECOVER) told.delete(`${i}:${w.mark.GEN[i]}`);
      while (tells.length && tells[0][0] <= t - 60) tells.shift();
      while (acting.length && acting[0][0] <= t - 60) acting.shift();
      if (t % 10 === 0) {
        peakTell = Math.max(peakTell, new Set(tells.map((x) => x[1])).size);
        peakAct = Math.max(peakAct, new Set(acting.map((x) => x[1])).size);
      }
      let busy = 0;
      for (let i = 0; i < w.h[L.H_BHIGH]; i++) {
        if (!w.mark.CLASS[i]) continue;
        if (w.mark.PHASE[i] === L.WINDUP || w.mark.PHASE[i] === L.STRIKE || w.mark.PHASE[i] === L.LATCHED) busy++;
        for (let c = 0; c < L.B_COLS; c++) if (!Number.isFinite(w.b[c * w.caps.bodies + i])) bad.nan++;
      }
      for (let c = 0; c < L.Q_COLS; c++) for (let i = 0; i < w.h[L.H_QN]; i++) if (!Number.isFinite(w.q[c * w.caps.shots + i])) bad.nan++;
      peakBusy = Math.max(peakBusy, busy);
    },
  });
  return { ...r, bad, seen, peakTell, peakAct, peakBusy, actions };
}
{
  const a = long(), b = long();
  const da = await digest(a.w), db = await digest(b.w);
  check(da === db && a.events === b.events, `repeat: table ${da} / ${db}, event stream ${a.events} / ${b.events}`);
  const h = a.w.h;
  check(!h[L.H_EDROP] && !h[L.H_REFUSED] && !h[L.H_QDROP], `3,000 steps: H_EDROP ${h[L.H_EDROP]}, H_REFUSED ${h[L.H_REFUSED]}, H_QDROP ${h[L.H_QDROP]}`);
  check(a.bad.nan === 0, `no NaN (${a.bad.nan})`);
  check(a.bad.unwarned === 0 && a.bad.short === 0, `${a.actions} attack actions: ${a.bad.unwarned} without a warning, ${a.bad.short} with a short one`);
  check([1, 2, 3, 4, 5, 6, 7].every((k) => a.seen[k] > 0), `warnings by pattern: ${Object.entries(a.seen).map(([k, v]) => `${NAMES[k]} ${v}`).join(', ')}`);
  check(a.peakAct > 20, `in one second: up to ${a.peakTell} bodies start a warning and ${a.peakAct} act; up to ${a.peakBusy} mid-attack at once`);
}
assert.deepEqual(chk.bad, []);
});
