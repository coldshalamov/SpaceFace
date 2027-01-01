// Cabinet steel. Load once inside morning, share the material and dispose the kit on exit.
import * as T from 'three';

const base = './assets/opening/cabinet/';

export async function rackSteel(underTubes) {
  const loader = new T.TextureLoader();
  const [map, normalMap, orm] = await Promise.all(
    ['mill', 'relief', 'orm'].map(name => loader.loadAsync(base + name + '.webp')));
  map.colorSpace = T.SRGBColorSpace;
  const material = underTubes(new T.MeshStandardMaterial({
    map, normalMap, aoMap: orm, roughnessMap: orm, metalnessMap: orm,
    roughness: 1, metalness: 1,
  }));
  const cache = new Map();
  async function load(name) {
    const response = await fetch(base + name + '.bin');
    if (!response.ok) throw new Error(`Cabinet ${name} HTTP ${response.status}`);
    const buffer = new T.InterleavedBuffer(new Float32Array(await response.arrayBuffer()), 8);
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.InterleavedBufferAttribute(buffer, 3, 0));
    geometry.setAttribute('normal', new T.InterleavedBufferAttribute(buffer, 3, 3));
    geometry.setAttribute('uv', new T.InterleavedBufferAttribute(buffer, 2, 6));
    return { geometry, material };
  }
  return {
    part(name) {
      if (!cache.has(name)) cache.set(name, load(name));
      return cache.get(name);
    },
    async dispose() {
      for (const part of await Promise.allSettled(cache.values())) part.value?.geometry.dispose();
      cache.clear();
      for (const resource of [material, map, normalMap, orm]) resource.dispose();
    },
  };
}

// +Z out. Glass belongs at (0, 2.65, .25). Use the three far batches beyond 25 m.
export function cellFront(steel, variant = 0, far = false) {
  return steel.part(far ? 'cellFar' + variant : variant ? 'cell' + variant : 'cell');
}
