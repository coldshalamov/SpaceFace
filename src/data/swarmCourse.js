// G08-02 — the Pit's authored course: thirty rounds, each with a name and a twist.
// A round's name is a promise about what the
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

import { arenaBossIdentityFor } from './arenaBossIdentities.js';
import { foundryHallDefinition } from './foundryHall.js';
import { survivalArenaById } from './survivalArenas.js';
import { hasArenaPhase } from './survivalWaves.js';
import { FOUNDRY_ARENA_ID, GATE_BEARINGS } from './swarmArenaLayout.js';
import { swarmCastFor } from './swarmCourseCast.js';

function roomSpec(phase, machines = []) {
  if (!hasArenaPhase(phase) || machines.length > 2 || new Set(machines).size !== machines.length
    || machines.some(id => !['shutters', 'furnace', 'crusher'].includes(id))) {
    throw new Error(`Invalid Swarm room: ${phase} (${machines.join(', ')})`);
  }
  return Object.freeze({ phase, machines: Object.freeze(machines) });
}

function courseRound(round, name, twist, twistId, question = null, room = null) {
  const cast = swarmCastFor(round);
  if (cast?.round !== round) throw new Error(`Missing Swarm cast for round ${round}`);
  const resolvedQuestion = cast && typeof cast.question === 'string' && cast.question ? cast.question : question;
  const answerVerb = cast && typeof cast.answerVerb === 'string' ? cast.answerVerb : null;
  return Object.freeze({
    round, waveId: cast.plan?.id ?? `swarm:r${round}`, name, twist, twistId,
    question: resolvedQuestion, answerVerb, room: room || roomSpec('idle'), cast,
  });
}

export const SWARM_COURSE = Object.freeze([
  // The first lesson is ship, pack and loose rock. The hall's own crane and Escapement already work
  // (src/data/foundryArenaPlan.js); no round machine crowds the rope lesson.
  courseRound(1, 'Ten Wasps', 'One gate. Box and throw.', null, null,
    roomSpec('idle')),
  // The Rope round: the Lancers kite at range and a launched rock is how you reach them. The lock
  // lesson waits for Long Shots (round 7), where four Lancers make leading the shot matter.
  courseRound(2, 'Second Helpings', 'Lancers at range. Swing in.', null, null,
    roomSpec('idle')),
  // Catching and returning the dart needs a quiet floor, with the heavy rocks offered as stock.
  courseRound(3, 'Hot Potato', 'Catch the Dart. Throw it home.', null, null,
    roomSpec('idle')),
  // The rock works head-on. Pilots who slip the charge can shoot the bare stern.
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
  // Strip the umbrella in the east lane, or bait it beneath the hall's crane.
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
  // The far end of the wall has a firing lane beside the loose Wasps.
  courseRound(21, 'The Wall', 'Shoot the flank. Or sling a Wasp.', 'reef_surge', null,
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
  // One Warden on either side. Drop one to open an escape through its battery.
  courseRound(26, 'The Umbrella, Again', 'Two Wardens. Crack one wing first.', null, null,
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

// The authored key is (arenaId, waveId). The seed belongs to a run's plan id,
// never to its room, gates, scripted cast or local champion.
const boundRounds = new Map();

function bindRound(base, arenaId) {
  const cast = swarmCastFor(base.round, arenaId);
  const boss = base.round === 5 ? arenaBossIdentityFor(arenaId, base.round) : null;
  const line = SWARM_COURSE_ROOM_LINES[arenaId]?.[base.round];
  if (cast.pressApproaches) {
    const hall = arenaId === FOUNDRY_ARENA_ID ? foundryHallDefinition() : null;
    for (const [gate, route] of Object.entries(cast.pressApproaches)) {
      if (!Object.hasOwn(GATE_BEARINGS, gate) || !hall?.doors.some(door => door.id === route.doorId)) {
        throw new Error(`Invalid approach for ${arenaId} ${base.waveId}: ${gate} via ${route.doorId}`);
      }
    }
  }
  return Object.freeze({
    ...base, arenaId, cast,
    name: boss?.label ?? base.name,
    room: boss ? roomSpec('boss') : base.room,
    twist: line?.twist ?? base.twist,
  });
}

/** Literal rounds 1..30 only. No arena means the shared course, never an unknown place. */
export function swarmCourseFor(wave, arenaId = null) {
  if (!Number.isInteger(wave) || wave < 1 || wave > SWARM_COURSE.length) return null;
  const base = SWARM_COURSE[wave - 1];
  if (arenaId == null) return base;
  let rounds = boundRounds.get(arenaId);
  if (!rounds) {
    const place = survivalArenaById(arenaId);
    if (!place) return null;
    rounds = SWARM_COURSE.map(row => bindRound(row, place.id));
    boundRounds.set(place.id, rounds);
  }
  return rounds[wave - 1];
}

// Both dispatch and room installation must accept the same receipt. Older plans
// have just the numeric round and the run's arena. Circuit has no press routes.
export function plannedSwarmCourse(run, payload) {
  const plan = payload?.plan;
  if (!run || !plan?.swarm) return null;
  const wave = Number.isInteger(payload.wave) ? payload.wave : run.wave;
  const course = swarmCourseFor(wave, plan.swarm.circuit ? null : run.arenaId);
  if (plan.waveId != null && (plan.arenaId !== run.arenaId || plan.waveId !== course?.waveId
    || plan.swarm.wave !== wave || (payload.runToken != null && payload.runToken !== run.retireToken))) return null;
  return course;
}
