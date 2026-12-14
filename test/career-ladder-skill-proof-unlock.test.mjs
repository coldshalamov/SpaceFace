import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { createDockIntent } from '../src/core/dockIntent.js';
import { createDamageRouter } from '../src/combat/damage.js';
import { createCombatCatalog } from '../src/combat/runtime.js';
import { missions } from '../src/systems/missions.js';
import { createCareerLaddersSystem } from '../src/careers/ladders/careerLadders.js';
import { createLiveCareerLadderBranchesSystem } from '../src/careers/ladders/liveCareerLadderBranches.js';

for (const [careerId, type] of [['hauler', 'cargo_delivery'], ['hunter', 'bounty_hunt']]) {
  test(`settling a ${type} unlocks ${careerId} without playing the origin`, () => {
    const state = createGameState(7213);
    state.mode = 'flight';
    state.world.currentSectorId = 'sector_helios_prime';
    state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40, capMass: 100 };
    const bus = createBus();
    const ladders = createCareerLaddersSystem();
    const board = Object.create(missions);
    const helpers = {};
    const ctx = { state, bus, helpers, ladders, registry: new Map([['missions', board]]) };
    core.init(ctx);
    state.playerId = helpers.spawnEntity({ type: 'ship', team: 0, pos: { x: 0, z: 0 } }).id;
    board.init(ctx);
    ladders.init(ctx);
    createLiveCareerLadderBranchesSystem().init(ctx);
    assert.equal(ladders.offer(careerId).reason, 'prerequisites_unmet');

    const delivery = type === 'cargo_delivery';
    const posted = board.postAndAcceptAuthoredOffer({
      id: 'independent_job', title: 'Independent job', type, stationId: 'station_helios',
      destSectorId: state.world.currentSectorId, destStationId: 'station_coalition',
      riskTier: 1, reward_cr: 500, collateral_cr: 0, time_limit_s: 600,
      preloadedCargo: delivery,
      params: delivery ? { cmdtyId: 'cmdty_food', qty: 2 } : { targetStrength: 1 },
    });
    assert.ok(posted.ok, posted.reason);
    const job = state.missions.active.find(m => m.id === posted.missionId);
    const proof = () => state.careers.ladders.__meta.skillProof[`${type}_complete`] || 0;
    assert.equal(proof(), 0, 'acceptance alone is not proof');
    if (delivery) {
      bus.emit('dock:docked', createDockIntent(state, { stationId: job.destStationId }));
    } else {
      const hit = createDamageRouter({ state, bus, helpers, catalog: createCombatCatalog() });
      assert.ok(job.targetEntityIds.length);
      for (const targetId of job.targetEntityIds) {
        hit({ attackerId: state.playerId, targetId, packet: { channels: { kinetic: 100000 } } });
      }
    }
    assert.equal(state.missions.active.length, 0);
    assert.equal(proof(), 1);
    assert.equal(ladders.offer(careerId).ok, true);
  });
}
