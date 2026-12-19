// Ground marks are transparent quads in painter order. Keep depth-tested power
// projections separate from the two always-visible layers of the spray stencil.
export function createVerbMarks(THREE, group, loc, maxQuads, { y, depthTest = false, renderOrder = 0, toneMapped = false }) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(maxQuads * 12);
  const col = new Float32Array(maxQuads * 16);
  const index = new Uint16Array(maxQuads * 6);
  for (let q = 0; q < maxQuads; q++) {
    const a = q * 4;
    index[q * 6] = a; index[q * 6 + 1] = a + 1; index[q * 6 + 2] = a + 2;
    index[q * 6 + 3] = a; index[q * 6 + 4] = a + 2; index[q * 6 + 5] = a + 3;
  }
  const positions = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const colors = new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', positions);
  geo.setAttribute('color', colors);
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.setDrawRange(0, 0);
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, depthTest, side: THREE.DoubleSide,
    toneMapped, forceSinglePass: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; // rewritten every frame; bounds are never recomputed
  mesh.renderOrder = renderOrder;
  mesh.visible = false;
  group.add(mesh);
  // Three clears dirty ranges on upload. Reuse one range per attribute even if
  // several updates land before a draw, and never upload unused tail capacity.
  const posRange = { start: 0, count: 0 };
  const colRange = { start: 0, count: 0 };
  return {
    mesh, quads: 0, max: maxQuads,
    reset() { this.quads = 0; },
    quad(x0, z0, x1, z1, x2, z2, x3, z3, r, g, b, a0, a1, a2, a3) {
      if (this.quads >= this.max) return;
      const q = this.quads++;
      const pi = q * 12; const ci = q * 16;
      let p = loc(x0, z0); pos[pi] = p.x; pos[pi + 1] = y; pos[pi + 2] = p.z;
      p = loc(x1, z1); pos[pi + 3] = p.x; pos[pi + 4] = y; pos[pi + 5] = p.z;
      p = loc(x2, z2); pos[pi + 6] = p.x; pos[pi + 7] = y; pos[pi + 8] = p.z;
      p = loc(x3, z3); pos[pi + 9] = p.x; pos[pi + 10] = y; pos[pi + 11] = p.z;
      for (let v = 0; v < 4; v++) {
        col[ci + v * 4] = r; col[ci + v * 4 + 1] = g; col[ci + v * 4 + 2] = b;
      }
      col[ci + 3] = a0; col[ci + 7] = a1; col[ci + 11] = a2; col[ci + 15] = a3;
    },
    seg(x0, z0, x1, z1, half, r, g, b, a) {
      let nx = -(z1 - z0); let nz = x1 - x0;
      const len = Math.hypot(nx, nz);
      if (len < 1e-6) return;
      nx = (nx / len) * half; nz = (nz / len) * half;
      this.quad(x0 + nx, z0 + nz, x1 + nx, z1 + nz, x1 - nx, z1 - nz, x0 - nx, z0 - nz, r, g, b, a, a, a, a);
    },
    // Solid arrowhead whose tip is at (x, z) pointing along unit (ux, uz).
    arrow(x, z, ux, uz, len, half, r, g, b, a) {
      const bx = x - ux * len; const bz = z - uz * len;
      const lx = bx - uz * half; const lz = bz + ux * half;
      const rx = bx + uz * half; const rz = bz - ux * half;
      this.quad(x, z, lx, lz, rx, rz, rx, rz, r, g, b, a, a, a, a);
    },
    flush() {
      const n = this.quads;
      mesh.visible = n > 0;
      geo.setDrawRange(0, n * 6);
      if (n > 0) {
        posRange.count = n * 12;
        colRange.count = n * 16;
        positions.updateRanges[0] = posRange;
        colors.updateRanges[0] = colRange;
        positions.needsUpdate = colors.needsUpdate = true;
      }
      return n;
    },
    dispose() { group.remove(mesh); geo.dispose(); mat.dispose(); },
  };
}

// The cursor, sparks and lead glyph all blend premultiplied ink above the
// world. One instance per visible mark, no inactive particle slots submitted.
// Keep ink behind all the lights by packing the two runs just before upload.
export function createSightMarks(THREE, inkCapacity, lightCapacity) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.instanceCount = 0;
  const data = new Float32Array((inkCapacity + lightCapacity) * 8);
  const buffer = new THREE.InstancedInterleavedBuffer(data, 8).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aMark', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('aColor', new THREE.InterleavedBufferAttribute(buffer, 4, 4));
  const range = { start: 0, count: 0 };
  const split = inkCapacity * 8;
  let ink = 0, light = split;
  return {
    geometry,
    reset() { ink = 0; light = split; },
    // Same eight-float record as a glyph. Negative opacity tags two world
    // endpoints rather than centre, diameter and shape. No extra upload or draw.
    // `taper` (0..7, whole steps) narrows the line: it rides in the integer part
    // of the same float, the opacity in its fraction, so a tapered stroke is still
    // one record per span.
    filament(x, z, endX, endZ, tint, opacity, taper = 0) {
      if (opacity <= .002) return;
      const level = Math.min(7, Math.max(0, Math.round(Number(taper) || 0)));
      data[light++] = x; data[light++] = z;
      data[light++] = endX; data[light++] = endZ;
      data[light++] = tint.r; data[light++] = tint.g;
      data[light++] = tint.b; data[light++] = -(level + Math.min(opacity, .999));
    },
    add(x, z, size, shape, r, g, b, a) {
      if (a <= 0.002) return;
      const offset = shape < 0 ? ink : light;
      if (shape < 0) ink += 8;
      else light += 8;
      data[offset] = x; data[offset + 1] = z;
      data[offset + 2] = size; data[offset + 3] = shape;
      data[offset + 4] = r; data[offset + 5] = g; data[offset + 6] = b; data[offset + 7] = a;
    },
    flush() {
      if (light > split && ink < split) data.copyWithin(ink, split, light);
      range.count = ink + light - split;
      geometry.instanceCount = range.count / 8;
      if (!range.count) return false;
      buffer.updateRanges[0] = range;
      buffer.needsUpdate = true;
      return true;
    },
  };
}
