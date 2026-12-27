// Resolve the immutable part of a fitted draw at admission. The scene owns
// the resulting carriers. Paint, light and finish stay on the fitted rows.
import * as THREE from 'three';
import { LAMP_BUS_VERSION, LAMP_CHANNELS } from '../../data/lampChannels.js';
import { MATERIAL_ABI_ROLE, materialAbiRoleFromAuthored, normalizeMaterialAbi } from '../materialAbi.js';
import { sharedMaterialAbiRole, sharedMaterialRoleFromAuthored } from '../sharedMaterialRoles.js';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';
import { STRIKE_COLORS } from '../vfx/bodyHitRead.js';
import { SEAM_FRAGMENT, SEAM_VERTEX } from '../hullSeam.js';
import { prepareCanopyMaterial } from '../canopyMaterialPolicy.js';
import { shouldUseTransparentSinglePass } from '../transparentSinglePassPolicy.js';
import {
  canonicalizeSurfaceProgramFamilyKey, hasAttestedIllustratedPlowRimHook, hostileRimParams, ILLUSTRATED_SURFACE_KEY,
  installIllustratedSurface,
} from '../illustratedSurface.js';
import { FOUNDRY_BODY_LIGHT_PROGRAM, retainedFoundryBodyLightOwnerKey } from '../arenaSets/foundryStoredLightMaterial.js';
import { isKnownGeometryPreservingShaderHook, registerGeometryPreservingShaderHook } from '../shaderPoseProvenance.js';
import { canonicalizeAuthoredProgramState, canonicalProgramSpecimenSignature } from '../programCanon.js';

export const ROCK_TRIPLANAR_TOKEN = 'spaceface-rock-triplanar-v1';
export const WRECK_BURNT_PLATE_TOKEN = 'spaceface-wreck-burnt-plate-v1';
const native = THREE.Material.prototype;
const packedOrm = 'spaceface-packed-orm-single-sample-v1';

// Registered procedural finish recipes. One resolver owns material-class
// selection (Standard, Physical clearcoat, ordered glass) and installs
// illustrated shading once, after the class and identity flags. A shared
// recipe resolves to one immutable material per name so the Iron Kraken's
// articulated body, torn pieces and wreck reuse the same surface descriptor;
// local variants (a creature's own optical response, a wreck's damage tint)
// derive from the same recipe but keep their uniforms to themselves and are
// released explicitly on retirement.
export const FINISH_RECIPES = Object.freeze({
  ivory_enamel: Object.freeze({
    physical: true,
    properties: Object.freeze({ color: 0xd6d4ca, metalness: .08, roughness: .31,
      clearcoat: .32, clearcoatRoughness: .22 }),
  }),
  carbon_machinery: Object.freeze({
    properties: Object.freeze({ color: 0x171b1e, metalness: .22, roughness: .40 }),
  }),
  safety_vermilion: Object.freeze({
    properties: Object.freeze({ color: 0xf25022, metalness: .08, roughness: .36 }),
  }),
  machined_titanium: Object.freeze({
    properties: Object.freeze({ color: 0xaab2b3, metalness: .58, roughness: .28 }),
  }),
  coated_optical_glass: Object.freeze({
    physical: true,
    properties: Object.freeze({ color: 0x071015, metalness: .16, roughness: .085,
      clearcoat: 1, clearcoatRoughness: .07 }),
  }),
  inspection_glass: Object.freeze({
    physical: true, orderedGlass: true,
    properties: Object.freeze({ color: 0x384549, metalness: .25, roughness: .17,
      transparent: true, opacity: .34, depthWrite: false, clearcoat: .65, clearcoatRoughness: .16 }),
  }),
  live_optical_response: Object.freeze({
    localOnly: true,
    properties: Object.freeze({ color: 0xff6b24, emissive: 0xff4b13, emissiveIntensity: .25,
      roughness: .42, metalness: .2 }),
  }),
});

const sharedFinishMaterials = new Map();
const releasedFinishMaterials = new WeakSet();

function buildFinishMaterial(name, recipe, overrides, sharedAsset) {
  // Three copies color values into the material's own uniforms.
  const properties = { ...recipe.properties, ...overrides };
  const material = recipe.physical
    ? new THREE.MeshPhysicalMaterial(properties)
    : new THREE.MeshStandardMaterial(properties);
  material.name = `IronKraken_${name}`;
  material.userData = {
    ...(material.userData || {}),
    spacefaceFinish: 'forge-v1',
    spacefaceFinishName: name,
  };
  if (sharedAsset) material.userData.spacefaceSharedAsset = true;
  if (recipe.orderedGlass) {
    // Ordered glass stays a distinct direct draw; the shared canopy policy is
    // idempotent and leaves non-transmissive inspection glass as authored.
    prepareCanopyMaterial(material);
  } else {
    // Illustrated shading installs once, after the class and flags are final.
    installIllustratedSurface(material);
  }
  if (!sharedAsset) {
    // Local variants release exactly once, whether the owner's teardown calls
    // releaseLocalFinish or the generic detached-object disposer walks them.
    const dispose = material.dispose.bind(material);
    material.dispose = () => {
      if (releasedFinishMaterials.has(material)) return;
      releasedFinishMaterials.add(material);
      dispose();
    };
  }
  return material;
}

/** The frozen registered recipe for a finish name, or null. */
export function finishRecipeFor(name) {
  return Object.hasOwn(FINISH_RECIPES, name) ? FINISH_RECIPES[name] : null;
}

/**
 * Resolve a shared registered finish. One immutable material per recipe is
 * owned by this registry (spacefaceSharedAsset), so live hull, debris and
 * wreck draw the same descriptor and program without minting variants.
 */
export function resolveSharedFinish(name) {
  const recipe = finishRecipeFor(name);
  if (!recipe || recipe.localOnly) return null;
  let material = sharedFinishMaterials.get(name);
  if (!material) {
    material = buildFinishMaterial(name, recipe, null, true);
    sharedFinishMaterials.set(name, material);
  }
  return material;
}

/**
 * Create a local finish from the same registered recipe. Uniform overrides
 * (damage tint, a creature's own light response) stay on this private
 * material; the owner releases it through releaseLocalFinish on retirement.
 */
export function createLocalFinish(name, overrides = null) {
  const recipe = finishRecipeFor(name);
  if (!recipe) return null;
  return buildFinishMaterial(name, recipe, overrides, false);
}

/** Release a local finish once. Shared registry finishes are never released here. */
export function releaseLocalFinish(material) {
  if (!material || material.userData?.spacefaceSharedAsset || releasedFinishMaterials.has(material)) return false;
  material.dispose();
  return releasedFinishMaterials.has(material);
}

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
      || m.lightMap || m.alphaMap || m.wireframe || (m.userData.sfHitFlashClone && m.userData.sfHitFlashClone !== 'handoff')) return false;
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
    || (token === ROCK_TRIPLANAR_TOKEN && d.spacefaceTriplanarRock && d.sfRockFactors)
    || (token === packedOrm && d.spacefacePackedOrmSingleSample)
    || (token === LAMP_BUS_VERSION && d.spacefaceLampChannel)
    || (token === WRECK_BURNT_PLATE_TOKEN && d.spacefaceWreckBurntPlate));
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

const AUTHORED_SEMANTIC_TINT_ROLES = Object.freeze({
  hull: 'hull',
  painted_hull: 'hull',
  painted_armor: 'hull',
  coated_hull: 'hull',
  accent: 'accent',
  livery: 'accent',
  painted_accent: 'accent',
  mechanical: 'dark',
  recessed_mechanical: 'dark',
  dark_composite: 'dark',
  drive: 'thruster',
  thruster: 'thruster',
});

export function authoredSurfaceTintRole(tags = {}, material = null) {
  if (tags.canopy) return 'none';
  const driveFinish = material?.userData?.spacefaceDriveFinish;
  if (driveFinish === 'solid-emitter' || driveFinish === 'hardware') return 'none';
  // Engine exports historically inherited `tint: hull` from their structural parent. A plume is
  // never hull paint: honoring that inherited tag turns its emissive disk neutral-white after tone
  // mapping. Give the live exhaust the faction thruster role before considering inherited tags.
  if (tags.drive === 'plume') return 'thruster';
  // Blender/glTF material extras are the authored physical-surface authority. Preserve native
  // geology, markings, signals and functional station surfaces instead of multiplying every map by
  // an inherited hull tint. Coated hull/accent and structural machinery remain palette-addressable.
  const paletteIntent = String(material?.userData?.spacefacePaletteTint || '')
    .trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (['none', 'hull', 'accent', 'dark', 'thruster'].includes(paletteIntent)) return paletteIntent;
  const semanticRole = String(material?.userData?.spacefaceMaterialRole || '')
    .trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (AUTHORED_SEMANTIC_TINT_ROLES[semanticRole]) return AUTHORED_SEMANTIC_TINT_ROLES[semanticRole];
  if (semanticRole && [
    'geology', 'warning', 'signal', 'glass', 'canopy_glass', 'sensor_lens', 'radiator', 'docking',
    'service', 'ceramic', 'engine_ceramic', 'rubber', 'repair', 'exposed_alloy', 'heat_affected_alloy',
    'copper_coil', 'maintenance_mark',
  ].includes(semanticRole)) return 'none';
  if (tags.damageRole === 'navLight' || tags.damageRole === 'sensor') return 'accent';
  const source = String(material && material.name || '').toLowerCase();
  if (/(?:glass|canopy|windscreen)/.test(source)) return 'none';
  if (/(?:thruster|drive[_ -]?(?:aperture|core)|engine[_ -]?(?:glow|core))/.test(source)) return 'thruster';
  // Older modular exports also stamped their whole LOD subtree as `tint: hull`, even where authored
  // material names carry a stronger semantic role. Preserve those authored material families so a
  // fighter keeps dark machinery and accent panels instead of collapsing to one flat grey value.
  if (/(?:warning|hazard)/.test(source)) return 'none';
  if (/(?:accent|trim|livery|stripe)/.test(source)) return 'accent';
  if (/(?:armor|armour|mechanical|machinery|mech|interior|rib|clamp|frame)/.test(source)) return 'dark';
  if (/(?:energy|emiss|emit|glow|nav|display|sensor|mining.?lens)/.test(source)) return 'none';
  if (tags.tint) return String(tags.tint).toLowerCase();
  if (tags.drive) return 'thruster';
  return 'hull';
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

// Intern only while a caller holds the descriptor. Binding keys include texture
// UUIDs and transforms that can change on every new scene. A late cleanup of
// an old binding must not evict its replacement.
const descriptors = new Map();
const retiredDescriptors = new FinalizationRegistry(({ key, ref }) => {
  if (descriptors.get(key) === ref) descriptors.delete(key);
});

function rockValue([r, g, b]) {
  const lum = Math.max(0.0001, r * 0.2126 + g * 0.7152 + b * 0.0722);
  return Math.max(0.72, Math.min(1.15, Math.sqrt(lum / 0.1)));
}

// Direct draws add effective paint separately. Carriers read it from instance rows.
export function resolveSurfaceDescriptor(m, hints = {}) {
  const d = m.userData;
  const tags = hints.tags || {};
  const family = hints.family || d.spacefaceTriplanarRock || null;
  const rock = !!family || d.spacefaceSharedMaterialRole === 'rock'
    || (!d.spacefaceSharedMaterialRole && (d.spacefaceMaterialRole === 'geology' || /^material_stone/i.test(m.name)));
  const sharedRole = rock ? 'rock' : d.spacefaceSharedMaterialRole || sharedMaterialRoleFromAuthored(tags, m);
  const role = rock ? MATERIAL_ABI_ROLE.TERRAIN_PLACE : surfaceRole(m);
  const tintRole = rock ? 'none' : authoredSurfaceTintRole(tags, m);
  const glass = !rock && isGlassMaterial(m);
  const hotSlag = !!d.spacefaceSwarmPebbleHotSlag || (hints.hotSlag === true && (rock || d.spacefaceMaterialRole === 'signal'));
  const rescue = rock && !hotSlag && (hints.rescue === true || !!d.spacefaceRescueRock);
  let stone = null;
  if (family) {
    const saved = d.sfRockFactors;
    const flat = saved?.flat || (hints.flatColor == null ? m.color : new THREE.Color(hints.flatColor)).toArray();
    stone = Object.freeze({ flat: Object.freeze([...flat]), rel: saved?.rel ?? rockValue(m.color.toArray()),
      flatRel: rockValue(flat), frost: hints.frost ?? saved?.frost ?? 0 });
  }
  const industrialFamily = hints.industrialFamily ?? (d.sfFurnaceEmberHex != null
    ? d.sfFurnaceBaseFamily : d.sfIndustrialFamily) ?? null;
  const substance = hints.substance ?? d.sfIndustrialSubstance ?? null;
  const base = d.sfIndustrialBase;
  const baseline = base ? Object.freeze({ ...base,
    emissiveRgb: base.emissiveRgb ? Object.freeze([...base.emissiveRgb]) : null }) : null;
  const hall = retainedFoundryBodyLightOwnerKey(m.onBeforeCompile);
  const program = programSignature(m);
  const maps = TEXTURE_SLOTS.map(slot => textureBindingKey(m[slot]));
  maps.push(textureBindingKey(d.spacefaceHullStencils?.texture), textureBindingKey(d.spacefaceHullWear?.texture));
  const bindings = drawBindings(m, hall, rock) + '|' + maps.join('|');
  const materialRole = rock ? 'geology' : d.spacefaceMaterialRole || null;
  const key = JSON.stringify([program, bindings, role, sharedRole, materialRole, tintRole, glass, rock, family, stone,
    hotSlag, rescue, industrialFamily, substance, baseline, d.spacefaceFinish, d.forgeFinish, d.sfHostile, d.sfHostileWeight]);
  let descriptor = descriptors.get(key)?.deref();
  if (!descriptor) {
    // What the paint is called (its role, tint family and Forge finish) steers how a ship is painted. By the time
    // it is a row, only a rock or a hot surface still shades by it. The hostile rim lights painted plate alone, so
    // a lamp or an engine is the same lamp on a light raider and on a heavy one.
    const rim = d.spacefaceIllustratedSurface ? hostileRimParams(d).rim : 0;
    const carrier = rock || glass || hotSlag || industrialFamily || substance ? key
      : program + '|' + bindings + '|' + role + '|' + rim;
    descriptor = Object.freeze({ key, carrier, program, bindings, maps: Object.freeze(maps), role, sharedRole, materialRole,
      tintRole, glass, rock, family, stone, hotSlag, rescue, industrialFamily, substance, baseline });
    const ref = new WeakRef(descriptor);
    descriptors.set(key, ref);
    retiredDescriptors.register(descriptor, { key, ref });
  }
  return descriptor;
}

// A factory with one known shader per program can share its direct surfaces
// without granting arbitrary authored hooks admission to the carrier path.
export function proceduralSurfaceKey(m) {
  return resolveSurfaceDescriptor(m).key + '|' + directBindings(m);
}

export function authoredBindingKey(m, owner = m, descriptor = resolveSurfaceDescriptor(m), allowTint = false) {
  const hall = retainedFoundryBodyLightOwnerKey(m.onBeforeCompile);
  const privateHook = !supportsHooks(m, hall);
  const painted = allowTint && !descriptor.glass && !m.transparent && m.depthWrite !== false
    && descriptor.sharedRole !== 'plume' && descriptor.sharedRole !== 'canopy';
  const coarse = painted && !descriptor.industrialFamily && !descriptor.rock;
  const tintable = painted && m.userData.spacefaceFinish !== 'forge-v1' && descriptor.tintRole !== 'none';
  return descriptor.key + '|' + (privateHook ? owner.uuid : '') + '|' + directBindings(m, tintable, coarse);
}

function drawBindings(m, hall, rock) {
  const d = m.userData;
  const stencil = d.spacefaceHullStencils, wear = d.spacefaceHullWear;
  // Three's program axes exclude the bound textures and uniform values.
  // Keep the latter in the draw key only. The hall owns its light and flare
  // maps, and only an explicit environment uses a draw-wide intensity.
  const bindings = JSON.stringify([
    hall, m.depthTest, m.depthWrite, m.depthFunc, m.colorWrite, m.shadowSide,
    m.side, m.transparent === true, m.blending, m.premultipliedAlpha === true,
    m.forceSinglePass === true, m.vertexColors === true,
    m.normalMap && m.normalScale.x, m.normalMap && m.normalScale.y, m.aoMapIntensity, m.normalMapType,
    // Effective tints and physical factors a direct glass/canopy draw reads
    // from the material itself. Opaque instanced carriers carry paint, light
    // and roughness per row instead, so these stay out of their grouping.
    colorKey(m.specularColor), m.specularIntensity,
    colorKey(m.attenuationColor), m.attenuationDistance, m.ior, m.thickness,
    m.sheen, colorKey(m.sheenColor), m.sheenRoughness,
    m.anisotropy, m.anisotropyRotation, m.iridescence, m.iridescenceIOR, m.iridescenceThicknessRange,
    m.dispersion, m.clearcoat, m.clearcoatRoughness,
    m.clearcoatNormalScale?.x, m.clearcoatNormalScale?.y,
    m.envMap && m.envMapIntensity, m.envMap && m.envMapRotation?.toArray(),
    lampRhythm(d.spacefaceLampChannel), d.spacefaceIllustratedPigment,
    d.spacefaceHullLayout?.center, d.spacefaceHullLayout?.size,
    rock,
    stencil?.center, stencil?.size, stencil?.strength, wear?.center, wear?.size,
  ]);
  return bindings;
}

// The row carries where a lamp is in its cycle, so port and starboard, half a cycle apart, are one rhythm.
const lampRhythms = new Map(Object.entries(LAMP_CHANNELS).map(([id, { offset, ...shape }]) => [id, JSON.stringify(shape)]));
function lampRhythm(channel) {
  return lampRhythms.get(channel) || channel;
}

function colorKey(color) {
  if (!color) return null;
  if (typeof color.toArray === 'function') return color.toArray();
  if (typeof color.getHexString === 'function') return color.getHexString();
  return null;
}

// A direct draw has no per-row finish: every effective tint, opacity and
// surface factor lives on the material, so the descriptor keys all of them.
function directBindings(m, tintable = false, coarse = false) {
  const factor = value => coarse && Number.isFinite(value) ? value.toFixed(2) : value;
  return JSON.stringify([
    m.userData.spacefaceLampChannel, m.userData.spacefaceHullWear?.strength, tintable ? null : colorKey(m.color), colorKey(m.emissive),
    coarse && m.emissive?.getHex() === 0 ? null : factor(m.emissiveIntensity),
    colorKey(m.specular), m.shininess, factor(m.roughness), factor(m.metalness), m.opacity, m.alphaTest, m.envMapIntensity,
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

// Both raw preflight mounts borrow the package's optical source. The
// installed ship uses reflective flight glass, so link that layout here.
// Each incoming lease retains its copies through arrival and disposes them
// on departure. A crystal or a station window keeps its own optical policy.
export function fitWarmCanopy(draw, copies) {
  const source = draw.material;
  if (!(source?.transmission > 0) || !source.userData?.spacefaceCanopy) return;
  let glass = copies.get(source);
  if (!glass) {
    glass = prepareGlassCopy(source, { canopy: true });
    glass.userData.spacefaceSharedAsset = true;
    copies.set(source, glass);
  }
  draw.material = glass;
}

function describeMaterial(source, packageCopies, copies) {
  const hall = retainedFoundryBodyLightOwnerKey(source.onBeforeCompile);
  const descriptor = resolveSurfaceDescriptor(source);
  const direct = descriptor.glass;
  if (!direct && !supportsSurface(source, hall)) return null;
  let m = source;
  if (packageCopies || (direct && glassNeedsPolicy(source))) {
    // Preserve the row's source values even when multiple paints fit one carrier.
    const key = authoredBindingKey(source, source, descriptor);
    m = copies.get(key);
    if (!m) {
      m = direct ? prepareGlassCopy(source) : cloneSurfaceSource(source);
      if (packageCopies) {
        packageCopies.add(m);
        canonicalizeAuthoredProgramState(m);
      }
      copies.set(key, m);
    }
  }
  const effective = m === source ? descriptor : resolveSurfaceDescriptor(m);
  return { source: m, descriptor: effective, role: effective.role, hall, direct,
    program: effective.program, bindings: direct ? authoredBindingKey(m, source, effective) : effective.carrier };
}

// Cache only within one synchronous fitting or warm slice. An intervening
// admission may replace attributes, hooks or samplers without a version bump.
export function createSurfaceResolver(packageCopies) {
  const materials = new Map(), layouts = new Map(), copies = new Map();
  return function resolve(source, geometry) {
    if (!source || !geometry?.attributes.position || geometry.drawRange.start !== 0
        || geometry.drawRange.count !== Infinity) return null;
    let material = materials.get(source);
    if (material === undefined) {
      material = describeMaterial(source, packageCopies, copies);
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
  varying vec4 vBodyWear;
  varying vec4 vBodyStrike;
`;

// Where a shot or a body landed: the plates round that spot flare in the colour of whose hit it was,
// strongest on the faces turned to it. xy is the distance from the spot in reaches, z its power, w its colour.
const STRIKE_VERTEX = `
  vBodyStrike = vec4(0.0);
  if (strikeRow.z > 0.5) {
    float strikeReach = floor(strikeRow.z / 256.0);
    vBodyStrike.z = (strikeRow.z - strikeReach * 256.0) / 255.0;
    vBodyStrike.w = floor(strikeReach / 4096.0);
    strikeReach = (strikeReach - vBodyStrike.w * 4096.0) * 0.25;
    vBodyStrike.xy = (bodyAt.xz - strikeRow.xy) / strikeReach;
  }
`;
// Where this vertex and its part's own forward are on the table, for the two terms that need a place.
const BODY_PLACE_VERTEX = `
  vec4 bodyAt = vec4(0.0);
  vec4 bodyAxis = vec4(0.0);
  if (strikeRow.z > 0.5 || seamKind > 15.5) {
    bodyAt = vec4(transformed, 1.0);
    bodyAxis = vec4(1.0, 0.0, 0.0, 0.0);
    #ifdef USE_BATCHING
      bodyAt = batchingMatrix * bodyAt;
      bodyAxis = batchingMatrix * bodyAxis;
    #endif
    #ifdef USE_INSTANCING
      bodyAt = instanceMatrix * bodyAt;
      bodyAxis = instanceMatrix * bodyAxis;
    #endif
    bodyAt = modelMatrix * bodyAt;
    bodyAxis = modelMatrix * bodyAxis;
  }
`;
const STRIKE_FRAGMENT = `
  if (vBodyStrike.z > 0.0) {
    float strikeFall = 1.0 - smoothstep(0.15, 1.0, length(vBodyStrike.xy));
    vec3 strikeTone = ${STRIKE_COLORS.map((c) => `vec3(${c.map((v) => v.toFixed(3)).join(', ')})`)
    .reduce((out, c, i) => (i ? `(vBodyStrike.w > ${i - 1}.5 ? ${c} : ${out})` : c), '')};
    totalEmissiveRadiance += strikeTone * (vBodyStrike.z * strikeFall * strikeFall * 2.4);
  }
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
          attribute vec4 sfBodyWear;
        #endif`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vec3 strikeRow;
        #ifdef USE_BATCHING
          int body = int(getIndirectIndex(gl_DrawID));
          vBodyPaint = texelFetch(batchingFinishTexture, ivec2(0, body), 0);
          vBodyLight = texelFetch(batchingFinishTexture, ivec2(1, body), 0);
          vBodyFinish = texelFetch(batchingFinishTexture, ivec2(2, body), 0);
          vBodyMark = texelFetch(batchingFinishTexture, ivec2(3, body), 0);
          vec4 wearRow = texelFetch(batchingFinishTexture, ivec2(4, body), 0);
          vBodyWear = vec4(wearRow.x, 0.0, 0.0, 0.0);
          strikeRow = wearRow.yzw;
        #else
          vBodyPaint = sfBodyPaint;
          vBodyLight = sfBodyLight;
          vBodyFinish = sfBodyFinish;
          vBodyMark = sfBodyMark;
          vBodyWear = vec4(sfBodyWear.x, 0.0, 0.0, 0.0);
          strikeRow = sfBodyWear.yzw;
        #endif
        // One lane is the accent, two the hull's place, the last the layout kind under its seams.
        float seamKind = vBodyMark.w;
        vec2 seamCentre = vBodyMark.yz;
        float accentBits = vBodyMark.x;
        vBodyMark = vec4(vec3(floor(accentBits / 65536.0), mod(floor(accentBits / 256.0), 256.0),
          mod(accentBits, 256.0)) / 255.0, mod(seamKind, 16.0));`)
      .replace('#include <project_vertex>',
        `#include <project_vertex>${BODY_PLACE_VERTEX}${STRIKE_VERTEX}${SEAM_VERTEX}
        vBodyWear.yzw = seam;`)
      .replace('vPlowRim = sfPlowRim;', 'vPlowRim = vBodyFinish.x;');
    // Packed ORM expands both of these chunks itself. Keep its single fetch
    // and all illustrated/stencil work, replacing only the four input factors.
    // A wreck's seams gate its own ember, and what strikes it lights it after that.
    const seams = shader.fragmentShader.match(/totalEmissiveRadiance = sfWreckSeam\([^;]*;/)?.[0];
    const lit = seams || '#include <emissivemap_fragment>';
    shader.fragmentShader = SURFACE_VARYINGS + shader.fragmentShader
      .replace('vec4( diffuse, opacity )', 'vec4( vBodyPaint.rgb, opacity )')
      .replace('totalEmissiveRadiance = emissive;', 'totalEmissiveRadiance = vBodyLight.rgb;')
      .replace(lit, `${lit.replace(' emissive ', ' vBodyLight.rgb ')}${STRIKE_FRAGMENT}${SEAM_FRAGMENT}`)
      .replace('#include <roughnessmap_fragment>', THREE.ShaderChunk.roughnessmap_fragment)
      .replace('#include <metalnessmap_fragment>', THREE.ShaderChunk.metalnessmap_fragment)
      .replace('roughnessFactor = roughness;', 'roughnessFactor = vBodyPaint.w;')
      .replace('metalnessFactor = metalness;', 'metalnessFactor = vBodyLight.w;')
      .replace('float phase = sfLampShape.w;', 'float phase = vBodyFinish.w;')
      .replaceAll('sfAuthoredEnv *', 'vBodyFinish.z *')
      .replace('uniform float sfLayoutKind;', '')
      .replace('uniform vec3 sfLayoutAccent;', '')
      .replace('uniform float sfLayoutStrength;', '')
      .replaceAll('sfLayoutKind', 'vBodyMark.w')
      .replaceAll('sfLayoutAccent', 'vBodyMark.rgb')
      .replaceAll('sfLayoutStrength', 'vBodyFinish.w')
      .replace('uniform float sfWearStrength;', '')
      .replaceAll('sfWearStrength', 'vBodyWear.x')
      .replace('uniform float sfFrost;', '')
      .replaceAll('sfFrost', 'vBodyFinish.y');
  };
  registerGeometryPreservingShaderHook(material.onBeforeCompile, hook);
  // The carrier reads paint from the seat. It adds no aliases of stock
  // material uniforms, so it can keep the illustrated pass bindings.
  if (hook.sfFlightBeforeRender === material.onBeforeRender) Object.defineProperties(material.onBeforeCompile, {
    sfFlightBeforeRender: { value: material.onBeforeRender },
    sfPassUniforms: { value: hook.sfPassUniforms },
  });
  material.customProgramCacheKey = () => key + '|sf-body-surface-v7';
  material.needsUpdate = true;
  return material;
}

// One lease per scene owns each carrier material. Warm layout construction
// and live range allocation acquire the same entry for an exact carrier key,
// so a warmed specimen and its first live draw submit the same material
// instance. Warm holds are specimens only: invalidate() (device replacement)
// drops them without touching live or pending owners, forgets every cached
// entry so nothing invalid is reused on the new device, and disposes an
// entry only once its last live owner releases it. Entries whose owners have
// all retired stay idle in the lease for the next wave's matching layout;
// invalidate/dispose is what finally releases them, exactly once.
const sceneLeases = new WeakMap();

export function createSurfaceMaterialLease() {
  const entries = new Map();
  function releaseEntry(entry, warm) {
    if (entry.disposed) return;
    if (warm) {
      if (!entry.warmRefs) return;
      entry.warmRefs--;
    }
    if (entry.refs > 0) entry.refs--;
    if (entry.refs > 0 || !entry.invalid) return;
    entry.disposed = true;
    if (entries.get(entry.key) === entry) entries.delete(entry.key);
    entry.material.dispose();
  }
  function flush() {
    for (const entry of entries.values()) {
      entry.invalid = true;
      entry.refs = Math.max(0, entry.refs - entry.warmRefs);
      entry.warmRefs = 0;
      if (entry.refs > 0 || entry.disposed) continue;
      entry.disposed = true;
      entry.material.dispose();
    }
    entries.clear();
  }
  return {
    acquire(carrier, { warm = false } = {}) {
      let entry = entries.get(carrier.key);
      if (!entry) {
        entry = {
          key: carrier.key,
          material: createSurfaceMaterial(carrier.material.source, carrier.material.role),
          refs: 0, warmRefs: 0, invalid: false, disposed: false,
          release() { releaseEntry(entry, false); },
          releaseWarm() { releaseEntry(entry, true); },
        };
        entries.set(carrier.key, entry);
      }
      entry.refs++;
      if (warm) entry.warmRefs++;
      return entry;
    },
    invalidate: flush,
    dispose: flush,
  };
}

export function registerSurfaceMaterialLease(scene, lease) {
  if (scene) sceneLeases.set(scene, lease);
}

export function unregisterSurfaceMaterialLease(scene) {
  if (scene) sceneLeases.delete(scene);
}

export function surfaceMaterialLeaseForScene(scene) {
  return scene ? sceneLeases.get(scene) || null : null;
}

export function sceneAncestor(node) {
  let current = node;
  while (current && !current.isScene) current = current.parent;
  return current || null;
}
