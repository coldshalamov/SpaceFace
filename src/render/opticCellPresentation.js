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
// The visible entity sweep calls syncOpticCellSkin independently of tumble,
// including when a distant body sleeps. Materials and
// geometries are shared cached objects; a swap assigns references, it never
// allocates or compiles a second program per cell.

import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

import { OPTIC_MATERIALS } from '../combat/opticField.js';
import { familySilhouette } from './objectSpaceGeology.js';
import { getReadyRockSurfaceTextures, ROCK_SURFACE_BARE_COLOR, rockSurfaceVariantSpec } from './rockSurfaceLibrary.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';
import { installIllustratedSurface } from './illustratedSurface.js';
import { installPlowRimMaterial } from './forceLanguage/plowRim.js';
import { hash32 } from '../core/rng.js';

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

function hashId(id) {
  return hash32(String(id));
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
 * Six broad cleavages form a dark glass spine. Each carries a much
 * narrower bevel and a pair of broken prongs. Their tips part from
 * the shoulder in silhouette, so the split reads from both cameras.
 * All nineteen cuts use one transmissive draw, including the seams.
 */
function buildOpticPrismGeometry() {
  const positions = [], uvs = [];
  function triangle(a, b, c) {
    positions.push(...a, ...b, ...c);
    // The third barycentric coordinate is recovered in the polish.
    uvs.push(1, 0, 0, 1, 0, 0);
  }
  // Endpoints have one vertex. Do not duplicate a collapsed ring at
  // the tips: it leaves zero-area triangles in the face derivatives.
  function cut(rings) {
    for (let i = 1; i < rings.length; i++) {
      const a = rings[i - 1], b = rings[i], count = Math.max(a.length, b.length);
      for (let j = 0; j < count; j++) {
        const k = (j + 1) % count;
        if (a.length > 1) triangle(a[j], b[j] || b[0], a[k]);
        if (b.length > 1) triangle(a[k] || a[0], b[j], b[k]);
      }
    }
  }
  // Knife edge, bevel, glass plane. A slight asymmetry between north
  // and south keeps their reflections from mirroring each other.
  const sixth = Math.PI / 3;
  const point = (angle, y, radius, tangent = 0) => [
    Math.cos(angle) * radius - Math.sin(angle) * tangent, y,
    Math.sin(angle) * radius + Math.cos(angle) * tangent,
  ];
  const stem = [
    [-1.55, 0, -.12], [-1.26, .17, -.135], [-.93, .425, -.086],
    [-.87, .452, -.085], [-.34, .49, -.051], [-.065, .578, -.022],
    [ .00, .60, 0], [ .065, .578, .022], [ .31, .49, .045],
    [ .77, .485, .075], [ .82, .466, .078], [1.25, .18, .155], [1.55, 0, .135],
  ];
  cut(stem.map(([y, r, twist]) => {
    if (!r) return [[0, y, 0]];
    const band = [];
    for (let i = 0; i < 6; i++) {
      const a = i * sixth + twist;
      const rise = (i % 2 ? .041 : -.041) * Math.min(1, Math.abs(y) * 2);
      band.push(point(a - .082, y + rise, r * .971), point(a, y + rise, r),
        point(a + .092, y + rise, r * .962));
    }
    return band;
  }));
  // A cleft between each pair of splinters catches starlight in the gap.
  for (let i = 0; i < 6; i++) {
    const a = (i + .5) * sixth;
    const shard = (sign, radius, w, base, tip, cant) => {
      const sections = [
        [base, .388, 0], [base + .23, .52, w], [base + .34, .57, w * .93],
        [tip - .215, radius - .033, w * .37], [tip, radius, 0],
      ];
      const rings = sections.map(([h, r, width]) => {
        const u = a + cant * h, y = sign * h;
        return !width ? [point(u, y, r)] : [
          point(u, y, r + width * .88), point(u, y - .04, r, width),
          point(u, y, r - width), point(u, y + .04, r, -width),
        ];
      });
      cut(sign > 0 ? rings : rings.reverse());
    };
    const long = i % 2 === 0;
    shard( 1, long ? .762 : .716, .115, .005, long ? 1.12 : .844, .115);
    shard(-1, long ? .707 : .751, .121, .008, long ? .865 : 1.19, -.14);
    // Horizontal teeth with a recessed back face, pointing along the cut.
    const h = long ? .064 : -.052;
    cut([
      [point(a, h - .25, .48)],
      [point(a, h, .775), point(a, h, .59, .095), point(a, h, .49), point(a, h, .59, -.095)],
      [point(a, h + .24, .48)],
    ]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  geo.sfTransmissionBounds = includePrismRefraction;
  return geo;
}

/** A double-ended splinter of the same mineral suspended in the channel. */
function buildOpticInclusionGeometry() {
  const positions = [];
  const low = [-.035, -.72, .009], high = [.087, .64, .016];
  const collar = [[.074, .12, 0], [.009, .057, .039], [-.052, .01, 0], [0, .045, -.048]];
  for (let i = 0; i < 4; i++) {
    const a = collar[i], b = collar[(i + 1) % 4];
    positions.push(...a, ...high, ...b, ...b, ...low, ...a);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(8 * 3 * 2).fill(.5), 2));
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
  // Before decode the displaced mesh already carries matrix, seam and regolith
  // colours. Use a slate substrate until the scan supplies its own pigment.
  const color = new THREE.Color(surf ? 0xffffff : ROCK_SURFACE_BARE_COLOR).multiply(new THREE.Color(...spec.tint));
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
    vertexColors: true,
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
    color: new THREE.Color(0xbabbd5),
    roughness: 0.13,
    metalness: 0.0,
    transmission: 0.69,
    ior: 1.45,
    thickness: 1.35,
    attenuationColor: new THREE.Color(0x4680a4),
    attenuationDistance: 1.65,
    specularIntensity: 1.0,
    emissive: new THREE.Color(0x72dbfa),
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
    const position = 'varying vec3 vSfPrismLocal;\nvarying vec2 vSfPrismFacet;';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + position)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSfPrismLocal = position;\nvSfPrismFacet = uv;');
    // Keep the facet polish local to the glass branch of the shared flight shader.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + position)
      .replace('#include <map_fragment>', [
        '#include <map_fragment>',
        // Thin deposits along the growth planes. Barycentric distance is in
        // screen pixels. The narrow highlights fade as individual faces vanish.
        'vec3 sfP = vSfPrismLocal;',
        'vec3 sfCut = normalize(cross(dFdx(sfP), dFdy(sfP)) + vec3(1e-7));',
        'vec3 sfBC = vec3(vSfPrismFacet, 1.0 - vSfPrismFacet.x - vSfPrismFacet.y);',
        'vec3 sfStep = max(fwidth(sfBC), vec3(.0001));',
        'vec3 sfToEdge = sfBC / sfStep;',
        'float sfRidge = 1.0 - smoothstep(.16, 1.17, min(sfToEdge.x, min(sfToEdge.y, sfToEdge.z)));',
        'sfRidge *= 1.0 - smoothstep(.12, .57, min(sfStep.x, min(sfStep.y, sfStep.z)));',
        // Different strata flash mint, cobalt or amethyst as they turn.
        // Constrain the pale glints to the leading cuts, leaving black gaps.
        'float sfFace = .5 + .5 * sin(dot(sfCut, vec3(8.63, -7.14, 11.5)));',
        'float sfCrest = max(abs(sfP.x), abs(sfP.x * .5) + abs(sfP.z * .8660254));',
        'float sfH = abs(sfP.y);',
        'float sfPlane = sfH + sfCrest * 1.46 + .048 * sfP.z;',
        'float sfSlope = sfPlane * 6.25 + .17 * sin(sfP.y * 18.6 + sfP.z * 5.2);',
        'float sfGrowth = abs(fract(sfSlope) - .5);',
        'float sfVeil = (1. - smoothstep(.017, .10, sfGrowth)) * (1. - smoothstep(.19, .64, fwidth(sfSlope)));',
        'float sfIris = .5 + .5 * sin(sfP.y * 5.7 + sfP.x * 4.2 + sfP.z * 2.3 + 6. * sfFace);',
        'vec3 sfMineral = mix(vec3(.025, .06, .16), vec3(.095, .43, .53), sfFace * sfFace);',
        'sfMineral += vec3(.105, .007, .16) * sfIris + sfVeil * vec3(.045, .087, .121);',
        'diffuseColor.rgb *= sfMineral;',
        'float sfShine = sfFace * sfFace * sfFace * sfFace;',
        'vec3 sfN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)) + vec3(1e-7));',
        'float sfEdge = 1.0 - abs(dot(normalize(vViewPosition), sfN));',
        'float sfFrost = sfEdge * sfEdge * (.21 + sfFace * .52) + sfRidge * (.07 + 1.55 * sfShine);',
        // An angular split through the equator and a pair of hairline echoes.
        // Cut them into the glass so they discharge with the prism itself.
        'float sfGap = sfH - .044 - .72 * abs(sfCrest - .55);',
        'float sfAA = max(.001, fwidth(sfGap));',
        'float sfFlux = 1.0 - smoothstep(.006, .018 + sfAA, abs(sfGap));',
        'sfFlux += .39 * (1.0 - smoothstep(.002, .006 + sfAA, abs(sfGap - .056)));',
        'sfFlux *= (.28 + .72 * sfIris) / (1. + sfAA * 26.);',
        'vec3 sfLustre = mix(vec3(.23,.65,1.), vec3(.6,.28,1.), sfIris) * (.04 + sfShine * .59 + sfVeil * .3);',
        'totalEmissiveRadiance *= sfLustre + sfFrost * vec3(2.4, 1.65, 1.14) + sfFlux * vec3(4.2, 4.4, 2.55);',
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
    // Keep the first-frame stone separate from the decoded finish. The pool
    // keys its draws by actual material identity.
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

const OPTIC_INCLUSION_COUNT = 3;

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
    const phase = ((hashId(entity?.id) & 255) / 256) * Math.PI * 2;
    for (let i = 0; i < OPTIC_INCLUSION_COUNT; i++) {
      const shard = new THREE.Mesh(opticInclusionGeometry(), material);
      // One bright needle and two shorter spalls. Keep their tips
      // below the crowns, even where the growth folds inward.
      const a = phase + i * Math.PI;
      const offset = i === 0 ? 0 : .211;
      shard.position.set(Math.cos(a) * offset, (i === 1 ? -.127 : i === 2 ? .167 : 0),
        Math.sin(a) * offset);
      shard.scale.setScalar(i === 0 ? 1.42 : .83);
      shard.rotation.set(0, -a, i === 0 ? .065 : -.19, 'YXZ');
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

function seatOpticBody(ud, body, kind) {
  body.material = opticCellBodyMaterial(kind, ud[OPTIC_VARIANT_USERDATA_KEY] | 0);
  ud.sfOpticMaterial = body.material;
  ud.sfOpticFinal = kind !== 'stone' || getReadyRockSurfaceTextures() != null;
}

/** Decode can finish while a frozen or distant rock has no motion callbacks. */
export function upgradeBareOpticStone(root) {
  const ud = root?.userData;
  if (ud?.sfOpticFinal !== false || ud[OPTIC_SKIN_USERDATA_KEY] !== 'stone'
    || !ud.asteroidBody?.isMesh || !getReadyRockSurfaceTextures()) return false;
  seatOpticBody(ud, ud.asteroidBody, 'stone');
  return true;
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
  seatOpticBody(ud, body, kind);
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
  if (ud[OPTIC_SKIN_USERDATA_KEY] === kind) return !ud.sfOpticFinal && upgradeBareOpticStone(root);
  return applyOpticCellSkin(root, entity);
}
