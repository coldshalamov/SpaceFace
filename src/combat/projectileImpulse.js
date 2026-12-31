import { pilotHas } from '../data/pilotTree.js';
import { gunFamilyOf } from '../data/gunFamilies.js';

// Damage and motion settle separately. Publish the delivered impulse once
// on the hit and retire it from that hit's copy of the damage packet.
export function settlePhysicalPacket(payload, impulse) {
  payload.physicalDelivered = true;
  payload.impulse = impulse;
  if (payload.damagePacket) payload.damagePacket = { ...payload.damagePacket, impulse: null };
  if (payload.packet) payload.packet = { ...payload.packet, impulse: null };
}

export function projectileContactVector(state, projectile, payload) {
  const packet = payload.damagePacket || payload.packet || projectile.data?.damagePacket;
  const impulse = packet?.impulse || payload.impulse;
  let ix = Number(impulse?.x), iz = Number(impulse?.z);
  if (!Number.isFinite(ix) && !Number.isFinite(iz)) {
    const vx = Number(payload.receipt?.velocity?.x ?? projectile.vel?.x) || 0;
    const vz = Number(payload.receipt?.velocity?.z ?? projectile.vel?.z) || 0;
    const length = Math.hypot(vx, vz) || 1;
    ix = vx / length * (Number(impulse?.magnitude) || 0);
    iz = vz / length * (Number(impulse?.magnitude) || 0);
  }
  // Heavy Slugs changes momentum at contact, never damage or the next
  // round in a burst. Read the current velocity, including deflections.
  if ((ix || iz) && (payload.ownerId ?? projectile.ownerId) === state.playerId
    && pilotHas(state, 'bruiser_heavy_slugs') && gunFamilyOf(projectile.data?.weaponId) === 'thump') {
    ix *= 1.3;
    iz *= 1.3;
  }
  return { x: ix || 0, z: iz || 0 };
}
