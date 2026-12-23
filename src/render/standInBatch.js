// The body a ship wears while its finished hull is still loading. Every waiting ship of one kind
// is drawn together from the first frame it is seen: its parts come from visualOverrides' shared
// `standInMergedParts`, so a kind costs its two or three surfaces however many of it are waiting.
//
// These rows wait for nothing. The surfaces share the programs linked at the loading screen, so
// there is no candidate, no chunk admission and no compile between a ship appearing and its
// silhouette joining the batch.
import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh } from 'three';

const FIRST_CAPACITY = 32;
const BATCHES = new WeakMap(); // scene -> Map(first shared geometry of the kind -> batch)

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
      meshes: [], rows: new Set(), matrix: null, capacity: 0 };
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
export function syncStandInBatches(scene) {
  const batches = BATCHES.get(scene);
  if (!batches) return 0;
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
