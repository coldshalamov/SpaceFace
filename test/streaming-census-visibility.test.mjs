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

  // Riding (VISIBLE-2, 9a4ece0cea): the census names the rider honestly — a ship
  // row whose clock is held at "now" while it rides, so neither birth nor reveal
  // can charge it as late. No stand-in row, however long it rides.
  let census = updateStreamingCensus(owner, 1);
  assert.equal(census.ships.length, 1);
  assert.equal(census.ships[0].id, 7);
  assert.equal(census.ships[0].spawnS, 10);
  assert.equal(census.ships[0].ageS, 0);
  assert.deepEqual(census.standIns, []);
  state.simTime = 40;
  census = updateStreamingCensus(owner, 31);
  assert.equal(census.ships[0].spawnS, 40, 'the clock stays held at now while riding');
  assert.equal(census.ships[0].ageS, 0);

  // Out: the record starts now, not when the rider was spawned. The reveal grace
  // holds realS at the reveal, so the late clock reads 0 through the grace.
  stowaway.data.ridingContainerId = null;
  stowaway.collides = true;
  census = updateStreamingCensus(owner, 32);
  assert.equal(census.ships.length, 1);
  assert.equal(census.ships[0].spawnS, 40);
  assert.equal(census.ships[0].spawnToRealS, 0);
  const hull = new Mesh();
  visual.add(hull);
  state.simTime = 40.1;
  assert.equal(updateStreamingCensus(owner, 32.1).ships[0].spawnToRealS, 0);
  assert.equal(updateStreamingCensus(owner, 32.1).ships[0].ageS, 0.1);

  // A link that lands after a loose ship was already counted holds its clock at
  // now again: the hidden interval is not a late hull. Emerging starts fresh.
  stowaway.data.ridingContainerId = 3;
  state.simTime = 56;
  census = updateStreamingCensus(owner, 48);
  assert.equal(census.ships.length, 1);
  assert.equal(census.ships[0].spawnS, 56);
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

test('a ship outside the picture with its finished hull mounted is not late; one still cooking is', () => {
  const camera = new OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
  camera.position.set(0, 10, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const ready = { id: 11, type: 'ship', occupantGeneration: 1, pos: { x: 400, z: 0 }, data: { defId: 'ship_wasp' } };
  const cooking = { id: 12, type: 'ship', occupantGeneration: 1, pos: { x: 400, z: 40 }, data: { defId: 'ship_bastion' } };
  const body = (userData) => { const root = new Group(); root.add(new Mesh()); root.visible = false; Object.assign(root.userData, userData); return root; };
  // Culled roots: the submit pass hides anything outside the picture.
  const readyRoot = body({ authoredAssetState: 'authored', sfAdmittedOnce: true });
  const cookingRoot = body({ authoredAssetState: 'compiling-pipelines', sfAdmittedOnce: false });
  const state = { simTime: 20, entities: new Map([[11, ready], [12, cooking]]),
    render: { camera, meshes: new Map([[11, readyRoot], [12, cookingRoot]]) } };
  const owner = { state };
  updateStreamingCensus(owner, 1);
  state.simTime = 23;
  const ships = new Map(updateStreamingCensus(owner, 4).ships.map((ship) => [ship.id, ship]));
  assert.equal(ships.get(11).spawnToRealS, 0, 'a prepared hull waiting outside the picture owes nothing');
  assert.equal(ships.get(12).spawnToRealS, null, 'a hull that is still compiling is late wherever it is');

  // Inside the picture a hidden hull is always late: that is the pop the census exists to catch.
  const held = { id: 13, type: 'ship', occupantGeneration: 1, pos: { x: 0, z: 0 }, data: { defId: 'ship_wasp' } };
  state.entities.set(13, held);
  state.render.meshes.set(13, body({ authoredAssetState: 'authored', sfAdmittedOnce: true }));
  state.simTime = 30;
  updateStreamingCensus(owner, 11);
  state.simTime = 31;
  const onGlass = updateStreamingCensus(owner, 12).ships.find((ship) => ship.id === 13);
  assert.equal(onGlass.spawnToRealS, null, 'a finished hull hidden inside the picture is still late');
});
