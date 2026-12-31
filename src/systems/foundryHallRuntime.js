// FOUNDRY-HALL-1 — the live run's hall, one per Swarm run in Madame Kiln's Foundry.
//
// The hall is fixed the first time a Foundry Swarm round is planned (wherever the pilot stands
// then becomes the hall's start pocket) and kept for every later round of that run. Every system
// that places something in the room reads it from here; survivalArena owns the solids built
// from it. Keyed by the game state and stamped with the run's retire token and seed, so a new
// run, a retry or a different arena can never inherit a stale hall.

import { FOUNDRY_ARENA_ID } from '../data/swarmArenaLayout.js';
import { SWARM_RULESET } from '../data/swarmMode.js';
import {
  foundryHallAnchorForStart, foundryHallEnclosed, foundryHallFieldSpot, foundryHallJoined, planFoundryHall, setFoundryHallWalls,
} from '../data/foundryHall.js';
import { foundryWallsOf } from '../data/foundryStages.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { activeSwarmSpaceLevel } from './swarmSpaceLevelRuntime.js';
import { arenaFloorLawFor } from '../data/arenaFloorLaw.js';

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

/** Where the pilot is in the hall, or where he starts while he is not in it yet. */
export function pilotInHall(state, hall) {
  const pilot = state.entities?.get?.(state.playerId);
  return pilot && pilot.alive !== false && pilot.pos && foundryHallEnclosed(hall, pilot.pos.x, pilot.pos.z) ? pilot.pos : hall.start;
}

/**
 * What everything that appears in the room asks: is this spot in an open area joined to the pilot, with the
 * walls as they stand? Gives (pos) => boolean, or null when there is no wall to ask about: in the plain hall,
 * in every other arena and in Adventure. Ask it again each time, for the pilot moves and the walls open.
 */
export function pilotReach(state) {
  const hall = activeFoundryHall(state);
  if (!hall?.walls) return null;
  const { x, z } = pilotInHall(state, hall);
  return (pos) => foundryHallJoined(hall, pos.x, pos.z, x, z);
}

/** Open floor of the hall for something loose (a rock, a barrel), in reach of the pilot. */
export function foundryFloorSpot(state, hall, x, z, radius) {
  if (!foundryHallFieldSpot(hall, x, z, radius)) return false;
  const joined = pilotReach(state);
  return !joined || joined({ x, z });
}

const CENTERS = new WeakMap();

/**
 * Where a Swarm arena scene is centred, in live (galactic) coordinates: the Foundry hall's or the
 * space level's anchor when there is a room, else the pocket the pilot launched into, held for
 * this run and arena. A literal (0, 0) is the Helios sector centre and nowhere else.
 */
export function swarmArenaCenter(state) {
  const hall = activeFoundryHall(state);
  if (hall) return hall.at;
  const level = activeSwarmSpaceLevel(state);
  if (level) return level.at;
  const run = state?.run;
  const key = `${run?.retireToken}|${run?.seed}|${run?.arenaId}`;
  const held = CENTERS.get(state);
  if (held && held.key === key) return held.at;
  const player = state?.entities?.get?.(state.playerId);
  if (!player?.pos || !Number.isFinite(player.pos.x) || !Number.isFinite(player.pos.z)) {
    return sectorLocalToGlobalForSector({ x: 0, z: 0 }, state?.world?.currentSectorId);
  }
  const at = { x: player.pos.x, z: player.pos.z };
  CENTERS.set(state, { key, at });
  return at;
}

/**
 * Fix the hall for this run if it is not fixed yet. Only the round-planning owners call this,
 * so the anchor is always the pilot's position at the run's first planned round. A run with the staged
 * level starts with its walls up, before any body is made from the hall. Any other run gets the plain hall.
 */
export function ensureFoundryHall(state) {
  const existing = activeFoundryHall(state);
  if (existing) return existing;
  const run = hallRun(state);
  if (!run) return null;
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  const hall = planFoundryHall({ at: foundryHallAnchorForStart(player && player.pos) });
  setFoundryHallWalls(hall, foundryWallsOf(run));
  hall.token = run.retireToken;
  hall.seed = run.seed;
  HALLS.set(state, hall);
  return hall;
}

export function forgetFoundryHall(state) {
  if (state && typeof state === 'object') HALLS.delete(state);
}

// FLOOR-GRAVITY-1: the live arena's floor law with the hall's anchor and extents, or null. The
// Foundry's law applies only inside a live Foundry Swarm run with its hall fixed;
// every other place (open space) has no law.
const FLOOR_LAW_CACHE = new WeakMap();
export function resolveArenaFloorLaw(state) {
  const hall = activeFoundryHall(state);
  if (!hall || !hall.at) return null;
  const base = arenaFloorLawFor(state.run && state.run.arenaId);
  if (!base) return null;
  const cached = FLOOR_LAW_CACHE.get(hall);
  if (cached && cached.base === base) return cached.law;
  const law = Object.freeze({ ...base, floorTopY: hall.floorTopY ?? base.floorTopY,
    at: Object.freeze({ x: hall.at.x, z: hall.at.z }), halfX: hall.halfX, halfZ: hall.halfZ });
  FLOOR_LAW_CACHE.set(hall, { base, law });
  return law;
}
