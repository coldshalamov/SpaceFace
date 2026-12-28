// FX-16: the flight minimap's unchanged ticks reuse cached label sprites and composed chart
// ground, while scrolling, zoom, focus and ground changes still refresh what moved.
//
// Driven through the live createFlightMinimap draw on a real game state and bus, with recording
// canvases that count text work and expose the label sprite blits.
import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { world as worldSystem } from '../src/systems/world.js';
import {
  COLOR_ROCK_AMMO_FILL,
  COLOR_ROCK_MONOLITH_FILL,
  createFlightMinimap,
} from '../src/ui/chart/chartMinimap.js';
import { ChartView } from '../src/ui/chart/chartView.js';
import { CHART_STYLE, rgbaStr } from '../src/ui/chart/chartStyle.js';

const TEXT_WORK = new Set(['fillText', 'strokeText', 'measureText', 'set:font', 'set:letterSpacing', 'set:fontStretch']);
const GROUND_CACHE_W = 360 + 68;
const GROUND_CACHE_H = 204 + 68;

function canvasContext(canvas) {
  const log = canvas._log;
  const fields = { globalAlpha: 1 };
  return new Proxy(fields, {
    get(target, key) {
      if (key === 'canvas') return canvas;
      if (key === 'log') return log;
      if (key === 'measureText') {
        return (text) => {
          log.push(['measureText', text]);
          const w = String(text).length * 7;
          return { width: w, actualBoundingBoxLeft: 0, actualBoundingBoxRight: w, actualBoundingBoxAscent: 6, actualBoundingBoxDescent: 6 };
        };
      }
      if (key === 'createRadialGradient' || key === 'createLinearGradient') {
        return () => ({ addColorStop() {} });
      }
      if (key === 'getTransform') return () => ({ a: 1, d: 1 });
      if (key === 'fillText') {
        return (...args) => {
          if (canvas._spriteText == null && typeof args[0] === 'string') canvas._spriteText = args[0];
          log.push(['fillText', ...args]);
        };
      }
      if (key in target) return target[key];
      if (typeof key !== 'string') return undefined;
      return (...args) => { log.push([key, ...args]); };
    },
    set(target, key, value) {
      log.push([`set:${String(key)}`, value]);
      target[key] = value;
      return true;
    },
  });
}

class FakeElement {
  constructor(doc, tagName) {
    this.ownerDocument = doc;
    this.tagName = String(tagName).toUpperCase();
    this.nodeType = 1;
    this.children = [];
    this.parentNode = null;
    this.attributes = {};
    this.dataset = {};
    this.listeners = {};
    this.hidden = false;
    this.style = { setProperty(name, value) { this[name] = value; } };
    this.className = '';
    this.rect = { left: 0, top: 0, width: 360, height: 204 };
    this.width = 300;
    this.height = 150;
    this._text = null;
    this._log = [];
    if (this.tagName === 'CANVAS') this._ctx = canvasContext(this);
    const el = this;
    this.classList = {
      add(...names) { const set = new Set(el.className.split(/\s+/).filter(Boolean)); for (const n of names) set.add(n); el.className = [...set].join(' '); },
      remove(...names) { el.className = el.className.split(/\s+/).filter((n) => n && !names.includes(n)).join(' '); },
      contains(name) { return el.className.split(/\s+/).includes(name); },
      toggle(name, force) { const on = force ?? !this.contains(name); if (on) this.add(name); else this.remove(name); return on; },
    };
  }
  get firstChild() { return this._text || this.children[0] || null; }
  get textContent() { return (this._text ? this._text.nodeValue : '') + this.children.map((c) => c.textContent).join(''); }
  set textContent(value) {
    this.children.length = 0;
    this._text = { nodeType: 3, nodeValue: String(value ?? ''), nextSibling: null, get textContent() { return this.nodeValue; } };
  }
  appendChild(child) {
    if (child && child.nodeType === 3) { this._text = child; return child; }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  append(...kids) { for (const kid of kids) this.appendChild(kid); }
  removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) this.children.splice(i, 1); child.parentNode = null; return child; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null; }
  hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name); }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }
  removeEventListener(name, fn) { this.listeners[name] = (this.listeners[name] || []).filter((f) => f !== fn); }
  dispatch(name, event = {}) { for (const fn of [...(this.listeners[name] || [])]) fn({ preventDefault() {}, stopPropagation() {}, target: this, ...event }); }
  click() { this.dispatch('click', { clientX: 0, clientY: 0 }); }
  getBoundingClientRect() { return { ...this.rect, right: this.rect.left + this.rect.width, bottom: this.rect.top + this.rect.height, x: this.rect.left, y: this.rect.top }; }
  getContext() { return this.tagName === 'CANVAS' ? this._ctx : null; }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) {
    const classes = selector.split('.').filter(Boolean);
    const out = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (classes.every((c) => child.classList.contains(c))) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
}

function installDom() {
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    getComputedStyle: globalThis.getComputedStyle,
  };
  const canvases = [];
  const doc = {
    createElement(tag) {
      const el = new FakeElement(doc, tag);
      if (el.tagName === 'CANVAS') canvases.push(el);
      return el;
    },
    createTextNode(text) {
      return { nodeType: 3, nodeValue: String(text), nextSibling: null, get textContent() { return this.nodeValue; } };
    },
  };
  doc.documentElement = new FakeElement(doc, 'html');
  doc.body = new FakeElement(doc, 'body');
  const win = { devicePixelRatio: 1, innerWidth: 1920, innerHeight: 1080 };
  doc.defaultView = win;
  globalThis.document = doc;
  globalThis.window = win;
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '', fontFamily: '', fontSize: '' });
  return {
    doc,
    canvases,
    clearLogs() { for (const canvas of canvases) canvas._log.length = 0; },
    restore() {
      globalThis.document = saved.document;
      globalThis.window = saved.window;
      globalThis.getComputedStyle = saved.getComputedStyle;
    },
  };
}

function bootFlight() {
  const state = createGameState(4242);
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: null };
  core.init(ctx);
  const world = Object.assign(Object.create(worldSystem), {});
  world.init(ctx);
  world.newGame();
  const player = helpers.spawnEntity({ type: 'ship', team: 1, pos: { x: 120, z: -40 }, radius: 4, mass: 12, hull: 100, hullMax: 100 });
  state.playerId = player.id;
  player.isPlayer = true;
  state.mode = 'flight';
  state.simTime = 10;
  state.settings.video = { ...(state.settings.video || {}), motionReduce: true };
  return { state, bus, helpers, player };
}

function textWork(canvas) {
  return canvas._log.filter((call) => TEXT_WORK.has(call[0]));
}

function rasterisedTexts(canvases) {
  const out = [];
  for (const canvas of canvases) {
    for (const call of canvas._log) {
      if (call[0] === 'fillText' && typeof call[1] === 'string') out.push(call[1]);
    }
  }
  return out;
}

// The row-0 blits of text sprites on the minimap canvas, in paint order: the steady name is one
// sprite; radar labels carry no distance, so no per-character changing glyphs follow it.
function labelBlits(screen) {
  const out = [];
  for (const call of screen._log) {
    if (call[0] !== 'drawImage' || call.length !== 10) continue;
    const source = call[1];
    if (!source || typeof source._spriteText !== 'string' || call[3] !== 0) continue;
    out.push({ text: source._spriteText, x: call[6], y: call[7] });
  }
  return out;
}

function groundCacheBlit(screen) {
  for (const call of screen._log) {
    if (call[0] !== 'drawImage' || call.length !== 6) continue;
    const source = call[1];
    // The radar supersamples even a 1x display. The blit destination is in
    // CSS pixels, while the source bitmap is in backing-store pixels.
    if (source && call[4] === GROUND_CACHE_W && call[5] === GROUND_CACHE_H) {
      return { source, x: call[2], y: call[3] };
    }
  }
  return null;
}

// Collect the live rock polygons drawn on the scope canvas (their fillStyle + vertex centroid).
function drawnRockPolygons(screen) {
  const out = [];
  let fillStyle = null;
  let pts = [];
  for (const call of screen._log) {
    const op = call[0];
    if (op === 'set:fillStyle') {
      fillStyle = call[1];
    } else if (op === 'beginPath') {
      pts = [];
    } else if ((op === 'moveTo' || op === 'lineTo') && (fillStyle === COLOR_ROCK_AMMO_FILL || fillStyle === COLOR_ROCK_MONOLITH_FILL)) {
      pts.push({ x: call[1], y: call[2] });
    } else if (op === 'fill' && (fillStyle === COLOR_ROCK_AMMO_FILL || fillStyle === COLOR_ROCK_MONOLITH_FILL) && pts.length > 0) {
      let sx = 0;
      let sy = 0;
      for (const p of pts) { sx += p.x; sy += p.y; }
      out.push({ fillStyle, cx: sx / pts.length, cy: sy / pts.length, vertices: pts.length });
    }
  }
  return out;
}

// Count individual rock polygons baked into chart ground tile canvases (ChartView local band).
const BAKED_ROCK_ORE_FILL = rgbaStr(CHART_STYLE.ore, 0.3);
function bakedGroundRockFills(canvases) {
  let count = 0;
  for (const canvas of canvases) {
    let fillStyle = null;
    for (const call of canvas._log) {
      if (call[0] === 'set:fillStyle') fillStyle = call[1];
      else if (call[0] === 'fill' && fillStyle === BAKED_ROCK_ORE_FILL) count += 1;
    }
  }
  return count;
}

test('a steady minimap tick reuses cached name sprites and composed chart bands; radar labels carry no distance', () => {
  const dom = installDom();
  const baked = ChartView.prototype._drawBandBaked;
  let bandBakeCalls = 0;
  ChartView.prototype._drawBandBaked = function patchedDrawBandBaked(...args) {
    bandBakeCalls += 1;
    return baked.apply(this, args);
  };
  try {
    const run = bootFlight();
    const hostile = run.helpers.spawnEntity({
      type: 'ship', team: 3, pos: { x: run.player.pos.x + 300, z: run.player.pos.z }, radius: 6, mass: 10, hull: 50, hullMax: 50,
      data: { name: 'Raider', ai: { forcePlayerTarget: true } },
    });
    const rock = run.helpers.spawnEntity({
      type: 'asteroid', pos: { x: run.player.pos.x + 220, z: run.player.pos.z + 120 }, radius: 18, mass: 30,
    });
    assert.ok(hostile.alive && rock.alive);
    const minimap = createFlightMinimap({ state: run.state, bus: run.bus });
    const screen = minimap.el.querySelector('.sf-flight-chart');
    assert.ok(screen, 'the live minimap mounts its scope canvas');

    minimap.draw(true);
    let stats = minimap.getStats();
    const backdrop = minimap.el.querySelector('.sf-flight-chart__plate');
    assert.ok(backdrop && !backdrop._log.some(([op]) => op === 'arc' || op === 'fillText'),
      'the map backdrop has no compass dial or cardinal lettering');
    assert.ok(bandBakeCalls > 0, 'the first paint draws its chart bands');
    assert.ok(stats.chartBandRefreshes >= 1, 'the first paint refreshes the chart bands');
    assert.equal(stats.captionWordLayouts, 0, 'no hover, no contact caption work');
    const firstBlits = labelBlits(screen);
    assert.ok(!firstBlits.some((b) => b.text === 'Raider'));

    // Calm keeps the scope's own range counter; a fight drops it (never units in a fight).
    const rangeCounter = (texts) => texts.filter((t) => /^\d+(?:\.\d+)?\s*(?:m|km)$/.test(t));
    assert.ok(rangeCounter(rasterisedTexts(dom.canvases)).length > 0, 'calm paints the radar range counter');
    dom.doc.body.setAttribute('data-hud-attention', 'fight');
    dom.clearLogs();
    run.state.simTime += 0.1;
    minimap.draw(true);
    assert.deepEqual(rangeCounter(rasterisedTexts(dom.canvases)), [], 'a fight paints no metres counter on the radar');
    dom.doc.body.setAttribute('data-hud-attention', 'calm');
    run.state.simTime += 0.1;
    minimap.draw(true);

    // Second tick: same contacts, same zoom, same focus.
    dom.clearLogs();
    bandBakeCalls = 0;
    const before = minimap.getStats();
    run.state.simTime += 0.1;
    minimap.draw(true);
    stats = minimap.getStats();
    assert.equal(bandBakeCalls, 0, 'an unchanged tick draws no baked band');
    assert.equal(stats.chartBandRefreshes, before.chartBandRefreshes, 'an unchanged tick runs no chart band refresh');
    assert.equal(stats.labelLayouts, before.labelLayouts, 'an unchanged tick lays out no steady label');
    assert.equal(stats.captionWordLayouts, before.captionWordLayouts, 'an unchanged tick recomputes no caption words');
    for (const canvas of dom.canvases) {
      assert.deepEqual(textWork(canvas), [], 'an unchanged tick does no text layout or raster work on any canvas');
    }
    const secondBlits = labelBlits(screen);
    assert.deepEqual(secondBlits, firstBlits, 'the same picture is blitted from the cached sprites');

    // The contact moves without adding a second name to the glass.
    dom.clearLogs();
    hostile.pos.x = run.player.pos.x + 420;
    run.state.simTime += 0.25;
    minimap.draw(true);
    stats = minimap.getStats();
    assert.equal(stats.labelLayouts, before.labelLayouts, 'a moving contact does not re-lay out its steady name');
    assert.equal(stats.captionWordLayouts, before.captionWordLayouts, 'a moving contact does not recompute its caption words');
    assert.ok(!labelBlits(screen).some((b) => b.text === 'Raider'));
    const newGlyphs = rasterisedTexts(dom.canvases);
    assert.ok(!newGlyphs.includes('Raider'));
    assert.ok(!newGlyphs.includes('·'), 'no distance separator is rasterised for the radar label');

    // Scrolling inside the focus cell reuses the composed chart image and shifts its blit.
    const beforeScroll = groundCacheBlit(screen);
    assert.ok(beforeScroll, 'the composed chart ground is blitted as one cached image');
    dom.clearLogs();
    const bandBeforeScroll = minimap.getStats().chartBandRefreshes;
    run.player.pos.x += 10;
    run.state.simTime += 0.1;
    minimap.draw(true);
    const afterScroll = groundCacheBlit(screen);
    assert.ok(afterScroll, 'the scrolled tick still blits the composed chart ground');
    assert.equal(afterScroll.source, beforeScroll.source, 'scrolling reuses the same ground bitmap');
    assert.equal(minimap.getStats().chartBandRefreshes, bandBeforeScroll, 'sub-cell scrolling refreshes no band');
    assert.ok(Math.abs(afterScroll.x - beforeScroll.x) > 0.2 && Math.abs(afterScroll.x - beforeScroll.x) < 2,
      'the cached chart image scrolls by the exact focus shift');

    // Crossing a focus cell refreshes the band cache at the new anchor.
    const bandBeforeCell = minimap.getStats().chartBandRefreshes;
    run.player.pos.x += 1500;
    run.state.simTime += 0.1;
    minimap.draw(true);
    assert.ok(minimap.getStats().chartBandRefreshes > bandBeforeCell, 'a focus cell change refreshes the chart bands');

    // Zoom change (tactical -> survey) refreshes the chart bands at the new scale.
    const dial = minimap.el.querySelector('.sf-radar');
    const bandBeforeZoom = minimap.getStats().chartBandRefreshes;
    dial.dispatch('click', { clientX: 4, clientY: 4 });
    assert.ok(minimap.getStats().chartBandRefreshes > bandBeforeZoom, 'a zoom change refreshes the chart bands');

    // New rule: moving a live rock stays on the tactical layer without rebaking chart ground,
    // while a genuine ground change (such as a station addition) bumps the model revision and
    // refreshes the chart bands.
    const bandBeforeRockMove = minimap.getStats().chartBandRefreshes;
    rock.pos.x += 300;
    run.state.simTime += 1.6;
    minimap.draw(true);
    assert.equal(minimap.getStats().chartBandRefreshes, bandBeforeRockMove,
      'moving a live rock stays separate from the cached chart ground even across refresh ticks');

    const bandBeforeGround = minimap.getStats().chartBandRefreshes;
    run.helpers.spawnEntity({
      type: 'station', pos: { x: run.player.pos.x + 260, z: run.player.pos.z - 180 }, radius: 42,
      data: { name: 'Relay Buoy', stationId: 'relay_tick_test' },
    });
    run.state.simTime += 1.6;
    minimap.draw(true);
    assert.ok(minimap.getStats().chartBandRefreshes > bandBeforeGround, 'changed static ground contents refresh the chart bands');

    minimap.destroy();
  } finally {
    ChartView.prototype._drawBandBaked = baked;
    dom.restore();
  }
});

test('font downloads and redundant root writes keep canvas roles, while changing Readable updates them', async () => {
  const dom = installDom();
  const savedObserver = globalThis.MutationObserver;
  try {
    dom.doc.fonts = new EventTarget();
    let changed, reads = 0;
    globalThis.MutationObserver = class {
      constructor(fn) { changed = fn; }
      observe() {}
    };
    globalThis.getComputedStyle = root => {
      reads++;
      return { getPropertyValue: () => root.className === 'sf-dyslexia' ? 'Readable' : 'Standard' };
    };
    const { canvasFont } = await import('../src/ui/canvasFonts.js?minimap-test');
    const countFont = () => canvasFont(700, 12, 'data');
    assert.equal(countFont(), '700 12px Standard');
    dom.doc.fonts.dispatchEvent(new Event('loadingdone'));
    changed();
    assert.equal(countFont(), '700 12px Standard');
    assert.equal(reads, 1);
    dom.doc.documentElement.className = 'sf-dyslexia';
    changed();
    assert.equal(countFont(), '700 12px Readable');
    dom.doc.documentElement.className = '';
    changed();
    assert.equal(countFont(), '700 12px Standard');
    assert.equal(reads, 3);
  } finally {
    globalThis.MutationObserver = savedObserver;
    dom.restore();
  }
});

test('crowded contact numbers never overlap: the nearest attacker seats first and its pip and the loose rock stay uncovered', () => {
  const dom = installDom();
  try {
    const run = bootFlight();
    run.player.data = { ...run.player.data, weapons: [{ range: 500 }] };
    const ship = (dx, dz, ai) => run.helpers.spawnEntity({
      type: 'ship', team: 3, pos: { x: run.player.pos.x + dx, z: run.player.pos.z + dz },
      radius: 4, mass: 10, hull: 50, hullMax: 50, data: ai ? { ai } : {},
    });
    ship(0, 200, { forcePlayerTarget: true });
    ship(0, 200.01);
    ship(0, 200.02);
    for (let row = 0; row < 6; row += 1) {
      for (let col = -5; col <= 5; col += 1) ship(col * 20, 220 + row * 20);
    }
    const rockDx = -200;
    run.helpers.spawnEntity({
      type: 'asteroid', pos: { x: run.player.pos.x + rockDx, z: run.player.pos.z }, radius: 14, mass: 24,
    });

    const minimap = createFlightMinimap({ state: run.state, bus: run.bus });
    const screen = minimap.el.querySelector('.sf-flight-chart');
    const numbers = () => screen._log
      .filter((call) => call[0] === 'drawImage' && call.length === 6 && /^\d+\+?$/.test(call[1]?._spriteText || ''))
      .map((call) => ({ text: call[1]._spriteText, x: call[2], y: call[3], w: call[4], h: call[5] }));
    dom.doc.fonts = { status: 'loading' };
    minimap.draw(true);
    const boxes = numbers();
    const spriteFor = text => screen._log.find(c => c[0] === 'drawImage' && c[1]?._spriteText === text)?.[1];
    const pending = spriteFor('30');
    assert.ok(pending, 'a contact count uses a detached glyph even during font loading');
    const [rock] = drawnRockPolygons(screen);
    assert.ok(rock, 'the loose rock is on the scope');
    assert.ok(boxes.length >= 2, `a crowd still shows its sizes (${boxes.length} numbers)`);
    // The 66-ship block straddles two traffic cells: columns 0..5 (36 ships) and -5..-1 (30 ships).
    assert.deepEqual(boxes.map((b) => b.text).sort(), ['30', '36'], 'both clusters show their exact size');

    // Each sprite carries a clear margin around its digits; only the digits may not touch.
    const ink = (b) => ({ left: b.x + 1.5, right: b.x + b.w - 1.5, top: b.y + 2.5, bottom: b.y + b.h - 2.5 });
    const covers = (b, x, y) => { const r = ink(b); return x > r.left && x < r.right && y > r.top && y < r.bottom; };
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = ink(boxes[i]);
        const b = ink(boxes[j]);
        assert.ok(a.left >= b.right || b.left >= a.right || a.top >= b.bottom || b.top >= a.bottom,
          `numbers ${boxes[i].text} and ${boxes[j].text} overlap`);
      }
    }

    // The rock's drawn mark gives the scope's scale; +X reads left and +Z reads up.
    const scale = (rock.cx - 180) / -rockDx;
    const attacker = { x: 180, y: 102 - 200 * scale };
    const own = boxes.find((b) => Number.parseInt(b.text, 10) >= 3
      && Math.abs(b.y + b.h / 2 - attacker.y) <= 9
      && Math.max(b.x - attacker.x, attacker.x - (b.x + b.w)) <= 14);
    assert.ok(own, 'the nearest attacker keeps the number beside it');
    assert.ok(!boxes.some((b) => covers(b, attacker.x, attacker.y)), 'no number covers the nearest attacker');
    assert.ok(!boxes.some((b) => covers(b, rock.cx, rock.cy)), 'no number covers the loose rock');
    // Each block's pip is its first ship: column 0 and column -5 of the nearest row.
    for (const dx of [0, -100]) {
      const pip = { x: 180 - dx * scale, y: 102 - 220 * scale };
      assert.ok(!boxes.some((b) => covers(b, pip.x, pip.y)), `no number covers the cluster pip at dx ${dx}`);
    }

    dom.clearLogs();
    run.state.simTime += 0.1;
    dom.doc.fonts.status = 'loaded';
    minimap.draw(true);
    assert.deepEqual(numbers(), boxes, 'still contacts keep their numbers in the same seats');
    assert.ok(spriteFor('30') !== pending, 'the final face replaces the temporary count glyph');

    // Three more close right in. Their pip lies inside the clearing around the player's own mark, so
    // the number steps out beside the clearing instead of vanishing or covering the heading.
    for (const step of [0, 0.01, 0.02]) ship(0, 60 + step, { forcePlayerTarget: true });
    dom.clearLogs();
    run.state.simTime += 0.3;
    minimap.draw(true);
    const close = numbers();
    const pipY = 102 - 60 * scale;
    assert.ok(close.some((b) => b.text === '3' && Math.abs(b.y + b.h / 2 - pipY) <= 2
      && (Math.abs(b.x - 195) <= 1 || Math.abs(b.x + b.w - 165) <= 6)), 'an attacker on top of the ship keeps its number');
    assert.ok(!close.some((b) => covers(b, 180, 102)), 'no number covers the player heading');
    minimap.destroy();
  } finally {
    dom.restore();
  }
});

test('a boss and the selected target stay uncovered beside counted clusters, and every cluster keeps its number', () => {
  const dom = installDom();
  try {
    const run = bootFlight();
    run.player.data = { ...run.player.data, weapons: [{ range: 500 }] };
    // Ships are placed by scope pixel. A 500 gun keeps the 760 m layout fixture; the drawn glyphs below
    // prove the scale. +X reads left and +Z reads up.
    const scale = (204 * 0.43) / 760;
    const shipAt = ([px, py], data = {}) => run.helpers.spawnEntity({
      type: 'ship', team: 3, pos: { x: run.player.pos.x - (px - 180) / scale, z: run.player.pos.z - (py - 102) / scale },
      radius: 4, mass: 10, hull: 50, hullMax: 50, data,
    });
    const hunter = () => ({ ai: { forcePlayerTarget: true } });
    const boss = () => ({ ...hunter(), boss: { kind: 'sector' } });

    // Each guarded mark sits up and right of a cluster's pip, where that cluster's number seats first.
    // The nearest attacker opens a cell of three; the boss draws its own mark inside that same cell.
    const attackerPip = [226, 64];
    for (const at of [attackerPip, [227, 63], [228, 62]]) shipAt(at, hunter());
    const bossInCell = [236, 58];
    shipAt(bossInCell, boss());
    // Four traffic ships share a cell with the selected one, which draws its own mark there.
    const trafficPip = [110, 146];
    for (const at of [trafficPip, [112, 148], [108, 150], [112, 144]]) shipAt(at);
    const selectedPip = [121, 140];
    run.state.player.targetId = shipAt(selectedPip).id;
    // A boss that opens its own cell, beside five traffic ships.
    const crowdPip = [108, 66];
    for (const at of [crowdPip, [107, 68], [109, 70], [110, 68], [108, 72]]) shipAt(at);
    const bossHolder = [119, 60];
    shipAt(bossHolder, boss());

    const minimap = createFlightMinimap({ state: run.state, bus: run.bus });
    const screen = minimap.el.querySelector('.sf-flight-chart');
    minimap.draw(true);

    const boxes = screen._log
      .filter((call) => call[0] === 'drawImage' && call.length === 6 && /^\d+\+?$/.test(call[1]?._spriteText || ''))
      .map((call) => ({ text: call[1]._spriteText, x: call[2], y: call[3], w: call[4], h: call[5] }));
    assert.deepEqual(boxes.map((b) => b.text).sort(), ['3', '4', '5'], 'every cluster shows its exact size');

    const ink = (b) => ({ left: b.x + 1.5, right: b.x + b.w - 1.5, top: b.y + 2.5, bottom: b.y + b.h - 2.5 });
    const covers = (b, x, y) => { const r = ink(b); return x > r.left && x < r.right && y > r.top && y < r.bottom; };
    const glyphs = screen._log.filter((call) => call[0] === 'translate');
    for (const [name, [x, y]] of Object.entries({
      attackerPip, bossInCell, trafficPip, selectedPip, crowdPip, bossHolder,
    })) {
      assert.ok(glyphs.some((call) => Math.hypot(call[1] - x, call[2] - y) < 0.1), `${name} draws its own mark`);
      assert.ok(!boxes.some((b) => covers(b, x, y)), `no number covers ${name}`);
    }
    minimap.destroy();
  } finally {
    dom.restore();
  }
});

test('moving and retiring a rock updates its mark from the retained indexed view and keeps the ground cache separate from moving marks', () => {
  const dom = installDom();
  try {
    const run = bootFlight();
    const rock = run.helpers.spawnEntity({
      type: 'asteroid', pos: { x: run.player.pos.x + 180, z: run.player.pos.z + 60 }, radius: 14, mass: 24,
    });
    const hostile = run.helpers.spawnEntity({
      type: 'ship', team: 3, pos: { x: run.player.pos.x - 240, z: run.player.pos.z }, radius: 6, mass: 10, hull: 50, hullMax: 50,
      data: { name: 'Raider', ai: { forcePlayerTarget: true } },
    });
    assert.ok(rock.alive && hostile.alive);

    const grid = buildStepSpatialQuery(run.state);
    const beforeQueries = grid.counts.queries;
    const minimap = createFlightMinimap({ state: run.state, bus: run.bus });
    const screen = minimap.el.querySelector('.sf-flight-chart');
    assert.ok(screen);

    minimap.draw(true);
    const initialRocks = drawnRockPolygons(screen);
    assert.equal(initialRocks.length, 1, 'the live rock draws from the retained indexed view');
    assert.equal(bakedGroundRockFills(dom.canvases), 0,
      'a live movable rock is never baked into the chart ground cache');
    const firstX = initialRocks[0].cx;
    const statsAfterInitial = minimap.getStats();

    // Moving the rock and a hostile ship updates the live rock mark immediately with zero baked
    // ghost in the chart ground and zero rebuilds of the room or chart ground caches.
    dom.clearLogs();
    rock.pos.x += 220;
    rock.vel = { x: 90, z: 0 };
    hostile.pos.x -= 120;
    run.state.simTime += 0.1;
    minimap.draw(true);
    const movedRocks = drawnRockPolygons(screen);
    assert.equal(movedRocks.length, 1, 'the moved rock stays drawn on the live tactical layer');
    assert.ok(Math.abs(movedRocks[0].cx - firstX) > 4, 'the live rock mark follows its moved position immediately');
    assert.equal(bakedGroundRockFills(dom.canvases), 0,
      'moving a live rock never leaves a stale baked rock polygon in the chart ground');
    assert.equal(minimap.getStats().roomRebuilds, statsAfterInitial.roomRebuilds,
      'moving a rock does not rebuild the cached room wall layer');
    assert.equal(minimap.getStats().chartBandRefreshes, statsAfterInitial.chartBandRefreshes,
      'moving marks stay separate from the cached chart ground');

    assert.equal(grid.counts.queries, beforeQueries, 'minimap draws never query the simulation grid');

    // Retiring the rock during a chart update removes its mark immediately without touching the
    // static room wall or ground caches.
    dom.clearLogs();
    const bandsBeforeRetire = minimap.getStats().chartBandRefreshes;
    const roomsBeforeRetire = minimap.getStats().roomRebuilds;
    run.helpers.removeEntity(rock.id);
    run.bus.flush();
    run.state.simTime += 0.1;
    minimap.draw(true);
    assert.equal(drawnRockPolygons(screen).length, 0, 'retiring the rock removes its live mark immediately');
    assert.equal(bakedGroundRockFills(dom.canvases), 0, 'no stale baked rock remains after retirement');
    assert.equal(minimap.getStats().chartBandRefreshes, bandsBeforeRetire,
      'retiring a live rock needs no ground rebake because it was never baked into the ground');
    assert.equal(minimap.getStats().roomRebuilds, roomsBeforeRetire,
      'retiring a rock leaves the static room wall cache untouched');

    // An in-place retired rock (alive flipped false before removal) also disappears immediately.
    const rockB = run.helpers.spawnEntity({
      type: 'asteroid', pos: { x: run.player.pos.x + 140, z: run.player.pos.z - 40 }, radius: 14, mass: 20,
    });
    run.bus.flush();
    dom.clearLogs();
    run.state.simTime += 0.1;
    minimap.draw(true);
    assert.equal(drawnRockPolygons(screen).length, 1, 'a newly spawned rock appears from the indexed view');
    dom.clearLogs();
    rockB.alive = false;
    run.state.simTime += 0.1;
    minimap.draw(true);
    assert.equal(drawnRockPolygons(screen).length, 0, 'an in-place retired rock disappears immediately');

    // The terrain index tracks dormant rocks, but only the live map draws their shapes.
    const dormantRock = {
      id: 'field-rock-1',
      type: 'asteroid',
      fieldResident: true,
      alive: true,
      liveEntityId: null,
      pos: { x: run.player.pos.x - 160, z: run.player.pos.z + 90 },
      radius: 16,
      homeSectorId: run.state.world.currentSectorId,
    };
    run.state.world.asteroidField = { version: 1, rocks: [dormantRock] };
    dom.clearLogs();
    const bandsBeforeDormant = minimap.getStats().chartBandRefreshes;
    run.state.simTime += 0.1;
    minimap.draw(true);
    assert.ok(minimap.getStats().chartBandRefreshes > bandsBeforeDormant,
      'adding a dormant field rock updates the chart ground');
    assert.ok(drawnRockPolygons(screen).length, 'the field rock is shown at its actual position');
    assert.equal(bakedGroundRockFills(dom.canvases), 0, 'no blurred second rock in the tile layer');
    dom.clearLogs();
    const bandsBeforeDormantRetire = minimap.getStats().chartBandRefreshes;
    dormantRock.alive = false;
    run.state.world.asteroidField.version = 2;
    run.state.simTime += 0.1;
    minimap.draw(true);
    assert.ok(minimap.getStats().chartBandRefreshes > bandsBeforeDormantRetire,
      'retiring a dormant field rock refreshes the chart ground immediately');
    assert.equal(drawnRockPolygons(screen).length, 0, 'retired field rocks leave no ghosts');

    // Moving arena shutters beyond index 0 still invalidate the cached room wall layer immediately.
    const staticWall = run.helpers.spawnEntity({
      type: 'station', pos: { x: run.player.pos.x + 90, z: run.player.pos.z + 90 }, radius: 18,
      data: { roomOwner: 'foundry', roomKind: 'wall' },
    });
    const movingShutter = run.helpers.spawnEntity({
      type: 'station', pos: { x: run.player.pos.x + 150, z: run.player.pos.z - 60 }, radius: 22, rot: 0,
      data: { roomOwner: 'foundry', roomKind: 'shutter', foundryPlate: { halfWidth: 24, halfDepth: 6 } },
    });
    assert.ok(staticWall.alive && movingShutter.alive);
    run.bus.flush();
    run.state.simTime += 0.1;
    minimap.draw(true);
    const roomsBeforeShutterMove = minimap.getStats().roomRebuilds;
    movingShutter.pos.x += 45;
    run.state.simTime += 0.05;
    minimap.draw(true);
    assert.equal(minimap.getStats().roomRebuilds, roomsBeforeShutterMove + 1,
      'moving a secondary arena shutter invalidates the room wall cache immediately without waiting 1.5 s');

    minimap.destroy();
  } finally {
    dom.restore();
  }
});
