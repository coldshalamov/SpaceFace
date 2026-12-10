// The Tumbler bowling-ball lesson is earned by a flung HULL, not a kicked rock. A
// Tumbler-stamped asteroid that kills must not speak "A tumbling hull is a bowling ball"
// or spend firstTumblerKill; neither may a ship kill whose impactor generation no longer
// matches the body now holding that id. A Tumbler-flung drone with its generation intact
// earns the lesson exactly once. Driven through the real entity:killed event into the
// onboarding owner with real impulse-provenance records on the impactor bodies (the
// boot shape of test/swarm-tumbler-card.test.mjs), via the impactor-lookup branch: the
// payloads carry no presentation.impactLink, so only the lookup can earn the line.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { onboarding } from '../src/systems/onboarding.js';

const TUMBLER_ID = 'wpn_tumbler_m';
const LINE = 'A tumbling hull is a bowling ball. Aim the knock at the pack.';

function boot() {
  const state = createGameState(7);
  state.onboarding = { active: false, finished: true };
  if (!state.player.hints) state.player.hints = {};
  state.tick = 100;
  state.simTime = 100 / 60;
  state.run = { kind: 'survival', phase: 'combat', wave: 5 };
  const bus = createBus();
  const seen = [];
  bus.on('hud:firstUse', (p) => seen.push(p));
  const system = Object.create(onboarding);
  system.init({ state, bus, helpers: {} });
  return { state, bus, seen };
}

function putEntity(state, entity) {
  if (state.entities instanceof Map) state.entities.set(entity.id, entity);
  else state.entities[entity.id] = entity;
  if (Array.isArray(state.entityList)) state.entityList.push(entity);
  return entity;
}

function stampTumbler(entity, playerId) {
  recordImpulseProvenance(entity, {
    actorId: playerId, weaponId: TUMBLER_ID, tag: 'tumbler_gravity_bolt',
    appliedTick: 90, magnitude: 900,
  });
  return entity;
}

// The kill receipt combat.js emits, minus presentation.impactLink: killerId the credited
// player, impactorId/impactorGeneration the body the victim struck (generation as stamped
// at contact), cause from the surface the victim struck.
function impactorKill(state, { victimId, impactor, generation, cause }) {
  return {
    id: victimId, killerId: state.playerId, type: 'ship',
    pos: { x: 120, z: 0 }, mass: 16, radius: 12, capital: false,
    factionId: null, factionLawful: false, bountyCr: 0, lootTableId: null,
    victimClass: 'ship', targetHostileToPlayer: true, baseKind: null,
    impactorId: impactor.id, impactorGeneration: generation,
    presentation: { version: 1, cause, playerCaused: true },
  };
}

test('a Tumbler-kicked rock or a stale-generation hull never spends the bowling-ball lesson; a flung drone earns it once', () => {
  const { state, bus, seen } = boot();

  const rock = stampTumbler(putEntity(state, {
    id: 901, type: 'asteroid', occupantGeneration: 501, alive: true, pos: { x: 60, z: 0 }, vel: { x: 180, z: 0 }, data: {},
  }), state.playerId);
  const staleShip = stampTumbler(putEntity(state, {
    id: 902, type: 'ship', occupantGeneration: 502, alive: true, pos: { x: -60, z: 0 }, vel: { x: 180, z: 0 }, data: {},
  }), state.playerId);
  const flungDrone = stampTumbler(putEntity(state, {
    id: 903, type: 'drone', occupantGeneration: 503, alive: true, pos: { x: 0, z: 80 }, vel: { x: 180, z: 0 }, data: {},
  }), state.playerId);

  // The rock the Tumbler kicked kills: not a hull lesson, and it must not spend the line.
  bus.emit('entity:killed', impactorKill(state, {
    victimId: 801, impactor: rock, generation: 501, cause: 'terrain_collision',
  }));
  assert.equal(seen.length, 0, 'a Tumbler-kicked asteroid kill stays quiet');
  assert.equal(state.player.hints.firstTumblerKill || false, false, 'the rock kill does not spend the lesson');

  // The same ship id, a later occupant: the kill's generation (999) is not the generation
  // of the body now holding id 902 (502), so the stamp on this body proves nothing.
  bus.emit('entity:killed', impactorKill(state, {
    victimId: 802, impactor: staleShip, generation: 999, cause: 'ship_collision',
  }));
  assert.equal(seen.length, 0, 'a stale-generation impactor stays quiet');
  assert.equal(state.player.hints.firstTumblerKill || false, false, 'the stale kill does not spend the lesson');

  // A drone the Tumbler knocked loose, generation intact: the flung hull earns the lesson.
  bus.emit('entity:killed', impactorKill(state, {
    victimId: 803, impactor: flungDrone, generation: 503, cause: 'ship_collision',
  }));
  assert.equal(seen.length, 1, 'the flung drone speaks the lesson');
  assert.equal(seen[0].verbId, 'firstTumblerKill');
  assert.equal(seen[0].text, LINE);
  assert.equal(state.player.hints.firstTumblerKill, true);

  bus.emit('entity:killed', impactorKill(state, {
    victimId: 804, impactor: flungDrone, generation: 503, cause: 'ship_collision',
  }));
  assert.equal(seen.length, 1, 'the lesson fires once per save');
});
