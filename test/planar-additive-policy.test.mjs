import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { configurePlanarAdditiveMaterial } from '../src/render/planarAdditivePolicy.js';

function planarAdditive(overrides = {}) {
  const material = new THREE.MeshBasicMaterial({
    color: 0x66ddff,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  Object.assign(material, overrides);
  return material;
}

const material = planarAdditive();
assert.equal(configurePlanarAdditiveMaterial(material), true);
assert.equal(material.forceSinglePass, true);
assert.equal(material.transparent, true);
assert.equal(material.opacity, 0.55);
assert.equal(material.blending, THREE.AdditiveBlending);
assert.equal(material.depthWrite, false);
assert.equal(material.side, THREE.DoubleSide);
assert.equal(configurePlanarAdditiveMaterial(material), false, 'policy is idempotent');

assert.equal(configurePlanarAdditiveMaterial(planarAdditive({ blending: THREE.NormalBlending })), false);
assert.equal(configurePlanarAdditiveMaterial(planarAdditive({ side: THREE.FrontSide })), false);
assert.equal(configurePlanarAdditiveMaterial(planarAdditive({ depthWrite: true })), false);
assert.equal(configurePlanarAdditiveMaterial(new THREE.MeshBasicMaterial()), false);

const visualFactorySource = await readFile(new URL('../src/render/visualFactory.js', import.meta.url), 'utf8');
// This read 3 while the gate portal had a canvas fallback face; a899c493b6 deleted that dead
// look code. The two planar additive materials left are the gate lens and the gate portal, each
// serving both the gate and wormhole variants.
assert.equal((visualFactorySource.match(/configurePlanarAdditiveMaterial\(/g) || []).length, 2,
  'the gate lens and gate portal (gate + wormhole) all use the policy');

console.log('planar-additive-policy: PASS');
