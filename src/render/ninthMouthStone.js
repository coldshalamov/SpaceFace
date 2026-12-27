// The two banks of the service cut share one optional, sector-local download.
// Forge remains the fallback and owns the package's provenance and lifetime.
import { Box3, BufferGeometry, InterleavedBuffer, InterleavedBufferAttribute, Sphere, Vector3 } from 'three';
import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';
import { dedupError } from '../core/warnDedup.js';
import { getGeometry } from './visualResources.js';

const FILE = 'assets/background/ninth-mouth-stone.bin';
let request;

export function openNinthMouthStone(bytes) {
  const data = new Uint16Array(bytes);
  if (data[0] !== 0x4653 || data[1] !== 0x3930) throw new Error('Invalid quarry signature');
  let offset = 2;
  function bank() {
    const count = data[offset++];
    const size = new Vector3().fromArray(data, offset), radius = data[offset+3];
    offset += 4;
    const start = offset;
    offset += count * 23 / 2;
    if (!count || count % 6 || offset > data.length) throw new Error('Invalid quarry mesh');
    return () => {
      const geometry = new BufferGeometry();
      const buffer = new InterleavedBuffer(new Int16Array(bytes, start*2, count*8), 8);
      const paint = new InterleavedBuffer(new Uint8Array(bytes, start*2 + count*16, count*7), 7);
      geometry.setAttribute('position', new InterleavedBufferAttribute(buffer, 3, 0));
      geometry.setAttribute('normal', new InterleavedBufferAttribute(buffer, 3, 3, true));
      geometry.setAttribute('uv', new InterleavedBufferAttribute(buffer, 2, 6, true));
      geometry.setAttribute('color', new InterleavedBufferAttribute(paint, 3, 0, true));
      geometry.setAttribute('sfGeologyPbr', new InterleavedBufferAttribute(paint, 4, 3, true));
      geometry.boundingBox = new Box3(size.clone().negate(), size.clone());
      geometry.boundingSphere = new Sphere(new Vector3(), radius);
      return geometry;
    };
  }
  const banks = { shoulder_north: bank(), shoulder_south: bank() };
  if (offset !== data.length) throw new Error('Invalid quarry length');
  return banks;
}

export function prepareNinthMouthStone() {
  if (typeof document === 'undefined' || typeof DecompressionStream !== 'function') return null;
  if (!request) {
    request = fetch(runtimeAssetUrl(FILE, import.meta.url), {
      priority: 'low', signal: globalThis.AbortSignal?.timeout?.(1600),
    }).then(async response => {
      if (!response.ok || !response.body) throw new Error('Quarry download ' + response.status);
      const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      const banks = openNinthMouthStone(bytes);
      const { ninthMouthRockMaterial } = await import('./visualFactory.js');
      return (group, role) => mountNinthMouthStone(group, role, banks, ninthMouthRockMaterial());
    }).catch(error => {
      request = null;
      dedupError('ninth-mouth.load', '[quarry] Keeping authored stone', error);
      return null;
    });
  }
  return request;
}

// Replace the four flat, detached LOD0 primitives together. The package
// retains its original buffers for other places and for context recovery.
export function mountNinthMouthStone(group, role, banks, material) {
  if (role !== 'shoulder_north' && role !== 'shoulder_south') return false;
  const build = banks[role];
  if (!build || material?.userData?.spacefacePbrAttribute !== 'sfGeologyPbr' || group.children.length !== 4) return false;
  for (const node of group.children) {
    const m = node.material;
    if (!node.isMesh || !/^Material_Stone(?:_deep|_quarry|_strata)?$/.test(m?.userData?.spacefaceAuthoredMaterialName || m?.name)) return false;
  }
  const geometry = getGeometry('ninth-mouth:' + role, build);
  const mesh = group.children[0];
  group.remove(...group.children.slice(1));
  mesh.geometry = geometry;
  mesh.material = material;
  mesh.position.set(0, 0, 0);
  mesh.quaternion.identity();
  mesh.scale.setScalar(1 / 256);
  mesh.updateMatrix();
  return true;
}
