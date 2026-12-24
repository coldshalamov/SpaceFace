// Strange cargo: three small loose things that keep one habit wherever they are towed.
//   heartstone  always leans toward the next gate on the way to Pallas, on the line and off it
//   seed        roots where it stops and is a post to swing off for a minute
//   drum        lights when it is let go, and every gun near it shoots at it for four seconds
// Each has a first one on the early roads and its own ground further out. systems/strangeCargo.js runs
// them; render/vfx/strangeCargoLook.js draws what each one wants.
import { SECTORS } from './sectors.js';
import { SECTOR_ANCHORS } from './sectorAnchors.js';
import { CAL_DAY_S } from './worldCalendar.js';
import { sectorLocalToGlobalForSector } from './sectorCoordinates.js';

export const STRANGE_KINDS = Object.freeze({
  heartstone: Object.freeze({
    name: 'Heartstone', radius: 9, mass: 16, file: 'places/place_rock_crystal_pebble.glb',
    buyer: 'station_ceres', payCr: 420,
    // Pull on the line, pull when free, and the speed it settles at on its way (wu/s², wu/s).
    linePull: 60, freePull: 120, homeSpeed: 120, waitsFrom: 110,
    line: 'Heartstone. It wants to go home to Pallas. Cut it loose at Ceres Refinery: 420 cr.', sold: 'One for the bow',
  }),
  seed: Object.freeze({
    name: 'Post seed', radius: 7, mass: 10, file: 'places/place_ash_pin.glb',
    buyer: 'station_forge', payCr: 560,
    // It has stopped below stillSpeed for rootAfterS, then holds for holdS. It grips a big hull it is
    // resting on. It never takes hold within clearOf of a gate or a dock.
    stillSpeed: 14, rootAfterS: 3, holdS: 60, clearOf: 260, gripGap: 7, gripSpeed: 70, hostRadius: 22,
    line: 'Post seed. Digs in where it stops. Cut it loose at Forge Foundry: 560 cr.', sold: 'That’ll hold a barge',
  }),
  drum: Object.freeze({
    name: 'Flare drum', radius: 8, mass: 12, file: 'places/place_cargo_pod_hazmat.glb',
    buyer: 'station_tethys', payCr: 640,
    litS: 4, deafS: 8, reach: 700,
    line: 'Flare drum. Cut it loose and every gun looks at it. Tethys Trade Hub pays 640 cr.', sold: 'That’s one checkpoint sorted',
  }),
});

export const STRANGE_REGROW_S = CAL_DAY_S;
export const STRANGE_WAKE_WU = 900;
export const STRANGE_SLEEP_WU = 1300;
/** Let go inside this much of a buyer's hull and the dock hands take it in. */
export const STRANGE_BUY_WU = 170;

const place = (sectorId, x, z) => Object.freeze(sectorLocalToGlobalForSector({ x, z }, sectorId));
const spot = (id, kind, sectorId, x, z, host) => Object.freeze({ id, kind, sectorId, pos: place(sectorId, x, z),
  host: host ? Object.freeze({ ...host, pos: place(sectorId, x + host.dx, z + host.dz) }) : null });

export const STRANGE_SPOTS = Object.freeze([
  // Each lies a little to one side of the road, with what it came off behind it, so the pilot has a clear line to it.
  // The first road anybody flies: a dead barge whose stone is still trying to get to Pallas.
  spot('strange_helios_road', 'heartstone', 'sector_helios_prime', -1500, 1052,
    { placeId: 'place_aftermath_wreck_ore_freighter_hopper_authored_down', name: 'Dead ore barge', radius: 34, rot: 2.64, dx: -28, dz: -50 }),
  // By the flare rack, on the way in to Ceres.
  spot('strange_ceres_rack', 'drum', 'sector_ceres_belt', 1300, -900,
    { placeId: 'place_scrap_cage', name: 'Broken flare cage', radius: 14, rot: 0.4, dx: -16, dz: -26 }),
  // Left behind by a docker on the way in to Meridian.
  spot('strange_tethys_road', 'seed', 'sector_tethys_junction', -380, -490,
    { placeId: 'place_salvage_clamp', name: 'Docker clamp', radius: 13, rot: 1.1, dx: 14, dz: -24 }),
  // Their own ground.
  spot('strange_pallas', 'heartstone', 'sector_pallas_drift', 1600, 330),
  spot('strange_charon', 'seed', 'sector_charon_expanse', 700, 1300),
  spot('strange_io', 'drum', 'sector_io_reach', 700, -1500),
]);
export const STRANGE_SPOT_BY_ID = new Map(STRANGE_SPOTS.map((s) => [s.id, s]));

const HOME_SECTOR = 'sector_pallas_drift';
// The gate to lean at, from every sector: one walk outward from Pallas along the real gates.
const TOWARD_HOME = (() => {
  const next = new Map(), queue = [HOME_SECTOR];
  const gates = new Map(SECTORS.map((s) => [s.id, (s.gates || []).filter((g) => g && g.to && g.pos && !g.wormhole)]));
  while (queue.length) {
    const at = queue.shift();
    for (const [id, list] of gates) {
      if (id === HOME_SECTOR || next.has(id)) continue;
      const gate = list.find((g) => g.to === at);
      if (gate) { next.set(id, place(id, gate.pos.x, gate.pos.z)); queue.push(id); }
    }
  }
  next.set(HOME_SECTOR, STRANGE_SPOTS.find((s) => s.id === 'strange_pallas').pos);
  return next;
})();
/** Where a heartstone in this sector is trying to get to, or null where no road leads home. */
export const heartstoneHome = (sectorId) => TOWARD_HOME.get(sectorId) || null;

const STATION_POS = new Map(Object.entries(SECTOR_ANCHORS).flatMap(([sectorId, a]) =>
  (a.stations || []).map((s) => [s.id, Object.freeze({ sectorId, ...place(sectorId, s.pos.x, s.pos.z) })])));
export const strangeBuyerPos = (kind) => STATION_POS.get(STRANGE_KINDS[kind].buyer);

/** Every gate and dock mouth in a sector: a seed never takes hold near one. */
const MOUTHS = new Map(SECTORS.map((s) => [s.id, [...(s.gates || []), ...(s.stations || [])]
  .filter((row) => row && row.pos).map((row) => place(s.id, row.pos.x, row.pos.z))]));
export const strangeMouths = (sectorId) => MOUTHS.get(sectorId) || [];
