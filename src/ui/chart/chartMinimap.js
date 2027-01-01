import { clamp, distXZDefaulted } from '../../core/math.js';
import { ChartCamera } from './chartCamera.js';
import { collectChartMarks } from './chartLayers.js';

const flightFramings = new WeakMap();

export function flightChartFraming(state) {
  return state && flightFramings.get(state) || null;
}

const STATIC_LAYERS = ['rock-fields', 'stations', 'hazards', 'world-events'];

/** The flight well uses the chart's projection and terrain at the ship's position. */
export function createChartGroundViewport({ model, view }) {
  let camera = null;
  // The static marks (rock fields, stations, hazards at the local band) read no camera: they are a
  // function of the model's ground alone, so they are collected once per ground revision. World
  // events join that set but also read the sector clock the caller passes in.
  let marks = null;
  let marksRevision = NaN;
  return {
    draw(g, { pose, sizePx, headingUp = false, spanWU = 5000, state = null, pixelRatio = 0, events = true }) {
      const width = typeof sizePx === 'number' ? sizePx : sizePx.width;
      const height = typeof sizePx === 'number' ? sizePx : sizePx.height;
      const pos = pose?.pos || pose || {};
      camera = new ChartCamera({ focusGlobal: { x: pos.x || 0, z: pos.z || 0 }, spanWU, minSpanWU: 1 });
      if (state) flightFramings.set(state, { focusGlobal: { ...camera.focusGlobal }, spanWU: camera.spanWU });
      const viewport = { x: 0, y: 0, width, height };
      const revision = model && Number.isFinite(model.staticRevision) ? model.staticRevision : NaN;
      // World events creep on the sector clock, so their tick joins the cache
      // key: the static three still ride the ground revision, the event mark
      // re-collects once a sim second instead of freezing at first sight.
      const eventsOn = events !== false;
      const tickKey = `${revision}|${eventsOn ? 1 : 0}|${state ? Math.floor(Number(state.simTime) || 0) : 0}`;
      if (!marks || tickKey !== marksRevision || !Number.isFinite(revision)) {
        marks = Object.freeze(collectChartMarks(model, 'local', camera, {
          layerIds: eventsOn ? STATIC_LAYERS : STATIC_LAYERS.filter((id) => id !== 'world-events'),
          state,
          sectorId: model && model.sectorId,
        }));
        marksRevision = tickKey;
      }
      g.save();
      g.beginPath();
      g.rect(0, 0, width, height);
      g.clip();
      if (headingUp) {
        g.translate(width / 2, height / 2);
        g.rotate(-(Number(pose?.rot) || 0));
        g.translate(-width / 2, -height / 2);
      }
      view.draw(g, { model, camera, viewport, liveMarks: false, rangeRings: false, pixelRatio });
      // Sector-clock events ride the collected static set instead of the view's
      // live pass, so paint them here through the same projection, inside the
      // clip (and heading rotation) — the objective ring the chart's live
      // paint gives a world-event mark, at scope size.
      if (eventsOn) {
        g.globalAlpha = 1;
        for (const mark of marks) {
          if (!mark || mark.layerId !== 'world-events') continue;
          const p = camera.worldToScreen({ x: mark.x, z: mark.z }, viewport);
          if (p.x < -48 || p.x > width + 48 || p.y < -48 || p.y > height + 48) continue;
          g.strokeStyle = COLOR_COURSE;
          g.fillStyle = `rgba(${hexToRgb(COLOR_COURSE)},0.35)`;
          g.lineWidth = 1.4;
          g.beginPath();
          g.arc(p.x, p.y, 5, 0, TAU);
          g.fill();
          g.stroke();
        }
      }
      g.restore();
      return marks;
    },
    framing() {
      return camera ? { focusGlobal: { ...camera.focusGlobal }, spanWU: camera.spanWU } : null;
    },
  };
}

import { resolveCollisionProxyManifest, proxyWorldPrimitives, resolveDockAnchor } from '../../data/collisionProxyManifests.js';
import { canvasFont } from '../canvasFonts.js';
import { flightHudSize, hudCanvasTextPx, RADAR_NAMES_MIN_BOX_PX } from '../hudSize.js';
import { travelFromPose } from '../units.js';
import { fightGlassOn } from '../fightGlass.js';
import { projectFlightGuidance } from '../berthOffer.js';
import { ENEMY_KIND_WORD_BY_ID } from '../../data/enemies.js';
import { tradeHubPlan, drawTradeHubPlan } from '../map/harborPlan.js';
import { createRockFieldPainter, isRockRecord } from '../map/rockFieldRegion.js';
import { ChartWorldModel } from './chartWorldModel.js';
import { ChartView } from './chartView.js';
import {
  CONTACT_JOB_PALETTE,
  TACTICAL_MAP_PALETTE,
  classifyContactRole,
  contactJobCost,
  contactRoleWord,
  drawRoleGlyph,
  drawStationGlyph,
  formatMinimapDistance,
  isBossContact,
  sanitizeMapLabel,
  solveMinimapLabelPlacement,
} from '../map/tacticalMapGrammar.js';
import { semanticColor, getFlashReduced } from '../accessibility.js';
import { entityIndexMarked } from '../../core/entityIndexRead.js';
import { CROWD_CELL_WU, CROWD_GRID } from '../../render/lightCrowd.js';
import { isFairGame, isHostileToPlayer } from '../../systems/scannerReadModel.js';
import { heatZoneInCurrentSector } from '../../systems/heat.js';
import { resolveWaypointPresentationEntity, resolveObjectiveGatePresentation } from '../navigationWaypoint.js';
import { objectiveIsOffSector } from '../objectiveSector.js';
import { isSwarmGlass } from '../swarmGlass.js';
import { resolveHudAttention } from '../hudAttention.js';
import { activeFieldSnapshot } from '../../core/fields/fieldReadModel.js';
import { FURNACE_INTAKE } from '../../data/furnace.js';
import { SHIPS } from '../../data/ships.js';
import { prefersReducedMotion } from '../effects/effectRuntime.js';
import { canNavigateToKnowledge, discoveryKnowledge } from '../sim/discoveryKnowledge.js';
import { resolveEntitySelection } from '../sim/stableSelection.js';
import { chartContactRead, radarBoardBlind, nebulaVeilActive, nebulaVeilBand, VEIL_CLEAR, VEIL_GHOST } from '../map/contactVisibility.js';
import { MAP_FOCUS, openGalaxyMap } from '../mapAuthority.js';
import { contextUiAllowed } from '../../data/inputContexts.js';
import { BINDINGS, gamepadGlyphForAction, getPromptDevice } from '../bindings.js';
import { hullPosterUrl } from '../hullPosters.js';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';

// One small, offline top projection per place. Columns match tools/art/minimap-places.mjs.
const PLACE_COLUMN = new Map([
  'place_station_trade_hub', 'place_station_military', 'place_station_blackmarket',
  'place_station_fab', 'place_station_mining', 'place_station_refinery',
  'place_station_research', 'place_gate_jump_ring',
].map((id, i) => [id, i]));
function loadSurveyArt(url) {
  if (!url || typeof Image !== 'function') return null;
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  return image;
}

const TAU = Math.PI * 2;
export const COLOR_WALL_STROKE = 'rgba(196, 236, 248, 0.90)';
export const COLOR_WALL_FILL = 'rgba(116, 178, 202, 0.28)';
export const COLOR_ROCK_MONOLITH_STROKE = 'rgba(178, 222, 240, 0.68)';
export const COLOR_ROCK_MONOLITH_FILL = 'rgba(98, 148, 174, 0.24)';
export const COLOR_ROCK_AMMO_FILL = 'rgba(190, 226, 240, 0.78)';

export function isMonolithRock(rock) {
  return (Number(rock.radius) || 0) >= 24 || !!(rock.data && (rock.data.isMonolith || rock.data.hiveWall));
}

/** Trace a body's collision proxy (world primitives) as hologram walls. */
export function traceFootprint(ctx, primitives, project, scale, rotation) {
  ctx.strokeStyle = COLOR_WALL_STROKE;
  ctx.fillStyle = COLOR_WALL_FILL;
  for (const shape of primitives) {
    ctx.beginPath();
    if (shape.kind === 'capsule') {
      const a = project(shape.ax, shape.az);
      const b = project(shape.bx, shape.bz);
      const width = Math.max(2, shape.r * 2 * scale);
      ctx.lineCap = 'round';
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineWidth = width + 1.4;
      ctx.stroke();
      ctx.lineWidth = Math.max(1, width - 0.6);
      ctx.strokeStyle = '#183346';
      ctx.stroke();
      ctx.strokeStyle = COLOR_WALL_STROKE;
      continue;
    }
    if (shape.kind === 'circle') {
      const p = project(shape.x, shape.z);
      ctx.arc(p.x, p.y, Math.max(2, shape.r * scale), 0, TAU);
    } else {
      const p = project(shape.x, shape.z);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate((shape.rot || 0) + rotation);
      ctx.rect(-shape.hx * scale, -shape.hz * scale, shape.hx * 2 * scale, shape.hz * 2 * scale);
      ctx.restore();
    }
    ctx.lineWidth = 1.25;
    ctx.fill();
    ctx.stroke();
  }
}

/** A reflective arena plate (Foundry bank plates, shutters). */
export function drawArenaPlate(ctx, entity, at, scale, rotation) {
  const plate = entity.data?.foundryPlate;
  const hw = Math.max(5, (plate?.halfWidth || entity.radius || 22) * scale);
  const hd = Math.max(1.8, (plate?.halfDepth || 6) * scale);
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.rotate((Number(entity.rot) || 0) + rotation);
  ctx.fillStyle = COLOR_WALL_FILL;
  ctx.strokeStyle = COLOR_WALL_STROKE;
  ctx.lineWidth = 1.65;
  ctx.fillRect(-hw, -hd, hw * 2, hd * 2);
  ctx.strokeRect(-hw, -hd, hw * 2, hd * 2);
  // Reflective face highlight
  ctx.strokeStyle = 'rgba(220, 248, 255, 0.65)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-hw + 1, -hd);
  ctx.lineTo(hw - 1, -hd);
  ctx.stroke();
  ctx.restore();
}

/** A rock's own outline: the same polygon for the same id, every frame, on both maps. */
export function drawDeterministicRockPolygon(ctx, cx, cy, r, id, sides = 6) {
  const seed = ((Number(id) || 17) * 2654435761) >>> 0;
  for (let i = 0; i < sides; i += 1) {
    const a = (TAU * i) / sides + ((seed & 63) / 63) * 0.6;
    const jitter = 0.76 + (((seed >>> ((i * 5) % 24)) & 15) / 15) * 0.34;
    const px = cx + Math.cos(a) * r * jitter;
    const py = cy + Math.sin(a) * r * jitter;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

// Contacts closer than this on the scope (px) merge into one glyph. Traffic, salvage and wrecks
// merge wider than hostiles and only number a real stack (3+), in quiet ink, so a busy harbour is a
// few marks; a hostile pack numbers from 2 in its own colour, because the count is the threat.
const CLUSTER_CELL_PX = 14;
const NEUTRAL_CLUSTER_CELL_PX = 26;
const NEUTRAL_COUNT_MIN = 3;
const NEUTRAL_COUNT_INK = '#c9d6dc';
// Half the clearing kept around the player's own heading mark at the scope's centre.
const HULL_CLEAR_PX = 15;
// Where a merged pip's number may sit, in the order tried: the four corners, then level with the pip,
// centred over or under it, then one number-height past the corners so stacked numbers clear each
// other. `side` is right (1), left (-1) or centred (0); the number's centre sits `px` plus `rows`
// number-heights below the pip. It stops there: further out, a number reads as another pip's.
const COUNT_CORNER_SEATS = 4;
const COUNT_HULL_SEATS = 2;
const COUNT_SEATS = Object.freeze([
  { side: 1, px: -6, rows: 0 }, { side: -1, px: -6, rows: 0 },
  { side: 1, px: 6, rows: 0 }, { side: -1, px: 6, rows: 0 },
  { side: 1, px: 0, rows: 0 }, { side: -1, px: 0, rows: 0 },
  { side: 0, px: -5, rows: -0.5 }, { side: 0, px: 5, rows: 0.5 },
  { side: 1, px: -7, rows: -1 }, { side: -1, px: -7, rows: -1 },
  { side: 1, px: 7, rows: 1 }, { side: -1, px: 7, rows: 1 },
]);
// Stagger contact highlights by distance without painting a sweep over the map.
export const PING_PERIOD_MS = 3800;
const PING_TRAVEL_FRAC = 0.62;
const PING_DECAY_MS = 760;
const HIT_FLASH_MS = 560;
const CONTACT_ENTER_MS = 220;
const MAX_ROCK_MARKS = 64;
const ROOM_FIELD_REFRESH_MS = 1500;
const MINIMAP_CHART_REFRESH = Object.freeze({ liveKinds: false });
const CONTACT_NAME_MAX = 22;
const MAX_RIM_HOSTILES = 6;
const HOVER_HIT_RADIUS_PX = 14;
const VELOCITY_MIN_SPEED = 8;

const COLOR_FRAME_INK = '#d6ecf2';
const COLOR_ICE = '#a9edf4';
const COLOR_COURSE = TACTICAL_MAP_PALETTE.objective;

// The lock colour key is available on demand from Survey, off the contact layer.
export const MINIMAP_SIGIL_LEGEND = Object.freeze([
  Object.freeze({ key: 'hostile', label: 'HOSTILE', tone: 'red', color: '#ff2a3d' }),
  Object.freeze({ key: 'friendly', label: 'FRIENDLY', tone: 'blue', color: '#2eaaff' }),
  Object.freeze({ key: 'cargo', label: 'CARGO', tone: 'grey', color: '#c6d6ea' }),
]);

export { isRockRecord };


function chamferSize(width) {
  return width > 320 ? 15 : 11;
}

function defineChamferPath(ctx, width, height, inset = 0.5, cut = chamferSize(width)) {
  const i = inset;
  const c = Math.max(4, cut - inset * 0.4);
  ctx.beginPath();
  ctx.moveTo(i + c, i);
  ctx.lineTo(width - i - c, i);
  ctx.lineTo(width - i, i + c);
  ctx.lineTo(width - i, height - i - c);
  ctx.lineTo(width - i - c, height - i);
  ctx.lineTo(i + c, height - i);
  ctx.lineTo(i, height - i - c);
  ctx.lineTo(i, i + c);
  ctx.closePath();
}

function chamferVertices(width, height, inset = 0.5, cut = chamferSize(width)) {
  const i = inset;
  const c = Math.max(4, cut - inset * 0.4);
  return [
    { x: i + c, y: i },
    { x: width - i - c, y: i },
    { x: width - i, y: i + c },
    { x: width - i, y: height - i - c },
    { x: width - i - c, y: height - i },
    { x: i + c, y: height - i },
    { x: i, y: height - i - c },
    { x: i, y: i + c },
  ];
}

/**
 * Intersect a ray from `(ox, oy)` along `(dx, dy)` with the inset chamfered octagon perimeter.
 * Returns `{ x, y, t, angle }` where `t` is the positive ray parameter (`t <= 1` means outside).
 */
export function intersectChamferRim(ox, oy, dx, dy, width, height, inset = 10, cut = chamferSize(width)) {
  const verts = chamferVertices(width, height, inset, cut);
  let bestT = Infinity;
  let bestX = ox;
  let bestY = oy;
  for (let idx = 0; idx < verts.length; idx += 1) {
    const a = verts[idx];
    const b = verts[(idx + 1) % verts.length];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const denom = dx * ey - dy * ex;
    if (Math.abs(denom) < 1e-9) continue;
    const ax = a.x - ox;
    const ay = a.y - oy;
    const t = (ax * ey - ay * ex) / denom;
    const u = (ax * dy - ay * dx) / denom;
    if (t >= 0 && u >= -1e-6 && u <= 1 + 1e-6 && t < bestT) {
      bestT = t;
      bestX = ox + dx * t;
      bestY = oy + dy * t;
    }
  }
  return {
    x: bestX,
    y: bestY,
    t: bestT,
    angle: Math.atan2(dy, dx),
  };
}

function pointInsideChamfer(x, y, width, height, margin = 10, cut = chamferSize(width)) {
  if (x < margin || x > width - margin || y < margin || y > height - margin) return false;
  const c = Math.max(0, cut - margin * 0.25);
  if (c <= 0) return true;
  if (x + y < c + margin * 1.4) return false;
  if ((width - x) + y < c + margin * 1.4) return false;
  if (x + (height - y) < c + margin * 1.4) return false;
  if ((width - x) + (height - y) < c + margin * 1.4) return false;
  return true;
}

// Soft radial gradient disc with one thin crisp edge (replaces diagonal hatch fills).
function drawSoftDisc(g, x, y, r, {
  center,
  mid = null,
  edge,
  stroke,
  lineWidth = 1.0,
} = {}) {
  g.save();
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  if (typeof g.createRadialGradient === 'function') {
    const grad = g.createRadialGradient(x, y, 0, x, y, Math.max(1, r));
    if (grad && typeof grad.addColorStop === 'function') {
      grad.addColorStop(0, center);
      if (mid) grad.addColorStop(0.65, mid);
      grad.addColorStop(1, edge);
      g.fillStyle = grad;
    } else {
      g.fillStyle = center;
    }
  } else {
    g.fillStyle = center;
  }
  g.fill();
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = lineWidth;
    g.stroke();
  }
  g.restore();
}

// Cluster-count labels ('2'..'99+') as pre-rendered glyph sprites, the way a game HUD keeps a
// glyph atlas: stroked canvas text re-shaped every repaint cost the scope ~1.7 ms a frame in a
// round-6 Swarm fight (one font parse + stroke + fill per cluster). A sprite is drawn once per
// (text, colour, font) and blitted after. Loading faces get a temporary set of sprites, so
// shaping text on the visible canvas cannot force layout in the middle of a scope repaint.
const COUNT_GLYPH_PAD = 2;
function createCountGlyphCache(doc, dpr) {
  const sprites = new Map();
  const scale = dpr > 0 ? dpr : 1;
  let loading = false;
  const direct = (ctx, text, x, y, color, font) => {
    ctx.save();
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = 'rgba(4, 11, 18, 0.92)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
  };
  return function drawCount(ctx, text, x, y, color, font) {
    if (!doc || typeof doc.createElement !== 'function') {
      direct(ctx, text, x, y, color, font);
      return;
    }
    const pending = doc.fonts?.status === 'loading';
    if (pending !== loading) {
      sprites.clear();
      loading = pending;
    }
    const key = `${text}|${color}|${font}`;
    let sprite = sprites.get(key);
    if (sprite === undefined) {
      sprite = null;
      const c = doc.createElement('canvas');
      const g = c.getContext && c.getContext('2d');
      if (g && typeof g.measureText === 'function') {
        g.font = font;
        const m = g.measureText(text);
        const w = Math.ceil((m.width || text.length * 7) + COUNT_GLYPH_PAD * 2);
        const fontPx = parseFloat((/(\d+(?:\.\d+)?)px/.exec(font) || [])[1]) || 11;
        const h = Math.ceil(fontPx) + COUNT_GLYPH_PAD * 2 + 2;
        c.width = Math.max(1, Math.ceil(w * scale));
        c.height = Math.max(1, Math.ceil(h * scale));
        g.setTransform(scale, 0, 0, scale, 0, 0);
        direct(g, text, COUNT_GLYPH_PAD, h / 2, color, font);
        sprite = { c, w, h };
      }
      if (sprites.size > 256) sprites.clear();
      sprites.set(key, sprite);
    }
    if (!sprite) { direct(ctx, text, x, y, color, font); return; }
    // Seat on whole device pixels so the blit is 1:1 and the glyph stays as crisp as direct text.
    const left = Math.round((x - COUNT_GLYPH_PAD) * scale) / scale;
    const top = Math.round((y - sprite.h / 2) * scale) / scale;
    ctx.drawImage(sprite.c, left, top, sprite.w, sprite.h);
  };
}

// Pre-rendered soft radial halo sprites (geometry/gradient blit, never shadowBlur).
function createHaloCache(doc, dpr) {
  const sprites = new Map();
  return function drawHalo(ctx, x, y, radius, rgb, alpha) {
    if (!(alpha > 0.02) || !(radius > 1)) return;
    const rInt = Math.round(radius);
    const key = `${rgb}|${rInt}`;
    let sprite = sprites.get(key);
    if (sprite === undefined) {
      sprite = null;
      if (doc && typeof doc.createElement === 'function') {
        const px = Math.max(8, Math.ceil(rInt * 2 * dpr));
        const c = doc.createElement('canvas');
        c.width = px;
        c.height = px;
        const sg = c.getContext('2d');
        if (sg && typeof sg.createRadialGradient === 'function') {
          const grad = sg.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
          if (grad && typeof grad.addColorStop === 'function') {
            grad.addColorStop(0, `rgba(${rgb}, 0.72)`);
            grad.addColorStop(0.32, `rgba(${rgb}, 0.28)`);
            grad.addColorStop(0.7, `rgba(${rgb}, 0.06)`);
            grad.addColorStop(1, `rgba(${rgb}, 0)`);
            sg.fillStyle = grad;
            sg.fillRect(0, 0, px, px);
            sprite = c;
          }
        }
      }
      sprites.set(key, sprite);
    }
    if (!sprite) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.drawImage(sprite, x - rInt, y - rInt, rInt * 2, rInt * 2);
    ctx.restore();
  };
}

const hexRgbMemo = new Map();
function hexToRgb(hex) {
  let hit = hexRgbMemo.get(hex);
  if (hit) return hit;
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ''));
  hit = m
    ? `${parseInt(m[1].slice(0, 2), 16)},${parseInt(m[1].slice(2, 4), 16)},${parseInt(m[1].slice(4, 6), 16)}`
    : '169,237,244';
  hexRgbMemo.set(hex, hit);
  return hit;
}

function drawPlayerShip(ctx, x, y, screenAngle, velX, velY, size, hull) {
  // Subtle player velocity leader when drifting/flying
  const vLen = Math.hypot(velX, velY);
  if (vLen > 4) {
    const tipX = x + velX;
    const tipY = y + velY;
    ctx.save();
    ctx.strokeStyle = 'rgba(169, 237, 244, 0.44)';
    ctx.lineWidth = 1.15;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(screenAngle);
  ctx.scale(size, size);
  if (hull?.naturalWidth) {
    // HUD hulls face left. The nose light remains unambiguous on round ships.
    ctx.rotate(Math.PI / 2);
    const k = 29 / Math.max(hull.naturalWidth, hull.naturalHeight);
    const w = hull.naturalWidth * k, h = hull.naturalHeight * k;
    ctx.drawImage(hull, -w / 2, -h / 2, w, h);
    ctx.fillStyle = '#7ff5ff';
    ctx.beginPath();
    ctx.moveTo(-18, 0); ctx.lineTo(-14, -3); ctx.lineTo(-14, 3);
    ctx.fill();
    ctx.restore();
    return;
  }
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -8.0);
  ctx.lineTo(5.6, 5.4);
  ctx.lineTo(0, 2.4);
  ctx.lineTo(-5.6, 5.4);
  ctx.closePath();
  ctx.fillStyle = '#e8f7f9';
  ctx.strokeStyle = '#071620';
  ctx.lineWidth = 1.4 / size;
  ctx.fill();
  ctx.stroke();
  // Crisp cyan nose spine
  ctx.strokeStyle = COLOR_ICE;
  ctx.lineWidth = 1.25 / size;
  ctx.beginPath();
  ctx.moveTo(0, -6.4);
  ctx.lineTo(0, 1.2);
  ctx.stroke();
  ctx.restore();
}

// Bodies in a cell -> how solid it reads. Three steps, so a whole frame is three fills.
const CROWD_STEPS = Object.freeze([[1, 0.28], [3, 0.5], [7, 0.78]]);
export function drawCrowdDensity(ctx, crowd, project, scale, color) {
  if (!crowd?.total) return 0;
  const { grid, gridX, gridZ } = crowd;
  // A gap between cells keeps each one a mark rather than a wash.
  const size = Math.max(1.5, CROWD_CELL_WU * scale - 0.75);
  const at = { x: 0, y: 0 };
  let drawn = 0;
  ctx.save();
  ctx.fillStyle = color;
  for (let step = 0; step < CROWD_STEPS.length; step++) {
    const [least, alpha] = CROWD_STEPS[step];
    const below = CROWD_STEPS[step + 1]?.[0] ?? Infinity;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    for (let i = 0; i < grid.length; i++) {
      const n = grid[i];
      if (n < least || n >= below) continue;
      project(gridX + (i % CROWD_GRID + 0.5) * CROWD_CELL_WU, gridZ + (Math.floor(i / CROWD_GRID) + 0.5) * CROWD_CELL_WU, at);
      ctx.rect(at.x - size / 2, at.y - size / 2, size, size);
      drawn++;
    }
    ctx.fill();
  }
  ctx.restore();
  return drawn;
}

function drawVelocityTail(ctx, x, y, dx, dy, color, alpha) {
  const len = Math.hypot(dx, dy);
  if (!(len > 3)) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.35;
  ctx.lineCap = 'round';
  ctx.globalAlpha = clamp(alpha * 0.68, 0.14, 0.82);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + dx, y + dy);
  ctx.stroke();
  ctx.globalAlpha = clamp(alpha * 0.88, 0.2, 0.94);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x + dx, y + dy, 1.25, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawObjectiveRimNotch(ctx, rimPoint, color = COLOR_COURSE) {
  ctx.save();
  ctx.translate(rimPoint.x, rimPoint.y);
  ctx.rotate(rimPoint.angle);
  // Bright outward-pointing bearing wedge riding the chamfered rim
  ctx.beginPath();
  ctx.moveTo(7.5, 0);
  ctx.lineTo(-4.5, -5.8);
  ctx.lineTo(-1.8, 0);
  ctx.lineTo(-4.5, 5.8);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(6, 16, 24, 0.94)';
  ctx.lineWidth = 1.2;
  ctx.fill();
  ctx.stroke();
  // Inner crisp notch tick
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.lineTo(-11, 0);
  ctx.stroke();
  ctx.restore();
}

function drawOnChartObjective(ctx, x, y) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = COLOR_COURSE;
  ctx.lineWidth = 1.6;
  const r = 8.5;
  const a = 3.8;
  ctx.beginPath();
  ctx.moveTo(-r, -r + a); ctx.lineTo(-r, -r); ctx.lineTo(-r + a, -r);
  ctx.moveTo(r - a, -r); ctx.lineTo(r, -r); ctx.lineTo(r, -r + a);
  ctx.moveTo(-r, r - a); ctx.lineTo(-r, r); ctx.lineTo(-r + a, r);
  ctx.moveTo(r - a, r); ctx.lineTo(r, r); ctx.lineTo(r, r - a);
  ctx.stroke();
  ctx.fillStyle = COLOR_COURSE;
  ctx.beginPath();
  ctx.moveTo(0, -3.8); ctx.lineTo(3.8, 0); ctx.lineTo(0, 3.8); ctx.lineTo(-3.8, 0);
  ctx.closePath();
  ctx.fill();
  // The corner brackets and the diamond are the whole mark: no pulsing ring round it.
  ctx.restore();
}

function drawOffEdgeRimPin(ctx, rimPoint, kind, color, closeness, selected = false) {
  const s = 0.62 + 0.50 * closeness;
  const alpha = 0.50 + 0.48 * closeness;
  ctx.save();
  ctx.translate(rimPoint.x, rimPoint.y);
  ctx.globalAlpha = alpha;
  if (kind === 'station') {
    const r = 4.2 * s;
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#091824';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.35;
    ctx.fill();
    ctx.stroke();
  } else if (kind === 'gate') {
    const r = 4.4 * s;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.45, 0, TAU);
    ctx.stroke();
  } else {
    ctx.rotate(rimPoint.angle);
    ctx.beginPath();
    ctx.moveTo(5.6 * s, 0);
    ctx.lineTo(-3.4 * s, -4.1 * s);
    ctx.lineTo(-1.4 * s, 0);
    ctx.lineTo(-3.4 * s, 4.1 * s);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.strokeStyle = selected ? '#f4f8fa' : 'rgba(6, 15, 22, 0.9)';
    ctx.lineWidth = selected ? 1.3 : 0.95;
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawHitRimFlash(ctx, cx, cy, width, height, hitAngle, intensity, layer, cut, reduceFlash) {
  if (!(intensity > 0.02)) return;
  const isHull = layer === 'hull';
  const rgb = isHull ? '255, 76, 56' : '246, 190, 86';
  const alpha = intensity * (reduceFlash ? 0.48 : 0.92);
  const spread = 0.44; // ~25 deg half-arc along rim
  const steps = 12;

  ctx.save();
  defineChamferPath(ctx, width, height, 0.5, cut);
  ctx.clip();

  // Soft inward radial wash on the impacted side
  const edgeMid = intersectChamferRim(cx, cy, Math.cos(hitAngle), Math.sin(hitAngle), width, height, 1.5, cut);
  const washR = Math.min(width, height) * 0.34;
  if (typeof ctx.createRadialGradient === 'function') {
    const grad = ctx.createRadialGradient(edgeMid.x, edgeMid.y, 1, edgeMid.x, edgeMid.y, washR);
    if (grad && typeof grad.addColorStop === 'function') {
      grad.addColorStop(0, `rgba(${rgb}, ${(alpha * 0.42).toFixed(3)})`);
      grad.addColorStop(0.5, `rgba(${rgb}, ${(alpha * 0.14).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }
  }

  // Crisp hot stroke riding the chamfered rim perimeter
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const a = hitAngle - spread + (spread * 2 * i) / steps;
    const pt = intersectChamferRim(cx, cy, Math.cos(a), Math.sin(a), width, height, 2.0, cut);
    if (i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
  }
  ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
  ctx.lineWidth = isHull ? 3.2 : 2.2;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
}

/**
 * The name a contact label shows: its own name when that fits whole, otherwise its plain role
 * word ("Freighter", "Sniper", "Station"). Never clipped, never "…". An enemy with no name, or
 * whose name is too long, uses the authored kind word the edge arrow also prints.
 */
export function contactDisplayName(entity, role, { isSwarm = false } = {}) {
  if (isSwarm) return '';
  const data = entity && entity.data;
  const kind = data && (ENEMY_KIND_WORD_BY_ID.get(data.enemyTypeId) || ENEMY_KIND_WORD_BY_ID.get(data.lootTableId));
  const word = kind || (role === 'civilian' ? civilianWord(entity) : contactRoleWord(role));
  const raw = contactNameSource(entity);
  const cleaned = String(raw).replace(/\s+\d+(?:\.\d+)?\s*(?:wu|u)\b/gi, '').replace(/[…]+/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return word;
  return cleaned.length <= CONTACT_NAME_MAX ? cleaned : word;
}

function contactNameSource(entity) {
  const data = entity?.data;
  // The deployable carries its public name as a scan label. Other contacts'
  // scan labels can contain private intel and are not hover names.
  if (entity?.type === 'beacon' && data?.claimBeaconId != null) return data.scanLabel || 'Claim beacon';
  return data?.boss?.name || data?.name || data?.callsign || data?.enemyName || data?.label || entity?.name || '';
}

function civilianWord(entity) {
  const r = String(entity?.data?.trafficRole || entity?.data?.role || '').toLowerCase();
  if (/freight|hauler|carrier|trader|courier/.test(r)) return 'Freighter';
  if (/min(er|ing)|tug|tender/.test(r)) return 'Miner';
  if (/patrol|law|escort|customs/.test(r)) return 'Patrol';
  return 'Traffic';
}

const ROOM_SCROLL_PAD = 48;

/**
 * Unified tactical flight minimap for both Adventure and Swarm.
 * Separate resize-only well and live map canvases + cached offscreen layers (range labels,
 * and an oversized world-anchored scrolling room cache); contacts draw at 20 Hz with zero
 * layout reads and zero per-frame DOM writes.
 */
export function createChartMinimap(doc, baseDpr, requestDraw) {
  // The pixel ratio every layer, sprite and cache is drawn at: the screen's, times the HUD's drawn size
  // (setDisplayScale below).
  let dpr = baseDpr;
  const canvas = doc.createElement('canvas');
  canvas.className = 'sf-flight-chart';
  canvas.setAttribute('role', 'img');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const wellCanvas = doc.createElement('canvas');
  wellCanvas.className = 'sf-flight-chart__plate';
  wellCanvas.setAttribute('aria-hidden', 'true');
  const wellCtx = wellCanvas.getContext('2d');
  // A sibling of the dial. Its pixels never mask bearings or move the hit map.
  const castCanvas = doc.createElement('canvas');
  castCanvas.className = 'sf-flight-chart__incoming';
  castCanvas.setAttribute('aria-hidden', 'true');
  castCanvas.hidden = true;
  const castCtx = castCanvas.getContext('2d');
  const staticCanvas = doc.createElement('canvas');
  const staticCtx = staticCanvas.getContext('2d');
  const roomCanvas = doc.createElement('canvas');
  const roomCtx = roomCanvas.getContext('2d');

  let width = 360;
  let height = 204;
  let projection = null;
  let pickedCourses = [];
  const fieldPainter = createRockFieldPainter(doc);
  const chartModel = new ChartWorldModel();
  const chartView = new ChartView({ flight: true });
  const places = loadSurveyArt(runtimeAssetUrl('assets/ui/renders/minimap-places.png', import.meta.url));
  let hullId = null, hull = null;
  const chartMinimap = createChartGroundViewport({ model: chartModel, view: chartView });
  const groundStationsScratch = [];
  const groundSnapshotScratch = {
    simTime: 0,
    playerId: null,
    currentSectorId: null,
    world: null,
    content: null,
    entityList: groundStationsScratch,
  };
  // Keep the chart ground cache separate from live moving rocks: bake static sector terrain,
  // stations/gates and dormant field rocks only, while live asteroids paint in drawLiveRocks.
  function minimapGroundSnapshot(state) {
    groundStationsScratch.length = 0;
    const index = state.entityIndex;
    if (entityIndexMarked(index) && index.ready !== false && Array.isArray(index.stations)) {
      for (let i = 0; i < index.stations.length; i += 1) {
        const e = index.stations[i];
        if (e && e.alive !== false) groundStationsScratch.push(e);
      }
    } else if (Array.isArray(state.entityList)) {
      for (let i = 0; i < state.entityList.length; i += 1) {
        const e = state.entityList[i];
        if (e && e.alive !== false && e.type === 'station') groundStationsScratch.push(e);
      }
    } else if (state.entities && typeof state.entities.values === 'function') {
      for (const e of state.entities.values()) {
        if (e && e.alive !== false && e.type === 'station') groundStationsScratch.push(e);
      }
    }
    groundSnapshotScratch.simTime = state.simTime;
    groundSnapshotScratch.playerId = state.playerId;
    groundSnapshotScratch.currentSectorId = state.currentSectorId;
    groundSnapshotScratch.world = state.world;
    groundSnapshotScratch.content = state.content;
    return groundSnapshotScratch;
  }
  let chartRefreshAt = -Infinity;
  let chartSector = null;
  let chartAsteroidVersion = null;
  const occupiedRects = [];
  // The cluster-count boxes drawn this frame: label placement treats them as obstacles so a name
  // never prints over a count (pooled objects, no per-frame allocation).
  const countRects = [];
  let countRectN = 0;
  // Retained scratch for seating the cluster numbers: the numbers asked for, their order, and the
  // pips no number may cover (the nearest attacker, bosses, the selected contact, the rock in hand and
  // every pip that carries a number of its own).
  const countQueue = [];
  let countQueueN = 0;
  const countOrder = [];
  const countPips = [];
  let countPipN = 0;
  const byCountRank = (a, b) => a.rank - b.rank || a.d2 - b.d2 || a.y - b.y || a.x - b.x;
  const rectHits = (r, x, y, w, h) => r.x < x + w && r.x + r.w > x && r.y < y + h && r.y + r.h > y;
  const hitFlashes = [];
  const hoverTargets = [];
  let drawHalo = createHaloCache(doc, dpr);
  let drawCountGlyph = createCountGlyphCache(doc, dpr);

  let staticKey = '';
  let roomBaseKey = '';
  let roomAnchorX = NaN;
  let roomAnchorZ = NaN;
  let roomScale = NaN;
  let staticRebuilds = 0;
  let roomRebuilds = 0;
  let drawCalls = 0;
  const drawCostSamples = [];
  const steadyCostSamples = [];
  const textWidthMemo = new Map();
  // The one size every word on this canvas is drawn at: it renders at the HUD text floor (14 px) or more at
  // the size the chart is shown (hudCanvasTextPx). A box under RADAR_NAMES_MIN_BOX_PX wide (the phone's)
  // shows shapes only: the objective's name and distance live in the mission strip there.
  let textPx = hudCanvasTextPx(1);
  let showNames = true;
  let textScaleKey = '';

  // Label text never touches the on-screen canvas. Setting a font, measuring or drawing text on a
  // canvas that is in the document makes the browser bring the page's styles up to date first,
  // and after a frame of HUD writes that was the most expensive single function in a round-6 Swarm
  // fight (44 ms of every second). Text is measured on a detached canvas and rasterised once per
  // run into a small detached sprite (outline row above, fill row below); a label is then a plate
  // plus blits. The part of a label that changes all the time (the distance) is composed from
  // one-character sprites, so a changing number costs no text work at all.
  const TEXT_PAD = 3;
  let textRowHeight = Math.ceil(textPx) + 6;
  const TEXT_SPRITE_MAX = 192;
  const textSprites = new Map();
  const steadyLabelCache = new Map();
  const STEADY_LABEL_MAX = 96;
  let steadyLabelLayouts = 0;
  let captionWordLayouts = 0;
  let measureCtx = null;
  const textMeasureCtx = () => {
    if (measureCtx === null) {
      const c = typeof doc.createElement === 'function' ? doc.createElement('canvas') : null;
      measureCtx = (c && c.getContext && c.getContext('2d')) || false;
    }
    return measureCtx || ctx;
  };
  const measureLabelText = (text, weight) => {
    const key = `w|${weight}|${text}`;
    let w = textWidthMemo.get(key);
    if (w === undefined) {
      const g = textMeasureCtx();
      g.font = canvasFont(weight, textPx, 'read');
      w = g.measureText(text).width;
      if (textWidthMemo.size >= 256) textWidthMemo.clear();
      textWidthMemo.set(key, w);
    }
    return w;
  };
  const textSprite = (text, weight, color, outlined) => {
    const key = `${weight}|${color}|${outlined ? 1 : 0}|${text}`;
    let sprite = textSprites.get(key);
    if (sprite !== undefined) return sprite;
    sprite = null;
    const w = measureLabelText(text, weight);
    const canvasEl = typeof doc.createElement === 'function' ? doc.createElement('canvas') : null;
    const g = canvasEl && canvasEl.getContext && canvasEl.getContext('2d');
    if (g && typeof g.fillText === 'function' && typeof g.drawImage === 'function') {
      const cssW = Math.ceil(w) + TEXT_PAD * 2;
      canvasEl.width = Math.max(1, Math.ceil(cssW * dpr));
      canvasEl.height = 2 * Math.max(1, Math.ceil(textRowHeight * dpr));
      g.setTransform(dpr, 0, 0, canvasEl.height / (2 * textRowHeight), 0, 0);
      g.font = canvasFont(weight, textPx, 'read');
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      if (outlined) {
        g.strokeStyle = 'rgba(4, 12, 18, 0.92)';
        g.lineWidth = 2.4;
        g.strokeText(text, TEXT_PAD, textRowHeight * 0.5);
      }
      g.fillStyle = color;
      g.fillText(text, TEXT_PAD, textRowHeight * 1.5);
      sprite = { canvas: canvasEl, w, outlined };
    }
    if (textSprites.size >= TEXT_SPRITE_MAX) {
      textSprites.clear();
      steadyLabelCache.clear();
    }
    textSprites.set(key, sprite);
    return sprite;
  };
  // Blit one row (0 = outline, 1 = fill) of a text sprite with its text origin at x, centred on midY.
  const blitTextRow = (g, sprite, row, x, midY) => {
    const sw = sprite.canvas.width;
    const sh = sprite.canvas.height * 0.5;
    // Align the cached glyph's source and destination pixels. Rescaling the
    // rounded backing width a second time softened small moving numerals.
    const left = Math.round((x - TEXT_PAD) * dpr) / dpr;
    const top = Math.round(midY * dpr - sh / 2) / dpr;
    g.drawImage(sprite.canvas, 0, row * sh, sw, sh, left, top, sw / dpr, sh / dpr);
  };
  // The steady part of a label (the name) is cached once by steady text, weight/colour (role) and
  // text size / pixel ratio (zoom); the changing distance is composed live from glyph sprites.
  const steadyLabel = (text, weight, color) => {
    if (!text) return null;
    const key = `${textPx.toFixed(2)}|${dpr}|${weight}|${color}|${text}`;
    let entry = steadyLabelCache.get(key);
    if (entry !== undefined) return entry;
    steadyLabelLayouts += 1;
    const sprite = textSprite(text, weight, color, true);
    entry = sprite
      ? { sprite, w: sprite.w, ok: true }
      : { sprite: null, w: measureLabelText(text, weight), ok: false };
    if (steadyLabelCache.size >= STEADY_LABEL_MAX) steadyLabelCache.clear();
    steadyLabelCache.set(key, entry);
    return entry;
  };
  const changingRuns = [];
  // The changing part (the distance) is live: one cached glyph sprite per character.
  // Returns its text width, negative when a sprite could not be made on this host.
  const collectChangingRuns = (changing, weight, color) => {
    changingRuns.length = 0;
    if (!changing) return 0;
    let w = 0;
    let ok = true;
    for (let i = 0; i < changing.length; i += 1) {
      const ch = changing[i];
      if (ch === ' ') { w += measureLabelText(' ', weight); changingRuns.push(null); continue; }
      const sprite = textSprite(ch, weight, color, true);
      if (!sprite) { ok = false; w += measureLabelText(ch, weight); continue; }
      changingRuns.push(sprite);
      w += sprite.w;
    }
    return ok ? w : -w;
  };
  const drawLabelRuns = (g, weight, x, midY, steadyEntry, changing) => {
    const space = measureLabelText(' ', weight);
    for (let row = 0; row < 2; row += 1) {
      let at = x;
      if (steadyEntry && steadyEntry.sprite) {
        blitTextRow(g, steadyEntry.sprite, row, at, midY);
        at += steadyEntry.w;
      } else if (steadyEntry) {
        at += steadyEntry.w;
      }
      for (let i = 0; i < changing.length; i += 1) {
        const sprite = changing[i];
        if (!sprite) { at += space; continue; }
        blitTextRow(g, sprite, row, at, midY);
        at += sprite.w;
      }
    }
  };
  const paintLabelPlate = (g, tagged, x, y, w, h) => {
    g.fillStyle = 'rgba(4, 11, 19, .8)';
    g.fillRect(x, y, w, h);
    if (tagged) {
      g.fillStyle = COLOR_COURSE;
      g.fillRect(x, y + 1, 1.5, h - 2);
    }
  };
  // Fonts that land late change every measured width, so the sprites go with them.
  if (doc.fonts && typeof doc.fonts.addEventListener === 'function') {
    doc.fonts.addEventListener('loadingdone', () => {
      textSprites.clear();
      textWidthMemo.clear();
      steadyLabelCache.clear();
    });
  }

  // Pointer hover state — rect cached ONLY in pointer/resize events, NEVER inside draw().
  let cachedRect = null;
  let hoverActive = false;
  let hoverX = -999;
  let hoverY = -999;

  const paintMapBackdrop = () => {
    const cut = chamferSize(width);
    // A quiet rectangular field keeps the full width usable over bright scenery.
    if (wellCtx) {
      const g = wellCtx;
      g.clearRect(0, 0, width, height);
      g.save();
      defineChamferPath(g, width, height, 0.5, cut);
      g.clip();
      // A dark sensor well holds the glyph contrast over a sunlit berth.
      const bed = g.createLinearGradient?.(0, 0, 0, height);
      bed?.addColorStop(0, 'rgba(13, 38, 54, .96)');
      bed?.addColorStop(1, 'rgba(5, 18, 29, .95)');
      g.fillStyle = bed || 'rgba(7, 24, 35, .94)';
      g.fillRect(0, 0, width, height);
      g.lineWidth = 1;
      g.strokeStyle = 'rgba(158, 207, 224, .32)';
      g.stroke();
      g.restore();
    }
  };

  const syncLayerSizes = () => {
    const pw = Math.max(1, Math.round(width * dpr));
    const ph = Math.max(1, Math.round(height * dpr));
    const rw = Math.max(1, Math.round((width + ROOM_SCROLL_PAD * 2) * dpr));
    const rh = Math.max(1, Math.round((height + ROOM_SCROLL_PAD * 2) * dpr));

    canvas.width = pw;
    canvas.height = ph;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (castCtx) {
      castCanvas.width = pw;
      castCanvas.height = Math.round(30 * dpr);
      castCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    if (wellCtx) {
      wellCanvas.width = pw;
      wellCanvas.height = ph;
      wellCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    if (staticCtx) {
      staticCanvas.width = pw;
      staticCanvas.height = ph;
      staticCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    if (roomCtx) {
      roomCanvas.width = rw;
      roomCanvas.height = rh;
      roomCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    paintMapBackdrop();
    staticKey = '';
    roomBaseKey = '';
    chartSector = null;
    chartAsteroidVersion = null;
    chartRefreshAt = -Infinity;
    roomAnchorX = NaN;
    roomAnchorZ = NaN;
    roomScale = NaN;
  };

  // A sized HUD enlarges the chart with the CSS scale property, which does not resize the canvas, so at
  // 1.5 a 1x bitmap was stretched and soft. The flight instrument passes the HUD's drawn size (hudSize.js
  // flightHudSize) before each paint; the backing stores, sprites and caches follow it, held to the same
  // 2.5 pixel-ratio ceiling as the screen's own. Only a change rebuilds anything.
  const PIXEL_RATIO_CEIL = Math.max(2.5, Number(baseDpr) || 1);
  let displayScale = 1;
  const setDisplayScale = (size) => {
    const next = Number(size) > 0 ? Number(size) : 1;
    if (next === displayScale) return;
    displayScale = next;
    const ratio = Math.min(PIXEL_RATIO_CEIL, (Number(baseDpr) || 1) * next);
    if (Math.abs(ratio - dpr) < 1e-3) return;
    dpr = ratio;
    drawHalo = createHaloCache(doc, dpr);
    drawCountGlyph = createCountGlyphCache(doc, dpr);
    textSprites.clear();
    steadyLabelCache.clear();
    syncLayerSizes();
  };

  // Words are sized from how big the canvas is actually SHOWN: CSS box width (with any CSS scale on it) over
  // the logical width. Measured only when the box, the HUD size or the window changes, never per frame.
  function syncTextScale() {
    const view = doc.defaultView;
    const key = `${width}|${height}|${displayScale}|${view ? view.innerWidth : 0}x${view ? view.innerHeight : 0}`;
    if (key === textScaleKey) return;
    const rect = typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null;
    const measured = !!(rect && rect.width > 0);
    textScaleKey = key;
    showNames = !measured || rect.width >= RADAR_NAMES_MIN_BOX_PX;
    const nextPx = hudCanvasTextPx(measured ? rect.width / width : 1) * clamp((measured ? rect.width : width) / 280, 1, 1.16);
    if (Math.abs(nextPx - textPx) < 0.01) return;
    textPx = nextPx;
    textRowHeight = Math.ceil(textPx) + 6;
    textSprites.clear();
    textWidthMemo.clear();
    steadyLabelCache.clear();
    staticKey = '';
  }

  // The phone's chart box is 96 px square; the logical size follows the box so the canvas is never stretched.
  const MIN_CHART_W = 80;
  const MIN_CHART_H = 80;
  const setSize = (w, h) => {
    width = Math.max(MIN_CHART_W, Math.round(w));
    height = Math.max(MIN_CHART_H, Math.round(h));
    syncLayerSizes();
  };
  setSize(width, height);

  const onPointerEnter = (ev) => {
    cachedRect = typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null;
    if (cachedRect && cachedRect.width > 0 && cachedRect.height > 0) {
      hoverActive = true;
      hoverX = ((ev.clientX - cachedRect.left) * width) / cachedRect.width;
      hoverY = ((ev.clientY - cachedRect.top) * height) / cachedRect.height;
    }
  };
  const onPointerMove = (ev) => {
    if (!cachedRect || !(cachedRect.width > 0) || !(cachedRect.height > 0)) {
      cachedRect = typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null;
    }
    if (cachedRect && cachedRect.width > 0 && cachedRect.height > 0) {
      hoverActive = true;
      hoverX = ((ev.clientX - cachedRect.left) * width) / cachedRect.width;
      hoverY = ((ev.clientY - cachedRect.top) * height) / cachedRect.height;
    }
  };
  const onPointerLeave = () => {
    hoverActive = false;
    hoverX = -999;
    hoverY = -999;
    cachedRect = null;
  };
  if (typeof canvas.addEventListener === 'function') {
    canvas.addEventListener('pointerenter', onPointerEnter);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);
  }

  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(([entry]) => {
    const { width: w, height: h } = entry.contentRect;
    textScaleKey = '';
    cachedRect = null;
    if (w >= MIN_CHART_W && h >= MIN_CHART_H && (Math.round(w) !== width || Math.round(h) !== height)) {
      setSize(w, h);
      requestDraw();
    }
  }) : null;
  observer?.observe(canvas);

  function paintStaticLayer({
    range, blind, cut, showRangeLabel = true,
  }) {
    const g = staticCtx;
    if (!g) return;
    g.clearRect(0, 0, width, height);
    g.save();
    defineChamferPath(g, width, height, 0.5, cut);
    g.clip();
    // Small maps announce range instead of covering contacts with text.
    // A scale bar measures real map distance instead of labelling the sensor radius.
    const pxPerUnit = Math.min(width, height) * .43 / range;
    const units = [2000, 1000, 500, 200, 100, 50, 20, 10].find(u => u * pxPerUnit <= 57) || 10;
    const rangeLabel = formatMinimapDistance(units);
    if (rangeLabel && showNames && showRangeLabel) {
      g.font = canvasFont(600, textPx, 'data');
      g.textAlign = 'right';
      g.textBaseline = 'bottom';
      g.fillStyle = 'rgba(196, 228, 238, 0.88)';
      g.fillText(rangeLabel, width - 14, height - 12);
      const right = width - 14.5, left = right - Math.round(units * pxPerUnit);
      g.strokeStyle = 'rgba(179, 221, 236, .8)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(left, height - 11); g.lineTo(left, height - 7.5);
      g.lineTo(right, height - 7.5); g.lineTo(right, height - 11);
      g.stroke();
    }


    if (blind) {
      g.font = canvasFont(600, textPx, 'read');
      g.textAlign = 'left';
      g.textBaseline = 'top';
      g.fillStyle = COLOR_COURSE;
      g.fillText('Sensors blocked', 16, 10);
    }

    g.restore();
  }

  const liveRockScratch = [];
  const rockPoint = { x: 0, y: 0 };
  const hostileOrderScratch = [];
  const hostileCellScratch = new Map();
  const neutralCellScratch = new Map();
  const labelObstacles = [];
  const captionWordCache = new WeakMap();
  const jobMemo = new WeakMap();
  // Contact fade + scale entrance: contacts present on the initial frame seed immediately (full
  // size/alpha, so bench stills and arrival paints never catch them mid-fade); newly appearing
  // contacts ease in smoothly over CONTACT_ENTER_MS unless reduced motion is on.
  const contactSeenAt = new Map();
  const activeContactIds = new Set();
  const contactEntryScratch = { scaleMul: 1, alphaMul: 1 };
  let contactsSeeded = false;

  function contactEntryMotion(id, nowMs, reduced) {
    contactEntryScratch.scaleMul = 1;
    contactEntryScratch.alphaMul = 1;
    if (id == null) return contactEntryScratch;
    activeContactIds.add(id);
    if (reduced || !contactsSeeded) {
      if (!contactSeenAt.has(id)) contactSeenAt.set(id, -Infinity);
      return contactEntryScratch;
    }
    let seenAt = contactSeenAt.get(id);
    if (seenAt === undefined) {
      seenAt = nowMs;
      contactSeenAt.set(id, seenAt);
    }
    if (seenAt === -Infinity) return contactEntryScratch;
    const elapsed = nowMs - seenAt;
    if (!(elapsed >= 0) || elapsed >= CONTACT_ENTER_MS) {
      contactSeenAt.set(id, -Infinity);
      return contactEntryScratch;
    }
    const u = clamp(elapsed / CONTACT_ENTER_MS, 0, 1);
    const eased = 1 - (1 - u) * (1 - u) * (1 - u);
    contactEntryScratch.scaleMul = 0.62 + 0.38 * eased;
    contactEntryScratch.alphaMul = 0.15 + 0.85 * eased;
    return contactEntryScratch;
  }

  /**
   * Individual rocks, drawn live from their current positions: cover monoliths as outlined
   * polygons, throwable rocks as bright chips, a rock in flight with a short tail.
   */
  function drawLiveRocks(rocks, project, scale, cut, cx, cy) {
    const picks = liveRockScratch;
    let count = 0;
    for (let i = 0; i < rocks.length; i += 1) {
      const rock = rocks[i];
      if (!isRockRecord(rock)) continue;
      const at = project(rock.pos.x, rock.pos.z, rockPoint);
      if (!pointInsideChamfer(at.x, at.y, width, height, 6, cut)) continue;
      const pick = picks[count++] ??= {};
      pick.rock = rock;
      pick.x = at.x;
      pick.y = at.y;
      pick.d2 = (at.x - cx) ** 2 + (at.y - cy) ** 2;
      pick.monolith = isMonolithRock(rock);
      if (count > MAX_ROCK_MARKS * 4) break;
    }
    picks.length = count;
    if (!picks.length) return;
    if (picks.length > MAX_ROCK_MARKS) picks.sort((a, b) => a.d2 - b.d2);
    const n = Math.min(picks.length, MAX_ROCK_MARKS);
    ctx.save();
    // Keep the wider field at its real coordinates. Batch distant chips without
    // a second, resampled copy under each of the near rock silhouettes.
    if (n < picks.length) {
      ctx.fillStyle = 'rgba(194, 168, 131, .86)';
      ctx.beginPath();
      for (let i = n; i < picks.length; i++) {
        const p = picks[i];
        const r = clamp(p.rock.radius * scale || 1, 1, 4);
        ctx.moveTo(p.x - r, p.y);
        ctx.lineTo(p.x + r * .35, p.y - r);
        ctx.lineTo(p.x + r, p.y + r * .5);
        ctx.lineTo(p.x - r * .5, p.y + r);
        ctx.closePath();
      }
      ctx.fill();
    }
    // Monoliths (cover): outlined polygons.
    ctx.fillStyle = COLOR_ROCK_MONOLITH_FILL;
    ctx.strokeStyle = COLOR_ROCK_MONOLITH_STROKE;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    let any = false;
    for (let i = 0; i < n; i += 1) {
      const p = picks[i];
      const r = Number(p.rock.radius) || 12;
      if (!p.monolith) continue;
      any = true;
      drawDeterministicRockPolygon(ctx, p.x, p.y, clamp(r * scale, 4.2, 16), p.rock.id, 6);
    }
    if (any) { ctx.fill(); ctx.stroke(); }
    // Throwable rocks: small bright chips.
    ctx.fillStyle = COLOR_ROCK_AMMO_FILL;
    ctx.strokeStyle = 'rgba(6, 16, 24, 0.85)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    any = false;
    for (let i = 0; i < n; i += 1) {
      const p = picks[i];
      if (p.monolith) continue;
      any = true;
      drawDeterministicRockPolygon(ctx, p.x, p.y, clamp((Number(p.rock.radius) || 12) * scale, 2.3, 4.2), p.rock.id, 5);
    }
    if (any) { ctx.fill(); ctx.stroke(); }
    // A rock in flight (thrown, shoved, towed) carries a tail so the throw reads.
    ctx.strokeStyle = COLOR_ICE;
    ctx.lineWidth = 1.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < n; i += 1) {
      const v = picks[i].rock.vel;
      const sp = v ? Math.hypot(v.x || 0, v.z || 0) : 0;
      if (!(sp > 30)) continue;
      const len = clamp(sp * scale * 0.5, 5, 14);
      ctx.moveTo(picks[i].x, picks[i].y);
      // Screen axes are the world's mirrored (see `project`), so heading on screen is -vel.
      ctx.lineTo(picks[i].x - (v.x / sp) * len, picks[i].y - (v.z / sp) * len);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Keep the room's rounded pose directly instead of formatting every wall
  // into a cache key. Split out live hazards in the same pass.
  const wallPoses = [];
  const thermalWalls = [];
  function sampleRoomWalls(walls) {
    thermalWalls.length = 0;
    let count = 0;
    let changed = false;
    for (let i = 0; i < walls.length; i++) {
      const wall = walls[i];
      if (!wall?.pos || wall.alive === false) continue;
      const kind = wall.data?.roomKind;
      if (kind === 'furnace' || kind === 'crusher') {
        thermalWalls.push(wall);
        continue;
      }
      const id = wall.id ?? i;
      const x = Math.round(wall.pos.x);
      const z = Math.round(wall.pos.z);
      const rotation = Math.round((Number(wall.rot) || 0) * 20);
      const pose = wallPoses[count++] ??= {};
      if (pose.id !== id || pose.x !== x || pose.z !== z || pose.rotation !== rotation) {
        pose.id = id;
        pose.x = x;
        pose.z = z;
        pose.rotation = rotation;
        changed = true;
      }
      pose.wall = wall;
    }
    if (wallPoses.length !== count) changed = true;
    wallPoses.length = count;
    return changed;
  }

  function paintRoomLayer({ project, scale, rotation, rocks, infrastructure }) {
    const g = roomCtx;
    if (!g) return;
    const rw = width + ROOM_SCROLL_PAD * 2;
    const rh = height + ROOM_SCROLL_PAD * 2;
    g.clearRect(0, 0, rw, rh);
    g.save();

    // Restore the surveyed contours and station plans to the scrolling layer.
    // Moving ammunition is still projected independently each paint.
    fieldPainter.paint(g, rocks, project, scale, rw, rh, {
      dpr, minPx: 7, maxPx: 21, fill: 'rgba(58, 156, 183, .16)', contour: 'rgba(114, 198, 224, .28)',
    });
    for (const { entity, gate } of infrastructure) {
      if (!entity?.pos || gate || entity.data?.roomOwner) continue;
      const at = project(entity.pos.x, entity.pos.z);
      if (at.x < -120 || at.y < -120 || at.x > rw + 120 || at.y > rh + 120) continue;
      const plan = tradeHubPlan(entity);
      if (plan && plan.radius * scale >= 11) {
        drawTradeHubPlan(g, plan, project(plan.center.x, plan.center.z), scale, rotation);
      } else if (!PLACE_COLUMN.has(entity.data?.archetypeGlb) && entity.radius * scale >= 6) {
        const manifest = resolveCollisionProxyManifest(entity);
        if (manifest) traceFootprint(g, proxyWorldPrimitives(entity, manifest), project, scale, rotation);
      }
    }

    // Solid arena walls / reflective bank plates / gates (crisp architectural lines).
    // Moving rocks draw live in drawLiveRocks so the cached room layer stays static.
    for (let i = 0; i < wallPoses.length; i++) {
      const wall = wallPoses[i].wall;
      const kind = wall.data?.roomKind;
      const at = project(wall.pos.x, wall.pos.z);
      if (at.x < -40 || at.x > rw + 40 || at.y < -40 || at.y > rh + 40) continue;
      if (wall.data?.foundryPlate || kind === 'plate' || kind === 'shutter') {
        drawArenaPlate(g, wall, at, scale, rotation);
      } else {
        const manifest = resolveCollisionProxyManifest(wall);
        const primitives = manifest ? proxyWorldPrimitives(wall, manifest) : null;
        if (primitives && primitives.length) {
          traceFootprint(g, primitives, project, scale, rotation);
        } else {
          const rPx = clamp((wall.radius || 18) * scale, 3, 18);
          g.fillStyle = COLOR_WALL_FILL;
          g.strokeStyle = COLOR_WALL_STROKE;
          g.lineWidth = 1.5;
          g.beginPath();
          g.arc(at.x, at.y, rPx, 0, TAU);
          g.fill();
          g.stroke();
        }
      }
    }

    g.restore();
  }

  function recordHit({ angle = 0, atMs = 0, strength = 1, layer = 'hull' } = {}) {
    if (!Number.isFinite(angle)) return;
    const entry = hitFlashes.length < 4 ? {} : hitFlashes.shift();
    entry.angle = angle;
    entry.atMs = Number.isFinite(atMs) ? atMs : 0;
    entry.strength = clamp(Number(strength) || 1, 0.35, 1);
    entry.layer = layer || 'hull';
    hitFlashes.push(entry);
  }

  function resetSector() {
    castCanvas.hidden = true;
    hitFlashes.length = 0;
    contactSeenAt.clear();
    activeContactIds.clear();
    contactsSeeded = false;
    staticKey = '';
    roomBaseKey = '';
    chartSector = null;
    chartAsteroidVersion = null;
    chartRefreshAt = -Infinity;
    roomAnchorX = NaN;
    roomAnchorZ = NaN;
    roomScale = NaN;
  }

  function paint({
    player,
    state = null,
    range,
    gunRange = 0,
    objective = null,
    infrastructure = [],
    neutral = [],
    hostile = [],
    offRangeHostiles = [],
    ghosts = [],
    courses = [],
    rocks = [],
    roomWalls = [],
    mines = [],
    activeFields = [],
    staticHazards,
    staticHazardCount = staticHazards?.length ?? 0,
    heatZone = null,
    targetId = null,
    leadAimPos = null,
    blind = false,
    reducedMotion = false,
    reduceFlash = false,
    nowMs = 0,
    sectorId = '',
    asteroidVersion = 0,
    isSwarm = false,
    expanded = false,
    stanceOf = null,
    colorOf = null,
    jobColors = true,
    castAnnounce = null,
    berthTarget = null,
  }) {
    const t0 = typeof performance !== 'undefined' && performance.now ? performance.now() : 0;
    syncTextScale();
    const cut = chamferSize(width);

    // The flight projection owns the fix, including a berth outside sensor range.
    const fix = objective?.waypointPos;
    const target = Number.isFinite(fix?.x) && Number.isFinite(fix?.z) ? fix : null;

    // North-up keeps bearing reading instantaneous in both Adventure and Swarm
    const rotation = 0;
    // Contacts, course hits and bearings use the same full chamfer in both ranges.
    const scopeR = Math.min(width, height) * 0.43;
    const scale = scopeR / Math.max(100, range);
    // The phone's 96 px box draws every mark smaller so a fight still reads as separate ships;
    // the desktop box (204 px high and up) keeps full size.
    const markScale = clamp(Math.min(width, height) / 180, 0.62, 1);
    const cx = width * 0.5;
    const cy = height * 0.5;
    const originX = player.pos.x;
    const originZ = player.pos.z;
    const project = (x, z, out = {}) => {
      out.x = cx - (x - originX) * scale;
      out.y = cy - (z - originZ) * scale;
      return out;
    };
    projection = project;

    // 1. Static Layer (blind warning and range) — quantized to displayed resolution (100m at km scale, 25m below)
    const rangeStep = range >= 1000 ? 25 : 5;
    const rangeKey = Math.max(100, Math.round(range / rangeStep) * rangeStep);
    const fight = isSwarm || fightGlassOn(state, doc?.body);
    const nextStaticKey = `${width}|${height}|${dpr}|${rangeKey}|${blind ? 1 : 0}|${isSwarm ? 1 : 0}|${expanded ? 1 : 0}|${textPx.toFixed(2)}|${fight ? 1 : 0}`;
    if (nextStaticKey !== staticKey) {
      paintStaticLayer({ range: rangeKey, blind, cut, showRangeLabel: !fight });
      staticKey = nextStaticKey;
      staticRebuilds += 1;
    }

    // 2. Oversized world-anchored scrolling & softly-scalable Room Layer (arena walls and shutters).
    // Rebuilt on sector/wall/shutter motion, >10% zoom shift, or flying past the ±42px scroll pad.
    // Field membership changes rebake its outline. Moving ammunition stays independent.
    const wallsChanged = sampleRoomWalls(roomWalls);
    const nextRoomBaseKey = `${width}|${height}|${dpr}|${sectorId}|${roomWalls.length}|${staticHazardCount}|${infrastructure.length}|${asteroidVersion}`;
    const zoomRatio = Number.isFinite(roomScale) && roomScale > 0 ? scale / roomScale : Infinity;
    const driftPx = Number.isFinite(roomAnchorX) ? Math.abs((originX - roomAnchorX) * scale) : Infinity;
    const driftPy = Number.isFinite(roomAnchorZ) ? Math.abs((originZ - roomAnchorZ) * scale) : Infinity;
    const zoomDirty = !(zoomRatio > 0.90 && zoomRatio < 1.11);
    if (wallsChanged || nextRoomBaseKey !== roomBaseKey || zoomDirty || driftPx > ROOM_SCROLL_PAD - 6 || driftPy > ROOM_SCROLL_PAD - 6) {
      roomAnchorX = originX;
      roomAnchorZ = originZ;
      roomScale = scale;
      const roomCx = cx + ROOM_SCROLL_PAD;
      const roomCy = cy + ROOM_SCROLL_PAD;
      const roomProject = (x, z) => ({
        x: roomCx - (x - roomAnchorX) * roomScale,
        y: roomCy - (z - roomAnchorZ) * roomScale,
      });
      paintRoomLayer({ project: roomProject, scale: roomScale, rotation, rocks, infrastructure });
      roomBaseKey = nextRoomBaseKey;
      roomRebuilds += 1;
    }

    // Refresh the chart's ground projection periodically or when dormant field membership changes;
    // live contacts and movable asteroids draw on the tactical layer so moving marks never leave
    // stale baked ghosts in the ground cache.
    const fieldMembershipChanged = chartAsteroidVersion !== null && asteroidVersion !== chartAsteroidVersion;
    if (state && (sectorId !== chartSector || fieldMembershipChanged || nowMs < chartRefreshAt || nowMs - chartRefreshAt >= ROOM_FIELD_REFRESH_MS)) {
      chartModel.refresh(minimapGroundSnapshot(state), MINIMAP_CHART_REFRESH);
      chartSector = sectorId;
      chartAsteroidVersion = asteroidVersion;
      chartRefreshAt = nowMs;
    }
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    defineChamferPath(ctx, width, height, 1.5, cut);
    ctx.clip();
    chartMinimap.draw(ctx, { pose: player, sizePx: { width, height }, spanWU: Math.min(width, height) / scale, state, pixelRatio: dpr });
    ctx.restore();
    // Keep the chart at full opacity. Only the scale and sensor warning sit above it.
    if (staticCtx) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(staticCanvas, 0, 0);
      ctx.restore();
    }

    ctx.save();
    defineChamferPath(ctx, width, height, 1.5, cut);
    ctx.clip();

    if (roomCtx && Number.isFinite(roomScale) && roomScale > 0) {
      const k = scale / roomScale;
      const drawW = (width + ROOM_SCROLL_PAD * 2) * k;
      const drawH = (height + ROOM_SCROLL_PAD * 2) * k;
      const blitX = cx + (originX - roomAnchorX) * scale - (cx + ROOM_SCROLL_PAD) * k;
      const blitY = cy + (originZ - roomAnchorZ) * scale - (cy + ROOM_SCROLL_PAD) * k;
      ctx.drawImage(roomCanvas, blitX, blitY, drawW, drawH);
    }
    drawLiveRocks(rocks, project, scale, cut, cx, cy);

    // 3. Dynamic hazards (soft gradient discs with one crisp thin edge): heat zones, furnaces/crushers, active force fields, mines
    if (heatZone && heatZone.active && heatZone.radius > 0 && heatZone.center) {
      const hzAt = project(heatZone.center.x, heatZone.center.z);
      const rPx = Math.max(6, heatZone.radius * scale);
      drawSoftDisc(ctx, hzAt.x, hzAt.y, rPx, {
        center: 'rgba(255, 92, 92, 0.24)',
        mid: 'rgba(255, 84, 96, 0.10)',
        edge: 'rgba(255, 102, 96, 0.18)',
        stroke: 'rgba(255, 108, 102, 0.58)',
        lineWidth: 1.0,
      });
    }

    for (let i = 0; i < thermalWalls.length; i++) {
      const wall = thermalWalls[i];
      const at = project(wall.pos.x, wall.pos.z);
      const rPx = clamp((wall.radius || 28) * scale, 7, 26);
      if (at.x + rPx < -8 || at.x - rPx > width + 8 || at.y + rPx < -8 || at.y - rPx > height + 8) continue;
      drawSoftDisc(ctx, at.x, at.y, rPx, {
        center: 'rgba(255, 128, 72, 0.34)',
        mid: 'rgba(255, 104, 56, 0.16)',
        edge: 'rgba(255, 125, 71, 0.24)',
        stroke: 'rgba(255, 134, 82, 0.76)',
        lineWidth: 1.15,
      });
      // Tiny thermal core diamond
      ctx.save();
      ctx.fillStyle = '#ffd18a';
      ctx.beginPath();
      ctx.moveTo(at.x, at.y - 3);
      ctx.lineTo(at.x + 3, at.y);
      ctx.lineTo(at.x, at.y + 3);
      ctx.lineTo(at.x - 3, at.y);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Active fields (snare wells, currents, player/environmental fields)
    if (activeFields.length) {
      for (let i = 0; i < activeFields.length; i += 1) {
        const field = activeFields[i];
        if (!field || !field.center || !(field.radius > 0)) continue;
        const at = project(field.center.x, field.center.z);
        const rPx = clamp(field.radius * scale, 6, Math.max(width, height));
        if (at.x + rPx < -8 || at.x - rPx > width + 8 || at.y + rPx < -8 || at.y - rPx > height + 8) continue;
        const hostileField = field.kind === 'snare' || field.kind === 'thermal' || field.tag === 'hostile';
        // A field bigger than the scope would wash the whole instrument: draw its edge only.
        const hugeField = rPx > Math.min(width, height) * 0.6;
        if (hugeField) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(at.x, at.y, rPx, 0, TAU);
          ctx.strokeStyle = hostileField ? 'rgba(255, 132, 86, 0.50)' : 'rgba(154, 232, 248, 0.44)';
          ctx.lineWidth = 1.0;
          ctx.stroke();
          ctx.restore();
        } else {
          drawSoftDisc(ctx, at.x, at.y, rPx, hostileField ? {
            center: 'rgba(255, 118, 76, 0.24)',
            mid: 'rgba(255, 102, 66, 0.10)',
            edge: 'rgba(255, 126, 82, 0.17)',
            stroke: 'rgba(255, 134, 88, 0.56)',
            lineWidth: 1.0,
          } : {
            center: 'rgba(142, 226, 246, 0.22)',
            mid: 'rgba(134, 218, 240, 0.08)',
            edge: 'rgba(154, 232, 248, 0.16)',
            stroke: 'rgba(154, 232, 248, 0.48)',
            lineWidth: 1.0,
          });
        }
      }
    }

    // Mines (soft gradient blast disc + spiked mine pip)
    if (mines.length) {
      let drawnMines = null;
      for (let i = 0; i < mines.length; i += 1) {
        const mine = mines[i];
        if (!mine || !mine.pos || mine.alive === false) continue;
        const at = project(mine.pos.x, mine.pos.z);
        if (!pointInsideChamfer(at.x, at.y, width, height, 6, cut)) continue;
        if (!drawnMines) drawnMines = [];
        drawnMines.push(at.x, at.y, clamp((mine.data?.triggerRadius || 55) * scale, 5, 22));
      }
      if (drawnMines) {
        for (let i = 0; i < drawnMines.length; i += 3) {
          drawSoftDisc(ctx, drawnMines[i], drawnMines[i + 1], drawnMines[i + 2], {
            center: 'rgba(255, 112, 74, 0.22)',
            mid: 'rgba(255, 104, 68, 0.09)',
            edge: 'rgba(255, 118, 78, 0.16)',
            stroke: 'rgba(255, 122, 82, 0.50)',
            lineWidth: 0.9,
          });
        }
        ctx.save();
        ctx.strokeStyle = '#ff7254';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        for (let i = 0; i < drawnMines.length; i += 3) {
          const mx = drawnMines[i], my = drawnMines[i + 1];
          ctx.moveTo(mx - 3.2, my); ctx.lineTo(mx + 3.2, my);
          ctx.moveTo(mx, my - 3.2); ctx.lineTo(mx, my + 3.2);
        }
        ctx.stroke();
        ctx.fillStyle = '#ffb86c';
        ctx.beginPath();
        for (let i = 0; i < drawnMines.length; i += 3) {
          const mx = drawnMines[i], my = drawnMines[i + 1];
          ctx.moveTo(mx + 1.8, my);
          ctx.arc(mx, my, 1.8, 0, TAU);
        }
        ctx.fill();
        ctx.restore();
      }
    }

    // Fresh contacts brighten locally without sweeping a ring over the terrain.
    const pingMaxR = Math.hypot(width * 0.5, height * 0.5);
    const pingPhase = reducedMotion ? 0 : (((nowMs % PING_PERIOD_MS) + PING_PERIOD_MS) % PING_PERIOD_MS) / PING_PERIOD_MS;
    const sweepFreshness = (x, y) => {
      if (reducedMotion) return 0;
      const reachFrac = (Math.hypot(x - cx, y - cy) / pingMaxR) * PING_TRAVEL_FRAC;
      const sincePass = (((pingPhase - reachFrac) % 1) + 1) % 1;
      return Math.exp(-(sincePass * PING_PERIOD_MS) / PING_DECAY_MS);
    };

    // Contacts that overlap on the scope merge into one glyph with a count beside it, so a busy
    // harbour reads as a few marks instead of confetti. No glyph wears a ring: the selected one
    // reads by its bright edge and soft glow alone.
    // Numbers are only gathered while the pips are drawn. They are seated together afterwards, so
    // the one that matters most picks its place first and the rest work around it.
    const queueClusterCount = (cell, color, rank) => {
      if (!(cell.count > 1)) return;
      // `kept` marks a pip already registered when it was drawn.
      if (!cell.kept) keepPipClear(cell.x, cell.y);
      const c = countQueue[countQueueN] || (countQueue[countQueueN] = {});
      countQueueN += 1;
      c.x = cell.x;
      c.y = cell.y;
      c.count = cell.count;
      c.color = color;
      c.rank = rank;
      c.d2 = (cell.x - cx) ** 2 + (cell.y - cy) ** 2;
    };
    const countSeatFree = (rect) => {
      if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > width || rect.y + rect.h > height) return false;
      if (rectHits(rect, cx - 16, 2, 32, 24)
          || (showNames && !fight && rectHits(rect, width - 78, height - 26, 72, 22))
          || (blind && rectHits(rect, 10, 6, 124, 20))) return false;
      // The player's own hull keeps the heading it draws at the centre.
      if (rectHits(rect, cx - HULL_CLEAR_PX, cy - HULL_CLEAR_PX, HULL_CLEAR_PX * 2, HULL_CLEAR_PX * 2)) return false;
      for (let i = 0; i < countPipN; i += 1) {
        if (rectHits(rect, countPips[i].x - 4.5, countPips[i].y - 4.5, 9, 9)) return false;
      }
      for (let i = 0; i < countRectN; i += 1) {
        const r = countRects[i];
        if (rectHits(rect, r.x, r.y, r.w, r.h)) return false;
      }
      return true;
    };
    const keepPipClear = (x, y) => {
      const pip = countPips[countPipN] || (countPips[countPipN] = { x: 0, y: 0 });
      countPipN += 1;
      pip.x = x;
      pip.y = y;
    };
    // Up and right of the pip as before; then the other three corners. A contact close enough to sit
    // in the hull's own clearing has none, so its number steps out beside the clearing, on its own
    // side first. In a crowd the corners fill up, so the rest of COUNT_SEATS steps a little further
    // out. A number with no free seat is left out for this paint. Its pip always stays.
    const seatClusterCounts = () => {
      countOrder.length = countQueueN;
      for (let i = 0; i < countQueueN; i += 1) countOrder[i] = countQueue[i];
      countOrder.sort(byCountRank);
      for (let i = 0; i < countQueueN; i += 1) {
        const c = countOrder[i];
        const text = c.count > 99 ? '99+' : String(c.count);
        const rect = countRects[countRectN] || (countRects[countRectN] = { x: 0, y: 0, w: 0, h: 0 });
        rect.w = text.length * textPx * 0.64 + 5;
        rect.h = textPx + 2;
        const atHull = Math.abs(c.x - cx) < HULL_CLEAR_PX + 5 && Math.abs(c.y - cy) < HULL_CLEAR_PX + 5;
        for (let seat = 0; seat < COUNT_SEATS.length + COUNT_HULL_SEATS; seat += 1) {
          const hullSeat = seat - COUNT_CORNER_SEATS;
          if (hullSeat >= 0 && hullSeat < COUNT_HULL_SEATS) {
            if (!atHull) continue;
            rect.x = (hullSeat === 0) === (c.x >= cx) ? cx + HULL_CLEAR_PX : cx - HULL_CLEAR_PX - rect.w;
            rect.y = c.y - rect.h * 0.5;
          } else {
            const at = COUNT_SEATS[hullSeat < 0 ? seat : seat - COUNT_HULL_SEATS];
            rect.x = at.side > 0 ? c.x + 5 : at.side < 0 ? c.x - 5 - rect.w : c.x - rect.w * 0.5;
            rect.y = c.y + at.px + at.rows * rect.h - rect.h * 0.5;
          }
          if (!countSeatFree(rect)) continue;
          countRectN += 1;
          drawCountGlyph(ctx, text, rect.x + 2, rect.y + rect.h * 0.5, c.color, canvasFont(700, textPx, 'data'));
          break;
        }
      }
    };

    countRectN = 0;
    countQueueN = 0;
    countPipN = 0;
    hoverTargets.length = 0;
    activeContactIds.clear();
    // `hostile` is the contact's stance toward the player; the caption ladder prefers an enemy.
    const registerHoverable = (entity, role, x, y, color, distWorld, hostile = false) => {
      hoverTargets.push({ entity, role, x, y, color, distWorld, hostile });
    };

    // 5. Ghosts (nebula-veiled contacts)
    if (ghosts.length) {
      ctx.save();
      ctx.fillStyle = '#9aa8bc';
      ctx.globalAlpha = 0.34;
      ctx.beginPath();
      for (let i = 0; i < ghosts.length; i += 1) {
        const at = project(ghosts[i].entity.pos.x, ghosts[i].entity.pos.z);
        if (!pointInsideChamfer(at.x, at.y, width, height, 8, cut)) continue;
        ctx.moveTo(at.x + 2.8, at.y);
        ctx.arc(at.x, at.y, 2.8, 0, TAU);
      }
      ctx.fill();
      ctx.restore();
    }

    // 6. Stations & Gates (in-range glyphs + proximity-sized rim pins for off-edge)
    let portLabel = null;
    let gateLabel = null;
    let namedPort = '';
    let market = false;
    const offEdgeInfra = [];
    // SHIFT-64 — the player's own berth, when already tracked, wears the shared
    // station glyph's cut-out centre over the ground diamond, so home stays
    // recognisable at local zoom instead of becoming a new symbol.
    const berthStationId = state?.ui?.dockedStationId || null;
    for (let i = 0; i < infrastructure.length; i += 1) {
      const mark = infrastructure[i];
      const entity = mark && mark.entity;
      if (!entity || !entity.pos || entity.data?.roomOwner) continue;
      const role = mark.gate ? 'gate' : 'station';
      const color = mark.gate ? TACTICAL_MAP_PALETTE.gate : TACTICAL_MAP_PALETTE.station;
      const at = project(entity.pos.x, entity.pos.z);
      const distW = Math.sqrt(mark.distanceSq || 0);
      if (pointInsideChamfer(at.x, at.y, width, height, 11, cut)) {
        const column = PLACE_COLUMN.get(entity.data?.archetypeGlb);
        const plan = column === 0 || entity.data?.collisionProxy === 'station_ring_hub'
          ? tradeHubPlan(entity) : null;
        const deckVisible = plan && plan.radius * roomScale >= 11;
        if (mark.gate && !isSwarm && !fight && showNames && !blind && (!gateLabel || distW < gateLabel.distW)) {
          gateLabel = { at, entity, distW };
        }
        if (!mark.gate && !isSwarm && !fight && showNames && (!portLabel || distW < portLabel.distW)) {
          portLabel = { at, entity, distW, radius: deckVisible ? plan.radius * scale : 11 };
        }
        if (!deckVisible && column != null && places?.naturalWidth) {
          const span = clamp((entity.data.dockRadius || entity.radius || 0) * 2 * scale,
            mark.gate ? 18 : expanded ? 17 : 29, 80) * markScale;
          ctx.save();
          ctx.translate(at.x, at.y);
          if (expanded && distW * scale < HULL_CLEAR_PX) ctx.globalAlpha = .26;
          ctx.rotate(entity.rot || 0);
          ctx.drawImage(places, column * 64, 0, 64, 64, -span / 2, -span / 2, span, span);
          ctx.restore();
        } else if (!deckVisible) {
          drawRoleGlyph(ctx, role, 'infra', at.x, at.y, 0, { color, scale: markScale });
        }
        registerHoverable(entity, role, at.x, at.y, color, distW);
        if (!namedPort && entity !== objective?.station) namedPort = entity.data?.name || entity.name || (mark.gate ? 'Gate' : 'Station');
        if (entity.data?.services?.includes('trade')) market = true;
        if (berthStationId && role === 'station' && entity.data?.stationId === berthStationId) {
          drawStationGlyph(ctx, at.x, at.y);
        }
      } else {
        offEdgeInfra.push({ entity, role, color, at, distW });
      }
    }

    // 7. Unresolved scanner pings (clickable courses)
    pickedCourses = [];
    for (let i = 0; i < courses.length; i += 1) {
      const course = courses[i];
      if (!course || !course.pos) continue;
      const at = project(course.pos.x, course.pos.z);
      if (!pointInsideChamfer(at.x, at.y, width, height, 11, cut)) continue;
      pickedCourses.push(course);
      const fresh = sweepFreshness(at.x, at.y);
      ctx.save();
      ctx.strokeStyle = COLOR_ICE;
      ctx.globalAlpha = 0.7 + 0.3 * fresh;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(at.x, at.y, 4.8, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(at.x, at.y, 1.8, 0, TAU);
      ctx.fillStyle = COLOR_ICE;
      ctx.fill();
      ctx.restore();
      if (pickedCourses.length >= 4) break;
    }

    // 8. Neutral, Friendly, Loot, Wreck contacts (shapes + velocity tails + sweep refresh).
    // Only what matters at this zoom: salvage and wrecks show inside the near part of the scope
    // (the selected one always shows); traffic shows everywhere. Marks that land within one cell
    // of each other merge into the first one drawn, which carries the count.
    let firstWreck = null;
    const neutralCells = neutralCellScratch;
    neutralCells.clear();
    const nearLootPx = scopeR * 0.55;
    for (let i = 0; i < neutral.length; i += 1) {
      const mark = neutral[i];
      const entity = mark && mark.entity;
      if (!entity || !entity.pos || entity.alive === false || entity.type === 'mine') continue;
      const at = project(entity.pos.x, entity.pos.z);
      if (!pointInsideChamfer(at.x, at.y, width, height, 10, cut)) continue;
      const selected = entity.id === targetId || mark.selected;
      const role = classifyContactRole(entity);
      // DEMO-SWARM-HUD-1 Item 5: Adventure ambient civilian traffic has no place in a Swarm arena;
      // keep player wingmen, run-owned cohort craft, circuit escorts, salvage and wrecks.
      if (isSwarm && role === 'civilian'
        && !(entity.data && (entity.data.ownerId === player.id || entity.data.runCohort || entity.data.circuitEscort))) {
        continue;
      }
      const nearbyOnly = role === 'loot' || role === 'wreck' || role === 'machine';
      if (!selected && nearbyOnly) {
        const separation = Math.hypot(at.x - cx, at.y - cy);
        if (separation > nearLootPx) continue;
        // Survey resolves ports and routes. Individual salvage inside the
        // ship's silhouette remains on the local map and in the spoken readout.
        if (expanded && !isSwarm && separation < HULL_CLEAR_PX) {
          if (role === 'wreck' && !firstWreck) firstWreck = mark;
          continue;
        }
      }
      const cell = `${Math.floor(at.x / NEUTRAL_CLUSTER_CELL_PX)}:${Math.floor(at.y / NEUTRAL_CLUSTER_CELL_PX)}`;
      const held = neutralCells.get(cell);
      if (held && !selected) { held.count += 1; continue; }

      const stance = role === 'loot' ? 'loot'
        : role === 'wreck' ? 'wreck'
          : (stanceOf ? stanceOf(entity) : 'neutral');
      const color = role === 'loot' ? TACTICAL_MAP_PALETTE.objective
        : role === 'wreck' ? TACTICAL_MAP_PALETTE.wreck
          : (colorOf ? colorOf(entity) : (stance === 'friendly' ? TACTICAL_MAP_PALETTE.friendly : TACTICAL_MAP_PALETTE.neutral));
      const fresh = sweepFreshness(at.x, at.y);
      const entry = contactEntryMotion(entity.id, nowMs, reducedMotion);
      const alpha = ((selected ? 1 : 0.74) + 0.24 * fresh) * entry.alphaMul;
      if (role === 'wreck' && !firstWreck) firstWreck = mark;

      // Velocity tail showing heading of travel
      const vel = entity.vel;
      if (vel && !nearbyOnly) {
        const speed = Math.hypot(vel.x || 0, vel.z || 0);
        if (speed >= VELOCITY_MIN_SPEED) {
          const tailPx = clamp(speed * scale * 0.45, 5, 10);
          drawVelocityTail(ctx, at.x, at.y, -(vel.x / speed) * tailPx, -(vel.z / speed) * tailPx, color, alpha);
        }
      }

      if (selected) drawHalo(ctx, at.x, at.y, 12, hexToRgb(color), 0.28 * entry.alphaMul);

      const worldHeading = Number.isFinite(entity.rot)
        ? entity.rot
        : (vel && Math.hypot(vel.x || 0, vel.z || 0) > 1e-3 ? Math.atan2(vel.z, vel.x) : 0);
      drawRoleGlyph(ctx, role, stance, at.x, at.y, worldHeading - Math.PI / 2 + rotation, {
        color,
        scale: entry.scaleMul * markScale,
        alpha,
        selected,
      });
      if (selected) keepPipClear(at.x, at.y);
      if (!held) neutralCells.set(cell, { x: at.x, y: at.y, color, count: 1, kept: selected });
      registerHoverable(entity, role, at.x, at.y, color, Math.sqrt(mark.distanceSq || 0), stance === 'hostile');
    }
    // The loose rock the pilot is working: the one on the line, else the selected one, else the
    // nearest that can be thrown. Its chip stays uncovered and the number beside it seats early.
    const ropedId = state?.player?.tether?.active ? state.player.tether.targetId : null;
    let looseRock = null;
    let looseRockRank = Infinity;
    for (let i = 0; i < liveRockScratch.length; i += 1) {
      const pick = liveRockScratch[i];
      if (pick.monolith) continue;
      const rank = pick.rock.id === ropedId ? -2 : pick.rock.id === targetId ? -1 : pick.d2;
      if (rank < looseRockRank) { looseRock = pick; looseRockRank = rank; }
    }
    if (looseRock) keepPipClear(looseRock.x, looseRock.y);
    for (const c of neutralCells.values()) {
      if (c.count < NEUTRAL_COUNT_MIN) continue;
      const atRock = !!looseRock && Math.hypot(c.x - looseRock.x, c.y - looseRock.y) < NEUTRAL_CLUSTER_CELL_PX;
      queueClusterCount(c, NEUTRAL_COUNT_INK, atRock ? 1 : 3);
    }

    // The light swarm as a density under the ship marks: world cells, so they hold still as the pilot flies.
    drawCrowdDensity(ctx, state?.render?.lightCrowd, project, scale, TACTICAL_MAP_PALETTE.hostile);

    // 9. Hostiles (12-role silhouettes + velocity tails + sweep phosphor + off-edge rim pins)
    const visibleHostiles = [];
    const rimHostileCandidates = [];
    const hostileCells = hostileCellScratch;
    hostileCells.clear();
    // Pick one immediate threat from the sensor census before clustering.
    // A selected ship still keeps its own mark, even in the attacker's cell.
    let danger = null;
    let dangerSq = gunRange * gunRange;
    const orderedHostiles = hostileOrderScratch;
    orderedHostiles.length = 0;
    for (let i = 0; i < hostile.length; i += 1) {
      const mark = hostile[i];
      const entity = mark && mark.entity;
      if (!entity || entity.alive === false) continue;
      const ai = entity.data?.ai;
      if (mark.distanceSq < dangerSq && (ai?.targetId === player.id || ai?.forcePlayerTarget
        || mark.distanceSq < gunRange * gunRange * .0625)) {
        danger = entity;
        dangerSq = mark.distanceSq;
      }
      let job = jobMemo.get(entity);
      if (!job) {
        const classified = classifyContactRole(entity);
        // A ship that is hostile to you fights: one the data calls traffic is drawn as a skirmisher.
        const role = classified === 'civilian' ? 'skirmish' : classified;
        job = { role, boss: isBossContact(entity), cost: contactJobCost(entity, role) };
        jobMemo.set(entity, job);
      }
      orderedHostiles.push({ mark, role: job.role, boss: job.boss, rank: (entity.id === targetId ? 1e6 : 0) + job.cost });
    }
    orderedHostiles.sort((a, b) => Number(b.mark.entity === danger) - Number(a.mark.entity === danger)
      || b.rank - a.rank || a.mark.distanceSq - b.mark.distanceSq);

    for (let i = 0; i < orderedHostiles.length; i += 1) {
      const { mark, role, boss: isBoss } = orderedHostiles[i];
      const entity = mark.entity;
      if (!entity.pos || entity.alive === false) continue;
      const at = project(entity.pos.x, entity.pos.z);
      const distW = Math.sqrt(mark.distanceSq || 0);
      const selected = entity.id === targetId;
      if (!pointInsideChamfer(at.x, at.y, width, height, 10, cut)) {
        rimHostileCandidates.push({ entity, at, distW, selected });
        continue;
      }
      const cell = `${Math.floor(at.x / CLUSTER_CELL_PX)}:${Math.floor(at.y / CLUSTER_CELL_PX)}`;
      const held = hostileCells.get(cell);
      if (!selected && !isBoss && (held || hostileCells.size >= 32)) {
        if (held) held.count += 1;
        visibleHostiles.push({ x: at.x - cx, y: at.y - cy });
        continue;
      }

      const color = (jobColors && CONTACT_JOB_PALETTE[role]) || (colorOf ? colorOf(entity) : TACTICAL_MAP_PALETTE.hostile);
      const fresh = sweepFreshness(at.x, at.y);
      const entry = contactEntryMotion(entity.id, nowMs, reducedMotion);
      const urgent = entity === danger;
      const alpha = urgent ? 1 : ((selected || isBoss ? 0.96 : 0.78) + 0.22 * fresh) * entry.alphaMul;

      // Velocity tail showing direction of travel
      const vel = entity.vel;
      if (vel) {
        const speed = Math.hypot(vel.x || 0, vel.z || 0);
        if (speed >= VELOCITY_MIN_SPEED) {
          const tailPx = clamp(speed * scale * 0.5, 5, 11);
          drawVelocityTail(ctx, at.x, at.y, -(vel.x / speed) * tailPx, -(vel.z / speed) * tailPx, color, alpha);
        }
      }

      if (selected || isBoss) drawHalo(ctx, at.x, at.y, isBoss ? 16 : 13, hexToRgb(color), (isBoss ? 0.34 : 0.30) * entry.alphaMul);

      const worldHeading = Number.isFinite(entity.rot)
        ? entity.rot
        : (vel && Math.hypot(vel.x || 0, vel.z || 0) > 1e-3 ? Math.atan2(vel.z, vel.x) : 0);
      drawRoleGlyph(ctx, role, 'hostile', at.x, at.y, worldHeading - Math.PI / 2 + rotation, {
        color,
        scale: urgent ? Math.max(.9, markScale) : entry.scaleMul * markScale,
        alpha,
        selected,
        boss: isBoss,
      });
      // The attacker sorts first, so it always opens its own cell and the cell answers for it.
      // A boss or the selected ship may draw inside a cell another ship opened, so each answers for itself.
      const kept = urgent || selected || isBoss;
      if (kept) keepPipClear(at.x, at.y);
      if (!held) hostileCells.set(cell, { x: at.x, y: at.y, color, count: 1, urgent, kept });
      visibleHostiles.push({ x: at.x - cx, y: at.y - cy });
      registerHoverable(entity, role, at.x, at.y, color, distW, true);
    }
    for (const c of hostileCells.values()) queueClusterCount(c, c.color, c.urgent ? 0 : 2);
    seatClusterCounts();

    // Add off-range hostiles collected beyond the sensor radius
    for (let i = 0; i < offRangeHostiles.length; i += 1) {
      const entity = offRangeHostiles[i];
      if (!entity || !entity.pos) continue;
      const at = project(entity.pos.x, entity.pos.z);
      const distW = distXZDefaulted(player.pos, entity.pos);
      rimHostileCandidates.push({ entity, at, distW, selected: entity.id === targetId });
    }

    // Lead aim crosshair for selected target when ballistic intercept exists
    if (leadAimPos && targetId != null && !blind) {
      const lp = project(leadAimPos.x, leadAimPos.z);
      if (pointInsideChamfer(lp.x, lp.y, width, height, 8, cut)) {
        ctx.save();
        ctx.strokeStyle = COLOR_COURSE;
        ctx.globalAlpha = 0.85;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(lp.x - 3.5, lp.y); ctx.lineTo(lp.x + 3.5, lp.y);
        ctx.moveTo(lp.x, lp.y - 3.5); ctx.lineTo(lp.x, lp.y + 3.5);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 10. Player ship at center + velocity vector
    const pVel = player.vel || { x: 0, z: 0 };
    const pSpeed = Math.hypot(pVel.x || 0, pVel.z || 0);
    const pTailPx = pSpeed >= VELOCITY_MIN_SPEED ? clamp(pSpeed * scale * 0.85, 6, 16) : 0;
    const pVelX = pTailPx ? -(pVel.x / pSpeed) * pTailPx : 0;
    const pVelY = pTailPx ? -(pVel.z / pSpeed) * pTailPx : 0;
    const nextHull = player.data?.defId || null;
    if (nextHull !== hullId) {
      hullId = nextHull;
      hull = loadSurveyArt(hullPosterUrl(hullId, 'hud'));
    }
    drawPlayerShip(ctx, cx, cy, (Number(player.rot) || 0) - Math.PI / 2 + rotation, pVelX, pVelY, (width > 335 ? 1.1 : 0.96) * markScale, hull);

    // 11. Rim pins (sized by how close they are) + Objective bearing notch
    // Off-edge infrastructure pins
    const usedInfraAngles = [];
    offEdgeInfra.sort((a, b) => a.distW - b.distW);
    for (let i = 0; i < offEdgeInfra.length && usedInfraAngles.length < 4; i += 1) {
      const item = offEdgeInfra[i];
      const dx = item.at.x - cx;
      const dy = item.at.y - cy;
      if (Math.hypot(dx, dy) < 1e-3) continue;
      const ang = Math.atan2(dy, dx);
      if (usedInfraAngles.some((a) => Math.abs(Math.atan2(Math.sin(ang - a), Math.cos(ang - a))) < 0.22)) continue;
      usedInfraAngles.push(ang);
      const rimPt = intersectChamferRim(cx, cy, dx, dy, width, height, 8, cut);
      const closeness = clamp(1 - Math.max(0, item.distW - range) / (range * 2.5), 0.35, 1.0);
      drawOffEdgeRimPin(ctx, rimPt, item.role, item.color, closeness, item.entity.id === targetId);
      registerHoverable(item.entity, item.role, rimPt.x, rimPt.y, item.color, item.distW);
    }

    // Off-edge hostile pins (sized by closeness)
    rimHostileCandidates.sort((a, b) => Number(b.selected) - Number(a.selected) || a.distW - b.distW);
    let edgeBearing = null;
    const usedHostileAngles = [];
    for (let i = 0; i < rimHostileCandidates.length && usedHostileAngles.length < MAX_RIM_HOSTILES; i += 1) {
      const item = rimHostileCandidates[i];
      const dx = item.at.x - cx;
      const dy = item.at.y - cy;
      if (Math.hypot(dx, dy) < 1e-3) continue;
      const ang = Math.atan2(dy, dx);
      if (!item.selected && usedHostileAngles.some((a) => Math.abs(Math.atan2(Math.sin(ang - a), Math.cos(ang - a))) < 0.18)) continue;
      usedHostileAngles.push(ang);
      const rimPt = intersectChamferRim(cx, cy, dx, dy, width, height, 7.5, cut);
      const closeness = clamp(1 - Math.max(0, item.distW - range) / (range * 2.5), 0.35, 1.0);
      const rimClassified = classifyContactRole(item.entity);
      const rimRole = rimClassified === 'civilian' ? 'skirmish' : rimClassified;
      const color = (jobColors && CONTACT_JOB_PALETTE[rimRole]) || (colorOf ? colorOf(item.entity) : TACTICAL_MAP_PALETTE.hostile);
      drawOffEdgeRimPin(ctx, rimPt, 'hostile', color, closeness, item.selected);
      if (!edgeBearing) edgeBearing = { x: dx, y: dy };
      registerHoverable(item.entity, classifyContactRole(item.entity), rimPt.x, rimPt.y, color, item.distW, true);
    }

    // Objective marker & bright rim bearing notch
    let objectiveAnchor = null;
    let objectiveText = '';
    const objectiveRange = target ? objective?.travel?.distanceText || '' : '';
    if (target) {
      const origin = objective.origin || player.pos;
      const projT = { x: cx - (target.x - origin.x) * scale, y: cy - (target.z - origin.z) * scale };
      const dx = projT.x - cx;
      const dy = projT.y - cy;
      const distPx = Math.hypot(dx, dy);
      const onChart = pointInsideChamfer(projT.x, projT.y, width, height, 13, cut);
      // The notch's tip points outward 7.5 px from its anchor; an inset of 14 keeps the whole notch
      // inside the frame with a clear gap to the bezel.
      const rimPt = distPx > 1e-3
        ? intersectChamferRim(cx, cy, dx, dy, width, height, 14, cut)
        : { x: cx, y: 16, angle: -Math.PI / 2 };

      // Subtle dashed amber course corridor from ship to objective/rim
      const lineEnd = onChart ? projT : rimPt;
      const lineLen = Math.hypot(lineEnd.x - cx, lineEnd.y - cy);
      if (lineLen > 24) {
        ctx.save();
        ctx.strokeStyle = COLOR_COURSE;
        ctx.globalAlpha = onChart ? 0.66 : 0.44;
        ctx.lineWidth = 1.35;
        ctx.setLineDash([4, 5]);
        ctx.beginPath();
        ctx.moveTo(cx + (dx / distPx) * 14, cy + (dy / distPx) * 14);
        ctx.lineTo(lineEnd.x - (dx / distPx) * 10, lineEnd.y - (dy / distPx) * 10);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Bright amber bearing notch on the rim ALWAYS when objective is off-edge (and subtle rim pip when on-chart)
      if (!onChart) {
        drawHalo(ctx, rimPt.x, rimPt.y, 13, hexToRgb(COLOR_COURSE), 0.34);
        drawObjectiveRimNotch(ctx, rimPt, COLOR_COURSE);
        objectiveAnchor = rimPt;
      } else {
        drawHalo(ctx, projT.x, projT.y, 15, hexToRgb(COLOR_COURSE), 0.28);
        drawOnChartObjective(ctx, projT.x, projT.y);
        // Subtle bearing notch on the rim pointing to the on-chart objective too
        if (distPx > 18) {
          ctx.save();
          ctx.translate(rimPt.x, rimPt.y);
          ctx.rotate(rimPt.angle);
          ctx.fillStyle = COLOR_COURSE;
          ctx.globalAlpha = 0.72;
          ctx.beginPath();
          ctx.moveTo(4.5, 0); ctx.lineTo(-2.5, -3.5); ctx.lineTo(-2.5, 3.5); ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        objectiveAnchor = projT;
      }

    }
    // The tracker already names the guided objective or berth. Keep the bearing,
    // diamond and spoken distance here, and name the pilot's own courses.
    if (target && !objective.station && !objective.cueOwner?.onboarding && showNames) {
      // The objective's name fits whole or reads "OBJECTIVE"; the full line is in the mission card.
      const budgetPx = width - 2 * (cut + 14) - 22;
      let cleanTitle = sanitizeMapLabel(objective?.label || 'Objective', 26);
      const fitKey = 'obj|' + cleanTitle + '|' + budgetPx;
      let fits = textWidthMemo.get(fitKey);
      if (fits === undefined) {
        fits = measureLabelText(cleanTitle + ' · 00.0 km', 650) <= budgetPx;
        textWidthMemo.set(fitKey, fits);
      }
      if (!fits) cleanTitle = 'OBJECTIVE';
      objectiveText = cleanTitle;
    }

    // 11b. Fly-to-berth autopilot: a thin dashed amber lane from the ship to the berth station
    // (pinned to the rim when the station is off the scope), the route line's weight.
    if (berthTarget) {
      const bt = project(berthTarget.x, berthTarget.z);
      const bdx = bt.x - cx;
      const bdy = bt.y - cy;
      const blen = Math.hypot(bdx, bdy);
      if (blen > 16) {
        const end = pointInsideChamfer(bt.x, bt.y, width, height, 12, cut)
          ? bt : intersectChamferRim(cx, cy, bdx, bdy, width, height, 12, cut);
        ctx.save();
        // A dark underlay keeps the lane legible where it crosses a rock field.
        ctx.strokeStyle = 'rgba(4, 12, 18, 0.75)';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(cx + (bdx / blen) * 12, cy + (bdy / blen) * 12);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
        ctx.strokeStyle = COLOR_COURSE;
        ctx.globalAlpha = 0.95;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(cx + (bdx / blen) * 12, cy + (bdy / blen) * 12);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 12. Directional hull-hit rim flashes
    for (let i = hitFlashes.length - 1; i >= 0; i -= 1) {
      const hit = hitFlashes[i];
      const age = nowMs - hit.atMs;
      if (age < 0 || age > HIT_FLASH_MS) {
        hitFlashes.splice(i, 1);
        continue;
      }
      const intensity = Math.pow(1 - age / HIT_FLASH_MS, 1.55) * hit.strength;
      drawHitRimFlash(ctx, cx, cy, width, height, hit.angle, intensity, hit.layer, cut, reducedMotion || reduceFlash);
    }

    // 12b. On pocket scopes keep all the job glyphs and drop only the word.
    if (castCtx && castAnnounce?.jobs?.length) {
      const ctx = castCtx;
      if (castCanvas.hidden) castCanvas.hidden = false;
      ctx.clearRect(0, 0, width, 30);
      const age = Number(castAnnounce.ageS) || 0;
      const fade = reducedMotion ? 1 : clamp((6 - age) / 1.5, 0, 1);
      if (fade > 0.02) {
        ctx.save();
        ctx.globalAlpha = fade;
        const word = 'Incoming';
        const wordSprite = textSprite(word, 650, '#ffd9cf', false);
        const ww = wordSprite ? wordSprite.w : measureLabelText(word, 650);
        const n = castAnnounce.jobs.length;
        const by = 3;
        const room = width - 2;
        const titleWidth = ww + 22 + n * 18 <= room ? ww + 22 : 0;
        const pitch = Math.min(21, (room - titleWidth) / n);
        const boxW = titleWidth + pitch * n;
        const bx = Math.round((width - boxW) / 2);
        ctx.fillStyle = 'rgba(9, 22, 32, 0.92)';
        ctx.fillRect(bx, by, boxW, 24);
        ctx.strokeStyle = 'rgba(255, 120, 96, 0.7)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, 23);
        if (titleWidth && wordSprite) blitTextRow(ctx, wordSprite, 1, bx + 8, by + 12.5);
        else if (titleWidth) {
          ctx.font = canvasFont(650, textPx, 'read');
          ctx.fillStyle = '#ffd9cf';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(word, bx + 8, by + 12.5);
        }
        for (let i = 0; i < n; i += 1) {
          const job = castAnnounce.jobs[i];
          const color = (jobColors && CONTACT_JOB_PALETTE[job]) || TACTICAL_MAP_PALETTE.hostile;
          drawRoleGlyph(ctx, job, 'hostile', bx + titleWidth + (i + .5) * pitch, by + 12, 0,
            { color, scale: Math.min(1, pitch / 18) * (job === 'reach' ? .9 : 1.1) });
        }
        ctx.restore();
      }
    } else if (!castCanvas.hidden) castCanvas.hidden = true;

    // 13. Words ONLY where needed: Objective + one Hovered/Selected contact (min 12px, collision-solved!)
    occupiedRects.length = 0;
    occupiedRects.push({ x: cx - HULL_CLEAR_PX, y: cy - HULL_CLEAR_PX, w: HULL_CLEAR_PX * 2, h: HULL_CLEAR_PX * 2 });
    if (showNames) occupiedRects.push({ x: width - 78, y: height - 26, w: 72, h: 22 });
    if (blind) occupiedRects.push({ x: 10, y: 6, w: 124, h: 20 });
    for (let i = 0; i < countRectN; i += 1) occupiedRects.push(countRects[i]);

    // `steady` is the part that stays put (a name); `changing` is the part that ticks (the distance).
    const drawSmartLabel = (steady, changing, anchor, color, { tagged = false, markRadius = 10 } = {}) => {
      if (!(steady || changing) || !anchor) return false;
      const weight = tagged ? 580 : 490;
      const changingText = changing || '';
      const steadyEntry = steady ? steadyLabel(steady, weight, color) : null;
      const changingWidth = collectChangingRuns(changingText, weight, color);
      const tw = (steadyEntry ? steadyEntry.w : 0) + Math.abs(changingWidth);
      const spritesOk = (!steadyEntry || steadyEntry.ok) && changingWidth >= 0;
      const padX = tagged ? 7 : 4;
      const boxH = tagged ? textRowHeight : textRowHeight - 3;
      const boxW = tw + padX * 2;
      // Prefer a slot that covers no contact; only if none exists, accept covering contacts (never
      // another label or the frame).
      const solveOpts = { width, height, margin: 8, chamfer: cut, markRadius };
      labelObstacles.length = 0;
      for (let i = 0; i < occupiedRects.length; i += 1) labelObstacles.push(occupiedRects[i]);
      for (let i = 0; i < hoverTargets.length; i += 1) {
        const h = hoverTargets[i];
        if (Math.abs(h.x - anchor.x) < 0.5 && Math.abs(h.y - anchor.y) < 0.5) continue;
        labelObstacles.push({ x: h.x - 6, y: h.y - 6, w: 12, h: 12 });
      }
      let placed = solveMinimapLabelPlacement(anchor, boxW, boxH, labelObstacles, solveOpts);
      if (placed) occupiedRects.push(placed);
      else placed = solveMinimapLabelPlacement(anchor, boxW, boxH, occupiedRects, solveOpts);
      if (!placed) return false;

      ctx.save();
      paintLabelPlate(ctx, tagged, placed.x, placed.y, placed.w, placed.h);
      const midY = placed.y + placed.h * 0.5 + 0.5;
      if (spritesOk) drawLabelRuns(ctx, weight, placed.x + padX, midY, steadyEntry, changingRuns);
      else {
        // No detached canvas on this host: draw the words directly.
        const text = `${steady || ''}${changingText}`;
        ctx.font = canvasFont(weight, textPx, 'read');
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = 'rgba(4, 12, 18, 0.92)';
        ctx.lineWidth = 2.4;
        ctx.strokeText(text, placed.x + padX, midY);
        ctx.fillStyle = color;
        ctx.fillText(text, placed.x + padX, midY);
      }
      ctx.restore();
      return true;
    };

    // Label priority 1: Objective (names are for boxes wide enough to hold them; the phone's shows icons only)
    if (showNames && objectiveAnchor && objectiveText) {
      drawSmartLabel(objectiveText, '', objectiveAnchor, COLOR_COURSE, { tagged: true, markRadius: 11 });
    }

    if (portLabel && !hoverActive && !objective?.station && !blind) {
      const { entity, at, radius } = portLabel;
      const name = entity.data?.name || entity.name;
      if (name) drawSmartLabel(name, '', at, '#c4eafa', { markRadius: radius + 4 });
      occupiedRects.push({ x: at.x - radius, y: at.y - radius, w: 2 * radius, h: 2 * radius });
      const manifest = radius > 16 && resolveCollisionProxyManifest(entity);
      const dock = manifest && resolveDockAnchor(entity, manifest, player);
      if (dock) {
        const berth = project(dock.x, dock.z);
        const heading = Math.atan2(berth.y - at.y, berth.x - at.x);
        if (pointInsideChamfer(berth.x, berth.y, width, height, 9, cut)
          && Math.hypot(berth.x - cx, berth.y - cy) > 20) {
          ctx.save();
          ctx.translate(berth.x, berth.y);
          ctx.rotate(heading);
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = '#7cffe2';
          ctx.beginPath();
          ctx.moveTo(7, -4); ctx.lineTo(-3, -4); ctx.lineTo(-3, 4); ctx.lineTo(7, 4);
          ctx.stroke();
          ctx.restore();
          drawSmartLabel(dock.kind === 'mooring' ? 'Mooring' : 'Berth', '', berth, '#8affdf', { markRadius: 9 });
        }
      }
    }

    if (gateLabel && !hoverActive && !objective?.station && width >= 275
      && (!expanded || gateLabel.distW * scale > 52)) {
      const name = gateLabel.entity.data?.name || gateLabel.entity.name;
      if (name) drawSmartLabel(name.replace(/^Gate → /, ''), '', gateLabel.at, '#bcb8ff', { markRadius: 10 });
    }

    // The roster and target panel own names. Inspect other blips on hover only.
    let hoverContact = null;
    if (hoverActive) {
      let bestD = HOVER_HIT_RADIUS_PX;
      for (let i = 0; i < hoverTargets.length; i += 1) {
        const cand = hoverTargets[i];
        const d = Math.hypot(cand.x - hoverX, cand.y - hoverY);
        if (d <= bestD) {
          bestD = d;
          hoverContact = cand;
        }
      }
    }
    // Caption words for a candidate; empty when the contact has nothing to print (Swarm traffic).
    // Cached on the entity until its role or printed fields change, so unchanged contacts keep
    // their words without recomputing the display name each tick.
    const captionWords = (cand) => {
      if (!cand) return '';
      const entity = cand.entity;
      if (!entity || typeof entity !== 'object') return contactDisplayName(entity, cand.role, { isSwarm });
      const data = entity.data;
      const role = cand.role;
      const raw = contactNameSource(entity);
      const kind = data?.enemyTypeId, loot = data?.lootTableId;
      const traffic = role === 'civilian' ? data?.trafficRole || data?.role : null;
      const hit = captionWordCache.get(entity);
      if (hit && hit.role === role && hit.isSwarm === isSwarm && hit.raw === raw
          && hit.kind === kind && hit.loot === loot && hit.traffic === traffic) return hit.words;
      captionWordLayouts++;
      const words = contactDisplayName(entity, role, { isSwarm });
      captionWordCache.set(entity, { role, isSwarm, raw, kind, loot, traffic, words });
      return words;
    };
    if (hoverContact) {
      ctx.save();
      ctx.strokeStyle = COLOR_ICE;
      ctx.lineWidth = 1.1;
      const r = 10;
      const a = 3.5;
      const fx = hoverContact.x;
      const fy = hoverContact.y;
      ctx.beginPath();
      ctx.moveTo(fx - r, fy - r + a); ctx.lineTo(fx - r, fy - r); ctx.lineTo(fx - r + a, fy - r);
      ctx.moveTo(fx + r - a, fy - r); ctx.lineTo(fx + r, fy - r); ctx.lineTo(fx + r, fy - r + a);
      ctx.moveTo(fx - r, fy + r - a); ctx.lineTo(fx - r, fy + r); ctx.lineTo(fx - r + a, fy + r);
      ctx.moveTo(fx + r - a, fy + r); ctx.lineTo(fx + r, fy + r); ctx.lineTo(fx + r, fy + r - a);
      ctx.stroke();
      ctx.restore();
      if (showNames && hoverContact.entity?.id !== targetId) {
        const name = captionWords(hoverContact);
        if (name) drawSmartLabel(name, '', hoverContact, COLOR_FRAME_INK, { tagged: false, markRadius: 11 });
      }
    }

    // A fixed, outlined tooth at the pilot's rim remains visible even when
    // a close pursuer is directly under the heading glyph. No pulsing or fade.
    if (danger && !blind) {
      const dx = originX - danger.pos.x, dy = originZ - danger.pos.z;
      if (dx || dy) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(Math.atan2(dy, dx));
        ctx.beginPath();
        ctx.moveTo(11, -5);
        ctx.lineTo(16, 0);
        ctx.lineTo(11, 5);
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#050b11';
        ctx.stroke();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = colorOf?.(danger) || TACTICAL_MAP_PALETTE.hostile;
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore(); // end interior clip


    contactsSeeded = true;
    for (const id of contactSeenAt.keys()) {
      if (!activeContactIds.has(id)) contactSeenAt.delete(id);
    }

    drawCalls += 1;
    if (t0 > 0) {
      const elapsed = performance.now() - t0;
      drawCostSamples.push(elapsed);
      if (drawCostSamples.length > 120) drawCostSamples.shift();
      if (drawCalls > 2) {
        steadyCostSamples.push(elapsed);
        if (steadyCostSamples.length > 120) steadyCostSamples.shift();
      }
    }

    return {
      namedPort,
      market,
      wreck: firstWreck,
      visibleHostiles,
      edgeBearing,
      target,
      objectiveRange,
    };
  }

  function findCourse(event) {
    if (!projection) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = ((event.clientX - rect.left) * width) / rect.width;
    const y = ((event.clientY - rect.top) * height) / rect.height;
    let best = null;
    let bestDistance = 14;
    for (const course of pickedCourses) {
      const at = projection(course.pos.x, course.pos.z);
      const d = Math.hypot(at.x - x, at.y - y);
      if (pointInsideChamfer(at.x, at.y, width, height, 6) && d <= bestDistance) {
        best = course;
        bestDistance = d;
      }
    }
    return best;
  }

  function getStats() {
    const summarize = (arr) => {
      const sorted = arr.slice().sort((a, b) => a - b);
      const avg = sorted.length ? sorted.reduce((s, v) => s + v, 0) / sorted.length : 0;
      const p50 = sorted.length ? sorted[Math.floor(sorted.length * 0.5)] : 0;
      const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
      return {
        avgMs: Math.round(avg * 1000) / 1000,
        p50Ms: Math.round(p50 * 1000) / 1000,
        p95Ms: Math.round(p95 * 1000) / 1000,
      };
    };
    const all = summarize(drawCostSamples);
    const steady = summarize(steadyCostSamples);
    return {
      drawCalls,
      staticRebuilds,
      roomRebuilds,
      labelLayouts: steadyLabelLayouts,
      captionWordLayouts,
      chartBandRefreshes: chartView.bandRefreshes || 0,
      avgMs: all.avgMs,
      p50Ms: all.p50Ms,
      p95Ms: all.p95Ms,
      steadyAvgMs: steady.avgMs,
      steadyP50Ms: steady.p50Ms,
      steadyP95Ms: steady.p95Ms,
      width,
      height,
    };
  }

  return {
    canvas,
    castCanvas,
    plate: wellCanvas,
    paint,
    setDisplayScale,
    recordHit,
    resetSector,
    findCourse,
    getStats,
    dispose() {
      observer?.disconnect();
      if (typeof canvas.removeEventListener === 'function') {
        canvas.removeEventListener('pointerenter', onPointerEnter);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerleave', onPointerLeave);
      }
    },
  };
}

// ---- The flight instrument ---------------------------------------------------------------------
// The HUD's one minimap, bottom right, on every device: mouse, keyboard, controller and touch. It
// decides who is on the scope (the contact census), how far it reads (the breathing range), what a
// click or tap on it does (a ping course, otherwise the tactical/survey toggle), what it tells a
// screen reader (range, objective, the nearest hostile's bearing) and which hits flash its rim.
// createChartMinimap above paints it.

/* Ordinary small traffic resolves only inside the close band (half the census range) instead of
   fogging the scope. Stations and gates read sector-wide at the rim, hostiles always, and salient
   ships (the selected target, mission targets, named lane contacts, POI anchors, capitals) ignore
   the band (owner 2026-10-03). */
export const MINIMAP_TRAFFIC_RANGE_FRACTION = 0.5;
// The census reads past the shown range: the chamfered frame is wider than its scope circle, and
// the rim pins need members.
const CENSUS_RANGE_FACTOR = 2.15;
// Who is on the scope is decided at most every 200 ms of game time. Positions are read live on every
// paint, so a reused census never draws a contact where it was.
const CENSUS_REUSE_S = 0.2;
// Asteroids: filter the page's retained indexed rock view to the scope's range without a second grid.
const ASTEROID_QUERY_RADIUS_PAD = 32;
const DEFAULT_GUN_RANGE_WU = 650;
const PING_ARRIVAL_RADIUS = 44;

const CAPITAL_ROLES = new Set(['battlecruiser', 'flagship', 'gunship', 'carrier', 'dreadnought']);
const CAPITAL_DEFS = new Set(
  SHIPS
    .filter((ship) => (ship.tier != null && ship.tier >= 4) || CAPITAL_ROLES.has(ship.role))
    .map((ship) => ship.id),
);
const SHIP_DEF_ROLE = new Map(SHIPS.map((ship) => [ship.id, String(ship.role || '').toLowerCase()]));
// Unaligned traffic reads its trade: industrial hulls sage, lawful hulls (capitals included)
// steel-blue, everything else the quiet neutral. Stance wins first; colourblind modes keep stance only.
const WORKER_ROLES = new Set([
  'hauler', 'freighter', 'heavy_hauler', 'ore_carrier', 'tug', 'tender',
  'miner', 'mining', 'mining_barge', 'surveyor',
]);
const LAWFUL_ROLES = new Set([
  'patrol', 'escort', 'courier', 'rescue',
  'gunship', 'battlecruiser', 'flagship', 'carrier', 'dreadnought',
]);
// Ships of these factions read as allies (green) unless their stance is hostile.
const ALLIED_FACTIONS = new Set([
  'faction_scn', 'faction_mts', 'faction_dmc', 'faction_reach',
  'faction_quiet', 'faction_vael', 'faction_free', 'faction_choir',
]);

function isCapitalContact(entity) {
  const data = entity && entity.data;
  if (!data) return false;
  if (data.defId && CAPITAL_DEFS.has(data.defId)) return true;
  return CAPITAL_ROLES.has(String(data.trafficRole || data.role || '').toLowerCase());
}

/* A ship too important to hide behind the traffic close band: the locked target, a mission
   target, a named lane contact, a POI anchor, or a capital hull. */
function isSalientShip(entity, targetId) {
  if (!entity || entity.id === targetId) return true;
  const data = entity.data;
  if (!data) return false;
  if (data.missionTargetSlot != null) return true;
  if (data.namedLaneContactId) return true;
  if (data.poiBehavior) return true;
  return isCapitalContact(entity);
}

function trafficColor(entity) {
  const type = entity && entity.type;
  if (type === 'payload') return TACTICAL_MAP_PALETTE.worker;
  if (type !== 'ship') return TACTICAL_MAP_PALETTE.neutral;
  const data = entity.data || {};
  const role = String(
    data.trafficRole
    || data.role
    || data.presentationRole
    || (data.defId && SHIP_DEF_ROLE.get(data.defId))
    || (data.ai && data.ai.encounterRole)
    || '',
  ).toLowerCase();
  if (WORKER_ROLES.has(role)) return TACTICAL_MAP_PALETTE.worker;
  if (LAWFUL_ROLES.has(role)) return TACTICAL_MAP_PALETTE.lawful;
  return TACTICAL_MAP_PALETTE.neutral;
}

function contactStance(entity, hostile) {
  if (hostile) return 'hostile';
  if (entity && entity.factionId && ALLIED_FACTIONS.has(entity.factionId)) return 'friendly';
  return 'neutral';
}

function contactColor(entity, stance, colorblindMode) {
  if (colorblindMode && colorblindMode !== 'none') return semanticColor(stance, colorblindMode);
  if (stance === 'hostile') return TACTICAL_MAP_PALETTE.hostile;
  if (stance === 'friendly') return TACTICAL_MAP_PALETTE.friendly;
  return trafficColor(entity);
}

/** Live weapon or mining-beam range in world units for combat framing and threat priority. */
export function gunRangeForEntity(entity) {
  const data = entity && entity.data;
  let maxRange = 0;
  const weapons = data && data.weapons;
  if (Array.isArray(weapons)) {
    for (let i = 0; i < weapons.length; i += 1) {
      const r = weapons[i] && Number(weapons[i].range ?? weapons[i].maxRange ?? weapons[i].fireRange);
      if (Number.isFinite(r) && r > maxRange) maxRange = r;
    }
  }
  const miningRange = data && data.miningBeam && Number(data.miningBeam.range);
  if (Number.isFinite(miningRange) && miningRange > maxRange) maxRange = miningRange;
  if (maxRange > 0) return maxRange;
  return Array.isArray(weapons) && weapons.length > 0 ? DEFAULT_GUN_RANGE_WU : 0;
}

/**
 * Breathing minimap sensor range: tightens for a fight and eases wider with ship speed;
 * `expanded` toggles between tight tactical and wide survey coverage in both modes.
 */
export function resolveMinimapTargetRange(state, {
  attention = 'calm',
  expanded = false,
  speed = 0,
  maxSpeed = 180,
  gunRange = 0,
} = {}) {
  const sensorRange = state?.ui?.radarRange;
  const shipRange = Number.isFinite(sensorRange) && sensorRange > 0 ? sensorRange : 4000;
  const speedRatio = Math.max(0, Math.min(1, (Number(speed) || 0) / Math.max(80, Number(maxSpeed) || 180)));
  // Keep approaching ships and cover beyond weapon reach in view during combat.
  const gun = Number(gunRange) > 0 ? Number(gunRange) : DEFAULT_GUN_RANGE_WU;
  const fightRange = Math.max(680, Math.min(1120, gun * 1.52));
  if (isSwarmGlass(state)) {
    if (expanded) return Math.round(Math.min(shipRange, 1800 + speedRatio * 320));
    return Math.round(Math.min(shipRange, fightRange + speedRatio * 120));
  }
  if (expanded) {
    return Math.round(Math.min(Math.max(shipRange, 2800) * 1.5, 6000));
  }
  if (attention === 'fight') {
    return Math.round(Math.min(shipRange, fightRange + speedRatio * 160));
  }
  const calmFloor = Math.min(shipRange, 1450);
  const calmCeil = Math.min(shipRange, 3800);
  return Math.round(calmFloor + speedRatio * Math.max(0, calmCeil - calmFloor));
}

function waypointLabel(waypoint, hasLocalPosition) {
  const placeLabel = waypoint?.label || waypoint?.mapLabel;
  const sectorLabel = waypoint?.sectorName;
  const raw = (hasLocalPosition ? placeLabel || sectorLabel : sectorLabel || placeLabel) || 'OBJECTIVE';
  // Producers append a distance with a unit ("Beacon 419 u"). Require the unit in the strip: an
  // optional group also swallowed a bare " 419" and glued the neighbours ("Beaconu").
  const cleaned = String(raw || '').replace(/\s+\d+(?:\.\d+)?\s*(?:wu|u)\b/gi, '').trim();
  return sanitizeMapLabel(cleaned || 'OBJECTIVE', 20);
}

/**
 * The objective the minimap points at: `{ cueOwner, waypointPos, label }` or null. `sensors`
 * (chartContactRead) keeps a ship objective the sensors cannot see at its last fix.
 */
export function resolveMinimapObjective(state, sensors = null, guidance = null) {
  const view = guidance || projectFlightGuidance(state);
  const waypoint = view.waypoint;
  if (isSwarmGlass(state) && !waypoint?.swarmObjective) return null;
  if (!waypoint && objectiveIsOffSector(state, state?.nav?.waypoint)) return null;
  let waypointPos = view.goal?.pos;
  let travel = view.goal?.travel;
  // A blinded sensor may show a ship's last known fix, never its live position.
  if (sensors && waypoint && !view.goal?.station) {
    const entity = waypoint.stable ? resolveEntitySelection(state, waypoint.stable)
      : resolveWaypointPresentationEntity(state, waypoint);
    if ((entity?.type === 'ship' || entity?.type === 'drone') && !sensors.sees(entity)) {
      waypointPos = waypoint.pos;
      travel = travelFromPose(view.pilot, waypointPos);
    }
  }
  let cueOwner = waypoint;
  if (!guidance && !waypointPos) {
    const gateFix = resolveObjectiveGatePresentation(state);
    if (gateFix) {
      cueOwner = { label: gateFix.label, kind: 'gate-fallback' };
      waypointPos = gateFix.pos;
      travel = travelFromPose(view.pilot, waypointPos);
    }
  }
  return cueOwner ? { cueOwner, waypointPos, label: waypointLabel(cueOwner, !!waypointPos),
    station: view.goal?.station, origin: view.pilot?.pos, travel } : null;
}

/** Unresolved scanner pings in the current sector, as named courses. No exact wreck position. */
export function minimapPingCourses(state) {
  const sectorId = state && state.world && state.world.currentSectorId != null
    ? String(state.world.currentSectorId)
    : null;
  const courses = [];
  for (const entry of discoveryKnowledge(state).entries) {
    if (!entry || entry.tier !== 'ping' || entry.source !== 'ping' || !entry.pos) continue;
    if (canNavigateToKnowledge(entry)) continue;
    if (sectorId && entry.sectorId !== sectorId) continue;
    const prefix = `ping:${entry.sectorId}:`;
    const pingId = entry.id.startsWith(prefix) ? entry.id.slice(prefix.length) : entry.id;
    courses.push({
      type: 'ping',
      pos: { x: entry.pos.x, z: entry.pos.z },
      label: entry.label || 'Unresolved contact',
      reason: entry.label || 'Unresolved contact',
      waypointKind: 'local',
      arrivalRadius: PING_ARRIVAL_RADIUS,
      autopilot: true,
      targetEntityId: pingId,
    });
  }
  return courses;
}

/**
 * Clock bearing of the nearest hostile mark this paint actually drew. Marks are scope pixels;
 * `center` is the ship's pixel on the same axes (0 when the marks are offsets from it).
 */
export function hostileCourseText(marks, center, offRangeMarker = null, drawnLimit = marks.length) {
  let nearest = null; let distanceSq = Infinity;
  const consider = (mark) => {
    if (!mark || !Number.isFinite(mark.x) || !Number.isFinite(mark.y)) return;
    const d = (mark.x - center) ** 2 + (mark.y - center) ** 2;
    if (d >= 0.25 && d < distanceSq) { nearest = mark; distanceSq = d; }
  };
  for (let i = 0; i < Math.min(marks.length, drawnLimit); i++) consider(marks[i]);
  consider(offRangeMarker);
  if (!nearest) return '';
  const degrees = Math.round((Math.atan2(nearest.x - center, center - nearest.y) * 180 / Math.PI + 360) % 360) % 360;
  const clock = Math.round(degrees / 30) % 12 || 12;
  return `Nearest hostile at ${clock} o'clock, bearing ${degrees} degrees.`;
}

/** The accessible copy follows the drawn instrument; menu and empty paints clear their old course. */
export function publishHostileCourse(canvas, { baseLabel, courseText = '', mode, simTime }) {
  const live = mode === 'flight' && courseText && Number.isFinite(simTime);
  const label = live ? `${baseLabel} ${courseText}` : baseLabel;
  if (canvas.getAttribute('aria-label') !== label) canvas.setAttribute('aria-label', label);
  // The stamp is the actor's freshness check (0.5 s tolerance): a raw per-frame simTime write
  // invalidated this subtree every frame. 0.1 s floor-quantized stays below simTime and cuts
  // ~6/7 of the attribute churn; the label itself still turns on a real bearing change.
  const stamp = live ? String(Math.floor(simTime * 10) / 10) : null;
  const cur = canvas.getAttribute('data-bearing-sim');
  if (stamp == null) { if (cur != null) canvas.removeAttribute('data-bearing-sim'); }
  else if (cur !== stamp) canvas.setAttribute('data-bearing-sim', stamp);
}

/** The census's retained lists. Marks are pooled: `{ entity, distanceSq, gate, selected }`. */
export function createMinimapCensus() {
  return {
    hostile: [],
    infrastructure: [],
    neutral: [],
    ghosts: [],
    offRangeHostiles: [],
    mines: [],
    roomWalls: [],
    pool: [],
    used: 0,
  };
}

function censusMark(census, entity, distanceSq, gate = false, selected = false) {
  let mark = census.pool[census.used];
  if (!mark) {
    mark = { entity: null, distanceSq: 0, gate: false, selected: false };
    census.pool[census.used] = mark;
  }
  census.used += 1;
  mark.entity = entity;
  mark.distanceSq = distanceSq;
  mark.gate = gate;
  mark.selected = selected;
  return mark;
}

/**
 * Who is on the scope, in one walk of the contacts: hostiles (always), stations and gates
 * (sector-wide; past `range` they are rim pins), nearby traffic and salvage (ordinary traffic only in
 * the close band), nebula ghosts, hostile ships past the range (rim pins), mines and arena walls.
 * A dead or jammed sensor bank keeps only the chart (stations, gates, walls). Inside a nebula far
 * contacts ghost and farther ones vanish; the locked target stays a ghost while in range.
 */
export function censusMinimapContacts(census, {
  contacts, player, state, range, targetId = null, hostileOf = null, veil = false,
}) {
  const { hostile, infrastructure, neutral, ghosts, offRangeHostiles, mines, roomWalls } = census;
  hostile.length = 0;
  infrastructure.length = 0;
  neutral.length = 0;
  ghosts.length = 0;
  offRangeHostiles.length = 0;
  mines.length = 0;
  roomWalls.length = 0;
  census.used = 0;
  if (!player || !player.pos || !Array.isArray(contacts)) return census;
  const playerX = player.pos.x;
  const playerZ = player.pos.z;
  const rangeSq = range * range;
  const trafficRangeSq = rangeSq * MINIMAP_TRAFFIC_RANGE_FRACTION * MINIMAP_TRAFFIC_RANGE_FRACTION;
  const blind = radarBoardBlind(state, player);
  // A live Swarm round shows its room, gate flares and circuit marks, never the sector's own berths.
  const crucible = state?.run?.kind === 'survival' && state.run.phase !== 'inactive';
  for (let i = 0; i < contacts.length; i += 1) {
    const entity = contacts[i];
    if (!entity || !entity.pos || !entity.alive || entity === player) continue;
    const type = entity.type;
    const data = entity.data;
    const station = type === 'station';
    if (type === 'mine' && !blind) mines.push(entity);
    if (station && data && data.roomOwner) roomWalls.push(entity);
    if (crucible && (station || type === 'beacon')
      && !(data && (data.roomOwner || data.swarmGateFlare || data.circuitCore || data.circuitMark))) continue;
    // A dead bank drops everything the scope sensed. A berth is on the chart.
    if (blind && !station) continue;
    const dx = entity.pos.x - playerX;
    const dz = entity.pos.z - playerZ;
    const distanceSq = dx * dx + dz * dz;
    const sensedHostile = !blind && (hostileOf ? hostileOf(entity) : isHostileToPlayer(entity, player.team, state));
    const ship = type === 'ship' || type === 'drone';
    const gate = station && !!(data && data.isGate);

    if (veil && !station) {
      const band = nebulaVeilBand(distanceSq, rangeSq);
      if (band !== VEIL_CLEAR) {
        // Only a contact the scope would draw may leave a ghost: the veil never reveals the traffic
        // the close band already hides.
        const hiddenTraffic = !sensedHostile && ship && !isSalientShip(entity, targetId) && distanceSq > trafficRangeSq;
        // The locked target is never erased: beyond the hide band it stays a ghost while in range.
        const lockedGhost = entity.id === targetId && distanceSq <= rangeSq;
        if ((band === VEIL_GHOST || lockedGhost) && !hiddenTraffic) ghosts.push(censusMark(census, entity, distanceSq));
        continue;
      }
    }

    if (distanceSq > rangeSq) {
      if (sensedHostile && ship) offRangeHostiles.push(entity);
      if (station) infrastructure.push(censusMark(census, entity, distanceSq, gate));
      continue;
    }
    if (!sensedHostile && !station && ship && !isSalientShip(entity, targetId) && distanceSq > trafficRangeSq) continue;
    if (sensedHostile) hostile.push(censusMark(census, entity, distanceSq));
    else if (station) infrastructure.push(censusMark(census, entity, distanceSq, gate));
    else neutral.push(censusMark(census, entity, distanceSq, false, entity.id === targetId));
  }
  return census;
}

// The sim publishes one gun lead each flight tick (state.player.aimLead, an offset from the locked
// target; combat/aimPoint.js). The minimap's lead cross reads it and solves none of its own; null
// when the lead is invalid or belongs to another lock.
const leadAimScratch = { x: 0, z: 0 };
function simLeadAim(state, tgt) {
  const rec = state.player && state.player.aimLead;
  if (!rec || rec.valid !== true || !tgt || !tgt.pos || rec.targetId !== tgt.id || state.player.targetId !== tgt.id) return null;
  leadAimScratch.x = tgt.pos.x + rec.dx;
  leadAimScratch.z = tgt.pos.z + rec.dz;
  return leadAimScratch;
}

const TACTICAL_LABEL = 'Flight minimap, tactical range. Activate to switch to wide survey range.';
const SURVEY_LABEL = 'Flight minimap, wide survey range. Activate to switch to tactical range.';

/**
 * Mount the flight minimap. Returns `{ el, draw(force), invalidate(), destroy() }`; the HUD calls
 * draw on its scope rate and the instrument halves a calm scope's paint rate itself.
 */
export function createFlightMinimap(ctx, readGuidance = null) {
  const { state, bus } = ctx;
  // The DOM classes are the HUD skin's: the dock, the frame (.sf-radar) and the canvases are styled
  // by visorHudSkin.js on desktop and mobileFlightLayouts.js on a touch phone; .sf-kit-radar takes
  // the instrument into the time-stop dim with the flight cluster (hudStyles.js).
  const wrap = document.createElement('div');
  wrap.className = 'sf-radar-wrap sf-radar-wrap--chart sf-kit-radar';
  const dial = document.createElement('div');
  dial.className = 'sf-radar';
  dial.style.position = 'relative';
  // The scope is a control (click or tap: set a ping course or switch range), so it takes the full
  // interaction contract: keyboard reach, pressed state and an announced label.
  dial.setAttribute('role', 'button');
  dial.setAttribute('tabindex', '0');
  dial.setAttribute('aria-pressed', 'false');
  dial.setAttribute('aria-label', TACTICAL_LABEL);
  wrap.appendChild(dial);

  // Keep narrow strokes and small callsigns antialiased even on a 1x panel.
  const dpr = clamp(window.devicePixelRatio || 1, 1.75, 2.5);
  const minimap = createChartMinimap(document, dpr, () => draw(true));
  if (!minimap) return { el: wrap, draw() {}, invalidate() {}, destroy() {}, getStats() { return null; } };
  dial.append(minimap.plate, minimap.canvas);
  wrap.appendChild(minimap.castCanvas);

  // The objective in words for a screen reader (the skin clips it off screen): the scope shows the
  // same thing as its amber marker and rim notch.
  const objectiveKey = document.createElement('div');
  objectiveKey.className = 'sf-radar-objective-key mono';
  objectiveKey.setAttribute('role', 'status');
  objectiveKey.style.display = 'none';
  wrap.appendChild(objectiveKey);

  const footer = document.createElement('div');
  footer.className = 'sf-flight-chart__footer';
  const chartButton = document.createElement('button');
  chartButton.type = 'button';
  chartButton.className = 'sf-flight-chart__open';
  const chartKey = document.createElement('kbd');
  chartButton.append(chartKey, document.createTextNode('Chart'));
  let lastBinding;
  function syncChartBinding() {
    const device = state.input?.promptDevice || getPromptDevice();
    // M is a fixed screen key (input.js reads BINDINGS.localmap), and on a pad the chart is the map button.
    const key = device === 'gamepad' ? gamepadGlyphForAction('map')
      : device === 'touch' ? '' : BINDINGS.localmap.label;
    if (lastBinding === key) return;
    lastBinding = key;
    chartKey.hidden = !key;
    chartKey.textContent = key || '';
    chartButton.setAttribute('aria-label', key ? `Open sector chart (${key})` : 'Open sector chart');
  }
  syncChartBinding();
  const onChartClick = () => {
    if (contextUiAllowed(state, 'localmap')) openGalaxyMap(ctx, { focus: MAP_FOCUS.LOCAL, source: 'hud' });
  };
  chartButton.addEventListener('click', onChartClick);
  const rangeButton = document.createElement('button');
  rangeButton.type = 'button';
  rangeButton.className = 'sf-flight-chart__range';
  rangeButton.setAttribute('aria-pressed', 'false');
  rangeButton.setAttribute('aria-label', 'Toggle minimap sensor range between tactical and survey');
  rangeButton.textContent = 'Survey';
  const colourKey = MINIMAP_SIGIL_LEGEND.map(row => row.tone + ' ' + row.key).join(', ');
  rangeButton.setAttribute('data-why', 'Switch sensor range. Lock colours — ' + colourKey + '.');
  const onRangeClick = () => setSurvey(!survey);
  rangeButton.addEventListener('click', onRangeClick);
  footer.append(chartButton, rangeButton);
  wrap.appendChild(footer);

  let survey = false;
  let footerHidden = false;

  function syncFooter() {
    // A Swarm run reads its arena from the round readout; the chart keys belong to Adventure.
    const hidden = isSwarmGlass(state);
    if (!hidden) syncChartBinding();
    if (hidden !== footerHidden) {
      footerHidden = hidden;
      footer.hidden = hidden;
    }
  }
  function syncRangeButton() {
    const label = survey ? 'Tactical' : 'Survey';
    if (rangeButton.textContent !== label) rangeButton.textContent = label;
    const pressed = survey ? 'true' : 'false';
    if (rangeButton.getAttribute('aria-pressed') !== pressed) rangeButton.setAttribute('aria-pressed', pressed);
    if (dial.getAttribute('aria-pressed') !== pressed) dial.setAttribute('aria-pressed', pressed);
    const dialLabel = survey ? SURVEY_LABEL : TACTICAL_LABEL;
    if (dial.getAttribute('aria-label') !== dialLabel) dial.setAttribute('aria-label', dialLabel);
  }
  function setSurvey(value) {
    survey = !!value;
    syncRangeButton();
    draw(true);
  }

  const livePlayer = () => (state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null);

  // Click, tap or controller confirm on the scope: a ping under the pointer sets its course;
  // anywhere else switches between tactical and survey range.
  const onDialClick = (ev) => {
    const player = livePlayer();
    const hit = player && !radarBoardBlind(state, player) && minimap.findCourse(ev);
    const course = hit && minimapPingCourses(state).find((candidate) => candidate.targetEntityId === hit.targetEntityId);
    if (course && bus && contextUiAllowed(state, 'localmap')) {
      bus.emit('ui:setCourse', course);
      bus.emit('toast', { text: 'Autopilot set: ' + course.label, kind: 'info', ttl: 3 });
      return;
    }
    setSurvey(!survey);
  };
  const onDialKeydown = (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar') return;
    ev.preventDefault();
    // Keyboard activation is the tap verb (a ping course under a pointer, else the tactical/survey
    // toggle), dispatched as the same click a tap sends so every click listener sees it.
    dial.click();
  };
  dial.addEventListener('click', onDialClick);
  dial.addEventListener('keydown', onDialKeydown);

  const contactList = [];
  const asteroidList = [];
  let contactsDirty = true;
  let cachedEntityList = null;
  let cachedLength = -1;
  let cachedPlayerId = null;
  const asteroidQueryScratch = [];
  const census = createMinimapCensus();
  // One stance verdict per contact per paint: the census and the painter's colour and stance reads
  // ask for the same entities. The memo is cleared each paint, so stance stays live.
  const stanceMemo = new Map();
  let stancePlayerTeam = null;
  function hostileOf(entity) {
    let verdict = stanceMemo.get(entity);
    if (verdict === undefined) {
      verdict = isFairGame(entity, stancePlayerTeam, state);
      stanceMemo.set(entity, verdict);
    }
    return verdict;
  }
  let colorblindMode = 'none';
  const stanceOf = (entity) => contactStance(entity, hostileOf(entity));
  const colorOf = (entity) => contactColor(entity, stanceOf(entity), colorblindMode);
  let lastPlayerHullHitAt = -Infinity;
  let displayRange = null;
  let lastRangeStepSimS = null;
  let lastHostiles = 0;
  let castAnnounce = null;
  let lastCensusSimS = null;
  let lastCensusTarget = null;
  let lastCensusBucket = 0;
  let quietTick = 0;
  const unsubscribers = [];

  function markContactsDirty() {
    contactsDirty = true;
    lastCensusSimS = null;
  }

  function recordPlayerDamageHit(payload) {
    const player = livePlayer();
    if (!payload || !player || !player.pos) return;
    const hullHit = (Number(payload.hullDamage) > 0)
      || (Number(payload.hullDelta) < 0)
      || payload.hullHit === true
      || payload.dominantLayer === 'hull'
      || payload.kind === 'hull'
      || (!payload.shieldHit && Number(payload.damage) > 0);
    if (hullHit && Number.isFinite(state.simTime)) lastPlayerHullHitAt = state.simTime;
    const attacker = payload.attackerId != null && state.entities?.get ? state.entities.get(payload.attackerId) : null;
    const sourcePos = payload.attackerPos || payload.sourcePos || payload.hitPoint || payload.pos || attacker?.pos;
    if (!sourcePos || !Number.isFinite(sourcePos.x) || !Number.isFinite(sourcePos.z)) return;
    // The scope's projection: world +X reads left and +Z reads up.
    const dxScreen = -(sourcePos.x - player.pos.x);
    const dyScreen = -(sourcePos.z - player.pos.z);
    if (Math.hypot(dxScreen, dyScreen) < 1e-3) return;
    minimap.recordHit({
      angle: Math.atan2(dyScreen, dxScreen),
      atMs: (Number.isFinite(state.simTime) ? state.simTime : 0) * 1000,
      strength: hullHit ? 1.0 : 0.62,
      layer: hullHit ? 'hull' : 'shield',
    });
  }

  function onSectorEnter() {
    clearHostileCourse();
    castAnnounce = null;
    displayRange = null;
    lastRangeStepSimS = null;
    minimap.resetSector();
    if (survey) setSurvey(false);
    markContactsDirty();
  }

  function clearIncoming() {
    castAnnounce = null;
    minimap.castCanvas.hidden = true;
    markContactsDirty();
  }

  if (bus && typeof bus.on === 'function') {
    for (const [event, handler] of [
      // Contact bookkeeping is aggregate: the dirty flag re-scans the live map, so the coalesced
      // batch covers a materialization burst in one dispatch.
      ['entity:spawnedBatch', markContactsDirty],
      ['entity:destroyed', markContactsDirty],
      ['game:started', markContactsDirty],
      ['save:loaded', clearIncoming],
      ['run:started', clearIncoming],
      ['sector:enter', onSectorEnter],
      // Swarm arenas announce their own enter; range, hits and survey belong to the departed
      // sector and reset exactly like an ordinary sector enter.
      ['swarm:arenaEntered', onSectorEnter],
      ['mode:changed', ({ mode } = {}) => { if (mode !== 'flight') clearHostileCourse(); }],
      ['combat:damage', (p) => { if (p && p.targetId === state.playerId) recordPlayerDamageHit(p); }],
      // A composed round names its cast before contact: the minimap shows the arriving jobs.
      ['encounter:castAnnounced', (p) => {
        const jobs = p && Array.isArray(p.jobs) ? p.jobs.filter((j) => typeof j === 'string') : [];
        if (!jobs.length) return;
        castAnnounce = { jobs: jobs.slice(0, 6), atS: Number.isFinite(state.simTime) ? state.simTime : 0 };
      }],
      ['physics:impact', (p) => {
        if (!p || (p.aId !== state.playerId && p.bId !== state.playerId)) return;
        if (!(Number(p.damage) > 0 || Number(p.hullDamage) > 0 || Number(p.impulse) > 120)) return;
        const otherId = p.aId === state.playerId ? p.bId : p.aId;
        const other = state.entities?.get ? state.entities.get(otherId) : null;
        recordPlayerDamageHit({ hullHit: true, sourcePos: other?.pos || p.pos, hullDamage: p.hullDamage || p.damage || 1 });
      }],
    ]) {
      const off = bus.on(event, handler);
      if (typeof off === 'function') unsubscribers.push(off);
    }
  }

  // The core entity index keeps the contact and asteroid buckets; without it the instrument walks
  // the entity list once per membership change.
  function indexedContacts() {
    const index = state.entityIndex;
    if (!entityIndexMarked(index) || index.ready === false) return null;
    if (!Array.isArray(index.radarContacts) || !Array.isArray(index.radarAsteroids)) return null;
    return index;
  }

  function refreshContacts(player) {
    const list = state.entityList;
    if (!Array.isArray(list)) return;
    if (!contactsDirty && cachedEntityList === list && cachedLength === list.length
      && cachedPlayerId === state.playerId) return;
    contactList.length = asteroidList.length = 0;
    for (let i = 0; i < list.length; i += 1) {
      const entity = list[i];
      if (!entity || entity === player || entity.type === 'projectile' || entity.type === 'fx') continue;
      if (entity.type === 'asteroid') asteroidList.push(entity);
      else contactList.push(entity);
    }
    cachedEntityList = list;
    cachedLength = list.length;
    cachedPlayerId = state.playerId;
    contactsDirty = false;
  }

  // Live first, then dormant, in source order. Check map identity only for rocks
  // within the scope bounds. Ground refresh also tracks *all* dormant members.
  function collectRocks(rocks, fromField, playerX, playerZ, queryRadius) {
    if (!Array.isArray(rocks)) return 0;
    const entities = typeof state.entities?.get === 'function' ? state.entities : null;
    let dormant = 0;
    for (let i = 0; i < rocks.length; i++) {
      const rock = rocks[i];
      if (!rock || (fromField && rock.liveEntityId != null) || !isRockRecord(rock)) continue;
      if (rock.fieldResident === true) {
        if (rock.liveEntityId != null) continue;
        dormant++;
      }
      const bound = queryRadius + (Number(rock.radius) || 0);
      const dx = rock.pos.x - playerX;
      if (dx < -bound || dx > bound) continue;
      const dz = rock.pos.z - playerZ;
      if (dz < -bound || dz > bound) continue;
      if (rock.fieldResident !== true && entities && rock.id != null && entities.get(rock.id) !== rock) continue;
      asteroidQueryScratch.push(rock);
    }
    return dormant;
  }

  let lastGuidanceKey = null;
  let objectiveKeyText = '';
  function updateObjectiveKey(label, rangeText) {
    const text = label ? `Objective ${label}${rangeText ? `, ${rangeText}` : ''}.` : '';
    if (text === objectiveKeyText) return;
    objectiveKeyText = text;
    // The reading changes in place on its one text node: a screen reader hears an update, not a
    // removed and re-added node, and the HUD skips a child-list change.
    const node = objectiveKey.firstChild;
    if (node && node.nodeType === 3 && !node.nextSibling) node.nodeValue = text;
    else objectiveKey.textContent = text;
    objectiveKey.style.display = text ? '' : 'none';
  }

  function draw(force = false) {
    if (state.mode !== 'flight') clearHostileCourse();
    syncFooter();
    const nowMs = (Number.isFinite(state.simTime) ? state.simTime : 0) * 1000;
    const reducedMotion = prefersReducedMotion()
      || !!(state.settings && state.settings.video && state.settings.video.motionReduce)
      || !!document.documentElement?.classList?.contains('sf-reduce-motion');
    // The scope paints at the HUD's scope rate only while something hostile is on it or a hit is
    // flashing; a calm scope paints every other tick. An explicit redraw (resize, range switch)
    // always paints.
    const hitFresh = Number.isFinite(state.simTime) && state.simTime - lastPlayerHullHitAt < 0.7;
    quietTick = (lastHostiles > 0 || hitFresh) ? 0 : quietTick + 1;
    const sample = readGuidance?.();
    if (!force && quietTick % 2 === 1 && (!sample || sample.key === lastGuidanceKey)) return;
    lastGuidanceKey = sample?.key;

    const player = livePlayer();
    if (!player || !player.pos) {
      clearHostileCourse();
      updateObjectiveKey(null, null);
      return;
    }
    const playerX = player.pos.x;
    const playerZ = player.pos.z;
    const targetId = state.player && state.player.targetId;
    stancePlayerTeam = player.team;
    colorblindMode = (state.settings && state.settings.accessibility && state.settings.accessibility.colorblindMode) || 'none';

    // The breathing range eases toward its target (fight, speed, survey) on game time.
    const gunRange = gunRangeForEntity(player);
    const attention = resolveHudAttention(state, { lastPlayerHullHitAt });
    let targetRange = resolveMinimapTargetRange(state, {
      attention,
      expanded: survey,
      speed: player.vel ? Math.hypot(player.vel.x || 0, player.vel.z || 0) : 0,
      maxSpeed: Number(player.maxSpeed) || 180,
      gunRange,
    });
    // Recover the close harbour view without moving the ship off centre.
    // Survey, combat and sustained high speed always retain their wider framing.
    const index = indexedContacts();
    if (!index) refreshContacts(player);
    if (!survey && !isSwarmGlass(state) && attention !== 'fight') {
      const ports = index?.stations || index?.radarContacts || contactList;
      const speed = Math.hypot(player.vel?.x || 0, player.vel?.z || 0);
      for (const port of ports) {
        if (!port || port.type !== 'station' || !port.pos || port.alive === false || port.data?.isGate
          || port.data?.roomOwner || !port.data?.stationId) continue;
        const distance = Math.hypot(port.pos.x - playerX, port.pos.z - playerZ);
        if (distance >= 680) continue;
        const weight = clamp((680 - distance) / 360, 0, 1) * clamp(1 - speed / 260, 0, 1);
        const local = Math.max(166, distance * .92 + 42);
        targetRange = Math.min(targetRange, targetRange + (local - targetRange) * weight);
      }
    }
    const simS = Number.isFinite(state.simTime) ? state.simTime : 0;
    const dtS = lastRangeStepSimS != null ? simS - lastRangeStepSimS : 0;
    lastRangeStepSimS = simS;
    if (displayRange == null || reducedMotion || !(dtS > 0 && dtS < 2)) {
      displayRange = targetRange;
    } else {
      displayRange += (targetRange - displayRange) * (1 - Math.exp(-dtS * 4.5));
      if (Math.abs(displayRange - targetRange) < 4) displayRange = targetRange;
    }
    const range = displayRange;
    syncRangeButton();

    const censusRange = Math.round(range * CENSUS_RANGE_FACTOR);
    const censusBucket = Math.round(censusRange / 25);
    stanceMemo.clear();
    const reuseCensus = lastCensusSimS != null && simS >= lastCensusSimS && simS - lastCensusSimS < CENSUS_REUSE_S
      && lastCensusTarget === targetId && lastCensusBucket === censusBucket;
    if (!reuseCensus) {
      lastCensusSimS = simS;
      lastCensusTarget = targetId;
      lastCensusBucket = censusBucket;
      censusMinimapContacts(census, {
        contacts: index ? index.radarContacts : contactList, player, state, range: censusRange, targetId, hostileOf, veil: nebulaVeilActive(state),
      });
    }

    const guidance = sample || projectFlightGuidance(state);
    const objective = resolveMinimapObjective(state, chartContactRead(state, player), guidance);
    const blind = radarBoardBlind(state, player);
    const isSwarm = isSwarmGlass(state);
    const sectorId = String((state.world && state.world.currentSectorId) || '');

    // Rocks (cover monoliths and throwable boulders) from the page's retained indexed view.
    const field = state.world?.asteroidField;
    const rocks = asteroidQueryScratch;
    rocks.length = 0;
    const queryRadius = censusRange + ASTEROID_QUERY_RADIUS_PAD;
    const lastDormantRockCount = collectRocks(index ? index.radarAsteroids : asteroidList, false, playerX, playerZ, queryRadius)
      + collectRocks(field?.rocks, true, playerX, playerZ, queryRadius);
    const fieldVer = field && Number.isFinite(field.version) ? field.version : 0;
    const asteroidVersion = `${fieldVer}|${lastDormantRockCount}`;

    // Only the count participates in invalidation. The chart paints the sector terrain.
    const sectorHazards = state.world?.activeSector?.hazards;
    const staticHazardCount = (Array.isArray(sectorHazards) ? sectorHazards.length : 0)
      + (sectorId === FURNACE_INTAKE.sectorId ? 1 : 0);

    let leadAimPos = null;
    if (targetId != null && !blind) {
      const tgt = state.entities.get(targetId);
      if (tgt && tgt.alive && tgt.pos) leadAimPos = simLeadAim(state, tgt);
    }

    // The UI bench's deterministic rim-hit fixture.
    const benchHit = state.ui && state.ui.minimapBenchHit;
    if (benchHit && benchHit.fromPos) {
      const hdx = -(benchHit.fromPos.x - playerX);
      const hdz = -(benchHit.fromPos.z - playerZ);
      if (Math.hypot(hdx, hdz) > 1e-3) {
        minimap.recordHit({
          angle: Math.atan2(hdz, hdx),
          atMs: nowMs - (Number(benchHit.ageMs) || 120),
          strength: 1,
          layer: benchHit.layer || 'hull',
        });
      }
    }

    // The ordinary objective lane already reaches the E fix. Only a distinct
    // autopilot destination needs a second course.
    const berthTarget = guidance.autopilot && guidance.berth !== guidance.goal ? guidance.berth?.pos : null;
    if (castAnnounce && (simS < castAnnounce.atS || simS - castAnnounce.atS >= 6)) castAnnounce = null;
    const castLive = !!castAnnounce;

    // The scope draws as sharp as the HUD is drawn large (a pure settings read; rebuilds only on a change).
    minimap.setDisplayScale(flightHudSize(state.settings, window.innerWidth, window.innerHeight,
      document.documentElement?.getAttribute?.('data-sf-mobile-flight') === '1'));
    const { namedPort, market, wreck, visibleHostiles, edgeBearing, objectiveRange } = minimap.paint({
      player,
      state,
      range,
      gunRange,
      objective,
      infrastructure: census.infrastructure,
      neutral: census.neutral,
      hostile: census.hostile,
      offRangeHostiles: census.offRangeHostiles,
      ghosts: census.ghosts,
      courses: blind ? [] : minimapPingCourses(state),
      rocks,
      roomWalls: census.roomWalls,
      mines: census.mines,
      activeFields: activeFieldSnapshot(state),
      staticHazardCount,
      heatZone: heatZoneInCurrentSector(state),
      targetId,
      leadAimPos,
      blind,
      reducedMotion,
      reduceFlash: getFlashReduced(),
      nowMs,
      sectorId,
      asteroidVersion,
      isSwarm,
      expanded: survey,
      stanceOf,
      colorOf,
      jobColors: colorblindMode === 'none',
      berthTarget,
      castAnnounce: castLive ? { jobs: castAnnounce.jobs, ageS: state.simTime - castAnnounce.atS } : null,
    });

    lastHostiles = visibleHostiles.length + census.offRangeHostiles.length + (castLive ? 1 : 0);
    updateObjectiveKey(objective?.label, objectiveRange);
    const baseLabel = [
      `Flight minimap, range ${formatMinimapDistance(range)}. The cyan heading mark is your ship.`,
      blind ? 'Sensors blocked.' : '',
      objective?.label ? `Objective ${objective.label}${objectiveRange ? `, ${objectiveRange}` : ''}.` : '',
      namedPort ? `${namedPort}${market ? ', market' : ''}.` : '',
      wreck ? 'Wreck nearby.' : '',
    ].filter(Boolean).join(' ');
    publishHostileCourse(minimap.canvas, {
      baseLabel,
      mode: state.mode,
      simTime: state.simTime,
      courseText: hostileCourseText(visibleHostiles, 0, edgeBearing, visibleHostiles.length),
    });
  }

  function clearHostileCourse() {
    publishHostileCourse(minimap.canvas, { baseLabel: 'Flight minimap.', mode: 'menu' });
  }

  function invalidate() {
    clearHostileCourse();
    markContactsDirty();
  }

  function destroy() {
    clearHostileCourse();
    dial.removeEventListener('click', onDialClick);
    dial.removeEventListener('keydown', onDialKeydown);
    chartButton.removeEventListener('click', onChartClick);
    rangeButton.removeEventListener('click', onRangeClick);
    for (const unsubscribe of unsubscribers.splice(0)) {
      try { unsubscribe(); } catch (_) { /* bus teardown is best effort */ }
    }
    minimap.dispose();
  }

  return { el: wrap, draw, invalidate, destroy, getStats: () => minimap.getStats() };
}
