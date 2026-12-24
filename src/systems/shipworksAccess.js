import { STATION_BY_ID as SHIPWORKS_STATION_BY_ID } from '../data/sectors.js';
import { sableShipworksAvailable } from '../data/sableVenn.js';

/** Resolve the two distinct station capabilities exposed by Shipworks. Hull acquisition/switching
 * requires a shipyard; module purchase/fitting also works at a module fabricator. */
export function shipworksAccessForServices(services) {
  const offered = Array.isArray(services) ? services : [];
  const hull = offered.includes('shipyard');
  const outfit = hull || offered.includes('module_craft');
  return {
    hull,
    outfit,
    hullReason: hull ? null : 'No shipyard service at this station',
    outfitReason: outfit ? null : 'No outfitting bay at this station',
  };
}

/** Fail-closed UI-intent authority for the exact berth currently occupied by the player. Direct
 * ships-system methods intentionally remain available to crafting, rewards, and sandbox callers. */
export function shipworksStationAccess(state) {
  const ui = state && state.ui;
  if (!ui || ui.docked !== true || typeof ui.dockedStationId !== 'string' || !ui.dockedStationId) {
    return {
      hull: false,
      outfit: false,
      stationId: null,
      hullReason: 'Dock at a shipyard to buy or switch ships',
      outfitReason: 'Dock at a shipyard or fabricator to fit modules',
    };
  }
  const station = SHIPWORKS_STATION_BY_ID.get(ui.dockedStationId);
  if (!station || !Array.isArray(station.services)) {
    return {
      hull: false,
      outfit: false,
      stationId: ui.dockedStationId,
      hullReason: 'Shipworks services unavailable at this berth',
      outfitReason: 'Shipworks services unavailable at this berth',
    };
  }
  const access=shipworksAccessForServices(station.services);
  if(!access.outfit&&sableShipworksAvailable(state,station.id))return {...access,outfit:true,outfitReason:null,stationId:station.id};
  return { ...access, stationId: station.id };
}
