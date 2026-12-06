// The faction garnish files a station can carry: the authored Helios trade-hub overlays and one
// canonical-shell kit per expansion faction. One table for the renderer (partsLibrary composes them)
// and the content manifest (a sector's stack lists them, so they decode ahead of arrival).
export const TRADE_HUB_OVERLAY_FILE_BY_FACTION = Object.freeze({
  faction_free: 'places/var_station_trade_hub_free_overlay_v01.glb',
  faction_mts: 'places/var_station_trade_hub_mts_overlay_v01.glb',
  faction_scn: 'places/var_station_trade_hub_scn_overlay_v01.glb',
});

export const STATION_KIT_OVERLAY_FILE_BY_FACTION = Object.freeze({
  faction_scn: 'places/var_station_kit_concord_v01.glb',
  faction_mts: 'places/var_station_kit_meridian_v01.glb',
  faction_dmc: 'places/var_station_kit_drift_v01.glb',
  faction_reach: 'places/var_station_kit_reach_v01.glb',
  faction_quiet: 'places/var_station_kit_quiet_v01.glb',
  faction_vael: 'places/var_station_kit_vael_v01.glb',
  faction_free: 'places/var_station_kit_frontier_v01.glb',
  faction_choir: 'places/var_station_kit_choir_v01.glb',
  faction_helix: 'places/var_station_kit_helix_v01.glb',
  faction_understory: 'places/var_station_kit_understory_v01.glb',
  faction_fulfillment: 'places/var_station_kit_fulfillment_v01.glb',
  faction_archive: 'places/var_station_kit_archive_v01.glb',
  faction_pitborn: 'places/var_station_kit_pitborn_v01.glb',
  faction_verge_layers: 'places/var_station_kit_verge_v01.glb',
});
