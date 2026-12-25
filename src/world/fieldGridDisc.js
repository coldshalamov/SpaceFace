// Asteroids and far actors use the same row-major numeric keys. Each axis has
// room for +/- 1,048,576 cells, well beyond the authored world.
export const CELL_KEY_OFFSET = 1048576;
export const CELL_KEY_STRIDE = CELL_KEY_OFFSET * 2;
export const ASTEROID_FIELD_CELL = 220;

export function asteroidCellKey(x, z) {
  return (Math.floor(x / ASTEROID_FIELD_CELL) + CELL_KEY_OFFSET) * CELL_KEY_STRIDE
    + (Math.floor(z / ASTEROID_FIELD_CELL) + CELL_KEY_OFFSET);
}

// The synchronous collision path borrows this scratch. A suspended streaming
// query owns its bounds and keys so it can resume after any number of shots.
const bounds = {};
const keys = [];
const ascending = (a, b) => a - b;

export function gridDiscFits(cellSize, x, z, r, count, box = bounds) {
  box.minC = Math.floor((x - r) / cellSize);
  box.maxC = Math.floor((x + r) / cellSize);
  box.minR = Math.floor((z - r) / cellSize);
  box.maxR = Math.floor((z + r) / cellSize);
  const { minC, maxC, minR, maxR } = box;
  return Number.isSafeInteger(minC) && Number.isSafeInteger(maxC)
    && Number.isSafeInteger(minR) && Number.isSafeInteger(maxR)
    && (maxC - minC + 1) * (maxR - minR + 1) <= count;
}

function collectColumn(grid, cx, box, x, z, r, out, collect) {
  const base = (cx + CELL_KEY_OFFSET) * CELL_KEY_STRIDE + CELL_KEY_OFFSET;
  for (let cz = box.minR; cz <= box.maxR; cz++) {
    const bucket = grid.get(base + cz);
    if (bucket) collect(bucket, x, z, r, out);
  }
}

function overlapsCell(key, box) {
  const cx = Math.floor(key / CELL_KEY_STRIDE) - CELL_KEY_OFFSET;
  const cz = (key % CELL_KEY_STRIDE) - CELL_KEY_OFFSET;
  return cx >= box.minC && cx <= box.maxC && cz >= box.minR && cz <= box.maxR;
}

// Large far-actor streaming queries use table order. Collision corridors
// and asteroid queries must retain numeric cell order even on sparse grids.
export function queryGridDisc(grid, cellSize, x, z, r, out, collect, rows = null) {
  out.length = 0;
  if (!grid?.size || !(r > 0) || !Number.isFinite(r)) return out;
  if (gridDiscFits(cellSize, x, z, r, rows ? rows.length : grid.size)) {
    for (let cx = bounds.minC; cx <= bounds.maxC; cx++) collectColumn(grid, cx, bounds, x, z, r, out, collect);
  } else if (rows) {
    collect(rows, x, z, r, out);
  } else {
    keys.length = 0;
    for (const key of grid.keys()) if (overlapsCell(key, bounds)) keys.push(key);
    if (keys.length > 1) keys.sort(ascending);
    for (let i = 0; i < keys.length; i++) {
      const bucket = grid.get(keys[i]);
      if (bucket) collect(bucket, x, z, r, out);
    }
    keys.length = 0;
  }
  return out;
}

export function* queryGridDiscSteps(grid, cellSize, x, z, r, out, collect, batchRows, rows = null) {
  out.length = 0;
  if (!grid?.size || !(r > 0) || !Number.isFinite(r)) return out;
  const box = {};
  if (gridDiscFits(cellSize, x, z, r, rows ? rows.length : grid.size, box)) {
    for (let cx = box.minC; cx <= box.maxC; cx++) {
      collectColumn(grid, cx, box, x, z, r, out, collect);
      yield;
    }
    return out;
  }
  const batch = Number.isFinite(batchRows) ? Math.max(1, batchRows | 0) : Infinity;
  if (rows) {
    for (let i = 0; i < rows.length; i += batch) {
      collect(rows, x, z, r, out, i, Math.min(rows.length, i + batch));
      if (i + batch <= rows.length) yield;
    }
    return out;
  }
  const selected = [];
  let scanned = 0;
  for (const key of grid.keys()) {
    if (overlapsCell(key, box)) selected.push(key);
    if (++scanned % batch === 0) yield;
  }
  if (selected.length > 1) selected.sort(ascending);
  for (let i = 0; i < selected.length; i++) {
    const bucket = grid.get(selected[i]);
    if (bucket) collect(bucket, x, z, r, out);
    if ((i + 1) % batch === 0) yield;
  }
  return out;
}
