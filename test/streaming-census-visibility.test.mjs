import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Mesh, OrthographicCamera } from 'three';
import { updateStreamingCensus } from '../src/render/renderer.js';

test('stand-in age starts in view and resets on exit, authored arrival and ID reuse', () => {
  const camera = new OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
  camera.position.set(0, 10, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const wasp = { id: 2, type: 'ship', occupantGeneration: 1, pos: { x: 40, z: 0 } };
  const visual = new Group();
  const marker = new Mesh();
  marker.name = 'AuthoredResolvingMarker';
  visual.add(marker);
  const owner = { state: { simTime: 10, entities: new Map([[2, wasp]]),
    render: { camera, meshes: new Map([[2, visual]]) } } };
  const observe = time => updateStreamingCensus(owner, time).standIns;

  assert.deepEqual(observe(1), []);
  assert.deepEqual(observe(5), []);
  wasp.pos.x = 0;
  assert.equal(observe(5.5)[0].ageS, 0);
  assert.equal(observe(6.1)[0].ageS, 0.6);
  wasp.pos.x = 40;
  assert.deepEqual(observe(6.2), []);
  wasp.pos.x = 0;
  assert.equal(observe(7)[0].ageS, 0);

  wasp.occupantGeneration = 2;
  const replacement = observe(8)[0];
  assert.equal(replacement.occupantGeneration, 2);
  assert.equal(replacement.ageS, 0);

  const hull = new Mesh();
  visual.add(hull);
  assert.deepEqual(observe(9), []);
  visual.remove(hull);
  assert.equal(observe(10)[0].ageS, 0);
});

test('a rider inside another body is not in the census until it emerges; a recycled id is a new ship', () => {
  const camera = new OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
  camera.position.set(0, 10, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const stowaway = { id: 7, type: 'ship', occupantGeneration: 1, collides: false, pos: { x: 0, z: 0 },
    data: { defId: 'ship_wasp', ridingContainerId: 3 } };
  const visual = new Group();
  const marker = new Mesh();
  marker.name = 'AuthoredResolvingMarker';
  visual.add(marker);
  const state = { simTime: 10, entities: new Map([[7, stowaway]]), render: { camera, meshes: new Map([[7, visual]]) } };
  const owner = { state };

  // Riding: no ship row and no stand-in row, however long it rides.
  let census = updateStreamingCensus(owner, 1);
  assert.deepEqual(census.ships, []);
  assert.deepEqual(census.standIns, []);
  state.simTime = 40;
  assert.deepEqual(updateStreamingCensus(owner, 31).ships, []);

  // Out: the record starts now, not when the rider was spawned.
  stowaway.data.ridingContainerId = null;
  stowaway.collides = true;
  census = updateStreamingCensus(owner, 32);
  assert.equal(census.ships.length, 1);
  assert.equal(census.ships[0].spawnS, 40);
  assert.equal(census.ships[0].spawnToRealS, null);
  const hull = new Mesh();
  visual.add(hull);
  state.simTime = 40.1;
  assert.equal(updateStreamingCensus(owner, 32.1).ships[0].spawnToRealS, 0.1);

  // A link that lands after a loose ship was already counted erases that partial record:
  // the hidden interval is not a late hull. Emerging starts a fresh record.
  stowaway.data.ridingContainerId = 3;
  state.simTime = 56;
  assert.deepEqual(updateStreamingCensus(owner, 48).ships, []);
  stowaway.data.ridingContainerId = null;
  state.simTime = 57;
  const emerged = updateStreamingCensus(owner, 49).ships[0];
  assert.equal(emerged.spawnS, 57);

  // The id is reused by a new life: its hull is owed again from its own spawn.
  stowaway.occupantGeneration = 2;
  visual.remove(hull);
  state.simTime = 55;
  const reused = updateStreamingCensus(owner, 47).ships[0];
  assert.equal(reused.spawnS, 55);
  assert.equal(reused.spawnToRealS, null);
});
