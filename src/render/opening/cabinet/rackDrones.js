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

// Keep closed sections and the original bit. Collapsing the separate armour
// plates into one atlas smears paint across seams and leaves holes in the back.
export function morningTin(root, far) {
  const pieces = [];
  root.traverse(m => {
    if (!m.isMesh || !m.name.startsWith('LOD2_')) return;
    if (m.name.includes('_DRUM_') || (!far && m.name === 'LOD2_Mechanical')) pieces.push(m);
  });
  const anchor = new T.Matrix4().makeTranslation(-2.035,-.6,0);
  function add(geometry, color) {
    pieces.push({ geometry, material: { color: new T.Color(color) }, matrixWorld: anchor });
  }
  const paint = 0xd55317, iron = 0x373536, alloy = 0xa69b86;
  function slab(x,y,z,l,h,d,color) {
    add(new T.BoxGeometry(l,h,d).translate(x,y,z),color);
  }
  function round(x,y,z,r,l,color) {
    add(new T.CylinderGeometry(r,r,l,far ? 6 : 10).rotateZ(Math.PI/2).translate(x,y,z),color);
  }
  const section = new T.Shape([[-.24,.18],[2.68,.18],[2.97,.48],[2.71,.94],
    [2.36,1.06],[.06,1.06],[-.24,.84]].map(p => new T.Vector2(...p)));
  add(new T.ExtrudeGeometry(section,{depth:1.63,bevelEnabled:false}).translate(0,0,-.815),paint);
  slab(1.26,.12,0,2.91,.26,1.48,iron);
  slab(1.21,1.08,0,1.78,.08,1.12,iron);
  for (const s of [-1,1]) {
    round(.91,.52,s*.96,.24,2.27,iron);
    round(-.09,.52,s*.96,.26,.22,paint);
    if (!far) {
      round(1.69,.52,s*.96,.25,.17,alloy);
      slab(1.12,.78,s*.98,1.96,.12,.31,paint);
      slab(.28,.39,s*.93,.11,.86,.46,iron);
    }
  }
  if (!far) for (let i=0; i<8; i++) slab(.52+i*.19,1.14,0,.072,.045,1.06,alloy);
  round(3,.45,0,.41,1,iron);
  round(3.28,.45,0,.46,.24,paint);
  slab(2.67,1.17,0,.28,.51,.26,iron);
  round(2.67,1.46,0,.3,.25,iron);
  round(2.81,1.46,0,.23,.05,new T.Color(4,3.5,2.4));
  return weldStock(pieces,new T.MeshStandardMaterial({roughness:.68,metalness:.32}));
}
