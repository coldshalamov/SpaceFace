// Pure Survival wave planner (CRU-010).
// Intent only: no bus, registry, state, DOM, I/O, or spawnBudget import.
// Same input → same output. Never mutates the input.

import { mulberry32 } from '../core/rng.js';
import { ironKrakenForSwarmWave } from '../data/ironKraken.js';
import {
  SPAWN_BUDGET_DEFAULT_MAX,
  SPAWN_BUDGET_HARD_MAX,
  SURVIVAL_ARC_LENGTH,
  SURVIVAL_TEMPLATE_BLOCK,
  actIndexForWave,
  composeArcWave,
  composeEndlessWave,
  difficultyForWave,
  templateWaveOf,
} from '../data/survivalActs.js';
import { survivalArenaById } from '../data/survivalArenas.js';
import {
  SURVIVAL_GATE_GROUPS,
  SURVIVAL_WAVE_SCHEMA_VERSION,
  SURVIVAL_WAVES,
  peakConcurrentDemand,
  validateWaveRecipe,
} from '../data/survivalWaves.js';
import {
  SWARM_CLEANUP_TICKS,
  SWARM_ROSTER,
  SWARM_RULESET,
  SWARM_SPAWN_CAP,
  SWARM_WAVE_DURATION_TICKS,
  isSwarmDraftWave,
  isSwarmRefitWave,
  SWARM_ACT_ROUNDS,
  SWARM_DEBUT_DISTANCE,
  SWARM_DEBUT_TICKS,
  SWARM_MASS_GAP_CLOSE_TICKS,
  SWARM_MASS_GAP_FODDER_SCALE,
  SWARM_MASS_GAP_ROCK_RADIUS,
  SWARM_MASS_GAP_WALL_DISTANCE,
  SWARM_MASS_GAP_WALL_ROCKS,
  SWARM_FODDER_ROLES,
  isSwarmBossWave,
  isSwarmMassGapWave,
  swarmActFor,
  swarmActIssues,
  swarmActPackages,
  swarmArenaPhase,
  swarmArenaRoom,
  swarmCastPackages,
  swarmCastStreamFor,
  swarmFodderRoster,
  swarmFreeGateFor,
  swarmLevel,
  swarmNewcomerFor,
  swarmWallPickFor,
  swarmOpeningCount,
  swarmCastQuota,
  swarmOpeningPackages,
  swarmPlanBlock,
  swarmRosterFor,
  swarmRewards,
  swarmWaveOf,
} from '../data/swarmMode.js';
import { swarmCastIssues } from '../data/swarmCourseCast.js';
import { foundryCourseFor, swarmCourseFor } from '../data/swarmCourse.js';
import { SWARM_EVENT_BY_ID } from '../data/swarmEvents.js';
import { swarmTwistFor, SWARM_EMG_SECONDS, SWARM_QUIET_HOLD_TICKS } from '../data/swarmTwists.js';
import { swarmStakeFor } from '../data/swarmStakes.js';
import { normalizeThreatIds, swarmThreatPressureMult } from '../data/swarmThreats.js';
import { CRUCIBLE_REEF_LAYOUT_ID, CRUCIBLE_SLALOM_WELL_COUNT } from '../data/survivalMutators.js';
import {
  CIRCUIT_DEFEND_TICKS, CIRCUIT_ESCORT_SPEED, CIRCUIT_SURVIVE_TICKS, circuitBossFor,
} from './survivalCircuit.js';

// Binding ranges from spaceface.combatLabSetup.v1 (seed 1..0xffffffff, wave 1..999).
// Authored recipes exist for template waves 1–10 per live arena. The thirty-wave
// arc remaps waves 11–30 onto that template. Waves in 31..999 are in-range
// input and return the documented error — they are not silently remapped.
const SEED_MIN = 1;
const SEED_MAX = 0xffffffff;
const WAVE_MIN = 1;
const WAVE_MAX = 999;

export const WAVE_PLAN_ERROR = 'invalid_input';

const HEAVY_ROLES = new Set(['anchor', 'elite']);
const FODDER_ENEMIES = new Set(['wasp_swarmer', 'choir_zealot']);
const HEAVIES_ONLY_FALLBACK = Object.freeze({ role: 'anchor', enemyId: 'bruiser_brawler' });
const SWARM_NAME_BY_ID = new Map(SWARM_ROSTER.map((entry) => [entry.enemyId, entry.name]));
// fromWave: 1 — the mutator fields heavies from the first wave, matching applyHeaviesOnly's
// wave-agnostic package rewrite; pickSwarmArchetype honors a plan-declared unlock timing.
const HEAVIES_ONLY_ROSTER = Object.freeze([
  { enemyId: 'bruiser_brawler', role: 'anchor', weight: 6, fromWave: 1 },
  { enemyId: 'corsair_raider', role: 'elite', weight: 4, fromWave: 1 },
  { enemyId: 'field_anchor_controller', role: 'anchor', weight: 3, fromWave: 1 },
]);

function mutatorList(mutators) {
  return Array.isArray(mutators) ? mutators : [];
}

function isHeavyPackage(pkg) {
  if (!pkg) return false;
  if (pkg.role === 'mass') return false;
  if (FODDER_ENEMIES.has(pkg.enemyId)) return false;
  return HEAVY_ROLES.has(pkg.role);
}

function applyHeaviesOnly(packages) {
  if (!Array.isArray(packages)) return [];
  return packages.map((pkg) => {
    if (isHeavyPackage(pkg)) {
      return { ...pkg };
    }
    const next = { ...pkg, role: HEAVIES_ONLY_FALLBACK.role, enemyId: HEAVIES_ONLY_FALLBACK.enemyId };
    return next;
  });
}

function decorateWeeklyPlan(plan, mutators) {
  if (!plan || plan.ok === false) return plan;
  const list = mutatorList(mutators);
  if (list.includes('gravity_slalom')) plan.wellCount = CRUCIBLE_SLALOM_WELL_COUNT;
  if (list.includes('reef')) plan.reefLayoutId = CRUCIBLE_REEF_LAYOUT_ID;
  return plan;
}

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function issue(path, message) {
  return { path, message };
}

function invalid(issues) {
  return { ok: false, error: WAVE_PLAN_ERROR, issues };
}

export function isCombatLabSeed(value) {
  return Number.isInteger(value) && value >= SEED_MIN && value <= SEED_MAX;
}

function isCombatLabWave(value) {
  return Number.isInteger(value) && value >= WAVE_MIN && value <= WAVE_MAX;
}

/**
 * Mix (seed, arenaId, wave, act) into a uint32 stream seed.
 * Wave is mixed independently of the run seed so two waves of the same run
 * never share a mulberry32 stream.
 */
export function wavePlanStreamSeed(seed, arenaId, wave, act) {
  const label = `survival-wave-plan-v1|${arenaId}|w${wave}|a${act}`;
  let h = (seed >>> 0) ^ 0x9e3779b9;
  for (let i = 0; i < label.length; i++) {
    h = Math.imul(h ^ label.charCodeAt(i), 0x01000193);
  }
  h = (h ^ Math.imul(wave, 0x85ebca6b) ^ Math.imul(act, 0xc2b2ae35)) >>> 0;
  return h || 1;
}

function pickGate(rng, authored) {
  if (rng() < 0.5) return authored;
  const index = Math.floor(rng() * SURVIVAL_GATE_GROUPS.length);
  return SURVIVAL_GATE_GROUPS[index] || authored;
}

function clonePackage(pkg, gateGroup) {
  const count = pkg.count;
  const batchSize = Number.isInteger(pkg.batchSize) ? pkg.batchSize : count;
  const batchGapTicks = Number.isInteger(pkg.batchGapTicks) ? pkg.batchGapTicks : 0;
  return {
    atTick: pkg.atTick,
    gateGroup,
    role: pkg.role,
    enemyId: pkg.enemyId,
    count,
    batchSize,
    batchGapTicks,
    ...(Number.isFinite(pkg.weaponDamageMult) ? { weaponDamageMult: pkg.weaponDamageMult } : {}),
  };
}

function expandSchedule(packages) {
  const entries = [];
  for (let packageIndex = 0; packageIndex < packages.length; packageIndex++) {
    const pkg = packages[packageIndex];
    let remaining = pkg.count;
    let tick = pkg.atTick;
    const batchSize = pkg.batchSize;
    const gap = pkg.batchGapTicks;
    while (remaining > 0) {
      const n = Math.min(batchSize, remaining);
      const entry = {
        atTick: tick,
        gateGroup: pkg.gateGroup,
        role: pkg.role,
        enemyId: pkg.enemyId,
        count: n,
        packageIndex,
      };
      // Champion marker, carried only when a package sets it. Authored arc packages never do, so
      // an arc schedule is byte-identical to what it always was.
      if (pkg.chaffSurge === true) entry.chaffSurge = true;
      if (pkg.champion === true) entry.champion = true;
      if (pkg.lesson === true) entry.lesson = true;
      if (pkg.debut === true) entry.debut = true;
      if (pkg.wall === true) entry.wall = true;
      if (pkg.staged === true) entry.staged = true;
      if (pkg.rideFreight === true) entry.rideFreight = true;
      if (pkg.afterOpeningBeat === true) entry.afterOpeningBeat = true;
      if (Number.isInteger(pkg.atOwedLeft)) { entry.atOwedLeft = pkg.atOwedLeft; entry.closerLine = pkg.closerLine; }
      else if (pkg.closerLine) entry.closerLine = pkg.closerLine;
      if (typeof pkg.characterScoreId === 'string') entry.characterScoreId = pkg.characterScoreId;
      if (Number.isFinite(pkg.distance)) entry.distance = pkg.distance;
      if (Number.isFinite(pkg.weaponDamageMult)) entry.weaponDamageMult = pkg.weaponDamageMult;
      entries.push(entry);
      remaining -= n;
      if (remaining > 0) tick += gap;
    }
  }
  entries.sort((a, b) => {
    if (a.atTick !== b.atTick) return a.atTick - b.atTick;
    return a.packageIndex - b.packageIndex;
  });
  return entries;
}

function draftExpectationFor(wave) {
  const blockPos = templateWaveOf(wave);
  if (blockPos === SURVIVAL_TEMPLATE_BLOCK) return { kind: 'refit', choices: null };
  return { kind: 'draft', choices: 3 };
}

function uniqueRoles(packages) {
  const roles = [];
  const seen = new Set();
  for (const pkg of packages) {
    if (seen.has(pkg.role)) continue;
    seen.add(pkg.role);
    roles.push(pkg.role);
  }
  return roles;
}

function applyBuildPressure(packages, blockingRoles, buildSummary, blockPos) {
  if (blockPos !== 9 || !isPlainObject(buildSummary)) {
    return { packages, blockingRoles };
  }
  const dominant = buildSummary.dominant;
  if (typeof dominant !== 'string') return { packages, blockingRoles };
  const next = packages.map((pkg) => ({
    atTick: pkg.atTick,
    gateGroup: pkg.gateGroup,
    role: pkg.role,
    enemyId: pkg.enemyId,
    count: pkg.count,
    batchSize: pkg.batchSize,
    batchGapTicks: pkg.batchGapTicks,
  }));
  if (dominant === 'orbit') {
    for (const pkg of next) {
      if (pkg.role === 'reach') pkg.enemyId = 'quiet_ghost';
    }
  } else if (dominant === 'collision') {
    for (const pkg of next) {
      if (pkg.role === 'support') {
        pkg.role = 'anchor';
        pkg.enemyId = 'field_anchor_controller';
      }
    }
  } else if (dominant === 'chain') {
    for (const pkg of next) {
      if (pkg.role === 'reach') pkg.enemyId = 'pd_screen_escort';
    }
  }
  const spawned = new Set(next.map((pkg) => pkg.role));
  const roles = [];
  for (const role of blockingRoles) {
    if (spawned.has(role) && !roles.includes(role)) roles.push(role);
  }
  for (const role of spawned) {
    if (!roles.includes(role)) roles.push(role);
  }
  return { packages: next, blockingRoles: roles };
}

function applyDifficulty(packages, difficulty) {
  const steps = Number.isFinite(difficulty) ? Math.max(0, Math.floor(difficulty - 1)) : 0;
  if (steps === 0) return packages;
  return packages.map((pkg) => ({
    ...pkg,
    batchGapTicks: Math.max(0, pkg.batchGapTicks - steps * 15),
  }));
}

function applyMutators(arenaPhase, mutators) {
  if (!Array.isArray(mutators)) return arenaPhase;
  for (const mutator of mutators) {
    if (mutator === 'shutter_alternating') return 'shutter_alternating';
  }
  return arenaPhase;
}

function stableStringify(value) {
  if (value === null) return 'null';
  const type = typeof value;
  if (type === 'number') {
    if (!Number.isFinite(value)) return 'null';
    return JSON.stringify(value);
  }
  if (type === 'boolean' || type === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    let out = '[';
    for (let i = 0; i < value.length; i++) {
      if (i > 0) out += ',';
      out += stableStringify(value[i]);
    }
    return `${out}]`;
  }
  if (type === 'object') {
    const keys = Object.keys(value).sort();
    let out = '{';
    for (let i = 0; i < keys.length; i++) {
      if (i > 0) out += ',';
      const key = keys[i];
      out += JSON.stringify(key);
      out += ':';
      out += stableStringify(value[key]);
    }
    return `${out}}`;
  }
  return 'null';
}

export function hashSemanticWavePlan(plan) {
  const semantic = plan && plan.ok === false
    ? { error: plan.error, issues: plan.issues, ok: false }
    : {
        arenaPhase: plan && plan.arenaPhase,
        roomMachines: plan && plan.roomMachines,
        completionRules: plan && plan.completionRules,
        draftExpectation: plan && plan.draftExpectation,
        id: plan && plan.id,
        objective: plan && plan.objective,
        packages: plan && plan.packages,
        rewards: plan && plan.rewards,
        schedule: plan && plan.schedule,
        swarm: plan && plan.swarm,
      };
  const str = stableStringify(semantic);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function resolvePlanMode(input) {
  if (!isPlainObject(input)) return 'arc';
  const ruleset = typeof input.ruleset === 'string' ? input.ruleset : '';
  const mode = typeof input.mode === 'string' ? input.mode : '';
  if (mode === SWARM_RULESET || ruleset === SWARM_RULESET) return SWARM_RULESET;
  if (mode === 'endless' || ruleset === 'endless') return 'endless';
  return 'arc';
}

/**
 * A swarm wave is GENERATED, not looked up: there is no authored recipe and no last wave.
 * It still returns the ordinary plan shape — `schedule`, `completionRules`, `arenaPhase`,
 * `rewards` — so every existing consumer (survivalWave, survivalArena, survivalAnnounce, the
 * results screen) keeps working without a swarm-shaped branch of its own. The one addition is
 * `plan.swarm`, the block that describes the reinforcement stream.
 *
 * Completion here is a FINITE COHORT — the wave owes `swarm.killTarget` bodies and closes when
 * every admitted body has resolved, so a fast clear earns the shop early instead of waiting out
 * a timer, and a living champion holds its round open rather than being abandoned by a clock.
 * `blockingRoles` stays empty on purpose: no single straggler class gates the wave, the cohort
 * itself does. `durationTicks` rides the plan only as the fallback envelope for legacy timed
 * saves replayed through old plans.
 *
 * SF-072 — the room reads the run's build and leans on the roles that TEST it, never the ones
 * that forbid it. A massline build meets more anchors (hulls too heavy to sling carelessly) and
 * line-cutters; a gunnery build meets reach and fast closers; a pack-killer build meets screens
 * and hulls that shrug a spread. The share moves by a bounded factor — every unlocked role keeps
 * its seat, so the wave's own roster is still the wave. The champion stays authored: boss
 * packages never reroll on the player's shopping list.
 */
const SWARM_PRESSURE_WEIGHT_SCALE = 1.5;
const SWARM_PRESSURE_ROLES = Object.freeze({
  collision: Object.freeze(['anchor', 'control']),
  orbit: Object.freeze(['reach', 'elite']),
  chain: Object.freeze(['support', 'anchor']),
});
const SWARM_PRESSURE_LINE = Object.freeze({
  collision: 'The pack brought anchors for the rope.',
  orbit: 'The pack brought reach for the orbit.',
  chain: 'The pack brought screens for the volley.',
});

function biasSwarmRosterForBuild(roster, dominant) {
  const testing = SWARM_PRESSURE_ROLES[dominant];
  if (!testing || !Array.isArray(roster)) return null;
  const focus = new Set(testing);
  let bent = false;
  const next = roster.map((entry) => {
    const weight = Number(entry && entry.weight) || 0;
    if (!entry || !focus.has(entry.role) || !(weight > 0)) return { ...entry };
    bent = true;
    return { ...entry, weight: weight * SWARM_PRESSURE_WEIGHT_SCALE };
  });
  return bent ? next : null;
}

function planSwarmWave({ seed, arenaId, wave, rng, mutators, buildSummary, swarmStake, swarmThreats, circuitRound, foundryLevel }) {
  const w = swarmWaveOf(wave);
  const list = mutatorList(mutators);
  const stake = swarmStakeFor(swarmStake);
  // SWARM-06: the Threat wager's room half lands here — Thick Pack multiplies pressure exactly
  // like a stake leg (concurrency and quota, never stats), and its product with the stake is
  // what the wave owner paces off. The purse trim lives at launch (the wallet the armory opens
  // with), the body stamps live in the swarm-elites runtime; this file owns the ROOM.
  const threats = normalizeThreatIds(swarmThreats);
  let pressure = stake.pressure * swarmThreatPressureMult(threats);
  if (circuitRound && Number(circuitRound.pressureMul) > 0 && circuitRound.pressureMul !== 1) {
    pressure *= circuitRound.pressureMul;
  }
  const dominant = isPlainObject(buildSummary) && typeof buildSummary.dominant === 'string'
    ? buildSummary.dominant
    : null;
  const heaviesOnly = list.includes('heavies_only');
  // C01-04 — the course's cast table authors the mix on rounds 1–30: its row owns the opening
  // packages and the stream outright, so the generated helpers that would otherwise fight it
  // (the roster-clock debut, the mass-gap wall, the kraken cameo, the mooring_line act) all
  // yield on cast waves. The mutator and the Circuit still own their rooms outright —
  // heavies_only and a journey round suppress the cast exactly like they suppress the act.
  // A round of the staged Foundry level has its own row (src/data/foundryStageCast.js) in place of the arena's.
  const staged = !heaviesOnly && !circuitRound ? foundryCourseFor(foundryLevel, w) : null;
  const course = staged ?? (!heaviesOnly && !circuitRound ? swarmCourseFor(w, arenaId) : null);
  const cast = course?.cast ?? null;
  if (cast) {
    const castIssues = swarmCastIssues(w);
    if (castIssues.length) return invalid(castIssues);
  }
  const biasedRoster = dominant && !heaviesOnly
    ? biasSwarmRosterForBuild(cast ? swarmCastStreamFor(w, cast) : swarmRosterFor(w), dominant)
    : null;
  // SF-062 — the mass-and-gap round. A light-pursuer opening is ammunition first; the wall and
  // its late heavies turn one side of the room into a corridor the player navigates or breaks.
  // The mutator owns the room outright, so heavies_only suppresses the shape entirely; the
  // course cast owns it on authored rounds — a cast row's own arrivals are the corridor.
  const massGap = !heaviesOnly && !cast && isSwarmMassGapWave(w);
  // SF-068 — a boss round's reduced swarm is ammunition, not chores: the champion is the work,
  // so its opening chaff draws from the same light bodies the mass-gap wall feeds — the shapes
  // the room's berm, mines and pull can actually turn on the boss. heavies_only owns outright.
  //
  // SWARM-08 B5 — a Circuit round carries its own descriptor. Its boss override replaces the
  // cadence champion: `null` on ordinary/survive rounds (no cadence boss), the authored row on a
  // boss round. Everything else about the wave is still the ordinary generated swarm.
  const bossOverride = circuitRound
    ? (circuitRound.bossId ? circuitBossFor(circuitRound.bossId) : null)
    : undefined;
  const bossWave = !heaviesOnly && (bossOverride === undefined ? isSwarmBossWave(w) : bossOverride != null);
  const fodderRoster = (massGap || bossWave) && swarmFodderRoster(w).length > 0
    ? swarmFodderRoster(w)
    : null;
  // SF-064 — a specialist's first wave stages one readable arrival: its tell lands alone on its
  // own bearing a beat after the opening burst, before the stream mixes it with other bodies.
  // The debut is a function of the wave number alone — no tutorial state, and later waves field
  // the same archetype through the ordinary roster like everything else.
  const newcomer = swarmNewcomerFor(w);
  // On a cast wave the row's own `debut:` flags are the first sightings — the clock's
  // newcomer may not even be fielded by the cast, so the generated debut machinery stays off.
  const debuting = !cast && !!newcomer && w === newcomer.fromWave;
  // NXB-017 — the three-round act authors the opening recipe outright on its three slots
  // (waves 25–27 carry no debut, mass-gap or boss flag, so nothing else competes for them).
  // The mutator owns the room outright: heavies_only suppresses the act exactly like the wall.
  const act = !heaviesOnly ? swarmActFor(w) : null;
  if (act) {
    const actIssues = swarmActIssues(w);
    if (actIssues.length) return invalid(actIssues);
  }
  const openingRoster = debuting
    ? (fodderRoster || biasedRoster || swarmRosterFor(w))
      .filter((entry) => entry.enemyId !== newcomer.enemyId)
    : (fodderRoster || biasedRoster || undefined);
  let packages = cast
    ? swarmCastPackages(w, bossOverride, cast)
    : act
      ? swarmActPackages(w, seed)
      : swarmOpeningPackages(w, rng, openingRoster, bossOverride, seed);
  if (debuting) {
    // The debut is one of the wave's bodies, not an extra: hand its seat back from the largest
    // ordinary group so the opening budget stays exactly what the pressure math asked for.
    let donor = null;
    for (const pkg of packages) {
      if (pkg.champion || pkg.debut || pkg.wall || !(pkg.count > 1)) continue;
      if (!donor || pkg.count > donor.count) donor = pkg;
    }
    if (donor) {
      donor.count -= 1;
      donor.batchSize = Math.max(1, Math.min(donor.batchSize || donor.count, donor.count));
    }
    // Its own bearing, guaranteed: the first gate no package in this wave already uses.
    const debutGate = swarmFreeGateFor(w, packages.map((pkg) => pkg.gateGroup));
    packages.push({
      atTick: SWARM_DEBUT_TICKS,
      gateGroup: debutGate,
      role: newcomer.role,
      enemyId: newcomer.enemyId,
      count: 1,
      batchSize: 1,
      batchGapTicks: 0,
      debut: true,
      distance: SWARM_DEBUT_DISTANCE,
    });
  }
  let massGapBlock = null;
  if (massGap) {
    // The wall takes the first gate no arrival already uses, and its heavies pour through it
    // LATE — the corridor closes after the fodder is already on the board. `wall: true` owes
    // the batch like a champion: the lesson dies if concurrency quietly drops it.
    const wallGate = swarmFreeGateFor(w, packages.map((pkg) => pkg.gateGroup));
    // A debuting newcomer never doubles as wall muscle — its first sighting is the solo
    // arrival, not a 2-pack half a second later (debut waves 6/18 would otherwise collide).
    const wallPick = swarmWallPickFor(w, debuting ? newcomer.enemyId : null);
    if (wallPick) {
      packages.push({
        atTick: SWARM_MASS_GAP_CLOSE_TICKS,
        gateGroup: wallGate,
        role: wallPick.role,
        enemyId: wallPick.enemyId,
        count: 2,
        batchSize: 2,
        batchGapTicks: 0,
        wall: true,
        // Materialize beyond the chord — the muscle pours through the gaps it just installed,
        // on the far side of the wall line, never stacked on the player side of it.
        distance: SWARM_MASS_GAP_WALL_DISTANCE + 60,
      });
    }
    // Two navigable gaps, always — but never the same two slots twice in a row for a seed.
    massGapBlock = {
      gate: wallGate,
      distance: SWARM_MASS_GAP_WALL_DISTANCE,
      rocks: SWARM_MASS_GAP_WALL_ROCKS,
      gapSlots: [1 + Math.floor(rng() * 3), 5 + Math.floor(rng() * 3)],
      rockRadius: SWARM_MASS_GAP_ROCK_RADIUS,
      heavyEnemyId: wallPick ? wallPick.enemyId : null,
    };
  }
  // The mutator owns the whole room, debut included: the newcomer's staged arrival still lands
  // alone on its own bearing, but its body joins the heavies like every other package.
  if (heaviesOnly) packages = applyHeaviesOnly(packages);
  // Course round 1 fields its authored cast at every stake ("ten Wasps", three first).
  // A stage deals its written count at every stake, and all of it is in the schedule.
  const castQuota = staged ? swarmOpeningCount(packages) : swarmCastQuota(w, cast);
  if (pressure !== 1 && !castQuota) {
    // Pressure scales the opening burst itself, not just the ceiling it fills under: champion
    // bodies are owed exactly as authored (a wing of one is never scaled to zero) and the
    // debut stays one readable arrival, while the chaff groups thin or thicken with the
    // contract. batchSize follows count — in an opening package one batch is one group.
    packages = packages.map((pkg) => (pkg && (pkg.champion === true || pkg.debut === true)
      ? pkg
      // A round's closer is always one ship. A thinner round holds it back until fewer are left.
      : pkg && Number.isInteger(pkg.atOwedLeft)
        ? { ...pkg, atOwedLeft: Math.max(1, Math.round(pkg.atOwedLeft * Math.min(1, pressure))) }
        : { ...pkg, count: Math.max(1, Math.round(pkg.count * pressure)), batchSize: Math.max(1, Math.round(pkg.count * pressure)) }));
    // The spawn budget stays the hard authority: an over-asked burst trims its tail packages
    // rather than passing the overflow to dispatch, where a refused batch is dropped not owed.
    let burst = swarmOpeningCount(packages);
    for (let i = packages.length - 1; i >= 0 && burst > SPAWN_BUDGET_DEFAULT_MAX; i--) {
      const pkg = packages[i];
      if (!pkg || pkg.champion === true || pkg.debut === true || Number.isInteger(pkg.atOwedLeft)) continue;
      const trim = Math.min(pkg.count - 1, burst - SPAWN_BUDGET_DEFAULT_MAX);
      if (trim > 0) { pkg.count -= trim; pkg.batchSize = pkg.count; burst -= trim; }
    }
  }
  // Character heavies have their own finite seat. Weighted roster picks would turn a
  // readable eight-arm arrival into a random three-Kraken reinforcement pack.
  const character = !heaviesOnly && !circuitRound && !bossWave && !debuting && !act && !massGap && !cast
    ? ironKrakenForSwarmWave(w) : null;
  let characterLanded = false;
  if (character) {
    let donor = null;
    for (const pkg of packages) {
      if (pkg.champion || pkg.debut || pkg.wall || pkg.staged || !(pkg.count > 1)) continue;
      if (!donor || pkg.count > donor.count) donor = pkg;
    }
    if (donor) {
      donor.count -= 1;
      donor.batchSize = Math.max(1, Math.min(donor.batchSize || donor.count, donor.count));
      packages.push({ atTick: SWARM_DEBUT_TICKS, gateGroup: swarmFreeGateFor(w, packages.map(pkg => pkg.gateGroup)),
        role: 'elite', enemyId: character.enemyId, count: 1, batchSize: 1, batchGapTicks: 0,
        staged: true, distance: character.spawnDistance, characterScoreId: character.scoreId });
      characterLanded = true;
    }
  }
  // C01-05 — the course twist rewires the authored packages for its round. These are plan-
  // level edits: the schedule still expands, spaces and dispatches through the same wave
  // owner, so a twist never spawns behind the budget's back.
  const twist = swarmTwistFor(w);
  if (twist && twist.id === 'delivery') {
    // Delivery: the round's Reaver package does not gate in — it rides the first freight
    // string in, latched to the containers, and steps off at the lane midpoint.
    for (const pkg of packages) {
      if (pkg.enemyId === 'reaver_pirate') { pkg.rideFreight = true; break; }
    }
  } else if (twist && twist.id === 'tailgate') {
    // Tailgate: the round's heavy does not gate in either — it rides the first freight
    // string through the room, so the only way to hit it is from the lane.
    let heavy = null;
    for (const pkg of packages) {
      if (pkg.enemyId === 'bruiser_brawler') { heavy = pkg; if (pkg.staged === true) break; }
    }
    if (heavy) heavy.rideFreight = true;
  } else if (twist && twist.id === 'everything_must_go') {
    // Everything Must Go: the authored opening stands (the 24-body burst cap is the
    // room's own law) — the doubling rides the reinforcement stream instead; the
    // quota and pressure edits land on the swarm block below.
  } else if (twist && twist.id === 'quiet') {
    // Quiet: the whole authored schedule lands on the far side of the 40 s hold, so the
    // gates all open together instead of trickling. The opening-spacing pass only pushes
    // distinct ticks further apart, so the uniform shift survives verbatim.
    packages = packages.map((pkg) => ({ ...pkg, atTick: pkg.atTick + SWARM_QUIET_HOLD_TICKS }));
  }
  const surge = !circuitRound && !heaviesOnly && SWARM_EVENT_BY_ID.chaff_surge.rounds.includes(w)
    ? SWARM_EVENT_BY_ID.chaff_surge : null;
  // The sale runs as long as its banner and its countdown say.
  const surgeTicks = twist?.id === 'everything_must_go' ? SWARM_EMG_SECONDS * 60 : SWARM_WAVE_DURATION_TICKS;
  const schedule = expandSchedule(packages);
  if (surge) {
    const surgePackage = { atTick: surgeTicks - surge.leadTicks,
      gateGroup: packages[0].gateGroup, enemyId: surge.enemyId, role: surge.role,
      count: surge.count, batchSize: 1, batchGapTicks: surge.intervalTicks, chaffSurge: true };
    for (const entry of expandSchedule([surgePackage])) {
      entry.packageIndex = packages.length;
      schedule.push(entry);
    }
    schedule.sort((a, b) => a.atTick - b.atTick || a.packageIndex - b.packageIndex);
  }
  const opening = swarmOpeningCount(packages);
  const swarm = swarmPlanBlock(w, bossOverride, cast, arenaId, seed);
  if (staged) {
    swarm.foundryStage = staged.foundryStage;
    swarm.killTarget = castQuota;
    // A slow pilot meets the next pack on top of the last: the room never holds a stage's ship back.
    swarm.concurrent = Math.max(swarm.concurrent, castQuota);
    swarm.newcomer = { enemyId: cast.newcomer, name: SWARM_NAME_BY_ID.get(cast.newcomer) };
    // The drawing side makes these ready too. They come only while the stage's wall still stands.
    if (cast.late.length) swarm.late = cast.late.map(({ enemyId, count }) => ({ enemyId, count }));
  }
  if (twist && twist.id === 'everything_must_go' && Number.isInteger(swarm.killTarget) && swarm.killTarget > 0) {
    // The quota doubles — the round owes twice the bodies it sells.
    swarm.killTarget *= 2;
  }
  if (characterLanded) swarm.character = { enemyId: character.enemyId, scoreId: character.scoreId,
    name: character.name, variant: character.variant };
  if (biasedRoster) {
    // Past round 30 the block's shares carry the round's named twist, so the build bends those.
    swarm.roster = biasSwarmRosterForBuild(swarm.roster, dominant);
    swarm.pressureLine = SWARM_PRESSURE_LINE[dominant] || null;
    swarm.buildPressure = dominant;
  }
  if (massGapBlock) {
    swarm.massGap = massGapBlock;
    swarm.wallLine = 'A wall is closing on the room — mind the gaps.';
  }
  if (act) {
    // NXB-017 — the act block is how the announce names the round's question. Quota,
    // concurrency, draft and clear law are untouched: the act rewrote the recipe, not the
    // rules the wave runs under.
    swarm.act = {
      id: act.id,
      round: act.round,
      rounds: SWARM_ACT_ROUNDS,
      question: act.question,
    };
    // LW-04 — an act may author a finite simultaneous-fire budget: the wave owner clears
    // at most this many cohort hulls to fire at once (see _shapeSwarmFire), instead of the
    // wave table's number. Absent or non-positive is the legacy cap, byte-identical.
    if (Number.isInteger(act.shooterCap) && act.shooterCap > 0) {
      swarm.shooterCap = act.shooterCap;
    }
  }
  // The ammunition bend is not only the wall's: a boss round's stream keeps feeding light
  // bodies too (SF-068), so the champion's room never reads as a heavy-escort checklist —
  // and an act round's stream keeps the loose-mass lesson supplied the same way.
  // Build pressure still wins when it is live — the read on the run's build outranks either.
  if (!cast && (massGapBlock || bossWave || (act && act.streamBias === 'fodder')) && !biasedRoster) {
    // Bent from the block's own shares, so the round's named twist stays in them.
    swarm.roster = swarm.roster.map((entry) => (SWARM_FODDER_ROLES.includes(entry.role)
      ? { ...entry, weight: entry.weight * SWARM_MASS_GAP_FODDER_SCALE } : entry));
  }
  if (heaviesOnly) {
    swarm.roster = HEAVIES_ONLY_ROSTER.map((entry) => ({
      enemyId: entry.enemyId,
      role: entry.role,
      weight: entry.weight,
      fromWave: entry.fromWave,
    }));
    delete swarm.pressureLine;
    delete swarm.buildPressure;
    // The mutator rewrote the debut's body with everything else — name the silhouette that
    // actually steps out, not the archetype that would have debuted on a plain wave.
    const debutPkg = packages.find((p) => p && p.debut === true);
    if (debutPkg && swarm.newcomer && debutPkg.enemyId !== swarm.newcomer.enemyId) {
      swarm.newcomer = {
        enemyId: debutPkg.enemyId,
        name: SWARM_NAME_BY_ID.get(debutPkg.enemyId) || swarm.newcomer.name,
      };
    }
  }
  // The stake is the swarm's difficulty contract: pressure moves concurrency and the round
  // quota (bodies, never stats), earn moves what a cleared round pays. Concurrency is still
  // clamped under the arena's own cap — a stake can never ask for a room the budget refuses.
  // The Threat product stacks on the same legs — Thick Pack is one more pressure leg, never a
  // new kind of math.
  if (pressure !== 1) {
    swarm.concurrent = Math.max(castQuota, 1, Math.min(SWARM_SPAWN_CAP, Math.round(swarm.concurrent * pressure)));
    swarm.openingPressure = Math.max(1, Math.min(swarm.concurrent, swarmOpeningCount(packages)));
    swarm.killTarget = castQuota || Math.max(1, Math.round(swarm.killTarget * pressure));
    swarm.rewardReferenceKills = Math.max(1, Math.round(swarm.rewardReferenceKills * pressure));
  }
  // The wave owner paces reinforcement arrivals off the same pressure the packages were
  // scaled by — stamped raw so the pressure curve the stream chases is the contracted one.
  swarm.pressureScale = pressure;
  if (twist && twist.id === 'everything_must_go') {
    // Everything Must Go's second leg, after the stamp above: the stream fields twice
    // the crowd at once so the doubled quota lands inside the round. The owner's own
    // concurrency clamp still owns the absolute in-flight ceiling.
    swarm.pressureScale = Math.max(swarm.pressureScale, 1) * 2;
  }
  swarm.stake = stake.id;
  if (threats.length) swarm.threats = threats.slice();
  // SWARM-08 B5 — a Circuit round rewrites only what the journey owns: the completion rule and
  // the objective. A survive round is a duration round with NO quota (kills cannot end it early);
  // a cohort round keeps the finite quota. The circuit descriptor rides the block so the wave
  // owner, the HUD and the announcer can read stage and objective without a second source.
  if (circuitRound) {
    swarm.circuit = {
      stage: circuitRound.stage,
      localRound: circuitRound.localRound,
      kind: circuitRound.kind,
    };
    if (circuitRound.kind === 'survive') {
      swarm.killTarget = 0;
      swarm.durationTicks = CIRCUIT_SURVIVE_TICKS;
    } else if (circuitRound.kind === 'defend') {
      swarm.killTarget = 0;
      swarm.durationTicks = CIRCUIT_DEFEND_TICKS;
      swarm.circuit.defendTicks = CIRCUIT_DEFEND_TICKS;
      swarm.circuit.need = CIRCUIT_DEFEND_TICKS;
    } else if (circuitRound.kind === 'escort') {
      swarm.killTarget = 0;
      swarm.circuit.escortSpeed = CIRCUIT_ESCORT_SPEED;
    } else if (circuitRound.kind === 'nodes' || circuitRound.kind === 'hold'
      || circuitRound.kind === 'collect' || circuitRound.kind === 'commander'
      || circuitRound.kind === 'reach') {
      swarm.killTarget = 0;
      swarm.circuit.nodeCount = circuitRound.nodeCount;
      swarm.circuit.coreCount = circuitRound.coreCount;
      swarm.circuit.commanderName = circuitRound.commanderName;
      swarm.circuit.zone = circuitRound.zone;
      swarm.circuit.gate = circuitRound.gate;
      swarm.circuit.need = circuitRound.kind === 'hold' ? circuitRound.holdTicks
        : circuitRound.kind === 'reach' ? circuitRound.reachTicks
          : circuitRound.kind === 'nodes' ? circuitRound.nodeCount
            : circuitRound.kind === 'collect' ? circuitRound.coreCount
              : 1;
      swarm.circuit.fill = 0;
    }
  }
  // The surge is a clocked payoff: the stream keeps feeding until the round clock expires.
  if (surge) { swarm.killTarget = 0; swarm.durationTicks = surgeTicks; }
  const rewards = swarmRewards(w);
  const earnMul = circuitRound && Number(circuitRound.earnMul) > 0 ? circuitRound.earnMul : 1;
  const earn = stake.earn * earnMul;
  if (earn !== 1) rewards.credits = Math.max(0, Math.round(rewards.credits * earn));
  if (opening > SPAWN_BUDGET_DEFAULT_MAX) {
    return invalid([issue('packages', `swarm opening burst ${opening} exceeds 24`)]);
  }
  if (swarm.concurrent > SPAWN_BUDGET_HARD_MAX) {
    return invalid([issue('swarm.concurrent', `swarm concurrency ${swarm.concurrent} exceeds 40`)]);
  }
  const surviveRound = !!circuitRound && circuitRound.kind === 'survive';
  const defendRound = !!circuitRound && circuitRound.kind === 'defend';
  const specialKind = circuitRound && ['defend', 'escort', 'nodes', 'hold', 'collect', 'commander', 'reach'].includes(circuitRound.kind)
    ? circuitRound.kind : null;
  // Bind the phase and the machine list together. The generated ladder keeps
  // its seeded twists, and the weekly law can still override the phase.
  const room = course?.room ?? swarmArenaRoom(w);
  const phase = act?.arenaPhase || course?.room.phase || swarmArenaPhase(w, seed);
  const plan = {
    id: `swarm:w${w}:${seed.toString(16)}`,
    ...(course ? { arenaId: course.arenaId, waveId: course.waveId } : {}),
    mode: SWARM_RULESET,
    objective: {
      kind: swarm.boss ? 'boss' : (surviveRound ? 'survive' : (specialKind || 'resolve_hostiles')),
      // The ordinary Swarm finish quota is the admitted ship cohort. The typed-array Brood
      // remains supplemental room pressure; its separate deaths and rewards never become hidden
      // cleanup debt at the wave boundary.
      ...(swarm.killTarget > 0 ? { population: 'ships', supplementalPopulation: 'brood' } : {}),
    },
    packages,
    schedule,
    arenaPhase: applyMutators(phase, mutators),
    roomMachines: room.machines,
    rewards,
    draftExpectation: isSwarmRefitWave(w)
      ? { kind: 'refit', choices: null }
      : (isSwarmDraftWave(w) ? { kind: 'draft', choices: 3 } : { kind: 'none', choices: null }),
    completionRules: {
      kind: surviveRound || surge ? 'duration' : (specialKind || 'cohort'),
      requiredPackagesMaterialized: true,
      blockingRoles: [],
      cleanupTicks: SWARM_CLEANUP_TICKS,
      ...(surviveRound ? { durationTicks: CIRCUIT_SURVIVE_TICKS } : {}),
      ...(defendRound ? { durationTicks: CIRCUIT_DEFEND_TICKS } : {}),
    },
    swarm,
    level: swarmLevel(w),
  };
  return decorateWeeklyPlan(plan, list);
}

function lookupRecipe(arenaId, wave, mode) {
  if (mode !== 'endless' && wave > SURVIVAL_ARC_LENGTH) return null;
  const template = templateWaveOf(wave);
  return SURVIVAL_WAVES.find(row => row.arenaId === arenaId && row.wave === template) ?? null;
}

function planFromRecipe({ recipe, seed, wave, act, difficulty, mutators, buildSummary, rng, mode }) {
  const blockPos = templateWaveOf(wave);
  const rawPackages = recipe.packages.map((pkg) => clonePackage(pkg, pickGate(rng, pkg.gateGroup)));
  const pressured = applyBuildPressure(
    rawPackages,
    recipe.completion.blockingRolesResolved.slice(),
    buildSummary,
    blockPos,
  );
  const composeFn = mode === 'endless' ? composeEndlessWave : composeArcWave;
  const composed = composeFn({
    packages: pressured.packages,
    blockingRoles: pressured.blockingRoles,
    arenaPhase: recipe.arenaPhase,
    objective: recipe.objective,
    wave,
  });
  let packages = applyDifficulty(composed.packages, difficulty);
  let heaviesOnly = false;
  if (mutatorList(mutators).includes('heavies_only')) {
    packages = applyHeaviesOnly(packages);
    heaviesOnly = true;
  }
  const schedule = expandSchedule(packages);
  const peak = peakConcurrentDemand(packages);
  if (peak > SPAWN_BUDGET_DEFAULT_MAX) {
    return invalid([issue('packages', `peak concurrent demand ${peak} exceeds 24`)]);
  }
  if (peak > SPAWN_BUDGET_HARD_MAX) {
    return invalid([issue('packages', `peak concurrent demand ${peak} exceeds 40`)]);
  }
  const spawnedRoles = new Set(packages.map((pkg) => pkg.role));
  // Plan field is `blockingRoles`. Recipe field is `blockingRolesResolved`
  // (Appendix A.2). See the comment in survivalWaves.js.
  const blockingRoles = composed.blockingRoles.filter((role) => spawnedRoles.has(role));
  const plan = {
    id: `${recipe.id}:w${wave}:a${act}:${seed.toString(16)}`,
    objective: { kind: composed.objective.kind },
    packages,
    schedule,
    arenaPhase: applyMutators(composed.arenaPhase, mutators),
    rewards: {
      xp: recipe.rewards.xp + act * 20 + (Number.isFinite(difficulty) ? Math.max(0, Math.floor(difficulty - 1)) * 10 : 0),
      credits: recipe.rewards.credits + act * 6,
    },
    draftExpectation: draftExpectationFor(wave),
    completionRules: {
      requiredPackagesMaterialized: recipe.completion.requiredPackagesMaterialized === true,
      blockingRoles: blockingRoles.length > 0 ? blockingRoles : uniqueRoles(packages),
      cleanupTicks: Number.isInteger(recipe.completion.cleanupTicks) ? recipe.completion.cleanupTicks : 0,
    },
  };
  if (composed.systemEvent) plan.systemEvent = composed.systemEvent;
  // PQ-140 — the announcer reads the physical problem from the shipped bodies; a heavies-only
  // rewrite of the mass slots is exactly the swap it must know about. Additive, deterministic,
  // and present ONLY under the mutator so plan shape is unchanged for every ordinary wave.
  if (heaviesOnly) plan.heaviesOnly = true;
  if (mode === 'endless' && composed.endlessOverlay) {
    plan.endlessOverlay = composed.endlessOverlay;
    plan.endlessCycle = composed.endlessCycle;
    plan.mode = 'endless';
  }
  return decorateWeeklyPlan(plan, mutators);
}

/**
 * First swarm minute, before the pack. 45 seconds at the 60 Hz sim — a CEILING, not a sentence:
 * the wave owner releases the pack the tick the lesson hull stops being a fight.
 */
export const OPENING_LESSON_HOLD_TICKS = 45 * 60;

/**
 * Wave 1 of a first swarm run. The same bodies still arrive — one light hull now, the rest when
 * the lesson hull falls or the hold expires, whichever comes first — so the budget does not
 * grow. A rock and a well ride on the plan for the arena to place. Callers that omit
 * teachOpening never see this.
 */
export function applyOpeningLesson(plan) {
  if (!plan || !Array.isArray(plan.packages) || plan.packages.length === 0) return plan;
  const packages = plan.packages.map((pkg) => ({
    ...pkg,
    atTick: (Number.isInteger(pkg.atTick) ? pkg.atTick : 0) + OPENING_LESSON_HOLD_TICKS,
  }));
  const donorIndex = packages.findIndex((pkg) => pkg && pkg.enemyId === 'wasp_swarmer' && pkg.count > 0);
  const index = donorIndex >= 0 ? donorIndex : 0;
  const donor = packages[index];
  if (donor && donor.count > 1) {
    donor.count -= 1;
    donor.batchSize = Math.max(1, Math.min(donor.batchSize || donor.count, donor.count));
    packages.unshift({
      atTick: 0,
      gateGroup: donor.gateGroup,
      role: donor.role || 'mass',
      enemyId: 'wasp_swarmer',
      count: 1,
      batchSize: 1,
      batchGapTicks: 0,
      distance: 90,
      lesson: true,
    });
  } else if (donor) {
    donor.atTick = 0;
    donor.distance = 90;
    donor.lesson = true;
  }
  plan.packages = packages;
  plan.schedule = expandSchedule(packages);
  if (plan.swarm && typeof plan.swarm === 'object') {
    const base = Number.isInteger(plan.swarm.durationTicks) && plan.swarm.durationTicks > 0
      ? plan.swarm.durationTicks
      : 0;
    plan.swarm = { ...plan.swarm, durationTicks: base + OPENING_LESSON_HOLD_TICKS };
  }
  plan.openingLesson = {
    holdTicks: OPENING_LESSON_HOLD_TICKS,
    rock: { x: 78, z: 16, radius: 6 },
    well: { x: -24, z: 108, radius: 96, strength: 90, falloff: 1.35 },
  };
  return plan;
}

/**
 * A swarm wave has no authored recipe, so the `validateWaveRecipe(recipe)` gate below used to be
 * skipped for it entirely — the branch returned early with nothing checking the generated
 * `packages`. Those packages ARE recipe-schema content: run the same validator over a
 * recipe-shaped view so a generated batch cannot field a bad enemyId / gateGroup / count that an
 * authored recipe is barred from. Fails closed (an invalid plan), exactly like the recipe path;
 * an already-invalid plan passes through untouched.
 */
function validateSwarmPlanPackages(plan, arenaId) {
  if (!plan || plan.ok === false || plan.error) return plan;
  const checked = validateWaveRecipe({
    id: plan.id,
    schemaVersion: SURVIVAL_WAVE_SCHEMA_VERSION,
    arenaId,
    wave: plan.swarm && Number.isInteger(plan.swarm.wave) ? plan.swarm.wave : 1,
    objective: plan.objective,
    threatBudget: 0,
    arenaPhase: plan.arenaPhase,
    packages: plan.packages,
    completion: {
      requiredPackagesMaterialized: true,
      blockingRolesResolved: uniqueRoles(plan.packages),
      cleanupTicks: SWARM_CLEANUP_TICKS,
    },
    rewards: plan.rewards,
  });
  return checked.ok ? plan : invalid(checked.issues);
}

export function planWave(input) {
  try {
    return planWaveInner(input);
  } catch {
    return invalid([issue('', 'invalid planWave input')]);
  }
}

function planWaveInner(input) {
  if (!isPlainObject(input)) {
    return invalid([issue('', 'planWave input must be an object')]);
  }

  const issues = [];
  let seed = input.seed;
  if (typeof seed === 'string' && /^-?\d+$/.test(seed.trim())) {
    seed = Number(seed.trim());
  }
  const arenaId = input.arenaId;
  const wave = input.wave;

  if (!isCombatLabSeed(seed)) {
    issues.push(issue('seed', 'seed must be an integer in 1..0xffffffff'));
  }
  if (!survivalArenaById(arenaId)) {
    issues.push(issue('arenaId', 'unknown arenaId'));
  }
  if (!isCombatLabWave(wave)) {
    issues.push(issue('wave', 'wave must be an integer in 1..999'));
  }
  if (issues.length > 0) return invalid(issues);

  const mode = resolvePlanMode(input);
  const mutators = Array.isArray(input.mutators) ? input.mutators : [];
  const buildSummary = input.buildSummary == null ? null : input.buildSummary;

  // Swarm waves are generated from the wave number alone, so they short-circuit the recipe
  // lookup entirely — there is no authored ceiling to fall off at wave 31.
  if (mode === SWARM_RULESET) {
    const planned = planSwarmWave({
      seed,
      arenaId,
      wave,
      mutators,
      buildSummary,
      swarmStake: typeof input.swarmStake === 'string' ? input.swarmStake : null,
      swarmThreats: Array.isArray(input.swarmThreats) ? input.swarmThreats : null,
      // SWARM-08 B5 — a Circuit round descriptor, or null/absent for ordinary Swarm. Only its
      // objective, boss and completion rule change; the wave is still the generated swarm.
      circuitRound: isPlainObject(input.circuitRound) ? input.circuitRound : null,
      // The run's stamp for the staged Foundry level (foundryLevelOf), or null.
      foundryLevel: isPlainObject(input.foundryLevel) ? input.foundryLevel : null,
      rng: mulberry32(wavePlanStreamSeed(seed, arenaId, wave, 0)),
    });
    const finished = input.teachOpening === true && wave === 1 && planned && planned.ok !== false && !planned.error
      ? applyOpeningLesson(planned)
      : planned;
    return validateSwarmPlanPackages(finished, arenaId);
  }

  const act = Number.isInteger(input.act)
    ? input.act
    : actIndexForWave(wave);
  const difficulty = Number.isFinite(input.difficulty)
    ? input.difficulty
    : (mode === 'endless' ? 3 : difficultyForWave(wave));

  const authored = isPlainObject(input.recipe) ? input.recipe : null;
  if (authored && authored.arenaId !== arenaId) {
    return invalid([issue('recipe.arenaId', 'recipe.arenaId must match input.arenaId')]);
  }
  const recipe = authored || lookupRecipe(arenaId, wave, mode);
  if (!recipe) {
    return invalid([issue('wave', 'no authored recipe for this arena and wave')]);
  }
  const checked = validateWaveRecipe(recipe);
  if (!checked.ok) return invalid(checked.issues);

  const rng = mulberry32(wavePlanStreamSeed(seed, arenaId, wave, act));
  return planFromRecipe({
    recipe,
    seed,
    wave,
    act,
    difficulty,
    mutators,
    buildSummary,
    rng,
    mode,
  });
}
