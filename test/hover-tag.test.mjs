import assert from 'node:assert/strict';
import test from 'node:test';

import { placeHoverTag } from '../src/ui/orrery/hoverTag.js';

function stubTag(w, h, text = 'Rock') {
  return { hidden: true, style: {}, textContent: text, offsetWidth: w, offsetHeight: h };
}

// Resolve the emitted CSS lengths against the current border box. This small expression
// interpreter handles calc/min/max/clamp without executing generated JavaScript. It checks
// placement arithmetic here; the native pilot still owns browser CSS/image acceptance.
function cssLength(css, basis) {
  const tokens = css.match(/[a-z]+|\d*\.?\d+|[%()+,\-]/g);
  let i = 0;
  function sum() {
    let n = atom();
    while (tokens[i] === '+' || tokens[i] === '-') {
      const op = tokens[i++];
      const rhs = atom();
      n = op === '+' ? n + rhs : n - rhs;
    }
    return n;
  }
  function atom() {
    if (tokens[i] === '-') { i++; return -atom(); }
    const token = tokens[i++];
    if (/^[\d.]/.test(token)) {
      const unit = tokens[i++];
      assert.ok(unit === 'px' || unit === '%', `unsupported unit ${unit}`);
      return Number(token) * (unit === '%' ? basis / 100 : 1);
    }
    assert.ok(['calc', 'clamp', 'min', 'max'].includes(token), `unsupported function ${token}`);
    assert.equal(tokens[i++], '(');
    const args = [sum()];
    while (tokens[i] === ',') { i++; args.push(sum()); }
    assert.equal(tokens[i++], ')');
    if (token === 'calc') return args[0];
    if (token === 'clamp') return Math.max(args[0], Math.min(args[1], args[2]));
    return Math[token](...args);
  }
  const result = sum();
  assert.equal(i, tokens.length, `unparsed CSS in ${css}`);
  return result;
}

function tagPos(el) {
  const m = /translate3d\((-?[\d.]+)px,(-?[\d.]+)px,0\)/.exec(el.style.transform || '');
  if (m) return { px: Number(m[1]), py: Number(m[2]) };
  const css = el.style.transform.slice('translate3d('.length).split(') translate(')[0];
  let depth = 0, start = 0;
  const args = [];
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '(') depth++;
    if (css[i] === ')') depth--;
    if (css[i] === ',' && depth === 0) { args.push(css.slice(start, i)); start = i + 1; }
  }
  args.push(css.slice(start));
  assert.equal(args.length, 3);
  const w = Math.min(el.offsetWidth, parseFloat(el.style.maxWidth));
  return { px: cssLength(args[0], w), py: cssLength(args[1], el.offsetHeight) };
}

test('an initially hidden tag becomes visible at the requested point', () => {
  const el = stubTag(120, 40);
  placeHoverTag(el, 500, 300, 1000, 800);
  assert.equal(el.hidden, false);
  assert.deepEqual(tagPos(el), { px: 500, py: 300 });
});

test('placement clamps inside the viewport at every corner', () => {
  const el = stubTag(200, 60, 'A Very Long Object Name That Will Not Fit');
  const vw = 1000, vh = 800;
  const spots = [[2, 2], [vw - 2, 2], [2, vh - 2], [vw - 2, vh - 2], [vw / 2, vh / 2]];
  for (const [x, y] of spots) {
    el.hidden = true;
    placeHoverTag(el, x, y, vw, vh);
    const { px, py } = tagPos(el);
    const halfW = Math.min(el.offsetWidth, vw - 24) / 2;
    assert.ok(px - halfW >= 0 && px + halfW <= vw, `x=${x}: clamped inside, got px=${px}`);
    assert.ok(py - (el.offsetHeight + 14) >= -1 && py <= vh, `y=${y}: clamped inside, got py=${py}`);
  }
});

test('a long name caps width to the viewport minus margins', () => {
  const el = stubTag(1600, 40, 'An Extremely Long Proper Noun Ship Name Beyond Any Reason');
  placeHoverTag(el, 500, 300, 1000, 800);
  assert.equal(el.style.maxWidth, '976px', 'the tag never runs past the viewport edge');
  const { px } = tagPos(el);
  assert.ok(px + 488 <= 1000, 'right edge stays inside');
});

test('a displaced hint keeps its leader inside the reserved side of the HUD panel', () => {
  const el = { ...stubTag(100, 40), dataset: {} };
  placeHoverTag(el, 500, 500, 1000, 800, { x: 400, y: 300, w: 200, h: 80 });
  assert.equal(el.dataset.point, 'down');
  assert.deepEqual(tagPos(el), { px: 500, py: 380 });
  placeHoverTag(el, 500, 20, 1000, 800, { x: 400, y: 24, w: 200, h: 80 });
  assert.equal(el.dataset.point, 'up');
  assert.deepEqual(tagPos(el), { px: 500, py: 38 });
});

test('CSS placement never reads content or dimensions and skips unchanged style writes', () => {
  let writes = 0;
  const style = new Proxy({}, { set(target, key, value) { writes++; target[key] = value; return true; } });
  const el = { hidden: true, style, dataset: { bars: '1' } };
  for (const key of ['offsetWidth', 'offsetHeight', 'textContent']) {
    Object.defineProperty(el, key, { get() { throw new Error(`synchronous read: ${key}`); } });
  }
  placeHoverTag(el, 12, 20, 1000, 800);
  assert.equal(writes, 2, 'one max-width and one transform write');
  for (let i = 0; i < 100; i++) placeHoverTag(el, 12, 20, 1000, 800);
  assert.equal(writes, 2, 'unchanged pointer/viewport needs no style writes despite changing content');
  el.dataset.bars = '0';
  placeHoverTag(el, 12, 20, 500, 300);
  assert.equal(writes, 4, 'resize updates the width and position without measuring');
});

test('CSS clamp follows current content dimensions without waiting for another placement', () => {
  const el = stubTag(100, 40);
  placeHoverTag(el, 980, 2, 1000, 800);
  const transform = el.style.transform;
  assert.deepEqual(tagPos(el), { px: 944, py: 58 });
  el.offsetWidth = 400;
  el.offsetHeight = 100;
  el.textContent = 'Changed range or wrapped hint';
  assert.deepEqual(tagPos(el), { px: 794, py: 118 });
  placeHoverTag(el, 980, 2, 1000, 800);
  assert.equal(el.style.transform, transform, 'the browser resolves percentages against the new box');
});

test('CSS placement respects the border box at edges, on resize and for oversized tags', () => {
  for (const [vw, vh] of [[1000, 800], [360, 640], [100, 80]]) {
    for (const [w, h] of [[4, 20], [120, 40], [320, 100], [1600, 900]]) {
      for (const [x, y] of [[-100, -100], [2, 2], [vw / 2, vh / 2], [vw - 2, vh - 2], [vw + 100, vh + 100]]) {
        const el = stubTag(w, h);
        placeHoverTag(el, x, y, vw, vh);
        const inset = Math.max(8, Math.min(w, vw - 24) / 2) + 6;
        assert.deepEqual(tagPos(el), {
          px: Math.max(inset, Math.min(x, vw - inset)),
          py: Math.max(h + 18, Math.min(y, vh - 8)),
        }, `viewport ${vw}x${vh}, box ${w}x${h}, point ${x},${y}`);
      }
    }
  }
});

import { hoverTagVitals, createHoverTag, paintHoverTagVitals } from '../src/ui/orrery/hoverTag.js';

test('vitals report only the layers a body actually has, clamped to 0..1', () => {
  assert.equal(hoverTagVitals(null), null);
  assert.equal(hoverTagVitals({ type: 'asteroid' }), null, 'a rock carries no hull stat');
  const v = hoverTagVitals({ hull: 30, hullMax: 60, shield: 90, shieldMax: 60, armorHp: 0, armorMax: 0 });
  assert.deepEqual(v, { shield: 1, armor: null, hull: 0.5 });
});

test('hover tag renders straight horizontal micro-bars with zero circular arc dials (no rings around things, owner 2026-11-23)', () => {
  const createdTags = [];
  const makeNode = (tag) => {
    createdTags.push(tag);
    const node = { tag, children: [], style: {}, attrs: {}, className: '', hidden: false,
      setAttribute(k, v) { this.attrs[k] = v; },
      appendChild(c) { this.children.push(c); return c; } };
    return node;
  };
  const head = makeNode('head');
  const doc = {
    head,
    getElementById: () => null,
    createElement: (t) => makeNode(t),
    createElementNS: (_ns, t) => makeNode(t),
  };
  const tag = createHoverTag(doc);
  assert.equal(tag.fills.shield.gauge, null, 'no circular arcGauge on hover tag vitals');
  assert.equal(tag.fills.hull.gauge, null, 'no circular arcGauge on hover tag vitals');
  assert.ok(!createdTags.includes('circle'), 'leader anchor uses diamond polygon, not circle');
  paintHoverTagVitals(tag, { hull: 50, hullMax: 100, shield: 25, shieldMax: 100 });
  assert.equal(tag.fills.hull.fill.style.transform, 'scaleX(0.500)');
  assert.equal(tag.fills.shield.fill.style.transform, 'scaleX(0.250)');
});

import * as THREE from 'three';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { mountOrreryCluster } from '../src/ui/orrery/hudAdapter.js';
import { createWorldObjectInteraction } from '../src/ui/worldObjectInteraction.js';
import { createFloatingText } from '../src/ui/floatingText.js';
import { createFloatLedger } from '../src/ui/floatingTextRules.js';
import { settingsScreen } from '../src/ui/screens/settings.js';
import { dispatch, installDom } from './helpers/mini-dom.mjs';

test('Settings keeps its miniature separate and returns to one anchored tag, rope meter and hit total', async () => {
  const { document: doc, restore } = installDom();
  const add = (tag, id) => {
    const el = doc.createElement(tag);
    el.id = id;
    doc.body.appendChild(el);
    return el;
  };
  const root = add('div', 'hud');
  const canvas = add('canvas', 'gl-canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 720 });
  const state = createGameState(19);
  state.mode = 'flight';
  state.settings.gameplay.damageNumbers = true;
  state.settings.video.motionReduce = true;
  const player = { id: 1, type: 'ship', alive: true, team: 1, mass: 400, radius: 8,
    pos: { x: 0, z: -40 }, vel: { x: 0, z: 0 }, data: { defId: 'ship_kestrel' } };
  const rock = { id: 50, type: 'asteroid', alive: true, radius: 10, mass: 400,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: { typeId: 'ast_common_rock', oreHP: 100 } };
  const tow = { ...player, id: 2, mass: 2000, pos: { x: 80, z: -40 } };
  state.playerId = player.id;
  state.entityList = [player, rock, tow];
  for (const e of state.entityList) state.entities.set(e.id, e);
  state.player.tether = { active: true, targetId: tow.id, load: 0.2, tensionEstimate: 0.42 };
  state.input.pointerScreen = { active: true, x: 640, y: 360 };
  const camera = new THREE.PerspectiveCamera(50, 1280 / 720, 0.1, 4000);
  camera.position.set(0, 100, 0.0001);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial());
  scene.add(mesh, camera);
  scene.updateMatrixWorld(true);
  Object.assign(state.render, { camera, scene, meshes: new Map([[rock.id, mesh]]) });
  const ctx = { state, bus: createBus(), registry: { get: () => null },
    helpers: { worldToScreen: (p, out) => Object.assign(out, { x: 640 + p.x, y: 360 + p.z, onScreen: true }) } };
  let cluster, interaction, floats, settings;
  try {
    cluster = mountOrreryCluster(root, state, ctx);
    interaction = createWorldObjectInteraction(ctx, { isOpen: () => !!settings?.parentNode });
    floats = createFloatingText({ ...ctx, floatLedger: createFloatLedger(), avoidRects: { get: () => [] } });
    const flight = () => {
      dispatch(canvas, 'mousemove');
      interaction.presentLinePointer(tow.id);
      cluster.update(state, player, true, 1 / 60, false, false);
      floats.update(1 / 60);
      assert.equal(doc.body.dataset.hudSkin, 'orrery');
      assert.equal(root.dataset.hudCluster, 'visor');
      assert.equal(root.querySelectorAll('.orr-cluster').length, 1);
      assert.equal(root.querySelectorAll('.sf-woi').length, 1);
      const tag = root.querySelector('.sf-woi');
      assert.equal(tag.hidden, false);
      assert.equal(tag.dataset.visorAnchor, '1');
      assert.equal(interaction.diagnostics().hoverId, rock.id);
      const name = tag.querySelector('.sf-woi__name').textContent;
      assert.ok(name);
      const notch = root.querySelector('.orr-cluster__notch');
      assert.equal(notch.hidden, false);
      assert.equal(notch.style.transform, 'translateX(42%)');
      const hits = root.querySelectorAll('.sf-ft--hull').filter(el => el.style.display === 'block');
      assert.equal(hits.length, 1);
      assert.equal(hits[0].querySelector('.sf-ft-text').textContent, '12');
      return [name, tag.style.transform, tag.dataset.point, notch.style.transform, hits[0].style.transform];
    };
    for (const amount of [5, 7]) ctx.bus.emit('combat:damage', { attackerId: player.id, targetId: rock.id, amount });
    const before = flight();
    settings = add('div', 'settings');
    settingsScreen.mount(settings, ctx);
    settings.querySelector('#sf-settings-tab-access').click();
    await new Promise(resolve => setImmediate(resolve)); // lazy HUD adapter import
    interaction.presentLinePointer(tow.id);
    assert.equal(root.querySelector('.sf-woi').hidden, true);
    const preview = settings.querySelector('.orr-set-preview');
    assert.equal(preview.getAttribute('aria-hidden'), 'true');
    assert.ok(preview.hasAttribute('inert'));
    assert.equal(preview.querySelectorAll('.orr-cluster').length, 1);
    assert.equal(preview.querySelector('.orr-set-hud__frame').querySelector('.orr-cluster'), preview.querySelector('.orr-cluster'));
    assert.equal(preview.querySelector('.orr-cluster').hasAttribute('inert'), true);
    const tools = preview.querySelectorAll('.orr-cluster__key');
    assert.deepEqual([...tools].map(tool => tool.getAttribute('data-power')), ['line'], 'the opening round shows Rope');
    assert.ok(tools[0].querySelector('.has-arsenal'), 'the fight supplies the authored Rope mark');
    assert.ok(preview.querySelector('.orr-visor__more'));
    assert.equal(settings.querySelector('.orr-hud-cluster'), null);
    assert.equal(root.querySelector('.orr-set-preview'), null);
    assert.equal(doc.querySelectorAll('.orr-hud-cluster').length, 1);
    assert.equal(doc.body.dataset.hudSkin, 'orrery');
    settingsScreen.dispose();
    settings.remove();
    settings = null;
    assert.deepEqual(flight(), before);
    assert.equal(doc.querySelectorAll('.orr-cluster').length, 1);
  } finally {
    if (settings) settingsScreen.dispose();
    floats?.destroy();
    interaction?.destroy();
    cluster?.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
    restore();
  }
});
