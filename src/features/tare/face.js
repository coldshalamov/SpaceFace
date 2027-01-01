// Nine Face, going in. Honest work with a bad tool, until the rock gives you something that weighs wrong.
// One law for all of it: your engine lifts 1.9. So a thing on your wire that weighs 1.9 stops you dead.
import { body, clamp, distance, drive, push } from './bodies.js';
import { wire } from './ridein.js';

const TIN = 1.9, PULL = 62, TOW = 7;
export const STALL = { x: 0, y: 24, half: 7, seam: 17.5 };
export const TUB = { x: -4.6, y: 27 };
export const LIP = { x: 6, y: 15 };
export const LAMP = { x: 1.5, y: 17 };
// Nine along the bottom, and two terraces. Yours is the middle of the bottom row, and Pell's is on its right.
export const stalls = [...Array.from({ length: 9 }, (_, i) => [i * 14 - 56, 24]),
  ...Array.from({ length: 6 }, (_, i) => [i * 14 - 35, 56]), [-60, 88], [-46, 88], [-32, 88], [46, 88], [60, 88]]
  .map(([x, y], i) => ({ x, y, who: i === 4 ? 612 : i === 5 ? 588 : i === 3 ? 611 : i === 11 ? 603 : 560 + i }));

// What the little box says, from the moment the last lump is on your wire.
const CLIMB = [[0, 0], [3.5, 0], [4.2, 0.1], [5, 0.4], [6, 0.9], [7.4, 1.6], [8.6, 1.9], [10.6, 1.95], [11.6, 2.4], [12.6, 3],
  [13.4, 4], [14.2, 7], [15, 11]];
export function wrongWeight(t) {
  for (let i = 1; i < CLIMB.length; i++) {
    const [a, x] = CLIMB[i - 1], [b, y] = CLIMB[i];
    if (t < b) return x + (y - x) * Math.max(0, t - a) / (b - a);
  }
  return 11;
}

export function buildFace(site) {
  const miners = stalls.filter(s => s.who !== 612 && s.who !== 588).map((s, i) => body(site, 'drone', s.x, s.y - 3, TIN, 2.4,
    { rot: Math.PI / 2, number: s.who, home: s, beat: (i * 2.73) % 7, dial: 0.5 * (i % 3) }));
  site.face = { from: site.state.simTime, present: false, dial: 0, cut: 0, lumps: [], held: null, stuck: null, freed: 0,
    lamp: null, grey: 0, last: null, net: 0, patrol: null, miners, wick: miners.find(m => m.number === 611),
    ines: miners.find(m => m.number === 603), fell: null, done: false };
}

const near = (b, p, d) => Math.hypot(b.pos.x - p.x, b.pos.z + p.y) < d;

export function stepFace(site, dt, input) {
  const f = site.face, p = site.pilot, now = site.state.simTime, aim = { pos: input.aimWorld };
  if (f.done) {
    f.over ??= now;
    const t = Math.min(1,now-f.over);
    drive(p,(LIP.x-p.pos.x)*6,(-LIP.y-p.pos.z)*6);
    p.pos.y = -14*t*t;
    if (f.last) f.last.pos.y = -20*t;
    return;
  }
  if (!f.present && near(aim, { x: STALL.x - 6, y: 31 }, 4)) f.present = true;
  p.rot = Math.atan2(input.aimWorld.z - p.pos.z, input.aimWorld.x - p.pos.x);
  drill(site, f, p, now, dt, input);
  if (input.rope) hook(f, p, input.aimWorld, now);
  if (f.lamp) lamp(site, f, aim, now, dt);
  if (f.dial >= 1 && !f.patrol && !f.taken) f.patrol = body(site, 'guard', 30, 118, 12, 9, { number: 4, at: now });
  if (f.patrol) patrol(f, p, now, dt);
  if (f.last) heavy(site, f, p, now, dt);
  work(f, now, dt);
  engine(f, p, dt, input);
  if (f.held) wire(p, f.held, TOW, dt);
  for (const l of f.lumps) if (!l.inTub && l !== f.last) push(l, -l.vel.x * 0.9 * l.mass * dt, -l.vel.z * 0.9 * l.mass * dt);
  // A white light lies across the way out until the shift is over.
  if (p.pos.z < -112 && now - f.from > 2) { f.turned = now; drive(p, p.vel.x, 14, dt * 8); }
  if (f.fell && now - f.fell > 3) f.done = true;
}

// Full power is full power. What is on the wire decides what that is worth.
function engine(f, p, dt, input) {
  const n = Math.max(1, Math.hypot(input.moveX, input.moveZ));
  const vx = input.moveX / n * 24, vz = input.moveZ / n * 24, most = PULL * p.mass * dt;
  let x = (vx - p.vel.x) * p.mass * (input.moveX || input.brake ? 0.3 : 0.05);
  let z = (vz - p.vel.z) * p.mass * (input.moveZ || input.brake ? 0.3 : 0.05);
  // A stuck bit holds the whole machine by the nose.
  if (f.stuck) { x *= 0.15; z *= 0.15; }
  const k = Math.min(1, most / (Math.hypot(x, z) || 1));
  push(p, x * k, z * k);
}

function drill(site, f, p, now, dt, input) {
  const at = Math.abs(p.pos.x - STALL.x) < STALL.half && -p.pos.z < STALL.seam + 7.5 && Math.sin(p.rot) > 0.5;
  if (f.stuck) {
    f.shaking = false;
    const s = Math.sign(input.moveX);
    if (s && s !== f.stuck.side) { f.stuck.side = s; f.stuck.wags++; }
    // Six one one comes over, puts his nose against your side and wags.
    if (now - f.stuck.at > 5) f.stuck.help = true;
    if (f.stuck.wags > 2 || now - f.stuck.at > 7) { f.stuck = null; push(p, 0, -9 * p.mass); }
    return;
  }
  f.shaking = !!(input.fire && at && !f.last && !f.held && !f.lamp);
  if (!f.shaking) return;
  drive(p, 0, 0.5, dt * 12);
  if ((f.cut += dt) < 4.7) return;
  f.cut = 0;
  f.freed++;
  f.stuck = { at: now, side: 0, wags: 0, help: false };
  // The scale rounds the third chip to zero. Keep inertia for the solver.
  const tonnes = [.7, 1.4, .02][f.freed-1];
  f.lumps.push(body(site, 'lump', clamp(p.pos.x + 2, -5, 5), STALL.seam + 2.4, tonnes, 1.6, { glitter: now, vel: { x: 0.6, z: -1.2 } }));
  // Behind the third one, set in rock that nobody has ever touched.
  if (f.freed === 3) f.lamp = { ...LAMP, on: false, seen: 0, since: now };
}

function hook(f, p, aim, now) {
  if (f.held) {
    const l = f.held;
    f.held = null;
    if (l.kind === 'lump' && l !== f.last && l !== f.patrol?.load && near(l, TUB, 4.5)) { l.inTub = true; l.fixed = true; l.vel.x = l.vel.z = 0; f.dial += 0.5; }
    if (l === f.last) f.dropped = now;
    return;
  }
  const can = [...f.lumps.filter(l => !l.gone && (!l.inTub || l === f.patrol?.load)), ...(f.last ? [f.wick] : [])];
  const pick = can.filter(l => distance(l.pos, p.pos) < 14 && (distance(l.pos, aim) < l.radius + 3.5 || distance(l.pos,p.pos)<4))
    .sort((a, b) => distance(a.pos, aim) - distance(b.pos, aim))[0];
  if (pick) {
    f.held = pick;
    p.caught = now;
  }
}

// Move your light away and it goes out. Move back: on.
function lamp(site, f, aim, now, dt) {
  const l = f.lamp;
  l.on = near(aim, l, 3.2) && distance(aim.pos, site.pilot.pos) < 24;
  if (l.on) l.seen += dt;
  f.grey = clamp((l.seen - 1.5) / 2, f.grey, 1);
  if (!f.last && f.lumps[2].inTub && (l.seen > 3.5 || now - l.since > 14)) {
    f.last = body(site, 'lump', LAMP.x, LAMP.y + 4, 0.02, 1.8, { wrong: true });
    f.lumps.push(f.last);
  }
}

// It is not pulling. It is only going home, and you are on it.
function heavy(site, f, p, now, dt) {
  const l = f.last;
  if (f.fell) return;
  const on = f.held === l || f.held === f.wick && f.wick.line === l || f.wick.line === l;
  if (on) f.clock = (f.clock || 0) + dt;
  f.net = wrongWeight(f.clock || 0);
  l.mass = Math.max(0.05, f.net);
  // Left alone it waits. Then Wick, who copies what you do, goes to bring it to your tub for you.
  if (!on && now - (f.dropped ?? Infinity) > 5) f.wick.line = l;
  if (f.wick.line === l) {
    wire(f.wick, l, TOW, dt);
    drive(f.wick, 0, -6, dt);
  }
  if (!on) { drive(l, 0, 0, dt * 3); return; }
  const dx = LIP.x - l.pos.x, dz = -LIP.y - l.pos.z, d = Math.hypot(dx, dz) || 1;
  const home = (l.vel.x * dx + l.vel.z * dz) / d, g = PULL * f.net * (1 - clamp(home / 11, 0, 1)) * dt;
  push(l, dx / d * g, dz / d * g);
  f.wire = clamp((f.net - 2.2) / 5, 0, 1);
  if (d > 3 || (f.held === l && f.net < 11)) return;
  if (f.held === l || f.held === f.wick) { if (distance(p.pos, l.pos) < TOW + 3) f.done = true; }
  else if (f.wick.line === l) { f.wick.line = null; f.wick.let = now; f.fell = now; l.vel.x = l.vel.z = 0; l.gone = true; }
}

// It weighs twelve and you weigh two. If you hang on, you go round in a small circle and it laughs.
function patrol(f, p, now, dt) {
  const g = f.patrol, t = now - g.at, tub = f.lumps.find(l => l.inTub);
  const to = (x, y, v) => { const dx = x - g.pos.x, dz = -y - g.pos.z, k = Math.min(1.6, v / (Math.hypot(dx, dz) || 1)); drive(g, dx * k, dz * k, dt * 4); };
  if (t < 9) return to(TUB.x + 3, TUB.y + 13, 34);
  if (!g.load && !f.taken && tub) {
    f.taken = now;
    g.load = tub;
    tub.inTub = tub.fixed = false;
    f.dial -= 0.5;
  }
  const arguing = f.held && f.held === g.load;
  if (arguing && !g.round) g.round = now;
  if (arguing && now - g.round < 3.2) {
    const a = (now - g.round) * 2.6;
    to(TUB.x + 3 + 7 * Math.sin(a), TUB.y + 20 + 7 * Math.cos(a), 26);
  } else {
    if (arguing) { f.held = null; g.laughed = now; }
    to(30, 150, 30);
  }
  if (g.load) wire(g.load, g, 8, dt);
  if (-g.pos.z > 128) { if (g.load) g.load.gone = true; g.gone = true; f.patrol = null; }
}

// Shake and stop, shake and stop. By the third lump you are in time with them.
function work(f, now, dt) {
  for (const m of f.miners) {
    if (m.line) continue;
    const t = (now - f.from + m.beat) % 7;
    m.shaking = t < 4;
    const h = m === f.wick && f.stuck?.help ? { x: -4.6, y: 23 } : { x: m.home.x, y: m.home.y - (m.shaking ? 3.4 : 1) };
    drive(m, (h.x - m.pos.x) * 2, (-h.y - m.pos.z) * 2, dt * 5);
  }
}
