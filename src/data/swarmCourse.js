// G08-02 — the Pit's authored course: thirty rounds, each with a name and a twist, copied
// verbatim from design/program/experience-commissions/12_SWARM_THE_PIT.md's table
// "The Course — thirty rounds with names". A round's name is a promise about what the
// round IS; the twist is the round's own "What it is" text, unaltered.
//
// twistId names an EXISTING mechanic that already does the twist's work — either a card id in
// SWARM_EVENT_BY_ID (src/data/swarmEvents.js), dealt on the round by the ordinary event seam, or a
// room mechanic id in SWARM_TWIST_BY_ID (src/data/swarmTwists.js), run by swarmCourseTwists through
// the canonical owners. swarmEventFor answers with the course's card on non-band rounds
// (telegraphed 'warn', full authored wager, `install` specs pre-placed by planArenaInstall),
// and swarmMinorEventFor serves a card on the ≡2,8-mod-10 band rounds at the band's scaled
// wager and 'info' voice — so a band round may only name a `minor`-tagged card or the
// twist would silently never deal. A room-mechanic id owns the round outright and deals no card.
//
// twistId: null means no shipped mechanic carries the twist — composition lessons
// (the round IS its roster), freight/traffic rounds, lights, economy and clock twists,
// and the champion rounds (the boss room is the mechanic) stay name + roster rather
// than wearing a borrowed card. These rows are the honest gaps for later mechanics.
//
// question is the round's one-line question (EC-Z01, PR #990), spoken once in the opener and
// shown as the Armory's `inbound:` line. Rounds 2–10 carry one; round 1 stays silent ("Kiln
// explains nothing"), the rest are null, and the open ladder past 30 has no row.
//
// DEMO-SWARM-WORDS-1 (2026): the twist is the brief a pilot reads at round start — one line,
// eight words or fewer, that tells the trick of the round in Madame Kiln's voice (dry,
// theatrical, loves damage). Names pass the doc-12 name test: a stranger shown the clip
// matches it to its name.

import { ARENA_BOSS_IDS, arenaBossIdentityFor } from './arenaBossIdentities.js';
import { FOUNDRY_ARENA_ID } from './swarmArenaLayout.js';
import { SWARM_COURSE_CAST, swarmCastFor } from './swarmCourseCast.js';

function roomSpec(phase, machines = []) {
  return Object.freeze({ phase, machines: Object.freeze(machines.slice(0, 2)) });
}

function courseRound(round, name, twist, twistId, question = null, room = null) {
  const cast = SWARM_COURSE_CAST[round - 1] || null;
  const resolvedQuestion = cast && typeof cast.question === 'string' && cast.question ? cast.question : question;
  const answerVerb = cast && typeof cast.answerVerb === 'string' ? cast.answerVerb : null;
  return Object.freeze({
    round, name, twist, twistId, question: resolvedQuestion, answerVerb, room: room || roomSpec('idle'), cast,
  });
}

export const SWARM_COURSE = Object.freeze([
  // The first lesson is only ship, pack and loose rock; no machine crowds the rope lesson.
  courseRound(1, 'Ten Wasps', 'Ten Wasps, one gate. Box and throw.', null, null,
    roomSpec('idle')),
  // Two doors are the whole problem; the wall gun is hall furniture, not a round machine.
  courseRound(2, 'Second Helpings', 'Two Lancers at range. Tab to lead.', null, null,
    roomSpec('idle')),
  // Catching and returning the dart needs a quiet floor, with the heavy rocks offered as stock.
  courseRound(3, 'Hot Potato', 'Catch the dart. Throw it home.', null, null,
    roomSpec('idle')),
  // The start press is always hall machinery; the round teaches it without spending a machine slot.
  courseRound(4, 'Mind the Gap', 'Heavy plate shrugs guns. Throw the rocks.', null, null,
    roomSpec('idle')),
  // The Maw owns the middle; the furnace makes feeding it a readable, dangerous option.
  courseRound(5, 'Iron Maw', 'Throw right after its broadside.', null, null,
    roomSpec('boss', ['furnace'])),
  // A slow cross-lean makes straight charges miss the pilot who sidesteps.
  courseRound(6, 'The Charge', 'They charge straight. Be somewhere else.', null,
    'Straight lines, darling. Stand sideways.', roomSpec('shutter_slow', ['shutters'])),
  // Required by the lesson: cover rocks and the soft sag are the round.
  courseRound(7, 'Long Shots', 'Hide behind rocks. Pick off the edges.', 'plate_drift',
    'Rocks are cover. Use every one.', roomSpec('loose_plate')),
  // Required by the lesson: the lane-close room salts the flight path with mines to return.
  courseRound(8, 'Breadcrumbs', 'Their mines are yours. Throw them back.', 'mine_drift',
    'Dinner is served. Mind your feet.', roomSpec('shutter_lane_close')),
  // The drag cushion keeps hooked bodies close enough for the pull-and-throw lesson.
  courseRound(9, 'Tug of War', 'They hook you. Pull harder. Throw them.', null,
    'Attached already? Pull, darling. Pull.', roomSpec('absorbent_screen')),
  // The wing breaks into the crusher corridor named by the twist.
  courseRound(10, 'Corsair Wing', 'Break the wing. Then mind the crusher.', null,
    'Five as one. Ruin the formation.', roomSpec('boss', ['crusher'])),
  // Stripping the umbrella is a sightline fight, so the room offers plates without another machine.
  courseRound(11, 'The Umbrella', 'Kill the Warden. The rest go bare.', null, null,
    roomSpec('loose_plate')),
  // The delivery lane stays readable because the shutters sweep its edges on a slow clock.
  courseRound(12, 'Delivery', 'Cut the container loose before it stops.', 'delivery', null,
    roomSpec('shutter_slow', ['shutters'])),
  // Lights Out is authored darkness; no field or machine may compete with the lane lights.
  courseRound(13, 'Lights Out', 'Follow the lane lights. Fear the dark.', 'lights_out', null,
    roomSpec('idle')),
  // Pinning toys is nastier when the slow shutters keep crossing the throwing lanes.
  courseRound(14, 'Pinned Down', "They pin your toys. Don't stop throwing.", null, null,
    roomSpec('shutter_slow', ['shutters'])),
  // The Foreman is fought with loose mass; the boss room stays free of extra machines.
  courseRound(15, 'Mirrorjaw Foreman', 'Hit it with a rock, never guns.', null, null,
    roomSpec('boss')),
  // Traffic is already the machine; the cross-current only makes its timing legible.
  courseRound(16, 'Rush Hour', 'Both lanes run. Let traffic do it.', 'rush_hour', null,
    roomSpec('shutter_lane_close')),
  // Big throws matter, so cover-scale rocks and the sag stay while machines stay out.
  courseRound(17, 'No Small Change', 'Small things die. Throw something big.', null, null,
    roomSpec('loose_plate')),
  // The chase crosses alternating pull and shove lanes instead of camping one exit.
  courseRound(18, 'Highway Robbery', 'They steal Scrap. Chase them down.', 'highway_robbery', null,
    roomSpec('shutter_alternating')),
  // Baiting lane law works because the shutters visibly own the lanes.
  courseRound(19, 'The Law', 'They stop for lane lights. Bait them.', 'the_law', null,
    roomSpec('shutter_slow', ['shutters'])),
  // The Yardmaster turns the fight through the shuttered lanes its name promises.
  courseRound(20, 'The Yardmaster', "Watch the lanes. They'll turn mid-fight.", 'the_yardmaster', null,
    roomSpec('boss', ['shutters'])),
  // The room must kill: the furnace is both hazard and feed chute.
  courseRound(21, 'The Wall', "Guns won't help. Let the room kill.", 'reef_surge', null,
    roomSpec('furnace_active', ['furnace'])),
  // Swinging linked bodies needs cover geometry, not another active machine.
  courseRound(22, 'Chain Gang', "Swing one. You'll swing them all.", 'chain_gang', null,
    roomSpec('loose_plate')),
  // The choir's song stays readable while the absorbent floor keeps the pack from scattering.
  courseRound(23, 'The Choir', 'Find the singer. Break the song.', 'choir', null,
    roomSpec('absorbent_screen')),
  // Ninety seconds of trade pressure uses the furnace as the obvious disposal valve.
  courseRound(24, 'Everything Must Go', 'Half price. Double trouble. Ninety seconds.', 'everything_must_go', null,
    roomSpec('furnace_active', ['furnace'])),
  // The Anvil is fed into the crusher corridor rather than moved by guns.
  courseRound(25, 'The Anvil', "It won't move. Feed it everything else.", null, null,
    roomSpec('boss', ['crusher'])),
  // Splitting two Wardens is a cover-and-sightline problem before it is a machine problem.
  courseRound(26, 'The Umbrella, Again', 'Two Wardens. Split them. Strip them.', null, null,
    roomSpec('loose_plate')),
  // Tailgating the freight line is sharpened by the mined cross-current at its mouth.
  courseRound(27, 'Tailgate', 'It rides the freight. Hit it from the lane.', 'tailgate', null,
    roomSpec('shutter_lane_close')),
  // Everything falling at once needs both disposal machines visible and feared.
  courseRound(28, 'Black Friday', 'Everything falls at once. Grab and throw.', 'black_friday', null,
    roomSpec('furnace_active', ['furnace', 'crusher'])),
  // Quiet is the silence before every gate; no machine or field may speak first.
  courseRound(29, 'Quiet', 'Forty quiet seconds. Then every gate opens.', 'quiet', null,
    roomSpec('idle')),
  // The Regent's own twist names the furnace twice, and the crusher completes the forge.
  courseRound(30, 'The Forge Regent', 'Feed furnace. Dodge furnace. Kill Regent.', null, null,
    roomSpec('boss', ['furnace', 'crusher'])),
]);

// SWARM-FIRST-RUN-1 — Kiln hosts all three arenas, so the authored rounds that name the
// Foundry's own machinery carry a room-true line in the two space rooms. Each line is Kiln's
// deadpan ledger voice over that room's landmarks: Lagrange = core, rim; Cryo = warm wreck,
// cold front. Only the twist line changes; name, twistId, question, answerVerb, room and cast
// stay the round's own. Rounds not named here read the same everywhere.
export const SWARM_COURSE_ROOM_LINES = Object.freeze({
  lagrange_crucible: Object.freeze({
    10: Object.freeze({ twist: 'Break the wing. Then mind the core.' }),
    12: Object.freeze({ twist: 'Cut it loose before the core pulls.' }),
    13: Object.freeze({ twist: 'Follow the rim lights. Fear the dark.' }),
    16: Object.freeze({ twist: 'Traffic rounds the core. Let it work.' }),
    19: Object.freeze({ twist: 'They stop at the rim. Bait them.' }),
    20: Object.freeze({ twist: "Watch the rim. They'll turn mid-fight." }),
    27: Object.freeze({ twist: 'It rides the core. Hit from the rim.' }),
    30: Object.freeze({ twist: 'Feed the core. Dodge. Kill Regent.' }),
  }),
  cryo_drift: Object.freeze({
    10: Object.freeze({ twist: 'Break the wing. Then mind the cold front.' }),
    12: Object.freeze({ twist: 'Cut it loose before the front takes it.' }),
    13: Object.freeze({ twist: 'Follow the warm wreck. Fear the dark.' }),
    16: Object.freeze({ twist: 'Traffic rides the cold front. Let it.' }),
    19: Object.freeze({ twist: 'They stop at the warm wreck. Bait them.' }),
    20: Object.freeze({ twist: "Watch the cold front. They'll turn mid-fight." }),
    27: Object.freeze({ twist: 'It rides the front. Hit from the wreck.' }),
    30: Object.freeze({ twist: 'Feed the cold. Dodge. Kill Regent.' }),
  }),
});

// SWARM-ONE-ROUND-AUTHORITY-1 — the Foundry's rounds 1 and 4 are the SAME rounds as everywhere
// else (one question, one twist, one answer verb); only their cast carries the press routing.
const FOUNDRY_COURSE_ROUNDS = Object.freeze(Object.fromEntries([1, 4]
  .filter((w) => SWARM_COURSE[w - 1] && swarmCastFor(w, FOUNDRY_ARENA_ID))
  .map((w) => [w, Object.freeze({ ...SWARM_COURSE[w - 1], cast: swarmCastFor(w, FOUNDRY_ARENA_ID) })])));

const ROUND_FIVE = 5;
const LOCAL_BOSS_ROUND = new Map(ARENA_BOSS_IDS.map((arenaId) => [arenaId, Object.freeze({
  ...SWARM_COURSE[ROUND_FIVE - 1], name: arenaBossIdentityFor(arenaId, ROUND_FIVE).label,
})]));

/**
 * The authored row for a course wave — literal rounds 1..30 only. The open ladder past
 * the win recombines names rather than replaying them, so it answers null here.
 *
 * With an arenaId, a place-bound round answers with that room's own line (see
 * SWARM_COURSE_ROOM_LINES). Round five names the local champion.
 */
export function swarmCourseFor(wave, arenaId = null) {
  const w = Number.isInteger(wave) ? wave : 0;
  if (!(w >= 1 && w <= SWARM_COURSE.length)) return null;
  if (arenaId === FOUNDRY_ARENA_ID && FOUNDRY_COURSE_ROUNDS[w]) return FOUNDRY_COURSE_ROUNDS[w];
  const base = SWARM_COURSE[w - 1];
  if (w === ROUND_FIVE) return LOCAL_BOSS_ROUND.get(arenaId) || base;
  const roomRow = typeof arenaId === 'string' ? SWARM_COURSE_ROOM_LINES[arenaId]?.[w] : null;
  return roomRow ? Object.freeze({ ...base, twist: roomRow.twist }) : base;
}
