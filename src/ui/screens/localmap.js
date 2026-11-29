// Local system map screen (spec §11.1 / INTEGRATION_MAP §7.2).
//
// The third navigation scale, distinct from:
//   • tactical radar (radar.js) — near-field combat contacts in the HUD corner;
//   • nav chart (starmap.js) — inter-system topology.
// This is the LOCAL/system view: the player's current playable system with stations, gates,
// remembered contacts (with confidence + age decay), and mission landmarks. It is fed by the
// generated LocalSpaceIntel model (localSpaceMapModel.js) — the same pure model used by the
// flight-computer telemetry and the deterministic flightV3 spec — so the module is now live,
// not test-only.
//
// Opened with the local-map binding (N by default). Canvas is DPI-scaled like the radar. Purely
// read-only over movement/combat state (§0.6); explicit route cards can set the nav waypoint.
import { formatCredits } from '../../core/numberFormat.js';
import { LocalSpaceIntel, rankTradeRoutes } from '../navigation/localSpaceMapModel.js';
import { chartMarkSizes } from '../../data/modelTruth.js';
import { COMMODITIES } from '../../data/commodities.js';
import { asteroidScanGlyph } from '../../data/mining.js';
import { STORY_BEATS } from '../../data/missions.js';
import { SECTORS } from '../../data/sectors.js';
import { BINDINGS } from '../bindings.js';
import { applyTradeNavigation } from '../market/tradeLogic.js';
import { isHostileToPlayer } from '../../systems/scanner.js';
import { sectorSignalFor, effectiveDangerTierFor } from '../../systems/sectorSim.js';
import { resolveWaypointPresentationPosition } from '../navigationWaypoint.js';
import { canvasFont, canvasFonts, invalidateCanvasFonts } from '../canvasFonts.js';
import { drawGlyph, glyphSvg } from '../glyphs.js';
import { injectOrrery } from '../orrery/tokens.js';
import { indexedShipLikeScan, indexedTypeScan } from '../../world/livingWorldViews.js';
import { objectiveText } from './missionLog.js';
import { formatDistance } from '../units.js';
import { requestUiFrame, cancelUiFrame } from '../uiFrameClock.js';

// Friendly commodity/station names for the route panel (single source: the data catalogs).
const COMM_NAME = new Map(COMMODITIES.map((c) => [c.id, c.name]));
const SECTOR_NAME = new Map(SECTORS.map((s) => [s.id, s.name]));
const EMPTY_ROUTES = Object.freeze([]);
const EMPTY_GEOMETRY = Object.freeze([]);

// INF-054 label/hit grammar. In a dense cluster (the starting system parks three stations and the
// mission diamond within a few hundred wu) every label used to draw at the same offset, and a
// click grabbed whichever overlapping hit-circle CENTER was nearest — autopilot to a rock whose
// label was not even the one on screen. Labels now place greedily in priority order (objective
// first, stations, hostiles, ships; asteroids never label), stable by draw order within a tier,
// and the click resolver shares that priority so a click picks the candidate the player can SEE.
export function labelPriority(kind, hostile = false) {
  if (kind === 'waypoint') return 0;
  if (kind === 'station' || kind === 'gate') return 1;
  if (kind === 'hostile' || hostile) return 2;
  if (kind === 'asteroid') return 4;
  return 3;
}

// FB-035 — the plan's single reader path: the anchor entity carries the stamped zoneId
// (livingPoiBehaviors writes entity.data.poiBehavior once) and state.world.poiReadouts holds
// the live row keyed by zoneId, so progress stays fresh with no subscription. An absent stamp
// or empty bag means the POI is dormant and the marker stays quiet.
export function poiReadoutForEntity(state, entity) {
  const stamped = entity && entity.data && entity.data.poiBehavior;
  if (!stamped || stamped.zoneId == null) return null;
  const published = state && state.world && state.world.poiReadouts;
  return (published && published[stamped.zoneId]) || null;
}

function labelRectsOverlap(a, b, pad) {
  return a.x < b.x + b.w + pad && a.x + a.w + pad > b.x
    && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
}

/**
 * INF-055 view focus. The old view pinned the PLAYER to the screen center, so every wheel step
 * scaled around the ship and the station under the cursor slid away while you zoomed onto it.
 * The view now keeps a world-space focus: with an anchor (the world point under the cursor when
 * the wheel moved, plus that cursor pixel), the focus re-derives each eased frame so the anchored
 * point stays under the cursor at the CURRENT scale — through the whole 150 ms ease, a DPI change,
 * or a viewport resize (center moves, anchor pixel holds). Without an anchor the view rests on
 * the ship, which is also what a center-anchored (keyboard/controller) zoom keeps. The focus is
 * clamped so the ship marker can never leave the plate — there is no pan verb to recover it.
 */
export function anchoredZoomFocus(anchor, playerPos, center, scale, marginPx = 24) {
  let fx;
  let fz;
  if (anchor && scale > 0) {
    fx = anchor.world.x + (anchor.screen.x - center.x) / scale;
    fz = anchor.world.z + (anchor.screen.y - center.y) / scale;
  } else {
    fx = playerPos.x;
    fz = playerPos.z;
  }
  const maxOffX = Math.max(0, center.x - marginPx) / Math.max(scale, 1e-6);
  const maxOffZ = Math.max(0, center.y - marginPx) / Math.max(scale, 1e-6);
  fx = Math.max(playerPos.x - maxOffX, Math.min(playerPos.x + maxOffX, fx));
  fz = Math.max(playerPos.z - maxOffZ, Math.min(playerPos.z + maxOffZ, fz));
  return { x: fx, z: fz };
}

/**
 * INF-057 map context memory. The view used to reset to zoom 1 on every open, so an accidental
 * close threw away the inspection; and nothing keyed the memory to a sector, so a camera carried
 * from Helios would resurface in Ceres. The bag is the screenMemory contract: flat primitives
 * only, keyed by the sector the context belongs to. Restore applies ONLY when the saved sector is
 * the sector the player is still in — a genuine location change reframes to the authored defaults
 * (ship-centered, zoom 1). The anchor restores too, so the view re-derives the same inspected
 * point; the ship-visibility clamp keeps even a stale anchor recoverable.
 */
export function mapZoomMemoryPatch(zoom, anchor, sectorId) {
  return {
    sectorId: sectorId || '',
    zoom: Number.isFinite(Number(zoom)) && Number(zoom) > 0 ? Number(zoom) : 1,
    anchorWx: anchor ? anchor.world.x : null,
    anchorWz: anchor ? anchor.world.z : null,
    anchorSx: anchor ? anchor.screen.x : null,
    anchorSy: anchor ? anchor.screen.y : null,
  };
}

export function restoreMapZoomMemory(bag, currentSectorId) {
  const fresh = { zoom: 1, anchor: null };
  if (!bag || !bag.sectorId || bag.sectorId !== currentSectorId) return fresh;
  const zoom = Number(bag.zoom);
  const out = { zoom: Number.isFinite(zoom) && zoom > 0 ? zoom : 1, anchor: null };
  // null/undefined are NOT numbers here: Number(null) is 0, which would silently place a
  // half-written anchor at the origin. Every coordinate must be a real finite number.
  const real = (n) => n != null && Number.isFinite(Number(n));
  if ([bag.anchorWx, bag.anchorWz, bag.anchorSx, bag.anchorSy].every(real)) {
    out.anchor = {
      world: { x: Number(bag.anchorWx), z: Number(bag.anchorWz) },
      screen: { x: Number(bag.anchorSx), y: Number(bag.anchorSy) },
    };
  }
  return out;
}

/**
 * Greedy label placement. `jobs` is any array of {x, y, dx, text, font, priority}; `measure`
 * returns a pixel width for (text, font). Higher-priority jobs claim their spot first; within a
 * tier the incoming order (the map model's stable sort) decides, so the same world state always
 * produces the same visible set. Returns an array parallel to `jobs`: the placed rect, or null
 * where the label was suppressed as an overlap.
 */
export function placeMapLabels(jobs, measure) {
  const order = [];
  for (let seq = 0; seq < jobs.length; seq++) order.push(seq);
  order.sort((a, b) => {
    const ja = jobs[a];
    const jb = jobs[b];
    if (ja.priority !== jb.priority) return ja.priority - jb.priority;
    return a - b;
  });
  const placed = [];
  const rects = new Array(jobs.length).fill(null);
  for (const seq of order) {
    const job = jobs[seq];
    if (!job || !job.text) continue;
    const width = measure(job.text, job.font);
    if (!(width > 0)) continue;
    const rect = {
      x: job.x + (job.dx != null ? job.dx : 8),
      y: job.y - 8,
      w: width + 4,
      h: 16,
    };
    let collide = false;
    for (const r of placed) {
      if (labelRectsOverlap(rect, r, 2)) { collide = true; break; }
    }
    if (collide) continue;
    placed.push(rect);
    rects[seq] = rect;
  }
  return rects;
}

/**
 * Click resolution over the frame's collected hit targets. A candidate counts when the point is
 * inside its marker circle OR inside its displayed label rect; among candidates the shared label
 * priority wins, then the nearer marker center. This is what makes a click choose the displayed
 * candidate instead of a hidden overlapping hit circle.
 */
export function pickClickTarget(targets, sx, sy) {
  let best = null;
  let bestPriority = Infinity;
  let bestD2 = Infinity;
  for (const t of targets || []) {
    const dx = sx - t.sx;
    const dy = sy - t.sy;
    const d2 = dx * dx + dy * dy;
    const radius = t.radiusPx || 14;
    let within = d2 <= radius * radius;
    if (!within && t.labelRect) {
      const lr = t.labelRect;
      within = sx >= lr.x && sx <= lr.x + lr.w && sy >= lr.y && sy <= lr.y + lr.h;
    }
    if (!within) continue;
    const priority = t.priority != null ? t.priority : 3;
    if (!best || priority < bestPriority || (priority === bestPriority && d2 < bestD2)) {
      best = t;
      bestPriority = priority;
      bestD2 = d2;
    }
  }
  return best;
}

// The scan ping is the sweep's answer, not a decoration: the map draws it, the legend names it,
// so a click on it must set course TO it (named, not a bare "Map fix"). Same contract the
// scanner readouts teach ("Track the source"): the local map is where tracking is one click.
// Marks are picked for the CURRENT sector only. The system chart and the radar set the same
// named course through chartPingCourseTargets and radarDialCourse.
// Downstream the click flows through world._onSetCourse's pos-branch (src/systems/world.js:5312),
// which takes waypointKind verbatim (:5326); no sim-side change was needed.
export const PING_COURSE_LABEL = 'Unresolved contact';

export function pingOverlayMarks(state, wx, wz) {
  const marks = [];
  const sectorId = state && state.world && state.world.currentSectorId;
  const pings = sectorId && state.world.scanPings && state.world.scanPings[sectorId];
  if (!Array.isArray(pings)) return marks;
  for (const ping of pings) {
    if (!ping || !ping.pos) continue;
    const x = wx(ping.pos.x);
    const y = wz(ping.pos.z);
    marks.push({
      x, y,
      target: {
        sx: x, sy: y, radiusPx: 16,
        targetEntityId: ping.id,
        pos: { x: ping.pos.x, z: ping.pos.z },
        label: PING_COURSE_LABEL,
        kind: 'ping',
        arrivalRadius: 44,
        priority: labelPriority('ping'),
      },
    });
  }
  return marks;
}

const LOCALMAP_STYLE = `
#sf-localmap {
  position: absolute; inset: 0; display: flex; flex-direction: column;
  background: var(--dp-field, var(--sf-surface)); color: var(--dp-ink, var(--sf-paper));
  font-family: var(--dp-face-read, var(--sf-body-face)); font-size: 14px;
  padding-left: var(--sf-safe-inset-x); padding-right: var(--sf-safe-inset-x);
}
#sf-localmap .sf-fig,
#sf-localmap .lm-route-profit,
#sf-localmap .lm-objective-meta {
  font-family: var(--sf-data-face); font-weight: 500; font-variant-numeric: tabular-nums;
  font-size: 13px; letter-spacing: 0;
}
/* The head stands on the field, its bottom edge the one rule (ORRERY §3.1, pinned by INST-15). */
#sf-localmap .lm-head {
  display: flex; align-items: center; justify-content: space-between;
  padding: var(--sp-3) var(--sp-4); border-bottom: 1px solid var(--dp-rule, var(--sf-edge));
  background: var(--dp-field, color-mix(in srgb, var(--sf-surface) 92%, transparent));
}
#sf-localmap .lm-title {
  font-family: var(--dp-face-etch, var(--sf-subhead-face)); font-weight: 600; font-size: 12px;
  letter-spacing: var(--sf-track-micro); text-transform: uppercase; color: var(--dp-ink-dim, var(--sf-calm));
  display: flex; align-items: center; gap: 8px;
}
#sf-localmap .lm-title::before {
  content: ''; display: inline-block; width: 3px; height: 12px; background: var(--dp-line-hi, var(--sf-edge)); border-radius: 0;
}
#sf-localmap .lm-scale {
  font-family: var(--dp-face-read, var(--sf-body-face)); font-size: 13px; color: var(--dp-ink-mute, var(--sf-calm)); margin-top: var(--sp-1);
}
/* CLOSE: the deckplate ghost key (pinned) dressed in the etched label role. A field ghost at
   rest — the border track stays for the pinned lamp hover signal, but no rectangle shows. */
#sf-localmap .lm-close {
  background: var(--dp-field-ink, color-mix(in srgb, var(--sf-calm) 8%, transparent));
  border: 1px solid transparent; color: var(--dp-ink, var(--sf-paper));
  min-height: 40px; padding: var(--sp-2) var(--sp-3); cursor: pointer; border-radius: 0;
  font-family: var(--dp-face-etch, var(--sf-subhead-face)); font-weight: 600; font-size: 12px;
  letter-spacing: var(--sf-track-micro); text-transform: uppercase;
  transition: color 160ms var(--dp-ease-out, ease-out), border-color 160ms var(--dp-ease-out, ease-out), background-color 160ms var(--dp-ease-out, ease-out);
}
#sf-localmap .lm-close:hover {
  border-color: var(--dp-lamp, var(--sf-you)); color: var(--dp-lamp-hot, var(--sf-you));
  background: var(--dp-field-ink-hi, color-mix(in srgb, var(--sf-you) 12%, transparent));
}
#sf-localmap .lm-close:active {
  translate: 0 1px;
}
#sf-localmap .lm-close:focus-visible {
  outline: 2px solid var(--dp-line-hi, var(--sf-edge)); outline-offset: 2px; color: var(--dp-ink, var(--sf-paper));
}
#sf-localmap .lm-body { flex: 1; position: relative; min-height: 0; }
#sf-localmap canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; cursor: crosshair; }
/* The legend is a foot veil, its top edge dissolved — no box, no border. */
#sf-localmap .lm-legend {
  position: absolute; left: 0; right: 0; bottom: 0; display: flex; flex-wrap: wrap; align-items: center;
  column-gap: var(--sp-3); row-gap: var(--sp-1);
  font-family: var(--dp-face-etch, var(--sf-subhead-face)); font-weight: 600; font-size: 12px;
  letter-spacing: var(--sf-track-micro); text-transform: uppercase; color: var(--dp-ink, var(--sf-paper));
  background: var(--dp-field, color-mix(in srgb, var(--sf-surface) 88%, transparent));
  padding: var(--sp-4) var(--sp-4) var(--sp-3); line-height: 1.5;
  text-shadow: var(--dp-text-legible, none);
  -webkit-mask-image: linear-gradient(180deg, transparent 0, rgb(0 0 0) 18px); mask-image: linear-gradient(180deg, transparent 0, rgb(0 0 0) 18px);
  animation: orr-rise 420ms var(--dp-ease-out, ease-out) both; animation-delay: 300ms;
}
#sf-localmap .lm-legend .lm-mark { width: 14px; height: 14px; vertical-align: -2px; }
#sf-localmap .lm-legend .lm-mark--foe { color: var(--dp-danger, var(--sf-foe)); }
#sf-localmap .lm-legend .lm-mark--goal { color: var(--dp-ice, var(--sf-calm)); }
/* The routes ladder: a field with corner ticks (glass never has a border). */
#sf-localmap .lm-routes {
  position: absolute; right: var(--sp-3); top: var(--sp-3); width: 250px; max-height: 60%; overflow-y: auto;
  background: var(--dp-field, color-mix(in srgb, var(--sf-surface) 88%, transparent));
  padding: var(--sp-2) var(--sp-3); font-family: var(--dp-face-read, var(--sf-body-face)); font-size: 13px; color: var(--dp-ink, var(--sf-paper));
  scrollbar-width: thin; scrollbar-color: var(--dp-rule-hi, color-mix(in srgb, var(--sf-calm) 25%, transparent)) transparent;
}
/* Corner ticks are the glass edge (glass never has a border). The ticked panels position
   themselves (.lm-objective / .lm-routes are absolute); this only paints their corners. */
#sf-localmap .lm-ticked::after {
  content: ''; position: absolute; inset: 0; pointer-events: none;
  background:
    linear-gradient(var(--dp-line-hi, var(--sf-edge)), var(--dp-line-hi, var(--sf-edge))) 0 0 / 16px 1px no-repeat,
    linear-gradient(var(--dp-line-hi, var(--sf-edge)), var(--dp-line-hi, var(--sf-edge))) 0 0 / 1px 16px no-repeat,
    linear-gradient(var(--dp-line-hi, var(--sf-edge)), var(--dp-line-hi, var(--sf-edge))) 100% 100% / 16px 1px no-repeat,
    linear-gradient(var(--dp-line-hi, var(--sf-edge)), var(--dp-line-hi, var(--sf-edge))) 100% 100% / 1px 16px no-repeat;
}
#sf-localmap .lm-routes h4 {
  margin: 0 0 var(--sp-2) 0; font-family: var(--dp-face-etch, var(--sf-subhead-face)); font-weight: 600; font-size: 12px;
  letter-spacing: var(--sf-track-micro); text-transform: uppercase; color: var(--dp-ink-dim, var(--sf-calm));
  display: flex; justify-content: space-between; align-items: baseline; gap: var(--sp-2);
}
#sf-localmap .lm-route {
  display: block; width: 100%; text-align: left; background: transparent; color: inherit;
  border: 0; border-bottom: 1px solid var(--dp-rule, var(--sf-edge)); padding: var(--sp-2) 4px; line-height: 1.4; cursor: pointer;
  font-family: var(--dp-face-read, var(--sf-body-face)); font-size: 13px; border-radius: 0;
  transition: color 160ms var(--dp-ease-out, ease-out), background-color 160ms var(--dp-ease-out, ease-out);
}
#sf-localmap .lm-route:last-child { border-bottom: none; }
#sf-localmap .lm-route:hover {
  background: var(--dp-field-ink-hi, color-mix(in srgb, var(--sf-calm) 14%, transparent)); color: var(--dp-ink, var(--sf-paper));
}
#sf-localmap .lm-route:focus-visible {
  outline: 2px solid var(--dp-line-hi, var(--sf-edge)); outline-offset: -2px;
  background: var(--dp-field-ink-hi, color-mix(in srgb, var(--sf-calm) 14%, transparent)); color: var(--dp-ink, var(--sf-paper));
}
#sf-localmap .lm-route:active {
  translate: 0 1px;
}
#sf-localmap .lm-route .lm-route-hdr { display: flex; justify-content: space-between; gap: var(--sp-2); }
#sf-localmap .lm-route .lm-route-comm { color: var(--dp-ink-dim, var(--sf-calm)); }
#sf-localmap .lm-route .lm-route-profit { color: var(--dp-lamp, var(--sf-goal)); }
#sf-localmap .lm-route .lm-route-path { color: var(--dp-ink-mute, var(--sf-calm)); }
#sf-localmap .lm-route .lm-route-meta { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-top: 2px; color: var(--dp-ink-mute, var(--sf-calm)); }
#sf-localmap .lm-route .lm-route-action {
  margin-top: 2px; color: var(--dp-ink, var(--sf-paper)); font-family: var(--dp-face-etch, var(--sf-subhead-face)); font-weight: 600;
  font-size: 12px; letter-spacing: var(--sf-track-micro); text-transform: uppercase;
}
#sf-localmap .lm-route .lm-route-stale { color: var(--dp-danger, var(--sf-foe)); font-size: 13px; }
#sf-localmap .lm-routes-empty { color: var(--dp-ink-dim, var(--sf-calm)); }
/* The objective: glass with corner ticks; the amber kicker is the screen's one warm leader. */
#sf-localmap .lm-objective {
  position: absolute; left: var(--sp-3); top: var(--sp-3); width: min(340px, calc(100% - 290px)); min-width: 230px;
  background: var(--dp-field, color-mix(in srgb, var(--sf-surface) 88%, transparent));
  border: 0; border-radius: 0; padding: var(--sp-2) var(--sp-3); color: var(--dp-ink, var(--sf-paper));
}
#sf-localmap .lm-objective[hidden] { display: none; }
#sf-localmap .lm-objective-k {
  color: var(--dp-lamp, var(--sf-goal)); font-family: var(--dp-face-etch, var(--sf-subhead-face)); font-weight: 600; font-size: 12px;
  letter-spacing: var(--sf-track-micro); text-transform: uppercase;
}
#sf-localmap .lm-objective-title {
  margin-top: var(--sp-1); font-family: var(--dp-face-display, var(--sf-display-face)); font-weight: 800; font-stretch: 125%; font-size: 28px;
  line-height: 1.05; color: var(--dp-ink, var(--sf-paper)); letter-spacing: -0.01em; text-transform: none; overflow-wrap: anywhere;
}
#sf-localmap .lm-objective-body {
  margin-top: var(--sp-1); font-family: var(--dp-face-read, var(--sf-body-face)); font-size: 14px; color: var(--dp-ink-dim, var(--sf-calm)); line-height: 1.45;
}
#sf-localmap .lm-objective-meta { display: flex; gap: var(--sp-3); flex-wrap: wrap; margin-top: var(--sp-2); color: var(--dp-ink-mute, var(--sf-calm)); }
#sf-localmap .lm-objective-meta .hot { color: var(--dp-phos, var(--sf-you)); }
@media (max-width: 760px) {
  #sf-localmap .lm-objective { left: var(--sp-2); right: var(--sp-2); top: 58px; width: auto; max-width: none; min-width: 0; }
  #sf-localmap .lm-routes { right: var(--sp-2); left: var(--sp-2); top: auto; bottom: 54px; width: auto; max-height: 25%; }
}
/* The legend wraps to three rows on a phone-width window; the routes ladder must stand above all of them. */
@media (max-width: 560px) {
  #sf-localmap .lm-routes { bottom: 86px; max-height: 20%; }
}
@media (prefers-reduced-motion: reduce) {
  #sf-localmap, #sf-localmap * { animation: none; transition: none; }
}
/* the game's own reduce setting (html.sf-reduce-motion), not just the OS hint (ORRERY §3.5) */
html.sf-reduce-motion #sf-localmap .lm-legend, html.sf-reduce-motion #sf-localmap .orr-rise { animation: none; }
@media (forced-colors: active) {
  #sf-localmap, #sf-localmap .lm-objective, #sf-localmap .lm-routes, #sf-localmap .lm-legend {
    background: Canvas; color: CanvasText; border-color: CanvasText;
  }
}
`;

let _styleInjected = false;
function injectStyle() {
  if (_styleInjected) return;
  const s = document.createElement('style');
  s.id = 'sf-localmap-style';
  s.textContent = LOCALMAP_STYLE;
  document.head.appendChild(s);
  _styleInjected = true;
}

function canvasRoles() {
  const fallback = { you: '#4fbf8f', foe: '#ff5470', goal: '#ffb347', calm: '#84a0c8', paper: '#d3e6ff', surface: '#0b1220', edge: '#1d3350', motion: '#84a0c8', void: '#0b1220' };
  if (typeof document === 'undefined' || !document.documentElement) return fallback;
  let cs;
  try { cs = getComputedStyle(document.documentElement); } catch { return fallback; }
  const read = (name, fb) => ((cs.getPropertyValue(name) || '').trim() || fb);
  return {
    you: read('--dp-phos', read('--sf-you', fallback.you)),
    foe: read('--dp-danger', read('--sf-foe', fallback.foe)),
    goal: read('--dp-lamp', read('--sf-goal', fallback.goal)),
    calm: read('--dp-ink-dim', read('--sf-calm', fallback.calm)),
    paper: read('--dp-ink', read('--sf-paper', fallback.paper)),
    surface: read('--dp-field', read('--sf-surface', fallback.surface)),
    edge: read('--dp-rule', read('--sf-edge', fallback.edge)),
    // data in motion only (ORRERY §3.3): scan highlights, unresolved contacts, live pulses
    motion: read('--dp-ice', fallback.motion),
    // the deep veil the instrument draws over the world — the chart has no plate
    void: read('--dp-void', fallback.void),
  };
}

function paint(hex, a) {
  if (a == null || a >= 1) return hex;
  const n = String(hex || '').replace('#', '');
  if (n.length < 6) return hex;
  const r = parseInt(n.slice(0, 2), 16);
  const g = parseInt(n.slice(2, 4), 16);
  const b = parseInt(n.slice(4, 6), 16);
  if (![r, g, b].every(Number.isFinite)) return hex;
  return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
}

// matchMedia() allocates a new MediaQueryList per call and the RAF loop asks every frame; one
// cached list keeps answering `.matches` live for free.
let _reduceMotionMql;
function prefersReducedMotion() {
  if (typeof document !== 'undefined' && document.documentElement
    && document.documentElement.classList.contains('sf-reduce-motion')) return true;
  try {
    if (typeof matchMedia !== 'function') return false;
    if (_reduceMotionMql === undefined) _reduceMotionMql = matchMedia('(prefers-reduced-motion: reduce)');
    return !!(_reduceMotionMql && _reduceMotionMql.matches);
  } catch { return false; }
}

// One LocalSpaceIntel per session (survives open/close). Confidence + contact age persists, so a
// contact that left sensor range is still remembered (fading) when the map reopens.
let _intel = null;
function intel() {
  if (!_intel) _intel = new LocalSpaceIntel();
  return _intel;
}

// Session-singleton accessor so the deterministic feed path can be driven and read without a
// mounted screen (focused instrument tests, telemetry probes).
export function localMapIntel() { return intel(); }

// Legend marks quote the exact shapes the chart above draws — station = filled berth circle,
// gate = open diamond, contacts = heading triangles with the IFF carried by the fill state
// (hostile solid, friendly hollow — the securityPips channel; hue only reinforces, same as the
// canvas), asteroid = micro dot, scan ping = the shared dashed unknown glyph. Same
// 24-grid / 1.6-stroke / currentColor grammar as glyphs.js; static strings, safe for innerHTML.
function lmMarkSvg(inner, cls = 'lm-mark') {
  return `<svg class="${cls}" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">${inner}</svg>`;
}
const LM_LEGEND_MARKS = {
  station: lmMarkSvg('<circle cx="12" cy="12" r="7.5" fill="currentColor"/>'),
  gate: lmMarkSvg('<path d="M12 4 20 12 12 20 4 12Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'),
  // The canvas draws hostile contacts solid and friendly contacts hollow (one heading triangle,
  // fill state = the IFF channel); these quote that pair exactly, hue class on top.
  hostile: lmMarkSvg('<path d="M12 4.5 20 19H4Z" fill="currentColor"/>'),
  friendly: lmMarkSvg('<path d="M12 4.5 20 19H4Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'),
  asteroid: lmMarkSvg('<circle cx="12" cy="12" r="4" fill="currentColor"/>'),
  ping: glyphSvg('unknown', 14, 'lm-mark lm-mark--goal'),
};

// The legend names the ping the same way a click does (PING_COURSE_LABEL). The sentence is
// static markup, so mount interpolates it once into the lm-legend div.
export function localMapLegendText() {
  return `${LM_LEGEND_MARKS.station} STATION · ${LM_LEGEND_MARKS.gate} GATE · ${LM_LEGEND_MARKS.hostile} HOSTILE · ${LM_LEGEND_MARKS.friendly} FRIENDLY · ${LM_LEGEND_MARKS.asteroid} ASTEROID · ${LM_LEGEND_MARKS.ping} ${PING_COURSE_LABEL} · Zoom: [Scroll Wheel]`;
}

export const localmapScreen = {
  id: 'localmap',
  _ctx: null,
  _root: null,
  _body: null,
  _canvas: null,
  _g: null,
  _routesPanel: null,
  _objectivePanel: null,
  _ro: null,
  _visible: false,
  _animFrame: null,
  _lastFrameAt: 0,
  _dpr: 1,
  _lastCanvasW: 0,
  _lastCanvasH: 0,
  _lastDpr: 0,
  _zoom: 1,
  _zoomAnchor: null,
  _viewFocus: null,
  _pan: { x: 0, y: 0 },
  _routes: EMPTY_ROUTES,
  _routesSig: '',
  _objectiveSig: '',
  _mapPlayer: { id: null, pos: null, vel: null, rot: 0 },
  _mapTransform: null,
  _lastClickTargets: [],
  _missionGeometryScratch: [{
    id: 'nav-waypoint',
    kind: 'waypoint',
    label: 'Objective',
    position: { x: 0, z: 0 },
    metadata: { missionId: null, sectorId: null, sectorName: null },
  }],

  mount(rootEl, ctx) {
    injectStyle();
    // The instrument composes the ORRERY library: the .orr-* arrival roles (orr-rise) and the
    // --dp light tokens this sheet speaks come from the one library sheet (ORRERY.md §4).
    injectOrrery();
    this._ctx = ctx;
    this._root = rootEl;
    rootEl.id = 'sf-localmap';
    const localMapKey = BINDINGS.localmap.label;
    const starMapKey = BINDINGS.starmap.label;
    rootEl.innerHTML =
      '<div class="lm-head sf-crest orr-rise">' +
        '<div><div class="lm-title">Local System Map</div>' +
        `<div class="lm-scale">SYSTEM SCALE · remembered contacts age + fade · press ${localMapKey} or Esc to close</div></div>` +
        `<button class="lm-close" type="button" aria-label="Close Local Map">Close (${localMapKey})</button>` +
      '</div>' +
      '<div class="lm-body sf-stage"><canvas></canvas>' +
      '<div class="lm-objective lm-ticked orr-rise" id="sf-localmap-objective" style="--orr-delay:60ms" hidden></div>' +
      '<div class="lm-legend">' +
        localMapLegendText() +
      '</div>' +
      '<div class="lm-routes lm-ticked sf-apron orr-rise" id="sf-localmap-routes" style="--orr-delay:180ms"><h4>Trade Routes</h4><div class="lm-routes-empty">Scan markets at stations to rank routes</div></div>' +
      '</div>';
    this._body = rootEl.querySelector('.lm-body');
    this._canvas = rootEl.querySelector('canvas');
    this._g = this._canvas.getContext('2d');
    this._objectivePanel = rootEl.querySelector('#sf-localmap-objective');
    this._routesPanel = rootEl.querySelector('#sf-localmap-routes');
    this._routes = EMPTY_ROUTES;
    this._routesSig = '';
    this._objectiveSig = '';
    this._lastCanvasW = 0;
    this._lastCanvasH = 0;
    this._lastDpr = 0;
    rootEl.querySelector('.lm-close').addEventListener('click', () => this._close());
    this._routesPanel.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-act="route-nav"]');
      if (!btn) return;
      applyTradeNavigation(this._ctx, btn.getAttribute('data-destination'), btn.getAttribute('data-commodity'));
    });
    // NXI-223: keyboard/pad focus on a wrapped route reveals it once the list's bounds settle.
    this._routesPanel.addEventListener('focusin', (ev) => {
      const btn = ev.target && ev.target.closest && ev.target.closest('[data-act="route-nav"]');
      if (btn) this._scheduleSettledReveal(btn);
    });
    // Auto-fit the canvas to its container (DPI-scaled).
    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(this._body);
    this._resize();

    // Zoom listener. Each step captures the world point under the cursor; the eased frames keep
    // that point at that pixel until the next step or reopen (INF-055).
    this._targetZoom = this._zoom;
    this._zoomAnchor = null;
    this._viewFocus = null;
    this._body.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const t = this._mapTransform;
      if (t && t.scale > 0) {
        const rect = this._canvas.getBoundingClientRect();
        const sx = ev.clientX - rect.left;
        const sy = ev.clientY - rect.top;
        this._zoomAnchor = {
          world: { x: t.playerX - (sx - t.cx) / t.scale, z: t.playerZ - (sy - t.cy) / t.scale },
          screen: { x: sx, y: sy },
        };
      }
      const factor = ev.deltaY < 0 ? 0.8 : 1.25;
      this._targetZoom = Math.max(0.2, Math.min(5, this._targetZoom * factor));
    }, { passive: false });
    this._canvas.addEventListener('click', (ev) => this._onCanvasClick(ev));

    return this;
  },

  onShow() {
    // INF-057: authored defaults first (screen modules are singletons — never merge over whatever
    // a previous session left here), then the remembered context only when it belongs to the
    // sector the player is still in. A new sector reframes instead of inheriting the old extent.
    this._zoom = 1;
    this._targetZoom = 1;
    this._zoomAnchor = null;
    this._viewFocus = null;
    const state = this._ctx && this._ctx.state;
    const currentSectorId = state && state.world && state.world.currentSectorId || null;
    const mem = this._ctx && this._ctx.screenMemory;
    if (mem) {
      const restored = restoreMapZoomMemory(mem.get('localmap'), currentSectorId);
      this._zoom = restored.zoom;
      this._targetZoom = restored.zoom;
      this._zoomAnchor = restored.anchor;
    }
    this._visible = true;
    invalidateCanvasFonts();
    cancelUiFrame(this._animFrame);
    this._resize(); // size the canvas synchronously so the first draw isn't on a 0x0 surface
    const loop = () => {
      if (!this._visible) return;
      const now = performance.now();
      
      let zoomChanged = false;
      if (prefersReducedMotion()) {
        if (this._targetZoom !== undefined && this._zoom !== this._targetZoom) {
          this._zoom = this._targetZoom;
          zoomChanged = true;
        }
        this._lastTime = now;
      } else if (this._targetZoom !== undefined && Math.abs(this._zoom - this._targetZoom) > 0.001) {
        const dt = (now - this._lastTime) / 1000;
        this._lastTime = now;
        const alpha = 1 - Math.exp(-dt / 0.10); // 150ms ease
        this._zoom += (this._targetZoom - this._zoom) * Math.min(1, alpha);
        zoomChanged = true;
      } else {
        this._lastTime = now;
      }

      const refreshTick = now - this._lastFrameAt >= 100;
      if (refreshTick) {
        this._lastFrameAt = now;
        this._resize(); // keep DPI/size fresh while open
        this._refreshIntel();
      }

      if (refreshTick || zoomChanged) {
        this._draw();
      }
      this._animFrame = requestUiFrame(loop);
    };
    this._lastTime = performance.now();
    this._lastFrameAt = 0;
    loop();
  },

  onHide() {
    // INF-057: write the context back before the screen quiets, so an accidental close loses
    // nothing. popScreen calls onHide before its own bookkeeping (screenManager), and the
    // screenMemory bag is the save-backed contract — flat primitives keyed to the sector.
    const mem = this._ctx && this._ctx.screenMemory;
    if (mem) {
      const state = this._ctx.state;
      const currentSectorId = state && state.world && state.world.currentSectorId || null;
      mem.set('localmap', mapZoomMemoryPatch(this._zoom, this._zoomAnchor, currentSectorId));
    }
    this._visible = false;
    cancelUiFrame(this._animFrame);
  },

  // releaseScreen()/manager.destroy() call dispose(): the ResizeObserver would keep observing a
  // detached body and the RAF loop could outlive the released element without it.
  dispose() {
    this._visible = false;
    if (this._ro) {
      try { this._ro.disconnect(); } catch (_) { /* observer teardown is best-effort */ }
      this._ro = null;
    }
    cancelUiFrame(this._animFrame);
    this._animFrame = null;
  },

  onKey(event, ctx) {
    const key = event && typeof event.key === 'string' ? event.key.toLowerCase() : '';
    if (key === BINDINGS.localmap.key || event.key === BINDINGS.localmap.label) {
      const sm = (ctx && ctx.screenManager) || (this._ctx && this._ctx.screenManager);
      if (sm && typeof sm.popScreen === 'function') sm.popScreen();
      else this._close();
      return true;
    }
    return false;
  },

  refresh() { if (this._visible) { this._refreshIntel(); this._draw(); } },

  // Feed live entities into the LocalSpaceIntel model. The model decays confidence over time, so a
  // contact seen here is remembered (fading) even after it leaves sensor range — this is the
  // "remembered contacts" contract from spec §11.1, distinct from the omniscient galaxy map.
  _refreshIntel() {
    const ctx = this._ctx;
    const state = ctx && ctx.state;
    if (!state) return;
    const now = (state.simTime || 0);
    const m = intel();
    m.advance(now);
    const player = state.entities && state.entities.get(state.playerId);
    if (!player) return;
    const playerTeam = player.team;
    const consider = (e) => {
      if (!e || !e.alive || e.id === state.playerId) return;
      const poiReadout = poiReadoutForEntity(state, e);
      if (e.type === 'ship' || e.type === 'drone') {
        m.observeContact({
          id: e.id, type: 'ship', name: e.data && e.data.name || e.role || 'ship',
          factionId: e.factionId, hostile: isHostileToPlayer(e, playerTeam, ctx.state),
          pos: e.pos, vel: e.vel, rot: e.rot, radius: e.radius,
        }, { timeS: now, source: 'local-sensor' });
      } else if (e.type === 'station') {
        m.markLandmark({
          id: e.id, kind: (e.data && e.data.isGate) ? 'gate' : 'station',
          name: e.data && e.data.name || e.name || 'station', pos: e.pos, factionId: e.factionId,
          metadata: poiReadout ? { poiReadout } : null,
        });
        m.observeContact({ id: e.id, type: 'station', pos: e.pos, radius: e.radius, dockable: true },
          { timeS: now, confidence: 1, source: 'static' });
      } else if (e.type === 'asteroid') {
        m.observeContact({ id: e.id, type: 'asteroid', pos: e.pos, radius: e.radius },
          { timeS: now, confidence: 0.7, source: 'passive' });
      }
      // A non-station anchor body (field/POI/asteroid root) is the zone marker for its plan:
      // it joins the landmarks as a poi-kind mark carrying the live readout.
      if (poiReadout && e.type !== 'station') {
        m.markLandmark({
          id: e.id, kind: 'poi', name: poiReadout.mapLabel || e.name || 'Landmark',
          pos: e.pos, factionId: e.factionId, metadata: { poiReadout },
        });
      }
    };
    for (const e of indexedShipLikeScan(state)) consider(e);
    for (const e of indexedTypeScan(state, 'stations')) consider(e);
    for (const e of indexedTypeScan(state, 'asteroids')) consider(e);
    // Economy UX (spec §13): instantiate LocalSpaceIntel market beacons from the LIVE station
    // economy data (state.economy.marketIntel, captured when the player docks/scans) and compute
    // the ranked trade routes via the proven rankTradeRoutes model. The routes panel renders them.
    this._refreshRoutes(m, now);
  },

  // Build market beacons from live economy intel + rank the routes. Beacons age (reliability decays
  // by exp(-ageS/1800)) so fresh market scans rank above stale ones — the player is rewarded for
  // current intelligence, matching the spec §13 contract proven in probe-dod-market-beacons.mjs.
  _refreshRoutes(m, now) {
    const state = this._ctx.state;
    const economy = state.economy;
    if (!economy || !economy.marketIntel) { this._routes = EMPTY_ROUTES; this._renderRoutes(); return; }
    const beacons = [];
    for (const stationId in economy.marketIntel) {
      const intel = economy.marketIntel[stationId];
      if (!intel || !intel.snapshot) continue;
      const quotes = {};
      for (const cid in intel.snapshot) {
        const q = intel.snapshot[cid];
        quotes[cid] = { buy: q.buy || q.mid || 0, sell: q.sell || q.mid || 0, stock: q.stock || 0, demand: q.role === 'consume' ? 100 : 0 };
      }
      beacons.push({ stationId, quotes, capturedAtS: intel.seenAtT || 0, reliability: 1.0 });
    }
    const player = state.entities.get(state.playerId);
    const cargoState = state.player && state.player.cargo;
    const cargo = Math.max(1, Number(cargoState && cargoState.capVolume) || (player && player.data && player.data.cargoCap) || 40);
    // Travel estimate: straight-line distance between stations, at the player's cruise speed.
    const travelEstimator = (a, b) => {
      const pa = stationPositionForRoute(state, a), pb = stationPositionForRoute(state, b);
      const dist = (pa && pb) ? Math.hypot(pa.x - pb.x, pa.z - pb.z) : 1000;
      const speed = (player && player.maxSpeed) || 200;
      return { timeS: dist / Math.max(50, speed), fuel: dist * 0.01 };
    };
    try {
      this._routes = rankTradeRoutes({
        beacons,
        cargoCapacity: cargo,
        travelEstimator,
        riskEstimator: buildStationRiskEstimator(state),
        nowS: now,
      }) || [];
    } catch (_) { this._routes = EMPTY_ROUTES; }
    this._renderRoutes();
  },

  _renderRoutes() {
    const panel = this._routesPanel;
    if (!panel) return;
    const allRoutes = this._routes || EMPTY_ROUTES;
    const routes = allRoutes.length > 5 ? allRoutes.slice(0, 5) : allRoutes; // top 5 by profit/min
    let html = '';
    if (!routes.length) {
      html = '<h4>Trade Routes</h4><div class="lm-routes-empty">Scan markets at stations to rank routes</div>';
    } else {
      const commName = (cid) => COMM_NAME.get(cid) || cid;
      const stationName = (id) => stationNameForRoute(this._ctx.state, id);
      html = '<h4>Trade Routes <span class="sf-fig">profit/min</span></h4>';
      for (const r of routes) {
        const reliability = Number.isFinite(Number(r.reliability)) ? Number(r.reliability) : 1;
        const stale = reliability < 0.5;
        const originName = stationName(r.originId);
        const destinationName = stationName(r.destinationId);
        const commodityName = commName(r.commodityId);
        const expectedProfit = formatCredits(r.expectedProfit, this._ctx.state, { bare: true });
        const units = Math.max(0, Math.floor(Number(r.units) || 0));
        const fuel = Math.round(Number(r.fuel) || 0);
        const routeActionLabel = tradeRouteActionLabel({
          originName,
          destinationName,
          commodityName,
          units,
          expectedProfit,
          fuel,
          stale,
          reliability,
        });
        html += '<button class="lm-route" type="button" data-act="route-nav" data-destination="' + escapeAttr(r.destinationId) + '" data-commodity="' + escapeAttr(r.commodityId) + '"' +
          ' aria-label="' + escapeAttr(routeActionLabel) + '">' +
          '<div class="lm-route-hdr">' +
            '<span class="lm-route-comm">' + escapeHtml(commodityName) + '</span>' +
            '<span class="lm-route-profit">' + Math.round(r.profitPerMinute) + '/m</span>' +
          '</div>' +
          '<div class="lm-route-path">' + escapeHtml(originName) + ' → ' + escapeHtml(destinationName) + '</div>' +
          '<div class="lm-route-meta"><span class="sf-fig">' + units + 'u load</span> <span class="sf-fig">+' + expectedProfit + ' cr</span> <span class="sf-fig">' + fuel + 'F est</span></div>' +
          '<div class="lm-route-action">' + escapeHtml(tradeRouteVisibleAction(destinationName)) + '</div>' +
          (stale ? '<div class="lm-route-stale">stale intel (' + Math.round(reliability * 100) + '% reliable)</div>' : '') +
        '</button>';
      }
    }
    if (html === this._routesSig) return;
    this._routesSig = html;
    // NXI-223: a repaint rebuilds every route node, so a focused route loses focus and, once its
    // long name wraps taller, can sit outside the scrolled viewport. Carry the player's focus
    // across by route identity and reveal it only after the new markup has laid out — bounds read
    // before the wrap settles are stale.
    const focusKey = this._focusedRouteKey();
    panel.innerHTML = html;
    this._restoreRouteFocus(focusKey);
  },

  _focusedRouteKey() {
    try {
      const panel = this._routesPanel;
      const doc = panel && panel.ownerDocument;
      const active = doc && doc.activeElement;
      if (!active || !active.closest || !panel.contains(active)) return null;
      const btn = active.closest('[data-act="route-nav"]');
      if (!btn) return null;
      return `${btn.getAttribute('data-destination') || ''}|${btn.getAttribute('data-commodity') || ''}`;
    } catch (_) { return null; }
  },

  _restoreRouteFocus(key) {
    if (!key || !this._routesPanel) return;
    const [dest, comm] = String(key).split('|');
    let btn = null;
    for (const cand of this._routesPanel.querySelectorAll('[data-act="route-nav"]')) {
      if ((cand.getAttribute('data-destination') || '') === dest
        && (cand.getAttribute('data-commodity') || '') === comm) { btn = cand; break; }
    }
    if (!btn) return;
    try { btn.focus(); } catch (_) { /* a headless host has no focus */ }
    this._scheduleSettledReveal(btn);
  },

  // Reveal once the repainted list has actually laid out: two frames — the first lands the new
  // geometry, the second measures it. scrollIntoView with block:'nearest' is a no-op when the
  // result is already fully visible.
  _scheduleSettledReveal(el) {
    const reveal = () => {
      try {
        if (el && el.isConnected !== false && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ block: 'nearest' });
        }
      } catch (_) { /* cosmetic */ }
    };
    if (typeof requestAnimationFrame === 'function') requestUiFrame(() => requestUiFrame(reveal));
    else reveal();
  },

  _close() {
    // Same contract as starmap's closeScreen: take the screen manager when the host mounts one,
    // else fall back to the bus intent so a bus-mounted host still hears the close.
    const ctx = this._ctx;
    const ui = ctx && ctx.registry && ctx.registry.get && ctx.registry.get('ui');
    const mgr = (ctx && (ctx.screenManager || ctx.screens)) || (ui && (ui.screenManager || ui.manager));
    if (mgr && typeof mgr.popScreen === 'function') mgr.popScreen();
    else if (ctx && ctx.bus) ctx.bus.emit('ui:popScreen', {});
  },

  _resize() {
    const wrap = this._body;
    if (!wrap || !this._canvas) return;
    const w = wrap.clientWidth, h = wrap.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.max(2, Math.floor(w * dpr));
    const ch = Math.max(2, Math.floor(h * dpr));
    if (cw === this._lastCanvasW && ch === this._lastCanvasH && dpr === this._lastDpr) return;
    this._dpr = dpr;
    this._lastCanvasW = cw;
    this._lastCanvasH = ch;
    this._lastDpr = dpr;
    this._canvas.width = cw;
    this._canvas.height = ch;
    this._g.setTransform(dpr, 0, 0, dpr, 0, 0);
  },

  _draw() {
    const g = this._g;
    const ctx = this._ctx;
    const state = ctx && ctx.state;
    if (!g || !state) return;
    const w = this._canvas.width / this._dpr, h = this._canvas.height / this._dpr;
    const C = { x: w / 2, y: h / 2 };
    const player = state.entities && state.entities.get(state.playerId);
    if (!player) { g.clearRect(0, 0, w, h); return; }

    const m = intel();
    const missionGeometry = this._missionGeometry(state);
    const mapPlayer = this._mapPlayer;
    mapPlayer.id = player.id;
    mapPlayer.pos = player.pos;
    mapPlayer.vel = player.vel;
    mapPlayer.rot = player.rot;
    const map = m.buildLocalMap({
      player: mapPlayer,
      mode: 'system',
      missionGeometry,
    });
    this._renderObjectivePanel(state, player);

    // World → screen: the view keeps a world-space FOCUS at the plate center (the ship when no
    // zoom anchor is held, otherwise the point the cursor is inspecting). Both axes negated to
    // match the chase-cam/radar convention (world +Z = screen up, world +X = screen left).
    const bounds = map.bounds || {};
    const span = Math.max(400, Math.hypot((bounds.maxX || 600) - (bounds.minX || -600), (bounds.maxZ || 600) - (bounds.minZ || -600)));
    const scale = ((Math.min(w, h) * 0.42) / span) / (this._zoom || 1);
    const focus = anchoredZoomFocus(this._zoomAnchor, player.pos, C, scale);
    this._viewFocus = focus;
    const wx = (x) => C.x - (x - focus.x) * scale;
    const wz = (z) => C.y - (z - focus.z) * scale;
    this._mapTransform = { cx: C.x, cy: C.y, scale, playerX: focus.x, playerZ: focus.z };
    const pxs = wx(player.pos.x), pys = wz(player.pos.z);
    this._lastClickTargets.length = 0;
    // Label jobs collected across every layer, then placed once in priority order (INF-054).
    const labelJobs = [];
    const roles = canvasRoles();
    canvasFonts();

    g.clearRect(0, 0, w, h);
    // No plate (galaxyMap INK law): a deep veil of the void lets the world read through and the
    // instrument draws on top of it. The grid is rest light — warm bone, never blue.
    g.fillStyle = paint(roles.void, 0.74);
    g.fillRect(0, 0, w, h);
    g.strokeStyle = paint(roles.paper, 0.05); g.lineWidth = 1;
    const grid = 48;
    for (let gx = (C.x % grid); gx < w; gx += grid) { g.beginPath(); g.moveTo(gx, 0); g.lineTo(gx, h); g.stroke(); }
    for (let gy = (C.y % grid); gy < h; gy += grid) { g.beginPath(); g.moveTo(0, gy); g.lineTo(w, gy); g.stroke(); }
    g.strokeStyle = paint(roles.calm, 0.3); g.lineWidth = 1; g.setLineDash([3, 5]);
    for (const r of [0.25, 0.5, 1.0]) { g.beginPath(); g.arc(C.x, C.y, Math.min(w, h) * 0.42 * r, 0, Math.PI * 2); g.stroke(); }
    g.setLineDash([]);
    g.fillStyle = roles.you; g.font = canvasFont(500, 13, 'data'); g.textAlign = 'left'; g.textBaseline = 'middle';
    for (const r of [0.25, 0.5, 1.0]) g.fillText(Math.round(span * r) + 'u', C.x + Math.min(w, h) * 0.42 * r + 3, C.y - 6);

    // Static landmarks (stations/gates) — persistent, high confidence. Places read warm bone
    // (the kit's brass stands in via --dp-ink); the shape still tells gate from berth.
    for (const lm of map.landmarks || []) {
      const x = wx(lm.position.x), y = wz(lm.position.z);
      const isGate = lm.kind === 'gate';
      const target = {
        sx: x, sy: y, radiusPx: 18,
        targetEntityId: lm.id,
        pos: { x: lm.position.x, z: lm.position.z },
        label: lm.name || (isGate ? 'Gate' : 'Station'),
        kind: isGate ? 'gate' : 'station',
        arrivalRadius: isGate ? 72 : 90,
        priority: labelPriority(isGate ? 'gate' : 'station'),
      };
      this._lastClickTargets.push(target);
      labelJobs.push({
        x, y, dx: 8,
        text: lm.name || lm.id,
        font: canvasFont(500, 13, 'body'),
        color: roles.paper,
        priority: target.priority,
        target,
      });
      // FB-035 — a living plan rides its zone marker: the mapLabel speaks under the name (the
      // poi-kind landmark's name IS the mapLabel, so only stations/gates need the second line)
      // and progress sweeps a small arc around the mark. Additive decoration; the mark's own
      // shape and hue are untouched.
      const poiReadout = lm.metadata && lm.metadata.poiReadout;
      if (poiReadout && poiReadout.mapLabel && lm.kind !== 'poi') {
        labelJobs.push({
          x, y: y + 13, dx: 8,
          text: poiReadout.mapLabel,
          font: canvasFont(500, 12, 'data'),
          color: roles.calm,
          priority: target.priority + 0.5,
          target,
        });
      }
      g.save();
      g.fillStyle = roles.paper;
      g.strokeStyle = roles.calm;
      if (isGate) { g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 5, y); g.lineTo(x, y + 5); g.lineTo(x - 5, y); g.closePath(); g.stroke(); }
      else { g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill(); }
      if (poiReadout) {
        const required = Number(poiReadout.required) || 0;
        const ratio = required > 0
          ? Math.max(0, Math.min(1, (Number(poiReadout.progress) || 0) / required))
          : 0;
        if (ratio > 0) {
          g.globalAlpha = 0.9;
          g.lineWidth = 1.4;
          g.beginPath();
          g.arc(x, y, 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
          g.stroke();
        }
      }
      g.restore();
    }

    // Contacts — ships/asteroids with confidence + age. Bright = fresh, faint = stale.
    for (const c of map.contacts || []) {
      if (c.kind === 'station') continue; // drawn as landmark
      const x = wx(c.position.x), y = wz(c.position.z);
      const conf = Math.max(0, Math.min(1, c.confidence || 0));
      if (conf < 0.05) continue;
      const isAsteroid = c.kind === 'asteroid';
      const contactMark = chartMarkSizes(c, scale);
      const target = {
        sx: x, sy: y, radiusPx: contactMark.pipPx,
        targetEntityId: c.id,
        pos: { x: c.position.x, z: c.position.z },
        label: c.name || (c.hostile ? 'Hostile contact' : c.kind || 'Contact'),
        kind: c.kind || 'contact',
        arrivalRadius: isAsteroid ? 64 : 48,
        priority: labelPriority(isAsteroid ? 'asteroid' : (c.kind || 'contact'), c.hostile),
      };
      this._lastClickTargets.push(target);
      if (!isAsteroid) {
        labelJobs.push({
          x, y: y - contactMark.nameplatePx, dx: 8,
          text: c.name || (c.hostile ? 'HOSTILE' : 'Contact'),
          font: canvasFont(500, 13, 'body'),
          color: c.hostile ? roles.foe : roles.paper,
          priority: target.priority,
          target,
        });
      }
      const stale = c.lastSeenS != null && (m.timeS - c.lastSeenS) > 6;
      if (c.kind === 'asteroid') {
        g.globalAlpha = 0.3 + conf * 0.7;
        g.fillStyle = roles.calm; g.beginPath(); g.arc(x, y, 2, 0, Math.PI * 2); g.fill();
      } else {
        g.save();
        g.globalAlpha = 0.3 + conf * 0.7;
        const col = c.hostile ? roles.foe : roles.calm;
        g.fillStyle = col; g.strokeStyle = col;
        if (!stale && c.hostile) g.lineWidth = 1.6;

        // Hostile motion vector ticks (velocity / 3, clamp max 24px)
        if (c.hostile && c.velocity) {
          const pvx = -(c.velocity.x / 3) * scale;
          const pvz = -(c.velocity.z / 3) * scale;
          const len = Math.hypot(pvx, pvz);
          if (len > 0.1) {
            const mult = len > 24 ? 24 / len : 1;
            const targetX = x + pvx * mult;
            const targetZ = y + pvz * mult;

            g.strokeStyle = roles.foe;
            g.lineWidth = 1.2;
            g.beginPath();
            g.moveTo(x, y);
            g.lineTo(targetX, targetZ);
            g.stroke();

            const angle = Math.atan2(pvz, pvx);
            const crossLen = 3.5;
            g.beginPath();
            g.moveTo(targetX - Math.sin(angle) * crossLen, targetZ + Math.cos(angle) * crossLen);
            g.lineTo(targetX + Math.sin(angle) * crossLen, targetZ - Math.cos(angle) * crossLen);
            g.stroke();
          }
        }

        const ang = c.heading || 0;
        g.translate(x, y); g.rotate(Math.PI + ang);
        g.beginPath(); g.moveTo(4, 0); g.lineTo(-3, -2.6); g.lineTo(-3, 2.6); g.closePath();
        // IFF is not colour-only (rubric Q4): hostile solid, friendly hollow — the fill state
        // carries the channel at 1.6 stroke, hue only reinforces, same pair the legend prints.
        if (c.hostile) g.fill();
        else { g.lineWidth = 1.6; g.stroke(); }
        g.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
        g.restore();
      }
    }
    g.globalAlpha = 1;

    this._drawScanOverlays(g, state, wx, wz, roles, labelJobs);

    // Active waypoint / mission geometry. This uses the same state.nav.waypoint source as the HUD,
    // so the map remains a recovery surface when the tactical radar no longer has nearby dots.
    for (const item of map.missionGeometry || []) {
      const pnt = item.position;
      if (!pnt) continue;
      const x = wx(pnt.x), y = wz(pnt.z);
      const target = {
        sx: x, sy: y, radiusPx: 20,
        targetEntityId: item.id,
        pos: { x: pnt.x, z: pnt.z },
        label: item.label || item.reason || 'Objective',
        kind: item.kind || 'waypoint',
        arrivalRadius: 44,
        priority: labelPriority('waypoint'),
      };
      this._lastClickTargets.push(target);
      labelJobs.push({
        x, y, dx: 12,
        text: item.label || item.reason || 'Objective',
        font: canvasFont(600, 13, 'subhead'),
        color: roles.goal,
        priority: target.priority,
        target,
      });
      g.save();
      g.strokeStyle = roles.goal;
      g.fillStyle = roles.goal;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x, y - 8); g.lineTo(x + 8, y); g.lineTo(x, y + 8); g.lineTo(x - 8, y); g.closePath();
      g.stroke();
      g.globalAlpha = 0.18;
      g.beginPath(); g.arc(x, y, 24, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 0.72;
      g.setLineDash([6, 5]);
      g.beginPath(); g.moveTo(pxs, pys); g.lineTo(x, y); g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;
      // The course is a beam (ORRERY #6): a travelling pulse reads its direction. The phase is
      // simTime, so the motion is deterministic and stops under reduced motion.
      if (!prefersReducedMotion()) {
        const t = ((state.simTime || 0) * 0.45) % 1;
        const bx = pxs + (x - pxs) * t;
        const by = pys + (y - pys) * t;
        g.globalAlpha = 0.3;
        g.beginPath(); g.arc(bx, by, 6, 0, Math.PI * 2); g.fill();
        g.globalAlpha = 1;
        g.fillStyle = roles.paper;
        g.beginPath(); g.arc(bx, by, 2.6, 0, Math.PI * 2); g.fill();
      }
      g.restore();
    }

    // INF-054: place every label in one priority-ordered pass. The objective claims its spot
    // first; stations, hostiles, then ships fill what remains; overlaps are suppressed, not
    // stacked. A placed label is ALSO its target's click surface, so clicking the name selects
    // the thing the player is reading.
    const measure = (text, font) => { g.font = font; return g.measureText(text).width; };
    const placedRects = placeMapLabels(labelJobs, measure);
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    for (let i = 0; i < labelJobs.length; i++) {
      const job = labelJobs[i];
      const rect = placedRects[i];
      if (!rect) continue;
      job.target.labelRect = rect;
      g.font = job.font;
      // a dark knockout under the type, so a label survives a bright world behind it — geometry,
      // never a filter (the chart's `knock` treatment)
      g.lineJoin = 'round';
      g.lineWidth = 3;
      g.strokeStyle = paint(roles.void, 0.78);
      g.strokeText(job.text, rect.x, job.y);
      g.fillStyle = job.color;
      g.fillText(job.text, rect.x, job.y);
    }

    // Player at its own screen position — the view focuses on the inspected point, not on you.
    g.save();
    g.fillStyle = roles.paper; g.strokeStyle = roles.paper; g.lineWidth = 1.4;
    g.translate(pxs, pys); g.rotate(Math.PI + (player.rot || 0));
    g.beginPath(); g.moveTo(7, 0); g.lineTo(-5, -4.5); g.lineTo(-5, 4.5); g.closePath(); g.fill();
    g.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
    g.restore();

    // Velocity vector — your momentum, a rest-light dash.
    const sp = Math.hypot(player.vel.x, player.vel.z);
    if (sp > 1) {
      const vx = wx(player.pos.x + player.vel.x * 1.5), vz = wz(player.pos.z + player.vel.z * 1.5);
      g.strokeStyle = paint(roles.calm, 0.8); g.lineWidth = 1.3; g.setLineDash([4, 3]);
      g.beginPath(); g.moveTo(pxs, pys); g.lineTo(vx, vz); g.stroke(); g.setLineDash([]);
    }
  },

  _missionGeometry(state) {
    const wp = state.nav && state.nav.waypoint;
    const pos = resolveWaypointPresentationPosition(state, wp);
    if (!wp || !pos) return EMPTY_GEOMETRY;
    const item = this._missionGeometryScratch[0];
    item.id = wp.missionId || wp.targetEntityId || wp.stationId || 'nav-waypoint';
    item.kind = wp.kind || 'waypoint';
    item.label = wp.reason || wp.label || 'Objective';
    item.position.x = pos.x;
    item.position.z = pos.z;
    item.metadata.missionId = wp.missionId || null;
    item.metadata.sectorId = wp.sectorId || null;
    item.metadata.sectorName = wp.sectorName || null;
    return this._missionGeometryScratch;
  },

  _onCanvasClick(ev) {
    if (!this._ctx || !this._ctx.bus || !this._mapTransform) return;
    const rect = this._canvas.getBoundingClientRect();
    const sx = ev.clientX - rect.left;
    const sy = ev.clientY - rect.top;
    const snapped = this._nearestClickTarget(sx, sy);
    const fix = snapped || this._screenToWorldFix(sx, sy);
    if (!fix || !fix.pos) return;
    const label = fix.label || 'Map fix';
    this._ctx.bus.emit('ui:setCourse', {
      pos: fix.pos,
      targetEntityId: fix.targetEntityId,
      label,
      reason: label,
      waypointKind: fix.kind || 'local',
      arrivalRadius: fix.arrivalRadius || 36,
      autopilot: true,
    });
    this._ctx.bus.emit('toast', { text: 'Autopilot set: ' + label, kind: 'info', ttl: 3 });
    this._close();
  },

  _nearestClickTarget(sx, sy) {
    // INF-054: shared priority with label placement — a marker OR its displayed label counts,
    // and the visible candidate wins over a hidden overlapping hit circle.
    return pickClickTarget(this._lastClickTargets || EMPTY_ROUTES, sx, sy);
  },

  _screenToWorldFix(sx, sy) {
    const t = this._mapTransform;
    if (!t || !(t.scale > 0)) return null;
    return {
      pos: {
        x: t.playerX - (sx - t.cx) / t.scale,
        z: t.playerZ - (sy - t.cy) / t.scale,
      },
      label: 'Map fix',
      kind: 'local',
      arrivalRadius: 36,
    };
  },

  _drawScanOverlays(g, state, wx, wz, roles, labelJobs) {
    const ink = roles || canvasRoles();
    const now = state.simTime || 0;
    for (const e of indexedTypeScan(state, 'asteroids')) {
      if (!e || !e.alive || e.type !== 'asteroid' || !e.pos) continue;
      const data = e.data || {};
      if (!(data.scanHighlightUntil > now)) continue;
      const x = wx(e.pos.x), y = wz(e.pos.z);
      const glyph = data.scanOreGlyph || asteroidScanGlyph(data.typeId);
      g.save();
      // a live scan answer is data in motion — ice, not the Hand's amber (ORRERY §3.3)
      g.strokeStyle = ink.motion;
      g.fillStyle = ink.motion;
      g.lineWidth = 1.2;
      g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.stroke();
      g.font = canvasFont(700, 12, 'data');
      g.textAlign = 'center';
      g.textBaseline = 'bottom';
      g.fillText(glyph, x, y - 6);
      g.restore();
    }

    // The ping is courseable: its mark joins the click targets and the INF-054 label pass, so
    // clicking the "?" sets course to the ping BY NAME instead of dropping a bare "Map fix".
    const marks = pingOverlayMarks(state, wx, wz);
    if (!marks.length) return;
    for (const { x, y, target } of marks) {
      // Unresolved-contact mark: dashed diamond + "?" glyph from the shared set (was a stroked
      // diamond with a fillText '?' inside — two visual languages for one idea). Ice: the ping
      // is arriving data, not the course.
      drawGlyph(g, 'unknown', x, y, 16, { color: ink.motion });
      this._lastClickTargets.push(target);
      labelJobs.push({
        x, y, dx: 10,
        text: target.label,
        font: canvasFont(500, 13, 'body'),
        color: ink.motion,
        priority: target.priority,
        target,
      });
    }
  },

  _renderObjectivePanel(state, player) {
    const panel = this._objectivePanel;
    if (!panel) return;
    const trackedId = state.ui && state.ui.trackedMissionId;
    const active = (state.missions && state.missions.active) || [];
    const tracked = trackedId ? active.find((m) => m.id === trackedId && m.status === 'active') : null;
    const wp = state.nav && state.nav.waypoint;
    const beat = state.story && STORY_BEATS[state.story.beatIndex];
    const route = routeGuidance(state, wp);

    let kicker = 'Story';
    let title = beat ? `Beat ${beat.beat} / 7` : 'Objective';
    let body = beat ? beat.objective : 'Open Mission Log (' + BINDINGS.missionLog.label + ') for available contracts.';
    const meta = [];

    if (tracked) {
      kicker = 'Tracked Mission';
      title = tracked.title || 'Mission';
      // NXI-215 — the tracked mission and the commanded course are two different destinations
      // when the live waypoint was not laid for this mission (a map click, a trade route, a
      // scanner signal fix). Only the course may read as commanded: the card body stays the
      // mission's own objective, and the other fix is named as a separate Course line instead
      // of being folded into the tracked mission's sentence (the old body started from
      // wp.reason, so both destinations read as the current route at once).
      const courseServesMission = !!(wp && (wp.missionId || null) === trackedId);
      body = (courseServesMission && wp && wp.reason) || missionProgressText(tracked);
      if (route) body = appendSentence(body, route.next);
      const remaining = Math.max(0, (tracked.deadline_s || 0) - (state.simTime || 0));
      meta.push({ text: fmtClock(remaining), hot: remaining < 120 });
      if (courseServesMission) {
        if (wp && wp.sectorName) meta.push({ text: wp.sectorName, hot: !wp.pos });
      } else if (wp) {
        meta.push({ text: 'Course: ' + (wp.label || wp.reason || 'fix'), hot: false });
      }
    } else if (wp) {
      kicker = wp.onboarding ? 'Tutorial Objective' : wp.kind === 'story' ? 'Story Objective' : wp.kind === 'trade' ? 'Course' : 'Waypoint';
      title = wp.label || wp.reason || 'Waypoint';
      body = wp.reason || (wp.onboarding ? 'Follow the yellow signal' : wp.sectorName) || 'Set course';
      if (route) body = appendSentence(body, route.next);
      if (wp.sectorName) meta.push({ text: wp.sectorName, hot: !wp.pos });
    } else if (beat) {
      meta.push({ text: `${BINDINGS.localmap.label} Local Map`, hot: true });
    }

    // Distance reads the same resolved position the waypoint diamond draws above (the live hull
    // when the course tracks an entity), not the authored click-time fix (INF-056).
    const wpPos = wp ? resolveWaypointPresentationPosition(state, wp) : null;
    if (wpPos && player && player.pos) {
      const d = Math.hypot(wpPos.x - player.pos.x, wpPos.z - player.pos.z);
      meta.push({ text: formatDistance(d), hot: false });
    } else if (wp && !wp.pos) {
      const targetSectorId = wp.sectorId || null;
      const currentSectorId = state.world && state.world.currentSectorId || null;
      const fixLabel = targetSectorId && currentSectorId && targetSectorId === currentSectorId
        ? 'Sector fix'
        : 'Off-sector fix';
      meta.push({ text: fixLabel, hot: true });
    }
    if (route) {
      meta.push({ text: route.summary, hot: true });
      meta.push({ text: `${BINDINGS.starmap.label} Star Map`, hot: true });
    }

    const readable = [kicker, title, body, ...meta.map((m) => m.text)].filter(Boolean).join(' ');
    const html =
      '<div class="lm-objective-k">' + esc(kicker) + '</div>\n' +
      '<div class="lm-objective-title">' + esc(title) + '</div>\n' +
      '<div class="lm-objective-body">' + esc(body) + '</div>' +
      (meta.length ? '\n<div class="lm-objective-meta">' + meta.map((m) => '<span' + (m.hot ? ' class="hot"' : '') + '>' + esc(m.text) + '</span>').join(' ') + '</div>' : '');
    const sig = readable + '\n' + html;
    if (sig === this._objectiveSig) return;
    this._objectiveSig = sig;
    panel.hidden = false;
    if (panel.getAttribute('aria-label') !== readable) panel.setAttribute('aria-label', readable);
    panel.innerHTML = html;
  },
};

// INF-058: the map's tracked-mission line is the log's objective projection, not a fourth
// independently inferred summary. missionProgressText kept its name (one call site) but is now
// a straight delegation, so a progress transition changes every surface in the same tick.
function missionProgressText(m) {
  return objectiveText(m);
}

function fmtClock(value) {
  const s = Math.max(0, Math.floor(value || 0));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  if (m >= 60) return Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
  if (m >= 1) return m + 'm ' + sec + 's';
  return sec + 's';
}

function routeGuidance(state, wp) {
  if (!state) return null;
  const route = state.nav && state.nav.route;
  const legs = route && Array.isArray(route.legs) ? route.legs : [];
  const first = legs[0];
  const last = legs[legs.length - 1];
  const currentSectorId = (state.world && state.world.currentSectorId) || state.currentSectorId || (first && first.from);
  const targetSectorId = (wp && wp.sectorId) || (route && route.destinationSectorId) || (last && last.to);
  if (!targetSectorId) return null;
  if (currentSectorId && currentSectorId === targetSectorId) return null;
  if (first && last && (!currentSectorId || first.from === currentSectorId) && last.to === targetSectorId) {
    const hops = route.totalHops || legs.length;
    const fuel = Math.round(route.totalFuel || legs.reduce((sum, leg) => sum + (leg.fuel || 0), 0));
    return {
      next: 'Next jump: ' + sectorName(first.to),
      summary: hops + ' hop' + (hops === 1 ? '' : 's') + ' / ' + fuel + 'F',
    };
  }
  return {
    next: 'Plot route to ' + sectorName(targetSectorId),
    summary: 'Route needed',
  };
}

function sectorName(id) {
  return SECTOR_NAME.get(id) || id || 'target sector';
}

function stationPositionForRoute(state, stationId) {
  if (!state || !stationId) return null;
  const byStationId = state.entityIndex && state.entityIndex.byStationId;
  const indexed = byStationId && byStationId.get && byStationId.get(stationId);
  if (indexed && indexed.alive !== false && indexed.pos) return indexed.pos;
  for (const entity of indexedTypeScan(state, 'stations')) {
    if (!entity || entity.alive === false || entity.type !== 'station' || !entity.pos) continue;
    const data = entity.data || {};
    if (data.stationId === stationId) return entity.pos;
  }
  return null;
}

function stationNameForRoute(state, stationId) {
  if (!state || !stationId) return stationId || 'Station';
  const byStationId = state.entityIndex && state.entityIndex.byStationId;
  const indexed = byStationId && byStationId.get && byStationId.get(stationId);
  if (indexed && indexed.data && (indexed.data.name || indexed.data.stationName)) {
    return indexed.data.name || indexed.data.stationName;
  }
  for (const entity of indexedTypeScan(state, 'stations')) {
    if (!entity || entity.type !== 'station') continue;
    const data = entity.data || {};
    if (data.stationId === stationId) return data.name || data.stationName || stationId;
  }
  for (const sector of Object.values(state.world && state.world.sectors || {})) {
    for (const station of sector.stations || []) {
      if (station && station.id === stationId) return station.name || stationId;
    }
  }
  return stationId;
}

function stationSectorIdForRoute(state, stationId) {
  if (!state || !stationId) return null;
  const sectors = Object.values((state.world && state.world.sectors) || {});
  for (const sector of sectors) {
    for (const station of sector.stations || []) {
      if (station && station.id === stationId) return sector.id || null;
    }
  }
  return null;
}

function clamp01(value) {
  return Math.max(0, Math.min(1, Number(value) || 0));
}

function buildStationRiskEstimator(state) {
  const sectorByStation = new Map();
  const sectors = Object.values((state && state.world && state.world.sectors) || {});
  for (const sector of sectors) {
    for (const station of (sector && sector.stations) || []) {
      if (!station || !station.id) continue;
      sectorByStation.set(station.id, sector.id || null);
    }
  }
  const byPair = new Map();
  return (originStationId, destinationStationId) => {
    const originSectorId = sectorByStation.get(originStationId) || stationSectorIdForRoute(state, originStationId);
    const destinationSectorId = sectorByStation.get(destinationStationId) || stationSectorIdForRoute(state, destinationStationId);
    if (!originSectorId || !destinationSectorId) return 0.18;
    const key = originSectorId < destinationSectorId
      ? `${originSectorId}|${destinationSectorId}`
      : `${destinationSectorId}|${originSectorId}`;
    if (byPair.has(key)) return byPair.get(key);
    const originSignal = sectorSignalFor(state, originSectorId);
    const destinationSignal = sectorSignalFor(state, destinationSectorId);
    const originDanger = clamp01(originSignal && originSignal.danger);
    const destinationDanger = clamp01(destinationSignal && destinationSignal.danger);
    const originTier = Math.max(0, Number(effectiveDangerTierFor(state, originSectorId)) || 0);
    const destinationTier = Math.max(0, Number(effectiveDangerTierFor(state, destinationSectorId)) || 0);
    const tierRisk = clamp01(Math.max(originTier, destinationTier) / 4);
    const risk = clamp01(((originDanger + destinationDanger) * 0.5 * 0.74) + (tierRisk * 0.26));
    byPair.set(key, risk);
    return risk;
  };
}

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]);
}

function escapeAttr(value) {
  return escapeHtml(value);
}



/** The word on the route button: where the cargo is going, not a generic "set course". */
export function tradeRouteVisibleAction(destinationName) {
  const name = String(destinationName || '').trim();
  return name ? 'Sell at ' + name : 'Set sell course';
}

function tradeRouteActionLabel(route) {
  const originName = route.originName || 'origin station';
  const destinationName = route.destinationName || 'buyer station';
  const commodityName = route.commodityName || 'cargo';
  const units = Math.max(0, Math.floor(Number(route.units) || 0));
  const load = units > 0
    ? 'buy ' + units + 'u ' + commodityName + ' at ' + originName + ' first'
    : 'load ' + commodityName + ' at ' + originName + ' first';
  const reliability = Math.max(0, Math.min(1, Number(route.reliability) || 0));
  const parts = [
    'Set sell course to ' + destinationName,
    load,
    'projected profit +' + (route.expectedProfit || '0') + ' cr',
    Math.max(0, Math.round(Number(route.fuel) || 0)) + 'F estimated',
  ];
  if (route.stale) parts.push('stale intel ' + Math.round(reliability * 100) + '% reliable');
  return parts.join('; ');
}

function appendSentence(base, sentence) {
  const head = String(base || '').trim();
  const tail = String(sentence || '').trim();
  if (!head) return tail;
  if (!tail) return head;
  return /[.!?]$/.test(head) ? head + ' ' + tail + '.' : head + '. ' + tail + '.';
}

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
