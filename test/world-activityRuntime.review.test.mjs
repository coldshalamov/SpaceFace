import assert from 'node:assert/strict';
import test from 'node:test';

import { buildStepSpatialQuery, queryStepCandidates, STEP_MASK } from '../src/core/spatialQuery.js';
import { ensureActivityClassified } from '../src/world/activityRuntime.js';

test('crossing the view boundary keeps fixed colliders and preserves dynamic re-admission order', () => {
  const player = ship(99, 0);
  const wall = { ...rock(1, 160), type: 'station' };
  const anchor = rock(2, 20);
  const neighbor = { ...ship(3, 160), isPlayer: false };
  const escort = { ...ship(4, 20), isPlayer: false };
  const state = makeState([player, wall, anchor, neighbor, escort]);
  const first = ensureActivityClassified(state);
  const { physicsStaticVersion, physicsDynamicsVersion } = first;
  assert.ok(first.glassIds.has(wall.id) && first.glassIds.has(neighbor.id));

  player.pos.x = 160 - first.glassHalfX - 30;
  state.tick++;
  state.simTime += 1 / 60;
  const next = ensureActivityClassified(state);
  assert.ok(next.runwayIds.has(wall.id) && next.runwayIds.has(neighbor.id));
  assert.equal(next.physicsStaticVersion, physicsStaticVersion);
  assert.equal(next.physicsDynamicsVersion, physicsDynamicsVersion + 2);
  assert.deepEqual(next.physicsStatics.map(e => e.id), [1, 2]);
  assert.deepEqual(next.physicsDynamics.map(e => e.id), [99, 4, 3]);
});

test('a static body-spec revision invalidates activity and physics in the same tick', () => {
  const player = ship(99, 0);
  const anchor = rock(1, 40);
  const state = makeState([player, anchor], {
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      version: 1,
      physicsStaticVersion: 1,
    },
  });

  const first = ensureActivityClassified(state);
  const firstVersion = first.physicsStaticVersion;

  anchor.physicsBody = {
    dynamic: false,
    material: 'rock',
    radius: anchor.radius,
    revision: 1,
  };
  state.entityIndex.physicsStaticVersion++;

  const second = ensureActivityClassified(state);
  assert.ok(
    second.physicsStaticVersion > firstVersion,
    'the activity layer must forward the entity index static-body revision',
  );
});

test('static membership invalidation cannot collide when no entity index is available', () => {
  const player = ship(99, 0);
  const firstRocks = [rock(1, -160), rock(2, -180)];
  const state = makeState([player, ...firstRocks]);

  const first = ensureActivityClassified(state);
  const firstVersion = first.physicsStaticVersion;

  const replacementRocks = [rock(4, 160), rock(7, 180)];
  state.entityList = [player, ...replacementRocks];
  state.entities = new Map(state.entityList.map((entity) => [entity.id, entity]));
  state.tick++;
  state.simTime += 1 / 60;

  const second = ensureActivityClassified(state);
  assert.ok(
    second.physicsStaticVersion > firstVersion,
    '1 XOR 2 and 4 XOR 7 are both 3, but they are different static memberships',
  );
  state.entityIndex = { __spacefaceEntityIndexV1: true, ready: true, version: 1,
    spatialStatics: [...second.physicsStatics], spatialStaticVersion: second.physicsStaticVersion };
  buildStepSpatialQuery(state);
  const found = queryStepCandidates(state, { x: 170, z: 0 }, 40, [], STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT);
  assert.deepEqual(found.map((entity) => entity.id).sort((a, b) => a - b), [4, 7]);
});

function makeState(entityList, extras = {}) {
  return {
    tick: 10,
    simTime: 10,
    playerId: 99,
    mode: 'flight',
    camera: { zoom: 144 },
    settings: { video: { fov: 50 } },
    entities: new Map(entityList.map((entity) => [entity.id, entity])),
    entityList,
    player: {},
    combat: {},
    ...extras,
  };
}

function ship(id, x) {
  return {
    id,
    type: 'ship',
    alive: true,
    collides: true,
    isPlayer: true,
    team: 0,
    radius: 8,
    pos: { x, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    angVel: 0,
    data: {},
    flags: {},
  };
}

function rock(id, x) {
  return {
    id,
    type: 'asteroid',
    alive: true,
    collides: true,
    radius: 10,
    pos: { x, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    angVel: 0,
    physicsBody: {
      dynamic: false,
      material: 'rock',
      radius: 10,
    },
    data: {
      oreHP: 40,
      oreHPMax: 80,
      fieldId: 'review-field',
      activityObjectSlotId: String(id),
    },
    flags: {},
  };
}
