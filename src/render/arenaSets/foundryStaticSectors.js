import { Box3 } from 'three';
import { FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z } from '../../data/foundryHall.js';

const COLUMNS = 4;
const ROWS = 2;
const WIDTH = 2 * FOUNDRY_HALL_HALF_X / COLUMNS;
const DEPTH = 2 * FOUNDRY_HALL_HALF_Z / ROWS;

function validBounds(box) {
  return box?.isBox3 === true && !box.isEmpty()
    && Number.isFinite(box.min.x) && Number.isFinite(box.min.y) && Number.isFinite(box.min.z)
    && Number.isFinite(box.max.x) && Number.isFinite(box.max.y) && Number.isFinite(box.max.z);
}

function geometryBounds(geometry) {
  if (validBounds(geometry.boundingBox)) return geometry.boundingBox;
  const position = geometry.getAttribute('position');
  if (!position || position.itemSize < 3 || position.count <= 0) return null;
  const { array, stride } = position.isInterleavedBufferAttribute
    ? position.data : { array: position.array, stride: position.itemSize };
  // Uploaded package geometry can retain the draw buffers while losing its CPU data.
  if (!array || array.length < position.count * stride) return null;
  const bounds = new Box3().setFromBufferAttribute(position);
  return validBounds(bounds) ? bounds : null;
}

function makeSector(id) {
  const column = id % COLUMNS;
  const row = Math.floor(id / COLUMNS);
  const minX = -FOUNDRY_HALL_HALF_X + column * WIDTH;
  const minZ = -FOUNDRY_HALL_HALF_Z + row * DEPTH;
  return {
    id, column, row,
    footprint: { minX, maxX: minX + WIDTH, minZ, maxZ: minZ + DEPTH },
    bounds: new Box3(),
    chunks: [],
  };
}

/**
 * Partition the opaque static chunks collected at load. Matrices map into hall-local space.
 * Ownership follows the bounds center. The culling envelope keeps the whole chunk, including
 * geometry straddling a cell boundary or extending onto the apron.
 */
export function partitionFoundryStaticChunks(chunks) {
  const sectors = Array.from({ length: COLUMNS * ROWS }, (_, id) => makeSector(id));
  const fallback = [];
  const localBounds = new Map();
  const transformed = new Box3();
  for (const chunk of chunks) {
    const { geometry, matrix } = chunk;
    if (!geometry?.isBufferGeometry || !matrix?.isMatrix4) {
      fallback.push(chunk);
      continue;
    }
    if (!localBounds.has(geometry)) localBounds.set(geometry, geometryBounds(geometry));
    const bounds = localBounds.get(geometry);
    if (!bounds || !validBounds(transformed.copy(bounds).applyMatrix4(matrix))) {
      fallback.push(chunk);
      continue;
    }
    const centerX = transformed.min.x / 2 + transformed.max.x / 2;
    const centerZ = transformed.min.z / 2 + transformed.max.z / 2;
    const column = Math.max(0, Math.min(COLUMNS - 1, Math.floor((centerX + FOUNDRY_HALL_HALF_X) / WIDTH)));
    const row = Math.max(0, Math.min(ROWS - 1, Math.floor((centerZ + FOUNDRY_HALL_HALF_Z) / DEPTH)));
    const sector = sectors[row * COLUMNS + column];
    sector.chunks.push(chunk);
    sector.bounds.union(transformed);
  }
  return { sectors, fallback };
}
