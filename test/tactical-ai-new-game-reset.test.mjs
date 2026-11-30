import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { combat, makeEnemySpawnSpec } from '../src/systems/combat.js';

test('game:new resets tactical AI before the replacement run restarts the tick clock', () => {
  const tactical = createTacticalAISystem({ config: { enemyMind: { enabled: false }, trace: { enabled: false } } });
  const sim = createSimulation({ seed: 4242, systems: [aiPorts, tactical, combat] });
  sim.state.mode = 'flight';
  sim.state.world.currentSectorId = 'sector_helios_gate';
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 500 }, radius: 12, data: { defId: 'ship_kestrel', ai: {} } });
  sim.state.playerId = player.id;
  sim.spawn(makeEnemySpawnSpec('reaver_pirate', 4, { x: 0, z: 0 }, { startedTick: 0 }));
  for (let i = 0; i < 8; i++) sim.step();
  assert.ok(sim.state.tick > 1);

  sim.bus.emit('game:new', { crucibleLaunch: true });
  sim.state.tick = 1;
  assert.doesNotThrow(() => sim.step(), 'the first replacement-world tick must not meet the old stack clock');
  sim.dispose();
});
