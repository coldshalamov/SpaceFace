// The chart, flight director, physical set and approach lights share one survey.
// A bar is [model, x, z, length along the mesh's X axis, yaw in degrees].
// A load is [model, x, z, tonnes, name, commodity, units]. All offsets are in
// the site's own frame. A pilot following +Z enters at the charted end.
// A crest is a sequence of [z, altitude, radius] lit apertures above the
// centreline. All must be crossed in order. They have no collision surface.
import { deepFreeze } from '../core/deepFreeze.js';
import { CORE_PASSAGES } from './corePassages.js';
import { FRONTIER_PASSAGES } from './frontierPassages.js';

export const PASSAGE_MODELS = Object.freeze({
  barge: 'place_aftermath_wreck_mining_barge_authored_down',
  spar: 'place_aftermath_aft_weapon_spar',
  truss: 'place_conveyor_truss',
  rail: 'place_rockint_rail_run',
  hulk: 'place_dead_hulk',
  bow: 'place_aftermath_wreck_ore_freighter_bow',
  stern: 'place_aftermath_wreck_ore_freighter_stern',
  drum: 'place_aftermath_wreck_liner_drum',
  corvette: 'place_aftermath_wreck_corvette_forward',
  ice: 'place_rock_ice_monolith',
  slag: 'place_rock_slag_monolith',
  stone: 'place_rock_silicate_monolith',
  baffle: 'place_nest_baffle',
  cage: 'place_scrap_cage',
  ore: 'place_ore_bulk_container',
  scrap: 'place_debris_chunk',
  tank: 'place_slurry_tank',
  wall: 'place_rockint_baffle_wall',
  rib: 'place_rockint_support_rib',
  arm: 'place_transfer_arm',
  conduit: 'place_rockint_conduit_run',
  panel: 'place_radiator_bank',
  gantry: 'place_hab_gantry',
});

export const PASSAGE_ENTRY = -260;
export const PASSAGE_EXIT = 240;
export const PASSAGE_APPROACH = 335;
export const PASSAGE_DEPTH = -45;
export const PASSAGE_BEAM = Object.freeze({ halfWidth:42, minDepth:34 });
export const PASSAGE_REFILL = Object.freeze({ dive:0.35, flank:0.2, crest:0.5 });
export const DEG = Math.PI / 180;

// The optional counters ride with the existing story flags. A pilot with
// no times set, including an older save, has no entries to initialize.
export function passageBest(state, site, route) {
  const value = state.story?.flags?.[site.id + '_' + route + '_cs'];
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

export function passageFreight(state, site, route) {
  const tons = state.story?.flags?.[site.id + '_' + route + '_tow_t'];
  const cs = passageBest(state, site, route + '_tow');
  return Number.isSafeInteger(tons) && tons >= 15 && cs ? { tons, cs } : null;
}

// The shot and the lamp read the same deadline, including on Continue.
export function passageTrapKey(site, index) {
  return site.id + '_trap_' + index + '_ready';
}

export function passageTrapSpent(state, key) {
  return state.simTime < state.story?.flags?.[key];
}

export function passagePoint(site, x, z) {
  return { x: site.center[0] + site.cos * x - site.sin * z,
    z: site.center[1] + site.sin * x + site.cos * z };
}

function survey(row) {
  const rot = row.angle * DEG;
  const site = { ...row, id: 'passage_' + row.sectorId.slice(7), rot, cos: Math.cos(rot), sin: Math.sin(rot) };
  site.entry = passagePoint(site, 0, PASSAGE_ENTRY);
  site.exit = passagePoint(site, 0, PASSAGE_EXIT);
  // Lead the loose piece past the last obstruction and into the wide
  // part of the starting circle. Leave space for a short rope to follow.
  site.towPath = [[row.load[1], row.load[2]]];
  if (row.towTurn) site.towPath.push(row.towTurn);
  site.towPath.push([0, row.load[2] > 0 ? PASSAGE_EXIT + 30 : PASSAGE_ENTRY - 30]);
  site.recovery = { commodityId: row.load[5], amount: row.load[6] };
  site.spans = row.bars.filter(([, x]) => x === 0).sort((a, b) => a[2] - b[2]);
  return deepFreeze(site);
}

export const FLIGHT_PASSAGES = Object.freeze([...CORE_PASSAGES, ...FRONTIER_PASSAGES].map(survey));
export const PASSAGE_BY_SECTOR = Object.freeze(Object.fromEntries(FLIGHT_PASSAGES.map(s => [s.sectorId, s])));

// A course terminates at clear water before the first decision. A marker in
// the middle of the crossbeam would make autopilot fly straight into cover.
export const PASSAGE_ZONES = deepFreeze(Object.fromEntries(FLIGHT_PASSAGES.map(site => [
  site.sectorId, [{
    id: 'zone_' + site.id, name: site.name, type: site.type,
    center: site.entry, radius: 165, reason: site.reason,
    threat: 1,
  }],
])));
