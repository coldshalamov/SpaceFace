// Shove as the friend does it: it bursts out of your hull along its own tail and strikes everything in reach at
// once, clings while each thing is knocked away, lets go of all of them together and swims home into your ship.
// No screen, no three.js, no game state and no clock. livingPointer.js draws it, targetReticle.js says who was hit.
//
//   STROKE   a stream of specks from your hull to whoever is hit, bright and thick at the head. Once it has hold,
//            more of it pours into the grip, but it stays rooted in your ship until it comes home.
//   BOUGH    neighbouring strokes leave as one limb and part on the way, so it is one creature with many hands
//            and never a fan. Left of the line to your hand they bow one way, right of it the other.
//   FRONT    the heads ride the very front the force does: the whole reach in 0.35 s. A stroke lands as it is hit.
//   SPARE    with nobody there a stroke runs on to the true edge of the reach and curls shut on nothing.
//
// Everything is worked out from the age of the cast, so a held or slowed world holds and slows it.

const TAU = Math.PI * 2;
const clamp01 = (v) => (v > 0 ? (v < 1 ? v : 1) : 0);
const smooth = (v) => { const t = clamp01(v); return t * t * (3 - 2 * t); };
const hash = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export const SHOVE = Object.freeze({
  strokes: 24,       // as many bodies as the cast names
  grains: 30,        // to a stroke
  tail: 26,          // the whole of the tail, lit from your hand to your hull for a moment
  spares: 20,        // places round the edge that are filled when nobody is there
  bough: 4,          // strokes to a limb at most
  frontS: 0.35,      // the force crosses its reach in this time (fields.js)
  clingS: 0.15,
  homeS: 0.5,
  tailS: 0.24,
  orderS: 0.42,      // the rest of the body stands straight this long
  restS: 0.5,        // with motion reduced: how long the strokes simply lie on what was hit
  total: 1.3,
});
const S = SHOVE, N = S.strokes, K = S.grains;
export const VOLLEY_GRAINS = N * K + S.tail;

/** Which way each stroke goes, and which limb it leaves your hull in. `axis` is the way to your hand. */
export function branch(bearings, axis, out = { root: [], side: [], lane: [] }) {
  const n = bearings.length, order = bearings.map((_, i) => i).sort((a, b) => wrap(bearings[a] - axis - Math.PI) - wrap(bearings[b] - axis - Math.PI) || a - b);
  out.root.length = out.side.length = out.lane.length = n;
  // Begin after the widest gap, so that no crowd is cut in two.
  let first = 0, wide = TAU / S.spares + 0.02;
  for (let k = 0; k < n; k++) {
    const gap = (bearings[order[k]] - bearings[order[(k + n - 1) % n]] + TAU * 2) % TAU;
    if (gap > wide) { wide = gap; first = k; }
  }
  for (let k = 0; k < n;) {
    const from = bearings[order[(first + k) % n]];
    let m = 1, sum = 0;
    while (m < S.bough && k + m < n) {
      const turn = wrap(bearings[order[(first + k + m) % n]] - from);
      if (turn < 0 || turn > 1.05) break;
      sum += turn; m++;
    }
    for (let q = 0; q < m; q++) { const i = order[(first + k + q) % n]; out.root[i] = from + sum / m; out.lane[i] = q / m; }
    k += m;
  }
  // A limb bows as one. Left of the line to your hand one way, right of it the other.
  for (let i = 0; i < n; i++) out.side[i] = Math.sin(out.root[i] - axis) < -1e-6 ? -1 : 1;
  return out;
}

/** One cast. The caller keeps `age`, the centre, your ship and every `x y z r` up to date, in the drawing's own frame. */
export function createVolley() {
  const v = {
    on: false, free: false, age: 0, reach: 170, axis: 0, n: 0,
    x: new Float64Array(N), y: new Float64Array(N), z: new Float64Array(N), r: new Float32Array(N),
    hit: new Uint8Array(N), heavy: new Float32Array(N), gone: new Uint8Array(N),
    bearing: new Float32Array(N), root: new Float32Array(N), side: new Int8Array(N), lane: new Float32Array(N),
    land: new Float32Array(N).fill(-1), far: new Float32Array(N), let: new Float32Array(N).fill(-1), headAt: new Float32Array(N),
    // Who it is, and where it was last seen, in the world's own numbers. Only the caller reads these.
    id: new Array(N).fill(null), gen: new Array(N).fill(null), gx: new Float64Array(N), gz: new Float64Array(N), centre: { gx: 0, gz: 0, x: 0, y: 0, z: 0 }, born: 0,
    fieldId: null,
  };
  const plan = { root: [], side: [], lane: [] };

  v.begin = ({ gx, gz, reach, axis = 0, born = 0, fieldId = null, free = false }) => {
    Object.assign(v, { on: true, free, age: 0, reach, axis, born, fieldId, n: 0 });
    v.centre.gx = gx; v.centre.gz = gz;
    v.aim([]);
  };

  /** Lay the strokes: one to each of `hits` ({ id, gen, gx, gz, y, r, mass }), nearest first, and the rest to the edge. */
  v.aim = (hits) => {
    const { gx, gz } = v.centre, bearings = [];
    const add = (bearing, x, z, y, r, hit, id, gen, mass) => {
      const i = bearings.length;
      bearings.push(bearing);
      v.gx[i] = x; v.gz[i] = z; v.y[i] = y; v.r[i] = r; v.hit[i] = hit; v.id[i] = id; v.gen[i] = gen;
      v.heavy[i] = smooth(((mass || 0) - 30) / 170); v.gone[i] = 0; v.land[i] = v.let[i] = -1; v.far[i] = 0;
    };
    for (const h of hits) {
      if (bearings.length === N) break;
      const dx = h.gx - gx, dz = h.gz - gz;
      add(Math.hypot(dx, dz) > 0.5 ? Math.atan2(dz, dx) : v.axis, h.gx, h.gz, h.y || 0, h.r || 5, 1, h.id ?? null, h.gen ?? null, h.mass);
    }
    const struck = bearings.length, slot = TAU / S.spares;
    for (let k = 0; k < S.spares && bearings.length < N; k++) {
      // Taken out of turn, so that running short leaves no side bare.
      const at = v.axis + ((k * 7) % S.spares + 0.5) * slot;
      let clear = true;
      for (let i = 0; i < struck && clear; i++) clear = Math.abs(wrap(bearings[i] - at)) > slot * 0.7;
      if (clear) add(at, gx + Math.cos(at) * v.reach, gz + Math.sin(at) * v.reach, 0, 0, 0, null, null, 0);
    }
    v.n = bearings.length;
    branch(bearings, v.axis, plan);
    for (let i = 0; i < v.n; i++) { v.bearing[i] = bearings[i]; v.root[i] = plan.root[i]; v.side[i] = plan.side[i]; v.lane[i] = plan.lane[i]; }
  };

  /** A body the cast did not name, or named as one that cannot be looked up. Answers whether a stroke took it. */
  v.adopt = (h) => {
    let best = -1, near = 26;
    for (let i = 0; i < v.n; i++) {
      if (v.id[i] === h.id) return false;
      const d = v.hit[i] && v.id[i] == null && !v.gone[i] ? Math.hypot(v.gx[i] - h.gx, v.gz[i] - h.gz) : Infinity;
      if (d < near) { near = d; best = i; }
    }
    if (best < 0 && v.free && v.age < S.frontS * 0.6) {
      const at = Math.atan2(h.gz - v.centre.gz, h.gx - v.centre.gx);
      near = 0.35;
      for (let i = 0; i < v.n; i++) {
        const d = v.hit[i] || v.land[i] >= 0 ? Infinity : Math.abs(wrap(v.bearing[i] - at));
        if (d < near) { near = d; best = i; }
      }
    }
    if (best < 0) return false;
    v.hit[best] = 1; v.id[best] = h.id; v.gen[best] = h.gen ?? null; v.gx[best] = h.gx; v.gz[best] = h.gz;
    v.y[best] = h.y || 0; v.r[best] = h.r || 5; v.heavy[best] = smooth(((h.mass || 0) - 30) / 170);
    return true;
  };
  v.end = () => { v.on = false; for (let i = 0; i < N; i++) v.id[i] = null; };

  // ---- drawing it ------------------------------------------------------------------------------------------
  let i = 0, E = null, front = 0, T = 0, speed = 1, head = 0, spare = false;
  let p0x = 0, p0y = 0, p0z = 0, rx = 1, rz = 0, p2x = 0, p2y = 0, p2z = 0, long = 1, faceA = 0;

  /**
   * Take up stroke `s`. `env`: your ship (x y z r), the winch (x y z), `wpp` world units to a pixel there, `scale`
   * of a speck, `still` with motion reduced. Answers false when there is nothing of it to draw.
   */
  v.stroke = (s, env) => {
    i = s; E = env; T = env.still ? 0 : v.age;
    spare = !v.hit[i];
    if (env.still && spare && v.struck()) return false;
    const c = v.centre, ship = env.ship;
    speed = v.reach / S.frontS;
    const tx = spare ? c.x + Math.cos(v.bearing[i]) * v.reach : v.x[i], tz = spare ? c.z + Math.sin(v.bearing[i]) * v.reach : v.z[i];
    // It stands clear of your hull in the very first frame.
    const from = Math.min(ship.r + 12, v.reach);
    front = from + (T < S.frontS ? T / S.frontS * (v.reach - from) : v.reach - from + (T - S.frontS) * speed);
    const r = spare ? 0 : v.r[i];
    if (v.land[i] < 0) {
      v.far[i] = Math.max(ship.r * 0.9 + 3, Math.hypot(tx - c.x, tz - c.z) - r * 0.9);
      if (env.still) v.land[i] = 0; else if (front >= v.far[i]) v.land[i] = T;
    }
    // How much of it has run on into the grip, or into the curl at the end. The rest is still the limb.
    head = v.let[i] >= 0 ? v.headAt[i] : v.land[i] < 0 ? front
      : spare ? Math.min(front, v.far[i] + 34) : Math.min(v.far[i] * 2.3, front + (T - v.land[i]) * speed * 2);
    if (v.let[i] < 0 && v.land[i] >= 0 && !env.still) {
      const hold = v.land[i] + S.clingS * (1 - 0.35 * v.heavy[i]);
      if (v.gone[i] || T >= Math.max(S.frontS + 0.07, hold)) { v.let[i] = T; v.headAt[i] = head; }
    }
    rx = Math.cos(v.root[i]); rz = Math.sin(v.root[i]);
    p0x = ship.x + rx * ship.r * 0.35; p0y = ship.y + 2; p0z = ship.z + rz * ship.r * 0.35;
    // It lands on the side that faces where it came from.
    faceA = Math.atan2(ship.z + rz * v.far[i] * 0.4 - tz, ship.x + rx * v.far[i] * 0.4 - tx);
    p2x = tx + Math.cos(faceA) * r * 0.94; p2z = tz + Math.sin(faceA) * r * 0.94; p2y = v.y[i] + Math.max(2, r * 0.45);
    long = Math.hypot(p2x - p0x, p2z - p0z) || 1;
    return true;
  };
  v.struck = () => { for (let k = 0; k < v.n; k++) if (v.hit[k]) return true; return false; };

  let qx = 0, qy = 0, qz = 0;
  /** A place on the limb, 0 in your hull to 1 on the thing. It follows its bough first and turns to its own mark late. */
  function at(s) {
    const own = smooth((s - 0.22) / 0.72), dx = (p2x - p0x) / long, dz = (p2z - p0z) / long, along = s * long;
    const swell = Math.sin(Math.min(1, s) * Math.PI), phase = v.root[i] * 2;
    const bend = (v.side[i] * 0.085 * swell + 0.05 * swell * Math.sin(s * 6.5 - T * 21 + phase)) * long;
    const ax = rx + (dx - rx) * own, az = rz + (dz - rz) * own;
    qx = p0x + ax * along - az * bend; qz = p0z + az * along + ax * bend;
    qy = p0y + (p2y - p0y) * s + (5 + long * 0.08) * swell;
  }
  function along(o, s, half) {
    at(s + 0.02); const nx = qx, ny = qy, nz = qz;
    at(s);
    const hx = nx - qx, hy = ny - qy, hz = nz - qz, l = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1;
    o.x = qx; o.y = qy; o.z = qz; o.hx = hx / l * half; o.hy = hy / l * half; o.hz = hz / l * half;
    return l;
  }
  /** Two strands turn about each other, as in every other limb it has. */
  function twist(o, turn, wide, half) {
    const c = Math.sin(turn) * wide / (half || 1);
    o.x -= o.hz * c; o.z += o.hx * c; o.y += Math.cos(turn) * wide * 0.7;
  }

  /**
   * Speck `k` of the stroke taken up, 0 at the head. `o`: place, half its length as a vector, `w` px wide (below 0 a
   * tadpole), `a` how bright, `heat` how white its heart, `violet` and `cyan` its colour, `white` the blow itself.
   */
  v.speck = (o, k) => {
    const u = (k + v.lane[i]) / K, px = E.wpp * E.scale, g = u * (0.78 + 0.22 * u), lead = 1 - u;
    o.white = 0; o.a = 0;
    const d = head * (1 - g), far = v.far[i];
    const tau = E.still ? 0.2 : v.land[i] >= 0 && d >= far ? (d - far) / (speed * (spare ? 1 : 2) * (1 - g) + 1) : -1; // since this one got there
    const home = v.let[i] >= 0 ? (T - v.let[i] - 0.05 * hash(i, 21) - (spare ? 0.1 * (1 - u) : 0.2 * u)) / S.homeS : 0;
    if (home >= 1) return o;
    if (tau < 0) {
      const s = d / far, body = Math.sin(Math.PI * Math.min(1, 0.2 + u * 1.1)), half = Math.max((1.7 + 2.1 * u) * px, Math.min(head / K * 0.72, 14 * px));
      along(o, clamp01(s), half);
      twist(o, u * TAU * 1.6 - T * 17 + (k & 1) * Math.PI + i, (0.6 + 3.4 * body) * px, half);
      o.w = -(1.75 + 3 * lead * lead * lead + 0.7 * u) * (spare ? 0.85 : 1) * E.scale;
      o.a = (1 - 0.3 * u) * smooth((d - E.ship.r * 0.45) / (E.ship.r * 0.4)) * (spare ? 0.85 : 1);
      o.heat = 0.9 * lead * lead + 0.16; o.violet = 0.25 + 0.45 * u; o.cyan = 1 - u * 0.8;
    } else if (spare) curl(o, k, u, tau);
    else cling(o, k, u, tau);
    if (home > 0) swim(o, k, u, home, tau < 0 ? clamp01(d / far) : 1);
    return o;
  };

  /** Hands on the hull: they close over it from where the blow fell, and slip off what is too heavy to throw. */
  function cling(o, k, u, tau) {
    const px = E.wpp * E.scale, r = v.r[i], way = k & 1 ? 1 : -1, age = T - v.land[i], cx = p2x - Math.cos(faceA) * r * 0.94, cz = p2z - Math.sin(faceA) * r * 0.94;
    if (!E.still && k < 3 && age < 0.1) {
      // The blow: one point of white, and the shock of it running both ways round the plate.
      const e = age / 0.1, a = faceA + (k ? way : 0) * (0.12 + 0.75 * e), half = k ? Math.min(r * 0.26, 6 * px) * (1 - 0.5 * e) : 0;
      o.x = cx + Math.cos(a) * r; o.z = cz + Math.sin(a) * r; o.y = p2y + 2;
      o.hx = -Math.sin(a) * way * half; o.hz = Math.cos(a) * way * half; o.hy = 0;
      o.w = (k ? -3.4 * (1 - e * 0.7) : 8 * (1 - e * e)) * E.scale; o.a = 1 - e * e * e; o.heat = 0.97; o.violet = 0.2; o.cyan = 1; o.white = 1;
      return;
    }
    // Three fingers each side. The outer one hooks round the plate, the others reach in over it.
    const finger = (k >> 1) % 3, w = 1 - ((k >> 1) / 3 | 0) / (K / 6), open = 1 - clamp01(tau / 0.07), shut = 1 - open * open * open, slip = v.heavy[i] * smooth(tau / 0.2);
    const a = faceA + way * (0.1 + (1.18 - 0.32 * finger) * w * shut + 0.25 * slip), R = r * (1.02 - (0.16 + 0.2 * finger) * w * w * shut + 0.14 * slip) + px;
    o.x = cx + Math.cos(a) * R; o.z = cz + Math.sin(a) * R; o.y = p2y + r * 0.25 * w;
    const half = (1.7 + 1.5 * w) * px, lean = (0.16 + 0.2 * finger) * w * 1.6;
    o.hx = (-Math.sin(a) * way - Math.cos(a) * lean) * half; o.hz = (Math.cos(a) * way - Math.sin(a) * lean) * half; o.hy = 0;
    o.w = -(1.2 + 1.9 * (1 - w)) * E.scale - 0.2; o.a = (1 - 0.35 * w) * (1 - 0.5 * slip * w);
    o.heat = 0.28 + 0.5 * (1 - clamp01(tau / 0.1)); o.violet = 0.9; o.cyan = 0.5;
  }

  /** Nothing there: the tip runs to the edge and rolls up like a fern. */
  function curl(o, k, u, tau) {
    const px = E.wpp * E.scale, rho = (8 + 4 * hash(i, 4)) * (1 - 0.5 * u), way = v.side[i];
    const most = 4.9 - 3.4 * u, turn = E.still ? most : most * (1 - Math.exp(-tau * speed * 0.8 / rho / most));
    at(0.97); const bx = qx, bz = qz; at(1);
    const a = Math.atan2(qz - bz, qx - bx), c = Math.cos(a), s = Math.sin(a), f = rho * Math.sin(turn), b = way * rho * (1 - Math.cos(turn));
    o.x = p2x + c * f - s * b; o.z = p2z + s * f + c * b; o.y = p2y + 2;
    const half = (1.6 + 1.3 * u) * px, t = a + way * turn;
    o.hx = Math.cos(t) * half; o.hz = Math.sin(t) * half; o.hy = 0;
    o.w = -(3 * (1 - u) + 1) * E.scale; o.a = 0.95 - 0.3 * u; o.heat = 0.5 * (1 - u); o.violet = 0.6; o.cyan = 0.6;
  }

  const back = { x: 0, y: 0, z: 0, hx: 0, hy: 0, hz: 0 };
  /** All of them let go at once and run home the way they came, strokes into boughs and boughs into your hull. */
  function swim(o, k, u, h, s) {
    const px = E.wpp * E.scale, e = h * h * (1.9 - 0.9 * h), g = smooth(h * 3.2), half = Math.max((1.8 + 4.5 * Math.sin(h * Math.PI)) * px, Math.min(v.far[i] / K * 0.6 * (1 - e), 11 * px));
    along(back, s * (1 - e), g < 0.5 ? half : -half); // it turns round on the spot
    twist(back, u * 8 - T * 12 + (k & 1) * Math.PI + i, 3.2 * Math.sin(Math.PI * Math.min(1, 0.15 + h)) * px, half);
    o.x += (back.x - o.x) * g; o.y += (back.y - o.y) * g; o.z += (back.z - o.z) * g;
    if (g >= 0.5) { o.hx = -o.hx; o.hy = -o.hy; o.hz = -o.hz; }
    o.hx += (back.hx - o.hx) * g; o.hy += (back.hy - o.hy) * g; o.hz += (back.hz - o.hz) * g;
    o.w += (-(1.2 + 1.1 * hash(k, i)) * E.scale - o.w) * g;
    o.a *= (1 - 0.25 * g) * smooth((1 - h) * 6); o.heat += (0.3 - o.heat) * g; o.violet *= 1 - 0.75 * g; o.cyan += (hash(k, 9) - o.cyan) * g;
    o.white = 0;
  }

  /** The tail, whole for once: light runs down it from your hand (hx, hy, hz) into your ship. */
  v.tail = (o, k, hand, env) => {
    const u = (k + 0.5) / S.tail, w = env.winch, t = v.age, dx = w.x - hand.x, dy = w.y - hand.y, dz = w.z - hand.z, l = Math.hypot(dx, dz) || 1;
    const s = Math.sin(u * Math.PI), q = Math.cos(u * Math.PI) * Math.PI, sag = l * 0.11 * (Math.sin(v.axis * 3) < 0 ? -1 : 1), spin = u * 16 - t * 30 + (k & 1) * Math.PI;
    const cross = sag * s + Math.sin(spin) * 2.6 * env.wpp;
    o.x = hand.x + dx * u - dz / l * cross; o.z = hand.z + dz * u + dx / l * cross; o.y = hand.y + dy * u;
    o.hx = dx - dz / l * sag * q; o.hz = dz + dx / l * sag * q; o.hy = dy;
    const half = Math.min(l / S.tail * 0.36, 7 * env.wpp) / (Math.hypot(o.hx, o.hy, o.hz) || 1);
    o.hx *= half; o.hy *= half; o.hz *= half;
    const run = t / 0.1 - u, lit = run < 0 ? Math.exp(run * 9) : Math.exp(-run * 2.2);
    o.a = lit * smooth((S.tailS - t) / 0.1) * smooth((l / env.wpp - 70) / 50); o.w = -(1.1 + 1.9 * lit) * env.scale; o.heat = 0.85 * lit; o.violet = 0.45; o.cyan = 1; o.white = 0;
    return o;
  };
  return v;
}
