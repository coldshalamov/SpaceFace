import { Box3, Frustum, Matrix4 } from 'three';

/** A hall-space box around rows of [x, y, z, width, height, depth], with room for what moves on them. */
export function rowsReach(rows, skirt) {
  const box = new Box3();
  for (const [x, y, z, w, h, d] of rows) {
    box.min.x = Math.min(box.min.x, x - w / 2); box.max.x = Math.max(box.max.x, x + w / 2);
    box.min.y = Math.min(box.min.y, y - h / 2); box.max.y = Math.max(box.max.y, y + h / 2);
    box.min.z = Math.min(box.min.z, z - d / 2); box.max.z = Math.max(box.max.z, z + d / 2);
  }
  return box.expandByScalar(skirt);
}

/**
 * A press's jaws, lamps and racks, a door's lamps and the wall tag are each one mesh for the whole hall. Three can
 * only ask whether the hall is in view, and it always is. This asks for the machines themselves, and takes a mesh
 * off the camera's layer while none of its machines can be seen. `shows(i)` may rule out a machine with nothing lit.
 */
export function createFoundrySights(root, groups) {
  const frustum = new Frustum(), clip = new Matrix4();
  return camera => {
    if (camera) {
      camera.updateWorldMatrix(true, false);
      clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(root.matrixWorld);
      frustum.setFromProjectionMatrix(clip, camera.coordinateSystem, camera.reversedDepth);
    }
    for (const { meshes, boxes, shows } of groups) {
      // With no camera the loading veil is up, and everything goes to the graphics card once.
      let seen = !camera;
      for (let i = 0; !seen && i < boxes.length; i++) seen = (!shows || shows(i)) && frustum.intersectsBox(boxes[i]);
      for (const mesh of meshes) mesh.layers.mask = seen ? 1 : 0;
    }
  };
}
