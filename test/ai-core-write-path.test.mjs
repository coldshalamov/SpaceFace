import assert from 'node:assert/strict';
import test from 'node:test';

import { AICoreBrain } from '../src/ai/core/brain.js';
import { AI_CONTRACT_VERSION } from '../src/ai/contracts.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { consumePhysicsCommand, clearPhysicsAuthority, queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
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

test('a gripped fighter keeps its momentum and accepts one fresh drive after release', () => {
  const { state, player, wasp, ships } = world();
  const bus = createBus();
  const helpers = {};
  const brain = new AICoreBrain({ seed: 7 });
  helpers.aiCore = brain;
  aiPorts.init({ state, bus, helpers });
  brain.step(state, { bus }, ships, state.tick);
  state.tick += 1;
  state.simCatchupIndex = 0;
  aiPorts.update(1 / 60, state);
  assert.ok(consumePhysicsCommand(wasp)?.control, 'the pilot flies before the catch');
  clearPhysicsAuthority(wasp);

  // Player grip owns the helm: the AI stages no drive and the hull keeps its impulse.
  state.combat = { attachments: { byId: { 7: { id: 7, state: 'active', ownerId: player.id,
    targetId: wasp.id } } } };
  state.player = { tether: { active: true, attachmentId: 7 } };
  assert.ok(queuePhysicsImpulse(wasp, { x: 11, z: -13 }));
  state.tick += 1;
  aiPorts.update(1 / 60, state);
  const held = consumePhysicsCommand(wasp);
  assert.equal(held?.control ?? null, null, 'no drive is written while the player grips the hull');
  assert.ok(held?.impulses.some((v) => v.x === 11 && v.z === -13), 'the physical impulse survives');
  assert.equal(aiPorts._pendingManeuvers.size, 0, 'a gripped hull stages no competing request');

  // Release: the pilot owns the helm again and submits one fresh control.
  state.player.tether.active = false;
  state.combat.attachments.byId = {};
  clearPhysicsAuthority(wasp);
  state.tick += 1;
  aiPorts.update(1 / 60, state);
  assert.ok(consumePhysicsCommand(wasp)?.control, 'the released hull accepts its authorised drive');
  assert.equal(brain.records.get(wasp.id).req.tick, state.tick);
});

test('pack and squad controls flush once in id order and honor a mid-flush handoff', () => {
  const { state, wasp, ships } = world();
  const bus = createBus(), brain = new AICoreBrain({ seed: 7 });
  let transferred = false;
  const helpers = { aiCore: brain, npcJobs: {
    crewResponseOwnsFlight: e => e.id === 11 && transferred,
  } };
  const ports = Object.create(aiPorts);
  ports.init({ state, bus, helpers });
  brain.step(state, { bus }, ships, state.tick);
  const seen = [];
  ports._writeActivityManeuver = entity => {
    seen.push(entity.id);
    if (entity.id === 4) transferred = true;
    return true;
  };
  for (const id of [4, 11, 7, 4]) {
    if (!state.entities.has(id)) state.entities.set(id, { ...wasp, id, data: { ai: {} } });
    assert.ok(helpers.aiManeuver.request({ version: AI_CONTRACT_VERSION, entityId: id }, 'ai'));
  }
  ports.update(1 / 60, state);
  assert.deepEqual(seen, [2, 4, 7]);
  assert.equal(ports.inspect().lastDropReason, 'crew_response_owned');
});

test('a mid-flush cancellation and a recycled id affect the remaining controls', () => {
  const { state, wasp } = world();
  const helpers = {}, ports = Object.create(aiPorts);
  ports.init({ state, bus: createBus(), helpers });
  const api = helpers.aiManeuver;
  const request = entityId => api.request({ version: AI_CONTRACT_VERSION, entityId });
  const spawn = (id, occupantGeneration = 1) => {
    const e = { ...wasp, id, occupantGeneration, data: { ai: { activity: { kind: 'transit' } } } };
    state.entities.set(id, e);
    return e;
  };
  const first = spawn(4), cancelled = spawn(5), outgoing = spawn(6);
  const lease = api.claimActivity(cancelled, cancelled.data.ai.activity);
  assert.ok(lease);
  const seen = [];
  let replacement;
  ports._writeActivityManeuver = entity => {
    seen.push(entity);
    if (entity === first) {
      assert.ok(api.cancelActivity(lease));
      replacement = spawn(outgoing.id, 2);
      assert.ok(request(replacement.id));
    }
    return true;
  };
  for (const e of [outgoing, first, cancelled]) assert.ok(request(e.id));
  ports.update(1 / 60, state);
  assert.deepEqual(seen, [first, replacement]);
  assert.equal(ports.inspect().pendingManeuvers, 0);
});

test('a callback reissuing its own control cannot extend the turn', () => {
  const { state, wasp } = world();
  const helpers = {}, ports = Object.create(aiPorts);
  ports.init({ state, bus: createBus(), helpers });
  const request = () => helpers.aiManeuver.request({ version: AI_CONTRACT_VERSION, entityId: wasp.id });
  let written = 0;
  ports._writeActivityManeuver = () => {
    if (++written === 1) assert.ok(request());
    return true;
  };
  assert.ok(request());
  ports.update(1 / 60, state);
  assert.equal(written, 1);
  assert.equal(ports.inspect().pendingManeuvers, 0);
  ports.update(1 / 60, state);
  assert.equal(written, 1);
});

test('already ordered pack controls drain without a second lookup per hull', () => {
  const { state, wasp, ships } = world();
  const bus = createBus();
  const helpers = {};
  const brain = new AICoreBrain({ seed: 7 });
  helpers.aiCore = brain;
  const ports = Object.create(aiPorts);
  ports.init({ state, bus, helpers });
  ports._pendingManeuvers.get = () => assert.fail('a pack row already holds the winning control');
  brain.step(state, { bus }, ships, state.tick);
  state.tick += 1;
  ports.update(1 / 60, state);
  assert.equal(ports.inspect().pendingManeuvers, 0);
  assert.ok(consumePhysicsCommand(wasp)?.control);
  clearPhysicsAuthority(wasp);
});
