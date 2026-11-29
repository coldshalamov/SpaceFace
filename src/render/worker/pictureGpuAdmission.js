import * as THREE from 'three';
import { postTaskAtBackgroundPriorityBounded, revealSubjectWithAncestors } from '../compilePresentSlice.js';
import { makeGpuQueuePacer } from '../gpuQueuePace.js';
import { retryPendingExactTouch, touchSubjectOnExactTarget } from '../openingGpuAdmission.js';
import { instanceResidencyReason } from '../residencyManager.js';
import { prepareExactShaderProgram } from '../shaderLinkReporter.js';
import {
  collectPotentialShadowCastSubjects, compileShadowDepthPipelinesSteps, disposeAdmissionShadowResources,
  lightCensusSignature, UNSTAGED_COLLECT_OVER_COVER,
} from '../shadowDepthAdmission.js';
import {
  collectStartupTextures, hasUnresidentGeometry, prepareStartupGpuResidency, textureGpuResident, yieldToBrowser,
} from '../startupGpuResidency.js';

const RIGID_PREPARATION_TIMEOUT_MS = 20_000;
const SHADOW_STAGE_DRAWABLE_LIMIT = 96;
const SHADOW_STAGE_SLICE = 8;
const NORMAL_STAGE_SLICE = 8;

function normalSpecimens(root, camera, normalMaterial) {
  const seen = new Set();
  const entries = [];
  const stack = [root];
  let remaining = 768;
  while (stack.length > 0) {
    if (--remaining < 0) return null;
    const source = stack.pop();
    for (const child of source.children) stack.push(child);
    if (!source.isMesh || !source.layers.test(camera.layers) || !source.material) continue;
    const { geometry, material, instanceColor, isInstancedMesh } = source;
    if (!geometry?.getAttribute('position') || source.isBatchedMesh || source.isSkinnedMesh || source.morphTexture
        || Object.values(geometry.morphAttributes).some(attributes => attributes.length > 0)) return null;
    const override = item => item?.allowOverride === true ? normalMaterial : item;
    const materials = Array.isArray(material)
      ? [...new Set(geometry.groups.map(group => material[group.materialIndex]))].filter(item => item?.visible).map(override)
      : material.visible ? [override(material)] : [];
    for (const selected of new Set(materials)) {
      const key = `${geometry.uuid}:${selected.uuid}:${!!isInstancedMesh}:${!!instanceColor}`;
      if (seen.has(key)) continue;
      if (entries.length >= 96) return null;
      seen.add(key);
      entries.push({ source, geometry, original: material, selected, instanceColor });
    }
  }
  return entries;
}

function detachedShadowSpecimens(root, camera) {
  const sources = collectPotentialShadowCastSubjects(root, { remaining: 768 });
  if (sources === UNSTAGED_COLLECT_OVER_COVER || sources.length > SHADOW_STAGE_DRAWABLE_LIMIT) return null;
  const specimens = [];
  const seen = new Set();
  for (const source of sources) {
    if (!source.layers.test(camera.layers)) continue;
    const { geometry, material, customDepthMaterial, isInstancedMesh, instanceColor } = source;
    if (!geometry?.getAttribute('position') || !material || source.isSkinnedMesh || source.isBatchedMesh
        || source.morphTexture || Object.values(geometry.morphAttributes).some(attributes => attributes.length > 0)) {
      for (const specimen of specimens) specimen.dispose?.();
      return null;
    }
    const materialKey = (Array.isArray(material) ? material : [material]).map(entry => entry?.uuid).join('/');
    const key = `${geometry.uuid}:${materialKey}:${customDepthMaterial?.uuid}:${source.layers.mask}:${!!isInstancedMesh}:${!!instanceColor}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // Native WebGLShadowMap chooses its own depth material. A detached one-slot
    // representative supplies the same geometry, material and instancing axes,
    // without lending a live pool slot or moving a residency-owning boundary.
    const specimen = isInstancedMesh ? new THREE.InstancedMesh(geometry, material, 1) : new THREE.Mesh(geometry, material);
    if (isInstancedMesh && instanceColor) specimen.setColorAt(0, new THREE.Color(1, 1, 1));
    specimen.customDepthMaterial = customDepthMaterial;
    specimen.layers.mask = source.layers.mask;
    specimen.name = source.name;
    specimen.castShadow = true;
    specimen.frustumCulled = false;
    specimens.push(specimen);
  }
  return specimens;
}

function captureTarget(target) {
  if (!target?.texture) return () => false;
  const { texture, depthTexture, width, height } = target;
  const signature = colorTargetSignature(target);
  return current => current === target && current.texture === texture && current.depthTexture === depthTexture
    && current.width === width && current.height === height && matchesColorTarget(current, signature);
}

function colorTargetSignature(target) {
  if (!target?.texture) return null;
  const { texture, depthTexture } = target;
  // The graph replaces the backing allocations on resize. Match their
  // framebuffer and shader-facing formats independently of their dimensions.
  return [
    target.isWebGLRenderTarget, target.isWebGLCubeRenderTarget, target.isWebGL3DRenderTarget,
    target.isWebGLArrayRenderTarget, target.textures?.length, target.samples,
    target.depthBuffer, target.stencilBuffer, target.resolveDepthBuffer, target.resolveStencilBuffer,
    texture.format, texture.internalFormat, texture.type, texture.colorSpace,
    depthTexture != null, depthTexture?.format, depthTexture?.internalFormat, depthTexture?.type,
  ];
}

function matchesColorTarget(target, expected) {
  const actual = colorTargetSignature(target);
  return expected != null && actual != null && expected.every((value, i) => actual[i] === value);
}

/** Authored boundary ports for one worker renderer and its actual color target. */
export function createPictureGpuAdmission({ renderer, scene, camera, graph, signal, onRejected, traceTimeline, shadowLight,
  prepareNormals = false }) {
  const gl = renderer.getContext();
  const properties = renderer.properties;
  const resident = new WeakSet();
  const compiled = new WeakMap();
  function record(name, start, root) {
    if (start === null) return;
    performance.measure(name, { start, end: performance.now(), ...(root ? { detail: { root: root.name } } : {}) });
    performance.clearMeasures(name);
  }
  const paceQueue = makeGpuQueuePacer(renderer, { scheduleTask: postTaskAtBackgroundPriorityBounded });
  const current = () => !signal.aborted && renderer.getContext() === gl
    && renderer.properties === properties && !gl.isContextLost() && graph.sceneTarget != null;
  const guard = extra => () => current() && extra?.() !== false;
  const inactive = () => ({ skipped: true, reason: 'picture-owner-inactive' });
  if (shadowLight) signal.addEventListener('abort', () => {
    const target = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace?.();
    const level = renderer.getActiveMipmapLevel?.();
    try { disposeAdmissionShadowResources(renderer, { disposeGpu: !gl.isContextLost() }); }
    finally { if (!gl.isContextLost()) renderer.setRenderTarget(target, face, level); }
  }, { once: true });

  async function compileObjectPipelines(root, options = {}) {
    try {
      const color = await compileSubject(root, options);
      if (color.skipped) return color;
      if (shadowLight) {
        const shadowDepth = await prepareShadowDepth(root, options);
        if (shadowDepth.skipped && shadowDepth.reason !== 'directional shadows inactive' && current()) {
          onRejected?.({ root: root.name, reason: `Picture actor shadow preparation incomplete (${shadowDepth.reason})` });
        }
        color.shadowDepth = shadowDepth;
      }
      if (prepareNormals && graph.options?.ao && graph.normalTarget) {
        const normals = await prepareNormalPipelines(root, options);
        if (normals.skipped && current() && options.isActive?.() !== false) {
          onRejected?.({ root: root.name, reason: `Picture actor normal preparation incomplete (${normals.reason})` });
        }
        color.normals = normals;
      }
      return color;
    }
    catch (error) {
      if (!signal.aborted && error?.name !== 'AbortError') onRejected?.({ root: root.name, reason: error?.message });
      throw error;
    }
  }

  async function prepareNormalPipelines(root, options) {
    if (typeof renderer.renderAndCaptureList !== 'function' || typeof renderer.renderCapturedList !== 'function'
        || !graph.normalMaterial?.isMeshNormalMaterial) {
      return { skipped: true, reason: 'captured graph normal pass unavailable' };
    }
    const { normalTarget, normalMaterial } = graph;
    const targetMatches = captureTarget(normalTarget);
    const boltPool = root.userData.spacefaceWeaponBoltPool === true;
    const { fog, environment, environmentIntensity } = scene;
    const lighting = boltPool ? scene : new THREE.Scene();
    if (!boltPool) Object.assign(lighting, { fog, environment, environmentIntensity });
    const boltLightSignature = boltPool ? lightCensusSignature(scene) : null;
    const cameraLayers = camera.layers.mask;
    const deadline = performance.now() + RIGID_PREPARATION_TIMEOUT_MS;
    const isActive = guard(() => options.isActive?.() !== false && performance.now() < deadline
      && graph.options?.ao && graph.normalMaterial === normalMaterial && targetMatches(graph.normalTarget)
      && camera.layers.mask === cameraLayers && fog === scene.fog && environment === scene.environment
      && (!boltPool || boltLightSignature === lightCensusSignature(scene)));
    if (!isActive()) return inactive();
    const entries = normalSpecimens(root, camera, normalMaterial);
    if (!entries) return { skipped: true, reason: 'unsupported or over-budget captured normal subjects' };
    const started = traceTimeline ? performance.now() : null;
    const prepared = new Set();
    try {
      for (let index = 0; index < entries.length; index += NORMAL_STAGE_SLICE) {
        const slice = entries.slice(index, index + NORMAL_STAGE_SLICE);
        const compile = () => {
          if (!isActive()) return null;
          const target = renderer.getRenderTarget();
          const face = renderer.getActiveCubeFace?.();
          const level = renderer.getActiveMipmapLevel?.();
          const programs = new Set();
          const { shadowMap } = renderer;
          const shadowEnabled = shadowMap?.enabled;
          try {
            renderer.setRenderTarget(normalTarget);
            // Native captured replay keeps the color pass's cached light counts
            // but clears its shadow list. Match that key without drawing either pass.
            if (boltPool && shadowMap) shadowMap.enabled = false;
            for (const { source, geometry, original, selected, instanceColor } of slice) {
              if (source.material !== original || source.geometry !== geometry || source.instanceColor !== instanceColor) return null;
              const specimen = source.isInstancedMesh ? new THREE.InstancedMesh(geometry, selected, 1) : new THREE.Mesh(geometry, selected);
              specimen.receiveShadow = source.receiveShadow;
              specimen.layers.mask = source.layers.mask;
              if (instanceColor) specimen.setColorAt(0, new THREE.Color(1, 1, 1));
              const side = selected.side;
              try {
                if (!renderer.compile(specimen, camera, lighting).has(selected)) return null;
                const { currentProgram, programs: variants } = properties.get(selected);
                if (!currentProgram?.program) return null;
                programs.add(currentProgram);
                if (selected.transparent && side === THREE.DoubleSide && !selected.forceSinglePass) {
                  for (const variant of variants?.values() ?? []) programs.add(variant);
                }
              } finally {
                if (selected.side !== side) selected.side = side;
                specimen.dispose?.();
              }
            }
            return programs;
          } finally {
            if (boltPool && shadowMap) shadowMap.enabled = shadowEnabled;
            renderer.setRenderTarget(target, face, level);
          }
        };
        const programs = await (paceQueue ? paceQueue.submit(compile, { isActive }) : compile());
        if (!isActive()) return inactive();
        if (!programs) return { skipped: true, reason: 'missing exact normal program binding' };
        for (const program of programs) {
          if (prepared.has(program)) continue;
          await prepareExactShaderProgram(renderer, program, { isActive, timeoutMs: Math.max(1, deadline - performance.now()) });
          prepared.add(program);
        }
        if (index + NORMAL_STAGE_SLICE < entries.length) await yieldToBrowser();
      }
      if (!isActive()) return inactive();
      if (boltPool && traceTimeline) {
        const userData = renderer.userData ??= {};
        userData.spacefaceTracedBoltNormalKeys = [...prepared].slice(0, 8)
          .map(({ id, cacheKey }) => ({ id, cacheKey }));
      }
      return { skipped: false, subjects: entries.length, programs: prepared.size };
    } catch (error) {
      if (error?.name === 'AbortError' || !isActive()) return inactive();
      return { skipped: true, reason: String(error?.message || error) };
    } finally { record('sf.picture.admission.normal', started, root); }
  }

  async function prepareShadowDepth(root, options = {}) {
    if (!shadowLight?.isDirectionalLight || shadowLight.castShadow !== true
        || renderer.shadowMap?.enabled !== true || renderer.shadowMap.type !== THREE.PCFShadowMap) {
      return { skipped: true, reason: 'directional shadows inactive' };
    }
    const deadline = performance.now() + RIGID_PREPARATION_TIMEOUT_MS;
    const cameraLayers = camera.layers.mask;
    const fog = scene.fog;
    const lightSig = lightCensusSignature(scene);
    const stillOwner = guard(options.isActive);
    const isActive = () => stillOwner() && performance.now() < deadline && camera.layers.mask === cameraLayers
      && scene.fog === fog && renderer.shadowMap.enabled && renderer.shadowMap.type === THREE.PCFShadowMap
      && shadowLight.castShadow && lightCensusSignature(scene) === lightSig;
    if (!isActive()) return inactive();
    const lights = [];
    scene.traverseVisible(object => { if (object.isLight) lights.push(object); });
    // The existing staging key uses the standard directional-light layer.
    if (!lights.includes(shadowLight) || shadowLight.layers.mask !== 1 || !shadowLight.layers.test(camera.layers)) {
      return { skipped: true, reason: 'shadow light outside the current scene census' };
    }
    const specimens = detachedShadowSpecimens(root, camera);
    if (!specimens) return { skipped: true, reason: 'unsupported or over-budget native shadow subjects' };
    if (!specimens.length) return { skipped: false, subjects: 0 };
    // The existing compiler clones from this census. Flatten only live visible
    // lights so a light under a hidden ancestor does not enter the staged key.
    if (lights.some(light => light.children.length > 0)) {
      for (const specimen of specimens) specimen.dispose?.();
      return { skipped: true, reason: 'nested native shadow lights unsupported' };
    }
    const lightingScene = { fog, children: lights, traverse: visit => lights.forEach(visit) };
    const started = traceTimeline ? performance.now() : null;
    try {
      const keys = new Set();
      for (let index = 0; index < specimens.length; index += SHADOW_STAGE_SLICE) {
        const subjects = specimens.slice(index, index + SHADOW_STAGE_SLICE);
        const drive = () => {
          if (!isActive()) return inactive();
          const target = renderer.getRenderTarget();
          const face = renderer.getActiveCubeFace?.();
          const level = renderer.getActiveMipmapLevel?.();
          const previousEnabled = renderer.shadowMap.enabled;
          const draw = renderer.renderBufferDirect;
          const drawn = new Set();
          const programs = new Set();
          renderer.renderBufferDirect = function (...args) {
            const before = renderer.info.render.calls;
            const result = draw.apply(this, args);
            if (args[1] == null && subjects.includes(args[4]) && renderer.info.render.calls > before) {
              const program = properties.get(args[3])?.currentProgram;
              if (program?.program && program.cacheKey) { drawn.add(args[4]); programs.add(program); }
            }
            return result;
          };
          try {
            const iterator = compileShadowDepthPipelinesSteps({ renderer, light: shadowLight, camera, lightingScene,
              subjects, precollectedCasting: subjects, lightSigOverride: lightSig, THREE, syncDrive: true,
              captureObjectHome: object => object, restoreObjectHome: object => object.removeFromParent() });
            try {
              const step = iterator.next();
              if (!step.done || step.value?.skipped || step.value?.programBindingFailures?.length
                  || drawn.size !== subjects.length) return { skipped: true, reason: 'missing native shadow draw or program binding' };
              return { programs };
            } finally { iterator.return(); }
          } finally {
            renderer.renderBufferDirect = draw;
            renderer.shadowMap.enabled = previousEnabled;
            renderer.setRenderTarget(target, face, level);
          }
        };
        const receipt = await (paceQueue ? paceQueue.submit(drive, { isActive }) : drive());
        if (!isActive()) return inactive();
        if (receipt.skipped) return receipt;
        for (const program of receipt.programs) {
          await prepareExactShaderProgram(renderer, program, { isActive, timeoutMs: Math.max(1, deadline - performance.now()) });
          keys.add(program.cacheKey);
        }
        if (index + SHADOW_STAGE_SLICE < specimens.length) await yieldToBrowser();
      }
      return { skipped: false, subjects: specimens.length, programs: keys.size };
    } finally {
      for (const specimen of specimens) specimen.dispose?.();
      record('sf.picture.admission.shadow-depth', started, root);
    }
  }

  async function compileSubject(root, options) {
    const isActive = guard(options.isActive);
    let compiledTargetSignature;
    const compile = () => {
      if (!isActive()) return inactive();
      const started = traceTimeline ? performance.now() : null;
      const target = renderer.getRenderTarget();
      const face = renderer.getActiveCubeFace?.();
      const level = renderer.getActiveMipmapLevel?.();
      const restore = revealSubjectWithAncestors(root);
      const programs = new Set();
      try {
        const colorTarget = graph.sceneTarget;
        compiledTargetSignature = colorTargetSignature(colorTarget);
        renderer.setRenderTarget(colorTarget);
        for (const material of renderer.compile(root, camera, scene)) {
          const { currentProgram: program, programs: variants } = properties.get(material);
          if (program) programs.add(program);
          // Three compiles both sides of transparent DoubleSide materials but leaves
          // only the front-side program current. The action pools are still pristine
          // here, so every cached variant belongs to this HDR target.
          if (options.includeMaterialVariants && variants) {
            for (const variant of variants.values()) programs.add(variant);
          }
        }
      } finally {
        restore();
        renderer.setRenderTarget(target, face, level);
        record('sf.picture.admission.compile', started, root);
      }
      return programs;
    };
    const programs = await (paceQueue ? paceQueue.submit(compile, { isActive }) : compile());
    if (!isActive()) return inactive();
    if (!(programs instanceof Set) || programs.size === 0) return { skipped: true, reason: 'no shader programs' };
    const linkStarted = traceTimeline ? performance.now() : null;
    try {
      for (const program of programs) {
        // scheduler.yield() can resume immediately and keep Chromium polling
        // one pending driver link while BeginFrame and GPU work wait to run.
        await prepareExactShaderProgram(renderer, program, {
          isActive,
        });
      }
    } finally {
      record('sf.picture.admission.link', linkStarted, root);
    }
    compiled.set(root, compiledTargetSignature);
    return { skipped: false, programs: programs.size };
  }

  async function prepareAuthoredGpuResidency(root, options = {}) {
    const isActive = guard(options.isActive);
    if (!isActive()) return inactive();
    const allowPendingInstanceUpdates = root.isInstancedMesh && root.parent == null
      && root.count === 0 && root.userData.spacefacePackageAdmissionPending === true;
    const geometryOptions = { allowPendingInstanceUpdates };
    if (resident.has(root) && !hasUnresidentGeometry(root, geometryOptions)
        && collectStartupTextures([root]).every(texture => textureGpuResident(texture, renderer))) {
      return { skipped: false, reused: true };
    }
    const receipt = await prepareStartupGpuResidency(renderer, [root], {
      isActive, adoptCurrentTextureUploads: true, paceQueue, includeEmpty: true,
    });
    if (!isActive()) return inactive();
    if (receipt.skipped || receipt.partial || hasUnresidentGeometry(root, geometryOptions)) {
      const reason = receipt.reason ?? receipt.geometryResidency?.reason
        ?? instanceResidencyReason(root) ?? 'unresident actor geometry';
      onRejected?.({ root: root.name, reason: `Picture actor residency failed (${reason})` });
      return { ...receipt, skipped: true, reason };
    }
    if (compiled.has(root) && !allowPendingInstanceUpdates) {
      const boundary = options.deferredFoundryColorBoundary;
      if (boundary && root.parent == null && !options.openingRequired) {
        const targetSignature = compiled.get(root);
        if (!matchesColorTarget(graph.sceneTarget, targetSignature)) return inactive();
        const epoch = boundary.userData.admissionEpoch;
        // Residency is complete. The stock publisher owns the color proof for
        // the final attached LOD on this context's current compatible HDR target.
        return {
          ...receipt,
          touchDeferredFoundryColor: async (finalOwnerActive) => {
            const isFinalOwnerActive = () => isActive() && matchesColorTarget(graph.sceneTarget, targetSignature)
              && root.parent === boundary && boundary.visible === false
              && boundary.userData.admissionEpoch === epoch && finalOwnerActive();
            const exact = await touchSubjectExactTarget(root, { isActive: isFinalOwnerActive });
            return isFinalOwnerActive() ? exact : inactive();
          },
        };
      }
      // The authored owner has removed its program-only specimens by the time it
      // invokes this port. Prove the actual geometry and color write now.
      const exact = await touchSubjectExactTarget(root, { isActive });
      if (!isActive()) return inactive();
      if (exact?.skipped || exact?.incomplete || exact?.contextLost || exact?.nativeDrawObserved !== true) {
        const reason = exact?.reason ?? 'no draw observed';
        onRejected?.({ root: root.name, reason: `Picture actor exact color admission failed (${reason})` });
        return { skipped: true, reason };
      }
      root.userData.sfAdmittedOnce = true;
    }
    resident.add(root);
    return receipt;
  }

  function touchSubjectExactTarget(root, options = {}) {
    const isActive = guard(options.isActive);
    const touch = () => {
      if (!isActive()) return inactive();
      const started = traceTimeline ? performance.now() : null;
      // The owner boundary is still hidden. Reveal just that chain, leaving the
      // authored subtree's selected LODs, material flags and draw ranges intact.
      const hidden = [];
      for (let node = root; node && node !== scene; node = node.parent) {
        if (!node.visible) { hidden.push(node); node.visible = true; }
      }
      try { return touchSubjectOnExactTarget(renderer, graph.sceneTarget, root, camera, scene); }
      finally {
        for (const node of hidden) node.visible = false;
        record('sf.picture.admission.touch', started, root);
      }
    };
    return retryPendingExactTouch(() => paceQueue ? paceQueue.submit(touch, { isActive }) : touch(), { renderer, isActive });
  }

  async function prepareRigidBatch(root, options = {}) {
    if (root?.isBatchedMesh !== true || root.parent !== scene || root.visible !== false) return false;
    const deadline = performance.now() + RIGID_PREPARATION_TIMEOUT_MS;
    const timeLeft = () => Math.max(0, deadline - performance.now());
    const { sceneTarget, normalTarget, normalMaterial } = graph;
    const ao = !!graph.options?.ao;
    const normalRequired = ao && options.colorOnly !== true;
    const sameColorTarget = captureTarget(sceneTarget);
    const sameNormalTarget = captureTarget(normalTarget);
    const { geometry, material } = root;
    const isActive = guard(() => timeLeft() > 0 && options.isActive?.() !== false
      && root.parent === scene && root.visible === false && root.geometry === geometry
      && root.material === material && sameColorTarget(graph.sceneTarget) && !!graph.options?.ao === ao
      && (!normalRequired || (sameNormalTarget(graph.normalTarget) && graph.normalMaterial === normalMaterial)));
    const submit = work => paceQueue ? paceQueue.submit(work, { isActive }) : work();

    async function preparePass(target, override) {
      const pass = override ? 'normal' : 'color';
      const program = await submit(() => {
        if (!isActive()) return null;
        options.onProgress?.(pass, 'compile');
        const started = traceTimeline ? performance.now() : null;
        const previousTarget = renderer.getRenderTarget();
        const previousFace = renderer.getActiveCubeFace?.();
        const previousLevel = renderer.getActiveMipmapLevel?.();
        try {
          renderer.setRenderTarget(target);
          // compile() enumerates object.material even when the scene has an override.
          if (override) root.material = override;
          const selectedMaterial = override || material;
          const materials = renderer.compile(root, camera, scene);
          if (![...materials].includes(selectedMaterial)) return null;
          return properties.get(selectedMaterial).currentProgram;
        } finally {
          root.material = material;
          renderer.setRenderTarget(previousTarget, previousFace, previousLevel);
          record(override ? 'sf.picture.rigid.normal.compile' : 'sf.picture.rigid.color.compile', started, root);
        }
      });
      if (!isActive() || !program?.program) return false;
      options.onProgress?.(pass, 'link');
      const linkStart = traceTimeline ? performance.now() : null;
      try {
        await prepareExactShaderProgram(renderer, program, {
          isActive, timeoutMs: timeLeft(),
        });
      } finally {
        record(override ? 'sf.picture.rigid.normal.link' : 'sf.picture.rigid.color.link', linkStart, root);
      }
      const exact = await retryPendingExactTouch(() => submit(() => {
        if (!isActive()) return inactive();
        options.onProgress?.(pass, 'exact-touch');
        if (!override && options.refreshColorView && options.refreshColorView() !== true) return inactive();
        const started = traceTimeline ? performance.now() : null;
        const previousOverride = scene.overrideMaterial;
        const previousNormalPass = renderer.__sfGraphNormalPass;
        const hadNormalPass = Object.hasOwn(renderer, '__sfGraphNormalPass');
        try {
          root.visible = true;
          if (override) {
            scene.overrideMaterial = override;
            renderer.__sfGraphNormalPass = true;
          }
          return touchSubjectOnExactTarget(renderer, target, root, camera, scene, {
            normalOverrideMaterial: override, requireBatching: true,
          });
        } finally {
          if (override) {
            scene.overrideMaterial = previousOverride;
            if (hadNormalPass) renderer.__sfGraphNormalPass = previousNormalPass;
            else delete renderer.__sfGraphNormalPass;
          }
          root.visible = false;
          record(override ? 'sf.picture.rigid.normal.touch' : 'sf.picture.rigid.color.touch', started, root);
        }
      }), { renderer, isActive, timeoutMs: timeLeft() });
      return isActive() && !exact?.skipped && !exact?.incomplete && !exact?.contextLost
        && exact?.nativeDrawObserved === true && exact.drawnLeafIds.includes(root.uuid);
    }

    try {
      if (!isActive() || (normalRequired && (!normalMaterial || normalTarget === sceneTarget))) return false;
      options.onProgress?.('color', 'residency');
      const started = traceTimeline ? performance.now() : null;
      const receipt = await prepareStartupGpuResidency(renderer, [root], {
        isActive, adoptCurrentTextureUploads: true, paceQueue, includeEmpty: true,
        deadlineMs: timeLeft(),
      });
      record('sf.picture.rigid.residency', started, root);
      if (!isActive() || receipt.skipped || receipt.partial || hasUnresidentGeometry(root)) return false;
      return await preparePass(sceneTarget) && (!normalRequired || await preparePass(normalTarget, normalMaterial));
    } catch (error) {
      if (isActive()) onRejected?.({ root: root.name, reason: error?.message });
      return false;
    }
  }

  return { compileObjectPipelines, prepareAuthoredGpuResidency, touchSubjectExactTarget, prepareRigidBatch, prepareShadowDepth };
}
