import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEntityMeshVisibility } from '../src/render/entityMeshVisibility.js';
import { updateEntityViewMotion } from '../src/render/entityViewMotion.js';

test('mesh visibility writes only on an actual visibility change', () => {
  const mesh = { visible: true };
  assert.equal(applyEntityMeshVisibility(mesh, true), false);
  assert.equal(mesh.visible, true);
  assert.equal(applyEntityMeshVisibility(mesh, false), true);
  assert.equal(mesh.visible, false);
  assert.equal(applyEntityMeshVisibility(mesh, false), false);
});

// The source-spelling checks for the _submitVisibilityOptions/_livingMachineOptions bags, the
// _appliedLodLevel gate and the applyEntityMeshVisibility(mesh, wantsVisible) call were removed:
// they matched variable spellings, not behaviour (the bags were superseded by positional args
// and liveMeshSubmission; visibility-change gating is covered behaviourally above).
test('the visible sweep gates repeated damage-state writes', () => {
  let calls = 0;
  const userData = { _dmgHull: 50, _dmgShield: 10, _dmgAlive: true, updateDamageState() { calls++; } };
  const entity = { id: 1, hull: 50, shield: 10, alive: true };
  const frame = { owner: { state: {} }, simNow: 1, presFrameDt: 0, a11y: {}, authoredNow: 1 };
  updateEntityViewMotion(frame, entity, {}, userData, 'ship', false, true, true);
  assert.equal(calls, 0, 'unchanged hull/shield does not rewrite damage state');
  entity.hull = 40;
  updateEntityViewMotion(frame, entity, {}, userData, 'ship', false, true, true);
  assert.equal(calls, 1, 'changed hull writes damage state once');
  updateEntityViewMotion(frame, entity, {}, userData, 'ship', false, true, true);
  assert.equal(calls, 1, 'latched hull does not rewrite again');
});
