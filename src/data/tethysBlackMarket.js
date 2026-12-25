// The buoy opens the contact. A delivered parcel unlocks the berth.


export const TETHYS_BLACK_MARKET_DISCOVERY = Object.freeze({
  rumorId: 'frontier-rumor:station_tethys:tethys-black-market',
  stationId: 'station_tethys',
  sectorId: 'sector_tethys_junction',
  poiId: 'poi_blackmkt',
  contactId: 'quiet:tethys-black-market',
  opportunityType: 'heist_intercept',
});

export const TETHYS_BLACK_MARKET_RUN = Object.freeze({
  runId: 'tethys:pallas-entrance:1',
  parcelId: 'tethys:pallas-entrance:parcel',
  scannerId: 'tethys:pallas-entrance:customs',
  receiverId: 'tethys:pallas-entrance:receiver',
  sectorId: 'sector_pallas_drift',
  stationId: 'station_smuggler',
  commodityId: 'cmdty_narcotics',
  amount: 8,
});

export function tethysBlackMarketRun(state) {
  const record = state?.world?.frontierRumors?.byId?.[TETHYS_BLACK_MARKET_DISCOVERY.rumorId];
  return record?.phase === 'contacted' && record.contactId === TETHYS_BLACK_MARKET_DISCOVERY.contactId
    ? record.entranceRun || null : null;
}

export function hasTethysBlackMarketAccess(state) {
  const run = tethysBlackMarketRun(state);
  return run?.runId === TETHYS_BLACK_MARKET_RUN.runId && run.phase === 'delivered';
}
