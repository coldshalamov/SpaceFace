// The Helios Practice Yard — authored placement for the free-throw yard beside the
// starter seam. Pure data: the charted zone, the POI, the crusher and the throwable
// rack all read their geometry from here, and src/systems/practiceYard.js owns the
// spawn / crush / respawn behaviour. One anchor, never a second copy of the numbers.
//
// Site choice: south-east of the starter seam (720,-260) and ~832 WU south-east of
// the opening seat (1400,-520) — a short hop on the corridor a new pilot already
// flies, clear of the seam cluster (rim ~930 WU from centre), the Claim Cracker
// mouth (720,-420), the memorial array and both stations. Sector-local coordinates
// (Helios Prime's origin is (0,0), so local and global agree numerically today;
// the global form is still derived once through the shared converter).

import { sectorLocalToGlobalForSector } from './sectorCoordinates.js';

export const HELIOS_PRACTICE_YARD_SECTOR_ID = 'sector_helios_prime';
export const HELIOS_PRACTICE_YARD_ZONE_ID = 'zone_helios_practice_yard';
export const HELIOS_PRACTICE_YARD_POI_ID = 'poi_helios_practice_yard';

const CENTER_LOCAL = Object.freeze({ x: 1450, z: -1350 });

export const HELIOS_PRACTICE_YARD = Object.freeze({
  id: 'helios_practice_yard',
  name: 'Practice Yard',
  sectorId: HELIOS_PRACTICE_YARD_SECTOR_ID,
  factionId: 'faction_scn',
  zoneId: HELIOS_PRACTICE_YARD_ZONE_ID,
  poiId: HELIOS_PRACTICE_YARD_POI_ID,
  centerLocal: CENTER_LOCAL,
  center: Object.freeze(sectorLocalToGlobalForSector(CENTER_LOCAL, HELIOS_PRACTICE_YARD_SECTOR_ID)),
  radius: 280,
  threat: 0,
  reason: 'Beat your drone times south-east of the starter seam. Try Bank Shot on the west stones '
    + 'or swing a free crate into the east crusher. Nothing here is priced, mined or for sale.',
  // The yard materializes when a pilot is genuinely approaching (scope range), so a
  // deterministic replay that never comes near pays nothing and spawns nothing.
  materializeRadius: 700,
  // The hail reaches farther than the objects do: the opening seat (1400,-520) is
  // ~832 WU from the centre, outside materializeRadius, so a new pilot must hear
  // the directions at the seat before anything spawns.
  hailRadius: 1000,
  // A body fed to the crusher (or lost by violence / drift) is back on the rack
  // this long after it goes.
  respawnDelayS: 4,
  // A released practice body found farther than this from the yard centre is
  // recalled to the rack — the yard is bounded, the sector is not its bin.
  recallRadius: 620,
  crusher: Object.freeze({
    id: 'helios_practice_crusher',
    name: 'Practice Crusher',
    placeId: 'place_crusher_module',
    // East edge of the yard, mouth turned back across the rack so a throw crosses
    // the whole yard. Rot aims +x along the mouth direction (toward the centre).
    posLocal: Object.freeze({ x: 1600, z: -1390 }),
    pos: Object.freeze(sectorLocalToGlobalForSector({ x: 1600, z: -1390 }, HELIOS_PRACTICE_YARD_SECTOR_ID)),
    rot: Math.atan2(40, -150),
    mouthRadius: 34,
    mouthAlong: 18,
    visualRadius: 18,
  }),
  // The rack: west and north-west of centre, 250–350 WU from the crusher mouth —
  // one good swing's throw. Rocks are real asteroid bodies with yieldU 0; crates
  // are payloads with no commodity and no salvage pool, so the cargo collector
  // passes over both: nothing here can enter cargo or the economy.
  throwables: Object.freeze([
    Object.freeze({ slot: 'rock_a', kind: 'rock', name: 'Practice stone', offset: Object.freeze({ x: -170, z: 80 }), radius: 13, mass: 60 }),
    Object.freeze({ slot: 'rock_b', kind: 'rock', name: 'Practice stone', offset: Object.freeze({ x: -200, z: -40 }), radius: 17, mass: 140 }),
    Object.freeze({ slot: 'rock_c', kind: 'rock', name: 'Practice stone', offset: Object.freeze({ x: -130, z: -150 }), radius: 10, mass: 35 }),
    Object.freeze({ slot: 'crate_a', kind: 'crate', name: 'Practice crate', offset: Object.freeze({ x: -70, z: 160 }), radius: 11, mass: 45 }),
    Object.freeze({ slot: 'crate_b', kind: 'crate', name: 'Practice crate', offset: Object.freeze({ x: 20, z: 180 }), radius: 11, mass: 80 }),
  ]),
  board: Object.freeze({ offset: Object.freeze({ x: -40, z: -210 }), readRadius: 75 }),
  // The south, west and north loops leave the centre open for the pilot
  // and keep the east intake out of the throw at every point of a lap.
  orbitRadius: 55,
  droneRadius: 9,
  drills: Object.freeze([
    Object.freeze({ id: 'slow', name: 'Slow course', speed: 18, offset: Object.freeze({ x: 56, z: -146 }) }),
    Object.freeze({ id: 'medium', name: 'Medium course', speed: 32, offset: Object.freeze({ x: -99, z: -5 }) }),
    Object.freeze({ id: 'fast', name: 'Fast course', speed: 48, offset: Object.freeze({ x: 109, z: 108 }) }),
  ]),
  // Same three drones, no course timer. Offsets leave the crusher and rack clear.
  trials: Object.freeze({
    punt: { offsets: [[-85, -60], [-12, -60], [61, -60]],
      cue: 'Knockback lane. Hit the lead drone into the other two. No motors, no prizes.' },
    // Three short east-west banks. Even the 240 WU Mirrorjaw can fly both
    // legs from the gap without relying on extra flight after a bounce.
    bank: { offsets: [[-72, 80], [-102, -40], [-32, -150]],
      cue: 'Bank Shot. Slip between a west rack stone and its drone. Shoot straight west to hit the drone behind you.' },
    pierce: { offsets: [[55, -70], [55, 0], [55, 70]],
      cue: 'Piercing Core. Line up north to south and put a bolt through the row.' },
    volley: { offsets: [[61, -35], [61, 0], [61, 35]],
      cue: 'Fire down the middle. Watch how many hulls one trigger pull catches.' },
    throw: { offsets: [[66, -98], [66, 0], [66, 98]],
      cue: 'Grab a stone from the west rack. Put it through the east line.' },
  }),
  drillTargets: 3,
  hail: Object.freeze({
    sender: 'Helios Yard Control',
    text: 'Helios Yard Control: practice yard on your scope, south-east of the starter '
      + 'seam — free stones and crates, crusher included. Nothing to buy, nothing to lose.',
  }),
  arrivalLine: 'Practice Yard — shoot or throw at the drones. Three of a speed completes a drill. Fly close to the records board to read your best.',
  crushedLine: 'Crusher took it. Fresh stones on the rack in a moment.',
});

/** Crusher mouth centre in global coordinates: where a thrown body gets eaten. */
export function practiceYardMouthCenter(yard = HELIOS_PRACTICE_YARD) {
  const c = yard.crusher;
  return Object.freeze({
    x: c.pos.x + Math.cos(c.rot) * c.mouthAlong,
    z: c.pos.z + Math.sin(c.rot) * c.mouthAlong,
  });
}

/** A throwable slot's home position in global coordinates. */
export function practiceYardSlotPos(slotDef, yard = HELIOS_PRACTICE_YARD) {
  return Object.freeze({
    x: yard.center.x + slotDef.offset.x,
    z: yard.center.z + slotDef.offset.z,
  });
}
