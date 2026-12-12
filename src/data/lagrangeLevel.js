// Lagrange Rift — a calm launch between a collapsed core and a burning planet shelf.
//
// Coordinates are room-local; the runtime anchor is added once per run by `spaceLevelFor`
// (src/data/swarmSpaceLevels.js). The split ship-breaker hull gives the pilot two crossings,
// calm ore to throw, and a far-side forge reached by riding around the core.
//
// Frame: +x east, +z south (screen up under the chase camera). The room is open space:
// floorGravity false, omitDeck true. The singularity sits west, the burning planetoid shelf
// east/south, and the split ship-breaker spine crosses the zero-g equilibrium ridge.

import { solidsForSetpiece } from './spaceSetpieceCatalog.js';
import { spaceRimSetpieces } from './swarmSpaceLevels.js';

export const LAGRANGE_LEVEL_ID = 'lagrange_crucible';
export const LAGRANGE_HALF_X = 2200;
export const LAGRANGE_HALF_Z = 1600;
export const LAGRANGE_START = Object.freeze({ x: 80, z: 220 });
export const LAGRANGE_CORE = Object.freeze({ x: -1050, z: 0 });
export const LAGRANGE_FORGE = Object.freeze({ x: -1720, z: 0 });
// Keep the visible shelf 60 WU below flight, including where the planet meets the east lane.
export const LAGRANGE_PLANET = Object.freeze({
  x: 2150, z: 180, radius: 980, centerY: -1040, planetType: 'scorched', seed: 1,
  innerRadius: 960, innerSoft: 220, fieldRadius: 1950, strength: 135,
});

/** The arena's mid-round shops, offsets from the room anchor (A01-04 shape). */
export const LAGRANGE_FLOOR_PLAN = Object.freeze({
  repair: Object.freeze({ id: 'crucible-repair-rack', dx: -280, dz: 240 }),
  wallGuns: Object.freeze([
    Object.freeze({ id: 'crucible-gun-south', defId: 'wpn_pulse_laser_m', dx: 80, dz: 520, wave: 2 }),
    Object.freeze({ id: 'crucible-gun-north', defId: 'wpn_railgun_m', dx: 110, dz: -540, wave: 3 }),
  ]),
  crateSpots: Object.freeze([
    Object.freeze({ dx: 210, dz: -40 }),
    Object.freeze({ dx: -150, dz: -300 }),
    Object.freeze({ dx: 40, dz: 120 }),
  ]),
  forge: Object.freeze({ id: 'crucible-forge', dx: LAGRANGE_FORGE.x, dz: LAGRANGE_FORGE.z }),
  taps: Object.freeze([
    Object.freeze({ id: 'crucible-tap-west', dx: -110, dz: -140 }),
    Object.freeze({ id: 'crucible-tap-east', dx: 310, dz: 120 }),
  ]),
});

const SPINE_YAW = Math.PI / 2;
// A fit of 420 alone leaves only 420 WU between the specified keel centres. The shared
// renderer's uniform height cap keeps fit/yaw/centres as authored, while shortening BOTH
// model and collider to 350.47 WU: the two crossings are then 489.53 WU wide.
const KEEL_MAX_HEIGHT = 60;

// The Sedna mesh is concave. Fit the native plates to cross-sections of its deck silhouette;
// the catalogue's full footprint is still useful for conservative spawn and route clearance.
const RIM_ARC_CENTRE_X = (1 - 0.601) / 2;
const RIM_ARC_REFERENCE = Math.hypot((1 + 0.601) / 2, 1);
// Local Z, half depth, and inner/outer X. Mirror each section away from the centre.
const RIM_ARC_SECTIONS = [
  [0, 0.22, 0.43, 1],
  [0.35, 0.135, 0.16, 0.96],
  [0.58, 0.1, -0.4, 0.84],
  [0.79, 0.12, -0.5, 0.66],
  [0.953, 0.047, -0.26, 0.26],
];
const RIM_ARC_PROXY = {
  schemaVersion: 1,
  id: 'lagrange:rim-arc',
  referenceRadius: 'radius',
  flags: { collides: true, renderable: false, targetable: false, radarVisible: false },
  primitives: RIM_ARC_SECTIONS.flatMap(([z, hz, minX, maxX]) => (z ? [-z, z] : [0]).map(offset => ({
    kind: 'obb',
    x: ((minX + maxX) / 2 - RIM_ARC_CENTRE_X) / RIM_ARC_REFERENCE,
    z: offset / RIM_ARC_REFERENCE,
    hx: (maxX - minX) / (2 * RIM_ARC_REFERENCE),
    hz: hz / RIM_ARC_REFERENCE,
    angleDeg: 0,
  }))),
};

function roomSetpieces() {
  return [
    solidsForSetpiece({
      id: 'place_ceres_second_measure_keel', instance: 'keel-north', x: -320, z: -840, yaw: SPINE_YAW, fit: 420,
      maxHeight: KEEL_MAX_HEIGHT,
      solidMode: 'solid', extra: { spaceStructure: 'keel-spine' },
    }),
    solidsForSetpiece({
      id: 'place_ceres_second_measure_keel', instance: 'keel-centre', x: -320, z: 0, yaw: SPINE_YAW, fit: 420,
      maxHeight: KEEL_MAX_HEIGHT,
      solidMode: 'solid', extra: { spaceStructure: 'keel-spine' },
    }),
    solidsForSetpiece({
      id: 'place_ceres_second_measure_keel', instance: 'keel-south', x: -320, z: 840, yaw: SPINE_YAW, fit: 420,
      maxHeight: KEEL_MAX_HEIGHT,
      solidMode: 'solid', extra: { spaceStructure: 'keel-spine' },
    }),
    solidsForSetpiece({
      id: 'place_ceres_second_measure_long_plate', instance: 'plate-north', x: -560, z: -840, yaw: 0, fit: 360,
      solidMode: 'solid', extra: { spaceStructure: 'drydock-plate' },
    }),
    solidsForSetpiece({
      id: 'place_ceres_second_measure_long_plate', instance: 'plate-south', x: -560, z: 840, yaw: 0, fit: 360,
      solidMode: 'solid', extra: { spaceStructure: 'drydock-plate' },
    }),
    solidsForSetpiece({
      id: 'place_ceres_second_measure_crossbeam', instance: 'spine-crossbeam', x: 360, z: -420, yaw: SPINE_YAW, fit: 360,
      solidMode: 'solid', extra: { spaceStructure: 'crossbeam' },
    }),
    solidsForSetpiece({
      id: 'place_sensor_mast', instance: 'spine-sensor', x: 420, z: -600, yaw: 0, fit: 96,
      solidMode: 'solid', extra: { spaceStructure: 'mast' },
    }),
    // Turn the radiator's warm slats into a landmark beside the south ore approach.
    // The fitted footprint stays outside the launch pocket and the cove's chevron trail.
    solidsForSetpiece({
      id: 'place_radiator_bank', instance: 'spine-radiator', x: 300, z: 360, yaw: 1.13, fit: 150,
      solidMode: 'solid', extra: { spaceStructure: 'radiator' },
    }),
    solidsForSetpiece({
      id: 'place_sedna_ringworld_arc', instance: 'jaw-north', x: -1050, z: -760, yaw: 0.35, fit: 540,
      solidMode: 'solid', extra: { spaceStructure: 'containment-jaw' },
    }),
    solidsForSetpiece({
      id: 'place_sedna_ringworld_arc', instance: 'jaw-south', x: -1050, z: 760, yaw: Math.PI - 0.35, fit: 540,
      solidMode: 'solid', extra: { spaceStructure: 'containment-jaw' },
    }),
    // The moored pier sits beside the forge's approach, leaving its shop 75 WU clear.
    solidsForSetpiece({
      id: 'place_drill_platform_cold', instance: 'vault-pier', x: -1720, z: -160, yaw: 0, fit: 170,
      solidMode: 'solid', extra: { spaceStructure: 'vault-pier' },
    }),
  ];
}

function debrisPockets() {
  return [
    { id: 'crucible-cove-north', x: 140, z: -760, radius: 160, count: 6, material: 'rock' },
    { id: 'crucible-cove-south', x: 140, z: 760, radius: 160, count: 6, material: 'rock' },
    {
      id: 'crucible-cove-start', x: 100, z: 420, radius: 140, count: 6, material: 'rock',
      spots: [
        { dx: -110, dz: -15, radius: 11 },
        { dx: -42, dz: 11, radius: 12 },
        { dx: 29, dz: -7, radius: 11 },
        { dx: 78, dz: 43, radius: 12 },
        { dx: -74, dz: 71, radius: 19, material: 'debris' },
        { dx: 5, dz: 58, radius: 18, material: 'debris' },
      ],
    },
  ];
}

function gates() {
  return [
    { id: 'crucible-gate-north', gate: 'front', pos: { x: 0, z: -1540 }, dir: { x: 0, z: 1 }, runwayWu: 300 },
    { id: 'crucible-gate-north-east', gate: 'ne', pos: { x: 900, z: -1540 }, dir: { x: -0.15, z: 0.99 }, runwayWu: 300 },
    { id: 'crucible-gate-south', gate: 'rear', pos: { x: 0, z: 1540 }, dir: { x: 0, z: -1 }, runwayWu: 300 },
    { id: 'crucible-gate-west', gate: 'diagonal_a', pos: { x: -2140, z: 0 }, dir: { x: 1, z: 0 }, runwayWu: 300 },
  ];
}

function landmarks() {
  return [
    { id: 'lagrange-core', kind: 'singularity', x: LAGRANGE_CORE.x, z: LAGRANGE_CORE.z, radius: 380 },
    { id: 'lagrange-spine', kind: 'spine', x: -320, z: 0, radius: 480 },
    { id: 'lagrange-vault', kind: 'forge', x: LAGRANGE_FORGE.x, z: LAGRANGE_FORGE.z, radius: 240 },
    { id: 'lagrange-shelf', kind: 'planet', x: 1170, z: 180, radius: 220 },
  ];
}

/** Cross the actual gaps beside the hull that obstructs the direct line, never through it. */
function spineCrossings(setpieces) {
  return setpieces
    .filter((piece) => piece.toys[0].spaceStructure === 'keel-spine'
      || piece.toys[0].spaceStructure === 'drydock-plate')
    .map((piece) => {
      const toy = piece.toys[0];
      const z = toy.pos.z <= 0 ? -420 : 420;
      return {
        id: `${toy.id}-crossing`,
        a: { x: -740, z },
        b: { x: -140, z },
        halfWidth: 240,
        box: { x: toy.pos.x, z: toy.pos.z, ...toy.levelBox },
      };
    });
}

/**
 * Build the local-space plan. `at` is ignored here; `spaceLevelFor` translates every absolute
 * point once. Keeping the authored numbers local makes the level readable and render-safe.
 */
export function LAGRANGE_SPACE_LEVEL({ at = { x: 0, z: 0 } } = {}) {
  void at;
  const jumpGates = gates();
  const setpieces = [
    ...roomSetpieces(),
    ...spaceRimSetpieces({
      halfX: 2150, halfZ: 1580, slots: 22, fit: 540,
      setpieceId: 'place_sedna_ringworld_arc', instancePrefix: 'crucible-rim', gates: jumpGates,
      collisionProxyManifest: RIM_ARC_PROXY,
    }),
  ];
  const pockets = debrisPockets();
  const solids = setpieces.flatMap((piece) => piece.toys);
  return {
    id: LAGRANGE_LEVEL_ID,
    label: 'Lagrange Rift',
    seed: 1,
    halfX: LAGRANGE_HALF_X,
    halfZ: LAGRANGE_HALF_Z,
    floorGravity: false,
    omitDeck: true,
    start: LAGRANGE_START,
    startZone: 'vacuum',
    startFieldFree: true,
    setpieces,
    solids,
    gates: jumpGates,
    debrisPockets: pockets,
    maxDebris: 14,
    landmarks: landmarks(),
    lanePairs: [
      { id: 'crucible-lane-north', a: { x: -530, z: -420 }, b: { x: -40, z: -420 }, clearanceWu: 210 },
      { id: 'crucible-lane-south', a: { x: -530, z: 420 }, b: { x: -40, z: 420 }, clearanceWu: 210 },
    ],
    corridors: spineCrossings(setpieces),
    floorPlan: LAGRANGE_FLOOR_PLAN,
    law: 'pull',
    bossRole: { id: 'tidal_engine', hullId: 'dreadnought_boss', role: 'elite', law: LAGRANGE_LEVEL_ID },
    ambient: {
      core: {
        kind: 'well', center: LAGRANGE_CORE, radius: 1050, strength: 185,
        falloff: 1.15, innerThroat: { radius: 95, strength: 780 },
      },
      planet: {
        kind: 'well', center: LAGRANGE_PLANET, innerRadius: LAGRANGE_PLANET.innerRadius,
        innerSoft: LAGRANGE_PLANET.innerSoft, radius: LAGRANGE_PLANET.fieldRadius,
        strength: LAGRANGE_PLANET.strength, falloff: 1.2,
      },
      reentryLipX: 1170,
    },
    planet: LAGRANGE_PLANET,
    vortex: { x: LAGRANGE_CORE.x, z: LAGRANGE_CORE.z, radius: 380, shardTiers: 3, accentHex: 0x6ad4ff },
    plume: null,
    forge: LAGRANGE_FORGE,
    lights: [
      { id: 'core', color: 0x6ad4ff, x: LAGRANGE_CORE.x, z: LAGRANGE_CORE.z, y: 150, intensity: 22000, range: 820 },
      { id: 'spine', color: 0x9bc8ff, x: -320, z: 0, y: 90, intensity: 16000, range: 620 },
      { id: 'shelf', color: 0xff7b38, x: 1400, z: 280, y: 70, intensity: 18000, range: 700 },
      { id: 'forge', color: 0xffb84d, x: LAGRANGE_FORGE.x, z: LAGRANGE_FORGE.z, y: 60, intensity: 14000, range: 420 },
    ],
    stage: { omitDeck: true, kind: 'lagrange' },
    /** Loose matter may only rest where both authored fields contribute nothing. */
    fieldSpot(x, z, radius = 0) {
      const margin = Number.isFinite(radius) ? Math.max(0, radius) : 0;
      const coreD = Math.hypot(x - LAGRANGE_CORE.x, z - LAGRANGE_CORE.z);
      if (coreD <= 1050 + margin) return false;
      const planetD = Math.hypot(x - LAGRANGE_PLANET.x, z - LAGRANGE_PLANET.z);
      // Exclude the planet body AND its outer field, including the south cove's eastern
      // fringe. Every admitted boulder, not just each cove centre, starts at zero pull.
      if (planetD <= LAGRANGE_PLANET.fieldRadius + margin) return false;
      return true;
    },
  };
}
