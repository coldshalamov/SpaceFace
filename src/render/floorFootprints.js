import * as THREE from 'three';

export const SHADOW_FOOTPRINT_PAD = 0.05;

/**
 * An opaque leaf: a plain mesh that writes colour. Glass, glow, sprites and lines are not.
 * A leaf that a shared instanced pool draws in its place still counts: the pool only clears the
 * mesh flag and leaves the geometry and the transform here, which is all a footprint needs.
 */
function isSolidLeaf(node) {
  if (node.isInstancedMesh || node.isBatchedMesh || node.isSkinnedMesh
    || node.isLine || node.isPoints || node.isSprite) return false;
  const userData = node.userData;
  if (!node.isMesh && !(userData && (userData.spacefaceInstanceProxy === true
    || userData.spacefaceStaticBatchProxy === true))) return false;
  const geometry = node.geometry;
  if (!geometry || !geometry.isBufferGeometry) return false;
  const materials = Array.isArray(node.material) ? node.material : [node.material];
  for (let i = 0; i < materials.length; i++) {
    const mat = materials[i];
    if (!mat || mat.visible === false || mat.blending === THREE.AdditiveBlending) continue;
    if (!mat.transparent || mat.alphaTest > 0) return true;
  }
  return false;
}

function geometryBox(geometry) {
  if (!geometry.boundingBox) {
    // Only geometry that still holds its positions can be measured; the rest was released after
    // upload, and asking it to measure throws. Its culling sphere stands in below.
    const position = geometry.getAttribute && geometry.getAttribute('position');
    if (position && position.array && position.array.length > 0 && typeof geometry.computeBoundingBox === 'function') {
      try { geometry.computeBoundingBox(); } catch (_) { /* leave it to the sphere */ }
    }
  }
  const box = geometry.boundingBox;
  if (box && Number.isFinite(box.min.x) && Number.isFinite(box.max.x)) return box;
  const sphere = geometry.boundingSphere;
  if (sphere && Number.isFinite(sphere.radius)) {
    const r = sphere.radius;
    const cx = sphere.center.x;
    const cy = sphere.center.y;
    const cz = sphere.center.z;
    return { min: { x: cx - r, y: cy - r, z: cz - r }, max: { x: cx + r, y: cy + r, z: cz + r } };
  }
  return null;
}

/**
 * A kind's box in its pose node's frame: its solid leaves (geometry and pose-local matrix) inside
 * one square plan box. `span` is that box's side in WU, (cx, cz) its centre, `minY` the lowest point.
 * Reads bounding boxes only, so it also works for geometry whose CPU arrays were released.
 */
function boxFromLeaves(leaves) {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  const p = { x: 0, y: 0, z: 0 };
  const e = [1, 1, 1, 1, 1, 1, 1, 1];
  for (let i = 0; i < leaves.length; i++) {
    const matrix = leaves[i].matrix.elements;
    const box = leaves[i].box;
    for (let c = 0; c < 8; c++) {
      p.x = c & 1 ? box.max.x : box.min.x;
      p.y = c & 2 ? box.max.y : box.min.y;
      p.z = c & 4 ? box.max.z : box.min.z;
      for (let k = 0; k < 3; k++) {
        e[k] = matrix[k] * p.x + matrix[4 + k] * p.y + matrix[8 + k] * p.z + matrix[12 + k];
      }
      if (e[0] < min.x) min.x = e[0];
      if (e[1] < min.y) min.y = e[1];
      if (e[2] < min.z) min.z = e[2];
      if (e[0] > max.x) max.x = e[0];
      if (e[1] > max.y) max.y = e[1];
      if (e[2] > max.z) max.z = e[2];
    }
  }
  return {
    span: Math.max(2, max.x - min.x, max.z - min.z) * (1 + 2 * SHADOW_FOOTPRINT_PAD),
    cx: (min.x + max.x) * 0.5,
    cz: (min.z + max.z) * 0.5,
    minY: min.y,
    height: max.y - min.y,
  };
}

/**
 * A geometry as the footprint bake draws it: its positions and index and nothing else, sharing the
 * game's own buffers (nothing is copied or uploaded twice). Every kind's bake then presents one
 * and the same program key (no normals, no morphs, no fog), so the warm-up links the one program
 * and no bake ever links another while the game is running. A first use of a new program blocks
 * the main thread until it is linked, which on a busy frame cost up to 160 ms.
 */
const _shadowViews = new WeakMap();
function shadowViewOf(geometry) {
  if (!geometry || typeof geometry.getAttribute !== 'function') return null;
  let view = _shadowViews.get(geometry);
  if (view) return view;
  const position = geometry.getAttribute('position');
  if (!position) return null;
  view = new THREE.BufferGeometry();
  view.setAttribute('position', position);
  const index = geometry.getIndex();
  if (index) view.setIndex(index);
  view.setDrawRange(geometry.drawRange.start, geometry.drawRange.count);
  view.name = 'sf-footprint-view';
  _shadowViews.set(geometry, view);
  return view;
}

/**
 * The solid leaves of `poseNode`'s model in the pose node's frame, with their box.
 * A stable `fingerprint` identifies the model (its solid leaves and their mounts), so every body that
 * shares a model shares one footprint.
 */
export function collectShadowLeaves(poseNode) {
  poseNode.updateWorldMatrix(true, true);
  const inverse = new THREE.Matrix4().copy(poseNode.matrixWorld).invert();
  const leaves = [];
  let hash = 0x811c9dc5;
  const walk = (node) => {
    if (node !== poseNode && node.visible === false && !(node.userData && node.userData.poolLeafVisible === true)) return;
    if (isSolidLeaf(node)) {
      const box = geometryBox(node.geometry);
      const view = box ? shadowViewOf(node.geometry) : null;
      if (box && view) {
        const matrix = new THREE.Matrix4().multiplyMatrices(inverse, node.matrixWorld);
        leaves.push({ geometry: view, box, matrix });
        hash = Math.imul(hash ^ node.geometry.id, 16777619);
        // The same hardware may be fitted port or starboard. Ignore roundoff
        // from undoing world position and bank, but keep the local mounting.
        const e = matrix.elements;
        for (let j = 0; j < 16; j += 4) {
          hash = Math.imul(hash ^ Math.round(e[j] * 10000), 16777619);
          hash = Math.imul(hash ^ Math.round(e[j + 1] * 10000), 16777619);
          hash = Math.imul(hash ^ Math.round(e[j + 2] * 10000), 16777619);
        }
      }
    }
    for (let i = 0; i < node.children.length; i++) walk(node.children[i]);
  };
  walk(poseNode);
  if (leaves.length === 0) return null;
  const box = boxFromLeaves(leaves);
  box.fingerprint = (hash >>> 0).toString(36);
  return { leaves, ...box };
}

/** The same box for one instanced pool geometry, drawn at the identity. */
export function shadowBoxForGeometry(geometry) {
  const box = geometryBox(geometry);
  const view = box ? shadowViewOf(geometry) : null;
  if (!box || !view) return null;
  const leaves = [{ geometry: view, box, matrix: new THREE.Matrix4() }];
  const out = boxFromLeaves(leaves);
  out.fingerprint = `g${geometry.id}`;
  return { leaves, ...out };
}
