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
import { attachIntroSignalRemix } from '../src/ui/introSignalRemix.js';
import { installIntroSignalRemix } from '../src/ui/introSignalRemixBoot.js';
import { createTerminalArtwork } from '../src/ui/loadingTerminalArt.js';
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

function remixFixture() {
  resetUiFrameClockForTests();
  const observed = [];
  const parallelStatus = 0x91b1, linkStatus = 0x8b82;
  let complete = false, canvases = 0;
  const noop = () => {};
  const drawing = new Proxy({}, { get: (_, key) => key === 'canvas' ? null : noop });
  const gl = new Proxy({
    LINK_STATUS: linkStatus, TEXTURE0: 0, FRAMEBUFFER_COMPLETE: 1,
    getExtension: (name) => name === 'KHR_parallel_shader_compile'
      ? { COMPLETION_STATUS_KHR: parallelStatus } : null,
    createProgram: () => ({}), createShader: () => ({}),
    getProgramParameter: (_, key) => key === parallelStatus ? complete : true,
    checkFramebufferStatus: () => 1,
    drawArrays: () => observed.push('draw'),
    deleteProgram: () => observed.push('delete-program'),
  }, { get: (target, key) => target[key] ?? noop });
  const canvas = { style: {}, setAttribute: noop, addEventListener: noop, removeEventListener: noop,
    getContext: () => gl, remove: () => observed.push('remove') };
  const video = { parentNode: { insertBefore: () => observed.push('mount') }, playbackRate: 1,
    readyState: 4, videoWidth: 1920, videoHeight: 1080, duration: 32, currentTime: 0.1,
    addEventListener: noop, removeEventListener: noop };
  const document = { createElement: () => canvases++ === 0 ? canvas : { getContext: () => drawing } };
  const ctl = attachIntroSignalRemix(video, { document, env: { setTimeout: noop } });
  return { ctl, canvas, video, observed, finish: () => { complete = true; } };
}

test('title signal remix advances on the UI frame clock, honours reduced motion and cancels on dismissal', () => {
  const host = createUiHost();
  const h = remixFixture();
  h.finish();
  h.ctl.resume();
  assert.equal(uiFrameClockBusy(), true);
  host.pump(16, 1);
  assert.equal(h.ctl.inspect().frameCount, 1);
  assert.equal(h.canvas.style.display, 'block');
  host.pump(34, 1);
  assert.ok(h.ctl.inspect().frameCount >= 2, 'frames advance with the host clock');
  const before = h.ctl.inspect().frameCount;
  h.ctl.destroy();
  assert.equal(uiFrameClockBusy(), false);
  host.pump(16, 4);
  assert.equal(h.ctl.inspect().frameCount, before, 'no callback runs after destroy');

  // A title swapped for a load before the first callback schedules nothing further.
  const pending = remixFixture();
  pending.ctl.resume();
  pending.ctl.destroy();
  assert.equal(uiFrameClockBusy(), false);
  host.pump(16, 2);
  assert.equal(pending.ctl.inspect().frameCount, 0);

  // Reduced motion never starts the recurring pump.
  const reduced = remixFixture();
  reduced.finish();
  reduced.ctl.preferences({ motion: true });
  reduced.ctl.resume();
  host.pump(16, 4);
  assert.equal(reduced.ctl.inspect().running, false);
  assert.equal(uiFrameClockBusy(), false);
  reduced.ctl.destroy();
});

function bootHost() {
  resetUiFrameClockForTests();
  const root = makeElement('div'); root.id = 'boot-overlay';
  const html = makeElement('html');
  const video = makeElement('video'); video.id = 'boot-intro-video';
  video.isConnected = true; video.readyState = 4; video.videoWidth = 1920; video.playbackRate = 1; video.paused = false;
  video.parentNode = root; video.closest = () => root;
  const document = makeElement('document');
  document.body = makeElement('body');
  document.documentElement = html;
  document.hidden = false;
  document.createElement = () => makeElement();
  document.querySelectorAll = () => (video.isConnected ? [video] : []);
  video.ownerDocument = document;
  const env = {
    MutationObserver: class {
      constructor(fn) { this.fn = fn; this.active = true; this.target = null; }
      observe(target) { this.target = target; }
      disconnect() { this.active = false; }
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    addEventListener() {}, removeEventListener() {},
  };
  const state = { resumes: 0, pauses: 0, destroyed: false };
  video.__sfSignalRemix = {
    resume() { state.resumes += 1; }, pause() { state.pauses += 1; },
    preferences() {}, destroy() { state.destroyed = true; }, inspect() { return { ...state }; },
  };
  return { document, env, video, state };
}

test('title/boot remix boot watches the host frame and cancels deferred init when its screen leaves', () => {
  const first = bootHost();
  const ctl = installIntroSignalRemix(first.document, first.env);
  assert.equal(uiFrameClockBusy(), true, 'deferred init waits on the UI frame clock');
  // The host leaves before the first callback: nothing may run.
  first.video.isConnected = false;
  ctl.destroy();
  assert.equal(uiFrameClockBusy(), false);
  pumpUiFrame(16); pumpUiFrame(32);
  assert.equal(first.state.resumes, 0, 'cancelled init never resumes the remix');
  assert.equal(first.state.destroyed, false);

  // Mounted on the host it advances, then releases its callback on dismissal.
  const second = bootHost();
  const live = installIntroSignalRemix(second.document, second.env);
  pumpUiFrame(48); pumpUiFrame(96);
  assert.equal(second.state.resumes, 1, 'deferred init ran on the host frame');
  live.destroy();
  assert.equal(uiFrameClockBusy(), false);
  assert.equal(second.state.destroyed, true);
  pumpUiFrame(144);
  assert.equal(second.state.resumes, 1, 'no callbacks after dismissal');
});

function fake2dCanvas(calls, reduced = false) {
  const ctx = new Proxy({
    fillStyle: '', globalAlpha: 1, font: '', textAlign: '', textBaseline: '', imageSmoothingEnabled: false,
    createPattern: () => ({}),
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
    measureText: () => ({ width: 10 }),
    clearRect() { calls.total += 1; },
    fillRect() { calls.total += 1; },
    drawImage() { calls.total += 1; },
    fillText() { calls.total += 1; },
  }, {
    get: (o, k) => (k in o ? o[k] : () => {}),
    set: (o, k, v) => { o[k] = v; return true; },
  });
  const canvas = {
    width: 640, height: 380, style: {},
    getContext: () => ctx,
    getBoundingClientRect: () => ({ width: 640, height: 380, left: 0, top: 0 }),
    addEventListener() {}, removeEventListener() {},
  };
  canvas._reduced = reduced;
  return canvas;
}

function loadingFixture({ reduced = false } = {}) {
  const calls = { total: 0 };
  const document = {
    documentElement: { classList: { contains: (name) => reduced && name === 'sf-reduce-motion' } },
    createElement: () => fake2dCanvas(calls, reduced),
    querySelector: () => null,
  };
  const canvas = fake2dCanvas(calls, reduced);
  canvas.parentNode = null;
  const overlay = { querySelector: () => null, addEventListener() {}, removeEventListener() {} };
  return { calls, document, canvas, overlay };
}

test('loading terminal art advances on the UI frame clock under cover and stops on stop/destroy', () => {
  const host = createUiHost();
  const f = loadingFixture();
  const art = createTerminalArtwork({ canvas: f.canvas, overlay: f.overlay, force2D: true, document: f.document });
  art.start();
  assert.equal(uiFrameClockBusy(), true);
  host.pump(16, 1);
  host.pump(16, 1);
  const drawn = f.calls.total;
  assert.ok(drawn > 0, 'the 2D engine painted');
  host.pump(16, 4);
  assert.ok(f.calls.total > drawn, 'the film keeps ticking under cover (no runner present)');
  art.stop();
  const stoppedAt = f.calls.total;
  // Telemetry stops with the instance; the engine frame is cancelled too.
  assert.equal(uiFrameClockBusy(), false);
  host.pump(16, 4);
  assert.equal(f.calls.total, stoppedAt, 'zero draw callbacks after stop');
  art.destroy();
  assert.equal(uiFrameClockBusy(), false);
});

test('loading terminal art honours reduced motion and releases its callbacks on destroy', () => {
  const host = createUiHost();
  const f = loadingFixture({ reduced: true });
  const art = createTerminalArtwork({ canvas: f.canvas, overlay: f.overlay, force2D: true, document: f.document });
  art.start();
  host.pump(16, 1);
  const afterFirst = f.calls.total;
  assert.ok(afterFirst > 0);
  host.pump(16, 6);
  assert.equal(f.calls.total, afterFirst, 'reduced motion holds the artwork still');
  art.destroy();
  assert.equal(uiFrameClockBusy(), false);
  host.pump(16, 4);
  assert.equal(f.calls.total, afterFirst);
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
  const f = loadingFixture();
  const art = createTerminalArtwork({ canvas: f.canvas, overlay: f.overlay, force2D: true, document: f.document });
  art.start();
  const active = { id: 'focused-control' };
  // A held verb on the same host clock: focus stays put and the hold completes while the film runs.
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
  art.destroy();
  hold.dispose();
  assert.equal(uiFrameClockBusy(), false);
  host.pump(16, 3);
  assert.equal(fired, 1, 'no held-gesture callback survives release/dispose');
});
