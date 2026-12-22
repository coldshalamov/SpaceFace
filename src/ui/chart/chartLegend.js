// Chart legend — generated from the registered chart layers (chartLayers.js).
//
// The Map key is built from the layer table, never hand-listed beside it: every
// mark kind a layer can emit carries its legend row in the layer definition, so
// a mark with no legend row cannot be registered, and a legend row naming a
// mark no layer emits fails `chartLegendGaps`. `buildChartLegend` flattens the
// table into screen rows ({markKind, layerId, band, label, meaning, svg}) and
// `chartLegendHtml` renders them in the screen's legend-row shape, so the
// chart screen's Map key is this table's output verbatim.
//
// Route styles: a known lane is a solid line (`lane`) and the way to a tracked objective is a
// dashed one (`course`). The screen draws the dashed line itself from chartObjective's single
// route source, so `course` is a key for that style and no layer emits a mark of that kind;
// `chartLegendGaps` only checks the other direction (an emitted mark with no row).

import { CHART_LAYERS, resolveChartBand } from './chartLayers.js';
import { chartBandRank } from './chartLod.js';

/** Flat legend rows for the whole table, in layer order. */
export function buildChartLegend(layers = CHART_LAYERS) {
  const rows = [];
  for (const layer of layers) {
    for (const row of layer.legend) {
      rows.push(Object.freeze({
        markKind: row.markKind,
        layerId: layer.id,
        band: layer.minBand,
        label: row.label,
        meaning: row.meaning,
        svg: row.svg,
      }));
    }
  }
  return Object.freeze(rows);
}

/** Legend rows for the layers visible at `band` (explicit band or a camera). */
export function chartLegendRowsForBand(band, camera, layers = CHART_LAYERS) {
  const resolved = resolveChartBand(band, camera);
  const rank = chartBandRank(resolved);
  const byId = new Map((layers || []).map((layer) => [layer.id, layer]));
  return buildChartLegend(layers).filter((row) => {
    const layer = byId.get(row.layerId);
    // Zoom-gated overlays (onlyBand) name their marks at exactly one band.
    if (layer && typeof layer.visibleAt === 'function') return layer.visibleAt(resolved);
    return chartBandRank(row.band) <= rank;
  });
}

/**
 * Mark kinds in a set of emitted marks that no legend row names. Empty is the
 * contract — every mark the chart draws is named in the Map key.
 */
export function chartLegendGaps(marks, layers = CHART_LAYERS) {
  const named = new Set(buildChartLegend(layers).map((row) => row.markKind));
  const missing = new Set();
  for (const mark of marks || []) {
    if (mark && mark.markKind && !named.has(mark.markKind)) missing.add(mark.markKind);
  }
  return Object.freeze([...missing].sort());
}

/**
 * Fail loudly when a layer table is internally inconsistent: a legend row with
 * no markKind/label/svg, a duplicate markKind (two layers claiming one mark
 * would name it twice), or a layer kind with no row. Called at import time by
 * the screen's legend wiring through `buildChartLegend`; exported for tests.
 */
export function assertChartLegendComplete(layers = CHART_LAYERS) {
  const seen = new Set();
  for (const layer of layers) {
    if (!layer || !layer.id || !Array.isArray(layer.legend) || !layer.legend.length) {
      throw new Error(`chart layer ${layer && layer.id} has no legend rows`);
    }
    for (const row of layer.legend) {
      if (!row.markKind || !row.label || !row.svg) {
        throw new Error(`chart layer ${layer.id} has an unnamed legend row`);
      }
      if (seen.has(row.markKind)) throw new Error(`chart markKind ${row.markKind} is claimed by two layers`);
      seen.add(row.markKind);
    }
  }
  return true;
}

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// A mark can exist at this zoom while its overlay is switched off.
// Permanent geography has no user toggle. Course follows either visible layer.
const toggle = {
  'lane-chatter': 'events', 'convoy-raids': 'events', 'world-events': 'events', 'race-gates': 'events',
  traffic: 'traffic', trade: 'market', careers: 'mission', hazards: 'hazard',
  'faction-fronts': 'faction', contamination: 'hazard', rumours: 'discovery',
  'unique-wrecks': 'discovery', 'pallas-cache': 'discovery', 'vesta-cache': 'discovery',
};
const byLayer = new Map(CHART_LAYERS.map(layer => [layer.id, layer]));

export function syncChartLegend(nodes, enabled, band) {
  for (const node of nodes) {
    const id = node.getAttribute('data-chart-state');
    const hidden = id === 'course' ? !enabled.route && !enabled.mission : enabled[toggle[id]] === false;
    const text = hidden ? 'Hidden' : byLayer.get(id)?.visibleAt(band) === false ? 'None visible here' : 'On';
    if (node.textContent !== text) node.textContent = text;
  }
}

/** Screen rows for the Map key, in galaxyMap's `.gm-legend-row` shape. */
export function chartLegendHtml(rows) {
  return (rows || []).map((row) => `
            <div class="gm-legend-row k-row k-row--static fh-row" data-chart-mark="${escapeHtml(row.markKind)}" title="${escapeHtml(row.meaning)}">
              <span class="gm-legend-ico gm-legend-ico--mark" aria-hidden="true">${row.svg}</span>
              <span><span>${escapeHtml(row.label)}</span> · <span data-chart-state="${escapeHtml(row.markKind === 'course' ? 'course' : row.layerId)}">On</span></span>
            </div>`).join('');
}
