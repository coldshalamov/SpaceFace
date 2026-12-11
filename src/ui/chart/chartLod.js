// Chart zoom bands (level of detail) for the world model in chartWorldModel.js.
//
// One feature kind becomes visible at its minimum band and stays visible at every
// closer band — the bands are cumulative, never replacements:
//
//   system  sector shapes, lanes, faction fronts, stations, gates
//   mid     + rock-field outlines, hazard zones
//   local   + individual rocks, wrecks, pickups, live traffic
//
// Zoom thresholds use galaxyMap's zoom scalar (its LOCAL level starts at 2.8).
// The mid band splits the old SYSTEM zoom range so a rock field reads as one
// outline before its individual rocks appear. Unknown levels fail closed to
// the outermost band, which carries the fewest features.

export const CHART_BAND_SYSTEM = 'system';
export const CHART_BAND_MID = 'mid';
export const CHART_BAND_LOCAL = 'local';

export const CHART_BANDS = Object.freeze([
  Object.freeze({
    id: CHART_BAND_SYSTEM,
    rank: 0,
    tileSizeWU: 4096,
    minZoom: 0,
    kinds: Object.freeze(['sector', 'lane', 'front', 'station', 'gate']),
  }),
  Object.freeze({
    id: CHART_BAND_MID,
    rank: 1,
    tileSizeWU: 1024,
    minZoom: 2.2,
    kinds: Object.freeze(['rockfield', 'hazard']),
  }),
  Object.freeze({
    id: CHART_BAND_LOCAL,
    rank: 2,
    tileSizeWU: 256,
    minZoom: 2.8,
    kinds: Object.freeze(['rock', 'wreck', 'pickup', 'traffic']),
  }),
]);

const BAND_BY_ID = new Map(CHART_BANDS.map((band) => [band.id, band]));

// galaxyMap's discrete levels map onto bands: GALAXY and SYSTEM both read the
// outermost band today; LOCAL reads the closest.
const LEVEL_TO_BAND = Object.freeze({
  galaxy: CHART_BAND_SYSTEM,
  system: CHART_BAND_SYSTEM,
  mid: CHART_BAND_MID,
  local: CHART_BAND_LOCAL,
});

export function normalizeChartBand(band) {
  if (BAND_BY_ID.has(band)) return band;
  return LEVEL_TO_BAND[band] || CHART_BAND_SYSTEM;
}

export function chartBand(band) {
  return BAND_BY_ID.get(normalizeChartBand(band));
}

export function chartBandRank(band) {
  return chartBand(band).rank;
}

/** The first (outermost) band a feature kind appears in, or null for unknown kinds. */
export function minBandForKind(kind) {
  for (const band of CHART_BANDS) {
    if (band.kinds.includes(kind)) return band.id;
  }
  return null;
}

/** Every kind visible at `band` (cumulative from the outermost band inward). */
export function kindsForBand(band) {
  const rank = chartBandRank(band);
  const kinds = [];
  for (const entry of CHART_BANDS) {
    if (entry.rank <= rank) kinds.push(...entry.kinds);
  }
  return kinds;
}

export function bandAllowsKind(band, kind) {
  const min = minBandForKind(kind);
  return min != null && chartBandRank(band) >= chartBandRank(min);
}

/** Map galaxyMap's continuous zoom scalar onto a chart band. */
export function bandForZoom(zoom) {
  const z = Number(zoom) || 0;
  if (z >= BAND_BY_ID.get(CHART_BAND_LOCAL).minZoom) return CHART_BAND_LOCAL;
  if (z >= BAND_BY_ID.get(CHART_BAND_MID).minZoom) return CHART_BAND_MID;
  return CHART_BAND_SYSTEM;
}

/** Spatial tile key for a band: `${band}:${tileX},${tileZ}` in that band's tile size. */
export function tileKeyFor(band, x, z) {
  const entry = chartBand(band);
  const tx = Math.floor((Number(x) || 0) / entry.tileSizeWU);
  const tz = Math.floor((Number(z) || 0) / entry.tileSizeWU);
  return `${entry.id}:${tx},${tz}`;
}
