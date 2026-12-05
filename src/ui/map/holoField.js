// src/ui/map/holoField.js — the ship's map console: a hologram of what is really out there.
//
// One painter for both maps. The minimap (flightMinimap.js) has always drawn the real bodies around
// the ship — every station and wall traced from its collision proxy, the trade hub's deck plan, the
// rocks as their own polygons — in one ice-blue light. The chart now draws the same hologram, so
// opening the map is looking down at the console's table: the shapes of the things around you out to
// HOLO_RANGE_WU, and past that only the chart's marks and dots, the fog of what you cannot see.
//
// The chart opens with a sweep: the hologram builds outward from the ship over HOLO_SWEEP_MS. The
// work behind it (resolving each body's proxy into world primitives) is time-sliced nearest-first a
// couple of milliseconds a frame, so a busy sector never lands its whole cost on one frame, and the
// sweep front stays ahead of nothing it has not resolved.
//
// Pure canvas: no DOM, no sim writes. Positions are GLOBAL; each caller passes its own projector.

import { resolveCollisionProxyManifest, proxyWorldPrimitives } from '../../data/collisionProxyManifests.js';
import { drawTradeHubPlan, tradeHubPlan } from './harborPlan.js';

const TAU = Math.PI * 2;

// ---- the shared hologram ink (the minimap's, unchanged) -------------------------------------------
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

// ---- the chart's console --------------------------------------------------------------------------

/** How far round the ship the console shows real shapes (WU). Past it: the chart's marks only. */
export const HOLO_RANGE_WU = 5200;
/** How long the hologram takes to sweep out to its range when the chart opens (ms). */
export const HOLO_SWEEP_MS = 900;
/** Proxy work per frame while the sweep resolves (ms). */
const HOLO_PREP_BUDGET_MS = 2.5;
/** A body smaller than this on screen is a speck: the chart's own mark says it better. */
const HOLO_MIN_PX = 5;

const HOLO_BODY_TYPES = new Set(['station', 'asteroid', 'wreck', 'gate', 'structure', 'prop', 'derelict']);
/** Bodies that never move under their own physics: drawn once into the settled layer. */
const HOLO_FIXED_TYPES = new Set(['station', 'gate', 'structure']);

function nowMsDefault() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

/**
 * The console's hologram for one open chart. `begin` takes the bodies round the ship nearest-first,
 * `prepare` resolves their shapes a slice at a time, `paint` draws what the sweep has reached.
 *
 * Once the sweep has settled, the bodies are drawn once into an offscreen layer a little larger
 * than the chart and that layer is what each frame shows — a pan slides it, a zoom glide scales it,
 * and it is redrawn only when the view settles somewhere new or a body moves. The live path (every
 * body, every frame) runs only for the second the sweep is running out.
 */
export function createHoloField() {
  const resolved = new WeakMap();
  let queue = [];
  let next = 0;
  let sweepStart = -Infinity;
  let center = null;
  let sectorKey = '';
  let rangeWU = HOLO_RANGE_WU;
  let gathered = 0;
  let sweepSpanWU = Infinity;
  const layer = {
    canvas: null, key: '', s: NaN, refX: 0, refZ: 0, cx: 0, cy: 0, baseX: 0, baseY: 0, w: 0, h: 0,
    at: -Infinity, marks: null, lastScale: NaN, scaleSince: -Infinity, builds: 0, pending: false,
  };

  function resolve(item) {
    const entity = item.entity;
    const pos = entity.pos;
    if (item.record) {
      // A dormant field rock: a plain rock, no hull outline to read.
      item.shape = { x: pos.x, z: pos.z, rot: 0, primitives: [], plan: null, outer: Number(entity.radius) || 12 };
      return;
    }
    const saved = resolved.get(entity);
    if (saved && saved.x === pos.x && saved.z === pos.z && saved.rot === entity.rot) {
      item.shape = saved;
      return;
    }
    let manifest = null;
    try { manifest = resolveCollisionProxyManifest(entity); } catch (_) { manifest = null; }
    let primitives = [];
    if (manifest) {
      try { primitives = proxyWorldPrimitives(entity, manifest) || []; } catch (_) { primitives = []; }
    }
    let plan = null;
    if (entity.type === 'station' && !entity.data?.roomOwner) {
      try { plan = tradeHubPlan(entity); } catch (_) { plan = null; }
    }
    let outer = Number(entity.radius) || 0;
    for (const p of primitives) {
      const reach = p.r ?? Math.hypot(p.hx || 0, p.hz || 0);
      // A circle or box has one centre; a capsule two ends.
      for (const [qx, qz] of [[p.x, p.z], [p.ax, p.az], [p.bx, p.bz]]) {
        if (!Number.isFinite(qx) || !Number.isFinite(qz)) continue;
        outer = Math.max(outer, Math.hypot(qx - pos.x, qz - pos.z) + (Number(reach) || 0));
      }
    }
    const shape = { x: pos.x, z: pos.z, rot: entity.rot, primitives, plan, outer };
    resolved.set(entity, shape);
    item.shape = shape;
  }

  /**
   * Draw the resolved bodies. `reachWU` culls by distance from the sweep's centre while it runs
   * (Infinity once settled: the caller's disc clip is the edge then); `box` is the drawable area.
   */
  function drawBodies(g, project, scale, reachWU, box, rockMinPx, which = 'all') {
    // Pass 1: rocks, one path for all of them.
    g.fillStyle = COLOR_ROCK_MONOLITH_FILL;
    g.strokeStyle = COLOR_ROCK_MONOLITH_STROKE;
    g.lineWidth = 1;
    g.beginPath();
    let rocks = 0;
    for (let i = 0; i < next; i += 1) {
      const item = queue[i];
      if (which !== 'all' && (which === 'live') !== item.live) continue;
      const entity = item.entity;
      if (!item.rock || entity.alive === false || (item.shape && item.shape.primitives.length)) continue;
      if (item.dist > reachWU + (Number(entity.radius) || 0)) continue;
      const rawPx = (Number(entity.radius) || 10) * scale;
      if (rawPx < rockMinPx) continue;
      const at = project(entity.pos.x, entity.pos.z);
      if (at.x < box.left || at.x > box.right || at.y < box.top || at.y > box.bottom) continue;
      const r = Math.max(1.6, rawPx);
      drawDeterministicRockPolygon(g, at.x, at.y, r, entity.id ?? i, r > 10 ? 8 : 6);
      rocks += 1;
    }
    if (rocks) { g.fill(); g.stroke(); }
    // Pass 2: stations, walls, wrecks — their proxies, and a trade hub's deck plan.
    for (let i = 0; i < next; i += 1) {
      const item = queue[i];
      if (which !== 'all' && (which === 'live') !== item.live) continue;
      const shape = item.shape;
      if (!shape) continue;
      if (item.dist - shape.outer > reachWU) continue;
      const entity = item.entity;
      if (entity.alive === false) continue;
      if (item.rock && !shape.primitives.length) continue;
      const at = project(entity.pos.x, entity.pos.z);
      const outerPx = shape.outer * scale;
      if (at.x + outerPx < box.left || at.x - outerPx > box.right || at.y + outerPx < box.top || at.y - outerPx > box.bottom) continue;
      if (outerPx < HOLO_MIN_PX) continue;
      if (entity.data?.foundryPlate || entity.data?.roomKind === 'plate' || entity.data?.roomKind === 'shutter') {
        drawArenaPlate(g, entity, at, scale, 0);
        continue;
      }
      // A body that has drifted since its shape was read is drawn where it is now.
      const dx = entity.pos.x - shape.x;
      const dz = entity.pos.z - shape.z;
      const placed = dx || dz ? (x, z) => project(x + dx, z + dz) : project;
      if (shape.plan) {
        const planAt = placed(shape.plan.center.x, shape.plan.center.z);
        drawTradeHubPlan(g, shape.plan, planAt, scale, 0);
      }
      if (shape.primitives.length) {
        traceFootprint(g, shape.primitives, placed, scale, 0);
      } else {
        g.fillStyle = COLOR_WALL_FILL;
        g.strokeStyle = COLOR_WALL_STROKE;
        g.lineWidth = 1.25;
        g.beginPath(); g.arc(at.x, at.y, Math.max(3, (Number(entity.radius) || 12) * scale), 0, TAU);
        g.fill(); g.stroke();
      }
    }
  }

  /** True when a body baked into the layer has moved since it was drawn (moving bodies are live). */
  function movedSinceLayer() {
    const marks = layer.marks;
    if (!marks || marks.length !== next * 2) return true;
    for (let i = 0; i < next; i += 1) {
      if (queue[i].live) continue;
      const pos = queue[i].entity.pos;
      if (Math.abs(pos.x - marks[i * 2]) > 0.5 || Math.abs(pos.z - marks[i * 2 + 1]) > 0.5) return true;
    }
    return false;
  }

  function makeCanvas(doc) {
    if (doc && typeof doc.createElement === 'function') return doc.createElement('canvas');
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(1, 1);
    return null;
  }

  return {
    /**
     * Start the sweep from `origin` (GLOBAL): gather every body in range, nearest first.
     * `rangeWU` sets how far the console reaches; `keepSweep` re-gathers round a moved ship
     * without running the sweep out again (shapes already resolved come back from the cache).
     */
    begin(state, origin, nowMs = nowMsDefault(), { rangeWU: range = HOLO_RANGE_WU, keepSweep = false } = {}) {
      queue = [];
      next = 0;
      gathered += 1;
      if (!keepSweep) sweepStart = nowMs;
      rangeWU = Number(range) > 0 ? Number(range) : HOLO_RANGE_WU;
      center = origin && Number.isFinite(origin.x) && Number.isFinite(origin.z) ? { x: origin.x, z: origin.z } : null;
      sectorKey = String(state?.world?.currentSectorId || '');
      if (!center) return;
      const list = Array.isArray(state?.entityList) ? state.entityList : [];
      // Wider than the range: the ship flies a little way (see _holoSync) before the next gather.
      const reach = rangeWU * 1.2 + 400;
      for (const entity of list) {
        if (!entity || !entity.pos || entity.alive === false || !HOLO_BODY_TYPES.has(entity.type)) continue;
        const d = Math.hypot(entity.pos.x - center.x, entity.pos.z - center.z);
        if (d > reach) continue;
        // Stations, gates and walls hold still and are baked into the settled layer; rocks, wrecks
        // and props can be thrown about, so they are drawn live over it each frame.
        queue.push({ entity, dist: d, shape: null, rock: entity.type === 'asteroid', live: !HOLO_FIXED_TYPES.has(entity.type), record: false });
      }
      // The sector's dormant field rocks (records, not entities, until something wakes them): the
      // radar and the chart's rock layer read them the same way.
      const field = state?.world?.asteroidField;
      if (field && Array.isArray(field.rocks)) {
        for (const rec of field.rocks) {
          if (!rec || rec.alive === false || rec.liveEntityId != null || !rec.pos) continue;
          const home = rec.homeSectorId || (rec.data && rec.data.homeSectorId);
          if (home && sectorKey && home !== sectorKey) continue;
          const d = Math.hypot(rec.pos.x - center.x, rec.pos.z - center.z);
          if (d > reach) continue;
          queue.push({ entity: rec, dist: d, shape: null, rock: true, live: false, record: true });
        }
      }
      queue.sort((a, b) => a.dist - b.dist);
    },

    /** The sector the sweep was taken in (a jump needs a fresh one). */
    sectorKey() { return sectorKey; },

    /** Resolve the next bodies' shapes within the frame's budget; true while any remain. */
    prepare(budgetMs = HOLO_PREP_BUDGET_MS) {
      const t0 = nowMsDefault();
      while (next < queue.length) {
        resolve(queue[next]);
        next += 1;
        if (nowMsDefault() - t0 >= budgetMs) break;
      }
      return next < queue.length;
    },

    /** True while the sweep is still running out or bodies are still being resolved. */
    busy(nowMs = nowMsDefault(), reduced = false) {
      if (next < queue.length) return true;
      // A layer shown scaled mid-zoom wants one more frame to be redrawn sharp at the new scale.
      if (layer.pending) return true;
      return !reduced && nowMs - sweepStart < HOLO_SWEEP_MS + 260;
    },

    /** How far the console reaches round the ship (WU). */
    range() { return rangeWU; },

    /** Where the sweep was taken from (GLOBAL), or null before the first `begin`. */
    center() { return center; },

    /** How far the sweep has run out so far (WU): the full range once it has settled. */
    reachWU(nowMs = nowMsDefault(), reduced = false) {
      if (!center) return 0;
      const t = reduced ? 1 : Math.max(0, Math.min(1, (nowMs - sweepStart) / HOLO_SWEEP_MS));
      return t >= 1 ? rangeWU : Math.min(rangeWU, sweepSpanWU) * (1 - Math.pow(1 - t, 3));
    },

    /** The ring a station's name must keep outside of, in WU (its traced outer edge). */
    outerRadius(entity) {
      const shape = entity ? resolved.get(entity) : null;
      return shape ? shape.outer : 0;
    },

    /** How many times the settled layer has been drawn (a check that pans reuse it). */
    layerBuilds() { return layer.builds; },

    /**
     * Paint the hologram. `view` is the chart's linear projection — screen point (`cx`, `cy`) shows
     * GLOBAL (`refX`, `refZ`), `scale` px per WU, `axis` the chart's mirror (±1). `ship` is the
     * ship's GLOBAL position, `clip` the chart's clear field. `ring` draws the console's dashed edge
     * (off where the chart already rings its sensor range); `rockMinPx` drops rocks smaller than that
     * on screen (the sector view's specks); `doc` makes the cached layer's canvas.
     */
    paint(g, { view, ship, nowMs = nowMsDefault(), reduced = false, clip = null, ring = true, rockMinPx = 0, dpr = 1, doc = null } = {}) {
      if (!g || !center || !view || !(view.scale > 0) || !ship) return;
      const axis = view.axis === 1 ? 1 : -1;
      const scale = view.scale;
      const project = (x, z) => ({ x: view.cx + axis * (x - view.refX) * scale, y: view.cy + axis * (z - view.refZ) * scale });
      const shipAt = project(ship.x, ship.z);
      const t = reduced ? 1 : Math.max(0, Math.min(1, (nowMs - sweepStart) / HOLO_SWEEP_MS));
      const ease = 1 - Math.pow(1 - t, 3);
      const rangePx = rangeWU * scale;
      // The sweep runs across what is on screen (out to the farthest corner of the chart, or the range
      // if that is nearer), so at any zoom it is seen crossing the chart rather than gone in a blink.
      let spanPx = rangePx;
      if (clip) {
        const fx = Math.max(Math.abs(clip.x - shipAt.x), Math.abs(clip.x + clip.width - shipAt.x));
        const fy = Math.max(Math.abs(clip.y - shipAt.y), Math.abs(clip.y + clip.height - shipAt.y));
        spanPx = Math.min(rangePx, Math.hypot(fx, fy));
      }
      sweepSpanWU = spanPx / scale;
      const reachPx = t >= 1 ? rangePx : spanPx * ease;
      const reachWU = reachPx / scale;
      const settled = t >= 1 && next >= queue.length;
      // Allocate the settled layer's canvas while the sweep runs, so the frame it settles on only
      // draws into it (a fresh full-chart canvas is the costly part of its first build).
      if (!settled && clip && !layer.canvas) {
        const c = makeCanvas(doc);
        if (c) {
          c.width = Math.max(1, Math.round((clip.width + 320) * dpr));
          c.height = Math.max(1, Math.round((clip.height + 320) * dpr));
          if (typeof c.getContext === 'function') c.getContext('2d');
          layer.canvas = c;
        }
      }
      g.save();
      if (clip) { g.beginPath(); g.rect(clip.x, clip.y, clip.width, clip.height); g.clip(); }
      if (settled && clip && clip.width > 0 && clip.height > 0) {
        // The settled console: what holds still is one cached layer, slid and scaled until the view
        // settles anew; what moves is drawn live over it; the range disc is clipped as it is shown,
        // so a flying ship never forces a redraw.
        const pad = 160;
        const L = layer;
        const lw = clip.width + pad * 2;
        const lh = clip.height + pad * 2;
        const key = `${sectorKey}|${gathered}|${Math.round(lw)}|${Math.round(lh)}|${dpr}|${rockMinPx}|${rangeWU}`;
        const ratio = scale / L.s;
        // The view has settled when its scale has held for a beat: a zoom glide can repeat a scale
        // for a frame or two, and redrawing on each of those would redraw all the way through it.
        if (scale !== L.lastScale) { L.lastScale = scale; L.scaleSince = nowMs; }
        const steady = nowMs - L.scaleSince >= 90;
        const anchorX = view.cx + axis * (L.refX - view.refX) * scale;
        const anchorY = view.cy + axis * (L.refZ - view.refZ) * scale;
        let drawX = anchorX - (L.cx - L.baseX) * ratio;
        let drawY = anchorY - (L.cy - L.baseY) * ratio;
        const covers = drawX <= clip.x && drawY <= clip.y
          && drawX + L.w * ratio >= clip.x + clip.width && drawY + L.h * ratio >= clip.y + clip.height;
        const rescaled = !(Math.abs(ratio - 1) < 0.004);
        // Mid-glide (the scale still moving) the old layer is stretched, even if an edge shows
        // short for a few frames; it is redrawn once the scale holds. A pan redraws past the pad.
        const stale = !L.canvas || key !== L.key
          || (steady ? (rescaled || !covers) : !(ratio > 0.5 && ratio < 2))
          || (nowMs - L.at > 250 && movedSinceLayer());
        if (stale) {
          const c = L.canvas || (L.canvas = makeCanvas(doc));
          const lg = c && c.getContext ? c.getContext('2d') : null;
          if (lg) {
            const pw = Math.max(1, Math.round(lw * dpr));
            const ph = Math.max(1, Math.round(lh * dpr));
            if (c.width !== pw) c.width = pw;
            if (c.height !== ph) c.height = ph;
            lg.setTransform(1, 0, 0, 1, 0, 0);
            lg.clearRect(0, 0, pw, ph);
            lg.setTransform(dpr, 0, 0, dpr, 0, 0);
            const baseX = clip.x - pad;
            const baseY = clip.y - pad;
            const local = (x, z) => { const q = project(x, z); q.x -= baseX; q.y -= baseY; return q; };
            drawBodies(lg, local, scale, Infinity, { left: -40, right: lw + 40, top: -40, bottom: lh + 40 }, rockMinPx, 'fixed');
            const marks = L.marks && L.marks.length === next * 2 ? L.marks : new Float64Array(next * 2);
            for (let i = 0; i < next; i += 1) {
              marks[i * 2] = queue[i].entity.pos.x;
              marks[i * 2 + 1] = queue[i].entity.pos.z;
            }
            Object.assign(L, {
              key, s: scale, refX: view.refX, refZ: view.refZ, cx: view.cx, cy: view.cy, baseX, baseY, w: lw, h: lh,
              at: nowMs, marks, builds: L.builds + 1,
            });
            drawX = baseX;
            drawY = baseY;
          }
        }
        g.save();
        g.beginPath(); g.arc(shipAt.x, shipAt.y, rangePx, 0, TAU); g.clip();
        if (L.canvas && L.key === key) {
          const r = scale / L.s;
          L.pending = !(Math.abs(r - 1) < 0.004)
            || !(drawX <= clip.x && drawY <= clip.y && drawX + L.w * r >= clip.x + clip.width && drawY + L.h * r >= clip.y + clip.height);
          g.drawImage(L.canvas, drawX, drawY, L.w * r, L.h * r);
        }
        drawBodies(g, project, scale, Infinity, {
          left: clip.x - 40, right: clip.x + clip.width + 40, top: clip.y - 40, bottom: clip.y + clip.height + 40,
        }, rockMinPx, 'live');
        g.restore();
      } else if (reachPx > 1) {
        // The sweep running out: what it has reached, drawn live.
        g.save();
        g.beginPath(); g.arc(shipAt.x, shipAt.y, reachPx, 0, TAU); g.clip();
        const box = clip
          ? { left: clip.x - 40, right: clip.x + clip.width + 40, top: clip.y - 40, bottom: clip.y + clip.height + 40 }
          : { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity };
        drawBodies(g, project, scale, reachWU, box, rockMinPx);
        g.restore();
      }
      // The console's edge: where real shapes end and the fog of marks begins.
      if (ring) {
        g.save();
        g.strokeStyle = 'rgba(169, 237, 244, 0.16)';
        g.lineWidth = 1;
        if (typeof g.setLineDash === 'function') g.setLineDash([2, 6]);
        g.beginPath(); g.arc(shipAt.x, shipAt.y, rangePx, 0, TAU); g.stroke();
        g.restore();
      }
      // The sweep front: a band of light running out from the ship as the hologram builds.
      if (t < 1 && reachPx > 2 && typeof g.createRadialGradient === 'function') {
        const fade = 1 - t;
        const inner = Math.max(0, reachPx - 46);
        const band = g.createRadialGradient(shipAt.x, shipAt.y, inner, shipAt.x, shipAt.y, reachPx);
        band.addColorStop(0, 'rgba(169, 237, 244, 0)');
        band.addColorStop(1, `rgba(169, 237, 244, ${(0.18 * fade).toFixed(3)})`);
        g.fillStyle = band;
        g.beginPath();
        g.arc(shipAt.x, shipAt.y, reachPx, 0, TAU);
        g.arc(shipAt.x, shipAt.y, inner, 0, TAU, true);
        g.fill();
        g.strokeStyle = `rgba(196, 244, 252, ${(0.7 * fade).toFixed(3)})`;
        g.lineWidth = 1.4;
        g.beginPath(); g.arc(shipAt.x, shipAt.y, reachPx, 0, TAU); g.stroke();
      }
      g.restore();
    },
  };
}
