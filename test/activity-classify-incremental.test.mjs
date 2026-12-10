import assert from 'node:assert/strict';
import test from 'node:test';

import { core } from '../src/core/coreSystem.js';
import { setEntityType } from '../src/core/entityQuery.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { ensureActivityClassified } from '../src/world/activityRuntime.js';

// fh2-perf-classify: tier buckets are maintained per entity on spawn, retirement and type
// change instead of being cleared and rebuilt by the next classify pass. Driven through the
// live core spawn/remove helpers and setEntityType (the paths world/mission/far-encounter
// flips actually use), never by hand-setting stamps.

function setup() {
  const state = createGameState(2907);
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  const ctx = { state, bus: createBus(), helpers: {}, registry: null };
  core.init(ctx);
  const spawn = (type, x, options = {}) => ctx.helpers.spawnEntity({
    type, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, radius: 10,
    mass: 20, hull: 100, hullMax: 100, collides: true, team: 1, ...options,
  });
  state.playerId = spawn('ship', 0).id;
  state.tick = 7;
  state.simTime = 7 / 60;
  return { state, ctx, spawn };
}

function bucketOf(runtime, id) {
  if (runtime.exactIds.includes(id)) return 'exact';
  if (runtime.nearIds.includes(id)) return 'near';
  if (runtime.abstractIds.includes(id)) return 'abstract';
  if (runtime.dormantIds.includes(id)) return 'dormant';
  return null;
}

function assertAscending(list, label) {
  for (let i = 1; i < list.length; i++) {
    assert.ok(list[i - 1] < list[i], `${label} stays ascending by id: ${list}`);
  }
}

test('a mid-tick spawn is classified and bucketed in place, and retirement drops its bucket', () => {
  const { state, ctx, spawn } = setup();
  const runtime = ensureActivityClassified(state);
  const visitsAtPrime = runtime.classifyVisits;

  // Spawned after this tick's classify (the weapons/wave case): the spawn feed stamps and
  // buckets it now, and the same-tick ensure reuses the frame instead of re-running a pass.
  const enemy = spawn('ship', 150);
  assert.ok(enemy.activity && enemy.activity.simTier, 'spawned hull carries an activity stamp');
  const bucket = bucketOf(runtime, enemy.id);
  assert.ok(bucket === 'exact' || bucket === 'near', `near hull bucketed, got ${bucket}`);
  assert.equal(ensureActivityClassified(state), runtime);
  assert.equal(runtime.classifyVisits, visitsAtPrime, 'no pass re-run to admit the spawn');
  assert.equal(state.activityRuntime.counts.s0 + state.activityRuntime.counts.s1 >= 2, true);

  // Retirement through the live remove path drops the bucket and its counts at once.
  const countsBefore = { ...runtime.counts };
  ctx.helpers.removeEntity(enemy.id, { immediate: true, reason: 'test-retire' });
  assert.equal(bucketOf(runtime, enemy.id), null, 'retired id leaves every tier list');
  assert.equal(runtime.glassIds.has(enemy.id), false);
  assert.equal(runtime.runwayIds.has(enemy.id), false);
  const field = bucket === 'exact' ? 's0' : 's1';
  assert.equal(runtime.counts[field], countsBefore[field] - 1, 'tier count follows the bucket out');

  // The freed id comes back on the next spawn and lands in ascending place, not at the tail.
  const recycled = spawn('ship', 160);
  assert.equal(recycled.id, enemy.id, 'same id recycled for the proof');
  assert.ok(bucketOf(runtime, recycled.id) === 'exact' || bucketOf(runtime, recycled.id) === 'near');
  assertAscending(runtime.exactIds, 'exactIds');
  assertAscending(runtime.nearIds, 'nearIds');
  assertAscending(runtime.abstractIds, 'abstractIds');
  assertAscending(runtime.dormantIds, 'dormantIds');
});

test('a type flip reclassifies the one body in place (s3Mobile follows the new type)', () => {
  const { state, spawn } = setup();
  const runtime = ensureActivityClassified(state);

  const far = spawn('ship', 9000);
  assert.ok(bucketOf(runtime, far.id), 'far hull bucketed on spawn');
  assert.equal(runtime.s3MobileCount, 1, 'a far movable hull counts toward s3Mobile');

  setEntityType(state, far, 'station');
  assert.equal(far.type, 'station');
  assert.equal(runtime.s3MobileCount, 0, 'a station body no longer counts toward s3Mobile');
  assert.equal(bucketOf(runtime, far.id), 'dormant', 'far station stays in the dormant bucket');
  assert.ok(far.activity && far.activity.simTier, 'type flip re-stamped the body');
});

test('a spawn before the tick classify is bucketed by that pass, in ascending order', () => {
  const { state, spawn } = setup();
  spawn('ship', 120);
  spawn('asteroid', 300);
  spawn('ship', 200);

  state.tick++;
  state.simTime += 1 / 60;
  const runtime = ensureActivityClassified(state);
  assert.ok(runtime.classifyVisits >= 4, 'the pass visited the pre-classify spawns');
  for (const entity of state.entityList) {
    assert.ok(bucketOf(runtime, entity.id), `entity ${entity.id} bucketed after the pass`);
  }
  assertAscending(runtime.exactIds, 'exactIds');
  assertAscending(runtime.nearIds, 'nearIds');
  assertAscending(runtime.abstractIds, 'abstractIds');
  assertAscending(runtime.dormantIds, 'dormantIds');
});
