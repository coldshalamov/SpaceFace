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

  // Rows in cells the segment passes through, in travel order. Duplicates across cell
  // boundaries are filtered by the caller when it needs each row once.
  function walkSegment(x0, z0, x1, z1, out) {
    if (!n || !out) return 0;
    const dx = x1 - x0; const dz = z1 - z0;
    const distance = Math.sqrt(dx * dx + dz * dz);
    const steps = Math.max(1, Math.ceil(distance / (cell * 0.5)));
    let count = 0;
    let lastC = -1;
    for (let step = 0; step <= steps; step++) {
      const t = step / steps;
      const cx = Math.floor((x0 + dx * t) / cell) - minX;
      const cz = Math.floor((z0 + dz * t) / cell) - minZ;
      if (cx < 0 || cz < 0 || cx >= width || cz >= height) continue;
      const c = cz * width + cx;
      if (c === lastC) continue;
      lastC = c;
      const end = starts[c + 1];
      for (let k = starts[c]; k < end; k++) {
        if (count < out.length) out[count++] = entries[k];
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
