// Lightweight Survival arena catalog for boot, menus and presentation. The law-evaluation
// harness stays in survivalArenas.js; this leaf carries only the static identity, spawn and
// law vocabulary needed before a run exists.

import { COMBAT_LAB_ARENAS } from './combatLabSetups.js';
import { FOUNDRY_ARENA_ID } from './swarmArenaLayout.js';
import {
  CINDER_ARENA_ID,
  CRYO_ARENA_ID,
  HIVE_ARENA_ID,
  LAGRANGE_ARENA_ID,
  MILL_ARENA_ID,
  STORM_ARENA_ID,
} from './arenaIds.js';

export const SURVIVAL_ARENA_SCHEMA_VERSION = 1;

/** Every arena a Survival run may launch in. Identity is owned by combatLabSetups.js. */
export const SURVIVAL_ARENAS = COMBAT_LAB_ARENAS;

/** Arenas with a route capture behind them. Phase 2 exercised `helios_core`. */
export const SURVIVAL_EXERCISED_ARENAS = Object.freeze(['helios_core']);

const ARENA_BY_ID = new Map(SURVIVAL_ARENAS.map((arena) => [arena.id, arena]));

/** The arena record for `arenaId`, or null when unknown. */
export function survivalArenaById(arenaId) {
  if (typeof arenaId !== 'string' || arenaId.length === 0) return null;
  return ARENA_BY_ID.get(arenaId) || null;
}

/** Sector + spawn mapping the run launch needs. Null when the arena is unknown. */
export function survivalArenaSpawn(arenaId) {
  const arena = survivalArenaById(arenaId);
  if (!arena) return null;
  const raw = arena.spawnPos;
  const x = raw && (typeof raw.x === 'number' || typeof raw.x === 'string') ? Number(raw.x) : NaN;
  const z = raw && (typeof raw.z === 'number' || typeof raw.z === 'string') ? Number(raw.z) : NaN;
  return {
    sectorId: arena.sectorId || null,
    pos: Number.isFinite(x) && Number.isFinite(z) ? { x, z } : null,
  };
}

export { FOUNDRY_ARENA_ID };

export const ARENA_LAWS = Object.freeze({
  [FOUNDRY_ARENA_ID]: Object.freeze({
    id: FOUNDRY_ARENA_ID,
    law: 'banks',
    verb: 'bank',
    line: 'banks and machinery kills',
    signatureTrick: 'bank_job',
  }),
  [LAGRANGE_ARENA_ID]: Object.freeze({
    id: LAGRANGE_ARENA_ID,
    law: 'pull',
    verb: 'sling',
    line: 'wells and slings',
    signatureTrick: 'slingshot_golf',
  }),
  [CINDER_ARENA_ID]: Object.freeze({
    id: CINDER_ARENA_ID,
    law: 'current',
    verb: 'ride',
    line: 'riding the current',
    signatureTrick: 'well_golf',
  }),
  [CRYO_ARENA_ID]: Object.freeze({
    id: CRYO_ARENA_ID,
    law: 'freeze',
    verb: 'plate',
    line: 'ice plates and thermal shock',
    signatureTrick: 'ore_shotgun',
  }),
  [STORM_ARENA_ID]: Object.freeze({
    id: STORM_ARENA_ID,
    law: 'conduct',
    verb: 'conduct',
    line: 'conducted lattice',
    signatureTrick: 'clothesline',
  }),
  [MILL_ARENA_ID]: Object.freeze({
    id: MILL_ARENA_ID,
    law: 'grind',
    verb: 'grind',
    line: 'grinding the seam for ore',
    signatureTrick: 'rock_discovery',
  }),
  [HIVE_ARENA_ID]: Object.freeze({
    id: HIVE_ARENA_ID,
    law: 'breathe',
    verb: 'breach',
    line: 'breaching living walls and sacs',
    signatureTrick: 'dead_mans_mass',
  }),
});

/** Pure lookup for the trick an arena law pays extra standing for. */
export function arenaLawBountyFor(arenaId, trickId) {
  const law = ARENA_LAWS[arenaId];
  if (!law || law.signatureTrick !== trickId) return null;
  return Object.freeze({ arenaId, trickId, law: law.law, line: law.line });
}
