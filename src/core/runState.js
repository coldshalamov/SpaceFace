// Pure run-envelope contract (PQ-133 / CRU-002).
// This module is pure: no bus, no systems, no side effects.
// state.run is never serialized into the save, and it is deliberately absent from
// src/core/simSnapshot.js's include list.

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
const INTEGER_KEYS = Object.freeze([
  'wave', 'block', 'act', 'xp', 'level', 'score', 'credits',
  'threatBudget', 'spawnedThreat', 'resolvedThreat',
]);
const ARRAY_KEYS = Object.freeze([
  'modifiers', 'draftHistory', 'shopHistory', 'arenaMutators',
]);
const NULLABLE_STRING_KEYS = Object.freeze([
  'arenaId', 'ruleset', 'wavePlanId', 'buildCode',
]);
const BOOLEAN_KEYS = Object.freeze(['practice']);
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
 * The seed written words are picked from: the run's own luck seed once one is filed, else the run
 * seed. A room flies one written seed, so picking from `run.seed` alone says the same words for ever.
 */
export function swarmLuckSeed(run) {
  const luck = run && run.telemetry && run.telemetry.luckSeed;
  return Number.isInteger(luck) ? luck : run && run.seed;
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

// Validation runs on every active wave. The schema is static, while each
// caller's run and its nested history still need to be validated in full.
const REQUIRED_RUN_KEYS = Object.keys(createRunState());
const REQUIRED_RUN_KEY_SET = new Set(REQUIRED_RUN_KEYS);
const REQUIRED_MANDATORY_COUNT = REQUIRED_RUN_KEYS.length - (REQUIRED_RUN_KEY_SET.has('retireToken') ? 1 : 0);
// OVH-01a: the pilot record is optional (absent on adventure/inactive envelopes and on runs
// begun before the tree existed) but never unknown.
const OPTIONAL_RUN_KEY_SET = new Set(['pilot']);
const PILOT_KEY_SET = new Set(['points', 'nodes', 'banked', 'offer']);
const VALID_RUN_RESULT = Object.freeze({ ok: true, issues: Object.freeze([]) });

function isRunStateShallowValid(run) {
  if (!run || typeof run !== 'object' || Array.isArray(run)) return false;
  if (run.schemaVersion !== RUN_STATE_SCHEMA_VERSION) return false;
  if (!KIND_SET.has(run.kind)) return false;
  if (!PHASE_SET.has(run.phase)) return false;
  if (!Number.isInteger(run.seed)) return false;
  const rt = run.retireToken;
  if (rt !== undefined && rt !== null && (!Number.isSafeInteger(rt) || rt < 1)) return false;
  if (!Number.isInteger(run.wave) || !Number.isInteger(run.block) || !Number.isInteger(run.act)
    || !Number.isInteger(run.xp) || !Number.isInteger(run.level) || !Number.isInteger(run.score)
    || !Number.isInteger(run.credits) || !Number.isInteger(run.threatBudget)
    || !Number.isInteger(run.spawnedThreat) || !Number.isInteger(run.resolvedThreat)) return false;
  if (!Array.isArray(run.modifiers) || !Array.isArray(run.draftHistory)
    || !Array.isArray(run.shopHistory) || !Array.isArray(run.arenaMutators)) return false;
  if ((run.arenaId !== null && typeof run.arenaId !== 'string')
    || (run.ruleset !== null && typeof run.ruleset !== 'string')
    || (run.wavePlanId !== null && typeof run.wavePlanId !== 'string')
    || (run.buildCode !== null && typeof run.buildCode !== 'string')) return false;
  if (typeof run.practice !== 'boolean') return false;
  const result = run.result;
  if (result !== null && (typeof result !== 'object' || Array.isArray(result))) return false;
  const style = run.style;
  if (!style || typeof style !== 'object' || Array.isArray(style)
    || typeof style.multiplier !== 'number' || !Number.isFinite(style.multiplier)
    || !Array.isArray(style.recentCauses)) return false;
  const telemetry = run.telemetry;
  if (!telemetry || typeof telemetry !== 'object' || Array.isArray(telemetry)) return false;

  let mandatorySeen = 0;
  for (const key in run) {
    if (!Object.prototype.hasOwnProperty.call(run, key)) continue;
    if (REQUIRED_RUN_KEY_SET.has(key)) {
      if (key !== 'retireToken') mandatorySeen++;
    } else if (!OPTIONAL_RUN_KEY_SET.has(key)) {
      return false;
    }
  }
  if (mandatorySeen !== REQUIRED_MANDATORY_COUNT) return false;

  if (Object.prototype.hasOwnProperty.call(run, 'pilot')) {
    const pilot = run.pilot;
    if (!pilot || typeof pilot !== 'object' || Array.isArray(pilot)) return false;
    for (const key in pilot) {
      if (!Object.prototype.hasOwnProperty.call(pilot, key)) continue;
      if (!PILOT_KEY_SET.has(key)) return false;
    }
    const pts = pilot.points;
    if (!pts || typeof pts !== 'object' || Array.isArray(pts)) return false;
    for (const branch in pts) {
      if (!Object.prototype.hasOwnProperty.call(pts, branch)) continue;
      const val = pts[branch];
      if (!branch || !Number.isInteger(val) || val < 0) return false;
    }
    const nodes = pilot.nodes;
    if (!Array.isArray(nodes)) return false;
    for (let i = 0; i < nodes.length; i++) {
      if (typeof nodes[i] !== 'string' || !nodes[i]) return false;
    }
    if (!Number.isInteger(pilot.banked) || pilot.banked < 0) return false;
    const offer = pilot.offer;
    if (offer !== null) {
      if (typeof offer !== 'object' || Array.isArray(offer)) return false;
      if (!Array.isArray(offer.cards) || offer.cards.length > 3) return false;
      for (let i = 0; i < offer.cards.length; i++) {
        if (typeof offer.cards[i] !== 'string' || !offer.cards[i]) return false;
      }
      if (!Number.isInteger(offer.rerolls) || offer.rerolls < 0) return false;
    }
  }
  return true;
}

export function validateRunState(run) {
  try {
    return validateRunStateInner(run);
  } catch {
    return { ok: false, issues: ['(root): invalid'] };
  }
}

// Delta validation for the fork-commit paths (runSession's award/spend/setThreat/recordModifier
// and pilot seam): every commit still pays the whole schema pass over the envelope (cheap and
// zero-allocation), but the deep non-JSON walk visits only the sub-records that path copied.
// The shared records were validated when they were committed, and those paths never mutate them
// in place (histories are replaced, or extended through a new array). A copied key that the
// fork did not create (`undefined`, e.g. an absent optional pilot) is skipped.
export function validateRunDelta(run, copiedKeys) {
  try {
    const result = validateRunStateInner(run, { skipNonJson: true });
    if (!result.ok) return result;
    const issues = [];
    const keys = Array.isArray(copiedKeys) ? copiedKeys : [];
    for (const key of keys) {
      if (run[key] === undefined) continue;
      collectNonJsonIssues(run[key], issues, [key], [run]);
    }
    return issues.length ? { ok: false, issues } : VALID_RUN_RESULT;
  } catch {
    return { ok: false, issues: ['(root): invalid'] };
  }
}

// Per-tick read-path validation. The live-run gates (liveSwarmRun on projectile,
// propulsion and attrition paths) paid the full schema + non-JSON walk every
// query — dozens of times per tick over the same run object. The schema/type
// pass runs zero-allocation on every call, so a write that corrupts the run inside
// a tick is seen by the next reader; only the deep non-JSON walk is memoized
// per (run object, tick). The cache keys on object identity, so a freshly
// committed run never sees a predecessor's verdict, and writer-side calls (a
// candidate `next` before commit) keep validateRunState unchanged. Callers
// without a finite tick fall through to the full check.
const RUN_STATE_TICK_CACHE = new WeakMap();
export function validateRunStateForTick(run, tick) {
  if (!run || typeof run !== 'object' || !Number.isFinite(tick)) return validateRunState(run);
  const t = tick | 0;
  let shallowOk = false;
  try {
    shallowOk = isRunStateShallowValid(run);
  } catch {
    shallowOk = false;
  }
  if (!shallowOk) {
    try {
      return validateRunStateInner(run, { skipNonJson: true });
    } catch {
      return { ok: false, issues: ['(root): invalid'] };
    }
  }
  const cached = RUN_STATE_TICK_CACHE.get(run);
  let deepIssues;
  if (cached && cached.tick === t) {
    deepIssues = cached.deepIssues;
  } else {
    deepIssues = [];
    collectNonJsonIssues(run, deepIssues, [], [], true);
    RUN_STATE_TICK_CACHE.set(run, { tick: t, deepIssues });
  }
  return deepIssues.length ? { ok: false, issues: deepIssues.slice() } : VALID_RUN_RESULT;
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
  if (!state) return null;
  const run = state.run;
  if (!run || typeof run !== 'object' || Array.isArray(run)) return null;
  if (run.kind !== 'survival') return null;
  if (run.phase === 'inactive') return null;
  if (run.ruleset !== SWARM_RULESET_ID) return null;
  if (!validateRunStateForTick(run, state.tick).ok) return null;
  return run;
}

export function liveSwarmRunUntilEnded(state) {
  if (!state) return null;
  const run = state.run;
  if (!run || typeof run !== 'object' || Array.isArray(run)) return null;
  if (run.kind !== 'survival') return null;
  if (run.phase === 'inactive' || run.phase === 'ended') return null;
  if (run.ruleset !== SWARM_RULESET_ID) return null;
  if (!validateRunStateForTick(run, state.tick).ok) return null;
  return run;
}

// The one gate for a Swarm run content may still fire in: survival kind, Swarm ruleset, and a
// phase that is not inactive, ended or victory (the win window belongs to the results, not to
// story, coin or bark content). Same shape as the plants' old private _liveRun copies.
export function liveSwarmRunInProgress(state) {
  if (!state) return null;
  const run = state.run;
  if (typeof run !== 'object' || !isSwarmRun(run)) return null;
  const phase = run.phase;
  if (phase === 'inactive' || phase === 'ended' || phase === 'victory') return null;
  return run;
}

// The one live-survival-run gate, ruleset-agnostic: a non-inactive survival run whose
// envelope passes the per-tick validator. Every Survival system (announce, arena, draft,
// results, run, wave, aftermath, combatOutcome) reads this, so a change to the envelope
// is made once. validateRunStateForTick already caches its deep walk per (run, tick) and
// still re-checks the cheap fields on every call, so a write that corrupts the run is
// seen by the next reader in the same tick (DEMO-TESTHEALTH-2).
export function isLiveSurvivalRun(state) {
  if (!state) return false;
  const run = state.run;
  if (!run || typeof run !== 'object' || Array.isArray(run)) return false;
  if (run.kind !== 'survival') return false;
  if (run.phase === 'inactive') return false;
  return validateRunStateForTick(run, state.tick).ok === true;
}

export function liveSurvivalRun(state) {
  return isLiveSurvivalRun(state) ? state.run : null;
}

function validateRunStateInner(run, opts = {}) {
  const issues = [];
  if (!run || typeof run !== 'object' || Array.isArray(run)) {
    return { ok: false, issues: ['(root): expected object'] };
  }
  for (const key of REQUIRED_RUN_KEYS) {
    if (key !== 'retireToken' && !Object.prototype.hasOwnProperty.call(run, key)) {
      issues.push(`${key}: missing`);
    }
  }
  for (const key of Object.keys(run)) {
    if (!REQUIRED_RUN_KEY_SET.has(key) && !OPTIONAL_RUN_KEY_SET.has(key)) issues.push(`${key}: unknown`);
  }

  if (Object.prototype.hasOwnProperty.call(run, 'schemaVersion')
    && run.schemaVersion !== RUN_STATE_SCHEMA_VERSION) {
    issues.push(`schemaVersion: expected ${RUN_STATE_SCHEMA_VERSION}`);
  }
  if (Object.prototype.hasOwnProperty.call(run, 'kind') && !KIND_SET.has(run.kind)) {
    issues.push('kind: unknown');
  }
  if (Object.prototype.hasOwnProperty.call(run, 'phase') && !PHASE_SET.has(run.phase)) {
    issues.push('phase: unknown');
  }
  if (Object.prototype.hasOwnProperty.call(run, 'seed') && !Number.isInteger(run.seed)) {
    issues.push('seed: non-integer');
  }
  if (Object.prototype.hasOwnProperty.call(run, 'retireToken')
    && run.retireToken !== null && (!Number.isSafeInteger(run.retireToken) || run.retireToken < 1)) {
    issues.push('retireToken: expected positive integer or null');
  }
  for (const key of INTEGER_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(run, key)) continue;
    if (!Number.isInteger(run[key])) issues.push(`${key}: non-integer`);
  }
  for (const key of ARRAY_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(run, key)) continue;
    if (!Array.isArray(run[key])) issues.push(`${key}: expected array`);
  }
  for (const key of NULLABLE_STRING_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(run, key)) continue;
    const value = run[key];
    if (value !== null && typeof value !== 'string') issues.push(`${key}: expected string`);
  }
  for (const key of BOOLEAN_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(run, key)) continue;
    if (typeof run[key] !== 'boolean') issues.push(`${key}: expected boolean`);
  }
  if (Object.prototype.hasOwnProperty.call(run, 'result')) {
    const value = run.result;
    if (value !== null && (typeof value !== 'object' || Array.isArray(value))) {
      issues.push('result: expected object');
    }
  }
  if (Object.prototype.hasOwnProperty.call(run, 'style')) {
    const style = run.style;
    if (!style || typeof style !== 'object' || Array.isArray(style)) {
      issues.push('style: expected object');
    } else {
      if (typeof style.multiplier !== 'number' || !Number.isFinite(style.multiplier)) {
        issues.push('style.multiplier: expected number');
      }
      if (!Array.isArray(style.recentCauses)) {
        issues.push('style.recentCauses: expected array');
      }
    }
  }
  if (Object.prototype.hasOwnProperty.call(run, 'telemetry')) {
    const telemetry = run.telemetry;
    if (!telemetry || typeof telemetry !== 'object' || Array.isArray(telemetry)) {
      issues.push('telemetry: expected object');
    }
  }
  if (Object.prototype.hasOwnProperty.call(run, 'pilot')) {
    const pilot = run.pilot;
    if (!pilot || typeof pilot !== 'object' || Array.isArray(pilot)) {
      issues.push('pilot: expected object');
    } else {
      for (const key of Object.keys(pilot)) {
        if (!PILOT_KEY_SET.has(key)) issues.push(`pilot.${key}: unknown`);
      }
      if (!pilot.points || typeof pilot.points !== 'object' || Array.isArray(pilot.points)) {
        issues.push('pilot.points: expected object');
      } else {
        for (const [branch, value] of Object.entries(pilot.points)) {
          if (!branch) issues.push('pilot.points: expected branch keys');
          if (!Number.isInteger(value) || value < 0) {
            issues.push(`pilot.points.${branch}: expected non-negative integer`);
          }
        }
      }
      if (!Array.isArray(pilot.nodes)) {
        issues.push('pilot.nodes: expected array');
      } else {
        for (const id of pilot.nodes) {
          if (typeof id !== 'string' || !id) { issues.push('pilot.nodes: expected string ids'); break; }
        }
      }
      if (!Number.isInteger(pilot.banked) || pilot.banked < 0) {
        issues.push('pilot.banked: expected non-negative integer');
      }
      if (pilot.offer !== null && typeof pilot.offer === 'object' && !Array.isArray(pilot.offer)) {
        if (!Array.isArray(pilot.offer.cards) || pilot.offer.cards.length > 3) {
          issues.push('pilot.offer.cards: expected at most three ids');
        } else {
          for (const id of pilot.offer.cards) {
            if (typeof id !== 'string' || !id) { issues.push('pilot.offer.cards: expected string ids'); break; }
          }
        }
        if (!Number.isInteger(pilot.offer.rerolls) || pilot.offer.rerolls < 0) {
          issues.push('pilot.offer.rerolls: expected non-negative integer');
        }
      } else if (pilot.offer !== null) {
        issues.push('pilot.offer: expected object or null');
      }
    }
  }

  if (!opts || opts.skipNonJson !== true) collectNonJsonIssues(run, issues, [], []);
  return { ok: issues.length === 0, issues };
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

function collectNonJsonIssues(value, issues, path, ancestors, fastEnum = false) {
  if (value === null) return;
  const type = typeof value;
  if (type !== 'object') {
    issues.push(`${nonJsonPath(path)}: ${value === undefined ? 'undefined' : `non-json ${type}`}`);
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
  // The depth cap keeps this scan short. Reusing the ancestry stack avoids
  // constructing a WeakSet each time an active-wave reader validates the run.
  ancestors.push(value);
  try {
    if (value instanceof Map || value instanceof Set) {
      issues.push(`${nonJsonPath(path)}: ${value.constructor.name}`);
      return;
    }
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        const child = value[i];
        if (isJsonScalar(child)) continue;
        path.push(i);
        collectNonJsonIssues(child, issues, path, ancestors, fastEnum);
        path.pop();
      }
      return;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      issues.push(`${nonJsonPath(path)}: non-json object`);
      return;
    }
    if (fastEnum) {
      for (const key in value) {
        if (!Object.hasOwn(value, key)) continue;
        const child = value[key];
        if (isJsonScalar(child)) continue;
        path.push(key);
        collectNonJsonIssues(child, issues, path, ancestors, true);
        path.pop();
      }
    } else {
      for (const key of Object.keys(value)) {
        const child = value[key];
        if (isJsonScalar(child)) continue;
        path.push(key);
        collectNonJsonIssues(child, issues, path, ancestors, false);
        path.pop();
      }
    }
  } finally {
    // Siblings may share an object. Only the current ancestry can form a cycle.
    ancestors.pop();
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
