import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { missions } from '../src/systems/missions.js';

function harness(expiresAtEpoch) {
  const state = createGameState(471);
  const bus = createBus();
  const events = [];
  for (const event of ['toast', 'mission:accepted', 'economy:chargeCredits', 'mission:updated', 'ui:endgameChoose']) {
    bus.on(event, payload => events.push({ event, payload }));
  }
  state.simTime = 1200;
  state.player.credits = 500;
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40 };
  state.missions = { config: { refreshSec: 600, maxActive: 8 }, nextId: 1, active: [], boards: {
    station_helios: { refreshEpoch: 1, slots: [{
      id: 'old-freight', stationId: 'station_helios', type: 'cargo_delivery',
      title: 'A time sensitive manifest', params: { cmdtyId: 'cmdty_fuel_cells', qty: 8 },
      preloadedCargo: true, collateral_cr: 100, reward_cr: 300, expiresAtEpoch,
    }] },
  } };
  const owner = Object.create(missions);
  owner.state = state;
  owner.bus = bus;
  owner.helpers = {};
  owner._ensureMissionTargets = () => {};
  owner.trackMission = () => true;
  owner._emitMissionTargetProjection = () => {};
  owner._maybeSetBranch = () => {};
  owner._startLongReadObjective = () => {};
  owner._startWreckBoundStageObjective = () => {};
  return { state, owner, events };
}

test('an offer that expired while displayed cannot charge or load the player', () => {
  const { state, owner, events } = harness(2);
  assert.equal(owner.acceptMission('old-freight'), false);
  assert.equal(state.missions.active.length, 0);
  assert.deepEqual(state.player.cargo.items, {});
  assert.equal(state.player.credits, 500);
  assert.equal(state.missions.boards.station_helios.slots.length, 0);
  assert.equal(events.some(row => row.event === 'mission:accepted' || row.event === 'economy:chargeCredits'), false);
  assert.equal(events.find(row => row.event === 'toast').payload.kind, 'warn',
    'the refusal is told with a warning toast');
  assert.match(events.find(row => row.event === 'toast').payload.text, /gone/i,
    'and says the job is no longer there');
});

test('unexpired and non-expiring authored offers still accept', () => {
  for (const expiry of [3, undefined]) {
    const { state, owner } = harness(expiry);
    assert.equal(owner.acceptMission('old-freight'), true);
    assert.equal(state.missions.active.length, 1);
    assert.equal(state.player.cargo.items.cmdty_fuel_cells, 8);
  }
});

function snapshotOf(state, events) {
  return {
    credits: state.player.credits,
    cargo: structuredClone(state.player.cargo),
    activeIds: state.missions.active.map((m) => m.id),
    slotIds: state.missions.boards.station_helios.slots.map((s) => s.id),
    rng: typeof state.rng?.getState === 'function' ? state.rng.getState() : null,
    accepted: events.filter((e) => e.event === 'mission:accepted').length,
    charges: events.filter((e) => e.event === 'economy:chargeCredits').length,
  };
}

test('M1: advancing one epoch to exact expiry refuses; the same offer accepts one epoch earlier', () => {
  const control = harness(3);
  assert.equal(control.owner._epoch(), 2, 'fixture starts at epoch 2 (simTime 1200 / 600)');
  assert.equal(control.owner.acceptMission('old-freight'), true, 'valid one epoch before expiry');

  const { state, owner, events } = harness(3);
  state.simTime = 1800; // epoch 3 == expiresAtEpoch
  const before = snapshotOf(state, events);
  assert.equal(owner.acceptMission('old-freight'), false, 'exact-expiry epoch is already gone');
  const after = snapshotOf(state, events);
  assert.equal(after.credits, before.credits);
  assert.deepEqual(after.cargo, before.cargo);
  assert.deepEqual(after.activeIds, before.activeIds);
  assert.deepEqual(after.rng, before.rng, 'refusal consumes no RNG');
  assert.equal(after.accepted, 0);
  assert.equal(after.charges, 0);
  assert.deepEqual(after.slotIds, [], 'the stale row itself is retired by the refusal');
});

test('M1: after the slot is replaced, the old ID refuses twice and the replacement stays acceptable', () => {
  const { state, owner, events } = harness(2); // expiresAtEpoch 2 <= epoch 2
  assert.equal(owner.acceptMission('old-freight'), false);
  state.missions.boards.station_helios.slots.push({
    id: 'replacement-freight', stationId: 'station_helios', type: 'cargo_delivery',
    title: 'Fresh manifest', params: { cmdtyId: 'cmdty_fuel_cells', qty: 8 },
    preloadedCargo: true, collateral_cr: 100, reward_cr: 300,
  });
  const before = snapshotOf(state, events);
  assert.equal(owner.acceptMission('old-freight'), false, 'first stale retry refused');
  assert.equal(owner.acceptMission('old-freight'), false, 'second stale retry refused');
  assert.deepEqual(snapshotOf(state, events), before, 'stale retries mutate nothing (board, wallet, goods, active, RNG)');
  assert.equal(owner.acceptMission('replacement-freight'), true, 'the replacement row is unpoisoned');
  assert.equal(state.missions.active.length, 1);
  assert.equal(owner.acceptMission('replacement-freight'), false, 'an accepted offer cannot be reissued in the same visit');
  assert.equal(state.missions.active.length, 1, 'and the reissue attempt adds no second contract');
});

test('M1: cargo-fit and collateral refusals mutate nothing and keep the offer retryable', () => {
  const fitHarness = harness(undefined);
  // Every hold slot occupied by another commodity: slotFitFor(fuel_cells) = 0.
  fitHarness.state.player.cargo.slots = [{ commodityId: 'cmdty_iron_ore', qty: 999 }];
  fitHarness.state.player.cargo.slotCount = 1;
  const fitBefore = snapshotOf(fitHarness.state, fitHarness.events);
  assert.equal(fitHarness.owner.acceptMission('old-freight'), false, 'the hold cannot stack the lot');
  assert.deepEqual(snapshotOf(fitHarness.state, fitHarness.events), fitBefore,
    'cargo-fit refusal leaves board, wallet, goods, active and RNG untouched');
  assert.deepEqual(fitHarness.state.missions.boards.station_helios.slots.map((s) => s.id), ['old-freight'],
    'the offer stays on the board for a retry after refitting');

  const poorHarness = harness(undefined);
  poorHarness.state.player.credits = 50; // collateral is 100
  const poorBefore = snapshotOf(poorHarness.state, poorHarness.events);
  assert.equal(poorHarness.owner.acceptMission('old-freight'), false, 'unaffordable collateral refuses');
  assert.deepEqual(snapshotOf(poorHarness.state, poorHarness.events), poorBefore,
    'collateral refusal leaves board, wallet, goods, active and RNG untouched');
  assert.deepEqual(poorHarness.state.missions.boards.station_helios.slots.map((s) => s.id), ['old-freight']);
});

test('an endgame disposition remains selectable when ordinary contracts fill the active cap', () => {
  const { state, owner, events } = harness(undefined);
  state.missions.active = Array.from({ length: 8 }, (_, index) => ({
    id: `m_${index + 1}`, status: 'active',
  }));
  const offer = {
    id: 'ending-a', stationId: 'station_helios', storyDisposition: 'A',
  };
  state.missions.boards.station_helios.slots.push(offer);

  assert.equal(owner.acceptMission(offer.id), true,
    'a story choice does not need an ordinary mission slot');
  assert.equal(state.missions.active.length, 8, 'selection does not add a contract');
  assert.deepEqual(events.find(row => row.event === 'ui:endgameChoose').payload, {
    choice: 'A', source: 'ashfall_mission_board', offerId: offer.id,
  });
  assert.equal(events.some(row => row.event === 'mission:accepted' || row.event === 'economy:chargeCredits'), false);
});
