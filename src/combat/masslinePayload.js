// The Rope, the fire wake and the pilot's cue use the same judgement
// about what leaves the line. No subscription, reward or impulse here.
import { finite } from '../core/math.js';
import { THROW_CREDIT_MIN_SPEED_WU } from './impulseKernel.js';
import { MASSIVE_ANCHOR_MIN_MASS } from './masslineTargetScoring.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';

const THROW_ARM_COMBAT_ARCHETYPES = new Set([
  'pirate', 'raider', 'marauder', 'corsair', 'outlaw', 'brawler', 'sniper', 'swarmer',
  'hunter', 'mercenary', 'miniboss_capital',
]);

/** True while the player's live line holds a body that flies as ammunition when let go. */
export function isThrowArmPayload(state) {
  const tether = state?.player?.tether;
  if (!tether?.active || tether.targetId == null) return false;
  return isFlingableBody(state, state.entities?.get(tether.targetId));
}

/** True when a body leaving the line flies on as ammunition: the one throw rule. The Rope asks it
 *  too, so a let-go that throws nothing (and launches nothing) can stay a quiet drop. */
export function isFlungRelease(state, payload) {
  if (!payload || !payload.vel) return false;
  return Math.hypot(finite(payload.vel.x), finite(payload.vel.z)) >= THROW_CREDIT_MIN_SPEED_WU
    && isFlingableBody(state, payload);
}

/**
 * Hostile hulls, passive combat hulls, fractured chunks, tow payloads and rocks or wrecks light
 * enough to swing. Civilian and rescue hulls are tows; a body at the anchor floor is a pivot.
 */
function isFlingableBody(state, target) {
  if (!target || target.alive === false) return false;
  if (target.type === 'ship' || target.type === 'drone') {
    const player = state.entities?.get(state.playerId);
    if (player && isHostileToPlayer(target, player.team, state)) return true;
    const data = target.data || {};
    const ai = data.ai;
    const archetype = String((ai && (ai.archetype || ai.doctrine || ai.role))
      || data.role || data.scenarioRole || '').toLowerCase();
    return THROW_ARM_COMBAT_ARCHETYPES.has(archetype);
  }
  // An armed mine cut at speed earns the same release cue as a cargo pod.
  // The mines owner keeps the original fuse, target selection and damage.
  if (target.type === 'mine') return target.data?.masslineTetherable === true
    && target.data.armed === true && !target.data.triggered && target.hull > 0;
  // A loose prop on the Rope can be a weapon. Fixed sockets and steel
  // still held by a crane are pivots, even while the machinery moves.
  if (target.type === 'prop') return target.data?.masslineTetherable === true
    && !target.data.craneHeld && target.physicsBody?.dynamic === true && belowAnchorMass(target);
  return target.type === 'payload' || isThrowableRock(target);
}

/** A rock or wreck light enough to throw: physical mass only, no per-content flag. */
export function isThrowableRock(entity) {
  if (!entity || (entity.type !== 'asteroid' && entity.type !== 'wreck')) return false;
  return belowAnchorMass(entity);
}

function belowAnchorMass(entity) {
  const mass = Number(entity.mass);
  return Number.isFinite(mass) && mass > 0 && mass < MASSIVE_ANCHOR_MIN_MASS;
}
