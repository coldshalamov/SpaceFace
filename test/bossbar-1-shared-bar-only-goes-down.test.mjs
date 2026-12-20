// BOSSBAR-1 — a shared boss bar's maximum is fixed when the boss arrives.
//
// The Corsair Wing (five raider aces) shares one bar. Killing a damaged wing member used
// to drop its hull from both the current total and the maximum, so the bar jumped UP and
// the boss looked healed. These tests drive the real swarmJuice update and the real live
// Swarm HUD (survivalHud + swarmJuiceHud) on the wing's five bodies.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { runSession } from '../src/systems/runSession.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { resetSwarmChainBridge, survivalHud } from '../src/ui/survivalHud.js';
import { createSwarmRunHud } from '../src/ui/swarmHudLayer.js';
import { swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';

const DT = 1 / 60;
const SEED = 73311;

// ── Shared headless harness (real swarmJuice update on the real run shape) ─────

function bootJuice(wave = 10) {
  const state = createGameState(SEED);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const player = {
    id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship',
    hull: 200, hullMax: 200,
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.simTime = 10;
  const ctx = { state, bus, helpers: {}, timeEffects: createTimeEffects(state) };
  runSession.init(ctx);
  swarmJuice.init(ctx);
  const run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED });
  run.arenaId = 'helios_core';
  run.wave = wave;
  run.phase = 'active';
  state.run = run;
  bus.emit('run:wavePlanned', { wave, plan: {} });
  return { state, bus, emitted };
}

function spawnAce(h, wave, { hull = 200, hullMax = 200, name = 'Corsair Wing' } = {}) {
  const body = {
    id: h.state.nextEntityId++, alive: true, type: 'ship', pos: { x: 40, z: 0 },
    hull, hullMax,
    data: {
      runCohort: SURVIVAL_COHORT_TAG, runWave: wave,
      boss: { kind: 'swarm', wave, name, mode: 'swarm' },
      stuntThreat: { baseScore: 120, credits: 4 },
    },
  };
  h.state.entities.set(body.id, body);
  h.state.entityList.push(body);
  return body;
}

function advanceJuice(h, ticks = 1) {
  for (let i = 0; i < ticks; i++) {
    h.state.simTime += DT;
    h.state.tick = (h.state.tick || 0) + 1;
    swarmJuice.update(DT, h.state);
  }
}

function killAce(h, body, { reap = true } = {}) {
  body.alive = false;
  h.bus.emit('entity:killed', {
    id: body.id, killerId: h.state.playerId, type: 'ship', pos: { x: 40, z: 0 },
    presentation: { cause: 'direct' },
  });
  if (reap) {
    h.state.entities.delete(body.id);
    const i = h.state.entityList.indexOf(body);
    if (i >= 0) h.state.entityList.splice(i, 1);
  }
}

function bossHps(h) {
  return h.emitted.filter((e) => e.event === 'swarm:bossHp').map((e) => e.payload);
}

function assertNeverRises(hps, label) {
  for (let i = 1; i < hps.length; i++) {
    assert.ok(hps[i].frac <= hps[i - 1].frac + 1e-9,
      `${label}: bar rose ${hps[i - 1].frac} -> ${hps[i].frac} at emission ${i}`);
  }
}

test('Corsair Wing (seed 73311): killing each damaged raider never raises the bar; the last death reads 0', () => {
  const h = bootJuice(10);
  const wing = [
    spawnAce(h, 10), spawnAce(h, 10), spawnAce(h, 10), spawnAce(h, 10), spawnAce(h, 10),
  ];
  advanceJuice(h, 20); // collector sweep cadence
  let hps = bossHps(h);
  assert.equal(hps.at(-1).name, 'Corsair Wing');
  assert.equal(hps.at(-1).alive, 5);
  assert.equal(hps.at(-1).total, 5);
  assert.ok(Math.abs(hps.at(-1).frac - 1) < 1e-6, 'full wing, full bar');

  // Damage the wing unevenly, then kill a damaged ace: the old rule jumped 84% -> 87.5%.
  wing[0].hull = 130;
  wing[1].hull = 170;
  wing[3].hull = 140;
  advanceJuice(h);
  hps = bossHps(h);
  assert.ok(Math.abs(hps.at(-1).frac - 0.84) < 1e-6, `pre-kill bar is 84% (${hps.at(-1).frac})`);

  const ordered = [wing[3], wing[0], wing[1], wing[2], wing[4]];
  const expected = [0.70, 0.57, 0.40, 0.20, 0];
  for (let i = 0; i < ordered.length; i++) {
    killAce(h, ordered[i]);
    advanceJuice(h);
    hps = bossHps(h);
    assert.ok(Math.abs(hps.at(-1).frac - expected[i]) < 1e-6,
      `kill ${i + 1}: fixed-maximum fraction is ${expected[i]} (${hps.at(-1).frac})`);
    assert.equal(hps.at(-1).alive, 4 - i);
    assert.equal(hps.at(-1).total, 5, 'the wing census holds its five members');
  }
  assertNeverRises(hps, 'Corsair Wing');
  assert.equal(hps.at(-1).frac, 0, 'the last raider death reads 0');
  assert.equal(h.state.entities.has(ordered.at(-1).id), false, 'the dead hull was reaped');
  assert.equal(h.emitted.filter((e) => e.event === 'swarm:bossDown').length, 1,
    'BOSS DOWN still fires exactly once');
  swarmJuice.destroy();
});

test('every shared-bar boss keeps its arrival maximum, not only the Wing', () => {
  const h = bootJuice(10);
  h.state.run.phase = 'active';
  const bodies = [
    spawnAce(h, 10, { hull: 50, hullMax: 50, name: 'Any Shared Boss' }),
    spawnAce(h, 10, { hull: 100, hullMax: 100, name: 'Any Shared Boss' }),
    spawnAce(h, 10, { hull: 150, hullMax: 150, name: 'Any Shared Boss' }),
  ];
  advanceJuice(h, 20);
  let hps = bossHps(h);
  assert.ok(Math.abs(hps.at(-1).frac - 1) < 1e-6, 'three full hulls, full bar');

  // Kill a full surviving hull: denominator stays 50 + 100 + 150 = 300.
  killAce(h, bodies[0]);
  advanceJuice(h);
  hps = bossHps(h);
  assert.ok(Math.abs(hps.at(-1).frac - (250 / 300)) < 1e-6,
    `fixed maximum 300 keeps the dead 50 (${hps.at(-1).frac})`);

  // Damage a remaining hull: 40 + 150 = 190 of 300.
  bodies[1].hull = 40;
  advanceJuice(h);
  hps = bossHps(h);
  assert.ok(Math.abs(hps.at(-1).frac - (190 / 300)) < 1e-6,
    `current total 190 of the arrival maximum 300 (${hps.at(-1).frac})`);

  killAce(h, bodies[1]);
  killAce(h, bodies[2]);
  advanceJuice(h);
  hps = bossHps(h);
  assertNeverRises(hps, 'mixed-hull shared bar');
  assert.equal(hps.at(-1).frac, 0);
  assert.equal(hps.at(-1).alive, 0);
  assert.equal(hps.at(-1).total, 3);
  swarmJuice.destroy();
});

// ── The live layered Swarm HUD sees the same fixed-maximum census ─────────────

class FakeEl {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.isConnected = true;
    this.className = '';
    this.id = '';
    this.hidden = false;
    this.dataset = {};
    this.attrs = {};
    this._text = '';
    this._html = '';
    this._classes = new Set();
    this.style = { transform: '', width: '', display: '' };
    this.classList = {
      add: (...names) => { for (const n of names) this._classes.add(n); },
      remove: (...names) => { for (const n of names) this._classes.delete(n); },
      toggle: (n, force) => {
        const on = force === undefined ? !this._classes.has(n) : !!force;
        if (on) this._classes.add(n); else this._classes.delete(n);
        return on;
      },
      contains: (n) => this._classes.has(n),
    };
  }
  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v); }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); }
  appendChild(c) { c.parentNode = this; c.isConnected = true; this.children.push(c); return c; }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i >= 0) this.children.splice(i, 1);
    c.parentNode = null;
    c.isConnected = false;
    return c;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
}

// The one run plate uiRoot.frame draws.
let plate = null;

function withFakeDoc(fn) {
  const prev = globalThis.document;
  const html = new FakeEl('html');
  const head = new FakeEl('head');
  const body = new FakeEl('body');
  const hud = new FakeEl('div');
  hud.id = 'hud';
  body.appendChild(hud);
  globalThis.document = {
    documentElement: html,
    head,
    body,
    createElement: (t) => new FakeEl(t),
    getElementById: (id) => (id === 'hud' ? hud : head.children.find((c) => c.id === id) || null),
    querySelector: () => null,
  };
  try { return fn(); }
  finally {
    plate?.destroy();
    plate = null;
    survivalHud.destroy();
    swarmJuiceHud.destroy();
    resetSwarmChainBridge();
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
}

function liveHarness() {
  const state = createGameState(SEED);
  state.mode = 'flight';
  state.simTime = 10;
  state.ui = {};
  state.entities = new Map();
  state.entityList = [];
  const run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED });
  run.arenaId = 'helios_core';
  run.phase = 'active';
  run.wave = 10;
  run.threatBudget = 16;
  run.spawnedThreat = 16;
  run.resolvedThreat = 4;
  run.pilot = { nodes: [], points: {}, banked: 0, offer: null };
  state.run = run;
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship', hull: 200, hullMax: 200 };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  const ctx = { state, bus, helpers: {}, timeEffects: createTimeEffects(state) };
  runSession.init(ctx);
  swarmJuice.init(ctx);
  survivalHud.init({ state, bus });
  swarmJuiceHud.init({ state, bus, helpers: {} });
  plate = createSwarmRunHud({ bus, readView: (st) => survivalHud.swarmRunView(st) });
  bus.emit('run:wavePlanned', { wave: 10, plan: {} });
  return { state, bus, emitted };
}

function frame(h) {
  // Real main-lane order: survivalHud, then swarmJuiceHud, then the UI route draws the plate.
  h.state.simTime += DT;
  h.state.tick = (h.state.tick || 0) + 1;
  swarmJuice.update(DT, h.state);
  survivalHud.update(DT, h.state);
  swarmJuiceHud.update(DT, h.state);
  plate.update(h.state);
}

function platePct() {
  const pct = survivalHud._swarmView.bossPctText || '';
  const m = pct.match(/(\d+(?:\.\d+)?)%/);
  return m ? Number(m[1]) : null;
}

test('the live Swarm boss plate reads the fixed-maximum census and never ticks up on a kill', () => {
  withFakeDoc(() => {
    const h = liveHarness();
    const wing = [
      spawnAce(h, 10), spawnAce(h, 10), spawnAce(h, 10), spawnAce(h, 10), spawnAce(h, 10),
    ];
    for (let i = 0; i < 20; i++) frame(h);
    const dom = plate.dom;
    assert.equal(survivalHud._swarmView.bossVisible, true, 'the boss plate is up');
    assert.equal(dom.bossPct.textContent, '5/5 · 100%');

    wing[0].hull = 130;
    wing[1].hull = 170;
    wing[3].hull = 140;
    frame(h);
    assert.equal(dom.bossPct.textContent, '5/5 · 84%', 'damage reads on the live plate');
    const seen = [platePct()];

    // Kill the damaged raider: the old plate jumped 84% -> 88% (hull over the four living).
    killAce(h, wing[3]);
    frame(h);
    assert.equal(dom.bossPct.textContent, '4/5 · 70%', 'the killed raider counts 0 against the fixed 1000');
    seen.push(platePct());

    // Continue through the wing in order; the plate only ever drops.
    const order = [wing[0], wing[1], wing[2], wing[4]];
    for (const body of order) {
      killAce(h, body);
      frame(h);
      const pct = platePct();
      if (pct != null) seen.push(pct);
    }
    for (let i = 1; i < seen.length; i++) {
      assert.ok(seen[i] <= seen[i - 1], `live plate rose ${seen[i - 1]}% -> ${seen[i]}%`);
    }
    assert.equal(dom.boss.hidden, true, 'the bar leaves with BOSS DOWN on the last raider');
    const hps = h.emitted.filter((e) => e.event === 'swarm:bossHp').map((e) => e.payload);
    assertNeverRises(hps, 'live plate feed');
    assert.equal(hps.at(-1).frac, 0, 'the last raider death reads 0');
    assert.equal(h.emitted.filter((e) => e.event === 'swarm:bossDown').length, 1);
    swarmJuice.destroy();
  });
});
