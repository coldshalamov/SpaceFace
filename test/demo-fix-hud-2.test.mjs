// one-voice seat: lamps are not voices, demo review 2026-11-23
// Standing condition lights stay lit. They do not take the danger seat, hide the dock
// prompt or eat a receipt's lifetime. A tracker parenthesis is a key only when it is a
// key. A class that merely contains the tier word still prints the word. A pack tag is
// written once.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { createBus } from '../src/core/eventBus.js';
import { createAlerts } from '../src/ui/alerts.js';
import { alertVoiceChannel, resolveVoiceSeat, VOICE_SEAT_ORDER } from '../src/ui/hudAttention.js';
import { splitTrackerActionKey, touchTrackerLine } from '../src/ui/hud.js';
import { createThreatHalo } from '../src/ui/threatHalo.js';
import { createToasts } from '../src/ui/toasts.js';
import { fakeDom } from './helpers/fake-dom.mjs';

test('one-voice seat: lamps are not voices, demo review 2026-11-23', () => {
  assert.deepEqual(VOICE_SEAT_ORDER, ['deck', 'tell', 'danger', 'speaker', 'floor', 'feed']);
  const lamp = { contains: (name) => name === 'sf-alert--danger' || name === 'sf-alert--lamp' };
  assert.equal(alertVoiceChannel(lamp), 'pill');
  assert.equal(alertVoiceChannel('sf-alert sf-alert--danger sf-alert--lamp dp-annunc'), 'pill');
  assert.equal(alertVoiceChannel('sf-alert sf-alert--dock sf-alert--lamp dp-annunc'), 'dock');
  assert.equal(alertVoiceChannel('sf-alert sf-alert--danger dp-annunc'), 'danger');
  assert.equal(alertVoiceChannel('sf-alert sf-alert--floor sf-alert--danger dp-annunc'), 'danger');
  // A timed danger still sends the dock and the pills aside. A lamp never sits in that seat,
  // so the caller simply does not report it as danger.
  assert.deepEqual([...resolveVoiceSeat({ danger: true, dock: true, pill: true }).yields].sort(), ['dock', 'pill']);
  assert.equal(resolveVoiceSeat({ pill: true, dock: true }).seat, null);
});

test('standing HULL CRITICAL and Missile lock wear the lamp class; a timed Shield down does not', () => {
  const dom = fakeDom();
  const previous = globalThis.document;
  globalThis.document = dom;
  const root = dom.createElement('div');
  root.id = 'alerts';
  dom.head.appendChild(root);
  try {
    const alerts = createAlerts({ bus: createBus(), state: { playerId: 'p' } });
    const hull = alerts.raise({ key: 'low-hull', sev: 'danger', text: 'HULL CRITICAL', ttl: Infinity });
    const lock = alerts.raise({ key: 'lock', sev: 'danger', text: 'Missile lock', ttl: Infinity });
    const down = alerts.raise({ key: 'shield-down', sev: 'danger', text: 'Shield down — protect the hull', ttl: 3 });
    assert.match(hull.el.className, /sf-alert--lamp/);
    assert.match(lock.el.className, /sf-alert--lamp/);
    assert.doesNotMatch(down.el.className, /sf-alert--lamp/);
    assert.match(down.el.className, /sf-alert--danger/);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test('a new round retires the previous boss voice and a debrief clears persistent combat warnings', () => {
  const dom = fakeDom();
  const previous = globalThis.document;
  globalThis.document = dom;
  const root = dom.createElement('div');
  root.id = 'alerts';
  root.removeChild = child => {
    root.children.splice(root.children.indexOf(child), 1);
    child.parentNode = null;
  };
  dom.head.appendChild(root);
  try {
    const bus = createBus();
    const state = { playerId: 'p', run: { kind: 'survival', ruleset: 'swarm' } };
    const alerts = createAlerts({ bus, state });
    const cancelled = [];
    bus.on('voice:cancel', p => cancelled.push(p.id));
    const fightId = 'fifth-round';
    const id = `capital:${fightId}`;
    bus.emit('voice:surface', { id, channel: 'objective', text: 'Victory line' });
    const floor = root.children.find(el => el.classList.contains('sf-alert--floor'));
    bus.emit('capitalBoss:ended', { fightId, outcome: 'victory' });
    assert.equal(floor.style.visibility, 'visible', 'the closing beat is allowed to play');
    bus.emit('run:wavePlanned', { wave: 6 });
    assert.deepEqual(cancelled, [id], 'the old voice cannot be promoted later');
    assert.equal(floor.style.visibility, 'hidden');
    bus.emit('voice:surface', { id: 'next', channel: 'alert', text: 'New warning' });
    bus.emit('voice:clear', { id });
    assert.equal(floor.style.visibility, 'visible', 'an older expiry leaves the new warning alone');
    assert.equal(floor.textContent, 'New warning');
    for (const name of ['run:ended', 'run:resultsReady']) {
      const hull = alerts.raise({ key: 'low-hull', sev: 'danger', text: 'HULL CRITICAL', ttl: Infinity });
      bus.emit(name, {});
      assert.equal(hull.el, null, 'the warning retires without needing one more pilot sample');
      assert.equal(floor.style.visibility, 'hidden');
    }
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test('a receipt hidden by the voice seat does not age out, demo review 2026-11-23', () => {
  let nowMs = 10_000;
  const realNow = performance.now;
  performance.now = () => nowMs;
  const byId = new Map();
  class El {
    constructor() {
      this.children = [];
      this.parentNode = null;
      this.classList = { values: new Set(), add: (...v) => v.forEach((x) => this.classList.values.add(x)), remove: (...v) => v.forEach((x) => this.classList.values.delete(x)), contains: (x) => this.classList.values.has(x) };
      this.attributes = new Map();
      this.style = {};
      this.textContent = '';
      this._className = '';
    }
    get className() { return this._className; }
    set className(v) { this._className = String(v); }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
    append(...nodes) { nodes.forEach((n) => this.appendChild(n)); }
    prepend(child) { child.parentNode = this; this.children.unshift(child); return child; }
    removeChild(child) { this.children = this.children.filter((c) => c !== child); child.parentNode = null; }
    addEventListener() {}
    contains(node) { for (let n = node; n; n = n.parentNode) if (n === this) return true; return false; }
  }
  const toasts = new El();
  toasts.id = 'toasts';
  const live = new El();
  live.id = 'toast-live';
  const hud = new El();
  hud.id = 'hud';
  byId.set('toasts', toasts);
  byId.set('toast-live', live);
  byId.set('hud', hud);
  const body = {
    dataset: {},
    _yields: null,
    getAttribute(name) { return name === 'data-sf-voice-yields' ? this._yields : null; },
    setAttribute(name, value) { if (name === 'data-sf-voice-yields') this._yields = String(value); },
    removeAttribute(name) { if (name === 'data-sf-voice-yields') this._yields = null; },
  };
  const previous = globalThis.document;
  const previousRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
  globalThis.document = {
    getElementById: (id) => byId.get(id) || null,
    createElement: () => new El(),
    body,
    documentElement: { dataset: {} },
    activeElement: null,
  };
  try {
    const ui = createToasts({ bus: createBus() });
    const cards = () => toasts.children.filter((el) => String(el.className).includes('sf-toast')
      && !(el.classList && el.classList.contains('sf-toast--out')));
    ui.push({ text: 'Bay jammed', kind: 'error', ttl: 2 });
    assert.equal(cards().length, 1);
    nowMs += 500;
    body.setAttribute('data-sf-voice-yields', 'feed speaker');
    ui.tick();
    nowMs += 3_000;
    ui.tick();
    assert.equal(cards().length, 1, 'three hidden seconds do not expire a two-second receipt');
    body.removeAttribute('data-sf-voice-yields');
    nowMs += 1_000;
    ui.tick();
    assert.equal(cards().length, 1, 'the receipt still has the life it had when the seat took it');
    nowMs += 700;
    ui.tick();
    assert.equal(cards().length, 0, 'it expires once its own remaining life runs out');
    ui.destroy();
  } finally {
    performance.now = realNow;
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
    if (previousRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = previousRaf;
  }
});

test('tracker key caps are real keys, not progress or prose, demo review 2026-11-23', () => {
  assert.equal(splitTrackerActionKey('Install a drill inside a rock (1/3)'), null);
  assert.equal(splitTrackerActionKey('Install a drill (Field Build)'), null);
  assert.deepEqual(splitTrackerActionKey('Dock (E)'), { text: 'Dock', key: 'E' });
  assert.deepEqual(splitTrackerActionKey('Range (F4)'), { text: 'Range', key: 'F4' });
  assert.deepEqual(splitTrackerActionKey('Open the bay (Space)'), { text: 'Open the bay', key: 'Space' });
  assert.deepEqual(splitTrackerActionKey('Fire (LMB)'), { text: 'Fire', key: 'LMB' });
  assert.deepEqual(splitTrackerActionKey('Hold (F12)'), { text: 'Hold', key: 'F12' });
});

test('the yield sheet never hides a lamp, demo review 2026-11-23', () => {
  const css = readFileSync(new URL('../styles/hud.css', import.meta.url), 'utf8');
  assert.match(css, /sf-alert--danger:not\(\.sf-alert--lamp\)/);
  assert.match(css, /sf-alert--dock:not\(\.sf-alert--lamp\)/);
  assert.match(css, /:not\(\.sf-alert--lamp\)/);
  const hud = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  // The whole tickHidden body. 655c37f331a grew the function past the old fixed 700-character
  // window (the glance-chrome release sits above the yield reset), so read to its sibling.
  const lines = hud.split(/\r?\n/);
  const hiddenFrom = lines.findIndex((line) => line.includes('function tickHidden'));
  const hiddenTo = lines.findIndex((line, index) => index > hiddenFrom && /^  function /.test(line));
  assert.ok(hiddenFrom >= 0 && hiddenTo > hiddenFrom, 'tickHidden is a bounded function in src/ui/hud.js');
  const hidden = lines.slice(hiddenFrom, hiddenTo).join('\n');
  assert.match(hidden, /lastVoiceYields = ''/);
  assert.match(hidden, /removeAttribute\('data-sf-voice-yields'\)/);
});

function haloDocument() {
  const fakeElement = (tag) => {
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      className: '',
      attributes: {},
      style: {},
      children: [],
      textContent: '',
      innerHTML: '',
      parentNode: null,
      setAttribute(k, v) { this.attributes[k] = String(v); },
      removeAttribute(k) { delete this.attributes[k]; },
      getAttribute(k) { return this.attributes[k]; },
      appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
        child.parentNode = null;
      },
    };
    return el;
  };
  return { document: { createElement: fakeElement } };
}

test('a pack tag is written once as Wasp ×N, demo review 2026-11-23', () => {
  const mock = haloDocument();
  const previous = globalThis.document;
  globalThis.document = mock.document;
  try {
    const root = mock.document.createElement('div');
    const halo = createThreatHalo(root);
    const player = { id: 'player', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
    const wasp = (id, x) => ({
      id, type: 'ship', team: 1, alive: true, role: 'wasp',
      pos: { x, z: 0 }, vel: { x: 0, z: 0 },
      data: { encounter: true, weapons: ['wpn_pulse'], enemyTypeId: 'wasp_swarmer' },
    });
    const a = wasp('a', 900);
    const b = wasp('b', 940);
    const entities = new Map([[player.id, player], [a.id, a], [b.id, b]]);
    const state = {
      tick: 10, simTime: 10 / 60, playerId: player.id, entities,
      entityList: [player, a, b],
    };
    const offRight = (world, out) => {
      out.x = 2000;
      out.y = 360;
      out.onScreen = false;
      return out;
    };
    // The halo now publishes plain records the marker canvas paints. A pack is one tag carrying
    // the count beside both arrows.
    const tags = () => halo.records.hostiles
      .filter((rec) => rec.show && rec.tagShow)
      .map((rec) => rec.tagKind);
    halo.update(player, state, offRight);
    assert.deepEqual(tags(), ['Wasp ×2'], `one pack count, got ${JSON.stringify(tags())}`);
    halo.update(player, state, offRight);
    assert.deepEqual(tags(), ['Wasp ×2'],
      `the second pass writes no duplicate tag, got ${JSON.stringify(tags())}`);
    assert.equal(halo.records.hostiles.filter((rec) => rec.show).length, 2,
      'both wasp arrows stay on the edge under the one pack tag');
    assert.equal(halo.records.visible, true, 'the halo reports its visible records');
    state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
    b.data.enemyTypeId = 'reaver_pirate';
    halo.update(player, state, offRight, null, true);
    assert.deepEqual(tags(), ['×2']);
    assert.equal(halo.records.hostiles.filter(r => r.show).length, 1);
    halo.destroy();
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test('touch lessons use the Rope control and preserve mission annotations', () => {
  assert.equal(touchTrackerLine('Rope the loose rock. [F]'), 'Rope the loose rock.');
  assert.equal(touchTrackerLine('Swing it at the rock. [RMB / G] again'), 'Swing it at the rock. Rope again');
  assert.equal(touchTrackerLine('Rope the cargo [optional]'), 'Rope the cargo [optional]');
  assert.equal(touchTrackerLine('Take cargo [F]'), 'Take cargo [F]');
});
