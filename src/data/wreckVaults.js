// Side trips off the main passages. The chart marks the open front (-Z).
// Walls run between two surveyed endpoints, in the local X/Z plane. Only
// cross-members marked LOW have an open keel. A wall can have a way around
// its end without being a door, and the other side can have quite a different job.
import { deepFreeze } from '../core/deepFreeze.js';
import { DEG, PASSAGE_BY_SECTOR, PASSAGE_ENTRY, passagePoint } from './flightPassages.js';

const LOW = true;
// Deep wrecks retain a rack below their exposed machinery. A shallow model
// skin alone can be just a few cm thick in native 3D. Survey the mounting
// plate once in the same units as the machinery and the surrounding flight.
export function vaultBulkhead([kind, , , length, , low], model) {
  if (low) return null;
  const scale = length / model.bounds.size[0];
  const rock = kind === 'ice' || kind === 'stone' || kind === 'slag';
  const hx = length * (rock ? .39 : .48);
  const hz = Math.min(rock ? hx : 25, model.bounds.size[2] * scale * .4);
  const top = Math.max(4, model.bounds.max[1] * scale * .88);
  const bottom = -84;
  return { hx, hz, top, bottom, y: (top + bottom) / 2, halfY: (top - bottom) / 2 };
}

const plans = [
  {
    sectorId: 'sector_pallas_drift', offset: 535, name: 'Lockjaw Quarry',
    reason: 'Follow the spiral to the emerald hopper. On shift, dive into the pit and reel in below deck to swing the exit conveyor aside.',
    swingArm: 8,
    load: ['ore', -48, 6, 64, 'Lapidary hopper', 'cmdty_gem_emerald', 1],
    walls: [
      ['stone', -194, -190, -131, -190], ['stone', 122, -175, 194, -175],
      ['rib', -181, -151, -181, 24], ['wall', -181, 12, -181, 183],
      ['conduit', -178, 184, 0, 184], ['conduit', -5, 184, 184, 184],
      ['rib', 184, 185, 184, 19], ['wall', 184, 24, 184, -143],
      ['rail', -183, -87, 34, -87, LOW], ['stone', 32, -88, 66, -88],
      ['arm', 67, -98, 67, 72], ['spar', 76, 72, -62, 72, LOW],
    ],
  },
  {
    sectorId: 'sector_io_reach', offset: -535, name: 'Ward Nine',
    reason: 'Three decks of a split hospital ship. Weave round alternate ends of the stretchers, or skim the belly to reach the cold stores.',
    load: ['cage', -86, 171, 42, 'Triage cooler', 'cmdty_medical', 5],
    walls: [
      ['bow', -167, -205, -178, -74], ['hulk', -183, -67, -180, 80],
      ['stern', -178, 79, -168, 217], ['barge', 166, -227, 181, -52],
      ['gantry', 182, -54, 182, 82], ['hulk', 181, 80, 166, 215],
      ['spar', -169, -110, 46, -110, LOW], ['conduit', 178, 0, 127, 0],
      ['barge', 128, 0, -41, 0, LOW], ['spar', -172, 108, 47, 108, LOW],
      ['panel', 149, 206, 52, 206], ['panel', -161, 216, -55, 216],
    ],
  },
  {
    sectorId: 'sector_sker_haven', offset: -535, name: 'The Bonded Rows',
    reason: 'Slip out with Lot 31 through the side door. Broadcast on tow to risk a tug of war. Dive under the inspection rail to shake the Corsair.',
    load: ['scrap', 127, 68, 77, 'Lot 31 · unreleased', 'cmdty_stolen_goods', 4],
    walls: [
      // The open side of the cross-aisle doubles as a getaway with Lot 31
      // and the Corsair's way in. Both pilots have to share that one gap.
      ['gantry', -183, -203, -183, -135], ['gantry', -183, 64, -183, 183],
      ['gantry', 186, -188, 186, -18], ['gantry', 186, -12, 186, 195],
      ['panel', -69, -216, -69, -96], ['panel', 70, -199, 70, -62],
      // Flare the loading pocket. A short line has room to take up slack
      // beside Lot 31 before the tug turns back through the cross-aisle.
      ['wall', -68, 57, -68, 206], ['wall', 48, 38, 69, 209],
      ['rail', -73, -107, 74, -107, LOW], ['rail', -70, 129, 71, 129, LOW],
      ['cage', -148, 92, -108, 92], ['cage', 104, 145, 148, 145],
      ['arm', 74, -62, 183, -62], ['arm', -180, 183, -75, 183],
      // A guard can cover the open door at deck height. A loaded ship
      // banking out of the aisle can also drop under the shutter beside it.
      ['rail', -183, -135, -183, -62, LOW],
    ],
  },
  {
    sectorId: 'sector_orcus_shadow', offset: -535, name: 'Shadow Orrery',
    reason: 'A gap in the outer ring faces a solid inner wall. Follow the arc to a second gap or pass below the chords for the lens.',
    load: ['tank', 43, 5, 32, 'Telescope lens bath', 'cmdty_crystal_lumin', 3],
    walls: [
      ['panel', -78, -218, -213, -93], ['wall', -213, -95, -205, 82],
      ['baffle', -205, 82, -83, 200], ['baffle', 83, 200, 205, 82],
      ['wall', 205, 82, 205, -88], ['baffle', 205, -87, 75, -200],
      ['spar', -70, -86, 89, -86, LOW], ['spar', -70, 92, 89, 92, LOW],
      ['rib', 89, -92, 89, 92], ['slag', -64, -23, -33, -23],
      ['slag', -44, 15, -19, 15],
    ],
  },
  {
    sectorId: 'sector_nereid_shoal', offset: -535, name: 'Drowned Signal House',
    reason: 'Follow the thaw channels around the ice. A low run clears both antenna spars and comes up beside the last transmitter.',
    load: ['tank', 94, 165, 52, 'Shoal transmitter', 'cmdty_salvage_electronics', 6],
    walls: [
      ['ice', -171, -172, -96, -172], ['ice', 105, -203, 177, -203],
      ['hulk', 182, -148, 173, 31], ['ice', 151, 75, 220, 75],
      ['ice', 152, 161, 212, 161], ['ice', -211, 18, -145, 18],
      ['ice', -216, -87, -154, -87], ['barge', -173, 49, -139, 206],
      ['spar', -43, -86, 178, -86, LOW], ['spar', -147, 71, 43, 71, LOW],
      ['ice', 55, -7, 107, -7], ['ice', -117, -22, -76, -22],
      ['rib', -43, 134, -43, 210],
    ],
  },
  {
    sectorId: 'sector_eunomia_gulf', offset: 535, name: 'Dead Letter Exchange',
    reason: 'Two wrecked post ships overlap at their cargo arms. Cut through the diagonal loading bays or drop below both arms for the dispatch safe.',
    load: ['cage', -95, 88, 85, 'Dead letter safe', 'cmdty_luxury_goods', 4],
    walls: [
      ['bow', -162, -216, -184, -86], ['hulk', -183, -86, -190, 63],
      ['stern', -187, 64, -176, 201], ['stern', 177, -204, 186, -71],
      ['hulk', 188, -70, 177, 68], ['bow', 177, 71, 156, 208],
      ['truss', -172, -119, 45, -57, LOW], ['truss', 169, 134, -43, 32, LOW],
      ['drum', 64, -170, 125, -170], ['drum', -127, 160, -72, 160],
      ['panel', -182, -25, -71, 9], ['panel', 71, 8, 186, 54],
    ],
  },
  {
    sectorId: 'sector_veil_nebula', offset: -535, name: 'The Blowhole',
    reason: 'A survey boat froze in the ice. Slalom round its two halves, or dive under the blue intake and climb over the broken bow for the sample drum.',
    load: ['drum', 52, 201, 38, 'Brine sample drum', 'cmdty_ice_water', 6],
    // Two physical gates. Each has a level bypass and a centre passage
    // at a different height. The lamps and the crossing judge use this same pair.
    vents: [{ index: 0, side: 110, y: -54 }, { index: 1, side: -110, y: 79 }],
    walls: [
      ['spar', -169, -174, 43, -174, LOW], ['hulk', -45, 125, 131, 125],
      ['ice', -166, -217, -174, -145], ['panel', -178, -136, -192, -30],
      ['ice', -195, -40, -192, 36], ['ice', -191, 47, -180, 115],
      ['stern', -181, 130, -156, 208], ['ice', 181, -219, 191, -142],
      ['ice', 192, -122, 201, -55], ['wall', 197, -47, 181, 80],
      ['ice', 165, 70, 149, 147], ['bow', 169, 146, 138, 209],
    ],
  },
];

function surveyVault(plan) {
  const parent = PASSAGE_BY_SECTOR[plan.sectorId];
  const origin = passagePoint(parent, plan.offset, 0);
  const vault = {
    ...plan, id: 'vault_' + plan.sectorId.slice(7), center: [origin.x, origin.z],
    sin: parent.sin, cos: parent.cos, rot: parent.rot,
    recovery: { commodityId: plan.load[5], amount: plan.load[6] },
    bars: plan.walls.map(([key, x, z, u, v, low]) => [
      key, (x + u) / 2, (z + v) / 2, Math.hypot(u - x, v - z), Math.atan2(v - z, u - x) / DEG, !!low,
    ]),
  };
  vault.entry = passagePoint(vault, 0, PASSAGE_ENTRY);
  return vault;
}

export const WRECK_VAULTS = deepFreeze(plans.map(surveyVault));
export const VAULT_BY_SECTOR = Object.freeze(Object.fromEntries(WRECK_VAULTS.map(v => [v.sectorId, v])));
export const VAULT_ZONES = deepFreeze(Object.fromEntries(WRECK_VAULTS.map(v => [v.sectorId, [{
  id: 'zone_' + v.id, name: v.name, type: 'derelict_field', center: v.entry,
  reason: v.reason, radius: 148, threat: 1,
}]])));
