import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { LAGRANGE_CORE } from '../src/data/lagrangeLevel.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { ensureSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { isLagrangeSlingshot } from '../src/systems/lagrangeCrucible.js';

function setup(type = 'asteroid', speed = 500) {
  const state = createGameState(42), bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, mass: 10 };
  state.entities.set(1, player); state.entityList.push(player); state.playerId = 1;
  const ctx = { state, bus, helpers: {} };
  runSession.init(ctx); survivalRun.init(ctx); swarmArena.init(ctx);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: 42, arenaId: 'lagrange_crucible' });
  state.run.phase = 'active'; state.mode = 'flight';
  const level = ensureSwarmSpaceLevel(state);
  const body = type === 'player' ? player : { id: 2, type, alive: true, pos: {}, vel: {}, mass: 10 };
  if (body !== player) { state.entities.set(2, body); state.entityList.push(body); }
  const events = []; bus.on('lagrange:slingshot', e => events.push(e));
  const sample = (angle, radius = 600, radial = false) => {
    const x = Math.cos(angle), z = Math.sin(angle);
    body.pos = { x: level.at.x + LAGRANGE_CORE.x + radius * x, z: level.at.z + LAGRANGE_CORE.z + radius * z };
    body.vel = radial ? { x: -speed*x, z: -speed*z } : { x: -speed*z, z: speed*x };
    state.tick++; state.simTime += 1/60; swarmArena.update();
  };
  return { state, body, sample, events };
}
function pass(h, radial = false) {
  for (const angle of [0, .25, .5, .75, 1]) h.sample(angle, 600, radial);
  h.sample(1, 760, radial);
}

test('the live room launches a tangential body once per pass and marks it for three seconds', () => {
  const h = setup(); pass(h);
  const impulse = consumePhysicsCommand(h.body).impulses[0];
  assert.ok(Math.abs(Math.hypot(impulse.x, impulse.z) / h.body.physicsBody.mass - 300) < 1e-6);
  assert.equal(h.events.length, 1); assert.equal(h.events[0].entityId, h.body.id);
  assert.ok(isLagrangeSlingshot(h.body, h.state.simTime + 2.9));
  assert.equal(isLagrangeSlingshot(h.body, h.state.simTime + 3.1), false);
  h.sample(1, 800); assert.equal(consumePhysicsCommand(h.body), null);
  pass(h); assert.equal(consumePhysicsCommand(h.body).impulses.length, 1); assert.equal(h.events.length, 2);
  swarmArena.destroy();
});

test('radial falls get no boost and player and loose-body speeds respect their caps', () => {
  let h = setup(); pass(h, true); assert.equal(consumePhysicsCommand(h.body), null); swarmArena.destroy();
  for (const [kind, cap] of [['player', 900], ['asteroid', 1400]]) {
    h = setup(kind, cap * .8); pass(h);
    const impulse = consumePhysicsCommand(h.body).impulses[0];
    assert.ok(Math.abs(Math.hypot(h.body.vel.x + impulse.x / h.body.physicsBody.mass, h.body.vel.z + impulse.z / h.body.physicsBody.mass) - cap) < 1e-6);
    swarmArena.destroy();
  }
});

import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { COMBAT_FLAGS } from '../src/data/featureFlags.js';

test('a launched rock routes its impact through combat as thrown mass', () => {
  const h = setup(); pass(h);
  const victim = { id: 9, type: 'ship', alive: true, team: 2, pos: { ...h.body.pos },
    vel: { x: 0, z: 0 }, radius: 8, mass: 10, hull: 1, hullMax: 100, shield: 0, data: {} };
  h.state.entities.set(victim.id, victim); h.state.entityList.push(victim);
  const bus = swarmArena.bus, kills = [];
  bus.on('entity:killed', payload => kills.push(payload));
  const combatOwner = Object.create(combat);
  combatOwner.init({ state: h.state, bus, helpers: {}, registry: { get() { return null; } } });
  const collisions = Object.create(collisionConsequences);
  const previous = COMBAT_FLAGS.weaponImpulseConsequences;
  COMBAT_FLAGS.weaponImpulseConsequences = true;
  try {
    collisions.init({ state: h.state, bus, registry: { get(name) { return name === 'combat' ? combatOwner : null; } } });
    bus.emit('physics:impact', { consequenceKernelVersion: 1, tick: h.state.tick,
      aId: victim.id, bId: h.body.id, impulse: 5000, preSolveClosingSpeed: 500,
      pos: { ...victim.pos }, normal: { x: 1, z: 0 } });
    assert.equal(kills.length, 1);
    assert.equal(kills[0].presentation.cause, 'body_collision');
  } finally { collisions.destroy(); swarmArena.destroy(); COMBAT_FLAGS.weaponImpulseConsequences = previous; }
});

