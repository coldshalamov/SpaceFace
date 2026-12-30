// Carry-relay (fh2-carry-relay): flame travels with a transferred blow. A thrown burning
// body ignites its victim on the primary hit; the victim was launched by that impact, so
// ITS next hard impact relays only the remaining burn onward — never a refreshed full
// burn, and never at rest. The relay reuses the status owner's thrown-fire channel
// (relayBurn remaining−1, trace 'status.thrownFire').
//
// Run: node --test test/carry-relay.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { createStatusService } from '../src/combat/statuses.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { rateRelease, tetherGameplay } from '../src/systems/tetherGameplay.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';

function body(id, x, type = 'ship') {
  return { id, occupantGeneration: id, type, alive: true, collides: true, team: id === 1 ? 0 : 1,
    pos: { x, z: 0 }, vel: { x: 100, z: 0 }, radius: 10, mass: 20, hull: 1000, hullMax: 1000, data: {},
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 20, radius: 10, inertiaY: 40, shape: 'ball', material: 'ship', ccd: true } };
}

function fixture() {
  const state = createGameState(17), bus = createBus();
  const bodies = [body(1, -200), body(2, 0, 'asteroid'), body(3, 20), body(4, 60), body(5, 500)];
  state.playerId = 1; state.mode = 'flight'; state.tick = 10; state.simTime = 10 / 60;
  state.run = { ruleset: 'swarm', pilot: { nodes: ['gunner_flame', 'gunner_flame', 'bruiser_knockback'] } };
  state.entities = new Map(bodies.map(e => [e.id, e])); state.entityList = bodies;
  primeCoreRows(state);
  ensureCombatState(state);
  const catalog = createCombatCatalog(), statuses = createStatusService({ state, catalog, bus });
  const kernel = { catalog, statuses, routeDamage: () => ({ ok: true }) };
  const registry = { get: n => n === 'combat' ? { kernel } : null };
  const line = Object.create(tetherGameplay); line.init({ state, bus, registry, helpers: {} });
  const collision = Object.create(collisionConsequences); collision.init({ state, bus, registry, helpers: {} });
  // The combat kernel subscribes the status owner's thrown-fire channel to the same event
  // (kernel.js); this fixture's fake kernel mirrors that one wiring line.
  bus.on('physics:impact', (p) => statuses.onThrownImpact(p));
  bus.emit('tether:latched', { targetId: 2 });
  bus.emit('tether:releaseRated', rateRelease(state, 2, { deliberate: true }));
  return { state, bus, bodies, collision, statuses };
}

function advance(h, tick) {
  h.state.tick = tick; h.state.simTime = tick / 60;
  h.collision.update(1 / 60, h.state);
  for (const e of h.bodies) {
    const rt = h.state.combat.entities[e.id];
    if (rt) h.statuses.advance(e, rt, () => ({ ok: true }));
  }
}

function impact(h, aId, bId, tick) {
  h.state.tick = tick; h.state.simTime = tick / 60;
  h.bus.emit('physics:impact', { aId, bId, tick, impulse: 2000, dp: 2000,
    pos: { x: 10, z: 0 }, normal: { x: 1, z: 0 }, preSolveClosingSpeed: 100,
    causalActorId: 1, consequenceKernelVersion: 1,
    aGeneration: aId, bGeneration: bId });
}

const burning = (h, id) => h.state.combat.entities[id]?.statuses?.status_burning;

test('the launched victim relays only the remaining burn to its own impact', () => {
  const h = fixture();
  const [, , wasp3, wasp4] = h.bodies;
  assert.equal(h.bodies[1].carry.flame, 2, 'the thrown rock carries flame rank 2');
  impact(h, 2, 3, 10);
  advance(h, 11);
  const first = burning(h, 3);
  assert.ok(first, 'the primary victim burns');
  assert.equal(first.attackerId, 1);

  impact(h, 3, 4, 12);
  advance(h, 13);
  const relayed = burning(h, 4);
  assert.ok(relayed, 'the launched victim relays fire on its impact');
  assert.equal(relayed.expiresTick, first.expiresTick,
    'the relay passes only the remaining duration — expiry matches the primary burn');
  assert.equal(relayed.attackerId, 1, 'the lineage keeps the original attacker');
});

test('a hull that caught fire but stayed at rest relays nothing', () => {
  const h = fixture();
  const wasp3 = h.bodies[2], wasp5 = h.bodies[4];
  impact(h, 2, 3, 10);
  advance(h, 11);
  assert.ok(burning(h, 3), 'the victim burns');
  wasp3.vel = { x: 0, z: 0 };
  impact(h, 3, 5, 12);
  advance(h, 13);
  assert.equal(burning(h, 5), undefined, 'a resting burning hull does not relay by touch');
});

test('repeated touches never refresh the lineage past the primary expiry', () => {
  const h = fixture();
  impact(h, 2, 3, 10);
  advance(h, 11);
  const first = burning(h, 3);
  impact(h, 3, 4, 12);
  advance(h, 13);
  assert.equal(burning(h, 4).expiresTick, first.expiresTick);
  impact(h, 3, 4, 20);
  advance(h, 21);
  assert.equal(burning(h, 4).expiresTick, first.expiresTick,
    'a second touch from the same source cannot extend the burn');
});

test('the relay chains: a twice-launched hull passes the same remaining burn on', () => {
  const h = fixture();
  impact(h, 2, 3, 10);
  advance(h, 11);
  const firstExpiry = burning(h, 3).expiresTick;
  impact(h, 3, 4, 12);
  advance(h, 13);
  impact(h, 4, 5, 14);
  advance(h, 15);
  const third = burning(h, 5);
  assert.ok(third, 'the second relay lands');
  assert.equal(third.expiresTick, firstExpiry, 'each hop spends the same remaining lineage, never a fresh burn');
});
