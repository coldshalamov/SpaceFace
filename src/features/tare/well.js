import { body, distance, drive, impact, push, split } from './bodies.js';
import { buildWellBreakage, scatterTubs, stepWellBreakage } from './wellBreakage.js';
import { patrol } from './patrol.js';
import { shoveFrontDv, shovePunchAt } from '../../combat/hullTopple.js';

export const hearth = { x: 70, z: -300, radius: 30 };
const pressure = { punchS: 0.6, punchPressure: 330, pressurePower: 0.18 };

export function buildWell(site) {
  const add = (...args) => body(site, ...args);
  site.breaker = add('breaker', -62, 360, 3100, 32, { fixed: true, hook: true, pulls: 0 });
  site.heads = [-1, 1].map((side, i) => add('head', -62 - side * 38, 387, 640, 8,
    { fixed: true, hook: true, pulls: 0, angVel: 5, side, index: i }));
  site.pot = add('pot', 110, 250, 42, 9, { hook: true });
  site.cage = add('cage', 70, 266, 4, 5, { hook: true });
  site.guards = Array.from({ length: 10 }, (_, i) => {
    const a = i < 6 ? i * Math.PI / 3 + 0.28 : i * Math.PI / 2 + 0.67;
    const eye = { x: 190 * Math.cos(a), z: -325 + 160 * Math.sin(a) };
    return add('guard', (i % 2 ? 1 : -1) * 10, 467 - 16 * Math.floor(i / 2),
      i < 8 ? 12 : 7, i < 8 ? 9 : 6, { eye, index: i, hook: true, panic: 0 });
  });
  for (let i = 0; i < 12; i++) add('tub', -94 + i * 6, 240, 25, 2.8, { hook: true });
  for (let i = 0; i < 6; i++) add('slag', -120 + i * 22, 413, 98, 8, { hook: true });
  add('stairs', -164, 300, 14, 8, { hook: true });
  site.fist = {};
  site.buried = 0;
  buildWellBreakage(site);
  site.well.tubs = [...site.state.entities.values()].filter(b => b.kind === 'tub');
}

function shove(site, dt, input, now) {
  const p = site.pilot;
  if ((input.shove || site.bound && now - site.bound > 5) && !(now - site.wave?.at < 1.5)) {
    site.wave = { at: now, ...p.pos, hit: new Set() };
    site.bound = null;
    for (const g of site.guards) g.tied = false;
  }
  const wave = site.wave;
  if (!wave || now - wave.at > pressure.punchS) return;
  for (const g of site.guards) {
    if (g.broken || wave.hit.has(g.id) || site.held(g)) continue;
    const d = distance(g.pos, wave);
    const power = shovePunchAt(pressure, now - wave.at, dt, d, 420);
    if (!power) continue;
    const x = (g.pos.x - wave.x) / d, z = (g.pos.z - wave.z) / d;
    const j = (g.index < 6 ? 1 : 0.42) * g.mass * shoveFrontDv(p, g, g.mass, x, z, power, 1, false);
    push(g, j * x, j * z);
    wave.hit.add(g.id);
    g.panic = now + (g.index < 6 ? 1.3 : 0.65);
  }
}

function punch(site, dt, now) {
  const { pilot: p, fist, heads: [head] } = site;
  if (!site.caught || site.bound || fist.end || !head.fixed) return;
  if (!fist.aim) {
    fist.start = now;
    fist.aim = { ...p.pos };
    const dx = p.pos.x - head.pos.x, dz = p.pos.z - head.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    drive(head, 25 * dx / d, 25 * dz / d);
  }
  const j = impact(head, p);
  if (j || distance(head.pos, fist.aim) < 1 || now - fist.start > 9) {
    fist.end = now;
    fist.impulse = j;
    drive(head, 0, 0);
    if (!j) head.pos.y = -3;
    site.bursts.push({ ...head.pos, at: now, size: j ? 16 : 8 });
  }

}

export function machines(site, dt, input) {
  const { simTime: now } = site.state;
  const { breaker, pot, pilot, heads, fist } = site;
  patrol(site, now, dt);
  shove(site, dt, input, now);
  if (breaker.fixed) {
    if (!site.tornAt) drive(breaker, Math.min(3, -breaker.pos.x), 0);
    else if (now - site.tornAt > 0.75) drive(breaker, 0, 0);
  }
  if (!fist.start && heads[0].fixed) drive(heads[0], breaker.vel.x, 0);
  if (heads[1].fixed && !site.held(heads[1])) drive(heads[1], breaker.vel.x, 0);
  punch(site, dt, now);
  // A shove kicks the arm clear. A direct hit throws scale from the hinge.
  for (const head of heads) {
    if (!head.fixed) continue;
    const side = -head.side;
    const joint = { x:breaker.pos.x+side*53, z:(breaker.pos.z+9+head.pos.z)/2+33 };
    const near = distance(pilot.pos,joint) < 48 || distance(pilot.pos,head.pos) < 28;
    const struck = input.fire && (distance(input.aimWorld,joint) < 22 || distance(input.aimWorld,head.pos) < 14);
    if ((near && (input.shove || input.pull)) || struck) {
      if (!(now-head.kick < .45)) {
        head.kick = now;
        site.bursts.push({ ...joint, y:1, at:now, size:10 });
      }
    }
    const lean = near && (input.moveX || input.moveZ);
    const lift = lean || now-head.kick < .42 ? 1 : 0;
    head.give = (head.give ?? 0) + (lift-(head.give ?? 0))*Math.min(1,dt*8);
  }
  if (site.tornAt && !pot.thrown && !site.held(pot) && !site.craneDown) {
    drive(pot, 24 * Math.cos(2 * (now - site.tornAt)), 0);
  }
  if (input.fire && !site.lines.some(l => l.b.fixed) && !site.out && !site.held(pot)
    && (distance(input.aimWorld, pot.pos) < 17 || distance(input.aimWorld, { x: 123, z: -273 }) < 14)) {
    const { breakage, gallows } = site.well;
    breakage.hurt(gallows, 900, gallows, { x: -16, y: -6, z: -10 });
  }
  if (site.craneDown && !pot.thrown && !site.held(pot) && !site.out) {
    pot.thrown = true;
    site.cage.thrown = true;
    drive(pot, hearth.x - pot.pos.x, hearth.z - pot.pos.z);
  }
  if (input.fire && !site.lines.some(l => l.b.fixed)) {
    const { breakage } = site.well;
    for (const t of breakage.things) {
      if (t.failing || t.at !== null || Math.abs(t.y) > 14 && t.make !== 'grate' && t.make !== 'leg') continue;
      if (Math.abs(t.x - input.aimWorld.x) > t.hx || Math.abs(t.z - input.aimWorld.z) > t.hz) continue;
      breakage.hurt(t, dt * 450, t, { x: 0, y: -3, z: -12 });
      break;
    }
  }
  if (input.pull && !site.lines.some(l => l.b.fixed)) {
    for (const b of site.state.entities.values()) {
      if (!['tub', 'slag', 'stairs'].includes(b.kind) || b.sunk || site.held(b)) continue;
      const dx = input.aimWorld.x - b.pos.x, dz = input.aimWorld.z - b.pos.z;
      const k = Math.min(6, 150 / Math.hypot(dx, dz));
      drive(b, dx * k, dz * k, 0.2);
      b.thrown = true;
    }
  }
  if (site.bound) {
    // Each taut stay can only pull towards its own eye. Resolve the component
    // of the pilot's thrust that tries to lengthen it, in opposite pairs.
    for (let pass = 0; pass < 8; pass++) for (const g of site.guards) {
      if (!g.tied || g.broken) continue;
      const d = distance(pilot.pos, g.eye);
      const x = (g.eye.x - pilot.pos.x) / d, z = (g.eye.z - pilot.pos.z) / d;
      const j = -Math.min(0, pilot.vel.x * x + pilot.vel.z * z) * pilot.mass;
      if (j) push(pilot, j * x, j * z);
    }
  }
}

export function contacts(site, dt) {
  const now = site.state.simTime;
  scatterTubs(site);
  for (const h of site.heads) {
    if (h.fixed || h.sunk || h.pos.y < -16) continue;
    for (const b of site.state.entities.values()) {
      if (!['guard', 'slag'].includes(b.kind) || b.broken || site.held(b)) continue;
      const j = impact(h, b);
      if (j) split(site, b, j);
    }
  }
  for (const b of site.state.entities.values()) {
    if (b.fixed || !b.hook || site.held(b) || b.kind === 'guard') continue;
    if (b.kind === 'cage') {
      if (b.thrown) b.pos.y = Math.max(-72, b.pos.y - dt * 14);
      continue;
    }
    if (b.thrown) b.pos.y = Math.max(-84, b.pos.y - dt * 14);
    if (!b.thrown || site.out || distance(b.pos, hearth) > hearth.radius) continue;
    b.sunk = true;
    b.hook = false;
    drive(b, 0, 0);
    site.buried += b.mass;
    if (b.kind === 'head' || b.kind === 'pot' || site.buried >= 800) {
      site.out = now;
      const gate = site.doors[2];
      gate.broken = true;
      gate.at ??= now;
      site.bursts.push({ x:0, y:3, z:-482, at:now, size:19 });
      site.method = b.kind === 'head' ? 'drain' : b.kind === 'pot' ? 'boil' : 'bury';
    }
  }
  stepWellBreakage(site, dt);
  const p = site.pilot;
  if (!site.out && !site.recall && p.pos.z < -414 && Math.abs(p.pos.x) < 48) {
    site.recall = { at: now, second: !!site.well.returns };
  }
  const hook = site.recall;
  if (!hook) return;
  // Even with the retaining bar smashed, the pressure leaves stop the hull.
  if (!site.out && p.pos.z < -478) {
    p.pos.z = -478;
    if (p.vel.z < 0) push(p, 0, -p.mass*p.vel.z);
  }
  if (site.out || (!site.returning && p.pos.z > -400)) {
    site.recall = null;
    site.returning = false;
  } else if (!site.returning && now-hook.at >= .86) {
    site.returning = true;
    site.well.returns = (site.well.returns ?? 0)+1;
    site.bursts.push({ ...p.pos, at: now, size: 6 });
  } else if (site.returning && p.pos.z > (hook.second ? -237 : -352)) {
    site.returning = false;
    site.recall = null;
  }
}
