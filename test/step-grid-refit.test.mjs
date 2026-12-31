import assert from 'node:assert/strict';
import test from 'node:test';

process.env.SF_REST_VERIFY = '1';
const { buildStepSpatialQuery, syncStepSpatialQuery, queryStepCandidates, STEP_MASK } =
  await import('../src/core/spatialQuery.js');
const { TransformTable, ColumnVec3 } = await import('../src/core/transformTable.js');

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function columnBody(transforms, spec) {
  const slot = transforms.allocSlot(spec.id);
  const pos = transforms.vec('pos', slot);
  const prevPos = transforms.vec('prevPos', slot);
  const vel = transforms.vec('vel', slot);
  pos.set(spec.x, 0, spec.z);
  prevPos.set(spec.x, 0, spec.z);
  const body = {
    id: spec.id, type: spec.type || 'asteroid', pos, prevPos, vel,
    radius: spec.radius ?? 4, alive: true, collides: spec.collides ?? true,
  };
  if (spec.physicsRadius != null) body.physicsBody = { radius: spec.physicsRadius };
  return body;
}

function plainBody(spec) {
  return {
    id: spec.id, type: spec.type || 'asteroid',
    pos: { x: spec.x, z: spec.z }, prevPos: { x: spec.x, z: spec.z }, vel: { x: 0, z: 0 },
    radius: spec.radius ?? 4, alive: true, collides: spec.collides ?? true,
  };
}

// A hand state on the numeric lane, built and bounded the way the core
// prelude builds it: grid first, pose boundary after.
function makeWorld(specs) {
  const transforms = new TransformTable({ capacity: 512 });
  const bodies = specs.map((spec) => (spec.plain ? plainBody(spec) : columnBody(transforms, spec)));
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
      movables: bodies.filter((b, i) => !specs[i].passive),
      spatialPassive: bodies.filter((b, i) => specs[i].passive),
    },
  };
  return { state, bodies, transforms };
}

function build(state) {
  buildStepSpatialQuery(state, (world, admit) => {
    if (!admit) return;
    for (const e of world.entityIndex.movables) {
      if (e.alive !== false && e.pos) admit(e, e.pos.x, e.pos.z);
    }
  });
  state.transforms?.beginPoseBoundary();
}

// A second state built fresh from the same poses, types and radii.
function freshWorld(bodies) {
  const specs = bodies.map((b) => ({
    id: b.id, x: b.pos.x, z: b.pos.z, radius: b.radius, type: b.type,
    collides: b.collides, passive: false,
    physicsRadius: b.physicsBody?.radius,
  }));
  const world = makeWorld(specs);
  build(world.state);
  return world;
}

function queryIds(state, x, z, radius, mask = STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT) {
  return queryStepCandidates(state, { x, z }, radius, [], mask).map((e) => e.id);
}

// Brute-force oracle for a footprint box query over the live bodies.
function bruteIds(bodies, x, z, radius, mask) {
  const out = [];
  for (const b of bodies) {
    if (b.alive === false || !b.pos) continue;
    const authored = b.radius > 0 ? b.radius : 0;
    const physics = b.physicsBody?.radius;
    const outer = physics > authored ? physics : authored;
    const reach = radius + (mask & 256 ? outer : authored);
    if (b.pos.x >= x - reach && b.pos.x <= x + reach &&
        b.pos.z >= z - reach && b.pos.z <= z + reach) out.push(b.id);
  }
  return out.sort((a, b2) => a - b2);
}

function assertMatchesFresh(state, bodies, queries) {
  const fresh = freshWorld(bodies);
  for (const [x, z, radius, mask] of queries) {
    assert.deepEqual(queryIds(state, x, z, radius, mask), queryIds(fresh.state, x, z, radius, mask),
      `query at ${x},${z} r=${radius} mask=${mask}`);
  }
}

test('written rows move through the short refit and match a fresh build and brute force', () => {
  const rand = lcg(987654321);
  const types = ['asteroid', 'ship', 'wreck', 'pickup'];
  const specs = Array.from({ length: 40 }, (_, i) => ({
    id: i + 1,
    x: -360 + rand() * 720,
    z: -360 + rand() * 720,
    radius: 2 + Math.floor(rand() * 10),
    type: types[i % types.length],
    collides: i % 3 !== 0,
    passive: i % 8 === 7,
  }));
  const { state, bodies } = makeWorld(specs);
  build(state);

  for (let i = 0; i < bodies.length; i++) {
    const body = bodies[i];
    if (i % 5 === 0) body.pos.x += 13 + (i % 7);
    else if (i % 5 === 1) body.pos.set(body.pos.x - 9, 0, body.pos.z + 17);
    else if (i % 5 === 2) ColumnVec3.publishPlanar(body.pos, body.vel, body.pos.x + 21, body.pos.z - 11, 3, -2);
    else if (i % 5 === 4) body.pos.z -= 29;
  }
  syncStepSpatialQuery(state);

  const foot = STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT;
  const centres = [[0, 0, 80], [-150, 120, 200], [250, -200, 160], [40, 40, 0]];
  for (const [x, z, radius] of centres) {
    assert.deepEqual(queryIds(state, x, z, radius, foot), bruteIds(bodies, x, z, radius, foot),
      `brute force at ${x},${z}`);
  }
  assertMatchesFresh(state, bodies, [
    ...centres.map(([x, z, r]) => [x, z, r, foot]),
    [0, 0, 120, STEP_MASK.ENTITIES],
    [100, -80, 0, STEP_MASK.ENTITIES | STEP_MASK.COLLISION_FOOTPRINT],
  ]);

  // A second refit in the same step stays on the short path under verify mode.
  bodies[3].pos.x += 6;
  bodies[8].pos.set(bodies[8].pos.x, 0, bodies[8].pos.z + 4);
  syncStepSpatialQuery(state);
  assertMatchesFresh(state, bodies, centres.map(([x, z, r]) => [x, z, r, foot]));
});

test('a body thrown past a cell, a giant radius and a shrink all match a fresh build', () => {
  const { state, bodies } = makeWorld([
    { id: 1, x: 0, z: 0, radius: 5 },
    { id: 2, x: 900, z: 0, radius: 200 },
    { id: 3, x: -900, z: 0, radius: 180, type: 'ship' },
    { id: 4, x: 20, z: 0, radius: 4 },
  ]);
  const [thrower, giant, shrinker] = bodies;
  build(state);

  giant.pos.set(910, 0, 5);
  shrinker.radius = 8;
  shrinker.pos.x += 2;
  thrower.pos.set(560, 0, 30);
  syncStepSpatialQuery(state);

  assert.deepEqual(queryIds(state, 560, 30, 10), [1]);
  assert.deepEqual(queryIds(state, 910, 5, 0), [2], 'giant radius reaches a point query past its centre');
  assert.deepEqual(queryIds(state, -898, 0, 10), [3]);
  assertMatchesFresh(state, bodies, [
    [560, 30, 10, STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT],
    [910, 5, 0, STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT],
    [-898, 0, 10, STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT],
    [0, 0, 10, STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT],
  ]);

  giant.pos.x += 1;
  syncStepSpatialQuery(state);
  assert.deepEqual(queryIds(state, 911, 5, 0), [2]);
});

test('a relocated row stays found through refits with and without a later write', () => {
  const { state, bodies } = makeWorld([
    { id: 1, x: 10, z: 10, radius: 4 },
    { id: 2, x: 30, z: 10, radius: 4 },
    { id: 3, x: 10, z: 40, radius: 4 },
  ]);
  const [mover] = bodies;
  build(state);

  mover.pos.set(320, 0, 10);
  state.tick++;
  build(state);

  assert.ok(queryIds(state, 320, 10, 10).includes(1), 'relocated row answers at its binned pose');
  syncStepSpatialQuery(state);
  assert.ok(queryIds(state, 320, 10, 10).includes(1));
  assert.ok(!queryIds(state, 10, 10, 15).includes(1), 'relocated row leaves its old cell answer');

  mover.pos.x += 6;
  syncStepSpatialQuery(state);
  assert.deepEqual(queryIds(state, 326, 10, 10), [1]);
  assertMatchesFresh(state, bodies, [
    [326, 10, 10, STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT],
    [10, 10, 15, STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT],
  ]);
});

test('a skin fit between refits keeps collision answers exact', () => {
  const { state, bodies } = makeWorld([
    { id: 1, x: 300, z: 0, radius: 5, physicsRadius: 200 },
    { id: 2, x: -300, z: 0, radius: 5, physicsRadius: 60 },
    { id: 3, x: 0, z: 0, radius: 5 },
    { id: 4, x: 20, z: 0, radius: 5 },
  ]);
  const [bigSkin, , mover] = bodies;
  const collision = STEP_MASK.ENTITIES | STEP_MASK.COLLISION_FOOTPRINT;
  build(state);

  assert.deepEqual(queryIds(state, -350, 0, 0), [], 'authored reach alone misses the mid skin');
  assert.ok(queryIds(state, 450, 0, 0, collision).includes(1), 'skin fit reaches the big skin');
  assert.ok(queryIds(state, -350, 0, 0, collision).includes(2));

  mover.pos.x += 8;
  syncStepSpatialQuery(state);
  assert.ok(queryIds(state, 450, 0, 0, collision).includes(1), 'skin refits after the first refit');
  assert.ok(queryIds(state, -350, 0, 0, collision).includes(2));

  bigSkin.pos.set(310, 0, 4);
  syncStepSpatialQuery(state);
  assert.ok(queryIds(state, 460, 4, 0, collision).includes(1));
  assert.ok(!queryIds(state, 560, 4, 0, collision).includes(1), 'past the skin the answer excludes it');
  assertMatchesFresh(state, bodies, [
    [460, 4, 0, collision],
    [560, 4, 0, collision],
    [-350, 0, 0, collision],
    [8, 0, 10, STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT],
  ]);
});

test('a plain pose body that moves is still found after the refit', () => {
  const { state, bodies } = makeWorld([
    { id: 1, x: 0, z: 0, radius: 4 },
    { id: 2, x: 500, z: 0, radius: 4, plain: true },
    { id: 3, x: 520, z: 0, radius: 4 },
  ]);
  const [column, plain] = bodies;
  build(state);

  plain.pos.x = 560;
  plain.pos.z = 15;
  column.pos.x += 4;
  syncStepSpatialQuery(state);

  assert.deepEqual(queryIds(state, 560, 15, 10), [2]);
  assert.ok(!queryIds(state, 500, 0, 5).includes(2), 'plain body leaves its old answer');
  assertMatchesFresh(state, bodies, [
    [560, 15, 10, STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT],
    [4, 0, 10, STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT],
  ]);
});

test('a replaced pose vector and a grown body are read though neither lists a pose write', () => {
  const { state, bodies } = makeWorld([
    { id: 1, x: 0, z: 0, radius: 4 },
    { id: 2, x: 400, z: 0, radius: 4, type: 'wreck' },
    { id: 3, x: 900, z: 0, radius: 4 },
  ]);
  const [grown, replaced] = bodies;
  build(state);

  replaced.pos = { x: 620, z: 0 };
  syncStepSpatialQuery(state);
  assert.deepEqual(queryIds(state, 620, 0, 10), [2]);
  assert.deepEqual(queryIds(state, 400, 0, 10), []);

  grown.radius = 70;
  syncStepSpatialQuery(state);
  assert.deepEqual(queryIds(state, -195, 0, 130), [1]);
});
