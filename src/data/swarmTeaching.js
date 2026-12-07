// Swarm teaching tokens (DEMO-SWARM-TUTOR-1, owner demo 2026-11-23).
//
// A teaching card names the ONE mechanic it teaches, and that token is what retires it: the first
// Wasp the player actually hooks retires whichever card was explaining the Line. The tokens live
// here — pure data, no DOM and no runtime — because both sides read them: the sim decides which
// card a first sighting is worth (`src/systems/survivalAnnounce.js`), and the lane draws and
// retires it (`src/ui/swarmTeaching.js`). One table, so a rename cannot half-apply.

/** How long a teaching card stays on the glass, in seconds (~6 s, owner demo). */
export const SWARM_TEACHING_TTL_S = 6;

/** The mechanic tokens a card can teach. */
export const SWARM_TEACH_MECHANIC = Object.freeze({
  shoot: 'shoot',
  line: 'line',
  ropeThrow: 'rope_throw',
  tether: 'tether',
  throw: 'throw',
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

/**
 * Rounds 1-5 each teach ONE verb by a situation that needs it (shoot, tether, swing, throw, chain).
 * A row is armed by state, never by a clock: the card is offered once per run, the moment the
 * pilot stands within rope reach of the row's object and a hostile is near it. `object` names
 * what arms it: 'rope' an authored pocket rock, 'hostile' a hull within reach, 'heavy' / 'wall' a
 * round-placed rock tagged `lessonObject`, 'rope-second' a second hull within reach while one is
 * held. Round 1's first verb (shoot) is its brief; its row here is the second (the Line on a rock).
 * `src/systems/swarmCourseTwists.js` is the one evaluator.
 */
export const SWARM_LESSON_HOSTILE_RADIUS_WU = 600;
export const SWARM_ROUND_LESSONS = Object.freeze([
  // Round 1: the first card the player meets. It names the live Line key (the lane resolves `verb`
  // from the binding map), stays until a real throw or the rope window closes (`sticky`), and holds
  // the shoot line and the first-sighting card back behind it (the lane's rope gate).
  Object.freeze({ id: 'rope', round: 1, mechanic: SWARM_TEACH_MECHANIC.ropeThrow, kicker: 'Line', verb: 'tether',
    sticky: true, line: 'Rope a rock, then tap again to throw', object: 'rope' }),
  Object.freeze({ id: 'tether', round: 2, mechanic: SWARM_TEACH_MECHANIC.tether, kicker: 'Line',
    line: 'Rope a Wasp and reel it in', object: 'hostile' }),
  Object.freeze({ id: 'swing', round: 3, mechanic: '', kicker: 'Line',
    line: 'Rope the big rock and swing it', object: 'heavy' }),
  Object.freeze({ id: 'throw', round: 4, mechanic: SWARM_TEACH_MECHANIC.throw, kicker: 'Line',
    line: 'Rope a rock and throw it into the wall', object: 'wall' }),
  Object.freeze({ id: 'chain', round: 5, mechanic: '', kicker: 'Line',
    line: 'Rope a second one while you hold the first', object: 'rope-second' }),
]);

/**
 * Round 1's rope window, in sim seconds from the first active tick: the rope card holds the shoot
 * line and the first-sighting card back until the first real throw, or until this much sim time
 * has passed, whichever comes first. Sim time only, never the wall clock.
 */
export const SWARM_ROPE_WINDOW_S = 8;
