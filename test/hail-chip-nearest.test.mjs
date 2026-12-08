// The HUD HAIL chip and the Hold-Alt radial must agree: with nobody selected, the chip talks
// to the nearest ship that will answer (the first-iron ticket's seam cutter); in a live Swarm
// run a selected rock is a throw being lined up and is never stolen. Run:
//   node --test test/hail-chip-nearest.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createContactHailPrompt } from '../src/ui/contactHailPrompt.js';
import { hailFallbackAvailability } from '../src/ui/hailTarget.js';
import { contactHailAvailability } from '../src/data/contactHail.js';

class El {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.attrs = {};
    this.style = {};
    this.dataset = {};
    this.hidden = false;
    this.nodes = {};
    this.listeners = {};
    const classes = new Set();
    this.classList = {
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
      contains: (name) => classes.has(name),
      toggle: (name, force) => (force ? classes.add(name) : classes.delete(name)),
    };
  }
  set innerHTML(html) {
    this.replaceChildren();
    this.nodes = {};
    const stack = [this];
    for (const token of html.matchAll(/<\/?([\w-]+)\b([^>]*)>/g)) {
      if (token[0].startsWith('</')) { if (stack.length > 1) stack.pop(); continue; }
      const el = new El(token[1]);
      for (const attr of token[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g)) el.setAttribute(attr[1], attr[2] ?? '');
      el.hidden = Object.hasOwn(el.attrs, 'hidden');
      const key = el.attrs['data-k'];
      if (key) { this.nodes[key] = el; el.dataset.k = key; }
      stack.at(-1).appendChild(el);
      if (!/^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(token[1])
        && !token[0].endsWith('/>')) stack.push(el);
    }
  }
  querySelector(selector) {
    const key = /data-k="([^"]+)"/.exec(selector)?.[1];
    for (const child of this.children) {
      if (key && child.dataset.k === key) return child;
      const nested = child.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  appendChild(n) { n.remove(); this.children.push(n); n.parentNode = this; return n; }
  removeChild(n) { const i = this.children.indexOf(n); if (i >= 0) { this.children.splice(i, 1); n.parentNode = null; } return n; }
  replaceChildren(...n) { for (const child of this.children) child.parentNode = null; this.children = []; for (const node of n) this.appendChild(node); }
  getBoundingClientRect() { return { left: 0, top: 0, right: 80, bottom: 28, width: 80, height: 28 }; }
  addEventListener(n, f) { (this.listeners[n] = this.listeners[n] || []).push(f); }
  removeEventListener(n, f) { this.listeners[n] = (this.listeners[n] || []).filter((fn) => fn !== f); }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) { return this === n || this.children.some((child) => child.contains(n)); }
  focus() { globalThis.document.activeElement = this; }
}

function entity(id, overrides = {}) {
  const base = {
    id,
    type: 'ship',
    alive: true,
    team: 2,
    pos: { x: 60, z: 0 },
    vel: { x: 0, z: 0 },
    data: {},
  };
  return {
    ...base,
    ...overrides,
    pos: { ...base.pos, ...(overrides.pos || {}) },
    data: { ...base.data, ...(overrides.data || {}) },
  };
}

function seamCutter(id = 'cutter') {
  return entity(id, {
    data: {
      trafficRole: 'miner',
      callsign: 'SEAM CUTTER',
      jobId: 'job:first-iron-worker',
      activityActorSlotId: 'helios_seam_miner',
      ai: { passive: true },
    },
  });
}

function flightState({ selection = null, run = null } = {}) {
  const player = entity('player', { team: 1, pos: { x: 0, z: 0 } });
  const cutter = seamCutter();
  const rock = entity('rock', { type: 'asteroid', team: 0, pos: { x: 24, z: 0 }, data: { typeId: 'ast_common_rock' } });
  const entities = new Map([[player.id, player], [cutter.id, cutter], [rock.id, rock]]);
  return {
    mode: 'flight',
    simTime: 10,
    tick: 600,
    playerId: player.id,
    player: {
      team: 1,
      targetId: selection === 'rock' ? rock.id : selection === 'cutter' ? cutter.id : null,
      credit: 0,
      activeShipIndex: 0,
      ownedShips: [{ defId: 'ship_kestrel', fittings: [null, null, null, null, null, null] }],
      cargo: { items: {} },
    },
    run,
    entities,
    entityList: [...entities.values()],
    input: { actions: {} },
    ui: { docked: false },
    world: { currentSectorId: 'sector_helios_prime', scanPings: {} },
    factions: {},
    traffic: { freighters: [] },
    pirateParley: { squads: {} },
  };
}

function busHarness() {
  const handlers = new Map();
  const events = [];
  return {
    events,
    on(name, fn) { handlers.set(name, fn); return () => handlers.delete(name); },
    off(name) { handlers.delete(name); },
    emit(name, payload) { events.push({ name, payload }); handlers.get(name)?.(payload); },
  };
}

function mount(options) {
  const previous = globalThis.document;
  const head = new El('head');
  const root = new El('div');
  root.id = 'ui-root';
  globalThis.document = {
    head,
    body: new El('body'),
    activeElement: null,
    createElement: (tag) => new El(tag),
    getElementById: (id) => (id === 'ui-root' ? root : head.children.find((el) => el.id === id) || null),
    querySelector: () => null,
    addEventListener() {},
    removeEventListener() {},
  };
  const state = flightState(options);
  const bus = busHarness();
  const prompt = createContactHailPrompt({ state, bus });
  return {
    state,
    bus,
    prompt,
    chip: prompt.el.nodes.hail,
    restore() { prompt.destroy(); globalThis.document = previous; },
  };
}

test('with nothing selected the chip shows the nearest answering cutter and taps through it', () => {
  const f = mount();
  try {
    const cutter = f.state.entities.get('cutter');
    const fallback = hailFallbackAvailability(f.state);
    assert.equal(fallback?.enabled, true);
    assert.equal(fallback.targetId, cutter.id);

    assert.equal(f.prompt.isActive, true, 'the chip keeps a bounded nearest-contact watch in flight');
    f.prompt.tick();
    assert.equal(f.prompt.el.hidden, false, 'the chip is on screen beside the tracker');
    assert.equal(f.chip.disabled, false);
    assert.match(f.chip.getAttribute('aria-label'), /HAIL SEAM CUTTER/);

    let selectionAtRequest = null;
    f.bus.on('contactHail:request', () => { selectionAtRequest = f.state.player.targetId; });
    assert.equal(f.prompt.request('pointer'), true);
    const request = f.bus.events.find((row) => row.name === 'contactHail:request');
    assert.ok(request, 'a tap asks the scanner for the cutter');
    assert.equal(request.payload.targetId, cutter.id);
    assert.equal(selectionAtRequest, cutter.id, 'the selection lands before the request');
  } finally { f.restore(); }
});

test('a selected rock in a live Swarm run keeps its throw: the chip stays off', () => {
  const f = mount({ selection: 'rock', run: { kind: 'survival', phase: 'active' } });
  try {
    f.bus.emit('contactHail:availability', contactHailAvailability(f.state));
    assert.equal(hailFallbackAvailability(f.state), null);
    f.prompt.tick();
    assert.equal(f.chip.disabled, true);
    assert.equal(f.prompt.el.hidden, true);
    assert.equal(f.state.player.targetId, 'rock', 'the arena selection is never stolen');
  } finally { f.restore(); }
});

test('in a live Swarm round with nothing selected the chip does not watch for the nearest contact', () => {
  const f = mount({ run: { kind: 'survival', phase: 'active' } });
  try {
    f.bus.emit('contactHail:availability', contactHailAvailability(f.state));
    assert.equal(f.prompt.isActive, false, 'no quarter-second offer scan over a Swarm crowd');
    f.prompt.tick();
    assert.equal(f.chip.disabled, true);
    assert.equal(f.prompt.el.hidden, true, 'the chip never lights beside the nearest raider mid-round');
  } finally { f.restore(); }
});

test('outside Swarm a selected rock does not turn the chip dead beside an answering ship', () => {
  const f = mount({ selection: 'rock' });
  try {
    f.bus.emit('contactHail:availability', contactHailAvailability(f.state));
    f.prompt.tick();
    assert.equal(f.chip.disabled, false);
    assert.match(f.chip.getAttribute('aria-label'), /HAIL SEAM CUTTER/);
    assert.equal(f.state.player.targetId, 'rock', 'showing the fallback does not move the bracket until the tap');
  } finally { f.restore(); }
});

test('a selected answering ship keeps working exactly as today', () => {
  const f = mount({ selection: 'cutter' });
  try {
    f.bus.emit('contactHail:availability', contactHailAvailability(f.state));
    assert.equal(hailFallbackAvailability(f.state), null, 'no fallback is needed for a chosen contact');
    assert.equal(f.prompt.isActive, true, 'a published availability keeps the tick running, so the ticket flag refreshes with the panel closed');
    f.prompt.tick();
    assert.equal(f.chip.disabled, false);
    assert.match(f.chip.getAttribute('aria-label'), /HAIL SEAM CUTTER/);

    assert.equal(f.prompt.request('pointer'), true);
    const request = f.bus.events.find((row) => row.name === 'contactHail:request');
    assert.equal(request.payload.targetId, 'cutter');
    assert.equal(f.state.player.targetId, 'cutter');
  } finally { f.restore(); }
});

// A chip that is "shown" but sits in a display:none ancestor has no rect and cannot be tapped. The
// top-right utility row is hidden below 1100x580 (visorHudSkin.js), so HUD adoption must keep the
// HAIL chip on the comms tape at those sizes. A cloud playtest window hit exactly this.
test('the HAIL chip is never adopted into the utility row when that row is not painted', async () => {
  const { visorUtilityRowShown } = await import('../src/ui/hud.js');
  const doc = (mobile) => ({ documentElement: { getAttribute: () => (mobile ? '1' : null) } });
  assert.equal(visorUtilityRowShown(doc(false), { innerWidth: 1920, innerHeight: 1080 }), true);
  assert.equal(visorUtilityRowShown(doc(false), { innerWidth: 1100, innerHeight: 580 }), true);
  assert.equal(visorUtilityRowShown(doc(false), { innerWidth: 1024, innerHeight: 768 }), false, 'narrow window: row is display:none');
  assert.equal(visorUtilityRowShown(doc(false), { innerWidth: 1600, innerHeight: 560 }), false, 'short window: row is display:none');
  assert.equal(visorUtilityRowShown(doc(true), { innerWidth: 1920, innerHeight: 1080 }), false, 'mobile flight uses the tape');
});

test('the ticket flag follows a published first-iron availability with the cutter selected and the panel closed', () => {
  const f = mount({ selection: 'cutter' });
  try {
    f.bus.emit('contactHail:availability', { ...contactHailAvailability(f.state), firstIron: true });
    assert.equal(f.prompt.isActive, true, 'the prompt keeps ticking while the scanner has published availability');
    f.prompt.tick();
    assert.equal(f.prompt.el.getAttribute('data-ticket'), '1', 'the chip carries the ticket flag so the fight hide rule leaves it painted');
    f.bus.emit('contactHail:availability', { ...contactHailAvailability(f.state), firstIron: false });
    f.prompt.tick();
    assert.equal(f.prompt.el.getAttribute('data-ticket'), null, 'and drops it when the ticket no longer names this contact');
  } finally { f.restore(); }
});
