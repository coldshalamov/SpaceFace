import * as T from 'three';
import { at } from '../well/kit.js';

// The die follows these strokes. One unit is the width of a punch.
export const dies = {
  A:'060211314246 0343', B:'06003041422303 2344453606', C:'4140100105164645',
  D:'06002041453606', E:'40000646 0333', F:'400006 0333', G:'4010010516464323',
  H:'0006 4046 0343', I:'0040 2026 0646', J:'004045361605', K:'0006 400346',
  L:'000646', M:'0600234046', N:'06004640', O:'100105163645413010',
  P:'06003041423303', Q:'100105163645413010 2446', R:'06003041423303 2346',
  S:'40100102133344453606', T:'0040 2026', U:'000516364540', V:'002640',
  W:'00051623364540', X:'0046 0640', Y:'002340 2326', Z:'00400646',
  0:'100105163645413010 0531', 1:'022026 0646', 2:'01103041420646',
  3:'003041423323 3344453606', 4:'3036 300444', 5:'4000033344453606',
  6:'30100105163645443303', 7:'004016', 8:'103041423313020110 1304051636454433',
  9:'06364541301001021343', '.':'1626', '/':'0640', '-':'0343', ':':'1222 1525',
};

export function punches(root, capacity, color) {
  const material = new T.MeshStandardMaterial({ color, roughness: .61, metalness: .18 });
  const batch = at(root, new T.InstancedMesh(new T.BoxGeometry(), material, capacity));
  const pose = new T.Object3D(), matrix = new T.Matrix4();
  batch.count = 0;
  function stamp(text, x, y, z, w, h, transform, half = 0) {
    const sx = w / (6 * text.length), sy = h / 7;
    const thick = Math.min(sx, sy) * .91;
    for (let j = 0; j < text.length; j++) {
      const glyph = dies[text[j]];
      if (!glyph) continue;
      for (const path of glyph.split(' ')) {
        for (let k = 2; k < path.length; k += 2) {
          let a = +path[k - 2], b = +path[k - 1], c = +path[k], d = +path[k + 1];
          if (half && (b - 3) * half > 0 && (d - 3) * half > 0) continue;
          if (half && (b - 3) * (d - 3) < 0) {
            const cut = a + (3 - b) * (c - a) / (d - b);
            if ((b - 3) * half > 0) { a = cut; b = 3; }
            else { c = cut; d = 3; }
          }
          if (half && (b - 3) * half > 0 || half && (d - 3) * half > 0) continue;
          const dx = sx * (c - a), dy = sy * (b - d);
          pose.position.set(x - w / 2 + sx * (1 + 6 * j + (a + c) / 2), y + sy * (3 - (b + d) / 2), z);
          pose.rotation.z = Math.atan2(dy, dx);
          pose.scale.set(Math.hypot(dx, dy) + thick * .59, thick, Math.min(.026, thick * .44));
          pose.updateMatrix();
          batch.setMatrixAt(batch.count++, transform ? matrix.multiplyMatrices(transform, pose.matrix) : pose.matrix);
        }
      }
    }
  }
  return {
    stamp,
    reset() { batch.count = 0; },
    finish() {
      if (batch.count > capacity) throw new Error('Weighhouse punch capacity');
      batch.instanceMatrix.needsUpdate = true;
      batch.computeBoundingSphere();
      return batch;
    },
  };
}
