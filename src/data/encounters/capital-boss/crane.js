import { YARD_RATS } from './yardmaster.js';
import { freezeDeep, hullActor, ballast, sector, lane, ring, packet, beat, score,
  THROW_WINDOW, SUBSYSTEM_ROLES } from './shared.js';

// SWARM-BOSSES-1 — round 20's champion, the authored Yardmaster crane.
//
// The Pit's Yardmaster is not the Ashfall magnet-ball (capital_boss_yardmaster, a WARDEN
// colossus): this is the freight gantry. It sits on its rail over the Foundry lane, and while
// it lives it owns the lane's direction — the course's own reversal lever
// (src/systems/swarmCourseTwists.js -> freight:reverseRequested) is its hand. It does not fly:
// every beat is a stationary gantry sweep, and the derail answer is physical. A container (or
// a cut-loose box) arriving at YARDMASTER_CONTAINER_SPEED_WU_S staggers it for three seconds
// and opens the core — the trick system owns that stamp and the damage response.
export const YARDMASTER_CRANE = freezeDeep({
  id: 'capital_boss_crane',
  shape: { situation: 'set_piece', place: 'arena_ring', twist: 'named', actor: 'yardmaster' },
  placeName: 'Pit freight gantry',
  twist: 'The crane owns the lanes. It cannot survive its own freight, arriving at speed.',
  subsystemRoles: SUBSYSTEM_ROLES,
  actors: [hullActor({ label: 'THE YARDMASTER', archetype: 'yardmaster', hull: 900,
    mass: 680, radius: 40, speed: 0, doctrine: 'capital_broadside' }),
  ballast('GANTRY BALLAST', 200, 14)],
  plates: [
    { id: 'rail_clamp', label: 'rail clamp', anchor: { x: -0.6, z: 0 }, radius: 9, mass: 110,
      holdTension: 0.72, covers: 'subsystem_drive', shedOnAct: 0 },
    { id: 'hoist_plate', label: 'hoist plate', anchor: { x: 0.5, z: 0 }, radius: 10, mass: 120,
      holdTension: 0.82, covers: 'subsystem_weapon', shedOnAct: 1 },
  ],
  score: score({
    name: 'THE YARDMASTER', missionDefinitionId: 'capital_boss', identity: 'commitment',
    rangeResponse: { minRange: 340, beatId: 'lane_sweep' },
    intro: 'YARDMASTER: [gantry horn] — every box on this lane is mine. Mind the schedule.',
    lesson: 'The crane cannot leave its rail. A container at speed takes it off anyway.',
    lossLesson: 'You crossed the lane on the crane\'s schedule. The freight does not stop for you.',
    victory: 'YARDMASTER: [horn dies] — the gantry is quiet. The lane is yours.',
    escape: 'YARDMASTER: [gantry horn] — the freight keeps running. So do I.',
    budget: { referenceEffectiveDps: 96 / 12.25, gunOnlySeconds: [110, 150],
      mixedArmsSeconds: [55, 95], targetWinnerHullFraction: [0.12, 0.34],
      intendedMaxSingleMistake: 28,
      note: 'The trick is the lane and the derail; the bar is the crane, the boxes are the answer.' },
    arena: { radius: 460, entryBearing: 0, ballastOffsets: [[-150,-110],[160,80],[0,190]],
      exitHint: 'The rail is the crane\'s whole world — a container at speed is the way off it.' },
    wings: [{ ...YARD_RATS, bark: 'YARDMASTER: Yard Rats, clear my track.' }],
    acts: [
      { id: 'the_schedule', title: 'I · THE SCHEDULE', callout: 'READ THE LANE', enter: { hullAtMost: 1.01 },
        bark: 'YARDMASTER: [horn] — the first string is already moving.',
        doctrine: 'capital_broadside', opening: ['container_volley'],
        pattern: ['container_volley', 'lane_sweep', 'container_volley'],
        physicalStory: 'The gantry sweeps the floor on the lane\'s clock. The freight is the clock; the crane telegraphs every swing.' },
      { id: 'the_reverse', title: 'II · THE REVERSE', callout: 'TURN THE LANE ON IT', enter: { hullAtMost: 0.66 },
        bark: 'YARDMASTER: [scrape] — the lane runs backwards now. Try to keep up.',
        doctrine: 'capital_broadside', opening: [],
        pattern: ['lane_sweep', 'crane_hammer', 'container_volley'],
        physicalStory: 'The lane has already turned twice. A heavy box thrown across the new bearing is the only thing the rail cannot dodge.' },
      { id: 'the_last_string', title: 'III · THE LAST STRING', callout: 'CUT IT LOOSE', enter: { hullAtMost: 0.33 },
        bark: 'YARDMASTER: [bare motor] — one string left. Make it count.',
        doctrine: 'capital_broadside', opening: [],
        pattern: ['counterweight', 'crane_hammer', 'lane_sweep'],
        physicalStory: 'The bare gantry swings its counterweight in a ring while the hammer commits a lane. The core is open to every box on the floor.' },
    ],
    beats: [
      beat({ id: 'container_volley', title: 'CONTAINER VOLLEY', cue: 'maw.rangefinder',
        trackTicks: 0, tellTicks: 138, activeTicks: 24, recoverTicks: 170,
        motion: { forward: 0, brake: true },
        shapes: [sector(0, 0.5, 40, 310)], packet: packet({ kinetic: 15 }),
        counter: 'The hoist only throws where the gantry faces. Cross the short edge before the lock.' }),
      beat({ id: 'lane_sweep', title: 'LANE SWEEP', cue: 'maw.crossing',
        trackTicks: 0, tellTicks: 150, activeTicks: 28, recoverTicks: 180,
        motion: { forward: 0, brake: true },
        shapes: [lane(0, 0, 620, 44, 0, 'hull'), lane(Math.PI, 0, 620, 44, 0, 'hull')],
        packet: packet({ kinetic: 20 }), expose: THROW_WINDOW,
        counter: 'The gantry drags a full lane through the floor. Step off the line; the coast is the throw window.' }),
      beat({ id: 'crane_hammer', title: 'CRANE HAMMER', cue: 'maw.keel',
        trackTicks: 40, tellTicks: 144, activeTicks: 30, recoverTicks: 204,
        motion: { forward: 0, brake: true },
        shapes: [lane(0, 24, 580, 42, 0, 'target')], packet: packet({ kinetic: 26 }),
        expose: THROW_WINDOW,
        counter: 'The hammer commits a bearing it cannot steer. Slip the lane and put a box through the open core.' }),
      beat({ id: 'counterweight', title: 'COUNTERWEIGHT', cue: 'maw.stern',
        trackTicks: 0, tellTicks: 150, activeTicks: 26, recoverTicks: 190,
        motion: { forward: 0, brake: true },
        shapes: [ring(78, 300)], packet: packet({ kinetic: 14, thermal: 4 }), expose: THROW_WINDOW,
        counter: 'The bare gantry swings its weight in a ring. The eye and the far rim are both safe; the band is not.' }),
    ],
  }),
});
