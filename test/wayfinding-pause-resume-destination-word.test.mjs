// fh2-wayfinding-pause-resume-destination-word: the pause resume verb names its destination —
// "Resume flight" airborne, "Return to station" docked (uiRoot's committed ui.docked, the same
// field screenManager reads alone to stay paused over the station under this sheet) — and a
// load or departure already in flight disables it naming the pending action.
import assert from 'node:assert/strict';
import test from 'node:test';

import { pauseScreen, pauseResumeDestination } from '../src/ui/screens/pause.js';
import { pumpUiFrame } from '../src/ui/uiFrameClock.js';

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
    get innerHTML() { return this._text; }
    set innerHTML(value) { if (value === '') this.textContent = ''; }
    getAttribute(name) { return name === 'class' ? this.className : (this.attributes.get(name) ?? null); }
    setAttribute(name, value) { this.attributes.set(name, String(value)); if (name === 'class') this.className = value; }
    removeAttribute(name) { this.attributes.delete(name); }
    appendChild(child) { if (child) { child.parentElement = this; this.children.push(child); } return child; }
    append(...nodes) { nodes.forEach((node) => this.appendChild(node)); }
    replaceChildren(...nodes) { for (const child of this.children) child.parentElement = null; this.children = []; this._text = ''; nodes.forEach((node) => this.appendChild(node)); }
    insertBefore(child) { if (child) { child.parentElement = this; this.children.push(child); } return child; }
    addEventListener(type, listener) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(listener); }
    removeEventListener() {}
    dispatch(type) { for (const listener of this.listeners.get(type) || []) listener({ target: this, type, preventDefault() {} }); }
    contains(node) { if (node === this) return true; return this.children.some((child) => child.contains && child.contains(node)); }
    focus() { globalThis.document.activeElement = this; }
    blur() {}
    getBoundingClientRect() { return { x: 0, y: 0, left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }; }
    scrollIntoView() {}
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
  globalThis.document = { body, documentElement: body, head: new Mini('head'), activeElement: body, createElement: (tag) => new Mini(tag), createElementNS: (ns, tag) => new Mini(tag), getElementById: () => null };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, innerWidth: 1280, innerHeight: 720, spacefaceShell: { quit() {} } };
  globalThis.requestAnimationFrame = (fn) => { fn(0); return 1; };
  // matches:true takes pause's column composition: the dial rail measures real layout boxes,
  // which a headless shim has none of. The verb list under test is the same in both compositions.
  globalThis.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  return { restore() { globalThis.document = previous.document; globalThis.window = previous.window; globalThis.requestAnimationFrame = previous.requestAnimationFrame; globalThis.matchMedia = previous.matchMedia; } };
}

function makeCtx(state, spies) {
  return {
    state,
    bus: { emit() {}, on() { return () => {}; } },
    screenManager: {
      pushScreen(id) { spies.push.push(id); },
      popScreen() { spies.pops += 1; },
      hasScreen() { return true; },
      top() { return 'pause'; },
    },
    registry: { get() { return null; } },
  };
}

function baseState(overrides = {}) {
  return { mode: 'flight', missions: { active: [] }, nav: {}, save: {}, meta: {}, ui: {}, run: { phase: 'inactive' }, ...overrides };
}

function resumeButton(root) {
  return root.querySelectorAll('button').find((b) => ['Resume flight', 'Return to station', 'Loading…', 'Departing…'].includes(b.textContent));
}

test('destination words read the live docked field, pending actions first', () => {
  assert.deepEqual(pauseResumeDestination(baseState()), { id: 'flight', label: 'Resume flight', disabled: false });
  assert.deepEqual(pauseResumeDestination(baseState({ ui: { docked: true, dockedStationId: 'helios' } })), { id: 'station', label: 'Return to station', disabled: false });
  assert.deepEqual(pauseResumeDestination(baseState({ mode: 'loading', ui: { docked: true } })), { id: 'loading', label: 'Loading…', disabled: true });
  assert.deepEqual(pauseResumeDestination(baseState({ ui: { fulfillmentBlackoutActive: true } })), { id: 'departing', label: 'Departing…', disabled: true });
  assert.equal(pauseResumeDestination(baseState({ ui: { docked: true } }), { _departingBerth: 2 }).id, 'departing');
  assert.deepEqual(pauseResumeDestination(null), { id: 'flight', label: 'Resume flight', disabled: false });
});

test('airborne pause leads with Resume flight as the lit, enabled default verb', () => {
  const dom = installMiniDom();
  try {
    const root = globalThis.document.createElement('div');
    const spies = { push: [], pops: 0 };
    const ctx = makeCtx(baseState(), spies);
    pauseScreen.mount(root, ctx);
    const btn = resumeButton(root);
    assert.ok(btn, 'resume verb mounted');
    assert.equal(root.querySelectorAll('button')[0], btn, 'resume verb leads the column');
    assert.equal(btn.getAttribute('aria-current'), 'true', 'resume verb is the lit row');
    assert.notEqual(btn.getAttribute('aria-disabled'), 'true', 'resume verb is enabled airborne');
    assert.equal(pauseScreen.onEscape({}, ctx), false, 'Esc keeps its ordinary pop when airborne');
    btn.dispatch('click');
    assert.equal(spies.pops, 1, 'picking Resume flight pops back to flight');
  } finally { dom.restore(); }
});

test('docked pause names the station return, and repaint follows dock changes without a remount', () => {
  const dom = installMiniDom();
  try {
    const root = globalThis.document.createElement('div');
    const spies = { push: [], pops: 0 };
    const state = baseState();
    const ctx = makeCtx(state, spies);
    pauseScreen.mount(root, ctx);
    assert.equal(resumeButton(root).textContent, 'Resume flight');

    // The sheet stays mounted across opens: docking between pauses must rename the verb on
    // the next show (the station is still under this sheet, so the pop returns there).
    state.ui.docked = true;
    state.ui.dockedStationId = 'helios';
    pauseScreen.refresh(ctx);
    assert.equal(resumeButton(root).textContent, 'Return to station');
    assert.equal(pauseScreen.onEscape({}, ctx), false, 'Esc still pops back to the station when docked');

    state.ui.docked = false;
    state.ui.dockedStationId = null;
    pauseScreen.refresh(ctx);
    assert.equal(resumeButton(root).textContent, 'Resume flight', 'undocking names flight again on the same mounted sheet');

    // onShow path: repaint + default focus land on the (enabled) resume verb.
    state.ui.docked = true;
    pauseScreen.onShow(ctx);
    pumpUiFrame(0);
    assert.equal(resumeButton(root).textContent, 'Return to station', 'onShow repaints the destination too');
    assert.equal(globalThis.document.activeElement, resumeButton(root), 'resume verb keeps the default focus');
    pauseScreen.onHide(ctx);
  } finally { dom.restore(); }
});

test('a load in flight disables the verb naming it, and Esc/_resume refuse the pop', () => {
  const dom = installMiniDom();
  try {
    const root = globalThis.document.createElement('div');
    const spies = { push: [], pops: 0 };
    const ctx = makeCtx(baseState({ mode: 'loading', ui: { docked: true } }), spies);
    pauseScreen.mount(root, ctx);
    const btn = resumeButton(root);
    assert.ok(btn, 'pending verb mounted');
    assert.equal(btn.textContent, 'Loading…');
    assert.equal(btn.getAttribute('aria-disabled'), 'true', 'verb is disabled while loading');
    pauseScreen._resume(ctx);
    assert.equal(spies.pops, 0, '_resume refuses while loading');
    assert.equal(pauseScreen.onEscape({}, ctx), true, 'Esc refuses to pop the sheet while loading');
    btn.dispatch('click');
    assert.equal(spies.pops, 0, 'picking the disabled verb does not pop');
  } finally { dom.restore(); }
});

test('a fulfillment departure in flight disables the verb naming it', () => {
  const dom = installMiniDom();
  try {
    const root = globalThis.document.createElement('div');
    const spies = { push: [], pops: 0 };
    const ctx = makeCtx(baseState({ ui: { fulfillmentBlackoutActive: true } }), spies);
    pauseScreen.mount(root, ctx);
    const btn = resumeButton(root);
    assert.ok(btn, 'pending verb mounted');
    assert.equal(btn.textContent, 'Departing…');
    assert.equal(btn.getAttribute('aria-disabled'), 'true', 'verb is disabled while departing');
    assert.equal(pauseScreen.onEscape({}, ctx), true, 'Esc refuses to pop the sheet while departing');
    pauseScreen._resume(ctx);
    assert.equal(spies.pops, 0, '_resume refuses while departing');
  } finally { dom.restore(); }
});
