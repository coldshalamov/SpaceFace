// The curated ladder (SWARM_ARCADE §6, SWARM-04).
//
// Pure data + pure functions. No bus, no state, no DOM — the same inputs always answer
// the same ladder. Three things live here:
//
//   * THE SEED — "more or less the same each time, but you get further if you're better."
//     The wave planner is already pure; the ladder is one authored seed per arena so the
//     thirty rounds a player meets are learnable. Daily and a typed Custom seed stay as
//     side doors: a run only settles onto the ladder when its seed IS the arena's seed.
//
//   * ZONES — the endless wave count reads as named zones of ten rounds, each with the
//     champion on its authored boss wave (the first at wave 5, then every tenth). Zone 1
//     The Pack, Zone 2 The Wing, Zone 3 The Anvil, Zone 4 The Choir — then the cycle repeats
//     under a hardened numeral (The Pack II, The Wing II, …) so deep runs still name a place.
//
//   * STARS + CHECKPOINTS — a cleared zone boss pays up to three stars (beat it / never
//     went down inside the zone / hit the zone's chain target) and unlocks a checkpoint
//     start at the NEXT zone with a purse sized to a typical run's purse at that point.
//     Rooms are earned by champion kills (SWARM_ROOM_EARN_LAW below), not by stars.
//
// Ownership: survivalRecords owns the profile slice (migrate + settle call applySwarm-
// LadderResult from here). The door reads the pure helpers to seed launches, list
// checkpoints, and gate arenas. swarmChain deliberately never touches run state, so the
// run's tally owner (survivalResults) records per-zone chains and deaths into the
// result; this module only ever sees plain facts.

import {
  SWARM_BOSS_FIRST,
  SWARM_ROSTER,
  SWARM_WAVE_MAX,
  swarmPlanBlock,
} from './swarmMode.js';
import { swarmEventFor } from './swarmEvents.js';
import { swarmCourseFor } from './swarmCourse.js';
import { swarmSpecialistBriefForEnemy } from './swarmSpecialists.js';

/** One zone is ten rounds; the champion rides the authored boss cadence (first at wave 5). */
export const SWARM_ZONE_LENGTH = 10;
export const SWARM_LAST_CLEARABLE_ZONE = Math.floor(SWARM_WAVE_MAX / SWARM_ZONE_LENGTH) - 1;

/** The four authored names. A fifth zone repeats the first under a numeral. */
export const SWARM_ZONE_NAMES = Object.freeze(['The Pack', 'The Wing', 'The Anvil', 'The Choir']);

const ROMAN = ['II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

/**
 * The wave's zone. Wave 1..10 is zone 0 (The Pack), 11..20 zone 1, and so on — same
 * indexing the boss rotation uses (isSwarmBossWave rides wave % 10 === 0).
 */
export function swarmZoneIndexFor(wave) {
  const w = Number.isInteger(wave) && wave > 0 ? wave : 1;
  return Math.floor((w - 1) / SWARM_ZONE_LENGTH);
}

function romanSuffix(cycle) {
  if (cycle <= 0) return '';
  return ` ${ROMAN[Math.min(ROMAN.length - 1, cycle - 1)]}`;
}

/** The zone the wave belongs to: name, bounds, and which cycle of hardening it is on. */
export function swarmZoneFor(wave) {
  const index = swarmZoneIndexFor(wave);
  const cycle = Math.floor(index / SWARM_ZONE_NAMES.length);
  const base = SWARM_ZONE_NAMES[index % SWARM_ZONE_NAMES.length];
  return {
    index,
    number: index + 1,
    cycle,
    name: base + romanSuffix(cycle),
    startWave: index * SWARM_ZONE_LENGTH + 1,
    // The zone's champion wave: 5, 15, 25 — the mid-zone boss. With two champions a zone
    // under the every-fifth cadence, the zone stride is the zone length, not the boss cadence.
    bossWave: SWARM_BOSS_FIRST + index * SWARM_ZONE_LENGTH,
  };
}

/**
 * ONE AUTHORED SEED PER ARENA — the ladder. The planner is pure, so the whole difference
 * between "the same each time" and "a fresh run" is which seed the launch was handed.
 * Daily keeps its date seed and a typed number stays a Custom run: neither lands on the
 * ladder, so neither pays stars or checkpoints (isSwarmLadderRun is the gate).
 */
export const SWARM_ARCADE_SEEDS = Object.freeze({
  helios_core: 73311,
  lagrange_crucible: 73312,
  cryo_drift: 73314,
});

/** The course's rooms in door order: the Foundry, then the two authored space levels. */
export const SWARM_LADDER_ARENA_ORDER = Object.freeze(
  Object.keys(SWARM_ARCADE_SEEDS),
);

/**
 * ROOMS ARE EARNED (FND-PLAY-BETWEEN-RUNS). The Foundry is open from the first launch.
 * Lagrange opens on the first Iron Maw kill — in ladder facts, the Foundry's first zone
 * cleared (its round-5 champion is the Iron Maw herself). Cryo opens on the first clear
 * of round 15 — any room's second zone cleared (zone 1's champion falls at wave 15).
 * A kill that lands before the round clears (the Maw dies, her Darts finish the pilot)
 * and a round-15 clear followed by retiring both stamp the room directly through
 * applySwarmRoomFacts, because the cleared-span rows above never see those runs.
 * A profile that has already entered a room (an arena record with a best wave or a
 * banked zone) keeps that room forever, so veterans who played a room before this law
 * never lose it. Stars still pay for checkpoints and the record; they no longer gate
 * doors. `line` is the one-line law a locked room shows beside its picture.
 */
export const SWARM_ROOM_EARN_LAW = Object.freeze({
  helios_core: Object.freeze({ kind: 'open', line: 'Open.' }),
  lagrange_crucible: Object.freeze({
    kind: 'iron_maw_kill',
    line: 'Opens on your first Iron Maw kill.',
  }),
  cryo_drift: Object.freeze({
    kind: 'round_15_clear',
    line: 'Opens on your first clear of round 15.',
  }),
});

/** The one-line earn law for a room, or null for a room with no ladder door. */
export function swarmRoomEarnLine(arenaId) {
  const law = SWARM_ROOM_EARN_LAW[arenaId];
  return law ? law.line : null;
}

function ladderArenaEntered(rec) {
  if (!rec || typeof rec !== 'object') return false;
  if (Number.isInteger(rec.bestWave) && rec.bestWave > 0) return true;
  const zones = rec.zones;
  if (!zones || typeof zones !== 'object' || Array.isArray(zones)) return false;
  return Object.values(zones).some((z) => z && Number.isInteger(z.stars) && z.stars > 0);
}

function ladderZoneCleared(ladder, arenaId, zoneIndex) {
  const arenas = ladder && typeof ladder === 'object' ? ladder.arenas : null;
  const rec = arenas && typeof arenas === 'object' ? arenas[arenaId] : null;
  const zones = rec && rec.zones && typeof rec.zones === 'object' ? rec.zones : null;
  const z = zones ? zones[String(zoneIndex)] : null;
  // A cleared-zone row only exists once applySwarmLadderResult banked the zone; a row
  // with zero stars still proves the champion fell inside the clear span.
  return !!z && typeof z === 'object';
}

function ladderAnyZoneCleared(ladder, zoneIndex) {
  return SWARM_LADDER_ARENA_ORDER.some((arenaId) => ladderZoneCleared(ladder, arenaId, zoneIndex));
}

/**
 * THE RETIRED ROOMS (ruling 12-08: Swarm keeps its three physical rooms). The four law-only rooms
 * and the folded Gauntlet ruleset ('scored') no longer launch, but old profiles, resume slots,
 * remembered door picks and share codes still name them. This table is the one place an old id is
 * read: a retired room folds onto the Foundry (the door's own default room) and 'scored' folds onto
 * Swarm. Stars banked in a retired room stay on the profile and on the player's star total.
 */
export const SWARM_RETIRED_ROOMS = Object.freeze(['cinder_sluice', 'storm_lattice', 'asteroid_mill', 'the_hive']);
export const SWARM_RETIRED_ROOM_FALLBACK = 'helios_core';
export const SWARM_RETIRED_RULESET = 'scored';

export function isRetiredSwarmRoom(arenaId) {
  return typeof arenaId === 'string' && SWARM_RETIRED_ROOMS.includes(arenaId);
}

/** The room the current course plays for a stored room id: a retired room reads as the Foundry. */
export function swarmRoomFor(arenaId) {
  return isRetiredSwarmRoom(arenaId) ? SWARM_RETIRED_ROOM_FALLBACK : arenaId;
}

/** The ruleset the current course plays for a stored ruleset id: the old Gauntlet reads as Swarm. */
export function swarmRulesetFor(ruleset) {
  return ruleset === SWARM_RETIRED_RULESET ? 'swarm' : ruleset;
}

/** Every arena whose banked stars count toward the total: the live rooms, then the retired ones. */
const SWARM_STAR_ARENAS = Object.freeze([...SWARM_LADDER_ARENA_ORDER, ...SWARM_RETIRED_ROOMS]);

/** The arena's authored ladder seed, or null for a room with no ladder. */
export function swarmArcadeSeedFor(arenaId) {
  const seed = SWARM_ARCADE_SEEDS[arenaId];
  return Number.isInteger(seed) ? seed : null;
}

/** Total stars the profile has banked across every ladder arena, retired rooms included. */
export function swarmLadderStarTotal(ladder) {
  const arenas = ladder && typeof ladder === 'object' ? ladder.arenas : null;
  if (!arenas || typeof arenas !== 'object' || Array.isArray(arenas)) return 0;
  let total = 0;
  for (const arenaId of SWARM_STAR_ARENAS) {
    if (!Object.prototype.hasOwnProperty.call(arenas, arenaId)) continue;
    const rec = arenas[arenaId];
    const zones = rec && rec.zones;
    if (!zones || typeof zones !== 'object' || Array.isArray(zones)) continue;
    // Only zones whose boss can be cleared under the current wave cap may unlock a room.
    // Migration keeps later zone records so a future build can still read that history.
    for (let index = 0; index <= SWARM_LAST_CLEARABLE_ZONE; index += 1) {
      const z = zones[String(index)];
      total += Number.isInteger(z && z.stars) ? Math.max(0, Math.min(3, z.stars)) : 0;
    }
  }
  return total;
}

/**
 * Can the arena's ladder Play be launched? The earn law above: the Foundry is open;
 * Lagrange needs the Foundry's first zone cleared (the Iron Maw kill); Cryo needs any
 * room's second zone cleared (round 15 cleared). A room already entered stays open.
 * A room with no earn law (retired rooms, unknown ids) never opens through the ladder.
 */
export function swarmArenaIsUnlocked(ladder, arenaId) {
  const law = SWARM_ROOM_EARN_LAW[arenaId];
  if (!law) return false;
  if (law.kind === 'open') return true;
  const arenas = ladder && typeof ladder === 'object' ? ladder.arenas : null;
  const rec = arenas && typeof arenas === 'object' ? arenas[arenaId] : null;
  if (ladderArenaEntered(rec)) return true;
  // A fact-stamped room (applySwarmRoomFacts) stays open even though no cleared-span
  // row was ever written for the run that earned it.
  if (ladder && typeof ladder === 'object' && ladder.rooms && ladder.rooms[arenaId] === true) return true;
  if (law.kind === 'iron_maw_kill') return ladderZoneCleared(ladder, 'helios_core', 0);
  if (law.kind === 'round_15_clear') return ladderAnyZoneCleared(ladder, 1);
  return false;
}

/** Later zones keep their history, but only the course's own zones offer fresh starts. */
export function swarmLadderCheckpoint(rec) {
  return Number.isInteger(rec?.checkpoint) && rec.checkpoint > 0
    ? Math.min(rec.checkpoint, SWARM_LAST_CLEARABLE_ZONE) : 0;
}

/** The first wave of the chosen zone. */
export function swarmCheckpointStartWave(zoneIndex) {
  const idx = Number.isInteger(zoneIndex) && zoneIndex >= 0 ? zoneIndex : 0;
  return idx * SWARM_ZONE_LENGTH + 1;
}

/**
 * Every run starts at zero Scrap — a checkpoint start too (director, 2026-11-20; 04_SWARM.md §5).
 * A checkpoint is knowledge and a later door, never money. Kept as a function so the callers
 * (the launch award, the dev round route, the results line) stay one seam.
 */
export function swarmCheckpointPurseFor(zoneIndex) {
  void zoneIndex;
  return 0;
}

/** The `?swarmRound=N` developer route accepts the ladder's authored rounds, 1..30. */
export const SWARM_START_ROUND_MIN = 1;
export const SWARM_START_ROUND_MAX = 30;

/**
 * The `?swarmRound=N` developer route's start request: which round the run opens on and the
 * purse the opening armory gets. Any input clamps into 1..30; a non-numeric value falls back
 * to the ordinary opening. The purse is the same checkpoint purse a player-earned mid-ladder
 * start pays — "a typical run's purse at that point" (§6.2), the authored stand-in for the
 * sum of rounds 1..N-1's variable kill pays. Pure: same input, same answer.
 */
export function swarmStartAtRound(requested) {
  const parsed = Number(typeof requested === 'string' ? requested.trim() : requested);
  const startWave = Number.isFinite(parsed)
    ? Math.min(SWARM_START_ROUND_MAX, Math.max(SWARM_START_ROUND_MIN, Math.trunc(parsed)))
    : SWARM_START_ROUND_MIN;
  return {
    startWave,
    purse: swarmCheckpointPurseFor(swarmZoneIndexFor(startWave)),
  };
}

/** The chain that earns a zone's third star. Climbs so the late zones still ask for play. */
export function swarmZoneChainTarget(zoneIndex) {
  const idx = Number.isInteger(zoneIndex) && zoneIndex >= 0 ? zoneIndex : 0;
  return 12 + idx * 6;
}

/**
 * The star a finished zone awards. `deathsInZone` counts player defeats that landed inside
 * the zone's rounds — today a defeat ends the run (so a cleared zone always reads zero),
 * which is exactly the clause Second Wind flips when it ships: a spent revive inside the
 * zone takes the flawless star and leaves the other two.
 */
export function swarmZoneStars({ zoneIndex, deathsInZone = 0, bestChainInZone = 0 } = {}) {
  const flawless = (Number.isInteger(deathsInZone) ? deathsInZone : 0) === 0;
  const chain = Number.isFinite(bestChainInZone) ? bestChainInZone : 0;
  const stars = 1 + (flawless ? 1 : 0) + (chain >= swarmZoneChainTarget(zoneIndex) ? 1 : 0);
  return {
    stars,
    cleared: true,
    flawless,
    chainTarget: swarmZoneChainTarget(zoneIndex),
    chainHit: chain >= swarmZoneChainTarget(zoneIndex),
  };
}

/**
 * Ladder eligibility. A run counts only when it is THE ladder run: swarm ruleset, an
 * arena that has an authored seed, that seed, and none of the side-door flags (daily,
 * weekly mutator, practice, challenge mutators). A typed Custom seed is honest play that
 * simply does not pay stars.
 */
export function isSwarmLadderRun(source = {}) {
  const src = source && typeof source === 'object' ? source : {};
  const ruleset = src.ruleset || (src.run && src.run.ruleset) || null;
  const mode = src.mode || (src.recordRules && src.recordRules.mode) || ruleset;
  if (mode !== 'swarm' && ruleset !== 'swarm') return false;
  if (mode === 'practice') return false;
  const arenaId = src.arenaId || (src.run && src.run.arenaId) || null;
  const seed = Number.isInteger(src.seed) ? src.seed
    : (src.run && Number.isInteger(src.run.seed) ? src.run.seed : null);
  if (swarmArcadeSeedFor(arenaId) == null || seed !== swarmArcadeSeedFor(arenaId)) return false;
  if (typeof src.dailyDateKey === 'string' && src.dailyDateKey) return false;
  if (typeof src.weeklyMutatorId === 'string' && src.weeklyMutatorId) return false;
  // Challenge mutators rewrite the waves, so a mutator run is a custom contract even on the
  // arena's own seed. A ghost raced on the ladder seed is still the ladder — same waves,
  // same fight; the tape never touched generation.
  if (Array.isArray(src.mutators) && src.mutators.length > 0) return false;
  return true;
}

/** The ladder slice a fresh or migrated profile carries. */
export function emptySwarmLadder() {
  return { arenas: {} };
}

/**
 * Normalizer — preserve arena records the current build does not recognize so a newer saved
 * profile can round-trip through an older build. Unlock totals below count only current ladder
 * arenas; recognized zone rows keep only the fields this ladder owns.
 */
export function migrateSwarmLadder(raw) {
  const out = emptySwarmLadder();
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
  if (!src) return out;
  const arenas = src.arenas && typeof src.arenas === 'object' && !Array.isArray(src.arenas)
    ? src.arenas : {};
  for (const [arenaId, rec] of Object.entries(arenas)) {
    if (typeof arenaId !== 'string' || !arenaId || !rec || typeof rec !== 'object') continue;
    const zones = {};
    const srcZones = rec.zones && typeof rec.zones === 'object' && !Array.isArray(rec.zones)
      ? rec.zones : {};
    for (const [key, z] of Object.entries(srcZones)) {
      const idx = Number(key);
      if (!Number.isInteger(idx) || idx < 0 || !z || typeof z !== 'object') continue;
      zones[String(idx)] = {
        stars: Math.max(0, Math.min(3, Number.isInteger(z.stars) ? z.stars : 0)),
        bestChain: Number.isInteger(z.bestChain) && z.bestChain > 0 ? z.bestChain : 0,
      };
    }
    out.arenas[arenaId] = {
      zones,
      bestWave: Number.isInteger(rec.bestWave) && rec.bestWave > 0 ? rec.bestWave : 0,
      checkpoint: swarmLadderCheckpoint(rec),
    };
  }
  // Fact-stamped rooms (applySwarmRoomFacts) ride the slice beside the arenas; only
  // known rooms survive a round-trip, and an unstamped ladder keeps its old shape.
  const rooms = src.rooms && typeof src.rooms === 'object' && !Array.isArray(src.rooms)
    ? src.rooms : null;
  if (rooms) {
    const stamps = {};
    for (const arenaId of SWARM_LADDER_ARENA_ORDER) {
      if (rooms[arenaId] === true) stamps[arenaId] = true;
    }
    if (Object.keys(stamps).length) out.rooms = stamps;
  }
  return out;
}

/**
 * The union of two ladder slices (PLAY-IMPORT-KEEPS-STARS): an imported or concurrently
 * saved ladder can only ever add stars, chains, waves, checkpoints and room stamps —
 * never lower one. Both sides migrate first, so a legacy slice (no ladder at all) merges
 * into the current shape without disturbing the other side. Merging a slice with itself
 * returns the same slice.
 */
export function mergeSwarmLadder(a, b) {
  const la = migrateSwarmLadder(a);
  const lb = migrateSwarmLadder(b);
  const out = emptySwarmLadder();
  for (const arenaId of new Set([...Object.keys(la.arenas), ...Object.keys(lb.arenas)])) {
    const ra = la.arenas[arenaId];
    const rb = lb.arenas[arenaId];
    const zones = {};
    const zoneKeys = new Set([
      ...Object.keys(ra ? ra.zones : {}),
      ...Object.keys(rb ? rb.zones : {}),
    ]);
    for (const key of zoneKeys) {
      const za = ra && ra.zones[key] ? ra.zones[key] : { stars: 0, bestChain: 0 };
      const zb = rb && rb.zones[key] ? rb.zones[key] : { stars: 0, bestChain: 0 };
      zones[key] = {
        stars: Math.max(za.stars, zb.stars),
        bestChain: Math.max(za.bestChain, zb.bestChain),
      };
    }
    out.arenas[arenaId] = {
      zones,
      bestWave: Math.max(ra ? ra.bestWave : 0, rb ? rb.bestWave : 0),
      checkpoint: Math.max(ra ? ra.checkpoint : 0, rb ? rb.checkpoint : 0),
    };
  }
  const rooms = {};
  for (const arenaId of SWARM_LADDER_ARENA_ORDER) {
    if ((la.rooms && la.rooms[arenaId] === true) || (lb.rooms && lb.rooms[arenaId] === true)) {
      rooms[arenaId] = true;
    }
  }
  if (Object.keys(rooms).length) out.rooms = rooms;
  return out;
}

/**
 * Stamp the rooms a run earned by fact, not by cleared span (FND-PLAY-BETWEEN-RUNS):
 * the Iron Maw killed mid-round with the round left uncleared, and round 15 cleared
 * by a run that then retired (retirement files no ladder rows at all). The caller —
 * the Run Over plate, reading the live result — states the facts; this module owns
 * the stamp, and migration above owns keeping it. Pure: same slice, same answer.
 */
export function applySwarmRoomFacts(ladder, facts = {}) {
  const next = migrateSwarmLadder(ladder);
  const newly = [];
  const stamp = (arenaId) => {
    if (!next.rooms || typeof next.rooms !== 'object') next.rooms = {};
    if (next.rooms[arenaId] !== true) {
      next.rooms[arenaId] = true;
      newly.push(arenaId);
    }
  };
  if (facts && facts.ironMawKilled === true) stamp('lagrange_crucible');
  if (facts && facts.round15Cleared === true) stamp('cryo_drift');
  return { ladder: next, newly };
}

/**
 * The zones a run's clear span finished. `startWave` is where the run began (1, or a
 * checkpoint's first wave); `lastClearedWave` is the deepest round fully cleared — a zone
 * counts when its BOSS wave falls inside the span.
 */
export function swarmLadderZonesCleared(startWave, lastClearedWave) {
  const start = Number.isInteger(startWave) && startWave > 0 ? startWave : 1;
  const last = Number.isInteger(lastClearedWave) ? lastClearedWave : 0;
  if (last < start) return [];
  const firstZone = swarmZoneIndexFor(start);
  // A zone is cleared when its authored champion falls inside the clear span, not when the
  // tenth round does: the first champion is wave 5, then one a zone (5, 15, 25).
  const lastZone = Math.floor((last - SWARM_BOSS_FIRST) / SWARM_ZONE_LENGTH);
  const out = [];
  for (let z = firstZone; z <= lastZone; z++) out.push(z);
  return out;
}

/**
 * Apply a finished ladder run to the ladder slice. Pure — returns the next slice plus the
 * delta the results screen celebrates. Stars never decay: a worse attempt never loses one.
 */
export function applySwarmLadderResult(ladder, facts = {}) {
  const next = migrateSwarmLadder(ladder);
  const delta = { zones: {}, newStars: 0, newCheckpoint: null, arenaId: null };
  const arenaId = typeof facts.arenaId === 'string' ? facts.arenaId : null;
  if (!arenaId) return { ladder: next, delta };
  delta.arenaId = arenaId;
  const zoneChains = facts.zoneChains && typeof facts.zoneChains === 'object' ? facts.zoneChains : {};
  const zoneDeaths = facts.zoneDeaths && typeof facts.zoneDeaths === 'object' ? facts.zoneDeaths : {};
  const cleared = swarmLadderZonesCleared(facts.startWave, facts.lastClearedWave);
  const arena = next.arenas[arenaId] || { zones: {}, bestWave: 0, checkpoint: 0 };
  next.arenas[arenaId] = arena;
  const deepest = Number.isInteger(facts.deepestWave) ? facts.deepestWave : 0;
  if (deepest > arena.bestWave) arena.bestWave = deepest;
  let maxCleared = -1;
  for (const z of cleared) {
    const key = String(z);
    const prev = arena.zones[key] || { stars: 0, bestChain: 0 };
    const evald = swarmZoneStars({
      zoneIndex: z,
      deathsInZone: Number.isInteger(zoneDeaths[key]) ? zoneDeaths[key] : 0,
      bestChainInZone: Math.max(
        Number.isInteger(zoneChains[key]) ? zoneChains[key] : 0,
        prev.bestChain,
      ),
    });
    const stars = Math.max(prev.stars, evald.stars);
    const bestChain = Math.max(prev.bestChain,
      Number.isInteger(zoneChains[key]) ? zoneChains[key] : 0);
    arena.zones[key] = { stars, bestChain };
    delta.zones[key] = {
      stars,
      gained: stars - prev.stars,
      flawless: evald.flawless,
      chainHit: evald.chainHit,
      chainTarget: evald.chainTarget,
    };
    delta.newStars += Math.max(0, stars - prev.stars);
    maxCleared = Math.max(maxCleared, z);
  }
  const checkpoint = Math.min(maxCleared + 1, SWARM_LAST_CLEARABLE_ZONE);
  if (checkpoint > arena.checkpoint) {
    arena.checkpoint = checkpoint;
    delta.newCheckpoint = {
      zoneIndex: arena.checkpoint,
      startWave: swarmCheckpointStartWave(arena.checkpoint),
      purse: swarmCheckpointPurseFor(arena.checkpoint),
    };
  }
  return { ladder: next, delta };
}

/**
 * The armory's next-round card (§6.5): body count, archetypes, any newcomer, the event
 * card, the boss — all of it already authored on the plan. Pure: same inputs, same card.
 */
export function swarmRoundPreview({ arenaId, wave, seed } = {}) {
  const w = Number.isInteger(wave) && wave > 0 ? wave : 1;
  const block = swarmPlanBlock(w, undefined, undefined, arenaId, seed);
  const zone = swarmZoneFor(w);
  // Names map the whole roster, not just the unlocked slice — a cast round may field a
  // silhouette ahead of its roster clock, and the card should still name it properly.
  const names = new Map(SWARM_ROSTER.map((entry) => [entry.enemyId, entry.name]));
  const roster = (block.roster || [])
    .map((entry) => names.get(entry.enemyId) || entry.enemyId)
    .filter(Boolean);
  // The roster is the unlocked catalog, not the encounter manifest. Brief only the actual
  // newcomer selected for this authored wave so the armory does not claim every prior threat returns.
  const specialistEntry = block.newcomer && swarmSpecialistBriefForEnemy(block.newcomer.enemyId)
    ? block.newcomer : null;
  const specialistBrief = specialistEntry ? {
    ...swarmSpecialistBriefForEnemy(specialistEntry.enemyId),
  } : null;
  const event = swarmEventFor({ arenaId, wave: w, seed });
  const course = swarmCourseFor(w, arenaId);
  return {
    wave: w,
    zone,
    killTarget: block.killTarget,
    concurrent: block.concurrent,
    roster,
    newcomer: block.newcomer ? block.newcomer.name : null,
    specialistBrief,
    boss: block.boss ? { label: block.bossLabel, line: block.bossLine } : null,
    event: event ? { name: event.name, telegraph: event.telegraph } : null,
    // G08-02 — the Pit's authored round identity: name, twist, and the card it deals.
    course: course ? { round: course.round, name: course.name, twist: course.twist, twistId: course.twistId,
      question: course.question } : null,
  };
}
