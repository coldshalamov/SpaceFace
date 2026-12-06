// W-1 (playtest 1325, finding 2): Tab walks every pause verb. The verbs were one kit roving list
// (one Tab stop) so Tab cycled flight-brief pin -> Resume -> pin. Now every verb is a stop in the
// order the player sees them (Resume first, the pin last), Tab wraps, Shift+Tab reverses, and the
// arrows keep their roving walk on the same focus.
import assert from 'node:assert/strict';
import test from 'node:test';

import { pauseScreen } from '../src/ui/screens/pause.js';

if (!globalThis.localStorage) {
  globalThis.localStorage = { getItem: (k) => (k === 'sf.titleLab' ? '1' : null), setItem() {}, removeItem() {} };
}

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
    removeEventListener(type, listener) { const list = this.listeners.get(type); if (list) this.listeners.set(type, list.filter((fn) => fn !== listener)); }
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

const makeCtx = () => ({ state: { mode: 'paused', missions: { active: [] }, nav: {}, save: {}, meta: {}, ui: {}, run: { phase: 'inactive' } }, bus: { emit() {}, on() { return () => {}; } }, screenManager: { pushScreen() {}, popScreen() {}, hasScreen() { return true; } } });
const verbs = (root) => root.querySelectorAll('button').filter((b) => b.getAttribute('data-action') != null);
const label = (node) => node.textContent.trim();

/** Fire a key at every listener on `target`, like the browser would, and say whether it was prevented. */
function press(target, key, { shiftKey = false } = {}) {
  const ev = { key, shiftKey, ctrlKey: false, altKey: false, metaKey: false, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {} };
  for (const fn of target.listeners.get('keydown') || []) fn(ev);
  return ev;
}

function mountWithPin(width) {
  const dom = installMiniDom({ width });
  const root = globalThis.document.createElement('div');
  const ctx = makeCtx();
  pauseScreen.mount(root, ctx);
  // The flight-brief pin: the tracked contract's entity link (innerHTML is not parsed by the shim).
  const pin = globalThis.document.createElement('span');
  pin.setAttribute('role', 'link'); pin.setAttribute('tabindex', '0'); pin.textContent = 'Contract 47-A';
  root.querySelector('.sf-pause-brief').append(pin);
  pauseScreen.onShow(ctx);
  return { dom, root, pin };
}

for (const width of [1280, 700]) {
  test(`pause at ${width}: Tab visits Resume, every verb top to bottom, then the pin, then wraps to Resume`, () => {
    const { dom, root, pin } = mountWithPin(width);
    try {
      const all = verbs(root);
      assert.ok(all.length >= 8, 'the sheet carries its whole verb list');
      assert.equal(label(all[0]).startsWith('Resume'), true);
      assert.equal(globalThis.document.activeElement, all[0], 'focus lands on Resume when the sheet opens');
      assert.ok(all.every((b) => b.tabIndex === 0), 'no verb is parked out of the Tab order');
      const seen = [globalThis.document.activeElement];
      for (let i = 0; i < all.length; i++) {
        const ev = press(root, 'Tab');
        assert.ok(ev.defaultPrevented, 'the sheet owns Tab');
        seen.push(globalThis.document.activeElement);
      }
      assert.deepEqual(seen.slice(0, all.length), all, 'every verb, in the order the player sees');
      assert.equal(seen[all.length], pin, 'the flight-brief pin is last');
      press(root, 'Tab');
      assert.equal(globalThis.document.activeElement, all[0], 'Tab from the last stop wraps to Resume');
    } finally { dom.restore(); }
  });

  test(`pause at ${width}: Shift+Tab reverses, wrapping from Resume to the pin`, () => {
    const { dom, root, pin } = mountWithPin(width);
    try {
      const all = verbs(root);
      assert.equal(globalThis.document.activeElement, all[0]);
      press(root, 'Tab', { shiftKey: true });
      assert.equal(globalThis.document.activeElement, pin, 'Shift+Tab from Resume wraps to the last stop');
      press(root, 'Tab', { shiftKey: true });
      assert.equal(globalThis.document.activeElement, all[all.length - 1]);
      press(root, 'Tab', { shiftKey: true });
      assert.equal(globalThis.document.activeElement, all[all.length - 2]);
      press(root, 'Tab');
      assert.equal(globalThis.document.activeElement, all[all.length - 1], 'Tab undoes Shift+Tab');
    } finally { dom.restore(); }
  });
}

test('pause: focus that is outside the sheet comes back in at Resume on Tab and the pin on Shift+Tab', () => {
  const { dom, root, pin } = mountWithPin(1280);
  try {
    const all = verbs(root);
    globalThis.document.activeElement = globalThis.document.body;
    press(root, 'Tab');
    assert.equal(globalThis.document.activeElement, all[0]);
    globalThis.document.activeElement = globalThis.document.body;
    press(root, 'Tab', { shiftKey: true });
    assert.equal(globalThis.document.activeElement, pin);
  } finally { dom.restore(); }
});

test('pause: arrows still step the roving list on the same focus Tab uses', () => {
  const { dom, root } = mountWithPin(700);
  try {
    const all = verbs(root);
    const list = root.querySelector('.sf-pause-words');
    globalThis.document.activeElement = all[0];
    press(list, 'ArrowDown');
    assert.equal(globalThis.document.activeElement, all[1], 'ArrowDown walks to the next verb');
    press(root, 'Tab');
    assert.equal(globalThis.document.activeElement, all[2], 'Tab continues from where the arrow left focus');
    press(list, 'ArrowUp');
    assert.equal(globalThis.document.activeElement, all[1], 'ArrowUp walks back');
  } finally { dom.restore(); }
});

test('pause: a remount does not stack Tab handlers (one Tab is one step)', () => {
  const { dom, root } = mountWithPin(1280);
  try {
    pauseScreen.mount(root, makeCtx());
    const all = verbs(root);
    globalThis.document.activeElement = all[0];
    press(root, 'Tab');
    assert.equal(globalThis.document.activeElement, all[1]);
  } finally { dom.restore(); }
});
