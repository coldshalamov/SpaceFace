// ROUND BUDGETS — APPROVED by the director 2026-11-20 (swarm lead's proposal), for the enemy lead
// to cast against next window. Bodies per round across the whole round (all groups, not on screen
// at once); bosses every fifth round carry a lighter cast so the boss is the work. Rises by
// composition and density, never a head-count spike (today's table jumps 28 -> 40 at round 6 and
// totals 1,143). Target: ~45 s a round + the breath = a 30-round run in 20-25 minutes.
//   round:  1  2  3  4  5B  6  7  8  9 10B 11 12 13 14 15B 16 17 18 19 20B 21 22 23 24 25B 26 27 28 29 30B
//   bodies: 10 16 20 24 18 26 28 30 32 22  30 32 33 34 24  34 35 36 37 26  36 37 38 39 28  38 39 40 40 30
//   total 912. No round adds more than +6 over the round before it (bosses excepted, which drop).
//   The count reader is swarmCourseQuota (src/data/swarmMode.js) — LIVE on this table since
//   DEMO-SWARM-BUDGET-1: every course round owes exactly its budget below.

// C01-04 — the course's cast table: who actually comes through the gates on each of the
// Pit's thirty rounds. G08-02 gave every round a name and a twist line; this table is the
// roster half of keeping that promise. A round's name is a promise about what the round
// IS — "Bruisers" fields Bruisers, "Lancers at the edges, Wasps in the middle" fields
// Lancers on the edge bearings and Wasps on the middle ones.
//
// Row contract (mirrors SWARM_ACT's package idiom in swarmMode.js):
//   round    — the literal course round, 1..30 only
//   stream   — [{ enemyId, weight }] — the ONLY archetypes the reinforcement stream may
//              draw all round. Roles come from the canonical SWARM_ROSTER at resolution;
//              weights are spawn shares (the named body leads, fodder follows).
//   packages — the authored opening schedule, same shape an act round resolves to:
//              { enemyId, count, gate | gateIndex, atTick, debut, staged, distance }
//                * gate        — a literal bearing id ('nw'…'diagonal_b'), 'free' (first
//                                unused bearing), or 'same' (the previous package's gate —
//                                a pair arriving as one event)
//                * gateIndex   — walks this wave's gate ring like an ordinary arrival
//                * atTick      — dispatch tick inside the round (opening groups stagger
//                                ~12 ticks like a generated wave's own groups)
//                * debut: true — the SF-064 single readable first sighting: alone, a beat
//                                late (~4 s), a little far out, on an unused bearing;
//                                owed like a champion. Reserved for an archetype's FIRST
//                                appearance in the course — the stream holds it until the
//                                arrival lands, exactly like a roster-clock debut, and no
//                                group of the same silhouette may land before it (its pack
//                                follows on the ticks behind the beat, never ahead of it).
//                                An escort whose whole job is to shield a line may debut ON
//                                that line's gate and tick (round 11's Warden), because a
//                                dome 300 WU from its gunners never delivers the name; the
//                                stream still holds the archetype until that arrival lands.
//                * staged: true — a body the wave owes landing alone on its own bearing,
//                                same beat, without the first-sighting semantics.
//                * afterOpeningBeat: true — the round's opening beat owes this package:
//                                the wave owner holds it while the first arrivals stand
//                                alone, then dispatches it through the ordinary owed
//                                path on the beat's end (PRI-11a — round 1 only).
//                * distance    — materialisation distance; defaults to the debut ring on
//                                debut/staged bodies, the ordinary ring otherwise.
//
// Boss rounds (5/10/15/20/25/30) still field their champion through the ordinary boss
// path — the table authors only the round's chaff, picked to serve the boss's counter
// (Iron Maw wants Detonators to eat; the Anvil wants fodder to throw at it).
// Past round 30 the open ladder keeps the generated endless composition — no rows here.
//
// KEEPING THE CURVE: a non-boss row's package bodies sum to the wave's ordinary opening
// pressure (swarmPressureAt(w, 0)) and a boss row's chaff to what the generated burst
// would have fielded beside the champion — concurrency, quota and timing are untouched;
// only the MIX is authored.

import { SURVIVAL_ANSWER_VERBS, SURVIVAL_GATE_GROUPS } from './survivalWaves.js';
import { FOUNDRY_ARENA_ID } from './swarmArenaLayout.js';
import { swarmCharacterFor } from './swarmCharacter.js';
import { arenaBossIdentityFor } from './arenaBossIdentities.js';
import { composeEncounter } from '../systems/encounterComposer.js';

// The approved round budgets (header above) — bodies a course round owes, index 0 = round 1.
// Frozen like every authored table; the swarm lead's count reader (swarmCourseQuota in
// swarmMode.js) returns these for rounds 2-30 and the endless ladder answers past the course.
export const SWARM_ROUND_BUDGET = Object.freeze([
  10, 16, 20, 24, 18, 26, 28, 30, 32, 22,
  30, 32, 33, 34, 24, 34, 35, 36, 37, 26,
  36, 37, 38, 39, 28, 38, 39, 40, 40, 30,
]);

/** Bodies a course round owes under the approved budgets — rounds 1-30, else 0 (past the course). */
export function swarmRoundBudget(wave) {
  const w = Number.isInteger(wave) ? wave : 0;
  return w >= 1 && w <= SWARM_ROUND_BUDGET.length ? SWARM_ROUND_BUDGET[w - 1] : 0;
}

// PAR XP PER ROUND (fh2-feel-swarm-curve-19) — the income the run XP table in
// src/core/runState.js is keyed to: every budgeted body killed by guns at `killXpFor(1)` = 3 XP
// (survivalRewards; Swarm bodies are level 1 at every wave), plus the round-clear purse
// 64 + 14 × round (swarmRewards). Par is a floor, not a forecast: a room kill pays 2.5× live
// (SWARM_ROOM_KILL_PAY in survivalRewards) and a boss kill pays SWARM_BOSS_KILL_XP on top, so a
// run that uses the room levels faster than par. test/swarm-xp-ramp.test.mjs reconstructs these
// figures from the live award sites and pins them to this table, so it cannot drift silently.
export const SWARM_PAR_KILL_XP = 3;
export const SWARM_PAR_CLEAR_XP_BASE = 64;
export const SWARM_PAR_CLEAR_XP_PER_ROUND = 14;

/** Par XP one course round pays at gun pace — rounds 1-30, else 0 (past the course). */
export function swarmParXpForRound(wave) {
  const w = Number.isInteger(wave) ? wave : 0;
  if (w < 1 || w > SWARM_ROUND_BUDGET.length) return 0;
  return swarmRoundBudget(w) * SWARM_PAR_KILL_XP
    + SWARM_PAR_CLEAR_XP_BASE + SWARM_PAR_CLEAR_XP_PER_ROUND * w;
}

/** Cumulative par XP through the end of `round` (rounds past 30 add nothing here). */
export function swarmParXpThroughRound(round) {
  const r = Number.isInteger(round) && round > 0 ? Math.min(round, SWARM_ROUND_BUDGET.length) : 0;
  let total = 0;
  for (let w = 1; w <= r; w++) total += swarmParXpForRound(w);
  return total;
}

/** Par XP per course round, index 0 = round 1. */
export const SWARM_PAR_XP_PER_ROUND = Object.freeze(
  SWARM_ROUND_BUDGET.map((_, i) => swarmParXpForRound(i + 1)),
);

function spec(entry) {
  return Object.freeze(entry);
}

// THE ROUND'S CLOSER: its heaviest ship, held back until ten are left, so the pilot meets it with a
// haul big enough to break it. One of the ships the round already owes, never an extra one.
// No closer in 1 and 13 (light ships only), 8 and 14 (they end on a clock), 5, 10 and 15 (the boss is
// the closer), 12 (Delivery has its own ending) or from 16 up.
export const SWARM_CLOSER_AT_OWED = 10;
export const SWARM_ROUND_CLOSERS = Object.freeze({
  2: spec({ enemyId: 'corsair_raider', role: 'pressure', line: 'And a Corsair.' }),
  3: spec({ enemyId: 'reaver_pirate', role: 'pressure', line: 'And a Reaver.' }),
  4: spec({ enemyId: 'bruiser_brawler', weaponDamageMult: 0.08, line: 'And a Bruiser.' }),
  6: spec({ enemyId: 'bruiser_brawler', line: 'One more Bruiser.' }),
  7: spec({ enemyId: 'lancer_sniper', line: 'One more Lancer.' }),
  9: spec({ enemyId: 'bruiser_brawler', line: 'One more Bruiser.' }),
  11: spec({ enemyId: 'warden_escort', line: 'One more Warden.' }),
});

function castRound(round, stream, packages) {
  return Object.freeze({
    round,
    closer: SWARM_ROUND_CLOSERS[round] ?? null,
    stream: Object.freeze(stream.map(spec)),
    packages: Object.freeze(packages.map(spec)),
    answerVerb: null,
    question: null,
  });
}

/**
 * A composed round: the recipe is built by the one encounter composer (R19), so the row carries
 * its plan (jobs, plain-words line, groups) and its one best answer beside the packages the wave
 * owner already understands.
 */
function recipeRound(round, stream, recipe, answer = null, lesson = null) {
  const plan = composeEncounter({ id: `swarm:r${round}`, ...recipe });
  return Object.freeze({
    round,
    closer: SWARM_ROUND_CLOSERS[round] ?? null,
    stream: Object.freeze(stream.map(spec)),
    packages: Object.freeze(plan.packages.map(spec)),
    plan,
    answer,
    answerVerb: lesson && typeof lesson.answerVerb === 'string' ? lesson.answerVerb : null,
    question: lesson && typeof lesson.question === 'string' ? lesson.question : null,
    // What the two early picks each do to this round: `bank` for Bounce, `grip` for Strong Mind.
    // Copy only. It describes the bodies authored above and never changes them.
    deal: lesson && lesson.deal ? Object.freeze({ ...lesson.deal }) : null,
  });
}

const W = (enemyId, weight) => ({ enemyId, weight });
const P = (enemyId, count, extra = {}) => ({ enemyId, count, ...extra });
// A single batch clumps around one point. Stagger the depths instead so the
// near Wasp can be caught or shot through toward the line behind it.
const exposedLine = (gate, count) => Array.from({ length: count }, (_, index) =>
  P('wasp_swarmer', 1, { gate, atTick: 0, distance: 250 + 80 * index }));

// ONE NAMED CHAMPION PER ROUND (fh2-feel-swarm-curve-16): from round 6 each non-boss round
// promotes exactly one count-1 opening package with `role: 'elite'` — the hull swarmElites
// marks with the round's one named affix. Boss rounds need no promotion: the champion package
// is that hull. Rounds already fielding elite-canonical hulls (corsairs, lawmen) also need
// none — the stamp path affixes only the first eligible body per wave either way.
export const SWARM_COURSE_CAST = Object.freeze([
  // ROUNDS 1–10 ARE COMPOSED RECIPES (R19, 03_COMBAT §9A.3): each is a cast of jobs with an
  // entrance and a formation, built by the one encounter composer, named in plain words and
  // carrying its one best answer. Ten casts, ten answers.
  recipeRound(1, [W('wasp_swarmer', 10)], {
    // Three Wasps land first and stand alone while the newcomer's eye finds them; the other seven
    // stay owed to the opening beat and follow through the same gate the tick it ends (PRI-11a).
    groups: [
      { cast: [{ enemyId: 'wasp_swarmer', count: 3 }], entrance: { gateIndex: 0, atTick: 0 }, formation: 'river' },
      { cast: [{ enemyId: 'wasp_swarmer', count: 7 }], entrance: { gateIndex: 0, atTick: 0, afterOpeningBeat: true }, formation: 'river' },
    ],
  }, null, {
    answerVerb: 'rope',
    question: 'Swing the crate into them.',
  }),
  recipeRound(2, [W('wasp_swarmer', 10)], {
    // Wasps close in front and rear (4 + 4 = 8 authored) while two Lancers hold at standoff and snipe.
    // The reinforcement stream is Wasps only, so the two authored Lancers are the only Lancers of the round.
    groups: [
      { cast: [{ enemyId: 'wasp_swarmer', count: 4 }], entrance: { gate: 'front', atTick: 0 }, formation: 'river' },
      { cast: [{ enemyId: 'wasp_swarmer', count: 4 }], entrance: { gate: 'rear', atTick: 12 }, formation: 'river' },
      { cast: [{ enemyId: 'lancer_sniper', count: 2 }], entrance: { gate: 'diagonal_a', atTick: 24 }, formation: 'line' },
    ],
  }, 'Swing a rock on the Rope and launch it at a Lancer', {
    answerVerb: 'rope',
    question: 'Two Lancers snipe from range. Swing a rock and launch it at them.',
  }),
  recipeRound(3, [W('detonator_dart', 7), W('wasp_swarmer', 3)], {
    // One unopposed fuse, then a column on the same bearing to throw it down.
    groups: [
      { cast: [{ enemyId: 'detonator_dart', count: 1 }], entrance: { debut: true, atTick: 0 }, formation: 'solo' },
      { cast: [{ enemyId: 'wasp_swarmer', count: 3 }], entrance: { gate: 'same', atTick: 90, distance: 320 }, formation: 'line' },
      { cast: [{ enemyId: 'wasp_swarmer', count: 3 }], entrance: { gate: 'rear', atTick: 170 }, formation: 'river' },
      { cast: [{ enemyId: 'detonator_dart', count: 3 }], entrance: { gate: 'diagonal_a', atTick: 252 }, formation: 'arc' },
    ],
  }, 'Box a Dart and throw it back into the Wasps', {
    answerVerb: 'throw',
    question: 'Box a Dart and throw it back into the Wasps.',
  }),
  recipeRound(4, [W('wasp_swarmer', 10)], {
    // Wasps on the diagonals are the room's ammunition. The one Bruiser, its bow plated against
    // guns, closes the round (SWARM_ROUND_CLOSERS), when there is a haul to hit it with. The Tug
    // brings the haul: it shoves loose rocks at you until you rope one.
    groups: [
      { cast: [{ enemyId: 'wasp_swarmer', count: 5 }],
        entrance: { gate: 'diagonal_a', atTick: 0 }, formation: 'river' },
      { cast: [{ enemyId: 'wasp_swarmer', count: 4 }],
        entrance: { gate: 'diagonal_b', atTick: 12 }, formation: 'river' },
      { cast: [{ enemyId: 'load_tug', count: 1 }], entrance: { gate: 'front', atTick: 24 }, formation: 'solo' },
    ],
  }, 'Throw rocks at the armored Bruiser', {
    answerVerb: 'throw',
    question: 'Bruiser’s plated up front. Throw a rock or shoot it in the back.',
    deal: {
      bank: 'The Bruiser is only plated in front. Bounce a shot into its back.',
      grip: 'The Bruiser’s plate stops guns, not rocks. Throw one at it.',
    },
  }),
  recipeRound(5, [W('detonator_dart', 6), W('wasp_swarmer', 4)], {
    // Iron Maw (boss): four Darts at once, one staged Dart with time for a latch before its fuse.
    groups: [
      { cast: [{ enemyId: 'detonator_dart', count: 4 }], entrance: { gateIndex: 1, atTick: 0 }, formation: 'arc' },
      { cast: [{ enemyId: 'detonator_dart', count: 1 }], entrance: { gate: 'free', atTick: 0, staged: true, distance: 335 }, formation: 'solo' },
      { cast: [{ enemyId: 'wasp_swarmer', count: 4 }], entrance: { gateIndex: 3, atTick: 12 }, formation: 'river' },
    ],
  }, 'Throw anything in.', {
    answerVerb: 'throw',
    question: 'After the broadside, throw a Dart into its jaw.',
    deal: {
      bank: 'The boss’s nose turns shots away. Bounce one into its side.',
      grip: 'The boss’s jaw opens after a broadside. Throw a Dart in.',
    },
  }),
  recipeRound(6, [W('bruiser_brawler', 5), W('wasp_swarmer', 3), W('choir_zealot', 2)], {
    // Two lines of chargers. Leave room for a sidestep before the named Bruiser commits.
    groups: [
      { cast: [{ enemyId: 'wasp_swarmer', count: 3 }], entrance: { gateIndex: 0, atTick: 0 }, formation: 'river' },
      { cast: [{ enemyId: 'bruiser_brawler', count: 1 }], entrance: { gate: 'se', atTick: 252, distance: 250 }, formation: 'river' },
      { cast: [{ enemyId: 'bruiser_brawler', count: 1 }], entrance: { gate: 'se', atTick: 252, distance: 370 }, formation: 'river' },
      { cast: [{ enemyId: 'bruiser_brawler', count: 1 }], entrance: { gate: 'diagonal_b', atTick: 252, distance: 250 }, formation: 'river' },
      { cast: [{ enemyId: 'bruiser_brawler', count: 1, role: 'elite' }],
        entrance: { gate: 'diagonal_b', atTick: 264, distance: 370, staged: true }, formation: 'solo' },
      { cast: [{ enemyId: 'wasp_swarmer', count: 2 }, { enemyId: 'choir_zealot', count: 1 }],
        entrance: { gate: 'se', atTick: 252 }, formation: 'escort' },
    ],
  }, 'Slip between the two lines. Bank a shot into the trailing Bruiser, or throw the lead into it.', {
    deal: {
      bank: 'The lead Bruiser blocks your shots. Bounce one into the Bruiser behind.',
      grip: 'Bruisers charge in single file. Throw the lead into the one behind.',
    },
  }),
  recipeRound(7, [W('lancer_sniper', 6), W('wasp_swarmer', 4)], {
    // Reach + Rush: Lancers at the edges, Wasps in the middle keeping you moving.
    groups: [
      { cast: [{ enemyId: 'lancer_sniper', count: 1, role: 'elite' }], entrance: { staged: true }, formation: 'solo' },
      { cast: [{ enemyId: 'wasp_swarmer', count: 4 }], entrance: { gate: 'front', atTick: 0 }, formation: 'river' },
      { cast: [{ enemyId: 'wasp_swarmer', count: 3 }], entrance: { gate: 'rear', atTick: 24 }, formation: 'river' },
      { cast: [{ enemyId: 'lancer_sniper', count: 2 }], entrance: { gate: 'diagonal_a', atTick: 252 }, formation: 'line' },
      { cast: [{ enemyId: 'lancer_sniper', count: 1 }], entrance: { gate: 'diagonal_b', atTick: 264 }, formation: 'line' },
    ],
  }, 'Put a rock between you and the Lancer, then close on the Rope'),
  recipeRound(8, [W('mine_layer_jackal', 6), W('detonator_dart', 3), W('wasp_swarmer', 3)], {
    // Deny + Burst: Darts through a minefield — a gift to anyone who Shoves.
    groups: [
      { cast: [{ enemyId: 'mine_layer_jackal', count: 1, role: 'elite' }], entrance: { debut: true }, formation: 'solo' },
      { cast: [{ enemyId: 'wasp_swarmer', count: 4 }], entrance: { gateIndex: 0, atTick: 0 }, formation: 'river' },
      { cast: [{ enemyId: 'mine_layer_jackal', count: 4 }, { enemyId: 'detonator_dart', count: 3 }],
        entrance: { gateIndex: 4, atTick: 252 }, formation: 'arc' },
    ],
  }, "Shove the Darts into the Jackal's own mines"),
  recipeRound(9, [W('tether_control_raider', 6), W('bruiser_brawler', 2), W('wasp_swarmer', 3)], {
    // Seize + Wall: the rope holds you while the Bruiser lines up its charge.
    groups: [
      { cast: [{ enemyId: 'tether_control_raider', count: 1, role: 'elite' }], entrance: { debut: true }, formation: 'solo' },
      { cast: [{ enemyId: 'wasp_swarmer', count: 4 }], entrance: { gateIndex: 0, atTick: 0 }, formation: 'river' },
      { cast: [{ enemyId: 'tether_control_raider', count: 4 }, { enemyId: 'bruiser_brawler', count: 3 }],
        entrance: { gateIndex: 4, atTick: 252 }, formation: 'escort' },
    ],
  }, 'Swing the Tether Raider into its own Bruiser'),
  recipeRound(10, [W('wasp_swarmer', 6), W('choir_zealot', 4)], {
    // Corsair Wing (boss): five raider aces flying as one; light chaff — the wing is the fight.
    groups: [
      { cast: [{ enemyId: 'wasp_swarmer', count: 3 }], entrance: { gate: 'front', atTick: 0 }, formation: 'river' },
      { cast: [{ enemyId: 'choir_zealot', count: 3 }], entrance: { gate: 'rear', atTick: 12 }, formation: 'river' },
    ],
  }, 'Pin one Corsair mid-pass and the wing breaks'),
  // 11 — the Warden leads one battery. The second steps in on its right
  // shoulder a beat later, leaving a clean shot from the west.
  castRound(11, [W('lancer_sniper', 5), W('wasp_swarmer', 4), W('warden_escort', 3)], [
    ...exposedLine('diagonal_a', 6),
    P('warden_escort', 1, { gate: 'front', atTick: 0, distance: 265, debut: true, role: 'elite' }),
    P('lancer_sniper', 4, { gate: 'front', atTick: 0, distance: 340 }),
    P('lancer_sniper', 3, { gate: 'ne', atTick: 36, distance: 400 }),
  ]),
  // 12 — enemies arrive on the freight (the ride is C01-05's mechanic): the cast is a
  // mixed manifest worth cutting loose.
  castRound(12, [W('wasp_swarmer', 5), W('choir_zealot', 4), W('corsair_raider', 3), W('reaver_pirate', 3)], [
    P('wasp_swarmer', 5, { gate: 'front', atTick: 0 }),
    P('choir_zealot', 4, { gate: 'rear', atTick: 12 }),
    P('corsair_raider', 3, { gate: 'nw', atTick: 24 }),
    P('reaver_pirate', 3, { gate: 'se', atTick: 36 }),
  ]),
  // 13 — Ghosts. Ordinary Wasps open; one shimmer alone on the debut beat — the arena
  // dims (C01-05) and the rest of the cold pack follows behind it.
  castRound(13, [W('quiet_ghost', 7), W('wasp_swarmer', 3)], [
    P('quiet_ghost', 1, { debut: true, role: 'elite' }),
    P('wasp_swarmer', 3, { gateIndex: 0, atTick: 0 }),
    P('wasp_swarmer', 3, { gateIndex: 2, atTick: 12 }),
    P('wasp_swarmer', 3, { gateIndex: 4, atTick: 24 }),
    P('quiet_ghost', 3, { gateIndex: 6, atTick: 252 }),
    P('quiet_ghost', 3, { gateIndex: 1, atTick: 264 }),
  ]),
  // 14 — Anchor Controllers: fodder and a Corsair escort open, the first anchor stages
  // alone on the debut beat, then the pinning detail behind it.
  castRound(14, [W('field_anchor_controller', 6), W('wasp_swarmer', 3), W('corsair_raider', 2)], [
    P('field_anchor_controller', 1, { debut: true, role: 'elite' }),
    P('wasp_swarmer', 4, { gateIndex: 0, atTick: 0 }),
    P('wasp_swarmer', 4, { gateIndex: 2, atTick: 12 }),
    P('corsair_raider', 4, { gateIndex: 4, atTick: 24, role: 'pressure' }), // canonical elite hull, but the debut Anchor below carries the round trick
    P('field_anchor_controller', 4, { gateIndex: 6, atTick: 252 }),
  ]),
  // 15 — Mirrorjaw Foreman (boss). "Hit it with a rock" wants nothing special from the
  // chaff — light bodies to throw or hide behind.
  castRound(15, [W('wasp_swarmer', 5), W('choir_zealot', 3), W('detonator_dart', 3)], [
    P('wasp_swarmer', 4, { gate: 'front', atTick: 0 }),
    P('choir_zealot', 3, { gate: 'rear', atTick: 12 }),
    P('detonator_dart', 3, { gate: 'nw', atTick: 24 }),
  ]),
  // 16 — first meet the NW–SE column. The fast pass cuts across it after
  // the first commitment, with the exposed west line available to redirect.
  castRound(16, [W('wasp_swarmer', 4), W('choir_zealot', 3), W('reaver_pirate', 3), W('corsair_raider', 3), W('detonator_dart', 2)], [
    ...exposedLine('diagonal_a', 5),
    P('choir_zealot', 4, { gate: 'nw', atTick: 0, distance: 350 }),
    P('reaver_pirate', 4, { gate: 'se', atTick: 0, distance: 350 }),
    P('corsair_raider', 3, { gate: 'ne', atTick: 48, distance: 430 }),
    P('detonator_dart', 3, { gate: 'sw', atTick: 48, distance: 430 }),
  ]),
  // 17 — Point-Defense Screens: the screens shoot down anything small, so the same
  // room fields the big answers — Bruisers and Anchors open as the something-big,
  // the first screen stages alone on the debut beat, its battery line behind it.
  castRound(17, [W('pd_screen_escort', 5), W('bruiser_brawler', 4), W('field_anchor_controller', 3), W('wasp_swarmer', 2)], [
    P('pd_screen_escort', 1, { debut: true, role: 'elite' }),
    P('bruiser_brawler', 3, { gate: 'nw', atTick: 0 }),
    P('field_anchor_controller', 3, { gate: 'ne', atTick: 12 }),
    P('wasp_swarmer', 8, { gate: 'rear', atTick: 24 }),
    P('pd_screen_escort', 4, { gate: 'front', atTick: 252 }),
  ]),
  // 18 — Reavers: the pack that steals your Scrap, with Wasps to scatter when a
  // caller dies.
  castRound(18, [W('reaver_pirate', 7), W('wasp_swarmer', 4)], [
    P('reaver_pirate', 1, { gateIndex: 0, atTick: 0, role: 'elite' }),
    P('reaver_pirate', 3, { gateIndex: 0, atTick: 0 }),
    P('reaver_pirate', 3, { gateIndex: 2, atTick: 12 }),
    P('reaver_pirate', 3, { gateIndex: 4, atTick: 24 }),
    P('wasp_swarmer', 9, { gateIndex: 6, atTick: 36 }),
  ]),
  // 19 — Lawmen and Cutters: plated press and the EMP cone, boxing in. The Cutters
  // and fodder open on three bearings; the lawman's first sighting arrives alone on
  // the debut beat, then the plated press closes the box behind it.
  castRound(19, [W('patrol_lawman', 5), W('customs_cutter', 5), W('wasp_swarmer', 2)], [
    P('patrol_lawman', 1, { debut: true }),
    P('customs_cutter', 3, { gate: 'nw', atTick: 0 }),
    P('customs_cutter', 3, { gate: 'ne', atTick: 12 }),
    P('wasp_swarmer', 6, { gate: 'front', atTick: 24 }),
    P('patrol_lawman', 3, { gate: 'sw', atTick: 252 }),
    P('patrol_lawman', 3, { gate: 'se', atTick: 264 }),
  ]),
  // 20 — The Yardmaster (boss): it controls the freight. Chaff is freight-floor life —
  // Wasps, a Corsair wing pair, a Choir knot.
  castRound(20, [W('wasp_swarmer', 5), W('corsair_raider', 3), W('choir_zealot', 3)], [
    P('wasp_swarmer', 4, { gateIndex: 1, atTick: 0 }),
    P('corsair_raider', 3, { gateIndex: 3, atTick: 12 }),
    P('choir_zealot', 3, { gateIndex: 5, atTick: 24 }),
  ]),
  // 21 — a short plated centre connects two wings. The Bruisers step
  // forward first, leaving the eastern Anchors open from the Wasp line.
  castRound(21, [W('bruiser_brawler', 5), W('field_anchor_controller', 4), W('patrol_lawman', 4)], [
    ...exposedLine('diagonal_b', 5),
    P('bruiser_brawler', 4, { gate: 'nw', atTick: 0, distance: 275 }),
    P('patrol_lawman', 4, { gate: 'front', atTick: 0, distance: 360 }),
    P('field_anchor_controller', 4, { gate: 'ne', atTick: 0, distance: 440 }),
    P('wasp_swarmer', 2, { gate: 'sw', atTick: 156 }),
  ]),
  // 22 — every enemy is tethered to another (the pairing rope is C01-05's mechanic):
  // a mixed pack — everything on the floor is somebody's partner.
  castRound(22, [W('wasp_swarmer', 4), W('choir_zealot', 4), W('tether_control_raider', 4), W('reaver_pirate', 3)], [
    P('wasp_swarmer', 1, { gate: 'front', atTick: 0, role: 'elite' }),
    P('wasp_swarmer', 5, { gate: 'front', atTick: 0 }),
    P('choir_zealot', 5, { gate: 'rear', atTick: 12 }),
    P('reaver_pirate', 4, { gate: 'nw', atTick: 24 }),
    P('tether_control_raider', 4, { gate: 'se', atTick: 36 }),
  ]),
  // 23 — Zealots in rings: one arrival on every bearing at once — the ring is the
  // formation. One of them is the singer, and the room's Choir twist runs its guard link.
  castRound(23, [W('choir_zealot', 8), W('wasp_swarmer', 2)], [
    P('choir_zealot', 1, { gate: 'nw', atTick: 0, role: 'elite' }),
    P('choir_zealot', 2, { gate: 'nw', atTick: 0 }),
    P('choir_zealot', 3, { gate: 'ne', atTick: 0 }),
    P('choir_zealot', 2, { gate: 'se', atTick: 0 }),
    P('choir_zealot', 2, { gate: 'sw', atTick: 0 }),
    P('choir_zealot', 3, { gate: 'front', atTick: 0 }),
    P('choir_zealot', 2, { gate: 'rear', atTick: 0 }),
    P('choir_zealot', 2, { gate: 'diagonal_a', atTick: 0 }),
    P('choir_zealot', 2, { gate: 'diagonal_b', atTick: 0 }),
  ]),
  // 24 — prices halved, enemies doubled (the ×2 count and the 90 s are C01-05's
  // mechanic): the cast is the sell-out crowd — a full-variety pack.
  castRound(24, [W('wasp_swarmer', 4), W('choir_zealot', 3), W('reaver_pirate', 3), W('corsair_raider', 3), W('detonator_dart', 2)], [
    P('wasp_swarmer', 5, { gate: 'front', atTick: 0 }),
    P('choir_zealot', 4, { gate: 'rear', atTick: 12 }),
    P('reaver_pirate', 4, { gate: 'nw', atTick: 24 }),
    P('corsair_raider', 3, { gate: 'se', atTick: 36 }),
    P('detonator_dart', 3, { gate: 'diagonal_a', atTick: 48 }),
  ]),
  // 25 — The Anvil (boss): too heavy to move, so move everything else into it — the
  // chaff is the ammunition the line asks for.
  castRound(25, [W('wasp_swarmer', 5), W('detonator_dart', 4), W('choir_zealot', 3)], [
    P('wasp_swarmer', 3, { gateIndex: 1, atTick: 0 }),
    P('choir_zealot', 2, { gateIndex: 3, atTick: 12 }),
    P('detonator_dart', 2, { gateIndex: 5, atTick: 24 }),
  ]),
  // 26 — two opposing batteries. Ordinary Wardens can guard their own
  // gunners. A staged Warden can only guard a partner in its own package.
  castRound(26, [W('lancer_sniper', 5), W('warden_escort', 4), W('wasp_swarmer', 3)], [
    ...exposedLine('front', 5),
    P('warden_escort', 1, { gate: 'diagonal_a', atTick: 0, distance: 305, role: 'elite' }),
    P('lancer_sniper', 4, { gate: 'diagonal_a', atTick: 0, distance: 350 }),
    P('warden_escort', 1, { gate: 'diagonal_b', atTick: 0, distance: 305 }),
    P('lancer_sniper', 4, { gate: 'diagonal_b', atTick: 0, distance: 350 }),
    P('wasp_swarmer', 4, { gate: 'rear', atTick: 48 }),
  ]),
  // 27 — a heavy rides the freight round and round. The planner hands its staged package to
  // the lane (rideFreight) and the room's Tailgate twist keeps it seated for the whole pass;
  // the pack it rides through is the rest of the cast.
  castRound(27, [W('bruiser_brawler', 5), W('wasp_swarmer', 4), W('corsair_raider', 3)], [
    P('bruiser_brawler', 1, { staged: true, role: 'elite' }),
    P('wasp_swarmer', 6, { gateIndex: 0, atTick: 0 }),
    P('wasp_swarmer', 6, { gateIndex: 2, atTick: 12 }),
    P('corsair_raider', 6, { gateIndex: 4, atTick: 24, role: 'pressure' }), // canonical elite hull, but the staged Bruiser below carries the round trick
  ]),
  // 28 — every enemy type in the sheet fields at once (C01-05's own row names the
  // drops half). One of each across two ticks — Black Friday's crowd.
  castRound(28, [
    W('wasp_swarmer', 2), W('reaver_pirate', 2), W('choir_zealot', 2), W('detonator_dart', 2),
    W('mine_layer_jackal', 2), W('lancer_sniper', 2), W('warden_escort', 2), W('corsair_raider', 2),
    W('quiet_ghost', 2), W('customs_cutter', 2), W('pd_screen_escort', 2), W('patrol_lawman', 2),
    W('tether_control_raider', 2), W('bruiser_brawler', 2), W('field_anchor_controller', 2),
  ], [
    P('wasp_swarmer', 5, { gateIndex: 0, atTick: 0 }),
    P('reaver_pirate', 1, { gateIndex: 1, atTick: 0 }),
    P('choir_zealot', 1, { gateIndex: 2, atTick: 0 }),
    P('detonator_dart', 1, { gateIndex: 3, atTick: 0 }),
    P('mine_layer_jackal', 1, { gateIndex: 4, atTick: 0 }),
    P('lancer_sniper', 1, { gateIndex: 5, atTick: 0 }),
    P('warden_escort', 1, { gateIndex: 6, atTick: 0 }),
    P('corsair_raider', 1, { gateIndex: 7, atTick: 0 }),
    P('quiet_ghost', 1, { gateIndex: 0, atTick: 12 }),
    P('customs_cutter', 1, { gateIndex: 1, atTick: 12 }),
    P('pd_screen_escort', 1, { gateIndex: 2, atTick: 12 }),
    P('patrol_lawman', 1, { gateIndex: 3, atTick: 12 }),
    P('tether_control_raider', 1, { gateIndex: 4, atTick: 12 }),
    P('bruiser_brawler', 1, { gateIndex: 5, atTick: 12 }),
    P('field_anchor_controller', 1, { gateIndex: 6, atTick: 12 }),
  ]),
  // 29 — then the gates all open together: every door on one tick (the 40 s hold and
  // its countdown are C01-05's mechanic; the cast's gate set is the composition).
  castRound(29, [W('wasp_swarmer', 5), W('choir_zealot', 3), W('reaver_pirate', 3), W('corsair_raider', 2)], [
    P('wasp_swarmer', 1, { gate: 'nw', atTick: 0, role: 'elite' }),
    P('wasp_swarmer', 2, { gate: 'nw', atTick: 0 }),
    P('wasp_swarmer', 3, { gate: 'ne', atTick: 0 }),
    P('choir_zealot', 2, { gate: 'se', atTick: 0 }),
    P('choir_zealot', 2, { gate: 'sw', atTick: 0 }),
    P('wasp_swarmer', 3, { gate: 'front', atTick: 0 }),
    P('reaver_pirate', 2, { gate: 'rear', atTick: 0 }),
    P('corsair_raider', 2, { gate: 'diagonal_a', atTick: 0 }),
    P('reaver_pirate', 2, { gate: 'diagonal_b', atTick: 0 }),
  ]),
  // 30 — The Forge Regent (final boss): the last room feeds on the whole course's
  // fodder — Wasps, Darts and a Choir knot as furnace fuel.
  castRound(30, [W('wasp_swarmer', 4), W('detonator_dart', 3), W('choir_zealot', 3)], [
    P('wasp_swarmer', 4, { gateIndex: 1, atTick: 0 }),
    P('detonator_dart', 3, { gateIndex: 3, atTick: 12 }),
    P('choir_zealot', 3, { gateIndex: 5, atTick: 24 }),
  ]),
]);

const CAST_GATE_SET = new Set(SURVIVAL_GATE_GROUPS);
const ANSWER_VERB_SET = new Set(SURVIVAL_ANSWER_VERBS);

const FOUNDRY_PRESS_CAST = Object.freeze({
  ...SWARM_COURSE_CAST[3], answer: 'Throw rocks at the armored Bruiser, or throw it into the press',
  pressApproaches: Object.freeze({
    diagonal_a: Object.freeze({
      doorId: 'door_pw_s_main',
      // Pass the gatehouse before turning down to the open end of the press.
      via: Object.freeze([
        Object.freeze({ x: -820, z: 500 }),
        Object.freeze({ x: -350, z: 425 }),
        Object.freeze({ x: -170, z: 325 }),
      ]),
      offset: Object.freeze({ x: -12, z: -54 }),
    }),
    diagonal_b: Object.freeze({
      doorId: 'door_pe_s_wing', // Inward-facing side of the east partition.
      // Skirt the pillar and the ingot pallets, approaching the other side of the open end.
      via: Object.freeze([
        Object.freeze({ x: 390, z: 210 }),
        Object.freeze({ x: 300, z: 140 }),
        Object.freeze({ x: 160, z: 140 }),
      ]),
      offset: Object.freeze({ x: 12, z: -62 }),
    }),
  }),
});

// Round 1's owed seven enter through the gatehouse and cross the start press throat.
// The opening three keep their calm hold; this route is only attached after that beat ends.
const FOUNDRY_OPENING_PRESS_CAST = Object.freeze({
  ...SWARM_COURSE_CAST[0],
  pressApproaches: Object.freeze({
    ne: Object.freeze({
      doorId: 'door_gate',
      via: Object.freeze([Object.freeze({ x: -150, z: 280 }), Object.freeze({ x: 0, z: 350 })]),
      offset: Object.freeze({ x: 0, z: 170 }),
    }),
  }),
});

/** The authored cast row for a course wave — literal rounds 1..30 only. */
export function swarmCastFor(wave, arenaId = null) {
  const w = Number.isInteger(wave) ? wave : 0;
  if (w === 1 && arenaId === FOUNDRY_ARENA_ID) return FOUNDRY_OPENING_PRESS_CAST;
  if (w === 4 && arenaId === FOUNDRY_ARENA_ID) return FOUNDRY_PRESS_CAST;
  return w >= 1 && w <= SWARM_COURSE_CAST.length ? SWARM_COURSE_CAST[w - 1] : null;
}

/**
 * The next round, from `wave` on, that answers a banked shot and a stronger grip differently:
 * `{ round, bank, grip }`, or null once the last of them has been played.
 */
export function swarmDealLessonFrom(wave, arenaId = null) {
  for (let w = Number.isInteger(wave) ? Math.max(1, wave) : 1; w <= SWARM_COURSE_CAST.length; w++) {
    const deal = swarmCastFor(w, arenaId)?.deal;
    if (!deal) continue;
    // The Cryo champion borrows the Iron Maw's score, but its hull has no jaw to throw into.
    if (w === 5 && arenaBossIdentityFor(arenaId, w)?.dressing === 'manifold_warden') continue;
    return { round: w, bank: deal.bank, grip: deal.grip };
  }
  return null;
}

/**
 * Every enemy id a course wave's cast may field, in row order — stream first (the mix
 * the stream keeps all round), then any package-only extras. Boss bodies are not cast
 * members; the boss path owns them.
 */
export function swarmCastIdsFor(wave) {
  const cast = swarmCastFor(wave);
  if (!cast) return [];
  const ids = [];
  for (const entry of cast.stream) {
    if (!ids.includes(entry.enemyId)) ids.push(entry.enemyId);
  }
  for (const pkg of cast.packages) {
    if (!ids.includes(pkg.enemyId)) ids.push(pkg.enemyId);
  }
  if (cast.closer && !ids.includes(cast.closer.enemyId)) ids.push(cast.closer.enemyId);
  return ids;
}

/** The earliest course round whose cast fields this enemy id, or null. */
export function swarmCastFirstWaveFor(enemyId) {
  for (const cast of SWARM_COURSE_CAST) {
    for (const entry of cast.stream) {
      if (entry.enemyId === enemyId) return cast.round;
    }
    for (const pkg of cast.packages) {
      if (pkg.enemyId === enemyId) return cast.round;
    }
    if (cast.closer?.enemyId === enemyId) return cast.round;
  }
  return null;
}

/**
 * Authoring check for the table itself: every row's ids exist in the character sheet,
 * gates name legal bearings, counts are positive, debut flags ride only a first
 * appearance, and no row opens over the spawn budget. Empty when honest — mirrors
 * swarmActIssues' role.
 */
export function swarmCourseCastIssues() {
  const issues = [];
  for (const cast of SWARM_COURSE_CAST) {
    issues.push(...castIssuesFor(cast));
  }
  return issues;
}

/** The same check, scoped to one wave's row — the planner's guard, like swarmActIssues. */
export function swarmCastIssues(wave) {
  const cast = swarmCastFor(wave);
  return cast ? castIssuesFor(cast) : [];
}

function castIssuesFor(cast) {
  const issues = [];
  if (!Array.isArray(cast.stream) || cast.stream.length === 0) {
    issues.push({ path: `cast[${cast.round}].stream`, message: `round ${cast.round} streams nothing` });
  }
  let opening = 0;
  for (const [i, entry] of cast.stream.entries()) {
    if (!swarmCharacterFor(entry.enemyId)) {
      issues.push({ path: `cast[${cast.round}].stream[${i}]`, message: `round ${cast.round} streams unknown enemy '${entry.enemyId}'` });
    }
    if (!(Number.isFinite(entry.weight) && entry.weight > 0)) {
      issues.push({ path: `cast[${cast.round}].stream[${i}]`, message: `round ${cast.round} stream '${entry.enemyId}' has no legal weight` });
    }
  }
  for (const [i, pkg] of cast.packages.entries()) {
    if (!swarmCharacterFor(pkg.enemyId)) {
      issues.push({ path: `cast[${cast.round}].packages[${i}]`, message: `round ${cast.round} fields unknown enemy '${pkg.enemyId}'` });
    }
    if (!(Number.isInteger(pkg.count) && pkg.count >= 1)) {
      issues.push({ path: `cast[${cast.round}].packages[${i}]`, message: `round ${cast.round} package '${pkg.enemyId}' has no legal count` });
    } else {
      opening += pkg.count;
    }
    if (typeof pkg.gate === 'string' && pkg.gate !== 'free' && pkg.gate !== 'same' && !CAST_GATE_SET.has(pkg.gate)) {
      issues.push({ path: `cast[${cast.round}].packages[${i}]`, message: `round ${cast.round} names unknown gate '${pkg.gate}'` });
    }
    if (pkg.debut === true && swarmCastFirstWaveFor(pkg.enemyId) !== cast.round) {
      issues.push({ path: `cast[${cast.round}].packages[${i}]`, message: `round ${cast.round} debuts '${pkg.enemyId}' after its first appearance` });
    }
  }
  if (cast.closer && !swarmCharacterFor(cast.closer.enemyId)) {
    issues.push({ path: `cast[${cast.round}].closer`, message: `round ${cast.round} closes on unknown enemy '${cast.closer.enemyId}'` });
  }
  if (cast.answerVerb != null && !ANSWER_VERB_SET.has(cast.answerVerb)) {
    issues.push({ path: `cast[${cast.round}].answerVerb`, message: `round ${cast.round} names unknown answer verb '${cast.answerVerb}'` });
  }
  if (opening > 24) {
    issues.push({ path: `cast[${cast.round}].packages`, message: `round ${cast.round} opening burst ${opening} exceeds budget 24` });
  }
  return issues;
}

// Madame Kiln's illegal-gameshow wagers — the bet pool. One bet is offered in the breath
// after round 2 at the earliest (never round 1, never in flight): the course row picks which
// one the next round carries, and the pilot takes it with one key or lets it lapse. Each row's
// `line` is the whole offer as spoken — eight words or fewer, never a mechanic explained.
// (Run Over's line is said to the pilot, in src/data/barks.js runOverLine.)
export const KILN_WAGERS = Object.freeze([
  Object.freeze({ id: 'clean', label: 'No hull hits', line: 'No hull hits next round. Double Scrap.' }),
  Object.freeze({ id: 'chain', label: 'Chain 10 kills', line: 'Chain 10 kills next round. Double Scrap.' }),
  Object.freeze({ id: 'sigil', label: 'Boss locked till dead', line: 'Boss locked till dead. Double Scrap.' }),
]);

/** The wager row for an id, or null. */
export function kilnWagerRow(id) {
  return KILN_WAGERS.find(row => row.id === id) || null;
}

/**
 * The course's pick for the bet covering `forWave`: a boss round takes the lock bet, the
 * first bet (round 3) and every even round take the clean hull, the rest take the chain.
 * Rounds before 3 carry no bet — the round-1 breath shows the first card only. The caller
 * owns the boss fact (isSwarmBossWave, swarmMode); this file cannot import it back, since
 * swarmMode reads this cast table.
 */
export function kilnWagerIdForRound(forWave, bossWave) {
  if (!Number.isInteger(forWave) || forWave < 3) return null;
  const id = bossWave ? 'sigil' : forWave === 3 || forWave % 2 === 0 ? 'clean' : 'chain';
  return kilnWagerRow(id) ? id : null;
}
