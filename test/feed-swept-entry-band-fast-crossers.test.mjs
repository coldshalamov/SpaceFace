import assert from 'node:assert/strict';
import test from 'node:test';
import { createPresentationWorld, PRESENTATION_FLAGS } from '../src/render/presentationWorld.js';
import { createPresentationQueries } from '../src/render/presentationQueries.js';

const bounds = { x: 0, z: 0, halfX: 40, halfZ: 40 };
function scene() {
  const world = createPresentationWorld({ capacity: 16, cellSize: 64 });
  const queries = createPresentationQueries(world);
  function add(id, x, z = 0, generation = 1) {
    const entity = { id, type: 'asteroid', alive: true, pos: { x, y: 0, z }, radius: 4, flags: {} };
    const handle = world.allocateEntity(entity, generation);
    world.bindMesh(handle, { userData: {}, position: { ...entity.pos } }, entity, entity.radius);
    return {
      slot: handle.slot,
      move(x, z = 0, noInterp = false) {
        entity.flags.noInterp = noInterp;
        entity.prevPos = entity.pos;
        entity.pos = { x, y: 0, z };
        world.applyTransform({
          entityId: id, generation, x, z, prevX: entity.prevPos.x, prevZ: entity.prevPos.z, rot: 1.2,
        }, entity);
      },
    };
  }
  return { world, add, query: options => queries.query({ bounds, ...options }) };
}

test('a thrown rim clips the corner between distant grid cells, while a slightly wider diagonal misses', () => {
  const { world, add, query } = scene();
  const hit = add(5, -180, 93);
  const miss = add(1, -180, 91);
  const fast = add(2, -240);
  for (let i = 10; i < 110; i++) add(i, 1024 + i);
  assert.equal(query().visibleCount, 0);
  hit.move(93, -180);
  miss.move(91, -180);
  fast.move(160);
  fast.move(240); // The final transform alone never touches the glass.
  const pass = query();
  assert.deepEqual(pass.newlyVisibleSlots, [fast.slot, hit.slot]);
  assert.equal(pass.candidateCount, 3);
  for (const slot of world.liveSlotValues()) world.clearDirty(slot);
  assert.deepEqual(query().hiddenSlots, [fast.slot, hit.slot]);
  assert.equal(query().visibleCount, 0);
});

test('noInterp, binding, generation replacement and camera jumps break sweep history', () => {
  const { world, add, query } = scene();
  const warp = add(1, -240);
  const retired = add(2, -240);
  query();
  warp.move(240, 0, true);
  assert.ok(world.flags[warp.slot] & PRESENTATION_FLAGS.NO_INTERPOLATION);
  retired.move(240);
  world.retire(2, 1);
  const respawn = add(2, -240, 0, 2);
  assert.equal(respawn.slot, retired.slot);
  respawn.move(240);
  add(3, -240).move(240);
  assert.equal(query().visibleCount, 0);
  warp.move(-240);
  assert.equal(query({ discontinuous: true }).visibleCount, 0);
  warp.move(240);
  assert.deepEqual(query().newlyVisibleSlots, [warp.slot]);
});

test('camera motion is relative to the last query, including origin rebasing', () => {
  const { add, query } = scene();
  const rock = add(1, -180);
  query();
  rock.move(180);
  const moved = query({ origin: { x: 400, z: 0 }, bounds: { ...bounds, x: -40 } });
  assert.equal(moved.cameraDeltaX, 360);
  assert.equal(moved.visibleCount, 0);
  const reset = query({ discontinuous: true });
  assert.equal(reset.cameraDeltaX, 0);
  assert.equal(reset.visibleCount, 0);
});
