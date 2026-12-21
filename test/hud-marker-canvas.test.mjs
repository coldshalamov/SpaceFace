import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createMarkerCanvas, paintFlightMarkers } from '../src/ui/markerCanvas.js';
import { applyAccessibility, applyTextScaleFromSettings } from '../src/ui/accessibility.js';
import { fakeDom } from './helpers/fake-dom.mjs';

function fakeContext() {
  const calls = [];
  const target = {
    calls,
    globalAlpha: 1,
    measureText: (text) => ({ width: String(text).length * 7 }),
  };
  return new Proxy(target, {
    get(obj, prop) {
      if (prop in obj) return obj[prop];
      return (...args) => { calls.push([prop, ...args]); };
    },
    set(obj, prop, value) {
      obj[prop] = value;
      return true;
    },
  });
}

function fakeElement({ classes = [], attrs = {}, style = {}, x = null, y = null, rotate = null } = {}) {
  const classSet = new Set(classes);
  return {
    style,
    classList: { contains: (name) => classSet.has(name) },
    getAttribute: (name) => attrs[name] ?? null,
    setAttribute(name, value) { attrs[name] = String(value); },
    textContent: attrs.textContent || '',
    hidden: false,
    _sfHudTx: x == null ? undefined : Math.round(x * 10),
    _sfHudTy: y == null ? undefined : Math.round(y * 10),
    _sfHudTr: rotate == null ? undefined : Math.round(rotate * 10),
  };
}

function fakeLayer(ctx) {
  return {
    width: 1280,
    height: 720,
    colors: {
      paper: '#eee', muted: '#aaa', cyan: '#7fd8ff', amber: '#f2b950', signal: '#e6b478',
      red: '#ff4d3d', hostile: '#ff5038', friendly: '#c9c4b6', neutral: '#8f8d88',
      phos: '#dfeeff', lamp: '#f2b950', lampHot: '#ffd98c', lampDim: '#8a6b3a',
      lampBloom: '#f2b950', danger: '#ff5038', dangerBloom: '#ff5038', void: '#07090d',
      ink: '#e8e2d4', hair: '#777', bone38: '#999', bone62: '#bbb', good: '#78f096',
      dataSize: 12,
    },
    begin: () => ctx,
    font: (size, weight, family = 'monospace') => `${weight} ${size}px ${family}`,
    inkText(context, text, x, y) { context.fillText(text, x, y); },
  };
}

test('the canvas layer sizes backing pixels at device pixel ratio and cleans itself up', () => {
  const oldDocument = globalThis.document;
  const oldWindow = globalThis.window;
  const oldGetComputedStyle = globalThis.getComputedStyle;
  const canvas = {
    attrs: {},
    style: {},
    parentNode: null,
    setAttribute(name, value) { this.attrs[name] = String(value); },
    getAttribute(name) { return this.attrs[name] ?? null; },
    getContext() { return fakeContext(); },
  };
  const host = {
    clientWidth: 1280,
    clientHeight: 720,
    children: [],
    appendChild(node) { node.parentNode = this; this.children.push(node); },
    removeChild(node) {
      const i = this.children.indexOf(node);
      if (i >= 0) this.children.splice(i, 1);
      node.parentNode = null;
    },
  };
  globalThis.document = { createElement: () => canvas, documentElement: {} };
  globalThis.window = { innerWidth: 1000, innerHeight: 500, devicePixelRatio: 2 };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  try {
    const layer = createMarkerCanvas(host);
    assert.equal(canvas.attrs.role, 'img');
    assert.equal(typeof layer.begin(), 'object');
    assert.equal(layer.width, 1000);
    assert.equal(layer.height, 500);
    assert.equal(canvas.width, 2000);
    assert.equal(canvas.height, 1000);
    assert.equal(canvas.style.width, '1000px');
    layer.destroy();
    assert.equal(canvas.parentNode, null);
  } finally {
    globalThis.document = oldDocument;
    globalThis.window = oldWindow;
    globalThis.getComputedStyle = oldGetComputedStyle;
  }
});

test('the shared marker palette follows applied settings, not combat classes or geometry writes', async (t) => {
  const saved = { document: globalThis.document, window: globalThis.window, getComputedStyle: globalThis.getComputedStyle };
  t.after(() => Object.assign(globalThis, saved));
  const doc = globalThis.document = fakeDom();
  const win = globalThis.window = new EventTarget();
  win.innerWidth = 1280;
  win.innerHeight = 720;
  const root = doc.documentElement = doc.createElement('html');
  const host = doc.createElement('div');
  const hud = doc.createElement('div');
  for (const parent of [host, hud]) {
    parent.removeChild = child => { parent.children.splice(parent.children.indexOf(child), 1); child.parentNode = null; };
  }
  host.appendChild(hud);
  const create = doc.createElement;
  doc.createElement = (tag) => {
    const node = create(tag);
    if (tag === 'canvas') node.getContext = fakeContext;
    return node;
  };
  let reads = 0;
  globalThis.getComputedStyle = (probe) => {
    assert.equal(probe.parentNode, hud, 'the probe inherits #hud ink even when the canvas is a sibling');
    reads++;
    return { getPropertyValue: key => root.style[key] || '', fontSize: '14px' };
  };
  const settings = { accessibility: {} };
  applyAccessibility(settings);
  const layer = createMarkerCanvas(host, { before: hud });
  assert.equal(layer.colors.hostile, '#ff5038');
  for (let i = 0; i < 12; i++) {
    root.style.setProperty('--sf-leftcontext-bottom', i + 'px');
    hud.classList.toggle('sf-hud--glitch', i % 2 === 0);
    layer.begin();
  }
  settings.accessibility.captions = false;
  applyAccessibility(settings);
  await Promise.resolve();
  assert.equal(reads, 1);
  settings.accessibility.colorblindMode = 'protanopia';
  applyAccessibility(settings);
  await Promise.resolve();
  assert.equal(layer.colors.hostile, '#ff7a18');
  settings.accessibility.highContrast = true;
  applyAccessibility(settings);
  await Promise.resolve();
  assert.equal(reads, 3);
  settings.accessibility.textScale = 1.3;
  applyTextScaleFromSettings(settings);
  await Promise.resolve();
  assert.equal(layer.colors.textScale, 1.3);
  win.innerWidth = 1440;
  win.dispatchEvent(new Event('resize'));
  await Promise.resolve();
  assert.equal(layer.width, 1440);
  assert.equal(reads, 5);
  layer.destroy();
  settings.accessibility.highContrast = false;
  applyAccessibility(settings);
  win.dispatchEvent(new Event('resize'));
  await Promise.resolve();
  assert.equal(reads, 5, 'a destroyed canvas no longer listens');
});

test('flight marker drawing reads plain mark records and paints the migrated families', () => {
  const ctx = fakeContext();
  const layer = fakeLayer(ctx);
  const contactMarkRecs = [{ x: 100, y: 50, relation: 'hostile', shape: 'triangle', variant: 'on-you' }];
  const leadPip = fakeElement({ classes: ['visible', 'on-solution'], x: 200, y: 150 });
  const leadLag = { _sfLagQx: 150, _sfLagQy: -100 };
  leadPip.firstElementChild = leadLag;
  const arrow = fakeElement({
    classes: ['sf-objarrow--edge'],
    attrs: { 'data-edge': 'bottom', 'aria-label': 'Current objective: test' },
    style: { transform: 'translate3d(960px,1046px,0)', display: 'block' },
  });
  const arrowLabel = { textContent: 'GOAL · TEST · 1.0 km' };
  assert.equal(paintFlightMarkers(layer, {
    contactMarkRecs, contactMarkCount: 1, leadPip, arrow, arrowLabel, reducedMotion: true,
  }), true);
  assert.ok(ctx.calls.some((call) => call[0] === 'translate' && call[1] === 100 && call[2] === 50),
    'the hostile contact lands at its stored screen centre');
  assert.ok(!ctx.calls.some((call) => call[0] === 'translate' && call[1] === 968 && call[2] === 1054),
    'the mounted HUD owns the objective glyph');
  assert.ok(!ctx.calls.some((call) => call[0] === 'fillText' && call[1] === arrowLabel.textContent),
    'the canvas never duplicates its label');
});

test('the shared canvas paints retained bars, threat bearings, line load and status marks', () => {
  const ctx = fakeContext();
  const layer = fakeLayer(ctx);
  const oldDocument = globalThis.document;
  globalThis.document = { body: fakeElement({ classes: ['sf-flight-cursor'] }) };
  try {
    paintFlightMarkers(layer, {
      reducedMotion: true,
      threatRing: {
        threat: 'near', tether: 'latched', load: .5,
        arcs: [{ start: .5, end: 1.06 }, { start: 2.5, end: 3.06 }], count: 1,
      },
      targetBars: { visible: true, x: 420, y: 272, width: 29, shield: 14.5, armor: 7.25, hull: 29 },
      proTick: { x: 1060, y: 800, rotateDeg: 90, opacity: .9 },
      gravityMarkOverlays: [{ visible: true, x: 70, y: 80 }, { visible: false, x: 40, y: 90 }],
      momentumSinkOverlays: [{ visible: true, x: 130, y: 140, hostile: true, label: 'MOMENTUM SINK · INBOUND · 3s' }],
    });
    const arcs = ctx.calls.filter(([op]) => op === 'arc');
    assert.equal(arcs.length, 4, 'halo, tether track, load and one active threat bearing');
    assert.equal(arcs[2][5], Math.PI / 2, 'half load reaches the track midpoint');
    assert.deepEqual(arcs[3].slice(4), [.5, 1.06]);
    const rows = ctx.calls.filter(([op, , y]) => (op === 'moveTo' || op === 'lineTo') && y >= 268 && y <= 276);
    assert.deepEqual(rows, [
      ['moveTo', 405.5, 268], ['lineTo', 420, 268],
      ['moveTo', 405.5, 272], ['lineTo', 412.75, 272],
      ['moveTo', 405.5, 276], ['lineTo', 434.5, 276],
    ]);
    assert.deepEqual(ctx.calls.filter(([op]) => op === 'fillText'), [
      ['fillText', 'GRAVITY MARK', 70, 111],
      ['fillText', 'MOMENTUM SINK · INBOUND · 3s', 130, 176],
    ]);
    const tick = ctx.calls.findIndex(([op, x, y]) => op === 'translate' && x === 1060 && y === 800);
    assert.ok(tick >= 0);
    assert.deepEqual(ctx.calls[tick + 1], ['rotate', Math.PI / 2]);
  } finally {
    globalThis.document = oldDocument;
  }
});

test('the HUD has one canvas paint path and no mounted DOM copies of migrated markers', () => {
  const src = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  // The two off-screen edge cues (the objective arrow and the selected-target edge) are mounted
  // on purpose since f137f9312ee ("Mount the objective edge chevrons with the HUD"): they are the
  // sole presenters of those bearings, including their accessible names. Every migrated family
  // still has no DOM path. (One marker system, 2026-12-07: the on-screen DOM bracket is gone, so the
  // HUD keeps only this off-screen arrow.)
  for (const name of [
    'threatRing', 'targetBars', 'lockRing', 'proTick', 'lockDiamond',
    'leadPip', 'lineTargetTag',
  ]) {
    assert.equal(src.includes(`root.appendChild(${name})`), false,
      `${name} must not keep a painted DOM path beside the canvas`);
  }
  for (const name of ['arrow', 'targetEdge']) {
    assert.equal(src.includes(`root.appendChild(${name})`), true,
      `${name} stays mounted as the edge cue's presenter (f137f9312ee)`);
  }
  assert.equal((src.match(/paintFlightMarkers\(markerCanvas, flightMarkerSource\)/g) || []).length, 1,
    'the HUD presents the migrated marker families through one canvas draw call');
  const update = src.indexOf('updateTargetBars();');
  assert.ok(update !== -1 && src.indexOf('paintFlightMarkers(markerCanvas, flightMarkerSource)') > update,
    'the canvas draws after the frame positions are current');
  assert.ok(src.includes('getWorldMarkerState'), 'tests and probes retain a deliberate state seam');

  const uiRootSrc = readFileSync(new URL('../src/ui/uiRoot.js', import.meta.url), 'utf8');
  assert.ok(uiRootSrc.indexOf('ctx.markerCanvas = this.markerCanvas') < uiRootSrc.indexOf('this.hud = createHud(ctx, this.alerts)'),
    'uiRoot hands the shared canvas to the HUD before the HUD mounts');
  assert.ok(uiRootSrc.includes('this.markerCanvas.destroy()'), 'uiRoot destroys the shared canvas with the UI');

  const css = readFileSync(new URL('../styles/hud.css', import.meta.url), 'utf8');
  assert.match(css, /#ui-root > \.sf-marker-canvas[^{]*\{[^}]*z-index: 9/s,
    'the shared canvas sits above the 3D canvas and below the HUD panels');
  assert.ok(css.includes('#ui-root > .sf-marker-canvas,\n#hud > .sf-marker-canvas') && css.includes('pointer-events: none'),
    'the marker canvas can never intercept HUD input');
});

import { createScreenProjectionMemo } from '../src/ui/flightViewProjection.js';

test('Massline shares repeated world samples without collapsing cloak and orbit marks', () => {
  const ctx = fakeContext(), layer = fakeLayer(ctx);
  const borrowed = {}, calls = [];
  const project = p => {
    calls.push([p.x, p.z]);
    return Object.assign(borrowed, { x: p.x, y: p.z, onScreen: true });
  };
  const projections = createScreenProjectionMemo();
  projections.begin(project);
  const ring = { show: true, x: 320, z: 216, radius: 36 };
  const massline = {
    active: true, cloak: ring, orbit: { ...ring }, threat: {}, snag: {},
    ghost: { show: true, count: 3, points: [ring, { x: 356, z: 216 }, ring] },
  };
  paintFlightMarkers(layer, { projections, worldToScreen: project, massline });
  assert.deepEqual(calls, [[320, 216], [356, 216]]);
  assert.equal(ctx.calls.filter(([op, x, y]) => op === 'translate' && x === 320 && y === 216).length, 2);
  projections.end();
});
