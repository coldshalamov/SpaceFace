import * as T from 'three';
import { trainParts } from '../cabinet/trainParts.js';
import { at } from '../well/kit.js';

function geometry(data) {
  const buf = new T.InterleavedBuffer(data, 8);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.InterleavedBufferAttribute(buf, 3, 0));
  g.setAttribute('normal', new T.InterleavedBufferAttribute(buf, 3, 3));
  g.setAttribute('uv', new T.InterleavedBufferAttribute(buf, 2, 6));
  return g;
}

// Separate shoes and gussets were bolted over the web. Only the right knee
// carries the loose corner. Leave the web in place behind each missing plate.
function repair(data, loose) {
  const cut = data.slice();
  let length = 0;
  const a = Math.cos(1.86), b = Math.sin(1.86);
  for (let i = 0; i < data.length; i += 24) {
    const cover = Math.floor(data[i + 6] / 128) === 6;
    if (cover && (!loose || data[i] < 0 || data[i + 1] < 0)) continue;
    cut.set(data.subarray(i, i + 24), length);
    if (cover) {
      for (let j = length; j < length + 24; j += 8) {
        const x = cut[j] - 22.74, y = cut[j + 1] - 8;
        const nx = cut[j + 3], ny = cut[j + 4];
        cut[j] = 22.74 + a * x - b * y;
        cut[j + 1] = 8 + b * x + a * y;
        cut[j + 3] = a * nx - b * ny;
        cut[j + 4] = b * nx + a * ny;
      }
    }
    length += 24;
  }
  return geometry(cut.subarray(0, length));
}

// The same interleaved stock and fracture ranges as rackParts.brokenSteel.
export async function castings(steel, fleet) {
  const parts = {};
  await Promise.all(['bay', 'bow', 'cage', 'counter', 'desk', 'press', 'refuge', 'rib', 'shelters', 'signal', 'tariff', 'track'].map(async name => {
    const url = './assets/opening/cabinet/w' + name;
    const response = await fetch(url + '.bin');
    if (!response.ok) throw new Error('Missing casting ' + name);
    let data = new Float32Array(await response.arrayBuffer());
    if (name === 'press') {
      // The new counterbalanced bar has its own casting. Only the stamp travels here.
      const { ram: [start, count] } = await (await fetch(url + '.json')).json();
      data = data.subarray(start * 8, (start + count) * 8);
    }
    if (name === 'rib') {
      parts.bare = repair(data, false);
      parts.loose = repair(data, true);
    }
    if (name === 'shelters') {
      const { door: [start, count] } = await (await fetch(url + '.json')).json();
      parts.patch = geometry(data.slice(start * 8, (start + count) * 8)).translate(7, 3.5, -1.54);
    }
    parts[name] = geometry(data);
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
