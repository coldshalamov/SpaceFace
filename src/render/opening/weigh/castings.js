import * as T from 'three';
import { trainParts } from '../cabinet/trainParts.js';
import { at } from '../well/kit.js';

// The same interleaved stock and fracture ranges as rackParts.brokenSteel.
export async function castings(steel, fleet) {
  const parts = {};
  await Promise.all(['bay', 'cage', 'counter', 'desk', 'press', 'refuge', 'rib', 'shelters', 'signal', 'tariff', 'track'].map(async name => {
    const url = './assets/opening/cabinet/w' + name;
    const response = await fetch(url + '.bin');
    if (!response.ok) throw new Error('Missing casting ' + name);
    let data = new Float32Array(await response.arrayBuffer());
    if (name === 'press') {
      // The new counterbalanced bar has its own casting. Only the stamp travels here.
      const { ram: [start, count] } = await (await fetch(url + '.json')).json();
      data = data.subarray(start * 8, (start + count) * 8);
    }
    const buf = new T.InterleavedBuffer(data, 8);
    const g = parts[name] = new T.BufferGeometry();
    g.setAttribute('position', new T.InterleavedBufferAttribute(buf, 3, 0));
    g.setAttribute('normal', new T.InterleavedBufferAttribute(buf, 3, 3));
    g.setAttribute('uv', new T.InterleavedBufferAttribute(buf, 2, 6));
  }));
  return {
    fleet: fleet ?? await trainParts(steel),
    place(root, key, x, y, z, turn = Math.PI) {
      const m = at(root, new T.Mesh(parts[key], steel), x, y, z);
      m.rotation.y = turn;
      return m;
    },
    repeat(root, key, poses, material = steel) {
      const m = at(root, new T.InstancedMesh(parts[key], material, poses.length));
      const pose = new T.Object3D();
      poses.forEach(([x, y, z, turn, length = 1], i) => {
        pose.scale.z = length;
        pose.position.set(x, y, z);
        pose.rotation.y = turn;
        pose.updateMatrix();
        m.setMatrixAt(i, pose.matrix);
      });
      return m;
    },
  };
}
