// The Ashline flight packages carry a full rig and three grades of the
// same airframe. A spent fighter needs its outline, fittings and paint,
// but the bay no longer needs to draw the live motor, lamps or antennas.
// Use the lighter authored plates, tear a bite through the rig and fold
// the edges into the light. Keep sockets, motion and the original fitter.
import { BufferAttribute, BufferGeometry } from 'three';
import { exposeKeel } from './ashlineSpars.js';

// One breach in ship coordinates per class. +X is the nose, +Y is up.
// Scale and handedness put every panel into the same fracture frame.
// Its origin is buried in the keel. The mouth opens in local +Z.
const dart = [1.49, 0.08, -0.55, 7.8, 1];
const rig = [-1.52, 0.08, 0.46, 8.2, -1];
const lode = [-2.45, 0.78, 0.84, 10.8, -1];
const cuts = new Map([
  ['SF_WHOLESHIP_ASHLINE_DART', dart],
  ['SF_WHOLESHIP_ASHLINE_DART_CHOIR', dart],
  ['SF_WHOLESHIP_ASHLINE_RIG', rig],
  ['SF_WHOLESHIP_ASHLINE_RIG_QUIET', rig],
  ['SF_WHOLESHIP_ASHLINE_RIG_HOOK', [0.83, 0.44, -0.28, 8.5, 1]],
  ['SF_WHOLESHIP_ASHLINE_LODE', lode],
  ['SF_WHOLESHIP_ASHLINE_LODE_VAEL', lode],
]);

// Only these direct children of MOTION_HULL_CORE are structural. The
// other branches contain the working navigation, signal and jet fittings.
const keepPlate = /^LOD2_MOTION_HULL_CORE_(Hull|Mechanical(?:Dark)?|Armor|BrushedMetal|Livery|CANOPY|Warning)$/;
const formed = new WeakMap();

// Called on the detached body after its fit is fixed and before its GPU
// admission. Stop between plates on a cold package, never during a draw.
export function* foldWreckSteps(group, assetId) {
  const cut = cuts.get(assetId);
  if (!cut) return false;
  const retained = [], spent = [];
  let shell = false, chassis = false;
  group.traverse(part => {
    if (!part.isMesh || !/^LOD[0-2]_/.test(part.name)) return;
    if (!keepPlate.test(part.name) || part.parent.name !== 'MOTION_HULL_CORE') {
      spent.push(part);
      return;
    }
    retained.push(part);
    shell ||= part.name.endsWith('_Hull');
    chassis ||= part.name.endsWith('_Mechanical');
  });
  // A different release or a partial decode must still draw a complete
  // authored body. Never consume an instance or mutate the source buffers.
  if (!shell || !chassis || retained.some(part => !canForm(part))) return false;
  const [x, y, z, scale, side] = cut;
  for (const part of retained) {
    const cold = !formed.has(part.geometry);
    part.geometry = formPlate(part, cut, assetId);
    part.position.set(x, y, z);
    part.rotation.set(0, side < 0 ? Math.PI : 0, 0);
    part.scale.setScalar(scale);
    part.updateMatrix();
    part.visible = part.geometry.index.count > 0;
    if (cold) yield;
  }
  // The package owns the live resources. Leave the motion hierarchy and
  // sockets alone, detach the inert render leaves from this instance only.
  for (const part of spent) {
    if (!part.children.length) part.removeFromParent();
    else part.visible = false;
  }
  return true;
}

const lanes = { position: 3, normal: 3, tangent: 4, color: 3, uv: 2, sfHullPosition: 3 };
function canForm({ geometry: g, quaternion, scale }) {
  if (!g?.index || !g.attributes.normal || !g.attributes.position
      || Math.abs(quaternion.w) < 0.999999 || !(scale.x > 0)
      || Math.abs(scale.x - scale.y) + Math.abs(scale.x - scale.z) > 0.0001) return false;
  if (formed.has(g)) return true;
  return g.index.array?.byteLength > 0 && Object.entries(g.attributes).every(([name, a]) =>
    a.array?.byteLength > 0 && (a.itemSize === lanes[name] || (name === 'sfHullPosition' && a.itemSize === 4))
    && a.count === g.attributes.position.count);
}

// Clip a triangle against two oblique planes. Emit the exterior of the
// first plane, then the exterior of the second from the remaining polygon.
// This keeps the two cheeks disjoint even for a face crossing the keel.
function formPlate(part, [cx, cy, cz, scale, side], family) {
  const source = part.geometry;
  if (formed.has(source)) return formed.get(source);
  const geo = new BufferGeometry();
  const columns = [], values = {};
  for (const [name, attr] of Object.entries(source.attributes)) {
    const a = values[name] = [];
    columns.push({ size: attr.itemSize, a });
    for (let j = 0; j < attr.count; ++j) {
      a.push(attr.getX(j));
      if (attr.itemSize > 1) a.push(attr.getY(j));
      if (attr.itemSize > 2) a.push(attr.getZ(j));
      if (attr.itemSize > 3) a.push(attr.getW(j));
    }
  }
  const p = values.position, n = values.normal, t = values.tangent;
  const count = p.length / 3, left = [], right = [];
  const indices = [], seams = [];
  const size = part.scale.x;
  for (let i = 0; i < count; i++) {
    const j = i * 3;
    const x = p[j] = side * (p[j] * size + part.position.x - cx) / scale;
    const y = p[j+1] = (p[j+1] * size + part.position.y - cy) / scale;
    const z = p[j+2] = side * (p[j+2] * size + part.position.z - cz) / scale;
    n[j] *= side; n[j+2] *= side;
    if (t) { t[i*4] *= side; t[i*4+2] *= side; }
    // This equation is also the heat source in sfWreckSeam.
    const along = x + 0.17 * z - 0.13 * y;
    left.push(0.34 * z + along);
    right.push(0.34 * z - along);
  }

  function lerp(a, b, u) {
    const at = left.length;
    for (const { size, a: data } of columns) for (let k = 0; k < size; ++k) {
      const x = data[a * size + k];
      data.push(x + u * (data[b * size + k] - x));
    }
    left.push(left[a] + u * (left[b] - left[a]));
    right.push(right[a] + u * (right[b] - right[a]));
    return at;
  }
  function cut(verts, plane) {
    const keep = [], rest = [];
    let a = verts[verts.length - 1];
    for (const b of verts) {
      if ((plane[a] > 0) !== (plane[b] > 0)) {
        const j = lerp(a, b, plane[a] / (plane[a] - plane[b]));
        keep.push(j); rest.push(j);
      }
      (plane[b] > 0 ? rest : keep).push(b);
      a = b;
    }
    for (let k = 2; k < keep.length; ++k) indices.push(keep[0], keep[k-1], keep[k]);
    return rest;
  }
  const src = source.index;
  for (let i = 0; i < src.count; i += 3) {
    const a = src.getX(i), b = src.getX(i+1), c = src.getX(i+2);
    if ((left[a] <= 0 && left[b] <= 0 && left[c] <= 0)
      || (right[a] <= 0 && right[b] <= 0 && right[c] <= 0)
      || (p[3*a+2] <= 0 && p[3*b+2] <= 0 && p[3*c+2] <= 0)) {
      indices.push(a, b, c);
      continue;
    }
    if (left[a] > 0 && left[b] > 0 && left[c] > 0 && right[a] > 0 && right[b] > 0 && right[c] > 0) continue;
    const hole = cut(cut([a,b,c], left), right);
    let first = hole[hole.length-1];
    for (const last of hole) {
      if (Math.abs(left[first]) + Math.abs(left[last]) < 1e-6) seams.push(first, last, 1);
      if (Math.abs(right[first]) + Math.abs(right[last]) < 1e-6) seams.push(first, last, -1);
      first = last;
    }
  }

  // Buckle the sill on the two sides in opposite directions. Work in
  // common plate space so the spars, bevels and stamped skin fold together.
  for (let i = 0; i < left.length; i++) {
    const j = i * 3, y = p[j+1], z = p[j+2];
    if (z < -0.055) continue;
    const d = Math.max(-left[i], -right[i], 0);
    const force = Math.max(0, 1 - d * 6.2) * Math.min(1, (z + 0.055) * 8);
    if (force === 0) continue;
    const lip = left[i] < right[i] ? -1 : 1;
    const wrinkle = Math.sin(z * 84 - y * 53) * Math.cos(z * 39 + y * 71);
    p[j] += force * (lip * (-0.005 + wrinkle * 0.034) + 0.036 * Math.sin(z * 34 + y * 8));
    p[j+1] += force * (lip * 0.045 + 0.034 * wrinkle + 0.065 * z);
    p[j+2] += force * wrinkle * 0.019;
  }

  // Fold the freshly exposed edges back into the opening. Each ripped
  // flange is real metal, dark on the return and catching light on the lip.
  for (let i = 0; i < seams.length; i += 3) {
    const a = seams[i], b = seams[i+1], sign = seams[i+2];
    const reach = Math.min(0.048, 0.14 * (p[3*a+2] + p[3*b+2]));
    if (reach < 0.003) continue;
    const j = lerp(a, b, 0.48);
    const k = 3*j;
    const flare = 0.55 + 0.45 * Math.sin(171 * p[k+2] + 96 * p[k+1]);
    p[k] += sign * (0.28 + 0.62 * flare) * reach;
    p[k+1] += (p[k+1] >= 0 ? -1 : 1) * (0.012 + 0.038 * flare);
    p[k+2] += (flare - 0.48) * reach;
    indices.push(a,b,j);
  }
  if (part.name.endsWith('_Mechanical')) exposeKeel(values, indices, family, source.attributes.sfHullPosition?.itemSize);
  for (const [name, data] of Object.entries(values)) {
    geo.setAttribute(name, new BufferAttribute(Float32Array.from(data), source.attributes[name].itemSize));
  }
  geo.setIndex(indices);
  // Restore the authors' normals on undamaged panels. Reorient the cut
  // and the twisted sill so the worklights run along their new edges.
  geo.computeVertexNormals();
  const normals = geo.attributes.normal.array, tangents = geo.attributes.tangent?.array;
  for (let i = 0; i < left.length; i++) {
    const j = 3*i;
    if (i < count && (p[j+2] < -0.055 || Math.min(left[i], right[i]) < -0.175)) {
      normals[j] = n[j]; normals[j+1] = n[j+1]; normals[j+2] = n[j+2];
    } else if (tangents) {
      const k = 4*i;
      const dot = normals[j]*t[k] + normals[j+1]*t[k+1] + normals[j+2]*t[k+2];
      const x = t[k] - normals[j]*dot, y = t[k+1] - normals[j+1]*dot, z = t[k+2] - normals[j+2]*dot;
      const len = Math.sqrt(x*x + y*y + z*z) || 1;
      tangents[k] = x/len; tangents[k+1] = y/len; tangents[k+2] = z/len;
    }
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  // One plate per resident source, shared even when a ready wreck gets
  // a private livery. Retire its GPU buffers with the source generation.
  geo.userData.spacefaceSharedAsset = true;
  formed.set(source, geo);
  source.addEventListener('dispose', function retire() {
    source.removeEventListener('dispose', retire);
    formed.delete(source);
    geo.dispose();
  });
  return geo;
}
