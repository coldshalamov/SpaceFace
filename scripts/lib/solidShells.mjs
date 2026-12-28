// Offline winding analysis. UV and normal splits share geometric edges but
// must never share vertex buffers. Connect shells by edges, not just a
// touching corner. Every edge of an orientable solid has two opposite uses.
export function solidShells(primitive) {
  const position = primitive.getAttribute('POSITION');
  if (!position || primitive.getMode() !== 4) return [];
  const indices = primitive.getIndices()?.getArray();
  const count = position.getCount();
  const length = indices?.length ?? count;
  if (!length || length % 3) return [];
  const vertices = new Map(), points = [];
  const welded = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const point = position.getElement(i, []);
    if (!point.every(Number.isFinite)) return [];
    // No tolerance welding across narrow slits or nearly meeting panels.
    const key = point.join(',');
    if (!vertices.has(key)) {
      vertices.set(key, points.length);
      points.push(point);
    }
    welded[i] = vertices.get(key);
  }
  const ids = new Int32Array(length);
  const edges = new Map();
  for (let i = 0; i < length; i++) {
    const v = indices ? indices[i] : i;
    if (v >= count) return [];
    ids[i] = welded[v];
  }
  const collapsed = i => ids[i] === ids[i + 1] || ids[i] === ids[i + 2] || ids[i + 1] === ids[i + 2];
  for (let i = 0; i < length; i += 3) {
    // Quantization can collapse a pole to a point. Those triangles have
    // no surface and are removed by omitZeroAreaStaticTriangles.
    if (collapsed(i)) continue;
    for (let j = 0; j < 3; j++) {
      const a = ids[i + j], b = ids[i + (j + 1) % 3];
      const key = Math.min(a, b) * count + Math.max(a, b);
      const uses = edges.get(key);
      const edge = a < b ? i + 1 : -(i + 1);
      if (uses) uses.push(edge);
      else edges.set(key, [edge]);
    }
  }

  const orientation = new Int8Array(length);
  const shells = [];
  for (let start = 0; start < length; start += 3) {
    if (orientation[start] || collapsed(start)) continue;
    const faces = [start], reversed = [];
    const contacts = new Map();
    orientation[start] = 1;
    // Use a local origin to keep tiny parts on long hulls well conditioned.
    const [x, y, z] = points[ids[start]];
    let volume = 0, magnitude = 0, closed = true;
    for (let f = 0; f < faces.length; f++) {
      const i = faces[f];
      if (orientation[i] < 0) reversed.push(i);
      for (let j = 0; j < 3; j++) {
        const a = ids[i + j], b = ids[i + (j + 1) % 3];
        const uses = edges.get(Math.min(a, b) * count + Math.max(a, b));
        if (uses.length !== 2) {
          // Two otherwise independent solids may meet along a seam.
          // Never traverse a junction. Require the pair to close within
          // this component alone, ignoring all neighbouring geometry.
          const contact = contacts.get(uses) || { count: 0, balance: 0 };
          contact.count++;
          contact.balance += (a < b ? 1 : -1) * orientation[i];
          contacts.set(uses, contact);
          continue;
        }
        const next = Math.abs(uses[0]) === i + 1 ? Math.abs(uses[1]) - 1 : Math.abs(uses[0]) - 1;
        const sign = uses[0] * uses[1] < 0 ? orientation[i] : -orientation[i];
        if (!orientation[next]) {
          orientation[next] = sign;
          faces.push(next);
        } else if (orientation[next] !== sign) closed = false;
      }
      const [ax, ay, az] = points[ids[i]];
      const [bx, by, bz] = points[ids[i + 1]];
      const [cx, cy, cz] = points[ids[i + 2]];
      const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (!nx && !ny && !nz) closed = false;
      const signed = ((ax - x) * nx + (ay - y) * ny + (az - z) * nz) * orientation[i];
      volume += signed;
      magnitude += Math.abs(signed);
    }
    for (const {count, balance} of contacts.values()) if (count !== 2 || balance !== 0) closed = false;
    if (!(Math.abs(volume) > magnitude * 1e-10)) closed = false;
    const flip = volume < 0 ? faces.filter(i => orientation[i] > 0) : reversed;
    shells.push({ faces, closed, flip });
  }
  return shells;
}
