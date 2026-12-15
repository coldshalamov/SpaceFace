// Carry producer (Plow): capture, hold and the overweight passive push stamp
// nothing; a Swarm-Flame launch stamps each body with its own carry snapshot,
// travelled through the real tickPlow -> launchPlow path and physics queue.
import test from 'node:test';
import assert from 'node:assert/strict';

import { tickPlow, launchPlow } from '../src/systems/plow.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { readRecentImpulseProvenance } from '../src/combat/impulseKernel.js';
import { FIELD_DEFS } from '../src/data/fields.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { physics } from '../src/core/physics.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';

const rock = (id, x, z, mass) => ({ id, type: 'asteroid', alive: true, collides: true,
  pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 8, mass, data: {},
  physicsBody: { schemaVersion: 1, dynamic: true, mass, radius: 8, inertiaY: 512,
    shape: 'ball', material: 'rock', ccd: true } });
const queued = (body) => (consumePhysicsCommand(body)?.impulses || []).map((i) => ({ ...i }));

test('Plow launch stamps independent Swarm-Flame carry on each captured body', () => {
  const player = { id: 1, type: 'ship', alive: true, collides: true, radius: 12, mass: 20,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, data: {},
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 20, radius: 12, inertiaY: 512,
      shape: 'capsule', material: 'ship', ccd: true } };
  const a = rock(2, 70, -10, 20), b = rock(3, 80, 10, 30);
  const heavy = rock(4, 90, 0, FIELD_DEFS.cone.plow.maxMass + 500);
  const bodies = [player, a, b, heavy];
  const state = { tick: 10, simTime: 10 / 60, playerId: 1, entityList: bodies,
    entities: new Map(bodies.map((e) => [e.id, e])),
    run: { ruleset: 'swarm', pilot: { nodes: ['gunner_flame', 'gunner_flame', 'bruiser_knockback'] } } };
  const rt = {};
  const tick = () => tickPlow({ state, rt, player, dt: 1 / 60, helpers: {}, bus: null });

  // Capture tick: both light rocks aboard, the overweight one shoved aside, nothing stamped.
  assert.equal(tick(), 2);
  assert.deepEqual(rt.plow.held.map((r) => r.id).sort((p, q) => p - q), [2, 3]);
  assert.equal(a.carry, undefined, 'capture stamps no carry');
  assert.equal(b.carry, undefined, 'capture stamps no carry');
  assert.ok(queued(heavy).some((i) => i.provenance === 'plow_push'), 'overweight body is passively pushed');
  assert.equal(heavy.carry, undefined, 'the passive push stamps no carry');

  // Hold tick: the pocket spring works through the queue, still no stamp.
  state.tick = 11; state.simTime = 11 / 60;
  assert.equal(tick(), 2, 'both bodies stay held');
  for (const body of [a, b]) {
    assert.equal(body.carry, undefined, 'holding stamps no carry');
    assert.ok(queued(body).some((i) => i.provenance === 'plow_hold'), 'pocket spring holds it');
  }

  // Launch tick: real launch impulse, distinct provenance, independent carry per body.
  state.tick = 12; state.simTime = 12 / 60;
  assert.equal(launchPlow({ state, rt, player, bus: null }), 2);
  assert.equal(rt.plow.held.length, 0);
  const launched = [a, b].map((body) => {
    assert.equal(body.carry?.flame, 2, 'Swarm Flame rank 2 travels with the body');
    assert.equal(body.carry?.expiresTick, 12 + 240, 'carry lasts four seconds');
    const imp = queued(body).find((i) => i.provenance === 'plow_launch');
    assert.ok(imp, 'launch queues a real physics impulse');
    assert.ok(Math.abs(Math.hypot(imp.x, imp.z) / body.mass - FIELD_DEFS.cone.plow.launchSpeed) < 1e-6,
      'launch delta-v is the authored launch speed');
    const rec = readRecentImpulseProvenance(body, state.tick);
    assert.equal(rec?.tag, 'plow_launch');
    assert.equal(rec?.actorId, player.id);
    assert.equal(rec?.by, player.id);
    return { body, imp, rec };
  });
  const [first, second] = launched;
  assert.notStrictEqual(first.rec, second.rec, 'distinct provenance records');
  assert.notStrictEqual(first.rec.impulse, second.rec.impulse, 'distinct provenance impulses');
  assert.notEqual(first.rec.magnitude, second.rec.magnitude, 'each impulse carries its own body mass');
  assert.notStrictEqual(a.carry, b.carry, 'independent carry snapshots');
  assert.equal(heavy.carry, undefined, 'the pushed-aside body never gains carry');
});

test('Plow reach: conjurer_wide_bore takes a rock at 300, but nothing beyond 374', () => {
  const cast = (nodes, x) => {
    const player = { id: 1, type: 'ship', alive: true, collides: true, radius: 12, mass: 20,
      pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, data: {},
      physicsBody: { schemaVersion: 1, dynamic: true, mass: 20, radius: 12, inertiaY: 512,
        shape: 'capsule', material: 'ship', ccd: true } };
    const target = rock(2, x, 0, 20);
    const bodies = [player, target];
    const state = { tick: 10, simTime: 10 / 60, playerId: 1, entityList: bodies,
      entities: new Map(bodies.map((e) => [e.id, e])),
      run: { ruleset: 'swarm', pilot: { nodes } } };
    const rt = {};
    return { state, rt, player, target, args: { state, rt, player, dt: 1 / 60, helpers: {}, bus: null } };
  };

  // Wide Bore stretches the wedge to originGap + 260 * 1.4 = 374: a rock at 300 is captured,
  // stays held on the next tick, and launches through the ordinary cast path.
  const wide = cast(['conjurer_wide_bore'], 300);
  assert.equal(tickPlow(wide.args), 1, 'wide bore captures at 300');
  assert.deepEqual(wide.rt.plow.held.map((r) => r.id), [2]);
  wide.state.tick = 11; wide.state.simTime = 11 / 60;
  assert.equal(tickPlow(wide.args), 1, 'captured rock stays held on the next tick');
  assert.deepEqual(wide.rt.plow.held.map((r) => r.id), [2]);
  wide.state.tick = 12; wide.state.simTime = 12 / 60;
  assert.equal(launchPlow(wide.args), 1, 'captured rock launches');
  assert.equal(wide.rt.plow.held.length, 0);
  assert.ok(queued(wide.target).some((i) => i.provenance === 'plow_launch'), 'launch queues a real impulse');

  // Without the node the authored reach is 270, so 300 misses.
  const bare = cast([], 300);
  assert.equal(tickPlow(bare.args), 0, 'without the node 300 is out of reach');

  // Beyond the scaled 374 reach, even Wide Bore misses.
  const beyond = cast(['conjurer_wide_bore'], 400);
  assert.equal(tickPlow(beyond.args), 0, 'beyond 374 misses even with wide bore');
});

test('a powered scoop fires two distinct rocks into two ships with one ignition each', async t => {
  const sim = createSimulation({ seed: 341, systems: [combat, collisionConsequences] });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  const kernel = registry.get('combat').ensureKernel();
  state.mode = 'flight';
  state.tick = 10;
  state.run = { ruleset: 'swarm', pilot: { nodes: ['gunner_flame'] } };
  const ship = (x, z, team) => sim.spawn({ type: 'ship', pos: { x, z }, team, mass: 30, radius: 8,
    hull: 2000, hullMax: 2000, shield: 0, armorHp: 0, data: {}, physicsBody: {
      schemaVersion: 1, dynamic: true, mass: 30, radius: 8, inertiaY: 1000, shape: 'ball',
      material: 'ship', useMeasuredSkin: false, ccd: true,
    } });
  const player = ship(0, 0, 0);
  state.playerId = player.id;
  const missiles = [-18, 18].map(z => sim.spawn(rock(undefined, 85, z, 22)));
  const targets = [-18, 18].map(z => ship(166, z, 1));
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  t.after(() => owner.dispose());
  const producer = Object.assign(Object.create(physics), { bus, registry, _sg02: owner,
    _pairMaterialScratch: {}, _sg02ImpactOptionsScratch: {} });
  owner.syncFromEntities(state.entityList);
  const strikes = [];
  bus.on('combat:damage', e => {
    if (e.origin?.kind === 'collision' && e.attackerId === player.id) strikes.push(e.targetId);
  });
  const args = { state, rt: {}, player, bus, helpers: sim.helpers, dt: SIM_DT };
  assert.equal(tickPlow(args), 2);
  assert.equal(launchPlow(args), 2);
  assert.deepEqual(args.rt.plow.ejectedIds.slice().sort(), missiles.map(e => e.id).sort());
  for (let i = 0; i < 30; i++) {
    state.tick++;
    state.simTime = state.tick * SIM_DT;
    owner.step(SIM_DT, state.tick);
    producer._emitSg02ContactImpacts(state);
    bus.flush();
    registry.get('collisionConsequences').update(SIM_DT, state);
    for (const target of targets) {
      const rt = state.combat.entities[target.id];
      if (rt) kernel.statuses.advance(target, rt, kernel.routeDamage);
    }
  }
  for (const target of targets) {
    assert.equal(strikes.filter(id => id === target.id).length, 1);
    const fire = state.combat.entities[target.id]?.statuses?.status_burning;
    assert.equal(fire?.stacks, 1);
    assert.equal(fire.attackerId, player.id);
  }
});
