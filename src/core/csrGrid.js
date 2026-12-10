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

  function grow(next) {
    cap = Math.max(next, cap * 2);
    const e = new Int32Array(cap); e.set(entries); entries = e;
    const c = new Int32Array(cap); c.set(cellOf); cellOf = c;
  }

  function build(px, pz, count) {
    xs = px; zs = pz;
    n = Math.max(0, count | 0);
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
    const cells = width * height;
    if (counts.length < cells) { counts = new Int32Array(cells); starts = new Int32Array(cells + 1); }
    counts.fill(0, 0, cells);
    for (let i = 0; i < n; i++) {
      if (cellOf[i] === -1) continue;
      const cx = Math.floor(px[i] / cell) - minX;
      const cz = Math.floor(pz[i] / cell) - minZ;
      const c = cz * width + cx;
      cellOf[i] = c;
      counts[c]++;
    }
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

  function cellRange(v0, v1, min, span) {
    const a = Math.max(0, Math.floor(v0 / cell) - min);
    const b = Math.min(span - 1, Math.floor(v1 / cell) - min);
    return a > b ? null : [a, b];
  }

  function queryRadius(x, z, radius, out) {
    if (!n || !out || !(radius >= 0)) return 0;
    const rx = cellRange(x - radius, x + radius, minX, width);
    const rz = cellRange(z - radius, z + radius, minZ, height);
    if (!rx || !rz) return 0;
    const r2 = radius * radius;
    let count = 0;
    for (let cz = rz[0]; cz <= rz[1]; cz++) {
      for (let cx = rx[0]; cx <= rx[1]; cx++) {
        const c = cz * width + cx;
        const end = starts[c + 1];
        for (let k = starts[c]; k < end; k++) {
          const row = entries[k];
          const dx = xs[row] - x; const dz = zs[row] - z;
          if (dx * dx + dz * dz <= r2 && count < out.length) out[count++] = row;
        }
      }
    }
    return count;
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
      const c = cz * width + cx;
      for (let k = starts[c]; k < starts[c + 1] && count < out.length; k++) out[count++] = entries[k];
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
    walkSegment,
    get width() { return width; },
    get height() { return height; },
    get count() { return n; },
  };
}
