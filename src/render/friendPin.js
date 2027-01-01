// Pin as the friend does it: one arm shoots out of your hull along the true path, bursts open on what it hits into
// five clawed legs, and stands there braced against nothing at all until the hold runs out.
// No screen, no three.js, no game state and no clock. friendWorks.js says where things are, livingPointer.js draws it.
//
//   DART     five strands screwed together. The head is where the real bolt is, and lands on its tick.
//   STAR     each leg bites the rim of the hull at one end and stands on a fixed point of space at the other. The hull
//            moves and the feet do not, so a leg that is pulled goes straight and hot and one that is pushed folds.
//   POST     in empty space the legs grow out of the post itself.
//   FINGERS  the legs let go one at a time as the real hold runs out, the last on its last tick. Each swims home.
//
// Everything is worked out from the age of the cast, so a held or slowed world holds and slows it.

import { tick } from './friendShape.js';

const TAU = Math.PI * 2;
const clamp01 = (v) => (v > 0 ? (v < 1 ? v : 1) : 0);
const smooth = (v) => { const t = clamp01(v); return t * t * (3 - 2 * t); };
const hash = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };

export const PIN = Object.freeze({
  legs: 5,
  grains: 30,        // to a leg: 6 claw, 10 to the knee, 10 down to the foot, 4 toes
  openS: 0.085,      // dart to star
  slipS: 1.6,        // the last of a hold on a body: five legs go in this time
  postSlipS: 6,      // and of a post, which warns for as long (massSeed.js warningS)
  dragS: 0.22,       // a foot skids this long before it goes
  homeS: 0.5,
  postR: 6,
});
const S = PIN, N = S.legs, K = S.grains;
export const PIN_GRAINS = N * K;
// Leg 0 stands on the side it came from. The far ones go first and that one last.
const SIDE = [0, 1, -1, 2, -2], RANK = [4, 3, 2, 1, 0];

/** When leg `i` lets go, in seconds of age, for a hold that ends at `end` and began at `land`. */
export function letGoAt(i, end, land, post) {
  const window = Math.min(post ? S.postSlipS : S.slipS, (end - land) * 0.5);
  return end - window * (1 - RANK[i] / (N - 1));
}

/** One pin. The caller keeps `age`, where the thing is drawn, its fixed point and the cast point up to date. */
export function createPin() {
  const p = {
    on: false, post: false, age: 0, flight: 0.1, end: 4, land: -1, cut: -1, biteAt: -1,
    from: { x: 0, y: 0, z: 0 },   // where it was thrown from
    at: { x: 0, y: 0, z: 0 },     // the thing, as drawn
    fix: { x: 0, y: 0, z: 0 },    // the point it is held to
    r: 8, fight: 0, face: 0,
    // Only the caller reads these: who it is, and everything above in the world's own numbers.
    id: null, gen: null, born: 0, gx: 0, gz: 0, fromX: 0, fromZ: 0, fixX: 0, fixZ: 0,
  };
  let E = null, T = 0, px = 0.3, i = 0, dist = 1, dx = 1, dz = 0, head = 0, trail = 1, open = 0, gone = -1, skid = 0, pull = 0, strain = 0;

  /** Take up leg `leg`. `env`: your ship (x y z r), `wpp` world units to a pixel, `scale`, `still` with motion reduced. */
  p.leg = (leg, env) => {
    i = leg; E = env; T = p.age; px = env.wpp * env.scale;
    const { from, at, fix, r } = p;
    dx = at.x - from.x; dz = at.z - from.z; dist = Math.hypot(dx, dz) || 1; dx /= dist; dz /= dist;
    if (p.land < 0) p.face = Math.atan2(-dz, -dx);
    // It stands clear of your hull in the very first frame, and lands when the real bolt does.
    const stop = Math.max(1, dist - r * 0.9), start = Math.min(stop, env.ship.r + 12);
    head = start + (stop - start) * clamp01(T / Math.max(1 / 60, p.flight));
    trail = Math.min(head * 0.92, 105 * px);
    const held = p.land >= 0 ? T - p.land : -1;
    const u = clamp01(held / S.openS);
    // Past its mark and back, like a trap shutting.
    open = env.still ? 1 : held < 0 ? 0 : 1 - (1 - u) ** 3 * (1 - 1.7 * u);
    const due = p.land >= 0 ? letGoAt(i, p.end, p.land, p.post) : Infinity;
    gone = p.cut >= 0 && p.cut < due ? T - p.cut - 0.025 * i : T - due;
    if (env.still ? gone >= 0 : gone >= S.homeS) return false;
    skid = env.still || gone >= 0 ? 0 : smooth(1 + gone / S.dragS);
    const sx = at.x - fix.x, sz = at.z - fix.z, off = p.post ? 0 : Math.hypot(sx, sz), a = p.face + SIDE[i] * TAU / N;
    strain = env.still ? 0 : clamp01(Math.max(off / 1.8, p.fight));
    // + the hull leans on this leg, - it drags on it.
    pull = off > 0.02 ? Math.max(-1, Math.min(1, (sx * Math.cos(a) + sz * Math.sin(a)) / 1.8)) : p.fight * (i & 1 ? 0.8 : -0.8);
    return true;
  };

  let qx = 0, qy = 0, qz = 0, hx = 0, hy = 0, hz = 0, qw = 1, tip = 0;
  /** Where speck `k` of the leg stands once the star is set: a claw on the rim, a knee, a foot and two toes. */
  function seat(k) {
    const { at, fix, r, post } = p, swing = open, a = p.face + SIDE[i] * TAU / N * swing;
    const c = Math.cos(a), s = Math.sin(a), way = SIDE[i] < 0 ? -1 : 1, strand = (k & 1 ? 1 : -1);
    const shake = strain > 0.05 ? Math.sin(T * 71 + i * 2.1) * strain * 0.9 * px : 0;
    const reach = Math.max(12.5 + 4 * px, r * 0.62) * (1 + 0.35 * Math.sin(Math.PI * clamp01(swing))) * (0.55 + 0.45 * Math.min(1, swing));
    // The hull's end of it, off the hull as it is drawn. The foot, off the fixed point.
    const rim = r * 1.02 + px, top = at.y + Math.max(2, r * 0.42);
    const footR = r + reach + skid * 2.5 * px * (1 + Math.sin(T * 60 + i)), foot = fix.y + 0.5;
    const fx = fix.x + c * footR - s * (shake + skid * way * 5 * px), fz = fix.z + s * footR + c * (shake + skid * way * 5 * px);
    const bx = at.x + c * rim, bz = at.z + s * rim;
    // The knee stands proud of the straight line: further when pushed, hardly at all when it is being pulled out straight.
    const bend = reach * (0.3 + 0.26 * pull) * way;
    const kx = bx + (fx - bx) * 0.46 - s * bend, kz = bz + (fz - bz) * 0.46 + c * bend, ky = (top + foot) * 0.5 + reach * 0.28;
    let x0, y0, z0, x1, y1, z1, t, n;
    tip = 0;
    if (k < 6) {
      // Two prongs over the rim, biting inward. Heaviest thing on it.
      n = 3; t = (k >> 1) / n; tip = 1 - t;
      const deep = post ? 0.35 : 0.64, spread = strand * (0.1 + 0.16 * (1 - t)) + way * 0.05;
      const ca = Math.cos(a + spread), sa = Math.sin(a + spread), r0 = r * (deep + (1.02 - deep) * t), r1 = r * (deep + (1.02 - deep) * (t + 1 / n));
      x0 = at.x + ca * r0; z0 = at.z + sa * r0; x1 = at.x + Math.cos(a + spread * 0.7) * r1; z1 = at.z + Math.sin(a + spread * 0.7) * r1;
      y0 = y1 = top; t = 0; n = 1; qw = -(3.3 - 1.1 * (k >> 1) / 3);
    } else if (k < 16) { t = ((k - 6) >> 1) / 5; n = 5; x0 = bx; y0 = top; z0 = bz; x1 = kx; y1 = ky; z1 = kz; qw = 1.5 - 0.2 * t; }
    else if (k < 26) { t = ((k - 16) >> 1) / 5; n = 5; x0 = kx; y0 = ky; z0 = kz; x1 = fx; y1 = foot; z1 = fz; qw = 1.35 - 0.35 * t; }
    else {
      // Toes, dug in. They splay as the weight comes on.
      const m = (k - 26) >> 1, splay = strand * (0.5 + 0.25 * strain), ca = Math.cos(a + splay), sa = Math.sin(a + splay), l = 3.1 * px;
      x0 = fx + ca * l * m; z0 = fz + sa * l * m; x1 = x0 + ca * l; z1 = z0 + sa * l; y0 = foot - m; y1 = foot - m - 1; t = 0; n = 1; qw = -(1.9 - 0.5 * m);
    }
    const ex = x1 - x0, ey = y1 - y0, ez = z1 - z0, l = Math.hypot(ex, ez) || 1, mid = t + 0.5 / n;
    // Two rails to a strut, a little apart: a made thing, and never one thick line.
    const strut = k >= 6 && k < 26, rail = strut ? strand * (k < 16 ? 1.7 - 0.5 * t : 1.3 - 0.5 * t) * px : 0;
    const mid2 = strut ? mid + strand * 0.2 / n : mid; // the two rails are out of step, like the teeth of a rack
    qx = x0 + ex * mid2 - ez / l * rail; qy = y0 + ey * mid2; qz = z0 + ez * mid2 + ex / l * rail;
    const half = 0.5 / n * (strut ? 0.5 : 0.8);
    hx = ex * half; hy = ey * half; hz = ez * half;
  }

  /**
   * Speck `k` of the leg taken up, 0 at the point of the claw. `o`: place, half its length as a vector, `w` px wide
   * (below 0 a tadpole), `a` how bright, `heat` how white its heart, `violet` and `cyan` its colour, `white` the bite.
   */
  p.speck = (o, k) => {
    const u = (k + 0.5) / K;
    o.white = 0; o.a = 0; o.cyan = 0.5; o.violet = 0.8; o.heat = 0.3;
    const late = E.still ? 0 : u * 0.045, held = p.land >= 0 ? T - p.land - late : -1;
    if (held < 0 && !E.still) {
      if (p.cut >= 0) return o;
      dart(o, k, u);
      return o;
    }
    seat(k);
    const set = E.still ? 1 : smooth(held / 0.045);
    if (set < 1) { dart(o, k, u); o.x += (qx - o.x) * set; o.y += (qy - o.y) * set; o.z += (qz - o.z) * set; } else { o.x = qx; o.y = qy; o.z = qz; }
    o.hx = hx; o.hy = hy; o.hz = hz;
    o.w = qw * E.scale;
    const hot = Math.max(0, -pull) * strain, age = T - p.land - S.openS * 0.7 - Math.abs(SIDE[i]) * 0.018;
    o.a = (E.still && p.land < 0 ? 0.4 : 0.96) * (k >= 26 ? 0.8 : 1) * (1 - 0.45 * skid * (0.5 + 0.5 * Math.sin(T * 47 + k * 1.3)));
    o.violet = k < 6 ? 0.5 : 0.85 - 0.5 * hot - 0.35 * u * u; o.cyan = 0.35 + 0.5 * tip + 0.4 * hot;
    // Light walks up each leg from the ground to the claw, a tooth at a time.
    const walk = E.still ? 0 : Math.max(0, 1 - Math.abs(((tick(T * 2.3 + i * 0.4) * 0.5) % 1 + 1) % 1 * 1.3 - 0.15 - (1 - u)) * 5);
    o.heat = 0.16 + 0.42 * tip + 0.5 * hot + 0.25 * (1 - set) + 0.4 * walk; o.w *= 1 + 0.25 * walk; o.cyan += 0.4 * walk; o.violet *= 1 - 0.45 * walk;
    if (!E.still && k < 2 && age >= 0 && age < 0.1) { o.white = 1; o.heat = 0.97; o.w = -(5.6 - 22 * age) * E.scale; o.violet = 0.1; o.cyan = 1; }
    if (gone >= 0) swim(o, k, u);
    return o;
  };

  /** On its way: five strands turning about each other like a drill, thick and white at the point. */
  function dart(o, k, u) {
    const d = head - u * trail, spin = i * TAU / N + u * 5.5 - T * 34, wide = (0.5 + 7.5 * Math.sin(Math.PI * Math.min(1, 0.03 + u * 1.1))) * px;
    const side = Math.sin(spin) * wide, f = p.from, t = clamp01(d / dist);
    o.x = f.x + dx * d - dz * side; o.z = f.z + dz * d + dx * side; o.y = f.y + (p.at.y - f.y) * t + 4 + Math.cos(spin) * wide;
    const half = Math.max(1.2 * px, trail / K * (0.42 + 0.3 * (1 - u))), lean = Math.cos(spin) * wide * 0.25;
    o.hx = dx * half - dz * lean; o.hz = dz * half + dx * lean; o.hy = 0;
    o.w = -(1.15 + 2.3 * (1 - u) ** 4 + 0.35 * Math.cos(spin)) * E.scale;
    o.a = (0.8 - 0.4 * u + 0.2 * Math.cos(spin)) * smooth((d - E.ship.r * 0.4) / (E.ship.r * 0.4)); o.heat = 0.12 + 0.75 * (1 - u) ** 4; o.violet = 0.3 + 0.4 * u; o.cyan = 0.9 - 0.6 * u;
  }

  /** It lets go: the leg flicks open, and what it was made of runs home to your ship. */
  function swim(o, k, u) {
    const ship = E.ship, h = clamp01((gone - 0.17 * (1 - u)) / (S.homeS - 0.17)), g = smooth(h * 2.6), e = h * h * (2.1 - 1.1 * h);
    const a = p.face + SIDE[i] * TAU / N, flick = Math.sin(Math.min(1, h * 2.2) * Math.PI) * (6 + 6 * u) * px;
    const sx = o.x + Math.cos(a) * flick, sz = o.z + Math.sin(a) * flick, wx = ship.x - sx, wz = ship.z - sz, l = Math.hypot(wx, wz) || 1;
    const bow = Math.sin(e * Math.PI) * l * 0.1 * (i & 1 ? 1 : -1) + Math.sin(u * 8 - T * 12 + (k & 1) * Math.PI) * 3 * px * g;
    o.x = sx + wx * e - wz / l * bow; o.z = sz + wz * e + wx / l * bow; o.y += (ship.y + 2 - o.y) * e;
    const half = (2 + 7 * Math.sin(h * Math.PI)) * px / l;
    o.hx += (wx * half - o.hx) * g; o.hz += (wz * half - o.hz) * g; o.hy *= 1 - g;
    o.w += (-(1.2 + 1.1 * hash(k, i)) * E.scale - o.w) * g;
    o.a *= (1 - 0.3 * g) * smooth((1 - h) * 5); o.heat += (0.35 - o.heat) * g; o.violet *= 1 - 0.7 * g; o.cyan += (hash(k, 9) - o.cyan) * g; o.white = 0;
  }
  return p;
}
