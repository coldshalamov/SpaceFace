// Pure run-envelope contract (PQ-133 / CRU-002).
// This module is pure: no bus, no systems, no side effects.
// state.run is never serialized into the save, and it is deliberately absent from
// src/core/simSnapshot.js's include list.

import { makeStream } from './rng.js';

export const RUN_STATE_SCHEMA_VERSION = 1;
export const WAVE_CLEARED_SEAM = 'run:waveCleared';

export const RUN_KINDS = Object.freeze(['adventure', 'survival', 'lab']);

export const RUN_OUTCOMES = Object.freeze(['victory', 'defeat', 'aborted']);

export const RUN_PHASES = Object.freeze([
  'inactive',
  'loadout',
  'arena_intro',
  'wave_intro',
  'active',
  'cleanup',
  'draft',
  'refit',
  'victory',
  'ended',
]);

const PHASE_SET = new Set(RUN_PHASES);
const KIND_SET = new Set(RUN_KINDS);
const JSON_DEPTH_CAP = 24;

// Adjacency from §27.4, plus abort-to-ended from every non-terminal phase and
// teardown-only edges from the two terminals back to inactive.
export const RUN_PHASE_TRANSITIONS = Object.freeze({
  inactive: Object.freeze([
    'loadout',
    'ended', // aborted run from every non-terminal phase
  ]),
  loadout: Object.freeze([
    'arena_intro',
    'draft', // the swarm's opening armory is a real draft before the first pack lands
    'ended', // aborted run
  ]),
  arena_intro: Object.freeze([
    'wave_intro',
    'ended', // aborted run
  ]),
  wave_intro: Object.freeze([
    'active',
    'ended', // aborted run
  ]),
  active: Object.freeze([
    'cleanup',
    'draft', // post-wave destination may skip the cleanup interstitial
    'ended', // aborted run
  ]),
  cleanup: Object.freeze([
    'draft',
    'refit', // a ruleset may skip an empty draft
    'victory', // last wave can complete without a shop
    'ended', // aborted run
  ]),
  draft: Object.freeze([
    'wave_intro',
    'refit',
    'victory', // last pick of a completed run
    'ended', // aborted run
  ]),
  refit: Object.freeze([
    'wave_intro',
    'victory',
    'ended', // aborted run
  ]),
  victory: Object.freeze([
    'inactive', // teardown only
  ]),
  ended: Object.freeze([
    'inactive', // teardown only
  ]),
});

// Run levelling (fh2-feel-swarm-curve-19): a TABLE keyed to par XP per round, replacing the old
// linear formula (base 24, step 22: level 6 by round 3 but level 14 by round 10 — a fast front and
// a flat middle). Par is the live gun-only income: a Swarm kill pays 3 XP (`killXpFor(1)` in
// survivalRewards) and a round clear pays 64 + 14 × the round (swarmRewards), over the approved
// round budgets in swarmCourseCast.js (`swarmParXpThroughRound` there reconstructs the same
// cumulative figures and test/swarm-xp-ramp.test.mjs pins the two together). Level 2 is the one
// entry keyed to a kill rather than a clear: it lands at round 1's fifth gun kill (5 × 3 XP), so
// the first level arrives during the first fight. At par a run still ends round 1 at level 3 (two
// picks banked), gains a level at nearly every break through round 10 (level 13 — GOD_RANK_TOTAL
// 12 = level − 1 ranks), then tapers: level 17 at round 15, 20 at round 20, 25 at round 30. Room
// kills pay 2.5× the gun rate live, so using the room levels a run faster than par (and reaches
// level 2 sooner than the fifth kill). Pure: no state, no RNG.
export const RUN_XP_TABLE = Object.freeze([
  0, // level 1
  15, 108, // level 2 at round 1's fifth kill, level 3 with its clear (cumulative par 108)
  248, // level 4 at round 2
  331, 414, // levels 5–6 at round 3
  606, 794, 1020, 1266, 1532, 1818, 2088, // levels 7–13 at rounds 4–10 (god mode, rank 12, at 13)
  2510, 2933, 3355, 3777, // levels 14–17, reaching 17 at round 15
  4472, 5166, 5861, // levels 18–20, reaching 20 at round 20
  6922, 7983, 9044, 10105, 11166, // levels 21–25, reaching 25 at round 30
]);
// Past the authored table (endless rounds past 30) each further level costs the last table step
// plus a step that grows by this much per level, so the curve stays monotone and finite to solve.
const RUN_XP_BEYOND_GROWTH = 53;
const RUN_XP_BEYOND_BASE_STEP = RUN_XP_TABLE[RUN_XP_TABLE.length - 1]
  - RUN_XP_TABLE[RUN_XP_TABLE.length - 2];

/** Total XP required to have REACHED `level`. Level 1 costs nothing. */
export function runXpForLevel(level) {
  const l = Number.isInteger(level) && level > 1 ? level : 1;
  if (l <= RUN_XP_TABLE.length) return RUN_XP_TABLE[l - 1];
  const n = l - RUN_XP_TABLE.length; // steps past the last authored level
  const last = RUN_XP_TABLE[RUN_XP_TABLE.length - 1];
  return last + n * RUN_XP_BEYOND_BASE_STEP + RUN_XP_BEYOND_GROWTH * (n * (n + 1) / 2);
}

/** Clearing Swarm round one always pays enough XP for the first pick. */
export const ROUND1_CLEAR_FLOOR_XP = runXpForLevel(2);

/**
 * The seed luck is drawn from (drops, supply, shop taps, the words people say): the run's own luck
 * seed once one is filed, else the run seed. A room flies one written seed so its rounds can be
 * learned; drawing luck from `run.seed` as well would deal the same things for ever.
 */
export function swarmLuckSeed(run) {
  const luck = run && run.telemetry && run.telemetry.luckSeed;
  return Number.isInteger(luck) ? luck : run && run.seed;
}

/**
 * A stream of its own for one lucky draw, or null for a run without a luck seed. Such a run (every
 * recording, bot and old save) keeps drawing from state.rng, so it plays back unchanged.
 */
export function luckStream(run, label) {
  const luck = run?.telemetry?.luckSeed;
  return Number.isInteger(luck) ? makeStream(luck, label) : null;
}

/** A luck seed a launch or a run code may carry: a whole number from 1 to 0xffffffff. */
export function isLuckSeed(value) {
  return Number.isInteger(value) && value >= 1 && value <= 0xffffffff;
}

/** Level earned by a total XP figure. Monotone, starts at 1, never returns 0 or a fraction. */
export function runLevelForXp(xp) {
  const total = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  if (total <= 0) return 1;

  // Authored levels: walk the table (25 entries) for the highest threshold the total reaches.
  let level = 1;
  for (let i = 1; i < RUN_XP_TABLE.length; i++) {
    if (RUN_XP_TABLE[i] > total) break;
    level = i + 1;
  }
  if (total < RUN_XP_TABLE[RUN_XP_TABLE.length - 1]) return level;

  // Past the table the cost is quadratic in steps beyond it: solve that first (so a huge imported
  // score never walks level by level), then correct the at-most-one-step rounding error.
  const last = RUN_XP_TABLE[RUN_XP_TABLE.length - 1];
  const extra = total - last;
  const a = RUN_XP_BEYOND_GROWTH / 2;
  const b = RUN_XP_BEYOND_BASE_STEP + RUN_XP_BEYOND_GROWTH / 2;
  // Scale the discriminant when extra is so large that 4·a·extra itself would overflow.
  const discSq = b * b + 4 * a * extra;
  const disc = Number.isFinite(discSq)
    ? Math.sqrt(discSq)
    : Math.sqrt(extra) * Math.sqrt(4 * a + (b * b) / extra);
  const n = Math.max(0, Math.floor((-b + disc) / (2 * a)));
  level = RUN_XP_TABLE.length + n;

  // For values so large that the level cost itself overflows, the finite quadratic estimate is
  // still the only useful answer; avoid an unbounded correction loop in that regime.
  if (Number.isFinite(runXpForLevel(level))) {
    for (let guard = 0; guard < 8 && level > 1 && runXpForLevel(level) > total; guard++) level -= 1;
    for (let guard = 0; guard < 8 && level + 1 !== level && runXpForLevel(level + 1) <= total; guard++) level += 1;
  }
  return level;
}

// The run-local Pilot Tree record (OVH-01a / design/overhaul/06 §2). Absent on the fresh
// adventure envelope createRunState() builds; runSession.begin() stamps it onto every
// non-adventure run, so a run's tree never outlives the run. `points` is sparse — a branch
// appears when it first holds a point. `offer` is the live three-card draw (null when none is
// on the table); `rerolls` counts the Scrap-paid redraws of the current offer.
export function createPilotProgress() {
  return { points: {}, nodes: [], banked: 0, offer: null };
}

export function createRunState({ kind = 'adventure', ruleset = null, seed = 0 } = {}) {
  return {
    schemaVersion: RUN_STATE_SCHEMA_VERSION,
    kind,
    ruleset: ruleset == null ? null : ruleset,
    seed: seed >>> 0,
    arenaId: null,
    phase: 'inactive',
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
    style: {
      multiplier: 1,
      recentCauses: [],
    },
    modifiers: [],
    draftHistory: [],
    shopHistory: [],
    arenaMutators: [],
    buildCode: null,
    result: null,
    practice: false,
    telemetry: {},
  };
}

/**
 * Lagrange's star, on the run so that a resumed one is as full as it was: `mass` is what it has been fed, up to
 * LAGRANGE_STAR.full, and `swellAt` the sim time it began to swell, or null. An empty star keeps the time of
 * the swell it has just let go from (lagrangeStarBusy). runSession writes it
 * (`run:starRequested`); absent on a run that never fed one.
 */
const NO_STAR = Object.freeze({ mass: 0, swellAt: null });
export function runStar(run) {
  const star = run?.telemetry?.star;
  if (!star || !(star.mass > 0) || !Number.isFinite(star.mass)) return NO_STAR;
  return Number.isFinite(star.swellAt) || star.swellAt === null ? star : { mass: star.mass, swellAt: null };
}

/**
 * How long a launch totem's light is still out, in seconds; 0 once it is lit (systems/launchTotem.js).
 * `run.telemetry.launchDark` is { [spot id]: sim time it comes back }, written by runSession
 * (`run:launchDarkRequested`) and absent on a run that never fired one. A time further off than a light is ever
 * out for comes from another clock, and counts as lit.
 */
export function runLaunchDark(run, id, now, longest) {
  const left = Number(run?.telemetry?.launchDark?.[id]) - now;
  return left > 0 && left <= longest ? left : 0;
}

// Full validation, committed forks and live reads have one schema. A valid
// read never builds a diagnostic list.
const RUN_KEYS = [...Object.keys(createRunState()), 'pilot'];
const PILOT_KEYS = new Set(Object.keys(createPilotProgress()));
const VALID_RUN_RESULT = Object.freeze({ ok: true, issues: Object.freeze([]) });

// A run is checked whole at its first read in a step; the rest of that step's reads answer from
// here. A dozen owners write run.telemetry in place, some every step and some inside nested rows,
// so no single write can be marked and a good answer never outlives its step. That keeps what the
// check is for: a value that is not JSON, or a key the run does not know, once switched every Swarm
// system off, and a reader must stand still rather than act on it. It is refused by the next step.
// A bad answer is never kept, so a repaired run reads live at once.
let checkedRun = null;
let checkedTick = NaN;

// SF_RUN_VERIFY=1 checks the slow way on every read and throws at the first one memory got wrong,
// in the step the bad write was made, naming the key.
const VERIFY_READS = typeof process !== 'undefined' && !!process.env && process.env.SF_RUN_VERIFY === '1';

// The run's ledgers grow with every pick and were most of the walk. A live read
// walks one again only when its array or one of its rows is swapped, added or
// removed. The one write inside a kept row counts a charge down, which cannot
// stop being JSON; commits still walk whatever they copied.
const HISTORY_KEYS = new Set(['modifiers', 'draftHistory', 'shopHistory']);
const CLEAN_HISTORY_ROWS = new WeakMap();

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function pilotIssues(pilot) {
  if (!isRecord(pilot)) return ['pilot: expected object'];
  let issues;
  for (const key in pilot) {
    if (Object.hasOwn(pilot, key) && !PILOT_KEYS.has(key)) (issues ??= []).push(`pilot.${key}: unknown`);
  }
  if (!isRecord(pilot.points)) (issues ??= []).push('pilot.points: expected object');
  else for (const branch in pilot.points) {
    if (!Object.hasOwn(pilot.points, branch)) continue;
    const value = pilot.points[branch];
    if (!branch) (issues ??= []).push('pilot.points: expected branch keys');
    if (!Number.isInteger(value) || value < 0) {
      (issues ??= []).push(`pilot.points.${branch}: expected non-negative integer`);
    }
  }
  if (!Array.isArray(pilot.nodes)) (issues ??= []).push('pilot.nodes: expected array');
  else if (!stringIds(pilot.nodes)) (issues ??= []).push('pilot.nodes: expected string ids');
  if (!Number.isInteger(pilot.banked) || pilot.banked < 0) {
    (issues ??= []).push('pilot.banked: expected non-negative integer');
  }
  const offer = pilot.offer;
  if (offer === null) return issues;
  if (!isRecord(offer)) (issues ??= []).push('pilot.offer: expected object or null');
  else {
    if (!Array.isArray(offer.cards) || offer.cards.length > 3) {
      (issues ??= []).push('pilot.offer.cards: expected at most three ids');
    } else if (!stringIds(offer.cards)) (issues ??= []).push('pilot.offer.cards: expected string ids');
    if (!Number.isInteger(offer.rerolls) || offer.rerolls < 0) {
      (issues ??= []).push('pilot.offer.rerolls: expected non-negative integer');
    }
  }
  return issues;
}

function stringIds(values) {
  for (let i = 0; i < values.length; i++) if (typeof values[i] !== 'string' || !values[i]) return false;
  return true;
}

// createRunState and its spread copies enumerate the same keys in order,
// optionally followed by pilot. Reordered or older runs use explicit checks.
function hasDefaultKeys(run) {
  let i = 0;
  for (const key in run) if (key !== RUN_KEYS[i++]) return false;
  // Own keys enumerate before inherited ones. Checking the last key rules
  // out a prototype supplying a missing suffix of the expected shape.
  return i >= RUN_KEYS.length - 1 && Object.hasOwn(run, RUN_KEYS[i - 1]);
}

function keyIssues(run) {
  let issues;
  for (const key of RUN_KEYS) {
    if (key !== 'retireToken' && key !== 'pilot' && !Object.hasOwn(run, key)) {
      (issues ??= []).push(`${key}: missing`);
    }
  }
  for (const key of Object.keys(run)) {
    if (!RUN_KEYS.includes(key)) (issues ??= []).push(`${key}: unknown`);
  }
  return issues;
}

function runIssues(run) {
  let issues = hasDefaultKeys(run) ? undefined : keyIssues(run);
  if (run.schemaVersion !== RUN_STATE_SCHEMA_VERSION) {
    (issues ??= []).push(`schemaVersion: expected ${RUN_STATE_SCHEMA_VERSION}`);
  }
  if (!KIND_SET.has(run.kind)) (issues ??= []).push('kind: unknown');
  if (!PHASE_SET.has(run.phase)) (issues ??= []).push('phase: unknown');
  if (!Number.isInteger(run.seed)) (issues ??= []).push('seed: non-integer');
  const token = run.retireToken;
  if (token !== null && Object.hasOwn(run, 'retireToken') && (!Number.isSafeInteger(token) || token < 1)) {
    (issues ??= []).push('retireToken: expected positive integer or null');
  }
  if (!Number.isInteger(run.wave)) (issues ??= []).push('wave: non-integer');
  if (!Number.isInteger(run.block)) (issues ??= []).push('block: non-integer');
  if (!Number.isInteger(run.act)) (issues ??= []).push('act: non-integer');
  if (!Number.isInteger(run.xp)) (issues ??= []).push('xp: non-integer');
  if (!Number.isInteger(run.level)) (issues ??= []).push('level: non-integer');
  if (!Number.isInteger(run.score)) (issues ??= []).push('score: non-integer');
  if (!Number.isInteger(run.credits)) (issues ??= []).push('credits: non-integer');
  if (!Number.isInteger(run.threatBudget)) (issues ??= []).push('threatBudget: non-integer');
  if (!Number.isInteger(run.spawnedThreat)) (issues ??= []).push('spawnedThreat: non-integer');
  if (!Number.isInteger(run.resolvedThreat)) (issues ??= []).push('resolvedThreat: non-integer');
  if (!Array.isArray(run.modifiers)) (issues ??= []).push('modifiers: expected array');
  if (!Array.isArray(run.draftHistory)) (issues ??= []).push('draftHistory: expected array');
  if (!Array.isArray(run.shopHistory)) (issues ??= []).push('shopHistory: expected array');
  if (!Array.isArray(run.arenaMutators)) (issues ??= []).push('arenaMutators: expected array');
  if (run.arenaId !== null && typeof run.arenaId !== 'string') (issues ??= []).push('arenaId: expected string');
  if (run.ruleset !== null && typeof run.ruleset !== 'string') (issues ??= []).push('ruleset: expected string');
  if (run.wavePlanId !== null && typeof run.wavePlanId !== 'string') (issues ??= []).push('wavePlanId: expected string');
  if (run.buildCode !== null && typeof run.buildCode !== 'string') (issues ??= []).push('buildCode: expected string');
  if (typeof run.practice !== 'boolean') (issues ??= []).push('practice: expected boolean');
  if (run.result !== null && !isRecord(run.result)) (issues ??= []).push('result: expected object');
  const style = run.style;
  if (!isRecord(style)) (issues ??= []).push('style: expected object');
  else {
    if (!Number.isFinite(style.multiplier)) (issues ??= []).push('style.multiplier: expected number');
    if (!Array.isArray(style.recentCauses)) (issues ??= []).push('style.recentCauses: expected array');
  }
  if (!isRecord(run.telemetry)) (issues ??= []).push('telemetry: expected object');
  if (Object.hasOwn(run, 'pilot')) {
    const pilot = pilotIssues(run.pilot);
    if (pilot) (issues ??= []).push(...pilot);
  }
  return issues;
}

export function validateRunState(run) {
  return validateRun(run, null, false);
}

// Forks replace only their named copies. The unchanged records share the
// preceding commit's JSON validation, never its mutable envelope checks.
// A clean fork of the run found clean this tick is clean this tick too: a crowd's
// awards then share one deep walk instead of taking one each.
export function validateRunDelta(run, copiedKeys, previous = null, tick = null) {
  const verdict = validateRun(run, Array.isArray(copiedKeys) ? copiedKeys : [], false);
  if (verdict.ok && previous && previous === checkedRun && tick === checkedTick) checkedRun = run;
  return verdict;
}

export function validateRunStateForTick(run, tick) {
  if (run && run === checkedRun && tick === checkedTick) {
    if (VERIFY_READS) verifyRead(run, tick);
    return VALID_RUN_RESULT;
  }
  const live = Number.isFinite(tick);
  const verdict = validateRun(run, null, live);
  if (live && verdict.ok) {
    checkedRun = run;
    checkedTick = tick;
  }
  return verdict;
}

function verifyRead(run, tick) {
  const { ok, issues } = validateRun(run, null, false);
  if (!ok) throw new Error(`[SF_RUN_VERIFY] the run was broken in place during tick ${tick}: ${issues.join('; ')}`);
}

function validateRun(run, copiedKeys, live) {
  try {
    if (!isRecord(run)) return { ok: false, issues: ['(root): expected object'] };
    const schema = runIssues(run);
    if (schema && (copiedKeys || live)) return { ok: false, issues: schema };
    const issues = schema || [];
    if (copiedKeys) {
      for (const key of copiedKeys) {
        if (run[key] !== undefined) collectNonJsonIssues(run[key], issues, [key], [run]);
      }
    } else if (live) collectLiveIssues(run, issues);
    else {
      collectNonJsonIssues(run, issues, [], []);
      return { ok: issues.length === 0, issues };
    }
    return issues.length ? { ok: false, issues } : VALID_RUN_RESULT;
  } catch {
    return { ok: false, issues: ['(root): invalid'] };
  }
}

// The one Swarm run gate: a live (non-inactive) survival run on the Swarm ruleset
// whose envelope passes the per-tick validator. Systems that also refuse an ended
// run use liveSwarmRunUntilEnded; gates with other rules keep their own checks.
// The ruleset id is a local literal so this core module keeps zero imports; the
// gate test pins it to SWARM_RULESET in src/data/swarmMode.js.
const SWARM_RULESET_ID = 'swarm';

// Door identity also applies during setup and teardown, before checking
// whether a particular gameplay system may act in the current phase.
export function isSwarmRun(run) {
  return run?.kind === 'survival' && run.ruleset === SWARM_RULESET_ID;
}

export function liveSwarmRun(state) {
  const run = state?.run;
  return isSwarmRun(run) ? validatedLiveRun(state, run) : null;
}

export function liveSwarmRunUntilEnded(state) {
  const run = state?.run;
  return isSwarmRun(run) && run.phase !== 'ended' ? validatedLiveRun(state, run) : null;
}

// The one gate for a Swarm run content may still fire in: survival kind, Swarm ruleset, and a
// phase that is not inactive, ended or victory (the win window belongs to the results, not to
// story, coin or bark content).
export function liveSwarmRunInProgress(state) {
  if (!state) return null;
  const run = state.run;
  if (typeof run !== 'object' || !isSwarmRun(run)) return null;
  const phase = run.phase;
  if (phase === 'inactive' || phase === 'ended' || phase === 'victory') return null;
  return run;
}

export function isLiveSurvivalRun(state) {
  return liveSurvivalRun(state) !== null;
}

export function liveSurvivalRun(state) {
  const run = state?.run;
  return run?.kind === 'survival' ? validatedLiveRun(state, run) : null;
}

function validatedLiveRun(state, run) {
  return run.phase !== 'inactive' && validateRunStateForTick(run, state.tick).ok ? run : null;
}

export function canTransition(fromPhase, toPhase) {
  const next = RUN_PHASE_TRANSITIONS[fromPhase];
  return Array.isArray(next) && next.includes(toPhase);
}

export function snapshotCampaignBoundary(state) {
  const player = (state && state.player) || {};
  const ownedShips = Array.isArray(player.ownedShips) ? player.ownedShips : [];
  const values = {
    'player.credits': player.credits,
    'player.heat': player.heat,
    'player.activeShipIndex': player.activeShipIndex,
    'player.researchPoints': player.researchPoints,
    'player.ownedShips': cloneJson(ownedShips),
    'player.cargo': cloneJson(player.cargo == null ? null : player.cargo),
    'player.moduleInventory': cloneJson(player.moduleInventory == null ? null : player.moduleInventory),
    'player.researchedNodes': cloneJson(player.researchedNodes == null ? null : player.researchedNodes),
    factions: cloneJson(state && state.factions != null ? state.factions : null),
    world: cloneJson(state && state.world != null ? state.world : null),
  };
  const refs = {
    'player.ownedShips': player.ownedShips,
    'player.cargo': player.cargo,
    'player.moduleInventory': player.moduleInventory,
    'player.researchedNodes': player.researchedNodes,
    factions: state ? state.factions : undefined,
    world: state ? state.world : undefined,
    rng: state ? state.rng : undefined,
  };
  for (let i = 0; i < ownedShips.length; i++) {
    const ship = ownedShips[i];
    refs[`player.ownedShips[${i}].fittings`] = ship ? ship.fittings : undefined;
  }
  return { values, refs };
}

export function assertCampaignBoundaryUnchanged(before, after) {
  if (!before || !after || !before.values || !after.values || !before.refs || !after.refs) {
    throw new Error('campaign boundary snapshot missing');
  }
  const refKeys = uniqueKeys(before.refs, after.refs);
  for (const path of refKeys) {
    if (before.refs[path] !== after.refs[path]) {
      throw new Error(`${path}: identity changed`);
    }
  }
  const valueKeys = uniqueKeys(before.values, after.values);
  for (const path of valueKeys) {
    const prev = before.values[path];
    const next = after.values[path];
    if (!valuesEqual(prev, next)) {
      throw new Error(`${path}: ${formatValue(prev)} -> ${formatValue(next)}`);
    }
  }
}

function uniqueKeys(a, b) {
  const out = [];
  const seen = Object.create(null);
  for (const key of Object.keys(a)) {
    seen[key] = true;
    out.push(key);
  }
  for (const key of Object.keys(b)) {
    if (seen[key]) continue;
    out.push(key);
  }
  return out;
}

function cloneJson(value) {
  if (value === undefined) return null;
  if (value === null || typeof value !== 'object') return value;
  return JSON.parse(JSON.stringify(value));
}

function nonJsonPath(path) {
  let formatted = '';
  for (const part of path) {
    if (typeof part === 'number') formatted += `[${part}]`;
    else formatted = formatted ? `${formatted}.${part}` : part;
  }
  return formatted || '(root)';
}

function isJsonScalar(value) {
  return value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value);
}

// The ancestry belongs to one validation and is discarded if a getter
// throws. Reusing the two stacks keeps sibling references legal.
function collectNonJsonIssues(value, issues, path, ancestors) {
  if (value === null) return;
  if (typeof value !== 'object') {
    issues.push(`${nonJsonPath(path)}: ${value === undefined ? 'undefined' : `non-json ${typeof value}`}`);
    return;
  }
  if (ancestors.includes(value)) {
    issues.push(`${nonJsonPath(path)}: circular`);
    return;
  }
  if (path.length >= JSON_DEPTH_CAP) {
    issues.push(`${nonJsonPath(path)}: too deep`);
    return;
  }
  ancestors.push(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const child = value[i];
      if (isJsonScalar(child)) continue;
      path.push(i);
      collectNonJsonIssues(child, issues, path, ancestors);
      path.pop();
    }
  } else {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      const type = value instanceof Map || value instanceof Set ? value.constructor.name : 'non-json object';
      issues.push(`${nonJsonPath(path)}: ${type}`);
    } else for (const key in value) {
      if (!Object.hasOwn(value, key)) continue;
      const child = value[key];
      if (isJsonScalar(child)) continue;
      path.push(key);
      collectNonJsonIssues(child, issues, path, ancestors);
      path.pop();
    }
  }
  ancestors.pop();
}

function sameRows(rows, walked) {
  if (walked === undefined || walked.length !== rows.length) return false;
  for (let i = 0; i < rows.length; i++) if (rows[i] !== walked[i]) return false;
  return true;
}

// collectNonJsonIssues over the whole run, skipping ledgers already found clean.
function collectLiveIssues(run, issues) {
  const proto = Object.getPrototypeOf(run);
  if (proto !== Object.prototype && proto !== null) return collectNonJsonIssues(run, issues, [], []);
  for (const key in run) {
    if (!Object.hasOwn(run, key)) continue;
    const child = run[key];
    if (isJsonScalar(child)) continue;
    const history = HISTORY_KEYS.has(key) && Array.isArray(child);
    if (history && sameRows(child, CLEAN_HISTORY_ROWS.get(child))) continue;
    const before = issues.length;
    collectNonJsonIssues(child, issues, [key], [run]);
    if (history && issues.length === before) CLEAN_HISTORY_ROWS.set(child, child.slice());
  }
}

function valuesEqual(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return a === b;
  if (typeof a !== typeof b) return false;
  if (typeof a !== 'object') return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!valuesEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (!valuesEqual(a[key], b[key])) return false;
  }
  return true;
}

function formatValue(value) {
  if (typeof value === 'number' || typeof value === 'boolean' || value == null) return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
