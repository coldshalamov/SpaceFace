// All the cold fittings on a prop share the scuffed silver part of the
// existing vessel sheet. Meshes only split at a working hinge or lamp.
import * as THREE from 'three';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import { getGeometry } from './visualResources.js';

export const INK = [.063, .081, .114], IRON = [.32, .42, .55], STEEL = [1.15, 1.34, 1.48];
export const PALE = [2.68, 2.51, 1.96], GOLD = [3.45, 1.45, .14], COPPER = [1.49, .48, .19];
export const RUBY = [2.64, .16, .08], BLUE = [.12, .8, 2.95], JADE = [.1, 1.69, 1.45];
export const MOSS = [.62, .83, .32], WINE = [1.18, .12, .17], ASH = [.4, .28, .23];
const UP = new THREE.Vector3(0, 1, 0);

// Coordinates are in units of the physical radius. +Y is the face seen
// from overhead. No canvas, private texture or per-object material.
class Fittings {
  constructor() { this.parts = []; }

  add(g, tint, x, y, z) {
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
    const uv = g.attributes.uv;
    const colors = new Float32Array(uv.count * 3);
    // Between the rivets and the three witness cuts on the lower panel.
    // No hazard stripes winding around a suit limb, a cushion or a rock.
    const reverse = this.parts.length % 2;
    for (let i = 0; i < uv.count; i++) {
      const u = THREE.MathUtils.clamp(uv.getX(i), 0, 1);
      uv.setXY(i, .352 + .225 * (reverse ? 1 - u : u), .171 + .164 * uv.getY(i));
      colors.set(tint, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(g.translate(x, y, z));
  }

  box(tint, x, y, z, w, h, d, angle = 0, pitch = 0) {
    this.add(new THREE.BoxGeometry(w, h, d).rotateX(pitch).rotateY(-angle), tint, x, y, z);
  }

  // A plate with a bright bevel and a distinct chase silhouette. The
  // paint stays in the same panel strip on the bevel and the cut ends.
  plate(tint, x, y, z, w, h, d, cut = .1, angle = 0) {
    const a = w / 2, b = d / 2, c = Math.min(cut, a * .89, b * .89);
    const shape = new THREE.Shape();
    shape.moveTo(-a + c, -b);
    for (const [u, v] of [[a - c, -b], [a, -b + c], [a, b - c], [a - c, b],
      [-a + c, b], [-a, b - c], [-a, -b + c]]) shape.lineTo(u, v);
    const lip = Math.min(.023, h * .22, c * .4);
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: h - 2 * lip, bevelThickness: lip, bevelSize: lip, bevelSegments: 1,
    });
    const { uv, position, normal } = g.attributes;
    for (let i = 0; i < uv.count; i++) {
      const face = Math.abs(normal.getZ(i)) > .65;
      const across = face || Math.abs(normal.getX(i)) < Math.abs(normal.getY(i));
      const u = across ? position.getX(i) / w : position.getY(i) / d;
      const v = face ? position.getY(i) / d : (position.getZ(i) + lip) / h - .5;
      uv.setXY(i, u + .5, THREE.MathUtils.clamp(v + .5, 0, 1));
    }
    this.add(g.rotateX(-Math.PI / 2).translate(0, lip - h / 2, 0).rotateY(-angle), tint, x, y, z);
  }

  disc(tint, x, y, z, r, h, top = r, sides = 12) {
    this.add(new THREE.CylinderGeometry(top, r, h, sides), tint, x, y, z);
  }

  hoop(tint, x, y, z, r, tube, upright = false, sides = 16) {
    const g = new THREE.TorusGeometry(r, tube, 5, sides);
    if (!upright) g.rotateX(-Math.PI / 2);
    this.add(g, tint, x, y, z);
  }

  strut(tint, start, end, r, top = r, sides = 6) {
    const v = new THREE.Vector3().fromArray(end).sub(new THREE.Vector3().fromArray(start));
    const g = new THREE.CylinderGeometry(top, r, v.length(), sides)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, v.normalize()));
    this.add(g, tint, (start[0] + end[0]) / 2, (start[1] + end[1]) / 2, (start[2] + end[2]) / 2);
  }

  // Raised welds, cut grooves and hand lettering on the top face.
  stroke(tint, y, width, points, thickness = .021) {
    for (let i = 2; i < points.length; i += 2) {
      const x = points[i - 2], z = points[i - 1], u = points[i], v = points[i + 1];
      this.box(tint, (x + u) / 2, y, (z + v) / 2, Math.hypot(u - x, v - z) + width * .42,
        thickness, width, Math.atan2(v - z, u - x));
    }
  }
}

export function adventureGeometry(key, fit) {
  return getGeometry('adventure-prop:' + key, () => {
    const kit = new Fittings();
    fit(kit);
    return mergeCompatibleGeometries(kit.parts);
  });
}
