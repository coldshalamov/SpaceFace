// HITCH-HUNT-2: the second Again dropped the player to the menu.
//
// Lock-wrapped soak (.devshots/director/marathon/hitch-hunt-2/after-soak): Again 1 started, Again 2
// failed with "new game startup failed ... AI tick must advance monotonically (last=1885, next=1)".
// The game:new reset (SOAK-1, fc87b48ce1) was in place; on a loaded host the replacement run's
// opening step reached tactical AI BEFORE that reset did, and the old stack met tick 1 after 1885.
// The runtime now remembers the run it belongs to (the run's state.meta object, which
// a new game replaces for every run): a tick from another run starts a fresh runtime, and a
// backwards tick inside the same run still throws.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { combat, makeEnemySpawnSpec } from '../src/systems/combat.js';
import { createGameState } from '../src/core/gameState.js';

// Single-system fixture: mint the replacement run's identity locally (fresh
// meta/rng/combat/player and a zeroed clock) instead of driving a boot pass.
function freshRunIdentity(sim, seed) {
  const fresh = createGameState(seed);
  sim.state.meta = fresh.meta;
  sim.state.rng = fresh.rng;
  sim.state.combat = fresh.combat;
  sim.state.player = fresh.player;
  sim.state.tick = 0;
  sim.state.simTime = 0;
}

function fightingSim() {
  const tactical = createTacticalAISystem({ config: { enemyMind: { enabled: false }, trace: { enabled: false } } });
  const sim = createSimulation({ seed: 4242, systems: [aiPorts, tactical, combat] });
  const populate = () => {
    sim.state.mode = 'flight';
    sim.state.world.currentSectorId = 'sector_helios_gate';
    const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 500 }, radius: 12, data: { defId: 'ship_kestrel', ai: {} } });
    sim.state.playerId = player.id;
    sim.spawn(makeEnemySpawnSpec('reaver_pirate', 4, { x: 0, z: 0 }, { startedTick: sim.state.tick }));
  };
  populate();
  return { sim, populate };
}

test('the replacement run\'s first tick arriving BEFORE game:new starts a fresh AI runtime', () => {
  const { sim, populate } = fightingSim();
  for (let i = 0; i < 12; i++) sim.step();
  assert.ok(sim.state.tick > 10, 'the first run has advanced its tick clock');

  // The new-game directive replaces the run (fresh meta, tick 0) and steps it; game:new has not
  // reached tactical AI yet — the order the loaded host produced.
  freshRunIdentity(sim, 777);
  populate();
  assert.equal(sim.state.tick, 0);
  assert.doesNotThrow(() => sim.step(), 'the new run\'s opening tick never meets the old run\'s stack');
  assert.doesNotThrow(() => { for (let i = 0; i < 6; i++) sim.step(); });

  // The late game:new still resets cleanly, and the run keeps going.
  sim.bus.emit('game:new', { crucibleLaunch: true });
  assert.doesNotThrow(() => { for (let i = 0; i < 4; i++) sim.step(); });
  sim.dispose();
});

test('the old run\'s Enemy Mind memory never meets the new run\'s clock, even after game:new', () => {
  // after-soak-5: with the stack keyed to its run, Again 2 then failed on the next clock in line —
  // "Enemy Mind clock moved backwards" — because state.enemyMind (cleared by game:started) still
  // held the old run's tick when the new run's first step arrived. game:new had already run here.
  const tactical = createTacticalAISystem({ config: { enemyMind: { enabled: true }, trace: { enabled: false } } });
  const sim = createSimulation({ seed: 4242, systems: [aiPorts, tactical, combat] });
  const populate = () => {
    sim.state.mode = 'flight';
    sim.state.world.currentSectorId = 'sector_helios_gate';
    const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 500 }, radius: 12, data: { defId: 'ship_kestrel', ai: {} } });
    sim.state.playerId = player.id;
    sim.spawn(makeEnemySpawnSpec('reaver_pirate', 4, { x: 0, z: 0 }, { startedTick: sim.state.tick }));
  };
  populate();
  for (let i = 0; i < 30; i++) sim.step();
  assert.ok(sim.state.enemyMind && sim.state.enemyMind.lastTick > 10, 'the first run built Enemy Mind memory');

  sim.bus.emit('game:new', { crucibleLaunch: true });
  freshRunIdentity(sim, 778);
  populate();
  assert.doesNotThrow(() => { for (let i = 0; i < 6; i++) sim.step(); }, 'the new run starts before game:started');
  assert.ok(!sim.state.enemyMind || sim.state.enemyMind.lastTick <= sim.state.tick, 'its memory is the new run\'s');
  sim.dispose();
});

test('a backwards tick inside the same run still throws', () => {
  const { sim } = fightingSim();
  for (let i = 0; i < 12; i++) sim.step();
  sim.state.tick = 2; // same run (same meta): a real clock bug must stay loud
  assert.throws(() => sim.step(), /AI tick must advance monotonically/);
  sim.dispose();
});
