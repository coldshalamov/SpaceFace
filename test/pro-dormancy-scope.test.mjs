import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SYSTEM_ACTIVITY_SCOPE,
  SYSTEM_ACTIVITY_SCOPES,
  NEAR_PLAYER_ACTIVITY_RADIUS_WU,
  getSystemActivityScope,
  getSystemActivityRadius,
  isSystemScopeActive,
  isActivityScopeActive,
} from '../src/core/activityScheduler.js';
import { PRODUCTION_INIT_ORDER } from '../src/runtime/authoritativeSystemManifest.js';
import { SIM_TIER } from '../src/world/activityClassification.js';
import * as activityManager from '../src/core/worldActivityManager.js';

function flightState() {
  return {
    mode: 'flight',
    tick: 60,
    simTime: 1,
    world: { currentSectorId: 'sector_a' },
    playerId: 1,
    entities: new Map([[1, { id: 1, isPlayer: true, pos: { x: 100, z: -40 } }]]),
  };
}

test('each registered system has one valid spatial scope; unknown IDs remain global', () => {
  const registered = new Set(PRODUCTION_INIT_ORDER);
  assert.deepEqual(new Set(Object.keys(SYSTEM_ACTIVITY_SCOPES)), registered);
  assert.equal(Object.keys(SYSTEM_ACTIVITY_SCOPES).length, registered.size);
  const scopes = new Set(['global', 'sector', 'near-player', 'entity-tier']);
  for (const id of registered) assert.ok(scopes.has(getSystemActivityScope(id)), id);
  for (const id of ['futureOwner', '__proto__', 'constructor', '', undefined]) {
    assert.equal(getSystemActivityScope(id), 'global');
    assert.equal(isSystemScopeActive(flightState(), id, { sectorId: 'sector_b' }), true);
  }
  assert.ok(Object.isFrozen(SYSTEM_ACTIVITY_SCOPES));
  assert.ok(Object.isFrozen(SYSTEM_ACTIVITY_SCOPE));
});

test('runtime aliases resolve the same declaration and the activity authority exposes it', () => {
  for (const [alias, canonical] of [
    ['ai', 'aiSlot'], ['tacticalAI', 'aiSlot'], ['flight', 'flightSlot'],
    ['moralTrap', 'moralTrapSystem'], ['v2Flavor', 'v2FlavorRuntime'],
  ]) {
    assert.equal(getSystemActivityScope(alias), getSystemActivityScope(canonical));
    assert.equal(Object.hasOwn(SYSTEM_ACTIVITY_SCOPES, alias), false);
  }
  assert.equal(activityManager.SYSTEM_ACTIVITY_SCOPES, SYSTEM_ACTIVITY_SCOPES);
  assert.equal(activityManager.isSystemScopeActive, isSystemScopeActive);
});

test('input, flight, weapons, collisions, physics, the clock and save remain global', () => {
  const state = flightState();
  for (const id of ['input', 'flight', 'weapons', 'collisionConsequences', 'physics', 'worldClock', 'save']) {
    assert.equal(getSystemActivityScope(id), 'global', id);
    assert.equal(isSystemScopeActive(state, id, {
      sectorId: 'sector_b', entity: { id: 2, pos: { x: 90000, z: 90000 } },
    }), true, id);
  }
});

test('sector scope tracks the current sector without mutating its owner or world', () => {
  const state = flightState();
  const owner = { sectorId: 'sector_a', elapsed: 0 };
  const initial = structuredClone(state);
  assert.equal(isSystemScopeActive(state, 'fieldDepletion', owner), true);
  assert.equal(isSystemScopeActive(state, 'fieldDepletion', { sectorId: 'sector_b' }), false);
  assert.deepEqual(state, initial);
  assert.deepEqual(owner, { sectorId: 'sector_a', elapsed: 0 });
  state.world.currentSectorId = 'sector_b';
  assert.equal(isSystemScopeActive(state, 'fieldDepletion', owner), false);
  assert.equal(isSystemScopeActive(state, 'fieldDepletion', { sectorId: 'sector_b' }), true);
});

test('near-player scope includes the exact 3000 WU XZ boundary and honors an authored radius', () => {
  const state = flightState();
  assert.equal(NEAR_PLAYER_ACTIVITY_RADIUS_WU, 3000);
  assert.equal(getSystemActivityRadius('massSignature'), 3000);
  const entity = { id: 2, pos: { x: 1900, y: 90000, z: 2360 } };
  assert.equal(isActivityScopeActive(state, 'near-player', { entity }), true);
  entity.pos.x += 0.01;
  assert.equal(isActivityScopeActive(state, 'near-player', { entity }), false);
  entity.pos = { x: 180, z: -40 };
  assert.equal(getSystemActivityRadius('massSignature', 80), 80);
  assert.equal(isActivityScopeActive(state, 'near-player', { entity, radius: 80 }), true);
  entity.pos.x += 0.01;
  assert.equal(isActivityScopeActive(state, 'near-player', { entity, radius: 80 }), false);
  assert.equal(isActivityScopeActive(state, 'near-player', {
    entity: { id: 3, pos: { x: 100, z: -40 } }, sectorId: 'sector_b',
  }), false);
});

test('incomplete sector and spatial context stays awake rather than losing fidelity', () => {
  const state = flightState();
  assert.equal(isSystemScopeActive(null, 'fieldDepletion', { sectorId: 'sector_b' }), true);
  assert.equal(isSystemScopeActive({}, 'fieldDepletion', { sectorId: 'sector_b' }), true);
  assert.equal(isSystemScopeActive(state, 'fieldDepletion'), true);
  assert.equal(isActivityScopeActive(state, 'near-player'), true);
  assert.equal(isActivityScopeActive(state, 'near-player', { entity: { pos: { x: NaN, z: 0 } } }), true);
  state.entities.clear();
  assert.equal(isActivityScopeActive(state, 'near-player', { entity: { pos: { x: 90000, z: 0 } } }), true);
});

test('explicit sector membership wins over a travelling entity home sector', () => {
  const state = flightState();
  const entity = { id: 2, sectorId: 'sector_a', homeSectorId: 'sector_b' };
  assert.equal(isSystemScopeActive(state, 'fieldDepletion', { entity }), true);
  assert.equal(isSystemScopeActive(state, 'fieldDepletion', { entity, sectorId: 'sector_b' }), false);
  assert.equal(isSystemScopeActive(state, 'fieldDepletion', {
    entity: { id: 2, data: { sectorId: 'sector_a', homeSectorId: 'sector_b' } },
  }), true);
});

test('entity-tier scope respects existing S2/S3/S4 shelving and exact pins', () => {
  const state = flightState();
  const entity = { id: 2, activity: { simTier: SIM_TIER.S0_EXACT, pinnedExact: false } };
  for (const tier of [SIM_TIER.S0_EXACT, SIM_TIER.S1_NEAR]) {
    entity.activity.simTier = tier;
    assert.equal(isSystemScopeActive(state, 'tacticalAI', { entity }), true);
  }
  for (const tier of [SIM_TIER.S2_ABSTRACT, SIM_TIER.S3_DORMANT, SIM_TIER.S4_AGGREGATE]) {
    entity.activity.simTier = tier;
    assert.equal(isSystemScopeActive(state, 'tacticalAI', { entity }), false);
    entity.activity.pinnedExact = true;
    assert.equal(isSystemScopeActive(state, 'tacticalAI', { entity }), true);
    entity.activity.pinnedExact = false;
  }
  entity.id = state.playerId;
  assert.equal(isSystemScopeActive(state, 'tacticalAI', { entity }), true);
});

test('Swarm retains every scoped owner including a survival run launched in flight mode', () => {
  const state = flightState();
  const dormant = {
    id: 2, pos: { x: 90000, z: 0 },
    activity: { simTier: SIM_TIER.S3_DORMANT, pinnedExact: false },
  };
  const options = { sectorId: 'sector_b', entity: dormant };
  for (const swarm of [
    { mode: 'swarm' },
    { mode: 'flight', run: { kind: 'survival', phase: 'active' } },
  ]) {
    Object.assign(state, swarm);
    for (const id of Object.keys(SYSTEM_ACTIVITY_SCOPES)) {
      assert.equal(isSystemScopeActive(state, id, options), true, id);
    }
  }
  state.run.phase = 'inactive';
  assert.equal(isSystemScopeActive(state, 'fieldDepletion', options), false);
});
