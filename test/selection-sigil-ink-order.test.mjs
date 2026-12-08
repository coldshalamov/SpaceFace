import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SelectionSigil, SELECTION_SIGIL_RENDER_ORDER, SELECTION_SIGIL_INK_RENDER_ORDER } from '../src/render/selectionSigil.js';

// Rule (fix-selection-ink-order): the dark ink is its own early 'over' draw, sorted before trails (4),
// rope and combat sprites (9-13); the two lit layers are plain additive, so they stay commutative with
// every other additive effect and never darken anything that draws under them.
test('ink draws early and over; lit layers are additive at their old orders', () => {
  const sigil = new SelectionSigil(null);
  const draws = [];
  sigil.mesh.traverse((o) => { if (o.isMesh && o.material.uniforms && o.material.uniforms.uInkOnly) draws.push(o); });
  const ink = draws.filter((o) => o.material.uniforms.uInkOnly.value === 1);
  const lit = draws.filter((o) => o.material.name === 'sf-selection-sigil' && o.material.uniforms.uInkOnly.value === 0);
  assert.equal(ink.length, 2);
  assert.equal(lit.length, 2);
  for (const o of ink) {
    assert.ok(o.renderOrder > 2.5 && o.renderOrder < 4, 'ink sorts after floorMarks (2.5), before trails (4)');
    assert.equal(o.material.blending, THREE.CustomBlending);
    assert.equal(o.material.blendDst, THREE.OneMinusSrcAlphaFactor);
  }
  for (const o of lit) assert.equal(o.material.blending, THREE.AdditiveBlending);
  assert.ok(SELECTION_SIGIL_INK_RENDER_ORDER < 4);
  assert.ok(Math.min(...lit.map((o) => o.renderOrder)) >= SELECTION_SIGIL_RENDER_ORDER);
  sigil.dispose();
});
