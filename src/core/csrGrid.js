// One stable counting sort for moving bodies, resident cover and the AI ship view.
export const CSR_COORD_LIMIT = 1e8;
const INVALID_CELL = -2147483648; // below any signed cell coordinate

function finite(v, d = 0) { return Number.isFinite(v) ? v : d; }

export function createCsrGrid({ cellSize = 160, capacity = 128 } = {}) {
  const cell = Math.max(1, finite(cellSize, 160));
  let cap = Math.max(1, capacity | 0);
  let counts = new Int32Array(0);
  let starts = new Int32Array(0);
  let entries = new Int32Array(cap);
  let cellOf = new Int32Array(cap);
  let xs = null; let zs = null;
  let minX = 0; let minZ = 0; let width = 0; let height = 0; let n = 0;
  // Slots contain index + 1 (zero is empty). Keep the occupied keys in
  // insertion order for queries spanning most of a sparse sector.
  let keys = new Float64Array(0);
  let slots = new Int32Array(0);
  let occupied = 0;
  let sparse = false;
  let rangeOut = null, rangeLeft, rangeRight, rangeTop, rangeBottom, rangeCount;

  function sparseSlot(key, insert = false) {
    const mask = slots.length - 1;
    const hash = Math.imul(key ^ Math.floor(key / 4294967296), 0x9e3779b1);
    let slot = (hash ^ (hash >>> 16)) & mask;
    while (slots[slot]) {
      const index = slots[slot] - 1;
      if (keys[index] === key) return index;
      slot = (slot + 1) & mask;
    }
    if (!insert) return undefined;
    keys[occupied] = key;
    slots[slot] = ++occupied;
    return occupied - 1;
  }

  function grow(next) {
    cap = Math.max(next, cap * 2);
    // A grow only happens at build, which rewrites both columns completely.
    entries = new Int32Array(cap);
    cellOf = new Int32Array(cap);
  }

  function build(px, pz, count) {
    rangeOut = null;
    xs = px; zs = pz;
    n = Math.max(0, count | 0);
    occupied = 0;
    sparse = false;
    if (n > cap) grow(n);
    if (!n) { width = 0; height = 0; return; }
    // Rows parked at the owner's dead sentinel (or any non-finite/absurd coordinate) are not
    // grid members: the counting sort allocates width*height over the live span, so one 1e9
    // sentinel would size the table into the billions.
    let loX = Infinity; let hiX = -Infinity; let loZ = Infinity; let hiZ = -Infinity;
    let live = 0;
    for (let i = 0; i < n; i++) {
      const x = px[i]; const z = pz[i];
      if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > CSR_COORD_LIMIT || Math.abs(z) > CSR_COORD_LIMIT) {
        cellOf[i] = INVALID_CELL;
        continue;
      }
      // Keep both cell coordinates until their relative key is known.
      // Scatter rewrites entries after the counting pass has consumed them.
      const cx = entries[i] = Math.floor(x / cell);
      const cz = cellOf[i] = Math.floor(z / cell);
      if (cx < loX) loX = cx;
      if (cx > hiX) hiX = cx;
      if (cz < loZ) loZ = cz;
      if (cz > hiZ) hiZ = cz;
      live++;
    }
    if (!live) { width = 0; height = 0; return; }
    minX = loX; minZ = loZ;
    width = hiX - loX + 1;
    height = hiZ - loZ + 1;
    let cells = width * height;
    // Adventure can have live bodies at opposite ends of an otherwise empty span.
    // Compress occupied cells before counting rather than allocating the empty rectangle.
    sparse = cells > Math.max(4096, live * 8);
    if (sparse) {
      cells = live;
      if (keys.length < live) {
        const size = 2 ** Math.ceil(Math.log2(live));
        keys = new Float64Array(size);
        slots = new Int32Array(2 * size);
      } else slots.fill(0);
    }
    if (counts.length < cells) {
      const size = Math.max(cells, counts.length * 2, 128);
      counts = new Int32Array(size);
      starts = new Int32Array(size + 1);
    }
    counts.fill(0, 0, cells);
    for (let i = 0; i < n; i++) {
      if (cellOf[i] === INVALID_CELL) continue;
      const cx = entries[i] - minX;
      const cz = cellOf[i] - minZ;
      const key = cz * width + cx;
      const c = sparse ? sparseSlot(key, true) : key;
      cellOf[i] = c;
      counts[c]++;
    }
    if (sparse) cells = occupied;
    let sum = 0;
    for (let c = 0; c < cells; c++) {
      starts[c] = sum;
      sum += counts[c];
      counts[c] = starts[c];
    }
    starts[cells] = sum;
    // counts now holds the next absolute write offset for each cell.
    for (let i = 0; i < n; i++) {
      const c = cellOf[i];
      if (c < 0) continue;
      entries[counts[c]++] = i;
    }
  }

  // A live spatial query consumes the counting sort in place. Export just
  // the nonempty intervals, merging adjacent strips without changing order.
  // Radius and stand-alone queries still receive individual row numbers.
  function appendCells(c, out, count, x, z, r2, ranges, span = 1) {
    if (c === undefined) return count;
    const begin = starts[c], end = starts[c + span];
    if (ranges) {
      if (begin === end) return count;
      if (count && out[count - 1] === begin) out[count - 1] = end;
      else { out[count++] = begin; out[count++] = end; }
      return count;
    }
    for (let k = begin; k < end && count < out.length; k++) {
      const row = entries[k];
      if (r2 !== undefined) {
        const dx = xs[row] - x, dz = zs[row] - z;
        if (!(dx * dx + dz * dz <= r2)) continue;
      }
      out[count++] = row;
    }
    return count;
  }

  function query(x0, z0, x1, z1, out, x, z, radius, ranges = false, reuse = false) {
    if (!width || !out) return 0;
    const left = Math.max(0, Math.floor(x0 / cell) - minX);
    const right = Math.min(width - 1, Math.floor(x1 / cell) - minX);
    const top = Math.max(0, Math.floor(z0 / cell) - minZ);
    const bottom = Math.min(height - 1, Math.floor(z1 / cell) - minZ);
    if (ranges) {
      // A volley often covers the very same grid cells. Reuse only the
      // counting-sort intervals, never the live bodies or their hit tests.
      if (reuse && out === rangeOut && left === rangeLeft && right === rangeRight
        && top === rangeTop && bottom === rangeBottom) return rangeCount;
      rangeOut = reuse ? out : null;
      rangeLeft = left; rangeRight = right; rangeTop = top; rangeBottom = bottom;
    }
    if (left > right || top > bottom) return 0;
    const r2 = radius === undefined ? undefined : radius * radius;
    let count = 0;
    // Adjacent dense cells occupy a single range in the counting sort.
    // Read two offsets per strip, including all empty cells between them.
    const span = right - left + 1;
    if (left === 0 && top === 0 && span === width && bottom + 1 === height) {
      return appendCells(0, out, 0, x, z, r2, ranges, sparse ? occupied : width * height);
    }
    if (!sparse) {
      for (let cz = top; cz <= bottom && count < out.length; cz++) {
        count = appendCells(cz * width + left, out, count, x, z, r2, ranges, span);
      }
      return count;
    }
    if (span * (bottom - top + 1) > occupied * 3) {
      for (let slot = 0; slot < occupied; slot++) {
        const key = keys[slot];
        const cx = key % width, cz = Math.floor(key / width);
        if (cx >= left && cx <= right && cz >= top && cz <= bottom) {
          count = appendCells(slot, out, count, x, z, r2, ranges);
          if (count === out.length) break;
        }
      }
      return count;
    }
    for (let cz = top; cz <= bottom; cz++) {
      for (let cx = left; cx <= right; cx++) {
        const key = cz * width + cx;
        count = appendCells(sparseSlot(key), out, count, x, z, r2, ranges);
        if (count === out.length) return count;
      }
    }
    return count;
  }

  function queryRadius(x, z, radius, out) {
    if (!(radius >= 0)) return 0;
    return query(x - radius, z - radius, x + radius, z + radius, out, x, z, radius);
  }

  function queryBounds(x0, z0, x1, z1, out) {
    return query(x0, z0, x1, z1, out);
  }

  // Write [begin,end) pairs into reusable scratch (at most one per row).
  // The indices address sortedRows, which belongs to this build only.
  // Reuse requires an exclusive buffer, unchanged between these calls.
  function queryRanges(x0, z0, x1, z1, out, reuse = false) {
    rangeCount = query(x0, z0, x1, z1, out, undefined, undefined, undefined, true, reuse);
    return rangeCount;
  }

  // Membership in the last counting sort, independent of the caller's live
  // pose columns. A sparse cell number indexes the occupied key, not the box.
  function containsRow(row, x, z) {
    if (row >= n) return false;
    const c = cellOf[row];
    if (Math.abs(x) > CSR_COORD_LIMIT || Math.abs(z) > CSR_COORD_LIMIT) return c < 0;
    if (c < 0) return false;
    const cx = Math.floor(x / cell) - minX;
    const cz = Math.floor(z / cell) - minZ;
    return cx >= 0 && cx < width && cz >= 0 && cz < height
      && cz * width + cx === (sparse ? keys[c] : c);
  }

  // Step from one cell boundary to the next, visiting the crossed cells in travel order.
  function walkSegment(x0, z0, x1, z1, out) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    if (!width || !out || !Number.isFinite(dx) || !Number.isFinite(dz)) return 0;
    // Clip both axes against the half-open grid without allocating intervals.
    let enter = 0, exit = 1;
    const left = minX * cell, right = (minX + width) * cell;
    const top = minZ * cell, bottom = (minZ + height) * cell;
    if (dx) {
      enter = Math.max(enter, ((dx > 0 ? left : right) - x0) / dx);
      exit = Math.min(exit, ((dx > 0 ? right : left) - x0) / dx);
    } else if (x0 < left || x0 >= right) return 0;
    if (dz) {
      enter = Math.max(enter, ((dz > 0 ? top : bottom) - z0) / dz);
      exit = Math.min(exit, ((dz > 0 ? bottom : top) - z0) / dz);
    } else if (z0 < top || z0 >= bottom) return 0;
    if (enter > exit) return 0;

    let cx = Math.floor((x0 + dx * enter) / cell) - minX;
    let cz = Math.floor((z0 + dz * enter) / cell) - minZ;
    if (enter === exit && (cx < 0 || cx >= width || cz < 0 || cz >= height)) return 0;
    // Entry and exit on an outer edge belong to the neighboring cell inside the grid.
    cx = Math.max(0, Math.min(width - 1, cx));
    cz = Math.max(0, Math.min(height - 1, cz));
    const endX = Math.max(0, Math.min(width - 1, Math.floor((x0 + dx * exit) / cell) - minX));
    const endZ = Math.max(0, Math.min(height - 1, Math.floor((z0 + dz * exit) / cell) - minZ));
    const stepX = Math.sign(endX - cx);
    const stepZ = Math.sign(endZ - cz);
    const deltaX = stepX ? cell / Math.abs(dx) : Infinity;
    const deltaZ = stepZ ? cell / Math.abs(dz) : Infinity;
    let nextX = stepX ? ((minX + cx + (stepX > 0 ? 1 : 0)) * cell - x0) / dx : Infinity;
    let nextZ = stepZ ? ((minZ + cz + (stepZ > 0 ? 1 : 0)) * cell - z0) / dz : Infinity;
    let count = 0;
    while (count < out.length) {
      const key = cz * width + cx;
      const c = sparse ? sparseSlot(key) : key;
      if (c !== undefined) {
        for (let k = starts[c]; k < starts[c + 1] && count < out.length; k++) out[count++] = entries[k];
      }
      if (cx === endX && cz === endZ) break;
      const crossX = nextX <= nextZ;
      const crossZ = nextZ <= nextX;
      if (crossX) {
        cx += stepX;
        nextX = cx === endX ? Infinity : nextX + deltaX;
      }
      if (crossZ) {
        cz += stepZ;
        nextZ = cz === endZ ? Infinity : nextZ + deltaZ;
      }
    }
    return count;
  }

  return {
    cellSize: cell,
    build,
    containsRow,
    queryRadius,
    queryBounds,
    queryRanges,
    get sortedRows() { return entries; },
    walkSegment,
    get width() { return width; },
    get height() { return height; },
    get count() { return n; },
  };
}
