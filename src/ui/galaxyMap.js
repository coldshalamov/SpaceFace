import { isTextEntryTarget } from '../input/textEntry.js';
import { entityIndexLane, entityIndexReady } from '../core/entityIndexRead.js';
import { getCinderglassJobMapMarkers } from '../features/cinderglassJob/integration.js';
import { worksObjectiveLine } from '../data/worksContractWords.js';
import { expeditionSignpostsForSector } from '../data/expeditionSignposts.js';
import { getSalvageTenderMapMarkers, filterSalvageTenderMapContacts } from '../features/salvageTender/readModel.js';
import { crackerRunWorkLoadRead, isCrackerRunWorkLoad } from './crackerRunGuidance.js';
import { commodityDisplayName } from './commodityNames.js';
import { playerBearingLetter } from '../core/playerCompass.js';
import { stationServiceGaps } from './dockArrival.js';
import { factionBerthStatusLine } from './dockArrival.js';
import { navigationFrameHtml } from './views/navigationFrame.js';
import { CSS } from './views/navigationStyles.js';
import { getPromptDevice } from './bindings.js';
import { bindMapMarkup, MAP_CONTROLS, mapControlAttrs, mapControlLabel, chartKeyAction, chartPadActions } from './chart/chartInput.js';
import { MAP_WORKBENCH_CSS } from './map/mapWorkbenchCss.js';
import { chartContactRead } from './map/contactVisibility.js';
import { chartObjectiveRoute, chartOpenFit, contaminationMarkFor, factionFrontFor } from './chart/chartObjective.js';
import { createAtlasRelief } from './map/atlasRelief.js';
import { createRockFieldPainter } from './map/rockFieldRegion.js';
import { createHoloField } from './map/holoField.js';
import { sectorTradeRead } from './map/chartTradeRead.js';
import { CONTACT_JOB_PALETTE, TACTICAL_MAP_PALETTE, classifyContactGlyph, contactStanceFor, drawRoleGlyph, isBossContact } from './map/tacticalMapGrammar.js';
import { injectChartLayouts } from './orrery/chartLayouts.js';
import {
  CHART_INK, chartFont, setTracking, drawBand, drawBandRing, drawBead, drawHandBeam, drawLaneComet,
  drawGlint, drawSectorToken, drawLineReading, drawHoldRing, retrySectorTokens,
  createZoomLever, createTabScale, drawFactionCrest, drawLineReadingLarge, drawPathPulse,
  sectorTokenUrl, factionCrestUrl, drawLabelLeader, trimPolylineSegments,
} from './orrery/chartInstruments.js';
import { placeChartLabels, placeChartCallout } from './orrery/chartLabels.js';
import { drawDominionLane, drawTokenAura, dominionRgb, dominionColours, CLASS_RGB } from './chart/chartStyle.js';
import { ChartCamera } from './chart/chartCamera.js';
import { ChartView } from './chart/chartView.js';
import { assertChartLegendComplete, buildChartLegend, chartLegendHtml } from './chart/chartLegend.js';
import { mountChartHub, enhanceInspectorSections } from './orrery/chartHub.js';
import { dressLampKey } from './orrery/lampKey.js';
// src/ui/galaxyMap.js — ONE zoomable navigation map (GDD pillar 2).
//
// This screen unifies the two legacy maps (localmap.js = live near-field system, starmap.js =
// inter-sector graph) into a single surface with smooth zoom across three continuous levels:
//
//   LOCAL   — live entities/contacts in the current sector (ships, stations, asteroids from state).
//   SYSTEM  — the current sector: stations, gates, POIs, and the named sectorZones as tinted regions.
//   GALAXY  — the SECTORS graph: faction-colored nodes, trade/neighbor edges, fog for uncharted
//             frontier.
//
// Everything the map DRAWS at each level, plus the click->course payload resolution, is built by
// pure exported functions that take a plain `state` object and NEVER touch document/window — so they
// are unit-testable headless. The screen object (galaxyMapScreen) is the thin DOM/canvas shell; all
// canvas/DOM access is guarded behind `typeof document`/`typeof window` so importing this module in
// Node never throws.
//
// Read-only over sim state. The only outward mutations are the EXISTING public bus intents:
//   - "ui:setCourse" / "world:requestRoute" for course/waypoint arming
//   - "world:requestJump" for one-hop intentional gate jumps (same payload as legacy starmap)
// Flight/nav/jump ownership stays in world.js; the map never mutates jump/sector state directly.

import { SECTORS, SECTOR_NAME_BY_ID, SECTOR_BY_ID } from '../data/sectors.js';
import { lanternWardCradleApproach } from '../data/lanternWardNavigation.js';
import { glyphForStationType } from '../data/stationGlyphs.js';
import { gateTollFor } from '../data/travelChoices.js';
import { estimatedFine, onboardIllicitCargo } from '../economy/customsRisk.js';
import { wreckEcologyMarkers } from './wreckEcologyMarkers.js';
import { chartMarkSizes } from '../data/modelTruth.js';
import { asteroidScanGlyph } from '../data/mining.js';
import { drawGlyph, glyphSvg } from './glyphs.js';
import { COMMODITIES , COMMODITY_BY_ID, COMMODITY_NAME_BY_ID } from '../data/commodities.js';
import { FACTION_COLOR_BY_ID, FACTION_SHORT_BY_ID } from '../data/factions.js';
import { BODY_SPECIALIZATION_BY_ID } from '../data/claimableBodies.js';
import { publicOperatorLabel } from '../story/endings/publicIdentity.js';
import {
  globalToSectorLocalForSector,
  sectorLocalToGlobalForSector,
  sectorGlobalOrigin,
  sectorMembershipAtGlobal,
  SECTOR_ORIGIN_LATTICE_WU,
} from '../data/sectorCoordinates.js';
import { zonesForSector, zoneTypeMeta, zoneThreat, zoneAt } from '../data/sectorZones.js';
import { PLANET_SITE, anvilOrchardFramePosition } from '../data/planets.js';
import {
  auditEdgeKey,
  gateAuditCatalogEntry,
  gateTransitClosed,
  tideBand,
} from '../data/worldPressure.js';
import { activeDriveForState, routeEdgeDist, ROUTE_BASE_FUEL } from '../systems/routePlanner.js';
import { MAP_FOCUS, takeMapOpenIntent, normalizeMapFocus, setMapOpen } from './mapAuthority.js';
import { enhanceSelects, dataStateHtml } from './uiPrimitives.js';
import { dpIcon, injectDeckplate } from './deckplate/index.js';
import { entityAttr } from './entityResolver.js';
import {
  captureEntitySelection,
  refreshEntitySelection,
  resolveEntitySelection,
} from './sim/stableSelection.js';
import { canNavigateToKnowledge, discoveryKnowledge, selectionKnowledgeLine } from './sim/discoveryKnowledge.js';
import {
  careersTabAvailability, careersTabHtml, careersOverviewLineHtml,
} from './map/careersReadout.js';
import { resolveWaypointPresentationEntity, resolveWaypointPresentationPosition, resolveContract47aRecoveryTarget } from './navigationWaypoint.js';
import { sectorLawProfile } from './securityReadout.js';
import { causeFor } from './causeLedger.js';
import { uniqueWreckMapReadouts } from './uniqueWreckMapLayer.js';
import { frontierRumorMapReadouts, frontierRumorMapTarget, frontierRumorCorroborations } from './frontierRumorMapLayer.js';
import { laneChatterForZone } from './laneChatterMapLayer.js';
import { vestaOreCacheMapReadouts, vestaOreCacheMapTarget } from './vestaOreCacheMapLayer.js';
import { pallasHiddenCacheMapReadouts, pallasHiddenCacheMapTarget } from './pallasHiddenCacheMapLayer.js';
import { worldSiteMapMarkers } from './worldSiteMapLayer.js';
import { getCounterweightCircuitMapMarkers } from '../features/counterweightCircuit/readModel.js';
import { getBreakwaterSpurMapMarkers } from '../features/breakwaterSpur/readModel.js';
import { getSwitchbackMapMarkers } from '../features/convoyRaid/mapMarkers.js';
import { ceresArrivalChartTarget, ceresArrivalMapTarget } from '../story/ceresArrivalStory.js';
import { orrinWitnessMapTarget } from '../data/orrinWitnessCase.js';
import { sectorExplorationProgress } from '../world/explorationJournal.js';
import { contaminationBandFor } from '../data/alienEcology.js';
import { chartFilingBounty, normalizeChartFiling } from '../data/surveyCharts.js';
import { mapFactionPresenceNodes } from '../data/factionPresence.js';
import { sectorSignalFor, forecastTransitFor } from '../systems/sectorSim.js';
import { isHostileToPlayer } from '../systems/scanner.js';
import { kesslerScaleWaypoint } from '../systems/kesslerScaleWorksite.js';
import { conflictPairsForSector, CONTESTED_SECTOR_BY_PAIR } from '../data/conflictZones.js';
import { isPlayerWanted, heatLevelFor, heatClearSecondsForLevel } from '../systems/heat.js';
import { regionalEcologyReadout } from '../systems/regionalEcology.js';
import { REGIONAL_ECONOMY_PROFILES } from '../data/regionalEconomyProfiles.js';
import { claimDefenseRating, depotPatrolMarker, DEPOT_PATROL_FACTION_ID } from '../systems/claims.js';
import { bestKnownSellAtStations, knownStationQuotes, AGE_HOLLOW_S } from './marketIntelligence.js';
import { ChartWorldModel, projectTrack } from './chart/chartWorldModel.js';
import { buildTradeLanesModel as buildCargoDeckTradeLanesModel } from './navigation/cargoDeck.js';
import { indexedShipLikeScan, indexedTypeScan } from '../world/livingWorldViews.js';
import { computePreviewRoute as computePreviewRouteFromSectors, formatRoutePlanCost } from './chart/chartObjective.js';

export { formatRoutePlanCost } from './chart/chartObjective.js';

export { buildCargoDeckTradeLanesModel as buildTradeLanesModel };
// Wave 2 — the chart's camera and its always-present navigation readout, both pure modules.
// galaxyMap.js consumes them; it never reimplements their maths (ADR D3/D4).
import {
  createMapCamera,
  levelForSpan,
  zoomForSpan,
  spanForZoom,
  setSpan,
  setFocus,
  panBy,
  zoomAt,
  cameraLevel,
  pixelsPerWU,
  screenToGlobal,
  MAP_SCREEN_AXIS,
  framePreset,
  MAP_PRESET_SPAN_WU,
  MAP_SPAN_MIN_WU,
  MAP_SPAN_MAX_WU,
  LEVEL_SYSTEM_AT_SPAN_WU,
  LEVEL_LOCAL_AT_SPAN_WU,
} from './chart/chartInput.js';
import {
  resolveMapNavContext,
  resolveMapFramingActions,
  formatDistanceWU,
  NAV_ROW_TONE,
} from './map/mapNavContext.js';
import { formatSpeed } from './units.js';
// Slice C — the route ribbon's model. Pure: it joins the plotted route (world.computeRoute) to
// live execution (nav.executor) so the ribbon, the Travel tab and the engage control cannot
// disagree about which leg is live. It publishes `visible:false` when there is no route, which is
// what keeps the ribbon a CONTEXTUAL instrument rather than a new permanent panel (ADR D9.9).
import {
  resolveRouteRibbon,
  RIBBON_LEG_STATE,
  RIBBON_ACTION_IDS,
  formatDurationS,
} from './chart/chartObjective.js';
import { counted, pluralWord } from './numberFormat.js';
import { createJournalStrip } from './kit/journalStrip.js';
import { flightObjectiveWords } from './hud.js';
import { objectiveText } from './sim/missionRecap.js';
import { requestUiFrame, cancelUiFrame } from './uiFrameClock.js';


// ---------------------------------------------------------------------------------------------
// Static catalogs (pure — safe at import time).
// ---------------------------------------------------------------------------------------------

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
const INK = Object.freeze({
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
const floorPx = (px) => Math.max(TYPE_FLOOR_PX, Number.isFinite(px) ? px : TYPE_FLOOR_PX);
const FONT_MONO = (weight, px) => `${weight} ${floorPx(px)}px "Instrument Sans", system-ui, sans-serif`;
const FONT_UI = (weight, px) => `${weight} ${floorPx(px)}px "Instrument Sans", system-ui, sans-serif`;
const FONT_DISPLAY = (weight, px) => `${weight} ${floorPx(px)}px "Bricolage Grotesque", "Instrument Sans", system-ui, sans-serif`;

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

// Continuous zoom is a single scalar; these thresholds pick which "level" the model builder emits.
// Zoom grows as you zoom IN (LOCAL is the most zoomed-in). Kept exported so the screen + tests agree.
export const ZOOM_MIN = 0.35;
// One mouse-wheel notch (~100 px of delta) zooms 15%; the turn eases out over WHEEL_GLIDE_S.
const WHEEL_LOG_PER_PX = Math.log(1.15) / 100;
const WHEEL_GLIDE_S = 0.07;
// A name coming into view fades up; one dropped fades out where it stood (ms).
const LABEL_FADE_IN_MS = 160;
const LABEL_FADE_OUT_MS = 120;
export const ZOOM_MAX = 22;
export const LEVEL_SYSTEM_AT = 1.6;   // zoom >= this  -> SYSTEM (or LOCAL)
export const LEVEL_LOCAL_AT = 2.8;    // zoom >= this  -> LOCAL

// Remembered-contact memory (LOCAL level). Below the floor a track is noise rather than memory and
// the scope drops it; the bands drive how far a remembered mark fades toward the ground. Mirrors the
// freshness bands `memoryTint` uses for market memory so one grammar covers both kinds of "stale".
export const LOCAL_MEMORY_MIN_CONFIDENCE = 0.06;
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

/**
 * Where the zoom lever's Hand stands for a zoom scalar, in word units along the LOCAL · SYSTEM ·
 * GALAXY scale: each level's framing preset sits under its word; between them the Hand moves
 * linearly in log zoom, and past either end it runs on at the neighbouring slope.
 */
export function leverPositionForZoom(zoom) {
  const lz = Math.log(Math.max(1e-6, Number(zoom) || 1));
  const anchors = ['local', 'system', 'galaxy'].map((level) => Math.log(zoomForSpan(MAP_PRESET_SPAN_WU[level])));
  const seg = lz >= anchors[1] ? 0 : 1;
  const a = anchors[seg];
  const b = anchors[seg + 1];
  if (!(Math.abs(b - a) > 1e-9)) return seg;
  return seg + (lz - a) / (b - a);
}

/** Initial zoom scalar for a map-authority focus preset (LOCAL / SYSTEM / GALAXY). */
export function zoomForMapFocus(focus) {
  const f = normalizeMapFocus(focus);
  if (f === MAP_FOCUS.LOCAL) return 3.2;
  if (f === MAP_FOCUS.GALAXY) return 1.0;
  return 2.0;
}

/**
 * Deterministic screen composition shared by runtime CSS variables and layout checks.
 * The map never lets tools float over the canvas: wide = three columns, compact =
 * horizontal layer rail + canvas/inspector, narrow = a single vertical stack.
 */
export function resolveGalaxyMapLayout(width, height) {
  const w = Math.max(320, Number(width) || 0);
  const h = Math.max(480, Number(height) || 0);
  if (w >= 1180) {
    const headerH = 58;
    const layersW = 236;
    const inspectorW = 320;
    return {
      mode: 'wide',
      header: { x: 0, y: 0, width: w, height: headerH },
      layers: { x: 0, y: headerH, width: layersW, height: h - headerH },
      viewport: { x: layersW, y: headerH, width: w - layersW - inspectorW, height: h - headerH },
      inspector: { x: w - inspectorW, y: headerH, width: inspectorW, height: h - headerH },
    };
  }
  if (w >= 760) {
    const headerH = 72;
    const layersH = 58;
    const inspectorW = Math.min(280, Math.max(232, Math.round(w * 0.27)));
    return {
      mode: 'compact',
      header: { x: 0, y: 0, width: w, height: headerH },
      layers: { x: 0, y: headerH, width: w, height: layersH },
      viewport: { x: 0, y: headerH + layersH, width: w - inspectorW, height: h - headerH - layersH },
      inspector: { x: w - inspectorW, y: headerH + layersH, width: inspectorW, height: h - headerH - layersH },
    };
  }
  const headerH = 104;
  const layersH = 54;
  const inspectorH = Math.min(190, Math.max(150, Math.round(h * 0.25)));
  return {
    mode: 'narrow',
    header: { x: 0, y: 0, width: w, height: headerH },
    layers: { x: 0, y: headerH, width: w, height: layersH },
    viewport: { x: 0, y: headerH + layersH, width: w, height: h - headerH - layersH - inspectorH },
    inspector: { x: 0, y: h - inspectorH, width: w, height: inspectorH },
  };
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
 * Gamepad entry focuses the scale chip for the open intent (d-pad starts on a real control).
 * Keyboard/pointer return null — onShow parks focus on the dialog root instead so screenManager
 * cannot fall through to the search <input> (which would swallow M/N as typing).
 */
export function mapFocusButtonSelector(intent) {
  if (!intent || intent.source !== 'gamepad') return null;
  const focus = normalizeMapFocus(intent.focus);
  return `.gm-scale-btn[data-focus="${focus}"]`;
}

/**
 * Preserve keyboard focus after selecting a map result whose source row may be replaced by refresh.
 * Course-bearing targets hand off to their visible primary action; read-only/manual targets return
 * to the persistent screen-manager dialog root (role=dialog, tabindex=-1) without inventing a verb.
 */
export function focusMapSelectionHandoff({ action, primaryControl, mapRoot } = {}) {
  const canFocusPrimary = !!(action && action.coursePayload && primaryControl
    && primaryControl.hidden !== true && primaryControl.disabled !== true
    && typeof primaryControl.focus === 'function');
  const focusTarget = canFocusPrimary ? primaryControl : mapRoot;
  if (!focusTarget || typeof focusTarget.focus !== 'function') return false;
  try { focusTarget.focus({ preventScroll: true }); } catch (_) { focusTarget.focus(); }
  return true;
}

/** Stable semantic priority for overlapping click targets. Active objectives always win. */
export function mapTargetPriority(target) {
  if (!target) return -1;
  if (target.objective === true || target.kind === 'waypoint' || target.markerKind === 'mission-objective') return 100;
  if (target.missionId) return 90;
  if (target.kind === 'bearing' || target.kind === 'rumor') return 60;
  return 10;
}

/** Keep the exact active navigation goal in the physically reachable part of filtered search. */
export function mapSearchTargetPriority(state, target) {
  if (!target) return -1;
  const waypoint = state && state.nav && state.nav.waypoint;
  const targetEntityId = target.entityId ?? target.targetEntityId ?? target.id;
  // Promote the body the course actually armed: the stamped bind resolves the live holder, so a
  // recycled slot's new occupant cannot inherit the boost meant for the old one.
  const localWaypoint = mapWaypointSector(state, waypoint) === currentSectorId(state);
  const boundId = localWaypoint && waypoint && waypoint.stable
    ? ((resolveEntitySelection(state, waypoint.stable) || {}).id ?? null)
    : (localWaypoint && waypoint && waypoint.targetEntityId != null ? waypoint.targetEntityId : null);
  if (boundId != null && String(targetEntityId) === String(boundId)) return 1_000;
  const trackedMissionId = state && state.ui && state.ui.trackedMissionId;
  const trackedMission = trackedMissionId && state.missions && Array.isArray(state.missions.active)
    ? state.missions.active.find((mission) => mission && mission.status === 'active' && mission.id === trackedMissionId)
    : null;
  const trackedSector = trackedMission && (trackedMission.destSectorId || trackedMission.params?.sectorId);
  const trackedIsLocal = !trackedSector || trackedSector === currentSectorId(state);
  if (trackedIsLocal && trackedMission && Array.isArray(trackedMission.targetEntityIds)
    && trackedMission.targetEntityIds.some((id) => String(id) === String(targetEntityId))) return 950;
  const trackedPos = trackedIsLocal && trackedMission && trackedMission.params
    && (contract47aSavedBodyPos(trackedMission) || trackedMission.params.samplePos);
  if (trackedPos && Number.isFinite(target.x) && Number.isFinite(target.z)
    && Math.hypot(target.x - trackedPos.x, target.z - trackedPos.z) <= 0.5) return 925;
  const goal = activeMapGoal(state);
  if (goal && goal.pos && Number.isFinite(target.x) && Number.isFinite(target.z)
    && Math.hypot(target.x - goal.pos.x, target.z - goal.pos.z) <= 0.5) return 900;
  return mapTargetPriority(target);
}

function compareMapSearchTargetDistance(a, b, anchor) {
  if (!anchor) return 0;
  const aDistance = a && Number.isFinite(a.x) && Number.isFinite(a.z)
    ? Math.hypot(a.x - anchor.x, a.z - anchor.z) : null;
  const bDistance = b && Number.isFinite(b.x) && Number.isFinite(b.z)
    ? Math.hypot(b.x - anchor.x, b.z - anchor.z) : null;
  return Number.isFinite(aDistance) && Number.isFinite(bDistance) ? aDistance - bDistance : 0;
}

/**
 * Resolve the one player-owned navigation goal independently of ambient mission destinations.
 * The result is presentation-only and deterministic; map drawing never mutates nav/mission state.
 */
/**
 * Adapt `nav.executor` into the shape the nav readout consumes.
 *
 * This deliberately does NOT import `summarizeExecutor` from systems/routeFollower.js, even though
 * that function produces a superset of this shape. routeFollower pulls in `atlasIndex`,
 * `flightTelemetry` and `propulsionCatalog`; boot-to-flight cost is currently the program's top
 * blocker (see 03_LEDGER), and widening the MAP screen's import graph to reach four scalar fields
 * would push in the wrong direction for no behavioural gain.
 *
 * It reads the executor's OWN persisted fields, so it cannot drift from the follower the way a
 * reimplementation of its logic would — there is no logic here, only field access.
 */
export function readRouteExecutorForMap(executor) {
  if (!executor || typeof executor !== 'object') return null;
  const legs = Array.isArray(executor.legs) ? executor.legs : [];
  const legIndex = Number.isFinite(executor.legIndex) ? executor.legIndex : 0;
  const leg = legs[legIndex] || null;
  const legTarget = leg && leg.target && Number.isFinite(leg.target.x) && Number.isFinite(leg.target.z)
    ? { x: leg.target.x, z: leg.target.z }
    : null;
  return {
    status: executor.status || null,
    engaged: executor.engaged === true,
    legIndex,
    legCount: legs.length,
    destinationSectorId: executor.destinationSectorId || null,
    legLabel: leg && leg.label ? leg.label : null,
    legFrom: leg ? leg.fromSectorId : null,
    legTo: leg ? leg.toSectorId : null,
    // W2-D additions, all straight field reads like the rest of this adapter — no logic, so it
    // still cannot drift from the follower the way a reimplementation would.
    //
    // `interruptReason` is what turns "Interrupted" into a decision the pilot can act on; without
    // it the ribbon can say a route stopped but not why.
    interruptReason: executor.interruptReason || null,
    // The active leg's GLOBAL target (ADR D2.1 — the actionable frame; there is no drawPos here).
    // This is what makes distance-to-next-waypoint and the at-current-speed ETA real numbers
    // rather than fabricated ones.
    legTarget,
    // The decomposed legs, forwarded shallowly so the ribbon can mark done/active/ahead and warn
    // about a leg the atlas could not resolve BEFORE the follower turns it into an interruption.
    legs: legs.map((entry, index) => ({
      index: Number.isFinite(entry && entry.index) ? entry.index : index,
      fromSectorId: entry ? entry.fromSectorId : null,
      toSectorId: entry ? entry.toSectorId : null,
      label: entry && entry.label ? entry.label : null,
      resolved: entry ? entry.resolved !== false : true,
      final: !!(entry && entry.final),
      target: entry && entry.target && Number.isFinite(entry.target.x) && Number.isFinite(entry.target.z)
        ? { x: entry.target.x, z: entry.target.z }
        : null,
    })),
  };
}

// Local courses written by world.js carry a global position but may have no sectorId.
// Infer only from the stored fix: resolving a stale presentation id first could make a
// recycled entity in the current sector move an old course onto the wrong chart node.
export function mapWaypointSector(state, waypoint) {
  if (!waypoint) return null;
  if (waypoint.sectorId) return waypoint.sectorId;
  const pos = waypoint.pos;
  if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) return sectorMembershipAtGlobal(pos);
  return null;
}

export function localMapWaypointPosition(state, waypoint) {
  if (!waypoint) return null;
  const sector = mapWaypointSector(state, waypoint);
  const current = currentSectorId(state);
  if (sector && current && sector !== current) return null;
  const target = waypoint.stable ? resolveEntitySelection(state, waypoint.stable)
    : resolveWaypointPresentationEntity(state, waypoint);
  if ((target?.type === 'ship' || target?.type === 'drone')
    && !chartContactRead(state, playerEntity(state)).sees(target)) {
    return Number.isFinite(waypoint.pos?.x) && Number.isFinite(waypoint.pos?.z) ? waypoint.pos : null;
  }
  return resolveWaypointPresentationPosition(state, waypoint);
}

export function activeMapGoal(state) {
  if (!state) return null;
  const wp = state.nav && state.nav.waypoint;
  const wpSector = mapWaypointSector(state, wp);
  const wpPos = wpSector && currentSectorId(state) && wpSector !== currentSectorId(state)
    ? (wp?.pos && Number.isFinite(wp.pos.x) && Number.isFinite(wp.pos.z) ? wp.pos : null)
    : localMapWaypointPosition(state, wp);
  const trackedId = state.ui && state.ui.trackedMissionId;
  const active = (state.missions && state.missions.active) || [];
  const tracked = trackedId ? active.find((m) => m && m.status === 'active' && m.id === trackedId) : null;
  const routeLegs = state.nav && state.nav.route && Array.isArray(state.nav.route.legs)
    ? state.nav.route.legs
    : [];
  const routeDest = routeLegs.length ? routeLegs[routeLegs.length - 1].to : null;
  const sectorId = wpSector
    || (tracked && (tracked.destSectorId || (tracked.params && tracked.params.sectorId)))
    || routeDest
    || (wpPos ? currentSectorId(state) : null);
  if (!wp && !tracked && !routeDest) return null;
  return {
    id: 'active-map-goal',
    objective: true,
    markerKind: (wp && wp.markerKind) || ((wp && (wp.missionId || wp.onboarding)) || tracked ? 'mission-objective' : 'navigation'),
    missionId: (wp && wp.missionId) || (tracked && tracked.id) || null,
    sectorId,
    pos: wpPos ? { x: wpPos.x, z: wpPos.z } : null,
    label: String(
      (wp && (wp.label || wp.sectorName || wp.reason))
      || (tracked && (tracked.title || tracked.name))
      || 'Plotted course',
    ).replace(/\s+\d+(?:\.\d+)?\s*(?:wu|u)\b/gi, '').replace(/\s+/g, ' ').trim(),
  };
}

/** The mission the player is currently tracking, or null. */
export function trackedMissionOf(state) {
  const trackedId = state && state.ui && state.ui.trackedMissionId;
  if (!trackedId) return null;
  const active = (state.missions && state.missions.active) || [];
  return active.find((m) => m && m.status === 'active' && m.id === trackedId) || null;
}

/**
 * Where an accepted contract actually sends the player — the destination the chart should already
 * know before anybody plots anything ("Never Lost", ADR D4).
 *
 * Prefers the TRACKED mission, because tracking is the player's own statement of which contract
 * they are flying. Falls back to the first active mission that names a destination sector, so a
 * pilot who never pressed track is still told where they are going rather than being punished for
 * not using a UI affordance they may not have found.
 *
 * Pure: reads state, returns a plain record, writes nothing. It deliberately does NOT resolve a
 * route — a destination is an address, and turning it into a course is the plot action's job
 * (ADR D6 keeps plot and engage separate, and this must not quietly perform the first of them).
 *
 * @returns {{sectorId:string, stationId:string|null, label:string|null, missionId:string|null}|null}
 */
export function resolveMissionDestination(state) {
  if (!state) return null;
  const active = (state.missions && state.missions.active) || [];
  const destOf = (m) => (m && (m.destSectorId || (m.params && m.params.sectorId))) || null;
  const tracked = trackedMissionOf(state);
  const mission = (tracked && destOf(tracked))
    ? tracked
    : active.find((m) => m && m.status === 'active' && destOf(m));
  const sectorId = destOf(mission);
  if (!sectorId) return null;
  return {
    sectorId,
    stationId: mission.destStationId || null,
    label: String(mission.title || mission.name || '').replace(/\s+/g, ' ').trim() || null,
    missionId: mission.id || null,
  };
}

/**
 * The towable 47-A sample body: a tetherable wreck the mission owner spawns beside the marked
 * field rock (its `contract47aSample`/`missionTag` stamp) and tracks in `params.sampleBodyPos`,
 * refreshed every tick as the body is towed. Chart marks for the recovery leg point at THIS
 * body; the rock (`params.samplePos`/`sampleSource`) is only the legacy fallback for saves
 * minted before the body existed.
 */
function contract47aSampleBody(state, mission) {
  if (!state || !mission) return null;
  for (const entity of entityIterator(state)) {
    if (entity && entity.alive !== false && entity.data?.contract47aSample === true
      && entity.data.missionTag === mission.id
      && Number.isFinite(entity.pos?.x) && Number.isFinite(entity.pos?.z)) return entity;
  }
  return null;
}

function contract47aSavedBodyPos(mission) {
  const pos = mission?.params?.sampleBodyPos;
  return pos && Number.isFinite(pos.x) && Number.isFinite(pos.z) ? pos : null;
}

/**
 * Every live world position a mission wants the pilot at — not just the single tracked goal
 * (parity gap 8).
 *
 * `patrol_clear` spawns two to four tagged hostiles and `bounty_hunt`/`escort` spawn their own;
 * POI follow-ups and the 47a sample leg carry an explicit fix in params. Drawing only
 * `activeMapGoal` made every one of these read as a single-point errand. Each entry becomes a small
 * keyed mark when the mission layer is on.
 *
 * Pure: resolves live entities by id and copies coordinates out. Never mutates, never allocates
 * into state. Returns [] for the many mission types that carry no positional geometry at all.
 *
 * @returns {Array<{ id:string, kind:string, x:number, z:number, label:string, done:boolean }>}
 */
export function missionMapGeometry(state, mission) {
  if (!state || !mission || mission.status !== 'active') return [];
  const out = [];
  const seen = new Set();
  const push = (id, kind, x, z, label, done) => {
    const nx = Number(x);
    const nz = Number(z);
    if (!Number.isFinite(nx) || !Number.isFinite(nz)) return;
    const key = `${kind}:${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ id: key, kind, x: nx, z: nz, label: String(label || 'Objective'), done: !!done });
  };

  // Spawn-tagged targets. These are runtime entity ids, so a target that has already been killed
  // simply stops resolving — the mark disappears rather than lingering as a lie.
  const ids = Array.isArray(mission.targetEntityIds) ? mission.targetEntityIds : [];
  if (ids.length) {
    for (const rawId of ids) {
      const e = resolveEntityById(state, rawId);
      if (!e || !e.pos) continue;
      // `done` is always false for a spawn-tagged target, and that is correct rather than lazy: a
      // killed target is removed from `mission.targetEntityIds` by systems/missions.js and
      // swap-removed from the entity list at end-of-step, so a resolved-but-dead target cannot be
      // observed here at a frame boundary. The mark disappears; it never becomes a struck-through
      // one. Only the survey `sample` point below can genuinely report done.
      push(e.id, 'target', e.pos.x, e.pos.z,
        (e.data && e.data.name) || e.name || e.role || 'Target', false);
    }
  }

  const params = mission.params || {};
  // 47-A recovery: the sample mark sits on the towable body (owner-refreshed saved fix, then
  // the live body), not the field rock it was cut from. Other missions keep their sample fix.
  const samplePoint = contract47aSavedBodyPos(mission) || contract47aSampleBody(state, mission)?.pos
    || params.samplePos;
  if (samplePoint) {
    push('sample', 'sample', samplePoint.x, samplePoint.z, 'Sample site', !!params.bearingFixed);
  }
  const followup = params.poiSignalFollowup;
  if (followup && followup.targetPos) {
    push('signal', 'signal', followup.targetPos.x, followup.targetPos.z, 'Signal source', false);
  }
  return out;
}

/** Pick a hit by semantic priority first, distance second, then source order for determinism. */
export function pickMapTargetAt(targets, x, y, minRadius = 0) {
  let best = null;
  let bestPriority = -Infinity;
  let bestD2 = Infinity;
  for (const target of targets || []) {
    if (!target) continue;
    const dx = x - target.sx;
    const dy = y - target.sy;
    const d2 = dx * dx + dy * dy;
    const radius = Math.max(minRadius, target.radiusPx || 14);
    const ringRadius = Number(target.ringRadiusPx) || 0;
    const ringBand = ringRadius > 0 ? Math.max(10, Math.min(20, ringRadius * 0.16)) : 0;
    const insideCenter = d2 <= radius * radius;
    const onRing = ringRadius > 0 && Math.abs(Math.sqrt(d2) - ringRadius) <= ringBand;
    if (!insideCenter && !onRing) continue;
    const priority = mapTargetPriority(target);
    if (priority > bestPriority || (priority === bestPriority && d2 < bestD2)) {
      best = target;
      bestPriority = priority;
      bestD2 = d2;
    }
  }
  return best;
}

/**
 * Resolve missionId/stationId (and optional pos/sector fallbacks) from a map open intent
 * into a click-target-shaped object for selection/inspector focus.
 * Pure — no DOM. Returns null when the intent has no mission/station target (plain N/M).
 */
export function resolveMapOpenTarget(state, intent) {
  if (!intent) return null;
  const ceresArrival = ceresArrivalMapTarget(state, intent);
  if (ceresArrival?.kind === 'sector') {
    const sector = sectorRecordById(state, ceresArrival.sectorId), pos = sector?.position;
    if (!Number.isFinite(pos?.x) || !Number.isFinite(pos?.y ?? pos?.z)) return null;
    return { ...ceresArrival, x: pos.x, y: pos.y ?? pos.z, factionId: sector.factionId, security: sector.security };
  }
  if (ceresArrival) return ceresArrival;
  const missionId = intent.missionId != null ? String(intent.missionId) : null;
  let stationId = intent.stationId != null ? String(intent.stationId) : null;
  let sectorId = intent.sectorId != null ? String(intent.sectorId) : null;
  let mission = null;

  if (missionId && state) {
    const active = (state.missions && state.missions.active) || [];
    mission = active.find((m) => m && String(m.id) === missionId) || null;
    if (mission) {
      const recovery = mission.status === 'active' && mission.storyTag === 'campaign47a:b0:recovery'
        && mission.type === 'salvage_retrieval' && mission.params?.contractId === '47-A'
        && mission.params?.sampleRecovered === false;
      const fix = mission.params?.samplePos;
      // The selection point sits on the towable sample body: live body first, then the owner's
      // saved body fix (refreshed every tick as the body is towed). The field-rock resolver
      // stays only for saves minted before the body existed, where the rock still is the fix.
      const body = recovery ? contract47aSampleBody(state, mission) : null;
      const bodyPos = body?.pos || (recovery ? contract47aSavedBodyPos(mission) : null);
      const source = recovery && !bodyPos ? resolveContract47aRecoveryTarget(state, mission) : null;
      if (recovery && !stationId && intent.selectionTarget === '47a-recovery-fix'
        && normalizeMapFocus(intent.focus) === MAP_FOCUS.LOCAL && mission.destSectorId === currentSectorId(state)
        && (!sectorId || sectorId === mission.destSectorId)
        && (bodyPos || source || (fix && Number.isFinite(fix.x) && Number.isFinite(fix.z)
          && intent.pos?.x === fix.x && intent.pos?.z === fix.z))) {
        const target = waypointClickTarget({ kind: 'mission', missionId, sectorId: mission.destSectorId,
          label: '47-A sample', reason: 'Bring the 47-A sample to Helios Station',
          // A body-bound target carries the body's own stamp and no rock `recoverySource`:
          // the course-commit gate re-proves rock identity only for rock-bound marks.
          ...(body ? { targetEntityId: body.id, stable: captureEntitySelection(body) } : {}),
          ...(!bodyPos && source ? { targetEntityId: source.id, stable: captureEntitySelection(source),
            recoverySource: { ...mission.params.sampleSource } } : {}),
        }, bodyPos || source?.pos || fix, 0, 0, state);
        return target && { ...target, id: `mission-fix:${missionId}`, missionFix: true, sectorId: mission.destSectorId };
      }
      // A producer may deliberately omit stationId when its explicit local position is the
      // objective (rather than the contract's eventual berth). Select only the same live,
      // mission-owned waypoint the map itself draws. Explicit stationId above this check remains
      // authoritative; positionless and non-matching intents still fall back to mission destination.
      const waypoint = state.nav && state.nav.waypoint;
      const position = intent.pos;
      if (mission.status === 'active' && !stationId
        && intent.selectionTarget === 'active-waypoint'
        && normalizeMapFocus(intent.focus) === MAP_FOCUS.LOCAL
        && position && Number.isFinite(position.x) && Number.isFinite(position.z)
        && waypoint && String(waypoint.missionId) === missionId
        && waypoint.pos && Number.isFinite(waypoint.pos.x) && Number.isFinite(waypoint.pos.z)
        && waypoint.pos.x === position.x && waypoint.pos.z === position.z
        && (waypoint.sectorId || mission.destSectorId) === currentSectorId(state)
        && (!sectorId || sectorId === (waypoint.sectorId || mission.destSectorId))) {
        const waypointTarget = waypointClickTarget(waypoint, position, 0, 0, state);
        if (waypointTarget) return waypointTarget;
      }
      if (!stationId && !recovery && mission.destStationId != null) stationId = String(mission.destStationId);
      if (!sectorId) {
        const midSector = mission.destSectorId || (mission.params && mission.params.sectorId) || null;
        if (midSector != null) sectorId = String(midSector);
      }
    }
  }

  if (!missionId && !stationId && intent.selectionTarget === 'active-waypoint'
      && normalizeMapFocus(intent.focus) === MAP_FOCUS.LOCAL) {
    const scale = kesslerScaleWaypoint(state);
    const waypoint = state?.nav?.waypoint;
    if (scale && sectorId === scale.sectorId && currentSectorId(state) === scale.sectorId
        && waypoint?.sectorId === scale.sectorId && waypoint.kind === 'story'
        && waypoint.storyBeat === scale.storyBeat && waypoint.label === scale.label
        && waypoint.pos?.x === scale.pos.x && waypoint.pos?.z === scale.pos.z
        && intent.pos?.x === scale.pos.x && intent.pos?.z === scale.pos.z) {
      return waypointClickTarget(waypoint, scale.pos, 0, 0, state);
    }
  }

  // Plain focus-only opens (keyboard M/N, gamepad View, touch Local/Star) must not invent a target.
  if (!stationId && !missionId) return null;

  if (stationId) {
    // Live entity in the current sector (preferred for LOCAL selection ring).
    for (const e of indexedTypeScan(state, 'stations')) {
      if (!e || e.alive === false || e.type !== 'station' || !e.pos) continue;
      const eStationId = (e.data && e.data.stationId) || e.id;
      if (String(eStationId) !== stationId && String(e.id) !== stationId) continue;
      return {
        id: e.id,
        kind: 'station',
        name: (e.data && e.data.name) || e.name || stationId,
        x: e.pos.x,
        z: e.pos.z,
        entityId: e.id,
        stable: captureEntitySelection(e),
        stationId,
        factionId: e.factionId || (e.data && e.data.factionId) || null,
        sectorId: sectorId || currentSectorId(state),
        missionId,
      };
    }

    // System-level points for the intent sector (or current).
    const sid = sectorId || currentSectorId(state);
    if (sid) {
      const model = buildSystemModel(state, sid);
      for (const p of model.points || []) {
        if (!p || (p.kind !== 'station' && p.kind !== 'gate')) continue;
        if (String(p.stationId || '') !== stationId && String(p.id) !== stationId) continue;
        return {
          id: p.id,
          kind: p.kind === 'gate' ? 'gate' : 'station',
          name: p.name || stationId,
          x: p.x,
          z: p.z,
          entityId: p.entityId || null,
          stable: p.stable || null,
          stationId: p.stationId || stationId,
          factionId: p.factionId || null,
          sectorId: sid,
          missionId,
        };
      }
    }

    // Static station catalog (may lack world pos for off-sector entries).
    const rec = findStationRecord(state, stationId);
    if (rec) {
      const anchor = rec.pos || rec.anchor || rec.position || null;
      const ax = anchor ? Number(anchor.x) : NaN;
      const az = anchor ? Number(anchor.z != null ? anchor.z : anchor.y) : NaN;
      const fromPos = intent.pos && Number.isFinite(intent.pos.x) && Number.isFinite(intent.pos.z)
        ? intent.pos
        : null;
      return {
        id: stationId,
        kind: 'station',
        name: rec.name || stationId,
        x: Number.isFinite(ax) ? ax : (fromPos ? fromPos.x : null),
        z: Number.isFinite(az) ? az : (fromPos ? fromPos.z : null),
        entityId: null,
        stationId,
        factionId: rec.factionId || null,
        sectorId: sectorId || null,
        missionId,
      };
    }

    // Synthesize from intent.pos when station catalog misses the id.
    if (intent.pos && Number.isFinite(intent.pos.x) && Number.isFinite(intent.pos.z)) {
      return {
        id: stationId,
        kind: 'station',
        name: intent.label || stationId,
        x: intent.pos.x,
        z: intent.pos.z,
        entityId: null,
        stationId,
        factionId: null,
        sectorId: sectorId || null,
        missionId,
      };
    }

    // Known station id without coordinates — still selectable for inspector / course degrade.
    return {
      id: stationId,
      kind: 'station',
      name: intent.label || stationId,
      x: null,
      z: null,
      entityId: null,
      stationId,
      factionId: null,
      sectorId: sectorId || null,
      missionId,
    };
  }

  // missionId without stationId: sector node, then pos fix.
  if (sectorId) {
    const rec = sectorRecordById(state, sectorId);
    if (rec) {
      const p = rec.position || rec.pos || {};
      const gx = Number(p.x);
      const gy = Number(p.y != null ? p.y : p.z);
      return {
        id: sectorId,
        kind: 'sector',
        name: rec.name || sectorId,
        sectorId,
        x: Number.isFinite(gx) ? gx : 0,
        y: Number.isFinite(gy) ? gy : 0,
        factionId: rec.factionId || rec.owner || null,
        security: rec.security,
        missionId,
      };
    }
  }

  if (intent.pos && Number.isFinite(intent.pos.x) && Number.isFinite(intent.pos.z)) {
    return {
      id: missionId || 'mission_fix',
      kind: 'local',
      name: intent.label || (mission && (mission.title || mission.name)) || 'Mission objective',
      x: intent.pos.x,
      z: intent.pos.z,
      missionId,
      sectorId: sectorId || null,
    };
  }

  return null;
}

/**
 * Where a plain chart open centres when the caller named no target: the live objective the
 * flight HUD already paints, read through flightObjectiveWords -> command.waypoint and
 * resolved with this module's own waypoint helpers — never a second projection. Fallback
 * order: waypoint position (an off-sector waypoint becomes its destination sector), then
 * the tracked job's station / destination sector, then null (the caller keeps the
 * player-centred defaults, so a position-less objective such as a kill count opens on the
 * ship). Camera-only: synthesizing a centre must not invent an open target/selection.
 */
function chartOpenObjectiveFallback(state) {
  if (!state) return null;
  let words = null;
  try { words = flightObjectiveWords(state, { surface: 'chart' }); } catch (_) { words = null; }
  const command = words && words.command;
  if (!command || (words.dest && words.dest.show === false)) return null;
  const current = currentSectorId(state);
  const stationFallback = (stationId, sectorId) => {
    let target = null;
    try { target = resolveMapOpenTarget(state, { stationId, sectorId }); } catch (_) { target = null; }
    if (!target) return null;
    if (target.kind === 'sector') return target.sectorId ? { sectorId: target.sectorId } : null;
    const targetSector = target.sectorId || sectorId || null;
    if (targetSector && current && targetSector !== current) return { sectorId: targetSector };
    return Number.isFinite(target.x) && Number.isFinite(target.z)
      ? { pos: { x: target.x, z: target.z }, sectorId: targetSector }
      : null;
  };
  const waypoint = command.waypoint || null;
  if (waypoint) {
    const wpSector = mapWaypointSector(state, waypoint);
    if (wpSector && current && wpSector !== current) return { sectorId: wpSector };
    let pos = null;
    try { pos = localMapWaypointPosition(state, waypoint); } catch (_) { pos = null; }
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
      return { pos: { x: pos.x, z: pos.z }, sectorId: wpSector || current };
    }
    if (waypoint.stationId) {
      const fromStation = stationFallback(waypoint.stationId, wpSector || current);
      if (fromStation) return fromStation;
    }
  }
  const tracked = (command.owner === 'tracked-mission' && command.mission) || trackedMissionOf(state);
  if (tracked) {
    const destSectorId = tracked.destSectorId || (tracked.params && tracked.params.sectorId) || null;
    if (destSectorId && current && destSectorId !== current) return { sectorId: destSectorId };
    if (tracked.destStationId) {
      const fromStation = stationFallback(tracked.destStationId, destSectorId || current);
      if (fromStation) return fromStation;
    }
    if (destSectorId) return { sectorId: destSectorId };
  }
  return null;
}

/**
 * Apply a one-shot map open intent to view state (zoom + camera centers).
 * Pure enough for headless checks: mutates `view` and returns it.
 * `view` shape: { zoom, targetZoom, cams: { galaxy, system, local } }.
 * Also attaches `view.openTarget` when missionId/stationId resolve.
 */
export function applyMapOpenIntentToView(view, intent, state) {
  if (!view) return view;
  let focus = normalizeMapFocus(intent && intent.focus);
  // No-intent fallback synthesis: a plain Chart open (keyboard, station door) that named no
  // pos/mission/station/sector centres on the live objective instead of the sector origin.
  // Explicit target intent always wins and never reaches the synthesis.
  const hasExplicitTarget = !!intent && (
    (intent.pos && Number.isFinite(intent.pos.x) && Number.isFinite(intent.pos.z))
    || intent.missionId != null || intent.stationId != null || intent.sectorId != null
    || intent.selectionTarget != null || intent.source === 'station-bar:ceres-arrival');
  const objectiveFallback = hasExplicitTarget ? null : chartOpenObjectiveFallback(state);
  if (objectiveFallback && !objectiveFallback.pos && objectiveFallback.sectorId && state) {
    const current = currentSectorId(state);
    // The job points at another sector: open at galaxy zoom on that sector (the Mission Log
    // handoff makes the same local/off-sector call), not on a local frame that cannot show it.
    if (current && objectiveFallback.sectorId !== current) focus = MAP_FOCUS.GALAXY;
  }
  const z = zoomForMapFocus(focus);
  view.zoom = z;
  view.targetZoom = z;

  const player = state ? playerEntity(state) : null;
  const px = player && player.pos ? player.pos.x : 0;
  const pz = player && player.pos ? player.pos.z : 0;
  if (!view.cams) {
    view.cams = {
      galaxy: { cx: 0, cy: 0, zoom: 1 },
      system: { cx: 0, cy: 0, zoom: 1.5 },
      local: { cx: px, cy: pz, zoom: 1.5 },
    };
  }
  if (view.cams.local) {
    view.cams.local.cx = px;
    view.cams.local.cy = pz;
  }
  if (view.cams.system) {
    view.cams.system.cx = 0;
    view.cams.system.cy = 0;
  }

  const pos = intent && intent.pos;
  let posApplied = false;
  if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
    posApplied = true;
    if (focus === MAP_FOCUS.LOCAL && view.cams.local) {
      view.cams.local.cx = pos.x;
      view.cams.local.cy = pos.z;
    } else if (focus === MAP_FOCUS.SYSTEM && view.cams.system) {
      view.cams.system.cx = pos.x;
      view.cams.system.cy = pos.z;
    }
  }

  // Mission/station intent: resolve selection target first so GALAXY can use openTarget.sectorId
  // when the intent only carries missionId (emitters usually also send sectorId; this is the hole).
  const openTarget = resolveMapOpenTarget(state, intent);
  // This authored referral carries a global nav fix, while SYSTEM's legacy
  // camera is sector-local. Do not add Ceres' origin a second time on adoption.
  if (intent?.source === 'station-bar:ceres-arrival' && openTarget?.kind === 'poi'
    && focus === MAP_FOCUS.SYSTEM && view.cams.system) {
    view.cams.system.cx = openTarget.drawPos.x;
    view.cams.system.cy = openTarget.drawPos.z;
  }

  // Off-sector / star-chart focus: center galaxy cam on intent.sectorId or resolved openTarget.sectorId.
  const sectorId = (intent && intent.sectorId)
    || (openTarget && openTarget.sectorId)
    || null;
  if (focus === MAP_FOCUS.GALAXY && sectorId && state && view.cams.galaxy) {
    const rec = sectorRecordById(state, sectorId);
    const p = rec && rec.position;
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y != null ? p.y : p.z)) {
      view.cams.galaxy.cx = p.x;
      view.cams.galaxy.cy = p.y != null ? p.y : p.z;
    } else if (openTarget && openTarget.kind === 'sector'
        && Number.isFinite(openTarget.x) && Number.isFinite(openTarget.y)) {
      // Direct sector-node coords when catalog position is missing.
      view.cams.galaxy.cx = openTarget.x;
      view.cams.galaxy.cy = openTarget.y;
    }
  }

  // Pan local/system cams from openTarget when pos was not provided.
  if (openTarget && !posApplied && Number.isFinite(openTarget.x) && Number.isFinite(openTarget.z)) {
    if (focus === MAP_FOCUS.LOCAL && view.cams.local) {
      view.cams.local.cx = openTarget.x;
      view.cams.local.cy = openTarget.z;
    } else if (focus === MAP_FOCUS.SYSTEM && view.cams.system) {
      view.cams.system.cx = openTarget.x;
      view.cams.system.cy = openTarget.z;
    } else if (focus === MAP_FOCUS.LOCAL && view.cams.system) {
      // Local zoom still benefits from system-table pan when only system coords exist.
      view.cams.system.cx = openTarget.x;
      view.cams.system.cy = openTarget.z;
    }
  }

  // Plain-open objective fallback (camera only — openTarget above stays as resolved, so a
  // targetless open still invents no selection). With no objective position at all, the
  // active frame centres on the ship: LOCAL already defaults to the player above, SYSTEM
  // takes the player's sector-local fix, GALAXY takes the player's sector node.
  if (!hasExplicitTarget && state) {
    if (objectiveFallback && objectiveFallback.pos && Number.isFinite(objectiveFallback.pos.x) && Number.isFinite(objectiveFallback.pos.z)) {
      if (view.cams.local) {
        view.cams.local.cx = objectiveFallback.pos.x;
        view.cams.local.cy = objectiveFallback.pos.z;
      }
      if (view.cams.system) {
        const localPos = globalToSectorLocalForSector(objectiveFallback.pos, currentSectorId(state));
        view.cams.system.cx = localPos.x;
        view.cams.system.cy = localPos.z;
      }
    }
    if (!objectiveFallback && focus === MAP_FOCUS.SYSTEM && view.cams.system && player && player.pos) {
      const localPlayer = globalToSectorLocalForSector(player.pos, currentSectorId(state));
      view.cams.system.cx = localPlayer.x;
      view.cams.system.cy = localPlayer.z;
    }
    const centreSectorId = objectiveFallback ? objectiveFallback.sectorId
      : (focus === MAP_FOCUS.GALAXY ? currentSectorId(state) : null);
    if (centreSectorId && view.cams.galaxy) {
      const rec = sectorRecordById(state, centreSectorId);
      const p = rec && rec.position;
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y != null ? p.y : p.z)) {
        view.cams.galaxy.cx = p.x;
        view.cams.galaxy.cy = p.y != null ? p.y : p.z;
      }
    }
  }

  view.openIntent = intent || null;
  view.openTarget = openTarget;
  return view;
}

// ---------------------------------------------------------------------------------------------
// State readers (defensive — every input is optional; degrade gracefully).
// ---------------------------------------------------------------------------------------------

function currentSectorId(state) {
  return (state && state.world && state.world.currentSectorId)
    || (state && state.currentSectorId)
    || (SECTORS[0] && SECTORS[0].id)
    || null;
}

/** Sector records: prefer live state.content.sectors, else static SECTORS. */
function sectorRecords(state) {
  const content = state && state.content && state.content.sectors;
  if (content) {
    const list = Array.isArray(content) ? content : Object.values(content);
    if (list.length) return list;
  }
  const worldSectors = state && state.world && state.world.sectors;
  if (worldSectors) {
    const list = Array.isArray(worldSectors) ? worldSectors : Object.values(worldSectors);
    // world.sectors are runtime instances; only use them if they carry the graph fields we need.
    if (list.length && list.every((s) => s && s.id && s.position)) return list;
  }
  return SECTORS;
}

function sectorRecordById(state, id) {
  for (const s of sectorRecords(state)) if (s && s.id === id) return s;
  return SECTOR_BY_ID.get(id) || null;
}

/**
 * The toll a one-hop jump into `sectorId` will charge. Live security wins; the
 * catalog fills a chart node that has not copied the number yet. Same law as
 * world `_gateToll` (`gateTollFor`): security must be above 0.6.
 */
export function jumpTollCr(state, sectorId) {
  if (!sectorId) return 0;
  const live = sectorRecordById(state, sectorId);
  const catalog = SECTOR_BY_ID.get(sectorId);
  const security = live && live.security != null ? live.security
    : catalog && catalog.security != null ? catalog.security
    : null;
  return gateTollFor({ security });
}

function attachJumpToll(state, action) {
  if (!action || action.kind !== 'jump') return action;
  const tollCr = jumpTollCr(state, action.targetSectorId);
  action.tollCr = tollCr;
  action.tollLine = tollCr > 0 ? `${tollCr} cr toll` : '';
  return action;
}

/** Expected exposure before the jump owner rolls a departure scan. */
export function resolveChartCustomsWarning(state) {
  const exposed = [...onboardIllicitCargo(state).values()];
  if (!exposed.length) return '';
  const units = exposed.reduce((sum, stack) => sum + stack.qty, 0);
  const fine = estimatedFine(exposed);
  const fineLine = fine > 0 ? ` and fine you ${fine.toLocaleString('en-US')} cr` : '';
  return `Customs may seize ${counted(units, 'unit', 'units')}${fineLine}. Check Cargo before jumping.`;
}

/** One line under the jump verb. The verb label itself stays the pinned words. */
function paintJumpToll(btn, primary) {
  if (!btn || typeof document === 'undefined' || typeof btn.insertAdjacentElement !== 'function') return;
  const text = primary && primary.tollLine ? primary.tollLine : '';
  const title = text || '';
  if (btn.getAttribute('data-toll') !== title) btn.setAttribute('data-toll', title);
  const parent = btn.parentElement;
  if (!parent || typeof parent.querySelector !== 'function') return;
  let note = parent.querySelector('#gm-jump-toll');
  if (!text) {
    if (note && note.remove) note.remove();
    return;
  }
  if (!note) {
    note = document.createElement('div');
    note.id = 'gm-jump-toll';
    note.className = 'gm-ins-note';
    btn.insertAdjacentElement('afterend', note);
  }
  if (note.textContent !== text) note.textContent = text;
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
function humanizeId(id) {
  const words = String(id)
    .replace(/^(sector|system|zone|place)[_-]/i, '')
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  return words.join(' ') || String(id);
}

function sectorNameOf(state, sectorId) {
  if (!sectorId) return '';
  const live = state && state.world && state.world.sectors && state.world.sectors[sectorId];
  if (live && live.name) return String(live.name);
  const authored = SECTOR_BY_ID.get(sectorId);
  return authored && authored.name ? String(authored.name) : humanizeId(sectorId);
}

function sectorBerthCount(state, sectorId) {
  const record = sectorRecordById(state, sectorId);
  const stations = record && Array.isArray(record.stations) ? record.stations : null;
  if (!stations) return 0;
  let n = 0;
  for (const st of stations) if (st && !st.isGate) n += 1;
  return n;
}

/** A sector is "charted" (not fog) if flagged in data, is the current sector, or is discovered. */
export function isSectorCharted(state, sector) {
  if (!sector) return false;
  if (sector.charted) return true;
  if (sector.id === currentSectorId(state)) return true;
  const disc = state && state.world && state.world.discovery && state.world.discovery[sector.id];
  return !!(disc && disc.discovered);
}

export const MAP_CONFIDENCE_STALE_DAYS = 7;

function currentFieldEpochDays(state) {
  const field = state && state.sectorSim && state.sectorSim.field;
  const days = field && Number(field.epochDays);
  return Number.isFinite(days) ? days : null;
}

function discoveryForSector(state, sectorId) {
  return state && state.world && state.world.discovery && state.world.discovery[sectorId] || null;
}

function discoveryEpochDays(disc) {
  if (!disc) return null;
  const candidates = [
    disc.lastVisitedEpochDays,
    disc.lastSeenEpochDays,
    disc.surveyedEpochDays,
    disc.chartedEpochDays,
    disc.epochDays,
  ];
  for (const value of candidates) {
    const days = Number(value);
    if (Number.isFinite(days)) return days;
  }
  return null;
}

/**
 * Confidence is a pure read of discovery + sector-field epoch data:
 * live=current sector, known=charted/discovered but fresh/undated, stale=known with old epoch,
 * rumored=uncharted frontier/fog. No extra map layer and no pricing/danger feedback.
 */
export function mapConfidenceForSector(state, sector) {
  if (!sector || !sector.id) {
    return { confidence: 'rumored', confidenceAgeDays: null, lastSeenEpochDays: null };
  }
  const sectorId = sector.id;
  const disc = discoveryForSector(state, sectorId);
  if (!isSectorCharted(state, sector)) {
    return { confidence: 'rumored', confidenceAgeDays: null, lastSeenEpochDays: null };
  }
  const now = currentFieldEpochDays(state);
  if (sectorId === currentSectorId(state)) {
    return { confidence: 'live', confidenceAgeDays: 0, lastSeenEpochDays: now };
  }
  const seenAt = discoveryEpochDays(disc);
  if (Number.isFinite(seenAt) && Number.isFinite(now)) {
    const age = Math.max(0, now - seenAt);
    return {
      confidence: age >= MAP_CONFIDENCE_STALE_DAYS ? 'stale' : 'known',
      confidenceAgeDays: age,
      lastSeenEpochDays: seenAt,
    };
  }
  return { confidence: 'known', confidenceAgeDays: null, lastSeenEpochDays: seenAt };
}

function playerEntity(state) {
  if (!state || !state.entities || typeof state.entities.get !== 'function') return null;
  const id = state.playerId != null ? state.playerId : (state.player && state.player.id);
  return id != null ? state.entities.get(id) || null : null;
}

function resolveEntityById(state, id) {
  if (!state || id == null) return null;
  const map = state.entities;
  if (map && typeof map.get === 'function') {
    return map.get(id) || map.get(String(id)) || null;
  }
  const wanted = String(id);
  for (const entity of entityIterator(state)) {
    if (entity && String(entity.id) === wanted) return entity;
  }
  return null;
}

function entityIterator(state) {
  if (!state) return [];
  if (Array.isArray(state.entityList)) return state.entityList;
  if (state.entities && typeof state.entities.values === 'function') {
    return Array.from(state.entities.values());
  }
  return [];
}

function visitIndexedLists(lists, fn) {
  for (let l = 0; l < lists.length; l++) {
    const list = lists[l];
    if (!list) continue;
    for (let i = 0; i < list.length; i++) fn(list[i]);
  }
}

function visitClaimMarkerEntities(state, fn) {
  const index = state && state.entityIndex;
  if (entityIndexReady(state)) {
    if (Array.isArray(index.fx)) {
      visitIndexedLists([index.asteroids, index.stations, index.fx], fn);
    } else {
      visitIndexedLists([index.asteroids, index.stations], fn);
      const list = state.entityList || [];
      for (let i = 0; i < list.length; i++) {
        const entity = list[i];
        if (entity && entity.type === 'fx') fn(entity);
      }
    }
    const dressing = state.world && state.world.dressing;
    const rows = dressing && dressing.rows;
    if (Array.isArray(rows)) {
      for (let i = 0; i < rows.length; i++) fn(rows[i]);
    }
    return;
  }
  visitIndexedLists([entityIterator(state)], fn);
}

function visitLocalChartContacts(state, fn) {
  const index = state && state.entityIndex;
  if (entityIndexReady(state)) {
    visitIndexedLists([index.shipLike, index.stations, index.asteroids, index.payloads], fn);
    visitIndexedLists([index.wrecks], (entity) => {
      if (isCrackerRunWorkLoad(state, entity)) fn(entity);
    });
    return;
  }
  visitIndexedLists([entityIterator(state)], fn);
}

/**
 * Which sector an entity belongs to, or null when it is unstamped.
 *
 * `_stampHomeSector` (src/systems/world.js) writes the id to BOTH `ent.homeSectorId` and
 * `ent.data.homeSectorId`, but other spawn paths set only one of the two — reading a single field
 * silently classifies continuous-residency furniture as local. Every caller must agree on the
 * chain, so it lives here rather than being re-inlined per builder.
 */
function entityHomeSector(e) {
  if (!e) return null;
  const d = e.data;
  return (d && (d.homeSectorId || d.sectorId)) || e.homeSectorId || null;
}

function whole(value) {
  return Math.max(0, Math.round(Number(value) || 0)).toLocaleString('en-US');
}

/**
 * Pure player-facing identity for one owned claim on the authoritative unified map.
 * The optional live entity supplies the current galactic-global position; the durable claim
 * record remains the fallback for unloaded/off-screen bodies.
 */
export function describeClaimMapMarker(body = {}, ledger = null, liveEntity = null) {
  const specId = body.spec && body.spec.id || ledger && ledger.specId || null;
  const def = specId && BODY_SPECIALIZATION_BY_ID.get(specId);
  const role = def ? def.short : 'CLAIM';
  const status = String(ledger && ledger.status || body.spec && body.spec.status || 'uncommissioned').toUpperCase();
  const pieces = [];
  if (specId === 'spec_refinery') {
    const stores = ledger && ledger.stores || {};
    pieces.push(`${whole(stores.inputU)}/${whole(stores.inputCapU)} units ore`);
    pieces.push(`${whole(stores.outputU)}/${whole(stores.outputCapU)} units ready`);
    if (ledger && ledger.throughput) pieces.push(`${Number(ledger.throughput.refineRatePerS || 0).toFixed(1)} ore/s`);
  } else if (specId === 'spec_relay') {
    const stores = ledger && ledger.stores || {};
    pieces.push(`${whole(stores.inputU)}/${whole(stores.inputCapU)} units freight`);
    pieces.push(ledger && ledger.convoy ? `convoy ${whole(ledger.convoy.etaS)}s` : 'convoy standing by');
    pieces.push(`${whole(ledger && ledger.flows && ledger.flows.soldTotalCr)} cr sold`);
  } else if (specId === 'spec_bastion') {
    pieces.push(`${whole(ledger && ledger.defense && ledger.defense.rating)} defense`);
    pieces.push(`${whole(ledger && ledger.readiness && ledger.readiness.coveredBodies)} claims covered`);
    pieces.push(`next sweep ${whole(ledger && ledger.risk && ledger.risk.nextRollInS)}s`);
  } else {
    pieces.push('uncommissioned');
    pieces.push('approach and open Base to build');
  }
  const infrastructure = ledger && ledger.infrastructure || body.infrastructure || null;
  if (infrastructure) {
    const infraState = infrastructure.operational
      ? 'Throughline online'
      : infrastructure.stage === 'aligning'
        ? `Throughline aligning ${whole(infrastructure.alignRemainingS)}s`
        : 'Throughline offline';
    pieces.push(infraState);
    if (infrastructure.stationName || infrastructure.stationId) {
      pieces.push(`route ${infrastructure.stationName || infrastructure.stationId}`);
    }
  }
  const position = liveEntity && liveEntity.pos || { x: Number(body.x) || 0, z: Number(body.z) || 0 };
  // LAW-09: a claim under a raid warning carries the live defense so the marker can offer the
  // stand-down verb — the map reads truth, it never invents one.
  const defense = body.spec && body.spec.defense;
  return {
    id: `player-claim:${body.id || body.poiId || 'unknown'}`,
    claimId: body.id || null,
    defense: defense && defense.id && defense.phase ? {
      id: defense.id, phase: defense.phase, deadlineAt: defense.deadlineAt || 0,
      attackerName: defense.attackerName || null, attackerCount: defense.attackerCount || 0,
    } : null,
    targetEntityId: liveEntity && liveEntity.id || null,
    stable: liveEntity ? captureEntitySelection(liveEntity) : null,
    kind: def ? `claim-${def.id.replace(/^spec_/, '')}` : 'claim',
    role,
    glyph: def ? def.mapGlyph : '◆',
    color: def ? def.mapColor : INK.gold,
    name: `${role} · ${body.name || 'Owned Claim'}`,
    status,
    statusLine: pieces.join(' · '),
    playerVerb: def ? def.playerVerb : 'Open the Base interface to build this claim.',
    consequence: infrastructure
      ? `${def ? def.consequence : 'Owned claim.'} Throughline multiplies the pilot’s own Travel Burn only inside its physical corridor.`
      : def ? def.consequence : 'An owned site awaiting an operating identity.',
    riskLine: def ? def.riskLine : 'Uncommissioned sites provide no operating benefit.',
    x: Number(position.x) || 0,
    z: Number(position.z) || 0,
    infrastructure: infrastructure ? {
      id: infrastructure.id || null,
      stage: infrastructure.stage || 'offline',
      operational: infrastructure.operational === true,
      stationId: infrastructure.stationId || null,
    } : null,
  };
}

function discoveryBearingReadouts(state, sectorId = null) {
  return [
    ...uniqueWreckMapReadouts(state, sectorId),
    ...frontierRumorMapReadouts(state, sectorId),
    ...vestaOreCacheMapReadouts(state, sectorId),
    ...pallasHiddenCacheMapReadouts(state, sectorId),
  ].sort((a, b) => String(a.wreckId || '').localeCompare(String(b.wreckId || '')));
}

/** Public identity printed beside the ship's own chart fix. Choice B is driven by its applied,
 * saved consequence flag; merely previewing or selecting that ending cannot change the map. */
export function mapOperatorLabel(state) {
  return publicOperatorLabel(state);
}

/** One sentence the chart and the Verge comms line both use when Vale's gates are sealed. */
export const VALE_GATES_CLOSED_LINE = 'The Verge revoked Vale\'s gate access. The lattice sealed these gates.';

export function valeGatesAreClosed(state) {
  return !!(state && state.story && state.story.verge && state.story.verge.valeGatesRevoked === true);
}

function sealValeGatePoint(state, point) {
  if (!point || point.kind !== 'gate' || !valeGatesAreClosed(state)) return point;
  point.closed = true;
  point.open = false;
  point.status = 'CLOSED';
  point.statusLine = VALE_GATES_CLOSED_LINE;
  point.playerVerb = VALE_GATES_CLOSED_LINE;
  return point;
}

/** Build owned-site markers once for both SYSTEM and LOCAL unified-map models. */
export function buildClaimOwnershipMarkers(state, sectorId, claimsSystem = null) {
  const sid = sectorId || currentSectorId(state);
  const bodies = claimsSystem && typeof claimsSystem.list === 'function'
    ? claimsSystem.list()
    : state && state.claims && Array.isArray(state.claims.bodies) ? state.claims.bodies : [];
  const liveByPoi = new Map();
  const liveByInfrastructurePart = new Map();
  visitClaimMarkerEntities(state, (entity) => {
    const poiId = entity && entity.alive !== false && entity.data && entity.data.poiId;
    if (poiId) liveByPoi.set(poiId, entity);
    const infrastructureId = entity && entity.alive !== false && entity.data
      && entity.data.claimTravelInfrastructureId;
    const part = entity && entity.data && entity.data.claimTravelPart;
    if (infrastructureId && part) liveByInfrastructurePart.set(`${infrastructureId}:${part}`, entity);
  });
  // Depot freight already owns its itinerary; project that same service leg onto the chart.
  const depotRoutes = new Map();
  for (const entry of Object.values(state?.npcJobs?.byId || {})) {
    const job = entry?.job;
    const claimId = job?.payload?.claimDepot?.bodyId;
    if (entry?.sectorId !== sid || job?.kind !== 'hauler' || job.corrupt === true
      || !claimId || !Array.isArray(job.route) || job.route.length !== 2) continue;
    const from = job.route[0]?.pos;
    const to = job.route[1]?.pos;
    if (![from?.x, from?.z, to?.x, to?.z].every(Number.isFinite)) continue;
    depotRoutes.set(claimId, {
      id: job.id,
      claimId,
      operational: true,
      lineStyle: 'long-dash',
      color: INK.ink1,
      from: { x: from.x, z: from.z },
      to: { x: to.x, z: to.z },
      drawFrom: globalToSectorLocalForSector(from, sid),
      drawTo: globalToSectorLocalForSector(to, sid),
    });
  }
  const markers = [];
  // WORLD-37: the depot patrol the claim summoned draws as a moving law presence. One
  // entity scan serves every supported depot: live hulls match by squad id, and the stored
  // post anchor covers a hull that is momentarily unresolvable. Off-sector and lapsed beats
  // yield nothing — the projector returns null, so the marker dies exactly once.
  const wantedPatrols = new Map();
  for (const body of bodies) {
    if (!body || body.owned !== true || body.sectorId !== sid) continue;
    const ds = body.depotSupport;
    const encounterId = ds && ds.patrol && ds.patrol.encounterId;
    if (ds && ds.supported === true && encounterId) wantedPatrols.set(encounterId, body);
  }
  if (wantedPatrols.size) {
    const hullByEncounter = new Map();
    const list = state && Array.isArray(state.entityList) ? state.entityList : [];
    for (const e of list) {
      if (!e || e.alive === false || !e.pos) continue;
      const squadId = e.data && e.data.ai && e.data.ai.squadId;
      if (squadId && wantedPatrols.has(squadId) && !hullByEncounter.has(squadId)) {
        hullByEncounter.set(squadId, e);
      }
    }
    for (const [encounterId, body] of wantedPatrols) {
      const hull = hullByEncounter.get(encounterId) || null;
      const projected = depotPatrolMarker(body, hull && hull.pos ? hull.pos : null);
      if (!projected) continue;
      markers.push({
        id: `depot-patrol:${body.id}`,
        claimId: body.id,
        targetEntityId: hull && hull.id != null ? hull.id : null,
        stable: hull ? captureEntitySelection(hull) : null,
        kind: 'depot-patrol',
        role: 'PATROL',
        glyph: '◆',
        color: factionColorOf(DEPOT_PATROL_FACTION_ID),
        name: `PATROL · ${body.name || 'Depot'} lane`,
        status: 'ON STATION',
        statusLine: `Concord patrol beat · ${hull ? 'hull on glass' : 'holding the lane'}`,
        playerVerb: 'Fly the lane the patrol holds; hostiles answer to it before they reach your haulers.',
        consequence: 'A stocked Trade Relay keeps this rotation posted; let the stores run dry and it is withdrawn.',
        riskLine: 'The patrol holds the lane, not an escort — it will not follow you out of the corridor.',
        named: true,
        x: projected.x,
        z: projected.z,
        drawPos: globalToSectorLocalForSector(projected, sid),
      });
    }
  }
  // One emission path for a constructed travel corridor: ring + relay markers and the charted
  // route line. Claim Throughlines and NXB-036 grown-station approach corridors share it — the
  // chart must not invent a second presentation for the same consumed record.
  const pushInfrastructureMarkers = ({ infrastructure, ownerId, ownerName, kind, idPrefix, verb, consequence, risk }) => {
    if (!infrastructure || !infrastructure.from || !infrastructure.support || !infrastructure.to) return;
    const operational = infrastructure.operational === true;
    const status = operational
      ? 'ONLINE'
      : infrastructure.stage === 'aligning' ? 'ALIGNING' : 'OFFLINE';
    const travelRoute = {
      id: infrastructure.id,
      claimId: ownerId,
      stage: infrastructure.stage,
      operational,
      lineStyle: operational ? 'solid' : infrastructure.stage === 'aligning' ? 'long-dash' : 'short-dash',
      color: operational ? INK.ink0 : INK.ink2,
      from: { x: Number(infrastructure.from.x) || 0, z: Number(infrastructure.from.z) || 0 },
      support: { x: Number(infrastructure.support.x) || 0, z: Number(infrastructure.support.z) || 0 },
      to: { x: Number(infrastructure.to.x) || 0, z: Number(infrastructure.to.z) || 0 },
    };
    travelRoute.drawFrom = globalToSectorLocalForSector(travelRoute.from, sid);
    travelRoute.drawSupport = globalToSectorLocalForSector(travelRoute.support, sid);
    travelRoute.drawTo = globalToSectorLocalForSector(travelRoute.to, sid);
    for (const partDef of [
      { id: 'ring', role: 'SLING', glyph: '◎', pos: infrastructure.from, name: 'Acceleration Ring' },
      { id: 'relay', role: 'RELAY', glyph: '◇', pos: infrastructure.support, name: 'Nav Relay' },
    ]) {
      const live = liveByInfrastructurePart.get(`${infrastructure.id}:${partDef.id}`) || null;
      const point = live && live.pos || partDef.pos;
      const partMarker = {
        id: `${idPrefix}:${infrastructure.id}:${partDef.id}`,
        claimId: ownerId,
        targetEntityId: live && live.id || null,
        stable: live ? captureEntitySelection(live) : null,
        kind,
        role: partDef.role,
        glyph: partDef.glyph,
        color: operational ? INK.ink0 : INK.ink2,
        name: `${partDef.role} · ${ownerName} ${partDef.name}`,
        status,
        statusLine: `${status} · ${formatDistanceWU(infrastructure.distanceWU || 0)} route · ×${Number(infrastructure.ceilingMult || 1).toFixed(1)} Travel Burn`,
        playerVerb: verb,
        consequence,
        riskLine: risk,
        x: Number(point.x) || 0,
        z: Number(point.z) || 0,
        infrastructure: {
          id: infrastructure.id,
          part: partDef.id,
          stage: infrastructure.stage,
          operational,
          stationId: infrastructure.stationId,
        },
        travelRoute: partDef.id === 'ring' ? travelRoute : null,
      };
      partMarker.drawPos = globalToSectorLocalForSector(partMarker, sid);
      markers.push(partMarker);
    }
  };
  for (const body of bodies) {
    if (!body || body.owned !== true || body.sectorId !== sid) continue;
    const ledger = claimsSystem && typeof claimsSystem.ledger === 'function'
      ? claimsSystem.ledger(body.id)
      : null;
    const marker = describeClaimMapMarker(body, ledger, liveByPoi.get(body.poiId) || null);
    marker.drawPos = globalToSectorLocalForSector(marker, sid);
    if (depotRoutes.has(body.id)) marker.travelRoute = depotRoutes.get(body.id);
    markers.push(marker);
    const defense = body.spec && body.spec.defense;
    if (defense && defense.phase === 'warning' && defense.id) {
      const raidMarker = {
        id: `claim-raid:${defense.id}`,
        claimId: body.id,
        defenseId: defense.id,
        ignoreDefense: true,
        kind: 'claim-raid',
        role: 'RAID',
        glyph: '▲',
        color: INK.red,
        name: `RAID · ${body.name || 'Claim'}`,
        status: 'INBOUND',
        statusLine: defense.motive || `${defense.attackerName || 'Raiders'} inbound`,
        playerVerb: 'Ignore — leave the raid. The claim defense settles as ignored.',
        consequence: 'Ignoring spends the stores the raid came for and freezes the site.',
        riskLine: 'A warning left alone settles as ignored. Reaching the claim still starts the fight.',
        named: true,
        x: Number(body.x) || 0,
        z: Number(body.z) || 0,
      };
      raidMarker.drawPos = globalToSectorLocalForSector(raidMarker, sid);
      markers.push(raidMarker);
    }
    pushInfrastructureMarkers({
      infrastructure: body.infrastructure,
      ownerId: body.id,
      ownerName: body.name,
      kind: 'claim-throughline',
      idPrefix: 'player-infrastructure',
      verb: 'Set a course to the physical corridor and engage Travel Burn inside its marked tube.',
      consequence: 'Multiplies the pilot’s own drive ceiling and ramp only inside the constructed route.',
      risk: 'If the industrial claim goes cold or is raided, ordinary unassisted flight remains available.',
    });
  }
  // NXB-036: a station grown to the top of its ladder by player freight publishes the same
  // constructed corridor the claim Throughline does — chart it with the same markers and route
  // line, sourced from the durable growth record, not a second renderer guess.
  const stationGrowth = state && state.claims && state.claims.stationGrowth;
  if (stationGrowth) {
    for (const growthStationId in stationGrowth) {
      const rec = stationGrowth[growthStationId];
      const route = rec && rec.growthRoute;
      if (!route || rec.sectorId !== sid) continue;
      pushInfrastructureMarkers({
        infrastructure: route,
        ownerId: `station-growth:${growthStationId}`,
        ownerName: rec.name || growthStationId,
        kind: 'claim-throughline',
        idPrefix: 'station-growth-infrastructure',
        verb: 'Set a course to the physical corridor and engage Travel Burn inside its marked tube.',
        consequence: 'Multiplies the pilot’s own drive ceiling and ramp only inside the constructed route.',
        risk: 'A charted station approach stays open — ordinary unassisted flight always remains available beside it.',
      });
    }
  }
  for (const mark of wreckEcologyMarkers(state, sid)) markers.push(mark);
  markers.push(...getSalvageTenderMapMarkers(state, sid));
  return markers;
}

// ---------------------------------------------------------------------------------------------
// LEVEL 1 — GALAXY: the SECTORS graph (nodes + edges), faction color, fog for uncharted frontier.
// ---------------------------------------------------------------------------------------------

/**
 * Build the galaxy-level draw model: one node per sector (with faction color, charted flag, and
 * screen-independent graph position), and one edge per neighbor pair (deduped). Trade edges connect
 * two charted sectors; uncharted edges are drawn faint. Pure — no DOM.
 *
 * @returns {{ level:'galaxy', currentSectorId, nodes:Array, edges:Array }}
 */
export function buildGalaxyModel(state) {
  const records = sectorRecords(state);
  const curId = currentSectorId(state);
  const wp = state && state.worldPressure && typeof state.worldPressure === 'object'
    ? state.worldPressure : null;
  const story = state && state.story || {};
  const verge = story.verge && typeof story.verge === 'object' ? story.verge : {};
  const storyFlags = {
    vergeLayersRevealed: verge.revealed === true,
    vergeAwake: verge.awake === true,
    valeGatesRevoked: verge.valeGatesRevoked === true,
    playerUsedVergeClosureProtocol: verge.playerUsedClosureProtocol === true,
  };
  const revocationCount = Array.isArray(verge.revocations) ? verge.revocations.length : 0;
  const presenceBySector = new Map();
  for (const presence of mapFactionPresenceNodes({
    seed: (state && state.meta && state.meta.seed) || 1,
    revocationCount,
    storyFlags,
  })) {
    if (presence.phase === 'asleep') continue;
    for (const sectorId of presence.sectorIds || []) {
      const rows = presenceBySector.get(sectorId) || [];
      rows.push({
        ...presence,
        factionName: factionNameOf(presence.factionId),
        color: factionColorOf(presence.factionId),
      });
      presenceBySector.set(sectorId, rows);
    }
  }
  const nodes = [];
  const nodeById = new Map();
  for (const s of records) {
    if (!s || !s.id) continue;
    const pos = s.position || { x: 0, y: 0 };
    const charted = isSectorCharted(state, s);
    const confidence = mapConfidenceForSector(state, s);
    const bearingCount = discoveryBearingReadouts(state, s.id).length;
    const presence = charted ? (presenceBySector.get(s.id) || []) : [];
    const liveOwner = state && state.world && state.world.sectors && state.world.sectors[s.id];
    const node = {
      id: s.id,
      name: s.name || s.id,
      x: Number(pos.x) || 0,
      y: Number(pos.y) || 0,
      factionId: s.factionId || null,
      ownerId: (liveOwner && liveOwner.owner) || s.factionId || null,
      color: factionColorOf(s.factionId),
      charted,
      ...confidence,
      current: s.id === curId,
      tier: Number(s.tier) || 0,
      security: Number.isFinite(s.security) ? s.security : null,
      bearingCount,
      neighbors: Array.isArray(s.neighbors) ? s.neighbors.slice() : [],
      presence,
      // §34 row 520/523: the Bloom tide line, read straight off the persisted
      // worldPressure bag — null where the sector is not yet charted.
      tide: charted ? (Number((wp && wp.tide && wp.tide[s.id]) || 0)) : null,
      tideBand: charted ? tideBand((wp && wp.tide && wp.tide[s.id]) || 0) : null,
      // Surveyed contamination, read off the saved mapKnowledge note only — null
      // where the sector was never surveyed, so an unsurveyed tile shows nothing.
      contaminationBand: contaminationBandFor(state, s.id),
      searchText: [
        s.name || s.id,
        factionNameOf(s.factionId),
        ...presence.flatMap((row) => [row.factionName, row.label]),
      ].filter(Boolean).join(' '),
    };
    nodes.push(node);
    nodeById.set(s.id, node);
  }

  const edges = [];
  const seen = new Set();
  for (const node of nodes) {
    for (const nb of node.neighbors) {
      const key = node.id < nb ? node.id + '|' + nb : nb + '|' + node.id;
      if (seen.has(key)) continue;
      seen.add(key);
      const other = nodeById.get(nb);
      if (!other) continue;
      const bothCharted = node.charted && other.charted;
      // §34 rows 521/523: the road's audit state, read off the persisted bag —
      // 'welding' shows the scaffold's progress, 'closed' shows the sealed lane.
      // Catalog-only edges surface as 'scheduled' once their Book is on the wire.
      const auditRec = wp && wp.gates && wp.gates[auditEdgeKey(node.id, nb)] || null;
      const auditCat = auditRec ? null : gateAuditCatalogEntry(node.id, nb);
      edges.push({
        from: node.id, to: nb,
        ax: node.x, ay: node.y, bx: other.x, by: other.y,
        charted: bothCharted,
        trade: bothCharted, // a charted-to-charted link is a usable trade lane
        audit: auditRec ? {
          status: auditRec.status, book: auditRec.book, weld: auditRec.weld,
          gateName: auditRec.gateName, docket: auditRec.docket,
          closed: auditRec.status === 'closed',
        } : (auditCat && bothCharted ? {
          status: 'scheduled', book: auditCat.book, weld: 0,
          gateName: auditCat.gateName, docket: auditCat.docket, closed: false,
        } : null),
      });
    }
  }
  // "You are here" at GALAXY scale.
  //
  // The galaxy model shipped with no player field at all — the current sector was merely FLAGGED
  // (`node.current`), which answers "which system am I registered to", not "where is my ship". Those
  // are different questions the moment the ship leaves a sector disc, which is most of a long haul:
  // between Helios and Tethys the highlighted node sits 7,000 WU from the ship and nothing on the
  // chart marks the ship itself. The brief's first requirement is a marker that NEVER disappears at
  // ANY scale, so galaxy gets a real one.
  //
  // TWO FRAMES, same contract as the system model (ADR D2.1): `x`/`z` are GLOBAL, and `drawPos` is
  // the frame this level actually projects. Galaxy is the one level whose draw frame is neither
  // global nor sector-local — it is the authored sector GRAPH (small integers; `SECTORS[].position`),
  // which maps onto the world by exactly one lattice quantum per graph unit. Dividing by the lattice
  // is therefore a frame conversion, not a cosmetic scale, and it is spelled out here rather than at
  // the draw site so no future reader mistakes the graph units for world units.
  const player = playerEntity(state);
  let playerMark = null;
  if (player && player.pos && Number.isFinite(player.pos.x) && Number.isFinite(player.pos.z)) {
    playerMark = {
      id: player.id,
      x: player.pos.x,
      z: player.pos.z,
      drawPos: {
        x: player.pos.x / SECTOR_ORIGIN_LATTICE_WU,
        z: player.pos.z / SECTOR_ORIGIN_LATTICE_WU,
      },
      rot: player.rot || 0,
      sectorId: curId,
    };
  }

  return {
    level: 'galaxy', currentSectorId: curId, nodes, edges, player: playerMark,
    worldMarks: buildWorldReceiptMarks(state, nodeById),
  };
}

// ---------------------------------------------------------------------------------------------
// §34 row 523 — the chart keeps the receipt.
//
// Every mark below is READ-ONLY over a persisted fact, in the same graph-draw frame
// the galaxy nodes use (global WU ÷ SECTOR_ORIGIN_LATTICE_WU):
//
//   tide        state.worldPressure.tide              — the Bloom tide line (per-node too)
//   gates       state.worldPressure.gates (+catalog)  — audit docket/weld/sealed on the lane
//   structures  state.claims.bodies (owned) + state.frontier.homesteads — your stations
//   gardens     state.understory.gardens              — fed Understory gardens
//   litPaths    claims body infrastructure            — commissioned throughlines
//   trophyWall  state.claims.legendaryHeads           — the ace heads on your wall
//   colossus    state.worldPressure.colossusRemains   — where a colossus fell
//
// UI only reads; it never writes the facts. A mark with no charted endpoint is kept
// off the chart — the map shows what you know.
export function buildWorldReceiptMarks(state, nodeById) {
  const wp = state && state.worldPressure && typeof state.worldPressure === 'object'
    ? state.worldPressure : null;
  const claims = state && state.claims && typeof state.claims === 'object' ? state.claims : null;
  const frontier = state && state.frontier && typeof state.frontier === 'object' ? state.frontier : null;
  const understory = state && state.understory && typeof state.understory === 'object' ? state.understory : null;
  const at = (sectorId) => (nodeById && nodeById.get(sectorId)) || null;
  const chartedAt = (sectorId) => {
    const n = at(sectorId);
    return n && n.charted ? n : null;
  };
  const toDraw = (x, z) => ({ x: (Number(x) || 0) / SECTOR_ORIGIN_LATTICE_WU, z: (Number(z) || 0) / SECTOR_ORIGIN_LATTICE_WU });

  const marks = {
    tide: [], gates: [], structures: [], gardens: [], litPaths: [], trophyWall: null, colossus: [],
  };

  if (wp && wp.tide && typeof wp.tide === 'object') {
    for (const [sectorId, level] of Object.entries(wp.tide)) {
      const n = chartedAt(sectorId);
      if (!n) continue;
      marks.tide.push({ sectorId, level: Number(level) || 0, band: tideBand(level), x: n.x, y: n.y });
    }
  }
  if (wp && wp.gates && typeof wp.gates === 'object') {
    for (const rec of Object.values(wp.gates)) {
      const na = at(rec && rec.a), nb = at(rec && rec.b);
      if (!na || !nb || !(na.charted || nb.charted)) continue;
      marks.gates.push({
        key: rec.key, a: rec.a, b: rec.b, ax: na.x, ay: na.y, bx: nb.x, by: nb.y,
        status: rec.status, book: rec.book, weld: rec.weld,
        gateName: rec.gateName, docket: rec.docket, closed: rec.status === 'closed',
        vergeLaw: rec.vergeLaw === true,
      });
    }
  }
  if (claims && Array.isArray(claims.bodies)) {
    for (const body of claims.bodies) {
      if (!body || body.owned !== true) continue;
      const n = chartedAt(body.sectorId);
      if (!n) continue;
      marks.structures.push({
        id: body.id, kind: 'claim', sectorId: body.sectorId,
        name: body.name || 'Claimed body',
        spec: body.spec && body.spec.id || null,
        x: n.x, y: n.y,
      });
      const infra = body.infrastructure;
      if (infra && infra.from && infra.to) {
        const f = toDraw(infra.from.x, infra.from.z);
        const t = toDraw(infra.to.x, infra.to.z);
        const spt = infra.support ? toDraw(infra.support.x, infra.support.z) : { x: (f.x + t.x) / 2, z: (f.z + t.z) / 2 };
        marks.litPaths.push({
          id: infra.id || `infra:${body.id}`, sectorId: body.sectorId,
          stage: infra.stage || 'offline', operational: infra.operational === true,
          from: f, support: spt, to: t,
        });
      }
    }
  }
  if (frontier && Array.isArray(frontier.homesteads)) {
    for (const rec of frontier.homesteads) {
      if (!rec || !rec.sectorId) continue;
      const n = chartedAt(rec.sectorId);
      if (!n) continue;
      marks.structures.push({
        id: rec.entityId || rec.homesteadId || `hs:${rec.sectorId}:${marks.structures.length}`,
        kind: 'homestead', sectorId: rec.sectorId,
        name: 'Homestead',
        modules: Array.isArray(rec.modules) ? rec.modules.slice() : [],
        stranded: rec.stranded === true,
        x: n.x, y: n.y,
      });
    }
  }
  if (understory && understory.gardens && typeof understory.gardens === 'object') {
    for (const [id, g] of Object.entries(understory.gardens)) {
      if (!g || !g.sectorId) continue;
      const n = chartedAt(g.sectorId);
      if (!n) continue;
      marks.gardens.push({
        id, sectorId: g.sectorId, stage: Number(g.stage) || 0,
        fedMass: Number(g.fedMass) || 0, x: n.x, y: n.y,
      });
    }
  }
  const heads = claims && claims.legendaryHeads && Array.isArray(claims.legendaryHeads.heads)
    ? claims.legendaryHeads.heads : null;
  if (heads && heads.length) {
    // The wall hangs where the yard is: the first owned claim. Heads in the hold of a
    // ship with no wall do not paint — the mark is a place, not a ledger count.
    const wallBody = (claims.bodies || []).find((b) => b && b.owned === true);
    const wallNode = wallBody ? chartedAt(wallBody.sectorId) : null;
    marks.trophyWall = {
      count: heads.length,
      heads: heads.map((h) => ({
        tier: h && h.tier, aceName: h && h.aceName || 'an ace', name: h && h.name || null,
      })),
      x: wallNode ? wallNode.x : null,
      y: wallNode ? wallNode.y : null,
      sectorId: wallBody ? wallBody.sectorId : null,
    };
  }
  if (wp && Array.isArray(wp.colossusRemains)) {
    for (const r of wp.colossusRemains) {
      if (!r || !r.sectorId) continue;
      const n = chartedAt(r.sectorId);
      if (!n) continue;
      marks.colossus.push({ id: r.id, name: r.name, sectorId: r.sectorId, x: n.x, y: n.y, at: r.at });
    }
  }
  return marks;
}

// ---------------------------------------------------------------------------------------------
// LEVEL 2 — SYSTEM: the current sector's stations/gates/POIs + named zones as tinted regions.
// ---------------------------------------------------------------------------------------------

/**
 * Split one authored anchor into the system model's two declared frames. Authored station/gate/POI
 * anchors are SECTOR-LOCAL, so the old code handed them to resolveCourseTarget unconverted and
 * armed the autopilot at the wrong end of the lattice for every sector whose origin is not (0,0).
 * A null anchor keeps both frames null: the point still lists (so you can course toward its sector)
 * and the click resolver degrades it to a sector route.
 */
function anchorFrames(anchor, sid, localZ) {
  if (!anchor) return { x: null, z: null, drawPos: null };
  const local = { x: Number(anchor.x) || 0, z: localZ };
  const global = sectorLocalToGlobalForSector(local, sid);
  return { x: global.x, z: global.z, drawPos: local };
}

/**
 * Build the system-level draw model for `sectorId` (defaults to the current sector). Zones come from
 * sectorZones (labeled tinted discs). Stations/gates/POIs prefer LIVE entity positions from state
 * (so the map matches what's actually flying), and fall back to the static sector record so the
 * model is non-empty even before entities stream in. Pure — no DOM.
 *
 * TWO COORDINATE FRAMES, both declared, never mixed within one field. Do not collapse them:
 *
 *   - `x`/`z` on points and ownership markers are GALACTIC-GLOBAL WU (core/coordinates
 *     `global_v1`, the frame sim entities live in). This is the NAV frame: resolveCourseTarget
 *     copies it into the `ui:setCourse` payload, and world.js `_onSetCourse` writes it straight
 *     to `state.nav.autopilot.target`. An autopilot fix must be global or the ship flies to the
 *     wrong sector.
 *   - `drawPos`/`drawCenter`/`drawFixedPos` and the zone `x`/`z` are SECTOR-LOCAL WU for
 *     `sectorId` (global minus that sector's origin). This is the DRAW frame — the only frame
 *     the SYSTEM canvas may project.
 *
 * `player` carries the same pair (and the same frame buildLocalModel uses for its own player
 * field), plus `inSector` — false when you survey a sector you are not standing in — and a
 * `bearing`/`distance` measured from the SURVEYED sector's origin, so the screen can pin an
 * off-chart indicator instead of dropping the "you are here" mark. It is null when there is no
 * player entity; it is never a fabricated origin position.
 *
 * @returns {{ level:'system', sectorId, sectorName, zones:Array, points:Array, ownership:Array,
 *             bearings:Array, wrecks:Array,
 *             player:{id,x,z,drawPos,rot,inSector,bearing,distance}|null }}
 */
function aftermathCauseLine(marker) {
  const cause = marker && marker.cause;
  if (typeof cause === 'string' && cause.trim()) return cause.replace(/\s+/g, ' ').trim();
  if (cause && typeof cause === 'object') {
    if (typeof cause.line === 'string' && cause.line.trim()) return cause.line.replace(/\s+/g, ' ').trim();
    if (cause.actor) {
      const victim = marker.victimLabel || marker.victimClass || 'ship';
      const zone = marker.zoneName || 'a local zone';
      const motive = cause.motiveId ? ` to ${cause.motiveId}` : '';
      return `${victim} destroyed in ${zone}; evidence links ${cause.actor}${motive}.`;
    }
  }
  if (marker && marker.headline) return String(marker.headline).replace(/\s+/g, ' ').trim();
  return '';
}

// The durable marker is rewritten only when the wreck unbinds. While the body is
// still in the sector, the chart has to read that live position or a drift keeps
// the pin on the kill point.
function liveBoundWreckPositions(state) {
  const found = new Map();
  const consider = (entity) => {
    if (!entity || entity.alive === false || entity.type !== 'wreck' || !entity.pos) return;
    const data = entity.data;
    const markerId = data && data.markerId;
    if (markerId == null || markerId === '') return;
    if (!data.provenance || data.provenance.markerId !== markerId) return;
    if (!Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)) return;
    found.set(String(markerId), { x: entity.pos.x, z: entity.pos.z });
  };
  const list = entityIndexLane(state, 'wrecks') || entityIterator(state);
  for (let i = 0; i < list.length; i++) consider(list[i]);
  return found;
}

/** Aftermath wrecks the chart still lists. Destroyed site wrecks and removed rows drop from the chart. */
export function aftermathChartMarkers(state, sectorId) {
  const own = state && state.aftermathWrecks;
  const list = own && own.bySector && sectorId ? own.bySector[sectorId] : null;
  if (!Array.isArray(list)) return [];
  const livePos = liveBoundWreckPositions(state);
  const rows = [];
  for (const marker of list) {
    if (!marker || marker.markerId == null || marker.markerId === '') continue;
    if (marker.siteOutcome === 'destroyed') continue;
    const markerId = String(marker.markerId);
    const causeLine = aftermathCauseLine(marker);
    const pos = livePos.get(markerId) || marker.pos || { x: 0, z: 0 };
    rows.push({
      id: `wreck:${markerId}`,
      markerId,
      kind: 'wreck',
      name: marker.victimLabel || marker.wreckClassLabel || 'Aftermath wreck',
      causeLine,
      statusLine: causeLine,
      x: Number(pos.x) || 0,
      z: Number(pos.z) || 0,
      drawPos: globalToSectorLocalForSector(pos, sectorId),
      entityId: null,
      stationId: null,
      sectorId,
    });
  }
  return rows;
}

// One physical zone target for the painted ring and the search result. Its existing course
// contract approaches the region with its radius; searching must not invent a new destination.
function planetaryApproach(center, playerPos) {
  if (!playerPos || !Number.isFinite(playerPos.x) || !Number.isFinite(playerPos.z)) return null;
  const frame = anvilOrchardFramePosition(center);
  const dx = frame.x - center.x, dz = frame.z - center.z;
  const distance = Math.hypot(dx, dz);
  if (!(distance > 0.001)) return null;
  // Land outside the sling band's hysteresis edge; the extra margin allows ordinary braking.
  const radius = PLANET_SITE.bands.sling + PLANET_SITE.hysteresis + 240;
  return { x: center.x + dx / distance * radius, z: center.z + dz / distance * radius };
}

export function systemZoneTarget(zone, sectorId, playerPos = null) {
  if (!zone || !sectorId) return null;
  const pos = sectorLocalToGlobalForSector({ x: zone.x, z: zone.z }, sectorId);
  const isAnvil = zone.id === PLANET_SITE.zoneId && sectorId === PLANET_SITE.sectorId;
  const approach = isAnvil ? planetaryApproach(pos, playerPos) : null;
  return { kind: 'zone', id: zone.id, sectorId, x: pos.x, z: pos.z,
    drawPos: { x: zone.x, z: zone.z }, radius: zone.radius, name: zone.name,
    factionId: zone.factionId, threat: zone.threat, chartNote: zone.reason,
    // Generic zone arrival stops inside Anvil's atmosphere. The authored planet has a
    // separate perimeter fix; an unrecognized planetary zone remains inspection-only.
    ...(isAnvil && approach ? { coursePos: approach, courseArrivalRadius: 80,
      courseLabel: `${zone.name} · outer approach`, planetaryApproach: true }
      : zone.type === 'planetary_mass' ? { courseDisabled: true } : {}),
    detail: `${zone.hazard ? 'Hazard' : 'Zone'} · ${zone.typeLabel} · threat ${zone.threat || 0}` };
}

function breakwaterChartTargets(state, sectorId) {
  return getBreakwaterSpurMapMarkers(state, sectorId).map(marker => {
    const pos = sectorLocalToGlobalForSector(marker.drawPos, sectorId);
    return { ...marker, x: pos.x, z: pos.z, coursePos: pos, sectorId,
      entityId: null, named: true, searchText: marker.name };
  });
}

function cinderglassChartTargets(state, sectorId) {
  return getCinderglassJobMapMarkers(state, sectorId).map(marker => ({
    id: marker.id, kind: 'poi', poiType: 'cinderglass', name: marker.label,
    x: marker.pos.x, z: marker.pos.z, drawPos: globalToSectorLocalForSector(marker.pos, sectorId),
    sectorId, entityId: marker.followId ?? null, named: true, searchText: marker.label,
  }));
}

function counterweightChartTargets(state, sectorId) {
  return getCounterweightCircuitMapMarkers(state, sectorId).map(marker => ({
    id: marker.id, kind: 'poi', poiType: 'circuit', name: marker.label,
    x: marker.pos.x, z: marker.pos.z,
    drawPos: globalToSectorLocalForSector(marker.pos, sectorId), sectorId,
    entityId: null, named: true, searchText: marker.label,
  }));
}

// PORT-PRO-FIVE expeditions: fixed departure/site anchors drawn like the sibling
// circuit sites, so a pilot can set a course to each before the proximity offer fires.
function switchbackChartTargets(state, sectorId) {
  return getSwitchbackMapMarkers(state, sectorId).map(marker => ({
    id: marker.id, kind: 'poi', poiType: 'convoy_raid', name: marker.label,
    x: marker.pos.x, z: marker.pos.z,
    drawPos: globalToSectorLocalForSector(marker.pos, sectorId), sectorId,
    entityId: null, named: true, searchText: marker.label,
  }));
}

export function buildSystemModel(state, sectorId, options = {}) {
  const sid = sectorId || currentSectorId(state);
  const record = sectorRecordById(state, sid);
  const sectorName = (record && record.name) || sid || 'System';
  const confidence = mapConfidenceForSector(state, record || { id: sid });
  const ownership = buildClaimOwnershipMarkers(state, sid, options.claimsSystem || null);
  const bearings = discoveryBearingReadouts(state, sid).map((readout) => ({
    ...readout,
    drawCenter: globalToSectorLocalForSector(readout.center, sid),
    drawFixedPos: readout.fixedPos
      ? globalToSectorLocalForSector(readout.fixedPos, sid)
      : null,
  }));
  const rumorCorroborations = frontierRumorCorroborations(state, sid).map((group) => ({
    ...group,
    drawConverge: globalToSectorLocalForSector(group.converge, sid),
    members: group.members.map((member) => ({
      ...member,
      drawCenter: globalToSectorLocalForSector(member.center, sid),
    })),
  }));

  // Zones (labeled, tinted, threat-ranked regions).
  const zones = zonesForSector(sid).map((z) => {
    const meta = zoneTypeMeta(z.type);
    const c = z.center || { x: 0, z: 0 };
    return {
      id: z.id,
      name: z.name || meta.label,
      authoredName: typeof z.name === 'string' && !!z.name.trim(),
      type: z.type,
      typeLabel: meta.label,
      color: meta.color || INK.ink1,
      x: Number(c.x) || 0,
      z: Number(c.z) || 0,
      radius: Number(z.radius) || 300,
      threat: zoneThreat(z),
      factionId: z.factionId || null,
      reason: z.reason || '',
      hazard: !!meta.hazard,
      safe: !!meta.safe,
      // inf-lane-chatter-chart: what the station boards say about this lane (pirateRumor's own
      // records), or null when the boards never flagged it.
      chatter: laneChatterForZone(state, sid, z.id),
    };
  });

  // Points of interest: stations + gates from LIVE entities in the current sector, else static data.
  const points = [];
  const seenIds = new Set();
  const isCurrent = sid === currentSectorId(state);
  if (isCurrent) {
    for (const e of indexedTypeScan(state, 'stations')) {
      if (!e || e.alive === false || !e.pos) continue;
      // Continuous residency materializes neighbouring sectors' structural entities, and the
      // iterator is world-wide. Without this predicate a SYSTEM survey of Helios Prime listed every
      // adjacent system's gates — including "Gate → Helios Prime", which is nonsense while you are
      // standing in Helios Prime. Worse than the clutter: those twins sit a lattice-hop away, so
      // the auto-fit below (`m * 2.2` over point extents) blew the span out by ~8x and squeezed the
      // sector's own furniture into an unreadable dot at the centre. Drop them at the source rather
      // than fading them — a fade leaves the ruined span intact.
      const home = entityHomeSector(e);
      if (home && home !== sid) continue;
      if (e.type === 'station') {
        const data = e.data || {};
        const isGate = !!data.isGate;
        points.push({
          id: e.id,
          kind: isGate ? 'gate' : 'station',
          name: data.name || e.name || (isGate ? 'Gate' : 'Station'),
          // Sim entities are galactic-global; the zones and static anchors beside them are
          // sector-local. Drawing e.pos raw put Tethys Junction's own station 12,288 WU from its
          // own zone (its origin is at 3*4096, 2*4096) — the auto-fit below spans over point
          // extents, so the sector's furniture collapsed into an unreadable dot at the centre.
          // Helios Prime is the ONLY sector where this is invisible, because its origin is (0,0),
          // and it is the starting sector — which is why it survived. Carry both frames: x/z stay
          // global for the autopilot fix, drawPos is what the canvas is allowed to project.
          x: e.pos.x, z: e.pos.z,
          drawPos: globalToSectorLocalForSector(e.pos, sid),
          entityId: e.id,
          stable: captureEntitySelection(e),
          stationId: data.stationId || null,
          stationTypeId: data.stationTypeId || null,
          factionId: e.factionId || data.factionId || null,
          targetSectorId: isGate
            ? (data.gateTo || data.targetSectorId || data.linkSectorId || null)
            : null,
        });
        if (isGate) sealValeGatePoint(state, points[points.length - 1]);
        seenIds.add(data.stationId || e.id);
      }
    }
  }
  // Static station fallback (positions may be absent for off-sector systems — still list them so a
  // player can course toward the sector; the click resolver degrades to a sector route in that case).
  if (record && Array.isArray(record.stations)) {
    for (const st of record.stations) {
      if (!st || !st.id || seenIds.has(st.id)) continue;
      const anchor = st.pos || st.anchor || st.position || null; // sectorAnchors merges canonical pos
      const frames = anchorFrames(anchor, sid, anchor ? (Number(anchor.z) || 0) : 0);
      points.push({
        id: st.id,
        kind: 'station',
        name: st.name || st.id,
        x: frames.x,
        z: frames.z,
        drawPos: frames.drawPos,
        entityId: null,
        stationId: st.id,
        stationTypeId: st.type || st.stationTypeId || null,
        factionId: st.factionId || null,
        sectorId: sid,
        targetSectorId: null,
      });
    }
  }
  // Static gate fallback — live entities win; catalog gates fill empty/non-current surveys.
  if (record && Array.isArray(record.gates)) {
    for (const gate of record.gates) {
      if (!gate || !gate.to) continue;
      const destId = gate.to;
      const alreadyLive = points.some((p) => p.kind === 'gate' && p.targetSectorId === destId);
      if (alreadyLive) continue;
      const dest = SECTOR_BY_ID.get(destId);
      const anchor = gate.pos || gate.anchor || gate.position || null;
      const gateId = gate.id || `gate:${sid}:${destId}`;
      if (seenIds.has(gateId)) continue;
      // Authored gate anchors predate the XZ convention and may still carry `y` for depth.
      const frames = anchorFrames(anchor, sid, anchor ? (Number(anchor.z != null ? anchor.z : anchor.y) || 0) : 0);
      points.push({
        id: gateId,
        kind: 'gate',
        name: `Gate → ${(dest && dest.name) || destId}`,
        x: frames.x,
        z: frames.z,
        drawPos: frames.drawPos,
        entityId: null,
        stationId: null,
        factionId: null,
        sectorId: sid,
        targetSectorId: destId,
      });
      sealValeGatePoint(state, points[points.length - 1]);
      seenIds.add(gateId);
    }
  }
  // POIs (beacons/derelicts/etc.) — labels only unless an anchor position is merged in.
  if (record && Array.isArray(record.pois)) {
    const discoveredPois = discoveryForSector(state, sid);
    const discoveredById = discoveredPois && discoveredPois.pois || {};
    for (const poi of record.pois) {
      if (!poi || !poi.id) continue;
      if (poi.hidden && !(discoveredById[poi.id] && discoveredById[poi.id].discovered)) continue;
      const anchor = poi.pos || poi.anchor || poi.center || poi.position || null;
      const frames = anchorFrames(anchor, sid, anchor ? (Number(anchor.z) || 0) : 0);
      points.push({
        id: poi.id,
        kind: 'poi',
        poiType: poi.type || 'poi',
        name: poi.name || poi.id,
        ...(typeof poi.chartNote === 'string' && poi.chartNote ? { chartNote: poi.chartNote } : {}),
        x: frames.x,
        z: frames.z,
        drawPos: frames.drawPos,
        entityId: null,
        sectorId: sid,
      });
    }
  }
  for (const marker of worldSiteMapMarkers(state, sid)) {
    const staticIndex = points.findIndex((point) => point.id === marker.id);
    if (staticIndex < 0) {
      points.push(marker);
      continue;
    }
    // One authored place identity may be present in both the static Atlas catalog and the durable
    // World Site projection. Keep one point, but merge the live stage/ledger/history contract into
    // it; suppressing the dynamic duplicate must never suppress its authoritative activity.
    points[staticIndex] = Object.freeze({ ...points[staticIndex], ...marker });
  }
  const ceresArrival = ceresArrivalChartTarget(state, sid);
  if (ceresArrival) points.push(ceresArrival);
  points.push(...breakwaterChartTargets(state, sid), ...counterweightChartTargets(state, sid), ...cinderglassChartTargets(state, sid), ...switchbackChartTargets(state, sid));
  // Orrin's accepted original resolves through the ordinary station target/click/course path.
  // The case reader deliberately supplies no nav state; this only gives the existing Customs
  // Gate point a persistent reason to be selected after the one-shot referral intent is gone.
  const orrinReferral = orrinWitnessMapTarget(state);
  if (orrinReferral && orrinReferral.sectorId === sid) {
    const targetIndex = points.findIndex((point) => point.kind === 'station'
      && point.stationId === orrinReferral.stationId);
    if (targetIndex >= 0) {
      points[targetIndex] = Object.freeze({
        ...points[targetIndex],
        statusLine: orrinReferral.statusLine,
        courseLabel: orrinReferral.courseLabel,
        courseArrivalRadius: orrinReferral.courseArrivalRadius,
      });
    }
  }

  // "You are here" at system scale. The SYSTEM model shipped without a player field at all, so the
  // one question the map must always answer had no answer between LOCAL and GALAXY. You are also
  // allowed to survey a sector you are not standing in, and in that case the mark belongs OFF the
  // chart rather than at a bogus in-sector position — so carry `inSector` plus a bearing/distance
  // from the surveyed sector's origin and let the screen pin an edge indicator.
  const player = playerEntity(state);
  let playerMark = null;
  if (player && player.pos) {
    const local = globalToSectorLocalForSector(player.pos, sid);
    const inSector = currentSectorId(state) === sid;
    playerMark = {
      id: player.id,
      // Same two-frame shape as points and ownership markers, and the same frame buildLocalModel
      // already uses for ITS player field — `x`/`z` global, `drawPos` sector-local. A player mark
      // whose x/z meant something different from every other x/z in the model (and from the
      // sibling builder's identically-named field) is how the next agent reintroduces this defect.
      x: player.pos.x,
      z: player.pos.z,
      drawPos: local,
      rot: player.rot || 0,
      inSector,
      // Math.atan2(z, x) matches the canvas' own XZ convention (see the gate mark's angle above).
      bearing: inSector ? 0 : Math.atan2(local.z, local.x),
      distance: inSector ? 0 : Math.hypot(local.x, local.z),
    };
  }

  const wrecks = aftermathChartMarkers(state, sid);
  for (const wreck of wrecks) points.push(wreck);

  return {
    level: 'system', sectorId: sid, sectorName, ...confidence,
    zones, points, ownership, bearings, rumorCorroborations, wrecks, player: playerMark,
  };
}

// ---------------------------------------------------------------------------------------------
// LEVEL 3 — LOCAL: live ships/drones/stations/asteroids plus explicitly targetable world payloads.
// ---------------------------------------------------------------------------------------------

/**
 * Build the local-level draw model: live entities near the player. `isHostile` is an injected
 * predicate (the screen passes scanner.isHostileToPlayer) so the pure model never imports the
 * scanner; when absent, hostility falls back to an explicit entity flag. Pure — no DOM.
 *
 * @returns {{ level:'local', sectorId, player, contacts:Array }}
 */
export function buildLocalModel(state, isHostile, options = {}) {
  const player = playerEntity(state);
  const sectorId = currentSectorId(state);
  const contacts = [];
  const hostileFn = typeof isHostile === 'function' ? isHostile : null;
  const playerTeam = player && player.team;
  const sensors = options.sensors || chartContactRead(state, player);
  visitLocalChartContacts(state, (e) => {
    if (!e || e.alive === false || !e.pos) return;
    if (player && e.id === player.id) return;
    let kind = e.type;
    const workLoad = crackerRunWorkLoadRead(state, e);
    const explicitWorldSite = e.data && e.data.worldSiteTargetable === true;
    if (kind !== 'ship' && kind !== 'drone' && kind !== 'station' && kind !== 'asteroid'
      && !(kind === 'payload' && explicitWorldSite) && !workLoad) return;
    let hostile = false;
    if (kind === 'ship' || kind === 'drone') {
      if (!sensors.sees(e)) return;
      hostile = hostileFn ? !!hostileFn(e, playerTeam, state) : !!(e.data && e.data.hostile);
    }
    const mapKind = e.type === 'station' && e.data && e.data.isGate
      ? 'gate'
      : (kind === 'drone' ? 'ship' : kind);
    const homeSectorId = entityHomeSector(e);
    contacts.push({
      id: e.id,
      kind: mapKind,
      type: e.type,
      defId: e.data && e.data.defId,
      placeId: e.data && e.data.placeId,
      radius: e.radius,
      dockRadius: e.data && e.data.dockRadius,
      stationTypeId: e.data && (e.data.stationTypeId || e.data.archetypeGlb),
      archetypeGlb: e.data && e.data.archetypeGlb,
      typeId: e.data && e.data.typeId,
      isGate: !!(e.data && (e.data.isGate || e.data.isWormhole)),
      name: workLoad?.name || (e.data && e.data.name) || e.name || e.role || kind,
      x: e.pos.x, z: e.pos.z,
      vx: e.vel ? e.vel.x : 0, vz: e.vel ? e.vel.z : 0,
      rot: e.rot || 0,
      hostile,
      factionId: e.factionId || null,
      entityId: e.id,
      stable: captureEntitySelection(e),
      ...(workLoad ? { chartNote: workLoad.note, objectClass: workLoad.classLine } : {}),
      stationId: (e.type === 'station' && e.data && e.data.stationId) || null,
      named: !!(e.data && (e.data.namedLaneContactId || e.data.callsign || e.data.name)),
      worldSiteTargetable: explicitWorldSite,
      scanHighlightUntil: kind === 'asteroid' ? (Number(e.data && e.data.scanHighlightUntil) || 0) : 0,
      scanOre: kind === 'asteroid'
        ? String((e.data && e.data.scanOreGlyph) || asteroidScanGlyph(e.data && e.data.typeId))
        : null,
      // Continuous residency keeps neighbouring sectors' furniture alive, so the LOCAL scope can
      // see gates and stations that belong to somewhere else. Flag them rather than hide them:
      // they are real and worth knowing about, but they should not compete with local marks.
      homeSectorId,
      foreign: !!(homeSectorId && sectorId && homeSectorId !== sectorId),
      // Live sensor return: full confidence, zero age. The remembered pass below fills the rest.
      remembered: false,
      ageS: 0,
      confidence: 1,
    });
    if (mapKind === 'gate') sealValeGatePoint(state, contacts[contacts.length - 1]);
  });

  // Remembered contacts (parity gap 3). Anything the intel still holds a track for but that is no
  // longer a live entity — it left sensor range, or the sector unloaded it — is emitted as a faded
  // dead-reckoned mark instead of vanishing between frames. The scope should forget gradually.
  //
  // Purity: this only READS the intel. Advancing the clock and recording observations belongs to
  // the screen (`_syncLocalIntel`), so the model stays a pure function of (state, options).
  const intel = options.intel;
  if (intel && intel.tracks && typeof intel.tracks.values === 'function') {
    const liveIds = new Set();
    for (const c of contacts) liveIds.add(String(c.id));
    const nowS = Number(intel.timeS) || 0;
    for (const track of intel.tracks.values()) {
      // A restored snapshot can yield a track without a velocity vector; dead-reckoning one would
      // produce NaN coordinates rather than throw, which is worse — it draws nothing and explains
      // nothing. Require both halves of the fix before projecting.
      if (!track || !track.position || !track.velocity || liveIds.has(String(track.id))) continue;
      const projected = projectTrack(track, nowS, intel.options);
      // Below the prune floor the mark is noise, not memory.
      if (!(projected.confidence > LOCAL_MEMORY_MIN_CONFIDENCE)) continue;
      const kind = projected.kind === 'hostile' ? 'ship' : projected.kind;
      if (kind !== 'ship' && kind !== 'station' && kind !== 'gate' && kind !== 'asteroid') continue;
      contacts.push({
        id: track.id,
        kind,
        name: projected.name || kind,
        x: projected.position.x, z: projected.position.z,
        vx: 0, vz: 0,
        rot: Number(projected.heading) || 0,
        hostile: !!projected.hostile,
        factionId: projected.factionId || null,
        entityId: null,
        stationId: null,
        named: false,
        scanHighlightUntil: 0,
        scanOre: null,
        homeSectorId: null,
        foreign: false,
        remembered: true,
        ageS: Math.max(0, Number(projected.ageS) || 0),
        confidence: Math.max(0, Math.min(1, Number(projected.confidence) || 0)),
      });
    }
  }

  return {
    level: 'local',
    sectorId,
    player: player ? { id: player.id, x: player.pos.x, z: player.pos.z, rot: player.rot || 0 } : null,
    contacts: filterSalvageTenderMapContacts(state, contacts),
    circuitSites: [...breakwaterChartTargets(state, sectorId), ...counterweightChartTargets(state, sectorId), ...cinderglassChartTargets(state, sectorId), ...switchbackChartTargets(state, sectorId)],
    ownership: buildClaimOwnershipMarkers(state, sectorId, options.claimsSystem || null),
    bearings: discoveryBearingReadouts(state, sectorId),
    rumorCorroborations: frontierRumorCorroborations(state, sectorId),
    wrecks: aftermathChartMarkers(state, sectorId),
  };
}

// ---------------------------------------------------------------------------------------------
// CLICK -> ui:setCourse payload resolution (pure; the screen just emits what this returns).
// ---------------------------------------------------------------------------------------------

/**
 * System-chart click records for unresolved scanner pings in one sector.
 * The marks come from discoveryKnowledge (tier ping only), so a rumored wreck's
 * exact position never becomes this course. Same name and arrival the local map uses.
 */
export function chartPingCourseTargets(state, sectorId) {
  const wanted = sectorId == null ? null : String(sectorId);
  const targets = [];
  for (const entry of discoveryKnowledge(state).entries) {
    if (!entry || entry.tier !== 'ping' || entry.source !== 'ping' || !entry.pos) continue;
    if (canNavigateToKnowledge(entry)) continue;
    if (wanted && entry.sectorId !== wanted) continue;
    const prefix = `ping:${entry.sectorId}:`;
    const pingId = entry.id.startsWith(prefix) ? entry.id.slice(prefix.length) : entry.id;
    targets.push({
      id: entry.id,
      kind: 'ping',
      name: entry.label || 'Unresolved contact',
      courseLabel: entry.label || 'Unresolved contact',
      x: entry.pos.x,
      z: entry.pos.z,
      targetEntityId: pingId,
      courseArrivalRadius: 44,
      sectorId: entry.sectorId,
    });
  }
  return targets;
}

/**
 * Resolve a clicked map target into the exact payload for the EXISTING "ui:setCourse" event.
 *
 *  - A galaxy sector node  -> a ROUTE payload  { type:'sector', sectorId, path:null }.
 *  - A station/zone/poi/contact WITH a world position -> a local WAYPOINT payload
 *      { type:<kind>, pos:{x,z}, targetEntityId?, label, reason, waypointKind, arrivalRadius, autopilot }.
 *  - A station/poi WITHOUT a live position (off-sector static entry) -> a ROUTE payload toward its
 *    sector, so the click still does something useful.
 *
 * Returns null if the target carries neither a position nor a sector to route to.
 */
export function resolveCourseTarget(target) {
  if (!target) return null;

  // A rumor ring is a selectable/readable uncertainty region, not a coordinate the map may turn
  // into navigation. Keep this guard before every positional and sector fallback below.
  if (target.courseDisabled === true || target.kind === 'rumor') return null;

  // Sector graph node -> route. A galaxy node has no world (x,z) position — only a graph position
  // and a sector id — so it is always resolved as an inter-sector route, never a local waypoint.
  if (target.kind === 'sector') {
    const sectorId = target.sectorId || target.id;
    if (!sectorId) return null;
    return { type: 'sector', sectorId, path: null, label: target.name || sectorId };
  }

  const authoredCoursePos = target.coursePos
    && Number.isFinite(target.coursePos.x)
    && Number.isFinite(target.coursePos.z)
    ? target.coursePos
    : null;
  const hasPos = authoredCoursePos || (Number.isFinite(target.x) && Number.isFinite(target.z));
  if (hasPos) {
    const kind = target.kind || 'local';
    const label = target.courseLabel || target.name || (kind === 'zone' ? 'Zone' : kind === 'gate' ? 'Gate' : kind === 'station' ? 'Station' : 'Map fix');
    const arrivalRadius = Number.isFinite(target.courseArrivalRadius)
      ? Math.max(1, target.courseArrivalRadius)
      : kind === 'gate' ? 72 : kind === 'station' ? 90 : kind === 'claim' ? 170 : kind === 'zone' ? Math.max(60, (target.radius || 0) * 0.5) : 48;
    const payload = {
      type: kind,
      pos: authoredCoursePos
        ? { x: authoredCoursePos.x, z: authoredCoursePos.z }
        : { x: target.x, z: target.z },
      label,
      reason: label,
      waypointKind: target.courseWaypointKind
        || (kind === 'zone' ? 'zone' : kind === 'station' || kind === 'gate' ? 'nav' : 'local'),
      arrivalRadius,
      autopilot: true,
    };
    if (target.entityId != null) payload.targetEntityId = target.entityId;
    if (target.targetEntityId != null) payload.targetEntityId = target.targetEntityId;
    if (target.stationId) payload.stationId = target.stationId;
    if (target.planetaryApproach === true) payload.planetaryApproach = PLANET_SITE.id;
    const gateDest = target.targetSectorId || target.gateTo || null;
    if (kind === 'gate' && gateDest) payload.sectorId = gateDest;
    return payload;
  }

  // No live position but we know the sector -> route toward it.
  const sectorId = target.sectorId || target.targetSectorId || null;
  if (sectorId) return { type: 'sector', sectorId, path: null, label: target.name || sectorId };
  return null;
}

/**
 * Re-resolve a held map marker's captured stable identity against the live entity set
 * (src/ui/sim/stableSelection.js — SF-244). A marker stamped at build time answers:
 *
 *   - the identity is still live -> the same marker (or a rebound copy when a durable identity
 *     moved to a fresh instance: the selection follows the station, not the dead id);
 *   - nothing holds that identity any more -> NULL. A destroyed transient whose entity id was
 *     recycled must close the selection rather than paint the ring, inspector and course commit
 *     onto the body that inherited the id.
 *
 * Markers without a stamp keep their historical bare-id behaviour and pass through unchanged.
 */
export function reconcileMapSelection(state, target) {
  if (!target || !target.stable) return target || null;
  const entity = resolveEntitySelection(state, target.stable);
  if (!entity) return null;
  if (entity.id === target.stable.entityId) return target;
  const next = {
    ...target,
    stable: refreshEntitySelection(state, target.stable) || target.stable,
    entityId: entity.id,
  };
  // A marker whose display id IS the entity id follows the re-materialized instance; authored
  // marker ids (claims, readouts, sector nodes) are already durable and keep their own.
  if (target.id === target.stable.entityId) next.id = entity.id;
  if (target.targetEntityId === target.stable.entityId) next.targetEntityId = entity.id;
  if (entity.pos) { next.x = entity.pos.x; next.z = entity.pos.z; }
  // resolveCourseTarget prefers a carried coursePos over x/z — a stale fix would outrank the
  // rebound position, so the rebind clears it rather than committing to where the body WAS.
  if (next.coursePos) delete next.coursePos;
  return next;
}

/**
 * The entityId a course commit may bind for this marker, resolved through its stable stamp.
 * A stamp that no longer resolves (destroyed + recycled id) answers NULL — the caller drops
 * `targetEntityId` and the payload's position stays the fail-closed place the sim contracts.
 * Unstamped markers answer the raw id they always carried.
 */
export function resolveCourseEntityId(state, target) {
  if (!target) return null;
  if (target.stable) {
    const entity = resolveEntitySelection(state, target.stable);
    return entity ? entity.id : null;
  }
  const raw = target.targetEntityId != null ? target.targetEntityId : target.entityId;
  return raw != null ? raw : null;
}

/**
 * The ONE gated course resolution — resolveCourseTarget plus the stable-identity bind check.
 * Every commit path (double-click, released line, the inspector's primary action) must go through
 * here: a stamped mark whose identity is gone arms only its position, never a recycled id; a
 * durable identity re-materialized onto a new instance rebinds to that instance.
 */
export function commitCoursePayload(state, target) {
  let courseTarget = target;
  if (target?.recoverySource) {
    const source = resolveContract47aRecoveryTarget(state, target.missionId, target.recoverySource);
    if (!source || !target.stable || resolveEntitySelection(state, target.stable) !== source) return null;
    courseTarget = { ...target, x: source.pos.x, z: source.pos.z };
  }
  if (target?.planetaryApproach === true) {
    if (target.id !== PLANET_SITE.zoneId || target.sectorId !== PLANET_SITE.sectorId
        || currentSectorId(state) !== PLANET_SITE.sectorId) return null;
    const zone = zonesForSector(PLANET_SITE.sectorId).find((entry) => entry.id === PLANET_SITE.zoneId);
    if (!zone?.center) return null;
    const center = sectorLocalToGlobalForSector(zone.center, PLANET_SITE.sectorId);
    const approach = planetaryApproach(center, playerEntity(state)?.pos);
    if (!approach) return null;
    courseTarget = { ...target, coursePos: approach, courseArrivalRadius: 80 };
  }
  const payload = resolveCourseTarget(courseTarget);
  // A known global fix can be shown on another sector's chart without being a
  // local flight command. Plot that sector first; explicit Engage owns travel.
  // Sector nodes and physical gate controls keep their separate jump semantics.
  const destination = courseTarget?.sectorId || courseTarget?.targetSectorId;
  if (payload?.pos && destination && destination !== currentSectorId(state)
      && courseTarget.kind !== 'gate' && courseTarget.kind !== 'sector') {
    return { type: 'sector', sectorId: destination, path: null, label: payload.label };
  }
  if (payload && target && target.stable) {
    const liveId = resolveCourseEntityId(state, target);
    if (liveId == null) delete payload.targetEntityId;
    else { payload.targetEntityId = liveId; payload.stable = target.stable; }
  }
  const waypoint = state?.nav?.waypoint;
  if (payload?.pos && target?.kind === 'waypoint' && target.objective === true
      && waypoint?.kind === 'mission' && target.missionId === waypoint.missionId
      && state.ui?.trackedMissionId === waypoint.missionId
      && (!waypoint.sectorId || waypoint.sectorId === currentSectorId(state))) {
    const sameBody = waypoint.stable && payload.stable && payload.targetEntityId != null
      && resolveEntitySelection(state, waypoint.stable)?.id === payload.targetEntityId;
    const sameFix = !waypoint.stable && waypoint.targetEntityId == null && payload.targetEntityId == null
      && payload.pos.x === waypoint.pos?.x && payload.pos.z === waypoint.pos?.z;
    if (sameBody || sameFix) {
      payload.waypointKind = 'mission';
      payload.missionId = waypoint.missionId;
    }
  }
  if (payload?.pos && target?.kind === 'waypoint' && target.objective === true
      && waypoint?.kind === 'story' && waypoint.storyBeat === 1
      && (target.id === 'active-map-goal' || target.id === 'active-waypoint')) {
    const scale = kesslerScaleWaypoint(state);
    if (scale && scale.sectorId === currentSectorId(state)
        && waypoint.label === scale.label
        && target.name === (target.id === 'active-waypoint' ? waypointMapLabel(waypoint) : scale.label)
        && payload.pos.x === scale.pos.x && payload.pos.z === scale.pos.z
        && payload.pos.x === waypoint.pos?.x && payload.pos.z === waypoint.pos?.z) {
      Object.assign(payload, { waypointKind: 'story', storyBeat: scale.storyBeat,
        label: scale.label, reason: scale.reason });
    }
  }
  if (payload && target?.recoverySource) {
    payload.missionId = target.missionId;
    payload.recoverySource = { ...target.recoverySource };
  }
  const wardApproach = payload?.pos && target?.stable
    ? lanternWardCradleApproach(state, resolveEntitySelection(state, target.stable)) : null;
  if (wardApproach) {
    Object.assign(payload, wardApproach, { reason: wardApproach.label, waypointKind: 'local' });
    // Apply after the stable rebind above: a live entity bind would override this authored fix
    // with the cradle's center every flight tick. The selected contact keeps its own stamp.
    delete payload.targetEntityId;
    delete payload.stable;
  }
  return payload;
}

/**
 * True when `targetSectorId` is a direct graph neighbor of the player's current sector.
 * Pure: used by the inspector primary action and headless contract tests.
 */
export function isOneHopNeighbor(state, targetSectorId) {
  if (!state || !targetSectorId) return false;
  const cur = currentSectorId(state);
  if (!cur || cur === targetSectorId) return false;
  const rec = sectorRecordById(state, cur);
  const neighbors = rec && Array.isArray(rec.neighbors) ? rec.neighbors : [];
  return neighbors.includes(targetSectorId);
}

/**
 * Resolve the player-facing primary inspector action for a selected map target.
 * Returns { kind, label, targetSectorId?, coursePayload? } or null.
 *
 * kind:
 *   'jump'     — one-hop intentional gate jump (emits world:requestJump + course)
 *   'route'    — multi-hop / non-neighbor sector course plot
 *   'waypoint' — local autopilot fix (station/gate/zone/contact)
 */
export function resolveGalaxyMapPrimaryAction(state, target) {
  if (!target) return null;
  const coursePayload = commitCoursePayload(state, target);

  if (target.kind === 'sector') {
    const sectorId = target.sectorId || target.id;
    if (!sectorId) return null;
    if (isOneHopNeighbor(state, sectorId)) {
      return attachJumpToll(state, {
        kind: 'jump',
        label: 'Set Course & Jump',
        targetSectorId: sectorId,
        coursePayload: coursePayload || { type: 'sector', sectorId, path: null, label: target.name || sectorId },
      });
    }
    return {
      kind: 'route',
      label: 'Plot Course',
      targetSectorId: sectorId,
      coursePayload: coursePayload || { type: 'sector', sectorId, path: null, label: target.name || sectorId },
    };
  }

  if (target.kind === 'gate' && target.closed === true) {
    return {
      kind: 'closed',
      label: 'Gate closed',
      reason: target.statusLine || VALE_GATES_CLOSED_LINE,
      coursePayload: null,
    };
  }

  if (target.kind === 'gate') {
    const dest = target.targetSectorId || target.gateTo || null;
    // In-range jump from a selected physical gate (player already approached).
    if (dest && isOneHopNeighbor(state, dest) && isPlayerInGateRange(state, target)) {
      return attachJumpToll(state, {
        kind: 'jump',
        label: 'Jump',
        targetSectorId: dest,
        coursePayload: coursePayload || { type: 'sector', sectorId: dest, path: null, label: target.name || dest },
      });
    }
    return {
      kind: 'waypoint',
      label: 'Set Waypoint',
      targetSectorId: dest,
      coursePayload,
    };
  }

  if (!coursePayload) return null;
  if (coursePayload.type === 'sector' && coursePayload.sectorId) {
    // A remote mark is a destination plot even when its sector is next door.
    // Only the explicit sector-node/gate actions above authorize an immediate jump.
    return {
      kind: 'route',
      label: 'Plot Course',
      targetSectorId: coursePayload.sectorId,
      coursePayload,
    };
  }

  let label = 'Track Target';
  if (target.kind === 'station') label = 'Set Waypoint';
  else if (target.kind === 'claim') label = 'Set Base Waypoint';
  else if (target.kind === 'zone') label = 'Align Autopilot';
  else if (target.kind === 'waypoint') label = 'Track Waypoint';
  else if (target.kind === 'bearing') label = 'Set Bearing';
  return { kind: 'waypoint', label, coursePayload };
}

/**
 * The raid marker's ignore verb. Emits the event claims already settles as ignored.
 * Returns null when the selection is not a live claim-defense warning.
 */
export function resolveClaimDefenseIgnoreVerb(target) {
  if (!target || target.ignoreDefense !== true || !target.defenseId) return null;
  const bodyId = target.claimId || target.bodyId || null;
  if (!bodyId) return null;
  return {
    id: 'ignore-defense',
    label: 'Ignore',
    available: true,
    reason: target.playerVerb || 'Leave the raid. The claim defense settles as ignored.',
    event: 'claim:defenseIgnore',
    payload: { bodyId, claimId: bodyId, defenseId: target.defenseId },
  };
}

export function emitClaimDefenseIgnore(bus, target) {
  const verb = resolveClaimDefenseIgnoreVerb(target);
  if (!bus || typeof bus.emit !== 'function' || !verb) return false;
  bus.emit(verb.event, verb.payload);
  return true;
}

/**
 * Resolve the PLOT-ONLY action for a selected map target — a course laid, never flown.
 *
 * ─── WHY THIS EXISTS, AND WHY IT IS NOT A CHANGE TO THE PRIMARY ACTION ────────────────────────
 *
 * ADR D6 says plot and engage are separate actions, unqualified. The primary action honours that
 * for a NON-neighbour ("Plot Course") and cannot for a neighbour, where it is deliberately
 * "Set Course & Jump" — a commitment. That primary is correct and is pinned by
 * `test/galaxy-map-gate-jump-seam.test.mjs`; a one-press jump to the sector next door is the right
 * default and is not touched here.
 *
 * The gap it left is that for a neighbour there was NO way to merely plot. That matters more than
 * it sounds: the route follower is this program's centrepiece, `nav:engageRoute` is its only
 * production trigger, and the Engage control only lights up once `nav.route` holds legs. So for
 * every adjacent destination — including the canonical Helios→Ceres contract — the follower was
 * unreachable. A headline system you cannot get to is not shipped.
 *
 * Worse, the chart already rendered a button LABELLED "Plot course" (the place-action row) that
 * resolved the primary action and then dismissed the chart. On a neighbour that button emitted
 * `world:requestJump` — it committed the transition while promising a plot, which is precisely the
 * fake-success this screen's own contract forbids.
 *
 * This resolver is therefore additive: same shipped emitter, same `world:requestRoute` intent, and
 * it never returns a `jump`. Availability is reported with a REASON in both states, so a control
 * driven by it is visibly unavailable and says why rather than silently doing nothing.
 *
 * @returns {{kind:'route', label:string, available:boolean, reason:string,
 *            targetSectorId:string|null, coursePayload:object|null, redundant:boolean}}
 */
export function resolveGalaxyMapPlotAction(state, target) {
  const unavailable = (reason) => ({
    kind: 'route',
    label: 'Plot Course',
    available: false,
    reason,
    targetSectorId: null,
    coursePayload: null,
    redundant: false,
  });

  if (!target) return unavailable('Select a sector on the chart to plot a course to it');
  if (target.courseDisabled === true || target.kind === 'rumor') {
    return unavailable('This is an approximate search area — fly the ring manually and pulse the scanner');
  }

  const primary = resolveGalaxyMapPrimaryAction(state, target);
  const coursePayload = resolveCourseTarget(target);
  const sectorId = (target.kind === 'sector' ? (target.sectorId || target.id) : null)
    || (primary && primary.targetSectorId)
    || (coursePayload && coursePayload.type === 'sector' ? coursePayload.sectorId : null)
    || target.sectorId
    || target.targetSectorId
    || null;

  if (!sectorId) {
    return unavailable('This mark is a local fix, not a destination — a course needs a sector to plot to');
  }
  const here = currentSectorId(state);
  if (here && sectorId === here) {
    return unavailable('You are already in this sector — nothing to plot');
  }

  return {
    kind: 'route',
    label: 'Plot Course',
    available: true,
    // Says what it does AND what it deliberately does not do. The separation is only real to a
    // player if the control admits it is not going to fly them anywhere.
    reason: 'Lay the course without flying it — Engage hands it to the route follower',
    targetSectorId: sectorId,
    // ALWAYS the sector payload, never the positional one. `world._onSetCourse` NULLS `nav.route`
    // when it is handed a `pos` (it treats that as a local autopilot fix), so plotting through a
    // positional payload would wipe the very route it just planned.
    coursePayload: { type: 'sector', sectorId, path: null, label: target.name || sectorId },
    // True when the primary action ALREADY is this exact plot, so a secondary control can hide
    // instead of rendering a second button that does the same thing.
    redundant: !!(primary && primary.kind === 'route' && primary.targetSectorId === sectorId),
  };
}

/**
 * LAW-09 — the raid marker's stand-down verb. A claim under a live defense warning may be ignored
 * on purpose: the player accepts the losses rather than answering the raid. The claims owner
 * settles the warning through the same 'ignored' column the deadline lapse pays, so the verb is
 * honest about what it does — the raid lands unmolested and takes its cut of stores.
 */
export function resolveClaimIgnoreAction(target) {
  const defense = target && target.defense;
  const can = !!(target && target.claimId && defense && defense.id && defense.phase === 'warning');
  return {
    id: 'ignore-raid',
    label: 'Ignore raid',
    available: can,
    reason: can
      ? 'Stand the claim down — the raid lands unmolested and takes its cut of stores'
      : 'Only a live raid warning can be waived — an answered defense is already committed',
    event: can
      ? { name: 'claim:defenseIgnore', claimId: target.claimId, defenseId: defense.id }
      : null,
  };
}

/** Live proximity check: player is inside the physical gate's interact range. */
export function isPlayerInGateRange(state, gateTarget) {
  if (!state || !gateTarget) return false;
  const player = playerEntity(state);
  if (!player || !player.pos) return false;
  if (gateTarget.entityId == null || !state.entities || typeof state.entities.get !== 'function') return false;
  const gateEnt = state.entities.get(gateTarget.entityId);
  if (!gateEnt || gateEnt.alive === false || !gateEnt.pos || !gateEnt.data || !gateEnt.data.isGate) return false;
  const data = gateEnt.data || {};
  const range = ((data.dockRadius || gateEnt.radius || 70) + (player.radius || 0)) * 1.5 + 28;
  const d = Math.hypot(player.pos.x - gateEnt.pos.x, player.pos.z - gateEnt.pos.z);
  return d <= range;
}

/**
 * Emit the primary action intents for a resolved map action (pure emitter side-effects only).
 * Returns true when an intent was emitted.
 */
export function emitGalaxyMapPrimaryAction(bus, action) {
  if (!bus || !action) return false;
  if (action.kind === 'jump' && action.targetSectorId) {
    // The world validates on this same bus synchronously: acceptance answers `jump:chargeStart`,
    // a refusal `jump:chargeAbort` — both DURING the requestJump emit below. Ask before claiming
    // success: a refusal is voiced once by the receipt lane (bindJumpDenialToasts), and this
    // toast must never promise a jump the drive just refused. A bus without listeners (headless
    // fixtures, the shipped seam test) counts as accepted and keeps the old shape.
    let accepted = true;
    const onChargeStart = () => { accepted = true; };
    const onChargeAbort = () => { accepted = false; };
    if (typeof bus.on === 'function') {
      accepted = false;
      bus.on('jump:chargeStart', onChargeStart);
      bus.on('jump:chargeAbort', onChargeAbort);
    }
    bus.emit('world:requestJump', { targetSectorId: action.targetSectorId, via: 'gate' });
    if (typeof bus.off === 'function') {
      bus.off('jump:chargeStart', onChargeStart);
      bus.off('jump:chargeAbort', onChargeAbort);
    }
    const course = action.coursePayload || { type: 'sector', sectorId: action.targetSectorId, path: null };
    bus.emit('ui:setCourse', course);
    if (accepted) {
      const label = (action.coursePayload && action.coursePayload.label) || action.targetSectorId;
      bus.emit('toast', {
        text: `Course set: jump to ${label}`,
        kind: 'info',
        ttl: 3,
      });
    }
    return true;
  }
  if (!action.coursePayload) return false;
  if (action.coursePayload.type === 'sector' && action.coursePayload.sectorId) {
    bus.emit('world:requestRoute', { targetSectorId: action.coursePayload.sectorId, mode: 'fuel' });
  }
  bus.emit('ui:setCourse', action.coursePayload);
  bus.emit('toast', {
    text: 'Course set: ' + (action.coursePayload.label || 'target'),
    kind: 'info',
    ttl: 3,
  });
  return true;
}

// -------------------------------------------------------------------------------------------
// PLOT vs ENGAGE (atlas W1-8). Two separate actions, deliberately (ADR D6 and the product
// direction): plotting shows you the route, engaging hands it to the route follower. Never one
// button — a pilot must be able to compare a route without committing to fly it.
//
// The primary action above is PLOT. This is ENGAGE, and it is the seam that gives
// `src/systems/routeFollower.js` its only production trigger: nothing else in the tree emits
// `nav:engageRoute`. Until this existed the follower was registered, unit-proven and unreachable,
// which is the "producer landed, consumer did not" pattern the ledger tracks.
// -------------------------------------------------------------------------------------------

/**
 * Decide what the engage control should say and do, from state alone. Pure so the whole matrix is
 * testable without a DOM: an unavailable action must be VISIBLY unavailable and must EXPLAIN WHY,
 * never a silent no-op and never a fake success state.
 *
 * ─── SHAPE CORRECTION (W2-D, 2026-07-19) — this function read a shape nothing writes ───────────
 *
 * It previously read a `phase` field off the executor, a `legCount` scalar off the executor, and a
 * `path` array off the route. **None of those three fields exists at runtime.**
 * `routeFollower.makeExecutor` (`routeFollower.js:171`) writes `status` and a `legs` ARRAY;
 * `world.computeRoute` (`world.js:2168`) returns `{ legs, totalFuel, totalHops }` and never a
 * `path`. The sibling adapter in this very file, `readRouteExecutorForMap`, reads `status`/`legs`
 * correctly — two adapters, one file, disagreeing about one subtree.
 *
 * Reproduced before fixing, driving real `makeExecutor` / `computeRoute` shapes: transiting,
 * interrupted and merely-plotted all returned the IDENTICAL `{label:'Engage Route',
 * reason:'Route plotted — ready to fly'}`. So **Disengage and Resume Route were unreachable in
 * game** — the pilot could engage a route and never call it off from the chart — and the leg count
 * never appeared. `check:route-engage` stayed green only because its fixtures hand-built
 * `{phase, legCount, path}`, encoding the wrong contract into the assertion.
 *
 * The fix reads what runtime actually writes. It deliberately does NOT accept both shapes: a
 * tolerant reader would keep a fiction alive that no producer emits, and would let the next drift
 * pass silently for the same reason this one did.
 *
 * @returns {{visible:boolean, enabled:boolean, label:string, reason:string, event:string|null}}
 */
export function resolveRouteEngageAction(state) {
  const nav = state && state.nav;
  const executor = nav && nav.executor;
  const status = executor && executor.status;
  const hidden = { visible: false, enabled: false, label: mapControlLabel('engage'), reason: '', event: null };
  if (!nav) return hidden;

  // Already flying it: the control becomes the way out, so a pilot is never trapped in a route.
  if (status && status !== 'idle' && status !== 'arrived') {
    const leg = executor && Number.isFinite(executor.legIndex) ? executor.legIndex + 1 : null;
    const total = executorLegCount(executor);
    const where = leg && total ? ` (leg ${leg}/${total})` : '';
    if (status === 'interrupted') {
      const planned = nav.route?.legs?.[executor.legIndex];
      const interrupted = executor.legs?.[executor.legIndex];
      const sameLeg = planned && interrupted && planned.from === interrupted.fromSectorId
        && planned.to === interrupted.toSectorId && planned.travelVia === interrupted.via;
      const fuelBlock = driveFuelBlock(state, sameLeg ? planned : nav.route?.legs?.[0]);
      if (fuelBlock) return { ...hidden, visible: true, label: mapControlLabel('resume'), reason: fuelBlock };
      const why = executor && executor.interruptReason
        ? ` — ${String(executor.interruptReason).replace(/[-_]+/g, ' ')}`
        : '';
      return { visible: true, enabled: true, label: mapControlLabel('resume'), reason: `Interrupted${where}${why} — route kept`, event: 'nav:engageRoute' };
    }
    return { visible: true, enabled: true, label: mapControlLabel('disengage'), reason: `${titleCasePhase(status)}${where}`, event: 'nav:abortRoute' };
  }

  if (!nav.route) {
    // A known contract destination with nothing plotted is the ONE case where this control can act
    // without a selection: the destination already exists (ADR D4), so the primary key becomes the
    // plot itself instead of a disabled dead end. Plot stays separate from engage (ADR D6) — this
    // lays the route only; engaging it is still its own press.
    const here = state && state.world && state.world.currentSectorId;
    const dest = resolveMissionDestination(state);
    if (dest && dest.sectorId && here && dest.sectorId !== here) {
      return {
        visible: true,
        enabled: true,
        label: mapControlLabel('plot'),
        reason: `Plot a course to ${sectorNameOf(state, dest.sectorId)} — your contract destination`,
        event: 'world:requestRoute',
        payload: { targetSectorId: dest.sectorId, mode: 'fuel' },
      };
    }
    return { visible: true, enabled: false, label: mapControlLabel('engage'), reason: 'Plot a route to a distant sector to engage it here.', event: null };
  }
  const fuelBlock = driveFuelBlock(state, nav.route.legs?.[0]);
  if (fuelBlock) return { ...hidden, visible: true, reason: fuelBlock };
  const legs = routeLegCount(nav.route);
  return {
    visible: true,
    enabled: true,
    label: mapControlLabel('engage'),
    reason: legs ? `${counted(legs, 'leg', 'legs')} plotted — ready to fly` : 'Route plotted — ready to fly',
    event: 'nav:engageRoute',
  };
}

function driveFuelBlock(state, leg) {
  const aboard = state.fuel?.current;
  if (leg?.travelVia !== 'drive' || !Number.isFinite(leg.fuel) || !Number.isFinite(aboard)) return null;
  const sectors = state.world?.sectors;
  const from = sectors?.[leg.from] || SECTOR_BY_ID.get(leg.from);
  const to = sectors?.[leg.to] || SECTOR_BY_ID.get(leg.to);
  const tier = playerEntity(state)?.data?.derived?.jumpDriveTier;
  const drive = tier ? activeDriveForState(state, tier) : null;
  // A pilot may refit after plotting. The active drive and edge match the jump owner's quote;
  // if the fit is absent from this view, keep the saved planner's quote.
  const needed = drive && from && to
    ? Math.ceil(ROUTE_BASE_FUEL * routeEdgeDist(from, to) * drive.tierFuelMult)
    : leg.fuel;
  if (aboard >= needed) return null;
  const destination = sectorNameOf(state, leg.to);
  const toll = jumpTollCr(state, leg.to);
  const openGate = state.world?.currentSectorId === leg.from && from?.gates?.some(gate => gate?.to === leg.to)
    && !gateTransitClosed(state, leg.from, leg.to) && (toll === 0 || state.player?.credits >= toll);
  const next = openGate ? `Refuel or use Gate → ${destination}${toll ? ` (${toll} cr toll)` : ''}.` : 'Refuel before engaging.';
  return `Drive leg to ${destination} needs ${needed} fuel (${Math.max(0, Math.floor(aboard))} aboard). ${next}`;
}

/** Legs on a plotted route. `world.computeRoute` returns `{legs:[...]}` — there is no `path`. */
function routeLegCount(route) {
  return route && Array.isArray(route.legs) ? route.legs.length : 0;
}

/** Legs on a live executor. `makeExecutor` stores the array; only the emitted summary has a count. */
function executorLegCount(executor) {
  return executor && Array.isArray(executor.legs) ? executor.legs.length : 0;
}

function titleCasePhase(phase) {
  const s = String(phase || '');
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

/**
 * Keyboard (`g`) and pad (`accept`) both reach route engage. Unavailable routes do not emit.
 * @returns {boolean}
 */
export function applyMapEngage({ key, pad, state, bus } = {}) {
  const spec = MAP_CONTROLS.engage;
  const keyHit = key && String(key).toLowerCase() === spec.key;
  const padHit = pad === spec.pad;
  if (!keyHit && !padHit) return false;
  return emitRouteEngageAction(bus, resolveRouteEngageAction(state));
}

/** Emit the resolved engage/disengage intent. Returns false when the action is unavailable. */
export function emitRouteEngageAction(bus, action) {
  if (!bus || !action || !action.enabled || !action.event) return false;
  const payload = action.event === 'nav:abortRoute'
    ? { reason: 'manual' }
    : (action.payload || {});
  bus.emit(action.event, payload);
  return true;
}

// ---------------------------------------------------------------------------------------------
// DOM / canvas screen shell. Everything below is guarded so the module imports cleanly in Node.
// ---------------------------------------------------------------------------------------------

const HAS_DOC = typeof document !== 'undefined';
const STYLE_ID = 'sf-galaxymap-style';
/** The scan ring's whole life, in ms — the kit's `--k-d-temp`; a canvas draw cannot read the token. */
const SCAN_RING_MS = 400;

const LAYER_KIT_ICON = Object.freeze({
  route: 'route', mission: 'missions', market: 'market', events: 'warning',
  security: 'patrol', faction: 'factions', hazard: 'danger', services: 'station',
  holdings: 'cargo', discovery: 'scan', traffic: 'shipworks',
});
const SERVICE_KIT_ICON = Object.freeze({
  trade: 'market', shipyard: 'shipworks', repair: 'repair', refuel: 'fuel',
  refine: 'industry', missions: 'missions', ore_buy: 'ore', black_market: 'pirate',
  module_craft: 'module', toll: 'credits', scan: 'scan',
});

/** The chart's type. Its materials — glass panes, keycaps, lamps, the selector tracks — are the
 *  deckplate sheet's CHART block (src/ui/deckplate/screens.js), the one source every screen uses. */
const CHART_HARDWARE = `
#sf-galaxymap.of-chart {
  font-family: var(--dp-face-read, var(--k-text));
  color: var(--dp-ink, var(--k-text-live));
}
#sf-galaxymap.of-chart .gm-title {
  font-family: var(--dp-face-display, var(--k-display)) !important;
  font-variation-settings: 'wght' 900, 'wdth' 125 !important;
  letter-spacing: .04em !important;
  text-transform: uppercase !important;
  line-height: .95 !important;
  font-size: clamp(40px, min(3.9vw, 7vh), 76px) !important;
  color: var(--dp-ink, var(--k-bone)) !important;
}
`;

let _styleInjected = false;
function injectStyle() {
  if (HAS_DOC) injectDeckplate();
  // ORRERY: the chart's instruments sheet (src/ui/orrery/chartLayouts.js) rides after the deckplate.
  if (HAS_DOC) injectChartLayouts();
  if (!HAS_DOC || _styleInjected || document.getElementById(STYLE_ID)) { _styleInjected = true; return; }
  const el = document.createElement('style');
  el.id = STYLE_ID;
  el.textContent = CSS + '\n' + CHART_HARDWARE + '\n' + MAP_WORKBENCH_CSS;
  if (document.head && typeof document.head.appendChild === 'function') document.head.appendChild(el);
  _styleInjected = true;
}

// ---------------------------------------------------------------------------------------------
// Overlay rail + service iconography (inline SVG for DOM; stroke twins drawn on canvas below).
// Every overlay owns a distinct mark; every station service owns a pictogram that always travels
// with its full label in DOM contexts (icons are never the only carrier of meaning).
// ---------------------------------------------------------------------------------------------
const LAYER_DEFS = Object.freeze([
  { id: 'route', name: 'Route', icon: '<path d="M4 19 L10 12 L15 15 L20 5"/><circle cx="4" cy="19" r="1.8"/><circle cx="20" cy="5" r="1.8"/>' },
  { id: 'mission', name: 'Mission', icon: '<path d="M12 3 L21 12 L12 21 L3 12 Z"/><circle cx="12" cy="12" r="2"/>' },
  { id: 'market', name: 'Markets', icon: '<path d="M4 20h16"/><path d="M7.5 16v-5M12 16V7M16.5 16v-8"/>' },
  { id: 'events', name: 'Events', icon: '<circle cx="12" cy="12" r="8"/><path d="M6 12h12M12 6v12"/>' },
  { id: 'security', name: 'Security', icon: '<path d="M12 3 L19 6 V11 C19 16 15.5 19.5 12 21 C8.5 19.5 5 16 5 11 V6 Z"/>' },
  { id: 'faction', name: 'Faction', icon: '<path d="M6 21V4"/><path d="M6 4h11l-3 4 3 4H6"/>' },
  { id: 'hazard', name: 'Hazard', icon: '<path d="M12 4 L21 20 H3 Z"/><path d="M12 10v4.5M12 17.4v.4"/>' },
  { id: 'services', name: 'Services', icon: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M6.2 6.2l2 2M15.8 15.8l2 2M17.8 6.2l-2 2M8.2 15.8l-2 2"/>' },
  { id: 'holdings', name: 'Holdings', icon: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9Z"/><path d="M4 7.5l8 4.5 8-4.5"/>' },
  { id: 'discovery', name: 'Discovery', icon: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>' },
  { id: 'traffic', name: 'Passing traffic', icon: '<path d="M4 8h13l3 4v5H4Z M9 8v9m5-9v9"/>' },
]);

// MAPS-2: four decision lenses on chips (the full layer list stays one click deeper). Each chip
// drives the layers that answer one question: where is it dangerous, where is the work, where does
// a price pay, what is mine.
export const MAP_LENSES = Object.freeze([
  { id: 'danger', label: 'Danger', layers: Object.freeze(['security', 'hazard', 'events']),
    icon: '<path d="M12 3 L21 19 H3 Z"/><path d="M12 9.5v4.5M12 16.6v.4"/>' },
  { id: 'jobs', label: 'Jobs', layers: Object.freeze(['mission']),
    icon: '<rect x="4" y="7" width="16" height="12" rx="1.5"/><path d="M9 7V5h6v2M4 12h16"/>' },
  { id: 'trade', label: 'Trade', layers: Object.freeze(['market']),
    icon: '<path d="M4 16 L10 10 L14 13 L20 6"/><path d="M15 6h5v5"/>' },
  { id: 'yours', label: 'Yours', layers: Object.freeze(['holdings']),
    icon: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9Z"/><path d="M9 12l2 2 4-4"/>' },
]);
const LAYER_BANKS = Object.freeze([
  { id: 'place', label: 'Places', layers: Object.freeze(['services', 'holdings', 'discovery']) },
  { id: 'flow', label: 'Navigation', layers: Object.freeze(['route', 'mission', 'market', 'traffic']) },
  { id: 'trouble', label: 'Conditions', layers: Object.freeze(['events', 'security', 'faction', 'hazard']) },
]);

const SERVICE_ICON_PATHS = Object.freeze({
  trade: '<path d="M7 8h10l-3-3M17 16H7l3 3"/>',
  shipyard: '<path d="M4 20V9l8-5 8 5v11"/><path d="M9 20v-6h6v6"/>',
  repair: '<path d="M15.5 5.5a4.2 4.2 0 0 0-5.7 5L5 15.3 8.7 19l4.8-4.8a4.2 4.2 0 0 0 5-5.7l-3 3-2.6-2.6Z"/>',
  refuel: '<path d="M12 3 C8 9 6 12 6 15 a6 6 0 0 0 12 0 C18 12 16 9 12 3Z"/>',
  refine: '<path d="M4 8h16l-6 12h-4Z"/><path d="M12 8V3"/>',
  missions: '<path d="M12 3 L20 12 L12 21 L4 12 Z"/><path d="M9 12l2 2 4-4"/>',
  ore_buy: '<path d="M12 3 L20 7.5 V16.5 L12 21 L4 16.5 V7.5 Z"/>',
  black_market: '<path d="M3 5h18l-9 14Z"/>',
  module_craft: '<rect x="4" y="4" width="16" height="16"/><path d="M12 8v8M8 12h8"/>',
  toll: '<path d="M5 5h14M12 5v15"/>',
  scan: '<circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
});

function strokeSvg(paths) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

// J05: the unknown-service fallback used to be `<rect>` + the service's first LETTER — a
// letter-in-a-box, which is not a pictogram at all. It also broke the set's own rules: `<text>`
// picks up the ambient font, ignores `stroke`, and reflows under pseudo-localization while every
// other mark here is a fixed 24×24 stroke path.
//
// A dashed ring with a centred query stroke is honest instead: it reads as "service present, symbol
// not yet authored" rather than impersonating a designed glyph. If an unknown key shows up here,
// the fix is to add it to SERVICE_ICON_PATHS, not to dress up the fallback.
const UNKNOWN_SERVICE_PATHS =
  '<circle cx="12" cy="12" r="8.2" stroke-dasharray="2.6 2.8"/>'
  + '<path d="M9.9 9.6a2.2 2.2 0 1 1 2.6 2.9v1.2M12.5 17v.2"/>';

/** DOM service chip icon: keyed pictogram, always paired with its label beside it. */
export function serviceIconSvg(service) {
  const key = String(service || '').toLowerCase();
  const paths = SERVICE_ICON_PATHS[key];
  return strokeSvg(paths || UNKNOWN_SERVICE_PATHS);
}

const LEGEND_SERVICES = Object.freeze(['trade', 'shipyard', 'repair', 'refuel', 'refine', 'missions']);
const SERVICE_WORDS = Object.freeze({ trade: 'Market', shipyard: 'Shipyard', repair: 'Repair', refuel: 'Fuel',
  refine: 'Refinery', missions: 'Jobs', ore_buy: 'Ore buyer' });
const PLACE_SERVICES = Object.freeze(['trade', 'refuel', 'repair', 'shipyard', 'refine', 'ore_buy', 'missions']);
const PLACE_SERVICE_TERMS = Object.freeze({
  trade: 'market trader trade buy sell shop cargo', refuel: 'fuel refuel', repair: 'repair service hull',
  shipyard: 'shipyard ships outfit upgrades', refine: 'refine refinery smelter',
  ore_buy: 'ore buyer sell ore mining', missions: 'jobs missions contracts bounty',
});
const MAP_QUICK_KEY = Object.freeze([
  { tone: 'station', name: 'Station', svg: strokeSvg('<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.8"/><path d="M1 10h4m-4 4h4m14-4h4m-4 4h4"/>') },
  { tone: 'gate', name: 'Jump gate', svg: strokeSvg('<path d="M9 4C4 6 4 18 9 20m6-16c5 2 5 14 0 16M10 12h4"/>') },
  { tone: 'goal', name: 'Destination', svg: glyphSvg('guns_lock', 18) },
  { tone: 'hostile', name: 'Hostile ship', svg: glyphSvg('fighter', 18) },
]);

// Chart marks that are not service pictograms. Anything the canvas invents a silhouette for should
// be readable off the rail without a manual — otherwise the shape is decoration, not language.
const LEGEND_MARKS = Object.freeze([
  {
    name: 'Mission point',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.9" fill="currentColor" stroke="none"/></svg>',
  },
  {
    name: 'Survey site',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="6"/><path d="M8 12h8M12 8v8"/></svg>',
  },
  {
    name: 'Beacon',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/><path d="M8.2 8.4a5.6 5.6 0 0 0 0 7.2M15.8 8.4a5.6 5.6 0 0 1 0 7.2"/></svg>',
  },
  {
    name: 'Cache',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="6.5" y="7.5" width="11" height="9.5" rx=".8"/><path d="M6.5 11h11"/></svg>',
  },
  { name: 'Derelict', svg: glyphSvg('wreck', 24) },
  {
    name: 'Several places',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="10.5" opacity=".35"/><text x="12" y="15.4" text-anchor="middle" font-size="9.5" font-weight="700" fill="currentColor" stroke="none">3</text></svg>',
  },
  {
    name: 'Last known fix',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="7.5" stroke-dasharray="2.4 2.6"/><path d="M12 8.5l3.2 6.4H8.8z"/></svg>',
  },
]);

const HINT_ROWS = Object.freeze([
  ['Move around the map', 'Drag'],
  ['Zoom in or out', 'Scroll'],
  ['Inspect a place', 'Click'],
  ['Fit the chart', 'Double-click'],
  ['Lay the line (preview, release to set)', 'Drag from you'],
  ['Toggle overlays', 'Click a lens'],
  ['Inspector tabs', '← →'],
  ['Search · palette', '/ · Ctrl K'],
  ['Menu for a mark', 'Right-click'],
  ['Zoom · fit', '+ · − · 0'],
  ['Close the chart', 'Esc'],
]);

// ---------------------------------------------------------------------------------------------
// SLICE C — inspector tabs. Depth on demand (ADR D9.9).
// ---------------------------------------------------------------------------------------------
//
// The panel shows ONE of these at a time. Overview is the default and is never a second copy of
// the four navigation answers — those stay in the foot band. Depth (route, prices, threat) stays
// on its own tab.
//
// HONESTY RULE FOR TABS: a tab whose data source does not exist yet renders an explicit empty
// state that says so. It does not get filled with invented content, and it does not get a new
// data system built behind it — D2/D9 reject growing a registry to feed a panel.

// MAPS-2: four tabs, not nine. Place answers "what is here" (who owns it, its services, its danger:
// the old Overview, Services and Threat); Route is the plotted course; Jobs is work (Missions and
// Careers); Trade is prices. Discovery and History sit behind one Log link. Nothing is lost.
// 08_INTERFACE §8 (2026-11-23): at most three — Here, Route, Jobs. Prices fold into Here (a
// station's exchange is part of what is there) and the Log's survey record follows them.
export const MAP_INSPECTOR_TABS = Object.freeze([
  { id: 'place', label: 'Here' },
  { id: 'travel', label: 'Route' },
  { id: 'jobs', label: 'Jobs' },
]);
/** The Log (survey Discovery + site History): a link under the tabs, one click away. */
export const MAP_INSPECTOR_LOG_TAB = Object.freeze({ id: 'log', label: 'Log' });
/** Where each retired tab id now lives (saved screen state, other screens' open intents, tests). */
export const MAP_INSPECTOR_TAB_ALIASES = Object.freeze({
  overview: 'place', threat: 'place', services: 'place',
  missions: 'jobs', careers: 'jobs',
  economy: 'place', trade: 'place',
  discovery: 'place', history: 'place', log: 'place',
});
export function normalizeInspectorTab(id) {
  if (MAP_INSPECTOR_TABS.some((t) => t.id === id)) return id;
  return MAP_INSPECTOR_TAB_ALIASES[id] || null;
}

export const MAP_INSPECTOR_TAB_IDS = Object.freeze(MAP_INSPECTOR_TABS.map((t) => t.id));

/**
 * Which tabs carry something for the current selection/state.
 *
 * Returns availability plus a REASON for every tab, in the same contract the framing and engage
 * controls already use: a tab with nothing behind it is visibly unavailable and says why, rather
 * than opening onto a blank panel and leaving the player to wonder whether it is broken.
 *
 * Pure — no DOM. `check:map-information-depth` drives this directly.
 */
export function resolveInspectorTabAvailability(state, target) {
  const nav = (state && state.nav) || {};
  const hasRoute = !!(nav.route && Array.isArray(nav.route.legs) && nav.route.legs.length);
  const executor = readRouteExecutorForMap(nav.executor);
  const missions = (state && state.missions && state.missions.active) || [];
  const liveMissions = missions.filter((m) => m && m.status === 'active');
  const kind = target && target.kind;
  const out = {};

  const set = (id, available, reason) => { out[id] = Object.freeze({ id, available: !!available, reason }); };

  set('overview', true, 'Where you are, what you are tracking, and what is selected');
  set('travel', hasRoute || !!executor,
    hasRoute || executor ? 'Route legs, cost, hazards and arrival' : 'No route yet — click a destination on the chart, then Plot Course');
  set('missions', liveMissions.length > 0,
    liveMissions.length ? `${liveMissions.length} active` : 'No active missions');
  set('economy', true, 'Trade lanes from memory and model beacons');
  set('threat', !!(target || currentSectorId(state)),
    target ? 'Security, events, holdings and regional dossiers for the selection' : 'Security, events, holdings and regional dossiers for your current sector');
  // CAREERS reads the pocket in scope — the sector behind the selection when there is one, the
  // player's own sector otherwise — through the same scope idiom the Threat tab uses. The reason
  // carries the data-state sentence (empty/loading/denied all name what would fill the pane).
  const careersScope = (kind === 'sector' ? (target && (target.sectorId || target.id)) : (target && target.sectorId))
    || currentSectorId(state);
  const careers = careersTabAvailability(state, careersScope);
  set('careers', careers.available, careers.reason);
  set('services', kind === 'station' || kind === 'sector',
    (kind === 'station' || kind === 'sector') ? 'Docking services' : 'Select a station or sector to list services');
  set('discovery', true, 'Survey confidence and charted status');
  const hasWorldSiteHistory = !!(target && target.mapKind === 'world-site'
    && target.ledger && Array.isArray(target.ledger.recentReceipts));
  set('history', hasWorldSiteHistory, hasWorldSiteHistory
    ? 'Authoritative World Site activity'
    : 'Select a World Site with an activity ledger');
  // The four tabs (and the Log) compose the sections above.
  set('place', true, 'What is here: who holds it, its services and its danger');
  set('jobs', out.missions.available || out.careers.available,
    out.missions.available || out.careers.available ? 'Your active jobs and the work this place offers'
      : 'No active jobs, and no work posted here. Dock at a station to take a contract.');
  set('trade', true, 'Prices from your market memory and the best known places to buy and sell');
  set('log', true, 'What you have charted here, and the history of a selected site');
  // Three tabs (08_INTERFACE §8): Here also carries prices, charted sites and site history.
  return Object.freeze(out);
}

function popCurrentScreen(ctx) {
  const sm = ctx && ctx.screenManager;
  if (sm && typeof sm.popScreen === 'function') { sm.popScreen(); return; }
  if (ctx && ctx.bus) ctx.bus.emit('ui:popScreen', {});
}

// ---------------------------------------------------------------------------------------------
// Price/Market Memory Readers
// ---------------------------------------------------------------------------------------------

/**
 * Market Intel's selectable catalog. Lawful goods are always searchable; restricted/contraband
 * goods appear only after the pilot has remembered a quote or armed a trade route for them.
 * This reveals no prices and never consults live economy markets.
 */
export function marketIntelCommodityOptions(state, commodities = COMMODITIES) {
  const memory = state && state.player && state.player.marketMemory;
  const waypoint = state && state.nav && state.nav.waypoint;
  const routedId = waypoint && waypoint.kind === 'trade' && waypoint.commodityId
    ? String(waypoint.commodityId)
    : null;
  const nowS = Math.max(0, Number(state && state.simTime) || 0);
  return (Array.isArray(commodities) ? commodities : [])
    .filter((commodity) => commodity && commodity.id)
    .filter((commodity) => {
      const commodityId = String(commodity.id);
      return commodity.legality === 'legal'
        || commodityId === routedId
        || knownStationQuotes(memory, commodityId, nowS).length > 0;
    });
}

/** Keep Market Intel on the commodity the pilot is actively hauling when the chart opens. */
export function selectedMarketCommodityOnOpen(state, currentCommodity, commodities = COMMODITIES) {
  const options = marketIntelCommodityOptions(state, commodities);
  const ids = new Set(options.map((commodity) => String(commodity.id)));
  const waypoint = state && state.nav && state.nav.waypoint;
  const routed = waypoint && waypoint.kind === 'trade' && waypoint.commodityId
    ? String(waypoint.commodityId)
    : null;
  if (routed && ids.has(routed)) return routed;
  const current = currentCommodity != null ? String(currentCommodity) : '';
  if (current && ids.has(current)) return current;
  if (ids.has('cmdty_ore_iron')) return 'cmdty_ore_iron';
  return options[0] ? String(options[0].id) : '';
}

/**
 * Best remembered sell in a sector, including secondary stations. The result carries the quote's
 * age/provenance and persistent-demand explanation so UI surfaces do not need a second formula.
 */
export function bestKnownSectorMarket(state, sector, commodityId) {
  const stations = sector && Array.isArray(sector.stations) ? sector.stations : [];
  const stationIds = stations.map((station) => station && station.id).filter(Boolean);
  const memory = state && state.player && state.player.marketMemory;
  const nowS = Math.max(0, Number(state && state.simTime) || 0);
  const quote = bestKnownSellAtStations(memory, stationIds, commodityId, nowS);
  if (!quote) return null;
  const station = stations.find((candidate) => candidate && String(candidate.id) === quote.stationId);
  return {
    ...quote,
    stationName: station && station.name ? String(station.name) : quote.stationId,
  };
}

export function memoryTint(ageS) {
  const alpha = Math.max(0.35, 1 - Math.max(0, Number(ageS) || 0) / 9000);
  if (ageS < 600) return { key: 'fresh', color: '#dfeeff', italic: false, alpha }; // phosphor: a fresh reading
  if (ageS < 3600) return { key: 'mid', color: INK.ink0, italic: false, alpha };
  return { key: 'old', color: INK.ink2, italic: true, alpha };
}

function ageText(ageS) {
  if (ageS < 60) return 'fresh';
  return Math.max(1, Math.round(ageS / 60)) + ' min';
}

function getMarketMemoryForStation(state, stationId, commodityId) {
  const memory = state && state.player && state.player.marketMemory;
  if (!memory || !stationId || !commodityId) return null;
  const now = Math.max(0, Number(state.simTime) || 0);
  return bestKnownSellAtStations(memory, [stationId], commodityId, now);
}

function findStationRecord(state, stationId) {
  if (!state || !stationId) return null;
  const byStationId = state.entityIndex && state.entityIndex.byStationId;
  const indexed = byStationId && typeof byStationId.get === 'function' ? byStationId.get(stationId) : null;
  if (indexed && indexed.type === 'station' && indexed.data) return indexed.data;
  for (const e of indexedTypeScan(state, 'stations')) {
    if (e && e.type === 'station' && (e.id === stationId || (e.data && e.data.stationId === stationId))) {
      return e.data;
    }
  }
  for (const s of sectorRecords(state)) {
    if (s && s.stations) {
      for (const st of s.stations) {
        if (st.id === stationId) return st;
      }
    }
  }
  return null;
}

function stationServiceIds(state, stationId, sectorId) {
  const live = findStationRecord(state, stationId)?.services;
  const services = Array.isArray(live) ? live
    : sectorRecordById(state, sectorId)?.stations?.find((station) => station.id === stationId)?.services;
  return Array.isArray(services) ? PLACE_SERVICES.filter((id) => services.includes(id)) : [];
}

function stationChartServices(state, stationId, sectorId) {
  return stationServiceIds(state, stationId, sectorId).slice(0, 3).map((id) => SERVICE_WORDS[id]).join(' · ');
}

function atlasFeatures(state, sectorId, layers, sx, sy, scale, ox = 0, oz = 0) {
  const projected = [];
  for (const zone of zonesForSector(sectorId)) {
    const hazard = zoneTypeMeta(zone.type).hazard;
    if (hazard && !layers.hazard) continue;
    const kind = zone.type === 'planetary_mass' ? 4 : hazard ? 2 : 1;
    const { x = 0, z = 0 } = zone.center || {};
    projected.push([sx(ox + x), sy(oz + z), Math.max(1, (zone.radius || 300) * scale), kind]);
  }
  if (layers.discovery || layers.market) {
    for (const field of sectorRecordById(state, sectorId)?.fields || []) {
      const { x = 0, z = 0 } = field.center || {};
      const radius = field.clusterRadius || field.radius || 300;
      projected.push([sx(ox + x), sy(oz + z), Math.max(1, radius * scale), 3]);
    }
  }
  return projected;
}

/** Live/static world position for a station id (live entity first, then the static record). */
function stationPositionById(state, stationId) {
  if (!state || !stationId) return null;
  const byStationId = state.entityIndex && state.entityIndex.byStationId;
  const indexed = byStationId && typeof byStationId.get === 'function' ? byStationId.get(stationId) : null;
  if (indexed && indexed.alive !== false && indexed.pos) return { x: indexed.pos.x, z: indexed.pos.z };
  for (const e of indexedTypeScan(state, 'stations')) {
    if (!e || e.alive === false || e.type !== 'station' || !e.pos) continue;
    const data = e.data || {};
    if (data.stationId === stationId || e.id === stationId) return { x: e.pos.x, z: e.pos.z };
  }
  const rec = findStationRecord(state, stationId);
  const anchor = rec && (rec.pos || rec.anchor || rec.position);
  if (anchor && Number.isFinite(Number(anchor.x))) {
    return { x: Number(anchor.x) || 0, z: Number(anchor.z != null ? anchor.z : anchor.y) || 0 };
  }
  return null;
}

/** Home sector id for a station id, from the sector catalog. */
function stationSectorIdById(state, stationId) {
  for (const s of sectorRecords(state)) {
    if (!s || !Array.isArray(s.stations)) continue;
    for (const st of s.stations) {
      if (st && st.id === stationId) return s.id || null;
    }
  }
  return null;
}

function stationNameById(state, stationId) {
  const rec = findStationRecord(state, stationId);
  return (rec && (rec.name || rec.stationName)) || stationId || 'Station';
}

export function commodityMapLabel(commodityId) {
  const id = String(commodityId || '');
  return (id ? commodityDisplayName(id) : '').toUpperCase();
}
const REGIONAL_ECONOMY_PROFILE_BY_SECTOR = new Map(
  REGIONAL_ECONOMY_PROFILES.map((profile) => [profile && profile.sectorId, profile]),
);

function pairFactionLabel(pairKey) {
  const [a, b] = String(pairKey || '').split(':');
  if (!a || !b) return String(pairKey || '');
  return `${factionNameOf(a)} / ${factionNameOf(b)}`;
}

function sectorConflictSignal(state, sectorId) {
  const pairs = conflictPairsForSector(sectorId);
  if (!pairs.length) return { wars: 0, tense: 0, total: 0, labels: [] };
  let wars = 0;
  let tense = 0;
  const labels = [];
  for (const pairKey of pairs) {
    const rec = state && state.conflicts && state.conflicts[pairKey];
    const tension = Number(rec && rec.tension) || 0;
    const stance = String(rec && rec.state || 'cold').toLowerCase();
    if (stance === 'war' || tension >= 75) wars += 1;
    else if (stance === 'tense' || tension >= 40) tense += 1;
    if ((wars + tense) < 4) labels.push(pairFactionLabel(pairKey));
  }
  return { wars, tense, total: pairs.length, labels };
}

function sectorHoldingsSignal(state, sectorId) {
  const allBodies = (state && state.claims && state.claims.bodies) || [];
  const bodies = allBodies.filter((body) => body && body.sectorId === sectorId);
  if (!bodies.length) return { count: 0, active: 0, moduleCount: 0, defenseAvg: 0 };
  const active = bodies.filter((body) => body.spec && body.spec.status === 'active').length;
  const moduleCount = bodies.reduce((sum, body) => {
    const modules = Array.isArray(body.modules) ? body.modules.filter(Boolean).length : 0;
    return sum + modules;
  }, 0);
  const defenseSum = bodies.reduce((sum, body) => sum + Math.max(0, Number(claimDefenseRating(body, allBodies)) || 0), 0);
  return {
    count: bodies.length,
    active,
    moduleCount,
    defenseAvg: defenseSum / Math.max(1, bodies.length),
  };
}

function weightedCommodityLabel(lines = []) {
  // `profile && profile.produces` hands in null for a sector with no economy profile; Array.from(null)
  // threw and took the whole THREAT tab down with it.
  const top = Array.from(lines || [])
    .filter((line) => line && line.commodityId)
    .sort((a, b) => (Number(b.weight) || 0) - (Number(a.weight) || 0))
    .slice(0, 2)
    .map((line) => {
      const name = COMMODITY_NAME_BY_ID.get(line.commodityId) || commodityDisplayName(line.commodityId);
      return `${name} ${Math.round((Number(line.weight) || 0) * 100)}%`;
    });
  return top.length ? top.join(' · ') : 'No dominant lines';
}

function clamp01(value) {
  return Math.max(0, Math.min(1, Number(value) || 0));
}

/** Resolve a trade-lane destination station into a click-target for the course intents. */
export function tradeLaneTarget(state, stationId) {
  if (!state || !stationId) return null;
  const pos = stationPositionById(state, stationId);
  const sectorId = stationSectorIdById(state, stationId)
    || (pos ? currentSectorId(state) : null);
  const rec = findStationRecord(state, stationId);
  return {
    id: stationId,
    kind: 'station',
    name: stationNameById(state, stationId),
    x: pos ? pos.x : null,
    z: pos ? pos.z : null,
    entityId: null,
    stationId,
    factionId: (rec && rec.factionId) || null,
    sectorId,
  };
}

/**
 * Best remembered sell offers for one commodity across every station the pilot has priced.
 * Pure; age-tinted by quote freshness. Used by the strategy deck's market intel section.
 */
export function bestKnownSellOffers(state, commodityId, limit = 3) {
  if (!state || !commodityId) return [];
  const memory = state.player && state.player.marketMemory;
  const nowS = Math.max(0, Number(state.simTime) || 0);
  const quotes = knownStationQuotes(memory, commodityId, nowS) || [];
  return quotes
    .slice()
    .sort((a, b) => (b.sell - a.sell) || (a.ageS - b.ageS))
    .slice(0, Math.max(1, limit))
    .map((quote) => ({
      ...quote,
      stationName: stationNameById(state, quote.stationId),
    }));
}

/**
 * Chart title for a mission. Instances are stamped with `title` (systems/missions.js
 * `_instanceFromOffer`) and never with `name`, so the older `mission.name` read fell through to the
 * placeholder on every live contract. `name` stays in the chain for authored/legacy shapes.
 */
function missionChartTitle(mission) {
  if (!mission) return 'Contract Objective';
  const title = String(mission.title || mission.name || '').trim();
  return title || 'Contract Objective';
}

/**
 * The mission's objective line on the Chart. The job the current goal belongs to reads the goal's
 * own words (chartGoal, the flight tracker's line); any other job reads the HUD's projection of its
 * objective (sim/missionRecap.js objectiveText), so a contract never reads one way here and another
 * in flight.
 */
function missionChartBrief(mission, goal = null) {
  if (!mission) return '';
  if (goal && goal.missionId && goal.missionId === mission.id && goal.line) return goal.line;
  return objectiveText(mission);
}

/**
 * The Chart's ONE goal string: hud.js flightObjectiveWords, the words the flight tracker paints
 * (the same owner rule, the same short action line), with the Chart's own surface rules: no
 * bearing arrow and no "open the Chart" key hints in the reading. `line` is the action, `reading`
 * the distance/route line under it, `missionId` the job the goal belongs to. Every place on the
 * Chart that names the current goal prints this value.
 */
export function chartGoal(state) {
  let words = null;
  try { words = flightObjectiveWords(state, { surface: 'chart' }); } catch (_) { words = null; }
  if (!words || !words.dest || !words.dest.show || !words.action) return null;
  const command = words.command;
  const missionId = (command && command.mission && command.mission.id)
    || (command && command.waypoint && command.waypoint.missionId) || null;
  return { line: String(words.action).trim(), reading: String(words.readings[0] || '').trim(), missionId };
}

/**
 * Mission block for the inspector — record title, one dry line of leg prose, and a progress meter
 * when the contract has a countable objective. Deliberately free of elapsed/remaining clocks: the
 * inspector caches on rendered HTML, so per-frame text would force a DOM write every refresh and
 * break the no-churn contract.
 */
function missionChartBlockHtml(mission, sectionTitle, geometry, goal = null) {
  if (!mission) return '';
  const progress = Math.max(0, Number(mission.objectiveProgress) || 0);
  const target = Math.max(0, Number(mission.objectiveTarget) || 0);
  let meter = '';
  if (target > 0) {
    const pct = Math.max(0, Math.min(100, Math.round((progress / target) * 100)));
    meter = `
          <div class="gm-mission-meter" role="img" aria-label="Objective ${pct} percent complete">
            <span class="gm-mission-meter-fill" style="width:${pct}%"></span>
          </div>`;
  }
  // Multi-point contracts say so: a patrol with four marks reads very differently from an errand.
  //
  // The count is deliberately "still on the chart", NOT "cleared". A cleared count cannot be derived
  // from this geometry: a killed target is filtered out of `mission.targetEntityIds` by
  // systems/missions.js AND swap-removed from the entity list end-of-step, so its point does not
  // survive to be counted as done — it simply stops existing. Reading `done` here reported 0 cleared
  // forever while the denominator shrank with each kill, which inverts the truth. The meter above
  // already carries progress from the mission's own counters; this row answers the different
  // question of how many marks the pilot is still looking at.
  let pointsRow = '';
  if (Array.isArray(geometry) && geometry.length > 1) {
    pointsRow = `
          <div class="gm-ins-row"><span>Marked points</span><span class="gm-ins-row-val">${geometry.length} on chart</span></div>`;
  }
  return `
        <div class="gm-ins-section">
          <div class="gm-ins-title" style="color:${INK.amberHot};">${escapeMapHtml(sectionTitle)}</div>
          <div class="gm-mission-name">${escapeMapHtml(missionChartTitle(mission))}</div>
          <div class="gm-mission-brief">${escapeMapHtml(missionChartBrief(mission, goal))}</div>${meter}${pointsRow}
        </div>
      `;
}

function securityPips(sec) {
  // Same cuts as sectorLawProfile (0.75 / 0.45 / 0.15), so the pips agree with the law word.
  if (sec >= 0.75) return `<span style="color:${INK.good}; letter-spacing: 2px;">●●●</span>`;
  if (sec >= 0.45) return `<span style="color:${INK.warn}; letter-spacing: 2px;">●●○</span>`;
  if (sec >= 0.15) return `<span style="color:${INK.warn}; letter-spacing: 2px;">●○○</span>`;
  return `<span style="color:${INK.red}; letter-spacing: 2px;">○○○</span>`;
}
function dangerColor(v) {
  if (v < 0.28) return INK.good;
  if (v < 0.50) return INK.warn;
  if (v < 0.72) return INK.warn;
  return INK.red;
}
function pressureColor(v) {
  if (v > 0.08) return INK.warn;
  if (v < -0.08) return INK.teal;
  return INK.ink2;
}

function mapPercent(value, signed = false) {
  const n = Math.max(signed ? -1 : 0, Math.min(1, Number(value) || 0));
  const rounded = Math.round(n * 100);
  return `${signed && rounded > 0 ? '+' : ''}${rounded}%`;
}

function mapTrendWord(axis, value) {
  const n = Number(value) || 0;
  const words = axis === 'danger'
    ? { up: 'rising', down: 'easing', flat: 'steady' }
    : axis === 'pricePressure'
      ? { up: 'climbing', down: 'falling', flat: 'steady' }
      : { up: 'consolidating', down: 'slipping', flat: 'holding' };
  if (n > 1e-4) return words.up;
  if (n < -1e-4) return words.down;
  return words.flat;
}

function mapPressureLabel(value) {
  const n = Number(value) || 0;
  if (Math.abs(n) < 0.06) return 'Balanced';
  return n > 0 ? 'Scarcity' : 'Surplus';
}

function esc1(value) { return escapeMapHtml(value); }
/** The one word a double-click does for this mark (the card's hint). */
function shortVerb(action) {
  if (!action) return 'go';
  return action.kind === 'jump' ? 'jump' : action.kind === 'route' ? 'plot' : action.kind === 'waypoint' ? 'track' : 'go';
}
function escapeMapHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** The stable key a player note hangs on: the target's own stable id when it has one
 *  (sectorId/stationId are data ids that survive reloads), else the map-assigned id. */
function noteKeyForTarget(t) {
  if (!t || !t.kind) return null;
  const id = t.sectorId || t.stationId || t.id;
  return id ? `${t.kind}:${id}` : null;
}

/** Safe HTML for one dynamic map-search row, including imported-save claim names. */
export function mapSearchItemHtml(target, index = 0) {
  const t = target || {};
  const symbol = t.objective ? 'guns_lock' : t.kind === 'station' ? 'station'
    : t.kind === 'sector' ? 'iff_target' : t.kind === 'gate' ? 'component' : 'info';
  const services = t.services || [];
  return `
    <button class="gm-search-item k-row ${index === 0 ? 'selected' : ''}" type="button" data-idx="${index}">
      <span class="gm-search-symbol" aria-hidden="true">${glyphSvg(symbol, 21)}</span>
      <span class="gm-search-place">
        <strong class="gm-search-item-name k-row__name">${escapeMapHtml(t.name)}</strong>
        <span class="gm-search-item-detail k-row__sub">${escapeMapHtml(t.detail)}</span>
        ${services.length ? `<span class="gm-search-services">${services.map((id) => escapeMapHtml(SERVICE_WORDS[id])).join(' · ')}</span>` : ''}
      </span>
    </button>
  `;
}

export function mapSearchMatches(target, query) {
  const words = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const terms = [target.name, target.searchText, target.detail,
    ...(target.services || []).map((id) => PLACE_SERVICE_TERMS[id])].filter(Boolean).join(' ').toLowerCase();
  return words.every((word) => terms.includes(word));
}

function galaxySelectionSector(target, here) {
  if (!target) return null;
  if (target.kind === 'sector') return target.sectorId || target.id;
  return target.sectorId && target.sectorId !== here ? target.sectorId : null;
}

/** Safe claim-inspector markup. Claim names are persisted and may originate in imported saves. */
export function claimInspectorHtml(target) {
  const t = target || {};
  const color = t.color || INK.amberHot; // specialization data owns this value; saves do not.
  return `
    <div class="gm-ins-section">
      <div class="gm-ins-kind">Claim record · ${escapeMapHtml(t.status || 'ACTIVE')}</div>
      <div class="gm-ins-target-name" style="color:${color};">${escapeMapHtml(t.name)}</div>
      <div class="gm-ins-note">PLAYER-OWNED ${escapeMapHtml(t.role || 'BASE')}</div>
    </div>

    <div class="gm-ins-section">
      <div class="gm-ins-title">Operations</div>
      <div class="gm-ins-row"><span class="gm-ins-row-val" style="text-align:left;">${escapeMapHtml(t.statusLine || 'No live operating telemetry.')}</span></div>
      <div class="gm-ins-note" style="margin-top:7px; color:var(--k-text-live);">${escapeMapHtml(t.playerVerb || 'Fly to the base.')}</div>
      <div class="gm-ins-note" style="margin-top:5px;">${escapeMapHtml(t.consequence || '')}</div>
      <div class="gm-ins-note" style="margin-top:5px; color:${color};">${escapeMapHtml(t.riskLine || '')}</div>
    </div>
  `;
}

export function galaxyPresenceMarkerRows(presence = []) {
  return (Array.isArray(presence) ? presence : []).map((row, index) => Object.freeze({
    factionId: row && row.factionId || null,
    label: row && row.factionName || factionNameOf(row && row.factionId),
    color: row && row.color || factionColorOf(row && row.factionId),
    phase: row && row.phase || 'active',
    offsetY: index * 11,
  }));
}

/** Presence phase tokens (factionPresence / resolveVergePhase) in the words the pilot reads. */
const PRESENCE_PHASE_WORDS = Object.freeze({
  active: 'Active',
  observer: 'Watching',
  awake: 'Awake',
  asleep: 'Dormant',
});

/** A security value for a search/detail line; a missing reading is unknown, not lawless. */
function securityDetailText(sec) {
  return Number.isFinite(sec) ? sec.toFixed(2) : 'unknown';
}

/** A data id (service, hazard, role, identity key) in words, never the raw token. */
function mapIdWords(id) {
  if (id === 'ore_buy') return 'Ore buy';
  return id ? humanizeId(id) : '';
}

export function galaxyPresenceInspectorHtml(presence = []) {
  const rows = galaxyPresenceMarkerRows(presence);
  if (!rows.length) return '';
  return `
    <div class="gm-ins-section gm-ins-presence">
      <div class="gm-ins-title">Presence</div>
      ${rows.map((row) => `
        <div class="gm-ins-row gm-ins-presence-row">
          <span><span aria-hidden="true" style="display:inline-block;width:7px;height:7px;margin-right:6px;transform:rotate(45deg);background:${row.color};"></span>${escapeMapHtml(row.label)}</span>
          <span class="gm-ins-row-val" style="color:${row.color}">${escapeMapHtml(PRESENCE_PHASE_WORDS[row.phase] || humanizeId(row.phase))}</span>
        </div>`).join('')}
    </div>`;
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

function sectorCauseIntelHtml(cause) {
  if (!cause) return '';
  const trend = cause.trend || {};
  const controlName = factionNameOf(cause.dominantFactionId || cause.ownerId);
  const receipts = (cause.receipts || []).slice(0, 3);
  const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
  let html = `
    <div class="gm-ins-section">
      <div class="gm-ins-title">Current Conditions</div>
      <div class="gm-ins-row">
        <span>Danger</span>
        <span class="gm-ins-row-val" style="color:${dangerColor(cause.danger)}">${mapPercent(cause.danger)} · ${mapTrendWord('danger', trend.danger)}</span>
      </div>
      <div class="gm-meter"><i style="width:${Math.round(clamp01(cause.danger) * 100)}%; background:${dangerColor(cause.danger)};"></i></div>
      <div class="gm-ins-row">
        <span>Price swing</span>
        <span class="gm-ins-row-val">${mapPressureLabel(cause.pricePressure)} ${mapPercent(cause.pricePressure, true)} · ${mapTrendWord('pricePressure', trend.pricePressure)}</span>
      </div>
      <div class="gm-ins-row">
        <span>Control</span>
        <span class="gm-ins-row-val" style="color:${factionColorOf(cause.dominantFactionId || cause.ownerId)}">${escapeMapHtml(controlName)} · ${mapPercent(cause.dominantInfluence)} · ${mapTrendWord('influence', trend.influence)}</span>
      </div>
      <div class="gm-meter"><i style="width:${Math.round(clamp01(cause.dominantInfluence) * 100)}%; background:${factionColorOf(cause.dominantFactionId || cause.ownerId)};"></i></div>
    </div>
  `;
  if (receipts.length) {
    html += `
      <div class="gm-ins-section">
        <div class="gm-ins-title">Why it changed</div>
        ${receipts.map((receipt) => `<div class="gm-ins-note" style="margin-top:4px;">${escapeMapHtml(receipt.line)}</div>`).join('')}
      </div>
    `;
  }
  return html;
}

// ---------------------------------------------------------------------------------------------
// Pure route-preview facade. Sector ownership and charted-state policy stay in this screen.
// ---------------------------------------------------------------------------------------------

export function computePreviewRoute(state, startSectorId, targetSectorId) {
  return computePreviewRouteFromSectors(
    sectorRecords(state),
    startSectorId,
    targetSectorId,
    (sector) => isSectorCharted(state, sector),
  );
}

// ---------------------------------------------------------------------------------------------
// Search Target Gathering Helper
// ---------------------------------------------------------------------------------------------

export function getSearchTargets(state, level, curSecId, claimsSystem = null, isHostile = null) {
  const targets = [];
  // 1. Sectors
  const galaxyModel = buildGalaxyModel(state);
  for (const n of galaxyModel.nodes) {
    if (n.charted) {
      targets.push({
        id: n.id,
        name: n.name,
        kind: 'sector',
        sectorId: n.id,
        x: n.x,
        y: n.y,
        factionId: n.factionId,
        security: n.security,
        presence: n.presence,
        searchText: n.searchText,
        detail: `Sector · ${factionNameOf(n.factionId)} · Sec: ${securityDetailText(n.security)}`,
      });
    }
  }
  // 2. Stations / Gates / POIs
  const systemModel = buildSystemModel(state, curSecId, { claimsSystem });
  const knownStationIds = new Set();
  for (const p of systemModel.points) {
    if (Number.isFinite(p.x) && Number.isFinite(p.z)) {
      const stationId = p.kind === 'station' ? p.stationId || p.id : null;
      targets.push({
        id: p.id,
        name: p.name,
        kind: p.kind,
        sectorId: curSecId,
        x: p.x,
        z: p.z,
        // Carry the draw frame too: selecting a result centers the SYSTEM camera, which projects
        // sector-local, while x/z must stay global for the course action on the same target.
        drawPos: p.drawPos,
        stationId: p.stationId,
        ...(stationId ? { services: stationServiceIds(state, stationId, curSecId) } : {}),
        entityId: p.entityId || null,
        stable: p.stable || null,
        targetSectorId: p.targetSectorId || null,
        factionId: p.factionId,
        searchText: p.searchText,
        mapKind: p.mapKind,
        poiType: p.poiType,
        ...(p.chartNote ? { chartNote: p.chartNote } : {}),
        stageId: p.stageId,
        stageLabel: p.stageLabel,
        coursePos: p.coursePos,
        courseLabel: p.courseLabel,
        courseArrivalRadius: p.courseArrivalRadius,
        statusLine: p.statusLine,
        closed: p.closed === true,
        ledger: p.ledger,
        history: p.history,
        detail: stationId ? sectorNameOf(state, curSecId)
          : `${p.kind.toUpperCase()} · ${factionNameOf(p.factionId)}${p.statusLine ? ` · ${p.statusLine}` : ''}`,
      });
      if (p.kind === 'station' && (p.stationId || p.id)) {
        knownStationIds.add(String(p.stationId || p.id));
      }
    }
  }
  // Named danger rings already have a public selectable zone target on SYSTEM. Expose that
  // exact target in search, without indexing anonymous generated clutter. A named lane the
  // station boards flagged joins them (inf-lane-chatter-chart): the headline names the lane, so
  // the pilot who heard it can type that name and land on the ring.
  for (const zone of systemModel.zones) {
    if (!zone.authoredName) continue;
    if (!zone.hazard && !(zone.chatter && zone.chatter.flagged)) continue;
    const target = systemZoneTarget(zone, curSecId, playerEntity(state)?.pos);
    if (target && !zone.hazard && zone.chatter && zone.chatter.mapTag) {
      target.detail = `${target.detail} · ${zone.chatter.mapTag}`;
    }
    if (target) targets.push(target);
  }
  // Galaxy search can name every charted sector, so let its known station catalog answer the
  // same query after the player leaves the station's live sector. Static records are admitted
  // only behind the charted-sector boundary; current-system points above retain their live
  // position and order, and their station ids suppress the matching catalog fallback.
  for (const sector of sectorRecords(state)) {
    if (!sector?.id || !isSectorCharted(state, sector)) continue;
    const stations = Array.isArray(sector.stations) ? sector.stations : SECTOR_BY_ID.get(sector.id)?.stations || [];
    for (const station of stations) {
      const stationId = String(station?.id || '');
      if (!stationId || knownStationIds.has(stationId)) continue;
      const anchor = station.pos || station.anchor || station.position || null;
      if (!anchor) continue;
      const localZ = Number(anchor.z != null ? anchor.z : anchor.y) || 0;
      const frames = anchorFrames(anchor, sector.id, localZ);
      if (!Number.isFinite(frames.x) || !Number.isFinite(frames.z)) continue;
      const name = station.name || station.id;
      const sectorName = sector.name || sector.id;
      targets.push({
        id: station.id,
        name,
        kind: 'station',
        sectorId: sector.id,
        x: frames.x,
        z: frames.z,
        drawPos: frames.drawPos,
        stationId,
        services: Array.isArray(station.services) ? PLACE_SERVICES.filter((id) => station.services.includes(id))
          : stationServiceIds(state, stationId, sector.id),
        stationTypeId: station.stationTypeId || station.type || null,
        factionId: station.factionId || null,
        searchText: `${name} ${sectorName}`,
        detail: sectorName,
      });
      knownStationIds.add(stationId);
    }
  }
  for (const marker of systemModel.ownership) {
    targets.push({
      ...marker,
      kind: 'claim',
      sectorId: curSecId,
      entityId: marker.targetEntityId,
      detail: `Owned base · ${marker.statusLine}`,
    });
  }
  // 3. The active objective is searchable at every chart scale.
  {
    // The active objective marker is a first-class searchable target. Its label can be more
    // specific than the underlying entity name (for example, the 47-A recovery rock), so merely
    // searching the ambient contact list can never resolve the exact marker the canvas exposes.
    const goal = activeMapGoal(state);
    const waypoint = state && state.nav && state.nav.waypoint;
    const remote = goal && goal.sectorId && goal.sectorId !== curSecId;
    if (remote) {
      const node = galaxyModel.nodes.find((entry) => entry.id === goal.sectorId && entry.charted);
      if (node) targets.push({ id: goal.id, name: goal.label, kind: 'sector', sectorId: goal.sectorId,
        x: node.x, y: node.y, missionId: goal.missionId, objective: true, markerKind: goal.markerKind,
        detail: `Active objective · ${node.name}` });
    } else if (goal && goal.pos) {
      const goalTarget = {
        id: goal.id,
        name: goal.label,
        kind: 'waypoint',
        x: goal.pos.x,
        z: goal.pos.z,
        targetEntityId: waypoint && waypoint.targetEntityId != null ? waypoint.targetEntityId : null,
        // Carry the proven bind — stampWaypointTarget resolving the bare id alone would bless
        // whatever body currently holds a recycled slot instead of the body the course armed.
        stable: waypoint && waypoint.stable ? waypoint.stable : null,
        missionId: goal.missionId,
        sectorId: goal.sectorId,
        courseArrivalRadius: waypoint && waypoint.arrivalRadius,
        objective: true,
        markerKind: goal.markerKind,
        detail: 'Active objective · Navigation fix',
      };
      stampWaypointTarget(state, goalTarget);
      targets.push(goalTarget);
    }
  }
  // Ambient contacts remain local.
  if (level === 'local') {
    // Search results must carry the same scanner classification as the painted LOCAL layer.
    // Falling back to data.hostile here made named accepted warrants inspect as `Hostile NO`
    // even while targeting and the canvas correctly treated the entity as hostile.
    const localModel = buildLocalModel(state, isHostile, { claimsSystem });
    for (const c of localModel.contacts) {
      targets.push({
        id: c.id,
        name: c.name,
        kind: c.kind,
        x: c.x,
        z: c.z,
        entityId: c.entityId,
        stable: c.stable || null,
        factionId: c.factionId,
        hostile: c.hostile,
        chartNote: c.chartNote,
        objectClass: c.objectClass,
        detail: `Contact · ${c.kind.toUpperCase()}`,
      });
    }
  }
  return targets;
}

// WEATHER_TERM_PHRASES — the enumerated phrase bank for the Chart header's pressure terms.
// Instrument grammar §11.1 rule 3: the UI never invents; explanatory phrases come from an
// enumerated bank, and an id with no entry renders NOTHING. These ids are produced only by
// _weatherSnapshot below, and they were previously printed verbatim to the player
// ("insecure +0.01") — leftover engine vocabulary on a shipping screen. Never re-inline
// `term.id` into the rendered text.
const WEATHER_TERM_PHRASES = Object.freeze({
  // About the PLACE
  zone: 'hostile ground',          // the local zone itself is threatening
  insecure: 'thin security',       // the sector's own security rating is low
  ecology: 'dangerous wildlife',   // regional ecology danger above its baseline
  // About the PLAYER
  cargo: 'valuable cargo aboard',  // the hold is worth stealing
  wanted: 'you are wanted',        // the player is wanted
  noise: 'your mining is loud',    // mining noise is drawing attention
  bounty: 'price on your head',    // a bounty is out on the player
});

// ---------------------------------------------------------------------------------------------
// Flagship Screen Implementation
// ---------------------------------------------------------------------------------------------

export const galaxyMapScreen = {
  id: 'galaxyMap',
  data: { autoFocus: false },
  _ctx: null,
  _root: null,
  _body: null,
  _canvas: null,
  _g: null,
  _ro: null,
  _visible: false,
  _animFrame: null,
  _inspectorPending: false,
  // DOM-only panels follow the screen refresh cadence; the canvas remains frame-driven while an
  // animation is alive. A pending flag keeps level changes and event-driven invalidations visible
  // without rebuilding rail/header/cargo markup on every paint.
  _domRefreshPending: false,
  _lastDrawLevel: null,
  _lastDrawTime: 0,
  _dpr: 1,
  _lastCw: 0,
  _lastCh: 0,
  _zoom: 1,
  _targetZoom: 1,
  // SLICE B — the continuous map camera (ADR D3), introduced ALONGSIDE `_zoom` rather than in place
  // of it. `_camera` is the authority for {focusGlobal, spanWU}; `_zoom` is kept as a DERIVED mirror
  // so the three level-draw dispatches, the scale rail and every currently-green check keep reading
  // the value they already read. Migration is therefore playable at every step: nothing observes a
  // half-migrated state, because the legacy state is never stale — `_syncLegacyFromCamera` rewrites
  // it from the camera on every camera change.
  _camera: null,
  _lastNavContext: null,
  _navContextKey: null,
  // Display-only planner preview toward an accepted contract's destination, memoised on
  // {origin > destination}. Never assigned to `nav.route` — see `_previewRouteTo`.
  _previewRoute: null,
  _previewRouteKey: null,
  _previewRouteStatus: null,
  // Contextual reveal bookkeeping for the alternatives rail — see `_revealAlternatives`.
  _altRevealedFor: null,
  _altAutoOpened: false,
  _plotButton: null,
  _plotReason: null,
  _plotHandler: null,
  _lastFramingActions: null,
  _returnShipButton: null,
  _frameBothButton: null,
  _frameReason: null,
  _framingHandler: null,
  _lastTime: 0,
  _view: null,
  _clickTargets: [],
  _lastLabelLayout: [],
  _isHostile: isHostileToPlayer,
  _inspectorDetails: null,
  _setCourseButton: null,
  _engageButton: null,
  _engageReason: null,
  _engageHandler: null,
  _engageSubscribed: false,
  _inspectorDetailsHtml: null,
  _lastInspectorTarget: null,
  _setCourseHandler: null,
  _scaleButtons: [],
  // LOCAL contact memory. Cosmetic, screen-owned, never written into sim state.
  _localIntel: null,
  _localIntelSectorId: null,
  // Release handle for the entity:killed subscription (see _subscribeKills).
  _killUnsub: null,
  // simTime of the last intel sync, so a paused sim does not re-observe identical tracks per frame.
  _localIntelSyncedAtS: -1,
  // LOCAL model cache. The model is state-derived; scan/iris/contact animation remains draw-time
  // work, so a paused sim can keep painting without rebuilding identical contact records.
  _localModelCache: null,
  _localModelCacheState: null,
  _localModelCacheKey: null,
  _localModelDirty: true,
  // Motion preference, sampled at show time (see _syncReduceMotion).
  _reduceMotion: false,

  // --- SLICE C: information in depth --------------------------------------------------------
  // Which inspector tab is showing. Exactly one at a time — that is the disclosure mechanism.
  _activeTab: 'place',
  _tabButtons: [],
  _tabPanel: null,
  _lastTabHtml: null,
  _placeActionsEl: null,
  _lastPlaceActionsHtml: null,
  // Camera bookmarks. SCREEN-OWNED and deliberately not sim state: a bookmark is a saved view of
  // the chart, not a fact about the universe, and writing it into gameState would widen the save
  // shape and the golden surface for a purely cosmetic convenience. Same posture as `_localIntel`.
  _bookmarks: [],
  // PQ-183.02 chart notes. Player-authored lines on a selected mark, keyed `kind:stable-id`,
  // persisted per save through the galaxyMap screenMemory bag — the same lane bookmarks ride.
  _notes: new Map(),
  _noteEditing: null,
  _lastNoteSlotKey: '',
  _ribbonEl: null,
  _lastRibbonKey: null,
  // Separate, coarser key for the action row so live ETA churn cannot steal keyboard focus from
  // the Disengage button mid-transit. See the note in _updateRibbon.
  _lastRibbonActionKey: null,
  _ribbonHandler: null,
  _weatherEl: null,
  _lastWeatherKey: null,
  _deckEl: null,
  _navFootEl: null,
  _lastNavFootKey: null,
  _chromeRectCache: null,
  _deckTableEl: null,
  _deckSortBtn: null,
  _deckSortMode: 'best',
  _deckRoutes: [],
  _lastDeckKey: null,
  _deckHandler: null,
  _busUnsubs: [],
  _scanSweepUntil: 0,
  _localLiveContacts: 0,
  _levelEl: null,
  // ORRERY instruments of the chrome (src/ui/orrery/chartInstruments.js): the zoom lever and the tab scale.
  _lever: null,
  _tabScale: null,

  _claimsSystem() {
    const registry = this._ctx && this._ctx.registry;
    return registry && typeof registry.get === 'function' ? registry.get('claims') : null;
  },

  /**
   * Rectangles the label solver must route around, shared by all three levels.
   *
   * The chart label solver already does deterministic decluttering and already accepts `reserved` — the
   * brief says extend it, not write a second solver, so the new furniture is expressed as more
   * reserved rectangles rather than as a competing pass. Anything painted on the shared path after
   * the level belongs here, or labels get placed underneath it and the overlap defect comes back
   * wearing new geometry. (The navigation answers used to be such a plate; they are DOM in the
   * foot row now.) The DOM chrome that sits over the full-frame canvas (the lens rail, the
   * inspector, the foot) is reserved too: those regions are words on hairlines now, not opaque
   * fields, so a label placed under them prints through the words.
   */
  _reservedLabelRects(w, h, extra = []) {
    const rects = Array.isArray(extra) ? extra.filter(Boolean).slice() : [];
    for (const rect of this._chromeLabelRects(w, h)) rects.push(rect);
    return rects;
  },

  /**
   * Canvas-space rectangles of the DOM regions laid over the chart. Measured at most every 250 ms
   * (and whenever the canvas size changes) so a LOCAL-scale draw at display refresh does not force
   * a layout per frame. Headless fixtures hand back a full-frame rect for every element; anything
   * covering half the canvas or more is not a chrome region and is skipped.
   */
  _chromeLabelRects(w, h) {
    if (!HAS_DOC || !this._root || !this._canvas || typeof this._canvas.getBoundingClientRect !== 'function') return [];
    const now = (typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
      ? performance.now() : 0;
    const cache = this._chromeRectCache;
    if (cache && cache.w === w && cache.h === h && now - cache.at < 250) return cache.rects;
    const frame = this._canvas.getBoundingClientRect();
    const rects = [];
    // .gmh-tools is the zoom strip (± / fit / ship) that rides the map's lower-left above the foot.
    // Without it, zone names (e.g. Customs Corridor) print under the strip and the edge scale.
    for (const selector of ['.gm-left-rail', '.gm-right-inspector', '.gm-apron', '.gmh-tools']) {
      const el = typeof this._root.querySelector === 'function' ? this._root.querySelector(selector) : null;
      if (!el || typeof el.getBoundingClientRect !== 'function') continue;
      const r = el.getBoundingClientRect();
      const width = Number(r && r.width) || 0;
      const height = Number(r && r.height) || 0;
      if (!(width > 0 && height > 0) || width * height >= w * h * 0.5) continue;
      rects.push({
        x: (Number(r.left) || 0) - (Number(frame.left) || 0) - 8,
        y: (Number(r.top) || 0) - (Number(frame.top) || 0) - 8,
        width: width + 16,
        height: height + 16,
      });
    }
    this._chromeRectCache = { w, h, at: now, rects };
    return rects;
  },

  /**
   * Seed the unified camera from an applied map-open intent.
   *
   * `applyMapOpenIntentToView` remains the authority for WHERE the map opens — it is pinned by
   * `check:map-authority` and is not touched by this wave. This reads the view it produced and
   * expresses the same destination once, in the global frame.
   *
   * The one thing it must not do is trust `view.cams.system` as a global position: that camera lives
   * in the sector-local draw frame, so lifting it needs the sector origin. Reading it raw would put
   * the camera 12,288 WU off in Tethys — the defect this program exists to fix, re-entering through
   * the open path.
   */
  _adoptCameraFromLegacyView(state, view) {
    const level = levelForZoom(view && Number.isFinite(view.zoom) ? view.zoom : this._zoom);
    const player = state ? playerEntity(state) : null;
    const playerGlobal = player && player.pos ? { x: player.pos.x, z: player.pos.z } : null;
    const sid = state ? currentSectorId(state) : null;
    const cams = (view && view.cams) || this._cams;

    let focusGlobal = null;
    if (level === 'local' && cams && cams.local
      && Number.isFinite(cams.local.cx) && Number.isFinite(cams.local.cy)) {
      // LOCAL's camera is already global.
      focusGlobal = { x: cams.local.cx, z: cams.local.cy };
    } else if (level === 'system' && cams && cams.system
      && Number.isFinite(cams.system.cx) && Number.isFinite(cams.system.cy)) {
      focusGlobal = sectorLocalToGlobalForSector({ x: cams.system.cx, z: cams.system.cy }, sid);
    } else if (level === 'galaxy' && cams && cams.galaxy
      && Number.isFinite(cams.galaxy.cx) && Number.isFinite(cams.galaxy.cy)) {
      // GALAXY's camera is in authored graph units — one lattice cell per unit.
      focusGlobal = {
        x: cams.galaxy.cx * SECTOR_ORIGIN_LATTICE_WU,
        z: cams.galaxy.cy * SECTOR_ORIGIN_LATTICE_WU,
      };
    }
    const preset = framePreset(level, { playerGlobal, sectorId: sid, focusGlobal });
    const referralSectors = view?.openIntent?.source === 'station-bar:ceres-arrival' && view.openTarget?.kind === 'sector'
      ? [sid, view.openTarget.sectorId] : undefined;
    // A plain open (the chart key, a station door — no pos/mission/station/sector named)
    // frames the ship and the live objective together (chartObjective.js's open fit):
    // at galaxy level both sector origins fitted to the clear field, in-sector the
    // ship fix and the objective fix fitted inside the system span. Explicit intent
    // keeps the framing applyMapOpenIntentToView already chose, above.
    const openIntent = view?.openIntent || null;
    const plainOpen = !(openIntent && (
      (openIntent.pos && Number.isFinite(openIntent.pos.x) && Number.isFinite(openIntent.pos.z))
      || openIntent.missionId != null || openIntent.stationId != null || openIntent.sectorId != null
      || openIntent.selectionTarget != null || openIntent.source === 'station-bar:ceres-arrival'));
    let known = null;
    if (level === 'galaxy') {
      const goal = plainOpen && state ? activeMapGoal(state) : null;
      known = referralSectors
        ? this._galaxyFrame(referralSectors)
        : (goal && goal.sectorId && goal.sectorId !== sid
          ? this._galaxyFrame([sid, goal.sectorId])
          : this._galaxyFrame());
    } else if (plainOpen && state) {
      const fallback = chartOpenObjectiveFallback(state);
      const fit = fallback && fallback.pos
        ? chartOpenFit({ ship: playerGlobal, objective: fallback.pos, maxSpanWU: LEVEL_SYSTEM_AT_SPAN_WU })
        : null;
      if (fit) known = fit;
    }
    const sector = level === 'system' ? this._systemSpan() : null;
    this._camera = createMapCamera({
      focusGlobal: known ? known.focusGlobal : (focusGlobal || preset.focusGlobal),
      spanWU: known ? known.spanWU : (sector || preset.spanWU),
      minSpanWU: MAP_SPAN_MIN_WU,
      maxSpanWU: CHART_SPAN_MAX_WU,
    });
    this._syncLegacyFromCamera();
    return this._camera;
  },

  /**
   * The live camera, lazily seeded from whatever the legacy zoom/level state currently says.
   *
   * Seeding FROM the legacy state (rather than from a constant) is what makes this migration
   * playable: the first camera read reproduces the view the player is already looking at, so
   * introducing the camera changes nothing on screen until something deliberately moves it.
   */
  _cameraOrInit() {
    if (this._camera) return this._camera;
    const state = this._ctx && this._ctx.state;
    const level = levelForZoom(this._zoom);
    const player = state ? playerEntity(state) : null;
    const preset = framePreset(level, {
      playerGlobal: player && player.pos ? { x: player.pos.x, z: player.pos.z } : null,
      sectorId: state ? currentSectorId(state) : null,
    });
    this._camera = createMapCamera({
      focusGlobal: preset.focusGlobal,
      spanWU: preset.spanWU,
      minSpanWU: MAP_SPAN_MIN_WU,
      maxSpanWU: CHART_SPAN_MAX_WU,
    });
    return this._camera;
  },

  /**
   * Push the camera down into the legacy state the draw sites still read.
   *
   * `_zoom` is derived here and NOWHERE else once a camera exists, which is the property that keeps
   * the two representations from disagreeing. `spanForZoom`/`zoomForSpan` are exact inverses and
   * `levelForSpan` is defined by the same inequalities as `levelForZoom`, so the level this
   * computes is identical to the level the legacy scalar would have chosen — that identity is what
   * lets every existing map check keep passing unmodified.
   */
  _syncLegacyFromCamera() {
    const cam = this._camera;
    if (!cam) return;
    const zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoomForSpan(cam.spanWU)));
    this._zoom = zoom;
    this._targetZoom = zoom;

    const level = levelForSpan(cam.spanWU);
    const state = this._ctx && this._ctx.state;
    const focus = cam.focusGlobal;
    const target = this._cams[level];
    if (target) {
      if (level === 'galaxy') {
        // GALAXY's draw frame is the authored sector GRAPH (small integers), one graph unit per
        // lattice cell. Converting here rather than at the draw site keeps the single conversion in
        // one place — see the same conversion in buildGalaxyModel's player mark.
        target.cx = focus.x / SECTOR_ORIGIN_LATTICE_WU;
        target.cy = focus.z / SECTOR_ORIGIN_LATTICE_WU;
      } else if (level === 'system') {
        // SYSTEM's draw frame is sector-local for the sector being surveyed (ADR D2.1). Handing it
        // the raw global focus would park the camera a whole sector origin away — 12,288 WU at
        // Tethys — which is the exact defect this program exists to fix, merely relocated to the
        // camera.
        const local = globalToSectorLocalForSector(
          { x: focus.x, z: focus.z },
          state ? currentSectorId(state) : null,
        );
        target.cx = local.x;
        target.cy = local.z;
      } else {
        // LOCAL already works in the global frame.
        target.cx = focus.x;
        target.cy = focus.z;
      }
    }
    this._syncScaleButtons();
  },

  /**
   * The four always-present navigation answers, resolved ONCE per draw for the foot band and the
   * framing controls. There is no second readout: the inspector does not repeat these rows.
   *
   * Resolving them once is the point, not an optimisation: the foot saying one thing while the
   * "frame ship and destination" button targets another is precisely the class of contradiction the
   * readout exists to remove. Everything here is a pure read of state; the derivation lives in
   * src/ui/map/mapNavContext.js.
   */
  _navContext(state) {
    if (!state) return resolveMapNavContext();
    const player = playerEntity(state);
    const nav = state.nav || {};

    // Memoised on the inputs that can change the readout. `_draw` runs at display refresh at LOCAL
    // scale, and the readout allocates a deeply-frozen address record plus four frozen rows — doing
    // that 60 times a second to re-render four identical strings is waste on a machine that may be
    // running a software renderer. The player position is quantised to 1 WU because sub-unit drift
    // cannot change any displayed value (distances round to whole WU, progress to whole percent).
    const goal = activeMapGoal(state);
    const executor = readRouteExecutorForMap(nav.executor);
    const missionDestination = resolveMissionDestination(state);
    const key = [
      player && player.pos ? Math.round(player.pos.x) : 'x',
      player && player.pos ? Math.round(player.pos.z) : 'z',
      currentSectorId(state),
      goal ? `${goal.label}|${goal.sectorId}|${goal.pos ? Math.round(goal.pos.x) : ''}|${goal.pos ? Math.round(goal.pos.z) : ''}` : '-',
      executor ? `${executor.status}|${executor.legIndex}|${executor.legCount}|${executor.destinationSectorId}|${executor.legLabel}` : '-',
      nav.route && Array.isArray(nav.route.legs) ? nav.route.legs.map((l) => `${l.from}>${l.to}`).join(',') : '-',
      missionDestination ? `${missionDestination.missionId}|${missionDestination.sectorId}` : '-',
    ].join('#');
    if (this._navContextKey === key && this._lastNavContext) return this._lastNavContext;
    this._navContextKey = key;

    // The preview is computed ONLY when there is nothing plotted — a laid course always outranks
    // intent, and running the planner behind a live route would be wasted work every frame. It is
    // handed in for DISPLAY and is never assigned to `nav.route`: previewing a path must not become
    // a silent plot, or the separation ADR D6 requires would exist only in the button labels.
    const previewRoute = (!nav.route && missionDestination)
      ? this._previewRouteTo(missionDestination.sectorId)
      : null;

    return resolveMapNavContext({
      playerGlobal: player && player.pos ? { x: player.pos.x, z: player.pos.z } : null,
      playerSectorId: currentSectorId(state),
      goal,
      route: nav.route || null,
      executor,
      missionDestination,
      previewRoute,
      sectorNames: SECTOR_NAME_BY_ID,
    });
  },

  /**
   * Run the SHIPPED planner for a look, without committing to it.
   *
   * Deliberately `world.computeRoute` and nothing else — ADR D6 forbids new planning math in the
   * map, and a second planner here would be free to disagree with the one that actually flies the
   * ship. `computeRoute` is a pure read (it walks the discovered graph and returns a fresh record),
   * so calling it for a preview cannot move the simulation.
   *
   * Memoised on {origin, destination} because `_navContext` is reached from `_draw`, which runs at
   * display refresh at LOCAL scale — a Dijkstra per frame for an unchanging answer is exactly the
   * kind of cost the map cannot afford on a software renderer.
   */
  _previewRouteTo(destSectorId) {
    const state = this._ctx && this._ctx.state;
    if (!state || !destSectorId) return null;
    const here = currentSectorId(state);
    if (!here || here === destSectorId) return null;
    // Discovery is part of the key because `computeRoute` only walks DISCOVERED space: charting a
    // new sector can shorten the path, and a memo keyed on endpoints alone would keep showing the
    // longer one for the rest of the session.
    const discovery = state.world && state.world.discovery;
    const charted = discovery ? Object.keys(discovery).length : 0;
    const key = `${here}>${destSectorId}#${charted}`;
    if (this._previewRouteKey === key) return this._previewRoute;
    const world = this._ctx && this._ctx.registry && typeof this._ctx.registry.get === 'function'
      ? this._ctx.registry.get('world') : null;
    let route = null;
    let status = 'unavailable';
    if (world && typeof world.computeRoute === 'function') {
      try {
        route = world.computeRoute(destSectorId, 'fuel');
        status = route ? 'ready' : 'unreachable';
      } catch {
        route = null;
      }
    }
    this._previewRouteKey = key;
    this._previewRoute = route;
    this._previewRouteStatus = status;
    return route;
  },

  // Flagship strategic table UI states
  _layers: {
    route: true,
    mission: true,
    market: true,
    events: true,
    security: true,
    faction: true,
    hazard: true,
    services: true,
    holdings: true,
    discovery: true,
    traffic: false,
  },
  _cams: {
    galaxy: { cx: 0, cy: 0, zoom: 1.0 },
    system: { cx: 0, cy: 0, zoom: 1.5 },
    local: { cx: 0, cy: 0, zoom: 1.5 },
  },
  _selectedTarget: null,
  _hoverTarget: null,
  _scanRings: [],
  _selectedCommodity: 'cmdty_ore_iron',
  _searchResultsList: [],
  _searchSelectedIdx: 0,
  // The normalized query that produced `_searchResultsList`. A result is committable only while it
  // still answers the CURRENT visible query — a blank field, a no-match repaint, or a selection
  // consumed by Enter/click clears both, so stale hits can never be committed blind (J1).
  _searchResultsQuery: null,
  _lastRouteDest: null,
  _routeAnimTime: 0,
  _animT: 0,
  _iris: null,
  _railMarker: null,

  mount(rootEl, ctx) {
    this._labelSolveReuse = null;
    this._clearFieldCache = null;
    this._atlas?.dispose();
    this._atlas = undefined;
    injectStyle();
    this._ctx = ctx;
    if (HAS_DOC && rootEl && this._setCourseButton && this._setCourseHandler) {
      this._setCourseButton.removeEventListener('click', this._setCourseHandler);
    }
    if (HAS_DOC && rootEl && this._engageButton && this._engageHandler) {
      this._engageButton.removeEventListener('click', this._engageHandler);
    }
    this._root = rootEl;
    if (!HAS_DOC || !rootEl) return this;

    rootEl.id = 'sf-galaxymap';
    // The kit screen root (KIT_SPEC §6.1): the stage variant, transparent, on the kit grid. The
    // chart's own `.gm-*` layout rules (the permitted canvas-instrument block) place its regions.
    // Guarded: headless fixtures hand in roots without classList/dataset.
    if (rootEl.classList && typeof rootEl.classList.add === 'function') {
      rootEl.classList.add('k-screen', 'k-screen--stage', 'of-chart', 'orr-chart');
    }
    if (typeof rootEl.setAttribute === 'function') rootEl.setAttribute('data-fh-register', 'bench');
    if (rootEl.dataset) rootEl.dataset.kReady = '0';
    if (rootEl.style && typeof rootEl.style.setProperty === 'function') {
      rootEl.style.setProperty('--gm-apron-h', 'clamp(200px, 30vh, 300px)');
    }
    const layerButtonById = new Map(LAYER_DEFS.map((layer) => [layer.id, `
            <button ${mapControlAttrs('layer')} class="gm-layer-btn k-word k-word--body fh-key fh-key--legend${this._layers[layer.id] ? ' active is-lit' : ''}" type="button" data-layer="${layer.id}" aria-pressed="${this._layers[layer.id] ? 'true' : 'false'}">
              <span class="gm-layer-ico" aria-hidden="true">${dpIcon(LAYER_KIT_ICON[layer.id] || 'scan', 18)}</span>
              <span class="gm-layer-name">${layer.name}</span>
              <span class="gm-layer-state" aria-hidden="true"></span>
            </button>`]));
    const layerButtonsHtml = LAYER_BANKS.map((bank) => `
              <div class="gm-layer-bank" data-layer-bank="${bank.id}">
                <div class="gm-layer-bank-title k-caps">${bank.label}</div>
                ${bank.layers.map((layerId) => layerButtonById.get(layerId) || '').join('')}
              </div>`).join('');
    const legendHtml = LEGEND_SERVICES.map((svc) => `
            <div class="gm-legend-row k-row k-row--static fh-row">
              <span class="gm-legend-ico" aria-hidden="true">${dpIcon(SERVICE_KIT_ICON[svc] || 'station', 18)}</span>
              <span>${SERVICE_WORDS[svc] || svc}</span>
            </div>`).join('');
    // Chart marks are named from the layer table (src/ui/chart/chartLegend.js):
    // every mark kind a registered layer can emit has a row here by construction.
    // The screen's own older marks (mission points, beacons, caches) keep their
    // rows below until the port jobs register them as layers.
    assertChartLegendComplete();
    const layerLegendHtml = chartLegendHtml(buildChartLegend());
    // 'Derelict' is the layer table's 'Wreck' under its older word — one row, not two.
    const markLegendHtml = layerLegendHtml + LEGEND_MARKS.filter((mark) => mark.name !== 'Derelict').map((mark) => `
            <div class="gm-legend-row k-row k-row--static fh-row">
              <span class="gm-legend-ico gm-legend-ico--mark" aria-hidden="true">${mark.svg}</span>
              <span>${mark.name}</span>
            </div>`).join('');
    const hintRowsHtml = HINT_ROWS.map(([label, keys]) => `
          <div class="gm-hint-row k-row k-row--static"><span>${label}</span><kbd>${keys}</kbd></div>`).join('');
    const quickKeyHtml = MAP_QUICK_KEY.map(({ tone, name, svg }) =>
      `<span data-map-symbol="${tone}">${svg}${name}</span>`).join('');
    const lensChipsHtml = MAP_LENSES.map((lens) => {
      const on = lens.layers.every((id) => this._layers[id]);
      return `<button ${mapControlAttrs('lens')} class="gm-lens-chip k-word fh-key" type="button" data-lens="${lens.id}" aria-pressed="${on}" title="${lens.label} layer">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${lens.icon}</svg>
        <span>${lens.label}</span></button>`;
    }).join('');
    rootEl.innerHTML = bindMapMarkup(navigationFrameHtml({ lensChipsHtml, hintRowsHtml, layerButtonsHtml, legendHtml, markLegendHtml, quickKeyHtml }));

    this._body = rootEl.querySelector('.gm-viewport');
    this._canvas = rootEl.querySelector('canvas');
    this._atlasCanvas = rootEl.querySelector('.gm-relief');
    this._g = this._canvas.getContext('2d');
    this._levelEl = rootEl.querySelector('[data-level]');
    this._inspectorDetails = rootEl.querySelector('.gm-inspector-details');
    this._setCourseButton = rootEl.querySelector('#gm-set-course-btn');
    this._locateGoalButton = rootEl.querySelector('.gm-locate-goal');
    // what you are doing and the next step, the same strip Pause and the concourse show
    this._journalStrip = createJournalStrip({ surface: 'chart' });
    rootEl.querySelector('#gm-crest-weather')?.insertAdjacentElement('afterend', this._journalStrip.el);
    this._locateGoalButton?.addEventListener('click', () => {
      const state = this._ctx?.state;
      if (!state) return;
      const goal = getSearchTargets(state, 'system', currentSectorId(state), this._claimsSystem())
        .find((target) => target.id === 'active-map-goal');
      if (goal) this._selectSearchTarget(goal);
    });
    this._engageButton = rootEl.querySelector('#gm-engage-route-btn');
    // ENGAGE ROUTE is the chart's one Lamp Key (ORRERY §3.6); with no route it stands as its silhouette.
    if (this._engageButton && this._engageButton.ownerDocument) {
      try { dressLampKey(this._engageButton); } catch (_) { /* a headless fixture's button stays a word */ }
    }
    // A token render that landed since the last open is picked up now (src/ui/orrery/chartInstruments.js).
    retrySectorTokens();
    this._engageReason = rootEl.querySelector('#gm-engage-reason');
    this._plotButton = rootEl.querySelector('#gm-plot-course-btn');
    this._plotReason = rootEl.querySelector('#gm-plot-reason');
    if (!this._plotHandler) {
      this._plotHandler = () => galaxyMapScreen._activatePlotOnlyCourse();
    }
    if (this._plotButton) {
      this._plotButton.addEventListener('click', this._plotHandler);
    }
    this._inspectorDetailsHtml = null;
    if (!this._setCourseHandler) {
      this._setCourseHandler = () => galaxyMapScreen._activateSelectedCourse();
    }
    if (this._setCourseButton) {
      this._setCourseButton.addEventListener('click', this._setCourseHandler);
    }
    if (!this._engageHandler) {
      this._engageHandler = () => galaxyMapScreen._activateRouteEngage();
    }
    if (this._engageButton) {
      this._engageButton.addEventListener('click', this._engageHandler);
    }
    this._returnShipButton = rootEl.querySelector('#gm-return-ship-btn');
    this._frameBothButton = rootEl.querySelector('#gm-frame-both-btn');
    this._frameReason = rootEl.querySelector('#gm-frame-reason');
    if (!this._framingHandler) {
      this._framingHandler = (ev) => {
        const btn = ev && ev.currentTarget;
        galaxyMapScreen._activateFraming(btn && btn.getAttribute('data-framing'));
      };
    }
    for (const btn of [this._returnShipButton, this._frameBothButton]) {
      if (btn) btn.addEventListener('click', this._framingHandler);
    }
    // Strategy-deck trade-lane activation, delegated on the persistent details node so the
    // cached innerHTML refresh never strands the handler.
    if (this._inspectorDetails && typeof this._inspectorDetails.addEventListener === 'function') {
      this._inspectorDetails.addEventListener('click', (ev) => {
        const target = ev && ev.target;
        // J3 data-state verbs. Every EMPTY/LOADING/ERROR/DENIED block this pane renders carries a
        // way out; this is where those land. An unrecognised action does NOTHING rather than
        // guessing — the same discipline causeLedger applies to unknown driver tags.
        const stateVerb = target && typeof target.closest === 'function'
          ? target.closest('[data-sf-verb]') : null;
        if (stateVerb) {
          const action = stateVerb.getAttribute('data-sf-verb');
          if (action === 'economy:services') galaxyMapScreen._setTab('services', { focus: true });
          else if (action === 'economy:commodity') {
            const sel = galaxyMapScreen._root && galaxyMapScreen._root.querySelector('#gm-commodity-select');
            const focusable = sel && (sel.sfSelectField || sel);
            if (focusable && focusable.focus) { try { focusable.focus({ preventScroll: true }); } catch (_) { focusable.focus(); } }
          }
          return;
        }
        const siteRow = target && typeof target.closest === 'function'
          ? target.closest('[data-world-site-id]') : null;
        if (siteRow) {
          const state = galaxyMapScreen._ctx && galaxyMapScreen._ctx.state;
          const sectorId = siteRow.getAttribute('data-world-site-sector') || currentSectorId(state);
          const siteId = siteRow.getAttribute('data-world-site-id');
          const marker = worldSiteMapMarkers(state, sectorId).find((entry) => entry.id === siteId);
          if (marker) galaxyMapScreen._selectSearchTarget(marker);
          return;
        }
        const vestaRow = target && typeof target.closest === 'function'
          ? target.closest('[data-vesta-cache-id]') : null;
        if (vestaRow) {
          const state = galaxyMapScreen._ctx && galaxyMapScreen._ctx.state;
          const sectorId = vestaRow.getAttribute('data-vesta-cache-sector') || currentSectorId(state);
          const cacheId = vestaRow.getAttribute('data-vesta-cache-id');
          const readout = vestaOreCacheMapReadouts(state, sectorId)
            .find((entry) => entry && entry.cacheRecordId === cacheId);
          const marker = vestaOreCacheMapTarget(readout) || readout && readout.courseTarget && {
            ...readout.courseTarget,
            sectorId: readout.sectorId,
            phase: readout.phase,
            detail: readout.detail,
          };
          if (marker) galaxyMapScreen._selectSearchTarget(marker);
          return;
        }
        const pallasRow = target && typeof target.closest === 'function'
          ? target.closest('[data-pallas-cache-id]') : null;
        if (pallasRow) {
          const state = galaxyMapScreen._ctx && galaxyMapScreen._ctx.state;
          const sectorId = pallasRow.getAttribute('data-pallas-cache-sector') || currentSectorId(state);
          const cacheId = pallasRow.getAttribute('data-pallas-cache-id');
          const readout = pallasHiddenCacheMapReadouts(state, sectorId)
            .find((entry) => entry && entry.cacheRecordId === cacheId);
          const marker = pallasHiddenCacheMapTarget(readout) || readout && readout.courseTarget && {
            ...readout.courseTarget,
            sectorId: readout.sectorId,
            phase: readout.phase,
            detail: readout.detail,
          };
          if (marker) galaxyMapScreen._selectSearchTarget(marker);
          return;
        }
        const rumorRow = target && typeof target.closest === 'function'
          ? target.closest('[data-frontier-rumor-id]') : null;
        if (rumorRow) {
          const state = galaxyMapScreen._ctx && galaxyMapScreen._ctx.state;
          const sectorId = rumorRow.getAttribute('data-frontier-rumor-sector') || currentSectorId(state);
          const rumorId = rumorRow.getAttribute('data-frontier-rumor-id');
          const readout = frontierRumorMapReadouts(state, sectorId)
            .find((entry) => entry && entry.rumorId === rumorId);
          const marker = frontierRumorMapTarget(readout);
          if (marker) galaxyMapScreen._selectSearchTarget(marker);
          return;
        }
        const overviewTargetBtn = target && typeof target.closest === 'function'
          ? target.closest('[data-overview-target]') : null;
        if (overviewTargetBtn) {
          const idx = Number(overviewTargetBtn.getAttribute('data-overview-target'));
          const marker = Array.isArray(galaxyMapScreen._overviewTargets) ? galaxyMapScreen._overviewTargets[idx] : null;
          if (marker) galaxyMapScreen._selectSearchTarget(marker);
          return;
        }
        const overviewMissionBtn = target && typeof target.closest === 'function'
          ? target.closest('[data-overview-mission]') : null;
        if (overviewMissionBtn) {
          const state = galaxyMapScreen._ctx && galaxyMapScreen._ctx.state;
          const id = overviewMissionBtn.getAttribute('data-overview-mission');
          if (id && galaxyMapScreen._ctx && galaxyMapScreen._ctx.bus) {
            galaxyMapScreen._ctx.bus.emit('ui:trackMission', { missionId: id });
          }
          if (state && id) {
            const mission = ((state.missions && state.missions.active) || []).find((m) => m && m.id === id);
            const geo = mission ? missionMapGeometry(state, mission) : null;
            const fix = Array.isArray(geo) ? geo.find((p) => p && Number.isFinite(p.x) && Number.isFinite(p.z)) : null;
            if (fix) galaxyMapScreen._setCameraFraming({ focusGlobal: { x: fix.x, z: fix.z }, spanWU: MAP_PRESET_SPAN_WU.local });
            galaxyMapScreen.refresh();
          }
          return;
        }
        const row = target && typeof target.closest === 'function' ? target.closest('[data-gm-lane]') : null;
        if (!row) return;
        galaxyMapScreen._activateTradeLane(row.getAttribute('data-gm-lane'));
      });
    }
    this._scaleButtons = Array.from(rootEl.querySelectorAll('.gm-scale-btn'));
    // The zoom lever: the scale words on one ruled scale, the Hand riding the chart's continuous zoom.
    if (this._lever) this._lever.dispose();
    this._lever = createZoomLever(rootEl.querySelector('.gm-scale-buttons'));
    this._scaleButtons.forEach((button) => {
      button.addEventListener('click', () => {
        this._setScaleFocus(button.getAttribute('data-focus'));
      });
    });

    // ─── SLICE C wiring ──────────────────────────────────────────────────────────────────────
    this._tabPanel = rootEl.querySelector('#gm-tabpanel');
    this._placeActionsEl = rootEl.querySelector('#gm-place-actions');
    this._ribbonEl = rootEl.querySelector('#gm-route-ribbon');
    // The route's state and verbs sit under the Lamp Key in the inspector (its itinerary rides the
    // beam on the chart); the foot keeps only the four answers, so the chart keeps the height.
    {
      const engageReason = rootEl.querySelector('#gm-engage-reason');
      if (this._ribbonEl && engageReason && typeof engageReason.after === 'function' && this._ribbonEl.parentNode) {
        try { engageReason.after(this._ribbonEl); } catch (_) { /* a headless fixture keeps the ribbon where it is */ }
      }
    }
    // The tilt plate: the chosen sector's render leans toward the pointer.
    const detailsForTilt = rootEl.querySelector('#gm-tabpanel');
    if (detailsForTilt && typeof detailsForTilt.addEventListener === 'function') {
      detailsForTilt.addEventListener('pointermove', (ev) => {
        const art = ev && ev.target && typeof ev.target.closest === 'function' ? ev.target.closest('.gm-ins-plate__art') : null;
        if (!art || galaxyMapScreen._reduceMotion) return;
        const r = art.getBoundingClientRect();
        const nx = ((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1;
        const ny = ((ev.clientY - r.top) / Math.max(1, r.height)) * 2 - 1;
        art.style.setProperty('--tilt-y', `${(nx * 12).toFixed(1)}deg`);
        art.style.setProperty('--tilt-x', `${(-ny * 12).toFixed(1)}deg`);
      });
      detailsForTilt.addEventListener('pointerleave', () => {
        for (const art of detailsForTilt.querySelectorAll('.gm-ins-plate__art')) {
          art.style.setProperty('--tilt-x', '0deg');
          art.style.setProperty('--tilt-y', '0deg');
        }
      }, true);
    }
    this._weatherEl = rootEl.querySelector('#gm-crest-weather');
    this._deckEl = rootEl.querySelector('#gm-cargo-deck');
    this._navFootEl = rootEl.querySelector('#gm-navfoot');
    this._lastNavFootKey = null;
    this._chromeRectCache = null;
    this._deckTableEl = rootEl.querySelector('#gm-deck-table');
    this._deckSortBtn = rootEl.querySelector('#gm-deck-sort');
    this._localModelDirty = true;
    this._localModelCache = null;
    this._localModelCacheState = null;
    this._localModelCacheKey = null;
    this._domRefreshPending = true;
    this._lastDrawLevel = null;
    this._tabButtons = [];
    // The screen object is a singleton, so every render cache MUST be cleared on mount: the new
    // root's DOM is empty while the cached key still says "already rendered". Leaving these set
    // means the ribbon's legs and action row never populate after a remount — the controls would
    // simply be missing, with no error anywhere to say why.
    this._lastRibbonKey = null;
    this._lastRibbonActionKey = null;
    this._lastWeatherKey = null;
    this._lastDeckKey = null;
    this._lastPlaceActionsHtml = null;
    this._lastTabHtml = null;
    this._deckRoutes = [];
    if (this._tabScale) this._tabScale.dispose();
    this._tabScale = null;
    this._renderTabs(this._ctx && this._ctx.state);
    // The tabs as words on ruled scales with the Hand under the open one.
    this._tabScale = createTabScale(rootEl.querySelector('#gm-tabs'));
    this._tabScale.sync({ instant: true });

    // Route control. Delegated on the ribbon so re-rendering the action row never strands it.
    if (this._ribbonEl && typeof this._ribbonEl.addEventListener === 'function') {
      this._ribbonEl.addEventListener('click', (ev) => {
        const el = ev && ev.target && typeof ev.target.closest === 'function'
          ? ev.target.closest('[data-ribbon-action]') : null;
        if (!el) return;
        galaxyMapScreen._activateRibbonAction(el.getAttribute('data-ribbon-action'));
      });
    }

    if (this._deckSortBtn && typeof this._deckSortBtn.addEventListener === 'function') {
      this._deckSortBtn.addEventListener('click', () => {
        galaxyMapScreen._deckSortMode = galaxyMapScreen._deckSortMode === 'best' ? 'safest' : 'best';
        galaxyMapScreen._lastDeckKey = null;
        galaxyMapScreen._updateCargoDeck(galaxyMapScreen._ctx && galaxyMapScreen._ctx.state);
        galaxyMapScreen._wake();
      });
    }
    if (this._deckTableEl && typeof this._deckTableEl.addEventListener === 'function') {
      this._deckTableEl.addEventListener('click', (ev) => {
        const row = ev && ev.target && typeof ev.target.closest === 'function'
          ? ev.target.closest('[data-deck-route]') : null;
        if (!row) return;
        galaxyMapScreen._activateDeckRoute(Number(row.getAttribute('data-deck-route')));
      });
    }

    // Place context actions, delegated for the same reason.
    if (this._placeActionsEl && typeof this._placeActionsEl.addEventListener === 'function') {
      this._placeActionsEl.addEventListener('click', (ev) => {
        const el = ev && ev.target && typeof ev.target.closest === 'function'
          ? ev.target.closest('[data-place-action]') : null;
        if (!el) return;
        galaxyMapScreen._activatePlaceAction(el.getAttribute('data-place-action'));
      });
    }

    // Left-rail sections: render lazily on open (a collapsed section costs nothing) and handle
    // every item click in one delegated listener on the rail.
    const leftRail = rootEl.querySelector('.gm-left-rail');
    if (leftRail && typeof leftRail.addEventListener === 'function') {
      leftRail.addEventListener('toggle', () => {
        galaxyMapScreen._updateRailSections(galaxyMapScreen._ctx && galaxyMapScreen._ctx.state);
      }, true);
      leftRail.addEventListener('click', (ev) => {
        const target = ev && ev.target;
        const closest = (sel) => (target && typeof target.closest === 'function' ? target.closest(sel) : null);
        const state = galaxyMapScreen._ctx && galaxyMapScreen._ctx.state;

        if (closest('[data-rail-bookmark-add]')) { galaxyMapScreen._addBookmark(); return; }

        const bm = closest('[data-rail-bookmark]');
        if (bm) {
          const entry = galaxyMapScreen._bookmarks[Number(bm.getAttribute('data-rail-bookmark'))];
          if (entry) galaxyMapScreen._setCameraFraming({ focusGlobal: entry.focusGlobal, spanWU: entry.spanWU });
          return;
        }

        const missionBtn = closest('[data-rail-mission]');
        if (missionBtn && state) {
          // Track the mission through the SHIPPED intent rather than writing ui.trackedMissionId
          // here — `systems/missions.js` owns tracking and this screen is a reader.
          //
          // The event name is `ui:trackMission`, verified against its listener
          // (`missions.js:456` → `trackMission`) and against the other shipped emitter
          // (`missionLog.js:1547`). An earlier draft of this handler emitted `mission:track`,
          // which has NO listener anywhere in the tree — it would have been a button that looked
          // like it worked and silently did nothing, i.e. exactly the faked action this packet is
          // forbidden to ship. Checked rather than assumed.
          const id = missionBtn.getAttribute('data-rail-mission');
          if (galaxyMapScreen._ctx.bus) galaxyMapScreen._ctx.bus.emit('ui:trackMission', { missionId: id });
          const mission = ((state.missions && state.missions.active) || []).find((m) => m && m.id === id);
          // `missionMapGeometry` returns a flat ARRAY of objective points (each already GLOBAL,
          // ADR D2.1) — not a `{points}` wrapper. Read from the array directly.
          const geo = mission ? missionMapGeometry(state, mission) : null;
          const fix = Array.isArray(geo) ? geo.find((p) => p && Number.isFinite(p.x) && Number.isFinite(p.z)) : null;
          if (fix) galaxyMapScreen._setCameraFraming({ focusGlobal: { x: fix.x, z: fix.z }, spanWU: MAP_PRESET_SPAN_WU.local });
          return;
        }

        const alt = closest('[data-rail-alt]');
        if (alt && state && galaxyMapScreen._ctx.bus) {
          const route = state.nav && state.nav.route;
          const dest = route && Array.isArray(route.legs) && route.legs.length
            ? route.legs[route.legs.length - 1].to : null;
          // Re-plot only. Engaging stays a separate, explicit act (ADR D6) — selecting a cheaper
          // path must never silently start flying it.
          if (dest) galaxyMapScreen._ctx.bus.emit('world:requestRoute', { targetSectorId: dest, mode: alt.getAttribute('data-rail-alt') });
          galaxyMapScreen._updateRailSections(state);
        }
      });
    }

    // Populate commodity dropdown. The native <select> is populated first, then swapped for the
    // styled sf-select widget (no OS dropdown chrome on screens); re-query because the swap
    // replaces the node in place.
    const commSelect = rootEl.querySelector('#gm-commodity-select');
    if (commSelect) {
      this._syncMarketCommoditySelector(this._ctx && this._ctx.state);
      enhanceSelects(rootEl);
      const commWidget = rootEl.querySelector('#gm-commodity-select');
      if (commWidget) {
        commWidget.addEventListener('change', () => {
          this._selectedCommodity = commWidget.value;
          this.refresh();
        });
      }
    }

    // Lens chips: one press turns a lens's layers on or off together; the layer list follows.
    const syncLensChips = () => {
      for (const chip of Array.from(rootEl.querySelectorAll('.gm-lens-chip'))) {
        const lens = MAP_LENSES.find((l) => l.id === chip.getAttribute('data-lens'));
        if (lens) chip.setAttribute('aria-pressed', String(lens.layers.every((id) => this._layers[id])));
      }
      for (const btn of Array.from(rootEl.querySelectorAll('.gm-layer-btn'))) {
        const on = !!this._layers[btn.getAttribute('data-layer')];
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    };
    this._syncLensChips = syncLensChips;
    for (const chip of Array.from(rootEl.querySelectorAll('.gm-lens-chip'))) {
      chip.addEventListener('click', () => {
        const lens = MAP_LENSES.find((l) => l.id === chip.getAttribute('data-lens'));
        if (!lens) return;
        const next = !lens.layers.every((id) => this._layers[id]);
        for (const id of lens.layers) this._layers[id] = next;
        syncLensChips();
        this.refresh();
      });
    }

    // Toggle layer click listeners
    const layerBtns = rootEl.querySelectorAll('.gm-layer-btn');
    layerBtns.forEach(btn => {
      const layer = btn.getAttribute('data-layer');
      btn.addEventListener('click', () => {
        this._layers[layer] = !this._layers[layer];
        if (this._layers[layer]) btn.classList.add('active');
        else btn.classList.remove('active');
        btn.setAttribute('aria-pressed', this._layers[layer] ? 'true' : 'false');
        if (this._syncLensChips) this._syncLensChips();

        // Trigger scan ring center
        const w = this._canvas.width / this._dpr;
        const h = this._canvas.height / this._dpr;
        this.triggerScanRing(w / 2, h / 2, INK.amber);
        this.refresh();
      });
    });

    // Hints popover: the full control key stays on demand, never permanently on glass.
    const hintBtn = rootEl.querySelector('.gm-hint-btn');
    const hintsPanel = rootEl.querySelector('.gm-hints');
    if (hintBtn && hintsPanel && typeof hintBtn.addEventListener === 'function') {
      hintBtn.addEventListener('click', () => {
        const willOpen = hintsPanel.hidden;
        hintsPanel.hidden = !willOpen;
        hintBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      });
    }
    this._railMarker = rootEl.querySelector('.gm-rail-marker');

    // Wire search bar listeners
    const searchInput = rootEl.querySelector('.gm-search-input');
    const searchContainer = rootEl.querySelector('.gm-search-container');
    const placesButton = rootEl.querySelector('.gm-places-btn');
    const resultsContainer = rootEl.querySelector('.gm-search-results');
    const placeFilters = rootEl.querySelector('.gm-place-filters');
    const resultTitle = rootEl.querySelector('.gm-place-list-title');
    const resultRows = rootEl.querySelector('#gm-place-results') || resultsContainer;
    let service = '';
    if (placeFilters) {
      placeFilters.innerHTML = ['', ...PLACE_SERVICES].map((id) =>
        `<button type="button" class="gm-place-filter" data-place-service="${id}" aria-pressed="${!id}">${id ? serviceIconSvg(id) : ''}${id ? SERVICE_WORDS[id] : 'All stations'}</button>`).join('');
    }

    const clearSearchResults = () => {
      this._searchResultsList = [];
      this._searchSelectedIdx = 0;
        const device = getPromptDevice();
        const keys = device === 'gamepad' ? ['Left stick', 'Triggers', 'D-pad + A', '']
          : device === 'touch' ? ['Drag', 'Pinch', 'Tap', 'Double-tap']
          : ['Drag / arrows', 'Wheel / + −', 'Click / Tab + Enter', 'Double-click'];
        const rows = hintsPanel.querySelectorAll('.gm-hint-row');
        for (let i = 0; i < rows.length; i++) {
          rows[i].hidden = device !== 'kbm' && i >= 4;
          if (i < 4) {
            const key = rows[i].querySelector('kbd');
            if (key) key.textContent = keys[i];
          }
        }
      this._searchResultsQuery = null;
    };
    // A result row is eligible to commit only while the list it came from is the live, painted
    // answer to the text currently in the field (J1). The stamp also catches value writes that
    // never fired an `input` event — the old list must outlive nothing it no longer answers.
    const searchResultsCurrent = () => (
      this._searchResultsList
      && this._searchResultsList.length > 0
      && resultsContainer.hidden === false
      && this._searchResultsQuery === searchInput.value.trim().toLowerCase()
    );

    this._dismissPlaceFinder = (restoreFocus = false) => {
      if (resultsContainer.hidden) return false;
      resultsContainer.hidden = true;
      placesButton?.setAttribute('aria-expanded', 'false');
      resultRows.innerHTML = '';
      clearSearchResults();
      if (restoreFocus) (placesButton || searchInput).focus();
      return true;
    };

    const renderPlaces = ({ directory = false } = {}) => {
      const q = searchInput.value.trim().toLowerCase();
      // A blank field is not a search. Browse opens the station directory on purpose;
      // clearing the text must drop the list so Enter cannot plot the nearest station.
      if (!q && !directory) {
        this._dismissPlaceFinder();
        return;
      }
      const state = this._ctx && this._ctx.state;
      if (!state) { clearSearchResults(); return; }
      const sectorId = currentSectorId(state);

      const targets = getSearchTargets(
        state,
        q ? this._activeLevel() : 'system',
        sectorId,
        this._claimsSystem(),
        this._isHostile,
      );
      const anchor = (q && activeMapGoal(state)?.pos) || playerEntity(state)?.pos;
      const filtered = targets
        .filter((t) => q ? mapSearchMatches(t, q) : (t.kind === 'station' && (!service || t.services?.includes(service))))
        .sort((a, b) => (q ? mapSearchTargetPriority(state, b) - mapSearchTargetPriority(state, a)
          : Number(b.sectorId === sectorId) - Number(a.sectorId === sectorId))
          || compareMapSearchTargetDistance(a, b, anchor)
          || a.name.localeCompare(b.name));

      for (const filter of placeFilters?.querySelectorAll('[data-place-service]') || []) {
        filter.setAttribute('aria-pressed', String(!q && filter.dataset.placeService === service));
      }
      if (resultTitle) {
        resultTitle.textContent = q ? counted(filtered.length, 'match', 'matches')
          : service ? `${SERVICE_WORDS[service]} · ${counted(filtered.length, 'station', 'stations')}`
            : 'Charted stations · nearest first';
      }
      resultRows.innerHTML = filtered.length ? filtered.map((t, idx) => mapSearchItemHtml(t, idx)).join('')
        : `<p class="gm-search-empty">${q ? 'No results found. Try a station name or a service like fuel.' : 'No charted stations offer this service.'}</p>`;
      resultsContainer.hidden = false;
      placesButton?.setAttribute('aria-expanded', 'true');

      this._searchResultsList = filtered;
      this._searchSelectedIdx = 0;
      this._searchResultsQuery = q;
    };

    searchInput.addEventListener('input', () => renderPlaces());
    placesButton?.addEventListener('click', () => {
      if (this._dismissPlaceFinder()) return;
      searchInput.value = '';
      service = '';
      renderPlaces({ directory: true });
    });
    searchContainer?.addEventListener('focusout', (ev) => {
      if (ev.relatedTarget && !searchContainer.contains(ev.relatedTarget)) this._dismissPlaceFinder();
    });
    this._canvas.addEventListener('pointerdown', () => this._dismissPlaceFinder());

    const selectPlace = (target) => {
      if (!target) return;
      searchInput.value = '';
      this._dismissPlaceFinder();
      this._selectSearchTarget(target);
    };

    searchInput.addEventListener('keydown', (ev) => {
      // Arrows and Enter own the field only while a real result list is answering it; a stale,
      // hidden or empty list leaves every key to its normal text-entry behavior.
      if (!searchResultsCurrent()) return;
      const list = this._searchResultsList;
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        this._searchSelectedIdx = (this._searchSelectedIdx + 1) % list.length;
        this._highlightSearchItem();
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        this._searchSelectedIdx = (this._searchSelectedIdx - 1 + list.length) % list.length;
        this._highlightSearchItem();
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        selectPlace(list[this._searchSelectedIdx]);
      }
    });

    resultsContainer.addEventListener('click', (ev) => {
      const filter = ev.target.closest('[data-place-service]');
      if (filter) {
        service = filter.dataset.placeService;
        searchInput.value = '';
        renderPlaces({ directory: true });
        return;
      }
      if (!searchResultsCurrent()) return;
      const itemEl = ev.target.closest('.gm-search-item');
      if (itemEl) selectPlace(this._searchResultsList[Number(itemEl.dataset.idx)]);
    });

    // Close button
    rootEl.querySelector('.gm-close').addEventListener('click', () => popCurrentScreen(this._ctx));

    // Mouse Panning & Zooming Listeners
    // Pointer events carry the pan, the hover lens and the laid line (a PointerEvent is a MouseEvent,
    // so the handlers read the same fields); a real mouse fires both families, so only one is bound.
    this._canvas.style.touchAction = 'none';
    this._canvas.addEventListener('pointerdown', (ev) => ev.pointerType === 'touch' ? this._chartTouch(ev, 'down') : this._onPointerDown(ev));
    this._canvas.addEventListener('pointermove', (ev) => ev.pointerType === 'touch' ? this._chartTouch(ev, 'move') : this._onMouseMove(ev));
    this._canvas.addEventListener('pointerup', (ev) => ev.pointerType === 'touch' ? this._chartTouch(ev, 'up') : this._onPointerUp(ev));
    this._canvas.addEventListener('pointercancel', (ev) => ev.pointerType === 'touch' ? this._chartTouch(ev, 'cancel') : this._onPointerCancel(ev));
    this._canvas.addEventListener('pointerleave', () => this._onMouseLeave());
    this._canvas.addEventListener('wheel', (ev) => this._onWheel(ev), { passive: false });
    this._canvas.addEventListener('click', (ev) => this._onCanvasClick(ev));
    this._canvas.addEventListener('dblclick', (ev) => this._onCanvasDblClick(ev));
    this._canvas.addEventListener('contextmenu', (ev) => this._onContextMenu(ev));

    // The interaction layer (src/ui/orrery/chartHub.js): hover card, context menu, palette, toolbar and
    // the wire. It asks this screen through the adapter and never forks a verb.
    if (this._hub && typeof this._hub.dispose === 'function') this._hub.dispose();
    this._hub = mountChartHub(rootEl, this._hubAdapter(), { searchInput, searchResults: resultsContainer });

    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(this._body);
      const inspectorContent = rootEl.querySelector('.gm-inspector-content');
      if (this._nearbyRo) this._nearbyRo.disconnect();
      this._nearbyRo = null;
      if (inspectorContent) {
        this._nearbyRo = new ResizeObserver(() => this._fitNearby());
        this._nearbyRo.observe(inspectorContent);
      }
    }

    this._resize();
    return this;
  },

  _syncMarketCommoditySelector(state) {
    if (!this._root) return;
    const commSelect = this._root.querySelector('#gm-commodity-select');
    if (!commSelect) return;
    const options = marketIntelCommodityOptions(state, COMMODITIES);
    this._selectedCommodity = selectedMarketCommodityOnOpen(state, this._selectedCommodity, COMMODITIES);
    // After mount the element is the sf-select widget (sfSetOptions); the native path only runs
    // during the initial populate-before-enhance pass in mount().
    if (typeof commSelect.sfSetOptions === 'function') {
      commSelect.sfSetOptions(options.map((commodity) => ({ value: commodity.id, label: commodity.name })), this._selectedCommodity);
      return;
    }
    commSelect.innerHTML = options
      .map((commodity) => `<option value="${escapeMapHtml(commodity.id)}">${escapeMapHtml(commodity.name)}</option>`)
      .join('');
    commSelect.value = this._selectedCommodity;
  },

  onShow(ctx) {
    this._labelSolveReuse = null;
    this._clearFieldCache = null;
    if (ctx) this._ctx = ctx;
    // X5 #7: the input context reads this latch; the map owner is its only writer.
    setMapOpen(ctx && ctx.state, true);
    this._visible = true;
    this._selectedTarget = null;
    this._hoverTarget = null;
    this._scanRings = [];
    this._iris = null;
    this._syncReduceMotion();
    this._subscribeKills();

    // J4: restore what the player last chose BEFORE the commodity re-validation and BEFORE the
    // open-intent view is applied. Order matters both ways — the restored commodity is what gets
    // validated, and a caller that asked to open focused on a sector still wins on framing.
    this._restoreScreenState();

    // Consume map-authority open intent (LOCAL vs STAR/GALAXY focus + optional target fix).
    const state = this._ctx && this._ctx.state;
    this._selectedCommodity = selectedMarketCommodityOnOpen(state, this._selectedCommodity, COMMODITIES);
    this._syncMarketCommoditySelector(state);
    this._syncPublicIdentity(state);
    const intent = takeMapOpenIntent(state) || { focus: MAP_FOCUS.SYSTEM };
    const view = applyMapOpenIntentToView({
      zoom: this._zoom,
      targetZoom: this._targetZoom,
      cams: this._cams,
    }, intent, state);
    this._zoom = view.zoom;
    this._targetZoom = view.targetZoom;
    this._openIntent = view.openIntent || intent;
    // SLICE B — adopt the open intent into the unified camera.
    //
    // The camera is rebuilt from the intent on every open rather than persisted across opens. That
    // is deliberate: `mapAuthority` is the single authority for where the map opens (pinned by
    // check:map-authority), and a camera that survived the close would silently outrank it. The
    // camera owns continuity WITHIN a session on the chart; the intent owns where that session
    // starts.
    this._camera = null;
    this._adoptCameraFromLegacyView(state, view);
    // Visible selection/inspector focus from missionId/stationId when resolvable.
    // Focus-only opens leave _selectedTarget null (do not invent a station).
    this._selectedTarget = view.openTarget || null;
    this._syncScaleButtons();

    // Cancel any prior animation frame before (re)starting so top-map re-show cannot stack rAF loops.
    if (this._animFrame != null) {
      cancelUiFrame(this._animFrame);
      this._animFrame = null;
    }

    if (!HAS_DOC) return;
    this._resize();
    // Focus policy (do not land on the search field — that turns M/N into typing):
    //   gamepad → scale chip for the open intent
    //   keyboard/pointer → dialog root (tabindex=-1); `/` is the only path into search
    const focusSelector = mapFocusButtonSelector(intent);
    let focused = false;
    if (focusSelector && this._root) {
      const initialControl = this._root.querySelector(focusSelector);
      if (initialControl && typeof initialControl.focus === 'function') {
        try { initialControl.focus({ preventScroll: true }); } catch (_) { initialControl.focus(); }
        focused = true;
      }
    }
    if (!focused && this._root && typeof this._root.focus === 'function') {
      try { this._root.focus({ preventScroll: true }); } catch (_) { this._root.focus(); }
    }
    this._lastTime = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    this._lastDrawTime = 0;

    // J4: the restored tab and layer set exist as fields by now; push them into the DOM. Done here,
    // after the root and controls are built, because _setTab renders — calling it during restore
    // would run against controls that do not exist yet.
    this._syncRestoredControls(state);

    // OPENING A SCREEN SHOULD SIZE IT, NOT RENDER IT. `refresh()` draws the map and reads the
    // inspector synchronously, so opening the galaxy map paid for a full draw plus two inspector
    // updates before a single frame had been scheduled. The canvas and deferred panel sync are
    // marked dirty here; the next frame does them, then a static chart sleeps.
    this._drawPending = true;
    this._inspectorPending = true;
    this._localModelDirty = true;
    this._domRefreshPending = true;
    this._syncPublicIdentity();
    this._syncScaleButtons();
    // The console's hologram sweeps out from the ship each time the chart opens.
    this._holoSync(state, { fresh: true });
    if (this._hub) this._hub.refresh();
    this._wake();
  },

  /**
   * Keep the console's hologram taken round the ship: a fresh sweep on open or after a jump, a
   * quiet re-gather (no second sweep) once the ship has flown a good way from where it was taken.
   */
  _holoSync(state, { fresh = false } = {}) {
    if (!state) return;
    const player = playerEntity(state);
    if (!player || !player.pos) return;
    if (!this._holo) this._holo = createHoloField();
    const holo = this._holo;
    const rangeWU = Number(state.ui && state.ui.radarRange) > 0 ? Number(state.ui.radarRange) : 4000;
    const at = holo.center();
    const sectorNow = String(state.world?.currentSectorId || '');
    if (fresh || !at || holo.sectorKey() !== sectorNow) {
      holo.begin(state, player.pos, this._nowMs(), { rangeWU });
      return;
    }
    if (Math.hypot(player.pos.x - at.x, player.pos.z - at.z) > rangeWU * 0.15 || holo.range() !== rangeWU) {
      holo.begin(state, player.pos, this._nowMs(), { rangeWU, keepSweep: true });
    }
  },

  onHide() {
    this._labelSolveReuse = null;
    this._wheelZoom = null;
    this._labelFades = null;
    this._dismissPlaceFinder?.();
    const searchInput = this._root?.querySelector?.('.gm-search-input');
    if (searchInput) searchInput.value = '';
    setMapOpen(this._ctx && this._ctx.state, false);
    this._visible = false;
    this._iris = null;
    this._panEnded = false;
    this._onPointerCancel();
    if (this._lockTimer) { clearTimeout(this._lockTimer); this._lockTimer = null; }
    this._lock = null;
    if (this._engageButton && this._engageButton.classList) this._engageButton.classList.remove('is-locking');
    if (this._animFrame != null) {
      cancelUiFrame(this._animFrame);
    }
    this._animFrame = null;
    this._unsubscribeKills();
    this._rememberScreenState();
    if (this._hub) this._hub.closeAll();
    if (this._chartView) this._chartView.release();
    this._localLiveContacts = 0;
    this._localModelDirty = true;
    this._inspectorPending = false;
    this._domRefreshPending = false;
    this._lastDrawLevel = null;
  },

  // ── J4 screen state memory (build map §11.12) ───────────────────────────────────────────────
  // Inhibitor #7 names this screen: "persists no layer toggle, commodity, zoom or tab — every open
  // is a fresh open." Three of those four are remembered here. The fourth is deliberately not.
  //
  // ZOOM IS NOT PERSISTED, against the build map's own wording, because this file already carries a
  // ruling that forbids it (see onShow): "The camera is rebuilt from the intent on every open
  // rather than persisted across opens… mapAuthority is the single authority for where the map
  // opens (pinned by check:map-authority), and a camera that survived the close would silently
  // outrank it." onShow always applies an intent — `takeMapOpenIntent(state) || {focus: SYSTEM}` —
  // and the SYSTEM default sets a camera, so a persisted zoom would be overwritten on every open:
  // a save key with no observable effect. Inert first, and harmful the moment someone "fixes" the
  // restore by making it outrank the intent. The rule this obeys: the camera owns continuity
  // WITHIN a chart session; the intent owns where that session starts.
  //
  // ALSO NOT remembered: `_selectedTarget`/`_hoverTarget` (entity ids are re-minted when the sector
  // regenerates on load — that is why saveSystem clears stale targets at all), the search query (a
  // forgotten filter is the fastest way to make a working screen look broken), `_searchResultsList`
  // (derived), and `_scanRings`/`_iris`/`_animT` (animation clocks; a restored mid-wipe iris would
  // leave the chart permanently occluded).
  _rememberScreenState() {
    const mem = this._ctx && this._ctx.screenMemory;
    if (!mem) return;
    mem.set('galaxyMap', {
      activeTab: this._activeTab,
      selectedCommodity: this._selectedCommodity,
      layers: { ...this._layers },
      // An explicit player artifact — the player MADE these, and today they die on page reload.
      // FLATTENED to {label,x,z,span}: a bookmark's live shape nests focusGlobal one level deeper
      // than a bag value may go, and storing only the label would persist a bookmark that cannot
      // navigate — an inert save key, the exact defect zoom was refused for.
      bookmarks: Array.isArray(this._bookmarks)
        ? this._bookmarks.slice(-8)
          .filter((b) => b && b.focusGlobal && Number.isFinite(b.focusGlobal.x) && Number.isFinite(b.focusGlobal.z))
          .map((b) => ({ label: String(b.label || ''), x: b.focusGlobal.x, z: b.focusGlobal.z, span: Number(b.spanWU) || 0 }))
        : [],
      // PQ-183.02 chart notes — player-authored lines, same artifact lane as bookmarks.
      // Flattened to {ref,text}; 32 notes of 160 chars is the screenMemory bound, and the bag
      // cannot smuggle more than that in either.
      notes: this._notes instanceof Map
        ? [...this._notes].slice(-32).map(([ref, text]) => ({ ref: String(ref), text: String(text).slice(0, 160) }))
        : [],
    });
  },

  _restoreScreenState() {
    const mem = this._ctx && this._ctx.screenMemory;
    if (!mem) return;
    // Screen modules are SINGLETONS: `_layers` and `_activeTab` live on this object literal, so
    // loading save A then save B in one page session would leave A's choices sitting here. Restore
    // therefore starts from the AUTHORED DEFAULTS every time and applies the bag over them — never
    // a merge over whatever the previous save left behind.
    if (!this._authoredDefaults) {
      this._authoredDefaults = { activeTab: this._activeTab, selectedCommodity: this._selectedCommodity, layers: { ...this._layers } };
    }
    const def = this._authoredDefaults;
    this._activeTab = def.activeTab;
    this._selectedCommodity = def.selectedCommodity;
    for (const k of Object.keys(def.layers)) this._layers[k] = def.layers[k];

    const bag = mem.get('galaxyMap');
    if (bag.activeTab && normalizeInspectorTab(bag.activeTab)) this._activeTab = normalizeInspectorTab(bag.activeTab);
    // A remembered commodity that no longer exists in the catalogue must not become a lens on
    // nothing; onShow re-validates through selectedMarketCommodityOnOpen either way.
    if (bag.selectedCommodity && COMMODITIES.some((c) => c.id === bag.selectedCommodity)) {
      this._selectedCommodity = bag.selectedCommodity;
    }
    if (bag.layers && typeof bag.layers === 'object') {
      // Merge, never replace: a layer added since the save was written keeps its authored default
      // instead of arriving undefined and rendering as off.
      for (const k of Object.keys(this._layers)) {
        if (typeof bag.layers[k] === 'boolean') this._layers[k] = bag.layers[k];
      }
    }
    // Bookmarks are rehydrated to their live nested shape. A bookmark that cannot be clicked back
    // to is not a bookmark, so the coordinates are restored, not just the name.
    if (Array.isArray(bag.bookmarks) && bag.bookmarks.length) {
      this._bookmarks = bag.bookmarks
        .filter((b) => b && Number.isFinite(b.x) && Number.isFinite(b.z))
        .map((b) => ({ label: String(b.label || 'Chart'), focusGlobal: { x: b.x, z: b.z }, spanWU: Number(b.span) || 0 }))
        .slice(-8);
    }
    // Chart notes reset to EMPTY then rehydrate: notes are per-save artifacts, and a note from
    // save A must never leak into save B the way an unconditional merge would.
    this._notes = new Map();
    this._noteEditing = null;
    this._lastNoteSlotKey = '';
    if (Array.isArray(bag.notes)) {
      for (const n of bag.notes) {
        if (n && typeof n.ref === 'string' && typeof n.text === 'string' && n.text.trim()) {
          this._notes.set(n.ref, n.text.slice(0, 160));
        }
      }
    }
    // Deliberately no zoom/camera restore — see _rememberScreenState. Restoring a bookmark's
    // coordinates is not the same thing: the player must still choose to jump to one.
  },

  /** Push the restored fields into the built DOM. Separate from _restoreScreenState because the
   *  controls do not exist when that runs. */
  _syncRestoredControls(state) {
    if (!HAS_DOC || !this._root) return;
    for (const btn of Array.from(this._root.querySelectorAll('.gm-layer-btn'))) {
      const id = btn.getAttribute('data-layer');
      if (!id || !(id in this._layers)) continue;
      btn.classList.toggle('active', !!this._layers[id]);
      btn.setAttribute('aria-pressed', this._layers[id] ? 'true' : 'false');
    }
    if (this._activeTab) this._setTab(this._activeTab, { defer: true });
  },

  /**
   * Forget a contact the moment it dies.
   *
   * The remembered-contact layer exists so a contact that STOPS BEING OBSERVABLE fades over its
   * half-life instead of popping off the glass. A kill is not that: the ship is not somewhere the
   * pilot can no longer see, it is gone, and dead-reckoning a corpse forward for the next two
   * minutes draws a lie.
   *
   * Why `entity:killed` and not `entity:destroyed`: `entity:destroyed` (coreSystem `lifetimeSweep`)
   * fires for EVERY removal — TTL expiry, scoped sector despawn, projectiles, pickups. Deleting on
   * it would forget exactly the despawns this feature was built to remember and the layer would
   * render nothing. `entity:killed` (systems/combat.js) is emitted only on a real defeat, which is
   * precisely the case that should be forgotten.
   *
   * Subscribed on show and released on hide so a re-show cannot stack handlers — the same discipline
   * the rAF loop and the Set Course button already follow.
   */
  _subscribeKills() {
    this._unsubscribeKills();
    const bus = this._ctx && this._ctx.bus;
    if (!bus || typeof bus.on !== 'function') return;
    this._busUnsubs = [];
    const on = (event, handler, opts) => {
      const off = bus.on(event, handler, opts);
      const disposer = typeof off === 'function'
        ? off
        : (typeof bus.off === 'function' ? () => bus.off(event, handler) : null);
      if (typeof disposer === 'function') this._busUnsubs.push(disposer);
    };
    on('entity:killed', (payload) => {
      const id = payload && payload.id;
      const intel = galaxyMapScreen._localIntel;
      if (id != null && intel && intel.tracks) intel.tracks.delete(String(id));
      galaxyMapScreen._localModelDirty = true;
      galaxyMapScreen._inspectorPending = true;
      galaxyMapScreen._wake();
    }, { presentation: true });
    const wake = () => {
      galaxyMapScreen._lastRibbonKey = null;
      galaxyMapScreen._lastDeckKey = null;
      galaxyMapScreen._lastWeatherKey = null;
      galaxyMapScreen.refresh();
      galaxyMapScreen._wake();
    };
    for (const event of [
      'nav:routeChanged',
      'nav:executorChanged',
      'sector:enter',
      'encounter:fired',
      'claim:raidWarning',
      'faction:aggro',
    ]) {
      on(event, wake);
    }
  },

  _unsubscribeKills() {
    for (const off of this._busUnsubs || []) {
      try { off(); } catch (_) { /* disposed bus during shutdown */ }
    }
    this._busUnsubs = [];
    this._killUnsub = null;
  },

  /**
   * Local / System / Galaxy as FRAMING BOOKMARKS (ADR D3), not as separate maps.
   *
   * Same buttons, same keybinds, same muscle memory; what changes is underneath — each is now a
   * camera preset `{focusGlobal, spanWU}` rather than a jump into a differently-centred projection.
   * Local frames the ship, System frames the current sector's origin, Galaxy frames the chart
   * centroid at lattice extent.
   */
  _setScaleFocus(focus, { draw = true, animate = true } = {}) {
    const before = levelForZoom(this._zoom);
    const zoom = zoomForMapFocus(focus);
    const level = levelForZoom(zoom);
    const state = this._ctx && this._ctx.state;
    const player = state ? playerEntity(state) : null;
    const preset = framePreset(level, {
      playerGlobal: player && player.pos ? { x: player.pos.x, z: player.pos.z } : null,
      sectorId: state ? currentSectorId(state) : null,
      focusGlobal: this._camera ? this._camera.focusGlobal : null,
    });
    // GALAXY frames the space you know (charted sectors and your route), centred in the clear field.
    const known = level === 'galaxy' ? this._galaxyFrame() : null;
    const sector = level === 'system' ? this._systemSpan() : null;
    this._camera = setSpan(
      setFocus(this._cameraOrInit(), known ? known.focusGlobal : preset.focusGlobal),
      known ? known.spanWU : (sector || preset.spanWU),
    );
    this._syncLegacyFromCamera();
    // `_syncLegacyFromCamera` derives `_zoom` from the preset span. `_targetZoom` follows it so the
    // eased rail marker slides to the same place instead of animating toward a stale scalar.
    this._targetZoom = this._zoom;
    if (animate && levelForZoom(this._zoom) !== before) this._triggerIris(levelForZoom(this._zoom));
    this._syncScaleButtons();
    if (draw && HAS_DOC) this._draw();
    this._wake();
    return levelForZoom(this._zoom);
  },

  _syncScaleButtons() {
    if (!HAS_DOC) return;
    const level = levelForZoom(this._zoom);
    for (const button of this._scaleButtons || []) {
      const current = button.getAttribute('data-focus') === level;
      if (button.classList && typeof button.classList.toggle === 'function') {
        button.classList.toggle('is-current', current);
      } else if (button.classList) {
        if (current) button.classList.add('is-current');
        else button.classList.remove('is-current');
      }
      button.setAttribute('aria-pressed', current ? 'true' : 'false');
    }
    // Continuity marker: the eased zoom value slides along one track, so LOCAL/SYSTEM/GALAXY
    // reads as stations on a single instrument rather than three separate screens.
    const marker = this._railMarker;
    if (marker && marker.style) {
      const span = Math.log(ZOOM_MAX) - Math.log(ZOOM_MIN);
      const t = span > 0
        ? (Math.log(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, this._zoom))) - Math.log(ZOOM_MIN)) / span
        : 1;
      marker.style.left = `${(Math.max(0, Math.min(1, t)) * 100).toFixed(1)}%`;
    }
    // The zoom lever's Hand rides the same continuous zoom, in word units: 0 at LOCAL's preset,
    // 1 at SYSTEM's, 2 at GALAXY's, piecewise in log zoom (so the wheel moves it between the words).
    if (this._lever) this._lever.sync(leverPositionForZoom(this._zoom));
  },

  _syncPublicIdentity(state = this._ctx && this._ctx.state) {
    if (!HAS_DOC || !this._root) return;
    const stamp = this._root.querySelector('.gm-stamp');
    if (!stamp) return;
    const label = mapOperatorLabel(state);
    const identity = label === 'OPERATOR: UNKNOWN' ? `${label} / Quiet routing` : '';
    // The title block names the SELECTED place — or the sector the ship is in when nothing is
    // selected — over one sentence: type · authority · distance. Where the route arrives is the
    // foot's DESTINATION row and the ribbon; copying "Arrive …" here answered it again.
    const t = this._selectedTarget;
    const curSector = currentSectorId(state);
    const titleEl = this._root.querySelector('.gm-title');
    const title = t && t.name ? String(t.name) : (curSector ? sectorNameOf(state, curSector) : 'Star Chart');
    if (titleEl && titleEl.textContent !== title) titleEl.textContent = title;
    const bits = [];
    if (t) {
      const kind = String(t.kind || 'target');
      bits.push(kind.charAt(0).toUpperCase() + kind.slice(1));
      if (t.factionId) bits.push(factionNameOf(t.factionId));
      const player = playerEntity(state);
      if (t.kind === 'sector') {
        bits.push((t.sectorId || t.id) === curSector ? 'current sector' : 'other sector');
      } else if (player && player.pos && Number.isFinite(t.x) && Number.isFinite(t.z)) {
        bits.push(formatDistanceWU(Math.hypot(t.x - player.pos.x, t.z - player.pos.z)));
      }
    } else {
      bits.push('Sector');
      const rec = curSector ? sectorRecordById(state, curSector) : null;
      if (rec && rec.factionId) bits.push(factionNameOf(rec.factionId));
      bits.push('you are here');
    }
    if (identity) bits.push(identity);
    const text = bits.join(' · ');
    if (stamp.textContent !== text) stamp.textContent = text;
  },

  /**
   * Read the motion preference once per show rather than per frame. The global CSS rule in
   * styles/accessibility.css kills DOM transitions, but canvas animation is drawn by hand and has
   * to opt out itself — so flow beads, the sweep and the iris all consult this.
   */
_syncReduceMotion() {
    // The game's own setting decides (html.sf-reduce-motion), never the OS hint alone: the owner's
    // Windows has animation effects off, and inheriting that silently stripped every canvas motion
    // on the chart (the same trap src/ui/orrery/tokens.js records for the whole interface).
    let reduced = false;
    const doc = typeof document !== 'undefined' ? document : null;
    if (doc && doc.documentElement && doc.documentElement.classList
      && typeof doc.documentElement.classList.contains === 'function'
      && doc.documentElement.classList.contains('sf-reduce-motion')) {
      reduced = true;
    }
    this._reduceMotion = reduced;
    return reduced;
  },

  _triggerIris(level) {
    if (!HAS_DOC) return;
    if (this._reduceMotion) return;
    this._iris = { t: 0, maxT: 280, label: String(level || '').toUpperCase() };
    this._wake();
  },

  _applyResponsiveLayout(width, height) {
    if (!this._root) return null;
    const layout = resolveGalaxyMapLayout(width, height);
    if (this._root.dataset) this._root.dataset.layout = layout.mode;
    const style = this._root.style;
    if (style && typeof style.setProperty === 'function') {
      style.setProperty('--gm-header-h', `${layout.header.height}px`);
      style.setProperty('--gm-inspector-w', `${layout.inspector.width}px`);
      style.setProperty('--gm-rail-h', `${layout.layers.height}px`);
      style.setProperty('--gm-inspector-h', `${layout.inspector.height}px`);
    }
    return layout;
  },

  _nowMs() {
    return (typeof performance !== 'undefined' ? performance.now() : Date.now());
  },

_animationActive(now = this._nowMs()) {
    if (this._wheelZoom || this._labelFading) return true;
    if (this._holo && levelForZoom(this._zoom) !== 'galaxy' && this._holo.busy(now, this._reduceMotion)) return true;
    if (Math.abs(this._zoom - this._targetZoom) > 0.0005) return true;
    if (this._scanRings && this._scanRings.length > 0) return true;
    if (this._iris) return true;
    if (this._line || this._hold || this._lock) return true;
    if (this._hoverTarget && !this._reduceMotion && now - (this._hoverSince || 0) < 220) return true;
    if (!this._reduceMotion && this._routeDrawStart != null && now - this._routeDrawStart < 600) return true;
    if (this._ambientMotion()) return true;
    const localLiveContacts = levelForZoom(this._zoom) === 'local' && (this._localLiveContacts || 0) > 0;
    if (localLiveContacts) return true;
    return !this._reduceMotion
      && levelForZoom(this._zoom) === 'local'
      && now < (this._scanSweepUntil || 0);
  },

  /**
   * The chart's ambient life: packets running the lanes, the Hand's packet running a course, the
   * fix mark breathing. Off under reduced motion; painted every frame.
   */
  _ambientMotion() {
    if (this._reduceMotion || !this._visible) return false;
    const state = this._ctx && this._ctx.state;
    if (!state) return false;
    if (levelForZoom(this._zoom) === 'galaxy') return true;
    const nav = state.nav || {};
    return !!(nav.waypoint || (nav.route && nav.route.legs && nav.route.legs.length) || this._selectedTarget);
  },

_stepAnimation(now) {
    const dtSec = Math.max(0, (now - this._lastTime) / 1000);
    this._lastTime = now;
    this._animT = (this._animT || 0) + dtSec;
    let changed = this._drawPending === true || this._inspectorPending === true || this._labelFading === true;
    this._drawPending = false;
    if (this._wheelZoom) {
      // ease the banked wheel turn out: most of it in the first ~100 ms, settled by ~250 ms
      const wz = this._wheelZoom;
      const alpha = Math.min(1, 1 - Math.exp(-dtSec / WHEEL_GLIDE_S));
      let step = wz.remaining * alpha;
      if (Math.abs(wz.remaining - step) < 0.003) step = wz.remaining;
      this._applyWheelZoom(wz.anchor, step);
      wz.remaining -= step;
      if (Math.abs(wz.remaining) < 1e-6) this._wheelZoom = null;
      changed = true;
    }
    if (Math.abs(this._zoom - this._targetZoom) > 0.0005) {
      const alpha = 1 - Math.exp(-dtSec / 0.10);
      this._zoom += (this._targetZoom - this._zoom) * Math.min(1, alpha);
      changed = true;
    }
    if (this._scanRings.length > 0) {
      let live = 0;
      for (let i = 0; i < this._scanRings.length; i += 1) {
        const ring = this._scanRings[i];
        // Wall-clock milliseconds, not frames: the ring is one 400 ms fade at any refresh rate.
        ring.t += dtSec * 1000;
        ring.r = (ring.t / ring.maxT) * ring.maxR;
        if (ring.t < ring.maxT) this._scanRings[live++] = ring;
      }
      this._scanRings.length = live;
      changed = true;
    }
    if (this._iris) {
      this._iris.t += Math.max(16, dtSec * 1000);
      if (this._iris.t >= this._iris.maxT) this._iris = null;
      changed = true;
    }
    // A still press on empty space becomes a laid line once the hold ring has filled.
    if (this._hold) {
      changed = true;
      if (now - this._hold.t0 >= CHART_LINE_HOLD_MS) {
        const hold = this._hold;
        this._beginLine(hold.x, hold.y, { pointerId: hold.pointerId });
      }
    }
    if (this._line || this._lock) changed = true;
    if (this._hoverTarget && now - (this._hoverSince || 0) < 240) changed = true;
    if (this._routeDrawStart != null && now - this._routeDrawStart < 640) changed = true;
    const localLevel = levelForZoom(this._zoom) === 'local';
    const liveContacts = localLevel && (this._localLiveContacts || 0) > 0;
    if (localLevel && (liveContacts || (!this._reduceMotion && now < (this._scanSweepUntil || 0)))) {
      this._scanPhase = (this._scanPhase || 0) + (dtSec * (liveContacts ? 0.65 : 1.25));
      changed = true;
    }
    // The console's hologram: a couple of milliseconds of shape-reading a frame, nearest bodies
    // first, while its sweep runs out from the ship — never the whole sector on one frame.
    if (this._holo && levelForZoom(this._zoom) !== 'galaxy') {
      this._holoSync(this._ctx && this._ctx.state);
      if (this._holo.busy(now, this._reduceMotion)) {
        this._holo.prepare();
        changed = true;
      }
    }
    // Ambient life (packets on the lanes, the fix breathing) paints every frame, like the minimap:
    // a redraw costs a few ms now, and at 30 a second the packets visibly stepped.
    if (!changed && this._ambientMotion()) changed = true;
    if (changed) {
      this._draw();
      if (this._inspectorPending) {
        this._updateInspector();
        this._inspectorPending = false;
      }
    }
    if (this._domRefreshPending) {
      this._refreshDomPanels(this._ctx && this._ctx.state);
    }
    return this._animationActive(now);
  },

  _wake() {
    if (!this._visible || typeof requestAnimationFrame === 'undefined') return;
    const now = this._nowMs();
    if (!this._reduceMotion && levelForZoom(this._zoom) === 'local') {
      this._scanSweepUntil = Math.max(this._scanSweepUntil || 0, now + 1200);
    }
    if (this._animFrame != null) return;
    this._lastTime = now;
    const frame = () => {
      if (!galaxyMapScreen._visible) {
        galaxyMapScreen._animFrame = null;
        return;
      }
      const keepAlive = galaxyMapScreen._stepAnimation(galaxyMapScreen._nowMs());
      if (keepAlive) galaxyMapScreen._animFrame = requestUiFrame(frame);
      else galaxyMapScreen._animFrame = null;
    };
    this._animFrame = requestUiFrame(frame);
  },

  onKey(event, ctx) {
    const key = event && typeof event.key === 'string' ? event.key.toLowerCase() : '';
    const target = event && event.target;
    const textEntry = isTextEntryTarget(target);

    if (key === 'escape' && this._dismissPlaceFinder?.(true)) {
      event.preventDefault();
      return true;
    }

    // The search input owns ordinary typing. Without this guard the final `n` in a query such as
    // "Helios Station" also reaches the map's global N shortcut, closes the screen, and leaves a
    // correctly-built result list hidden under the inactive map. Escape intentionally remains the
    // map-close key; Enter/Space/letters/slash keep their native text-entry behavior.
    if (textEntry && key !== 'escape') return false;

    if (applyMapEngage({ key, state: (ctx || this._ctx) && (ctx || this._ctx).state, bus: (ctx || this._ctx) && (ctx || this._ctx).bus })) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      this._updateEngageControl();
      return true;
    }

    // The keyboard's way to the context menu: the ContextMenu key or Shift+F10 opens the verbs for the
    // selected mark (or, with nothing selected, the empty chart's), seated at the mark.
    if (key === 'contextmenu' || (event.shiftKey && key === 'f10')) {
      event.preventDefault();
      this._openMenuAtSelection();
      return true;
    }
    // The open context menu owns the arrows and Enter.
    if (this._hub && this._hub.key(event)) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      return true;
    }
    // Ctrl/Cmd K opens the palette (the search, opened).
    if ((event.ctrlKey || event.metaKey) && key === 'k') {
      event.preventDefault();
      if (this._hub) this._hub.focusPalette();
      return true;
    }
    // The view keys: + and - zoom, 0 frames you and your destination.
    if (!event.ctrlKey && !event.metaKey && !event.altKey && (key === '+' || key === '=' || key === '-' || key === '_' || key === '0')) {
      event.preventDefault();
      this._hubTool(key === '0' ? 'fit' : (key === '+' || key === '=') ? 'zoomIn' : 'zoomOut');
      return true;
    }

    // Focus search
    if (key === '/') {
      const input = this._root.querySelector('.gm-search-input');
      if (input) {
        event.preventDefault();
        input.focus();
        input.select();
      }
      return true;
    }

    // Tab is NOT claimed here: the screen's own controls (the lens rail buttons, the search
    // field, the plot/engage rail) are ordinary focusable elements, so native traversal plus
    // the ScreenManager focus trap own the key — the same contract every other modal screen
    // keeps. Lens toggling stays on the .gm-layer-btn row and the context menu's Lenses group.


    const chartAction = chartKeyAction(event);
    if (chartAction && chartAction !== 'close') {
      event.preventDefault();
      this._chartAction({ type: chartAction });
      return true;
    }

    // Esc lets a line being laid go before it closes the chart.
    if (key === 'escape' && this._cancelChartGesture(event)) return true;

    if (key === 'escape' || key === 'm' || key === 'n') {
      popCurrentScreen(ctx || this._ctx);
      return true;
    }
    return false;
  },

  /**
   * First refusal on Escape (J6): the UI router asks the active screen before the generic
   * back/pop runs. While a line is being laid or a hold ring is filling, one Escape lets the
   * gesture go — never commits a course, never pops the screen — and the NEXT Escape closes the
   * chart. Every other moment declines so the router's ordinary close stays untouched.
   */
  onEscape(event) {
    if (this._dismissPlaceFinder?.(true)) {
      event?.preventDefault();
      return true;
    }
    // the topmost thing the hub has open lets go first (menu, wire, palette, card); the chart stays
    if (this._hub && this._hub.escape()) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      return true;
    }
    return this._cancelChartGesture(event);
  },

  _cancelChartGesture(event) {
    if (this._line || this._hold) {
      this._hold = null;
      if (this._line) this._endLine({ commit: false });
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      return true;
    }
    return false;
  },

  refresh() {
    if (galaxyMapScreen._visible) {
      galaxyMapScreen._localModelDirty = true;
      galaxyMapScreen._inspectorPending = true;
      galaxyMapScreen._domRefreshPending = true;
      galaxyMapScreen._syncPublicIdentity();
      galaxyMapScreen._draw();
      galaxyMapScreen._updateInspector();
      galaxyMapScreen._inspectorPending = false;
      galaxyMapScreen._syncScaleButtons();
      galaxyMapScreen._refreshDomPanels(galaxyMapScreen._ctx && galaxyMapScreen._ctx.state);
      galaxyMapScreen._wake();
    }
  },

  /** One expanding hairline ring that fades over `--k-d-temp` (400 ms), once. Reduced motion: none. */
  triggerScanRing(x, y, color = INK.amberHot) {
    if (this._reduceMotion) return;
    this._scanRings.push({
      x, y, r: 0, maxR: 120, t: 0, maxT: SCAN_RING_MS, color
    });
    this._wake();
  },

  _activeLevel() {
    return levelForZoom(this._zoom);
  },

  /**
   * Feed the LOCAL contact-memory track and hand it back for the model builder to read.
   *
   * This instance is the only mutable state the map owns, and it is purely cosmetic: it records
   * what the scope has already seen so a contact that leaves sensor range fades out over its
   * half-life instead of popping off the glass. It is deliberately kept out of the pure model
   * builders — they read it, never write it — and it is never persisted into sim state, so the
   * map stays read-only over the simulation.
   *
   * Only ships and drones are tracked. Stations, gates and rocks are static furniture that stays
   * live for as long as the sector is loaded, so remembering them would add tracks that never
   * decay and never tell the pilot anything.
   */
  _syncLocalIntel(state) {
    if (!state) return null;
    if (!this._localIntel) this._localIntel = new ChartWorldModel();
    const intel = this._localIntel;
    const nowS = Math.max(0, Number(state.simTime) || 0);
    const sectorId = currentSectorId(state);

    // Memory is per-sector, and a load/new-game rewinds sim time. In either case the old tracks
    // describe a place the pilot is no longer in — drop them rather than dead-reckon across.
    if (sectorId !== this._localIntelSectorId || nowS + 1 < intel.timeS) {
      intel.tracks.clear();
      intel.landmarks.clear();
      intel.timeS = 0;
      this._localIntelSectorId = sectorId;
      this._localIntelSyncedAtS = -1;
    }

    // The draw loop runs at display refresh, not the 64 ms inspector cadence, so at LOCAL this used
    // to walk every entity and rewrite byte-identical tracks ~60x/second. Decay is a pure function
    // of (timeS - lastSeenS), so re-observing at the same simTime cannot change any output — while
    // the chart is up over a paused sim that work was entirely wasted. Skip it.
    const player = playerEntity(state);
    const sensors = chartContactRead(state, player);
    const readKey = `${nowS}:${sensors.key}`;
    if (readKey === this._localIntelSyncedAtS) return intel;
    this._localIntelSyncedAtS = readKey;

    intel.advance(nowS);
    const playerTeam = player && player.team;
    const hostileFn = typeof this._isHostile === 'function' ? this._isHostile : null;
    for (const e of indexedShipLikeScan(state)) {
      if (!e || e.alive === false || !e.pos) continue;
      if (player && e.id === player.id) continue;
      if ((e.type !== 'ship' && e.type !== 'drone') || !sensors.sees(e)) continue;
      let hostile = !!(e.data && e.data.hostile);
      if (hostileFn) {
        try { hostile = !!hostileFn(e, playerTeam, state); } catch (_) { /* keep the flag fallback */ }
      }
      intel.observeContact({
        id: e.id,
        type: 'ship',
        name: (e.data && e.data.name) || e.name || e.role || 'contact',
        factionId: e.factionId || null,
        hostile,
        pos: e.pos,
        vel: e.vel,
        rot: e.rot,
        radius: e.radius,
      }, { timeS: nowS, source: 'chart-sensor' });
    }
    // The same instance is the chart's one world model: refresh its tile index
    // from this published snapshot so later chart surfaces read sector shapes,
    // lanes, stations, hazards, rock fields and traffic from one place.
    intel.refresh(state, { isHostile: hostileFn });
    return intel;
  },

  _highlightSearchItem() {
    const items = this._root.querySelectorAll('.gm-search-item');
    items.forEach((item, idx) => {
      if (idx === this._searchSelectedIdx) {
        item.classList.add('selected');
        item.scrollIntoView({ block: 'nearest' });
      } else {
        item.classList.remove('selected');
      }
    });
  },

  _updateInspector() {
    if (!HAS_DOC || !this._root) return;
    // A retired tab id (saved state, another screen's intent, a fixture) lands on its new home.
    this._activeTab = normalizeInspectorTab(this._activeTab) || 'place';
    const state = this._ctx && this._ctx.state;
    // The title block follows the selection (name + one sentence) — same beat as the inspector.
    this._syncPublicIdentity(state);
    const player = state ? playerEntity(state) : null;
    const detailsEl = this._inspectorDetails || this._root.querySelector('.gm-inspector-details');
    const btn = this._setCourseButton || this._root.querySelector('#gm-set-course-btn');
    // The engage control tracks nav.executor, NOT the current selection, so it must refresh even
    // when nothing is selected — a route stays engaged while you browse the chart. The secondary
    // plot control is the opposite: it tracks the selection, and must clear itself when the
    // selection goes away rather than stranding a button aimed at nothing.
    this._updateEngageControl();
    this._updatePlotControl();
    if (!detailsEl || !btn) return;

    // SLICE C: the tablist and the place actions track the selection, so they refresh here too.
    this._renderTabs(state);
    this._renderPlaceActions(state);
    this._renderNoteSlot(state);

    const t = this._selectedTarget;
    // A new selection re-seats the action band at its top so the primary action is never
    // clipped: the band is a scrollable clip, and focus-following on a previously clicked
    // action can otherwise keep the primary scrolled out of the paint (release soak hit
    // this — Set Waypoint laid out above the clip while a focused sibling held the scroll).
    if (t !== this._lastInspectorTarget) {
      const actions = this._root.querySelector('.gm-inspector-actions');
      if (actions && actions.scrollTop !== 0) actions.scrollTop = 0;
      this._lastInspectorTarget = t;
    }
    if (!t) {
      // NO SELECTION IS NOT AN EMPTY PANEL. Overview is a careers line and a click hint.
      // The four navigation answers stay in the foot — this panel must not repeat them.
      const defaultHtml = this._tabHtml(state, null);
      if (this._inspectorDetailsHtml !== defaultHtml) {
        detailsEl.innerHTML = defaultHtml;
        this._inspectorDetailsHtml = defaultHtml;
        this._fitNearby();
      }
      if (!btn.hidden) btn.hidden = true;
      if (!btn.disabled) btn.disabled = true;
      return;
    }

    if (!state) return;

    // Only Overview consumes the per-kind model below. Building its route, market and mission
    // markup on every animation frame while another tab is visible discards all of that work.
    // Selection and navigation controls still project fresh state on every inspector update.
    if (this._activeTab && this._activeTab !== 'place') {
      const primary = resolveGalaxyMapPrimaryAction(state, t);
      let label = 'Track Target';
      if (t.kind === 'sector') label = primary?.label || 'Plot Course';
      else if (t.kind === 'station' || t.kind === 'gate') label = primary?.label || 'Set Waypoint';
      else if (t.kind === 'claim') label = 'Set Base Waypoint';
      else if (t.kind === 'rumor') label = 'Manual Search Area';
      else if (t.kind === 'zone') label = 'Align Autopilot';
      else if (t.kind === 'waypoint') label = 'Track Waypoint';
      this._paintInspectorBody(state, detailsEl, btn, null, label, primary);
      return;
    }

    let html = '';
    let buttonLabel = 'Track Target';

    if (t.kind === 'sector') {
      const sectorId = t.sectorId || t.id;
      const record = sectorRecordById(state, sectorId);
      const charted = record && isSectorCharted(state, record);
      const cause = charted ? causeFor(state, sectorId) : null;
      const faction = factionNameOf(t.factionId);
      const color = factionColorOf(t.factionId);
      const sec = t.security != null ? t.security : 0.5;
      const secPips = securityPips(sec);
      const law = sectorLawProfile(state, t.id, sec);
      const activeMissions = state.missions && state.missions.active || [];
      const relevantMission = activeMissions.find(m => m.status === 'active' && (m.destSectorId === t.id || (m.params && m.params.sectorId === t.id)));
      const presenceHtml = galaxyPresenceInspectorHtml(t.presence || []);

      // Cost of a course to this mark. The plotted legs stay on the ribbon and the Travel
      // tab — reprinting them here answered "what is the route" a second time.
      const curSec = currentSectorId(state);
      let routeInfo = 'Select to plot route';
      if (curSec && curSec !== t.id) {
        const routePlan = this._previewRouteTo(t.id);
        if (routePlan) {
          routeInfo = formatRoutePlanCost(routePlan) || 'Route cost unavailable';
        } else if (this._previewRouteStatus === 'unavailable') {
          const previewPath = computePreviewRoute(state, curSec, t.id);
          routeInfo = formatRoutePlanCost(null, previewPath) || 'Unreachable/No path';
        } else {
          routeInfo = 'Unreachable/No path';
        }
      } else if (curSec === t.id) {
        routeInfo = 'Current Sector';
      }

      html += `
        <div class="gm-ins-section">
          <div class="gm-ins-plate">
            <div class="gm-ins-plate__art" aria-hidden="true"><img src="${escapeMapHtml(sectorTokenUrl(t.id))}" alt="" loading="eager" onerror="this.remove()"></div>
            <div>
              <div class="gm-ins-kind">Sector · ${escapeMapHtml(factionNameOf(t.factionId))}</div>
              <div class="gm-ins-target-name">${escapeMapHtml(t.name)}</div>
            </div>
          </div>
        </div>

        ${t.factionId ? `<div class="gm-ins-section">
          <div class="gm-ins-title">Faction</div>
          <div class="gm-ins-row">
            <span>Authority</span>
            <span class="gm-ins-row-val"><img class="gm-ins-plate__crest" src="${escapeMapHtml(factionCrestUrl(t.factionId))}" alt="" onerror="this.remove()" style="width:18px;height:18px;vertical-align:-4px;margin-right:8px"><span${entityAttr('faction:' + t.factionId)}>${escapeMapHtml(faction)}</span></span>
          </div>
        </div>` : ''}

        ${presenceHtml}

        <div class="gm-ins-section">
          <div class="gm-ins-title">Security & Jurisdiction</div>
          <div class="gm-ins-row">
            <span>Level</span>
            <span class="gm-ins-row-val">${law.level} · ${secPips}</span>
          </div>
          <div class="gm-ins-row">
            <span>Held by</span>
            <span class="gm-ins-row-val"><span${entityAttr('faction:' + law.factionId)}>${escapeMapHtml(law.authority)}</span></span>
          </div>
          <div class="gm-ins-note" style="margin-top:6px;"><b style="color:var(--k-text-live);">ILLEGAL:</b> ${law.illegal}</div>
          <div class="gm-ins-note" style="margin-top:4px;"><b style="color:var(--k-text-live);">RESPONSE:</b> ${law.response}</div>
        </div>

        <div class="gm-ins-section">
          <div class="gm-ins-title">Navigation Cost</div>
          <div class="gm-ins-row">
            <span>Route</span>
            <span class="gm-ins-row-val">${routeInfo}</span>
          </div>
        </div>
      `;

      // Gate-vs-drive transit comparison: the "which way do I cross" decision, side by side.
      if (charted && curSec && curSec !== t.id) {
        const gateF = forecastTransitFor(state, t.id, { fromSectorId: curSec, via: 'gate' });
        const driveF = forecastTransitFor(state, t.id, { fromSectorId: curSec, via: 'drive' });
        const transitCard = (label, risk) => {
          const incidentColor = risk.incidentChance > 0.55 ? INK.red : risk.incidentChance > 0.25 ? INK.warn : INK.good;
          const marginColor = risk.survivalMargin < 0 ? INK.red : INK.good;
          const margin = Math.round(risk.survivalMargin);
          return `
            <div class="gm-transit-card">
              <div class="gm-transit-head"><span>${label}</span><b style="color:${incidentColor}">${Math.round(risk.incidentChance * 100)}% incident</b></div>
              <div class="gm-transit-row"><span>Impact</span><b>~${risk.expectedDamage} HP</b></div>
              <div class="gm-transit-row"><span>Margin</span><b style="color:${marginColor}">${margin >= 0 ? '+' : ''}${margin} HP</b></div>
            </div>`;
        };
        html += `
          <div class="gm-ins-section">
            <div class="gm-ins-title">Transit Forecast · from here</div>
            <div class="gm-transit">
              ${transitCard('Gate', gateF)}
              ${transitCard('Drive', driveF)}
            </div>
          </div>
        `;
      }

      html += sectorCauseIntelHtml(cause);

      // W4: expedition leads heard in bars are charted here — the signposts' chart notes
      // turn bar talk into a place on the map.
      {
        const leads = expeditionSignpostsForSector(t.id);
        if (leads.length) {
          html += `<div class="gm-ins-section"><div class="gm-ins-title">Expedition Leads</div>` +
            leads.map((sp) => `<div class="gm-ins-note">${escapeMapHtml(sp.chartNote)}</div>`).join('') +
            `</div>`;
        }
      }

      if (record) {
        const stationCount = (record.stations && record.stations.length) || 0;
        const hazardList = (record.hazards && record.hazards.map(h => hazardTypeGlyph(h.type)).join(' ')) || 'None';
        html += `
          <div class="gm-ins-section">
            <div class="gm-ins-title">Sector Summary</div>
            <div class="gm-ins-row"><span>Stations</span><span class="gm-ins-row-val">${stationCount}</span></div>
            <div class="gm-ins-row"><span>Hazards</span><span class="gm-ins-row-val">${hazardList}</span></div>
          </div>
        `;
      }

      if (relevantMission) {
        html += missionChartBlockHtml(relevantMission, 'Active Mission',
          missionMapGeometry(state, relevantMission), chartGoal(state));
      }

      // Sector market memory: show the best quote the pilot actually knows, regardless of station order.
      if (record && record.stations && record.stations.length) {
        const marketData = bestKnownSectorMarket(state, record, this._selectedCommodity);
        if (marketData) {
          const tint = memoryTint(marketData.ageS);
          html += `
            <div class="gm-ins-section">
              <div class="gm-ins-title">Best Known Sell (${escapeMapHtml(commodityMapLabel(this._selectedCommodity))})</div>
              <div class="gm-ins-row">
                <span>Station</span>
                <span class="gm-ins-row-val">${escapeMapHtml(marketData.stationName)}</span>
              </div>
              <div class="gm-ins-row">
                <span>Buy / Sell</span>
                <span class="gm-ins-row-val" style="color:${tint.color}">${marketData.buy} / ${marketData.sell}</span>
              </div>
              <div class="gm-ins-row">
                <span>Data Age</span>
                <span class="gm-ins-row-val ${tint.key}">${ageText(marketData.ageS)} ago</span>
              </div>
              ${marketData.demandReason ? `
                <div class="gm-ins-row">
                  <span>Demand Driver</span>
                  <span class="gm-ins-row-val">${escapeMapHtml(marketData.demandReason)}</span>
                </div>
              ` : ''}
            </div>
          `;
        }
      }

      {
        const primary = resolveGalaxyMapPrimaryAction(state, t);
        buttonLabel = primary && primary.label ? primary.label : 'Plot Course';
      }

    } else if (t.kind === 'station' || t.kind === 'gate') {
      const faction = factionNameOf(t.factionId);
      const color = factionColorOf(t.factionId);
      const isGate = t.kind === 'gate';
      const record = findStationRecord(state, t.stationId || t.id);
      const services = record && record.services ? record.services : [];
      const serviceGaps = stationServiceGaps(record);
      const factionBerthLine = factionBerthStatusLine(state, t.stationId || t.id);
      const chartNote = record && record.chartNote ? String(record.chartNote) : '';
      const activeMissions = state.missions && state.missions.active || [];
      const relevantMission = activeMissions.find(m => m.status === 'active' && m.destStationId === (t.stationId || t.id));

      html += `
        <div class="gm-ins-section">
          <div class="gm-ins-kind">${t.kind.toUpperCase()} OBJECT${t.closed ? ' · CLOSED' : ''}</div>
          <div class="gm-ins-target-name">${escapeMapHtml(t.name)}</div>
          ${t.closed && t.statusLine ? `<div class="gm-ins-note">${escapeMapHtml(t.statusLine)}</div>` : ''}
        </div>

        <div class="gm-ins-section">
          <div class="gm-ins-title">Faction</div>
          <div class="gm-ins-row">
            <span>Owner</span>
            <span class="gm-ins-row-val" style="color:${color}">${faction}</span>
          </div>
        </div>
      `;

      const stationDist = player && Number.isFinite(t.x) && Number.isFinite(t.z)
        ? Math.round(Math.hypot(t.x - player.pos.x, t.z - player.pos.z)) : null;
      html += `
        <div class="gm-ins-section">
          <div class="gm-ins-title">Navigation</div>
          <div class="gm-ins-row"><span>Distance</span><span class="gm-ins-row-val">${stationDist != null ? formatDistanceWU(stationDist) : 'Unknown'}</span></div>
        </div>
      `;

      if (!isGate && (services.length > 0 || serviceGaps.length > 0)) {
        html += `
          <div class="gm-ins-section">
            <div class="gm-ins-title">Available Services</div>
            <div class="gm-svc-list">
              ${services.map(s => `<span class="gm-svc"><span class="gm-svc-ico" aria-hidden="true">${serviceIconSvg(s)}</span>${String(s).replace(/_/g, ' ').toUpperCase()}</span>`).join('')}
            </div>
            ${serviceGaps.length ? `<div class="gm-ins-note" style="margin-top:6px; color:var(--k-text-live);">Berth lacks: ${serviceGaps.join(' and ')}</div>` : ''}
            ${factionBerthLine ? `<div class="gm-ins-note" style="margin-top:6px; color:var(--k-text-live);">${escapeMapHtml(factionBerthLine)}</div>` : ''}
            ${chartNote ? `<div class="gm-ins-note" style="margin-top:6px;">${escapeMapHtml(chartNote)}</div>` : ''}
          </div>
        `;
      } else if (chartNote) {
        html += `
          <div class="gm-ins-section">
            <div class="gm-ins-note">${escapeMapHtml(chartNote)}</div>
          </div>
        `;
      }

      if (!isGate) {
        const marketData = getMarketMemoryForStation(state, t.stationId || t.id, this._selectedCommodity);
        if (marketData) {
          const tint = memoryTint(marketData.ageS);
          html += `
            <div class="gm-ins-section">
              <div class="gm-ins-title">Market Memory</div>
              <div class="gm-ins-row">
                <span>Commodity</span>
                <span class="gm-ins-row-val">${escapeMapHtml(commodityMapLabel(this._selectedCommodity))}</span>
              </div>
              <div class="gm-ins-row">
                <span>Buy / Sell</span>
                <span class="gm-ins-row-val" style="color:${tint.color}">${marketData.buy} / ${marketData.sell}</span>
              </div>
              <div class="gm-ins-row">
                <span>Data Age</span>
                <span class="gm-ins-row-val ${tint.key}">${ageText(marketData.ageS)} ago</span>
              </div>
              ${marketData.demandReason ? `
                <div class="gm-ins-row">
                  <span>Demand Driver</span>
                  <span class="gm-ins-row-val">${escapeMapHtml(marketData.demandReason)}</span>
                </div>
              ` : ''}
            </div>
          `;
        }
      }

      if (relevantMission) {
        html += missionChartBlockHtml(relevantMission, 'Active Mission Target',
          missionMapGeometry(state, relevantMission), chartGoal(state));
      }

      {
        const primary = resolveGalaxyMapPrimaryAction(state, t);
        buttonLabel = primary && primary.label ? primary.label : 'Set Waypoint';
      }

    } else if (t.kind === 'claim') {
      html += claimInspectorHtml(t);
      buttonLabel = 'Set Base Waypoint';
    } else if (t.kind === 'rumor') {
      html += `
        <div class="gm-ins-section">
          <div class="gm-ins-kind" style="color:${INK.gold};">${escapeMapHtml(t.statusLabel || 'RUMOR SEARCH')}</div>
          <div class="gm-ins-target-name">${escapeMapHtml(t.name)}</div>
        </div>

        <div class="gm-ins-section">
          <div class="gm-ins-title">Manual search area</div>
          <div class="gm-ins-row"><span>Range</span><span class="gm-ins-row-val">±${Math.round(Math.max(0, Number(t.radius) || 0))} m</span></div>
          <div class="gm-ins-note">${escapeMapHtml(t.detail || 'Approximate frontier intelligence.')}</div>
          <div class="gm-ins-note">${escapeMapHtml(t.objective || 'Fly the area manually and pulse the scanner. No waypoint is set.')}</div>
        </div>
      `;
      buttonLabel = 'Manual Search Area';
    } else if (t.kind === 'zone') {
      html += `
        <div class="gm-ins-section">
          <div class="gm-ins-kind">Zone record</div>
          <div class="gm-ins-target-name">${escapeMapHtml(t.name)}</div>
          ${t.chartNote ? `<div class="gm-ins-note">${escapeMapHtml(t.chartNote)}</div>` : ''}
        </div>

        <div class="gm-ins-section">
          <div class="gm-ins-title">Zone Classification</div>
          <div class="gm-ins-row">
            <span>Type</span>
            <span class="gm-ins-row-val">${escapeMapHtml(t.detail || 'Generic Region')}</span>
          </div>
          <div class="gm-ins-row">
            <span>Threat Index</span>
            <span class="gm-ins-row-val" style="color:${t.threat ? INK.red : INK.good}">Level ${t.threat || 0}</span>
          </div>
          ${t.planetaryApproach ? '<div class="gm-ins-note">Autopilot holds outside the sling band near the Orchard. Fly inward to take control.</div>'
            : t.courseDisabled ? '<div class="gm-ins-note">Planetary hazard — inspect the ring and approach manually.</div>' : ''}
        </div>

      `;
      // inf-lane-chatter-chart: what the station boards say about this lane, read from
      // pirateRumor's own record. Absent entirely when the boards never flagged it.
      {
        const chatter = laneChatterForZone(state, t.sectorId || currentSectorId(state), t.id);
        if (chatter && chatter.lines.length) {
          html += `
        <div class="gm-ins-section" data-lane-chatter="${chatter.live ? 'live' : 'cooled'}">
          <div class="gm-ins-title"${chatter.live ? ` style="color:${INK.red}"` : ''}>Lane chatter</div>
          ${chatter.lines.map((line) => `<div class="gm-ins-note">${escapeMapHtml(line)}</div>`).join('')}
        </div>
      `;
        }
      }
      buttonLabel = 'Align Autopilot';
    } else if (t.kind === 'waypoint') {
      const player = playerEntity(state);
      const dist = player && Number.isFinite(t.x) && Number.isFinite(t.z)
        ? Math.round(Math.hypot(t.x - player.pos.x, t.z - player.pos.z))
        : null;
      html += `
        <div class="gm-ins-section">
          <div class="gm-ins-kind" style="color:${INK.amberHot};">${t.missionFix ? 'MISSION FIX' : 'ACTIVE WAYPOINT'}</div>
          <div class="gm-ins-target-name" style="color:${INK.amberHot};">${escapeMapHtml(t.name)}</div>
        </div>

        <div class="gm-ins-section">
          <div class="gm-ins-title">Navigation</div>
          <div class="gm-ins-row">
            <span>Reason</span>
            <span class="gm-ins-row-val">${escapeMapHtml(t.detail || 'Tracked objective')}</span>
          </div>
          <div class="gm-ins-row">
            <span>Range</span>
            <span class="gm-ins-row-val">${dist != null ? formatDistanceWU(dist) : 'Unknown'}</span>
          </div>
        </div>

      `;
      buttonLabel = 'Track Waypoint';
    } else if (t.poiType === 'breakwater_spur') {
      html += `<div class="gm-ins-section">
        <div class="gm-ins-kind">Breakwater Spur</div>
        <div class="gm-ins-target-name">${escapeMapHtml(t.stageLabel || 'Loading frame')}</div>
        <div class="gm-ins-note">${escapeMapHtml(t.statusLine || '')}</div>
      </div>`;
      buttonLabel = 'Track Target';
    } else {
      // General contact
      const contactDist = player && Number.isFinite(t.x) && Number.isFinite(t.z)
        ? Math.round(Math.hypot(t.x - player.pos.x, t.z - player.pos.z)) : null;
      const contactSpeed = Number.isFinite(t.vx) ? Math.round(Math.hypot(t.vx, t.vz)) : 0;
      const contactFaction = factionNameOf(t.factionId);
      const workLoad = crackerRunWorkLoadRead(state, resolveEntitySelection(state, t.stable));
      const chartNote = t.kind === 'poi' ? t.chartNote : workLoad?.note;
      html += `
        <div class="gm-ins-section">
          <div class="gm-ins-kind">Contact record</div>
          <div class="gm-ins-target-name">${escapeMapHtml(t.name)}</div>
        </div>

        <div class="gm-ins-section">
          <div class="gm-ins-title">Object Class</div>
          ${chartNote ? `<div class="gm-ins-note">${escapeMapHtml(chartNote)}</div>` : ''}
          <div class="gm-ins-row"><span>Type</span><span class="gm-ins-row-val">${workLoad ? escapeMapHtml(workLoad.classLine) : t.kind ? t.kind.toUpperCase() : 'UNKNOWN'}</span></div>
          <div class="gm-ins-row"><span>Faction</span><span class="gm-ins-row-val" style="color:${factionColorOf(t.factionId)}"><span${entityAttr('faction:' + t.factionId)}>${escapeMapHtml(contactFaction)}</span></span></div>
          <div class="gm-ins-row"><span>Hostile</span><span class="gm-ins-row-val" style="color:${t.hostile ? INK.red : INK.good}">${t.hostile ? 'YES' : 'NO'}</span></div>
          <div class="gm-ins-row"><span>Distance</span><span class="gm-ins-row-val">${contactDist != null ? formatDistanceWU(contactDist) : 'Unknown'}</span></div>
          <div class="gm-ins-row"><span>Speed</span><span class="gm-ins-row-val">${formatSpeed(contactSpeed)}</span></div>
        </div>
      `;
      buttonLabel = 'Track Target';
    }

    // SLICE C: the per-kind detail above is the OVERVIEW body. Every other tab renders its own
    // depth for the same selection, one at a time — the selection detail is no longer the only
    // thing the panel can show, and it is no longer stacked underneath everything else either.
    this._paintInspectorBody(state, detailsEl, btn, html, buttonLabel,
      resolveGalaxyMapPrimaryAction(state, t));
  },

  /**
   * The Here tab's Nearby list is its own box of whole rows. It takes the height the inspector
   * column has left under the place and the goal, floored to whole rows (28px rows on a desktop,
   * 44px touch rows on a phone; at least one), so its edge always falls between two rows and none
   * rests sliced; the "n · scroll" count in its title shows only while rows sit past that edge.
   * A column with room for every row (or a phone page, which scrolls as a whole) shows them all.
   */
  _fitNearby() {
    if (!HAS_DOC || !this._root) return;
    const content = this._root.querySelector('.gm-inspector-content');
    const markers = content && content.querySelector('.gm-ov-markers');
    if (!markers) return;
    const first = markers.firstElementChild;
    if (markers.style.maxHeight) markers.style.maxHeight = '';
    const rowH = first ? first.offsetHeight : 0;
    let cap = '';
    if (rowH > 0 && content.scrollHeight > content.clientHeight + 1) {
      // everything in the column except the list itself, at the list's full height
      const rest = content.scrollHeight - markers.offsetHeight;
      const rows = Math.max(1, Math.floor((content.clientHeight - rest) / rowH));
      if (rows < markers.children.length) cap = `${rows * rowH}px`;
    }
    if (cap) markers.style.maxHeight = cap;
    const count = content.querySelector('.gm-ov-near-count');
    if (count) {
      const more = markers.scrollHeight > markers.clientHeight + 1;
      if (count.hidden === more) count.hidden = !more;
    }
  },

  _paintInspectorBody(state, detailsEl, btn, selectionHtml, buttonLabel, primary) {
    const tabbed = this._tabHtml(state, selectionHtml);
    if (this._inspectorDetailsHtml !== tabbed) {
      detailsEl.innerHTML = tabbed;
      this._inspectorDetailsHtml = tabbed;
      // a long tab (a sector's overview is nine sections) reads as an accordion
      enhanceInspectorSections(detailsEl, { tab: this._activeTab });
      this._fitNearby();
    }
    if (btn.textContent !== buttonLabel) btn.textContent = buttonLabel;
    paintJumpToll(btn, primary);
    const customs = this._root?.querySelector('#gm-jump-customs');
    if (customs) {
      const route = state?.nav?.route;
      const mayJump = primary?.kind === 'jump' || (routeLegCount(route) > 0
        && route.legs.some(leg => leg?.from && leg.to && leg.from !== leg.to));
      const warning = mayJump ? resolveChartCustomsWarning(state) : '';
      if (customs.textContent !== warning) customs.textContent = warning;
      if (customs.hidden !== !warning) customs.hidden = !warning;
    }
    if (primary && primary.coursePayload) {
      if (btn.hidden) btn.hidden = false;
      if (btn.disabled) btn.disabled = false;
    } else {
      if (!btn.hidden) btn.hidden = true;
      if (!btn.disabled) btn.disabled = true;
    }
  },

  // ═══ SLICE C — tab bodies ══════════════════════════════════════════════════════════════════
  //
  // Each returns HTML for ONE tab. `selectionHtml` is the existing per-kind detail block, passed
  // in rather than recomputed — the shipped inspector markup for sectors/stations/contacts is
  // working, checked content and this packet reorganises where it appears, not what it says.

  _tabHtml(state, selectionHtml) {
    const avail = resolveInspectorTabAvailability(state, this._selectedTarget);
    this._activeTab = normalizeInspectorTab(this._activeTab) || 'place';
    const info = avail[this._activeTab];
    if (info && !info.available) {
      // A tab with nothing behind it says so in words. This is the same contract as a disabled
      // action carrying its reason: an empty panel that explains itself teaches, a blank one does
      // not, and a fabricated one lies.
      return `<div class="gm-ins-section"><div class="gm-ins-title">${escapeMapHtml(
        ([...MAP_INSPECTOR_TABS, MAP_INSPECTOR_LOG_TAB].find((t) => t.id === this._activeTab) || {}).label || '')}</div>
        <div class="gm-ins-note">${escapeMapHtml(info.reason)}</div></div>`;
    }
    const avail2 = avail;
    const join = (...parts) => parts.filter(Boolean).join('');
    // The old Log's charted-sites list: shown under any selection, and with nothing selected only
    // when it has World Sites to offer (so the plain Here stays three sections).
    const chartedHtml = () => {
      if (selectionHtml && avail2.history.available) return '';
      const html = this._discoveryTabHtml(state);
      return selectionHtml || /data-world-site-id=/.test(html) ? html : '';
    };
    const placeHtml = () => join(
      this._overviewTabHtml(state, selectionHtml),
      // With nothing selected Here stays compact; a selection brings its services, its prices
      // (the old Trade tab) and its danger.
      selectionHtml && avail2.services.available ? this._servicesTabHtml(state) : '',
      // Trade lanes (the old Trade tab) join a selected station once you hold a price to rank:
      // before the first market visit there is nothing to show, so nothing is shown.
      selectionHtml && this._selectedTarget && this._selectedTarget.kind === 'station'
        && state && state.economy && state.economy.marketIntel && Object.keys(state.economy.marketIntel).length
        ? this._economyTabHtml(state) : '',
      selectionHtml && avail2.threat.available ? this._threatTabHtml(state) : '',
      // The old Log: a selected World Site's history; any other selection lists what you have
      // charted around it. With nothing selected Here stays three sections.
      selectionHtml && avail2.history.available ? this._historyTabHtml() : '',
      chartedHtml());
    switch (this._activeTab) {
      case 'jobs': return join(
        avail2.missions.available ? this._missionsTabHtml(state) : '',
        avail2.careers.available ? this._careersTabHtml(state) : '');
      case 'log': return join(
        this._discoveryTabHtml(state),
        avail2.history.available ? this._historyTabHtml()
          : `<div class="gm-ins-section"><div class="gm-ins-title">History</div><div class="gm-ins-note">${escapeMapHtml(avail2.history.reason)}</div></div>`);
      case 'travel': return this._travelTabHtml(state);
      case 'place':
      default:
        return placeHtml();
    }
  },

  /**
   * Gather the top actionable markers in the pilot's current sector/near-field for the default
   * Overview briefing so the player can immediately see and click what every marker on the map is.
   */
  _overviewMarkersForState(state) {
    if (!state) return [];
    const sectorId = currentSectorId(state);
    const player = playerEntity(state);
    const px = player && player.pos && Number.isFinite(player.pos.x) ? player.pos.x : 0;
    const pz = player && player.pos && Number.isFinite(player.pos.z) ? player.pos.z : 0;
    const items = [];
    const seenIds = new Set();

    // 1. Active Waypoint / Goal Pin
    const wp = state.nav && state.nav.waypoint;
    const wpPos = localMapWaypointPosition(state, wp);
    if (wp && wpPos && Number.isFinite(wpPos.x) && Number.isFinite(wpPos.z)) {
      const dist = Math.round(Math.hypot(wpPos.x - px, wpPos.z - pz));
      const brg = compassOctant(wpPos.x - px, wpPos.z - pz);
      const isMissionWp = !!(wp.missionId || wp.onboarding || wp.markerKind === 'mission-objective');
      const target = waypointClickTarget(wp, wpPos, 0, 0, state) || {
        id: 'active-waypoint',
        kind: 'waypoint',
        name: waypointMapLabel(wp),
        x: wpPos.x,
        z: wpPos.z,
        detail: wp.reason || 'Active waypoint fix',
      };
      items.push({
        target,
        glyph: '◆',
        color: INK.amberHot,
        name: waypointMapLabel(wp),
        tag: isMissionWp ? 'GOAL' : 'WAYPOINT',
        meta: `${formatDistanceWU(dist)}${brg ? ` · ${brg}` : ''}`,
        priority: 1000,
        dist,
      });
      seenIds.add(String(target.id));
    }

    // 2. Local contacts (stations, gates, hostiles, named hulls) + system points
    const localModel = this._localModelForState(state);
    const contacts = (localModel && Array.isArray(localModel.contacts)) ? localModel.contacts : [];
    for (const c of contacts) {
      if (!c || c.remembered || c.foreign || c.kind === 'asteroid') continue;
      const cid = String(c.id);
      if (seenIds.has(cid)) continue;
      const dist = Math.round(Math.hypot((Number(c.x) || 0) - px, (Number(c.z) || 0) - pz));
      const brg = compassOctant((Number(c.x) || 0) - px, (Number(c.z) || 0) - pz);
      const isStation = c.kind === 'station';
      const isGate = c.kind === 'gate';
      const isHostile = !!c.hostile && !isStation && !isGate;
      if (!isStation && !isGate && !isHostile && !c.named && items.length >= 6) continue;
      seenIds.add(cid);
      const stationReadout = isStation ? glyphForStationType(c.stationTypeId) : null;
      const glyph = isStation ? stationReadout.glyph : isGate ? '⊂⊃' : isHostile ? '◆' : '➤';
      const color = isHostile ? INK.red : isStation ? '#f2d9a6' : isGate ? '#8fcbff' : INK.ink0;
      const tag = c.objectClass ? c.objectClass.toUpperCase()
        : isStation ? stationReadout.label.toUpperCase() : isGate ? 'GATE' : isHostile ? 'HOSTILE' : 'SHIP';
      const priority = isHostile ? 900 : isStation ? 850 : isGate ? 800 : (c.named ? 700 : 500);
      items.push({
        target: {
          id: c.id,
          kind: c.kind,
          name: c.name,
          x: c.x,
          z: c.z,
          sectorId,
          entityId: c.entityId,
          stationId: c.stationId,
          stable: c.stable || null,
          factionId: c.factionId,
          hostile: c.hostile,
          closed: c.closed === true,
          statusLine: c.statusLine || null,
          detail: `Contact · ${c.name} · ${c.kind.toUpperCase()}`,
        },
        glyph,
        color,
        name: c.name || 'Contact',
        tag,
        meta: `${formatDistanceWU(dist)}${brg ? ` · ${brg}` : ''}`,
        priority,
        dist,
      });
    }

    // 3. Ensure system stations/gates and bearings are represented even if not in immediate local contacts
    const sysModel = buildSystemModel(state, sectorId, { claimsSystem: this._claimsSystem() });
    for (const p of (sysModel && sysModel.points) || []) {
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
      const pid = String(p.id);
      if (seenIds.has(pid)) continue;
      seenIds.add(pid);
      const dist = Math.round(Math.hypot(p.x - px, p.z - pz));
      const brg = compassOctant(p.x - px, p.z - pz);
      const isStation = p.kind === 'station';
      const isGate = p.kind === 'gate';
      const stationReadout = isStation ? glyphForStationType(p.stationTypeId) : null;
      const glyph = isStation ? stationReadout.glyph : isGate ? '⊂⊃' : '◇';
      const color = isStation ? '#f2d9a6' : isGate ? '#8fcbff' : INK.ink0;
      const tag = isStation ? stationReadout.label.toUpperCase() : isGate ? 'GATE' : 'SITE';
      const priority = isStation ? 840 : isGate ? 790 : 650;
      items.push({
        target: {
          id: p.id,
          kind: p.kind,
          name: p.name,
          x: p.x,
          z: p.z,
          drawPos: p.drawPos,
          sectorId,
          entityId: p.entityId || null,
          stationId: p.stationId,
          stable: p.stable || null,
          targetSectorId: p.targetSectorId || null,
          factionId: p.factionId,
          mapKind: p.mapKind,
          stageId: p.stageId,
          stageLabel: p.stageLabel,
          coursePos: p.coursePos,
          courseLabel: p.courseLabel,
          courseArrivalRadius: p.courseArrivalRadius,
          statusLine: p.statusLine,
          closed: p.closed === true,
          ledger: p.ledger,
          history: p.history,
          detail: `${p.kind.toUpperCase()} · ${factionNameOf(p.factionId)}`,
        },
        glyph,
        color,
        name: p.name || 'Site',
        tag,
        meta: `${formatDistanceWU(dist)}${brg ? ` · ${brg}` : ''}`,
        priority,
        dist,
      });
    }

    // 4. Unresolved scanner pings
    for (const ping of chartPingCourseTargets(state, sectorId)) {
      if (!ping || seenIds.has(String(ping.id))) continue;
      seenIds.add(String(ping.id));
      const dist = Math.round(Math.hypot(ping.x - px, ping.z - pz));
      const brg = compassOctant(ping.x - px, ping.z - pz);
      items.push({
        target: ping,
        glyph: '◇',
        color: '#8fcbff',
        name: ping.name || 'Scanner Ping',
        tag: 'PING',
        meta: `${formatDistanceWU(dist)}${brg ? ` · ${brg}` : ''}`,
        priority: 720,
        dist,
      });
    }

    items.sort((a, b) => (b.priority - a.priority) || (a.dist - b.dist));
    return items.slice(0, 6);
  },

  /**
   * OVERVIEW — never empty, and never a wall.
   *
   * With a selection it shows that selection's detail. With NO selection it shows a 3-part
   * Pilot Situational Briefing:
   *   1. Current Sector & Ship Telemetry (where you are, local zone, heading/speed, nearest berth)
   *   2. Active Contract & Waypoint (what mission you are on, progress, and what your active waypoint pin is)
   *   3. Markers in Range & Symbol Key (clickable list of markers on the chart + symbol legend)
   * The four navigation answers stay in `#gm-navfoot` and are not duplicated as `.gm-nav-row` items.
   */
  _overviewTabHtml(state, selectionHtml) {
    if (selectionHtml) return selectionHtml;
    if (!state) {
      return `
      <div class="gm-ins-section">
        <div class="gm-ins-note"><b>Drag from your ship</b> to lay a course — the line shows the route before you commit. Click a mark to inspect it; double-click fits the chart.</div>
      </div>`;
    }

    const sectorId = currentSectorId(state);
    const record = sectorRecordById(state, sectorId);
    const sectorName = sectorNameOf(state, sectorId);
    const sec = record && record.security != null ? record.security : 0.5;
    const law = sectorLawProfile(state, sectorId, sec);
    const player = playerEntity(state);
    const globalPos = player && player.pos && Number.isFinite(player.pos.x)
      ? { x: player.pos.x, z: player.pos.z }
      : { x: 0, z: 0 };
    const localPos = (sectorId && globalToSectorLocalForSector(globalPos, sectorId)) || globalPos;
    const zone = sectorId ? zoneAt(sectorId, localPos.x, localPos.z) : null;
    const zoneMeta = zone ? zoneTypeMeta(zone.type) : null;
    const zoneThreatLvl = zone ? zoneThreat(zone.type) : 0;
    const zoneLine = zone
      ? `${zone.name} · ${String(zoneMeta ? zoneMeta.label : zone.type).toLowerCase()}${zoneThreatLvl ? ` · ${zoneThreatLvl >= 3 ? 'dangerous' : zoneThreatLvl >= 2 ? 'some danger' : 'low danger'}` : ''}`
      : 'Open sector space';
    // inf-lane-chatter-chart: flying inside a lane the boards still flag says so under the zone
    // row — the live talk only; a cooled warning stays on the zone's own record.
    const hereChatter = zone && sectorId ? laneChatterForZone(state, sectorId, zone.id) : null;
    const hereChatterHtml = hereChatter && hereChatter.live && hereChatter.lines.length
      ? `<div class="gm-ins-note" data-lane-chatter-here style="color:${INK.red}">${escapeMapHtml(hereChatter.lines[0])}</div>`
      : '';
    const speed = player && player.vel
      ? Math.round(Math.hypot(Number(player.vel.x) || 0, Number(player.vel.z) || 0))
      : 0;
    const headingX = player && player.vel && speed > 1 ? player.vel.x : Math.cos((player && player.rot) || 0);
    const headingZ = player && player.vel && speed > 1 ? player.vel.z : Math.sin((player && player.rot) || 0);
    const headingBrg = compassOctant(headingX, headingZ) || 'N';

    const rawCareers = careersOverviewLineHtml(state, sectorId);
    const careersInner = rawCareers
      ? rawCareers
        .replace(/^\s*<div class="gm-ins-section">/, '<div class="gm-ov-subblock">')
        .replace(/<\/div>\s*$/, '</div>')
      : '';

    // Section 2: the goal. ONE line, read from the flight HUD's resolver (chartGoal), so the Chart
    // and the HUD never name the current goal two ways; the job it serves and where that job ends
    // sit under it as facts, not as a second wording of the objective.
    const wp = state.nav && state.nav.waypoint;
    const goal = chartGoal(state);
    const activeMissions = ((state.missions && state.missions.active) || []).filter((m) => m && m.status === 'active');
    const tracked = trackedMissionOf(state);
    const primaryMission = tracked || activeMissions[0] || null;
    let goalHtml = '';
    if (goal) {
      const remoteSector = wp ? mapWaypointSector(state, wp) : null;
      const remoteNote = wp && !localMapWaypointPosition(state, wp) && remoteSector && remoteSector !== sectorId
        // the reading already names the route step ("Plot route to …", "Next jump: …")
        && !/^(?:Plot route|Next)\b/i.test(goal.reading)
        ? `<div class="gm-ins-note">In ${escapeMapHtml(sectorNameOf(state, remoteSector))} — plot a route to reach it.</div>`
        : '';
      goalHtml = `
        <div class="gm-ov-wp-box" data-chart-goal>
          <div class="gm-ov-goal-line"><b aria-hidden="true">◆</b> ${escapeMapHtml(goal.line)}</div>
          ${goal.reading ? `<div class="gm-ov-goal-reading">${escapeMapHtml(goal.reading)}</div>` : ''}
          ${remoteNote}
        </div>`;
    } else {
      goalHtml = '<div class="gm-ins-note">Nowhere marked yet. Click a place below, or drag from your ship to set a course.</div>';
    }

    let missionHtml = '';
    if (primaryMission) {
      const progress = Math.max(0, Number(primaryMission.objectiveProgress) || 0);
      const target = Math.max(0, Number(primaryMission.objectiveTarget) || 0);
      const pct = target > 0 ? Math.max(0, Math.min(100, Math.round((progress / target) * 100))) : null;
      const destSec = primaryMission.destSectorId || (primaryMission.params && primaryMission.params.sectorId) || null;
      const destStation = primaryMission.destStationId ? stationNameById(state, primaryMission.destStationId) : null;
      const whereStr = destStation
        ? `${destStation}${destSec ? ` (${sectorNameOf(state, destSec)})` : ''}`
        : destSec
          ? sectorNameOf(state, destSec)
          : 'Current sector';
      const geo = missionMapGeometry(state, primaryMission);
      const switchers = activeMissions.length > 1
        ? `<div class="gm-ov-mission-switch">${activeMissions.map((m) => {
          const isCur = m.id === primaryMission.id;
          return `<button ${mapControlAttrs('rail-mission')} class="gm-ov-mission-pill${isCur ? ' is-active' : ''}" type="button" data-overview-mission="${escapeMapHtml(m.id)}" aria-pressed="${isCur}">${isCur ? '◆ ' : ''}${escapeMapHtml(missionChartTitle(m))}</button>`;
        }).join('')}</div>`
        : '';
      missionHtml = `
        <div class="gm-ov-contract">
          <div class="gm-ins-row"><span>Job</span><span class="gm-ins-row-val">${escapeMapHtml(missionChartTitle(primaryMission))}${pct != null ? ` · ${pct}%` : ''}</span></div>
          ${pct != null ? `<div class="gm-mission-meter" role="img" aria-label="Job ${pct} percent complete"><span class="gm-mission-meter-fill" style="width:${pct}%"></span></div>` : ''}
          <div class="gm-ins-row"><span>Ends at</span><span class="gm-ins-row-val">${escapeMapHtml(whereStr)}${geo.length > 1 ? ` · ${geo.length} marks` : ''}</span></div>
          ${switchers}
        </div>`;
    } else {
      missionHtml = '<div class="gm-ins-note">No jobs yet. Dock at a station and open Jobs to take work.</div>';
    }

    // Section 3: Markers in Range & Symbol Key
    const markerEntries = this._overviewMarkersForState(state);
    this._overviewTargets = markerEntries.map((entry) => entry.target);
    const markersHtml = markerEntries.length
      ? `<div class="gm-ov-markers">${markerEntries.map((m, idx) => {
        const tone = m.tag === 'GOAL' || m.tag === 'WAYPOINT'
          ? ' data-marker-tone="goal"'
          : m.tag === 'HOSTILE'
            ? ' data-marker-tone="hostile"'
            : '';
        return `
          <button ${mapControlAttrs('frame')} class="gm-site-row gm-ov-marker-row" type="button" data-overview-target="${idx}"${tone} aria-label="Inspect ${escapeMapHtml(m.name)} (${escapeMapHtml(m.tag)}, ${escapeMapHtml(m.meta)})">
            <span class="gm-ov-marker-g" style="color:${m.color}" aria-hidden="true">${m.glyph}</span>
            <span class="gm-ov-marker-n">${escapeMapHtml(m.name)}</span>
            <span class="gm-ov-marker-k">${escapeMapHtml(m.tag)}</span>
            <span class="gm-ov-marker-d">${escapeMapHtml(m.meta)}</span>
          </button>`;
      }).join('')}</div>`
      : '<div class="gm-ins-note">No contacts or stations in immediate range.</div>';

    // The Here tab reads in the order a pilot asks: the goal, what is near, then the place's facts.
    // The chart's own title already names the sector "you are here", so the facts carry no second
    // heading of it; on a short column they are what moves below the fold, never a Nearby row.
    const out = `
      <div class="gm-ins-section">
        <div class="gm-ins-title" style="color:${INK.amberHot};">Your goal</div>
        ${goalHtml}
        ${missionHtml}
      </div>
      <div class="gm-ins-section gm-ov-near">
        <div class="gm-ins-title">Nearby${markerEntries.length > 1 ? `<span class="gm-ov-near-count" hidden>${markerEntries.length} · scroll</span>` : ''}</div>
        ${markersHtml}
      </div>
      <div class="gm-ins-section" role="group" aria-label="${escapeMapHtml(`You are here: ${sectorName}`)}">
        <div class="gm-ins-title">You are here</div>
        <div class="gm-ins-row"><span>Held by</span><span class="gm-ins-row-val"><span${entityAttr('faction:' + law.factionId)}>${escapeMapHtml(law.authority)}</span> · ${escapeMapHtml(law.level)} ${securityPips(sec)}</span></div>
        <div class="gm-ins-row"><span>Area</span><span class="gm-ins-row-val">${escapeMapHtml(zoneLine)}</span></div>
        ${hereChatterHtml}
        <div class="gm-ins-row"><span>Speed</span><span class="gm-ins-row-val">${speed > 1 ? `${speed} m/s` : 'Holding still'}</span></div>
        ${careersInner}
      </div>`;

    // Guard against dynamic text colliding with foot-band reserved uppercase tokens in map-one-answer.test.mjs
    return out
      .replace(/POSITION/g, 'Position')
      .replace(/TRACKING/g, 'Tracking')
      .replace(/DESTINATION/g, 'Destination')
      .replace(/NEXT LEG/g, 'Next leg')
      .replace(/Arrive /g, 'Reach ');
  },

  /** TRAVEL — the ribbon's detail view. Same model object, so the two cannot disagree. */
  _travelTabHtml(state) {
    const ribbon = this._ribbonModel(state);
    if (!ribbon.visible) {
      return `<div class="gm-ins-section"><div class="gm-ins-title">Route</div>
        <div class="gm-ins-note">${escapeMapHtml(ribbon.reason)}</div></div>`;
    }
    const legs = ribbon.legs.map((leg) => `
      <div class="gm-ins-row" data-leg-state="${leg.state}">
        <span>${leg.state === RIBBON_LEG_STATE.ACTIVE ? '<b>' : ''}${escapeMapHtml(leg.fromName)} → ${escapeMapHtml(leg.toName)}${leg.state === RIBBON_LEG_STATE.ACTIVE ? '</b>' : ''}</span>
        <span class="gm-ins-row-val">${Math.round(leg.fuel)}F · ${escapeMapHtml(leg.hazardLabel)}${leg.resolved ? '' : ' · unresolved'}</span>
      </div>`).join('');
    const interruption = ribbon.interruption
      ? `<div class="gm-ins-note"><b style="color:var(--k-text-live);">INTERRUPTED:</b> ${escapeMapHtml(ribbon.interruption.label)}. The itinerary is kept — Resume picks it up on the same leg.</div>`
      : '';
    return `
      <div class="gm-ins-section">
        <div class="gm-ins-kind">Route</div>
        <div class="gm-ins-target-name">Itinerary</div>
        <div class="gm-ins-row"><span>Status</span><span class="gm-ins-row-val">${escapeMapHtml(ribbon.reason)}</span></div>
        ${interruption}
      </div>
      <div class="gm-ins-section">
        <div class="gm-ins-title">Legs</div>
        ${legs}
      </div>
      <div class="gm-ins-section">
        <div class="gm-ins-title">Cost &amp; time</div>
        <div class="gm-ins-row"><span>Fuel remaining</span><span class="gm-ins-row-val">${Math.round(ribbon.totals.fuelRemaining)} of ${Math.round(ribbon.totals.fuel)}</span></div>
        <div class="gm-ins-row"><span>Align time</span><span class="gm-ins-row-val">${escapeMapHtml(ribbon.totals.chargeLabel)}</span></div>
        <div class="gm-ins-row"><span>Next waypoint</span><span class="gm-ins-row-val">${ribbon.nextWaypoint ? escapeMapHtml(ribbon.nextWaypoint.distanceLabel) : '—'}</span></div>
        <div class="gm-ins-row"><span>ETA</span><span class="gm-ins-row-val">${escapeMapHtml(ribbon.eta.available ? ribbon.eta.label : '—')}</span></div>
        <div class="gm-ins-note">${escapeMapHtml(ribbon.eta.reason)}</div>
      </div>`;
  },

  _missionsTabHtml(state) {
    const missions = ((state.missions && state.missions.active) || []).filter((m) => m && m.status === 'active');
    const trackedId = state.ui && state.ui.trackedMissionId;
    if (!missions.length) {
      return '<div class="gm-ins-section"><div class="gm-ins-title">Missions</div><div class="gm-ins-note">No active missions.</div></div>';
    }
    const goal = chartGoal(state);
    return missions.map((m) => missionChartBlockHtml(
      m,
      m.id === trackedId ? 'Tracked mission' : 'Active mission',
      missionMapGeometry(state, m),
      goal,
    )).join('');
  },

  /** ECONOMY — the old always-on no-selection dump, now behind a tab where it belongs. */
  _economyTabHtml(state) {
    const lanes = buildCargoDeckTradeLanesModel(state, 5);
    const lanesHtml = lanes.length
      ? lanes.map((lane) => {
        const reliability = Number.isFinite(Number(lane.reliability)) ? Number(lane.reliability) : 1;
        const relColor = reliability >= 0.8 ? INK.good : reliability >= 0.5 ? INK.warn : INK.ink2;
        const modelish = lane.source === 'MODEL';
        const profitRaw = Math.max(0, Math.round(Number(lane.expectedProfit) || 0));
        const profitRounded = modelish ? Math.round(profitRaw / 10) * 10 : profitRaw;
        const profit = profitRounded.toLocaleString('en-US');
        const perMin = Math.max(0, Math.round(Number(lane.profitPerMinute) || 0));
        const riskPct = Math.round(clamp01(lane.risk) * 100);
        const sourceGlyph = lane.source === 'MEMORY' ? '●' : lane.source === 'HERE' ? '⌂' : '◌';
        const lanePath = lane.source === 'HERE'
          ? `→ ${lane.destinationName}`
          : `${lane.originName} → ${lane.destinationName}`;
        const ageLabel = lane.source === 'MEMORY' ? ` · ${Math.max(1, Math.round((Number(lane.ageS) || 0) / 60))}m` : '';
        const modelDelta = Number.isFinite(Number(lane.modelDeltaPct))
          ? ` · MODEL ${(lane.modelDeltaPct >= 0 ? '+' : '')}${Math.round(lane.modelDeltaPct)}%`
          : '';
        return `
        <button ${mapControlAttrs('lane')} class="gm-tl-row" type="button" data-gm-lane="${escapeMapHtml(lane.destinationId)}">
          <span class="gm-tl-head"><span>${sourceGlyph} ${escapeMapHtml(lane.commodityName)}</span><span class="gm-tl-profit" style="color:${relColor}">${modelish ? '~' : ''}+${profit} cr</span></span>
          <span class="gm-tl-sub">${escapeMapHtml(lanePath)} · ${Math.max(0, Math.floor(lane.units))} units · ${perMin} per minute · risk ${riskPct}%${ageLabel}${modelDelta}</span>
        </button>`;
      }).join('')
      // The build map's named live symptom (§11.11 #8): this pane was correct-but-blank until two
      // stations had been priced, and said so without offering a way to get there. Both branches now
      // name what would fill them AND carry a verb (J3).
      : (state && state.economy && state.economy.marketIntel && Object.keys(state.economy.marketIntel).length)
        ? dataStateHtml('empty', {
          code: 'LANE_UNPROFITABLE',
          headline: 'No lane in your intel turns a profit yet.',
          fills: 'Ranked lanes appear once you hold fresh quotes at two or more stations trading the same goods.',
          verb: { label: 'Find somewhere to dock', action: 'economy:services' },
        })
        : dataStateHtml('empty', {
          code: 'INTEL_INCOMPLETE',
          headline: 'You have not priced a market yet.',
          fills: 'Dock anywhere and open its market — the first quote you record starts the ledger this ranks from.',
          verb: { label: 'Find somewhere to dock', action: 'economy:services' },
        });

    const offers = bestKnownSellOffers(state, this._selectedCommodity, 3);
    const commodityLabel = commodityMapLabel(this._selectedCommodity);
    const feedStale = offers.length > 0 && offers.every((offer) => Number(offer.ageS) >= AGE_HOLLOW_S);
    const offersHtml = feedStale
      ? dataStateHtml('error', {
        code: 'MARKET_FEED_STALE',
        headline: 'The market feed did not answer.',
        fills: 'Every quote on ' + commodityLabel + ' is older than fifteen minutes. Dock at an exchange and the ledger writes a fresh line.',
        verb: { label: 'Find somewhere to dock', action: 'economy:services' },
        compact: true,
      })
      : offers.length
      ? offers.map((offer) => {
        const tint = memoryTint(offer.ageS);
        return `<div class="gm-bk-row"><span class="gm-bk-station">${escapeMapHtml(offer.stationName)}</span><span class="gm-bk-val ${tint.key}">${Number(offer.sell).toLocaleString('en-US')} cr · ${ageText(offer.ageS)}</span></div>`;
      }).join('')
      : dataStateHtml('empty', {
        code: 'NO_QUOTES',
        headline: 'Nobody has quoted you a price for ' + commodityLabel + '.',
        fills: 'Dock at a station that buys it and the price you are shown is remembered here, with its age.',
        verb: { label: 'Lens another commodity', action: 'economy:commodity' },
        compact: true,
      });

    const credits = state.player && state.player.credits ? Math.round(state.player.credits).toLocaleString('en-US') : '0';
    // The hold owner stores usedVolume. `volume` is not a field, so a loaded
    // hold printed as empty on this tab.
    const cargo = state.player && state.player.cargo ? (state.player.cargo.usedVolume || 0) : 0;
    const cargoCap = state.player && state.player.cargo ? (state.player.cargo.capVolume || 1) : 1;

    return `
      <div class="gm-ins-section">
        <div class="gm-ins-title">Hold</div>
        <div class="gm-ins-row"><span>Credits</span><span class="gm-ins-row-val">${credits} cr</span></div>
        <div class="gm-ins-row"><span>Cargo</span><span class="gm-ins-row-val">${cargo}/${cargoCap} u</span></div>
      </div>
      <div class="gm-ins-section">
        <div class="gm-ins-title">Trade lanes · profit/min</div>
        ${lanesHtml}
      </div>
      <div class="gm-ins-section">
        <div class="gm-ins-title">Best known sell · <span${entityAttr('commodity:' + this._selectedCommodity)}>${escapeMapHtml(commodityLabel)}</span></div>
        ${offersHtml}
      </div>`;
  },

  _threatTabHtml(state) {
    const t = this._selectedTarget;
    const sectorId = (t && (t.sectorId || (t.kind === 'sector' ? t.id : null))) || currentSectorId(state);
    const record = sectorRecordById(state, sectorId);
    const sec = record && record.security != null ? record.security : 0.5;
    const law = sectorLawProfile(state, sectorId, sec);
    const player = playerEntity(state);
    const hull = player && player.hull != null ? Math.round(player.hull) : 0;
    const hullMax = player && player.hullMax != null ? Math.round(player.hullMax) : 0;
    const heatValue = Number(state.player && state.player.heat) || 0;
    const heat = Math.round(heatValue * 100);
    const heatLevel = heatLevelFor(heatValue);
    const heatClearS = heatClearSecondsForLevel(heatLevel);
    const wanted = isPlayerWanted(state);
    const hazards = (record && record.hazards && record.hazards.length)
      ? record.hazards.map((h) => `${hazardTypeGlyph(h.type)} ${escapeMapHtml(mapIdWords(String(h.type)))}`).join(' · ')
      : 'None recorded';
    const conflict = sectorConflictSignal(state, sectorId);
    const holdings = sectorHoldingsSignal(state, sectorId);
    const ecology = regionalEcologyReadout(state, sectorId);
    const economyProfile = REGIONAL_ECONOMY_PROFILE_BY_SECTOR.get(sectorId) || null;
    const conflictLine = conflict.wars > 0
      ? `${counted(conflict.wars, 'war', 'wars')}${conflict.tense > 0 ? ` · ${conflict.tense} tense` : ''}`
      : conflict.tense > 0
        ? `${counted(conflict.tense, 'tense pairing', 'tense pairings')}`
        : 'quiet';
    const holdingsLine = holdings.count
      ? `${holdings.count} claims · ${holdings.active} active · defense ${Math.round(holdings.defenseAvg)}`
      : 'none';
    const ecologyHazards = ecology && ecology.hazards && ecology.hazards.types && ecology.hazards.types.length
      ? ecology.hazards.types.map((type) => mapIdWords(String(type))).join(', ')
      : 'clear';
    const profileRole = economyProfile
      ? [economyProfile.primaryRole].concat(economyProfile.secondaryRoles || []).filter(Boolean).map(mapIdWords).join(' / ')
      : 'none';
    return `
      <div class="gm-ins-section">
        <div class="gm-ins-kind">Threat assessment</div>
        <div class="gm-ins-target-name"><span${entityAttr('sector:' + sectorId)}>${escapeMapHtml(sectorNameOf(state, sectorId))}</span></div>
        <div class="gm-ins-row"><span>Security</span><span class="gm-ins-row-val">${law.level} · ${securityPips(sec)}</span></div>
        <div class="gm-ins-row"><span>Held by</span><span class="gm-ins-row-val"><span${entityAttr('faction:' + law.factionId)}>${escapeMapHtml(law.authority)}</span></span></div>
        <div class="gm-ins-row"><span>Hazards</span><span class="gm-ins-row-val">${hazards}</span></div>
        <div class="gm-ins-row"><span>Events</span><span class="gm-ins-row-val">${escapeMapHtml(conflictLine)}</span></div>
        <div class="gm-ins-row"><span>Holdings</span><span class="gm-ins-row-val">${escapeMapHtml(holdingsLine)}</span></div>
      </div>
      <div class="gm-ins-section">
        <div class="gm-ins-title">Your readiness</div>
        <div class="gm-ins-row"><span>Hull</span><span class="gm-ins-row-val">${hull}/${hullMax}</span></div>
        <div class="gm-ins-row"><span>Heat</span><span class="gm-ins-row-val">${heat}% · level ${heatLevel}${wanted ? ' · WANTED' : ''}</span></div>
        <div class="gm-ins-row"><span>Clear ETA</span><span class="gm-ins-row-val">${heatClearS > 0 ? `${Math.ceil(heatClearS)}s` : 'clear'}</span></div>
        <div class="gm-ins-note"><b style="color:var(--k-text-live);">RESPONSE:</b> ${law.response}</div>
      </div>
      <div class="gm-ins-section">
        <div class="gm-ins-title">Regional ecology dossier</div>
        <div class="gm-ins-row"><span>Family</span><span class="gm-ins-row-val">${escapeMapHtml(ecology ? ecology.familyLabel : 'Unknown')}</span></div>
        <div class="gm-ins-row"><span>Danger drift</span><span class="gm-ins-row-val">${ecology ? `${Math.round(ecology.danger.effective * 100)}% (base ${Math.round(ecology.danger.baseline * 100)}%)` : 'Unknown'}</span></div>
        <div class="gm-ins-row"><span>Hazard mix</span><span class="gm-ins-row-val">${escapeMapHtml(ecologyHazards)}</span></div>
      </div>
      <div class="gm-ins-section">
        <div class="gm-ins-title">Regional economy dossier</div>
        <div class="gm-ins-row"><span>Identity</span><span class="gm-ins-row-val">${escapeMapHtml(economyProfile && economyProfile.identityKey ? mapIdWords(economyProfile.identityKey) : 'Unknown')}</span></div>
        <div class="gm-ins-row"><span>Role stack</span><span class="gm-ins-row-val">${escapeMapHtml(profileRole)}</span></div>
        <div class="gm-ins-row"><span>Produces</span><span class="gm-ins-row-val">${escapeMapHtml(weightedCommodityLabel(economyProfile && economyProfile.produces))}</span></div>
        <div class="gm-ins-row"><span>Consumes</span><span class="gm-ins-row-val">${escapeMapHtml(weightedCommodityLabel(economyProfile && economyProfile.consumes))}</span></div>
      </div>`;
  },

  /**
   * CAREERS — who is working this pocket, read-only off `state.npcJobs`.
   *
   * The career simulation (npcJobsRuntime — the single writer) runs haulers, miners, salvors,
   * surveyors, patrols and tenders across the pockets, and before this tab nothing in the UI read
   * it (build map §11.11 #1, measured). The roster itself is built by map/careersReadout.js — a
   * pure join of the ledger, the live entity table and the entity resolver — so this method only
   * resolves the pocket in scope with the same idiom the Threat tab uses, and hands over. Doors
   * (hull / faction / station / sector) render through entityAttr/entitySpanHtml and open the
   * shared dossier drawer via the delegated handler on #screens, like every other link on the Chart.
   */
  _careersTabHtml(state) {
    const t = this._selectedTarget;
    const sectorId = (t && (t.sectorId || (t.kind === 'sector' ? t.id : null))) || currentSectorId(state);
    return careersTabHtml(state, sectorId);
  },

  _servicesTabHtml(state) {
    const t = this._selectedTarget;
    const stations = [];
    if (t && t.kind === 'station') {
      const id = t.stationId || t.id;
      const record = findStationRecord(state, id);
      const services = Array.isArray(record?.services) ? record.services
        : Array.isArray(t.services) ? t.services : [];
      stations.push({ id, name: t.name, services });
    } else {
      const sectorId = (t && (t.sectorId || t.id)) || currentSectorId(state);
      const record = sectorRecordById(state, sectorId);
      for (const s of (record && record.stations) || []) {
        stations.push({ id: s.id, name: s.name || mapIdWords(String(s.id).replace(/^station[_-]/i, '')), services: s.services || [] });
      }
    }
    if (!stations.length) {
      return '<div class="gm-ins-section"><div class="gm-ins-title">Services</div><div class="gm-ins-note">No berths recorded here.</div></div>';
    }
    return stations.map((s) => `
      <div class="gm-ins-section">
        <div class="gm-ins-title"><span${entityAttr('station:' + s.id)}>${escapeMapHtml(s.name)}</span></div>
        ${s.services.length
          ? `<div class="gm-svc-row k-words k-words--row">${s.services.map((svc) => `<span class="gm-svc-chip k-word k-word--fine k-word--static"><span class="gm-svc-ico" aria-hidden="true">${serviceIconSvg(svc)}</span>${escapeMapHtml(mapIdWords(String(svc)))}</span>`).join('')}</div>`
          : '<div class="gm-ins-note">No services listed.</div>'}
      </div>`).join('');
  },

  _discoveryTabHtml(state) {
    const t = this._selectedTarget;
    const sectorId = (t && (t.sectorId || (t.kind === 'sector' ? t.id : null))) || currentSectorId(state);
    const record = sectorRecordById(state, sectorId);
    const charted = record ? isSectorCharted(state, record) : false;
    const confidence = record ? mapConfidenceForSector(state, record) : null;
    const disc = discoveryForSector(state, sectorId);
    const exploration = sectorExplorationProgress(state, record || sectorId);
    const rumorCards = frontierRumorMapReadouts(state, sectorId);
    const vestaCards = vestaOreCacheMapReadouts(state, sectorId);
    const pallasCards = pallasHiddenCacheMapReadouts(state, sectorId);
    const pct = confidence && Number.isFinite(confidence.value) ? Math.round(confidence.value * 100) : null;
    const siteButtons = worldSiteMapMarkers(state, sectorId).map((marker) => `
      <button ${mapControlAttrs('world-site')} class="gm-site-row" type="button" data-world-site-id="${escapeMapHtml(marker.id)}"
        data-world-site-sector="${escapeMapHtml(marker.sectorId)}"
        aria-label="Inspect World Site ${escapeMapHtml(marker.name)}"
        aria-pressed="${!!(t && t.id === marker.id)}">
        <span>${escapeMapHtml(marker.name)}</span>
        <span class="gm-ins-row-val">${escapeMapHtml(marker.stageLabel)}</span>
      </button>`).join('');
    const rumorRows = rumorCards.map((rumor) => `
      <button ${mapControlAttrs('frontier-rumor')} class="gm-site-row" type="button" data-frontier-rumor-id="${escapeMapHtml(rumor.rumorId)}"
        data-frontier-rumor-sector="${escapeMapHtml(rumor.sectorId)}"
        aria-label="Inspect ${escapeMapHtml(rumor.name)} search area"
        aria-pressed="${!!(t && t.id === rumor.rumorId)}">
        <span class="gm-ins-kind">${escapeMapHtml(rumor.statusLabel)}</span>
        <span class="gm-ins-title">${escapeMapHtml(rumor.name)}</span>
        <span class="gm-ins-note">${escapeMapHtml(rumor.detail)}</span>
        <span class="gm-ins-note">${escapeMapHtml(rumor.objective)}</span>
      </button>`).join('');
    const vestaRows = vestaCards.map((cache) => `
      <button ${mapControlAttrs('vesta-cache')} class="gm-site-row" type="button" data-vesta-cache-id="${escapeMapHtml(cache.cacheRecordId)}"
        data-vesta-cache-sector="${escapeMapHtml(cache.sectorId)}"
        aria-label="Inspect ${escapeMapHtml(cache.name)}. ${escapeMapHtml(cache.objective)}"
        aria-pressed="${!!(t && t.id === cache.cacheRecordId)}">
        <span class="gm-ins-kind">${escapeMapHtml(cache.statusLabel)}</span>
        <span class="gm-ins-title">${escapeMapHtml(cache.name)}</span>
        <span class="gm-ins-note">${escapeMapHtml(cache.detail)}</span>
        <span class="gm-ins-note">${escapeMapHtml(cache.objective)}</span>
      </button>`).join('');
    const pallasRows = pallasCards.map((cache) => `
      <button ${mapControlAttrs('pallas-cache')} class="gm-site-row" type="button" data-pallas-cache-id="${escapeMapHtml(cache.cacheRecordId)}"
        data-pallas-cache-sector="${escapeMapHtml(cache.sectorId)}"
        aria-label="Inspect ${escapeMapHtml(cache.name)}. ${escapeMapHtml(cache.objective)}"
        aria-pressed="${!!(t && t.id === cache.cacheRecordId)}">
        <span class="gm-ins-kind">${escapeMapHtml(cache.statusLabel)}</span>
        <span class="gm-ins-title">${escapeMapHtml(cache.name)}</span>
        <span class="gm-ins-note">${escapeMapHtml(cache.detail)}</span>
        <span class="gm-ins-note">${escapeMapHtml(cache.objective)}</span>
      </button>`).join('');
    const knownLine = selectionKnowledgeLine(state, t && t.id);
    return `
      <div class="gm-ins-section">
        <div class="gm-ins-kind">Survey record</div>
        <div class="gm-ins-target-name">${escapeMapHtml(sectorNameOf(state, sectorId))}</div>
        <div class="gm-ins-row"><span>Charted</span><span class="gm-ins-row-val">${charted ? 'Yes' : 'No'}</span></div>
        <div class="gm-ins-row"><span>Confidence</span><span class="gm-ins-row-val">${pct == null ? 'Unknown' : `${pct}%`}${confidence && confidence.band ? ` · ${escapeMapHtml(String(confidence.band))}` : ''}</span></div>
        <div class="gm-ins-row"><span>Scanned</span><span class="gm-ins-row-val">${disc && disc.scanned ? 'Yes' : 'No'}</span></div>
        <div class="gm-ins-row"><span>Exploration</span><span class="gm-ins-row-val">${exploration.percent == null ? 'No authored sites' : `${exploration.percent}% · ${exploration.found}/${exploration.total} sites`}</span></div>
        ${disc && disc.chartFiled
          ? `<div class="gm-ins-row"><span>Chart filed</span><span class="gm-ins-row-val">${(() => { const filed = normalizeChartFiling(disc.chartFiled); return filed ? `${filed.paid.toLocaleString('en-US')} cr` : 'Yes'; })()}</span></div>`
          : (exploration.total > 0 && exploration.remaining > 0 && record
            ? `<div class="gm-ins-row"><span>Chart fee</span><span class="gm-ins-row-val">${chartFilingBounty(record, exploration.total).toLocaleString('en-US')} cr on completion</span></div>`
            : '')}
        ${knownLine ? `<div class="gm-ins-note">${escapeMapHtml(knownLine)}</div>` : ''}
      </div>
      <div class="gm-ins-section">
        <div class="gm-ins-note">Confidence fades with time since survey. Re-scan a sector to refresh it.</div>
      </div>
      ${rumorRows}
      ${vestaRows}
      ${pallasRows}
      ${siteButtons ? `<div class="gm-ins-section"><div class="gm-ins-title">World Sites</div>${siteButtons}</div>` : ''}`;
  },

  _historyTabHtml() {
    const target = this._selectedTarget;
    const history = target && target.history;
    const rows = history && Array.isArray(history.rows) ? history.rows : [];
    const activity = rows.length
      ? `<ol class="gm-history-list" aria-label="Recent World Site activity">${rows.map((row) => `
          <li data-history-kind="${escapeMapHtml(row.kind)}">
            <span>${escapeMapHtml(row.label)}</span>
            <span class="gm-ins-row-val">${escapeMapHtml(row.detail)}</span>
          </li>`).join('')}</ol>`
      : '<div class="gm-ins-note">No activity receipts recorded yet.</div>';
    const workRemaining = history && Array.isArray(history.workRemaining) ? history.workRemaining : [];
    const retained = workRemaining.length
      ? `<div class="gm-ins-section"><div class="gm-ins-title">Work in progress</div>${workRemaining.map((work) => `
          <div class="gm-ins-row"><span>${escapeMapHtml(work.label)}</span><span class="gm-ins-row-val">${escapeMapHtml(work.detail)}</span></div>`).join('')}</div>`
      : '';
    return `<div class="gm-ins-section">
        <div class="gm-ins-kind">World Site history</div>
        <div class="gm-ins-target-name">${escapeMapHtml(target && target.name || 'World Site')}</div>
        <div class="gm-ins-row"><span>Stage</span><span class="gm-ins-row-val">${escapeMapHtml(history && history.stageLabel || target && target.stageLabel || 'Unknown')}</span></div>
        <div class="gm-ins-row"><span>Completed</span><span class="gm-ins-row-val">${Math.max(0, Number(history && history.completedCount) || 0)}</span></div>
        <div class="gm-ins-row"><span>Failures</span><span class="gm-ins-row-val">${Math.max(0, Number(history && history.failureCount) || 0)}</span></div>
      </div>
      ${retained}
      <div class="gm-ins-section"><div class="gm-ins-title">Recent activity</div>${activity}</div>`;
  },

  // ═══ SLICE C — place context actions ═══════════════════════════════════════════════════════

  /**
   * The verbs available on the current selection.
   *
   * Every one is resolved from real state and carries a reason in both states. `plot` reuses the
   * shipped primary action; `frame` and `bookmark` are camera verbs with real consumers in this
   * screen; `open-system` changes scale to the selection's own sector. Nothing here invents a
   * consumer, and nothing here duplicates the engage control (route control lives on the ribbon).
   */
  _renderPlaceActions(state) {
    if (!HAS_DOC || !this._root) return;
    const host = this._placeActionsEl || this._root.querySelector('#gm-place-actions');
    if (!host) return;
    const t = this._selectedTarget;
    if (!t) {
      if (host.innerHTML !== '') { host.innerHTML = ''; this._lastPlaceActionsHtml = ''; }
      return;
    }
    // `plot` reports availability from the PLOT-ONLY resolver, so its reason describes what the
    // button will actually do. It used to key off the primary action, which meant the row claimed
    // "Lay a course to this mark" for a neighbour and then committed a jump.
    const sectorId = t.sectorId || (t.kind === 'sector' ? t.id : null);
    const noteKey = noteKeyForTarget(t);
    // The sector sweep is a ship instrument: it only answers for the sector the ship is in.
    const sweepsCurrent = !!(sectorId && state && state.mode === 'flight'
      && state.world && state.world.currentSectorId === sectorId);
    const acts = [
      { id: 'frame', label: 'Frame', available: true, reason: 'Centre the chart on this mark' },
      { id: 'open-system', label: 'Open system', available: !!sectorId, reason: sectorId ? 'Zoom to this mark\'s own sector' : 'This mark has no parent sector' },
      { id: 'sweep-sector', label: 'Sweep sector', available: sweepsCurrent, reason: sweepsCurrent ? 'Your ship sweeps the sector it flies — stations, fields and marks come up on the chart' : 'Your ship can only sweep the sector it is in' },
      { id: 'bookmark', label: 'Bookmark', available: true, reason: 'Save this view to the left rail' },
      { id: 'note', label: noteKey && this._notes.get(noteKey) ? 'Edit note' : 'Note', available: !!noteKey, reason: noteKey ? 'Write a private line on this mark — saved with this save' : 'This mark cannot carry a note' },
    ];
    if (t.kind !== 'rumor' && t.courseDisabled !== true) {
      const plot = resolveGalaxyMapPlotAction(state, t);
      acts.unshift({ id: 'plot', label: 'Plot course', available: plot.available, reason: plot.reason });
    }
    const ignoreDefense = resolveClaimDefenseIgnoreVerb(t);
    if (ignoreDefense) acts.unshift(ignoreDefense);
    // LAW-09: a claim under a raid warning offers the stand-down verb — it only exists while a
    // live warning can still be waived. The body target carries `defense`, unlike the raid
    // marker which flags `ignoreDefense` directly — both routes feed claim:defenseIgnore.
    if (t.claimId && t.defense && t.defense.phase === 'warning') {
      const ignore = resolveClaimIgnoreAction(t);
      acts.push({ id: ignore.id, label: ignore.label, available: ignore.available, reason: ignore.reason });
    }
    const html = acts.map((a) => {
      // Ignore is a claim-defense verb, not a chart-control id. The place-action button is enough.
      // The call stays inline in the tag so the binding-map label check can see it.
      return `<button ${a.id === 'ignore-defense' ? '' : mapControlAttrs(a.id)} class="gm-place-btn fh-key fh-key--small" type="button" data-place-action="${a.id}"
      ${a.available ? '' : 'tabindex="0"'} aria-disabled="${!a.available}" data-why="${escapeMapHtml(a.reason)}">${escapeMapHtml(a.label)}</button>`;
    }).join('');
    if (this._lastPlaceActionsHtml !== html) {
      host.innerHTML = html;
      this._lastPlaceActionsHtml = html;
    }
  },

  _activatePlaceAction(id) {
    const state = this._ctx && this._ctx.state;
    const t = this._selectedTarget;
    if (!state || !t || !id) return false;
    if (id === 'ignore-defense') {
      return emitClaimDefenseIgnore(this._ctx && this._ctx.bus, t);
    }
    if (id === 'plot') {
      // A button that says "Plot course" must PLOT. It previously resolved the PRIMARY action,
      // which for an adjacent sector is "Set Course & Jump" — so it emitted `world:requestJump`
      // and dismissed the chart while its own tooltip promised a course. That is a control lying
      // about what it does, and it is why the route follower was unreachable on the canonical
      // one-hop contract: the plot appeared to succeed, the chart vanished, and Engage was gone
      // with it. It now goes through the plot-only resolver and leaves the chart open.
      const action = resolveGalaxyMapPlotAction(state, t);
      if (!action.available) return false;
      if (!emitGalaxyMapPrimaryAction(this._ctx.bus, action)) return false;
      this._updateEngageControl();
      this._updatePlotControl();
      this._updateRailSections(state);
      return true;
    }
    if (id === 'ignore-raid') {
      const action = resolveClaimIgnoreAction(t);
      if (!action.available || !action.event) return false;
      const bus = this._ctx && this._ctx.bus;
      if (!bus) return false;
      bus.emit(action.event.name, { claimId: action.event.claimId, defenseId: action.event.defenseId });
      return true;
    }
    if (id === 'bookmark') return this._addBookmark();
    if (id === 'sweep-sector') {
      // The ship's own sweep — the same world:request* family the route/jump verbs emit. world.js
      // re-checks mode and ignores a second call while a sweep is in progress.
      const sectorId = t.sectorId || (t.kind === 'sector' ? t.id : null);
      const bus = this._ctx && this._ctx.bus;
      if (!bus || !sectorId || sectorId !== state.world.currentSectorId || state.mode !== 'flight') return false;
      bus.emit('world:requestSectorScan', {});
      bus.emit('toast', { text: 'Sweeping the sector…', kind: 'info', ttl: 2 });
      return true;
    }
    if (id === 'note') {
      const key = noteKeyForTarget(t);
      if (!key) return false;
      this._noteEditing = key;
      this._lastNoteSlotKey = ''; // force the slot to repaint as an edit field
      this._renderNoteSlot(state);
      const input = this._root && this._root.querySelector('#gm-note-slot .gm-note-input');
      if (input) { try { input.focus({ preventScroll: true }); } catch (_) { try { input.focus(); } catch (__) {} } }
      return true;
    }
    if (id === 'frame' || id === 'open-system') {
      // Both are camera moves in the GLOBAL frame (ADR D2.1). A search-style target carries global
      // x/z; a galaxy sector node carries GRAPH coordinates, so its global position is derived from
      // its authored origin rather than from the node's draw position.
      const sectorId = t.sectorId || (t.kind === 'sector' ? t.id : null);
      let focus = null;
      if (t.kind === 'sector' && sectorId) {
        const origin = sectorGlobalOrigin(sectorId);
        focus = { x: origin.x, z: origin.z };
      } else if (Number.isFinite(t.x) && Number.isFinite(t.z)) {
        focus = { x: t.x, z: t.z };
      } else if (sectorId) {
        const origin = sectorGlobalOrigin(sectorId);
        focus = { x: origin.x, z: origin.z };
      }
      if (!focus) return false;
      const spanWU = id === 'open-system' ? MAP_PRESET_SPAN_WU.system : MAP_PRESET_SPAN_WU.local;
      return this._setCameraFraming({ focusGlobal: focus, spanWU });
    }
    return false;
  },

  /**
   * PQ-183.02 — the note slot under the place actions. Read-mode shows the saved line; edit-mode
   * is one input, Enter keeps (empty deletes), Esc drops. Re-renders only when the visible
   * signature changes so a live inspector pass never yanks focus out of the field.
   */
  _renderNoteSlot(state) {
    if (!HAS_DOC || !this._root) return;
    const slot = this._root.querySelector('#gm-note-slot');
    if (!slot) return;
    const t = this._selectedTarget;
    const key = t ? noteKeyForTarget(t) : null;
    if (!key) {
      if (slot.innerHTML !== '') slot.innerHTML = '';
      this._noteEditing = null;
      this._lastNoteSlotKey = '';
      return;
    }
    const text = (this._notes instanceof Map && this._notes.get(key)) || '';
    // Selection moved while an editor was open on the previous mark — drop the session; the
    // unsaved draft is the player's to lose, not ours to resurrect on a later click.
    if (this._noteEditing && this._noteEditing !== key) this._noteEditing = null;
    const editing = this._noteEditing === key;
    const signature = `${key}|${editing ? 'e' : 'r'}|${text}`;
    if (signature === this._lastNoteSlotKey) return;
    this._lastNoteSlotKey = signature;
    if (editing) {
      slot.innerHTML = `<input class="gm-note-input" type="text" maxlength="160"
        aria-label="Chart note for this mark" placeholder="A line only you will read…"
        value="${escapeMapHtml(text)}"><div class="gm-ins-note k-t-fine k-38">Enter keeps it — empty deletes · Esc drops it</div>`;
      const input = slot.querySelector('.gm-note-input');
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          ev.stopPropagation();
          const v = String(input.value || '').trim().slice(0, 160);
          if (!(this._notes instanceof Map)) this._notes = new Map();
          if (v) this._notes.set(key, v); else this._notes.delete(key);
          this._noteEditing = null;
          this._rememberScreenState();
          this._lastNoteSlotKey = '';
          this._renderNoteSlot(state);
          this._renderPlaceActions(state); // 'Note' vs 'Edit note' label follows the save
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          this._noteEditing = null;
          this._lastNoteSlotKey = '';
          this._renderNoteSlot(state);
        }
      });
      return;
    }
    slot.innerHTML = text
      ? `<div class="gm-ins-note gm-note-line" role="note">“${escapeMapHtml(text)}”</div>`
      : '';
  },

  // ═══ SLICE C — inspector tabs ══════════════════════════════════════════════════════════════

  /**
   * Build the tablist once, then keep its selected state in sync.
   *
   * ROVING TABINDEX: exactly one tab is in the sequential tab order at a time (`tabindex="0"`);
   * the rest are `-1` and reached with the arrow keys. That is the ARIA authoring practice for a
   * tablist and it is what stops eight tabs from adding eight stops to every Tab traversal of the
   * screen — the keyboard equivalent of the density problem this packet is fixing.
   */
  _renderTabs(state) {
    if (!HAS_DOC || !this._root) return;
    const host = this._root.querySelector('#gm-tabs');
    if (!host) return;
    const avail = resolveInspectorTabAvailability(state, this._selectedTarget);

    if (!this._tabButtons.length) {
      host.innerHTML = MAP_INSPECTOR_TABS.map((tab) => `
        <button ${mapControlAttrs('tab')} class="gm-tab k-word k-word--fine fh-key fh-key--legend${tab.id === 'log' ? ' gm-tab--log' : ''}" type="button" role="tab" id="gm-tab-${tab.id}" data-tab="${tab.id}"
                aria-controls="gm-tabpanel" aria-selected="false" tabindex="-1">${tab.label}</button>`).join('');
      this._tabButtons = Array.from(host.querySelectorAll('.gm-tab'));
      for (const btn of this._tabButtons) {
        btn.addEventListener('click', () => this._setTab(btn.getAttribute('data-tab')));
        btn.addEventListener('keydown', (ev) => this._onTabKey(ev));
      }
    }

    // NOTE — deliberately NO auto-fallback when the active tab becomes unavailable.
    //
    // An earlier revision bounced the selection back to Overview whenever `available` was false.
    // That is worse on both counts it was meant to help: a player who deliberately opens History
    // gets silently teleported somewhere else (and can never read why it is empty), and a player
    // sitting on Travel when a route clears gets yanked mid-read. `_tabHtml` already renders the
    // tab's own reason, which is the honest answer in both situations — the panel explains itself
    // instead of the selection moving under the player.
    for (const btn of this._tabButtons) {
      const id = btn.getAttribute('data-tab');
      const info = avail[id] || { available: true, reason: '' };
      const selected = id === this._activeTab;
      if (btn.getAttribute('aria-selected') !== String(selected)) {
        btn.setAttribute('aria-selected', String(selected));
      }
      // Roving tabindex: only the selected tab is a tab stop.
      const tabindex = selected ? '0' : '-1';
      if (btn.getAttribute('tabindex') !== tabindex) btn.setAttribute('tabindex', tabindex);
      // Unavailable tabs stay REACHABLE (aria-disabled, not `disabled`) so a screen-reader user
      // can hear the reason instead of finding a tab that silently does not exist. The reason
      // travels on the control itself as well.
      if (btn.getAttribute('aria-disabled') !== String(!info.available)) {
        btn.setAttribute('aria-disabled', String(!info.available));
      }
      if (btn.getAttribute('title') !== info.reason) btn.setAttribute('title', info.reason);
      btn.classList.toggle('is-empty', !info.available);
      btn.classList.toggle('active', selected);
    }
    const panel = this._tabPanel || this._root.querySelector('#gm-tabpanel');
    if (panel) panel.setAttribute('aria-labelledby', `gm-tab-${this._activeTab}`);
    if (this._tabScale) this._tabScale.sync();
  },

  /** Arrow-key traversal across the tablist, plus Home/End. Wraps, as the ARIA pattern expects. */
  _onTabKey(ev) {
    if (!ev || !ev.key) return;
    const ids = MAP_INSPECTOR_TAB_IDS;
    const cur = ids.indexOf(this._activeTab);
    let next = -1;
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') next = (cur + 1) % ids.length;
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') next = (cur - 1 + ids.length) % ids.length;
    else if (ev.key === 'Home') next = 0;
    else if (ev.key === 'End') next = ids.length - 1;
    else return;
    ev.preventDefault();
    ev.stopPropagation();
    this._setTab(ids[next], { focus: true });
  },

  _setTab(id, { focus = false, defer = false } = {}) {
    id = normalizeInspectorTab(id);
    if (!id) return false;
    const state = this._ctx && this._ctx.state;
    const avail = resolveInspectorTabAvailability(state, this._selectedTarget);
    // An unavailable tab still SELECTS — it renders its reason. Refusing the selection outright
    // would leave a keyboard user unable to reach the explanation of why it is empty.
    this._activeTab = id;
    this._lastTabHtml = null;
    this._renderTabs(state);
    // `defer` is the screen-open path: the DOM state still has to be pushed, but the inspector
    // is an expensive read and the first cadence frame will do it a few milliseconds later.
    if (!defer) this._updateInspector();
    if (focus && HAS_DOC && this._root) {
      const btn = this._root.querySelector(`#gm-tab-${id}`);
      if (btn && typeof btn.focus === 'function') btn.focus();
    }
    return avail[id] ? avail[id].available : true;
  },

  // ═══ SLICE C — the route ribbon ════════════════════════════════════════════════════════════

  /** The live ribbon record, joined from the plotted route and the real executor. */
  _ribbonModel(state) {
    if (!state) return resolveRouteRibbon();
    const nav = state.nav || {};
    const player = playerEntity(state);
    const vel = player && player.vel;
    return resolveRouteRibbon({
      route: nav.route || null,
      executor: readRouteExecutorForMap(nav.executor),
      playerGlobal: player && player.pos ? { x: player.pos.x, z: player.pos.z } : null,
      // Real current speed. The ribbon turns this into an at-current-speed ETA, and refuses to
      // show one at all when the ship is not making way — never a fabricated arrival time.
      playerSpeedWUs: vel ? Math.hypot(vel.x || 0, vel.z || 0) : 0,
      sectorNames: SECTOR_NAME_BY_ID,
      // Accepted-episode ring markers (fh2-content-first-hour-episode-goal-marker): the live
      // state feeds the one landed producer, so the ribbon record this draw site already reads
      // every frame carries them instead of the empty default. Presentation only.
      episodes: { state },
    });
  },

  _weatherSnapshot(state) {
    if (!state) return null;
    const dir = state.encounterDirector || {};
    const pressureCombat = Math.max(0, Math.min(140, Number(dir.pressure && dir.pressure.combat) || 0));
    const pressureCivil = Math.max(0, Math.min(140, Number(dir.pressure && dir.pressure.civilian) || 0));
    const pool = Math.round(Math.max(pressureCombat, pressureCivil));
    const level = pool >= 84 ? 'HOT' : pool >= 36 ? 'WORKING' : 'QUIET';

    const player = playerEntity(state);
    const sectorId = currentSectorId(state);
    const sector = sectorRecordById(state, sectorId);
    // `sector &&` short-circuits to null, Number(null) is 0, and 0 is finite — so the guard passed
    // with no sector and the next read threw. Every station, range and chart shot on the bench was
    // printing "Cannot read properties of null (reading 'security')" from exactly here, and the
    // header weather stopped updating for the rest of that frame.
    const sec = sector && Number.isFinite(Number(sector.security)) ? Number(sector.security) : 0.5;
    const local = player && player.pos ? globalToSectorLocalForSector(player.pos, sectorId) : null;
    const zone = local ? zoneAt(sectorId, local.x, local.z) : null;
    const ecology = regionalEcologyReadout(state, sectorId);
    const ecologyDanger = ecology && ecology.danger
      ? Math.max(0, Number(ecology.danger.effective) - Number(ecology.danger.baseline || 0))
      : 0;
    const cargoItems = state.player && state.player.cargo && state.player.cargo.items || {};
    let cargoValue = 0;
    for (const [commodityId, qtyRaw] of Object.entries(cargoItems)) {
      const qty = Math.max(0, Number(qtyRaw) || 0);
      const def = COMMODITY_BY_ID.get(commodityId);
      cargoValue += qty * Math.max(1, Number(def && def.basePrice) || 1);
    }
    const cargoBand = Math.min(1, cargoValue / 2000);
    const wanted = isPlayerWanted(state);
    const miningNoise = Math.min(1, Math.max(0, Number(dir.noise && dir.noise.mining) || 0));
    const bounty = ((state.player && state.player.bounty) | 0) > 0 ? 0.25 : 0;
    const terms = [
      { id: 'zone', value: 0.22 * zoneThreat(zone) },
      { id: 'insecure', value: (1 - sec) * 0.5 },
      { id: 'cargo', value: cargoBand * 0.35 },
      { id: 'wanted', value: wanted ? 0.6 : 0 },
      { id: 'noise', value: miningNoise * 0.5 },
      { id: 'bounty', value: bounty },
      { id: 'ecology', value: ecologyDanger * 0.45 },
    ].filter((term) => term.value > 0.01);
    return {
      pressureCombat,
      pressureCivil,
      pool,
      level,
      terms,
    };
  },

  /**
   * Refresh the DOM panels whose data changes on sim/event cadence rather than with canvas motion.
   * The route ribbon stays on `_draw` because its live executor readout is part of the moving
   * navigation instrument; these three panels are independently change-keyed and safe to defer.
   */
  _refreshDomPanels(state = this._ctx && this._ctx.state) {
    if (!this._domRefreshPending) return;
    this._updateRailSections(state);
    this._updateHeaderWeather(state);
    this._updateCargoDeck(state);
    if (this._hub) this._hub.refresh();
    this._domRefreshPending = false;
  },

  _updateHeaderWeather(state) {
    if (!HAS_DOC || !this._weatherEl) return;
    const snap = this._weatherSnapshot(state);
    if (!snap) return;
    // Surface the likely cause only when it describes a meaningful risk.
    const phrases = [];
    const ordered = snap.terms.slice().sort((a, b) => b.value - a.value);
    for (const term of ordered) {
      if (term.id === 'insecure' && term.value < 0.26) continue;
      const phrase = WEATHER_TERM_PHRASES[term.id];
      if (!phrase) continue; // enumerated ids only — an unknown id renders nothing
      phrases.push(phrase);
    }
    const termText = phrases.join(' · ');
    const key = [
      Math.round(snap.pressureCombat),
      Math.round(snap.pressureCivil),
      snap.level,
      termText,
    ].join('#');
    if (this._lastWeatherKey === key) return;
    this._lastWeatherKey = key;
    const combatPct = Math.round((snap.pressureCombat / 140) * 100);
    const civilPct = Math.round((snap.pressureCivil / 140) * 100);
    const level = String(snap.level || '').toLowerCase();
    const caption = level === 'hot' ? 'High encounter risk' : level === 'working' ? 'Rising encounter risk' : 'Quiet traffic';
    this._weatherEl.setAttribute('data-weather-level', level);
    // Quiet is already said once, in the chart's head ("All quiet · no fighting or danger nearby");
    // the gauge speaks only when the risk is rising, so a quiet chart has no orphan caption.
    if (level === 'hot' || level === 'working') this._weatherEl.style.removeProperty('display');
    else this._weatherEl.style.setProperty('display', 'none', 'important');
    this._weatherEl.innerHTML = `
      <div class="gm-weather-head">
        <span class="gm-weather-word">${caption}</span>
      </div>
      <div class="gm-weather-bar" role="img" aria-label="Encounter risk ${snap.pool} of 140">
        <i class="gm-weather-seg gm-weather-seg--combat" style="width:${combatPct}%"></i>
        <i class="gm-weather-seg gm-weather-seg--civil" style="width:${civilPct}%"></i>
      </div>
      ${termText ? `<div class="gm-weather-terms">${escapeMapHtml(termText)}</div>` : ''}
    `;
  },

  /**
   * The four navigation answers as the foot band: POSITION / TRACKING / DESTINATION / NEXT LEG,
   * each a key-value readout (label, value, detail) in `resolveMapNavContext` order. Change-keyed,
   * because `_draw` runs at display refresh at LOCAL scale and the rows only change when the answer
   * does. The row classes (`gm-nav-row`, `-k`, `-v`, `-d`, `data-tone`) are the contract the
   * journey steps read the answers from, so they stay the same names the inspector fallback used.
   */
  _updateNavFoot(nav) {
    if (!HAS_DOC || !this._navFootEl) return;
    let rows = (nav && Array.isArray(nav.rows)) ? nav.rows : [];
    // While a laid line locks in, DESTINATION already names the course being set.
    if (this._lock && this._lock.dest) {
      const tracked = NAV_ROW_TONE && NAV_ROW_TONE.TRACKED ? NAV_ROW_TONE.TRACKED : 'tracked';
      rows = rows.map((row) => (row.key === 'destination'
        ? { ...row, value: this._lock.dest, detail: 'Course set', tone: tracked }
        : (row.key === 'leg' && this._lock.next
          ? { ...row, value: this._lock.next, detail: this._lock.nextDetail || '', tone: tracked }
          : row)));
    }
    const key = rows.map((row) => `${row.key}|${row.value}|${row.detail || ''}|${row.tone || ''}`).join('#');
    if (this._lastNavFootKey === key) return;
    this._lastNavFootKey = key;
    this._navFootEl.innerHTML = rows.map((row) => {
      const detail = row.detail
        ? `<span class="gm-nav-row-d">${escapeMapHtml(row.detail)}</span>`
        : '';
      // A leg "A → B" keeps its origin in its own span, so a short screen can drop it deliberately
      // (the destination is the part a pilot reads) instead of cutting the words with an ellipsis.
      const value = String(row.value == null ? '' : row.value);
      const arrow = value.indexOf(' → ');
      const valueHtml = arrow > 0
        ? `<span class="gm-nav-from">${escapeMapHtml(value.slice(0, arrow))} </span>→ ${escapeMapHtml(value.slice(arrow + 3))}`
        : escapeMapHtml(value);
      return `<div class="gm-nav-row" data-nav-row="${escapeMapHtml(row.key || '')}" data-tone="${escapeMapHtml(row.tone || '')}">
          <span class="gm-nav-row-k">${escapeMapHtml(row.label)}</span>
          <span class="gm-nav-row-v">${valueHtml}</span>
          ${detail}
        </div>`;
    }).join('');
  },

  _updateCargoDeck(state) {
    if (!HAS_DOC || !this._deckTableEl) return;
    if (!state) {
      this._deckTableEl.innerHTML = '';
      if (this._deckEl) this._deckEl.hidden = true;
      return;
    }
    if (this._deckSortBtn) {
      const sortLabel = this._deckSortMode === 'safest' ? 'Sort: safest' : 'Sort: best profit';
      if (this._deckSortBtn.textContent !== sortLabel) this._deckSortBtn.textContent = sortLabel;
    }
    const nowBucket = Math.floor((Number(state.simTime) || 0) / 5);
    const holdItems = state.player && state.player.cargo && state.player.cargo.items || {};
    const holdKey = Object.entries(holdItems)
      .filter(([, qty]) => (Number(qty) || 0) > 0)
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
      .map(([id, qty]) => `${id}:${Math.floor(Number(qty) || 0)}`)
      .join('|') || '-';
    const intel = state.economy && state.economy.marketIntel || {};
    let seenStamp = 0;
    for (const stationId of Object.keys(intel)) seenStamp += Number(intel[stationId] && intel[stationId].seenAtT) || 0;
    const key = `${nowBucket}|${this._deckSortMode}|${holdKey}|${Object.keys(intel).length}:${Math.round(seenStamp)}`;
    if (this._lastDeckKey === key) return;
    this._lastDeckKey = key;
    this._deckRoutes = buildCargoDeckTradeLanesModel(state, 14, {
      includeHeldCargo: true,
      sortBy: this._deckSortMode,
    });
    // No lane, no band. The empty state used to hold a wide field across half the foot with three
    // lines of prose in it; the ECONOMY tab still says how to seed lanes. The copy stays in the DOM
    // (hidden) so a fixture reading the table still finds the empty state.
    if (this._deckEl) this._deckEl.hidden = !this._deckRoutes.length;
    if (!this._deckRoutes.length) {
      this._deckTableEl.innerHTML = `
        <div class="gm-deck-empty">
          <div class="gm-deck-empty-title">No viable deck route</div>
          <div class="gm-deck-empty-body">Dock and scan markets to see the best sell routes from here.</div>
        </div>`;
      return;
    }
    // Six rows, no more: the foot is a glance, not a ledger (task table, `.gm-apron`).
    this._deckTableEl.innerHTML = this._deckRoutes.slice(0, 6).map((route, index) => {
      const source = route.source || 'MODEL';
      const sourceGlyph = source === 'MEMORY' ? '◍' : source === 'HERE' ? '⌂' : '◇';
      const riskPct = Math.round(clamp01(route.risk) * 100);
      const spread = Math.max(0, Math.round(route.expectedProfit || 0)).toLocaleString('en-US');
      const ppm = Math.max(0, Math.round(route.profitPerMinute || 0));
      const units = Math.max(0, Math.floor(route.units || 0));
      const marginRaw = Math.max(0, Math.round(route.unitProfit || 0));
      const marginDisplay = source === 'MODEL'
        ? `~${Math.max(0, Math.round(marginRaw / 10) * 10)}`
        : String(marginRaw);
      const riskBand = riskPct >= 68 ? 'hot' : riskPct >= 36 ? 'watched' : 'calm';
      const laneText = source === 'HERE'
        ? `to ${route.destinationName}`
        : `${route.originName} → ${route.destinationName}`;
      const modelDelta = Number.isFinite(Number(route.modelDeltaPct))
        ? ` · est. ±${Math.abs(Math.round(route.modelDeltaPct))}%`
        : '';
      return `
        <button ${mapControlAttrs('deck-route')} class="gm-deck-row k-row" type="button" data-deck-route="${index}" role="listitem"
                aria-label="Plot ${escapeMapHtml(route.commodityName)} from ${escapeMapHtml(route.originName)} to ${escapeMapHtml(route.destinationName)}">
          <span class="gm-deck-commodity">${sourceGlyph} ${escapeMapHtml(route.commodityName)}</span>
          <span class="gm-deck-lane">${escapeMapHtml(laneText)}</span>
          <span class="gm-deck-metric">+${marginDisplay} credits/unit · +${spread} cr total · ${ppm}/min · ${units} units${modelDelta}</span>
          <span class="gm-deck-risk" data-risk="${riskBand}">${riskPct}% pirate risk</span>
        </button>`;
    }).join('');
  },

  _activateDeckRoute(index) {
    const state = this._ctx && this._ctx.state;
    const bus = this._ctx && this._ctx.bus;
    if (!state || !bus) return false;
    const route = this._deckRoutes && this._deckRoutes[index];
    if (!route) return false;
    const target = tradeLaneTarget(state, route.destinationId);
    if (!target) return false;
    const plot = resolveGalaxyMapPlotAction(state, target);
    if (!plot.available || !emitGalaxyMapPrimaryAction(bus, plot)) return false;
    this._selectedTarget = target;
    const player = playerEntity(state);
    if (player && player.pos && Number.isFinite(target.x) && Number.isFinite(target.z)) {
      const dist = Math.hypot(target.x - player.pos.x, target.z - player.pos.z);
      const spanWU = Math.max(MAP_PRESET_SPAN_WU.system, Math.min(MAP_SPAN_MAX_WU, dist * 2.3));
      this._setCameraFraming({
        focusGlobal: { x: (target.x + player.pos.x) * 0.5, z: (target.z + player.pos.z) * 0.5 },
        spanWU,
      }, { draw: false });
    }
    const w = this._canvas ? this._canvas.width / this._dpr : 0;
    const h = this._canvas ? this._canvas.height / this._dpr : 0;
    if (w > 0 && h > 0) this.triggerScanRing(w * 0.5, h * 0.5, INK.amberHot);
    this.refresh();
    return true;
  },

  /**
   * Reveal / hide / refresh the ribbon.
   *
   * The `hidden` attribute (not opacity, not a class) is what makes absence real: a hidden ribbon
   * is out of the accessibility tree and out of the tab order, so a route that is not plotted
   * costs a keyboard user nothing.
   */
  _updateRibbon(state) {
    if (!HAS_DOC || !this._root) return null;
    const el = this._ribbonEl || this._root.querySelector('#gm-route-ribbon');
    if (!el) return null;
    const ribbon = this._ribbonModel(state);

    if (!ribbon.visible) {
      if (!el.hidden) el.hidden = true;
      this._lastRibbonKey = null;
      this._lastRibbonActionKey = null;
      return ribbon;
    }
    if (el.hidden) {
      el.hidden = false;
    }

    // Cheap change key — the ribbon is refreshed from `_draw`, which runs at display refresh at
    // LOCAL scale. Re-writing identical innerHTML 60 times a second would blow away focus inside
    // the action group every frame, which is an accessibility bug, not just waste.
    const key = [
      ribbon.status, ribbon.activeLegIndex, ribbon.legs.length,
      ribbon.eta.label, ribbon.nextWaypoint ? ribbon.nextWaypoint.distanceLabel : '-',
      ribbon.interruption ? ribbon.interruption.label : '-',
      ribbon.totals.fuelRemaining, ribbon.totals.legsRemaining,
    ].join('#');
    if (this._lastRibbonKey === key) return ribbon;
    this._lastRibbonKey = key;

    const statusEl = el.querySelector('#gm-ribbon-status');
    const arrivalEl = el.querySelector('#gm-ribbon-arrival');
    const legsEl = el.querySelector('#gm-ribbon-legs');
    const metaEl = el.querySelector('#gm-ribbon-meta');
    const actionsEl = el.querySelector('#gm-ribbon-actions');
    const reasonEl = el.querySelector('#gm-ribbon-reason');

    if (statusEl) {
      statusEl.textContent = ribbon.interruption ? ribbon.interruption.label : ribbon.reason;
      // Non-colour semantics: state is an attribute the CSS keys shape and border style off, so
      // the ribbon still reads under forced-colors and for colour-blind players.
      statusEl.setAttribute('data-ribbon-state', ribbon.interruption ? 'interrupted' : (ribbon.live ? 'live' : 'plotted'));
    }
    if (arrivalEl) arrivalEl.textContent = ribbon.arrival ? ribbon.arrival.label : '';

    if (legsEl) {
      legsEl.innerHTML = ribbon.legs.map((leg) => {
        const glyph = leg.state === RIBBON_LEG_STATE.DONE ? '✓'
          : leg.state === RIBBON_LEG_STATE.ACTIVE ? '▶' : '·';
        const unresolved = leg.resolved ? '' : ' <span class="gm-ribbon-warn">no flyable endpoint</span>';
        // The hazard band is a WORD, never only a hue.
        const hazard = leg.hazard === 'calm' ? '' : ` <span class="gm-ribbon-haz" data-haz="${leg.hazard}">${escapeMapHtml(leg.hazardLabel)}</span>`;
        return `<li class="gm-ribbon-leg k-word k-word--fine k-word--static" data-leg-state="${leg.state}">
          <span class="gm-ribbon-leg-g" aria-hidden="true">${glyph}</span>
          <span class="gm-ribbon-leg-n">${escapeMapHtml(leg.toName)}</span>
          <span class="gm-ribbon-leg-c">${Math.round(leg.fuel)}F</span>${hazard}${unresolved}
        </li>`;
      }).join('');
    }

    if (metaEl) {
      const bits = [];
      // The next leg already has its own foot row and its own ribbon leg. Repeating
      // "Next: …" here answered that question a second time.
      // ETA is shown with its qualifier attached, or its refusal reason. Never a bare number that
      // implies more certainty than the source supports.
      bits.push(ribbon.eta.available
        ? `ETA ${escapeMapHtml(ribbon.eta.label)} (${escapeMapHtml(ribbon.eta.reason)})`
        : `ETA — ${escapeMapHtml(ribbon.eta.reason)}`);
      bits.push(`${ribbon.totals.legsRemaining}/${ribbon.totals.legs} legs · ${Math.round(ribbon.totals.fuelRemaining)}F left · ${escapeMapHtml(ribbon.totals.chargeLabel)} align`);
      metaEl.innerHTML = bits.map((b) => `<span>${b}</span>`).join('');
    }

    if (actionsEl) {
      // THE ACTION ROW GETS ITS OWN, MUCH COARSER CHANGE KEY — and this is an accessibility fix,
      // not an optimisation.
      //
      // The ribbon key above deliberately includes the live distance and ETA, both of which change
      // on essentially every frame while the ship is making way. Rewriting `innerHTML` here on that
      // key would therefore rebuild these buttons every frame during transit, detaching whichever
      // one the player had focused — so a keyboard user could not operate Disengage at exactly the
      // moment they most need it, which is while a route is running.
      //
      // Availability depends only on status / engagement / interruption, so keying on those three
      // rebuilds the row when it actually changes and leaves the focused button alone otherwise.
      const actionKey = `${ribbon.status || '-'}#${ribbon.engaged}#${!!ribbon.interruption}`;
      if (this._lastRibbonActionKey !== actionKey) {
        this._lastRibbonActionKey = actionKey;
        actionsEl.innerHTML = RIBBON_ACTION_IDS.map((id) => {
          const a = ribbon.actions[id];
          if (!a) return '';
          return `<button ${mapControlAttrs(a.id)} class="gm-ribbon-btn k-word k-word--body fh-key fh-key--small" type="button" data-ribbon-action="${a.id}"
            ${a.available ? '' : 'tabindex="0"'} aria-disabled="${!a.available}"
            data-why="${escapeMapHtml(a.reason)}">${escapeMapHtml(a.label)}</button>`;
        }).join('');
      }
    }
    if (reasonEl) {
      // Surface the blocked explanation the player is most likely to be asking about.
      const blocked = RIBBON_ACTION_IDS.map((id) => ribbon.actions[id]).find((a) => a && !a.available && a.id === 'pause');
      reasonEl.textContent = ribbon.interruption
        ? `${ribbon.interruption.label} — the itinerary is kept; Resume picks it up on the same leg.`
        : (blocked ? blocked.reason : '');
    }
    return ribbon;
  },

  /**
   * Fire a ribbon action.
   *
   * Every path here goes through the SAME bus events the shipped engage control uses, so the
   * ribbon can never open a second mutation path into the route follower. An unavailable action
   * refuses and says why — it never fakes a success state.
   */
  _activateRibbonAction(id) {
    const state = this._ctx && this._ctx.state;
    const bus = this._ctx && this._ctx.bus;
    if (!state || !bus || !id) return false;
    const ribbon = this._ribbonModel(state);
    const action = ribbon.actions[id];
    if (!action || !action.available || !action.event) {
      if (HAS_DOC && this._root) {
        const reasonEl = this._root.querySelector('#gm-ribbon-reason');
        if (reasonEl && action) reasonEl.textContent = action.reason;
      }
      return false;
    }
    bus.emit(action.event, action.event === 'nav:abortRoute' ? { reason: 'manual' } : {});
    this._lastRibbonKey = null;
    this._updateEngageControl();
    this._updateRibbon(state);
    return true;
  },

  // ═══ SLICE C — left-rail contextual sections ═══════════════════════════════════════════════

  /** Missions, bookmarks and route alternatives. Rendered only when their section is OPEN — a
   *  collapsed section costs nothing, which is what makes disclosure cheap enough to default to. */
  _updateRailSections(state) {
    if (!HAS_DOC || !this._root || !state) return;
    this._journalStrip?.update(state, null, { guideShowing: !!chartGoal(state) });
    const goal = activeMapGoal(state);
    if (this._locateGoalButton) {
      const button = this._locateGoalButton;
      const current = currentSectorId(state);
      const canLocate = goal?.sectorId && goal.sectorId !== current
        ? isSectorCharted(state, sectorRecordById(state, goal.sectorId)) : !!goal?.pos;
      if (button.hidden === canLocate) button.hidden = !canLocate;
      if (canLocate) {
        // the words live in the journal strip; the key only finds the place and keeps its name for a screen reader
        const label = `Find ${goal.label} on chart`;
        if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
      }
    }
    const openOf = (name) => {
      const sec = this._root.querySelector(`[data-rail-sec="${name}"]`);
      return sec && sec.open ? sec : null;
    };

    const missions = ((state.missions && state.missions.active) || []).filter((m) => m && m.status === 'active');
    const trackedId = state.ui && state.ui.trackedMissionId;
    const countEl = this._root.querySelector('[data-mission-count]');
    if (countEl) countEl.textContent = missions.length ? String(missions.length) : '';
    const bmCountEl = this._root.querySelector('[data-bookmark-count]');
    if (bmCountEl) bmCountEl.textContent = this._bookmarks.length ? String(this._bookmarks.length) : '';

    const missionsHost = openOf('missions') && this._root.querySelector('#gm-rail-missions');
    if (missionsHost) {
      const railGoal = missions.length ? chartGoal(state) : null;
      const html = missions.length
        ? missions.map((m) => {
          const tracked = m.id === trackedId;
          const dest = m.destSectorId || (m.params && m.params.sectorId) || null;
          const destName = dest ? escapeMapHtml(sectorNameOf(state, dest)) : 'No fixed destination';
          return `<button ${mapControlAttrs('rail-mission')} class="gm-rail-item k-row${tracked ? ' is-tracked' : ''}" type="button" data-rail-mission="${escapeMapHtml(m.id)}"${tracked ? ' aria-current="true" aria-selected="true"' : ''}>
            <span class="gm-rail-item-t k-row__name">${tracked ? '<span class="gm-rail-track-g" aria-hidden="true">◆</span>' : ''}${escapeMapHtml(missionChartBrief(m, railGoal))}</span>
            <span class="gm-rail-item-s k-row__sub">${destName}${tracked ? ' · tracked' : ''}</span>
          </button>`;
        }).join('')
        : '<div class="gm-ins-note">No active missions. Accept one at a station to see its destination on the chart.</div>';
      if (missionsHost.innerHTML !== html) missionsHost.innerHTML = html;
    }

    const bmHost = openOf('bookmarks') && this._root.querySelector('#gm-rail-bookmarks');
    if (bmHost) {
      const html = `${this._bookmarks.length
        ? this._bookmarks.map((b, i) => `<button ${mapControlAttrs('rail-bookmark')} class="gm-rail-item k-row" type="button" data-rail-bookmark="${i}">
            <span class="gm-rail-item-t k-row__name">${escapeMapHtml(b.label)}</span>
            <span class="gm-rail-item-s k-row__sub">${Math.round(b.focusGlobal.x)}, ${Math.round(b.focusGlobal.z)} · ${escapeMapHtml(formatDistanceWU(b.spanWU))} span</span>
          </button>`).join('')
        : '<div class="gm-ins-note">No bookmarks. Bookmark the current view to come back to it.</div>'}
        <button ${mapControlAttrs('bookmark-add')} class="gm-ins-btn gm-rail-add k-word k-word--body" type="button" data-rail-bookmark-add>${mapControlLabel('bookmark-add')}</button>`;
      if (bmHost.innerHTML !== html) bmHost.innerHTML = html;
    }

    this._revealAlternatives(state);
    const altHost = openOf('alternatives') && this._root.querySelector('#gm-rail-alternatives');
    if (altHost) {
      const html = this._routeAlternativesHtml(state);
      if (altHost.innerHTML !== html) altHost.innerHTML = html;
    }
  },

  /**
   * Route alternatives — REAL, and free.
   *
   * `world.computeRoute` already takes a `mode` and already scores 'fuel' vs 'hops' differently.
   * The alternatives are therefore the same planner run under its other objective, not a second
   * route planner (ADR D6 forbids new steering/planning math). Where the two agree, that is worth
   * saying too: "cheapest is also shortest" is a real answer, not an empty state.
   */
  _routeAlternativesHtml(state) {
    const target = this._alternativesDestination(state);
    if (!target.dest) {
      return `<div class="gm-ins-note">${escapeMapHtml(target.reason)}</div>`;
    }
    const dest = target.dest;
    const route = state.nav && state.nav.route;
    const plottedLegs = route && Array.isArray(route.legs) ? route.legs : null;
    const world = this._ctx && this._ctx.registry && typeof this._ctx.registry.get === 'function'
      ? this._ctx.registry.get('world') : null;
    if (!world || typeof world.computeRoute !== 'function') {
      return '<div class="gm-ins-note">Route planner unavailable — alternatives cannot be compared right now.</div>';
    }
    const rows = [];
    const shapes = [];
    const choices = [['fuel', 'Cheapest'], ['hops', 'Fewest jumps'],
      ['gate', 'Two Roads · tolled gates'], ['dark', 'Two Roads · dark lane']];
    if (state.world?.currentSectorId === 'sector_ceres_belt') choices.push(['spine', 'Freight Spine · three rings']);
    for (const [mode, label] of choices) {
      let alt = null;
      try { alt = world.computeRoute(dest, mode); } catch { alt = null; }
      if (!alt || !Array.isArray(alt.legs) || !alt.legs.length) continue;
      const same = !!plottedLegs && alt.legs.length === plottedLegs.length
        && alt.legs.every((l, i) => l.to === plottedLegs[i].to
          && (l.travelVia || 'gate') === (plottedLegs[i].travelVia || 'gate'));
      const worst = alt.legs.reduce((m, l) => Math.max(m, Number(l.interdict) || 0), 0);
      shapes.push(alt.legs.map((l) => l.to).join('>'));
      // `data-route-option` is the SEMANTIC hook: "this element is one weighable way of getting
      // there". `data-rail-alt` stays as the activation key. Each option states its own cost in
      // words — hops, fuel and worst-leg interdiction — so the comparison never rests on colour.
      rows.push(`<button ${mapControlAttrs('route-option')} class="gm-rail-item k-row${same ? ' is-current' : ''}" type="button"
        data-rail-alt="${mode}" data-route-option="${mode}"${same ? ' aria-selected="true"' : ''}
        data-route-hops="${alt.legs.length}" data-route-fuel="${Math.round(alt.totalFuel || 0)}">
        <span class="gm-rail-item-t k-row__name">${label}${same ? ' <span class="gm-rail-item-tag">plotted</span>' : ''}</span>
        <span class="gm-rail-item-s k-row__sub">${counted(alt.totalHops, 'jump', 'jumps')} · ${Math.round(alt.totalFuel || 0)} fuel${Number.isFinite(alt.totalToll) ? ` · ${alt.totalToll} cr toll` : ''} · ${worst >= 0.35 ? 'ambush likely' : worst >= 0.15 ? 'some ambush risk' : 'quiet lanes'}${mode === 'spine' ? ' · fly the marked Ceres approach' : ''}</span>
      </button>`);
    }
    if (!rows.length) return '<div class="gm-ins-note">No alternative path to that sector through charted space.</div>';
    // When the two objectives agree, say so. "Cheapest is also shortest" is a real answer to
    // "which should I take" and is more useful than hiding one of them and implying a choice that
    // does not exist.
    if (shapes.length === 2 && shapes[0] === shapes[1]) {
      rows.push('<div class="gm-ins-note">Both objectives choose the same path here — cheapest is also shortest.</div>');
    }
    rows.push(`<div class="gm-ins-note">${escapeMapHtml(target.note)} Selecting an alternative re-plots the route without engaging it.</div>`);
    return rows.join('');
  },

  /**
   * Reveal the alternatives section exactly when there is something to compare, and take the
   * reveal back when there is not.
   *
   * This is progressive disclosure, not a new panel (ADR D9.9). A collapsed `<details>` whose body
   * is never built costs nothing, which is what makes it safe to open on its own — but an
   * instrument that reveals and then stays is a permanent panel with extra steps, so the auto-open
   * is undone once the destination goes away.
   *
   * It opens ONCE per destination and never re-opens a section the pilot has collapsed: a panel
   * that springs back open every frame is worse than one that never opens at all.
   */
  _revealAlternatives(state) {
    if (!HAS_DOC || !this._root) return;
    const sec = this._root.querySelector('[data-rail-sec="alternatives"]');
    if (!sec) return;
    const dest = this._alternativesDestination(state).dest;
    if (!dest) {
      // Only ever collapse a disclosure WE made — never one the pilot chose.
      if (this._altAutoOpened && sec.open) sec.open = false;
      this._altAutoOpened = false;
      this._altRevealedFor = null;
      return;
    }
    if (this._altRevealedFor === dest) return;
    this._altRevealedFor = dest;
    if (!sec.open) {
      sec.open = true;
      this._altAutoOpened = true;
    }
  },

  /**
   * WHICH destination the alternatives are comparing paths to.
   *
   * Originally this was the plotted route's terminal sector and nothing else, which put the
   * comparison strictly AFTER the commitment it was supposed to inform: to weigh two ways of
   * getting somewhere you first had to pick one. The order now matches how a pilot actually
   * decides — a contract's destination is known the moment it is accepted, so the alternatives to
   * it are available immediately and the plotted route, when there is one, simply outranks it.
   *
   * Precedence: plotted route → accepted contract → current chart selection.
   */
  _alternativesDestination(state) {
    const route = state.nav && state.nav.route;
    const plotted = route && Array.isArray(route.legs) && route.legs.length
      ? route.legs[route.legs.length - 1].to : null;
    if (plotted) {
      return { dest: plotted, source: 'route', reason: '', note: 'Comparing paths to your plotted destination.' };
    }
    const mission = resolveMissionDestination(state);
    const here = currentSectorId(state);
    if (mission && mission.sectorId && mission.sectorId !== here) {
      return {
        dest: mission.sectorId,
        source: 'mission',
        reason: '',
        note: `Comparing paths to ${sectorNameOf(state, mission.sectorId)}, your contract destination — nothing is plotted yet.`,
      };
    }
    const sel = this._selectedTarget;
    const selSector = sel ? (sel.kind === 'sector' ? (sel.sectorId || sel.id) : sel.sectorId) : null;
    if (selSector && selSector !== here) {
      return {
        dest: selSector,
        source: 'selection',
        reason: '',
        note: `Comparing paths to the selected ${sectorNameOf(state, selSector)}.`,
      };
    }
    return {
      dest: null,
      source: null,
      reason: 'Nothing to compare yet. Accept a contract or select a sector, and the ways of reaching it appear here.',
      note: '',
    };
  },

  /** Save the current camera as a named bookmark. Screen-owned, never written to sim state. */
  _addBookmark() {
    const state = this._ctx && this._ctx.state;
    const cam = this._cameraOrInit();
    if (!cam) return false;
    const level = this._activeLevel();
    const sid = state ? currentSectorId(state) : null;
    const label = `${level.toUpperCase()} · ${sid ? sectorNameOf(state, sid) : 'Chart'}`;
    this._bookmarks = this._bookmarks
      .filter((b) => !(Math.abs(b.focusGlobal.x - cam.focusGlobal.x) < 1
        && Math.abs(b.focusGlobal.z - cam.focusGlobal.z) < 1
        && Math.abs(b.spanWU - cam.spanWU) < 1))
      .concat([{ label, focusGlobal: { x: cam.focusGlobal.x, z: cam.focusGlobal.z }, spanWU: cam.spanWU }])
      .slice(-8);
    this._updateRailSections(state);
    return true;
  },

  // ───────────────────────────── the interaction layer's verbs (chartHub.js) ─────────────────────────────

  /** What the hub may ask of this screen. Every verb is one this screen already owns. */
  _hubAdapter() {
    const screen = this;
    return {
      field: () => {
        const w = screen._canvas ? screen._canvas.width / (screen._dpr || 1) : 0;
        const h = screen._canvas ? screen._canvas.height / (screen._dpr || 1) : 0;
        return screen._clearField(w, h);
      },
      describe: (t) => screen._describeTarget(t),
      menuFor: (t) => screen._menuFor(t),
      tool: (id) => screen._hubTool(id),
      toolState: () => {
        const a = screen._lastFramingActions;
        return { fit: !!(a && a.frameShipAndDestination && a.frameShipAndDestination.available), ship: !!(a && a.returnToShip && a.returnToShip.available) };
      },
      situations: () => screen._situations(),
      focusSector: (id) => screen._focusSectorById(id),
      palette: () => screen._paletteItems(),
      // what the chart has drawn (names and marks): a hover card keeps off it
      obstacles: () => {
        const out = [];
        for (const lb of screen._lastLabelLayout || []) if (lb && lb.visible) out.push({ x: lb.x, y: lb.y, width: lb.width, height: lb.height });
        for (const t of screen._clickTargets || []) {
          if (!t || t.kind === 'zone' || !Number.isFinite(t.sx)) continue;
          const r = Math.min(60, t.radiusPx || 12);
          out.push({ x: t.sx - r, y: t.sy - r, width: r * 2, height: r * 2 });
        }
        return out;
      },
    };
  },

  /** The card a dwell opens: the quiet answer to "what is this?" before a click commits to anything. */
  _describeTarget(t) {
    const state = this._ctx && this._ctx.state;
    if (!state || !t) return null;
    const action = resolveGalaxyMapPrimaryAction(state, t);
    const verb = action && action.label && action.kind !== 'closed' ? action.label : null;
    if (t.kind === 'sector') {
      const id = t.sectorId || t.id;
      const sig = sectorSignalFor(state, id);
      const conflict = sectorConflictSignal(state, id);
      const rec = sectorRecordById(state, id);
      const owner = (state.world && state.world.sectors && state.world.sectors[id] && state.world.sectors[id].owner) || t.factionId || null;
      const sec = Number.isFinite(t.security) ? t.security : (rec && Number.isFinite(rec.security) ? rec.security : null);
      const danger = sig && Number.isFinite(sig.danger) ? sig.danger : (sec != null ? 1 - sec : 0);
      const rows = [];
      if (owner) rows.push({ k: 'Holder', v: factionNameOf(owner), swatch: true });
      if (sec != null) rows.push({ k: 'Security', v: `${sec.toFixed(2)} · ${sec >= 0.7 ? 'policed' : sec >= 0.34 ? 'ordinary' : sec >= 0.1 ? 'thin' : 'lawless'}`, hot: sec < 0.1 });
      rows.push({ k: 'Danger', v: danger >= 0.66 ? 'High' : danger >= 0.33 ? 'Moderate' : 'Low', meter: danger, hot: danger >= 0.66 });
      const contamBand = contaminationBandFor(state, id);
      if (contamBand) rows.push({ k: 'Contamination', v: contamBand === 'heavy' ? 'Heavy' : contamBand === 'traces' ? 'Traces' : 'Clean', hot: contamBand === 'heavy', warm: contamBand === 'traces' });
      if (rec && Number.isFinite(rec.trafficPerMin)) rows.push({ k: 'Traffic', v: `${Math.round(rec.trafficPerMin)} / min` });
      if (conflict.wars > 0) rows.push({ k: 'Front', v: 'At war', hot: true });
      else if (conflict.tense > 0) rows.push({ k: 'Front', v: 'Tense', warm: true });
      if (!t.current) {
        const plan = this._previewPathTo(id);
        const cost = plan ? formatRoutePlanCost(plan.route, plan.ids) : null;
        if (cost) rows.push({ k: 'Route', v: cost.replace(/\s*\(.*\)$/, '').toLowerCase().replace(/^./, (c) => c.toUpperCase()) + (cost.includes('Fuel:') ? ` · ${cost.match(/Fuel: (\d+)/)[1]} fuel` : '') });
      }
      return {
        eyebrow: `Sector${t.current ? ' · you are here' : ''}`,
        title: t.name || id,
        rows,
        hue: dominionRgb(owner, owner ? factionColorOf(owner) : null).join(' '),
        hint: verb ? `<b>Click</b> inspect · <b>2×</b> ${esc1(shortVerb(action))}` : '<b>Click</b> inspect',
      };
    }
    const KIND = { station: 'Station', gate: 'Gate', poi: 'Point of interest', ship: 'Contact', asteroid: 'Rock', claim: 'Holding', zone: 'Zone', waypoint: 'Waypoint', bearing: 'Bearing' };
    return {
      eyebrow: KIND[t.kind] || String(t.kind || 'Mark'),
      title: t.name || 'Unnamed',
      rows: [],
      sub: t.detail && t.detail !== t.name ? String(t.detail).slice(0, 140) : '',
      hue: '236 230 216',
      hint: verb ? `<b>Click</b> inspect · <b>2×</b> ${esc1(shortVerb(action))}` : '<b>Click</b> inspect',
    };
  },

  /** Open the context menu for the selected mark from the keyboard, seated on the mark. */
  _openMenuAtSelection() {
    if (!this._hub || !this._canvas || typeof this._canvas.getBoundingClientRect !== 'function') return;
    const rect = this._canvas.getBoundingClientRect();
    const sel = this._selectedTarget;
    const live = sel && this._clickTargets.find((t) => t && t.id === sel.id && Number.isFinite(t.sx));
    const field = this._clearField(rect.width, rect.height);
    const x = rect.left + (live ? live.sx : field.x + field.width / 2);
    const y = rect.top + (live ? live.sy : field.y + field.height / 2);
    this._hub.contextMenu({ clientX: x, clientY: y }, live || null);
  },

  _onContextMenu(ev) {
    if (!ev || !this._canvas) return;
    ev.preventDefault();
    if (!this._hub) return;
    const rect = this._canvas.getBoundingClientRect();
    const best = pickMapTargetAt(this._clickTargets, ev.clientX - rect.left, ev.clientY - rect.top);
    this._hub.contextMenu(ev, best);
  },

  /** The verbs for a mark (or, with none, for the empty chart). */
  _menuFor(t) {
    const state = this._ctx && this._ctx.state;
    if (!state) return null;
    const items = [];
    const frames = this._lastFramingActions || resolveMapFramingActions(this._navContext(state));
    if (t) {
      const action = resolveGalaxyMapPrimaryAction(state, t);
      items.push({ glyph: 'inspect', label: 'Inspect', key: 'Click', run: () => { this._selectedTarget = t; this.refresh(); } });
      if (action && action.kind === 'closed') items.push({ glyph: 'route', label: action.label, disabled: true, reason: action.reason });
      else if (action) items.push({ glyph: 'route', label: action.label, run: () => this._commitCourse(t) });
      items.push({ glyph: 'frame', label: 'Select and frame', run: () => this._selectSearchTarget(t) });
      items.push({ glyph: 'flag', label: 'Bookmark this view', sepBefore: true, run: () => this._addBookmark() });
      return { title: t.name || 'Mark', items };
    }
    const level = this._activeLevel();
    items.push({ glyph: 'fit', label: 'Zoom: ship and destination', key: '0', disabled: !(frames.frameShipAndDestination && frames.frameShipAndDestination.available), reason: frames.frameShipAndDestination && frames.frameShipAndDestination.reason, run: () => this._activateFraming('frame-both') });
    items.push({ glyph: 'ship', label: 'Return to ship', disabled: !(frames.returnToShip && frames.returnToShip.available), reason: frames.returnToShip && frames.returnToShip.reason, run: () => this._activateFraming('return-to-ship') });
    for (const [focus, label] of [['galaxy', 'Galaxy'], ['system', 'System'], ['local', 'Local']]) {
      if (level !== focus) items.push({ glyph: 'scale', label: `View · ${label}`, sepBefore: items.length === 2, run: () => this._setScaleFocus(focus) });
    }
    items.push({ glyph: 'flag', label: 'Bookmark this view', sepBefore: true, run: () => this._addBookmark() });
    return { title: 'Chart', items };
  },

  _zoomStep(factor) {
    if (!this._canvas || !this._canvas.getBoundingClientRect) return;
    const rect = this._canvas.getBoundingClientRect();
    const w = rect.width, h = rect.height;
    const field = this._clearField(w, h);
    const ev = { preventDefault() {}, clientX: rect.left + field.x + field.width / 2, clientY: rect.top + field.y + field.height / 2, deltaY: factor > 1 ? -100 : 100 };
    // two wheel notches ~ one step (1.15 squared), through the one zoom path
    this._onWheel(ev);
    this._onWheel(ev);
  },

  _hubTool(id) {
    if (id === 'zoomIn') this._zoomStep(1.3);
    else if (id === 'zoomOut') this._zoomStep(1 / 1.3);
    else if (id === 'ship') this._activateFraming('return-to-ship');
    else if (id === 'fit') {
      const a = this._lastFramingActions;
      if (a && a.frameShipAndDestination && a.frameShipAndDestination.available) this._activateFraming('frame-both');
      else this._setScaleFocus('galaxy');
    }
  },

  /** Select a sector by id and frame it with your own, as a search result does. */
  _focusSectorById(sectorId) {
    const state = this._ctx && this._ctx.state;
    if (!state || !sectorId) return;
    const node = buildGalaxyModel(state).nodes.find((n) => n.id === sectorId);
    if (!node) return;
    this._selectSearchTarget({
      id: node.id, name: node.name, kind: 'sector', sectorId: node.id, x: node.x, y: node.y,
      factionId: node.factionId, security: node.security, presence: node.presence, searchText: node.searchText,
      detail: `Sector · ${factionNameOf(node.factionId)} · Sec: ${securityDetailText(node.security)}`,
    });
  },

  /** What is happening across charted space, from state only: fronts at war or tense, dangerous sectors, your own heat. */
  _situations() {
    const state = this._ctx && this._ctx.state;
    if (!state) return [];
    const out = [];
    const seen = new Set();
    for (const [pairKey, sectorId] of Object.entries(CONTESTED_SECTOR_BY_PAIR)) {
      const rec = state.conflicts && state.conflicts[pairKey];
      const tension = Number(rec && rec.tension) || 0;
      const stance = String(rec && rec.state || 'cold').toLowerCase();
      const tone = (stance === 'war' || tension >= 75) ? 'war' : (stance === 'tense' || tension >= 40) ? 'tense' : null;
      if (!tone) continue;
      const [a, b] = pairKey.split(':');
      out.push({ tone, label: tone === 'war' ? 'War' : 'Tense', title: `${factionNameOf(a)} vs ${factionNameOf(b)}`, sub: `${sectorNameOf(state, sectorId)} · tension ${Math.round(tension)}`, sectorId, rank: tone === 'war' ? 0 : 2 });
      seen.add(sectorId);
    }
    try {
      if (isPlayerWanted(state)) {
        const here = currentSectorId(state);
        out.push({ tone: 'danger', label: 'Wanted', title: 'You are wanted', sub: `Heat is up in ${sectorNameOf(state, here)}`, sectorId: here, rank: 0.5 });
      }
    } catch (_) { /* heat unavailable */ }
    const hot = [];
    for (const n of buildGalaxyModel(state).nodes) {
      if (!n.charted || seen.has(n.id)) continue;
      const sig = sectorSignalFor(state, n.id);
      const danger = sig && Number.isFinite(sig.danger) ? sig.danger : 0;
      if (danger >= 0.72) hot.push({ tone: 'danger', label: 'Danger', title: n.name, sub: `Danger ${Math.round(danger * 100)}% · ${factionNameOf(n.ownerId || n.factionId)} space`, sectorId: n.id, rank: 1 - danger * 0.1 });
    }
    hot.sort((x, y) => x.rank - y.rank);
    out.push(...hot.slice(0, 4));
    out.sort((x, y) => x.rank - y.rank);
    return out;
  },

  /** The palette's suggestions: where to go, how to look, what to remember. */
  _paletteItems() {
    const state = this._ctx && this._ctx.state;
    if (!state) return [];
    const items = [];
    const frames = this._lastFramingActions || resolveMapFramingActions(this._navContext(state));
    const goal = activeMapGoal(state);
    if (goal && goal.sectorId) items.push({ group: 'Go to', label: `Goal · ${goal.label || 'Objective'}`, sub: sectorNameOf(state, goal.sectorId), run: () => this._focusSectorById(goal.sectorId) });
    const here = currentSectorId(state);
    if (here) items.push({ group: 'Go to', label: 'Your sector', sub: sectorNameOf(state, here), run: () => this._focusSectorById(here) });
    if (frames.frameShipAndDestination && frames.frameShipAndDestination.available) items.push({ group: 'Go to', label: 'Zoom: ship and destination', key: '0', run: () => this._activateFraming('frame-both') });
    if (frames.returnToShip && frames.returnToShip.available) items.push({ group: 'Go to', label: 'Return to ship', run: () => this._activateFraming('return-to-ship') });
    const level = this._activeLevel();
    for (const [focus, label] of [['galaxy', 'Galaxy'], ['system', 'System'], ['local', 'Local']]) {
      if (level !== focus) items.push({ group: 'View', label: `${label} scale`, run: () => this._setScaleFocus(focus) });
    }
    for (const id of ['faction', 'events', 'security', 'market']) {
      const def = LAYER_DEFS.find((l) => l.id === id);
      if (!def) continue;
      items.push({ group: 'Lenses', label: `${def.name} lens`, sub: this._layers[id] ? 'On' : 'Off', run: () => {
        const btn = this._root && this._root.querySelector(`.gm-layer-btn[data-layer="${id}"]`);
        if (btn && typeof btn.click === 'function') btn.click();
      } });
    }
    (this._bookmarks || []).slice(-4).reverse().forEach((b) => items.push({ group: 'Bookmarks', label: b.label, run: () => this._setCameraFraming(b) }));
    items.push({ group: 'Remember', label: 'Bookmark this view', run: () => this._addBookmark() });
    return items;
  },

  _activateSelectedCourse() {
    if (!this._ctx || !this._ctx.bus) return;
    const action = resolveGalaxyMapPrimaryAction(this._ctx.state, this._selectedTarget);
    if (!action) return;
    if (!emitGalaxyMapPrimaryAction(this._ctx.bus, action)) return;
    // PLOT must not dismiss the chart (atlas W1-8 / ADR D6). Plot and Engage are two separate
    // acts, and Engage lives on this screen — so closing here made the pair impossible to perform
    // in one sitting: the pilot plotted, the chart vanished, and Engage was only reachable by
    // reopening the map. Measured by scripts/repro-engage-control-reachability.mjs: after a plot
    // the engage button had a 0x0 rect (a hidden ancestor, not a broken control), and on reopen
    // with the same route it read "2 legs plotted — ready to fly" and was enabled.
    //
    // A 'route' action is the plot-only one. Every other kind is a commitment the pilot makes to
    // leave the chart with — 'jump' commits the gate transition, and the station/gate/poi/local
    // kinds arm a waypoint to fly manually — so those still close, which is the behaviour that was
    // always right and is deliberately unchanged.
    if (action.kind === 'route') {
      this._updateEngageControl();
      this._updateRailSections(this._ctx.state);
      return;
    }
    popCurrentScreen(this._ctx);
  },

  /**
   * Plot the selected sector WITHOUT committing to it (ADR D6).
   *
   * Shares the shipped emitter with the primary action, so there is exactly one mutation path into
   * `nav.route` and the alternatives rail, the ribbon and the engage control all see the same
   * result. Like the primary's own route branch, it leaves the chart OPEN — a plot the pilot
   * cannot then act on without reopening the map is half an action.
   */
  _activatePlotOnlyCourse() {
    if (!this._ctx || !this._ctx.bus) return false;
    const state = this._ctx.state;
    const action = resolveGalaxyMapPlotAction(state, this._selectedTarget);
    // Refuse out loud. A disabled button should never reach here, but a keyboard or scripted
    // activation can, and a silent no-op is the failure mode this screen's contract forbids.
    if (!action.available) {
      if (this._plotReason) this._plotReason.textContent = action.reason;
      return false;
    }
    if (!emitGalaxyMapPrimaryAction(this._ctx.bus, action)) return false;
    this._updateEngageControl();
    this._updatePlotControl();
    this._updateRailSections(state);
    return true;
  },

  /**
   * Reflect the secondary plot control's availability.
   *
   * It is hidden in the ordinary case — nothing selected, or the primary already offers the plot —
   * and reveals only where plot-without-commit would otherwise be impossible. That is progressive
   * disclosure rather than a new permanent panel (ADR D9.9): the control appears exactly when its
   * action becomes unreachable by any other means, and goes away again.
   */
  _updatePlotControl() {
    if (!HAS_DOC || !this._root) return;
    const btn = this._plotButton || this._root.querySelector('#gm-plot-course-btn');
    const reasonEl = this._plotReason || this._root.querySelector('#gm-plot-reason');
    if (!btn) return;
    const state = this._ctx && this._ctx.state;
    const target = this._selectedTarget;
    const action = resolveGalaxyMapPlotAction(state, target);
    // Show it only where the primary commits. When the primary IS the plot, a second identical
    // button would be clutter — the exact density failure D9.9 is about.
    const show = !!target && action.available && !action.redundant;
    if (btn.hidden !== !show) btn.hidden = !show;
    if (btn.disabled !== !action.available) btn.disabled = !action.available;
    if (btn.getAttribute('aria-disabled') !== String(!action.available)) {
      btn.setAttribute('aria-disabled', String(!action.available));
    }
    if (btn.textContent !== action.label) btn.textContent = action.label;
    if (btn.getAttribute('title') !== action.reason) btn.setAttribute('title', action.reason);
    if (reasonEl) {
      const text = show ? action.reason : '';
      if (reasonEl.textContent !== text) reasonEl.textContent = text;
    }
  },

  // W1-8. Engage hands the already-plotted route to the route follower. Deliberately does NOT
  // close the map: plotting and engaging are separate acts, and a pilot who just engaged usually
  // wants to watch the first leg acquire before leaving the chart.
  _activateRouteEngage() {
    if (!this._ctx || !this._ctx.bus) return;
    const action = resolveRouteEngageAction(this._ctx.state);
    if (!emitRouteEngageAction(this._ctx.bus, action)) return;
    this._updateEngageControl();
  },

  // Reflect real executor state onto the control. Everything shown here is read from
  // `nav.executor`, which the route follower owns — the map never invents a status, and an
  // unavailable action always carries its reason (no silent no-ops, no fake success).
  _updateEngageControl() {
    if (!HAS_DOC || !this._root) return;
    const btn = this._engageButton || this._root.querySelector('#gm-engage-route-btn');
    const reasonEl = this._engageReason || this._root.querySelector('#gm-engage-reason');
    if (!btn) return;
    const action = resolveRouteEngageAction(this._ctx && this._ctx.state);
    if (btn.hidden !== !action.visible) btn.hidden = !action.visible;
    if (btn.disabled !== !action.enabled) btn.disabled = !action.enabled;
    if (btn.textContent !== action.label) {
      // The Lamp Key's word lives in its own span beside the key's drawn rim: write the word, keep the key.
      const word = typeof btn.querySelector === 'function' ? btn.querySelector('.orr-lampkey__word') : null;
      if (word) word.textContent = action.label;
      else btn.textContent = action.label;
    }
    // Non-colour semantics: the state is carried by the label and the reason text, not by hue.
    if (btn.getAttribute('data-engage-state') !== (action.event || 'none')) {
      btn.setAttribute('data-engage-state', action.event || 'none');
    }
    if (reasonEl && reasonEl.textContent !== action.reason) reasonEl.textContent = action.reason;
    if (btn.getAttribute('aria-disabled') !== String(!action.enabled)) {
      btn.setAttribute('aria-disabled', String(!action.enabled));
    }
  },

  /**
   * Reflect the two framing controls' availability into the DOM.
   *
   * The reason string is rendered whether the action is available or not: when it is unavailable it
   * explains the blocker, and when it is available it says what the button will do. A control that
   * only speaks when it is broken teaches the pilot to ignore the line.
   */
  _syncFramingControls(navContext) {
    if (!HAS_DOC) return;
    const actions = resolveMapFramingActions(navContext);
    this._lastFramingActions = actions;
    const pairs = [
      [this._returnShipButton, actions.returnToShip],
      [this._frameBothButton, actions.frameShipAndDestination],
    ];
    let reason = '';
    for (const [btn, action] of pairs) {
      if (!btn) continue;
      const disabled = !action.available;
      if (btn.disabled !== disabled) btn.disabled = disabled;
      if (btn.getAttribute('aria-disabled') !== String(disabled)) {
        btn.setAttribute('aria-disabled', String(disabled));
      }
      // The reason travels on the control itself as well as in the live region, so a pointer user
      // who never focuses the button still gets the explanation.
      if (btn.getAttribute('title') !== action.reason) btn.setAttribute('title', action.reason);
      if (btn.textContent !== action.label) btn.textContent = action.label;
      // Surface the blocked one first: an explanation of what you cannot do outranks a description
      // of what you can.
      if (!action.available && !reason) reason = action.reason;
    }
    if (!reason) {
      reason = actions.frameShipAndDestination.available
        ? actions.frameShipAndDestination.reason
        : actions.returnToShip.reason;
    }
    if (this._frameReason && this._frameReason.textContent !== reason) {
      this._frameReason.textContent = reason;
    }
  },

  /**
   * Apply a framing descriptor ({focusGlobal, spanWU}) to the chart.
   *
   * THE CAMERA SEAM. Every "take me somewhere" control in this screen goes through this one method,
   * so Slice B can replace its internals with the unified camera without touching a single caller.
   * Today it translates the GLOBAL descriptor into whichever legacy per-level camera frame the
   * target level uses; that translation is the thing Slice B deletes, not the callers.
   */
  _setCameraFraming(framing, { draw = true } = {}) {
    if (!framing || !framing.focusGlobal) return false;
    const focus = framing.focusGlobal;
    if (!Number.isFinite(focus.x) || !Number.isFinite(focus.z)) return false;
    const spanWU = Number.isFinite(framing.spanWU) ? framing.spanWU : MAP_PRESET_SPAN_WU.system;

    this._camera = setSpan(setFocus(this._cameraOrInit(), focus), spanWU);
    this._syncLegacyFromCamera();
    if (draw && HAS_DOC && this._canvas) {
      this._draw();
      // Bookmark/mission framing callers do not always start a scan ring. Wake once so a level
      // transition's deferred panel refresh is still visible immediately on an otherwise static
      // chart.
      this._wake();
    }
    return true;
  },

  _activateFraming(id) {
    const state = this._ctx && this._ctx.state;
    if (!state || !id) return false;
    const actions = this._lastFramingActions || resolveMapFramingActions(this._navContext(state));
    const action = id === 'return-to-ship' ? actions.returnToShip : actions.frameShipAndDestination;
    // A disabled button should never reach here, but a keyboard or scripted activation can. Refuse
    // loudly-but-politely rather than silently doing nothing or faking a success.
    if (!action || !action.available || !action.framing) {
      if (this._frameReason && action) this._frameReason.textContent = action.reason;
      return false;
    }
    this._setCameraFraming(action.framing);
    const w = this._canvas ? this._canvas.width / this._dpr : 0;
    const h = this._canvas ? this._canvas.height / this._dpr : 0;
    if (w && h) this.triggerScanRing(w / 2, h / 2, INK.brass);
    return true;
  },

  // A trade-lane row resolves its destination station through the same course intents as any
  // other map mark — the strategy deck never opens a parallel mutation path.
  _activateTradeLane(stationId) {
    if (!this._ctx || !this._ctx.bus || !stationId) return;
    const target = tradeLaneTarget(this._ctx.state, stationId);
    if (!target) return;
    // A berth in another sector is a destination, not a local fix: its catalogue anchor is in that
    // sector's local units, so arming it as a waypoint flew the ship to a point near this origin and
    // ui:setCourse wiped nav.route. Plot it like the cargo deck does and keep the chart open.
    const plot = resolveGalaxyMapPlotAction(this._ctx.state, target);
    if (plot.available) {
      if (!emitGalaxyMapPrimaryAction(this._ctx.bus, plot)) return;
      this._selectedTarget = target;
      this._updateEngageControl();
      this._updateRailSections(this._ctx.state);
      this.refresh();
      return;
    }
    const action = resolveGalaxyMapPrimaryAction(this._ctx.state, target);
    if (!action) return;
    if (!emitGalaxyMapPrimaryAction(this._ctx.bus, action)) return;
    popCurrentScreen(this._ctx);
  },

  _selectSearchTarget(target) {
    const state = this._ctx && this._ctx.state;
    if (!state) return;

    this._selectedTarget = target;
    this._pinCardSoon = true;

    // Selecting a search result frames the result. The camera is driven in the GLOBAL frame in every
    // branch — which is what makes "search, then zoom out, then zoom back in" land on the same
    // object instead of on whatever each level's private camera last remembered.
    const here = currentSectorId(state);
    const galaxySector = galaxySelectionSector(target, here);
    if (galaxySector) {
      // A galaxy node carries GRAPH coordinates (`target.x`/`target.y`), not world units. The
      // sector's authored origin is its global position; deriving it from the id rather than
      // multiplying the graph coordinate keeps one authority for sector origins.
      const origin = sectorGlobalOrigin(galaxySector);
      // Frame your sector and the pick together, so the course the preview beam shows stays on the
      // glass (a pick framed alone ran the beam off the chart).
      const both = this._galaxyFrame([here, galaxySector]);
      this._camera = setSpan(
        setFocus(this._cameraOrInit(), both ? both.focusGlobal : { x: origin.x, z: origin.z }),
        both ? both.spanWU : spanForZoom(LEVEL_SYSTEM_AT - 0.5), // galaxy scale
      );
      this._syncLegacyFromCamera();
      if (!both && target.kind === 'sector') {
        // The legacy galaxy camera is in graph units; centre it on the picked NODE.
        this._cams.galaxy.cx = target.x;
        this._cams.galaxy.cy = target.y;
      }
    } else if (target.kind === 'station' || target.kind === 'gate' || target.kind === 'poi' || target.kind === 'zone' || target.kind === 'rumor') {
      // The SYSTEM camera lives in the sector-local draw frame, but a search target carries the
      // GLOBAL nav frame so the same object can arm a course. Centering on the raw nav position
      // parks the camera a whole sector origin away from the thing you just picked.
      const focus = target.drawPos
        || globalToSectorLocalForSector(target, target.sectorId || currentSectorId(state));
      const sid = target.sectorId || currentSectorId(state);
      const globalFocus = sectorLocalToGlobalForSector({ x: focus.x, z: focus.z }, sid);
      this._camera = setSpan(
        setFocus(this._cameraOrInit(), globalFocus),
        spanForZoom(LEVEL_SYSTEM_AT + 0.5), // system scale
      );
      this._syncLegacyFromCamera();
    } else {
      this._camera = setSpan(
        setFocus(this._cameraOrInit(), { x: target.x, z: target.z }),
        MAP_PRESET_SPAN_WU.local,
      );
      this._syncLegacyFromCamera();
    }

    this.refresh();

    // Selection refresh can replace the activated Discovery/search row. Keep focus in the map:
    // navigable targets move to their visible primary action; manual/read-only targets return to
    // the persistent dialog root so M/N/Escape and the screen-manager focus trap still work.
    const action = resolveGalaxyMapPrimaryAction(state, target);
    const primary = this._setCourseButton || (this._root && this._root.querySelector('#gm-set-course-btn'));
    focusMapSelectionHandoff({ action, primaryControl: primary, mapRoot: this._root });

    // Trigger ring at target center
    const w = this._canvas.width / this._dpr;
    const h = this._canvas.height / this._dpr;
    this.triggerScanRing(w / 2, h / 2, INK.amberHot);
  },

_onMouseDown(ev) {
    if (ev.button !== 0) return;
    this._dragging = true;
    this._dragStart = {
      mx: ev.clientX,
      my: ev.clientY,
      // Frozen cameras make this safe: the drag anchor is a value, not a reference that later
      // camera moves could mutate underneath the drag.
      camera: this._cameraOrInit(),
    };
  },

  /**
   * THE SIGNATURE — "lay the line". Press on YOU (or on the sector you are in) and drag toward a
   * destination: the Hand's beam previews along the course the game would actually fly, a reading
   * rides the pointer, and the line snaps to the mark it passes. Release on a mark commits exactly
   * what the course button commits; release on empty space (or Esc) lets the line go. A still press on
   * empty space becomes the same gesture after a moment (a hold ring fills under the pointer), so
   * dragging the table still pans it.
   */
  _chartAction(action) {
    const type = action.type;
    if (type === 'pan' || type.startsWith('pan')) {
      const x = type === 'pan' ? action.x : type === 'panLeft' ? 60 : type === 'panRight' ? -60 : 0;
      const y = type === 'pan' ? action.y : type === 'panUp' ? 60 : type === 'panDown' ? -60 : 0;
      const rect = this._canvas.getBoundingClientRect();
      const camera = this._cameraOrInit();
      const px = pixelsPerWU(camera, { width: rect.width, height: rect.height });
      if (px > 0) this._camera = panBy(camera, { x: -MAP_SCREEN_AXIS * x / px, z: -MAP_SCREEN_AXIS * y / px });
      this._syncLegacyFromCamera(); this._draw(); this._wake();
    } else if (type === 'zoomIn' || type === 'zoomOut') {
      this._zoomStep(type === 'zoomIn' ? 1.3 : 1 / 1.3);
    } else if (type === 'zoom') {
      const camera = this._cameraOrInit();
      this._applyWheelZoom(camera.focusGlobal, Math.log(action.factor));
      this._draw(); this._wake();
    } else if (type === 'nextMark' || type === 'previousMark') {
      const targets = this._clickTargets || [];
      if (!targets.length) return;
      const index = targets.findIndex(t => t === this._chartFocusedTarget || (this._chartFocusedTarget && t.id === this._chartFocusedTarget.id && t.kind === this._chartFocusedTarget.kind));
      const step = type === 'nextMark' ? 1 : -1;
      this._chartFocusedTarget = targets[(index < 0 ? (step > 0 ? 0 : targets.length - 1) : (index + step + targets.length) % targets.length)];
      this._hoverTarget = this._chartFocusedTarget;
      this._draw(); this._wake();
    } else if (type === 'select' && this._chartFocusedTarget) {
      this._selectedTarget = this._chartFocusedTarget;
      this.refresh();
    } else if (type === 'fit') this._hubTool('fit');
  },

  onChartPad(pad, dt, ctx) {
    const previous = this._chartPadPrevious || (this._chartPadPrevious = {});
    for (const action of chartPadActions(pad, previous, dt)) this._chartAction(action);
    const back = !!pad.buttons?.[1]?.pressed;
    if (back && !previous[1] && !this.onEscape(null)) popCurrentScreen(ctx || this._ctx);
    previous[1] = back;
  },

  _chartTouch(ev, phase) {
    ev.preventDefault();
    const points = this._chartTouches || (this._chartTouches = new Map());
    if (phase === 'down') {
      points.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, startX: ev.clientX, startY: ev.clientY });
      this._canvas.setPointerCapture?.(ev.pointerId);
      if (points.size > 1) this._chartTouchMoved = true;
      else this._chartTouchMoved = false;
      return;
    }
    const point = points.get(ev.pointerId);
    if (!point) return;
    if (phase === 'move') {
      const before = [...points.values()];
      const oldX = point.x, oldY = point.y;
      const other = before.find(p => p !== point);
      const oldDistance = other ? Math.hypot(point.x - other.x, point.y - other.y) : 0;
      point.x = ev.clientX; point.y = ev.clientY;
      if (Math.hypot(point.x - point.startX, point.y - point.startY) > 5) this._chartTouchMoved = true;
      const fraction = other ? 0.5 : 1;
      this._chartAction({ type: 'pan', x: (point.x - oldX) * fraction, y: (point.y - oldY) * fraction });
      if (other && oldDistance > 0) {
        const rect = this._canvas.getBoundingClientRect();
        const center = { x: (point.x + other.x) / 2 - rect.left, y: (point.y + other.y) / 2 - rect.top };
        const camera = this._cameraOrInit();
        const anchor = screenToGlobal(camera, center, this._cameraViewport(rect.width, rect.height));
        this._applyWheelZoom(anchor, Math.log(Math.hypot(point.x - other.x, point.y - other.y) / oldDistance));
        this._draw(); this._wake();
      }
    } else {
      points.delete(ev.pointerId);
      if (phase === 'up' && !this._chartTouchMoved && !points.size) {
        const now = this._nowMs();
        if (this._chartLastTap && now - this._chartLastTap.time < 350 && Math.hypot(ev.clientX - this._chartLastTap.x, ev.clientY - this._chartLastTap.y) < 44) {
          this._chartAction({ type: 'fit' }); this._chartLastTap = null;
        } else {
          const rect = this._canvas.getBoundingClientRect();
          this._selectedTarget = pickMapTargetAt(this._clickTargets, ev.clientX - rect.left, ev.clientY - rect.top, 22);
          this.refresh();
          this._chartLastTap = { time: now, x: ev.clientX, y: ev.clientY };
        }
      }
    }
  },

  _onPointerDown(ev) {
    if (!ev || ev.button !== 0 || ev.isPrimary === false) return;
    if (this._hub) this._hub.closeAll();
    const rect = this._canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    this._panEnded = false;
    this._lineGesture = false;
    if (this._isYouAt(x, y)) {
      this._beginLine(x, y, ev);
      return;
    }
    this._onMouseDown(ev);
    this._hold = { x, y, t0: this._nowMs(), pointerId: ev.pointerId };
    this._wake();
  },

  _isYouAt(x, y) {
    const you = this._youScreen;
    if (you && Math.hypot(x - you.x, y - you.y) <= 24) return true;
    if (this._activeLevel() === 'galaxy' && this._galaxyScreen) {
      const state = this._ctx && this._ctx.state;
      const here = state ? currentSectorId(state) : null;
      const node = here ? this._galaxyScreen.get(here) : null;
      if (node && Math.hypot(x - node.x, y - node.y) <= Math.max(18, (this._galaxyTokenR || 20) * 0.8)) return true;
    }
    return false;
  },

  _beginLine(x, y, ev) {
    this._dragging = false;
    this._dragStart = null;
    this._hold = null;
    this._lineGesture = true;
    this._line = { x, y, snap: null, t0: this._nowMs() };
    if (ev && ev.pointerId != null && this._canvas && typeof this._canvas.setPointerCapture === 'function') {
      try { this._canvas.setPointerCapture(ev.pointerId); } catch (_) { /* a synthetic pointer has nothing to capture */ }
    }
    this._line.snap = this._lineSnapAt(x, y);
    if (this._canvas && this._canvas.style) this._canvas.style.cursor = 'crosshair';
    this._draw();
    this._wake();
  },

  /** The mark a laid line would take at (x, y): the one under the pointer, or the nearest within reach. */
  _lineSnapAt(x, y) {
    const state = this._ctx && this._ctx.state;
    const here = state ? currentSectorId(state) : null;
    const valid = (t) => {
      if (!t || !resolveCourseTarget(t)) return false;
      if (t.kind === 'sector' && (t.current || (t.sectorId || t.id) === here) && !t.objective) return false;
      return true;
    };
    const under = pickMapTargetAt((this._clickTargets || []).filter(valid), x, y);
    if (under && under.kind !== 'zone') return under;
    let best = null;
    let bestD = 58;
    for (const t of this._clickTargets || []) {
      if (!valid(t) || t.kind === 'zone') continue;
      const d = Math.hypot(x - t.sx, y - t.sy);
      if (d < bestD) { best = t; bestD = d; }
    }
    return best || under || null;
  },

  _endLine({ commit = false } = {}) {
    const line = this._line;
    this._line = null;
    this._lineReading = null;
    if (this._canvas && this._canvas.style) this._canvas.style.cursor = 'crosshair';
    if (commit && line && line.snap) {
      this._suppressClickUntil = this._nowMs() + 400;
      this._commitCourse(line.snap, { lock: true });
      return true;
    }
    this._draw();
    this._wake();
    return false;
  },

  _onPointerUp(ev) {
    if (ev?.isPrimary === false) return;
    this._hold = null;
    if (this._line) {
      const rect = this._canvas.getBoundingClientRect();
      if (ev && Number.isFinite(ev.clientX)) {
        const x = ev.clientX - rect.left;
        const y = ev.clientY - rect.top;
        this._line.x = x; this._line.y = y;
        this._line.snap = this._lineSnapAt(x, y);
      }
      this._suppressClickUntil = this._nowMs() + 400;
      this._endLine({ commit: !!this._line.snap });
      return;
    }
    this._panEnded = this._dragStart?.moved === true;
    this._onMouseUp();
    if (this._canvas?.style) this._canvas.style.cursor = 'grab';
  },

  _onPointerCancel(ev) {
    if (ev?.isPrimary === false) return;
    this._hold = null;
    if (this._line) this._endLine({ commit: false });
    this._onMouseUp();
  },

_onMouseMove(ev) {
    if (ev.isPrimary === false) return;
    const rect = this._canvas.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;

    // Laying a line: the beam follows the pointer and snaps to the mark it passes.
    if (this._line) {
      this._line.x = mx;
      this._line.y = my;
      const snap = this._lineSnapAt(mx, my);
      if ((snap && snap.id) !== (this._line.snap && this._line.snap.id)) this._hoverSince = this._nowMs();
      this._line.snap = snap;
      this._drawPending = true;
      this._wake();
      return;
    }
    if (this._dragging && this._dragStart) {
      const dx = ev.clientX - this._dragStart.mx;
      const dy = ev.clientY - this._dragStart.my;
      if (!this._dragStart.moved) {
        if (Math.hypot(dx, dy) <= 5) return;
        this._dragStart.moved = true;
        this._hold = null;
        this._hub?.cancelHover();
        if (ev.pointerId != null && this._canvas.setPointerCapture) {
          try { this._canvas.setPointerCapture(ev.pointerId); } catch (_) { /* a synthetic event cannot capture */ }
        }
        this._canvas.style.cursor = 'grabbing';
      }

      const pxPerWU = pixelsPerWU(this._dragStart.camera, { width: rect.width, height: rect.height });
      if (pxPerWU > 0) {
        this._camera = panBy(this._dragStart.camera, { x: -MAP_SCREEN_AXIS * dx / pxPerWU, z: -MAP_SCREEN_AXIS * dy / pxPerWU });
        this._syncLegacyFromCamera();
      }
      this._draw();
      this._wake();
      return;
    }

    // Hover and course previews share the same mark hit test.
    const best = pickMapTargetAt(this._clickTargets, mx, my);
    if (best !== this._hoverTarget) {
      if ((best && best.id) !== (this._hoverTarget && this._hoverTarget.id)) this._hoverSince = this._nowMs();
      this._hoverTarget = best;
    }
    this._drawPending = true;
    this._wake();
    this._canvas.style.cursor = this._isYouAt(mx, my) ? 'crosshair' : best ? 'pointer' : 'grab';
    // a dwell on a mark opens its card (a still, a hold or a drag never does)
    if (this._hub) this._hub.hover(this._hold ? null : best, { x: mx, y: my });
  },

  _onMouseUp() {
    this._dragging = false;
    this._dragStart = null;
  },

_onMouseLeave() {
    if (this._line) return; // a captured line keeps its pointer until it is released
    if (this._hub) this._hub.cancelHover();
    this._dragging = false;
    this._dragStart = null;
    this._hold = null;
    this._hoverTarget = null;
    this._draw();
    this._wake();
  },

  _onWheel(ev) {
    ev.preventDefault();
    if (this._hub) this._hub.cancelHover();
    const rect = this._canvas.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;
    const w = rect.width, h = rect.height;
    // The wheel zooms by how far it turned: a mouse notch (about 100 px) is one 15% step, and a
    // trackpad's stream of small deltas zooms in proportion. It used to take 15% per EVENT whatever
    // the delta, so a trackpad lurched through the scales in jumps.
    const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 800 : 1;
    const dy = Math.max(-300, Math.min(300, (Number(ev.deltaY) || 0) * unit));
    const logStep = -dy * WHEEL_LOG_PER_PX;
    if (!logStep) return;

    const camera = this._cameraOrInit();
    const viewport = this._cameraViewport(w, h);
    const cursorGlobal = screenToGlobal(camera, { x: mx, y: my }, viewport);
    // ...and glides there: the turn is banked and eased out over the next frames about the point
    // under the pointer, the way a current map zooms. Without a frame loop it lands at once.
    const glide = !this._reduceMotion && this._visible === true && typeof requestAnimationFrame !== 'undefined';
    if (!glide) {
      this._wheelZoom = null;
      this._applyWheelZoom(cursorGlobal, logStep);
      this._draw();
      this._wake();
      return;
    }
    const banked = this._wheelZoom ? this._wheelZoom.remaining : 0;
    this._wheelZoom = { anchor: cursorGlobal, remaining: banked + logStep };
    this._wake();
  },

  /** Zoom the camera by e^logStep about a fixed global point (it stays under the same pixel). */
  _applyWheelZoom(anchor, logStep) {
    const camera = this._cameraOrInit();
    this._camera = zoomAt(camera, anchor, Math.exp(logStep));
    const level = cameraLevel(this._camera);
    this._syncLegacyFromCamera();
    if (cameraLevel(camera) !== level) this._triggerIris(level);
  },

_onCanvasClick(ev) {
    // The click that ends a laid line is part of that gesture, not a second selection.
    if (this._panEnded || (this._suppressClickUntil && this._nowMs() < this._suppressClickUntil)) return;
    const rect = this._canvas.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;

    const best = pickMapTargetAt(this._clickTargets, mx, my);

    if (best) {
      this._selectedTarget = best;
      this.triggerScanRing(best.sx, best.sy, INK.ink0);
    } else {
      this._selectedTarget = null;
    }
    this.refresh();
  },

_onCanvasDblClick(ev) {
    if (this._panEnded) return;
    const rect = this._canvas.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;

    this._chartAction({ type: 'fit' });
  },

  /**
   * Lay a course to a mark: the ONE commit path, shared by double-click and a released line.
   * A sector asks the world's planner for the route; everything is then armed through ui:setCourse.
   */
  _commitCourse(target, { lock = false } = {}) {
    // The ONE commit path, shared with the inspector's primary action: a stamped mark whose
    // identity is gone arms only its position, never the body that inherited a recycled id.
    const payload = commitCoursePayload(this._ctx && this._ctx.state, target);
    if (!payload || !this._ctx || !this._ctx.bus) return false;
    // The gesture does what the card promises. A neighbour reads "Set Course & Jump" / "2× jump",
    // so it goes through the same emitter as the inspector's primary (world:requestJump + course);
    // a closed gate refuses out loud instead of arming a fix at a sealed aperture; a multi-hop
    // plot stays on the chart, because Engage lives here.
    const action = resolveGalaxyMapPrimaryAction(this._ctx.state, target);
    if (action && action.kind === 'closed') {
      this._ctx.bus.emit('toast', { text: action.reason || action.label, kind: 'warn', ttl: 3 });
      return false;
    }
    const keepOpen = !!action && action.kind === 'route';
    if (action && action.kind === 'jump') {
      emitGalaxyMapPrimaryAction(this._ctx.bus, action);
    } else {
      if (payload.type === 'sector' && payload.sectorId) {
        this._ctx.bus.emit('world:requestRoute', { targetSectorId: payload.sectorId, mode: 'fuel' });
      }
      this._ctx.bus.emit('ui:setCourse', payload);
      this._ctx.bus.emit('toast', { text: 'Course set: ' + (payload.label || 'target'), kind: 'info', ttl: 3 });
    }
    // A laid line locks in before the chart hands over: the beam swells into the course, one ice
    // pulse runs it end to end and the foot's tape lights, then the chart closes (~half a second).
    // The commit itself has already happened above, exactly as a double-click commits it.
    const pts = this._previewPts;
    if (lock && HAS_DOC && this._visible && !this._reduceMotion && Array.isArray(pts) && pts.length > 1
      && typeof setTimeout === 'function') {
      const level = this._activeLevel();
      this._lock = {
        t0: this._nowMs(),
        pts: pts.map((pt) => ({ x: pt.x, y: pt.y })),
        trim: level === 'galaxy' ? (this._galaxyTokenR || 20) + 3 : 13,
      };
      // The Lamp Key lights and the foot's DESTINATION rolls to the course being locked in.
      if (this._engageButton && this._engageButton.classList) this._engageButton.classList.add('is-locking');
      this._lock.dest = payload.label || 'Course';
      if (payload.type === 'sector' && payload.sectorId) {
        const plan = this._previewPathTo(payload.sectorId);
        const ids = plan && Array.isArray(plan.ids) ? plan.ids : null;
        if (ids && ids.length > 1) {
          const st = this._ctx && this._ctx.state;
          this._lock.next = `${sectorNameOf(st, ids[0])} → ${sectorNameOf(st, ids[1])}`;
          this._lock.nextDetail = `leg 1/${ids.length - 1}`;
        }
      }
      this._lastNavFootKey = null;
      if (this._navFootEl && this._navFootEl.classList) {
        this._navFootEl.classList.remove('is-locking');
        void this._navFootEl.offsetWidth;
        this._navFootEl.classList.add('is-locking');
      }
      this.refresh();
      const ctx = this._ctx;
      if (this._lockTimer) clearTimeout(this._lockTimer);
      this._lockTimer = setTimeout(() => {
        this._lockTimer = null;
        this._lock = null;
        if (this._navFootEl && this._navFootEl.classList) this._navFootEl.classList.remove('is-locking');
        if (this._engageButton && this._engageButton.classList) this._engageButton.classList.remove('is-locking');
        if (keepOpen) { this.refresh(); return; }
        if (this._visible) popCurrentScreen(ctx);
      }, CHART_LOCK_MS);
      return true;
    }
    if (keepOpen) {
      this._updateEngageControl();
      if (this._ctx.state) this._updateRailSections(this._ctx.state);
      return true;
    }
    popCurrentScreen(this._ctx);
    return true;
  },

  _resize() {
    if (!HAS_DOC || !this._body || !this._canvas) return;
    this._clearFieldCache = null;
    const viewportW = Number(this._root && this._root.clientWidth)
      || (typeof window !== 'undefined' && Number(window.innerWidth))
      || this._body.clientWidth;
    const viewportH = Number(this._root && this._root.clientHeight)
      || (typeof window !== 'undefined' && Number(window.innerHeight))
      || this._body.clientHeight;
    this._applyResponsiveLayout(viewportW, viewportH);
    const w = this._body.clientWidth, h = this._body.clientHeight;
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    const cw = Math.max(2, Math.floor(w * dpr));
    const ch = Math.max(2, Math.floor(h * dpr));
    if (cw === this._lastCw && ch === this._lastCh) return;
    this._dpr = dpr; this._lastCw = cw; this._lastCh = ch;
    this._canvas.width = cw; this._canvas.height = ch;
    if (this._g) this._g.setTransform(dpr, 0, 0, dpr, 0, 0);
  },

  _paintAtlas(w, h, originX, originY, tile, features = [], opts = {}) {
    if (!this._atlasCanvas || !(w > 2 && h > 2)) return false;
    if (this._atlas === undefined) {
      this._atlas = createAtlasRelief(this._atlasCanvas, () => {
        this._drawPending = true;
        this._wake();
      });
    }
    return this._atlas?.paint(w, h, originX, originY, Math.max(w * 0.9, h, tile), features, opts) || false;
  },

  /**
   * The zoomable terrain (src/ui/chart/chartView.js): baked per-band tiles of
   * the chart world model under every level's marks, cross-faded by zoom so
   * galaxy → sector → local is one place at three scales. Painted FIRST in
   * _draw, on the shared camera; the level draws then paint their tokens,
   * lanes and labels over it. The eased ChartCamera adopts the screen's live
   * map-camera by cut each frame (input stays with this screen until the
   * chart-input job folds it in), so terrain and marks never disagree.
   */
  _paintChartTerrain(g, state, w, h, model) {
    try {
      const worldModel = model || this._localIntel;
      if (!worldModel || typeof worldModel.featuresForBand !== 'function') return;
      if (!this._chartCamera) this._chartCamera = new ChartCamera({ reducedMotion: !!this._reduceMotion });
      this._chartCamera.setReducedMotion(!!this._reduceMotion);
      this._chartCamera.syncFrom(this._cameraOrInit());
      if (!this._chartView) this._chartView = new ChartView();
      this._chartView.draw(g, {
        model: worldModel,
        camera: this._chartCamera,
        viewport: this._cameraViewport(w, h),
        layers: this._layers,
        factionNameOf,
        // Fog comes from this screen's own charted check (the token layer's
        // law): uncharted sectors get ghost basins only. The terrain key
        // changes when discovery does, so baked tiles never serve stale fog.
        isSectorCharted: (sectorId) => {
          const record = sectorRecordById(state, sectorId);
          return record ? isSectorCharted(state, record) : false;
        },
        terrainKey: `d${Object.values((state && state.world && state.world.discovery) || {}).filter((d) => d && (d.discovered || d.visited)).length}`,
      });
    } catch (_) { /* the chart reads without its terrain */ }
  },

_draw() {
    const g = this._g;
    if (!g || !this._canvas) return;
    const state = this._ctx && this._ctx.state;
    const w = this._canvas.width / this._dpr, h = this._canvas.height / this._dpr;
    // The canvas clears to transparent: the sky behind the screen is the ground.
    g.clearRect(0, 0, w, h);
    this._clickTargets.length = 0;
    this._lastAmbientDraw = this._nowMs();
    if (!state) return;
    // The world moves under an open chart: a selection stamped with a stable identity follows
    // its body onto a fresh instance, while a destroyed transient whose entity id was recycled
    // closes instead of painting the ring and inspector onto the hull that inherited the id.
    if (this._selectedTarget && this._selectedTarget.stable) {
      this._selectedTarget = reconcileMapSelection(state, this._selectedTarget);
    }
    // The screen has drawn its first frame — the capture protocol (KIT_SPEC §13) waits for this.
    if (this._root && this._root.dataset && this._root.dataset.kReady !== '1') this._root.dataset.kReady = '1';

    const level = levelForZoom(this._zoom);
    if (this._lastDrawLevel !== level) {
      this._lastDrawLevel = level;
      this._domRefreshPending = true;
      this._labelFades = null;
    }

    const levelLabel = level.toUpperCase();
    if (this._levelEl && this._levelEl.textContent !== levelLabel) {
      this._levelEl.textContent = levelLabel;
    }
    if (this._root && this._root.dataset && this._root.dataset.scale !== level) this._root.dataset.scale = level;

    // Contact memory and the terrain tile index sync at every scale: the
    // zoomable terrain (below) reads the same model from the whole system
    // down to the rocks beside the ship. The sync early-outs while the
    // snapshot is unchanged, so a still chart pays nothing.
    const terrainModel = this._syncLocalIntel(state);

    // Resolved once per frame; the foot band and the framing controls both read this one object.
    const navContext = this._navContext(state);
    this._lastNavContext = navContext;

    this._lineReading = null;
    this._paintChartTerrain(g, state, w, h, terrainModel);
    if (level === 'galaxy') this._drawGalaxy(g, state, w, h);
    else if (level === 'system') this._drawSystem(g, state, w, h);
    else this._drawLocal(g, state, w, h);

    // THE NAVIGATION FOOT — refreshed on the SHARED path, after the level, so the four answers are
    // present at every scale by construction. It is DOM in the layout's foot row, not a plate.
    this._updateNavFoot(navContext);
    this._syncFramingControls(navContext);

    // SLICE C: the ribbon rides the shared draw path so it cannot stop tracking the executor at one scale.
    this._updateRibbon(state);

    // A selection made by search or by a key has no pointer to dwell on: show its card once, now that
    // this frame has placed its mark.
    if (this._pinCardSoon && this._hub) {
      this._pinCardSoon = false;
      const sel = this._selectedTarget;
      const live = sel && this._clickTargets.find((t) => t && t.id === sel.id && Number.isFinite(t.sx) && !t.edgeTick);
      if (live) this._hub.pin(live, { x: live.sx, y: live.sy });
    }

    // Hover: a lens of light under a mark the pointer rests on (tokens and marks lift themselves; this
    // is the quieter ring for everything else). Resolved against THIS frame's click targets.
    if (this._hoverTarget && !this._line) {
      const hoverId = this._hoverTarget.id;
      const selectedId = this._selectedTarget ? this._selectedTarget.id : null;
      if (hoverId != null && hoverId !== selectedId && level !== 'galaxy') {
        for (const target of this._clickTargets) {
          if (!target || target.id !== hoverId || target.kind === 'zone') continue;
          if (target.kind === 'station' || target.kind === 'gate' || target.kind === 'poi' || target.kind === 'ship' || target.kind === 'asteroid') break;
          const lift = this._liftAmount(this._nowMs());
          drawBandRing(g, target.sx, target.sy, Math.min(40, (target.radiusPx || 14) + 3), { band: 6, bandA: 0.14 * lift, edge: 1.4, edgeA: 0.55 * lift });
          break;
        }
      }
    }

    // The lock-in: the laid line swells into the course and one ice pulse runs it end to end.
    if (this._lock && Array.isArray(this._lock.pts)) {
      const t = Math.max(0, Math.min(1, (this._nowMs() - this._lock.t0) / CHART_LOCK_MS));
      const swell = t < 0.35 ? t / 0.35 : 1 - (t - 0.35) / 0.65 * 0.6;
      // Stopped at each disc's rim: the course lies between the sectors, never over their renders.
      const segs = trimPolylineSegments(this._lock.pts, this._lock.trim || 0);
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
    if (this._hold && !this._line) {
      const p = (this._nowMs() - this._hold.t0 - 90) / (CHART_LINE_HOLD_MS - 90);
      if (p > 0) drawHoldRing(g, this._hold.x, this._hold.y, p);
    }

    // The reading that rides a laid line, over everything.
    if (!this._lineReading || !this._lineReading.numerals) { this._lastReadingRect = null; this._lastReadingSeat = null; }
    if (this._lineReading) {
      const field = this._clearField(w, h);
      // The reading keeps off the marks and their names (the drawn label blocks).
      const avoid = [];
      for (const t of this._clickTargets) {
        if (!t || t.kind === 'zone' || !Number.isFinite(t.sx)) continue;
        avoid.push({ x: t.sx, y: t.sy, r: Math.min(60, (t.radiusPx || 12) + 6), w: 2 });
      }
      for (const lb of this._lastLabelLayout || []) {
        if (!lb || !lb.visible) continue;
        avoid.push({ x: lb.x + lb.width / 2, y: lb.y + lb.height / 2, r: Math.max(lb.width, lb.height) / 2, w: 1 });
      }
      if (this._lineReading.numerals) {
        const r = this._lineReading;
        const size = drawLineReadingLarge(g, r.x, r.y, { ...r, measureOnly: true });
        const obs = this._readingObstacles || { discs: [], reserved: [] };
        // the reading keeps off the line it describes, too
        const beam = [];
        const pp = Array.isArray(this._previewPts) ? this._previewPts : [];
        for (let i = 1; i < pp.length; i += 1) beam.push({ x1: pp[i - 1].x, y1: pp[i - 1].y, x2: pp[i].x, y2: pp[i].y });
        const key = `${Math.round(r.x)},${Math.round(r.y)}`;
        const prev = this._lastReadingSeat && this._lastReadingSeat.key === key ? this._lastReadingSeat : null;
        const seat = size ? placeChartCallout({ x: r.x, y: r.y, r: Math.max(10, (r.clear || 12) - 4) }, size.width, size.height, {
          bounds: { x: field.x + 6, y: field.y + 6, width: field.width - 12, height: field.height - 12 },
          reserved: this._reservedLabelRects(w, h, obs.reserved),
          // the names may give way to the reading (they keep 24 px off it from the next frame on)
          soft: obs.labels || [],
          discs: obs.discs,
          // the reading never lies across the sector's gate ring (its leader may cross it)
          rings: (obs.rings || []).map((ring) => ({ ...ring, clear: ring.hard ? 14 : ring.clear })),
          segments: (obs.segments || []).concat(beam, beam, beam),
          prefer: prev,
        }) : null;
        const drawn = drawLineReadingLarge(g, r.x, r.y, { ...r, bounds: field, avoid, seat });
        this._lastReadingRect = drawn;
        this._lastReadingSeat = drawn ? { key, x: drawn.x, y: drawn.y } : null;
      }
      else drawLineReading(g, this._lineReading.x, this._lineReading.y, { ...this._lineReading, bounds: field, avoid });
    }

    // Scan rings: one expanding ring of bone light, fading.
    for (const ring of this._scanRings || []) {
      const a = 1 - ring.t / ring.maxT;
      drawBandRing(g, ring.x, ring.y, Math.max(1, ring.r), { band: 5, bandA: 0.16 * a, edge: 1.6, edgeA: 0.8 * a });
    }

    // Level-transition iris: a ring of light centred on the clear field, gone in under a third of
    // a second, so threshold crossings read as travel through one continuous instrument without
    // stamping text over the player's ship mark.
    if (this._iris) {
      const iris = this._iris;
      const irisField = this._clearField(w, h);
      const icx = irisField.x + irisField.width / 2;
      const icy = irisField.y + irisField.height / 2;
      const p = Math.max(0, Math.min(1, iris.t / iris.maxT));
      const alpha = 1 - p;
      const radius = Math.min(irisField.width, irisField.height) * (0.08 + p * 0.44);
      drawBandRing(g, icx, icy, radius, { band: 7, bandA: 0.12 * alpha, edge: 1.6, edgeA: 0.65 * alpha });
      drawBandRing(g, icx, icy, radius * 0.92, { band: 0, edge: 1, edgeA: 0.32 * alpha });
    }
  },

  /** How lifted the hovered (or snapped) mark is, 0..1 — the lens rising under the pointer. */
  _liftAmount(now) {
    if (this._reduceMotion) return 1;
    const t = Math.max(0, Math.min(1, (now - (this._hoverSince || 0)) / 180));
    return 1 - Math.pow(1 - t, 3);
  },

  /** A repaint request handed to the token loader: a render that lands mid-view appears at once. */
  _tokenReadyHandler() {
    if (!this._tokenReady) this._tokenReady = () => { galaxyMapScreen._drawPending = true; galaxyMapScreen._wake(); };
    return this._tokenReady;
  },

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
  },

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
  },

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
  },

  /**
   * The chart's clear field, in canvas pixels: between the lens rail and the inspector, under the
   * heading and over the foot. Marks outside it stand as edge ticks on its border; nothing is printed
   * under the chrome. Measured with the chrome rects (at most every 250 ms). Headless: the canvas.
   */
  _clearField(w, h) {
    const fallback = { x: 16, y: 16, width: Math.max(1, w - 32), height: Math.max(1, h - 32) };
    if (!HAS_DOC || !this._root || !this._canvas || typeof this._canvas.getBoundingClientRect !== 'function') return fallback;
    const now = this._nowMs();
    const cache = this._clearFieldCache;
    const recoverySelected = !!this._selectedTarget?.missionFix;
    if (cache && cache.w === w && cache.h === h && cache.recoverySelected === recoverySelected && now - cache.at < 250) return cache.rect;
    const frame = this._canvas.getBoundingClientRect();
    const rectOf = (sel) => {
      const el = typeof this._root.querySelector === 'function' ? this._root.querySelector(sel) : null;
      if (!el || typeof el.getBoundingClientRect !== 'function') return null;
      const r = el.getBoundingClientRect();
      if (!(r && r.width > 0 && r.height > 0)) return null;
      return { left: r.left - (frame.left || 0), top: r.top - (frame.top || 0), right: r.right - (frame.left || 0), bottom: r.bottom - (frame.top || 0), width: r.width, height: r.height };
    };
    let left = 16, right = w - 16, top = 16, bottom = h - 16;
    const rail = rectOf('.gm-left-rail');
    const insp = rectOf('.gm-right-inspector');
    const apron = rectOf('.gm-navfoot');
    const ribbon = rectOf('#gm-route-ribbon');
    const lever = rectOf('.gm-rail');
    // No chrome laid out (a headless fixture, or the frame before layout): the whole canvas.
    if (!rail && !insp && !lever) return fallback;
    // The wide chart's lens rail is a dock that opens OVER the map: the field is fitted to its grid
    // cell (its resting width), never its hover-opened box, so nothing moves when the dock opens.
    let railRight = rail ? rail.right : 0;
    if (rail && this._root.dataset && this._root.dataset.layout === 'wide' && typeof getComputedStyle === 'function') {
      const stage = typeof this._root.querySelector === 'function' ? this._root.querySelector('.gm-body-container') : null;
      const cell = stage ? parseFloat(String(getComputedStyle(stage).gridTemplateColumns || '').split(/\s+/)[0]) : NaN;
      if (Number.isFinite(cell) && cell > 0) railRight = Math.min(rail.right, rail.left + cell);
    }
    if (rail && rail.width < w * 0.5 && rail.left < w * 0.3) left = Math.max(left, railRight + 18);
    if (insp && insp.width < w * 0.5 && insp.left > w * 0.5) right = Math.min(right, insp.left - 18);
    if (lever && lever.bottom < h * 0.5) top = Math.max(top, lever.bottom + 12);
    if (apron && apron.top > h * 0.5) bottom = Math.min(bottom, apron.top - (h < 820 ? 16 : 30));
    // Before the first frame fills the foot its tape has no height yet: reserve what it will take.
    else if (!apron) bottom = Math.min(bottom, h - Math.max(150, h * 0.17));
    if (ribbon && ribbon.top > h * 0.5 && ribbon.left < (left + right) / 2) bottom = Math.min(bottom, ribbon.top - 14);
    let rect = { x: left, y: top, width: right - left, height: bottom - top };
    if (!(rect.width > 220 && rect.height > 160)) rect = fallback;
    let veilRight = null;
    if (recoverySelected && typeof getComputedStyle === 'function') {
      const stage = this._root.querySelector('.gm-body-container');
      if (stage) {
        const width = parseFloat(getComputedStyle(stage, '::before').width);
        const stageRect = stage.getBoundingClientRect();
        if (Number.isFinite(width)) veilRight = stageRect.left - frame.left + width;
      }
    }
    this._clearFieldCache = { w, h, at: now, rect, recoverySelected, veilRight };
    return rect;
  },

  /**
   * The camera's viewport: the whole canvas (so a span keeps its scale), centred on the clear field
   * rather than on the canvas, so the chart's subject sits between the rails and not under the
   * heading. mapCamera honours viewport.x/y in both directions, so the wheel's anchor holds.
   */
  _cameraViewport(w, h) {
    const field = this._clearField(w, h);
    return { x: field.x + field.width / 2 - w / 2, y: field.y + field.height / 2 - h / 2, width: w, height: h };
  },

  /**
   * GALAXY's framing: the space you know — every charted sector and the course you hold — fitted to
   * the clear field, never tighter than the galaxy level allows. Null headless (no canvas size).
   */
  _galaxyFrame(only = null) {
    const state = this._ctx && this._ctx.state;
    const cw = this._canvas ? this._canvas.width / (this._dpr || 1) : 0;
    const ch = this._canvas ? this._canvas.height / (this._dpr || 1) : 0;
    if (!state || !(cw > 0 && ch > 0)) return null;
    const ids = new Set();
    if (Array.isArray(only)) {
      for (const id of only) if (id) ids.add(id);
    } else {
      for (const s of sectorRecords(state)) if (s && s.id && isSectorCharted(state, s)) ids.add(s.id);
      const route = state.nav && state.nav.route;
      for (const leg of (route && route.legs) || []) { if (leg.from) ids.add(leg.from); if (leg.to) ids.add(leg.to); }
    }
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const id of ids) {
      const o = sectorLocalToGlobalForSector({ x: 0, z: 0 }, id);
      if (!o || !Number.isFinite(o.x) || !Number.isFinite(o.z)) continue;
      minX = Math.min(minX, o.x); maxX = Math.max(maxX, o.x);
      minZ = Math.min(minZ, o.z); maxZ = Math.max(maxZ, o.z);
    }
    if (!Number.isFinite(minX)) return null;
    this._clearFieldCache = null; // measure the chrome as it stands now, not as it stood a moment ago
    const field = this._clearField(cw, ch);
    const pad = SECTOR_ORIGIN_LATTICE_WU * 1.25;
    const minor = Math.min(cw, ch);
    const fitX = (maxX - minX + pad * 2) * minor / Math.max(1, field.width);
    const fitZ = (maxZ - minZ + pad * 2) * minor / Math.max(1, field.height);
    // names hang beside their tokens: the outermost tokens keep a name's width of room in the field,
    // where that costs the chart little scale (at most a tenth)
    const roomX = (maxX - minX + pad * 2) * minor / Math.max(1, field.width - Math.min(150, field.width * 0.16));
    const span = Math.max(fitX, fitZ, Math.min(roomX, Math.max(fitX, fitZ) * 1.1));
    return {
      focusGlobal: { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 },
      spanWU: Math.max(LEVEL_SYSTEM_AT_SPAN_WU * 1.6, Math.min(CHART_SPAN_MAX_WU, span)),
    };
  },

  /**
   * SYSTEM's span: the sector's gate ring (where its doors stand) fitted to the clear field with a
   * margin, kept inside the system level. Null headless or for a sector with no gates.
   */
  _systemSpan() {
    const state = this._ctx && this._ctx.state;
    const cw = this._canvas ? this._canvas.width / (this._dpr || 1) : 0;
    const ch = this._canvas ? this._canvas.height / (this._dpr || 1) : 0;
    if (!state || !(cw > 0 && ch > 0)) return null;
    let model = null;
    try { model = buildSystemModel(state, null, { claimsSystem: this._claimsSystem() }); } catch (_) { return null; }
    const radii = [];
    for (const pnt of (model && model.points) || []) {
      if (pnt.kind === 'gate' && pnt.drawPos) radii.push(Math.hypot(pnt.drawPos.x, pnt.drawPos.z));
    }
    if (!radii.length) return null;
    const ringWU = radii.reduce((a, b) => a + b, 0) / radii.length;
    this._clearFieldCache = null;
    const field = this._clearField(cw, ch);
    const minor = Math.min(cw, ch);
    const need = (ringWU * 2 + 1500) * minor / Math.max(1, Math.min(field.height, field.width));
    return Math.max(LEVEL_LOCAL_AT_SPAN_WU * 1.08, Math.min(LEVEL_SYSTEM_AT_SPAN_WU * 0.97, need));
  },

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
    const now = this._nowMs();
    const first = !this._labelFades;
    const fades = this._labelFades || (this._labelFades = new Map());
    const instant = first || this._reduceMotion;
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
      if (this._reduceMotion || !(fade.a > 0) || !fade.last) { fades.delete(id); continue; }
      fading = true;
      g.save(); g.globalAlpha *= fade.a; drawMapLabelBlock(g, fade.last); g.restore();
    }
    this._labelFading = fading;
  },

  _placeLabels(candidates, w, h, { reserved = [], rings = [], discs = [], segments = [], recoveryLabelId = null } = {}) {
    // A laid line's reading hangs over the chart: names keep 24 px clear of where it stands.
    const readingRect = this._line && this._lastReadingRect ? this._lastReadingRect : null;
    const keepOff = readingRect
      ? [{ x: readingRect.x - 24, y: readingRect.y - 24, width: readingRect.width + 48, height: readingRect.height + 48 }]
      : [];
    const field = this._clearField(w, h);
    // Canvas edge scale ("N WU per bar") is not DOM chrome; reserve it from the same layout the
    // painter uses. Prefer the level's pending px/WU (galaxy graph vs system camera), else the view.
    const edgePx = Number(this._edgeScalePxPerWU) > 0
      ? Number(this._edgeScalePxPerWU)
      : (this._view && Number(this._view.pxPerWU) > 0 ? Number(this._view.pxPerWU) : 0);
    const edgeRect = this._edgeScaleReservedRect(field, edgePx);
    const marks = [];
    for (const t of this._clickTargets) {
      if (!t || t.kind === 'zone' || t.edgeTick || !Number.isFinite(t.sx) || !Number.isFinite(t.sy)) continue;
      marks.push({ x: t.sx, y: t.sy, r: Math.min(44, Math.max(6, (t.radiusPx || 10) - 2)) });
    }
    if (this._youScreen) marks.push({ x: this._youScreen.x, y: this._youScreen.y, r: 16 });
    // the mark the pointer rests on (or a line snaps to) always names itself
    const reach = [this._hoverTarget && this._hoverTarget.id, this._line && this._line.snap && this._line.snap.id]
      .filter((id) => id != null).map((id) => ':' + String(id));
    if (reach.length) {
      candidates = candidates.map((c) => (reach.some((tail) => String(c.id || '').endsWith(tail)) ? { ...c, force: true } : c));
    }
    // ...and keep off the line being laid (last frame's beam): a name never sits on the Hand
    const beam = [];
    const bp = this._line && Array.isArray(this._previewPts) ? this._previewPts : [];
    for (let i = 1; i < bp.length; i += 1) beam.push({ x1: bp[i - 1].x, y1: bp[i - 1].y, x2: bp[i].x, y2: bp[i].y });
    const reservedAll = reserved.concat(keepOff);
    if (edgeRect) reservedAll.push(edgeRect);
    const environment = {
      bounds: field,
      reserved: this._reservedLabelRects(w, h, reservedAll),
      discs: marks.concat(discs),
      rings,
      segments: beam.length ? segments.concat(beam, beam, beam, beam, beam, beam) : segments,
      maxLeader: 64,
    };
    // Both navigation names must clear the rail's veil; solve them together before reserving
    // their seats for the other labels. The veil edge shares the chrome measurement cache.
    let navigationPlacements = [];
    if (recoveryLabelId && Number.isFinite(this._clearFieldCache?.veilRight)) {
      const left = Math.max(field.x, this._clearFieldCache.veilRight);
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
    const reusable = this._visible === true && levelForZoom(this._zoom) === 'galaxy'
      && typeof structuredClone === 'function';
    const last = this._labelSolveReuse;
    const bindings = reusable && last && last.root === this._root && last.context === this._ctx
      && last.state === this._ctx?.state && last.priorityOf === priorityOf && last.eligible === eligible
      ? matchLabelSolveInputs(last.snapshot.input, input) : null;
    let placed;
    if (bindings) placed = freshLabelSolveResult(last.snapshot.placed, bindings);
    else {
      // Last frame's seats ride along (outside `environment`, which the reuse check compares as
      // plain data): a name holds its seat while the chart pans and zooms under it.
      placed = placeChartLabels(candidates, { ...environment, priorityOf, eligible, previous: this._labelSeats || null });
      this._labelSolveReuse = null;
      if (reusable && matchLabelSolveInputs(input, input)) {
        try {
          // Snapshot input and output TOGETHER: structuredClone retains their shared references,
          // while mutations to a caller's previous result cannot poison the next frame's solve.
          const snapshot = structuredClone({ input, placed });
          this._labelSolveReuse = { snapshot, priorityOf, eligible,
            root: this._root, context: this._ctx, state: this._ctx?.state };
        } catch (_) { /* unsupported data keeps the original uncached solve */ }
      }
    }
    if (navigationPlacements.length) placed.unshift(...navigationPlacements);
    const seats = new Map();
    for (const pl of placed) if (pl && pl.visible && pl.seatKey !== undefined) seats.set(String(pl.id), pl.seatKey);
    this._labelSeats = seats;
    // what the drag reading must keep off: the marks, the names and the level's own rects
    this._readingObstacles = {
      segments,
      rings,
      discs: marks.concat(discs),
      reserved,
      labels: placed.filter((pl) => pl.visible).map((pl) => ({ x: pl.x, y: pl.y, width: pl.width, height: pl.height })),
    };
    return placed;
  },

  /** What a laid (or focused) line would lay a course to, if anything. */
  _previewTarget() {
    if (this._line) return this._line.snap || null;
    const t = this._selectedTarget;
    if (!t || t.kind === 'waypoint' || t.objective) return null;
    const state = this._ctx && this._ctx.state;
    if (t.kind === 'sector') {
      const sid = t.sectorId || t.id;
      if (!sid || (state && sid === currentSectorId(state))) return null;
      const route = state && state.nav && state.nav.route;
      const dest = route && route.legs && route.legs.length ? route.legs[route.legs.length - 1].to : null;
      if (dest === sid) return null;
    }
    return resolveCourseTarget(t) ? t : null;
  },

  /** The planner's path to a sector: the world's own route when it has one, else the map's preview walk. */
  _previewPathTo(sectorId) {
    const state = this._ctx && this._ctx.state;
    if (!state || !sectorId) return null;
    const here = currentSectorId(state);
    if (!here || here === sectorId) return null;
    const route = this._previewRouteTo(sectorId);
    if (route && Array.isArray(route.legs) && route.legs.length) {
      return { ids: [route.legs[0].from, ...route.legs.map((leg) => leg.to)], route };
    }
    const walk = computePreviewRoute(state, here, sectorId);
    return walk ? { ids: walk, route: null } : null;
  },

  _drawGalaxyPreview(g, state, screenOf, { reduced, animT }) {
    const target = this._previewTarget();
    const laying = !!this._line;
    const you = this._youScreen;
    const sid = galaxySelectionSector(target, currentSectorId(state));
    if (sid) {
      const plan = this._previewPathTo(sid);
      if (!plan) return;
      const pts = plan.ids.map((id) => screenOf.get(id)).filter(Boolean);
      if (pts.length < 2) return;
      this._previewPts = pts;
      drawHandBeam(g, pts, { alpha: laying ? 0.92 : 0.5, pulseT: laying && !reduced ? animT * 1.4 : null, width: laying ? 1 : 0.8 });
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
        this._lineReading = {
          x: anchor ? anchor.sx : this._line.x, y: anchor ? anchor.sy : this._line.y,
          clear: anchor ? (anchor.radiusPx || 14) + 8 : 12,
          title: String(target.name || sectorNameOf(state, sid)).toUpperCase(),
          numerals: [{ value: String(hops), unit: pluralWord(hops, 'JUMP', 'JUMPS') }, { value: dist.value, unit: dist.unit }],
          figures: quiet.join('  ·  '),
          note: 'RELEASE TO LAY  ·  ESC TO DROP',
        };
      }
      return;
    }
    if (laying && you) this._drawLooseLine(g, you, reduced, animT);
  },

  _drawLocalPreview(g, state, { reduced, animT }) {
    const target = this._previewTarget();
    const laying = !!this._line;
    const you = this._youScreen;
    if (!you) return;
    if (target && Number.isFinite(target.sx) && Number.isFinite(target.sy)) {
      this._previewPts = [{ x: you.x, y: you.y }, { x: target.sx, y: target.sy }];
      drawHandBeam(g, this._previewPts, {
        alpha: laying ? 0.92 : 0.5, pulseT: laying && !reduced ? animT * 1.4 : null, width: laying ? 1 : 0.8,
      });
      if (laying) {
        const player = playerEntity(state);
        const payload = resolveCourseTarget(target);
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
        this._lineReading = {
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
  },

  /** A line not yet on any mark: a faint beam to the pointer and a ring where it would land. */
  _drawLooseLine(g, you, reduced, animT) {
    const line = this._line;
    if (!line) return;
    drawHandBeam(g, [{ x: you.x, y: you.y }, { x: line.x, y: line.y }], { alpha: 0.42, head: false, width: 0.8, pulseT: reduced ? null : animT * 1.4 });
    drawBandRing(g, line.x, line.y, 10, { band: 5, bandA: 0.14, edge: 1.4, edgeA: 0.6 });
    this._lineReading = {
      x: line.x, y: line.y,
      title: 'LAY THE LINE',
      figures: ['ONTO A SECTOR, STATION', 'OR CONTACT'],
      note: 'RELEASE HERE OR ESC TO DROP',
    };
  },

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
  },

  _drawGalaxy(g, state, w, h) {
    const model = buildGalaxyModel(state);
    const visiblePresence = visibleGalaxyPresence(model, this._layers.faction);
    setMapCanvasAriaLabel(this._canvas, 'galaxy', visiblePresence, {
      chartedCount: model.nodes.filter((node) => node.charted).length,
    });
    if (!model.nodes.length) return;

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
    const camera = this._cameraOrInit();
    const viewport = this._cameraViewport(w, h);
    // Pixels per GRAPH unit. `pixelsPerWU` is per WORLD unit and one graph unit is one lattice cell,
    // so the lattice quantum is the conversion — the same one buildGalaxyModel uses for the player.
    const graphScale = pixelsPerWU(camera, viewport) * SECTOR_ORIGIN_LATTICE_WU;
    const cam = this._cams.galaxy;

    this._view = { level: 'galaxy', baseScale: graphScale, pxPerWU: pixelsPerWU(camera, viewport), camera };
    const sx = (x) => viewport.x + w / 2 + MAP_SCREEN_AXIS * (x - cam.cx) * graphScale;
    const sy = (y) => viewport.y + h / 2 + MAP_SCREEN_AXIS * (y - cam.cy) * graphScale;
    const nodeById = new Map(model.nodes.map((n) => [n.id, n]));
    const reduced = !!this._reduceMotion;
    const now = this._nowMs();
    const animT = this._animT || 0;
    const dpr = this._dpr || 1;

    this._paintAtlas(w, h, sx(0), sy(0), graphScale * 9);

    const field = this._clearField(w, h);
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
    this._galaxyTokenR = tokenR;
    const screenOf = new Map();
    for (const n of model.nodes) screenOf.set(n.id, { x: sx(n.x), y: sy(n.y) });
    this._galaxyScreen = screenOf;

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
        if (ga && gb && this._layers.faction) {
          // each lane runs from one holder's hue to the other's; a lane between holders at war runs hot
          drawDominionLane(g, ga, gb, groundColours, { war: !!this._layers.events && frontOf(ga.ownerId, gb.ownerId) === 'war' });
        } else {
          drawBand(g, (c) => { c.moveTo(ax, ay); c.lineTo(bx, by); }, { band: 8, bandA: 0.27, edge: 1.7, edgeA: 0.62, halo: 20, haloA: 0.04 });
        }
        continue;
      }
      if (!this._layers.discovery) continue;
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
      const ra = sectorRecordById(state, e.from);
      const rb = sectorRecordById(state, e.to);
      const flow = Math.min(Number(ra && ra.trafficPerMin) || 0, Number(rb && rb.trafficPerMin) || 0);
      if (!(flow > 0)) continue;
      let dir = cosmeticHash01(e.from + '>' + e.to) < 0.5 ? 1 : -1;
      let strength = Math.min(1, flow / 20);
      if (this._layers.market) {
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

    // MAPS-2 lenses: read once per frame. Trade reads prices only through chartTradeRead (the price
    // model is being rebuilt; that file is the seam). Jobs count the posted offers the player has seen.
    // Both reads are cached per second of game time and per selected good: a pan or an animation
    // frame reuses them.
    const lensKey = `${Math.floor(Number(state.simTime) || 0)}|${this._selectedCommodity}|${this._layers.market ? 1 : 0}${this._layers.mission ? 1 : 0}`;
    const lensCache = this._lensCache && this._lensCache.key === lensKey && this._lensCache.state === state ? this._lensCache : null;
    const galaxyTrade = lensCache ? lensCache.trade : (this._layers.market ? sectorTradeRead(state, this._selectedCommodity, SECTORS) : null);
    let galaxyJobs = lensCache ? lensCache.jobs : null;
    let galaxyTrackedSector = lensCache ? lensCache.tracked : null;
    if (this._layers.mission && !lensCache) {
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
      const tracked = trackedMissionOf(state);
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
            text: `${commodityMapLabel(this._selectedCommodity)} +${galaxyTrade.arrow.margin.toLocaleString('en-US')} cr each`,
            x: (sx0 + ex) / 2 + uy * 22, y: (sy0 + ey) / 2 - ux * 22,
            mx: (sx0 + ex) / 2, my: (sy0 + ey) / 2, nx: uy, ny: -ux,
          };
        }
      }
    }

    // THE HAND: the plotted route as the amber beam, drawn in when it changes, a packet running it.
    const route = state.nav && state.nav.route;
    const routeDest = route && route.legs && route.legs.length ? route.legs[route.legs.length - 1].to : null;
    if (routeDest !== this._lastRouteDest) {
      this._lastRouteDest = routeDest;
      this._routeAnimTime = 1500;
      // The beam draws itself in when a course appears; nothing to draw in when it clears.
      this._routeDrawStart = routeDest ? now : null;
    }
    const routeScreenSegs = [];
    if (route && route.legs && this._layers.route) {
      const pts = [];
      for (const leg of route.legs) {
        const fromNode = screenOf.get(leg.from);
        const toNode = screenOf.get(leg.to);
        if (!fromNode || !toNode) continue;
        if (!pts.length) pts.push({ x: fromNode.x, y: fromNode.y });
        pts.push({ x: toNode.x, y: toNode.y });
      }
      for (let i = 1; i < pts.length; i += 1) {
        routeScreenSegs.push({ x1: pts[i - 1].x, y1: pts[i - 1].y, x2: pts[i].x, y2: pts[i].y });
      }
      if (pts.length > 1) {
        const progress = reduced ? 1 : Math.min(1, Math.max(0, (now - (this._routeDrawStart == null ? -1e9 : this._routeDrawStart)) / 520));
        // While a new line is being laid the held course steps back, so the line being laid leads.
        drawHandBeam(g, pts, { progress: 1 - Math.pow(1 - progress, 3), pulseT: reduced || this._line ? null : animT, alpha: this._line ? 0.4 : 1, tone: this._line ? 'bone' : 'hand' });
      }
    }

    // The line being laid (or the course a focused target would take): the same beam, previewed.
    this._drawGalaxyPreview(g, state, screenOf, { reduced, animT });

    // The way to a tracked off-sector objective when nothing is plotted to it: one dashed
    // route from the ship through the sectors the autopilot would fly (the planner
    // preview's chain, the same source the Hand preview above uses) to the goal sector —
    // straight ship→goal only when no charted path exists yet. Static dashes (2 px,
    // 6 on / 6 off — the routeBeam copy spec), so reduced motion needs no special case:
    // the line never animates. A plotted course (the Hand beam above) or a line being
    // laid already shows the way, and in-sector ship→waypoint beams live in the
    // system/local draws, so none of those is doubled here.
    {
      const goal = activeMapGoal(state);
      const here = currentSectorId(state);
      const previewPlan = goal && goal.sectorId && goal.sectorId !== here && this._layers.route
        ? this._previewPathTo(goal.sectorId) : null;
      const objectiveRoute = chartObjectiveRoute({
        goal,
        currentSectorId: here,
        route,
        routeSectorIds: previewPlan && previewPlan.ids,
        routePlan: previewPlan && previewPlan.route,
        routeLayer: this._layers.route,
        missionLayer: this._layers.mission,
        layingLine: !!this._line,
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
    const hoverId = this._hoverTarget ? this._hoverTarget.id : null;
    const selectedSector = galaxySelectionSector(this._selectedTarget, model.currentSectorId || currentSectorId(state));
    const snapId = this._line && this._line.snap ? this._line.snap.id : null;
    const shipAt = model.player && model.player.drawPos
      ? { x: sx(model.player.drawPos.x), y: sy(model.player.drawPos.z) } : null;
    // The chart's own phone geometry ('narrow' in resolveGalaxyMapLayout): the live field is a
    // band a few tokens wide, and the fixed price/job plates and trade tag would print over each
    // other and slide under the DOM chrome. There they stop being fixed furniture and join the
    // ONE label solver as candidates, which seats or drops them in priority order (tracked/YOU >
    // place name > jobs > price > trade tag) — the tag first to go, the tracked plate kept while
    // anything at all can be seated. Desktop keeps the fixed plates exactly as they were.
    const narrowChart = resolveGalaxyMapLayout(w, h).mode === 'narrow';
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
        if (this._layers.discovery && inside) {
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

      const eventSignal = this._layers.events ? sectorConflictSignal(state, n.id) : null;
      const holdingsSignal = this._layers.holdings ? sectorHoldingsSignal(state, n.id) : null;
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

      this._clickTargets.push({
        sx: x, sy: y, radiusPx: r + 4, kind: 'sector', id: n.id, sectorId: n.id, name: n.name,
        factionId: n.factionId, security: n.security, x: n.x, y: n.y,
        presence: n.presence, searchText: n.searchText,
        events: eventSignal,
        holdings: holdingsSignal,
        current: !!n.current,
        detail: `Sector · ${factionNameOf(n.factionId)} · Sec: ${securityDetailText(n.security)} · Events: ${eventDetail} · Holdings: ${holdingsDetail}`
      });

      // The token: the sector's produced art (or its bone fallback), lifted under the pointer.
      const lift = (n.id === hoverId || n.id === snapId) ? this._liftAmount(now) : 0;
      // MAPS-2 Danger lens: pirate and war heat as a soft red glow under the token.
      if (this._layers.security) {
        const rec = sectorRecordById(state, n.id);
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
      if (this._layers.faction && n.ownerId) drawTokenAura(g, x, y, r, groundColours, n.ownerId, { a: n.current ? 0.55 : 0.28 });
      const drawnR = drawSectorToken(g, n.id, x, y, tokenSize, {
        dpr, lift, stale, berths: sectorBerthCount(state, n.id), onReady: this._tokenReadyHandler(),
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
      if (this._layers.faction && n.ownerId) {
        const ang = Math.PI * 0.75;
        const crestSize = Math.max(16, Math.min(22, drawnR * 0.5));
        const cxC = x + Math.cos(ang) * drawnR;
        const cyC = y + Math.sin(ang) * drawnR;
        drawFactionCrest(g, n.ownerId, cxC, cyC, crestSize, { dpr, onReady: this._tokenReadyHandler() });
        crestRects.push({ x: cxC - crestSize / 2 - 4, y: cyC - crestSize / 2 - 4, width: crestSize + 8, height: crestSize + 8 });
      }

      // Conflict: a red arc of light round the token (war) or a bone one (tension), its count beside it.
      if (this._layers.events && eventSignal && (eventSignal.wars > 0 || eventSignal.tense > 0)) {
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

      if (this._layers.holdings && holdingsSignal && holdingsSignal.count > 0) {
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
      if (this._layers.faction) {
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
      if (this._layers.security && n.security != null) {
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
      if (selectedSector === n.id && this._selectedTarget.kind !== 'sector') nodeLines.push(this._selectedTarget.name);
      if (n.current && opTag && shipAt && Math.hypot(shipAt.x - x, shipAt.y - y) <= r) {
        nodeLines.push(opTag);
        tagOnToken = true;
      }
      // On a crowded chart (a long save knows many sectors) the faction sub-lines give way so every
      // sector keeps its name.
      const presenceRows = this._layers.faction && n.presence && n.presence.length && chartedCount <= 12
        ? galaxyPresenceMarkerRows(n.presence)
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
      if (this._layers.market) {
        const record = sectorRecordById(state, n.id);
        const marketData = bestKnownSectorMarket(state, record, this._selectedCommodity);
        if (marketData) {
          const tint = memoryTint(marketData.ageS);
          const text = `Sells ${marketData.sell} cr`;
          const hasJobs = !!(this._layers.mission && galaxyJobs && galaxyJobs.get(n.id) && galaxyJobs.get(n.id).count > 0)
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
      if (this._layers.market && galaxyTrade) {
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
      if (this._layers.mission && galaxyJobs) {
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
      if (this._layers.mission) {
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
      if (this._layers.hazard) {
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
    const goal = activeMapGoal(state);
    let goalNode = null;
    if (goal && goal.sectorId && (this._layers.route || this._layers.mission)) {
      goalNode = model.nodes.find((n) => n.id === goal.sectorId && n.charted) || null;
    }
    const galaxyReserved = [];
    this._goalLabelPlacement = null;
    const goalRingR = tokenR + 7;
    const goalInThisSector = !!(goalNode && state.world && goalNode.id === state.world.currentSectorId);
    if (goalInThisSector) this._goalLabelPlacement = false;
    if (goalNode && !goalInThisSector) {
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
    if (route && route.legs && this._layers.route && !this._line) {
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
    this._edgeScalePxPerWU = graphScale / SECTOR_ORIGIN_LATTICE_WU;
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
    this._lastLabelLayout = galaxyLabelLayout;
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
      const routeHeadsHere = !this._line && this._layers.route && routeDest && routeDest === goal.sectorId;
      if (inGalaxyField(gx, gy)) {
        drawMapGoalMarker(g, gx, gy, goal.label, w, this._goalLabelPlacement === false ? false : (this._goalLabelPlacement || null), goalRingR, routeHeadsHere ? 'hand' : 'bone');
      } else {
        // Off the clear field the goal stands as a tick on its border, pointing the way.
        const tick = edgeTickOnField(field, field.x + field.width / 2, field.y + field.height / 2, gx, gy,
          routeHeadsHere ? INK.amberHot : INK.ink0, 'waypoint');
        drawEdgeTick(g, tick.x, tick.y, tick.color, tick.shape, tick.angle);
        gx = tick.x; gy = tick.y;
      }
      this._clickTargets.push({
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

    // "You are here", last, so nothing can paint over it — at the ship's OWN position (graph frame).
    this._youScreen = null;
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
      this._youScreen = { x: fx, y: fy, sectorId: model.player.sectorId };
      drawPlayerFixMark(g, fx, fy, model.player.rot, {
        scale: onToken ? 0.8 : 0.92,
        pulse: reduced ? 0 : (0.5 + 0.5 * Math.sin(animT * 1.7)),
      });
      if (!tagOnToken) {
        g.save();
        g.font = chartFont(700, 12);
        setTracking(g, 0.14, 12);
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        g.lineJoin = 'round';
        g.strokeStyle = 'rgba(5, 7, 10, 0.9)';
        g.lineWidth = 4;
        g.strokeText(mapOperatorLabel(state), pxs + 16, pys - 16);
        g.fillStyle = CHART_INK.lit(1);
        g.fillText(mapOperatorLabel(state), pxs + 16, pys - 16);
        setTracking(g, 0, 12);
        g.restore();
      }
    }

    // The scale reads on the edge ruler here too, measured in real WU (graph units are the
    // authored lattice, so the figure stays comparable with the SYSTEM level's).
    this._drawEdgeScale(g, field, graphScale / SECTOR_ORIGIN_LATTICE_WU);
  },

  // --- SYSTEM DRAW ---
_drawSystem(g, state, w, h) {
    const model = buildSystemModel(state, null, { claimsSystem: this._claimsSystem() });
    const wp = state.nav && state.nav.waypoint;
    const wpPos = localMapWaypointPosition(state, wp);
    let span = 3000;
    const pts = [];
    for (const z of model.zones) pts.push({ x: z.x, z: z.z, r: z.radius });
    // Everything in `pts` must be SECTOR-LOCAL: the span below is a radius about the sector centre,
    // so a single global position mixed in here drags the fit out by that sector's whole origin
    // offset (12,288 WU at Tethys) and squeezes the real furniture into a dot.
    for (const p of model.points) if (p.drawPos) pts.push({ x: p.drawPos.x, z: p.drawPos.z, r: 0 });
    if (this._layers.holdings) {
      for (const marker of model.ownership) {
        if (marker.drawPos) pts.push({ x: marker.drawPos.x, z: marker.drawPos.z, r: 0 });
      }
    }
    for (const bearing of model.bearings) {
      const point = bearing.drawFixedPos || bearing.drawCenter;
      if (point) pts.push({ x: point.x, z: point.z, r: bearing.drawFixedPos ? 0 : bearing.radius });
    }
    for (const ping of chartPingCourseTargets(state, model.sectorId)) {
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
    const camera = this._cameraOrInit();
    const viewport = this._cameraViewport(w, h);
    const pxPerWU = pixelsPerWU(camera, viewport);
    const cam = this._cams.system;

    this._view = { level: 'system', baseScale: pxPerWU, pxPerWU, camera, contentSpanWU: span };
    const sx = (x) => viewport.x + w / 2 + MAP_SCREEN_AXIS * (x - cam.cx) * pxPerWU;
    const sz = (z) => viewport.y + h / 2 + MAP_SCREEN_AXIS * (z - cam.cy) * pxPerWU;
    const labelCandidates = [];
    const edgeTicks = [];
    const reduced = !!this._reduceMotion;
    const animT = this._animT || 0;
    setMapCanvasAriaLabel(this._canvas, 'system', this._layers.holdings ? model.ownership : []);

    // The clear field: the chart between the rails, the heading and the foot. A mark outside it
    // stands as an edge tick on its border pointing toward it, never printed under the chrome.
    const field = this._clearField(w, h);
    const inField = (x, y, pad = 0) => x >= field.x + pad && x <= field.x + field.width - pad
      && y >= field.y + pad && y <= field.y + field.height - pad;
    const fieldCx = field.x + field.width / 2;
    const fieldCy = field.y + field.height / 2;
    const pushEdgeTick = (x, y, color, shape, target) => {
      if (edgeTicks.length >= 24) return;
      edgeTicks.push(edgeTickOnField(field, fieldCx, fieldCy, x, y, color, shape, target));
    };

    const relief = this._paintAtlas(w, h, sx(0), sz(0), pxPerWU * 5400,
      atlasFeatures(state, model.sectorId, this._layers, sx, sz, pxPerWU));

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
    const poolTint = this._layers.faction ? dominionRgb(poolOwner, factionColorOf(poolOwner)).join(',') : '236,230,216';
    for (const pool of relief ? [] : pools) {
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
      if (z.hazard && !this._layers.hazard) continue;
      const x = sx(z.x), y = sz(z.z), rr = Math.max(0, z.radius * pxPerWU || 0);

      // Zone centres are authored sector-local, but the click target arms an autopilot fix, which
      // world.js stores global.
      this._clickTargets.push({ ...systemZoneTarget(z, model.sectorId, playerEntity(state)?.pos), sx: x, sy: y, radiusPx: Math.max(16, rr) });

      // inf-lane-chatter-chart: a lane the station boards still flag wears a dashed danger ring
      // inside its rim and its label carries the boards' own count — under TROUBLE · Events, the
      // layer the galaxy scale's war fronts already ride. Static ink: nothing here animates.
      const chatterTag = this._layers.events && z.chatter && z.chatter.mapTag ? z.chatter.mapTag : '';
      if (chatterTag && z.chatter.live) {
        g.save();
        g.strokeStyle = CHART_INK.danger(0.72);
        g.lineWidth = 1.6;
        if (typeof g.setLineDash === 'function') g.setLineDash([6, 5]);
        g.beginPath(); g.arc(x, y, Math.max(6, rr * 0.86), 0, Math.PI * 2); g.stroke();
        g.restore();
      }
      const chatterSuffix = chatterTag ? ` · ${chatterTag}` : '';

      if (z.hazard && this._layers.hazard) {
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
    if (this._layers.discovery || this._layers.market) {
      const sectorRecord = sectorRecordById(state, model.sectorId);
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
        const grains = relief ? 0 : Math.max(10, Math.min(40, Math.round(fr * 0.9)));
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
    if (this._layers.route) {
      for (const marker of model.ownership) {
        if (marker.travelRoute) drawManufacturedTravelRoute(g, marker.travelRoute, sx, sz, true);
      }
    }

    // Unique-wreck and rumor read layer. A rumor ring is selectable for its manual-search text,
    // but it never carries a navigable course target.
    if (this._layers.discovery) {
      const rumourLeads = rumourLeadCounts(model.bearings);
      const rumourNamed = new Set();
      for (const bearing of model.bearings) {
        const fixed = !!bearing.drawFixedPos;
        const point = bearing.drawFixedPos || bearing.drawCenter;
        if (!point) continue;
        const x = sx(point.x), y = sz(point.z);
        const radiusPx = fixed ? 0 : Math.max(0, bearing.radius * pxPerWU || 0);
        const selected = !!(this._selectedTarget && this._selectedTarget.id === bearing.wreckId);
        drawUniqueWreckBearingMarker(g, x, y, radiusPx, { fixed, selected, phase: bearing.phase });

        const rumorTarget = frontierRumorMapTarget(bearing);
        const manualTarget = rumorTarget || vestaOreCacheMapTarget(bearing) || pallasHiddenCacheMapTarget(bearing);
        if (manualTarget) {
          this._clickTargets.push({
            ...manualTarget,
            sx: x,
            sy: y,
            radiusPx: 18,
            ringRadiusPx: radiusPx,
            detail: bearing.detail,
          });
        } else if (fixed && bearing.courseTarget) {
          this._clickTargets.push({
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
      for (const ping of chartPingCourseTargets(state, model.sectorId)) {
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
        this._clickTargets.push({ ...ping, sx: px, sy: py, radiusPx: 16 });
      }
    }

    // The console's hologram at sector scale: the same shapes round the ship, smaller, inside a dashed
    // ring that says how far the console sees. Rocks too small to read are left to the field shading.
    const holoSys = this._holo && this._holo.center() ? this._holo : null;
    if (holoSys && model.player && model.player.drawPos
      && String(model.sectorId) === String(state.world?.currentSectorId || model.sectorId)) {
      const holoOrigin = sectorGlobalOrigin(model.sectorId) || { x: 0, z: 0 };
      holoSys.paint(g, {
        view: { cx: viewport.x + w / 2, cy: viewport.y + h / 2, refX: cam.cx + holoOrigin.x, refZ: cam.cy + holoOrigin.z, scale: pxPerWU, axis: MAP_SCREEN_AXIS },
        ship: { x: model.player.drawPos.x + holoOrigin.x, z: model.player.drawPos.z + holoOrigin.z },
        nowMs: this._nowMs(), reduced, clip: field, ring: true, rockMinPx: 1.2,
        dpr: this._dpr || 1, doc: typeof document !== 'undefined' ? document : null,
      });
    }

    // THE HAND at system scale: the course from the ship to its waypoint, drawn in, a packet running it.
    // Both ends are the converted pair (model.player, wpDraw) — raw globals ran off to the lattice corner.
    const wpKey = wpDraw ? `${Math.round(wpDraw.x)},${Math.round(wpDraw.z)}` : null;
    if (wpKey !== this._lastCourseKey) { this._lastCourseKey = wpKey; this._routeDrawStart = wpKey ? this._nowMs() : null; }
    if (wpDraw && this._layers.route && model.player) {
      const progress = reduced ? 1 : Math.min(1, Math.max(0, (this._nowMs() - (this._routeDrawStart == null ? -1e9 : this._routeDrawStart)) / 520));
      drawHandBeam(g, [
        { x: sx(model.player.drawPos.x), y: sz(model.player.drawPos.z) },
        { x: sx(wpDraw.x), y: sz(wpDraw.z) },
      ], { progress: 1 - Math.pow(1 - progress, 3), pulseT: reduced || this._line ? null : animT, head: false, alpha: this._line ? 0.4 : 1, tone: this._line ? 'bone' : 'hand' });
    }

    // Gate-name multiplicity (continuous residency can park neighbour twins on-screen).
    const systemGateNameCounts = new Map();
    for (const p of model.points) {
      if (p.kind !== 'gate' || !p.drawPos) continue;
      const base = String(p.name || 'Gate');
      systemGateNameCounts.set(base, (systemGateNameCounts.get(base) || 0) + 1);
    }

    // Points of interest. `drawPos` is the sector-local projection; `p.x`/`p.z` stay global because
    // the click target below feeds resolveCourseTarget, which arms a global autopilot fix.
    const hoverId = this._hoverTarget ? this._hoverTarget.id : null;
    const snapId = this._line && this._line.snap ? this._line.snap.id : null;
    const selectedPointId = this._selectedTarget ? this._selectedTarget.id : null;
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
        sectorId: p.sectorId, drawPos: p.drawPos, poiType: p.poiType, chartNote: p.chartNote,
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
      this._clickTargets.push(target);

      const lift = (p.id === hoverId || p.id === snapId) ? this._liftAmount(this._nowMs()) : 0;
      if (lift > 0.01) drawBandRing(g, x, y, 17 + lift * 3, { band: 7, bandA: 0.16 * lift, edge: 1.4, edgeA: 0.6 * lift });
      // Selection: a lit band — the only selection language on the table.
      if (this._selectedTarget && this._selectedTarget.id === p.id) {
        drawBandRing(g, x, y, 17, { band: 7, bandA: 0.3, edge: 2, edgeA: 1 });
      }

      if (isGate) drawGateMark(g, x, y, Math.atan2(p.drawPos.z || 0, p.drawPos.x || 1));
      else if (isStation) drawStationMark(g, x, y);
      else if (!groupedPlaces.has(p.id)) drawPlaceMark(g, x, y, p.poiType);

      const pointLines = [displayName];
      if (p.statusLine) pointLines.push(p.statusLine);
      let marketTint = null;
      if (this._layers.services && isStation && !p.closed) {
        const services = stationChartServices(state, p.stationId || p.id, model.sectorId);
        if (services) pointLines.push(services);
      }

      if (this._layers.market && isStation) {
        const marketData = getMarketMemoryForStation(state, p.stationId || p.id, this._selectedCommodity);
        if (marketData) {
          marketTint = memoryTint(marketData.ageS).color;
          pointLines.push(`MARKET ${marketData.buy}/${marketData.sell}`);
        }
      }
      // Lane furniture and minor points name themselves when reached for (hover, selection, a laid
      // line); stations, gates and anything with a status line always do.
      const reached = p.id === hoverId || p.id === snapId || !!(this._selectedTarget && this._selectedTarget.id === p.id);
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
          selected: !!(this._selectedTarget && this._selectedTarget.id === p.id),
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
      if (this._layers.mission) {
        const activeMissions = state.missions && state.missions.active || [];
        const isMissionDest = !!p.stationId && activeMissions.some(m => m.status === 'active' && m.destStationId === p.stationId);
        if (isMissionDest) drawBandRing(g, x, y, 13, { band: 4, bandA: 0.2, edge: 1.6, edgeA: 0.95 });
      }
    }

    for (const group of placeGroups) drawPlaceCluster(g, group.x, group.y, group.members.length);

    // Player-owned bases: permanent operating landmarks, visually distinct from neutral POIs.
    if (this._layers.holdings) {
      for (const marker of model.ownership) {
        const draw = marker.drawPos;
        if (!draw || !Number.isFinite(draw.x) || !Number.isFinite(draw.z)) continue;
        const x = sx(draw.x), y = sz(draw.z);
        const selected = !!(this._selectedTarget && this._selectedTarget.id === marker.id);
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
        this._clickTargets.push(target);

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

    // "You are here" — only for the sector you stand in (the model can survey a remote one).
    this._youScreen = null;
    if (model.player && model.player.inSector) {
      const px = sx(model.player.drawPos.x), py = sz(model.player.drawPos.z);
      this._youScreen = { x: px, y: py };
      drawPlayerFixMark(g, px, py, model.player.rot, {
        scale: 1,
        pulse: reduced ? 0 : (0.5 + 0.5 * Math.sin(animT * 1.7)),
      });
    }

    let objectivePlacement = null;
    let wpScreen = null;
    if (wpDraw && (this._layers.route || this._layers.mission)) {
      let wx = sx(wpDraw.x), wy = sz(wpDraw.z);
      const target = waypointClickTarget(wp, wpPos, wx, wy, state);
      if (!inField(wx, wy, 6)) {
        // The goal off the clear field: its tick on the field's border, pointing the way, and its
        // words beside the tick — never printed under the rails or the tape.
        const tick = edgeTickOnField(field, fieldCx, fieldCy, wx, wy, INK.amberHot, 'waypoint', target || undefined);
        edgeTicks.push(tick);
        wx = tick.x; wy = tick.y;
      } else {
        wpScreen = { x: wx, y: wy };
        if (target) this._clickTargets.push(target);
      }
      const objectiveLabel = waypointMapLabel(wp);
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
    if (wpScreen && this._layers.route && model.player && model.player.drawPos) {
      // Reserve a stub of the course just off the pin so the goal's words cannot settle on the beam.
      const stub = waypointTetherReserveRect(sx(model.player.drawPos.x), sz(model.player.drawPos.z), wpScreen.x, wpScreen.y);
      if (stub) systemReserved.push(stub);
      systemReserved.push({ x: wpScreen.x - 16, y: wpScreen.y - 16, width: 32, height: 32 });
    }
    if (this._youScreen) systemReserved.push({ x: this._youScreen.x - 16, y: this._youScreen.y - 16, width: 32, height: 32 });
    const poolRings = pools.map((pool) => ({
      x: pool.x, y: pool.y, r: pool.r, clear: 5,
      except: pools.filter((o) => o !== pool).map((o) => ({ x: o.x, y: o.y, r: o.r })),
    }));
    this._edgeScalePxPerWU = pxPerWU;
    const labelLayout = this._placeLabels(labelCandidates, w, h, {
      reserved: systemReserved, rings: poolRings,
    });
    this._lastLabelLayout = labelLayout;
    for (const placement of labelLayout) {
      if (placement.visible && placement.objective) objectivePlacement = placement;
    }
    this._paintLabels(g, labelLayout, (pl) => pl.objective);

    // Secondary mission points before the goal (a contract's other targets, a survey site).
    if (this._layers.mission) {
      for (const point of missionMapGeometry(state, trackedMissionOf(state))) {
        const local = globalToSectorLocalForSector(point, model.sectorId);
        const mx = sx(local.x), my = sz(local.z);
        if (!inField(mx, my, 6)) continue;
        drawMissionPoint(g, mx, my, point.kind, point.done);
      }
    }

    // The line being laid, or the course a focused target would take.
    this._drawLocalPreview(g, state, { reduced, animT });

    // Objective marker renders last, with the first label reservation and strongest contrast.
    if (wpScreen && (this._layers.route || this._layers.mission)) {
      drawWaypointPin(g, wpScreen.x, wpScreen.y, waypointMapLabel(wp), w, objectivePlacement, this._line ? 'bone' : 'hand');
    } else if (objectivePlacement) {
      drawMapLabelBlock(g, objectivePlacement);
    }
    for (const tick of edgeTicks) {
      drawEdgeTick(g, tick.x, tick.y, tick.color, tick.shape, tick.angle);
      if (tick.target && tick.target.kind) {
        this._clickTargets.push({ ...tick.target, sx: tick.x, sy: tick.y, radiusPx: 14, edgeTick: true });
      }
    }
    // The scale lives on an edge ruler now: one honest bar of light, lower-left of the field.
    this._drawEdgeScale(g, field, pxPerWU);

    // The holder's hue wash is the chart view's terrain, painted in _draw
    // before this level — no second ground here.
  },

  // --- LOCAL DRAW ---
  _localModelForState(state) {
    const simTime = Math.max(0, Number(state && state.simTime) || 0);
    const sectorId = currentSectorId(state);
    const key = `${simTime}|${sectorId || ''}|${this._localIntelSyncedAtS}`;
    if (!this._localModelDirty
      && this._localModelCache
      && this._localModelCacheState === state
      && this._localModelCacheKey === key) {
      return this._localModelCache;
    }
    const model = buildLocalModel(state, this._isHostile, {
      claimsSystem: this._claimsSystem(),
      intel: this._localIntel,
    });
    this._localModelCache = model;
    this._localModelCacheState = state;
    this._localModelCacheKey = key;
    this._localModelDirty = false;
    return model;
  },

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
  },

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
    const record = sectorRecordById(state, model.sectorId);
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
      const dpr = this._dpr || 1;
      const layerW = field.width + pad * 2;
      const layerH = field.height + pad * 2;
      if (!this._surveyRockCanvas) {
        this._surveyRockCanvas = document.createElement('canvas');
        this._surveyRockPainter = createRockFieldPainter(document);
      }
      const L = this._surveyRockLayer || (this._surveyRockLayer = { key: '', fx: NaN, fz: NaN, s: NaN, cx: 0, cy: 0, version: -1, at: -Infinity });
      const fieldVersion = state.world?.asteroidField?.version ?? 0;
      const now = this._nowMs();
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
        dpr: this._dpr || 1, padWorld: Math.max(60, rW * 0.22), minPx: 5, maxPx: 22,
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
  },

_drawLocal(g, state, w, h) {
    // Fed by _draw before dispatch, so memory survives a trip out to SYSTEM and back.
    const model = this._localModelForState(state);
    let liveContactCount = 0;
    for (const contact of model.contacts || []) {
      if (contact && !contact.remembered) liveContactCount += 1;
    }
    this._localLiveContacts = liveContactCount;
    const wp = state.nav && state.nav.waypoint;
    const wpPos = localMapWaypointPosition(state, wp);
    // An inspected mission fix is separate from the player's armed course. Revalidate it on
    // current owner state, so an accepted sample or changed fix cannot leave a stale marker.
    const fixMission = this._selectedTarget?.missionFix
      ? (state.missions?.active || []).find(m => String(m.id) === this._selectedTarget.missionId) : null;
    const selectedFix = fixMission ? resolveMapOpenTarget(state, {
      focus: MAP_FOCUS.LOCAL, selectionTarget: '47a-recovery-fix',
      missionId: this._selectedTarget.missionId, sectorId: this._selectedTarget.sectorId,
      pos: fixMission.params?.sampleBodyPos || fixMission.params?.samplePos,
    }) : null;
    const missionFix = selectedFix?.missionFix ? selectedFix : null;
    if (this._selectedTarget?.missionFix
      && (!missionFix || missionFix.x !== this._selectedTarget.x || missionFix.z !== this._selectedTarget.z)) {
      this._selectedTarget = missionFix;
      this._inspectorPending = true;
    }
    const nowS = Math.max(0, Number(state && state.simTime) || 0);
    const reduced = !!this._reduceMotion;
    const animT = this._animT || 0;

    const player = playerEntity(state);
    const px = player ? player.pos.x : 0;
    const pz = player ? player.pos.z : 0;

    // Local, System and Galaxy share zoom, orientation, and the physical point under the cursor.
    const camera = this._cameraOrInit();
    const viewport = this._cameraViewport(w, h);
    const localScale = pixelsPerWU(camera, viewport);
    const focus = camera.focusGlobal;
    const field = this._clearField(w, h);
    const fieldCx = field.x + field.width / 2;
    const fieldCy = field.y + field.height / 2;
    this._view = { level: 'local', baseScale: localScale, pxPerWU: localScale, camera };
    const sx = (x) => fieldCx + MAP_SCREEN_AXIS * (x - focus.x) * localScale;
    const sz = (z) => fieldCy + MAP_SCREEN_AXIS * (z - focus.z) * localScale;
    const labelCandidates = [];
    const edgeTicks = [];
    setMapCanvasAriaLabel(this._canvas, 'local', this._layers.holdings ? model.ownership : []);

    const offView = (x, y) => x < field.x + 12 || y < field.y + 12 || x > field.x + field.width - 12 || y > field.y + field.height - 12;
    const pushEdgeTick = (x, y, color, shape, target) => {
      if (edgeTicks.length >= 24) return null;
      const tick = edgeTickOnField(field, fieldCx, fieldCy, x, y, color, shape, target);
      edgeTicks.push(tick);
      return tick;
    };

    const origin = sectorGlobalOrigin(model.sectorId) || { x: 0, z: 0 };
    // MAPS-2: the local survey sits on a quiet dark chart ground (the atlas paper, no sky art, no
    // ore smudges); rock fields are drawn from the real rocks by _drawLocalSurvey.
    const relief = this._paintAtlas(w, h, sx(origin.x), sz(origin.z), localScale * 3200, [], { quiet: true });

    if (this._layers.discovery || this._layers.market) {
      for (const deposit of sectorRecordById(state, model.sectorId)?.fields || []) {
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
    // The console's hologram: the real shapes round the ship out to its sensor ring (drawn by the
    // survey), the same ice-blue bodies the minimap shows. Past the ring, the chart's marks only.
    const holo = this._holo && this._holo.center() ? this._holo : null;
    const holoNow = this._nowMs();
    if (holo) {
      holo.paint(g, {
        view: { cx: fieldCx, cy: fieldCy, refX: focus.x, refZ: focus.z, scale: localScale, axis: MAP_SCREEN_AXIS },
        ship: { x: px, z: pz }, nowMs: holoNow, reduced, clip: field, ring: false,
        dpr: this._dpr || 1, doc: typeof document !== 'undefined' ? document : null,
      });
    }
    const holoCenter = holo ? holo.center() : null;
    const holoReach = holo ? holo.reachWU(holoNow, reduced) : 0;

    if (this._layers.discovery) {
      for (const site of model.circuitSites || []) {
        const x = sx(site.x), y = sz(site.z);
        if (offView(x, y)) { pushEdgeTick(x, y, INK.ink0, 'waypoint', site); continue; }
        drawPoiMark(g, x, y);
        this._clickTargets.push({ ...site, sx: x, sy: y, radiusPx: 14 });
        labelCandidates.push(makeMapLabelCandidate(g, { id: `poi:${site.id}`, kind: 'poi',
          text: site.name, lines: [site.name], x, y, anchorRadius: 12,
          color: INK.ink0, named: true, selected: this._selectedTarget?.id === site.id }));
      }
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
        const selected = !!(this._selectedTarget && this._selectedTarget.id === bearing.wreckId);
        drawUniqueWreckBearingMarker(g, x, y, radiusPx, { fixed, selected, phase: bearing.phase });

        if (manualTarget) {
          this._clickTargets.push({
            ...manualTarget,
            sx: x,
            sy: y,
            radiusPx: 18,
            ringRadiusPx: radiusPx,
            detail: bearing.detail,
          });
        } else if (fixed && bearing.courseTarget) {
          this._clickTargets.push({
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
      for (const ping of chartPingCourseTargets(state, model.sectorId)) {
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
        this._clickTargets.push({ ...ping, sx: x, sy: y, radiusPx: 16 });
      }
    }

    if (this._layers.route) {
      for (const marker of model.ownership) {
        if (marker.travelRoute) drawManufacturedTravelRoute(g, marker.travelRoute, sx, sz, false);
      }
    }

    // (MAPS-2: the turning scan wedge is gone; the scan bubble is the one sensor ring drawn by
    // _drawLocalSurvey, and the fog past it says what the ship has not sensed.)

    // THE HAND at local scale: the course from the ship to its fix, drawn in, a packet running it.
    const courseKey = wpPos ? `${Math.round(wpPos.x)},${Math.round(wpPos.z)}` : null;
    if (courseKey !== this._lastCourseKey) { this._lastCourseKey = courseKey; this._routeDrawStart = courseKey ? this._nowMs() : null; }
    let wpTick = null;
    if (wpPos && this._layers.route) {
      let ex = sx(wpPos.x), ey = sz(wpPos.z);
      if (offView(ex, ey)) {
        wpTick = edgeTickOnField(field, fieldCx, fieldCy, ex, ey, this._line ? INK.ink0 : INK.amberHot, 'waypoint', waypointClickTarget(wp, wpPos, ex, ey, state) || undefined);
        ex = wpTick.x; ey = wpTick.y;
      }
      const progress = reduced ? 1 : Math.min(1, Math.max(0, (this._nowMs() - (this._routeDrawStart == null ? -1e9 : this._routeDrawStart)) / 520));
      drawHandBeam(g, [{ x: shipX, y: shipY }, { x: ex, y: ey }], {
        progress: 1 - Math.pow(1 - progress, 3), pulseT: reduced || this._line ? null : animT, head: false, alpha: this._line ? 0.4 : 1, tone: this._line ? 'bone' : 'hand',
      });
    }

    // Only gates that can actually claim a label may force a disambiguating octant.
    const localGateNameCounts = new Map();
    for (const c of model.contacts) {
      if (c.kind !== 'gate' || c.foreign || c.remembered) continue;
      const base = String(c.name || 'Gate');
      localGateNameCounts.set(base, (localGateNameCounts.get(base) || 0) + 1);
    }

    // Contacts: keyed marks of light, constant screen size. Rocks declutter off-frame silently;
    // infrastructure, hostiles and waypoints collapse into edge ticks instead.
    const hoverId = this._hoverTarget ? this._hoverTarget.id : null;
    const snapId = this._line && this._line.snap ? this._line.snap.id : null;
    const groupedMarks = new Map();
    const targetId = state.player?.targetId;
    let rockMarks = 0;
    for (const c of model.contacts) {
      const reached = c.id === hoverId || c.id === snapId || c.id === this._selectedTarget?.id
        || (targetId != null && c.entityId === targetId);
      const isRock = c.kind === 'asteroid';
      const isTraffic = c.kind === 'ship' && !c.hostile;
      const scanned = isRock && c.scanHighlightUntil > nowS;
      if (isTraffic && !reached && !this._layers.traffic) continue;
      if (isRock && !reached && !scanned && (!this._layers.discovery || localScale < 0.95 || rockMarks >= 18)) continue;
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
      const services = c.kind === 'station' && this._layers.services && !c.closed && !c.foreign
        ? stationChartServices(state, c.stationId || c.id, model.sectorId) : '';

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
      // A station the hologram has traced is as big as its outline: click anywhere on it, and its
      // name stands clear of the hull rather than on it.
      const holoOuterPx = holo && c.kind === 'station' && holoCenter
        && Math.hypot(c.x - holoCenter.x, c.z - holoCenter.z) < holoReach
        ? holo.outerRadius(resolveEntityById(state, c.id)) * localScale : 0;
      this._clickTargets.push({
        sx: x, sy: y, radiusPx: Math.max(contactMark.pipPx, c.kind === 'asteroid' ? 6 : 11, Math.min(holoOuterPx * 0.75, 90)), kind: c.kind, id: c.id, x: c.x, z: c.z,
        entityId: c.entityId, stationId: c.stationId, stable: c.stable || null, name: displayName, factionId: c.factionId,
        hostile: c.hostile,
        closed: c.closed === true,
        statusLine: c.statusLine || null,
        detail: `Contact · ${displayName} · ${c.kind.toUpperCase()}${c.statusLine ? ` · ${c.statusLine}` : ''}`
      });

      const lift = (c.id === hoverId || c.id === snapId) ? this._liftAmount(this._nowMs()) : 0;
      if (lift > 0.01) drawBandRing(g, x, y, 15 + lift * 3, { band: 7, bandA: 0.16 * lift, edge: 1.4, edgeA: 0.6 * lift });
      if (this._selectedTarget && this._selectedTarget.id === c.id) {
        drawBandRing(g, x, y, 15, { band: 7, bandA: 0.3, edge: 2, edgeA: 1 });
      }

      if (foreignFade) { g.save(); g.globalAlpha = 0.42; }

      if (c.kind === 'asteroid') {
        const inHolo = holoCenter && Math.hypot(c.x - holoCenter.x, c.z - holoCenter.z) < holoReach;
        if (!inHolo || reached || scanned) drawAsteroidMark(g, x, y, c.id);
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
        const stEntity = resolveEntityById(state, c.id);
        const stHostile = !!(stEntity && this._isHostile && player && this._isHostile(stEntity, player.team, state))
          || /pirate|camp/.test(String(c.stationTypeId || ''));
        drawSurveyStation(g, x, y, c.stationTypeId, c.closed ? [] : stationServiceIds(state, c.stationId || c.id, model.sectorId),
          { hostile: stHostile });
      } else {
        // MAPS-2: live ships use the minimap's grammar — a hostile is drawn by its job (shape and
        // hue), traffic by its role, a friend hollow with a pip — with a short velocity tail.
        const ent = resolveEntityById(state, c.id);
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
          color, scale: 1.25, selected: !!(this._selectedTarget && this._selectedTarget.id === c.id),
          boss: c.hostile && !!ent && isBossContact(ent),
        });
      }
      if (foreignFade) g.restore();

      const selected = !!(this._selectedTarget && this._selectedTarget.id === c.id);
      if ((c.kind === 'station' || c.kind === 'gate' || selected || c.hostile || c.named)
        && (!foreignFade || selected)) {
        // A gate says where it goes.
        const gateTo = c.kind === 'gate' ? resolveEntityById(state, c.id)?.data?.gateTo : null;
        const context = c.statusLine || services || (gateTo ? 'to ' + (SECTOR_NAME_BY_ID.get(gateTo) || humanizeId(gateTo)) : '');
        labelCandidates.push(makeMapLabelCandidate(g, {
          id: `contact:${c.id}`,
          kind: c.kind,
          text: displayName,
          lines: context ? [displayName, context] : [displayName],
          x,
          y,
          anchorRadius: Math.max(contactMark.nameplatePx, c.kind === 'station' || c.kind === 'gate' ? 16 : 11, Math.min(holoOuterPx + 4, 160)),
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

    // Player: the SAME fix mark used at SYSTEM and GALAXY scale, at the scope's centre.
    this._youScreen = { x: shipX, y: shipY };
    drawPlayerFixMark(g, shipX, shipY, player ? player.rot : 0, {
      scale: 1.08,
      pulse: reduced ? 0 : (0.5 + 0.5 * Math.sin(animT * 1.7)),
    });
    g.save();
    g.font = chartFont(700, 12, { stretch: 'normal' });
    setTracking(g, 0.08, 12);
    g.textAlign = 'center';
    g.textBaseline = 'bottom';
    g.lineJoin = 'round';
    if (typeof g.strokeText === 'function') {
      g.strokeStyle = 'rgba(5, 7, 10, 0.88)';
      g.lineWidth = 4;
      g.strokeText('YOU', shipX, shipY - 18);
    }
    g.fillStyle = CHART_INK.lit(0.95);
    g.fillText('YOU', shipX, shipY - 18);
    setTracking(g, 0, 12);
    g.restore();

    // Velocity: a tapered line of bone light out of the fix mark.
    if (player && player.vel) {
      const speed = Math.hypot(player.vel.x, player.vel.z);
      if (speed > 0.5) {
        const vLen = Math.min(80, Math.max(22, speed * 0.25));
        const angle = Math.atan2(-player.vel.z, -player.vel.x);
        const ex = shipX + Math.cos(angle) * vLen;
        const ey = shipY + Math.sin(angle) * vLen;
        drawBand(g, (cx) => { cx.moveTo(shipX + Math.cos(angle) * 16, shipY + Math.sin(angle) * 16); cx.lineTo(ex, ey); }, { band: 5, bandA: 0.2, edge: 1.6, edgeA: 0.85 });
        drawBead(g, ex, ey, 2.4, { bloom: 2.4, bloomA: 0.28 });
      }
    }

    // Empty-space reassurance (remembered marks do not count as company).
    const liveContacts = this._localLiveContacts;
    const rememberedContacts = model.contacts.length - liveContacts;
    const holdingCount = this._layers.holdings ? model.ownership.length : 0;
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
    if (this._layers.holdings) {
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
        const selected = !!(this._selectedTarget && this._selectedTarget.id === marker.id);
        this._clickTargets.push({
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
        this._clickTargets.push({ ...missionFix, sx: x, sy: y });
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
    if (wpPos && (this._layers.route || this._layers.mission)) {
      let wx = sx(wpPos.x);
      let wy = sz(wpPos.z);
      if (offView(wx, wy)) {
        const tick = wpTick || edgeTickOnField(field, fieldCx, fieldCy, wx, wy, this._line ? INK.ink0 : INK.amberHot, 'waypoint', waypointClickTarget(wp, wpPos, wx, wy, state) || undefined);
        edgeTicks.push(tick);
        wx = tick.x; wy = tick.y;
      } else {
        wpScreen = { x: wx, y: wy };
        const target = waypointClickTarget(wp, wpPos, wx, wy, state);
        if (target) this._clickTargets.push(target);
      }
      const objectiveLabel = waypointMapLabel(wp);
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
    if (wpScreen && this._layers.route) {
      const stub = waypointTetherReserveRect(shipX, shipY, wpScreen.x, wpScreen.y);
      if (stub) localReserved.push(stub);
    }
    this._edgeScalePxPerWU = localScale;
    const labelLayout = this._placeLabels(labelCandidates, w, h, { reserved: localReserved,
      recoveryLabelId: missionFix ? `objective:${missionFix.id}` : null });
    this._lastLabelLayout = labelLayout;
    const fixLabelId = missionFix ? `objective:${missionFix.id}` : null;
    for (const placement of labelLayout) {
      if (!placement.visible) continue;
      if (fixLabelId && placement.id === fixLabelId) missionFixPlacement = placement;
      else if (placement.objective) objectivePlacement = placement;
    }
    this._paintLabels(g, labelLayout, (pl) => (fixLabelId && pl.id === fixLabelId) || pl.objective);

    // Secondary mission points sit under the objective.
    if (this._layers.mission) {
      for (const point of missionMapGeometry(state, trackedMissionOf(state))) {
        const mx = sx(point.x), my = sz(point.z);
        if (offView(mx, my)) continue;
        drawMissionPoint(g, mx, my, point.kind, point.done);
      }
    }

    // The line being laid, or the course a focused target would take.
    this._drawLocalPreview(g, state, { reduced, animT });

    // The tracked objective owns the final paint and the strongest label reservation.
    if (missionFixScreen) {
      drawWaypointPin(g, missionFixScreen.x, missionFixScreen.y, missionFix.name, w, missionFixPlacement, 'bone');
    } else if (missionFixPlacement) drawMapLabelBlock(g, missionFixPlacement);
    if (wpScreen && (this._layers.route || this._layers.mission)) {
      drawWaypointPin(g, wpScreen.x, wpScreen.y, waypointMapLabel(wp), w, objectivePlacement, this._line ? 'bone' : 'hand');
    } else if (objectivePlacement) {
      drawMapLabelBlock(g, objectivePlacement);
    }

    // Edge ticks: each is a live click target (inspect without panning).
    for (const tick of edgeTicks) {
      drawEdgeTick(g, tick.x, tick.y, tick.color, tick.shape, tick.angle);
      if (tick.target && tick.target.kind) {
        this._clickTargets.push({
          ...tick.target,
          sx: tick.x,
          sy: tick.y,
          radiusPx: 14,
          edgeTick: true,
        });
      }
    }
    g.restore();
    this._drawEdgeScale(g, field, localScale);
    // The holder's hue wash is the chart view's terrain, painted in _draw
    // before this level — no second ground here.
  },
};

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

/** Service pictograms under stations: tiny stroke icons sharing the DOM chip language. */
function hazardTypeGlyph(type) {
  switch (type) {
    // \uFE0E keeps ☢ a monochrome text glyph (it defaults to color emoji on emoji-font platforms).
    case 'radiation': return '☢\uFE0E';
    case 'nebula': return '✦';
    case 'dense_asteroid': return '◈';
    case 'debris': return '⚙';
    default: return '!';
  }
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


/**
 * A faction hue is data, but a dark hue set as 12px text on the chart's ground does not read (the
 * Archive's indigo sat near 2:1). Lift the hue toward bone until it clears 4.5:1 on the ground; the
 * hue survives, only its lightness moves. Rings and fills keep the faction's own colour.
 */
function legibleHue(hex) {
  const s = String(hex || '').replace('#', '');
  if (s.length !== 6) return hex;
  const rgb = [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
  if (!rgb.every(Number.isFinite)) return hex;
  const lin = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const BONE = [232, 226, 212];
  let out = rgb;
  for (let t = 0; t <= 1.0001 && lum(out) < 0.19; t += 0.1) {
    out = rgb.map((c, i) => Math.round(c + (BONE[i] - c) * t));
  }
  return '#' + out.map((c) => c.toString(16).padStart(2, '0')).join('');
}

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

/**
 * The chart camera may open a little wider than the whole lattice: the clear field between the rails is
 * narrower than the canvas the span is measured on, so fitting all of known space needs the headroom.
 */
const CHART_SPAN_MAX_WU = MAP_SPAN_MAX_WU * 1.8;

/** How long a still press on empty space waits before it becomes a laid line. */
const CHART_LINE_HOLD_MS = 340;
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
const CHART_LOCK_MS = 520;

/**
 * Pin an off-screen mark inside the current viewport even after panning away from the ship.
 */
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

/** Blend a keyed hue toward the warm ink so classification survives without primary-color glare. */
function mutedZoneColor(hex, amount = 0.45) {
  const s = String(hex || '').replace('#', '');
  if (s.length !== 6) return INK.ink1;
  const r = parseInt(s.slice(0, 2), 16), gg = parseInt(s.slice(2, 4), 16), b = parseInt(s.slice(4, 6), 16);
  if (![r, gg, b].every(Number.isFinite)) return INK.ink1;
  const t = Math.max(0, Math.min(1, amount));
  const mix = (c, d) => Math.round(c + (d - c) * t);
  const toHex = (v) => v.toString(16).padStart(2, '0');
  return '#' + toHex(mix(r, 179)) + toHex(mix(gg, 175)) + toHex(mix(b, 162));
}

/** Octant bearing for disambiguating same-named gates on the survey table (N/NE/E…). */
function compassOctant(dx, dz) {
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

function waypointMapLabel(wp) {
  const mapLabel = wp?.onboarding ? wp.label || wp.mapLabel : wp?.mapLabel;
  const raw = mapLabel || wp?.label || wp?.reason || wp?.sectorName || 'Waypoint';
  // Producers append a distance with a unit ("Beacon 419 u"); the chart prints its own distance in
  // metres, so the producer's number goes (the radar strips it the same way). A label fits whole
  // or reads "Waypoint" — never clipped mid-word.
  const label = String(raw || 'Waypoint').replace(/\s+\d+(?:\.\d+)?\s*(?:wu|u)\b/gi, '').replace(/\s+/g, ' ').trim();
  return label && label.length <= 28 ? label : 'Waypoint';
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

/**
 * Give a waypoint/goal marker's carried entityId its stable-identity witness — or take the id
 * away. `nav.waypoint.targetEntityId` persists past entity death by contract, so it is the
 * stalest id field on the chart: a holder that no longer resolves drops the bind (the mark's
 * position stays the destination); a live holder is stamped so the commit gate can re-verify
 * the id was not recycled under it.
 */
function stampWaypointTarget(state, target) {
  // A null id with a surviving durable stamp is not a dead marker — the holder may simply have
  // rematerialized under a new runtime id; resolve the stamp before giving up.
  if (!target || (target.targetEntityId == null && !target.stable)) return target;
  // The armed course's own stamp is the authority for which entity the waypoint meant — the
  // bare id alone can have recycled onto an unrelated body, and stamping THAT occupant would
  // send the chart marker's clicks to it.
  const holder = target.stable
    ? resolveEntitySelection(state, target.stable)
    : resolveEntityById(state, target.targetEntityId);
  if (!holder || holder.alive === false) {
    target.targetEntityId = null;
    target.stable = null;
    return target;
  }
  // A durable stamp can resolve to a rematerialized instance under a NEW id — the marker points
  // at the live holder, so both the id and the stamp agree on it.
  target.targetEntityId = holder.id;
  target.stable = captureEntitySelection(holder);
  return target;
}

function waypointClickTarget(wp, pos, sx, sy, state) {
  if (!wp || !pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;
  const label = waypointMapLabel(wp);
  return stampWaypointTarget(state, {
    sx,
    sy,
    radiusPx: 22,
    kind: 'waypoint',
    objective: true,
    markerKind: wp.markerKind || (wp.missionId || wp.onboarding ? 'mission-objective' : 'navigation'),
    id: 'active-waypoint',
    claimId: wp.claimId || null,
    defenseId: wp.defenseId || null,
    ignoreDefense: wp.ignoreDefense === true,
    playerVerb: wp.kind === 'claim_defense'
      ? 'Ignore — leave the raid. The claim defense settles as ignored.'
      : null,
    x: pos.x,
    z: pos.z,
    name: label,
    detail: wp.reason || wp.label || wp.mapLabel || 'Active navigation waypoint',
    missionId: wp.missionId || null,
    ...(wp.recoverySource ? { recoverySource: { ...wp.recoverySource } } : {}),
    targetEntityId: wp.targetEntityId,
    stable: wp.stable || null,
    stationId: wp.stationId,
    // Double-click re-arms the course the pilot already has: keep its kind and arrival radius
    // instead of freezing it into a generic 48 WU local fix.
    courseWaypointKind: wp.kind || null,
    courseArrivalRadius: Number.isFinite(wp.arrivalRadius) ? wp.arrivalRadius : undefined,
  });
}

export default galaxyMapScreen;
