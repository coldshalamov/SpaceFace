// src/ui/chart/chartMarks.js — the chart's marks: everything painted over the terrain.
//
// The chart view (chartView.js) bakes the ground — sector basins, lanes, rock fields, hazards — and
// this stage paints what the player reads and works on top of it, one painter per scale band:
//
//   GALAXY  sector tokens and their plates (jobs, prices), lanes and their traffic, the trade lens,
//           the plotted route (the Hand beam), the way to a tracked objective, world receipts, YOU;
//   SYSTEM  the sector's zones, stations, gates and their names, POIs, the course to the fix, the goal;
//   LOCAL   the survey (rocks, scan bubble), contacts by stance and job, bearings, claims, edge ticks,
//           the course and the goal pin, YOU and the velocity line;
//
// then the overlay every scale shares: the hover lens, the line being laid (plot marks and its
// reading), the lock-in pulse, the hold ring, scan rings and the level iris. Labels are seated by
// the chart's label solver (chartLabels.js) and drawn in the chart's light (chartInstruments.js).
//
// The stage is bound to its screen (chartScreen.js): it reads the screen's selection, laid line,
// layers and camera, and writes the frame's outputs the screen's input and inspector read back
// (click targets, label layout, the ship's screen point, the preview polyline, the line reading).
// State reads come through the screen's read model (`read`, injected), so this module never
// imports the screen and stays out of the flight HUD's import graph.

import { commodityDisplayName } from '../commodityNames.js';
import { playerBearingLetter } from '../../core/playerCompass.js';
import { chartObjectiveRoute, contaminationMarkFor, factionFrontFor } from './chartObjective.js';
import { createRockFieldPainter } from '../map/rockFieldRegion.js';
import { sectorTradeRead } from './chartLayers.js';
import {
  CONTACT_JOB_PALETTE, TACTICAL_MAP_PALETTE, classifyContactGlyph, contactStanceFor, drawRoleGlyph, isBossContact,
} from '../map/tacticalMapGrammar.js';
import { drawDominionLane, drawTokenAura, dominionRgb, dominionColours, CLASS_RGB } from './chartStyle.js';
import { SECTORS, SECTOR_NAME_BY_ID, SECTOR_BY_ID } from '../../data/sectors.js';
import { chartMarkSizes } from '../../data/modelTruth.js';
import { asteroidScanGlyph } from '../../data/mining.js';
import { drawGlyph } from '../glyphs.js';
import { FACTION_COLOR_BY_ID, FACTION_SHORT_BY_ID } from '../../data/factions.js';
import { publicOperatorLabel } from '../../story/endings/publicIdentity.js';
import {
  globalToSectorLocalForSector, sectorLocalToGlobalForSector, sectorGlobalOrigin, SECTOR_ORIGIN_LATTICE_WU,
} from '../../data/sectorCoordinates.js';
import { zonesForSector, zoneTypeMeta } from '../../data/sectorZones.js';
import { MAP_FOCUS } from '../mapAuthority.js';
import { frontierRumorMapTarget } from './chartLayers.js';
import { vestaOreCacheMapTarget } from './chartLayers.js';
import { pallasHiddenCacheMapTarget } from './chartLayers.js';
import { sectorSignalFor } from '../../systems/sectorSim.js';
import { formatRoutePlanCost } from './chartObjective.js';
import { pixelsPerWU, MAP_SCREEN_AXIS } from './chartInput.js';
import { formatDistanceWU } from '../mapAuthority.js';
import { formatDurationS } from './chartObjective.js';
import { counted, pluralWord } from '../numberFormat.js';
import {
  CHART_INK, chartFont, setTracking, drawBand, drawBandRing, drawBead, trimPolylineSegments, drawHandBeam, drawPathPulse, drawLaneComet, drawLabelLeader, drawGlint, drawFactionCrest, drawSectorToken, drawLineReadingLarge, drawLineReading, drawHoldRing,
} from './chartInstruments.js';
import { placeChartLabels, placeChartCallout } from './chartLabels.js';

export function factionColorOf(id) { return FACTION_COLOR_BY_ID.get(id) || '#9aa8bc'; }

export function factionNameOf(id) {
  return FACTION_SHORT_BY_ID.get(id) || (id ? String(id).replace(/^faction_/, '') : 'Unaffiliated');
}

// ---------------------------------------------------------------------------------------------
// Canvas ink — the kit's colours (design/frontend/direction/KIT_SPEC.md §3), spelled as literals
// because a 2D context cannot resolve CSS custom properties. The chart is drawn on the sky, so
// there is no ground colour and no plate: bone at three strengths, the hairline, gold for the one
// thing you can act on, red for danger, green for good. The old warm palette (amber / brass / teal
// / gold / warn) collapses onto those six; each key below names which one it became.
// ---------------------------------------------------------------------------------------------
export const INK = Object.freeze({
  ink0: '#eae6df',                       // bone — the selected thing, names, live marks
  ink1: 'rgba(234, 230, 223, 0.62)',     // bone 62 % — resting text and marks
  ink2: 'rgba(234, 230, 223, 0.38)',     // bone 38 % — tertiary, stale, muted
  amber: '#f2b950',                      // signal
  amberHot: '#f2b950',                   // signal
  brass: '#eae6df',                      // bone — stations are places, not the Hand (ORRERY §3.3)
  teal: '#eae6df',                       // infrastructure reads in bone, not a second hue
  red: '#ff4d3d',                        // danger
  warn: '#eae6df',                       // bone — caution reads by shape and words; amber is the Hand's
  good: '#9bd8a0',                       // good
  gold: '#eae6df',                       // bone — rumours and bearings are readings, not the Hand
  plate: 'rgba(10, 11, 13, 0)',          // no plates: the sky is the ground
  plateHard: 'rgba(10, 11, 13, 0)',
  plateEdge: 'rgba(234, 230, 223, 0.14)', // hairline
  knock: 'rgba(10, 11, 13, 0.9)',          // the kit's ink (--k-ink) as a knockout halo under a mark
});

// Canvas type — the kit's two faces (self-hosted in styles/fonts.css, loaded at boot).
// Canvas text is text, and INSTRUMENT_GRAMMAR §3 is binding: "12 px is the floor. Nothing renders
// below it, ever." The chart was asking these helpers for 8, 8.5, 9, 10 and 11 px across 29 call
// sites — genuinely unreadable sub-labels on the survey table. Clamping HERE rather than at the call
// sites covers all 29 at once, including the ones that compute a size from a ternary, and it cannot
// be bypassed by a new call site later. The context is only ever scaled by devicePixelRatio
// (setTransform(dpr,0,0,dpr,0,0)), so these numbers are CSS pixels on screen and the clamp is exact.
const TYPE_FLOOR_PX = 12;

export const floorPx = (px) => Math.max(TYPE_FLOOR_PX, Number.isFinite(px) ? px : TYPE_FLOOR_PX);

const FONT_MONO = (weight, px) => `${weight} ${floorPx(px)}px "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif`;

const FONT_UI = (weight, px) => `${weight} ${floorPx(px)}px "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif`;

/** Stable 0..1 hash for cosmetic phase offsets (deterministic, never fed into sim). */
function cosmeticHash01(text) {
  const s = String(text || '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

// A name coming into view fades up; one dropped fades out where it stood (ms).
const LABEL_FADE_IN_MS = 160;

const LABEL_FADE_OUT_MS = 120;

export const LEVEL_SYSTEM_AT = 1.6;   // zoom >= this  -> SYSTEM (or LOCAL)

export const LEVEL_LOCAL_AT = 2.8;    // zoom >= this  -> LOCAL

const LOCAL_MEMORY_BANDS = [
  { at: 0.62, alpha: 0.72, key: 'fresh' },
  { at: 0.28, alpha: 0.46, key: 'mid' },
  { at: 0, alpha: 0.26, key: 'old' },
];

/** Fade band for a remembered contact's confidence (1 = just seen, 0 = forgotten). */
export function localMemoryBand(confidence) {
  const c = Math.max(0, Math.min(1, Number(confidence) || 0));
  for (const band of LOCAL_MEMORY_BANDS) if (c >= band.at) return band;
  return LOCAL_MEMORY_BANDS[LOCAL_MEMORY_BANDS.length - 1];
}

/** Map a continuous zoom scalar to a discrete level label. */
export function levelForZoom(zoom) {
  const z = Number(zoom) || 1;
  if (z >= LEVEL_LOCAL_AT) return 'local';
  if (z >= LEVEL_SYSTEM_AT) return 'system';
  return 'galaxy';
}

/** Clamp a left-aligned canvas label inside the live viewport. */
export function clampMapLabelX(textWidth, desiredX, viewportWidth, padding = 8) {
  const pad = Math.max(0, Number(padding) || 0);
  const width = Math.max(0, Number(viewportWidth) || 0);
  const labelWidth = Math.max(0, Number(textWidth) || 0);
  const maxX = Math.max(pad, width - pad - labelWidth);
  return Math.max(pad, Math.min(Number(desiredX) || 0, maxX));
}

/** Stable label priority: objective > selection > navigation infrastructure > context > contacts. */
export function mapLabelPriority(candidate) {
  if (!candidate) return -1;
  if (candidate.objective === true || candidate.kind === 'objective') return 1000;
  if (candidate.selected === true) return 900;
  if (candidate.kind === 'gate') return 760;
  if (candidate.kind === 'station') return 720;
  if (candidate.kind === 'hazard') return 600;
  if (candidate.kind === 'bearing') return 560;
  if (candidate.kind === 'zone') return 480;
  if (candidate.kind === 'poi') return 420;
  if (candidate.hostile === true) return 340;
  if (candidate.named === true) return 280;
  if (candidate.kind === 'ship') return 220;
  if (candidate.kind === 'asteroid') return 80;
  return 160;
}

function mapLabelEligible(candidate) {
  if (!candidate || candidate.showLabel === false || !String(candidate.text || '').trim()) return false;
  if (candidate.objective || candidate.selected) return true;
  if (candidate.kind === 'gate' || candidate.kind === 'station' || candidate.kind === 'hazard'
    || candidate.kind === 'bearing' || candidate.kind === 'zone' || candidate.kind === 'poi') return true;
  if (candidate.kind === 'asteroid') return false;
  if (candidate.kind === 'ship') return candidate.hostile === true || candidate.named === true;
  return candidate.named === true;
}

// A solve may be reused only for the complete, unchanged plain-data graph. The binding map
// also preserves nested input references in the fresh result (lines, alternate shapes, etc.).
function matchLabelSolveInputs(previous, current) {
  const bindings = new Map(), reverse = new Map();
  let remaining = 16384;
  const match = (a, b) => {
    if (--remaining < 0 || typeof a === 'function' || typeof b === 'function') return false;
    if (!a || typeof a !== 'object' || !b || typeof b !== 'object') return Object.is(a, b);
    const array = Array.isArray(a);
    if (array !== Array.isArray(b)
      || Object.getPrototypeOf(a) !== (array ? Array.prototype : Object.prototype)
      || Object.getPrototypeOf(b) !== (array ? Array.prototype : Object.prototype)) return false;
    if (bindings.has(a)) return bindings.get(a) === b;
    if (reverse.has(b)) return false;
    bindings.set(a, b); reverse.set(b, a);
    const keys = Reflect.ownKeys(a), other = Reflect.ownKeys(b);
    if (keys.length !== other.length) return false;
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (typeof key !== 'string' || key !== other[i]) return false;
      const x = Object.getOwnPropertyDescriptor(a, key), y = Object.getOwnPropertyDescriptor(b, key);
      if (!('value' in x) || !('value' in y)
        || ((!x.enumerable || !y.enumerable) && !(array && key === 'length'))
        || !match(x.value, y.value)) return false;
    }
    return true;
  };
  return match(previous, current) ? bindings : null;
}

function freshLabelSolveResult(value, bindings, copies = new Map()) {
  if (!value || typeof value !== 'object') return value;
  if (bindings.has(value)) return bindings.get(value);
  if (copies.has(value)) return copies.get(value);
  const copy = Array.isArray(value) ? new Array(value.length) : {};
  copies.set(value, copy);
  for (const key of Object.keys(value)) {
    Object.defineProperty(copy, key, { value: freshLabelSolveResult(value[key], bindings, copies),
      enumerable: true, configurable: true, writable: true });
  }
  return copy;
}

/**
 * How many berths a sector offers — the bead count on its sigil.
 *
 * Gates are excluded on purpose: a bead reads as "somewhere you can dock and trade", and a gate is
 * a door, not a destination. Capped by the caller at four, past which extra beads stop being
 * countable at glyph scale and just read as texture.
 */
/** Display name for a sector id, preferring live world state over the authored catalog. */
// A raw identifier is never a name a player may read. The last resort used to return the id
// verbatim, so a sector with no live record and no authored entry printed `sector_helios` — and the
// chart's title rule uppercases, so the screen's hero element read SECTOR_HELIOS, underscore and
// all (design/frontend/THE_BAR.md §3, tell 1). Turn the id into words instead.
export function humanizeId(id) {
  const words = String(id)
    .replace(/^(sector|system|zone|place)[_-]/i, '')
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  return words.join(' ') || String(id);
}

/** Public identity printed beside the ship's own chart fix. Choice B is driven by its applied,
 * saved consequence flag; merely previewing or selecting that ending cannot change the map. */
export function mapOperatorLabel(state) {
  return publicOperatorLabel(state);
}

export function memoryTint(ageS) {
  const alpha = Math.max(0.35, 1 - Math.max(0, Number(ageS) || 0) / 9000);
  if (ageS < 600) return { key: 'fresh', color: '#dfeeff', italic: false, alpha }; // phosphor: a fresh reading
  if (ageS < 3600) return { key: 'mid', color: INK.ink0, italic: false, alpha };
  return { key: 'old', color: INK.ink2, italic: true, alpha };
}

export function commodityMapLabel(commodityId) {
  const id = String(commodityId || '');
  return (id ? commodityDisplayName(id) : '').toUpperCase();
}

export function visibleGalaxyPresence(model, factionLayerVisible = true) {
  if (!factionLayerVisible || !model || !Array.isArray(model.nodes)) return [];
  return model.nodes.filter((node) => node && node.charted)
    .flatMap((node) => node.presence || []);
}

/** Keep the canvas' accessible name synchronized with the visible map scale. */
export function setMapCanvasAriaLabel(canvas, level, ownership = [], options = {}) {
  if (!canvas || typeof canvas.setAttribute !== 'function') return '';
  if (level === 'galaxy' && options && options.chartedCount === 0) {
    const empty = 'Galaxy map. No charted sectors.';
    canvas.setAttribute('aria-label', empty);
    return empty;
  }
  const scale = level === 'local' ? 'Local' : level === 'system' ? 'System' : 'Galaxy';
  const detail = level === 'galaxy'
    ? (Array.isArray(ownership) && ownership.length
      ? ` Presence: ${[...new Set(ownership.map((row) => row.factionName || factionNameOf(row.factionId)).filter(Boolean))].join(', ')}.`
      : '')
    : Array.isArray(ownership) && ownership.length
      ? ` ${ownership.map((marker) => `${marker.name}: ${marker.statusLine}`).join('; ')}`
      : ' No owned bases in this sector.';
  const label = `${scale} navigation map.${detail}`;
  canvas.setAttribute('aria-label', label);
  return label;
}

function drawUniqueWreckBearingMarker(g, x, y, radiusPx, options = {}) {
  if (!g || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const fixed = options.fixed === true;
  const salvaged = options.phase === 'salvaged';
  const selected = options.selected === true;
  const a = salvaged ? 0.6 : 1;
  if (!fixed) {
    // An uncertainty region: a band of light with four survey ticks, never a dashed hairline.
    const rr = Math.max(12, Math.min(Math.abs(Number(radiusPx) || 0), 4096));
    g.save();
    g.fillStyle = CHART_INK.bone(0.035 * a);
    g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill();
    g.restore();
    drawBandRing(g, x, y, rr, { band: 0, edge: selected ? 1.6 : 1, edgeA: (selected ? 0.74 : 0.36) * a, dash: [5, 5] });
    g.save();
    g.strokeStyle = CHART_INK.bone(0.5 * a);
    g.lineWidth = 1.2;
    for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
      const ax = Math.cos(angle), ay = Math.sin(angle);
      g.beginPath();
      g.moveTo(x + ax * (rr - 5), y + ay * (rr - 5));
      g.lineTo(x + ax * (rr + 5), y + ay * (rr + 5));
      g.stroke();
    }
    g.restore();
  } else {
    // A fixed wreck: a lit diamond inside a band ring, the survey cross through it.
    drawBandRing(g, x, y, selected ? 15 : 11, { band: 5, bandA: 0.2 * a, edge: 1.6, edgeA: 0.8 * a });
    g.save();
    const size = 6;
    g.fillStyle = CHART_INK.lit(0.92 * a);
    g.beginPath();
    g.moveTo(x, y - size); g.lineTo(x + size, y); g.lineTo(x, y + size); g.lineTo(x - size, y);
    g.closePath(); g.fill();
    g.strokeStyle = CHART_INK.glass(0.9);
    g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(x - 3.5, y); g.lineTo(x + 3.5, y); g.moveTo(x, y - 3.5); g.lineTo(x, y + 3.5); g.stroke();
    g.restore();
  }
}

/**
 * Corroboration inflow (AL-SHOW-6): independent cards naming the same reach each draw one
 * arrow from their own ring's center toward the shared patch — the chart shows the reasoning,
 * not the answer. The head is a chevron tick; the convergence is an open cross. Neither glyph
 * is a diamond: a diamond means "fixed", and nothing here is exact.
 * `arrows`: [{x, y}] member ring centers in screen space; (cx, cy) the convergence.
 */
function drawRumorCorroborationArrows(g, arrows, cx, cy, alpha = 1) {
  if (!g || !Number.isFinite(cx) || !Number.isFinite(cy)) return;
  g.save();
  g.strokeStyle = CHART_INK.lit(0.8 * alpha);
  g.lineWidth = 1.5;
  g.lineCap = 'butt';
  for (const a of arrows) {
    if (!a || !Number.isFinite(a.x) || !Number.isFinite(a.y)) continue;
    const dx = cx - a.x;
    const dy = cy - a.y;
    const d = Math.hypot(dx, dy);
    if (!Number.isFinite(d) || d < 10) continue;
    const ux = dx / d;
    const uy = dy / d;
    // The stem starts just off the member's own center mark — the card's guess — and
    // lands on the shared patch. Overlapping rings are the norm, so the rim is not
    // part of the path: the arrow is the reasoning, not the circle.
    const x0 = a.x + ux * 7;
    const y0 = a.y + uy * 7;
    const x1 = cx - ux * 7;
    const y1 = cy - uy * 7;
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
    // Chevron head, two ticks angled back along the stem.
    const hx = -uy * 3.2;
    const hy = ux * 3.2;
    g.beginPath();
    g.moveTo(x1 + ux * 5 + hx, y1 + uy * 5 + hy);
    g.lineTo(x1, y1);
    g.lineTo(x1 + ux * 5 - hx, y1 + uy * 5 - hy);
    g.stroke();
  }
  // The shared patch: an open cross at the weighted center of the member rings.
  g.strokeStyle = CHART_INK.lit(0.9 * alpha);
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(cx - 4, cy); g.lineTo(cx + 4, cy);
  g.moveTo(cx, cy - 4); g.lineTo(cx, cy + 4);
  g.stroke();
  g.restore();
}

// ---------------------------------------------------------------------------------------------
// Keyed silhouettes — the survey table's glyph language. Constant screen size, stroke-drawn,
// deterministic. Each object class reads at a glance: brass plate = station, teal ring = gate,
// amber cross = point of interest, chevron = ship, open red diamond = hostile, rock = asteroid.
// ---------------------------------------------------------------------------------------------

// Opaque landmark marks stay legible over the terrain.
// ── MAPS-2 local survey marks ────────────────────────────────────────────────────────────────
// Service pips under a station icon: one small square per service, the same colour every time.
const SURVEY_SERVICE_PIP = Object.freeze({
  trade: '#f2b950', repair: '#4fbf8f', refuel: '#6ec3d8', shipyard: '#a89ae0',
  missions: '#e8e2d4', refine: '#ff9a5c', ore_buy: '#c9a26a',
});

const SURVEY_SERVICE_ORDER = Object.freeze(['trade', 'refuel', 'repair', 'shipyard', 'refine', 'ore_buy', 'missions']);

/**
 * A station on the survey: the minimap's hexagon (so the two maps speak one language) with its
 * type drawn inside — market crate, refinery flame, mine pick, foundry gear, military chevron,
 * cache diamond, research star — and its services as pips beneath. A hostile station is red.
 */
export function drawSurveyStation(g, x, y, typeId, services = [], { hostile = false, foreign = false, size = 9 } = {}) {
  const ink = hostile ? '#ff6a52' : '#8fd3e6';
  g.save();
  g.translate(x, y);
  g.globalAlpha = foreign ? 0.45 : 1;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (Math.PI / 3) * i - Math.PI / 6;
    if (i === 0) g.moveTo(Math.cos(a) * size, Math.sin(a) * size); else g.lineTo(Math.cos(a) * size, Math.sin(a) * size);
  }
  g.closePath();
  g.fillStyle = 'rgba(8, 18, 26, 0.94)';
  g.fill();
  g.strokeStyle = ink;
  g.lineWidth = 1.6;
  g.stroke();
  const k = size * 0.42;
  g.fillStyle = ink;
  g.strokeStyle = ink;
  g.lineWidth = 1.4;
  g.beginPath();
  const type = String(typeId || '');
  if (/black|pirate|cache|camp/.test(type)) {
    g.moveTo(0, -k * 1.15); g.lineTo(k * 1.05, 0); g.lineTo(0, k * 1.15); g.lineTo(-k * 1.05, 0); g.closePath(); g.stroke();
    g.beginPath(); g.arc(0, 0, k * 0.3, 0, Math.PI * 2); g.fill();
  } else if (/trade|hub|market/.test(type)) {
    g.rect(-k, -k, k * 2, k * 2); g.stroke();
    g.beginPath(); g.moveTo(-k, 0); g.lineTo(k, 0); g.stroke();
  } else if (/refin/.test(type)) {
    g.moveTo(0, -k * 1.2); g.quadraticCurveTo(k * 1.1, 0, 0, k); g.quadraticCurveTo(-k * 1.1, 0, 0, -k * 1.2); g.fill();
  } else if (/min/.test(type)) {
    g.moveTo(-k, k); g.lineTo(k * 0.6, -k * 0.6); g.moveTo(-k * 0.2, -k); g.quadraticCurveTo(k * 0.9, -k * 1.1, k, k * 0.1); g.stroke();
  } else if (/fab|foundry/.test(type)) {
    g.arc(0, 0, k * 0.62, 0, Math.PI * 2); g.stroke();
    g.beginPath();
    for (let i = 0; i < 4; i += 1) {
      const a = (Math.PI / 2) * i + Math.PI / 4;
      g.moveTo(Math.cos(a) * k * 0.62, Math.sin(a) * k * 0.62); g.lineTo(Math.cos(a) * k * 1.15, Math.sin(a) * k * 1.15);
    }
    g.stroke();
  } else if (/milit|customs|navy/.test(type)) {
    g.moveTo(-k, -k * 0.4); g.lineTo(0, k * 0.7); g.lineTo(k, -k * 0.4); g.moveTo(-k, -k * 1.1); g.lineTo(0, 0); g.lineTo(k, -k * 1.1); g.stroke();
  } else if (/research|lab|science/.test(type)) {
    g.moveTo(0, -k * 1.2); g.lineTo(k * 0.3, -k * 0.3); g.lineTo(k * 1.2, 0); g.lineTo(k * 0.3, k * 0.3);
    g.lineTo(0, k * 1.2); g.lineTo(-k * 0.3, k * 0.3); g.lineTo(-k * 1.2, 0); g.lineTo(-k * 0.3, -k * 0.3); g.closePath(); g.fill();
  } else {
    g.rect(-k * 0.5, -k * 0.5, k, k); g.fill();
  }
  // Service pips: a short row under the hexagon.
  const pips = SURVEY_SERVICE_ORDER.filter((s) => services.includes(s));
  if (pips.length && !foreign) {
    const pip = 4;
    const gap = 2;
    const total = pips.length * pip + (pips.length - 1) * gap;
    let px0 = -total / 2;
    for (const s of pips) {
      g.fillStyle = SURVEY_SERVICE_PIP[s];
      g.fillRect(px0, size + 4, pip, pip);
      px0 += pip + gap;
    }
  }
  g.restore();
}

let surveyHatchPattern = null;

let surveyHatchFor = null;

function surveyHatch(g, rgb) {
  if (surveyHatchPattern && surveyHatchFor === g) return surveyHatchPattern;
  if (typeof document === 'undefined' || typeof g.createPattern !== 'function') return null;
  const c = document.createElement('canvas');
  c.width = 8; c.height = 8;
  const hg = c.getContext('2d');
  if (!hg) return null;
  hg.strokeStyle = `rgba(${rgb}, 0.42)`;
  hg.lineWidth = 1.1;
  hg.beginPath(); hg.moveTo(-1, 9); hg.lineTo(9, -1); hg.moveTo(-1, 1); hg.lineTo(1, -1); hg.moveTo(7, 9); hg.lineTo(9, 7); hg.stroke();
  surveyHatchPattern = g.createPattern(c, 'repeat');
  surveyHatchFor = g;
  return surveyHatchPattern;
}

/** The survey grid step in metres: the smallest round step that leaves at least `minPx` between lines. */
export function surveyGridStep(pxPerMetre, minPx = 72) {
  for (const step of [50, 100, 250, 500, 1000, 2500, 5000, 10000]) if (step * pxPerMetre >= minPx) return step;
  return 25000;
}

function drawStationMark(g, x, y) {
  g.save();
  g.translate(x, y);
  g.fillStyle = CHART_INK.glass(0.94);
  g.strokeStyle = '#b9d9cc';
  g.lineWidth = 1.6;
  g.beginPath(); g.arc(0, 0, 9.5, 0, Math.PI * 2); g.fill(); g.stroke();
  g.beginPath();
  g.moveTo(-14, -3); g.lineTo(-9, -3); g.moveTo(9, -3); g.lineTo(14, -3);
  g.moveTo(-14, 3); g.lineTo(-9, 3); g.moveTo(9, 3); g.lineTo(14, 3);
  g.stroke();
  g.beginPath(); g.arc(0, 0, 3.6, 0, Math.PI * 2); g.stroke();
  g.restore();
}

function drawGateMark(g, x, y, angle = 0) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.fillStyle = CHART_INK.glass(0.92);
  g.beginPath(); g.arc(0, 0, 12, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#bcb7d9';
  g.lineWidth = 2.1;
  g.beginPath(); g.arc(0, 0, 9, 0.55, Math.PI - 0.55); g.stroke();
  g.beginPath(); g.arc(0, 0, 9, Math.PI + 0.55, Math.PI * 2 - 0.55); g.stroke();
  g.beginPath(); g.moveTo(-4, 0); g.lineTo(4, 0); g.stroke();
  g.restore();
}

/** CX-fh2-u-ghost-eavesdrop-F: neon-clockwork order arrow — dashed flight line from the pack,
 *  an arrowhead at the destination, and a tick-ringed circle standing on the destination. */
function drawGhostOrderArrow(g, x1, y1, x2, y2, spoofed) {
  const dx = x2 - x1; const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (!(len > 4)) return;
  const ux = dx / len; const uy = dy / len;
  const color = spoofed ? 'rgba(255, 96, 64, 0.92)' : CHART_INK.lit(0.92);
  g.save();
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = 1.6;
  g.lineCap = 'round';
  g.setLineDash([5, 4]);
  g.beginPath();
  g.moveTo(x1 + ux * 10, y1 + uy * 10);
  g.lineTo(x2 - ux * 16, y2 - uy * 16);
  g.stroke();
  g.setLineDash([]);
  // Arrowhead at the destination, pointing along the order.
  const hx = x2 - uy * 5; const hy = y2 + ux * 5;
  g.beginPath();
  g.moveTo(x2, y2);
  g.lineTo(hx - ux * 10, hy - uy * 10);
  g.lineTo(hx + ux * 10, hy + uy * 10);
  g.closePath();
  g.fill();
  // Tick-ringed circle on the destination.
  g.lineWidth = 1.4;
  g.beginPath();
  g.arc(x2, y2, 9, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    const ca = Math.cos(a); const sa = Math.sin(a);
    g.moveTo(x2 + ca * 11, y2 + sa * 11);
    g.lineTo(x2 + ca * 14.5, y2 + sa * 14.5);
  }
  g.stroke();
  g.restore();
}

function drawPoiMark(g, x, y) {
  g.save();
  g.translate(x, y);
  g.strokeStyle = CHART_INK.bone(0.64);
  g.lineWidth = 1.1;
  g.beginPath();
  g.moveTo(-6, -2); g.lineTo(-6, -6); g.lineTo(-2, -6);
  g.moveTo(2, -6); g.lineTo(6, -6); g.lineTo(6, -2);
  g.moveTo(6, 2); g.lineTo(6, 6); g.lineTo(2, 6);
  g.moveTo(-2, 6); g.lineTo(-6, 6); g.lineTo(-6, 2);
  g.stroke();
  g.fillStyle = CHART_INK.bone(0.68);
  g.fillRect(-1, -1, 2, 2);
  g.restore();
}

// The sector's minor places — beacons, caches, derelicts, anomalies — each wear their own small
// mark in quiet ink, over a soft knockout, so a field of places reads as what is there instead of
// a scatter of identical corner boxes (the box read as "destination" off the map key). Places packed
// tighter than PLACE_CLUSTER_PX at this zoom stand as one counted mark, the minimap's grammar, and
// part again as you zoom in.
const PLACE_CLUSTER_PX = 22;

const PLACE_CLUSTER_MIN = 3;

function drawPlaceMark(g, x, y, type) {
  const t = String(type || '');
  g.save();
  g.translate(x, y);
  g.fillStyle = 'rgba(9, 22, 31, 0.5)';
  g.beginPath(); g.arc(0, 0, 7.5, 0, Math.PI * 2); g.fill();
  g.strokeStyle = CHART_INK.bone(0.74);
  g.fillStyle = CHART_INK.bone(0.8);
  g.lineWidth = 1.2;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (t === 'beacon') {
    // a beacon: a point that calls out on both sides
    g.beginPath(); g.arc(0, 0, 1.8, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(0, 0, 4.8, -0.8, 0.8); g.stroke();
    g.beginPath(); g.arc(0, 0, 4.8, Math.PI - 0.8, Math.PI + 0.8); g.stroke();
  } else if (t === 'cache') {
    // a cache: a crate and its lid
    g.strokeRect(-4, -3.5, 8, 7);
    g.beginPath(); g.moveTo(-4, -1); g.lineTo(4, -1); g.stroke();
  } else if ((t === 'derelict' || t === 'wreck') && typeof Path2D !== 'undefined') {
    drawGlyph(g, 'wreck', 0, 0, 13, { color: CHART_INK.bone(0.76) });
  } else if (t === 'anomaly') {
    // an anomaly: a four-point glint
    g.beginPath();
    g.moveTo(0, -5.5); g.lineTo(1.3, -1.3); g.lineTo(5.5, 0); g.lineTo(1.3, 1.3);
    g.lineTo(0, 5.5); g.lineTo(-1.3, 1.3); g.lineTo(-5.5, 0); g.lineTo(-1.3, -1.3);
    g.closePath(); g.stroke();
  } else {
    g.beginPath(); g.arc(0, 0, 3.2, 0, Math.PI * 2); g.stroke();
  }
  g.restore();
}

/** How many rumour searches would print each "Rumoured X: search here" line (MAPS-2 wording). */
function rumourLeadCounts(bearings) {
  const counts = new Map();
  for (const bearing of bearings || []) {
    if (!bearing) continue;
    const isRumourSearch = !!(frontierRumorMapTarget(bearing) || bearing.manualSearch || /rumou?r/i.test(String(bearing.statusLabel || '')));
    if (!isRumourSearch) continue;
    const noun = /cache/i.test(String(bearing.name || '')) ? 'cache' : String(bearing.name || 'find').toLowerCase();
    const text = `Rumoured ${noun}: search here`;
    counts.set(text, (counts.get(text) || 0) + 1);
  }
  return counts;
}

function drawPlaceCluster(g, x, y, count) {
  const r = count >= 10 ? 11 : 9.5;
  g.save();
  g.fillStyle = 'rgba(9, 22, 31, 0.86)';
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.strokeStyle = CHART_INK.bone(0.6);
  g.lineWidth = 1.2;
  g.stroke();
  g.strokeStyle = CHART_INK.bone(0.2);
  g.beginPath(); g.arc(x, y, r + 3, 0, Math.PI * 2); g.stroke();
  g.font = chartFont(680, 12);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = CHART_INK.bone(0.95);
  g.fillText(String(count), x, y + 0.5);
  g.restore();
}

/** Greedy, order-stable grouping of screen spots: a spot joins the first group whose centre is within `cellPx`. */
export function clusterMapPlaces(spots, cellPx = PLACE_CLUSTER_PX) {
  const groups = [];
  for (const spot of spots || []) {
    if (!spot || !Number.isFinite(spot.x) || !Number.isFinite(spot.y)) continue;
    let home = null;
    for (const group of groups) {
      if (Math.hypot(group.x - spot.x, group.y - spot.y) <= cellPx) { home = group; break; }
    }
    if (!home) { groups.push({ x: spot.x, y: spot.y, members: [spot] }); continue; }
    home.members.push(spot);
    const n = home.members.length;
    home.x += (spot.x - home.x) / n;
    home.y += (spot.y - home.y) / n;
  }
  return groups;
}

function drawManufacturedTravelRoute(g, route, sx, sz, useDrawFrame) {
  if (!route || typeof sx !== 'function' || typeof sz !== 'function') return;
  const from = useDrawFrame ? route.drawFrom : route.from;
  // Freight has two endpoints; only a manufactured corridor has an intermediate relay.
  const support = (useDrawFrame ? route.drawSupport : route.support) || from;
  const to = useDrawFrame ? route.drawTo : route.to;
  if (!from || !support || !to) return;
  const ax = sx(from.x), ay = sz(from.z);
  const mx = sx(support.x), my = sz(support.z);
  const bx = sx(to.x), by = sz(to.z);
  if (![ax, ay, mx, my, bx, by].every(Number.isFinite)) return;

  const dx = bx - ax;
  const dy = by - ay;
  const length = Math.hypot(dx, dy);
  if (!(length > 0.5)) return;
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;
  const dash = route.lineStyle === 'long-dash'
    ? [9, 6]
    : route.lineStyle === 'short-dash' ? [2, 5] : [];

  g.save();
  g.strokeStyle = hexToRgba(route.color || INK.teal, route.operational ? 0.82 : 0.62);
  g.lineWidth = route.operational ? 2 : 1.5;
  g.setLineDash(dash);
  g.beginPath();
  g.moveTo(ax, ay);
  g.lineTo(mx, my);
  g.lineTo(bx, by);
  g.stroke();

  // Solid endpoint bars make the drawn extent explicit; dash cadence carries operating state
  // without relying on color, and the fixed chevron communicates the current leg's direction.
  g.setLineDash([]);
  g.beginPath();
  g.moveTo(ax - nx * 5, ay - ny * 5);
  g.lineTo(ax + nx * 5, ay + ny * 5);
  g.moveTo(bx - nx * 5, by - ny * 5);
  g.lineTo(bx + nx * 5, by + ny * 5);
  g.stroke();

  const arrowX = ax + dx * 0.72;
  const arrowY = ay + dy * 0.72;
  g.beginPath();
  g.moveTo(arrowX - ux * 6 + nx * 4, arrowY - uy * 6 + ny * 4);
  g.lineTo(arrowX, arrowY);
  g.lineTo(arrowX - ux * 6 - nx * 4, arrowY - uy * 6 - ny * 4);
  g.stroke();
  g.restore();
}

/** Traffic: a cargo hull on its actual heading. */
function drawShipChevron(g, x, y, rot, color) {
  g.save();
  g.translate(x, y);
  g.rotate(rot || 0);
  g.fillStyle = CHART_INK.glass(0.92);
  g.strokeStyle = color || 'rgba(169,191,198,.76)';
  g.lineWidth = 1.25;
  g.beginPath();
  g.moveTo(7, 0); g.lineTo(3, -4); g.lineTo(-6, -4); g.lineTo(-6, 4); g.lineTo(3, 4);
  g.closePath(); g.fill(); g.stroke();
  g.beginPath(); g.moveTo(0, -4); g.lineTo(0, 4); g.stroke();
  g.restore();
}

/**
 * THE PLAYER MARK — the one thing on this chart that must never disappear, at any scale.
 *
 * Drawn as a distinct silhouette rather than a recoloured contact chevron: at GALAXY scale the ship
 * sits among sector sigils and faction nodes, so a mark that differs only in colour is exactly the
 * "colour alone" failure the identity forbids, and at LOCAL scale it must still not be mistaken for
 * one of a hundred contacts. The shape is a heading triangle inside an open ring with four
 * registration ticks — a surveyor's fix mark. It reads at 1x, it reads in forced-colors, and it
 * reads for a colour-blind pilot.
 *
 * `scale` is the only knob: the mark keeps its PIXEL size across scales on purpose. Something that
 * shrinks with the chart is not a "never disappears" guarantee, it is a guarantee that it eventually
 * disappears.
 */
function drawPlayerFixMark(g, x, y, rot, options = {}) {
  const scale = Number.isFinite(options.scale) ? options.scale : 1;
  const pulse = Number.isFinite(options.pulse) ? options.pulse : 0;
  const r = 9 * scale;
  g.save();
  g.translate(x, y);

  // The fix mark in light with body: a soft well, a band under the keyline, and (motion allowed) a
  // slow breathing halo so the eye finds it on a busy chart. `pulse` is 0 under reduced motion.
  g.fillStyle = 'rgba(5, 7, 10, 0.72)';
  g.beginPath(); g.arc(0, 0, r + 1, 0, Math.PI * 2); g.fill();
  if (pulse > 0) {
    g.strokeStyle = CHART_INK.bone(0.16 * pulse);
    g.lineWidth = 4;
    g.beginPath(); g.arc(0, 0, r + 6 + pulse * 4, 0, Math.PI * 2); g.stroke();
  }
  g.strokeStyle = CHART_INK.bone(0.26);
  g.lineWidth = 7 * scale;
  g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
  // check:map-never-lost identifies the fix mark by this exact keyline ink (one step off bone at
  // 92 %) — it stays a literal so the check can find the ring among every other arc on the chart.
  g.strokeStyle = 'rgba(237, 232, 216, 0.92)';
  g.lineWidth = 1.8 * scale;
  g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();

  // Registration ticks at the cardinals — the surveyor's-instrument tell, and a second
  // non-colour cue that this ring is the fix mark and not a scan ring or a zone edge.
  g.strokeStyle = CHART_INK.lit(0.95);
  g.lineWidth = 2 * scale;
  for (let i = 0; i < 4; i += 1) {
    const a = (Math.PI / 2) * i;
    const ix = Math.cos(a), iy = Math.sin(a);
    g.beginPath();
    g.moveTo(ix * (r + 2), iy * (r + 2));
    g.lineTo(ix * (r + 6 * scale), iy * (r + 6 * scale));
    g.stroke();
  }

  // Heading in the chart camera's global axes.
  // World heading → screen heading through the chart's axis (the flight camera's picture).
  g.rotate(Math.atan2(MAP_SCREEN_AXIS * Math.sin(rot || 0), MAP_SCREEN_AXIS * Math.cos(rot || 0)));
  g.fillStyle = CHART_INK.lit(1);
  g.beginPath();
  g.moveTo(6 * scale, 0);
  g.lineTo(-4.2 * scale, -3.8 * scale);
  g.lineTo(-2.2 * scale, 0);
  g.lineTo(-4.2 * scale, 3.8 * scale);
  g.closePath();
  g.fill();
  g.restore();
  // the bead: YOU as a point of light at the heart of the mark
  drawBead(g, x, y, 1.6 * scale, { bloom: 4, bloomA: 0.3 });
}

/** A red fighter silhouette with swept wings and an oriented nose. */
function drawHostileMark(g, x, y, rot) {
  g.save();
  g.translate(x, y);
  g.rotate(rot || 0);
  g.fillStyle = '#da735e';
  g.strokeStyle = CHART_INK.glass(0.95);
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(8, 0); g.lineTo(-3, -7); g.lineTo(-6, -6); g.lineTo(-3, -2);
  g.lineTo(-7, 0); g.lineTo(-3, 2); g.lineTo(-6, 6); g.lineTo(-3, 7);
  g.closePath(); g.stroke(); g.fill();
  g.restore();
}

/**
 * Asteroid: a deterministic irregular polygon keyed by id — a rock, never a circle.
 *
 * The shape is authored in local glyph space once per id and translated at draw time. Keeping the
 * exact seeded vertices (including the old 5–7 vertex range and radii) preserves the map's visual
 * language while avoiding repeated hash/trig work for the many contacts painted each frame. A
 * bounded cache keeps a changing contact stream from retaining every id forever; older browsers or
 * test canvases use the original immediate path construction.
 */
export const ASTEROID_GLYPH_CACHE_LIMIT = 256;

const asteroidGlyphPathCache = new Map();

function asteroidGlyphPath(seedId) {
  const Path2DImpl = typeof globalThis !== 'undefined' ? globalThis.Path2D : undefined;
  if (typeof Path2DImpl !== 'function') return null;

  // Keep the raw id as the cache key: the legacy geometry normalises only the angular seed, while
  // the radius seed uses String(seedId), so falsy ids must not alias one another.
  const cacheKey = String(seedId);
  const cached = asteroidGlyphPathCache.get(cacheKey);
  if (cached) return cached;

  let path;
  try {
    path = new Path2DImpl();
    const seed = cosmeticHash01(String(seedId || 'rock'));
    const verts = 5 + Math.floor(seed * 3);
    for (let i = 0; i < verts; i += 1) {
      const a = (i / verts) * Math.PI * 2 + seed * Math.PI;
      const r = 2.4 + cosmeticHash01(String(seedId) + ':' + i) * 1.8;
      const vx = Math.cos(a) * r;
      const vy = Math.sin(a) * r;
      if (i === 0) path.moveTo(vx, vy);
      else path.lineTo(vx, vy);
    }
    path.closePath();
  } catch (_) {
    // A host can expose Path2D without a usable constructor (for example, a partial test canvas).
    // The caller will take the immediate path fallback below.
    return null;
  }

  if (asteroidGlyphPathCache.size >= ASTEROID_GLYPH_CACHE_LIMIT) {
    const oldest = asteroidGlyphPathCache.keys().next().value;
    if (oldest !== undefined) asteroidGlyphPathCache.delete(oldest);
  }
  asteroidGlyphPathCache.set(cacheKey, path);
  return path;
}

export function drawAsteroidMark(g, x, y, seedId) {
  const path = asteroidGlyphPath(seedId);
  g.save();
  g.fillStyle = `rgba(${CLASS_RGB.ore},0.5)`;
  g.strokeStyle = `rgba(${CLASS_RGB.ore},0.85)`;
  g.lineWidth = 0.9;
  if (path && typeof g.translate === 'function'
    && typeof g.fill === 'function' && typeof g.stroke === 'function') {
    g.translate(x, y);
    g.fill(path);
    g.stroke(path);
  } else {
    // Immediate fallback intentionally mirrors the pre-cache geometry exactly.
    const seed = cosmeticHash01(String(seedId || 'rock'));
    const verts = 5 + Math.floor(seed * 3);
    g.beginPath();
    for (let i = 0; i < verts; i += 1) {
      const a = (i / verts) * Math.PI * 2 + seed * Math.PI;
      const r = 2.4 + cosmeticHash01(String(seedId) + ':' + i) * 1.8;
      const vx = x + Math.cos(a) * r;
      const vy = y + Math.sin(a) * r;
      if (i === 0) g.moveTo(vx, vy);
      else g.lineTo(vx, vy);
    }
    g.closePath();
    g.fill(); g.stroke();
  }
  g.restore();
}

/** Edge tick: a small keyed tab pinned to the frame for an important off-view object. */
function drawEdgeTick(g, x, y, color, shape, angle = null) {
  // An off-field mark pinned to the field's edge: a bead of its light and a pointer out toward it.
  const hostile = shape === 'hostile' || (shape !== 'waypoint' && color === INK.red);
  const goal = shape === 'waypoint' && color === INK.amberHot;
  const rgbFill = goal ? CHART_INK.hand(0.95) : hostile ? CHART_INK.danger(0.92) : CHART_INK.lit(0.9);
  if (Number.isFinite(angle)) {
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const tx = x + ca * 14, ty = y + sa * 14;
    g.save();
    g.fillStyle = rgbFill;
    g.beginPath();
    g.moveTo(tx, ty);
    g.lineTo(x + ca * 8 - sa * 4.5, y + sa * 8 + ca * 4.5);
    g.lineTo(x + ca * 8 + sa * 4.5, y + sa * 8 - ca * 4.5);
    g.closePath();
    g.fill();
    g.restore();
  }
  if (goal) {
    drawBandRing(g, x, y, 9, { rgb: '242,185,80', band: 5, bandA: 0.26, edge: 1.6, edgeA: 0.95 });
    g.save();
    g.fillStyle = CHART_INK.hand(1);
    g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 5, y); g.lineTo(x, y + 5); g.lineTo(x - 5, y); g.closePath(); g.fill();
    g.restore();
    return;
  }
  if (hostile) {
    g.save();
    g.fillStyle = CHART_INK.danger(0.2);
    g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill();
    g.fillStyle = rgbFill;
    g.beginPath(); g.moveTo(x + 5.5, y); g.lineTo(x, y - 4); g.lineTo(x - 5.5, y); g.lineTo(x, y + 4); g.closePath(); g.fill();
    g.restore();
    return;
  }
  drawBandRing(g, x, y, 6.5, { band: 5, bandA: 0.2, edge: 1.5, edgeA: 0.75 });
  drawBead(g, x, y, shape === 'bearing' ? 2 : 2.8, { bloom: 2.2, bloomA: 0.3 });
}

// Canvas channel for the same hazard marks: path-stroked glyphs (src/ui/glyphs.js) instead of
// font text, so the map layer matches the HUD icon language. hazardTypeGlyph above stays for the
// HTML info lists, where the marks render inline in label text.
const HAZARD_CANVAS_GLYPHS = {
  radiation: 'radiation',
  nebula: 'nebula',
  dense_asteroid: 'dense_asteroid',
  debris: 'debris',
};

function hexToRgba(hex, alpha) {
  // The kit's 62 % / 38 % inks are rgba strings, not hex: re-alpha them instead of falling back.
  const rgba = /^rgba?\(([^)]+)\)$/.exec(String(hex || '').trim());
  if (rgba) {
    const p = rgba[1].split(/[\s,/]+/).filter(Boolean);
    if (p.length >= 3) return 'rgba(' + p[0] + ',' + p[1] + ',' + p[2] + ',' + alpha + ')';
  }
  const s = String(hex || '').replace('#', '');
  if (s.length !== 6) return 'rgba(234,230,223,' + alpha + ')';
  const r = parseInt(s.slice(0, 2), 16), gg = parseInt(s.slice(2, 4), 16), b = parseInt(s.slice(4, 6), 16);
  if (![r, gg, b].every(Number.isFinite)) return 'rgba(234,230,223,' + alpha + ')';
  return 'rgba(' + r + ',' + gg + ',' + b + ',' + alpha + ')';
}

/** 'r,g,b' for a hex or rgba ink — the form the chart instruments take for a tinted light. */
function rgbTriplet(color) {
  const m = /^rgba\(([^,]+),([^,]+),([^,]+),/.exec(hexToRgba(color, 1).replace(/\s+/g, ''));
  return m ? `${m[1]},${m[2]},${m[3]}` : '236,230,216';
}

/** How long a still press on empty space waits before it becomes a laid line. */
export const CHART_LINE_HOLD_MS = 340;

/** A field's kind in words (the lock's own names), for the chart's field labels. */
const FIELD_NAME_BY_TYPE = Object.freeze({
  ast_common_rock: 'Silicate', ast_metallic: 'Metallic', ast_icy: 'Ice', ast_crystalline: 'Crystal',
  ast_gas_cloud: 'Volatile', ast_rare_exotic: 'Exotic',
});

/** "29.5k WU" -> { value: '29.5k', unit: 'WU' }: a reading's figure and its unit, for the thin numeral. */
function splitReading(text) {
  const m = /^(\S+)\s+(.+)$/.exec(String(text || '').trim());
  return m ? { value: m[1], unit: m[2] } : { value: String(text || ''), unit: '' };
}

/** How long a laid line takes to lock into the course before the chart hands over to the flight. */
export const CHART_LOCK_MS = 520;

/**
 * Pin an off-screen mark inside the current viewport even after panning away from the ship.
 */
// Keep the hit target and the pointer on the same ray. Panning can take
// the ship off the chart. Only then use the centre as the bearing origin.
export function drawObjectiveEdge(g, field, x, y, ship, pxPerWU, plotted, preview) {
  const { x: left, y: top, width, height } = field;
  const onGlass = ship && ship.x > left + 16 && ship.x < left + width - 16
    && ship.y > top + 16 && ship.y < top + height - 16;
  const origin = onGlass ? ship : { x: left + width / 2, y: top + height / 2 };
  const tick = edgeTickOnField(field, origin.x, origin.y, x, y,
    plotted ? INK.amberHot : INK.ink0, 'waypoint');
  drawEdgeTick(g, tick.x, tick.y, tick.color, tick.shape, tick.angle);
  const distance = ship && pxPerWU > 0 ? formatDistanceWU(Math.hypot(x - ship.x, y - ship.y) / pxPerWU) : '';
  const cost = plotted ? formatRoutePlanCost(plotted) : preview?.estimate;
  const basis = plotted ? 'Plotted' : preview?.charted ? 'Preview' : 'Straight line · uncharted';
  const label = [distance, basis, cost].filter(Boolean).join(' · ');
  const right = tick.x > left + width / 2;
  const tx = tick.x + (right ? -18 : 18);
  const room = right ? tx - left - 4 : left + width - tx - 4;
  g.save();
  g.font = chartFont(700, 12);
  g.textAlign = right ? 'right' : 'left';
  g.textBaseline = 'middle';
  g.lineWidth = 4;
  g.strokeStyle = 'rgba(5, 7, 10, 0.92)';
  g.fillStyle = tick.color;
  g.strokeText(label, tx, tick.y, room);
  g.fillText(label, tx, tick.y, room);
  g.restore();
  return tick;
}

function edgeTickOnField(field, cx, cy, x, y, color, shape, target) {
  const inset = 16;
  const x0 = field.x + inset, x1 = field.x + field.width - inset;
  const y0 = field.y + inset, y1 = field.y + field.height - inset;
  const dx = x - cx;
  const dy = y - cy;
  let t = 1;
  if (dx > 0) t = Math.min(t, (x1 - cx) / dx);
  if (dx < 0) t = Math.min(t, (x0 - cx) / dx);
  if (dy > 0) t = Math.min(t, (y1 - cy) / dy);
  if (dy < 0) t = Math.min(t, (y0 - cy) / dy);
  t = Math.max(0, t);
  const tx = Math.max(x0, Math.min(x1, cx + dx * t));
  const ty = Math.max(y0, Math.min(y1, cy + dy * t));
  return { x: tx, y: ty, color, shape, target, angle: Math.atan2(dy, dx) };
}

/** Octant bearing for disambiguating same-named gates on the survey table (N/NE/E…). */
export function compassOctant(dx, dz) {
  // Flight north is +z (screen up). This table's sz() adds z, so the mark sits
  // toward the bottom of the chart. The letter stays the flight word.
  return playerBearingLetter(dx, dz);
}

/**
 * When several gates share a display name (continuous residency can keep neighbour-sector twins
 * on-screen), append a compass octant so the table stays legible without inventing new names.
 */
function disambiguateGateLabel(name, x, z, originX, originZ, nameCounts) {
  const base = String(name || 'Gate');
  if (!nameCounts || (nameCounts.get(base) || 0) < 2) return base;
  const bearing = compassOctant((Number(x) || 0) - (Number(originX) || 0), (Number(z) || 0) - (Number(originZ) || 0));
  return bearing ? `${base} · ${bearing}` : base;
}

function makeMapLabelCandidate(g, candidate) {
  const lines = (Array.isArray(candidate.lines) ? candidate.lines : [candidate.text])
    .map((line) => String(line || '').replace(/\s+/g, ' ').trim().slice(0, 36))
    .filter(Boolean)
    .slice(0, 3);
  let width = 0;
  if (g && g.measureText) {
    g.save();
    lines.forEach((line, index) => {
      g.font = index === 0 ? chartFont(640, 13) : chartFont(520, 12, { stretch: 'normal' });
      setTracking(g, index === 0 ? 0.02 : 0.01, index === 0 ? 13 : 12);
      width = Math.max(width, g.measureText(line).width);
    });
    setTracking(g, 0, 12);
    g.restore();
  } else {
    for (const line of lines) width = Math.max(width, line.length * 7);
  }
  return {
    ...candidate,
    text: lines[0] || String(candidate.text || ''),
    lines,
    width: Math.ceil(width) + 10,
    height: lines.length ? 17 + (lines.length - 1) * 15 + 4 : 17,
  };
}

function drawMapLabelBlock(g, placement) {
  if (!placement || !placement.visible) return;
  if (placement.leader) drawLabelLeader(g, placement.leader);
  const lines = Array.isArray(placement.lines) && placement.lines.length
    ? placement.lines
    : [placement.text];
  // A label is words of light on the sky — no plate, no box — over a knocked-out halo so it reads
  // across lanes and fields. Names are bone; the one warm light on the chart is the Hand, so even
  // the goal's own words stay bone (its mark carries the amber).
  const warm = /^#f2b950$/i.test(String(placement.color || ''));
  const color = placement.objective || warm || !placement.color ? CHART_INK.lit(0.97) : placement.color;
  g.save();
  g.textAlign = 'left';
  g.textBaseline = 'top';
  g.lineJoin = 'round';
  const nameLines = Math.max(1, Number(placement.nameLines) || 1);
  for (let index = 0; index < lines.length; index += 1) {
    const primary = index < nameLines;
    const px = primary ? 13 : 12;
    g.font = primary ? chartFont(640, 13) : chartFont(520, 12, { stretch: 'normal' });
    setTracking(g, primary ? 0.02 : 0.01, px);
    const fill = primary
      ? color
      : (index === lines.length - 1 && placement.secondaryColor
        ? placement.secondaryColor
        : CHART_INK.bone(0.74));
    const tx = placement.x + 5;
    const ty = placement.y + 3 + index * 15;
    if (typeof g.strokeText === 'function') {
      g.strokeStyle = 'rgba(9, 22, 31, 0.88)';
      g.lineWidth = 2.4;
      g.strokeText(lines[index], tx, ty);
    }
    g.fillStyle = fill;
    g.fillText(lines[index], tx, ty);
  }
  setTracking(g, 0, 12);
  g.restore();
}

/**
 * Secondary mission mark — one of several points a contract wants visited (`missionMapGeometry`).
 *
 * Deliberately smaller and quieter than the goal pin so a multi-point contract reads as "the
 * objective, plus these" instead of a field of competing objectives. Keyed by role so the pilot can
 * tell a spawned target from a survey site from a signal source without a label. Completed points
 * hollow out and take a strike rather than disappearing, so progress stays legible.
 */
function drawMissionPoint(g, x, y, kind, done) {
  // A contract's other points: quieter than the goal, keyed by role, in bone (the Hand is the goal's).
  const r = 5.5;
  g.save();
  g.lineWidth = 1.8;
  g.strokeStyle = done ? CHART_INK.bone(0.4) : CHART_INK.lit(0.9);
  g.fillStyle = g.strokeStyle;
  if (kind === 'signal') {
    for (let i = 1; i <= 2; i += 1) {
      g.beginPath();
      g.arc(x, y, r * i * 0.72, -Math.PI * 0.78, -Math.PI * 0.22);
      g.stroke();
    }
    g.beginPath(); g.arc(x, y, 1.8, 0, Math.PI * 2); g.fill();
  } else if (kind === 'sample') {
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
    g.beginPath();
    g.moveTo(x - r + 1.6, y); g.lineTo(x + r - 1.6, y);
    g.moveTo(x, y - r + 1.6); g.lineTo(x, y + r - 1.6);
    g.stroke();
  } else {
    // A spawn-tagged target: a ring of light around a bead.
    g.restore();
    drawBandRing(g, x, y, r, { band: 4, bandA: done ? 0.1 : 0.22, edge: 1.6, edgeA: done ? 0.4 : 0.9 });
    drawBead(g, x, y, 1.8, { a: done ? 0.5 : 1, bloom: 2 });
    g.save();
    g.strokeStyle = done ? CHART_INK.bone(0.4) : CHART_INK.lit(0.9);
    g.lineWidth = 1.8;
  }
  if (done) {
    g.beginPath();
    g.moveTo(x - r - 1, y + r + 1); g.lineTo(x + r + 1, y - r - 1);
    g.stroke();
  }
  g.restore();
}

function drawMapGoalMarker(g, x, y, label, viewportWidth = Infinity, labelPos = null, ringRadius = 17, tone = 'hand') {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const text = `GOAL · ${String(label || 'OBJECTIVE').toUpperCase().slice(0, 22)}`;
  // The goal is where the Hand points: a lit ring framing the node (never over it, so the sector it
  // names stays readable), four acquisition ticks, and the amber badge on its crown.
  const ringR = Math.max(17, Number(ringRadius) || 17);
  drawBandRing(g, x, y, ringR, { band: 6, bandA: 0.22, edge: 1.8, edgeA: 0.95 });
  g.save();
  g.strokeStyle = CHART_INK.lit(0.95);
  g.lineWidth = 2;
  for (let i = 0; i < 4; i += 1) {
    const a = Math.PI / 4 + i * (Math.PI / 2);
    const ca = Math.cos(a), sa = Math.sin(a);
    g.beginPath();
    g.moveTo(x + ca * (ringR - 4), y + sa * (ringR - 4));
    g.lineTo(x + ca * (ringR + 4), y + sa * (ringR + 4));
    g.stroke();
  }
  const by = y - ringR;
  const d = 6.5;
  // Amber only when the goal is the course's head; otherwise the badge is a lit bone mark.
  g.fillStyle = tone === 'hand' ? CHART_INK.hand(0.28) : CHART_INK.bone(0.16);
  g.beginPath(); g.arc(x, by, 12, 0, Math.PI * 2); g.fill();
  g.fillStyle = tone === 'hand' ? CHART_INK.hand(1) : CHART_INK.lit(0.95);
  g.beginPath();
  g.moveTo(x, by - d); g.lineTo(x + d, by); g.lineTo(x, by + d); g.lineTo(x - d, by);
  g.closePath();
  g.fill();
  // labelPos === false: the ring speaks alone (a goal inside the sector you are in, seen from the
  // galaxy, is already named by YOU; its plate only covered the neighbours' job badges)
  if (labelPos === false) { g.restore(); return; }
  g.font = chartFont(700, 13);
  setTracking(g, 0.06, 13);
  const width = g.measureText ? g.measureText(text).width : 0;
  const pos = labelPos || edgeAwareMarkerLabelX(width, x, viewportWidth, 21, 8);
  const drawY = pos.y != null ? pos.y : y;
  g.textAlign = pos.align;
  g.textBaseline = pos.baseline || 'middle';
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(5, 7, 10, 0.88)';
  g.lineWidth = 5;
  g.strokeText(text, pos.x, drawY);
  g.fillStyle = CHART_INK.lit(1);
  g.fillText(text, pos.x, drawY);
  setTracking(g, 0, 12);
  g.restore();
}

/**
 * Right-side label placement for a marker, flipping to the left of the marker when the right side
 * would run off the viewport. Clamping the left edge back over the marker (the old behaviour) put
 * the text straight through the ring the label was annotating.
 */
function edgeAwareMarkerLabelX(textWidth, x, viewportWidth, offset, padding = 8) {
  const rightX = x + offset;
  if (!Number.isFinite(viewportWidth) || rightX + textWidth <= viewportWidth - padding) {
    return { x: rightX, align: 'left' };
  }
  if (x - offset - textWidth >= padding) {
    return { x: x - offset, align: 'right' };
  }
  return { x: clampMapLabelX(textWidth, rightX, viewportWidth, padding), align: 'left' };
}

const GOAL_LABEL_SIDES = Object.freeze([
  Object.freeze({ dx: 1, dy: 0, align: 'left', baseline: 'middle' }),
  Object.freeze({ dx: 0, dy: 1, align: 'center', baseline: 'top' }),
  Object.freeze({ dx: 0, dy: -1, align: 'center', baseline: 'bottom' }),
  Object.freeze({ dx: -1, dy: 0, align: 'right', baseline: 'middle' }),
]);

/**
 * A thin reserved rect along the first `stub` px of the player→waypoint tether, measured back from
 * the waypoint. Reserving only the stub near the pin (not the whole line) is enough to push the
 * objective's own label off the dashes without blacking out a corridor other labels could use.
 */
function waypointTetherReserveRect(x1, y1, x2, y2, stub = 90) {
  const ax = x1 - x2;
  const ay = y1 - y2;
  const al = Math.hypot(ax, ay);
  if (al <= 1) return null;
  const len = Math.min(stub, al);
  const ex = x2 + (ax / al) * len;
  const ey = y2 + (ay / al) * len;
  return {
    x: Math.min(x2, ex) - 3,
    y: Math.min(y2, ey) - 3,
    width: Math.abs(ex - x2) + 6,
    height: Math.abs(ey - y2) + 6,
  };
}

/** Liang–Barsky segment/rect test — is any part of the segment inside the rect. */
function segmentHitsRect(x1, y1, x2, y2, rx, ry, rw, rh) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - rx, rx + rw - x1, y1 - ry, ry + rh - y1];
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 4; i += 1) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const r = q[i] / p[i];
      if (p[i] < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return true;
}

/**
 * Goal-label placement. The label must clear its own marker AND the plotted route — the old fixed
 * right-side label lay flat on a route arriving from the right, amber dashes threading amber text.
 * Each candidate side is scored by how many drawn route segments cross its rect; out-of-viewport
 * sides are penalised harder. Ties keep the classic right-side placement (first entry).
 */
function goalLabelPlacement(textWidth, x, y, viewportWidth, viewportHeight, routeSegs, offset = 21, padding = 8, obstacles = null) {
  const textHeight = 12;
  const segs = Array.isArray(routeSegs) ? routeSegs : [];
  const blocks = Array.isArray(obstacles) ? obstacles : [];
  let best = null;
  for (const side of GOAL_LABEL_SIDES) {
    const tx = x + side.dx * offset;
    const ty = y + side.dy * offset;
    const rectX = side.align === 'left' ? tx : side.align === 'right' ? tx - textWidth : tx - textWidth / 2;
    const rectY = side.baseline === 'middle' ? ty - textHeight / 2
      : side.baseline === 'bottom' ? ty - textHeight : ty;
    let score = 0;
    for (const seg of segs) {
      if (segmentHitsRect(seg.x1, seg.y1, seg.x2, seg.y2, rectX, rectY, textWidth, textHeight)) score += 2;
    }
    // a fixed plate (a jobs badge) is text under text: worse than crossing a beam
    for (const b of blocks) {
      if (b && rectX < b.x + b.width && rectX + textWidth > b.x && rectY < b.y + b.height && rectY + textHeight > b.y) score += 6;
    }
    if (Number.isFinite(viewportWidth)
      && (rectX < padding || rectX + textWidth > viewportWidth - padding)) score += 5;
    if (Number.isFinite(viewportHeight)
      && (rectY < padding || rectY + textHeight > viewportHeight - padding)) score += 5;
    if (!best || score < best.score) {
      best = { x: tx, y: ty, align: side.align, baseline: side.baseline, rectX, rectY, score };
    }
  }
  return best;
}

function drawWaypointPin(g, x, y, label, viewportWidth = Infinity, labelPlacement = null, tone = 'hand') {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (tone === 'bone') {
    // The course's head while a new line is laid: the same pin in bone (one Hand at a time).
    drawBandRing(g, x, y, 13, { band: 6, bandA: 0.18, edge: 1.6, edgeA: 0.7 });
    g.save();
    g.fillStyle = CHART_INK.lit(0.8);
    g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6, y); g.lineTo(x, y + 6); g.lineTo(x - 6, y); g.closePath(); g.fill();
    g.restore();
    if (labelPlacement) drawMapLabelBlock(g, labelPlacement);
    return;
  }
  // The course's destination: the Hand's own mark — an amber diamond in its bloom inside a lit ring.
  drawBandRing(g, x, y, 13, { band: 6, bandA: 0.22, edge: 1.8, edgeA: 0.95 });
  g.save();
  g.fillStyle = CHART_INK.hand(0.3);
  g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill();
  g.fillStyle = CHART_INK.hand(1);
  g.beginPath();
  g.moveTo(x, y - 7); g.lineTo(x + 7, y); g.lineTo(x, y + 7); g.lineTo(x - 7, y);
  g.closePath();
  g.fill();
  g.strokeStyle = CHART_INK.handHot(1);
  g.lineWidth = 1.2;
  g.stroke();
  if (!labelPlacement) {
    g.font = chartFont(700, 13);
    setTracking(g, 0.04, 13);
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    const textWidth = g.measureText ? g.measureText(label).width : 0;
    const labelPos = edgeAwareMarkerLabelX(textWidth, x, viewportWidth, 18, 8);
    g.textAlign = labelPos.align;
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(5, 7, 10, 0.88)';
    g.lineWidth = 5;
    g.strokeText(label, labelPos.x, y);
    g.fillStyle = CHART_INK.lit(1);
    g.fillText(label, labelPos.x, y);
    setTracking(g, 0, 12);
  }
  g.restore();
  if (labelPlacement) drawMapLabelBlock(g, labelPlacement);
}

export class ChartMarks {
  /**
   * `host` is the chart screen (its selection, line, layers, camera, click targets and frame outputs);
   * `read` is the screen's read model (sector, mission, course and model builders), injected so this
   * module never imports the screen.
   */
  constructor(host, read) {
    this._host = host;
    this._read = read;
    // What the held course leads to, per kind of course: the plotted route's last sector (galaxy) and
    // the fix the ship flies to (system and local share it, so zooming between them does not replay
    // the draw-in). A change starts the beam drawing itself in.
    this._courseKeys = { route: null, fix: null };
  }

  /**
   * THE HAND: the held course as the amber beam, one painter at every scale. Each level gives the
   * course's screen points (sector to sector at galaxy scale, ship to fix closer in) and what it leads
   * to; the beam draws itself in when that changes, a packet runs it, and it steps back to a faint
   * bone line while a new line is being laid so the line being laid leads.
   */
  _paintCourse(g, kind, leadsTo, pts, { head = true, reduced = false, animT = 0 } = {}) {
    if (leadsTo !== this._courseKeys[kind]) {
      this._courseKeys[kind] = leadsTo;
      this._host._routeDrawStart = leadsTo ? this._host._nowMs() : null;
    }
    if (!pts || pts.length < 2) return;
    const start = this._host._routeDrawStart;
    const progress = reduced ? 1 : Math.min(1, Math.max(0, (this._host._nowMs() - (start == null ? -1e9 : start)) / 520));
    const laying = !!this._host._line;
    drawHandBeam(g, pts, {
      progress: 1 - Math.pow(1 - progress, 3), pulseT: reduced || laying ? null : animT, head,
      alpha: laying ? 0.4 : 1, tone: laying ? 'bone' : 'hand',
    });
  }

  /**
   * The marks of the active level, over the terrain the chart view has painted, then the marks every
   * scale shares. A level resolves where its own things stand (and seats the ship, `_youScreen`); the
   * shared marks — the line being laid and its plot reading, the ship, the scale ruler — are painted
   * once, here, by one painter each, over the level, so they read the same at every zoom.
   */
  paintLevel(g, state, w, h, level) {
    if (level === 'galaxy') this._drawGalaxy(g, state, w, h);
    else if (level === 'system') this._drawSystem(g, state, w, h);
    else this._drawLocal(g, state, w, h);
    const reduced = !!this._host._reduceMotion;
    const animT = this._host._animT || 0;
    this._paintLaidLine(g, state, level, { reduced, animT });
    this._paintShip(g, state, { reduced, animT });
    // One ruler at every scale: the shared camera's pixels per world unit.
    const camera = this._host._cameraOrInit();
    this._drawEdgeScale(g, this._host._clearField(w, h), pixelsPerWU(camera, this._host._cameraViewport(w, h)));
  }

  /**
   * YOU: the fix mark, the operator's tag and the velocity line, one painter at every scale, painted
   * after the level so nothing covers it. The level seats it: `_youScreen` carries the screen point,
   * the heading, the mark's scale, where the tag stands (none where the level gives it no room) and
   * the ship's velocity where the scale is close enough to show it.
   */
  _paintShip(g, state, { reduced, animT }) {
    const you = this._host._youScreen;
    if (!you || !Number.isFinite(you.x) || !Number.isFinite(you.y)) return;
    drawPlayerFixMark(g, you.x, you.y, Number(you.rot) || 0, {
      scale: you.scale || 1,
      pulse: reduced ? 0 : (0.5 + 0.5 * Math.sin(animT * 1.7)),
    });
    const vel = you.velocity;
    const speed = vel ? Math.hypot(Number(vel.x) || 0, Number(vel.z) || 0) : 0;
    if (speed > 0.5) {
      const vLen = Math.min(80, Math.max(22, speed * 0.25));
      const angle = Math.atan2(-vel.z, -vel.x);
      const ex = you.x + Math.cos(angle) * vLen;
      const ey = you.y + Math.sin(angle) * vLen;
      drawBand(g, (cx) => { cx.moveTo(you.x + Math.cos(angle) * 16, you.y + Math.sin(angle) * 16); cx.lineTo(ex, ey); }, { band: 5, bandA: 0.2, edge: 1.6, edgeA: 0.85 });
      drawBead(g, ex, ey, 2.4, { bloom: 2.4, bloomA: 0.28 });
    }
    const tag = you.tag;
    if (!tag) return;
    // The operator's public name (an erased identity reads OPERATOR: UNKNOWN at every scale).
    const text = mapOperatorLabel(state);
    g.save();
    g.font = chartFont(700, 12, { stretch: 'normal' });
    setTracking(g, 0.1, 12);
    g.textAlign = tag.align || 'center';
    g.textBaseline = tag.baseline || 'bottom';
    g.lineJoin = 'round';
    if (typeof g.strokeText === 'function') {
      g.strokeStyle = 'rgba(5, 7, 10, 0.9)';
      g.lineWidth = 4;
      g.strokeText(text, tag.x, tag.y);
    }
    g.fillStyle = CHART_INK.lit(1);
    g.fillText(text, tag.x, tag.y);
    setTracking(g, 0, 12);
    g.restore();
  }

  /** Interaction marks over everything: hover lens, lock-in, hold ring, line reading, scan rings, iris. */
  paintOverlay(g, state, w, h, level) {
    // Hover: a lens of light under a mark the pointer rests on (tokens and marks lift themselves; this
    // is the quieter ring for everything else). Resolved against THIS frame's click targets.
    if (this._host._hoverTarget && !this._host._line) {
      const hoverId = this._host._hoverTarget.id;
      const selectedId = this._host._selectedTarget ? this._host._selectedTarget.id : null;
      if (hoverId != null && hoverId !== selectedId && level !== 'galaxy') {
        for (const target of this._host._clickTargets) {
          if (!target || target.id !== hoverId || target.kind === 'zone') continue;
          if (target.kind === 'station' || target.kind === 'gate' || target.kind === 'poi' || target.kind === 'ship' || target.kind === 'asteroid') break;
          const lift = this._liftAmount(this._host._nowMs());
          drawBandRing(g, target.sx, target.sy, Math.min(40, (target.radiusPx || 14) + 3), { band: 6, bandA: 0.14 * lift, edge: 1.4, edgeA: 0.55 * lift });
          break;
        }
      }
    }

    // The lock-in: the laid line swells into the course and one ice pulse runs it end to end.
    if (this._host._lock && Array.isArray(this._host._lock.pts)) {
      const t = Math.max(0, Math.min(1, (this._host._nowMs() - this._host._lock.t0) / CHART_LOCK_MS));
      const swell = t < 0.35 ? t / 0.35 : 1 - (t - 0.35) / 0.65 * 0.6;
      // Stopped at each disc's rim: the course lies between the sectors, never over their renders.
      const segs = trimPolylineSegments(this._host._lock.pts, this._host._lock.trim || 0);
      const lens = segs.map(([a, b]) => Math.hypot(b.x - a.x, b.y - a.y));
      const total = lens.reduce((sum, v) => sum + v, 0);
      segs.forEach((seg, i) => drawHandBeam(g, seg, { lock: swell, head: i === segs.length - 1 }));
      let run = Math.min(1, t / 0.8) * total;
      for (let i = 0; i < segs.length; i += 1) {
        if (run <= lens[i] || i === segs.length - 1) {
          const u = lens[i] > 0 ? Math.min(1, run / lens[i]) : 1;
          const fade = 1 - Math.max(0, t - 0.8) / 0.2;
          drawPathPulse(g, segs[i], u, { a: fade });
          // the ship rides the line it has just been given, thrown along the course to its end
          const [a0, b0] = segs[i];
          const hx = a0.x + (b0.x - a0.x) * u;
          const hy = a0.y + (b0.y - a0.y) * u;
          g.save();
          g.globalAlpha = Math.max(0, fade);
          g.translate(hx, hy);
          g.fillStyle = 'rgba(5, 7, 10, 0.72)';
          g.beginPath(); g.arc(0, 0, 9, 0, Math.PI * 2); g.fill();
          g.rotate(Math.atan2(b0.y - a0.y, b0.x - a0.x));
          g.fillStyle = CHART_INK.lit(1);
          g.beginPath();
          g.moveTo(7, 0); g.lineTo(-5, -4.4); g.lineTo(-2.6, 0); g.lineTo(-5, 4.4);
          g.closePath();
          g.fill();
          g.restore();
          break;
        }
        run -= lens[i];
      }
    }

    // The hold ring: a still press on empty space turning into a laid line.
    if (this._host._hold && !this._host._line) {
      const p = (this._host._nowMs() - this._host._hold.t0 - 90) / (CHART_LINE_HOLD_MS - 90);
      if (p > 0) drawHoldRing(g, this._host._hold.x, this._host._hold.y, p);
    }

    // The reading that rides a laid line, over everything.
    if (!this._host._lineReading || !this._host._lineReading.numerals) { this._host._lastReadingRect = null; this._lastReadingSeat = null; }
    if (this._host._lineReading) {
      const field = this._host._clearField(w, h);
      // The reading keeps off the marks and their names (the drawn label blocks).
      const avoid = [];
      for (const t of this._host._clickTargets) {
        if (!t || t.kind === 'zone' || !Number.isFinite(t.sx)) continue;
        avoid.push({ x: t.sx, y: t.sy, r: Math.min(60, (t.radiusPx || 12) + 6), w: 2 });
      }
      for (const lb of this._host._lastLabelLayout || []) {
        if (!lb || !lb.visible) continue;
        avoid.push({ x: lb.x + lb.width / 2, y: lb.y + lb.height / 2, r: Math.max(lb.width, lb.height) / 2, w: 1 });
      }
      if (this._host._lineReading.numerals) {
        const r = this._host._lineReading;
        const size = drawLineReadingLarge(g, r.x, r.y, { ...r, measureOnly: true });
        const obs = this._host._readingObstacles || { discs: [], reserved: [] };
        // the reading keeps off the line it describes, too
        const beam = [];
        const pp = Array.isArray(this._host._previewPts) ? this._host._previewPts : [];
        for (let i = 1; i < pp.length; i += 1) beam.push({ x1: pp[i - 1].x, y1: pp[i - 1].y, x2: pp[i].x, y2: pp[i].y });
        const key = `${Math.round(r.x)},${Math.round(r.y)}`;
        const prev = this._lastReadingSeat && this._lastReadingSeat.key === key ? this._lastReadingSeat : null;
        const seat = size ? placeChartCallout({ x: r.x, y: r.y, r: Math.max(10, (r.clear || 12) - 4) }, size.width, size.height, {
          bounds: { x: field.x + 6, y: field.y + 6, width: field.width - 12, height: field.height - 12 },
          reserved: this._host._reservedLabelRects(w, h, obs.reserved),
          // the names may give way to the reading (they keep 24 px off it from the next frame on)
          soft: obs.labels || [],
          discs: obs.discs,
          // the reading never lies across the sector's gate ring (its leader may cross it)
          rings: (obs.rings || []).map((ring) => ({ ...ring, clear: ring.hard ? 14 : ring.clear })),
          segments: (obs.segments || []).concat(beam, beam, beam),
          prefer: prev,
        }) : null;
        const drawn = drawLineReadingLarge(g, r.x, r.y, { ...r, bounds: field, avoid, seat });
        this._host._lastReadingRect = drawn;
        this._lastReadingSeat = drawn ? { key, x: drawn.x, y: drawn.y } : null;
      }
      else drawLineReading(g, this._host._lineReading.x, this._host._lineReading.y, { ...this._host._lineReading, bounds: field, avoid });
    }

    // Scan rings: one expanding ring of bone light, fading.
    for (const ring of this._host._scanRings || []) {
      const a = 1 - ring.t / ring.maxT;
      drawBandRing(g, ring.x, ring.y, Math.max(1, ring.r), { band: 5, bandA: 0.16 * a, edge: 1.6, edgeA: 0.8 * a });
    }

    // Level-transition iris: a ring of light centred on the clear field, gone in under a third of
    // a second, so threshold crossings read as travel through one continuous instrument without
    // stamping text over the player's ship mark.
    if (this._host._iris) {
      const iris = this._host._iris;
      const irisField = this._host._clearField(w, h);
      const icx = irisField.x + irisField.width / 2;
      const icy = irisField.y + irisField.height / 2;
      const p = Math.max(0, Math.min(1, iris.t / iris.maxT));
      const alpha = 1 - p;
      const radius = Math.min(irisField.width, irisField.height) * (0.08 + p * 0.44);
      drawBandRing(g, icx, icy, radius, { band: 7, bandA: 0.12 * alpha, edge: 1.6, edgeA: 0.65 * alpha });
      drawBandRing(g, icx, icy, radius * 0.92, { band: 0, edge: 1, edgeA: 0.32 * alpha });
    }
  }

  /** How lifted the hovered (or snapped) mark is, 0..1 — the lens rising under the pointer. */
  _liftAmount(now) {
    if (this._host._reduceMotion) return 1;
    const t = Math.max(0, Math.min(1, (now - (this._host._hoverSince || 0)) / 180));
    return 1 - Math.pow(1 - t, 3);
  }


  /**
   * Geometry of the edge ruler (bar + "N WU per bar" caption) in the clear field's lower-right
   * (clear of `.gmh-tools` in the lower-left). Shared by the paint path and the label reserve.
   */
  _edgeScaleLayout(field, pxPerWU) {
    if (!(pxPerWU > 0) || !field || !(field.width > 0) || !(field.height > 0)) return null;
    // The round distance whose bar lands nearest a 140 px target (1/2/2.5/5 decades), so the
    // figure stays honest at every zoom instead of inheriting a clamp.
    const targetPx = 140;
    const rawWU = targetPx / pxPerWU;
    const pow = Math.pow(10, Math.floor(Math.log10(Math.max(1e-9, rawWU))));
    let wu = pow;
    let bestErr = Infinity;
    for (const m of [1, 2, 2.5, 5, 10]) {
      const candidate = m * pow;
      const err = Math.abs(candidate * pxPerWU - targetPx);
      if (err < bestErr) { bestErr = err; wu = candidate; }
    }
    if (!(wu > 0)) return null;
    const px = Math.max(24, Math.min(field.width * 0.3, wu * pxPerWU));
    const text = `${formatDistanceWU(wu)} per bar`;
    const textW = Math.max(px, Math.ceil(text.length * 7.2));
    const x = Math.max(field.x + 10, field.x + field.width - textW - 14);
    const y = field.y + field.height - 16;
    return { x, y, px, wu, text };
  }


  /**
   * Reserved rect covering the edge ruler (caption above the bar, ticks included) so the label
   * solver keeps zone names clear of "N WU per bar".
   */
  _edgeScaleReservedRect(field, pxPerWU) {
    const layout = this._edgeScaleLayout(field, pxPerWU);
    if (!layout) return null;
    // ~7.2 CSS px per glyph at the 12px chart face; pad so a long "2500 WU per bar" stays covered.
    const textW = Math.max(layout.px, Math.ceil(layout.text.length * 7.2));
    return {
      x: layout.x - 8,
      y: layout.y - 28,
      width: textW + 16,
      height: 40,
    };
  }


  /**
   * The edge ruler: one honest bar of light on the field's lower-left, reading the scale of THIS
   * view — the round distance whose bar lands in a legible 72–200 px window. The dial's ring-crown
   * reading was retired with the dial; this is where distance lives now, and it is true at every
   * zoom because it derives from the live pixels-per-WU. Pure canvas; headless-safe.
   */
  _drawEdgeScale(g, field, pxPerWU) {
    if (!g || typeof g.moveTo !== 'function') return;
    const layout = this._edgeScaleLayout(field, pxPerWU);
    if (!layout) return;
    const { x, y, px, text } = layout;
    drawBand(g, (c) => { c.moveTo(x, y); c.lineTo(x + px, y); }, { band: 6, bandA: 0.18, edge: 1.6, edgeA: 0.72 });
    drawBand(g, (c) => { c.moveTo(x, y - 5); c.lineTo(x, y + 5); }, { band: 0, edge: 1.6, edgeA: 0.72 });
    drawBand(g, (c) => { c.moveTo(x + px, y - 5); c.lineTo(x + px, y + 5); }, { band: 0, edge: 1.6, edgeA: 0.72 });
    g.font = chartFont(600, 12, { stretch: 'normal' });
    g.textAlign = 'left';
    g.textBaseline = 'bottom';
    g.fillStyle = CHART_INK.bone(0.75);
    g.fillText(text, x, y - 8);
  }


  /**
   * Seat this frame's labels with the anchored placer (src/ui/orrery/chartLabels.js): every name
   * within a few pixels of its mark or on a leader to it, never over a mark, never across a ring,
   * never outside the clear field. The marks already on the table (this frame's click targets) are
   * obstacles; `extra` adds rings, discs, lanes and rects a level knows about.
   */
  /**
   * Paint a solved label layout with fades. A name that comes into view while the chart moves fades
   * up, and one the solver drops fades out where it last stood, instead of blinking on and off
   * between two frames. Whatever a level shows on its first frame shows at once.
   */
  _paintLabels(g, layout, skip = null) {
    const now = this._host._nowMs();
    const first = !this._host._labelFades;
    const fades = this._host._labelFades || (this._host._labelFades = new Map());
    const instant = first || this._host._reduceMotion;
    const seen = new Set();
    let fading = false;
    for (const pl of layout || []) {
      if (!pl || !pl.visible || (skip && skip(pl))) continue;
      const id = String(pl.id);
      seen.add(id);
      let fade = fades.get(id);
      if (!fade) { fade = { a: instant ? 1 : 0, t: now }; fades.set(id, fade); }
      fade.a = Math.min(1, fade.a + Math.max(0, now - fade.t) / LABEL_FADE_IN_MS);
      fade.t = now;
      fade.last = pl;
      if (fade.a < 1) fading = true;
      if (fade.a >= 1) drawMapLabelBlock(g, pl);
      else { g.save(); g.globalAlpha *= fade.a; drawMapLabelBlock(g, pl); g.restore(); }
    }
    for (const [id, fade] of fades) {
      if (seen.has(id)) continue;
      fade.a -= Math.max(0, now - fade.t) / LABEL_FADE_OUT_MS;
      fade.t = now;
      if (this._host._reduceMotion || !(fade.a > 0) || !fade.last) { fades.delete(id); continue; }
      fading = true;
      g.save(); g.globalAlpha *= fade.a; drawMapLabelBlock(g, fade.last); g.restore();
    }
    this._host._labelFading = fading;
  }


  _placeLabels(candidates, w, h, { reserved = [], rings = [], discs = [], segments = [], recoveryLabelId = null } = {}) {
    // A laid line's reading hangs over the chart: names keep 24 px clear of where it stands.
    const readingRect = this._host._line && this._host._lastReadingRect ? this._host._lastReadingRect : null;
    const keepOff = readingRect
      ? [{ x: readingRect.x - 24, y: readingRect.y - 24, width: readingRect.width + 48, height: readingRect.height + 48 }]
      : [];
    const field = this._host._clearField(w, h);
    // Canvas edge scale ("N WU per bar") is not DOM chrome; reserve it from the same layout the
    // painter uses. Prefer the level's pending px/WU (galaxy graph vs system camera), else the view.
    const edgePx = Number(this._host._edgeScalePxPerWU) > 0
      ? Number(this._host._edgeScalePxPerWU)
      : (this._host._view && Number(this._host._view.pxPerWU) > 0 ? Number(this._host._view.pxPerWU) : 0);
    const edgeRect = this._edgeScaleReservedRect(field, edgePx);
    const marks = [];
    for (const t of this._host._clickTargets) {
      if (!t || t.kind === 'zone' || t.edgeTick || !Number.isFinite(t.sx) || !Number.isFinite(t.sy)) continue;
      marks.push({ x: t.sx, y: t.sy, r: Math.min(44, Math.max(6, (t.radiusPx || 10) - 2)) });
    }
    if (this._host._youScreen) marks.push({ x: this._host._youScreen.x, y: this._host._youScreen.y, r: 16 });
    // the mark the pointer rests on (or a line snaps to) always names itself
    const reach = [this._host._hoverTarget && this._host._hoverTarget.id, this._host._line && this._host._line.snap && this._host._line.snap.id]
      .filter((id) => id != null).map((id) => ':' + String(id));
    if (reach.length) {
      candidates = candidates.map((c) => (reach.some((tail) => String(c.id || '').endsWith(tail)) ? { ...c, force: true } : c));
    }
    // ...and keep off the line being laid (last frame's beam): a name never sits on the Hand
    const beam = [];
    const bp = this._host._line && Array.isArray(this._host._previewPts) ? this._host._previewPts : [];
    for (let i = 1; i < bp.length; i += 1) beam.push({ x1: bp[i - 1].x, y1: bp[i - 1].y, x2: bp[i].x, y2: bp[i].y });
    const reservedAll = reserved.concat(keepOff);
    if (edgeRect) reservedAll.push(edgeRect);
    const environment = {
      bounds: field,
      reserved: this._host._reservedLabelRects(w, h, reservedAll),
      discs: marks.concat(discs),
      rings,
      segments: beam.length ? segments.concat(beam, beam, beam, beam, beam, beam) : segments,
      maxLeader: 64,
      // a holder's name over its basin (painted by the terrain view): a place's name takes another seat
      // rather than print across it, and covers it only when no seat near the mark is clear
      soft: (this._host._chartView && Array.isArray(this._host._chartView.holderNameRects)
        ? this._host._chartView.holderNameRects.map((r) => ({ ...r })) : []),
    };
    // Both navigation names must clear the rail's veil; solve them together before reserving
    // their seats for the other labels. The veil edge shares the chrome measurement cache.
    let navigationPlacements = [];
    if (recoveryLabelId && Number.isFinite(this._host._clearFieldCache?.veilRight)) {
      const left = Math.max(field.x, this._host._clearFieldCache.veilRight);
      if (left + 40 < field.x + field.width) {
        const bounds = { ...field, x: left, width: field.x + field.width - left };
        const navigation = candidates.filter(c => c.id === recoveryLabelId || c.id === 'objective:active-waypoint')
          .map(c => c.id === recoveryLabelId ? { ...c, priority: 1001 } : c);
        let proposed = placeChartLabels(navigation, { ...environment, bounds,
          priorityOf: mapLabelPriority, eligible: mapLabelEligible });
        if (proposed.some(p => !p.visible || p.x < left + 4)) {
          proposed = placeChartLabels(navigation.map(c => ({ ...c, leaderOnly: true, dock: bounds })),
            { ...environment, bounds, priorityOf: mapLabelPriority, eligible: mapLabelEligible });
        }
        if (proposed.length && proposed.every(p => p.visible && p.x >= left + 4)) {
          navigationPlacements = proposed;
          environment.reserved.push(...proposed);
          candidates = candidates.filter(c => c.id !== recoveryLabelId && c.id !== 'objective:active-waypoint');
        }
      }
    }
    const priorityOf = mapLabelPriority, eligible = mapLabelEligible;
    const input = { candidates, environment };
    const reusable = this._host._visible === true && levelForZoom(this._host._zoom) === 'galaxy'
      && typeof structuredClone === 'function';
    const last = this._host._labelSolveReuse;
    const bindings = reusable && last && last.root === this._host._root && last.context === this._host._ctx
      && last.state === this._host._ctx?.state && last.priorityOf === priorityOf && last.eligible === eligible
      ? matchLabelSolveInputs(last.snapshot.input, input) : null;
    let placed;
    if (bindings) placed = freshLabelSolveResult(last.snapshot.placed, bindings);
    else {
      // Last frame's seats ride along (outside `environment`, which the reuse check compares as
      // plain data): a name holds its seat while the chart pans and zooms under it.
      placed = placeChartLabels(candidates, { ...environment, priorityOf, eligible, previous: this._labelSeats || null });
      this._host._labelSolveReuse = null;
      if (reusable && matchLabelSolveInputs(input, input)) {
        try {
          // Snapshot input and output TOGETHER: structuredClone retains their shared references,
          // while mutations to a caller's previous result cannot poison the next frame's solve.
          const snapshot = structuredClone({ input, placed });
          this._host._labelSolveReuse = { snapshot, priorityOf, eligible,
            root: this._host._root, context: this._host._ctx, state: this._host._ctx?.state };
        } catch (_) { /* unsupported data keeps the original uncached solve */ }
      }
    }
    if (navigationPlacements.length) placed.unshift(...navigationPlacements);
    const seats = new Map();
    for (const pl of placed) if (pl && pl.visible && pl.seatKey !== undefined) seats.set(String(pl.id), pl.seatKey);
    this._labelSeats = seats;
    // what the drag reading must keep off: the marks, the names and the level's own rects
    this._host._readingObstacles = {
      segments,
      rings,
      discs: marks.concat(discs),
      reserved,
      labels: placed.filter((pl) => pl.visible).map((pl) => ({ x: pl.x, y: pl.y, width: pl.width, height: pl.height })),
    };
    return placed;
  }


  /** What a laid (or focused) line would lay a course to, if anything. */
  _previewTarget() {
    if (this._host._line) return this._host._line.snap || null;
    const t = this._host._selectedTarget;
    if (!t || t.kind === 'waypoint' || t.objective) return null;
    const state = this._host._ctx && this._host._ctx.state;
    if (t.kind === 'sector') {
      const sid = t.sectorId || t.id;
      if (!sid || (state && sid === this._read.currentSectorId(state))) return null;
      const route = state && state.nav && state.nav.route;
      const dest = route && route.legs && route.legs.length ? route.legs[route.legs.length - 1].to : null;
      if (dest === sid) return null;
    }
    return this._read.resolveCourseTarget(t) ? t : null;
  }


  /**
   * The line being laid, or the course a focused target would take, and the plot reading that rides
   * it — one painter at every scale, over the level. At the galaxy scale the line runs the planned
   * jumps from sector to sector and stops at each disc's rim (as the laid course does when it locks);
   * closer in it runs straight from the ship to the mark. Writes the frame's preview polyline and the
   * line reading the overlay seats.
   */
  _paintLaidLine(g, state, level, { reduced, animT }) {
    const target = this._previewTarget();
    const laying = !!this._host._line;
    const you = this._host._youScreen;
    const beam = { alpha: laying ? 0.92 : 0.5, pulseT: laying && !reduced ? animT * 1.4 : null, width: laying ? 1 : 0.8 };
    const sid = level === 'galaxy' ? this._read.galaxySelectionSector(target, this._read.currentSectorId(state)) : null;
    if (sid) {
      const plan = this._host._previewPathTo(sid);
      if (!plan) return;
      const screenOf = this._host._galaxyScreen;
      const pts = screenOf ? plan.ids.map((id) => screenOf.get(id)).filter(Boolean) : [];
      if (pts.length < 2) return;
      this._host._previewPts = pts;
      const segs = trimPolylineSegments(pts, (this._host._galaxyTokenR || 20) + 3);
      segs.forEach((seg, i) => drawHandBeam(g, seg, { ...beam, head: i === segs.length - 1 }));
      if (laying) {
        const hops = plan.ids.length - 1;
        let wu = 0;
        for (let i = 1; i < plan.ids.length; i += 1) {
          const a = sectorLocalToGlobalForSector({ x: 0, z: 0 }, plan.ids[i - 1]);
          const b = sectorLocalToGlobalForSector({ x: 0, z: 0 }, plan.ids[i]);
          wu += Math.hypot(b.x - a.x, b.z - a.z);
        }
        const route = plan.route;
        const fuel = route && Number.isFinite(Number(route.totalFuel)) ? `FUEL ${Math.round(Number(route.totalFuel))}` : 'FUEL —';
        const charge = route && Array.isArray(route.legs) ? route.legs.reduce((s, leg) => s + (Number(leg.charge) || 0), 0) : 0;
        const dist = splitReading(formatDistanceWU(wu));
        const quiet = [fuel];
        if (charge > 0) quiet.push(`ALIGN ${formatDurationS(charge)}`);
        const anchor = Number.isFinite(target.sx) ? target : null;
        this._host._lineReading = {
          x: anchor ? anchor.sx : this._host._line.x, y: anchor ? anchor.sy : this._host._line.y,
          clear: anchor ? (anchor.radiusPx || 14) + 8 : 12,
          title: String(target.name || this._read.sectorNameOf(state, sid)).toUpperCase(),
          numerals: [{ value: String(hops), unit: pluralWord(hops, 'JUMP', 'JUMPS') }, { value: dist.value, unit: dist.unit }],
          figures: quiet.join('  ·  '),
          note: 'RELEASE TO LAY  ·  ESC TO DROP',
        };
      }
      return;
    }
    if (!you) return;
    if (level !== 'galaxy' && target && Number.isFinite(target.sx) && Number.isFinite(target.sy)) {
      this._host._previewPts = [{ x: you.x, y: you.y }, { x: target.sx, y: target.sy }];
      drawHandBeam(g, this._host._previewPts, beam);
      if (laying) {
        const player = this._read.playerEntity(state);
        const payload = this._read.resolveCourseTarget(target);
        const pos = payload && payload.pos;
        const numerals = [];
        let figures = payload && payload.type === 'sector' ? 'ROUTE TO SECTOR' : '';
        if (player && player.pos && pos) {
          const d = Math.hypot(pos.x - player.pos.x, pos.z - player.pos.z);
          const dist = splitReading(formatDistanceWU(d));
          numerals.push({ value: dist.value, unit: dist.unit });
          const v = player.vel ? Math.hypot(player.vel.x || 0, player.vel.z || 0) : 0;
          if (v >= 1) numerals.push({ value: formatDurationS(d / v), unit: 'ETA' });
          else figures = [figures, 'ETA — MAKE WAY'].filter(Boolean).join('  ·  ');
        }
        this._host._lineReading = {
          x: target.sx, y: target.sy,
          clear: Math.min(30, (target.radiusPx || 12)) + 8,
          title: String(target.name || payload && payload.label || 'Mark').toUpperCase(),
          numerals,
          figures,
          note: 'RELEASE TO LAY  ·  ESC TO DROP',
        };
      }
      return;
    }
    if (laying) this._drawLooseLine(g, you, reduced, animT);
  }


  /** A line not yet on any mark: a faint beam to the pointer and a ring where it would land. */
  _drawLooseLine(g, you, reduced, animT) {
    const line = this._host._line;
    if (!line) return;
    drawHandBeam(g, [{ x: you.x, y: you.y }, { x: line.x, y: line.y }], { alpha: 0.42, head: false, width: 0.8, pulseT: reduced ? null : animT * 1.4 });
    drawBandRing(g, line.x, line.y, 10, { band: 5, bandA: 0.14, edge: 1.4, edgeA: 0.6 });
    this._host._lineReading = {
      x: line.x, y: line.y,
      title: 'LAY THE LINE',
      figures: ['ONTO A SECTOR, STATION', 'OR CONTACT'],
      note: 'RELEASE HERE OR ESC TO DROP',
    };
  }


  // --- GALAXY DRAW ---
  // §34 row 523: persisted world receipts painted on the chart. Every mark comes from
  // model.worldMarks — the reader over the persisted facts; nothing is invented here.
  _drawWorldReceipts(g, model, sx, sy, tokenR) {
    const marks = model && model.worldMarks;
    if (!marks) return;
    const GARDEN_RGB = '126,196,140';

    // The tide line: a second ring outside the token — film thin, bloom broken, choked heavy.
    for (const t of marks.tide || []) {
      if (!t || t.band === 'clear' || t.band == null) continue;
      const x = sx(t.x), y = sy(t.y);
      const spec = t.band === 'choked'
        ? { band: 6, bandA: 0.3, edge: 2, edgeA: 0.8 }
        : t.band === 'bloom'
          ? { band: 5, bandA: 0.24, edge: 1.6, edgeA: 0.62, dash: [5, 4] }
          : { band: 4, bandA: 0.18, edge: 1.3, edgeA: 0.45, dash: [3, 5] };
      drawBandRing(g, x, y, tokenR + 7, { rgb: GARDEN_RGB, ...spec });
    }

    // Gate audits: the weld is on the road — a seal bar across the lane midpoint when closed,
    // a weld-progress arc while the scaffold stands. Scheduled-but-unbuilt stays off.
    for (const gate of marks.gates || []) {
      if (!gate || (!gate.closed && !Number.isFinite(Number(gate.weld)))) continue;
      const ax = sx(gate.ax), ay = sy(gate.ay), bx = sx(gate.bx), by = sy(gate.by);
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      const ang = Math.atan2(by - ay, bx - ax);
      const nx = -Math.sin(ang), ny = Math.cos(ang);
      if (gate.closed) {
        drawBand(g, (c) => { c.moveTo(mx - nx * 9, my - ny * 9); c.lineTo(mx + nx * 9, my + ny * 9); },
          { rgb: '255,80,56', band: 6, bandA: 0.3, edge: 2.2, edgeA: 0.9 });
        drawBead(g, mx, my, 2.4, { rgb: '255,80,56', a: 0.95 });
      } else {
        const weld = Math.max(0.12, Math.min(1, Number(gate.weld) || 0));
        drawBandRing(g, mx, my, 6.5, { rgb: '255,217,140', band: 4, bandA: 0.22, edge: 1.5, edgeA: 0.7,
          from: -Math.PI / 2, to: -Math.PI / 2 + Math.PI * 2 * weld });
      }
    }

    // Node-side badges, stacked at the token's lower-right: structures, gardens, lit paths,
    // the trophy wall and colossus remains — one small mark per persisted fact.
    const badges = new Map();
    const take = (sectorId, fn) => {
      if (!sectorId) return;
      const list = badges.get(sectorId) || [];
      list.push(fn);
      badges.set(sectorId, list);
    };
    for (const s of marks.structures || []) {
      take(s.sectorId, (g2, x, y) => {
        if (s.kind === 'homestead') {
          g2.save();
          g2.fillStyle = CHART_INK.phos(s.stranded ? 0.45 : 0.9);
          g2.fillRect(x - 3.5, y - 3.5, 7, 7);
          g2.restore();
        } else {
          g2.save();
          g2.fillStyle = CHART_INK.lit(0.95);
          g2.beginPath();
          g2.moveTo(x, y - 4.5); g2.lineTo(x + 4.5, y); g2.lineTo(x, y + 4.5); g2.lineTo(x - 4.5, y);
          g2.closePath(); g2.fill();
          g2.restore();
        }
      });
    }
    for (const gd of marks.gardens || []) {
      take(gd.sectorId, (g2, x, y) => drawBead(g2, x, y, 3, { rgb: GARDEN_RGB, a: 0.95 }));
    }
    for (const lp of marks.litPaths || []) {
      take(lp.sectorId, (g2, x, y) => {
        drawBand(g2, (c) => { c.moveTo(x - 5, y + 2); c.lineTo(x, y - 3); c.lineTo(x + 5, y + 2); },
          { rgb: '255,217,140', band: 3, bandA: lp.operational ? 0.3 : 0.14, edge: 1.2, edgeA: lp.operational ? 0.9 : 0.45 });
      });
    }
    if (marks.trophyWall && marks.trophyWall.x != null) {
      take(marks.trophyWall.sectorId, (g2, x, y) => {
        g2.save();
        g2.fillStyle = CHART_INK.hand(0.95);
        g2.beginPath();
        g2.moveTo(x, y - 5); g2.lineTo(x + 1.6, y - 1.6); g2.lineTo(x + 5, y - 1.6);
        g2.lineTo(x + 2.4, y + 0.8); g2.lineTo(x + 3.6, y + 5); g2.lineTo(x, y + 2.2);
        g2.lineTo(x - 3.6, y + 5); g2.lineTo(x - 2.4, y + 0.8); g2.lineTo(x - 5, y - 1.6);
        g2.lineTo(x - 1.6, y - 1.6);
        g2.closePath(); g2.fill();
        g2.restore();
        g2.save();
        g2.font = chartFont(700, 10);
        g2.fillStyle = CHART_INK.hand(0.9);
        g2.textAlign = 'left'; g2.textBaseline = 'middle';
        g2.fillText(String(marks.trophyWall.count), x + 7, y);
        g2.restore();
      });
    }
    for (const r of marks.colossus || []) {
      take(r.sectorId, (g2, x, y) => {
        g2.save();
        g2.strokeStyle = CHART_INK.bone(0.9);
        g2.lineWidth = 1.6;
        g2.beginPath();
        g2.moveTo(x - 3.5, y - 3.5); g2.lineTo(x + 3.5, y + 3.5);
        g2.moveTo(x + 3.5, y - 3.5); g2.lineTo(x - 3.5, y + 3.5);
        g2.stroke();
        g2.restore();
        drawBandRing(g2, x, y, 5.5, { band: 3, bandA: 0.16, edge: 1, edgeA: 0.5 });
      });
    }
    for (const [sectorId, fns] of badges) {
      const n = (model.nodes || []).find((node) => node.id === sectorId);
      if (!n) continue;
      const bx = sx(n.x) + tokenR + 6;
      let by = sy(n.y) - tokenR * 0.4;
      for (const fn of fns) {
        fn(g, bx, by);
        by += 14;
      }
    }
  }


  _drawGalaxy(g, state, w, h) {
    const model = this._read.buildGalaxyModel(state);
    const visiblePresence = visibleGalaxyPresence(model, this._host._layers.faction);
    setMapCanvasAriaLabel(this._host._canvas, 'galaxy', visiblePresence, {
      chartedCount: model.nodes.filter((node) => node.charted).length,
    });
    if (!model.nodes.length) { this._host._youScreen = null; return; }

    // SLICE B — GALAXY is the first builder migrated onto the unified camera (ADR D3 step 3, which
    // prescribes galaxy → system → local because galaxy is nearly global already).
    //
    // What changed: scale and centre no longer come from a per-level auto-fit plus a frozen
    // `cam.zoom`. They come from ONE camera state shared with every other level, so crossing a scale
    // threshold preserves `focusGlobal` and reads as zooming rather than as switching maps.
    //
    // What did NOT change: the projection ARITHMETIC, or the graph frame the nodes live in.
    // `node.x`/`node.y` remain authored graph units and are still what `sx`/`sy` consume — the
    // camera simply supplies the centre and the scale, converted into graph units once, here.
    const camera = this._host._cameraOrInit();
    const viewport = this._host._cameraViewport(w, h);
    // Pixels per GRAPH unit. `pixelsPerWU` is per WORLD unit and one graph unit is one lattice cell,
    // so the lattice quantum is the conversion — the same one buildGalaxyModel uses for the player.
    const graphScale = pixelsPerWU(camera, viewport) * SECTOR_ORIGIN_LATTICE_WU;
    const cam = this._host._cams.galaxy;

    this._host._view = { level: 'galaxy', baseScale: graphScale, pxPerWU: pixelsPerWU(camera, viewport), camera };
    const sx = (x) => viewport.x + w / 2 + MAP_SCREEN_AXIS * (x - cam.cx) * graphScale;
    const sy = (y) => viewport.y + h / 2 + MAP_SCREEN_AXIS * (y - cam.cy) * graphScale;
    const nodeById = new Map(model.nodes.map((n) => [n.id, n]));
    const reduced = !!this._host._reduceMotion;
    const now = this._host._nowMs();
    const animT = this._host._animT || 0;
    const dpr = this._host._dpr || 1;

    const field = this._host._clearField(w, h);
    const fieldPad = 14;
    const inGalaxyField = (x, y) => x >= field.x - fieldPad && x <= field.x + field.width + fieldPad
      && y >= field.y - fieldPad && y <= field.y + field.height + fieldPad;

    // The token's rest size follows the chart's scale: about half the shortest charted lane, so the
    // produced art reads (≈64-80 px at the default framing) and neighbours never touch.
    let shortest = Infinity;
    for (const e of model.edges) {
      if (!e.charted) continue;
      shortest = Math.min(shortest, Math.hypot((e.bx - e.ax) * graphScale, (e.by - e.ay) * graphScale));
    }
    const tokenCap = Math.max(84, Math.min(w, h) * 0.094);
    const tokenSize = Math.max(36, Math.min(tokenCap, Number.isFinite(shortest) ? shortest * 0.44 : 68));
    const tokenR = tokenSize / 2;
    this._host._galaxyTokenR = tokenR;
    const screenOf = new Map();
    for (const n of model.nodes) screenOf.set(n.id, { x: sx(n.x), y: sy(n.y) });
    this._host._galaxyScreen = screenOf;

    // THE TERRAIN is the chart view's baked tiles (painted in _draw, before
    // this level): sector basins in their holders' hues, lanes, fronts —
    // one ground at every scale. What this level still resolves itself is
    // the lane dressing: each holder's colours and which holder pairs are
    // at war or tense (read from the factions' own record, never written).
    let groundColours = new Map();
    let frontOf = () => null;
    let groundNodeById = new Map();
    try {
      const groundNodes = model.nodes.map((n) => {
        const at = screenOf.get(n.id);
        return {
          id: n.id, x: at.x, y: at.y, charted: n.charted, ownerId: n.ownerId, color: n.color,
          current: !!n.current,
        };
      });
      groundNodeById = new Map(groundNodes.map((n) => [n.id, n]));
      for (const n of groundNodes) {
        if (!groundColours.has(n.ownerId)) groundColours.set(n.ownerId, dominionColours(n.ownerId, n.color));
      }
      // The faction-front read (war / tense per holder pair) lives with the chart's
      // front layer in chartObjective.js; this draw only asks it per lane.
      frontOf = (ownerA, ownerB) => factionFrontFor(state, ownerA, ownerB);
    } catch (_) { groundColours = new Map(); groundNodeById = new Map(); }

    g.save();
    g.beginPath();
    g.rect(field.x - fieldPad, field.y - fieldPad, field.width + fieldPad * 2, field.height + fieldPad * 2);
    g.clip();

    // Lanes. A charted lane is a band of light with body under a crisp edge; a lane into unknown
    // space is only a stub of light leaving what you know, fading into rumour.
    for (const e of model.edges) {
      const ax = sx(e.ax), ay = sy(e.ay), bx = sx(e.bx), by = sy(e.by);
      if (e.charted) {
        const ga = groundNodeById.get(e.from);
        const gb = groundNodeById.get(e.to);
        if (ga && gb && this._host._layers.faction) {
          // each lane runs from one holder's hue to the other's; a lane between holders at war runs hot
          drawDominionLane(g, ga, gb, groundColours, { war: !!this._host._layers.events && frontOf(ga.ownerId, gb.ownerId) === 'war' });
        } else {
          drawBand(g, (c) => { c.moveTo(ax, ay); c.lineTo(bx, by); }, { band: 8, bandA: 0.27, edge: 1.7, edgeA: 0.62, halo: 20, haloA: 0.04 });
        }
        continue;
      }
      if (!this._host._layers.discovery) continue;
      const na = nodeById.get(e.from);
      const nb = nodeById.get(e.to);
      const L = Math.hypot(bx - ax, by - ay);
      if (!(L > 1)) continue;
      const stub = (x0, y0, x1, y1, len, a) => {
        const k = Math.min(1, len / L);
        const grad = g.createLinearGradient ? g.createLinearGradient(x0, y0, x0 + (x1 - x0) * k, y0 + (y1 - y0) * k) : null;
        if (grad) { grad.addColorStop(0, CHART_INK.bone(a)); grad.addColorStop(1, CHART_INK.bone(0)); }
        g.save();
        g.lineCap = 'round';
        g.strokeStyle = grad || CHART_INK.bone(a * 0.5);
        g.lineWidth = 2.2;
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k); g.stroke();
        g.restore();
      };
      stub(ax, ay, bx, by, na && na.charted ? L * 0.42 : 22, na && na.charted ? 0.4 : 0.22);
      stub(bx, by, ax, ay, nb && nb.charted ? L * 0.42 : 22, nb && nb.charted ? 0.4 : 0.22);
    }

    // Traffic: ice packets running the charted lanes that carry it (the sectors' own traffic rates);
    // with the market lens on, trade pressure sets their direction and push. Reduced motion leaves a
    // still bead on each lane that carries traffic.
    for (const e of model.edges) {
      if (!e.charted) continue;
      const ra = this._read.sectorRecordById(state, e.from);
      const rb = this._read.sectorRecordById(state, e.to);
      const flow = Math.min(Number(ra && ra.trafficPerMin) || 0, Number(rb && rb.trafficPerMin) || 0);
      if (!(flow > 0)) continue;
      let dir = cosmeticHash01(e.from + '>' + e.to) < 0.5 ? 1 : -1;
      let strength = Math.min(1, flow / 20);
      if (this._host._layers.market) {
        const sa = sectorSignalFor(state, e.from);
        const sb = sectorSignalFor(state, e.to);
        if (sa && sb) {
          const gradient = sb.pricePressure - sa.pricePressure;
          if (Math.abs(gradient) >= 0.03) {
            dir = gradient > 0 ? 1 : -1;
            strength = Math.max(strength, Math.min(1, Math.abs(gradient) / 0.35));
          }
        }
      }
      const a = screenOf.get(dir > 0 ? e.from : e.to);
      const b = screenOf.get(dir > 0 ? e.to : e.from);
      if (!a || !b) continue;
      const phase = cosmeticHash01(e.from + '|' + e.to);
      const count = strength > 0.6 ? 2 : 1;
      for (let k = 0; k < count; k += 1) {
        const u = reduced ? (0.5 + k * 0.2) : (animT * (0.05 + strength * 0.07) + phase + k / count) % 1;
        drawLaneComet(g, a.x, a.y, b.x, b.y, u, { len: reduced ? 6 : 14, a: 0.17 + strength * 0.12, trim: tokenR + 2 });
      }
    }

    // MAPS-2 lenses: read once per frame. Trade reads prices only through sectorTradeRead in
    // chart/chartLayers.js (the price model is being rebuilt; that read is the seam). Jobs count the posted offers the player has seen.
    // Both reads are cached per second of game time and per selected good: a pan or an animation
    // frame reuses them.
    const lensKey = `${Math.floor(Number(state.simTime) || 0)}|${this._host._selectedCommodity}|${this._host._layers.market ? 1 : 0}${this._host._layers.mission ? 1 : 0}`;
    const lensCache = this._lensCache && this._lensCache.key === lensKey && this._lensCache.state === state ? this._lensCache : null;
    const galaxyTrade = lensCache ? lensCache.trade : (this._host._layers.market ? sectorTradeRead(state, this._host._selectedCommodity, SECTORS) : null);
    let galaxyJobs = lensCache ? lensCache.jobs : null;
    let galaxyTrackedSector = lensCache ? lensCache.tracked : null;
    if (this._host._layers.mission && !lensCache) {
      galaxyJobs = new Map();
      const stationSector = new Map();
      for (const sec of SECTORS) for (const st of sec.stations || []) if (st && st.id) stationSector.set(String(st.id), sec.id);
      const boards = (state.missions && state.missions.boards) || {};
      for (const stationId of Object.keys(boards)) {
        const sid = stationSector.get(String(stationId));
        const offers = boards[stationId] && Array.isArray(boards[stationId].offers) ? boards[stationId].offers : [];
        if (!sid || !offers.length) continue;
        const row = galaxyJobs.get(sid) || { count: 0, best: 0 };
        for (const o of offers) { row.count += 1; row.best = Math.max(row.best, Math.round(Number(o && o.reward_cr) || 0)); }
        galaxyJobs.set(sid, row);
      }
      const tracked = this._read.trackedMissionOf(state);
      galaxyTrackedSector = tracked ? (tracked.destSectorId || (tracked.params && tracked.params.sectorId) || null) : null;
    }
    if (!lensCache) this._lensCache = { key: lensKey, state, trade: galaxyTrade, jobs: galaxyJobs, tracked: galaxyTrackedSector };
    let tradeMarginLabel = null;
    // The trade arrow: from the best known place to buy the selected good to the best place to sell
    // it, labelled with the margin per unit.
    if (galaxyTrade && galaxyTrade.arrow) {
      const a = screenOf.get(galaxyTrade.arrow.from);
      const b = screenOf.get(galaxyTrade.arrow.to);
      if (a && b) {
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len > tokenR * 2.5) {
          const ux = (b.x - a.x) / len;
          const uy = (b.y - a.y) / len;
          const sx0 = a.x + ux * (tokenR + 6);
          const sy0 = a.y + uy * (tokenR + 6);
          const ex = b.x - ux * (tokenR + 10);
          const ey = b.y - uy * (tokenR + 10);
          g.save();
          g.strokeStyle = 'rgba(127, 220, 138, 0.85)';
          g.fillStyle = 'rgba(127, 220, 138, 0.95)';
          g.lineWidth = 2;
          g.setLineDash([8, 6]);
          g.beginPath(); g.moveTo(sx0, sy0); g.lineTo(ex, ey); g.stroke();
          g.setLineDash([]);
          g.beginPath();
          g.moveTo(ex + ux * 8, ey + uy * 8);
          g.lineTo(ex - uy * 6, ey + ux * 6);
          g.lineTo(ex + uy * 6, ey - ux * 6);
          g.closePath(); g.fill();
          g.restore();
          tradeMarginLabel = {
            text: `${commodityMapLabel(this._host._selectedCommodity)} +${galaxyTrade.arrow.margin.toLocaleString('en-US')} cr each`,
            x: (sx0 + ex) / 2 + uy * 22, y: (sy0 + ey) / 2 - ux * 22,
            mx: (sx0 + ex) / 2, my: (sy0 + ey) / 2, nx: uy, ny: -ux,
          };
        }
      }
    }

    // THE HAND: the plotted route, sector to sector (the shared course painter draws it in).
    const route = state.nav && state.nav.route;
    const routeDest = route && route.legs && route.legs.length ? route.legs[route.legs.length - 1].to : null;
    const routeScreenSegs = [];
    const routePts = [];
    if (route && route.legs && this._host._layers.route) {
      for (const leg of route.legs) {
        const fromNode = screenOf.get(leg.from);
        const toNode = screenOf.get(leg.to);
        if (!fromNode || !toNode) continue;
        if (!routePts.length) routePts.push({ x: fromNode.x, y: fromNode.y });
        routePts.push({ x: toNode.x, y: toNode.y });
      }
      for (let i = 1; i < routePts.length; i += 1) {
        routeScreenSegs.push({ x1: routePts[i - 1].x, y1: routePts[i - 1].y, x2: routePts[i].x, y2: routePts[i].y });
      }
    }
    this._paintCourse(g, 'route', routeDest, routePts, { reduced, animT });

    // (The line being laid, or the course a focused target would take, is the shared pass's — paintLevel.)

    // The way to a tracked off-sector objective when nothing is plotted to it: one dashed
    // route from the ship through the sectors the autopilot would fly (the planner
    // preview's chain, the same source the Hand preview above uses) to the goal sector —
    // straight ship→goal only when no charted path exists yet. Static dashes (2 px,
    // 6 on / 6 off — the routeBeam copy spec), so reduced motion needs no special case:
    // the line never animates. A plotted course (the Hand beam above) or a line being
    // laid already shows the way, and in-sector ship→waypoint beams live in the
    // system/local draws, so none of those is doubled here.
    const goal = this._read.activeMapGoal(state);
    let objectiveRoute;
    {
      const here = this._read.currentSectorId(state);
      const previewPlan = goal && goal.sectorId && goal.sectorId !== here && (this._host._layers.route || this._host._layers.mission)
        ? this._host._previewPathTo(goal.sectorId) : null;
      objectiveRoute = chartObjectiveRoute({
        goal,
        currentSectorId: here,
        route,
        routeSectorIds: previewPlan && previewPlan.ids,
        routePlan: previewPlan && previewPlan.route,
        routeLayer: this._host._layers.route,
        missionLayer: this._host._layers.mission,
        layingLine: !!this._host._line,
        shipPoint: model.player && model.player.drawPos
          ? { x: sx(model.player.drawPos.x), y: sy(model.player.drawPos.z) } : null,
        pointForSector: screenOf,
      });
      const objectivePts = objectiveRoute && objectiveRoute.points;
      if (objectivePts && objectivePts.length > 1) {
        for (let i = 1; i < objectivePts.length; i += 1) {
          routeScreenSegs.push({ x1: objectivePts[i - 1].x, y1: objectivePts[i - 1].y, x2: objectivePts[i].x, y2: objectivePts[i].y });
        }
        g.save();
        g.strokeStyle = INK.amberHot;
        g.globalAlpha = 0.9;
        g.lineWidth = 2;
        g.lineCap = 'round';
        if (typeof g.setLineDash === 'function') g.setLineDash([6, 6]);
        g.beginPath();
        g.moveTo(objectivePts[0].x, objectivePts[0].y);
        for (let i = 1; i < objectivePts.length; i += 1) g.lineTo(objectivePts[i].x, objectivePts[i].y);
        g.stroke();
        if (typeof g.setLineDash === 'function') g.setLineDash([]);
        g.restore();
      }
    }

    // Draw Nodes
    const labelCandidates = [];
    const hoverId = this._host._hoverTarget ? this._host._hoverTarget.id : null;
    const selectedSector = this._read.galaxySelectionSector(this._host._selectedTarget, model.currentSectorId || this._read.currentSectorId(state));
    const snapId = this._host._line && this._host._line.snap ? this._host._line.snap.id : null;
    const shipAt = model.player && model.player.drawPos
      ? { x: sx(model.player.drawPos.x), y: sy(model.player.drawPos.z) } : null;
    // The chart's own phone geometry ('narrow' in resolveGalaxyMapLayout): the live field is a
    // band a few tokens wide, and the fixed price/job plates and trade tag would print over each
    // other and slide under the DOM chrome. There they stop being fixed furniture and join the
    // ONE label solver as candidates, which seats or drops them in priority order (tracked/YOU >
    // place name > jobs > price > trade tag) — the tag first to go, the tracked plate kept while
    // anything at all can be seated. Desktop keeps the fixed plates exactly as they were.
    const narrowChart = this._read.resolveGalaxyMapLayout(w, h).mode === 'narrow';
    const crestRects = [];
    const deferredBadges = [];
    const opTag = mapOperatorLabel(state);
    let tagOnToken = false;
    const chartedCount = model.nodes.filter((nn) => nn.charted).length;
    for (const n of model.nodes) {
      const x = sx(n.x), y = sy(n.y);
      const r = tokenR;
      const stale = n.confidence === 'stale';

      // Uncharted frontier: a faint star glint, never a question mark. A read bearing on it shows
      // as a count beside the glint.
      if (!n.charted) {
        // a glint stands inside the clear field, never on the chrome's margins
        const inside = x >= field.x + 12 && x <= field.x + field.width - 12 && y >= field.y + 12 && y <= field.y + field.height - 12;
        if (this._host._layers.discovery && inside) {
          drawGlint(g, x, y, { size: n.bearingCount > 0 ? 8 : 6, a: n.bearingCount > 0 ? 0.62 : 0.4 });
          if (n.bearingCount > 0) {
            drawBandRing(g, x, y, 13, { band: 5, bandA: 0.14, edge: 1.4, edgeA: 0.55 });
            g.save();
            g.font = chartFont(700, 12);
            g.fillStyle = CHART_INK.lit(0.95);
            g.textAlign = 'left'; g.textBaseline = 'middle';
            g.fillText(String(n.bearingCount), x + 17, y - 12);
            g.restore();
          }
        }
        continue;
      }

      const eventSignal = this._host._layers.events ? this._read.sectorConflictSignal(state, n.id) : null;
      const holdingsSignal = this._host._layers.holdings ? this._read.sectorHoldingsSignal(state, n.id) : null;
      const eventDetail = eventSignal
        ? (eventSignal.wars > 0
          ? `${counted(eventSignal.wars, 'war', 'wars')}${eventSignal.tense > 0 ? `, ${eventSignal.tense} tense` : ''}`
          : eventSignal.tense > 0
            ? `${eventSignal.tense} tense`
            : 'quiet')
        : 'off';
      const holdingsDetail = holdingsSignal && holdingsSignal.count > 0
        ? `${counted(holdingsSignal.count, 'claim', 'claims')}`
        : 'none';

      this._host._clickTargets.push({
        sx: x, sy: y, radiusPx: r + 4, kind: 'sector', id: n.id, sectorId: n.id, name: n.name,
        factionId: n.factionId, security: n.security, x: n.x, y: n.y,
        presence: n.presence, searchText: n.searchText,
        events: eventSignal,
        holdings: holdingsSignal,
        current: !!n.current,
        detail: `Sector · ${factionNameOf(n.factionId)} · Sec: ${this._read.securityDetailText(n.security)} · Events: ${eventDetail} · Holdings: ${holdingsDetail}`
      });

      // The token: the sector's produced art (or its bone fallback), lifted under the pointer.
      const lift = (n.id === hoverId || n.id === snapId) ? this._liftAmount(now) : 0;
      // MAPS-2 Danger lens: pirate and war heat as a soft red glow under the token.
      if (this._host._layers.security) {
        const rec = this._read.sectorRecordById(state, n.id);
        const sec = Number.isFinite(n.security) ? n.security : Number(rec && rec.security);
        const heat = Math.max(0, Math.min(1, (Number.isFinite(sec) ? (1 - sec) * 0.7 : 0)
          + (Number(rec && rec.enemyDensity) || 0) * 0.35
          + (eventSignal ? eventSignal.wars * 0.3 + eventSignal.tense * 0.12 : 0) - 0.25));
        if (heat > 0.05 && typeof g.createRadialGradient === 'function') {
          const gr = g.createRadialGradient(x, y, r * 0.6, x, y, r * 2.6);
          gr.addColorStop(0, `rgba(255, 70, 52, ${(0.42 * heat).toFixed(3)})`);
          gr.addColorStop(1, 'rgba(255, 70, 52, 0)');
          g.save();
          g.fillStyle = gr;
          g.beginPath(); g.arc(x, y, r * 2.6, 0, Math.PI * 2); g.fill();
          g.restore();
        }
      }
      if (this._host._layers.faction && n.ownerId) drawTokenAura(g, x, y, r, groundColours, n.ownerId, { a: n.current ? 0.55 : 0.28 });
      const drawnR = drawSectorToken(g, n.id, x, y, tokenSize, {
        dpr, lift, stale, berths: this._read.sectorBerthCount(state, n.id), onReady: this._host._tokenReadyHandler(),
      });

      // Surveyed contamination: a plain fill on the token itself (never a ring), only
      // where the saved note exists — the contamination layer's read (chartObjective.js)
      // is null otherwise, so unsurveyed space shows nothing here either.
      const contaminationMark = contaminationMarkFor(state, n.id);
      if (contaminationMark) {
        g.save();
        g.fillStyle = contaminationMark.fill;
        g.beginPath(); g.arc(x, y, drawnR, 0, Math.PI * 2); g.fill();
        g.restore();
      }

      // Faction: the holder's own cut crest inlaid in the token's ring (centred on the band, in its own
      // small well) at half past seven on every token — one seat, clear of the name (names take the
      // east and west first) and of YOU (six o'clock). Never a coloured ring.
      if (this._host._layers.faction && n.ownerId) {
        const ang = Math.PI * 0.75;
        const crestSize = Math.max(16, Math.min(22, drawnR * 0.5));
        const cxC = x + Math.cos(ang) * drawnR;
        const cyC = y + Math.sin(ang) * drawnR;
        drawFactionCrest(g, n.ownerId, cxC, cyC, crestSize, { dpr, onReady: this._host._tokenReadyHandler() });
        crestRects.push({ x: cxC - crestSize / 2 - 4, y: cyC - crestSize / 2 - 4, width: crestSize + 8, height: crestSize + 8 });
      }

      // Conflict: a red arc of light round the token (war) or a bone one (tension), its count beside it.
      if (this._host._layers.events && eventSignal && (eventSignal.wars > 0 || eventSignal.tense > 0)) {
        const war = eventSignal.wars > 0;
        drawBand(g, (c) => c.arc(x, y, drawnR + 7, Math.PI * 0.1, Math.PI * 0.62), {
          rgb: war ? '255,80,56' : '236,230,216', band: 5, bandA: war ? 0.28 : 0.18, edge: 2, edgeA: war ? 0.95 : 0.7,
        });
        g.save();
        g.font = chartFont(700, 12);
        g.fillStyle = war ? CHART_INK.danger(1) : CHART_INK.lit(0.9);
        g.textAlign = 'left'; g.textBaseline = 'middle';
        g.fillText(String(eventSignal.wars + eventSignal.tense), x + (drawnR + 9) * 0.72, y + (drawnR + 9) * 0.72);
        g.restore();
      }

      if (this._host._layers.holdings && holdingsSignal && holdingsSignal.count > 0) {
        const hx = x - (drawnR + 6) * 0.72;
        const hy = y + (drawnR + 6) * 0.72;
        g.save();
        g.fillStyle = CHART_INK.lit(0.92);
        g.beginPath();
        g.moveTo(hx, hy - 5); g.lineTo(hx + 5, hy); g.lineTo(hx, hy + 5); g.lineTo(hx - 5, hy);
        g.closePath(); g.fill();
        g.font = chartFont(700, 12);
        g.textAlign = 'right'; g.textBaseline = 'middle';
        g.fillText(String(Math.min(9, holdingsSignal.count)), hx - 8, hy);
        g.restore();
      }

      // Contested sector (faction lens): a small bone diamond on the rim.
      if (this._host._layers.faction) {
        const sig = sectorSignalFor(state, n.id);
        if (sig && sig.contestMargin < 0.16) {
          const bx = x + (drawnR + 4) * 0.7, by = y - (drawnR + 4) * 0.7;
          g.save();
          g.fillStyle = CHART_INK.lit(0.9);
          g.beginPath();
          g.moveTo(bx, by - 4); g.lineTo(bx + 4, by); g.lineTo(bx, by + 4); g.lineTo(bx - 4, by);
          g.closePath(); g.fill();
          g.restore();
        }
      }

      // Unrest (security lens). Red keeps one meaning — this one is dangerous — so only lawless space
      // wears it: a red quarter arc on the ring's crown. Thin security is a short bone tick; ordinary
      // and policed space is silent.
      if (this._host._layers.security && n.security != null) {
        const sec = Math.max(0, Math.min(1, n.security));
        if (sec < 0.1) {
          drawBand(g, (c) => c.arc(x, y, drawnR + 3, -Math.PI * 0.75, -Math.PI * 0.25), {
            rgb: '255,80,56', band: 5, bandA: 0.28, edge: 2.2, edgeA: 0.95,
          });
        } else if (sec < 0.34) {
          drawBand(g, (c) => c.arc(x, y, drawnR + 3, -Math.PI * 0.6, -Math.PI * 0.4), {
            band: 4, bandA: 0.2, edge: 1.6, edgeA: 0.7,
          });
        }
      }

      // Selection: a lit band round the token — the only lit ring on the table.
      if (selectedSector === n.id) {
        drawBandRing(g, x, y, drawnR + 5, { band: 7, bandA: 0.3, edge: 2, edgeA: 1 });
      }

      // Sector label + its presence rows, as ONE solver-managed block (a name and the rows that
      // belong to it travel together, so the rows can never orphan from their name).
      const nodeInField = inGalaxyField(x, y);
      const nodeLines = [n.name];
      if (selectedSector === n.id && this._host._selectedTarget.kind !== 'sector') nodeLines.push(this._host._selectedTarget.name);
      if (n.current && opTag && shipAt && Math.hypot(shipAt.x - x, shipAt.y - y) <= r) {
        nodeLines.push(opTag);
        tagOnToken = true;
      }
      // On a crowded chart (a long save knows many sectors) the faction sub-lines give way so every
      // sector keeps its name.
      const presenceRows = this._host._layers.faction && n.presence && n.presence.length && chartedCount <= 12
        ? this._read.galaxyPresenceMarkerRows(n.presence)
        : [];
      for (const row of presenceRows) nodeLines.push(`◆ ${row.label}`);
      if (stale) nodeLines.push('OLD CHART');
      if (nodeInField) {
        const cand = makeMapLabelCandidate(g, {
          id: `sector:${n.id}`,
          kind: n.current ? 'gate' : 'station',
          priority: n.current ? 960 : undefined,
          force: !!n.current,
          maxLeader: n.current ? 44 : 104,
          selected: selectedSector === n.id,
          text: n.name,
          lines: nodeLines,
          x,
          y,
          anchorRadius: drawnR + 4,
          color: n.current ? CHART_INK.lit(1) : (stale ? CHART_INK.bone(0.62) : CHART_INK.lit(0.92)),
          secondaryColor: null,
        });
        cand.isCurrent = !!n.current;
        // On a crowded chart a two-word name may set on two lines to keep its seat by the token.
        const words = String(n.name || '').split(/\s+/).filter(Boolean);
        if (words.length >= 2) {
          const cut = Math.ceil(words.length / 2);
          const alt = makeMapLabelCandidate(g, { ...cand, lines: [words.slice(0, cut).join(' '), words.slice(cut).join(' '), ...nodeLines.slice(1)] });
          cand.alts = [{ lines: alt.lines, width: alt.width + 8, height: alt.height, nameLines: 2 }];
        }
        labelCandidates.push(cand);
      }

      // Market price (market lens): the best known sell, as a reading beside the token.
      if (this._host._layers.market) {
        const record = this._read.sectorRecordById(state, n.id);
        const marketData = this._read.bestKnownSectorMarket(state, record, this._host._selectedCommodity);
        if (marketData) {
          const tint = memoryTint(marketData.ageS);
          const text = `Sells ${marketData.sell} cr`;
          const hasJobs = !!(this._host._layers.mission && galaxyJobs && galaxyJobs.get(n.id) && galaxyJobs.get(n.id).count > 0)
            || galaxyTrackedSector === n.id;
          const py = y + drawnR + (hasJobs ? 46 : 26);
          g.save();
          g.font = chartFont(650, 12, { stretch: 'normal' });
          const sw = g.measureText(text).width;
          g.restore();
          const rect = { x: x - sw / 2 - 4, y: py - 9, width: sw + 8, height: 18 };
          // Other sectors' fixed price lines enter crestRects before solving; the player's own
          // sector label solves first so its own badge never pushes "YOU" beside another sector.
          // On the phone geometry the price line is not fixed at all: it joins the solver below
          // every job badge and place name, and is dropped when nothing clear is left to seat it.
          if (!n.current && !narrowChart) crestRects.push(rect);
          const seatId = narrowChart && nodeInField ? `badge:price:${n.id}` : null;
          if (seatId) {
            const cand = makeMapLabelCandidate(g, {
              id: seatId,
              kind: 'poi',
              named: true,
              priority: n.current ? 920 : 260,
              isCurrent: !!n.current,
              maxLeader: n.current ? 44 : undefined,
              text,
              lines: [text],
              x,
              y,
              anchorRadius: drawnR + 4,
            });
            cand.width = rect.width;
            cand.height = rect.height;
            labelCandidates.push(cand);
          }
          deferredBadges.push({
            isCurrent: !!n.current,
            kind: 'price',
            x,
            y,
            drawnR,
            rect,
            seatId,
            draw(dx = 0, dy = 0, leader = null) {
              g.save();
              if (leader) drawLabelLeader(g, leader);
              g.globalAlpha *= tint.alpha;
              g.font = chartFont(650, 12, { stretch: 'normal' });
              g.textAlign = 'center'; g.textBaseline = 'middle';
              g.lineJoin = 'round';
              g.strokeStyle = 'rgba(5, 7, 10, 0.86)'; g.lineWidth = 4;
              g.strokeText(text, x + dx, py + dy);
              g.fillStyle = tint.key === 'fresh' ? CHART_INK.phos(1) : CHART_INK.bone(0.72);
              g.fillText(text, x + dx, py + dy);
              g.restore();
            },
          });
        }
      }

      // MAPS-2 Trade lens: which way this sector's best price is moving (only when known).
      if (this._host._layers.market && galaxyTrade) {
        const tr = galaxyTrade.bySector.get(n.id);
        if (tr && tr.trend) {
          const tx = x - drawnR - 10;
          const ty = y;
          g.save();
          g.fillStyle = tr.trend === 'rising' ? '#7fdc8a' : tr.trend === 'falling' ? '#ff7a62' : CHART_INK.bone(0.7);
          g.beginPath();
          if (tr.trend === 'rising') { g.moveTo(tx, ty - 6); g.lineTo(tx + 5, ty + 3); g.lineTo(tx - 5, ty + 3); }
          else if (tr.trend === 'falling') { g.moveTo(tx, ty + 6); g.lineTo(tx + 5, ty - 3); g.lineTo(tx - 5, ty - 3); }
          else { g.rect(tx - 5, ty - 1.5, 10, 3); }
          g.fill();
          g.restore();
        }
      }

      // MAPS-2 Jobs lens: how much work is posted here and the best pay, the tracked job lit.
      if (this._host._layers.mission && galaxyJobs) {
        const jobs = galaxyJobs.get(n.id);
        const tracked = galaxyTrackedSector === n.id;
        if ((jobs && jobs.count > 0) || tracked) {
          const text = jobs && jobs.count > 0 ? `${counted(jobs.count, 'job')} · ${jobs.best.toLocaleString('en-US')} cr` : 'Tracked job';
          g.save();
          g.font = chartFont(650, 12, { stretch: 'normal' });
          const tw = g.measureText(text).width;
          g.restore();
          const bx = x - tw / 2 - 6;
          const by = y + drawnR + 20;
          const rect = { x: bx - 2, y: by - 2, width: tw + 16, height: 22 };
          if (!n.current && !narrowChart) crestRects.push(rect);
          const seatId = narrowChart && nodeInField ? `badge:jobs:${n.id}` : null;
          if (seatId) {
            const cand = makeMapLabelCandidate(g, {
              id: seatId,
              kind: 'poi',
              named: true,
              // The tracked plate is the pilot's own goal: it seats above every name and never
              // yields; the rest of the job badges give way to any place name.
              priority: tracked ? 940 : (n.current ? 930 : 300),
              force: tracked,
              isCurrent: !!n.current,
              maxLeader: tracked || n.current ? 44 : undefined,
              text,
              lines: [text],
              x,
              y,
              anchorRadius: drawnR + 4,
            });
            cand.width = rect.width;
            cand.height = rect.height;
            labelCandidates.push(cand);
          }
          deferredBadges.push({
            isCurrent: !!n.current,
            kind: 'jobs',
            x,
            y,
            drawnR,
            rect,
            seatId,
            draw(dx = 0, dy = 0, leader = null) {
              g.save();
              if (leader) drawLabelLeader(g, leader);
              g.font = chartFont(650, 12, { stretch: 'normal' });
              g.textAlign = 'center'; g.textBaseline = 'top';
              g.fillStyle = tracked ? 'rgba(52, 36, 10, 0.92)' : 'rgba(8, 12, 16, 0.86)';
              g.fillRect(bx + dx, by + dy, tw + 12, 18);
              g.strokeStyle = tracked ? '#f2b950' : CHART_INK.bone(0.35);
              g.lineWidth = 1;
              g.strokeRect(bx + dx + 0.5, by + dy + 0.5, tw + 11, 17);
              g.fillStyle = tracked ? '#ffd890' : CHART_INK.bone(0.9);
              g.fillText(text, x + dx, by + dy + 3);
              g.restore();
            },
          });
        }
      }

      // An untracked contract's destination: a small bone diamond on the token's crown.
      if (this._host._layers.mission) {
        const activeMissions = state.missions && state.missions.active || [];
        const isMissionDest = activeMissions.some(m => m.status === 'active' && (m.destSectorId === n.id || (m.params && m.params.sectorId === n.id)));
        if (isMissionDest) {
          g.save();
          g.fillStyle = CHART_INK.lit(0.95);
          const mx = x, my = y - drawnR - 7;
          g.beginPath();
          g.moveTo(mx, my - 4); g.lineTo(mx + 4, my); g.lineTo(mx, my + 4); g.lineTo(mx - 4, my);
          g.closePath(); g.fill();
          g.restore();
        }
      }

      // Hazard: the warning glyph in red at the token's shoulder.
      if (this._host._layers.hazard) {
        const hasHazards = zonesForSector(n.id).some(z => zoneTypeMeta(z.type).hazard);
        if (hasHazards) {
          g.save();
          g.fillStyle = INK.red;
          g.font = FONT_UI(700, 13);
          g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText('⚠', x + drawnR * 0.78, y - drawnR * 0.78);
          g.restore();
        }
      }
    }

    // §34 row 523: the chart keeps the receipt — tide, gate welds, your structures,
    // gardens, lit paths, the trophy wall and where a colossus fell.
    this._drawWorldReceipts(g, model, sx, sy, tokenR);

    // The map fades out over the field's last 48 px rather than stopping at a straight cut.
    {
      const F = 48;
      const x0 = field.x - fieldPad, y0 = field.y - fieldPad;
      const x1 = field.x + field.width + fieldPad, y1 = field.y + field.height + fieldPad;
      g.save();
      g.globalCompositeOperation = 'destination-out';
      const fade = (gx0, gy0, gx1, gy1, rx, ry, rw, rh) => {
        const grad = g.createLinearGradient ? g.createLinearGradient(gx0, gy0, gx1, gy1) : null;
        if (!grad) return;
        grad.addColorStop(0, 'rgba(0,0,0,1)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grad;
        g.fillRect(rx, ry, rw, rh);
      };
      fade(x0, 0, x0 + F, 0, x0, y0, F, y1 - y0);
      fade(x1, 0, x1 - F, 0, x1 - F, y0, F, y1 - y0);
      fade(0, y0, 0, y0 + F, x0, y0, x1 - x0, F);
      fade(0, y1, 0, y1 - F, x0, y1 - F, x1 - x0, F);
      g.restore();
    }
    g.restore();

    // Resolve every sector block against the others before any of them paints. The goal plate is
    // reserved first (below) so a node label can never be placed under it.
    let goalNode = null;
    if (goal && goal.sectorId && (this._host._layers.route || this._host._layers.mission)) {
      goalNode = model.nodes.find((n) => n.id === goal.sectorId && n.charted) || null;
    }
    const galaxyReserved = [];
    this._goalLabelPlacement = null;
    const goalRingR = tokenR + 7;
    const goalInThisSector = !!(goalNode && state.world && goalNode.id === state.world.currentSectorId);
    if (goalInThisSector) this._goalLabelPlacement = false;
    if (goalNode && !goalInThisSector && inGalaxyField(sx(goalNode.x), sy(goalNode.y))) {
      const gx = sx(goalNode.x), gy = sy(goalNode.y);
      const goalText = `GOAL · ${String(goal.label || 'OBJECTIVE').toUpperCase().slice(0, 22)}`;
      g.save();
      g.font = chartFont(700, 13);
      setTracking(g, 0.06, 13);
      const goalTextWidth = g.measureText(goalText).width;
      setTracking(g, 0, 12);
      g.restore();
      const goalLabelPos = goalLabelPlacement(goalTextWidth, gx, gy, w, h, routeScreenSegs, goalRingR + 8, 8, crestRects);
      galaxyReserved.push({
        x: goalLabelPos.rectX - 4,
        y: goalLabelPos.rectY - 3,
        width: goalTextWidth + 8,
        height: 20,
      });
      this._goalLabelPlacement = goalLabelPos;
    }
    // The operator tag ("YOU") is painted last beside the ship, outside the solver: reserve it.
    if (model.player && model.player.drawPos && !tagOnToken) {
      const opText = mapOperatorLabel(state);
      if (opText) {
        g.save();
        g.font = chartFont(700, 12);
        const opW = g.measureText(opText).width;
        g.restore();
        galaxyReserved.push({
          x: sx(model.player.drawPos.x) + 16 - 3,
          y: sy(model.player.drawPos.z) - 16 - 9,
          width: opW + 8,
          height: 20,
        });
      }
    }
    for (const rect of crestRects) galaxyReserved.push(rect);
    // The course's legs read on the beam: each leg's fuel at its midpoint, placed by the solver.
    if (route && route.legs && this._host._layers.route && !this._host._line) {
      route.legs.forEach((leg, i) => {
        const a = screenOf.get(leg.from);
        const b = screenOf.get(leg.to);
        if (!a || !b || !Number.isFinite(Number(leg.fuel))) return;
        // plain words: "27 FUEL", not the "LEG 2 · 27F" shorthand
        const risk = Number(leg.interdict) > 0.25 ? '  ·  WATCHED' : '';
        labelCandidates.push(makeMapLabelCandidate(g, {
          id: `leg:${i}`,
          kind: 'zone',
          text: `${Math.round(Number(leg.fuel))} FUEL${risk}`,
          lines: [`${Math.round(Number(leg.fuel))} FUEL${risk}`],
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2,
          anchorRadius: 8,
          color: CHART_INK.phos(0.95),
        }));
      });
    }
    const laneSegs = [];
    for (const e of model.edges) {
      if (!e.charted) continue;
      laneSegs.push({ x1: sx(e.ax), y1: sy(e.ay), x2: sx(e.bx), y2: sy(e.by) });
    }
    const wellDiscs = [];
    for (const n of model.nodes) {
      const at = screenOf.get(n.id);
      if (at) wellDiscs.push({ x: at.x, y: at.y, r: n.charted ? tokenR + 4 : 9 });
    }
    if (goalNode) wellDiscs.push({ x: sx(goalNode.x), y: sy(goalNode.y), r: goalRingR + 4 });
    this._host._edgeScalePxPerWU = graphScale / SECTOR_ORIGIN_LATTICE_WU;
    // Seat the player's own sector label first (exempt from its own fixed job/price badges) so
    // "YOU" stays anchored right beside the player's token instead of drifting next to another node.
    const currentCandidates = labelCandidates.filter((c) => c.isCurrent);
    const otherCandidates = labelCandidates.filter((c) => !c.isCurrent);
    const currentLayout = currentCandidates.length
      ? this._placeLabels(currentCandidates, w, h, {
        reserved: galaxyReserved, discs: wellDiscs, segments: laneSegs,
      })
      : [];
    const currentPlacedRects = [];
    for (const pl of currentLayout) {
      if (pl && pl.visible) {
        const rect = { x: pl.x, y: pl.y, width: pl.width, height: pl.height };
        currentPlacedRects.push(rect);
        galaxyReserved.push(rect);
        crestRects.push(rect);
      }
    }
    const badgeOverlaps = (a, b, pad = 4) => a.x < b.x + b.width + pad && a.x + a.width + pad > b.x
      && a.y < b.y + b.height + pad && a.y + a.height + pad > b.y;
    const currentBadges = deferredBadges.filter((b) => b.isCurrent);
    // The phone geometry already seats these plates with the solver (above), so only the desktop
    // fixed plates need the stack shift out of their own label's way.
    if (!narrowChart && currentBadges.length) {
      let topY = Infinity;
      let bottomY = -Infinity;
      for (const b of currentBadges) {
        topY = Math.min(topY, b.rect.y);
        bottomY = Math.max(bottomY, b.rect.y + b.rect.height);
      }
      const stackH = bottomY - topY;
      let dy = 0;
      const hitsCurrentLabel = (shift) => currentBadges.some((b) => {
        const shifted = { x: b.rect.x, y: b.rect.y + shift, width: b.rect.width, height: b.rect.height };
        return currentPlacedRects.some((r) => badgeOverlaps(shifted, r, 4));
      });
      if (hitsCurrentLabel(0)) {
        let maxLabelBottom = -Infinity;
        for (const r of currentPlacedRects) maxLabelBottom = Math.max(maxLabelBottom, r.y + r.height);
        const downShift = Math.max(0, maxLabelBottom + 6 - topY);
        const upShift = (currentBadges[0].y - currentBadges[0].drawnR - 12 - stackH) - topY;
        const downFits = topY + downShift + stackH <= field.y + field.height - 6;
        const upFits = topY + upShift >= field.y + 6 && !hitsCurrentLabel(upShift);
        if (downFits) dy = downShift;
        else if (upFits) dy = upShift;
        else dy = downShift;
      }
      for (const b of currentBadges) {
        b.dy = dy;
        const placedRect = { x: b.rect.x, y: b.rect.y + dy, width: b.rect.width, height: b.rect.height };
        galaxyReserved.push(placedRect);
        crestRects.push(placedRect);
      }
    }
    // MAPS-2 Trade lens: the buy→sell margin, drawn over the tokens so nothing hides it.
    if (tradeMarginLabel) {
      g.save();
      g.font = chartFont(700, 12, { stretch: 'normal' });
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const tw = g.measureText(tradeMarginLabel.text).width;
      if (narrowChart) {
        // Phone geometry: the tag joins the ONE solver as its lowest-priority candidate — the
        // first reading to go when the field cannot seat it — instead of nudging over the plates
        // it used to cross. Painted at its solved seat once the other labels are placed.
        const rect = { x: tradeMarginLabel.x - tw / 2 - 7, y: tradeMarginLabel.y - 11, width: tw + 14, height: 22 };
        const cand = makeMapLabelCandidate(g, {
          id: 'badge:trade-margin',
          kind: 'poi',
          named: true,
          priority: 220,
          text: tradeMarginLabel.text,
          lines: [tradeMarginLabel.text],
          x: tradeMarginLabel.x,
          y: tradeMarginLabel.y,
          anchorRadius: 8,
        });
        cand.width = rect.width;
        cand.height = rect.height;
        tradeMarginLabel.rect = rect;
        tradeMarginLabel.seatId = cand.id;
        tradeMarginLabel.paintAt = (ddx, ddy, leader) => {
          g.save();
          if (leader) drawLabelLeader(g, leader);
          g.font = chartFont(700, 12, { stretch: 'normal' });
          g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillStyle = 'rgba(6, 14, 10, 0.92)';
          g.fillRect(tradeMarginLabel.x + ddx - tw / 2 - 7, tradeMarginLabel.y + ddy - 11, tw + 14, 22);
          g.strokeStyle = 'rgba(127, 220, 138, 0.7)';
          g.strokeRect(tradeMarginLabel.x + ddx - tw / 2 - 6.5, tradeMarginLabel.y + ddy - 10.5, tw + 13, 21);
          g.fillStyle = '#9ff0a8';
          g.fillText(tradeMarginLabel.text, tradeMarginLabel.x + ddx, tradeMarginLabel.y + ddy);
          g.restore();
        };
        otherCandidates.push(cand);
      } else {
        // Off the arrow on whichever side leaves the fixed plates (jobs badges, prices) readable: it
        // sat on Vesta Forge's "1 job" badge and cut it to "1 jo".
        if (Number.isFinite(tradeMarginLabel.mx)) {
          const hits = (px, py) => crestRects.some((b) => px - tw / 2 - 7 < b.x + b.width && px + tw / 2 + 7 > b.x
            && py - 11 < b.y + b.height && py + 11 > b.y);
          for (const k of [22, -22, 40, -40, 58, -58]) {
            const px = tradeMarginLabel.mx + tradeMarginLabel.nx * k;
            const py = tradeMarginLabel.my + tradeMarginLabel.ny * k;
            if (!hits(px, py)) { tradeMarginLabel.x = px; tradeMarginLabel.y = py; break; }
          }
        }
        galaxyReserved.push({ x: tradeMarginLabel.x - tw / 2 - 7, y: tradeMarginLabel.y - 11, width: tw + 14, height: 22 });
        g.fillStyle = 'rgba(6, 14, 10, 0.92)';
        g.fillRect(tradeMarginLabel.x - tw / 2 - 7, tradeMarginLabel.y - 11, tw + 14, 22);
        g.strokeStyle = 'rgba(127, 220, 138, 0.7)';
        g.strokeRect(tradeMarginLabel.x - tw / 2 - 6.5, tradeMarginLabel.y - 10.5, tw + 13, 21);
        g.fillStyle = '#9ff0a8';
        g.fillText(tradeMarginLabel.text, tradeMarginLabel.x, tradeMarginLabel.y);
      }
      g.restore();
    }
    const otherLayout = otherCandidates.length
      ? this._placeLabels(otherCandidates, w, h, {
        reserved: galaxyReserved, discs: wellDiscs, segments: laneSegs,
      })
      : [];
    const galaxyLabelLayout = [...currentLayout, ...otherLayout];
    this._host._lastLabelLayout = galaxyLabelLayout;
    // Phone geometry: where the solver seated each plate and the trade tag this frame. A plate
    // with no seat here was dropped by the priority order and does not draw at all.
    const badgeSeats = new Map();
    if (narrowChart) {
      for (const pl of galaxyLabelLayout) {
        if (pl && pl.visible && typeof pl.id === 'string' && pl.id.startsWith('badge:')) badgeSeats.set(pl.id, pl);
      }
    }
    // (The terrain ground is painted before this level in _draw — the chart
    // view's baked tiles — so there is no second ground pass to lay here.)
    for (const badge of deferredBadges) {
      if (!inGalaxyField(badge.x, badge.y)) continue;
      if (!narrowChart) { badge.draw(0, badge.dy || 0); continue; }
      const seat = badge.seatId ? badgeSeats.get(badge.seatId) : null;
      if (seat) badge.draw(seat.x - badge.rect.x, seat.y - badge.rect.y, seat.leader || null);
    }
    if (narrowChart && tradeMarginLabel && tradeMarginLabel.paintAt && tradeMarginLabel.seatId) {
      const seat = badgeSeats.get(tradeMarginLabel.seatId);
      if (seat) tradeMarginLabel.paintAt(seat.x - tradeMarginLabel.rect.x, seat.y - tradeMarginLabel.rect.y, seat.leader || null);
    }
    // The plates and the trade tag paint with their own strokes at their solved seats, so the
    // layout pass must not print them again as plain words of light.
    this._paintLabels(g, galaxyLabelLayout, (pl) => typeof (pl && pl.id) === 'string' && pl.id.startsWith('badge:'));

    // The current goal is the final galaxy paint and strongest hit target.
    if (goalNode) {
      let gx = sx(goalNode.x), gy = sy(goalNode.y);
      const routeHeadsHere = !this._host._line && this._host._layers.route && routeDest && routeDest === goal.sectorId;
      if (inGalaxyField(gx, gy)) {
        drawMapGoalMarker(g, gx, gy, goal.label, w, this._goalLabelPlacement === false ? false : (this._goalLabelPlacement || null), goalRingR, routeHeadsHere ? 'hand' : 'bone');
      } else {
        const pilot = model.player?.drawPos;
        const tick = drawObjectiveEdge(g, field, gx, gy, pilot && { x: sx(pilot.x), y: sy(pilot.z) },
          graphScale / SECTOR_ORIGIN_LATTICE_WU, routeHeadsHere ? route : null, objectiveRoute);
        gx = tick.x; gy = tick.y;
      }
      this._host._clickTargets.push({
        sx: gx,
        sy: gy,
        radiusPx: goalRingR + 6,
        kind: 'sector',
        id: goal.id,
        objective: true,
        markerKind: goal.markerKind,
        missionId: goal.missionId,
        sectorId: goal.sectorId,
        name: goal.label,
        x: goalNode.x,
        y: goalNode.y,
        detail: 'Current goal · ' + goal.label,
      });
    }

    // "You are here" — seated at the ship's OWN position (graph frame); the shared pass paints it last.
    this._host._youScreen = null;
    if (model.player && model.player.drawPos) {
      const pxs = sx(model.player.drawPos.x);
      const pys = sy(model.player.drawPos.z);
      // Standing inside your own sector's disc the mark rides that token's ring at six o'clock, so
      // the sector's render is not covered; out in a corridor it stands where the ship is.
      const homeTok = model.player.sectorId ? screenOf.get(model.player.sectorId) : null;
      const onToken = homeTok && Math.hypot(pxs - homeTok.x, pys - homeTok.y) <= tokenR;
      let fx = onToken ? homeTok.x : pxs;
      let fy = onToken ? homeTok.y + tokenR + 2 : pys;
      // The mark never leaves the glass: off the clear field it stands on the field's border.
      if (!inGalaxyField(fx, fy)) {
        const pin = edgeTickOnField(field, field.x + field.width / 2, field.y + field.height / 2, fx, fy, INK.ink0, 'player');
        fx = pin.x; fy = pin.y;
      }
      this._host._youScreen = {
        x: fx, y: fy, sectorId: model.player.sectorId, rot: model.player.rot, scale: onToken ? 0.8 : 0.92,
        // the tag stands where the label solve reserved it, unless it was seated on the home token
        tag: tagOnToken ? null : { x: pxs + 16, y: pys - 16, align: 'left', baseline: 'middle' },
      };
    }
  }


  // --- SYSTEM DRAW ---
  _drawSystem(g, state, w, h) {
    const model = this._read.buildSystemModel(state, this._host._surveyedSectorId(state), { claimsSystem: this._host._claimsSystem(), events: this._host._layers.events });
    const wp = state.nav && state.nav.waypoint;
    const wpPos = this._read.localMapWaypointPosition(state, wp, model.sectorId);
    let span = 3000;
    const pts = [];
    for (const z of model.zones) pts.push({ x: z.x, z: z.z, r: z.radius });
    // Everything in `pts` must be SECTOR-LOCAL: the span below is a radius about the sector centre,
    // so a single global position mixed in here drags the fit out by that sector's whole origin
    // offset (12,288 WU at Tethys) and squeezes the real furniture into a dot.
    for (const p of model.points) if (p.drawPos) pts.push({ x: p.drawPos.x, z: p.drawPos.z, r: 0 });
    if (this._host._layers.holdings) {
      for (const marker of model.ownership) {
        if (marker.drawPos) pts.push({ x: marker.drawPos.x, z: marker.drawPos.z, r: 0 });
      }
    }
    for (const bearing of model.bearings) {
      const point = bearing.drawFixedPos || bearing.drawCenter;
      if (point) pts.push({ x: point.x, z: point.z, r: bearing.drawFixedPos ? 0 : bearing.radius });
    }
    for (const ping of this._read.chartPingCourseTargets(state, model.sectorId)) {
      const local = globalToSectorLocalForSector({ x: ping.x, z: ping.z }, model.sectorId);
      if (local) pts.push({ x: local.x, z: local.z, r: 0 });
    }
    // The waypoint's resolved presentation position is GLOBAL. It reaches the span independently
    // of the model, so an armed waypoint reproduced the blowout on its own.
    const wpDraw = wpPos
      ? globalToSectorLocalForSector(wpPos, model.sectorId)
      : null;
    if (wpDraw) pts.push({ x: wpDraw.x, z: wpDraw.z, r: 180 });
    if (pts.length) {
      let m = 0;
      for (const p of pts) m = Math.max(m, Math.hypot(p.x, p.z) + (p.r || 0));
      span = Math.max(800, m * 2.2);
    }

    // SLICE B — SYSTEM is the second builder migrated onto the unified camera (ADR D3 step 3).
    // The expression below stays entirely in the SECTOR-LOCAL draw frame (ADR D2.1):
    // `cam.cx`/`cam.cy` are the camera's `focusGlobal` converted into this sector's local frame by
    // `_syncLegacyFromCamera`, and every `x` fed to `sx` is a `drawPos`. `check:map-frames` asserts
    // this draw site never projects a raw global `p.x`/`p.z`.
    const camera = this._host._cameraOrInit();
    const viewport = this._host._cameraViewport(w, h);
    const pxPerWU = pixelsPerWU(camera, viewport);
    const cam = this._host._cams.system;

    this._host._view = { level: 'system', sectorId: model.sectorId, baseScale: pxPerWU, pxPerWU, camera, contentSpanWU: span };
    const sx = (x) => viewport.x + w / 2 + MAP_SCREEN_AXIS * (x - cam.cx) * pxPerWU;
    const sz = (z) => viewport.y + h / 2 + MAP_SCREEN_AXIS * (z - cam.cy) * pxPerWU;
    const labelCandidates = [];
    const edgeTicks = [];
    const reduced = !!this._host._reduceMotion;
    const animT = this._host._animT || 0;
    setMapCanvasAriaLabel(this._host._canvas, 'system', this._host._layers.holdings ? model.ownership : []);

    // The clear field: the chart between the rails, the heading and the foot. A mark outside it
    // stands as an edge tick on its border pointing toward it, never printed under the chrome.
    const field = this._host._clearField(w, h);
    const inField = (x, y, pad = 0) => x >= field.x + pad && x <= field.x + field.width - pad
      && y >= field.y + pad && y <= field.y + field.height - pad;
    const fieldCx = field.x + field.width / 2;
    const fieldCy = field.y + field.height / 2;
    const pushEdgeTick = (x, y, color, shape, target) => {
      if (edgeTicks.length >= 24) return;
      edgeTicks.push(edgeTickOnField(field, fieldCx, fieldCy, x, y, color, shape, target));
    };

    g.save();
    g.beginPath();
    g.rect(field.x - 8, field.y - 8, field.width + 16, field.height + 16);
    g.clip();
    // Zones: regions of the sector as pools of light. Overlapping zones MERGE: each pool's light is laid
    // with 'lighten' (the brighter light wins, no darker Venn lens), and each rim is a band of light
    // clipped out of every other pool, so a cluster of zones wears one lit outline.
    const pools = model.zones.filter((z) => !z.hazard)
      .map((z) => ({ z, x: sx(z.x), y: sz(z.z), r: Math.max(0, z.radius * pxPerWU || 0) }));
    g.save();
    g.save();
    g.globalCompositeOperation = 'lighten';
    const poolOwner = (state.world && state.world.sectors && state.world.sectors[model.sectorId] && state.world.sectors[model.sectorId].owner) || (SECTOR_BY_ID.get(model.sectorId) || {}).factionId || null;
    const poolTint = this._host._layers.faction ? dominionRgb(poolOwner, factionColorOf(poolOwner)).join(',') : '236,230,216';
    for (const pool of pools) {
      const grad = g.createRadialGradient ? g.createRadialGradient(pool.x, pool.y, 0, pool.x, pool.y, pool.r) : null;
      if (grad) {
        grad.addColorStop(0, `rgba(${poolTint},0.12)`);
        grad.addColorStop(0.7, `rgba(${poolTint},0.08)`);
        grad.addColorStop(1, `rgba(${poolTint},0.04)`);
      }
      g.fillStyle = grad || CHART_INK.bone(0.06);
      g.beginPath(); g.arc(pool.x, pool.y, pool.r, 0, Math.PI * 2); g.fill();
    }
    g.restore();
    for (const pool of pools) {
      g.save();
      for (const other of pools) {
        if (other === pool) continue;
        g.beginPath();
        g.rect(-1e4, -1e4, 3e4, 3e4);
        g.arc(other.x, other.y, Math.max(1, other.r - 1), 0, Math.PI * 2, true);
        g.clip('evenodd');
      }
      drawBandRing(g, pool.x, pool.y, pool.r, { rgb: poolTint, band: 0, edge: 1, edgeA: 0.46 });
      g.restore();
    }
    g.restore();
    for (const z of model.zones) {
      if (z.hazard && !this._host._layers.hazard) continue;
      const x = sx(z.x), y = sz(z.z), rr = Math.max(0, z.radius * pxPerWU || 0);

      // Zone centres are authored sector-local, but the click target arms an autopilot fix, which
      // world.js stores global.
      this._host._clickTargets.push({ ...this._read.systemZoneTarget(z, model.sectorId, this._read.playerEntity(state)?.pos), sx: x, sy: y, radiusPx: Math.max(16, rr) });

      // inf-lane-chatter-chart: a lane the station boards still flag wears a dashed danger ring
      // inside its rim and its label carries the boards' own count — under TROUBLE · Events, the
      // layer the galaxy scale's war fronts already ride. Static ink: nothing here animates.
      const chatterTag = this._host._layers.events && z.chatter && z.chatter.mapTag ? z.chatter.mapTag : '';
      if (chatterTag && z.chatter.live) {
        g.save();
        g.strokeStyle = CHART_INK.danger(0.72);
        g.lineWidth = 1.6;
        if (typeof g.setLineDash === 'function') g.setLineDash([6, 5]);
        g.beginPath(); g.arc(x, y, Math.max(6, rr * 0.86), 0, Math.PI * 2); g.stroke();
        g.restore();
      }
      const chatterSuffix = chatterTag ? ` · ${chatterTag}` : '';

      if (z.hazard && this._host._layers.hazard) {
        g.save();
        g.fillStyle = CHART_INK.danger(0.06);
        g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill();
        g.restore();
        drawBandRing(g, x, y, rr, { rgb: '214,145,115', band: 0, edge: 1.3, edgeA: 0.76, dash: [5, 4] });
        const hazardGlyph = HAZARD_CANVAS_GLYPHS[z.type] || 'warn';
        drawGlyph(g, hazardGlyph, x, y, 14, { color: INK.red });
        labelCandidates.push(makeMapLabelCandidate(g, {
          id: `zone:${z.id}`,
          kind: 'hazard',
          text: `HAZARD · ${z.name.toUpperCase()}${chatterSuffix}`,
          lines: [`HAZARD · ${z.name.toUpperCase()}${chatterSuffix}`],
          x,
          y,
          anchorRadius: 5,
          color: INK.red,
        }));
      } else {
        // (the pool and its rim were laid above, merged with its neighbours)
        // A region's name reads inside its own pool, clear of the rim, next after the stations; a pool
        // too small for its name hangs it on a leader off its rim once the marks have their seats.
        const zoneLabel = makeMapLabelCandidate(g, {
          id: `zone:${z.id}`,
          kind: 'zone',
          // Plain words: a danger word, never "THREAT 1" (only a zone with real danger says so).
          text: z.name + (z.threat >= 2 ? ` · ${z.threat >= 3 ? 'dangerous' : 'some danger'}` : '') + chatterSuffix,
          lines: [z.name + (z.threat >= 2 ? ` · ${z.threat >= 3 ? 'dangerous' : 'some danger'}` : '') + chatterSuffix],
          x,
          y,
          anchorRadius: 3,
          inside: { x, y, r: rr },
          priority: 700,
          color: CHART_INK.bone(0.8),
        });
        labelCandidates.push(zoneLabel);
        labelCandidates.push({
          ...zoneLabel, id: `zone:${z.id}:rim`, rimLeader: true, rimOnly: true, unlessPlaced: zoneLabel.id, priority: 380,
          within: null,
          rimHidden: pools.filter((o) => o.z !== z).map((o) => ({ x: o.x, y: o.y, r: o.r })),
          rimClip: null,
        });
      }
    }

    // Asteroid fields (discovery / market lens): a grain of rock inside a soft band, its ore named.
    if (this._host._layers.discovery || this._host._layers.market) {
      const sectorRecord = this._read.sectorRecordById(state, model.sectorId);
      const fields = sectorRecord && sectorRecord.fields ? sectorRecord.fields : [];
      for (const f of fields) {
        const cx = Number(f.center && f.center.x) || 0;
        const cz = Number(f.center && f.center.z) || 0;
        const radius = Number(f.clusterRadius) || Number(f.radius) || 300;
        const fx = sx(cx), fy = sz(cz), fr = Math.max(0, radius * pxPerWU || 0);
        const glyph = asteroidScanGlyph(f.type);
        const fieldName = `${FIELD_NAME_BY_TYPE[f.type] || 'Ore'} field`;
        g.save();
        g.fillStyle = `rgba(${CLASS_RGB.ore},0.1)`;
        g.beginPath(); g.arc(fx, fy, fr, 0, Math.PI * 2); g.fill();
        const grains = Math.max(10, Math.min(40, Math.round(fr * 0.9)));
        for (let i = 0; i < grains; i += 1) {
          const a = i * 2.39996 + cosmeticHash01(String(f.id) + i) * 0.6;
          const rr = Math.sqrt((i + 0.5) / grains) * fr * 0.92;
          const s = 1.2 + cosmeticHash01(String(f.id) + ':s' + i) * 1.6;
          g.fillStyle = `rgba(${CLASS_RGB.ore},${0.46 + cosmeticHash01(String(f.id) + ':a' + i) * 0.34})`;
          g.beginPath(); g.arc(fx + Math.cos(a) * rr, fy + Math.sin(a) * rr * 0.86, s, 0, Math.PI * 2); g.fill();
        }
        g.restore();
        drawBandRing(g, fx, fy, fr, { rgb: CLASS_RGB.ore, band: 0, edge: 1, edgeA: 0.36, dash: [2, 3] });
        // What it is and the ore it carries, named at the field's crown through the label solver.
        labelCandidates.push(makeMapLabelCandidate(g, {
          id: `field:${f.id || glyph}`,
          kind: 'zone',
          text: `${fieldName} · ${glyph}`,
          lines: [`${fieldName} · ${glyph}`],
          x: fx,
          y: fy,
          anchorRadius: fr + 2,
          area: true,
          priority: 710,
          color: CHART_INK.lit(0.9),
        }));
      }
    }

    g.restore();

    // Claim freight and manufactured corridors share the existing Route layer beneath their marks.
    if (this._host._layers.route) {
      for (const marker of model.ownership) {
        if (marker.travelRoute) drawManufacturedTravelRoute(g, marker.travelRoute, sx, sz, true);
      }
    }

    // Unique-wreck and rumor read layer. A rumor ring is selectable for its manual-search text,
    // but it never carries a navigable course target.
    if (this._host._layers.discovery) {
      const rumourLeads = rumourLeadCounts(model.bearings);
      const rumourNamed = new Set();
      for (const bearing of model.bearings) {
        const fixed = !!bearing.drawFixedPos;
        const point = bearing.drawFixedPos || bearing.drawCenter;
        if (!point) continue;
        const x = sx(point.x), y = sz(point.z);
        const radiusPx = fixed ? 0 : Math.max(0, bearing.radius * pxPerWU || 0);
        const selected = !!(this._host._selectedTarget && this._host._selectedTarget.id === bearing.wreckId);
        drawUniqueWreckBearingMarker(g, x, y, radiusPx, { fixed, selected, phase: bearing.phase });

        const rumorTarget = frontierRumorMapTarget(bearing);
        const manualTarget = rumorTarget || vestaOreCacheMapTarget(bearing) || pallasHiddenCacheMapTarget(bearing);
        if (manualTarget) {
          this._host._clickTargets.push({
            ...manualTarget,
            sx: x,
            sy: y,
            radiusPx: 18,
            ringRadiusPx: radiusPx,
            detail: bearing.detail,
          });
        } else if (fixed && bearing.courseTarget) {
          this._host._clickTargets.push({
            ...bearing.courseTarget,
            sx: x,
            sy: y,
            radiusPx: 18,
            sectorId: bearing.sectorId,
            phase: bearing.phase,
            detail: bearing.phase === 'salvaged' ? 'Read bearing · salvaged wreck' : 'Read bearing · scan-fixed wreck',
          });
        }

        const phaseLabel = bearing.statusLabel || (bearing.manualSearch ? 'RUMOR SEARCH'
          : bearing.phase === 'salvaged' ? 'SALVAGED' : fixed ? 'FIXED' : 'READ BEARING');
        // MAPS-2: a rumoured find says what it is and what to do, beside a search marker.
        const rumourNoun = /cache/i.test(String(bearing.name || '')) ? 'cache' : String(bearing.name || 'find').toLowerCase();
        const isRumourSearch = !!(rumorTarget || bearing.manualSearch || /rumou?r/i.test(String(bearing.statusLabel || "")));
        const bearingText = isRumourSearch ? `Rumoured ${rumourNoun}: search here` : `${phaseLabel} · ${bearing.name}`;
        if (isRumourSearch) {
          g.save();
          g.strokeStyle = CHART_INK.lit(0.92);
          g.lineWidth = 1.8;
          g.beginPath(); g.arc(x - 2, y - 2, 6, 0, Math.PI * 2); g.stroke();
          g.beginPath(); g.moveTo(x + 2.5, y + 2.5); g.lineTo(x + 7.5, y + 7.5); g.stroke();
          g.restore();
        }
        // Several leads pointing at one find print its words once, with how many point there.
        const labelLines = [bearingText];
        let nameIt = true;
        if (isRumourSearch) {
          const leads = rumourLeads.get(bearingText) || 1;
          if (rumourNamed.has(bearingText)) nameIt = selected;
          else { rumourNamed.add(bearingText); if (leads > 1) labelLines.push(`${leads} leads point here`); }
        }
        if (nameIt) labelCandidates.push(makeMapLabelCandidate(g, {
          id: `bearing:${bearing.wreckId}`,
          kind: 'bearing',
          text: bearingText,
          lines: labelLines,
          x,
          y,
          anchorRadius: fixed ? 10 : radiusPx + 6,
          color: CHART_INK.lit(0.92),
          selected,
          named: true,
        }));
      }

      // Corroboration inflow: rings that name the same reach draw arrows into the shared
      // patch. The rows carry only what the cards already show — never the target.
      for (const group of model.rumorCorroborations || []) {
        if (!group.drawConverge) continue;
        const cx = sx(group.drawConverge.x), cy = sz(group.drawConverge.z);
        if (!inField(cx, cy, 2)) continue;
        const arrows = [];
        for (const member of group.members) {
          if (!member.drawCenter) continue;
          arrows.push({ x: sx(member.drawCenter.x), y: sz(member.drawCenter.z) });
        }
        drawRumorCorroborationArrows(g, arrows, cx, cy);
      }

      // Scanner pings: same named course as the local map. Draw the sector-local point;
      // the click keeps the global x/z so the course arms in the nav frame.
      for (const ping of this._read.chartPingCourseTargets(state, model.sectorId)) {
        const local = globalToSectorLocalForSector({ x: ping.x, z: ping.z }, model.sectorId);
        if (!local) continue;
        const px = sx(local.x), py = sz(local.z);
        g.save();
        g.fillStyle = CHART_INK.ice(0.16);
        g.beginPath(); g.arc(px, py, 9, 0, Math.PI * 2); g.fill();
        g.fillStyle = CHART_INK.ice(0.9);
        g.beginPath();
        g.moveTo(px, py - 5); g.lineTo(px + 5, py); g.lineTo(px, py + 5); g.lineTo(px - 5, py);
        g.closePath(); g.fill();
        g.restore();
        this._host._clickTargets.push({ ...ping, sx: px, sy: py, radiusPx: 16 });
      }
    }

    // THE HAND at system scale: the course from the ship to its waypoint (the shared course painter).
    // Both ends are the converted pair (model.player, wpDraw) — raw globals ran off to the lattice corner.
    const wpKey = wpDraw ? `${Math.round(wpDraw.x)},${Math.round(wpDraw.z)}` : null;
    this._paintCourse(g, 'fix', wpKey, wpDraw && this._host._layers.route && model.player ? [
      { x: sx(model.player.drawPos.x), y: sz(model.player.drawPos.z) },
      { x: sx(wpDraw.x), y: sz(wpDraw.z) },
    ] : null, { head: false, reduced, animT });

    // Gate-name multiplicity (continuous residency can park neighbour twins on-screen).
    const systemGateNameCounts = new Map();
    for (const p of model.points) {
      if (p.kind !== 'gate' || !p.drawPos) continue;
      const base = String(p.name || 'Gate');
      systemGateNameCounts.set(base, (systemGateNameCounts.get(base) || 0) + 1);
    }

    // Points of interest. `drawPos` is the sector-local projection; `p.x`/`p.z` stay global because
    // the click target below feeds resolveCourseTarget, which arms a global autopilot fix.
    const hoverId = this._host._hoverTarget ? this._host._hoverTarget.id : null;
    const snapId = this._host._line && this._host._line.snap ? this._host._line.snap.id : null;
    const selectedPointId = this._host._selectedTarget ? this._host._selectedTarget.id : null;
    // Minor places packed tight at this zoom merge into a counted mark; the one reached for stands apart.
    const placeSpots = [];
    for (const p of model.points) {
      if (!p.drawPos || p.kind !== 'poi' || p.statusLine) continue;
      if (p.id === hoverId || p.id === snapId || p.id === selectedPointId) continue;
      const px = sx(p.drawPos.x), py = sz(p.drawPos.z);
      if (inField(px, py, 6)) placeSpots.push({ id: p.id, x: px, y: py });
    }
    const placeGroups = clusterMapPlaces(placeSpots).filter((group) => group.members.length >= PLACE_CLUSTER_MIN);
    const groupedPlaces = new Set();
    for (const group of placeGroups) for (const member of group.members) groupedPlaces.add(member.id);
    for (const p of model.points) {
      if (!p.drawPos) continue;
      const x = sx(p.drawPos.x), y = sz(p.drawPos.z);
      const isGate = p.kind === 'gate';
      const isStation = p.kind === 'station';
      const displayName = isGate
        ? disambiguateGateLabel(p.name, p.drawPos.x, p.drawPos.z, 0, 0, systemGateNameCounts)
        : p.name;

      const pointMark = chartMarkSizes(p, pxPerWU);
      const target = {
        sx: x, sy: y, radiusPx: Math.max(pointMark.pipPx, isStation || isGate ? 14 : 10), kind: p.kind, id: p.id, x: p.x, z: p.z,
        entityId: p.entityId, stationId: p.stationId, stable: p.stable || null, targetSectorId: p.targetSectorId,
        name: displayName, factionId: p.factionId,
        sectorId: model.sectorId, drawPos: p.drawPos, poiType: p.poiType, chartNote: p.chartNote,
        mapKind: p.mapKind, stageId: p.stageId, stageLabel: p.stageLabel,
        coursePos: p.coursePos, courseLabel: p.courseLabel,
        courseArrivalRadius: p.courseArrivalRadius, statusLine: p.statusLine,
        closed: p.closed === true,
        ledger: p.ledger, history: p.history, searchText: p.searchText,
        detail: `${p.kind.toUpperCase()} · ${factionNameOf(p.factionId)}${p.statusLine ? ` · ${p.statusLine}` : ''}`
      };

      // Off the clear field: infrastructure stands as an edge tick; lesser points leave quietly.
      if (!inField(x, y, 6)) {
        if (isStation || isGate) pushEdgeTick(x, y, INK.ink0, isGate ? 'gate' : 'station', target);
        continue;
      }
      this._host._clickTargets.push(target);

      const lift = (p.id === hoverId || p.id === snapId) ? this._liftAmount(this._host._nowMs()) : 0;
      if (lift > 0.01) drawBandRing(g, x, y, 17 + lift * 3, { band: 7, bandA: 0.16 * lift, edge: 1.4, edgeA: 0.6 * lift });
      // Selection: a lit band — the only selection language on the table.
      if (this._host._selectedTarget && this._host._selectedTarget.id === p.id) {
        drawBandRing(g, x, y, 17, { band: 7, bandA: 0.3, edge: 2, edgeA: 1 });
      }

      if (isGate) drawGateMark(g, x, y, Math.atan2(p.drawPos.z || 0, p.drawPos.x || 1));
      else if (isStation) drawStationMark(g, x, y);
      else if (!groupedPlaces.has(p.id)) drawPlaceMark(g, x, y, p.poiType);

      const pointLines = [displayName];
      if (p.statusLine) pointLines.push(p.statusLine);
      let marketTint = null;
      if (this._host._layers.services && isStation && !p.closed) {
        const services = this._read.stationChartServices(state, p.stationId || p.id, model.sectorId);
        if (services) pointLines.push(services);
      }

      if (this._host._layers.market && isStation) {
        const marketData = this._read.getMarketMemoryForStation(state, p.stationId || p.id, this._host._selectedCommodity);
        if (marketData) {
          marketTint = memoryTint(marketData.ageS).color;
          pointLines.push(`MARKET ${marketData.buy}/${marketData.sell}`);
        }
      }
      // Lane furniture and minor points name themselves when reached for (hover, selection, a laid
      // line); stations, gates and anything with a status line always do.
      const reached = p.id === hoverId || p.id === snapId || !!(this._host._selectedTarget && this._host._selectedTarget.id === p.id);
      if (isStation || isGate || p.statusLine || reached) {
        const pointLabel = makeMapLabelCandidate(g, {
          id: `point:${p.id}`,
          kind: p.kind,
          outsideOf: null,
          text: displayName,
          lines: pointLines,
          x,
          y,
          anchorRadius: Math.max(pointMark.nameplatePx, isStation || isGate ? 16 : 9),
          color: isStation || isGate ? CHART_INK.lit(0.97) : CHART_INK.bone(0.84),
          secondaryColor: marketTint,
          selected: !!(this._host._selectedTarget && this._host._selectedTarget.id === p.id),
        });
        // Where the chart is tight a name may take a shorter shape: a gate by its arrow alone, a
        // two-word name set on two lines.
        const alts = [];
        const name = String(displayName || '');
        const arrow = name.indexOf(' → ');
        if (isGate && arrow > 0) {
          const short = makeMapLabelCandidate(g, { ...pointLabel, lines: [name.slice(arrow + 1), ...pointLines.slice(1)] });
          alts.push({ lines: short.lines, width: short.width, height: short.height });
        }
        const words = name.split(/\s+/).filter(Boolean);
        if (!isGate && words.length >= 2) {
          const cut = Math.ceil(words.length / 2);
          const two = makeMapLabelCandidate(g, { ...pointLabel, lines: [words.slice(0, cut).join(' '), words.slice(cut).join(' '), ...pointLines.slice(1)] });
          alts.push({ lines: two.lines, width: two.width, height: two.height, nameLines: 2 });
        }
        if (alts.length) pointLabel.alts = alts;
        labelCandidates.push(pointLabel);
      }

      // Mission relevance: a lit ring round a station a contract names.
      if (this._host._layers.mission) {
        const activeMissions = state.missions && state.missions.active || [];
        const isMissionDest = !!p.stationId && activeMissions.some(m => m.status === 'active' && m.destStationId === p.stationId);
        if (isMissionDest) drawBandRing(g, x, y, 13, { band: 4, bandA: 0.2, edge: 1.6, edgeA: 0.95 });
      }
    }

    for (const group of placeGroups) drawPlaceCluster(g, group.x, group.y, group.members.length);

    // Player-owned bases: permanent operating landmarks, visually distinct from neutral POIs.
    if (this._host._layers.holdings) {
      for (const marker of model.ownership) {
        const draw = marker.drawPos;
        if (!draw || !Number.isFinite(draw.x) || !Number.isFinite(draw.z)) continue;
        const x = sx(draw.x), y = sz(draw.z);
        const selected = !!(this._host._selectedTarget && this._host._selectedTarget.id === marker.id);
        const target = {
          ...marker,
          sx: x,
          sy: y,
          radiusPx: 22,
          kind: 'claim',
          entityId: marker.targetEntityId,
          sectorId: model.sectorId,
          detail: `Owned base · ${marker.statusLine}`,
        };
        if (!inField(x, y, 6)) { pushEdgeTick(x, y, marker.color, 'claim', target); continue; }
        this._host._clickTargets.push(target);

        drawBandRing(g, x, y, selected ? 13 : 11, { rgb: rgbTriplet(marker.color), band: 6, bandA: 0.22, edge: selected ? 2.5 : 1.8, edgeA: 1 });
        g.save();
        g.fillStyle = marker.color;
        g.font = FONT_MONO(700, 15);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(marker.glyph, x, y);
        g.restore();

        labelCandidates.push(makeMapLabelCandidate(g, {
          id: `claim:${marker.id || marker.claimId}`,
          kind: 'claim',
          text: marker.name,
          lines: [marker.name, marker.statusLine],
          x,
          y,
          anchorRadius: 14,
          color: marker.color,
          selected,
          named: true,
        }));
      }
    }

    // "You are here" — only for the sector you stand in (the model can survey a remote one). Seated
    // here; the shared pass paints it. The sector's names crowd the ship at this scale: no tag.
    this._host._youScreen = null;
    if (model.player && model.player.inSector) {
      const px = sx(model.player.drawPos.x), py = sz(model.player.drawPos.z);
      this._host._youScreen = { x: px, y: py, rot: model.player.rot, scale: 1, tag: null };
    }

    let objectivePlacement = null;
    let wpScreen = null;
    if (wpDraw && (this._host._layers.route || this._host._layers.mission)) {
      let wx = sx(wpDraw.x), wy = sz(wpDraw.z);
      const target = this._read.waypointClickTarget(wp, wpPos, wx, wy, state, model.sectorId);
      if (!inField(wx, wy, 6)) {
        // The goal off the clear field: its tick on the field's border, pointing the way, and its
        // words beside the tick — never printed under the rails or the tape.
        const tick = edgeTickOnField(field, fieldCx, fieldCy, wx, wy, INK.amberHot, 'waypoint', target || undefined);
        edgeTicks.push(tick);
        wx = tick.x; wy = tick.y;
      } else {
        wpScreen = { x: wx, y: wy };
        if (target) this._host._clickTargets.push(target);
      }
      const objectiveLabel = this._read.waypointMapLabel(wp);
      const goalLabel = makeMapLabelCandidate(g, {
        id: 'objective:active-waypoint',
        kind: 'objective',
        objective: true,
        text: `GOAL · ${objectiveLabel.toUpperCase()}`,
        lines: [`GOAL · ${objectiveLabel.toUpperCase()}`],
        x: wx,
        y: wy,
        anchorRadius: 16,
        color: INK.amberHot,
      });
      // where the dial is tight the goal's words set on two lines instead of crossing its ring
      const goalTwo = makeMapLabelCandidate(g, { ...goalLabel, lines: ['GOAL', objectiveLabel.toUpperCase()] });
      goalLabel.alts = [{ lines: goalTwo.lines, width: goalTwo.width, height: goalTwo.height, nameLines: 2 }];
      labelCandidates.push(goalLabel);
    }
    const systemReserved = [];
    if (wpScreen && this._host._layers.route && model.player && model.player.drawPos) {
      // Reserve a stub of the course just off the pin so the goal's words cannot settle on the beam.
      const stub = waypointTetherReserveRect(sx(model.player.drawPos.x), sz(model.player.drawPos.z), wpScreen.x, wpScreen.y);
      if (stub) systemReserved.push(stub);
      systemReserved.push({ x: wpScreen.x - 16, y: wpScreen.y - 16, width: 32, height: 32 });
    }
    if (this._host._youScreen) systemReserved.push({ x: this._host._youScreen.x - 16, y: this._host._youScreen.y - 16, width: 32, height: 32 });
    const poolRings = pools.map((pool) => ({
      x: pool.x, y: pool.y, r: pool.r, clear: 5,
      except: pools.filter((o) => o !== pool).map((o) => ({ x: o.x, y: o.y, r: o.r })),
    }));
    this._host._edgeScalePxPerWU = pxPerWU;
    const labelLayout = this._placeLabels(labelCandidates, w, h, {
      reserved: systemReserved, rings: poolRings,
    });
    this._host._lastLabelLayout = labelLayout;
    for (const placement of labelLayout) {
      if (placement.visible && placement.objective) objectivePlacement = placement;
    }
    this._paintLabels(g, labelLayout, (pl) => pl.objective);

    // Secondary mission points before the goal (a contract's other targets, a survey site).
    if (this._host._layers.mission) {
      for (const point of this._read.missionMapGeometry(state, this._read.trackedMissionOf(state))) {
        const local = globalToSectorLocalForSector(point, model.sectorId);
        const mx = sx(local.x), my = sz(local.z);
        if (!inField(mx, my, 6)) continue;
        drawMissionPoint(g, mx, my, point.kind, point.done);
      }
    }

    // Objective marker renders last of the level's own marks, with the first label reservation and
    // strongest contrast. (The line being laid, the ship and the edge ruler are the shared pass's.)
    if (wpScreen && (this._host._layers.route || this._host._layers.mission)) {
      drawWaypointPin(g, wpScreen.x, wpScreen.y, this._read.waypointMapLabel(wp), w, objectivePlacement, this._host._line ? 'bone' : 'hand');
    } else if (objectivePlacement) {
      drawMapLabelBlock(g, objectivePlacement);
    }
    for (const tick of edgeTicks) {
      drawEdgeTick(g, tick.x, tick.y, tick.color, tick.shape, tick.angle);
      if (tick.target && tick.target.kind) {
        this._host._clickTargets.push({ ...tick.target, sx: tick.x, sy: tick.y, radiusPx: 14, edgeTick: true });
      }
    }

    // The holder's hue wash is the chart view's terrain, painted in _draw
    // before this level — no second ground here.
  }


  /** Every rock of the current sector (dormant field records + woken live rocks), cached per field version. */
  _surveyRocks(state, sectorId) {
    const field = state.world && state.world.asteroidField;
    // Keyed on membership (counts), not field.version: the version bumps on every rock pose
    // update, while the list holds references whose positions are read live.
    const count = field && Array.isArray(field.rocks) ? field.rocks.length : 0;
    const key = `${sectorId}|${count}|${state.entityList ? state.entityList.length : 0}`;
    if (this._surveyRockKey === key && this._surveyRockList) return this._surveyRockList;
    const list = [];
    for (const rec of (field && Array.isArray(field.rocks)) ? field.rocks : []) {
      if (!rec || rec.alive === false || rec.liveEntityId != null || !rec.pos) continue;
      if (rec.homeSectorId && sectorId && rec.homeSectorId !== sectorId) continue;
      list.push(rec);
    }
    for (const e of Array.isArray(state.entityList) ? state.entityList : []) {
      if (e && e.type === 'asteroid' && e.alive !== false && e.pos) list.push(e);
    }
    this._surveyRockKey = key;
    this._surveyRockList = list;
    return list;
  }


  /**
   * The local survey under the marks: a quiet grid, hazards hatched, the lanes traffic flies, the
   * rock fields shaped by the actual rocks, and the fog past the ship's sensor range with the scan
   * bubble as one ring. Drawn inside the field clip, before contacts.
   */
  _drawLocalSurvey(g, state, model, { sx, sz, localScale, field, origin, focus, shipX, shipY, reduced, labelCandidates }) {
    // 1. Survey grid, aligned to the sector origin, in round metres.
    const step = surveyGridStep(localScale);
    const stepPx = step * localScale;
    const ox = sx(origin.x);
    const oy = sz(origin.z);
    g.save();
    g.strokeStyle = 'rgba(150, 196, 216, 0.055)';
    g.lineWidth = 1;
    g.beginPath();
    for (let x = ox + Math.ceil((field.x - ox) / stepPx) * stepPx; x <= field.x + field.width; x += stepPx) {
      g.moveTo(Math.round(x) + 0.5, field.y); g.lineTo(Math.round(x) + 0.5, field.y + field.height);
    }
    for (let y = oy + Math.ceil((field.y - oy) / stepPx) * stepPx; y <= field.y + field.height; y += stepPx) {
      g.moveTo(field.x, Math.round(y) + 0.5); g.lineTo(field.x + field.width, Math.round(y) + 0.5);
    }
    g.stroke();
    g.restore();

    // 2. Lanes traffic flies: faint dashed corridors station↔station and station↔its nearest gate.
    const ports = model.contacts.filter((c) => (c.kind === 'station' || c.kind === 'gate') && !c.foreign && !c.remembered);
    const stations = ports.filter((c) => c.kind === 'station' && !c.hostile);
    const gates = ports.filter((c) => c.kind === 'gate');
    const lanes = [];
    for (let i = 0; i < stations.length; i += 1) {
      for (let j = i + 1; j < stations.length; j += 1) lanes.push([stations[i], stations[j]]);
      let best = null;
      let bestD = Infinity;
      for (const gt of gates) {
        const d = Math.hypot(gt.x - stations[i].x, gt.z - stations[i].z);
        if (d < bestD) { bestD = d; best = gt; }
      }
      if (best) lanes.push([stations[i], best]);
    }
    if (lanes.length) {
      const half = Math.max(5, Math.min(14, 45 * localScale));
      g.save();
      g.strokeStyle = 'rgba(176, 210, 226, 0.16)';
      g.lineWidth = 1;
      g.setLineDash([6, 7]);
      g.beginPath();
      for (const [a, b] of lanes) {
        const ax = sx(a.x); const ay = sz(a.z); const bx = sx(b.x); const by = sz(b.z);
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 30) continue;
        const nx = -(by - ay) / len * half;
        const ny = (bx - ax) / len * half;
        g.moveTo(ax + nx, ay + ny); g.lineTo(bx + nx, by + ny);
        g.moveTo(ax - nx, ay - ny); g.lineTo(bx - nx, by - ny);
      }
      g.stroke();
      g.setLineDash([]);
      g.restore();
    }

    // 3. Hazards, hatched, with a plain name.
    const record = this._read.sectorRecordById(state, model.sectorId);
    const HAZARD_WORD = { nebula: 'Nebula', radiation: 'Radiation', debris: 'Debris', dense_asteroid: 'Dense rocks' };
    for (const hz of (record && record.hazards) || []) {
      if (!hz || !hz.center || !(hz.radius > 0)) continue;
      const x = sx(origin.x + hz.center.x);
      const y = sz(origin.z + hz.center.z);
      const r = hz.radius * localScale;
      if (x + r < field.x || x - r > field.x + field.width || y + r < field.y || y - r > field.y + field.height) continue;
      const hot = hz.type === 'radiation';
      g.save();
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fillStyle = surveyHatch(g, hot ? '255, 120, 80' : '160, 196, 224') || (hot ? 'rgba(255,120,80,0.08)' : 'rgba(160,196,224,0.06)');
      g.globalAlpha = hot ? 0.9 : 0.6;
      g.fill();
      g.globalAlpha = 1;
      g.strokeStyle = hot ? 'rgba(255, 128, 88, 0.5)' : 'rgba(170, 200, 224, 0.32)';
      g.setLineDash([5, 5]);
      g.stroke();
      g.setLineDash([]);
      g.restore();
      const word = HAZARD_WORD[hz.type] || 'Hazard';
      if (r > 24) {
        labelCandidates.push(makeMapLabelCandidate(g, { id: `hazard:${hz.type}:${hz.center.x}:${hz.center.z}`, kind: 'zone', text: word,
          lines: [word], x, y, anchorRadius: Math.min(r, 60), area: true, priority: 480, color: hot ? '#ff9a7a' : CHART_INK.bone(0.8) }));
      }
    }

    // 4. Rock fields shaped by the actual rocks (the minimap's painter), cached on an oversized
    // layer so a pan only moves it; rebuilt on zoom, sector, a far pan, or a changed field (lazily).
    const rocks = this._surveyRocks(state, model.sectorId);
    if (rocks.length && typeof document !== 'undefined') {
      const pad = 160;
      const dpr = this._host._dpr || 1;
      const layerW = field.width + pad * 2;
      const layerH = field.height + pad * 2;
      if (!this._surveyRockCanvas) {
        this._surveyRockCanvas = document.createElement('canvas');
        this._surveyRockPainter = createRockFieldPainter(document);
      }
      const L = this._surveyRockLayer || (this._surveyRockLayer = { key: '', fx: NaN, fz: NaN, s: NaN, cx: 0, cy: 0, version: -1, at: -Infinity });
      const fieldVersion = state.world?.asteroidField?.version ?? 0;
      const now = this._host._nowMs();
      const sizeKey = `${model.sectorId}|${Math.round(layerW)}|${Math.round(layerH)}|${dpr}`;
      const shiftX = MAP_SCREEN_AXIS * (L.fx - focus.x) * localScale;
      const shiftY = MAP_SCREEN_AXIS * (L.fz - focus.z) * localScale;
      const stale = sizeKey !== L.key
        || !(Math.abs(localScale / L.s - 1) < 0.004)
        || !(Math.abs(shiftX) < pad * 0.8 && Math.abs(shiftY) < pad * 0.8)
        || (fieldVersion !== L.version && now - L.at > 1500);
      if (stale) {
        const c = this._surveyRockCanvas;
        const pw = Math.max(1, Math.round(layerW * dpr));
        const ph = Math.max(1, Math.round(layerH * dpr));
        if (c.width !== pw) c.width = pw;
        if (c.height !== ph) c.height = ph;
        const rg = c.getContext('2d');
        rg.setTransform(1, 0, 0, 1, 0, 0);
        rg.clearRect(0, 0, pw, ph);
        rg.setTransform(dpr, 0, 0, dpr, 0, 0);
        const baseX = field.x - pad;
        const baseY = field.y - pad;
        this._surveyRockPainter.paint(rg, rocks, (x, z) => ({ x: sx(x) - baseX, y: sz(z) - baseY }), localScale, layerW, layerH, {
          dpr, padWorld: 60, minPx: 4, maxPx: 22, density: true,
          fill: 'rgba(96, 146, 172, 0.12)', contour: 'rgba(168, 214, 234, 0.5)',
        });
        Object.assign(L, { key: sizeKey, fx: focus.x, fz: focus.z, s: localScale, cx: baseX, cy: baseY, version: fieldVersion, at: now });
        this._surveyRockRebuilds = (this._surveyRockRebuilds || 0) + 1;
      }
      const dx = L.cx + MAP_SCREEN_AXIS * (L.fx - focus.x) * localScale;
      const dy = L.cy + MAP_SCREEN_AXIS * (L.fz - focus.z) * localScale;
      g.drawImage(this._surveyRockCanvas, dx, dy, layerW, layerH);
    }

    // 4b. A charted field whose rocks are not loaded yet still shows where it lies: a faint dashed
    // outline at its authored extent, so its name never floats over nothing.
    for (const deposit of (record && record.fields) || []) {
      const c0 = deposit && deposit.center;
      if (!c0) continue;
      const gx = origin.x + (Number(c0.x) || 0);
      const gz = origin.z + (Number(c0.z) || 0);
      const rW = Number(deposit.clusterRadius || deposit.radius) || 300;
      let near = 0;
      for (let i = 0; i < rocks.length && near < 3; i += 1) {
        const rp = rocks[i].pos;
        if ((rp.x - gx) ** 2 + (rp.z - gz) ** 2 < rW * rW) near += 1;
      }
      if (near >= 3) continue;
      const r = rW * localScale;
      if (r < 10) continue;
      // Not loaded yet: the same painter over stand-in rocks scattered (deterministically, from the
      // field id) across its authored extent, at lower contrast — a field shape, not a guess at rocks.
      const n = Math.max(18, Math.min(60, Number(deposit.count) || 36));
      let seed = 2166136261;
      for (const ch of String(deposit.id || 'field')) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619) >>> 0;
      const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
      const standIns = [];
      for (let i = 0; i < n; i += 1) {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * rW * 0.9;
        standIns.push({ type: 'asteroid', alive: true, radius: 14, pos: { x: gx + Math.cos(a) * d, z: gz + Math.sin(a) * d } });
      }
      if (!this._surveyRockPainter) this._surveyRockPainter = createRockFieldPainter(document);
      this._surveyRockPainter.paint(g, standIns, (x, z) => ({ x: sx(x), y: sz(z) }), localScale, field.x + field.width + 16, field.y + field.height + 16, {
        dpr: this._host._dpr || 1, padWorld: Math.max(60, rW * 0.22), minPx: 5, maxPx: 22,
        fill: 'rgba(96, 146, 172, 0.07)', contour: 'rgba(168, 214, 234, 0.26)',
      });
    }

    // 5. What the ship senses is sharp; past its sensor range the chart is fogged. The scan bubble
    // is one ring.
    const sensorRange = Number(state.ui && state.ui.radarRange) > 0 ? Number(state.ui.radarRange) : 4000;
    const rangePx = sensorRange * localScale;
    if (rangePx > 24) {
      g.save();
      g.beginPath();
      g.rect(field.x - 8, field.y - 8, field.width + 16, field.height + 16);
      g.arc(shipX, shipY, rangePx, 0, Math.PI * 2, true);
      g.fillStyle = 'rgba(2, 5, 9, 0.46)';
      g.fill('evenodd');
      g.strokeStyle = CHART_INK.ice(0.34);
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(shipX, shipY, rangePx, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }
    void reduced;
  }


  _drawLocal(g, state, w, h) {
    // Fed by _draw before dispatch, so memory survives a trip out to SYSTEM and back.
    const model = this._host._localModelForState(state);
    let liveContactCount = 0;
    for (const contact of model.contacts || []) {
      if (contact && !contact.remembered) liveContactCount += 1;
    }
    this._host._localLiveContacts = liveContactCount;
    const wp = state.nav && state.nav.waypoint;
    const wpPos = this._read.localMapWaypointPosition(state, wp);
    // An inspected mission fix is separate from the player's armed course. Revalidate it on
    // current owner state, so an accepted sample or changed fix cannot leave a stale marker.
    const fixMission = this._host._selectedTarget?.missionFix
      ? (state.missions?.active || []).find(m => String(m.id) === this._host._selectedTarget.missionId) : null;
    const selectedFix = fixMission ? this._read.resolveMapOpenTarget(state, {
      focus: MAP_FOCUS.LOCAL, selectionTarget: '47a-recovery-fix',
      missionId: this._host._selectedTarget.missionId, sectorId: this._host._selectedTarget.sectorId,
      pos: fixMission.params?.sampleBodyPos || fixMission.params?.samplePos,
    }) : null;
    const missionFix = selectedFix?.missionFix ? selectedFix : null;
    if (this._host._selectedTarget?.missionFix
      && (!missionFix || missionFix.x !== this._host._selectedTarget.x || missionFix.z !== this._host._selectedTarget.z)) {
      this._host._selectedTarget = missionFix;
      this._host._inspectorPending = true;
    }
    const nowS = Math.max(0, Number(state && state.simTime) || 0);
    const reduced = !!this._host._reduceMotion;
    const animT = this._host._animT || 0;

    const player = this._read.playerEntity(state);
    const px = player ? player.pos.x : 0;
    const pz = player ? player.pos.z : 0;

    // Local, System and Galaxy share zoom, orientation, and the physical point under the cursor.
    const camera = this._host._cameraOrInit();
    const viewport = this._host._cameraViewport(w, h);
    const localScale = pixelsPerWU(camera, viewport);
    const focus = camera.focusGlobal;
    const field = this._host._clearField(w, h);
    const fieldCx = field.x + field.width / 2;
    const fieldCy = field.y + field.height / 2;
    this._host._view = { level: 'local', baseScale: localScale, pxPerWU: localScale, camera };
    const sx = (x) => fieldCx + MAP_SCREEN_AXIS * (x - focus.x) * localScale;
    const sz = (z) => fieldCy + MAP_SCREEN_AXIS * (z - focus.z) * localScale;
    const labelCandidates = [];
    const edgeTicks = [];
    setMapCanvasAriaLabel(this._host._canvas, 'local', this._host._layers.holdings ? model.ownership : []);

    const offView = (x, y) => x < field.x + 12 || y < field.y + 12 || x > field.x + field.width - 12 || y > field.y + field.height - 12;
    const pushEdgeTick = (x, y, color, shape, target) => {
      if (edgeTicks.length >= 24) return null;
      const tick = edgeTickOnField(field, fieldCx, fieldCy, x, y, color, shape, target);
      edgeTicks.push(tick);
      return tick;
    };

    const origin = sectorGlobalOrigin(model.sectorId) || { x: 0, z: 0 };
    // The local survey sits on the baked chart terrain painted first in _draw; rock fields
    // are drawn from the real rocks by _drawLocalSurvey.

    if (this._host._layers.discovery || this._host._layers.market) {
      for (const deposit of this._read.sectorRecordById(state, model.sectorId)?.fields || []) {
        const point = deposit.center || {};
        const x = sx(origin.x + (Number(point.x) || 0));
        const y = sz(origin.z + (Number(point.z) || 0));
        const radius = (Number(deposit.clusterRadius || deposit.radius) || 300) * localScale;
        if (radius < 26 || offView(x, y)) continue;
        const name = `${FIELD_NAME_BY_TYPE[deposit.type] || 'Ore'} field`;
        labelCandidates.push(makeMapLabelCandidate(g, { id: `field:${deposit.id}`, kind: 'zone', text: name,
          lines: [name], x, y, anchorRadius: radius + 2, area: true, priority: 490, color: CHART_INK.bone(0.92) }));
      }
    }

    const shipX = sx(px), shipY = sz(pz);
    const ringBase = Math.min(field.width, field.height) * 0.46;
    const localOwner = (state.world && state.world.sectors && state.world.sectors[model.sectorId] && state.world.sectors[model.sectorId].owner) || (SECTOR_BY_ID.get(model.sectorId) || {}).factionId || null;
    g.save();
    g.beginPath();
    g.rect(field.x - 8, field.y - 8, field.width + 16, field.height + 16);
    g.clip();
    this._drawLocalSurvey(g, state, model, { sx, sz, localScale, field, origin, focus, shipX, shipY, reduced, labelCandidates });
    const eventsOn = this._host._layers.events !== false;
    if (this._host._layers.discovery || eventsOn) {
      for (const site of model.circuitSites || []) {
        // World-event sites follow the Events switch, not Discovery: the legend
        // keys the world-events layer to Events, so the paint answers to it too.
        if (site.poiType === 'world_event' ? !eventsOn : !this._host._layers.discovery) continue;
        const x = sx(site.x), y = sz(site.z);
        if (offView(x, y)) { pushEdgeTick(x, y, INK.ink0, 'waypoint', site); continue; }
        drawPoiMark(g, x, y);
        this._host._clickTargets.push({ ...site, sx: x, sy: y, radiusPx: 14 });
        labelCandidates.push(makeMapLabelCandidate(g, { id: `poi:${site.id}`, kind: 'poi',
          text: site.name, lines: [site.name], x, y, anchorRadius: 12,
          color: INK.ink0, named: true, selected: this._host._selectedTarget?.id === site.id }));
      }
    }

    if (this._host._layers.discovery) {
      const rumourLeads = rumourLeadCounts(model.bearings);
      const rumourNamed = new Set();
      for (const bearing of model.bearings) {
        const fixed = !!bearing.fixedPos;
        const point = bearing.fixedPos || bearing.center;
        if (!point) continue;
        const x = sx(point.x), y = sz(point.z);
        const radiusPx = fixed ? 0 : bearing.radius * localScale;
        const rumorTarget = frontierRumorMapTarget(bearing);
        const manualTarget = rumorTarget || vestaOreCacheMapTarget(bearing) || pallasHiddenCacheMapTarget(bearing);
        if (offView(x, y)) {
          pushEdgeTick(x, y, INK.gold, 'bearing', {
            ...(manualTarget || bearing.courseTarget || {}),
            kind: rumorTarget ? 'rumor' : 'bearing',
            id: manualTarget ? manualTarget.id : bearing.wreckId,
            name: bearing.name,
            sectorId: bearing.sectorId,
            detail: manualTarget ? bearing.detail : 'Read bearing · off-view survey fix',
          });
          continue;
        }
        const selected = !!(this._host._selectedTarget && this._host._selectedTarget.id === bearing.wreckId);
        drawUniqueWreckBearingMarker(g, x, y, radiusPx, { fixed, selected, phase: bearing.phase });

        if (manualTarget) {
          this._host._clickTargets.push({
            ...manualTarget,
            sx: x,
            sy: y,
            radiusPx: 18,
            ringRadiusPx: radiusPx,
            detail: bearing.detail,
          });
        } else if (fixed && bearing.courseTarget) {
          this._host._clickTargets.push({
            ...bearing.courseTarget,
            sx: x,
            sy: y,
            radiusPx: 18,
            sectorId: bearing.sectorId,
            phase: bearing.phase,
            detail: bearing.phase === 'salvaged' ? 'Read bearing · salvaged wreck' : 'Read bearing · scan-fixed wreck',
          });
        }

        const phaseLabel = bearing.statusLabel || (bearing.manualSearch ? 'RUMOR SEARCH'
          : bearing.phase === 'salvaged' ? 'SALVAGED' : fixed ? 'FIXED' : 'READ BEARING');
        // MAPS-2: a rumoured find says what it is and what to do, beside a search marker.
        const isRumourSearch = !!(rumorTarget || bearing.manualSearch || /rumou?r/i.test(String(bearing.statusLabel || "")));
        const rumourNoun = /cache/i.test(String(bearing.name || '')) ? 'cache' : String(bearing.name || 'find').toLowerCase();
        const bearingText = isRumourSearch ? `Rumoured ${rumourNoun}: search here` : `${phaseLabel} · ${bearing.name}`;
        if (isRumourSearch) {
          g.save();
          g.strokeStyle = CHART_INK.lit(0.92);
          g.lineWidth = 1.8;
          g.beginPath(); g.arc(x - 2, y - 2, 6, 0, Math.PI * 2); g.stroke();
          g.beginPath(); g.moveTo(x + 2.5, y + 2.5); g.lineTo(x + 7.5, y + 7.5); g.stroke();
          g.restore();
        }
        // Several leads pointing at one find print its words once, with how many point there.
        const labelLines = [bearingText];
        let nameIt = true;
        if (isRumourSearch) {
          const leads = rumourLeads.get(bearingText) || 1;
          if (rumourNamed.has(bearingText)) nameIt = selected;
          else { rumourNamed.add(bearingText); if (leads > 1) labelLines.push(`${leads} leads point here`); }
        }
        if (nameIt) labelCandidates.push(makeMapLabelCandidate(g, {
          id: `bearing:${bearing.wreckId}`,
          kind: 'bearing',
          text: bearingText,
          lines: labelLines,
          x,
          y,
          anchorRadius: fixed ? 10 : radiusPx + 6,
          color: CHART_INK.lit(0.92),
          selected,
          named: true,
        }));
      }

      // Corroboration inflow: cards that name the same reach draw arrows into the shared
      // patch. Only the cards' own ring data reaches the chart — never the target.
      for (const group of model.rumorCorroborations || []) {
        if (!group.converge) continue;
        const cx = sx(group.converge.x), cy = sz(group.converge.z);
        if (offView(cx, cy)) continue;
        const arrows = [];
        for (const member of group.members) {
          if (!member.center) continue;
          arrows.push({
            x: sx(member.center.x),
            y: sz(member.center.z),
          });
        }
        drawRumorCorroborationArrows(g, arrows, cx, cy);
      }

      // Scanner pings: the sweep's unclassified mark is a named course, same as the local map.
      for (const ping of this._read.chartPingCourseTargets(state, model.sectorId)) {
        const x = sx(ping.x), y = sz(ping.z);
        if (offView(x, y)) continue;
        g.save();
        g.fillStyle = CHART_INK.ice(0.16);
        g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill();
        g.fillStyle = CHART_INK.ice(0.9);
        g.beginPath();
        g.moveTo(x, y - 5); g.lineTo(x + 5, y); g.lineTo(x, y + 5); g.lineTo(x - 5, y);
        g.closePath(); g.fill();
        g.restore();
        this._host._clickTargets.push({ ...ping, sx: x, sy: y, radiusPx: 16 });
      }
    }

    if (this._host._layers.route) {
      for (const marker of model.ownership) {
        if (marker.travelRoute) drawManufacturedTravelRoute(g, marker.travelRoute, sx, sz, false);
      }
    }

    // (MAPS-2: the turning scan wedge is gone; the scan bubble is the one sensor ring drawn by
    // _drawLocalSurvey, and the fog past it says what the ship has not sensed.)

    // THE HAND at local scale: the course from the ship to its fix, cut at the field's rim when the fix
    // is off the chart (the shared course painter draws it).
    const courseKey = wpPos ? `${Math.round(wpPos.x)},${Math.round(wpPos.z)}` : null;
    let wpTick = null;
    let coursePts = null;
    if (wpPos && this._host._layers.route) {
      let ex = sx(wpPos.x), ey = sz(wpPos.z);
      if (offView(ex, ey)) {
        wpTick = edgeTickOnField(field, fieldCx, fieldCy, ex, ey, this._host._line ? INK.ink0 : INK.amberHot, 'waypoint', this._read.waypointClickTarget(wp, wpPos, ex, ey, state) || undefined);
        ex = wpTick.x; ey = wpTick.y;
      }
      coursePts = [{ x: shipX, y: shipY }, { x: ex, y: ey }];
    }
    this._paintCourse(g, 'fix', courseKey, coursePts, { head: false, reduced, animT });

    // Only gates that can actually claim a label may force a disambiguating octant.
    const localGateNameCounts = new Map();
    for (const c of model.contacts) {
      if (c.kind !== 'gate' || c.foreign || c.remembered) continue;
      const base = String(c.name || 'Gate');
      localGateNameCounts.set(base, (localGateNameCounts.get(base) || 0) + 1);
    }

    // CX-fh2-u-ghost-eavesdrop-F (defect 2): overheard pack orders — a tick-ringed arrow from
    // the pack to its overheard (or spoofed) destination, labelled at the 13px chart floor.
    for (const mark of model.ghostMarks || []) {
      const x1 = sx(mark.x); const y1 = sz(mark.z);
      const x2 = sx(mark.destX); const y2 = sz(mark.destZ);
      if (offView(x1, y1) && offView(x2, y2)) continue;
      drawGhostOrderArrow(g, x1, y1, x2, y2, mark.spoofed === true);
      labelCandidates.push(makeMapLabelCandidate(g, { id: `ghost:${mark.packId}`, kind: 'poi',
        text: mark.holding ? `Overheard: holding near ${mark.label}` : `Overheard: ${mark.label}`,
        lines: [mark.holding ? `Overheard: holding near ${mark.label}` : `Overheard: ${mark.label}`],
        x: x2, y: y2, anchorRadius: 16, color: CHART_INK.lit(0.95), named: true }));
    }

    // Contacts: keyed marks of light, constant screen size. Rocks declutter off-frame silently;
    // infrastructure, hostiles and waypoints collapse into edge ticks instead.
    const hoverId = this._host._hoverTarget ? this._host._hoverTarget.id : null;
    const snapId = this._host._line && this._host._line.snap ? this._host._line.snap.id : null;
    const groupedMarks = new Map();
    const targetId = state.player?.targetId;
    let rockMarks = 0;
    for (const c of model.contacts) {
      const reached = c.id === hoverId || c.id === snapId || c.id === this._host._selectedTarget?.id
        || (targetId != null && c.entityId === targetId);
      const isRock = c.kind === 'asteroid';
      const isTraffic = c.kind === 'ship' && !c.hostile;
      const scanned = isRock && c.scanHighlightUntil > nowS;
      if (isTraffic && !reached && !this._host._layers.traffic) continue;
      if (isRock && !reached && !scanned && (!this._host._layers.discovery || localScale < 0.95 || rockMarks >= 18)) continue;
      const x = sx(c.x), y = sz(c.z);
      const off = offView(x, y);
      if (!off && !reached && !scanned && (isTraffic || isRock || c.hostile)) {
        const block = isRock ? 22 : 32;
        const bucket = `${isRock ? 'rock' : c.hostile ? 'hostile' : 'traffic'}:${Math.floor(x / block)}:${Math.floor(y / block)}`;
        const group = groupedMarks.get(bucket);
        if (group) { group.count += 1; continue; }
        groupedMarks.set(bucket, { x, y, hostile: c.hostile, count: 1 });
      }
      if (isRock && !off) rockMarks += 1;
      const displayName = c.kind === 'gate'
        ? disambiguateGateLabel(c.name, c.x, c.z, px, pz, localGateNameCounts)
        : c.name;
      const services = c.kind === 'station' && this._host._layers.services && !c.closed && !c.foreign
        ? this._read.stationChartServices(state, c.stationId || c.id, model.sectorId) : '';

      // Remembered contacts are memory, not sensor return: faded at the dead-reckoned position
      // inside an uncertainty ring; no edge tick and no click target (a course to a ghost is nothing).
      if (c.remembered) {
        if (off) continue;
        const band = localMemoryBand(c.confidence);
        const memColor = c.hostile ? INK.red : INK.ink2;
        g.save();
        g.globalAlpha = band.alpha;
        if (c.hostile) drawHostileMark(g, x, y, c.rot || 0);
        else drawShipChevron(g, x, y, c.rot || 0, memColor);
        g.restore();
        drawBandRing(g, x, y, 11, { rgb: c.hostile ? '255,80,56' : '236,230,216', band: 4, bandA: 0.08 * band.alpha, edge: 1, edgeA: 0.4 * band.alpha });
        continue;
      }

      // Furniture belonging to a neighbouring sector recedes.
      const foreignFade = c.foreign && (c.kind === 'gate' || c.kind === 'station');

      if (off) {
        if (!foreignFade && (c.kind === 'station' || c.kind === 'gate' || c.hostile)) {
          const tick = pushEdgeTick(x, y, c.hostile && c.kind !== 'station' && c.kind !== 'gate' ? INK.red : INK.ink0,
            c.kind === 'gate' ? 'gate' : c.kind === 'station' ? 'station' : 'hostile', {
              kind: c.kind, id: c.id, x: c.x, z: c.z,
              entityId: c.entityId, stationId: c.stationId, stable: c.stable || null, name: displayName, factionId: c.factionId,
              hostile: c.hostile,
              detail: `Contact · ${displayName} · off-view ${c.kind.toUpperCase()}`,
            });
          if (tick && (c.kind === 'station' || c.kind === 'gate' || c.hostile) && edgeTicks.length <= 4) {
            const dist = Math.hypot((Number(c.x) || 0) - px, (Number(c.z) || 0) - pz);
            const edgeName = `${displayName} · ${formatDistanceWU(dist)}`;
            labelCandidates.push(makeMapLabelCandidate(g, {
              id: `edge:${c.id}`,
              kind: c.kind,
              text: edgeName,
              lines: services ? [edgeName, services] : [edgeName],
              x: tick.x,
              y: tick.y,
              anchorRadius: 14,
              color: c.hostile ? INK.red : CHART_INK.bone(0.84),
              hostile: c.hostile,
              named: true,
            }));
          }
        }
        continue;
      }

      const contactMark = chartMarkSizes(c, localScale);
      this._host._clickTargets.push({
        sx: x, sy: y, radiusPx: Math.max(contactMark.pipPx, c.kind === 'asteroid' ? 6 : 11), kind: c.kind, id: c.id, x: c.x, z: c.z,
        entityId: c.entityId, stationId: c.stationId, stable: c.stable || null, name: displayName, factionId: c.factionId,
        hostile: c.hostile,
        closed: c.closed === true,
        statusLine: c.statusLine || null,
        detail: `Contact · ${displayName} · ${c.kind.toUpperCase()}${c.statusLine ? ` · ${c.statusLine}` : ''}`
      });

      const lift = (c.id === hoverId || c.id === snapId) ? this._liftAmount(this._host._nowMs()) : 0;
      if (lift > 0.01) drawBandRing(g, x, y, 15 + lift * 3, { band: 7, bandA: 0.16 * lift, edge: 1.4, edgeA: 0.6 * lift });
      if (this._host._selectedTarget && this._host._selectedTarget.id === c.id) {
        drawBandRing(g, x, y, 15, { band: 7, bandA: 0.3, edge: 2, edgeA: 1 });
      }

      if (foreignFade) { g.save(); g.globalAlpha = 0.42; }

      if (c.kind === 'asteroid') {
        drawAsteroidMark(g, x, y, c.id);
        if (c.scanHighlightUntil > nowS) {
          // A scanned rock: an ice assay ring (a reading) and its ore above.
          drawBandRing(g, x, y, 7, { rgb: '143,203,255', band: 4, bandA: 0.2, edge: 1.4, edgeA: 0.9 });
          g.save();
          g.fillStyle = CHART_INK.ice(1);
          g.font = chartFont(700, 12);
          g.textAlign = 'center'; g.textBaseline = 'bottom';
          g.fillText(c.scanOre || '·', x, y - 9);
          g.restore();
        }
      } else if (c.kind === 'gate') {
        drawGateMark(g, x, y, Math.atan2(MAP_SCREEN_AXIS * (c.z - pz), MAP_SCREEN_AXIS * (c.x - px)));
      } else if (c.kind === 'station') {
        // MAPS-2: the station's type inside the minimap's hexagon, its services as pips beneath.
        const stEntity = this._read.resolveEntityById(state, c.id);
        const stHostile = !!(stEntity && this._host._isHostile && player && this._host._isHostile(stEntity, player.team, state))
          || /pirate|camp/.test(String(c.stationTypeId || ''));
        drawSurveyStation(g, x, y, c.stationTypeId, c.closed ? [] : this._read.stationServiceIds(state, c.stationId || c.id, model.sectorId),
          { hostile: stHostile });
      } else {
        // MAPS-2: live ships use the minimap's grammar — a hostile is drawn by its job (shape and
        // hue), traffic by its role, a friend hollow with a pip — with a short velocity tail.
        const ent = this._read.resolveEntityById(state, c.id);
        const role = classifyContactGlyph(ent || { type: 'ship', data: {} }, c.hostile);
        const friendly = !c.hostile && !!(ent && player && ent.team != null && ent.team === player.team);
        const stance = contactStanceFor({ hostile: c.hostile, friendly });
        const color = c.hostile ? (CONTACT_JOB_PALETTE[role] || TACTICAL_MAP_PALETTE.hostile)
          : friendly ? TACTICAL_MAP_PALETTE.friendly : TACTICAL_MAP_PALETTE.neutral;
        let heading = Number.isFinite(c.rot) ? c.rot : 0;
        if (c.vx != null) {
          const pvx = MAP_SCREEN_AXIS * (c.vx / 3) * localScale;
          const pvz = MAP_SCREEN_AXIS * (c.vz / 3) * localScale;
          const len = Math.hypot(pvx, pvz);
          if (len > 0.1) {
            heading = Math.atan2(c.vz, c.vx);
            const mult = len > 26 ? 26 / len : len < 8 ? 8 / len : 1;
            g.save();
            g.strokeStyle = color;
            g.globalAlpha = c.hostile ? 0.8 : 0.5;
            g.lineWidth = 1.4;
            g.lineCap = 'round';
            g.beginPath(); g.moveTo(x, y); g.lineTo(x + pvx * mult, y + pvz * mult); g.stroke();
            g.restore();
          }
        }
        // Screen heading of world heading h is atan2(AX·sin h, AX·cos h); the glyph's nose is −y.
        drawRoleGlyph(g, role, stance, x, y, Math.atan2(MAP_SCREEN_AXIS * Math.sin(heading), MAP_SCREEN_AXIS * Math.cos(heading)) + Math.PI / 2, {
          color, scale: 1.25, selected: !!(this._host._selectedTarget && this._host._selectedTarget.id === c.id),
          boss: c.hostile && !!ent && isBossContact(ent),
        });
      }
      if (foreignFade) g.restore();

      const selected = !!(this._host._selectedTarget && this._host._selectedTarget.id === c.id);
      if ((c.kind === 'station' || c.kind === 'gate' || selected || c.hostile || c.named)
        && (!foreignFade || selected)) {
        // A gate says where it goes.
        const gateTo = c.kind === 'gate' ? this._read.resolveEntityById(state, c.id)?.data?.gateTo : null;
        const context = c.statusLine || services || (gateTo ? 'to ' + (SECTOR_NAME_BY_ID.get(gateTo) || humanizeId(gateTo)) : '');
        labelCandidates.push(makeMapLabelCandidate(g, {
          id: `contact:${c.id}`,
          kind: c.kind,
          text: displayName,
          lines: context ? [displayName, context] : [displayName],
          x,
          y,
          anchorRadius: Math.max(contactMark.nameplatePx, c.kind === 'station' || c.kind === 'gate' ? 16 : 11),
          color: c.hostile ? INK.red : c.kind === 'station' || c.kind === 'gate' ? CHART_INK.lit(0.97) : CHART_INK.lit(0.9),
          hostile: c.hostile,
          named: c.named,
          selected,
        }));
      }
    }
    g.save();
    g.font = chartFont(650, 12, { stretch: 'normal' });
    g.textAlign = 'right'; g.textBaseline = 'bottom';
    for (const group of groupedMarks.values()) {
      if (!group.hostile || group.count <= 1) continue;
      g.fillStyle = CHART_INK.glass(0.92);
      g.fillRect(group.x - 38, group.y - 19, 26, 16);
      g.fillStyle = '#f39885';
      g.fillText(`×${group.count}`, group.x - 14, group.y - 5);
    }
    g.restore();

    // Player: the SAME fix mark used at SYSTEM and GALAXY scale, seated at the scope's centre with its
    // tag above it and, at this scale, the velocity line (a tapered line of bone light out of the
    // mark). The shared pass paints it.
    this._host._youScreen = {
      x: shipX, y: shipY, rot: player ? player.rot : 0, scale: 1.08,
      tag: { x: shipX, y: shipY - 18, align: 'center', baseline: 'bottom' },
      velocity: player && player.vel ? { x: player.vel.x, z: player.vel.z } : null,
    };

    // Empty-space reassurance (remembered marks do not count as company).
    const liveContacts = this._host._localLiveContacts;
    const rememberedContacts = model.contacts.length - liveContacts;
    const holdingCount = this._host._layers.holdings ? model.ownership.length : 0;
    if (liveContacts === 0 && holdingCount === 0 && model.bearings.length === 0) {
      g.save();
      g.fillStyle = CHART_INK.lit(0.86);
      g.font = chartFont(650, 13);
      setTracking(g, 0.12, 13);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('CLEAR SKIES — no local contacts', shipX, shipY + 34);
      if (rememberedContacts > 0) {
        g.fillStyle = CHART_INK.bone(0.7);
        g.font = chartFont(560, 12, { stretch: 'normal' });
        g.fillText(`${rememberedContacts} REMEMBERED ${pluralWord(rememberedContacts, 'FIX', 'FIXES')} FADING`, shipX, shipY + 52);
      }
      setTracking(g, 0, 12);
      g.restore();
    }

    // Player-owned bases remain labeled at local scale and can arm autopilot with a pointer action.
    if (this._host._layers.holdings) {
      for (const marker of model.ownership) {
        const x = sx(marker.x), y = sz(marker.z);
        if (offView(x, y)) {
          pushEdgeTick(x, y, marker.color, 'claim', {
            ...marker,
            kind: 'claim',
            entityId: marker.targetEntityId,
            sectorId: model.sectorId,
            detail: `Owned base · off-view · ${marker.statusLine}`,
          });
          continue;
        }
        const selected = !!(this._host._selectedTarget && this._host._selectedTarget.id === marker.id);
        this._host._clickTargets.push({
          ...marker,
          sx: x,
          sy: y,
          radiusPx: 22,
          kind: 'claim',
          entityId: marker.targetEntityId,
          sectorId: model.sectorId,
          detail: `Owned base · ${marker.statusLine}`,
        });
        drawBandRing(g, x, y, selected ? 13 : 11, { rgb: rgbTriplet(marker.color), band: 6, bandA: 0.22, edge: selected ? 2.5 : 1.8, edgeA: 1 });
        g.save();
        g.fillStyle = marker.color;
        g.font = FONT_MONO(700, 15);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(marker.glyph, x, y);
        g.restore();

        labelCandidates.push(makeMapLabelCandidate(g, {
          id: `claim:${marker.id || marker.claimId}`,
          kind: 'claim',
          text: marker.name,
          lines: [marker.name, marker.statusLine],
          x,
          y,
          anchorRadius: 14,
          color: marker.color,
          selected,
          named: true,
        }));
      }
    }

    // The goal: in the field it is a pin; off it, its tick on the field's border carries its words.
    let objectivePlacement = null;
    let missionFixPlacement = null;
    let missionFixScreen = null;
    if (missionFix) {
      let x = sx(missionFix.x), y = sz(missionFix.z);
      if (offView(x, y)) {
        const tick = edgeTickOnField(field, fieldCx, fieldCy, x, y, INK.ink0, 'waypoint', missionFix);
        edgeTicks.push(tick); x = tick.x; y = tick.y;
      } else {
        missionFixScreen = { x, y };
        this._host._clickTargets.push({ ...missionFix, sx: x, sy: y });
      }
      const recoveryName = missionFix.name.toUpperCase();
      const compact = makeMapLabelCandidate(g, { text: 'MISSION', lines: ['MISSION', recoveryName] });
      labelCandidates.push(makeMapLabelCandidate(g, {
        id: `objective:${missionFix.id}`, kind: 'objective', objective: true, selected: true,
        text: `MISSION · ${recoveryName}`, lines: [`MISSION · ${recoveryName}`],
        alts: [{ width: compact.width, height: compact.height, lines: compact.lines, nameLines: 2 }],
        x, y, anchorRadius: 16, color: INK.ink0,
      }));
    }
    let wpScreen = null;
    if (wpPos && (this._host._layers.route || this._host._layers.mission)) {
      let wx = sx(wpPos.x);
      let wy = sz(wpPos.z);
      if (offView(wx, wy)) {
        const tick = wpTick || edgeTickOnField(field, fieldCx, fieldCy, wx, wy, this._host._line ? INK.ink0 : INK.amberHot, 'waypoint', this._read.waypointClickTarget(wp, wpPos, wx, wy, state) || undefined);
        edgeTicks.push(tick);
        wx = tick.x; wy = tick.y;
      } else {
        wpScreen = { x: wx, y: wy };
        const target = this._read.waypointClickTarget(wp, wpPos, wx, wy, state);
        if (target) this._host._clickTargets.push(target);
      }
      const objectiveLabel = this._read.waypointMapLabel(wp);
      const wpDist = Math.hypot((Number(wpPos.x) || 0) - px, (Number(wpPos.z) || 0) - pz);
      const wpBrg = compassOctant((Number(wpPos.x) || 0) - px, (Number(wpPos.z) || 0) - pz);
      // Plain words (08_INTERFACE §8): what it is and how far — no "NAV WAYPOINT", no compass heading.
      const wpKindTag = wp && (wp.missionId || wp.onboarding || wp.markerKind === 'mission-objective')
        ? 'JOB'
        : wp && wp.kind === 'claim_defense' ? 'RAID ALERT' : '';
      void wpBrg;
      const wpSubLine = `${wpKindTag ? `${wpKindTag} · ` : ''}${formatDistanceWU(wpDist)} away`;
      labelCandidates.push(makeMapLabelCandidate(g, {
        id: 'objective:active-waypoint',
        kind: 'objective',
        objective: true,
        text: `GOAL · ${objectiveLabel.toUpperCase()}`,
        lines: [`GOAL · ${objectiveLabel.toUpperCase()}`, wpSubLine],
        x: wx,
        y: wy,
        anchorRadius: 16,
        color: INK.amberHot,
      }));
    }
    const localReserved = [{ x: shipX - 24, y: shipY - 32, width: 48, height: 50 }];
    if (wpScreen && this._host._layers.route) {
      const stub = waypointTetherReserveRect(shipX, shipY, wpScreen.x, wpScreen.y);
      if (stub) localReserved.push(stub);
    }
    this._host._edgeScalePxPerWU = localScale;
    const labelLayout = this._placeLabels(labelCandidates, w, h, { reserved: localReserved,
      recoveryLabelId: missionFix ? `objective:${missionFix.id}` : null });
    this._host._lastLabelLayout = labelLayout;
    const fixLabelId = missionFix ? `objective:${missionFix.id}` : null;
    for (const placement of labelLayout) {
      if (!placement.visible) continue;
      if (fixLabelId && placement.id === fixLabelId) missionFixPlacement = placement;
      else if (placement.objective) objectivePlacement = placement;
    }
    this._paintLabels(g, labelLayout, (pl) => (fixLabelId && pl.id === fixLabelId) || pl.objective);

    // Secondary mission points sit under the objective.
    if (this._host._layers.mission) {
      for (const point of this._read.missionMapGeometry(state, this._read.trackedMissionOf(state))) {
        const mx = sx(point.x), my = sz(point.z);
        if (offView(mx, my)) continue;
        drawMissionPoint(g, mx, my, point.kind, point.done);
      }
    }

    // The tracked objective owns the level's final paint and the strongest label reservation. (The
    // line being laid, the ship and the edge ruler are the shared pass's.)
    if (missionFixScreen) {
      drawWaypointPin(g, missionFixScreen.x, missionFixScreen.y, missionFix.name, w, missionFixPlacement, 'bone');
    } else if (missionFixPlacement) drawMapLabelBlock(g, missionFixPlacement);
    if (wpScreen && (this._host._layers.route || this._host._layers.mission)) {
      drawWaypointPin(g, wpScreen.x, wpScreen.y, this._read.waypointMapLabel(wp), w, objectivePlacement, this._host._line ? 'bone' : 'hand');
    } else if (objectivePlacement) {
      drawMapLabelBlock(g, objectivePlacement);
    }

    // Edge ticks: each is a live click target (inspect without panning).
    for (const tick of edgeTicks) {
      drawEdgeTick(g, tick.x, tick.y, tick.color, tick.shape, tick.angle);
      if (tick.target && tick.target.kind) {
        this._host._clickTargets.push({
          ...tick.target,
          sx: tick.x,
          sy: tick.y,
          radiusPx: 14,
          edgeTick: true,
        });
      }
    }
    g.restore();
    // The holder's hue wash is the chart view's terrain, painted in _draw
    // before this level — no second ground here.
  }

}
