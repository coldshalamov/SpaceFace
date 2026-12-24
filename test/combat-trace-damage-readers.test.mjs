import test from 'node:test';
import assert from 'node:assert/strict';

// The AI reads the damage it takes off the combat trace. The router writes the attacker as
// `actorId` and the applied total as `applied`; these are the readers that decide who the AI
// may answer and whether it knows it is under fire. Everything here goes through the real
// damage router, so the field names are the live ones.

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { createCombatKernel } from '../src/combat/kernel.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { appendCombatTrace, recentlyDamagedBy } from '../src/combat/trace.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { aiPorts } from '../src/systems/aiPorts.js';

function runtime() {
  const state = createGameState(909), bus = createBus(), helpers = {};
  state.mode = 'flight';
  const player = makeEntity(makeShipEntitySpec('ship_kestrel', { isPlayer: true, player: state.player }));
  const victim = makeEntity(makeShipEntitySpec('ship_wasp', { team: 1, pos: { x: 400, z: 0 } }));
  const other = makeEntity(makeShipEntitySpec('ship_wasp', { team: 2, pos: { x: -400, z: 0 } }));
  player.id = 1; victim.id = 2; other.id = 3;
  player.occupantGeneration = 1; victim.occupantGeneration = 2; other.occupantGeneration = 3;
  state.entities = new Map([[1, player], [2, victim], [3, other]]);
  state.entityList = [player, victim, other];
  state.playerId = 1;
  helpers.getEntity = (id) => state.entities.get(id);
  const kernel = createCombatKernel({ state, bus, helpers });
  return { state, kernel, victim };
}

function hit(kernel, victim, attackerId, damage) {
  return kernel.routeDamage({
    attackerId, targetId: victim.id,
    packet: scalarHitToDamagePacket({ damage, damageType: 'kinetic', pos: victim.pos }),
    origin: { kind: 'weapon', id: 'wpn_railgun_m' },
  });
}

function recentFacts(state, entity) {
  return aiPorts._recentEventsFor.call({ state, _recentEventsCacheTick: -1, _recentEventsByTarget: null }, entity, state.tick);
}

test('the fire gate sees who shot: a hit the player routed leaves the victim recently damaged by the player', () => {
  const { state, kernel, victim } = runtime();
  const result = hit(kernel, victim, 1, 10);
  assert.equal(result.ok, true);
  assert.equal(recentlyDamagedBy(state, victim.id, 1), true, 'the player\'s hit is on record against the player');
  assert.equal(recentlyDamagedBy(state, victim.id, 3), false, 'and is not charged to anyone else');
  assert.equal(recentlyDamagedBy(state, victim.id, state.playerId), true, 'by the player id the gates pass');

  state.tick += 181;
  assert.equal(recentlyDamagedBy(state, victim.id, 1), false, 'the verdict expires with the recent-damage window');
  kernel.dispose();
});

test('a later hit from someone else is read without re-walking the trace', () => {
  const { state, kernel, victim } = runtime();
  hit(kernel, victim, 1, 4);
  state.tick += 1;
  hit(kernel, victim, 3, 4);
  assert.equal(recentlyDamagedBy(state, victim.id, 1), true);
  assert.equal(recentlyDamagedBy(state, victim.id, 3), true, 'the hit appended after the first read is on record too');
  kernel.dispose();
});

test('the AI\'s under-fire fact names the shooter and counts a hit the shield absorbed', () => {
  const { state, kernel, victim } = runtime();
  const result = hit(kernel, victim, 1, 6);
  assert.equal(result.ok, true);
  assert.equal(result.hullDamage, 0, 'the shield took this one');
  assert.ok(result.shieldDamage > 0, 'and it reached a layer');
  const [fact] = recentFacts(state, victim);
  assert.equal(fact.type, 'damage_received');
  assert.equal(fact.sourceId, 1, 'the fact names the player, not nobody');
  assert.equal(fact.magnitude, result.totalApplied, 'the fact weighs everything the hit applied, not the hull share alone');
  kernel.dispose();
});

test('a sensor turn sees one trace snapshot while retaliation sees new hits and ring evictions immediately', () => {
  const state = { tick: 15, combat: { trace: { capacity: 3 } } };
  const ports = { state };
  const read = id => aiPorts._recentEventsFor.call(ports, { id }, state.tick).map(e => e.magnitude);
  const hit = (targetId, applied) => appendCombatTrace(state.combat, state.tick, 'damage.routed',
    { targetId, applied, actorId: applied });

  hit(2, 4);
  hit(1, 5);
  hit(2, 6);
  assert.deepEqual(read(1), [5]);
  hit(2, 7);
  assert.equal(recentlyDamagedBy(state, 2, 7), true);
  assert.equal(recentlyDamagedBy(state, 2, 4), false);
  assert.deepEqual(read(2), [4, 6]);

  state.tick++;
  assert.deepEqual(read(2), [6, 7]);
  hit(2, 8);
  hit(2, 9);
  state.tick++;
  assert.deepEqual(read(2), [7, 8, 9]);
  assert.deepEqual(read(1), []);
});
