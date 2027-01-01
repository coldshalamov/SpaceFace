// Three machines take the plate. Amsel gives the empty one its own turn.
import { body, clamp, distance, drive, speed } from './bodies.js';

export const PLATE = { x: 0, y: 1035, hx: 6, hy: 4 };
export const BAR = { y: 1027 };
export const CAGE = { x: 14, y: 1041 };
const MASS = 1.9;
const on = (b, x = PLATE.hx, y = PLATE.hy) => Math.abs(b.pos.x) <= x && Math.abs(b.pos.z + PLATE.y) <= y;

function go(b, x, y, v, gain) {
  const dx = x - b.pos.x, dz = -y - b.pos.z;
  const k = Math.min(2, v / (Math.hypot(dx, dz) || 1));
  drive(b, dx * k, dz * k, gain);
}

function read(s, gross, tare, net) {
  s.gross = gross;
  s.tare = tare;
  s.net = net;
}

function wave(site, input, now) {
  const s = site.scale, aim = input.aimWorld, ptr = input.pointer;
  if (s.waved || !aim || !ptr) return;
  if (distance(aim, s.sump.pos) > 6 || distance(site.pilot.pos, s.sump.pos) > 12) {
    s.wave = null;
    return;
  }
  const x = ptr.x;
  const w = s.wave ??= { extreme: x, dir: 0, turns: [] };
  const dx = x - w.extreme;
  if (Math.abs(dx) < 2) return;
  const dir = Math.sign(dx);
  if (dir !== w.dir && Math.abs(dx) >= 12) {
    w.turns.push({ x: w.extreme, at: now });
    w.dir = dir;
  }
  if (w.dir === dir) w.extreme = x;
  w.turns = w.turns.filter(t => now - t.at <= 1.2);
  const xs = w.turns.map(t => t.x);
  if (xs.length >= 4 && Math.max(...xs) - Math.min(...xs) >= 80) s.waved = now;
}

export function buildScale(site) {
  const now = site.state.simTime;
  Object.assign(site.pilot, { mass: MASS, radius: 2.4, rot: Math.PI / 2 });
  const can = (number, x, y) => body(site, 'drone', x, y, MASS, 2.4, { rot: Math.PI / 2, number });
  site.doors[0].open = true;
  site.scale = {
    at: now, gross: MASS, tare: MASS, net: 0, count: 613, stamped: null, ghost: false,
    sump: can(140, -11, PLATE.y), wick: can(611, 0, 1047), lead: can(610, 0, PLATE.y),
    bar: 0, phase: 'lead', still: 0, turnAt: now, ghostAt: null, exitOpen: false,
  };
}

function callNext(s, phase, now) {
  s.phase = phase;
  s.turnAt = now;
  s.still = 0;
  s.first = null;
  read(s, null, null, null);
}

export function stepScale(site, dt, input = {}) {
  const s = site.scale, p = site.pilot, now = site.state.simTime;
  const t = now - s.turnAt;
  if (now - s.at >= 3) s.count = 612;
  if (s.raised?.pos.z > -BAR.y + 2.6) s.raised = null;
  s.bar = clamp(s.bar + (s.raised ? 1 : -1) * dt / 0.24, 0, 1);
  if (s.phase === 'lead') {
    if (t >= 0.75) s.raised = s.lead;
    if (s.bar > 0.85) s.leadGo = true;
    if (!on(s.lead)) callNext(s, 'wick', now);
  } else if (s.phase === 'empty') {
    if (t >= 2 && s.ghost) {
      s.ghost = false;
      read(s, 0, null, 0);
    }
    if (t >= 5) site.doors[1].open = s.exitOpen = true;
  } else {
    const wick = s.phase === 'wick';
    const b = wick ? s.wick : p;
    if (wick && !s.wickGo) go(b, 0, 1035, 8, dt * 4);
    if (wick && s.raised === b && s.bar > 0.85) s.wickGo = true;
    if (wick ? !s.wickGo : !s.stamped) {
      if (on(b)) {
        s.first ??= now;
        s.still = on(b, 1.7, 3.1) && speed(b) < 1 ? s.still + dt : 0;
        const weight = b.mass + speed(b) * 0.065;
        read(s, weight, MASS, weight - MASS);
        if (s.still >= 1.5 || now - s.first >= 5) {
          s.raised = b;
          if (!wick) s.stamped = now;
          read(s, b.mass, MASS, 0);
        }
      } else s.still = 0;
    } else if (wick && !on(b)) callNext(s, 'pilot', now);
    else if (!wick && p.pos.z > -1028) {
      callNext(s, 'empty', now);
      s.ghost = true;
      s.ghostAt = now;
      read(s, 0.3, null, 0.3);
    }
  }
  if (s.leadGo) go(s.lead, 5, s.exitOpen ? 980 : 1012, 10, dt * 4);
  if (s.wickGo) go(s.wick, -6, s.exitOpen ? 989 : 1013, 10, dt * 4);

  // The queue holds you back. The polished bend in the bar sends you back onto the outline.
  const waiting = s.phase === 'lead' || s.phase === 'wick';
  const limit = waiting ? Math.min(-1042, s.wick.pos.z - 5) : -BAR.y - p.radius;
  if ((!s.stamped || s.bar < 0.8 && s.phase !== 'empty') && p.pos.z + p.vel.z * dt > limit) {
    drive(p, -p.pos.x, waiting ? 0 : -8);
    if (!waiting) s.bent = now;
  }
  if (Math.abs(p.pos.x) > 6.4 && p.pos.x * p.vel.x > 0) drive(p, 0, p.vel.z);
  if (p.pos.z < -1062 && p.vel.z < 0) drive(p, p.vel.x, 0);
  if (s.phase === 'empty' && p.pos.z < -1030 && p.vel.z < 0) drive(p, p.vel.x, 0);

  const help = s.phase === 'pilot' && !s.stamped && t > 5;
  const leave = s.stamped && (s.phase === 'pilot' ? now - s.stamped > 3 : t > 6);
  const broom = s.sump;
  s.sweeping = help || !!leave;
  if (s.waved && now - s.waved < 1.5) {
    drive(broom, 0, 0, dt * 8);
  } else if (s.sweeping) {
    go(broom, p.pos.x, -p.pos.z + 5, 16, dt * 5);
    if (distance(broom.pos, p.pos) < 7) go(p, 0, help ? 1035 : 990, 8, dt * 12);
  } else if (s.phase === 'empty' && !s.ghost) {
    go(broom, -6 + Math.sin(t * 6), 1035 + 4 * Math.sin(t * 3), 9, dt * 5);
  } else go(broom, -11 + Math.sin(now), 1035 + 3 * Math.sin(now * 1.8), 3, dt * 4);
  broom.rot = s.sweeping ? Math.PI / 2 : s.waved && now - s.waved > 1.5 && now - s.waved < 4.6
    ? Math.sin((now - s.waved - 1.5) * 6) * 0.68 : 0;
  if (input.rope && input.aimWorld && s.phase === 'wick' && !s.figure
    && distance(input.aimWorld, { x: CAGE.x, z: -CAGE.y }) < 3) s.figure = now;
  s.lampOut = !!s.figure && now - s.figure < 2;
  wave(site, input, now);
}

export const scaleDone = site => site.scale.exitOpen && site.pilot.pos.z > -1005;
