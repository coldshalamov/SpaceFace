// D-FH2-SWEEP-B1 Job 5 — the Swarm armory "More" is a pad-reachable control, and the refit's
// Extract word is a real 0.6 s hold: a click, tap, Enter or pad A must never end the run.
//
// (a) A native <summary> is mouse-clickable but sits outside the controller focus list because it
//     has no tab stop, so the pad could never open the demo/hold words behind it.
// (b) The Extract word named the hold ("Hold F to cash out") but its click listener extracted at
//     once. The binder below is the only activation path the screen wires, and this test drives it
//     through the screen's own _bindExtractWord, not a copy.
// (c) The done word on the last wave ("Take the win") gets the same real 0.6 s hold through the
//     screen's own _bindDoneWord; mid-run it stays the instant Launch tap, because the binder's
//     enabled predicate (false mid-run) makes it fully inert there.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  armoryMoreDisclosure,
  bindHoldActivation,
  crucibleRefitScreen,
} from '../src/ui/screens/crucibleDraft.js';
import { listGamepadFocusables } from '../src/ui/input.js';
import { attachHoldVerb, bindDestructiveHold, DESTRUCTIVE_HOLD_MS } from '../src/ui/kit/holdVerb.js';
import { pumpUiFrame, uiFrameClockBusy } from '../src/ui/uiFrameClock.js';

// ---- Mini DOM -------------------------------------------------------------------------------
// A real browser implements <summary> activation and the [tabindex]/[role] selectors the game's
// pad focus list uses; Node has no DOM, so this stub keeps those two behaviours honest.

function selectorMatch(node, selector) {
  return selector.split(',').some((part) => {
    const s = part.trim();
    if (!s) return false;
    if (s.startsWith('.')) return node.classList.contains(s.slice(1));
    if (s.startsWith('#')) return node.getAttribute('id') === s.slice(1);
    if (s.startsWith('[')) {
      const notNegativeTab = s.match(/^\[([^\]]+)\]:not\(\[tabindex="-1"\]\)$/);
      if (notNegativeTab) {
        const attr = notNegativeTab[1].split('=')[0];
        return node.getAttribute(attr) != null && node.getAttribute(attr) !== '-1';
      }
      const equality = s.match(/^\[([^=\]]+)="([^"]*)"\]$/);
      if (equality) return node.getAttribute(equality[1]) === equality[2];
      const present = s.match(/^\[([^\]]+)\]$/);
      return !!present && node.getAttribute(present[1]) != null;
    }
    return s === '*' || node.tagName === s.toUpperCase();
  });
}

class MiniNode {
  constructor(doc, tagName) {
    this.ownerDocument = doc;
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.listeners = new Map();
    this._classes = new Set();
    this._text = '';
    this.hidden = false;
    this.disabled = false;
    this.inert = false;
    this.tabIndex = -1;
    this.open = false;
    this.style = {
      setProperty(name, value) { this[name] = value; },
      removeProperty(name) { delete this[name]; },
    };
    this.dataset = {};
    const owner = this;
    this.classList = {
      add(...names) { names.forEach((name) => name && owner._classes.add(name)); },
      remove(...names) { names.forEach((name) => owner._classes.delete(name)); },
      contains(name) { return owner._classes.has(name); },
      toggle(name, force) {
        const want = force === undefined ? !owner._classes.has(name) : !!force;
        if (want) owner._classes.add(name); else owner._classes.delete(name);
        return want;
      },
    };
    if (this.tagName === 'SUMMARY') {
      // The browser's own summary activation: a click on the first summary toggles its details.
      this.addEventListener('click', () => {
        const details = this.parentNode;
        if (details && details.tagName === 'DETAILS' && details.children[0] === this) {
          details.open = !details.open;
        }
      });
    }
  }
  get className() { return [...this._classes].join(' '); }
  set className(value) {
    this._classes.clear();
    String(value || '').split(/\s+/).forEach((name) => name && this._classes.add(name));
  }
  get textContent() {
    return this.children.length ? this.children.map((child) => child.textContent).join('') : this._text;
  }
  set textContent(value) { this._text = String(value ?? ''); this.children = []; }
  get firstChild() { return this.children[0] || null; }
  get parentElement() { return this.parentNode; }
  getAttribute(name) { return name === 'class' ? this.className : (this.attributes.get(name) ?? null); }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (name === 'class') this.className = value;
    if (name === 'tabindex') this.tabIndex = Number(value);
  }
  removeAttribute(name) { this.attributes.delete(name); }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  append(...nodes) { nodes.forEach((node) => this.appendChild(node)); }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(listener);
  }
  removeEventListener(type, listener) {
    this.listeners.set(type, (this.listeners.get(type) || []).filter((fn) => fn !== listener));
  }
  dispatch(type, extra = {}) {
    const event = {
      type,
      target: this,
      defaultPrevented: false,
      propagationStopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
      ...extra,
    };
    for (const listener of [...(this.listeners.get(type) || [])]) listener(event);
    return event;
  }
  click() { return this.dispatch('click'); }
  focus() { this.ownerDocument.activeElement = this; }
  blur() {
    this.dispatch('blur');
    if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body;
  }
  closest(selector) {
    for (let node = this; node; node = node.parentNode) {
      if (selectorMatch(node, selector)) return node;
    }
    return null;
  }
  querySelectorAll(selector) {
    const result = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (selectorMatch(child, selector)) result.push(child);
        visit(child);
      }
    };
    visit(this);
    return result;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  contains(target) { return target === this || this.querySelectorAll('*').includes(target); }
}

function installMiniDom() {
  const previous = { document: globalThis.document, raf: globalThis.requestAnimationFrame };
  const doc = {
    activeElement: null,
    defaultView: null,
    createElement(tagName) { return new MiniNode(doc, tagName); },
    createElementNS(_namespace, tagName) { return new MiniNode(doc, tagName); },
    getElementById() { return null; },
  };
  doc.body = new MiniNode(doc, 'body');
  doc.documentElement = doc.body;
  doc.head = new MiniNode(doc, 'head');
  doc.activeElement = doc.body;
  globalThis.document = doc;
  // holdVerb reads the frame clock at attach time; the tests own the clock through bindHoldActivation.
  delete globalThis.requestAnimationFrame;
  return {
    doc,
    restore() {
      if (previous.document === undefined) delete globalThis.document;
      else globalThis.document = previous.document;
      if (previous.raf === undefined) delete globalThis.requestAnimationFrame;
      else globalThis.requestAnimationFrame = previous.raf;
    },
  };
}

function testClock() {
  let t = 0;
  return { at(ms) { t = ms; }, now: () => t };
}

function spyHold() {
  const calls = [];
  return {
    calls,
    feed(held, heldForSec) { calls.push([held, heldForSec]); },
    completed() {
      return calls.filter(([held, sec]) => held && typeof sec === 'number' && sec >= 0.6).length;
    },
  };
}

// ---- (a) the armory More summary ------------------------------------------------------------

test('the armory More summary is a pad-focusable control that toggles its options', () => {
  const dom = installMiniDom();
  try {
    const parts = { demo: dom.doc.createElement('p'), hold: dom.doc.createElement('p') };
    const details = armoryMoreDisclosure(parts);
    const summary = details.children[0];

    assert.equal(details.tagName, 'DETAILS');
    assert.equal(summary.tagName, 'SUMMARY', 'the summary stays the first child, so native open/close works');
    assert.equal(summary.textContent, 'More');
    assert.equal(summary.tabIndex, 0, 'the summary takes a tab stop');
    assert.equal(summary.getAttribute('tabindex'), '0', 'the attribute the pad focus list reads');
    assert.equal(summary.getAttribute('role'), 'button');
    assert.equal(summary.getAttribute('aria-label'), 'More: demo and hold options');
    assert.strictEqual(parts.more, details);
    assert.strictEqual(details.children[1], parts.demo);
    assert.strictEqual(details.children[2], parts.hold);

    // The game's own focus list is the proof: without the tab stop/role this array was empty.
    assert.ok(listGamepadFocusables(details).includes(summary),
      'the controller walk includes the More summary');

    // Pad A is a synthetic click on the focused element. Native summary activation toggles it.
    assert.equal(details.open, false);
    summary.click();
    assert.equal(details.open, true, 'one activation opens the demo/hold words');
    summary.click();
    assert.equal(details.open, false, 'a second activation closes them');
  } finally {
    dom.restore();
  }
});

// ---- (b) the hold binder --------------------------------------------------------------------

test('Retire run uses one frame clock, cancels a blurred hold and resolves a slow-frame release exactly once', () => {
  const dom = installMiniDom();
  const button = dom.doc.createElement('button');
  const clock = testClock();
  let fires = 0;
  const control = bindDestructiveHold(button, { now: clock.now, onFire: () => fires++ });
  try {
    button.dispatch('pointerdown', { button: 0 });
    clock.at(500);
    pumpUiFrame();
    button.dispatch('blur', {});
    clock.at(2000);
    pumpUiFrame();
    assert.equal(fires, 0);
    assert.equal(uiFrameClockBusy(), false);
    button.dispatch('pointerdown', { button: 0 });
    clock.at(2000 + DESTRUCTIVE_HOLD_MS);
    pumpUiFrame();
    assert.equal(fires, 1, 'reaches the threshold before release');
    button.dispatch('pointerup', { button: 0 });
    button.click();
    assert.equal(fires, 1);
    button.dispatch('keydown', { key: 'Enter' });
    clock.at(5000);
    button.dispatch('keyup', { key: 'Enter' });
    pumpUiFrame();
    assert.equal(fires, 2, 'release accounts for a missing frame');
    assert.equal(uiFrameClockBusy(), false);
  } finally { control.dispose(); dom.restore(); }
});

test('a 100 ms pointer tap never reaches a completed hold; a 0.61 s hold does, exactly once', () => {
  const dom = installMiniDom();
  try {
    const clock = testClock();
    const word = dom.doc.createElement('button');
    const hold = spyHold();
    bindHoldActivation(word, { hold, now: clock.now });

    clock.at(0);
    word.dispatch('pointerdown', { button: 0 });
    clock.at(100);
    word.dispatch('pointerup', { button: 0 });
    assert.equal(hold.completed(), 0, 'a tap only paints the ring');
    assert.deepEqual(hold.calls, [[true, undefined], [true, 0.1], [false, undefined]],
      'the press starts the hold, the release feeds its real time, then lets go');

    clock.at(1000);
    word.dispatch('pointerdown', { button: 0 });
    clock.at(1610);
    word.dispatch('pointerup', { button: 0 });
    assert.equal(hold.completed(), 1, 'a 0.61 s pointer hold completes exactly once');
    assert.deepEqual(hold.calls.at(-2), [true, 0.61]);

    // The browser's own click lands right after pointerup; it belongs to the hold, not a new press.
    clock.at(1610);
    word.click();
    assert.equal(hold.calls.at(-1)[0], false, 'the trailing click did not rearm the hold');
    assert.equal(hold.completed(), 1, 'no second completion from the trailing click');
  } finally {
    dom.restore();
  }
});

test('Enter and Space are holds too: a tap does not fire, a 0.61 s press does', () => {
  const dom = installMiniDom();
  try {
    const clock = testClock();
    const word = dom.doc.createElement('button');
    const hold = spyHold();
    bindHoldActivation(word, { hold, now: clock.now });

    clock.at(0);
    const enterDown = word.dispatch('keydown', { key: 'Enter', repeat: false });
    clock.at(100);
    word.dispatch('keyup', { key: 'Enter' });
    assert.equal(enterDown.defaultPrevented, true, 'Enter is the hold, not the native click');
    assert.equal(hold.completed(), 0, 'a 100 ms Enter tap does not fire');

    clock.at(500);
    word.dispatch('keydown', { key: ' ', repeat: false });
    clock.at(1110);
    word.dispatch('keyup', { key: ' ' });
    assert.equal(hold.completed(), 1, 'Space held 0.61 s completes exactly once');
    assert.deepEqual(hold.calls.at(-2), [true, 0.61]);
  } finally {
    dom.restore();
  }
});

test('a bare synthetic click (pad A / assistive tech) shows the ring and lets go without firing', () => {
  const dom = installMiniDom();
  try {
    const word = dom.doc.createElement('button');
    const hold = spyHold();
    bindHoldActivation(word, { hold });

    word.click();
    assert.deepEqual(hold.calls, [[true, undefined], [false, undefined]],
      'the zero-length hold starts and immediately releases');
    assert.equal(hold.completed(), 0, 'a bare click never ends the run');
  } finally {
    dom.restore();
  }
});

test('a completed hold never fires twice when the rAF timer and the release both see the threshold', () => {
  const dom = installMiniDom();
  try {
    const clock = testClock();
    const fired = [];
    const word = dom.doc.createElement('button');
    const hold = attachHoldVerb(word, { ms: 600, onFire: () => fired.push('extract') });
    bindHoldActivation(word, { hold, now: clock.now });

    clock.at(0);
    word.dispatch('pointerdown', { button: 0 });
    hold.feed(true, 0.6); // the verb's own frame clock reaching the threshold
    assert.equal(fired.length, 1);

    clock.at(610);
    word.dispatch('pointerup', { button: 0 }); // release also sees >= 0.6 s
    assert.equal(fired.length, 1, 'the release cannot fire the completed hold again');
    word.click();
    assert.equal(fired.length, 1, 'the click after the release is the same gesture');

    clock.at(2000);
    word.dispatch('pointerdown', { button: 0 });
    clock.at(2610);
    word.dispatch('pointerup', { button: 0 });
    assert.equal(fired.length, 2, 'a fresh hold after release arms and fires again');
  } finally {
    dom.restore();
  }
});

// ---- (b) the real refit Extract wiring ------------------------------------------------------

test('the refit Extract word extracts only on a completed hold, through the screen\'s own binding', () => {
  const dom = installMiniDom();
  try {
    const clock = testClock();
    const emitted = [];
    const bus = {
      emit(event, payload) { emitted.push([event, payload]); },
      on() { return () => {}; },
    };
    const word = dom.doc.createElement('button');
    const screen = Object.create(crucibleRefitScreen);
    screen._extract = word;
    const bound = screen._bindExtractWord({ bus }, { now: clock.now });
    assert.strictEqual(screen._extractHold, bound.hold, 'the screen owns the hold');
    assert.strictEqual(screen._extractActivation, bound.activation, 'the screen owns the binder');

    const extractions = () => emitted.filter(([event]) => event === 'run:extractionRequested').length;

    // A bare click (pad A's synthetic click) only shows the ring.
    word.click();
    assert.equal(extractions(), 0, 'a click never ends the run');

    // A 100 ms tap (pointer down, release, and its click) never ends the run.
    clock.at(1000);
    word.dispatch('pointerdown', { button: 0 });
    clock.at(1100);
    word.dispatch('pointerup', { button: 0 });
    word.click();
    assert.equal(extractions(), 0, 'a tap never ends the run');

    // A completed 0.61 s hold does, once — and the click the browser sends afterwards does not repeat it.
    clock.at(2000);
    word.dispatch('pointerdown', { button: 0 });
    clock.at(2610);
    word.dispatch('pointerup', { button: 0 });
    assert.equal(extractions(), 1, 'the completed hold asks the owner to extract');
    assert.deepEqual(emitted[0], ['run:extractionRequested', {}]);
    word.click();
    assert.equal(emitted.length, 1, 'the trailing click is not a second extraction');

    // And Enter, held to completion, takes the same door.
    clock.at(3000);
    word.dispatch('keydown', { key: 'Enter', repeat: false });
    clock.at(3610);
    word.dispatch('keyup', { key: 'Enter' });
    assert.equal(extractions(), 2, 'a held Enter extracts through the same binding');
  } finally {
    dom.restore();
  }
});

// ---- (c) the real refit Take-the-win wiring ---------------------------------------------------

function finishingRun() {
  return { kind: 'survival', phase: 'refit', ruleset: 'scored', wave: 30, score: 4820 };
}

function midRun() {
  return { kind: 'survival', phase: 'refit', ruleset: 'scored', wave: 10, score: 1250 };
}

function bindDoneWord(doc, run, clock) {
  const emitted = [];
  const bus = {
    emit(event, payload) { emitted.push([event, payload]); },
    on() { return () => {}; },
  };
  const ctx = { bus, state: { run } };
  const word = doc.createElement('button');
  const screen = Object.create(crucibleRefitScreen);
  screen._done = word;
  screen._ctx = ctx;
  const bound = screen._bindDoneWord(ctx, { now: clock.now });
  assert.strictEqual(screen._doneHold, bound.hold, 'the screen owns the done hold');
  assert.strictEqual(screen._doneActivation, bound.activation, 'the screen owns the done binder');
  return {
    screen, word, emitted, ctx,
    closes: () => emitted.filter(([event]) => event === 'run:refitCloseRequested').length,
  };
}

test('on the last wave the done word commits only on a completed 0.6 s hold, on every input path', () => {
  const dom = installMiniDom();
  try {
    const clock = testClock();
    const { screen, word, emitted, closes } = bindDoneWord(dom.doc, finishingRun(), clock);

    // A bare click (pad A's synthetic click) never ends the run.
    word.click();
    assert.equal(closes(), 0, 'a bare click never takes the win');

    // A 100 ms tap (pointer down, release and its click) never ends the run.
    clock.at(1000);
    word.dispatch('pointerdown', { button: 0 });
    clock.at(1100);
    word.dispatch('pointerup', { button: 0 });
    word.click();
    assert.equal(closes(), 0, 'a tap never takes the win');

    // A short Enter press never ends the run either.
    clock.at(2000);
    word.dispatch('keydown', { key: 'Enter', repeat: false });
    clock.at(2100);
    word.dispatch('keyup', { key: 'Enter' });
    word.click();
    assert.equal(closes(), 0, 'a short Enter never takes the win');

    // A completed 0.61 s pointer hold does, once — and its trailing click does not repeat it.
    clock.at(3000);
    word.dispatch('pointerdown', { button: 0 });
    clock.at(3610);
    word.dispatch('pointerup', { button: 0 });
    assert.equal(closes(), 1, 'the completed hold takes the win');
    assert.deepEqual(emitted[0], ['run:refitCloseRequested', {}]);
    word.click();
    assert.equal(closes(), 1, 'the trailing click is not a second win');

    // A held Enter takes the same door.
    clock.at(4000);
    word.dispatch('keydown', { key: 'Enter', repeat: false });
    clock.at(4610);
    word.dispatch('keyup', { key: 'Enter' });
    assert.equal(closes(), 2, 'a held Enter takes the win through the same binding');

    // And the Line key / pad X door, fed through the screen's own routing, is the same hold.
    screen._feedEndHold(true, 0.3);
    assert.equal(closes(), 2, 'a part-held F does not take the win');
    screen._feedEndHold(true, 0.61);
    assert.equal(closes(), 3, 'a completed F/pad-X hold takes the win through the same door');
    screen._feedEndHold(false);
  } finally {
    dom.restore();
  }
});

test('mid-run the done word still launches instantly: the disabled binder is fully out of the way', () => {
  const dom = installMiniDom();
  try {
    const clock = testClock();
    const { word, emitted, closes } = bindDoneWord(dom.doc, midRun(), clock);

    word.click();
    assert.equal(closes(), 1, 'a bare click still launches mid-run');
    assert.deepEqual(emitted[0], ['run:refitCloseRequested', {}]);

    clock.at(1000);
    const enterDown = word.dispatch('keydown', { key: 'Enter', repeat: false });
    assert.equal(enterDown.defaultPrevented, false, 'mid-run the binder does not prevent Enter');
    word.dispatch('keyup', { key: 'Enter' });
    word.click();
    assert.equal(closes(), 2, 'a tap still launches mid-run, exactly once per click');
  } finally {
    dom.restore();
  }
});

test('the hold predicate is live: the same word launches mid-run and holds on the last wave', () => {
  const dom = installMiniDom();
  try {
    const clock = testClock();
    const run = midRun();
    const { word, closes } = bindDoneWord(dom.doc, run, clock);

    word.click();
    assert.equal(closes(), 1, 'mid-run, a click launches');

    run.wave = 30; // the last wave arrives; the foot now reads Take the win off this same run
    word.click();
    assert.equal(closes(), 1, 'on the last wave a bare click no longer launches');

    clock.at(1000);
    word.dispatch('pointerdown', { button: 0 });
    clock.at(1610);
    word.dispatch('pointerup', { button: 0 });
    assert.equal(closes(), 2, 'only the completed hold takes the win');
  } finally {
    dom.restore();
  }
});

test('a disabled hold binder is fully inert: no feed, no swallow, no key prevention', () => {
  const dom = installMiniDom();
  try {
    const clock = testClock();
    const word = dom.doc.createElement('button');
    const hold = spyHold();
    bindHoldActivation(word, { hold, now: clock.now, enabled: () => false });

    clock.at(0);
    word.dispatch('pointerdown', { button: 0 });
    clock.at(100);
    word.dispatch('pointerup', { button: 0 });
    const enterDown = word.dispatch('keydown', { key: 'Enter', repeat: false });
    word.dispatch('keyup', { key: 'Enter' });
    const clickEvent = word.click();

    assert.deepEqual(hold.calls, [], 'a disabled binder never feeds the hold');
    assert.equal(enterDown.defaultPrevented, false, 'a disabled binder does not prevent Enter');
    assert.equal(clickEvent.defaultPrevented, false, 'a disabled binder does not swallow the click');
  } finally {
    dom.restore();
  }
});
