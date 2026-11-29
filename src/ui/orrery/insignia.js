// The instrument hand — geometry for the ORRERY marks (design/frontend/ORRERY.md §5, "authored SVG").
//
// A mark is GENERATED from its centre on a 24-unit grid: rings share one centre, graduations come from
// dividing the circle, a pattern from rotating one element. It is concentric and symmetric by
// construction. Nothing is typed by eye; the arsenal's first marks were, and that is where their
// off-centre rings and guessed curves came from.
//
// An engraved dial is cut in three weights, and so is a mark:
//   structure 1.7   the outline that still reads at 16 px
//   form      1.25  the interior shape
//   hairline  .85   graduations, rays, orbits — texture when small, detail when large
// Anything with mass or a point is a solid fill (the Hand, a needle, a charge), tapering to its tip the
// way a compass point does. One stroke weight for everything is the flat look this replaces.
//
// Pure maths: no DOM, no state, deterministic. Angles are dial degrees — 0 is straight up, increasing
// clockwise — the convention svg.js already reads a dial in.

export const LINE = Object.freeze({ structure: 1.7, form: 1.25, hairline: 0.85 });

const DEG = Math.PI / 180;
const n = (value) => { const r = Math.round(value * 100) / 100; return Object.is(r, -0) ? 0 : r; };
const pt = ([x, y]) => `${n(x)} ${n(y)}`;

/** A pen at the mark's centre. Every method appends a part and returns the pen. */
export class Pen {
  constructor(cx = 12, cy = 12) { this.cx = cx; this.cy = cy; this.parts = []; }

  /** A point at radius r and dial angle deg around the mark's centre. */
  at(r, deg) { const a = deg * DEG; return [this.cx + r * Math.sin(a), this.cy - r * Math.cos(a)]; }
  /** The same around any centre. */
  on(x, y, r, deg) { const a = deg * DEG; return [x + r * Math.sin(a), y - r * Math.cos(a)]; }

  // ---- raw parts ----------------------------------------------------------------------------
  /** `M x y L x y …`, closed on request. */
  path(points, close = false) { return 'M' + points.map(pt).join('L') + (close ? 'Z' : ''); }
  stroke(d, weight = LINE.form, attrs) { this.parts.push({ tag: 'path', d, 'stroke-width': n(weight), ...attrs }); return this; }
  fill(d, attrs) { this.parts.push({ tag: 'path', d, fill: 'currentColor', stroke: 'none', ...attrs }); return this; }
  dot(x, y, r, attrs) { this.parts.push({ tag: 'circle', cx: n(x), cy: n(y), r: n(r), fill: 'currentColor', stroke: 'none', ...attrs }); return this; }
  hollow(x, y, r, weight = LINE.form, attrs) { this.parts.push({ tag: 'circle', cx: n(x), cy: n(y), r: n(r), 'stroke-width': n(weight), ...attrs }); return this; }
  ring(r, weight) { return this.hollow(this.cx, this.cy, r, weight); }

  // ---- lines and polygons ---------------------------------------------------------------------
  /** A polyline through points, optionally closed (a straight-edged polygon). */
  line(points, weight = LINE.form, close = false) { return this.stroke(this.path(points, close), weight); }
  poly(points, attrs) { return this.fill(this.path(points, true), attrs); }

  /** A regular polygon of n sides; `rot` dial degrees turns it. */
  ngon(r, sides, { rot = 0, weight = LINE.form, fill = false, at = null } = {}) {
    const [ox, oy] = at || [this.cx, this.cy];
    const points = Array.from({ length: sides }, (_, i) => this.on(ox, oy, r, rot + (360 / sides) * i));
    return fill ? this.poly(points) : this.line(points, weight, true);
  }

  /** A square of half-side h with its corners cut by c — the housing every bomb is cased in. */
  case(half = 9.4, cut = 2.8, weight = LINE.structure) {
    return this.line([[this.cx - half + cut, this.cy - half], [this.cx + half - cut, this.cy - half],
      [this.cx + half, this.cy - half + cut], [this.cx + half, this.cy + half - cut],
      [this.cx + half - cut, this.cy + half], [this.cx - half + cut, this.cy + half],
      [this.cx - half, this.cy + half - cut], [this.cx - half, this.cy - half + cut]], weight, true);
  }

  // ---- arcs and graduations -------------------------------------------------------------------
  /** An arc clockwise from a0 to a1 (dial degrees) around the mark's centre. */
  arc(r, a0, a1, weight = LINE.hairline, at = null) { return this.stroke(this.arcD(r, a0, a1, at), weight); }
  arcD(r, a0, a1, at = null) {
    const [ox, oy] = at || [this.cx, this.cy], span = a1 - a0;
    const [x0, y0] = this.on(ox, oy, r, a0), [x1, y1] = this.on(ox, oy, r, a1);
    return `M${pt([x0, y0])}A${n(r)} ${n(r)} 0 ${Math.abs(span) > 180 ? 1 : 0} ${span >= 0 ? 1 : 0} ${pt([x1, y1])}`;
  }

  /** Graduations on a circle: `count` radial ticks, every `every`th one long. */
  ticks(r, count, { every = 0, len = 1.5, majorLen = 2.6, weight = LINE.hairline, majorWeight = LINE.form, rot = 0 } = {}) {
    let minor = '', major = '';
    for (let i = 0; i < count; i++) {
      const a = rot + (360 / count) * i, isMajor = every && i % every === 0;
      const seg = this.path([this.at(r - (isMajor ? majorLen : len), a), this.at(r, a)]);
      if (isMajor) major += seg; else minor += seg;
    }
    if (minor) this.stroke(minor, weight);
    if (major) this.stroke(major, majorWeight);
    return this;
  }

  /** Rays out of one ring: n of them from r0 to r1, every `every`th one reaching `far`. */
  rays(count, r0, r1, { every = 0, far = r1, weight = LINE.form, minorWeight = null, rot = 0 } = {}) {
    let major = '', minor = '';
    for (let i = 0; i < count; i++) {
      const a = rot + (360 / count) * i, isMajor = !every || i % every === 0;
      const seg = this.path([this.at(r0, a), this.at(isMajor ? r1 : far, a)]);
      if (isMajor) major += seg; else minor += seg;
    }
    if (major) this.stroke(major, weight);
    if (minor) this.stroke(minor, minorWeight || weight);
    return this;
  }

  // ---- tapered solids (the pointer family) ------------------------------------------------------
  /** Draw with a pen centred elsewhere and fold its parts in. */
  at_(cx, cy, draw) { const pen = new Pen(cx, cy); draw(pen); this.parts.push(...pen.parts); return this; }

  /** A solid triangle: tip at `tip`, base centred `length` back along the unit vector `u`, `half` wide. */
  dartAt(tip, u, length, half) {
    const [bx, by] = [tip[0] - u[0] * length, tip[1] - u[1] * length];
    return this.fill(this.path([tip, [bx - u[1] * half, by + u[0] * half], [bx + u[1] * half, by - u[0] * half]], true));
  }

  /** A head tangent to a circle at (r, deg), pointing the way the dial runs — the end of a swept arrow. */
  tangent(deg, r, length = 2.6, half = 1.5, at = null) {
    const [ox, oy] = at || [this.cx, this.cy], a = deg * DEG;
    return this.dartAt(this.on(ox, oy, r, deg), [Math.cos(a), Math.sin(a)], length, half);
  }

  /**
   * A leaf: a lozenge tapering to a point at both ends, lying along dial angle `deg` from radius r0
   * (base; negative reaches past the centre) to r1 (tip), widest (`half` units) at radius `waist`.
   * Filled by default — a stroked leaf is the open half of a point.
   */
  leaf(deg, r0, r1, half, { waist = (r0 + r1) / 2, solid = true, weight = LINE.form } = {}) {
    const a = (deg + 90) * DEG, [bx, by] = this.at(r0, deg), [tx, ty] = this.at(r1, deg), [wx, wy] = this.at(waist, deg);
    const d = this.path([[bx, by], [wx + half * Math.sin(a), wy - half * Math.cos(a)], [tx, ty],
      [wx - half * Math.sin(a), wy + half * Math.cos(a)]], true);
    return solid ? this.fill(d) : this.stroke(d, weight, { 'stroke-linejoin': 'bevel' });
  }

  /** A compass point: a leaf split along its axis, one half solid and the other open. */
  point(deg, r0, r1, half, { waist = r0 + (r1 - r0) * 0.42, right = true, weight = LINE.hairline } = {}) {
    const a = (deg + 90) * DEG, [bx, by] = this.at(r0, deg), [tx, ty] = this.at(r1, deg), [wx, wy] = this.at(waist, deg);
    const sideA = [wx + half * Math.sin(a), wy - half * Math.cos(a)], sideB = [wx - half * Math.sin(a), wy + half * Math.cos(a)];
    this.fill(this.path([[bx, by], [tx, ty], right ? sideA : sideB], true));
    return this.stroke(this.path([[bx, by], [tx, ty], right ? sideB : sideA], true), weight, { 'stroke-linejoin': 'bevel' });
  }

  /**
   * A solid arrowhead whose tip is at radius rTip along `deg`. `length` is positive when it points
   * outward (its base nearer the centre) and negative when it points inward.
   */
  dart(deg, rTip, length, half) {
    const a = deg * DEG;
    return this.dartAt(this.at(rTip, deg), [Math.sign(length) * Math.sin(a), -Math.sign(length) * Math.cos(a)], Math.abs(length), half);
  }

  /** A shaft with a solid head at its far end: an arrow along `deg` from r0 to rTip, outward or inward. */
  arrow(deg, r0, rTip, { head = 2.6, half = 1.7, weight = LINE.hairline } = {}) {
    const sign = rTip >= r0 ? 1 : -1;
    this.stroke(this.path([this.at(r0, deg), this.at(rTip - head * sign + 0.2 * sign, deg)]), weight);
    return this.dart(deg, rTip, head * sign, half);
  }

  /** A V opening along `deg`: its apex at radius r, arms reaching back by `depth` and out by `span`. */
  chevron(deg, r, span, depth, weight = LINE.form) {
    const apex = this.at(r, deg), a = (deg + 90) * DEG, back = this.at(r - depth, deg);
    return this.stroke(this.path([[back[0] - span * Math.sin(a), back[1] + span * Math.cos(a)], apex,
      [back[0] + span * Math.sin(a), back[1] - span * Math.cos(a)]]), weight);
  }

  /**
   * A trail that follows a circle and thins as it goes: from a0 to a1 on radius r, `from` half-wide at
   * the start and `to` at the end. A comet tail, a swept hand, a spiral arm.
   */
  trail(r, a0, a1, from, to, { steps = 14 } = {}) {
    const outer = [], inner = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, a = a0 + (a1 - a0) * t, w = from + (to - from) * t;
      outer.push(this.at(r + w, a)); inner.unshift(this.at(r - w, a));
    }
    return this.fill(this.path([...outer, ...inner], true));
  }

  /** A teardrop: a bulb of radius r at (x, y) drawn out to a point at (tx, ty). A drip, a flame, a bolt. */
  dropD(x, y, r, tx, ty) {
    const dx = tx - x, dy = ty - y, d = Math.hypot(dx, dy), al = Math.acos(Math.min(r, d) / (d || 1));
    const base = Math.atan2(dy, dx);
    return `M${pt([tx, ty])}L${pt([x + Math.cos(base + al) * r, y + Math.sin(base + al) * r])}`
      + `A${n(r)} ${n(r)} 0 1 1 ${pt([x + Math.cos(base - al) * r, y + Math.sin(base - al) * r])}Z`;
  }
  drop(x, y, r, tx, ty, attrs) { return this.fill(this.dropD(x, y, r, tx, ty), attrs); }

  /** An ellipse at (x, y) with its major axis rx turned `rot` degrees from horizontal: an orbit seen edge-on. */
  disc(x, y, rx, ry, rot = 0, weight = LINE.hairline) {
    const a = rot * DEG, dx = Math.cos(a) * rx, dy = Math.sin(a) * rx;
    return this.stroke(`M${pt([x - dx, y - dy])}A${n(rx)} ${n(ry)} ${n(rot)} 1 1 ${pt([x + dx, y + dy])}`
      + `A${n(rx)} ${n(ry)} ${n(rot)} 1 1 ${pt([x - dx, y - dy])}`, weight);
  }

  /** A lightning bolt from (x0, y0) to (x1, y1): six points, a tip at each end, `width` across its waist. */
  bolt(x0, y0, x1, y1, width = 4) {
    const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy), ux = dx / d, uy = dy / d, nx = uy, ny = -ux;
    const kinks = [[0, 0.1], [0.6, -0.5], [0.6, -0.04], [1, -0.1], [0.4, 0.5], [0.4, 0.06]];
    return this.fill(this.path(kinks.map(([s, t]) => [x0 + ux * d * s + nx * t * width, y0 + uy * d * s + ny * t * width]), true));
  }

  /** A sine wave sampled across [x0, x1] at height y — a field line, a current. */
  wave(x0, x1, y, amplitude, periods, weight = LINE.form, { steps = 24, phase = 0 } = {}) {
    const points = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps; return [x0 + (x1 - x0) * t, y - Math.sin(t * periods * Math.PI * 2 + phase) * amplitude];
    });
    return this.stroke(this.path(points), weight);
  }

  /** An Archimedean spiral of `turns` revolutions opening to radius r. */
  spiral(r, turns, weight = LINE.hairline, { steps = 48, rot = 0, clockwise = true } = {}) {
    const points = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps; return this.at(r * t, rot + (clockwise ? 1 : -1) * 360 * turns * t);
    });
    return this.stroke(this.path(points), weight);
  }

  /** Repeat a drawing n times around the centre: fn(i) is called with each element's dial angle. */
  repeat(count, fn, { rot = 0 } = {}) { for (let i = 0; i < count; i++) fn(rot + (360 / count) * i, i); return this; }

  /** Repeat a drawing across an arc of `spread` degrees centred on `rot`, a fan. */
  fan(count, spread, rot, fn) {
    for (let i = 0; i < count; i++) fn(rot - spread / 2 + (spread * i) / (count - 1), i);
    return this;
  }

  /**
   * A tapered band along a cubic curve: a lash, a cable under tension. `w0` half-wide where it
   * starts, `w1` where it ends.
   */
  lash(p0, c0, c1, p1, w0, w1, { steps = 16 } = {}) {
    const point = (t) => { const m = 1 - t; return [0, 1].map((k) => m * m * m * p0[k] + 3 * m * m * t * c0[k] + 3 * m * t * t * c1[k] + t * t * t * p1[k]); };
    const outer = [], inner = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, [x, y] = point(t), [xa, ya] = point(Math.max(0, t - 0.01)), [xb, yb] = point(Math.min(1, t + 0.01));
      const dx = xb - xa, dy = yb - ya, d = Math.hypot(dx, dy) || 1, w = w0 + (w1 - w0) * t;
      outer.push([x - (dy / d) * w, y + (dx / d) * w]); inner.unshift([x + (dy / d) * w, y - (dx / d) * w]);
    }
    return this.fill(this.path([...outer, ...inner], true));
  }
}

/** A pen centred on (cx, cy) — 12,12, the middle of the 24 grid, unless a mark lives elsewhere. */
export function insignia(cx, cy = cx) { return new Pen(cx, cy); }
