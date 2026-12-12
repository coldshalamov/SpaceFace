// One origin-anchored counting-sort grid over typed-array position columns. Rebuilt per tick
// from the owner's live columns (the same Float32Arrays are rewritten in place each tick, so a
// held reference is never stale); rows inside a cell keep input order, so queries are deterministic.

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
  const sparseCells = new Map();
  let sparse = false;

  function grow(next) {
    cap = Math.max(next, cap * 2);
    const e = new Int32Array(cap); e.set(entries); entries = e;
    const c = new Int32Array(cap); c.set(cellOf); cellOf = c;
  }

  function build(px, pz, count) {
    xs = px; zs = pz;
    n = Math.max(0, count | 0);
    sparseCells.clear();
    sparse = false;
    if (n > cap) grow(n);
    if (!n) { width = 0; height = 0; return; }
    // Rows parked at the owner's dead sentinel (or any non-finite/absurd coordinate) are not
    // grid members: the counting sort allocates width*height over the live span, so one 1e9
    // sentinel would size the table into the billions.
    const DEAD = 1e8;
    let loX = Infinity; let hiX = -Infinity; let loZ = Infinity; let hiZ = -Infinity;
    let live = 0;
    for (let i = 0; i < n; i++) {
      const x = px[i]; const z = pz[i];
      if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > DEAD || Math.abs(z) > DEAD) {
        cellOf[i] = -1;
        continue;
      }
      cellOf[i] = 0;
      const cx = Math.floor(x / cell);
      const cz = Math.floor(z / cell);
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
    if (sparse) cells = live;
    if (counts.length < cells) { counts = new Int32Array(cells); starts = new Int32Array(cells + 1); }
    counts.fill(0, 0, cells);
    for (let i = 0; i < n; i++) {
      if (cellOf[i] === -1) continue;
      const cx = Math.floor(px[i] / cell) - minX;
      const cz = Math.floor(pz[i] / cell) - minZ;
      const key = cz * width + cx;
      let c = key;
      if (sparse) {
        c = sparseCells.get(key);
        if (c === undefined) {
          c = sparseCells.size;
          sparseCells.set(key, c);
        }
      }
      cellOf[i] = c;
      counts[c]++;
    }
    if (sparse) cells = sparseCells.size;
    let sum = 0;
    for (let c = 0; c < cells; c++) {
      starts[c] = sum;
      sum += counts[c];
    }
    starts[cells] = sum;
    // counts becomes the write cursor; entries receive rows in stable input order.
    counts.fill(0, 0, cells);
    for (let i = 0; i < n; i++) {
      const c = cellOf[i];
      if (c < 0) continue;
      entries[starts[c] + counts[c]++] = i;
    }
  }

  // Results are written straight to the caller's row buffer. No per-radius
  // interval arrays or visitor closures in steering, fields or projectile sweeps.
  function appendCell(c, out, count, x, z, r2) {
    if (c === undefined) return count;
    const end = starts[c + 1];
    for (let k = starts[c]; k < end && count < out.length; k++) {
      const row = entries[k];
      if (r2 !== undefined) {
        const dx = xs[row] - x, dz = zs[row] - z;
        if (!(dx * dx + dz * dz <= r2)) continue;
      }
      out[count++] = row;
    }
    return count;
  }

  function query(x0, z0, x1, z1, out, x, z, radius) {
    if (!width || !out) return 0;
    const left = Math.max(0, Math.floor(x0 / cell) - minX);
    const right = Math.min(width - 1, Math.floor(x1 / cell) - minX);
    const top = Math.max(0, Math.floor(z0 / cell) - minZ);
    const bottom = Math.min(height - 1, Math.floor(z1 / cell) - minZ);
    if (left > right || top > bottom) return 0;
    const r2 = radius === undefined ? undefined : radius * radius;
    let count = 0;
    if (sparse && (right - left + 1) * (bottom - top + 1) > sparseCells.size * 3) {
      for (const [key, slot] of sparseCells) {
        const cx = key % width, cz = Math.floor(key / width);
        if (cx >= left && cx <= right && cz >= top && cz <= bottom) {
          count = appendCell(slot, out, count, x, z, r2);
          if (count === out.length) break;
        }
      }
      return count;
    }
    for (let cz = top; cz <= bottom; cz++) {
      for (let cx = left; cx <= right; cx++) {
        const key = cz * width + cx;
        count = appendCell(sparse ? sparseCells.get(key) : key, out, count, x, z, r2);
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

  // Whole cells are classified once; only boundary cells need point tests.
  function visitCircleCells(x, z, radius, visit) {
    const left = Math.max(0, Math.floor((x - radius) / cell) - minX);
    const right = Math.min(width - 1, Math.floor((x + radius) / cell) - minX);
    const top = Math.max(0, Math.floor((z - radius) / cell) - minZ);
    const bottom = Math.min(height - 1, Math.floor((z + radius) / cell) - minZ);
    if (!width || left > right || top > bottom) return;
    const r2 = radius * radius;
    const visitCell = (cx, cz, c) => {
      if (c === undefined || starts[c] === starts[c + 1]) return;
      const x0 = (cx + minX) * cell, z0 = (cz + minZ) * cell;
      const nearX = Math.max(x0 - x, 0, x - (x0 + cell));
      const nearZ = Math.max(z0 - z, 0, z - (z0 + cell));
      if (nearX * nearX + nearZ * nearZ > r2) return;
      const farX = Math.max(Math.abs(x0 - x), Math.abs(x0 + cell - x));
      const farZ = Math.max(Math.abs(z0 - z), Math.abs(z0 + cell - z));
      visit(entries, starts[c], starts[c + 1], farX * farX + farZ * farZ < r2);
    };
    if (sparse && (right - left + 1) * (bottom - top + 1) > sparseCells.size * 3) {
      for (const [key, c] of sparseCells) {
        const cx = key % width, cz = Math.floor(key / width);
        if (cx >= left && cx <= right && cz >= top && cz <= bottom) visitCell(cx, cz, c);
      }
    } else {
      for (let cz = top; cz <= bottom; cz++) for (let cx = left; cx <= right; cx++) {
        const key = cz * width + cx;
        visitCell(cx, cz, sparse ? sparseCells.get(key) : key);
      }
    }
  }

  function axisInterval(origin, delta, lower, upper) {
    if (!delta) return origin >= lower && origin < upper ? [0, 1] : null;
    const first = (lower - origin) / delta;
    const last = (upper - origin) / delta;
    return delta > 0 ? [first, last] : [last, first];
  }

  // Step from one cell boundary to the next, visiting the crossed cells in travel order.
  function walkSegment(x0, z0, x1, z1, out) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    if (!width || !out || !Number.isFinite(dx) || !Number.isFinite(dz)) return 0;
    const xSpan = axisInterval(x0, dx, minX * cell, (minX + width) * cell);
    const zSpan = axisInterval(z0, dz, minZ * cell, (minZ + height) * cell);
    if (!xSpan || !zSpan) return 0;
    const enter = Math.max(0, xSpan[0], zSpan[0]);
    const exit = Math.min(1, xSpan[1], zSpan[1]);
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
      const c = sparse ? sparseCells.get(key) : key;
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
    queryRadius,
    visitCircleCells,
    queryBounds,
    walkSegment,
    get width() { return width; },
    get height() { return height; },
    get count() { return n; },
  };
}
