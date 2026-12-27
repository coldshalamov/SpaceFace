import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';

async function fixture(yaw, callback) {
  const sim = createSimulation();
  const entity = sim.spawn({ type: 'wreck', pos: { x: 10, z: -30 }, rot: yaw,
    radius: 3, hull: 100, collides: true, data: {},
    physicsBody: { schemaVersion: 1, dynamic: false, shape: 'ball', radius: 3,
      mass: 20, inertiaY: 90, revision: 1, material: 'station' } });
  const source = await createSg02DynamicBodyOwner({ ready: true });
  const destination = await createSg02DynamicBodyOwner({ ready: true });
  try {
    source.syncFromEntities(sim.state.entityList); source.step(1 / 60);
    await callback({ sim, entity, source, destination });
  } finally { destination.dispose(); source.dispose(); sim.dispose(); }
}
for (const yaw of [.61, -.25, 3.4, 9]) {
  test(`fixed authored yaw ${yaw} survives a body-record reload and a second reload of that reload`, async () => {
    await fixture(yaw, ({ sim, entity, source, destination }) => {
      const saved = JSON.parse(JSON.stringify(source.exportBodyRecords()));
      const options = records => ({ bodyRecords: records, bodyRecordsTick: 0, entityIdRemap: new Map([[String(entity.id), entity.id]]) });
      destination.rebuildWorldFromEntities(sim.state.entityList, options(saved));
      assert.deepEqual(destination.records.get(entity.id).body.rotation(), source.records.get(entity.id).body.rotation());
      destination.rebuildWorldFromEntities(sim.state.entityList, options(JSON.parse(JSON.stringify(destination.exportBodyRecords()))));
      assert.equal(destination.records.size, 1);
      assert.equal(destination.records.get(entity.id).spec.dynamic, false);
    });
  });
}
test('a saved record for a fixed body whose authored pose changed is ignored, the body keeps the authored pose', async () => {
  await fixture(.61, ({ sim, entity, source, destination }) => {
    const saved = JSON.parse(JSON.stringify(source.exportBodyRecords())); entity.rot += .000001;
    destination.rebuildWorldFromEntities(sim.state.entityList, { bodyRecords: saved, bodyRecordsTick: 0, entityIdRemap: new Map([[String(entity.id), entity.id]]) });
    assert.equal(destination.records.size, 1);
  });
});

test('a fixed Pin carries its flight height through frame lock, rebase and pose sync', async () => {
  const sim = createSimulation();
  const owner = await createSg02DynamicBodyOwner({ ready: true });
  try {
    const pin = sim.spawn({ type: 'massSeed', pos: { x: 12, y: 21, z: 8 }, radius: 3, collides: true,
      physicsBody: { dynamic: false, ccd: false, radius: 3, mass: 20, material: 'projectile' } });
    const height = () => owner.records.get(pin.id).body.translation().y;
    owner.syncFromEntities(sim.state.entityList);
    assert.equal(height(), 21);
    pin.pos.x += 70;
    pin.physicsBody = { ...pin.physicsBody, material: 'rock', revision: 2 };
    owner.syncFromEntities(sim.state.entityList);
    owner.step(1 / 60);
    assert.equal(owner.records.get(pin.id).spec.dynamic, false);
    assert.equal(height(), 21);
    owner.setFrameOrigin({ x: 77, z: -10 }, 1);
    assert.equal(height(), 21);
    pin.pos.y = 0;
    owner.resyncEntityPose(pin);
    assert.equal(height(), 0);
  } finally { owner.dispose(); sim.dispose(); }
});
