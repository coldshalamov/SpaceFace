// The live zero-g space level, one per Swarm run — the same contract as the Foundry hall.
//
// The first planned round fixes the level's world anchor (wherever the pilot stands then), and
// every later round reads the same room. Keyed by the game state and stamped with the run's
// retire token and seed, so a new run, a retry or a different arena can never inherit stale
// geometry.

import { SWARM_RULESET } from '../data/swarmMode.js';
import { isSpaceLevelArena, spaceLevelFor, spaceLevelRoute } from '../data/swarmSpaceLevels.js';

const LEVELS = new WeakMap();

function spaceRun(state) {
  const run = state && state.run;
  if (!run || typeof run !== 'object' || run.kind !== 'survival' || run.phase === 'inactive') return null;
  if (run.ruleset !== SWARM_RULESET || !isSpaceLevelArena(run.arenaId)) return null;
  return run;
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

/** A capital further than this from the pilot comes to him, and stops this near (WU). */
const CAPITAL_FAR_WU = 600;
const CAPITAL_SEAT_WU = 300;
/** How wide of Lagrange's star a capital passes. */
const CAPITAL_STAR_BERTH_WU = 90;

/**
 * Where a capital boss in an open room should fly now: writes `out` and returns true while it is on
 * its way to the pilot, false while its own score has it. A score only holds a place and strikes
 * from it, so left alone a capital never reaches the fight, or follows one that moves off.
 */
export function spaceCapitalLeg(state, entity, out) {
  const level = activeSwarmSpaceLevel(state);
  const pilot = level && state.entities.get(state.playerId);
  if (!pilot?.pos || pilot.alive === false) return false;
  const { x, z } = entity.pos;
  const dx = pilot.pos.x - x, dz = pilot.pos.z - z, far = Math.hypot(dx, dz);
  if (far <= CAPITAL_SEAT_WU) entity.data.spaceCapitalComing = false;
  else if (far > CAPITAL_FAR_WU) entity.data.spaceCapitalComing = true;
  else entity.data.spaceCapitalComing ??= true;
  if (entity.data.spaceCapitalComing !== true) return false;
  out.x = pilot.pos.x; out.z = pilot.pos.z; out.speed = Infinity;
  const star = level.vortex;
  if (star) {
    const wide = star.radius + CAPITAL_STAR_BERTH_WU;
    const along = Math.max(0, Math.min(1, ((star.x - x) * dx + (star.z - z) * dz) / (far * far)));
    const px = x + dx * along - star.x, pz = z + dz * along - star.z, gap = Math.hypot(px, pz);
    if (along > 0 && along < 1 && gap < wide) {
      const side = gap > 1 ? { x: px / gap, z: pz / gap } : { x: -dz / far, z: dx / far };
      out.x = star.x + side.x * (wide + 60);
      out.z = star.z + side.z * (wide + 60);
    }
  }
  spaceLevelRoute(level, x, z, out.x, out.z, out);
  return true;
}

export function forgetSwarmSpaceLevel(state) {
  if (state && typeof state === 'object') LEVELS.delete(state);
}
