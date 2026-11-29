import assert from 'node:assert/strict';
import test from 'node:test';

import { createAdventureFarPictureCollector } from '../src/runtime/adventureFarPicture.js';
import { catchUpFarRecord, insertFarActor } from '../src/world/farActorTable.js';
import { collectMeshPresentationEntities, ledgerAwarePos } from '../src/world/presentationSources.js';

test('Adventure publishes the native far cohort, anchors and life without duplicating live occupants', () => {
  const player = { id: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const state = {
    playerId: player.id,
    run: { kind: 'adventure' },
    world: { currentSectorId: 'sector_ceres_belt', frameOrigin: { x: 500, z: 0 } },
    camera: { focus: { x: -450, z: 0 } },
    entities: new Map([[player.id, player]]),
    simTime: 2,
  };
  const insert = (id, type, x, data, intent) => insertFarActor(state, {
    id, type, pos: { x, z: 0 }, vel: { x: 1, z: 0 }, rot: 0.3, angVel: 0.2,
    radius: 8, hull: 73, hullMax: 80, shield: 11, shieldMax: 20, team: 2, factionId: 'pitborn',
    data, intent,
  }, 1);
  const ship = insert(2, 'ship', 100, { defId: 'ship_mule', trafficRole: 'hauler' }, {
    kind: 'travel', startT: 1, endT: 4,
    parameters: { from: { x: 100, z: 0 }, to: { x: 250, z: 60 } },
  });
  const wreck = insert(3, 'wreck', 120, { wreckClass: 'military' });
  const drone = insert(4, 'drone', 140, { defId: 'daedalus' });
  insert(5, 'ship', 100_000, { defId: 'ship_mule' });
  const collect = createAdventureFarPictureCollector();
  const first = collect(state);
  assert.equal(first.status, 'ready');
  assert.deepEqual(first.actors.map(row => row.id), collectMeshPresentationEntities(state)
    .filter(row => row.farResident).map(row => row.id));
  assert.deepEqual(first.actors.map(row => row.type), ['ship', 'wreck', 'drone']);
  assert.deepEqual(first.actors[0].pos, ship.pos);
  assert.equal(first.actors[0].lastExactT, 1);
  assert.equal(first.actors[0].data.defId, 'ship_mule');
  assert.equal(first.actors[1].data.wreckClass, 'military');
  assert.equal(first.actors[0].hull, 73);
  assert.equal(first.actors[0].shield, 11);
  assert.equal(first.actors[0].factionId, 'pitborn');
  assert.deepEqual({ ...ledgerAwarePos(first.actors[0], state) }, { ...ledgerAwarePos(ship, state) });
  assert.deepEqual({ ...ledgerAwarePos(first.actors[1], state) }, { ...ledgerAwarePos(wreck, state) });
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.actors[0].intent.parameters.to));
  state.simTime = 2.1;
  assert.equal(collect(state), first);

  for (let tick = 127; tick <= 136; tick++) {
    state.simTime = tick / 60;
    const prior = collect(state);
    catchUpFarRecord(ship, state.simTime, state.world.farActors);
    const next = collect(state);
    assert.notEqual(next, prior);
    assert.equal(next.actors[0].lastExactT, state.simTime);
  }
  assert.equal(first.actors[0].lastExactT, 1);
  state.entities.set(ship.id, { id: ship.id, alive: true, occupantGeneration: 1 });
  wreck.alive = false;
  assert.deepEqual(collect(state).actors.map(row => row.id), [drone.id]);
  drone.type = 'unknown';
  assert.equal(collect(state).status, 'unavailable');
});
