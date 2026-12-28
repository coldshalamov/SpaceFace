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
    // A flight ribbon joins two cross-sections (0,3) and (1,2).
    quad(x0, z0, x1, z1, x2, z2, x3, z3, r, g, b, a0, a1, a2, a3, y0 = y, y1 = y0) {
      if (this.quads >= this.max) return;
      const q = this.quads++;
      const pi = q * 12; const ci = q * 16;
      let p = loc(x0, z0); pos[pi] = p.x; pos[pi + 1] = y0; pos[pi + 2] = p.z;
      p = loc(x1, z1); pos[pi + 3] = p.x; pos[pi + 4] = y1; pos[pi + 5] = p.z;
      p = loc(x2, z2); pos[pi + 6] = p.x; pos[pi + 7] = y1; pos[pi + 8] = p.z;
      p = loc(x3, z3); pos[pi + 9] = p.x; pos[pi + 10] = y0; pos[pi + 11] = p.z;
      for (let v = 0; v < 4; v++) {
        col[ci + v * 4] = r; col[ci + v * 4 + 1] = g; col[ci + v * 4 + 2] = b;
      }
      col[ci + 3] = a0; col[ci + 7] = a1; col[ci + 11] = a2; col[ci + 15] = a3;
    },
    seg(x0, z0, x1, z1, half, r, g, b, a, height = y) {
      let nx = -(z1 - z0); let nz = x1 - x0;
      const len = Math.hypot(nx, nz);
      if (len < 1e-6) return;
      nx = (nx / len) * half; nz = (nz / len) * half;
      this.quad(x0 + nx, z0 + nz, x1 + nx, z1 + nz, x1 - nx, z1 - nz, x0 - nx, z0 - nz, r, g, b, a, a, a, a, height);
    },
    // Solid arrowhead whose tip is at (x, z) pointing along unit (ux, uz).
    arrow(x, z, ux, uz, len, half, r, g, b, a, height = y) {
      const bx = x - ux * len; const bz = z - uz * len;
      const lx = bx - uz * half; const lz = bz + ux * half;
      const rx = bx + uz * half; const rz = bz - ux * half;
      this.quad(x, z, lx, lz, rx, rz, rx, rz, r, g, b, a, a, a, a, height);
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
