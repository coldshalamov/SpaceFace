import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, BoxGeometry, Frustum, InstancedMesh, Matrix4, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, Scene, Vector3 } from 'three';
import { foundryBreachId } from '../src/data/foundryHall.js';
import { createFoundryBreaches } from '../src/render/arenaSets/foundryBreach.js';
import { buildFoundryLevelRows } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { createStaticWorldCells } from '../src/render/staticWorldCells.js';

test('fixed steel and fixtures keep every visible face on a translated hall, with no spare draws', t => {
  const scene = new Scene();
  const foundry = createFoundrySet(scene, { gpu: { tier: 'integrated' } });
  t.after(() => foundry.dispose());
  scene.position.set(4500, 25, -2000);
  scene.updateMatrixWorld(true);
  const targets = ['Foundry steel plating', 'Foundry work-lamp lenses',
    'Foundry machinery and trusses', 'Foundry press frames'].map(name => {
    const mesh = foundry.root.getObjectByName(name);
    assert.equal(mesh.castShadow, false);
    assert.ok(mesh.count > 0);
    return { mesh, count: mesh.count, matrices: mesh.instanceMatrix.array.slice(), colors: mesh.instanceColor?.array.slice(),
      islands: mesh.geometry.attributes.foundryIsland?.array.slice() };
  });
  const deck = targets[0].mesh;
  assert.equal(deck.receiveShadow, true);
  assert.equal(deck.geometry.index.count, 14 * 3, 'all fourteen authored triangles remain');
  assert.equal(deck.geometry.getAttribute('position').count, 24, 'top and hard edges share vertices within each face');
  assert.equal(deck.geometry.getAttribute('uv').count, 24);
  const view = new PerspectiveCamera(40, 16 / 9, 1, 2400);
  const matrix = new Matrix4(), projection = new Matrix4(), box = new Box3(), focus = new Vector3();
  const frustum = new Frustum();
  for (const target of targets) {
    focus.setFromMatrixPosition(matrix.fromArray(target.matrices)).applyMatrix4(target.mesh.matrixWorld);
    view.position.set(focus.x + 160, focus.y + 520, focus.z + 210);
    view.lookAt(focus);
    foundry.applyStaticSectorVisibility(view);
    assert.ok(target.mesh.count > 0, target.mesh.name);
    assert.ok(deck.count < targets[0].count / 2, 'a play-sized frustum excludes the distant deck');
    assert.ok(targets[2].mesh.count < targets[2].count / 2, 'the same view excludes distant machinery');
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
    for (const { mesh, matrices, colors, islands, count } of targets) {
      const version = mesh.instanceMatrix.version;
      const active = new Set();
      let source = 0;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        active.add(matrix.elements.join(','));
        // Every drawn row keeps its relative order, tint and atlas region.
        while (source < count && !matrix.equals(projection.fromArray(matrices, source * 16))) source++;
        assert.ok(source < count, mesh.name);
        if (colors) assert.deepEqual(mesh.instanceColor.array.subarray(i * 3, i * 3 + 3), colors.subarray(source * 3, source * 3 + 3));
        if (islands) assert.deepEqual(mesh.geometry.attributes.foundryIsland.array.subarray(i * 4, i * 4 + 4),
          islands.subarray(source * 4, source * 4 + 4));
        source++;
      }
      for (let i = 0; i < count; i++) {
        matrix.fromArray(matrices, i * 16);
        box.copy(mesh.geometry.boundingBox).applyMatrix4(matrix).applyMatrix4(mesh.matrixWorld);
        if (frustum.intersectsBox(box)) assert.ok(active.has(matrix.elements.join(',')), mesh.name);
      }
      foundry.applyStaticSectorVisibility(view);
      assert.equal(mesh.instanceMatrix.version, version, 'an unchanged camera has no new uploads');
      if (!colors) assert.equal(mesh.instanceColor, null, 'plain fixtures keep their original shader layout');
    }
  }
  foundry.applyStaticSectorVisibility(null);
  for (const { mesh, count, matrices, colors, islands } of targets) {
    assert.equal(mesh.count, count);
    assert.deepEqual(mesh.instanceMatrix.array, matrices);
    if (colors) assert.deepEqual(mesh.instanceColor.array, colors);
    if (islands) assert.deepEqual(mesh.geometry.attributes.foundryIsland.array, islands);
  }
});

test('a sheared wall follows its bodies across cells, then returns to its original draw slots', () => {
  const scene = new Scene();
  const rows = Array.from({ length: 12 }, (_, i) => [i === 0 ? 0 : i === 11 ? 10 : 3000, 0, 0, 1, 1, 1, 0, 0]);
  const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), rows.length);
  scene.add(mesh);
  const matrix = new Matrix4();
  rows.forEach(([x], i) => mesh.setMatrixAt(i, matrix.makeTranslation(x, 0, 0)));
  const initial = mesh.instanceMatrix.array.slice();
  const cells = createStaticWorldCells(scene, [mesh]);
  const breaches = createFoundryBreaches(mesh, rows, [
    { start: 1, end: 11, piece: { id: 'wall', breach: { radius: 4 } } },
  ], cells.movingRows(mesh));
  const view = new PerspectiveCamera(50, 1, 1, 120);
  view.position.set(0, 30, 60);
  view.lookAt(0, 0, 0);
  cells.publish(view);
  assert.equal(mesh.count, 2);
  function frame(roomSolidId, x) {
    breaches.begin();
    breaches.observe({ data: { roomSolidId, foundryHallPiece: true }, pos: { x, y: 0, z: 0 } });
    breaches.frame(1 / 60, { x: 0, z: 0 });
    mesh.getMatrixAt(1, matrix);
    return matrix.elements[12];
  }
  assert.equal(frame('survival-room-w0-wall', 3000), 10);
  assert.equal(frame(foundryBreachId('wall', -1), 5), 5);
  assert.equal(mesh.count, 12);
  assert.equal(frame(foundryBreachId('wall', -1), 8), 8, 'the body moves even when the camera is still');
  assert.equal(frame('survival-room-w0-wall', 3000), 10);
  assert.equal(mesh.count, 2);
  cells.publish(null);
  assert.deepEqual(mesh.instanceMatrix.array, initial);
});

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

    placeView(-1850, -1100);
    assert.equal(foundry.applyStaticSectorVisibility(view), true);
    assert.notDeepEqual(checkActive(), first);
    for (const [buffer, original] of [[matrices, authoredMatrices], [colors, authoredColors]]) {
      const uploaded = original.slice();
      for (const { start, count } of buffer.updateRanges) {
        uploaded.set(buffer.array.subarray(start, start + count), start);
      }
      assert.deepEqual(uploaded, buffer.array, 'independent pose and paint ranges cover both cameras before upload');
    }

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
