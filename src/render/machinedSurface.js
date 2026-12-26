import * as THREE from 'three';

// Build directly into two indexed buffers for the complete assembly. Each
// panel has private normals for a hard machined edge. No mesh per part.
export class Surface {
  positions = [];
  colors = [];
  indices = [];
  paint = new THREE.Color();
  face(points, color, value = 1, tint = null) {
    const start = this.positions.length / 3;
    const c = this.paint.setHex(color).multiplyScalar(value);
    for (let i = 0; i < points.length; i++) {
      const p = points[i], k = tint ? tint[i] : 1;
      this.positions.push(p[0], p[1], p[2]);
      this.colors.push(c.r * k, c.g * k, c.b * k);
    }
    for (let i = 2; i < points.length; i++) this.indices.push(start, start + i - 1, start + i);
  }
  // Weld only around the circumference. A polished piston reflects a
  // continuous highlight, even at eight sides. Each shoulder stays sharp.
  sleeve(a, b, color, shadow) {
    const start = this.positions.length / 3;
    const c = this.paint.setHex(color);
    for (let i = 0; i < a.length; i++) {
      this.positions.push(...a[i], ...b[i]);
      this.colors.push(c.r * shadow, c.g * shadow, c.b * shadow, c.r, c.g, c.b);
      const j = start + i * 2, k = start + ((i + 1) % a.length) * 2;
      this.indices.push(j, k, k + 1, j, k + 1, j + 1);
    }
  }
  geometry(lit) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setIndex(this.indices);
    if (lit) geo.computeVertexNormals();
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    return geo;
  }
}
