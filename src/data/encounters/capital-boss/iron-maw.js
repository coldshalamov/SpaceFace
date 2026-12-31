import { freezeDeep, hullActor, ballast, sector, lane, packet, beat, score,
  wingMember, THROW_WINDOW, SUBSYSTEM_ROLES, PORT, STARBOARD } from './shared.js';

// CX-113 Iron Maw — the jaw's own exposure window. The two batteries' recovery is the jaw-open
// clock (5.0 s); the verb window is wider than the jaw so a throw released as the plates begin
// to close still lands inside the 6–10 s rule. `THROW_WINDOW` remains the generic 1.5 s window
// for the other capital beats.
export const IRON_MAW_VERB_WINDOW_TICKS = 450;
export const IRON_MAW_THROW_WINDOW = freezeDeep({ status: 'status_unmoored', durationTicks: IRON_MAW_VERB_WINDOW_TICKS });
export const IRON_MAW_JAW_BEATS = freezeDeep([
  'port_battery', 'starboard_battery', 'last_port', 'last_starboard',
]);

// Lesson: a capital commits to a bearing. Cross its bow, break its rudder, use its coast.
export const IRON_MAW = freezeDeep({
  id: 'capital_boss_hulk',
  shape: { situation: 'set_piece', place: 'patrol_corridor', twist: 'named', actor: 'bruiser_brawler' },
  placeName: 'Coalition capital lane',
  twist: 'The guns announce a bearing and cannot take it back. Break the drive; throw into the coast.',
  // Swarm fields the Maw twice the size (112 across, broader than a Bruiser): the actor's
  // 28 radius stays the Adventure hull the model was measured against.
  swarmHull: { radius: 56, mass: 1200, laneWidth: 120 },
  swarmMouth: {
    // The mouth's near edge (96 - 40 = 56) is the Swarm bow, so the jaw meets the model's
    // nose at the bigger hull's radius.
    centerAhead: 96,
    radius: 40,
    // SIM-MAW-THIRDS (Swarm only): the hull breaks in three parts ending at these fractions,
    // and guns land at half strength. Parts and acts agree (0.68 / 0.30 below).
    parts: [{ endsAt: 0.68 }, { endsAt: 0.30 }, { endsAt: 0 }],
    gunDamage: 0.5,
    // The drift floor: a body with no player Line or assist chain must move faster than this to
    // be swallowed. The player's own payloads have no floor.
    speedAbove: 80,
    // 5.0 s of open jaw, then the last Dart buys 2 more seconds.
    openTicks: 300,
    verbWindowTicks: IRON_MAW_VERB_WINDOW_TICKS,
    // Rule 4: a stuck fight un-sticks itself — after 120 s the weak point never closes.
    stuckOpenTicks: 120 * 60,
    liveDartExtensionTicks: 120,
    openingBeats: [...IRON_MAW_JAW_BEATS],
    bites: {
      husk: { closed: 0.02, open: 0.10 },
      slugOrSlag: { closed: 0.03, open: 0.14 },
      palletOrPlate: { closed: 0.04, open: 0.20 },
      liveDart: { closed: 0.06, open: 0.25 },
    },
    // The boss hands the pilot ammunition by attacking: three spent shell cases clatter
    // inside the wedge each broadside just fired into. The weak sounding shot carries them
    // too — they are the first thing there is to throw.
    slugs: { count: 3, mass: 20, radius: 8, ttlSeconds: 20, spread: 0.55, distance: 150 },
    slugBeats: ['sounding_shot', 'port_battery', 'starboard_battery', 'crossing_fire', 'last_port', 'last_starboard'],
    // The room is never without something to throw: one Wasp per 6 s while fewer than two
    // throwables lie within 500 WU of the pilot.
    food: { withinWu: 500, minThrowables: 2, intervalTicks: 360, enemyId: 'wasp_swarmer' },
    // A Keelbreaker that ends against the room is stunned, jaw open, for four seconds.
    keelbreakerStunTicks: 240,
    // Engines flare for the 2.6 s tell, then the hull covers its authored 560-WU lane in the
    // 0.5 s active window. The physical lunge is what can end against the press or a pillar.
    keelbreakerLunge: { distance: 560, speed: 1120, shove: 340 },
    death: {
      halfMass: 600, halfRadius: 44, halfHull: 1200, halfSeparation: 56,
      scrapCount: 60, scrapTtlSeconds: 3, scrapSpeed: [90, 210], scrapPullDelaySeconds: 0.25,
      houseLightSeconds: 2, seamFireSeconds: 0.8,
      killFeedLine: 'Iron Maw · opened for inspection',
    },
    recoveryTitle: 'Jaw open',
    recoveryThrowInstruction: 'Throw anything in.',
    recoveryLatchInstruction: 'Rope something. Throw it in.',
    recoveryBoxInstruction: 'Box a shell. Throw it in.',
    recoveryHullInstruction: 'Ram it while it is open.',
  },
  subsystemRoles: SUBSYSTEM_ROLES,
  actors: [hullActor({ label: 'IRON MAW', archetype: 'bruiser_brawler', hull: 680,
    mass: 420, radius: 28, speed: 54, doctrine: 'capital_broadside', bodyId: 'iron_maw' }), ballast('KEEL BALLAST', 180)],
  plates: [
    { id: 'rudder_plate', label: 'rudder plate', anchor: { x: -0.58, z: 0 }, radius: 8, mass: 80,
      holdTension: 0.75, covers: 'subsystem_drive', shedOnAct: 0 },
    { id: 'bow_plate', label: 'bow plate', anchor: { x: 0.5, z: 0 }, radius: 9, mass: 90,
      holdTension: 0.85, covers: 'subsystem_weapon', shedOnAct: 1 },
  ],
  score: score({
    name: 'IRON MAW', missionDefinitionId: 'capital_boss', identity: 'commitment',
    rangeResponse: { minRange: 340, beatId: 'keelbreaker' },
    intro: 'IRON MAW: Hold your course. I only need one bearing.',
    lesson: 'Rope and throw debris',
    lossLesson: 'A locked broadside cannot follow you. Cross its short edge, not its length.',
    victory: 'IRON MAW: Drive gone. Guns gone. Still moving.',
    escape: 'IRON MAW: Keep the bearing. We will meet on it again.',
    budget: { referenceEffectiveDps: 96 / 12.25, gunOnlySeconds: [75, 105],
      mixedArmsSeconds: [48, 88], targetWinnerHullFraction: [0.12, 0.35],
      intendedMaxSingleMistake: 24, note: 'Reference DPS is inferred from the packet, not a loadout calibration.' },
    arena: { radius: 450, entryBearing: 0, ballastOffsets: [[-115,-100],[-145,75],[70,160]],
      exitHint: 'Bow and stern stay open; no invisible arena wall.' },
    wings: [{ id: 'maw_screen', atAct: 1, ingressTicks: 180,
      grammar: 'warden_screen', twist: 'protect_the_pack', formation: 'wedge',
      formationSpacing: 60, attackDuring: 'recovery', bark: 'IRON MAW: Screen my turn. Not my guns.',
      members: [wingMember('pd_screen_escort', 'escort_screen', 'screen'),
        wingMember('reaver_pirate', 'interceptor_flyby', 'press')] }],
    acts: [
      { id: 'the_bearing', title: 'I · THE BEARING', callout: 'CROSS ITS BOW', enter: { hullAtMost: 1.01 },
        bark: 'IRON MAW: Starboard battery. Paint the lane.',
        doctrine: 'capital_broadside', opening: ['sounding_shot'],
        pattern: ['port_battery', 'starboard_battery', 'stern_check'],
        physicalStory: 'Broadside arcs leave the bow and stern open. The first sounding shot teaches the lock at low cost.' },
      { id: 'the_broken_rudder', title: 'II · THE BROKEN RUDDER', callout: 'RIP ITS RUDDER',
        enter: { hullAtMost: 0.68, anyDisabled: ['subsystem_drive'], stalledTicksAtLeast: 30 * 60 },
        bark: 'IRON MAW: Rudder to port. Make the wreckage work.',
        disabledBarks: { subsystem_drive: 'IRON MAW: Rudder gone. The guns still know their bearing.' }, doctrine: 'capital_broadside',
        opening: [], pattern: ['keelbreaker', 'port_battery', 'crossing_fire'],
        physicalStory: 'A long nose strike alternates with side guns. Drive destruction cancels the nose strike, not the whole fight.' },
      { id: 'the_last_bearing', title: 'III · THE LAST BEARING', callout: 'THROW THE BALLAST',
        enter: { hullAtMost: 0.30, anyDisabled: ['subsystem_power'], stalledTicksAtLeast: 75 * 60 },
        bark: 'IRON MAW: One bearing left. Make it count.',
        disabledBarks: { subsystem_power: 'IRON MAW: No power. No guns. Only the weight of us.' }, doctrine: 'capital_broadside',
        opening: [], pattern: ['last_port', 'last_starboard', 'keelbreaker'],
        physicalStory: 'Port and starboard fire on separate tells. Each committed shot creates a real unmoored throw window.' },
    ],
    // The beat ids were named from the wrong side and saves hold them: `port_battery` and
    // `last_port` fire to starboard, their opposites to port. The words shown are right.
    beats: [
      beat({ id: 'sounding_shot', title: 'SOUNDING SHOT', cue: 'maw.rangefinder',
        trackTicks: 0, tellTicks: 150, recoverTicks: 180,
        shapes: [sector(STARBOARD, 0.40, 42, 255)], packet: packet({ kinetic: 6 }),
        counter: 'Cross the bow. This weak shot teaches the same lock used by the heavy battery.' }),
      beat({ id: 'port_battery', title: 'STARBOARD BATTERY', cue: 'maw.port',
        shapes: [sector(STARBOARD, 0.62, 42, 285)], packet: packet({ kinetic: 20 }),
        recoverTicks: 300, expose: IRON_MAW_THROW_WINDOW,
        counter: 'Leave the starboard wedge. The drive and power core remain targetable.' }),
      beat({ id: 'starboard_battery', title: 'PORT BATTERY', cue: 'maw.starboard',
        shapes: [sector(PORT, 0.62, 42, 285)], packet: packet({ kinetic: 20 }),
        recoverTicks: 300, expose: IRON_MAW_THROW_WINDOW,
        counter: 'Cross the short edge. Do not try to outrun the battery down its length.' }),
      beat({ id: 'stern_check', title: 'STERN CHECK', cue: 'maw.stern',
        trackTicks: 0, tellTicks: 114, recoverTicks: 180,
        shapes: [sector(Math.PI, 0.40, 38, 190)], packet: packet({ thermal: 14 }),
        counter: 'The stern is a route, not a permanent parking space. Its vent closes the loop.' }),
      beat({ id: 'keelbreaker', title: 'KEELBREAKER', cue: 'maw.keel',
        requires: ['drive'], trackTicks: 36, tellTicks: 156, activeTicks: 30, recoverTicks: 192,
        motion: { forward: 0.72, brake: false },
        shapes: [lane(0, 24, 560, 40, 0, 'target')], packet: packet({ kinetic: 24 }),
        expose: THROW_WINDOW, counter: 'Slip sideways after lock, or disable the drive to cancel the committed strike.' }),
      beat({ id: 'crossing_fire', title: 'CROSSING FIRE', cue: 'maw.crossing',
        tellTicks: 150, recoverTicks: 162,
        shapes: [sector(STARBOARD, 0.46, 48, 300), sector(PORT, 0.46, 48, 300)],
        packet: packet({ kinetic: 22 }), expose: THROW_WINDOW,
        counter: 'Both broadsides, but never a full ring. The bow and stern are honest openings.' }),
      beat({ id: 'last_port', title: 'LAST STARBOARD', cue: 'maw.last_port',
        trackTicks: 0, tellTicks: 108, activeTicks: 30, recoverTicks: 300,
        shapes: [sector(STARBOARD, 0.73, 42, 285)], packet: packet({ kinetic: 24 }),
        expose: IRON_MAW_THROW_WINDOW, counter: 'Commit to the bow gap. A disabled battery stays disabled.' }),
      beat({ id: 'last_starboard', title: 'LAST PORT', cue: 'maw.last_starboard',
        trackTicks: 0, tellTicks: 108, activeTicks: 30, recoverTicks: 300,
        shapes: [sector(PORT, 0.73, 42, 285)], packet: packet({ kinetic: 24 }),
        expose: IRON_MAW_THROW_WINDOW, counter: 'The answering broadside has its own tell. Swing ballast through the following coast.' }),
    ],
  }),
});
