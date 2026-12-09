// D-FH2-SWEEP-B1 Job 2: Pause > My Ship opens Shipworks on the first press. Shipworks is a
// demand-loaded screen (no startup preload), registered only by the F2 open request in uiRoot.
// Pushing 'ship' straight from the pause row warned "unknown screen" until F2 had run once, so the
// row now asks for the same request F2 uses: the module registers, then the screen pushes on top
// of pause and popping it reseats pause.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import {
  beginScreenRegistrationCycle,
  ui,
} from '../src/ui/uiRoot.js';
import { pauseScreen } from '../src/ui/screens/pause.js';

function installMiniDom() {
  const previous = { document: globalThis.document, window: globalThis.window, requestAnimationFrame: globalThis.requestAnimationFrame, matchMedia: globalThis.matchMedia };
  class Mini {
    constructor(tagName = 'div') {
      this.tagName = String(tagName).toUpperCase(); this.children = []; this.parentElement = null;
      this.attributes = new Map(); this.listeners = new Map(); this._class = new Set(); this._text = '';
      this.hidden = false; this.tabIndex = 0; this.style = { setProperty() {}, removeProperty() {} };
      const owner = this;
      this.classList = { add(...names) { names.forEach((name) => name && owner._class.add(name)); }, remove(...names) { names.forEach((name) => owner._class.delete(name)); }, contains(name) { return owner._class.has(name); } };
      this.dataset = new Proxy(Object.create(null), { set(target, key, value) { target[key] = value; owner.attributes.set('data-' + String(key), String(value)); return true; }, deleteProperty(target, key) { delete target[key]; owner.attributes.delete('data-' + String(key)); return true; } });
    }
    get className() { return [...this._class].join(' '); }
    set className(value) { this._class.clear(); String(value || '').split(/\s+/).forEach((name) => name && this._class.add(name)); }
    get textContent() { return this.children.length ? this.children.map((child) => child.textContent).join('') : this._text; }
    set textContent(value) { this._text = String(value ?? ''); this.children = []; }
    set innerHTML(value) { if (value === '') this.textContent = ''; }
    getAttribute(name) { return name === 'class' ? this.className : (this.attributes.get(name) ?? null); }
    setAttribute(name, value) { this.attributes.set(name, String(value)); if (name === 'class') this.className = value; }
    removeAttribute(name) { this.attributes.delete(name); }
    appendChild(child) { if (child) { child.parentElement = this; this.children.push(child); } return child; }
    append(...nodes) { nodes.forEach((node) => this.appendChild(node)); }
    replaceChildren(...nodes) { this.textContent = ''; nodes.forEach((node) => this.appendChild(node)); }
    addEventListener(type, listener) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(listener); }
    removeEventListener() {}
    dispatch(type) { for (const listener of this.listeners.get(type) || []) listener({ target: this, type, preventDefault() {} }); }
    focus() { globalThis.document.activeElement = this; }
    contains(node) { for (let n = node; n; n = n.parentElement) if (n === this) return true; return false; }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    querySelectorAll(selector) {
      const matches = (node) => {
        if (selector.startsWith('.')) return node.classList.contains(selector.slice(1));
        if (selector.startsWith('#')) return node.getAttribute('id') === selector.slice(1);
        if (selector.startsWith('[')) { const hit = selector.match(/^\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]$/); return !!hit && (hit[2] == null ? node.getAttribute(hit[1]) != null : node.getAttribute(hit[1]) === hit[2]); }
        return node.tagName === selector.toUpperCase();
      };
      const result = [];
      const visit = (node) => { for (const child of node.children) { if (matches(child)) result.push(child); visit(child); } };
      visit(this); return result;
    }
  }
  const body = new Mini('body');
  globalThis.document = { body, documentElement: body, head: new Mini('head'), activeElement: body, createElement: (tag) => new Mini(tag), getElementById: () => null };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, innerWidth: 1280, innerHeight: 720 };
  globalThis.requestAnimationFrame = (fn) => { fn(0); return 1; };
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  return { restore() { globalThis.document = previous.document; globalThis.window = previous.window; globalThis.requestAnimationFrame = previous.requestAnimationFrame; globalThis.matchMedia = previous.matchMedia; } };
}

/** The real uiRoot open-request methods on a harness owner, over a manager that only accepts
 *  registered screens — the same "unknown screen" refusal the live screenManager prints. Pause's
 *  onShow publishes mode 'paused' (pause.js:711), so that is the live row's starting mode. */
function makeShipOwner({ mode = 'paused' } = {}) {
  const bus = createBus();
  const pushes = [];
  const unknownPushes = [];
  const state = { mode, ui: { screenStack: ['pause'] } };
  let top = 'pause';
  const knownScreens = new Set(['pause']);
  const manager = {
    register(def) { knownScreens.add(def.id); },
    pushScreen(id) {
      if (!knownScreens.has(id)) { unknownPushes.push(id); return false; }
      pushes.push(id);
      top = id;
      state.ui.screenStack.push(id);
      bus.emit('ui:screenTop', { id });
      return true;
    },
    popScreen() {
      const id = state.ui.screenStack.pop();
      top = state.ui.screenStack[state.ui.screenStack.length - 1] || null;
      return id;
    },
    top() { return top; },
    hasScreen(id) { return knownScreens.has(id); },
  };
  const owner = Object.create(ui);
  owner.screenManager = manager;
  owner._registeredScreens = new Set();
  owner.state = state;
  owner.bus = bus;
  owner._screenRegistrationCycle = beginScreenRegistrationCycle(owner, manager);
  let registrations = 0;
  let finishRegistration = null;
  owner._registerScreenEntry = (entry) => {
    assert.equal(entry.name, 'shipScreen');
    assert.equal(entry.path, './ship/shipScreen.js');
    registrations += 1;
    return new Promise((resolve) => {
      finishRegistration = () => {
        manager.register({ id: 'ship' });
        owner._registeredScreens.add('ship');
        resolve(true);
      };
    });
  };
  return { owner, manager, state, pushes, unknownPushes, registrations: () => registrations, finishRegistration: () => finishRegistration() };
}

test('Pause > My Ship requests the F2 lazy open in mode paused, loads Shipworks once, and lands it atop pause', async () => {
  const dom = installMiniDom();
  try {
    const { owner, manager, state, pushes, unknownPushes, registrations, finishRegistration } = makeShipOwner();
    assert.equal(state.mode, 'paused', 'pause publishes paused while its sheet is up');
    const root = globalThis.document.createElement('div');
    const ctx = {
      state,
      bus: owner.bus,
      screenManager: manager,
      registry: { get: (id) => (id === 'ui' ? owner : null) },
    };
    pauseScreen.mount(root, ctx);
    const button = root.querySelectorAll('button').find((candidate) => candidate.textContent.startsWith('My Ship'));
    assert.ok(button, 'the pause sheet carries My Ship');
    assert.equal(manager.top(), 'pause');

    button.dispatch('click');
    assert.deepEqual(pushes, [], 'the first press must not push an unregistered ship screen');
    assert.deepEqual(unknownPushes, [], 'no unknown-screen push is attempted');
    assert.equal(manager.top(), 'pause', 'pause stays on top while the module loads');
    assert.equal(owner._shipScreenOpenRequest != null, true, 'the row made the same pending request F2 makes');

    await Promise.resolve();
    assert.equal(registrations(), 1, 'the first press starts exactly one lazy module registration');

    finishRegistration();
    await owner._shipScreenRegistration.promise;
    await Promise.resolve();

    assert.deepEqual(pushes, ['ship'], 'the screen opens only after its module registers');
    assert.deepEqual(unknownPushes, []);
    assert.deepEqual(state.ui.screenStack, ['pause', 'ship'], 'Shipworks pushes on top of the pause stack');
    assert.equal(manager.top(), 'ship');
    assert.equal(registrations(), 1);
    assert.equal(owner._shipScreenOpenRequest, null, 'the completed request releases its hold');

    manager.popScreen();
    assert.equal(manager.top(), 'pause', 'popping Shipworks reseats pause');

    button.dispatch('click');
    await Promise.resolve();
    assert.deepEqual(pushes, ['ship', 'ship'], 'the registered screen opens again from the reseated pause');
    assert.equal(registrations(), 1, 'a second press shares the registered module');
  } finally {
    dom.restore();
  }
});

test('a paused mode change keeps a pending pause-row Shipworks request; a newer screen or other mode still cancels it', () => {
  const { owner } = makeShipOwner();
  owner._bindShipScreenRequestInvalidation();

  assert.equal(owner._toggleShipScreenOpenRequest(), 'requested');
  owner.bus.emit('mode:changed', { mode: 'paused' });
  assert.equal(owner._shipScreenOpenRequest != null, true,
    'the worker paused ACK for the open pause sheet cannot cancel its own row request');

  owner.bus.emit('ui:screenTop', { id: 'settings' });
  assert.equal(owner._shipScreenOpenRequest, null, 'a newer screen still cancels the request');

  assert.equal(owner._toggleShipScreenOpenRequest(), 'requested');
  owner.bus.emit('ui:screenTop', { id: 'ship' });
  assert.equal(owner._shipScreenOpenRequest != null, true, 'the ship screen taking the top keeps its own request');

  owner.bus.emit('mode:changed', { mode: 'menu' });
  assert.equal(owner._shipScreenOpenRequest, null, 'leaving flight and pause still cancels the request');

  owner._shipModeOff?.();
  owner._shipScreenTopOff?.();
});

test('Pause > My Ship opens an already-registered Shipworks immediately in mode paused', () => {
  const dom = installMiniDom();
  try {
    const { owner, manager, state, pushes, unknownPushes, registrations } = makeShipOwner();
    owner._registeredScreens.add('ship');
    manager.register({ id: 'ship' });
    const root = globalThis.document.createElement('div');
    const ctx = {
      state,
      bus: owner.bus,
      screenManager: manager,
      registry: { get: (id) => (id === 'ui' ? owner : null) },
    };
    pauseScreen.mount(root, ctx);
    const button = root.querySelectorAll('button').find((candidate) => candidate.textContent.startsWith('My Ship'));
    assert.ok(button);

    button.dispatch('click');
    assert.deepEqual(pushes, ['ship'], 'a registered screen opens on the same press');
    assert.deepEqual(unknownPushes, []);
    assert.deepEqual(state.ui.screenStack, ['pause', 'ship'], 'pause stays beneath the opened screen');
    assert.equal(manager.top(), 'ship');
    assert.equal(registrations(), 0, 'no module load is repeated');
  } finally {
    dom.restore();
  }
});

test('My Ship still navigates directly when the context has no Shipworks request owner', () => {
  const dom = installMiniDom();
  try {
    const root = globalThis.document.createElement('div');
    const pushes = [];
    const ctx = {
      state: { mode: 'paused', missions: { active: [] }, nav: {}, save: {}, meta: {}, ui: {}, run: { phase: 'inactive' } },
      bus: { emit() {}, on() { return () => {}; } },
      screenManager: { pushScreen(id) { pushes.push(id); }, popScreen() {}, hasScreen() { return true; } },
    };
    pauseScreen.mount(root, ctx);
    const button = root.querySelectorAll('button').find((candidate) => candidate.textContent.startsWith('My Ship'));
    assert.ok(button);
    button.dispatch('click');
    assert.deepEqual(pushes, ['ship'], 'a screen-manager-only caller keeps the plain navigation seam');
  } finally {
    dom.restore();
  }
});
