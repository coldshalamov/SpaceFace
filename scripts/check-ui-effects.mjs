#!/usr/bin/env node
// check-ui-effects.mjs — contract lint for the command-deck effect layer (src/ui/effects/*).
//
// Enforces the runtime contract in design/revamp/COMMAND_DECK_EFFECTS_AND_GAMEPLAY_BIBLE.md §6:
//   1. every primitive imports in Node WITHOUT touching the DOM (import-before-DOM proof);
//   2. every primitive creates → renders → disposes cleanly in a fake-DOM harness without ever
//      asking for a frame (the layer animates with CSS only, so there is no loop to leave running);
//   3. a reduced-motion path exists and renders a static state;
//   4. deterministic only — no Math.random / performance.now / Date.now / new Date in the layer;
//   5. every registered primitive exposes setActive()/dispose(), has a cue, and is file-backed.
//
// Visual technique is intentionally outside this source lint. Palette, blur, dependency choice,
// primitive count, and cue duration are judged by accessibility, measured performance, and current
// player-route evidence rather than a universal recipe.
//
// Zero dependencies: a hand-rolled DOM (the check-ui-frame-sleep pattern). Frames are asked of the
// one UI frame clock, so "asked for no frame" is directly assertable.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const EFFECTS_DIR = join(ROOT, 'src/ui/effects');
const INDEX_URL = new URL('../src/ui/effects/index.js', import.meta.url);
const UI_PRIMITIVES_URL = new URL('../src/ui/uiPrimitives.js', import.meta.url);

// ───────────────────────────────────────────────────────────────────────────
// 1. IMPORT-BEFORE-DOM — importing the layer must not throw with no document.
// ───────────────────────────────────────────────────────────────────────────
assert.equal(typeof globalThis.document, 'undefined', 'harness must start with no document installed');
const fx = await import(INDEX_URL);
assert.ok(Array.isArray(fx.EFFECTS) && fx.EFFECTS.length > 0, 'EFFECTS registry should not be empty');
assert.ok(Array.isArray(fx.EFFECT_CUES) && fx.EFFECT_CUES.length === fx.EFFECTS.length,
  'EFFECT_CUES should mirror the current EFFECTS registry');
assert.equal(new Set(fx.EFFECTS.map((effect) => effect.name)).size, fx.EFFECTS.length,
  'EFFECTS registry names must be unique');
for (const effect of fx.EFFECTS) {
  assert.equal(typeof effect.name, 'string', 'every effect needs a stable name');
  assert.equal(typeof effect.create, 'function', `${effect.name}: registry entry needs a factory`);
}
const uiPrimitives = await import(UI_PRIMITIVES_URL);
assert.equal(typeof uiPrimitives.trace, 'function', 'uiPrimitives.trace should import without a document');
console.log('ok   import-before-DOM — the effect layer imports in Node without a document');

// ───────────────────────────────────────────────────────────────────────────
// Fake DOM + the UI frame clock (installed AFTER the import-safety proof above). Anything animating
// from script would schedule on src/ui/uiFrameClock.js, so a busy clock means a primitive started a loop.
// ───────────────────────────────────────────────────────────────────────────
const uiClock = await import(new URL('../src/ui/uiFrameClock.js', import.meta.url).href);
function assertNoFrame(message) { assert.equal(uiClock.uiFrameClockBusy(), false, message); }

class FakeStyle {
  constructor() { this._p = new Map(); }
  setProperty(k, v) { this._p.set(k, String(v)); }
  getPropertyValue(k) { return this._p.get(k) || ''; }
  removeProperty(k) { this._p.delete(k); }
}
class FakeClassList {
  constructor(el) { this.el = el; }
  _set() { return new Set(String(this.el.className || '').split(/\s+/).filter(Boolean)); }
  _write(s) { this.el.className = [...s].join(' '); }
  add(...n) { const s = this._set(); for (const x of n) s.add(x); this._write(s); }
  remove(...n) { const s = this._set(); for (const x of n) s.delete(x); this._write(s); }
  contains(n) { return this._set().has(n); }
  toggle(n, force) { const s = this._set(); const has = s.has(n); const on = force == null ? !has : !!force; if (on) s.add(n); else s.delete(n); this._write(s); return on; }
}
class FakeElement {
  constructor(tag, doc, ns) {
    this.tagName = String(tag || '').toUpperCase();
    this.ownerDocument = doc;
    this.namespaceURI = ns || null;
    this.children = [];
    this.parentNode = null;
    this.style = new FakeStyle();
    this.className = '';
    this.classList = new FakeClassList(this);
    this.attributes = new Map();
    this.listeners = [];
    this.textContent = '';
    this._id = '';
    this.width = 0; this.height = 0;
    this.clientWidth = 240; this.clientHeight = 150;
  }
  get id() { return this._id; }
  set id(v) { this._id = String(v); if (this.ownerDocument) this.ownerDocument._ids.set(this._id, this); }
  appendChild(c) { if (!c) return c; if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.children.push(c); if (c._id && this.ownerDocument) this.ownerDocument._ids.set(c._id, c); return c; }
  append(...cs) { for (const c of cs) this.appendChild(c); }
  insertBefore(c, ref) { const i = this.children.indexOf(ref); if (i < 0) return this.appendChild(c); if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.children.splice(i, 0, c); return c; }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) { this.children.splice(i, 1); c.parentNode = null; } return c; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  setAttribute(k, v) {
    this.attributes.set(k, String(v));
    if (k === 'id') this.id = v;
    if (k === 'class') this.className = String(v);
  }
  getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
  removeAttribute(k) { this.attributes.delete(k); }
  hasAttribute(k) { return this.attributes.has(k); }
  getBoundingClientRect() { return { width: this.clientWidth, height: this.clientHeight, left: 0, top: 0, right: this.clientWidth, bottom: this.clientHeight }; }
  addEventListener(t, fn) { this.listeners.push({ t, fn }); }
  removeEventListener(t, fn) { this.listeners = this.listeners.filter((l) => !(l.t === t && l.fn === fn)); }
  focus() { this.ownerDocument._active = this; }
  // depth-first walk (harness helper, not a DOM API)
  _walk(cb) { cb(this); for (const c of this.children) c._walk(cb); }
}
class FakeDocument {
  constructor() { this._ids = new Map(); this.hidden = false; this.head = this.createElement('head'); this.body = this.createElement('body'); this.documentElement = this.createElement('html'); this.listeners = []; }
  createElement(tag) { return new FakeElement(tag, this); }
  createElementNS(ns, tag) { return new FakeElement(tag, this, ns); }
  getElementById(id) { return this._ids.get(id) || null; }
  addEventListener(t, fn) { this.listeners.push({ t, fn }); }
  removeEventListener(t, fn) { this.listeners = this.listeners.filter((l) => !(l.t === t && l.fn === fn)); }
  mount() { const el = this.createElement('div'); this.body.appendChild(el); return el; }
}

function installDom() {
  const document = new FakeDocument();
  globalThis.document = document;
  globalThis.window = {
    innerWidth: 1280, innerHeight: 720,
    getComputedStyle() { return { getPropertyValue() { return ''; } }; },
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
  };
  globalThis.getComputedStyle = globalThis.window.getComputedStyle;
  // A frame host exists, so an effect that wanted frames could ask the UI clock for them.
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  return document;
}

function hasAnimatingClass(rootEl) {
  let found = false;
  rootEl._walk((n) => { if (/\bis-flowing\b/.test(String(n.className || ''))) found = true; });
  return found;
}
function subtreeNodeCount(rootEl) { let n = 0; rootEl._walk(() => n++); return n; }

// Per-primitive drivers: how to trigger real output + which handle carries the mounted root.
const DRIVERS = {
  routeBeam: { trigger: (h) => h.setPath([{ x: 0, y: 0 }, { x: 120, y: 60 }], { active: true, kind: 'route' }), rootOf: (h) => h.svg, expectFlowing: true },
  morphLabel: { trigger: (h) => { h.set('100'); h.set('120'); }, rootOf: (h) => h.root },
  commsTrace: { trigger: (h) => h.update({ live: true, amplitude: 0.74, density: 0.62, factionId: 'faction_scn', phaseStep: 0.5 }), rootOf: (h) => h.root },
};

// ───────────────────────────────────────────────────────────────────────────
// 2. CREATE → RENDER → DISPOSE (no frame ever requested), per primitive.
// ───────────────────────────────────────────────────────────────────────────
for (const { name, create, cue } of fx.EFFECTS) {
  installDom();
  const drv = DRIVERS[name];
  assert.ok(drv, `${name}: driver config missing (a new primitive must be added to the check)`);
  const mount = document.mount();
  const h = create(mount, { width: 200, height: 140, seed: 7 });

  assert.equal(typeof h.setActive, 'function', `${name}: must expose setActive()`);
  assert.equal(typeof h.dispose, 'function', `${name}: must expose dispose()`);
  assert.ok(subtreeNodeCount(mount) > 1, `${name}: must mount a root element (observable output)`);
  assert.equal(h.cue && h.cue.effect, name, `${name}: handle should carry its cue`);

  drv.trigger(h);
  assertNoFrame(`${name}: a CSS/static effect must not schedule frames`);
  assert.ok(subtreeNodeCount(mount) > 1, `${name}: should render DOM/SVG output`);

  if (drv.expectFlowing) assert.ok(hasAnimatingClass(drv.rootOf(h)), `${name}: active flow should carry .is-flowing`);

  // setActive(false) → park + drop any animating class.
  h.setActive(false);
  assertNoFrame(`${name}: setActive(false) must leave no frame pending`);
  assert.ok(!hasAnimatingClass(drv.rootOf(h)), `${name}: setActive(false) must remove animating classes (no motion at rest)`);

  // pauseWhenHidden (where present) must return an unsubscribe and not throw.
  if (typeof h.pauseWhenHidden === 'function') { const un = h.pauseWhenHidden(); assert.equal(typeof un, 'function', `${name}: pauseWhenHidden() should return an unsubscribe`); un(); }

  h.dispose();
  assertNoFrame(`${name}: dispose() must leave no frame pending`);
  assert.equal(subtreeNodeCount(mount), 1, `${name}: dispose() must remove its DOM from the mount`);
  console.log(`ok   ${name} — mounts, renders, disposes clean`);
}

// ───────────────────────────────────────────────────────────────────────────
// 3. REDUCED MOTION — a legible static path exists.
// ───────────────────────────────────────────────────────────────────────────
for (const { name, create } of fx.EFFECTS) {
  installDom();
  document.documentElement.classList.add('sf-reduce-motion');
  const drv = DRIVERS[name];
  const mount = document.mount();
  const h = create(mount, { width: 200, height: 140, seed: 5, motionReduce: true });
  drv.trigger(h);
  assertNoFrame(`${name}: reduced-motion must not schedule frames`);
  assert.ok(subtreeNodeCount(mount) > 1, `${name}: reduced-motion must still render a static state`);
  h.dispose();
}
console.log('ok   reduced-motion — every primitive degrades to a static, legible state');

// ───────────────────────────────────────────────────────────────────────────
// 4. UI PRIMITIVE HELPERS — shared DOM helpers obey their state contracts.
// ───────────────────────────────────────────────────────────────────────────
installDom();
{
  const panel = document.createElement('div');
  panel.className = 'sf-border-trace sf-border-trace--warn';
  uiPrimitives.trace(panel, 'good');
  assert.ok(panel.classList.contains('is-tracing'), 'trace(): should arm the one-shot animation class');
  assert.ok(panel.classList.contains('sf-border-trace--good'), 'trace(): should apply the requested tone');
  assert.ok(!panel.classList.contains('sf-border-trace--warn'), 'trace(): should remove a stale previous tone');
  uiPrimitives.trace(panel, 'danger');
  assert.ok(panel.classList.contains('sf-border-trace--danger'), 'trace(): should switch to a later requested tone');
  assert.ok(!panel.classList.contains('sf-border-trace--good'), 'trace(): should not retain an older tone after switching');
  uiPrimitives.trace(panel, 'mystery');
  assert.ok(!panel.classList.contains('sf-border-trace--good')
    && !panel.classList.contains('sf-border-trace--warn')
    && !panel.classList.contains('sf-border-trace--danger'), 'trace(): unknown tones should not leave stale tone classes');
}
console.log('ok   ui primitives — trace() restarts cleanly and never keeps stale tone classes');

// ───────────────────────────────────────────────────────────────────────────
// 5. SOURCE CONTRACTS — deterministic behavior and registry/file coverage.
// ───────────────────────────────────────────────────────────────────────────
const files = readdirSync(EFFECTS_DIR).filter((f) => f.endsWith('.js'));
const sources = new Map(files.map((file) => [file, readFileSync(join(EFFECTS_DIR, file), 'utf8')]));
const FACTORY_FILES = files.filter((file) => {
  const source = sources.get(file);
  return /export const CUE\b/.test(source) && /export function create[A-Za-z0-9_]*\s*\(/.test(source);
});

// Strip comments before the determinism scan so documentation can discuss timing/randomness without
// tripping the runtime-source contract. String/template code is preserved, and the [^:] guard keeps
// 'http://' URLs intact.
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

for (const f of files) {
  const src = sources.get(f);
  const scan = stripComments(src);
  assert.ok(!/Math\.random\s*\(|performance\.now\s*\(|Date\.now\s*\(|new\s+Date\s*\(/.test(scan), `${f}: non-deterministic time/random source is forbidden in the effect layer`);
}
console.log('ok   source contracts — deterministic and free of orphan effect factories');

// ───────────────────────────────────────────────────────────────────────────
// 6. CUE TABLE — every effect declares where/when it fires and its lifecycle shape.
// ───────────────────────────────────────────────────────────────────────────
const seen = new Set();
for (const cue of fx.EFFECT_CUES) {
  assert.equal(typeof cue.effect, 'string', 'each cue needs an effect name');
  assert.ok(!seen.has(cue.effect), `duplicate cue for ${cue.effect}`);
  seen.add(cue.effect);
  assert.ok(Array.isArray(cue.screens) && cue.screens.length > 0, `${cue.effect}: cue must list allowed screens`);
  assert.ok(Array.isArray(cue.triggers) && cue.triggers.length > 0, `${cue.effect}: cue must list triggers`);
  if (cue.maxMs == null) assert.equal(cue.loop, true, `${cue.effect}: an unbounded cue must be an explicit active-gated loop`);
  else assert.ok(Number.isFinite(cue.maxMs) && cue.maxMs > 0, `${cue.effect}: maxMs must be a positive duration`);
}
assert.equal(seen.size, fx.EFFECTS.length, 'every registered effect should have a cue');
// registry ↔ files coverage: no orphan primitive module.
const REGISTERED = new Set(fx.EFFECTS.map((e) => e.name.toLowerCase()));
for (const f of FACTORY_FILES) {
  const base = f.replace(/\.js$/, '').toLowerCase();
  assert.ok(REGISTERED.has(base), `${f}: primitive is not registered in EFFECTS (orphan module)`);
}
for (const effect of fx.EFFECTS) {
  assert.ok(FACTORY_FILES.some((file) => file.replace(/\.js$/, '').toLowerCase() === effect.name.toLowerCase()),
    `${effect.name}: registered primitive has no matching factory module`);
}
console.log(`ok   cue table — ${seen.size} effects registered, lifecycle-declared and file-backed`);

console.log(`UI effects checks OK — ${seen.size} command-deck primitives, no frame loops, reduced-motion safe`);
