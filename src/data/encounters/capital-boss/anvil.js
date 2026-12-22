import { freezeDeep, hullActor, ballast, sector, lane, ring, packet, beat, score,
  THROW_WINDOW, SUBSYSTEM_ROLES } from './shared.js';

// SWARM-BOSSES-1 — round 25's champion, the authored Anvil fight.
//
// The Anvil is the one Pit boss that is not a flying problem. It sits on the floor of the
// screen-wall room, too heavy to move and too armoured for guns: the damage response in
// src/combat/damage.js reads `data.weaponDamageMult` (stamped by the trick system) so a gun
// burst on it is a fraction of the same burst on a Wasp. The answer is the room — thrown
// rocks, freight and enemies hurt it in proportion to the momentum they arrive with
// (src/systems/swarmBossTricks.js routes that damage). Its beats are all stationary
// emplacements: sectors and a ring, never a committed pass.
export const ANVIL = freezeDeep({
  id: 'capital_boss_anvil',
  shape: { situation: 'set_piece', place: 'arena_ring', twist: 'named', actor: 'the_anvil' },
  placeName: 'Pit screen wall',
  twist: 'Guns barely scratch it. Every loose body in the room is the weapon.',
  subsystemRoles: SUBSYSTEM_ROLES,
  actors: [hullActor({ label: 'THE ANVIL', archetype: 'the_anvil', hull: 1200,
    mass: 2400, radius: 38, speed: 0, doctrine: 'capital_broadside' }),
  ballast('QUARRY ROCKS', 240, 16)],
  plates: [
    { id: 'drive_block', label: 'drive block', anchor: { x: -0.55, z: 0.15 }, radius: 10, mass: 160,
      holdTension: 0.8, covers: 'subsystem_drive', shedOnAct: 0 },
    { id: 'anvil_face', label: 'anvil face', anchor: { x: 0.52, z: -0.1 }, radius: 11, mass: 190,
      holdTension: 0.88, covers: 'subsystem_weapon', shedOnAct: 1 },
  ],
  // D1 death seams (dir.bosses.md C4): it splits at the waist into the face and horn and the
  // base, and four chain lengths whip loose. Masses are the sheet's tonnes used as weights: the
  // fracture rescale spreads the hull's mass over them. The anchors stand far enough apart on
  // the 38 WU hull that on a clear floor every piece seats where it is authored; a body in the
  // way moves it, as with any other break.
  swarmDeath: { pieces: [
    { id: 'face', label: 'face and horn', anchor: { x: 1, z: 0 }, mass: 900, radius: 30, kick: 5, spin: 0.1 },
    { id: 'base', label: 'base', anchor: { x: -1, z: 0 }, mass: 1100, radius: 32, kick: 5, spin: -0.08 },
    { id: 'chain_fore_port', label: 'chain', anchor: { x: 0.36, z: 1.3 }, mass: 30, radius: 7, kick: 40, spin: 1.4 },
    { id: 'chain_fore_starboard', label: 'chain', anchor: { x: 0.36, z: -1.3 }, mass: 30, radius: 7, kick: 40, spin: -1.4 },
    { id: 'chain_aft_port', label: 'chain', anchor: { x: -0.36, z: 1.3 }, mass: 30, radius: 7, kick: 40, spin: -1.4 },
    { id: 'chain_aft_starboard', label: 'chain', anchor: { x: -0.36, z: -1.3 }, mass: 30, radius: 7, kick: 40, spin: 1.4 },
  ] },
  score: score({
    name: 'THE ANVIL', missionDefinitionId: 'capital_boss', identity: 'commitment',
    rangeResponse: { minRange: 360, beatId: 'rivet_sweep' },
    intro: 'THE ANVIL: Come close. I am not going anywhere.',
    lesson: 'Guns are noise. Put the room into it — a thrown body pays by its momentum.',
    lossLesson: 'You fed it bullets. It wanted mass. The rocks were always the answer.',
    victory: 'THE ANVIL: ...fine. The floor is yours.',
    escape: 'THE ANVIL: Roll the room away. I will still be here.',
    budget: { referenceEffectiveDps: 96 / 12.25, gunOnlySeconds: [240, 360],
      mixedArmsSeconds: [70, 120], targetWinnerHullFraction: [0.12, 0.32],
      intendedMaxSingleMistake: 30,
      note: 'Guns are authored at 8 % (the Anvil answer); the mixed-arms bar is thrown mass.' },
    arena: { radius: 470, entryBearing: 0, ballastOffsets: [[-170,-120],[180,90],[60,190]],
      exitHint: 'It never leaves the floor — circle it and work the loose bodies.' },
    wings: [],
    acts: [
      { id: 'the_plate', title: 'I · THE PLATE', callout: 'FIND THE SEAM', enter: { hullAtMost: 1.01 },
        bark: 'THE ANVIL: Plink away. The plate has all day.',
        doctrine: 'capital_broadside', opening: ['plate_volley'],
        pattern: ['plate_volley', 'rivet_sweep', 'plate_volley'],
        physicalStory: 'Stationary plate guns sweep honest arcs. Their blind quarters are the room the thrown bodies live in.' },
      { id: 'the_edge', title: 'II · THE EDGE', callout: 'THROW THE ROOM', enter: { hullAtMost: 0.66 },
        bark: 'THE ANVIL: You moved a rock. Try a bigger one.',
        doctrine: 'capital_broadside', opening: [],
        pattern: ['rivet_sweep', 'bulwark_ring', 'plate_volley'],
        physicalStory: 'The face cracks on the first heavy impact — the ring pulse answers mass with a shove, never a chase.' },
      { id: 'the_weight', title: 'III · THE WEIGHT', callout: 'FEED IT EVERYTHING', enter: { hullAtMost: 0.33 },
        bark: 'THE ANVIL: One more. Put your whole room in it.',
        doctrine: 'capital_broadside', opening: [],
        pattern: ['bulwark_ring', 'last_weight', 'rivet_sweep'],
        physicalStory: 'The last act is a bare core behind broken blocks. The ring is the only thing it can still do; the weight is all yours.' },
    ],
    beats: [
      beat({ id: 'plate_volley', title: 'PLATE VOLLEY', cue: 'maw.rangefinder',
        trackTicks: 0, tellTicks: 138, activeTicks: 22, recoverTicks: 168,
        motion: { forward: 0, brake: true },
        shapes: [sector(0, 0.55, 40, 300)], packet: packet({ kinetic: 14 }),
        counter: 'Leave the plate arc. The Anvil cannot chase — the blind quarter is where the rocks are.' }),
      beat({ id: 'rivet_sweep', title: 'RIVET SWEEP', cue: 'maw.crossing',
        trackTicks: 24, tellTicks: 144, activeTicks: 26, recoverTicks: 180,
        motion: { forward: 0, brake: true },
        shapes: [sector(Math.PI / 2, 0.5, 46, 310), sector(-Math.PI / 2, 0.5, 46, 310)],
        packet: packet({ kinetic: 18 }), expose: THROW_WINDOW,
        counter: 'Both flanks rake, the bow and stern do not. Cross behind the sweep and throw through the recovery.' }),
      beat({ id: 'bulwark_ring', title: 'BULWARK RING', cue: 'maw.keel',
        trackTicks: 0, tellTicks: 150, activeTicks: 24, recoverTicks: 186,
        motion: { forward: 0, brake: true },
        shapes: [ring(74, 310)], packet: packet({ kinetic: 12, thermal: 6 }), expose: THROW_WINDOW,
        counter: 'A full ring with a hollow eye. Sit inside the inner radius or outside the rim — never in the band.' }),
      beat({ id: 'last_weight', title: 'LAST WEIGHT', cue: 'maw.last_port',
        trackTicks: 36, tellTicks: 132, activeTicks: 30, recoverTicks: 204,
        motion: { forward: 0, brake: true },
        shapes: [lane(0, 26, 580, 46, 0, 'target')], packet: packet({ kinetic: 28 }),
        expose: THROW_WINDOW,
        counter: 'The last emplacement commits a lane it cannot steer. Step off and feed the core a building.' }),
    ],
  }),
});
