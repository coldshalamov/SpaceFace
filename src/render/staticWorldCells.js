import * as THREE from 'three';

const CELL_WIDTH = 64;
const CELLS_PER_BLOCK = 8;

// Fixed, unpickable decoration only. Each carrier is an identity child of the root,
// with frozen rows and no per-instance attributes beyond pose and optional colour.
// Keep one Three draw per carrier across *all* visible cells. Moving attachments,
// pickable bodies and casters stay with their original (possibly off-view) owners.
export function createStaticWorldCells(root, meshes) {
  const blocks = [];
  const batches = [];
  const blockLookup = new Map();
  const cellLookup = new Map();
  const matrix = new THREE.Matrix4();
  const bounds = new THREE.Box3();
  for (const mesh of meshes) {
    if (mesh.castShadow || !mesh.count) continue;
    const count = mesh.count;
    const matrices = mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const colors = mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage);
    const batch = {
      mesh, matrices, colors, dirty: false,
      residentRows: new Uint32Array(count), active: new Uint32Array(Math.ceil(count / 32)),
      authoredMatrices: matrices.array.slice(), authoredColors: colors?.array.slice(),
      matrixRange: { start: 0, count: 0 }, colorRange: { start: 0, count: 0 },
    };
    batches.push(batch);
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    // Three's own bounds must remain valid after any prefix is packed.
    mesh.computeBoundingSphere();
    for (let i = 0; i < count; i++) {
      mesh.getMatrixAt(i, matrix);
      const x = Math.floor(matrix.elements[12] / CELL_WIDTH);
      const z = Math.floor(matrix.elements[14] / CELL_WIDTH);
      const key = x + ',' + z;
      let cell = cellLookup.get(key);
      if (!cell) {
        const blockKey = Math.floor(x / CELLS_PER_BLOCK) + ',' + Math.floor(z / CELLS_PER_BLOCK);
        let block = blockLookup.get(blockKey);
        if (!block) {
          block = { cells: [], visible: true, bounds: new THREE.Box3() };
          blockLookup.set(blockKey, block);
          blocks.push(block);
        }
        cell = { runs: [], visible: true, bounds: new THREE.Box3() };
        block.cells.push(cell);
        cellLookup.set(key, cell);
      }
      cell.bounds.union(bounds.copy(mesh.geometry.boundingBox).applyMatrix4(matrix));
      let run = cell.runs[cell.runs.length - 1];
      if (run?.batch !== batch) {
        run = { batch, rows: [] };
        cell.runs.push(run);
      }
      run.rows.push(i);
      batch.active[i >>> 5] |= 1 << (i & 31);
      batch.residentRows[i] = i;
    }
  }
  // Include the entire transformed prop (even a beam crossing multiple cells),
  // with a cell of travel either side. Cuts and rebases use this frame's view.
  for (const block of blocks) {
    for (const cell of block.cells) {
      cell.bounds.min.x -= CELL_WIDTH;
      cell.bounds.min.z -= CELL_WIDTH;
      cell.bounds.max.x += CELL_WIDTH;
      cell.bounds.max.z += CELL_WIDTH;
      block.bounds.union(cell.bounds);
    }
  }
  const frustum = new THREE.Frustum();
  const clipFromRoot = new THREE.Matrix4();
  const previousClip = new THREE.Matrix4();
  let hasClip = false, coordinateSystem, reversedDepth;

  function updateRange(attribute, range, first, afterLast) {
    let start = first * attribute.itemSize;
    let end = afterLast * attribute.itemSize;
    // Several cameras can publish before the next native upload clears the last range.
    const pending = attribute.updateRanges[0];
    if (pending) {
      start = Math.min(start, pending.start);
      end = Math.max(end, pending.start + pending.count);
    }
    range.start = start;
    range.count = end - start;
    attribute.updateRanges[0] = range;
    attribute.needsUpdate = true;
  }

  function copyRow(attribute, authored, to, from) {
    const size = attribute.itemSize;
    for (let j = 0; j < size; j++) attribute.array[to * size + j] = authored[from * size + j];
  }

  // The light bake installs a complete, authored-order deck palette. It can finish after
  // a preview camera has already packed a subset. Keep both current and spare slots valid.
  function refreshColors(mesh) {
    const { colors, authoredColors, residentRows, colorRange } = batches.find(batch => batch.mesh === mesh);
    authoredColors.set(colors.array);
    for (let i = 0; i < residentRows.length; i++) {
      if (residentRows[i] !== i) copyRow(colors, authoredColors, i, residentRows[i]);
    }
    updateRange(colors, colorRange, 0, residentRows.length);
  }

  function pack(batch) {
    const { mesh, active, residentRows, matrices, colors, authoredMatrices, authoredColors, matrixRange, colorRange } = batch;
    batch.dirty = false;
    let count = 0;
    let dirtyStart = residentRows.length;
    let dirtyEnd = 0;
    // Visit set bits in ascending authored order so coplanar paint keeps its order.
    for (let word = 0; word < active.length; word++) {
      for (let bits = active[word]; bits; bits &= bits - 1) {
        const i = word * 32 + 31 - Math.clz32(bits & -bits);
        if (residentRows[count] !== i) {
          copyRow(matrices, authoredMatrices, count, i);
          if (colors) copyRow(colors, authoredColors, count, i);
          residentRows[count] = i;
          dirtyStart = Math.min(dirtyStart, count);
          dirtyEnd = count + 1;
        }
        count++;
      }
    }
    if (dirtyEnd > dirtyStart) {
      updateRange(matrices, matrixRange, dirtyStart, dirtyEnd);
      if (colors) updateRange(colors, colorRange, dirtyStart, dirtyEnd);
    }
    mesh.count = count;
    mesh.visible = count > 0;
  }

  function publish(camera) {
    if (camera) {
      camera.updateWorldMatrix(true, false);
      clipFromRoot.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(root.matrixWorld);
      if (hasClip && coordinateSystem === camera.coordinateSystem && reversedDepth === camera.reversedDepth
          && previousClip.equals(clipFromRoot)) return false;
      previousClip.copy(clipFromRoot);
      coordinateSystem = camera.coordinateSystem;
      reversedDepth = camera.reversedDepth;
      frustum.setFromProjectionMatrix(clipFromRoot, coordinateSystem, reversedDepth);
    } else if (!hasClip) return false;
    hasClip = !!camera;
    let changed = false;
    for (const block of blocks) {
      const inView = !camera || frustum.intersectsBox(block.bounds);
      if (!inView && !block.visible) continue;
      block.visible = inView;
      for (const cell of block.cells) {
        const visible = inView && (!camera || frustum.intersectsBox(cell.bounds));
        if (visible === cell.visible) continue;
        cell.visible = visible;
        changed = true;
        for (const { batch, rows } of cell.runs) {
          batch.dirty = true;
          for (const i of rows) batch.active[i >>> 5] ^= 1 << (i & 31);
        }
      }
    }
    if (changed) for (const batch of batches) if (batch.dirty) pack(batch);
    return changed;
  }
  return { publish, refreshColors };
}
