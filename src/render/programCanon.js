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
import { protectSharedGpuResource } from './residencyManager.js';
import { NOCTURNE_GPU_POINTS } from './nocturne/bridge.js';
import { MATERIAL_ABI_ROLE } from './materialAbi.js';
import { cloneMaterialPreservingUserData } from './userDataClone.js';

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

/** Context loss invalidates every pinned program; release the retained specimens so the next
 * admissions mint and re-pin fresh ones against the restored context. */
export function clearCanonicalProgramSpecimens() {
  specimensBySignature.clear();
  linkedSignatures.clear();
}

/** Diagnostic surface: the dedupe signature a (material, object) pair mints under. Exported so
 * tests and probes can assert a specimen reproduces its source's program axes exactly. */
export function canonicalProgramSpecimenSignature(material, object) {
  if (!material || !object) return null;
  // Morph textures cannot be recreated cheaply on a synthetic 1-triangle probe mesh.
  if (object.isInstancedMesh === true && object.morphTexture) return null;
  if (object.isBatchedMesh === true && typeof THREE.BatchedMesh !== 'function') return null;
  const parts = [];
  parts.push(material.type || 'unknown');
  try {
    parts.push(typeof material.customProgramCacheKey === 'function'
      ? String(material.customProgramCacheKey() || '') : '');
  } catch (_) {
    parts.push('');
  }
  for (const slot of SPECIMEN_TEXTURE_SLOTS) {
    const texture = material[slot];
    parts.push(texture ? `${slot}.${texture.channel || 0}` : '');
  }
  const envMap = material.envMap || null;
  parts.push(envMap
    ? `env.${envMap.mapping}.${envMap.image && envMap.image.height || 0}`
    : '');
  parts.push(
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
  );
  if (material.defines && typeof material.defines === 'object') {
    parts.push(JSON.stringify(material.defines));
  }
  const geometry = object.geometry || null;
  const attributes = geometry && geometry.attributes ? geometry.attributes : {};
  for (const name of SPECIMEN_GEOMETRY_ATTRIBUTES) {
    const attribute = attributes[name];
    parts.push(attribute ? `${name}.${attribute.itemSize}` : '');
  }
  const morph = geometry && geometry.morphAttributes ? geometry.morphAttributes : {};
  for (const name of Object.keys(morph).sort()) {
    const list = morph[name];
    parts.push(`morph.${name}.${Array.isArray(list) ? list.length : 0}`);
  }
  parts.push(
    object.isInstancedMesh === true ? 1 : 0,
    object.isInstancedMesh === true && object.instanceColor
      ? `ic.${object.instanceColor.itemSize}` : 0,
    object.isBatchedMesh === true ? 1 : 0,
    object.isBatchedMesh === true && object._colorsTexture ? 1 : 0,
    object.isSkinnedMesh === true ? 1 : 0,
    object.isPoints === true ? 1 : 0,
    object.isLine === true ? 1 : 0,
    object.isSprite === true ? 1 : 0,
  );
  return parts.join('|');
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
export const PROGRAM_KEY_BUDGET = 40; // I16: 28-40 programs

export const PROGRAM_KEY_KINDS = Object.freeze(['mesh', 'instanced', 'skinned', 'points', 'sprite']);
const DEPTH_CASTER_KINDS = Object.freeze(['mesh', 'instanced', 'skinned']);

function subjectGeometry(kind, vertexColors) {
  if (kind === 'points' || kind === 'sprite') {
    const points = new THREE.BufferGeometry();
    points.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    if (vertexColors) points.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3), 3));
    return points;
  }
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  if (vertexColors) {
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 3), 3));
  }
  if (kind === 'skinned') {
    const count = geometry.attributes.position.count;
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(count * 4), 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(count * 4), 4));
  }
  return geometry;
}

function subjectMaterial(role, kind, { transparent = false, vertexColors = false } = {}) {
  if (role === MATERIAL_ABI_ROLE.TRANSPARENT_VFX) {
    if (kind === 'points') {
      return new THREE.PointsMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, vertexColors });
    }
    if (kind === 'sprite') {
      return new THREE.SpriteMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    }
    return new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, vertexColors });
  }
  if (kind === 'points' || kind === 'sprite') {
    throw new Error(`programKeyTable: role "${role}" cannot be a ${kind}; only transparent_vfx is`);
  }
  if (role === MATERIAL_ABI_ROLE.GLASS) {
    return new THREE.MeshPhysicalMaterial({
      transmission: 0.6, thickness: 0.5, clearcoat: 1, transparent: true, opacity: 0.7, vertexColors,
    });
  }
  return new THREE.MeshStandardMaterial({
    transparent: transparent || role === MATERIAL_ABI_ROLE.DECAL_DAMAGE,
    vertexColors: vertexColors || role === MATERIAL_ABI_ROLE.TERRAIN_PLACE,
  });
}

function subjectObject(kind, geometry, material) {
  if (kind === 'instanced') return new THREE.InstancedMesh(geometry, material, 1);
  if (kind === 'skinned') return new THREE.SkinnedMesh(geometry, material);
  if (kind === 'points') return new THREE.Points(geometry, material);
  if (kind === 'sprite') return new THREE.Sprite(material);
  if (kind === 'mesh') return new THREE.Mesh(geometry, material);
  throw new Error(`programKeyTable: unknown object kind "${kind}"`);
}

/**
 * The key one (material, object) pair links under, with the game's constants and the given
 * directional shadow flag. Canonicalizes the authored slot set first, exactly as admission does,
 * and throws on an axis the signature cannot express (BatchedMesh, morph targets) so such a row
 * cannot hide from the count.
 */
export function programKeyFor(material, object, { dirShadow = false } = {}) {
  canonicalizeAuthoredProgramState(object);
  const signature = canonicalProgramSpecimenSignature(material, object);
  if (signature === null) {
    throw new Error('programKeyFor: this (material, object) pair has an axis the program signature cannot express');
  }
  const l = PROGRAM_KEY_INPUTS.lights;
  return `${signature}|lights=${l.directional}.${l.hemisphere}.${l.point}.${l.spot}`
    + `|dirShadow=${dirShadow ? 1 : 0}|tone=${PROGRAM_KEY_INPUTS.tone}|fog=${PROGRAM_KEY_INPUTS.fog}`;
}

/** The depth-pass program a caster links when shadows are on (its own program, no light terms). */
export function depthProgramKeyFor(object) {
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  const signature = canonicalProgramSpecimenSignature(depth, object);
  if (signature === null) throw new Error('depthProgramKeyFor: this object has an axis the program signature cannot express');
  return `depth|${signature}`;
}

/**
 * Every program a need set can link under one preset, as a sorted array of unique key strings.
 * `needSet.entries` rows are `{ role, kind, transparent?, vertexColors? }`. `shadows` is the
 * directional shadow flag; callers enumerate both values because the Shadows setting can differ
 * from the tier default. With shadows on, each distinct caster kind also links its depth program.
 */
export function programKeyTable(needSet, { shadows }) {
  const keys = new Set();
  const casterKinds = new Set();
  for (const entry of needSet.entries) {
    const material = subjectMaterial(entry.role, entry.kind, entry);
    const geometry = subjectGeometry(entry.kind, material.vertexColors === true);
    const object = subjectObject(entry.kind, geometry, material);
    keys.add(programKeyFor(material, object, { dirShadow: shadows === true }));
    if (shadows === true && DEPTH_CASTER_KINDS.includes(entry.kind) && entry.role !== MATERIAL_ABI_ROLE.TRANSPARENT_VFX) {
      if (!casterKinds.has(entry.kind)) {
        casterKinds.add(entry.kind);
        // The depth pass reads position (and skin) only; a vertex-colour hull links the same program.
        keys.add(depthProgramKeyFor(subjectObject(entry.kind, subjectGeometry(entry.kind, false), material)));
      }
    }
  }
  return [...keys].sort();
}
