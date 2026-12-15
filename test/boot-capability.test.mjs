// The boot capability gate (R27) and the one recovery panel it raises. With the page-thread
// simulation lane gone, a machine needs cross-origin isolation, SharedArrayBuffer and WebGL2 to
// start at all; those three failures must be named plainly before anything loads. Soft signals
// (wasm SIMD, AudioWorklet, vsync) are recorded and must never block.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readBootCapability, probeBootEnvironment } from '../src/core/bootCapability.js';
import { prepareSimLaneHost } from '../src/core/simLaneMain.js';
import { createRuntimeFailurePresenter, describeBootFailure } from '../src/ui/runtimeFailurePresenter.js';
import { fakeDom, findAll } from './helpers/fake-dom.mjs';

const FULL_ENV = Object.freeze({
  crossOriginIsolated: true,
  hasSharedArrayBuffer: true,
  hasWebGL2: true,
  hasWasmSimd: true,
  hasAudioWorklet: true,
  vsyncMs: 16.7,
});

function capabilityError(blocking) {
  const err = new Error('boot capability: ' + blocking.join(','));
  err.name = 'BootCapabilityError';
  err.blocking = blocking;
  return err;
}

test('a machine with every hard requirement has nothing blocking, and soft signals never gate', () => {
  const capability = readBootCapability(FULL_ENV);
  assert.deepEqual(capability.blocking, []);
  assert.equal(capability.crossOriginIsolated, true);
  assert.equal(capability.sharedArrayBuffer, true);
  assert.equal(capability.webgl2, true);
  assert.equal(capability.wasmSimd, true);
  assert.equal(capability.audioWorklet, true);
  assert.equal(capability.vsyncMs, 16.7);

  const softOff = readBootCapability({ ...FULL_ENV, hasWasmSimd: false, hasAudioWorklet: undefined, vsyncMs: undefined });
  assert.deepEqual(softOff.blocking, [], 'soft values never block');
  assert.equal(softOff.wasmSimd, false, 'the soft value is copied through for the record');
  assert.equal(softOff.audioWorklet, undefined);
  assert.equal(softOff.vsyncMs, null);

  assert.equal(readBootCapability({ ...FULL_ENV, vsyncMs: Infinity }).vsyncMs, null);
  assert.equal(readBootCapability({ ...FULL_ENV, vsyncMs: NaN }).vsyncMs, null);
});

test('each missing hard requirement is named on its own, and all three keep the fixed order', () => {
  for (const [key, reason] of [
    ['crossOriginIsolated', 'cross-origin-isolation'],
    ['hasSharedArrayBuffer', 'shared-array-buffer'],
    ['hasWebGL2', 'webgl2'],
  ]) {
    assert.deepEqual(readBootCapability({ ...FULL_ENV, [key]: false }).blocking, [reason], key);
    assert.deepEqual(readBootCapability({ ...FULL_ENV, [key]: undefined }).blocking, [reason],
      `${key}: undefined is not true and must block`);
  }
  assert.deepEqual(readBootCapability({}).blocking,
    ['cross-origin-isolation', 'shared-array-buffer', 'webgl2']);
  assert.deepEqual(readBootCapability().blocking,
    ['cross-origin-isolation', 'shared-array-buffer', 'webgl2'],
    'a missing env record blocks every hard requirement instead of throwing');
});

test('the browser probe reads the host, releases its test context, and never throws', () => {
  let released = 0;
  const host = {
    crossOriginIsolated: true,
    SharedArrayBuffer() {},
    AudioWorkletNode() {},
    WebAssembly: { validate(bytes) { return bytes instanceof Uint8Array && bytes.length > 0; } },
    document: {
      createElement(tag) {
        assert.equal(tag, 'canvas');
        return {
          getContext(kind) {
            if (kind !== 'webgl2') return null;
            return {
              getExtension(name) {
                return name === 'WEBGL_lose_context' ? { loseContext() { released++; } } : null;
              },
            };
          },
        };
      },
    },
  };
  const env = probeBootEnvironment(host);
  assert.equal(env.crossOriginIsolated, true);
  assert.equal(env.hasSharedArrayBuffer, true);
  assert.equal(env.hasWebGL2, true);
  assert.equal(env.hasWasmSimd, true);
  assert.equal(env.hasAudioWorklet, true);
  assert.equal(env.vsyncMs, null, 'boot never waits on animation frames');
  assert.equal(released, 1, 'the probe WebGL context is released after the check');
  assert.deepEqual(readBootCapability(env).blocking, []);

  assert.doesNotThrow(() => probeBootEnvironment());
  assert.deepEqual(readBootCapability(probeBootEnvironment()).blocking,
    ['cross-origin-isolation', 'shared-array-buffer', 'webgl2']);
  const throwing = new Proxy({}, { get() { throw new Error('host exploded'); } });
  assert.doesNotThrow(() => probeBootEnvironment(throwing), 'the probe never fails boot with a throw');
  assert.deepEqual(readBootCapability(probeBootEnvironment(throwing)).blocking,
    ['cross-origin-isolation', 'shared-array-buffer', 'webgl2']);
});

test('the capability failure names graphics or shared memory, offers Quit, and hides Retry', () => {
  const graphics = describeBootFailure(capabilityError(['webgl2']));
  assert.equal(graphics.code, 'BOOT_CANNOT_START');
  assert.equal(graphics.headline, 'This machine cannot start SpaceFace');
  assert.match(graphics.fills, /WebGL2/);
  assert.doesNotMatch(graphics.fills, /shared memory/);
  assert.match(graphics.detail, /saved games are unaffected/i);
  assert.match(graphics.detail, /desktop app|Chrome, Edge or Firefox/);
  assert.equal(graphics.verbLabel, 'Retry');
  assert.equal(graphics.hideVerb, true);
  assert.equal(graphics.offerQuit, true);
  assert.equal(graphics.message, 'boot capability: webgl2');

  const shared = describeBootFailure(capabilityError(['shared-array-buffer']));
  assert.match(shared.fills, /shared memory/);
  assert.doesNotMatch(shared.fills, /WebGL2/);
  assert.equal(shared.code, 'BOOT_CANNOT_START');

  const isolated = describeBootFailure(capabilityError(['cross-origin-isolation']));
  assert.match(isolated.fills, /shared memory/, 'cross-origin isolation is the same missing shared memory');

  const all = describeBootFailure(capabilityError(['cross-origin-isolation', 'shared-array-buffer', 'webgl2']));
  assert.match(all.fills, /WebGL2/);
  assert.match(all.fills, /shared memory/);
  assert.doesNotMatch(all.detail, /network|connection|scenario/i, 'a broken browser is not blamed on the network');
});

function enhanceNode(node, focused) {
  node.hasAttribute = (name) => Object.prototype.hasOwnProperty.call(node.attributes, name);
  node.removeAttribute = (name) => { delete node.attributes[name]; };
  node.removeChild = (child) => {
    const index = node.children.indexOf(child);
    if (index >= 0) node.children.splice(index, 1);
    child.parentNode = null;
    return child;
  };
  node.contains = (other) => {
    for (let cur = other; cur; cur = cur.parentNode) {
      if (cur === node) return true;
    }
    return false;
  };
  const matches = (n, selector) => {
    if (selector.startsWith('.')) return n.className.split(/\s+/).includes(selector.slice(1));
    return n.tagName === selector;
  };
  const visit = (n, selector, out) => {
    for (const child of n.children || []) {
      if (matches(child, selector)) out.push(child);
      visit(child, selector, out);
    }
    return out;
  };
  node.querySelectorAll = (selector) => visit(node, selector, []);
  node.querySelector = (selector) => visit(node, selector, [])[0] || null;
  node.focus = () => { focused.push(node); };
  return node;
}

function createBootFixture() {
  const doc = fakeDom();
  const focused = [];
  const make = (tag) => enhanceNode(doc._make(tag), focused);
  doc.createElement = make;
  const host = {
    listeners: [],
    addEventListener(type, fn) { this.listeners.push({ type, fn }); },
    removeEventListener(type, fn) {
      const index = this.listeners.findIndex((l) => l.type === type && l.fn === fn);
      if (index >= 0) this.listeners.splice(index, 1);
    },
    location: { reloads: 0, reload() { this.reloads++; } },
  };
  doc.defaultView = host;

  const overlay = make('div');
  overlay.id = 'boot-overlay';
  overlay.classList.add('hidden');
  overlay.setAttribute('aria-busy', 'true');
  const lockup = make('div');
  lockup.className = 'boot-lockup';
  lockup.textContent = 'Initializing systems…';
  overlay.appendChild(lockup);
  const hud = make('div');
  hud.id = 'hud';
  const screens = make('div');
  screens.id = 'screens';
  doc.head.appendChild(hud);
  doc.head.appendChild(screens);
  doc.head.appendChild(overlay);
  return { doc, host, overlay, lockup, hud, screens, focused };
}

function withDocument(doc, fn) {
  const previous = globalThis.document;
  globalThis.document = doc;
  try {
    return fn();
  } finally {
    globalThis.document = previous;
  }
}

// canQuit() reads the GLOBAL window (the desktop shell's hooks), not the presenter host.
function withGlobalWindow(value, fn) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value });
  try {
    return fn();
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else delete globalThis.window;
  }
}

function paneOf(fixture) {
  return findAll(fixture.overlay, (n) => n.classList.contains('sf-state'))[0];
}

test('the desktop shell gets Quit as the one exit; Retry stays mounted but hidden from the ring', () => {
  const fixture = createBootFixture();
  const presenter = createRuntimeFailurePresenter({ document: fixture.doc, host: fixture.host });
  try {
    const spec = describeBootFailure(capabilityError(['webgl2']));
    const shown = withGlobalWindow({ spacefaceQuit: () => true },
      () => withDocument(fixture.doc, () => presenter.show(spec)));
    assert.equal(shown, true);
    const pane = paneOf(fixture);
    assert.ok(pane.sfQuitButton, 'the shell that can quit offers Quit');
    assert.equal(pane.sfQuitButton.children[0].textContent, 'Quit');
    assert.equal(pane.sfStateVerb.hasAttribute('hidden'), true, 'Retry cannot act here and is hidden');
    assert.equal(pane.sfStateVerb.getAttribute('tabindex'), '-1');
    assert.equal(fixture.focused.at(-1), pane.sfQuitButton, 'focus lands on the only visible verb');

    // The pane's own ring skips the hidden Retry: the first Tab stop is Copy details.
    fixture.focused.length = 0;
    fixture.host.listeners[0].fn({
      key: 'Tab', target: pane,
      preventDefault() {}, stopImmediatePropagation() {},
    });
    assert.equal(fixture.focused.at(-1), pane.sfCopyButton);
  } finally {
    presenter.destroy();
  }
});

test('a browser tab that cannot quit keeps Retry visible so the pane never has zero actions', () => {
  const fixture = createBootFixture();
  const presenter = createRuntimeFailurePresenter({ document: fixture.doc, host: fixture.host });
  try {
    const spec = describeBootFailure(capabilityError(['shared-array-buffer']));
    const shown = withGlobalWindow(undefined,
      () => withDocument(fixture.doc, () => presenter.show(spec)));
    assert.equal(shown, true);
    const pane = paneOf(fixture);
    assert.equal(pane.sfQuitButton, undefined, 'a browser tab does not offer a dead Quit');
    assert.equal(pane.sfStateVerb.hasAttribute('hidden'), false, 'Retry is the one reachable action');
    assert.equal(fixture.focused.at(-1), pane.sfStateVerb);
    withDocument(fixture.doc, () => pane.sfStateVerb.click());
    assert.equal(fixture.host.location.reloads, 1, 'Retry still reloads into a fresh start');
  } finally {
    presenter.destroy();
  }
});

test('title preparation requires isolation and shared memory without probing graphics', () => {
  let spawned = 0, options = 0, graphics = 0;
  const environment = {
    crossOriginIsolated: true, SharedArrayBuffer,
    Worker: class { constructor() { spawned++; } terminate() {} },
    document: { createElement() { graphics++; } },
  };
  const prepare = env => prepareSimLaneHost(env, () => {
    options++;
    return { initFields: { withPoseChannel: false }, censusFetchText: () => '{}' };
  });
  for (const missing of [{ crossOriginIsolated: false }, { crossOriginIsolated: undefined },
    { SharedArrayBuffer: null }, { Worker: undefined }]) {
    assert.equal(prepare({ ...environment, ...missing }).current, null);
  }
  assert.equal(options, 0);
  assert.equal(spawned, 0);
  const host = prepare(environment);
  assert.equal(spawned, 1);
  assert.equal(graphics, 0);
  host.dispose();
  assert.deepEqual(readBootCapability(probeBootEnvironment(environment)).blocking, ['webgl2']);
  assert.equal(graphics, 1);
});

test('the full capability gate runs inside bootBody before launch', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const body = main.indexOf('async function bootBody');
  const gate = main.indexOf('readBootCapability(', body);
  const census = main.indexOf('loadModelTruthCensus(', body);
  assert.ok(body > 0, 'bootBody exists');
  assert.ok(gate > body, 'the gate is inside bootBody');
  assert.ok(census > gate, 'the capability gate runs before the model census loads');
  assert.match(main, /import \{ readBootCapability, probeBootEnvironment \} from '\.\/core\/bootCapability\.js';/);
  assert.match(main, /err\.name = 'BootCapabilityError'/);
});
