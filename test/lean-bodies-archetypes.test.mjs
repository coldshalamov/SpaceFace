import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldSubmitEntityMesh } from '../src/render/entityMeshVisibility.js';

test('visible ordinary bodies keep their entity mesh', () => {
  assert.equal(shouldSubmitEntityMesh({ entity: { id: 1, type: 'ship' }, onLiveGlass: true }), true);
});
