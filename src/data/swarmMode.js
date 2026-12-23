// Swarm mode — the Crucible's own game (PQ-135).
//
// WHY THIS EXISTS
// ---------------
// The authored thirty-wave arc asks a QUESTION per wave: six identical things, then a split
// arrival, then a tether specialist. Swarm asks how far your evolving build can go: clear a
// finite pursuing pack, spend its cash or save, and launch the next round when ready.
//
// So this file is a second ruleset, not an edit to the first. It generates every wave
// procedurally from the wave number, so there is no last wave and no authored ceiling. Waves 1,
// 5 and 10 of the arc stay byte-identical; nothing here touches them.
//
// THE FIVE RULES OF THE SWARM CURVE
// ---------------------------------
//   1. PRESSURE IS CONCURRENCY, NOT HP. The lever is how many hulls are on you at once and how
//      fast a dead one is replaced. Nothing here inflates health (§33 fails a leaf on sight for
//      that) — `levelForWave` in waveMaterialization.js is the only stat scaler and it is shared
//      with the arc.
//   2. A ROUND ENDS WHEN ITS FINITE COHORT IS DEFEATED. Reinforcements replace losses only
//      until the quota has arrived. No surviving enemy is discarded to manufacture a clear.
//   3. PRESSURE HAS A RELEASE. Each clear opens the armory; combat resumes on explicit launch.
//      Arena laws add opportunities, not compulsory motion or a fixed time-to-death target.
//   4. COVER IS THE POINT, NOT A GARNISH. The draft's verbs are Throw / Tag / Bind — physical
//      verbs that need something to throw a hull INTO. Every wave from 2 on requests cover rocks.
//   5. VARIETY COMES FROM THE ROSTER, ON A CLOCK YOU CAN FEEL. A new archetype unlocks on a fixed
//      wave, so a player learns one new silhouette at a time instead of meeting fifteen at once.
//
// Pure data + pure functions. No bus, no state, no registry, no DOM, no RNG source but the seed
// it is handed. Same (seed, wave) always yields the same wave.
//
// ONE DELIBERATE EXCEPTION: `livePressure`/`livePressureCtx` below are the live run's pressure
// reservoir + census hooks, bound by swarmArena at init and unbound/reset at destroy and newGame.
// Every pressure function takes an explicit `state` argument — the singleton is only the default
// for the arena's own calls. Tests must pass their own createSwarmPressureState() or bind first;
// forgetting the bind shares the live reservoir silently.

import { SPAWN_BUDGET_DEFAULT_MAX, SPAWN_BUDGET_HARD_MAX } from './survivalActs.js';
import { ENEMY_TYPES } from './enemies.js';
import { CAPITAL_BOSS_ENCOUNTERS } from './encounters/capital-boss.js';
import { hunterTrickById } from './hunterTricks.js';
import { arenaBossIdentityFor } from './arenaBossIdentities.js';
import { SWARM_CLOSER_AT_OWED, swarmCastFor, swarmCastIdsFor, swarmRoundBudget } from './swarmCourseCast.js';
import { swarmCourseFor } from './swarmCourse.js';
import { survivalEndlessTwistsFor } from './survivalWaves.js';

import { SWARM_RULESET } from './swarmRuleset.js';
export { SWARM_RULESET };
export const SWARM_SCHEMA_VERSION = 2;

/** Legacy timed-plan compatibility. Current Swarm plans complete their finite cohort instead. */
export const SWARM_WAVE_DURATION_TICKS = 3600;

/** C01-01 — the Pit is a finite course: thirty rounds, and the Forge Regent holds the last one. */
export const SWARM_WAVE_MAX = 30;
export const SWARM_ENCORE_WAVE = SWARM_WAVE_MAX + 1;

/**
 * C01-03 — the win at thirty is not the ceiling: a run that Keeps going sails back into the
 * old endless course, whose tables are authored without a reachable cap (matches the old
 * SURVIVAL_ENDLESS_WAVE_MAX idiom — a number no honest run approaches).
 */
export const SWARM_DEEP_WAVE_MAX = 999;

/**
 * THE BENCH, EVERY TENTH ROUND, IS THE ONLY MENU IN A RUN (04_SWARM.md §2, R3). Rounds 10 and 20
 * stop at the Bench: the equipment stop (change ship, buy) and then the refit. Every other round,
 * the boss rounds included, passes straight through `draft`: skills arrive as the level-up cards
 * in the breath, and gear is bought on the floor by flying to it. (Was every fifth round, which
 * put a shop after each boss.)
 */
export const SWARM_DRAFT_EVERY = 10;
export const SWARM_REFIT_EVERY = 10;

/** The design's cadence: the first champion arrives at wave 5, then every fifth round —
 *  5, 10, 15, 20, 25 and the Forge Regent's own wave 30 (12_SWARM_THE_PIT). */
export const SWARM_BOSS_EVERY = 5;
export const SWARM_BOSS_FIRST = 5;

/**
 * HOW MANY HULLS ARE ON YOU.
 *
 * The first pass filled the shared cap without raising it — 8 rising to 20, against
 * spawnBudget's DEFAULT_MAX of 24 with ambient freight holding three or four of those slots. That
 * was the right order to do it in (fill the cap before raising it), and 20 was already three times
 * the authored arc's wave one. It still is not a SWARM.
 *
 * Two things changed to make room. Ambient freight no longer spawns inside a run at all, and the
 * arena declares its own capacity through the shipped `setMax` seam — which exists for exactly this
 * and is bounded by spawnBudget's own HARD_MAX of 40, a ceiling this never asks to move.
 *
 * So: ten on you at wave one, thirty deep in. The ceiling stays under the hard cap on purpose, so
 * a stray mission spawn or a wreck can never be squeezed out by the wave.
 */
export const SWARM_CONCURRENT_MIN = 10;
export const SWARM_CONCURRENT_MAX = 30;

/** What the arena raises the shared live-ship cap to for the length of a run. HARD_MAX is 40. */
export const SWARM_SPAWN_CAP = 38;

/**
 * A WAVE BUILDS.
 *
 * Holding a flat count for a whole wave makes every wave feel the same from its first second to
 * its last. A wave now OPENS at this fraction of its ceiling and reaches full strength by the time
 * the quota is about two thirds spent, so each one has a shape: room to breathe, then closing in.
 */
export const SWARM_OPENING_PRESSURE = 0.62;
export const SWARM_FULL_PRESSURE_AT = 0.66;

/**
 * The live concurrency target partway through a wave. Pure, so the crescendo is one readable line
 * rather than something hidden in the spawner.
 *
 * `progress` is the resolved fraction of the current round's finite quota, 0..1.
 *
 * Wave 1's ceiling IS the opening floor (ten hulls). Thinning that pile below ten starved unlucky
 * seeds more than it stretched lucky ones (PQ-174.01). Raising the kill quota stalled or killed
 * the run before the 45–90 s band. Later waves still open below their ceiling.
 */
export function swarmPressureAt(wave, progress) {
  const ceiling = swarmConcurrent(wave);
  const t = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  const ramp = SWARM_FULL_PRESSURE_AT > 0 ? Math.min(1, t / SWARM_FULL_PRESSURE_AT) : 1;
  const floor = Math.max(SWARM_CONCURRENT_MIN, Math.round(ceiling * SWARM_OPENING_PRESSURE));
  return Math.max(floor, Math.round(floor + (ceiling - floor) * ramp));
}

/**
 * Ticks between ordinary top-ups while the room is under strength (60 ticks = 1 second), and how
 * many bodies a small patch or a spent reservoir group brings.
 *
 * Small holes (1–2 bodies) still refill on this gap, as a readable group. A substantial clear does
 * not: see the pressure reservoir below. An empty room still bypasses the gap in survivalWave —
 * that emergency is "the room is never idle", not a refill of an earned hole.
 */
export const SWARM_REINFORCE_GAP_TICKS = 12;
export const SWARM_REINFORCE_BATCH = 3;
/**
 * SF-064 — a specialist's first body arrives alone, on its own bearing, a readable beat after
 * the opening burst lands (~4 s) and far enough out that its approach is the tell (230 WU vs
 * the ordinary 220; never inside the E4 1.3-screen line). It is one of the wave's bodies — the
 * planner gives its seat back from the largest ordinary group — not an extra on top of the
 * pressure math.
 */
export const SWARM_DEBUT_TICKS = 4 * 60;
export const SWARM_DEBUT_DISTANCE = 230;
/**
 * Ceiling on ONE telegraphed spend. Not an instant catch-up. The old deficit-adaptive surge
 * patched a big hole with half of itself the moment the gap elapsed, so a fast player never
 * outran replacement and never got a visible empty beat. The reservoir keeps this as the size
 * of the group that arrives AFTER the breath, not as an immediate fill.
 */
export const SWARM_REINFORCE_SURGE_MAX = 7;

export function swarmStreamSeed(seed, wave, index) {
  const label = `swarm-reinforce-v1|w${wave}|n${index}`;
  let h = (seed >>> 0) ^ 0x85ebca6b;
  for (let i = 0; i < label.length; i++) {
    h = Math.imul(h ^ label.charCodeAt(i), 0x01000193);
  }
  return (h >>> 0) || 1;
}

/**
 * EARNED BREATHING ROOM (PQ-174.08).
 *
 * A ≥3-kill hole (or three unrepaired kills) buys SWARM_BREATH_TICKS of visibly thinner air.
 * Pressure accumulates in the reservoir for that beat, then one telegraphed group spends it.
 * Same roster, same concurrent ceiling, same hull values. A fresh empty room fills immediately;
 * a complete player-earned wipe keeps this same breath instead of cancelling the reward.
 */
export const SWARM_CLEAR_KILLS = 3;
export const SWARM_BREATH_TICKS = 240;
export const SWARM_BREATH_SECONDS = SWARM_BREATH_TICKS / 60;

export function createSwarmPressureState() {
  return {
    holding: false,
    holdTicks: 0,
    stored: 0,
    killsSinceReinforce: 0,
    telegraphed: false,
  };
}

const livePressure = createSwarmPressureState();
let livePressureCtx = {
  getAlive: () => null,
  onHoldStart: null,
  onSpend: null,
};

/** Arena (or a test) binds live census + telegraph callbacks. Unbind with null. */
export function bindSwarmPressureContext(ctx) {
  livePressureCtx = ctx && typeof ctx === 'object'
    ? ctx
    : { getAlive: () => null, onHoldStart: null, onSpend: null };
}

export function resetSwarmPressureState(state = livePressure) {
  state.holding = false;
  state.holdTicks = 0;
  state.stored = 0;
  state.killsSinceReinforce = 0;
  state.telegraphed = false;
  return state;
}

/** Record cohort kills that have not yet been replaced. Used to detect a 3-kill clear. */
export function noteSwarmPressureKills(count = 1, state = livePressure) {
  const n = Math.max(0, Math.trunc(Number(count) || 0));
  if (n > 0) state.killsSinceReinforce += n;
  return state.killsSinceReinforce;
}

export function swarmPressureIsHolding(state = livePressure) {
  return state.holding === true;
}

/**
 * May the hold actually suppress arrivals right now? Only while its breath is still running.
 * A hold whose clock has already run out is owed a SPEND, not more air — it must let work
 * through so the stream can reach the consult that pays the debt. Dispatch consults this,
 * never the bare flag: `holding` alone only says debt is still on the books.
 */
export function swarmPressureSuppressing(state = livePressure) {
  return state.holding === true && state.holdTicks < SWARM_BREATH_TICKS;
}

/**
 * Advance a standing hold by one SIM TICK when the refill consult cannot run.
 * `holdTicks` otherwise only moves inside `swarmReinforceDecision` — a hold armed
 * while the ledger reads full (cohort + owed schedule at target) suppresses the
 * consult that would age it, which freezes the breath open and starves the very
 * schedule the hold is suppressing. The wave calls this on the consult it skips,
 * so an earned breath always runs its four seconds out and then owes its spend.
 */
export function tickSwarmPressureHold(state = livePressure) {
  if (state && state.holding === true && state.holdTicks < SWARM_BREATH_TICKS) {
    state.holdTicks += 1;
  }
  return state;
}

/**
 * Expire a hold's clock at a wave boundary without touching its debt. The grip — `holdTicks`
 * still below the breath — is what starves the next wave's opening: the suppressed schedule
 * itself keeps the census at target, so the reservoir is never consulted and a carried hold
 * can never spend. `holding`, `stored` and `killsSinceReinforce` stay standing — the authored
 * carry — so the owed group still pays out through the ordinary spend on the new wave's first
 * real deficit, or simply sits if the new wave was owed nothing.
 */
export function expireSwarmPressureHold(state = livePressure) {
  if (state && state.holding === true) state.holdTicks = SWARM_BREATH_TICKS;
  return state;
}

/**
 * Pure decision: given a reservoir state and how far under strength the room is, how many
 * bodies this top-up should admit. Side-effect free — the live wrapper fires telegraph hooks.
 *
 * `alive` is the live cohort census. `null` means unknown (tests that never bound the arena):
 * a hole of SWARM_CONCURRENT_MIN or more is treated as an empty-room emergency. Production
 * binds the arena, so a wiped board is `alive === 0` regardless of the opening count.
 * Recorded kills distinguish an earned wipe from an empty startup.
 */
export function swarmReinforceDecision(state, deficit, opts = {}) {
  const bag = state && typeof state === 'object' ? state : createSwarmPressureState();
  const d = Math.max(0, Math.trunc(Number(deficit) || 0));
  const alive = opts.alive;
  const empty = alive === 0
    || (alive == null && d >= SWARM_CONCURRENT_MIN);
  const substantial = d >= SWARM_CLEAR_KILLS
    || bag.killsSinceReinforce >= SWARM_CLEAR_KILLS;

  if (d <= 0) {
    resetSwarmPressureState(bag);
    return { count: 0, telegraph: false, spent: 0 };
  }

  // Empty at startup is starvation; empty after a real clear is an earned breath.
  if (empty && !bag.holding && bag.killsSinceReinforce < SWARM_CLEAR_KILLS) {
    resetSwarmPressureState(bag);
    return { count: Math.min(d, SWARM_REINFORCE_BATCH), telegraph: false, spent: 0 };
  }

  if (!substantial && !bag.holding) {
    return { count: Math.min(d, SWARM_REINFORCE_BATCH), telegraph: false, spent: 0 };
  }

  if (!bag.holding) {
    bag.holding = true;
    bag.holdTicks = 0;
    bag.stored = d;
    bag.telegraphed = true;
    return { count: 0, telegraph: true, spent: 0 };
  }

  bag.holdTicks += 1;
  bag.stored = Math.max(bag.stored, d);
  if (bag.holdTicks < SWARM_BREATH_TICKS) {
    return { count: 0, telegraph: false, spent: 0 };
  }

  const spend = Math.min(
    d,
    Math.max(SWARM_REINFORCE_BATCH, Math.min(SWARM_REINFORCE_SURGE_MAX, bag.stored)),
  );
  resetSwarmPressureState(bag);
  return { count: spend, telegraph: false, spent: spend };
}

/**
 * How many bodies one top-up brings. Small holes patch with a readable group. A substantial
 * clear stores the deficit for SWARM_BREATH_TICKS, then spends it as one group. SurvivalWave
 * still passes only the deficit — the arena binds census and telegraph.
 */
export function swarmReinforceCount(deficit) {
  const alive = typeof livePressureCtx.getAlive === 'function'
    ? livePressureCtx.getAlive()
    : null;
  const decision = swarmReinforceDecision(livePressure, deficit, { alive });
  if (decision.telegraph && typeof livePressureCtx.onHoldStart === 'function') {
    livePressureCtx.onHoldStart({
      stored: livePressure.stored,
      breathTicks: SWARM_BREATH_TICKS,
      breathSeconds: SWARM_BREATH_SECONDS,
    });
  }
  if (decision.spent > 0 && typeof livePressureCtx.onSpend === 'function') {
    livePressureCtx.onSpend({ count: decision.count });
  }
  return decision.count;
}

/**
 * One "screen" of engagement range under the swarm camera — the unit AUDIT E4 measures
 * arrival distance in. ui/crucibleFocus.js parks the chase camera at zoom 235; at that
 * framing ~165 WU of radial distance is about the frame's reach, so 165 WU is one screen.
 */
export const SWARM_SCREEN_EDGE_WU = 165;

/**
 * E4's hard line: a hostile never MATERIALISES inside 1.3 screens of the pilot. The gate
 * ring, the batch jitter and the blocked-arrival search all respect this floor; the gate
 * flare tells the player what just arrived before the pack crosses the frame edge.
 */
export const SWARM_MIN_ARRIVAL_WU = Math.ceil(SWARM_SCREEN_EDGE_WU * 1.3);

/**
 * How far out hostiles arrive.
 *
 * The arc uses 220 and calls it "just off the chase-camera bubble". That is fine for six bodies you
 * turn to face. It is wrong for a surround: a live projection of every hostile through the real
 * camera found the median one sitting at 200 units and only a fifth of them inside the frame.
 * The wider swarm camera (ui/crucibleFocus.js) widened the frame, and E4 then pushed the ring
 * itself past the new edge: arrivals enter THROUGH a lit gate just off-frame and walk in, they
 * do not pop into existence where the player can already reach them.
 */
export const SWARM_SPAWN_DISTANCE = 220;

/** The gate flare's world lifetime — long enough to read as a lit arrival, not a landmark. */
export const SWARM_GATE_FLARE_S = 1.0;

/**
 * The last three come to you. When a kill-round is down to at most this many actionable
 * hulls and every one of them sits off-frame (beyond this radius), the wave commits them
 * all to pack_pursuit — the grinder doctrine that presses the ~130 WU ring — and names them
 * on `swarm:lastThree` so the HUD can pin edge pointers. No teleporting: they fly in.
 */
export const SWARM_LAST_THREE_MAX = 3;
export const SWARM_LAST_THREE_OFFSCREEN_WU = 240;
export const SWARM_LAST_THREE_DOCTRINE = 'pack_pursuit';

/** Brief settlement beat before the player-controlled armory break. */
export const SWARM_CLEANUP_TICKS = 45;

const GATES = Object.freeze(['nw', 'ne', 'se', 'sw', 'front', 'rear', 'diagonal_a', 'diagonal_b']);

/**
 * The roster clock. One new silhouette at a time, on a wave you can predict.
 *
 * `weight` is a spawn share once unlocked. `role` is the plan role the body carries, which is what
 * the results screen and the arena's dominant-gate read use.
 *
 * FB-023: patrol_lawman and customs_cutter join the clock — the Crucible has no WANTED axis,
 * so waveMaterialization restamps a lawful hull as an arena combatant (arena contract,
 * weapons-free) instead of letting it spawn inert behind `lawful_wanted_only`. mule_trader
 * stays absent: it is a fleeing_trader (alwaysFlee, defensiveOnly) marked illegalToKill.
 */
export const SWARM_ROSTER = Object.freeze([
  { enemyId: 'wasp_swarmer', role: 'mass', weight: 10, name: 'Wasp Swarmer' },
  { enemyId: 'reaver_pirate', role: 'pressure', weight: 6, name: 'Reaver Pirate' },
  { enemyId: 'choir_zealot', role: 'mass', weight: 7, name: 'Choir Zealot' },
  // Light enough to sling, fuse-lit on approach, and it pops where it dies either way.
  { enemyId: 'detonator_dart', role: 'pressure', weight: 4, name: 'Detonator Dart' },
  { enemyId: 'mine_layer_jackal', role: 'disruptor', weight: 2, name: 'Mine-Layer Jackal' },
  { enemyId: 'lancer_sniper', role: 'reach', weight: 3, name: 'Lancer Sniper' },
  // The warden is the roster's bodyguard: it picks a packmate and screens it, so the pack
  // stops reading as disposable chaff exactly when the rooms start throwing it.
  { enemyId: 'warden_escort', role: 'support', weight: 2, name: 'Warden Escort' },
  { enemyId: 'corsair_raider', role: 'elite', weight: 3, name: 'Corsair Raider' },
  // The cutter's interdiction kit (EMP on occasion, plated prow) is a specialist problem,
  // not fodder — it arrives as a disruptor, after the room has taught dodging as a verb.
  { enemyId: 'customs_cutter', role: 'disruptor', weight: 2, name: 'Customs Cutter' },
  { enemyId: 'quiet_ghost', role: 'reach', weight: 2, name: 'Quiet Ghost' },
  { enemyId: 'pd_screen_escort', role: 'support', weight: 2, name: 'Point-Defense Screen' },
  // The lawman is the roster's duelist: plated enough to shrug the throw answer, committed
  // enough to keep pressing while the rest of the pack cycles.
  { enemyId: 'patrol_lawman', role: 'elite', weight: 2, name: 'Patrol Lawman' },
  { enemyId: 'tether_control_raider', role: 'control', weight: 2, name: 'Tether-Control Raider' },
  { enemyId: 'bruiser_brawler', role: 'anchor', weight: 2, name: 'Bruiser Brawler' },
  { enemyId: 'field_anchor_controller', role: 'anchor', weight: 2, name: 'Anchor Controller' },
].map(entry => Object.freeze({
  ...entry,
  // Public compatibility for plan snapshots, mutators and the warm reserve.
  // Only the course can assign a debut. An uncast hull stays on the endless ladder.
  get fromWave() { return swarmCastDebutWaveFor(entry.enemyId) ?? SWARM_ENCORE_WAVE; },
})));

export const SWARM_BOSS_ENEMY_ID = 'dreadnought_boss';

/** Mass fodder that stays packed inside a swarm. Adventure keeps the enemy def's own doctrine.
 * The choir keeps its authored escort_screen: in a pack its ward is the nearest packmate, so
 * the guardian behavior the sheet promises ships through the existing screen doctrine. */
export const SWARM_PACK_PURSUIT_IDS = Object.freeze(['wasp_swarmer']);

/**
 * Doctrine stamp for one swarm spawn. Null means "leave the enemy def alone".
 * Champion corsairs commit together so one bank can catch the wing. Mass lights pursue.
 */
export function swarmDoctrineStamp(enemyId, { swarm = false, champion = false } = {}) {
  if (swarm && SWARM_PACK_PURSUIT_IDS.includes(enemyId)) return 'pack_pursuit';
  if (swarm && champion && enemyId === 'corsair_raider') return 'brawler_commit';
  return null;
}

/**
 * WHAT SHOWS UP ON A TENTH WAVE.
 *
 * It was the same Dreadnought, forever. Wave 10 and wave 90 were the same fight with bigger
 * numbers, which is the exact failure the authored arc was careful to avoid inside its own ten.
 *
 * FB-024: the capital rows are not compositions at all — they are AUTHORED CAPITAL SCORES
 * fielded as one hull. `enemyId`+`scoreId` (instead of `packages`) materialize a single capital
 * elite and hand the fight to `capitalBossEncounters`, so wave five is the Iron Maw's own script,
 * wave fifteen is the Foreman's committed charge and wave thirty is the Regent's wider crown —
 * the same bosses the scored arc teaches, arrived at by the roster clock. They recur inside the
 * rotation, so the comp room stays varied past wave forty. A capital row may also carry
 * `escort` — attendant champions that fold in beside the hull through `bossPackagesFor`, spent
 * out of the wave's own opening chaff; the command colossi (waves 90–140) use it where a
 * carrier, furnace, audit or hive arriving with attendants is the authored read.
 *
 * A compositional row may also carry `trickId` (FB-027): each champion body materialized for
 * it is stamped as a bounty hunter of the crucible's own contract, so the champion telegraphs
 * and counter-windows through the exact verb path a bounty hunter uses. Capital rows carry no
 * trick — the score's own beats already telegraph and expose counter windows, and a hunter
 * verb that re-aimed or moved the hull would lie against the committed shot.
 *
 * ORDER MATTERS: the compositional rows are walked in step with the roster clock, so every
 * archetype they field is one the player has already met as ordinary chaff — nothing debuts a
 * silhouette as a champion. The capital rows are the deliberate exception: they are the scored
 * arc's named set-pieces, and the boss wave IS their introduction.
 */
export const SWARM_BOSS_ROTATION = Object.freeze([
  {
    id: 'iron_maw',
    label: "Dreadnought 'Iron Maw'",
    line: 'Cross its bow before it fires.',
    room: 'flank_berm',
    // RC-02 — the round-5 champion is the FIRST capital row: the same dreadnought_boss hull it
    // always fielded, now handed to the authored Iron Maw score (`capital_boss_hulk`) instead of
    // stock AI plus a hunter trick. Capital rows carry `enemyId`+`scoreId`, never `packages`
    // or `trickId` — the score's own beats telegraph and expose the counter windows.
    enemyId: 'dreadnought_boss',
    scoreId: 'capital_boss_hulk',
  },
  {
    id: 'mirrorjaw_foreman',
    label: 'Mirrorjaw Foreman',
    line: 'Cross the pass behind it.',
    room: 'mirror_lane',
    enemyId: 'mirrorjaw_foreman',
    scoreId: 'capital_boss_foreman',
  },
  {
    id: 'forge_regent',
    label: 'Forge Regent',
    line: 'Cross it; the front is plate.',
    room: 'crown_furnace',
    enemyId: 'forge_regent',
    scoreId: 'capital_boss_regent',
  },
  {
    id: 'corsair_wing',
    label: 'Corsair Wing',
    line: 'Five raider aces, flying as one. Break the formation, not the hulls.',
    room: 'wing_bank',
    // SWARM-BOSSES-1 — the wing's trick is the formation itself (one squad id, one shared
    // aim, 60 WU spacing), owned by src/systems/swarmBossTricks.js. It is not a hunter trick:
    // the old phase-jammer only fired missiles, which is the one thing the trick is not about.
    packages: [{ enemyId: 'corsair_raider', count: 5, role: 'elite', sameGate: true }],
  },
  {
    id: 'the_anvil',
    label: 'The Anvil',
    line: 'Guns are noise. Put the room into it.',
    room: 'screen_wall',
    // SWARM-BOSSES-1 — a capital row now: the Anvil is one stationary hull (the_anvil) under
    // its own score, with two attendants that are themselves ammunition. Guns are authored
    // at 8 % and thrown momentum is the answer (src/data/swarmBossTricks.js).
    enemyId: 'the_anvil',
    scoreId: 'capital_boss_anvil',
    escort: [
      { enemyId: 'pd_screen_escort', count: 1, role: 'support', sameGate: true },
      { enemyId: 'bruiser_brawler', count: 1, role: 'anchor', sameGate: true },
    ],
  },
  {
    id: 'quiet_choir',
    label: 'The Quiet Choir',
    line: 'Close while the anchor holds you. The ghosts do not chase.',
    room: 'hold_close',
    trickId: 'sensor-ghost',
    packages: [
      { enemyId: 'quiet_ghost', count: 3, role: 'reach', gateBias: 'far', distance: 280 },
      { enemyId: 'field_anchor_controller', count: 1, role: 'anchor', gateBias: 'near' },
    ],
  },
  // SWARM-07 B3 — the Brood champions, deep in the rotation. Same `enemyId`+`scoreId`
  // contract as the Foreman/Regent rows: one real hull materialized through the wave's
  // ordinary package path, then handed to its authored score. The Queen's wave fields the
  // flood itself (swarmBroodPlan reads her id and fields nothing but mites); the Tendril's
  // body is the brood engine's segment chain behind the head.
  {
    id: 'brood_queen',
    label: 'Brood Queen',
    line: 'The broodmother floods the room. Break her sacs — her own brood is ammunition.',
    room: 'brood_nest',
    enemyId: 'brood_queen',
    scoreId: 'capital_boss_brood_queen',
  },
  {
    id: 'brood_tendril',
    label: 'The Tendril',
    line: 'A worm works the field. It cannot turn mid-weave — put a rock on the line.',
    room: 'coil_field',
    enemyId: 'brood_tendril',
    scoreId: 'capital_boss_tendril',
  },
  // W-COLOSSI (build_map row 547, expansion 07 §5) — the rest of the Colossus roster, appended
  // past the wave-80 Tendril so every authored wave keeps its number: waves 90–140 field the
  // Nest Carrier, Casket Worm, Furnace Maw, Yardmaster, Adjudicator 44-C and Hive-hulk in
  // ascending order of weight. Same `enemyId`+`scoreId` contract: one real hull through the
  // ordinary package path, handed to its authored score — and on row 547's framework their
  // plates are live: rope tears and act sheds both leave tetherable slabs as ammunition.
  //
  // The COMMAND rows among them also carry `escort` — an attendant package that folds in
  // beside the hull through the exact `bossPackagesFor` contract the wrap guard already
  // spends. An escorted colossus arrives with attendants, which is a different fight than
  // the same hull solo; a lone silhouette (the Casket Worm's grave-work, the Yardmaster's
  // wreck-ball) fields nothing, because a thing with no crew commands nothing. Every
  // escort picks a role the score's own mid-fight wing does NOT already field — the Nest
  // Carrier and the Hive-Hulk both vent wasp hoards at act II, the Furnace Maw calls
  // corsair tenders — so the attendant reads as a new problem, never more of the flood.
  {
    id: 'nest_carrier',
    label: 'Nest Carrier',
    line: 'A gutted freighter is birthing wasps. The belly doors are the nest — every door and every wasp is ammunition.',
    room: 'nest_berth',
    enemyId: 'nest_carrier',
    scoreId: 'capital_boss_nest_carrier',
    // A carrier is never alone: its tenders seed the berth while the belly works. Mines on
    // the flanks are area denial on the water the launch already washes — dodging wasps
    // into a seeded field is not the solo fight.
    escort: [{ enemyId: 'mine_layer_jackal', count: 2, role: 'disruptor', sameGate: true }],
  },
  {
    id: 'casket_worm',
    label: 'Casket Worm',
    line: 'A derelict worm works the grave. Cut the middle segment — every piece of it is ammunition.',
    room: 'casket_field',
    enemyId: 'casket_worm',
    scoreId: 'capital_boss_casket_worm',
  },
  {
    id: 'furnace_maw',
    label: 'Furnace Maw',
    line: 'The furnace is eating. Rip its radiator plates and feed them back — the cavity only opens to feed.',
    room: 'maw_feed',
    enemyId: 'furnace_maw',
    scoreId: 'capital_boss_furnace_maw',
    // The furnace keeps tenders of its own: two committed heavies stand in the feeding
    // corridor the fight runs on, so the "cross the committed pass" answer has to be won,
    // not taken for free. Anchors, not more tenders — the score calls its own at act II.
    escort: [{ enemyId: 'bruiser_brawler', count: 2, role: 'anchor', sameGate: true }],
  },
  {
    id: 'yardmaster',
    label: 'The Yardmaster',
    line: 'A crane on rails, and every box on the lane is its hand. Take a container to it at speed.',
    room: 'wreck_magnet',
    enemyId: 'yardmaster',
    // SWARM-BOSSES-1 — the Pit round's Yardmaster is the gantry, not the Ashfall magnet-ball.
    // `capital_boss_yardmaster` remains the WARDEN colossus for its own encounters; this score
    // is the crane that owns the lanes and can only be derailed by its own freight.
    scoreId: 'capital_boss_crane',
  },
  {
    id: 'adjudicator_44c',
    label: 'Adjudicator 44-C',
    line: 'The lane is closed for audit. Tear the seal emitters and the clamp — the gate welds shut behind you.',
    room: 'seal_gate',
    enemyId: 'adjudicator_44c',
    scoreId: 'capital_boss_adjudicator',
    // An audit arrives with bailiffs: two plated duelists press the pilot while the seal
    // work wants doing, so the emitters and the clamp stop being a free teardown. The
    // roster's duelist — plated enough to shrug the thrown answer, committed enough to
    // keep pressing — is exactly the attendant a closing gate wants.
    escort: [{ enemyId: 'patrol_lawman', count: 2, role: 'elite', sameGate: true }],
  },
  {
    id: 'hive_hulk',
    label: 'Hive-Hulk',
    line: 'Something moved into that hulk. Nodes, armour, bay doors — the largest parts pile outside the Iron Maw.',
    room: 'hive_shaft',
    enemyId: 'hive_hulk',
    scoreId: 'capital_boss_hive_hulk',
    // Whatever moved in keeps tenders on the rope: two tether raiders contest the line the
    // whole teardown runs on — the bay doors only answer the rope — while the bays vomit.
    // Control, not more hoard: the wasps are the score's own act-II call.
    escort: [{ enemyId: 'tether_control_raider', count: 2, role: 'control', sameGate: true }],
  },
]);

/**
 * The package list a champion row fields.
 *
 * A compositional row (`packages`) speaks for itself. A capital row (`enemyId`+`scoreId`)
 * implies the one hull its score flies, then folds in the row's optional `escort` — the
 * attendant champions an escorted colossus arrives with. The hull stays package zero, so
 * the score binding (`entry.enemyId === bossEnemyId` in the wave owner) and every fold
 * consumer — opening chaff accounting, the wrap guard, prewarm, the catalog check — sees
 * one contract: escort bodies are owed champion packages exactly like the wrap's wardens.
 *
 * `escort` reads only on a capital row: a compositional row expresses attendants inside
 * `packages` directly, and carrying both is an authoring defect the catalog check reports.
 */
export function bossPackagesFor(boss) {
  if (boss && Array.isArray(boss.packages)) return boss.packages;
  const out = [];
  if (boss && typeof boss.enemyId === 'string') {
    out.push({ enemyId: boss.enemyId, count: 1, role: 'elite' });
  }
  if (boss && Array.isArray(boss.escort)) {
    for (const pkg of boss.escort) {
      if (pkg && typeof pkg.enemyId === 'string') out.push(pkg);
    }
  }
  return out;
}

/**
 * How many attendant bodies a row's own `escort` authors — 0 for solo capital rows and for
 * compositional rows (a wing's bodies are the boss composition, not an entourage). The wrap
 * guard tops this up rather than stacking on it.
 */
function swarmAuthoredEscortCount(row) {
  if (!row || !Array.isArray(row.escort)) return 0;
  let total = 0;
  for (const pkg of row.escort) {
    total += Math.max(0, Math.trunc(Number(pkg && pkg.count) || 0));
  }
  return total;
}

/**
 * A WRAPPED CHAMPION READS AS AN ESCALATION, NOT A REPRINT.
 *
 * Past wave 140 the rotation lands on a row the player already beat — and wave 150 used to be
 * the wave-10 fight verbatim. HP inflation is the one lever this mode refuses (rule 1), so the
 * wrap escalates through the mode's own currency, BODIES: the champion returns wearing a cycle
 * numeral ("Iron Maw II") and an honor guard of wardens on its own gate, folded into `packages`
 * through the exact multi-package contract the wing rows already use. Every guard body is
 * `champion: true`, so requireBoss owes it, the boss bar counts it, the affix pass can trick
 * it, and its seats come out of the opening chaff — the room stays exactly as full.
 *
 * THE GUARD SHARES THE ESCORT BUDGET A COMMAND ROW ALREADY AUTHORS. A row carrying `escort`
 * brings its own attendants, so the wrap tops the entourage UP TO the cycle's escort target —
 * `min(cycle, SWARM_WRAP_ESCORT_MAX)` — instead of stacking on it: the wardens are the
 * shortfall, never fewer than one, so the numeral's guard always reads as wardens. With an
 * authored entourage of three or fewer the total escort count never exceeds
 * SWARM_WRAP_ESCORT_MAX — the same escort ceiling every wrapped solo row already flies.
 * Compositional rows carry no `escort`: a wing's bodies are the boss composition itself, and
 * the guard stacks on them exactly as it always has.
 */
export const SWARM_WRAP_ESCORT_ENEMY = 'warden_escort';
/** A guard, not a second wing — deeper cycles harden the same escort rather than flooding it. */
export const SWARM_WRAP_ESCORT_MAX = 4;

/** The numeral a wrapped champion wears: cycle 1 (the second pass) reads 'II'. */
export function swarmCycleNumeral(cycle) {
  let n = Math.max(1, Math.trunc(Number(cycle) || 0) + 1);
  let out = '';
  for (const [v, glyph] of [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) {
    while (n >= v) { out += glyph; n -= v; }
  }
  return out;
}

/** The escalated row a wrap wears: same id, score, room and line — plus numeral and guard. */
function swarmEscalatedBoss(row, cycle) {
  // The warden guard fills the escort seats the row's own attendants leave under the cycle's
  // target — a wrapped command row keeps its authored entourage AND wears the guard, bounded
  // by the shared cap. Always at least one warden, so the honor guard is never absent.
  const guard = Math.max(1,
    Math.min(cycle, SWARM_WRAP_ESCORT_MAX) - swarmAuthoredEscortCount(row));
  return {
    ...row,
    cycle,
    label: `${row.label} ${swarmCycleNumeral(cycle)}`,
    packages: [
      ...bossPackagesFor(row),
      {
        enemyId: SWARM_WRAP_ESCORT_ENEMY,
        count: guard,
        role: 'support',
        sameGate: true,
      },
    ],
  };
}

/**
 * C01-01 — the Pit's authored course: which champion holds which boss round, in the design's
 * own order (12_SWARM_THE_PIT). Ids resolve against SWARM_BOSS_ROTATION; a missing row falls
 * back to the closest course champion still present in the data.
 */
const SWARM_COURSE_BOSSES = new Map([
  [5, 'iron_maw'],
  [10, 'corsair_wing'],
  [15, 'mirrorjaw_foreman'],
  [20, 'yardmaster'],
  [25, 'the_anvil'],
  [30, 'forge_regent'],
]);

function swarmBossRowById(id) {
  return SWARM_BOSS_ROTATION.find((row) => row && row.id === id) || null;
}

/**
 * The champion an authored course wave fields: its own row when the data carries it, otherwise
 * the nearest course wave's champion that still exists — round 30's rule exactly.
 */
function swarmCourseBossFor(w) {
  const authored = SWARM_COURSE_BOSSES.get(w);
  const row = authored ? swarmBossRowById(authored) : null;
  if (row) return row;
  let best = null;
  let bestDistance = Infinity;
  for (const [wave, id] of SWARM_COURSE_BOSSES) {
    const candidate = swarmBossRowById(id);
    if (!candidate) continue;
    const distance = Math.abs(wave - w);
    if (distance < bestDistance) { best = candidate; bestDistance = distance; }
  }
  return best || SWARM_BOSS_ROTATION[0] || null;
}

function swarmBossWithArenaIdentity(boss, arenaId, wave) {
  // Only the shared dreadnought can stand in for one of these arena champions.
  const identity = boss?.enemyId === SWARM_BOSS_ENEMY_ID ? arenaBossIdentityFor(arenaId, wave) : null;
  if (!identity) return boss;
  const label = boss.cycle > 0 ? `${identity.label} ${swarmCycleNumeral(boss.cycle)}` : identity.label;
  return { ...boss, label, line: identity.line };
}

/** Which champion a boss wave fields, with the matching local identity when given an arena. */
export function swarmBossFor(wave, arenaId = null) {
  const w = swarmWaveOf(wave);
  if (!isSwarmBossWave(w)) return null;
  if (SWARM_COURSE_BOSSES.has(w)) return swarmBossWithArenaIdentity(swarmCourseBossFor(w), arenaId, w);
  // fh2-u-endless-twists-F — past the win ONE clock answers: the endless boss
  // ORDINAL (35 is the 1st endless boss, 40 the 2nd, 45 the 3rd…) walks the full
  // roster in order, skipping the previous boss. The old two clocks (decade
  // roster + half-decade returning three) collided at their wraps — 150 Iron Maw
  // II then 155 Iron Maw V back to back. One ordinal walk can never deal the
  // same champion twice in a row, and every champion fields once before any
  // champion repeats. The escalation tier (II, V…) is a function of the ordinal:
  // cycle 1 begins when the walk re-lands on the roster's first row.
  const ordinal = Math.max(0, Math.round((w - 35) / SWARM_BOSS_EVERY));
  const roster = SWARM_BOSS_ROTATION;
  // The previous boss in the walk: the wave-30 course champion for the 1st
  // endless boss, the prior ordinal's row after that. Skipped if it would repeat.
  const previousId = ordinal > 0
    ? roster[(ordinal - 1) % roster.length]?.id
    : swarmCourseBossFor(SWARM_WAVE_MAX)?.id;
  let index = ordinal % roster.length;
  if (roster[index] && roster[index].id === previousId) index = (index + 1) % roster.length;
  const row = roster[index] || roster[0];
  const cycle = Math.floor(ordinal / roster.length);
  const boss = cycle > 0 ? swarmEscalatedBoss(row, cycle) : row;
  return swarmBossWithArenaIdentity(boss, arenaId, w);
}

/**
 * How far out the combat net names the champion a run is sailing toward. One fixed lead,
 * never a countdown: the warning lands once, on the wave exactly this many rounds before
 * the boss wave, so "Iron Maw II waits at wave 150" is a named goal and not a chorus.
 */
export const SWARM_CHAMPION_LEAD_WAVES = 3;

/**
 * The champion a run is sailing toward: the boss wave AT-OR-AFTER `wave` (asking on a boss
 * wave names the fight on the field). Returns the rotation row exactly as swarmBossFor
 * resolves it — the cycle numeral and wrap escort ride along — plus the `wave` it lands on
 * and the `distance` out, so a preview speaks without redoing the wrap math. Null past the
 * last legal boss wave.
 */
export function swarmNextBossFor(wave, arenaId = null) {
  const w = swarmWaveOf(wave);
  // C01-03 — the course cadence and the deep cadence are different clocks: through the win
  // the next champion is the next fifth round; past it fh2-u-endless-twists keeps the
  // every-fifth cadence (35, 40, 45, …), so the next champion is the next fifth round.
  const at = w <= SWARM_WAVE_MAX
    ? Math.ceil((w - SWARM_BOSS_FIRST) / SWARM_BOSS_EVERY) * SWARM_BOSS_EVERY + SWARM_BOSS_FIRST
    : Math.ceil(w / 5) * 5;
  if (at > SWARM_DEEP_WAVE_MAX) return null;
  const boss = swarmBossFor(at, arenaId);
  if (!boss) return null;
  return { ...boss, wave: at, distance: at - w };
}

/**
 * The room column's shared phase vocabulary. These are room-state TOKENS, not Helios machinery
 * forced onto every arena: each law arena translates the same token into its own machinery at
 * install. The course row owns which token a round plays; the open ladder reuses the thirty-row
 * column until its owner authors ladder-specific rooms.
 */
function clampInt(value, lo, hi) {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n)) return lo;
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

/** Normalize any input to a legal swarm wave index. */
export function swarmWaveOf(wave) {
  return clampInt(wave, 1, SWARM_DEEP_WAVE_MAX);
}

export function isSwarmBossWave(wave) {
  const w = swarmWaveOf(wave);
  if (w < SWARM_BOSS_FIRST || (w - SWARM_BOSS_FIRST) % SWARM_BOSS_EVERY !== 0) return false;
  // fh2-u-endless-twists — past the win every fifth endless round is a boss round
  // (35, 40, 45, …): the decade rounds keep their authored deep champions and the
  // half-decade rounds field the returning course champions (see swarmBossFor).
  // Rounds 1-30 keep the course cadence exactly.
  return true;
}

export function isSwarmDraftWave(wave) {
  // Wave 0 is the opening stop before round 1: the setup screen's route still opens the armory there.
  if (Number.isFinite(Number(wave)) && Number(wave) < 1) return true;
  const w = swarmWaveOf(wave);
  return w % SWARM_DRAFT_EVERY === 0;
}

export function isSwarmRefitWave(wave) {
  const w = swarmWaveOf(wave);
  return w % SWARM_REFIT_EVERY === 0;
}

/**
 * How many hostiles the room holds at once.
 *
 * Rises fast early (the first five waves are where a player decides whether this is a swarm game
 * or not), then flattens into the ceiling. Boss waves hold fewer bodies so the Dreadnought is
 * legible instead of buried.
 */
export function swarmConcurrent(wave) {
  const w = swarmWaveOf(wave);
  const ramped = SWARM_CONCURRENT_MIN + Math.floor((w - 1) * 1.35);
  const target = Math.min(SWARM_CONCURRENT_MAX, ramped);
  // A boss wave holds fewer bodies so the capital hull is legible instead of buried — but not so
  // few that the escort stops mattering.
  if (isSwarmBossWave(w)) return Math.max(SWARM_CONCURRENT_MIN, Math.min(target, 18));
  return target;
}

/**
 * Finite round quotas also anchor chip valuation. They climb early and flatten so deeper
 * rounds gain variety and pressure without turning into a health or currency treadmill.
 */
export const SWARM_QUOTA_CAP = 48;

/**
 * How far the quota must clear a full room. The old rule was "quota >= 2x concurrent", which was
 * the right IDEA — a wave must be more than its opening burst — expressed as a ratio that could
 * not survive the room getting bigger. At thirty concurrent a two-to-one quota would be sixty
 * kills and a three-minute wave.
 *
 * The thing that actually matters is an ABSOLUTE margin: you must put down a full room's worth
 * and then some, so the stream always gets to do its work and the wave always has a middle.
 *
 * Wave 1 is the exception: it should reach the first purchase quickly without inflating hull.
 * Quota 15 against a 10-hull pile clears in 23–35 s on the fast kits (.00 bench). Quota 24
 * put two of nine cells inside 45–90 s and left seven unfinished — a stall after ~22 kills,
 * or a death on the longer clock. Thinning the opening room starved unlucky seeds worse.
 * Hull values stay untouched. Later waves keep this margin and the 20+2w climb on the
 * ENDLESS LADDER. The course rounds 1-30 are exempt since DEMO-SWARM-BUDGET-1: they owe the
 * director-approved round budgets in swarmCourseCast.js, which on some rounds sit inside this
 * margin — round 2's 16 is one SWARM_CLEAR_KILLS below its concurrent+8 floor of 19. The
 * ladder past round 30 keeps the law untouched.
 */
export const SWARM_QUOTA_MARGIN = 8;

/** Wave-1-only quota-over-concurrent margin. Do not use this to weaken later waves or the cap. */
export const SWARM_QUOTA_OPENING_MARGIN = 5;

/**
 * Wave-1 kill quota off the authored course (and the purse it prices). The opening lesson
 * stays light — the .01 memo pins it at 15 while later waves carry
 * `max(concurrent + SWARM_QUOTA_MARGIN, ramp)`. The course's round 1 fields its cast
 * instead: see `swarmCastQuota`.
 */
export const SWARM_OPENING_QUOTA = 15;

/**
 * Course round 1 is "ten Wasps, one gate" (design/game/12): its quota IS the cast row's
 * body count, read from the table so the two cannot drift, and no stake or wager moves it.
 * 0 everywhere else — rounds 2-30 owe the approved round budgets (`swarmRoundBudget` in
 * swarmCourseCast.js) and past the course `swarmQuota` keeps the endless ladder.
 */
export function swarmCastQuota(wave, castRow) {
  return castRow && swarmWaveOf(wave) === 1 ? swarmOpeningCount(castRow.packages) : 0;
}

/**
 * The ordinary course's base quota for a round: round 1's cast count where the row pins one
 * (it does — ten Wasps), else the director-approved round budget for rounds 2-30
 * (swarmCourseCast.js, 2026-11-20), else the endless ladder's `swarmQuota` past the course.
 * Inputs below 1 (the pre-round stop at wave 0) normalize through `swarmWaveOf` onto the
 * round-1 opening, the same wave normalization `swarmPlanBlock` applies — the pre-round reader
 * and the plan block answer one number for the round the player is about to play.
 */
export function swarmCourseQuota(wave) {
  const castQuota = swarmCastQuota(wave, swarmCastFor(wave));
  if (castQuota > 0) return castQuota;
  const budget = swarmRoundBudget(swarmWaveOf(wave));
  return budget > 0 ? budget : swarmQuota(wave);
}

/**
 * The quota's deliverable bound. The stream's readable-arrival law — readable groups of
 * ≤3 patching the room, telegraphed breath spends of ≤7 after a substantial clear —
 * saturates near 42 admitted bodies a round under sustained fire: past that the
 * post-clear deficit locks the wave into perpetual breath holds, arrivals collapse
 * into isolated spends, and the room can no longer rebuild to opening strength
 * between breaths (measured: live peak drops under the opening at quota ≥43).
 */
export const SWARM_QUOTA_DELIVERABLE = 42;

export function swarmQuota(wave) {
  const w = swarmWaveOf(wave);
  const margin = w <= 1 ? SWARM_QUOTA_OPENING_MARGIN : SWARM_QUOTA_MARGIN;
  const floor = swarmConcurrent(w) + margin;
  // A boss wave is shorter on chaff, because the boss is the work.
  if (isSwarmBossWave(w)) {
    return Math.min(SWARM_QUOTA_CAP, Math.max(floor, 20 + Math.floor(w / 2)));
  }
  if (w === 1) {
    return Math.min(SWARM_QUOTA_CAP, Math.max(floor, SWARM_OPENING_QUOTA));
  }
  // S10 round length: a competent pilot resolves ~0.4–0.6 hulls a second once
  // dodging, aiming, and repositioning are priced in, so 26 + 4w lands waves
  // 2–4 at the top of the 60–90 s round band — the stream's deliverable bound.
  // The debut band holds there while new silhouettes still carry the escalation;
  // once the whole roster is out the only lever left is body count, so the tail
  // climbs to the hard cap by wave 22.
  //
  // PIT-01 — the early ramp climbs min(26 + 4w, 4 + 6w): the 4 + 6w leg walks the
  // opening rounds up from the cast-pinned ten (16, 22, 28 on rounds 2–4) instead
  // of the old 3.4× round-2 cliff, meets 26 + 4w at round 11, then yields to it.
  const bound = w < 16 ? SWARM_QUOTA_DELIVERABLE : Math.min(SWARM_QUOTA_CAP, w + 26);
  return Math.min(bound, Math.max(floor, Math.min(26 + w * 4, 4 + w * 6)));
}

/**
 * WHERE THE STAT CURVE STOPS.
 *
 * `makeEnemySpawnSpec` → `scaleCombatant` raises hull, armor and shield by 12% per level
 * (`src/systems/combat.js`). That is hit-point inflation, which this mode is forbidden to use.
 * Swarm materialization still passes `swarmLevel` into that path, so the only legal return is 1
 * at every wave. Count, composition, mass, hazards and bearings carry the difficulty curve —
 * the course's own debuts and the concurrency ramp are the intensity dials.
 */
export function swarmLevel(wave) {
  swarmWaveOf(wave);
  return 1;
}

/** The archetypes legal at this wave, in roster order. */
export function swarmRosterFor(wave) {
  const w = swarmWaveOf(wave);
  return SWARM_ROSTER.filter((entry) => w >= entry.fromWave);
}

/**
 * Every enemy id a wave can actually field: the unlocked roster plus the champion's
 * packages on a boss wave. The launch and between-round GPU warms scope their exemplar
 * work to this set — hulls a wave can never spawn are deferred to the dwell before it.
 */
export function swarmEligibleEnemyIds(wave) {
  const w = swarmWaveOf(wave);
  const ids = new Set();
  for (const entry of swarmRosterFor(w)) ids.add(entry.enemyId);
  // C01-04 — the course's cast table is the wave's real field list on authored rounds:
  // it may name a silhouette ahead of the roster clock, so eligibility takes the union.
  // The union is cumulative over the course like the roster's is over the ladder: a hull the
  // run already fielded can still be standing (the surviving cohort carries between rounds),
  // so a later wave's prewarm must never let it leave the covered set.
  for (let round = 1; round <= w; round += 1) {
    for (const enemyId of swarmCastIdsFor(round)) ids.add(enemyId);
  }
  const boss = swarmBossFor(w);
  if (boss) {
    // bossPackagesFor, not boss.packages: the capital champion rows carry `enemyId` and no
    // `packages` key, so reading the field directly made the Foreman/Regent (and the new Brood
    // champions) invisible to the launch/dwell prewarm — hulls the wave does field, missed.
    for (const pkg of bossPackagesFor(boss)) {
      if (pkg && pkg.enemyId) ids.add(pkg.enemyId);
    }
  }
  return ids;
}

const SWARM_ENEMY_IDS = new Set(ENEMY_TYPES.map((enemy) => enemy.id));

/**
 * Catalog check for every enemy id the swarm content names — roster rows and boss-rotation
 * packages. makeEnemySpawnSpec still falls back safely at runtime (a bad id spawns a wasp and
 * logs), but AUTHORED content is not allowed to lean on that path: a typo'd roster id is a
 * defect to fail, not a spawn to substitute. Mirrors catalogQuestionIssues' shape.
 */
export function swarmCatalogIssues() {
  const issues = [];
  const check = (path, enemyId) => {
    if (typeof enemyId !== 'string' || !SWARM_ENEMY_IDS.has(enemyId)) {
      issues.push({ path, message: `unknown enemyId ${JSON.stringify(enemyId)}` });
    }
  };
  SWARM_ROSTER.forEach((entry, i) => {
    check(`swarmRoster[${i}].enemyId`, entry && entry.enemyId);
  });
  SWARM_BOSS_ROTATION.forEach((boss, i) => {
    bossPackagesFor(boss).forEach((pkg, j) => {
      check(`bossRotation[${i}].packages[${j}].enemyId`, pkg && pkg.enemyId);
    });
    // A capital champion's score id must name a shipped encounter — the wave owner hands the
    // spawned hull to `capitalBossEncounters` by that id, and a typo is a boss that never wakes.
    if (boss && boss.scoreId != null && !Object.hasOwn(CAPITAL_BOSS_ENCOUNTERS, boss.scoreId)) {
      issues.push({ path: `bossRotation[${i}].scoreId`, message: `unknown scoreId ${JSON.stringify(boss.scoreId)}` });
    }
    if (boss && boss.trickId != null && !hunterTrickById(boss.trickId)) {
      issues.push({ path: `bossRotation[${i}].trickId`, message: `unknown trickId ${JSON.stringify(boss.trickId)}` });
    }
    // `escort` is a capital-row field — on a packages row bossPackagesFor never reads it, so
    // carrying both is dead authoring and belongs inside `packages` outright.
    if (boss && Array.isArray(boss.packages) && Array.isArray(boss.escort)) {
      issues.push({ path: `bossRotation[${i}].escort`, message: 'escort on a packages row is ignored — fold attendants into packages' });
    }
    // The wrap's shared escort budget is bounded by the authored entourage staying under the
    // guard ceiling — keep every attendant count inside the same band the fold can cap.
    if (boss && !Array.isArray(boss.packages) && Array.isArray(boss.escort)) {
      const total = swarmAuthoredEscortCount(boss);
      if (!(total > 0)) {
        issues.push({ path: `bossRotation[${i}].escort`, message: 'escort authors no attendant bodies' });
      } else if (total > SWARM_WRAP_ESCORT_MAX) {
        issues.push({ path: `bossRotation[${i}].escort`, message: `escort authors ${total} attendants — over the shared escort cap ${SWARM_WRAP_ESCORT_MAX}` });
      }
    }
  });
  return issues;
}

/**
 * The archetype that first becomes legal on exactly this wave, or null. Used for the wave banner.
 * Wave 1 has no newcomer by definition — on the first wave everything is new, so calling the wasp
 * out would be noise rather than a warning.
 */
export function swarmNewcomerFor(wave) {
  const w = swarmWaveOf(wave);
  if (w <= 1) return null;
  const newcomer = swarmCastNewcomerFor(w);
  return newcomer ? SWARM_ROSTER.find(entry => entry.enemyId === newcomer.enemyId) : null;
}

/**
 * SF-062 — the mass-and-gap round. Every sixth wave (boss waves excluded) the room becomes a
 * geometry problem: light pursuers open first — ammunition, not threat — while a chord of
 * monolith cover closes one side of the room with exactly two gaps left navigable, and the
 * wave's heaviest legal body arrives late through that wall's gate. Nothing inflates: hull,
 * quota and concurrency stay authored; the wall is collision geometry, and SF-067 wear means
 * the player can break a third gap open if they spend the hull for it.
 */
export const SWARM_MASS_GAP_EVERY = 6;
/** The wall's muscle lands ~4.5 s in — after the fodder opens, before the stream fills. */
export const SWARM_MASS_GAP_CLOSE_TICKS = 270;
export const SWARM_MASS_GAP_WALL_ROCKS = 9;
export const SWARM_MASS_GAP_WALL_DISTANCE = 250;
export const SWARM_MASS_GAP_ROCK_RADIUS = 26;
/** Stream bias for light pursuers on a mass-gap wave — the room keeps feeding ammunition. */
export const SWARM_MASS_GAP_FODDER_SCALE = 1.4;

/** Light pursuer roles — the bodies a mass-gap wave hands the player to throw. */
export const SWARM_FODDER_ROLES = Object.freeze(['mass', 'pressure']);
/** Wall muscle in preference order — the body that makes the corridor read as closed. */
const SWARM_WALL_ROLES = Object.freeze(['anchor', 'elite', 'control', 'disruptor']);

export function isSwarmMassGapWave(wave) {
  const w = swarmWaveOf(wave);
  return w >= SWARM_MASS_GAP_EVERY && w % SWARM_MASS_GAP_EVERY === 0 && !isSwarmBossWave(w);
}

/** The light-pursuer slice of the legal roster, for the mass-gap opening burst. */
export function swarmFodderRoster(wave) {
  return swarmRosterFor(wave).filter((entry) => SWARM_FODDER_ROLES.includes(entry.role));
}

/** The heaviest legal wall-muscle archetype for the wave, or null before one unlocks. */
export function swarmWallPickFor(wave, excludeId) {
  const legal = swarmRosterFor(wave).filter((entry) => entry.enemyId !== excludeId);
  for (const role of SWARM_WALL_ROLES) {
    let best = null;
    for (const entry of legal) {
      if (entry.role !== role) continue;
      if (!best || entry.weight > best.weight) best = entry;
    }
    if (best) return best;
  }
  return null;
}

// ── NXB-017 — the three-round act, waves 25–27 ───────────────────────────────────────────────
// The bank specifies individual good rounds; the act composes three adjacent slots into one
// legible escalation: exploit a body, protect the opportunity, then apply the learned
// interaction under combined pressure. Waves 25–27 are the first quiet window past the roster
// clock — every archetype is legal, and no debut, mass-gap or boss flag fires — and the phase
// cycle happens to hand each round the room its question asks for. So the act authors there
// instead of adding a mode: the same pure planner, the same quota/concurrency budgets, the
// same finite cohort. An act round only rewrites the opening recipe and the stream's bias;
// gates, timing, quota, draft and clear law all stay the wave's own.
//
//   r1 loose_plate    — LOOSE MASS VS AN EXPOSED HULL. Throw-class fodder on three bearings
//                       and loose-plate rock drifting on the sag are ammunition; the bruiser
//                       that commits alone a beat later is the exposed target. Guns cannot
//                       shove a terrain-class hull — the room's mass is the lever.
//   r2 furnace_active — THE SPECIALIST CONTESTS THE USE. A tether raider stages alone on its
//                       own bearing (the same readable beat a debut uses) and fights the
//                       player for the line r1 taught, while the lit furnace shoves the
//                       centre off the stand-and-throw spot.
//   r3 shutter_slow   — THE LEARNED INTERACTION UNDER COMBINED PRESSURE. The anchor (mass
//                       420) and the specialist return on one bearing while the whole room
//                       leans. The anchor's snare well bites only across its telegraphed
//                       commit; its recovery leg is the counter-window, and the lean drags
//                       the hull exactly then.
function freezeDeep(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    for (const item of value) freezeDeep(item);
  } else {
    for (const key of Object.keys(value)) freezeDeep(value[key]);
  }
  return Object.freeze(value);
}

export const SWARM_ACT_ID = 'mooring_line';
/** LW-04 — the second three-round act, waves 32–34. Same contract, new questions. */
export const SWARM_ACT_BREAKER_YARD_ID = 'breaker_yard';
export const SWARM_ACT_ROUNDS = 3;
/** Staged act bodies land on the same readable beat a debut uses — alone, a little far out. */
export const SWARM_ACT_STAGED_TICKS = SWARM_DEBUT_TICKS;
export const SWARM_ACT_STAGED_DISTANCE = SWARM_DEBUT_DISTANCE;

/**
 * Authored opening recipes by wave. `gateIndex` walks this wave's gate ring; 'free' takes the
 * first bearing no earlier package uses; 'same' shares the previous package's gate — the r3
 * pair arrives as one event. `staged` marks a body the wave owes like a debut: refused seats
 * are re-queued, never dropped.
 */
export const SWARM_ACT = freezeDeep({
  26: {
    id: SWARM_ACT_ID,
    round: 1,
    arenaPhase: 'loose_plate',
    question: 'One hull commits alone through the loose rock — the room is full of mass that is not yours yet.',
    streamBias: 'fodder',
    packages: freezeDeep([
      { enemyId: 'wasp_swarmer', count: 7, gateIndex: 0, atTick: 0 },
      { enemyId: 'choir_zealot', count: 6, gateIndex: 2, atTick: 12 },
      { enemyId: 'reaver_pirate', count: 5, gateIndex: 4, atTick: 24 },
      { enemyId: 'bruiser_brawler', count: 1, gate: 'free', atTick: SWARM_ACT_STAGED_TICKS, distance: SWARM_ACT_STAGED_DISTANCE, staged: true },
    ]),
  },
  27: {
    id: SWARM_ACT_ID,
    round: 2,
    arenaPhase: 'furnace_active',
    question: 'Something else wants the other end of the line — and the middle of the room is lit.',
    streamBias: 'fodder',
    packages: freezeDeep([
      { enemyId: 'wasp_swarmer', count: 6, gateIndex: 0, atTick: 0 },
      { enemyId: 'detonator_dart', count: 5, gateIndex: 1, atTick: 12 },
      { enemyId: 'reaver_pirate', count: 4, gateIndex: 2, atTick: 24 },
      { enemyId: 'choir_zealot', count: 3, gateIndex: 3, atTick: 36 },
      { enemyId: 'tether_control_raider', count: 1, gate: 'free', atTick: SWARM_ACT_STAGED_TICKS, distance: SWARM_ACT_STAGED_DISTANCE, staged: true },
    ]),
  },
  28: {
    id: SWARM_ACT_ID,
    round: 3,
    arenaPhase: 'shutter_slow',
    question: 'The anchor bites only when it means it — its own cycle is the opening.',
    streamBias: 'fodder',
    packages: freezeDeep([
      { enemyId: 'wasp_swarmer', count: 6, gateIndex: 0, atTick: 0 },
      { enemyId: 'reaver_pirate', count: 5, gateIndex: 2, atTick: 12 },
      { enemyId: 'choir_zealot', count: 5, gateIndex: 4, atTick: 24 },
      { enemyId: 'field_anchor_controller', count: 1, gate: 'free', atTick: SWARM_ACT_STAGED_TICKS + 60, distance: SWARM_ACT_STAGED_DISTANCE + 30, staged: true },
      // The r2 specialist rides the anchor's bearing — the contest and the anchor arrive as
      // one event instead of two lectures.
      { enemyId: 'tether_control_raider', count: 1, gate: 'same', atTick: SWARM_ACT_STAGED_TICKS + 60, distance: SWARM_ACT_STAGED_DISTANCE + 30, staged: true },
    ]),
  },
  // ── LW-04 — the second act, waves 32–34 ('breaker_yard') ───────────────────────────
  // The mooring line asked about bodies: an exposed hull, a specialist, then both under
  // pressure. The yard asks about LINKS — a warden's guard, a jackal's mine lane, then the
  // full composition arriving as two linked pairs inside a closing lane. Waves 32–34 are
  // the next quiet window past the roster clock (last unlock at 22, boss at 30, no debut,
  // mass-gap or character slot fires): every archetype is already legal, and — like the
  // first act — the phase cycle happens to hand each round the room its question asks
  // for. The act still owns the token outright; it simply agrees with the dealt one.
  //
  //   r1 furnace_active     — THE GUARD LINK. A warden lands a beat late with a corsair on
  //                           its bearing — the ward is the prize, the screen is the
  //                           problem — while the lit centre shoves everything off the
  //                           stand-and-fight spot.
  //   r2 shutter_slow       — THE MINE LANE. A jackal sows its lane while the room leans
  //                           and a brawler commits on the same bearing; the darts and
  //                           fodder already inbound are fuse or payload, the player's
  //                           choice.
  //   r3 shutter_lane_close — THE COMPOSITION UNDER A FIRE CAP. Warden + anchor on one
  //                           bearing, jackal + tether on another, a full breath apart —
  //                           four specialists, two links, one kill order — while the room
  //                           sweeps and mines the lane the opening burst chose (the pairs
  //                           work their own gates). `shooterCap` bounds the simultaneous
  //                           cohort GUNS so the board stays readable: the wave owner
  //                           clears at most three hulls to fire at once instead of the
  //                           wave table's eight. Specialist verbs — mines, tether, the
  //                           snare ring — are not guns and stay unbounded; the stagger,
  //                           not the cap, is what keeps an escape window open.
  32: {
    id: SWARM_ACT_BREAKER_YARD_ID,
    round: 1,
    arenaPhase: 'furnace_active',
    question: 'One hull in this pack is guarded — the screen is the problem, not the prize it shields.',
    streamBias: 'fodder',
    packages: freezeDeep([
      { enemyId: 'wasp_swarmer', count: 6, gateIndex: 0, atTick: 0 },
      { enemyId: 'reaver_pirate', count: 5, gateIndex: 2, atTick: 12 },
      { enemyId: 'choir_zealot', count: 4, gateIndex: 4, atTick: 24 },
      // The guard and its ward arrive as one event, on a bearing the burst does not use.
      { enemyId: 'warden_escort', count: 1, gate: 'free', atTick: SWARM_ACT_STAGED_TICKS + 30, distance: SWARM_ACT_STAGED_DISTANCE, staged: true },
      { enemyId: 'corsair_raider', count: 1, gate: 'same', atTick: SWARM_ACT_STAGED_TICKS + 30, distance: SWARM_ACT_STAGED_DISTANCE, staged: true },
    ]),
  },
  33: {
    id: SWARM_ACT_BREAKER_YARD_ID,
    round: 2,
    arenaPhase: 'shutter_slow',
    question: 'The jackal is sowing a mine lane while the room leans — the pack is the fuse or the payload.',
    streamBias: 'fodder',
    packages: freezeDeep([
      { enemyId: 'wasp_swarmer', count: 5, gateIndex: 0, atTick: 0 },
      { enemyId: 'detonator_dart', count: 5, gateIndex: 1, atTick: 12 },
      { enemyId: 'reaver_pirate', count: 5, gateIndex: 3, atTick: 24 },
      { enemyId: 'mine_layer_jackal', count: 1, gate: 'free', atTick: SWARM_ACT_STAGED_TICKS + 60, distance: SWARM_ACT_STAGED_DISTANCE + 30, staged: true },
      // The brawler rides the sower's bearing — the lane and its guard are one problem.
      { enemyId: 'bruiser_brawler', count: 1, gate: 'same', atTick: SWARM_ACT_STAGED_TICKS + 60, distance: SWARM_ACT_STAGED_DISTANCE + 30, staged: true },
    ]),
  },
  34: {
    id: SWARM_ACT_BREAKER_YARD_ID,
    round: 3,
    arenaPhase: 'shutter_lane_close',
    // A finite simultaneous-fire budget (see _shapeSwarmFire in survivalWave.js): the
    // composition already asks for a kill order, so the room never opens more guns at
    // once than the player can read. Absent on other rounds — the wave table rules there.
    shooterCap: 3,
    question: 'The lane closes on the fodder while two linked pairs land their own bearings — which link breaks first?',
    streamBias: 'fodder',
    packages: freezeDeep([
      { enemyId: 'wasp_swarmer', count: 5, gateIndex: 0, atTick: 0 },
      { enemyId: 'choir_zealot', count: 4, gateIndex: 2, atTick: 12 },
      // Two linked pairs, two bearings, a full breath apart: the guarded anchor reads as
      // its own event and the mine lane is down before the jackal's pack lands — an
      // escape window stays open through the stack.
      { enemyId: 'warden_escort', count: 1, gate: 'free', atTick: SWARM_ACT_STAGED_TICKS + 60, distance: SWARM_ACT_STAGED_DISTANCE + 30, staged: true },
      { enemyId: 'field_anchor_controller', count: 1, gate: 'same', atTick: SWARM_ACT_STAGED_TICKS + 60, distance: SWARM_ACT_STAGED_DISTANCE + 30, staged: true },
      { enemyId: 'mine_layer_jackal', count: 1, gate: 'free', atTick: SWARM_ACT_STAGED_TICKS + 120, distance: SWARM_ACT_STAGED_DISTANCE + 30, staged: true },
      { enemyId: 'tether_control_raider', count: 1, gate: 'same', atTick: SWARM_ACT_STAGED_TICKS + 120, distance: SWARM_ACT_STAGED_DISTANCE + 30, staged: true },
    ]),
  },
});

/** The authored act round for this wave, or null on an ordinary generated wave. */
export function swarmActFor(wave) {
  const w = swarmWaveOf(wave);
  // C01-04 — the course cast owns rounds 1–30 outright, so the mooring_line act's authored
  // slots (26–28) now field Umbrella Again / Tailgate / Black Friday instead of its lesson
  // compositions. The act rows stay in the table for the record (and their own honesty
  // check); the breaker-yard act past the course's win (32–34) is untouched.
  if (swarmCastFor(w)) return null;
  return SWARM_ACT[w] || null;
}

/**
 * NXI-066 — does an authored act round stay inside the wave's own contract? Issues, empty when
 * honest. An act may only field bodies the wave's roster has already unlocked (no early
 * debuts stealing a later wave's tell), must hold its burst inside the shared spawn budget,
 * and must keep the opening lane useful: distinct bearings for its groups, never every gate.
 */
export function swarmActIssues(wave, act = SWARM_ACT[swarmWaveOf(wave)]) {
  const w = swarmWaveOf(wave);
  if (!act) return [];
  const issues = [];
  if (!Array.isArray(act.packages) || act.packages.length === 0) {
    issues.push({ path: 'packages', message: `act wave ${w} authors no packages` });
    return issues;
  }
  let total = 0;
  const used = [];
  for (const spec of act.packages) {
    const entry = SWARM_ROSTER.find((r) => r.enemyId === (spec && spec.enemyId));
    if (!entry) {
      issues.push({ path: 'packages', message: `act wave ${w} fields unknown enemy '${spec && spec.enemyId}'` });
      continue;
    }
    if (entry.fromWave > w) {
      issues.push({ path: 'packages', message: `act wave ${w} fields '${entry.enemyId}' before its wave-${entry.fromWave} unlock` });
    }
    const count = Number(spec && spec.count);
    if (!Number.isInteger(count) || count < 1) {
      issues.push({ path: 'packages', message: `act wave ${w} package '${entry.enemyId}' has no legal count` });
    } else {
      total += count;
    }
    // NXI-065 — resolve the gate the way the planner will, then check the lane survives.
    const gate = spec.gate === 'free'
      ? swarmFreeGateFor(w, used)
      : spec.gate === 'same'
        ? (used.length ? used[used.length - 1] : swarmGateFor(w, 0))
        : swarmGateFor(w, Number.isInteger(spec.gateIndex) ? spec.gateIndex : used.length);
    used.push(gate);
  }
  if (total > SPAWN_BUDGET_DEFAULT_MAX) {
    issues.push({ path: 'packages', message: `act wave ${w} scheduled population ${total} exceeds budget ${SPAWN_BUDGET_DEFAULT_MAX}` });
  }
  if (new Set(used).size >= GATES.length) {
    issues.push({ path: 'packages', message: `act wave ${w} blocks every gate — no opening lane survives` });
  }
  return issues;
}

/**
 * Resolve an authored act round into plan `packages` — the same shape `swarmOpeningPackages`
 * returns, so every downstream consumer (schedule, dispatch, owed-body law) sees one contract.
 * Roles come from the canonical roster, never the act table.
 */
export function swarmActPackages(wave, seed = null) {
  const w = swarmWaveOf(wave);
  const act = SWARM_ACT[w];
  if (!act) return [];
  const used = [];
  const resolved = act.packages.map((spec, index) => {
    const entry = SWARM_ROSTER.find((r) => r.enemyId === spec.enemyId);
    const gateGroup = spec.gate === 'free'
      ? swarmFreeGateFor(w, used)
      : spec.gate === 'same'
        ? (used.length ? used[used.length - 1] : swarmGateFor(w, 0))
        : swarmGateFor(w, Number.isInteger(spec.gateIndex) ? spec.gateIndex : index);
    used.push(gateGroup);
    const count = Math.max(1, spec.count | 0);
    return {
      atTick: Number.isInteger(spec.atTick) ? spec.atTick : 0,
      gateGroup,
      role: entry ? entry.role : 'pressure',
      enemyId: spec.enemyId,
      count,
      batchSize: count,
      batchGapTicks: 0,
      ...(spec.staged === true ? { staged: true } : {}),
      ...(Number.isFinite(spec.distance) ? { distance: spec.distance } : {}),
    };
  });
  // fh2-u-endless-twists — the breaker-yard act (waves 32-34) authors its
  // opening outright, so its stacked twists append their bodies here instead
  // of riding the generated burst. The act totals stay far under the 24 cap.
  if (w > SWARM_WAVE_MAX) {
    let index = resolved.length;
    for (const twist of survivalEndlessTwistsFor(w, { boss: isSwarmBossWave(w), seed })) {
      for (const spec of twist.opening || []) {
        const count = Math.max(1, Math.trunc(Number(spec.count) || 0));
        resolved.push({
          atTick: 12 * index,
          gateGroup: swarmGateFor(w, index + 1),
          role: spec.role,
          enemyId: spec.enemyId,
          count,
          batchSize: count,
          batchGapTicks: 0,
        });
        index += 1;
      }
    }
  }
  return resolved;
}

// ── C01-04 — the course cast: each authored round fields the bodies its twist names ─────────
// The cast table (src/data/swarmCourseCast.js) is the composition authority on rounds 1–30:
// its `packages` resolve to the same plan-package shape the generated burst and the act table
// produce, and its `stream` becomes the wave's reinforcement roster outright — the mix the
// line promises for the whole round, not just the opening. The generated machinery (debut
// clock, mass-gap wall, character cameo) stays the fallback for the open ladder past 30.

/**
 * Every enemy id a course wave can field through authored content, in promise order — the
 * champion's own packages first (a boss round's star), then the cast stream, then any
 * package-only extras. Used to find which of them is genuinely new on this round.
 */
function swarmCastWaveIds(w, boss) {
  const ids = [];
  if (boss) {
    for (const pkg of bossPackagesFor(boss)) {
      if (pkg && pkg.enemyId && !ids.includes(pkg.enemyId)) ids.push(pkg.enemyId);
    }
  }
  for (const id of swarmCastIdsFor(w)) {
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

let castDebuts = null;
/**
 * The course wave an enemy id first fields on — counting the champion packages alongside the
 * cast rows, so the Corsair Wing's wave-10 debut is what introduces the corsair silhouette.
 * Null for ids no authored wave fields.
 */
export function swarmCastDebutWaveFor(enemyId, upToWave = SWARM_WAVE_MAX) {
  // Derive once, including champion-only first appearances. Stream selection
  // and warm planning used to walk the whole cast once for every candidate.
  if (!castDebuts) {
    castDebuts = new Map();
    for (let w = 1; w <= SWARM_WAVE_MAX; ++w) {
      for (const id of swarmCastWaveIds(w, swarmBossFor(w))) {
        if (!castDebuts.has(id)) castDebuts.set(id, w);
      }
    }
  }
  const debut = castDebuts.get(enemyId);
  return debut <= swarmWaveOf(upToWave) ? debut : null;
}

/**
 * The wave's reinforcement roster under the cast: the row's stream with roles from the
 * canonical roster and `fromWave` set to the id's course debut — so the fresh-silhouette
 * weight boost in pickSwarmArchetype follows the course's own clock instead of the ladder's.
 */
export function swarmCastStreamFor(wave, cast = swarmCastFor(swarmWaveOf(wave))) {
  const w = swarmWaveOf(wave);
  if (!cast) return [];
  return cast.stream.map((entry) => {
    const canonical = SWARM_ROSTER.find((r) => r.enemyId === entry.enemyId);
    return {
      enemyId: entry.enemyId,
      role: canonical ? canonical.role : 'pressure',
      weight: entry.weight,
      fromWave: swarmCastDebutWaveFor(entry.enemyId, w) || w,
    };
  });
}

/**
 * The silhouette a cast round introduces — the first id (champion packages first, then cast
 * order) whose course debut is this wave and which the roster can name. Null when the round
 * fields nothing new — the slam card and the "X is new." line then stay quiet rather than
 * naming a roster-clock body the cast never fields.
 */
export function swarmCastNewcomerFor(wave, boss = undefined) {
  const w = swarmWaveOf(wave);
  if (!swarmCastFor(w)) return null;
  const champion = boss === undefined ? swarmBossFor(w) : boss;
  for (const enemyId of swarmCastWaveIds(w, champion)) {
    if (swarmCastDebutWaveFor(enemyId, w) !== w) continue;
    const canonical = SWARM_ROSTER.find((r) => r.enemyId === enemyId);
    if (canonical) return { enemyId: canonical.enemyId, name: canonical.name };
  }
  return null;
}

/**
 * Resolve a cast round into plan `packages` — the same contract swarmActPackages and
 * swarmOpeningPackages emit, so every downstream consumer (schedule, dispatch, owed-body
 * law) sees one shape. The champion's own packages fold in first on boss rounds, exactly
 * as the generated burst fields them; the row's authored packages follow.
 */
export function swarmCastPackages(wave, bossOverride, cast = swarmCastFor(swarmWaveOf(wave))) {
  const w = swarmWaveOf(wave);
  if (!cast) return [];
  const boss = bossOverride === undefined ? swarmBossFor(w) : bossOverride;
  const packages = boss ? swarmBossOpeningPackages(w, boss) : [];
  const used = packages.map((pkg) => pkg.gateGroup);
  // Two gate passes, so the solo-arrival law holds regardless of row order: literal and
  // index bearings land first, then 'same' rides the spec before it and 'free' takes the
  // first bearing NO package in this wave already uses — the debut's own gate, guaranteed.
  const resolved = new Array(cast.packages.length);
  cast.packages.forEach((spec, index) => {
    const defers = spec.gate === 'free' || spec.gate === 'same'
      || (spec.gate == null && !Number.isInteger(spec.gateIndex)
        && (spec.debut === true || spec.staged === true));
    if (defers) return;
    const gateGroup = typeof spec.gate === 'string'
      ? spec.gate
      : swarmGateFor(w, Number.isInteger(spec.gateIndex) ? spec.gateIndex : index);
    resolved[index] = gateGroup;
    used.push(gateGroup);
  });
  let lastGate = resolved.find((gate) => gate != null) || null;
  cast.packages.forEach((spec, index) => {
    if (resolved[index] != null) { lastGate = resolved[index]; return; }
    const gateGroup = spec.gate === 'same'
      ? (lastGate || swarmGateFor(w, 0))
      : swarmFreeGateFor(w, used);
    resolved[index] = gateGroup;
    used.push(gateGroup);
    lastGate = gateGroup;
  });
  cast.packages.forEach((spec, index) => {
    const solo = spec.debut === true || spec.staged === true;
    const count = Math.max(1, spec.count | 0);
    packages.push({
      atTick: Number.isInteger(spec.atTick) ? spec.atTick : (solo ? SWARM_DEBUT_TICKS : index * 12),
      gateGroup: resolved[index],
      role: typeof spec.role === 'string' && spec.role
        ? spec.role
        : (SWARM_ROSTER.find((r) => r.enemyId === spec.enemyId) || {}).role || 'pressure',
      enemyId: spec.enemyId,
      count,
      batchSize: count,
      batchGapTicks: 0,
      ...(spec.debut === true ? { debut: true } : {}),
      ...(spec.staged === true ? { staged: true } : {}),
      // PRI-11a — the opening-beat flag is a spec field like debut/staged: it rides the
      // resolved package so schedule expansion, not the planner, sees one package shape.
      ...(spec.afterOpeningBeat === true ? { afterOpeningBeat: true } : {}),
      ...(Number.isFinite(spec.weaponDamageMult) ? { weaponDamageMult: spec.weaponDamageMult } : {}),
      ...(Number.isFinite(spec.distance)
        ? { distance: spec.distance }
        : (solo ? { distance: SWARM_DEBUT_DISTANCE } : {})),
    });
  });
  const { closer } = cast;
  if (closer) {
    packages.push({
      atTick: 0, gateGroup: 'front', enemyId: closer.enemyId, count: 1, batchSize: 1, batchGapTicks: 0,
      role: closer.role || (SWARM_ROSTER.find((r) => r.enemyId === closer.enemyId) || {}).role || 'pressure',
      staged: true, distance: SWARM_DEBUT_DISTANCE,
      ...(Number.isFinite(closer.weaponDamageMult) ? { weaponDamageMult: closer.weaponDamageMult } : {}),
      atOwedLeft: SWARM_CLOSER_AT_OWED, closerLine: closer.line,
    });
  }
  return packages;
}

/**
 * The room-state token for this wave. Boss waves get the arc's loudest room; everything else
 * walks the cycle. This names WHICH state the wave plays, never WHAT gets built — the arena's
 * own law module owns the translation at install (see the room column's ownership note).
 * The signature stays wave-only on purpose: authored act rounds override the token outright,
 * and pact mutators wrap it through applyMutators; the arena arrives later, at the install
 * dispatch in survivalArena.
 */
export function swarmArenaRoom(wave) {
  const w = swarmWaveOf(wave);
  // The ladder owner has no rows yet; until it does, it reuses the authored thirty-round room
  // column rather than resurrecting the deleted six-round modulo.
  return swarmCourseFor(((w - 1) % 30) + 1)?.room || { phase: 'idle', machines: [] };
}

export function swarmArenaPhase(wave, seed = null) {
  const w = swarmWaveOf(wave);
  if (isSwarmBossWave(w)) return 'boss';
  // fh2-u-endless-twists — past the course, a twist-round's room law is its first
  // phase-carrying twist's phase (Anchor Room, Furnace Lane, Cross Current,
  // Split Flanks). Rounds 1-30 keep the course room column byte-identical.
  if (w > SWARM_WAVE_MAX) {
    const twist = survivalEndlessTwistsFor(w, { boss: false, seed }).find((row) => row.phase);
    if (twist) return twist.phase;
  }
  return swarmArenaRoom(w).phase || 'idle';
}

/**
 * Weighted archetype pick from a [0,1) roll. Pure: the caller owns the RNG stream.
 * Weights are biased toward the newest unlock for its first two waves, so a fresh silhouette
 * actually shows up in the wave that introduced it rather than losing a dice roll to chaff.
 */
export function pickSwarmArchetype(wave, roll, roster) {
  // A roster override carries the plan's own shares — build pressure may have bent the weights,
  // a mutator may have re-timed an unlock (heavies_only fields heavies from wave 1, which the
  // plan declares with an earlier fromWave). Unknown enemy ids are still never trusted, and an
  // entry's role always comes from the canonical roster: the plan can bend shares and timing,
  // never an archetype's identity.
  const w = swarmWaveOf(Number.isInteger(wave) && wave >= 1 ? wave : 1);
  const base = Array.isArray(roster) && roster.length > 0
    ? roster.flatMap((entry) => {
        if (!entry || typeof entry.enemyId !== 'string') return [];
        const canonical = SWARM_ROSTER.find((r) => r.enemyId === entry.enemyId);
        if (!canonical) return [];
        const unlock = Number.isInteger(entry.fromWave) ? entry.fromWave : canonical.fromWave;
        if (unlock > w) return [];
        return [{ ...entry, role: canonical.role, fromWave: unlock }];
      })
    : swarmRosterFor(w);
  if (base.length === 0) return SWARM_ROSTER[0];
  let total = 0;
  const weights = base.map((entry) => {
    const fresh = w - entry.fromWave;
    const boost = fresh >= 0 && fresh < 2 ? 2.5 : 1;
    const weight = Math.max(0.001, (Number(entry.weight) || 0) * boost);
    total += weight;
    return weight;
  });
  const r = (Number.isFinite(roll) ? Math.abs(roll) % 1 : 0) * total;
  let acc = 0;
  for (let i = 0; i < base.length; i++) {
    acc += weights[i];
    if (r < acc) return base[i];
  }
  return base[base.length - 1];
}

/** Gate for the nth arrival of a wave. Walks the ring so pressure never settles on one bearing. */
export function swarmGateFor(wave, index) {
  const w = swarmWaveOf(wave);
  const i = Number.isInteger(index) && index >= 0 ? index : 0;
  // A wave-dependent stride keeps consecutive waves from reusing the same bearing order.
  const stride = 1 + (w % (GATES.length - 1));
  return GATES[(w + i * stride) % GATES.length];
}

/**
 * XP and credits for clearing a swarm wave. Scales with the quota so a longer wave pays more,
 * and stays close to the arc's purse so the draft re-roll price (6 + 3*wave) means the same thing
 * in both rulesets.
 *
 * DEMO-SWARM-BUDGET-1-R2 — the approved round budgets (swarmCourseCast.js) field fewer bodies,
 * so the kill leg of the 04 §3 level curve comes up short (204 XP through round 10). The clear
 * purse is the round-indexed knob, so it carries the round pacing the kills no longer do: at
 * 64 + 14 a wave the pinned checkpoints hold again — level 6 by round 3, level 14 by round 10 —
 * and the thirty-round total lands within a dozen XP of the pre-budget curve.
 */
export function swarmRewards(wave) {
  const w = swarmWaveOf(wave);
  return {
    xp: 64 + w * 14,
    // Priced off the QUOTA, not the wave number, so one body is worth a whole, legible 2 credits
    // exactly as it is on the arc — the purse follows how much work the wave actually asks for.
    credits: swarmQuota(w) * 2 + (isSwarmBossWave(w) ? 40 : 0),
  };
}

/**
 * The opening burst — the bodies already inbound when the wave goes active. Deliberately most of
 * the concurrency target, so a wave STARTS at pressure instead of ramping into it. The remainder
 * arrives through the reinforcement stream in survivalWave.js.
 *
 * Returns plan `packages` (the schema survivalWaves.js validates) so nothing downstream needs a
 * second shape.
 */
export function swarmOpeningPackages(wave, rng, roster, bossOverride, seed = null) {
  const w = swarmWaveOf(wave);
  const roll = typeof rng === 'function' ? rng : () => 0.5;
  // The wave opens at its OPENING pressure, not its ceiling — see swarmPressureAt. Arriving at
  // pressure is what makes a wave read as a swarm rather than a scheduled encounter; arriving at
  // the ceiling leaves the wave nowhere to build to.
  const opening = swarmPressureAt(w, 0);
  const packages = [];

  // SWARM-08 B5 — an optional boss override. `undefined` keeps the ordinary cadence; `null`
  // suppresses the cadence champion outright (a Circuit survive round must not field the round-10
  // Iron Maw); a boss row uses that champion. The override is applied to the package, the
  // announcement fields and the plan block, so one round never names one boss and field another.
  const boss = bossOverride === undefined ? swarmBossFor(w) : bossOverride;
  if (boss) packages.push(...swarmBossOpeningPackages(w, boss));

  // Two or three arrival groups from different bearings: a swarm wave is surrounded from tick 0.
  // More bearings as the wave count climbs: at ten on you it is two doors, at thirty it is four.
  const groups = swarmOpeningGroupCount(w);
  const bossBodies = boss
    ? bossPackagesFor(boss).reduce((sum, pkg) => sum + pkg.count, 0)
    : 0;
  let left = Math.max(2, opening - bossBodies);
  // fh2-u-endless-twists — past round 30 the round's stacked twists substitute
  // their own bodies into this same opening burst: the twist share is deducted
  // from `left` (keeping at least two ordinary bodies), so the burst total
  // never grows past its pressure ceiling and the 24-body planner cap holds.
  // An explicit `bossOverride: null` (Circuit suppression) deals no twists.
  const twists = w > SWARM_WAVE_MAX && bossOverride !== null
    ? survivalEndlessTwistsFor(w, { boss: boss != null, seed })
    : [];
  const twistSpecs = [];
  {
    // Round-robin allocation: one body from every stacked spec lands before
    // any spec spends its full share, so on a short boss-wave opening every
    // twist in the stack still fields its bodies in the burst.
    const rows = twists.map((twist) => (twist.opening || []).map((spec) => ({
      spec, count: Math.max(1, Math.trunc(Number(spec.count) || 0)),
    })));
    // fh2-u-endless-twists-F — the share's floor is one body per stacked spec:
    // a boss burst can leave `left - 2` below the spec count (escalated wings
    // eat the opening), and a named twist whose opening never fields is a
    // banner that lies. The floor may spend the two-body ordinary reserve —
    // never more than the spec count — so the burst still holds its ceiling
    // on every ordinary round and the 24-body cap everywhere.
    const specCount = rows.reduce((sum, row) => sum + row.length, 0);
    let budget = Math.max(0, Math.max(left - 2, specCount));
    const allocated = new Map();
    const give = (specRow, wanted) => {
      if (budget <= 0 || wanted <= 0) return;
      const count = Math.min(budget, wanted);
      allocated.set(specRow, (allocated.get(specRow) || 0) + count);
      budget -= count;
      left -= count;
    };
    for (const row of rows) {
      for (const specRow of row) give(specRow, 1);
    }
    for (const row of rows) {
      for (const specRow of row) {
        give(specRow, specRow.count - (allocated.get(specRow) || 0));
      }
    }
    for (const row of rows) {
      for (const specRow of row) {
        const count = allocated.get(specRow) || 0;
        if (count > 0) twistSpecs.push({ ...specRow.spec, count });
      }
    }
  }
  // Keep Going gets a quarry lap before the breaker yard. Cycle one seeded
  // starting point through the unlocked pursuers, leaving the deep twist's
  // own seats, pressure budget and the Circuit's contract untouched.
  const quarry = w === SWARM_ENCORE_WAVE && bossOverride === undefined ? swarmFodderRoster(w) : null;
  let first = 0;
  for (let g = 0; g < groups && left > 0; g++) {
    const share = g === groups - 1 ? left : Math.max(1, Math.round(left / (groups - g)));
    const count = Math.min(left, share);
    left -= count;
    const draw = roll();
    if (quarry && g === 0) first = Math.floor(draw * quarry.length);
    const archetype = quarry ? quarry[(first + g) % quarry.length] : pickSwarmArchetype(w, draw, roster);
    packages.push({
      // Tight: opening groups land 12 ticks apart — the last group of a 4-group wave walks in
      // at tick 36 — so "surrounded" is the first thing the wave says, not something it works up to.
      atTick: g === 0 ? 0 : 12 * g,
      gateGroup: swarmGateFor(w, g + 1),
      role: archetype.role,
      enemyId: archetype.enemyId,
      count,
      batchSize: count,
      batchGapTicks: 0,
    });
  }
  twistSpecs.forEach((spec, index) => {
    packages.push({
      atTick: 12 * (groups + index),
      gateGroup: swarmGateFor(w, groups + 1 + index),
      role: spec.role,
      enemyId: spec.enemyId,
      count: spec.count,
      batchSize: spec.count,
      batchGapTicks: 0,
    });
  });
  return packages;
}

/**
 * The champion's own opening packages — the bossPackagesFor fold expressed in the same plan
 * shape the authored packages use. Every champion body carries `champion: true` all the way
 * into the schedule, so the wave owner can owe a WING as easily as it owes one Dreadnought
 * without knowing any enemy ids. Shared by the generated burst and the course cast table,
 * so a boss round fields its champion identically under either author.
 */
function swarmBossOpeningPackages(w, boss) {
  const wingGate = swarmGateFor(w, 0);
  return bossPackagesFor(boss).map((pkg, index) => ({
    atTick: 0,
    gateGroup: pkg.sameGate
      ? wingGate
      : pkg.gateBias === 'near'
        ? swarmGateFor(w, 0)
        : pkg.gateBias === 'far'
          ? swarmGateFor(w, 4)
          : swarmGateFor(w, index),
    role: pkg.role,
    enemyId: pkg.enemyId,
    count: pkg.count,
    batchSize: pkg.count,
    batchGapTicks: 0,
    champion: true,
    ...(Number.isFinite(pkg.distance) ? { distance: pkg.distance } : {}),
  }));
}

/**
 * The first bearing no package already uses — the debut gate. `swarmGateFor`'s stride walk can
 * revisit a gate inside a single wave (a stride sharing a factor with 8 never covers the ring),
 * so "first unused" falls back to a literal sweep of the gate list.
 */
export function swarmFreeGateFor(wave, used) {
  const taken = used instanceof Set ? used : new Set(Array.isArray(used) ? used : []);
  for (let k = 0; k < GATES.length; k++) {
    const gate = swarmGateFor(wave, k);
    if (!taken.has(gate)) return gate;
  }
  for (const gate of GATES) if (!taken.has(gate)) return gate;
  return swarmGateFor(wave, 0);
}

/** How many bearings the opening burst arrives on. */
export function swarmOpeningGroupCount(wave) {
  const w = swarmWaveOf(wave);
  return w <= 2 ? 2 : (w < 8 ? 3 : 4);
}

/** Total bodies in the opening burst. */
export function swarmOpeningCount(packages) {
  if (!Array.isArray(packages)) return 0;
  let total = 0;
  for (const pkg of packages) {
    // A round's closer waits for the end: it is no part of the opening.
    if (pkg && Number.isInteger(pkg.count) && pkg.count > 0 && !Number.isInteger(pkg.atOwedLeft)) total += pkg.count;
  }
  return total;
}

/**
 * The swarm block carried on the plan. survivalWave.js reads this and nothing else to run the
 * reinforcement stream, so the whole streaming ruleset is described by one serializable object.
 */
export function swarmPlanBlock(wave, bossOverride, castRow = undefined, arenaId = null, seed = null) {
  const w = swarmWaveOf(wave);
  // C01-04 — `castRow === undefined` auto-resolves the course cast (the armory preview calls this
  // with the wave alone and should still see the round's real mix); an explicit `null` turns the
  // cast off for callers that suppress it themselves (the planner's heavies-only/Circuit paths).
  const cast = castRow === undefined ? swarmCastFor(w) : castRow;
  const roster = cast ? swarmCastStreamFor(w, cast) : swarmRosterFor(w);
  const boss = bossOverride === undefined ? swarmBossFor(w, arenaId) : bossOverride;
  const newcomer = cast ? swarmCastNewcomerFor(w, boss) : swarmNewcomerFor(w);
  // SWARM-08 B5 — boss presence follows the override when one is given, not the cadence, so a
  // Circuit survive round suppresses the cadence champion and a Circuit boss round forces its own.
  const bossWave = bossOverride === undefined ? isSwarmBossWave(w) : boss != null;
  // fh2-u-endless-twists — the stacked endless twists, past round 30 only. The
  // field is ABSENT at or before round 30 (and on an explicit boss suppression),
  // so course plans keep their exact HEAD shape. The roster shares bend by
  // each twist's bias table; the bodies themselves ride the opening burst.
  const endlessTwists = w > SWARM_WAVE_MAX && bossOverride !== null
    ? survivalEndlessTwistsFor(w, { boss: boss != null, seed })
    : [];
  const rosterOut = roster.map((entry) => {
    let weight = entry.weight;
    for (const twist of endlessTwists) {
      const mult = twist.bias && Number(twist.bias[entry.enemyId]);
      if (Number.isFinite(mult) && mult > 0) weight *= mult;
    }
    return {
      enemyId: entry.enemyId,
      role: entry.role,
      weight,
      // `fromWave` rides along so a biased roster fed back into pickSwarmArchetype keeps the
      // fresh-silhouette boost honest instead of treating every entry as veteran.
      fromWave: entry.fromWave,
    };
  });
  return {
    schemaVersion: SWARM_SCHEMA_VERSION,
    wave: w,
    // Finite pressure per round. Clearing the pack earns the shop; a timer cannot award it.
    // DEMO-SWARM-BUDGET-1 — a course round owes the approved budgets: round 1 its cast count,
    // rounds 2-30 the table. One reader owns that precedence (swarmCourseQuota), so the plan
    // and every other consumer spell it once. Cast-off paths (Circuit, heavies_only) pass
    // cast === null and keep the ladder, and past 30 the endless ladder is unchanged.
    killTarget: (cast ? swarmCourseQuota(w) : 0) || swarmQuota(w),
    rewardReferenceKills: swarmQuota(w),
    durationTicks: SWARM_WAVE_DURATION_TICKS,
    concurrent: swarmConcurrent(w),
    openingPressure: swarmPressureAt(w, 0),
    spawnCap: SWARM_SPAWN_CAP,
    level: swarmLevel(w),
    boss: bossWave,
    // A champion must be defeated before the finite round clears.
    requireBoss: bossWave,
    bossId: boss ? boss.id : null,
    bossLabel: boss ? boss.label : null,
    bossLine: boss ? boss.line : null,
    bossRoom: boss ? boss.room : null,
    // FB-024/FB-027 — the champion's fight machinery: `bossScoreId` (a capital score the wave
    // owner hands the champion's body to when it lands) or `bossTrickId` (the hunter trick every
    // champion body telegraphs through the ordinary bounty path). Capital rows carry the former,
    // compositional rows the latter; never both.
    bossEnemyId: boss && typeof boss.enemyId === 'string' ? boss.enemyId : null,
    bossScoreId: boss && typeof boss.scoreId === 'string' ? boss.scoreId : null,
    bossTrickId: boss && typeof boss.trickId === 'string' ? boss.trickId : null,
    // The wrap pass this champion is on: 0 inside the first 140 waves, then 1, 2… each time
    // the rotation re-lands on the same base row (the label already wears the numeral).
    bossCycle: boss && Number.isInteger(boss.cycle) ? boss.cycle : 0,
    draftAfter: isSwarmDraftWave(w),
    refitAfter: isSwarmRefitWave(w),
    reinforceGapTicks: SWARM_REINFORCE_GAP_TICKS,
    reinforceBatch: SWARM_REINFORCE_BATCH,
    reinforceSurgeMax: SWARM_REINFORCE_SURGE_MAX,
    clearKills: SWARM_CLEAR_KILLS,
    breathTicks: SWARM_BREATH_TICKS,
    spawnDistance: SWARM_SPAWN_DISTANCE,
    roster: rosterOut,
    newcomer: newcomer ? { enemyId: newcomer.enemyId, name: newcomer.name } : null,
    ...(endlessTwists.length > 0 ? {
      endlessTwists: endlessTwists.map((twist) => ({
        id: twist.id, name: twist.name, line: twist.line,
      })),
    } : {}),
  };
}

/** Guard so nothing can quietly ask for more bodies than the shared cap allows. */
export function swarmConcurrencyIsLegal(concurrent) {
  const n = Number(concurrent);
  // The arena raises the live-ship cap to SWARM_SPAWN_CAP for the length of a run, so the ceiling
  // to check against is that, not spawnBudget's untouched default. HARD_MAX is still the wall and
  // nothing here ever asks to move it.
  return Number.isInteger(n) && n > 0
    && n <= SWARM_SPAWN_CAP
    && n <= SPAWN_BUDGET_HARD_MAX;
}

/**
 * Duration and concurrency invariants, checkable for any wave. Kept here beside the numbers
 * rather than only in a test, so a future edit to the curve has to walk past it.
 */
export function swarmCurveIsSane(wave) {
  const w = swarmWaveOf(wave);
  const concurrent = swarmConcurrent(w);
  const opening = swarmPressureAt(w, 0);
  return swarmConcurrencyIsLegal(concurrent)
    && SWARM_WAVE_DURATION_TICKS === 3600
    && opening > 0
    && opening <= concurrent
    && swarmPressureAt(w, 1) <= concurrent;
}
