// Canonical authored PBR program state.
//
// Mid-flight shader links were dominated by near-duplicate MeshStandard/Physical programs that
// differed from an already-linked program by one parameter: dithering on/off, or a single texture
// slot present/absent (mapUv, normalMapUv, roughnessMapUv, metalnessMapUv). Every authored PBR
// material passing the admission choke point leaves here with the same texture-slot set — empty
// slots get a neutral 1x1 stand-in that is mathematically pixel-identical to no map — and
// dithering on, so one authored program family serves the whole set.
//
// Slot neutrality: white base/ORM/emissive texels multiply their factor by 1.0 (the AO specular
// occlusion term saturates to 1.0), and a flat (0.5, 0.5, 1.0) float normal texel decodes to
// exactly (0, 0, 1). alphaMap/lightMap/bumpMap/displacementMap and clearcoat stay authored —
// they change blending, UV sets, or the lighting model, not a near-duplicate define.

import * as THREE from 'three';
import { currentResidencyContextGeneration, protectSharedGpuResource } from './residencyManager.js';
import { NOCTURNE_GPU_POINTS } from './nocturne/bridge.js';
import { cloneMaterialPreservingUserData } from './userDataClone.js';
import { openingProgramSubjectKey } from './openingSubmissionPlan.js';

export const PROGRAM_CANON_VERSION = 1;

const CANON_STAMP = 'spacefaceProgramCanon';
const CANON_EXEMPT = 'spacefaceProgramCanonExempt';
// installRoughnessBreakup injects `#ifdef USE_MAP` noise over vMapUv. Filling `map` on a breakup
// material that lacked one would switch that perturbation on — a real output change, not a
// neutral stand-in — so that one slot stays authored on breakup carriers.
const BREAKUP_CACHE_KEY_TOKEN = 'spaceface-surface-breakup';

let whiteSrgbTexture = null;
let whiteLinearTexture = null;
let flatNormalTexture = null;

function neutralTexture(data, type, colorSpace) {
  const texture = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat, type);
  // Only these immutable stand-ins are mathematical identities. An authored
  // 1x1 map can carry real paint or normals. Don't copy the flag to clones.
  texture.isSpacefaceNeutralMap = true;
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.needsUpdate = true;
  // Boundary/residency disposal must never free a texture other materials still sample.
  return protectSharedGpuResource(texture);
}

function canonWhiteSrgbTexture() {
  if (!whiteSrgbTexture) {
    whiteSrgbTexture = neutralTexture(
      new Uint8Array([255, 255, 255, 255]), THREE.UnsignedByteType, THREE.SRGBColorSpace,
    );
  }
  return whiteSrgbTexture;
}

function canonWhiteLinearTexture() {
  if (!whiteLinearTexture) {
    whiteLinearTexture = neutralTexture(
      new Uint8Array([255, 255, 255, 255]), THREE.UnsignedByteType, THREE.NoColorSpace,
    );
  }
  return whiteLinearTexture;
}

function canonFlatNormalTexture() {
  if (!flatNormalTexture) {
    // Float so 0.5 * 2 - 1 is exactly 0 — no decoded axial nibble error.
    flatNormalTexture = neutralTexture(
      new Float32Array([0.5, 0.5, 1.0, 1.0]), THREE.FloatType, THREE.NoColorSpace,
    );
  }
  return flatNormalTexture;
}

function materialCarriesBreakupPatch(material) {
  if (material?.userData?.spacefaceRoughnessBreakup === true) return true;
  try {
    return typeof material?.customProgramCacheKey === 'function'
      && String(material.customProgramCacheKey() || '').includes(BREAKUP_CACHE_KEY_TOKEN);
  } catch (_) {
    return false;
  }
}

/**
 * Give every authored PBR material under `root` the same texture-slot set and dithering=true so
 * one linked program serves every variant. Idempotent via the userData version stamp. Returns
 * counts.
 */
export function canonicalizeAuthoredProgramState(root) {
  const filled = { map: 0, normalMap: 0, roughnessMap: 0, metalnessMap: 0, aoMap: 0, emissiveMap: 0 };
  const report = { materials: 0, changed: 0, dithered: 0, filled, exempt: 0 };
  const seen = new Set();
  const visit = (material) => {
    if (!material || (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial)) return;
    if (seen.has(material)) return;
    seen.add(material);
    const userData = material.userData || (material.userData = {});
    if (userData[CANON_EXEMPT] === true) {
      report.exempt += 1;
      return;
    }
    report.materials += 1;
    if (userData[CANON_STAMP] === PROGRAM_CANON_VERSION) return;
    let changed = false;
    if (material.dithering !== true) {
      material.dithering = true;
      report.dithered += 1;
      changed = true;
    }
    if (!material.map && !materialCarriesBreakupPatch(material)) {
      material.map = canonWhiteSrgbTexture();
      filled.map += 1;
      changed = true;
    }
    // bumpMap already owns the relief slot; a flat normal map on top would be a second program.
    if (!material.normalMap && !material.bumpMap) {
      material.normalMap = canonFlatNormalTexture();
      material.normalMapType = THREE.TangentSpaceNormalMap;
      filled.normalMap += 1;
      changed = true;
    }
    if (!material.roughnessMap) {
      material.roughnessMap = canonWhiteLinearTexture();
      filled.roughnessMap += 1;
      changed = true;
    }
    if (!material.metalnessMap) {
      material.metalnessMap = canonWhiteLinearTexture();
      filled.metalnessMap += 1;
      changed = true;
    }
    if (!material.aoMap) {
      material.aoMap = canonWhiteLinearTexture();
      filled.aoMap += 1;
      changed = true;
    }
    if (!material.emissiveMap) {
      material.emissiveMap = canonWhiteSrgbTexture();
      filled.emissiveMap += 1;
      changed = true;
    }
    userData[CANON_STAMP] = PROGRAM_CANON_VERSION;
    if (changed) {
      material.needsUpdate = true;
      report.changed += 1;
    }
  };
  if (root && typeof root.traverse === 'function') {
    root.traverse((object) => {
      const list = Array.isArray(object && object.material)
        ? object.material
        : (object && object.material ? [object.material] : []);
      for (const material of list) visit(material);
    });
  } else {
    visit(root);
  }
  return report;
}

// ---------------------------------------------------------------------------
// Retained canonical program specimens.
//
// A linked program dies with its last live material: boundary teardown runs
// material.dispose() -> releaseProgram(), and the next admission that needs the
// same key pays another gl.linkProgram in flight. The admission choke point
// already holds every authored material in the exact post-policy state the first
// draw compiles, so for each novel material-state x object-axes signature this
// mounts one tiny specimen mesh inside the admission root for the duration of
// that same preparePipelines() compile. Binding rides the existing pass, so a
// covered key costs no extra linkProgram work; once bound, the never-disposed
// specimen keeps the program resident and every later admission of a matching
// key becomes a cache hit instead of a flight link.

const SPECIMEN_MARKER = 'spacefaceProgramSpecimen';
const SPECIMEN_LIMIT = 512;
const specimensBySignature = new Map();
const mountedDevices = new WeakMap();

// Texture slots and attribute names three's program parameters read. Presence and
// texCoord channel both enter the cache key; texel contents never do.
const SPECIMEN_TEXTURE_SLOTS = Object.freeze([
  'map', 'alphaMap', 'lightMap', 'aoMap', 'bumpMap', 'normalMap', 'displacementMap',
  'emissiveMap', 'metalnessMap', 'roughnessMap', 'anisotropyMap', 'clearcoatMap',
  'clearcoatNormalMap', 'clearcoatRoughnessMap', 'iridescenceMap',
  'iridescenceThicknessMap', 'sheenColorMap', 'sheenRoughnessMap', 'specularMap',
  'specularColorMap', 'specularIntensityMap', 'transmissionMap', 'thicknessMap',
  'gradientMap', 'matcap',
]);
const SPECIMEN_GEOMETRY_ATTRIBUTES = Object.freeze([
  'normal', 'uv', 'uv1', 'uv2', 'uv3', 'tangent', 'color', 'skinIndex', 'skinWeight',
]);

export function canonicalProgramSpecimenPoolSize() {
  return specimensBySignature.size;
}

// Factored signature components: the dedupe signature is a join of a material segment
// (depends only on the material), a geometry segment (only on the geometry) and the
// object flags. Admissions used to rebuild the whole join per draw even when many draws
// share one material/geometry. Each heavy segment is now built once per owner object and
// memoized in a WeakMap, so retention dies with the source object and cannot grow past
// the live materials/geometries. Segments are joins of contiguous slices of the original
// parts array reassembled with the same '|' separator, so output bytes are unchanged.
// A cached segment is reused only after re-reading every field it consumes, plus
// material.version, the customProgramCacheKey function identity, an ordered defines
// entry snapshot and the residency context generation; any relevant flip rebuilds.
// Fields the signature never reads (opacity, name, uniforms) are not compared.
const specimenMaterialComponents = new WeakMap();
const specimenGeometryComponents = new WeakMap();
let specimenSignatureEpoch = 0;

/** Context loss invalidates every pinned program; release the retained specimens so the next
 * admissions mint and re-pin fresh ones against the restored context. */
export function clearCanonicalProgramSpecimens() {
  specimensBySignature.clear();
  linkedSignatures.clear();
  specimenSignatureEpoch += 1;
}

function specimenMaterialScalarComponents(material) {
  return [
    material.blending,
    material.side,
    material.transparent === true ? 1 : 0,
    material.premultipliedAlpha === true ? 1 : 0,
    material.forceSinglePass === true ? 1 : 0,
    Number(material.alphaTest) > 0 ? 1 : 0,
    material.alphaHash === true ? 1 : 0,
    material.alphaToCoverage === true ? 1 : 0,
    material.vertexColors === true ? 1 : 0,
    material.dithering === true ? 1 : 0,
    material.flatShading === true ? 1 : 0,
    material.wireframe === true ? 1 : 0,
    material.fog === true ? 1 : 0,
    material.sizeAttenuation === true ? 1 : 0,
    material.toneMapped === true ? 1 : 0,
    Number(material.clearcoat) > 0 ? 1 : 0,
    Number(material.transmission) > 0 ? 1 : 0,
    Number(material.dispersion) > 0 ? 1 : 0,
    Number(material.iridescence) > 0 ? 1 : 0,
    Number(material.sheen) > 0 ? 1 : 0,
    Number(material.anisotropy) > 0 ? 1 : 0,
    material.combine === undefined ? '' : material.combine,
    material.depthPacking === undefined ? '' : material.depthPacking,
    material.index0AttributeName === undefined ? '' : material.index0AttributeName,
    material.normalMap && material.normalMapType !== undefined ? material.normalMapType : '',
    material.normalMap && material.normalMap.format !== undefined ? material.normalMap.format : '',
    material.extensions && material.extensions.clipCullDistance === true ? 1 : 0,
    material.extensions && material.extensions.multiDraw === true ? 1 : 0,
  ];
}

function snapshotSpecimenDefines(material) {
  const defines = material.defines;
  if (!defines || typeof defines !== 'object') return { entries: null, uncacheable: false };
  const entries = [];
  let uncacheable = false;
  for (const key of Object.keys(defines)) {
    const value = defines[key];
    // Object/function define values can mutate behind === and change the JSON text;
    // those materials are rebuilt per call instead of memoized.
    if (value !== null && (typeof value === 'object' || typeof value === 'function')) uncacheable = true;
    entries.push([key, value]);
  }
  return { entries, uncacheable };
}

function buildSpecimenMaterialComponent(material) {
  const parts = [];
  const type = material.type || 'unknown';
  parts.push(type);
  try {
    parts.push(typeof material.customProgramCacheKey === 'function'
      ? String(material.customProgramCacheKey() || '') : '');
  } catch (_) {
    parts.push('');
  }
  const slotRefs = [];
  const slotChannels = [];
  for (const slot of SPECIMEN_TEXTURE_SLOTS) {
    const texture = material[slot];
    slotRefs.push(texture || null);
    slotChannels.push(texture ? (texture.channel || 0) : null);
    parts.push(texture ? `${slot}.${texture.channel || 0}` : '');
  }
  const envMap = material.envMap || null;
  parts.push(envMap
    ? `env.${envMap.mapping}.${envMap.image && envMap.image.height || 0}`
    : '');
  const scalars = specimenMaterialScalarComponents(material);
  parts.push(...scalars);
  const definesSnap = snapshotSpecimenDefines(material);
  if (material.defines && typeof material.defines === 'object') {
    parts.push(JSON.stringify(material.defines));
  }
  return {
    prefix: parts.join('|'),
    epoch: specimenSignatureEpoch,
    generation: currentResidencyContextGeneration(),
    version: material.version,
    customFn: material.customProgramCacheKey,
    type,
    slotRefs,
    slotChannels,
    envRef: envMap,
    envMapping: envMap ? envMap.mapping : undefined,
    envHeight: envMap ? (envMap.image && envMap.image.height || 0) : 0,
    scalars,
    definesEntries: definesSnap.entries,
    definesUncacheable: definesSnap.uncacheable,
  };
}

function specimenMaterialComponentValid(material, entry) {
  if (entry.epoch !== specimenSignatureEpoch) return false;
  if (entry.generation !== currentResidencyContextGeneration()) return false;
  if (material.version !== entry.version) return false;
  if (material.customProgramCacheKey !== entry.customFn) return false;
  if ((material.type || 'unknown') !== entry.type) return false;
  for (let i = 0; i < SPECIMEN_TEXTURE_SLOTS.length; i += 1) {
    const texture = material[SPECIMEN_TEXTURE_SLOTS[i]] || null;
    if (texture !== entry.slotRefs[i]) return false;
    if ((texture ? (texture.channel || 0) : null) !== entry.slotChannels[i]) return false;
  }
  const envMap = material.envMap || null;
  if (envMap !== entry.envRef) return false;
  if (envMap) {
    if (envMap.mapping !== entry.envMapping) return false;
    if ((envMap.image && envMap.image.height || 0) !== entry.envHeight) return false;
  }
  const scalars = specimenMaterialScalarComponents(material);
  for (let i = 0; i < scalars.length; i += 1) {
    if (scalars[i] !== entry.scalars[i]) return false;
  }
  if (entry.definesEntries === null) {
    return !(material.defines && typeof material.defines === 'object');
  }
  const defines = material.defines;
  if (!defines || typeof defines !== 'object') return false;
  const entries = entry.definesEntries;
  let index = 0;
  for (const key of Object.keys(defines)) {
    if (index >= entries.length
      || entries[index][0] !== key || entries[index][1] !== defines[key]) return false;
    index += 1;
  }
  return index === entries.length;
}

function specimenMaterialComponent(material) {
  const cacheable = material !== null
    && (typeof material === 'object' || typeof material === 'function');
  if (cacheable) {
    const hit = specimenMaterialComponents.get(material);
    if (hit && specimenMaterialComponentValid(material, hit)) return hit.prefix;
  }
  const entry = buildSpecimenMaterialComponent(material);
  if (cacheable && !entry.definesUncacheable) specimenMaterialComponents.set(material, entry);
  return entry.prefix;
}

function buildSpecimenGeometryComponent(geometry) {
  const attributes = geometry && geometry.attributes ? geometry.attributes : {};
  const attrSizes = [];
  const parts = [];
  for (const name of SPECIMEN_GEOMETRY_ATTRIBUTES) {
    const attribute = attributes[name];
    attrSizes.push(attribute ? attribute.itemSize : null);
    parts.push(attribute ? `${name}.${attribute.itemSize}` : '');
  }
  const morph = geometry && geometry.morphAttributes ? geometry.morphAttributes : {};
  const morphNames = Object.keys(morph).sort();
  const morphLens = [];
  for (const name of morphNames) {
    const list = morph[name];
    const length = Array.isArray(list) ? list.length : 0;
    morphLens.push(length);
    parts.push(`morph.${name}.${length}`);
  }
  return {
    suffix: parts.join('|'),
    epoch: specimenSignatureEpoch,
    generation: currentResidencyContextGeneration(),
    attrSizes,
    morphNames,
    morphLens,
  };
}

function specimenGeometryComponentValid(geometry, entry) {
  if (entry.epoch !== specimenSignatureEpoch) return false;
  if (entry.generation !== currentResidencyContextGeneration()) return false;
  const attributes = geometry && geometry.attributes ? geometry.attributes : {};
  for (let i = 0; i < SPECIMEN_GEOMETRY_ATTRIBUTES.length; i += 1) {
    const attribute = attributes[SPECIMEN_GEOMETRY_ATTRIBUTES[i]];
    if ((attribute ? attribute.itemSize : null) !== entry.attrSizes[i]) return false;
  }
  const morph = geometry && geometry.morphAttributes ? geometry.morphAttributes : {};
  if (Object.keys(morph).length !== entry.morphNames.length) return false;
  for (let i = 0; i < entry.morphNames.length; i += 1) {
    const name = entry.morphNames[i];
    if (!Object.prototype.hasOwnProperty.call(morph, name)) return false;
    const list = morph[name];
    if ((Array.isArray(list) ? list.length : 0) !== entry.morphLens[i]) return false;
  }
  return true;
}

function specimenGeometryComponent(geometry) {
  const cacheable = geometry !== null
    && (typeof geometry === 'object' || typeof geometry === 'function');
  if (cacheable) {
    const hit = specimenGeometryComponents.get(geometry);
    if (hit && specimenGeometryComponentValid(geometry, hit)) return hit.suffix;
  }
  const entry = buildSpecimenGeometryComponent(geometry);
  if (cacheable) specimenGeometryComponents.set(geometry, entry);
  return entry.suffix;
}

/** Diagnostic surface: the dedupe signature a (material, object) pair mints under. Exported so
 * tests and probes can assert a specimen reproduces its source's program axes exactly. */
export function canonicalProgramSpecimenSignature(material, object) {
  if (!material || !object) return null;
  // Morph textures cannot be recreated cheaply on a synthetic 1-triangle probe mesh.
  if (object.isInstancedMesh === true && object.morphTexture) return null;
  if (object.isBatchedMesh === true && typeof THREE.BatchedMesh !== 'function') return null;
  const flags = [
    object.isInstancedMesh === true ? 1 : 0,
    object.isInstancedMesh === true && object.instanceColor
      ? `ic.${object.instanceColor.itemSize}` : 0,
    object.isBatchedMesh === true ? 1 : 0,
    object.isBatchedMesh === true && object._colorsTexture ? 1 : 0,
    object.isSkinnedMesh === true ? 1 : 0,
    object.isPoints === true ? 1 : 0,
    object.isLine === true ? 1 : 0,
    object.isSprite === true ? 1 : 0,
  ];
  return `${specimenMaterialComponent(material)}|${specimenGeometryComponent(object.geometry || null)}|${flags.join('|')}`;
}

function cloneProgramSpecimenMaterial(material) {
  let clone = null;
  try { clone = cloneMaterialPreservingUserData(material); } catch (_) { return null; }
  if (!clone) return null;
  // Material.copy() drops own-property shader hooks and resets defines; reattach them
  // verbatim so the specimen mints the identical customProgramCacheKey surface.
  if (Object.prototype.hasOwnProperty.call(material, 'onBeforeCompile')) {
    clone.onBeforeCompile = material.onBeforeCompile;
  }
  if (Object.prototype.hasOwnProperty.call(material, 'customProgramCacheKey')) {
    clone.customProgramCacheKey = material.customProgramCacheKey;
  }
  if (material.defines && typeof material.defines === 'object') {
    clone.defines = Object.assign({}, material.defines);
  }
  clone.name = `SF_ProgramSpecimen_${material.name || material.type}`.slice(0, 96);
  // Keep the source's userData: the batch program key reads the illustrated-surface
  // marker and its payload fields (role/pigment/layout/stencil) out of it. Replacing the
  // bag wholesale would leave every illustrated specimen keyless to the batch planner.
  clone.userData = {
    ...(material.userData && typeof material.userData === 'object' ? material.userData : {}),
    spacefaceSharedAsset: true,
    [SPECIMEN_MARKER]: true,
  };
  return clone;
}

function synthesizeSpecimenGeometry(source) {
  const geometry = new THREE.BufferGeometry();
  const attributes = source && source.attributes ? source.attributes : {};
  const put = (name, itemSize, normalized) => {
    geometry.setAttribute(name, new THREE.BufferAttribute(
      new Float32Array(3 * itemSize), itemSize, normalized === true,
    ));
  };
  put('position', attributes.position ? attributes.position.itemSize : 3);
  for (const name of SPECIMEN_GEOMETRY_ATTRIBUTES) {
    const attribute = attributes[name];
    if (attribute) put(name, attribute.itemSize, attribute.normalized);
  }
  const morph = source && source.morphAttributes;
  if (morph) {
    for (const name of Object.keys(morph)) {
      const list = morph[name];
      if (!Array.isArray(list)) continue;
      geometry.morphAttributes[name] = list.map((attribute) => {
        const itemSize = attribute && attribute.itemSize || 3;
        return new THREE.BufferAttribute(
          new Float32Array(3 * itemSize), itemSize, attribute && attribute.normalized === true,
        );
      });
    }
  }
  geometry.setIndex([0, 1, 2]);
  return geometry;
}

function mintProgramSpecimen(object, material) {
  const clone = cloneProgramSpecimenMaterial(material);
  if (!clone) return null;
  let specimen;
  if (object.isSprite === true) {
    specimen = new THREE.Sprite(clone);
  } else {
    const geometry = synthesizeSpecimenGeometry(object.geometry);
    if (object.isBatchedMesh === true && typeof THREE.BatchedMesh === 'function') {
      const vertCount = geometry.attributes.position.count;
      const idxCount = geometry.index ? geometry.index.count : vertCount;
      specimen = new THREE.BatchedMesh(1, vertCount, idxCount, clone);
      const geoId = specimen.addGeometry(geometry);
      const instId = specimen.addInstance(geoId);
      specimen.setMatrixAt(instId, new THREE.Matrix4());
      if (object._colorsTexture && typeof specimen.setColorAt === 'function') {
        specimen.setColorAt(instId, new THREE.Color(0xffffff));
      }
      geometry.dispose();
    } else if (object.isSkinnedMesh === true) {
      specimen = new THREE.SkinnedMesh(geometry, clone);
    } else if (object.isInstancedMesh === true) {
      specimen = new THREE.InstancedMesh(geometry, clone, 1);
      if (object.instanceColor) {
        specimen.instanceColor = new THREE.InstancedBufferAttribute(
          new Float32Array(object.instanceColor.itemSize), object.instanceColor.itemSize,
        );
      }
    } else if (object.isPoints === true) {
      specimen = new THREE.Points(geometry, clone);
    } else if (object.isLine === true) {
      specimen = new THREE.Line(geometry, clone);
    } else {
      specimen = new THREE.Mesh(geometry, clone);
    }
  }
  specimen.name = `SF_ProgramSpecimen_${clone.name}`.slice(0, 96);
  specimen.userData = { spacefaceSharedAsset: true, [SPECIMEN_MARKER]: true };
  specimen.castShadow = object.castShadow === true;
  specimen.receiveShadow = object.receiveShadow === true;
  return specimen;
}

/**
 * For each material-state x object-axes signature not already covered, mount one tiny
 * specimen mesh inside `root` so the caller's own compile binds (and pins) that program.
 * Returns the specimen group for `settleCanonicalProgramSpecimens`, or null when the
 * signature space is already covered. Specimens stay invisible to presentation — the
 * admission root is unpublished for the whole window — and are detached after compile.
 */
export function mountCanonicalProgramSpecimens(root) {
  if (!root || typeof root.traverse !== 'function' || typeof root.add !== 'function') return null;
  mountedDevices.set(root, currentResidencyContextGeneration());
  const pending = [];
  const queued = new Set();
  let capped = false;
  root.traverse((object) => {
    if (capped || !object || (object.userData && object.userData[SPECIMEN_MARKER])) return;
    const materials = Array.isArray(object.material)
      ? object.material
      : (object.material ? [object.material] : []);
    for (const material of materials) {
      let signature;
      try { signature = canonicalProgramSpecimenSignature(material, object); } catch (_) {
        continue;
      }
      if (!signature || queued.has(signature)) continue;
      const covered = specimensBySignature.get(signature);
      if (covered) {
        // Re-mount the retained specimen: a previously aborted admission may have registered
        // the signature without ever binding it — this bind self-heals (cache-hit when already
        // bound, a real pin otherwise).
        queued.add(signature);
        pending.push(covered);
        continue;
      }
      if (specimensBySignature.size >= SPECIMEN_LIMIT) {
        capped = true;
        return;
      }
      const specimen = mintProgramSpecimen(object, material);
      if (!specimen) continue;
      specimensBySignature.set(signature, specimen);
      queued.add(signature);
      pending.push(specimen);
    }
  });
  if (pending.length === 0) return null;
  const mount = new THREE.Group();
  mount.name = 'SF_CanonicalProgramSpecimens';
  mount.userData[SPECIMEN_MARKER] = true;
  for (const specimen of pending) mount.add(specimen);
  root.add(mount);
  return mount;
}

/** Detach the mounted specimen group. The registry keeps each specimen (and the program
 * binding it acquired) alive for the renderer's lifetime. */
export function settleCanonicalProgramSpecimens(root, mount) {
  if (!mount) return;
  try {
    if (root && typeof root.remove === 'function') root.remove(mount);
  } catch (_) { /* registry pins are unaffected by a stale parent edge */ }
}

// Signatures that completed an authored compile at least once. A minted specimen only proves
// a signature was seen; the linked set proves the program actually bound — the specimen pins
// keep that program alive for the context's lifetime. Context loss clears both registries
// together so a restored context never reads a stale 'linked' verdict.
const linkedSignatures = new Set();

const visitRootMaterialSignatures = (root, visit) => {
  if (!root || typeof root.traverse !== 'function') return;
  root.traverse((object) => {
    if (!object || (object.userData && object.userData[SPECIMEN_MARKER])) return;
    const materials = Array.isArray(object.material)
      ? object.material
      : (object.material ? [object.material] : []);
    for (const material of materials) {
      let signature;
      try { signature = canonicalProgramSpecimenSignature(material, object); } catch (_) {
        signature = null;
      }
      visit(signature);
    }
  });
};

/** Mark every program signature under `root` as linked. Call only after the root's compile
 * resolved — marking early would let a sibling boundary skip its pacing on programs the
 * failed compile never bound. */
export function noteCanonicalProgramsLinked(root) {
  const mounted = mountedDevices.get(root);
  if (mounted != null && mounted !== currentResidencyContextGeneration()) return;
  visitRootMaterialSignatures(root, (signature) => {
    if (signature) linkedSignatures.add(signature);
  });
}

/** True when every (material, object) leaf under `root` resolves a signature that a prior
 * authored compile already linked. Axes the signature cannot express (BatchedMesh, morph
 * targets) return null and keep the verdict false — those subjects keep their pacing. */
export function canonicalProgramsLinked(root) {
  let all = true;
  let sawAny = false;
  visitRootMaterialSignatures(root, (signature) => {
    if (!signature || !linkedSignatures.has(signature)) { all = false; return; }
    sawAny = true;
  });
  return all && sawAny;
}

// ---------------------------------------------------------------------------
// The closed program-key table.
//
// Every shader program the game links is a function of (material state x object axes) from
// `canonicalProgramSpecimenSignature` plus four global terms three bakes into every key: the
// light census, the directional shadow flag, the tone curve and the fog type. The globals are
// constants of the session (the pool always seats its two point lights, the rig is two
// directionals, one hemisphere and two spots, tone mapping and fog type are written once at
// renderer init), except the directional shadow term, which follows the player's Shadows setting
// and is therefore enumerated with both values. So the set of programs a need set can ever link is
// a finite list computed here, headless, from the same functions the runtime uses; the loader
// compiles exactly this list behind the veil, and a test fails the day a new axis appears.

export const PROGRAM_KEY_INPUTS = Object.freeze({
  lights: Object.freeze({ directional: 2, hemisphere: 1, point: NOCTURNE_GPU_POINTS, spot: 2 }),
  tone: 'neutral', // renderer.toneMapping, written once at renderer init
  fog: 'exp2', // scene.fog is one FogExp2; only colour and density change
  shadowMapEnabled: true,
});
/** The producer-side material subject key used by the opening census. */
export function programKeyFor(material) {
  return openingProgramSubjectKey(material);
}

let depthSpecimenMaterial = null;

/** The depth-pass program a caster links when shadows are on (its own program, no light terms). */
export function depthProgramKeyFor(object) {
  // The signature only reads the material, so one shared depth material serves every
  // call (and hits the factored material component) instead of allocating per call.
  if (!depthSpecimenMaterial) {
    depthSpecimenMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  }
  const signature = canonicalProgramSpecimenSignature(depthSpecimenMaterial, object);
  if (signature === null) throw new Error('depthProgramKeyFor: this object has an axis the program signature cannot express');
  return `depth|${signature}`;
}

/**
 * The closed program list for a set of live producer subjects (the draw leaves an opening census
 * walks). Keys are producer material subject keys, the same key space the opening census records.
 * There are no synthetic role rows: a program is in the table because a real producer draws it.
 */
export function programKeyTable({ subjects } = {}) {
  if (!Array.isArray(subjects)) throw new Error('programKeyTable: needs the live producer subjects');
  const keys = new Set();
  for (const subject of subjects) {
    const materials = Array.isArray(subject && subject.material) ? subject.material : [subject && subject.material];
    for (const material of materials) {
      const key = programKeyFor(material);
      if (key) keys.add(key);
    }
  }
  return [...keys].sort();
}

/**
 * The table plus the fewest live subjects that, compiled, link every program in it (one
 * representative per first-seen key, in census order). The loading veil compiles exactly these.
 */
export function programTableRepresentatives(subjects) {
  const seen = new Set();
  const representatives = [];
  for (const subject of subjects || []) {
    if (!subject) continue;
    let fresh = false;
    for (const key of programKeyTable({ subjects: [subject] })) {
      if (!seen.has(key)) { seen.add(key); fresh = true; }
    }
    if (fresh) representatives.push(subject);
  }
  return { table: [...seen].sort(), representatives };
}
