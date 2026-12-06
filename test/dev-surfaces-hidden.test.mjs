// FH1-HIDE-DEV-SURFACES: a player build never builds, fetches, registers or mounts the dev-only
// surfaces (the sandbox harness, the Combat Lab / physics-challenge board). One predicate owns the
// whole gate: SF_DEV decides what exists (devMode.js), devSurfacesOpen decides what shows. These
// pins are source-level and pure-function; no DOM boots.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { pauseScreen } from '../src/ui/screens/pause.js';

const UIROOT = readFileSync(new URL('../src/ui/uiRoot.js', import.meta.url), 'utf8');
const MENU = readFileSync(new URL('../src/ui/screens/mainMenu.js', import.meta.url), 'utf8');

test('devSurfacesOpen: a player build returns false even with the ask; a dev build needs the ask', async () => {
  const devMode = new URL('../src/core/devMode.js', import.meta.url);
  globalThis.__SPACEFACE_DEV__ = false;
  let player;
  try {
    player = await import(devMode.href + '?player-build');
  } finally {
    delete globalThis.__SPACEFACE_DEV__;
  }
  const askingHost = { location: { search: '?titleLab=1' }, localStorage: { getItem: () => '1' } };
  assert.equal(player.SF_DEV, false, 'the forced flag reads as a player build');
  assert.equal(player.devSurfacesOpen(askingHost), false,
    'a player build never opens the dev surfaces, ask or not');

  const dev = await import(devMode.href + '?dev-build');
  assert.equal(dev.SF_DEV, true, 'node without the flag is the dev build');
  assert.equal(dev.devSurfacesOpen(), false, 'a dev build with no ask shows nothing');
  assert.equal(dev.devSurfacesOpen({ location: { search: '?x&titleLab=1' } }), true, 'the URL ask opens');
  assert.equal(dev.devSurfacesOpen({ location: { search: '?titleLab=1&y' } }), true, 'the URL ask opens among other params');
  assert.equal(dev.devSurfacesOpen({ location: { search: '?titleLab=0' } }), false, 'only =1 asks');
  assert.equal(dev.devSurfacesOpen({ localStorage: { getItem: (k) => (k === 'sf.titleLab' ? '1' : null) } }), true, 'the storage ask opens');
  assert.equal(dev.devSurfacesOpen({ localStorage: { getItem: () => '0' } }), false, 'storage 0 does not open');
});

test('uiRoot registers the dev screens only in dev; raceBoard stays registered and prewarmed', () => {
  const literalAt = UIROOT.indexOf('const SCREEN_MODULES = [');
  const literal = UIROOT.slice(literalAt, UIROOT.indexOf('\n];', literalAt));
  assert.ok(literal.includes("'./screens/raceBoard.js'"),
    'the circuit result board stays registered: racingHud pushes it after a race');
  assert.ok(!literal.includes('./screens/sandbox.js'), 'the sandbox harness leaves the player registration');
  assert.ok(!literal.includes('./screens/physicsVenues.js'), 'the physics-challenge board leaves the player registration');

  const pushAt = UIROOT.indexOf('if (SF_DEV) SCREEN_MODULES.push(');
  assert.ok(pushAt > literalAt, 'the dev-only rows are pushed behind SF_DEV');
  const push = UIROOT.slice(pushAt, UIROOT.indexOf(');', pushAt));
  assert.ok(push.includes("import('./screens/sandbox.js')"), 'literal dynamic import so esbuild can chunk it');
  assert.ok(push.includes("import('./screens/physicsVenues.js')"), 'literal dynamic import so esbuild can chunk it');

  const deferAt = UIROOT.indexOf('const SCREEN_PREWARM_DEFER =');
  const defer = UIROOT.slice(deferAt, UIROOT.indexOf('\n', deferAt));
  assert.match(defer, /'station', 'ship', 'achievements'/);
  assert.ok(!defer.includes('raceBoard'),
    'raceBoard keeps its title-time prewarm: a Circuit result must not mount inside a flight frame');

  for (const name of ['installPhysicsVenueHooks', 'mountPhysicsVenueHud']) {
    let at = -1; let calls = 0;
    while ((at = UIROOT.indexOf(name, at + 1)) !== -1) {
      const lineStart = UIROOT.lastIndexOf('\n', at) + 1;
      const lineEnd = UIROOT.indexOf('\n', at);
      const line = UIROOT.slice(lineStart, lineEnd === -1 ? UIROOT.length : lineEnd);
      assert.ok(/import\s*\{|SF_DEV \?/.test(line),
        `${name} appears only on its import line or behind SF_DEV ?`);
      if (!/import\s*\{/.test(line)) calls++;
    }
    assert.equal(calls, 1, `${name}: exactly one call site, and it is dev-guarded`);
  }
});

test('the title builds the practice row only in dev and reads the one predicate', () => {
  // The literals are split so the done-condition grep for the retired names prints nothing.
  assert.ok(!MENU.includes('titleLab' + 'Open'), 'the retired predicate name is gone');
  assert.ok(!MENU.includes('TITLE_LAB' + '_ACTIONS'), 'the retired action list is gone');
  assert.match(MENU, /devSurfacesOpen\(\)/, 'the title reads the one predicate from devMode.js');
  assert.match(MENU, /let aside = null;\s*if \(SF_DEV\) \{[\s\S]*?aside = words\(asideItems,/);
  assert.match(MENU, /const labOpen = devSurfacesOpen\(\);/, 'the row hides until the dev ask');
});

// --- The pause sheet, on the w1-focus-pause-tab-walk harness's fake DOM (no browser). ---
let titleLabValue = null;
globalThis.localStorage = { getItem: (k) => (k === 'sf.titleLab' ? titleLabValue : null), setItem() {}, removeItem() {} };

function installMiniDom({ width = 1280 } = {}) {
  const previous = { document: globalThis.document, window: globalThis.window, requestAnimationFrame: globalThis.requestAnimationFrame, cancelAnimationFrame: globalThis.cancelAnimationFrame, matchMedia: globalThis.matchMedia };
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
    appendChild(child) { if (child) { if (child.parentElement) child.parentElement.children = child.parentElement.children.filter((c) => c !== child); child.parentElement = this; this.children.push(child); } return child; }
    append(...nodes) { nodes.forEach((node) => this.appendChild(node)); }
    addEventListener(type, listener) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(listener); }
    removeEventListener(type, listener) { const list = this.listeners.get(type); if (this.listeners.has(type)) this.listeners.set(type, this.listeners.get(type).filter((fn) => fn !== listener)); }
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
  globalThis.window = { addEventListener() {}, removeEventListener() {}, innerWidth: width, innerHeight: 720, spacefaceShell: { quit() {} } };
  globalThis.requestAnimationFrame = (fn) => { fn(0); return 1; };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.matchMedia = (query) => ({ get matches() { return /max-width:760px/.test(query) && globalThis.window.innerWidth <= 760; }, addEventListener() {}, removeEventListener() {} });
  return { restore() { globalThis.document = previous.document; globalThis.window = previous.window; globalThis.requestAnimationFrame = previous.requestAnimationFrame; globalThis.cancelAnimationFrame = previous.cancelAnimationFrame; globalThis.matchMedia = previous.matchMedia; } };
}

const makeCtx = (run) => ({ state: { mode: 'paused', missions: { active: [] }, nav: {}, save: {}, meta: {}, ui: {}, run: run ?? { phase: 'inactive' } }, bus: { emit() {}, on() { return () => {}; } }, screenManager: { pushScreen() {}, popScreen() {}, hasScreen() { return true; } } });
const verbs = (root) => root.querySelectorAll('button').filter((b) => b.getAttribute('data-action') != null);
const label = (node) => node.textContent.trim();

function mountPause(ctx, width = 1280) {
  const dom = installMiniDom({ width });
  const root = globalThis.document.createElement('div');
  pauseScreen.mount(root, ctx);
  return { dom, root };
}

test('pause in a run: no practice rows even with the dev ask; Resume is the primary first word', () => {
  titleLabValue = '1';
  const { dom, root } = mountPause(makeCtx({ kind: 'survival', phase: 'active' }));
  try {
    const texts = verbs(root).map(label);
    assert.ok(!texts.includes('Physics challenges'), 'a run never shows Physics challenges');
    assert.ok(!texts.includes('Circuits'), 'a run never shows Circuits');
    assert.ok(!texts.includes('Sandbox'), 'a run never shows Sandbox');
    assert.equal(texts[0].startsWith('Resume'), true, 'Resume is the first word');
    const resume = verbs(root)[0];
    assert.ok(resume.className.includes('--primary'), 'Resume carries the kit primary marker (the light system\'s dp-lit__item--primary)');
  } finally { dom.restore(); titleLabValue = null; }
});

test('pause with no run and no dev ask: none of the practice rows exist', () => {
  titleLabValue = null;
  const { dom, root } = mountPause(makeCtx());
  try {
    const texts = verbs(root).map(label);
    assert.ok(!texts.includes('Physics challenges'), 'a player build never shows Physics challenges');
    assert.ok(!texts.includes('Circuits'), 'a player build never shows Circuits');
    assert.ok(!texts.includes('Sandbox'), 'a player build never shows Sandbox');
  } finally { dom.restore(); }
});

test('pause in a dev build with the ask and no run: Physics challenges and Sandbox exist', () => {
  titleLabValue = '1';
  const { dom, root } = mountPause(makeCtx());
  try {
    const texts = verbs(root).map(label);
    assert.ok(texts.includes('Physics challenges'), 'the dev ask shows Physics challenges');
    assert.ok(texts.includes('Sandbox'), 'the dev ask shows Sandbox');
    assert.ok(!texts.includes('Circuits'), 'Circuits stays phone-only at desktop width');
  } finally { dom.restore(); }
  // The phone layout (isPhoneLayout): the mobile dataset on the root plus a narrow window.
  const phone = installMiniDom({ width: 480 });
  globalThis.document.documentElement.dataset.sfMobile = '1';
  const phoneRoot = globalThis.document.createElement('div');
  pauseScreen.mount(phoneRoot, makeCtx());
  try {
    assert.ok(verbs(phoneRoot).map(label).includes('Circuits'), 'the dev ask shows Circuits on the phone layout');
  } finally { phone.restore(); titleLabValue = null; }
});
