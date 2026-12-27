// A blast that throws a hull says so once: who did it, and how hard, for the tumble and for the kill.
import { publishHitstunImpulse, recordImpulseProvenance, signedHitSide } from './impulseKernel.js';

/** Call after the physics accepted a radial shove of `magnitude` along (nx, nz). */
export function publishBlastShove(bus, state, body, { nx, nz, magnitude, ownerId = null, weaponId = null, tag }) {
  if (!body || body.alive === false || body.id === state.playerId) return;
  if (body.type !== 'ship' && body.type !== 'drone') return;
  const mass = Number(body.physicsBody?.mass ?? body.mass) || 1;
  const deltaV = magnitude / mass;
  if (!(deltaV > 0)) return;
  const provenance = { actorId: ownerId, weaponId, tag, appliedTick: state.tick | 0, magnitude };
  recordImpulseProvenance(body, provenance);
  const owner = state.entities?.get(ownerId);
  const r = Number(body.radius) || 0;
  publishHitstunImpulse(bus, { source: 'gun', victimId: body.id, attackerId: ownerId,
    attackerMass: Number(owner?.physicsBody?.mass ?? owner?.mass) || 1, victimMass: mass, deltaV, dirX: nx, dirZ: nz,
    hitSide: signedHitSide(body, { x: nx, z: nz }, { pos: { x: body.pos.x - nx * r, z: body.pos.z - nz * r } }, body.id),
    provenance, tick: state.tick });
}
