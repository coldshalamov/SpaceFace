// How the scripted 47-A pilot tows. Like a careful person, it picks a velocity for the
// load, leads it on the rope, and looks ten seconds down the road before committing. Every
// choice is flown forward first against the same rope and thrust the game uses, so slowing,
// going round and stopping all come from one question: which way keeps both hulls and the line safe?

// The Hitch on the overhead stick, measured free of any load: full stick gains 196 WU/s each
// second and the response is linear past the stick's deadzone.
export const FULL_THRUST = 196;
export const STICK_DEADZONE = 0.12;
// attachment_massline: 170 per WU of stretch, 0.9 of critical damping, overloaded at 10250.
const ROPE_K = 170, ROPE_ZETA = 0.9, ROPE_RATING = 10250;

const LOOK_AHEAD_S = 10;
const STEP_S = 0.1;
const SETTLE_S = 1.5;      // how quickly the pilot wants the load on its new course
const PULL = 4;            // WU/s² asked of the load: 0.37 of the line's rating for 960 tons
const HARD_PULL = 6;       // 0.56 of it, to gather in a load that something has thrown
const MAX_THRUST = 190;
const GUST_S = 1.5;        // how long a push that cannot be explained is expected to last
const CLEAR = 16;          // room a careful pilot leaves each hull
const SNATCH = 12;         // never run the slack out faster than this
const HEADINGS = 20;

// The pilot also sees the whole screen. This is the way round everything standing still:
// the distance left to the goal from each square, so a row of rocks is not a dead end.
const SQUARE = 24, SCREEN = 320;
const AROUND = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

export function wayRound(from, goal, bodies, width) {
  const x0 = Math.min(from.x, goal.x) - SCREEN, z0 = Math.min(from.z, goal.z) - SCREEN;
  const w = Math.ceil((Math.max(from.x, goal.x) + SCREEN - x0) / SQUARE) + 1;
  const h = Math.ceil((Math.max(from.z, goal.z) + SCREEN - z0) / SQUARE) + 1;
  const shut = new Uint8Array(w * h), far = new Float64Array(w * h).fill(Infinity);
  for (const b of bodies) {
    if (Math.hypot(b.vx, b.vz) > 2) continue;
    const reach = b.radius + width, r2 = reach * reach;
    for (let j = Math.max(0, Math.ceil((b.z - reach - z0) / SQUARE)); j < h && z0 + j * SQUARE <= b.z + reach; j++) {
      for (let i = Math.max(0, Math.ceil((b.x - reach - x0) / SQUARE)); i < w && x0 + i * SQUARE <= b.x + reach; i++) {
        if ((x0 + i * SQUARE - b.x) ** 2 + (z0 + j * SQUARE - b.z) ** 2 < r2) shut[j * w + i] = 1;
      }
    }
  }
  const cell = (x, z) => Math.max(0, Math.min(h - 1, Math.round((z - z0) / SQUARE))) * w
    + Math.max(0, Math.min(w - 1, Math.round((x - x0) / SQUARE)));
  // Squares inside a rock's margin cost ten times as much. The pilot can back out of one it is already in.
  let edge = [cell(goal.x, goal.z)];
  far[edge[0]] = 0;
  while (edge.length) {
    const next = [];
    for (const at of edge) {
      const i = at % w, j = (at - i) / w;
      for (const [di, dj, d] of AROUND) {
        if (i + di < 0 || i + di >= w || j + dj < 0 || j + dj >= h) continue;
        const to = at + dj * w + di, cost = far[at] + d * SQUARE * (shut[to] ? 10 : 1);
        if (cost < far[to] - 1e-9) { far[to] = cost; next.push(to); }
      }
    }
    edge = next;
  }
  // Blend the four squares around a point, so a small difference between two choices still shows.
  return (x, z) => {
    const u = Math.max(0, Math.min(w - 1.001, (x - x0) / SQUARE)), v = Math.max(0, Math.min(h - 1.001, (z - z0) / SQUARE));
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, at = j * w + i;
    const grid = (far[at] * (1 - a) + far[at + 1] * a) * (1 - b) + (far[at + w] * (1 - a) + far[at + w + 1] * a) * b;
    return Math.max(grid, Math.hypot(goal.x - x, goal.z - z));
  };
}

const TURNS = Array.from({ length: HEADINGS }, (_, i) =>
  ({ x: Math.cos(i * 2 * Math.PI / HEADINGS), z: Math.sin(i * 2 * Math.PI / HEADINGS) }));

export function stickFor(ax, az) {
  const a = Math.hypot(ax, az);
  if (a < 1) return { moveX: 0, moveZ: 0 };
  const push = Math.min(1, STICK_DEADZONE + (1 - STICK_DEADZONE) * a / FULL_THRUST) / a;
  return { moveX: ax * push, moveZ: az * push };
}

// Thrust that leads the load toward a velocity: stand on the side it has to go, then lean on
// the rope. To change sides, walk round the load with the rope slack instead of through it.
function lead(s, l, rope, want, push, out) {
  const bx = s.x - l.x, bz = s.z - l.z, span = Math.hypot(bx, bz) || 1;
  const ux = bx / span, uz = bz / span;
  const fx = (want.x - l.vx) / SETTLE_S, fz = (want.z - l.vz) / SETTLE_S;
  const thrown = Math.hypot(l.vx - want.x, l.vz - want.z) > 30;
  const ask = Math.hypot(fx, fz), pull = Math.min(thrown ? HARD_PULL : PULL, ask);
  const near = rope.touch + CLEAR / 2;
  let radius = Math.max(near, rope.length * .85), tx = ux, tz = uz, effort = 0;
  if (ask > .2) {
    const dx = fx / ask, dz = fz / ask;
    const turn = Math.atan2(ux * dz - uz * dx, ux * dx + uz * dz);
    if (Math.abs(turn) >= .5 && (span - rope.length) * ROPE_K > .4 * ROPE_RATING) {
      // Something is dragging the two apart. Give the rope its slack back before going anywhere.
      radius = rope.length;
    } else if (Math.abs(turn) < .5) {
      tx = dx; tz = dz;
      // Lean only once the slack is out, or the rope arrives with a snatch.
      effort = pull * rope.loadMass / rope.shipMass * Math.max(0, Math.min(1, (span - rope.length + 3) / 6));
      radius = rope.length + pull * rope.loadMass / ROPE_K;
    } else {
      const step = Math.sign(turn) * Math.min(.6, Math.abs(turn));
      tx = ux * Math.cos(step) - uz * Math.sin(step);
      tz = uz * Math.cos(step) + ux * Math.sin(step);
    }
  }
  let ax = (l.x + tx * radius - s.x) + 2 * (l.vx - s.vx) + tx * effort;
  let az = (l.z + tz * radius - s.z) + 2 * (l.vz - s.vz) + tz * effort;
  // Lean into whatever is pushing, and go with whatever is pushing the load.
  if (push) { ax += push.load.x - push.ship.x; az += push.load.z - push.ship.z; }
  const opening = (s.vx - l.vx) * ux + (s.vz - l.vz) * uz;
  if (span > rope.length * .8 && opening > SNATCH) {
    ax -= ux * (opening - SNATCH) * 4; az -= uz * (opening - SNATCH) * 4;
  } else if (span < near && opening < 0) {
    ax -= ux * opening * 3; az -= uz * opening * 3;
  }
  const a = Math.hypot(ax, az), cap = a > MAX_THRUST ? MAX_THRUST / a : 1;
  out.x = ax * cap; out.z = az * cap;
}

function alone(s, want, out) {
  const ax = (want.x - s.vx) * 2, az = (want.z - s.vz) * 2;
  const a = Math.hypot(ax, az), cap = a > MAX_THRUST ? MAX_THRUST / a : 1;
  out.x = ax * cap; out.z = az * cap;
}

const pose = e => ({ x: e.pos.x, z: e.pos.z, vx: e.vel.x, vz: e.vel.z });

// Fly one choice forward and price it. Hitting something costs more the sooner and the harder it is.
function price(ship, load, rope, bodies, want, left, cruise, push) {
  const s = pose(ship), l = load ? pose(load) : s, thrust = { x: 0, z: 0 };
  let cost = 0;
  const near = (x, z, vx, vz, radius, t) => {
    for (const b of bodies) {
      const drift = Math.min(t, b.trust);
      const dx = x - b.x - b.vx * drift, dz = z - b.z - b.vz * drift;
      const reach = radius + b.radius + CLEAR, d2 = dx * dx + dz * dz;
      if (d2 >= reach * reach) continue;
      const gap = Math.sqrt(d2) - reach + CLEAR, late = 1 - .6 * t / LOOK_AHEAD_S;
      const short = (CLEAR - gap) / CLEAR;
      cost += short * short * 2 * late * STEP_S;
      if (gap < 0) cost += (4 + Math.hypot(vx - b.vx, vz - b.vz)) * late * STEP_S * 6;
    }
  };
  for (let t = STEP_S; t <= LOOK_AHEAD_S; t += STEP_S) {
    const gust = push && t <= GUST_S ? push : null;
    if (load) lead(s, l, rope, want, gust, thrust); else alone(s, want, thrust);
    let ax = thrust.x + (gust?.ship.x ?? 0), az = thrust.z + (gust?.ship.z ?? 0);
    if (load) {
      if (gust) { l.vx += gust.load.x * STEP_S; l.vz += gust.load.z * STEP_S; }
      const dx = l.x - s.x, dz = l.z - s.z, span = Math.hypot(dx, dz) || 1;
      const nx = dx / span, nz = dz / span, stretch = span - rope.length;
      const opening = (l.vx - s.vx) * nx + (l.vz - s.vz) * nz;
      if (stretch > 0) {
        const tension = Math.max(0, ROPE_K * stretch + rope.damping * opening);
        ax += nx * tension / rope.shipMass; az += nz * tension / rope.shipMass;
        l.vx -= nx * tension / rope.loadMass * STEP_S; l.vz -= nz * tension / rope.loadMass * STEP_S;
        const strain = tension / ROPE_RATING - .5;
        if (strain > 0) cost += strain * strain * 60 * STEP_S;
      }
      const room = span - rope.touch;
      if (room < 4) cost += (4 - room) * (1 + Math.max(0, -opening)) * .2 * STEP_S;
      l.x += l.vx * STEP_S; l.z += l.vz * STEP_S;
      near(l.x, l.z, l.vx, l.vz, load.radius, t);
    }
    s.vx += ax * STEP_S; s.vz += az * STEP_S;
    s.x += s.vx * STEP_S; s.z += s.vz * STEP_S;
    near(s.x, s.z, s.vx, s.vz, ship.radius, t);
  }
  return cost + left(l.x, l.z) / cruise + Math.hypot(l.vx - want.x, l.vz - want.z) / cruise;
}

/**
 * One stick sample. `bodies` are { x, z, vx, vz, radius, trust }, where trust is how many
 * seconds of straight flight to believe. `left` gives the distance still to fly from a point
 * (wayRound). `last` is the previous choice, kept unless another is better. `push` is what
 * `unexplained` found acting on each hull.
 */
export function flyTow({ ship, load = null, line = null, bodies, goal, cruise, left = null, last = null, push = null }) {
  const body = load ?? ship;
  const rope = load && {
    length: line?.restLength > 0 ? line.restLength : Math.hypot(ship.pos.x - load.pos.x, ship.pos.z - load.pos.z),
    touch: ship.radius + load.radius, shipMass: ship.mass, loadMass: load.mass,
    damping: 2 * ROPE_ZETA * Math.sqrt(ROPE_K * ship.mass * load.mass / (ship.mass + load.mass)),
  };
  const dx = goal.x - body.pos.x, dz = goal.z - body.pos.z, away = Math.hypot(dx, dz);
  // Arrive at a speed the rope can take off again.
  const speed = away < 4 ? 0 : Math.min(cruise, Math.sqrt(2 * 1.5 * away));
  const direct = { x: dx / (away || 1) * speed, z: dz / (away || 1) * speed };
  const choices = [direct, { x: 0, z: 0 }];
  for (const turn of TURNS) choices.push({ x: turn.x * cruise, z: turn.z * cruise }, { x: turn.x * cruise / 2, z: turn.z * cruise / 2 });
  if (last) choices.push(last);
  left ??= (x, z) => Math.hypot(goal.x - x, goal.z - z);
  let best = direct, least = Infinity;
  for (const want of choices) {
    const cost = price(ship, load, rope, bodies, want, left, cruise, push) - (want === last ? .1 : 0);
    if (cost < least) { least = cost; best = want; }
  }
  const thrust = { x: 0, z: 0 };
  if (load) lead(pose(ship), pose(load), rope, best, push, thrust); else alone(pose(ship), best, thrust);
  return { want: best, cost: least, thrust, ...stickFor(thrust.x, thrust.z) };
}

// What moved the two since the last sample that neither the stick nor the rope explains: a plow, mostly.
// Half of the last reading is kept: the jets take a moment to answer, and one sample would chase its own tail.
export function unexplained(before, ship, load, line, dt) {
  if (!before || !(dt > 0)) return null;
  const nx = load.pos.x - ship.pos.x, nz = load.pos.z - ship.pos.z, span = Math.hypot(nx, nz) || 1;
  const pull = (before.ratio + (line?.loadRatio ?? 0)) / 2 * ROPE_RATING / span;
  // Stick and rope explain only roughly. Below `noise` it is the jets, the flight computer or the rope between
  // two readings, not a plow. Leaning into those fed a hard swing until the line broke.
  const rest = (body, was, x, z, noise) => {
    const out = { x: ((body.vel.x - was.vx) / dt - x + was.push.x) / 2, z: ((body.vel.z - was.vz) / dt - z + was.push.z) / 2 };
    const a = Math.hypot(out.x, out.z), keep = a < noise ? 0 : Math.min(1, 200 / a);
    return { x: out.x * keep, z: out.z * keep };
  };
  return { ship: rest(ship, before.ship, before.thrust.x + nx * pull / ship.mass, before.thrust.z + nz * pull / ship.mass, 40 + pull * span / ship.mass),
    load: rest(load, before.load, -nx * pull / load.mass, -nz * pull / load.mass, 6 + pull * span / load.mass) };
}
