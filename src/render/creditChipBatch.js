// Chip layout and the motion supplied by scrapClearFlight. Real chips and
// collection ghosts use the same cooked ranges as other actors.
import * as THREE from 'three';

export const CREDIT_CHIP_PART_NAMES = Object.freeze([
  'CreditChipBody',
  'CreditChipRim',
  'CreditChipStamp',
  'CreditChipMintBar',
]);

const PART_COUNT = CREDIT_CHIP_PART_NAMES.length;

const _ghostPos = new THREE.Vector3();
const _ghostEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const _ghostQuat = new THREE.Quaternion();
const _ghostScale = new THREE.Vector3();
const _ghostMatrix = new THREE.Matrix4();

/**
 * The four part leaves of a built credit chip, in `CREDIT_CHIP_PART_NAMES` order, or null when
 * this root is not a chip. `out` is reused so the hot path allocates nothing.
 */
export function creditChipPartLeaves(root, out = null) {
  const parts = out || new Array(PART_COUNT);
  parts.fill(null);
  if (!root || typeof root.traverse !== 'function') return null;
  root.traverse((object) => {
    if (!object || object.isMesh !== true || object.isInstancedMesh === true) return;
    const index = CREDIT_CHIP_PART_NAMES.indexOf(object.name);
    if (index >= 0 && parts[index] === null) parts[index] = object;
  });
  for (let i = 0; i < PART_COUNT; i++) if (!parts[i]) return null;
  return parts;
}

export function composeGhostMatrix(pose, origin) {
  const scale = Number.isFinite(pose.scale) && pose.scale > 0 ? pose.scale : 2.2;
  _ghostPos.set((pose.x || 0) - (origin?.x || 0), pose.y || 0, (pose.z || 0) - (origin?.z || 0));
  _ghostEuler.set(pose.rx || 0, pose.ry || 0, pose.rz || 0);
  _ghostQuat.setFromEuler(_ghostEuler);
  return _ghostMatrix.compose(_ghostPos, _ghostQuat, _ghostScale.setScalar(scale));
}

// A swept chip has no source mesh to fall back to during admission. Keep
// the borrowed parts attached across passes and reuse their dense slots
// as the flight compacts. No spare owns a material, geometry or reward.
export function syncChipGhostSpares(scene, range, ghosts, first, origin) {
  const count = ghosts.length - first;
  const spares = range.spares ||= [];
  for (let i = 0; i < count; i++) {
    let part = spares[i];
    if (!part) {
      part = new THREE.Mesh(range.geometry, range.material);
      part.matrixAutoUpdate = false;
      part.userData.borrowedGeometryMaterial = true;
      part.renderOrder = range.order;
      part.receiveShadow = range.receive;
      part.castShadow = range.cast;
      spares.push(part);
      scene.add(part);
    }
    part.matrix.multiplyMatrices(composeGhostMatrix(ghosts[first + i], origin), range.localMatrix);
    part.matrixWorld.copy(part.matrix);
    part.visible = true;
  }
  for (let i = count; i < spares.length; i++) spares[i].visible = false;
}

export function releaseChipGhostSpares(range) {
  for (const part of range.spares) {
    part.visible = false;
    part.removeFromParent();
  }
  range.spares = null;
}
