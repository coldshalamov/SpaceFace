import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SelectionSigil, SELECTION_SIGIL_RENDER_ORDER, SELECTION_SIGIL_INK_RENDER_ORDER } from '../src/render/selectionSigil.js';

test('selection seats the clockwork above early ink without darkening trails or combat', () => {
  const sigil = new SelectionSigil(null);
  const pool = sigil.mesh;
  assert.ok(pool.renderOrder > 2.5 && pool.renderOrder < 4);
  assert.equal(pool.renderOrder, SELECTION_SIGIL_INK_RENDER_ORDER);
  assert.equal(pool.material.blending, THREE.CustomBlending);
  assert.equal(pool.material.blendDst, THREE.OneMinusSrcAlphaFactor);
  assert.equal(pool.children.length, 1);
  const light = pool.children[0];
  assert.equal(light.renderOrder, SELECTION_SIGIL_RENDER_ORDER);
  assert.equal(light.material.blending, THREE.AdditiveBlending);
  assert.ok(light.isMesh && light.material.depthTest && !light.material.depthWrite);
  const slot = light.geometry.getAttribute('position');
  assert.equal(slot.count, 4, 'one analytic light surface replaces the scattered point cloud');
  const version = slot.version;
  for (let i = 0; i < 30; i++) sigil.setSubject({ id: 1, radius: 8, klass: 'hostile' }, 3, 4, 1 / 60, null);
  assert.equal(slot.version, version, 'no per-frame buffer upload');
  assert.ok(light.position.y > 0);
  sigil.dispose();
});

// Rule (sigil-particles): accessibility lives in uniforms. Reduced motion freezes the clock and assembles at
// once; reduced flash switches off the travelling packets and ripple while the figure stays.
test('reduced motion holds the clock still; reduced flash sets the calm flag', () => {
  const still = new SelectionSigil(null);
  const settings = { video: { motionReduce: true, flashReduce: false }, accessibility: {} };
  for (let i = 0; i < 20; i++) still.setSubject({ id: 1, radius: 8, klass: 'hostile' }, 0, 0, 1 / 60, settings);
  assert.equal(still._u.uPhase.value, 0, 'no drift or hue cycling');
  still.setBeat(5);
  still.setSubject({ id: 1, radius: 8, klass: 'hostile' }, 0, 0, 1 / 60, settings);
  assert.equal(still._u.uStepped.value, 0, 'the shared escapement is held too');
  assert.equal(still._u.uInstant.value, 1, 'instant assembly');
  assert.equal(still._u.uCalm.value, 0);
  still.dispose();
  const calm = new SelectionSigil(null);
  calm.setSubject({ id: 1, radius: 8, klass: 'hostile' }, 0, 0, 1 / 60, { video: { flashReduce: true }, accessibility: {} });
  assert.equal(calm._u.uCalm.value, 1);
  assert.equal(calm._u.uOut.value, 0, 'full strength in reach');
  calm.dispose();
});
