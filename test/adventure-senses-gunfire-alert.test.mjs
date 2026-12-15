import test from 'node:test';
import assert from 'node:assert/strict';

// Adventure senses, the live tick: your own hit is what makes a raider that cannot see the ship
// engage. The verdict is the combat trace's record of the player's damage, written by routing
// real damage — not a field the test sets.

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { createCombatKernel } from '../src/combat/kernel.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import {
  adventureSenseFor, resetAdventureSenses, updateAdventureSenses, SENSE_STATE,
} from '../src/ai/adventureSenses.js';

// The raider sits 1600 wu out: past its 900 wu sight and the suspicious ring around it.
function runtime() {
  const state = createGameState(4242), bus = createBus(), helpers = {};
  state.mode = 'flight';
  const actor = makeEntity(makeShipEntitySpec('ship_kestrel', { isPlayer: true, player: state.player }));
  const target = makeEntity(makeShipEntitySpec('ship_wasp', { team: 1, pos: { x: 1600, z: 0 } }));
  actor.id = 1; target.id = 2;
  actor.occupantGeneration = 1; target.occupantGeneration = 2;
  target.data.ai = { ...target.data.ai, archetype: 'pirate', perceptionRange: 900, homePos: { x: 1600, z: 0 } };
  target.shield = 0; target.armorHp = 0;
  state.entities = new Map([[1, actor], [2, target]]); state.entityList = [actor, target]; state.playerId = 1;
  helpers.getEntity = (id) => state.entities.get(id);
  const kernel = createCombatKernel({ state, bus, helpers });
  return { state, kernel, target };
}

function hit(kernel, target, attackerId) {
  kernel.routeDamage({
    attackerId, targetId: target.id,
    packet: scalarHitToDamagePacket({ damage: 10, damageType: 'kinetic', pos: target.pos }),
    origin: { kind: 'weapon', id: 'wpn_railgun_m' },
  });
}

test('gunfire gives the pilot away: the player\'s hit engages a raider that cannot see the ship', () => {
  const { state, kernel, target } = runtime();
  resetAdventureSenses(state);
  updateAdventureSenses(state, null);
  assert.equal(adventureSenseFor(state, target)?.state, SENSE_STATE.UNAWARE, 'out of sight, the raider has not noticed the ship');

  hit(kernel, target, 1);
  updateAdventureSenses(state, null);
  assert.equal(adventureSenseFor(state, target)?.state, SENSE_STATE.ENGAGED, 'the hit is what made the contact');
  kernel.dispose();
});

test('someone else\'s hit is not the player\'s doing: a raider under third-party fire stays unaware of a ship it cannot see', () => {
  const { state, kernel, target } = runtime();
  resetAdventureSenses(state);
  hit(kernel, target, 3); // a patrol shooting the same raider
  updateAdventureSenses(state, null);
  assert.equal(adventureSenseFor(state, target)?.state, SENSE_STATE.UNAWARE, 'the raider was hurt, but not by the player');
  kernel.dispose();
});

test('an old hit does not wake a raider that never saw the ship', () => {
  const { state, kernel, target } = runtime();
  resetAdventureSenses(state);
  hit(kernel, target, 1);
  state.tick += 181; // past the recent-damage window
  state.simTime += 181 / 60;
  updateAdventureSenses(state, null);
  assert.equal(adventureSenseFor(state, target)?.state, SENSE_STATE.UNAWARE, 'the alert is a recent hit, not a permanent mark');
  kernel.dispose();
});
