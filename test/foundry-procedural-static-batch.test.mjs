import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Frustum, Matrix4, OrthographicCamera, Scene } from 'three';
import { buildFoundryLevelRows } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';

test('Foundry packs visible floor paint in one draw and restores the full authored order', () => {
  const scene = new Scene();
  const foundry = createFoundrySet(scene, { gpu: { tier: 'integrated' } });
  try {
    scene.updateMatrixWorld(true);
    const meshes = foundry.root.children.filter(mesh => mesh.name === 'Foundry floor paint');
    assert.equal(meshes.length, 1);
    const mesh = meshes[0];
    const { geometry, material, instanceMatrix: matrices, instanceColor: colors } = mesh;
    assert.equal(mesh.castShadow, false);
    assert.equal(mesh.receiveShadow, true);
    const full = buildFoundryLevelRows().paint.length;
    const authoredMatrices = matrices.array.slice();
    const authoredColors = colors.array.slice();
    const version = matrices.version;
    assert.equal(mesh.count, full);
    assert.equal(foundry.applyStaticSectorVisibility(null), false);

    const pair = (matrixRows, colorRows, i) => [
      ...matrixRows.subarray(i * 16, i * 16 + 16), ...colorRows.subarray(i * 3, i * 3 + 3),
    ].join(',');
    const authored = Array.from({ length: full }, (_, i) => pair(authoredMatrices, authoredColors, i));
    const view = new OrthographicCamera(-220, 220, 125, -125, 1, 900);
    view.up.set(0, 0, 1);
    const frustum = new Frustum();
    const projection = new Matrix4();
    const transform = new Matrix4();
    const bounds = new Box3();
    const placeView = (x, z) => {
      view.position.set(x, 400, z);
      view.lookAt(x, 0, z);
      view.updateMatrixWorld(true);
      frustum.setFromProjectionMatrix(projection.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
    };
    const activePairs = () => Array.from({ length: mesh.count }, (_, i) => pair(matrices.array, colors.array, i));
    const checkActive = () => {
      assert.ok(mesh.count > 0 && mesh.count < full / 3);
      const active = activePairs();
      const retained = new Set();
      let previous = -1;
      for (const row of active) {
        const next = authored.indexOf(row, previous + 1);
        assert.ok(next > previous, 'matrices and pigments follow the authored order without dropping their pairing');
        retained.add(next);
        previous = next;
      }
      for (let i = 0; i < full; i++) {
        transform.fromArray(authoredMatrices, i * 16);
        if (frustum.intersectsBox(bounds.copy(geometry.boundingBox).applyMatrix4(transform))) {
          assert.ok(retained.has(i), 'a cell retains every mark that intersects the camera');
        }
      }
      return active;
    };
    placeView(0, 260);
    assert.equal(foundry.applyStaticSectorVisibility(view), true);
    const first = checkActive();
    assert.equal(matrices.version, version + 1);
    assert.equal(matrices.updateRanges.length, 1);
    assert.equal(colors.updateRanges.length, 1);
    assert.equal(foundry.applyStaticSectorVisibility(view), false);
    assert.equal(matrices.version, version + 1, 'a stable cell selection has no new upload');

    const pendingMatrixRange = matrices.updateRanges[0];
    placeView(-1850, -1100);
    assert.equal(foundry.applyStaticSectorVisibility(view), true);
    assert.notDeepEqual(checkActive(), first);
    assert.equal(matrices.updateRanges[0], pendingMatrixRange, 'pending updates share one range before upload');
    assert.equal(matrices.updateRanges.length, 1);
    assert.equal(colors.updateRanges.length, 1);
    assert.equal(matrices.updateRanges[0].start / 16, colors.updateRanges[0].start / 3);
    assert.equal(matrices.updateRanges[0].count / 16, colors.updateRanges[0].count / 3);

    placeView(10000, 10000);
    assert.equal(foundry.applyStaticSectorVisibility(view), true);
    assert.equal(mesh.count, 0);
    assert.equal(mesh.visible, false);
    assert.equal(matrices.version, version + 2, 'an empty view changes count without uploading bytes');
    assert.equal(foundry.applyStaticSectorVisibility(null), true);
    assert.equal(mesh.count, full);
    assert.equal(mesh.visible, true);
    assert.equal(mesh.geometry, geometry);
    assert.equal(mesh.material, material);
    assert.equal(mesh.instanceMatrix, matrices);
    assert.equal(mesh.instanceColor, colors);
    assert.deepEqual(matrices.array, authoredMatrices);
    assert.deepEqual(colors.array, authoredColors);
    assert.equal(foundry.applyStaticSectorVisibility(null), false);

    let releases = 0;
    mesh.addEventListener('dispose', () => { releases++; });
    foundry.dispose();
    assert.equal(releases, 1);
    assert.equal(mesh.parent.parent, null, 'disposing detaches the owning Foundry root');
  } finally { foundry.dispose(); }
});
