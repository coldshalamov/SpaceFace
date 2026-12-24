// Asteroids and far actors use the same row-major numeric keys. Each axis has
// room for +/- 1,048,576 cells, well beyond the authored world.
export const CELL_KEY_OFFSET = 1048576;
export const CELL_KEY_STRIDE = CELL_KEY_OFFSET * 2;

const keys = [];
const ascending = (a, b) => a - b;

function bucketFor(grid, key, cache) {
  if (!cache) return grid.get(key);
  const cached = cache.get(key);
  if (cached?.length) return cached;
  // Promotion can empty a bucket and a later hit can create a new one at the same key.
  const bucket = grid.get(key);
  if (bucket?.length) cache.set(key, bucket);
  return bucket;
}

// Collectors are synchronous and preserve bucket order. For ordinary corridors
// the cell walk is already ordered. Sort only for a disc larger than the grid.
export function queryGridDisc(grid, cellSize, x, z, r, out, collect, cache) {
  out.length = 0;
  if (!grid?.size || !(r > 0) || !Number.isFinite(r)) return out;
  const minC = Math.floor((x - r) / cellSize), maxC = Math.floor((x + r) / cellSize);
  const minR = Math.floor((z - r) / cellSize), maxR = Math.floor((z + r) / cellSize);
  if (Number.isSafeInteger(minC) && Number.isSafeInteger(maxC)
      && Number.isSafeInteger(minR) && Number.isSafeInteger(maxR)
      && (maxC - minC + 1) * (maxR - minR + 1) <= grid.size) {
    for (let cx = minC; cx <= maxC; cx++) {
      const base = (cx + CELL_KEY_OFFSET) * CELL_KEY_STRIDE + CELL_KEY_OFFSET;
      for (let cz = minR; cz <= maxR; cz++) {
        const bucket = bucketFor(grid, base + cz, cache);
        if (bucket) collect(bucket, x, z, r, out);
      }
    }
  } else {
    keys.length = 0;
    for (const key of grid.keys()) {
      const cx = Math.floor(key / CELL_KEY_STRIDE) - CELL_KEY_OFFSET;
      const cz = (key % CELL_KEY_STRIDE) - CELL_KEY_OFFSET;
      if (cx >= minC && cx <= maxC && cz >= minR && cz <= maxR) keys.push(key);
    }
    if (keys.length > 1) keys.sort(ascending);
    for (let i = 0; i < keys.length; i++) {
      const bucket = bucketFor(grid, keys[i], cache);
      if (bucket) collect(bucket, x, z, r, out);
    }
    keys.length = 0;
  }
  return out;
}
