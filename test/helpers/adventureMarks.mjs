import { SECTORS } from '../../src/data/sectors.js';

export const SEED = 4242;

export function helios() {
  for (const sector of SECTORS) {
    const station = (sector.stations || []).find((row) => row.id === 'station_helios');
    if (station) return { ...station, sectorId: sector.id };
  }
  return null;
}
