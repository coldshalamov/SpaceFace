// FOUNDRY-HALL-1 — the live run's hall, one per Swarm run in Madame Kiln's Foundry.
//
// The hall is fixed the first time a Foundry Swarm round is planned (wherever the pilot stands
// then becomes the hall's start pocket) and kept for every later round of that run. Every system
// that places something in the room reads it from here; survivalArena owns the solids built
// from it. Keyed by the game state and stamped with the run's retire token and seed, so a new
// run, a retry or a different arena can never inherit a stale hall.

import { FOUNDRY_ARENA_ID } from '../data/swarmArenaLayout.js';
import { SWARM_RULESET } from '../data/swarmMode.js';
import { foundryHallAnchorForStart, planFoundryHall } from '../data/foundryHall.js';

const HALLS = new WeakMap();

function hallRun(state) {
  const run = state && state.run;
  if (!run || typeof run !== 'object' || run.kind !== 'survival' || run.phase === 'inactive') return null;
  if (run.arenaId !== FOUNDRY_ARENA_ID || run.ruleset !== SWARM_RULESET) return null;
  return run;
}

/** True for a live Foundry Swarm run — the run that has (or is about to get) a closed hall. */
export function isFoundryHallRun(state) {
  return hallRun(state) !== null;
}

/** The current run's hall, or null outside a Foundry Swarm run (or before round one is planned). */
export function activeFoundryHall(state) {
  const run = hallRun(state);
  if (!run) return null;
  const hall = HALLS.get(state);
  return hall && hall.token === run.retireToken && hall.seed === run.seed ? hall : null;
}

/**
 * Fix the hall for this run if it is not fixed yet. Only the round-planning owners call this,
 * so the anchor is always the pilot's position at the run's first planned round.
 */
export function ensureFoundryHall(state) {
  const existing = activeFoundryHall(state);
  if (existing) return existing;
  const run = hallRun(state);
  if (!run) return null;
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  const hall = planFoundryHall({ at: foundryHallAnchorForStart(player && player.pos) });
  hall.token = run.retireToken;
  hall.seed = run.seed;
  HALLS.set(state, hall);
  return hall;
}

export function forgetFoundryHall(state) {
  if (state && typeof state === 'object') HALLS.delete(state);
}
