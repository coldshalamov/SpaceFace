import test from 'node:test';
import assert from 'node:assert/strict';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { physics } from '../src/core/physics.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { COMBAT_FLAGS } from '../src/data/featureFlags.js';

function body(id, x, mass, vx = 0, dynamic = true) {
  return { id, occupantGeneration: id, type: 'asteroid', alive: true, collides: true,
    pos: { x, z: 0 }, vel: { x: vx, z: 0 }, radius: 2, mass, hull: 1000, hullMax: 1000, data: {},
    physicsBody: { schemaVersion: 1, dynamic, mass, radius: 2, inertiaY: mass * 2, shape: 'ball', material: 'rock', ccd: true } };
}
async function scene(nodes, bodies) {
  const state = createGameState(17), bus = createBus();
  state.tick = 10; state.mode = 'flight'; state.playerId = 99;
  state.run = { ruleset: 'swarm', pilot: { nodes } };
  state.entities = new Map(bodies.map(e => [e.id, e])); state.entityList = bodies;
  const line = Object.create(tetherGameplay);
  line.init({ state, bus, registry: { get: () => null }, helpers: {} });
  bus.emit('tether:releaseRated', { targetId: bodies[0].id, deliberate: true });
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  owner.syncFromEntities(bodies);
  return { state, owner, line, bus };
}

test('a released piercing rock passes two light bodies and collides with a heavy one', async () => {
  const bodies = [body(1, 0, 20, 100), body(2, 12, 10), body(3, 24, 10), body(4, 36, 200)];
  bodies[1].type = bodies[2].type = 'ship';
  const h = await scene(['gunner_pierce', 'gunner_pierce'], bodies);
  COMBAT_FLAGS.weaponImpulseConsequences = true;
  ensureCombatState(h.state);
  recordImpulseProvenance(bodies[0], { actorId: 99, weaponId: 'massline', tag: 'massline_whip', appliedTick: 10, magnitude: 2000 });
  const damage = [];
  const kernel = { catalog: createCombatCatalog(), routeDamage: p => { damage.push(p); return { ok: true }; } };
  const consequence = Object.create(collisionConsequences);
  const registry = { get: name => name === 'combat' ? { kernel } : null };
  consequence.init({ state: h.state, bus: h.bus, registry, helpers: {} });
  const producer = Object.assign(Object.create(physics), { bus: h.bus,
    _pairMaterialScratch: { impactScale: 1, restitution: 0.3, tangentDamping: 0.1 },
    _sg02ImpactOptionsScratch: { normal: { x: 0, z: 0 } } });
  const hits = [];
  try {
    let expectedSpeed = null;
    for (let tick = 11; tick < 70; tick++) {
      h.owner.step(1 / 60, tick);
      if (expectedSpeed != null) {
        assert.ok(Math.abs(h.owner.records.get(1).body.linvel().x - expectedSpeed) < 1, 'each pass costs 20% speed');
        expectedSpeed = null;
      }
      h.state.tick = tick; h.state.simTime = tick / 60;
      const fresh = h.owner.drainContactImpacts();
      for (const receipt of fresh) producer._emitOneSg02Impact(h.state, receipt, consequence);
      for (const hit of fresh) {
        if (hit.aId === 1 && (hit.bId === 2 || hit.bId === 3)) {
          expectedSpeed = hit.bId === 2 ? 80 : 64;
        }
      }
      hits.push(...fresh);
    }
    const rock = h.owner.records.get(1).body;
    assert.ok(rock.translation().x > 24, 'rock passes both light bodies');
    assert.ok(rock.translation().x < 36, 'heavy body stops the rock');
    assert.ok(hits.some(r => r.aId === 1 && r.bId === 2 && r.impulse > 0));
    assert.ok(hits.some(r => r.aId === 1 && r.bId === 3 && r.impulse > 0));
    assert.ok(hits.some(r => r.aId === 1 && r.bId === 4 && r.impulse > 0));
    assert.ok(damage.some(p => p.targetId === 2), 'first hull receives collision damage');
    assert.ok(damage.some(p => p.targetId === 3), 'second hull receives collision damage');
  } finally { consequence.destroy(); h.owner.dispose(); }
});

test('bounce rank gives a released rock one reflection', async () => {
  const bodies = [body(1, 0, 20, 100), body(2, 16, 1000, 0, false)];
  const h = await scene(['gunner_bounce'], bodies);
  try {
    let reflected = false;
    for (let tick = 11; tick < 35; tick++) {
      h.owner.step(1 / 60, tick);
      h.owner.drainContactImpacts();
      if (h.owner.records.get(1).body.linvel().x < -1) reflected = true;
    }
    assert.ok(reflected);
    assert.equal(bodies[0].carry.bounce, 0);
  } finally { h.owner.dispose(); }
});
