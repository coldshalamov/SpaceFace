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

function courseRound(round, name, twist, twistId, question = null) {
  return Object.freeze({ round, name, twist, twistId, question });
}

export const SWARM_COURSE = Object.freeze([
  courseRound(1, 'Doors Open', 'Ten Wasps, one gate. Throw a rock.', null),
  courseRound(2, 'Second Helpings', 'Two gates. Let the wall gun work.', null,
    'Second helpings, darling. Mind both doors.'),
  courseRound(3, 'Hot Potato', 'Catch the dart. Throw it home.', null,
    'Hot potato. Hands quick, heart quicker.'),
  // PIT-01 — the lane itself is the reveal: no dealt card or wager rides its debut round.
  courseRound(4, 'Mind the Gap', 'The lane kills for you. Stand clear.', null,
    'Mind the gap. It bites both ways.'),
  courseRound(5, 'Iron Maw', 'Throw right after its broadside.', null,
    'Patience, darling. Let it shout first.'),
  courseRound(6, 'The Charge', 'They charge straight. Be somewhere else.', null,
    'Straight lines, darling. Stand sideways.'),
  // plate_drift is the Foundry's own cover card: cover rocks appear and the sag walks them.
  courseRound(7, 'Long Shots', 'Hide behind rocks. Pick off the edges.', 'plate_drift',
    'Rocks are cover. Use every one.'),
  // mine_drift rides hazards in on a bearing with the player's own team — mines that are
  // also yours to use. Band round, so it serves at the minor voice and scaled wager.
  courseRound(8, 'Breadcrumbs', 'Their mines are yours. Throw them back.', 'mine_drift',
    'Dinner is served. Mind your feet.'),
  courseRound(9, 'Tug of War', 'They hook you. Pull harder. Throw them.', null,
    'Attached already? Pull, darling. Pull.'),
  courseRound(10, 'Corsair Wing', 'Break the wing. Then mind the crusher.', null,
    'Five as one. Ruin the formation.'),
  courseRound(11, 'The Umbrella', 'Kill the Warden. The rest go bare.', null),
  courseRound(12, 'Delivery', 'Cut the container loose before it stops.', 'delivery'),
  courseRound(13, 'Lights Out', 'Follow the lane lights. Fear the dark.', 'lights_out'),
  courseRound(14, 'Pinned Down', 'They pin your toys. Don\'t stop throwing.', null),
  courseRound(15, 'Mirrorjaw Foreman', 'Hit it with a rock, never guns.', null),
  // Rush Hour is the lane again, doubled: the freight owner runs strings both ways at twice
  // the cadence for the round (SWARM-LATE-ROUNDS-1). The card it used to deal pulled the room
  // sideways, which was never traffic.
  courseRound(16, 'Rush Hour', 'Both lanes run. Let traffic do it.', 'rush_hour'),
  courseRound(17, 'No Small Change', 'Small things die. Throw something big.', null),
  // sprocket_crate is salvage riding in that you lose if you do not go get it — the
  // Highway Robbery's chase-or-lose-it pressure as one authored crate.
  // Review 2026-11-11: sprocket_crate is a supply reward, not theft — the theft mechanic is C01-05's.
  courseRound(18, 'Highway Robbery', 'They steal Scrap. Chase them down.', 'highway_robbery'),
  courseRound(19, 'The Law', 'They stop for lane lights. Bait them.', 'the_law'),
  courseRound(20, 'The Yardmaster', 'Watch the lanes. They\'ll turn mid-fight.', 'the_yardmaster'),
  // reef_surge's own telegraph is the round's lesson: the room moves. Let it throw for you.
  courseRound(21, 'The Wall', 'Guns won\'t help. Let the room kill.', 'reef_surge'),
  courseRound(22, 'Chain Gang', 'Swing one. You\'ll swing them all.', 'chain_gang'),
  // shepherd_pulse's tell — "they fly as one. Break the one." — is the Choir's find-the-singer,
  // and the room now fields one: a zealot singers the pack through the warden guard link until
  // it dies (SWARM-LATE-ROUNDS-1). The card is no longer dealt over the room's own singer.
  courseRound(23, 'The Choir', 'Find the singer. Break the song.', 'choir'),
  courseRound(24, 'Everything Must Go', 'Half price. Double trouble. Ninety seconds.', 'everything_must_go'),
  courseRound(25, 'The Anvil', 'It won\'t move. Feed it everything else.', null),
  courseRound(26, 'The Umbrella, Again', 'Two Wardens. Split them. Strip them.', null),
  courseRound(27, 'Tailgate', 'It rides the freight. Hit it from the lane.', 'tailgate'),
  courseRound(28, 'Black Friday', 'Everything falls at once. Grab and throw.', 'black_friday'),
  courseRound(29, 'Quiet', 'Forty quiet seconds. Then every gate opens.', 'quiet'),
  courseRound(30, 'The Forge Regent', 'Feed furnace. Dodge furnace. Kill Regent.', null),
]);

// SWARM-FIRST-RUN-1 — freight lanes exist only in the Foundry (round 4 on) and Tethys
// (src/systems/freightLane.js arm(): arenaId === FOUNDRY_ARENA_ID with wave >=
// FREIGHT_DEBUT_WAVE, else tethys_hub only). Rounds 1–5 are worded true to the room the
// player is in: a round whose authored brief names a thing the room lacks carries a room-
// true fix instead of a line about a lane that never crosses. Only round 4 names a lane
// in rounds 1–5; the other four name things every arena has (gates, Wasps, darts, the
// wall guns src/data/swarmFloor.js mounts per arena, a boss).
export const SWARM_COURSE_LANE_ARENAS = Object.freeze(['helios_core', 'tethys_hub']);
export const SWARM_COURSE_NO_LANE_FIXES = Object.freeze({
  4: Object.freeze({
    twist: 'Both sides send Wasps. Use the walls.',
    question: 'Both sides send them. Mind the walls.',
  }),
});

const FOUNDRY_PRESS_ROUND = Object.freeze({
  ...SWARM_COURSE[3], twist: 'The press kills for you. Mind the gap.',
});

const ROUND_FIVE = 5;
const LOCAL_BOSS_ROUND = new Map(ARENA_BOSS_IDS.map((arenaId) => [arenaId, Object.freeze({
  ...SWARM_COURSE[ROUND_FIVE - 1], name: arenaBossIdentityFor(arenaId, ROUND_FIVE).label,
})]));
const NO_LANE_ROUNDS = Object.freeze(Object.fromEntries(Object.entries(SWARM_COURSE_NO_LANE_FIXES)
  .map(([wave, fix]) => [wave, Object.freeze({ ...SWARM_COURSE[Number(wave) - 1], ...fix })])));

/**
 * The authored row for a course wave — literal rounds 1..30 only. The open ladder past
 * the win recombines names rather than replaying them, so it answers null here.
 *
 * With an arenaId, rounds the room cannot honestly brief are answered with the room-true
 * fix (see SWARM_COURSE_NO_LANE_FIXES). Round five names the local champion.
 */
export function swarmCourseFor(wave, arenaId = null) {
  const w = Number.isInteger(wave) ? wave : 0;
  if (!(w >= 1 && w <= SWARM_COURSE.length)) return null;
  if (w === 4 && arenaId === FOUNDRY_ARENA_ID) return FOUNDRY_PRESS_ROUND;
  const base = SWARM_COURSE[w - 1];
  if (w === ROUND_FIVE) return LOCAL_BOSS_ROUND.get(arenaId) || base;
  if (typeof arenaId !== 'string' || SWARM_COURSE_LANE_ARENAS.includes(arenaId)) return base;
  return NO_LANE_ROUNDS[w] || base;
}
