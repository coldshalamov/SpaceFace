// The flight HUD paints its marker words and its minimap ground from caches (perf:hud-paint-diet).
//
// The live route: threatHalo.js writes its off-screen threat records (hostiles, edge tags,
// missiles), the HUD's one marker canvas (createMarkerCanvas + paintFlightMarkers) paints them every
// frame, and the flight minimap (createChartMinimap().paint) draws the chart ground from its
// ChartWorldModel. These pins drive those producers with recording canvases and count the text and
// tile work.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createThreatHalo } from '../src/ui/threatHalo.js';
import { createMarkerCanvas, paintFlightMarkers } from '../src/ui/markerCanvas.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { world as worldSystem } from '../src/systems/world.js';
import { ChartWorldModel } from '../src/ui/chart/chartWorldModel.js';
import { createChartMinimap } from '../src/ui/chart/chartMinimap.js';

const TEXT_WORK = new Set(['fillText', 'strokeText', 'measureText', 'set:font', 'set:letterSpacing', 'set:fontStretch']);

// A document whose every element is a canvas-like node with its own recording 2D context.
function recordingDocument() {
  const canvases = [];
  const makeContext = (canvas) => {
    const log = [];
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
        if (key === 'createRadialGradient' || key === 'createLinearGradient') return () => ({ addColorStop() {} });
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
  };
  const element = (tag) => {
    const node = {
      tagName: String(tag || 'div').toUpperCase(),
      className: '',
      attributes: {},
      style: {},
      children: [],
      parentNode: null,
      width: 300,
      height: 150,
      setAttribute(k, v) { this.attributes[k] = String(v); },
      removeAttribute(k) { delete this.attributes[k]; },
      getAttribute(k) { return this.attributes[k] ?? null; },
      appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
      append(...nodes) { for (const n of nodes) this.appendChild(n); },
      removeChild(child) {
        const i = this.children.indexOf(child);
        if (i >= 0) this.children.splice(i, 1);
        child.parentNode = null;
      },
      addEventListener() {},
      removeEventListener() {},
    };
    if (node.tagName === 'CANVAS') {
      const ctx = makeContext(node);
      node.getContext = () => ctx;
      canvases.push(node);
    }
    return node;
  };
  const document = {
    createElement: element,
    documentElement: { className: '', getAttribute: () => '', classList: { contains: () => false } },
    body: { className: '', classList: { contains: () => false } },
  };
  return { document, canvases };
}

function textWork(canvas) {
  return canvas.getContext().log.filter((call) => TEXT_WORK.has(call[0]));
}

function blits(canvas) {
  return canvas.getContext().log.filter((call) => call[0] === 'drawImage');
}

function clearLogs(canvases) {
  for (const c of canvases) c.getContext().log.length = 0;
}

function installGlobals(doc, width, height) {
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    getComputedStyle: globalThis.getComputedStyle,
  };
  globalThis.document = doc;
  globalThis.window = { innerWidth: width, innerHeight: height, devicePixelRatio: 1 };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '', fontFamily: '', fontSize: '' });
  return () => {
    globalThis.document = saved.document;
    globalThis.window = saved.window;
    globalThis.getComputedStyle = saved.getComputedStyle;
  };
}

test('threat-halo edge tags rasterise each word once and blit it every frame after', () => {
  const width = 1920;
  const height = 1080;
  const { document, canvases } = recordingDocument();
  const restore = installGlobals(document, width, height);
  try {
    // The HUD's own construction: the halo and the shared marker canvas.
    const hudRoot = document.createElement('div');
    const halo = createThreatHalo(hudRoot);
    const layer = createMarkerCanvas(hudRoot);
    const screen = layer.el;
    const player = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
    const raider = {
      id: 7, type: 'ship', team: 1, alive: true,
      pos: { x: 0, z: 2800 }, vel: { x: 0, z: 0 },
      data: { encounter: true, weapons: ['wpn_pulse'], trafficRole: 'raider' },
    };
    const state = {
      tick: 10, simTime: 10 / 60, playerId: player.id,
      entityList: [player, raider],
      entities: new Map([[player.id, player], [raider.id, raider]]),
    };
    // Straight below the screen: the halo parks the raider on the bottom edge with its tag.
    let sx = 900;
    const project = (w, out) => { out.x = sx; out.y = height + 900; out.onScreen = false; out.behind = false; return out; };
    const frame = () => {
      halo.update(player, state, project);
      return paintFlightMarkers(layer, { threatHalo: halo.records, reducedMotion: true });
    };

    assert.equal(frame(), true, 'the marker canvas paints');
    const rec = halo.records.hostiles.find((r) => r.show);
    assert.ok(rec && rec.tagShow, 'the live halo publishes a tagged edge record');
    assert.ok(rec.tagKind && !('tagDist' in rec));
    const firstSize = rec.arrowPx;
    assert.deepEqual(textWork(screen), [], 'no font, measure or text call ever lands on the on-screen canvas');
    const firstBlits = blits(screen);
    assert.equal(firstBlits.length, 1);
    const sprites = canvases.filter((c) => c !== screen && textWork(c).some((call) => call[0] === 'fillText'));
    assert.equal(sprites.length, 1);

    // The next frames with the same tag: blits only, no text work anywhere.
    clearLogs(canvases);
    frame();
    for (const c of canvases) assert.deepEqual(textWork(c), [], 'an unchanged tag costs no text work on any canvas');
    assert.equal(blits(screen).length, firstBlits.length, 'the same words blit again');
    const before = blits(screen).map((call) => call[2]);
    const markerBefore = rec.x;

    // The raider slides along the edge: the halo still tracks it every frame, from the same sprites.
    clearLogs(canvases);
    sx = 1100;
    frame();
    for (const c of canvases) assert.deepEqual(textWork(c), [], 'a moving tag costs no text work');
    const moved = halo.records.hostiles.find((r) => r.show);
    const shift = moved.x - markerBefore;
    assert.ok(Math.abs(shift) > 20, `the edge marker moved (${markerBefore} -> ${moved.x})`);
    const after = blits(screen).map((call) => call[2]);
    assert.equal(after.length, before.length);
    assert.ok(after.every((x, i) => Math.abs(x - before[i] - shift) < 1.01), `the blits move with the marker (${before} -> ${after}, marker ${shift})`);
    assert.ok(after.every((x) => Number.isInteger(x)), 'blits land on whole device pixels');

    clearLogs(canvases);
    raider.pos.z = 1500;
    frame();
    const closer = halo.records.hostiles.find((r) => r.show);
    assert.ok(closer?.tagShow && closer.arrowPx > firstSize);
    for (const c of canvases) assert.deepEqual(textWork(c), []);
    assert.deepEqual(textWork(screen), []);
  } finally {
    restore();
  }
});

test('the flight minimap reads its chart ground once per tile revision, not once per paint', () => {
  const { document } = recordingDocument();
  const restore = installGlobals(document, 1920, 1080);
  const refresh = ChartWorldModel.prototype.refresh;
  const models = [];
  ChartWorldModel.prototype.refresh = function patchedRefresh(...args) {
    if (!models.includes(this)) models.push(this);
    return refresh.apply(this, args);
  };
  try {
    const state = createGameState(31);
    const helpers = {};
    const ctx = { state, bus: createBus(), helpers, registry: null };
    core.init(ctx);
    const player = helpers.spawnEntity({ type: 'ship', pos: { x: 120, z: -40 }, radius: 4, mass: 12, hull: 100, hullMax: 100 });
    state.playerId = player.id;
    player.isPlayer = true;
    const world = Object.assign(Object.create(worldSystem), {});
    world.init(ctx);
    world.newGame();
    const rock = helpers.spawnEntity({ type: 'asteroid', pos: { x: player.pos.x + 60, z: player.pos.z + 30 }, radius: 10, mass: 30 });

    const minimap = createChartMinimap(document, 1, () => {});
    assert.ok(minimap, 'the flight minimap mounts');
    const paint = (nowMs) => minimap.paint({
      player, state, range: 900, nowMs, sectorId: String(state.world.currentSectorId || ''),
    });
    paint(1000);
    assert.equal(models.length, 1, 'the minimap owns one chart model and refreshed it on its first paint');
    const model = models[0];
    // Count every scan of the tile index (featuresForBand walks it).
    let scans = 0;
    const watch = (tiles) => {
      const values = tiles.values.bind(tiles);
      tiles.values = () => { scans += 1; return values(); };
    };
    let tiles = model.tiles;
    watch(tiles);
    Object.defineProperty(model, 'tiles', {
      configurable: true,
      get() { return tiles; },
      set(next) { tiles = next; watch(next); },
    });

    paint(1100);
    paint(1200);
    assert.equal(scans, 0, 'paints between refreshes read the chart ground from the per-revision answer');

    const revision = model.worldRevision;
    // Live asteroids draw on the tactical layer (drawLiveRocks), never in the baked ground:
    // moving one must not invalidate the ground cache.
    rock.pos.x += 4000;
    paint(1000 + 1600); // the minimap's 1.5 s chart refresh
    assert.equal(model.worldRevision, revision, 'a moved live rock never enters the chart ground');
    assert.equal(scans, 0, 'and costs no ground recompute');

    // A dormant field rock IS ground. Adding one changes a tile on the next refresh.
    state.world.asteroidField ??= { rocks: [] };
    state.world.asteroidField.rocks ??= [];
    state.world.asteroidField.rocks.push({
      id: 'dormant-test-rock', type: 'asteroid', alive: true, liveEntityId: null,
      pos: { x: player.pos.x + 6000, z: player.pos.z }, radius: 10,
    });
    paint(4200); // past the next 1.5 s chart refresh
    assert.ok(model.worldRevision > revision, 'the added dormant rock changed a tile');
    assert.ok(scans > 0, 'a tile change recomputes the ground');
    const afterChange = scans;
    paint(4300);
    assert.equal(scans, afterChange, 'and the new answer is reused by the next paint');
  } finally {
    ChartWorldModel.prototype.refresh = refresh;
    restore();
  }
});
