import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { mulberry32 } from '../src/core/rng.js';
import { queryStepRadius } from '../src/core/spatialQuery.js';
import { sampleFieldAcceleration } from '../src/core/fields/fieldKernel.js';
import { fieldBodyProfile } from '../src/core/fields/fieldReadModel.js';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { loadScenarioContract } from '../scripts/lib/simScenarioDriver.mjs';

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
