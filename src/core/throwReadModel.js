// Read-only throw-arm projection shared by the Massline owner and pointer presentation.
import { isHostileToPlayer } from '../systems/scannerReadModel.js';

const THROW_ARM_COMBAT_ARCHETYPES = new Set([
  'pirate', 'raider', 'marauder', 'corsair', 'outlaw', 'brawler', 'sniper', 'swarmer',
  'hunter', 'mercenary', 'miniboss_capital',
]);

/** Hostile hulls, fractured chunks and tow payloads use the throw control. */
export function isThrowArmPayload(state) {
  const tether = state?.player?.tether;
  if (!tether?.active || tether.targetId == null) return false;
  const target = state.entities?.get(tether.targetId);
  if (!target || target.alive === false) return false;
  if (target.type === 'ship' || target.type === 'drone') {
    const player = state.entities?.get(state.playerId);
    if (player && isHostileToPlayer(target, player.team, state)) return true;
    // A passive combat hull still carries throwable mass. Civilian and rescue
    // hulls keep their weld and tow controls.
    const data = target.data || {};
    const ai = data.ai;
    const archetype = String((ai && (ai.archetype || ai.doctrine || ai.role))
      || data.role || data.scenarioRole || '').toLowerCase();
    return THROW_ARM_COMBAT_ARCHETYPES.has(archetype);
  }
  // THROW-01: rocks are ammo - a loose room rock authored `throwable` throws like a chunk.
  // THROW-02: a wreck-material debris body (the ballast room's rocks) throws the same way.
  return target.type === 'payload'
    || ((target.type === 'asteroid' || target.type === 'wreck')
      && (!!target.data?.isChunk || target.data?.throwable === true));
}
