// A ship thrown into an atmosphere burns up.
//
// A pilot who dives in has engines, a heat ladder and a way out, and the planet's own rules price
// that. A hull somebody threw has none of them. It burns by a share of itself, so a raider and a
// Corsair both go up in about a second, and only real tonnage outlasts the fall.
import { clamp, finite } from '../core/math.js';
import { occupantGenerationOf } from '../core/entity.js';
import { scalarHitToDamagePacket } from './damage.js';
import { readPlayerAssistChain } from './impulseKernel.js';
import { readTumbleStatus } from './tumbleStatus.js';

export const BURN_UP = Object.freeze({
  share: 0.95,        // of everything the hull has, per second
  shareMin: 0.12,
  fullMass: 60,       // up to this many tonnes burn at the full share. Heavier hulls last longer
  everyTicks: 12,
});

/** Did the pilot put this hull here, or is it falling end over end? Never the pilot's own ship. */
export function burnsUp(state, entity) {
  if (!entity || entity.alive === false || entity.id === state.playerId) return false;
  if (entity.type !== 'ship' && entity.type !== 'drone') return false;
  return !!readTumbleStatus(state, entity) || !!readPlayerAssistChain(entity, state);
}

export function burnUpShare(mass) {
  return clamp(BURN_UP.share * BURN_UP.fullMass / Math.max(1, finite(mass, 1)), BURN_UP.shareMin, BURN_UP.share);
}

/** Call every tick it is in the fire. Lands one hit each `everyTicks`, credited to the pilot who threw it. */
export function burnUp(kernel, state, entity, origin) {
  if ((state.tick + (Number(entity.id) | 0)) % BURN_UP.everyTicks !== 0) return false;
  const whole = finite(entity.hullMax, finite(entity.hull)) + finite(entity.shieldMax) + finite(entity.armorMax);
  const packet = scalarHitToDamagePacket({
    damage: whole * burnUpShare(entity.physicsBody?.mass ?? entity.mass) * BURN_UP.everyTicks / 60,
    damageType: 'plasma', pos: { x: entity.pos.x, z: entity.pos.z }, source: { kind: 'planet_reentry' },
  });
  packet.flags = { ignoreFriendlyFire: true, allowAnyTarget: true };
  const thrown = readPlayerAssistChain(entity, state);
  kernel.routeDamage({ attackerId: thrown ? state.playerId : origin.id, targetId: entity.id,
    targetGeneration: occupantGenerationOf(entity), packet, origin });
  return true;
}
