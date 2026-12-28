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

// The eight cut corners always triangulate in this order. Keep the cap,
// bevel and side vertices separate at the hard edges.
const CAP = [0, 7, 6, 2, 1, 0, 4, 3, 2, 6, 5, 4, 2, 0, 6, 6, 4, 2];
const edge = new THREE.Vector3(), first = new THREE.Vector3(), second = new THREE.Vector3();
const round = Math.fround;

// Match BufferGeometry.computeVertexNormals on the original flat triangles:
// the cross product passes through a Float32 attribute before normalization.
function faceNormal(out, p, a, b, c) {
  const x = p[b], y = p[b + 1], z = p[b + 2];
  out.set(p[c] - x, p[c + 1] - y, p[c + 2] - z);
  out.cross(edge.set(p[a] - x, p[a + 1] - y, p[a + 2] - z));
  out.set(round(out.x), round(out.y), round(out.z)).normalize();
  out.set(round(out.x), round(out.y), round(out.z));
}

function cutPlate(a, b, c, depth, lip) {
  // Four rings: cap, expanded shoulder, expanded shoulder, cap.
  const rings = new Float32Array(4 * 8 * 3);
  for (let i = 0; i < 4; i++) {
    const offset = i === 1 || i === 2 ? lip : 0;
    const x = a + offset, y = b + offset;
    const u = a - c + offset * (Math.SQRT2 - 1), v = b - c + offset * (Math.SQRT2 - 1);
    const z = i === 0 ? -lip : i === 1 ? 0 : i === 2 ? depth : depth + lip;
    rings.set([-u, -y, z, u, -y, z, x, -v, z, x, v, z,
      u, y, z, -u, y, z, -x, v, z, -x, -v, z], i * 24);
  }
  // Up to six rows per bevel quad, four per wall and eight per cap.
  const positions = new Float32Array(144 * 3), normals = new Float32Array(144 * 3);
  const indices = new Uint16Array(180);
  positions.set(rings.subarray(0, 24));
  positions.set(rings.subarray(72), 24);
  for (let i = 0; i < 16; i++) normals[i * 3 + 2] = i < 8 ? -1 : 1;
  indices.set(CAP);
  for (let i = 0; i < CAP.length; i += 3) {
    indices[i + 18] = 8 + CAP[i + 2];
    indices[i + 19] = 8 + CAP[i + 1];
    indices[i + 20] = 8 + CAP[i];
  }
  let rows = 16, at = 36;
  function vertex(p, n) {
    const i = rows * 3;
    positions[i] = rings[p]; positions[i + 1] = rings[p + 1]; positions[i + 2] = rings[p + 2];
    n.toArray(normals, i);
    return rows++;
  }
  for (let side = 0; side < 8; side++) {
    for (let band = 0; band < 3; band++) {
      const p = band * 24 + side * 3, q = band * 24 + ((side + 1) % 8) * 3;
      faceNormal(first, rings, p, q, p + 24);
      faceNormal(second, rings, q, q + 24, p + 24);
      // Rounding can make the two bevel triangles very slightly non-coplanar.
      const share = first.equals(second);
      indices[at++] = vertex(p, first);
      const right = indices[at++] = vertex(q, first);
      const above = indices[at++] = vertex(p + 24, first);
      indices[at++] = share ? right : vertex(q, second);
      indices[at++] = vertex(q + 24, second);
      indices[at++] = share ? above : vertex(p + 24, second);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(new THREE.BufferAttribute(indices, 1));
  g.setAttribute('position', new THREE.BufferAttribute(positions.subarray(0, rows * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normals.subarray(0, rows * 3), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(rows * 2), 2));
  g.addGroup(0, 36, 0);
  g.addGroup(36, 144, 1);
  return g;
}

// Coordinates are in units of the physical radius. +Y is the face seen
// from overhead. No canvas, private texture or per-object material.
class Fittings {
  constructor() { this.parts = []; }

  add(g, tint, x, y, z) {
    // Some flat-shaded mineral fittings arrive without an index. Adventure
    // expects indexed meshes even when a fitting is the entire draw.
    if (!g.index) {
      const order = new Uint16Array(g.attributes.position.count);
      for (let i = 0; i < order.length; i++) order[i] = i;
      g.setIndex(new THREE.BufferAttribute(order, 1));
    }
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
    const lip = Math.min(.023, h * .22, c * .4);
    const g = cutPlate(a, b, c, h - 2 * lip, lip);
    const { uv, position, normal } = g.attributes;
    // The caps keep the full panel print. The shoulder extends a lip past
    // each edge, so fitting it to the cap would clamp the bevel to a line.
    const rimWidth = w + 2 * lip, rimDepth = d + 2 * lip;
    for (let i = 0; i < uv.count; i++) {
      const axial = Math.abs(normal.getZ(i));
      const face = axial > .65;
      const across = face || Math.abs(normal.getX(i)) < Math.abs(normal.getY(i));
      const width = axial > .99 ? w : rimWidth, depth = axial > .99 ? d : rimDepth;
      const u = across ? position.getX(i) / width : position.getY(i) / depth;
      const v = face ? position.getY(i) / depth : (position.getZ(i) + lip) / h - .5;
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
