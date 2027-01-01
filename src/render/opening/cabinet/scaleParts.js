// The mill remains owned by the Cabinet. Pivots are baked into local positions.
import * as T from 'three';
import { cloneMaterialPreservingShaderHooks } from '../../materialClone.js';

const base = './assets/opening/weigh/';

async function read(file, type) {
  const response = await fetch(base + file);
  if (!response.ok) throw new Error('Missing weighhouse part ' + file);
  return response[type]();
}

export async function scaleParts(steel, far = false) {
  const tier = far ? 'far' : 'near';
  const [index, bytes] = await Promise.all([
    read(tier + '.json', 'json'), read(tier + '.bin', 'arrayBuffer'),
  ]);
  const map = await new T.TextureLoader().loadAsync(base + 'ledger.webp');
  map.colorSpace = T.SRGBColorSpace;
  const portrait = new T.MeshBasicMaterial({ map });
  const glass = new T.MeshStandardMaterial({
    color: 0xb4aba1, roughness: .16, transparent: true, opacity: .14, depthWrite: false,
  });
  const material = steel.isMaterial ? steel : (await steel.part('rail')).material;
  // Retain the shared lighting hook. Only the instrument needs pigment values
  // below the mill's standard finish under the plate spot.
  const instrument = cloneMaterialPreservingShaderHooks(material);
  instrument.defines = { ...material.defines };
  instrument.vertexColors = true;
  const parts = new Map();
  for (const [name, [start, count]] of Object.entries(index)) {
    const buffer = new T.InterleavedBuffer(new Float32Array(bytes, start * 32, count * 8), 8);
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.InterleavedBufferAttribute(buffer, 3, 0));
    geometry.setAttribute('normal', new T.InterleavedBufferAttribute(buffer, 3, 3));
    geometry.setAttribute('uv', new T.InterleavedBufferAttribute(buffer, 2, 6));
    let finish = name === 'glass' ? glass : material;
    if (name === 'dial' || name === 'needle') {
      const pigment = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const tile = Math.floor(buffer.array[8 * i + 6] / 128);
        const value = name === 'needle' ? .012 : tile === 7 || tile === 8 ? .24 : 1;
        pigment.fill(value, 3 * i, 3 * i + 3);
      }
      geometry.setAttribute('color', new T.BufferAttribute(pigment, 3));
      finish = instrument;
    }
    parts.set(name, { geometry, material: finish });
  }
  for (let i = 0; i < 3; i++) {
    const geometry = new T.PlaneGeometry(1.92, 1.92).translate(0, .94, -.86);
    const uv = geometry.attributes.uv;
    for (let j = 0; j < uv.count; j++) uv.setX(j, (i + .006 + .988 * uv.getX(j)) / 3);
    parts.set('clerk' + i, { geometry, material: portrait });
  }
  return {
    part(name) {
      if (!parts.has(name)) throw new Error('Unknown scale part ' + name);
      return parts.get(name);
    },
    dispose() {
      for (const part of parts.values()) part.geometry.dispose();
      parts.clear();
      glass.dispose();
      portrait.dispose();
      instrument.dispose();
      map.dispose();
    },
  };
}
