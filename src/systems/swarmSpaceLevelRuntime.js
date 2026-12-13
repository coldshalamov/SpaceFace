// The live zero-g space level, one per Swarm run — the same contract as the Foundry hall.
//
// The first planned round fixes the level's world anchor (wherever the pilot stands then), and
// every later round reads the same room. Keyed by the game state and stamped with the run's
// retire token and seed, so a new run, a retry or a different arena can never inherit stale
// geometry.

import { SWARM_RULESET } from '../data/swarmMode.js';
import { isSpaceLevelArena, spaceLevelFor } from '../data/swarmSpaceLevels.js';

const LEVELS = new WeakMap();

function spaceRun(state) {
  const run = state && state.run;
  if (!run || typeof run !== 'object' || run.kind !== 'survival' || run.phase === 'inactive') return null;
  if (run.ruleset !== SWARM_RULESET || !isSpaceLevelArena(run.arenaId)) return null;
  return run;
}

export function isSpaceLevelRun(state) {
  return spaceRun(state) !== null;
}

/** The current run's level, or null outside a zero-g space run / before the first plan. */
export function activeSwarmSpaceLevel(state) {
  const run = spaceRun(state);
  if (!run) return null;
  const level = LEVELS.get(state);
  // A Circuit stage can carry the run from one space level to the other: the room fixed for the
  // old arena is never served for the new one, so the next plan fixes the new room afresh.
  return level && level.token === run.retireToken && level.seed === run.seed
    && level.arenaId === run.arenaId ? level : null;
}

/** Fix the level for this run if it is not fixed yet. Only round planning calls this. */
export function ensureSwarmSpaceLevel(state) {
  const existing = activeSwarmSpaceLevel(state);
  if (existing) return existing;
  const run = spaceRun(state);
  if (!run) return null;
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  const pos = player && player.pos && Number.isFinite(player.pos.x) && Number.isFinite(player.pos.z)
    ? player.pos : { x: 0, z: 0 };
  // Place the room so the pilot's actual launch position IS the authored start pocket. The
  // Foundry hall uses the same rule (`foundryHallAnchorForStart`); anchoring `at` on the pilot
  // would put a Cryo spawn in the cold channel instead of the warm lip.
  const local = spaceLevelFor(run.arenaId, { x: 0, z: 0 });
  const start = local && local.start ? local.start : { x: 0, z: 0 };
  const level = spaceLevelFor(run.arenaId, { x: pos.x - start.x, z: pos.z - start.z });
  if (!level) return null;
  level.token = run.retireToken;
  level.seed = run.seed;
  LEVELS.set(state, level);
  return level;
}

export function forgetSwarmSpaceLevel(state) {
  if (state && typeof state === 'object') LEVELS.delete(state);
}
