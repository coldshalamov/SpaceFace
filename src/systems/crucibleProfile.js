// Persistent Swarm profile, migration and record comparison. The title page and achievement ledger
// read these definitions without loading run settlement, unlock evaluation or the wave planner.
// Missing and pre-v1 profiles start empty. Keep unknown fields from v2 and newer saves.

import { playerProfile } from '../save/store/playerProfile.js';
import { hash32 } from '../core/rng.js';
import { wallNowIso } from '../core/wallNow.js';
import STORAGE_KEYS from '../save/storageKeys.json' with { type: 'json' };
import { applyFirstHourDefaults, firstHourRowsFor } from '../data/firstHourProfileKeys.js';
import { normalizeMutators } from '../data/survivalMutators.js';
import { emptyHangar, migrateHangar } from '../data/swarmHangar.js';
import {
  emptySwarmLadder, isRetiredSwarmRoom, mergeSwarmLadder, migrateSwarmLadder, swarmRoomFor,
  swarmRulesetFor, SWARM_RETIRED_RULESET,
} from '../data/swarmLadder.js';
import { SWARM_WAVE_MAX } from '../data/swarmMode.js';
import { circuitRecordIdentity, liveCircuitRecordIdentity, normalizeCircuitState } from './survivalCircuitState.js';
import { SWARM_HULL_UNLOCKS } from '../data/survivalUnlocks.js';
import {
  emptyCrossover, migrateCrossover, registerCrossoverReader, recoverSaucerProgress,
} from '../data/swarmCrossover.js';
import { LINE_META_UNLOCK_BY_ID, registerLineMetaReader } from '../data/lineProgression.js';

// Used by the run owner, outside the public records API.
export {
  resetProfileStorage, nowIso, stableStringify, asHullId, asSeed, canonicalFrame, liveStorage,
  emptyLifetime, emptyDaily, migrateChallenges, emptyGhosts, migrateLineMeta, cloneJson, asObject,
  migrateProfile, pruneDailyByDate, pruneGhostsByHash, cabinetEligible, migrateCabinet, emptyRecord,
  shortField,
};

export const CRUCIBLE_META_FMT = 'spaceface-crucible-meta';
export const CRUCIBLE_META_SCHEMA_VERSION = 2;
export const CRUCIBLE_META_STORAGE_KEY = STORAGE_KEYS.crucibleMetaKey;
export const CRUCIBLE_HISTORY_LIMIT = 40;
export const CABINET_ENTRY_LIMIT = 40;
export const CRUCIBLE_DAILY_BOARD_CAP = 60;
export const CRUCIBLE_GHOST_LABEL = 'spaceface-crucible-ghost-v1';
export const CRUCIBLE_GHOST_RETAIN_CAP = 20;
export const CRUCIBLE_GHOST_VERSION = 1;
export const BEST_LINE_RETAIN_CAP = 5;
export const RECORD_RULE_FIELDS = Object.freeze(['mode', 'arenaId', 'balanceRevision', 'physicsRevision', 'scoringRevision', 'difficulty', 'loadoutRules', 'simulationAssistProfile', 'simulationSpeedAssist']);

const memoryStore = new Map();

let injectedStorage = null;
let injectedNow = null;

export function useCrucibleMetaStorage(storage) {
  injectedStorage = storage || null;
}

export function useCrucibleMetaClock(nowFn) {
  injectedNow = typeof nowFn === 'function' ? nowFn : null;
}

function resetProfileStorage() {
  memoryStore.clear();
  injectedStorage = null;
  injectedNow = null;
}

function nowIso() {
  if (injectedNow) return injectedNow();
  try {
    return wallNowIso();
  } catch {
    return '1970-01-01T00:00:00.000Z';
  }
}

export function isUtcDateKey(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function isUtcWeekKey(value) {
  return typeof value === 'string' && /^\d{4}-W\d{2}$/.test(value);
}

function quantize3(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return NaN;
  const q = Math.round(n * 1000) / 1000;
  return q === 0 ? 0 : q;
}

function stableStringify(value) {
  if (value === null) return 'null';
  const kind = typeof value;
  if (kind === 'number') {
    if (!Number.isFinite(value)) return 'null';
    return JSON.stringify(value === 0 ? 0 : value);
  }
  if (kind === 'string' || kind === 'boolean') return JSON.stringify(value);
  if (kind !== 'object') return 'null';
  if (Array.isArray(value)) {
    let out = '[';
    for (let i = 0; i < value.length; i += 1) {
      if (i) out += ',';
      out += stableStringify(value[i]);
    }
    return `${out}]`;
  }
  const keys = Object.keys(value).sort();
  let out = '{';
  let first = true;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    const child = value[key];
    if (child === undefined) continue;
    if (!first) out += ',';
    first = false;
    out += `${JSON.stringify(key)}:${stableStringify(child)}`;
  }
  return `${out}}`;
}

function asHullId(value) {
  return typeof value === 'string' && value ? value : 'ship_kestrel';
}

function asSeed(value) {
  return Number.isInteger(value) ? value >>> 0 : 0;
}

function canonicalFrame(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const t = Number.isInteger(raw.t) ? raw.t : (Number.isInteger(raw.tick) ? raw.tick : NaN);
  const x = quantize3(raw.x);
  const z = quantize3(raw.z);
  const r = quantize3(raw.r);
  if (!Number.isInteger(t) || !Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(r)) return null;
  return { r, t, x, z };
}

/** Canonical pose tape: v/seed/hullId/frames only, quantized, sorted keys, no extra fields. */
export function canonicalGhostTape(tape) {
  const src = tape && typeof tape === 'object' && !Array.isArray(tape) ? tape : {};
  const incoming = Array.isArray(src.frames) ? src.frames : [];
  // Recordings already arrive in tick order. Only imported or edited tapes
  // with repeated or reversed ticks need the last-frame-wins repair.
  const frames = [];
  let byTick = null;
  for (let i = 0; i < incoming.length; i++) {
    const frame = canonicalFrame(incoming[i]);
    if (!frame) continue;
    if (!byTick && (!frames.length || frame.t > frames[frames.length - 1].t)) {
      frames.push(frame);
      continue;
    }
    if (!byTick) {
      byTick = new Map();
      for (const previous of frames) byTick.set(previous.t, previous);
      frames.length = 0;
    }
    byTick.set(frame.t, frame);
  }
  if (byTick) {
    for (const frame of byTick.values()) frames.push(frame);
    frames.sort((a, b) => a.t - b.t);
  }
  return {
    frames,
    hullId: asHullId(src.hullId),
    seed: asSeed(src.seed),
    v: CRUCIBLE_GHOST_VERSION,
  };
}

export function canonicalGhostString(tape) {
  return stableStringify(canonicalGhostTape(tape));
}

/** uint32 of hash32('spaceface-crucible-ghost-v1', canonical). Two machines, same tape, same hash. */
export function ghostHash(tape) {
  return hash32(CRUCIBLE_GHOST_LABEL, canonicalGhostString(tape));
}

const memoryStorage = {
  getItem(key) {
    return memoryStore.has(key) ? memoryStore.get(key) : null;
  },
  setItem(key, value) {
    memoryStore.set(String(key), String(value));
  },
  removeItem(key) {
    memoryStore.delete(key);
  },
};

function liveStorage() {
  return injectedStorage || playerProfile() || memoryStorage;
}

function emptyLifetime() {
  return {
    runs: 0,
    victories: 0,
    defeats: 0,
    aborted: 0,
    deepestWave: 0,
    bestScore: 0,
    bestKills: 0,
    bestCombo: 0,
    bestBuild: null,
    bestWinTimeS: null,
  };
}

function emptyDaily() {
  return { byDate: {} };
}

function emptyChallenges() {
  return { daily: {}, weekly: {} };
}

function migrateChallenges(raw) {
  const out = emptyChallenges();
  const src = asObject(raw);
  if (!src) return out;
  const dailyIn = asObject(src.daily) ? src.daily : {};
  for (const key of Object.keys(dailyIn)) {
    const row = asObject(dailyIn[key]);
    const dateKey = isUtcDateKey(key) ? key : (row && isUtcDateKey(row.dateKey) ? row.dateKey : '');
    if (!dateKey || !row) continue;
    out.daily[dateKey] = {
      dateKey,
      wavesCleared: Number.isInteger(row.wavesCleared) && row.wavesCleared >= 0 ? row.wavesCleared : 0,
      bounty: Number.isInteger(row.bounty) && row.bounty >= 0 ? row.bounty : 0,
      at: typeof row.at === 'string' && row.at ? row.at : null,
    };
  }
  const weeklyIn = asObject(src.weekly) ? src.weekly : {};
  for (const key of Object.keys(weeklyIn)) {
    const row = asObject(weeklyIn[key]);
    const weekKey = isUtcWeekKey(key) ? key : (row && isUtcWeekKey(row.weekKey) ? row.weekKey : '');
    if (!weekKey || !row) continue;
    out.weekly[weekKey] = {
      weekKey,
      mutatorId: typeof row.mutatorId === 'string' ? row.mutatorId : null,
      wavesCleared: Number.isInteger(row.wavesCleared) && row.wavesCleared >= 0 ? row.wavesCleared : 0,
      bounty: Number.isInteger(row.bounty) && row.bounty >= 0 ? row.bounty : 0,
      at: typeof row.at === 'string' && row.at ? row.at : null,
    };
  }
  return out;
}

function emptyGhosts() {
  return { byHash: {}, lastHash: null };
}

export function emptyCrucibleProfile() {
  return applyFirstHourDefaults('crucible_meta', {
    schemaVersion: CRUCIBLE_META_SCHEMA_VERSION,
    unlocks: {},
    records: { byKey: {}, lifetime: emptyLifetime() },
    history: [],
    cabinet: { nextId: 1, entries: [] },
    daily: emptyDaily(),
    ghosts: emptyGhosts(),
    bestLines: [],
    hangar: emptyHangar(),
    // SWARM-04: the curated ladder — per-arena zones (stars + best chain), the deepest wave
    // seen, and the checkpoint a cleared zone boss unlocked. Empty until the first ladder run.
    ladder: emptySwarmLadder(),
    crossover: emptyCrossover(),
    // fh2-u-champion-bounties: Pit champions a settled run has honestly broken, keyed by
    // champion id — the record Adventure reads to post a champion bounty. Empty on old
    // saves (normalizeChampionsBroken defaults an absent field to {}).
    championsBroken: {},
    challenges: emptyChallenges(),
    // RC-CRUCIBLE-DOOR (row 481): the last death suffered OUTSIDE the door, kept so the
    // Crucible can offer a seeded drill of the thing that killed you. Null until the first one.
    lastAdventureDeath: null,
    // Row 489: the between-run Line ledger — which §7.1 head unlocks the fixed-seed
    // records and authored victories earned. Records, not stat boosts.
    lineMeta: emptyLineMeta(),
    // SAVE-AND-SOAK-1 Part B: the interrupted Swarm run, one slot. Written at each
    // round's own start boundary, read by the door's Resume word, cleared when the run
    // truly ends. A quit or a closed window leaves it intact.
    resume: null,
  });
}

/**
 * fh2-u-champion-bounties — the champions a settled Pit run proves broken. The authored
 * course fields the Iron Maw at round 5 in the Foundry (SWARM_COURSE_BOSSES); a run earns
 * the row when its cleared span covers that round in that arena, exactly the span law the
 * crossover ledger uses. Practice and Circuit journeys earn nothing (the caller gates
 * Circuit; practice folds into `facts.practice`).
 */
export const CHAMPION_BOUNTY_CHAMPIONS = Object.freeze([
  Object.freeze({ id: 'iron_maw', wave: 5, arenaId: 'helios_core' }),
]);

/** Migrated championsBroken slice: known champions only, honest stamps, absent field → {}. */
export function normalizeChampionsBroken(raw) {
  const out = {};
  const src = asObject(raw);
  if (!src) return out;
  for (const champion of CHAMPION_BOUNTY_CHAMPIONS) {
    const row = asObject(src[champion.id]);
    if (!row) continue;
    out[champion.id] = {
      wave: Number.isInteger(row.wave) && row.wave > 0 ? row.wave : champion.wave,
      arenaId: typeof row.arenaId === 'string' && row.arenaId ? row.arenaId : champion.arenaId,
      at: typeof row.at === 'string' && row.at ? row.at : null,
    };
  }
  return out;
}

function emptyLineMeta() {
  // earned: { unlockId: { at } } — the grants (heads, rating floors, arenas)
  // derive from LINE_META_UNLOCK_BY_ID at read time, never a second source.
  return { earned: {} };
}

function migrateLineMeta(raw) {
  const out = emptyLineMeta();
  const src = asObject(raw);
  if (!src) return out;
  const earned = asObject(src.earned) ? src.earned : {};
  for (const id of Object.keys(earned)) {
    if (!LINE_META_UNLOCK_BY_ID[id]) continue;
    const row = asObject(earned[id]);
    out.earned[id] = { at: row && typeof row.at === 'string' ? row.at : null };
  }
  return out;
}

function mergeLineMeta(a, b) {
  const out = emptyLineMeta();
  for (const src of [b, a]) {
    const earned = src && src.earned;
    if (!earned) continue;
    for (const id of Object.keys(earned)) {
      if (!out.earned[id]) out.earned[id] = { at: earned[id] && earned[id].at || null };
    }
  }
  return out;
}

/* ---------------------------------------------------------------------------------------------- */
/* SAVE-AND-SOAK-1 Part B — Resume run (round N). The interrupted Swarm run survives quitting or  */
/* closing the game: the wave owner writes this record each time a run's draft opens — the round's */
/* own start boundary, purse and build already settled and nothing in flight — and clears it when  */
/* the run truly ends. The door rebuilds the launch from it; the wave plan replans the same round  */
/* from the same seed, so the player restarts that round, never mid-fight and never mid-write.    */
/* ---------------------------------------------------------------------------------------------- */

export const SWARM_RESUME_SCHEMA_VERSION = 1;

function resumeInt(value, fallback = 0) {
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}
function resumeList(value) {
  return Array.isArray(value) ? (cloneJson(value) || []) : [];
}
/** The beaten-twist ledger rows a checkpoint carries (fh2-u-endless-twists-F):
 *  validated `{wave, id, name}` copies; an old checkpoint without the field
 *  normalizes to the empty ledger, never null. */
function resumeEndlessTwists(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((row) => row && Number.isInteger(row.wave) && row.wave > 30
      && typeof row.id === 'string' && row.id && typeof row.name === 'string' && row.name)
    .map((row) => ({ wave: row.wave, id: row.id, name: row.name }));
}

/** Does a stored Circuit journey route through a room the course retired? */
function circuitNamesRetiredRoom(circuit) {
  const src = asObject(circuit);
  if (!src) return false;
  if (isRetiredSwarmRoom(src.startArenaId)) return true;
  return Array.isArray(src.route) && src.route.some((entry) => isRetiredSwarmRoom(entry && entry.arenaId));
}

/**
 * The one durable slot's contract: the round to restart at (`wave` — the wave the resume will
 * replan, i.e. the run's own `wave + 1` at the clear boundary), everything the launch needs to
 * rebuild the same run (seed, arena, ruleset, hull and its fittings), and the run-envelope subset
 * begin() restores (wallet, xp/level, score, build, mutators, pilot, telemetry). Anything absent
 * or malformed normalizes to null — the door simply offers no Resume row.
 *
 * A slot written before the Swarm rooms cut (ruling 12-08) still resumes: a retired room plays on
 * in the Foundry and a Gauntlet ('scored') slot plays on as Swarm, at the same round, on the
 * player's own seed, with the wallet, build, pilot and history it banked. A Circuit journey that
 * routed through a retired room cannot continue its route, so the run flies on as ordinary Swarm.
 */
export function normalizeSwarmResume(raw) {
  const src = asObject(raw);
  if (!src) return null;
  const storedArenaId = typeof src.arenaId === 'string' && src.arenaId ? src.arenaId : null;
  const storedRuleset = typeof src.ruleset === 'string' && src.ruleset ? src.ruleset : null;
  const retired = isRetiredSwarmRoom(storedArenaId) || storedRuleset === SWARM_RETIRED_RULESET;
  const wave = retired ? Math.min(resumeInt(src.wave), SWARM_WAVE_MAX) : resumeInt(src.wave);
  const seed = Number.isInteger(src.seed) && src.seed > 0 ? (src.seed >>> 0) : 0;
  const ship = asObject(src.ship);
  const defId = ship && typeof ship.defId === 'string' && ship.defId ? ship.defId : null;
  const run = asObject(src.run);
  if (!wave || !seed || !defId || !run) return null;
  const loadout = Array.isArray(ship.loadout)
    ? ship.loadout
      .filter((entry) => entry && Number.isInteger(entry.slotIndex) && entry.slotIndex >= 0
        && typeof entry.defId === 'string' && entry.defId)
      .map((entry) => ({ slotIndex: entry.slotIndex, defId: entry.defId }))
    : [];
  const pilot = asObject(run.pilot);
  const telemetry = asObject(run.telemetry) ? cloneJson(run.telemetry) : {};
  if (circuitNamesRetiredRoom(telemetry.circuit)) delete telemetry.circuit;
  return {
    schemaVersion: SWARM_RESUME_SCHEMA_VERSION,
    wave,
    seed,
    arenaId: storedArenaId ? swarmRoomFor(storedArenaId) : null,
    ruleset: storedRuleset ? swarmRulesetFor(storedRuleset) : null,
    // Live runs carry this on run. The saved slot has already lifted it to the envelope.
    practice: src.practice === true || run.practice === true,
    ship: { defId, loadout },
    run: {
      wave: retired ? Math.min(resumeInt(run.wave), Math.max(0, wave - 1)) : resumeInt(run.wave),
      block: resumeInt(run.block),
      act: resumeInt(run.act),
      xp: resumeInt(run.xp),
      level: resumeInt(run.level, 1) || 1,
      score: resumeInt(run.score),
      credits: resumeInt(run.credits),
      modifiers: resumeList(run.modifiers),
      draftHistory: resumeList(run.draftHistory),
      shopHistory: resumeList(run.shopHistory),
      arenaMutators: resumeList(run.arenaMutators),
      pilot: pilot ? {
        points: asObject(pilot.points) ? cloneJson(pilot.points) : {},
        nodes: resumeList(pilot.nodes),
        banked: resumeInt(pilot.banked),
        offer: null,
      } : null,
      style: asObject(run.style) ? cloneJson(run.style) : null,
      buildCode: typeof run.buildCode === 'string' ? run.buildCode : null,
      // fh2-u-endless-twists-F — the twist ledger and the run's twist-order
      // offset ride the checkpoint; old records without them read the empty
      // ledger and a null offset (re-derived from the seed on resume).
      endlessTwistsBeaten: resumeEndlessTwists(run.endlessTwistsBeaten),
      endlessTwistOffset: Number.isInteger(run.endlessTwistOffset) && run.endlessTwistOffset >= 0
        ? run.endlessTwistOffset : null,
      telemetry,
    },
    savedAt: typeof src.savedAt === 'string' ? src.savedAt : null,
  };
}

function cloneJson(value) {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return null;
  }
}

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

function migrateProfile(raw) {
  const src = asObject(raw);
  const version = Number.isInteger(src?.schemaVersion) ? src.schemaVersion : 0;
  if (version < 1) return emptyCrucibleProfile();
  // Additive first-hour rows are not part of the v1 whitelist above; carry their saved
  // values into the rebuilt record and let the one table own the shape and defaults.
  const firstHourSaved = {};
  for (const row of firstHourRowsFor('crucible_meta')) {
    if (Object.hasOwn(src, row.key)) firstHourSaved[row.key] = cloneJson(src[row.key]);
  }
  // A missing save starts empty; a pilot from before staged introductions keeps the full bar.
  if (!Object.hasOwn(src, 'toolsSeen')) {
    firstHourSaved.toolsSeen = { tk: 1, pull: 1, shove: 1, pin: 1, bomb: 1, plow: 1, letGo: 1 };
  }
  const unlocks = asObject(src.unlocks) ? { ...src.unlocks } : {};
  const recordsIn = asObject(src.records) ? src.records : {};
  const lifetimeIn = asObject(recordsIn.lifetime) ? recordsIn.lifetime : {};
  const byKeyIn = asObject(recordsIn.byKey) ? recordsIn.byKey : {};
  const lifetime = emptyLifetime();
  for (const key of Object.keys(lifetime)) {
    const n = lifetimeIn[key];
    if (Number.isInteger(n) && n >= 0) lifetime[key] = n;
  }
  // bestWinTimeS is a float, not an int — the count loop cannot carry it.
  if (Number.isFinite(lifetimeIn.bestWinTimeS) && lifetimeIn.bestWinTimeS >= 0) {
    lifetime.bestWinTimeS = lifetimeIn.bestWinTimeS;
  }
  if (typeof lifetimeIn.bestBuild === 'string' && lifetimeIn.bestBuild.trim()) {
    lifetime.bestBuild = lifetimeIn.bestBuild.trim().slice(0, 80);
  }
  const byKey = {};
  for (const key of Object.keys(byKeyIn)) {
    const row = asObject(byKeyIn[key]);
    if (row) byKey[key] = { ...row };
  }
  const history = Array.isArray(src.history) ? src.history.filter(asObject).map((row) => ({ ...row })) : [];
  // V1 already kept the chain on each history row; recover what survives the bounded history.
  for (const row of history) {
    if (row.recordRules?.mode === 'practice') continue;
    if (Number.isInteger(row.bestChain) && row.bestChain > lifetime.bestCombo) lifetime.bestCombo = row.bestChain;
  }
  const profile = {
    schemaVersion: CRUCIBLE_META_SCHEMA_VERSION,
    unlocks,
    records: { byKey, lifetime },
    history: history.slice(-CRUCIBLE_HISTORY_LIMIT),
    cabinet: migrateCabinet(src.cabinet),
    daily: migrateDaily(src.daily),
    ghosts: migrateGhosts(src.ghosts),
    // Historical rows keep their absent metadata. Never promote a v1 pose tape into a causal line.
    bestLines: Array.isArray(src.bestLines) ? src.bestLines.map(normalizeBestLine).filter(Boolean).slice(0, BEST_LINE_RETAIN_CAP) : [],
    // Schema stays at 1. Unknown-key copy runs only above that, so the hangar has to be named here.
    hangar: migrateHangar(src.hangar),
    ladder: migrateSwarmLadder(src.ladder),
    crossover: migrateCrossover(src.crossover),
    championsBroken: normalizeChampionsBroken(src.championsBroken),
    challenges: migrateChallenges(src.challenges),
    lastAdventureDeath: normalizeAdventureDeath(src.lastAdventureDeath),
    lineMeta: migrateLineMeta(src.lineMeta),
    resume: normalizeSwarmResume(src.resume),
  };
  // Older profiles recorded hulls on the manifest, in discoveries or in run builds.
  const used = new Set([...profile.hangar.ownedHulls, ...Object.keys(profile.crossover.seenHulls)]);
  for (const row of history) {
    recoverSaucerProgress(profile.crossover, row);
    if (row.hullId) used.add(row.hullId);
    if (row.swarmBuild?.hullId) used.add(row.swarmBuild.hullId);
    if (row.openingEquipment?.hullId) used.add(row.openingEquipment.hullId);
  }
  for (const entry of SWARM_HULL_UNLOCKS) {
    if (used.has(entry.grants.hulls[0])) unlocks[entry.id] ??= { condition: 'previously_flown' };
  }
  // V2 was previously a future version and may already contain fields this build does not own.
  if (version >= 2) {
    for (const key of Object.keys(src)) {
      if (
        key === 'schemaVersion'
        || key === 'unlocks'
        || key === 'records'
        || key === 'history'
        || key === 'cabinet'
        || key === 'daily'
        || key === 'ghosts'
        || key === 'bestLines'
        || key === 'hangar'
        || key === 'ladder'
        || key === 'crossover'
        || key === 'championsBroken'
        || key === 'perks'
        || key === 'challenges'
        || key === 'lastAdventureDeath'
        || key === 'lineMeta'
        || key === 'resume'
      ) continue;
      profile[key] = cloneJson(src[key]);
    }
  }
  Object.assign(profile, firstHourSaved);
  Object.assign(profile, applyFirstHourDefaults('crucible_meta', profile));
  // An old save that already played (a recorded run or a deepest wave) but predates the
  // counter has started at least one run; 0 is reserved for a truly fresh profile.
  if (!Object.hasOwn(src, 'runsStarted')) {
    const lifetime = profile.records && profile.records.lifetime;
    const played = (Number.isInteger(lifetime && lifetime.runs) && lifetime.runs > 0)
      || (Number.isInteger(lifetime && lifetime.deepestWave) && lifetime.deepestWave > 0);
    if (played) profile.runsStarted = 1;
  }
  return profile;
}

function migrateDailyRow(key, row) {
  const src = asObject(row);
  if (!src) return null;
  const dateKey = isUtcDateKey(src.dateKey) ? src.dateKey : (isUtcDateKey(key) ? key : '');
  if (!dateKey) return null;
  const seed = Number.isInteger(src.seed) ? src.seed : 0;
  return {
    dateKey,
    seed: seed === 0 ? 0 : (seed >>> 0) || 1,
    bestScore: Number.isInteger(src.bestScore) && src.bestScore >= 0 ? src.bestScore : 0,
    deepestWave: Number.isInteger(src.deepestWave) && src.deepestWave >= 0 ? src.deepestWave : 0,
    attempts: Number.isInteger(src.attempts) && src.attempts >= 0 ? src.attempts : 0,
    lastOutcome: typeof src.lastOutcome === 'string' ? src.lastOutcome : null,
    recordedAt: typeof src.recordedAt === 'string' ? src.recordedAt : null,
  };
}

function migrateDaily(rawDaily) {
  const src = asObject(rawDaily);
  if (!src) return emptyDaily();
  const byDateIn = asObject(src.byDate) ? src.byDate : {};
  const byDate = {};
  for (const key of Object.keys(byDateIn)) {
    const row = migrateDailyRow(key, byDateIn[key]);
    if (row) byDate[row.dateKey] = row;
  }
  return { byDate: pruneDailyByDate(byDate) };
}

function pruneDailyByDate(byDate, cap = CRUCIBLE_DAILY_BOARD_CAP) {
  const keys = Object.keys(byDate).sort();
  if (keys.length <= cap) return byDate;
  const keep = keys.slice(keys.length - cap);
  const next = {};
  for (const key of keep) next[key] = byDate[key];
  return next;
}

function migrateGhostRow(_key, row) {
  const src = asObject(row);
  if (!src) return null;
  const tape = canonicalGhostTape({
    v: CRUCIBLE_GHOST_VERSION,
    seed: src.seed,
    hullId: src.hullId,
    frames: src.frames,
  });
  if (!tape.frames.length) return null;
  const hash = Number.isInteger(src.hash) ? (src.hash >>> 0) : ghostHash(tape);
  // INF-037: the rules stamp survives migration; rows that predate it stay unstamped.
  const stamp = asObject(src.recordRules);
  return {
    hash,
    seed: tape.seed,
    hullId: tape.hullId,
    frameCount: tape.frames.length,
    frames: tape.frames,
    recordedAt: typeof src.recordedAt === 'string' ? src.recordedAt : null,
    recordRules: stamp ? { ...stamp } : null,
  };
}

function migrateGhosts(rawGhosts) {
  const src = asObject(rawGhosts);
  if (!src) return emptyGhosts();
  const byHashIn = asObject(src.byHash) ? src.byHash : {};
  const byHash = {};
  for (const key of Object.keys(byHashIn)) {
    const row = migrateGhostRow(key, byHashIn[key]);
    if (row) byHash[String(row.hash)] = row;
  }
  const pruned = pruneGhostsByHash(byHash);
  let lastHash = null;
  if (Number.isInteger(src.lastHash)) lastHash = src.lastHash >>> 0;
  else if (typeof src.lastHash === 'string' && /^\d+$/.test(src.lastHash)) lastHash = Number(src.lastHash) >>> 0;
  if (lastHash != null && !pruned[String(lastHash)]) lastHash = null;
  return { byHash: pruned, lastHash };
}

function pruneGhostsByHash(byHash, cap = CRUCIBLE_GHOST_RETAIN_CAP) {
  const keys = Object.keys(byHash);
  if (keys.length <= cap) return byHash;
  const rows = keys.map((key) => byHash[key]).filter(Boolean);
  rows.sort((a, b) => {
    const at = typeof a.recordedAt === 'string' ? a.recordedAt : '';
    const bt = typeof b.recordedAt === 'string' ? b.recordedAt : '';
    if (at !== bt) return at < bt ? -1 : 1;
    return (a.hash >>> 0) - (b.hash >>> 0);
  });
  const keep = rows.slice(rows.length - cap);
  const next = {};
  for (let i = 0; i < keep.length; i += 1) next[String(keep[i].hash)] = keep[i];
  return next;
}

function unwrapEnvelope(parsed) {
  if (!asObject(parsed)) return null;
  if (parsed.fmt === CRUCIBLE_META_FMT) {
    return asObject(parsed.data) ? parsed.data : parsed;
  }
  if (Number.isInteger(parsed.schemaVersion) || parsed.unlocks || parsed.records || parsed.history) {
    return parsed;
  }
  return null;
}

export function parseCrucibleMeta(raw) {
  if (raw == null || raw === '') return emptyCrucibleProfile();
  if (typeof raw !== 'string') {
    return migrateProfile(unwrapEnvelope(raw) || raw);
  }
  try {
    const parsed = JSON.parse(raw);
    return migrateProfile(unwrapEnvelope(parsed) || parsed);
  } catch {
    return emptyCrucibleProfile();
  }
}

export function loadCrucibleMeta(storage = liveStorage()) {
  if (!storage || typeof storage.getItem !== 'function') return emptyCrucibleProfile();
  let raw = null;
  try {
    raw = storage.getItem(CRUCIBLE_META_STORAGE_KEY);
  } catch {
    return emptyCrucibleProfile();
  }
  return parseCrucibleMeta(raw);
}

function envelopeFor(profile, savedAt) {
  const data = cloneJson(profile) || emptyCrucibleProfile();
  data.schemaVersion = CRUCIBLE_META_SCHEMA_VERSION;
  return {
    fmt: CRUCIBLE_META_FMT,
    schemaVersion: CRUCIBLE_META_SCHEMA_VERSION,
    savedAt,
    updatedAt: savedAt,
    data,
  };
}

export function saveCrucibleMeta(profile, storage = liveStorage()) {
  const savedAt = nowIso();
  const envelope = envelopeFor(profile, savedAt);
  let json;
  try {
    json = JSON.stringify(envelope);
  } catch {
    return false;
  }
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    storage.setItem(CRUCIBLE_META_STORAGE_KEY, json);
  } catch {
    return false;
  }
  return true;
}

/* ---------------------------------------------------------------------------------------------- */
/* additive profile merge (FB-104 — save-file transport carries the bag across machines)           */
/* ---------------------------------------------------------------------------------------------- */

function mergeInt(a, b) {
  const x = Number.isInteger(a) && a >= 0 ? a : 0;
  const y = Number.isInteger(b) && b >= 0 ? b : 0;
  return Math.max(x, y);
}

function mergeRecordRow(ra, rb) {
  const a = asObject(ra);
  const b = asObject(rb);
  if (!a && !b) return emptyRecord();
  if (!a) return { ...b };
  if (!b) return { ...a };
  // Unknown future fields survive on the primary copy; the named fields below always resolve
  // upward so a merge can never lower a best or drop a counter.
  const out = { ...emptyRecord(), ...b, ...a };
  for (const key of ['attempts', 'victories', 'bestScore', 'deepestWave', 'bestKills', 'tieCount']) {
    out[key] = mergeInt(a[key], b[key]);
  }
  // The fastest win is a minimum, not a maximum — the merge keeps the lower of the two times.
  const winTimes = [a.bestWinTimeS, b.bestWinTimeS].filter((v) => Number.isFinite(v));
  out.bestWinTimeS = winTimes.length ? Math.min(...winTimes) : null;
  // bestResult is the comparable run under recordRules — the stronger one wins; an incomparable
  // pair keeps the imported row (it is the newer claim to the slot).
  const ar = asObject(a.bestResult);
  const br = asObject(b.bestResult);
  let best = null;
  if (ar && br) {
    const order = compareRunRecords(ar, br);
    best = order == null || order >= 0 ? ar : br;
  } else {
    best = ar || br;
  }
  out.bestResult = best ? cloneJson(best) : null;
  out.bestSeed = best && Number.isInteger(best.seed) ? best.seed : mergeInt(a.bestSeed, b.bestSeed);
  const tied = [];
  const seen = new Set();
  const tiedIn = [
    ...(Array.isArray(a.tiedResults) ? a.tiedResults : []),
    ...(Array.isArray(b.tiedResults) ? b.tiedResults : []),
  ];
  for (const row of tiedIn) {
    if (!asObject(row)) continue;
    const sig = stableStringify(row);
    if (seen.has(sig)) continue;
    seen.add(sig);
    tied.push(cloneJson(row));
    if (tied.length >= CRUCIBLE_HISTORY_LIMIT) break;
  }
  out.tiedResults = tied;
  return out;
}

function mergeDailyRow(a, b) {
  if (!a || !b) return a || b;
  const out = { ...a };
  out.bestScore = mergeInt(a.bestScore, b.bestScore);
  out.deepestWave = mergeInt(a.deepestWave, b.deepestWave);
  out.attempts = mergeInt(a.attempts, b.attempts);
  // The newer stamp owns the displayed outcome and seed; a tie keeps the imported row.
  const newer = fresher(a, b, 'recordedAt');
  out.lastOutcome = newer.lastOutcome || a.lastOutcome || b.lastOutcome || null;
  out.seed = Number.isInteger(newer.seed) && newer.seed > 0 ? newer.seed : mergeInt(a.seed, b.seed);
  out.recordedAt = newer.recordedAt || null;
  return out;
}

function mergeHistoryRows(aRows, bRows) {
  // Oldest-first union — the file's rows first, then stored rows it never carried (usually the
  // newer tail when the same machine kept playing after export). Rows dedupe on their canonical
  // content so an export→wipe→import round trip restores the timeline once.
  const out = [];
  const seen = new Set();
  for (const row of [...aRows, ...bRows]) {
    if (!asObject(row)) continue;
    const sig = stableStringify(row);
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(row);
  }
  return out.slice(-CRUCIBLE_HISTORY_LIMIT).map(cloneJson);
}

// Both arguments came through migration, so their rows are detached and
// timestamps are strings or null. A tie keeps the first argument.
function fresher(a, b, key) {
  if (!a || !b) return a || b || null;
  return (a[key] ?? '') >= (b[key] ?? '') ? a : b;
}

/**
 * Additive union of two crucible profiles (FB-104). `primary` is the imported bag, `secondary`
 * the stored one. Merge law mirrors mergeAchievementBags: collections union (imported row wins a
 * true same-key conflict), every counter and every best takes the max, and the comparable
 * bestResult keeps the stronger run — an import can never lower a record. Every key
 * emptyCrucibleProfile() returns is written below: a slice the merge forgets would silently
 * reset to its empty default on import. Unknown future-schema keys pass through, primary
 * winning. Re-running the merge on its own output is a no-op.
 */
export function mergeCrucibleProfiles(primary, secondary) {
  const a = migrateProfile(primary);
  const b = migrateProfile(secondary);
  const out = emptyCrucibleProfile();
  // Union of unlocks — the same key names the same unlock, so the imported row simply wins.
  out.unlocks = { ...b.unlocks, ...a.unlocks };
  // The Line ledger keeps the stored timestamp for a shared unlock.
  out.lineMeta = mergeLineMeta(a.lineMeta, b.lineMeta);
  // Records: lifetime counters max, per-key rows merge upward under the record rules.
  const { lifetime, byKey } = out.records;
  const { lifetime: la, byKey: byKeyA } = a.records;
  const { lifetime: lb, byKey: byKeyB } = b.records;
  for (const key of Object.keys(lifetime)) {
    if (key !== 'bestBuild' && key !== 'bestWinTimeS') lifetime[key] = mergeInt(la[key], lb[key]);
  }
  const bestBuildOwner = la.bestScore > lb.bestScore ? la : lb.bestScore > la.bestScore ? lb : (la.bestBuild ? la : lb);
  lifetime.bestBuild = bestBuildOwner.bestBuild || null;
  const winTimes = [la.bestWinTimeS, lb.bestWinTimeS].filter(n => Number.isFinite(n) && n >= 0);
  lifetime.bestWinTimeS = winTimes.length ? Math.min(...winTimes) : null;
  for (const key of new Set([...Object.keys(byKeyA), ...Object.keys(byKeyB)])) {
    byKey[key] = mergeRecordRow(byKeyA[key], byKeyB[key]);
  }
  out.history = mergeHistoryRows(a.history, b.history);
  const cabinetById = new Map();
  for (const entry of [...b.cabinet.entries, ...a.cabinet.entries]) {
    const previous = cabinetById.get(entry.id);
    if (!previous?.initials || entry.initials) cabinetById.set(entry.id, entry);
  }
  out.cabinet = {
    nextId: Math.max(a.cabinet.nextId, b.cabinet.nextId),
    entries: [...cabinetById.values()].sort((x, y) => x.recordedAt.localeCompare(y.recordedAt) || x.id.localeCompare(y.id)).slice(-CABINET_ENTRY_LIMIT),
  };
  // Daily boards: per-date merge upward; the freshest stamp keeps the displayed outcome.
  const dailyA = a.daily.byDate, dailyB = b.daily.byDate;
  const { byDate } = out.daily;
  for (const key of new Set([...Object.keys(dailyA), ...Object.keys(dailyB)])) {
    byDate[key] = mergeDailyRow(dailyA[key], dailyB[key]);
  }
  out.daily.byDate = pruneDailyByDate(byDate);
  // Ghosts: a hash names one tape, so a same-key conflict is the same run — the fresher stamp
  // wins the display fields. lastHash tracks the newest recordedAt across the union.
  const byHash = a.ghosts.byHash;
  for (const [key, row] of Object.entries(b.ghosts.byHash)) {
    byHash[key] = fresher(byHash[key], row, 'recordedAt');
  }
  const pruned = pruneGhostsByHash(byHash);
  let lastHash = null;
  let lastAt = '';
  for (const key of Object.keys(pruned)) {
    // Migration built independent frames. Only the rules can retain nested input
    // objects. Copy those once, and only for the tapes that survive the merge.
    const row = pruned[key];
    if (row.recordRules) row.recordRules = cloneJson(row.recordRules);
    const at = row.recordedAt ?? '';
    if (lastHash == null || at >= lastAt) { lastAt = at; lastHash = row.hash; }
  }
  out.ghosts = { byHash: pruned, lastHash };
  // Best lines union by canonical id, points-descending, same retain cap as retainBestLine.
  const lines = [];
  const seenIds = new Set();
  for (const line of [...a.bestLines, ...b.bestLines]) {
    if (seenIds.has(line.id)) continue;
    seenIds.add(line.id);
    lines.push(cloneJson(line));
  }
  out.bestLines = lines.sort((x, y) => (y.points || 0) - (x.points || 0)).slice(0, BEST_LINE_RETAIN_CAP);
  // Hangar: bounty and the reroll counter are wallet-style totals (max), per-track ranks are
  // purchased progression (per-track max), settled keys and owned hulls union — a settled key
  // must stay settled on both sides so neither run can be banked twice, and a hull either
  // side owns stays owned. migrateProfile already normalized both bags into the same shape.
  const hangarA = a.hangar, hangarB = b.hangar;
  const ranks = out.hangar.ranks;
  for (const key of new Set([...Object.keys(hangarA.ranks), ...Object.keys(hangarB.ranks)])) {
    ranks[key] = mergeInt(hangarA.ranks[key], hangarB.ranks[key]);
  }
  out.hangar = {
    bounty: mergeInt(hangarA.bounty, hangarB.bounty),
    ranks,
    settledKeys: [...new Set([...hangarB.settledKeys, ...hangarA.settledKeys])].slice(-80),
    ownedHulls: [...new Set([...hangarB.ownedHulls, ...hangarA.ownedHulls])],
    rerollsUsed: mergeInt(hangarA.rerollsUsed, hangarB.rerollsUsed),
  };
  // Both sides keep proved hulls and claimed challenge dates.
  const crossA = a.crossover, crossB = b.crossover;
  out.crossover = migrateCrossover({
    saucerOffered: crossA.saucerOffered || crossB.saucerOffered,
    saucerFlown: crossA.saucerFlown || crossB.saucerFlown,
    saucerClaimed: crossA.saucerClaimed || crossB.saucerClaimed,
    earned: { ...crossB.earned, ...crossA.earned },
    seenHulls: { ...crossB.seenHulls, ...crossA.seenHulls },
    seenWeapons: { ...crossB.seenWeapons, ...crossA.seenWeapons },
    seenRanks: [...(crossA.seenRanks || []), ...(crossB.seenRanks || [])],
    wantedRank: crossA.seenRanks ? crossA.wantedRank : crossB.wantedRank,
  });
  const chA = a.challenges, chB = b.challenges;
  out.challenges = {
    daily: { ...chB.daily, ...chA.daily },
    weekly: { ...chB.weekly, ...chA.weekly },
  };
  // PLAY-IMPORT-KEEPS-STARS: the ladder merges upward in its own module, and the remaining
  // earned-proof slices — broken champions and the last Adventure death — union or keep
  // the fresher stamp. None of them may reset to the empty default. Resume stays null on
  // purpose (like schemaVersion): a merge must never resurrect a cleared run.
  out.ladder = mergeSwarmLadder(a.ladder, b.ladder);
  out.championsBroken = b.championsBroken;
  for (const [id, row] of Object.entries(a.championsBroken)) {
    out.championsBroken[id] = fresher(row, out.championsBroken[id], 'at');
  }
  out.lastAdventureDeath = fresher(a.lastAdventureDeath, b.lastAdventureDeath, 'recordedAt');
  // First-hour additive counters are monotonic proof of use: preserve the higher side
  // instead of letting the empty-profile default reset a counter another shell advanced.
  out.runsStarted = mergeInt(a.runsStarted, b.runsStarted);
  const mergeCounts = (into, x, y) => {
    for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) into[key] = mergeInt(x[key], y[key]);
  };
  for (const bag of ['verbsDone', 'toolsSeen', 'pilotDeeds']) mergeCounts(out[bag], a[bag], b[bag]);
  for (const part of ['deeds', 'used']) mergeCounts(out.kilnSeen[part], a.kilnSeen[part], b.kilnSeen[part]);
  // Unknown top-level keys (a newer schema riding inside the bag) pass through; the imported
  // copy wins a conflict, matching migrateProfile's own passthrough rule.
  for (const key of Object.keys(b)) {
    if (!Object.prototype.hasOwnProperty.call(out, key)) out[key] = b[key];
  }
  for (const key of Object.keys(a)) {
    if (!Object.prototype.hasOwnProperty.call(out, key)) out[key] = a[key];
  }
  return out;
}

export function recordRulesFor(result = {}, run = {}) {
  const provided = result.recordRules || run.recordRules || {};
  const rules = {};
  for (const key of RECORD_RULE_FIELDS) {
    const value = provided[key] ?? result[key] ?? run[key];
    rules[key] = (typeof value === 'string' && value) || Number.isFinite(value) ? value : null;
  }
  // An explicit practice flag wins over a provided mode: practice runs must never file into a
  // main-mode comparison even when the run's rules were stamped before the flag was read.
  if (result.practice === true || run.practice === true) rules.mode = 'practice';
  // SWARM-08 B5 — a Circuit journey is its own record mode. It must never be compared against,
  // or climb, the ordinary Swarm ladder: the route is a different contract.
  else if (result.circuit != null || (run.telemetry && run.telemetry.circuit != null)
    || provided.circuit != null) rules.mode = 'swarm_circuit';
  else rules.mode ??= result.ruleset ?? run.ruleset ?? run.kind ?? null;
  if (provided.saucer || [result.hullId, result.swarmBuild?.hullId, run.telemetry?.hullId,
    result.openingEquipment?.hullId].includes('ship_saucer')) rules.saucer = true;
  rules.arenaId ??= result.arenaId ?? run.arenaId ?? null;
  rules.mutators = normalizeMutators(provided.mutators ?? result.mutators ?? run.mutators);
  const circuitSrc = result.circuit ?? run.telemetry?.circuit;
  if (circuitSrc != null || provided.circuit != null) {
    // The identity is a bounded value, never an appended/wrapped string. Stamp-only records
    // (best lines, migrated records) keep the same ordered route on every normalization.
    rules.circuit = circuitSrc != null
      ? liveCircuitRecordIdentity(circuitSrc) || 'invalid'
      : circuitRecordIdentity(provided.circuit) || 'invalid';
  }
  // AL-PR-16: an unstamped speed field means an unassisted (full-speed) run — 100% must
  // normalize to a value, not an incomplete record, and must never equal an assisted stamp.
  rules.simulationSpeedAssist ??= 1;
  rules.complete = rules.circuit !== 'invalid' && RECORD_RULE_FIELDS.every(key => rules[key] != null);
  return rules;
}

export function recordKey(result = {}) {
  const rules = recordRulesFor(result);
  return `pq146:${stableStringify(rules)}`;
}

/** null means unknown evidence, never an assumed zero-percent round. */
export function roundProgress(result = {}) {
  const entered = result.highestRoundEntered ?? result.deepestWave ?? result.wave;
  const cleared = result.lastRoundCleared ?? result.wavesCleared;
  const budget = result.roundThreatBudget;
  const resolved = result.roundThreatResolved;
  return {
    highestRoundEntered: Number.isInteger(entered) && entered >= 0 ? entered : null,
    lastRoundCleared: Number.isInteger(cleared) && cleared >= 0 ? cleared : null,
    roundThreatBudget: Number.isFinite(budget) && budget > 0 ? budget : null,
    roundThreatResolved: Number.isFinite(resolved) && resolved >= 0 && Number.isFinite(budget) && resolved <= budget ? resolved : null,
    remainingEnemies: Number.isInteger(result.remainingEnemies) && result.remainingEnemies >= 0 ? result.remainingEnemies : null,
  };
}

/** Descending survival tuple. Unknown same-round progress is incomparable, not a score tiebreak. */
export function compareRunRecords(a, b) {
  if (!a || !b) return a ? 1 : b ? -1 : 0;
  const aRules = recordRulesFor(a);
  if (!aRules.complete) return null;
  const bRules = recordRulesFor(b);
  if (!bRules.complete || stableStringify(aRules) !== stableStringify(bRules)) return null;
  const x = roundProgress(a), y = roundProgress(b);
  if (x.highestRoundEntered == null || y.highestRoundEntered == null) return null;
  if (x.highestRoundEntered !== y.highestRoundEntered) return Math.sign(x.highestRoundEntered - y.highestRoundEntered);
  if (x.roundThreatResolved == null || y.roundThreatResolved == null || x.roundThreatBudget == null || y.roundThreatBudget == null) return null;
  const progress = x.roundThreatResolved * y.roundThreatBudget - y.roundThreatResolved * x.roundThreatBudget;
  if (progress) return Math.sign(progress);
  return Math.sign((a.score || 0) - (b.score || 0));
}

export function normalizeCabinetInitials(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return /^[A-Za-z0-9]{3}$/.test(trimmed) ? trimmed.toUpperCase() : null;
}

function cabinetEligible(result) {
  return !!result && result.ruleset === 'swarm' && result.recordRules?.mode === 'swarm'
    && recordRulesFor(result).complete && !result.trialId && !result.circuit
    && !result.recordRules.circuit && result.practice !== true
    && ['defeat', 'victory', 'extracted'].includes(result.outcome);
}

function migrateCabinet(raw) {
  const entries = new Map();
  for (const entry of Array.isArray(raw?.entries) ? raw.entries : []) {
    if (!asObject(entry) || typeof entry.id !== 'string' || !entry.id || entry.id.length > 256
      || typeof entry.recordedAt !== 'string' || !Number.isFinite(Date.parse(entry.recordedAt))
      || !asObject(entry.result) || !cabinetEligible(entry.result)
      || (entry.initials != null && !normalizeCabinetInitials(entry.initials))) continue;
    const row = { id: entry.id, recordedAt: entry.recordedAt,
      initials: normalizeCabinetInitials(entry.initials), result: cloneJson(entry.result) };
    if (!entries.get(row.id)?.initials || row.initials) entries.set(row.id, row);
  }
  return {
    nextId: Number.isSafeInteger(raw?.nextId) && raw.nextId > 0 ? raw.nextId : entries.size + 1,
    entries: [...entries.values()].slice(-CABINET_ENTRY_LIMIT),
  };
}

export function normalizeBestLine(line) {
  if (!line || !(line.points > 0) || !Number.isInteger(line.seed)) return null;
  const incoming = Array.isArray(line.acts) ? line.acts : [];
  if (!incoming.length || incoming.length > 32 || incoming.some(a => a?.episodeId == null || !a.trickId || !Array.isArray(a.evidence) || !a.evidence.length)) return null;
  const acts = incoming
    .map(a => ({ episodeId: a.episodeId, trickId: a.trickId, name: a.name || a.trickId, family: a.family ?? null,
      variantId: typeof a.variantId === 'string' ? a.variantId : null,
      tick: a.tick, rootTick: a.rootTick, rootId: a.rootId ?? null, points: a.points,
      evidence: cloneJson(a.evidence.slice(0, 8)), modifiers: cloneJson(a.modifiers || {}) }));
  if (acts.some(a => !a.evidence)) return null;
  const recordRules = recordRulesFor(line);
  const canonical = { version: 1, points: Math.floor(line.points), multiplier: line.multiplier ?? 1,
    raw: line.raw ?? null, bankId: line.bankId ?? null, tick: line.tick ?? null,
    seed: line.seed, recordRules, acts, videoAvailable: false, replayKind: 'causal_account' };
  canonical.id = `line:${hash32('pq146-best-line-v1', stableStringify(canonical))}`;
  return canonical;
}

function emptyRecord() {
  return {
    attempts: 0,
    victories: 0,
    bestScore: 0,
    deepestWave: 0,
    bestKills: 0,
    bestSeed: 0,
    // C01-01 — the fastest win on this line, in sim seconds; null until the line is won.
    bestWinTimeS: null,
    bestResult: null,
    tiedResults: [],
    tieCount: 0,
  };
}

// Ship and line gates live upstream of this reader. Both use the same migrated profile.
function readProfile() {
  try {
    return loadCrucibleMeta();
  } catch {
    return null;
  }
}

registerCrossoverReader(readProfile, () => {
  const profile = loadCrucibleMeta();
  const ledger = profile.crossover;
  if (!ledger.earned['hull:ship_saucer'] || ledger.saucerClaimed) return false;
  ledger.saucerClaimed = true;
  return saveCrucibleMeta(profile);
});

registerLineMetaReader(readProfile);

// ─── RC-CRUCIBLE-DOOR (row 481): the door opens both ways ─────────────────────
// An Adventure death files a small note here; the door then offers a seeded drill of the
// thing that killed you, and the records surface prints the ledger of what keeps ending runs.

const ADVENTURE_DEATH_FIELD_MAX = 96;

function shortField(value) {
  return typeof value === 'string' && value ? value.slice(0, ADVENTURE_DEATH_FIELD_MAX) : null;
}

/**
 * Normalize a stored/note-shaped Adventure defeat to the bounded schema, or null when it
 * carries nothing a drill could seed from.
 */
export function normalizeAdventureDeath(raw) {
  const src = asObject(raw);
  if (!src) return null;
  const out = {
    attacker: shortField(src.attacker),
    weaponId: shortField(src.weaponId),
    weapon: shortField(src.weapon),
    factionId: shortField(src.factionId),
    context: shortField(src.context),
    sectorId: shortField(src.sectorId),
    recordedAt: shortField(src.recordedAt),
  };
  return out.attacker || out.weapon || out.context ? out : null;
}
