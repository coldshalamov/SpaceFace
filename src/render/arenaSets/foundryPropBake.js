import { Box3, BufferAttribute, BufferGeometry, Sphere, Vector3 } from 'three';
import { siteUrl } from '../../core/runtimeAssetUrl.js';

// The key covers the four source packages, placements and hall dimensions.
// Verify the whole compressed product before allocating any vertex buffers.
export async function foundryPropsDigest(key, payload) {
  const stamp = new TextEncoder().encode(key);
  const input = new Uint8Array(stamp.length + payload.length);
  input.set(stamp);
  input.set(payload, stamp.length);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', input));
}

// Undo the cooker's byte planes in one pass, preserving each float bit for bit.
function unpack(bytes, width) {
  const n = bytes.length / 4;
  const words = new Uint32Array(n);
  let j = 0;
  for (let axis = 0; axis < width; axis++) {
    let word = 0;
    for (let i = axis; i < n; i += width, j++) {
      const delta = bytes[j] | (bytes[j + n] << 8) | (bytes[j + 2 * n] << 16) | (bytes[j + 3 * n] << 24);
      words[i] = word = (word + delta) >>> 0;
    }
  }
  return words;
}

export async function decodeFoundryProps(key, bytes) {
  if (!key || bytes.length <= 32) return null;
  const packed = bytes.subarray(32);
  const hash = await foundryPropsDigest(key, packed);
  if (!hash.every((byte, i) => byte === bytes[i])) return null;
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  const header = new Uint32Array(buffer, 0, 2);
  const [vertices, indices] = header;
  const size = vertices * 12;
  // Room box, sphere and eight sector boxes with triangle counts.
  const meta = new Float64Array(buffer, 8, 10 + 8 * 7);
  const offset = 8 + meta.byteLength;
  if (!vertices || vertices > 2_000_000 || !indices || indices % 3
    || buffer.byteLength !== offset + size * 3 + indices * 4 || !meta.every(Number.isFinite)) return null;
  const vec = i => new Vector3().fromArray(meta, i);
  const box = i => new Box3(vec(i), vec(i + 3));
  const sectors = [];
  let sum = 0;
  for (let i = 10; i < meta.length; i += 7) {
    const bounds = box(i), count = meta[i + 6];
    if (bounds.isEmpty() || count < 0 || !Number.isSafeInteger(count) || count % 3) return null;
    sectors.push({ bounds, count });
    sum += count;
  }
  const bounds = box(0);
  if (sum !== indices || bounds.isEmpty() || meta[9] <= 0) return null;
  const index = unpack(new Uint8Array(buffer, offset + 3 * size), 1);
  for (let i = 0; i < indices; i++) if (index[i] >= vertices) return null;
  const geometry = new BufferGeometry();
  const position = unpack(new Uint8Array(buffer, offset, size), 3);
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position.buffer), 3));
  for (const [i, name] of ['normal', 'color'].entries()) {
    const data = new Float32Array(buffer, offset + size * (i + 1), vertices * 3);
    geometry.setAttribute(name, new BufferAttribute(data.slice(), 3));
  }
  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.boundingBox = bounds;
  geometry.boundingSphere = new Sphere(vec(6), meta[9]);
  geometry.userData.foundrySectors = sectors;
  return geometry;
}

export async function loadFoundryProps(key, signal) {
  if (!globalThis.crypto?.subtle || typeof DecompressionStream !== 'function') return null;
  try {
    const response = await fetch(siteUrl('/assets/background/foundry-props.bin'), { signal });
    if (!response.ok || signal?.aborted) return null;
    return await decodeFoundryProps(key, new Uint8Array(await response.arrayBuffer()));
  } catch {
    // Missing, stale or interrupted products use the ordinary package loader.
    return null;
  }
}
