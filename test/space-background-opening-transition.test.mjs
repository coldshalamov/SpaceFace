import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SpaceBackground } from '../src/render/spaceBackground.js';
import { setBackdropSuppressed } from '../src/render/backdropSuppression.js';
import { collectOpeningSubmissionLeaves } from '../src/render/openingSubmissionPlan.js';
import { shadowCensusEpoch } from '../src/render/shadowDepthAdmission.js';
import * as parallax from '../src/render/parallaxLayers.js';

test('returning from an enclosed room restores the opening sky before a live update', () => {
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  const sky = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const dormant = new THREE.Group();
  dormant.visible = false;
  const planetLight = new THREE.DirectionalLight();
  const key = new THREE.DirectionalLight();
  group.add(sky, dormant, planetLight);
  scene.add(group, key);
  const background = Object.assign(Object.create(SpaceBackground.prototype), {
    group, planetLight, _planetLightLevel: 0.5,
  });
  const camera = new THREE.PerspectiveCamera();
  function visibleDirectionals() {
    const lights = [];
    scene.traverseVisible(object => {
      if (object.isDirectionalLight && object.layers.test(camera.layers)) lights.push(object);
    });
    return lights;
  }
  parallax.init(scene, {}, null);
  const activeParallax = parallax.activeGroups().filter(layer => layer.visible);
  const room = {};
  try {
    assert.ok(activeParallax.length > 0);
    assert.deepEqual(visibleDirectionals(), [planetLight, key]);
    const before = shadowCensusEpoch();
    setBackdropSuppressed(room, true);
    assert.equal(background.syncBackdropVisibility(), true);
    assert.equal(parallax.syncBackdropVisibility(), true);
    assert.deepEqual(collectOpeningSubmissionLeaves(group), []);
    assert.equal(planetLight.intensity, 0);
    assert.deepEqual(visibleDirectionals(), [key]);
    const enclosedEpoch = shadowCensusEpoch();
    assert.ok(enclosedEpoch > before);
    assert.equal(background.syncBackdropVisibility(), true);
    assert.equal(shadowCensusEpoch(), enclosedEpoch, 'the enclosed route keeps its shader census fixed');
    assert.ok(activeParallax.every(layer => !layer.visible));

    setBackdropSuppressed(room, false);
    assert.equal(background.syncBackdropVisibility(), false);
    assert.equal(parallax.syncBackdropVisibility(), false);
    assert.deepEqual(collectOpeningSubmissionLeaves(group), [sky]);
    assert.ok(activeParallax.every(layer => layer.visible));
    assert.deepEqual(visibleDirectionals(), [planetLight, key]);
    assert.equal(planetLight.intensity, 0.11);
    assert.ok(shadowCensusEpoch() > enclosedEpoch);
    assert.equal(dormant.visible, false);
  } finally {
    setBackdropSuppressed(room, false);
    parallax.dispose();
    sky.geometry.dispose();
    sky.material.dispose();
  }
});
