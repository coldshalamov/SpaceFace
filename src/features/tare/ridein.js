// The Haulway and the Well, going in. Everything that goes past is a tram.
// The train runs on rails. Everybody else is two tonnes of tin on fourteen metres of wire.
import { body, clamp, distance, drive, push, speed } from './bodies.js';
import { walls } from './rock.js';

const WIRE = 14, TIN = 1.9, RADIUS = 2.4, GAP = 24, FAST = 60, SLOW = 40;
// Down the tunnel, right round the bend, along the left wall of the Well, and a hard turn over the Siding.
const RAIL = [[-17, 1003], [-17, 900], [-17, 840], [-6, 790], [13, 745], [-6, 700], [-17, 650], [-17, 560], [-17, 490],
  [-29, 459], [-70, 448], [-117, 421], [-150, 382], [-166, 325], [-150, 268], [-123, 240], [-80, 234], [-42, 222],
  [-16, 203], [-2, 190], [10, 190], [24, 204], [60, 222], [120, 250], [166, 325]];
const LEGS = [[-178, 372], [-186, 322], [-170, 268]];

// Points a metre apart, so a place on the line is just a number of metres.
const line = [];
for (let i = 0; i < RAIL.length - 1; i++) {
  const at = k => RAIL[clamp(k, 0, RAIL.length - 1)], [p, a, b, q] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  for (let k = 0; k < 2048; k++) {
    const t = k / 2048;
    const c = n => 0.5 * (2 * a[n] + (b[n] - p[n]) * t + (2 * p[n] - 5 * a[n] + 4 * b[n] - q[n]) * t * t
      + (3 * a[n] - p[n] - 3 * b[n] + q[n]) * t ** 3);
    const x = c(0), y = c(1), last = line.at(-1);
    if (!last || Math.hypot(x - last.x, y - last.y) >= 1) line.push({ x, y });
  }
}
export const railAt = s => {
  const i = clamp(Math.floor(s), 0, line.length - 2), t = clamp(s - i, 0, 1), a = line[i], b = line[i + 1];
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, dx: b.x - a.x, dy: b.y - a.y };
};
const nearest = y => line.findIndex(p => p.y <= y);
export const WELL = nearest(480), BEND = nearest(800), TURN = line.findIndex(p => p.x > -16 && p.y < 210);

export function buildRide(site) {
  const now = site.state.simTime;
  const r = site.ride = { called: now + 2.2, leaves: now + 5.2, s: -40, speed: SLOW, wagons: [], riders: [], wick: null,
    third: null, shy: 0, camera: 54, landed: null, hint: false };
  for (let i = 0; i < 6; i++) {
    r.wagons.push(body(site, 'wagon', -17, 1060, i ? 90 : 260, 4, { fixed: true, hook: i > 0, car: i, vel: { x: 0, z: 0 } }));
  }
  // The platform. Nine who do this every morning, Wick, who has missed twice, and 577.
  for (let i = 0; i < 9; i++) r.riders.push(tin(site, i ? -11 : -3, 940 - i * 7, { car: 1 + Math.floor(i / 2), short: !!(i % 2), early: i % 3 * 0.05 }));
  r.wick = tin(site, -10, 956, { number: 611 });
  r.third = tin(site, -10, 872, { number: 577 });
  for (const [x, y] of LEGS) body(site, 'leg', x, y, 400, 2, { fixed: true, hit: 0 });
}
const tin = (site, x, y, extra) => body(site, 'drone', x, y, TIN, RADIUS, { rot: Math.PI / 2, line: null, hull: 20, ...extra });

// A wire only pulls. It slips on the reel when it is snatched, and winds itself back.
export function wire(a, b, length, dt) {
  const d = distance(a.pos, b.pos) || 1, x = (b.pos.x - a.pos.x) / d, z = (b.pos.z - a.pos.z) / d;
  const apart = (b.vel.x - a.vel.x) * x + (b.vel.z - a.vel.z) * z;
  const want = clamp((d - length) * 5, -20, 20) + apart;
  if (d < length && want <= 0) return 0;
  const inv = 1 / a.mass + (b.fixed ? 0 : 1 / b.mass);
  const j = clamp(want, 0, 210 * dt) / inv;
  push(a, j * x, j * z);
  if (!b.fixed) push(b, -j * x, -j * z);
  return j / dt;
}

// The side of a passing car is solid. Slide along the tangent so a hook
// caught late cannot pull a drawer (or its camera) through the next car.
function flank(r, d, dt) {
  if (d.gone || d.pos.z > -600) return;
  for (const w of r.wagons) {
    if (!(w.s > 0)) continue;
    const x = d.pos.x - w.pos.x, z = d.pos.z - w.pos.z;
    const nx = Math.sin(w.rot), nz = -Math.cos(w.rot);
    if (Math.abs(z*nx-x*nz)>12.5) continue;
    const gap = x*nx+z*nz;
    const limit = 4.1+d.radius;
    const inward = d.vel.x*nx+d.vel.z*nz;
    if (gap + inward*dt >= limit || gap < -limit) continue;
    if (gap < limit) {
      d.pos.x += nx*(limit-gap);
      d.pos.z += nz*(limit-gap);
    }
    const j = Math.max(0, -inward)*d.mass;
    push(d, nx*j, nz*j);
  }
}

export function stepRide(site, dt, input) {
  const r = site.ride, p = site.pilot, now = site.state.simTime;
  train(r, now, dt);
  for (const d of r.riders) rider(r, d, now, dt);
  hands(site, r, now, dt, input);
  wick(site, r, now, dt);
  third(r, now, dt);
  for (const d of [p, r.wick, r.third, ...r.riders]) if (!d.gone) {
    flank(r, d, dt);
    bumps(site, d, now);
  }
  const view = p.line && p.line.s > WELL + 20 && p.line.s < TURN - 70 ? 120 : 54;
  r.camera += clamp(view - r.camera, -66 * dt, 62 * dt);
}

function train(r, now, dt) {
  if (now < r.leaves) return;
  const turn = TURN - GAP;
  const boarding = r.caught ? (now - r.caught) / .5 : (r.s - 165) / 50;
  r.speed = Math.min(SLOW + 20 * clamp(boarding, 0, 1), clamp(FAST - (r.s - (turn - 190)) * .11, SLOW, FAST));
  r.s += r.speed * dt;
  r.wagons.forEach((w, i) => {
    const s = w.s = r.s - i * GAP;
    if (s < 0) return;
    const at = railAt(s), n = Math.hypot(at.dx, at.dy) || 1;
    w.pos.x = at.x;
    w.pos.z = -at.y;
    w.vel.x = at.dx / n * r.speed;
    w.vel.z = -at.dy / n * r.speed;
    w.rot = Math.atan2(w.vel.z, w.vel.x);
    // A ring on the lane side of the car, at the same height as the reel.
    w.eye ??= { pos: {}, vel: w.vel, fixed: true };
    w.socket ??= {};
    w.socket.x = w.pos.x - 4.23 * at.dy / n;
    w.socket.z = w.pos.z - 4.23 * at.dx / n;
    // The fairlead winds inboard through the turn.
    const offset = 4.23 * clamp((BEND + 110 - s) / 60, 0, 1);
    w.eye.pos.x = w.pos.x - offset * at.dy / n;
    w.eye.pos.z = w.pos.z - offset * at.dx / n;
  });
  // Another in fifty seconds, for anybody who would rather look at the refuges.
  if (r.s - 6 * GAP > line.length && !r.wagons.some(w => w.held)) {
    Object.assign(r, { s: -40, called: now + 20, leaves: now + 23 });
    for (const w of r.wagons) { w.s = undefined; w.pos.z = -1060; }
  }
}

function drag(d, dt) {
  push(d, -d.vel.x * 0.28 * d.mass * dt, -d.vel.z * 0.28 * d.mass * dt);
}

// Men who know the road wind themselves in before each thing that sticks out, without looking.
function rider(r, d, now, dt) {
  if (d.gone) return;
  const w = r.wagons[d.car];
  if (!d.line && !d.flying) {
    const glance = clamp((now-r.called-(940+d.pos.z)*.048)/1.49,0,1);
    d.rot = Math.PI - .11*Math.cos(d.early*46+now) + 1.29*Math.sin(glance*Math.PI);
    const first = d === r.riders[0];
    if (now > r.called - (first ? .49 : 0)) {
      const limit = first ? 5 : 1.5;
      drive(d, clamp((-10 - d.pos.x)*2, -limit, limit), 0, dt * 4);
    }
    else drive(d, 0, 0, dt * 2);
    if (w.s > 0 && w.pos.z > d.pos.z - 2 - d.early * 60 && distance(w.pos, d.pos) < 16) { d.line = w; d.caught = now; }
    return;
  }
  if (d.flying) { flight(d, dt); if (-d.pos.z < 118) d.gone = true; return; }
  const s = w.s + 10, tight = (s > BEND && s < BEND + 110) || LEGS.some(([, y]) => s > WELL && Math.abs(-w.pos.z - y) < 26);
  wire(d, w.eye, tight ? 6 : d.short ? 8 : WIRE, dt);
  d.rot = Math.atan2(w.pos.z-d.pos.z, w.pos.x-d.pos.x);
  drag(d, dt);
  if (w.s > TURN + 2 + d.early * 50) { d.line = null; d.flying = true; }
}

function hands(site, r, now, dt, input) {
  const p = site.pilot;
  if (input.rope) {
    if (p.line) { p.line.held = false; p.line = null; p.flying = now; r.release = { speed: speed(p), at: now }; }
    else r.castUntil = now + .28;
  }
  r.target = null;
  if (!p.line) {
    let best = Infinity;
    for (const w of r.wagons) {
      if (!w.hook || !(w.s > 0)) continue;
      const point = w.socket;
      const range = distance(point, p.pos);
      if (range > 21 || point.z < p.pos.z - 5) continue;
      const aim = distance(point, input.aimWorld);
      if (aim > 23 && range > 15) continue;
      const score = range + .5 * aim;
      if (score < best) { best = score; r.target = w; }
    }
    if (r.target && now <= r.castUntil) {
      p.line = r.target;
      p.line.held = true;
      p.caught = r.caught = now;
      r.castUntil = 0;
      p.flying = 0;
    }
  }
  if (r.target && !r.hintAt) r.hintAt = now;
  r.hint = !r.caught && now - r.hintAt < 1.65;
  const n = Math.max(1, Math.hypot(input.moveX, input.moveZ));
  if (p.line) {
    wire(p, p.line.eye, input.pull ? 6 : WIRE, dt);
    drag(p, dt);
    push(p, input.moveX / n * 46 * p.mass * dt, input.moveZ / n * 46 * p.mass * dt);
    const ring = p.line.socket;
    p.rot = Math.atan2(ring.z - p.pos.z, ring.x - p.pos.x);
    // The Hairbrush. It takes you off the train like crumbs off a table.
    if (p.line.s > TURN + 34) { p.line.held = false; p.line = null; p.flying = now; r.brushed = true; drive(p, -p.pos.x, 22); }
  } else if (p.flying) {
    // A premature release against the western legs used to bounce forever.
    // The draught only takes over after the free throw, outside the Siding.
    if (now-p.flying>1 && p.pos.z>-485 && p.pos.z<-250) {
      const x=-p.pos.x, z=-199-p.pos.z, gain=34/Math.hypot(x,z);
      drive(p,x*gain,z*gain,dt*3);
    }
    flight(p, dt);
    if (speed(p) < 12 || -p.pos.z < 20) p.flying = 0;
    if (-p.pos.z < 125) r.landed = Math.max(r.landed || 0, 125 + p.pos.z);
  } else {
    p.rot = Math.atan2(input.aimWorld.z-p.pos.z, input.aimWorld.x-p.pos.x);
    drive(p, input.moveX / n * 24, input.moveZ / n * 24, dt * (input.brake ? 6 : 2.6));
  }
}

// Nothing falls in here. It only slows. The draught of the Siding turns you in, and takes speed for every degree that
// you were off: a good angle is worth more than a fast one.
function flight(d, dt) {
  const y = -d.pos.z, v = Math.max(0, speed(d) - 13.5 * dt);
  let a = Math.atan2(d.vel.z, d.vel.x), lost = 0;
  if (y > 150 && y < 250) {
    const off = Math.atan2(y - 148, -d.pos.x) - a, turn = Math.atan2(Math.sin(off), Math.cos(off));
    lost = clamp(turn, -3.2 * dt, 3.2 * dt);
    a += lost;
  } else if (y <= 150) a += clamp(Math.PI / 2 - a, -3 * dt, 3 * dt);
  // A bad throw still gets there. It gets there at a walk.
  const k = Math.max(y > 128 ? 26 : 0, v * (1 - 0.33 * Math.abs(lost)));
  drive(d, Math.cos(a) * k, Math.sin(a) * k);
}

// He misses twice, and then he takes the nearest thing that is moving, which is you.
function wick(site, r, now, dt) {
  const w = r.wick, p = site.pilot;
  if (w.gone) return;
  if (!w.line && !w.flying) {
    const on = p.line && now - r.caught > 1.1;
    if (on && now - r.caught < 4) {
      w.line = p;
      w.caught = r.bitten = now;
      // His hook was already out. He comes off the platform when it bites.
      w.pos.x = p.pos.x - 2;
      w.pos.z = p.pos.z - WIRE;
      drive(w, p.vel.x * 0.55, p.vel.z * 0.55);
    } else drive(w, 0, 0, dt * 2);
    return;
  }
  if (w.flying) {
    // Knocked off: he comes the rest of the way by himself, backward, and lands three metres from the train.
    if (w.alone !== undefined && w.alone < TURN) {
      const at = railAt(w.alone += 62 * dt);
      drive(w, (at.x - w.pos.x) * 3, (-at.y - w.pos.z) * 3, dt * 6);
    } else flight(w, dt);
    return;
  }
  wire(w, p, WIRE, dt);
  drag(w, dt);
  if (!p.line) { w.line = null; w.flying = true; }
}

// A third man on a wire. Every lamp in the tunnel is on him, and he lets go as if it were hot.
function third(r, now, dt) {
  const d = r.third, w = r.wick;
  if (w.line && !r.shy && w.pos.z > d.pos.z - 9) { r.shy = now; drive(d, 9, 3); }
  if (r.shy) drive(d, clamp(20 - d.pos.x, -7, 7), 0, dt * 2);
}

// Two points, a noise, and one more scar at the height of everybody's scars.
function bumps(site, d, now) {
  if (now - (d.hurt ?? -9) < 0.6) return;
  const hit = (x, z, by) => {
    d.hurt = now;
    d.hull = Math.max(4, d.hull - 2);
    d.hits = (d.hits || 0) + 1;
    site.bursts.push({ x, z, at: now, size: 3, by });
  };
  for (const b of site.state.entities.values()) {
    if (b.kind !== 'leg' || distance(b.pos, d.pos) > b.radius + d.radius) continue;
    const n = distance(b.pos, d.pos) || 1, x = (d.pos.x - b.pos.x) / n, z = (d.pos.z - b.pos.z) / n;
    const into = d.vel.x * x + d.vel.z * z;
    if (into < 0) push(d, -1.5 * into * x * d.mass, -1.5 * into * z * d.mass);
    b.hit = now;
    hit(b.pos.x, b.pos.z, 'leg');
    if (d === site.ride.wick && d.line) { d.alone = d.line.line ? d.line.line.s - 20 : TURN; d.line = null; d.flying = true; }
    return;
  }
  for (const { x, z, dx, dz } of walls) {
    if (Math.abs(d.pos.z - z) > Math.abs(dz) + 4) continue;
    const t = clamp(((d.pos.x - x) * dx + (d.pos.z - z) * dz) / (dx * dx + dz * dz), 0, 1);
    const cx = x + dx * t, cz = z + dz * t, gap = Math.hypot(d.pos.x - cx, d.pos.z - cz);
    if (gap > d.radius + 0.6) continue;
    const into = -(d.vel.x * (d.pos.x - cx) + d.vel.z * (d.pos.z - cz)) / (gap || 1);
    if (into > 9) return hit(cx, cz, 'rock');
  }
}
