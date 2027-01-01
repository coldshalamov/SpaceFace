// The Cabinet, going in. You do not know which light is you until you move.
// Six rows of nine, in the order you read a page: 559 top left, 612 bottom right. 613 is one place further, in the wall.
import { body, distance, drive, impact, push, speed } from './bodies.js';
import { dip, hushed, makeRoll, stepRoll } from './roll.js';

export const YOU = 612, CARRY = 613, PELL = 588, WICK = 611, INES = 603;
export const place = id => id === CARRY ? { x: 120, y: 1125 }
  : { x: 112 - 8 * (8 - (id - 559) % 9), y: 1125 + 7 * (5 - Math.floor((id - 559) / 9)) };
export const CAMERA = { distance: 54, x: 112 - 35, y: 1125 + 22 };
const SMALL = { speed: 24, left: 2.5 * Math.PI / 180, mass: 1.9 };
const order = Array.from({ length: 54 }, (_, i) => 559 + i);

export function buildCabinet(site) {
  const c = site.cabinet = { phase: 'dark', at: 0, seen: null, roll: null, people: new Map(), trail: [], hand: null,
    bus: null, lid: 0, kissed: 0, washer: false };
  for (const id of order) {
    const p = place(id);
    // Pell went down eleven days ago. His light comes from nowhere, and no machine hangs under it.
    const drone = id === PELL ? null : id === YOU ? site.pilot
      : body(site, 'drone', p.x, p.y, SMALL.mass, 2.4, { rot: Math.PI / 2, number: id });
    // Nobody breathes in step.
    c.people.set(id, { id, drone, lamp: { ...p }, breath: 2.1 + (id * 37 % 23) / 14, turn: id * 1.7 });
  }
  c.people.set(CARRY, { id: CARRY, drone: null, lamp: { ...place(CARRY) }, breath: 9, turn: 0 });
  const p = place(YOU);
  Object.assign(site.pilot, { mass: SMALL.mass, radius: 2.4, hullMax: 20, rot: Math.PI / 2 });
  Object.assign(site.pilot.pos, { x: p.x, z: -p.y });
}

const to = (c, phase, now) => { c.phase = phase; c.at = now; };

/** input.pointer: pixels on the glass. input.aimWorld: the same spot on the flight plane. */
export function stepCabinet(site, dt, input) {
  const c = site.cabinet, now = site.state.simTime, t = now - c.at;
  const was = c.hand, hand = c.hand = input.pointer ? { ...input.pointer } : was;
  const travel = was ? Math.hypot(hand.x - was.x, hand.y - was.y) : 0;
  if (c.phase === 'dark') {
    c.travel = (c.travel || 0) + travel;
    if (c.travel > 4) c.seen ??= now;
    if (t >= 4 || (c.seen !== null && now - c.seen >= 1.2)) to(c, 'lamps', now);
  } else if (c.phase === 'lamps') {
    if (t >= 0.95) {
      to(c, 'vacate', now);
      push(site.pilot, -0.6 * SMALL.mass, 1.2 * SMALL.mass);
    }
  } else if (c.phase === 'vacate') {
    if (t >= 3.4) {
      to(c, 'roll', now);
      // 571 is asleep. Her neighbour nods for her, and his turn will come.
      c.roll = makeRoll({ order, hand: YOU, last: CARRY, swaps: { 571: 572 } });
      c.roll.wait = 0.6;
    }
  } else if (c.phase === 'roll') {
    stepRoll(c.roll, now, dt, travel);
    if (c.roll.done) to(c, 'after', now);
  } else if (c.phase === 'after') {
    if (t >= 1.4) to(c, 'lid', now);
  } else if (c.phase === 'lid') {
    c.lid = Math.min(1, t / 1.2, Math.max(0, (9 - t) / 0.8));
    if (site.pilot.pos.z < -1150) c.washer = true;
    if (!c.bus && t >= 3) {
      c.bus = body(site, 'bus', 0, 1250, 33, 8, { rot: Math.PI / 2, bumps: [606, 609, YOU] });
      drive(c.bus, 0, 26);
    }
    if (t >= 9) c.lid = 0;
    if (t >= 18 && c.bus.carries !== 'home' && c.bus.carries !== 'coming') {
      to(c, 'file', now);
      if (site.doors) site.doors[0].open = true;
    }
  }
  lamps(site, c, now, input);
  if (c.phase !== 'file' && !['dark', 'lamps'].includes(c.phase)) keep(site, c, dt);
  if (c.bus) bus(site, c);
  flyDrawer(site, dt, input);
  if (c.phase === 'file') file(site, c, now - c.at, dt);
  if (site.pilot.pos.z < -1242 && site.pilot.vel.z < 0) push(site.pilot, 0, -site.pilot.vel.z * SMALL.mass);
}

// Once the trays are gone they hold themselves up, and go back when something big has been past.
function keep(site, c, dt) {
  for (const { id, drone: d } of c.people.values()) {
    if (!d || id === YOU) continue;
    const p = place(id), b = c.bus;
    drive(d, (p.x - d.pos.x) * 1.5, (-p.y - d.pos.z) * 1.5, dt * 4);
    if (!c.lid && !b && distance(site.pilot.pos, d.pos) < d.radius + site.pilot.radius
      && impact(site.pilot, d) && site.state.simTime - (d.warned ?? -1) >= 0.8) {
      d.warned = site.state.simTime;
      push(site.pilot, (site.pilot.pos.x - d.pos.x) * 1.6, (site.pilot.pos.z - d.pos.z) * 1.6);
    }
    if (b && !b.bumps.includes(id) && distance(b.pos, d.pos) < b.radius + d.radius) impact(b, d);
  }
}

// Each spot is a man. Everything they do, they do with the lamp.
function lamps(site, c, now, input) {
  c.trail.push({ at: now, x: input.aimWorld.x, y: -input.aimWorld.z });
  while (c.trail.length > 1 && now - c.trail[1].at > 0.6) c.trail.shift();
  const still = hushed(c.roll) || c.roll?.answered != null && (c.phase === 'roll' || c.phase === 'after');
  const mine = c.trail.at(-1), old = c.trail[0], home = place(YOU);
  for (const p of c.people.values()) {
    const at = p.drone ? { x: p.drone.pos.x, y: -p.drone.pos.z } : place(p.id);
    if (p.id === YOU) { Object.assign(p.lamp, mine, { dip: dip(c.roll, YOU, now) }); continue; }
    let { x, y } = at;
    const talk = !still && c.phase !== 'roll';
    const gossip = now - 5 - (p.id - 604) * 0.1;
    const reply = now - 6 - (611 - p.id) * 0.1;
    if (!still && p.id !== CARRY) {
      x += 0.16 * Math.sin(now * 2 * Math.PI / p.breath + p.turn);
      y += 0.1 * Math.cos(now * 2 * Math.PI / p.breath + p.turn);
    }
    // You were seen moving: one look each, and back.
    const looks = (p.id === WICK || p.id === INES) && c.seen !== null && now - c.seen > 0.15 && now - c.seen < 0.55;
    if (looks) {
      const k = Math.sin((now - c.seen - 0.15) * Math.PI / 0.4);
      x += (mine.x - x) * k;
      y += (mine.y - y) * k;
    }
    else if (p.id >= 604 && p.id <= 611 && !still && gossip > 0 && reply < 0.2) {
      if (gossip < 0.2) x += 1.2 * Math.sin(gossip * 5 * Math.PI);
      if (reply > 0) x -= 1.2 * Math.sin(reply * 5 * Math.PI);
    }
    // Wick does what you do, a little late. He thinks it is part of the job.
    else if (p.id === WICK && talk && !c.lid && c.phase !== 'dark' && c.phase !== 'file') {
      x += old.x - home.x;
      y += old.y - home.y;
    } else if (c.lid > 0 && p.id !== 566 && p.id !== CARRY) {
      y += (c.bus?.carries ? -1.5 : 3) * c.lid;
    }
    p.lamp.x = x;
    p.lamp.y = y;
    p.lamp.dip = dip(c.roll, p.id, now);
    const warning = now - p.drone?.warned;
    if (!still && warning < 0.48) p.lamp.dip = Math.abs(Math.sin(warning * Math.PI / 0.24));
  }
}

// He kisses the same three every morning. Fly for the light and he brings you home on the grin.
function bus(site, c) {
  const b = c.bus, p = site.pilot, go = (x, y, v) => {
    const dx = x - b.pos.x, dz = -y - b.pos.z, d = Math.hypot(dx, dz);
    drive(b, dx * Math.min(3, v / (d || 1)), dz * Math.min(3, v / (d || 1)), 0.15);
    return d;
  };
  if (!b.carries && c.phase === 'lid' && p.pos.z < -1150 && b.pos.z > p.pos.z - 14) b.carries = 'coming';
  if (b.carries === 'coming' && go(p.pos.x, -p.pos.z, 30) < b.radius + p.radius + 1) b.carries = 'home';
  if (b.carries === 'home') {
    const h = place(YOU);
    if (go(h.x, h.y + b.radius + p.radius, 20) < 1.5) { b.carries = 'done'; b.bumps.length = 0; drive(p, 0, 0); }
    else { p.pos.x = b.pos.x; p.pos.z = b.pos.z + b.radius + p.radius; drive(p, b.vel.x, b.vel.z); }
    return;
  }
  if (b.carries === 'coming') return;
  if (b.backs > 0) { b.backs--; drive(b, 0, 9, 0.2); return; }
  const id = b.bumps[0];
  if (!id) { go(-30, 1100, 18); return; }
  const at = c.people.get(id).drone;
  if (!b.low) { if (go(30, 1106, 33) < 4) b.low = true; return; }
  const beside = Math.abs(at.pos.x - b.pos.x) < 2;
  go(at.pos.x, beside ? -at.pos.z : 1106, beside ? 10 : 17);
  if (distance(b.pos, at.pos) < b.radius + at.radius && impact(b, at)) {
    drive(at, at.vel.x * 0.2, -4);
    at.shoved = site.state.simTime;
    if (id === YOU) site.damage(at, 4); // Adventure's opening collision multiplier is one half.
    c.kissed++;
    b.bumps.shift();
    b.backs = 40;
  }
}

// Last row first, and each follows the man in front. Ines comes down behind whoever is slow.
function file(site, c, t, dt) {
  const mouth = { x: 0, y: 1078 };
  for (const p of c.people.values()) {
    const d = p.drone;
    if (!d || p.id === YOU) continue;
    const row = 5 - Math.floor((p.id - 559) / 9), turn = row * 9 + (p.id - 559) % 9;
    if (t < (p.id === INES ? 4.5 : turn * 0.62) || d.gone) continue;
    const you = site.pilot, slow = p.id === INES && -you.pos.z > 1062;
    let aim = d.through ? { x: 0, y: 1040 } : mouth, v = 19;
    if (slow) {
      // Her nose goes in behind you, on the far side from the arch, and she leans.
      const ax = mouth.x - you.pos.x, az = (Math.abs(ax) < 5 ? -1040 : -mouth.y) - you.pos.z;
      const a = Math.hypot(ax, az) || 1;
      aim = { x: you.pos.x - 4.6 * ax / a, y: -(you.pos.z - 4.6 * az / a) };
      if (distance(d.pos, you.pos) < 7 && speed(you) < 11) drive(you, 12 * ax / a, 12 * az / a, dt * 9);
    }
    const dx = aim.x - d.pos.x, dz = -aim.y - d.pos.z, k = Math.min(slow ? 5 : 2, v / (Math.hypot(dx, dz) || 1));
    drive(d, dx * k, dz * k, dt * 5);
    d.rot = Math.atan2(dz, dx);
    if (!slow && Math.hypot(dx, dz) < 5) {
      if (d.through) { d.gone = true; drive(d, 0, 0); } else d.through = true;
    }
  }
}

// 1.9 tonnes of tin with one thought of its own: left.
export function flyDrawer(site, dt, input) {
  const c = site.cabinet;
  const p = site.pilot, live = !['dark', 'lamps'].includes(c?.phase) && c?.bus?.carries !== 'home';
  if (!live) return;
  // At four metres a second the dent carries twelve metres unless the pilot corrects.
  if (p.shoved && site.state.simTime - p.shoved < 2.55 && !input.moveX && !input.moveZ && !input.brake) return;
  const x = input.moveX, z = input.moveZ, n = Math.max(1, Math.hypot(x, z)), v = speed(p);
  const turn = SMALL.left * dt * (v > 2 ? 1 : 0), vx = p.vel.x, vz = p.vel.z;
  push(p, p.mass * (vx * (Math.cos(turn) - 1) + vz * Math.sin(turn)),
    p.mass * (vz * (Math.cos(turn) - 1) - vx * Math.sin(turn)));
  const idle = !x && !z, home = place(YOU);
  // Left alone in the line it hangs a metre left of where it should, for ever.
  if (idle && c && c.phase !== 'file' && Math.hypot(p.pos.x - home.x, p.pos.z + home.y) < 7) {
    return drive(p, home.x - 1 - p.pos.x, -home.y - p.pos.z, dt * 2);
  }
  if (!idle) {
    const delta = Math.atan2(z, x) - p.rot;
    p.rot += Math.atan2(Math.sin(delta), Math.cos(delta)) * dt * 8;
  }
  drive(p, x / n * SMALL.speed - (idle ? 0.5 : 0), z / n * SMALL.speed, dt * (input.brake ? 9 : idle ? 2 : 3.5));
}

export const cabinetDone = site => site.pilot.pos.z > -1062;
