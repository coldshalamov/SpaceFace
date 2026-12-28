// check-input-modalities.mjs — guards the input-modality contract (goal P1-12).
//
// THE GOAL (unchanged, and it is a real one):
//   SpaceFace merges FOUR input modalities into one `state.input`: keyboard, mouse, gamepad
//   (navigator.getGamepads poller) and touch (the phone deck). A refactor can drop a modality by
//   deleting an import, a merge line, or a deck control, and nothing errors — the
//   player just finds a control dead. This check exists to make that loud.
//
// THE METHOD (changed 2026-07-27, build plan §2.5 item 5):
//   This file used to enforce the goal with ~145 source-regex assertions: it pinned the gamepad
//   button map as text (`mine: ['l2']`, `countermeasure: ['r3']`, `tabPrev: ['l1']`), pinned merge
//   lines (`gp.axes.leftX`, `this._m2 || gpMine || tpMine`), pinned private helper names, and pinned
//   header comments. Rebinding LT, R3 or LB failed CI with zero behaviour change, and every one of
//   those assertions could be satisfied by dead code. `docs/POLICY_MANIFEST.md:57` already prefers a
//   behavioural regression over source-string policing.
//
//   So this check now DRIVES the real adapters and asserts the VERB FIRES:
//     - a minimal DOM harness (below) lets `src/systems/input.js` attach its real browser adapter;
//     - keyboard/mouse go in as real keydown/mousedown/mousemove events;
//     - gamepad goes in through a fake pad served by `navigator.getGamepads()`;
//     - touch goes in through the REAL phone deck on the route the game runs it (the lane touch
//       surface mounts src/systems/mobile/view.js and ships touchFrame descriptors into input),
//       driven with touch pointer events on its stick and gun zones, its keys and its wheel;
//     - every assertion reads the merged `state.input` (or the bus) afterwards.
//
//   The organising structure is a MODALITY x VERB reachability matrix. That is the invariant that
//   actually protects the player: "the mine verb is reachable from mouse, gamepad and touch" stays
//   true across any rebind, and goes false the moment a modality is dropped.
//
// WHAT IS DELIBERATELY NOT HERE: help/settings copy (check:controls-discoverability), station tab
// runtime navigation (check:station-tabs), map focus and dialog a11y (check:map-authority,
// check-ui-a11y). Those were asserted here as source regexes over other subsystems' files; this
// check owns modality reachability, not everyone else's copy.

import assert from 'node:assert/strict';
import { PRODUCTION_UPDATE_ORDER } from '../src/runtime/authoritativeSystemManifest.js';

// ─────────────────────────────────────────────────────────────────────────────
// Minimal DOM harness. Enough for the real input adapters AND the real phone deck (the touch
// view, its wheel and its guide) to attach and be driven; deliberately not a browser. Kept
// in-file so this check has no new deps. No layout: rects are fixed, and every control is found
// by its own selector, never by where it is drawn.
// ─────────────────────────────────────────────────────────────────────────────

const camel = (k) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

function makeEvent(type, init = {}) {
  const e = { type, cancelable: true, defaultPrevented: false, _stopped: false, ...init };
  e.preventDefault = () => { e.defaultPrevented = true; };
  e.stopPropagation = () => {};
  e.stopImmediatePropagation = () => { e._stopped = true; };
  return e;
}

/** Listener records shared by elements, the window and the document: capture first, then bubble. */
function runListeners(list, e) {
  const hits = list.filter((l) => l.type === e.type);
  for (const l of [...hits.filter((l) => l.capture), ...hits.filter((l) => !l.capture)]) {
    if (e._stopped) break;
    l.fn(e);
  }
  return e;
}
const isCapture = (opts) => opts === true || !!(opts && opts.capture);

class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.ownerDocument = globalThis.document || null;
    this.children = [];
    this.parentNode = null;
    this.attrs = Object.create(null);
    this.style = {
      setProperty(k, v) { this[k] = String(v); },
      removeProperty(k) { delete this[k]; },
      getPropertyValue(k) { return this[k] ?? ''; },
    };
    // gameLocalization.js writes document.documentElement.dataset.locale at import; without a
    // dataset the whole check dies before its first assertion (found while revalidating an
    // input.js edit — this stub gap had already silenced the check).
    this.dataset = Object.create(null);
    this.listeners = [];
    this.disabled = false;
    this.hidden = false;
    this.rect = null;
    this._captured = new Set();
    this._text = '';
    this._classes = new Set();
    this.classList = {
      add: (...c) => c.forEach((x) => this._classes.add(x)),
      remove: (...c) => c.forEach((x) => this._classes.delete(x)),
      contains: (c) => this._classes.has(c),
      toggle: (c, on) => {
        const want = on === undefined ? !this._classes.has(c) : !!on;
        if (want) this._classes.add(c); else this._classes.delete(c);
        return want;
      },
    };
  }

  get id() { return this.attrs.id || ''; }
  set id(v) { this.attrs.id = String(v); }
  get tag() { return this.tagName.toLowerCase(); }
  get parentElement() { return this.parentNode; }
  get firstChild() { return this.children[0] || null; }
  get firstElementChild() { return this.children[0] || null; }
  get lastChild() { return this.children[this.children.length - 1] || null; }
  get isConnected() {
    let n = this;
    while (n.parentNode) n = n.parentNode;
    return !!(globalThis.document && n === globalThis.document.documentElement);
  }
  get offsetWidth() { return this.rect ? this.rect.right - this.rect.left : 0; }
  get offsetHeight() { return this.rect ? this.rect.bottom - this.rect.top : 0; }
  get clientHeight() { return 0; }
  get scrollHeight() { return 0; }

  get className() { return [...this._classes].join(' '); }
  set className(v) {
    this._classes = new Set(String(v || '').split(/\s+/).filter(Boolean));
    this.attrs.class = String(v);
  }

  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v); }

  get innerHTML() { return ''; }
  set innerHTML(html) {
    this.children = [];
    parseInto(this, String(html));
  }

  // a real element mirrors the hidden attribute into its property and data-* attributes into dataset
  setAttribute(name, value) {
    this.attrs[name] = String(value);
    if (name === 'class') this.className = value;
    if (name === 'hidden') this.hidden = true;
    if (name.startsWith('data-')) this.dataset[camel(name.slice(5))] = String(value);
  }
  getAttribute(name) {
    if (Object.prototype.hasOwnProperty.call(this.attrs, name)) return this.attrs[name];
    if (name.startsWith('data-') && camel(name.slice(5)) in this.dataset) return this.dataset[camel(name.slice(5))];
    if (name === 'hidden' && this.hidden) return '';
    return null;
  }
  hasAttribute(name) { return this.getAttribute(name) != null; }
  removeAttribute(name) {
    delete this.attrs[name];
    if (name === 'hidden') this.hidden = false;
    if (name.startsWith('data-')) delete this.dataset[camel(name.slice(5))];
  }
  toggleAttribute(name, on) {
    const want = on === undefined ? !this.hasAttribute(name) : !!on;
    if (want) this.setAttribute(name, ''); else this.removeAttribute(name);
    return want;
  }

  appendChild(child) { child.remove(); child.parentNode = this; this.children.push(child); return child; }
  append(...cs) { for (const c of cs) if (c && typeof c === 'object') this.appendChild(c); }
  prepend(...cs) { for (const c of cs.reverse()) if (c && typeof c === 'object') this.insertBefore(c, this.children[0] || null); }
  insertBefore(child, ref) {
    child.remove();
    child.parentNode = this;
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i < 0) this.children.push(child); else this.children.splice(i, 0, child);
    return child;
  }
  replaceChildren(...cs) { for (const c of this.children) c.parentNode = null; this.children = []; this.append(...cs); }
  replaceWith(next) { const p = this.parentNode; if (!p) return; p.insertBefore(next, this); this.remove(); }

  remove() {
    const p = this.parentNode;
    if (!p) return;
    const i = p.children.indexOf(this);
    if (i >= 0) p.children.splice(i, 1);
    this.parentNode = null;
  }

  contains(other) {
    for (let n = other; n; n = n.parentNode) if (n === this) return true;
    return false;
  }
  matches(selector) { return matchesAny(this, selector); }
  closest(selector) {
    for (let n = this; n; n = n.parentNode) if (matchesAny(n, selector)) return n;
    return null;
  }
  descendants(out = []) {
    for (const c of this.children) { out.push(c); c.descendants(out); }
    return out;
  }
  querySelectorAll(selector) { return this.descendants().filter((el) => matchesAny(el, selector)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }

  addEventListener(type, fn, opts) { this.listeners.push({ type, fn, capture: isCapture(opts) }); }
  removeEventListener(type, fn, opts) {
    const capture = isCapture(opts);
    this.listeners = this.listeners.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture));
  }
  dispatch(type, event) { return runListeners(this.listeners, makeEvent(type, { target: this, ...event })); }
  dispatchEvent(e) { runListeners(this.listeners, e); return !e.defaultPrevented; }

  getBoundingClientRect() {
    const r = this.rect || { left: 100, top: 400, right: 240, bottom: 540 };
    return { ...r, x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top };
  }
  setPointerCapture(id) { this._captured.add(id); }
  hasPointerCapture(id) { return this._captured.has(id); }
  // the browser reports the release as an event on the window's capture walk, as the deck listens for it
  releasePointerCapture(id) {
    if (this._captured.delete(id) && globalThis.window && globalThis.window.dispatchEvent) {
      globalThis.window.dispatchEvent(makeEvent('lostpointercapture', { pointerId: id, target: this }));
    }
  }

  focus() { if (globalThis.document) globalThis.document.activeElement = this; }
  blur() { if (globalThis.document && globalThis.document.activeElement === this) globalThis.document.activeElement = globalThis.document.body; }
  /** A tap or a keyboard activation: the deck reads `detail` 0 as the keyboard's Enter/Space. */
  click(detail = 1) { return this.dispatch('click', { detail }); }
}

class DialogEl extends El {
  constructor(tag) { super(tag); this.open = false; }
  showModal() { if (this.open) throw new Error('InvalidStateError'); this.open = true; }
  show() { this.open = true; }
  close() { this.open = false; }
}

function matchesAny(el, selector) {
  return String(selector).split(',').some((part) => matchesComplex(el, part.trim()));
}

/** Compound selectors joined by descendant spaces or child `>`: enough for every selector the
 *  input adapters and the deck ask of this document. Anything else (pseudo-classes) never matches. */
function matchesComplex(el, sel) {
  if (!sel || sel.includes(':')) return false;
  const parts = sel.replace(/\s*>\s*/g, ' > ').split(/\s+/).filter(Boolean);
  let i = parts.length - 1;
  if (!matchesOne(el, parts[i])) return false;
  let node = el;
  for (i -= 1; i >= 0; i -= 1) {
    if (parts[i] === '>') {
      i -= 1;
      node = node.parentNode;
      if (!node || !matchesOne(node, parts[i])) return false;
      continue;
    }
    node = node.parentNode;
    while (node && !matchesOne(node, parts[i])) node = node.parentNode;
    if (!node) return false;
  }
  return true;
}

function matchesOne(el, sel) {
  if (!sel || !el || typeof el.getAttribute !== 'function') return false;
  let rest = sel;
  const tagMatch = rest.match(/^[a-zA-Z][\w-]*/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  const tokens = rest.match(/(#[\w-]+|\.[\w-]+|\[[^\]]+\])/g) || [];
  if (tokens.join('') !== rest) return false;
  if (!tagMatch && !tokens.length) return false;
  for (const t of tokens) {
    if (t[0] === '#') { if (el.id !== t.slice(1)) return false; continue; }
    if (t[0] === '.') { if (!el.classList.contains(t.slice(1))) return false; continue; }
    const m = t.slice(1, -1).match(/^([\w-]+)(?:(=)"?([^"\]]*)"?)?$/);
    if (!m) return false;
    const val = el.getAttribute(m[1]);
    if (val == null) return false;
    if (m[2] && m[3] !== undefined && val !== m[3]) return false;
  }
  return true;
}

const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link']);
/** Tiny parser for authored (well-formed, non-user) markup: tags, quoted and bare attributes, text. */
function parseInto(parent, html) {
  const stack = [parent];
  const re = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (m[5] !== undefined) {
      if (stack.length > 1 && m[5].trim()) stack[stack.length - 1]._text += m[5];
      continue;
    }
    const [, closing, tagName, attrs, selfClose] = m;
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const tag = tagName.toLowerCase();
    const el = tag === 'dialog' ? new DialogEl(tag) : new El(tag);
    for (const a of attrs.matchAll(/\s+([^\s=>/]+)(?:="([^"]*)")?/g)) el.setAttribute(a[1], a[2] ?? '');
    stack[stack.length - 1].appendChild(el);
    if (!selfClose && !VOID_TAGS.has(tag)) stack.push(el);
  }
}

function installDom({ width = 1280, height = 800, touchDevice = true } = {}) {
  const winListeners = [];
  const docListeners = [];
  const html = new El('html');
  const head = new El('head');
  const body = new El('body');
  html.appendChild(head);
  html.appendChild(body);

  const doc = {
    documentElement: html,
    head,
    body,
    activeElement: body,
    pointerLockElement: null,
    hidden: false,
    visibilityState: 'visible',
    createElement: (tag) => (String(tag).toLowerCase() === 'dialog' ? new DialogEl(tag) : new El(tag)),
    createElementNS: (_ns, tag) => new El(tag),
    getElementById: (id) => html.descendants().find((el) => el.id === id) || null,
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
    addEventListener(type, fn, opts) { docListeners.push({ type, fn, capture: isCapture(opts) }); },
    removeEventListener(type, fn, opts) {
      const capture = isCapture(opts);
      const i = docListeners.findIndex((l) => l.type === type && l.fn === fn && l.capture === capture);
      if (i >= 0) docListeners.splice(i, 1);
    },
  };

  let pads = [];
  const nav = { maxTouchPoints: touchDevice ? 5 : 0, getGamepads: () => pads };
  // The deck and the lane surface draw on animation frames; the harness runs them when it ticks.
  let frameId = 0;
  const frames = new Map();
  const win = {
    innerWidth: width,
    innerHeight: height,
    devicePixelRatio: 1,
    navigator: nav,
    document: doc,
    visualViewport: null,
    performance: globalThis.performance,
    // A phone reports a coarse pointer; a desktop's mouse is fine.
    matchMedia: (query) => ({
      media: query,
      matches: touchDevice && /pointer:\s*coarse/.test(query),
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
    }),
    requestAnimationFrame(fn) { frameId += 1; frames.set(frameId, fn); return frameId; },
    cancelAnimationFrame(id) { frames.delete(id); },
    MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
    // the type governor and the deck's toasts schedule real timers; never let one hold the check open
    setTimeout: (fn, ms) => { const t = globalThis.setTimeout(fn, ms); t.unref?.(); return t; },
    clearTimeout: (t) => globalThis.clearTimeout(t),
    setInterval: (fn, ms) => { const t = globalThis.setInterval(fn, ms); t.unref?.(); return t; },
    clearInterval: (t) => globalThis.clearInterval(t),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    confirm: () => true,
    addEventListener(type, fn, opts) { winListeners.push({ type, fn, capture: isCapture(opts) }); },
    removeEventListener(type, fn, opts) {
      const capture = isCapture(opts);
      const i = winListeners.findIndex((l) => l.type === type && l.fn === fn && l.capture === capture);
      if (i >= 0) winListeners.splice(i, 1);
    },
    dispatchEvent(e) { runListeners(winListeners, e); return !e.defaultPrevented; },
  };
  if (touchDevice) win.ontouchstart = null;
  doc.defaultView = win;

  globalThis.window = win;
  globalThis.document = doc;
  // Node ships a getter-only global `navigator`; redefine rather than assign.
  Object.defineProperty(globalThis, 'navigator', {
    value: nav, configurable: true, writable: true, enumerable: true,
  });
  globalThis.innerWidth = width;
  globalThis.innerHeight = height;
  globalThis.addEventListener = win.addEventListener.bind(win);
  globalThis.removeEventListener = win.removeEventListener.bind(win);

  const fire = (type, init) => win.dispatchEvent(makeEvent(type, { target: body, ...init }));
  const deck = () => doc.getElementById('sf-touch-overlay');
  const deckEl = (selector) => { const root = deck(); return root ? root.querySelector(selector) : null; };
  let lastMoveX = NaN;
  let lastMoveY = NaN;
  let stamp = 0;
  // A finger is a touch pointer through the window's capture walk, as a phone browser delivers it.
  const finger = (type, pointerId, x, y, target = body) => fire(type, {
    pointerId, pointerType: 'touch', isPrimary: pointerId === 11, button: 0,
    clientX: x, clientY: y, timeStamp: (stamp += 16), target,
  });
  // The deck's own grammar: the left 40% of the screen is the move stick, everything right of it
  // aims and fires (src/systems/mobile/view.js inStickZone).
  const STICK = { id: 11, x: width * 0.2, y: height * 0.6 };
  const GUN = { id: 12, x: width * 0.7, y: height * 0.45 };
  const contacts = new Map();
  const press = (c, dx, dy, target) => {
    finger('pointerdown', c.id, c.x, c.y, target);
    const at = { x: c.x + dx, y: c.y + dy };
    // a real thumb slides there over several packets
    for (const f of [0.34, 0.67, 1]) finger('pointermove', c.id, c.x + dx * f, c.y + dy * f, target);
    contacts.set(c.id, { ...at, target });
  };
  const lift = (id) => {
    const c = contacts.get(id);
    if (!c) return false;
    contacts.delete(id);
    finger('pointerup', id, c.x, c.y, c.target);
    return true;
  };

  return {
    doc,
    body,
    win,
    setPads(next) { pads = next; },
    /** Run every animation frame queued so far (the deck's draw and the lane surface's frame). */
    runFrames() {
      const due = [...frames.entries()];
      frames.clear();
      for (const [, fn] of due) fn(globalThis.performance.now());
    },
    key(type, code) {
      fire(type, { code, key: code });
    },
    mouse(type, button, x = 640, y = 400) {
      fire(type, { button, clientX: x, clientY: y, movementX: 0, movementY: 0 });
    },
    move(x, y, movementX = null, movementY = null) {
      // Browsers report movementX/Y as the delta between successive pointer packets. Emit the
      // real delta — the dynamic combat stick's deadzone recenter (SFQ-B011) bleeds sub-deadzone
      // packets, so a constant 1px-per-event stream can never accumulate into a command.
      if (!Number.isFinite(lastMoveX)) { lastMoveX = x; lastMoveY = y; }
      if (!Number.isFinite(movementX)) movementX = x - lastMoveX;
      if (!Number.isFinite(movementY)) movementY = y - lastMoveY;
      lastMoveX = x;
      lastMoveY = y;
      fire('mousemove', { clientX: x, clientY: y, movementX, movementY });
    },
    deck,
    deckEl,
    // ---- the phone deck's controls, pressed the way a thumb presses them ----
    /** Drag the move stick (left zone) by dx/dy screen px and keep the thumb down. */
    stickDrag(dx, dy) { press(STICK, dx, dy); return true; },
    stickRelease() { return lift(STICK.id); },
    /** Put a thumb on the gun (right zone): it fires while held; dragging it aims. */
    gunDrag(dx = 0, dy = 0) { press(GUN, dx, dy); return true; },
    gunRelease() { return lift(GUN.id); },
    /** A tap that starts and ends between two animation frames. */
    gunTap() { press(GUN, 0, 0); return lift(GUN.id); },
    /** The Rope key: a thumb pressed on it, then lifted. */
    ropePress() {
      const key = deckEl('[data-role="tether"]');
      if (!key) return false;
      press({ id: 13, x: 220, y: 780 }, 0, 0, key);
      return true;
    },
    ropeRelease() { return lift(13); },
    /** A thumb pressed and held on a deck hold key (Back, Mine), optionally slid by dx/dy. */
    holdKey(selector, id, dx = 0, dy = 0) {
      const key = deckEl(selector);
      if (!key) return false;
      press({ id, x: 200, y: 300 }, dx, dy, key);
      return true;
    },
    /** A held thumb resting where it is for a quarter second (packets with no travel), so its
     *  lift reads as a let-go and not as the stick's quick flick-dash. */
    rest(id) {
      const c = contacts.get(id);
      if (!c) return false;
      for (let i = 0; i < 16; i += 1) finger('pointermove', id, c.x, c.y, c.target);
      return true;
    },
    /** Lift a held contact the ordinary way (pointerup). */
    lift,
    /** The browser takes a contact back mid-hold (a system gesture, a notification shade). */
    cancel(id) {
      const c = contacts.get(id);
      if (!c) return false;
      contacts.delete(id);
      finger('pointercancel', id, c.x, c.y, c.target);
      return true;
    },
    /** The window loses focus with thumbs still down (app switcher, incoming call). */
    blur() {
      fire('blur', {});
      contacts.clear();
    },
    /** A second open-space finger beside the stick thumb, spread apart: the pinch that zooms. */
    pinchOut() {
      press({ id: 17, x: STICK.x + 40, y: STICK.y + 30 }, 60, 45);
      return true;
    },
    /** Lift every finger still down. */
    liftAll() { for (const id of [...contacts.keys()]) lift(id); },
    /** Tap a deck key (Boost, Pause, Dock, an arc power) by its selector. */
    tapKey(selector) {
      const key = deckEl(selector);
      if (!key) return false;
      key.click();
      return true;
    },
    /** Open More, turn to the power's bank and tap it: every wheel verb is reached this way. */
    wheelUse(powerId, pages) {
      const edge = deckEl('.mf-edge');
      const pageIndex = pages.findIndex((p) => p.powers.some((pw) => pw.id === powerId));
      if (!edge || pageIndex < 0) return false;
      edge.click(0);
      const tab = deck().querySelectorAll('.mf-tab')[pageIndex];
      if (!tab) return false;
      tab.click();
      const slot = pages[pageIndex].powers.findIndex((pw) => pw.id === powerId);
      const node = deck().querySelectorAll('.mf-node').find((n) => n.dataset.index === String(slot));
      if (!node) return false;
      node.click();
      return true;
    },
  };
}

function makeFakePad(id = 'modality-harness-pad') {
  return {
    id,
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Session under test — the REAL input system, initialised against the harness, and the REAL phone
// deck on the route the game runs it: the lane touch surface (detector, view, gesture model) ships
// each resolved frame as a `touchFrame` descriptor, and the input system applies it in wire order
// (src/core/simLaneMain.js mounts the surface; laneSimulationService hands descriptors to
// input.ingestLaneDomEvent). Here both ends share one realm and the sink is a direct call.
// ─────────────────────────────────────────────────────────────────────────────

// One install is needed before the modules load so they see a browser-shaped global.
installDom();
const { createGameState } = await import('../src/core/gameState.js');
const { input } = await import('../src/systems/input.js');
const { DEFAULTS } = await import('../src/data/inputBindingLabels.js');
const { autoTargetAssist } = await import('../src/systems/autoTargetAssist.js');
const { save } = await import('../src/save/saveSystem.js');
const { installSimCommandSink } = await import('../src/core/simLaneCommands.js');
const { createLaneTouchSurface } = await import('../src/systems/mobile/laneTouchSurface.js');
const { POWER_PAGES } = await import('../src/systems/mobile/catalog.js');

const busEvents = [];
let liveDeck = null;

/**
 * Fresh window/document/adapters per scenario. `input` is a module singleton, so a session that
 * reused the previous DOM would stack keydown listeners and leave an orphaned touch deck in the
 * body. The previous session's deck is torn down first, as the game tears it down.
 */
function newSession(domOpts = {}) {
  if (liveDeck) { try { liveDeck.dispose(); } catch (_) { /* previous harness */ } liveDeck = null; }
  busEvents.length = 0;
  const dom = installDom(domOpts);
  const state = createGameState(11);
  state.mode = 'flight';
  state.ui = { screenStack: [], docked: false, dockInRange: false };
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    data: { defId: 'ship_kestrel' },
  };
  state.entities.set(1, player);
  state.entityList = [player];
  state.playerId = 1;
  state.player.tether = { active: false };
  const handlers = new Map();
  const bus = {
    on(type, fn) {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type).add(fn);
      return () => handlers.get(type)?.delete(fn);
    },
    emit(type, payload) {
      busEvents.push({ type, payload });
      for (const fn of [...(handlers.get(type) || [])]) fn(payload);
    },
  };
  // A top-down camera over the player: screen right is world +x, screen up is world -z.
  const helpers = {
    raycastToPlane: (ndc) => ({ x: ndc.x * 100, z: -ndc.y * 100 }),
    worldToScreen: (p) => ({ x: (p.x / 100 + 1) * dom.win.innerWidth / 2, y: (1 + p.z / 100) * dom.win.innerHeight / 2 }),
  };
  const ctx = { state, bus, helpers };
  input.init(ctx);
  installSimCommandSink((msg) => { if (msg && msg.kind === 'domEvent') input.ingestLaneDomEvent(msg.d); });
  liveDeck = createLaneTouchSurface({ state, bus, helpers });
  return {
    dom,
    state,
    ctx,
    deck: liveDeck,
    // One frame of the game: the deck draws and ships its frame, then the sim's input step runs.
    tick(dt = 1 / 60) { liveDeck.tick(); dom.runFrames(); state.tick += 1; input.update(dt, state); },
  };
}

let passes = 0;
function ok(label) { passes += 1; console.log(`ok   ${label}`); }
function check(condition, label) { assert.ok(condition, label); ok(label); }
function checkEqual(actual, expected, label) { assert.equal(actual, expected, label); ok(label); }

// ─────────────────────────────────────────────────────────────────────────────
// 1. All four modalities are constructed and reachable from ctx.
// ─────────────────────────────────────────────────────────────────────────────

{
  const s = newSession();
  check(s.ctx.gamepad && typeof s.ctx.gamepad.tick === 'function',
    'input.init constructs the gamepad modality and exposes it on ctx');
  check(s.ctx.touch && typeof s.ctx.touch.tick === 'function',
    'input.init constructs the touch modality (the reducer the phone deck feeds) and exposes it on ctx');
  check(s.dom.deck() && s.dom.deckEl('[data-role="tether"]') && s.dom.deckEl('.mf-boost'),
    'the phone deck auto-detects on a touch device with a usable viewport and mounts its controls (no explicit setting)');
  s.tick();
  check(s.ctx.touch.isConnected(),
    "the deck's first frame reaches the input system: touch reads as connected");
  check(s.state.input && s.state.input.actions && typeof s.state.input.aimWorld === 'object',
    'one tick materializes the merged input contract consumers read');
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. MODALITY x VERB reachability matrix — the core of this check.
//
//    Each row is one player verb, the modalities that are supposed to serve it,
//    how to drive each, and how to read the merged result. A modality dropped
//    from the merge fails the named cell; a REBIND does not.
// ─────────────────────────────────────────────────────────────────────────────

// Which PHYSICAL button serves which gamepad action is discovered by sweeping the pad, never
// asserted as text. That is the whole point of the rewrite: rebinding LT, R3 or LB must not fail
// CI, so this check learns the current map at runtime and then drives it by verb.
const PAD_ACTION_BUTTONS = (() => {
  const s = newSession();
  const pad = makeFakePad();
  s.dom.setPads([pad]);
  s.tick();
  const found = new Map();
  const note = (action, combo) => {
    if (!found.has(action)) found.set(action, []);
    found.get(action).push(combo);
  };
  const sweep = (combo) => {
    s.tick();
    for (const action in s.ctx.gamepad.actions) {
      if (!s.ctx.gamepad.actions[action].held) continue;
      note(action, combo);
    }
  };
  for (let i = 0; i < pad.buttons.length; i++) {
    pad.buttons[i].pressed = true;
    pad.buttons[i].value = 1;
    sweep([i]);
    pad.buttons[i].pressed = false;
    pad.buttons[i].value = 0;
    s.tick();
  }
  // CONTROLLER-1: the pad seats several verbs on modifier chords (LB+A countermeasure,
  // RB+Y gyre snare, …). Hold each button as the modifier and press every other button —
  // an action that only lights under the combo records the pair as its route.
  for (let mod = 0; mod < pad.buttons.length; mod++) {
    pad.buttons[mod].pressed = true;
    pad.buttons[mod].value = 1;
    s.tick();
    for (let i = 0; i < pad.buttons.length; i++) {
      if (i === mod) continue;
      pad.buttons[i].pressed = true;
      pad.buttons[i].value = 1;
      sweep([mod, i]);
      pad.buttons[i].pressed = false;
      pad.buttons[i].value = 0;
      s.tick();
    }
    pad.buttons[mod].pressed = false;
    pad.buttons[mod].value = 0;
    s.tick();
  }
  return found;
})();

/** Driver pair that presses whatever KEY currently serves `action` in the given scheme. */
function keyAction(action, scheme = 'pilot', slot = 0) {
  const codes = DEFAULTS.SCHEMES[scheme][action] || [];
  assert.ok(codes.length > slot,
    `keyboard action "${action}" has no binding at slot ${slot} in the ${scheme} scheme`);
  const code = codes[slot];
  return {
    code,
    down: (d) => d.key('keydown', code),
    up: (d) => d.key('keyup', code),
  };
}

/** Driver pair that presses whatever physical button(s) currently serve `action`. */
function padAction(action) {
  const combos = PAD_ACTION_BUTTONS.get(action) || [];
  assert.ok(combos.length > 0,
    `gamepad action "${action}" is not reachable from any physical button (button map dropped?)`);
  const combo = combos[0];
  return {
    down: (d, p) => { for (const i of combo) { p.buttons[i].pressed = true; p.buttons[i].value = 1; } },
    up: (d, p) => { for (const i of combo) { p.buttons[i].pressed = false; p.buttons[i].value = 0; } },
  };
}

const FLIGHT_MATRIX = [
  {
    verb: 'thrust forward',
    read: (st) => st.input.moveZ > 0.5,
    serves: {
      keyboard: keyAction('forward'),
      // CONTROLLER-1: twin-stick is the shipped pad scheme — the left stick is a world-frame
      // drive vector, so "forward" is the stick pushed toward the nose (player rot=0 → +x).
      gamepad: { down: (d, p) => { p.axes[0] = 1; }, up: (d, p) => { p.axes[0] = 0; } },
      // The deck flies where the thumb points: with the nose on screen-right, a push right is ahead.
      touch: { down: (d) => d.stickDrag(90, 0), up: (d) => d.stickRelease() },
    },
  },
  {
    verb: 'reverse thrust',
    read: (st) => st.input.moveZ < -0.5,
    serves: {
      keyboard: keyAction('reverse'),
      gamepad: { down: (d, p) => { p.axes[0] = -1; }, up: (d, p) => { p.axes[0] = 0; } },
      // the deck's Back key beside Boost: held, the engines run astern
      touch: { down: (d) => d.holdKey('[data-role="reverse"]', 15), up: (d) => d.lift(15) },
    },
  },
  {
    verb: 'turn the nose',
    // Keyboard yaw is Pilot's A/D (the default scheme since helm-assist was retired).
    scheme: 'pilot',
    read: (st) => Math.abs(st.input.turnIntent) > 0.5,
    serves: {
      keyboard: keyAction('yawRight', 'pilot'),
      // Default independent steering follows the left stick, here across the nose.
      gamepad: { down: (d, p) => { p.axes[1] = -0.9; }, up: (d, p) => { p.axes[1] = 0; } },
      // a push straight up the screen is 90 degrees off the nose: the hull swings to it
      touch: { down: (d) => d.stickDrag(0, -90), up: (d) => d.stickRelease() },
    },
  },
  {
    verb: 'strafe',
    read: (st) => Math.abs(st.input.moveX) > 0.5,
    serves: {
      // G18-02 moved strafe off the letters (Q is the wheel, E interact); it keeps its own keys,
      // the < and > pair, beside the wheel's latch slices.
      keyboard: keyAction('strafeLeft'),
      // Under twin-stick the drive stick's screen-lateral push IS the strafe — the same
      // world vector decomposed onto the hull's side axis.
      gamepad: { down: (d, p) => { p.axes[1] = -1; }, up: (d, p) => { p.axes[1] = 0; } },
    },
  },
  {
    verb: 'boost',
    read: (st) => st.input.boost === true,
    serves: {
      keyboard: keyAction('boost'),
      gamepad: padAction('boost'),
      // the deck's Boost key is a latch: one tap burns, the next tap stops
      touch: { down: (d) => d.tapKey('.mf-boost'), up: (d) => d.tapKey('.mf-boost') },
    },
  },
  {
    verb: 'brake',
    read: (st) => st.input.brake === true,
    serves: {
      keyboard: keyAction('brake'),
      gamepad: padAction('brake'),
    },
  },
  {
    verb: 'fire weapons (fire group 1)',
    read: (st) => st.input.fire === true && st.input.fireGroup === 1,
    serves: {
      mouse: { down: (d) => d.mouse('mousedown', 0), up: (d) => d.mouse('mouseup', 0) },
      gamepad: padAction('fire'),
      // a thumb anywhere right of the stick zone is on the gun
      touch: { down: (d) => d.gunDrag(), up: (d) => d.gunRelease() },
    },
  },
  {
    verb: 'mining beam (fire group 2)',
    // G18-02 one set of keys: RMB is the Line in every context — the mouse's world-tool
    // hold lane is retired, so the mouse is no longer a mining modality. Mining ships a
    // real seat on keyboard (G), pad (D-pad left) and the phone deck's Mine key beside the gun.
    read: (st) => st.input.fireGroup === 2 && st.input.actions.aimedMine === true,
    serves: {
      keyboard: keyAction('mine'),
      gamepad: padAction('mine'),
      // held and slid, the Mine key runs the beam and aims it the way the gun thumb aims
      touch: { down: (d) => d.holdKey('[data-role="mine"]', 16, -40, -30), up: (d) => d.lift(16) },
    },
  },
  {
    verb: 'Massline latch',
    read: (st) => st.input.actions.tetherFire === true,
    serves: {
      keyboard: keyAction('tether'),
      gamepad: padAction('massline'),
      // the deck's Rope key
      touch: { down: (d) => d.ropePress(), up: (d) => d.ropeRelease() },
    },
  },
  {
    // The shipped keyboard table seats countermeasure on the context wheel (Q → Counter);
    // the wheel tap rides the same sampled-press queue this merge reads, so the verb stays
    // keyboard-reachable without a dedicated key. The pad keeps its LB+A seat.
    verb: 'countermeasure',
    read: (st) => st.input.deployCountermeasure === true,
    serves: {
      gamepad: padAction('countermeasure'),
      // More > Gear > Decoy on the phone deck's wheel
      touch: { down: (d) => d.wheelUse('countermeasure', POWER_PAGES), up: () => {} },
    },
  },
  {
    verb: 'aim away from the nose',
    read: (st, before) => st.input.aimAngle !== before.aimAngle
      || st.input.mouseNdc.x !== before.ndcX,
    serves: {
      mouse: { down: (d) => d.move(220, 180), up: () => {} },
      gamepad: { down: (d, p) => { p.axes[2] = 0.9; p.axes[3] = -0.4; }, up: (d, p) => { p.axes[2] = 0; p.axes[3] = 0; } },
      // dragging the thumb on the gun aims it independently of the nose
      touch: { down: (d) => d.gunDrag(80, -50), up: (d) => d.gunRelease() },
    },
  },
  {
    verb: 'toggle auto-target',
    read: (st) => st.input.actions.autoTargetToggle === true,
    serves: {
      gamepad: padAction('autoTarget'),
    },
  },
];

const MODALITIES = ['keyboard', 'mouse', 'gamepad', 'touch'];
const coverage = Object.fromEntries(MODALITIES.map((m) => [m, 0]));

for (const row of FLIGHT_MATRIX) {
  for (const modality of MODALITIES) {
    const driver = row.serves[modality];
    if (!driver) continue;
    const s = newSession();
    const pad = makeFakePad();
    if (modality === 'gamepad') s.dom.setPads([pad]);
    if (row.scheme) s.state.settings.gameplay.controlScheme = row.scheme;
    // Settle one frame so connection edges and neutral state are established.
    s.tick();
    const before = { aimAngle: s.state.input.aimAngle, ndcX: s.state.input.mouseNdc.x };
    driver.down(s.dom, pad);
    const holds = row.holdTicks ?? 1;
    for (let i = 0; i < holds; i += 1) s.tick();
    const fired = row.read(s.state, before);
    driver.up(s.dom, pad);
    s.tick();
    assert.ok(fired, `${row.verb} must be reachable from ${modality} (modality dropped from the merge?)`);
    coverage[modality] += 1;
    ok(`${modality} -> ${row.verb}`);
  }
}

check(coverage.keyboard >= 8, 'keyboard serves the flight verbs it is supposed to serve, strafe included');
check(coverage.mouse >= 2, 'mouse serves fire and aim');
check(coverage.gamepad >= 9, 'gamepad serves the full flight verb set');
check(coverage.touch >= 9, 'touch serves the flight verbs the phone deck puts under the thumbs, reverse and mining included');

// The Massline ships with a primary key AND a permanent alias. Assert that EVERY declared
// binding latches the line, rather than pinning the array's text — a rebind is still fine, an
// alias that silently stops working is not.
for (let slot = 0; slot < DEFAULTS.SCHEMES.pilot.tether.length; slot++) {
  const driver = keyAction('tether', 'pilot', slot);
  const s = newSession();
  s.tick();
  driver.down(s.dom);
  s.tick();
  checkEqual(s.state.input.actions.tetherFire, true,
    `Massline binding ${slot + 1} of ${DEFAULTS.SCHEMES.pilot.tether.length} (${driver.code}) latches the line`);
  driver.up(s.dom);
  s.tick();
}

// The mouse serves TWO distinct pointing verbs: absolute weapon aim in ordinary flight and,
// under G, a relative bounded combat stick. G keeps the pointer centered while displacement moves
// autoTargetVector; no persistent path geometry is authored.
{
  const s = newSession();
  s.tick();
  s.dom.move(300, 220);
  s.tick();
  check(s.state.input.pointerScreen.active
    && s.state.input.pointerScreen.x === 300 && s.state.input.pointerScreen.y === 220,
    'mouse motion publishes the bounded software pointer in ordinary flight');
  check(Math.abs(s.state.input.mouseNdc.x) > 0.001,
    'mouse motion drives weapon aim independently of the nose');

  s.state.input.autoFire = true;
  s.tick();
  // Feed deliberate relative motion as well as absolute coordinates. Palm-noise packets
  // intentionally recenter inside the deadzone and cannot accumulate into a flight command.
  for (let i = 0; i < 18; i += 1) {
    s.dom.move(300 + i * 12, 220 + i * 9, 12, 9);
    s.tick();
  }
  check(s.state.input.autoTargetVector.active
    && Math.hypot(s.state.input.autoTargetVector.screenX, s.state.input.autoTargetVector.screenY) <= 1.0001,
    'relative mouse motion publishes a bounded dynamic combat-stick vector');
  check(Math.abs(s.state.input.pointerScreen.x - 640) < 1
    && Math.abs(s.state.input.pointerScreen.y - 400) < 1,
    'combat-stick mode re-centres the software pointer instead of letting the cursor escape');
}

// Controller parity for the accepted PQ-007 contract: explicit toggle, then a clutchable direct
// right-stick vector. The auto-target owner runs immediately after input in production, so drive it
// in that order here; releasing the right stick must expose the ordinary left-stick command again.
{
  const s = newSession();
  const pad = makeFakePad('auto-target-controller');
  const toggle = padAction('autoTarget');
  s.dom.setPads([pad]);
  autoTargetAssist.init(s.ctx);
  s.tick();
  autoTargetAssist.update(1 / 60, s.state);

  toggle.down(s.dom, pad);
  s.tick();
  autoTargetAssist.update(1 / 60, s.state);
  checkEqual(s.state.input.autoFire, true,
    'controller auto-target button toggles the same auto-target owner as the keyboard route');

  toggle.up(s.dom, pad);
  pad.axes[2] = 0.8;
  pad.axes[3] = -0.45;
  s.tick();
  const directVector = { ...s.state.input.autoTargetVector };
  autoTargetAssist.update(1 / 60, s.state);
  check(directVector.active && directVector.worldX > 0.5 && directVector.worldZ > 0.2,
    'right stick publishes an active world-space combat-stick vector only while held');
  check(Math.abs(s.state.input.turnIntent) > 0.05 || Math.abs(s.state.input.moveX) > 0.05,
    'auto-target owner consumes the held controller vector as direct flight intent');

  pad.axes[2] = 0;
  pad.axes[3] = 0;
  pad.axes[0] = -0.75;
  pad.axes[1] = -0.65;
  s.tick();
  const ordinaryTurn = s.state.input.turnIntent;
  const ordinaryThrust = s.state.input.moveZ;
  autoTargetAssist.update(1 / 60, s.state);
  checkEqual(s.state.input.autoTargetVector.active, false,
    'releasing the right stick clutches draw-to-fly out immediately');
  checkEqual(s.state.input.turnIntent, ordinaryTurn,
    'released combat stick does not replace ordinary left-stick steering');
  checkEqual(s.state.input.moveZ, ordinaryThrust,
    'released combat stick does not replace ordinary left-stick thrust');
  autoTargetAssist.destroy();
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Keyboard flight projection is scheme-sensitive, driven not read.
//    (Replaces the arrowYaw / arrowStrafe / _heldExcept source pins.)
// ─────────────────────────────────────────────────────────────────────────────

{
  const s = newSession();
  s.state.settings.gameplay.controlScheme = 'pilot';
  const pilotSide = keyAction('yawRight', 'pilot');
  const pilotFwd = keyAction('forward', 'pilot');
  s.tick();
  pilotSide.down(s.dom);
  s.tick();
  check(Math.abs(s.state.input.turnIntent) > 0.5 && Math.abs(s.state.input.moveX) < 0.001,
    'pilot scheme: a side key while coasting yaws the nose and does not strafe');
  pilotFwd.down(s.dom);
  s.tick();
  check(Math.abs(s.state.input.moveX) < 0.001
    && Math.abs(s.state.input.turnIntent) > 0.5
    && s.state.input.moveZ > 0.5,
    'pilot scheme: a side key under forward thrust still yaws and does not strafe');
  pilotFwd.up(s.dom);
  pilotSide.up(s.dom);
  s.tick();
}

{
  // Classic keeps arrows on the movement cluster, so the SAME key must mean yaw while coasting
  // and strafe under thrust. That contextual split is the scheme's whole identity.
  const s = newSession();
  s.state.settings.gameplay.controlScheme = 'classic';
  const arrow = DEFAULTS.SCHEMES.classic.yawRight.find((c) => c.startsWith('Arrow'));
  assert.ok(arrow, 'the classic scheme must keep an arrow key on yaw for the contextual split');
  const fwd = keyAction('forward', 'classic');
  s.tick();
  s.dom.key('keydown', arrow);
  s.tick();
  check(Math.abs(s.state.input.turnIntent) > 0.5 && Math.abs(s.state.input.moveX) < 0.001,
    'classic scheme: a bare arrow yaws');
  fwd.down(s.dom);
  s.tick();
  check(Math.abs(s.state.input.moveX) > 0.5 && Math.abs(s.state.input.turnIntent) < 0.001,
    'classic scheme: forward thrust turns the same arrow into a strafe');
  fwd.up(s.dom);
  s.dom.key('keyup', arrow);
  s.tick();
}

// The retired autopursuit action stays declared-but-unbound for old-save compatibility. Read from
// the exported binding data, not from source text.
for (const scheme of Object.keys(DEFAULTS.SCHEMES)) {
  const bound = DEFAULTS.SCHEMES[scheme].autopursuit;
  check(Array.isArray(bound) && bound.length === 0,
    `retired autopursuit stays declared and unbound in the ${scheme} scheme`);
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Gamepad: every action the game consumes is reachable from SOME physical
//    button. This is the rebind-safe replacement for pinning the button map.
// ─────────────────────────────────────────────────────────────────────────────

const REQUIRED_PAD_ACTIONS = [
  'fire', 'mine', 'boost', 'brake', 'accept', 'cancel', 'massline',
  'cycleTarget', 'map', 'codex', 'pause', 'countermeasure',
  'tabPrev', 'tabNext',
];

{
  // CONTROLLER-1: verbs the shipped map seats on the wheel (travelBurn, bulletTime, cloak,
  // deployBeacon, …) deliberately carry no dedicated button — their pad route is the held
  // D-pad-down wheel, and the slice contract is pinned by the context-wheel tests. Only
  // dedicated seats are asserted here.
  for (const action of REQUIRED_PAD_ACTIONS) {
    const buttons = PAD_ACTION_BUTTONS.get(action) || [];
    check(buttons.length > 0,
      `gamepad action "${action}" is reachable from a physical button`);
  }
  const firstRoutes = Object.fromEntries(
    [...PAD_ACTION_BUTTONS.entries()].map(([a, combos]) => [a, combos[0]]));
  console.log(`ok   discovered gamepad map ${JSON.stringify(firstRoutes)}`);
}

// CONTROLLER-1: the Line is the left trigger and interact is its own button (D-pad up). The
// Line seat is never a second fire trigger, and because interact no longer shares it, a stay
// on the rope even while the dock prompt is up — docking can never also throw a line because
// the two are different buttons.
{
  const s = newSession();
  const pad = makeFakePad();
  s.dom.setPads([pad]);
  s.tick();
  const massline = padAction('massline');
  const dock = padAction('dock');
  massline.down(s.dom, pad);
  s.tick();
  checkEqual(s.state.input.fire, false, 'the pad Line trigger does not fire weapons');
  checkEqual(s.state.input.actions.tetherFire, true, 'the pad Line latches the Massline in flight');
  massline.up(s.dom, pad);
  s.tick();

  s.state.ui.dockInRange = true;
  massline.down(s.dom, pad);
  s.tick();
  checkEqual(s.state.input.actions.tetherFire, true,
    'the Line stays on the rope under the dock prompt — dock is its own button');
  massline.up(s.dom, pad);
  s.tick();
  dock.down(s.dom, pad);
  s.tick();
  checkEqual(s.state.input.actions.tetherFire, false,
    'pressing dock with a station in reach cannot throw a line');
  dock.up(s.dom, pad);
  s.state.ui.dockInRange = false;
  s.tick();
}

// The same live pad changes jobs when the player switches views. Linked is
// opt-in overhead and must never take the helm away from chase banking.
for (const scheme of ['independent', 'twinstick', 'drive']) {
  const s = newSession();
  const pad = makeFakePad();
  s.state.settings.controls.gamepad = { scheme, enabled: true, deadzone: 0.2, deadzoneRight: 0.35 };
  const view = s.state.settings.gameplay;
  view.steeringViewChosen = true;
  view.steeringView = 'overhead';
  s.dom.setPads([pad]);
  s.tick();
  const input = s.state.input;
  pad.axes[3] = 0.3;
  s.tick();
  check(!input.aimFromStick && !input.turnIntent, scheme + ' overhead respects the wider aim deadzone');
  const idleAim = input.aimAngle;
  pad.axes[3] = -0.9;
  s.tick();
  check(input.aimAngle !== idleAim, scheme + ' overhead right stick aims');
  check(scheme === 'twinstick' ? Math.abs(input.turnIntent) > 0.5 : !input.turnIntent,
    scheme + ' overhead only Linked turns toward the sight');
  view.steeringView = 'racing';
  pad.axes[0] = 0.09;
  pad.axes[1] = -0.09;
  s.tick();
  check(!input.turnIntent && input.pitchIntent === 0 && !input.turnIntentFromAim,
    scheme + ' chase ignores drift and leaves the sight independent');
  pad.axes[3] = 0.3;
  s.tick();
  check(!input.aimFromStick, scheme + ' chase respects the wider aim deadzone');
  for (const sign of [1, -1]) {
    pad.axes[0] = sign * 0.7;
    pad.axes[1] = -sign * 0.7;
    pad.axes[3] = sign * 0.9;
    const priorAim = input.aimAngle;
    s.tick();
    check(input.turnIntent * sign > 0.3 && input.pitchIntent * sign < -0.3 && !input.moveZ,
      scheme + ' chase banks and pitches without throttle');
    check(input.aimAngle !== priorAim && !input.turnIntentFromAim, scheme + ' chase aims while banking');
  }
  view.steeringView = 'overhead';
  s.tick();
  check(input.pitchIntent === undefined && Math.abs(input.moveZ) > 0.3,
    scheme + ' restores overhead thrust without residual pitch');
}

// The Settings gamepad toggle is not decoration: disabling it must actually silence the pad.
{
  const s = newSession();
  const pad = makeFakePad();
  s.dom.setPads([pad]);
  s.tick();
  pad.axes[1] = -0.9; // left stick across the nose
  s.tick();
  check(Math.abs(s.state.input.turnIntent) > 0.5, 'gamepad steers while enabled');
  s.state.settings.controls = s.state.settings.controls || {};
  s.state.settings.controls.gamepad = { enabled: false, deadzone: 0.12, invertY: false };
  s.tick();
  checkEqual(s.ctx.gamepad.isConnected(), false, 'settings.controls.gamepad.enabled=false disconnects the pad');
  checkEqual(Math.abs(s.state.input.turnIntent) < 0.001, true, 'a disabled pad contributes nothing to flight');
  s.dom.setPads([]);
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Touch: the phone deck's own keys reach what they promise. Pause and Dock and the wheel's
//    menu verbs reach the UI router as one immediate intent; the arc's powers reach the verbs
//    the power systems read; a tap shorter than a frame still fires; and Settings' Auto / On /
//    Off actually mounts and removes the deck.
// ─────────────────────────────────────────────────────────────────────────────

const DECK_KEYS = [
  ['Pause', '.mf-pause'], ['Dock', '.mf-dock'], ['Boost', '.mf-boost'], ['Rope', '[data-role="tether"]'],
  ['More (the power wheel)', '.mf-edge'], ['gun', '[data-role="fire"]'],
  ['Back (reverse thrust)', '[data-role="reverse"]'], ['Mine', '[data-role="mine"]'],
];
const ARC_POWERS = ['pull', 'shove', 'pin', 'bomb', 'rig'];
// [verb, how a thumb reaches it]
const TOUCH_MENU_VERBS = [
  ['pause', (d) => d.tapKey('.mf-pause')],
  ['dock', (d) => d.tapKey('.mf-dock')],
  ['localmap', (d) => d.wheelUse('localmap', POWER_PAGES)],
  ['starmap', (d) => d.wheelUse('starmap', POWER_PAGES)],
  ['missionLog', (d) => d.wheelUse('missionLog', POWER_PAGES)],
];

{
  const s = newSession();
  s.dom.setPads([]);
  s.tick();
  for (const [name, selector] of DECK_KEYS) check(s.dom.deckEl(selector), `the phone deck carries its ${name} key`);
  for (const power of ARC_POWERS) {
    check(s.dom.deckEl(`.mf-power[data-power="${power}"]`), `the phone deck's arc carries the ${power} power`);
  }
  for (const [verb, reach] of TOUCH_MENU_VERBS) {
    busEvents.length = 0;
    check(reach(s.dom), `a thumb reaches the deck's "${verb}" control`);
    s.tick();
    const routed = busEvents.some((e) => e.type === 'touch:uiAction' && e.payload && e.payload.action === verb);
    check(routed, `touch "${verb}" emits an immediate UI intent so a tap cannot be lost`);
    // Menu verbs ride the uiAction event ONLY — a polled pressed edge would re-toggle the
    // screen the tap just opened (the deck routes menu verbs as UI intents). Assert it stays clear.
    check(s.ctx.touch.actions[verb]?.pressed !== true,
      `touch "${verb}" stays off the polled edge so one tap cannot open then instantly close`);
    s.tick();
  }

  // The arc's five powers: one tap each reaches the verb the power systems read through input.
  for (const power of ARC_POWERS) {
    s.dom.tapKey(`.mf-power[data-power="${power}"]`);
    s.tick();
    checkEqual(input._held(s.state, power), true, `a tap on the arc's ${power} key reaches the ${power} verb`);
    s.tick();
    s.tick();
  }

  // A quick tap that begins and ends inside one frame must still register.
  busEvents.length = 0;
  s.dom.gunTap();
  s.tick();
  checkEqual(s.ctx.touch.actions.fire?.pressed, true, 'a sub-frame tap on the gun still produces a pressed edge');
  s.tick();

  // Settings > Touch controls writes controls.touch and announces it (settings.js _set): the deck
  // must follow at once, not at the next window resize.
  const setTouch = (enabled) => {
    s.state.settings.controls.touch = { ...(s.state.settings.controls.touch || {}), enabled };
    s.ctx.bus.emit('settings:changed', { section: 'controls', key: 'touch', value: s.state.settings.controls.touch });
    s.tick();
  };
  setTouch(false);
  check(s.dom.deck() === null && s.ctx.touch.isConnected() === false,
    'the Settings touch Off state actually removes the deck and disconnects touch');
  setTouch(true);
  check(s.dom.deck() !== null && s.ctx.touch.isConnected() === true,
    'the Settings touch On state actually restores the deck');
  setTouch(null);
  check(s.dom.deck() !== null && s.ctx.touch.isConnected() === true,
    'the Settings touch Auto state returns to auto-detect immediately');
}

// Swarm's arcade set refuses the mining beam, so the deck shows no Mine key there (a dead key is
// worse than none); Back stays, as S does.
{
  const s = newSession();
  s.tick();
  check(!s.dom.deckEl('[data-role="mine"]').hidden, 'the Mine key stands beside the gun in Adventure flight');
  s.state.run = { kind: 'survival', phase: 'active', ruleset: 'swarm' };
  s.tick();
  check(s.dom.deckEl('[data-role="mine"]').hidden === true && !s.dom.deckEl('[data-role="reverse"]').hidden,
    'in a Swarm run the Mine key steps off the deck and Back stays');
}

// ─────────────────────────────────────────────────────────────────────────────
// 5b. Touch cancellation. A finger lifted mid-drag, a system gesture that takes the contact
//     back (pointercancel / lost capture), the window losing focus, and a second finger that
//     turns the stick into a pinch must each release whatever the verb was holding — and a
//     cancel is never a tap: no shot, no Rope latch or throw on the way out.
// ─────────────────────────────────────────────────────────────────────────────

const HELD_TOUCH_VERBS = [
  ['the stick (thrust)', (d) => d.stickDrag(90, 0), 11, (st) => st.input.moveZ > 0.5, (st) => Math.abs(st.input.moveZ) < 0.001],
  ['the gun (fire)', (d) => d.gunDrag(), 12, (st) => st.input.fire === true, (st) => st.input.fire === false],
  ['the Rope key (latch)', (d) => d.ropePress(), 13, (st) => st.input.actions.tetherFire === true,
    (st) => st.input.actions.tetherFire !== true],
  ['the Back key (reverse)', (d) => d.holdKey('[data-role="reverse"]', 15), 15, (st) => st.input.moveZ < -0.5,
    (st) => Math.abs(st.input.moveZ) < 0.001],
  ['the Mine key (beam)', (d) => d.holdKey('[data-role="mine"]', 16, -40, -30), 16,
    (st) => st.input.actions.aimedMine === true, (st) => st.input.actions.aimedMine !== true && st.input.fireGroup !== 2],
];

/** Hold a verb, end it `how`, and prove the merged input is neutral for the next few ticks. */
function proveReleased(name, how, end) {
  for (const [verb, down, id, live, quiet] of HELD_TOUCH_VERBS) {
    const s = newSession();
    s.tick();
    down(s.dom);
    s.tick();
    check(live(s.state), `${verb} is live while held (${name})`);
    end(s.dom, id);
    let fired = false;
    for (let i = 0; i < 4; i += 1) {
      s.tick();
      assert.ok(quiet(s.state), `${verb} must be released ${i + 1} tick(s) after ${name}`);
      if (s.ctx.touch.actions.fire?.pressed === true || s.state.input.fire === true) fired = true;
    }
    ok(`${name} releases ${verb}`);
    if (name !== 'the finger lifting') check(!fired, `${name} on ${verb} fires no shot on the way out`);
  }
}

// A thumb that rests and lifts lets go; a quick straight stick release is the flick-dash, a verb of its own.
proveReleased('the finger lifting', 'pointerup', (d, id) => { d.rest(id); d.lift(id); });
proveReleased('a system gesture (pointercancel)', 'pointercancel', (d, id) => d.cancel(id));
proveReleased('the window losing focus', 'blur', (d) => d.blur());

// A cancelled Rope press is not a tap: the line neither latches nor throws on the way out.
{
  const s = newSession();
  s.tick();
  s.dom.ropePress();
  s.tick();
  s.dom.cancel(13);
  let acted = false;
  for (let i = 0; i < 4; i += 1) {
    s.tick();
    const a = s.state.input.actions;
    if (a.tetherFire === true || a.tetherCut === true || a.throwTap === true) acted = true;
  }
  check(!acted, 'a cancelled Rope contact neither latches, cuts nor throws on the way out');
}

// A second finger: the stick thumb's mate spreads into a pinch. The pinch owns the camera, so the
// drive and every held verb let go at once, and lifting everything afterwards fires no parting shot.
{
  const s = newSession();
  s.tick();
  s.dom.stickDrag(90, 0);
  s.dom.gunDrag();
  s.dom.holdKey('[data-role="mine"]', 16, -40, -30);
  s.tick();
  check(s.state.input.moveZ > 0.5 && s.state.input.fire === true && s.state.input.actions.aimedMine === true,
    'stick, gun and Mine are all live before the second finger');
  s.dom.pinchOut();
  s.tick();
  check(Math.abs(s.state.input.moveZ) < 0.001 && s.state.input.fire === false
    && s.state.input.actions.aimedMine !== true && s.state.input.fireGroup !== 2,
    'a second finger that pinches releases the drive, silences the gun and releases the mining beam');
  s.dom.liftAll();
  let fired = false;
  for (let i = 0; i < 4; i += 1) {
    s.tick();
    if (s.state.input.fire === true || s.state.input.actions.aimedMine === true
      || s.ctx.touch.actions.fire?.pressed === true) fired = true;
  }
  check(!fired && Math.abs(s.state.input.moveZ) < 0.001, 'lifting after the pinch leaves no shot, beam or drive behind');
}

// The Back key is a held verb too: a pinch lets it go with the stick and the gun.
{
  const s = newSession();
  s.tick();
  s.dom.stickDrag(90, 0);
  s.dom.holdKey('[data-role="reverse"]', 15);
  s.tick();
  check(s.state.input.moveZ < -0.5, 'Back is live before the second finger');
  s.dom.pinchOut();
  s.tick();
  check(Math.abs(s.state.input.moveZ) < 0.001, 'a second finger that pinches releases Back with the drive');
  s.dom.liftAll();
  let drove = false;
  for (let i = 0; i < 4; i += 1) { s.tick(); if (Math.abs(s.state.input.moveZ) > 0.001) drove = true; }
  check(!drove, 'lifting after the pinch leaves no reverse thrust behind');
}

// Auto-detect must not enable touch on a desktop with no touch points — the deck would eat
// half the screen and swallow pointer input on machines that will never use it.
{
  const s = newSession({ touchDevice: false });
  s.tick();
  checkEqual(s.ctx.touch.isConnected(), false, 'touch auto-detect stays off on a non-touch device');
  checkEqual(s.dom.deck(), null, 'no phone deck is built on a non-touch device');
  s.dom.key('keydown', 'KeyW');
  s.tick();
  check(s.state.input.moveZ > 0.5, 'keyboard flight is unaffected by touch staying off');
  s.dom.key('keyup', 'KeyW');
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Every modality goes quiet when a modal screen owns focus, and the merged
//    contract is fully zeroed — a stuck key must not fly the ship from a menu.
// ─────────────────────────────────────────────────────────────────────────────

{
  const s = newSession();
  const pad = makeFakePad();
  s.dom.setPads([pad]);
  s.tick();
  // NXB-001 one-pilot contract: a deliberate edge takes the helm, so two devices cannot
  // write movement verbs in the same tick — each modality is proven live in its own window.
  // Pad fire stays helm-independent, so it rides alongside whichever device steers.
  pad.buttons[(PAD_ACTION_BUTTONS.get('fire') || [7])[0]].pressed = true;
  pad.buttons[(PAD_ACTION_BUTTONS.get('fire') || [7])[0]].value = 1;
  s.dom.tapKey('.mf-boost');
  s.tick();
  check(s.state.input.fire === true && s.state.input.boost === true,
    'pad fire and the touch boost verb are live in flight before the modal opens');
  s.dom.key('keydown', 'KeyW');
  s.tick();
  check(s.state.input.moveZ > 0.5 && s.state.input.fire === true,
    'the keyboard drive edge takes the helm while pad fire stays live');

  s.state.ui.screenStack.push('pause');
  s.tick();
  check(s.state.input.moveZ === 0 && s.state.input.turnIntent === 0 && s.state.input.moveX === 0,
    'an open screen zeroes thrust and turn from every modality');
  check(s.state.input.fire === false && s.state.input.boost === false && s.state.input.fireGroup === null,
    'an open screen zeroes fire, boost and fire-group from every modality');

  s.state.ui.screenStack.pop();
  s.dom.body.classList.add('ui-modal-open');
  s.tick();
  checkEqual(s.state.input.moveZ, 0, 'a body-level modal fence also suppresses gameplay input');
  s.dom.body.classList.remove('ui-modal-open');
  s.dom.key('keyup', 'KeyW');
  pad.buttons[(PAD_ACTION_BUTTONS.get('fire') || [7])[0]].pressed = false;
  s.dom.tapKey('.mf-boost');
  s.dom.setPads([]);
  s.tick();
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. A loaded save can never leave a modality unconfigured. Drive the real
//    restore path with hostile/legacy payloads and assert the result is usable.
// ─────────────────────────────────────────────────────────────────────────────

function restoreSettings(payload, seed = createGameState(3)) {
  // Real save object, real restore path — only the host state/bus are supplied.
  const host = Object.create(save);
  host.state = seed;
  host.bus = { emit() {}, on() { return () => {}; } };
  host._restoreSettings(payload);
  return host.state.settings;
}

{
  const hostile = restoreSettings({
    controls: { gamepad: 'not-an-object', touch: 42, flightMode: 'nonsense' },
    gameplay: { controlScheme: 'wingsuit' },
  });
  check(hostile.controls.gamepad && typeof hostile.controls.gamepad === 'object'
    && typeof hostile.controls.gamepad.enabled === 'boolean'
    && Number.isFinite(hostile.controls.gamepad.deadzone),
    'a corrupt save still yields a usable settings.controls.gamepad object');
  check(hostile.controls.touch && typeof hostile.controls.touch === 'object',
    'a corrupt save still yields a usable settings.controls.touch object');
  check(DEFAULTS.SCHEMES[hostile.gameplay.controlScheme],
    'an unknown control scheme falls back to a shipped scheme instead of breaking flight');

  const empty = restoreSettings({});
  check(empty.controls.gamepad && empty.controls.touch,
    'a save with no controls block is normalized rather than left undefined');

  // The retired helm-assist scheme (the nose followed the cursor) can never come back from a save:
  // a pre-v2 ambient default and an explicit v2 pick both load as the shipping default, Pilot.
  const preV2 = createGameState(3);
  delete preV2.settings.gameplay.controlSchemeV2;
  const legacy = restoreSettings({ gameplay: { controlScheme: 'helm-assist' } }, preV2);
  checkEqual(legacy.gameplay.controlScheme, 'pilot',
    'a pre-v2 save on the retired helm-assist scheme loads on the shipping default');
  const explicit = restoreSettings({ gameplay: { controlScheme: 'helm-assist', controlSchemeV2: true } });
  checkEqual(explicit.gameplay.controlScheme, 'pilot',
    'an explicit helm-assist pick in a save loads as Pilot: pointer steering cannot be resurrected');
  const classic = restoreSettings({ gameplay: { controlScheme: 'classic', controlSchemeV2: true } });
  checkEqual(classic.gameplay.controlScheme, 'classic', 'an explicit Classic choice survives a reload');

  // Every restorable scheme must actually drive the ship, not just validate.
  for (const scheme of Object.keys(DEFAULTS.SCHEMES)) {
    const s = newSession();
    s.dom.setPads([]);
    s.state.settings.gameplay.controlScheme = scheme;
    s.tick();
    s.dom.key('keydown', 'KeyW');
    s.tick();
    check(s.state.input.moveZ > 0.5, `the ${scheme} scheme still thrusts forward from the keyboard`);
    s.dom.key('keyup', 'KeyW');
    s.tick();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 8. Early target-assist pipeline ordering (authoritative manifest data, not
//    a source array). Kept from the original check.
// ─────────────────────────────────────────────────────────────────────────────

function assertEarlyTargetPipeline(orderOrSource) {
  let systems;
  if (Array.isArray(orderOrSource)) {
    systems = orderOrSource.map((name) => String(name).trim()).filter(Boolean);
  } else {
    const match = String(orderOrSource).match(/const UPDATE_ORDER\s*=\s*\[([\s\S]*?)\];/);
    assert.ok(match, 'registry must declare UPDATE_ORDER');
    systems = match[1].split(',').map((name) => name.trim()).filter(Boolean);
  }
  const inputIndex = systems.indexOf('input');
  const assistIndex = systems.indexOf('autoTargetAssist');
  const focusIndex = systems.indexOf('flybyFocus');
  const scannerIndex = systems.indexOf('scanner');
  assert.equal(inputIndex, 0, 'registry UPDATE_ORDER must run input first');
  assert.equal(assistIndex, inputIndex + 1, 'autoTargetAssist must resolve immediately after input');
  assert.ok(scannerIndex > assistIndex, 'scanner must run after input target-assist resolution');
  if (focusIndex >= 0) {
    assert.ok(focusIndex > assistIndex && focusIndex < scannerIndex,
      'flybyFocus may run between autoTargetAssist and scanner for exact-target authority');
  }
}

assertEarlyTargetPipeline(PRODUCTION_UPDATE_ORDER);
ok('input runs first and autoTargetAssist resolves immediately after it');
assert.throws(
  () => assertEarlyTargetPipeline('const UPDATE_ORDER = [input, scanner, autoTargetAssist, flybyFocus];'),
  /autoTargetAssist must resolve immediately after input/,
);
ok('the ordering gate itself rejects a scanner-before-assist order (self-test)');

console.log(
  `Input modalities OK — ${passes} behavioural assertions. keyboard/mouse/gamepad/touch each drive `
  + 'the real adapter and the merged verb fires; no source-string assertions remain.',
);
