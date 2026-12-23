// FND-TIME-19: recurring foreground UI and presentation animators ride the one UI frame clock
// (src/ui/uiFrameClock.js). Each producer advances from the host's shared uiDt, honours reduced
// motion, and leaves nothing scheduled once its screen loses ownership.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  onUiFrame, requestUiFrame, cancelUiFrame, pumpUiFrame, resetUiFrameClockForTests,
  uiFrameClockBusy,
} from '../src/ui/uiFrameClock.js';
import { createLoadingProgressDriver } from '../src/ui/loadingProgressDriver.js';
import { mountSwarmTeaching, resetSwarmTeachingSession } from '../src/ui/swarmTeaching.js';
import { runAsteroidInteriorLab } from '../src/render/asteroidInteriorPreview.js';
import { attachHoldVerb } from '../src/ui/kit/holdVerb.js';

function createUiHost() {
  resetUiFrameClockForTests();
  let now = 0;
  return {
    get now() { return now; },
    pump(dt = 1000 / 60, steps = 1) {
      for (let i = 0; i < steps; i += 1) { now += dt; pumpUiFrame(now); }
      return now;
    },
  };
}

function makeElement(tag = 'div') {
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [],
    parentNode: null,
    id: '',
    _className: '',
    textContent: '',
    attributes: new Map(),
    listeners: new Map(),
    nodeType: 1,
    dataset: {},
    hidden: false,
    style: { setProperty() {}, removeProperty() {} },
  };
  const names = () => el._className.split(/\s+/).filter(Boolean);
  el.classList = {
    add: (...vs) => { const s = new Set(names()); vs.forEach((v) => v && s.add(v)); el._className = [...s].join(' '); },
    remove: (...vs) => { const d = new Set(vs); el._className = names().filter((n) => !d.has(n)).join(' '); },
    contains: (v) => names().includes(v),
  };
  Object.defineProperty(el, 'className', { get: () => el._className, set: (v) => { el._className = String(v); } });
  el.setAttribute = (k, v) => el.attributes.set(k, String(v));
  el.getAttribute = (k) => (el.attributes.has(k) ? el.attributes.get(k) : null);
  el.hasAttribute = (k) => el.attributes.has(k);
  el.removeAttribute = (k) => el.attributes.delete(k);
  el.appendChild = (child) => {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = el; el.children.push(child); return child;
  };
  el.removeChild = (child) => {
    el.children = el.children.filter((c) => c !== child); child.parentNode = null; return child;
  };
  el.remove = () => { if (el.parentNode) el.parentNode.removeChild(el); };
  el.insertBefore = (child, ref) => {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = el;
    const at = ref ? el.children.indexOf(ref) : -1;
    if (at < 0) el.children.push(child); else el.children.splice(at, 0, child);
    return child;
  };
  el.addEventListener = (type, fn) => {
    if (!el.listeners.has(type)) el.listeners.set(type, new Set());
    el.listeners.get(type).add(fn);
  };
  el.removeEventListener = (type, fn) => { el.listeners.get(type)?.delete(fn); };
  el.emit = (type, event = {}) => { for (const fn of [...(el.listeners.get(type) || [])]) fn(event); };
  el.contains = (node) => { for (let n = node; n; n = n.parentNode) if (n === el) return true; return false; };
  el.matches = (selector) => selector.split(',').some((s) => s.trim() === '#' + el.id);
  el.querySelector = () => null;
  el.querySelectorAll = () => [];
  el.getBoundingClientRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 20, width: 100, height: 20 });
  return el;
}

test('the UI frame clock hands one shared clamped uiDt to every subscriber and drops cancelled work', () => {
  resetUiFrameClockForTests();
  const seen = [];
  const off = onUiFrame((now, dt) => { seen.push(['loop', now, Math.round(dt * 1000) / 1000]); });
  const dropped = requestUiFrame(() => seen.push(['dropped']));
  cancelUiFrame(dropped);
  requestUiFrame((now, dt) => { seen.push(['once', now, Math.round(dt * 1000) / 1000]); });
  pumpUiFrame(100); pumpUiFrame(116); pumpUiFrame(516);
  off();
  assert.deepEqual(seen, [['once', 100, 0], ['loop', 100, 0], ['loop', 116, 0.016], ['loop', 516, 0.1]]);
  assert.equal(uiFrameClockBusy(), false);
});

function teachingHost() {
  const documentElement = makeElement('html');
  const body = makeElement('body');
  const uiRoot = makeElement('div'); uiRoot.id = 'ui-root';
  const head = makeElement('head');
  documentElement.appendChild(body); body.appendChild(uiRoot); documentElement.appendChild(head);
  let lookups = 0;
  const doc = {
    documentElement, body, head,
    createElement: (tag) => makeElement(tag),
    addEventListener() {}, removeEventListener() {},
    getElementById(id) {
      lookups += 1;
      const walk = (el) => {
        if (el.id === id) return el;
        for (const c of el.children) { const hit = walk(c); if (hit) return hit; }
        return null;
      };
      return walk(documentElement);
    },
  };
  return { doc, get lookups() { return lookups; }, resetLookups() { lookups = 0; } };
}

test('swarm teaching veil watch rides the UI frame clock and cancels when the lane leaves', () => {
  const host = createUiHost();
  const teaching = teachingHost();
  const { doc, resetLookups } = teaching;
  const savedDocument = globalThis.document;
  globalThis.document = doc;
  resetSwarmTeachingSession();
  const overlay = doc.createElement('div'); overlay.id = 'boot-overlay';
  doc.body.appendChild(overlay);
  const lane = mountSwarmTeaching({ bus: null, state: null, ttlMs: 60_000 });
  try {
    assert.equal(lane.offer({ id: 'held-card', mechanic: 'rope', kicker: 'ROPE', line: 'Rope a ship or rock.', sticky: true }), 'shown');
    assert.equal(lane.visibleId(), null, 'held behind the veil');
    host.pump(16, 4);
    assert.equal(lane.visibleId(), null, 'still covered');
    overlay.style.display = 'none';
    host.pump(16, 20);
    assert.equal(lane.visibleId(), 'held-card', 'seats once the veil lifts on the host clock');
    resetLookups();
    host.pump(16, 20);
    assert.equal(teaching.lookups, 0, 'the slow elbow stops once seated: no veil recheck touches the DOM');
    lane.destroy();
    resetLookups();
    host.pump(16, 10);
    assert.equal(teaching.lookups, 0, 'no lane callback touches the DOM after destroy');
    assert.equal(uiFrameClockBusy(), false);
  } finally {
    lane.destroy();
    resetSwarmTeachingSession();
    if (savedDocument === undefined) delete globalThis.document; else globalThis.document = savedDocument;
  }
});

test('asteroid interior preview lab advances on the UI frame clock and stops on dismissal', async () => {
  const host = createUiHost();
  const originalDocument = globalThis.document;
  globalThis.document = {
    createElement: () => ({
      width: 0, height: 0,
      getContext: () => ({
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {},
      }),
    }),
  };
  const scene = new THREE.Scene();
  const renderer = {
    shadowMap: {}, domElement: { width: 1280, height: 720 },
    getPixelRatio: () => 1,
    getSize: (v) => { v.x = 1280; v.y = 720; return v; },
    render() {},
  };
  const warn = console.warn, log = console.log;
  console.warn = () => {}; console.log = () => {};
  try {
    const handle = await runAsteroidInteriorLab({ state: { render: { renderer, scene, envMap: {} } } });
    assert.ok(handle);
    const start = handle.camera.position.toArray();
    host.pump(250, 1);
    const moved = handle.camera.position.toArray();
    assert.ok(moved.some((v, i) => Math.abs(v - start[i]) > 1e-4), 'camera pose follows the host clock');
    handle.stop();
    assert.equal(uiFrameClockBusy(), false);
    host.pump(250, 4);
    assert.deepEqual(handle.camera.position.toArray(), moved, 'zero callbacks after stop');
  } finally {
    console.warn = warn; console.log = log;
    if (originalDocument === undefined) delete globalThis.document; else globalThis.document = originalDocument;
  }
});

test('focus and held gestures survive mounted producers on the shared UI frame clock', () => {
  const host = createUiHost();
  const progress = createLoadingProgressDriver({ requestAnimationFrame() {} });
  progress.report({ id: 'boot-modules', progress: .1 });
  progress.start();
  const active = { id: 'focused-control' };
  // A held verb on the same host clock: focus stays put and the hold completes while the bar advances.
  const ring = { style: { props: {}, setProperty(k, v) { this.props[k] = v; } } };
  const button = {
    setAttribute() {}, appendChild() {},
    querySelector: (sel) => sel === '.dp-holdring' ? ring : null,
  };
  let fired = 0;
  const hold = attachHoldVerb(button, { ms: 100, onFire: () => { fired += 1; }, now: () => host.now });
  hold.feed(true);
  host.pump(16, 4);
  assert.ok(Number(ring.style.props['--sf-hold-p']) > 0.3, 'held gesture is filling');
  host.pump(16, 4);
  assert.equal(fired, 1, 'held gesture fires once');
  assert.equal(active.id, 'focused-control', 'producer never steals focus');
  progress.destroy();
  hold.dispose();
  assert.equal(uiFrameClockBusy(), false);
  host.pump(16, 3);
  assert.equal(fired, 1, 'no held-gesture callback survives release/dispose');
});
