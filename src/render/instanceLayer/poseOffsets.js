import * as THREE from 'three';

// One reusable local pose per presented member. The pool composes it into the source
// leaf's matrix, which also keeps direct-draw fallbacks and attached effects aligned.
export function createPoseOffsetRecord() {
  return { body: null, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1,
    positionValid: false, yawValid: false, scaleValid: false };
}

const position = new THREE.Vector3();
const scale = new THREE.Vector3();
const rotation = new THREE.Euler();
const quaternion = new THREE.Quaternion();
const priorAutoUpdate = new WeakMap();

export function composePoseOffset(body, pose) {
  if (!body || !pose) return false;
  if (body.isObject3D && body.matrix) {
    let owner = priorAutoUpdate.get(body);
    if (!owner) {
      owner = { autoUpdate: body.matrixAutoUpdate, pose };
      priorAutoUpdate.set(body, owner);
    } else owner.pose = pose;
    position.set(pose.x, pose.y, pose.z);
    rotation.set(pose.rx, pose.ry, pose.rz, body.rotation.order);
    quaternion.setFromEuler(rotation);
    scale.set(pose.sx, pose.sy, pose.sz);
    body.matrix.compose(position, quaternion, scale);
    body.matrixAutoUpdate = false;
    body.matrixWorldNeedsUpdate = true;
  } else {
    // Minimal non-Three hosts used by the motion contract have no matrix.
    if (body.rotation) { body.rotation.x = pose.rx; body.rotation.y = pose.ry; body.rotation.z = pose.rz; }
    if (body.position) { body.position.x = pose.x; body.position.z = pose.z; }
    if (pose.scaleValid && body.scale?.set) body.scale.set(pose.sx, pose.sy, pose.sz);
  }
  return true;
}

export function releasePoseOffset(body, pose) {
  const owner = body && priorAutoUpdate.get(body);
  if (!owner || owner.pose !== pose) return;
  body.matrixAutoUpdate = owner.autoUpdate;
  priorAutoUpdate.delete(body);
  if (body.matrixAutoUpdate) body.updateMatrix();
  body.matrixWorldNeedsUpdate = true;
}

// Per-entity draws retain snapshot position and yaw unless the record owns those channels.
export function applyLocalMotionPose(body, pose) {
  if (!body?.rotation || !pose) return false;
  if (pose.positionValid && body.position) {
    body.position.x = pose.x; body.position.y = pose.y; body.position.z = pose.z;
  }
  body.rotation.x = pose.rx;
  if (pose.yawValid) body.rotation.y = pose.ry;
  body.rotation.z = pose.rz;
  if (pose.scaleValid && body.scale) {
    if (typeof body.scale.set === 'function') body.scale.set(pose.sx, pose.sy, pose.sz);
    else if (typeof body.scale.setScalar === 'function' && pose.sx === pose.sy && pose.sy === pose.sz) body.scale.setScalar(pose.sx);
    else { body.scale.x = pose.sx; body.scale.y = pose.sy; body.scale.z = pose.sz; }
  }
  if (body.matrixAutoUpdate === false && typeof body.updateMatrix === 'function') body.updateMatrix();
  return true;
}
