// Chart layers — one table of the marks the chart draws, one function per layer.
//
// A layer is one function: (model, band, camera) -> marks. The band comes from
// the camera (a ChartCamera's `band`, a plain {zoom} map-camera, or an explicit
// band id); each layer appears at its minimum band and stays visible at every
// closer band, cumulative like the model's tile bands (chartLod.js):
//
//   terrain          sector basins, lanes                       system +
//   contamination    surveyed contamination (clean/traces/heavy) system +
//   faction fronts   border posts where holders meet            system +
//   rock fields      rock-field outlines, individual rocks     mid + / local +
//   stations         stations and gates (named as you zoom in) system +
//   hazards          hazard zones                              mid +
//   wrecks & pickups wrecks and floating salvage               local +
//   traffic          live ships                                local +
//   contacts         remembered sensor tracks (ALLY/HOSTILE)   local +
//
// Marks are plain data — world position, radius, name, stance/role for glyphs,
// and a focusable target ({focusable, focusId, target}) the chart-input job
// steps through. Painting stays with the painters that already own it (the
// baked terrain and live marks in chartView.js, the screen's tokens and labels
// in galaxyMap.js); this table is the one source for WHAT exists at a band, and
// chartLegend.js generates the Map key from it, so a mark kind a layer can emit
// always has a legend row and a legend row never names a mark no layer emits.
//
// Contacts keep the existing rules: stance and glyph role come from
// tacticalMapGrammar.js (contactStanceFor / classifyContactGlyph, the same
// helpers the local draw reads), visibility from contactVisibility.js
// (chartContactVisibility: charted marks always read, sensed marks ghost or
// vanish in the nebula veil and leave the scope when the sensor bank is blind),
// and remembered positions from the model's own track projection. Rock marks
// are validated with rockFieldRegion.js's isChartRockFeature.

import {
  bandForZoom,
  chartBandRank,
  kindsForBand,
  normalizeChartBand,
} from './chartLod.js';
import { projectTrack } from './chartWorldModel.js';
import { chartContactVisibility } from '../map/contactVisibility.js';
import { isChartRockFeature } from '../map/rockFieldRegion.js';
import {
  CONTACT_JOB_PALETTE,
  TACTICAL_MAP_PALETTE,
  classifyContactGlyph,
  contactStanceFor,
} from '../map/tacticalMapGrammar.js';
import { CHART_CONTAMINATION_LAYER, CHART_FACTION_FRONT_LAYER } from './chartObjective.js';

const finite = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

/** The band a (band, camera) pair reads at: explicit band wins, then the camera's. */
export function resolveChartBand(band, camera) {
  if (band != null && band !== '') return normalizeChartBand(band);
  const camBand = camera && (typeof camera.band === 'string' ? camera.band : null);
  if (camBand) return normalizeChartBand(camBand);
  if (camera && Number.isFinite(Number(camera.zoom))) return bandForZoom(camera.zoom);
  return 'system';
}

function featuresOf(model, band, opts) {
  if (Array.isArray(opts.features)) return opts.features;
  if (model && typeof model.featuresForBand === 'function') return model.featuresForBand(band);
  return [];
}

function inBounds(x, z, radius, bounds) {
  if (!bounds) return true;
  const r = Math.max(0, finite(radius));
  return x + r >= bounds.minX && x - r <= bounds.maxX && z + r >= bounds.minZ && z - r <= bounds.maxZ;
}

function makeMark(layer, markKind, fields) {
  const name = fields.name != null ? String(fields.name) : null;
  return Object.freeze({
    layerId: layer.id,
    markKind,
    kind: fields.kind,
    featureId: fields.featureId,
    x: finite(fields.x),
    z: finite(fields.z),
    radius: Math.max(0, finite(fields.radius)),
    name,
    label: fields.label != null ? String(fields.label) : name,
    showLabel: !!fields.showLabel,
    sectorId: fields.sectorId || null,
    factionId: fields.factionId || null,
    hostile: !!fields.hostile,
    stance: fields.stance || null,
    role: fields.role || null,
    ghost: !!fields.ghost,
    remembered: !!fields.remembered,
    confidence: fields.confidence != null ? finite(fields.confidence, 1) : null,
    count: fields.count != null ? finite(fields.count) : 0,
    hazardType: fields.hazardType || null,
    vx: finite(fields.vx),
    vz: finite(fields.vz),
    rot: finite(fields.rot),
    fromSectorId: fields.fromSectorId || null,
    toSectorId: fields.toSectorId || null,
    targetSectorId: fields.targetSectorId || null,
    current: !!fields.current,
    // Every mark is a focusable target (used by the chart-input job).
    focusable: true,
    focusId: String(fields.featureId),
  });
}

function featureMarks(layer, markKindOf, model, band, opts, extra = () => ({})) {
  const bounds = opts.bounds || null;
  const out = [];
  for (const f of featuresOf(model, band, opts)) {
    const markKind = markKindOf(f, band);
    if (!markKind) continue;
    if (!inBounds(f.x, f.z, f.radius, bounds)) continue;
    const fields = {
      kind: f.kind,
      featureId: f.id,
      x: f.x,
      z: f.z,
      radius: f.radius,
      name: f.name,
      sectorId: f.sectorId,
      factionId: f.factionId,
      hostile: f.hostile,
      count: f.count,
      hazardType: f.hazardType,
      vx: f.vx,
      vz: f.vz,
      rot: f.rot,
      fromSectorId: f.fromSectorId,
      toSectorId: f.toSectorId,
      targetSectorId: f.targetSectorId,
      current: f.current,
      ...extra(f, markKind, band),
    };
    out.push(makeMark(layer, markKind, fields));
  }
  return out;
}

function defineLayer({ id, label, meaning, minBand, kinds, legend, marks }) {
  const minRank = chartBandRank(minBand);
  return Object.freeze({
    id,
    label,
    meaning,
    minBand,
    kinds: Object.freeze([...kinds]),
    legend: Object.freeze(legend.map((row) => Object.freeze({ ...row }))),
    visibleAt(band) {
      return chartBandRank(band) >= minRank;
    },
    marksFor(model, band, camera, opts = {}) {
      const resolved = resolveChartBand(opts.band != null ? opts.band : band, camera);
      if (chartBandRank(resolved) < minRank) return [];
      return marks.call(this, model, resolved, camera, opts);
    },
  });
}

// Contact stance/role for a live traffic feature or a remembered track. The
// model carries `hostile` (the screen's own reading, via its isHostile hook);
// friendship is the caller's team/faction knowledge, passed in as opts.
function contactReading(fields, opts) {
  const hostile = !!fields.hostile;
  const friendly = !hostile && (typeof opts.isFriendly === 'function'
    ? !!opts.isFriendly(fields)
    : opts.playerFactionId != null && fields.factionId != null && String(fields.factionId) === String(opts.playerFactionId));
  return {
    hostile,
    stance: contactStanceFor({ hostile, friendly }),
    role: classifyContactGlyph(fields.entity || { type: 'ship', data: fields.data || {} }, hostile),
  };
}

function contactColour(reading) {
  if (reading.stance === 'hostile') return CONTACT_JOB_PALETTE[reading.role] || TACTICAL_MAP_PALETTE.hostile;
  if (reading.stance === 'friendly') return TACTICAL_MAP_PALETTE.friendly;
  return TACTICAL_MAP_PALETTE.neutral;
}

const svgMark = (paths) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

export const CHART_LAYERS = Object.freeze([
  defineLayer({
    id: 'terrain',
    label: 'Terrain',
    meaning: 'The shape of the place: sector basins, the lanes between them, and where holders meet.',
    minBand: 'system',
    kinds: ['sector', 'lane'],
    legend: [
      { markKind: 'sector', label: 'Sector', meaning: 'A named region of space; its holder’s hue pools inside the rim.', svg: svgMark('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"/>') },
      { markKind: 'lane', label: 'Lane', meaning: 'A travelled route between neighbouring sectors.', svg: svgMark('<path d="M4 19 L10 12 L15 15 L20 5"/><circle cx="4" cy="19" r="1.8"/><circle cx="20" cy="5" r="1.8"/>') },
    ],
    marks(model, band, _camera, opts) {
      return featureMarks(this, (f) => (f.kind === 'sector' || f.kind === 'lane' ? f.kind : null), model, band, opts, (f) => ({
        showLabel: f.kind === 'sector',
      }));
    },
  }),
  // Contamination and faction fronts (chartObjective.js): surveyed-sector tint and
  // the border post where a lane crosses between holders, on this same table.
  CHART_CONTAMINATION_LAYER,
  CHART_FACTION_FRONT_LAYER,
  defineLayer({
    id: 'rock-fields',
    label: 'Rock fields',
    meaning: 'Where the rocks are: a field reads as one outline from afar, then as individual rocks up close.',
    minBand: 'mid',
    kinds: ['rockfield', 'rock'],
    legend: [
      { markKind: 'rockfield', label: 'Rock field', meaning: 'A field of rocks drawn as one outline — zoom in for the individual rocks.', svg: svgMark('<path d="M7 5l5-2 6 3 2 6-4 6H7L3 13z"/><path d="M9 9l3 2m-1 4l3-1"/>') },
      { markKind: 'rock', label: 'Rock', meaning: 'A single rock — mineable ore, or in your way.', svg: svgMark('<path d="M8 4l7 1 4 6-2 7H7L3 12z"/>') },
    ],
    marks(model, band, _camera, opts) {
      const local = chartBandRank(band) >= chartBandRank('local');
      return featureMarks(this, (f) => {
        if (f.kind === 'rockfield') return 'rockfield';
        if (f.kind === 'rock' && local && isChartRockFeature(f)) return 'rock';
        return null;
      }, model, band, opts);
    },
  }),
  defineLayer({
    id: 'stations',
    label: 'Stations',
    meaning: 'Places you can dock, and the gates to the next sector over. Names appear as you zoom in.',
    minBand: 'system',
    kinds: ['station', 'gate'],
    legend: [
      { markKind: 'station', label: 'Station', meaning: 'Dock here to trade, refit, refuel and take contracts.', svg: svgMark('<path d="M12 3l7.5 4.3v8.4L12 20l-7.5-4.3V7.3z"/><rect x="9.6" y="9.6" width="4.8" height="4.8"/>') },
      { markKind: 'gate', label: 'Jump gate', meaning: 'Jump to the neighbouring sector it names.', svg: svgMark('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.4"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3"/>') },
    ],
    marks(model, band, _camera, opts) {
      const named = chartBandRank(band) >= chartBandRank('mid');
      return featureMarks(this, (f) => (f.kind === 'station' || f.kind === 'gate' ? f.kind : null), model, band, opts, (f) => ({
        // Stations show their shape everywhere and their name as you zoom in.
        showLabel: named,
        label: f.name,
      }));
    },
  }),
  defineLayer({
    id: 'hazards',
    label: 'Hazards',
    meaning: 'Dangerous space, drawn as a lit boundary so it reads as a hazard, not terrain.',
    minBand: 'mid',
    kinds: ['hazard'],
    legend: [
      { markKind: 'hazard', label: 'Hazard zone', meaning: 'Dangerous space — in a nebula your sensors wash out. Keep clear, or go in ready.', svg: svgMark('<path d="M12 4 L21 20 H3 Z"/><path d="M12 10v4.5M12 17.3v.4"/>') },
    ],
    marks(model, band, _camera, opts) {
      return featureMarks(this, (f) => (f.kind === 'hazard' ? 'hazard' : null), model, band, opts, (f) => ({
        label: f.hazardType ? `${f.name || 'Hazard'} · ${f.hazardType}` : f.name,
        showLabel: true,
      }));
    },
  }),
  defineLayer({
    id: 'wrecks-pickups',
    label: 'Wrecks and pickups',
    meaning: 'Dead hulks to salvage and salvage floating free, at the closest zoom.',
    minBand: 'local',
    kinds: ['wreck', 'pickup'],
    legend: [
      { markKind: 'wreck', label: 'Wreck', meaning: 'A dead hull — salvage it for cargo and parts.', svg: svgMark('<path d="M4 15l7-8 9 3-4 8-7 1z"/><path d="M9 11l3 3"/>') },
      { markKind: 'pickup', label: 'Pickup', meaning: 'Salvage floating free — fly over it to collect it.', svg: svgMark('<path d="M12 3l3.5 5.5L21 10l-4 4 1 6-6-3-6 3 1-6-4-4 5.5-1.5z"/>') },
    ],
    marks(model, band, _camera, opts) {
      return featureMarks(this, (f) => (f.kind === 'wreck' || f.kind === 'pickup' ? f.kind : null), model, band, opts);
    },
  }),
  defineLayer({
    id: 'traffic',
    label: 'Traffic',
    meaning: 'Live ships moving through the sector, told apart by stance: hostile solid, ally hollow with a pip.',
    minBand: 'local',
    kinds: ['traffic'],
    legend: [
      { markKind: 'traffic', label: 'Traffic', meaning: 'A ship on the move — red and solid is hostile, green hollow is an ally, quiet outline is neither.', svg: svgMark('<path d="M12 3l3 6-3 12-3-12z"/><path d="M9 9h6"/>') },
    ],
    marks(model, band, _camera, opts) {
      return featureMarks(this, (f) => (f.kind === 'traffic' ? 'traffic' : null), model, band, opts, (f) => {
        const reading = contactReading({ hostile: f.hostile, factionId: f.factionId, data: f.data }, opts);
        return { stance: reading.stance, role: reading.role };
      });
    },
  }),
  defineLayer({
    id: 'contacts',
    label: 'Contacts',
    meaning: 'Ships your sensors remember, dead-reckoned and fading as the memory ages.',
    minBand: 'local',
    kinds: ['contact'],
    legend: [
      { markKind: 'contact-hostile', label: 'Hostile contact', meaning: 'A remembered hostile — solid mark, drawn by its fighting job.', svg: svgMark('<path d="M12 3l8 15H4z" fill="currentColor"/>') },
      { markKind: 'contact-friendly', label: 'Allied contact', meaning: 'A remembered ally — hollow mark with a bright pip.', svg: svgMark('<path d="M12 3l8 15H4z"/><circle cx="12" cy="13" r="1.8" fill="currentColor" stroke="none"/>') },
      { markKind: 'contact-neutral', label: 'Neutral contact', meaning: 'A remembered ship that is neither friend nor foe.', svg: svgMark('<path d="M12 3l8 15H4z"/>') },
    ],
    marks(model, band, _camera, opts) {
      if (!model || !(model.tracks instanceof Map)) return [];
      const now = finite(model.timeS);
      const bounds = opts.bounds || null;
      const out = [];
      for (const track of model.tracks.values()) {
        if (!track || track.id == null) continue;
        const projected = typeof track.position?.x === 'number' && typeof track.lastSeenS === 'number'
          ? projectTrack(track, now, model.options || {})
          : track;
        const position = projected.position || track.position;
        if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.z)) continue;
        const visibility = (opts.state || opts.player)
          ? chartContactVisibility(opts.state, opts.player, { pos: position }, {})
          : null;
        if (visibility && !visibility.visible) continue;
        const ghost = !!(visibility && visibility.ghost);
        if (!inBounds(position.x, position.z, track.radius, bounds)) continue;
        const reading = contactReading({
          hostile: track.hostile,
          factionId: track.factionId,
          data: (track.metadata && (track.metadata.enemyTypeId || track.metadata.combatJob)) ? track.metadata : {},
        }, opts);
        out.push(makeMark(this, `contact-${reading.stance === 'friendly' ? 'friendly' : reading.stance}`, {
          kind: 'contact',
          featureId: track.id,
          x: position.x,
          z: position.z,
          radius: track.radius,
          // A ghost in the veil carries no identity: no name, no colour claim.
          name: ghost ? null : track.name,
          label: ghost ? 'Contact' : track.name,
          sectorId: track.metadata && track.metadata.sectorId,
          factionId: track.factionId,
          hostile: reading.hostile,
          stance: reading.stance,
          role: reading.role,
          ghost,
          remembered: true,
          confidence: projected.confidence,
          vx: position && projected.velocity ? projected.velocity.x : 0,
          vz: position && projected.velocity ? projected.velocity.z : 0,
          rot: track.heading,
        }));
      }
      const rank = { hostile: 0, friendly: 1, neutral: 2 };
      out.sort((a, b) => (rank[a.stance] ?? 3) - (rank[b.stance] ?? 3)
        || String(a.featureId).localeCompare(String(b.featureId)));
      return out;
    },
  }),
]);

export const CHART_LAYER_IDS = Object.freeze(CHART_LAYERS.map((layer) => layer.id));
export const CHART_LAYER_BY_ID = Object.freeze(Object.fromEntries(CHART_LAYERS.map((layer) => [layer.id, layer])));

export function chartLayerById(id) {
  return CHART_LAYER_BY_ID[String(id)] || null;
}

/** Every mark kind any layer can emit, in layer-table order. */
export function chartMarkKinds(layers = CHART_LAYERS) {
  const out = [];
  for (const layer of layers) for (const row of layer.legend) out.push(row.markKind);
  return out;
}

/** Kinds the model puts on the chart at `band` (chartLod's cumulative bands). */
export function chartKindsAtBand(band) {
  return kindsForBand(band);
}

/**
 * Collect the marks of the registered layers at one band. `opts.layerIds`
 * narrows to a subset (the view's live marks, for instance); `opts.features`
 * feeds the feature-backed layers a pre-filtered feature list (a baked tile's
 * slice); `opts.bounds` is world bounds {minX,maxX,minZ,maxZ}; `opts.state` /
 * `opts.player` turn on the contact visibility rules for remembered contacts;
 * `isFriendly` and `playerFactionId` are the screen's own readings for telling
 * allied contacts from neutral ones; sector fog stays the painters' law.
 */
export function collectChartMarks(model, band, camera, opts = {}) {
  const resolved = resolveChartBand(band, camera);
  const wanted = Array.isArray(opts.layerIds) && opts.layerIds.length ? new Set(opts.layerIds.map(String)) : null;
  const out = [];
  for (const layer of CHART_LAYERS) {
    if (wanted && !wanted.has(layer.id)) continue;
    out.push(...layer.marksFor(model, resolved, camera, opts));
  }
  return out;
}

/** Colour a contact mark wears (the glyph grammar's key) — exported for painters. */
export function contactMarkColour(mark) {
  if (!mark) return TACTICAL_MAP_PALETTE.neutral;
  return contactColour({ stance: mark.stance, role: mark.role });
}
