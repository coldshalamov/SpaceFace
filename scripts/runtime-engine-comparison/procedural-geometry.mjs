// Deterministic mesh capture for production procedural asteroid / optic-cell bodies.
// The tape carries the generated triangles, not a substitute primitive. Geometry math
// mirrors visualFactory's bounded asteroid pool because that factory is renderer-owned
// and cannot be imported headlessly once canvas materials enter the path.

import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  displacementScalar as geologyDisplacement,
  familySilhouette as geologyFamilySilhouette,
  silhouetteRadius as geologySilhouetteRadius,
  surfaceResponse as geologySurfaceResponse,
} from '../../src/render/objectSpaceGeology.js';

const AST_TYPES = Object.freeze({
  ast_common_rock: { color: 0xffffff, rough: 0.88, metal: 0.02, detail: 4, displace: 0.24, variant: 'rock' },
  ast_metallic: { color: 0x56606c, rough: 0.86, metal: 0.06, detail: 4, displace: 0.22, variant: 'metal' },
  ast_icy: { color: 0x8fd8f0, rough: 0.46, metal: 0.00, detail: 4, displace: 0.18, variant: 'ice' },
  ast_crystalline: { color: 0x3b3448, rough: 0.84, metal: 0.04, detail: 4, displace: 0.24, variant: 'crystal' },
  ast_gas_cloud: { color: 0x2f433e, rough: 0.92, metal: 0.00, detail: 3, displace: 0.22, variant: 'gas' },
  ast_rare_exotic: { color: 0x2a2434, rough: 0.84, metal: 0.06, detail: 4, displace: 0.24, variant: 'exotic' },
});
const CANONICAL = Object.freeze({
  ast_rock: 'ast_common_rock',
  ast_rescue_rock: 'ast_common_rock',
  ast_rescue_wall: 'ast_common_rock',
  asteroid: 'ast_common_rock',
});

function mulberryLite(seed) {
  let a = (seed >>> 0) || 1;
  return function rnd() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashLifeId(id) {
  let h = 2166136261;
  const s = String(id);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function asteroidVariantForEntity(entity) {
  return hashLifeId(entity?.id) % 5;
}

export function canonicalAsteroidType(typeId) {
  const id = typeId || 'ast_common_rock';
  return AST_TYPES[id] ? id : CANONICAL[id] || 'ast_common_rock';
}

function float32Base64(array) {
  return Buffer.from(array.buffer, array.byteOffset, array.byteLength).toString('base64');
}

function uint32Base64(array) {
  return Buffer.from(array.buffer, array.byteOffset, array.byteLength).toString('base64');
}

function serializeGeometry(geometry) {
  const out = {
    format: 'spaceface.mesh.f32.v1',
    positions: float32Base64(geometry.attributes.position.array),
    normals: geometry.attributes.normal ? float32Base64(geometry.attributes.normal.array) : null,
    colors: geometry.attributes.color ? float32Base64(geometry.attributes.color.array) : null,
    indices: geometry.index ? uint32Base64(geometry.index.array) : null,
    vertexCount: geometry.attributes.position.count,
  };
  geometry.dispose?.();
  return out;
}

function displacedAsteroidGeometry(typeId, variantIdx) {
  const canonical = canonicalAsteroidType(typeId);
  const def = AST_TYPES[canonical] || AST_TYPES.ast_common_rock;
  const geo = new THREE.IcosahedronGeometry(1, def.detail + 1);
  const pos = geo.attributes.position;
  const normal = geo.attributes.normal;
  const isCommonRock = canonical === 'ast_common_rock';
  const isIce = canonical === 'ast_icy';
  const colors = isCommonRock ? new Float32Array(pos.count * 3) : null;
  const v = new THREE.Vector3();
  const surfaceNormal = new THREE.Vector3();
  const rnd = mulberryLite(hashLifeId(canonical) + variantIdx * 911);
  const ox = rnd() * 100;
  const oy = rnd() * 100;
  const oz = rnd() * 100;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    surfaceNormal.copy(v).normalize();
    let d = 0;
    let amp = 1;
    let f = 1.7;
    for (let o = 0; o < 3; o++) {
      d += amp * Math.sin(surfaceNormal.x * f * 3.1 + ox)
        * Math.cos(surfaceNormal.y * f * 2.7 + oy)
        * Math.sin(surfaceNormal.z * f * 3.3 + oz);
      amp *= 0.5;
      f *= 2.0;
    }
    const silhouetteRadius = isCommonRock
      ? geologySilhouetteRadius(surfaceNormal.x, surfaceNormal.y, surfaceNormal.z, variantIdx)
      : geologyFamilySilhouette(surfaceNormal.x, surfaceNormal.y, surfaceNormal.z, def.variant, variantIdx);
    const scale = isCommonRock
      ? silhouetteRadius
        + geologyDisplacement(surfaceNormal.x, surfaceNormal.y, surfaceNormal.z, variantIdx) * 1.9
        + def.displace * d * 0.16
      : silhouetteRadius + def.displace * d * 0.14;
    v.multiplyScalar(Math.max(0.5, scale));
    pos.setXYZ(i, v.x, v.y, v.z);
    surfaceNormal.copy(v).normalize();
    normal.setXYZ(i, surfaceNormal.x, surfaceNormal.y, surfaceNormal.z);
    if (isCommonRock) {
      const response = geologySurfaceResponse(surfaceNormal.x, surfaceNormal.y, surfaceNormal.z, variantIdx);
      colors[i * 3] = response.baseColor[0];
      colors[i * 3 + 1] = response.baseColor[1];
      colors[i * 3 + 2] = response.baseColor[2];
    }
  }
  normal.needsUpdate = true;
  if (colors) geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const creaseDegrees = isCommonRock ? 34 : isIce ? 30
    : (def.variant === 'metal' || def.variant === 'exotic' ? 32 : def.variant === 'crystal' ? 34 : 38);
  const surfaced = toCreasedNormals(geo, THREE.MathUtils.degToRad(creaseDegrees));
  surfaced.computeVertexNormals();
  surfaced.computeBoundingSphere();
  return surfaced;
}

function opticMirrorGeometry() {
  const geo = new THREE.IcosahedronGeometry(1, 4);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const r = geologyFamilySilhouette(v.x, v.y, v.z, 'optic_mirror', 0);
    pos.setXYZ(i, v.x * r, v.y * r, v.z * r);
  }
  const surfaced = toCreasedNormals(geo, THREE.MathUtils.degToRad(20));
  surfaced.computeBoundingSphere();
  return surfaced;
}

function opticPrismGeometry() {
  const geo = new THREE.OctahedronGeometry(1, 0);
  geo.scale(0.78, 1.42, 0.78);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export function opticCellKind(entity) {
  const data = entity?.data || {};
  if (data.fieldId && !data.opticStructureId) return null;
  return ['stone', 'metal', 'diamond', 'spent'].includes(data.opticMaterial) ? data.opticMaterial : null;
}

const COMMON_BASE = {
  stone: { color: '#778390', roughness: 0.97, metalness: 0.02, vertexColors: true },
  metal: { color: '#4a5664', roughness: 0.36, metalness: 0.78, emissive: '#080e16', emissiveIntensity: 0.05 },
  diamond: { color: '#ecfaff', roughness: 0.05, metalness: 0, opacity: 0.7, transparent: true, emissive: '#8fd8ff', emissiveIntensity: 0.16 },
  spent: { color: '#222c37', roughness: 0.46, metalness: 0, opacity: 0.88, transparent: true, emissive: '#0a141c', emissiveIntensity: 0.05 },
};


function opticInclusionDetail(entity, optic) {
  const rnd = mulberryLite(hashLifeId(entity?.id) ^ 0x9c17);
  const rows = [];
  for (let i = 0; i < 5; i++) {
    const a = rnd() * Math.PI * 2;
    const rr = 0.15 + rnd() * 0.32;
    rows.push({
      x: Math.cos(a) * rr * 0.62,
      y: (rnd() - 0.42) * 0.9,
      z: Math.sin(a) * rr * 0.62,
      scale: 0.7 + rnd() * 0.8,
      rx: rnd() * Math.PI,
      ry: rnd() * Math.PI,
      rz: rnd() * Math.PI,
    });
  }
  return { kind: 'optic-inclusions', live: optic === 'diamond', rows };
}

const BAKED_MESH_CACHE = new Map();

export function asteroidVisual(entity) {
  const data = entity?.data || {};
  const canonical = canonicalAsteroidType(data.typeId);
  const variant = asteroidVariantForEntity(entity);
  const optic = opticCellKind(entity);
  const meshKey = optic === 'metal' ? 'optic-metal'
    : optic === 'diamond' || optic === 'spent' ? `optic-${optic}`
    : optic === 'stone' ? `optic-stone-${variant}` : `${canonical}-${variant}`;
  const cacheKey = `${meshKey}:${data.tint || 'plain'}`;
  let baked = BAKED_MESH_CACHE.get(cacheKey);
  if (!baked) {
    let geometry;
    let material;
    if (optic === 'metal') {
      geometry = opticMirrorGeometry();
      material = COMMON_BASE.metal;
    } else if (optic === 'diamond' || optic === 'spent') {
      geometry = opticPrismGeometry();
      material = COMMON_BASE[optic];
    } else {
      geometry = displacedAsteroidGeometry(canonical, variant);
      material = optic === 'stone'
        ? COMMON_BASE.stone
        : {
          color: typeof data.tint === 'number' ? `#${data.tint.toString(16).padStart(6, '0')}` : '#a7a094',
          roughness: AST_TYPES[canonical].rough,
          metalness: AST_TYPES[canonical].metal,
          vertexColors: canonical === 'ast_common_rock',
        };
    }
    baked = { mesh: serializeGeometry(geometry), material };
    BAKED_MESH_CACHE.set(cacheKey, baked);
  }
  const identity = { meshKey, optic, canonical, variant, tint: data.tint || null };
  return {
    identity,
    mesh: baked.mesh,
    material: baked.material,
    detail: optic === 'diamond' || optic === 'spent'
      ? opticInclusionDetail(entity, optic)
      : null,
    notes: optic
      ? ['exact production triangle capture; Godot slice carries body material constants but not the production custom shader/texture stack']
      : ['exact production displaced triangle capture; production texture/custom geology shader is a recorded parity mismatch'],
  };
}
