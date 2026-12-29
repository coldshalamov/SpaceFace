// Cryo Graveyard — three warm wrecks in a still, zero-g glacial graveyard.
//
// Three heated capital-ship hulks, three straight deep-freeze channels, and a ruptured reactor
// plume. Geometry, thermal regions and shop positions stay local to the fixed room anchor;
// spaceLevelFor translates the level and cryoDriftArena applies its thermal law.

import { solidsForSetpiece } from './spaceSetpieceCatalog.js';
import { spaceRimSetpieces } from './swarmSpaceLevels.js';

export const CRYO_LEVEL_ID = 'cryo_drift';
export const CRYO_HALF_X = 2100;
export const CRYO_HALF_Z = 1600;
export const CRYO_START = Object.freeze({ x: -820, z: 520 });

export const CRYO_ISLANDS = Object.freeze({
  cathedral: Object.freeze({ x: 0, z: -940, warmRadius: 340 }),
  liner: Object.freeze({ x: -1120, z: 760, warmRadius: 420 }),
  reactor: Object.freeze({ x: 1020, z: 640, warmRadius: 330 }),
});

export const CRYO_PLUME = Object.freeze({
  from: Object.freeze({ x: 860, z: 520 }),
  to: Object.freeze({ x: 520, z: 240 }),
  width: 150,
  accentHex: 0xff7b38,
});

export const CRYO_CHANNELS = Object.freeze([
  Object.freeze({ id: 'cryo-channel-west', x: -680, z: 0, halfX: 325, halfZ: 900,
    dir: Object.freeze({ x: 0, z: 1 }) }),
  Object.freeze({ id: 'cryo-channel-centre', x: 0, z: 0, halfX: 325, halfZ: 900,
    dir: Object.freeze({ x: 0, z: 1 }) }),
  Object.freeze({ id: 'cryo-channel-east', x: 680, z: 0, halfX: 325, halfZ: 900,
    dir: Object.freeze({ x: 0, z: 1 }) }),
]);

// Both docks sit on warm outer lips, clear of the full measured wreck hulls.
export const CRYO_PROP_DOCKS = Object.freeze({
  coolant: Object.freeze({ x: -810, z: 800 }),
  heat: Object.freeze({ x: -900, z: 420 }),
});

export const CRYO_FLOOR_PLAN = Object.freeze({
  repair: Object.freeze({ id: 'cryo-repair-rack', dx: 0, dz: -320 }),
  wallGuns: Object.freeze([
    Object.freeze({ id: 'cryo-gun-shard', defId: 'wpn_inertial_shunt_s', dx: -700, dz: 260, wave: 2 }),
    Object.freeze({ id: 'cryo-gun-beam', defId: 'wpn_beam_laser_m', dx: 760, dz: 360, wave: 3 }),
  ]),
  crateSpots: Object.freeze([
    Object.freeze({ dx: 0, dz: 80 }),
    Object.freeze({ dx: -520, dz: 250 }),
    Object.freeze({ dx: 520, dz: 250 }),
  ]),
  forge: Object.freeze({ id: 'cryo-forge', dx: 0, dz: -940 }),
  taps: Object.freeze([
    Object.freeze({ id: 'cryo-tap-west', dx: -620, dz: 300 }),
    Object.freeze({ id: 'cryo-tap-east', dx: 620, dz: 300 }),
  ]),
});

function islandSolids() {
  // Align the liner with the warm lip. Its full 340 WU model and collider leave the start
  // over 140 WU clear; shrinking its collision disc would lie about the drawn wreck.
  return [
    solidsForSetpiece({
      id: 'place_landmark_wreck_cathedral', x: 0, z: -940, yaw: 0, fit: 520,
      solidMode: 'corridor', corridorWidth: 220, extra: { spaceStructure: 'cathedral', warmRadius: 340 },
    }),
    solidsForSetpiece({
      id: 'place_aftermath_wreck_liner_bow_authored_down', x: -1120, z: 760, yaw: 0, fit: 340,
      solidMode: 'disc', extra: { spaceStructure: 'liner-bow', warmRadius: 420 },
    }),
    solidsForSetpiece({
      // The detached stern leaves a flyable breach on the warm side of the ice shelf.
      id: 'place_dead_hulk', x: -1550, z: 845, yaw: 0.18, fit: 260,
      solidMode: 'disc', extra: { spaceStructure: 'liner-hulk', warmRadius: 420 },
    }),
    solidsForSetpiece({
      id: 'place_worklight_tower', x: -920, z: 1000, yaw: 0, fit: 76,
      solidMode: 'disc', extra: { spaceStructure: 'liner-light', warmRadius: 420 },
    }),
    // Follow the warm approach lights straight through the split reactor.
    // Three overlapping hulls used to block this line. The 180 WU passage
    // gives full helm for a turn toward the plume or an escape between the
    // freighter and the detached radiator toward the southern launch posts.
    solidsForSetpiece({
      id: 'place_io_reach_wreck', x: 1095, z: 350, yaw: -0.3, fit: 300,
      solidMode: 'disc', extra: { spaceStructure: 'reactor-wreck', warmRadius: 330 },
    }),
    solidsForSetpiece({
      id: 'place_quiessence_freighter_c', x: 1080, z: 940, yaw: 0.2, fit: 300,
      solidMode: 'disc', extra: { spaceStructure: 'reactor-hulk', warmRadius: 330 },
    }),
    solidsForSetpiece({
      id: 'place_radiator_bank', x: 660, z: 905, yaw: Math.PI / 2, fit: 150,
      solidMode: 'disc', extra: { spaceStructure: 'reactor-radiator', warmRadius: 330 },
    }),
  ];
}

function corridorWalls() {
  // The long plate's long axis is local Z. Turning it east-west puts its measured width
  // across the passage; seat each inner face exactly 110 WU from the corridor centreline.
  return [-1, 1].map((side) => {
    const piece = solidsForSetpiece({
      id: 'place_ceres_second_measure_long_plate', instance: `cryo-cathedral-plate-${side < 0 ? 'north' : 'south'}`,
      x: 0, z: 0, yaw: Math.PI / 2, fit: 240, solidMode: 'solid',
      extra: { spaceStructure: 'cathedral-wall', corridorSide: side },
    });
    // Use the helper's dimensions rather than guessing the authored asset's aspect ratio.
    return solidsForSetpiece({
      id: piece.id, instance: `cryo-cathedral-plate-${side < 0 ? 'north' : 'south'}`,
      x: 0, z: CRYO_ISLANDS.cathedral.z + side * (110 + piece.footprint.hx),
      yaw: Math.PI / 2, fit: 240, solidMode: 'solid',
      extra: { spaceStructure: 'cathedral-wall', corridorSide: side },
    });
  });
}

function debrisPockets() {
  return [
    {
      id: 'cryo-pocket-start', x: -640, z: 360, radius: 130, count: 7, pull: 0, material: 'cryo',
      spots: [
        { dx: -50, dz: -65, radius: 11 }, { dx: 5, dz: -85, radius: 11 },
        { dx: 60, dz: -65, radius: 11 }, { dx: -25, dz: -15, radius: 11 },
        { dx: 30, dz: -15, radius: 11 }, { dx: 85, dz: -15, radius: 11 },
        { dx: 50, dz: 40, radius: 16, material: 'debris' },
      ],
    },
    { id: 'cryo-lip-se', x: 680, z: 420, radius: 150, count: 4, pull: 0, material: 'cryo' },
    { id: 'cryo-lip-n', x: 0, z: -600, radius: 150, count: 4, pull: 0, material: 'cryo' },
  ];
}

function gates() {
  return [
    { id: 'cryo-gate-north', gate: 'front', pos: { x: 0, z: -1540 }, dir: { x: 0, z: 1 }, runwayWu: 300 },
    { id: 'cryo-gate-south', gate: 'rear', pos: { x: 0, z: 1540 }, dir: { x: 0, z: -1 }, runwayWu: 300 },
    { id: 'cryo-gate-west', gate: 'diagonal_a', pos: { x: -2040, z: 0 }, dir: { x: 1, z: 0 }, runwayWu: 300 },
    { id: 'cryo-gate-east', gate: 'diagonal_b', pos: { x: 2040, z: 0 }, dir: { x: -1, z: 0 }, runwayWu: 300 },
  ];
}

function landmarks() {
  return [
    { id: 'cryo-cathedral', kind: 'cathedral', x: 0, z: -940, radius: 340 },
    { id: 'cryo-liner', kind: 'liner', x: -1120, z: 760, radius: 420 },
    { id: 'cryo-reactor', kind: 'reactor', x: 1020, z: 640, radius: 330 },
    { id: 'cryo-plume', kind: 'plume', x: 700, z: 380, radius: 210 },
  ];
}

function warmZoneAt(x, z) {
  for (const island of Object.values(CRYO_ISLANDS)) {
    if (Math.hypot(x - island.x, z - island.z) <= island.warmRadius) return true;
  }
  return false;
}

/** Room-local thermal geometry, shared by the level and the live Cryo law. */
export function cryoLevelZoneAt(x, z) {
  if (warmZoneAt(x, z)) return 'insulated';
  if (plumeZoneAt(x, z)) return 'hot';
  // Every channel and the open space between them are cold. Channels name the straight
  // bowling lanes; there are no hidden hot quadrants or phase-rotated boundaries.
  return 'cold';
}

function plumeZoneAt(x, z) {
  const ax = CRYO_PLUME.from.x;
  const az = CRYO_PLUME.from.z;
  const bx = CRYO_PLUME.to.x;
  const bz = CRYO_PLUME.to.z;
  const vx = bx - ax;
  const vz = bz - az;
  const len2 = vx * vx + vz * vz;
  const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / len2)) : 0;
  return Math.hypot(x - (ax + vx * t), z - (az + vz * t)) <= CRYO_PLUME.width / 2;
}

export function CRYO_SPACE_LEVEL({ at = { x: 0, z: 0 } } = {}) {
  void at;
  const islands = islandSolids();
  const jumpGates = gates();
  const rimArgs = { halfX: 2100, halfZ: 1580, slots: 39, instancePrefix: 'cryo-rim', gates: jumpGates };
  const slotOf = piece => Number(piece.toys[0].id.match(/cryo-rim-(\d+)/)[1]);
  const rim = [
    ...spaceRimSetpieces({ ...rimArgs, fit: 300, setpieceId: 'place_rock_ice_monolith' })
      .filter(piece => slotOf(piece) % 2 === 0),
    ...spaceRimSetpieces({ ...rimArgs, fit: 260, setpieceId: 'place_dead_hulk' })
      .filter(piece => slotOf(piece) % 2 === 1)
      .map(piece => {
        // The hulk's long axis is local X; the shared helper aligns a local Z axis.
        const yaw = piece.prop.yaw + Math.PI / 2;
        return solidsForSetpiece({
          id: piece.id, instance: `cryo-rim-${slotOf(piece)}`,
          x: piece.prop.x, z: piece.prop.z, yaw, fit: 260,
          extra: { spaceStructure: 'rim', normal: { x: Math.sin(yaw), z: Math.cos(yaw) } },
        });
      }),
  ];
  const setpieces = [...islands, ...corridorWalls(), ...rim];
  const solids = setpieces.flatMap((piece) => piece.toys);
  const pockets = debrisPockets();
  const laneList = CRYO_CHANNELS;
  return {
    id: CRYO_LEVEL_ID,
    label: 'Cryo Graveyard',
    halfX: CRYO_HALF_X,
    halfZ: CRYO_HALF_Z,
    floorGravity: false,
    omitDeck: true,
    seed: 2,
    start: CRYO_START,
    startZone: 'insulated',
    startFieldFree: true,
    setpieces,
    solids,
    gates: jumpGates,
    debrisPockets: pockets,
    maxDebris: 14,
    landmarks: landmarks(),
    lanePairs: [
      { id: 'cryo-lane-crossing', a: { x: -500, z: -200 }, b: { x: 500, z: -200 }, clearanceWu: 350 },
      { id: 'cryo-lane-centre', a: { x: 0, z: -350 }, b: { x: 0, z: 1400 } },
    ],
    corridors: [
      {
        id: 'cathedral-corridor',
        a: { x: -300, z: -940 },
        b: { x: 300, z: -940 },
        halfWidth: 110,
      },
    ],
    floorPlan: CRYO_FLOOR_PLAN,
    law: 'freeze',
    bossRole: { id: 'manifold_warden', hullId: 'dreadnought_boss', role: 'elite', law: CRYO_LEVEL_ID },
    channels: laneList,
    islands: CRYO_ISLANDS,
    propDocks: CRYO_PROP_DOCKS,
    ambient: {
      warmIslands: Object.values(CRYO_ISLANDS),
      channels: laneList,
      plume: CRYO_PLUME,
      thermal: true,
    },
    planet: {
      // Beyond the broken western shelf, clear of the deepest frozen freighter.
      x: -3290, z: 180, radius: 1150, centerY: -1600, planetType: 'ice',
      sun: [0.70, 0.42, 0.58], atm: [0.12, 0.28, 0.30],
    },
    vortex: null,
    plume: CRYO_PLUME,
    forge: { x: 0, z: -940 },
    lights: [
      { id: 'cathedral-warm', color: 0xff9e42, x: 0, z: -940, y: 90, intensity: 20000, range: 600 },
      { id: 'liner-warm', color: 0xff9e42, x: -1120, z: 760, y: 80, intensity: 18000, range: 520 },
      { id: 'reactor-hot', color: 0xff6a24, x: 1020, z: 640, y: 90, intensity: 21000, range: 620 },
      { id: 'channel-cold', color: 0x7ae2ff, x: 0, z: 0, y: 60, intensity: 12000, range: 900 },
    ],
    stage: { omitDeck: true, kind: 'cryo' },
    zoneAt: cryoLevelZoneAt,
    fieldSpot(x, z, radius = 0) {
      if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(radius) || radius < 0) return false;
      if (!pockets.some((pocket) => Math.hypot(x - pocket.x, z - pocket.z) + radius <= pocket.radius)) return false;
      for (const solid of solids) {
        if (solid.kind === 'setpiece') {
          if (Math.hypot(x - solid.pos.x, z - solid.pos.z) < solid.radius + radius + 24) return false;
        } else {
          const dx = Math.max(0, Math.abs(x - solid.pos.x) - solid.levelBox.hx);
          const dz = Math.max(0, Math.abs(z - solid.pos.z) - solid.levelBox.hz);
          if (Math.hypot(dx, dz) < radius + 24) return false;
        }
      }
      return true;
    },
  };
}
