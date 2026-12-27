// The body a ship wears while its finished hull is still loading. Every waiting ship of one kind
// is drawn together from the first frame it is seen: its parts come from visualOverrides' shared
// `standInMergedParts`, so a kind costs its two or three surfaces however many of it are waiting.
//
// These rows wait for nothing. The surfaces share the programs linked at the loading screen, so
// there is no candidate, no chunk admission and no compile between a ship appearing and its
// silhouette joining the batch.
import { Box3, DynamicDrawUsage, Frustum, InstancedBufferAttribute, InstancedMesh, Matrix4 } from 'three';

const FIRST_CAPACITY = 32;
const BATCHES = new WeakMap(); // scene -> Map(first shared geometry of the kind -> batch)
const frustum = new Frustum();
const clip = new Matrix4();
const rowBounds = new Box3();

// The merged surfaces already have bounds with their local part transforms baked in. A wing
// can be the only thing on screen, so take the whole set and keep unknown extents drawable.
function mergedBounds(leaves) {
  const bounds = new Box3();
  for (const leaf of leaves) {
    const box = leaf.geometry.boundingBox;
    if (!box || box.isEmpty()) return null;
    bounds.union(box);
  }
  return bounds;
}

function build(scene, batch, capacity) {
  const matrix = new InstancedBufferAttribute(new Float32Array(capacity * 16), 16).setUsage(DynamicDrawUsage);
  const outgoing = batch.meshes;
  batch.matrix = matrix;
  batch.capacity = capacity;
  batch.meshes = batch.parts.map(({ geometry, material }) => {
    const mesh = new InstancedMesh(geometry, material, 0);
    mesh.name = 'StandIn_Batch';
    mesh.instanceMatrix = matrix; // one upload serves every surface of the kind
    mesh.visible = false;
    mesh.frustumCulled = false; // rows are only written for ships the frame is drawing
    mesh.castShadow = mesh.receiveShadow = false;
    mesh.matrixAutoUpdate = false;
    mesh.userData.spacefaceSharedAsset = true;
    mesh.userData.authoredResolvingMarker = true;
    scene.add(mesh);
    return mesh;
  });
  for (const mesh of outgoing) {
    mesh.removeFromParent();
    mesh.dispose();
  }
}

/** Hand a waiting ship's silhouette to its kind's batch. Its own meshes stop drawing. */
export function joinStandInBatch(scene, owner, marker) {
  const data = marker?.userData;
  const leaves = data?.standInMergedGroup?.children;
  if (!scene?.isScene || !owner || !leaves?.length) return false;
  if (data.standInRow) return true;
  let batches = BATCHES.get(scene);
  if (!batches) BATCHES.set(scene, batches = new Map());
  const kind = leaves[0].geometry;
  let batch = batches.get(kind);
  if (!batch) {
    batch = { parts: leaves.map(({ geometry, material }) => ({ geometry, material })),
      meshes: [], rows: new Set(), bounds: mergedBounds(leaves), matrix: null, capacity: 0 };
    build(scene, batch, FIRST_CAPACITY);
    batches.set(kind, batch);
  }
  const row = { batch, owner, marker, drawn: false };
  batch.rows.add(row);
  data.standInRow = row;
  owner.__sfStandInRow = row;
  for (const leaf of leaves) {
    leaf.isMesh = false;
    leaf.userData.spacefaceInstanceProxy = true;
  }
  // Teardown of a substrate that never committed releases through this hook.
  const substrate = marker.parent;
  if (substrate?.userData && !data.standInReleaseHooked) {
    data.standInReleaseHooked = true;
    const previous = substrate.userData.admissionStandInRelease;
    substrate.userData.admissionStandInRelease = () => {
      leaveStandInBatch(marker);
      previous?.();
    };
  }
  return true;
}

/** The finished hull arrived, or the ship is gone: give the silhouette its own meshes back. */
export function leaveStandInBatch(marker) {
  const row = marker?.userData?.standInRow;
  if (!row) return false;
  row.batch.rows.delete(row);
  row.drawn = false;
  marker.userData.standInRow = null;
  if (row.owner.__sfStandInRow === row) row.owner.__sfStandInRow = null;
  for (const leaf of marker.userData.standInMergedGroup.children) {
    leaf.isMesh = true;
    delete leaf.userData.spacefaceInstanceProxy;
  }
  return true;
}

// true: shown. false: hidden or culled this frame. null: no longer in the scene.
function shown(node, scene) {
  let visible = true;
  for (; node; node = node.parent) {
    if (node === scene) return visible;
    if (!node.visible) visible = false;
  }
  return null;
}

/** Once per frame, after poses and culling are settled: one row for each waiting ship in view. */
export function syncStandInBatches(scene, camera = null) {
  const batches = BATCHES.get(scene);
  if (!batches) return 0;
  let view = null;
  let drawn = 0;
  for (const batch of batches.values()) {
    if (batch.rows.size > batch.capacity) build(scene, batch, Math.max(batch.rows.size, batch.capacity * 2));
    let count = 0;
    for (const row of batch.rows) {
      const group = row.marker.userData.standInMergedGroup;
      const visible = shown(group, scene);
      row.drawn = visible === true;
      if (visible === null) leaveStandInBatch(row.marker);
      if (!visible) continue;
      group.updateWorldMatrix(true, false);
      if (camera?.isCamera && !camera.isArrayCamera && batch.bounds) {
        // The contact band and loading skirt keep a ship posed well beyond the lens. Only
        // compact this colour draw, never the owner's visibility or admission eligibility.
        if (!view) {
          camera.updateWorldMatrix(true, false);
          clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(scene.matrixWorld);
          view = frustum.setFromProjectionMatrix(clip, camera.coordinateSystem, camera.reversedDepth);
        }
        // Keep the contact envelope at the edge too, so the colour pass need not recover
        // an almost-visible owner through its direct submission path.
        const margin = Math.max(1, row.marker.parent?.userData?.admissionEntity?.radius || 0);
        rowBounds.copy(batch.bounds).applyMatrix4(group.matrixWorld).expandByScalar(margin);
        if (!view.intersectsBox(rowBounds)) {
          row.drawn = false;
          continue;
        }
      }
      group.matrixWorld.toArray(batch.matrix.array, count++ * 16);
    }
    if (count) {
      batch.matrix.clearUpdateRanges();
      batch.matrix.addUpdateRange(0, count * 16);
      batch.matrix.needsUpdate = true;
    }
    for (const mesh of batch.meshes) {
      mesh.count = count;
      mesh.visible = count > 0;
    }
    drawn += count;
  }
  return drawn;
}

/** The batches' own meshes, for a room that dresses every body in its light. */
export function visitStandInBatchMeshes(scene, visit) {
  for (const batch of BATCHES.get(scene)?.values() || []) {
    if (batch.meshes[0].visible) for (const mesh of batch.meshes) visit(mesh);
  }
}

/** Did this ship's silhouette reach the glass in colour pass `stamp`? */
export function standInRowDrawn(owner, stamp) {
  const row = owner.__sfStandInRow;
  return !!row?.drawn && row.batch.meshes.some((mesh) => mesh.__sfColourFrame === stamp);
}
