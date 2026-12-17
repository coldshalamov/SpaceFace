// Resolve the immutable part of a fitted draw at admission. The scene owns
// the resulting carriers. Paint, light and finish stay on the fitted rows.
import * as THREE from 'three';
import { LAMP_BUS_VERSION } from '../../data/lampChannels.js';
import { MATERIAL_ABI_ROLE, materialAbiRoleFromAuthored, normalizeMaterialAbi } from '../materialAbi.js';
import { sharedMaterialAbiRole } from '../sharedMaterialRoles.js';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';
import { prepareCanopyMaterial } from '../canopyMaterialPolicy.js';
import { shouldUseTransparentSinglePass } from '../transparentSinglePassPolicy.js';
import {
  canonicalizeSurfaceProgramFamilyKey, hasAttestedIllustratedPlowRimHook, ILLUSTRATED_SURFACE_KEY,
} from '../illustratedSurface.js';
import { FOUNDRY_BODY_LIGHT_PROGRAM, retainedFoundryBodyLightOwnerKey } from '../arenaSets/foundryStoredLightMaterial.js';
import { isKnownGeometryPreservingShaderHook, registerGeometryPreservingShaderHook } from '../shaderPoseProvenance.js';
import { canonicalizeAuthoredProgramState, canonicalProgramSpecimenSignature } from '../programCanon.js';

const native = THREE.Material.prototype;
const packedOrm = 'spaceface-packed-orm-single-sample-v1';

// Every texture slot whose sampling state can change the picture. A direct
// (transparent/glass) material carries these on the material itself, so its
// identity has to include each binding, not only Three's program axes.
const TEXTURE_SLOTS = Object.freeze([
  'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap',
  'lightMap', 'bumpMap', 'displacementMap', 'envMap',
  'transmissionMap', 'thicknessMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap',
  'specularMap', 'specularColorMap', 'specularIntensityMap', 'anisotropyMap', 'iridescenceMap',
  'iridescenceThicknessMap', 'sheenColorMap', 'sheenRoughnessMap', 'gradientMap', 'matcap',
]);

// A copied receipt alone is not evidence of a compatible shader. In particular
// a private draw callback can change uniforms between two draws of one mesh.
export function supportsSurface(m, hall = retainedFoundryBodyLightOwnerKey(m.onBeforeCompile)) {
  if (!m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.transparent || m.opacity !== 1
      || m.blending !== THREE.NormalBlending || m.alphaTest || m.alphaHash || m.alphaToCoverage
      || m.stencilWrite || m.polygonOffset || m.clippingPlanes || m.displacementMap || m.bumpMap
      || m.lightMap || m.alphaMap || m.wireframe || m.userData.sfHitFlashClone) return false;
  return surfaceRole(m) !== MATERIAL_ABI_ROLE.GLASS && supportsHooks(m, hall);
}

function supportsHooks(m, hall) {
  if (m.onBeforeRender !== native.onBeforeRender && !hasAttestedIllustratedPlowRimHook(m)) return false;
  if (typeof m.customProgramCacheKey !== 'function') return false;
  const d = m.userData;
  if (m.onBeforeCompile === native.onBeforeCompile) {
    return !d.spacefaceIllustratedSurface && !d.spacefacePackedOrmSingleSample && !d.spacefaceLampChannel
      && (m.customProgramCacheKey === native.customProgramCacheKey || m.customProgramCacheKey() === '');
  }
  if (!isKnownGeometryPreservingShaderHook(m.onBeforeCompile)) return false;
  const family = canonicalizeSurfaceProgramFamilyKey(m.customProgramCacheKey());
  return !!family && family.split('|').every(token =>
    (token === ILLUSTRATED_SURFACE_KEY && d.spacefaceIllustratedSurface === token)
    || (token === FOUNDRY_BODY_LIGHT_PROGRAM && hall !== undefined)
    || (token === packedOrm && d.spacefacePackedOrmSingleSample)
    || (token === LAMP_BUS_VERSION && d.spacefaceLampChannel));
}

// A Texture clone can share its image while selecting a different UV channel,
// sampler or transform. Read the effective transform without updating a borrowed
// matrix (offset/repeat edits need not have reached updateMatrix yet).
function textureBindingKey(t) {
  if (!t) return '';
  const image = t.image;
  const transform = t.matrixAutoUpdate
    ? [t.offset.x, t.offset.y, t.repeat.x, t.repeat.y, t.center.x, t.center.y, t.rotation]
    : t.matrix?.elements;
  return JSON.stringify([
    t.source?.uuid || t.userData?.spacefaceSourceKey || image?.currentSrc || image?.src || image?.uuid || t.uuid,
    t.mapping, t.channel, t.colorSpace, t.format, t.type, t.internalFormat, t.flipY, t.premultiplyAlpha,
    t.wrapS, t.wrapT, t.minFilter, t.magFilter, t.anisotropy, t.generateMipmaps, t.compareFunction,
    transform, image?.width, image?.height,
  ]);
}

export function vertexLayoutKey(geometry) {
  if (!geometry) return 'no-geometry';
  const attrs = geometry.attributes;
  const layout = Object.keys(attrs).sort().map(name => {
    const a = attrs[name];
    return [name, a.itemSize, +a.normalized, a.array.constructor.name, a.gpuType,
      a.data?.stride, a.offset, a.isFloat16BufferAttribute].join(':');
  });
  return (geometry.index?.array.constructor.name || 'unindexed') + '|' + layout.join(',');
}

// Material.copy resets Standard's defines even though they affect the program.
export function cloneSurfaceSource(source) {
  const material = cloneMaterialPreservingShaderHooks(source);
  if (source.defines) material.defines = { ...source.defines };
  if (source.onBeforeRender !== native.onBeforeRender) material.onBeforeRender = source.onBeforeRender;
  return material;
}

function surfaceRole(m) {
  const d = m.userData;
  return d.spacefaceMaterialAbi || (d.spacefaceSharedMaterialRole
    ? sharedMaterialAbiRole(d.spacefaceSharedMaterialRole) : materialAbiRoleFromAuthored(d.spacefaceMaterialRole));
}

// A fresh Standard answers with the source of Three's empty hook. Binding a
// presentation mesh and cloning a carrier both canonicalize that to ''. Read
// the same spelling before binding without changing the borrowed material.
function programSignature(m) {
  if (m.customProgramCacheKey === native.customProgramCacheKey) {
    const input = Object.create(m);
    input.customProgramCacheKey = () => '';
    return canonicalProgramSpecimenSignature(input, {});
  }
  return canonicalProgramSpecimenSignature(m, {});
}

// The parts library must preserve the same bindings before a fitting even
// exists. Otherwise a sampler or private hook could be lost in the kit pool.
export function authoredBindingKey(m, owner = m) {
  const hall = retainedFoundryBodyLightOwnerKey(m.onBeforeCompile);
  if (!m.userData?.spacefaceTriplanarRock && !supportsHooks(m, hall)) return owner.uuid;
  if (isGlassMaterial(m)) return programSignature(m) + '|' + directBindings(m, hall);
  return programSignature(m) + '|' + drawBindings(m, hall)
    + '|' + [m.opacity, m.alphaTest, m.envMapIntensity].join(',');
}

function drawBindings(m, hall) {
  const d = m.userData;
  const stencil = d.spacefaceHullStencils, wear = d.spacefaceHullWear;
  // Three's program axes exclude the bound textures and uniform values.
  // Keep the latter in the draw key only. The hall owns its light and flare
  // maps, and only an explicit environment uses a draw-wide intensity.
  const bindings = JSON.stringify([
    hall, m.depthTest, m.depthWrite, m.depthFunc, m.colorWrite, m.shadowSide,
    m.side, m.transparent === true, m.blending, m.premultipliedAlpha === true,
    m.forceSinglePass === true, m.vertexColors === true,
    m.normalScale?.x, m.normalScale?.y, m.aoMapIntensity, m.normalMapType,
    // Effective tints and physical factors a direct glass/canopy draw reads
    // from the material itself. Opaque instanced carriers carry paint, light
    // and roughness per row instead, so these stay out of their grouping.
    colorKey(m.specularColor), m.specularIntensity,
    colorKey(m.attenuationColor), m.attenuationDistance, m.ior, m.thickness,
    m.sheen, colorKey(m.sheenColor), m.sheenRoughness,
    m.anisotropy, m.anisotropyRotation, m.iridescence, m.iridescenceIOR, m.iridescenceThicknessRange,
    m.dispersion,
    m.clearcoatNormalScale?.x, m.clearcoatNormalScale?.y,
    m.envMap && m.envMapIntensity, m.envMap && m.envMapRotation?.toArray(),
    d.spacefaceLampChannel, d.sfHostile, d.sfHostileWeight, d.spacefaceIllustratedPigment,
    d.spacefaceHullLayout?.center, d.spacefaceHullLayout?.size,
    d.spacefaceSharedMaterialRole === 'rock' || (!d.spacefaceSharedMaterialRole && d.spacefaceMaterialRole === 'geology'),
    stencil?.center, stencil?.size, stencil?.strength, wear?.center, wear?.size, wear?.strength,
  ]);
  const maps = TEXTURE_SLOTS.map(slot => textureBindingKey(m[slot]));
  maps.push(textureBindingKey(stencil?.texture), textureBindingKey(wear?.texture));
  return bindings + '|' + maps.join('|');
}

function colorKey(color) {
  if (!color) return null;
  if (typeof color.toArray === 'function') return color.toArray();
  if (typeof color.getHexString === 'function') return color.getHexString();
  return null;
}

// A direct draw has no per-row finish: every effective tint, opacity and
// surface factor lives on the material, so the descriptor keys all of them.
function directBindings(m, hall) {
  return drawBindings(m, hall) + '|' + JSON.stringify([
    colorKey(m.color), colorKey(m.emissive), m.emissiveIntensity,
    colorKey(m.specular), m.shininess, m.roughness, m.metalness, m.opacity, m.alphaTest, m.envMapIntensity,
    m.lightMapIntensity, m.bumpScale, m.displacementScale, m.displacementBias,
    m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits, m.blendSrc, m.blendDst,
    m.blendEquation, m.blendSrcAlpha, m.blendDstAlpha, m.blendEquationAlpha,
    m.transmission, m.clearcoat, m.clearcoatRoughness, m.alphaHash === true, m.alphaToCoverage === true,
  ]);
}

// Glass stays a direct transparent draw: Three sorts it in the transparent
// list and it never enters an instanced/multi-draw carrier. It still resolves
// through the same descriptor so warm and live paths derive one identity.
export function isGlassMaterial(m) {
  if (!m?.userData) return false;
  if (surfaceRole(m) === MATERIAL_ABI_ROLE.GLASS || m.userData?.spacefaceCanopy === true) return true;
  if (Number(m.transmission) > 0) return true;
  if (m.transparent !== true) return false;
  return m.isMeshPhysicalMaterial === true
    || /canopy|cockpit.?glass|glass|windscreen/i.test(String(m.name || ''));
}

function glassNeedsPolicy(m) {
  return Number(m.transmission) > 0 || m.userData?.forgeFinish === 'glass';
}

export function prepareGlassCopy(source, tags) {
  const copy = cloneSurfaceSource(source);
  prepareCanopyMaterial(copy);
  const canopy = tags?.canopy || copy.userData?.spacefaceCanopy === true
    || /canopy|cockpit.?glass/i.test(String(copy.name || ''));
  if (shouldUseTransparentSinglePass(copy, { canopy, decal: tags?.decal })) copy.forceSinglePass = true;
  return copy;
}

function describeGlassMaterial(source, packageCopies) {
  let m = source;
  if (packageCopies || glassNeedsPolicy(source)) {
    m = prepareGlassCopy(source);
    if (packageCopies) {
      packageCopies.add(m);
      canonicalizeAuthoredProgramState(m);
    }
  }
  const hall = retainedFoundryBodyLightOwnerKey(m.onBeforeCompile);
  return { source: m, role: surfaceRole(m), hall,
    program: programSignature(m), bindings: directBindings(m, hall), direct: true };
}

function describeMaterial(source, packageCopies) {
  if (isGlassMaterial(source)) return describeGlassMaterial(source, packageCopies);
  const hall = retainedFoundryBodyLightOwnerKey(source.onBeforeCompile);
  if (!supportsSurface(source, hall)) return null;
  // Sector leases supply raw kit materials. Compare the state that flight
  // actually compiles, leaving the borrowed package (and previews) untouched.
  let m = source;
  if (packageCopies) {
    m = cloneSurfaceSource(source);
    packageCopies.add(m);
    canonicalizeAuthoredProgramState(m);
  }
  return { source: m, role: surfaceRole(m), hall,
    program: programSignature(m), bindings: drawBindings(m, hall) };
}

// Cache only within one synchronous fitting or warm slice. An intervening
// admission may replace attributes, hooks or samplers without a version bump.
export function createSurfaceResolver(packageCopies) {
  const materials = new Map(), layouts = new Map();
  return function resolve(source, geometry) {
    if (!source || !geometry?.attributes.position || geometry.drawRange.start !== 0
        || geometry.drawRange.count !== Infinity) return null;
    let material = materials.get(source);
    if (material === undefined) {
      material = describeMaterial(source, packageCopies);
      materials.set(source, material);
    }
    if (!material) return null;
    let layout = layouts.get(geometry);
    if (!layout) {
      layout = vertexLayoutKey(geometry);
      layouts.set(geometry, layout);
    }
    const program = material.program + '|' + layout;
    return { material, program, key: program + '|' + material.bindings, direct: material.direct === true };
  };
}

// Only after grouping compatible geometries do we know which vertex path
// will carry the rows. Three selects the corresponding built-in shader define.
export function surfaceCarrier(surface, batched) {
  if (surface.direct) {
    return { direct: true, batched: false, material: surface.material,
      program: 'direct:' + surface.program, key: 'direct:' + surface.key };
  }
  const layout = batched ? 'batch:' : 'instance:';
  return { batched, material: surface.material, program: layout + surface.program, key: layout + surface.key };
}

const SURFACE_VARYINGS = `
  varying vec4 vBodyPaint;
  varying vec4 vBodyLight;
  varying vec4 vBodyFinish;
  varying vec4 vBodyMark;
`;

export function createSurfaceMaterial(source, role) {
  const material = cloneSurfaceSource(source);
  normalizeMaterialAbi(material, null, { abiRole: role });
  const hook = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    hook.call(this, shader, renderer);
    // Native multi-draw sorts/culls through its indirect table. The same slot
    // must select the matrix and the finish, including after an LOD switch.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        ${SURFACE_VARYINGS}
        #ifdef USE_BATCHING
          uniform highp sampler2D batchingFinishTexture;
        #else
          attribute vec4 sfBodyPaint;
          attribute vec4 sfBodyLight;
          attribute vec4 sfBodyFinish;
          attribute vec4 sfBodyMark;
        #endif`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        #ifdef USE_BATCHING
          int body = int(getIndirectIndex(gl_DrawID));
          vBodyPaint = texelFetch(batchingFinishTexture, ivec2(0, body), 0);
          vBodyLight = texelFetch(batchingFinishTexture, ivec2(1, body), 0);
          vBodyFinish = texelFetch(batchingFinishTexture, ivec2(2, body), 0);
          vBodyMark = texelFetch(batchingFinishTexture, ivec2(3, body), 0);
        #else
          vBodyPaint = sfBodyPaint;
          vBodyLight = sfBodyLight;
          vBodyFinish = sfBodyFinish;
          vBodyMark = sfBodyMark;
        #endif`)
      .replace('vPlowRim = sfPlowRim;', 'vPlowRim = vBodyFinish.x;');
    // Packed ORM expands both of these chunks itself. Keep its single fetch
    // and all illustrated/stencil work, replacing only the four input factors.
    shader.fragmentShader = SURFACE_VARYINGS + shader.fragmentShader
      .replace('vec4( diffuse, opacity )', 'vec4( vBodyPaint.rgb, opacity )')
      .replace('totalEmissiveRadiance = emissive;', 'totalEmissiveRadiance = vBodyLight.rgb;')
      .replace('#include <roughnessmap_fragment>', THREE.ShaderChunk.roughnessmap_fragment)
      .replace('#include <metalnessmap_fragment>', THREE.ShaderChunk.metalnessmap_fragment)
      .replace('roughnessFactor = roughness;', 'roughnessFactor = vBodyPaint.w;')
      .replace('metalnessFactor = metalness;', 'metalnessFactor = vBodyLight.w;')
      .replace('float phase = sfLampShape.w;', 'float phase = vBodyFinish.w;')
      .replaceAll('sfAuthoredEnv *', material.envMap ? '1.0 *' : 'vBodyFinish.z *')
      .replace('uniform float sfLayoutKind;', '')
      .replace('uniform vec3 sfLayoutAccent;', '')
      .replace('uniform float sfLayoutStrength;', '')
      .replaceAll('sfLayoutKind', 'vBodyMark.w')
      .replaceAll('sfLayoutAccent', 'vBodyMark.rgb')
      .replaceAll('sfLayoutStrength', 'vBodyFinish.w')
      .replace('uniform float sfFrost;', '')
      .replaceAll('sfFrost', 'vBodyFinish.y');
  };
  registerGeometryPreservingShaderHook(material.onBeforeCompile, hook);
  material.customProgramCacheKey = () => key + '|sf-body-surface-v2|' + (material.envMap ? 'authored' : 'scene');
  material.needsUpdate = true;
  return material;
}
