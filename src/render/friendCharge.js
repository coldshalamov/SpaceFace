// Bomb as the friend does it: one of its arms wound up into a ball, and let go.
// No screen, no three.js, no game state and no clock. friendWorks.js says where things are, livingPointer.js draws it.
//
//   BALL     two springs of light wound over each other, turning a tooth at a time. Thrown, it trails the end of
//            itself; once it has hold of something it winds tighter and grips with three short hooks.
//   EDGE     every hull the blast would reach, and no other, wears a violet edge on the side it would be hit from:
//            as bright as the push would be strong there.
//   BURST    two frames winding in, then the spring lets go: it uncoils the way it was wound, in a few uneven limbs
//            that part into hands, with loose lights thrown off them. None goes past the true reach, and a hand that
//            is for somebody lands on them.
//   HOME     what is left is called back to your ship. There is no ring in it anywhere.
//
// Everything is worked out from the age of the charge, so a held or slowed world holds and slows it.

import { tick } from './friendShape.js';

const TAU = Math.PI * 2;
const clamp01 = (v) => (v > 0 ? (v < 1 ? v : 1) : 0);
const smooth = (v) => { const t = clamp01(v); return t * t * (3 - 2 * t); };
const hash = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };

export const CHARGE = Object.freeze({
  ball: 92,          // 2 springs, 3 hooks and a heart
  edge: 11,          // lights along one hull
  edges: 28,         // hulls
  limbs: 22, limb: 14,
  loose: 110,
  pourS: 0.2,        // out of your hull and into the ball
  windS: 0.034,      // two frames
  flyS: 0.26,
  homeAt: 0.42, homeS: 0.62,
  total: 1.1,
});
const S = CHARGE, COIL = S.ball - 14;
export const BURST_GRAINS = S.limbs * S.limb + S.loose;

const put = (o, a, w, heat, violet, cyan) => { o.a = a; o.w = w; o.heat = heat; o.violet = violet; o.cyan = cyan; o.white = 0; };

/**
 * Speck `k` of a live charge. `c`: { x y z, age, r (what it is on), held, armed, vx vz }, `env`: your ship, `wpp`,
 * `scale`, `still`. `tight` above 0 is the last winding before it goes, 0 to 1.
 */
export function ballSpeck(o, c, k, env, tight = 0) {
  const px = env.wpp * env.scale, t = env.still ? 0 : c.age, wound = env.still ? 1 : smooth(t / 0.7);
  // The size of it on the glass is steady, and never so big that it hides what it is on.
  const size = Math.max(3.4, Math.min(8, 13.5 * px)) * (1.28 - 0.28 * wound) * (1 - 0.62 * tight) * (1 + (env.still ? 0 : 0.05 * Math.sin(t * 7.5)));
  const lift = c.held ? Math.max(2.5, c.r * 0.5) : 3;
  if (k < COIL) {
    // Two springs over one ball, turning against each other, each a tooth at a time like an escapement.
    const way = k & 1 ? 1 : -1, n = COIL / 2, u = ((k >> 1) + 0.5) / n, turns = 3.4 + 1.1 * wound;
    const beat = env.still ? 0 : tick(t * 5.2) / 5.2, spin = way * (beat * 3.1 + tight * 5) + (way > 0 ? 0 : 1.1), lean = 0.55 * way + 0.35 * Math.sin(t * 0.9);
    const shell = way > 0 ? 1 : 0.72, polar = Math.PI * (0.04 + 0.92 * u), q = spin + u * turns * TAU;
    const s = Math.sin(polar), a = Math.cos(polar) * shell, b = s * Math.cos(q) * shell, d = s * Math.sin(q) * shell;
    // Along the spring, for the way each light lies.
    const dq = turns * TAU, dp = Math.PI * 0.92, ta = -s * dp, tb = Math.cos(polar) * dp * Math.cos(q) - s * Math.sin(q) * dq, td = Math.cos(polar) * dp * Math.sin(q) + s * Math.cos(q) * dq;
    const cl = Math.cos(lean), sl = Math.sin(lean), half = size * shell / n * 0.34;
    o.x = c.x + (a * cl - b * sl) * size; o.z = c.z + (a * sl + b * cl) * size; o.y = c.y + lift + d * size;
    o.hx = (ta * cl - tb * sl) * half; o.hz = (ta * sl + tb * cl) * half; o.hy = td * half;
    const front = 0.5 + 0.5 * d / shell, run = Math.max(0, Math.cos(TAU * (u * 1.5 - t * 1.3))) ** 8;
    put(o, 0.28 + 0.72 * front, (0.75 + 0.85 * front + 0.5 * run) * env.scale, Math.min(0.97, 0.1 + 0.25 * front + 0.5 * run + 0.7 * tight), way > 0 ? 0.85 : 0.3, 0.3 + 0.7 * run + (way > 0 ? 0 : 0.35));
  } else if (k < COIL + 12) {
    const j = k - COIL;
    if (c.held) {
      // Three hooks into what it is on.
      const a = (j % 3) * TAU / 3 + 0.5, m = (j / 3) | 0, d = size * (0.86 + 0.17 * m), bend = a + 0.1 * m * m;
      o.x = c.x + Math.cos(bend) * d; o.z = c.z + Math.sin(bend) * d; o.y = c.y + lift - m * 1.1;
      const half = size * 0.15; o.hx = Math.cos(bend + 0.5) * half; o.hz = Math.sin(bend + 0.5) * half; o.hy = -0.4;
      put(o, 0.9 * wound * (1 - tight), (1.9 - 0.35 * m) * env.scale, 0.25, 0.7, 0.5);
    } else {
      // Loose, the end of it streams out behind.
      const sp = Math.hypot(c.vx, c.vz), ux = sp > 1 ? c.vx / sp : 1, uz = sp > 1 ? c.vz / sp : 0, u = (j + 1) / 12, d = size + Math.min(26 * px, sp * 0.16) * u;
      const w = Math.sin(u * 7 - t * 15 + (j & 1) * Math.PI) * 3 * px * u;
      o.x = c.x - ux * d - uz * w; o.z = c.z - uz * d + ux * w; o.y = c.y + lift;
      o.hx = ux * 2 * px; o.hz = uz * 2 * px; o.hy = 0;
      put(o, (sp > 1 ? 0.9 : 0) * (1 - 0.75 * u), -(1.9 - 1.1 * u) * env.scale, 0.3, 0.5, 0.7);
    }
  } else {
    // The heart: one small light that knocks.
    const knock = env.still ? 0.4 : Math.max(0, Math.sin(t * 7.5)) ** 6;
    o.x = c.x; o.z = c.z; o.y = c.y + lift; o.hx = o.hy = o.hz = 0;
    put(o, k === COIL + 12 ? 1 : 0, (1.7 + 0.9 * knock + 2.6 * tight) * env.scale, 0.6 + 0.37 * Math.max(knock, tight), 0.3, 1);
    if (tight > 0.5) o.white = 1;
  }
  if (!env.still && t < S.pourS + 0.05) {
    // It is an arm of the friend's: it pours out of your hull and winds itself up as it arrives.
    const late = (k * 0.61803 % 1) * 0.1, e = smooth((t - late + 0.02) / (S.pourS - 0.1));
    if (e < 1) {
      const s = env.ship, dx = o.x - s.x, dz = o.z - s.z, l = Math.hypot(dx, dz) || 1, bow = Math.sin(e * Math.PI) * l * 0.14 * (k & 1 ? 1 : -1);
      const f = Math.min(1, (s.r * 0.9 + (l - s.r * 0.9) * e) / l);
      o.x = s.x + dx * f - dz / l * bow; o.z = s.z + dz * f + dx / l * bow; o.y = s.y + 3 + (o.y - s.y - 3) * e;
      const h = 4.5 * px * (1 - e) / l; o.hx = o.hx * e + dx * h; o.hz = o.hz * e + dz * h; o.hy *= e;
      o.w = -Math.max(1.5 * env.scale, Math.abs(o.w)); o.a = Math.max(o.a, 0.85); o.heat = Math.max(o.heat, 0.45 * (1 - e)); o.white = 0;
    }
  }
  return o;
}

/** Light `k` on the edge of a hull at (x, y, z), radius `r`, that a blast from `c` would reach. `share` 0..1: how hard. */
export function edgeSpeck(o, c, x, y, z, r, rot, share, k, env, flash = 0) {
  const px = env.wpp * env.scale, t = env.still ? 0 : c.age, v = (k / (S.edge - 1)) * 2 - 1;
  // A hull is longer than it is wide, and the edge lies along the hull and not on a circle round it. Three pieces
  // of it with a gap between, like plates.
  const cr = Math.cos(rot), sr = Math.sin(rot), slim = r * 0.52, dx = c.x - x, dz = c.z - z;
  const face = Math.atan2((dz * cr - dx * sr) * slim, (dx * cr + dz * sr) * r), piece = k < 3 ? -1 : k > 7 ? 1 : 0;
  const a = face + v * (0.55 + 0.4 * share) + piece * 0.16, ca = Math.cos(a), sa = Math.sin(a), ea = ca * r * 0.9, eb = sa * slim;
  o.x = x + cr * ea - sr * eb; o.z = z + sr * ea + cr * eb; o.y = y + Math.max(1.5, r * 0.35);
  const la = -sa * r * 0.9, lb = ca * slim, l = Math.hypot(la, lb) || 1, half = Math.min(l * (0.55 + 0.4 * share) / (S.edge - 1) * 0.85, 5 * px) / l;
  o.hx = (cr * la - sr * lb) * half; o.hz = (sr * la + cr * lb) * half; o.hy = 0;
  const beat = env.still ? 0.5 : Math.max(0, Math.sin(t * 7.5 - Math.abs(v) * 1.6)) ** 3;
  put(o, (0.42 + 0.5 * share) * (1 - 0.72 * v * v) * (0.8 + 0.2 * beat), (1 + 0.75 * share + 0.35 * beat) * env.scale, 0.12 + 0.3 * beat, 1, 0.1);
  if (flash > 0) { o.white = piece ? 0 : 1; o.heat = 0.95; o.w *= 1 + 0.8 * flash; o.a = Math.max(o.a, 0.95) * Math.min(1, flash * 2); }
  return o;
}

/**
 * The charge come undone. Place `at`, `reach` and the time since in `age`; `aim[i]` is where limb `i` is going, as a
 * bearing, a distance and whether anybody is there.
 */
export function createBurst() {
  const b = { on: false, age: 0, reach: 130, seed: 1, x: 0, y: 0, z: 0, vx: 0, vz: 0, struck: 0,
    bearing: new Float32Array(S.limbs), far: new Float32Array(S.limbs), hit: new Uint8Array(S.limbs),
    way: 1, gx: 0, gz: 0, born: 0, id: null };
  /** `hits`: bodies the blast really moved, { bearing, far }. They get a limb each, and the rest of it flies free. */
  b.aim = (hits) => {
    const n = b.struck = Math.min(hits.length, S.limbs - 8), turn = hash(b.seed, 3) * TAU;
    b.way = hash(b.seed, 4) < 0.5 ? -1 : 1;
    for (let i = 0; i < S.limbs; i++) {
      if (i < n) { b.bearing[i] = hits[i].bearing; b.far[i] = Math.min(b.reach, hits[i].far); b.hit[i] = 1; continue; }
      // Six uneven limbs, each parting into two or three hands, and every hand its own length.
      const bough = i % 6; b.hit[i] = 0;
      b.bearing[i] = turn + bough * 1.047 + (hash(bough, b.seed) - 0.5) * 0.85 + ((i / 6 | 0) - 1) * (0.13 + 0.2 * hash(i, b.seed + 2));
      b.far[i] = b.reach * (i < 6 && bough % 3 === 0 ? 0.9 + 0.1 * hash(i, 5) : 0.34 + 0.5 * hash(i, b.seed + 5));
    }
  };
  b.speck = (o, k, env) => {
    const px = env.wpp * env.scale, T = b.age - S.windS, limb = k < S.limbs * S.limb, ship = env.ship;
    o.a = 0; o.white = 0;
    if (T < 0) return o;
    let angle, far, u = 0, i = 0, seed = k;
    if (limb) { i = (k / S.limb) | 0; u = (k % S.limb) / S.limb; angle = b.bearing[i]; far = b.far[i]; seed = i; }
    else { i = k - S.limbs * S.limb; angle = i * 2.39996 + hash(i, b.seed) * 1.3; far = b.reach * (0.08 + 0.74 * hash(i, b.seed + 1) ** 1.6); }
    // Fast away and quickly spent. The limb strings out behind its own head.
    const go = clamp01((T - u * 0.05) / S.flyS), e = 1 - (1 - go) ** 3.2, d = far * e * (1 - 0.8 * u * (1 - 0.3 * go));
    if (T < u * 0.05 || env.still && T > 0.4) return o;
    // It leaves the ball along the coil and straightens as it runs, so the whole of it turns one way.
    const way = seed & 1 ? 1 : -1, left = clamp01(1 - d / far), sweep = b.way * (limb ? 1.5 - 0.5 * b.hit[i] : 1.1 + 0.8 * hash(i, 12)), bend = -sweep * left;
    const a = angle + bend, c = Math.cos(a), s = Math.sin(a), lean = sweep * d / far;
    const wob = limb ? Math.sin(u * 9 - T * 20 + (k & 1) * Math.PI + seed) * 4.5 * px * Math.sin(Math.PI * Math.min(1, 0.1 + u)) * go : 0, drift = Math.min(0.35, T);
    o.x = b.x + c * d - s * wob + b.vx * drift; o.z = b.z + s * d + c * wob + b.vz * drift;
    o.y = b.y + 4 + (hash(seed, 6) - 0.25) * 26 * Math.sin(Math.min(1, go * 0.9) * Math.PI) * (limb ? 0.5 : 1);
    const quick = (1 - go) ** 2.2, half = Math.max((0.9 + hash(k, 7)) * px, Math.min(far * quick * 0.07, 8 * px));
    const turnL = Math.hypot(1, lean); o.hx = (c - s * lean) / turnL * half; o.hz = (s + c * lean) / turnL * half; o.hy = 0;
    const tw = 0.72 + 0.28 * Math.sin(T * 38 + k * 2.1), cool = smooth(T / 0.3);
    put(o, (limb ? 1 - 0.55 * u : 0.5 + 0.45 * hash(k, 8)) * (0.35 + 0.65 * (1 - cool) + 0.25 * tw * cool), -((limb ? 2.6 * (1 - u) ** 4 + 1.25 + 0.3 * (k & 1) : 0.8 + 1.1 * hash(k, 9)) * (1 - 0.45 * cool)) * env.scale,
      (limb ? 0.9 * (1 - u) ** 3 + 0.2 : 0.35) * (1 - 0.6 * cool), (k & 1 ? 0.75 : 0.2) + 0.2 * cool, k & 1 ? 0.3 : 0.9 - 0.4 * cool);
    if (T < 0.03 && u < 0.05 && limb && (i % 3 === 0 || b.hit[i])) o.white = 1;
    // A hand that is for somebody closes on them for a moment before it goes home.
    if (limb && b.hit[i] && go >= 1 && u < 0.3) { o.violet = 1; o.cyan = 0.2; o.a = Math.max(o.a, 0.8); }
    // Called back. Not all of it comes: what came loose goes out where it is.
    const h = clamp01((b.age - S.homeAt - 0.14 * hash(k, 10)) / (S.homeS - 0.14));
    if (limb) {
      if (h > 0) {
        const g = smooth(h * 2.4), m = h * h * (1.9 - 0.9 * h), wx = ship.x - o.x, wz = ship.z - o.z, l = Math.hypot(wx, wz) || 1;
        const bow = Math.sin(m * Math.PI) * l * 0.13 * way + Math.sin(u * 7 - T * 12) * 3.5 * px * g;
        o.x += wx * m - wz / l * bow; o.z += wz * m + wx / l * bow; o.y += (ship.y + 2 - o.y) * m;
        const q = (2 + 7 * Math.sin(h * Math.PI)) * px / l; o.hx += (wx * q - o.hx) * g; o.hz += (wz * q - o.hz) * g;
        o.a = (o.a + (0.85 - o.a) * g) * smooth((1 - h) * 5); o.violet *= 1 - 0.6 * g; o.cyan += (1 - o.cyan) * 0.7 * g; o.heat += (0.35 - o.heat) * g;
      }
    } else o.a *= 1 - smooth((T - 0.22 - 0.3 * hash(k, 11)) / 0.3);
    return o;
  };
  return b;
}
