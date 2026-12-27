import * as THREE from 'three';

// Adjacent triangles in a cooked hull usually share a panel. Keep their
// original order so a ray through a seam and the mark it leaves agree.
// Each 24-triangle span adds 48 bytes on first contact and never touches UV
// or normal arrays, which flight can discard after upload. Bounds are doubles
// because normalized Int16 extrema can round inwards in a Float32 lookup.
export const PLATE_BLOCK = 3 * 24;
const blocks = new WeakMap();
const MIN_INDICES = 768;
export function plateBlocks(geometry) {
  const pos = geometry.attributes.position, index = geometry.index;
  if (!index || index.count < MIN_INDICES || geometry.drawRange.start % 3 !== 0 || !pos) return null;
  const source = pos.data || pos;
  const xyz = source.array, faces = index.array;
  if (!xyz?.length || !faces?.length || source.usage !== THREE.StaticDrawUsage
      || index.usage !== THREE.StaticDrawUsage || pos.itemSize !== 3 || index.itemSize !== 1 || index.normalized
      || !(xyz instanceof Int16Array && pos.normalized || xyz instanceof Float32Array && !pos.normalized)) return null;
  const stride = source.stride || 3, offset = pos.offset || 0;
  const previous = blocks.get(geometry);
  if (previous && previous.pos === pos && previous.index === index && previous.xyz === xyz && previous.faces === faces
      && previous.pv === source.version && previous.iv === index.version
      && previous.offset === offset && previous.stride === stride) return previous.bounds;
  const bounds = new Float64Array(6 * Math.ceil(index.count / PLATE_BLOCK));
  for (let i = 0, j = 0; i < index.count; i += PLATE_BLOCK, j += 6) {
    const end = Math.min(index.count, i + PLATE_BLOCK);
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let k = i; k < end; k++) {
      const at = faces[k] * stride + offset;
      const x = xyz[at], y = xyz[at + 1], z = xyz[at + 2];
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z);
      x1 = Math.max(x1, x); y1 = Math.max(y1, y); z1 = Math.max(z1, z);
    }
    bounds[j] = x0; bounds[j + 1] = y0; bounds[j + 2] = z0;
    bounds[j + 3] = x1; bounds[j + 4] = y1; bounds[j + 5] = z1;
  }
  if (pos.normalized) for (let i = 0; i < bounds.length; i++) bounds[i] = Math.max(-1, bounds[i] / 32767);
  blocks.set(geometry, { pos, index, xyz, faces, offset, stride, pv: source.version, iv: index.version, bounds });
  return bounds;
}

const inverse = new THREE.Matrix4(), ray = new THREE.Ray(), box = new THREE.Box3();
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), point = new THREE.Vector3();

// Scorch projection needs only the nearest point on this rigid plate. Leave
// custom raycasters, animated vertices and multi-material groups to Three.
export function closestPlateHit(mesh, cast, hits) {
  const geo = mesh.geometry, mat = mesh.material;
  if (!mat || Array.isArray(mat) || mesh.raycast !== THREE.Mesh.prototype.raycast
      || mesh.getVertexPosition !== THREE.Mesh.prototype.getVertexPosition || mesh.morphTargetInfluences
      || !geo?.index || geo.index.count < MIN_INDICES || geo.index.count % 3 !== 0
      || (Number.isFinite(geo.drawRange.count) && geo.drawRange.count % 3 !== 0)) return false;
  inverse.copy(mesh.matrixWorld).invert();
  ray.copy(cast.ray).applyMatrix4(inverse);
  if (geo.boundingBox && !ray.intersectsBox(geo.boundingBox)) return true;
  const bounds = plateBlocks(geo);
  if (!bounds) return false;
  const pos = geo.attributes.position, faces = geo.index.array;
  const back = mat.side === THREE.BackSide, cull = back || mat.side === THREE.FrontSide;
  const range = geo.drawRange, stop = Math.min(geo.index.count, range.start + range.count);
  let best = Infinity, hit;
  for (let i = Math.floor(range.start / PLATE_BLOCK); i * PLATE_BLOCK < stop; i++) {
    box.min.fromArray(bounds, 6 * i);
    box.max.fromArray(bounds, 6 * i + 3);
    if (!ray.intersectsBox(box)) continue;
    const end = Math.min(stop, (i + 1) * PLATE_BLOCK);
    for (let j = Math.max(range.start, i * PLATE_BLOCK); j + 2 < end; j += 3) {
      a.fromBufferAttribute(pos, faces[j]);
      b.fromBufferAttribute(pos, faces[j + 1]);
      c.fromBufferAttribute(pos, faces[j + 2]);
      if (!ray.intersectTriangle(back ? c : a, b, back ? a : c, cull, point)) continue;
      point.applyMatrix4(mesh.matrixWorld);
      const d = cast.ray.origin.distanceTo(point);
      if (d < cast.near || d > cast.far || d >= best) continue;
      best = d;
      (hit ||= new THREE.Vector3()).copy(point);
    }
  }
  if (hit) hits.push({ object: mesh, distance: best, point: hit });
  return true;
}
