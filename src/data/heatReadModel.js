// Read-only wanted scalar shared by the heat system and presentation contact classification.
export const WANTED_THRESHOLD = 0.15;

export function isPlayerWanted(state) {
  const h = state.player && state.player.heat;
  return typeof h === 'number' ? h >= WANTED_THRESHOLD : false;
}

const HEAT_LEVEL_COUNT = 5;
const HEAT_RADIUS_BY_LEVEL = [0, 1200, 1700, 2300, 3000, 3700];
const HEAT_CLEAR_SECONDS_BY_LEVEL = [0, 5, 6, 7, 8, 10];

export const WANTED_TIER = Object.freeze({
  NONE: 'none',
  SCAN: 'scan',
  BOUNTY: 'bounty',
  NETS: 'nets',
  IMPOUND: 'impound',
});
const WANTED_TIER_BY_LEVEL = Object.freeze([
  WANTED_TIER.NONE,
  WANTED_TIER.SCAN,
  WANTED_TIER.BOUNTY,
  WANTED_TIER.NETS,
  WANTED_TIER.NETS,
  WANTED_TIER.IMPOUND,
]);
export const WANTED_TIER_INFO = Object.freeze({
  [WANTED_TIER.NONE]: Object.freeze({
    id: WANTED_TIER.NONE, label: 'clean', escape: null, playable: true,
  }),
  [WANTED_TIER.SCAN]: Object.freeze({
    id: WANTED_TIER.SCAN, label: 'fine/scan', escape: 'leave_search_zone', playable: true,
  }),
  [WANTED_TIER.BOUNTY]: Object.freeze({
    id: WANTED_TIER.BOUNTY, label: 'bounty/hunters', escape: 'leave_search_zone', playable: true,
  }),
  [WANTED_TIER.NETS]: Object.freeze({
    id: WANTED_TIER.NETS, label: 'nets/wedges', escape: 'break_net', playable: true,
  }),
  [WANTED_TIER.IMPOUND]: Object.freeze({
    id: WANTED_TIER.IMPOUND, label: 'impound/heist', escape: 'steal_ship_back', playable: true,
  }),
});

function activeSectorId(state) {
  return state && state.world && state.world.currentSectorId || null;
}

export function heatZoneInCurrentSector(state) {
  const zone = state && state.player && state.player.heatZone;
  if (!zone || zone.active !== true) return null;
  const here = activeSectorId(state);
  if (zone.sectorId && here && zone.sectorId !== here) return null;
  return zone;
}

export function heatLevelFor(value) {
  if (!Number.isFinite(value) || value < WANTED_THRESHOLD) return 0;
  return Math.max(1, Math.min(HEAT_LEVEL_COUNT, Math.ceil(value * HEAT_LEVEL_COUNT)));
}
export function wantedTierFor(value) {
  return WANTED_TIER_BY_LEVEL[heatLevelFor(value)] || WANTED_TIER.NONE;
}
export function wantedTierInfo(valueOrId) {
  const id = WANTED_TIER_INFO[valueOrId] ? valueOrId : wantedTierFor(valueOrId);
  return WANTED_TIER_INFO[id] || WANTED_TIER_INFO[WANTED_TIER.NONE];
}
export function heatRadiusForLevel(level) {
  const i = Math.max(0, Math.min(HEAT_LEVEL_COUNT, Math.round(level || 0)));
  return HEAT_RADIUS_BY_LEVEL[i] || 0;
}
export function heatClearSecondsForLevel(level) {
  const i = Math.max(0, Math.min(HEAT_LEVEL_COUNT, Math.round(level || 0)));
  return HEAT_CLEAR_SECONDS_BY_LEVEL[i] || 0;
}
