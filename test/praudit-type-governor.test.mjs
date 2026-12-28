import test from 'node:test';
import assert from 'node:assert/strict';
import { pumpUiFrame, uiFrameClockBusy } from '../src/ui/uiFrameClock.js';
import { afterLayout, pullAfterLayout } from '../src/ui/hudAvoidRects.js';
import { installTypeGovernor } from '../src/ui/orrery/typeGovernor.js';

test('a hidden station screen waits for idle while a visible screen is governed on the frame', () => {
  const frames = [];
  const idle = [];
  const reads = [];
  class Observer { observe() {} disconnect() {} }
  const win = {
    MutationObserver: Observer,
    performance: { now: () => 0 },
    requestAnimationFrame: cb => { frames.push(cb); return frames.length; },
    requestIdleCallback: cb => { idle.push(cb); return idle.length; },
    getComputedStyle: el => {
      reads.push(el.name);
      return { textTransform: 'uppercase', fontSize: '12px', letterSpacing: '0px', fontStretch: '100%', fontWeight: '500' };
    },
  };
  const doc = {
    defaultView: win,
    getElementById: id => id === 'screens' ? host : null,
    createTreeWalker: () => ({ nextNode: () => null }),
  };
  function screen(name, classes) {
    const cls = new Set(classes);
    const el = {
      name, ownerDocument: doc, isConnected: true, nodeType: 1, tagName: 'DIV',
      namespaceURI: 'http://www.w3.org/1999/xhtml', dataset: {},
      childNodes: [{ nodeType: 3, nodeValue: name }],
      classList: { contains: value => cls.has(value) },
      closest: selector => selector.split(',').some(part => cls.has(part.trim().replace(/^.*\s/, '').replace(/^\./, ''))) ? el : null,
      style: { setProperty() {} },
    };
    return el;
  }
  const host = { children: [screen('station', ['screen', 'sx-berth']), screen('menu', ['screen', 'k-screen', 'sf-screen--visible'])] };
  installTypeGovernor(doc);
  assert.equal(uiFrameClockBusy(), true);
  pumpUiFrame();
  assert.deepEqual(reads, ['menu'], 'the hidden station must not be measured in the visible frame');
  assert.equal(idle.length, 1, 'the hidden station is prewarmed in an idle slice');
  idle.shift()();
  assert.deepEqual(reads, ['menu', 'station']);
});

test('a slow style lookup yields mid-tree and every layout reader runs before label writes', () => {
  let time = 0;
  const activity = [];
  class Observer { observe() {} disconnect() {} }
  const win = {
    MutationObserver: Observer, ResizeObserver: Observer, setTimeout() {},
    performance: { now: () => time },
    getComputedStyle: el => {
      activity.push('read ' + el.name);
      time += 4;
      return { textTransform: 'uppercase', fontSize: '15px', fontStretch: '100%', fontFamily: 'Archivo' };
    },
  };
  const doc = {
    defaultView: win, getElementById: id => id === 'screens' ? host : null,
    createTreeWalker: root => {
      let i = 0;
      return { nextNode: () => root.children[i++] || null };
    },
  };
  function label(name, ...children) {
    return { ownerDocument: doc, isConnected: true, nodeType: 1, tagName: 'B', dataset: {},
      name, children, childNodes: [{ nodeType: 3, nodeValue: name }],
      style: { setProperty(key) { if (key === 'text-transform') activity.push('write ' + name); } } };
  }
  const host = { children: [label('first', label('second'), label('third')), label('fourth')] };
  installTypeGovernor(doc);
  pumpUiFrame();
  pullAfterLayout(doc);
  assert.deepEqual(activity, ['read first', 'read second', 'write first', 'write second']);
  // Let the remaining two reads fit in the same frame as another HUD reader.
  win.getComputedStyle = (el) => {
    activity.push('read ' + el.name);
    return { textTransform: 'uppercase', fontSize: '16px', fontFamily: 'Archivo' };
  };
  pumpUiFrame();
  afterLayout(doc, () => activity.push('other reader'));
  pullAfterLayout(doc);
  assert.deepEqual(activity.slice(4), ['read third', 'read fourth', 'other reader', 'write third', 'write fourth']);
});

test('a queued hidden station is promoted when it starts opening', () => {
  const observers = [];
  const frames = [];
  const idle = [];
  const reads = [];
  class Observer {
    constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); }
    observe(target, options) { this.targets.push({ target, options }); }
    disconnect() {}
  }
  const win = {
    MutationObserver: Observer, performance: { now: () => 0 },
    requestAnimationFrame: cb => { frames.push(cb); return frames.length; },
    requestIdleCallback: cb => { idle.push(cb); return idle.length; },
    getComputedStyle: () => { reads.push('station'); return { textTransform: 'none' }; },
  };
  const doc = { defaultView: win, getElementById: () => host, createTreeWalker: () => ({ nextNode: () => null }) };
  const classes = new Set(['screen', 'sx-berth']);
  const station = {
    ownerDocument: doc, isConnected: true, nodeType: 1, tagName: 'DIV',
    namespaceURI: 'http://www.w3.org/1999/xhtml', dataset: {},
    childNodes: [{ nodeType: 3, nodeValue: 'Station' }],
    classList: { contains: value => classes.has(value) },
    closest: selector => selector.includes('.screen') ? station : null,
    contains: node => node === station, style: { setProperty() {} },
  };
  const host = { children: [station] };
  installTypeGovernor(doc);
  assert.equal(idle.length, 1);
  const visibility = observers.find(observer => observer.targets.some(({ target, options }) => target === station && options.attributes));
  assert.ok(visibility, 'the screen root must be watched for opening');
  classes.add('sf-screen--entering');
  visibility.callback([{ type: 'attributes', target: station }]);
  assert.equal(uiFrameClockBusy(), true, 'opening moves pending type work to the next frame');
  pumpUiFrame();
  assert.deepEqual(reads, ['station']);
});

test('closing the screen stack parks interrupted work until the next screen opens', () => {
  let now = 0;
  const idle = [], reads = [], observers = [];
  class Observer {
    constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); }
    observe(target, options) { this.targets.push({ target, options }); }
  }
  const doc = {
    defaultView: {
      MutationObserver: Observer, performance: { now: () => now },
      requestIdleCallback(fn) { return idle.push(fn); },
      getComputedStyle(node) {
        reads.push(node.name);
        now += 8;
        return { textTransform: 'none' };
      },
    },
    getElementById: () => host,
    createTreeWalker(root) { let i = 0; return { nextNode: () => root.children[i++] || null }; },
  };
  const label = name => ({
    name, isConnected: true, nodeType: 1, tagName: 'DIV', ownerDocument: doc, children: [],
    childNodes: [{ nodeType: 3, nodeValue: name }], style: {},
  });
  function screen(name, active) {
    const el = label(name);
    el.active = active;
    el.classList = { contains: key => key === 'sf-screen--entering' && el.active };
    el.closest = () => el;
    el.contains = n => el.children.includes(n);
    return el;
  }
  const first = screen('first', true), next = screen('next', false);
  first.children.push(label('second'));
  const host = { children: [first, next], style: { display: 'flex' } };
  installTypeGovernor(doc);
  const watch = observers.find(o => o.targets.some(t => t.target === host && t.options.attributes));
  pumpUiFrame();
  assert.deepEqual(reads, ['first']);
  // One visible slice has already been requested. Close before it runs.
  first.active = false;
  host.style.display = 'none';
  watch.callback([{ target: host }, { target: first }]);
  pumpUiFrame();
  assert.equal(uiFrameClockBusy(), false);
  assert.equal(idle.length, 0);
  assert.deepEqual(reads, ['first']);
  next.active = true;
  host.style.display = 'flex';
  watch.callback([{ target: host }, { target: next }]);
  pumpUiFrame();
  assert.deepEqual(reads, ['first', 'next'], 'the newly opened screen goes first');
  pumpUiFrame();
  assert.equal(idle.length, 1);
  // An idle callback already offered by the browser must also stand down.
  host.style.display = 'none';
  watch.callback([{ target: host }]);
  idle.shift()();
  assert.equal(idle.length, 0);
  assert.deepEqual(reads, ['first', 'next']);
  host.style.display = 'flex';
  watch.callback([{ target: host }]);
  idle.shift()();
  assert.deepEqual(reads, ['first', 'next', 'second'], 'idle prewarm continues at the next label');
});
