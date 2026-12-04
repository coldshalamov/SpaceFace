// Workstream B: combat feel & responsiveness tuning pack.
//   T15 — input edge-verb buffering (createInputEdgeBuffer)
//   T12 — floating-text pool priority under load (selectFloatingTextSlot)
//   T6  — dock/gate prompt exit hysteresis (resolveDockRange options)
//   T11 — progression milestone receipts (progressionReceiptFor / bindProgressionReceipts)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createInputEdgeBuffer,
  INPUT_EDGE_BUFFER_WINDOW_S,
} from '../src/systems/inputEdgeBuffer.js';
import { selectFloatingTextSlot } from '../src/ui/floatingText.js';
import { resolveDockRange, DOCK_PROMPT_EXIT_HYSTERESIS } from '../src/core/dockRange.js';
import {
  factionStandingTier,
  progressionReceiptFor,
  bindProgressionReceipts,
  PROGRESSION_EQUIP_DEDUPE_WINDOW_S,
} from '../src/ui/progressionReceipts.js';

// ── T15: input edge-verb buffering ──────────────────────────────────────────

test('edge buffer: a press inside the window drains exactly once', () => {
  const buf = createInputEdgeBuffer();
  assert.equal(buf.record('bomb', 10.0), true);
  assert.equal(buf.size(), 1);
  const due = buf.consumeDue(10.0 + INPUT_EDGE_BUFFER_WINDOW_S - 0.001);
  assert.deepEqual(due.map((d) => d.action), ['bomb']);
  // consumed — a second drain never double-fires the same press
  assert.equal(buf.consumeDue(10.05).length, 0);
  assert.equal(buf.size(), 0);
});

test('edge buffer: presses older than the window expire silently', () => {
  const buf = createInputEdgeBuffer();
  buf.record('pull', 10.0);
  assert.equal(buf.consumeDue(10.0 + INPUT_EDGE_BUFFER_WINDOW_S + 0.001).length, 0);
  assert.equal(buf.size(), 0);
});

test('edge buffer: a backwards clock purges rather than replaying stale presses', () => {
  const buf = createInputEdgeBuffer();
  buf.record('shove', 10.0);
  assert.equal(buf.consumeDue(9.5).length, 0);
});

test('edge buffer: a second press of the same verb is a second use, not a replacement', () => {
  const buf = createInputEdgeBuffer();
  buf.record('cruise', 10.0);
  buf.record('cruise', 10.01);
  assert.equal(buf.size(), 2);
  const due = buf.consumeDue(10.1);
  assert.deepEqual(due.map((d) => d.action), ['cruise', 'cruise']);
});

test('edge buffer: presses drain in physical order across interleaved verbs', () => {
  const buf = createInputEdgeBuffer();
  buf.record('bomb', 10.0);
  buf.record('pull', 10.01);
  buf.record('bomb', 10.02);
  const due = buf.consumeDue(10.03);
  assert.deepEqual(due.map((d) => d.action), ['bomb', 'pull', 'bomb']);
});

test('edge buffer: non-buffered actions and non-finite clocks are rejected', () => {
  const buf = createInputEdgeBuffer();
  assert.equal(buf.record('fireGuns', 10.0), false);
  assert.equal(buf.record('bomb', NaN), false);
  assert.equal(buf.size(), 0);
});

test('edge buffer: verbs already firing this tick are consumed, not replayed', () => {
  const buf = createInputEdgeBuffer();
  buf.record('tether', 10.0);
  buf.record('bomb', 10.0);
  const due = buf.consumeDue(10.05, new Set(['tether']));
  assert.deepEqual(due.map((d) => d.action), ['bomb']);
  assert.equal(buf.size(), 0);
});

test('edge buffer: clear() empties every outstanding press', () => {
  const buf = createInputEdgeBuffer();
  buf.record('bomb', 10.0);
  buf.record('cruise', 10.0);
  buf.clear();
  assert.equal(buf.size(), 0);
  assert.equal(buf.consumeDue(10.01).length, 0);
});

test('edge buffer: oldest press is evicted beyond maxQueued, newest survives', () => {
  const buf = createInputEdgeBuffer({ maxQueued: 2 });
  buf.record('bomb', 10.0);
  buf.record('pull', 10.01);
  buf.record('pin', 10.02);
  assert.equal(buf.size(), 2);
  const actions = buf.consumeDue(10.03).map((d) => d.action);
  assert.deepEqual(actions.sort(), ['pin', 'pull']);
});

// ── T12: floating-text pool priority ────────────────────────────────────────

function node(over = {}) {
  return { alive: true, age: 0.2, life: 0.95, priority: 1, playerRelevant: false, offScreen: false, ...over };
}

test('pool slot: a dead slot is always preferred, round-robin from head', () => {
  const nodes = [node(), node({ alive: false }), node({ alive: false })];
  const pick = selectFloatingTextSlot(nodes, { head: 0, priority: 1, playerRelevant: false });
  assert.equal(pick.index, 1);
  assert.equal(pick.stolen, false);
});

test('pool slot: oldest off-screen word gives way before anything on screen', () => {
  const nodes = [
    node({ age: 0.1 }),
    node({ age: 0.6, offScreen: true }),
    node({ age: 0.8, offScreen: true }),
  ];
  const pick = selectFloatingTextSlot(nodes, { head: 0, priority: 1, playerRelevant: true });
  assert.equal(pick.index, 2); // oldest off-screen
  assert.equal(pick.stolen, true);
});

test('pool slot: lower-priority work gives way to a higher-priority incoming word', () => {
  const nodes = [node({ priority: 3, age: 0.5 }), node({ priority: 1, age: 0.4 })];
  const pick = selectFloatingTextSlot(nodes, { head: 0, priority: 2, playerRelevant: false });
  assert.equal(pick.index, 1);
});

test('pool slot: non-player work gives way to a player-relevant incoming word', () => {
  const nodes = [node({ playerRelevant: true, age: 0.3 }), node({ playerRelevant: false, age: 0.2 })];
  const pick = selectFloatingTextSlot(nodes, { head: 0, priority: 1, playerRelevant: true });
  assert.equal(pick.index, 1);
});

test('pool slot: background noise is dropped rather than evicting fresh player numbers', () => {
  const fresh = () => node({ playerRelevant: true, age: 0.1, life: 0.95 });
  const nodes = [fresh(), fresh(), fresh()];
  const pick = selectFloatingTextSlot(nodes, { head: 0, priority: 1, playerRelevant: false });
  assert.equal(pick.index, -1);
  assert.equal(pick.stolen, false);
});

test('pool slot: a player-relevant word always finds a home — oldest slot if needed', () => {
  const nodes = [
    node({ playerRelevant: true, age: 0.1 }),
    node({ playerRelevant: true, age: 0.7 }),
  ];
  const pick = selectFloatingTextSlot(nodes, { head: 0, priority: 1, playerRelevant: true });
  assert.equal(pick.index, 1);
  assert.equal(pick.stolen, true);
});

test('pool slot: stale player numbers are fair game for background noise', () => {
  const nodes = [node({ playerRelevant: true, age: 0.9, life: 0.95 })];
  const pick = selectFloatingTextSlot(nodes, { head: 0, priority: 1, playerRelevant: false });
  assert.equal(pick.index, 0); // aged past 65% of life — no longer protected
});

// ── T6: dock/gate prompt hysteresis ─────────────────────────────────────────

function dockState(playerDist, { gate = false } = {}) {
  const player = {
    alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10,
  };
  const station = {
    alive: true, type: 'station', pos: { x: playerDist, z: 0 }, radius: 80,
    data: gate ? { isGate: true, stationId: 'gate-1' } : { stationId: 'st-1' },
  };
  const entities = new Map([['player', player], ['station', station]]);
  return {
    playerId: 'player',
    entities: { get: (id) => entities.get(id) },
    entityIndex: { stations: [station] },
    entityList: [station],
  };
}
// standard station: range = (80 + 10) * 1.5 = 135; hysteresis exit = 155.25

test('dock range: entry band is unchanged — inside 1.0x is in range', () => {
  const out = resolveDockRange(dockState(130));
  assert.equal(out.stationId, 'st-1');
});

test('dock range: outside the entry band without options stays out — backward compatible', () => {
  const at140 = resolveDockRange(dockState(140));
  assert.equal(at140.stationId, null);
  const withNullOptions = resolveDockRange(dockState(140), {}, null);
  assert.equal(withNullOptions.stationId, null);
});

test('dock range: the held station stays live inside the hysteresis band', () => {
  const out = resolveDockRange(dockState(140), {}, { prevStationId: 'st-1' });
  assert.equal(out.stationId, 'st-1');
});

test('dock range: past the hysteresis band the prompt exits cleanly', () => {
  const exitBand = 135 * DOCK_PROMPT_EXIT_HYSTERESIS;
  const out = resolveDockRange(dockState(exitBand + 1), {}, { prevStationId: 'st-1' });
  assert.equal(out.stationId, null);
});

test('dock range: a different station inside its normal band wins over the widened held one', () => {
  const state = dockState(140); // held station at 140 (widened-only)
  const closer = {
    alive: true, type: 'station', pos: { x: -100, z: 0 }, radius: 80,
    data: { stationId: 'st-2' },
  };
  state.entityIndex.stations.push(closer);
  const out = resolveDockRange(state, {}, { prevStationId: 'st-1' });
  assert.equal(out.stationId, 'st-2'); // closer AND inside its own entry band
});

test('dock range: hysteresis holds the held station against a farther entry-band station', () => {
  const state = dockState(140);
  // A big station's entry band is wider than the small one's: at distance 160 it is inside its
  // OWN normal band ((200+10)*1.5 = 315) yet farther than the held station at 140 — the one case
  // where the "and closer" clause decides, and the held prompt must not strobe over to it.
  const bigFarther = {
    alive: true, type: 'station', pos: { x: -160, z: 0 }, radius: 200,
    data: { stationId: 'st-2' },
  };
  state.entityIndex.stations.push(bigFarther);
  const out = resolveDockRange(state, {}, { prevStationId: 'st-1' });
  assert.equal(out.stationId, 'st-1'); // entry band but NOT closer — the prompt never strobes
});

test('dock range: gate hysteresis widens the exit but never the entry', () => {
  const entry = 135 + 28; // gate band
  const insideExit = resolveDockRange(dockState(entry * 1.10, { gate: true }), {}, { prevGateId: 'gate-1' });
  assert.ok(insideExit.gate, 'held gate stays live inside the widened band');
  const noPrev = resolveDockRange(dockState(entry * 1.10, { gate: true }));
  assert.equal(noPrev.gate, null, 'no hysteresis without a held gate');
  const pastExit = resolveDockRange(dockState(entry * DOCK_PROMPT_EXIT_HYSTERESIS + 2, { gate: true }), {}, { prevGateId: 'gate-1' });
  assert.equal(pastExit.gate, null, 'past the widened band the gate prompt exits');
});

// ── T11: progression milestone receipts ─────────────────────────────────────

import { MODULES } from '../src/data/modules.js';
import { SHIPS } from '../src/data/ships.js';

test('faction tier ladder matches the nine spec bands at their edges', () => {
  assert.equal(factionStandingTier(700), 'Hero');
  assert.equal(factionStandingTier(699), 'Allied');
  assert.equal(factionStandingTier(150), 'Trusted');
  assert.equal(factionStandingTier(0), 'Neutral');
  assert.equal(factionStandingTier(-30), 'Disliked');
  assert.equal(factionStandingTier(-150), 'Hostile');
  assert.equal(factionStandingTier(-1000), 'Sworn Enemy');
});

test('receipt: ship purchase speaks once in plain english', () => {
  const shipId = SHIPS[1] && SHIPS[1].id;
  const spec = progressionReceiptFor('ship:purchased', { defId: shipId, price: 12000 }, null);
  assert.ok(spec && spec.text.length > 0);
  assert.equal(spec.kind, 'success');
  assert.match(spec.text, /^Purchased /);
  // a grant hull is a gift, not a purchase
  const gifted = progressionReceiptFor('ship:purchased', { defId: shipId, price: 0 }, null);
  assert.ok(!/^Purchased /.test(gifted.text));
});

test('receipt: module fit speaks — but not when the purchase toast already covered it', () => {
  const defId = MODULES[0] && MODULES[0].id;
  const spec = progressionReceiptFor('module:equipped', { defId, slotIndex: 0 }, null);
  assert.ok(spec && spec.text.includes('Equipped'));

  const emitted = [];
  const handlers = new Map();
  const bus = {
    on: (name, fn) => { handlers.set(name, fn); return () => handlers.delete(name); },
    emit: (name, payload) => { if (name === 'toast') emitted.push(payload); },
  };
  const state = { simTime: 100 };
  bindProgressionReceipts({ bus, state });
  // Buy & Fit: purchase fires first (it toasts itself inside ships.js), fit echoes inside the window
  handlers.get('module:purchased')({ defId });
  handlers.get('module:equipped')({ defId, slotIndex: 0 });
  assert.equal(emitted.length, 0, 'the equip echo inside the dedupe window stays quiet');
  // a fit from inventory long after any purchase DOES speak
  state.simTime = 100 + PROGRESSION_EQUIP_DEDUPE_WINDOW_S + 1;
  handlers.get('module:equipped')({ defId, slotIndex: 0 });
  assert.equal(emitted.length, 1);
});

test('receipt: faction tier crossing speaks; plain rep ticks and rank-announced crossings stay quiet', () => {
  assert.equal(progressionReceiptFor('faction:repChanged',
    { factionId: '0', delta: 5, tierChanged: false }, null), null, 'small rep tick is no milestone');
  assert.equal(progressionReceiptFor('faction:repChanged',
    { factionId: '0', tierChanged: true, rankChanged: true, newTier: 'Trusted' }, null), null,
    'rank crossing is already announced through comms');
  const spec = progressionReceiptFor('faction:repChanged',
    { factionId: '0', tierChanged: true, rankChanged: false, newTier: 'Hostile' }, null);
  assert.ok(spec && spec.text.includes('Hostile'));
});

test('receipts binder: a repeated crossing event for the same tier never speaks twice', () => {
  const emitted = [];
  const handlers = new Map();
  const bus = {
    on: (name, fn) => { handlers.set(name, fn); return () => handlers.delete(name); },
    emit: (name, payload) => { if (name === 'toast') emitted.push(payload); },
  };
  bindProgressionReceipts({ bus, state: { simTime: 1 } });
  const crossing = { factionId: '1', tierChanged: true, rankChanged: false, newTier: 'Hostile' };
  handlers.get('faction:repChanged')(crossing);
  handlers.get('faction:repChanged')(crossing);
  assert.equal(emitted.length, 1);
});

test('receipt: pilot level-up speaks for the swarm door but not the self-toasting adventure door', () => {
  const swarm = progressionReceiptFor('pilot:levelUp', { door: 'swarm', level: 3, banked: 1 }, null);
  assert.ok(swarm && swarm.text.includes('Level 3'));
  assert.equal(progressionReceiptFor('pilot:levelUp',
    { door: 'adventure', level: 3, banked: 1 }, null), null, 'adventure already toasts in runSession');
});

test('receipts binder: destroy() unsubscribes every listener cleanly', () => {
  const handlers = new Map();
  const bus = {
    on: (name, fn) => { handlers.set(name, fn); return () => handlers.delete(name); },
    emit: () => {},
  };
  const handle = bindProgressionReceipts({ bus, state: { simTime: 0 } });
  assert.ok(handlers.size >= 4);
  handle.destroy();
  assert.equal(handlers.size, 0);
});
