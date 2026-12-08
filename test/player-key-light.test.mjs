import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createFlightOverheadPresentation } from '../src/render/flightOverheadPresentation.js';

const mesh = (x, z) => ({ position: { x, y: 0, z }, rotation: { y: 0 } });

test('player key light registers once, tracks the player, follows reducedFlash', () => {
  const scene = new THREE.Scene();
  const p = createFlightOverheadPresentation(scene);
  assert.ok(p.keyLight, 'key light exists');
  assert.equal(p.keyLight.color.getHex(), 0xffd9a0);
  // Never outranks event flashes (secondary events are class 2, major 3) for a GPU slot.
  assert.ok(p.keyLight.priority == null || p.keyLight.priority <= 1, 'key light priority stays at or below the cooldown class');
  const state = {};
  const ent = { id: 7, radius: 6 };
  p.sync(ent, mesh(10, -20), 0.016, state, {});
  assert.equal(p.keyLight.intensity, 1.2);
  assert.equal(p.keyLight.position.x, 10);
  assert.equal(p.keyLight.position.z, -20);
  p.sync(ent, mesh(40, 5), 0.016, state, {});
  assert.equal(p.keyLight.position.x, 40);
  assert.equal(p.keyLight.position.z, 5);
  p.sync(ent, mesh(40, 5), 0.016, state, { reducedFlash: true });
  assert.equal(p.keyLight.intensity, 0.6);
  p.sync(null, null, 0.016, state, {});
  assert.equal(p.keyLight.intensity, 0);
  p.dispose();
});
