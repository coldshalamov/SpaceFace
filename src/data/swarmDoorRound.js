// What the Swarm door is about to launch, readable before the door screen exists.
//
// The title's dwell warm needs the round the player's next Swarm press will ask for, but the
// picks live in the door screen's own storage and the door may not be mounted yet. This module
// is the one reader of that memory: `swarmPlaySetup` (the door's launch) and the title warm
// both resolve the same room, seed and stake through it, so the stock the title prepares is
// exactly the stock the launch reconciles against.
//
// Pure synchronous reads from the hydrated page profile; no DOM, no state, no side effects. A blank profile keeps
// the shipped Foundry round. A room with no authored ladder seed (a side room) gets a fresh
// seed at launch, which no menu can forecast; `deterministic` is false there and the warm
// declines instead of preparing a round the player will not fly.

import { COMBAT_LAB_ARENAS } from './combatLabSetups.js';
import { NEW_GAME_STARTERS } from './newGameDefaults.js';
import { SWARM_LADDER_ARENA_ORDER, swarmArcadeSeedFor, swarmRoomFor } from './swarmLadder.js';
import { SWARM_QUICK_START } from './swarmQuickStart.js';
import { normalizeSwarmStake, SWARM_DEFAULT_STAKE_ID } from './swarmStakes.js';
import { SWARM_PILOT_LOOKS } from './swarmPilotLooks.js';
import STORAGE_KEYS from '../save/storageKeys.json' with { type: 'json' };
import { readPageProfileItem } from '../save/store/saveFileStore.js';

/** The door's remembered picks; the title warm and the door must read the same keys. */
export const SWARM_DOOR_PICK_KEY = STORAGE_KEYS.pageKeys.swarmDoorPick;
export const SWARM_LAST_STAKE_KEY = STORAGE_KEYS.pageKeys.swarmLastStake;

function readStorage(key) {
  return readPageProfileItem(key);
}

function readJson(key) {
  const raw = readStorage(key);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch (_) { return null; }
}

/** Only the Rig and HUD read this cosmetic preference. Never add it to a run request. */
export function rememberedSwarmPilot(pick = readJson(SWARM_DOOR_PICK_KEY)) {
  return SWARM_PILOT_LOOKS.find(look => look.id === pick?.pilotId) || null;
}

/**
 * The room the door remembers, or null when the pick is absent or names no Swarm room. A pick
 * remembered from a retired law-only room reads as the Foundry, the room that took its place.
 */
export function rememberedSwarmArenaId(pick = readJson(SWARM_DOOR_PICK_KEY)) {
  const arenaId = pick && typeof pick.arenaId === 'string' ? swarmRoomFor(pick.arenaId) : null;
  return arenaId && SWARM_LADDER_ARENA_ORDER.includes(arenaId) ? arenaId : null;
}

/** The door's own ship rule: the remembered hull when it is one of its three starters, else the first. */
function doorSwarmHullId(pick = readJson(SWARM_DOOR_PICK_KEY)) {
  const remembered = NEW_GAME_STARTERS.find((starter) => starter.shipId === pick?.hullId);
  return (remembered || NEW_GAME_STARTERS[0]).shipId;
}

/** The stake the door last flew, or null before a first stake was chosen. */
export function storedSwarmStakeId() {
  const stored = readStorage(SWARM_LAST_STAKE_KEY);
  return typeof stored === 'string' && stored ? normalizeSwarmStake(stored) : null;
}

/** The stake the ordinary Swarm door last flew, or the standard House Rules stake on a first visit. */
export function rememberedSwarmStakeId() {
  return storedSwarmStakeId() || SWARM_DEFAULT_STAKE_ID;
}

/**
 * The round the door's next Swarm launch would play: its room, sector, authored seed and
 * stake. `deterministic` is true only when the room carries an authored ladder seed — a side
 * room rolls a fresh seed at launch, so a menu cannot name its cast. Options exist for tests
 * and for a caller that already knows a pick; production reads the remembered door.
 * `hullId` names the ship files to load with the cast and nothing else: a ship built from it on
 * the title would not carry the fittings of the launch's ship.
 */
export function doorSwarmRoundForecast({ arenaId = null, stakeId = null } = {}) {
  const arena = arenaId || rememberedSwarmArenaId() || SWARM_QUICK_START.arenaId;
  const row = COMBAT_LAB_ARENAS.find((entry) => entry.id === arena) || null;
  const seed = swarmArcadeSeedFor(arena);
  const deterministic = Number.isInteger(seed) && seed >= 0;
  return {
    arenaId: arena,
    sectorId: row && typeof row.sectorId === 'string' ? row.sectorId : null,
    seed: deterministic ? seed >>> 0 : null,
    stakeId: normalizeSwarmStake(stakeId || rememberedSwarmStakeId()),
    deterministic,
    hullId: doorSwarmHullId(),
  };
}

/**
 * The run envelope the forecast's launch will begin, built over the current envelope so every
 * field the planner ignores still has the shape it expects. The planner reads only the ruleset,
 * seed, arena, wave, build summary, mutators and stake/threat wager; a fresh door launch carries
 * no draft modifiers, no weekly mutator and no threat wager, so those are the empty forms. A
 * room with no authored seed returns null: the launch rolls a fresh one and no menu can match it.
 */
export function doorSwarmPreviewRun(baseRun = null, forecast = doorSwarmRoundForecast()) {
  if (!forecast || forecast.deterministic !== true || !Number.isInteger(forecast.seed)
      || typeof forecast.arenaId !== 'string' || !forecast.arenaId) return null;
  const base = baseRun && typeof baseRun === 'object' ? baseRun : {};
  return {
    ...base,
    kind: 'survival',
    ruleset: 'swarm',
    seed: forecast.seed >>> 0,
    arenaId: forecast.arenaId,
    phase: 'draft',
    retireToken: null,
    wave: 0,
    block: 0,
    act: 0,
    wavePlanId: null,
    threatBudget: 0,
    spawnedThreat: 0,
    resolvedThreat: 0,
    credits: 0,
    xp: 0,
    level: 1,
    score: 0,
    modifiers: [],
    draftHistory: [],
    shopHistory: [],
    arenaMutators: [],
    buildCode: null,
    result: null,
    practice: false,
    telemetry: { swarmStake: normalizeSwarmStake(forecast.stakeId) },
  };
}
