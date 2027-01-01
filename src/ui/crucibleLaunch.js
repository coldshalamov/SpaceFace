// Crucible launch route (PQ-133 / CRU-018).
//
// A Crucible run starts on the ORDINARY New Game path: buildSandboxLaunchConfig produces a normal
// launch config carrying a validated survivalSetup, requestSandboxGame stages it and emits game:new,
// and main.js's real startNewGame does the reset, ship construction and scene bootstrap. There is no
// second bootstrap, no alternate registry, and no Crucible-only physics.
//
// It also remembers the setup the current run launched with, so "run it again, same seed" replays
// the run as it BEGAN — before any drafted weapon changed the loadout.

import { validateCombatLabSetup } from '../contracts/combatLabSetupSchema.js';
import { COMBAT_LAB_STARTER_PACKAGES, COMBAT_LAB_ARENAS } from '../data/combatLabSetups.js';
import { normalizeSwarmStake, SWARM_DEFAULT_STAKE_ID } from '../data/swarmStakes.js';
import { swarmOpeningGuns } from '../data/survivalDraft.js';
import { normalizeThreatIds } from '../data/swarmThreats.js';
import { SWARM_CROSSOVER_CATALOG, swarmCrossoverEarned, saucerRevealed, saucerFlightAvailable } from '../data/swarmCrossover.js';
import { SHIPS, SHIP_BY_ID } from '../data/ships.js';
import { buildSlotList } from '../data/rigShelves.js';
import { applyWeaponsColdLoadout } from '../systems/survivalMutators.js';
import { buildSandboxLaunchConfig, requestSandboxGame } from './sandbox/sandboxSetup.js';
import { newPilotRunOf } from '../data/swarmFeelProfile.js';
import { SWARM_RULESET } from '../data/swarmMode.js';
import { NEW_GAME_STARTERS } from '../data/newGameDefaults.js';
import { FOUNDRY_BUILT_THROUGH_STAGE } from '../data/foundryStages.js';
import { SF_DEV } from '../core/devMode.js';
import { isLuckSeed } from '../core/runState.js';
import { decodeSwarmCourse } from '../data/swarmQuickStart.js';
import { dailySeedForDateKey, isUtcDateKey, loadCrucibleMeta, saveCrucibleMeta, normalizeBestLine, openingChallengeMutators, roundProgress, swarmResumeFor } from '../systems/survivalRecords.js';
import { BLOCK_RULESET } from '../systems/survivalRun.js';
import { CRUCIBLE_WEEKLY_ROTATION, POWERED_CONVEYOR_RULESET } from '../data/survivalMutators.js';
import { swarmArcadeSeedFor, swarmRoomFor } from '../data/swarmLadder.js';
import {
  rememberedSwarmArenaId, rememberedSwarmStakeId, storedSwarmStakeId, SWARM_DOOR_PICK_KEY, SWARM_LAST_STAKE_KEY,
  rememberedSwarmPilot,
} from '../data/swarmDoorRound.js';
import { readPageProfileItem, writePageProfileItem } from '../save/store/saveFileStore.js';

/**
 * The door's default room — where a run lands when nothing else was picked. The door row
 * itself (the Foundry plus the two authored space levels) lives in screens/crucible.js,
 * derived from SPACE_LEVEL_ARENA_IDS rather than retyped here.
 */
export const CRUCIBLE_ARENA_ID = 'helios_core';

/**
 * WHAT THE CRUCIBLE BUTTON PLAYS.
 *
 * Swarm is the one course: clear a finite pack, spend or save, then launch the next
 * round. It has no last round. `block` (PQ-133.04 R4) is the bounded public ten-wave
 * Foundry block ending in victory — the same authored template recipes the opening
 * rounds play, with an ending.
 */
export const CRUCIBLE_DEFAULT_RULESET = SWARM_RULESET;
// The fresh Crucible route teaches shove physics immediately; benchmark package IDs stay stable.
export const CRUCIBLE_DEFAULT_STARTER_ID = 'ricochet_runner';
export function crucibleStarterIdForSetup(setup) {
  const loadout = Array.isArray(setup?.loadout) ? setup.loadout : [];
  const match = COMBAT_LAB_STARTER_PACKAGES.find(entry => entry.hullId === setup?.hullId
    && entry.loadout.length === loadout.length
    && entry.loadout.every(slot => loadout.some(actual => actual?.slotIndex === slot.slotIndex && actual?.defId === slot.defId)));
  if (match) return match.id;
  // A bare-hull launch has no package: its starter id names the hull itself, so the door and a
  // share code re-derive the same launch instead of falling back to an authored kit.
  if (typeof setup?.hullId === 'string' && SHIP_BY_ID.has(setup.hullId)) {
    return `hull:${setup.hullId}`;
  }
  return CRUCIBLE_DEFAULT_STARTER_ID;
}
// 'scored' (the folded Gauntlet) is deliberately absent: any saved or coded 'scored'
// normalizes to Swarm at the reader below, so an old last-ruleset load plays the one course.
export const CRUCIBLE_RULESETS = Object.freeze([SWARM_RULESET, BLOCK_RULESET, POWERED_CONVEYOR_RULESET]);

export function normalizeCrucibleRuleset(ruleset) {
  return CRUCIBLE_RULESETS.includes(ruleset) ? ruleset : CRUCIBLE_DEFAULT_RULESET;
}

export function crucibleChallengeMutators(ids) {
  return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && id).slice(0, 16) : [];
}

export const CRUCIBLE_SEED_MIN = 1;
export const CRUCIBLE_SEED_MAX = 0xffffffff;

let lastSetup = null;

/** Build (and validate) a Crucible setup from a starter package id and a seed. */
export function crucibleSetupFor({
  starterId, seed, arenaId = CRUCIBLE_ARENA_ID, ruleset = CRUCIBLE_DEFAULT_RULESET, swarmStake = null,
  startWave = 1, swarmThreats = null,
} = {}) {
  const starter = COMBAT_LAB_STARTER_PACKAGES.find((entry) => entry.id === starterId)
    || COMBAT_LAB_STARTER_PACKAGES.find(entry => entry.id === CRUCIBLE_DEFAULT_STARTER_ID);
  if (!starter) return { ok: false, issues: [{ path: 'starterId', message: 'Default Swarm starter is missing' }] };
  const result = validateCombatLabSetup({
    schema: 'spaceface.combatLabSetup.v1',
    hullId: starter.hullId,
    loadout: starter.loadout.map((entry) => ({ slotIndex: entry.slotIndex, defId: entry.defId })),
    // Survival ignores enemyPackageId — the wave owner decides what spawns — but the shared
    // schema requires a legal value.
    enemyPackageId: 'wasp_flight',
    // A retired law-only room (fh2-x-swarm-rooms-cut) launches the Foundry that replaced it.
    arenaId: ruleset === POWERED_CONVEYOR_RULESET ? CRUCIBLE_ARENA_ID : swarmRoomFor(arenaId),
    seed: normalizeSeed(seed),
    // SWARM-04: the checkpoint's entry wave. Only a swarm launch reads it; the arc, block
    // and circuit always open at their authored first wave, so it is carried as schema.
    wave: Number.isInteger(startWave) && startWave > 1 ? startWave : 1,
  });
  // The ruleset is not part of the closed setup schema, so it travels alongside the validated
  // value where the launch config can pick it up. The stake rides the same way — requestCrucibleRun
  // reads setup.swarmStake and feeds the swarm's purse/pressure contract.
  if (result && result.ok && result.value) {
    result.ruleset = normalizeCrucibleRuleset(ruleset);
    if (result.ruleset === SWARM_RULESET && typeof swarmStake === 'string' && swarmStake) {
      result.value.swarmStake = normalizeSwarmStake(swarmStake);
    }
    // SWARM-06: the Threat wager rides beside the setup exactly like the stake — never inside
    // the closed schema. An empty pick stays absent, so a no-wager launch writes nothing.
    const threats = normalizeThreatIds(swarmThreats);
    if (result.ruleset === SWARM_RULESET && threats.length) {
      result.value.swarmThreats = threats;
    }
  }
  return result;
}

/**
 * A saved fit is slot-exact. Bare Swarm hulls receive their starting gun at preparation.
 */
export function crucibleHullSetupFor({
  hullId, seed, arenaId = CRUCIBLE_ARENA_ID, ruleset = CRUCIBLE_DEFAULT_RULESET, swarmStake = null,
  startWave = 1, swarmThreats = null, loadout = null,
} = {}) {
  const shipDef = SHIP_BY_ID.get(hullId);
  if (!shipDef) return { ok: false, issues: [{ path: 'hullId', message: 'Unknown hull' }] };
  // SAVE-AND-SOAK-1 Part B: a resume rebuild names its fittings — the slot list the
  // interrupted run flew — where a bare-hull launch stays empty on purpose.
  const fitting = Array.isArray(loadout)
    ? loadout
      .filter((entry) => entry && Number.isInteger(entry.slotIndex) && typeof entry.defId === 'string')
      .map((entry) => ({ slotIndex: entry.slotIndex, defId: entry.defId }))
    : [];
  const result = validateCombatLabSetup({
    schema: 'spaceface.combatLabSetup.v1',
    hullId,
    loadout: fitting,
    enemyPackageId: 'wasp_flight',
    arenaId: ruleset === POWERED_CONVEYOR_RULESET ? CRUCIBLE_ARENA_ID : swarmRoomFor(arenaId),
    seed: normalizeSeed(seed),
    wave: Number.isInteger(startWave) && startWave > 1 ? startWave : 1,
  });
  if (result && result.ok && result.value) {
    result.ruleset = normalizeCrucibleRuleset(ruleset);
    if (result.ruleset === SWARM_RULESET && typeof swarmStake === 'string' && swarmStake) {
      result.value.swarmStake = normalizeSwarmStake(swarmStake);
    }
    const threats = normalizeThreatIds(swarmThreats);
    if (result.ruleset === SWARM_RULESET && threats.length) {
      result.value.swarmThreats = threats;
    }
  }
  return result;
}

/** The door's display names, so `?swarmArena=` accepts what the arena row shows.
 *  FIRST-PICTURE-1: one name everywhere — the default room is "Madame Kiln's
 *  Foundry" (title + loading + catalog). The old setup wording stays as a
 *  link alias below. */
const SWARM_ARENA_DOOR_NAMES = Object.freeze({
  helios_core: 'Madame Kiln’s Foundry',
  lagrange_crucible: 'Lagrange Rift',
  cryo_drift: 'Cryo Graveyard',
});

function arenaNameKey(name) {
  return typeof name === 'string' ? name.toLowerCase().replace(/[^a-z0-9]+/g, '') : '';
}

/** Legacy link aliases for the default room: the old setup wording and the
 *  retired catalog label still resolve, so shared links keep working. */
const SWARM_ARENA_LEGACY_ALIASES = Object.freeze({
  helios_core: Object.freeze(['Ricochet Foundry', 'Helios Core']),
  lagrange_crucible: Object.freeze(['Lagrange Arena']),
  cryo_drift: Object.freeze(['Cryo Drift']),
});

/**
 * Resolve a `?swarmArena=` value to an arena id: the id itself, the catalog label, or the
 * door's display name, compared case- and punctuation-insensitively. Null when nothing
 * matches — the caller falls back to the door's default arena.
 */
export function crucibleArenaIdForName(name) {
  const key = arenaNameKey(name);
  if (!key) return null;
  const match = COMBAT_LAB_ARENAS.find((arena) => arenaNameKey(arena.id) === key
    || arenaNameKey(arena.label) === key
    || arenaNameKey(SWARM_ARENA_DOOR_NAMES[arena.id]) === key
    || (SWARM_ARENA_LEGACY_ALIASES[arena.id] || []).some((alias) => arenaNameKey(alias) === key));
  return match ? match.id : null;
}

// The authored rack is constant. Reveal and ownership always come from the
// caller's current pilot, including the last check when Launch is pressed.
let hullRack;
export function crucibleHullChoices(profile = loadCrucibleMeta(), hullId = null) {
  hullRack ??= SHIPS.map(ship => {
    const swarmEarned = typeof ship.swarmEarned === 'string' && ship.swarmEarned || null;
    const unlock = swarmEarned && SWARM_CROSSOVER_CATALOG.find(entry => entry.id === swarmEarned);
    return {
      id: `hull:${ship.id}`,
      hullId: ship.id,
      name: ship.name,
      tier: Number.isInteger(ship.tier) ? ship.tier : 0,
      slotCount: buildSlotList(ship).length,
      swarmEarned,
      earned: !swarmEarned,
      earnText: unlock?.blurb || null,
    };
  }).sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name));
  const choices = [];
  for (const row of hullRack) {
    if (hullId != null && row.hullId !== hullId) continue;
    if (row.hullId === 'ship_saucer' && !saucerRevealed(profile?.crossover)) continue;
    choices.push({ ...row, earned: row.earned || !!profile?.crossover?.earned?.[row.swarmEarned] });
  }
  return choices;
}

/** A fresh UI seed. Simulation determinism starts after this value is chosen. */
export function freshSeed() {
  const now = Date.now() >>> 0;
  const seed = normalizeSeed((now ^ (now >>> 13) ^ 0x9e3779b9) >>> 0);
  // The generated zero is outside the launch contract; explicit input still validates unchanged.
  return seed || CRUCIBLE_SEED_MIN;
}

let luckCalls = 0;
/** Luck for one new try: which cards, drops and crates it deals. Two calls at once still differ. */
export function freshLuckSeed() {
  luckCalls += 1;
  return ((freshSeed() + Math.imul(luckCalls, 0x9e3779b9)) >>> 0) || 1;
}

export function normalizeSeed(seed) {
  if (typeof seed === 'string') {
    const trimmed = seed.trim();
    if (!/^-?\d+$/.test(trimmed)) return NaN;
    seed = Number(trimmed);
  }
  if (!Number.isFinite(seed)) return NaN;
  return Number.isInteger(seed) ? seed : Math.trunc(seed);
}

/**
 * How many stages of the Foundry's staged level this launch asks for: the built number, or in a dev build
 * `?foundryStages=N` (0 to 14) in the address. runSession decides whether the run may have them.
 */
export function foundryStagesForLaunch(search = globalThis.location?.search) {
  if (SF_DEV) {
    const asked = new URLSearchParams(search || '').get('foundryStages');
    if (/^\d+$/.test(asked ?? '')) return Number(asked);
  }
  return FOUNDRY_BUILT_THROUGH_STAGE;
}

/** The ordinary launch config, with the Crucible setup and its ruleset riding along. */
export function crucibleLaunchConfig(setup, ruleset = CRUCIBLE_DEFAULT_RULESET, extras = {}) {
  return buildSandboxLaunchConfig({}, {
    survivalSetup: setup,
    survivalRuleset: normalizeCrucibleRuleset(ruleset),
    swarmStake: typeof extras.swarmStake === 'string' ? extras.swarmStake : undefined,
    swarmThreats: Array.isArray(extras.swarmThreats) ? extras.swarmThreats : undefined,
    swarmTerms: extras.swarmTerms,
    luckSeed: extras.luckSeed,
    openingLesson: extras.openingLesson === true,
    practice: extras.practice === true,
    saucerFlight: extras.saucerFlight === true,
    dailyDateKey: extras.dailyDateKey,
    weeklyMutatorId: extras.weeklyMutatorId,
    challengeMutators: extras.challengeMutators,
    challengeRuleset: extras.challengeRuleset,
    ghostHash: extras.ghostHash,
    zeroScrapOpening: extras.zeroScrapOpening,
    pastedCode: extras.pastedCode === true,
    foundryStages: extras.foundryStages,
    swarmResume: extras.swarmResume && typeof extras.swarmResume === 'object'
      ? extras.swarmResume
      : undefined,
  });
}

/** Whether the Crucible door may offer its optional ordinary-Swarm opening lesson. */
export function canChooseSwarmOpeningLesson({
  ruleset = SWARM_RULESET, daily = false, weekly = false, raceGhost = false,
  pendingShare = null, practiceQueued = false,
} = {}) {
  return ruleset === SWARM_RULESET && daily !== true && weekly !== true
    && raceGhost !== true && pendingShare == null && practiceQueued !== true;
}

/**
 * Launch a run. Remembers the setup so the results screen can replay this exact seed, then goes
 * through the real New Game request.
 */
export function requestCrucibleRun(bus, setup, ruleset = CRUCIBLE_DEFAULT_RULESET) {
  const candidate = setup && setup.value ? setup.value : setup;
  if (!candidate || candidate.ok === false) return false;
  // Validation and native launch must use the same unwrapped setup. Passing a
  // successful setup result must not send its { ok, value } envelope to boot.
  setup = candidate;
  if (!Number.isInteger(candidate.seed) || candidate.seed < CRUCIBLE_SEED_MIN || candidate.seed > CRUCIBLE_SEED_MAX) {
    return false;
  }
  // 'boss_circuit' is deleted (FND-PLAY-BETWEEN-RUNS): normalizeCrucibleRuleset folds any
  // remembered or coded pick of it onto the default Swarm course above.
  const requested = normalizeCrucibleRuleset(ruleset);
  const resolved = requested;
  if (setup.saucerFlight === true) {
    if (!saucerFlightAvailable(loadCrucibleMeta())) return false;
    const trial = crucibleHullSetupFor({ hullId: 'ship_saucer', seed: setup.seed });
    if (!trial.ok) return false;
    requestSandboxGame(bus, crucibleLaunchConfig(trial.value, SWARM_RULESET, {
      practice: true, saucerFlight: true,
    }));
    return true;
  }
  const dailyDateKey = typeof setup.dailyDateKey === 'string' && setup.dailyDateKey
    ? setup.dailyDateKey
    : null;
  const weeklyMutatorId = typeof setup.weeklyMutatorId === 'string' && setup.weeklyMutatorId
    ? setup.weeklyMutatorId
    : null;
  const challengeMutators = crucibleChallengeMutators(setup.challengeMutators);
  // A shared challenge cannot re-enable the deleted boss circuit when survivalRun consumes it.
  const challengeRuleset = setup.challengeRuleset === 'boss_circuit'
    ? resolved
    : (typeof setup.challengeRuleset === 'string' ? setup.challengeRuleset : null);
  const ghostHash = Number.isInteger(setup.ghostHash)
    ? (setup.ghostHash >>> 0)
    : (typeof setup.ghostHash === 'string' && /^\d+$/.test(setup.ghostHash)
      ? Number(setup.ghostHash) >>> 0
      : null);
  const launchSetup = { ...setup };
  delete launchSetup.openingLesson;
  delete launchSetup.practice;
  delete launchSetup.dailyDateKey;
  delete launchSetup.weeklyMutatorId;
  delete launchSetup.challengeMutators;
  delete launchSetup.challengeRuleset;
  delete launchSetup.ghostHash;
  delete launchSetup.swarmStake;
  delete launchSetup.swarmThreats;
  delete launchSetup.swarmTerms;
  delete launchSetup.luckSeed;
  delete launchSetup.zeroScrapOpening;
  delete launchSetup.resume;
  delete launchSetup.pastedCode;
  // The stake travels beside the setup like the ruleset — never inside the closed schema.
  const swarmStake = typeof setup.swarmStake === 'string' ? normalizeSwarmStake(setup.swarmStake) : null;
  const swarmThreats = normalizeThreatIds(setup.swarmThreats);
  // Kiln's dare, when the pilot took one off the slip. A retry keeps it.
  const swarmTerms = typeof setup.swarmTerms?.dare === 'string' ? { dare: setup.swarmTerms.dare } : undefined;
  const luckSeed = isLuckSeed(setup.luckSeed) ? setup.luckSeed : undefined;
  if (weeklyMutatorId === 'weapons_cold') {
    launchSetup.loadout = applyWeaponsColdLoadout(launchSetup.loadout);
  }
  const practice = setup.practice === true;
  const zeroScrapOpening = resolved === SWARM_RULESET && setup.zeroScrapOpening === true;
  const openingLesson = resolved === SWARM_RULESET && setup.openingLesson === true && !practice
    && !dailyDateKey && !weeklyMutatorId && !challengeMutators.length && ghostHash == null;
  // Resume needs the saved wave and fitted purchases exactly once. Remember the door's
  // opening kit for Again, even when the result has not yet reached the page.
  const swarmResume = resolved === SWARM_RULESET && setup.resume && typeof setup.resume === 'object'
    ? setup.resume : undefined;
  const opening = swarmResume ? retryOpeningForResume(launchSetup, swarmResume) : launchSetup;
  if (!opening) return false;
  lastSetup = {
    ...opening,
    ruleset: resolved,
    loadout: (opening.loadout || []).map((entry) => ({ ...entry })),
    ...(openingLesson ? { openingLesson: true } : {}),
    ...(practice || swarmResume?.practice === true ? { practice: true } : {}),
  };
  if (dailyDateKey) lastSetup.dailyDateKey = dailyDateKey;
  if (weeklyMutatorId) lastSetup.weeklyMutatorId = weeklyMutatorId;
  if (Array.isArray(setup.challengeMutators)) lastSetup.challengeMutators = challengeMutators;
  if (challengeRuleset) lastSetup.challengeRuleset = challengeRuleset;
  if (ghostHash != null) lastSetup.ghostHash = ghostHash;
  const pastedCode = setup.pastedCode === true || opening.pastedCode === true;
  if (pastedCode) lastSetup.pastedCode = true;
  if (swarmStake) lastSetup.swarmStake = swarmStake;
  // The wager is part of what a retry replays — a threat-less retry of a wagered run would
  // silently fly an easier room under the same result.
  if (swarmThreats.length) lastSetup.swarmThreats = swarmThreats.slice();
  if (swarmTerms) lastSetup.swarmTerms = swarmTerms;
  if (luckSeed) lastSetup.luckSeed = luckSeed;
  if (zeroScrapOpening) lastSetup.zeroScrapOpening = true;
  // Training is an explicit choice on the Crucible door. A new profile must meet the ordinary
  // opening horde immediately; history is not consent to replace that encounter with a lesson.
  const config = crucibleLaunchConfig(launchSetup, resolved, {
    openingLesson,
    practice,
    dailyDateKey,
    weeklyMutatorId,
    challengeMutators: Array.isArray(setup.challengeMutators) ? challengeMutators : undefined,
    challengeRuleset,
    ghostHash,
    swarmStake,
    swarmThreats: swarmThreats.length ? swarmThreats : undefined,
    swarmTerms,
    luckSeed,
    zeroScrapOpening,
    pastedCode,
    foundryStages: foundryStagesForLaunch(),
    // SAVE-AND-SOAK-1 Part B: the door's Resume word sends the interrupted run's record —
    // it rides beside the setup like the stake and lands on run:beginRequested.
    swarmResume,
  });
  requestSandboxGame(bus, config);
  bumpRunsStarted();
  return true;
}

/**
 * Whether the Swarm door is meeting this pilot for the first time: no run has been finished. It
 * counts finished runs, never launches (`runsStarted` is not read), so a pilot whose first launch
 * crashed still gets the simple door.
 */
export function swarmDoorIsFirst(profile) {
  const lifetime = profile?.records?.lifetime;
  const history = profile?.history;
  return !lifetime?.runs && !lifetime?.deepestWave && !(Array.isArray(history) && history.length);
}

/** Runs this profile has launched (`crucible_meta.runsStarted`; 0 = a truly fresh pilot). */
export function swarmRunsStarted(profile = null) {
  let meta = profile;
  if (!meta) { try { meta = loadCrucibleMeta(); } catch { meta = null; } }
  if (!meta) return 0;
  const started = Number.isInteger(meta.runsStarted) && meta.runsStarted > 0 ? meta.runsStarted : 0;
  // The sim worker settles a run against its own boot-time copy of the profile and writes that copy
  // back, which can reset the counter to 0. The records it keeps itself survive the relay: a settled
  // run or a history row means this pilot has launched before.
  const settled = meta.records && meta.records.lifetime && Number.isInteger(meta.records.lifetime.runs) && meta.records.lifetime.runs > 0
    ? meta.records.lifetime.runs : 0;
  const played = Array.isArray(meta.history) && meta.history.length ? 1 : 0;
  return Math.max(started, settled, played);
}

/**
 * Which of a pilot's first real runs the next Swarm launch is (1 to NEW_PILOT_RUNS), or 0 once they are
 * spent. A real run is a settled one that reached round 2 outside practice, so a crash, a quit in
 * round 1 or a restart does not use one up. Launches are not counted (swarmRunsStarted does that).
 */
export function newPilotRunNumber(profile) {
  const history = Array.isArray(profile?.history) ? profile.history : [];
  const real = history.filter((row) => row?.recordRules?.mode !== 'practice'
    && roundProgress(row ?? {}).highestRoundEntered >= 2).length;
  if (!real) {
    // An old pilot whose history no longer shows it is not new: the lifetime records still do.
    const lifetime = profile?.records?.lifetime;
    if (lifetime?.deepestWave >= 2 || (lifetime?.runs > 0 && !history.length)) return 0;
  }
  return newPilotRunOf(real + 1);
}

/** One launched run, counted once, on the launch itself. Best-effort: a full disk never blocks a run. */
function bumpRunsStarted() {
  try {
    const meta = loadCrucibleMeta();
    meta.runsStarted = swarmRunsStarted(meta) + 1;
    saveCrucibleMeta(meta);
  } catch { /* the counter is optional */ }
}

// The current fit may contain purchases or may have lost the original free gun.
// Older slots without a starter receipt use the same compatible gun as the door.
function retryOpeningForResume({ seed, hullId, arenaId }, { run }) {
  const starter = Array.isArray(run?.modifiers) && run.modifiers.find(m => m?.startingEquipment);
  const facts = run?.telemetry;
  const opening = swarmPlaySetup({ seed, hullId, arenaId, gunDefId: starter?.defId, stake: facts?.swarmStake });
  if (!opening) return null;
  const threats = normalizeThreatIds(facts?.threats);
  if (threats.length) opening.swarmThreats = threats;
  const dare = facts?.swarmTerms?.dare;
  if (typeof dare === 'string') opening.swarmTerms = { dare };
  if (isUtcDateKey(facts?.dailyDateKey) && dailySeedForDateKey(facts.dailyDateKey) === seed) {
    opening.dailyDateKey = facts.dailyDateKey;
  }
  if (Number.isInteger(facts?.ghostHash)) opening.ghostHash = facts.ghostHash;
  if (facts?.plainShip === true) opening.pastedCode = true;
  const mutators = crucibleChallengeMutators(openingChallengeMutators(run));
  if (mutators.length) opening.challengeMutators = mutators;
  const weekly = mutators.find(id => CRUCIBLE_WEEKLY_ROTATION.includes(id));
  if (weekly) opening.weeklyMutatorId = weekly;
  return opening;
}

/** Launch setup for the round named by the live Swarm checkpoint. */
export function swarmResumeSetup(resume) {
  if (!resume) return null;
  const setup = crucibleHullSetupFor({
    hullId: resume.ship.defId,
    loadout: resume.ship.loadout,
    seed: resume.seed,
    arenaId: resume.arenaId || CRUCIBLE_ARENA_ID,
    ruleset: SWARM_RULESET,
    startWave: resume.wave,
  });
  return setup.ok && setup.value ? { ...setup.value, resume } : null;
}

/**
 * The saved copy of one particular run, or null. A ladder room gives every run the same seed, so the
 * run's own number decides. A copy saved before runs had numbers is known by its seed alone.
 */
export function savedSwarmRunFor(seed, purse) {
  if (!Number.isInteger(purse)) return null;
  let saved = null;
  try { saved = swarmResumeFor(loadCrucibleMeta()); } catch { return null; }
  return saved && saved.seed === seed && (saved.run.telemetry.swarmPurse ?? purse) === purse ? saved : null;
}

/**
 * PQ-146 Best Line practice: map a stored causal line back to the run it was earned on. Same
 * seed, the recorded ruleset's underlying mode ('practice' lines relaunch under their parent
 * ruleset — the practice flag rides separately), and the recorded arena when it still exists.
 * Returns null for a line that cannot name its seed — never a guessed launch.
 */
export function practiceLaunchFor(line) {
  const normalized = normalizeBestLine(line);
  if (!normalized || !Number.isInteger(normalized.seed)) return null;
  const rules = normalized.recordRules && typeof normalized.recordRules === 'object'
    ? normalized.recordRules : {};
  // PQ-133.04 R4: a best line earned on the bounded block relaunches as the same block, so
  // practicing a line never changes the run shape it was earned on. Every other mode is the
  // one Swarm course — a stored 'scored' (Gauntlet) line folds to Swarm.
  const ruleset = rules.mode === BLOCK_RULESET ? BLOCK_RULESET : SWARM_RULESET;
  return {
    seed: normalized.seed,
    ruleset,
    // A line filed in a retired law-only room is practiced in the Foundry that replaced it.
    arenaId: typeof rules.arenaId === 'string' && rules.arenaId ? swarmRoomFor(rules.arenaId) : null,
  };
}

/**
 * THE SWARM DOOR'S STARTING GUN (04_SWARM.md §5, §7). A Swarm run starts at zero Scrap with the
 * chosen hull and one free compatible opening gun. These are the three every hull is offered, in
 * the order the door shows them, each with the one line that says what it does to a ship.
 */
export { SWARM_OPENING_GUN_LINES } from '../data/rigShelves.js';
// An unpicked setup should fly what the fresh door shows. Hornet is earned later.
export const SWARM_DEFAULT_HULL_ID = NEW_GAME_STARTERS[0].shipId;
export const SWARM_DEFAULT_GUN_ID = 'wpn_autocannon_s';

export { swarmOpeningGuns };

const DOOR_PICK_KEY = SWARM_DOOR_PICK_KEY;
/**
 * The door's remembered picks — arena, hull and the starting gun per hull — persisted across
 * sessions like the stake. Every read is guarded: an unknown arena, hull or gun falls back to the
 * shipped default rather than launching something that does not exist.
 */
export function lastSwarmDoorPick() {
  let raw = null;
  try { raw = JSON.parse(readPageProfileItem(DOOR_PICK_KEY) || 'null'); } catch { raw = null; }
  const pick = raw && typeof raw === 'object' ? raw : {};
  const arenaId = rememberedSwarmArenaId(pick);
  const hull = typeof pick.hullId === 'string' ? SHIP_BY_ID.get(pick.hullId) : null;
  const hullId = hull && (!hull.swarmEarned || swarmCrossoverEarned(hull.swarmEarned)) ? hull.id : null;
  const guns = pick.guns && typeof pick.guns === 'object' ? { ...pick.guns } : {};
  const pilot = rememberedSwarmPilot(pick);
  return pilot ? { arenaId, hullId, guns, pilotId: pilot.id } : { arenaId, hullId, guns };
}
export function rememberSwarmDoorPick({ arenaId = null, hullId = null, gunDefId = null, pilotId } = {}) {
  try {
    const prior = lastSwarmDoorPick();
    const next = { ...prior, arenaId: arenaId || prior.arenaId, hullId: hullId || prior.hullId };
    const pilot = pilotId && rememberedSwarmPilot({ pilotId });
    if (pilot) next.pilotId = pilot.id;
    if (hullId && gunDefId) next.guns[hullId] = gunDefId;
    writePageProfileItem(DOOR_PICK_KEY, JSON.stringify(next));
  } catch { /* optional */ }
}
/** The starting gun the door shows for a hull: the one last flown on it, else the default. */
export function swarmDoorGunFor(hullId, pick = lastSwarmDoorPick()) {
  return savedGun(swarmOpeningGuns(hullId), hullId, pick);
}
function savedGun(guns, hullId, pick) {
  const wanted = pick && pick.guns ? pick.guns[hullId] : null;
  const hull = SHIP_BY_ID.get(hullId);
  const stock = hull?.swarmGun || hull?.stockGuns?.[0];
  return guns.find((gun) => gun.defId === wanted) || guns.find((gun) => gun.defId === stock)
    || guns.find((gun) => gun.defId === SWARM_DEFAULT_GUN_ID)
    || guns[0] || null;
}

/**
 * Carry the door choice in the ordinary slot list. Again reuses that same list.
 */
export function swarmPlaySetup({
  seed = null, arenaId = null, hullId = null, gunDefId = null, stake = null,
} = {}) {
  const pick = lastSwarmDoorPick();
  const hull = hullId || pick.hullId || SWARM_DEFAULT_HULL_ID;
  const arena = arenaId || pick.arenaId || CRUCIBLE_ARENA_ID;
  // A ladder room plays its authored Course seed — the run that banks stars and opens rooms
  // (swarmLadder.isSwarmLadderRun). A side room with no Course gets a fresh seed.
  const seedFor = (room) => (Number.isInteger(seed) ? seed : (swarmArcadeSeedFor(room) ?? freshSeed()));
  const build = (room) => crucibleHullSetupFor({
    hullId: hull, seed: seedFor(room), arenaId: room, ruleset: SWARM_RULESET,
    swarmStake: stake || lastSwarmStakeUsed() || SWARM_DEFAULT_STAKE_ID,
  });
  let setup = build(arena);
  if ((!setup || !setup.ok) && arena !== CRUCIBLE_ARENA_ID) setup = build(CRUCIBLE_ARENA_ID);
  if (!setup || !setup.ok || !setup.value) return null;
  const guns = swarmOpeningGuns(hull);
  const gun = guns.find((entry) => entry.defId === gunDefId) || savedGun(guns, hull, pick);
  return {
    ...setup.value,
    zeroScrapOpening: true,
    // A launch that names its seed (a recording, a bot, a shared course) keeps that seed's luck.
    ...(seed == null ? { luckSeed: freshLuckSeed() } : {}),
    loadout: gun ? [{ slotIndex: gun.slotIndex, defId: gun.defId }] : [],
  };
}

/** A course shares only the room and roll. Fit the local pilot's starting gear afresh.
 * Unlike a normal launch, a missing room must never silently fall back to the default. */
export function buildSwarmCourseRequest(code, { hullId, gunDefId, stake } = {}) {
  const course = decodeSwarmCourse(code);
  if (!course) return null;
  const setup = swarmPlaySetup({ ...course, hullId, gunDefId, stake });
  if (!setup || setup.seed !== course.seed || setup.arenaId !== course.arenaId) return null;
  return { setup: { ...setup, practice: true }, ruleset: SWARM_RULESET };
}

const LAST_STAKE_KEY = SWARM_LAST_STAKE_KEY;
/** The stake the player last flew, persisted across sessions; null for a first-timer. */
export function lastSwarmStakeUsed() {
  return storedSwarmStakeId();
}
export function rememberSwarmStake(stakeId) {
  try { if (stakeId) writePageProfileItem(LAST_STAKE_KEY, normalizeSwarmStake(stakeId)); } catch { /* optional */ }
}
/** First-timers start on House Rules, the standard stake; after that, the stake last used. */
export function defaultSwarmStakeId() { return rememberedSwarmStakeId(); }

/** The setup the live (or most recent) run launched with, or null before the first launch. */
export function lastCrucibleSetup() {
  if (!lastSetup) return null;
  const copy = { ...lastSetup, loadout: lastSetup.loadout.map((entry) => ({ ...entry })) };
  if (copy.challengeMutators) copy.challengeMutators = copy.challengeMutators.slice();
  return copy;
}

/** The ruleset the live (or most recent) run launched under. */
export function lastCrucibleRuleset() {
  return lastSetup ? normalizeCrucibleRuleset(lastSetup.ruleset) : CRUCIBLE_DEFAULT_RULESET;
}

/**
 * INF-010 — one explicit retry snapshot: the selected seed, kit (hull + loadout), arena and
 * ruleset as the run BEGAN, deep-copied so later mutation cannot silently change the challenge.
 * Carries no campaign possessions and no asset handles: the retry replays through the ordinary
 * New Game route, which reuses resident assets and performs a clean run reset. Null when no run
 * has launched yet (the results screen then returns to setup instead).
 */
export function buildCrucibleRetryRequest(setup = lastCrucibleSetup(), ruleset = lastCrucibleRuleset(), result = null) {
  if (!setup) return null;
  const resolvedRuleset = normalizeCrucibleRuleset(ruleset ?? setup.ruleset);
  const retrySetup = {
    ...setup,
    loadout: Array.isArray(setup.loadout) ? setup.loadout.map((entry) => ({ ...entry })) : [],
    ruleset: resolvedRuleset,
  };
  return { setup: retrySetup, ruleset: resolvedRuleset };
}

/** Test/lifecycle seam: forget the remembered setup. */
export function clearCrucibleSetup() {
  lastSetup = null;
}

/**
 * PLAY AGAIN, from Run Over: a fresh fight with the same ship and kit. An ordinary Swarm run draws
 * its seed exactly as the front's Launch does (the room's authored Course seed on the ladder, else a
 * fresh one), so a stranger gets a new fight, not a replay. A daily, weekly, ghost or practice run
 * is a fixed challenge, so its seed stays what it was. Same room, ruleset and opening kit, through
 * the ordinary New Game route; the debrief owns exactly one retry action.
 */
export function buildSwarmAgainRequest(result = null, setup = lastCrucibleSetup(), ruleset = lastCrucibleRuleset()) {
  const retry = buildCrucibleRetryRequest(setup, ruleset, result);
  if (!retry) return null;
  const s = retry.setup;
  const fixedChallenge = !!(s.dailyDateKey || s.weeklyMutatorId || s.practice || s.ghostHash != null);
  if (retry.ruleset === SWARM_RULESET && !fixedChallenge) {
    s.seed = normalizeSeed(swarmArcadeSeedFor(s.arenaId) ?? freshSeed());
    s.luckSeed = freshLuckSeed(); // the rounds are learned; what they deal is new every time
    delete s.pastedCode; // a new seed is the pilot's own run again
  }
  return { ...retry, sameSeed: null };
}

