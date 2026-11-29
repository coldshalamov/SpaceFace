import { PerspectiveCamera, Vector3 } from 'three';
import { createFlightPlaneProjection } from './flightPlaneProjection.js';

const finiteFields = ['eyeX', 'eyeY', 'eyeZ', 'quatX', 'quatY', 'quatZ', 'quatW', 'frameOriginX', 'frameOriginZ',
  'displayFov', 'displayNear', 'displayFar', 'aspect'];

/** The input side owns only a projection of the most recent accepted worker picture. */
export function createPictureWorkerAim() {
  const camera = new PerspectiveCamera();
  const origin = { x: 0, z: 0 };
  const project = createFlightPlaneProjection();
  const point = new Vector3();
  const cameraPoint = new Vector3();
  let current = null;
  let projectionSequence = 0;

  function syncCamera() {
    if (!current) return false;
    if (projectionSequence === current.presentationSequence) return true;
    const frame = current.cameraFrame;
    camera.position.set(frame.eyeX, frame.eyeY, frame.eyeZ);
    camera.quaternion.set(frame.quatX, frame.quatY, frame.quatZ, frame.quatW);
    if (camera.fov !== frame.displayFov || camera.aspect !== frame.aspect
        || camera.near !== frame.displayNear || camera.far !== frame.displayFar) {
      camera.fov = frame.displayFov;
      camera.aspect = frame.aspect;
      camera.near = frame.displayNear;
      camera.far = frame.displayFar;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld(true);
    origin.x = frame.frameOriginX;
    origin.z = frame.frameOriginZ;
    projectionSequence = current.presentationSequence;
    return true;
  }

  return {
    accept(receipt) {
      if (!Number.isSafeInteger(receipt?.presentationSequence) || receipt.presentationSequence <= 0) return false;
      const { cameraFrame: frame } = receipt;
      if (current && receipt.presentationSequence <= current.presentationSequence) return false;
      current = null;
      if (!frame || !finiteFields.every(key => Number.isFinite(frame[key]))
          || !Number.isSafeInteger(frame.playerGeneration) || frame.playerGeneration <= 0
          || !Number.isSafeInteger(frame.playerBirthTick) || frame.playerBirthTick < 0
          || !Number.isSafeInteger(receipt.playerId) || receipt.playerId <= 0
          || !(frame.displayFov > 0 && frame.displayFov < 180 && frame.aspect > 0
            && frame.displayNear > 0 && frame.displayFar > frame.displayNear)) return false;
      const quaternionNorm = Math.hypot(frame.quatX, frame.quatY, frame.quatZ, frame.quatW);
      if (Math.abs(quaternionNorm - 1) > 1e-5) return false;
      current = receipt;
      return true;
    },
    get receipt() { return current; },
    project(ndc, out) {
      return syncCamera() ? project(camera, ndc, origin, out) : null;
    },
    worldToScreen(world, rect, out) {
      if (!syncCamera() || !rect || rect.width <= 0 || rect.height <= 0) return null;
      const x = Number(world?.x);
      const z = Number(world?.z);
      const y = Number.isFinite(world?.y) ? world.y : 0;
      const result = out && typeof out === 'object' ? out : {};
      result.x = result.y = 0;
      result.onScreen = result.behind = false;
      if (!Number.isFinite(x) || !Number.isFinite(z)) return result;
      point.set(x - origin.x, y, z - origin.z);
      result.behind = cameraPoint.copy(point).applyMatrix4(camera.matrixWorldInverse).z > 0;
      point.project(camera);
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) return result;
      result.x = rect.left + (point.x * 0.5 + 0.5) * rect.width;
      result.y = rect.top + (-point.y * 0.5 + 0.5) * rect.height;
      result.onScreen = !result.behind && point.z < 1 && Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1;
      return result;
    },
    screenToWorldDirection(axes, out) {
      if (!syncCamera() || !Number.isFinite(axes?.x) || !Number.isFinite(axes?.y)) return null;
      const matrix = camera.matrixWorld.elements;
      const length = Math.hypot(matrix[8], matrix[10]);
      if (length < 1e-8) return null;
      const forwardX = -matrix[8] / length;
      const forwardZ = -matrix[10] / length;
      const { x, y } = axes;
      const result = out && typeof out === 'object' ? out : {};
      result.x = -forwardZ * x + forwardX * y;
      result.z = forwardX * x + forwardZ * y;
      return result;
    },
    clear() { current = null; projectionSequence = 0; },
  };
}
