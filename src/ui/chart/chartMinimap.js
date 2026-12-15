import { ChartCamera } from './chartCamera.js';
import { collectChartMarks } from './chartLayers.js';

const flightFramings = new WeakMap();

export function flightChartFraming(state) {
  return state && flightFramings.get(state) || null;
}

const STATIC_LAYERS = ['rock-fields', 'stations', 'hazards'];

/** The flight well uses the chart's projection and terrain at the ship's position. */
export function createChartGroundViewport({ model, view }) {
  let camera = null;
  // The static marks (rock fields, stations, hazards at the local band) read no camera: they are a
  // function of the model's ground alone, so they are collected once per ground revision.
  let marks = null;
  let marksRevision = NaN;
  return {
    draw(g, { pose, sizePx, headingUp = false, spanWU = 5000, state = null, pixelRatio = 0 }) {
      const width = typeof sizePx === 'number' ? sizePx : sizePx.width;
      const height = typeof sizePx === 'number' ? sizePx : sizePx.height;
      const pos = pose?.pos || pose || {};
      camera = new ChartCamera({ focusGlobal: { x: pos.x || 0, z: pos.z || 0 }, spanWU, minSpanWU: 1 });
      if (state) flightFramings.set(state, { focusGlobal: { ...camera.focusGlobal }, spanWU: camera.spanWU });
      const viewport = { x: 0, y: 0, width, height };
      const revision = model && Number.isFinite(model.staticRevision) ? model.staticRevision : NaN;
      if (!marks || revision !== marksRevision || !Number.isFinite(revision)) {
        marks = Object.freeze(collectChartMarks(model, 'local', camera, { layerIds: STATIC_LAYERS }));
        marksRevision = revision;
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
import { formatDistance } from '../units.js';
import { ENEMY_KIND_WORD_BY_ID } from '../../data/enemies.js';
import { isRockRecord } from '../map/rockFieldRegion.js';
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
import { isHostileToPlayer } from '../../systems/scanner.js';
import { heatZoneInCurrentSector } from '../../systems/heat.js';
import { resolveWaypointPresentationEntity, resolveWaypointPresentationPosition, resolveObjectiveGatePresentation } from '../navigationWaypoint.js';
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
import { BINDINGS } from '../bindings.js';
import { lineReachForEntity } from '../line/model.js';

const TAU = Math.PI * 2;
export const COLOR_WALL_STROKE = 'rgba(196, 236, 248, 0.90)';
export const COLOR_WALL_FILL = 'rgba(116, 178, 202, 0.28)';
export const COLOR_ROCK_MONOLITH_STROKE = 'rgba(178, 222, 240, 0.68)';
export const COLOR_ROCK_MONOLITH_FILL = 'rgba(98, 148, 174, 0.24)';
export const COLOR_ROCK_AMMO_STROKE = 'rgba(172, 220, 238, 0.50)';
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
// Sensor ping: a thin ring leaves the ship every PING_PERIOD_MS, crosses the scope in the first
// PING_TRAVEL_FRAC of the period, then rests. Contacts brighten as it passes and settle back.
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
const COLOR_GUN_RING = 'rgba(246, 206, 122, 0.36)';
const COLOR_LINE_RING = 'rgba(154, 236, 248, 0.42)';
const COLOR_REF_RING = 'rgba(170, 212, 228, 0.14)';

// The one legend line on the flight chart: the SELECTION SIGIL's three class colours (PALETTE in
// src/render/selectionSigil.js — hostile red, friendly blue, cargo grey), so the colours a locked
// contact wears in the world are named on the scope. This is not the tactical job palette:
// CONTACT_JOB_PALETTE's eight job hues still carry enemy jobs on the scope itself.
const LEGEND_MIN_WIDTH = 260;
export const MINIMAP_SIGIL_LEGEND = Object.freeze([
  Object.freeze({ key: 'hostile', label: 'HOSTILE', color: '#ff2a3d' }),
  Object.freeze({ key: 'friendly', label: 'FRIENDLY', color: '#2eaaff' }),
  Object.freeze({ key: 'cargo', label: 'CARGO', color: '#c6d6ea' }),
]);

export { isRockRecord };


function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function distance2d(a, b) {
  return Math.hypot((a.x || 0) - (b.x || 0), (a.z || 0) - (b.z || 0));
}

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
// (text, colour, font) and blitted after; until the page fonts settle the label draws directly so
// a fallback face is never frozen into the cache.
const COUNT_GLYPH_PAD = 2;
function createCountGlyphCache(doc, dpr) {
  const sprites = new Map();
  const scale = dpr > 0 ? dpr : 1;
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
    const fonts = doc && doc.fonts;
    const settled = !fonts || fonts.status === 'loaded';
    if (!settled || !doc || typeof doc.createElement !== 'function') {
      direct(ctx, text, x, y, color, font);
      return;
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

function drawPlayerShip(ctx, x, y, screenAngle, velX, velY, size = 1) {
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

function drawFrameBezel(ctx, width, height, cut) {
  ctx.save();
  // Crisp 1 px dark outer bevel edge (matches --dp-fin-edge across HUD plates)
  defineChamferPath(ctx, width, height, 0.5, cut);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.52)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  // Shared hairline glass border
  defineChamferPath(ctx, width, height, 1.25, Math.max(4, cut - 0.5));
  ctx.strokeStyle = 'rgba(214, 232, 240, 0.24)';
  ctx.lineWidth = 1.0;
  ctx.stroke();
  // 1 px inner top highlight along the upper glass lip (matches --dp-fin-hair)
  const c = cut;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(2.0, c + 0.5);
  ctx.lineTo(c + 0.5, 2.0);
  ctx.lineTo(width - c - 0.5, 2.0);
  ctx.lineTo(width - 2.0, c + 0.5);
  ctx.stroke();
  // Subtle machined corner accent bevels (same cut-corner silhouette, refined weight)
  const arm = 10;
  ctx.strokeStyle = 'rgba(169, 237, 244, 0.62)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  // Top-left chamfer
  ctx.moveTo(1.25, c + arm); ctx.lineTo(1.25, c); ctx.lineTo(c, 1.25); ctx.lineTo(c + arm, 1.25);
  // Top-right chamfer
  ctx.moveTo(width - c - arm, 1.25); ctx.lineTo(width - c, 1.25); ctx.lineTo(width - 1.25, c); ctx.lineTo(width - 1.25, c + arm);
  // Bottom-left chamfer
  ctx.moveTo(1.25, height - c - arm); ctx.lineTo(1.25, height - c); ctx.lineTo(c, height - 1.25); ctx.lineTo(c + arm, height - 1.25);
  // Bottom-right chamfer
  ctx.moveTo(width - c - arm, height - 1.25); ctx.lineTo(width - c, height - 1.25); ctx.lineTo(width - 1.25, height - c); ctx.lineTo(width - 1.25, height - c - arm);
  ctx.stroke();
  ctx.restore();
}

/**
 * The name a contact label shows: its own name when that fits whole, otherwise its plain role
 * word ("Freighter", "Sniper", "Station"). Never clipped, never "…". An enemy with no name, or
 * whose name is too long, uses the authored kind word the edge arrow also prints.
 */
export function contactDisplayName(entity, role, { isSwarm = false } = {}) {
  const data = entity && entity.data;
  const kind = data && (ENEMY_KIND_WORD_BY_ID.get(data.enemyTypeId) || ENEMY_KIND_WORD_BY_ID.get(data.lootTableId));
  const word = kind || (role === 'civilian' ? (isSwarm ? '' : civilianWord(entity)) : contactRoleWord(role));
  const raw = contactNameSource(entity);
  const cleaned = String(raw).replace(/\s+\d+(?:\.\d+)?\s*(?:wu|u)\b/gi, '').replace(/[…]+/g, '').replace(/\s+/g, ' ').trim();
  if (isSwarm && (role === 'civilian' || /^traffic$/i.test(cleaned))) return '';
  if (!cleaned) return word;
  return cleaned.length <= CONTACT_NAME_MAX ? cleaned : word;
}

function contactNameSource(entity) {
  const data = entity?.data;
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
 * The one contact the minimap captions. `rows` are the contacts the scope drew this paint:
 * `{ id, words, distWorld, hostile }`, where `words` is the label the contact would print (empty for
 * a Swarm traffic contact, which has no words) and `hostile` is true only for an enemy drawn on the
 * scope itself (an off-range rim pin is a bearing mark, not a contact on the globe).
 *
 * The ladder, highest first: the contact under the cursor, the selected target, the nearest hostile on
 * the scope, then the nearest contact with words at all. Bare "Traffic" yields to a hostile drawn on
 * the scope, so a fight's caption names the enemy and its range; with no enemy on the scope a traffic
 * contact still reads "Traffic".
 */
export function resolveContactCaption(rows, { hoverRow = null, targetId = null } = {}) {
  let selected = null;
  let nearestHostile = null;
  let nearestAny = null;
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row || !Number.isFinite(row.distWorld) || !row.words) continue;
    if (row.hostile && (!nearestHostile || row.distWorld < nearestHostile.distWorld)) nearestHostile = row;
    if (targetId != null && row.id === targetId) selected = row;
    if (!nearestAny || row.distWorld < nearestAny.distWorld) nearestAny = row;
  }
  // Only the bare word "Traffic" steps aside for an enemy; a named hull keeps the caption it earned.
  const holds = (row) => !!row && row.words && (/^traffic$/i.test(row.words) ? !nearestHostile : true);
  if (holds(hoverRow)) return hoverRow;
  if (holds(selected)) return selected;
  return nearestHostile || nearestAny;
}

/**
 * Unified tactical flight minimap for both Adventure and Swarm.
 * Separate resize-only well and live map canvases + cached offscreen layers (range-keyed rings,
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
  const staticCanvas = doc.createElement('canvas');
  const staticCtx = staticCanvas.getContext('2d');
  const roomCanvas = doc.createElement('canvas');
  const roomCtx = roomCanvas.getContext('2d');

  let width = 360;
  let height = 204;
  let projection = null;
  let pickedCourses = [];
  const chartModel = new ChartWorldModel();
  const chartView = new ChartView();
  const chartMinimap = createChartGroundViewport({ model: chartModel, view: chartView });
  let chartRefreshAt = -Infinity;
  let chartSector = null;
  const occupiedRects = [];
  // The cluster-count boxes drawn this frame: label placement treats them as obstacles so a name
  // never prints over a count (pooled objects, no per-frame allocation).
  const countRects = [];
  let countRectN = 0;
  const hitFlashes = [];
  const hoverTargets = [];
  let drawHalo = createHaloCache(doc, dpr);
  let drawCountGlyph = createCountGlyphCache(doc, dpr);

  let staticKey = '';
  let roomBaseKey = '';
  let roomAnchorX = NaN;
  let roomAnchorZ = NaN;
  let roomScale = NaN;
  let roomFieldVersion = NaN;
  let roomFieldAtMs = -Infinity;
  let staticRebuilds = 0;
  let roomRebuilds = 0;
  let drawCalls = 0;
  const drawCostSamples = [];
  const steadyCostSamples = [];
  const textWidthMemo = new Map();
  // The one size every word on this canvas is drawn at: it renders at the HUD text floor (14 px) or more at
  // the size the chart is shown (hudCanvasTextPx). A box under RADAR_NAMES_MIN_BOX_PX wide (the phone's)
  // shows icons and rings only: the objective's name and distance live in the mission strip there.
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
  const TEXT_ROW_H = 20;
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
      canvasEl.height = Math.max(1, Math.ceil(TEXT_ROW_H * 2 * dpr));
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.font = canvasFont(weight, textPx, 'read');
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      if (outlined) {
        g.strokeStyle = 'rgba(4, 12, 18, 0.92)';
        g.lineWidth = 2.4;
        g.strokeText(text, TEXT_PAD, TEXT_ROW_H * 0.5);
      }
      g.fillStyle = color;
      g.fillText(text, TEXT_PAD, TEXT_ROW_H * 1.5);
      sprite = { canvas: canvasEl, w, cssW, outlined };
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
    g.drawImage(sprite.canvas, 0, row * sh, sw, sh, x - TEXT_PAD, midY - TEXT_ROW_H * 0.5, sprite.cssW, TEXT_ROW_H);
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
    if (tagged) {
      const c = 4;
      g.beginPath();
      g.moveTo(x + c, y); g.lineTo(x + w - c, y); g.lineTo(x + w, y + c);
      g.lineTo(x + w, y + h - c); g.lineTo(x + w - c, y + h);
      g.lineTo(x + c, y + h); g.lineTo(x, y + h - c); g.lineTo(x, y + c);
      g.closePath();
      g.fillStyle = 'rgba(9, 22, 32, 0.94)';
      g.fill();
      g.strokeStyle = COLOR_COURSE;
      g.lineWidth = 1.05;
      g.stroke();
    } else {
      g.fillStyle = 'rgba(7, 18, 28, 0.84)';
      g.fillRect(x, y, w, h);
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

  const paintWellAndSweepSprites = () => {
    const cut = chamferSize(width);
    const cx = width * 0.5;
    const cy = height * 0.5;
    const maxR = Math.hypot(width * 0.55, height * 0.55);
    const scopeR = Math.min(width, height) * 0.43;

    // 1. Resize-only sensor well + crosshair + fine dotted rings + N/E/S/W ticks (zero per-range gradients)
    if (wellCtx) {
      const g = wellCtx;
      g.clearRect(0, 0, width, height);
      g.save();
      defineChamferPath(g, width, height, 0.5, cut);
      g.clip();
      // The flight smoke (--visor-smoke 5 11 17), at the map screen's weight: denser than the
      // instrument glass so the glyphs read, but the world still shows through. Never a solid block.
      if (typeof g.createRadialGradient === 'function') {
        const well = g.createRadialGradient(cx, cy, 4, cx, cy, maxR);
        if (well && typeof well.addColorStop === 'function') {
          well.addColorStop(0, 'rgba(7, 14, 21, 0.78)');
          well.addColorStop(0.58, 'rgba(6, 12, 19, 0.84)');
          well.addColorStop(1, 'rgba(5, 11, 17, 0.9)');
          g.fillStyle = well;
        } else {
          g.fillStyle = 'rgba(6, 12, 19, 0.84)';
        }
      } else {
        g.fillStyle = 'rgba(6, 12, 19, 0.84)';
      }
      g.fillRect(0, 0, width, height);

      // Subtle vertical glass sheen (matches --dp-fin-sheen on the other HUD plates)
      if (typeof g.createLinearGradient === 'function') {
        const sheen = g.createLinearGradient(0, 0, 0, height);
        if (sheen && typeof sheen.addColorStop === 'function') {
          sheen.addColorStop(0, 'rgba(255, 255, 255, 0.045)');
          sheen.addColorStop(0.42, 'rgba(255, 255, 255, 0)');
          sheen.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
          g.fillStyle = sheen;
          g.fillRect(0, 0, width, height);
        }
      }

      const innerGap = 15;
      const crossOuter = Math.max(innerGap + 6, scopeR - 6);
      g.strokeStyle = 'rgba(168, 208, 224, 0.08)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(cx, cy - crossOuter); g.lineTo(cx, cy - innerGap);
      g.moveTo(cx, cy + innerGap); g.lineTo(cx, cy + crossOuter);
      g.moveTo(cx - crossOuter, cy); g.lineTo(cx - innerGap, cy);
      g.moveTo(cx + innerGap, cy); g.lineTo(cx + crossOuter, cy);
      g.stroke();

      // Fine dotted scope rings (replaces flat solid 1 px circles)
      g.save();
      g.lineCap = 'round';
      g.strokeStyle = 'rgba(192, 224, 236, 0.28)';
      g.lineWidth = 1.0;
      g.setLineDash([1.5, 4.5]);
      g.beginPath();
      g.arc(cx, cy, scopeR, 0, TAU);
      g.stroke();

      g.strokeStyle = 'rgba(182, 218, 232, 0.17)';
      g.lineWidth = 0.95;
      g.setLineDash([1.2, 5.2]);
      g.beginPath();
      g.arc(cx, cy, scopeR * 0.5, 0, TAU);
      g.stroke();
      g.setLineDash([]);
      g.restore();

      // Crisp N/E/S/W cardinal ticks (inward on N/S so top/bottom frame stays clear) + 45 deg ticks
      g.strokeStyle = 'rgba(214, 236, 244, 0.52)';
      g.lineWidth = 1.25;
      g.beginPath();
      for (let i = 0; i < 4; i += 1) {
        const a = (TAU * i) / 4;
        const vertical = i === 1 || i === 3;
        const r0 = scopeR - 5.5;
        const r1 = vertical ? scopeR + 0.5 : scopeR + 2.0;
        g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      }
      g.stroke();

      g.strokeStyle = 'rgba(176, 216, 232, 0.24)';
      g.lineWidth = 0.9;
      g.beginPath();
      for (let i = 0; i < 4; i += 1) {
        const a = (TAU * i) / 4 + Math.PI * 0.25;
        const r0 = scopeR - 3.0;
        const r1 = scopeR + 0.5;
        g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      }
      g.stroke();

      const northX = width * 0.5;
      g.fillStyle = 'rgba(220, 240, 246, 0.84)';
      g.font = canvasFont(650, textPx, 'data');
      g.textAlign = 'center';
      g.textBaseline = 'top';
      g.fillText('N', northX, 4);
      g.strokeStyle = 'rgba(169, 237, 244, 0.68)';
      g.lineWidth = 1.1;
      g.beginPath();
      g.moveTo(northX - 3, 20);
      g.lineTo(northX, 16.5);
      g.lineTo(northX + 3, 20);
      g.stroke();

      // Subtle E / W cardinal markers on desktop flanks; S only when vertical margin clears the bezel
      if (width >= 220) {
        g.fillStyle = 'rgba(186, 216, 228, 0.52)';
        g.font = canvasFont(600, textPx, 'data');
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        g.fillText('E', cx + scopeR + 6, cy);
        g.textAlign = 'right';
        g.fillText('W', cx - scopeR - 6, cy);
        if (height - (cy + scopeR) >= 19) {
          g.textAlign = 'center';
          g.textBaseline = 'top';
          g.fillText('S', cx, cy + scopeR + 4);
        }
      }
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
    paintWellAndSweepSprites();
    staticKey = '';
    roomBaseKey = '';
    chartSector = null;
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
    if (measured) textScaleKey = key;
    showNames = !measured || rect.width >= RADAR_NAMES_MIN_BOX_PX;
    const nextPx = hudCanvasTextPx(measured ? rect.width / width : 1);
    if (Math.abs(nextPx - textPx) < 0.01) return;
    textPx = nextPx;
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
    cachedRect = null;
    if (w >= MIN_CHART_W && h >= MIN_CHART_H && (Math.round(w) !== width || Math.round(h) !== height)) {
      setSize(w, h);
      requestDraw();
    }
  }) : null;
  observer?.observe(canvas);

  function paintStaticLayer({
    cx, cy, scale, range, gunRange, lineReach, blind, cut,
  }) {
    const g = staticCtx;
    if (!g) return;
    g.clearRect(0, 0, width, height);
    g.save();
    defineChamferPath(g, width, height, 0.5, cut);
    g.clip();
    const maxR = Math.hypot(width * 0.55, height * 0.55);

    // Meaningful ring 1: Gun range (warm fine dotted ring)
    const gunR = gunRange > 0 ? gunRange * scale : 0;
    if (gunR >= 10 && gunR <= maxR) {
      g.save();
      g.strokeStyle = COLOR_GUN_RING;
      g.lineWidth = 1.05;
      g.lineCap = 'round';
      g.setLineDash([1.5, 4.0]);
      g.beginPath();
      g.arc(cx, cy, gunR, 0, TAU);
      g.stroke();
      g.setLineDash([]);
      g.restore();
    }

    // Meaningful ring 2: Line reach (crisp fine cyan dotted ring + 4 intercardinal notches)
    const lineR = lineReach > 0 ? lineReach * scale : 0;
    if (lineR >= 8 && lineR <= maxR) {
      g.save();
      g.strokeStyle = COLOR_LINE_RING;
      g.lineWidth = 1.0;
      g.lineCap = 'round';
      g.setLineDash([1.3, 3.6]);
      g.beginPath();
      g.arc(cx, cy, lineR, 0, TAU);
      g.stroke();
      g.setLineDash([]);
      // Distinct 45-deg Line notches so gun ring and Line ring read apart without colour
      g.strokeStyle = 'rgba(169, 237, 244, 0.44)';
      g.lineWidth = 1.1;
      g.beginPath();
      for (const a of [Math.PI * 0.25, Math.PI * 0.75, -Math.PI * 0.75, -Math.PI * 0.25]) {
        g.moveTo(cx + Math.cos(a) * (lineR - 2.5), cy + Math.sin(a) * (lineR - 2.5));
        g.lineTo(cx + Math.cos(a) * (lineR + 2.5), cy + Math.sin(a) * (lineR + 2.5));
      }
      g.stroke();
      g.restore();
    }

    // Current range printed ONCE, small (12px), in m/km — never 'u'.
    const rangeLabel = formatMinimapDistance(range);
    if (rangeLabel) {
      g.font = canvasFont(600, textPx, 'data');
      g.textAlign = 'right';
      g.textBaseline = 'bottom';
      g.fillStyle = 'rgba(196, 228, 238, 0.88)';
      g.fillText(rangeLabel, width - 14, height - 8);
    }

    // Sigil legend, one line at bottom-left opposite the range figure: three swatches naming the
    // lock colours the scope's own contacts are judged by. Only where the line fits beside the
    // range label; the small chart stays icons-and-rings only.
    if (width >= LEGEND_MIN_WIDTH) {
      g.font = canvasFont(600, textPx, 'data');
      g.textAlign = 'left';
      g.textBaseline = 'bottom';
      let legendX = 14;
      const legendY = height - 8;
      for (let i = 0; i < MINIMAP_SIGIL_LEGEND.length; i += 1) {
        const swatch = MINIMAP_SIGIL_LEGEND[i];
        g.fillStyle = swatch.color;
        g.fillRect(legendX, legendY - 9, 9, 9);
        g.strokeStyle = 'rgba(6, 16, 24, 0.85)';
        g.lineWidth = 1;
        g.strokeRect(legendX + 0.5, legendY - 8.5, 8, 8);
        g.fillStyle = 'rgba(196, 228, 238, 0.88)';
        g.fillText(swatch.label, legendX + 13, legendY);
        legendX += 13 + g.measureText(swatch.label).width + 12;
      }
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
  const hostileOrderScratch = [];
  const hostileCellScratch = new Map();
  const neutralCellScratch = new Map();
  const labelObstacles = [];
  const captionWordCache = new WeakMap();
  const contactCaptionRows = [];
  const contactCaptionRowPool = [];
  const roomRockRefs = [];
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
    picks.length = 0;
    for (let i = 0; i < rocks.length; i += 1) {
      const rock = rocks[i];
      if (!isRockRecord(rock)) continue;
      const at = project(rock.pos.x, rock.pos.z);
      if (!pointInsideChamfer(at.x, at.y, width, height, 6, cut)) continue;
      picks.push({ rock, x: at.x, y: at.y, d2: (at.x - cx) ** 2 + (at.y - cy) ** 2 });
      if (picks.length > MAX_ROCK_MARKS * 4) break;
    }
    if (!picks.length) return;
    if (picks.length > MAX_ROCK_MARKS) picks.sort((a, b) => a.d2 - b.d2);
    const n = Math.min(picks.length, MAX_ROCK_MARKS);
    // Monoliths (cover): outlined polygons.
    ctx.save();
    ctx.fillStyle = COLOR_ROCK_MONOLITH_FILL;
    ctx.strokeStyle = COLOR_ROCK_MONOLITH_STROKE;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    let any = false;
    for (let i = 0; i < n; i += 1) {
      const p = picks[i];
      const r = Number(p.rock.radius) || 12;
      if (!isMonolithRock(p.rock)) continue;
      any = true;
      drawDeterministicRockPolygon(ctx, p.x, p.y, clamp(r * scale, 3.4, 13), p.rock.id, 6);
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
      if (isMonolithRock(p.rock)) continue;
      any = true;
      drawDeterministicRockPolygon(ctx, p.x, p.y, clamp((Number(p.rock.radius) || 12) * scale, 1.9, 3.6), p.rock.id, 5);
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

  function paintRoomLayer({
    project, scale, rotation, rocks, roomWalls,
  }) {
    const g = roomCtx;
    if (!g) return;
    const rw = width + ROOM_SCROLL_PAD * 2;
    const rh = height + ROOM_SCROLL_PAD * 2;
    g.clearRect(0, 0, rw, rh);
    g.save();

    // Keep a nearby set of moving rocks for their live position and velocity tails.
    roomRockRefs.length = 0;
    for (const rock of rocks) {
      if (!isRockRecord(rock)) continue;
      const at = project(rock.pos.x, rock.pos.z);
      const m = ROOM_SCROLL_PAD;
      if (at.x >= -m && at.y >= -m && at.x <= rw + m && at.y <= rh + m) roomRockRefs.push(rock);
    }

    // 4. Solid arena walls / reflective bank plates / gates (crisp architectural lines)
    if (Array.isArray(roomWalls)) {
      for (let i = 0; i < roomWalls.length; i += 1) {
        const wall = roomWalls[i];
        if (!wall || !wall.pos || wall.alive === false) continue;
        const kind = wall.data?.roomKind;
        if (kind === 'furnace' || kind === 'crusher') continue; // drawn as dynamic hatched hazard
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
    hitFlashes.length = 0;
    contactSeenAt.clear();
    activeContactIds.clear();
    contactsSeeded = false;
    staticKey = '';
    roomBaseKey = '';
    chartSector = null;
    chartRefreshAt = -Infinity;
    roomAnchorX = NaN;
    roomAnchorZ = NaN;
    roomScale = NaN;
    roomFieldVersion = NaN;
    roomFieldAtMs = -Infinity;
  }

  function paint({
    player,
    state = null,
    range,
    gunRange = 0,
    lineReach = 0,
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
    staticHazards = [],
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

    // Resolve the selected station berth for the objective cue.
    const objectiveStationId = objective?.cueOwner?.stationId;
    const targetStation = !isSwarm && objectiveStationId
      ? infrastructure.find((mark) => mark.entity?.data?.stationId === objectiveStationId && !mark.gate)?.entity
      : null;
    const targetManifest = targetStation && resolveCollisionProxyManifest(targetStation);
    const targetDock = targetManifest && resolveDockAnchor(targetStation, targetManifest, player);
    const owner = objective?.cueOwner;
    const fix = targetDock || (blind && (owner?.targetEntityId != null || owner?.stable || owner?.presentationEntityId != null)
      ? owner.pos : objective?.waypointPos);
    const target = Number.isFinite(fix?.x) && Number.isFinite(fix?.z) ? fix : null;

    // North-up keeps bearing reading instantaneous in both Adventure and Swarm
    const rotation = 0;
    // Keep the world projection centred. The legend owns the bottom strip of
    // the glass, so clip there and pin bearings to that same visible rim.
    const contactHeight = width >= LEGEND_MIN_WIDTH ? height - Math.ceil(textPx) - 12 : height;
    const scopeR = Math.min(width, height) * 0.43;
    const scale = scopeR / Math.max(100, range);
    // The phone's 96 px box draws every mark smaller so a fight still reads as separate ships;
    // the desktop box (204 px high and up) keeps full size.
    const markScale = clamp(Math.min(width, height) / 180, 0.62, 1);
    const cx = width * 0.5;
    const cy = height * 0.5;
    const originX = player.pos.x;
    const originZ = player.pos.z;
    const project = (x, z) => ({
      x: cx - (x - originX) * scale,
      y: cy - (z - originZ) * scale,
    });
    projection = project;

    // 1. Static Layer (well + rings + N + range) — quantized to displayed resolution (100m at km scale, 25m below)
    const rangeStep = range >= 1000 ? 100 : 25;
    const rangeKey = Math.max(100, Math.round(range / rangeStep) * rangeStep);
    const nextStaticKey = `${width}|${height}|${dpr}|${rangeKey}|${Math.round(gunRange / 10)}|${Math.round(lineReach / 10)}|${blind ? 1 : 0}|${isSwarm ? 1 : 0}|${expanded ? 1 : 0}|${textPx.toFixed(2)}`;
    if (nextStaticKey !== staticKey) {
      paintStaticLayer({ cx, cy, scale, range: rangeKey, gunRange, lineReach, blind, cut });
      staticKey = nextStaticKey;
      staticRebuilds += 1;
    }

    // 2. Oversized world-anchored scrolling & softly-scalable Room Layer.
    // Rebuilt only on sector/geometry change, >10% zoom shift, or flying past the ±42px scroll pad.
    // Refresh the nearby moving-rock references as the asteroid field changes.
    const wallSig = roomWalls.length ? `${roomWalls.length}:${Math.round(roomWalls[0]?.pos?.x || 0)}:${Math.round(roomWalls[0]?.pos?.z || 0)}` : '0';
    const nextRoomBaseKey = `${width}|${height}|${dpr}|${sectorId}|${wallSig}|${staticHazards.length}`;
    const fieldStale = asteroidVersion !== roomFieldVersion && !(nowMs - roomFieldAtMs < ROOM_FIELD_REFRESH_MS && nowMs >= roomFieldAtMs);
    const zoomRatio = Number.isFinite(roomScale) && roomScale > 0 ? scale / roomScale : Infinity;
    const driftPx = Number.isFinite(roomAnchorX) ? Math.abs((originX - roomAnchorX) * scale) : Infinity;
    const driftPy = Number.isFinite(roomAnchorZ) ? Math.abs((originZ - roomAnchorZ) * scale) : Infinity;
    const zoomDirty = !(zoomRatio > 0.90 && zoomRatio < 1.11);
    if (nextRoomBaseKey !== roomBaseKey || fieldStale || zoomDirty || driftPx > ROOM_SCROLL_PAD - 6 || driftPy > ROOM_SCROLL_PAD - 6) {
      roomFieldVersion = asteroidVersion;
      roomFieldAtMs = nowMs;
      roomAnchorX = originX;
      roomAnchorZ = originZ;
      roomScale = scale;
      const roomCx = cx + ROOM_SCROLL_PAD;
      const roomCy = cy + ROOM_SCROLL_PAD;
      const roomProject = (x, z) => ({
        x: roomCx - (x - roomAnchorX) * roomScale,
        y: roomCy - (z - roomAnchorZ) * roomScale,
      });
      paintRoomLayer({ project: roomProject, scale: roomScale, rotation, rocks, roomWalls });
      roomBaseKey = nextRoomBaseKey;
      roomRebuilds += 1;
    }

    // Refresh the chart's world projection periodically; live contacts remain on the tactical layer,
    // so the minimap's model holds the ground only (no traffic, wreck or pickup features).
    if (state && (sectorId !== chartSector || nowMs < chartRefreshAt || nowMs - chartRefreshAt >= ROOM_FIELD_REFRESH_MS)) {
      chartModel.refresh(state, MINIMAP_CHART_REFRESH);
      chartSector = sectorId;
      chartRefreshAt = nowMs;
    }
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    defineChamferPath(ctx, width, contactHeight, 1.5, cut);
    ctx.clip();
    chartMinimap.draw(ctx, { pose: player, sizePx: { width, height }, spanWU: Math.min(width, height) / scale, state, pixelRatio: dpr });
    ctx.restore();
    // The cached range rings and labels sit above the chart ground.
    if (staticCtx) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(staticCanvas, 0, 0);
      ctx.restore();
    }

    ctx.save();
    defineChamferPath(ctx, width, contactHeight, 1.5, cut);
    ctx.clip();

    if (roomCtx && Number.isFinite(roomScale) && roomScale > 0) {
      const k = scale / roomScale;
      const drawW = (width + ROOM_SCROLL_PAD * 2) * k;
      const drawH = (height + ROOM_SCROLL_PAD * 2) * k;
      const blitX = cx + (originX - roomAnchorX) * scale - (cx + ROOM_SCROLL_PAD) * k;
      const blitY = cy + (originZ - roomAnchorZ) * scale - (cy + ROOM_SCROLL_PAD) * k;
      ctx.drawImage(roomCanvas, blitX, blitY, drawW, drawH);
    }
    drawLiveRocks(roomRockRefs, project, scale, cut, cx, cy);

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

    // Furnaces & crushers from roomWalls
    if (roomWalls.length) {
      for (let i = 0; i < roomWalls.length; i += 1) {
        const wall = roomWalls[i];
        if (!wall || !wall.pos || wall.alive === false) continue;
        const kind = wall.data?.roomKind;
        if (kind !== 'furnace' && kind !== 'crusher') continue;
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
        if (!pointInsideChamfer(at.x, at.y, width, contactHeight, 6, cut)) continue;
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

    // 4. Sensor ping: one thin ring leaves the ship, crosses the scope, then the scope rests. Each
    // contact brightens as the ring reaches it and settles back. Off under reduced motion: contacts
    // simply update at a steady brightness.
    const pingMaxR = Math.hypot(width * 0.5, height * 0.5);
    const pingPhase = reducedMotion ? 0 : (((nowMs % PING_PERIOD_MS) + PING_PERIOD_MS) % PING_PERIOD_MS) / PING_PERIOD_MS;
    if (!reducedMotion && pingPhase < PING_TRAVEL_FRAC) {
      const t = pingPhase / PING_TRAVEL_FRAC;
      const r = 6 + t * (pingMaxR - 6);
      const fade = (1 - t) * (1 - t);
      ctx.save();
      ctx.strokeStyle = `rgba(150, 232, 246, ${(0.34 * fade + 0.04).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.stroke();
      if (r > 14) {
        ctx.strokeStyle = `rgba(150, 232, 246, ${(0.07 * fade).toFixed(3)})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cx, cy, r - 3, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }

    const sweepFreshness = (x, y) => {
      if (reducedMotion) return 0;
      const reachFrac = (Math.hypot(x - cx, y - cy) / pingMaxR) * PING_TRAVEL_FRAC;
      const sincePass = (((pingPhase - reachFrac) % 1) + 1) % 1;
      return Math.exp(-(sincePass * PING_PERIOD_MS) / PING_DECAY_MS);
    };

    // Contacts that overlap on the scope merge into one glyph with a count beside it, so a busy
    // harbour reads as a few marks instead of confetti. No glyph wears a ring: the selected one
    // reads by its bright edge and soft glow alone.
    const drawClusterCount = (x, y, count, color) => {
      if (!(count > 1)) return;
      const text = count > 99 ? '99+' : String(count);
      drawCountGlyph(ctx, text, x + 7, y - 6, color, canvasFont(700, textPx, 'data'));
      const rect = countRects[countRectN] || (countRects[countRectN] = { x: 0, y: 0, w: 0, h: 0 });
      countRectN += 1;
      rect.x = x + 5;
      rect.y = y - 6 - textPx * 0.5 - 1;
      rect.w = text.length * textPx * 0.64 + 5;
      rect.h = textPx + 2;
    };

    countRectN = 0;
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
        if (!pointInsideChamfer(at.x, at.y, width, contactHeight, 8, cut)) continue;
        ctx.moveTo(at.x + 2.8, at.y);
        ctx.arc(at.x, at.y, 2.8, 0, TAU);
      }
      ctx.fill();
      ctx.restore();
    }

    // 6. Stations & Gates (in-range glyphs + proximity-sized rim pins for off-edge)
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
      if (pointInsideChamfer(at.x, at.y, width, contactHeight, 11, cut)) {
        registerHoverable(entity, role, at.x, at.y, color, distW);
        if (!namedPort) namedPort = entity.data?.name || entity.name || (mark.gate ? 'Gate' : 'Station');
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
      if (!pointInsideChamfer(at.x, at.y, width, contactHeight, 11, cut)) continue;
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
      if (!pointInsideChamfer(at.x, at.y, width, contactHeight, 10, cut)) continue;
      const selected = entity.id === targetId || mark.selected;
      const role = classifyContactRole(entity);
      // DEMO-SWARM-HUD-1 Item 5: Adventure ambient civilian traffic has no place in a Swarm arena;
      // keep player wingmen, run-owned cohort craft, circuit escorts, salvage and wrecks.
      if (isSwarm && role === 'civilian'
        && !(entity.data && (entity.data.ownerId === player.id || entity.data.runCohort || entity.data.circuitEscort))) {
        continue;
      }
      if (!selected && (role === 'loot' || role === 'wreck')
        && Math.hypot(at.x - cx, at.y - cy) > nearLootPx) continue;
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
      if (vel && (role !== 'loot' && role !== 'wreck')) {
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
      if (!held) neutralCells.set(cell, { x: at.x, y: at.y, color, count: 1 });
      registerHoverable(entity, role, at.x, at.y, color, Math.sqrt(mark.distanceSq || 0), stance === 'hostile');
    }
    for (const c of neutralCells.values()) {
      if (c.count >= NEUTRAL_COUNT_MIN) drawClusterCount(c.x, c.y, c.count, NEUTRAL_COUNT_INK);
    }

    // 9. Hostiles (12-role silhouettes + velocity tails + sweep phosphor + off-edge rim pins)
    const visibleHostiles = [];
    const rimHostileCandidates = [];
    const hostileCells = hostileCellScratch;
    hostileCells.clear();
    // Selected first, then by job cost, so when two marks share a cell the one that matters (the
    // sniper, the carrier) is the one drawn, never hidden behind fodder.
    const orderedHostiles = hostileOrderScratch;
    orderedHostiles.length = 0;
    for (let i = 0; i < hostile.length; i += 1) {
      const mark = hostile[i];
      const entity = mark && mark.entity;
      if (!entity) continue;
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
    orderedHostiles.sort((a, b) => b.rank - a.rank);

    for (let i = 0; i < orderedHostiles.length; i += 1) {
      const { mark, role, boss: isBoss } = orderedHostiles[i];
      const entity = mark.entity;
      if (!entity.pos || entity.alive === false) continue;
      const at = project(entity.pos.x, entity.pos.z);
      const distW = Math.sqrt(mark.distanceSq || 0);
      const selected = entity.id === targetId;
      if (!pointInsideChamfer(at.x, at.y, width, contactHeight, 10, cut)) {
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
      const alpha = ((selected || isBoss ? 0.96 : 0.78) + 0.22 * fresh) * entry.alphaMul;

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
        scale: entry.scaleMul * markScale,
        alpha,
        selected,
        boss: isBoss,
      });
      if (!held) hostileCells.set(cell, { x: at.x, y: at.y, color, count: 1 });
      visibleHostiles.push({ x: at.x - cx, y: at.y - cy });
      registerHoverable(entity, role, at.x, at.y, color, distW, true);
    }
    for (const c of hostileCells.values()) drawClusterCount(c.x, c.y, c.count, c.color);

    // Add off-range hostiles collected beyond the sensor radius
    for (let i = 0; i < offRangeHostiles.length; i += 1) {
      const entity = offRangeHostiles[i];
      if (!entity || !entity.pos) continue;
      const at = project(entity.pos.x, entity.pos.z);
      const distW = distance2d(player.pos, entity.pos);
      rimHostileCandidates.push({ entity, at, distW, selected: entity.id === targetId });
    }

    // Lead aim crosshair for selected target when ballistic intercept exists
    if (leadAimPos && targetId != null && !blind) {
      const lp = project(leadAimPos.x, leadAimPos.z);
      if (pointInsideChamfer(lp.x, lp.y, width, contactHeight, 8, cut)) {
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
    drawPlayerShip(ctx, cx, cy, (Number(player.rot) || 0) - Math.PI / 2 + rotation, pVelX, pVelY, (width > 335 ? 1.1 : 0.96) * markScale);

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
      const rimPt = intersectChamferRim(cx, cy, dx, dy, width, contactHeight, 8, cut);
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
      const rimPt = intersectChamferRim(cx, cy, dx, dy, width, contactHeight, 7.5, cut);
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
    const objectiveRange = target ? formatMinimapDistance(distance2d(player.pos, target)) : '';
    if (target) {
      const projT = project(target.x, target.z);
      const dx = projT.x - cx;
      const dy = projT.y - cy;
      const distPx = Math.hypot(dx, dy);
      const onChart = pointInsideChamfer(projT.x, projT.y, width, contactHeight, 13, cut);
      // The notch's tip points outward 7.5 px from its anchor; an inset of 14 keeps the whole notch
      // inside the frame with a clear gap to the bezel.
      const rimPt = distPx > 1e-3
        ? intersectChamferRim(cx, cy, dx, dy, width, contactHeight, 14, cut)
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
        const end = pointInsideChamfer(bt.x, bt.y, width, contactHeight, 12, cut)
          ? bt : intersectChamferRim(cx, cy, bdx, bdy, width, contactHeight, 12, cut);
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
      drawHitRimFlash(ctx, cx, cy, width, contactHeight, hit.angle, intensity, hit.layer, cut, reducedMotion || reduceFlash);
    }

    // 12b. An arriving group, named before contact: its jobs as glyphs along the top rim with the one
    // word "Incoming", for six seconds (it fades over the last 1.5 s unless motion is reduced).
    let castRect = null;
    if (castAnnounce && Array.isArray(castAnnounce.jobs) && castAnnounce.jobs.length) {
      const age = Number(castAnnounce.ageS) || 0;
      const fade = reducedMotion ? 1 : clamp((6 - age) / 1.5, 0, 1);
      if (fade > 0.02) {
        ctx.save();
        ctx.globalAlpha = fade;
        const word = 'Incoming';
        const wordSprite = textSprite(word, 650, '#ffd9cf', false);
        const ww = wordSprite ? wordSprite.w : measureLabelText(word, 650);
        const n = castAnnounce.jobs.length;
        const boxW = 12 + ww + 10 + n * 21;
        const bx = cut + 10;
        const by = 8;
        ctx.fillStyle = 'rgba(9, 22, 32, 0.92)';
        ctx.fillRect(bx, by, boxW, 24);
        ctx.strokeStyle = 'rgba(255, 120, 96, 0.7)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, 23);
        if (wordSprite) blitTextRow(ctx, wordSprite, 1, bx + 8, by + 12.5);
        else {
          ctx.font = canvasFont(650, textPx, 'read');
          ctx.fillStyle = '#ffd9cf';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(word, bx + 8, by + 12.5);
        }
        for (let i = 0; i < n; i += 1) {
          const job = castAnnounce.jobs[i];
          const color = (jobColors && CONTACT_JOB_PALETTE[job]) || TACTICAL_MAP_PALETTE.hostile;
          drawRoleGlyph(ctx, job, 'hostile', bx + 12 + ww + 10 + i * 21 + 9, by + 13, 0, { color, scale: job === 'reach' ? 0.9 : 1.1 });
        }
        ctx.restore();
        castRect = { x: bx, y: by, w: boxW, h: 24 };
      }
    }

    // 13. Words ONLY where needed: Objective + one Hovered/Selected contact (min 12px, collision-solved!)
    occupiedRects.length = 0;
    if (castRect) occupiedRects.push(castRect);
    // Reserve: center player hull, top-center North mark, bottom-right range numeral, top-left blind banner
    occupiedRects.push(
      { x: cx - 15, y: cy - 15, w: 30, h: 30 },
      { x: width * 0.5 - 16, y: 2, w: 32, h: 24 },
    );
    if (contactHeight === height) occupiedRects.push({ x: width - 78, y: height - 26, w: 72, h: 22 });
    if (blind) occupiedRects.push({ x: 10, y: 6, w: 124, h: 20 });
    for (let i = 0; i < countRectN; i += 1) occupiedRects.push(countRects[i]);

    // `steady` is the part that stays put (a name); `changing` is the part that ticks (the distance).
    const drawSmartLabel = (steady, changing, anchor, color, { tagged = false, markRadius = 10 } = {}) => {
      if (!(steady || changing) || !anchor) return false;
      const weight = tagged ? 650 : 540;
      const changingText = changing || '';
      const steadyEntry = steady ? steadyLabel(steady, weight, color) : null;
      const changingWidth = collectChangingRuns(changingText, weight, color);
      const tw = (steadyEntry ? steadyEntry.w : 0) + Math.abs(changingWidth);
      const spritesOk = (!steadyEntry || steadyEntry.ok) && changingWidth >= 0;
      const padX = tagged ? 7 : 4;
      const boxH = tagged ? 20 : 17;
      const boxW = tw + padX * 2;
      // Prefer a slot that covers no contact; only if none exists, accept covering contacts (never
      // another label or the frame).
      const solveOpts = { width, height: contactHeight, margin: 8, chamfer: cut, markRadius };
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
      drawSmartLabel(objectiveText, objectiveRange ? ` · ${objectiveRange}` : '', objectiveAnchor, COLOR_COURSE, { tagged: true, markRadius: 11 });
    }

    // Label priority 2: exactly ONE contact caption. The ladder lives in `resolveContactCaption`
    // (pure, tested): the cursor's contact, the selected target, the nearest hostile, then the
    // nearest named contact — and a bare "Traffic" caption yields to a hostile on the scope, so a
    // fight names the enemy and its range while calm traffic still reads "Traffic".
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
    const captionRows = contactCaptionRows;
    captionRows.length = 0;
    let hoverRow = null;
    for (let i = 0; i < hoverTargets.length; i += 1) {
      const cand = hoverTargets[i];
      const words = captionWords(cand);
      // A contact with no distance or no words cannot be captioned; skip it before the row exists.
      if (!Number.isFinite(cand.distWorld) || !words) continue;
      const row = contactCaptionRowPool[captionRows.length] || (contactCaptionRowPool[captionRows.length] = { cand: null, id: null, words: '', distWorld: 0, hostile: false });
      row.cand = cand;
      row.id = cand.entity?.id ?? null;
      row.words = words;
      row.distWorld = cand.distWorld;
      row.hostile = cand.hostile === true && cand.distWorld <= range;
      captionRows.push(row);
      if (cand === hoverContact) hoverRow = row;
    }
    const focusContact = showNames ? (resolveContactCaption(captionRows, { hoverRow, targetId })?.cand || null) : null;
    if (focusContact) {
      const sameAsObjective = !hoverActive && objectiveAnchor
        && Math.hypot(focusContact.x - objectiveAnchor.x, focusContact.y - objectiveAnchor.y) < 18;
      // Hover focus corner ticks on hovered contact
      if (hoverActive) {
        ctx.save();
        ctx.strokeStyle = COLOR_ICE;
        ctx.lineWidth = 1.1;
        const r = 10;
        const a = 3.5;
        const fx = focusContact.x;
        const fy = focusContact.y;
        ctx.beginPath();
        ctx.moveTo(fx - r, fy - r + a); ctx.lineTo(fx - r, fy - r); ctx.lineTo(fx - r + a, fy - r);
        ctx.moveTo(fx + r - a, fy - r); ctx.lineTo(fx + r, fy - r); ctx.lineTo(fx + r, fy - r + a);
        ctx.moveTo(fx - r, fy + r - a); ctx.lineTo(fx - r, fy + r); ctx.lineTo(fx - r + a, fy + r);
        ctx.moveTo(fx + r - a, fy + r); ctx.lineTo(fx + r, fy + r); ctx.lineTo(fx + r, fy + r - a);
        ctx.stroke();
        ctx.restore();
      }
      if (!sameAsObjective) {
        const name = captionWords(focusContact);
        const distStr = Number.isFinite(focusContact.distWorld) ? formatDistance(focusContact.distWorld) : '';
        if (name) drawSmartLabel(name, distStr ? ` · ${distStr}` : '', focusContact, COLOR_FRAME_INK, { tagged: false, markRadius: 11 });
      }
    }

    ctx.restore(); // end interior clip

    // Crisp outer chamfer bezel & visor corner accents
    drawFrameBezel(ctx, width, height, cut);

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
// Asteroids: a spatial-hash query when the field is big and the query is cheap, else the full list.
const ASTEROID_QUERY_RADIUS_PAD = 32;
const ASTEROID_SPATIAL_MIN = 96;
const ASTEROID_QUERY_VISIT_RATIO_LIMIT = 0.4;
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

/** Live weapon or mining-beam range in world units for the minimap gun ring. */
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
  // A fight is read at the ship's own gun range: the gun ring sits near the scope's edge, so the
  // cast spreads across the instrument instead of clumping on the ship, and a Reach enemy beyond
  // the guns still shows in the frame's wide flanks or pins to the rim.
  const gun = Number(gunRange) > 0 ? Number(gunRange) : DEFAULT_GUN_RANGE_WU;
  const fightRange = Math.max(340, Math.min(760, gun * 1.06));
  if (isSwarmGlass(state)) {
    if (expanded) return Math.round(Math.min(shipRange, 1120 + speedRatio * 240));
    return Math.round(Math.min(shipRange, fightRange + speedRatio * 120));
  }
  if (expanded) {
    return Math.round(Math.min(Math.max(shipRange, 2800) * 1.5, 6000));
  }
  if (attention === 'fight') {
    return Math.round(Math.min(shipRange, fightRange + speedRatio * 160));
  }
  const calmFloor = Math.min(shipRange, 1450);
  const calmCeil = Math.min(shipRange, 3400);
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
export function resolveMinimapObjective(state, sensors = null) {
  // A live Swarm round has no campaign objective to point at: the arena's round readout is the
  // only goal, and a leftover Adventure waypoint is a station the player cannot dock at from here.
  // Explicit Swarm-native objectives (`swarmObjective: true`, e.g. extraction / crate / boss fix)
  // still resolve cleanly on the minimap.
  const waypoint = state && state.nav && state.nav.waypoint;
  if (isSwarmGlass(state) && !(waypoint && waypoint.swarmObjective === true)) return null;
  // A foreign-sector coordinate is not a physical target on this local scope.
  if (objectiveIsOffSector(state, waypoint)) return null;
  let waypointPos = resolveWaypointPresentationPosition(state, waypoint);
  if (sensors && waypoint) {
    const entity = waypoint.stable ? resolveEntitySelection(state, waypoint.stable)
      : resolveWaypointPresentationEntity(state, waypoint);
    if ((entity?.type === 'ship' || entity?.type === 'drone') && !sensors.sees(entity)) {
      waypointPos = waypoint.pos;
    }
  }
  let cueOwner = waypoint;
  if (!waypointPos) {
    const gateFix = resolveObjectiveGatePresentation(state);
    if (gateFix) {
      cueOwner = { label: gateFix.label, kind: 'gate-fallback' };
      waypointPos = gateFix.pos;
    }
  }
  return cueOwner ? { cueOwner, waypointPos, label: waypointLabel(cueOwner, !!waypointPos) } : null;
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
export function createFlightMinimap(ctx, onObjectiveRange = null) {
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

  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const minimap = createChartMinimap(document, dpr, () => draw(true));
  if (!minimap) return { el: wrap, draw() {}, invalidate() {}, destroy() {}, getStats() { return null; } };
  dial.append(minimap.plate, minimap.canvas);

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
  chartKey.textContent = BINDINGS.localmap.label;
  chartButton.append(chartKey, document.createTextNode(' · Chart'));
  chartButton.setAttribute('aria-label', `Open sector chart (${BINDINGS.localmap.label})`);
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
  const onRangeClick = () => setSurvey(!survey);
  rangeButton.addEventListener('click', onRangeClick);
  footer.append(chartButton, rangeButton);
  wrap.appendChild(footer);

  let survey = false;
  let footerHidden = false;

  function syncFooter() {
    // A Swarm run reads its arena from the round readout; the chart keys belong to Adventure.
    const hidden = isSwarmGlass(state);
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

  let contactList = [];
  let asteroidList = [];
  let contactsDirty = true;
  let cachedEntityList = null;
  let cachedLength = -1;
  let cachedPlayerId = null;
  let mergedAsteroids = null;
  let cachedFieldVersion = -1;
  let cachedLiveAsteroids = null;
  let cachedLiveLen = -1;
  const asteroidQueryScratch = [];
  const census = createMinimapCensus();
  const staticHazardScratch = [];
  // One stance verdict per contact per paint: the census and the painter's colour and stance reads
  // ask for the same entities. The memo is cleared each paint, so stance stays live.
  const stanceMemo = new Map();
  let stancePlayerTeam = null;
  function hostileOf(entity) {
    let verdict = stanceMemo.get(entity);
    if (verdict === undefined) {
      verdict = isHostileToPlayer(entity, stancePlayerTeam, state);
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
    displayRange = null;
    lastRangeStepSimS = null;
    minimap.resetSector();
    if (survey) setSurvey(false);
    markContactsDirty();
  }

  if (bus && typeof bus.on === 'function') {
    for (const [event, handler] of [
      // Contact bookkeeping is aggregate: the dirty flag re-scans the live map, so the coalesced
      // batch covers a materialization burst in one dispatch.
      ['entity:spawnedBatch', markContactsDirty],
      ['entity:destroyed', markContactsDirty],
      ['game:started', markContactsDirty],
      ['save:loaded', markContactsDirty],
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
    if (!entityIndexMarked(index)) return null;
    if (!Array.isArray(index.radarContacts) || !Array.isArray(index.radarAsteroids)) return null;
    return index;
  }

  function refreshContacts(player) {
    const list = state.entityList;
    if (!Array.isArray(list)) return;
    if (!contactsDirty && cachedEntityList === list && cachedLength === list.length
      && cachedPlayerId === state.playerId) return;
    contactList = [];
    asteroidList = [];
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

  function contactsFor(player) {
    const index = indexedContacts();
    if (index) return index.radarContacts;
    refreshContacts(player);
    return contactList;
  }

  function asteroidsFor(player) {
    const index = indexedContacts();
    const live = index ? index.radarAsteroids : (refreshContacts(player), asteroidList);
    const field = state.world && state.world.asteroidField;
    const rocks = field && Array.isArray(field.rocks) ? field.rocks : null;
    if (!rocks || rocks.length === 0) return live;
    if (mergedAsteroids && cachedFieldVersion === field.version
      && cachedLiveAsteroids === live && cachedLiveLen === live.length) return mergedAsteroids;
    mergedAsteroids = live.slice();
    for (let i = 0; i < rocks.length; i++) {
      const rec = rocks[i];
      if (!rec || rec.alive === false || rec.liveEntityId != null) continue;
      mergedAsteroids.push(rec);
    }
    cachedFieldVersion = field.version;
    cachedLiveAsteroids = live;
    cachedLiveLen = live.length;
    return mergedAsteroids;
  }

  function nearbyAsteroidCandidates(playerX, playerZ, range, asteroidCount) {
    const hash = state.spatialHash;
    if (!hash || typeof hash.queryRadius !== 'function') return null;
    if (!hash.diagnostics || !(hash.diagnostics.activeBuckets > 0)) return null;
    if (asteroidCount < ASTEROID_SPATIAL_MIN) return null;
    const queryRadius = range + ASTEROID_QUERY_RADIUS_PAD;
    const cell = Math.max(1, hash.cell || 64);
    const x0 = Math.floor((playerX - queryRadius) / cell);
    const x1 = Math.floor((playerX + queryRadius) / cell);
    const z0 = Math.floor((playerZ - queryRadius) / cell);
    const z1 = Math.floor((playerZ + queryRadius) / cell);
    const rectangularVisits = (x1 - x0 + 1) * (z1 - z0 + 1);
    const activeBuckets = hash.diagnostics.activeBuckets
      || (hash._activeBuckets && hash._activeBuckets.length)
      || 0;
    const estimatedVisits = rectangularVisits > activeBuckets * 3 ? activeBuckets : rectangularVisits;
    if (estimatedVisits > asteroidCount * ASTEROID_QUERY_VISIT_RATIO_LIMIT) return null;
    asteroidQueryScratch.length = 0;
    hash.queryRadius(playerX, playerZ, queryRadius, asteroidQueryScratch, { countDiagnostics: false });
    return asteroidQueryScratch;
  }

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
    stanceMemo.clear();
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
    if (!force && quietTick % 2 === 1) return;

    const player = livePlayer();
    if (!player || !player.pos) {
      clearHostileCourse();
      updateObjectiveKey(null, null);
      onObjectiveRange?.(null, '');
      return;
    }
    const playerX = player.pos.x;
    const playerZ = player.pos.z;
    const targetId = state.player && state.player.targetId;
    stancePlayerTeam = player.team;
    colorblindMode = (state.settings && state.settings.accessibility && state.settings.accessibility.colorblindMode) || 'none';

    // The breathing range eases toward its target (fight, speed, survey) on game time.
    const gunRange = gunRangeForEntity(player);
    const targetRange = resolveMinimapTargetRange(state, {
      attention: resolveHudAttention(state, { lastPlayerHullHitAt }),
      expanded: survey,
      speed: player.vel ? Math.hypot(player.vel.x || 0, player.vel.z || 0) : 0,
      maxSpeed: Number(player.maxSpeed) || 180,
      gunRange,
    });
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
    const contacts = contactsFor(player);
    const reuseCensus = lastCensusSimS != null && simS >= lastCensusSimS && simS - lastCensusSimS < CENSUS_REUSE_S
      && lastCensusTarget === targetId && lastCensusBucket === censusBucket;
    if (!reuseCensus) {
      lastCensusSimS = simS;
      lastCensusTarget = targetId;
      lastCensusBucket = censusBucket;
      censusMinimapContacts(census, {
        contacts, player, state, range: censusRange, targetId, hostileOf, veil: nebulaVeilActive(state),
      });
    }

    const objective = resolveMinimapObjective(state, chartContactRead(state, player));
    const blind = radarBoardBlind(state, player);
    const isSwarm = isSwarmGlass(state);
    const sectorId = String((state.world && state.world.currentSectorId) || '');

    // Rocks (cover monoliths and throwable boulders).
    const asteroidFallback = asteroidsFor(player);
    const rocks = nearbyAsteroidCandidates(playerX, playerZ, censusRange, asteroidFallback.length) || asteroidFallback;
    const field = state.world && state.world.asteroidField;
    const asteroidVersion = (field && Number.isFinite(field.version) ? field.version : 0)
      ^ ((state.entityIndex && state.entityIndex.version) || 0);

    // Static sector hazards and the Ceres furnace intake.
    staticHazardScratch.length = 0;
    const sectorHazards = state.world && state.world.activeSector && state.world.activeSector.hazards;
    if (Array.isArray(sectorHazards)) {
      for (let i = 0; i < sectorHazards.length; i += 1) staticHazardScratch.push(sectorHazards[i]);
    }
    if (sectorId === FURNACE_INTAKE.sectorId) {
      staticHazardScratch.push({ type: 'furnace', center: FURNACE_INTAKE.mouth, radius: FURNACE_INTAKE.mouthRadius });
    }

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

    // The fly-to-berth autopilot (E): the scope draws its approach lane to the station.
    let berthTarget = null;
    const ap = state.nav && state.nav.autopilot;
    if (ap && ap.active && ap.targetEntityId != null && state.ui?.berthAutopilotStationId === ap.targetEntityId) {
      const st = state.entities && typeof state.entities.get === 'function' ? state.entities.get(ap.targetEntityId) : null;
      if (st && st.pos && Number.isFinite(st.pos.x) && Number.isFinite(st.pos.z)) berthTarget = st.pos;
    }
    const castLive = !!castAnnounce && Number.isFinite(state.simTime) && state.simTime - castAnnounce.atS < 6;

    // The scope draws as sharp as the HUD is drawn large (a pure settings read; rebuilds only on a change).
    minimap.setDisplayScale(flightHudSize(state.settings, window.innerWidth, window.innerHeight,
      document.documentElement?.getAttribute?.('data-sf-mobile-flight') === '1'));
    const { namedPort, market, wreck, visibleHostiles, edgeBearing, objectiveRange } = minimap.paint({
      player,
      state,
      range,
      gunRange,
      lineReach: lineReachForEntity(state, player),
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
      staticHazards: staticHazardScratch,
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
    onObjectiveRange?.(objective?.cueOwner, objectiveRange);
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
