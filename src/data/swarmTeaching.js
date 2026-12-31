// Swarm teaching tokens (DEMO-SWARM-TUTOR-1, owner demo 2026-11-23).
//
// A teaching card names the ONE mechanic it teaches, and that token is what retires it: the first
// Wasp the player actually hooks retires whichever card was explaining the Rope. The tokens live
// here — pure data, no DOM and no runtime — because both sides read them: the sim decides which
// card a first sighting is worth (`src/systems/survivalAnnounce.js`), and the lane draws and
// retires it (`src/ui/swarmTeaching.js`). One table, so a rename cannot half-apply.

/** How long a teaching card stays on the glass, in seconds (~6 s, owner demo). */
export const SWARM_TEACHING_TTL_S = 6;

/** The mechanic tokens a card can teach. */
export const SWARM_TEACH_MECHANIC = Object.freeze({
  line: 'line',
  ropeThrow: 'rope_throw',
  tether: 'tether',
  throw: 'throw',
  telekinesis: 'telekinesis',
  lock: 'lock',
  rope: 'rope',
  throwHit: 'throw_hit',
  power: (name) => (typeof name === 'string' && name ? `power:${name}` : ''),
});
/**
 * The mechanic a hostile's first-sighting lesson exercises. Only hulls whose lesson IS a verb the
 * player can perform in the next few seconds name one — the card retires when that verb is used.
 * A hull with no entry teaches a fact, so it retires on its own timer and nothing else.
 */
export const SWARM_TEACH_MECHANIC_BY_ENEMY = Object.freeze({
  wasp_swarmer: SWARM_TEACH_MECHANIC.line,
  detonator_dart: SWARM_TEACH_MECHANIC.line,
  corsair_raider: SWARM_TEACH_MECHANIC.line,
  tether_control_raider: SWARM_TEACH_MECHANIC.line,
});

/** The shared profile verb taught by each mechanic. */
export function swarmTeachingVerb(mechanic) {
  return ({ line: 'rope', tether: 'rope', rope: 'rope', rope_throw: 'throw',
    throw: 'throw', throw_hit: 'throw', lock: 'tab', telekinesis: 'tk',
    'power:pull': 'pull', 'power:shove': 'shove', 'power:pin': 'pin', 'power:bomb': 'bomb',
    'power:plow': 'plow' })[mechanic] || null;
}

/** A verb this profile has done once, in any run and either mode, is never taught again. */
export const SWARM_LESSON_DONE_AFTER = 1;

/**
 * THE EARLY ROUNDS TEACH BY DOING (PLAY-TEACH-BY-DOING, director 2026-12-20). One lesson per round,
 * shown only while the situation that makes it win is on screen, standing beside its subject, in
 * eight words or fewer that name the control the pilot is holding. It clears the instant they do
 * it. By round nine every tool on the rail has had its turn, one a round. Round 5 is the first boss:
 * it teaches itself. From round 10 on nothing is taught.
 *
 *   verb     the profile verb (survivalRecords verbsDone) that retires the lesson for good once the
 *            pilot has done it (SWARM_LESSON_DONE_AFTER)
 *   subject  what must be on screen, and what the words stand beside (read by src/ui/swarmTeaching.js)
 *   action   the binding whose live glyph fills `{key}` (controlPrompts, never a typed key)
 *   lines    per device; `{key}` is `action`'s glyph, `{fire}` and `{cancel}` the cast controls
 *   then     the second line, shown while `stage` holds (the cast is open, the line is loaded …)
 *   done     the receipt that clears it (src/ui/swarmTeaching.js binds each to its bus event)
 *   seen     the profile's `toolsSeen` key that keeps it off for good, on a line that belongs to no round
 *   leadS    game seconds with the picture up before `lines` may show (`then` never waits for it)
 *   ropeFree `lines` may show only while nothing is on the pilot's Rope
 *   loose    the first line when the subject is gone or off the glass: it stands beside whatever the
 *            Rope would take
 *
 * Pure data: the sim loads this file, so it never imports the UI.
 */
function lesson(row) {
  const lines = (l) => Object.freeze({ kbm: l.kbm, gamepad: l.gamepad ?? l.kbm, touch: l.touch ?? l.kbm });
  return Object.freeze({
    ...row,
    lines: lines(row.lines),
    then: row.then ? lines(row.then) : null,
    loose: row.loose ? lines(row.loose) : null,
  });
}

/**
 * A lesson takes the round's banner off the glass. The banner goes up a second and a half before the round
 * starts and stays for three, so no line speaks until it has had its say. Game seconds.
 */
const AFTER_BANNER_S = 1.5;

export const SWARM_ROUND_LESSONS = Object.freeze({
  // The game is the Rope, so it comes first, and it is taught when a ship has stuck, not when F was
  // pressed. Until one has, it covers rounds 2 and 3 too, yielding to the incoming lesson Dart.
  1: lesson({ id: 'rope', verb: 'rope', subject: 'spillCrate', action: 'tether', touchWord: 'Rope', leadS: 2,
    lines: { kbm: '{key} — rope the crate.', touch: 'Tap {key} — rope the crate.' },
    loose: { kbm: '{key} — rope it.', touch: 'Tap {key} — rope it.' },
    stage: 'lineLoaded',
    then: { kbm: 'Swing it into them.' },
    // Alternate readings of the same pin, only while this is the actual catch.
    crucible: Object.freeze({
      crack: '{fire} Shoot to crack. {key} Tow it.',
      tow: '{fire} Crack it or tow a trail of fire.',
      trail: '{key} Throw it or keep trailing fire.',
      fling: '{key} Throw it. A hard hit sets it off.',
      primed: '{key} Tow. Slam hard. {fire} Or keep firing.',
      burst: '{fire} Keep firing or slam hard to burst.',
      close: 'Blast too close. Back away before shooting.',
      short: '{reel} Reel out. Back away from blast.',
      slide: 'Slide {key} down. Back away from blast.',
    }),
    done: 'haulGrew' }),
  // Three Wasps inside one box, then the throw. The banner asks for a swing first: this waits until it has
  // had its say, and never talks over a haul.
  2: lesson({ id: 'tk', verb: 'tk', subject: 'waspPack', action: 'telekinesis', touchWord: 'Telekinesis',
    leadS: 12, ropeFree: true,
    lines: { kbm: 'Drag {key} — box them.', gamepad: 'Tap {key} — box them.', touch: 'Tap {key} — box them.' },
    stage: 'tkHeld',
    then: { kbm: '{fire} Drag to throw. {cancel} Cancel.',
      gamepad: '{fire} Hold, aim, release to throw. {cancel} Cancel.',
      touch: '{fire} Drag and lift to throw. {cancel} Cancel.' },
    aiming: Object.freeze({ kbm: '{fire} Release to throw. {cancel} Cancel.',
      touch: '{fire} Lift to throw. {cancel} Cancel.' }),
    done: 'tkThrow' }),
  // The Darts are coming at him.
  3: lesson({ id: 'shove', verb: 'shove', subject: 'dart', action: 'shove', touchWord: 'Shove', leadS: AFTER_BANNER_S,
    lines: { kbm: '{key} — send them back.', touch: 'Tap {key} — send them back.' },
    done: 'shove' }),
  // The round asks for eight aboard: Pull bunches the ships the ball goes through.
  4: lesson({ id: 'pull', verb: 'pull', subject: 'pack', action: 'pull', touchWord: 'Pull', leadS: AFTER_BANNER_S,
    lines: { kbm: '{key} — bunch them.', touch: 'Tap {key} — bunch them.' },
    done: 'pull' }),
  // A Bruiser charges in a straight line.
  6: lesson({ id: 'bomb', verb: 'bomb', subject: 'bruiser', action: 'bomb', touchWord: 'Bomb', leadS: AFTER_BANNER_S,
    lines: { kbm: '{key} — stick it. Press again.', touch: 'Tap {key} — stick it. Tap again.' },
    done: 'bombBlast' }),
  // A sniper that will not come closer.
  7: lesson({ id: 'pin', verb: 'pin', subject: 'lancer', action: 'pin', touchWord: 'Pin', leadS: AFTER_BANNER_S,
    lines: { kbm: '{key} — stake one.', touch: 'Tap {key} — stake one.' },
    done: 'pin' }),
  // Beside rocks, not the round's mines: the Plow cannot gather a mine (src/systems/plow.js).
  8: lesson({ id: 'plow', verb: 'plow', subject: 'rocks', action: 'rig', touchWord: 'Plow', leadS: AFTER_BANNER_S,
    lines: { kbm: '{key} — gather. Let it go.', touch: 'Tap {key} — gather. Let it go.' },
    done: 'plowLaunch' }),
  9: lesson({ id: 'lock', verb: 'tab', subject: 'hooker', action: 'cycleTarget', touchWord: 'Tap one', leadS: AFTER_BANNER_S,
    lines: { kbm: '{key} — your guns lead it.' },
    done: 'lock' }),
});

/** A pilot no ship has ever stuck to gets the Rope row in every round up to this one. */
export const SWARM_ROPE_LESSON_ROUNDS = 3;

/** The third Rope line. It belongs to no round: it shows when `SWARM_HAUL_LESSON_AT` ships are stuck. */
export const SWARM_HAUL_LESSON = lesson({ id: 'letGo', verb: 'throw', seen: 'letGo', subject: 'haul', action: 'tether',
  touchWord: 'Rope', lines: { kbm: '{key} lets go.' }, done: 'ropeLaunch' });
export const SWARM_HAUL_LESSON_AT = 3;

// Foundry proximity arms these lines. The actual catch chooses which one to show.
export const SWARM_TOW_LESSONS = Object.freeze([
  lesson({ id: 'bell', subject: 'shield_bell', action: 'tether', touchWord: 'Rope',
    lines: { kbm: '{key} Tow the Bell for cover.' },
    reel: Object.freeze({ kbm: '{reel} Reel in until guards turn blue.', touch: 'Slide {key} up until guards turn blue.' }),
    then: { kbm: '{fire} Shoot through the blue guards.' } }),
  lesson({ id: 'gravity', subject: 'gravity', action: 'tether', touchWord: 'Rope',
    lines: { kbm: '{key} Tow the core past wrecks.' },
    then: { kbm: 'Gather wrecks. {key} Throw mid-swing.', touch: 'Gather wrecks. Tap {key} mid-swing to throw.' } }),
]);

// Three more that belong to no round (PLAY-ROPE-SECOND-TRY), each only for the pilot who gets stuck
// there, and once a run.

/** The Rope's own lesson has had something on the Rope this long, in game seconds, and nothing has stuck. */
export const SWARM_SWING_LESSON = lesson({ id: 'swing', verb: 'rope', seen: 'haul', subject: 'onRope', action: 'tether',
  touchWord: 'Rope', lines: { kbm: 'Turn hard. It whips round.' }, done: 'haulGrew' });
export const SWARM_SWING_LESSON_AFTER_S = 5;

/**
 * His first haul is gone, in a round that still teaches the Rope. Off the glass while the Rope holds anything,
 * and gone for the run after one read (SWARM_TEACHING_TTL_S) or when the round is over.
 */
export const SWARM_WRECK_LESSON = lesson({ id: 'wreck', verb: 'rope', seen: 'wreckRope', subject: 'looseWreck', action: 'tether',
  touchWord: 'Rope', lines: { kbm: '{key} — rope a wreck. Go again.', touch: 'Tap {key} — rope a wreck. Go again.' },
  done: 'wreckRoped' });

/**
 * His haul bounced off a ship. It waits for `SWARM_HAUL_LESSON_AT` aboard again: with fewer he only bounces again,
 * and so letting go of fewer is not having done it.
 */
export const SWARM_BOUNCE_LESSON = lesson({ id: 'throwBack', verb: 'throw', seen: 'throwBack', subject: 'bouncedOff', action: 'tether',
  touchWord: 'Rope', lines: { kbm: '{key} lets go. Hits harder.' }, done: 'haulLaunched' });

/** The lesson Round `wave` teaches, or null (round 5, and every round past nine). */
export function swarmRoundLesson(wave) {
  return Number.isInteger(wave) ? SWARM_ROUND_LESSONS[wave] || null : null;
}

/** The tactical brief card stays off the glass through this round. The lessons themselves end at round nine. */
export const SWARM_TEACHING_LADDER_ROUNDS = 12;

/** First-time facts a run teaches once, at the moment they happen (not on the setup screen). */
export const SWARM_FIRST_FACTS = Object.freeze({
  scrap: 'Kills pay Scrap automatically. Spend it at floor shops.',
});

// An intentional contact that retires throw instruction. Keep passive collisions,
// plow pushes and shared impulse assists out of the first-hit lesson.
const THROW_CONTACT_TAGS = new Set([
  'telekinesis', 'massline_throw', 'massline', 'rope_throw', 'massline_whip',
  'tether_throw', 'tow_flail', 'line_throw',
]);

export function isPlayerThrowTag(tag) {
  return THROW_CONTACT_TAGS.has(tag);
}
