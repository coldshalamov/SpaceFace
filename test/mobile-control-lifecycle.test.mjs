// Phone controls: what the real view does when a touch is interrupted. The view is mounted against a tiny
// stand-in document (no layout, no browser): these pin which contacts, wheels, dialogs and flags are left
// standing after pointercancel, blur, rotation, a modal opening or a missing browser capability.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MobileGestures } from '../src/systems/mobile/model.js';
import { mountMobileView } from '../src/systems/mobile/view.js';
import { POWER_PAGES } from '../src/systems/mobile/catalog.js';
import { enhanceMobileTouch } from '../src/systems/mobile/bridge.js';
import { createReadModel, applySpawnInfos, applyEntityVitals } from '../src/sim/runtime/simReadModel.js';
import { installSimCommandSink } from '../src/core/simLaneCommands.js';
import { createLaneTouchSurface } from '../src/systems/mobile/laneTouchSurface.js';
import { createTouch } from '../src/systems/touch.js';
import { handsFlight } from './helpers/handsFlight.mjs';

const camel = k => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const VOID = new Set(['input', 'br', 'img', 'meta', 'link', 'hr']);

class Elem {
  constructor(tag, doc) {
    this.tag = tag; this.doc = doc; this.attrs = {}; this.dataset = {}; this.children = []; this.parent = null;
    this.hidden = false; this.listeners = []; this.captured = new Set(); this.rect = { left: 0, top: 0, right: 0, bottom: 0 };
    this.style = { props: {}, setProperty(k, v) { this.props[k] = String(v); }, removeProperty(k) { delete this.props[k]; } };
    this._classes = new Set(); this._text = '';
    const set = this._classes;
    this.classList = { add: (...c) => c.forEach(x => set.add(x)), remove: (...c) => c.forEach(x => set.delete(x)), contains: c => set.has(c) };
  }
  set className(v) { this._classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach(c => this._classes.add(c)); }
  get className() { return [...this._classes].join(' '); }
  set id(v) { this.setAttribute('id', v); }
  get id() { return this.attrs.id ?? ''; }
  set textContent(v) { this._text = String(v); }
  get textContent() { return this._text; }
  // a real element mirrors the hidden attribute into its property and data-* attributes into dataset
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k === 'class') this.className = v;
    if (k === 'hidden') this.hidden = true;
    if (k.startsWith('data-')) this.dataset[camel(k.slice(5))] = String(v);
  }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; if (k.startsWith('data-')) delete this.dataset[camel(k.slice(5))]; }
  appendChild(c) { c.remove(); c.parent = this; this.children.push(c); return c; }
  append(...cs) { cs.forEach(c => this.appendChild(c)); }
  insertBefore(c, ref) { c.remove(); c.parent = this; const i = this.children.indexOf(ref); if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; }
  replaceChildren(...cs) { this.children = []; cs.forEach(c => this.appendChild(c)); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this); this.parent = null; }
  set innerHTML(html) { this.children = []; parseInto(this, String(html)); }
  get innerHTML() { return ''; }
  addEventListener(type, fn, opts) { this.listeners.push({ type, fn, capture: opts === true || !!opts?.capture }); }
  removeEventListener(type, fn) { this.listeners = this.listeners.filter(l => !(l.type === type && l.fn === fn)); }
  click() { const e = makeEvent('click', { detail: 1, target: this }); for (const l of [...this.listeners]) if (l.type === 'click') l.fn(e); return e; }
  focus() { this.doc.focused = this; }
  getBoundingClientRect() { const r = this.rect; return { ...r, width: r.right - r.left, height: r.bottom - r.top }; }
  setPointerCapture(id) { this.captured.add(id); }
  hasPointerCapture(id) { return this.captured.has(id); }
  // the browser reports the release as an event; firing it inline is the hardest ordering for the view to survive
  releasePointerCapture(id) { if (this.captured.delete(id)) this.doc.win.dispatch(makeEvent('lostpointercapture', { pointerId: id, target: this })); }
  attr(name) { return name in this.attrs ? this.attrs[name] : (name.startsWith('data-') && camel(name.slice(5)) in this.dataset ? this.dataset[camel(name.slice(5))] : null); }
  matches(selector) { return selector.split(',').some(s => matchesCompound(this, s.trim())); }
  closest(selector) { for (let n = this; n; n = n.parent) if (n.matches(selector)) return n; return null; }
  querySelectorAll(selector, out = []) { for (const c of this.children) { if (c.matches(selector)) out.push(c); c.querySelectorAll(selector, out); } return out; }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}
class Dialog extends Elem {
  constructor(tag, doc) { super(tag, doc); this.open = false; }
  showModal() { if (this.open) throw new Error('InvalidStateError'); this.open = true; }
  close() { this.open = false; }
}

/** One simple selector: optional tag, then IDs, classes and attributes. */
function matchesCompound(el, s) {
  const m = /^([a-z][\w-]*)?((?:[.#][\w-]+|\[[^\]]+\])*)$/i.exec(s);
  if (!m) throw new Error(`the stand-in document cannot match "${s}"`);
  if (m[1] && el.tag !== m[1].toLowerCase()) return false;
  for (const part of m[2].match(/[.#][\w-]+|\[[^\]]+\]/g) || []) {
    if (part[0] === '#') { if (el.id !== part.slice(1)) return false; continue; }
    if (part[0] === '.') { if (!el._classes.has(part.slice(1))) return false; continue; }
    const [, name, want] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(part);
    const got = el.attr(name);
    if (got == null || (want != null && got !== want)) return false;
  }
  return true;
}

/** Tags and double-quoted attributes only: that is all the deck's own templates use. Text is not kept. */
function parseInto(parent, html) {
  const stack = [parent];
  const re = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*(\/?)>/g;
  for (let m; (m = re.exec(html));) {
    const [, closing, tag, attrs, selfClose] = m;
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const el = parent.doc.createElement(tag.toLowerCase());
    for (const a of attrs.matchAll(/\s+([^\s=>/]+)(?:="([^"]*)")?/g)) el.setAttribute(a[1], a[2] ?? '');
    stack[stack.length - 1].appendChild(el);
    if (!selfClose && !VOID.has(el.tag)) stack.push(el);
  }
}

function makeEvent(type, init = {}) {
  const e = { type, cancelable: true, defaultPrevented: false, stopped: false, ...init };
  e.preventDefault = () => { e.defaultPrevented = true; };
  e.stopImmediatePropagation = () => { e.stopped = true; };
  return e;
}

function makeWorld({ width = 390, height = 844, visibleHeight = null } = {}) {
  const frames = []; const clock = { now: 1000 };
  const win = {
    innerWidth: width, innerHeight: height, listeners: [], visualViewport: null, navigator: {},
    performance: { now: () => clock.now },
    requestAnimationFrame: fn => frames.push(fn), cancelAnimationFrame() {},
    MutationObserver: class { observe() {} disconnect() {} },
    confirm: () => true,
    addEventListener(type, fn, opts) { this.listeners.push({ type, fn, capture: opts === true || !!opts?.capture }); },
    removeEventListener(type, fn) { this.listeners = this.listeners.filter(l => !(l.type === type && l.fn === fn)); },
    // capture-phase listeners run first, then the rest; stopImmediatePropagation ends the walk
    dispatch(e) {
      const hits = this.listeners.filter(l => l.type === e.type);
      for (const l of [...hits.filter(l => l.capture), ...hits.filter(l => !l.capture)]) { if (e.stopped) break; l.fn(e); }
      return e;
    },
  };
  const doc = {
    win, hidden: false, focused: null, listeners: [], head: null, body: null, documentElement: null,
    createElement(tag) { return tag === 'dialog' ? new Dialog(tag, this) : new Elem(tag, this); },
    createElementNS(_ns, tag) { return new Elem(tag, this); },
    getElementById(id) { const walk = n => (n.attrs.id === id ? n : n.children.map(walk).find(Boolean)); return walk(this.documentElement) || null; },
    querySelector() { return null; },
    addEventListener(type, fn) { this.listeners.push({ type, fn }); },
    removeEventListener(type, fn) { this.listeners = this.listeners.filter(l => !(l.type === type && l.fn === fn)); },
  };
  if (visibleHeight) {
    win.visualViewport = { height: visibleHeight, scale: 1, listeners: [],
      addEventListener(type, fn) { this.listeners.push({ type, fn }); },
      removeEventListener(type, fn) { this.listeners = this.listeners.filter(l => !(l.type === type && l.fn === fn)); },
      resize(height) { this.height = height; this.listeners.filter(l => l.type === 'resize').forEach(l => l.fn()); },
    };
  }
  doc.documentElement = new Elem('html', doc); doc.head = new Elem('head', doc); doc.body = new Elem('body', doc);
  doc.documentElement.append(doc.head, doc.body);
  const canvas = new Elem('canvas', doc); canvas.setAttribute('id', 'gl-canvas'); doc.body.append(canvas);
  return { win, doc, canvas, frames, clock };
}

/** A 390x844 phone in flight with the real view mounted. `finger` drives pointer events through the window. */
function mount(options) {
  const world = makeWorld(options); const { win, doc } = world;
  globalThis.document = doc; // svg() and the motion helpers read the global document
  const state = { tick: 1, mode: 'flight', playerId: 1, paused: false, player: { alive: true }, ui: { screenStack: [] }, input: {}, entities: new Map() };
  const model = new MobileGestures();
  const calls = { activate: [], reset: [] };
  const cfg = {};
  const view = mountMobileView({
    state, model, win, doc, config: () => cfg,
    onFlick: options?.onFlick,
    activate: power => calls.activate.push(power.id), reset: role => calls.reset.push(role ?? null),
    saveConfig: (k, v) => { cfg[k] = v; },
  });
  const q = s => view.root.querySelector(s);
  // the rects a portrait phone would report: pause top right, the powers handle on the right edge, gun and tether bottom right
  q('.mf-pause').rect = { left: 322, top: 10, right: 374, bottom: 62 };
  q('.mf-edge').rect = { left: 342, top: 406, right: 390, bottom: 538 };
  q('.mf-gun').rect = { left: 282, top: 670, right: 378, bottom: 766 };
  q('.mf-tether').rect = { left: 182, top: 748, right: 260, bottom: 826 };
  const flush = () => { for (let i = 0; i < 4 && world.frames.length; i += 1) world.frames.splice(0).forEach(f => f()); };
  // stands in for the legacy mouse input, which attaches after the deck and must not see what the deck owns
  const legacy = { cancels: 0 };
  win.addEventListener('pointercancel', () => { legacy.cancels += 1; });
  let t = 0;
  const send = (type, id, x, y, target) => win.dispatch(makeEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, timeStamp: (t += 16), target: target || world.canvas }));
  const finger = {
    down: (id, x, y, target) => send('pointerdown', id, x, y, target),
    move: (id, x, y, target) => send('pointermove', id, x, y, target),
    up: (id, x, y, target) => send('pointerup', id, x, y, target),
    cancel: (id, x, y, target) => send('pointercancel', id, x, y, target),
  };
  const fire = (type, init) => win.dispatch(makeEvent(type, init));
  const fireDoc = type => doc.listeners.filter(l => l.type === type).forEach(l => l.fn(makeEvent(type)));
  const guide = doc.body.children.find(c => c.tag === 'dialog');
  return { ...world, state, model, view, calls, q, flush, finger, legacy, fire, fireDoc, guide, dispose() { view.destroy(); delete globalThis.document; } };
}

/** A tap on the powers handle: the wheel opens and stays open on bank `bank`. */
function pinWheel(w, bank = 0) {
  const edge = w.q('.mf-edge');
  w.model.wheelPage = bank;
  w.finger.down(9, 366, 470, edge);
  w.finger.up(9, 366, 470, edge);
}
const wheelOpen = w => w.q('.mf-wheel').hidden === false;

for (const lane of ['local', 'worker']) {
  test(`${lane} phone deck keeps one press, independent aim and boost after a remap, then cancels cleanly`, t => {
    const { win, doc, frames, canvas } = makeWorld({ width: 844, height: 390 });
    const { state, host, line, bus, step } = handsFlight(t, lane === 'local'
      ? { createTouch, mobileSeams: { win, doc }, helpers: {} } : {});
    line.active = false;
    state.settings.controls.touch = { enabled: true };
    state.settings.controls.bindings = { boost: ['KeyU'], fire: ['KeyI'], tether: ['KeyO'], shove: ['KeyP'] };
    state.settings.accessibility.holdToToggle = { boost: true, reelIn: true };
    const requests = [];
    bus.on('touch:uiAction', ({ action }) => {
      requests.push(action);
      if (action === 'pause') state.ui.screenStack = ['pause'];
    });
    globalThis.window = win;
    globalThis.document = doc;
    let surface, removeSink;
    const key = selector => doc.body.querySelector(selector);
    let ms = 0;
    const finger = (type, pointerId, clientX, clientY, target = canvas) =>
      win.dispatch(makeEvent('pointer' + type, {
        pointerId, pointerType: 'touch', clientX, clientY, target, timeStamp: (ms += 16),
      }));
    const sample = () => {
      frames.splice(0).forEach(fn => fn());
      // The display loop now samples the worker surface, even between fixed steps.
      surface?.tick(ms += 16);
    };
    const tick = () => { sample(); return step(); };
    try {
      if (lane === 'worker') {
        removeSink = installSimCommandSink(({ d }) => { if (d) host.ingestLaneDomEvent(structuredClone(d)); });
        surface = createLaneTouchSurface({ state, bus, helpers: {} });
      } else host.touch.autoDetect();
      tick();
      finger('down', 1, 80, 250);
      finger('move', 1, 140, 250);
      key('.mf-boost').click();
      finger('down', 2, 715, 280, key('.mf-gun'));
      finger('move', 2, 715, 190);
      key('[data-power="shove"]').click();
      assert.equal(tick().deployRepulsor, true);
      assert.equal(host.touch.actions.shove.pressed, true);
      assert.equal(host.touch.lastActiveTick, state.tick);
      assert.equal(state.input.fire, true);
      assert.equal(state.input.boost, true);
      assert.ok(state.input.moveZ > 0, 'the left thumb still flies forward');
      assert.ok(Number.isFinite(state.input.flyHeading), 'and says where it points, which is where a kick goes');
      assert.ok(Math.abs(state.input.flyHeading - host.touch.axes.heading) < 1e-9);
      assert.ok(state.input.aimIntentActive && state.input.aimWorld.z > 0, 'the gun drag aims off the nose');
      assert.equal(step().deployRepulsor, false, 'a second simulation tick cannot replay the tap');
      assert.equal(host.touch.actions.shove.pressed, false, 'the device edge is spent even without another frame');
      assert.equal(key('.mf-beam').dataset.rope, '0', 'nothing on the Rope: the gun line keeps its dashes');
      line.active = true;
      tick();
      assert.equal(key('.mf-beam').dataset.rope, '1', 'something on the Rope: only the throw line is dashed');
      line.active = false;
      tick();
      assert.equal(key('.mf-beam').dataset.rope, '0', 'let go: the dashes come back');
      finger('cancel', 2, 715, 190);
      assert.equal(tick().deployRepulsor, false);
      assert.equal(state.input.fire, false);
      assert.equal(state.input.boost, true, 'losing the gun does not cancel the other thumb');

      finger('down', 3, 620, 300, key('.mf-tether'));
      assert.equal(tick().tetherFire, true);
      finger('move', 3, 620, 245);
      const drag = tick();
      assert.equal(drag.tetherFire, false, 'dragging does not latch again');
      assert.equal(drag.reelDelta, -1);
      finger('cancel', 3, 620, 245);
      const cancelled = tick();
      assert.equal(cancelled.tetherCut || cancelled.tetherFire, false);
      assert.equal(cancelled.reelDelta, 0, 'cancellation releases the reel latch');

      finger('down', 5, 620, 300, key('.mf-tether'));
      finger('move', 5, 620, 245);
      assert.equal(tick().reelDelta, -1);
      finger('down', 6, 235, 250);
      finger('move', 6, 275, 250);
      assert.equal(tick().reelDelta, 0, 'a pinch taking over cancels even a displaced Rope contact');
      finger('up', 6, 275, 250);
      assert.equal(tick().reelDelta, 0, 'ending the pinch cannot revive the cancelled drag');
      finger('up', 5, 620, 245);

      finger('down', 4, 715, 280, key('.mf-gun'));
      key('[data-power="shove"]').click();
      // A held gun and a complete power tap can both be queued in slow time.
      if (surface) { sample(); sample(); }
      key('.mf-pause').click();
      sample(); // The menu can open and close without a simulation tick in between.
      assert.deepEqual(requests, ['pause']);
      state.ui.screenStack = [];
      assert.equal(tick().deployRepulsor, false, 'a queued tap cannot escape pause');
      assert.equal(state.input.fire, false, 'a queued gun press cannot escape pause');
      assert.equal(state.input.boost, false);
      assert.equal(Math.abs(state.input.moveZ), 0);
      finger('up', 4, 715, 280);
      finger('up', 1, 140, 250);
      tick();
      assert.equal(state.input.fire || state.input.boost, false, 'old releases stay silent');
      finger('down', 7, 715, 280, key('.mf-gun'));
      tick();
      assert.equal(state.input.fire, true, 'the first fresh press after pause works');
      finger('up', 7, 715, 280);
      tick();
      assert.equal(state.input.fire, false);
      assert.equal(host.touch.actions.fire.released, true);
      step();
      assert.equal(host.touch.actions.fire.released, false, 'one release lasts only one simulation step');
      assert.deepEqual(Object.keys(host._keys), [], 'no keyboard binding was injected');
    } finally {
      surface?.dispose();
      removeSink?.();
      if (!surface) host.touch.destroy();
      delete globalThis.document;
      delete globalThis.window;
    }
  });
}

test('the nearby Swarm Select key arms only a presented floor quote', () => {
  const w = mount();
  try {
    w.state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', arenaId: 'helios_core' };
    w.state.entities.set(w.state.playerId, { pos: { x: 0, z: 0 }, alive: true });
    w.state.entities.set('forge', { id: 'forge', pos: { x: 30, z: 0 }, data: {
      kind: 'swarm_floor_pad', swarmFloorPad: { padId: 'foundry-forge', kind: 'forge', price: 3500 },
    } });
    const key = w.q('.mf-dock');
    const pads = w.doc.createElement('div');
    pads.id = 'sf-floorpads';
    const quote = w.doc.createElement('div');
    pads.appendChild(quote);
    w.doc.body.appendChild(pads);

    w.view.render();
    assert.equal(key.hidden, false, 'the nearby interaction keeps its space in the touch deck');
    key.click();
    assert.deepEqual(w.calls.activate, [], 'a nearby pad with no visible quote cannot be selected');
    assert.equal(key.disabled, true);

    quote.setAttribute('data-floor-quote', 'another-pad');
    w.view.render();
    assert.equal(key.disabled, true);
    quote.setAttribute('data-floor-quote', 'forge');
    w.view.render();
    assert.equal(key.disabled, false);
    assert.equal(key.querySelector('span').textContent, 'Select');
    key.click();
    assert.deepEqual(w.calls.activate, ['dock']);
    assert.equal(w.view.taught.has('dock'), false, 'Select does not teach station docking');

    quote.removeAttribute('data-floor-quote');
    w.view.render();
    assert.equal(key.disabled, true);
    w.view.setDockReady(true);
    w.view.render();
    assert.equal(key.disabled, false);
    assert.equal(key.querySelector('span').textContent, 'Dock');
    key.click();
    assert.equal(w.view.taught.has('dock'), true);
  } finally { w.dispose(); }
});

test('a touch pilot can open More, pick Flight, then Scan to request a scanner pulse', () => {
  const w = mount();
  try {
    const powers = w.q('.mf-edge');
    assert.match(powers.getAttribute('aria-label'), /^All powers:/);
    w.finger.down(1, 366, 470, powers);
    w.finger.up(1, 366, 470, powers);
    assert.equal(wheelOpen(w), true);

    const flight = w.q('.mf-tabs').children.find(button => button.textContent === 'Flight');
    assert.ok(flight);
    flight.click();
    const scan = w.q('.mf-wheel').querySelector('[aria-label="SCAN. Pulse the scanner."]');
    assert.ok(scan);
    scan.click();
    assert.deepEqual(w.calls.activate, ['scanPulse']);
    assert.equal(wheelOpen(w), false);
  } finally { w.dispose(); }
});

test('a deliberate throw flick spends the gesture once and does not boost', () => {
  const flicks = [];
  const w = mount({ onFlick: (flick) => { flicks.push(flick); return true; } });
  try {
    w.finger.down(1, 120, 420);
    w.finger.move(1, 175, 420);
    w.finger.up(1, 205, 420);
    assert.equal(flicks.length, 1);
    assert.ok(flicks[0].x > 0 && flicks[0].y === 0);
    assert.equal(w.model.sample(1 / 60).flight.boost, false);
    w.finger.down(2, 120, 420);
    w.finger.move(2, 205, 420);
    w.finger.cancel(2, 205, 420);
    assert.equal(flicks.length, 1);
  } finally { w.dispose(); }
});

test('the phone Energy and Boost meters read full, spent and replenished worker resources', () => {
  const w = mount();
  try {
    const readModel = createReadModel();
    applySpawnInfos(readModel, [{entityId:1,type:'ship',vitals:{cap:80,capMax:80,boostEnergy:12,boostMax:12}}]);
    w.state.entities = readModel.entities;
    const meter = name => w.q(`[data-read="${name}"]`);
    const paint = () => { w.clock.now += 300; w.view.render(); };
    paint();
    assert.equal(meter('energy').style.transform, 'scaleX(1.000)');
    assert.equal(meter('boost').style.transform, 'scaleX(1.000)');
    applyEntityVitals(readModel, [[1,{cap:0,boostEnergy:3}]]);
    paint();
    assert.equal(meter('energy').style.transform, 'scaleX(0.000)');
    assert.equal(meter('energy').closest('.mf-row').getAttribute('aria-valuetext'), '0%');
    assert.equal(meter('boost').style.transform, 'scaleX(0.250)');
    assert.equal(meter('boost').closest('.mf-row').dataset.low, '1');
    applyEntityVitals(readModel, [[1,{cap:40,boostEnergy:12}]]);
    paint();
    assert.equal(meter('energy').style.transform, 'scaleX(0.500)');
    assert.equal(meter('boost').style.transform, 'scaleX(1.000)');
    assert.equal(meter('boost').closest('.mf-row').dataset.low, '0');
  } finally { w.dispose(); }
});

test('a law notice scroll gesture does not start flight; empty space still does', () => {
  const w = mount();
  try {
    const notice = w.doc.createElement('aside');
    notice.id = 'sf-sector-law';
    const text = w.doc.createElement('span');
    notice.appendChild(text);
    w.doc.body.appendChild(notice);
    const down = w.finger.down(1, 120, 400, text);
    w.finger.move(1, 120, 350, text);
    w.finger.up(1, 120, 350, text);
    assert.equal(down.defaultPrevented, false, 'native scrolling is not intercepted');
    assert.equal(w.model.stick, null);
    assert.equal(w.model.pointers.size, 0);
    w.finger.down(2, 120, 600);
    assert.ok(w.model.stick, 'ordinary background contact still flies');
    w.finger.up(2, 120, 600);
  } finally { w.dispose(); }
});

test('a thumb on empty space flies, and a cancelled touch leaves nothing drawn or held', () => {
  const w = mount();
  try {
    const down = w.finger.down(1, 120, 600);
    assert.equal(down.defaultPrevented, true, 'the deck takes the touch');
    assert.ok(w.model.stick, 'stick contact begun');
    w.flush();
    assert.equal(w.q('.mf-stick').hidden, false);
    w.finger.cancel(1, 120, 600);
    assert.equal(w.model.pointers.size, 0);
    assert.equal(w.legacy.cancels, 0, 'the legacy input never sees a touch the deck owned');
    assert.equal(w.q('.mf-stick').hidden, true, 'a cancelled contact does not leave the stick drawn');
    assert.equal(w.canvas.captured.size, 0, 'capture is handed back');
  } finally { w.dispose(); }
});

for (const [name, interrupt] of [
  ['the window losing focus', w => w.fire('blur')],
  ['the page being hidden', w => w.fire('pagehide')],
  ['the tab going to the background', w => { w.doc.hidden = true; w.fireDoc('visibilitychange'); }],
]) {
  test(`${name} lets go of every held thumb, and the next touches start clean`, () => {
    const w = mount();
    try {
      w.finger.down(1, 120, 600);
      w.finger.down(2, 330, 700, w.q('.mf-gun'));
      assert.equal(w.model.pointers.size, 2);
      w.flush();
      assert.equal(w.q('.mf-gun').dataset.held, '1');
      interrupt(w);
      assert.equal(w.model.pointers.size, 0, 'no contact survives');
      assert.equal(w.canvas.captured.size + w.q('.mf-gun').captured.size, 0, 'no capture survives');
      assert.equal(w.q('.mf-stick').hidden, true);
      assert.ok(w.calls.reset.includes(null), 'the input adapter is told to go neutral');
      w.doc.hidden = false;
      w.flush();
      assert.equal(w.q('.mf-gun').dataset.held, '0', 'the gun key stops reading as held');
      // the fingers are still down on the glass: their later events must not revive anything
      w.finger.move(1, 140, 560);
      w.finger.up(1, 140, 560);
      w.finger.up(2, 330, 700, w.q('.mf-gun'));
      assert.equal(w.model.pointers.size, 0);
      // and the same pointer ids, touching again, are claimed afresh
      w.finger.down(1, 100, 500);
      w.finger.down(2, 330, 700, w.q('.mf-gun'));
      assert.ok(w.model.stick && w.model.held('fire'));
    } finally { w.dispose(); }
  });
}

test('a tap in open space puts the More panel away and flies on in one touch', () => {
  const w = mount();
  try {
    const edge = w.q('.mf-edge');
    w.finger.down(3, 366, 470, edge);
    assert.equal(wheelOpen(w), true);
    assert.equal(w.doc.documentElement.dataset.sfMobileWheel, '1');
    assert.equal(edge.getAttribute('aria-expanded'), 'true');
    // A thumb inside the panel is the panel's; a contact in open space closes it and becomes flight.
    const panel = w.q('.mf-wheel-panel');
    w.finger.down(4, 200, 300, panel);
    assert.equal(wheelOpen(w), true, 'the panel keeps its own touches');
    w.finger.up(4, 200, 300, panel);
    w.finger.down(5, 40, 620);
    assert.equal(wheelOpen(w), false);
    assert.equal(w.doc.documentElement.dataset.sfMobileWheel, '0');
    assert.equal(edge.getAttribute('aria-expanded'), 'false');
    assert.ok(w.model.stick, 'the closing touch flies');
    assert.deepEqual(w.calls.activate, [], 'no power was requested');
    w.finger.up(5, 40, 620);
    assert.equal(w.model.pointers.size, 0);
  } finally { w.dispose(); }
});

test('a modal opening over a pinned wheel puts it away, and it stays shut when the modal closes', () => {
  const w = mount();
  try {
    pinWheel(w);
    assert.equal(wheelOpen(w), true);
    w.state.ui.screenStack.push('missionOffer');
    w.view.render();
    assert.equal(wheelOpen(w), false);
    assert.equal(w.doc.documentElement.dataset.sfMobileWheel, '0');
    assert.equal(w.q('.mf-edge').getAttribute('aria-expanded'), 'false');
    assert.equal(w.q('.mf-flight').hidden, true);
    w.state.ui.screenStack.length = 0;
    w.view.render();
    assert.equal(w.q('.mf-flight').hidden, false, 'flight controls return with the modal gone');
    assert.equal(wheelOpen(w), false, 'the wheel does not come back by itself');
    w.finger.down(5, 120, 600);
    assert.ok(w.model.stick, 'the first touch after the modal flies');
  } finally { w.dispose(); }
});

test('rotating the phone lets go of the stick and the pinned wheel; a small resize does not', () => {
  const w = mount();
  try {
    w.finger.down(1, 120, 600);
    w.flush();
    assert.equal(w.q('.mf-stick').hidden, false, 'the stick is on screen');
    pinWheel(w);
    assert.equal(wheelOpen(w), true);
    w.win.innerWidth = 394; w.fire('resize'); // the address bar or a scrollbar
    assert.ok(w.model.stick, 'the stick survives a small resize');
    assert.equal(wheelOpen(w), true);
    w.win.innerWidth = 844; w.win.innerHeight = 390; w.fire('resize'); // portrait to landscape
    assert.equal(w.model.pointers.size, 0);
    assert.equal(wheelOpen(w), false);
    assert.equal(w.doc.documentElement.dataset.sfMobileWheel, '0');
    assert.equal(w.q('.mf-stick').hidden, true);
  } finally { w.dispose(); }
});

test('the portrait card fences flight, and returning to landscape needs fresh touches', () => {
  const w = mount({ width: 844, height: 390, visibleHeight: 390 });
  try {
    w.doc.documentElement.dataset.sfMobile = '1';
    w.view.render();
    const portrait = w.q('.mf-portrait');
    w.finger.down(1, 120, 300);
    w.finger.down(2, 720, 300);
    assert.ok(w.model.stick && w.model.held('fire'));
    w.win.visualViewport.resize(356);
    assert.ok(w.model.stick && w.model.held('fire'), 'landscape browser chrome keeps both contacts');

    w.win.innerWidth = 390;
    w.win.innerHeight = 844;
    w.win.visualViewport.height = 844;
    w.fire('resize');
    assert.equal(w.model.pointers.size, 0);
    assert.ok(w.calls.reset.includes(null));
    w.flush();
    assert.equal(w.doc.documentElement.dataset.sfMobileFlight, '0');
    assert.equal(w.q('.mf-flight').hidden, true);
    const onCard = w.finger.down(3, 300, 400, portrait);
    assert.equal(onCard.defaultPrevented, true);
    assert.equal(w.model.pointers.size, 0);
    assert.equal(w.model.held('fire'), false);
    assert.equal(w.canvas.captured.size + w.q('.mf-gun').captured.size, 0);

    w.win.innerWidth = 844;
    w.win.innerHeight = 390;
    w.win.visualViewport.height = 390;
    w.fire('resize');
    w.flush();
    assert.equal(w.doc.documentElement.dataset.sfMobileFlight, '1');
    w.finger.move(2, 720, 280);
    assert.equal(w.model.held('fire'), false);
    w.finger.down(4, 720, 280);
    assert.equal(w.model.held('fire'), true);
  } finally { w.dispose(); }
});

test('the iPhone browser bar relays out a pinned wheel without losing the other thumb', () => {
  const w = mount({ visibleHeight: 724 });
  try {
    w.finger.down(1, 100, 540); pinWheel(w);
    w.win.visualViewport.resize(664);
    assert.ok(w.model.stick, 'browser chrome does not cancel the flight thumb');
    assert.equal(wheelOpen(w), true);
    assert.equal(w.view.root.style.height, '664px');
    assert.equal(w.q('.mf-wheel').dataset.orbit, '1');
    const nodes = w.q('.mf-nodes').children;
    for (const n of nodes) assert.ok(Number.parseFloat(n.style.top) < 490, 'all powers clear the key cluster');
  } finally { w.dispose(); }
});

test('the More panel carries the seventh power and the other thumb keeps flying', () => {
  const w = mount({ height: 664 });
  try {
    w.finger.down(1, 40, 520);
    const edge = w.q('.mf-edge');
    w.finger.down(2, 366, 360, edge);
    assert.equal(wheelOpen(w), true);
    const gyre = w.q('.mf-nodes').children[6];
    gyre.click();
    assert.deepEqual(w.calls.activate, ['gyreSnare']);
    assert.equal(wheelOpen(w), false); assert.ok(w.model.stick, 'the other thumb keeps flying');
  } finally { w.dispose(); }
});

test('a landscape tap pins the wheel at the same place as its first contact', () => {
  const w = mount({ width:844, height:390 });
  try {
    const edge = w.q('.mf-edge');
    w.finger.down(2, 820, 120, edge);
    const first = w.q('.mf-nodes').children[0].style.top;
    w.finger.up(2, 820, 120, edge);
    assert.equal(w.q('.mf-nodes').children[0].style.top, first, 'pinning never jumps the power rail into its tabs');
  } finally { w.dispose(); }
});

test('Touch guide from the wheel opens the guide over a cleared deck, and Ready hands flight back', () => {
  const w = mount();
  try {
    pinWheel(w, 3);
    const help = POWER_PAGES[3].powers.findIndex(p => p.id === 'help');
    assert.ok(help >= 0);
    w.q('.mf-nodes').children[help].click();
    assert.deepEqual(w.calls.activate, ['pause'], 'the game is paused behind the guide');
    assert.equal(w.guide.open, true);
    assert.equal(wheelOpen(w), false);
    w.flush();
    assert.equal(w.q('.mf-flight').hidden, true, 'flight controls step aside for the dialog');
    const touch = w.finger.down(6, 120, 600);
    assert.equal(touch.defaultPrevented, false, 'a touch on the dialog is the dialog\'s');
    assert.equal(w.model.pointers.size, 0);
    w.guide.querySelector('[data-close]').click();
    assert.equal(w.guide.open, false);
    w.flush();
    assert.equal(w.q('.mf-flight').hidden, false);
  } finally { w.dispose(); }
});

async function pressFullscreen(w) {
  const index = POWER_PAGES[3].powers.findIndex(p => p.id === 'fullscreen');
  assert.ok(index >= 0);
  pinWheel(w, 3);
  w.q('.mf-nodes').children[index].click();
  await new Promise(resolve => setTimeout(resolve, 0)); // a refusal arrives as a rejected promise
}

test('Fullscreen on a browser without the Fullscreen API says so instead of doing nothing', async () => {
  const w = mount(); // iPhone Safari has no element fullscreen: documentElement.requestFullscreen is absent
  try {
    await pressFullscreen(w);
    const toast = w.q('.mf-toast');
    assert.equal(toast.hidden, false);
    assert.match(toast.textContent, /fullscreen unavailable/i);
    assert.equal(wheelOpen(w), false, 'the wheel still closes');
  } finally { w.dispose(); }
});

test('Fullscreen that is refused or throws says so; fullscreen that works stays quiet', async () => {
  for (const [label, request, quiet] of [
    ['refused', () => Promise.reject(new Error('denied')), false],
    ['throws', () => { throw new TypeError('not allowed'); }, false],
    ['works', () => Promise.resolve(), true],
  ]) {
    const w = mount();
    try {
      let asked = 0;
      w.doc.documentElement.requestFullscreen = function requestFullscreen() { asked += 1; return request(); };
      await pressFullscreen(w);
      assert.equal(asked, 1, `${label}: the request is made once, inside the gesture`);
      assert.equal(w.q('.mf-toast').hidden, quiet, label);
    } finally { w.dispose(); }
  }
});

test('the gyre verb latches on the touch deck and reaches acts.gyreSnare', t => {
  // The catalog row is the verb's ONLY door onto the deck — kind 'toggle' so a
  // tap holds the latch until a second tap bowls (the desktop contract).
  const power = POWER_PAGES.flatMap(p => p.powers).find(p => p.id === 'gyreSnare');
  assert.ok(power, 'gyreSnare is in POWER_PAGES — a missing row is a dead verb');
  assert.equal(power.kind, 'toggle', 'tap lashes, tap again bowls');

  const { state, host, step } = handsFlight(t, { createTouch, mobileSeams: {
    doc: { body: {} }, win: {}, mountView: () => ({ root: {}, render() {}, destroy() {} }),
  } });
  state.settings.accessibility.holdToToggle = { gyreSnare: true };
  host.touch.setEnabled(true);
  host.touch.mobile.activate(power);
  assert.equal(step().gyreSnare, true);
  assert.equal(step().gyreSnare, true, 'the first tap holds across ticks');
  host.touch.mobile.activate(power);
  assert.equal(step().gyreSnare, false, 'the second tap releases both the deck and accessibility latch');
});

test('a failed mobile stylesheet disables only its still-current mount without changing preference', async () => {
  const state = { settings: { controls: { touch: { enabled: true } } } };
  const doc = { body: {}, documentElement: { dataset: {} } };
  const win = {};
  let rejectCss;
  let destroyed = 0;
  const cssReady = new Promise((_resolve, reject) => { rejectCss = reject; });
  const touch = { active: false, axes: {}, actions: {}, _btnHeld: {}, tick() {}, _clearTouchState() {} };
  enhanceMobileTouch(touch, { state }, { doc, win, mountView: () => ({
    root: {}, cssReady, destroy() { destroyed += 1; },
  }) });

  const enabled = touch.setEnabled(true);
  assert.equal(enabled, undefined, 'setEnabled keeps its synchronous API');
  assert.equal(touch.active, true);
  const originalError = console.error;
  console.error = () => {};
  try {
    rejectCss(new Error('sidecar and fallback unavailable'));
    await new Promise((resolve) => setImmediate(resolve));
  } finally { console.error = originalError; }
  assert.equal(touch.active, false, 'failed styling cannot leave active invisible controls');
  assert.equal(destroyed, 1);
  assert.equal(state.settings.controls.touch.enabled, true,
    'runtime asset failure does not rewrite the player preference');

  let rejectStale;
  const staleCss = new Promise((_resolve, reject) => { rejectStale = reject; });
  const staleTouch = { active: false, axes: {}, actions: {}, _btnHeld: {}, tick() {}, _clearTouchState() {} };
  let staleDestroyed = 0;
  enhanceMobileTouch(staleTouch, { state }, { doc, win, mountView: () => ({
    root: {}, cssReady: staleCss, destroy() { staleDestroyed += 1; },
  }) });
  staleTouch.setEnabled(true);
  staleTouch.setEnabled(false);
  rejectStale(new Error('late failed load'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(staleTouch.active, false, 'a stale rejection does not re-enable a deliberately disabled mount');
  assert.equal(staleDestroyed, 1, 'manual disable remains the sole teardown');
});


for (const name of ['context', 'alerts']) {
  test(`overflowing ${name} text keeps its native scroll gesture without stealing flight thumbs`, () => {
    const w = mount();
    try {
      const pane = w.doc.createElement('div');
      if (name === 'context') pane.className = 'sf-leftcontext'; else pane.id = 'alerts';
      pane.clientHeight = 56; pane.scrollHeight = 220;
      const text = w.doc.createElement('span'); pane.append(text); w.doc.body.append(pane);
      w.finger.down(1, 120, 600);
      w.finger.down(2, 330, 700, w.q('.mf-gun'));
      const scroll = w.finger.down(3, 40, 190, text);
      assert.equal(scroll.defaultPrevented, false, 'native panning is not cancelled');
      assert.equal(scroll.stopped, false, 'the DOM scroll surface receives its event');
      assert.equal(w.model.pointers.size, 2, 'scroll finger never enters the flight model');
      assert.equal(w.model.pointers.has(3), false);
      assert.equal(w.canvas.captured.has(3), false);
      assert.equal(w.finger.move(3, 40, 160, text).defaultPrevented, false);
      assert.equal(w.finger.cancel(3, 40, 160, text).defaultPrevented, false);
      assert.equal(w.model.pointers.size, 2, 'scroll cancellation does not release another thumb');
      assert.equal(w.model.held('fire'), true);
      w.win.innerWidth = 844; w.win.innerHeight = 390; w.fire('resize');
      assert.equal(w.model.pointers.size, 0, 'rotation still clears the real flight contacts');
      pane.scrollHeight = pane.clientHeight;
      const ordinary = w.finger.down(4, 40, 190, text);
      assert.equal(ordinary.defaultPrevented, true, 'non-overflowing text remains flight space');
      assert.ok(w.model.stick);
      w.finger.cancel(4, 40, 190, text);
      assert.equal(w.model.pointers.size, 0);
      pane.clientHeight = 0; pane.scrollHeight = 220;
      assert.equal(w.finger.down(5, 40, 190, text).defaultPrevented, true, 'zero-size pane is not a dead zone');
      w.finger.cancel(5, 40, 190, text);
    } finally { w.dispose(); }
  });
}
