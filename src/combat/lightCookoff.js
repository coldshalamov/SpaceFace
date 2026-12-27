// Death burst for a light hull the player broke. It barely hurts, but it knocks its neighbours
// loose, and a loose neighbour is the next bowling ball. The assist chain's hop limit ends it.
// Throw-class mass is ammunition; capitals and heavies stay out.
// Primed sympathetic chains stay on the impulse-charge owner.

import { THROW_CLASS_MAX_MASS } from '../data/survivalWaves.js';
import { ownMassOf, readHaulHit } from './haulState.js';
import { occupantGenerationOf } from '../core/entity.js';
import {
  ASSIST_CHAIN_MAX_HOPS,
  isPlayerOwnedActor,
  readPlayerAssistChain,
} from './impulseKernel.js';

const HEAVY_CLASSES = new Set(['capital', 'heavy', 'station']);

export const LIGHT_COOKOFF = Object.freeze({
  massAtMost: Math.max(45, THROW_CLASS_MAX_MASS),
  radius: 80,
  damage: 14,
  impulse: 950,
});

/**
 * Resolve the player-rooted assist chain that authorises a light cook-off, or null if the
 * death was not rooted in a deliberate player verb (or already reached the hop ceiling).
 */
export function resolveLightCookoffChain(state, victim, killerId = null) {
  if (!state || state.playerId == null) return null;
  const existing = victim ? readPlayerAssistChain(victim, state, { observeOnly: true }) : null;
  if (existing) {
    return existing.hops < ASSIST_CHAIN_MAX_HOPS ? existing : null;
  }
  if (isPlayerOwnedActor(state, killerId)) {
    const now = Number.isFinite(state.simTime) ? state.simTime : ((state.tick | 0) / 60);
    return Object.freeze({
      rootActorId: state.playerId,
      rootVerb: killerId === state.playerId ? 'weapon_hit' : 'player_charge',
      startedAt: now,
      startedTick: state.tick | 0,
      hasSimTime: Number.isFinite(state.simTime),
      hops: 0,
    });
  }
  return null;
}

export function lightCookoffEligible(state, victim, opts = null) {
  const run = state && state.run;
  if (!victim || victim.isPlayer || (victim.type !== 'ship' && victim.type !== 'drone')) return false;
  const data = victim.data || {};
  if (run?.kind === 'survival' && data.runCohort !== 'survival') return false;
  // A kamikaze hull's own fuse IS its death blast — the same impulseCharges lane pops it with
  // the authored warhead yield. Letting it also roll the generic cookoff would spend one hull on
  // two explosions.
  if (data.detonator) return false;
  // What the load on the Rope sweeps up is caught whole. It bursts when the haul is thrown.
  const caught = readHaulHit(state, victim.id, occupantGenerationOf(victim));
  if (caught && state.player?.tether?.active && state.player.tether.targetId === caught.coreId) return false;
  if (data.shipClass && HEAVY_CLASSES.has(data.shipClass)) return false;
  const mass = Number(ownMassOf(state, victim)); // the ship's own, whatever it was carrying
  if (!Number.isFinite(mass) || mass <= 0 || mass > LIGHT_COOKOFF.massAtMost) return false;
  if (opts && opts.requirePlayerRoot === true) {
    return resolveLightCookoffChain(state, victim, opts.killerId) !== null;
  }
  return true;
}

/**
 * Pure neighbor list. `neighbors` are live bodies with pos. The dead hull is excluded.
 * The player is excluded so a cookoff never knocks the pilot.
 */
export function lightCookoffHits(origin, neighbors, { playerId = null } = {}) {
  const pos = origin && origin.pos;
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return [];
  const radius = LIGHT_COOKOFF.radius;
  const out = [];
  const list = Array.isArray(neighbors) ? neighbors : [];
  for (let i = 0; i < list.length; i++) {
    const ent = list[i];
    if (!ent || ent.alive === false || !ent.pos) continue;
    if (origin && ent.id === origin.id) continue;
    if (playerId != null && ent.id === playerId) continue;
    if (ent.type !== 'ship' && ent.type !== 'drone') continue;
    const dx = ent.pos.x - pos.x;
    const dz = ent.pos.z - pos.z;
    const dist = Math.hypot(dx, dz);
    if (!(dist > 0) || dist > radius) continue;
    const falloff = 1 - dist / radius;
    const len = dist;
    out.push({
      id: ent.id,
      damage: LIGHT_COOKOFF.damage * falloff,
      impulse: LIGHT_COOKOFF.impulse * falloff,
      dirX: dx / len,
      dirZ: dz / len,
      dist,
    });
  }
  return out;
}
