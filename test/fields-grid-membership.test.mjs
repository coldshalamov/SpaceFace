import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { mulberry32 } from '../src/core/rng.js';
import { queryStepRadius } from '../src/core/spatialQuery.js';
import { sampleFieldAcceleration } from '../src/core/fields/fieldKernel.js';
import { fieldBodyProfile } from '../src/core/fields/fieldReadModel.js';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { loadScenarioContract } from '../src/sim/runtime/simScenarioDriver.js';

test('the step grid returns the old radius membership in body id order', () => {
  const sim = createSimulation({ systems: [] });
  const { state } = sim;
  const rng = mulberry32(47);
  const range = (span) => (rng() - 0.5) * span;
  state.mode = 'flight';
  for (let i = 0; i < 480; i++) {
    sim.spawn({ type: 'asteroid', collides: true, radius: 5, pos: { x: range(2400), z: range(2400) } });
  }
  sim.spawn({ type: 'asteroid', collides: true, radius: 5, pos: { x: 50_000, z: -50_000 } });
  state.spatialHash.rebuild(state.entityList);
  sim.step();

  const expected = [];
  const actual = [];
  for (let i = 0; i < 1000; i++) {
    const pos = i % 10 === 0 ? state.entityList[i % state.entityList.length].pos : { x: range(2600), z: range(2600) };
    const radius = i % 10 === 0 ? 0 : rng() * 360;
    sim.helpers.queryRadius(pos, radius, expected);
    queryStepRadius(state, pos, radius, actual);
    assert.deepEqual(actual.map(body => body.id), expected.map(body => body.id).sort((a, b) => a - b),
      `radius query ${i}`);
  }
});

test('the production fields owner applies the kernel force to a live 47-A fixture ship', async () => {
  const scenarioContract = loadScenarioContract('src/data/scenarios/47a.scenario.json').document;
  const host = await bootSimHost({ seed: 47, boot: { kind: 'scenario47a' }, scenarioContract });
  try {
    await host.enterFlight();
    const { state } = host;
    const fields = host.registry.get('fields');
    const body = state.entityList.find(entity => entity.data?.ai?.role === 'target_dummy');
    assert.ok(body);
    const id = 'fixture-membership-well';
    fields.registerExternal({
      id, kind: 'well', center: { x: body.pos.x - 24, z: body.pos.z + 12 },
      radius: 60, strength: 80, ownerId: id,
    });
    const field = fields.kernelList().find(row => row.id === id);
    assert.ok(field);
    const pos = { x: body.pos.x, z: body.pos.z };
    const profile = fieldBodyProfile(body, state);
    const expected = { ax: 0, az: 0 };
    sampleFieldAcceleration(pos, null, [field], state.simTime + 1 / 60, profile, expected);
    assert.ok(expected.ax < 0 && expected.az > 0);

    await host.step(1);

    const accepted = fields.readAcceptedFieldAcceleration(body);
    assert.ok(accepted, 'the fixture ship received the well impulse');
    assert.equal(accepted.ax, expected.ax);
    assert.equal(accepted.az, expected.az);
  } finally {
    host.dispose();
  }
});


test('same-tick ordinary and staged spawns reach fields, mine fuzes and projectile sweeps', async () => {
  const { fields: fieldOwner } = await import('../src/systems/fields.js');
  const { mines: mineOwner } = await import('../src/systems/mines.js');
  const { physics: physicsOwner } = await import('../src/core/physics.js');
  const { Masks } = await import('../src/core/entity.js');
  const { FIELD_FLAGS } = await import('../src/data/fields.js');
  const previousEnabled = FIELD_FLAGS.enabled;
  FIELD_FLAGS.enabled = true;
  try { for (const staged of [false, true]) {
    const sim = createSimulation({ systems: [fieldOwner, mineOwner, physicsOwner], updateOrder: [] });
    try {
      const { state } = sim;
      state.mode = 'flight';
      sim.step(); // core's prelude builds the grid before either publication
      const publish = spec => {
        if (!staged) return sim.spawn(spec);
        const pending = sim.helpers.stageEntitySpawn(spec);
        assert.equal(pending.commit({ preflight: () => true, commit: () => true, abort: () => {} }), true);
        return pending.entity;
      };
      const ship = publish({ type: 'ship', pos: { x: 100, z: 0 }, radius: 8, collides: true, team: 2 });
      const payload = publish({ type: 'payload', pos: { x: 20, z: 0 }, radius: 5, collides: true,
        physicsBody: { dynamic: true, mass: 40, radius: 5, inertiaY: 90 }, data: {} });
      const fields = sim.registry.get('fields');
      fields.registerExternal({ id: 'late-well', kind: 'well', center: { x: 0, z: 0 }, radius: 60, strength: 90 });
      fields.update(1 / 60, state);
      assert.ok(fields._affected.get(payload)?.some(field => field.id === 'late-well'), 'field sees late payload');
      const mine = { id: -1, pos: { x: 100, z: 0 }, team: 1 };
      assert.equal(sim.registry.get('mines')._findTriggerVictim(state, mine, { triggerRadius: 20 }), ship, 'fuze sees late ship');
      const projectile = sim.spawn({ type: 'projectile', pos: { x: 30, z: 0 }, prevPos: { x: 0, z: 0 },
        vel: { x: 1800, z: 0 }, radius: 1, collides: true, collisionMask: Masks.SHIP | Masks.ASTEROID | Masks.STATION | Masks.PAYLOAD,
        ownerId: -2, team: 1, data: { damage: 5, weaponId: 'test' } });
      projectile.prevPos.x = 0;
      const hits = [];
      sim.bus.on('projectile:hit', hit => hits.push(hit.targetId));
      sim.registry.get('physics').sweepProjectiles(1 / 60, state);
      assert.ok(hits.includes(payload.id), 'projectile sweep hits late payload');
    } finally { sim.dispose(); }
  } } finally { FIELD_FLAGS.enabled = previousEnabled; }
});
