// How the friend holds itself: the sums behind the arms, the finger, the tail and the swoop, with no
// screen, no three.js and no game state. livingPointer.js draws the result, targetReticle.js feeds it.
//
// Everything here is measured from the eye, in CSS px, y up. The eye never moves for anyone. Each limb
// is a chain of joints on springs: the joint by the eye is nearly rigid and the tip hears about a move
// last, never more than 120 ms after the hand, and swings past once before it settles.
//
//   at rest   five loose whorls, all curling the same way round, each drifting at its own pace
//   at work   the same five snapped into a mirror image of themselves about the line to your ship

const TAU = Math.PI * 2;
const clamp01 = (v) => (v > 0 ? (v < 1 ? v : 1) : 0);
export const smoothstep = (v) => { const t = clamp01(v); return t * t * (3 - 2 * t); };
const hash = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };

export const FRIEND = Object.freeze({
  arms: 5,
  gap: 14,            // nothing but the finger comes this near the eye, px
  reach: 80,          // an arm, root to tip, px on a 720 line screen
  fanRad: 55 * Math.PI / 180,
  curlRad: 62 * Math.PI / 180,
  driftPx: 6,
  lagS: 0.12,         // the tip, and never later
  damp: 0.56,         // one overshoot of about an eighth
  snapS: 0.05,        // a press pulls it into order
  loosenS: 0.4,
  fingerLagS: 0.08,
  fingerPx: 200,      // two hulls
  tailPx: 50,         // half a hull
  foldFrom: 150,      // px from the ship at which the fan begins to fold, and is shut
  foldTo: 62,
  brushPx: 40,        // the narrow brush it wears in a fight
});

// ---- limbs ------------------------------------------------------------------------------------------
export const JOINTS = 7;
export const FINGER = FRIEND.arms, TAIL = FRIEND.arms + 1;
const LIMBS = FRIEND.arms + 2;

/** Where arm `j` of `n` points, in radians off the line home. Evenly fanned, mirrored about it. */
export function fanAngle(j, n, spread = FRIEND.fanRad) {
  return n > 1 ? (j / (n - 1) * 2 - 1) * spread : 0;
}

/**
 * One point of an arm in the friend's own frame: `a` along the line home, `b` to its left.
 * order 0 is at rest, 1 is at work. Nothing in `order === 1` depends on time.
 */
export function armPoint(out, j, n, u, { reach, gap, spread, order, fold, t }) {
  // Loose it is a little narrower, so that no tip curls round in front of the hand.
  const loose = 1 - order, beta = fanAngle(j, n, spread) * (1 - 0.15 * loose);
  const swirl = FRIEND.curlRad * (1 - 0.72 * fold);
  // Loose, every arm curls the same way round, the middle ones most. At work the two sides close like calipers.
  const rest = (u ** 1.25 - 0.45) * swirl * (0.82 + 0.36 * hash(j, 11));
  const work = -Math.sign(Math.abs(beta) < 1e-6 ? 0 : beta) * (u * u - 0.25) * 0.62 * (1 - 0.6 * fold);
  const own = 1 - loose * 0.24 * hash(j, 12); // no two are the same length until they pull together
  const r = gap + reach * own * u;
  const angle = beta + rest * loose + work * order;
  out.a = Math.cos(angle) * r;
  out.b = Math.sin(angle) * r;
  if (loose > 0) {
    const pace = TAU / (2 + 2 * hash(j, 13)), phase = hash(j, 14) * TAU;
    const sway = Math.sin(t * pace + phase - u * 1.9) * FRIEND.driftPx * u * loose * (1 - 0.6 * fold);
    out.a -= Math.sin(angle) * sway;
    out.b += Math.cos(angle) * sway;
  }
  return out;
}

/** How folded the fan is, 0 open to 1 shut, with the hand `px` from the ship. */
export function foldNear(px) { return 1 - smoothstep((px - FRIEND.foldTo) / (FRIEND.foldFrom - FRIEND.foldTo)); }

/** The springs under every limb. `x`, `y` hold the joints, measured from the eye, px. */
export function createLimbs() {
  const count = LIMBS * JOINTS;
  const x = new Float64Array(count), y = new Float64Array(count);
  const vx = new Float64Array(count), vy = new Float64Array(count);
  let fresh = true;
  return {
    x, y,
    /** The hand moved: what is not the hand is now that much behind it. */
    drag(dx, dy) { for (let i = 0; i < count; i++) { x[i] -= dx; y[i] -= dy; } },
    /** Forget all motion. The next joints set are simply there. */
    still() { fresh = true; },
    settled() { fresh = false; },
    rigid(limb, k, px, py) { const i = limb * JOINTS + k; x[i] = px; y[i] = py; vx[i] = vy[i] = 0; },
    /** Spring one joint at (px, py). `lag` is how late it may be on a steady sweep; `slack` how far it may trail. */
    follow(limb, k, px, py, lag, slack, dt) {
      const i = limb * JOINTS + k;
      if (fresh || lag <= 0.0005) { x[i] = px; y[i] = py; vx[i] = vy[i] = 0; return; }
      if (dt <= 0) return;
      const was = x[i], wasY = y[i];
      const w = 2 * FRIEND.damp / lag, a = FRIEND.damp * w, wd = w * Math.sqrt(1 - FRIEND.damp * FRIEND.damp);
      const e = Math.exp(-a * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt) / wd;
      const ox = was - px, oy = wasY - py;
      let nx = e * (ox * c + (vx[i] + a * ox) * s), ny = e * (oy * c + (vy[i] + a * oy) * s);
      let ux = e * (vx[i] * c - (a * vx[i] + w * w * ox) * s), uy = e * (vy[i] * c - (a * vy[i] + w * w * oy) * s);
      const far = Math.hypot(nx, ny);
      if (far > slack) {
        // At full stretch it is towed, and carries only as much way as gives one swing past.
        const k2 = slack / far;
        nx *= k2; ny *= k2; ux *= k2; uy *= k2;
      }
      x[i] = px + nx; y[i] = py + ny; vx[i] = ux; vy[i] = uy;
    },
    /** A shove at the tips: what a limb does when something it was holding lets go. */
    kick(limb, kx, ky) {
      for (let k = 1; k < JOINTS; k++) { const i = limb * JOINTS + k, u = k / (JOINTS - 1); vx[i] += kx * u; vy[i] += ky * u; }
    },
  };
}

/** A point and its tangent on a limb, u 0 at the eye to 1 at the tip. Smooth through every joint. */
export function onLimb(out, limbs, limb, u) {
  const { x, y } = limbs, last = JOINTS - 1, at = clamp01(u) * last, k = Math.min(last - 1, Math.floor(at)), f = at - k;
  const o = limb * JOINTS, i1 = o + k, i2 = i1 + 1, i0 = k > 0 ? i1 - 1 : i1, i3 = k < last - 1 ? i2 + 1 : i2;
  const f2 = f * f, f3 = f2 * f;
  const w0 = -0.5 * f3 + f2 - 0.5 * f, w1 = 1.5 * f3 - 2.5 * f2 + 1, w2 = -1.5 * f3 + 2 * f2 + 0.5 * f, w3 = 0.5 * f3 - 0.5 * f2;
  out.x = x[i0] * w0 + x[i1] * w1 + x[i2] * w2 + x[i3] * w3;
  out.y = y[i0] * w0 + y[i1] * w1 + y[i2] * w2 + y[i3] * w3;
  const d0 = -1.5 * f2 + 2 * f - 0.5, d1 = 4.5 * f2 - 5 * f, d2 = -4.5 * f2 + 4 * f + 0.5, d3 = 1.5 * f2 - f;
  const dx = x[i0] * d0 + x[i1] * d1 + x[i2] * d2 + x[i3] * d3, dy = y[i0] * d0 + y[i1] * d1 + y[i2] * d2 + y[i3] * d3;
  const l = Math.hypot(dx, dy);
  out.tx = l > 1e-4 ? dx / l : 1; out.ty = l > 1e-4 ? dy / l : 0;
  return out;
}

/** A watch's escapement: still, then one quick step on with a little bounce. Whole steps, eased. */
export function tick(t) {
  const whole = Math.floor(t), f = clamp01((t - whole) * 2.6);
  const u = 1 - f;
  return whole + 1 - u * u * (1 - 2.1 * f);
}

// ---- the swoop: everything loose pours out after the Rope's claw, wraps the catch and swims back ---------
export const SWOOP = Object.freeze({
  crouch: 0.033,  // it gathers itself first. The claw has already gone
  out: 0.092,
  wrap: 0.125,
  home: 0.15,
  stagger: 0.05,  // tips lead, roots follow
  total: 0.45,
});

/**
 * Where one grain is `s` seconds after the catch, in a frame laid on the catch: `a` runs from the hand to it, `b` is to
 * the left, `c` toward the eye of the camera. The hand is at a = -dist. `a0`, `b0` is the grain's own place.
 *   lane 0..1  who goes first     side -1 or 1  which way round     radius  the catch
 * `grip` comes back as how much it is holding on, 0..1, and `away` as how far it is from being home.
 */
export function swoopPoint(out, s, { dist, radius, px }, a0, b0, lane, side) {
  const S = SWOOP;
  let t = s - lane * S.stagger;
  out.a = a0; out.b = b0; out.c = 0; out.grip = 0; out.away = 0;
  if (t <= 0 || t >= S.crouch + S.out + S.wrap + S.home) return out;
  if (t < S.crouch) {
    const back = Math.sin(t / S.crouch * Math.PI * 0.5);
    out.a -= back * 7 * px; out.b *= 1 - 0.3 * back;
    out.away = 0.05;
    return out;
  }
  t -= S.crouch;
  // The leaders go the whole way round and the last stop where they arrive, so between them they close it.
  const turn = TAU * (1.05 - 0.92 * lane), from = Math.PI - side * 0.85;
  const ring = (w) => {
    // Shut past the skin of it, then ease off to a hold.
    const close = w < 1 ? 1 - (1 - w) ** 3 * (1 - 1.9 * w) : 1;
    const r = radius * (1.95 - 0.78 * close) + 3 * px * (1 + lane), at = from + side * turn * w;
    out.a = Math.cos(at) * r; out.b = Math.sin(at) * r;
    out.c = radius * (0.62 + 0.5 * Math.cos(at * 1.5 + lane * 5)) * Math.sin(Math.min(1, w * 1.4) * Math.PI * 0.5);
  };
  const bow = side * (dist * 0.17 + radius * 0.7), lift = Math.min(34, dist * 0.22 + radius * 0.6);
  if (t < S.out) {
    const f = t / S.out, e = f * f * (3 - 2 * f), arc = Math.sin(e * Math.PI);
    ring(0);
    out.a = a0 - 7 * px * (1 - e) + (out.a - a0) * e; out.b = b0 * 0.7 + (out.b - b0 * 0.7) * e + bow * arc; out.c = lift * arc;
    out.away = Math.max(0.05, e); out.grip = 0.35 * e;
    return out;
  }
  t -= S.out;
  if (t < S.wrap) { ring(t / S.wrap); out.away = 1; out.grip = 1; return out; }
  const f = (t - S.wrap) / S.home, e = 1 - (1 - f) ** 2.4, arc = Math.sin(e * Math.PI);
  ring(1);
  const c = out.c;
  out.a += (a0 - out.a) * e; out.b += (b0 - out.b) * e - bow * 0.7 * arc; out.c = c * (1 - e) + lift * 0.4 * arc;
  out.away = 1 - e; out.grip = (1 - e) * 0.6;
  return out;
}

// ---- which arms are at the hand ------------------------------------------------------------------------------
/**
 * One trip per arm: 0 at the hand, 1 out. It leaves in the frame the power answers, and is back on the frame the
 * power is ready again. `left` is the wait still to run, in seconds.
 */
export const TRIP = Object.freeze({ outS: 0.2, homeS: 0.55 });
export function stepTrip(trip, { away, left }, dt) {
  if (away && !(left > 0 && left <= TRIP.homeS)) return Math.min(1, trip + dt / TRIP.outS);
  // Swimming home on the clock of the power itself. A wait that ends early brings it home at its own speed.
  if (left > 0) return Math.min(trip + dt / TRIP.outS, left / TRIP.homeS);
  return Math.max(0, trip - dt / TRIP.homeS);
}
