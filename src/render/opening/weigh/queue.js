import * as T from 'three';
import { at } from '../well/kit.js';
import { distantDrones } from '../cabinet/rackDrones.js';
import { lights, stock } from './stock.js';

export function intake(hall, steel, drawer) {
  const throat = at(hall, new T.Group());
  const { box, finish } = stock(throat, steel);
  const amber = [], lenses = [], poses = [];
  const pose = new T.Object3D();
  for (let i = 0; i < 10; i++) {
    const z = -1102.5 + 5 * i;
    box(0, 0, -1.91, z, 32, .5, 4.99);
    box(3, 0, 7.7, z, 32, .4, 5);
    box(0, 0, 7.19, z, 32, .58, .24);
    for (const s of [-1, 1]) {
      box(0, 16 * s, 3, z, .42, 9.2, 5);
      box(i % 3 ? 6 : 0, 4.3 * s, -.68, z, .41, .43, 5);
      box(1, 4.3 * s, -.46, z, .29, .048, 4.72);
      box(0, 4.3 * s, -1.18, z, .37, .9, .31);
      box(5, 4.3 * s, -.68, z + 2.39, .48, .52, .22);
      box(6, s * 14.94, 3, z, 1.3, 9, .4);
      if (i % 2) amber.push([s * 8, 4.89, z, .36, .26, 3.68]);
      for (const x of [7, 12]) {
        const id = poses.length;
        pose.position.set(x * s, .23 * Math.sin(19 * id), z + .33 * Math.cos(id * 37));
        pose.rotation.set(.03 * Math.sin(15 * id), -1.57 + .105 * Math.cos(id), -.07, 'YXZ');
        pose.updateMatrix();
        poses.push(pose.matrix.clone());
        lenses.push([pose.position.x, pose.position.y + .37, pose.position.z + 1.96, .28, .19, .26]);
        box(1, x * s, 4, z, .16, 5.9, .16);
        box(0, x * s, 2.61, z, 1.72, .48, .77);
      }
    }
  }
  for (const s of [-1, 1]) {
    box(0, 12.5 * s, 3, -1055, 7, 9, .41);
    for (const x of [7, 12]) box(0, x * s, 5.27, -1080, .76, .8, 50);
  }
  finish();
  lights(throat, 0xffd69f, amber);
  lights(throat, 0xffad51, lenses);
  const rows = [];
  for (const { geometry, material } of distantDrones(drawer.root, 2)) {
    const batch = at(throat, new T.InstancedMesh(geometry, material, poses.length));
    batch.frustumCulled = false;
    rows.push(batch);
  }
  at(hall, new T.PointLight(0xffa44a, 275, 21), -6, 4, -1063);
  at(hall, new T.PointLight(0xffcc88, 224, 23), 6, 4, -1068);
  const view = new T.Frustum(), projection = new T.Matrix4();
  const tin = new T.Sphere(new T.Vector3(), 3.4);
  return camera => {
    throat.visible = camera.position.z < -1055;
    if (!throat.visible) return;
    view.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let count = 0;
    for (const matrix of poses) {
      tin.center.setFromMatrixPosition(matrix);
      if (!view.intersectsSphere(tin)) continue;
      for (const row of rows) row.setMatrixAt(count, matrix);
      count++;
    }
    for (const row of rows) {
      row.count = count;
      row.instanceMatrix.needsUpdate = true;
    }
  };
}
