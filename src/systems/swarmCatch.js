import { deliverPhysicalImpulseDetailed } from '../combat/physicalEffects.js';
import { queuePhysicsImpulse, resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { HAUL } from '../data/haul.js';

// Long Reel's first tug belongs to the same catch as the winch. Pull both ends once and let
// the brake spend only the momentum that actually got through. Never yank a close catch inward.
export function yankSwingLoad(state, port, wind, player, target, speed) {
  if (!wind.on || wind.out || wind.yank > 0) return false;
  const dx = target.pos.x - player.pos.x, dz = target.pos.z - player.pos.z;
  const distance = Math.hypot(dx, dz);
  if (!(distance > HAUL.swingLength)) return false;
  const closing = ((player.vel.x - target.vel.x) * dx + (player.vel.z - target.vel.z) * dz) / distance;
  const room = HAUL.settleRate * (distance - HAUL.swingLength) - Math.max(0, closing);
  const pilotMass = resolvePhysicsBodySpec(player).mass, loadMass = resolvePhysicsBodySpec(target).mass;
  const pull = Math.min(speed * loadMass, room * pilotMass * loadMass / (pilotMass + loadMass));
  if (!(pull > 0)) return false;
  const hit = deliverPhysicalImpulseDetailed(state, target, { x: -dx / distance * pull, z: -dz / distance * pull },
    { actorId: player.id, weaponId: null, tag: 'massline', appliedTick: state.tick }, { port });
  if (!hit.accepted) return false;
  const { x, z } = hit.impulse;
  queuePhysicsImpulse(player, { x: -x, y: 0, z: -z });
  wind.yank = Math.hypot(x, z);
  return true;
}

/**
 * A line only pulls, so what the winch sped up would sail on past swinging length and into the ship, some
 * of it before the line is even in. Hold it back as it arrives there, an equal push on ship and load, and
 * never more than the line has pulled since the catch: the speed the pilot flies at it with stays his.
 * What a catch slings back is softened by the line itself (CATCH_GIVE_S, attachmentSprings.js).
 */
export function settleSwingLoad(wind, player, target, line, restLength) {
  // A manual reel owns its own speed and length. Only the card's unspent tug still needs braking.
  if (!wind.manual && Number.isFinite(line.springState?.lastImpulse)) wind.pulled += line.springState.lastImpulse;
  const stop = wind.manual ? Math.min(HAUL.swingLength, restLength) : HAUL.swingLength;
  const tooFast = -line.relativeSpeed - HAUL.settleRate * Math.max(0, line.distance - stop);
  const pilotMass = resolvePhysicsBodySpec(player).mass, loadMass = resolvePhysicsBodySpec(target).mass;
  const push = Math.min(wind.pulled + wind.yank, tooFast * pilotMass * loadMass / (pilotMass + loadMass));
  if (!(push > 0 && line.distance > 0)) return;
  const fromYank = Math.min(wind.yank, push);
  wind.yank -= fromYank;
  wind.pulled -= push - fromYank;
  const x = push * (line.targetWorld.x - line.sourceWorld.x) / line.distance;
  const z = push * (line.targetWorld.z - line.sourceWorld.z) / line.distance;
  queuePhysicsImpulse(target, { x, y: 0, z });
  queuePhysicsImpulse(player, { x: -x, y: 0, z: -z });
}
