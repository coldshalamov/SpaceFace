// NXI-109 — a fixed-terms delivery pays its recorded terms after ordinary market movement.
// NXI-110 — holding the freight makes it available; only station acceptance completes the handover.
// NXI-145 — cancelling one of two subject-sharing contracts leaves the other reachable.
// NXI-157 — a refused turn-in is read-only: cargo unchanged, no delivery event, terms still owed.
import test from 'node:test';
import assert from 'node:assert/strict';

import * as missionData from '../src/data/missions.js';
import { missions } from '../src/systems/missions.js';
import { sellableCargoQuantity } from '../src/systems/cargo.js';

class Bus {
  constructor() { this.handlers = new Map(); this.log = []; }
  on(name, fn) { const rows = this.handlers.get(name) || []; rows.push(fn); this.handlers.set(name, rows); }
  emit(name, payload) {
    this.log.push({ name, payload });
    for (const fn of [...(this.handlers.get(name) || [])]) fn(payload);
  }
  of(name) { return this.log.filter((e) => e.name === name).map((e) => e.payload); }
}

function baseState({ seed = 91 } = {}) {
  return {
    meta: { seed, playtimeS: 0 },
    seed,
    tick: 0,
    simTime: 100,
    mode: 'flight',
    playerId: 1,
    player: {
      credits: 500000,
      researchPoints: 0,
      cargo: { items: {}, capVolume: 500, capMass: 500, usedVolume: 0, usedMass: 0 },
      stats: {},
    },
    missions: {
      boards: {},
      active: [],
      completedLog: [],
      receipts: [],
      nextId: 1,
      config: JSON.parse(JSON.stringify(missionData.MISSION_TUNING)),
    },
    story: { beatIndex: 2, branch: null, flags: {}, chainProgress: 0 },
    factions: {
      faction_scn: { rep: 500 },
    },
    world: { currentSectorId: 'sector_helios_prime', activeSector: { stations: [] } },
    economy: { markets: {} },
    entities: new Map(),
    entityList: [],
    ui: { docked: false, dockedStationId: null, trackedMissionId: null },
    nav: {},
    settings: { gameplay: { tutorialHints: false } },
  };
}

function boot(state) {
  const bus = new Bus();
  const sys = { ...missions };
  sys.init({ state, bus, helpers: { voice: { say: () => true } }, registry: { get: () => null } });
  return { bus, sys };
}

let nextMissionId = 900;
function deliveryMission(over = {}) {
  return {
    id: 'm' + nextMissionId++,
    type: 'cargo_delivery',
    status: 'active',
    title: 'Freight run',
    factionId: 'faction_scn',
    stationId: 'station_helios',
    destStationId: 'station_forge',
    destSectorId: 'sector_forge',
    reward_cr: 5000,
    collateral_cr: 0,
    objectiveProgress: 0,
    objectiveTarget: 10,
    targetEntityIds: [],
    params: { cmdtyId: 'cmdty_ore_iron', qty: 10 },
    ...over,
  };
}

test('NXI-109: an active contract pays its recorded terms after ordinary market movement', () => {
  const state = baseState();
  const { bus } = boot(state);
  const m = deliveryMission({ reward_cr: 5000 });
  state.missions.active.push(m);
  state.player.cargo.items.cmdty_ore_iron = 10;
  state.player.cargo.usedVolume = 10;

  const grants = [];
  bus.on('economy:grantCredits', (p) => grants.push(p));

  // Ordinary market movement while the contract is live: the book at the destination repriced.
  state.economy.markets.station_forge = {
    cmdty_ore_iron: { stock: 0, baseEq: 20, lastBuy: 9999, lastSell: 9999, demandMult: 3 },
  };

  bus.emit('dock:docked', { stationId: 'station_forge' });

  assert.equal(m.status, 'completed', 'delivery settled at the dock');
  const reward = grants.find((g) => g.reason === `mission:${m.id}`);
  assert.ok(reward, 'a reward grant posted');
  assert.equal(reward.amount, 5000, 'the recorded terms pay, not the moved listing');
});

test('NXI-110: picking up the freight does not complete the handover; the dock does', () => {
  const state = baseState();
  const { bus } = boot(state);
  const m = deliveryMission();
  state.missions.active.push(m);

  // Freight aboard, still at lane: possession alone is availability, not delivery.
  state.player.cargo.items.cmdty_ore_iron = 10;
  state.player.cargo.usedVolume = 10;
  bus.emit('mission:updated', { missionId: m.id });

  assert.equal(m.status, 'active', 'held freight does not close the contract');
  assert.equal(bus.of('cargo:delivered').length, 0, 'no delivery event without acceptance');
  assert.equal(bus.of('mission:completed').length, 0);

  bus.emit('dock:docked', { stationId: 'station_forge' });
  assert.equal(m.status, 'completed', 'station acceptance completes it');
  assert.equal(bus.of('cargo:delivered').length, 1, 'delivery event fires exactly at acceptance');
});

function sharedMark(type = 'cargo_delivery') {
  const state = baseState();
  const { bus, sys } = boot(state);
  const mark = { id: 77, type: 'ship', alive: true, data: {}, pos: { x: 0, z: 0 } };
  if (type === 'demolition') mark.data.physicalRole = 'demolition_tower';
  state.entities.set(77, mark);
  state.entityList.push(mark);
  const first = deliveryMission({ id: 'mA', type, targetEntityIds: [77], reward_cr: 700 });
  const second = deliveryMission({ id: 'mB', type, targetEntityIds: [77], reward_cr: 900 });
  sys._stampMissionTargetIdentity(mark, first, 0);
  assert.equal(mark.data.missionTag, first.id);
  assert.ok(mark.data.worldRecordId);
  return { state, bus, mark, first, second };
}

for (const ownerFirst of [true, false]) {
  test(`NXI-145: abandoning the ${ownerFirst ? 'original owner' : 'sibling'} preserves the other claim until settlement`, () => {
    const { state, bus, mark, first, second } = sharedMark();
    state.missions.active.push(first, second);
    const [leaving, remaining] = ownerFirst ? [first, second] : [second, first];
    bus.emit('ui:abandonMission', { missionId: leaving.id });
    assert.equal(leaving.status, 'failed', 'the cancelled contract settles');
    assert.equal(mark.alive, true, 'the shared subject survives');
    assert.equal(remaining.status, 'active', 'the sibling contract is untouched');
    assert.equal(mark.data.missionTag, first.id, 'the original target identity is stable');

    bus.emit('ui:abandonMission', { missionId: remaining.id });
    assert.equal(mark.alive, false, 'sole claim swept normally');
  });

  // NXB-037 — two active jobs may reference one physical subject: observed evidence informs both
  // contracts, each distinct promised payment settles once, and the body is swept only when the
  // last live claim releases.
  test(`NXB-037: one kill settles both contracts once (original owner listed ${ownerFirst ? 'first' : 'last'})`, () => {
    const { state, bus, mark, first, second } = sharedMark('demolition');
    state.missions.active.push(...(ownerFirst ? [first, second] : [second, first]));

    const grants = [];
    bus.on('economy:grantCredits', (p) => grants.push(p));

    bus.emit('entity:killed', { id: 77, killerId: 1, pos: { x: 0, z: 0 } });

    assert.equal(first.status, 'completed', 'first contract settles on the shared evidence');
    assert.equal(second.status, 'completed', 'second contract settles on the same evidence');
    const paidA = grants.filter((g) => g.reason === 'mission:mA');
    const paidB = grants.filter((g) => g.reason === 'mission:mB');
    assert.equal(paidA.length, 1, 'contract A pays its recorded terms exactly once');
    assert.equal(paidA[0].amount, 700);
    assert.equal(paidB.length, 1, 'contract B pays its recorded terms exactly once');
    assert.equal(paidB[0].amount, 900);
    assert.equal(mark.alive, false, 'the body sweeps once the last claimant settles');
  });
}

test('NXI-145: a recycled civilian cannot inherit a released target claim', () => {
  const { state, bus, mark, first, second } = sharedMark();
  state.missions.active.push(first, second);
  bus.emit('ui:abandonMission', { missionId: first.id });
  const civilian = { id: mark.id, type: 'ship', alive: true, data: {}, occupantGeneration: 2 };
  state.entities.set(civilian.id, civilian);
  state.entityList[0] = civilian;
  bus.emit('ui:abandonMission', { missionId: second.id });
  assert.equal(second.status, 'failed');
  assert.equal(civilian.alive, true);
  assert.deepEqual(civilian.data, {});
});

// NXB-037 — a cancelled contract releases only its own sealed reservation (its freight is
// physically pulled from the hold); the surviving contract's reserved cargo stays aboard,
// still sealed and unsellable.
test('NXB-037: cancelling one sealed contract leaves the sibling reservation intact', () => {
  const state = baseState();
  const { bus } = boot(state);
  const a = deliveryMission({
    id: 'mA', preloadedCargo: true,
    params: { cmdtyId: 'cmdty_ore_iron', qty: 6, sealedRemaining: 6, sealedDelivered: 0, sealAccounted: true },
  });
  const b = deliveryMission({
    id: 'mB', preloadedCargo: true,
    params: { cmdtyId: 'cmdty_ore_iron', qty: 6, sealedRemaining: 6, sealedDelivered: 0, sealAccounted: true },
  });
  state.missions.active.push(a, b);
  state.player.cargo.items.cmdty_ore_iron = 12;
  state.player.cargo.usedVolume = 12;

  assert.equal(sellableCargoQuantity(state, 'cmdty_ore_iron'), 0, 'both reservations lock the hold');
  bus.emit('ui:abandonMission', { missionId: 'mA' });

  assert.equal(a.status, 'failed', 'the cancelled contract settles');
  assert.equal(b.status, 'active', 'the sibling contract is untouched');
  assert.equal(b.params.sealedRemaining, 6, 'the sibling reservation is not released');
  assert.equal(
    state.player.cargo.items.cmdty_ore_iron,
    6,
    'only the cancelled contract\'s freight leaves the hold',
  );
  assert.equal(
    sellableCargoQuantity(state, 'cmdty_ore_iron'),
    0,
    'everything still aboard belongs to the surviving sealed claim',
  );
});

test('NXI-157: a refused turn-in leaves cargo aboard, fires no delivery, and keeps the term owed', () => {
  const state = baseState();
  const { bus } = boot(state);
  const m = deliveryMission({ clauses: [{ conditionId: 'soft_berth' }] });
  state.missions.active.push(m);
  state.player.cargo.items.cmdty_ore_iron = 10;
  state.player.cargo.usedVolume = 10;

  bus.emit('dock:docked', { stationId: 'station_forge' });

  assert.equal(m.status, 'active', 'the blocked turn-in does not settle');
  assert.equal(state.player.cargo.items.cmdty_ore_iron, 10, 'held cargo unchanged by the refusal');
  assert.equal(bus.of('cargo:delivered').length, 0, 'no successful delivery event fired');
  assert.equal(bus.of('mission:completed').length, 0);
  const pending = bus.of('mission:conditionPending');
  assert.equal(pending.length, 1, 'the refusal names the term still owed');
  assert.equal(pending[0].conditionId, 'soft_berth');
});

// A4 — pay once under the agreed terms across delivery, abandonment and short
// delivery, with and without reload. Credits are traced through the same
// charge/grant events acceptMission and settlement emit; the fixture applies
// them to the wallet directly. adventureXp earns job XP per mission:completed
// and haul XP per cargo:delivered, so exactly-once settlement is visible as
// exactly-once terminal events (portions earn legitimately per delivery).
function creditTrace(state, bus) {
  bus.on('economy:chargeCredits', (p) => { state.player.credits -= p.amount; });
  bus.on('economy:grantCredits', (p) => { state.player.credits += p.amount; });
}
function traceMission(state, bus, over = {}) {
  const m = deliveryMission({ reward_cr: 5000, collateral_cr: 1000, ...over });
  state.missions.active.push(m);
  bus.emit('economy:chargeCredits', { amount: m.collateral_cr, reason: `collateral:${m.id}` });
  return m;
}
function reloadState(state) {
  return structuredClone(state);
}

test('A4: full delivery pays recorded terms plus collateral refund exactly once', () => {
  const state = baseState();
  const { bus, sys } = boot(state);
  creditTrace(state, bus);
  const start = state.player.credits;
  const m = traceMission(state, bus);
  assert.equal(state.player.credits, start - 1000, 'collateral charged at acceptance');
  state.player.cargo.items.cmdty_ore_iron = 10;
  state.player.cargo.usedVolume = 10;
  state.economy.markets.station_forge = { cmdty_ore_iron: { stock: 0, baseEq: 20, lastBuy: 9999, lastSell: 9999, demandMult: 3 } };
  bus.emit('dock:docked', { stationId: 'station_forge' });
  assert.equal(m.status, 'completed');
  assert.equal(state.player.credits, start + 5000, 'reward at recorded terms and collateral refunded');
  assert.equal(bus.of('mission:completed').length, 1);
  assert.equal(bus.of('cargo:delivered').length, 1);
  bus.emit('dock:docked', { stationId: 'station_forge' });
  assert.equal(state.player.credits, start + 5000, 'a second dock pays nothing again');
  assert.equal(bus.of('mission:completed').length, 1);
  assert.equal(sys.state.missions.receipts.filter((r) => r.missionId === m.id).length, 1);
});

test('A4: abandoned load forfeits collateral once and pays no reward', () => {
  const state = baseState();
  const { bus, sys } = boot(state);
  creditTrace(state, bus);
  const start = state.player.credits;
  const m = traceMission(state, bus);
  state.player.cargo.items.cmdty_ore_iron = 10;
  state.player.cargo.usedVolume = 10;
  assert.equal(sys.abandonMission(m.id), true);
  assert.equal(m.status, 'failed');
  assert.equal(state.player.credits, start - 1000, 'collateral forfeited, nothing refunded');
  assert.equal(bus.of('mission:completed').length, 0);
  assert.equal(bus.of('cargo:delivered').length, 0);
  assert.equal(sys.abandonMission(m.id), false, 'a second abandon settles nothing');
  assert.equal(state.player.credits, start - 1000);
  const receipt = state.missions.receipts.find((r) => r.missionId === m.id);
  assert.equal(receipt.outcome, 'failed');
  assert.equal(receipt.collateralLostCr, 1000);
});

test('A4: terminal short delivery pays the delivered fraction once at recorded terms', () => {
  const state = baseState();
  const { bus } = boot(state);
  creditTrace(state, bus);
  const start = state.player.credits;
  const m = traceMission(state, bus);
  state.player.cargo.items.cmdty_ore_iron = 4;
  state.player.cargo.usedVolume = 4;
  bus.emit('dock:docked', { stationId: 'station_forge' });
  assert.equal(m.status, 'completed', 'a short arrival closes terminally, not as an open installment');
  assert.equal(m.params.completionMethod, 'partial_delivery');
  assert.equal(state.player.credits, start + 2000, '4 of 10 at 5000 recorded terms, collateral refunded');
  assert.equal(bus.of('mission:completed').length, 1);
  assert.equal(bus.of('cargo:delivered').length, 1);
  assert.equal(bus.of('cargo:delivered')[0].qty, 4);
  bus.emit('dock:docked', { stationId: 'station_forge' });
  assert.equal(state.player.credits, start + 2000, 'the closed short job pays no second time');
});

test('A4: reload mid-contract preserves the wallet trace and single settlement', () => {
  const state = baseState();
  const first = boot(state);
  creditTrace(state, first.bus);
  const start = state.player.credits;
  const m = traceMission(state, first.bus);
  state.player.cargo.items.cmdty_ore_iron = 10;
  state.player.cargo.usedVolume = 10;
  const resumed = reloadState(state);
  const { bus } = boot(resumed);
  creditTrace(resumed, bus);
  bus.emit('dock:docked', { stationId: 'station_forge' });
  const settled = resumed.missions.completedLog.length + resumed.missions.receipts.filter((r) => r.missionId === m.id).length;
  assert.equal(resumed.player.credits, start + 5000, 'same final wallet as the uninterrupted arm');
  assert.equal(bus.of('mission:completed').length, 1);
  assert.ok(settled >= 1);
  bus.emit('dock:docked', { stationId: 'station_forge' });
  assert.equal(resumed.player.credits, start + 5000);
});
