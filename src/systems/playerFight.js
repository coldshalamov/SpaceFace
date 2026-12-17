// Sim-safe hostile-fight proximity/engagement query shared by presentation and feature owners.
// It deliberately excludes hull-hit recency and Swarm round state; callers own those rules.

import { isHostileToPlayer } from './scannerReadModel.js';
import { queryLane } from '../core/entityQuery.js';

export const PLAYER_FIGHT_DEFAULT_WEAPONS_RANGE = 950;
const _hostileShipScratch = [];
const COMBAT_AI_STATES = new Set(['attack', 'attacking', 'chase', 'chasing', 'pursue', 'pursuing', 'engage', 'engaged', 'combat', 'strafe', 'strafing', 'flank', 'intercept']);

export function playerWeaponsRangeWu(player) {
  const weapons = player && (player.data?.weapons || player.weapons);
  let maxRange = 0;
  if (Array.isArray(weapons)) {
    for (let i = 0; i < weapons.length; i++) {
      const w = weapons[i];
      if (!w) continue;
      const r = Number(w.range ?? w.maxRange ?? w.fireRange);
      if (Number.isFinite(r) && r > maxRange) maxRange = r;
    }
  }
  if (maxRange > 0) return Math.max(800, Math.min(1400, maxRange));
  return PLAYER_FIGHT_DEFAULT_WEAPONS_RANGE;
}

export function hostilePlayerEngagedOrInRange(state, player, rangeWu) {
  if (!state || !player || player.alive === false) return false;
  const targetId = state.player && state.player.targetId;
  const entities = state.entities;
  if (targetId != null && entities && typeof entities.get === 'function') {
    const locked = entities.get(targetId);
    if (locked && locked.alive !== false && locked !== player && isHostileToPlayer(locked, player.team, state)) {
      return true;
    }
  }
  const ships = queryLane(state, 'ships', _hostileShipScratch,
    Array.isArray(state.entityList) ? 'list' : 'map');
  const rangeSq = rangeWu * rangeWu;
  const px = Number(player.pos?.x);
  const pz = Number(player.pos?.z);
  const hasPos = Number.isFinite(px) && Number.isFinite(pz);
  for (const e of ships) {
    if (!e || e === player || e.alive === false || e.type !== 'ship') continue;
    const occupant = entities && typeof entities.get === 'function' ? entities.get(e.id) : null;
    if (occupant && occupant !== e) continue;
    if (!isHostileToPlayer(e, player.team, state)) continue;
    const ai = e.data && e.data.ai;
    if (ai) {
      if (ai.targetId === player.id) return true;
      const st = typeof ai.state === 'string' ? ai.state.toLowerCase() : '';
      if (st && COMBAT_AI_STATES.has(st)) return true;
    }
    if (e.data?.engaged === true) return true;
    if (hasPos && e.pos && Number.isFinite(e.pos.x) && Number.isFinite(e.pos.z)) {
      const dx = e.pos.x - px;
      const dz = e.pos.z - pz;
      if (dx * dx + dz * dz <= rangeSq) return true;
    }
  }
  return false;
}

export function playerInHostileFight(state, { weaponsRangeWu = null } = {}) {
  const player = state?.entities && state.playerId != null && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  const range = Number.isFinite(weaponsRangeWu) && weaponsRangeWu > 0
    ? weaponsRangeWu
    : playerWeaponsRangeWu(player);
  return hostilePlayerEngagedOrInRange(state, player, range);
}
