import { body, clamp, drive, impact, push, remove, split } from './bodies.js';
import { fallingSpan } from './hallLayout.js';

const SPEED = 180, FIRE = .85;

export function buildHallPatrol(site) {
  const spots = [[-96, 1110], [96, 1110], [-64, 1165], [64, 1165], [-32, 1230], [32, 1230]];
  const now = site.state.simTime;
  site.guards = spots.map(([x, y], i) => body(site, 'guard', x, y, 12, 4,
    { index: i, cutter: i === 4, hook: true, next: now + .6 + i * .23 }));
}

// The cutter covers the last crossing from above the lane. Its port wing
// catches the low end of the falling span unless the player moved it first.
function clipWing(site, g, now) {
  const h = site.hall, beam = h.roof[2];
  if (!beam.failing || beam.at !== null || Math.abs(g.pos.z - beam.z) > 5) return;
  const { x, y, angle } = fallingSpan(beam, now - h.start, -1);
  const dx = g.pos.x - x;
  if (Math.abs(dx) > 11 * beam.size || y + dx * Math.tan(angle) > g.pos.y + 2) return;
  g.clipped = now;
  g.angVel = 3.1;
  push(g, 46 * g.mass, 21 * g.mass);
  site.bursts.push({ ...g.pos, at: now, size: 4, make: 'truss' });
}

function pieceHit(site, g, piece) {
  const long = piece.name === 'length';
  const hx = g.pos.x - piece.x, hz = g.pos.z - piece.z;
  if (Math.abs(piece.y - g.pos.y) > g.radius + 2 || hx * hx + hz * hz >= (g.radius + (long ? 10 : 1.2)) ** 2) return false;
  const hd = Math.sqrt(hx * hx + hz * hz);
  const a = (g.index || 0) * 2.4, nx = hd ? hx / hd : Math.cos(a), nz = hd ? hz / hd : Math.sin(a);
  const fall = long || piece.y >= 0 ? Math.max(0, -piece.vy) : 0;
  const side = (piece.vx - g.vel.x) * nx + (piece.vz - g.vel.z) * nz;
  const closing = fall + Math.max(0, side);
  if (closing <= 0) return false;
  const j = closing / (1 / g.mass + 1 / piece.mass);
  push(g, nx * j, nz * j);
  piece.vx -= nx * j / piece.mass;
  piece.vz -= nz * j / piece.mass;
  if (fall) piece.vy += j / piece.mass;
  split(site, g, j);
  return true;
}

function struck(site, g, b) {
  const j = impact(g, b);
  if (j) split(site, g, j);
  return g.broken;
}

function near(x0, z0, x1, z1, x, z, r) {
  const dx = x1 - x0, dz = z1 - z0, d = dx * dx + dz * dz;
  const t = d ? clamp(((x - x0) * dx + (z - z0) * dz) / d, 0, 1) : 0;
  const ax = x0 + dx * t - x, az = z0 + dz * t - z;
  return ax * ax + az * az <= r * r;
}

export function hallPatrol(site, dt) {
  const state = site.state, now = state.simTime, p = site.pilot, h = site.hall;
  const heads = site.heads || [], pieces = h.breakage.pieces;
  for (const g of site.guards) {
    if (g.broken) continue;
    if (g.clipped) {
      const age = now - g.clipped;
      g.pos.y = 13 - 5 * age * age;
      if (age > 1.12) split(site, g, 1400);
      continue;
    }
    if (struck(site, g, p)) continue;
    for (const x of heads) if (!x.sunk && struck(site, g, x)) break;
    if (g.broken) continue;
    for (const b of state.entities.values()) {
      if (!b.thrown || b === g || b === p || b.kind === 'head' || b.kind === 'slug' || b.kind === 'pod') continue;
      if (struck(site, g, b)) break;
    }
    if (g.broken) continue;
    for (const piece of pieces) if (pieceHit(site, g, piece) && g.broken) break;
    if (g.broken || h.open || site.held(g) || g.thrown) continue;
    const a = -Math.PI / 2 + (g.index - 2.5) * .5 + .25 * Math.sin(now * .8 + g.index);
    const r = 34 + (g.index % 2) * 8;
    const tx = g.cutter ? -22 : clamp(p.pos.x + Math.cos(a) * r, -108, 108);
    const tz = g.cutter ? h.roof[2].z : clamp(p.pos.z + Math.sin(a) * r, -1240, -1070);
    if (g.cutter) {
      g.pos.y = 13;
      clipWing(site, g, now);
      if (g.clipped) continue;
    }
    const dx = tx - g.pos.x, dz = tz - g.pos.z, d = Math.hypot(dx, dz) || 1;
    const k = Math.min(2, 48 / d);
    drive(g, dx * k, dz * k, dt * 5);
    g.rot = Math.atan2(p.pos.z - g.pos.z, p.pos.x - g.pos.x);
    if (now < (g.next || 0)) continue;
    const pd = Math.hypot(p.pos.x - g.pos.x, p.pos.z - g.pos.z) || 1;
    const ax = p.pos.x + p.vel.x * pd / SPEED - g.pos.x, az = p.pos.z + p.vel.z * pd / SPEED - g.pos.z;
    const ad = Math.hypot(ax, az) || 1, vx = ax / ad * SPEED, vz = az / ad * SPEED;
    const sx = g.pos.x + vx / SPEED * 5, sz = g.pos.z + vz / SPEED * 5;
    body(site, 'slug', sx, -sz, .05, .5, { type: 'projectile', data: { persistenceOwner: 'tare', weaponId: 'autocannon', ownerId: g.id }, vel: { x: vx, z: vz }, rot: Math.atan2(vz, vx), at: now });
    g.next = now + FIRE + (g.index % 3) * .13;
  }
  for (const b of state.entities.values()) {
    if (b.kind !== 'slug') continue;
    const x1 = b.pos.x + b.vel.x * dt, z1 = b.pos.z + b.vel.z * dt;
    if (now - b.at > 2.5 || Math.abs(x1) > 128 || z1 > -1015 || z1 < -1345) { remove(site, b); continue; }
    let hit = near(b.pos.x, b.pos.z, x1, z1, p.pos.x, p.pos.z, p.radius + b.radius);
    for (const x of heads) if (!hit && !x.sunk) hit = near(b.pos.x, b.pos.z, x1, z1, x.pos.x, x.pos.z, x.radius + b.radius);
    if (!hit) for (const t of state.entities.values()) {
      if (!t.thrown || t === b || t.kind === 'slug' || t.kind === 'pod') continue;
      if (near(b.pos.x, b.pos.z, x1, z1, t.pos.x, t.pos.z, t.radius + b.radius)) { hit = true; break; }
    }
    if (!hit) for (const q of pieces) {
      if (Math.abs(q.y) > 2 || !near(b.pos.x, b.pos.z, x1, z1, q.x, q.z, b.radius + (q.name === 'length' ? 10 : 1.2))) continue;
      hit = true; break;
    }
    if (!hit) continue;
    site.bursts.push({ x: b.pos.x, y: 0, z: b.pos.z, at: now, size: 2 });
    remove(site, b);
  }
}
