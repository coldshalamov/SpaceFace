import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { attachStationHlod } from '../src/render/hlod.js';

function stationView(visualBounds, hullData = {}) {
  const scene = new THREE.Scene(), root = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
  const viewport = { width: 1920, height: 1080 };
  const levels = [];
  Object.assign(root.userData, {
    visualBounds, hull: { userData: hullData }, authoredAssetState: 'authored',
    updateLod: level => levels.push(level),
  });
  attachStationHlod(root, { type: 'station', radius: 40 });
  scene.add(root);
  return (x, y, z) => {
    root.position.set(x, y, z);
    scene.userData.updateDistantStations(camera, viewport);
    return levels;
  };
}

test('unswept gates use their mast sweep for clipping and projection', () => {
  const look = stationView({ size: [80, 106, 80], center: [0, 4, 0] },
    { gateDistanceCut: true, authoredWorldScale: 1 });
  assert.deepEqual(look(0, 0, -9400), ['lod2']);
  assert.deepEqual(look(0, 0, 65), ['lod2'], 'entire gate behind the camera');
  assert.deepEqual(look(105, 0, -25), ['lod2'], 'only an empty box corner in frame');
  assert.deepEqual(look(115, 0, -104), ['lod2', 'lod0'], 'visible rim with center outside frame');
  look(0, 0, -9400);
  assert.deepEqual(look(0, 0, 10), ['lod2', 'lod0', 'lod2', 'lod0'],
    'a nearby ring can cross the near plane even with its center behind the camera');
});

test('an elevated station crown can enter the shot above its anchor', () => {
  const look = stationView({ size: [40, 40, 40], center: [0, 20, 0] });
  look(0, 0, -9400);
  assert.deepEqual(look(0, -122, -160), ['lod2', 'lod0']);
});
