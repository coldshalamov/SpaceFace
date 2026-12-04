// Finite opening GPU admission.
//
// The first-picture census used to collapse many live materials onto a handful of family
// `customProgramCacheKey` strings, then compile those leaves without a real draw. Without a real
// draw, link and bufferData still happen in the first bloomScene. This module admits unique
// materials and geometries against the live target, yielding between units so neither cost lands
// in one presented scene pass.
//
// Do not read the older "on Intel/ANGLE without KHR_parallel_shader_compile" framing as this
// baseline's condition: measured 2026-08-28, that extension IS present on the project's
// Intel/ANGLE D3D11 target. It is exactly why one-unit-at-a-time admission was expensive —
// `renderer.compile()` returns in microseconds because it only STARTS the link, so waiting per
// unit serialized 25.8 s of driver work the GPU would have overlapped. Pass
// `beginReadinessBatch` to pool that wait. See design/perf/OPENING-COMPILE-BATCH-2026-08-28.md.

import { Group } from 'three';
import { compileSubjectsAcrossPresents } from './compilePresentSlice.js';
import { isRetiredRigidOpaqueBatch } from './rigidOpaqueBatch.js';
import {
  detachedGeometryUploadPending,
  detachedTextureUploadPending,
  orientationHoldHidesDrawable,
  presentedCompressedUploadUnsafe,
  rehydrateDetachedGeometries,
  rehydrateDetachedTextures,
  restorePresentedCompressedMips,
  retainPresentedTextureLeases,
} from './packageCpuDetach.js';
import {
  collectStartupAdmissionResourcesSteps,
  collectStartupGeometriesSteps,
  collectStartupTextures,
} from './startupGpuResidency.js';
import { beginBootWork } from '../core/bootWork.js';
import { dedupWarn } from '../core/warnDedup.js';
import {
  captureOpeningResourceIdentitySets,
  captureOpeningSubmissionValidationState,
} from './openingSubmissionPlan.js';
import { openingPreparedLeafKey } from './runtime/openingAdmissionPlanning.js';
import { geometryGpuResident } from './residencyManager.js';
import { materialTextureFault } from './textureReadiness.js';

/**
 * A touch can require fresh GPU uploads after its package's CPU mirrors were released.
 * Refill only the pending mirrors. Texture decode may refill the same package's geometry,
 * so consult geometry residency after the texture phase.
 */
async function reattachDetachedAdmissionResources(subjects, renderer, yieldToMain, isActive) {
  if (!renderer) return;
  const collect = async (it) => {
    for (;;) {
      if (isActive && isActive() !== true) return null;
      const step = it.next();
      if (step.done) return step.value;
      if (yieldToMain) await yieldToMain();
    }
  };
  const resources = await collect(collectStartupAdmissionResourcesSteps(subjects, {
    includeTextures: typeof renderer.properties?.get === 'function',
  }));
  if (!resources || (isActive && isActive() !== true)) return;
  let geometries = resources.geometries;
  const properties = renderer.properties;
  if (typeof properties?.get === 'function') {
    const pending = resources.textures.filter(texture => detachedTextureUploadPending(texture, properties));
    if (pending.length > 0) {
      try {
        const receipt = await rehydrateDetachedTextures(pending, { yieldToMain });
        if (receipt?.errors?.length) {
          dedupWarn('gpu-admission.reattach-errors', '[render] admission texture reattach errors', JSON.stringify(receipt.errors));
        }
      } catch (error) {
        dedupWarn('gpu-admission.reattach', '[render] admission texture reattach failed', error);
      }
      // Package decode may yield long enough for the live owner to replace a drawable.
      geometries = await collect(collectStartupGeometriesSteps(subjects));
      if (!geometries || (isActive && isActive() !== true)) return;
    }
  }
  const pending = geometries.filter(geometry => detachedGeometryUploadPending(geometry, renderer));
  if (pending.length === 0) return;
  try {
    const receipt = await rehydrateDetachedGeometries(pending, { yieldToMain });
    if (receipt?.errors?.length) {
      dedupWarn('gpu-admission.reattach-geo-errors', '[render] admission geometry reattach errors', JSON.stringify(receipt.errors));
    }
  } catch (error) {
    dedupWarn('gpu-admission.reattach-geo', '[render] admission geometry reattach failed', error);
  }
}

function isDrawable(object) {
  return !!(object && (
    object.isMesh === true
    || object.isSkinnedMesh === true
    || object.isInstancedMesh === true
    || object.isPoints === true
    || object.isLine === true
    || object.isSprite === true
  ));
}

export function materialList(object) {
  return Array.isArray(object && object.material)
    ? object.material.filter(Boolean)
    : object && object.material ? [object.material] : [];
}

function programIdentity(program) {
  if (!program) return '';
  return String(program.cacheKey || program.name || (program.id != null ? `id:${program.id}` : ''));
}

function rendererProgramKeys(renderer) {
  const programs = renderer && renderer.info && renderer.info.programs;
  return new Set(Array.isArray(programs) ? programs.map(programIdentity).filter(Boolean) : []);
}

function materialProgramKeys(renderer, material) {
  if (!renderer || !material || !renderer.properties
      || typeof renderer.properties.get !== 'function') return new Set();
  let properties = null;
  try { properties = renderer.properties.get(material); } catch (_) { return new Set(); }
  const keys = new Set();
  const programs = properties && properties.programs;
  if (programs && typeof programs.keys === 'function') {
    for (const key of programs.keys()) if (key != null && String(key)) keys.add(String(key));
  }
  const current = properties && properties.currentProgram;
  const currentKey = programIdentity(current);
  if (currentKey) keys.add(currentKey);
  return keys;
}

function geometryDisposeListenerCount(geometry) {
  const listeners = geometry && geometry._listeners && geometry._listeners.dispose;
  if (Array.isArray(listeners)) return listeners.length;
  return listeners && Number.isFinite(listeners.size) ? listeners.size : 0;
}

function admissionRoot(object, scene) {
  let root = object || null;
  while (root && root.parent && root.parent !== scene) root = root.parent;
  return root || object || null;
}

function objectLabel(object) {
  return String(object && (object.name || object.type || object.uuid) || 'unnamed-object');
}

function materialLabel(material) {
  return String(material && (material.name || material.type || material.uuid) || 'no-material');
}

function combineResourceIdentities(values) {
  const result = {};
  for (const key of ['geometryBufferIds', 'blockingTextureIds', 'shadowResourceIds']) {
    result[key] = Object.freeze([...new Set(values.flatMap((value) => value && value[key] || []))].sort());
  }
  return Object.freeze(result);
}

// One synchronous submission only. Preserve any guard/instrumentation already installed and
// restore it even when the render throws. Three returns undefined for both a successful draw
// and a guard refusal, so only an increased renderer.info.render.calls proves submission.
export function beginOpeningFirstDrawObservation(renderer, {
  plan = null, receipt = null, preSubmitValidation = null, submissionScene = plan?.scene,
} = {}) {
  const scene = plan && plan.scene;
  const before = captureOpeningSubmissionValidationState(null, renderer,
    preSubmitValidation && preSubmitValidation.currentResources);
  const previous = renderer && renderer.renderBufferDirect;
  // A settled bloom guard normally rearms by finding its exact raw inner draw. The
  // observation temporarily occupies that slot, so keep the guard in its delegate.
  const draw = renderer?.__sfUnreadyDrawGuardWrapped === true
    && previous === renderer.__sfUnreadyDrawGuardInner
    && typeof renderer.__sfUnreadyDrawGuardFn === 'function'
    ? renderer.__sfUnreadyDrawGuardFn : previous;
  const records = [];
  let active = true;
  let finished = null;
  let complete = typeof previous === 'function'
    && Number.isFinite(renderer && renderer.info && renderer.info.render && renderer.info.render.calls);
  // Three may install this listener in projectObject(), before renderBufferDirect runs.
  // Sample the settled scene once before submission. Program and resource IDs come from
  // the pre-submit validation snapshot and submitted draws.
  const geometryCensus = { objects: new Map() };
  try {
    submissionScene?.traverse?.((object) => {
      if (!isDrawable(object)) return;
      const geometry = object.geometry || null;
      geometryCensus.objects.set(object, { geometry, geometryDisposeListeners: geometryDisposeListenerCount(geometry) });
    });
  } catch (_) { complete = false; }
  const wrapper = function openingFirstDrawObserver(camera, drawScene, geometry, material, object, group) {
    const callsBefore = renderer.info && renderer.info.render && renderer.info.render.calls;
    let result;
    try { result = draw.call(this, camera, drawScene, geometry, material, object, group); }
    catch (error) { close(); throw error; }
    const callsAfter = renderer.info && renderer.info.render && renderer.info.render.calls;
    if (!Number.isFinite(callsBefore) || !Number.isFinite(callsAfter)) complete = false;
    if (!(callsAfter > callsBefore)) return result;
    if (scene) {
      let ancestor = object;
      while (ancestor && ancestor !== scene) ancestor = ancestor.parent;
      if (ancestor !== scene) return result;
    }
    try {
      const resources = captureOpeningResourceIdentitySets([{
        geometry, material, castShadow: object && object.castShadow,
        customDepthMaterial: object && object.customDepthMaterial,
        customDistanceMaterial: object && object.customDistanceMaterial,
      }], plan && plan.route || {});
      records.push(Object.freeze({
        object,
        root: objectLabel(admissionRoot(object, scene)),
        objectName: objectLabel(object),
        materialName: materialLabel(material),
        materialType: String(material && material.type || 'Material'),
        geometryId: resources.geometryBufferIds[0] || null,
        geometryDisposeListeners: geometryDisposeListenerCount(geometry),
        programKeys: Object.freeze([...materialProgramKeys(renderer, material)]),
        resourceIdentitySets: resources,
      }));
    } catch (_) {
      // Diagnostic capture cannot turn a successfully submitted draw into an application throw.
      // An incomplete observation still refuses to certify the first-draw receipt.
      complete = false;
    }
    return result;
  };
  if (typeof previous === 'function') renderer.renderBufferDirect = wrapper;
  const close = () => {
    if (!active) return;
    active = false;
    if (renderer && renderer.renderBufferDirect === wrapper) renderer.renderBufferDirect = previous;
  };
  return {
    before,
    geometryCensus,
    cancel: close,
    finish() {
      if (finished) return finished;
      close();
      const explicitTextures = scene ? [scene.background, scene.environment]
        .filter((texture) => texture && texture.isTexture === true) : [];
      const resources = combineResourceIdentities([
        before.currentResources,
        ...records.map((record) => record.resourceIdentitySets),
        captureOpeningResourceIdentitySets([], {}, explicitTextures),
      ]);
      finished = Object.freeze({
        ...captureOpeningSubmissionValidationState(receipt, renderer, resources),
        before,
        complete,
        draws: Object.freeze(records.slice()),
      });
      return finished;
    },
  };
}

export function openingProgramFamilyKey(key) {
  const value = String(key || 'unknown').trim();
  if (!value) return 'unknown';
  if (value === 'physical' || value.startsWith('physical,STANDARD')) return 'physical,STANDARD';
  const comma = value.indexOf(',');
  return comma >= 0 ? value.slice(0, comma) : value;
}

/**
 * Capture the one-frame identity baseline used to attribute a renderer.info count delta back to
 * production objects. Three does not expose WebGLGeometries, so the geometry marker observes the
 * dispose listener installed by WebGLGeometries.get() on first admission. Resource IDs are frozen
 * during this existing walk, so a later mutation of a retained Object3D cannot rewrite the census.
 */
export function captureOpeningAdmissionIdentity(renderer, scene, plan = null) {
  const planned = new Set(Array.isArray(plan && plan.compileSubjects)
    ? plan.compileSubjects.filter(Boolean) : []);
  const objects = new Map();
  if (scene && typeof scene.traverse === 'function') {
    scene.traverse((object) => {
      if (!isDrawable(object)) return;
      const materials = new Map();
      for (const material of materialList(object)) {
        materials.set(material, materialProgramKeys(renderer, material));
      }
      objects.set(object, {
        geometry: object.geometry || null,
        geometryDisposeListeners: geometryDisposeListenerCount(object.geometry),
        materials,
        planned: planned.has(object),
        resourceIdentitySets: captureOpeningResourceIdentitySets([object], plan && plan.route || {}),
      });
    });
  }
  return {
    programKeys: rendererProgramKeys(renderer),
    objects,
    resourceIdentitySets: combineResourceIdentities([...objects.values()].map((value) => value.resourceIdentitySets)),
  };
}

// Stepped twin: same census, iterative document-order DFS with a yield per batch of
// visited nodes so the driver can spread the baseline across refused first-draw
// frames and drain only the remainder inside the presented one.
export function* captureOpeningAdmissionIdentitySteps(renderer, scene, plan = null) {
  const planned = new Set(Array.isArray(plan && plan.compileSubjects)
    ? plan.compileSubjects.filter(Boolean) : []);
  const objects = new Map();
  if (scene) {
    const stack = [scene];
    let visited = 0;
    while (stack.length) {
      const object = stack.pop();
      if (object && isDrawable(object)) {
        const materials = new Map();
        for (const material of materialList(object)) {
          materials.set(material, materialProgramKeys(renderer, material));
        }
        objects.set(object, {
          geometry: object.geometry || null,
          geometryDisposeListeners: geometryDisposeListenerCount(object.geometry),
          materials,
          planned: planned.has(object),
          resourceIdentitySets: captureOpeningResourceIdentitySets([object], plan && plan.route || {}),
        });
      }
      const children = object && object.children;
      if (children && children.length) {
        for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
      }
      if (++visited % 512 === 0) yield;
    }
  }
  return {
    programKeys: rendererProgramKeys(renderer),
    objects,
    resourceIdentitySets: combineResourceIdentities([...objects.values()].map((value) => value.resourceIdentitySets)),
  };
}

function exemptionFor(row, exemptions) {
  for (const exemption of exemptions || []) {
    const reason = String(exemption && exemption.reason || '').trim();
    if (!reason) continue;
    if (exemption.root != null && String(exemption.root) !== row.root) continue;
    if (exemption.object != null && String(exemption.object) !== row.object) continue;
    if (exemption.material != null && String(exemption.material) !== row.material) continue;
    if (exemption.programFamilyKey != null
        && !row.programFamilyKeys.includes(String(exemption.programFamilyKey))) continue;
    return reason;
  }
  return null;
}

/** Name every scene-owned object/material that acquired geometry or a new program on first draw. */
export function describeOpeningAdmissionIdentityDelta(
  before, renderer, scene, plan = null, options = {},
) {
  const baseline = before || { programKeys: new Set(), objects: new Map() };
  const afterProgramKeys = rendererProgramKeys(renderer);
  const newProgramKeys = [...afterProgramKeys]
    .filter((key) => !baseline.programKeys.has(key))
    .sort();
  const newProgramSet = new Set(newProgramKeys);
  const newProgramFamilyKeys = [...new Set(newProgramKeys.map(openingProgramFamilyKey))].sort();
  const planned = new Set(Array.isArray(plan && plan.compileSubjects)
    ? plan.compileSubjects.filter(Boolean) : []);
  const lateAdmissions = [];
  const attributedProgramKeys = new Set();

  if (scene && typeof scene.traverse === 'function') {
    scene.traverse((object) => {
      if (!isDrawable(object)) return;
      const prior = baseline.objects.get(object);
      const geometryAdmitted = !!object.geometry && (
        !prior
        || prior.geometry !== object.geometry
        || geometryDisposeListenerCount(object.geometry) > prior.geometryDisposeListeners
      );
      const materials = materialList(object);
      const rows = materials.length > 0 ? materials : [null];
      for (const material of rows) {
        const priorKeys = prior && prior.materials.get(material) || new Set();
        const programKeys = [...materialProgramKeys(renderer, material)]
          .filter((key) => newProgramSet.has(key) && !priorKeys.has(key))
          .sort();
        if (!geometryAdmitted && programKeys.length === 0) continue;
        for (const key of programKeys) attributedProgramKeys.add(key);
        const root = admissionRoot(object, scene);
        const row = {
          root: objectLabel(root),
          object: objectLabel(object),
          material: materialLabel(material),
          materialType: String(material && material.type || 'Material'),
          geometryAdmitted,
          programFamilyKeys: [...new Set(programKeys.map(openingProgramFamilyKey))].sort(),
          programKeys,
          planned: planned.has(object) || !!(prior && prior.planned),
          exempted: false,
          exemptionReason: null,
        };
        const reason = exemptionFor(row, options.exemptions);
        if (reason) {
          row.exempted = true;
          row.exemptionReason = reason;
        }
        lateAdmissions.push(row);
      }
    });
  }

  lateAdmissions.sort((a, b) => (
    a.root.localeCompare(b.root)
    || a.object.localeCompare(b.object)
    || a.material.localeCompare(b.material)
  ));
  const unattributedProgramKeys = newProgramKeys
    .filter((key) => !attributedProgramKeys.has(key));
  const unattributedProgramFamilyKeys = [...new Set(
    unattributedProgramKeys.map(openingProgramFamilyKey),
  )].sort();
  const exemptedProgramFamilyKeys = [];
  const unexplainedProgramFamilies = [];
  for (const family of unattributedProgramFamilyKeys) {
    const exemption = exemptionFor({
      root: '', object: '', material: '', programFamilyKeys: [family],
    }, options.exemptions);
    if (exemption) exemptedProgramFamilyKeys.push({ family, reason: exemption });
    else unexplainedProgramFamilies.push(family);
  }
  return {
    newProgramKeys,
    newProgramFamilyKeys,
    lateAdmissions,
    unattributedProgramKeys,
    unattributedProgramFamilyKeys: unexplainedProgramFamilies,
    exemptedProgramFamilyKeys,
    unexplained: lateAdmissions.some((row) => row.exempted !== true)
      || unexplainedProgramFamilies.length > 0,
  };
}

// Stepped twin of describeOpeningAdmissionIdentityDelta — the deferred diagnostics
// drive it in ≤4ms timer-gap slices so the O(scene)+per-material pass never lands
// whole inside one early-flight frame. Every output row/set is sorted or filtered
// before returning, so the explicit-stack visit order produces identical output.
export function* describeOpeningAdmissionIdentityDeltaSteps(
  before, renderer, scene, plan = null, options = {},
) {
  if (options.observation) {
    return yield* describeObservedOpeningAdmissionDeltaSteps(before, options.observation, plan, options);
  }
  const baseline = before || { programKeys: new Set(), objects: new Map() };
  const afterProgramKeys = rendererProgramKeys(renderer);
  const newProgramKeys = [...afterProgramKeys]
    .filter((key) => !baseline.programKeys.has(key))
    .sort();
  const newProgramSet = new Set(newProgramKeys);
  const newProgramFamilyKeys = [...new Set(newProgramKeys.map(openingProgramFamilyKey))].sort();
  const planned = new Set(Array.isArray(plan && plan.compileSubjects)
    ? plan.compileSubjects.filter(Boolean) : []);
  const lateAdmissions = [];
  const attributedProgramKeys = new Set();

  if (scene && typeof scene.traverse === 'function') {
    const stack = [scene];
    let visited = 0;
    while (stack.length > 0) {
      const object = stack.pop();
      if ((++visited % 512) === 0) yield;
      const children = object.children;
      if (Array.isArray(children)) {
        for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
      }
      if (!isDrawable(object)) continue;
      const prior = baseline.objects.get(object);
      const geometryAdmitted = !!object.geometry && (
        !prior
        || prior.geometry !== object.geometry
        || geometryDisposeListenerCount(object.geometry) > prior.geometryDisposeListeners
      );
      const materials = materialList(object);
      const rows = materials.length > 0 ? materials : [null];
      for (const material of rows) {
        const priorKeys = prior && prior.materials.get(material) || new Set();
        const programKeys = [...materialProgramKeys(renderer, material)]
          .filter((key) => newProgramSet.has(key) && !priorKeys.has(key))
          .sort();
        if (!geometryAdmitted && programKeys.length === 0) continue;
        for (const key of programKeys) attributedProgramKeys.add(key);
        const root = admissionRoot(object, scene);
        const row = {
          root: objectLabel(root),
          object: objectLabel(object),
          material: materialLabel(material),
          materialType: String(material && material.type || 'Material'),
          geometryAdmitted,
          programFamilyKeys: [...new Set(programKeys.map(openingProgramFamilyKey))].sort(),
          programKeys,
          planned: planned.has(object) || !!(prior && prior.planned),
          exempted: false,
          exemptionReason: null,
        };
        const reason = exemptionFor(row, options.exemptions);
        if (reason) {
          row.exempted = true;
          row.exemptionReason = reason;
        }
        lateAdmissions.push(row);
      }
    }
  }

  lateAdmissions.sort((a, b) => (
    a.root.localeCompare(b.root)
    || a.object.localeCompare(b.object)
    || a.material.localeCompare(b.material)
  ));
  const unattributedProgramKeys = newProgramKeys
    .filter((key) => !attributedProgramKeys.has(key));
  const unattributedProgramFamilyKeys = [...new Set(
    unattributedProgramKeys.map(openingProgramFamilyKey),
  )].sort();
  const exemptedProgramFamilyKeys = [];
  const unexplainedProgramFamilies = [];
  for (const family of unattributedProgramFamilyKeys) {
    const exemption = exemptionFor({
      root: '', object: '', material: '', programFamilyKeys: [family],
    }, options.exemptions);
    if (exemption) exemptedProgramFamilyKeys.push({ family, reason: exemption });
    else unexplainedProgramFamilies.push(family);
  }
  return {
    newProgramKeys,
    newProgramFamilyKeys,
    lateAdmissions,
    unattributedProgramKeys,
    unattributedProgramFamilyKeys: unexplainedProgramFamilies,
    exemptedProgramFamilyKeys,
    unexplained: lateAdmissions.some((row) => row.exempted !== true)
      || unexplainedProgramFamilies.length > 0,
  };
}

function* describeObservedOpeningAdmissionDeltaSteps(before, observation, plan, options) {
  const newProgramKeys = observation.programKeys
    .filter((key) => !observation.before.programKeys.includes(key)).sort();
  const newProgramSet = new Set(newProgramKeys);
  const knownGeometry = new Set(observation.before.currentResources.geometryBufferIds);
  const planned = new Set(plan && plan.compileSubjects || []);
  const attributed = new Set();
  const lateAdmissions = [];
  const seen = new Set();
  let visited = 0;
  for (const draw of observation.draws) {
    if (++visited % 128 === 0) yield;
    const prior = before && before.objects && before.objects.get(draw.object);
    const geometryAdmitted = !!draw.geometryId && (!knownGeometry.has(draw.geometryId)
      || (prior && draw.geometryDisposeListeners > prior.geometryDisposeListeners));
    const programKeys = draw.programKeys.filter((key) => newProgramSet.has(key)).sort();
    if (!geometryAdmitted && programKeys.length === 0) continue;
    const row = {
      root: draw.root, object: draw.objectName, material: draw.materialName,
      materialType: draw.materialType, geometryAdmitted,
      programFamilyKeys: [...new Set(programKeys.map(openingProgramFamilyKey))].sort(),
      programKeys, planned: planned.has(draw.object) || !!(prior && prior.planned),
      exempted: false, exemptionReason: null,
    };
    const identity = JSON.stringify(row);
    if (seen.has(identity)) continue;
    seen.add(identity);
    for (const key of programKeys) attributed.add(key);
    const reason = exemptionFor(row, options.exemptions);
    if (reason) { row.exempted = true; row.exemptionReason = reason; }
    lateAdmissions.push(row);
  }
  lateAdmissions.sort((a, b) => a.root.localeCompare(b.root)
    || a.object.localeCompare(b.object) || a.material.localeCompare(b.material));
  const unattributedProgramKeys = newProgramKeys.filter((key) => !attributed.has(key));
  const exemptedProgramFamilyKeys = [];
  const unexplainedProgramFamilies = [];
  for (const family of [...new Set(unattributedProgramKeys.map(openingProgramFamilyKey))].sort()) {
    const exemption = exemptionFor({ root: '', object: '', material: '', programFamilyKeys: [family] }, options.exemptions);
    if (exemption) exemptedProgramFamilyKeys.push({ family, reason: exemption });
    else unexplainedProgramFamilies.push(family);
  }
  return {
    newProgramKeys,
    newProgramFamilyKeys: [...new Set(newProgramKeys.map(openingProgramFamilyKey))].sort(),
    lateAdmissions, unattributedProgramKeys,
    unattributedProgramFamilyKeys: unexplainedProgramFamilies,
    exemptedProgramFamilyKeys,
    unexplained: lateAdmissions.some((row) => !row.exempted) || unexplainedProgramFamilies.length > 0,
  };
}

export function materialHasCompiledProgram(material, getProperties, object = null, target = null) {
  if (!material || typeof getProperties !== 'function') return false;
  try {
    const rec = getProperties(material);
    if (!rec || !rec.currentProgram) return false;
    if (typeof rec.instancing === 'boolean') {
      if (rec.__version !== undefined && rec.__version !== material.version) return false;
      if (object) {
        const wantInst = object.isInstancedMesh === true;
        const wantColor = wantInst && object.instanceColor !== null;
        const wantMorph = wantInst && object.morphTexture !== null;
        if (rec.instancing !== wantInst
            || rec.instancingColor !== wantColor
            || rec.instancingMorph !== wantMorph) {
          return false;
        }
      }
      if (target && target.linearTarget === true) {
        if (typeof rec.outputColorSpace === 'string' && rec.outputColorSpace !== 'srgb-linear') return false;
        if (Number.isFinite(Number(rec.toneMapping)) && Number(rec.toneMapping) !== 0) return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function isOpeningColorBatchLeaf(subject) {
  return subject?.isMesh === true && subject.isObject3D === true && subject.isLight !== true
    && subject.children.length === 0 && subject.geometry != null && subject.material != null
    && subject.userData?.authoredReadableFallbackLayer !== true;
}

function colorBatchLeafNeedsReveal(subject) {
  return subject.visible !== true || subject.isInstancedMesh === true
    || subject.isSkinnedMesh === true || subject.isBatchedMesh === true
    || subject.geometry.isInstancedBufferGeometry === true
    || !(subject.geometry.drawRange?.count > 0);
}

/** A synchronous WebGL color compile can share its lighting walk across leaves that contain no lights. */
export function openingColorCompileUnit(subjects, start, limit = 12) {
  const first = subjects[start];
  let end = start + 1;
  let reveal = true;
  if (isOpeningColorBatchLeaf(first)) {
    reveal = colorBatchLeafNeedsReveal(first);
    const stop = Math.min(subjects.length, start + limit);
    while (end < stop && isOpeningColorBatchLeaf(subjects[end])) {
      reveal ||= colorBatchLeafNeedsReveal(subjects[end]);
      end += 1;
    }
  }
  if (end === start + 1) return { subject: first, end, reveal: true };

  // WebGLRenderer.compile reads the exact meshes through these walks. This is a compile-only
  // view, so the live children keep their parents, transforms, visibility and resource owners.
  const batch = new Group();
  batch.name = 'SF_OpeningColorCompileBatch';
  batch.traverse = batch.traverseVisible = (visit) => {
    visit(batch);
    for (let i = start; i < end; i += 1) visit(subjects[i]);
  };
  return { subject: batch, end, reveal };
}

const seenMaterialVariantsBySet = new WeakMap();

function admissionDrawVariantBit(object) {
  if (!object || typeof object !== 'object') return 1;
  if (object.isInstancedMesh === true) {
    const ic = object.instanceColor != null ? 1 : 0;
    const im = object.morphTexture != null ? 2 : 0;
    return 1 << (1 + ic + im);
  }
  if (object.isSkinnedMesh === true) return 1 << 5;
  if (object.isBatchedMesh === true) return object._colorsTexture != null ? (1 << 7) : (1 << 6);
  return 1;
}

export function uniqueAdmissionUnits(subjects, options = {}) {
  const programSubjects = [];
  const geometrySubjects = [];
  // Callers driving the unit construction in slices pass their own dedupe sets —
  // the sets carry the cross-chunk seen state, so chunked accumulation produces
  // the same dedupe as one monolithic call.
  const seenMaterials = options.seenMaterials instanceof Set ? options.seenMaterials : new Set();
  let seenVariants = seenMaterialVariantsBySet.get(seenMaterials);
  if (!seenVariants) {
    seenVariants = new Map();
    seenMaterialVariantsBySet.set(seenMaterials, seenVariants);
  }
  const seenGeometries = options.seenGeometries instanceof Set ? options.seenGeometries : new Set();
  const skipReady = typeof options.skipReadyMaterial === 'function'
    ? options.skipReadyMaterial
    : null;
  const list = Array.isArray(subjects) ? subjects : [subjects];
  // Sliced drivers pass a window instead of a sliced copy — one fresh array
  // per chunk per pace tick was pure allocation churn mid-cook.
  const listStart = Number.isInteger(options.start) ? Math.max(0, options.start) : 0;
  const listEnd = Number.isInteger(options.end) ? Math.min(list.length, options.end) : list.length;
  for (let listIndex = listStart; listIndex < listEnd; listIndex++) {
    const object = list[listIndex];
    if (!object) continue;
    const variantBit = admissionDrawVariantBit(object);
    let addedProgram = false;
    for (const material of materialList(object)) {
      // Dedupe per (material, draw-variant) so Mesh + InstancedMesh + colored-InstancedMesh
      // sharing one Material each retain a compile subject while duplicates still collapse.
      const prevMask = seenVariants.get(material) || 0;
      if ((prevMask & variantBit) !== 0) continue;
      seenVariants.set(material, prevMask | variantBit);
      seenMaterials.add(material);
      if (skipReady && skipReady(material, object)) continue;
      if (!addedProgram) {
        programSubjects.push(object);
        addedProgram = true;
      }
    }
    if (object.geometry && !seenGeometries.has(object.geometry)) {
      seenGeometries.add(object.geometry);
      geometrySubjects.push(object);
    }
  }
  return {
    programSubjects,
    geometrySubjects,
    materialCount: seenMaterials.size,
    geometryCount: seenGeometries.size,
  };
}

/**
 * Reusable drawable-hide session for a batched touch loop. The scene's drawable
 * enumeration is O(scene) — mint it once per cook and share `drawables` across
 * the cook's legs. `keep` is per-CALL state (withOnlySubjectsDrawable mints it
 * per batch); session objects carry no keep set at all — re-drawing every prior
 * batch's subjects in
 * each later absorbed pass. Under-hiding is safe by contract — a drawable the
 * session under-covers just draws inside the absorbed touch pass (which exists
 * to absorb links), never inside a presented frame; stale entries for detached
 * nodes hide+restore harmlessly.
 */
export function drawableHideSession(scene) {
  const drawables = [];
  if (scene && typeof scene.traverse === 'function') {
    scene.traverse((object) => {
      if (isDrawable(object)) drawables.push(object);
    });
  }
  return { scene, drawables };
}

// Stepped twin of the session mint: the O(scene) enumeration yields at stride
// boundaries so a lazy mid-cook mint paces across presents instead of landing
// atomic inside the admit leg. Reversed-children push reproduces traverse's
// pre-order exactly (drawables order is cosmetic — the hide pass only reads
// membership).
export function* drawableHideSessionSteps(scene, sliceEvery = 4096) {
  const drawables = [];
  if (scene) {
    const stack = [scene];
    let visited = 0;
    while (stack.length > 0) {
      const object = stack.pop();
      if (isDrawable(object)) drawables.push(object);
      const children = object.children || [];
      for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
      if ((++visited % sliceEvery) === 0) yield;
    }
  }
  return { scene, drawables };
}

function keepForExactTargetSubjects(subjects) {
  // `keep` scopes to THIS call's subjects: whileRevealedGroup now holds reveals
  // across suspension, so a session-accumulated keep re-draws every prior
  // batch's subjects inside each later absorbed pass (≈N²/48 subject-draws per
  // cook). Prior-batch members are hidden by the scan below — their programs
  // already linked in their own batch — and restore in `finally`.
  const keep = new Set();
  // A drawable ancestor must stay un-hidden: render() skips a hidden object's whole subtree, so
  // hiding one would make the subject's "draw" a silent no-op and leave its program cold. The
  // same holds for descendants — a Group subject whose mesh children are hidden draws nothing.
  for (const subject of (Array.isArray(subjects) ? subjects : [subjects])) {
    if (!subject || keep.has(subject)) continue;
    keep.add(subject);
    for (let p = subject.parent; p && !keep.has(p); p = p.parent) keep.add(p);
    if (typeof subject.traverse === 'function') subject.traverse((node) => keep.add(node));
  }
  return keep;
}

export function withOnlySubjectsDrawable(scene, subjects, fn, session) {
  const keep = keepForExactTargetSubjects(subjects);
  const saved = [];
  if (session) {
    for (const object of session.drawables) {
      if (object.visible === false || keep.has(object)) continue;
      saved.push(object);
      object.visible = false;
    }
  } else if (scene && typeof scene.traverse === 'function') {
    // An already hidden branch cannot draw; leave its visibility untouched.
    const traverse = typeof scene.traverseVisible === 'function' ? scene.traverseVisible : scene.traverse;
    traverse.call(scene, (object) => {
      if (object.visible === false || !isDrawable(object) || keep.has(object)) return;
      saved.push(object);
      object.visible = false;
    });
  }
  try {
    return fn();
  } finally {
    // Only visible objects were hidden, so restore is `visible = true`. Bare references, not
    // {object, visible} records: this runs per touch over every drawable (~90 MB per cook).
    for (let i = 0; i < saved.length; i += 1) saved[i].visible = true;
  }
}

function exactTargetColorMaterial(object, group) {
  const material = Array.isArray(object.material) ? object.material[group?.materialIndex] : object.material;
  return material && material.visible !== false && material.colorWrite !== false ? material : null;
}

function hasLinkedBatchingUniforms(program) {
  // A successful native draw has already populated Three's uniform reflection.
  const uniforms = program?.getUniforms?.()?.map;
  return !!(uniforms?.batchingTexture && uniforms.batchingIdTexture
    && program.diagnostics?.runnable !== false);
}

function hasExactTargetDrawRange(object, group) {
  const geometry = object.geometry;
  if (object.isBatchedMesh === true) return object._multiDrawCount > 0;
  if (object.isInstancedMesh === true && object.count <= 0) return false;
  if (object.isInstancedMesh !== true && geometry.isInstancedBufferGeometry === true
      && geometry.instanceCount <= 0) return false;
  const range = geometry.drawRange;
  const start = range?.start ?? 0;
  const end = start + (range?.count ?? Infinity);
  const elements = geometry.index?.count ?? geometry.attributes?.position?.count ?? Infinity;
  const groupStart = group?.start ?? 0;
  const drawStart = Math.max(0, start, groupStart);
  const drawEnd = Math.min(elements, end, groupStart + (group?.count ?? Infinity));
  return Number.isFinite(drawEnd) && drawEnd > drawStart;
}

/**
 * Draw one already-compiled subject to the exact HDR/screen target so ANGLE links the program
 * and uploads its buffers. Other drawables stay in the graph for lights but are hidden so this
 * is not a whole-scene discovery pass.
 *
 * `subject` may also be an array: every listed subject draws in ONE render. Each subject still
 * gets exactly the draw it would get alone (same program, same buffers, same target, same
 * lights); only the whole-scene hide/restore walk and the render call's fixed cost are shared.
 */
export function touchSubjectOnExactTarget(renderer, renderTarget, subject, camera, lightingScene, options = {}) {
  const subjects = (Array.isArray(subject) ? subject : [subject]).filter(Boolean);
  const assertSubjectActive = (item) => {
    if (!isRetiredRigidOpaqueBatch(item)) return;
    const error = new Error('Exact-target admission owner became inactive');
    error.name = 'AbortError';
    error.code = 'SF_EXACT_TARGET_OWNER_INACTIVE';
    throw error;
  };
  for (const item of subjects) assertSubjectActive(item);
  if (!renderer || typeof renderer.render !== 'function' || subjects.length === 0 || !lightingScene) {
    return { skipped: true, reason: 'touch unavailable' };
  }
  const previousTarget = typeof renderer.getRenderTarget === 'function'
    ? renderer.getRenderTarget()
    : null;
  const previousCubeFace = renderer.getActiveCubeFace?.();
  const previousMipmapLevel = renderer.getActiveMipmapLevel?.();
  const previousAutoClear = renderer.autoClear;
  // The render below draws the lighting scene's graph — a subject outside it (a detached authored
  // root mid-prepare, or one parented into a foreign staging group) contributes nothing, so its
  // "touched" program still links inside the first presented pass. Park each foreign subject in
  // the lighting scene for the draw and restore its real parentage afterwards.
  //
  // Invariant: the parked subject must not carry a residency-owner identity — reparenting fires
  // Object3D 'removed' events, and owner roots treat that as boundary removal (asset residency
  // release). Every caller passes content roots/leaves, never an owner boundary.
  const parked = [];
  const cullable = new Set();
  // D102: a keep-member drawable whose geometry is gone (torn down, or never
  // committed while its admission was queued) still reaches Three's
  // WebGLGeometries.get — projectObject runs WebGLObjects.update (which reads
  // geometry.id) before it ever tests material.visible, so hiding the node via
  // its MATERIAL cannot prevent the throw; only object.visible === false makes
  // the traversal skip it. Hiding the node is therefore mandatory — but hiding
  // its subtree is not, since a null-geometry node can sit on the subject's own
  // ancestor chain or inside its subtree, and every keep member must stay
  // drawable for the touch to admit anything. Each such node's children are
  // moved to the nearest visible in-scene ancestor (or the scene itself for a
  // detached keep root) through direct children-array edits — no add()/remove(),
  // so no 'removed'/'added' events fire and residency owners see no boundary
  // churn — the node itself is hidden for the draw, and all of it is restored
  // in finally. Sim state, materials, and geometry are untouched.
  const geometryless = [];
  {
    const seen = new Set();
    const mark = (node, subject) => {
      if (!node || seen.has(node)) return;
      seen.add(node);
      // The compile reveal hides an explicitly selected subject with missing
      // geometry before it calls touch. Keep that subject in the receipt.
      if (!isDrawable(node) || (node.visible === false && !subjects.includes(node))) return;
      const geometry = node.geometry;
      if (geometry != null && geometry.id != null) return;
      geometryless.push({
        node,
        subject: objectLabel(subject),
        object: objectLabel(node),
        reason: 'null-geometry',
      });
    };
    for (const item of subjects) {
      if (typeof item.traverse === 'function') item.traverse((node) => mark(node, item));
      else mark(item, item);
      for (let p = item && item.parent; p; p = p.parent) mark(p, item);
    }
  }
  const geometrylessNodes = new Set(geometryless.map((row) => row.node));
  const isUnderScene = (node) => {
    for (let p = node; p; p = p.parent) if (p === lightingScene) return true;
    return false;
  };
  const cameraSelects = (node, eye) => !eye?.layers || node.layers?.test(eye.layers);
  const inCameraLayers = (node) => cameraSelects(node, camera)
    && (camera?.isArrayCamera !== true || camera.cameras.some(eye => cameraSelects(node, eye)));
  const selectsColor = (node) => !node.userData?.authoredReadableFallbackLayer && inCameraLayers(node)
    && materialList(node).some(material => material.visible !== false && material.colorWrite !== false)
    && (node.isInstancedMesh !== true || node.count > 0)
    && (node.isBatchedMesh !== true || !node._instanceInfo?.every(instance => !instance.active || !instance.visible));
  const missingRequiredGeometry = geometryless.some(({ node }) => {
    if (!selectsColor(node)) return false;
    // A structural holder can carry valid drawables through the splice below.
    let hasDrawableChild = false;
    for (const childRoot of node.children || []) {
      childRoot.traverseVisible?.(child => {
        if (isDrawable(child) && child.geometry?.id != null && selectsColor(child)) {
          hasDrawableChild = true;
        }
      });
      if (hasDrawableChild) return false;
    }
    const attached = isUnderScene(node);
    let selected = false;
    for (let current = node; current; current = current.parent) {
      if (current.visible === false && !(current === node && subjects.includes(node))) return false;
      if (subjects.includes(current)) {
        if (!attached) return true; // This authored subject will be parked into the scene.
        selected = true;
      }
      if (current === lightingScene) break;
    }
    return selected;
  });
  // The nearest ancestor that projectObject can still reach. Ancestors of keep
  // members are keep members too, so a visible in-scene ancestor is never hidden
  // by the keep pass below; a fully detached keep chain roots at the scene.
  const spliceHostFor = (node) => {
    for (let p = node.parent; p; p = p.parent) {
      if (p.visible !== false && isUnderScene(p)) return p;
    }
    return lightingScene;
  };
  const depthOf = (node) => {
    let depth = 0;
    for (let p = node && node.parent; p; p = p.parent) depth += 1;
    return depth;
  };
  const leavesBySubject = new Map();
  const selectedLeaves = new Set();
  for (const item of subjects) {
    const leaves = [];
    const collect = (node) => {
      if (!isDrawable(node) || geometrylessNodes.has(node) || node.geometry == null || node.visible === false) return;
      leaves.push(node);
      selectedLeaves.add(node);
    };
    if (typeof item.traverse === 'function') item.traverse(collect);
    else collect(item);
    if (leaves.length) leavesBySubject.set(item, leaves);
  }
  const drawableSubjects = [...leavesBySubject.keys()];
  const childSplices = [];
  const hiddenForTouch = new Map();
  const unsafeForTouch = new Set();
  const observed = new Map();
  const priorDraw = renderer.renderBufferDirect;
  const observing = typeof priorDraw === 'function' && typeof renderer.getRenderTarget === 'function'
    && Number.isFinite(renderer.info?.render?.calls);
  // Legacy render adapters do not expose native draw submission. Keep their warm-pass
  // result separate from native proof. The game's WebGL renderer always requires proof.
  const compatibilityOnly = !observing && renderer.isWebGLRenderer !== true && typeof priorDraw !== 'function';
  const exactTarget = renderTarget || null;
  const requiredPrograms = options.requiredExactPrograms;
  if (requiredPrograms && (!observing || priorDraw.spacefaceSelectsPresentedProgram !== true
      || requiredPrograms.target !== exactTarget || requiredPrograms.scene !== lightingScene)) {
    return { skipped: true, incomplete: true, reason: 'exact-program-mismatch' };
  }
  const capturePrograms = options.captureExactPrograms === true || !!requiredPrograms;
  const programLeaves = capturePrograms ? new Map() : null;
  const warmupScissor = options.scissorForWarmup === true && !options.normalOverrideMaterial
    && exactTarget?.isWebGLRenderTarget === true && exactTarget.samples === 0
    && exactTarget.scissor?.isVector4 === true
    && exactTarget.viewport?.isVector4 === true && exactTarget.viewport.z >= 1 && exactTarget.viewport.w >= 1
    && (!exactTarget.scissorTest || exactTarget.scissor.equals(exactTarget.viewport))
    ? exactTarget.scissor : null;
  const previousWarmupScissorTest = exactTarget?.scissorTest;
  let previousWarmupScissor = null;
  const onExactTarget = () => renderer.getRenderTarget() === exactTarget
    && (typeof renderer.getActiveCubeFace !== 'function' || renderer.getActiveCubeFace() === 0)
    && (typeof renderer.getActiveMipmapLevel !== 'function' || renderer.getActiveMipmapLevel() === 0);
  const isExactCamera = (drawCamera) => drawCamera === camera
    || (camera?.isArrayCamera === true && camera.cameras.includes(drawCamera));
  const override = options.normalOverrideMaterial;
  const matchesPass = (drawScene) => drawScene === lightingScene && (override
    ? drawScene.overrideMaterial === override && renderer.__sfGraphNormalPass === true
    : !drawScene.overrideMaterial && renderer.__sfGraphNormalPass !== true);
  const expectedMaterial = (object, group) => {
    const color = exactTargetColorMaterial(object, group);
    if (!override || !color) return color;
    return override.visible !== false && override.colorWrite !== false ? override : null;
  };
  let currentSelectedDraw = false;
  let selectedProgram;
  let programMismatch = false;
  const observeDraw = function (drawCamera, drawScene, geometry, material, object, group, ...args) {
    const previousSelectedDraw = currentSelectedDraw;
    const previousProgram = selectedProgram;
    selectedProgram = null;
    currentSelectedDraw = selectedLeaves.has(object) && geometry === object.geometry
      && hasExactTargetDrawRange(object, group)
      && (drawScene == null || drawScene === lightingScene);
    const exact = currentSelectedDraw && matchesPass(drawScene) && isExactCamera(drawCamera)
      && onExactTarget() && material != null && material === expectedMaterial(object, group);
    const before = exact ? renderer.info.render.calls : null;
    try {
      if (requiredPrograms) {
        // Only the exact color pass may consume this proof. Three consults the
        // callback after selecting the real binding and before allocating a program.
        if (!exact) return false;
        const expected = requiredPrograms.leaves.get(object.uuid)?.get(group ?? null);
        const upstream = args[0];
        args[0] = (program, properties, abandoned) => {
          if (abandoned || !program?.program || expected?.program !== program
              || expected.handle !== program.program || expected.material !== material
              || expected.geometry !== geometry || expected.input !== openingPreparedLeafKey(object)
              || !geometryGpuResident(geometry) || materialTextureFault(material, renderer)
              || !renderer.info.programs?.includes(program)
              || renderer.__sfExactProgramInvalid?.(program) || program.isReady?.() !== true
              || (upstream && !upstream(program, properties, abandoned))) {
            programMismatch = true;
            return false;
          }
          selectedProgram = program;
          return true;
        };
      }
      const result = priorDraw.call(this, drawCamera, drawScene, geometry, material, object, group, ...args);
      if (exact && result !== false && renderer.info.render.calls > before && onExactTarget()
          && (!requiredPrograms || selectedProgram)
          && (!options.requireBatching || (matchesPass(drawScene) && object.isBatchedMesh === true
            && hasLinkedBatchingUniforms(selectedProgram)))) {
        let groups = observed.get(object);
        if (!groups) observed.set(object, groups = new Map());
        const draw = { geometry, material };
        if (capturePrograms && selectedProgram?.program) {
          draw.program = selectedProgram;
          draw.handle = selectedProgram.program;
          draw.input = openingPreparedLeafKey(object);
        }
        groups.set(group ?? null, draw);
      }
      return result;
    } finally {
      selectedProgram = previousProgram;
      currentSelectedDraw = previousSelectedDraw;
    }
  };
  const pendingPrograms = new Set();
  let invalidProgram = false;
  let releaseUploadLeases = () => {};
  try {
    // Shallowest-first so a nested null-geometry node is re-seated before its own
    // children are moved; the finally below restores deepest-first.
    const orderedGeometryless = geometryless.slice()
      .sort((a, b) => depthOf(a.node) - depthOf(b.node));
    for (const row of orderedGeometryless) {
      const node = row.node;
      const host = spliceHostFor(node);
      const children = Array.isArray(node.children) ? node.children.slice() : [];
      const splice = { node, host: null, children };
      if (children.length > 0 && host && Array.isArray(host.children)) {
        splice.host = host;
        // Seat the children where the node itself sat so sibling order is
        // otherwise preserved; the keep pass decides their visibility by node.
        const at = host === node.parent ? host.children.indexOf(node) : -1;
        for (const child of children) {
          node._noteLightingOrLodChild?.(child, -1);
          child.parent = host;
          host._noteLightingOrLodChild?.(child, 1);
        }
        node.children.length = 0;
        if (at >= 0) host.children.splice(at, 0, ...children);
        else host.children.push(...children);
      }
      childSplices.push(splice);
      hiddenForTouch.set(node, node.visible);
      node.visible = false;
    }
    for (const item of subjects) {
      assertSubjectActive(item);
      if (item === lightingScene) continue;
      let underScene = false;
      for (let node = item; node; node = node.parent) {
        if (node === lightingScene) { underScene = true; break; }
      }
      if (underScene || typeof lightingScene.add !== 'function') continue;
      // Record the foreign parent's child index too — partsLibrary resolves objects through
      // index-based paths (objectPathFromRoot), so appending on restore would corrupt them.
      parked.push({
        item,
        parent: item.parent,
        index: item.parent && Array.isArray(item.parent.children)
          ? item.parent.children.indexOf(item)
          : -1,
      });
      lightingScene.add(item);
    }
    // The touch's only job is to make the subject's draw issue — a subject outside the camera
    // frustum (a parked detached root at its pre-commit local pose) would be culled and stay cold.
    for (const item of subjects) {
      if (typeof item.traverse === 'function') {
        item.traverse((node) => {
          if (node.frustumCulled === true) cullable.add(node);
        });
      }
      for (let node = item.parent; node; node = node.parent) {
        if (node.frustumCulled === true) cullable.add(node);
      }
    }
    for (const node of cullable) node.frustumCulled = false;
    renderer.autoClear = false;
    if (warmupScissor && drawableSubjects.length > 0) {
      previousWarmupScissor = warmupScissor.clone();
      const { x, y, z: width, w: height } = exactTarget.viewport;
      // Keep the real target, projection and viewport. Warming binds programs and uploads via
      // native draw calls, while the same 1x1 footprint as geometry residency limits color work.
      warmupScissor.set(Math.floor(x + (width - 1) / 2), Math.floor(y + (height - 1) / 2), 1, 1);
      exactTarget.scissorTest = true;
    }
    if (typeof renderer.setRenderTarget === 'function') renderer.setRenderTarget(exactTarget);
    if (drawableSubjects.length > 0) {
      // The native traversal follows the selected leaves and their live ancestors. A cached
      // drawable census is only the fallback for renderers that need a visibility pass.
      const nativeDrawableFilter = renderer.canFilterExactTargetDrawables?.(lightingScene, camera) === true;
      const draw = () => {
        for (const item of drawableSubjects) {
          if (typeof item.updateMatrixWorld === 'function') item.updateMatrixWorld(true);
          // The bloom frame hides these for the aspect-flip hold. This touch is a
          // second draw that reveals the subject on purpose, and three uploads
          // attributes before any draw guard can refuse. Hide the released meshes
          // for this draw too so it cannot create a zero-length buffer.
          if (typeof item.traverse === 'function') {
            item.traverse((node) => {
              if (!node || node.visible === false) return;
              // Sibling atlases still hold the chain the residency pass cleared
              // on this user. Restore before the draw so texStorage sees levels.
              restorePresentedCompressedMips(node.material);
              // projectObject uploads attributes before the draw guard. Skip a released
              // mirror only if this renderer would have to upload it again. The cohort
              // leaves ledger-proved GPU copies detached, so use those for the exact draw.
              const hide = orientationHoldHidesDrawable(renderer, node)
                || detachedGeometryUploadPending(node.geometry, renderer)
                || presentedCompressedUploadUnsafe(renderer, node.material);
              if (!hide) return;
              if (!hiddenForTouch.has(node)) hiddenForTouch.set(node, true);
              unsafeForTouch.add(node);
              node.visible = false;
            });
          }
        }
        // Keep refilled chains alive for this bind. A residency release in the
        // same turn would empty them again before texStorage reads mipmaps[0].
        releaseUploadLeases = retainPresentedTextureLeases(collectStartupTextures(drawableSubjects));
        for (const item of subjects) assertSubjectActive(item);
        // The exact draw can select a variant absent from the completed compile cohort.
        // Capture Three's selected wrapper without queueing a recursive admission.
        const previousDepth = renderer.__sfUnreadyDrawGuardDepth;
        const previousDefer = renderer.__sfDeferSelectedProgram;
        const previousExact = renderer.__sfExactTargetTouch;
        const hadDepth = Object.hasOwn(renderer, '__sfUnreadyDrawGuardDepth');
        const hadDefer = Object.hasOwn(renderer, '__sfDeferSelectedProgram');
        const hadExact = Object.hasOwn(renderer, '__sfExactTargetTouch');
        renderer.__sfExactTargetTouch = true;
        renderer.__sfUnreadyDrawGuardDepth = (previousDepth || 0) + 1;
        renderer.__sfDeferSelectedProgram = (program, object) => {
          const relevant = observing ? currentSelectedDraw : selectedLeaves.has(object);
          if (relevant && (options.requireBatching || capturePrograms)) selectedProgram = program;
          let ready = !!program && (!Object.hasOwn(program, 'program') || !!program.program);
          if (ready && typeof renderer.__sfExactProgramInvalid === 'function'
              && renderer.__sfExactProgramInvalid(program)) {
            if (relevant) invalidProgram = true;
            ready = false;
          }
          if (ready && typeof program.isReady === 'function') {
            try { ready = program.isReady() === true; } catch (_) { ready = false; }
          }
          if (!ready) {
            if (relevant) pendingPrograms.add(program);
            return true;
          }
          return false;
        };
        if (observing) renderer.renderBufferDirect = observeDraw;
        const instanceCullable = [];
        try {
          // BatchedMesh culls its instances separately from the scene's mesh cull.
          // Rebuild its list for this draw even if the last live view cached zero draws.
          for (const leaf of selectedLeaves) {
            if (leaf.isBatchedMesh !== true || leaf.perObjectFrustumCulled !== true) continue;
            instanceCullable.push(leaf);
            leaf.perObjectFrustumCulled = false;
            leaf._visibilityChanged = true;
          }
          if (nativeDrawableFilter) {
            // The keep set has every selected drawable's ancestors. An unrelated branch
            // only needs to be visited when it can supply a light or an LOD update.
            renderer.renderExactTargetDrawables(lightingScene, camera,
              keepForExactTargetSubjects(drawableSubjects), true);
          } else {
            renderer.render(lightingScene, camera);
          }
        }
        finally {
          for (const leaf of instanceCullable) {
            leaf.perObjectFrustumCulled = true;
            leaf._visibilityChanged = true;
          }
          if (renderer.renderBufferDirect === observeDraw) renderer.renderBufferDirect = priorDraw;
          if (hadDepth) renderer.__sfUnreadyDrawGuardDepth = previousDepth; else delete renderer.__sfUnreadyDrawGuardDepth;
          if (hadDefer) renderer.__sfDeferSelectedProgram = previousDefer; else delete renderer.__sfDeferSelectedProgram;
          if (hadExact) renderer.__sfExactTargetTouch = previousExact; else delete renderer.__sfExactTargetTouch;
        }
      };
      if (nativeDrawableFilter) draw();
      else withOnlySubjectsDrawable(lightingScene, drawableSubjects, draw, options.drawableSession);
    }
    const contextLost = invalidProgram || renderer.getContext?.()?.isContextLost?.() === true;
    const leafResults = new Map();
    const drawnLeafIds = [];
    for (const leaf of selectedLeaves) {
      if (leaf.geometry == null || !isUnderScene(leaf)) continue;
      let reachable = true;
      let unsafe = false;
      for (let node = leaf; node; node = node.parent) {
        // An admission safety hold must be reported as missing proof. Authored hidden
        // branches and LOD levels that projection leaves hidden have no selected draw.
        if (node.visible === false) {
          if (!unsafeForTouch.has(node)) { reachable = false; break; }
          unsafe = true;
        }
        if (node === lightingScene) break;
      }
      if (!reachable || !inCameraLayers(leaf)) continue;
      const groups = (Array.isArray(leaf.material) ? leaf.geometry.groups : [null])
        .filter((group) => expectedMaterial(leaf, group) && hasExactTargetDrawRange(leaf, group));
      if (groups.length === 0) continue;
      const proved = !contextLost && groups.every((group) => {
        const draw = observed.get(leaf)?.get(group);
        return draw?.geometry === leaf.geometry && draw.material === expectedMaterial(leaf, group);
      });
      if (proved) {
        drawnLeafIds.push(leaf.uuid);
        if (programLeaves) programLeaves.set(leaf.uuid, observed.get(leaf));
      }
      leafResults.set(leaf, proved || (!contextLost && compatibilityOnly && !unsafe));
    }
    const drawn = [];
    const undrawn = [];
    const excluded = [];
    for (const item of subjects) {
      const leaves = (leavesBySubject.get(item) || []).filter((leaf) => leafResults.has(leaf));
      if (leaves.length === 0) excluded.push(objectLabel(item));
      else if (leaves.every((leaf) => leafResults.get(leaf))) drawn.push(objectLabel(item));
      else undrawn.push(objectLabel(item));
    }
    const allExcluded = excluded.length === subjects.length;
    const incomplete = contextLost || programMismatch || pendingPrograms.size > 0 || undrawn.length > 0 || missingRequiredGeometry;
    let reason;
    if (invalidProgram) reason = 'invalid-program';
    else if (contextLost) reason = 'context-lost';
    else if (programMismatch) reason = 'exact-program-mismatch';
    else if (pendingPrograms.size > 0) reason = 'pending-exact-program';
    else if (missingRequiredGeometry) reason = 'null-geometry';
    else if (undrawn.length > 0) reason = override ? 'exact-normal-draw-missing' : 'exact-color-draw-missing';
    else if (allExcluded) reason = geometryless.length && !drawableSubjects.length ? 'null-geometry' : 'no-selected-color-draw';
    return {
      skipped: allExcluded || incomplete,
      excluded: allExcluded && !incomplete,
      incomplete,
      contextLost,
      nativeDrawObserved: drawnLeafIds.length > 0,
      pendingPrograms: [...pendingPrograms],
      subjects: subjects.length,
      drawn: drawn.length,
      drawnSubjects: drawn,
      drawnLeafIds,
      ...(programLeaves ? { exactPrograms: { target: exactTarget, scene: lightingScene, leaves: programLeaves },
        reusedExactPrograms: !!requiredPrograms && !incomplete && !allExcluded } : {}),
      excludedSubjects: excluded,
      undrawnSubjects: undrawn,
      skippedSubjects: geometryless.length,
      skippedNullGeometry: geometryless.map(({ node, ...row }) => row),
      reason,
    };
  } finally {
    releaseUploadLeases();
    for (const node of cullable) node.frustumCulled = true;
    // Last-in-first-out: a list holding both an ancestor and its descendant parks them in
    // order, so unwinding in reverse keeps each reparent consistent with the one before it.
    for (let i = parked.length - 1; i >= 0; i--) {
      const { item, parent, index } = parked[i];
      // Retirement during the draw invalidates this saved home. The canonical batch owner has
      // already restored the authored sources and removed the disposed mesh from its parent.
      if (isRetiredRigidOpaqueBatch(item)) continue;
      if (parent && typeof parent.add === 'function') {
        parent.add(item);
        if (index >= 0 && index < parent.children.length - 1) {
          const currentIndex = parent.children.indexOf(item);
          if (currentIndex >= 0) {
            parent.children.splice(currentIndex, 1);
            parent.children.splice(index, 0, item);
          }
        }
      } else if (typeof lightingScene.remove === 'function') {
        lightingScene.remove(item);
      }
    }
    // Splice restore runs after the parked restore (a parked subject could itself be a
    // spliced child — the park returns it to the recorded host first). Deepest-first,
    // the inverse of the shallow-first seating above, and only for children still under
    // the recorded host: a child re-parented by something else during the draw keeps
    // its new parent instead of being forced back.
    for (let i = childSplices.length - 1; i >= 0; i--) {
      const { node, host, children } = childSplices[i];
      if (!host || !Array.isArray(host.children) || !Array.isArray(node.children)) continue;
      for (const child of children) {
        if (child.parent !== host) continue;
        const at = host.children.indexOf(child);
        if (at >= 0) {
          host.children.splice(at, 1);
          host._noteLightingOrLodChild?.(child, -1);
        }
        child.parent = node;
      }
      for (const child of children) {
        if (child.parent === node && !node.children.includes(child)) {
          node.children.push(child);
          node._noteLightingOrLodChild?.(child, 1);
        }
      }
    }
    for (const [node, wasVisible] of hiddenForTouch) {
      try { node.visible = wasVisible; } catch (_) { /* teardown race: node already disposed */ }
    }
    if (previousWarmupScissor) {
      warmupScissor.copy(previousWarmupScissor);
      exactTarget.scissorTest = previousWarmupScissorTest;
    }
    renderer.autoClear = previousAutoClear;
    if (typeof renderer.setRenderTarget === 'function') {
      renderer.setRenderTarget(previousTarget || null, previousCubeFace, previousMipmapLevel);
    }
  }
}

const PACE_BUDGET_MS = 24;
const PACE_MAX_UNITS = 8;

function exactTouchFailed(receipt) {
  return receipt?.contextLost === true || receipt?.incomplete === true
    || (receipt?.skipped === true && receipt.excluded !== true);
}

// Retry only the wrappers actually selected by Three at the exact-target draw. Waiting is
// outside the serial GPU reservation, so the owner never queues behind its own admission.
export async function retryPendingExactTouch(touch, { renderer, isActive, timeoutMs = 20000 } = {}) {
  const now = () => globalThis.performance?.now?.() ?? Date.now();
  const deadline = now() + Math.max(0, timeoutMs);
  const canvas = renderer?.domElement;
  let lost = false;
  const onLost = () => { lost = true; };
  canvas?.addEventListener?.('webglcontextlost', onLost);
  try {
    let attempted = false;
    for (;;) {
      if (lost || renderer?.getContext?.()?.isContextLost?.()) return { skipped: true, contextLost: true, reason: 'context-lost' };
      if (isActive && !isActive()) return { skipped: true, cancelled: true, reason: 'owner-inactive' };
      if (attempted && now() >= deadline) return { skipped: true, incomplete: true, readinessTimedOut: true, reason: 'pending-exact-program' };
      attempted = true;
      const receipt = await touch();
      if (lost || renderer?.getContext?.()?.isContextLost?.()) return { skipped: true, contextLost: true, reason: 'context-lost' };
      if (receipt?.reason !== 'pending-exact-program') return receipt;
      const pending = receipt.pendingPrograms || [];
      for (;;) {
        if (lost || renderer?.getContext?.()?.isContextLost?.()) return { skipped: true, contextLost: true, reason: 'context-lost' };
        if (isActive && !isActive()) return { skipped: true, cancelled: true, reason: 'owner-inactive' };
        let allReady = pending.length > 0;
        for (const program of pending) {
          if (!program || (Object.hasOwn(program, 'program') && !program.program)
              || (typeof renderer?.__sfExactProgramInvalid === 'function' && renderer.__sfExactProgramInvalid(program))
              || typeof program.isReady !== 'function') return { skipped: true, contextLost: true, reason: 'invalid-program' };
          let ready;
          try { ready = program.isReady(); } catch (_) { ready = null; }
          if (ready == null) return { skipped: true, contextLost: true, reason: 'invalid-program' };
          if (ready !== true) allReady = false;
        }
        if (allReady) break;
        if (now() >= deadline) return { skipped: true, incomplete: true, readinessTimedOut: true, reason: 'pending-exact-program' };
        await new Promise(resolve => setTimeout(resolve, 10));
      }
    }
  } finally { canvas?.removeEventListener?.('webglcontextlost', onLost); }
}

const COVERED_PROGRAM_ISSUE = Object.freeze({
  status: 'fulfilled',
  value: Object.freeze({ skipped: true, reason: 'program-signature-covered' }),
});

export async function admitOpeningUnitsAcrossSlices(options = {}) {
  const units = options.units || uniqueAdmissionUnits(options.subjects || []);
  const compileOne = typeof options.compileOne === 'function' ? options.compileOne : null;
  const touchOne = typeof options.touchOne === 'function' ? options.touchOne : null;
  const yieldToMain = typeof options.yieldToMain === 'function' ? options.yieldToMain : null;
  // Required opening drains opt into a fail-closed result. The ordinary late-repair callers keep
  // their historical best-effort behavior; only the caller that owns a required opening seal sets
  // this flag. `isActive` is passed to the shared renderer admission queue so a superseded owner
  // cannot submit a late compile or touch after its handoff.
  const strict = options.strict === true;
  const isActive = typeof options.isActive === 'function' ? options.isActive : null;
  const now = typeof options.now === 'function'
    ? options.now
    : () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now() : Date.now());
  const started = now();
  const deadlineMs = Number.isFinite(options.deadlineMs) ? options.deadlineMs : 0;
  const overBudget = () => deadlineMs > 0 && (now() - started) > deadlineMs;
  const seen = new Set();
  const ordered = [];
  for (const subject of [...(units.programSubjects || []), ...(units.geometrySubjects || [])]) {
    if (!subject || seen.has(subject)) continue;
    seen.add(subject);
    ordered.push(subject);
  }
  // An empty unit set has nothing to compile or touch — skip the batch-open/drain/
  // allSettled/close ceremony entirely rather than paying it per call.
  if (ordered.length === 0) {
    return {
      skipped: true,
      subjects: 0,
      materials: Number(units.materialCount) || 0,
      geometries: Number(units.geometryCount) || 0,
      results: [],
    };
  }
  // Counted sub-work for the loading shell: each unit's compile resolution and each first-draw
  // touch is one counted item, so the bar and its detail line keep moving through the issue,
  // link-drain and touch legs instead of parking at a stage ceiling for the whole admission.
  // Presentation-only — failures and truncation simply leave the counter short.
  const workOwner = options.renderer || null;
  const programWork = workOwner ? beginBootWork(workOwner, 'programs', ordered.length) : null;
  const firstDrawWork = workOwner ? beginBootWork(workOwner, 'first-draws', ordered.length) : null;
  let programsDone = 0;
  let firstDrawsDone = 0;
  const countCompiled = (promise) => (programWork
    ? Promise.resolve(promise).then((value) => {
      programsDone += 1;
      programWork.update(programsDone);
      return value;
    })
    : promise);
  const countTouched = (count) => {
    firstDrawsDone = Math.max(firstDrawsDone, count);
    firstDrawWork?.update(firstDrawsDone);
  };
  // Without a readiness batch this stays exactly as it was: compile a unit, touch it, yield, next.
  // With one, the shape changes to issue-all / drain-once / touch-all. That matters because
  // `renderer.compile()` under KHR_parallel_shader_compile costs microseconds and only STARTS the
  // driver link — so admitting units one at a time serializes waits the driver would gladly
  // overlap. Touches must still follow the drain: a draw against an unlinked program pays the same
  // stall this is removing. Same units, same programs, same picture; only the waiting is pooled.
  const beginBatch = typeof options.beginReadinessBatch === 'function'
    ? options.beginReadinessBatch
    : null;
  if (!beginBatch) {
    // Compile+touch interleave per unit, so the detach census runs before the first draw.
    await reattachDetachedAdmissionResources(ordered, options.renderer, yieldToMain, isActive);
    const results = await compileSubjectsAcrossPresents(
      ordered,
      async (subject) => {
        const compiled = await countCompiled(compileOne ? compileOne(subject) : null);
        if (compiled?.contextLost || compiled?.readinessTimedOut || compiled?.incomplete) {
          if (strict) {
            const error = new Error('opening GPU admission incomplete: readiness did not settle');
            if (compiled.readinessTimedOut && !compiled.contextLost) error.code = 'SF_PIPELINE_READINESS_TIMEOUT';
            throw error;
          }
          return { compiled, touched: null };
        }
        const touched = touchOne ? await retryPendingExactTouch(() => touchOne(subject), {
          renderer: options.renderer, isActive,
          timeoutMs: deadlineMs > 0 ? Math.max(0, deadlineMs - (now() - started)) : 20000,
        }) : null;
        if (strict && exactTouchFailed(touched)) {
          const error = new Error(`opening GPU admission touch skipped: ${touched.reason || 'unknown reason'}`);
          if (touched.readinessTimedOut && !touched.contextLost && !touched.cancelled) error.code = 'SF_PIPELINE_READINESS_TIMEOUT';
          throw error;
        }
        if (touchOne) countTouched(firstDrawsDone + 1);
        return { compiled, touched };
      },
      yieldToMain,
      { budgetMs: 0 },
    );
    return {
      skipped: ordered.length === 0,
      incomplete: results.some(({ compiled, touched }) => compiled?.contextLost || compiled?.readinessTimedOut
        || compiled?.incomplete || exactTouchFailed(touched)),
      subjects: ordered.length,
      materials: Number(units.materialCount) || (units.programSubjects || []).length,
      geometries: Number(units.geometryCount) || (units.geometrySubjects || []).length,
      results,
    };
  }

  const batch = beginBatch();
  // Serial-route queue pacing (see gpuQueuePace.js). On a driver with
  // KHR_parallel_shader_compile this is null and the loop is unchanged; without it, nothing
  // else drains the command buffer until the next forced finish, so the whole cohort's GL cost
  // would serialize inside one compositor readback and starve the page's task queue for tens of
  // seconds (headless SwiftShader, CI run 36486329212). Pacing after each unit keeps the
  // backlog ~one unit deep — the same work happens, spread over task-queue slots.
  const paceQueue = batch && typeof batch.paceQueue === 'function' ? batch.paceQueue : null;
  // Pacing after a direct GL call does not exclude another producer that submitted during the
  // pacer's yield. PR383 exposes the same-renderer reservation on the readiness batch; use it
  // before invoking compile/touch. The paceQueue.submit fallback keeps this function compatible
  // with older batches while their owner is still rolling out the batch.submit surface.
  const batchSubmit = batch && typeof batch.submit === 'function'
    ? batch.submit.bind(batch)
    : null;
  const paceSubmit = !batchSubmit && paceQueue && typeof paceQueue.submit === 'function'
    ? paceQueue.submit
    : null;
  const submitSerial = batchSubmit || paceSubmit;
  // Only the known serial pacer's reservation guarantees a yielded task and GL drain.
  // A custom batch.submit may not pace at all, so keep its caller-owned yield.
  const touchAlreadyPaced = Boolean(paceSubmit
    || (batchSubmit && paceQueue && batch.submit === paceQueue.submit));
  const submitAdmission = {
    ...(isActive ? { isActive } : {}),
    ...(options.urgent === true ? { urgent: true } : {}),
  };
  // A serial reservation must not wait on this batch's own KHR readiness drain. Callers pass the
  // second argument through to compilePipelinesContextSafe/_compilePostRoute; closures that do
  // not consume it remain API-compatible and retain their prior behavior on the KHR path.
  const compileOptions = submitSerial || isActive
    ? {
      ...(submitSerial ? { skipSharedBatch: true } : {}),
      ...(isActive ? { isActive } : {}),
    }
    : undefined;
  let paceDebtMs = 0;
  let paceDebtUnits = 0;
  const issueSettled = [];
  const pendingIssues = [];
  let issuesDone = null;
  let drained = null;
  // Where the step's wall time went. A cook that reads "110 s" in the ledger is unreadable
  // without knowing whether it was issuing, waiting on the driver, or touching.
  let issueMs = 0;
  let drainMs = 0;
  let touchMs = 0;
  // `issueKeyFor` is a producer-side program signature (material manifest + object/geometry
  // features). Units dedupe by material OBJECT, so thousands of palette-cloned subjects share
  // one signature: only the first needs its compile issued — the linked program is keyed by
  // signature, not material identity. A covered subject still owes its touch (its own geometry
  // buffers and material uniforms upload on that draw), and a signature miss degrades to the
  // same blocking link an unissued subject already pays inside a batched touch — never worse.
  const issueKeyFor = typeof options.issueKeyFor === 'function' ? options.issueKeyFor : null;
  const seenIssueKeys = issueKeyFor ? new Set() : null;
  let issueDedupeSkips = 0;
  let reportedIssueDedupeSkips = 0;
  const reportCoveredPrograms = () => {
    if (!programWork || reportedIssueDedupeSkips === issueDedupeSkips) return;
    const covered = issueDedupeSkips - reportedIssueDedupeSkips;
    reportedIssueDedupeSkips = issueDedupeSkips;
    queueMicrotask(() => {
      programsDone += covered;
      programWork.update(programsDone);
    });
  };
  try {
    // Start every compile without awaiting link completion. Compiles that join this batch
    // settle only after drain(), so waiting for their promises here would deadlock.
    const issueStarted = now();
    for (let index = 0; index < ordered.length; index++) {
      if (overBudget()) break;
      const subject = ordered[index];
      let issueKey = null;
      if (issueKeyFor) {
        try { issueKey = issueKeyFor(subject); } catch (_) { issueKey = null; }
      }
      if (issueKey && seenIssueKeys.has(issueKey)) {
        // Keep the touch index without scheduling a promise for a covered compile.
        issueSettled.push(COVERED_PROGRAM_ISSUE);
        issueDedupeSkips += 1;
        continue;
      }
      reportCoveredPrograms();
      if (issueKey) seenIssueKeys.add(issueKey);
      const unitStarted = now();
      const submit = () => (compileOne ? compileOne(subject, compileOptions) : null);
      const issuedCompile = countCompiled(submitSerial ? submitSerial(submit, submitAdmission) : submit());
      // Keep receipts index-aligned across yields. Observe rejections immediately and keep
      // them for strict settlement without building promises for the covered indices.
      const issueIndex = issueSettled.length;
      issueSettled.push(null);
      pendingIssues.push(Promise.resolve(issuedCompile).then(
        value => { issueSettled[issueIndex] = { status: 'fulfilled', value }; },
        reason => { issueSettled[issueIndex] = { status: 'rejected', reason }; },
      ));
      paceDebtMs += now() - unitStarted;
      paceDebtUnits += 1;
      // Pace before the scheduled yield: the pacer drains everything queued so far behind a
      // task-queue slot, so the drain stays bounded instead of piling up the whole cohort.
      // Each pace waits a presented frame (~60-100 ms on SwiftShader while the shell paints), so
      // pacing every unit made the opening drain frame-bound (≈12 s for ~10% link time). Pace
      // once a few units or a frame's worth of issue time has queued; the backlog stays a handful
      // of units deep, never the cohort.
      // The shared submit reservation already drains its callback; only older batches use this pacer.
      if (!submitSerial && paceQueue && (paceDebtMs >= PACE_BUDGET_MS || paceDebtUnits >= PACE_MAX_UNITS
        || index === ordered.length - 1)) {
        await paceQueue();
        paceDebtMs = 0;
        paceDebtUnits = 0;
      }
      if (yieldToMain && index < ordered.length - 1) await yieldToMain();
    }
    reportCoveredPrograms();
    // The last leaf has no inter-unit yield. Let an already-complete environment stamp's
    // continuation issue its link before the batch closes to joiners.
    if (!submitSerial) await Promise.resolve();
    issueMs = now() - issueStarted;
    const drainStarted = now();
    drained = await batch.drain(
      deadlineMs > 0 ? { timeoutMs: Math.max(0, deadlineMs - (now() - started)) } : undefined,
    );
    // One rejected compile must not discard the cohort's touches — every issued unit that skips
    // its draw still links inside the first presented scene pass. Settle each and keep going.
    issuesDone = Promise.all(pendingIssues);
    await issuesDone;
    if (strict) {
      if (issueSettled.length < ordered.length) {
        throw new Error(`opening GPU admission incomplete: issued ${issueSettled.length}/${ordered.length}`);
      }
      if (!drained || drained.contextLost === true || drained.incomplete === true
        || Number(drained.programs) > 0) {
        const remaining = Number(drained?.programs) || 0;
        const reason = drained?.reason || (drained?.contextLost ? 'context-lost'
          : remaining > 0 ? 'pending-programs' : 'incomplete');
        throw new Error(`opening GPU admission incomplete: readiness drain did not settle (${reason}, ${remaining} pending, ${issueSettled.length} issued)`);
      }
      const rejected = issueSettled.find((entry) => entry && entry.status === 'rejected');
      if (rejected) throw rejected.reason || new Error('opening GPU admission compile rejected');
      const failed = issueSettled.find((entry) => {
        if (!entry || entry.status !== 'fulfilled' || !entry.value) return false;
        if (entry.value.contextLost === true || entry.value.readinessTimedOut === true) return true;
        return entry.value.skipped === true && entry.value.reason !== 'program-signature-covered';
      });
      if (failed) {
        throw new Error(`opening GPU admission skipped: ${failed.value.reason || 'unknown reason'}`);
      }
    }
    drainMs = now() - drainStarted;
  } finally {
    batch.close();
    // Settling only RESOLVES each suspended compile; the `finally` that restores its captured
    // render target runs a microtask later, and those captures nest into one another. Wait for
    // every one of them to unwind, then put the renderer back where the batch found it.
    await (issuesDone || Promise.all(pendingIssues));
    if (typeof batch.restoreEntryTarget === 'function') batch.restoreEntryTarget();
  }
  // A timed-out batch releases its local waiters, not the driver's pending programs. Do not
  // force a draw against them; a later admission can recompile and wait for the same wrappers.
  const incomplete = !drained || drained.contextLost === true || drained.incomplete === true
    || Number(drained.programs) > 0
    || issueSettled.some((entry) => entry.status === 'fulfilled'
      && (entry.value?.contextLost === true || entry.value?.readinessTimedOut === true));
  if (incomplete) {
    return {
      batched: true, incomplete: true, contextLost: drained?.contextLost === true,
      skipped: false, subjects: ordered.length, issued: issueSettled.length, issueDedupeSkips,
      touched: 0, materials: Number(units.materialCount) || (units.programSubjects || []).length,
      geometries: Number(units.geometryCount) || (units.geometrySubjects || []).length,
      timing: { issueMs: Math.round(issueMs), drainMs: Math.round(drainMs), reattachMs: 0, touchMs: 0 },
      results: [],
    };
  }
  // Touches run next: restore any cpu-detached payloads a forced upload would read empty before
  // the first draw binds them. Issue order above stays exactly as it was.
  const reattachStarted = now();
  await reattachDetachedAdmissionResources(ordered, options.renderer, yieldToMain, isActive);
  const results = [];
  paceDebtMs = 0;
  paceDebtUnits = 0;
  const touchStarted = now();
  // Optional grouped touch: `touchMany(subjects)` draws a whole group in one render. Same subjects
  // in the same order, each drawn exactly as touchOne would draw it; what is shared is the
  // whole-scene hide/restore walk and the render call, which were most of a touch's cost.
  const touchMany = typeof options.touchMany === 'function' ? options.touchMany : null;
  const touchBatchSize = Math.max(1, Math.floor(Number(options.touchBatchSize) || 1));
  const touchFailures = [];
  const reportTouchResult = (touched, label) => {
    if (strict && exactTouchFailed(touched)) {
      const error = new Error(
        `opening GPU admission ${label} skipped: ${touched.reason || 'unknown reason'}`,
      );
      if (touched.readinessTimedOut && !touched.contextLost && !touched.cancelled) error.code = 'SF_PIPELINE_READINESS_TIMEOUT';
      touchFailures.push(error);
    }
  };
  // The deadline gates ISSUE, not touch: a compiled-but-never-drawn unit still pays its final
  // link/bufferData inside the first presented scene pass, which is the brick this admission
  // exists to remove. Every issued subject is drawn even over budget; subjects that were never
  // issued stay budget-gated, since their touch would pay a full blocking link under the shell.
  if (touchMany && touchBatchSize > 1) {
    for (let index = 0; index < ordered.length; index += touchBatchSize) {
      if (overBudget() && index >= issueSettled.length) break;
      // A batch must not straddle the issued boundary: an unissued subject pays a full
      // blocking link under the shell, which is exactly what the deadline exists to avoid.
      const group = ordered.slice(index, Math.min(index + touchBatchSize, issueSettled.length));
      if (!group.length) break;
      // A throwing touch reports per-row and keeps the rest of the cohort drawing — every
      // skipped issued subject would otherwise link inside the first presented scene pass.
      let touched = null;
      let touchError = null;
      try {
        const touch = () => touchMany(group);
        touched = await retryPendingExactTouch(() => submitSerial
          ? submitSerial(touch, submitAdmission) : touch(), {
          renderer: options.renderer, isActive,
          timeoutMs: deadlineMs > 0 ? Math.max(0, deadlineMs - (now() - started)) : 20000,
        });
        reportTouchResult(touched, `touch group ${index}`);
      } catch (error) {
        touchError = error;
        if (strict) touchFailures.push(error);
      }
      for (let offset = 0; offset < group.length; offset++) {
        results.push({ compiled: issueSettled[index + offset]?.value ?? null, touched, touchError });
      }
      countTouched(results.length);
      if (!submitSerial && paceQueue) await paceQueue();
      if (!touchAlreadyPaced && yieldToMain && index + touchBatchSize < ordered.length) await yieldToMain();
    }
  } else {
    for (let index = 0; index < ordered.length; index++) {
      if (overBudget() && index >= issueSettled.length) break;
      let touched = null;
      let touchError = null;
      const touchUnitStarted = now();
      try {
        const touch = () => (touchOne ? touchOne(ordered[index]) : null);
        touched = await retryPendingExactTouch(() => submitSerial
          ? submitSerial(touch, submitAdmission) : touch(), {
          renderer: options.renderer, isActive,
          timeoutMs: deadlineMs > 0 ? Math.max(0, deadlineMs - (now() - started)) : 20000,
        });
        reportTouchResult(touched, `touch ${index}`);
      } catch (error) {
        touchError = error;
        if (strict) touchFailures.push(error);
      }
      results.push({
        compiled: issueSettled[index]?.value ?? null,
        touched,
        touchError,
      });
      countTouched(results.length);
      paceDebtMs += now() - touchUnitStarted;
      paceDebtUnits += 1;
      // Same bounded-backlog pacing as the issue loop (see PACE_BUDGET_MS).
      if (!submitSerial && paceQueue && (paceDebtMs >= PACE_BUDGET_MS || paceDebtUnits >= PACE_MAX_UNITS
        || index === ordered.length - 1)) {
        await paceQueue();
        paceDebtMs = 0;
        paceDebtUnits = 0;
      }
      if (!touchAlreadyPaced && yieldToMain && index < ordered.length - 1) await yieldToMain();
    }
  }
  touchMs = now() - touchStarted;
  if (strict && touchFailures.length > 0) throw touchFailures[0];
  return {
    batched: true,
    incomplete: issueSettled.length < ordered.length || results.length < issueSettled.length
      || issueSettled.some((entry) => entry.status === 'rejected')
      || results.some((result) => result.touchError || exactTouchFailed(result.touched)),
    contextLost: drained ? drained.contextLost === true : false,
    skipped: ordered.length === 0,
    subjects: ordered.length,
    issued: issueSettled.length,
    issueDedupeSkips,
    touched: results.length,
    materials: Number(units.materialCount) || (units.programSubjects || []).length,
    geometries: Number(units.geometryCount) || (units.geometrySubjects || []).length,
    timing: {
      issueMs: Math.round(issueMs),
      drainMs: Math.round(drainMs),
      reattachMs: Math.round(touchStarted - reattachStarted),
      touchMs: Math.round(touchMs),
    },
    results,
  };
}
