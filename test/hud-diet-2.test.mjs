// The flight HUD's second diet (perf:hud-diet-2): per-frame work only for what changed.
//
// Live routes driven here, with recording canvases:
//  · the flight minimap (createChartMinimap().paint) bakes its chart ground into tiles; moving
//    traffic never rebakes a tile, a moved rock repaints only the tile it is in;
//  · the chart model keeps a ground revision that ignores the moving marks.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { world as worldSystem } from '../src/systems/world.js';
import { ChartWorldModel } from '../src/ui/chart/chartWorldModel.js';
import { createChartMinimap } from '../src/ui/chart/chartMinimap.js';
import { TILE_CANVAS_PX } from '../src/ui/chart/chartView.js';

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

function clearLogs(canvases) {
  for (const c of canvases) c.getContext().log.length = 0;
}

// A tile bake starts with the machined plate filling the whole tile canvas.
function tileBakes(canvases) {
  let n = 0;
  for (const c of canvases) {
    for (const call of c.getContext().log) {
      if (call[0] === 'fillRect' && call[1] === 0 && call[2] === 0 && call[3] === TILE_CANVAS_PX && call[4] === TILE_CANVAS_PX) n += 1;
    }
  }
  return n;
}

function bootFlight(seed) {
  const state = createGameState(seed);
  const helpers = {};
  const ctx = { state, bus: createBus(), helpers, registry: null };
  core.init(ctx);
  const player = helpers.spawnEntity({ type: 'ship', pos: { x: 120, z: -40 }, radius: 4, mass: 12, hull: 100, hullMax: 100 });
  state.playerId = player.id;
  player.isPlayer = true;
  const world = Object.assign(Object.create(worldSystem), {});
  world.init(ctx);
  world.newGame();
  return { state, helpers, player };
}

test('moving traffic never rebakes the minimap ground; a moved rock repaints its tile in place', () => {
  const { document, canvases } = recordingDocument();
  const restore = installGlobals(document, 1920, 1080);
  try {
    const { state, helpers, player } = bootFlight(37);
    const rock = helpers.spawnEntity({ type: 'asteroid', pos: { x: player.pos.x + 60, z: player.pos.z + 30 }, radius: 10, mass: 30 });
    const raider = helpers.spawnEntity({
      type: 'ship', team: 3, pos: { x: player.pos.x + 200, z: player.pos.z - 90 }, vel: { x: 40, z: 0 }, radius: 6,
      data: { name: 'Raider', hostile: true },
    });
    const wreck = helpers.spawnEntity({ type: 'wreck', pos: { x: player.pos.x - 80, z: player.pos.z + 50 }, radius: 8 });
    assert.ok(rock && raider && wreck);

    const minimap = createChartMinimap(document, 1, () => {});
    const paint = (nowMs) => minimap.paint({
      player, state, range: 900, nowMs, sectorId: String(state.world.currentSectorId || ''),
    });
    paint(1000);
    assert.ok(tileBakes(canvases) > 0, 'the first paint bakes the ground tiles');
    const canvasCount = canvases.length;

    // The fight moves: the raider crosses the scope and a wreck drifts, across a chart refresh.
    clearLogs(canvases);
    raider.pos.x += 700;
    raider.pos.z += 300;
    wreck.pos.x += 90;
    paint(1000 + 1600);
    paint(1000 + 1700);
    assert.equal(tileBakes(canvases), 0, 'traffic and wrecks on the move leave every baked ground tile as it is');

    // The rock is ground: moving it well past a baked pixel repaints its tile, into the same canvas.
    clearLogs(canvases);
    rock.pos.x += 400;
    paint(1000 + 3300);
    assert.ok(tileBakes(canvases) > 0, 'a moved rock repaints the ground under it');
    assert.equal(canvases.length, canvasCount, 'a repainted tile reuses its own canvas');

    // A drift far under one baked pixel at the scope's scale changes the model's ground (to the
    // unit) but not one pixel of the tile, so nothing repaints.
    clearLogs(canvases);
    rock.pos.x += 1.2;
    paint(1000 + 5000);
    assert.equal(tileBakes(canvases), 0, 'a sub-pixel drift is not a repaint');
  } finally {
    restore();
  }
});

test('the chart model moves its ground revision only for the ground, never for traffic', () => {
  const { state, helpers, player } = bootFlight(41);
  const rock = helpers.spawnEntity({ type: 'asteroid', pos: { x: player.pos.x + 300, z: player.pos.z + 120 }, radius: 18 });
  const traffic = helpers.spawnEntity({
    type: 'ship', team: 2, pos: { x: player.pos.x + 40, z: player.pos.z + 10 }, vel: { x: 10, z: 0 }, rot: 0,
    data: { name: 'Patrol', hostile: true },
  });
  const model = new ChartWorldModel();
  model.refresh(state);
  const world0 = model.worldRevision;
  const ground0 = model.staticRevision;

  traffic.pos.x += 500;
  model.refresh(state);
  assert.ok(model.worldRevision > world0, 'the chart sees the ship move');
  assert.equal(model.staticRevision, ground0, 'the ground did not change');
  assert.ok(model.featuresForBand('local').some((f) => f.id === `traffic:${traffic.id}`), 'the chart screen still has its traffic');
  assert.ok(!model.staticFeaturesForBand('local').some((f) => f.kind === 'traffic'), 'the ground holds no traffic');

  rock.pos.x += 400;
  model.refresh(state);
  assert.ok(model.staticRevision > ground0, 'a moved rock is a ground change');

  // A holder change on a sector is a ground change too (the basin and lane colours are baked).
  const ground1 = model.staticRevision;
  const record = Object.values(state.world.sectors || {}).find((s) => s && s.id);
  assert.ok(record, 'the world has sector records');
  record.owner = `${record.owner || 'none'}-flipped`;
  model.refresh(state);
  assert.ok(model.staticRevision > ground1, 'a sector changing hands repaints the ground');

  // The flight minimap's model is built without the moving marks at all.
  const ground = new ChartWorldModel();
  ground.refresh(state, { liveKinds: false });
  assert.ok(!ground.featuresForBand('local').some((f) => f.kind === 'traffic' || f.kind === 'wreck' || f.kind === 'pickup'));
  assert.ok(ground.featuresForBand('local').some((f) => f.id === `rock:${rock.id}`), 'and keeps every rock');
});

test('the overlay pass finds floor pads by world membership, not by walking every body each pass', async () => {
  const { createFloatingText } = await import('../src/ui/floatingText.js');
  const stubEl = (tag) => ({
    tag, id: '', className: '', children: [], style: {},
    get textContent() { return this._text !== undefined ? this._text : ''; },
    set textContent(v) { this._text = v; },
    appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); child.parentNode = null; },
    setAttribute(name, value) { (this._attrs || (this._attrs = {}))[name] = String(value); },
    getAttribute(name) { return this._attrs ? this._attrs[name] ?? null : null; },
    removeAttribute(name) { if (this._attrs) delete this._attrs[name]; },
  });
  const hudEl = stubEl('div'); hudEl.id = 'hud';
  const saved = globalThis.document;
  globalThis.document = {
    createElement: (tag) => stubEl(tag),
    getElementById: (id) => (id === 'hud' ? hudEl : null),
    head: stubEl('head'),
    body: stubEl('body'),
  };
  try {
    // An Adventure flight in a fight: a few hundred bodies, no pad anywhere.
    const entities = new Map();
    for (let i = 0; i < 300; i++) entities.set(i, { id: i, type: 'ship', alive: true, pos: { x: i * 10, z: 0 } });
    let walks = 0;
    const values = entities.values.bind(entities);
    entities.values = () => { walks += 1; return values(); };
    const state = { playerId: 0, simTime: 0, tick: 0, mode: 'flight', entities, settings: {} };
    const ft = createFloatingText({ state, bus: createBus(), helpers: { worldToScreen: () => ({ x: 200, y: 100, onScreen: true }) } });
    const padLayer = hudEl.children.find((c) => c.id === 'sf-floattext').children.find((el) => el.id === 'sf-floorpads');
    for (let i = 0; i < 20; i++) ft.update(1 / 30);
    assert.equal(walks, 1, 'twenty overlay passes with no membership change walk the bodies once');

    // A pad spawns (membership moves): it is found on the very next pass and labelled.
    entities.set('sill', { id: 'sill', type: 'station', alive: true, pos: { x: 5, z: 5 }, data: { swarmFloorPad: { label: 'ANSEL’S SILL' } } });
    ft.update(1 / 30);
    assert.equal(walks, 2);
    assert.equal(padLayer.children.length, 1, 'the new pad has its label node');
    // Its record is read live: a relabel shows without another walk.
    entities.get('sill').data.swarmFloorPad = { label: 'EMPTY HOOK' };
    ft.update(1 / 30);
    assert.equal(walks, 2);
    assert.equal(padLayer.children[0].textContent, 'EMPTY HOOK');
  } finally {
    globalThis.document = saved;
  }
});
