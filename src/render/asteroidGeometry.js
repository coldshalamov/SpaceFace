// One shared mesh per geological variant. Preserve the unindexed triangle
// stream through face projection and crease generation. Only the final
// draw uses an index, so the same rock can feed the instance pool and the
// direct renderer without splitting a texture seam or a sharp edge.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  COMMON_ROCK_MATERIAL_ROLES,
  COMMON_ROCK_UV_TRANSFORMS,
  COMMON_ROCK_VARIANTS,
  commonRockRelief,
  familySilhouette as geologyFamilySilhouette,
  responseForSample,
} from './objectSpaceGeology.js';

// IcosahedronGeometry repeats corners across triangles. The unmodified
// sphere and its exact Float32 position groups are common to every skin.
const spheres = new Map();
function sphereTemplate(detail) {
  let template = spheres.get(detail);
  if (!template) {
    const sphere = new THREE.IcosahedronGeometry(1, detail);
    const position = sphere.attributes.position;
    const bits = new Uint32Array(position.array.buffer);
    const groups = new Map();
    for (let i = 0; i < position.count; i++) {
      const base = i * 3;
      const key = bits[base] + '/' + bits[base + 1] + '/' + bits[base + 2];
      const group = groups.get(key);
      if (group) group.push(i);
      else groups.set(key, [i]);
    }
    template = { sphere, corners: [...groups.values()] };
    spheres.set(detail, template);
  }
  return template;
}

// Each group was displaced once and shares its position, color and PBR
// response. Only normal and UV vary by face. Compare their stored bits,
// including signed zero. The order of the triangles is unchanged.
function indexRock(geometry, corners) {
  const { position, normal, uv } = geometry.attributes;
  const n = new Uint32Array(normal.array.buffer), t = new Uint32Array(uv.array.buffer);
  const Index = position.count > 65535 ? Uint32Array : Uint16Array;
  const index = new Index(position.count);
  const source = new Index(position.count);
  let count = 0;
  for (const group of corners) {
    const start = count;
    for (const i of group) {
      let j = start;
      while (j < count) {
        const k = source[j];
        if (t[i * 2] === t[k * 2] && t[i * 2 + 1] === t[k * 2 + 1]
            && n[i * 3] === n[k * 3] && n[i * 3 + 1] === n[k * 3 + 1]
            && n[i * 3 + 2] === n[k * 3 + 2]) break;
        j++;
      }
      if (j === count) source[count++] = i;
      index[i] = j;
    }
  }
  for (const [name, { array, itemSize }] of Object.entries(geometry.attributes)) {
    const packed = new Float32Array(count * itemSize);
    for (let i = 0, out = 0; i < count; i++) {
      const offset = source[i] * itemSize;
      for (let k = 0; k < itemSize; k++) packed[out++] = array[offset + k];
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(packed, itemSize));
  }
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

function applyBoxAsteroidUvs(geometry, scaleU, scaleV, followSurface) {
  const pos = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  if (!pos || !uv) return;
  const ax = new THREE.Vector3(), bx = new THREE.Vector3(), cx = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
  const verts = [ax, bx, cx];
  const n = followSurface && geometry.attributes.normal.array;
  for (let i = 0; i + 2 < pos.count; i += 3) {
    ax.fromBufferAttribute(pos, i);
    bx.fromBufferAttribute(pos, i + 1);
    cx.fromBufferAttribute(pos, i + 2);
    e1.subVectors(bx, ax);
    e2.subVectors(cx, ax);
    fn.crossVectors(e1, e2);
    let nx = Math.abs(fn.x), ny = Math.abs(fn.y), nz = Math.abs(fn.z);
    if (n) {
      // Follow the interpolated surface across small dents. Picking an axis
      // from every individual face cuts the grain on shallow triangle edges.
      // Keep steep faces on their own projection to bound foreshortening.
      const j = i * 3;
      const sx = Math.abs(n[j] + n[j+3] + n[j+6]);
      const sy = Math.abs(n[j+1] + n[j+4] + n[j+7]);
      const sz = Math.abs(n[j+2] + n[j+5] + n[j+8]);
      const aligned = sy >= sx && sy >= sz ? ny : sx >= sz ? nx : nz;
      if (aligned * aligned >= 0.25 * fn.lengthSq()) { nx = sx; ny = sy; nz = sz; }
    }
    for (let k = 0; k < 3; k++) {
      const p = verts[k];
      let uRaw, vRaw;
      if (ny >= nx && ny >= nz) {
        uRaw = p.x;
        vRaw = fn.y >= 0 ? -p.z : p.z;
      } else if (nx >= nz) {
        uRaw = fn.x >= 0 ? -p.z : p.z;
        vRaw = p.y;
      } else {
        uRaw = fn.z >= 0 ? p.x : -p.x;
        vRaw = p.y;
      }
      uv.setXY(i + k, uRaw * scaleU + 0.5, vRaw * scaleV + 0.5);
    }
  }
  uv.needsUpdate = true;
}

function transformCommonRockUvs(geometry, variantIdx) {
  const uv = geometry.getAttribute('uv');
  const transform = COMMON_ROCK_UV_TRANSFORMS[variantIdx];
  if (!uv || !transform) return null;
  const cosine = Math.cos(transform.rotation);
  const sine = Math.sin(transform.rotation);
  for (let index = 0; index < uv.count; index++) {
    const centeredU = uv.getX(index) - 0.5;
    const centeredV = uv.getY(index) - 0.5;
    const rotatedU = centeredU * cosine - centeredV * sine;
    const rotatedV = centeredU * sine + centeredV * cosine;
    uv.setXY(
      index,
      rotatedU * transform.scale[0] + 0.5 + transform.offset[0],
      rotatedV * transform.scale[1] + 0.5 + transform.offset[1],
    );
  }
  uv.needsUpdate = true;
  return transform;
}

export function buildAsteroidGeometry(typeId, def, variantIdx, rnd) {
  const { sphere, corners } = sphereTemplate(def.detail + 1);
  const geo = sphere.clone();
  // BufferGeometry.copy assigns userData by reference and upload stamps live there: without its
  // own record, stamping one shape marks every shape cut from this sphere as already uploaded.
  geo.userData = {};
  const pos = geo.attributes.position;
  const isCommonRock = typeId === 'ast_common_rock';
  const isIce = typeId === 'ast_icy';
  const colors = isCommonRock ? new Float32Array(pos.count * 3) : null;
  const geologyPbr = isCommonRock ? new Float32Array(pos.count * 4) : null;
  const dominantRoleCounts = { matrix: 0, fracture: 0, regolith: 0, ferrite: 0 };
  const responseRanges = {
    ao: [Infinity, -Infinity],
    roughness: [Infinity, -Infinity],
    metalness: [Infinity, -Infinity],
    normalStrength: [Infinity, -Infinity],
    silhouetteRadius: [Infinity, -Infinity],
  };
  const v = new THREE.Vector3();
  const surfaceNormal = new THREE.Vector3();
  // per-geometry random lattice offsets so each variant displaces differently but deterministically
  const ox = rnd() * 100, oy = rnd() * 100, oz = rnd() * 100;
  for (const group of corners) {
    v.fromBufferAttribute(pos, group[0]);
    // Micro-breakup stays subordinate to the object-space fracture planes and strata fields.
    surfaceNormal.copy(v).normalize();
    let d = 0, amp = 1, f = 1.7;
    for (let o = 0; o < 3; o++) {
      d += amp * Math.sin(surfaceNormal.x * f * 3.1 + ox)
        * Math.cos(surfaceNormal.y * f * 2.7 + oy)
        * Math.sin(surfaceNormal.z * f * 3.3 + oz);
      amp *= 0.5; f *= 2.0;
    }
    const { x, y, z } = surfaceNormal;
    const relief = isCommonRock ? commonRockRelief(x, y, z, variantIdx) : null;
    const silhouetteRadius = relief ? relief.radius : geologyFamilySilhouette(x, y, z, def.variant, variantIdx);
    const scale = relief
      ? silhouetteRadius + relief.displacement * 1.9 + def.displace * d * 0.16
      : silhouetteRadius + def.displace * d * 0.14;
    v.multiplyScalar(Math.max(0.5, scale));
    for (const i of group) pos.setXYZ(i, v.x, v.y, v.z);
    if (isCommonRock) {
      // Radial displacement leaves the sample direction unchanged.
      const response = responseForSample(relief.sample);
      for (const i of group) {
        colors.set(response.baseColor, i * 3);
        geologyPbr[i * 4] = response.ao;
        geologyPbr[i * 4 + 1] = response.roughness;
        geologyPbr[i * 4 + 2] = response.metalness;
        geologyPbr[i * 4 + 3] = response.normalStrength;
      }
      const weights = response.roleWeights;
      let dominant = 'matrix';
      for (const role in weights) if (weights[role] > weights[dominant]) dominant = role;
      dominantRoleCounts[dominant] += group.length;
      for (const field in responseRanges) {
        const range = responseRanges[field];
        const value = field === 'silhouetteRadius' ? silhouetteRadius : response[field];
        range[0] = Math.min(range[0], value);
        range[1] = Math.max(range[1], value);
      }
    }
  }
  if (colors) geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (geologyPbr) geo.setAttribute('sfGeologyPbr', new THREE.BufferAttribute(geologyPbr, 4));

  const family = def.variant === 'metal' || def.variant === 'crystal' || def.variant === 'exotic';
  // A chip inside a facet should not catch a separate specular rim on
  // every triangle. Keep the hard breaks between displaced fracture planes.
  const creaseDegrees = isCommonRock ? 38 : isIce ? 42 : def.variant === 'metal' ? 44
    : def.variant === 'crystal' ? 34 : family ? 32 : 38;
  const surfaced = toCreasedNormals(geo, THREE.MathUtils.degToRad(creaseDegrees));
  applyBoxAsteroidUvs(surfaced, isCommonRock ? 0.52 : family ? 0.25 : 0.5, isCommonRock ? 0.52 : 0.5, isCommonRock);
  const uvTransform = isCommonRock ? transformCommonRockUvs(surfaced, variantIdx) : null;
  surfaced.userData.spacefaceGeology = isCommonRock ? {
    schema: 'spaceface.commonRockGeology.v4',
    surfaceRevision: 'bedded-fracture-mineral-v6',
    variantIndex: variantIdx,
    variantName: COMMON_ROCK_VARIANTS[variantIdx].name,
    materialRoles: Object.keys(COMMON_ROCK_MATERIAL_ROLES),
    dominantRoleCounts,
    responseRanges,
    uvTransform,
    deterministic: true,
    pbrAttribute: 'sfGeologyPbr',
    pbrAttributeChannels: ['ao', 'roughness', 'metalness', 'normalStrength'],
    normalPolicy: `${creaseDegrees}-degree selective crease with smooth intra-plane normals`,
  } : {
    schema: 'spaceface.asteroidSurfaceNormals.v1',
    typeId,
    variantIndex: variantIdx,
    normalPolicy: `${creaseDegrees}-degree displaced-surface crease`,
    deterministic: true,
  };
  return indexRock(surfaced, corners);
}

const _astVA = new THREE.Vector3();
const _astVB = new THREE.Vector3();
const _astVC = new THREE.Vector3();
const _astCenter = new THREE.Vector3();
const _astNormal = new THREE.Vector3();
const _astTangent = new THREE.Vector3();
const _astBitangent = new THREE.Vector3();
const _astEdgeA = new THREE.Vector3();
const _astEdgeB = new THREE.Vector3();
const _astEdgeC = new THREE.Vector3();
const _astEdgeTmp = new THREE.Vector3();
const _astUp = new THREE.Vector3(0, 1, 0);

function sampleAsteroidSurfaceFace(geo, faceIndex, frame = true) {
  const pos = geo.getAttribute('position');
  const idx = geo.getIndex();
  const base = faceIndex * 3;
  _astVA.fromBufferAttribute(pos, idx.getX(base));
  _astVB.fromBufferAttribute(pos, idx.getX(base + 1));
  _astVC.fromBufferAttribute(pos, idx.getX(base + 2));
  _astCenter.copy(_astVA).add(_astVB).add(_astVC).multiplyScalar(1 / 3);
  _astEdgeA.subVectors(_astVB, _astVA);
  _astNormal.crossVectors(_astEdgeA, _astEdgeTmp.subVectors(_astVC, _astVA)).normalize();
  if (_astNormal.dot(_astCenter) < 0) _astNormal.negate();
  if (!frame) return;
  _astEdgeB.subVectors(_astVC, _astVB);
  _astEdgeC.subVectors(_astVA, _astVC);
  const lenA = _astEdgeA.lengthSq(), lenB = _astEdgeB.lengthSq(), lenC = _astEdgeC.lengthSq();
  const longest = lenC > Math.max(lenA, lenB) ? _astEdgeC : lenB > lenA ? _astEdgeB : _astEdgeA;
  _astTangent.copy(longest).normalize();
  _astBitangent.crossVectors(_astTangent, _astNormal).normalize();
  // Re-orthogonalize tangent against normal in case of tiny numerical drift.
  _astTangent.crossVectors(_astNormal, _astBitangent).normalize();
}

// Cluster selection probes 84 candidates per host. Cache the outward face
// normal on first use. Only the three winning faces need a tangent frame.
const crystalNormals = new WeakMap();
const offset = new THREE.Vector3();
const crystalFrame = new THREE.Matrix4();
function pickCrystalClusterFaces(geo, count, rnd) {
  const faceCount = geo.index.count / 3;
  // Prefer distinct azimuth sectors with upward/equatorial facing so crystal clusters always read
  // cleanly from the top-down gameplay camera as well as when tumbling.
  const chosen = [];
  let normals = crystalNormals.get(geo);
  if (!normals) {
    normals = new Float64Array(faceCount * 3);
    crystalNormals.set(geo, normals);
  }
  const baseYaw = rnd() * Math.PI * 2;
  for (let slot = 0; slot < count; slot++) {
    const targetYaw = baseYaw + (slot * (Math.PI * 2)) / count;
    const tx = Math.cos(targetYaw), tz = Math.sin(targetYaw);
    let bestFace = -1, bestScore = -Infinity;
    for (let k = 0; k < 28; k++) {
      const f = Math.floor(rnd() * faceCount);
      if (chosen.includes(f)) continue;
      const base = f * 3;
      if (!(normals[base] || normals[base + 1] || normals[base + 2])) {
        sampleAsteroidSurfaceFace(geo, f, false);
        _astNormal.toArray(normals, base);
      }
      const horiz = normals[base] * tx + normals[base + 2] * tz;
      const upBias = normals[base + 1] * (slot < 2 ? 1.1 : 0.45);
      const score = horiz + upBias;
      if (score > bestScore) { bestScore = score; bestFace = f; }
    }
    if (bestFace >= 0) chosen.push(bestFace);
  }
  return chosen;
}

export function addCrystalClusters(g, geo, R, rnd, shardGeo, shardMat, isExotic) {
  const perCluster = isExotic ? 3 : 4;
  const anchorFaces = pickCrystalClusterFaces(geo, 3, rnd);
  for (let c = 0; c < anchorFaces.length; c++) {
    sampleAsteroidSurfaceFace(geo, anchorFaces[c]);
    // The longest edge of the host facet is the cleavage line. Exotic
    // mineral grows in a fan along it. Common crystal grows in a rosette.
    if (isExotic) crystalFrame.makeBasis(_astTangent, _astNormal, _astBitangent);
    for (let j = 0; j < perCluster; j++) {
      const shard = new THREE.Mesh(shardGeo, shardMat);
      const lead = j === 0;
      const baseScale = lead
        ? ((isExotic ? 0.92 : 1.02) + rnd() * 0.32)
        : ((isExotic ? 0.55 : 0.62) + rnd() * 0.36);
      const spread = lead ? 0 : (0.07 + rnd() * 0.08);
      const turn = rnd() * .8;
      const ang = j * 2.15 + turn;
      const side = j === 1 ? -1 : 1;
      const cosine = isExotic ? side : Math.cos(ang);
      const sine = isExotic ? .17 * (turn - .4) : Math.sin(ang);
      const t = _astTangent, b = _astBitangent;
      offset.set(
        t.x * cosine * spread + b.x * sine * spread,
        t.y * cosine * spread + b.y * sine * spread,
        t.z * cosine * spread + b.z * sine * spread,
      );
      shard.position.copy(_astCenter).add(offset)
        .addScaledVector(_astNormal, -0.04 * baseScale)
        .multiplyScalar(R);
      const pitch = rnd() - .5, cant = rnd() - .5;
      if (isExotic) {
        shard.quaternion.setFromRotationMatrix(crystalFrame);
        shard.rotateX(pitch * .14);
        shard.rotateZ(cant * .14 - (lead ? 0 : side * .43));
      } else {
        shard.quaternion.setFromUnitVectors(_astUp, _astNormal);
        const splay = lead ? .22 : .58;
        shard.rotateX(pitch * splay);
        shard.rotateZ(cant * splay);
      }
      shard.scale.set(
        R * baseScale * (isExotic ? 0.83 : 0.86),
        R * baseScale * (isExotic ? 2.05 : 1.78),
        R * baseScale * (isExotic ? 0.41 : 0.86),
      );
      shard.userData.spacefaceTags = { greeble: true };
      shard.userData.asteroidInstanceDetail = true;
      g.add(shard);
    }
  }
}
