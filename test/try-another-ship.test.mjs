import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { ships } from '../src/systems/ships.js';
import { economy } from '../src/systems/economy.js';
import { runSession } from '../src/systems/runSession.js';
import { planSurvivalRound } from '../src/runtime/survivalRoundPlan.js';
import { swarmFloorPlanFor } from '../src/data/swarmFloor.js';
import { applySandboxSetup } from '../src/ui/sandbox/sandboxSetup.js';
import { requestCrucibleRun, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';
import { nextPracticeSetup, tryAnotherShip } from '../src/ui/screens/crucible.js';

function start(launch) {
  const state = createGameState(4242);
  const bus = createBus();
  const world = { enterSector: () => true, relocatePlayerInSector: () => true };
  const registry = { get: name => ({ ships, economy, runSession, world })[name] };
  const ctx = { state, bus, registry, helpers: {} };
  economy.init(ctx);
  ships.init(ctx);
  ships.newGame();
  runSession.init(ctx);
  let config;
  bus.on('game:new', options => { config = options.crucibleSetup; });
  assert.ok(launch(bus));
  applySandboxSetup(ctx, config);
  const run = state.run;
  assert.equal(run.practice, true, 'practice ' + run.phase + ' ' + state.player.ownedShips[0].defId);
  const { plan } = planSurvivalRound(run, 1);
  assert.ok(plan.schedule.length);
  const crate = swarmFloorPlanFor(run.arenaId).crateSpots[0];
  return { run, ship: state.player.ownedShips[state.player.activeShipIndex].defId,
    room: { spawn: config.spawnPos, seed: run.seed, arena: run.arenaId, enemies: plan.schedule, formation: plan.packages, crate } };
}

test('Practice rebuilds the same roll with the next earned ship', () => {
  const setup = swarmPlaySetup({ seed: 4242, arenaId: 'helios_core', hullId: 'ship_kestrel' });
  const first = start(bus => requestCrucibleRun(bus, { ...setup, practice: true }, 'swarm'));
  const second = start(bus => tryAnotherShip(bus, first.run));
  assert.equal(first.ship, 'ship_kestrel');
  assert.equal(second.ship, 'ship_mule');
  assert.deepEqual(second.room, first.room);
  const shiv = nextPracticeSetup();
  assert.equal(shiv.hullId, 'ship_wasp');
  assert.equal(nextPracticeSetup(shiv, {}).hullId, 'ship_kestrel');
  assert.equal(nextPracticeSetup({ ...shiv, practice: false }), null);
});
