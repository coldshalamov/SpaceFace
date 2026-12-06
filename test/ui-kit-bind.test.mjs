// FH1-HUD-BINDER — the change-only DOM binder (src/ui/kit/bind.js).
//
// Contracts pinned here:
//   1. An unchanged flight frame performs ZERO DOM writes (300 frames, every export driven).
//   2. Every writer writes exactly once per changed value and zero on repeat; text coerces
//      before compare (0 and '0' are one write).
//   3. Numbers quantise before compare (px tenths, lag hundredths, scale thousandths).
//   4. One cache per property: transform and opacity have ONE cache (el._sfStyle[prop]); a
//      rival writer's turn invalidates the specialised writers' numeric keys.
//   8. The published _sf* slots keep their exact quantisation (markerCanvas reads them).
//   9. The spectrum overlay writes d once and display once on an unchanged run, and display
//      exactly twice across a not-live/live flip.
//   7. Source gate: the binder creates no nodes, writes no markup, touches no globals, and
//      performs no DOM or layout reads.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  setText, setAttr, clearAttr, setStyle, setCssVar, setClass, setHidden, setDisplay,
  setOpacity, setScaleX, setLagTranslate, setHudScreenTransform, setDataEdge, setTitle,
} from '../src/ui/kit/bind.js';
import { mountSpectrumOverlay } from '../src/render/spectrum/overlay.js';

// ---- fake DOM: a write counter on every mutation, and traps that throw on any read ----
function makeCounter() {
  const writes = [];
  return {
    writes,
    count: () => writes.length,
    since: (n) => writes.length - n,
    clear: () => { writes.length = 0; },
  };
}

function textNode(counter, text) {
  return {
    nodeType: 3,
    _data: String(text),
    get data() { return this._data; },
    set data(v) { counter.writes.push(`data:${v}`); this._data = String(v); },
  };
}

function makeEl(counter) {
  const attrs = new Map();
  const classes = new Set();
  const kids = [];
  const styleTarget = {};
  const style = new Proxy(styleTarget, {
    get(obj, prop) {
      if (prop === 'setProperty') {
        return (name, value) => { counter.writes.push(`cssvar:${name}`); obj[name] = value; };
      }
      return obj[prop];
    },
    set(obj, prop, value) { counter.writes.push(`style:${String(prop)}`); obj[prop] = value; return true; },
  });
  const el = {
    _hiddenState: false,
    style,
    classList: {
      toggle(cls, on) {
        counter.writes.push(`class:${cls}`);
        if (on) classes.add(cls); else classes.delete(cls);
      },
      add(...xs) { xs.forEach((x) => { counter.writes.push(`class:${x}`); classes.add(x); }); },
      remove(...xs) { xs.forEach((x) => { counter.writes.push(`class:${x}`); classes.delete(x); }); },
      // The binder never reads live class state; if it does, the test fails loudly.
      contains() { throw new Error('binder must not read classList.contains'); },
    },
    // The binder never reads live attributes; if it does, the test fails loudly.
    getAttribute() { throw new Error('binder must not read attributes'); },
    hasAttribute(name) { return attrs.has(name); },
    setAttribute(name, value) { counter.writes.push(`attr:${name}`); attrs.set(name, String(value)); },
    removeAttribute(name) { counter.writes.push(`rattr:${name}`); attrs.delete(name); },
    get firstChild() { return kids[0] || null; },
    get lastChild() { return kids[kids.length - 1] || null; },
    get textContent() { throw new Error('binder must not read textContent'); },
    set textContent(value) {
      counter.writes.push('textContent');
      const text = value == null ? '' : String(value);
      kids.length = 0;
      if (text) kids.push(textNode(counter, text));
    },
    getBoundingClientRect() { throw new Error('binder must not read layout'); },
    get offsetWidth() { throw new Error('binder must not read layout'); },
  };
  let title = '';
  Object.defineProperty(el, 'title', {
    get() { return title; },
    set(v) { counter.writes.push('title'); title = v; },
  });
  Object.defineProperty(el, 'hidden', {
    get() { return el._hiddenState; },
    set(v) { counter.writes.push('hidden'); el._hiddenState = v; },
  });
  el.__kids = kids;
  return el;
}

test('300 unchanged frames across every export write nothing after the first frame', () => {
  const counter = makeCounter();
  const els = {
    text: makeEl(counter), attr: makeEl(counter), style: makeEl(counter), cssvar: makeEl(counter),
    cls: makeEl(counter), hidden: makeEl(counter), display: makeEl(counter), opacity: makeEl(counter),
    scale: makeEl(counter), lag: makeEl(counter), hudT: makeEl(counter), edge: makeEl(counter),
    title: makeEl(counter), clear: makeEl(counter),
  };
  const drive = () => {
    setText(els.text, 'HULL 84');
    setAttr(els.attr, 'data-stage', 'locked');
    clearAttr(els.clear, 'never-set');
    setStyle(els.style, 'width', '42.0%');
    setCssVar(els.cssvar, '--sf-x', '3px');
    setClass(els.cls, 'visible', true);
    setHidden(els.hidden, true);
    setDisplay(els.display, true, 'block');
    setOpacity(els.opacity, 0.5);
    setScaleX(els.scale, 0.75);
    setLagTranslate(els.lag, 1.5, -2);
    setHudScreenTransform(els.hudT, 10, 20, { rotate: 5 });
    setDataEdge(els.edge, 'right');
    setTitle(els.title, 'Energy cells');
  };
  drive();
  const afterFirst = counter.count();
  assert.ok(afterFirst > 0, 'the first frame establishes the caches with real writes');
  for (let i = 0; i < 299; i++) drive();
  assert.equal(counter.count(), afterFirst, '299 unchanged frames must write nothing at all');
});

test('each export writes once per changed value, zero on repeat; coercion before compare', () => {
  const counter = makeCounter();
  const el = makeEl(counter);

  setText(el, '100');
  assert.equal(counter.count(), 1);
  setText(el, '100'); setText(el, '100');
  assert.equal(counter.count(), 1);
  setText(el, '97');
  assert.equal(counter.count(), 2);
  counter.clear();

  setText(el, 0);
  assert.equal(counter.count(), 1, 'setText(el, 0) writes "0"');
  setText(el, '0');
  assert.equal(counter.count(), 1, '0 and "0" coerce to one write');
  assert.equal(el._sfText, '0', '_sfText stores the coerced string');
  counter.clear();

  setAttr(el, 'data-stage', 'locked');
  assert.equal(counter.count(), 1);
  setAttr(el, 'data-stage', 'locked');
  assert.equal(counter.count(), 1);
  setAttr(el, 'data-stage', 'tracking');
  assert.equal(counter.count(), 2);
  counter.clear();

  setStyle(el, 'width', '42.0%');
  assert.equal(counter.count(), 1);
  setStyle(el, 'width', '42.0%');
  assert.equal(counter.count(), 1);
  setStyle(el, 'width', '43.0%');
  assert.equal(counter.count(), 2);
  counter.clear();

  setCssVar(el, '--sf-x', '3px');
  assert.equal(counter.count(), 1);
  setCssVar(el, '--sf-x', '3px');
  assert.equal(counter.count(), 1);
  counter.clear();

  setHidden(el, true);
  assert.equal(counter.count(), 1);
  setHidden(el, true);
  assert.equal(counter.count(), 1);
  setHidden(el, false);
  assert.equal(counter.count(), 2);
  counter.clear();

  setDisplay(el, true, 'block');
  assert.equal(counter.count(), 1);
  setDisplay(el, true, 'block');
  assert.equal(counter.count(), 1);
  setDisplay(el, false);
  assert.equal(counter.count(), 2);
  counter.clear();

  setOpacity(el, '0.345');
  assert.equal(counter.count(), 1);
  setOpacity(el, 0.35); // same hundredths bucket, string form irrelevant
  assert.equal(counter.count(), 1, 'opacity quantised to hundredths');
  setOpacity(el, 0.36);
  assert.equal(counter.count(), 2);
  counter.clear();

  setDataEdge(el, 'right');
  assert.equal(counter.count(), 1);
  setDataEdge(el, 'right');
  assert.equal(counter.count(), 1);
  setDataEdge(el, null); // cleared
  assert.equal(counter.count(), 2);
  counter.clear();

  setTitle(el, 'tip');
  assert.equal(counter.count(), 1);
  setTitle(el, 'tip');
  assert.equal(counter.count(), 1);
  setTitle(el, null); // ''
  assert.equal(counter.count(), 2);
  counter.clear();
});

test('quantised transform compare: sub-quantum movement writes nothing', () => {
  const counter = makeCounter();
  const el = makeEl(counter);
  setHudScreenTransform(el, 12.30, 45.60, { rotate: 7 });
  assert.equal(counter.count(), 1);
  setHudScreenTransform(el, 12.34, 45.60, { rotate: 7 });
  assert.equal(counter.count(), 1, '12.30 → 12.34 both round to 123 tenths: no write');
  setHudScreenTransform(el, 12.36, 45.60, { rotate: 7 });
  assert.equal(counter.count(), 2, '12.36 rounds to 124: one write');
  counter.clear();

  setLagTranslate(el, 1.500, -1);
  assert.equal(counter.count(), 1);
  setLagTranslate(el, 1.503, -1);
  assert.equal(counter.count(), 1, '1.500 → 1.503 both round to 150 hundredths: no write');
  setLagTranslate(el, 1.51, -1);
  assert.equal(counter.count(), 2, '1.51 rounds to 151: one write');
  counter.clear();

  setScaleX(el, 1);
  assert.equal(counter.count(), 1);
  setScaleX(el, 1.0004);
  assert.equal(counter.count(), 1, 'scale quantised to thousandths: no write');
  counter.clear();
});

test('one cache per property: a rival transform or opacity writer re-arms the other writer', () => {
  const counter = makeCounter();
  const el = makeEl(counter);
  setStyle(el, 'transform', 'scaleX(2)');
  assert.equal(counter.since(0), 1);
  setHudScreenTransform(el, 10, 20);
  assert.equal(counter.since(0), 2, 'setHudScreenTransform writes after setStyle took the property');
  setStyle(el, 'transform', 'scaleX(2)');
  assert.equal(counter.since(0), 3, 'setStyle must not skip on a stale cache');
  counter.clear();

  setOpacity(el, 0.5);
  assert.equal(counter.since(0), 1);
  setStyle(el, 'opacity', '0.30');
  assert.equal(counter.since(0), 2, 'setStyle taking opacity over writes');
  setOpacity(el, 0.5);
  assert.equal(counter.since(0), 3, 'setOpacity must not skip on a stale numeric key');
  counter.clear();
});

test('setClass: first write unconditional (no contains read), repeats free, flips once', () => {
  const counter = makeCounter();
  const el = makeEl(counter); // its classList.contains THROWS: passing proves no read
  setClass(el, 'visible', true);
  assert.equal(counter.count(), 1);
  setClass(el, 'visible', true);
  assert.equal(counter.count(), 1);
  setClass(el, 'visible', false);
  assert.equal(counter.count(), 2);
  setClass(el, 'visible', true);
  assert.equal(counter.count(), 3);
});

test('clearAttr poisons the slot so re-applying the pre-clear value writes', () => {
  const counter = makeCounter();
  const el = makeEl(counter);
  setAttr(el, 'data-stage', 'locked');
  clearAttr(el, 'data-stage');
  const clears = counter.writes.filter((w) => w === 'rattr:data-stage').length;
  assert.equal(clears, 1);
  setAttr(el, 'data-stage', 'locked');
  assert.ok(counter.writes.includes('attr:data-stage'), 'the pre-clear value must write again');
});

test('slot contract: the published quantised keys markerCanvas reads', () => {
  const counter = makeCounter();
  const el = makeEl(counter);
  setHudScreenTransform(el, 12.3, 45.6, { rotate: 7 });
  assert.equal(el._sfHudTx, 123);
  assert.equal(el._sfHudTy, 456);
  assert.equal(el._sfHudTr, 70);
  assert.equal(typeof el._sfHudTransform, 'string');
  assert.equal(el._sfStyle.transform, el._sfHudTransform, 'one cache: the string lives in _sfStyle too');
  setLagTranslate(el, 1.5, -1);
  assert.equal(el._sfLagQx, 150);
  assert.equal(el._sfLagQy, -100);
  assert.equal(el._sfStyle.transform, 'translate3d(1.50px,-1.00px,0)');
});

test('setText(null/undefined) writes the empty string, never "null"', () => {
  const counter = makeCounter();
  const el = makeEl(counter);
  setText(el, 'word');
  counter.clear();
  setText(el, null);
  assert.equal(counter.count(), 1);
  assert.equal(el._sfText, '');
  assert.equal(el.__kids.length, 0, 'empty string clears the text node');
  setText(el, undefined);
  assert.equal(counter.count(), 1, 'already empty: no write');
});

test('setLagTranslate zero → nonzero → zero writes each state once, then holds', () => {
  const counter = makeCounter();
  const el = makeEl(counter);
  el._sfLagPlain = 'none';
  el._sfLagActive = false;
  setLagTranslate(el, 1.5, -1);
  assert.equal(el._sfStyle.transform, 'translate3d(1.50px,-1.00px,0)');
  setLagTranslate(el, 0, 0);
  assert.equal(el._sfStyle.transform, 'none');
  assert.equal(counter.count(), 2, 'translate3d once, none once');
  setLagTranslate(el, 0, 0);
  assert.equal(counter.count(), 2, 'settled zero: no write');
  // A rival writes none through setStyle (clears the lag keys); the settle path must not
  // re-write a transform the node already shows.
  setStyle(el, 'transform', 'none');
  const n = counter.count();
  setLagTranslate(el, 0, 0);
  assert.equal(counter.count(), n, '_sfStyle.transform already equals plain: skip the write');
});

test('setScaleX then a rival transform then the same scaleX writes again', () => {
  const counter = makeCounter();
  const el = makeEl(counter);
  setScaleX(el, 0.5);
  assert.equal(counter.count(), 1);
  assert.equal(el._sfStyle.transform, 'scaleX(0.5)');
  setStyle(el, 'transform', 'translate3d(1px,1px,0)');
  assert.equal(counter.count(), 2);
  assert.equal(el._sfScaleX, undefined, 'the rival write cleared the numeric key');
  setScaleX(el, 0.5);
  assert.equal(counter.count(), 3, 'must not skip on a stale numeric key');
});

test('source gate: no node creation, no markup, no globals, no DOM or layout reads', () => {
  const src = readFileSync(new URL('../src/ui/kit/bind.js', import.meta.url), 'utf8');
  for (const token of [
    'innerHTML', 'insertAdjacentHTML', 'createElement', 'document.', 'getBoundingClientRect',
    'getComputedStyle', 'offsetWidth', 'scrollHeight', 'getAttribute', '.dataset',
  ]) {
    assert.equal(src.includes(token), false, `bind.js must not contain ${JSON.stringify(token)}`);
  }
});

test('spectrum overlay: unchanged frames write d once and display once; a live flip writes display twice', () => {
  const counter = makeCounter();
  const kidsOf = (el) => { el.__kids = el.__kids || []; return el.__kids; };
  const append = (parent, node) => { kidsOf(parent).push(node); node.parentNode = parent; };
  const makeSvgPart = () => {
    const attrs = new Map();
    const el = {
      style: new Proxy({}, {
        set(obj, prop, value) { counter.writes.push(`style:${String(prop)}`); obj[prop] = value; return true; },
        get(obj, prop) { return obj[prop]; },
      }),
      setAttribute(name, value) { counter.writes.push(`attr:${name}`); attrs.set(name, String(value)); },
      removeAttribute(name) { counter.writes.push(`rattr:${name}`); attrs.delete(name); },
      hasAttribute(name) { return attrs.has(name); },
      append: (n) => append(el, n),
      remove() { if (el.parentNode) kidsOf(el.parentNode).splice(kidsOf(el.parentNode).indexOf(el), 1); },
      get parentNode() { return el.__parent; },
      set parentNode(v) { el.__parent = v; },
    };
    return el;
  };
  const root = makeSvgPart();
  const created = [];
  const oldDocument = globalThis.document;
  globalThis.document = { createElementNS: () => { const part = makeSvgPart(); created.push(part); return part; } };
  try {
    const view = () => ({
      resolved: false,
      log: [{ bearingDeg: 45, observer: { x: 0, z: 0 }, via: 'bearing' }],
    });
    const liveState = () => ({ mode: 'flight', spectrumPublic: view(), simTime: 0 });
    const helpers = { worldToScreen: ({ x, z }) => ({ x: x * 2, y: z * 3 }) };
    const overlay = mountSpectrumOverlay({ root, state: liveState(), helpers, screens: null });
    assert.ok(overlay, 'the overlay mounts against the fake DOM');
    const svg = created[0];
    const path = svg.__kids[0];

    assert.equal(overlay.wantsFrame(liveState()), true);
    overlay.frame(liveState());
    const afterFirst = counter.count();
    const dWrites = counter.writes.filter((w) => w === 'attr:d').length;
    const displayWrites = counter.writes.filter((w) => w === 'style:display').length;
    assert.equal(dWrites, 1, 'one paint writes the path once');
    assert.equal(displayWrites, 1, 'the first display decision writes once (cache starts empty)');
    for (let i = 0; i < 99; i++) overlay.frame(liveState());
    assert.equal(counter.count(), afterFirst, '99 unchanged frames write nothing');
    assert.equal(overlay.wantsFrame(liveState()), true);

    const goneState = () => ({ mode: 'menu', spectrumPublic: view(), simTime: 0 });
    assert.equal(overlay.wantsFrame(goneState()), true, 'one more frame owes the hide pass');
    overlay.frame(goneState());
    assert.equal(
      counter.writes.filter((w) => w === 'style:display').length, 2,
      'the hide writes display once',
    );
    assert.equal(overlay.wantsFrame(goneState()), false, 'hidden and not live: no more frames owed');

    overlay.frame(liveState());
    assert.equal(
      counter.writes.filter((w) => w === 'style:display').length, 3,
      'the return to live writes display exactly once more (two more in total)',
    );
    assert.equal(
      counter.writes.filter((w) => w === 'attr:d').length, 1,
      'the scan itself never repainted (same simTime)',
    );
  } finally {
    globalThis.document = oldDocument;
  }
});
