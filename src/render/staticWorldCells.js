import * as THREE from 'three';
import { createBufferPublisher } from './dynamicBufferRanges.js';

const CELL_WIDTH = 64;
const CELLS_PER_BLOCK = 8;

// Each attribute has its own runs: moving a row need not change its colour.
// Flush a run before writing the next one so even the publisher's first
// snapshot (before Three has uploaded the buffer) sees each edit in turn.
function createRowStream(attribute) {
  const { array, itemSize } = attribute.setUsage(THREE.DynamicDrawUsage);
  const authored = array.slice();
  const publish = createBufferPublisher(attribute);
  let first = 0, end = 0;

  function flush() {
    if (end > first) publish(first, end - first);
    first = end = 0;
  }

  function copy(to, from) {
    const target = to * itemSize, source = from * itemSize;
    let j = 0;
    while (j < itemSize && array[target + j] === authored[source + j]) j++;
    if (j === itemSize) return;
    if (to !== end) {
      flush();
      first = to;
    }
    for (; j < itemSize; j++) array[target + j] = authored[source + j];
    end = to + 1;
  }
  return { authored, copy, flush };
}

// One draw per unpickable carrier across all visible cells. Each mesh is
// an identity child of the root. Casters can matter off camera, so skip them.
// A detached row leaves its cell but keeps its authored slot and finish.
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
    const batch = {
      mesh, dirty: false, bounds: new THREE.Box3(), groups: [],
      matrices: createRowStream(mesh.instanceMatrix),
      colors: mesh.instanceColor && createRowStream(mesh.instanceColor),
      details: Object.values(mesh.geometry.attributes)
        .filter(a => a.isInstancedBufferAttribute && a.meshPerAttribute === 1)
        .map(createRowStream),
      residentRows: new Uint32Array(count), active: new Uint32Array(Math.ceil(count / 32)),
    };
    batches.push(batch);
    for (let i = 0; i < count; i++) {
      const x = Math.floor(batch.matrices.authored[i * 16 + 12] / CELL_WIDTH);
      const z = Math.floor(batch.matrices.authored[i * 16 + 14] / CELL_WIDTH);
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
      let run = cell.runs[cell.runs.length - 1];
      if (run?.batch !== batch) {
        run = { batch, rows: [] };
        cell.runs.push(run);
        batch.groups.push(run.rows);
      }
      run.rows.push(i);
      batch.active[i >>> 5] |= 1 << (i & 31);
      batch.residentRows[i] = i;
    }
  }
  const frustum = new THREE.Frustum();
  const clipFromRoot = new THREE.Matrix4();
  const previousClip = new THREE.Matrix4();
  let hasClip = false, boundsChanged = false, coordinateSystem, reversedDepth;

  // Harbour geometry can arrive with a subset packed and uploads pending.
  // Refit from the full authored poses, keeping the carriers and publishers.
  function refreshBounds() {
    for (const { mesh, bounds } of batches) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      bounds.makeEmpty();
    }
    for (const block of blocks) {
      block.bounds.makeEmpty();
      for (const cell of block.cells) {
        cell.bounds.makeEmpty();
        for (const { batch, rows } of cell.runs) {
          for (const i of rows) {
            matrix.fromArray(batch.matrices.authored, i * 16);
            bounds.copy(batch.mesh.geometry.boundingBox).applyMatrix4(matrix);
            batch.bounds.union(bounds);
            cell.bounds.union(bounds);
          }
        }
        // Include the entire transformed prop plus a cell of travel either side.
        cell.bounds.min.x -= CELL_WIDTH;
        cell.bounds.min.z -= CELL_WIDTH;
        cell.bounds.max.x += CELL_WIDTH;
        cell.bounds.max.z += CELL_WIDTH;
        block.bounds.union(cell.bounds);
      }
    }
    for (const { mesh, bounds } of batches) {
      bounds.getBoundingSphere(mesh.boundingSphere ??= new THREE.Sphere());
    }
    boundsChanged = true;
  }
  refreshBounds();

  // The light bake replaces the authored palette, never the packed scratch rows.
  function refreshColors(mesh, writePalette) {
    const { colors, residentRows } = batches.find(batch => batch.mesh === mesh);
    writePalette(colors.authored);
    for (let i = 0; i < mesh.count; i++) colors.copy(i, residentRows[i]);
    colors.flush();
  }

  // Decorations such as lenses must disappear with their supporting machinery,
  // even when the camera hasn't crossed a cell boundary.
  function setHiddenRows(mesh, hidden) {
    const batch = batches.find(b => b.mesh === mesh);
    batch.hidden = hidden;
    pack(batch);
  }

  // Rows the place itself has put away, whatever the camera's cutaway says about them. null brings them back.
  function setParkedRows(mesh, parked) {
    const batch = batches.find(b => b.mesh === mesh);
    batch.parked = parked;
    pack(batch);
  }

  // The collapse animation addresses physical parts by authored row,
  // never by the current draw slot. Include loose pieces even after they
  // fly outside their original cell. Reattaching restores cell culling.
  function movingRows(mesh) {
    const batch = batches.find(b => b.mesh === mesh);
    const loose = batch.loose = new Uint32Array(batch.active.length);
    mesh.frustumCulled = false; // its original sphere excludes loose pieces
    return {
      array: batch.matrices.authored,
      changed(start, end, moving) {
        for (let i = start; i < end; i++) {
          if (moving) loose[i >>> 5] |= 1 << (i & 31);
          else loose[i >>> 5] &= ~(1 << (i & 31));
        }
        batch.posesChanged = true;
      },
      flush() {
        if (batch.posesChanged) pack(batch);
      },
    };
  }

  function pack(batch) {
    const { mesh, active, residentRows, matrices, colors, details, loose } = batch;
    batch.dirty = false;
    let count = 0;
    // Visit set bits in ascending authored order so coplanar paint keeps its order.
    for (let word = 0; word < active.length; word++) {
      for (let bits = active[word] | (loose ? loose[word] : 0); bits; bits &= bits - 1) {
        const i = word * 32 + 31 - Math.clz32(bits & -bits);
        if (batch.parked?.[i]) continue;
        if (batch.hidden?.[i] && !(loose?.[word] & (1 << (i & 31)))) continue;
        const moved = residentRows[count] !== i;
        if (moved || batch.posesChanged || count >= mesh.count) matrices.copy(count, i);
        if (moved) {
          for (let j = 0; j < details.length; j++) details[j].copy(count, i);
          residentRows[count] = i;
        }
        // A spare slot can still hold the right pose but a pre-bake colour.
        if (colors && (moved || count >= mesh.count)) colors.copy(count, i);
        count++;
      }
    }
    matrices.flush();
    colors?.flush();
    for (const detail of details) detail.flush();
    batch.posesChanged = false;
    mesh.count = count;
    // The presented matrix walk defers hidden children. A cut can reveal one
    // after a rebase, between that walk and native frustum testing.
    if (count && !mesh.visible && mesh.matrixWorldNeedsUpdate) mesh.updateMatrixWorld();
    mesh.visible = count > 0;
  }

  function publish(camera) {
    if (camera) {
      camera.updateWorldMatrix(true, false);
      clipFromRoot.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(root.matrixWorld);
      if (hasClip && !boundsChanged && coordinateSystem === camera.coordinateSystem && reversedDepth === camera.reversedDepth
          && previousClip.equals(clipFromRoot)) return false;
      previousClip.copy(clipFromRoot);
      coordinateSystem = camera.coordinateSystem;
      reversedDepth = camera.reversedDepth;
      frustum.setFromProjectionMatrix(clipFromRoot, coordinateSystem, reversedDepth);
    } else if (!hasClip) return false;
    hasClip = !!camera;
    boundsChanged = false;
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
  // Share the spatial partition with local visibility tests (camera cutaways).
  const rowGroups = mesh => batches.find(batch => batch.mesh === mesh).groups;
  return { publish, refreshColors, refreshBounds, setHiddenRows, setParkedRows, movingRows, rowGroups };
}
