import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SpaceBackground } from '../src/render/spaceBackground.js';
import { setBackdropSuppressed } from '../src/render/backdropSuppression.js';
import { collectOpeningSubmissionLeaves } from '../src/render/openingSubmissionPlan.js';
import * as parallax from '../src/render/parallaxLayers.js';

test('returning from an enclosed room restores the opening sky before a live update', () => {
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  const sky = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const dormant = new THREE.Group();
  dormant.visible = false;
  const planetLight = new THREE.DirectionalLight();
  group.add(sky, dormant, planetLight);
  scene.add(group);
  const background = Object.assign(Object.create(SpaceBackground.prototype), {
    group, planetLight, _planetLightLevel: 0.5,
  });
  parallax.init(scene, {}, null);
  const activeParallax = parallax.activeGroups().filter(layer => layer.visible);
  const room = {};
  try {
    assert.ok(activeParallax.length > 0);
    setBackdropSuppressed(room, true);
    assert.equal(background.syncBackdropVisibility(), true);
    assert.equal(parallax.syncBackdropVisibility(), true);
    assert.deepEqual(collectOpeningSubmissionLeaves(group), []);
    assert.equal(planetLight.intensity, 0);
    assert.ok(activeParallax.every(layer => !layer.visible));

    setBackdropSuppressed(room, false);
    assert.equal(background.syncBackdropVisibility(), false);
    assert.equal(parallax.syncBackdropVisibility(), false);
    assert.deepEqual(collectOpeningSubmissionLeaves(group), [sky]);
    assert.ok(activeParallax.every(layer => layer.visible));
    assert.equal(planetLight.intensity, 0.11);
    assert.equal(dormant.visible, false);
  } finally {
    setBackdropSuppressed(room, false);
    parallax.dispose();
    sky.geometry.dispose();
    sky.material.dispose();
  }
});
