import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { at } from './kit.js';

// Collapse rigid parts once in local space. Moving cast members sharing a
// model then write one transform each, even after the ship splits in two.
export function moving(root, template, capacity) {
  template.updateMatrixWorld(true);
  const groups = new Map();
  template.traverseVisible(part => {
    if (!part.isMesh) return;
    const material = part.material;
    if (!groups.has(material)) groups.set(material, []);
    groups.get(material).push(part);
  });
  const batches = [];
  for (const [mat, parts] of groups) {
    const bodies = parts.map(part => part.geometry.clone().applyMatrix4(part.matrixWorld));
    const geometry = bodies.length === 1 ? bodies[0] : mergeGeometries(bodies);
    if (bodies.length > 1) bodies.forEach(g => g.dispose());
    const batch = at(root, new T.InstancedMesh(geometry, mat, capacity));
    batch.count = 0;

    batch.castShadow = batch.receiveShadow = !mat.isMeshBasicMaterial;
    batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
    batches.push(batch);
  }
  let count = 0;
  return {
    put(matrix) {
      if (count >= capacity) return;
      for (const batch of batches) batch.setMatrixAt(count, matrix);
      count++;
    },
    publish() {
      for (const batch of batches) {
        batch.visible = count > 0;
        batch.count = count;
        if (count) {
          batch.computeBoundingSphere();
          batch.instanceMatrix.needsUpdate = true;
        }
      }
      count = 0;
    },
  };
}
