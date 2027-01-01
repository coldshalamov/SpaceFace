// Flight plane, metres, +y up the screen. The caller owns the clock and the
// hand velocity (last 60 ms). No integration here: the climb can run backwards.
import { armPoint, foldNear, FRIEND, smoothstep as ease } from '../../friendShape.js';

export const MAX = 9216;
export const STRIDE = 6; // centre, directed length, depth, exposed edge
const TAU = Math.PI * 2;
const { sin, cos, sqrt } = Math;
const mix = (a, b, f) => a + (b - a) * f;
const fract = x => x - Math.floor(x);
const point = () => ({ x: 0, y: 0 });
const steps = 64;
const joints = (steps + 1) * 9;

// Two folded shoulders, three long feelers, a trailing weight. Control
// points are in metres. Only the first finger belongs to the hand.
const arms = [
  [14, 17, 36, 16, 48, 33],
  [-18, -7, -51, -12, -45, 17],
  [21, -23, -25, -41, -3, -53],
  [-1, 28, -35, 26, -20, 40],
  [22, -15, 27, 9, 46, -6],
  [-17, -4, -12, -42, -36, -27],
  [-24, -4, -49, 13, -32, 24],
  [24, -2, 6, -41, 29, -35],
  [8, 21, -18, 31, 12, 37],
];

// Stable seats, sampled in a low-discrepancy order. Only the common
// rotation of each braid changes per frame.
const seats = new Float32Array(MAX * 5);
for (let i = 0; i < MAX; i++) {
  const row = Math.floor(i / 12), j = i % 12;
  const u = fract(row * .381966 + j * .13);
  const a = u * 10.8 + j * 1.7 + row % 3 * TAU / 3;
  const width = .2 + 2.3 * (1-u) + 1.9 * sin(u * 5.4) * (1-u)**3;
  seats.set([u, sin(a), cos(a), .6 + 1.8 * fract(i * .56984), width], i * 5);
}

export function createBody() {
  return {
    data: new Float32Array(MAX * STRIDE), count: 0,
    pointer: point(), centre: point(), tips: [], ends: arms.map(point),
    rope: point(), held: point(), spine: new Float32Array(joints * 4),
    grade: 0, blue: 0, dim: 0,
  };
}

function set(p, x, y) {
  p.x = x;
  p.y = y;
}

function finger(b, j, size, open, small, input) {
  const { hand, hull, reach, mood, pxPerM: ppm, time } = input;
  const [ax, ay, bx, by, ex, ey] = arms[j];
  const target = reach?.[j];
  const dx = hand.x - hull.x, dy = hand.y - hull.y;
  const vx = hand.vx || 0, vy = hand.vy || 0;
  const lead = .12 / Math.max(1, Math.hypot(vx, vy) * .12 / 12);
  const goalX = target ? target.x - b.centre.x : dx;
  const goalY = target ? target.y - b.centre.y : dy;
  const scale = size * (.12 + .88 * open);
  const follow = target || j === 0;
  const distance = Math.hypot(goalX, goalY);
  const limit = Math.min(1, (j ? 53 : 62) * scale / (distance || 1));
  const taut = follow ? ease((distance / scale - 45) / 17) : 0;
  const angle = Math.atan2(-dy, -dx);
  const fold = foldNear(Math.hypot(dx, dy) * ppm);
  const pose = { reach: FRIEND.reach * (1 - .7 * fold), gap: FRIEND.gap,
    order: mood === 'working' ? 1 : 0, spread: FRIEND.fanRad * (1 - .8 * fold), t: time, fold };
  const spot = {};
  const phase = TAU * time / (9 - 5 * small) + j * 4.3;
  const rest = mood === 'rest';
  const sway = (rest ? 1 / ppm : 3 * scale) * sin(phase);
  const tailX = follow ? goalX * limit : ex * scale + sway;
  const tailY = follow ? goalY * limit : ey * scale + sway * .6;
  const at = j * (steps + 1) * 4;
  const s = b.spine;
  for (let k = 0; k <= steps; k++) {
    const u = k / steps, v = 1 - u;
    const a = 3 * u * v * v, d = 3 * u * u * v, e = u ** 3;
    const pull = follow ? 1 : 0;
    const flex = scale * sin(phase - 4 * u) * u * v * (rest ? .5 : 14);
    let x = scale * (a * ax + d * bx * (1 - .8 * pull)) + (e + d * pull * .7) * tailX + flex;
    let y = scale * (a * ay + d * by * (1 - .8 * pull)) + (e + d * pull * .7) * tailY - flex * .7;
    if (!target) {
      const look = lead * (j ? .22 * u : d) * open;
      x += look * vx;
      y += look * vy;
      // The last few metres fold back on the stroke. Leave the contacts
      // still, including the finger under the hand.
      if (j) {
        const hook = scale * ease((u - .73) / .27) * (5 + 3 * sin(phase));
        x += hook * sin(j * 2.7);
        y += hook * cos(j * 2.7);
      }
    }
    if (taut) {
      x = mix(x, tailX * u, taut);
      y = mix(y, tailY * u, taut);
    }
    if (small && !target) {
      armPoint(spot, j, input.arms, u, pose);
      x = mix(x, (cos(angle) * spot.a - sin(angle) * spot.b) / ppm, small);
      y = mix(y, (sin(angle) * spot.a + cos(angle) * spot.b) / ppm, small);
    }
    const o = at + k * 4;
    s[o] = b.centre.x + x;
    s[o + 1] = b.centre.y + y;
    if (k) {
      const tx = s[o] - s[o - 4], ty = s[o + 1] - s[o - 3];
      const l = sqrt(tx * tx + ty * ty) || 1;
      s[o - 2] = tx / l;
      s[o - 1] = ty / l;
    }
  }
  const end = at + steps * 4;
  set(b.ends[j], s[end], s[end + 1]);
  if (target && limit === 1) set(b.ends[j], target.x, target.y);
  if (!target && j === 0 && !small && limit === 1) set(b.ends[j], hand.x, hand.y);
  b.tips.push(b.ends[j]);
}

function moths(b, t, hand, ppm, span) {
  const back = ease((t - 1.2) / .3);
  b.dim = ease(t - .2) * (1 - back);
  const learn = -.045 * ease((t - 1.5) / .4) + .165 * ease((t - 2) / .6);
  const speed = Math.hypot(hand.vx || 0, hand.vy || 0) * ppm;
  for (let i = 0; i < b.count; i++) {
    const o = i * STRIDE, d = b.data;
    const arrived = i === 0 ? 0 : .3 + .9 * sqrt((i - 1) / 59);
    const travel = 1 - ease((t - arrived) / .52);
    const a = i * 2.39996 + .1 * sin(t * 6 + i) * Math.min(1, speed / 30);
    const r = (10 + i % 4 * 2 + back * 7 + span * travel) / ppm;
    const slip = i % 6 === 1 ? -.11 * ease((speed - 380) / 350) : learn;
    const l = (10 + i % 5) / ppm;
    d[o] = hand.x + cos(a) * r + (hand.vx || 0) * slip;
    d[o+1] = hand.y + sin(a) * r + (hand.vy || 0) * slip;
    d[o+2] = -cos(a) * l;
    d[o+3] = -sin(a) * l;
    d[o+4] = .5;
    d[o+5] = i === 6 ? 2 : .95;
  }
}

export function shape(b, input) {
  const { grains, arms: n, hand, hull, time, pxPerM: ppm, mood, age = time, unfold = 1 } = input;
  const flood = mood === 'flood';
  const swarm = mood === 'moths';
  const blue = mood === 'fed' || mood === 'spent' || mood === 'companion' || mood === 'grown'
    || (mood === 'working' && grains <= 1280);
  const small = flood || swarm ? 0 : blue ? 1 - ease((grains - 320) / 960)
    : 1 - ease((grains - 151) / 159);
  b.count = Math.min(MAX, Math.max(0, grains | 0));
  b.tips.length = 0;
  b.dim = 0;
  b.blue = blue ? 1 : small;
  b.grade = swarm ? 0 : flood ? ease(age / .8) : (1 - b.blue) * ease(grains / 1200);
  set(b.pointer, hand.x, hand.y);
  set(b.centre, mix(hull.x, hand.x, small), mix(hull.y, hand.y, small));
  const size = flood ? 1 : Math.max(.17, (b.count / MAX) ** .32);
  for (let j = 0; j < Math.min(n, 9); j++) {
    finger(b, j, size, flood ? 0 : ease(unfold * 10 - j), small, input);
  }
  const rope = b.tips[0] || hand, held = b.tips[1] || rope;
  set(b.rope, rope.x, rope.y);
  set(b.held, held.x, held.y);
  if (swarm) {
    moths(b, age, hand, ppm, input.span || 900);
    return b;
  }
  const d = b.data, s = b.spine;
  const breath = sin(time * TAU / 9);
  const root = mix((5 + .25 * breath) * size, 14 / ppm, small);
  const count = b.tips.length;
  const slack = mood === 'working' ? .38 : mood === 'afraid' ? 1.6 : 1;
  const twist = sin(breath * .36), turn = cos(breath * .36);
  const beam = Math.atan2(hull.y - hand.y, hull.x - hand.x);
  const caHull = cos(hull.angle ?? Math.PI/2), saHull = sin(hull.angle ?? Math.PI/2);
  for (let i = 0; i < b.count; i++) {
    // Prefixes are distributed over all nine arms. Shedding grains never
    // renumbers the ones that remain.
    const o = STRIDE * i, lane = i % 12;
    const j = count && lane < 9 ? lane % count : -1;
    const seat = 5 * i;
    const seed = fract(i * .618033989);
    let x, y, tx, ty, depth, edge;
    if (j >= 0) {
      const u = i < count ? .99999 : seats[seat];
      const k = Math.floor(u * steps);
      const p = (j * (steps + 1) + k) * 4;
      const f = u * steps - k;
      tx = s[p+2];
      ty = s[p+3];
      const ca = seats[seat+2], sa = seats[seat+1];
      const width = mix(size * seats[seat+4], 3 / ppm, small);
      depth = ca * turn - sa * twist;
      const cross = i < count ? 0 : width * ((sa * turn + ca * twist) * slack + (seed - .5) * .65);
      x = mix(s[p], s[p+4], f) - ty * cross;
      y = mix(s[p+1], s[p+5], f) + tx * cross;
      const lit = Math.max(0, depth);
      edge = .18 + .66 * lit * lit + .16 * seed;
    } else {
      const t = fract(i * .754877666);
      const a = seed * TAU + time * .09 + 1.6 * t;
      const r = root * (.89 + 1.52 * t * t + .12 * sin(a * 3 + breath));
      tx = -sin(a);
      ty = cos(a);
      x = b.centre.x + ty * r;
      y = b.centre.y - tx * r * (.88 + .19 * t);
      depth = sin(5 * a - t * 8);
      const lit = Math.max(0, depth);
      edge = .1 + .82 * lit * lit * lit * lit * lit + .1 * t;
      if (small) {
        const hide = mood === 'scrap' || grains <= 15;
        const angle = hide ? -2.36 + seed * 1.58 : a;
        const dist = (11 + t * (hide ? 10 : 17) + sin(time * 9 + i)) / ppm;
        x = mix(x, hand.x + dist * cos(angle), small);
        y = mix(y, hand.y + dist * sin(angle), small);
      }
    }
    let length = mix(seats[seat+3], 10 / ppm, small);
    if (flood) {
      const start = i === MAX-1 ? .98 : .98 * sqrt(i / MAX);
      const run = ease((age - start) / .32);
      const settle = ease((age - start - .29) / .17);
      const spread = (seed - .5) * (1 + start * 7) * sin(run * Math.PI);
      const rim = i < 60 ? (17 + i % 4 * 2) * (1 - ease(age / .2)) / ppm : 0;
      x = mix(mix(hand.x + rim*cos(i*2.39996), hull.x, run) - sin(beam)*spread, x, settle);
      y = mix(mix(hand.y + rim*sin(i*2.39996), hull.y, run) + cos(beam)*spread, y, settle);
      tx = mix(cos(beam), tx, settle);
      ty = mix(sin(beam), ty, settle);
      length = mix(12 / ppm, length, settle);
    }
    // Make a cradle around the tin. Leave a narrow dark gap even when
    // the drone is barely twenty pixels long.
    if (small < 1 && !flood && j >= 0 && i >= count) {
      const dx = x - hull.x, dy = y - hull.y;
      const along = (dx*caHull + dy*saHull) / 4.6;
      const across = (dy*caHull - dx*saHull) / 2.7;
      const radius = along*along + across*across;
      if (radius < 1 && radius > .000001) {
        const push = mix(1 / sqrt(radius), 1, small);
        x = hull.x + dx*push;
        y = hull.y + dy*push;
      }
    }
    if (i === 6) {
      x = hand.x + 8 / ppm;
      y = hand.y - 6 / ppm;
      tx = .55;
      ty = .83;
      length = 7 / ppm;
    }
    d[o] = x;
    d[o+1] = y;
    d[o+2] = tx * length;
    d[o+3] = ty * length;
    d[o+4] = depth;
    d[o+5] = i === 6 ? 2 : edge;
  }
  return b;
}

