import { body, clamp, drive, push, remove } from './bodies.js';
import { createBreakage } from './breakage.js';
import { drawerSockets, hallBays, hallCells } from './hallLayout.js';
import { cast, rope } from './rope.js';
import { buildHallPatrol, hallPatrol } from './hallPatrol.js';

export function buildHall(site) {
  const { pilot: p, state } = site;
  const ball = site.lines.find(l => l.b.kind === 'head')?.b;
  for (const b of state.entities.values()) if (b !== p && b !== ball) remove(site, b);
  site.lines.length = 0;
  site.out = site.out || -10;
  site.fist = { end: -10 };
  site.doors[0].open = true;
  p.mass = 1900;
  p.radius = 13;
  p.pos.set(0, 0, -1042);
  drive(p, 0, 0);
  const head = ball || body(site, 'head', 23, 1042, 640, 8, { hook: true });
  head.pos.set(23, 0, -1042);
  head.fixed = false;
  drive(head, 0, 0);
  site.heads = [head];
  cast(site, head.pos);

  const w = createBreakage(state.rng, piece => {
    // Retain accessible wreckage without turning a whole falling wall into ships.
    if (piece.name !== 'cabin' && h.salvage >= 24) return false;
    h.salvage++;
    const b = body(site, 'salvage', piece.x, -piece.z, piece.mass, piece.name === 'cabin' ? 3 : 1.3,
      { hook: true, piece, rot: -piece.turn, angVel: -piece.sy });
    drive(b, piece.vx, piece.vz);
  });
  const h = site.hall = { breakage: w, start: state.simTime, pause: 0, kick: 0, open: 0, dent: 0, freed: 0, salvage: 0, vents: [] };
  h.mouth = w.add({ make: 'mouth', x: 0, y: 0, z: -1065, half: [11, 7, 1], delay: .05 });
  h.bays = hallBays(true).map(b => w.add({ ...b, make: 'bay', y: 4, half: [4, 2, 1], delay: .06 }));
  h.tins = h.bays.map((b, i) => ({ id: 559 + i, x: b.x, z: b.z, clear: 0, safe: !site.missing?.has(559+i) }));
  h.fronts = hallCells().map(([x, y, z, angle]) => w.add({ make: 'front', x, y, z,
    half: [6.25, 3.5, 3], quarter: Math.round(angle * 2 / Math.PI), delay: .48, occupant: { safe: true } }));
  // The shoes are shared vertically. A torn bank takes the next bank down with it.
  h.bank = h.fronts.filter(t => t.quarter === 1 && t.y >= 2 && t.z < -1165 && t.z > -1220)
    .map(t => ({ t, height: t.y - 2, z: t.z }));
  const stacks = new Map();
  for (const t of h.fronts) {
    const key = t.x + '/' + t.z;
    if (stacks.has(key)) w.holds(t, stacks.get(key));
    stacks.set(key, t);
  }
  h.bridges = [-1108, -1150, -1201].map(z => {
    const beam = w.add({ make: 'girder', x: 0, y: 8, z, half: [31, 1.4, 1], swing: true, spare: 1, delay: .95 });
    beam.straps = [-24, 0, 24].map(x => {
      const pin = w.add({ make: 'strap', x, y: 9, z, half: [1, 4, 1], delay: .05 });
      w.holds(pin, beam);
      return pin;
    });
    return beam;
  });
  h.roof = [0, 3, 8].map((row, i) => w.add({ make: 'truss', x: 0, y: 26, z: [-1109, -1144, -1197][i],
    half: [32 + 6 * i, 2, 2], row, size: 1 + .22 * i, delay: [1.35, 1.12, 1.65][i] }));
  h.drawers = drawerSockets().map(b => w.add({ ...b, make: 'drawer', half: [2, 3, 4], delay: .12 }));
  h.teeth = Array.from({ length: 9 }, (_, i) => w.add({ make: 'tooth', internal: true,
    x: 0, y: (i - 4) * 11, z: -1244, half: [2, 1, 1] }));
  h.lid = w.add({ make: 'lid', x: 0, y: 0, z: -1249, half: [28, 63, 3], delay: .39 });
  buildHallPatrol(site);
}

function answer(site, e) {
  const h = site.hall, w = h.breakage, t = w.things[e.id], now = site.state.simTime;
  if (e.kind === 'dent' && e.make === 'lid') {
    h.dent = now;
    h.rebound = site.pilot.pos.z + 20;
    h.pause = 0;
    drive(site.pilot, 0, 0);
  }
  if (e.kind === 'break') {
    if (t.occupant) {
      t.occupant.out = now;
      h.freed++;
      if (t.id % 3 === 0) {
        if (h.vents.length === 12) h.vents.shift();
        h.vents.push({ x: t.x, y: t.y, z: t.z, angle: t.quarter * Math.PI / 2, at: now });
      }
    }
    if (e.make === 'lid') h.open = now;
    if (t === h.roof[1]) h.shear = now;
    if (t === h.roof[0] && Math.abs(site.pilot.pos.x) < 24 && Math.abs(site.pilot.pos.z - t.z) < 27) {
      h.catch = now;
      h.beam = w.pieces.filter(p => p.of === t.id);
    }
    if (e.make === 'mouth') h.release ??= now;
  }
  if (e.kind === 'yield') {
    // Tear along the splice, not through empty air.
    if (e.make === 'lid') {
      for (const tooth of h.teeth) w.strain(tooth, .025 + Math.abs(tooth.y) / 140, 500, { x: 0, y: 2, z: -18 });
    }
    if (e.make === 'drawer' && e.energy > 500000) {
      for (const d of h.drawers) w.strain(d, Math.abs(t.z - d.z) * .018 + Math.abs(t.y - d.y) * .02, 370, { x: -18, y: 3, z: 1 });
      const seam = h.fronts.find(b => b.quarter === -1 && b.y === 2);
      w.strain(seam, .23, e.energy, { x: -21, y: 3, z: 0 });
    }
    if (e.make === 'truss') {
      if (t.row === 3) {
        const top = h.fronts.find(b => b.x === -122 && b.y === 37 && Math.abs(b.z - t.z) < 7);
        if (top) w.strain(top, .28, 44000, { x: 30, y: 4, z: 8 });
      }
      if (t.row === 8) {
        for (const b of h.fronts) {
          if (b.quarter === 0 && b.x < -28 && b.y === 23) {
            w.strain(b, Math.abs(b.x + 30) * .024, 460, { x: 6, y: -4, z: 14 });
          }
        }
      }
      if (t.row === 8) for (const pin of h.bridges[2].straps.slice(0, 2)) {
        w.strain(pin, .55, 500, { x: 2, y: -8, z: 0 });
      }
    }
    if (e.make === 'bay') for (const roof of h.roof) {
      if (roof.row === t.row) w.strain(roof, t.row === 8 ? 1.8 : .01, 5000, { x: 0, y: -16, z: 12 });
    }
    if (e.make === 'bay') for (const b of h.bays) {
      if (t.row === b.row && !b.failing) w.strain(b, Math.abs(b.x - t.x) * .012, 250, { x: b.x - t.x, y: 2, z: -12 });
    }
    if (t.occupant && e.energy > 8000) {
      const span = e.energy > 500000 ? 190 : 19;
      for (const b of h.fronts) {
        if (t.quarter !== b.quarter || b.failing || Math.abs(b.x - t.x) + Math.abs(b.z - t.z) > span) continue;
        if (b.y < t.y || b.y > t.y + span) continue;
        const delay = (Math.abs(b.z - t.z) + Math.abs(b.x - t.x) + b.y - t.y) * .018;
        w.strain(b, delay, 310, { x: -Math.sign(t.x) * 4, y: -3, z: 0 });
      }
    }
  }
  if (e.kind !== 'break' || e.make === 'bay' || e.make === 'lid' || e.make === 'tooth') {
    site.bursts.push({ x: e.x, y: e.y, z: e.z, at: now, make: e.make, size: e.make === 'lid' ? 19 : 5 });
  }
}

function foldBank(h, now) {
  const w = h.breakage;
  const age = now - h.shear;
  if (age < .75 || age > 10) return;
  const q = clamp((age - .75) / 5.6, 0, 1);
  const turn = 1.27 * q * q;
  // The foot shears free, then the top overtakes it. Leave the people in their sockets.
  for (const { t, height, z } of h.bank) {
    if (t.failing || t.at !== null) continue;
    const x = -122 + 84 * q * q * (3 - 2 * q) + height * Math.sin(turn);
    const y = 2 + 8 * q + height * Math.cos(turn);
    t.lean = turn;
    w.move(t, x, y, z + 12 * q);
    if (age > 5.65 + height * .019 + (-1166 - z) * .023) {
      w.hurt(t, 720, t, { x: 24, y: -11, z: 18 });
    }
  }
}

function deflect(h, pilot, now) {
  const age = now - h.catch;
  if (age > 1.1) return;
  const hold = clamp(age / .62, 0, 1);
  if (age >= .48 && !h.braced) {
    h.braced = now;
    h.pause = 3;
    h.kick = 21;
  }
  for (const b of h.beam) {
    const side = b.index - 1;
    b.braced = age < .95;
    if (b.braced) {
      b.x = side * (21 - 1.4 * hold);
      b.z = -1109 + (pilot.pos.z + 1112 + 2 * side) * hold;
      b.y = 5 + 5 * hold + 4 * Math.sin(hold * Math.PI) - Math.abs(side) * 5 * hold;
      b.az = -side * hold * .48;
      b.ax = b.ay = 0;
      b.vx = side * 22;
      b.vy = 23;
      b.vz = 26;
    }
  }
}

export function flyHall(site, dt, input) {
  const { pilot: p, hall: h, state } = site, now = state.simTime;
  const aim = input.aimWorld;
  if (input.rope || input.boost || p.pos.z < -1065) h.release ??= now;
  if (h.release && h.tins[7].clear < 1) {
    const age = now - h.release;
    const escape = clamp(age / 1.55, 0, 1);
    for (let i = 0; i < h.tins.length; i++) {
      const tin = h.tins[i], bay = h.bays[i];
      // The emergency throw clears the jaws first. They fly the rest themselves.
      const fly = clamp((age - .75) / (2.4 + i % 8 * .31), 0, 1);
      tin.clear = .4 * escape * (2 - escape) + .6 * fly * fly * (3 - 2 * fly);
      tin.x = bay.x + Math.sign(bay.x) * tin.clear * (58 + i % 7 * 4);
      tin.z = bay.z - 9 * tin.clear;
    }
  }
  const w = h.breakage;
  w.events.length = 0;
  if (h.shear) {
    foldBank(h, now);
    // A tin flees the shearing bank, skips over the bell and recovers on the east.
    const tin = h.tins[51];
    const q = clamp((now - h.shear - 1) / 3.8, 0, 1);
    if (q > 0 && !tin.escaped) {
      const s = q * q * (3 - 2 * q);
      tin.x = -87.5 + 175 * s;
      tin.z = -1154 + Math.sin(q * Math.PI) * 50;
      tin.lift = 20 * Math.sin(q * Math.PI);
      tin.spin = s * Math.PI * 4;
      if (q > .44) h.glance ??= now;
      tin.escaped = q === 1;
    }
  }
  if (h.catch) deflect(h, p, now);
  hallPatrol(site, dt);
  if (input.fire) {
    for (const t of w.things) {
      if (t.internal || t.at !== null || t.failing || Math.abs(t.y) > 11 || Math.abs(aim.x - t.x) > t.hx + 1 || Math.abs(aim.z - t.z) > t.hz + 2) continue;
      w.hurt(t, dt * 450, t, { x: 0, y: -3, z: -12 });
      break;
    }
  }
  const a = Math.atan2(aim.z - p.pos.z, aim.x - p.pos.x);
  const side = clamp((aim.x - p.pos.x) / 20, -1, 1);
  if (Math.abs(side) > .22) h.side = Math.sign(side);
  const swing = (now - h.start) * 1.87;
  h.bearing = -Math.PI / 2 + (h.side || 1) * (1.42 + .56 * Math.sin(swing) - .44 * Math.abs(side));
  p.rot = a;
  if (!h.open) rope(site, dt, input);
  if (h.rebound) {
    const speed = Math.min(60, (h.rebound - p.pos.z) / dt);
    drive(p, 0, speed);
    if (speed < 60) {
      h.rebound = 0;
      h.kick = 21;
    }
  } else if (h.pause) {
    h.pause--;
    drive(p, 0, 0);
  } else if (!h.open) {
    const cruise = p.pos.z < -1180 ? 13 : 9;
    const rate = (input.boost ? 45 : h.dent && !h.lid.failing ? 34 : cruise + h.kick) / Math.max(1, Math.hypot(input.moveX, input.moveZ));
    const centre = clamp((-p.pos.z - 1205) / 25, 0, 1);
    const response = input.boost || input.brake || h.dent ? 8 : 2.75;
    drive(p, input.moveX * rate - centre * p.pos.x * 1.7, input.moveZ * rate, dt * response);
    h.kick = Math.max(0, h.kick - 21 * dt);
  }
  if (h.open) {
    site.lines.length = 0;
    if (p.pos.z <= -1251) h.white ??= now;
    if (h.white && now - h.white >= .5 - 1e-8) h.outside ??= now;
    for (const b of state.entities.values()) {
      if (b.pos.z < -1250 && b !== p) continue;
      const d2 = b.pos.x ** 2 + Math.max(0, b.pos.z + 1249) ** 2;
      const k = dt * 3 / (1 + d2 / 3500);
      drive(b, -b.pos.x * 2, b === p ? (h.drift ? -.65 : -21) : -84, k);
      if (b.piece) b.pos.y *= 1 - k;
    }
    for (const b of w.pieces) {
      if (b.z < -1250) {
        if (!b.weightless && b.name === 'tooth' && h.teeth[3].id === b.of) {
          b.vx = 9;
          b.vy = -2;
          b.vz = -38;
          b.sx = 4;
        }
        b.weightless = true;
        continue;
      }
      const k = dt * 4 / (1 + (b.x ** 2 + b.y ** 2 + Math.max(0, b.z + 1249) ** 2) / 3500);
      b.vx -= (b.x * 2 + b.vx) * k;
      b.vy -= (b.y * 2 + b.vy) * k;
      b.vz -= (100 + b.vz) * k;
    }
    if (p.pos.z < -1335 && now - h.outside >= 1.45) h.drift ??= now;
    if (h.drift && now - h.drift >= 4) h.title ??= now;
  }
}

export function hallContact(site, b) {
  const h = site.hall, w = h.breakage;
  if (b.kind === 'slug') return;
  if (b.kind === 'pod' && !h.open) {
    const side = Math.sign(b.pos.x) || 1;
    if (b.pos.z < -1230 || Math.abs(b.pos.x) > 104 || b.pos.z > -1065) {
      drive(b, (side * 96 - b.pos.x) * 2, (-1210 - b.pos.z) * 2);
    }
  }
  const before = w.events.length;
  if (b === site.pilot || b.kind === 'head' || b.thrown || (b.piece && site.held(b))) w.strike(b, push);
  if (w.events.length > before && !h.pause && (b === site.pilot || site.held(b))) {
    h.pause = 3;
    h.kick = h.lid.lock ? 0 : 21;
    drive(site.pilot, 0, 0);
  }
  if (h.open && b.pos.z < -1240) return;
  const edge = 125 - b.radius;
  if (Math.abs(b.pos.x) > edge) {
    b.pos.x = Math.sign(b.pos.x) * edge;
    drive(b, -Math.sign(b.pos.x) * Math.max(7, Math.abs(b.vel.x) * .55), b.vel.z);
  }
  if (b.pos.z > -1020 || b.pos.z < -1247 && !h.open) {
    b.pos.z = clamp(b.pos.z, -1247, -1020);
    drive(b, b.vel.x, -b.vel.z * .6);
  }
}

export function afterHall(site, dt) {
  const h = site.hall;
  h.breakage.step(dt);
  for (const b of site.state.entities.values()) {
    if (!b.piece || b.thrown || site.held(b) || h.open) continue;
    b.piece.age += dt;
    if (b.piece.age > 4 && b.piece.name !== 'cabin') {
      b.pos.y -= dt * 14;
      if (b.pos.y < -80) {
        h.salvage--;
        remove(site, b);
      }
    }
  }
  for (const e of h.breakage.events) answer(site, e);
}
