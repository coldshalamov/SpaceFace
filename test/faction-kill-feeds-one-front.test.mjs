import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { combat } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { factions } from '../src/systems/factions.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';

function killFactionShip(sectorId, enemyType) {
  const state = createGameState(47);
  state.mode = 'flight';
  state.world.currentSectorId = sectorId;
  const ctx = { state, bus: createBus(), helpers: {} };
  const standings = Object.create(factions);
  standings.init(ctx);
  standings.newGame();
  const fight = Object.create(combat);
  fight.init(ctx);

  const pilot = { ...makeShipEntitySpec('ship_kestrel', { team: 0, pos: { x: 0, z: 0 } }), id: 1, alive: true };
  const ship = { ...makeEnemySpawnSpec(enemyType, 3, { x: 80, z: 0 }), id: 2, alive: true };
  state.playerId = pilot.id;
  state.entities.set(pilot.id, pilot);
  state.entities.set(ship.id, ship);
  fight.kill(ship, pilot.id);
  return state.conflicts;
}

test('a Concord patrol kill in Dione heats only the local Concord–Vael front', () => {
  const conflicts = killFactionShip('sector_dione_lane', 'patrol_lawman');
  const pair = 'faction_scn:faction_vael';
  assert.deepEqual(Object.keys(conflicts), [pair]);
  assert.equal(conflicts[pair].tension, 2, 'the local action adds 0.5 to the ordinary 1.5');
  assert.equal(conflicts[pair].playerLean, 0.25);
  assert.equal(conflicts[pair].front.frontKills, 1);
});

test('a Reach pirate kill in quiet Vesta heats only the nearest Reach front at Charon', () => {
  // From Vesta (0,4), Charon (2,7) is closer than Helios (0,0) or Ashfall (4,11).
  const conflicts = killFactionShip('sector_vesta_forge', 'reaver_pirate');
  const pair = 'faction_dmc:faction_reach';
  assert.deepEqual(Object.keys(conflicts), [pair]);
  assert.equal(conflicts[pair].tension, 1.5);
  assert.equal(conflicts[pair].playerLean, -0.1);
  assert.equal(conflicts[pair].front.frontKills, 0);
});
