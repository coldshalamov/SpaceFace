// Telekinesis as the friend does it: its arms leave the eye, run round the very edge of every box you draw and take
// hold of what is inside; on the throw they go with it, and come home. No screen, no three.js, no game state and no
// clock. livingPointer.js draws it, targetReticle.js says where the boxes and the bodies are.
//
//   SIDES    two streams round each box, one each way, their outer lane on the edge itself. Every box gets the same
//            light, so a small one is a thick cord and a wide one a thin thread: as strong as it will throw.
//   LEAD     the arm from the eye to the nearest part of a box already drawn.
//   HAND     on each body the throw would take: an arm in from the side, and five fingers.
//   LEAN     with a direction there, the palms go behind, and a few specks run ahead as far as it will really go.
//   FEELERS  in a box with nobody in it, four short ones feel about.
//   FLING    thrown, the sides leave the box and string out behind whoever went, hands still on them; then all of it
//            turns round and comes back to the eye.

import { digit, hash } from './friendPull.js';

const TAU = Math.PI * 2;
const clamp01 = (v) => (v > 0 ? (v < 1 ? v : 1) : 0);
const smooth = (v) => { const t = clamp01(v); return t * t * (3 - 2 * t); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export const GRIP = Object.freeze({
  boxes: 7,             // six to hold and the one being drawn
  bodies: 32,
  lead: 22, feelers: 4, feeler: 9, windup: 22,
  hands: 480,           // specks the hands share
  runS: 0.32,           // on with the load this long
  homeS: 0.42, lateS: 0.14,
  total: 0.9,
  growS: 0.13, shutS: 0.09, letS: 0.16,
  y: 2,
});
const P = GRIP, B = P.boxes, N = P.bodies;
/** Specks round each of `n` boxes, and on each of `n` bodies. */
export const sideGrains = (n) => (n <= 2 ? 132 : n <= 4 ? 88 : 58);
export const handGrains = (n) => Math.max(15, Math.min(36, Math.floor(P.hands / Math.max(1, n))));
const leanGrains = (n) => (n <= 8 ? 14 : n <= 16 ? 8 : 4);
export const GRIP_GRAINS = B * (58 + P.lead + P.feelers * P.feeler) + P.hands + N * 4 + P.windup + 120;
/** How far in from the edge the cord reaches, for a box this big. */
export const cordWidth = (w, h) => Math.min(1700 / Math.max(1, 2 * (w + h)), 11, 0.24 * Math.min(w, h));

/** The caller fills boxes (`seat`), bodies (`hold`), the throw and the clip every frame, in the drawing's own frame. */
export function createGrip() {
  const g = {
    on: false, aiming: false, drawing: false, boxes: 0, n: 0, since: -1, flung: false, ux: 1, uz: 0, aimed: false,
    windup: { on: false, x: 0, z: 0 }, clip: { ok: false, x0: 0, z0: 0, x1: 0, z1: 0 },
    x0: new Float64Array(B), z0: new Float64Array(B), x1: new Float64Array(B), z1: new Float64Array(B), grown: new Float32Array(B),
    used: new Uint8Array(N), id: new Array(N).fill(null), gen: new Array(N).fill(null), thrown: new Uint8Array(N),
    x: new Float64Array(N), y: new Float64Array(N), z: new Float64Array(N), r: new Float32Array(N), heavy: new Uint8Array(N), long: new Float32Array(N),
    age: new Float32Array(N), let: new Float32Array(N),
  };
  const way = new Float32Array(N), seen = new Uint8Array(N), rx = new Float64Array(N), rz = new Float64Array(N), sx = new Float64Array(N), sz = new Float64Array(N);
  const crew = new Uint8Array(B), pulls = new Uint8Array(B * N); // who went out of each box
  let T = 0, E = null, px = 0.3;

  const slotOf = (id) => { for (let i = 0; i < N; i++) if (g.used[i] && g.let[i] < 0 && g.id[i] === id) return i; return -1; };
  g.holds = (id) => slotOf(id) >= 0;
  g.slot = slotOf;
  /** A new frame of aiming: everything still wanted is said again. */
  g.aim = () => {
    if (!g.aiming) { g.boxes = 0; g.grown.fill(0); g.used.fill(0); g.id.fill(null); g.thrown.fill(0); }
    g.on = g.aiming = true; g.since = -1; g.flung = g.aimed = g.windup.on = g.drawing = false; seen.fill(0);
  };
  g.seat = (i, x0, z0, x1, z1) => {
    if (i >= B) return;
    if (i >= g.boxes) g.grown[i] = 0;
    g.x0[i] = Math.min(x0, x1); g.x1[i] = Math.max(x0, x1); g.z0[i] = Math.min(z0, z1); g.z1[i] = Math.max(z0, z1);
  };
  g.hold = (id, gen, x, y, z, r, heavy, long) => {
    let i = slotOf(id);
    if (i < 0) {
      for (i = 0; i < N && g.used[i]; i++);
      if (i === N) return -1;
      g.used[i] = 1; g.id[i] = id; g.gen[i] = gen; g.let[i] = -1; g.age[i] = 0; g.thrown[i] = 0; way[i] = NaN;
    }
    seen[i] = 1; g.x[i] = x; g.y[i] = y; g.z[i] = z; g.r[i] = r; g.heavy[i] = heavy ? 1 : 0; g.long[i] = long;
    return i;
  };
  /** That was all of them: what was not said again is let go. */
  g.sealed = (boxes) => { g.boxes = Math.min(B, boxes); for (let i = 0; i < N; i++) if (g.used[i] && !seen[i] && g.let[i] < 0) g.let[i] = 0; };
  /** Aiming is over. `flung`: it was a throw, along (ux, uz); say who went with `went`. */
  g.release = (flung, ux = 0, uz = 0) => {
    if (!g.on) return;
    if (g.aiming) g.since = 0;
    g.aiming = false; g.windup.on = false;
    if (flung) { g.flung = true; g.ux = ux; g.uz = uz; }
    for (let i = 0; i < N; i++) { rx[i] = g.x[i]; rz[i] = g.z[i]; }
    crew.fill(0);
  };
  g.went = (i) => {
    if (i < 0) return;
    g.thrown[i] = 1;
    for (let b = 0; b < g.boxes; b++) if (g.x[i] >= g.x0[b] && g.x[i] <= g.x1[b] && g.z[i] >= g.z0[b] && g.z[i] <= g.z1[b]) { pulls[b * N + crew[b]++] = i; return; }
  };
  g.end = () => { g.on = g.aiming = false; g.since = -1; g.boxes = 0; g.used.fill(0); g.id.fill(null); };
  g.reproject = (dx, dz) => {
    for (let i = 0; i < B; i++) { g.x0[i] += dx; g.x1[i] += dx; g.z0[i] += dz; g.z1[i] += dz; }
    for (let i = 0; i < N; i++) { g.x[i] += dx; g.z[i] += dz; rx[i] += dx; rz[i] += dz; }
  };

  // ---- drawing it ----------------------------------------------------------------------------------------------
  let ex = 0, ez = 0, tx = 1, tz = 0, inX = 0, inZ = 1; // a place on a box's edge, the way along it and the way in
  function edge(b, p) {
    const w = g.x1[b] - g.x0[b], h = g.z1[b] - g.z0[b], L = 2 * (w + h);
    let d = (p - Math.floor(p)) * L;
    if (d < w) { ex = g.x0[b] + d; ez = g.z0[b]; tx = 1; tz = 0; inX = 0; inZ = 1; return L; }
    if ((d -= w) < h) { ex = g.x1[b]; ez = g.z0[b] + d; tx = 0; tz = 1; inX = -1; inZ = 0; return L; }
    if ((d -= h) < w) { ex = g.x1[b] - d; ez = g.z1[b]; tx = -1; tz = 0; inX = 0; inZ = -1; return L; }
    d -= w; ex = g.x0[b]; ez = g.z1[b] - d; tx = 0; tz = -1; inX = 1; inZ = 0; return L;
  }
  /** The part of a box's edge nearest to a point. */
  function nearest(b, x, z) {
    const cx = Math.min(g.x1[b], Math.max(g.x0[b], x)), cz = Math.min(g.z1[b], Math.max(g.z0[b], z));
    const l = cx - g.x0[b], r = g.x1[b] - cx, u = cz - g.z0[b], d = g.z1[b] - cz, m = Math.min(l, r, u, d);
    ex = m === l ? g.x0[b] : m === r ? g.x1[b] : cx; ez = m === l || m === r ? cz : m === u ? g.z0[b] : g.z1[b];
  }
  const along = (b) => { // where that is, as a share of the way round
    const w = g.x1[b] - g.x0[b], h = g.z1[b] - g.z0[b], L = 2 * (w + h) || 1;
    return (ez === g.z0[b] ? ex - g.x0[b] : ex === g.x1[b] ? w + ez - g.z0[b] : ez === g.z1[b] ? w + h + g.x1[b] - ex : 2 * w + h + g.z1[b] - ez) / L;
  };
  const shine = (o, w, a, heat, violet, cyan) => { o.w = -w * E.scale; o.a = a; o.heat = heat; o.violet = violet; o.cyan = cyan; o.white = 0; };
  /** From (ax, az) to (bx, bz), `s` of the way, bowed `bow` to one side. */
  function strand(o, ax, ay, az, bx, by, bz, s, bow, half) {
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1, m = Math.sin(Math.PI * s) * bow, t = Math.cos(Math.PI * s) * Math.PI * bow / l;
    const hx = dx / l - dz / l * t, hz = dz / l + dx / l * t, n = half / (Math.hypot(hx, hz) || 1);
    o.x = ax + dx * s - dz / l * m; o.z = az + dz * s + dx / l * m; o.y = ay + (by - ay) * s; o.hx = hx * n; o.hz = hz * n; o.hy = 0;
  }

  function side(o, b, k, K, from, grown, L, cord) {
    const turn = k & 1 ? 1 : -1, lane = hash(k, b) ** 1.6, outer = k % 3 === 0 ? 0 : lane;
    const reach = 0.5 * ((k >> 1) + 0.5) / (K >> 1), flow = E.still ? 0 : T * 30 / L * 0.5, h = (reach + flow) % 0.5;
    edge(b, from + turn * h * grown);
    const half = Math.min(0.55 * L / K * 2 + 0.6 * px, (3.4 + 1.2 * cord) * px), deep = outer * cord;
    o.x = ex + inX * deep; o.z = ez + inZ * deep; o.y = P.y + (k % 3) * 0.6; o.hx = tx * turn * half; o.hz = tz * turn * half; o.hy = 0;
    const beat = E.still ? 0.3 : Math.max(0, Math.cos((h * 4 - T * 1.1 + b * 0.3) * TAU)) ** 6, thick = clamp01((cord - 1.5) / 5.5);
    shine(o, (outer ? 0.85 : 1.15) + 1.1 * thick + 0.8 * beat, (outer ? 0.4 + 0.3 * thick : 0.85) + 0.15 * beat, 0.14 + 0.3 * thick + 0.45 * beat, 0.1 + 0.55 * thick * (0.4 + lane), 0.55 + 0.45 * (1 - lane));
  }

  function hand(o, i, k, K) {
    const m = Math.round(K * 0.36), r = g.r[i], tall = g.y[i] + Math.max(2, r * 0.4), since = g.age[i], ux = Math.cos(way[i]), uz = Math.sin(way[i]);
    if (k < m) {
      // The arm to it: in from the side of the box, or, once thrown, trailing back to where it was let go.
      const flow = (k + 0.5) / m + (E.still ? 0 : T * 0.9 + hash(i, 2)), s = flow - Math.floor(flow), bx = g.x[i] - ux * r, bz = g.z[i] - uz * r;
      strand(o, sx[i], g.since >= 0 ? tall : P.y, sz[i], bx, tall, bz, s * (E.still ? 1 : smooth(since / P.growS * 1.5)), (i & 1 ? 1 : -1) * Math.min(9, 0.12 * Math.hypot(bx - sx[i], bz - sz[i])), 3.6 * px);
      shine(o, 1 + 0.7 * s, smooth(Math.hypot(bx - sx[i], bz - sz[i]) / (9 * px)) * smooth(s * 7) * 0.85, 0.2 + 0.3 * s, 0.2 + 0.6 * s, 1 - 0.5 * s);
      return;
    }
    const count = K - m, digits = count >= 20 ? 5 : 3, j = k - m, d = j % digits, rows = Math.ceil(count / digits), w = (((j / digits) | 0) + 0.75) / rows;
    const q = (d - (digits - 1) / 2) / ((digits - 1) / 2), c = clamp01(since / P.shutS), shut = E.still ? 1 : 1 - (1 - c) ** 3 * (1 - 1.6 * c), span = Math.min(1, 40 * px / r);
    const work = E.still ? 0 : 0.04 * Math.sin(T * 5 + i * 1.9 + d * 1.3), tip = smooth((w - 0.6) / 0.35), dull = g.heavy[i] && g.aimed;
    digit(o, q, w * shut * (1 + work), g.x[i], tall, g.z[i], r, way[i], dull ? 0.55 : 0, span, Math.min(4.6 * px, r * 0.75 * span / rows), px);
    shine(o, 2.2 - 0.9 * w, dull ? 0.6 : 0.95, dull ? 0.08 : 0.25 + 0.45 * tip, dull ? 0.45 : 0.9 - 0.4 * tip, dull ? 0.1 : 0.45);
  }

  function lean(o, i, k, K) {
    const flow = (k + hash(k, i)) / K + (E.still ? 0 : T * 1.3), s = flow - Math.floor(flow), from = g.r[i] * 1.2 + 3 * px, d = from + Math.max(0, g.long[i] - from) * s;
    o.x = g.x[i] + g.ux * d; o.z = g.z[i] + g.uz * d; o.y = g.y[i] + Math.max(2, g.r[i] * 0.4);
    const half = (2.4 + 1.6 * s) * px, a = g.long[i] > from + 4 * px ? 1 : 0;
    o.hx = g.ux * half; o.hz = g.uz * half; o.hy = 0;
    shine(o, 1.1 + 0.9 * s, a * (g.heavy[i] ? 0.4 : 0.8) * smooth(s * 6) * smooth((1 - s) * 9), 0.2 + 0.5 * s, 0.35, 1 - 0.3 * s);
  }

  /** Out of the box and into the arm behind body `i`. */
  function follow(o, i, k) {
    const e = smooth((g.since - 0.03 * hash(k, 3)) / 0.12), s = hash(k, 21), r = g.r[i], ox = o.x, oz = o.z, oy = o.y, hx = o.hx, hz = o.hz;
    const x = g.x[i] - g.ux * r, z = g.z[i] - g.uz * r, tall = g.y[i] + Math.max(2, r * 0.4), l = Math.hypot(x - sx[i], z - sz[i]), wide = Math.min(r * 0.7, 5) * (0.35 + 0.65 * s);
    strand(o, sx[i], tall, sz[i], x, tall, z, s, (i & 1 ? 1 : -1) * Math.min(7, 0.1 * l), 4.5 * px);
    const c = Math.sin(s * 9 - T * 9 + (k % 3) * TAU / 3) * wide; o.x -= g.uz * c; o.z += g.ux * c;
    o.x = ox + (o.x - ox) * e; o.y = oy + (o.y - oy) * e; o.z = oz + (o.z - oz) * e; o.hx = hx + (o.hx - hx) * e; o.hz = hz + (o.hz - hz) * e;
    o.violet += (0.6 * s - o.violet) * e; o.heat += (0.2 + 0.4 * s - o.heat) * e; o.a *= 1 - 0.3 * e;
  }
  /** Home to the eye, all of one arm by the same road. `late` is when it turns, `arm` which it is. */
  function home(o, k, late, arm) {
    const h = (g.since - late - P.lateS * hash(k, 9)) / P.homeS;
    if (h >= 1) { o.a = 0; return; }
    if (h <= 0) return;
    const at = h * h * (1.9 - 0.9 * h), c = E.hand, q = smooth(h * 3), x = o.x, y = o.y, z = o.z, hx = o.hx, hz = o.hz, far = Math.hypot(c.x - x, c.z - z);
    strand(o, x, y, z, c.x, c.y, c.z, at, ((arm & 1 ? 1 : -1) * 0.16 + 0.05 * (hash(k, 11) - 0.5)) * far, (2.5 + 4.5 * Math.sin(Math.PI * h)) * px);
    o.hx = hx + (o.hx - hx) * q; o.hz = hz + (o.hz - hz) * q;
    o.w += (-(1 + 0.8 * hash(k, 4)) * E.scale - o.w) * q; o.a = (o.a + ((hash(k, 14) > 0.5 ? 0.65 : 0.2) - o.a) * q) * smooth((1 - h) * 5); o.heat += (0.35 - o.heat) * q; o.violet *= 1 - 0.7 * q;
  }

  /** `dt` is the pilot's own time: you aim while the world all but stands still. */
  // The blue bell only needs the lifetime of the selection and the released bodies.
  g.advance = (dt, still) => {
    if (!g.on) return;
    if (g.since >= 0) {
      g.since += dt;
      if (still || g.since > P.total) { g.end(); return; }
    }
    for (let i = 0; i < N; i++) if (g.used[i]) {
      g.age[i] += dt;
      if (g.let[i] >= 0 && ((g.let[i] += dt) > P.letS || still)) g.used[i] = 0;
    }
  };
  g.draw = (env, dt, o, put, lens, into, half = false) => {
    E = env; px = E.wpp * E.scale; T = E.still ? 0 : T + dt;
    const out = g.since >= 0, ship = env.ship, c = env.hand, by = half ? 2 : 1, clip = g.clip;
    if (out) { g.since += dt; if (E.still || g.since > P.total) { g.end(); return; } }
    const keep = () => {
      if (clip.ok && !out && (o.x < clip.x0 || o.x > clip.x1 || o.z < clip.z0 || o.z > clip.z1)) return; // never under the bar
      const d = Math.hypot(o.x - ship.x, o.z - ship.z) / ship.r;
      if (d < 1.4) o.a *= 0.25 + 0.75 * smooth((d - 0.95) / 0.45);
      if (o.a > 0.004) put(o, lens, into);
    };
    g.n = 0; for (let i = 0; i < N; i++) if (g.used[i]) g.n++;
    if (out) for (let i = 0; i < N; i++) if (g.used[i]) { // what trails behind it, back toward where it was let go
      const dx = g.x[i] - rx[i], dz = g.z[i] - rz[i], l = Math.hypot(dx, dz), m = l > 60 ? 1 - 60 / l : 0;
      sx[i] = rx[i] - g.ux * g.r[i] + dx * m; sz[i] = rz[i] - g.uz * g.r[i] + dz * m;
    }
    const K = sideGrains(g.boxes);
    for (let b = 0; b < g.boxes; b++) {
      const w = g.x1[b] - g.x0[b], h = g.z1[b] - g.z0[b], drawn = g.drawing && b === g.boxes - 1;
      if (!(w > 0.1) || !(h > 0.1)) continue;
      g.grown[b] = E.still || drawn ? 1 : Math.min(1, g.grown[b] + dt / P.growS);
      nearest(b, c.x, c.z);
      const nx = ex, nz = ez, L = 2 * (w + h), cord = cordWidth(w, h), from = g.grown[b] < 1 ? along(b) : 0, grown = smooth(g.grown[b]);
      for (let k = 0; k < K; k += by) {
        side(o, b, k, K, from, grown, L, cord);
        if (out) { const i = crew[b] ? pulls[b * N + k % crew[b]] : -1; if (i >= 0) follow(o, i, k); home(o, k, i >= 0 ? P.runS : 0, i >= 0 ? i : b); }
        keep();
      }
      const gap = Math.hypot(nx - c.x, nz - c.z);
      if (!drawn && !out && gap > 12 * px) for (let k = 0; k < P.lead; k += by) {
        const flow = (k + 0.5) / P.lead + (E.still ? 0 : T * 0.7), s = flow - Math.floor(flow);
        strand(o, c.x, c.y, c.z, nx, P.y, nz, s, (b & 1 ? -1 : 1) * 0.08 * gap * (k & 1 ? 1 : 0.8), Math.min(6 * px, 0.35 * gap / P.lead + 2 * px));
        shine(o, 1.1 + 0.7 * Math.sin(Math.PI * s), 0.75 * smooth(s * 7) * smooth((1 - s) * 7) * Math.min(1, 420 * px / (gap + 1)), 0.25, 0.25 * s, 1 - 0.3 * s); keep();
      }
      let empty = !out;
      for (let i = 0; i < N && empty; i++) if (g.used[i] && g.x[i] > g.x0[b] && g.x[i] < g.x1[b] && g.z[i] > g.z0[b] && g.z[i] < g.z1[b]) empty = false;
      if (empty) for (let f = 0; f < P.feelers; f++) {
        const u = f & 1 ? w : h, ix = f === 1 ? 1 : f === 3 ? -1 : 0, iz = f === 0 ? 1 : f === 2 ? -1 : 0;
        const ax = (g.x0[b] + g.x1[b]) / 2 - ix * w / 2, az = (g.z0[b] + g.z1[b]) / 2 - iz * h / 2, long = Math.min(0.34 * u, 46 * px);
        for (let k = 0; k < P.feeler; k += by) {
          const s = (k + 0.5) / P.feeler, sway = E.still ? 2 * s * s : s * s * 7 * Math.sin(T * 2.3 - s * 2.5 + f * 1.7), d = long * s;
          o.x = ax + ix * d - iz * sway * px; o.z = az + iz * d + ix * sway * px; o.y = P.y; o.hx = ix * 2.6 * px; o.hz = iz * 2.6 * px; o.hy = 0;
          shine(o, 1.5 - 0.5 * s, 0.7 * (1 - 0.5 * s) * grown, 0.2 + 0.3 * s, 0.3, 0.9); keep();
        }
      }
    }
    const each = handGrains(g.n), ahead = leanGrains(g.n), turnTo = Math.atan2(g.uz, g.ux), ease = E.still ? 1 : 1 - Math.exp(-dt / 0.05);
    for (let i = 0; i < N; i++) {
      if (!g.used[i]) continue;
      g.age[i] += dt;
      if (g.let[i] >= 0) { g.let[i] += dt; if (E.still || g.let[i] > P.letS) { if (!out) { g.used[i] = 0; g.id[i] = null; } continue; } }
      if (!out) {
        let b = 0, best = Infinity; // whose side it is held from
        for (let q = 0; q < g.boxes; q++) { nearest(q, g.x[i], g.z[i]); const inside = g.x[i] >= g.x0[q] && g.x[i] <= g.x1[q] && g.z[i] >= g.z0[q] && g.z[i] <= g.z1[q], d = Math.hypot(ex - g.x[i], ez - g.z[i]) + (inside ? 0 : 1e4); if (d < best) { best = d; b = q; } }
        if (g.boxes) { nearest(b, g.x[i], g.z[i]); sx[i] = ex; sz[i] = ez; }
      }
      const want = g.aimed || g.flung ? turnTo : Math.atan2(g.z[i] - sz[i], g.x[i] - sx[i]);
      way[i] = Number.isFinite(way[i]) ? way[i] + wrap(want - way[i]) * ease : want;
      const fade = g.let[i] >= 0 ? 1 - smooth(g.let[i] / P.letS) : 1;
      for (let k = 0; k < each; k += by) { hand(o, i, k, each); o.a *= fade; if (out) home(o, k + i * 50, g.thrown[i] ? P.runS : 0, i); keep(); }
      if (g.aimed && !out && fade === 1) for (let k = 0; k < ahead; k += by) { lean(o, i, k, ahead); keep(); }
    }
    const u = g.windup;
    if (u.on && !out) for (let k = 0; k < P.windup; k += by) { // the stroke you are drawing with the left button
      const s = (k + 0.5) / P.windup, d = Math.hypot(c.x - u.x, c.z - u.z);
      strand(o, u.x, P.y, u.z, c.x, c.y, c.z, s, (k & 1 ? 1.6 : -1.6) * px, Math.min(6 * px, 0.5 * d / P.windup + px));
      shine(o, 0.9 + 1.8 * s, smooth(d / (14 * px)) * (0.45 + 0.55 * s) * smooth((1 - s) * 12), 0.2 + 0.6 * s, 0.2, 1); keep();
    }
  };
  return g;
}
