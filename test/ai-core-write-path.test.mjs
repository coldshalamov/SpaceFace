import assert from 'node:assert/strict';
import test from 'node:test';

import { AICoreBrain } from '../src/ai/core/brain.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { consumePhysicsCommand, clearPhysicsAuthority } from '../src/core/physicsAuthority.js';
import { createBus } from '../src/core/eventBus.js';

function world() {
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, rot: 0, data: {} };
  const wasp = { id: 2, type: 'ship', alive: true, team: 1, pos: { x: 500, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, rot: Math.PI,
    data: { runCohort: 'survival', lootTableId: 'wasp_swarmer', ai: { wingId: 'w', activity: { kind: 'attack_run' } } } };
  const entities = new Map([[1, player], [2, wasp]]);
  const state = {
    playerId: 1, tick: 60, simTime: 1, entities, entityList: [player, wasp],
    settings: { gameplay: { physicsBackend: 'rapier-dynamic' } },
    physicsRuntime: { diagnostics: { backend: 'rapier-dynamic', sg02Ready: true } },
    input: { actions: {} }, simCatchupIndex: 0,
  };
  return { state, player, wasp, ships: [player, wasp] };
}

test('core rows receive a live control on the extra step of a two-step frame', () => {
  const { state, wasp, ships } = world();
  const bus = createBus();
  const helpers = {};
  const brain = new AICoreBrain({ seed: 7 });
  helpers.aiCore = brain;
  aiPorts.init({ state, bus, helpers });
  brain.step(state, { bus }, ships, state.tick);
  assert.ok(brain.records.get(2)?.req, 'the decide pass leaves a held row control');

  state.tick += 1;
  state.simCatchupIndex = 0;
  aiPorts.update(1 / 60, state);
  const first = consumePhysicsCommand(wasp);
  assert.ok(first?.control, 'first step writes a physics control');
  assert.ok(Math.abs(first.control.force.x) + Math.abs(first.control.force.z) > 0
    || Math.abs(first.control.torque.y) > 0, 'the first control is not neutral');

  state.tick += 1;
  state.simCatchupIndex = 1;
  aiPorts.update(1 / 60, state);
  const extra = consumePhysicsCommand(wasp);
  assert.ok(extra?.control, 'extra catch-up step writes a physics control');
  assert.ok(Math.abs(extra.control.force.x) + Math.abs(extra.control.force.z) > 0
    || Math.abs(extra.control.torque.y) > 0, 'the extra-step control is not neutral');
  clearPhysicsAuthority(wasp);
});

test('a pilot who loses the target brakes without retaining the previous burn or turn', () => {
  const { state, ships } = world();
  const brain = new AICoreBrain({ seed: 7 });
  const ctx = { bus: createBus() };
  brain.step(state, ctx, ships, state.tick);
  const row = brain.records.get(2), request = row.req, force = request.forceLocal;
  assert.ok(force.forward || force.right || request.torqueYaw);
  state.entities.delete(state.playerId);
  for (let i = 0; i < 6; i++) brain.step(state, ctx, ships.slice(1), ++state.tick);
  assert.ok(request === row.req && force === request.forceLocal);
  assert.equal(request.reason, 'pack_no_target');
  assert.deepEqual([force.forward, force.right, request.torqueYaw, request.boost, request.brake],
    [0, 0, 0, false, true]);
});
