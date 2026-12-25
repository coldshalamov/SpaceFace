import assert from 'node:assert/strict';
import test from 'node:test';

import { createVisualFactory } from '../src/render/visualFactory.js';

test('generic payloads receive a semantic canister instead of the blue fallback box', () => {
  // e02ee47db1 added a thin amber CargoAmberPlacard panel to the canister:
  // a BoxGeometry is allowed only as that named amber placard, never as the
  // unnamed blue fallback box this test was written to keep out.
  const root = createVisualFactory().build({ type: 'payload', radius: 6, data: {} });
  const geometryTypes = [];
  const boxes = [];
  root.traverse((object) => {
    if (object.geometry) {
      geometryTypes.push(object.geometry.type);
      if (object.geometry.type === 'BoxGeometry') boxes.push(object);
    }
  });
  assert.equal(root.userData.interactionKind, 'payload');
  assert.equal(root.userData.visualLanguage, 'sealed-cargo-canister');
  assert.ok(geometryTypes.length >= 3);
  assert.ok(boxes.length >= 1, 'the canister carries its amber placard panel');
  for (const box of boxes) {
    assert.equal(box.name, 'CargoAmberPlacard', 'the only box allowed is the named amber placard');
    assert.equal(box.material.emissive.getHexString(), 'ffaa2b', 'the placard glows cargo amber, not fallback blue');
  }
});

test('unknown or failed visual types fail closed and never publish a visible blue box', () => {
  const root = createVisualFactory().build({ type: 'not-a-runtime-entity', radius: 20, data: {} });
  let renderables = 0;
  root.traverse((object) => { if (object.isMesh || object.isPoints || object.isLine) renderables++; });
  assert.equal(root.visible, false);
  assert.equal(root.userData.visualBuildFailed, true);
  assert.equal(renderables, 0);
});
