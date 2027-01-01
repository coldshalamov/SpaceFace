// Offline press tooling for the Everyday Space Kit. Dimensions are in glTF
// metres, +Y up. Reuse each original primitive, its material and its pivot.
import { Matrix3, Matrix4, Vector3 } from 'three';

function target(doc, name, index) {
  const node = doc.getRoot().listNodes().find(n => n.getName() === name);
  const primitives = node?.getMesh()?.listPrimitives();
  if (index === undefined ? primitives?.length !== 1 : !primitives?.[index]) throw new Error('Expected one metal primitive at ' + name);
  return { node, prim: primitives[index ?? 0] };
}

function pigment(tone) {
  return (Array.isArray(tone) ? tone : [tone, tone, tone]).map(v => Math.round(Math.min(1, Math.max(0, v)) * 255));
}

function write(doc, prim, key, type, array) {
  const previous = key === 'indices' ? prim.getIndices() : prim.getAttribute(key);
  const buffer = doc.getRoot().listBuffers()[0];
  const accessor = doc.createAccessor().setBuffer(buffer).setType(type).setArray(array)
    .setNormalized(key === 'COLOR_0');
  if (key === 'indices') prim.setIndices(accessor);
  else prim.setAttribute(key, accessor);
  if (previous?.listParents().length === 1) previous.dispose();
}

// Match the layout of companion parts sharing a finish, so the compiler
// can still merge the entire material in one draw.
export function tint(doc, name, tone = 1) {
  const { prim } = target(doc, name);
  const color = pigment(tone);
  const bytes = new Uint8Array(prim.getAttribute('POSITION').getCount() * 3);
  for (let i = 0; i < bytes.length; i += 3) bytes.set(color, i);
  write(doc, prim, 'COLOR_0', 'VEC3', bytes);
}

export class Metal {
  positions = [];
  normals = [];
  colors = [];
  uvs = [];
  indices = [];

  // Planar convex face. Project the existing 3 m wear tile as in texture-everyday-kit.
  face(points, tone = 1) {
    const [a, b, c] = points.map(p => new Vector3(...p));
    const normal = b.sub(a).cross(c.sub(a)).normalize();
    if (!normal.lengthSq()) throw new Error('Collapsed metal face ' + JSON.stringify(points));
    const x = Math.abs(normal.x), y = Math.abs(normal.y), z = Math.abs(normal.z);
    const base = this.positions.length / 3;
    const pigmentBytes = pigment(tone);
    for (const p of points) {
      this.positions.push(...p);
      this.normals.push(...normal);
      this.colors.push(...pigmentBytes);
      const uv = y >= x && y >= z ? [p[0], p[2]] : x >= z ? [p[2], p[1]] : [p[0], p[1]];
      this.uvs.push(uv[0] / 3, uv[1] / 3);
    }
    for (let j = 2; j < points.length; j++) this.indices.push(base, base + j - 1, base + j);
    return this;
  }

  // Right-handed sections in the YZ, ZX or XY planes. Ascending offsets
  // give the outside skin. Turn back along the inside for a recessed door.
  sweep(axis, center, rings, tone) {
    let last, previous;
    for (const [offset, section, shade] of rings) {
      const next = section.map(([u, v]) => {
        const p = center.slice();
        p[axis] += offset;
        p[(axis + 1) % 3] += u;
        p[(axis + 2) % 3] += v;
        return p;
      });
      if (!last) this.face([...next].reverse(), tone);
      else for (let i = 0; i < next.length; i++) {
        const j = (i + 1) % next.length;
        this.face([last[i], last[j], next[j], next[i]], previous);
      }
      previous = shade ?? tone;
      last = next;
    }
    this.face(last, previous);
    return this;
  }

  box(center, [w, h, d], tone = 1) {
    return this.section(2, center, [[-d / 2, w / 2, h / 2, 0], [d / 2, w / 2, h / 2, 0]], tone);
  }

  beam(from, to, radius, tone = 1, sides = 5) {
    const along = new Vector3(...to).sub(new Vector3(...from)).normalize();
    const u = new Vector3(...(Math.abs(along.y) > .94 ? [1, 0, 0] : [0, 1, 0])).cross(along).normalize();
    const v = along.clone().cross(u);
    const ring = center => Array.from({ length: sides }, (_, i) => {
      const a = i * Math.PI * 2 / sides;
      return new Vector3(...center).addScaledVector(u, radius * Math.cos(a))
        .addScaledVector(v, radius * Math.sin(a)).toArray();
    });
    const start = ring(from), end = ring(to);
    for (let i = 0; i < sides; ++i) {
      const j = (i + 1) % sides;
      this.face([start[i], start[j], end[j], end[i]], tone);
    }
    return this.face(start.reverse(), tone).face(end, tone);
  }

  section(axis, center, rows, tone = 1) {
    return this.sweep(axis, center, rows.map(([offset, u, v, clip, shade]) => [offset, clip ? [
      [-u + clip, -v], [u - clip, -v], [u, -v + clip], [u, v - clip],
      [u - clip, v], [-u + clip, v], [-u, v - clip], [-u, -v + clip],
    ] : [[-u, -v], [u, -v], [u, v], [-u, v]], shade]), tone);
  }

  radial(axis, center, rows, sides = 12, tone = 1) {
    return this.sweep(axis, center, rows.map(([offset, r, shade]) => [offset,
      Array.from({ length: sides }, (_, i) => {
        const a = i * Math.PI * 2 / sides;
        return [Math.cos(a) * r, Math.sin(a) * r];
      }), shade]), tone);
  }

  replace(doc, name) {
    // The new pressings are cosmetic. Preserve the source as the collision
    // and aim cage even when a new panel crosses the gameplay slice.
    const asset = doc.getRoot().getAsset();
    asset.extras = { ...asset.extras, eskCollisionSource: 'original-kit' };
    return this.writeTo(doc, name);
  }

  writeTo(doc, name, index) {
    const { node, prim } = target(doc, name, index);
    const local = new Matrix4().fromArray(node.getWorldMatrix()).invert();
    const normal = new Matrix3().getNormalMatrix(local);
    const pos = new Float32Array(this.positions), nor = new Float32Array(this.normals);
    const v = new Vector3();
    for (let i = 0; i < pos.length; i += 3) {
      v.fromArray(pos, i).applyMatrix4(local).toArray(pos, i);
      v.fromArray(nor, i).applyNormalMatrix(normal).toArray(nor, i);
    }
    if (!pos.length || !pos.every(Number.isFinite)) throw new Error('Invalid press at ' + name);
    write(doc, prim, 'POSITION', 'VEC3', pos);
    write(doc, prim, 'NORMAL', 'VEC3', nor);
    write(doc, prim, 'COLOR_0', 'VEC3', new Uint8Array(this.colors));
    write(doc, prim, 'TEXCOORD_0', 'VEC2', new Float32Array(this.uvs));
    const Index = pos.length / 3 > 65535 ? Uint32Array : Uint16Array;
    write(doc, prim, 'indices', 'SCALAR', new Index(this.indices));
    return this;
  }
}
