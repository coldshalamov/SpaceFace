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

async function assembly(steel, names) {
  return Object.fromEntries(await Promise.all(names.map(async name => [name, await steel.part(name)])));
}

// Place all parts at the trolley centre (home.x + .65, 0, rowZ).
// Cage includes its +4 offset. Skip it on the last trolley. Keep the director's luminous core.
export function suspension(steel) {
  return assembly(steel, ['rail', 'rack', 'jawL', 'jawR', 'hose', 'cage']);
}

// Local transform for each moving batch. Pass 0 for closed and 1 for released.
export function releaseMatrix(out, part, release) {
  const t = T.MathUtils.smoothstep(release, 0, 1);
  const hose = part === 'hose';
  const side = part === 'jawL' ? -1 : 1;
  const x = hose ? .33 : side, y = hose ? 4.58 : 4.54, z = hose ? -.31 : 0;
  if (hose) out.makeRotationX(1.14 * t);
  else out.makeRotationZ(side * .68 * t);
  const e = out.elements;
  return out.setPosition(x - e[0]*x - e[4]*y - e[8]*z,
    y - e[1]*x - e[5]*y - e[9]*z, z - e[2]*x - e[6]*y - e[10]*z);
}

// Long axis +X. Place with rotation.y = -Math.PI/2 for a Z run and a cabin facing -X.
export function crossingGirder(steel) {
  return assembly(steel, ['crossing', 'cabin']);
}

// Faces -X, centred on slot.position. The slit is centred at local y=.5, z=0.
export function drawer613(steel, far = false) {
  return steel.part(far ? 'drawerFar' : 'drawer');
}
