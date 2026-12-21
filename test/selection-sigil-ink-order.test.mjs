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

// FX-50: the carry lands on the rim and the existing teeth assemble from that point behind one wave;
// the vernier shares the free pointer's escapement beat; the old mark leaves within ~120 ms.
test('capture: the teeth assemble from the stroke landing point, once, within the clamp', async () => {
  const { SIGIL_CAPTURE_SECONDS, SIGIL_RETRACT_SECONDS, SIGIL_DEFAULT_ENTRY } = await import('../src/render/selectionSigil.js');
  assert.ok(SIGIL_CAPTURE_SECONDS <= 0.2 && SIGIL_RETRACT_SECONDS <= 0.13, 'decorative travel stays near 120 ms');
  const sigil = new SelectionSigil(null);
  sigil.setSubject({ id: 1, radius: 8, klass: 'hostile', entry: -0.6 }, 0, 0, 1 / 60, null);
  assert.equal(sigil._u.uEntry.value, -0.6, 'the wave starts where the stroke landed');
  sigil.setSubject({ id: 1, radius: 8, klass: 'hostile', entry: 2.0 }, 0, 0, 1 / 60, null);
  assert.equal(sigil._u.uEntry.value, -0.6, 'a held lock keeps its landing point');
  sigil.setSubject({ id: 2, radius: 8, klass: 'hostile' }, 0, 0, 1 / 60, null);
  assert.equal(sigil._u.uEntry.value, SIGIL_DEFAULT_ENTRY, 'no stroke (pad, lab): a fixed screen-top entry');
  const frag = sigil._light.material.fragmentShader;
  assert.match(frag, /uEntry/);
  assert.doesNotMatch(frag, /wake/, 'the old four-arc wake no longer competes with the capture wave');
  let n = 0;
  while (sigil.mesh.visible && n < 60) { sigil.clear(1 / 60, null); n++; }
  assert.ok(n <= Math.ceil(SIGIL_RETRACT_SECONDS * 60) + 1, `folded in ${n} frames`);
  sigil.dispose();
});

test('the vernier ticks on the free pointer beat; reduced motion holds it', async () => {
  const { escapementTicks, FREE_POINTER } = await import('../src/render/freePointer.js');
  const sigil = new SelectionSigil(null);
  const detent = Math.PI * 2 / 30;
  for (const t of [0.05, 0.5, FREE_POINTER.beatS * 3 + 0.04, 40.2]) {
    sigil.setBeat(t);
    sigil.setSubject({ id: 1, radius: 8, klass: 'hostile' }, 0, 0, 1 / 60, null);
    const ticks = escapementTicks(t);
    const want = ((Math.floor(ticks) % 30) + ticks - Math.floor(ticks)) * detent;
    assert.ok(Math.abs(sigil._u.uStepped.value - want) < 1e-9, `same phase at ${t}s`);
  }
  const still = new SelectionSigil(null);
  still.setBeat(3.3);
  still.setSubject({ id: 1, radius: 8, klass: 'hostile' }, 0, 0, 1 / 60, { video: { motionReduce: true }, accessibility: {} });
  assert.equal(still._u.uStepped.value, 0);
  sigil.dispose(); still.dispose();
});
