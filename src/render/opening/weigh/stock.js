import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { at } from '../well/kit.js';

// P8's eight rolls, with independent metre pitch even on long runs.
export function stock(root, material) {
  const g = new T.BoxGeometry(), batches = new Map(), pose = new T.Object3D();
  function box(tile, x, y, z, w, h, d, rz = 0, ry = 0, rx = 0) {
    const key = [tile, w, h, d].join('/');
    if (!batches.has(key)) batches.set(key, { tile, w, h, d, poses: [] });
    pose.position.set(x, y, z);
    pose.rotation.set(rx, ry, rz, 'YXZ');
    pose.updateMatrix();
    batches.get(key).poses.push(pose.matrix.clone());
  }
  function finish() {
    const short = [];
    for (const { tile, w, h, d, poses } of batches.values()) {
      const geo = g.clone().scale(w, h, d);
      const { uv } = geo.attributes;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, 128 * tile + 1 + uv.getX(i) * (i < 8 ? d : w) / 4,
          uv.getY(i) * (i >= 8 && i < 16 ? d : h) / 2);
      }
      if (poses.length < 48) {
        for (const m of poses) short.push(geo.clone().applyMatrix4(m));
        geo.dispose();
        continue;
      }
      const obj = at(root, new T.InstancedMesh(geo, material, poses.length));
      poses.forEach((m, i) => obj.setMatrixAt(i, m));
    }
    if (short.length) {
      root.add(new T.Mesh(mergeGeometries(short), material));
      for (const piece of short) piece.dispose();
    }
    g.dispose();
  }
  return { box, finish };
}

export function lights(root, color, points) {
  const lamp = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshStandardMaterial({
    color, emissive: color, emissiveIntensity: 3,
  }), points.length);
  const pose = new T.Object3D();
  points.forEach(([x, y, z, w, h, d], i) => {
    pose.position.set(x, y, z);
    pose.scale.set(w, h, d);
    pose.updateMatrix();
    lamp.setMatrixAt(i, pose.matrix);
  });
  root.add(lamp);
  return lamp;
}
