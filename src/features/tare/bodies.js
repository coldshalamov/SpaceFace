import { allocateEntityId, clearEntityRuntime, makeEntity } from '../../core/entity.js';
import { clearPhysicsAuthority, consumePhysicsCommand, queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { balanceFracture } from '../../systems/hullFracture.js';
import { createDamageRouter, scalarHitToDamagePacket } from '../../combat/damage.js';
import { createCombatCatalog } from '../../combat/runtime.js';
import { createBus } from '../../core/eventBus.js';

export const distance = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);
export const speed = b => Math.hypot(b.vel.x, b.vel.z);
export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

export function body(site, kind, x, y, mass, radius, extra = {}) {
  const id = allocateEntityId(site.state);
  const ship = kind === 'guard' || kind === 'pilot';
  const b = makeEntity({
    id, type: ship ? 'ship' : 'wreck', kind, pos: { x, z: -y }, mass, radius,
    hull: 120, maxHull: 120, faction: kind === 'guard' ? 'pirate' : 'player',
    data: { persistenceOwner: 'tare' }, ...extra,
  });
  site.state.entities.set(id, b);
  return b;
}

export function remove(site, b) {
  site.state.entities.delete(b.id);
  clearPhysicsAuthority(b);
  clearEntityRuntime(b);
}

// Planar fixed step. Drain at constraint boundaries so the next contact sees
// the momentum transferred by the previous one, including the heel.
export function push(b, x, z) {
  queuePhysicsImpulse(b, { x, z });
  const cmd = consumePhysicsCommand(b);
  for (const j of cmd?.impulses || []) {
    b.vel.x += j.x / b.mass;
    b.vel.z += j.z / b.mass;
  }
}

export function drive(b, vx, vz, gain = 1) {
  push(b, (vx - b.vel.x) * b.mass * gain, (vz - b.vel.z) * b.mass * gain);
}

export function advance(b, dt) {
  b.prevPos.copy(b.pos);
  b.pos.x += b.vel.x * dt;
  b.pos.z += b.vel.z * dt;
  b.rot += b.angVel * dt;
}

// Inelastic contact. The arm's track takes the residual head momentum.
export function impact(a, b) {
  const d = distance(a.pos, b.pos);
  if (!d || d > a.radius + b.radius) return 0;
  const nx = (b.pos.x - a.pos.x) / d;
  const nz = (b.pos.z - a.pos.z) / d;
  const closing = (a.vel.x - b.vel.x) * nx + (a.vel.z - b.vel.z) * nz;
  if (closing <= 0) return 0;
  const j = closing / (1 / a.mass + 1 / b.mass);
  push(a, -j * nx, -j * nz);
  push(b, j * nx, j * nz);
  return j;
}

export function damageService(state) {
  const route = createDamageRouter({ state, catalog: createCombatCatalog(), bus: createBus(), helpers: {} },
    null, { onKill() {} });
  return (b, energy) => route({ targetId: b.id, attackerId: state.playerId,
    origin: 'collision', packet: scalarHitToDamagePacket({ damage: energy, penetration: 1 }) });
}

export function split(site, b, energy) {
  if (b.broken) return;
  site.damage(b, energy);
  if (b.hull > 0) return;
  b.broken = true;
  b.lostAt = site.state.simTime;
  site.bursts.push({ ...b.pos, at: site.state.simTime, size: b.radius });
  const pod = b.kind === 'guard' ? 1.4 : 0;
  const pieces = [-1, 1].map(sign => ({
    mass: (b.mass - pod) / 2, radius: b.radius * 0.6,
    pos: { x: b.pos.x + sign * b.radius / 2, z: b.pos.z },
    vel: { x: sign * 24, z: 10 * site.state.rng() }, angVel: sign * 3,
  }));
  if (pod) pieces.push({ mass: pod, radius: 0.8, pos: { ...b.pos }, vel: { x: 0, z: -32 } });
  balanceFracture(b, pieces);
  for (const [i, p] of pieces.entries()) {
    body(site, i === 2 ? 'pod' : 'fragment', p.pos.x, -p.pos.z, p.mass, p.radius,
      { vel: p.vel, angVel: p.angVel, life: i === 2 ? 12 : 2.5, source: b.kind, half: i });
  }
  remove(site, b);
}
