// Pull as the friend does it: its arm leaves your hand, ties itself into a working knot where you pressed, and from
// there takes hold of every body the force has, nearest first, and hauls. No screen, no three.js, no game state and no
// clock. livingPointer.js draws it, targetReticle.js says who is held and how hard the force has them.
//
//   ARM      the stream from your hand to the knot. The eye stays with the mouse; this is what stretches.
//   KNOT     a cord of light tied in itself, turning a tooth at a time. It tightens as the lines load.
//   LINE     two strands from the knot to one body. Slack, it swirls in like water down a drain; with the force on it
//            snaps straight, and light runs down it to the knot as the body comes.
//   FINGERS  five on each body: two round the rim, three over the top. What is too heavy drags them back and they
//            take hold again, and the line shivers, and the body hardly moves.
//   FEELER   where nobody is held, a few lines run to the true edge of the reach and feel about there.
//
// Let go, the fingers open and all of it runs home the way it came: line, knot, arm, hand.

const TAU = Math.PI * 2;
const clamp01 = (v) => (v > 0 ? (v < 1 ? v : 1) : 0);
const smooth = (v) => { const t = clamp01(v); return t * t * (3 - 2 * t); };
// Worked out once: a thousand specks ask several times a frame.
const CHANCE = Float32Array.from({ length: 4096 }, (_, i) => { const v = Math.sin(i * 12.9898) * 43758.5453; return v - Math.floor(v); });
/** The same 0..1 for the same pair of whole numbers, always. */
export const hash = (i, k) => CHANCE[(i * 131 + k * 977) & 4095];
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** A watch's escapement: still, then one quick step on. */
const tooth = (t) => { const w = Math.floor(t), u = 1 - clamp01((t - w) * 2.4); return w + 1 - u * u * u; };

export const PULL = Object.freeze({
  lines: 24,          // bodies held at most, as many as one field packet names
  pool: 600,          // specks they share between them
  feelers: 7, feeler: 24,
  arm: 36, knot: 78,
  reachS: 0.06, reachFarS: 0.09, // a line is there this long after the force, and the far ones this much later
  shutS: 0.08,
  letS: 0.26,         // one body let go while the rest are held
  homeS: 0.46, homeLateS: 0.12,
  knotWu: 13,
  total: 0.84,        // after the end, until the last speck is home
});
const P = PULL;
export const HAUL_GRAINS = P.pool + P.feelers * P.feeler + P.arm + P.knot;
/** Specks to a line, with `n` bodies held. */
export const lineGrains = (n) => (n <= 8 ? 72 : n <= 12 ? 50 : n <= 16 ? 37 : 25);

/** One speck of a hand on a round thing at (x, y, z), its palm on the side away from `way`. `q` -1..1 says which finger: the
 *  outer two hook round the rim, the rest lie over the top. `out` is how far along it, 0 the palm. `back` is how far it has been dragged. */
export function digit(o, q, out, x, y, z, r, way, back, span, long, px) {
  const ux = Math.cos(way), uz = Math.sin(way), drag = back * r * 0.16;
  if (Math.abs(q) > 0.9) {
    const a = way + Math.PI + q * (0.08 + 2.15 * out) * span, R = r * (1.07 + 0.08 * back) + 1.2 * px, c = Math.cos(a), s = Math.sin(a);
    o.x = x + c * R; o.z = z + s * R; o.y = y; o.hx = -s * q * long; o.hz = c * q * long; o.hy = 0;
  } else {
    const g = Math.sqrt(out + 0.01), u = -1.1 + 1.55 * out * span, b = q * 1.15 * g * (1 - 0.3 * out) * span;
    const hu = 1.55, hb = q * 1.15 * (0.5 / g - 0.45 * g), l = long / Math.hypot(hu, hb);
    o.x = x + (ux * u - uz * b) * r; o.z = z + (uz * u + ux * b) * r;
    o.y = y + r * 0.35 * Math.sqrt(Math.max(0, 1 - u * u)) + 1.5; o.hx = (ux * hu - uz * hb) * l; o.hz = (uz * hu + ux * hb) * l; o.hy = 0;
  }
  o.x -= ux * drag; o.z -= uz * drag;
}

/** One Pull. The caller keeps `age`, the centre and each body's place, size and closing speed up to date, in the drawing's own frame. */
export function createHaul(blue = false) {
  const N = blue ? 52 : P.lines;
  const v = {
    on: false, free: false, fieldId: null, born: 0, age: 0, reach: 190, n: 0, letGo: -1,
    centre: { gx: 0, gz: 0, x: 0, y: 5, z: 0 },
    id: new Array(N).fill(null), gen: new Array(N).fill(null), used: new Uint8Array(N), gx: new Float64Array(N), gz: new Float64Array(N),
    x: new Float64Array(N), y: new Float64Array(N), z: new Float64Array(N), r: new Float32Array(N), heavy: new Float32Array(N),
    closing: new Float32Array(N), load: new Float32Array(N), taut: new Float32Array(N), from: new Float32Array(N),
    land: new Float32Array(N), let: new Float32Array(N),
  };
  const tautV = new Float32Array(N), reel = new Float32Array(N), slip = new Float32Array(N);
  let last = 0, K = 72, most = 0, work = 0, near = 0, spin = 1, base = 0;

  v.begin = ({ gx, gz, reach, born = 0, fieldId = null, free = false, axis = 0 }) => {
    Object.assign(v, { on: true, free, fieldId, born, age: 0, reach, n: 0, letGo: -1 });
    v.centre.gx = gx; v.centre.gz = gz;
    v.used.fill(0); v.id.fill(null); last = 0; most = 0; work = 0; near = 0; K = 72;
    base = axis; spin = Math.sin(born * 91.7) < 0 ? -1 : 1;
  };
  const slotOf = (id) => { for (let i = 0; i < N; i++) if (v.used[i] && v.let[i] < 0 && v.id[i] === id) return i; return -1; };
  /** The force has this body: `{ id, gen, gx, gz, y, r, mass }`. Answers its line, or -1 with no line to spare. */
  v.take = (h) => {
    let i = slotOf(h.id);
    if (i >= 0 || v.letGo >= 0) return i;
    for (i = 0; i < N && v.used[i]; i++);
    if (i === N) return -1;
    v.used[i] = 1; v.id[i] = h.id; v.gen[i] = h.gen ?? null; v.gx[i] = h.gx; v.gz[i] = h.gz; v.y[i] = h.y || 0; v.r[i] = h.r || 5;
    v.heavy[i] = smooth(((h.mass || 0) - 30) / 170);
    v.from[i] = v.age; v.land[i] = v.let[i] = -1; v.load[i] = v.closing[i] = v.taut[i] = tautV[i] = slip[i] = 0; reel[i] = hash(i, 3);
    return i;
  };
  /** How hard the force took it this time, as a change of speed. */
  v.feed = (i, dv) => { if (i >= 0) v.load[i] = Math.max(v.load[i], Math.min(1, Math.log1p(dv) * 0.55)); };
  v.drop = (i) => { if (v.used[i] && v.let[i] < 0) v.let[i] = v.age; };
  v.holds = (id) => slotOf(id) >= 0;
  v.end = () => { v.on = false; v.used.fill(0); v.id.fill(null); };

  // ---- drawing it ----------------------------------------------------------------------------------------------
  let E = null, T = 0, px = 0.3, knot = 13, tied = 1, armLong = 0, ax = 1, az = 0;
  let qx = 0, qy = 0, qz = 0, far = 1, way = 0, tight = 0, tall = 5, seed = 0, shake = 0;

  function step() {
    const dt = Math.min(0.1, Math.max(0, v.age - last)), still = E.still; last = v.age;
    T = still ? 0 : v.age; px = E.wpp * E.scale;
    const c = v.centre;
    let sum = 0, home = 0; v.n = 0;
    for (let i = 0; i < N; i++) {
      if (!v.used[i]) continue;
      if (v.let[i] >= 0 && (still || v.age - v.let[i] >= P.letS)) { v.used[i] = 0; v.id[i] = null; continue; }
      v.n++;
      const d = Math.hypot(v.x[i] - c.x, v.z[i] - c.z), inside = d < knot + v.r[i];
      if (v.land[i] < 0 && (still || v.age - v.from[i] >= P.reachS + P.reachFarS * Math.min(1, d / v.reach))) v.land[i] = v.age;
      // Tight when the body is taken faster or is on its way in, and when it is too heavy to come.
      const want = v.land[i] < 0 || v.let[i] >= 0 ? 0 : inside ? 0.25 : Math.min(1, 0.15 + Math.max(v.load[i], v.closing[i] / 36, 0.95 * v.heavy[i]));
      if (still) v.taut[i] = want > 0 ? 1 : 0;
      else if (dt > 0) {
        // It snaps past straight and sings once.
        const w = 34, n = Math.max(1, Math.ceil(dt / 0.017)), h = dt / n;
        for (let q = 0; q < n; q++) { tautV[i] += ((want - v.taut[i]) * w * w - tautV[i] * 2 * 0.38 * w) * h; v.taut[i] += tautV[i] * h; }
      }
      v.load[i] *= Math.exp(-dt / 0.2);
      const f = v.age * 1.5 + hash(i, 8), e = f - Math.floor(f);
      slip[i] = still || v.land[i] < 0 ? 0 : v.heavy[i] * (e < 0.78 ? smooth(e / 0.78) : 1 - smooth((e - 0.78) / 0.22));
      if (!still) reel[i] += dt * (0.3 + 1.5 * clamp01(v.taut[i]) * (1 - v.heavy[i]));
      sum += clamp01(v.taut[i]); home += inside ? 1 : 0;
    }
    if (v.n > most) { most = v.n; K = lineGrains(most); }
    const ease = still ? 1 : 1 - Math.exp(-dt / 0.09);
    work += ((v.n ? sum / v.n : 0) - work) * ease;
    near += (home / (home + 3) - near) * ease;
    tied = still ? 1 : 0.3 + 0.7 * smooth(v.age / 0.14);
    knot = Math.max(P.knotWu, 30 * px) * tied * (1 - 0.2 * work + 0.55 * near);
    const hx = c.x - E.hand.x, hz = c.z - E.hand.z;
    armLong = Math.hypot(hx, hz);
    if (armLong > 1) { ax = hx / armLong; az = hz / armLong; }
  }

  /** A place on the line taken up, 0 at the knot, 1 at the body. It winds into the knot and is straight where it is tight. */
  function onLine(s) {
    const slack = 1 - tight, root = knot * 0.45, rho = root + (far - root) * s, left = 1 - s;
    const a = way + spin * (0.95 * slack * left * left + 1.5 * left ** 7);
    const wave = (slack * Math.sin(s * 9 - T * 8 + seed) * 3.2 + shake * Math.sin(T * 71 + seed * 3 + s * 5)) * px * Math.sin(Math.PI * clamp01(s));
    const ca = Math.cos(a), sa = Math.sin(a), c = v.centre;
    qx = c.x + ca * rho - sa * wave; qz = c.z + sa * rho + ca * wave;
    qy = c.y + (tall - c.y) * s + (3 + 0.05 * far) * Math.sin(Math.PI * clamp01(s));
  }
  /** A place on the arm, 0 at the hand, 1 at the knot. */
  function onArm(s) {
    const c = v.centre, h = E.hand, swell = Math.sin(Math.PI * clamp01(s)), start = Math.min(armLong, 15 * px), along = start + (armLong - start) * s;
    const bow = (spin * 0.09 * armLong + 4 * px * Math.sin(s * 7 - T * 6)) * swell;
    qx = h.x + ax * along - az * bow; qz = h.z + az * along + ax * bow; qy = h.y + (c.y - h.y) * s + 4 * swell;
  }
  /** Any place on the whole way from the hand out to that body, `d` world units along it. */
  function onWay(d, lined) {
    if (d > armLong && lined) onLine((d - armLong) / Math.max(1, far)); else onArm(armLong > 1 ? Math.min(1, d / armLong) : 1);
  }
  // A line is bent once a frame and its specks are strung along it.
  const BENDS = 22, lx = new Float64Array(BENDS + 1), ly = new Float64Array(BENDS + 1), lz = new Float64Array(BENDS + 1);
  function bend() { for (let b = 0; b <= BENDS; b++) { onLine((b / BENDS) ** 1.5); lx[b] = qx; ly[b] = qy; lz[b] = qz; } }
  function string(o, s, half) {
    const u = clamp01(s) ** (2 / 3) * BENDS, b = Math.min(BENDS - 1, Math.floor(u)), f = u - b;
    const hx = lx[b + 1] - lx[b], hy = ly[b + 1] - ly[b], hz = lz[b + 1] - lz[b], l = half / (Math.sqrt(hx * hx + hy * hy + hz * hz) || 1);
    o.x = lx[b] + hx * f; o.y = ly[b] + hy * f; o.z = lz[b] + hz * f; o.hx = hx * l; o.hy = hy * l; o.hz = hz * l;
  }
  function run(o, at, s, more, half, lined) {
    at(s + more, lined); const nx = qx, ny = qy, nz = qz;
    at(s, lined);
    const hx = nx - qx, hy = ny - qy, hz = nz - qz, l = half / (Math.sqrt(hx * hx + hy * hy + hz * hz) || 1);
    o.x = qx; o.y = qy; o.z = qz; o.hx = hx * l; o.hy = hy * l; o.hz = hz * l;
  }
  function aside(o, turn, wide, half) {
    const c = Math.sin(turn) * wide / (half || 1);
    o.x -= o.hz * c; o.z += o.hx * c; o.y += Math.cos(turn) * wide * 0.6;
  }

  function take(i) {
    const c = v.centre, dx = v.x[i] - c.x, dz = v.z[i] - c.z, d = Math.hypot(dx, dz);
    if (d > 0.5) way = Math.atan2(dz, dx); else way = base + i * 2.4;
    far = Math.max(knot * 0.5, d - v.r[i] * 0.95); tight = v.taut[i]; seed = i * 1.7;
    tall = v.y[i] + Math.max(2, v.r[i] * 0.4); shake = v.heavy[i] * clamp01(tight) * 0.9;
    bend();
  }

  /** Speck `k` of the line to body `i`. */
  function line(o, i, k) {
    const hands = Math.max(6, Math.min(24, Math.round(K * 0.36))), strands = K - hands, landed = v.land[i] >= 0;
    const start = clamp01((T - v.from[i]) / Math.max(0.02, P.reachS + P.reachFarS * Math.min(1, far / v.reach)));
    const head = landed ? 1 : 0.3 + 0.7 * start;
    o.white = 0; o.cyan = 0.5; o.violet = 0.6; o.heat = 0.3; o.a = 0;
    if (k >= strands && landed) { fingers(o, i, k - strands, hands); return; }
    const dust = k % 6 === 5, grip = clamp01(tight), flow = (k + hash(i, 5)) / (landed ? strands : K) - reel[i];
    const s = (landed ? flow - Math.floor(flow) : (k + 0.5) / K) * head, show = smooth((far - knot * 0.6) / (16 * px));
    const gap = far / strands, half = Math.min((2.6 + 2.6 * grip) * px, gap * 0.55 + 0.8 * px) * (dust ? 0.6 : 1);
    string(o, s, landed ? -half : half);
    const wide = dust ? 11 * (1 - 0.72 * grip) * (0.5 + hash(k, i)) : 1.7 + 4.5 * (1 - grip) * Math.sin(Math.PI * clamp01(0.15 + 0.85 * s));
    aside(o, s * far / (15 * px) * (1 + 0.6 * grip) + (k & 1) * Math.PI + seed - T * (dust ? 1.5 : 4) * (1 - 0.6 * grip), wide * px, half);
    // The haul itself: a beat of light down the line to the knot, faster the harder it has it.
    const beat = s + T * (1.2 + 1.6 * grip) + hash(i, 6), lit = E.still ? 0.3 : Math.max(0, Math.cos(beat * TAU)) ** 5 * grip;
    o.w = -(dust ? 0.75 : 1.05 + 0.3 * grip + 1.1 * lit + 0.4 * s * s) * E.scale;
    o.a = show * (dust ? 0.5 : 0.62 + 0.3 * grip) * smooth(s * 9 + 0.15); o.heat = 0.14 + 0.6 * lit + 0.16 * grip + 0.5 * slip[i]; o.violet = 0.3 + 0.5 * s; o.cyan = 1 - 0.65 * s;
    if (!landed) { const lead = smooth((s / head - 0.55) / 0.45); o.w -= 1.5 * lead * E.scale; o.a = 1 - 0.4 * (1 - s / head); o.heat = 0.2 + 0.7 * lead; }
  }

  /** Five of them from one palm on the side that faces the knot: the outer two hook round the rim, the rest lie over the top. */
  function fingers(o, i, k, count) {
    const digits = count >= 12 ? 5 : 3, d = k % digits, rows = Math.ceil(count / digits), w = (((k / digits) | 0) + 0.75) / rows;
    const q = (d - (digits - 1) / 2) / ((digits - 1) / 2), r = v.r[i], since = E.still ? 1 : v.age - v.land[i];
    // They close past the skin of it and ease off.
    const c = clamp01(since / P.shutS), shut = 1 - (1 - c) ** 3 * (1 - 1.6 * c), back = slip[i], out = w * shut * (1 - 0.34 * back), span = Math.min(1, 40 * px / r);
    const tip = smooth((w - 0.6) / 0.35), long = Math.min(4.6 * px, r * 1.5 * span / rows * 0.5);
    digit(o, q, out, v.x[i], tall, v.z[i], r, way, back, span, long, px);
    // Home in the pile it only rests a hand there, so that you can see what you have.
    const there = smooth((knot + r * 0.6 - far) / (r + 1));
    const hit = E.still ? 0 : 1 - clamp01((since - 0.02) / 0.12);
    o.w = -(2.3 - 0.9 * w + 0.9 * hit * tip) * E.scale; o.a = (0.96 - 0.25 * (1 - w) * (1 - clamp01(tight))) * (1 - 0.55 * there);
    o.heat = 0.25 + 0.5 * tip * (0.5 + 0.5 * clamp01(tight)) + 0.5 * hit; o.violet = 0.95 - 0.35 * tip; o.cyan = 0.4; o.white = hit > 0.25 && w > 0.8 ? 1 : 0;
  }

  /** How far out on its line speck `k` is, near enough, when everything turns for home. */
  const outward = (k) => { const m = K - Math.max(6, Math.min(24, Math.round(K * 0.36))); return k >= m ? 1 : (k + 0.5) / m; };
  function aim(j) { // a feeler
    way = base + (j + 0.5) * TAU / P.feelers + (E.still ? 0 : 0.11 * Math.sin(T * 0.9 + j * 2.1));
    far = (v.reach - 2 * px) * (E.still ? 1 : 0.28 + 0.72 * smooth((v.age - 0.02 * j) / 0.2));
    tight = 0.3; tall = v.centre.y; seed = j * 2.3 + 40; shake = 0;
    bend();
  }
  function feeler(o, j, k) {
    const flow = (k + 0.5) / P.feeler - T * 0.16, s = flow - Math.floor(flow), tip = smooth((s - 0.72) / 0.28), half = (2 + 2.4 * (1 - tip)) * px;
    string(o, s, half);
    aside(o, s * 11 + (k & 1) * Math.PI + seed - T * 2, (1 + 3 * Math.sin(Math.PI * s)) * px, half);
    // The end bends and pats about, as a hand does in the dark.
    const pat = tip * tip * 13 * px * Math.sin(T * 2.6 + j * 1.9 + (E.still ? 1 : 0)), ux = Math.cos(way), uz = Math.sin(way);
    o.x -= uz * pat; o.z += ux * pat;
    o.w = -(1 + 1.3 * tip) * E.scale; o.a = (0.3 + 0.55 * tip) * smooth(s * 6) * smooth((1 - s) * 14); o.heat = 0.1 + 0.5 * tip; o.violet = 0.35; o.cyan = 0.9 - 0.3 * s; o.white = 0;
  }

  /** A place on that cord. It rolls, so it is a ball and never a sign. */
  function onCord(b, turn, cl, sl) {
    const m = (1.9 + Math.cos(3 * b + 0.5 * Math.sin(b + T * 0.9))) / 2.9, g = 2 * b - turn * 0.6 * spin, z = Math.sin(g) * m, y = Math.sin(3 * b) * 0.62;
    qx = Math.cos(g) * m; qz = z * cl - y * sl; qy = z * sl + y * cl;
  }
  /** The cord of the knot: over and under itself three times. Every line ends in it. */
  function cord(o, k) {
    const turn = E.still ? 0 : tooth(T * (2.6 + 2 * work)) * 0.19 + T * 0.25, a = (k + 0.5) / P.knot * TAU + turn * spin, twin = k & 1 ? 1 : -1;
    const lean = base + (E.still ? 0.9 : T * 0.9), cl = Math.cos(lean), sl = Math.sin(lean);
    onCord(a + 0.03, turn, cl, sl); const nx = qx, nz = qz; onCord(a, turn, cl, sl);
    const c = v.centre, l = Math.hypot(nx - qx, nz - qz) || 1, half = Math.min(4.2, 300 / P.knot * knot / (13 * 1.25)) * px * 0.9, tx = (nx - qx) / l * spin, tz = (nz - qz) / l * spin;
    const wide = twin * (1.5 - 0.6 * work) * px, over = qy;
    o.x = c.x + qx * knot - tz * wide; o.z = c.z + qz * knot + tx * wide; o.y = c.y + over * knot * 0.4 + 2;
    o.hx = tx * half; o.hz = tz * half; o.hy = 0;
    const gear = E.still ? 0.3 : Math.max(0, Math.cos((k / P.knot * 3 - T * (0.8 + work)) * TAU)) ** 4;
    o.w = -(1.9 + 0.6 * over + 0.9 * gear * (0.4 + work)) * E.scale; o.a = 0.72 + 0.28 * over;
    o.heat = 0.16 + 0.55 * gear * (0.3 + 0.7 * work); o.violet = 0.45 + 0.4 * work; o.cyan = over > 0 ? 0.9 : 0.25; o.white = 0;
  }

  function stem(o, k) {
    const flow = (k + hash(k, 2) * 0.5) / P.arm + T * 0.75, s = flow - Math.floor(flow), half = Math.min(armLong / P.arm * 0.8 + px, 7.5 * px);
    run(o, onArm, s, 0.02, half);
    aside(o, s * 9 + (k % 3) * TAU / 3 - T * 5, (1.2 + 3.4 * Math.sin(Math.PI * s)) * px, half);
    o.w = -(0.95 + 0.6 * Math.sin(Math.PI * s)) * E.scale; o.white = 0;
    o.a = smooth((armLong - knot * 0.8) / (22 * px)) * smooth(s * 7) * 0.9 * Math.min(1, 620 * px / (armLong + 1)); o.heat = 0.25; o.violet = 0.15 + 0.5 * s; o.cyan = 1 - 0.5 * s;
  }

  /** Home, the way it came. `d` is how far out on that way it was. */
  function swim(o, k, d, late, lined) {
    const h = (v.age - v.letGo - late - 0.24 * hash(k, 12)) / P.homeS;
    if (h >= 1) { o.a = 0; return; }
    if (h <= 0) return;
    const e = h * h * (1.9 - 0.9 * h), g = smooth(h * 3.4), ox = o.x, oy = o.y, oz = o.z, hx = o.hx, hy = o.hy, hz = o.hz;
    const end = v.free || !E.arm ? armLong : 0, at = end + Math.max(0, d - end) * (1 - e), half = (2 + 5 * Math.sin(Math.PI * h)) * px;
    run(o, onWay, at, -2 * px, half, lined);
    aside(o, k * 1.3 - T * 9, (1 + 10 * hash(k, 13)) * Math.sin(Math.PI * clamp01(0.15 + 0.85 * h)) * px, half);
    o.x = ox + (o.x - ox) * g; o.y = oy + (o.y - oy) * g; o.z = oz + (o.z - oz) * g;
    o.hx = hx + (o.hx - hx) * g; o.hy = hy + (o.hy - hy) * g; o.hz = hz + (o.hz - hz) * g;
    o.w += (-(1.2 + hash(k, 4)) * E.scale - o.w) * g; o.a = (o.a + ((hash(k, 14) > 0.5 ? 0.5 : 0.12) - o.a) * g) * smooth((1 - h) * 5); o.heat += (0.35 - o.heat) * g; o.violet *= 1 - 0.7 * g; o.cyan += (1 - o.cyan) * 0.6 * g; o.white = 0;
  }

  /** Everything of it that shows, one speck at a time, to `put(o, lens, into)`. `o` is the caller's. `half` draws every second one. */
  v.advance = env => { E = env; step(); };
  v.draw = (env, o, put, lens, into, half = false) => {
    E = env; step();
    const going = v.letGo >= 0, by = half ? 2 : 1, ship = env.ship, c = v.centre, arm = env.arm && !v.free;
    if (going && env.still) return;
    const keep = () => {
      // Your own ship is never under it.
      const d = Math.hypot(o.x - ship.x, o.z - ship.z) / ship.r;
      if (d < 1.5) o.a *= smooth((d - 0.95) / 0.5);
      if (o.a > 0.004) put(o, lens, into);
    };
    for (let k = 0; k < P.arm && arm; k += by) { stem(o, k); if (going) swim(o, k, armLong * hash(k, 7), 0.02 * (k & 3), false); keep(); }
    for (let k = 0; k < P.knot; k += by) { cord(o, k); if (going) swim(o, k, armLong + 1, 0.06 + 0.06 * k / P.knot, false); keep(); }
    for (let i = 0; i < N; i++) {
      if (!v.used[i]) continue;
      take(i);
      const gone = v.let[i] >= 0 ? clamp01((v.age - v.let[i]) / P.letS) : 0;
      for (let k = 0; k < K; k += by) {
        line(o, i, k);
        if (going) swim(o, k, armLong + far * outward(k), P.homeLateS * hash(k, i), true);
        else if (gone > 0) {
          // This one is out of its hands. They run back to the knot.
          const e = gone * gone, ox = o.x, oy = o.y, oz = o.z, g = smooth(gone * 3);
          run(o, onLine, (1 - e) * outward(k), -0.02, 4 * px);
          o.x = ox + (o.x - ox) * g; o.y = oy + (o.y - oy) * g; o.z = oz + (o.z - oz) * g; o.a *= 1 - smooth((gone - 0.6) / 0.4);
        }
        keep();
      }
    }
    const open = v.n === 0 ? 7 : v.n < 4 ? 5 : v.n < 9 ? 3 : 0;
    for (let j = 0, shown = 0; j < P.feelers && shown < open; j++) {
      const mid = base + (j + 0.5) * TAU / P.feelers;
      let clear = true;
      for (let i = 0; i < N && clear; i++) if (v.used[i]) clear = Math.abs(wrap(Math.atan2(v.z[i] - c.z, v.x[i] - c.x) - mid)) > 0.5;
      if (!clear) continue;
      shown++; aim(j);
      for (let k = 0; k < P.feeler; k += by) { feeler(o, j, k); if (going) swim(o, k, armLong + far * (k + 0.5) / P.feeler, P.homeLateS * hash(k, j), true); keep(); }
    }
  };
  return v;
}
