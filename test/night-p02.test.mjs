// P02: one synchronization entry per body (normalized body + resolved spec + measured
// thruster authority), validated by body identity AND occupant life. Before this change
// the three entity-keyed caches were life-blind: a pooled entity object restamped for a
// new occupant (stampOccupantGeneration, the ordinary spawn producer) that retained its
// physicsBody object inherited the prior life's normalized body and resolved spec —
// including a stale rock-substance restitution in spec.contact — because neither cache
// key included occupantGeneration, unlike queuedForLife commands and sg02's roster
// binding in the same live route. The respawn assertions below fail on the before bytes
// for exactly that reason; the fit/damage/clear assertions pin unchanged behavior.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { allocateEntityId, makeEntity, stampOccupantGeneration } from '../src/core/entity.js';
import { applyRockSubstance, ROCK_SUBSTANCES } from '../src/data/rockSubstances.js';
import {
  clearPhysicsAuthority,
  ensurePhysicsBodySpec,
  measureThrusterAuthority,
  resolvePhysicsBodySpec,
  setThrusterHealth,
  syncDerivedPhysicsMass,
} from '../src/core/physicsAuthority.js';

function spawn(state, spec = {}) {
  const entity = makeEntity({
    id: allocateEntityId(state), type: 'ship', radius: 8, mass: 20,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, alive: true, collides: true, data: {}, ...spec,
  });
  stampOccupantGeneration(state, entity);
  state.entities.set(entity.id, entity);
  state.entityList.push(entity);
  return entity;
}

test('unchanged body: ensure/resolve/measure stay identity-stable in one burst', () => {
  const state = createGameState(2468);
  const ship = spawn(state);
  const body = ensurePhysicsBodySpec(ship);
  const spec = resolvePhysicsBodySpec(ship);
  const authority = measureThrusterAuthority(ship);
  assert.equal(ensurePhysicsBodySpec(ship), body);
  assert.equal(resolvePhysicsBodySpec(ship), spec);
  assert.equal(measureThrusterAuthority(ship), authority);
  assert.equal(resolvePhysicsBodySpec(null), null);
  assert.deepEqual(measureThrusterAuthority(null), { forward: 1, reverse: 1, strafe: 1, yaw: 1 });
});

test('fit mass change and thruster damage invalidate by revision, values preserved', () => {
  const state = createGameState(2469);
  const ship = spawn(state);
  const specBefore = resolvePhysicsBodySpec(ship);
  const authorityBefore = measureThrusterAuthority(ship);

  // The ships derived-stat producer: mass/inertia/radius move together under one revision.
  syncDerivedPhysicsMass(ship, 30, 900, 8);
  const specAfterFit = resolvePhysicsBodySpec(ship);
  assert.notEqual(specAfterFit, specBefore);
  assert.equal(specAfterFit.mass, 30);
  assert.equal(specAfterFit.inertiaY, 900);
  assert.equal(specAfterFit.radius, specBefore.radius);

  // The tactical damage producer: health moves, revision moves, authority is remeasured.
  const damaged = setThrusterHealth(ship, 'drive-port', 0.5);
  assert.equal(damaged.health, 0.5);
  assert.ok(damaged.authority.forward < authorityBefore.forward);
  assert.equal(measureThrusterAuthority(ship), damaged.authority);
  assert.equal(resolvePhysicsBodySpec(ship).mass, 30);
});

test('pooled respawn: a new occupant life must not inherit the prior life body or spec', () => {
  const state = createGameState(2470);
  const rock = spawn(state, {
    type: 'asteroid', radius: 30, physicsBody: { shape: 'ball', dynamic: true, revision: 3 },
  });
  applyRockSubstance(rock.data, 'ice');
  const bodyBefore = ensurePhysicsBodySpec(rock);
  const specBefore = resolvePhysicsBodySpec(rock);
  assert.equal(specBefore.contact.restitution, ROCK_SUBSTANCES.ice.restitution);

  // Destroy + respawn onto the same pooled JS object: the spawn producers restamp the
  // occupant life and stamp the new rock's substance; the physicsBody object is retained.
  // The body revision is unchanged (3), so only the life key can distinguish the lives.
  stampOccupantGeneration(state, rock);
  applyRockSubstance(rock.data, 'slag');

  const bodyAfter = ensurePhysicsBodySpec(rock);
  assert.notEqual(bodyAfter, bodyBefore,
    'a new occupant life must re-derive the normalized body, not inherit the prior life identity');
  const specAfter = resolvePhysicsBodySpec(rock);
  assert.equal(specAfter.contact.restitution, ROCK_SUBSTANCES.slag.restitution,
    'the respawned rock must resolve with its own substance, not the prior occupant restitution');
  // Retained authored values win again on rebuild: collider/mass values are unchanged.
  assert.equal(specAfter.mass, specBefore.mass);
  assert.equal(specAfter.radius, specBefore.radius);
  assert.equal(specAfter.revision, specBefore.revision);
  // Identity-stability holds within the new life.
  assert.equal(ensurePhysicsBodySpec(rock), bodyAfter);
  assert.equal(resolvePhysicsBodySpec(rock), specAfter);
});

test('explicit authority cleanup still drops the normalized identity', () => {
  const state = createGameState(2471);
  const ship = spawn(state);
  const body = ensurePhysicsBodySpec(ship);
  clearPhysicsAuthority(ship);
  assert.notEqual(ensurePhysicsBodySpec(ship), body);
});
