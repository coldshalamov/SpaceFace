// FX-16: the flight minimap's unchanged ticks reuse cached label sprites and composed chart
// ground, while scrolling, zoom, focus and ground changes still refresh what moved.
//
// Driven through the live createFlightMinimap draw on a real game state and bus, with recording
// canvases that count text work and expose the label sprite blits.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { world as worldSystem } from '../src/systems/world.js';
import { createFlightMinimap } from '../src/ui/chart/chartMinimap.js';
import { ChartView } from '../src/ui/chart/chartView.js';
import { formatDistance } from '../src/ui/units.js';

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
// sprite, the changing distance is one cached glyph sprite per non-space character.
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
    if (source && source.width === GROUND_CACHE_W && source.height === GROUND_CACHE_H) {
      return { x: call[2], y: call[3] };
    }
  }
  return null;
}

test('a steady minimap tick reuses cached name sprites and composed chart bands; distance stays live', () => {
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
    assert.ok(bandBakeCalls > 0, 'the first paint draws its chart bands');
    assert.ok(stats.chartBandRefreshes >= 1, 'the first paint refreshes the chart bands');
    assert.ok(stats.labelLayouts >= 1, 'the first paint lays out its steady label');
    assert.ok(stats.captionWordLayouts >= 1, 'the first paint computes its caption words');
    const firstBlits = labelBlits(screen);
    const nameAt = firstBlits.findIndex((b) => b.text === 'Raider');
    assert.ok(nameAt >= 0, 'the hostile is captioned by name');
    const firstDistance = formatDistance(Math.hypot(hostile.pos.x - run.player.pos.x, hostile.pos.z - run.player.pos.z));
    const firstTail = firstBlits.slice(nameAt + 1);
    assert.equal(firstTail.map((b) => b.text).join(''), [...`· ${firstDistance}`].filter((c) => c !== ' ').join(''),
      'the changing distance follows the name as live glyph blits');
    assert.ok(firstTail.every((b) => b.x > firstBlits[nameAt].x), 'the distance stays left-aligned after the name');
    assert.ok(firstTail.every((b) => b.y === firstBlits[nameAt].y), 'the distance keeps the name mid-line alignment');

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

    // The contact moves: the steady name sprite is reused, the distance updates live.
    dom.clearLogs();
    hostile.pos.x = run.player.pos.x + 420;
    run.state.simTime += 0.25;
    minimap.draw(true);
    stats = minimap.getStats();
    assert.equal(stats.labelLayouts, before.labelLayouts, 'a moving contact does not re-lay out its steady name');
    assert.equal(stats.captionWordLayouts, before.captionWordLayouts, 'a moving contact does not recompute its caption words');
    const movedBlits = labelBlits(screen);
    const movedAt = movedBlits.findIndex((b) => b.text === 'Raider');
    assert.ok(movedAt >= 0, 'the steady name still blits from its cached sprite');
    const movedDistance = formatDistance(Math.hypot(hostile.pos.x - run.player.pos.x, hostile.pos.z - run.player.pos.z));
    assert.notEqual(movedDistance, firstDistance);
    const movedTail = movedBlits.slice(movedAt + 1);
    assert.equal(movedTail.map((b) => b.text).join(''), [...`· ${movedDistance}`].filter((c) => c !== ' ').join(''),
      'the new distance is drawn live after the cached name');
    assert.ok(movedTail.every((b) => b.x > movedBlits[movedAt].x), 'the updated distance stays aligned after the name');
    assert.ok(movedTail.every((b) => b.y === movedBlits[movedAt].y), 'the updated distance keeps the same vertical alignment');
    const newGlyphs = rasterisedTexts(dom.canvases);
    assert.ok(!newGlyphs.includes('Raider'), 'the unchanged steady name sprite is not rasterised again');
    assert.ok(newGlyphs.includes('4') && newGlyphs.includes('2'), 'only the new distance glyphs are rasterised');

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

    // Ground change: a moved rock bumps the model revision and refreshes the bands.
    const bandBeforeGround = minimap.getStats().chartBandRefreshes;
    rock.pos.x += 300;
    run.state.simTime += 1.6;
    minimap.draw(true);
    assert.ok(minimap.getStats().chartBandRefreshes > bandBeforeGround, 'changed ground contents refresh the chart bands');

    minimap.destroy();
  } finally {
    ChartView.prototype._drawBandBaked = baked;
    dom.restore();
  }
});
