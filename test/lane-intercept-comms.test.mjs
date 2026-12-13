// L2-13 evidence (boot .devshots/l2-13-route3, frames t0786-t0831): a hostile lane intercept after
// the first fight left the ship dead in space at 0 m/s with the gate 58 km out. Two presentation
// failures compounded: the route autopilot let go in silence when shields absorbed the hit (the
// only toast lived on the hull-damage path), and the Black Flag vessel-link card opened itself over
// the fight. These tests pin the fixes.

import test from 'node:test';
import assert from 'node:assert/strict';

import { routeFollower, ROUTE_EXECUTOR_STATUS } from '../src/systems/routeFollower.js';
import { buildAtlasIndex } from '../src/core/atlasIndex.js';
import { createBlackFlagPrompt } from '../src/ui/blackFlag.js';
import { freshShipjack, queryShipjack } from '../src/shipjack/model.js';
import { resolveHudAttention } from '../src/ui/hudAttention.js';

const ATLAS = buildAtlasIndex();

function makeBus() {
  const handlers = new Map();
  const events = [];
  return {
    events,
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
    },
    emit(name, payload) {
      events.push({ name, payload });
      for (const fn of handlers.get(name) || []) fn(payload);
    },
    of(name) { return events.filter((e) => e.name === name); },
  };
}

function engagedExecutorHarness() {
  const player = { id: 'player', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 8 };
  const state = {
    playerId: 'player',
    entities: new Map([['player', player]]),
    nav: {
      route: null,
      autoTravel: true,
      waypoint: null,
      autopilot: { active: true, target: { x: 100, z: 0 }, targetEntityId: null, label: '', arrivalRadius: 36, status: 'enroute' },
      executor: {
        engaged: true,
        status: 'enroute',
        legs: [{ from: 'sector_helios_prime', to: 'sector_ceres_belt', target: { x: 100, z: 0 } }],
        legIndex: 0,
      },
    },
    world: { currentSectorId: 'sector_helios_prime' },
  };
  const bus = makeBus();
  const sys = Object.create(routeFollower);
  sys.init({ state, bus, atlas: ATLAS });
  return { state, bus, sys };
}

test('a shield-absorbed hit interrupts the route WITH a player-facing notice', () => {
  const h = engagedExecutorHarness();
  h.bus.emit('combat:hit', { targetId: 'player', hullDamage: 0, shieldDamage: 12 });
  assert.equal(h.state.nav.executor.engaged, false);
  assert.equal(h.state.nav.executor.interruptReason, 'combat');
  const toasts = h.bus.of('toast').map((e) => e.payload?.text || '');
  assert.ok(toasts.some((t) => /route let go/i.test(t)), `expected a route-let-go toast, got: ${JSON.stringify(toasts)}`);
});

test('a second hit after the interrupt does not spam the notice', () => {
  const h = engagedExecutorHarness();
  h.bus.emit('combat:hit', { targetId: 'player', hullDamage: 0 });
  h.bus.emit('combat:hit', { targetId: 'player', hullDamage: 0 });
  const toasts = h.bus.of('toast').filter((e) => /route let go/i.test(e.payload?.text || ''));
  assert.equal(toasts.length, 1);
});

test('hits on other entities never interrupt and never notify', () => {
  const h = engagedExecutorHarness();
  h.bus.emit('combat:hit', { targetId: 'somebody-else', hullDamage: 0 });
  assert.equal(h.state.nav.executor.engaged, true);
  assert.equal(h.bus.of('toast').length, 0);
});

// ── the vessel-link card in a fight ──────────────────────────────────────────────────────────────

function linkFixture({ hostile = false } = {}) {
  const callbacks = new Map();
  const bus = {
    on(event, fn) { if (!callbacks.has(event)) callbacks.set(event, new Set()); callbacks.get(event).add(fn); return () => callbacks.get(event)?.delete(fn); },
    emit(event, payload) { for (const fn of callbacks.get(event) || []) fn(payload); },
  };
  const player = { id: 1, alive: true, type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: { defId: 'ship_kestrel' } };
  const target = {
    id: 2, alive: true, type: 'ship', pos: { x: 80, z: 0 }, vel: { x: 4, z: 0 }, angVel: 0.2, shield: 0,
    team: hostile ? 5 : 0,
    data: {
      defId: 'ship_mule', name: 'Empty Seat', vesselId: 'vessel:test:1', shipjackGeneration: 'gen:1', shipjackUncrewed: true,
      ...(hostile ? { encounter: 'lane_intercept' } : {}),
    },
  };
  const state = {
    mode: 'flight', simTime: 10, playerId: 1, run: { kind: 'adventure' },
    player: { targetId: 2, activeShipIndex: 0, ownedShips: [], shipjack: freshShipjack() },
    ui: { docked: false }, entities: new Map([[1, player], [2, target]]),
    onboarding: { active: true, beatDoneAt: { dock: 1, raider: 1 } },
  };
  state.player.shipjack.vesselsById['vessel:test:1'] = { vesselId: 'vessel:test:1', defId: 'ship_mule', name: 'Empty Seat', revision: 2, generation: 'gen:1', custodian: 'captain', title: 'disputed', location: { kind: 'field', sectorId: 'sector_helios_prime', pos: { x: 80, z: 0 } }, condition: { hull: .68 }, signature: {}, history: [{ text: 'Crew evacuated safely.' }] };
  const offers = new Map();
  const deck = { offerDecision(spec) { offers.set(spec.id, spec); return true; }, updateDecision(id, spec) { if (!offers.has(id)) return false; offers.set(id, spec); return true; }, resolveDecision(id) { return offers.delete(id); } };
  return { state, bus, offers, deck };
}

test('the vessel-link card never opens itself over a hostile fight', () => {
  const f = linkFixture({ hostile: true });
  assert.equal(resolveHudAttention(f.state), 'fight', 'fixture must read as a fight');
  createBlackFlagPrompt({ state: f.state, bus: f.bus }, { deck: () => f.deck });
  for (let i = 0; i < 40; i++) {
    // frame() polls every 8th call
  }
  // drive the poll directly: the prompt object's frame is closure-bound, so emulate via scan-free polling
  // by calling the returned object's frame method.
  const prompt = createBlackFlagPrompt({ state: f.state, bus: f.bus }, { deck: () => f.deck });
  for (let i = 0; i < 32; i++) prompt.frame();
  assert.equal(f.offers.has('black-flag:acquisition'), false, 'the link card must stay down in a fight');
});

test('the vessel-link card still opens itself in calm space', () => {
  const f = linkFixture({ hostile: false });
  assert.notEqual(resolveHudAttention(f.state), 'fight');
  const prompt = createBlackFlagPrompt({ state: f.state, bus: f.bus }, { deck: () => f.deck });
  for (let i = 0; i < 32; i++) prompt.frame();
  assert.equal(f.offers.has('black-flag:acquisition'), true, 'calm space still raises the card');
});

test('the pilot can still raise the link card deliberately during a fight', () => {
  const f = linkFixture({ hostile: true });
  const prompt = createBlackFlagPrompt({ state: f.state, bus: f.bus }, { deck: () => f.deck });
  prompt.open();
  assert.equal(f.offers.has('black-flag:acquisition'), true, 'a deliberate open wins over the fight');
});
