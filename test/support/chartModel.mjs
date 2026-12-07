// Test-only zoom-dispatching chart model helper (moved out of src/ui/galaxyMap.js).
import {
  buildGalaxyModel,
  buildLocalModel,
  buildSystemModel,
  levelForZoom,
} from '../../src/ui/galaxyMap.js';

export function buildMapModel(state, zoom, opts) {
  const level = levelForZoom(zoom);
  const options = opts || {};
  if (level === 'local') return buildLocalModel(state, options.isHostile, options);
  if (level === 'system') return buildSystemModel(state, options.sectorId, options);
  return buildGalaxyModel(state);
}
