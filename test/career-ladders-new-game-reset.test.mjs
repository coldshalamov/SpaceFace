import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createDockIntent } from '../src/core/dockIntent.js';
import { resetRunState } from '../src/core/newGameBoot.js';
import { FRESH_RUN_SYSTEMS, resetFreshRunSystems } from '../src/core/runReset.js';
import { createCareerLaddersSystem, listLadderDefinitions } from '../src/careers/ladders/careerLadders.js';
import { createLiveCareerLadderBranchesSystem } from '../src/careers/ladders/liveCareerLadderBranches.js';
import { computeLadderRngSeed, createLadderInstanceState } from '../src/careers/ladders/ladderShared.js';
import { addCargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { missions } from '../src/systems/missions.js';

test('Continue then New Game clears all ladder progress and can post Broker Desk again', t => {
  const sim = createSimulation({ seed: 7217, systems: [
    economy, missions, createCareerLaddersSystem(), createLiveCareerLadderBranchesSystem(),
  ] });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  const ladders = registry.get('careerLadders');
  function startHauling() {
    state.mode = 'flight';
    state.world.currentSectorId = 'sector_helios_prime';
    state.playerId = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } }).id;
    state.player.credits = 5000;
    state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 80, capMass: 300 };
    assert.ok(ladders.accept('hauler', { ignorePrereqs: true }).ok);
    assert.equal(state.careers.ladders.hauler.stepId, 'broker_desk');
    // New Game also installs the 47-A story contract.
    const { missionId } = state.careers.ladders.hauler.steps.broker_desk.payload;
    const posted = state.missions.active.find(m => m.id === missionId);
    assert.ok(posted, 'the branch actually posts the Broker Desk contract');
    return posted;
  }

  const contract = startHauling();
  const { cmdtyId, qty } = contract.params;
  assert.equal(addCargo(state, cmdtyId, qty), qty);
  bus.emit('dock:docked', createDockIntent(state, { stationId: contract.destStationId }));
  ladders.deserialize(JSON.parse(JSON.stringify(ladders.serialize())));
  const continued = state.careers.ladders.hauler;
  assert.equal(continued.steps.broker_desk.status, 'done');
  assert.equal(continued.stepId, 'bonded_convoy');
  assert.equal(continued.steps.bonded_convoy.status, 'active');

  const durable = FRESH_RUN_SYSTEMS.indexOf('careerLadders');
  assert.ok(durable >= 0 && durable < FRESH_RUN_SYSTEMS.indexOf('liveCareerLadderBranches'));
  resetRunState(state, { seed: 7218 });
  resetFreshRunSystems(registry);
  const defs = listLadderDefinitions();
  assert.deepEqual(defs.map(d => d.careerId).sort(), ['hauler', 'hunter', 'prospector']);
  const fresh = state.careers.ladders;
  assert.deepEqual(fresh.__meta.skillProof, {});
  for (const def of defs) {
    const seed = computeLadderRngSeed(state.meta.seed, def.careerId);
    assert.deepEqual(fresh[def.careerId], createLadderInstanceState(def, seed));
  }
  startHauling();
});
