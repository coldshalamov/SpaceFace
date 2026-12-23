// Professional travel/jump presentation vocabulary.
// Pure/headless: this module classifies shipped receipts; it never owns travel state.

export const TRAVEL_PRESENTATION_CUE_IDS = Object.freeze([
  'travel.cruise.charging',
  'travel.cruise.engaged',
  'travel.cruise.cancelled',
  'travel.cruise.interrupted',
  'travel.gate.approach',
  'travel.corridor.continuity',
  'travel.jump.aligning',
  'travel.jump.commit_window',
  'travel.jump.committed',
  'travel.transition.continuity',
  'travel.arrival.oriented',
  'travel.arrival.sector_identity',
  'travel.discovery.mapped',
  'travel.interdiction.triggered',
  'travel.jump.failed',
  'travel.recovery.resumed',
  'travel.aftermath.clear',
  'travel.aftermath.contested',
]);

// Keys are the live SECTOR_PALETTE_CLASSES fill values (post-Lacquer & Starlight unification);
// any sector whose fill is not a class fill falls back to palette_core.
const PALETTE_FILL_TAG = Object.freeze({
  0xa3b4dd: 'palette_core',
  0xbca58d: 'palette_belt',
  0xbc91a6: 'palette_fringe',
  0x4ddc92: 'palette_anomaly',
});

export function cruiseDropCueId(reason) {
  return reason === 'manual' ? 'travel.cruise.cancelled' : 'travel.cruise.interrupted';
}

export function jumpFailureTag(reason) {
  const value = typeof reason === 'string' && reason ? reason : 'unknown';
  if (value === 'combat_lock' || value === 'damage') return `interrupted_${value}`;
  if (value === 'choice_c_declined') return 'declined';
  return `rejected_${value}`;
}

export function sectorPaletteTag(sector) {
  const fill = sector && sector.palette && sector.palette.fill;
  return PALETTE_FILL_TAG[fill] || 'palette_core';
}

export function arrivalHeading(payload) {
  const heading = payload && payload.entryPoint && payload.entryPoint.heading;
  return Number.isFinite(heading) ? heading : 0;
}

export function travelSequence(fromSectorId, toSectorId, via = 'travel') {
  return `${fromSectorId || 'unknown'}>${toSectorId || 'unknown'}:${via || 'travel'}`;
}
