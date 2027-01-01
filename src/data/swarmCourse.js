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

import { bigSwarmOn } from '../core/bigSwarmFlag.js';
import { acceptsMawShell, arenaBossIdentityFor } from './arenaBossIdentities.js';
import { foundryHallDefinition } from './foundryHall.js';
import { foundryStageCastFor } from './foundryStageCast.js';
import { foundryLevelOf, foundryStageAt } from './foundryStages.js';
import { survivalArenaById } from './survivalArenas.js';
import { hasArenaPhase } from './survivalWaves.js';
import { FOUNDRY_ARENA_ID, GATE_BEARINGS } from './swarmArenaLayout.js';
import { swarmCastFor } from './swarmCourseCast.js';
import { SWARM_ROOM_COURSES } from './swarmRoomCourses.js';

// The per-room override table is validated once, at module load: a round
// outside 1..30 or a key bindRound does not merge is a data bug, named
// here with its room and round rather than silently ignored in play.
const SWARM_ROOM_COURSE_KEYS = new Set([
  'name', 'twist', 'twistId', 'question', 'room', 'kiln', 'turnOn', 'flourish', 'music', 'crowd',
]);
for (const [arenaId, rounds] of Object.entries(SWARM_ROOM_COURSES)) {
  for (const [roundKey, over] of Object.entries(rounds)) {
    const round = Number(roundKey);
    if (!Number.isInteger(round) || round < 1 || round > 30) {
      throw new Error(`Invalid Swarm room course: ${arenaId} round ${roundKey} is outside 1..30`);
    }
    for (const key of Object.keys(over)) {
      if (!SWARM_ROOM_COURSE_KEYS.has(key)) {
        throw new Error(`Invalid Swarm room course: ${arenaId} round ${round} names unknown key ${key}`);
      }
    }
  }
}

function roomSpec(phase, machines = []) {
  if (!hasArenaPhase(phase) || machines.length > 2 || new Set(machines).size !== machines.length
    || machines.some(id => !['shutters', 'furnace', 'crusher'].includes(id))) {
    throw new Error(`Invalid Swarm room: ${phase} (${machines.join(', ')})`);
  }
  return Object.freeze({ phase, machines: Object.freeze(machines) });
}

function courseRound(round, name, twist, twistId, question = null, room = null, extra = null) {
  const cast = swarmCastFor(round);
  if (cast?.round !== round) throw new Error(`Missing Swarm cast for round ${round}`);
  const resolvedQuestion = cast && typeof cast.question === 'string' && cast.question ? cast.question : question;
  const answerVerb = cast && typeof cast.answerVerb === 'string' ? cast.answerVerb : null;
  const row = {
    round, waveId: cast.plan?.id ?? `swarm:r${round}`, name, twist, twistId,
    question: resolvedQuestion, answerVerb, room: room || roomSpec('idle'), cast,
  };
  // Round-sheet extras (kiln, turnOn, flourish, music): only the keys the
  // row names are carried, so a row without a sheet keeps its old shape.
  if (extra) {
    for (const key of ['kiln', 'turnOn', 'flourish', 'music', 'crowd']) {
      if (!Object.hasOwn(extra, key)) continue;
      const value = extra[key];
      if (key === 'turnOn' || value == null) row[key] = value;
      else if (key === 'music') {
        row[key] = Object.freeze(Object.fromEntries(
          Object.entries(value).map(([k, v]) => [k, Array.isArray(v) ? Object.freeze([...v]) : v]),
        ));
      } else row[key] = Object.freeze({ ...value });
    }
  }
  return Object.freeze(row);
}

export const SWARM_COURSE = Object.freeze([
  // The first lesson is ship, pack and one crate. The hall's own crane and Escapement already work
  // (src/data/foundryArenaPlan.js); no round machine crowds the rope lesson.
  courseRound(1, 'Ten Wasps', 'Ten Wasps. One crate.', null, null,
    roomSpec('idle'), {
      kiln: { turn: 'Five left. Make it look easy.', clear: 'Ten. The house has seen worse.' },
      // The words for a round the big swarm fills (swarmCourseWords): no counts, the crowd is not ten.
      crowd: {
        name: 'Wasps', twist: 'Wasps. One crate.',
        kiln: { turn: 'Make it look easy.', clear: 'The house has seen worse.' },
      },
      turnOn: 'half',
      flourish: { line: 'The room drew first blood.', test: f => f.killOrder[0]?.cls === 'room' },
    }),
  // The first big haul: Wasps in packs of five, then one Corsair to try it on.
  // In the big swarm the Corsair is one of the light kinds the crowd replaces, so it never comes.
  courseRound(2, 'Second Helpings', 'Go back for more. A Corsair is coming.', null, null,
    roomSpec('idle'), {
      crowd: { twist: 'Go back for more.' },
      kiln: { turn: 'Leave room for the ones behind.', clear: 'Second helping. Still hungry?' },
      turnOn: 'half',
      flourish: { line: 'Never fired a shot.', test: f => f.pilotFired === false && f.creditedKills > 0 },
    }),
  // Sending a Dart back needs a quiet floor, with the heavy rocks offered as stock.
  courseRound(3, 'Hot Potato', 'Darts. Shove them back.', null, null,
    roomSpec('idle'), {
      kiln: { turn: 'Hear a horn? Cut it short.', clear: 'Nobody lost a finger. Today.' },
      turnOn: 'half',
      flourish: { line: 'Returned their own bomb.', test: f => f.returnedDartKills > 0 },
    }),
  // The big one: Wasps to collect, then a Bruiser only a haul of eight, let go, can break. Its bow
  // sheds guns; pilots who slip the charge can still shoot the bare stern.
  courseRound(4, 'Mind the Gap', 'One Bruiser. Bring eight.', null, null,
    roomSpec('idle'), {
      kiln: { turn: 'That plate only covers the bow.', clear: 'Big ones fall loud. Noted.' },
      turnOn: 'half',
      flourish: { line: 'Moved the immovable.',
        test: f => f.killOrder.some(k => k.loot === 'bruiser_brawler' && k.cls === 'room') },
    }),
  // The Maw owns the middle; the furnace makes feeding it a readable, dangerous option.
  courseRound(5, 'Iron Maw', 'Throw a shell into its jaw.', null, null,
    roomSpec('boss', ['furnace']), {
      // The jaw owns the live call. Kiln can take the last word at the tally.
      kiln: { clear: 'The yard wants those teeth back.' },
      turnOn: 'bossHalf',
      flourish: { line: 'Fed the Maw its supper.', test: f => f.module?.mawFed === true },
    }),
  // A slow cross-lean makes straight charges miss the pilot who sidesteps.
  courseRound(6, 'The Charge', 'Get a dead Bruiser stuck on. Let go.', null,
    'Straight lines, darling. Stand sideways.', roomSpec('shutter_slow', ['shutters']), {
      kiln: { turn: 'They miss. The shutters keep moving.', clear: 'Heavy lifting pays.' },
      turnOn: 'half',
      flourish: { line: 'Bowled one Bruiser with another.', test: f => f.module?.bowledBruiser === true },
    }),
  // The first snipers of the run. Required by the lesson: cover rocks and the soft sag are the round.
  courseRound(7, 'Long Shots', 'Snipers at the edges. Rocks stop them.', 'plate_drift',
    'Rocks are cover. Use every one.', roomSpec('loose_plate'), {
      kiln: { turn: 'Take your cover with you.', clear: 'Long shots. Short careers.' },
      turnOn: 'half',
      flourish: { line: 'Fed the sniper a rock.',
        test: f => f.killOrder.some(k => k.loot === 'lancer_sniper' && k.cls === 'room' && k.by === 'rock') },
    }),
  // Required by the lesson: the lane-close room salts the flight path with mines to return.
  courseRound(8, 'Breadcrumbs', 'Swing your haul through their mines.', 'mine_drift',
    'Dinner is served. Mind your feet.', roomSpec('shutter_lane_close'), {
      // This room ends on a clock. Its kill count can keep growing until the bell.
      kiln: { clear: 'Mind the ones still coming.' },
      flourish: { line: 'Swept three mines.', test: f => f.module?.minesSwept >= 3 },
    }),
  // The drag cushion keeps latched bodies close enough for the pull-and-throw lesson.
  courseRound(9, 'Tug of War', 'Throw a Raider at a Bruiser. Wrecks count.', null,
    'Attached already? Pull, darling. Pull.', roomSpec('absorbent_screen'), {
      kiln: { turn: 'He thinks he’s towing you.', clear: 'Rope goes both ways.' },
      turnOn: 'half',
      flourish: { line: 'Bowled a Bruiser with a Raider.', test: f => f.module?.bowledWithRaider === true },
    }),
  // The wing breaks into the crusher corridor named by the twist.
  courseRound(10, 'Corsair Wing', 'Feed a wounded ace to the press.', null,
    'Five as one. Ruin the formation.', roomSpec('boss', ['crusher']), {
      // The five ships own the break and reform calls. No aggregate health bar.
      kiln: { clear: 'Five aces. Zero pensions.' },
      flourish: { line: 'Put an ace through the press.', test: f => f.module?.pressedAce === true },
    }),
  // Strip the umbrella in the east lane, or bait it beneath the hall's crane.
  // In the big swarm the Wardens are the only ships the stream sends, so it sends more than one.
  courseRound(11, 'The Umbrella', 'Kill the Warden. The rest go bare.', null, null,
    roomSpec('loose_plate'), {
      crowd: { twist: 'Kill the Wardens. The rest go bare.' },
      turnOn: 'half',
      kiln: { turn: 'Nice umbrella. Shame about the weather.', clear: 'Bare and broke. Lovely.' },
      flourish: { line: 'Closed the umbrella early.',
        test: f => f.killOrder.slice(0, 3).some(k => k.loot === 'warden_escort' && (k.cls === 'gun' || k.cls === 'room')) },
    }),
  // The delivery lane stays readable because the shutters sweep its edges on a slow clock.
  courseRound(12, 'Delivery', 'Cut the container loose before it stops.', 'delivery', null,
    roomSpec('shutter_slow', ['shutters']), {
      turnOn: 'twist',
      kiln: { turn: 'Special delivery. Signature required.', clear: 'Return to depot. No tip.' },
      flourish: { line: 'Returned the parcel unopened.', test: f => f.module?.ridersCarried > 0 },
    }),
  // Lights Out is authored darkness; no field or machine may compete with the lane lights.
  courseRound(13, 'Lights Out', 'Follow the lane lights. Fear the dark.', 'lights_out', null,
    roomSpec('idle'), {
      turnOn: 'half',
      kiln: { turn: 'Something in here owes me money.', clear: 'Lights on. Nobody screamed. Disappointing.' },
      // A Ghost can arrive without a random affix. Count the first one to fall,
      // including a light fighter. Empty rooms never earn the trick.
      flourish: { line: 'Caught the first Ghost early.', test: f => {
        const ghost = f.killOrder.find(k => k.loot === 'quiet_ghost');
        return !!ghost && ghost.t <= 15 && (ghost.cls === 'gun' || ghost.cls === 'room');
      } },
    }),
  // Pinning toys is nastier when the slow shutters keep crossing the throwing lanes.
  courseRound(14, 'Pinned Down', "They pin your toys. Don't stop throwing.", null, null,
    roomSpec('shutter_slow', ['shutters']), {
      // The clock ends this fight. A kill quota cannot mark its midpoint.
      kiln: { clear: 'Unpinned. Unbothered. Underpaid.' },
      flourish: { line: 'Dropped an Anchor early.',
        test: f => f.killOrder.some(k => k.loot === 'field_anchor_controller' && k.cls === 'room' && k.t <= 30) },
    }),
  // The Foreman is fought with loose mass; the boss room stays free of extra machines.
  courseRound(15, 'Mirrorjaw Foreman', 'Hit it with a rock, never guns.', null, null,
    roomSpec('boss'), {
      turnOn: 'bossHalf',
      kiln: { turn: "It's wearing your shots. Stop tailoring.", clear: "The Foreman's clocked off. Permanently." },
      flourish: { line: 'Rocked the Foreman to sleep.',
        test: f => f.killOrder.some(k => k.boss && k.cls === 'room' && k.by === 'rock') },
    }),
  // Traffic is already the machine; the cross-current only makes its timing legible.
  courseRound(16, 'Rush Hour', 'Both lanes run. Let traffic do it.', 'rush_hour', null,
    roomSpec('shutter_lane_close'), {
      kiln: { turn: "Mind the gap. Or don't.", clear: "Traffic's moving. You're not under it." },
      turnOn: 'twist',
      flourish: { line: 'Clean through traffic.', test: f => (f.module.strings || 0) > 0 && f.freightStruck === 0 },
    }),
  // Big throws matter, so cover-scale rocks and the sag stay while machines stay out.
  courseRound(17, 'No Small Change', 'Small things die. Throw something big.', null, null,
    roomSpec('loose_plate'), {
      kiln: { turn: 'Their screen eats pebbles. Feed it furniture.', clear: 'Big notes only. Good.' },
      turnOn: 'half',
      flourish: { line: 'Paid in large bills.',
        test: f => f.killOrder.some(k => k.loot === 'pd_screen_escort' && k.cls === 'room'
          && (k.by === 'bruiser_brawler' || k.by === 'field_anchor_controller'
            || k.carried === 'bruiser_brawler' || k.carried === 'field_anchor_controller')) },
    }),
  // The chase crosses alternating pull and shove lanes instead of camping one exit.
  courseRound(18, 'Highway Robbery', 'They steal Scrap. Chase them down.', 'highway_robbery', null,
    roomSpec('shutter_alternating'), {
      kiln: { turn: 'That was your money. Allegedly.', clear: 'Time’s up. Count your change.' },
      turnOn: 'twist',
      flourish: { line: 'Robbed the robbers.',
        test: f => f.module?.scrapStolen > 0 && f.module.scrapReturned === f.module.scrapStolen },
    }),
  // Baiting lane law works because the shutters visibly own the lanes.
  courseRound(19, 'The Law', 'They stop for lane lights. Bait them.', 'the_law', null,
    roomSpec('shutter_slow', ['shutters']), {
      kiln: { turn: 'Officer. Lovely evening for a crossing.', clear: 'No witnesses. No paperwork.' },
      turnOn: 'half',
      flourish: { line: 'Booked the law under freight.', test: f => f.module?.lawUnderFreight === true },
    }),
  // The Yardmaster turns the fight through the shuttered lanes its name promises.
  courseRound(20, 'The Yardmaster', "Watch the lanes. They'll turn mid-fight.", 'the_yardmaster', null,
    roomSpec('boss', ['shutters']), {
      kiln: { turn: "He's rerouted you. Reroute him.", clear: "Yard's closed. Lights off behind you." },
      turnOn: 'twist',
      flourish: { line: 'Delivered the Yardmaster.', test: f => f.module?.deliveredYardmaster === true },
    }),
  // The far end of the wall has a firing lane beside the loose Wasps.
  courseRound(21, 'The Wall', 'Shoot the flank. Or sling a Wasp.', 'reef_surge', null,
    roomSpec('furnace_active', ['furnace']), {
      flourish: { line: 'Punched through with a Wasp.', test: f => f.killOrder.some(k =>
        k.cls === 'room' && (k.by === 'wasp_swarmer' || k.carried === 'wasp_swarmer')
        && (k.loot === 'field_anchor_controller' || k.loot === 'bruiser_brawler')) },
    }),
  // Swinging linked bodies needs cover geometry, not another active machine.
  courseRound(22, 'Chain Gang', "Swing one. You'll swing them all.", 'chain_gang', null,
    roomSpec('loose_plate'), {
      flourish: { line: 'Swung one into the other.', test: f => f.module?.partnerHit === true },
    }),
  // The choir's song stays readable while the absorbent floor keeps the pack from scattering.
  courseRound(23, 'The Choir', 'Find the singer. Break the song.', 'choir', null,
    roomSpec('absorbent_screen'), {
      kiln: { turn: 'Silence. Finally. Carry on.', clear: 'No encore.' },
      turnOn: 'twist',
      flourish: { line: 'Shot the conductor.', test: f => {
        const first = f.killOrder.find(k => k.loot === 'choir_zealot');
        return first?.singer === true && (first.cls === 'gun' || first.cls === 'room');
      } },
      music: { open: ['pulse', 'harmony'], cut: 'harmony' },
    }),
  // Ninety seconds of trade pressure uses the furnace as the obvious disposal valve.
  courseRound(24, 'Everything Must Go', 'Half price. Double trouble. Ninety seconds.', 'everything_must_go', null,
    roomSpec('furnace_active', ['furnace']), {
      flourish: { line: 'Bought low under fire.', test: f => f.module?.saleStops >= 2 },
    }),
  // The Anvil is fed into the crusher corridor rather than moved by guns.
  courseRound(25, 'The Anvil', "It won't move. Feed it everything else.", null, null,
    roomSpec('boss', ['crusher']), {
      flourish: { line: 'Split the seam.', test: f => f.module?.anvilSeam === true },
    }),
  // One Warden on either side. Drop one to open an escape through its battery.
  courseRound(26, 'The Umbrella, Again', 'Two Wardens. Crack one wing first.', null, null,
    roomSpec('loose_plate'), {
      crowd: { twist: 'Wardens. Crack a wing first.' },
      turnOn: 'half',
      kiln: { turn: 'See daylight yet?', clear: 'Both wings folded.' },
      flourish: { line: 'Two Wardens in ten seconds.', test: f => {
        let last = -Infinity;
        for (const k of f.killOrder) {
          if (k.loot !== 'warden_escort' || (k.cls !== 'gun' && k.cls !== 'room')) continue;
          if (k.t - last <= 10) return true;
          last = k.t;
        }
        return false;
      } },
    }),
  // Tailgating the freight line is sharpened by the mined cross-current at its mouth.
  courseRound(27, 'Tailgate', 'He rides freight. Hit him from the lane.', 'tailgate', null,
    roomSpec('shutter_lane_close'), {
      turnOn: 'twist',
      kiln: { turn: 'Big lad. No ticket.', clear: 'Last stop.' },
      flourish: { line: 'Caught him in his seat.', test: f => f.module?.riderKilledSeated === true },
    }),
  // Everything falling at once needs both disposal machines visible and feared.
  courseRound(28, 'Black Friday', 'Everything falls at once. Grab and throw.', 'black_friday', null,
    roomSpec('furnace_active', ['furnace', 'crusher']), {
      turnOn: 'half',
      kiln: { turn: 'Half the stock is gone.', clear: 'Sold out.' },
      flourish: { line: 'Three kinds of scrap.',
        test: f => new Set(f.killOrder.filter(k => k.cls === 'room' && k.loot).map(k => k.loot)).size >= 3 },
    }),
  // Quiet is the silence before every gate; no machine or field may speak first.
  courseRound(29, 'Quiet', 'Forty quiet seconds. Then every gate opens.', 'quiet', null,
    roomSpec('idle'), {
      kiln: { turn: 'Now.', clear: 'Peace was nice while it lasted.' },
      turnOn: 'twist',
      flourish: { line: 'Dropped ten in ten seconds.', test: f => Number.isFinite(f.turnAtS)
        && f.killOrder.filter(k => (k.cls === 'gun' || k.cls === 'room')
          && k.t >= f.turnAtS && k.t <= f.turnAtS + 10).length >= 10 },
      music: { open: [], turn: ['pulse', 'bass', 'lead'] },
      // The crowd has no forty-second hold (_dispatchLight): it starts with the round.
      crowd: { twist: 'No quiet tonight. Here they all come.' },
    }),
  // The Regent's own twist names the furnace twice, and the crusher completes the forge.
  courseRound(30, 'The Forge Regent', 'Feed furnace. Dodge furnace. Kill Regent.', null, null,
    roomSpec('boss', ['furnace', 'crusher']), {
      turnOn: 'bossHalf',
      kiln: { turn: 'That crown looks loose.', clear: 'The forge is yours.' },
      flourish: { line: 'Returned the crown.', test: f => f.module?.crownReturned === true },
    }),
]);

// SWARM-FIRST-RUN-1 room lines now live in SWARM_ROOM_COURSES
// (src/data/swarmRoomCourses.js), the one per-room override table bindRound
// merges: Lagrange = core, rim; Cryo = warm wreck, cold front.

// The authored key is (arenaId, waveId). The seed belongs to a run's plan id,
// never to its room, gates, scripted cast or local champion.
const boundRounds = new Map();

function bindRound(base, arenaId) {
  const cast = swarmCastFor(base.round, arenaId);
  const boss = base.round === 5 ? arenaBossIdentityFor(arenaId, base.round) : null;
  const over = SWARM_ROOM_COURSES[arenaId]?.[base.round] || null;
  const has = (key) => over != null && Object.hasOwn(over, key);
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
    name: boss?.label ?? over?.name ?? base.name,
    twistId: has('twistId') ? over.twistId : base.twistId,
    question: has('question') ? over.question : base.question,
    room: boss ? roomSpec('boss')
      : has('room') ? roomSpec(over.room.phase, over.room.machines || []) : base.room,
    twist: has('twist') ? over.twist : base.twist,
    // A local champion can borrow a score without having the Maw's intake.
    ...(boss && (acceptsMawShell(boss.dressing)
      ? { kiln: null, flourish: Object.freeze({ ...base.flourish, line: 'Sent supper back.' }) }
      : { kiln: null, flourish: null, twist: 'Throw a wreck at its flank.',
          question: 'After the broadside, throw a wreck at its flank.' })),
    ...(has('kiln') ? { kiln: over.kiln } : {}),
    ...(has('turnOn') ? { turnOn: over.turnOn } : {}),
    ...(has('flourish') ? { flourish: over.flourish } : {}),
    ...(has('music') ? { music: over.music } : {}),
    // A room's own crowd words sit on top of the shared ones: its twist must win over the Foundry's.
    ...(has('crowd') ? { crowd: { ...base.crowd, ...over.crowd } } : {}),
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

// The staged Foundry's own rows: the round's, with the stage's ships and the stage's words. Built when first
// asked for, as the arena rows are: the hall may still be loading when this file is.
const stagedRows = new Map();

function stagedCourse(stageId) {
  const cast = foundryStageCastFor(stageId);
  if (!cast) return null;
  let row = stagedRows.get(stageId);
  if (!row) {
    const { crowd, ...base } = swarmCourseFor(cast.round, FOUNDRY_ARENA_ID);
    stagedRows.set(stageId, row = Object.freeze({
      ...base, cast, foundryStage: stageId, name: cast.plan.name,
      twist: cast.twist ?? base.twist,
      question: cast.question ?? base.question,
      answerVerb: cast.answerVerb ?? base.answerVerb,
    }));
  }
  return row;
}

/** The staged Foundry's row for a round under this stamp (foundryLevelOf), or null when the round is not staged. */
export function foundryCourseFor(level, wave) {
  return stagedCourse(foundryStageAt(level, wave)?.id);
}

/** The row a plan was made from: its stage's when it is a staged round's plan, otherwise the arena's. */
export function swarmCourseOfPlan(plan, wave, arenaId = null) {
  // A generated plan without a course stamp has its own roster (e.g. heavies only).
  // Numeric-only legacy plans may still use the room's default course.
  if (plan?.mode === 'swarm' && plan.id != null && plan.waveId == null) return null;
  const staged = stagedCourse(plan?.swarm?.foundryStage);
  return staged?.round === wave && staged.arenaId === arenaId ? staged : swarmCourseFor(wave, arenaId);
}

// One merged row per course row, so a readout that asks every frame allocates nothing.
const crowdRows = new WeakMap();

/**
 * The course row in the words that are true for this round. The big swarm replaces a quota round's light
 * kinds with a far larger crowd (survivalWave._planLight), so a row that states a count carries `crowd`
 * words. Matches that method's refusals: Circuit rounds and saucer flights keep their planned ships.
 * A round of the staged Foundry level speaks its stage's words. The big swarm is never dealt there.
 */
export function swarmCourseWords(course, settings, run) {
  const staged = course && foundryCourseFor(foundryLevelOf(run), course.round);
  if (staged) return staged;
  if (!course?.crowd || !bigSwarmOn(settings) || run?.telemetry?.saucerFlight) return course;
  const circuit = run?.telemetry?.circuit;
  if (circuit && circuit.status !== 'overtime' && circuit.status !== 'completed') return course;
  let row = crowdRows.get(course);
  if (!row) crowdRows.set(course, row = Object.freeze({ ...course, ...course.crowd }));
  return row;
}

// The title and the radio share this gate. A Circuit, a staged floor and
// a rewritten roster have their own briefings. A deep run has no course row.
export function swarmOpeningCourse(run, payload, settings) {
  const plan = payload?.plan;
  if (!plan?.swarm || plan.swarm.circuit || plan.swarm.foundryStage
      || (plan.swarm.wave != null && plan.swarm.wave !== payload.wave)) return null;
  const row = swarmCourseWords(plannedSwarmCourse(run, payload), settings, run);
  return row?.foundryStage ? null : row;
}

// Reward and turn need the same round the player actually entered. Numeric
// plans predate the course stamp. A different roster has its own objectives.
export function swarmRoundSheet(run, payload, settings) {
  if (!run || run.telemetry?.saucerFlight || run.arenaMutators?.includes?.('heavies_only')) return null;
  if (payload?.plan?.swarm) return swarmOpeningCourse(run, payload, settings);
  return swarmCourseFor(payload?.wave, run.arenaId);
}

// Both dispatch and room installation must accept the same receipt. Older plans
// have just the numeric round and the run's arena. Circuit has no press routes.
export function plannedSwarmCourse(run, payload) {
  const plan = payload?.plan;
  if (!run || !plan?.swarm) return null;
  const wave = Number.isInteger(payload.wave) ? payload.wave : run.wave;
  const course = swarmCourseOfPlan(plan, wave, plan.swarm.circuit ? null : run.arenaId);
  if (plan.waveId != null && (plan.arenaId !== run.arenaId || plan.waveId !== course?.waveId
    || plan.swarm.wave !== wave || (payload.runToken != null && payload.runToken !== run.retireToken))) return null;
  return course;
}
