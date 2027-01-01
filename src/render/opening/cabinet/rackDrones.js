import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { wearDown } from '../thing/wear.js';

// Freeze the same drum pose as the near instances. Batch the supplied LODs by atlas.
// The director supplies the beams and lens centres independently of the hull.
export function distantDrones(root, level) {
  const groups = new Map();
  root.traverse(m => {
    if (!m.isMesh || !m.name.startsWith('LOD' + level + '_')) return;
    // At shoulder distance retain the separate brushed and dark steel responses.
    // Warning paint shares Armor's atlas and roughness.
    const key = level === 0 && m.material.map ? m.material.map.uuid + ':' + m.material.roughness : m.material.map;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  });
  return Array.from(groups.values(), pieces => {
    const material = pieces[0].material.map ? wearDown(pieces[0].material.clone()) :
      new T.MeshStandardMaterial({ emissive: 0x542507, roughness: .4 });
    return weldStock(pieces, material);
  });
}

export function weldStock(pieces, material = new T.MeshStandardMaterial()) {
  material.color.set(0xffffff);
  material.vertexColors = true;
  const geometry = mergeGeometries(pieces.map(m => {
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    const tint = m.material.color.clone();
    if (!m.material.map && m.material.emissive) {
      tint.add(m.material.emissive.clone().multiplyScalar(m.material.emissiveIntensity));
      if (tint.b > tint.r) tint.setHex(0xffdfa0);
    }
    const colors = new T.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3);
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, tint.r, tint.g, tint.b);
    for (const attr of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'uv'].includes(attr)) g.deleteAttribute(attr);
    }
    g.setAttribute('color', colors);
    return g;
  }));
  return { geometry, material };
}
