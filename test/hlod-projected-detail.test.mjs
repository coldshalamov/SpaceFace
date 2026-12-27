import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  applyProjectedDetailLod,
  attachPlaceHlod,
  attachStationHlod,
  isFarDetailSurface,
} from '../src/render/hlod.js';

function mesh(name, tags = {}) {
  const object = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
  object.name = name;
  object.userData.spacefaceTags = tags;
  return object;
}

test('station HLOD keeps identity and hides far greebles at lod2', () => {
  const root = new THREE.Group();
  const hull = mesh('Hull');
  const greeble = mesh('Greeble_A', { greeble: true });
  const decal = mesh('Decal_Warn', { decal: true });
  root.add(hull, greeble, decal);
  const station = attachStationHlod(root, {
    type: 'station',
    radius: 80,
    data: { stationId: 'station_probe', dockRadius: 80 },
  });
  station.userData.updateLod('lod2');
  assert.equal(station.uuid, root.uuid);
  assert.equal(hull.visible, true);
  assert.equal(greeble.visible, false);
  assert.equal(decal.visible, false);
  assert.ok(station.userData.hlod.farDetailHidden >= 2);
  station.userData.updateLod('lod0');
  assert.equal(greeble.visible, true);
  assert.equal(decal.visible, true);
});

test('place HLOD uses the same projected-detail helper', () => {
  const root = new THREE.Group();
  const antenna = mesh('Antenna_Array');
  root.add(mesh('PlaceHull'), antenna);
  assert.equal(isFarDetailSurface(antenna), true);
  attachPlaceHlod(root, { type: 'fx', radius: 40, data: { placeId: 'place_probe' } });
  assert.equal(applyProjectedDetailLod(root, 'lod2'), 1);
  assert.equal(antenna.visible, false);
});

test('an unswept station uses the camera until the first ordinary presentation update', () => {
  const scene = new THREE.Scene(), root = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
  const viewport = { width: 1920, height: 1080 };
  const tiers = ['lod0', 'lod1', 'lod2'].map(lod => mesh('Hull', { lod }));
  const depth = mesh('Hull_OpaqueDepthPrepass');
  depth.userData.spacefaceDepthRole = 'station-occluder';
  depth.layers.enable(4);
  root.add(...tiers, depth);
  root.userData.authoredAssetState = 'loading';
  let selections = 0;
  root.userData.updateLod = level => {
    selections++;
    for (const leaf of tiers) leaf.visible = leaf.userData.spacefaceTags.lod === level;
  };
  attachStationHlod(root, { type: 'station', radius: 70 });
  scene.add(root);
  const look = z => {
    root.position.z = -z;
    scene.userData.updateDistantStations(camera, viewport);
  };
  look(9400);
  assert.equal(selections, 0, 'allow detached preparation to finish');
  root.userData.authoredAssetState = 'authored';
  look(9400);
  assert.deepEqual(tiers.map(m => m.visible), [false, false, true]);
  assert.equal(depth.layers.test(camera.layers), false);
  look(3500);
  look(-9400);
  assert.equal(selections, 1, 'hysteresis holds and a turn away does no work');
  look(2300);
  assert.deepEqual(tiers.map(m => m.visible), [false, true, false]);
  assert.equal(depth.layers.test(camera.layers), false);
  look(400);
  assert.deepEqual(tiers.map(m => m.visible), [true, false, false]);
  assert.equal(depth.layers.mask, 17, 'restore the original depth and shadow layers');
  root.userData._appliedLodLevel = 'lod0';
  look(9400);
  assert.equal(selections, 3);
  assert.equal(scene.userData.updateDistantStations, undefined);
  scene.remove(root);
  root.userData._appliedLodLevel = undefined;
  scene.add(root);
  look(9400);
  assert.equal(tiers[2].visible, true);
  scene.remove(root);
  assert.equal(scene.userData.updateDistantStations, undefined);
});

test('HLOD restores the owner visibility present when entering far LOD', () => {
  for (const pooled of [false, true]) {
    const root = new THREE.Group();
    const detail = mesh('Greeble_Changing', { greeble: true });
    if (pooled) {
      detail.userData.asteroidInstanceAdopted = true;
      detail.userData.poolLeafVisible = false;
      detail.visible = false;
    } else detail.visible = false;
    root.add(detail);
    applyProjectedDetailLod(root, 'lod0');
    if (pooled) detail.userData.poolLeafVisible = true;
    else detail.visible = true;
    assert.equal(applyProjectedDetailLod(root, 'lod2'), 1);
    applyProjectedDetailLod(root, 'lod0');
    assert.equal(pooled ? detail.userData.poolLeafVisible : detail.visible, true,
      pooled ? 'pooled detail should return' : 'detail should return');
  }
});
