import assert from 'node:assert/strict';
import test from 'node:test';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { installReactiveEntity, reactiveMatter } from '../src/systems/reactiveMatter.js';
import { ATTACHMENT_DEFS } from '../src/data/combatDefs.js';

const DT = 1 / 60;

test('the reactive hitch hauls the shard after a brittle fracture retargets it', async (t) => {
  const state = createGameState(47);
  state.mode = 'flight';
  const spar = installReactiveEntity(state, { id: 'spar', modelId: 'cryo_spar', x: 0, z: 0 });
  const tug = installReactiveEntity(state, { id: 'tug', modelId: 'hauler', x: -45, z: 0 });
  const def = ATTACHMENT_DEFS.find((row) => row.id === 'attachment_massline');
  state.combat.attachments = { byId: { line: {
    id: 'line', ownerId: tug.id, targetId: spar.id, restLength: 45,
    lugLocalX: 4, lugLocalZ: 0, defId: def.id, state: 'active',
  } } };

  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  t.after(() => owner.dispose());
  owner.syncFromEntities(state.entityList);
  assert.ok(owner.createAttachment({
    attachmentId: 'line', defId: def.id, ownerId: tug.id, targetId: spar.id,
    targetAnchorLocal: { x: 4, y: 0, z: 0 }, restLength: 45, spring: def.spring,
  }));

  const bus = createBus();
  const system = Object.create(reactiveMatter);
  system.init({ state, bus, helpers: { reactiveMatterLab: true } });
  t.after(() => system.destroy());
  system.physicsPort = owner;
  bus.emit('physics:impact', {
    aId: tug.id, bId: spar.id, normal: { x: 1, z: 0 }, preSolveClosingSpeed: 100, tick: 1,
  });
  const result = system.update(DT, state);

  assert.equal(result.retargets.length, 1);
  const line = owner.attachments.get('line');
  assert.equal(line.targetId, result.retargets[0].toId);
  assert.equal(line.spring.mode, 'spring');
  assert.equal(line.spring.K, def.spring.K);
  assert.equal(owner.world.impulseJoints.len(), 0);

  const shard = state.entities.get(line.targetId);
  line.target.body.setTranslation({ x: tug.pos.x + line.restLength + 12, y: 0, z: 0 }, true);
  line.target.body.setLinvel({ x: 15, y: 0, z: 0 }, true);
  for (let i = 0; i < 8; i++) owner.step(DT);
  assert.ok(owner.getAttachmentTelemetry({ attachmentId: 'line' }).tension > 0);
  assert.ok(shard.vel.x < 15, `the spring pulled the shard back (vx=${shard.vel.x})`);
});
