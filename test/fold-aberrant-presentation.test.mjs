import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFoldAberrantVisual } from '../src/render/foldAberrantVisual.js';

test('the Unclosed shows and clears a chord before drawing, even at a held fold phase', () => {
  const entity = {
    pos: { x: 100, z: -20 },
    data: { foldAberrant: { role: 'body', phase: 0.12, telegraph: {} } },
  };
  const root = buildFoldAberrantVisual(entity);
  root.position.set(entity.pos.x, 0, entity.pos.z);
  const chord = root.getObjectByName('SF_FoldChord');
  const rail = root.children.find(child => child.isInstancedMesh && child.count > 0);
  const initialVersion = rail.instanceMatrix.version;
  assert.equal(chord.visible, false);

  // The renderer supplies the live entity, which may replace the construction snapshot.
  const fold = { ...entity.data.foldAberrant, telegraph: { ax: 105, az: -30, bx: 135, bz: -10 } };
  const live = { pos: entity.pos, data: { foldAberrant: fold } };
  root.userData.updateRuntimeState(live);
  root.updateMatrixWorld(true);
  assert.equal(chord.visible, true);
  assert.equal(chord.matrixWorld.elements[12], 120);
  assert.equal(chord.matrixWorld.elements[14], -20);
  assert.equal(rail.instanceMatrix.version, initialVersion);

  fold.telegraph = {};
  fold.phase = 0.17;
  root.userData.updateRuntimeState(live);
  assert.equal(chord.visible, false);
  assert.ok(rail.instanceMatrix.version > initialVersion);
});
