import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createBus } from '../src/core/eventBus.js';
import {
  LOADING_SCENE_LINE, PCT_STALL_MS, createLoadingPresenter, swarmSceneLine,
} from '../src/ui/loadingPresenter.js';
import {
  flightCardRows,
} from '../src/ui/loadingFlightCard.js';
import { MOVE_CARD_ACTIONS } from '../src/data/inputContexts.js';
import { PILOT_BINDINGS, formatBindingCode } from '../src/data/inputBindingLabels.js';

const ROOT = new URL('../', import.meta.url);
const SRC = readFileSync(new URL('src/ui/loadingPresenter.js', ROOT), 'utf8');
const CSS = readFileSync(new URL('styles/intro.css', ROOT), 'utf8');

// WEB-FIRST-RUN-1: the loading card a stranger reads is fixed player copy — the words below are
// the packet's, and every key is resolved from the live input map so a rebind never teaches a
// phantom. The cold boot and every launch share this one card.
// Owner 2026-12-11: Pilot is the only default — A/D turn the nose, the mouse only aims. The
// Fly row shows the primary seat of every move action in MOVE_CARD_ACTIONS order, read from
// the live pilot table rather than typed out here. Fly names letters only (V1).
const pilotMoveKeys = (overrides = {}) => MOVE_CARD_ACTIONS
  .map((action) => (overrides[action] || PILOT_BINDINGS[action]).filter((c) => !/^Arrow/.test(c))[0])
  .filter(Boolean).map((code) => formatBindingCode(code)).join(' ');
const STRANGER_STATE = { settings: { controls: {}, gameplay: { controlScheme: 'pilot' } } };

test('the parse-time keys match the live defaults', () => {
  const markup = readFileSync(new URL('index.html', ROOT), 'utf8');
  const keys = [...markup.matchAll(/boot-flt__verb">([^<]+)<\/span><span class="boot-flt__keys">([^<]+)/g)];
  assert.deepEqual(keys.map(([, verb, key]) => ({ verb, keys: key })), flightCardRows(STRANGER_STATE));
  for (const line of Object.values(LOADING_SCENE_LINE)) assert.doesNotMatch(line, /Crucible|AFTERMATH/i);
});

test('the loading card reads a rebind from the live input map instead of the stock key', () => {
  const rebound = {
    settings: {
      controls: { bindings: { forward: ['KeyI'], boost: ['KeyJ'], tether: ['KeyK'], pull: ['KeyU'] } },
      gameplay: { controlScheme: 'pilot' },
    },
  };
  const rows = Object.fromEntries(flightCardRows(rebound).map((row) => [row.verb, row]));
  assert.equal(rows.Fly.keys, pilotMoveKeys({ forward: ['KeyI'] }), 'the rebound forward key replaces W');
  assert.equal(rows.Fly.keys, 'I A S D');
  assert.equal(rows.Rope.keys, 'K');
});

test('a Swarm launch names the room it is entering; a Gauntlet names itself', () => {
  // Fields exactly as the real launch writes them (gameNewOptionsForSandboxConfig →
  // crucibleSetup.survivalRuleset / crucibleSetup.survivalSetup.arenaId, the same payload the
  // bench's loading-swarm shot emits).
  assert.equal(swarmSceneLine('swarm', 'helios_core', 7), 'Round 7 · Madame Kiln’s Foundry', 'a resumed run names its own round');
  assert.equal(swarmSceneLine('scored', 'helios_core', 7), 'Gauntlet', 'the Gauntlet branch ignores the round');
  assert.equal(swarmSceneLine('swarm', 'helios_core'), 'Round 1 · Madame Kiln’s Foundry',
    'the default room keeps its authored fiction name');
  assert.equal(swarmSceneLine('swarm', 'lagrange_crucible'), 'Round 1 · Lagrange Rift',
    'a picked room says its own display name, not the Foundry');
  assert.equal(swarmSceneLine('swarm', 'cinder_sluice'), 'Round 1 · Cinder Sluice');
  assert.equal(swarmSceneLine('swarm', undefined), 'Round 1 · Madame Kiln’s Foundry',
    'a launch that names no room falls back to the Foundry pair with the picture');
  assert.equal(swarmSceneLine('scored', 'lagrange_crucible'), 'Gauntlet',
    'a scored launch says its own name — it is not a Foundry round');
  assert.equal(swarmSceneLine('scored', 'helios_core'), 'Gauntlet');
  for (const id of ['helios_core', 'lagrange_crucible', 'cinder_sluice', 'cryo_drift', 'storm_lattice']) {
    assert.doesNotMatch(swarmSceneLine('swarm', id), /Crucible/i, `${id} line stays player-facing`);
  }
});

test('every launch holds a painted room and only cold boot plays the film', async () => {
  class Element extends EventTarget {
    constructor(tag = 'div') {
      super(); this.tagName = tag; this.style = {}; this.dataset = {}; this.attrs = new Map();
      this.classes = new Set(); this.children = []; this.parentNode = null;
      this.classList = { contains: (v) => this.classes.has(v), add: (v) => this.classes.add(v), remove: (v) => this.classes.delete(v) };
    }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    removeAttribute(k) { this.attrs.delete(k); }
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
    insertBefore(c, ref) { c.parentNode = this; const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; }
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; }
    get firstChild() { return this.children[0] || null; }
    querySelector() { return null; }
    querySelectorAll() { return []; }
  }
  class Video extends Element {
    constructor() { super('video'); this._time = 4; this.duration = 17.5; this.readyState = 4; this.paused = true; this.loads = 0; this.seeks = 0; this.frames = new Map(); this.serial = 0; }
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
    load() { this.loads++; }
    set src(v) { this._src = v; } get src() { return this._src || ''; } get currentSrc() { return this._src || ''; }
    set currentTime(v) { this.seeks++; this._time = v; } get currentTime() { return this._time || 0; }
    requestVideoFrameCallback(fn) { this.frames.set(++this.serial, fn); return this.serial; }
    cancelVideoFrameCallback(id) { this.frames.delete(id); }
    present(t) { const work = [...this.frames.values()]; this.frames.clear(); for (const fn of work) fn(0, { mediaTime: t }); }
  }
  const overlay = new Element('div'), video = new Video(), html = new Element('html'), doc = new Element('document'), host = {};
  overlay.classList.add('hidden'); overlay.style.display = 'none';
  Object.assign(host, { performance: { now: () => 1000 }, setTimeout: (fn) => setTimeout(fn, 0), clearTimeout, setInterval: (fn) => setInterval(fn, 1000), clearInterval });
  Object.assign(doc, {
    defaultView: host, documentElement: html, hidden: false,
    createElement: (tag) => new Element(tag),
    getElementById: (id) => (id === 'boot-overlay' ? overlay : id === 'boot-intro-video' ? video : null),
  });
  const bus = createBus();
  const presenter = createLoadingPresenter({ bus, document: doc, state: { mode: 'loading', settings: {} } });
  try {
    bus.emit('game:new', { crucibleLaunch: true, crucibleSetup: { survivalRuleset: 'swarm', survivalSetup: { arenaId: 'helios_core' } } });
    assert.equal(overlay.dataset.loadingScene, 'swarm', 'the launch slate is latched');
    assert.equal(overlay.dataset.launchRoom, 'pit-bay');
    assert.equal(video.paused, true);
    bus.emit('game:loadingProgress', { destination: 'Crucible', id: 'render-pipelines', progress: .5 });
    assert.equal(overlay.dataset.launchRoom, 'pit-bay');
    bus.emit('game:load', { slot: 'quick' });
    assert.equal(overlay.dataset.launchRoom, 'save-hall');
    bus.emit('game:new', { starter: 'starter_hitch', shipId: 'ship_kestrel' });
    assert.equal(overlay.dataset.launchRoom, 'cell-door');
    const caption = overlay.children.find(el => el.className === 'boot-dest__line');
    assert.equal(caption.textContent, LOADING_SCENE_LINE.adventure);
    assert.equal(caption.children.length, 0);
    bus.emit('game:new', { crucibleLaunch: true, crucibleSetup: { survivalRuleset: 'scored' } });
    assert.equal(overlay.dataset.launchRoom, 'pit-bay');
    assert.equal(caption.textContent, 'Gauntlet');
    bus.emit('game:new', { racingSession: true });
    assert.equal(overlay.dataset.launchRoom, 'release-yard');
    assert.equal(video.paused, true);
    assert.equal(video.loads, 0);
    presenter.show({ id: 'boot-menu', progress: .95 });
    assert.equal(overlay.dataset.launchRoom, undefined);
    assert.equal(video.paused, false);
    video.present(4.1); video.present(4.2);
    assert.equal(overlay.dataset.bootVisualState, 'video');
  } finally {
    presenter.destroy();
  }
});

test('non-flight modes hide flight HUD and COMMS chrome so a blank HUD never leaks during menu or loading', () => {
  const uiCss = readFileSync(new URL('styles/ui.css', ROOT), 'utf8');
  assert.match(uiCss, /body:not\(\[data-game-mode="flight"\]\):not\(\[data-game-mode="paused"\]\) #hud/);
  assert.match(uiCss, /body:not\(\[data-game-mode="flight"\]\):not\(\[data-game-mode="paused"\]\) \.sf-comm-backlog-btn/);
});

test('screenManager pushScreen aborts cleanly when mount throws instead of stranding the player on an empty screen', () => {
  const mgrSrc = readFileSync(new URL('src/ui/screenManager.js', ROOT), 'utf8');
  assert.match(mgrSrc, /const rec = build\(id\);\s*if \(!rec \|\| !rec\.el\) \{\s*focusStack\.pop\(\);/);
});

test('loadingPresenter hides the opening-screen loading veil when ui:screenLoadingDone arrives', () => {
  assert.match(SRC, /bus\.on\('ui:screenLoadingDone'/);
  assert.match(SRC, /activeStage\?\.id !== 'opening-screen'/);
});

test('a percent held 1.5 s becomes a moving bar; the next numeral change gives the number back', () => {
  // UI-VEIL-1: the printed percent sitting at 90% through the longest stage reads as a hung game.
  // The presenter marks the row data-stalled once one numeral has stood PCT_STALL_MS; the stylesheet
  // trades the numeral for a light along the filled bar. Bands and stage reports are untouched.
  assert.equal(PCT_STALL_MS, 1500);
  let clock = 1000;
  const el = () => {
    const classes = new Set();
    return {
      textContent: '', style: {}, dataset: {}, attributes: new Map(), parentNode: null,
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
      setAttribute(name, value) { this.attributes.set(name, String(value)); },
    };
  };
  const overlay = el(), label = el(), detail = el(), bar = el(), pct = el(), row = el();
  pct.parentNode = row;
  overlay.classList.add('hidden');
  overlay.style.display = 'none';
  const nodes = new Map([
    ['[data-loading-label]', label], ['[data-loading-detail]', detail],
    ['[data-loading-progress]', bar], ['[data-loading-pct]', pct],
  ]);
  const document = {
    defaultView: { performance: { now: () => clock } },
    getElementById: (id) => (id === 'boot-overlay' ? overlay : null),
    querySelector: (selector) => nodes.get(selector) || null,
  };
  const bus = createBus();
  const presenter = createLoadingPresenter({ document, bus });
  try {
    const stage = { id: 'authored-visuals', progress: 0.9, label: 'Building the opening scene' };
    bus.emit('game:loadingProgress', stage);
    assert.equal(pct.textContent, '29%', 'the stages fill the first third of a launch');
    assert.equal('stalled' in row.dataset, false, 'a fresh numeral is not stalled');

    clock += 1500;
    bus.emit('game:loadingProgress', stage);
    assert.equal('stalled' in row.dataset, true, '1.5 s on one numeral marks the row stalled');

    clock += 1700;  // 3.2 s on one numeral
    bus.emit('game:loadingProgress', stage);
    assert.equal(pct.textContent, '29%');
    assert.equal('stalled' in row.dataset, true, 'the same numeral held longer keeps the row stalled');
    assert.equal(label.textContent.length > 0, true, 'the stage word stays');

    clock += 100;
    bus.emit('game:loadingProgress', { ...stage, progress: 0.95 });
    assert.equal(pct.textContent, '31%');
    assert.equal('stalled' in row.dataset, false, 'the next numeral change clears the stall');
  } finally {
    presenter.destroy();
  }
});
