import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { createStatusService } from '../src/combat/statuses.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { SpatialHash } from '../src/core/spatialHash.js';
import { COMBAT_FLAGS } from '../src/data/featureFlags.js';
import { packCombatTable } from '../src/core/combatTable.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';

function body(id, x, type = 'ship') {
  return { id, occupantGeneration: id, type, alive: true, collides: true, team: id === 1 ? 0 : 1,
    pos: { x, z: 0 }, vel: { x: 100, z: 0 }, radius: 10, mass: 20, hull: 1000, hullMax: 1000, data: {},
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 20, radius: 10, inertiaY: 40, shape: 'ball', material: 'ship', ccd: true } };
}
function fixture() {
  COMBAT_FLAGS.weaponImpulseConsequences = true;
  const state = createGameState(17), bus = createBus();
  const bodies = [body(1, -200), body(2, 0, 'asteroid'), body(3, 20), body(4, 60)];
  state.playerId = 1; state.mode = 'flight'; state.tick = 10; state.simTime = 10 / 60;
  state.run = { ruleset: 'swarm', pilot: { nodes: ['gunner_flame', 'gunner_flame', 'bruiser_knockback'] } };
  state.entities = new Map(bodies.map(e => [e.id, e])); state.entityList = bodies;
  state.spatialHash = new SpatialHash(32); state.spatialHash.rebuild(bodies); packCombatTable(state);
  ensureCombatState(state);
  const catalog = createCombatCatalog(), statuses = createStatusService({ state, catalog, bus });
  const kernel = { catalog, statuses, routeDamage: () => ({ ok: true }) };
  const registry = { get: n => n === 'combat' ? { kernel } : null };
  const line = Object.create(tetherGameplay); line.init({ state, bus, registry, helpers: {} });
  const collision = Object.create(collisionConsequences); collision.init({ state, bus, registry, helpers: {} });
  return { state, bus, bodies, line, collision, statuses, registry };
}
function release(h) { h.bus.emit('tether:releaseRated', { targetId: 2, deliberate: true }); }
function advance(h, tick) {
  h.state.tick = tick; h.state.simTime = tick / 60;
  h.collision.update(1 / 60, h.state);
  for (const e of h.bodies) {
    const rt = h.state.combat.entities[e.id];
    if (rt) h.statuses.advance(e, rt, () => ({ ok: true }));
  }
}

test('rope release snapshots ranks; impact lights a wasp and the fire spreads to its neighbour', () => {
  const h = fixture(); release(h);
  assert.deepEqual(h.bodies[1].carry, { flame: 2, knock: 1, pierce: 0, bounce: 0, expiresTick: 250 });
  const impulses = []; h.bus.on('combat:hitstunImpulse', p => impulses.push(p));
  h.bus.emit('physics:impact', { aId: 2, bId: 3, tick: 10, impulse: 2000, dp: 2000,
    pos: { x: 10, z: 0 }, normal: { x: 1, z: 0 }, preSolveClosingSpeed: 100, causalActorId: 1, consequenceKernelVersion: 1 });
  h.bus.flush();
  const hit = impulses.find(p => p.victimId === 3 && p.attackerId === 2);
  assert.ok(hit && hit.deltaV > 0, 'the contact publishes knockback');
  assert.ok(consumePhysicsCommand(h.bodies[2])?.impulses?.length, 'extra knock queues a physical shove');
  for (let tick = 11; tick <= 24; tick++) advance(h, tick);
  assert.ok(h.state.combat.entities[3]?.statuses?.status_burning, 'first wasp burns');
  assert.ok(h.state.combat.entities[4]?.statuses?.status_burning, 'contact spreads the burn');
});

test('carry expires at four seconds or when a thrown body slows', () => {
  const h = fixture(); release(h);
  advance(h, 249); assert.ok(h.bodies[1].carry);
  advance(h, 250); assert.equal(h.bodies[1].carry, undefined);
  release(h); h.bodies[1].vel.x = 0; advance(h, 251);
  assert.equal(h.bodies[1].carry, undefined);
});

test('telekinesis cast stamps caught bodies at release', () => {
  const h = fixture(); h.state.input = { telekinesisEdges: [] };
  const tk = Object.create(telekinesis);
  tk.init({ state: h.state, bus: h.bus, registry: h.registry, helpers: {}, timeEffects: createTimeEffects(h.state) });
  const step = (...edges) => { h.state.tick++; h.state.simTime = h.state.tick / 60; h.state.input.telekinesisEdges = edges; tk.update(1 / 60, h.state); };
  step({ kind: 'right', pressed: true, x: -30, z: -30 });
  step({ kind: 'right', pressed: false, x: 30, z: 30 });
  step({ kind: 'left', pressed: true, x: 0, z: 0 });
  step({ kind: 'left', pressed: false, x: 100, z: 0 });
  assert.equal(h.bodies[1].carry?.flame, 2);
  assert.equal(h.bodies[1].carry?.expiresTick, h.state.tick + 240);
});

