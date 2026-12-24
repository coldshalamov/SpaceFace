// LEAN PASSES, step C1: prove a drawable once, then draw it plainly.
//
// The presented draw guard (pipelineReadiness.js unreadyDrawGuard) re-asks every frame, for every draw, the
// same questions: is the geometry on the GPU, are its maps sampleable, is its program linked for
// this pass. For a body whose answers cannot change between frames that is ~65 us of JS per draw
// spent re-proving a fact. This module answers the questions ONCE per object and stamps the
// answer on it; the guard's first branch then checks the stamp with plain compares and calls the
// raw draw.
//
//   proveDrawable(object, { renderer, material, passes })
//     geometry GPU-resident on this context (residencyManager.geometryGpuResident), no detached
//     payload waiting for an upload (packageCpuDetach), every map uploaded and sampleable (the
//     same verdict materialTextureFault gives the guard), and the program linked and isReady()
//     for each pass variant asked for (screen and/or off-screen target; a depth or bloom-selective
//     material is proven by passing it as `material`). Success stamps object.__sfLeanProven with
//     { programKey, lightsVersion, materialVersion, ... }. Failure stamps nothing, records why on
//     object.__sfLeanProofFailure, and leaves the object on the full guard: never blank, never a
//     pop.
//
//   leanDrawProven(renderer, object, geometry, material, kind)  (the guard's per-draw check)
//     true only when the stamp still describes this exact draw: same geometry, same material at the
//     same version, the proven program variant for this target kind still live and ready, the
//     lights state the material was bound with is one the proof saw, no texture or detached
//     attribute re-versioned, the instance buffers not replaced, no context loss, no aspect hold,
//     and no proven resource disposed since. Anything else falls back to the guard, which can
//     re-prove the object on its next clean draw.
//
// Who proves: owners call proveDrawable at load (instance-layer key meshes B1, effects pools E1,
// merged static batches C4, background). Until those land, the guard proves, after a clean guarded
// draw, every colour draw of the scene a presented pass was opened for (the flight world: only the
// world post routes open a presented pass), plus pooled VFX sprite batches and anything an owner
// tagged with userData.sfLeanProof = true. The station stage, menus and previews draw their own
// scenes outside any presented pass (uiStage.js, shipPreviewMount.js) and keep the full guard; an
// owner can opt a body out with userData.sfLeanProof = false.
//
// Known limit (needs a vendor hook, track C later): three keeps the live lights-state version
// private, so the proof compares the version the material record was last bound with. A light
// census change is therefore seen one draw late — the same exposure the full guard has today.
import {
  currentResidencyContextGeneration,
  geometryGpuResident,
  instanceDrawHoldReason,
} from './residencyManager.js';
import { materialTextureFault, materialTextureRoster, sampledSlotsCurrent } from './residencyManager.js';
import { detachedPresentedDrawBlocked, orientationDetachedHoldActive } from './packageCpuDetach.js';

export const PASSES_LEAN_DEFAULT = true;

export function leanPassesEnabled() {
  return PASSES_LEAN_DEFAULT;
}

/** Pass kinds a variant is proven for. Three picks one program per (tone mapping, colour space). */
export const LEAN_PASS_SCREEN = 0;
export const LEAN_PASS_OFFSCREEN = 1;
const PASS_KINDS = [LEAN_PASS_SCREEN, LEAN_PASS_OFFSCREEN];
const MAX_LIGHT_VERSIONS = 4;
/** Materials one proof covers (state swaps, hit flashes); the oldest drops past this. */
export const LEAN_PROOF_MAX_MATERIALS = 8;
/**
 * New proofs per presented pass. A first flight frame or a spawn burst cleanly draws thousands of
 * bodies at once; proving them all in that frame would spike it. The rest are proven over the
 * following passes (they simply stay on today's guard until then).
 */
export const LEAN_PROOFS_PER_PASS = 96;

/** Retry spacing, in presented passes, for an opted-in object whose proof failed. */
export const LEAN_PROOF_RETRY_PASSES = 30;
/** Verbose log cadence, in presented passes. */
export const LEAN_LOG_EVERY_PASSES = 60;

// A disposal leaves Three's version unchanged. Record the last disposal per
// resource, without a reverse list that would keep retired meshes alive.
// Only context-wide changes invalidate all proofs. A clean frame reads
// two integers and never touches the weak map.
let proofEpoch = 0;
let disposalSerial = 0;
const lastDisposal = new WeakMap();
function onProvenResourceDispose() {
  lastDisposal.set(this, ++disposalSerial);
}
function watchDispose(resource) {
  if (!resource || lastDisposal.has(resource) || typeof resource.addEventListener !== 'function') return;
  lastDisposal.set(resource, 0);
  resource.addEventListener('dispose', onProvenResourceDispose);
}

// Rendering, residency preparation and extension must agree even if an
// eviction happened while a mesh was offscreen or its sector was asleep.
export function leanResourcesCurrent(proof) {
  if (proof.epoch !== proofEpoch) return false;
  const checked = proof.checkedDisposals;
  if (checked === disposalSerial) return true;
  if (checked == null || lastDisposal.get(proof.geometry) > checked) return false;
  const entries = proof.entries;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (lastDisposal.get(entry.material) > checked) return false;
    const textures = entry.textures;
    for (let j = 0; j < textures.length; j += 2) {
      if (lastDisposal.get(textures[j]) > checked) return false;
    }
  }
  proof.checkedDisposals = disposalSerial;
  return true;
}

export function leanProofEpoch() {
  return proofEpoch;
}

/** Invalidate every lean proof (lights rebuilt, context restored, a pass reconfigured). */
export function invalidateLeanProofs() {
  proofEpoch += 1;
  return proofEpoch;
}

const stats = {
  proofs: 0,
  extensions: 0,
  failures: 0,
  failuresByReason: Object.create(null),
  leanDraws: 0,
  guardedDraws: 0,
  stale: 0,
  staleByReason: Object.create(null),
  passes: 0,
  passProofs: 0,
};

export function readLeanPassStats() {
  return {
    ...stats,
    failuresByReason: { ...stats.failuresByReason },
    staleByReason: { ...stats.staleByReason },
    epoch: proofEpoch,
  };
}

if ((typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__)
    && typeof globalThis !== 'undefined' && !globalThis.__SF_LEAN_PASSES__) {
  globalThis.__SF_LEAN_PASSES__ = readLeanPassStats;
}

/** Target kind of the draw about to happen. XR targets use the screen variant (three's rule). */
export function leanPassKind(renderer, target = renderer?.getRenderTarget?.() ?? null) {
  return target && target.isXRRenderTarget !== true ? LEAN_PASS_OFFSCREEN : LEAN_PASS_SCREEN;
}

// Mirrors textureReadiness' exclusions: these re-version as part of normal drawing (data tables,
// painted canvases, render targets), are never the "gold before textures" class, and must not
// invalidate a proof every frame.
function versionTracked(texture) {
  return texture && texture.isTexture === true
    && texture.isRenderTargetTexture !== true && texture.isDepthTexture !== true
    && texture.isVideoTexture !== true && texture.isExternalTexture !== true
    && texture.isFramebufferTexture !== true && texture.isDataArrayTexture !== true
    && texture.isCompressedArrayTexture !== true && texture.isDataTexture !== true
    && texture.isData3DTexture !== true && texture.isCanvasTexture !== true;
}

function fail(object, reason) {
  stats.failures += 1;
  stats.failuresByReason[reason] = (stats.failuresByReason[reason] || 0) + 1;
  if (object) object.__sfLeanProofFailure = reason;
  return { proven: false, reason };
}

function drawableObject(object) {
  return !!object && (object.isMesh === true || object.isInstancedMesh === true || object.isPoints === true
    || object.isLine === true || object.isSprite === true || object.isSkinnedMesh === true);
}

function materialList(material) {
  if (!material) return [];
  return Array.isArray(material) ? material.filter(Boolean) : [material];
}

// A package geometry whose CPU copy was released draws from its GPU buffers. If an attribute
// re-versions, three re-uploads from an empty array; the proof pins those versions.
function detachedAttributeVersions(geometry) {
  const mark = geometry && geometry.userData && geometry.userData.spacefaceCpuDetach;
  if (!mark || mark.kind !== 'geometry') return null;
  const out = [];
  if (geometry.index) out.push(geometry.index, geometry.index.version);
  const attributes = geometry.attributes || {};
  for (const name in attributes) {
    const attribute = attributes[name];
    if (attribute) out.push(attribute, attribute.version);
  }
  return out;
}

function liveSheet(material) {
  const uniform = material.uniforms && material.uniforms.uSheet;
  return uniform ? uniform.value : undefined;
}
function liveUniformMap(material) {
  const uniform = material.uniforms && material.uniforms.uMap;
  return uniform ? uniform.value : undefined;
}

// Native submission consumes a successful attachment, never a queued request.
// Keep the two common target kinds separate and check the actual target within each.
const submittedBindings = new WeakMap();

// Three can split one material into many draw ranges. Keep each range's last
// successful submission, dropping its receipts when the geometry drops the group.
function drawBindings(object, material, group, create) {
  let materials = submittedBindings.get(object);
  if (!materials && create) submittedBindings.set(object, materials = new WeakMap());
  let passes = materials?.get(material);
  if (!passes && create) materials.set(material, passes = []);
  if (!group || !passes) return passes;
  const groups = passes.groups ?? (create ? (passes.groups = new WeakMap()) : null);
  let grouped = groups?.get(group);
  if (!grouped && create) groups.set(group, grouped = []);
  return grouped;
}

export function publishDrawBinding(renderer, object, geometry, material, scene, group, program,
    target = renderer.getRenderTarget?.() ?? null) {
  if (!material?.isMaterial || !program?.program || program.ready === false || program.diagnostics?.runnable === false
      || !geometryGpuResident(geometry) || geometry !== object.geometry
      || orientationDetachedHoldActive(renderer) || renderer.__sfExactProgramInvalid?.(program)
      || renderer.getContext?.()?.isContextLost?.()) return;
  const rec = renderer.properties?.get?.(material);
  if (rec?.currentProgram !== program || (rec.__version !== undefined && rec.__version !== material.version)) return;
  const { slots, firstSlots } = materialTextureRoster(material);
  const uploads = [];
  for (const { texture } of firstSlots) {
    const record = renderer.properties.get(texture);
    if (!versionTracked(texture) || !record?.__webglTexture || !texture.version
        || record.__version !== texture.version) return;
    watchDispose(texture);
    uploads.push({ texture, version: texture.version, handle: record.__webglTexture });
  }
  watchDispose(geometry);
  watchDispose(material);
  const passes = drawBindings(object, material, group, true);
  passes[target && !target.isXRRenderTarget ? 1 : 0] = {
    renderer, geometry, parent: object.parent, run: renderer.__sfBindingRun?.(),
    context: currentResidencyContextGeneration(),
    device: renderer.__sfPipelineAdmissions, generation: renderer.__sfBindingDevice?.generation,
    epoch: proofEpoch, disposal: disposalSerial, scene, group, target, override: scene?.overrideMaterial ?? null,
    normal: renderer.__sfGraphNormalPass, shadow: renderer.shadowMap?.type,
    shadows: renderer.shadowMap?.enabled, depth: renderer.__sfDepthBindingSignature,
    customDepth: object.customDepthMaterial, cast: object.castShadow, receive: object.receiveShadow,
    tone: renderer.toneMapping, color: renderer.outputColorSpace, lights: rec.lightsStateVersion,
    rec, program, handle: program.program, version: material.version, map: material.map,
    uniforms: material.uniforms, sheet: liveSheet(material), uniformMap: liveUniformMap(material), slots, uploads,
  };
}

// A same-layout refit can change the base map in place. The caller must
// revalidate this candidate against the complete binding before submission.
export function previousDrawMap(object, material, kind, group) {
  return drawBindings(object, material, group, false)?.[kind]?.map;
}

export function submittedDrawBinding(renderer, object, geometry, material, scene, group, kind,
    target = renderer.getRenderTarget?.() ?? null, proven = null) {
  const b = drawBindings(object, material, group, false)?.[kind];
  if (!b || b.renderer !== renderer || b.geometry !== geometry || object.geometry !== geometry
      || b.parent !== object.parent || b.run !== renderer.__sfBindingRun?.()
      || b.context !== currentResidencyContextGeneration()
      || b.device !== renderer.__sfPipelineAdmissions || b.generation !== renderer.__sfBindingDevice?.generation
      || b.epoch !== proofEpoch || (b.scene && b.scene !== scene) || b.group !== group || b.target !== target
      || b.override !== (scene?.overrideMaterial ?? null) || b.normal !== renderer.__sfGraphNormalPass
      || b.shadow !== renderer.shadowMap?.type || b.shadows !== renderer.shadowMap?.enabled
      || b.depth !== renderer.__sfDepthBindingSignature || b.customDepth !== object.customDepthMaterial
      || b.cast !== object.castShadow || b.receive !== object.receiveShadow
      || b.tone !== renderer.toneMapping || b.color !== renderer.outputColorSpace
      || b.rec !== renderer.properties.get(material)
      // A clean lean entry already checked the live light state against its
      // bounded list. Reuse it only for that exact material record and program.
      || (b.lights !== b.rec.lightsStateVersion && !(proven && proven.rec === b.rec
          && b.rec.needsLights === true && proven.variants[kind] === b.program))
      || b.rec.currentProgram !== b.program || b.program.program !== b.handle
      || b.program.ready === false || b.program.diagnostics?.runnable === false || renderer.__sfExactProgramInvalid?.(b.program)
      || b.version !== material.version || b.map !== material.map || b.uniforms !== material.uniforms
      || b.sheet !== liveSheet(material) || b.uniformMap !== liveUniformMap(material)
      || ((!proven || object.isBatchedMesh === true) && !geometryGpuResident(geometry))
      || (!proven && orientationDetachedHoldActive(renderer))
      || b.rec.__version !== undefined && b.rec.__version !== material.version) return null;
  if (b.disposal !== disposalSerial) {
    if (lastDisposal.get(geometry) > b.disposal || lastDisposal.get(material) > b.disposal) return null;
    for (const upload of b.uploads) if (lastDisposal.get(upload.texture) > b.disposal) return null;
    b.disposal = disposalSerial;
  }
  // Packed ORM materials sample three live slots but share one GPU upload.
  if (!sampledSlotsCurrent(material, b.slots)) return null;
  for (const upload of b.uploads) {
    const record = renderer.properties.get(upload.texture);
    if (upload.texture.version !== upload.version
        || record?.__version !== upload.version || record.__webglTexture !== upload.handle) return null;
  }
  return b;
}

function proveEntry(renderer, object, geometry, material, passes, existing) {
  if (!material || material.isMaterial !== true) return { reason: 'no-material' };
  if (materialTextureFault(material, renderer)) return { reason: 'texture-not-resident' };
  const properties = renderer.properties;
  let rec = null;
  try { rec = properties && typeof properties.get === 'function' ? properties.get(material) : null; } catch (_) { rec = null; }
  if (!rec || !rec.currentProgram) return { reason: 'program-not-linked' };
  if (rec.__version !== undefined && rec.__version !== material.version) return { reason: 'material-version-unbound' };
  const resolve = renderer.__sfLeanResolveVariant;
  if (typeof resolve !== 'function') return { reason: 'no-guard' };
  const variants = existing ? existing.variants.slice() : [null, null];
  const handles = existing ? existing.handles.slice() : [null, null];
  let proven = 0;
  for (const kind of passes) {
    const variant = resolve(rec, material, object, kind);
    if (!variant) continue;
    variants[kind] = variant;
    handles[kind] = variant.program;
    proven += 1;
  }
  if (proven === 0) return { reason: 'program-not-ready' };
  const textures = [];
  const { slots, firstSlots } = materialTextureRoster(material);
  for (let i = 0; i < firstSlots.length; i++) {
    const texture = firstSlots[i].texture;
    if (!versionTracked(texture)) continue;
    textures.push(texture, texture.version);
    watchDispose(texture);
  }
  watchDispose(material);
  const lightVersions = existing ? existing.lightVersions.slice() : [];
  if (rec.needsLights === true && rec.lightsStateVersion !== undefined
      && !lightVersions.includes(rec.lightsStateVersion)) {
    if (lightVersions.length >= MAX_LIGHT_VERSIONS) lightVersions.shift();
    lightVersions.push(rec.lightsStateVersion);
  }
  return {
    entry: {
      material,
      version: material.version,
      rec,
      variants,
      handles,
      lightVersions,
      textures, slots, map: material.map,
      // Sheet uniforms are read live by the guard; a swap there bumps no material version.
      sheet: liveSheet(material),
      uniformMap: liveUniformMap(material),
      // Per-pass once-only presented bookkeeping (noteDrawn, presented material, image release).
      booked: existing ? existing.booked : [false, false],
    },
  };
}

/**
 * Prove `object` drawable without the per-draw guard. Runs once per object (or once per extra
 * material/pass). Returns { proven, reason?, proof? }.
 *
 * @param {object} object       a drawable (Mesh, InstancedMesh, Points, Line, Sprite)
 * @param {object} options
 * @param {object} options.renderer  the WebGLRenderer whose guard is installed
 * @param {object} [options.material]  prove this material for the object (a depth or selective-pass
 *                                     material); defaults to object.material (every array member)
 * @param {number[]|string[]} [options.passes]  pass kinds to prove: LEAN_PASS_SCREEN / OFFSCREEN,
 *                                     or 'screen' / 'offscreen'; default both (at least one must hold)
 */
export function proveDrawable(object, options = {}) {
  const renderer = options.renderer || null;
  if (!renderer) return fail(object, 'no-renderer');
  if (!drawableObject(object)) return fail(object, 'not-drawable');
  const geometry = object.geometry;
  if (!geometry) return fail(object, 'no-geometry');
  if (orientationDetachedHoldActive(renderer)) return fail(object, 'orientation-hold');
  if (object.isBatchedMesh !== true && !geometryGpuResident(geometry)) return fail(object, 'geometry-not-resident');
  if (object.isInstancedMesh === true && instanceDrawHoldReason(object)) return fail(object, 'instanced-capacity');
  const passes = Array.isArray(options.passes) && options.passes.length
    ? options.passes.map(p => (p === 'offscreen' || p === LEAN_PASS_OFFSCREEN ? LEAN_PASS_OFFSCREEN : LEAN_PASS_SCREEN))
    : PASS_KINDS;
  const context = currentResidencyContextGeneration();
  const previous = object.__sfLeanProven;
  const reuse = previous && previous.geometry === geometry && previous.context === context
    && previous.renderer === renderer && leanResourcesCurrent(previous);
  const materials = options.material ? materialList(options.material) : materialList(object.material);
  if (materials.length === 0) return fail(object, 'no-material');
  const entries = reuse ? previous.entries.slice() : [];
  for (const material of materials) {
    if (detachedPresentedDrawBlocked(renderer, geometry, material)) return fail(object, 'presented-detach');
    const at = entries.findIndex(e => e.material === material);
    const existing = at >= 0 && entries[at].version === material.version ? entries[at] : null;
    const result = proveEntry(renderer, object, geometry, material, passes, existing);
    if (!result.entry) return fail(object, result.reason);
    if (at >= 0) entries[at] = result.entry; else entries.push(result.entry);
  }
  // A body cycling through many one-off materials keeps only its most recent looks proven.
  while (entries.length > LEAN_PROOF_MAX_MATERIALS) entries.shift();
  watchDispose(geometry);
  const primary = entries[0];
  const primaryVariant = primary.variants[LEAN_PASS_SCREEN] || primary.variants[LEAN_PASS_OFFSCREEN];
  const proof = {
    // The three facts the guard's first branch is keyed on (named by the C1 brief).
    programKey: primaryVariant && primaryVariant.cacheKey !== undefined ? primaryVariant.cacheKey : null,
    lightsVersion: primary.lightVersions.length ? primary.lightVersions[primary.lightVersions.length - 1] : null,
    materialVersion: primary.version,
    renderer,
    // Three's program variant follows the renderer's tone mapping and output colour space; a
    // settings change relinks, so the proof is only good for the values it was made under.
    toneMapping: renderer.toneMapping,
    outputColorSpace: renderer.outputColorSpace,
    geometry,
    context,
    epoch: proofEpoch,
    checkedDisposals: disposalSerial,
    attributes: detachedAttributeVersions(geometry),
    instanceMatrix: object.isInstancedMesh === true ? object.instanceMatrix : null,
    instanceColor: object.isInstancedMesh === true ? object.instanceColor : null,
    entries,
  };
  object.__sfLeanProven = proof;
  const kind = leanPassKind(renderer);
  for (const entry of entries) {
    if (passes.includes(kind) && materials.includes(entry.material) && entry.variants[kind]) {
      publishDrawBinding(renderer, object, geometry, entry.material, options.scene ?? renderer.__sfLeanPresentedScene, null, entry.variants[kind]);
    }
  }
  object.__sfLeanProofFailure = null;
  object.__sfLeanProofRetryAt = 0;
  if (reuse) stats.extensions += 1; else stats.proofs += 1;
  if (stats.proofs === 1 && !reuse && typeof globalThis !== 'undefined' && globalThis.__verbose) {
    try { console.log(`[lean-passes] first proof: ${object.name || object.type || 'drawable'}`); } catch (_) { /* diagnostics only */ }
  }
  return { proven: true, proof };
}

/** Drop an object's proof (pooled rebind, owner teardown). */
export function clearLeanProof(object) {
  if (!object) return false;
  submittedBindings.delete(object);
  const had = !!object.__sfLeanProven;
  object.__sfLeanProven = null;
  return had;
}

/** Owners that cannot call proveDrawable at load tag the object; the guard proves it on a clean draw. */
export function requestLeanProof(object) {
  if (!object) return false;
  (object.userData || (object.userData = {})).sfLeanProof = true;
  return true;
}

/**
 * Whether `scene` is the colour pass of the scene the current presented pass was opened for (the
 * guard's hide() records it as renderer.__sfLeanPresentedScene). Depth/normal override passes,
 * fullscreen quads and scenes drawn inside the bracket without opening it are not.
 */
export function leanPresentedColorScene(renderer, scene) {
  return !!scene && !!renderer && scene === renderer.__sfLeanPresentedScene
    && !scene.overrideMaterial
    && !(scene.userData && scene.userData.spacefaceFullscreenPass === true)
    && renderer.__sfGraphNormalPass !== true;
}

/**
 * What the guard may prove after a clean draw: every colour draw of the presented (flight world)
 * scene, pooled VFX sprite batches, and owner-tagged objects. Never the station stage, menus or
 * previews (their scenes never open a presented pass), never an owner opt-out.
 */
export function leanProofEligible(object, scene = null, renderer = null) {
  if (!object) return false;
  const data = object.userData;
  if (data) {
    if (data.sfLeanProof === false) return false;
    if (data.sfLeanProof === true || data.spacefaceVfxSpriteBatch === true
        || data.spacefaceVfxSpriteLod === true) return true;
  }
  return leanPresentedColorScene(renderer, scene);
}

/**
 * The guard's per-draw check: the entry this exact draw may take the plain path with, or null.
 * Plain compares only; no residency, texture-fault or presented-draw work.
 */
export function leanDrawProven(renderer, object, geometry, material, kind = leanPassKind(renderer)) {
  const proof = object.__sfLeanProven;
  if (!proof) return null;
  if (proof.geometry !== geometry) return stale(object, 'geometry');
  if (proof.renderer !== renderer || proof.context !== currentResidencyContextGeneration()) return stale(object, 'context');
  if (!leanResourcesCurrent(proof)) return stale(object, 'disposed');
  if (proof.toneMapping !== renderer.toneMapping || proof.outputColorSpace !== renderer.outputColorSpace) return stale(object, 'output');
  if (proof.instanceMatrix !== (object.isInstancedMesh === true ? object.instanceMatrix : null)
      || proof.instanceColor !== (object.isInstancedMesh === true ? object.instanceColor : null)) return stale(object, 'instance-buffer');
  // The geometry must still be the GPU copy the proof saw: a package refill clears the residency
  // stamp (its bytes re-upload), and a CPU release that happened after the proof means a
  // re-versioned attribute would upload from an empty array, which only the guard can hold.
  if (object.isBatchedMesh !== true && !geometryGpuResident(geometry)) return stale(object, 'geometry-resident');
  if (proof.attributes === null) {
    const detach = geometry.userData && geometry.userData.spacefaceCpuDetach;
    if (detach && detach.kind === 'geometry') return stale(object, 'geometry-detached');
  }
  const entries = proof.entries;
  let entry = null;
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].material === material) { entry = entries[i]; break; }
  }
  // An unknown material (a swap, or a pass not proven yet) is not stale: the proof still holds
  // for what it covers, and the guard may extend it after a clean draw.
  if (!entry) return null;
  if (entry.version !== material.version || entry.map !== material.map) return stale(object, 'material-version');
  if (entry.sheet !== liveSheet(material) || entry.uniformMap !== liveUniformMap(material)) return stale(object, 'sheet');
  const variant = entry.variants[kind];
  if (!variant || variant.program !== entry.handles[kind]) return null;
  const rec = entry.rec;
  if (rec.needsLights === true && entry.lightVersions.indexOf(rec.lightsStateVersion) < 0) return null;
  const textures = entry.textures;
  for (let i = 0; i < textures.length; i += 2) {
    if (textures[i].version !== textures[i + 1]) return stale(object, 'texture-version');
  }
  const attributes = proof.attributes;
  if (attributes) {
    for (let i = 0; i < attributes.length; i += 2) {
      if (attributes[i].version !== attributes[i + 1]) return stale(object, 'attribute-version');
    }
  }
  if (orientationDetachedHoldActive(renderer)) return null;
  return entry;
}

// Stale reasons a per-frame writer can cause (a material flagged needsUpdate every frame, a
// re-versioned texture or attribute). Re-proving such a body every pass would cost more than the
// guard it skips, so it waits out the retry spacing on the guard first.
const CHURN_STALE = new Set(['material-version', 'texture-version', 'attribute-version', 'sheet']);

function stale(object, reason) {
  stats.stale += 1;
  stats.staleByReason[reason] = (stats.staleByReason[reason] || 0) + 1;
  object.__sfLeanProven = null;
  if (CHURN_STALE.has(reason)) object.__sfLeanProofRetryAt = stats.passes + LEAN_PROOF_RETRY_PASSES;
  return null;
}

export function noteLeanDraw() { stats.leanDraws += 1; }
export function noteGuardedDraw() { stats.guardedDraws += 1; }

/**
 * After a clean guarded draw: prove an eligible object (or extend its proof with this material /
 * pass). Throttled per object so a failing proof is not retried every frame.
 */
export function proveAfterCleanDraw(renderer, object, material, scene = null) {
  if (!object || !leanProofEligible(object, scene, renderer)) return false;
  const proof = object.__sfLeanProven;
  if (proof && leanResourcesCurrent(proof)) {
    // Known = this material, this pass kind, a live variant and the current lights state are all
    // covered. A light census change or a relinked variant is extended here, or the body would
    // stay on the guard for good.
    const kind = leanPassKind(renderer);
    let known = false;
    for (let i = 0; i < proof.entries.length; i++) {
      const entry = proof.entries[i];
      if (entry.material !== material) continue;
      const variant = entry.variants[kind];
      known = !!variant && variant.program === entry.handles[kind]
        && (entry.rec.needsLights !== true || entry.lightVersions.includes(entry.rec.lightsStateVersion));
      break;
    }
    if (known) return false;
  }
  if ((object.__sfLeanProofRetryAt || 0) > stats.passes) return false;
  if (stats.passProofs >= LEAN_PROOFS_PER_PASS) return false;
  stats.passProofs += 1;
  const extend = !!proof || (material && !materialList(object.material).includes(material));
  const result = proveDrawable(object, extend
    ? { renderer, scene, material, passes: [leanPassKind(renderer)] }
    : { renderer, scene });
  if (!result.proven) object.__sfLeanProofRetryAt = stats.passes + LEAN_PROOF_RETRY_PASSES;
  return result.proven;
}

/** Called once per presented pass by the guard; prints the verbose census every 60 passes. */
export function noteLeanPass() {
  stats.passes += 1;
  stats.passProofs = 0;
  if (stats.passes % LEAN_LOG_EVERY_PASSES !== 0) return;
  if (typeof globalThis === 'undefined' || !globalThis.__verbose) return;
  try {
    console.log(`[lean-passes] proven=${stats.leanDraws} guarded=${stats.guardedDraws} objects=${stats.proofs}`
      + ` extended=${stats.extensions} stale=${stats.stale} failed=${stats.failures}`
      + ` failures=${JSON.stringify(stats.failuresByReason)} staleBy=${JSON.stringify(stats.staleByReason)}`);
  } catch (_) { /* diagnostics only */ }
}
