// Focus lifecycle on toast dismiss/expire and modal pop/removal.
// Acceptance: UIUX-FOCUS-LIFECYCLE-IMPL-001
import assert from 'node:assert/strict';
import { createToasts } from '../src/ui/toasts.js';
import { createScreenManager } from '../src/ui/screenManager.js';
import { createGameState } from '../src/core/gameState.js';
import { enterPhotoForTest, exitPhotoForTest } from './helpers/photoPresentation.mjs';

function installDom() {
  const elements = new Map();
  class FakeClassList {
    constructor() { this.values = new Set(); }
    add(...values) { values.forEach((v) => this.values.add(v)); }
    remove(...values) { values.forEach((v) => this.values.delete(v)); }
    toggle(value, force) {
      if (force === undefined) force = !this.values.has(value);
      if (force) this.values.add(value); else this.values.delete(value);
      return force;
    }
    contains(value) { return this.values.has(value); }
  }
  class FakeElement {
    constructor(tagName = 'div') {
      this.tagName = String(tagName).toUpperCase();
      this.children = [];
      this.childNodes = this.children;
      this.parentNode = null;
      this.style = {};
      this.dataset = {};
      this.classList = new FakeClassList();
      this.attributes = new Map();
      this.hidden = false;
      this.disabled = false;
      this.isConnected = true;
      this.inert = false;
      this.id = '';
      this.textContent = '';
      this._className = '';
      this._listeners = new Map();
      this.ownerDocument = null;
    }
    get className() { return this._className; }
    set className(value) {
      this._className = String(value || '');
      this.classList.values = new Set(this._className.split(/\s+/).filter(Boolean));
    }
    appendChild(child) {
      child.parentNode = this;
      child.ownerDocument = this.ownerDocument || globalThis.document || null;
      child.isConnected = this.isConnected;
      this.children.push(child);
      if (child.id) elements.set(child.id, child);
      return child;
    }
    prepend(child) {
      child.parentNode = this;
      child.ownerDocument = this.ownerDocument || globalThis.document || null;
      child.isConnected = this.isConnected;
      this.children.unshift(child);
      if (child.id) elements.set(child.id, child);
      return child;
    }
    append(...nodes) { nodes.forEach((n) => this.appendChild(n)); }
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
      child.parentNode = null;
      child.isConnected = false;
      if (document.activeElement === child) document.activeElement = document.body;
      return child;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const list = this._listeners.get(type) || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    }
    dispatchEvent(type, ev = {}) {
      const list = this._listeners.get(type) || [];
      for (const fn of list) fn({ ...ev, type, target: this, currentTarget: this });
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const c of node.children) {
          if (matchSimple(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    removeAttribute(name) { this.attributes.delete(name); }
    getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
    contains(candidate) {
      for (let n = candidate; n; n = n.parentNode) if (n === this) return true;
      return false;
    }
    focus(opts) {
      void opts;
      document.activeElement = this;
    }
    blur() {
      if (document.activeElement === this) document.activeElement = document.body;
    }
  }

  function matchSimple(el, sel) {
    // Minimal matcher for focusable selector used by screenManager/toasts.
    if (sel.includes('button') && el.tagName === 'BUTTON') return true;
    if (sel.includes('[href]') && el.getAttribute('href')) return true;
    if (sel.includes('input') && el.tagName === 'INPUT') return true;
    if (sel.includes('select') && el.tagName === 'SELECT') return true;
    if (sel.includes('textarea') && el.tagName === 'TEXTAREA') return true;
    if (sel.includes('[tabindex]') && el.getAttribute('tabindex') != null && el.getAttribute('tabindex') !== '-1') return true;
    return false;
  }

  const body = new FakeElement('body');
  const head = new FakeElement('head');
  const screens = new FakeElement('div'); screens.id = 'screens'; elements.set('screens', screens); body.appendChild(screens);
  const backdrop = new FakeElement('div'); backdrop.id = 'modal-backdrop'; elements.set('modal-backdrop', backdrop); body.appendChild(backdrop);
  const hud = new FakeElement('div'); hud.id = 'hud'; elements.set('hud', hud); body.appendChild(hud);
  const toasts = new FakeElement('div'); toasts.id = 'toasts'; elements.set('toasts', toasts); body.appendChild(toasts);
  const toastLive = new FakeElement('div'); toastLive.id = 'toast-live'; elements.set('toast-live', toastLive); body.appendChild(toastLive);

  globalThis.document = {
    body,
    head,
    documentElement: body,
    activeElement: body,
    getElementById(id) { return elements.get(id) || null; },
    createElement(tagName) {
      const el = new FakeElement(tagName);
      el.ownerDocument = globalThis.document;
      return el;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  body.ownerDocument = document;
  screens.ownerDocument = document;
  toasts.ownerDocument = document;

  globalThis.window = { innerWidth: 1920, innerHeight: 1080, addEventListener() {}, removeEventListener() {} };
  globalThis.requestAnimationFrame = (cb) => { cb(0); return 1; };
  globalThis.cancelAnimationFrame = () => {};
  let now = 1000;
  globalThis.performance = { now: () => now };
  return {
    body, screens, toasts, toastLive, elements,
    advance(ms) { now += ms; },
    setNow(v) { now = v; },
    button(id, label = id) {
      const b = document.createElement('button');
      b.id = id;
      b.textContent = label;
      body.appendChild(b);
      return b;
    },
  };
}

function makeBus() {
  const handlers = new Map();
  return {
    on(ev, fn) {
      if (!handlers.has(ev)) handlers.set(ev, []);
      handlers.get(ev).push(fn);
    },
    emit(ev, payload) {
      for (const fn of (handlers.get(ev) || [])) fn(payload);
    },
  };
}

// ── Toast focus restore ─────────────────────────────────────────────────────

{
  const dom = installDom();
  const bus = makeBus();
  const opener = dom.button('opener', 'Open');
  opener.focus();
  assert.equal(document.activeElement, opener, 'fixture starts on opener');

  const toasts = createToasts({ bus });
  const focusBeforePush = document.activeElement;
  toasts.push({ text: 'Alpha', kind: 'info', ttl: 5 });
  toasts.push({ text: 'Beta', kind: 'info', ttl: 5 });
  assert.equal(document.activeElement, focusBeforePush, 'toast arrival must not steal focus');

  const toastEls = dom.toasts.children.filter((c) => c.classList.contains('sf-toast'));
  assert.equal(toastEls.length, 2, 'two toasts rendered');
  // newest first (prepend)
  const beta = toastEls[0];
  const alpha = toastEls[1];

  // Simulate keyboard entry into the feed: focusin from opener → beta.
  dom.toasts.dispatchEvent('focusin', { relatedTarget: opener });
  beta.focus();
  assert.equal(document.activeElement, beta);

  // Keyboard dismiss focused toast → nearest remaining (alpha).
  beta.dispatchEvent('keydown', { key: 'Enter', preventDefault() {} });
  // dismiss is bound via addEventListener; invoke the keydown handler path:
  // Fake dispatchEvent calls listeners — keydown listener checks Enter/Space.
  assert.equal(document.activeElement, alpha, 'dismissed focused toast restores nearest remaining toast');

  // Dismiss last focused toast → previous external control.
  alpha.focus();
  alpha.dispatchEvent('keydown', { key: ' ', preventDefault() {} });
  assert.equal(document.activeElement, opener, 'last toast dismiss restores previous control, not body');
  assert.notEqual(document.activeElement, document.body, 'must not drop silently to body');
}

{
  // Expire path: focused toast times out → nearest remaining.
  const dom = installDom();
  const bus = makeBus();
  const opener = dom.button('expire-opener', 'Opener');
  opener.focus();
  const toasts = createToasts({ bus });
  toasts.push({ text: 'One', kind: 'info', ttl: 10 }); // long-lived older
  toasts.push({ text: 'Two', kind: 'info', ttl: 1 });  // newest expires first
  const toastEls = dom.toasts.children.filter((c) => c.classList.contains('sf-toast'));
  const newest = toastEls[0];
  const older = toastEls[1];
  dom.toasts.dispatchEvent('focusin', { relatedTarget: opener });
  newest.focus();
  dom.advance(1100);
  toasts.tick();
  assert.equal(document.activeElement, older, 'expired focused toast restores nearest remaining');
}

{
  const dom = installDom();
  const bus = makeBus();
  const state = createGameState(8);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let pauseBtn = null;
  mgr.register({
    id: 'pause',
    mount(el) {
      pauseBtn = document.createElement('button');
      pauseBtn.id = 'pause-resume-2';
      pauseBtn.textContent = 'Resume';
      el.appendChild(pauseBtn);
    },
  });
  mgr.pushScreen('pause');

  const ghost = dom.button('ghost', 'Ghost');
  ghost.focus();
  const toasts = createToasts({ bus });
  toasts.push({ text: 'Only', kind: 'info', ttl: 4 });
  const toastEl = dom.toasts.children.find((c) => c.classList.contains('sf-toast'));
  // Enter toast feed from ghost, then disconnect ghost so restore must use active screen.
  dom.toasts.dispatchEvent('focusin', { relatedTarget: ghost });
  toastEl.focus();
  ghost.isConnected = false;
  ghost.parentNode = null;
  toastEl.dispatchEvent('keydown', { key: 'Enter', preventDefault() {} });
  assert.equal(document.activeElement, pauseBtn, 'invalid previous control falls back to active screen focusable');
  assert.notEqual(document.activeElement, document.body);
}

// ── Modal pop focus restore ─────────────────────────────────────────────────

{
  installDom();
  const bus = makeBus();
  const state = createGameState(9);
  state.mode = 'loading';
  const mgr = createScreenManager({ state, bus });
  let equipmentButton;
  let hidden = 0;
  mgr.register({ id: 'crucible', mount() {} });
  mgr.register({
    id: 'crucibleDraft',
    mount(el) {
      equipmentButton = document.createElement('button');
      el.appendChild(equipmentButton);
    },
    onHide() { hidden++; },
  });
  mgr.pushScreen('crucible');
  mgr.pushScreen('crucibleDraft');
  equipmentButton.focus();

  mgr.closeAll({ keepTopId: 'crucibleDraft' });
  assert.equal(mgr.top(), 'crucibleDraft');
  assert.equal(document.activeElement, equipmentButton);
  assert.equal(hidden, 0);
  mgr.popScreen();
  assert.equal(mgr.top(), null, 'leaving equipment must not return to the launch menu');
  assert.equal(hidden, 1);
}

{
  const dom = installDom();
  const bus = makeBus();
  const state = createGameState(9);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });

  let pauseA = null;
  let resume = null;
  let settingsB = null;
  mgr.register({
    id: 'pause',
    mount(el) {
      pauseA = document.createElement('button');
      pauseA.id = 'pause-a';
      pauseA.textContent = 'Settings';
      el.appendChild(pauseA);
      resume = document.createElement('button');
      resume.id = 'pause-other';
      resume.textContent = 'Resume';
      el.appendChild(resume);
    },
    onShow() { resume.focus(); },
  });
  mgr.register({
    id: 'settings',
    mount(el) {
      settingsB = document.createElement('button');
      settingsB.id = 'settings-back';
      settingsB.textContent = 'Back';
      el.appendChild(settingsB);
    },
  });

  mgr.pushScreen('pause');
  assert.equal(document.activeElement, resume, 'the opening screen can choose its own default');
  pauseA.focus();
  mgr.pushScreen('settings');
  assert.equal(document.activeElement, settingsB, 'nested push focuses new screen');

  mgr.popScreen();
  assert.equal(document.activeElement, pauseA, 'pop restores the opener even when onShow chose a default');

  mgr.register({ id: 'help', mount() {} });
  mgr.pushScreen('settings');
  mgr.pushScreen('help');
  mgr.pushScreen('pause');
  assert.equal(document.activeElement, pauseA, 'returning through a link restores the original opener');
  mgr.pushScreen('settings');
  mgr.replaceScreen('pause');
  assert.equal(document.activeElement, pauseA, 'replace with parent reveals it and restores focus');
  mgr.pushScreen('pause');
  mgr.popScreen();
  assert.equal(mgr.top(), null, 'one Back leaves pause after a circular link or repeated request');
}

{
  // replaceScreen to the screen below the popped top must reveal it in place:
  // it is the stack top but not showing (covered at push, onHide already ran), so a
  // plain re-push early-return would strand a blank modal (display:none + inert).
  installDom();
  const bus = makeBus();
  const state = createGameState(19);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let alphaRoot = null;
  let betaRoot = null;
  const counts = { alphaShow: 0, alphaHide: 0, betaShow: 0, betaHide: 0 };
  mgr.register({
    id: 'alpha',
    mount(el) { alphaRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { counts.alphaShow++; },
    onHide() { counts.alphaHide++; },
  });
  mgr.register({
    id: 'beta',
    mount(el) { betaRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { counts.betaShow++; },
    onHide() { counts.betaHide++; },
  });
  mgr.pushScreen('alpha');
  mgr.pushScreen('beta');
  mgr.replaceScreen('alpha');
  assert.equal(mgr.top(), 'alpha', 'replace to below keeps the below screen on top');
  assert.equal(state.ui.screenStack.length, 1, 'replace to below adds no duplicate stack entry');
  assert.equal(alphaRoot.style.display, 'flex', 'revealed screen below is displayed, not a blank modal');
  assert.equal(alphaRoot.inert, false, 'revealed screen below is interactive');
  assert.equal(alphaRoot.getAttribute('aria-hidden'), null, 'revealed screen below leaves aria-hidden');
  assert.equal(betaRoot.style.display, 'none', 'replaced screen stays hidden');
  assert.equal(betaRoot.inert, true, 'replaced screen stays inert');
  assert.deepEqual(counts, { alphaShow: 2, alphaHide: 1, betaShow: 1, betaHide: 1 },
    'below screen shows exactly once on reveal; each hide delivered once');
  // A genuinely-showing top re-push remains an exact no-op.
  mgr.pushScreen('alpha');
  assert.equal(state.ui.screenStack.length, 1, 're-push of showing top adds no stack entry');
  assert.equal(counts.alphaShow, 2, 're-push of showing top does not replay onShow');
  mgr.popScreen();
  assert.equal(mgr.top(), null, 'one Back leaves the revealed screen');
  assert.equal(counts.alphaHide, 2, 'revealed screen hides exactly once on pop');
}

{
  // Same hole via a preset stack: the top entry exists but the screen was never
  // built or shown through the manager — pushing it must build and reveal it once.
  installDom();
  const bus = makeBus();
  const state = createGameState(20);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let gammaRoot = null;
  let gammaShow = 0;
  mgr.register({
    id: 'gamma',
    mount(el) { gammaRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { gammaShow++; },
  });
  state.ui.screenStack.push('gamma');
  mgr.pushScreen('gamma');
  assert.equal(mgr.top(), 'gamma', 'preset top stays top');
  assert.equal(state.ui.screenStack.length, 1, 'preset reveal adds no duplicate stack entry');
  assert.equal(gammaRoot.style.display, 'flex', 'preset top is built and displayed');
  assert.equal(gammaRoot.inert, false, 'preset top is interactive');
  assert.equal(gammaShow, 1, 'preset top shows exactly once');
  mgr.pushScreen('gamma');
  assert.equal(gammaShow, 1, 'second push of the now-showing preset top is a no-op');
}

{
  // An onHide hook that re-pushes its OWN still-top screen (the re-push pattern
  // closeAll explicitly tolerates) must not be mistaken for a covered top: the
  // outer pop is taking it off-stack, so revealing it mid-hide would strand
  // shown=true on a hidden screen and the next real push would skip onShow.
  installDom();
  const bus = makeBus();
  const state = createGameState(21);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let selfishRoot = null;
  let selfishShow = 0;
  let selfishHide = 0;
  let repushed = false;
  mgr.register({
    id: 'selfish',
    mount(el) { selfishRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { selfishShow++; },
    onHide() {
      selfishHide++;
      if (!repushed) { repushed = true; mgr.pushScreen('selfish'); }
    },
  });
  mgr.pushScreen('selfish');
  assert.equal(selfishShow, 1, 'first showing fires onShow once');
  mgr.popScreen();
  assert.equal(mgr.top(), null, 'outer pop completes despite the hook self-re-push');
  assert.equal(state.ui.screenStack.length, 0, 'hook self-re-push adds no stack entry');
  assert.equal(selfishRoot.style.display, 'none', 'popped screen is hidden after the pop');
  assert.equal(selfishRoot.inert, true, 'popped screen is inert after the pop');
  assert.equal(selfishShow, 1, 'hook self-re-push does not fire a spurious onShow');
  assert.equal(selfishHide, 1, 'onHide delivered exactly once');
  mgr.pushScreen('selfish');
  assert.equal(mgr.top(), 'selfish', 'next ordinary push opens the screen again');
  assert.equal(selfishShow, 2, 'next ordinary push fires onShow exactly once (no zombie skip)');
  assert.equal(selfishRoot.style.display, 'flex', 'reopened screen is displayed');
  assert.equal(selfishRoot.inert, false, 'reopened screen is interactive');
}

{
  // R-a: A.onHide replaces A with A (nested replace during an outer pop). The
  // nested show inside the hook must be suppressed while A is hiding; the outer
  // pop then takes A off-stack and reveals X exactly once. A zombie A
  // (shown=true off-stack) would make the next ordinary push skip onShow.
  installDom();
  const bus = makeBus();
  const state = createGameState(22);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let xRoot = null;
  let aRoot = null;
  const c = { xShow: 0, xHide: 0, aShow: 0, aHide: 0 };
  let replaced = false;
  mgr.register({
    id: 'xray',
    mount(el) { xRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.xShow++; },
    onHide() { c.xHide++; },
  });
  mgr.register({
    id: 'alpha',
    mount(el) { aRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.aShow++; },
    onHide() {
      c.aHide++;
      if (!replaced) { replaced = true; mgr.replaceScreen('alpha'); }
    },
  });
  mgr.pushScreen('xray');
  mgr.pushScreen('alpha');
  mgr.popScreen();
  assert.equal(mgr.top(), 'xray', 'outer pop ends on X after hook replace');
  assert.equal(state.ui.screenStack.length, 1, 'only X remains on the stack');
  assert.equal(c.aShow, 1, 'nested show inside onHide suppressed (no spurious onShow)');
  assert.equal(c.aHide, 1, 'A onHide delivered exactly once despite nested replace');
  assert.equal(c.xShow, 2, 'X revealed exactly once by the outer pop');
  assert.equal(c.xHide, 1, 'X onHide only from being covered');
  assert.equal(aRoot.style.display, 'none', 'A hidden off-stack after outer pop');
  assert.equal(aRoot.inert, true, 'A inert off-stack after outer pop');
  assert.equal(xRoot.style.display, 'flex', 'X displayed as top');
  assert.equal(xRoot.inert, false, 'X interactive as top');
  mgr.pushScreen('alpha');
  assert.equal(c.aShow, 2, 'next ordinary push of A fires onShow exactly once (no zombie skip)');
  assert.equal(aRoot.style.display, 'flex', 'A displayed on reopen');
  assert.equal(mgr.top(), 'alpha', 'A back on top');
}

{
  // R-b: A.onHide pops A itself during an outer pop. The inner pop reveals X;
  // the outer pop must then NOT pop again (it would silently take X off-stack,
  // shown=true, onHide never fired — a zombie below).
  installDom();
  const bus = makeBus();
  const state = createGameState(23);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let xRoot = null;
  let aRoot = null;
  const c = { xShow: 0, xHide: 0, aShow: 0, aHide: 0 };
  let selfPopped = false;
  mgr.register({
    id: 'xray',
    mount(el) { xRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.xShow++; },
    onHide() { c.xHide++; },
  });
  mgr.register({
    id: 'alpha',
    mount(el) { aRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.aShow++; },
    onHide() {
      c.aHide++;
      if (!selfPopped) { selfPopped = true; mgr.popScreen(); }
    },
  });
  mgr.pushScreen('xray');
  mgr.pushScreen('alpha');
  mgr.popScreen();
  assert.equal(mgr.top(), 'xray', 'outer pop does not double-pop after hook self-pop');
  assert.equal(state.ui.screenStack.length, 1, 'X remains on the stack');
  assert.equal(c.xShow, 2, 'X revealed exactly once by the inner pop');
  assert.equal(c.xHide, 1, 'X onHide only from being covered; outer pop never hid it');
  assert.equal(c.aHide, 1, 'A onHide delivered exactly once');
  assert.equal(xRoot.style.display, 'flex', 'X displayed as top');
  assert.equal(xRoot.inert, false, 'X interactive as top');
  assert.equal(aRoot.style.display, 'none', 'A hidden off-stack');
  mgr.popScreen();
  assert.equal(mgr.top(), null, 'following pop exits X cleanly (focusStack aligned)');
  assert.equal(c.xHide, 2, 'X hides exactly once on its own pop');
}

{
  // Depth-2 hook navigation during push: [X,P] shown P; P.onHide pushes B;
  // B.onHide (fired by pushScreen's re-read when it hides B) self-pops B,
  // revealing P again. The re-read must loop: P gets its SECOND onHide before
  // C covers it, or P is a covered zombie (shown=true under C) and the later
  // reveal of P skips onShow.
  installDom();
  const bus = makeBus();
  const state = createGameState(24);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let xRoot = null;
  let pRoot = null;
  let bRoot = null;
  let cRoot = null;
  const c = { xShow: 0, xHide: 0, pShow: 0, pHide: 0, bShow: 0, bHide: 0, cShow: 0, cHide: 0 };
  let pPushedB = false;
  let bSelfPopped = false;
  mgr.register({
    id: 'xray',
    mount(el) { xRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.xShow++; },
    onHide() { c.xHide++; },
  });
  mgr.register({
    id: 'papa',
    mount(el) { pRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.pShow++; },
    onHide() {
      c.pHide++;
      if (!pPushedB) { pPushedB = true; mgr.pushScreen('bravo'); }
    },
  });
  mgr.register({
    id: 'bravo',
    mount(el) { bRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.bShow++; },
    onHide() {
      c.bHide++;
      if (!bSelfPopped) { bSelfPopped = true; mgr.popScreen(); }
    },
  });
  mgr.register({
    id: 'charlie',
    mount(el) { cRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.cShow++; },
    onHide() { c.cHide++; },
  });
  mgr.pushScreen('xray');
  mgr.pushScreen('papa');
  mgr.pushScreen('charlie');
  assert.equal(c.pHide, 2, 'P second onHide fired before C covers it (no covered zombie)');
  assert.equal(c.pShow, 2, 'P re-shown once inside B self-pop, then hidden by the loop');
  assert.equal(pRoot.style.display, 'none', 'P hidden under C');
  assert.equal(pRoot.inert, true, 'P inert under C');
  assert.equal(c.bShow, 1, 'B shown once (by P hook push)');
  assert.equal(c.bHide, 1, 'B hidden once (by re-read)');
  assert.equal(bRoot.style.display, 'none', 'B hidden off-stack');
  assert.equal(c.cShow, 1, 'C shown exactly once');
  assert.equal(mgr.top(), 'charlie', 'C on top');
  assert.deepEqual(state.ui.screenStack, ['xray', 'papa', 'charlie'], 'stack exact, B off-stack');
  mgr.popScreen();
  assert.equal(c.pShow, 3, 'reveal of P after C pop fires onShow exactly once more (no zombie skip)');
  assert.equal(pRoot.style.display, 'flex', 'P displayed after reveal');
  assert.equal(pRoot.inert, false, 'P interactive after reveal');
  mgr.pushScreen('bravo');
  assert.equal(c.bShow, 2, 'B next real push fires onShow (not zombie-skipped)');
  assert.equal(bRoot.style.display, 'flex', 'B displayed on reopen');
}

{
  // Build-fail twin of the depth-2 trace: C's mount throws. The restore must
  // re-show the ACTUAL top at fail time (P), never B (off-stack after its
  // self-pop — showing it there strands shown=true on a hidden screen).
  installDom();
  const bus = makeBus();
  const state = createGameState(25);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let pRoot = null;
  let bRoot = null;
  const c = { pShow: 0, pHide: 0, bShow: 0, bHide: 0 };
  let pPushedB = false;
  let bSelfPopped = false;
  mgr.register({
    id: 'papa',
    mount(el) { pRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.pShow++; },
    onHide() {
      c.pHide++;
      if (!pPushedB) { pPushedB = true; mgr.pushScreen('bravo'); }
    },
  });
  mgr.register({
    id: 'bravo',
    mount(el) { bRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.bShow++; },
    onHide() {
      c.bHide++;
      if (!bSelfPopped) { bSelfPopped = true; mgr.popScreen(); }
    },
  });
  mgr.register({
    id: 'charlie',
    mount(el) { el.appendChild(document.createElement('button')); throw new Error('forced mount failure'); },
    onShow() { c.pShow += 100; },
  });
  mgr.pushScreen('papa');
  const pushed = mgr.pushScreen('charlie');
  assert.equal(pushed, false, 'throwing mount reports false');
  assert.equal(mgr.top(), 'papa', 'actual top remains papa after failed push');
  assert.equal(c.pHide, 2, 'P hidden twice (cover attempt + loop re-hide after reveal)');
  assert.equal(c.pShow, 3, 'actual top P re-shown by fail restore');
  assert.equal(pRoot.style.display, 'flex', 'P displayed after failed push');
  assert.equal(c.bShow, 1, 'off-stack B never re-shown by fail restore');
  assert.equal(c.bHide, 1, 'B hidden once by re-read');
  mgr.pushScreen('bravo');
  assert.equal(c.bShow, 2, 'B next real push fires onShow (no zombie from fail restore)');
}

{
  // M2: P.onHide pushes the TARGET charlie itself; the outer push must dedupe
  // against the nested showing instead of stacking a second charlie entry
  // (two pops to exit, swapped openers).
  installDom();
  const bus = makeBus();
  const state = createGameState(26);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let pRoot = null;
  let cRoot = null;
  const c = { pShow: 0, pHide: 0, cShow: 0, cHide: 0 };
  let pushedC = false;
  mgr.register({
    id: 'xray',
    mount(el) { el.appendChild(document.createElement('button')); },
  });
  mgr.register({
    id: 'papa',
    mount(el) { pRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.pShow++; },
    onHide() {
      c.pHide++;
      if (!pushedC) { pushedC = true; mgr.pushScreen('charlie'); }
    },
  });
  mgr.register({
    id: 'charlie',
    mount(el) { cRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.cShow++; },
    onHide() { c.cHide++; },
  });
  mgr.pushScreen('xray');
  mgr.pushScreen('papa');
  mgr.pushScreen('charlie');
  assert.deepEqual(state.ui.screenStack, ['xray', 'papa', 'charlie'], 'single charlie entry (deduped)');
  assert.equal(c.cShow, 1, 'charlie onShow exactly once (nested showing reused)');
  assert.equal(mgr.top(), 'charlie', 'charlie on top');
  assert.equal(cRoot.style.display, 'flex', 'charlie displayed');
  mgr.popScreen();
  assert.equal(mgr.top(), 'papa', 'ONE pop exits charlie to papa (no duplicate entry)');
  assert.equal(c.pShow, 2, 'papa reshown exactly once on reveal');
  assert.equal(pRoot.style.display, 'flex', 'papa displayed after pop');
}

{
  // M3: P.onHide empties the stack via closeAll (one-shot) and charlie's mount
  // throws. Fail restore must show nothing (no off-stack papa zombie).
  installDom();
  const bus = makeBus();
  const state = createGameState(27);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let pRoot = null;
  const c = { pShow: 0, pHide: 0, xHide: 0 };
  let closedAll = false;
  mgr.register({
    id: 'xray',
    mount(el) { el.appendChild(document.createElement('button')); },
    onHide() { c.xHide++; },
  });
  mgr.register({
    id: 'papa',
    mount(el) { pRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.pShow++; },
    onHide() {
      c.pHide++;
      if (!closedAll) { closedAll = true; mgr.closeAll(); }
    },
  });
  mgr.register({
    id: 'charlie',
    mount(el) { el.appendChild(document.createElement('button')); throw new Error('forced mount failure'); },
  });
  mgr.pushScreen('xray');
  mgr.pushScreen('papa');
  const pushed = mgr.pushScreen('charlie');
  assert.equal(pushed, false, 'throwing mount reports false');
  assert.equal(mgr.top(), null, 'stack emptied by hook closeAll stays empty');
  assert.equal(state.ui.screenStack.length, 0, 'no zombie stack entry');
  assert.equal(c.pShow, 1, 'fail restore shows nothing off-stack (papa onShow unchanged)');
  assert.equal(c.pHide, 1, 'papa onHide exactly once');
  assert.equal(c.xHide, 1, 'xray onHide only from being covered');
  mgr.pushScreen('papa');
  assert.equal(c.pShow, 2, 'reopen papa fires onShow exactly once (no zombie skip)');
  assert.equal(pRoot.style.display, 'flex', 'papa displayed on reopen');
}

{
  // M4: closeAll where P.onHide pushes bravo (one-shot). The blind pop must not
  // discard shown bravo without its onHide; identity removal splices papa and
  // the loop then closes bravo normally.
  installDom();
  const bus = makeBus();
  const state = createGameState(28);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let bRoot = null;
  const c = { pHide: 0, bShow: 0, bHide: 0, xHide: 0 };
  let pushedB = false;
  mgr.register({
    id: 'xray',
    mount(el) { el.appendChild(document.createElement('button')); },
    onHide() { c.xHide++; },
  });
  mgr.register({
    id: 'papa',
    mount(el) { el.appendChild(document.createElement('button')); },
    onHide() {
      c.pHide++;
      if (!pushedB) { pushedB = true; mgr.pushScreen('bravo'); }
    },
  });
  mgr.register({
    id: 'bravo',
    mount(el) { bRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.bShow++; },
    onHide() { c.bHide++; },
  });
  mgr.pushScreen('xray');
  mgr.pushScreen('papa');
  mgr.closeAll();
  assert.equal(mgr.top(), null, 'closeAll ends empty');
  assert.equal(state.ui.screenStack.length, 0, 'no retained stack entries');
  assert.equal(c.bHide, 1, 'bravo received onHide (not blind-popped while shown)');
  assert.equal(c.pHide, 1, 'papa onHide exactly once');
  assert.equal(c.xHide, 1, 'xray onHide only from being covered');
  mgr.pushScreen('bravo');
  assert.equal(c.bShow, 2, 'bravo next push fires onShow (no zombie skip)');
  assert.equal(bRoot.style.display, 'flex', 'bravo displayed on reopen');
}

{
  // M1: unconditional toggle hooks (P.onHide→push B, B.onHide→push P). Pre-seen-set
  // this looped forever (stack +1/iteration); the seen-set must terminate it,
  // degrading to the last-seen covered state with charlie shown once on top.
  // (Never run this block against pre-fix code unbounded — it hangs by design.)
  installDom();
  const bus = makeBus();
  const state = createGameState(29);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let pRoot = null;
  let cRoot = null;
  let cShow = 0;
  mgr.register({
    id: 'xray',
    mount(el) { el.appendChild(document.createElement('button')); },
  });
  mgr.register({
    id: 'papa',
    mount(el) { pRoot = el; el.appendChild(document.createElement('button')); },
    onHide() { mgr.pushScreen('bravo'); },
  });
  mgr.register({
    id: 'bravo',
    mount(el) { el.appendChild(document.createElement('button')); },
    onHide() { mgr.pushScreen('papa'); },
  });
  mgr.register({
    id: 'charlie',
    mount(el) { cRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { cShow++; },
  });
  mgr.pushScreen('xray');
  mgr.pushScreen('papa');
  mgr.pushScreen('charlie');
  assert.equal(mgr.top(), 'charlie', 'toggle push terminates with charlie on top');
  assert.equal(cShow, 1, 'charlie shown exactly once');
  assert.equal(cRoot.style.display, 'flex', 'charlie displayed');
  assert.equal(pRoot.style.display, 'none', 'toggled papa left covered-hidden (degraded, not hanging)');
}

{
  // F1 twin: charlie's MOUNT empties the stack (closeAll) and then throws.
  // Loop-stable restoreRec=P must not be shown at fail time — P is off-stack,
  // showing it strands shown=true and the reopen below would skip onShow.
  installDom();
  const bus = makeBus();
  const state = createGameState(30);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let pRoot = null;
  const c = { pShow: 0, pHide: 0, xHide: 0 };
  mgr.register({
    id: 'xray',
    mount(el) { el.appendChild(document.createElement('button')); },
    onHide() { c.xHide++; },
  });
  mgr.register({
    id: 'papa',
    mount(el) { pRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.pShow++; },
    onHide() { c.pHide++; },
  });
  mgr.register({
    id: 'charlie',
    mount(el) { el.appendChild(document.createElement('button')); mgr.closeAll(); throw new Error('forced mount failure'); },
  });
  mgr.pushScreen('xray');
  mgr.pushScreen('papa');
  const pushed = mgr.pushScreen('charlie');
  assert.equal(pushed, false, 'throwing mount reports false');
  assert.equal(mgr.top(), null, 'mount closeAll emptied the stack');
  assert.equal(state.ui.screenStack.length, 0, 'stack stays empty after failed push');
  assert.equal(c.pShow, 1, 'fail restore shows nothing off-stack (papa onShow unchanged)');
  assert.equal(c.pHide, 1, 'papa onHide exactly once');
  mgr.pushScreen('papa');
  assert.equal(c.pShow, 2, 'reopen papa fires onShow exactly once (no zombie skip)');
  assert.equal(pRoot.style.display, 'flex', 'papa displayed on reopen');
}

{
  // M1 (round 7): duplicate-entry stack [alpha,bravo,alpha] from ordinary
  // pushes (no hook navigation). closeAll must empty EVERY entry — an id-keyed
  // seen-set retains the bottom alpha displayed but never shown (dead modal).
  installDom();
  const bus = makeBus();
  const state = createGameState(31);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let aRoot = null;
  const c = { aShow: 0, aHide: 0, bShow: 0, bHide: 0 };
  mgr.register({
    id: 'alpha',
    mount(el) { aRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.aShow++; },
    onHide() { c.aHide++; },
  });
  mgr.register({
    id: 'bravo',
    mount(el) { el.appendChild(document.createElement('button')); },
    onShow() { c.bShow++; },
    onHide() { c.bHide++; },
  });
  mgr.pushScreen('alpha');
  mgr.pushScreen('bravo');
  mgr.pushScreen('alpha');
  assert.deepEqual(state.ui.screenStack, ['alpha', 'bravo', 'alpha'], 'duplicate-entry stack shape');
  mgr.closeAll();
  assert.equal(mgr.top(), null, 'closeAll empties duplicate-entry stack fully');
  assert.equal(state.ui.screenStack.length, 0, 'no retained bottom alpha entry');
  assert.equal(aRoot.style.display, 'none', 'alpha not flex-retained as dead modal');
  assert.equal(aRoot.inert, true, 'alpha inert after closeAll');
  assert.equal(c.aShow, 2, 'alpha shown twice (initial + second push)');
  assert.equal(c.aHide, 2, 'alpha hidden twice (cover + close)');
  mgr.pushScreen('alpha');
  assert.equal(c.aShow, 3, 'reopen alpha fires onShow (no zombie skip)');
  assert.equal(aRoot.style.display, 'flex', 'alpha displayed on reopen');
}

{
  // M2 (round 7): charlie mount#1 pushes charlie itself (nested mount#2
  // succeeds and shows el2), then throws. Outer build must not null the shared
  // record out from under el2: pop must hide el2 (not leave it flex zombie over
  // the revealed papa) and repush must show charlie again.
  installDom();
  const bus = makeBus();
  const state = createGameState(32);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let pRoot = null;
  let cEl2 = null;
  let cMounts = 0;
  const c = { pShow: 0, cShow: 0, cHide: 0 };
  mgr.register({
    id: 'papa',
    mount(el) { pRoot = el; el.appendChild(document.createElement('button')); },
    onShow() { c.pShow++; },
  });
  mgr.register({
    id: 'charlie',
    mount(el) {
      cMounts++;
      if (cMounts === 2) cEl2 = el;
      el.appendChild(document.createElement('button'));
      if (cMounts === 1) {
        mgr.pushScreen('charlie');
        throw new Error('mount#1 failure after nested push');
      }
    },
    onShow() { c.cShow++; },
    onHide() { c.cHide++; },
  });
  mgr.pushScreen('papa');
  mgr.pushScreen('charlie');
  assert.equal(mgr.top(), 'charlie', 'nested mount showing survives outer mount throw');
  assert.equal(c.cShow, 1, 'charlie shown exactly once (nested, no double-show)');
  assert.equal(cEl2.style.display, 'flex', 'nested element displayed');
  assert.equal(cEl2.inert, false, 'nested element interactive');
  mgr.popScreen();
  assert.equal(mgr.top(), 'papa', 'pop exits charlie to papa');
  assert.equal(cEl2.style.display, 'none', 'charlie element NOT flex-retained zombie over papa');
  assert.equal(cEl2.inert, true, 'charlie element inert after pop');
  assert.equal(pRoot.style.display, 'flex', 'papa flex revealed');
  assert.equal(c.cHide, 1, 'charlie hidden exactly once on pop');
  mgr.pushScreen('charlie');
  assert.equal(c.cShow, 2, 'repush charlie fires onShow again (not permanently dead)');
  assert.equal(cEl2.style.display, 'flex', 'charlie displayed on repush');
  assert.equal(mgr.top(), 'charlie', 'charlie back on top');
}

{
  // Invalid opener (disconnected) → deterministic first focusable in exposed screen.
  const dom = installDom();
  const bus = makeBus();
  const state = createGameState(10);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });

  let first = null;
  let second = null;
  mgr.register({
    id: 'pause',
    mount(el) {
      first = document.createElement('button');
      first.id = 'first';
      first.textContent = 'First';
      el.appendChild(first);
      second = document.createElement('button');
      second.id = 'second';
      second.textContent = 'Second';
      el.appendChild(second);
    },
  });
  mgr.register({
    id: 'settings',
    mount(el) {
      const back = document.createElement('button');
      back.id = 'back';
      back.textContent = 'Back';
      el.appendChild(back);
    },
  });

  mgr.pushScreen('pause');
  second.focus();
  mgr.pushScreen('settings');
  // Detach the opener so restore fails visibility/connection check.
  second.isConnected = false;
  second.parentNode = null;
  mgr.popScreen();
  assert.equal(document.activeElement, first, 'invalid opener uses first focusable in top screen');
}

{
  // Hidden opener is not restorable → fallback.
  const dom = installDom();
  const bus = makeBus();
  const state = createGameState(11);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });

  let first = null;
  let second = null;
  mgr.register({
    id: 'pause',
    mount(el) {
      first = document.createElement('button');
      first.id = 'h-first';
      el.appendChild(first);
      second = document.createElement('button');
      second.id = 'h-second';
      el.appendChild(second);
    },
  });
  mgr.register({
    id: 'settings',
    mount(el) {
      const back = document.createElement('button');
      back.id = 'h-back';
      el.appendChild(back);
    },
  });

  mgr.pushScreen('pause');
  second.focus();
  mgr.pushScreen('settings');
  second.hidden = true;
  mgr.popScreen();
  assert.equal(document.activeElement, first, 'hidden opener is invalid; fallback to first focusable');
}

{
  // Locked root mainMenu remains on stack; nested pop restores correctly under it.
  const dom = installDom();
  const bus = makeBus();
  const state = createGameState(12);
  state.mode = 'menu';
  const mgr = createScreenManager({ state, bus });

  let menuContinue = null;
  let newGameName = null;
  mgr.register({
    id: 'mainMenu',
    data: { locked: true },
    mount(el) {
      menuContinue = document.createElement('button');
      menuContinue.id = 'continue';
      menuContinue.textContent = 'Continue';
      el.appendChild(menuContinue);
    },
  });
  mgr.register({
    id: 'newGame',
    mount(el) {
      newGameName = document.createElement('input');
      newGameName.id = 'pilot-name';
      el.appendChild(newGameName);
    },
  });

  mgr.pushScreen('mainMenu');
  assert.equal(mgr.locked(), true, 'single mainMenu in menu mode is locked');
  menuContinue.focus();
  mgr.pushScreen('newGame');
  assert.equal(document.activeElement, newGameName);
  assert.equal(mgr.locked(), false, 'nested newGame is not the locked root');
  mgr.popScreen();
  assert.equal(document.activeElement, menuContinue, 'pop from nested restores mainMenu opener');
  assert.equal(mgr.top(), 'mainMenu');
  assert.equal(mgr.locked(), true, 'root menu lock restored after nested pop');
}

{
  // Empty stack: outside opener restored when still valid.
  const dom = installDom();
  const bus = makeBus();
  const state = createGameState(13);
  state.mode = 'flight';
  const hudBtn = dom.button('hud-action', 'Map');
  hudBtn.focus();
  const mgr = createScreenManager({ state, bus });
  mgr.register({
    id: 'pause',
    mount(el) {
      const b = document.createElement('button');
      b.id = 'resume';
      el.appendChild(b);
    },
  });
  mgr.pushScreen('pause');
  mgr.popScreen();
  assert.equal(document.activeElement, hudBtn, 'pop to empty stack restores outside opener');
}

{
  // Cached screens can be reopened faster than their 200ms exit transition. The previous exit
  // callback must not hide a screen that has become the active stack owner again.
  const dom = installDom();
  const bus = makeBus();
  const state = createGameState(131);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let automationRoot = null;
  mgr.register({
    id: 'pause',
    mount(el) {
      const operations = document.createElement('button');
      operations.id = 'open-operations';
      el.appendChild(operations);
    },
  });
  mgr.register({
    id: 'automation',
    mount(el) {
      automationRoot = el;
      const close = document.createElement('button');
      close.id = 'close-operations';
      el.appendChild(close);
    },
  });

  mgr.pushScreen('pause');
  mgr.pushScreen('automation');
  mgr.popScreen();
  mgr.pushScreen('automation');
  await new Promise((resolve) => setTimeout(resolve, 240));

  assert.equal(mgr.top(), 'automation', 'rapid reopen keeps the cached screen on top');
  assert.equal(automationRoot.style.display, 'flex',
    'a stale exit timer cannot hide a rapidly reopened cached screen');
  assert.equal(automationRoot.classList.contains('sf-screen--exiting'), false,
    'rapid reopen cancels the prior exit state');
  assert.equal(automationRoot.getAttribute('aria-hidden'), null,
    'rapidly reopened screen remains exposed to assistive technology');
}

// ── M6 modal accessibility-tree ownership ─────────────────────────────────────

{
  const dom = installDom();
  const bus = makeBus();
  const state = createGameState(14);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });

  let pauseRoot = null;
  let settingsRoot = null;
  mgr.register({
    id: 'pause',
    data: { ariaLabel: 'Pause menu' },
    mount(el) {
      pauseRoot = el;
      const first = document.createElement('button');
      first.id = 'a11y-pause-first';
      el.appendChild(first);
    },
  });
  mgr.register({
    id: 'settings',
    mount(el) {
      settingsRoot = el;
      const first = document.createElement('button');
      first.id = 'a11y-settings-first';
      el.appendChild(first);
    },
  });

  mgr.pushScreen('pause');
  assert.equal(pauseRoot.getAttribute('role'), 'dialog', 'active screen exposes dialog semantics');
  assert.equal(pauseRoot.getAttribute('aria-label'), 'Pause menu', 'declared accessible name wins');
  assert.equal(pauseRoot.getAttribute('aria-modal'), 'true', 'active screen owns modal semantics');
  assert.equal(pauseRoot.getAttribute('aria-hidden'), null, 'active screen is exposed to assistive tech');
  assert.equal(pauseRoot.inert, false, 'active screen is keyboard reachable');
  assert.equal(dom.screens.getAttribute('aria-hidden'), null, 'open screen root is exposed');
  assert.equal(dom.screens.inert, false, 'open screen root is interactive');
  assert.equal(dom.elements.get('modal-backdrop').getAttribute('aria-hidden'), 'true',
    'visual dimmer stays out of the accessibility tree');

  mgr.pushScreen('settings');
  assert.equal(settingsRoot.getAttribute('aria-label'), 'Settings', 'screen id produces a stable fallback name');
  assert.equal(settingsRoot.getAttribute('aria-modal'), 'true');
  assert.equal(settingsRoot.inert, false);
  assert.equal(pauseRoot.getAttribute('aria-modal'), null, 'covered screen cannot retain modal ownership');
  assert.equal(pauseRoot.getAttribute('aria-hidden'), 'true', 'covered screen leaves the accessibility tree');
  assert.equal(pauseRoot.inert, true, 'covered screen cannot receive focus');

  mgr.popScreen();
  assert.equal(pauseRoot.getAttribute('aria-modal'), 'true', 'revealed screen regains modal ownership');
  assert.equal(pauseRoot.inert, false);
  assert.equal(settingsRoot.getAttribute('aria-hidden'), 'true');
  assert.equal(settingsRoot.inert, true);

  mgr.popScreen();
  assert.equal(dom.screens.getAttribute('aria-hidden'), 'true', 'closed screen root leaves accessibility tree');
  assert.equal(dom.screens.inert, true, 'closed screen root cannot retain focus');
  assert.equal(dom.body.classList.contains('ui-modal-open'), false);
}

{
  // Initial focus skips controls that assistive technology or a parent subtree marks unavailable.
  installDom();
  const bus = makeBus();
  const state = createGameState(15);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let usable = null;
  mgr.register({
    id: 'help',
    mount(el) {
      const ariaDisabled = document.createElement('button');
      ariaDisabled.id = 'aria-disabled-first';
      ariaDisabled.setAttribute('aria-disabled', 'true');
      el.appendChild(ariaDisabled);

      const inertGroup = document.createElement('div');
      inertGroup.inert = true;
      const inertChild = document.createElement('button');
      inertChild.id = 'inert-child';
      inertGroup.appendChild(inertChild);
      el.appendChild(inertGroup);

      usable = document.createElement('button');
      usable.id = 'usable-control';
      el.appendChild(usable);
    },
  });
  mgr.pushScreen('help');
  assert.equal(document.activeElement, usable, 'initial focus lands on the first genuinely operable control');
}

{
  // autoFocus:false may preserve a screen-owned choice, but cannot strand focus in the covered
  // opener. The live galaxy map uses this mode for intent-specific focus in onShow.
  installDom();
  const bus = makeBus();
  const state = createGameState(16);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let opener = null;
  let mapControl = null;
  mgr.register({
    id: 'pause',
    mount(el) {
      opener = document.createElement('button');
      opener.id = 'open-map';
      el.appendChild(opener);
    },
  });
  mgr.register({
    id: 'galaxyMap',
    data: { autoFocus: false },
    mount(el) {
      mapControl = document.createElement('button');
      mapControl.id = 'map-control';
      el.appendChild(mapControl);
    },
  });
  mgr.pushScreen('pause');
  assert.equal(document.activeElement, opener);
  mgr.pushScreen('galaxyMap');
  assert.equal(document.activeElement, mapControl,
    'autoFocus:false falls back inside the active dialog when onShow did not choose a control');
}

{
  // A modal with no operable descendants still owns a deterministic programmatic focus target.
  installDom();
  const bus = makeBus();
  const state = createGameState(17);
  state.mode = 'flight';
  const mgr = createScreenManager({ state, bus });
  let emptyRoot = null;
  mgr.register({
    id: 'emptyStatus',
    data: { autoFocus: false },
    mount(el) { emptyRoot = el; },
  });
  mgr.pushScreen('emptyStatus');
  assert.equal(emptyRoot.getAttribute('tabindex'), '-1');
  assert.equal(document.activeElement, emptyRoot, 'control-free dialog focuses its root fallback');
}

// A hidden photo presentation must restore the live presentation on every route out. The screen
// hook needs the same context as mount/onShow; a bus-driven load/close cannot rely on its button.
for (const route of ['pushScreen', 'popScreen', 'replaceScreen', 'closeAll', 'releaseScreen', 'destroy']) {
  installDom();
  const bus = makeBus();
  const state = createGameState(18);
  state.mode = 'flight';
  const ctx = { state, bus };
  const mgr = createScreenManager(ctx);
  let hiddenContext = null;
  mgr.register({
    id: 'pause',
    mount(el) { el.appendChild(document.createElement('button')); },
    onHide(hookCtx) {
      hiddenContext = hookCtx;
      exitPhotoForTest(hookCtx && hookCtx.state);
    },
  });
  mgr.register({ id: 'settings', mount(el) { el.appendChild(document.createElement('button')); } });
  mgr.pushScreen('pause');
  const exposure = state.settings.video.exposure;
  enterPhotoForTest(state, { exposure: 1.9 });
  assert.equal(state.render.photoMode.active, true);
  if (route === 'pushScreen' || route === 'replaceScreen') mgr[route]('settings');
  else if (route === 'releaseScreen') mgr.releaseScreen('pause');
  else mgr[route]();
  assert.equal(hiddenContext === ctx, true, route + ' forwards the screen lifecycle context');
  assert.equal(state.render.photoMode.active, false, route + ' restores photo presentation');
  assert.equal(state.settings.video.exposure, exposure ?? null, route + ' restores the prior exposure');
  mgr.destroy();
}

console.log('focus-lifecycle: toast dismiss/expire + modal pop restore OK');
