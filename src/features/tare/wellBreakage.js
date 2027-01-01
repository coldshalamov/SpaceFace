import { body, drive, impact, push, remove } from './bodies.js';
import { createBreakage } from './breakage.js';
import { trackBay, wellBanks } from './wellLayout.js';

export function buildWellBreakage(site) {
  const w = createBreakage(site.state.rng, piece => {
    const b = body(site, 'salvage', piece.x, -piece.z, piece.mass, 1.3,
      { hook: true, piece, rot: -piece.turn, angVel: -piece.sy });
    drive(b, piece.vx, piece.vz);
  });
  const h = site.well = { breakage: w, fronts: [], freed: 0, yielding: [], mounts: new Map(),
    strike: wellStrike, start: site.state.simTime };
  const mount = (key, spec) => {
    const t = w.add({ key, ...spec });
    h.mounts.set(key, t);
    return t;
  };
  wellBanks((start, cells, place, span) => {
    const decks = new Map();
    for (let tier = -5; tier < 8; tier++) {
      decks.set(tier, mount('gallery/' + start + '/landing/' + tier, {
        ...place(0, tier * 8 - 1, -5), make: 'landing', half: [span / 2, 1, 4], delay: .68,
      }));
    }
    for (const { n, u, y, depth, width, tier } of cells) {
      const t = mount('cell/' + n, { ...place(u, y, depth), make: 'front',
        half: [width / 2, 3.5, 3], delay: .52, occupant: { safe: true }, deck: decks.get(tier) });
      h.fronts.push(t);
      w.holds(t, t.deck);
    }
  });
  for (let i = 0; i < 80; i++) {
    const { x, z, yaw, leg } = trackBay(i);
    const rail = mount('track/' + i, { x, z, y: 14, make: 'runner', half: [5, 4, 4],
      quarter: Math.round(yaw * 2 / Math.PI), delay: .17 });
    if (leg) {
      const foot = mount('leg/' + i, { x, z, y: -18, make: 'leg', half: [6, 32, 7], delay: .26 });
      w.holds(foot, rail);
    }
  }
  for (const side of [-1, 1]) mount('sill/' + side, {
    make: 'bay', x: 16 * side, y: 3, z: -151, quarter: 1, half: [19, 6, 2], delay: .14,
  });
  h.gallows = mount('carrier', { make: 'bay', x: 110, y: 13, z: -250, half: [12, 4, 5], delay: .18 });
  // Only the south-east leg carries the pot. The other three carry track.
  const foot = h.mounts.get('leg/15');
  // The carrying frame is braced against patrol traffic and falling scrap.
  // A direct shot, the bell or a load the pilot set moving can tear it down.
  foot.acceptsImpact = h.gallows.acceptsImpact = b =>
    b.bell || b.thrown || b.pushedByPilot || (b.pos && site.held(b));
  w.holds(foot, h.gallows);
  for (const side of [-1, 1]) mount('crossing/' + side, {
    make: 'girder', x: side * 62, y: -10, z: -451, half: [31, 4, 6], delay: .32,
  });
  for (let i = -5; i <= 5; i++) mount('hearth/grate/' + (i + 5), {
    make: 'grate', x: 70 + i * 5, y: -10, z: -300,
    half: [1, 4, Math.sqrt(900 - i * i * 25)], delay: .06,
  });
  for (let i = -6; i <= 5; i++) {
    if (i >= 2 && i <= 4) continue;
    mount('trench/' + i, { make: 'grate', x: 26 * i, y: -32, z: -300, half: [13, 2, 11], delay: .08 });
  }
}

export function wellStrike(site, b) {
  const h = site.well, w = h.breakage;
  if (b.kind === 'pod' || b.broken || b.fixed || b.sunk) return;
  if (b.pos.y + b.radius < -50) return;
  const bell = b === site.pilot;
  // Only the bell's reach changes. Keep the hull radius for flight and Rope.
  const striker = bell ? { bell: true, pos: b.pos, vel: b.vel, mass: b.mass, radius: 13 } : b;
  const first = w.events.length;
  w.strike(striker, bell ? (_, x, z) => push(b, x, z) : push, b.pos.y || 0);
  if (b.kind !== 'head' || w.events.length === first) return;
  // A head tears the row of shoes out along the nearest populated landings.
  for (let i = first; i < w.events.length; i++) {
    const e = w.events[i], t = w.things[e.id];
    if (e.kind !== 'yield' || e.energy < 8000 || !(t.occupant || t.make === 'landing')) continue;
    if (site.state.simTime < h.nextTear) break;
    h.nextTear = site.state.simTime + .8;
    const distance = f => Math.hypot(f.x - t.x, f.y - t.y, f.z - t.z);
    const row = h.fronts.filter(f => f.at === null && distance(f) < 65);
    row.sort((a, b) => distance(a) - distance(b));
    for (const f of row.slice(0, 10)) {
      w.strain(f, distance(f) * .009, 320, { x: b.vel.x * .15, y: -4, z: b.vel.z * .15 });
    }
    break;
  }
}

export function stepWellBreakage(site, dt) {
  const h = site.well, w = h.breakage, now = site.state.simTime;
  w.step(dt);
  for (const e of w.events) {
    const t = w.things[e.id];
    if (e.kind === 'break' && t.occupant) {
      t.occupant.out = now;
      h.freed++;
    }
    if (e.kind !== 'yield') continue;
    h.yielding.push(t);
    if (t.make === 'grate') h.openGrate ??= now;
    if (t.make === 'leg') {
      h.tilt ??= now;
      h.side ??= Math.sign(t.x);
    }
    if (t === h.gallows) site.craneDown = true;
    site.bursts.push({ x: e.x, y: e.y, z: e.z, at: now, size: t.occupant ? 8 : 5, steam: !!t.occupant });
  }
  w.events.length = 0;
  for (const b of site.state.entities.values()) {
    if (!b.piece || site.held(b)) continue;
    b.piece.age += dt;
    if (!b.thrown && b.piece.age > 4) b.pos.y -= dt * 14;
    if (b.pos.y < -80) remove(site, b);
  }
}

export function scatterTubs(site) {
  for (const tub of site.well.tubs) {
    if (tub.sunk || site.held(tub)) continue;
    for (const b of site.state.entities.values()) {
      if (b === tub || b.fixed || b.sunk || b.broken || b.life != null || Math.abs(tub.pos.y - b.pos.y) > 6) continue;
      if (b.kind === 'tub' && b.id < tub.id && !site.held(b)) continue;
      const reach = b.radius + tub.radius;
      if (Math.abs(b.pos.x - tub.pos.x) > reach || Math.abs(b.pos.z - tub.pos.z) > reach) continue;
      if (!impact(b, tub)) continue;
      if (b === site.pilot || b.thrown || b.pushedByPilot || site.held(b)) tub.pushedByPilot = true;
      if (b.kind === 'tub' && (tub.thrown || tub.pushedByPilot)) b.pushedByPilot = true;
    }
  }
}
