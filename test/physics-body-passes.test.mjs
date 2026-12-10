import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { installRealmFs } from '../scripts/lib/simRealm.mjs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { ColumnVec3, createEntityTransforms } from '../src/core/transformTable.js';

const unbudgeted = { budgetMints: false };

function rock(transforms, id, x, z) {
  const slot = transforms.allocSlot(id);
  const pos = transforms.vec('pos', slot);
  const vel = transforms.vec('vel', slot);
  pos.set(x, 0, z);
  vel.set((id % 3 - 1) * 5, 0, (id % 5 - 2) * 2);
  return {
    id, alive: true, type: 'asteroid', occupantGeneration: 1, collides: true,
    radius: 4, mass: 80, pos, vel, rot: id / 90, angVel: id % 7 / 10,
    flags: {}, data: { typeId: 'ast_common_rock' },
    physicsBody: { schemaVersion: 1, radius: 4, mass: 80, dynamic: true, ccd: true, revision: 0 },
  };
}

test('200 column-backed bodies keep the same Rapier snapshot bits through roster changes', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const transforms = createEntityTransforms();
  const bodies = Array.from({ length: 200 }, (_, i) => rock(transforms, i + 1, (i % 20) * 9, Math.floor(i / 20) * 9));
  const hash = createHash('sha256');
  try {
    for (let i = 0; i < 18; i++) {
      if (i === 3) bodies.splice(1, 1);
      if (i === 4) bodies.unshift(rock(transforms, 201, 14, 3));
      if (i === 6) bodies.reverse();
      if (i === 7) {
        bodies[0].pos.x += 2;
        bodies[1].flags.noInterp = true;
        bodies[1].vel.x = 430;
      }
      if (i === 10) bodies[10].physicsBody.revision++;
      owner.syncFromEntityLayers([], bodies, 0, null, unbudgeted);
      owner.step();
      hash.update(owner.world.takeSnapshot());
    }
    assert.equal(hash.digest('hex'), 'd4a365be4a1ff9e875d97389a0499f738de75a35d88b616c85c10face0125e71');
  } finally {
    owner.dispose();
  }
});

test('a warmed roster checks recycled rows in record order without visiting records', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const transforms = createEntityTransforms();
  const bodies = Array.from({ length: 4 }, (_, i) => rock(transforms, i + 1, i * 30, 0));
  const pickup = rock(transforms, 7, 150, 0);
  pickup.type = 'pickup';
  pickup.data = {};
  bodies.push(pickup);
  const sync = () => owner.syncFromEntityLayers([], bodies, 0, null, unbudgeted);
  const descriptors = new Map();
  try {
    sync();
    const freed = owner.records.get(2)._row;
    bodies.splice(1, 1);
    sync();
    bodies.unshift(rock(transforms, 5, -30, 0));
    sync();
    sync();
    assert.equal(owner.records.get(5)._row, freed);
    // Live weapons append projectiles to the activity input, outside the Rapier roster.
    bodies.push({ id: 6, type: 'projectile', alive: true });

    const table = owner._bodyTable;
    const visited = [];
    const cachedProxyId = table.cachedProxyId;
    table.cachedProxyId = function (row, ...args) {
      visited.push(this.ids[row]);
      return cachedProxyId.call(this, row, ...args);
    };
    for (const record of owner.dynamicRecords) {
      const row = record._row;
      assert.equal(table.handle[row], record.body.handle);
      assert.equal(table.slot[row], ColumnVec3.slotOf(record.entity.pos));
      descriptors.set(record, Object.getOwnPropertyDescriptor(record, '_row'));
      Object.defineProperty(record, '_row', { get() { assert.fail('settled roster read a record'); } });
    }

    sync();
    assert.deepEqual(visited, [1, 3, 4, 7, 5]);
    assert.equal(owner._diagnostics.rosterObjectVisits, 0);
    assert.equal(owner._diagnostics.syncDynamicEntities, 5);
  } finally {
    for (const [record, descriptor] of descriptors) Object.defineProperty(record, '_row', descriptor);
    owner.dispose();
  }
});

test('the production simulation host calls Rapier world.step once per fixed tick', async () => {
  installRealmFs({ readFileSync, resolve });
  const sim = createSimHost();
  try {
    await sim.init({ profile: 'production', seed: 4242, viewport: { w: 1280, h: 720 } });
    await sim.tick({ steps: 0, commands: [{ t: 'rpc', seq: 1, p: {
      id: 'boot', op: 'newGameBoot', payload: { opts: { seed: 4242 } },
    } }] });
    await sim.tick({ steps: 2, commands: [
      { t: 'settings', seq: 2, p: { path: 'timeScale', value: 1 } },
      { t: 'mode', seq: 3, p: { mode: 'flight' } },
    ] });
    const world = sim.host.registry.get('physics')._sg02.world;
    const step = world.step;
    let solves = 0;
    world.step = function (...args) {
      solves++;
      return step.apply(this, args);
    };
    for (let i = 1; i <= 4; i++) {
      const tick = sim.host.state.tick;
      await sim.tick({ steps: 1, commands: [] });
      assert.equal(sim.host.state.tick, tick + 1);
      assert.equal(solves, i);
    }
  } finally {
    sim.shutdown();
  }
});
