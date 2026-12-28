// One verified GLB in, one transferable reply. Geometry accessors share their
// bufferView storage. Image slices are private to the texture decoder.
import { MeshoptDecoder } from '../../vendor/addons/libs/meshopt_decoder.module.js';
import { quantizedPositionBounds } from './quantizedBounds.js';

const GLB_MAGIC = 0x46546c67;
const GLB_JSON_CHUNK = 0x4e4f534a;
const GLB_BIN_CHUNK = 0x004e4942;
const MESHOPT_EXTENSION_NAMES = ['EXT_meshopt_compression', 'KHR_meshopt_compression'];

const COMPONENTS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array,
  5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

// Keep the same native layout as GLTFLoader, including the padded signed
// normals in quantized hulls and multiple index ranges in one meshopt view.
function primitiveAccessors(json, decoded, readPlain, keepPositions) {
  const positions = new Set();
  const indices = new Set();
  for (const mesh of json.meshes || []) {
    for (const primitive of mesh.primitives || []) {
      if (primitive.targets || primitive.extensions?.KHR_draco_mesh_compression
          || (primitive.mode ?? 4) !== 4) continue;
      for (const index of Object.values(primitive.attributes || {})) indices.add(index);
      if (keepPositions) positions.add(primitive.attributes?.POSITION);
      if (primitive.indices !== undefined) indices.add(primitive.indices);
    }
  }
  const views = new Map(decoded);
  const interleaved = new Map();
  const attributes = [];
  for (const index of indices) {
    const def = json.accessors?.[index];
    if (!def || def.sparse || def.extensions || !Number.isSafeInteger(def.count) || def.count <= 0) continue;
    const view = json.bufferViews?.[def.bufferView];
    const Type = COMPONENTS[def.componentType], itemSize = SIZES[def.type];
    if (!view || !Type || !itemSize) continue;
    const width = Type.BYTES_PER_ELEMENT;
    const byteOffset = def.byteOffset ?? 0;
    const stride = view.byteStride ?? itemSize * width;
    if (!Number.isSafeInteger(byteOffset) || byteOffset < 0 || byteOffset % width
        || !Number.isSafeInteger(stride) || stride < itemSize * width || stride % width) continue;
    const packed = stride === itemSize * width;
    const offset = packed ? 0 : byteOffset % stride;
    const start = byteOffset - offset;
    const end = start + def.count * stride;
    if (offset + itemSize * width > stride || end > view.byteLength) continue;
    if (!views.has(def.bufferView)) {
      // A plain view gets one independent allocation here. Keeping a subarray
      // of glb would pin the entire package after CPU mirror retirement.
      views.set(def.bufferView, readPlain(view));
    }
    const buffer = views.get(def.bufferView);
    if (!buffer || end > buffer.byteLength) continue;
    const key = packed ? null : [def.bufferView, def.componentType, start, def.count].join(':');
    let array = key && interleaved.get(key);
    if (!array) {
      array = new Type(buffer, start, (end - start) / width);
      if (key) interleaved.set(key, array);
    }
    // The detach owner keeps a dense raycast position after it fingerprints
    // the original layout. Restore donors only need the original layout.
    let keptPosition, bounds;
    if (!packed && positions.has(index)) {
      keptPosition = new Type(def.count * itemSize);
      if (itemSize === 3 && def.normalized === true) {
        bounds = quantizedPositionBounds(array, def.count, stride / width, offset / width, keptPosition);
      }
      if (!bounds) {
        for (let i = 0, src = offset / width, dst = 0; i < def.count; i++, src += stride / width) {
          for (let j = 0; j < itemSize; j++) keptPosition[dst++] = array[src + j];
        }
      }
    }
    const attribute = { index, array, keptPosition, itemSize, normalized: def.normalized === true,
      stride: packed ? 0 : stride / width, offset: offset / width };
    if (bounds) attribute.bounds = bounds;
    attributes.push(attribute);
  }
  return attributes;
}

export async function prepassGlb(glb, keepPositions = false) {
  if (MeshoptDecoder && MeshoptDecoder.ready) await MeshoptDecoder.ready;
  const header = new DataView(glb);
  if (header.byteLength < 20 || header.getUint32(0, true) !== GLB_MAGIC) {
    throw new Error('GLB pre-pass requires a GLB container');
  }
  const decoded = [];
  const images = [];
  const jsonLength = header.getUint32(12, true);
  if (header.getUint32(16, true) !== GLB_JSON_CHUNK) throw new Error('GLB pre-pass: first chunk is not JSON');
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, jsonLength)));

  const binHeader = 20 + jsonLength;
  if (binHeader + 8 > glb.byteLength || header.getUint32(binHeader + 4, true) !== GLB_BIN_CHUNK) {
    return { decoded, images };
  }
  const binOffset = binHeader + 8;
  const binLength = header.getUint32(binHeader, true);
  const bodyBacked = (index) => {
    const def = json.buffers && json.buffers[index];
    return !!def && def.uri === undefined && (!def.type || def.type === 'arraybuffer');
  };
  const inBody = (byteOffset, byteLength) => (
    Number.isInteger(byteOffset) && Number.isInteger(byteLength)
    && byteOffset >= 0 && byteLength >= 0
    && byteOffset + byteLength <= binLength && binOffset + byteOffset + byteLength <= glb.byteLength
  );

  const bufferViews = json.bufferViews || [];
  for (let index = 0; index < bufferViews.length; index++) {
    const extensions = bufferViews[index].extensions || {};
    let spec = null;
    for (const name of MESHOPT_EXTENSION_NAMES) {
      if (extensions[name]) { spec = extensions[name]; break; }
    }
    if (!spec || spec.buffer !== 0 || !bodyBacked(0)) continue; // non-body sources keep the stock path
    const byteOffset = spec.byteOffset || 0;
    const byteLength = spec.byteLength || 0;
    if (!inBody(byteOffset, byteLength)) continue;
    const source = new Uint8Array(glb, binOffset + byteOffset, byteLength);
    const target = new Uint8Array(spec.count * spec.byteStride);
    MeshoptDecoder.decodeGltfBuffer(target, spec.count, spec.byteStride, source, spec.mode, spec.filter);
    decoded.push([index, target.buffer]);
  }

  const readPlain = (view) => {
    if (!view || view.buffer !== 0 || !bodyBacked(0) || Object.keys(view.extensions || {}).length) return null;
    const start = view.byteOffset ?? 0;
    if (!inBody(start, view.byteLength)) return null;
    return glb.slice(binOffset + start, binOffset + start + view.byteLength);
  };
  const attributes = primitiveAccessors(json, decoded, readPlain, keepPositions);
  const imageViews = new Set();
  for (const image of json.images || []) {
    if (image && image.uri === undefined && image.bufferView !== undefined) imageViews.add(image.bufferView);
  }
  for (const viewIndex of imageViews) {
    const bytes = readPlain(bufferViews[viewIndex]);
    if (bytes) images.push([viewIndex, bytes]);
  }
  return { decoded, images, attributes };
}

export async function replyToGlbPrepass({ id, glb, keepPositions }, post) {
  try {
    const { decoded, images, attributes = [] } = await prepassGlb(glb, keepPositions);
    const transfer = new Set([glb]);
    for (const [, buffer] of decoded) transfer.add(buffer);
    for (const [, buffer] of images) transfer.add(buffer);
    for (const { array, keptPosition } of attributes) {
      transfer.add(array.buffer);
      if (keptPosition) transfer.add(keptPosition.buffer);
    }
    post({ id, ok: true, glb, decoded, images, attributes }, [...transfer]);
  } catch (error) {
    const message = String(error?.message || error);
    if (glb?.byteLength) post({ id, ok: false, error: message, glb }, [glb]);
    else post({ id, ok: false, error: message });
  }
}

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function') {
  self.addEventListener('message', (event) => {
    void replyToGlbPrepass(event.data, (reply, transfer) => self.postMessage(reply, transfer));
  });
}
