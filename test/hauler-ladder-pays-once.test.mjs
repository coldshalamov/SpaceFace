import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { createDockIntent } from '../src/core/dockIntent.js';
import { addCargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { missions } from '../src/systems/missions.js';
import { createCareerLaddersSystem } from '../src/careers/ladders/careerLadders.js';
import { createLiveCareerLadderBranchesSystem } from '../src/careers/ladders/liveCareerLadderBranches.js';

function setup(withBoard) {
  const state = createGameState(7217);
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  state.player.credits = 5000;
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 80, capMass: 300 };
  const bus = createBus();
  const ladders = createCareerLaddersSystem();
  const market = Object.create(economy);
  const registry = new Map([['careerLadders', ladders], ['economy', market]]);
  const ctx = { state, bus, helpers: {}, registry };
  core.init(ctx);
  state.playerId = ctx.helpers.spawnEntity({ type: 'ship', team: 0, pos: { x: 0, z: 0 } }).id;
  market.init(ctx);
  if (withBoard) {
    const board = Object.create(missions);
    registry.set('missions', board);
    board.init(ctx);
  }
  ladders.init(ctx);
  createLiveCareerLadderBranchesSystem().init(ctx);
  return { state, bus, ladders, market };
}

test('Broker Desk settles for 280 cr once and still grants the step reputation', () => {
  const { state, bus, ladders } = setup(true);
  const rep = [];
  let settledBalance;
  bus.on('faction:repDelta', p => rep.push(p));
  // The next step can charge its own bond as soon as it becomes active.
  bus.on('career:ladder:stepDone', p => {
    if (p.stepId === 'broker_desk') settledBalance = state.player.credits;
  });
  assert.ok(ladders.accept('hauler', { ignorePrereqs: true }).ok);
  const [contract] = state.missions.active;
  assert.equal(contract.reward_cr, 280);
  assert.equal(addCargo(state, contract.params.cmdtyId, contract.params.qty), contract.params.qty);
  const before = state.player.credits;
  bus.emit('dock:docked', createDockIntent(state, { stationId: contract.destStationId }));
  assert.equal(state.careers.ladders.hauler.stepId, 'bonded_convoy');
  assert.equal(settledBalance - before, contract.reward_cr);
  assert.deepEqual(rep.filter(p => p.reason === 'career:ladder:hauler:broker_desk'), [
    { factionId: 'faction_mts', delta: 3, reason: 'career:ladder:hauler:broker_desk' },
  ]);
});

test('Spread Counterplay still pays 200 cr on profitable trade legs without a contract', () => {
  const { state, ladders, market } = setup(false);
  assert.ok(ladders.accept('hauler', { stepIndex: 3, ignorePrereqs: true }).ok);
  const ore = 'cmdty_ore_iron';
  market.injectEvent({ type: 'shortage', stationId: 'station_ceres', commodityId: ore, duration: 300 });
  const buy = market.execute('station_beltout', ore, 'buy', 12);
  assert.ok(buy.ok, buy.reason);
  const before = state.player.credits;
  const sell = market.execute('station_ceres', ore, 'sell', 12);
  assert.ok(sell.ok, sell.reason);
  assert.equal(state.careers.ladders.hauler.stepId, 'lane_infrastructure');
  assert.equal(state.player.credits - before, sell.total + 200);
});
