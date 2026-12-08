import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SelectionSigil, SIGIL_PARTICLE_COUNT, SELECTION_SIGIL_RENDER_ORDER, SELECTION_SIGIL_INK_RENDER_ORDER } from '../src/render/selectionSigil.js';

// Rule (sigil-particles): the dark pool is an early 'over' draw, sorted before trails (4), rope and combat
// sprites (9-13); the light is one additive Points draw, so it stays commutative with every other
// additive effect and never darkens anything that draws under it.
test('the pool draws early and over; the particles are one additive draw at the old order', () => {
  const sigil = new SelectionSigil(null);
  const pool = sigil.mesh;
  assert.ok(pool.renderOrder > 2.5 && pool.renderOrder < 4, 'pool sorts after floorMarks (2.5), before trails (4)');
  assert.equal(pool.material.blending, THREE.CustomBlending);
  assert.equal(pool.material.blendDst, THREE.OneMinusSrcAlphaFactor);
  const points = [];
  sigil.mesh.traverse((o) => { if (o.isPoints) points.push(o); });
  assert.equal(points.length, 1, 'one particle draw');
  assert.equal(points[0].material.blending, THREE.AdditiveBlending);
  assert.ok(points[0].renderOrder >= SELECTION_SIGIL_RENDER_ORDER);
  assert.ok(SELECTION_SIGIL_INK_RENDER_ORDER < 4);
  sigil.dispose();
});

// Rule (sigil-particles; owner 12-08: "made of shifting particles and neon light, not solid at all"): the
// marker is a swarm of light, not a model. One Points draw over a STATIC attribute buffer; no other
// meshes, no solid ring geometry, and nothing re-uploaded per frame.
test('the sigil is a dark pool plus one particle draw over a static buffer', () => {
  const sigil = new SelectionSigil(null);
  const draws = [];
  sigil.mesh.traverse((o) => { if (o.isMesh || o.isPoints) draws.push(o); });
  assert.equal(draws.length, 2, 'dark pool + particles');
  const points = draws.find((o) => o.isPoints);
  const n = points.geometry.getAttribute('position').count;
  assert.equal(n, SIGIL_PARTICLE_COUNT);
  assert.ok(n >= 1000 && n <= 3500, 'on the order of 1-3k particles');
  const seed = points.geometry.getAttribute('aSeed');
  const slot = points.geometry.getAttribute('position');
  const v0 = [seed.version, slot.version];
  for (let i = 0; i < 30; i++) sigil.setSubject({ id: 1, radius: 8, klass: 'hostile' }, 3, 4, 1 / 60, null);
  assert.deepEqual([seed.version, slot.version], v0, 'no per-frame buffer upload');
  sigil.dispose();
});

// Rule (sigil-particles): accessibility lives in uniforms. Reduced motion freezes the clock and assembles at
// once; reduced flash switches off the travelling packets and ripple while the figure stays.
test('reduced motion holds the clock still; reduced flash sets the calm flag', () => {
  const still = new SelectionSigil(null);
  const settings = { video: { motionReduce: true, flashReduce: false }, accessibility: {} };
  for (let i = 0; i < 20; i++) still.setSubject({ id: 1, radius: 8, klass: 'hostile' }, 0, 0, 1 / 60, settings);
  assert.equal(still._u.uPhase.value, 0, 'no drift or hue cycling');
  assert.equal(still._u.uInstant.value, 1, 'instant assembly');
  assert.equal(still._u.uCalm.value, 0);
  still.dispose();
  const calm = new SelectionSigil(null);
  calm.setSubject({ id: 1, radius: 8, klass: 'hostile' }, 0, 0, 1 / 60, { video: { flashReduce: true }, accessibility: {} });
  assert.equal(calm._u.uCalm.value, 1);
  assert.equal(calm._u.uOut.value, 0, 'full strength in reach');
  calm.dispose();
});
