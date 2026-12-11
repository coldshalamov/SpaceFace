import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { killReplay, killReplayTailBuildCount } from '../src/systems/killReplay.js';

test('kill bursts leave the ring alone; death builds the black box once', () => {
  const state = createGameState(4242);
  const bus = createBus();
  const ctx = { state, bus, registry: { get: () => null }, helpers: {} };
  runSession.init(ctx);
  survivalResults.init(ctx);
  killReplay.init(ctx);
  try {
    bus.emit('run:beginRequested', { kind: 'survival', seed: 4242, arenaId: 'helios_core' });
    bus.emit('run:transitionRequested', { to: 'arena_intro' });
    bus.emit('run:transitionRequested', { to: 'wave_intro' });
    bus.emit('run:transitionRequested', { to: 'active' });
    const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} };
    const victim = { id: 2, type: 'ship', alive: true, pos: { x: 40, z: 10 }, data: {} };
    state.world.currentSectorId = 'sector_helios_prime';
    state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [] }];
    state.playerId = 1;
    state.entities.set(1, player);
    state.entities.set(2, victim);
    state.entityList = [player, victim];
    for (let i = 0; i < 300; i += 1) {
      player.pos.x = i;
      victim.pos.x = i + 40;
      killReplay.update(1 / 60, state);
    }
    for (let i = 0; i < 100; i += 1) bus.emit('entity:killed', { id: 2, killerId: 1 });
    assert.equal(killReplayTailBuildCount(), 0);
    bus.emit('player:death', { attacker: 'Corsair', weapon: 'autocannon', tick: state.tick });
    assert.equal(killReplayTailBuildCount(), 1);
    const samples = survivalResults._deadHull.killReplay.samples;
    const expected = Array.from({ length: 150 }, (_, i) => ({
      x: 1 + 2 * i, z: 0, bx: 41 + 2 * i, bz: 10,
    }));
    expected.push({ x: 299, z: 0, bx: 299, bz: 0 });
    assert.equal(JSON.stringify(samples), JSON.stringify(expected));
  } finally {
    killReplay.destroy();
    survivalResults.destroy();
    runSession.destroy();
  }
});
