// Plow as the friend does it: the arm comes down into your bow and becomes two jaws of light, open exactly as wide and
// as far as the real scoop, and every body really held has a hand on it.
// No screen, no three.js, no game state and no clock. friendWorks.js says what is held, livingPointer.js draws it.
//
//   JAW    a double spine bent out from the bow, with teeth that lean in and take up one at a time as the load comes on,
//          like a ratchet. Nothing is drawn across the mouth: it is open.
//   EDGE   past the jaw's tip a few lights walk out along the true side of the scoop to its true corner.
//   HAND   five fingers round the back of one body and a wrist to the nearer jaw. It closes when the body is taken, gives
//          as the body is pressed into it, and opens when the body is lost.
//   SNAP   on the throw the jaws shut behind the load and run on with it, hands and all, and then they come home.

import { tick } from './friendShape.js';

const clamp01 = (v) => (v > 0 ? (v < 1 ? v : 1) : 0);
const smooth = (v) => { const t = clamp01(v); return t * t * (3 - 2 * t); };
const hash = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };

export const JAWS = Object.freeze({
  jaw: 70, edge: 16, // specks to a side: two rails of 18, 9 teeth of 2, and 16 out along the edge
  longWu: 54,      // a jaw is never longer than this, or than the real reach
  hands: 80, hand: 17, // five fingers of three and a wrist of two
  pool: 600,       // specks for all the hands: a great many bodies get the fingers' ends and no more
  openS: 0.11,
  takeS: 0.09,     // from the jaw to the body
  loseS: 0.16,
  foldS: 0.22,     // the scoop put away with nothing thrown
  snapS: 0.07,
  runS: 0.3,       // on with the load, as fast as the load
  homeS: 0.4,
});
const S = JAWS;
export const JAW_GRAINS = 2 * S.jaw + S.pool;
/** Which specks of a hand are drawn with `n` of them out: every one, every other, or only the five ends. */
export const handStep = (n) => (n <= 35 ? 1 : n <= 66 ? 2 : 3);
export const JAWS_OVER = S.runS + S.homeS;

const A = [0, 0], B = [0, 0];
/** A point of the jaw's spine, `u` of the way out: how far ahead of the bow and how far to the side. */
function along(out, u, root, tipF, elbowS, tipS, long, grown) {
  const v = 1 - u;
  out[0] = (2 * v * u * tipF * 0.42 + u * u * tipF) * long; out[1] = (v * v * root + 2 * v * u * elbowS + u * u * tipS) * grown;
}

/**
 * The scoop as it is drawn this frame: `x y z` the bow, `side` half the gap between the roots, `ax az` the true apex,
 * `dx dz` ahead, `reach` and `half` the true cone, `load` 0 to 1, `age`, `shut` and `fold` seconds since, or -1,
 * `run` how far the load has gone since the throw.
 */
export function jawSpeck(o, j, side, k, env) {
  const px = env.wpp * env.scale, still = env.still, t = still ? 0 : j.age;
  const open = still ? 1 : smooth(0.3 + 0.7 * j.age / S.openS), shut = j.shut < 0 ? 0 : still ? 1 : clamp01(j.shut / S.snapS);
  const fold = j.fold < 0 ? 0 : clamp01(j.fold / S.foldS), after = j.shut < 0 ? 0 : clamp01((j.shut - S.snapS) / 0.26);
  const nx = -j.dz * side, nz = j.dx * side;
  // Root at the bow, tip at the corner of the real cone. The elbow stands out, so it is a jaw and not the letter V.
  const cs = Math.cos(j.half), sn = Math.sin(j.half), long = open * (1 - fold);
  const bite = shut * shut * (3 - 2 * shut);
  const apex = (j.ax - j.x) * j.dx + (j.az - j.z) * j.dz, size = Math.min(S.longWu, j.reach);
  const tipF = apex + cs * size, tipS = (sn * size - 5) * (1 - bite) + 1.5 * bite, on = j.shut < 0 || still ? 0 : j.run;
  const elbowS = (tipS * 0.62 + j.side) * (1.3 + 0.14 * j.load) * (1 - 0.5 * bite) + 3 * bite;
  const root = j.side, grown = 0.35 + 0.65 * long;
  o.y = j.y * 0.7 + 1; o.hy = 0; o.white = 0;
  let u, off = 0;
  if (k >= 54) {
    // The true edge, from where the jaw ends to where the force does.
    const i = k - 54, step = still ? 0.5 : (t * 1.5 + side * 0.25 + 1) % 1, from = size * 0.96, e = (i + step) / S.edge, d = from + (j.reach - from) * e * open;
    const ux = j.dx * cs + nx * sn, uz = j.dz * cs + nz * sn, half = (i % 4 ? 1.8 : 3.6) * px;
    o.x = j.ax + ux * d; o.z = j.az + uz * d; o.hx = ux * half; o.hz = uz * half;
    o.w = (i % 4 ? 1 : 1.5) * env.scale; o.heat = 0.15; o.cyan = i % 4 ? 0.3 : 0.8; o.violet = 0.5;
    o.a = (0.5 - 0.15 * e) * Math.min(1, 12 * e + 0.3, (1 - e) * 16) * (1 - fold) * (1 - shut);
    return o;
  }
  if (k < 36) {
    const rail = k & 1, i = k >> 1;
    // Out of step, and one light in six walks out along it while it works.
    u = (i + 0.25 + rail * 0.5) / 18.5; off = rail ? 2.1 * px : 0;
    along(A, u, root, tipF, elbowS, tipS, long, grown); along(B, Math.min(1, u + 0.03), root, tipF, elbowS, tipS, long, grown);
    const run = (still ? i * 0.37 : t * (2.2 + 2 * j.load)) - u * 2.4, lit = Math.max(0, 1 - Math.abs(run - Math.round(run)) * 7);
    o.w = (1.25 + 1.1 * (1 - u) + 0.9 * lit) * env.scale; o.heat = rail ? 0.25 + 0.5 * lit : 0.1 + 0.3 * lit;
    o.cyan = rail ? 0.85 : 0.25; o.violet = rail ? 0.1 : 0.55 + 0.3 * j.load; o.a = (rail ? 0.72 : 0.55) + 0.25 * lit;
    let hf = B[0] - A[0], hs = B[1] - A[1]; const l = Math.hypot(hf, hs) || 1, half = Math.min(tipF * long * 0.018, 4.2 * px);
    hf *= half / l; hs *= half / l;
    o.hx = j.dx * hf + nx * hs; o.hz = j.dz * hf + nz * hs;
    const f = A[0] + on, s = A[1] - off;
    o.x = j.x + j.dx * f + nx * s; o.z = j.z + j.dz * f + nz * s;
  } else {
    // Teeth: they lean in and forward, and the ratchet sets them one at a time.
    const i = (k - 36) >> 1, tip = (k - 36) & 1; u = 0.2 + 0.78 * i / 8;
    along(A, u, root, tipF, elbowS, tipS, long, grown);
    const set = still ? 0 : tick(t * 1.6 + i * 0.37) % 1, len = (3.2 + 2.6 * u) * px * (0.9 + 0.5 * j.load + 0.2 * set) * (1 + 0.8 * bite);
    const lean = 0.5 + 0.35 * j.load, f = A[0] + on + len * lean * (tip + 0.5), s = A[1] - 2.1 * px - len * (tip + 0.5) * 0.9;
    o.hx = (j.dx * lean - nx * 0.9) * len * 0.5; o.hz = (j.dz * lean - nz * 0.9) * len * 0.5;
    o.x = j.x + j.dx * f + nx * s; o.z = j.z + j.dz * f + nz * s;
    o.w = tip ? -2.3 * env.scale : 1.9 * env.scale; o.heat = tip ? 0.5 + 0.3 * j.load : 0.2; o.cyan = tip ? 0.9 : 0.4; o.violet = tip ? 0 : 0.5; o.a = 0.8;
  }
  if (bite > 0.5 && after <= 0 && u > 0.8) { o.heat = 0.9; o.white = still ? 0 : 1; }
  o.a *= (1 - fold) * (1 - after) * (still ? 1 : 0.55 + 0.45 * open);
  return o;
}

/**
 * One hand. `h`: the body `x y z r`, `dx dz` the way it is pushed, `age` since it was taken, `lost` and `thrown` seconds
 * since or -1, `press` how hard it is driven into the palm 0 to 1, `slip` sideways -1 to 1, `wx wz wy` its wrist on the jaw.
 */
export function handSpeck(o, h, k, env) {
  const px = env.wpp * env.scale, still = env.still;
  const take = still ? 1 : smooth(0.25 + 0.75 * h.age / S.takeS), lost = h.lost < 0 ? 0 : clamp01(h.lost / S.loseS);
  const home = h.thrown < 0 ? 0 : clamp01((h.thrown - S.runS) / S.homeS), swim = home * home * (3 - 2 * home);
  const r = h.r, back = Math.atan2(-h.dz, -h.dx), shake = still || h.thrown >= 0 ? 0 : h.press * 0.05 * Math.sin(h.age * 31 + h.seed);
  const palm = 1.03 + 0.1 * h.press + 0.5 * (lost + (1 - take));
  const bx = h.x + Math.cos(back) * r * palm, bz = h.z + Math.sin(back) * r * palm, y = h.y + Math.max(2, r * 0.4);
  o.white = 0;
  if (k < 15) {
    const finger = (k / 3) | 0, joint = k % 3, f = finger - 2;
    // Spread round the back. The outside ones reach past the middle, and each has its own length.
    const root = f * 0.2, end = f * (0.62 - 0.07 * Math.abs(f)) * (1 - 0.3 * lost) + h.slip * 0.14 + (hash(h.seed, finger) - 0.5) * 0.1 + shake;
    const u = (joint + 0.5) / 3, a = back + root + (end - root) * u, a2 = back + root + (end - root) * (u + 0.1);
    const lift = Math.sin(Math.PI * (0.15 + 0.7 * u)) * 0.16 * (1 + lost), inner = f === 0 ? 1 - 0.55 * u : 1 - 0.1 * (1 - Math.abs(f) / 2) * u;
    const R = (r * (palm * (1 - u) + 1.01 * u) + r * lift) * inner;
    o.x = h.x + Math.cos(a) * R; o.z = h.z + Math.sin(a) * R; o.y = y + (f === 0 ? r * 0.35 * u : 0);
    let hx = f === 0 ? -Math.cos(back) : (Math.cos(a2) - Math.cos(a)), hz = f === 0 ? -Math.sin(back) : (Math.sin(a2) - Math.sin(a));
    const l = Math.hypot(hx, hz) || 1, half = Math.min(r * 0.15, 4.5 * px) * (f === 0 ? 0.8 : 1);
    o.hx = hx / l * half; o.hz = hz / l * half; o.hy = 0;
    const tip = joint === 2;
    o.w = tip ? -2.7 * env.scale : (2.3 - 0.3 * joint) * env.scale;
    o.heat = tip ? 0.55 + 0.35 * h.press : 0.18 + 0.2 * h.press; o.cyan = tip ? 0.9 : 0.5; o.violet = tip ? 0 : 0.45; o.a = 0.9;
    if (tip && h.age < 0.07 && h.lost < 0 && !still && h.thrown < 0) o.white = 1;
  } else {
    const u = k === 15 ? 0.33 : 0.72, wx = bx - h.wx, wz = bz - h.wz, l = Math.hypot(wx, wz) || 1, half = Math.min(l * 0.14, 5 * px);
    o.x = h.wx + wx * u; o.z = h.wz + wz * u; o.y = h.wy + (y - h.wy) * u; o.hx = wx / l * half; o.hz = wz / l * half; o.hy = 0;
    o.w = 1.3 * env.scale; o.heat = 0.1; o.cyan = 0.5; o.violet = 0.6; o.a = h.thrown >= 0 ? 0 : 0.5;
  }
  // Taken: it comes off the jaw. Thrown: on with the load, then each finger swims home by itself.
  if (take < 1) { o.x = h.wx + (o.x - h.wx) * take; o.y = h.wy + (o.y - h.wy) * take; o.z = h.wz + (o.z - h.wz) * take; }
  if (swim > 0 && env.ship) {
    const s = env.ship, late = smooth(clamp01(swim * 1.5 - 0.5 * hash(h.seed + k, 3))), x = o.x, z = o.z;
    o.x += (s.x - x) * late; o.z += (s.z - z) * late; o.y += (s.y + 2 - o.y) * late;
    const l = Math.hypot(s.x - x, s.z - z) || 1, half = 3.5 * px, turn = Math.min(1, late * 5);
    o.hx += ((s.x - x) / l * half - o.hx) * turn; o.hz += ((s.z - z) / l * half - o.hz) * turn; o.cyan = Math.max(o.cyan, 0.7 * turn);
    o.a *= 1 - 0.6 * late; if (late > 0.97) o.a = 0;
  }
  o.a *= 1 - lost;
  return o;
}
