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
