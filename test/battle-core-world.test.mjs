// The lane's one battle world: who makes it, who may drop it, and the full-body blocks inside it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattleCore, laneBattle, preloadBattleCore, releaseLaneBattle } from '../src/core/battle/battleCore.js';
import * as L from '../src/core/battle/battleLayout.js';
import { compilePhysicsAsset, PHYSICS_ASSETS } from '../src/core/physicsModules.js';
import { ENTITY_TRANSFORM_CAPACITY, TransformTable } from '../src/core/transformTable.js';

test('a failed load releases ownership, and waiters share one world', async () => {
  assert.equal(laneBattle(), null);
  await assert.rejects(preloadBattleCore({}), (e) => e instanceof TypeError && /compiled battle module/.test(e.message));
  assert.equal(laneBattle(), null);
  const loading = preloadBattleCore();
  assert.equal(preloadBattleCore(), loading);
  assert.equal(laneBattle(), null, 'not published while pending');
  const world = await loading;
  assert.equal(laneBattle(), world);
  releaseLaneBattle(world);
});

test('only the named world is dropped, nothing is made by asking, and the next load is fresh', async () => {
  const first = await preloadBattleCore();
  releaseLaneBattle(null); // a host that never took the world
  releaseLaneBattle({});
  assert.equal(laneBattle(), first);
  releaseLaneBattle(first);
  assert.equal(laneBattle(), null);
  assert.equal(laneBattle(), null);
  const loading = preloadBattleCore();
  releaseLaneBattle(first); // stale, while the newer load is still in flight
  assert.equal(preloadBattleCore(), loading);
  const second = await loading;
  assert.notEqual(second.memory, first.memory);
  releaseLaneBattle(first); // a late shutdown of the retired host
  assert.equal(laneBattle(), second);
  releaseLaneBattle(second);
});

test('the full blocks are exact, separate, claimed once, and nothing grows the memory', async () => {
  const module = await compilePhysicsAsset(PHYSICS_ASSETS.battle);
  const world = createBattleCore(module), other = createBattleCore(module);
  const { x, w, j } = world.full;
  assert.deepEqual([x.constructor, x.length], [Float64Array, 10 * 16384]);
  assert.deepEqual([w.constructor, w.length], [Float64Array, 262144]);
  assert.deepEqual([j.constructor, j.length], [Uint32Array, 524288]);
  assert.equal(L.FULL_XF_CAP, ENTITY_TRANSFORM_CAPACITY);
  assert.equal(x.byteLength, TransformTable.byteLength(ENTITY_TRANSFORM_CAPACITY));
  const spans = Object.values(world).concat(x, w, j).filter((v) => ArrayBuffer.isView(v) && v.buffer === world.memory.buffer
    && v !== world.found && v !== world.times).map((v) => [v.byteOffset, v.byteOffset + v.byteLength]).sort((a, b) => a[0] - b[0]);
  assert.ok(spans.length >= 15);
  for (let i = 1; i < spans.length; i++) assert.ok(spans[i][0] >= spans[i - 1][1] || (spans[i][0] === spans[i - 1][0] && spans[i][1] === spans[i - 1][1]), 'blocks overlap');
  const bytes = world.memory.buffer.byteLength;

  const table = new TransformTable(world.claimTransformColumns());
  assert.throws(() => world.claimTransformColumns(), /already claimed/);
  assert.equal(table.pos.x.byteOffset, x.byteOffset);
  table.allocSlot(5);
  assert.equal(x[9 * ENTITY_TRANSFORM_CAPACITY], 5);
  assert.equal(other.full.x[9 * ENTITY_TRANSFORM_CAPACITY], 0, 'each world has its own storage');

  assert.throws(() => world.full.call.fly(1, 1, 1), /needs 4 numbers/);
  assert.throws(() => world.full.call.fly(8193, 1, 1, 0.01), WebAssembly.RuntimeError);
  assert.deepEqual([world.fly.x.byteOffset, world.fly.vz.byteOffset],
    [w.byteOffset + 131072 * 8, w.byteOffset + 155648 * 8]);
  world.fly.vx.fill(1);
  world.fly.run(world.fly.capacity, 3, 6, 0.25);
  assert.equal(world.fly.x[8191], 4.5);
  assert.equal(world.fly.z[0], 0);
  assert.equal(world.call.reset(1), undefined);
  assert.equal(world.memory.buffer.byteLength, bytes, 'no growth after creation');
  assert.equal(world.memory.buffer, table.buffer);
});
