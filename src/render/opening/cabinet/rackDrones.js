import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Freeze the same drum pose as the near instances. Batch the supplied LODs by atlas.
// The director supplies the beams and lens centres independently of the hull.
export function distantDrones(root, level) {
  const groups = new Map();
  root.traverse(m => {
    if (!m.isMesh || !m.name.startsWith('LOD' + level + '_')) return;
    const key = m.material.map;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  });
  const result = [];
  for (const [map, pieces] of groups) {
    const material = map ? pieces[0].material.clone() : new T.MeshStandardMaterial();
    material.color.set(0xffffff);
    material.vertexColors = true;
    const geometry = mergeGeometries(pieces.map(m => {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(m.matrixWorld);
      const tint = m.material.color.clone();
      if (!map) tint.add(m.material.emissive.clone().multiplyScalar(m.material.emissiveIntensity));
      const colors = new T.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3);
      for (let i = 0; i < colors.count; i++) colors.setXYZ(i, tint.r, tint.g, tint.b);
      for (const attr of Object.keys(g.attributes)) {
        if (!['position', 'normal', 'uv'].includes(attr)) g.deleteAttribute(attr);
      }
      g.setAttribute('color', colors);
      return g;
    }));
    result.push({ geometry, material });
  }
  return result;
}
