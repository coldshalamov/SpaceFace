import assert from 'node:assert/strict';
import test from 'node:test';

delete process.env.SF_REST_VERIFY;
const { buildStepSpatialQuery, syncStepSpatialQuery, queryStepCandidates, STEP_MASK } =
  await import('../src/core/spatialQuery.js');
const { TransformTable } = await import('../src/core/transformTable.js');

function columnBody(transforms, id, x, z) {
  const slot = transforms.allocSlot(id);
  const pos = transforms.vec('pos', slot);
  pos.set(x, 0, z);
  transforms.vec('prevPos', slot).set(x, 0, z);
  return {
    id, type: 'asteroid', pos, prevPos: transforms.vec('prevPos', slot),
    vel: transforms.vec('vel', slot), radius: 4, alive: true, collides: true,
  };
}

test('resting column bodies are not measured again during a step refit', () => {
  const transforms = new TransformTable({ capacity: 64 });
  const bodies = [
    columnBody(transforms, 1, 0, 0),
    columnBody(transforms, 2, 40, 0),
    columnBody(transforms, 3, 80, 10),
    columnBody(transforms, 4, -60, 30),
  ];
  const entityList = [...bodies];
  const state = {
    tick: 1, simTime: 0, transforms,
    world: { frameOrigin: { x: 0, z: 0 } },
    entities: new Map(bodies.map((b) => [b.id, b])),
    entityList,
    entityIndex: {
      __spacefaceEntityIndexV1: true, ready: true, version: 1,
      spatialStatics: [], spatialStaticVersion: 1, spatialDynamics: [], spatialDynamicsVersion: 0,
      _numericSpatialIds: true, _sourceList: entityList, _sourceLength: entityList.length,
      movables: [...bodies], spatialPassive: [],
    },
  };
  buildStepSpatialQuery(state, (world, admit) => {
    if (!admit) return;
    for (const e of world.entityIndex.movables) admit(e, e.pos.x, e.pos.z);
  });
  transforms.beginPoseBoundary();

  const resting = bodies[1];
  const { get } = Object.getOwnPropertyDescriptor(resting.pos, 'x');
  let placeReads = 0;
  Object.defineProperty(resting.pos, 'x', {
    enumerable: true, configurable: true,
    get() { placeReads++; return get.call(this); },
  });

  bodies[0].pos.x += 9;
  bodies[2].pos.set(bodies[2].pos.x, 0, bodies[2].pos.z + 7);
  syncStepSpatialQuery(state);
  assert.equal(placeReads, 0, 'an unwritten resting body is not measured by the refit');
  syncStepSpatialQuery(state, 1 / 60);
  assert.equal(placeReads, 1, 'the full walk does measure it');

  const found = queryStepCandidates(state, { x: 40, z: 0 }, 10, [],
    STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT).map((e) => e.id);
  assert.ok(found.includes(2), 'the resting body still answers queries');
});
