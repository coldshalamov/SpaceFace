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
//   rumours          purchased frontier rumor search rings     system +
//   lane chatter     lanes the station boards flag as hot      system +
//   convoy raids     the SWITCHBACK coupled-hauler departure   system +
//   world events     sector-clock events, soon / now / just done system +
//   race gates       the gates of the circuit being raced      local +
//   unique wrecks    named wreck bearings you have heard of    system +
//   pallas cache     the Black-Wake weapons-cache ring/fix     system +
//   vesta cache      the Shift-End ore-cache ring/fix          system +
//   trade            best known buy/sell sectors + best margin system only
//   careers          working hulls of the pocket in scope      system only
//
// Marks are plain data — world position, radius, name, stance/role for glyphs,
// and a focusable target ({focusable, focusId, target}) the chart-input job
// steps through. Painting stays with the painters that already own it (the
// baked terrain and live marks in chartView.js, the tokens, labels and shared
// marks in chartMarks.js); this table is the one source for WHAT exists at a band, and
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
import { frontierRumorRecords, TETHYS_BLACK_MARKET_DISCOVERY } from '../../data/frontierRumors.js';
import { zonesForSector } from '../../data/sectorZones.js';
import { sectorGlobalOrigin, sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { SECTORS } from '../../data/sectors.js';
import { PALLAS_HIDDEN_CACHE, normalizePallasHiddenCacheState } from '../../data/pallasHiddenCache.js';
import { VESTA_ORE_CACHE, normalizeVestaOreCacheState } from '../../data/vestaOreCache.js';
import { worldEventsForSector, worldEventOccurrence, worldEventLeadPos } from '../../data/worldEvents.js';
import { knownStationQuotes } from '../marketIntelligence.js';
import { marketRegimeStateFor } from '../../economy/marketModel.js';
import { NPC_JOB_KIND, NPC_JOB_PHASE } from '../../systems/npcJobs.js';
import { entityExists, entityLabel, entitySpanHtml } from '../entityResolver.js';
import { counted } from '../numberFormat.js';
import {
  pirateBaseCandidateForZone,
  routeDangerFeedbackForZone,
  rumorKey,
} from '../../systems/pirateRumor.js';
import { localizeText } from '../../localization/sourceText.js';
import { SWITCHBACK } from '../../features/convoyRaid/catalog.js';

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

function defineLayer({ id, label, meaning, minBand, onlyBand, kinds, legend, marks }) {
  const minRank = chartBandRank(minBand);
  // A zoom-gated overlay (trade, careers): present at exactly one band, absent
  // closer in — the opposite of the cumulative bands every other layer rides.
  const exactBand = onlyBand ? normalizeChartBand(onlyBand) : null;
  return Object.freeze({
    id,
    label,
    meaning,
    minBand,
    onlyBand: exactBand,
    kinds: Object.freeze([...kinds]),
    legend: Object.freeze(legend.map((row) => Object.freeze({ ...row }))),
    visibleAt(band) {
      const resolved = normalizeChartBand(band);
      return exactBand ? resolved === exactBand : chartBandRank(resolved) >= minRank;
    },
    marksFor(model, band, camera, opts = {}) {
      const resolved = resolveChartBand(opts.band != null ? opts.band : band, camera);
      if (exactBand ? resolved !== exactBand : chartBandRank(resolved) < minRank) return [];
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

// ---------------------------------------------------------------------------------------------
// Ported mark producers (fh2-d-chart-port-markers-a) — the pure reads that used to live in
// frontierRumorMapLayer.js, laneChatterMapLayer.js, convoyRaid/mapMarkers.js and racingMap.js,
// folded onto this table: each read below feeds one registered layer further down (rumours,
// lane chatter, convoy raids, race gates) and keeps the exact export shape its existing
// callers (the chart screen's bearings, inspector and zone rows; the race board and HUD
// instruments) already consume, so the marks a pilot sees do not change — only their home does.
// ---------------------------------------------------------------------------------------------

function finitePoint(value) {
  if (!value || !Number.isFinite(Number(value.x)) || !Number.isFinite(Number(value.z))) return null;
  return { x: Number(value.x), z: Number(value.z) };
}

// --- Frontier rumours: pure map projection for purchased frontier rumor cards. Approximate
// records expose a search circle only. They never become a course/autopilot target.
export function frontierRumorMapReadouts(state, sectorId = null) {
  const rows = [];
  for (const record of frontierRumorRecords(state, sectorId)) {
    if (!record || record.phase !== 'rumored') continue;
    const center = finitePoint(record.bearingCenter);
    const radius = Number(record.radius);
    if (!center || !Number.isFinite(radius) || !(radius > 0)) continue;
    const id = String(record.id || '').trim();
    const name = String(record.kindLabel || 'Frontier Rumor').trim();
    if (!id) continue;
    const manualSearch = id === TETHYS_BLACK_MARKET_DISCOVERY.rumorId;
    rows.push({
      // galaxyMap's existing bearing renderer is generic despite the historical field name.
      wreckId: id,
      rumorId: id,
      rumorKind: record.kind,
      name,
      sectorId: record.sectorId,
      phase: 'rumored',
      coordSpace: 'global_v1',
      center,
      radius,
      fixedPos: null,
      courseTarget: null,
      selectable: manualSearch,
      manualSearch,
      courseDisabled: manualSearch,
      statusLabel: 'RUMOR SEARCH',
      objective: manualSearch
        ? `Select the amber ring in ${record.sectorName || record.sectorId}, fly the area manually, and pulse the scanner. No waypoint is set.`
        : `Search the amber ring in ${record.sectorName || record.sectorId}. The card does not set a waypoint.`,
      detail: record.text || 'Approximate frontier intelligence. Find the source in person.',
    });
  }
  return rows.sort((a, b) => a.rumorId.localeCompare(b.rumorId));
}

/**
 * Corroboration groups: two or more live cards whose leadsTo link (their targetId) names the
 * same reach. The chart draws the reasoning — inflow arrows from each member ring converging
 * on a shared patch. A row exposes only what the cards already show: member rumor ids, ring
 * centers and radii, and the precision-weighted convergence point. The target id and any
 * position behind the rings never appear.
 */
export function frontierRumorCorroborations(state, sectorId = null) {
  const groups = new Map();
  for (const record of frontierRumorRecords(state, sectorId)) {
    if (!record || record.phase !== 'rumored') continue;
    const center = finitePoint(record.bearingCenter);
    const radius = Number(record.radius);
    const targetId = String(record.targetId || '').trim();
    const id = String(record.id || '').trim();
    if (!center || !Number.isFinite(radius) || !(radius > 0) || !targetId || !id) continue;
    const key = `${String(record.sectorId || '')}:${targetId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ rumorId: id, center, radius, sectorId: record.sectorId });
  }
  const out = [];
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    members.sort((a, b) => a.rumorId.localeCompare(b.rumorId));
    let wx = 0; let wz = 0; let wsum = 0;
    for (const member of members) {
      const w = 1 / member.radius;
      if (!Number.isFinite(w)) continue;
      wx += member.center.x * w;
      wz += member.center.z * w;
      wsum += w;
    }
    if (!(wsum > 0) || !Number.isFinite(wsum)) continue;
    out.push({
      // The group id is built from the member card ids — never the shared target id.
      id: `corr:${members.map((member) => member.rumorId).join('+')}`,
      sectorId: members[0].sectorId != null ? String(members[0].sectorId) : null,
      memberRumorIds: members.map((member) => member.rumorId),
      memberCount: members.length,
      converge: { x: wx / wsum, z: wz / wsum },
      members,
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Turn a purchased uncertain readout into a selectable map target without granting a course.
 * The exact source stays hidden until physical scanner investigation resolves it.
 */
export function frontierRumorMapTarget(readout) {
  if (!readout || readout.selectable !== true || readout.courseDisabled !== true) return null;
  const center = finitePoint(readout.center);
  const rumorId = String(readout.rumorId || '').trim();
  if (!center || !rumorId) return null;
  return {
    id: rumorId,
    kind: 'rumor',
    rumorId,
    name: String(readout.name || 'Frontier Rumor'),
    sectorId: readout.sectorId || null,
    x: center.x,
    z: center.z,
    center,
    radius: Number.isFinite(Number(readout.radius)) ? Math.max(0, Number(readout.radius)) : 0,
    statusLabel: readout.statusLabel || 'RUMOR SEARCH',
    detail: readout.detail || '',
    objective: readout.objective || '',
    manualSearch: true,
    courseDisabled: true,
  };
}

// --- Lane chatter: the chart reads what the station boards say about a lane. pirateRumor
// (src/systems/pirateRumor.js) is the single writer of lane rumor; this read is pure over
// that owner's own records. It never writes and never invents: a zone the boards never
// flagged, with no live route shift and no suspected base, reads nothing.
function laneChatterCount(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function laneChatterZoneRecord(state, sectorId, zoneId) {
  const zones = state && state.pirateRumor && state.pirateRumor.zones;
  if (!zones || typeof zones !== 'object' || !sectorId || !zoneId) return null;
  const rec = zones[rumorKey(sectorId, zoneId)];
  return rec && typeof rec === 'object' ? rec : null;
}

function laneChatterLine(losses, live) {
  if (live) {
    return losses === 1
      ? localizeText('Station boards flag this lane: 1 hull lost here.')
      : localizeText('Station boards flag this lane: {count} hulls lost here.', { count: losses });
  }
  return losses === 1
    ? localizeText('The boards flagged this lane after 1 loss. The talk has cooled since.')
    : localizeText('The boards flagged this lane after {count} losses. The talk has cooled since.', { count: losses });
}

function laneChatterFeedbackLine(feedback) {
  if (!feedback || feedback.active !== true) return null;
  const danger = Number(feedback.danger) || 0;
  if (danger > 0) {
    return { tone: 'bolder', text: localizeText('Raids went unanswered here: ambushes run bolder and convoys thinner for now.') };
  }
  if (danger < 0) {
    if (feedback.reason === 'leaderCleared') {
      return { tone: 'cleared', text: localizeText('A raider leader fell here: ambushes are thinning and convoys are coming back.') };
    }
    if (feedback.reason === 'counter_intelligence') {
      return { tone: 'intel', text: localizeText('Counter-intelligence on this lane paid off: fewer ambushes and more convoys for now.') };
    }
    return { tone: 'cooling', text: localizeText('This lane is cooling: fewer ambushes for now.') };
  }
  return null;
}

function laneChatterNestLine(candidate) {
  if (!candidate || typeof candidate !== 'object') return null;
  const raids = laneChatterCount(candidate.provenance && candidate.provenance.eventCount);
  const payoff = candidate.payoff || {};
  const salvage = payoff.salvage === true;
  const bounty = payoff.bounty === true;
  const lead = raids >= 2
    ? localizeText('Logged raids: {count} ambushes from the same vectors.', { count: raids })
    : localizeText('Logged raids keep coming from the same vectors.');
  const tail = salvage && bounty
    ? localizeText('A raider nest likely sits near this lane: salvage and a bounty if you find it.')
    : salvage
      ? localizeText('A raider nest likely sits near this lane: salvage if you find it.')
      : bounty
        ? localizeText('A raider nest likely sits near this lane: a bounty if you find it.')
        : localizeText('A raider nest likely sits near this lane.');
  return { raids, text: `${lead} ${tail}` };
}

/**
 * The chart's read of one zone's lane talk, or null when the boards have nothing on it.
 *
 * @returns {null|{
 *   sectorId: string, zoneId: string,
 *   flagged: boolean,   // a board headline went out for this lane at least once
 *   live: boolean,      // flagged and the rumor heat has not decayed away
 *   losses: number,     // hulls the owner logged lost here
 *   feedback: null|{tone: string, text: string},
 *   nest: null|{raids: number, text: string},
 *   lines: string[],    // inspector sentences, strongest first
 *   mapTag: string,     // short canvas suffix for the zone label ('' when none)
 * }}
 */
export function laneChatterForZone(state, sectorId, zoneId) {
  const rec = laneChatterZoneRecord(state, sectorId, zoneId);
  if (!rec) return null;
  // The owner stamps lastHeadlineAt only when the lane actually went out on the wire
  // (pirateRumor._maybeSurface). A record that never crossed the news bar was never heard.
  const flagged = Number.isFinite(rec.lastHeadlineAt) || laneChatterCount(rec.headlineCount) > 0;
  const live = flagged && Number(rec.heat) > 0;
  const losses = Math.max(laneChatterCount(rec.lossCount), laneChatterCount(rec.eventCount));
  const feedback = laneChatterFeedbackLine(routeDangerFeedbackForZone(state, sectorId, zoneId));
  const nest = laneChatterNestLine(pirateBaseCandidateForZone(state, sectorId, zoneId));
  if (!flagged && !feedback && !nest) return null;

  const lines = [];
  if (flagged && losses > 0) lines.push(laneChatterLine(losses, live));
  if (feedback) lines.push(feedback.text);
  if (nest) lines.push(nest.text);
  if (!lines.length) return null;

  let mapTag = '';
  if (live && losses > 0 && nest) mapTag = localizeText('{count} LOST · NEST?', { count: losses });
  else if (live && losses > 0) mapTag = localizeText('{count} LOST', { count: losses });
  else if (nest) mapTag = localizeText('NEST?');

  return {
    sectorId,
    zoneId,
    flagged,
    live,
    losses,
    feedback,
    nest,
    lines,
    mapTag,
  };
}

// --- Convoy raid (SWITCHBACK): chart/discovery surface. The offer itself stays
// proximity-gated in the feature runtime — this only lets a pilot who has reached the
// Ceres Belt see where the coupled freight departs.
export function getSwitchbackMapMarkers(state, sectorId) {
  if (sectorId !== SWITCHBACK.sectorId) return [];
  const reached = state?.world?.currentSectorId === SWITCHBACK.sectorId
    || Number(state?.world?.discovery?.[SWITCHBACK.sectorId]?.visitedCount) > 0;
  if (!reached) return [];
  const settled = (state?.convoyRaid?.receipts || []).length > 0;
  const pos = sectorLocalToGlobalForSector(SWITCHBACK.origin, SWITCHBACK.sectorId);
  return [{
    id: 'switchback_freight_departure',
    kind: 'site',
    label: settled ? 'Freight switchback — settled' : 'Freight switchback — coupled hauler',
    pos: { x: pos.x, z: pos.z },
    sectorId,
    discovered: true,
  }];
}

// --- Racing circuit instrument: a bounded SVG shared by the race board and the flight
// tape. No map/reveal authority; the race-gates layer below is its chart-table form.
const RACING_MAP_NS = 'http://www.w3.org/2000/svg';
export function createRacingMap(gates, label = 'Circuit route', doc = globalThis.document) {
  if (!doc || !Array.isArray(gates) || gates.length < 2) return null;
  const points = gates.filter(p => Number.isFinite(p?.x) && Number.isFinite(p?.z)).slice(0, 128);
  if (points.length < 2) return null;
  const node = (tag, attrs) => {
    const el = doc.createElementNS(RACING_MAP_NS, tag);
    for (const [key, value] of Object.entries(attrs || {})) el.setAttribute(key, String(value));
    return el;
  };
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of points) { minX = Math.min(minX,p.x); maxX = Math.max(maxX,p.x); minZ = Math.min(minZ,p.z); maxZ = Math.max(maxZ,p.z); }
  const scale = Math.min(280 / Math.max(1,maxX-minX), 130 / Math.max(1,maxZ-minZ));
  const cx = (minX+maxX)/2, cz = (minZ+maxZ)/2;
  const x = value => 160+(value-cx)*scale, y = value => 85+(value-cz)*scale;
  const svg = node('svg', { viewBox:'0 0 320 170', role:'img', 'aria-label':label, class:'race-map' });
  // The route is light, not a hairline: a wide dim bloom under the core stroke (ORRERY §3.1 —
  // the bloom is geometry, a second stroke of the same path, never a filter).
  const pointsAttr = points.map(p=>`${x(p.x).toFixed(2)},${y(p.z).toFixed(2)}`).join(' ');
  svg.appendChild(node('polyline', { points:pointsAttr, fill:'none', stroke:'var(--dp-ink-dim)',
    'stroke-width':7, 'stroke-linejoin':'round', 'stroke-linecap':'round', opacity:0.14 }));
  svg.appendChild(node('polyline', { points:pointsAttr, fill:'none', stroke:'var(--dp-ink-dim)',
    'stroke-width':1.8, 'stroke-linejoin':'round' }));
  // The start is a start line: a bar across the course at the first gate, the Hand's amber,
  // with its own bloom — not a bare square.
  const p0 = points[0], p1 = points[1] || points[0];
  const deg = Math.atan2(p1.z - p0.z, p1.x - p0.x) * 180 / Math.PI;
  const startBloom = node('rect', { x:-1.75, y:-7.5, width:3.5, height:15, fill:'var(--dp-lamp)', opacity:0.3,
    transform:`translate(${x(p0.x).toFixed(2)} ${y(p0.z).toFixed(2)}) rotate(${(deg + 90).toFixed(2)})` });
  const start = node('rect', { x:-1.25, y:-6, width:2.5, height:12, fill:'var(--dp-lamp)',
    transform:`translate(${x(p0.x).toFixed(2)} ${y(p0.z).toFixed(2)}) rotate(${(deg + 90).toFixed(2)})` });
  const target = node('circle', { cx:0, cy:0, r:7, fill:'none', stroke:'var(--dp-lamp)', 'stroke-width':2 });
  const player = node('path', { d:'M0 -6 L4 5 L0 3 L-4 5 Z', fill:'var(--dp-ink)', display:'none' });
  svg.append(startBloom, start, target, player);
  target.setAttribute('display', 'none');
  return {
    element: svg,
    update(pos, nextGate, waypoint = null) {
      const g = waypoint || points[Math.max(0, Math.min(points.length-1, nextGate | 0))];
      target.setAttribute('display',''); target.setAttribute('cx',x(g.x).toFixed(2)); target.setAttribute('cy',y(g.z).toFixed(2));
      const p = pos?.pos || pos;
      if (p && Number.isFinite(p.x) && Number.isFinite(p.z)) {
        player.setAttribute('display','');
        player.setAttribute('transform',`translate(${Math.max(8,Math.min(312,x(p.x))).toFixed(2)} ${Math.max(8,Math.min(162,y(p.z))).toFixed(2)}) rotate(${(Number(pos?.rot)||0)*180/Math.PI+90})`);
      } else player.setAttribute('display','none');
    },
  };
}
export function formatRaceTime(value) {
  if (!Number.isFinite(value)) return '—';
  const hundredths = Math.max(0, Math.round(value * 100));
  const minutes = Math.floor(hundredths / 6000);
  const seconds = ((hundredths % 6000)/100).toFixed(2);
  return minutes ? `${minutes}:${seconds.padStart(5,'0')}` : `${seconds}s`;
}

// ---------------------------------------------------------------------------------------------
// Ported mark producers (fh2-d-chart-port-markers-b) — the pure reads that used to live in
// uniqueWreckMapLayer.js, pallasHiddenCacheMapLayer.js, vestaOreCacheMapLayer.js,
// map/chartTradeRead.js and map/careersReadout.js, folded onto this table with their exact
// export shapes kept, so the chart screen's bearings, inspector tabs and trade arrow read the
// same values from their new home. atlasRelief.js (the WebGL terrain wash) is NOT ported: the
// baked terrain layer above supersedes it, and the screen paints its pools and grain itself.
// ---------------------------------------------------------------------------------------------

// --- Unique-wreck bearings: the durable system owns state.player.uniqueWrecks; this only
// projects knowledge the player has actually read. A rumored bearing never exposes exactPos.
const UNIQUE_WRECK_KNOWN_PHASES = new Set(['rumored', 'fixed', 'decision', 'salvaged']);
const UNIQUE_WRECK_FALLBACK_NAME = 'Wreck Bearing';

function uniqueWreckFinitePoint(value) {
  if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.z)) return null;
  return { x: Number(value.x), z: Number(value.z) };
}

function uniqueWreckSafeName(value) {
  const text = String(value || '').replace(/\?+/g, '').replace(/\s+/g, ' ').trim();
  return text || UNIQUE_WRECK_FALLBACK_NAME;
}

function uniqueWreckBearingRecords(state) {
  const bearings = state && state.player && state.player.uniqueWrecks
    && state.player.uniqueWrecks.bearings;
  if (!bearings || typeof bearings !== 'object') return [];
  if (typeof bearings.values === 'function') return Array.from(bearings.values());
  return Object.values(bearings);
}

function uniqueWreckPhaseLanguage(phase, name, receipt) {
  if (phase === 'rumored') return {
    statusLabel: 'SEARCH AREA',
    objective: `Search the amber ring for ${name}. Pulse scanner to resolve it.`,
    detail: 'Approximate bearing only. The exact wreck remains unknown.',
  };
  if (phase === 'fixed') return {
    statusLabel: 'WRECK FIXED',
    objective: `Set the amber bearing. Reach and recover ${name}.`,
    detail: 'Named physical wreck fixed by scanner.',
  };
  if (phase === 'decision') return {
    statusLabel: 'RECOVERY DECISION',
    objective: `Choose whether to claim or hand over ${name}.`,
    detail: 'Recovery complete. Named rewards remain withheld until you choose.',
  };
  return {
    statusLabel: 'OUTCOME RECORDED',
    objective: receipt?.title || `${name} recovery closed.`,
    detail: receipt?.detail || 'Recovery choice saved. No duplicate collection.',
  };
}

/**
 * Map-safe unique-wreck knowledge for one sector. Rumored records expose only
 * {center,radius}; fixed/salvaged records may additionally expose the durable global_v1
 * fixed point and a canonical galaxyMap course target. Fresh clones: canvas/model
 * consumers cannot mutate save state by accident.
 */
export function uniqueWreckMapReadouts(state, sectorId = null) {
  const wantedSector = sectorId == null ? null : String(sectorId);
  const rows = [];

  for (const record of uniqueWreckBearingRecords(state)) {
    if (!record || typeof record !== 'object') continue;
    const wreckId = String(record.wreckId || '').trim();
    const recordSectorId = String(record.sectorId || '').trim();
    const phase = String(record.phase || '').trim();
    const center = uniqueWreckFinitePoint(record.bearingCenter);
    const radius = Number(record.radius);
    if (!wreckId || !recordSectorId || !UNIQUE_WRECK_KNOWN_PHASES.has(phase) || !center || !(radius > 0)) continue;
    if (wantedSector && recordSectorId !== wantedSector) continue;

    const name = uniqueWreckSafeName(record.name);
    const fixedPos = phase === 'rumored' ? null : uniqueWreckFinitePoint(record.fixedPos);
    const courseTarget = phase === 'fixed' && fixedPos ? {
      kind: 'bearing',
      id: wreckId,
      name,
      x: fixedPos.x,
      z: fixedPos.z,
    } : null;

    const language = uniqueWreckPhaseLanguage(phase, name, record.rewardReceipt);
    rows.push({
      wreckId,
      name,
      sectorId: recordSectorId,
      phase,
      coordSpace: 'global_v1',
      center,
      radius,
      fixedPos,
      courseTarget,
      ...language,
    });
  }

  return rows.sort((a, b) => a.wreckId.localeCompare(b.wreckId));
}

// --- Pallas black-wake cache: the wreck clue exposes an approximate ring. Only physical
// cache investigation exposes a fixed return/course point; never derived from authored POIs.
export function pallasHiddenCacheMapReadouts(state, sectorId = null) {
  const own = normalizePallasHiddenCacheState(state && state.world && state.world.pallasHiddenCache);
  if (own.phase === 'unfound' || !own.search) return [];
  if (sectorId != null && String(sectorId) !== PALLAS_HIDDEN_CACHE.sectorId) return [];
  const center = finitePoint(own.search.center);
  if (!center) return [];
  const fixedPos = own.phase === 'searching' ? null : finitePoint(own.cache && own.cache.fixedPos);
  const terminal = ['recovered', 'reported', 'criminal_used'].includes(own.phase);
  const statusLabel = own.phase === 'searching' ? 'BLACK-WAKE SEARCH'
    : own.phase === 'choice' ? 'CACHE DECISION'
      : terminal ? 'CACHE RECORDED' : 'CACHE FIXED';
  return [{
    wreckId: own.recordId,
    cacheRecordId: own.recordId,
    name: 'Black-Wake Weapons Cache',
    sectorId: PALLAS_HIDDEN_CACHE.sectorId,
    phase: own.phase,
    coordSpace: 'global_v1',
    center,
    radius: fixedPos ? 0 : Math.max(1, Number(own.search.radius) || PALLAS_HIDDEN_CACHE.searchRadiusWu),
    fixedPos,
    manualSearch: !fixedPos,
    courseDisabled: !fixedPos,
    selectable: true,
    statusLabel,
    objective: fixedPos
      ? 'Set a return course to the physically fixed cache.'
      : 'Fly the black-wake search patch manually and pulse the scanner for the sealed weapons cache.',
    detail: fixedPos
      ? `Physical cache fixed. Disposition: ${String(own.choiceId || 'awaiting choice').replace(/_/g, ' ')}.`
      : 'A manifest fragment from Pirate Wreckage narrowed the cache to an approximate ring. No waypoint has been set.',
    courseTarget: fixedPos ? {
      kind: 'bearing',
      id: own.recordId,
      name: 'Black-Wake Weapons Cache',
      x: fixedPos.x,
      z: fixedPos.z,
    } : null,
  }];
}

export function pallasHiddenCacheMapTarget(readout) {
  if (!readout || readout.cacheRecordId !== PALLAS_HIDDEN_CACHE.recordId
    || readout.selectable !== true || readout.courseDisabled !== true) return null;
  const center = finitePoint(readout.center);
  if (!center) return null;
  return {
    id: readout.cacheRecordId,
    kind: 'bearing',
    name: readout.name,
    sectorId: readout.sectorId,
    x: center.x,
    z: center.z,
    center,
    radius: readout.radius,
    statusLabel: readout.statusLabel,
    detail: readout.detail,
    objective: readout.objective,
    manualSearch: true,
    courseDisabled: true,
  };
}

// --- Vesta shift-end ore cache: the relay clue exposes an approximate ring. Only physical
// cache investigation exposes a fixed return/course point; never inferred from authored POIs.
export function vestaOreCacheMapReadouts(state, sectorId = null) {
  const own = normalizeVestaOreCacheState(state && state.world && state.world.vestaOreCache);
  if (own.phase === 'unfound' || !own.search) return [];
  if (sectorId != null && String(sectorId) !== VESTA_ORE_CACHE.sectorId) return [];
  const center = finitePoint(own.search.center);
  if (!center) return [];
  const fixedPos = own.phase === 'searching' ? null : finitePoint(own.cache && own.cache.fixedPos);
  const terminal = ['preserved', 'reported', 'taken'].includes(own.phase);
  const statusLabel = own.phase === 'searching' ? 'RESIDUE SEARCH'
    : own.phase === 'choice' ? 'CACHE DECISION'
      : terminal ? 'CACHE RECORDED' : 'CACHE FIXED';
  return [{
    wreckId: own.recordId,
    cacheRecordId: own.recordId,
    name: 'Shift-End Ore Cache',
    sectorId: VESTA_ORE_CACHE.sectorId,
    phase: own.phase,
    coordSpace: 'global_v1',
    center,
    radius: fixedPos ? 0 : Math.max(1, Number(own.search.radius) || VESTA_ORE_CACHE.searchRadiusWu),
    fixedPos,
    manualSearch: !fixedPos,
    courseDisabled: !fixedPos,
    selectable: true,
    statusLabel,
    objective: fixedPos
      ? 'Set a return course to the physically fixed cache.'
      : 'Fly the residue patch manually and pulse the scanner for the sealed ore mass.',
    detail: fixedPos
      ? `Physical cache fixed. Disposition: ${String(own.choiceId || 'awaiting choice').replace(/_/g, ' ')}.`
      : 'Ore residue recovered from the Slag-Choir Relay. The ring is approximate and sets no waypoint.',
    courseTarget: fixedPos ? {
      kind: 'bearing',
      id: own.recordId,
      name: 'Shift-End Ore Cache',
      x: fixedPos.x,
      z: fixedPos.z,
    } : null,
  }];
}

export function vestaOreCacheMapTarget(readout) {
  if (!readout || readout.cacheRecordId !== VESTA_ORE_CACHE.recordId
    || readout.selectable !== true || readout.courseDisabled !== true) return null;
  const center = finitePoint(readout.center);
  if (!center) return null;
  return {
    id: readout.cacheRecordId,
    kind: 'bearing',
    name: readout.name,
    sectorId: readout.sectorId,
    x: center.x,
    z: center.z,
    center,
    radius: readout.radius,
    statusLabel: readout.statusLabel,
    detail: readout.detail,
    objective: readout.objective,
    manualSearch: true,
    courseDisabled: true,
  };
}

// --- Trade read: the chart's one read of prices. Reads the player's market memory (one
// remembered quote per station); the chart never reads economy state directly. When the
// price model lands, only this read changes — it returns the same shape.
// sectorTradeRead(state, commodityId, sectors) -> { bySector, arrow } where bySector rows
// carry {buy, buyStationId, sell, sellStationId, trend, regime, regimeLabel} and arrow is
// the best place to buy -> best place to sell ({from,to,buy,sell,margin}) or null.
function tradeStationSectorIndex(sectors) {
  const index = new Map();
  for (const sector of sectors || []) {
    for (const station of (sector && sector.stations) || []) {
      if (station && station.id) index.set(String(station.id), sector.id);
    }
  }
  return index;
}

function tradeTrendOf(quote, raw) {
  // Market memory keeps no previous price today; prevSell is the field it will read.
  const prev = Number(raw && raw.prevSell);
  const now = Number(quote && quote.sell);
  if (!Number.isFinite(prev) || !Number.isFinite(now) || prev <= 0) return null;
  const delta = (now - prev) / prev;
  if (delta > 0.03) return 'rising';
  if (delta < -0.03) return 'falling';
  return 'flat';
}

/** Map a live market regime to the chart's three trend arrows. */
export function regimeToTrend(kind) {
  if (kind === 'climb' || kind === 'squeeze') return 'rising';
  if (kind === 'slide' || kind === 'glut') return 'falling';
  if (kind === 'steady' || kind === 'swing') return 'flat';
  return null;
}

export function sectorTradeRead(state, commodityId, sectors) {
  const bySector = new Map();
  const memory = state && state.player && state.player.marketMemory;
  if (!memory || !commodityId) return { bySector, arrow: null };
  const nowS = Math.max(0, Number(state && state.simTime) || 0);
  const where = tradeStationSectorIndex(sectors);
  for (const quote of knownStationQuotes(memory, commodityId, nowS) || []) {
    const sectorId = where.get(String(quote.stationId));
    if (!sectorId) continue;
    const raw = memory[quote.stationId] && memory[quote.stationId][commodityId];
    let row = bySector.get(sectorId);
    if (!row) { row = { buy: null, buyStationId: null, sell: null, sellStationId: null, trend: null, regime: null, regimeLabel: null }; bySector.set(sectorId, row); }
    if (quote.buy != null && (row.buy == null || quote.buy < row.buy)) { row.buy = quote.buy; row.buyStationId = quote.stationId; }
    if (quote.sell != null && (row.sell == null || quote.sell > row.sell)) {
      row.sell = quote.sell; row.sellStationId = quote.stationId;
      const regimeState = state ? marketRegimeStateFor(state, quote.stationId, commodityId, nowS) : null;
      row.trend = regimeToTrend(regimeState && regimeState.kind) || tradeTrendOf(quote, raw);
      row.regime = (regimeState && regimeState.kind) || null;
      row.regimeLabel = (regimeState && regimeState.label) || null;
    }
  }
  let cheapest = null;
  let dearest = null;
  for (const [sectorId, row] of bySector) {
    if (row.buy != null && (!cheapest || row.buy < cheapest.buy)) cheapest = { sectorId, buy: row.buy };
    if (row.sell != null && (!dearest || row.sell > dearest.sell)) dearest = { sectorId, sell: row.sell };
  }
  const arrow = cheapest && dearest && cheapest.sectorId !== dearest.sectorId && dearest.sell > cheapest.buy
    ? { from: cheapest.sectorId, to: dearest.sectorId, buy: cheapest.buy, sell: dearest.sell, margin: dearest.sell - cheapest.buy }
    : null;
  return { bySector, arrow };
}

// --- Careers: the NPC career roster as a pure read for the chart. Read-only over
// state.npcJobs (the runtime is its single writer); roles/phases render only through
// phrase banks keyed by the kernel's frozen enums, and unknown kinds render nothing.
const CAREER_ROLE_PHRASES = {
  [NPC_JOB_KIND.MINER]: 'Miner',
  [NPC_JOB_KIND.HAULER]: 'Hauler',
  [NPC_JOB_KIND.PATROL]: 'Patrol',
  [NPC_JOB_KIND.SURVEYOR]: 'Surveyor',
  [NPC_JOB_KIND.SALVOR]: 'Salvor',
  [NPC_JOB_KIND.TENDER]: 'Tender',
};

const CAREER_PHASE_PHRASES = {
  [NPC_JOB_PHASE.COMMISSION]: 'Commissioning',
  [NPC_JOB_PHASE.DEPART]: 'Departing',
  [NPC_JOB_PHASE.TRANSIT]: 'In transit',
  [NPC_JOB_PHASE.APPROACH]: 'Approaching',
  [NPC_JOB_PHASE.WORK]: 'Working',
  [NPC_JOB_PHASE.LOAD]: 'Loading',
  [NPC_JOB_PHASE.UNLOAD]: 'Unloading',
  [NPC_JOB_PHASE.RETURN]: 'Returning',
  [NPC_JOB_PHASE.HOLD]: 'Holding the beat',
  [NPC_JOB_PHASE.FLEE]: 'Fleeing',
  [NPC_JOB_PHASE.COMPLETE]: 'Run complete',
};

const CAREER_ROLE_ORDER = Object.values(NPC_JOB_KIND);

function careerEscapeHtml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Authored waypoint labels are snake_case ids; capitalise so a route label reads as a place. */
function careerPlaceLabel(label) {
  return String(label).replace(/_/g, ' ')
    .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

/**
 * A route waypoint's `targetRef` names live world authority. Only `station:<id>…` and
 * `dest:<stationId>` name a station the resolver understands; the candidate must still
 * resolve, or there is no door.
 */
function careerStationRefFromTargetRef(ref) {
  if (typeof ref !== 'string') return null;
  const cut = ref.indexOf(':');
  if (cut < 1) return null;
  const type = ref.slice(0, cut);
  if (type !== 'station' && type !== 'dest') return null;
  const stationId = ref.slice(cut + 1).split(':')[0];
  if (!stationId) return null;
  const candidate = 'station:' + stationId;
  return entityExists(candidate) ? candidate : null;
}

function careerLiveEntityOf(state, entry) {
  if (!entry || entry.entityId == null || !state || !state.entities || typeof state.entities.get !== 'function') {
    return null;
  }
  const entity = state.entities.get(entry.entityId);
  return entity && entity.alive !== false ? entity : null;
}

function careerRow(state, jobId, entry) {
  const job = entry && entry.job;
  if (!job) return null; // a shape the runtime never writes: not a worker, not an error, nothing
  if (job.corrupt === true) return { corrupt: true, jobId };
  const role = CAREER_ROLE_PHRASES[job.kind];
  if (!role) return { corrupt: false, jobId }; // unknown kind: no honest role, never listed

  const entity = careerLiveEntityOf(state, entry);
  const data = (entity && entity.data) || null;

  const factionRef = data && data.factionId ? 'faction:' + data.factionId : null;
  const hullRef = data && data.defId ? 'hull:' + data.defId : null;

  const stationRefs = [];
  for (const waypoint of Array.isArray(job.route) ? job.route : []) {
    const ref = waypoint && careerStationRefFromTargetRef(waypoint.targetRef);
    if (ref && !stationRefs.includes(ref)) stationRefs.push(ref);
  }
  const currentWaypoint = Array.isArray(job.route) && Number.isInteger(job.routeIndex)
    ? job.route[job.routeIndex]
    : null;
  const siteLabel = currentWaypoint && currentWaypoint.label ? careerPlaceLabel(currentWaypoint.label) : null;

  return {
    corrupt: false,
    jobId: String(job.id || jobId),
    kind: job.kind,
    role,
    phasePhrase: CAREER_PHASE_PHRASES[job.phase] || null,
    loopCount: Number.isInteger(job.loopCount) ? job.loopCount : 0,
    stationRefs,
    siteLabel,
    hullRef: hullRef && entityLabel(hullRef) ? hullRef : null,
    factionRef: factionRef && entityLabel(factionRef) ? factionRef : null,
    workerName: data && typeof data.name === 'string' && data.name ? data.name : null,
    // The live hull's global position, for the careers layer; null when the job runs
    // virtual (no hull in the sector), exactly as its hull/faction doors go missing.
    pos: entity && entity.pos && Number.isFinite(Number(entity.pos.x)) && Number.isFinite(Number(entity.pos.z))
      ? { x: Number(entity.pos.x), z: Number(entity.pos.z) }
      : null,
  };
}

/**
 * careersForSector(state, sectorId) -> frozen roster record.
 * status 'denied' | 'loading' | 'empty' | 'error' | 'ready'; rows ordered by trade then id.
 */
export function careersForSector(state, sectorId) {
  if (!sectorId) {
    return Object.freeze({
      status: 'denied', sectorId: null, rows: [], corruptCount: 0,
      reason: 'No pocket in frame — select a sector to read who works it.',
    });
  }
  const byId = state && state.npcJobs && state.npcJobs.byId;
  if (!byId || typeof byId !== 'object') {
    return Object.freeze({
      status: 'loading', sectorId, rows: [], corruptCount: 0,
      reason: 'Career ledger not started — working hulls begin taking jobs as sectors activate.',
    });
  }

  const rows = [];
  let corruptCount = 0;
  for (const jobId of Object.keys(byId)) {
    const entry = byId[jobId];
    if (!entry || entry.sectorId !== sectorId) continue;
    const row = careerRow(state, jobId, entry);
    if (!row) continue;
    if (row.corrupt) { corruptCount += 1; continue; }
    if (row.role) rows.push(row);
  }
  rows.sort((a, b) => {
    const ka = CAREER_ROLE_ORDER.indexOf(a.kind);
    const kb = CAREER_ROLE_ORDER.indexOf(b.kind);
    if (ka !== kb) return (ka < 0 ? 99 : ka) - (kb < 0 ? 99 : kb);
    return a.jobId < b.jobId ? -1 : a.jobId > b.jobId ? 1 : 0;
  });

  if (!rows.length && corruptCount) {
    return Object.freeze({
      status: 'error', sectorId, rows: [], corruptCount,
      reason: `${counted(corruptCount, 'career record', 'career records')} unreadable — the pocket's working hulls will list as their records recover.`,
    });
  }
  if (!rows.length) {
    return Object.freeze({
      status: 'empty', sectorId, rows: [], corruptCount: 0,
      reason: 'No careers on record here — working hulls take jobs when this pocket is active.',
    });
  }
  return Object.freeze({
    status: 'ready', sectorId, rows, corruptCount,
    reason: `${counted(rows.length, 'career', 'careers')} at work in this pocket.`,
  });
}

/** Availability sentence for the tab strip (`available` + a `reason` in BOTH states). */
export function careersTabAvailability(state, sectorId) {
  const roster = careersForSector(state, sectorId);
  return Object.freeze({ available: roster.status === 'ready', reason: roster.reason, roster });
}

function careerDoorSpan(ref, escapedFallback) {
  const label = entityLabel(ref);
  if (!label) return escapedFallback || '';
  return entitySpanHtml(ref, careerEscapeHtml(label));
}

function careerRowHtml(row) {
  const place = []
    .concat(row.stationRefs.map((ref) => careerDoorSpan(ref, null)))
    .concat(row.siteLabel ? [careerEscapeHtml(row.siteLabel)] : [])
    .filter(Boolean)
    .join(' · ');
  const who = []
    .concat(row.workerName ? [careerEscapeHtml(row.workerName)] : [])
    .concat(row.hullRef ? [careerDoorSpan(row.hullRef, null)] : [])
    .concat(row.factionRef ? [careerDoorSpan(row.factionRef, null)] : [])
    .filter(Boolean)
    .join(' · ');
  const phase = row.phasePhrase ? `<span class="gm-career__phase">${careerEscapeHtml(row.phasePhrase)}</span>` : '';
  return `
      <div class="gm-career" data-career-kind="${careerEscapeHtml(row.kind)}"${row.phasePhrase ? ` data-career-phase="${careerEscapeHtml(row.phasePhrase)}"` : ''}>
        <div class="gm-career__head">
          <span class="gm-career__role">${careerEscapeHtml(row.role)}</span>
          ${phase}
          <span class="gm-career__fig">${counted(row.loopCount, 'circuit', 'circuits')}</span>
        </div>
        ${place ? `<div class="gm-career__place">${place}</div>` : ''}
        ${who ? `<div class="gm-career__who">${who}</div>` : ''}
      </div>`;
}

/** The Careers tab body, all four data states included. Pure string for the Chart's innerHTML path. */
export function careersTabHtml(state, sectorId) {
  const roster = careersForSector(state, sectorId);
  if (roster.status !== 'ready') {
    const title = { denied: 'Careers', loading: 'Careers', empty: 'Careers', error: 'Careers' }[roster.status] || 'Careers';
    return `<div class="gm-ins-section"><div class="gm-ins-title">${title}</div>
      <div class="gm-ins-note">${careerEscapeHtml(roster.reason)}</div></div>`;
  }
  const sectorLabel = entityLabel('sector:' + roster.sectorId);
  const sectorDoor = sectorLabel
    ? entitySpanHtml('sector:' + roster.sectorId, careerEscapeHtml(sectorLabel))
    : careerEscapeHtml(roster.sectorId);
  const corruptLine = roster.corruptCount
    ? `<div class="gm-ins-note">${careerEscapeHtml(
      `${counted(roster.corruptCount, 'career record', 'career records')} unreadable — not listed.`)}</div>`
    : '';
  return `
      <div class="gm-ins-section">
        <div class="gm-ins-kind">Working the pocket</div>
        <div class="gm-ins-target-name">${sectorDoor}</div>
        <div class="gm-ins-row"><span>Careers</span><span class="gm-ins-row-val gm-fig">${roster.rows.length} on record</span></div>
      </div>
      <div class="gm-ins-section">
        <div class="gm-ins-title">Who is working here</div>
        ${roster.rows.map(careerRowHtml).join('')}
        ${corruptLine}
      </div>`;
}

/** One-line Overview presence: the pocket's trades at a glance, rendered only when ready. */
export function careersOverviewLineHtml(state, sectorId) {
  const roster = careersForSector(state, sectorId);
  if (roster.status !== 'ready' || !roster.rows.length) return '';
  const trades = [];
  for (const row of roster.rows) {
    if (!trades.includes(row.role)) trades.push(row.role);
  }
  const sectorLabel = entityLabel('sector:' + roster.sectorId);
  const door = sectorLabel
    ? entitySpanHtml('sector:' + roster.sectorId, careerEscapeHtml(sectorLabel))
    : careerEscapeHtml(roster.sectorId);
  return `
      <div class="gm-ins-section">
        <div class="gm-ins-title">Working this pocket</div>
        <div class="gm-career__place">${door} · ${careerEscapeHtml(trades.join(' · '))}</div>
        <div class="gm-ins-note">${counted(roster.rows.length, 'career', 'careers')} on record — the Careers tab lists role, place and each worker.</div>
      </div>`;
}

export const CHART_LAYERS = Object.freeze([
  defineLayer({
    id: 'terrain',
    label: 'Terrain',
    meaning: 'The shape of the place: sector basins, the lanes between them, and where holders meet.',
    minBand: 'system',
    kinds: ['sector', 'lane'],
    legend: [
      { markKind: 'sector', label: 'Sector', meaning: 'A named region of space; its holder’s hue pools inside the rim.', svg: svgMark('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"/>') },
      { markKind: 'lane', label: 'Lane', meaning: 'A travelled route between neighbouring sectors, drawn as a solid line.', svg: svgMark('<path d="M4 19 L10 12 L15 15 L20 5"/><circle cx="4" cy="19" r="1.8"/><circle cx="20" cy="5" r="1.8"/>') },
      // The dashed amber line the Map screen draws from the ship to a tracked objective (galaxyMap's
      // objective route, from chartObjective's one route source). The screen draws it and no layer
      // emits a mark for it, so this row only keys the style: the same path as Lane, dashed.
      { markKind: 'course', label: 'Course to objective', meaning: 'A dashed line from your ship through the sectors the autopilot would fly to your tracked objective. Solid lines are lanes you already know.', svg: svgMark('<path d="M4 19 L10 12 L15 15 L20 5" stroke-dasharray="2.4 4.2"/><circle cx="4" cy="19" r="1.8"/><circle cx="20" cy="5" r="1.8"/>') },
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
  // Ported marks (fh2-d-chart-port-markers-a): each layer reads the same live state the
  // old map modules read, via opts.state (plus opts.sectorId / opts.zones / opts.raceGates
  // narrowing), so collectChartMarks emits them wherever the screen asks. The screen's own
  // painters still draw the rich forms (amber rumor rings with inflow arrows, zone tags,
  // circuit-site tokens) from the producer reads above; these layers are the one table's
  // record of the same marks, with their legend rows.
  defineLayer({
    id: 'rumours',
    label: 'Rumours',
    meaning: 'Purchased frontier cards: an amber ring where the lead says to search. The card never sets a waypoint.',
    minBand: 'system',
    kinds: ['rumor', 'rumor-corroboration'],
    legend: [
      { markKind: 'rumor', label: 'Rumor search ring', meaning: 'A purchased frontier card’s approximate search area — fly it and pulse the scanner. No waypoint is set.', svg: svgMark('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"/>') },
      { markKind: 'rumor-corroboration', label: 'Corroborated reach', meaning: 'Two or more cards name the same reach: the shared patch where their rings converge.', svg: svgMark('<path d="M4 4l5 5M20 4l-5 5M12 19v-4"/><circle cx="12" cy="12" r="2.4"/>') },
    ],
    marks(model, band, _camera, opts) {
      const state = opts.state || null;
      if (!state) return [];
      const sectorId = opts.sectorId != null ? opts.sectorId : ((model && model.sectorId) || null);
      const bounds = opts.bounds || null;
      const out = [];
      for (const readout of frontierRumorMapReadouts(state, sectorId)) {
        if (!inBounds(readout.center.x, readout.center.z, readout.radius, bounds)) continue;
        out.push(makeMark(this, 'rumor', {
          kind: 'rumor',
          featureId: `rumor:${readout.rumorId}`,
          x: readout.center.x,
          z: readout.center.z,
          radius: readout.radius,
          name: readout.name,
          label: readout.name,
          sectorId: readout.sectorId,
        }));
      }
      for (const group of frontierRumorCorroborations(state, sectorId)) {
        const patchRadius = group.members.reduce((m, member) => Math.min(m, member.radius), Infinity);
        if (!Number.isFinite(patchRadius) || !inBounds(group.converge.x, group.converge.z, patchRadius, bounds)) continue;
        out.push(makeMark(this, 'rumor-corroboration', {
          kind: 'rumor-corroboration',
          featureId: group.id,
          x: group.converge.x,
          z: group.converge.z,
          radius: patchRadius,
          name: 'Corroborated reach',
          label: 'Corroborated reach',
          sectorId: group.sectorId,
          count: group.memberCount,
        }));
      }
      return out;
    },
  }),
  defineLayer({
    id: 'lane-chatter',
    label: 'Lane chatter',
    meaning: 'What the station boards say about a lane: flagged losses, a cooling warning, or a suspected raider nest.',
    minBand: 'system',
    kinds: ['lane-chatter'],
    legend: [
      { markKind: 'lane-chatter', label: 'Lane trouble', meaning: 'The boards flag this lane — the tag counts hulls lost here, or marks a suspected raider nest.', svg: svgMark('<path d="M12 4 L21 20 H3 Z"/><path d="M12 10v4.5M12 17.3v.4"/>') },
    ],
    marks(model, band, _camera, opts) {
      const state = opts.state || null;
      if (!state) return [];
      const sectorId = opts.sectorId != null ? opts.sectorId
        : ((model && model.sectorId) || (state.world && state.world.currentSectorId) || null);
      if (!sectorId) return [];
      const zones = Array.isArray(opts.zones) ? opts.zones : zonesForSector(sectorId);
      const bounds = opts.bounds || null;
      const out = [];
      for (const zone of zones) {
        if (!zone || !zone.id) continue;
        const chatter = laneChatterForZone(state, sectorId, zone.id);
        // Only a read with a canvas tag is a mark: a live flag, or a suspected nest
        // (cooled or not). A cooled warning with no nest stays on the zone's record.
        if (!chatter || !chatter.mapTag) continue;
        const center = finitePoint(zone.center) || { x: 0, z: 0 };
        const global = sectorLocalToGlobalForSector(center, sectorId);
        const radius = Math.max(0, finite(zone.radius));
        if (!inBounds(global.x, global.z, radius, bounds)) continue;
        out.push(makeMark(this, 'lane-chatter', {
          kind: 'zone',
          featureId: `lane-chatter:${sectorId}:${zone.id}`,
          x: global.x,
          z: global.z,
          radius,
          name: zone.name || zone.id,
          label: `${zone.name || zone.id} · ${chatter.mapTag}`,
          sectorId,
          hostile: chatter.live,
          count: chatter.losses,
        }));
      }
      return out;
    },
  }),
  defineLayer({
    id: 'convoy-raids',
    label: 'Convoy raids',
    meaning: 'Where the SWITCHBACK coupled freight departs in the Ceres Belt — escort it or work its couplers.',
    minBand: 'system',
    kinds: ['convoy-raid'],
    legend: [
      { markKind: 'convoy-raid', label: 'Convoy raid', meaning: 'The SWITCHBACK coupled hauler departs here — escort the freight, or split the train for salvage.', svg: svgMark('<path d="M4 17h16M6 17v-6h4v6M12 17V8h4v9M3 21h18"/>') },
    ],
    marks(model, band, _camera, opts) {
      const state = opts.state || null;
      if (!state) return [];
      const sectorId = opts.sectorId != null ? opts.sectorId
        : ((model && model.sectorId) || SWITCHBACK.sectorId);
      const bounds = opts.bounds || null;
      const out = [];
      for (const marker of getSwitchbackMapMarkers(state, sectorId)) {
        if (!inBounds(marker.pos.x, marker.pos.z, 0, bounds)) continue;
        out.push(makeMark(this, 'convoy-raid', {
          kind: 'convoy-raid',
          featureId: marker.id,
          x: marker.pos.x,
          z: marker.pos.z,
          radius: 0,
          name: marker.label,
          label: marker.label,
          showLabel: true,
          sectorId: marker.sectorId,
        }));
      }
      return out;
    },
  }),
  defineLayer({
    id: 'world-events',
    label: 'World events',
    meaning: 'What the sector is doing without you: a crossing, a sweep, a shift change. The mark sits where it is happening.',
    minBand: 'system',
    kinds: ['world-event'],
    legend: [
      { markKind: 'world-event', label: 'World event', meaning: 'Something the sector does on its own clock: soon, now, or just done.', svg: svgMark('<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>') },
    ],
    marks(model, band, _camera, opts) {
      const state = opts.state || null;
      if (!state) return [];
      const sectorId = opts.sectorId != null ? opts.sectorId
        : ((model && model.sectorId) || state.world?.currentSectorId);
      if (!sectorId) return [];
      const reached = state.world?.currentSectorId === sectorId
        || Number(state.world?.discovery?.[sectorId]?.visitedCount) > 0;
      if (!reached) return [];
      const now = Number(state.simTime) || 0;
      const bounds = opts.bounds || null;
      const out = [];
      for (const row of worldEventsForSector(sectorId)) {
        const occ = worldEventOccurrence(row, now);
        if (!occ || row.chart[occ.phase] == null) continue;
        const local = worldEventLeadPos(row, now);
        if (!local) continue;
        const pos = sectorLocalToGlobalForSector(local, sectorId);
        if (!inBounds(pos.x, pos.z, 0, bounds)) continue;
        out.push(makeMark(this, 'world-event', {
          kind: 'world-event',
          featureId: 'world-event:' + occ.key,
          x: pos.x,
          z: pos.z,
          radius: 0,
          name: row.name,
          label: row.chart[occ.phase],
          showLabel: true,
          sectorId,
        }));
      }
      return out;
    },
  }),
  defineLayer({
    id: 'race-gates',
    label: 'Race gates',
    meaning: 'The gates of the circuit being raced: a start line, then the gates in order.',
    minBand: 'local',
    kinds: ['race-gate', 'race-start'],
    legend: [
      { markKind: 'race-start', label: 'Race start', meaning: 'The start line of the circuit — cross the gates in order from here.', svg: svgMark('<path d="M12 3v18M8 6h8M8 10h8M8 14h8M8 18h8"/>') },
      { markKind: 'race-gate', label: 'Race gate', meaning: 'A gate on the circuit — the next one is the one to take.', svg: svgMark('<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/>') },
    ],
    marks(model, band, _camera, opts) {
      const gates = Array.isArray(opts.raceGates) ? opts.raceGates : [];
      const bounds = opts.bounds || null;
      const out = [];
      gates.forEach((gate, index) => {
        if (!gate || !Number.isFinite(Number(gate.x)) || !Number.isFinite(Number(gate.z))) return;
        const x = Number(gate.x); const z = Number(gate.z);
        if (!inBounds(x, z, 0, bounds)) return;
        const isStart = index === 0;
        out.push(makeMark(this, isStart ? 'race-start' : 'race-gate', {
          kind: 'race-gate',
          featureId: `race-gate:${index}`,
          x,
          z,
          radius: 0,
          name: isStart ? 'Start' : `Gate ${index + 1}`,
          label: isStart ? 'Start' : `Gate ${index + 1}`,
          showLabel: true,
          sectorId: opts.sectorId || null,
          current: false,
        }));
      });
      return out;
    },
  }),
  // Ported marks (fh2-d-chart-port-markers-b): unique-wreck bearings and the two
  // hidden caches are search rings that resolve to a fixed point, drawn with the
  // terrain like the rumours above. Trade and careers are sector-scale reads: they
  // ride the table as zoom-gated overlays at the system band only (the galaxy/system
  // framing), and leave the chart as you zoom to mid and local.
  defineLayer({
    id: 'unique-wrecks',
    label: 'Unique wrecks',
    meaning: 'Named wrecks you have heard of: an amber search ring until your scanner fixes the hull.',
    minBand: 'system',
    kinds: ['unique-wreck'],
    legend: [
      { markKind: 'unique-wreck', label: 'Unique wreck', meaning: 'A named wreck bearing — search the ring and pulse the scanner; once fixed, set a course to it.', svg: svgMark('<path d="M4 15l7-8 9 3-4 8-7 1z"/><path d="M9 11l3 3"/>') },
    ],
    marks(model, band, _camera, opts) {
      const state = opts.state || null;
      if (!state) return [];
      const sectorId = opts.sectorId != null ? opts.sectorId : ((model && model.sectorId) || null);
      const bounds = opts.bounds || null;
      const out = [];
      for (const readout of uniqueWreckMapReadouts(state, sectorId)) {
        const pos = readout.fixedPos || readout.center;
        const radius = readout.fixedPos ? 0 : readout.radius;
        if (!inBounds(pos.x, pos.z, radius, bounds)) continue;
        out.push(makeMark(this, 'unique-wreck', {
          kind: 'unique-wreck',
          featureId: `unique-wreck:${readout.wreckId}`,
          x: pos.x,
          z: pos.z,
          radius,
          name: readout.name,
          label: readout.name,
          showLabel: !!readout.fixedPos,
          sectorId: readout.sectorId,
        }));
      }
      return out;
    },
  }),
  defineLayer({
    id: 'pallas-cache',
    label: 'Black-Wake cache',
    meaning: 'The sealed weapons cache a pirate-wreck manifest points to: search the patch, fix it, then choose its fate.',
    minBand: 'system',
    kinds: ['pallas-cache'],
    legend: [
      { markKind: 'pallas-cache', label: 'Black-Wake weapons cache', meaning: 'A manifest fragment narrowed the cache to this ring — fly it and pulse the scanner. Once fixed, set a return course.', svg: svgMark('<rect x="4" y="9" width="16" height="10" rx="1.5"/><path d="M4 13h16M12 9v4"/>') },
    ],
    marks(model, band, _camera, opts) {
      const state = opts.state || null;
      if (!state) return [];
      const sectorId = opts.sectorId != null ? opts.sectorId : ((model && model.sectorId) || null);
      const bounds = opts.bounds || null;
      const out = [];
      for (const readout of pallasHiddenCacheMapReadouts(state, sectorId)) {
        const pos = readout.fixedPos || readout.center;
        if (!inBounds(pos.x, pos.z, readout.radius, bounds)) continue;
        out.push(makeMark(this, 'pallas-cache', {
          kind: 'pallas-cache',
          featureId: `pallas-cache:${readout.cacheRecordId}`,
          x: pos.x,
          z: pos.z,
          radius: readout.radius,
          name: readout.name,
          label: readout.name,
          showLabel: !!readout.fixedPos,
          sectorId: readout.sectorId,
        }));
      }
      return out;
    },
  }),
  defineLayer({
    id: 'vesta-cache',
    label: 'Shift-End cache',
    meaning: 'The sealed ore mass the Slag-Choir relay points to: search the residue patch, fix it, then keep, file or take it.',
    minBand: 'system',
    kinds: ['vesta-cache'],
    legend: [
      { markKind: 'vesta-cache', label: 'Shift-End ore cache', meaning: 'Ore residue narrowed the sealed cache to this ring — fly it and pulse the scanner. Once fixed, set a return course.', svg: svgMark('<rect x="4" y="9" width="16" height="10" rx="1.5"/><path d="M4 13h16M12 9v4"/>') },
    ],
    marks(model, band, _camera, opts) {
      const state = opts.state || null;
      if (!state) return [];
      const sectorId = opts.sectorId != null ? opts.sectorId : ((model && model.sectorId) || null);
      const bounds = opts.bounds || null;
      const out = [];
      for (const readout of vestaOreCacheMapReadouts(state, sectorId)) {
        const pos = readout.fixedPos || readout.center;
        if (!inBounds(pos.x, pos.z, readout.radius, bounds)) continue;
        out.push(makeMark(this, 'vesta-cache', {
          kind: 'vesta-cache',
          featureId: `vesta-cache:${readout.cacheRecordId}`,
          x: pos.x,
          z: pos.z,
          radius: readout.radius,
          name: readout.name,
          label: readout.name,
          showLabel: !!readout.fixedPos,
          sectorId: readout.sectorId,
        }));
      }
      return out;
    },
  }),
  defineLayer({
    id: 'trade',
    label: 'Trade',
    meaning: 'What your market memory knows: the best known buy and sell places for the selected good, and the best margin between them. System band only.',
    minBand: 'system',
    onlyBand: 'system',
    kinds: ['trade-sector', 'trade-arrow'],
    legend: [
      { markKind: 'trade-sector', label: 'Trade sector', meaning: 'Best known prices in this sector from your memory — buy low here, sell high there. Prices move; old quotes fade.', svg: svgMark('<path d="M4 17h16M8 17V9m8 8V5"/>') },
      { markKind: 'trade-arrow', label: 'Best margin', meaning: 'The best known run for the selected good: buy at the tail, sell at the head, margin per unit labelled.', svg: svgMark('<path d="M4 19 L17 6M11 5h6v6"/>') },
    ],
    marks(model, band, _camera, opts) {
      const state = opts.state || null;
      if (!state) return [];
      const commodityId = opts.commodityId || opts.selectedCommodity || opts.commodity || null;
      if (!commodityId) return [];
      const sectors = Array.isArray(opts.sectors) && opts.sectors.length ? opts.sectors : SECTORS;
      const byId = new Map();
      for (const sector of sectors) if (sector && sector.id) byId.set(String(sector.id), sector);
      const { bySector, arrow } = sectorTradeRead(state, commodityId, sectors);
      const bounds = opts.bounds || null;
      const centreOf = (sectorId) => {
        const record = byId.get(String(sectorId));
        return record ? sectorGlobalOrigin(sectorId) : null;
      };
      const price = (value) => (value == null ? '—' : Number(value).toLocaleString('en-US'));
      const out = [];
      for (const [sectorId, row] of bySector) {
        const centre = centreOf(sectorId);
        if (!centre || !inBounds(centre.x, centre.z, 0, bounds)) continue;
        const record = byId.get(String(sectorId));
        const name = (record && record.name) || String(sectorId);
        const trend = row.trend ? ` · ${row.trend}` : '';
        out.push(makeMark(this, 'trade-sector', {
          kind: 'trade-sector',
          featureId: `trade-sector:${sectorId}:${commodityId}`,
          x: centre.x,
          z: centre.z,
          radius: 0,
          name,
          label: `${name} · buy ${price(row.buy)} · sell ${price(row.sell)}${trend}`,
          sectorId,
        }));
      }
      if (arrow) {
        const a = centreOf(arrow.from);
        const b = centreOf(arrow.to);
        if (a && b) {
          const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
          if (inBounds(mid.x, mid.z, 0, bounds)) {
            const label = `+${price(arrow.margin)} cr each`;
            out.push(makeMark(this, 'trade-arrow', {
              kind: 'trade-arrow',
              featureId: `trade-arrow:${arrow.from}:${arrow.to}:${commodityId}`,
              x: mid.x,
              z: mid.z,
              radius: 0,
              name: label,
              label,
              showLabel: true,
              sectorId: arrow.from,
              fromSectorId: arrow.from,
              toSectorId: arrow.to,
            }));
          }
        }
      }
      return out;
    },
  }),
  defineLayer({
    id: 'careers',
    label: 'Careers',
    meaning: 'Who is working this pocket: miners, haulers, salvors and patrols on the job, hull by hull. System band only.',
    minBand: 'system',
    onlyBand: 'system',
    kinds: ['career'],
    legend: [
      { markKind: 'career', label: 'Working hull', meaning: 'A ship at work in this pocket — its trade and what it is doing ride the mark. The Careers tab lists them all.', svg: svgMark('<path d="M12 3l3 6-3 12-3-12z"/><path d="M9 9h6"/>') },
    ],
    marks(model, band, _camera, opts) {
      const state = opts.state || null;
      if (!state) return [];
      const sectorId = opts.sectorId != null ? opts.sectorId
        : ((model && model.sectorId) || (state.world && state.world.currentSectorId) || null);
      if (!sectorId) return [];
      const roster = careersForSector(state, sectorId);
      if (roster.status !== 'ready') return [];
      const bounds = opts.bounds || null;
      const out = [];
      for (const row of roster.rows) {
        if (!row.pos) continue;
        if (!inBounds(row.pos.x, row.pos.z, 0, bounds)) continue;
        const who = row.workerName ? `${row.role} · ${row.workerName}` : row.role;
        out.push(makeMark(this, 'career', {
          kind: 'career',
          featureId: `career:${row.jobId}`,
          x: row.pos.x,
          z: row.pos.z,
          radius: 0,
          name: row.workerName || row.role,
          label: row.phasePhrase ? `${who} · ${row.phasePhrase}` : who,
          sectorId,
        }));
      }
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
