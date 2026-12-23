// Optic lattice cell presentation — the visual half of the optic grammar
// (build_map §24 "the picture and the sound"). A lattice cell is an ordinary
// asteroid entity whose data.opticMaterial names its role. The stand-in was a
// flat tint on the shared asteroid material; this module replaces it with four
// physically distinct bodies a stranger can name before firing:
//
//   stone   — matte absorber rock on the shared common-rock PBR surface
//             (configureCommonRockPbr via registerCommonRockPbrConfigure):
//             same maps, geology response and albedo floor as ordinary rocks,
//             high roughness, near-zero metalness, plus a static scorch darkening.
//             It reads as dead mass — the thing that EATS bolts. Keeps the
//             displaced common-rock silhouette.
//   metal   — a mirror: clean-cut icosahedron facets, full metalness, low
//             roughness, high environment response. Bright moving speculars off
//             the PMREM rig say "this reflects". No ore veins — veins are the
//             valuable-mineral language, not the mirror language.
//   diamond — a clear prism: an authored beveled hexagonal crystal (custom
//             BufferGeometry, never an OctahedronGeometry primitive) in
//             MeshPhysicalMaterial transmission glass that samples the opaque
//             scene colour behind it with normal-offset refraction and softly
//             layered crystal growth. A pulse of inner light
//             is the readable "shoot me" cue — no ring or halo.
//   spent   — the same crystal burned: opaque sooty cracked stone-glass
//             (MeshStandardMaterial with procedural soot/crack), no
//             transmission, no iridescence, no internal glints. A discharged
//             cell must read dead at the same glance that reads the live one
//             as charged.
//
// Runtime: the sim flips entity.data.opticMaterial (diamond -> spent on
// discharge, spent -> diamond on rekindle) without rebuilding the mesh.
// syncOpticCellSkin() is called from the per-asteroid presentation pass
// (asteroidMotionPresentation.updateAsteroidMotion) — one string compare for
// ordinary rocks, a material swap on the rare transition. Materials and
// geometries are shared cached objects; a swap assigns references, it never
// allocates or compiles a second program per cell.

import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

import { OPTIC_MATERIALS } from '../combat/opticField.js';
import { familySilhouette } from './objectSpaceGeology.js';
import { getReadyRockSurfaceTextures, rockSurfaceVariantSpec } from './rockSurfaceLibrary.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';
import { installIllustratedSurface } from './illustratedSurface.js';
import { installPlowRimMaterial } from './forceLanguage/plowRim.js';

export const OPTIC_SKIN_USERDATA_KEY = 'sfOpticSkin';
export const OPTIC_DETAILS_USERDATA_KEY = 'sfOpticDetails';
export const OPTIC_VARIANT_USERDATA_KEY = 'sfOpticVariant';

// ── caches (shared, session-lifetime — same contract as visualFactory's maps) ──
const _opticGeo = new Map();
const _opticMat = new Map();

// Shared common-rock PBR configurator, injected by visualFactory at module init
// (one-way: visualFactory already imports this module, so optic never imports
// visualFactory back and no cycle forms). The stone skin calls it when present
// so its shader program is the common-rock program, not a fork; when a test
// imports this module alone the stone falls back to a plain mapped matte.
let _configureCommonRockPbr = null;
export function registerCommonRockPbrConfigure(fn) {
  if (typeof fn === 'function') _configureCommonRockPbr = fn;
}
export function hasCommonRockPbrConfigure() {
  return typeof _configureCommonRockPbr === 'function';
}

function noDispose(obj) { obj.dispose = () => {}; return obj; }
function getOpticGeometry(key, build) {
  let g = _opticGeo.get(key);
  if (!g) { g = noDispose(build()); _opticGeo.set(key, g); }
  return g;
}
function getOpticMaterial(key, build) {
  let m = _opticMat.get(key);
  if (!m) {
    m = noDispose(build());
    // Transmissive cell bodies keep their authored surface and still rim when Plow holds them.
    if (!installIllustratedSurface(m) && key.startsWith('optic:body:')) installPlowRimMaterial(m);
    _opticMat.set(key, m);
  }
  return m;
}

// deterministic per-entity jitter (same construction as the factory's mulberryLite)
function mulberryLite(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashId(id) {
  let h = 2166136261;
  const s = String(id);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0);
}

/**
 * The optic kind an entity currently carries, or null for non-optic entities.
 * 'spent' is a live OPTIC_MATERIALS row — a dark prism keeps its lattice seat.
 */
export function opticCellKindOf(entity) {
  const data = entity && entity.data;
  const id = data && data.opticMaterial;
  // Ordinary field ore carries opticMaterial ('metal'/'diamond') as a SURFACE tag —
  // environmentSurfaceData / adventureMaterialFor stamp it with fieldId and no
  // opticStructureId. Only the lattice id marks a real cell; physics, mining and
  // NPC jobs already key on it. The metal-only refusal let crystal-surface ore
  // claim the near-white diamond prism (WHITE-DIAMONDS / fleet LOOK-03).
  if (data && data.fieldId && !data.opticStructureId) return null;
  return (typeof id === 'string' && OPTIC_MATERIALS[id]) ? id : null;
}

// ── geometry ────────────────────────────────────────────────────────────────
// Stone keeps the authored displaced common-rock body (organic lump). Mirror and
// prism get dedicated silhouettes — silhouette is half of "name the three kinds".

/** Sculpted cleaved dark-iron reflector monolith — crisp planar bevels + rock shoulders, never a geodesic sphere. */
function buildOpticMirrorGeometry() {
  const geo = new THREE.IcosahedronGeometry(1, 4);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const r = familySilhouette(v.x, v.y, v.z, 'optic_mirror', 0);
    pos.setXYZ(i, v.x * r, v.y * r, v.z * r);
  }
  const surfaced = toCreasedNormals(geo, THREE.MathUtils.degToRad(20));
  surfaced.computeBoundingSphere();
  return surfaced;
}

/**
 * Authored beveled crystal — hexagonal bipyramid with blunt tips, stepped
 * bevel rings and a pinched girdle. Built as a custom non-indexed
 * BufferGeometry (flat facets) so the prism body is never an
 * OctahedronGeometry primitive. Unit extent matches the old shard
 * (XZ ~0.78, Y ~1.42) so callers that scale by entity radius keep the
 * authored lattice clearance. Ring radii (y, r): blunt tip -> lower bevel ->
 * lower waist -> girdle -> upper waist -> crown bevel -> blunt apex. A
 * slight twist per ring throws each facet onto a different light angle.
 */
function buildOpticPrismGeometry() {
  const SIDES = 6;
  const rings = [
    { y: -1.55, r: 0.0 },
    { y: -1.42, r: 0.10 },
    { y: -1.02, r: 0.52 },
    { y: -0.62, r: 0.70 },
    { y: 0.0, r: 0.60 },
    { y: 0.62, r: 0.70 },
    { y: 1.02, r: 0.52 },
    { y: 1.42, r: 0.10 },
    { y: 1.55, r: 0.0 },
  ];
  const twistStep = 0.16;
  // Ring vertex positions (centre point rings have r=0, all vertices coincide).
  const ringVerts = rings.map((ring, ri) => {
    const pts = [];
    const twist = ri * twistStep;
    for (let s = 0; s < SIDES; s++) {
      const a = (s / SIDES) * Math.PI * 2 + twist + Math.PI / 6;
      pts.push([Math.cos(a) * ring.r, ring.y, Math.sin(a) * ring.r]);
    }
    return pts;
  });
  const positions = [];
  const uvs = [];
  const pushTri = (a, b, c) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    uvs.push(0, 0, 1, 0, 0.5, 1);
  };
  // Side quads between consecutive rings (CCW from outside — signed volume > 0).
  for (let ri = 0; ri < ringVerts.length - 1; ri++) {
    const lo = ringVerts[ri];
    const hi = ringVerts[ri + 1];
    for (let s = 0; s < SIDES; s++) {
      const s2 = (s + 1) % SIDES;
      pushTri(lo[s], hi[s], lo[s2]);
      pushTri(lo[s2], hi[s], hi[s2]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  // Non-indexed: computeVertexNormals yields flat facet normals — the bevel read.
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  geo.sfTransmissionBounds = includePrismRefraction;
  return geo;
}

/** Small tetrahedral inclusion shard — authored facet, not an octahedron. */
function buildOpticInclusionGeometry() {
  const positions = new Float32Array([
    0.0, 0.22, 0.0, -0.14, -0.14, 0.10, 0.14, -0.14, 0.10,
    0.0, 0.22, 0.0, 0.14, -0.14, 0.10, 0.0, -0.14, -0.16,
    0.0, 0.22, 0.0, 0.0, -0.14, -0.16, -0.14, -0.14, 0.10,
    -0.14, -0.14, 0.10, 0.0, -0.14, -0.16, 0.14, -0.14, 0.10,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(12 * 2).fill(0.5), 2));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * The optic body geometry for a kind, or null when the kind keeps the ordinary
 * displaced-asteroid geometry (stone). Caller falls back to astDisplacedGeometry.
 */
export function opticCellGeometry(kind) {
  if (kind === 'metal') return getOpticGeometry('optic:mirror', buildOpticMirrorGeometry);
  if (kind === 'diamond' || kind === 'spent') return getOpticGeometry('optic:prism', buildOpticPrismGeometry);
  return null;
}

// ── body materials ──────────────────────────────────────────────────────────
// One cached material per kind (stone splits by displacement variant so the five
// lattice rocks still carry the per-variant response the pooled rocks get).

function buildOpticStoneMaterial(variantIdx) {
  const surf = getReadyRockSurfaceTextures(); // null until the decode lands — see factory contract
  const spec = rockSurfaceVariantSpec(variantIdx);
  // Real absorber rock: white base like ast_common_rock (never the crushed
  // 0xa6b0bc basalt hook) so the shared maps read at full albedo and the key
  // light shapes the silhouette. The common-rock PBR pass lifts the substrate
  // with an albedo floor (max(..., 0.035)) — no navy-glass crush.
  const color = new THREE.Color(0xffffff).multiply(new THREE.Color(spec.tint[0], spec.tint[1], spec.tint[2]));
  const material = stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color,
    map: surf ? surf.baseColor : null,
    normalMap: surf ? surf.normal : null,
    normalScale: new THREE.Vector2(spec.normalScale, spec.normalScale),
    aoMap: surf ? surf.orm : null,
    aoMapIntensity: surf ? spec.aoIntensity : 1,
    roughnessMap: surf ? surf.orm : null,
    metalnessMap: surf ? surf.orm : null,
    // The ORM's metal lane rides ~0 on rock; this is the dull absorber, never a sheen.
    roughness: surf ? Math.min(1, Math.max(0.92, spec.roughness + 0.04)) : 0.97,
    metalness: surf ? 1 : 0.02,
    vertexColors: !!surf,
    // The absorber carries no self-light — the same "no molten blanket" contract the
    // common-rock material test asserts.
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
    // Matte: low environment so the Look's blue rim cannot glaze it navy. The
    // key light alone shapes the rock; the rim stays a whisper.
    envMapIntensity: 0.42,
    flatShading: false,
  }), SHARED_MATERIAL_ROLE.ROCK);
  if (surf && typeof _configureCommonRockPbr === 'function') {
    // Shared common-rock program: same geology response as ordinary rocks.
    // configureCommonRockPbr stamps name/role/cache-key/onBeforeCompile; only
    // a static scorch darkening is layered on top for the absorber read.
    _configureCommonRockPbr(material);
    const baseCompile = material.onBeforeCompile;
    const baseCacheKey = material.customProgramCacheKey;
    material.customProgramCacheKey = () => 'spaceface-optic-stone-scorched-base';
    material.onBeforeCompile = (shader, renderer) => {
      if (typeof baseCompile === 'function') baseCompile(shader, renderer);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSfOpticStonePos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSfOpticStonePos = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSfOpticStonePos;')
        .replace('#include <map_fragment>', [
          '#include <map_fragment>',
          // Static scorch where bolts have landed: irregular char blotches
          // darkened toward matte carbon, floored so the key light still shapes.
          'float sfScorchN = sin(vSfOpticStonePos.x * 7.3 + cos(vSfOpticStonePos.y * 5.1 + vSfOpticStonePos.z * 6.2))',
          '  * cos(vSfOpticStonePos.y * 6.7 - sin(vSfOpticStonePos.x * 4.3 + vSfOpticStonePos.z * 5.7));',
          'float sfScorch = smoothstep(0.35, 0.95, sfScorchN * 0.5 + 0.5);',
          'vec3 sfScorched = diffuseColor.rgb * vec3(0.34, 0.32, 0.31);',
          'diffuseColor.rgb = mix(diffuseColor.rgb, max(sfScorched, vec3(0.10)), sfScorch * 0.55);',
        ].join('\n'));
    };
    // Keep the geology varyings the shared pass expects; only the key gains a suffix.
    void baseCacheKey;
  } else if (surf) {
    // Isolated-import fallback (no visualFactory): same albedo floor inline so
    // the stone never crushes even without the shared configurator.
    material.customProgramCacheKey = () => 'spaceface-optic-stone-fallback-v1';
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        [
          '#include <map_fragment>',
          'float sfOpticStoneY = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));',
          'vec3 sfOpticStoneNeutral = mix(diffuseColor.rgb, vec3(sfOpticStoneY) * vec3(0.92, 0.96, 1.04), 0.86);',
          'diffuseColor.rgb = max((sfOpticStoneNeutral - 0.07) * 1.48 + 0.12, vec3(0.035));',
        ].join('\n'),
      );
    };
  }
  return material;
}

function buildOpticMetalMaterial() {
  // Heavy hammered forged-iron reflector: broad cleaved iron planes catch clear directional glints
  // while object-space forged-iron grain + roughness breakup prevents a smooth chrome/mirror look.
  const material = stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x4a5664),
    roughness: 0.36,
    metalness: 0.78,
    envMapIntensity: 0.98,
    emissive: new THREE.Color(0x080e16),
    emissiveIntensity: 0.05,
    flatShading: false,
  }), SHARED_MATERIAL_ROLE.ROCK);
  material.customProgramCacheKey = () => 'spaceface-optic-forged-iron-v1';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSfIronPos;\nvarying vec3 vSfIronNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSfIronPos = position;\nvSfIronNrm = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', [
        '#include <common>',
        'varying vec3 vSfIronPos;',
        'varying vec3 vSfIronNrm;',
        'float sfIronGrain(vec3 p) {',
        '  vec3 q = p * 7.5;',
        '  float a = sin(q.x * 1.7 + cos(q.z * 2.1 + q.y * 1.3));',
        '  float b = cos(q.y * 2.3 - sin(q.x * 1.9 - q.z * 2.4));',
        '  float c = sin((q.x + q.y - q.z) * 3.7);',
        '  return clamp(0.5 + 0.24 * a + 0.18 * b + 0.12 * c, 0.0, 1.0);',
        '}',
      ].join('\n'))
      .replace('#include <color_fragment>', [
        '#include <color_fragment>',
        'float sfIronG = sfIronGrain(vSfIronPos);',
        'float sfIronFine = sfIronGrain(vSfIronPos * 2.6 + vec3(3.1, 1.7, 4.3));',
        'float sfIronEdge = smoothstep(0.60, 0.92, sfIronG * 0.65 + sfIronFine * 0.35);',
        '// Dark mill-scale iron flats with brighter worn/burnished steel ridges.',
        'diffuseColor.rgb *= mix(0.62, 1.35, sfIronG * 0.6 + sfIronFine * 0.4);',
        'diffuseColor.rgb += vec3(0.08, 0.10, 0.13) * sfIronEdge;',
      ].join('\n'))
      .replace('#include <roughnessmap_fragment>', [
        '#include <roughnessmap_fragment>',
        'float sfIronR = sfIronGrain(vSfIronPos * 1.4 + vec3(1.9, 2.7, 0.8));',
        'roughnessFactor = clamp(mix(0.60, 0.32, sfIronR), 0.28, 0.72);',
      ].join('\n'))
      .replace('#include <metalnessmap_fragment>', [
        '#include <metalnessmap_fragment>',
        'float sfIronM = sfIronGrain(vSfIronPos * 1.4 + vec3(1.9, 2.7, 0.8));',
        'metalnessFactor = clamp(mix(0.42, 0.78, sfIronM), 0.35, 0.82);',
      ].join('\n'));
  };
  return material;
}

const prismBox = new THREE.Box3();
const prismMatrix = new THREE.Matrix4();

// Extend a bottom-left pixel rectangle in the full-size refraction target.
// The caller falls back to the full viewport if any draw cannot bound its reads.
function includePrismRefraction(object, material, camera, width, height, rect) {
  if (!material.flatShading || material.side !== THREE.FrontSide
      || material.roughnessMap || material.thicknessMap || material.transmissionMap || material.dispersion || material.displacementMap
      || object.isBatchedMesh || object.isSkinnedMesh || object.morphTargetInfluences
      || object.geometry !== _opticGeo.get('optic:prism') || !(material.ior >= 1) || !(material.thickness >= 0)) return false;
  const geometry = object.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  // getVolumeTransmissionRay scales a unit vector by thickness and the
  // *model* axes. Instance transforms affect the surface position separately.
  const reach = material.thickness * object.matrixWorld.getMaxScaleOnAxis();
  const roughness = THREE.MathUtils.clamp(material.roughness, 0.0525, 1);
  const lod = Math.log2(width) * roughness * Math.min(1, 2 * material.ior - 2);
  // Four bicubic taps across the coarser level, with one whole extra level
  // for rounding, linear filtering and the uneven edge of NPOT mip chains.
  const scale = 2 ** (Math.ceil(lod) + 1);
  const padX = 4 * width / Math.max(1, Math.floor(width / scale)) + 2;
  const padY = 4 * height / Math.max(1, Math.floor(height / scale)) + 2;
  const count = object.isInstancedMesh ? object.count : 1;
  for (let i = 0; i < count; i++) {
    if (object.isInstancedMesh) {
      object.getMatrixAt(i, prismMatrix);
      prismMatrix.premultiply(object.matrixWorld);
    } else prismMatrix.copy(object.matrixWorld);
    prismBox.copy(geometry.boundingBox).applyMatrix4(prismMatrix).expandByScalar(reach)
      .applyMatrix4(camera.matrixWorldInverse);
    if (prismBox.max.z >= -camera.near) return false;
    prismBox.applyMatrix4(camera.projectionMatrix);
    rect.x = Math.min(rect.x, (prismBox.min.x + 1) * width * 0.5 - padX);
    rect.y = Math.min(rect.y, (prismBox.min.y + 1) * height * 0.5 - padY);
    rect.z = Math.max(rect.z, (prismBox.max.x + 1) * width * 0.5 + padX);
    rect.w = Math.max(rect.w, (prismBox.max.y + 1) * height * 0.5 + padY);
  }
  return true;
}

function buildOpticDiamondMaterial() {
  // The refracted backdrop and interior facets carry the live optical cue.
  // Object-space faces and broken growth veils give the crystal depth without another texture or surface.
  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x95bed3),
    roughness: 0.18,
    metalness: 0.0,
    transmission: 0.77,
    ior: 1.45,
    thickness: 1.35,
    attenuationColor: new THREE.Color(0x5295bb),
    attenuationDistance: 1.65,
    specularIntensity: 1.0,
    emissive: new THREE.Color(0x49a1c8),
    emissiveIntensity: 0.42,
    envMapIntensity: 1.0,
    flatShading: true,
  });
  material.name = 'SF_OpticDiamond_Prism';
  material.userData.spacefaceTransmissionBudget = {
    family: 'optic-diamond', strategy: 'transmission-refraction',
    original: { transmission: material.transmission, opacity: material.opacity,
      transparent: material.transparent, depthWrite: material.depthWrite },
  };
  // Transmission owns the queue; opaque + depthWrite keeps the refracted
  // backdrop order-stable and lets the opaque inclusions show through it.
  material.transparent = false;
  material.opacity = 1;
  material.depthWrite = true;
  material.customProgramCacheKey = () => 'spaceface-optic-prism-cut';
  material.onBeforeCompile = (shader) => {
    const position = 'varying vec3 vSfPrismLocal;';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + position)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSfPrismLocal = position;');
    // The shared flight shader wraps each insertion in its own material branch.
    // Apply both veil factors together, before the emissive map multiplies the result.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + position)
      .replace('#include <map_fragment>', [
        '#include <map_fragment>',
        'vec3 sfP = vSfPrismLocal;',
        // Each cut face holds its own share of the light, so the stone turns as it tumbles.
        'vec3 sfCut = normalize(cross(dFdx(sfP), dFdy(sfP)) + vec3(1e-7));',
        'float sfFace = 0.5 + 0.5 * sin(dot(sfCut, vec3(5.1, 3.7, -4.3)));',
        'float sfBend = sin(sfP.y * 3.1 + sin(sfP.x * 5.3 - sfP.z * 4.1));',
        'float sfGrowth = fract(dot(sfP, vec3(1.7, 0.9, -1.3)) + sfBend * 0.19);',
        'float sfVeil = smoothstep(0.42, 0.5, sfGrowth) * (1.0 - smoothstep(0.5, 0.74, sfGrowth))',
        '  * smoothstep(-0.15, 0.75, sin(sfP.x * 6.1 + sfP.y * 2.3 + sfBend * 1.6));',
        'diffuseColor.rgb *= mix(vec3(0.34, 0.50, 0.68), vec3(1.06, 1.16, 1.18), sfFace * sfFace) + sfVeil * 0.22;',
        'totalEmissiveRadiance *= mix(0.10, 1.05, sfFace * sfFace) + sfVeil * 0.42;',
      ].join('\n'));
  };
  return stampSharedMaterialRole(material, SHARED_MATERIAL_ROLE.GLASS);
}

function buildOpticSpentMaterial() {
  // Burned-out prism: opaque sooty cracked stone-glass — a different material
  // class from the live prism (MeshStandardMaterial, no transmission, no
  // iridescence), not a darker copy. Procedural soot blotches and crack veins
  // in object space read as burnt crystal at the same glance that reads the
  // live one as charged. Dim, matte, lightless.
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x333a41),
    roughness: 0.88,
    metalness: 0.06,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
    envMapIntensity: 0.35,
    flatShading: true,
  });
  material.name = 'SF_OpticSpent_Soot_v1';
  material.userData.spacefaceTransmissionBudget = {
    family: 'optic-spent', strategy: 'opaque-soot',
    original: { transmission: 0, opacity: 1,
      transparent: false, depthWrite: true },
  };
  material.transparent = false;
  material.opacity = 1;
  material.depthWrite = true;
  material.customProgramCacheKey = () => 'spaceface-optic-spent-soot-v1';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSfSpentPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSfSpentPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSfSpentPos;')
      .replace('#include <map_fragment>', [
        '#include <map_fragment>',
        'float sfSpentN = sin(vSfSpentPos.x * 9.1 + cos(vSfSpentPos.y * 7.7 + vSfSpentPos.z * 8.4))',
        '  * cos(vSfSpentPos.y * 8.3 - sin(vSfSpentPos.x * 6.1 + vSfSpentPos.z * 7.2));',
        'float sfSoot = smoothstep(0.15, 0.9, sfSpentN * 0.5 + 0.5);',
        'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.055, 0.058, 0.062), sfSoot * 0.78);',
        // Crack veins: thin dark network where the lattice of wedges almost meets.
        'float sfCrackV = abs(sin(vSfSpentPos.x * 18.0 + sin(vSfSpentPos.y * 16.0) * 2.0));',
        'float sfCrackH = abs(sin(vSfSpentPos.z * 18.0 + cos(vSfSpentPos.x * 15.0) * 2.0));',
        'float sfCrack = smoothstep(0.94, 1.0, max(sfCrackV, sfCrackH));',
        'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.032, 0.034), sfCrack * 0.85);',
      ].join('\n'))
      .replace('#include <roughnessmap_fragment>', [
        '#include <roughnessmap_fragment>',
        'roughnessFactor = clamp(max(roughnessFactor, 0.82 + sfSoot * 0.10), 0.0, 1.0);',
      ].join('\n'));
  };
  return stampSharedMaterialRole(material, SHARED_MATERIAL_ROLE.ROCK);
}

/**
 * The shared body material for an optic kind. `variantIdx` only modulates stone
 * (the other kinds are authored finishes, identical across cells).
 */
export function opticCellBodyMaterial(kind, variantIdx = 0) {
  if (kind === 'stone') {
    const v = Math.abs(variantIdx | 0) % 5;
    // The rock surface library decodes during sector preload; a cell built before that
    // resolves to a plain matte body under a ':bare' key so a later skin sync can swap
    // it for the mapped version without rebuilding the mesh.
    const bare = getReadyRockSurfaceTextures() ? '' : ':bare';
    return getOpticMaterial(`optic:body:stone:v${v}${bare}`, () => buildOpticStoneMaterial(v));
  }
  if (kind === 'metal') return getOpticMaterial('optic:body:metal', buildOpticMetalMaterial);
  if (kind === 'diamond') return getOpticMaterial('optic:body:diamond', buildOpticDiamondMaterial);
  if (kind === 'spent') return getOpticMaterial('optic:body:spent', buildOpticSpentMaterial);
  return null;
}

// ── detail materials (internal facet inclusions, prism kinds only) ───────────

function buildOpticFacetLiveMaterial() {
  // Pale glinting inclusions inside the glass — the internal structure that makes a
  // transmissive crystal read as cut, not a bubble. Their inner light pulses
  // with the body (updateOpticDiamondPulse) for the shoot-me cue.
  return stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xd8f2ff),
    roughness: 0.12,
    metalness: 0.15,
    emissive: new THREE.Color(0x9fe0ff),
    emissiveIntensity: 0.85,
    envMapIntensity: 0.9,
    flatShading: true,
  }), SHARED_MATERIAL_ROLE.ROCK);
}

function buildOpticFacetDeadMaterial() {
  // Soot-cracked dead inclusions: charred, matte, never lit — the spent
  // crystal's own interior, not a dark copy of the live one.
  const material = stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x23282e),
    roughness: 0.92,
    metalness: 0.05,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
    envMapIntensity: 0.25,
    flatShading: true,
  }), SHARED_MATERIAL_ROLE.ROCK);
  material.name = 'SF_OpticFacet_Dead_v1';
  material.customProgramCacheKey = () => 'spaceface-optic-facet-dead-v1';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSfFacetPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSfFacetPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSfFacetPos;')
      .replace('#include <map_fragment>', [
        '#include <map_fragment>',
        'float sfFacetCrack = abs(sin(vSfFacetPos.x * 22.0 + vSfFacetPos.y * 19.0));',
        'float sfFacetVein = smoothstep(0.92, 1.0, sfFacetCrack);',
        'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02, 0.022, 0.024), sfFacetVein * 0.9);',
      ].join('\n'));
  };
  return material;
}

// ── live-prism inner-light pulse (the shoot-me cue) ─────────────────────────
// The lattice heartbeat: one sine on the shared diamond body + facet
// emissiveIntensity, advanced from syncOpticCellSkin so every diamond cell
// pulses together at 1.1 Hz. No ring, halo or marker — just inner light.
// Render-only clock: sim state never reads this.
export const OPTIC_DIAMOND_PULSE_BASE = 0.42;
export const OPTIC_DIAMOND_PULSE_AMP = 0.28;
export const OPTIC_FACET_PULSE_BASE = 0.85;
export const OPTIC_FACET_PULSE_AMP = 0.55;
export function opticDiamondPulseIntensity(nowSeconds) {
  const t = Number.isFinite(nowSeconds) ? nowSeconds : 0;
  return OPTIC_DIAMOND_PULSE_BASE + Math.sin(t * Math.PI * 2 * 1.1) * OPTIC_DIAMOND_PULSE_AMP;
}
export function updateOpticDiamondPulse(nowSeconds) {
  const t = Number.isFinite(nowSeconds) ? nowSeconds : 0;
  const body = _opticMat.get('optic:body:diamond');
  if (body) body.emissiveIntensity = opticDiamondPulseIntensity(t);
  const facet = _opticMat.get('optic:facet:live');
  if (facet) facet.emissiveIntensity = OPTIC_FACET_PULSE_BASE + Math.sin(t * Math.PI * 2 * 1.1) * OPTIC_FACET_PULSE_AMP;
}

/** The detail finish a kind wears on its inclusions, or null when it carries none. */
export function opticCellDetailMaterial(kind) {
  if (kind === 'diamond') return getOpticMaterial('optic:facet:live', buildOpticFacetLiveMaterial);
  if (kind === 'spent') return getOpticMaterial('optic:facet:dead', buildOpticFacetDeadMaterial);
  return null;
}

// ── dressing + skin application ─────────────────────────────────────────────

const OPTIC_INCLUSION_COUNT = 5;

function opticInclusionGeometry() {
  return getOpticGeometry('optic:inclusion', buildOpticInclusionGeometry);
}

/**
 * Attach the kind's detail children to the BODY mesh (they ride its tumble — the
 * facets are inside the stone, not orbiting it) and stamp the applied skin on the
 * root. Body-local unit space: the body's scale is the entity radius, so positions
 * and scales here are fractions of it.
 */
function dressOpticDetails(root, body, entity, kind) {
  const material = opticCellDetailMaterial(kind);
  const details = [];
  if (material && body && typeof body.add === 'function') {
    const rnd = mulberryLite(hashId(entity && entity.id) ^ 0x9c17);
    for (let i = 0; i < OPTIC_INCLUSION_COUNT; i++) {
      const shard = new THREE.Mesh(opticInclusionGeometry(), material);
      // Interior points of the stretched shard — keep clear of the shell so the
      // inclusions read through the glass, not sticking out of it.
      const a = rnd() * Math.PI * 2;
      const rr = 0.15 + rnd() * 0.32;
      shard.position.set(Math.cos(a) * rr * 0.62, (rnd() - 0.42) * 0.9, Math.sin(a) * rr * 0.62);
      shard.scale.setScalar(0.35 + rnd() * 0.4); // longer than this breaks the skin at the waist
      shard.rotation.set(rnd() * Math.PI, rnd() * Math.PI, rnd() * Math.PI);
      shard.userData.spacefaceTags = { greeble: true };
      shard.userData.asteroidInstanceDetail = true;
      body.add(shard);
      details.push(shard);
    }
  }
  const ud = root.userData || (root.userData = {});
  ud[OPTIC_DETAILS_USERDATA_KEY] = details;
  return details;
}

/**
 * Stamp a built optic cell root: body material + detail dressing + the applied-kind
 * stamp the runtime sync compares against. Called by the factory at build time.
 * Returns the body material that was applied (for the caller's mesh assignment).
 */
export function applyOpticCellSkin(root, entity) {
  const kind = opticCellKindOf(entity);
  if (!kind || !root) return false;
  const ud = root.userData || (root.userData = {});
  const body = ud.asteroidBody;
  if (!body || !body.isMesh) return false;
  const bodyMaterial = opticCellBodyMaterial(kind, ud[OPTIC_VARIANT_USERDATA_KEY] | 0);
  if (bodyMaterial) body.material = bodyMaterial;
  ud.sfOpticMaterial = bodyMaterial;
  // 'final' = this skin can never improve — every non-stone material is authored and a
  // stone is final once the surface library has decoded (a bare stone resolves again each
  // sync so it can pick up its maps). The flag keeps the per-frame hot path at two field
  // reads and zero key-string allocation, per the render layer's no-alloc contract.
  ud.sfOpticFinal = kind !== 'stone' || getReadyRockSurfaceTextures() != null;
  const detailMaterial = opticCellDetailMaterial(kind);
  let details = Array.isArray(ud[OPTIC_DETAILS_USERDATA_KEY]) ? ud[OPTIC_DETAILS_USERDATA_KEY] : null;
  if ((!details || details.length === 0) && detailMaterial) {
    // A prism cell whose mesh was built without its inclusions (e.g. an older root
    // surviving a save restore) dresses late rather than staying bare glass.
    details = dressOpticDetails(root, body, entity, kind);
  }
  if (details && detailMaterial) {
    for (const child of details) {
      if (child && child.isMesh) child.material = detailMaterial;
    }
  }
  ud[OPTIC_SKIN_USERDATA_KEY] = kind;
  return true;
}

/**
 * Build-time: stamp the variant pick, dress the kind's details, and run the same
 * apply path runtime sync uses — one code path from cradle to spend/rekindle.
 * `variantIdx` is the factory's displacement-variant pick — stone reuses it for the
 * per-variant surface response.
 */
export function dressOpticCell(root, body, entity, kind, variantIdx = 0) {
  if (!root || !body) return;
  const ud = root.userData || (root.userData = {});
  ud[OPTIC_VARIANT_USERDATA_KEY] = variantIdx | 0;
  dressOpticDetails(root, body, entity, kind);
  applyOpticCellSkin(root, entity);
}

/**
 * Keyed instance-pool warm resources for every optic skin + facet family — one
 * (geometry, material) pair per chunk the pool may ever create for optic cells.
 * `stoneGeometryFor(variant)` supplies the stone body's displaced-rock geometry per
 * displacement variant (that cache lives in the factory).
 */
export function opticCellPoolResources(stoneGeometryFor) {
  const resources = [];
  for (const kind of Object.keys(OPTIC_MATERIALS)) {
    if (kind === 'stone') {
      if (typeof stoneGeometryFor !== 'function') continue;
      for (let variant = 0; variant < 5; variant++) {
        resources.push({
          key: `o:stone:${variant}`,
          geometry: stoneGeometryFor(variant),
          material: opticCellBodyMaterial(kind, variant),
          castShadow: true,
          receiveShadow: true,
        });
      }
      continue;
    }
    resources.push({
      key: `o:${kind}`,
      geometry: opticCellGeometry(kind),
      material: opticCellBodyMaterial(kind, 0),
      castShadow: true,
      receiveShadow: true,
    });
    const detailMaterial = opticCellDetailMaterial(kind);
    if (detailMaterial) {
      resources.push({
        key: `o:facet:${kind === 'diamond' ? 'live' : 'dead'}`,
        geometry: opticInclusionGeometry(),
        material: detailMaterial,
        castShadow: false,
        receiveShadow: false,
      });
    }
  }
  return resources;
}

/**
 * Runtime refresh — the presentation-layer half of spend/rekindle. Compares the
 * entity's live data.opticMaterial against the stamps on its root; a stone that was
 * applied before the surface library decoded is not stamped final, so it keeps
 * resolving until it can pick up its maps. Ordinary rocks exit at the first null;
 * steady-state optic cells exit on two field reads with no allocation. Returns true
 * when a swap happened.
 */
export function syncOpticCellSkin(entity, root, nowSeconds) {
  const kind = opticCellKindOf(entity);
  if (!kind || !root || !root.userData) return false;
  // Live-prism heartbeat — advanced on every per-frame optic visit so the cue
  // animates even when the kind stamp already matches (fast path below).
  if (kind === 'diamond') {
    const t = Number.isFinite(nowSeconds) ? nowSeconds
      : (typeof performance !== 'undefined' && performance.now ? performance.now() / 1000 : Date.now() / 1000);
    updateOpticDiamondPulse(t);
  }
  const ud = root.userData;
  // Fast path: the applied kind still matches and the skin is final — two field reads,
  // no cache-key string built.
  if (ud[OPTIC_SKIN_USERDATA_KEY] === kind && ud.sfOpticFinal === true) return false;
  if (ud[OPTIC_SKIN_USERDATA_KEY] === kind) {
    // Same kind, not final — a bare stone still waiting on the decode. Re-resolve and
    // only re-apply when the cache now yields the mapped material; a still-bare resolve
    // is a no-op, so report honestly that nothing swapped.
    if (opticCellBodyMaterial(kind, ud[OPTIC_VARIANT_USERDATA_KEY] | 0) === ud.sfOpticMaterial) return false;
  }
  return applyOpticCellSkin(root, entity);
}
