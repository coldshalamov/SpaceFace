import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import {
  bindResidencyDevice,
  captureContextRecoverySubmission,
  captureWebGlDisposeListenerDelta,
  commitContextRecoverySubmission,
  collectContextLossRoots,
  CONTEXT_LOSS_TIME_EFFECT_SOURCE,
  createWebGlDisposeListenerProvenance,
  deferWebGlContextRestore,
  describeWebGlDisposeListenerProvenance,
  detachStaleWebGlDisposeListeners,
  detachStashedStaleWebGlDisposeListeners,
  isWebGlContextUnavailable,
  pauseSimForContextLoss,
  replaceLostWebGlCanvas,
  resumeSimAfterContextRestore,
  scheduleLostWebGlCanvasReplacement,
  snapshotWebGlDisposeListeners,
  stashStaleWebGlDisposeProvenance,
  WEBGL_REPLACEMENT_GRACE_MS,
} from '../src/render/contextResourceLifecycle.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import {
  clonePictureCanvas,
  releaseParkedCanvasBacking,
  restoreParkedCanvasVisibility,
} from '../src/render/windowCanvasParking.js';
import { advanceFixedTimestep, LOOP_FIXED_DT } from '../src/core/loop.js';
import {
  createRendererLifecycleBindings,
  disposeRendererOwnedResources,
  retireAppearanceGpuGeneration,
  receiptReportsContextLost,
  queueContextRecoveryExactTargetTouch,
  runWebGlContextRestoreRebuild,
} from '../src/render/renderer.js';
import { vfx } from '../src/render/vfx.js';
import { ContinuousPlumeSystem } from '../src/render/thruster/systems/continuousPlume.js';
import { RcsImpulseSystem } from '../src/render/thruster/systems/rcsImpulse.js';
import { PlasmaStreamSystem } from '../src/render/thruster/systems/plasmaStream.js';
import { createGasSystem } from '../src/render/combat/gas/gasVolumeField.js';

test('deliberate park relinquishes only the old backing and original visibility survives cloning and recovery', () => {
  function makeCanvas(properties, width, height) {
    const style = {
      getPropertyValue: key => properties.get(key)?.value || '',
      getPropertyPriority: key => properties.get(key)?.priority || '',
      setProperty: (key, value, priority) => properties.set(key, { value, priority }),
      removeProperty: key => properties.delete(key),
    };
    return {
      style, width, height,
      cloneNode() { return makeCanvas(new Map(properties), this.width, this.height); },
    };
  }
  const canvas = makeCanvas(new Map(), 2048, 1280);
  canvas.style.setProperty('width', '1024px', '');
  canvas.style.setProperty('visibility', 'visible', 'important');
  releaseParkedCanvasBacking(canvas);
  releaseParkedCanvasBacking(canvas);
  assert.deepEqual([canvas.width, canvas.height], [1, 1]);
  assert.equal(canvas.style.getPropertyValue('width'), '1024px');
  assert.equal(canvas.style.getPropertyValue('visibility'), 'hidden');
  const replacement = clonePictureCanvas(canvas);
  assert.equal(replacement.style.getPropertyValue('visibility'), 'visible');
  assert.equal(replacement.style.getPropertyPriority('visibility'), 'important');
  assert.equal(canvas.style.getPropertyValue('visibility'), 'hidden');
  restoreParkedCanvasVisibility(canvas);
  assert.equal(canvas.style.getPropertyValue('visibility'), 'visible');
  assert.equal(canvas.style.getPropertyPriority('visibility'), 'important');

  const defaultCanvas = makeCanvas(new Map(), 1024, 640);
  releaseParkedCanvasBacking(defaultCanvas);
  assert.equal(clonePictureCanvas(defaultCanvas).style.getPropertyValue('visibility'), '');
  restoreParkedCanvasVisibility(defaultCanvas);
  assert.equal(defaultCanvas.style.getPropertyValue('visibility'), '');
});

test('fresh-canvas fallback replaces only a confirmed lost surface after renderer adoption', () => {
  let lost = false;
  let accept = false;
  let throwDuringAdoption = false;
  const calls = [];
  const context = {
    getExtension(name) {
      assert.equal(name, 'WEBGL_lose_context');
      return { loseContext: () => calls.push('release') };
    },
  };
  const attributes = { alpha: false, powerPreference: 'high-performance' };
  const next = {
    getContext(kind, options) {
      assert.equal(kind, 'webgl2');
      assert.equal(options, attributes);
      calls.push('allocate');
      return context;
    },
  };
  const previous = {
    cloneNode(deep) { assert.equal(deep, false); return next; },
    parentNode: {
      replaceChild(newChild, oldChild) {
        assert.equal(newChild, next);
        assert.equal(oldChild, previous);
        assert.equal(renderer.domElement, next);
        calls.push('attach');
      },
    },
  };
  const renderer = {
    domElement: previous,
    getContext: () => ({ isContextLost: () => lost }),
    replaceLostCanvas(surface, candidate) {
      assert.equal(surface, next);
      assert.equal(candidate, context);
      calls.push('adopt');
      if (accept) renderer.domElement = surface;
      if (throwDuringAdoption) throw new Error('adoption failed');
      return accept;
    },
  };
  assert.equal(replaceLostWebGlCanvas(renderer, attributes), null);
  assert.deepEqual(calls, []);
  lost = true;
  assert.equal(replaceLostWebGlCanvas(renderer, attributes), null);
  assert.deepEqual(calls.splice(0), ['allocate', 'adopt', 'release']);
  assert.equal(renderer.domElement, previous);
  throwDuringAdoption = true;
  assert.throws(() => replaceLostWebGlCanvas(renderer, attributes), /adoption failed/);
  assert.deepEqual(calls.splice(0), ['allocate', 'adopt', 'release']);
  throwDuringAdoption = false;
  accept = true;
  assert.deepEqual(replaceLostWebGlCanvas(renderer, attributes), { previousCanvas: previous, canvas: next });
  assert.deepEqual(calls, ['allocate', 'adopt', 'attach']);
});

test('a lost renderer makes at most two spaced allocations and cancels on restore or close', () => {
  for (const outcome of ['adopt', 'exhausted', 'restored', 'closed', 'superseded', 'already adopted']) {
    const pending = new Set();
    const lifecycle = createRendererLifecycleBindings({
      setTimeout(callback, delay) {
        assert.equal(delay, WEBGL_REPLACEMENT_GRACE_MS);
        assert.equal(pending.size, 0, 'allocations never overlap');
        pending.add(callback);
        return callback;
      },
      clearTimeout: (callback) => pending.delete(callback),
    });
    const fireNext = () => {
      assert.equal(pending.size, 1);
      const [callback] = pending;
      pending.delete(callback);
      callback();
    };
    let current = true;
    const attempts = [];
    const errors = [];
    const adopted = [];
    const replacement = { canvas: {} };
    const cancel = scheduleLostWebGlCanvasReplacement(lifecycle, {
      isCurrent: () => current,
      allocate(attempt) {
        attempts.push(attempt);
        if (attempt === 1) {
          if (outcome === 'already adopted') current = false;
          if (outcome === 'exhausted' || outcome === 'already adopted') throw new Error('first failure');
          return null;
        }
        return outcome === 'adopt' ? replacement : null;
      },
      onFailure: (error) => errors.push(error?.message),
      onAdopt: (result) => adopted.push(result),
    });
    fireNext();
    if (outcome === 'restored') cancel();
    else if (outcome === 'closed') lifecycle.destroy();
    else if (outcome !== 'already adopted') {
      if (outcome === 'superseded') current = false;
      fireNext();
    }
    assert.deepEqual(attempts, ['adopt', 'exhausted'].includes(outcome) ? [1, 2] : [1], outcome);
    assert.deepEqual(adopted, outcome === 'adopt' ? [replacement] : [], outcome);
    assert.deepEqual(errors, outcome === 'exhausted' ? ['first failure', undefined]
      : outcome === 'already adopted' ? ['first failure'] : [undefined], outcome);
    assert.equal(pending.size, 0);
  }
});

test('context loss detaches only exact opaque renderer-generation callbacks by resource kind', () => {
  const provenance = createWebGlDisposeListenerProvenance();
  const exactObject = opaqueListener('a');
  const exactGeometry = opaqueListener('b');
  const exactMaterial = opaqueListener('c');
  const exactShadowMaterial = opaqueListener('d');
  const exactTexture = opaqueListener('e');
  const exactRenderTarget = opaqueListener('f');
  provenance.instancedMeshes.add(exactObject);
  provenance.geometries.add(exactGeometry);
  provenance.materials.add(exactMaterial);
  provenance.materials.add(exactShadowMaterial);
  provenance.textures.add(exactTexture);
  provenance.renderTargets.add(exactRenderTarget);

  const appDisposeListener = opaqueListener('c');
  const texture = resource({ isTexture: true }, [exactTexture, appDisposeListener]);
  const material = resource({
    isMaterial: true,
    map: texture,
    uniforms: { glowMap: { value: texture } },
  }, [exactMaterial, exactShadowMaterial, appDisposeListener]);
  const geometry = resource({ isBufferGeometry: true }, [exactGeometry, appDisposeListener]);
  const mesh = resource({
    isInstancedMesh: true,
    geometry,
    material,
    skeleton: { boneTexture: texture },
  }, [exactObject, appDisposeListener]);
  const root = { traverse(visitor) { visitor(mesh); visitor(mesh); } };

  const receipt = detachStaleWebGlDisposeListeners([root, material], provenance);

  assert.equal(receipt.provenanceComplete, true);
  assert.deepEqual(receipt.provenanceMissingKinds, []);
  assert.equal(receipt.objects, 1);
  assert.equal(receipt.instancedMeshes, 1);
  assert.equal(receipt.geometries, 1);
  assert.equal(receipt.materials, 1);
  assert.equal(receipt.textures, 1);
  assert.equal(receipt.renderTargets, 0);
  assert.equal(receipt.listenersDetached, 5);
  assert.deepEqual(mesh._listeners.dispose, [appDisposeListener]);
  assert.deepEqual(geometry._listeners.dispose, [appDisposeListener]);
  assert.deepEqual(material._listeners.dispose, [appDisposeListener]);
  assert.deepEqual(texture._listeners.dispose, [appDisposeListener]);
});

test('context loss detaches a texture held only in a ShaderMaterial uniforms map', () => {
  const provenance = completeProvenance();
  const exactTexture = [...provenance.textures][0];
  const exactMaterial = [...provenance.materials][0];
  const foreignListener = opaqueListener('app-owned');
  // No .map / skeleton alias: the uniforms map is the only path to this texture.
  const texture = resource({ isTexture: true }, [exactTexture, foreignListener]);
  const material = resource({
    isMaterial: true,
    uniforms: { uDensityFilm: { value: texture }, uRadiance: { value: 1 } },
  }, [exactMaterial]);
  const geometry = resource({ isBufferGeometry: true }, []);
  const mesh = resource({ geometry, material }, []);
  const root = { traverse(visitor) { visitor(mesh); } };

  const receipt = detachStaleWebGlDisposeListeners([root], provenance);
  assert.equal(receipt.textures, 1,
    'a uniforms-only texture must not keep the retired generation listener');
  assert.equal(receipt.materials, 1);
  assert.equal(receipt.listenersDetached, 2);
  assert.deepEqual(texture._listeners.dispose, [foreignListener],
    'only the proven stale callback is detached');
});

test('environment conversion provenance captures only newly attached source callbacks', () => {
  const foreignListener = opaqueListener('application-owned');
  const cubemapListener = opaqueListener('three-onCubemapDispose');
  const source = resource({ isTexture: true }, [foreignListener]);
  const before = snapshotWebGlDisposeListeners(source);
  source._listeners.dispose.push(cubemapListener);

  const provenance = createWebGlDisposeListenerProvenance();
  assert.equal(captureWebGlDisposeListenerDelta(provenance, source, before, 'textures'), 1);
  assert.equal(provenance.textures.has(cubemapListener), true);
  assert.equal(provenance.textures.has(foreignListener), false);

  const receipt = detachStaleWebGlDisposeListeners([source], provenance);
  assert.equal(receipt.listenersDetached, 1);
  assert.deepEqual(source._listeners.dispose, [foreignListener],
    'pre-existing application callbacks must survive exact environment provenance cleanup');
});

test('context loss covers render-target attachments once and ignores unrelated objects', () => {
  const provenance = completeProvenance();
  const textureListener = [...provenance.textures][0];
  const targetListener = [...provenance.renderTargets][0];
  const color = resource({ isTexture: true }, [textureListener]);
  const depth = resource({ isTexture: true }, [textureListener]);
  const target = resource({ isWebGLRenderTarget: true, texture: color, textures: [color], depthTexture: depth }, [targetListener]);

  const receipt = detachStaleWebGlDisposeListeners([target, {}, null], provenance);

  assert.equal(receipt.renderTargets, 1);
  assert.equal(receipt.textures, 2);
  assert.equal(receipt.listenersDetached, 3);
});

test('context loss detaches BatchedMesh-owned matrix and indirect textures', () => {
  const provenance = completeProvenance();
  const exactTexture = [...provenance.textures][0];
  const matrices = resource({ isTexture: true }, [exactTexture]);
  const indirect = resource({ isTexture: true }, [exactTexture]);
  const colors = resource({ isTexture: true }, [exactTexture]);
  const geometry = resource({ isBufferGeometry: true }, []);
  const material = resource({ isMaterial: true }, []);
  const batch = {
    isBatchedMesh: true,
    geometry,
    material,
    _matricesTexture: matrices,
    _indirectTexture: indirect,
    _colorsTexture: colors,
  };
  const root = { traverse(visitor) { visitor(batch); } };

  const receipt = detachStaleWebGlDisposeListeners(root, provenance);

  assert.equal(receipt.objects, 1);
  assert.equal(receipt.batchedMeshes, 1);
  assert.equal(receipt.instancedMeshes, 0);
  assert.equal(receipt.textures, 3);
  assert.equal(receipt.listenersDetached, 3);
  assert.deepEqual(matrices._listeners.dispose, []);
  assert.deepEqual(indirect._listeners.dispose, []);
  assert.deepEqual(colors._listeners.dispose, []);
});

test('incomplete provenance fails closed without name or source-text fallback', () => {
  const namedButUnproven = function onGeometryDispose() {};
  const sameNameForeign = function onGeometryDispose() {};
  const geometry = resource({ isBufferGeometry: true }, [namedButUnproven, sameNameForeign]);
  const provenance = createWebGlDisposeListenerProvenance();
  provenance.materials.add(opaqueListener('m'));

  const status = describeWebGlDisposeListenerProvenance(provenance);
  assert.equal(status.complete, false);
  assert.ok(status.missingKinds.includes('materials'),
    'one material callback cannot stand in for both renderer and shadow ownership');

  const receipt = detachStaleWebGlDisposeListeners([geometry], provenance);
  assert.equal(receipt.provenanceComplete, false);
  assert.equal(receipt.listenersDetached, 0);
  assert.deepEqual(geometry._listeners.dispose, [namedButUnproven, sameNameForeign]);
});

test('context loss root collection includes scene, background, bloom, graph, and live entity resources', () => {
  const scene = { name: 'scene' };
  const environment = { name: 'environment' };
  const backgroundTarget = { name: 'background-target' };
  const bloomTarget = { name: 'bloom-target' };
  const graphTarget = { name: 'graph-target' };
  const vfxGeometry = { name: 'detached-vfx-geometry' };
  const vfxTexture = { name: 'detached-vfx-texture' };
  const vfxRoot = { name: 'detached-vfx-root' };
  const entityMesh = { name: 'entity-mesh' };
  const roots = collectContextLossRoots({
    scene,
    environment,
    spaceBackground: { contextLossResources: () => [backgroundTarget] },
    bloom: { contextLossResources: () => [bloomTarget] },
    renderGraph: { contextLossResources: () => [graphTarget] },
    vfxRoots: [vfxRoot],
    vfxResources: [vfxGeometry, vfxTexture],
    entities: [{ mesh: entityMesh }, null, {}],
  });

  assert.deepEqual(roots, [scene, environment, backgroundTarget, bloomTarget, graphTarget,
    vfxRoot, vfxGeometry, vfxTexture, entityMesh]);
});

test('VFX context-loss roots retain detached gas and dedicated propulsion batches', () => {
  const system = Object.create(vfx);
  const gasMesh = new THREE.Group();
  gasMesh.name = 'SF_VFX_gas_volumes';
  const ceresPlume = new THREE.Group();
  ceresPlume.name = 'ceres-plume';
  const latchPlume = new THREE.Group();
  latchPlume.name = 'latch-plume';
  system._gas = { mesh: gasMesh };
  system._energy = {
    ceresWorkfleet: { plume: { group: ceresPlume } },
    latchNine: { plume: { group: latchPlume } },
    fleet: { families: [] },
  };
  system._ribbonTrails = new Map();

  const roots = system._vfxOwnerRoots();

  assert.ok(roots.includes(gasMesh), 'detached gas mesh must remain in the loss root set');
  assert.ok(roots.includes(ceresPlume), 'Ceres wrapper must publish its plume group');
  assert.ok(roots.includes(latchPlume), 'Latch wrapper must publish its plume group');

  const gasFilm = { isTexture: true, name: 'gas-film' };
  const ceresTier = { isBufferGeometry: true, name: 'ceres-dormant-tier' };
  system._gas.contextLossResources = () => [gasFilm];
  system._energy.ceresWorkfleet.plume.contextLossResources = () => [ceresTier];
  const resources = system._vfxContextLossResources();
  assert.ok(resources.includes(gasFilm), 'VFX must forward raw gas films to the loss walker');
  assert.ok(resources.includes(ceresTier), 'VFX must forward raw propulsion tiers to the loss walker');
});

test('VFX context-loss resources publish sprite bucket textures held only by uniforms', () => {
  const system = Object.create(vfx);
  const densityTexture = { isTexture: true, name: 'SF_OfflineDensityFilm_RG8' };
  system._spriteBatches = {
    glow: { texture: null },
    ring: { texture: null },
    smoke: { texture: densityTexture },
    combustion: { texture: densityTexture },
  };

  const resources = system._vfxContextLossResources();

  assert.deepEqual(resources, [densityTexture],
    'the shared transient density film must be detached even though it is only a uniform value');
});

test('VFX providers publish off-graph tier and raw texture resources', () => {
  const plume = Object.create(ContinuousPlumeSystem.prototype);
  const plumeTierGeometry = { isBufferGeometry: true, name: 'plume-medium-tier' };
  const plumeTexture = { isTexture: true, name: 'plume-mask' };
  plume.group = { isObject3D: true, name: 'plume-root' };
  plume.layerBatches = [{
    mesh: { isObject3D: true },
    material: { isMaterial: true },
    tierBuffers: {
      high: { geo: { isBufferGeometry: true, name: 'plume-high-tier' } },
      medium: { geo: plumeTierGeometry },
      low: { geo: { isBufferGeometry: true, name: 'plume-low-tier' } },
    },
  }];
  plume._textures = { default: plumeTexture };
  const plumeResources = plume.contextLossResources();
  assert.ok(plumeResources.includes(plumeTierGeometry), 'dormant plume tier must be published');
  assert.ok(plumeResources.includes(plumeTexture), 'owned plume texture must be published');

  const rcs = Object.create(RcsImpulseSystem.prototype);
  const rcsTierGeometry = { isBufferGeometry: true, name: 'rcs-low-tier' };
  const rcsTexture = { isTexture: true, name: 'rcs-mask' };
  rcs.group = { isObject3D: true, name: 'rcs-root' };
  rcs.layerBatches = [{
    mesh: { isObject3D: true },
    material: { isMaterial: true },
    tierBuffers: { high: { geo: {} }, medium: { geo: {} }, low: { geo: rcsTierGeometry } },
  }];
  rcs._textures = { default: rcsTexture };
  const rcsResources = rcs.contextLossResources();
  assert.ok(rcsResources.includes(rcsTierGeometry), 'dormant RCS tier must be published');
  assert.ok(rcsResources.includes(rcsTexture), 'owned RCS texture must be published');

  const plasma = Object.create(PlasmaStreamSystem.prototype);
  const contrailTexture = { isTexture: true, name: 'plasma-path-field' };
  plasma.group = { isObject3D: true, name: 'plasma-root' };
  plasma._centerData = new Float32Array(56 * 4);
  plasma._ribbons = { contextLossResources: () => [{ isBufferGeometry: true }] };
  plasma._trails = [{ contextLossResources: () => [contrailTexture] }];
  plasma._forge = null;
  plasma._throat = null;
  const plasmaResources = plasma.contextLossResources();
  assert.ok(!plasmaResources.includes(plasma._centerData), 'uniform values need no GPU resource recovery');
  assert.ok(plasmaResources.includes(contrailTexture), 'contrail path texture must be published');

  const gas = createGasSystem(new THREE.Scene());
  const gasResources = gas.contextLossResources();
  assert.ok(gasResources.some((resource) => resource?.isTexture && resource.name === 'SF_GasDensityFilm_RG8'),
    'shared gas density film must be published as a raw resource');
  assert.ok(gasResources.some((resource) => resource?.isTexture && resource.name === 'SF_GasMotionField_RGBA8'),
    'shared gas motion film must be published as a raw resource');
  gas.dispose();
});

test('context loss retires the baked opening ribbon even after it was parked off-scene', () => {
  const geometry = new THREE.BufferGeometry();
  const ribbon = new THREE.Mesh(geometry);
  const system = Object.assign(Object.create(vfx), { _openingRibbonExemplar: { getMesh: () => ribbon } });
  let staleDeletes = 0;
  let foreignDisposals = 0;
  const stale = () => { staleDeletes++; };
  geometry.addEventListener('dispose', stale);
  geometry.addEventListener('dispose', () => { foreignDisposals++; });
  const provenance = createWebGlDisposeListenerProvenance();
  provenance.geometries.add(stale);

  assert.equal(ribbon.parent, null);
  detachStaleWebGlDisposeListeners(system._vfxContextLossResources(), provenance);
  geometry.dispose();
  assert.equal(staleDeletes, 0);
  assert.equal(foreignDisposals, 1);
});

test('context restore rebuild stays paused until every listener in the restore event has returned', () => {
  const order = [];
  let queued = null;

  const receipt = deferWebGlContextRestore(
    () => order.push('spaceface-rebuild'),
    (callback) => { queued = callback; },
  );
  order.push('three-context-cache-reset');

  assert.deepEqual(order, ['three-context-cache-reset']);
  assert.equal(receipt.pending, true);
  assert.equal(typeof queued, 'function');

  queued();
  assert.deepEqual(order, ['three-context-cache-reset', 'spaceface-rebuild']);
  assert.equal(receipt.pending, false);
});

test('context restore stays draw-gated through rebuild and remains gated after a rebuild failure', async () => {
  const owner = { _contextLost: true };
  const recovery = { restores: 2, generation: 7, pending: true, lastError: null };
  const success = await runWebGlContextRestoreRebuild(owner, recovery, async () => {
    assert.equal(owner._contextLost, true, 'draw remains gated during every rebuild step');
    assert.equal(recovery.pending, true, 'readiness remains pending during every rebuild step');
    await Promise.resolve();
    assert.equal(owner._contextLost, true, 'async pipeline rebuild also remains draw-gated');
    assert.equal(recovery.pending, true);
  });

  assert.equal(success.ok, true);
  assert.equal(owner._contextLost, false);
  assert.equal(recovery.pending, false);
  assert.equal(recovery.restores, 3);
  assert.equal(recovery.generation, 8);

  owner._contextLost = true;
  recovery.pending = true;
  const failure = await runWebGlContextRestoreRebuild(owner, recovery, async () => {
    assert.equal(owner._contextLost, true);
    assert.equal(recovery.pending, true);
    await Promise.resolve();
    throw new Error('rebuild exploded');
  });

  assert.equal(failure.ok, false);
  assert.match(String(failure.error?.message), /rebuild exploded/);
  assert.equal(owner._contextLost, true,
    'a failed rebuild must not reopen rendering onto half-restored resources');
  assert.equal(recovery.pending, true,
    'a failed rebuild remains unavailable to startup/readiness gates');
  assert.equal(recovery.lastError, 'rebuild exploded');
  assert.equal(recovery.restores, 3, 'failed rebuilds do not advance restore receipts');
  assert.equal(recovery.generation, 8, 'failed rebuilds do not publish a fresh generation');

  const contextLostReceipt = await runWebGlContextRestoreRebuild(owner, recovery, async () => ([
    { skipped: false },
    { contextLost: true, reason: 'driver reset during restored pipeline compile' },
  ]));
  assert.equal(contextLostReceipt.ok, false);
  assert.equal(owner._contextLost, true,
    'a fulfilled context-lost compile receipt must not reopen rendering');
  assert.equal(recovery.pending, true);
  assert.match(recovery.lastError, /driver reset during restored pipeline compile/);
  assert.equal(recovery.restores, 3);
  assert.equal(recovery.generation, 8);
});

test('state.render.contextLost mirrors the private flag through the rebuild cycle', async () => {
  // D48/D111 evidence, pipelineReadiness and the runtime witness all read the PUBLISHED field;
  // it must track the renderer's real _contextLost or every one of those readers reports a
  // fabricated "not lost" during an actual loss.
  const owner = { _contextLost: false, state: { render: {} } };
  const recovery = { restores: 0, generation: 0, pending: false, lastError: null };

  let publishedDuringRebuild = null;
  const success = await runWebGlContextRestoreRebuild(owner, recovery, async () => {
    publishedDuringRebuild = owner.state.render.contextLost;
    await Promise.resolve();
  });

  assert.equal(success.ok, true);
  assert.equal(publishedDuringRebuild, true,
    'the published flag reports lost while the rebuild is in flight');
  assert.equal(owner._contextLost, false);
  assert.equal(owner.state.render.contextLost, false,
    'a completed restore clears the published flag alongside the private one');

  const failure = await runWebGlContextRestoreRebuild(owner, recovery, async () => {
    throw new Error('rebuild exploded');
  });
  assert.equal(failure.ok, false);
  assert.equal(owner.state.render.contextLost, true,
    'a terminal rebuild failure keeps the published flag set — the context is still lost');
  assert.equal(recovery.terminal, true);
});

test('a successful rebuild drains exact-target touches queued while recovery was pending', async () => {
  const owner = { _contextLost: true };
  const touched = [];
  const subjectA = { name: 'authored-root-a' };
  const subjectB = { name: 'authored-root-b' };
  const recovery = {
    restores: 0,
    generation: 0,
    pending: true,
    lastError: null,
    pendingExactTargetTouches: new Set([subjectA, subjectB]),
    runQueuedExactTargetTouch(subject) { touched.push(subject); },
  };
  const success = await runWebGlContextRestoreRebuild(owner, recovery, async () => {
    // A boundary publishing mid-rebuild queues its publish-seam touch — the rebuild's own
    // scene warm already enumerated without it, so the touch must land here, on the same
    // tick pending clears, before any presented frame can draw the root cold.
    recovery.pendingExactTargetTouches.add({ name: 'authored-root-late' });
  });

  assert.equal(success.ok, true);
  assert.equal(recovery.pending, false);
  assert.equal(recovery.pendingExactTargetTouches, null,
    'the queue is consumed — a second recovery must not re-touch stale subjects');
  assert.deepEqual(touched.map((subject) => subject.name),
    ['authored-root-a', 'authored-root-b', 'authored-root-late'],
    'every subject queued during the pending window is re-touched before the gate opens');
});

test('recovery touch coalescing keeps the latest live owner and skips a retired BatchedMesh', async () => {
  const owner = { _contextLost: true };
  const liveBatch = new THREE.BatchedMesh(1, 3, 3, new THREE.MeshBasicMaterial());
  liveBatch.name = 'live-batch';
  const retiredBatch = new THREE.BatchedMesh(1, 3, 3, new THREE.MeshBasicMaterial());
  retiredBatch.name = 'retired-batch';
  let liveOwnerActive = true;
  let retiredOwnerActive = true;
  const touched = [];
  const recovery = {
    restores: 0,
    generation: 0,
    pending: true,
    lastError: null,
    runQueuedExactTargetTouch(subject, options) {
      assert.equal(options.isActive(subject), true);
      assert.ok(subject._indirectTexture, 'only a live BatchedMesh may reach the render touch');
      touched.push(subject.name);
    },
  };

  // A cancelled request for this subject is superseded by its newer live admission.
  queueContextRecoveryExactTargetTouch(recovery, liveBatch, { isActive: () => false });
  queueContextRecoveryExactTargetTouch(recovery, liveBatch, { isActive: () => liveOwnerActive });
  // Late stale or throwing requests cannot replace that live queued owner.
  queueContextRecoveryExactTargetTouch(recovery, liveBatch, { isActive: () => false });
  queueContextRecoveryExactTargetTouch(recovery, liveBatch, { isActive: () => { throw new Error('retired owner'); } });
  queueContextRecoveryExactTargetTouch(recovery, retiredBatch, { isActive: () => retiredOwnerActive });
  retiredOwnerActive = false;
  retiredBatch.dispose();

  const success = await runWebGlContextRestoreRebuild(owner, recovery, async () => {});
  assert.equal(success.ok, true);
  assert.deepEqual(touched, ['live-batch']);
  assert.equal(recovery.pendingExactTargetTouches, null);

  liveBatch.dispose();
  liveBatch.material.dispose();
  retiredBatch.material.dispose();
});

test('a fitting replaced during recovery cannot consume an earlier queued draw', async () => {
  const state = { mode: 'loading', render: { admissionRunGeneration: 8 } };
  const owner = { state, _contextLost: true };
  const subject = new THREE.Group();
  subject.userData.loadoutFingerprint = 'first';
  const touches = [];
  const recovery = { pending: true, runQueuedExactTargetTouch: root => touches.push(root) };
  assert.equal(queueContextRecoveryExactTargetTouch(recovery, subject, {}, state), true);
  const result = await runWebGlContextRestoreRebuild(owner, recovery, async () => {
    subject.userData.loadoutFingerprint = 'replacement';
  });
  assert.equal(result.ok, true);
  assert.deepEqual(touches, []);
});

test('a failed rebuild keeps queued exact-target touches for the retry', async () => {
  const owner = { _contextLost: true };
  const touched = [];
  const subject = { name: 'authored-root' };
  const recovery = {
    restores: 0,
    generation: 0,
    pending: true,
    lastError: null,
    retryCount: 0,
    scheduleRetry() {},
    pendingExactTargetTouches: new Set([subject]),
    runQueuedExactTargetTouch(entry) { touched.push(entry); },
  };
  const failure = await runWebGlContextRestoreRebuild(owner, recovery, async () => {
    throw new Error('rebuild exploded');
  });
  assert.equal(failure.ok, false);
  assert.equal(recovery.pending, true);
  assert.equal(touched.length, 0,
    'a failed rebuild must not touch against a still-dead context — the queue rides the retry');
  assert.equal(recovery.pendingExactTargetTouches.has(subject), true);
});

test('a failed restore with scheduleRetry does not stay pending without another attempt', async () => {
  const owner = { _contextLost: true };
  let retries = 0;
  const recovery = {
    restores: 0,
    generation: 0,
    pending: true,
    lastError: null,
    retryCount: 0,
    scheduleRetry() { retries += 1; },
  };
  const failure = await runWebGlContextRestoreRebuild(owner, recovery, async () => {
    throw new Error('transient rebuild');
  });
  assert.equal(failure.ok, false);
  assert.equal(failure.retryScheduled, true);
  assert.equal(retries, 1);
  assert.equal(recovery.pending, true);
  assert.equal(recovery.retryCount, 1);
});

test('sliced compile receipts still count as context-lost', () => {
  assert.equal(receiptReportsContextLost(null), false);
  assert.equal(receiptReportsContextLost({ skipped: false }), false);
  assert.equal(receiptReportsContextLost({ contextLost: true, reason: 'driver' }), true);
  assert.equal(receiptReportsContextLost([
    { skipped: false },
    { contextLost: true, reason: 'lost mid-slice' },
  ]), true);
});

test('successful restore clears the force-new-context latch for a later loss', async () => {
  const owner = { _contextLost: true };
  const recovery = {
    restores: 0,
    generation: 0,
    pending: true,
    lastError: null,
    retryCount: 0,
    forcedNewContext: true,
  };
  const success = await runWebGlContextRestoreRebuild(owner, recovery, async () => ({ ok: true }));
  assert.equal(success.ok, true);
  assert.equal(recovery.forcedNewContext, false);
});

test('exhausted restore retries force a new context instead of staying dead', async () => {
  let forced = 0;
  const owner = { _contextLost: true };
  const recovery = {
    restores: 0,
    generation: 0,
    pending: true,
    lastError: null,
    retryCount: 8,
    scheduleRetry() {},
    forceNewContext() { forced += 1; },
  };
  const failure = await runWebGlContextRestoreRebuild(owner, recovery, async () => {
    throw new Error('still broken after retries');
  });
  assert.equal(failure.ok, false);
  assert.equal(failure.forcedNewContext, true);
  assert.equal(forced, 1);
  assert.equal(recovery.retryCount, 0);
  assert.equal(recovery.pending, true);
  assert.equal(owner._contextLost, true);
});

test('a second exhausted restore after a forced context is a named terminal park', async () => {
  const owner = { _contextLost: true };
  const recovery = {
    restores: 0,
    generation: 0,
    pending: true,
    lastError: null,
    retryCount: 8,
    forcedNewContext: true,
    scheduleRetry() {},
    forceNewContext() { throw new Error('must not force twice'); },
  };
  const failure = await runWebGlContextRestoreRebuild(owner, recovery, async () => {
    throw new Error('forced context also dead');
  });
  assert.equal(failure.ok, false);
  assert.equal(failure.retryScheduled, false);
  assert.equal(failure.terminal, true);
  assert.equal(recovery.terminal, true);
  assert.equal(recovery.pending, true);
});

test('draw boundary observes a lost GL context before its asynchronous event arrives', () => {
  assert.equal(isWebGlContextUnavailable(true, null), true);
  assert.equal(isWebGlContextUnavailable(false, {
    getContext: () => ({ isContextLost: () => true }),
  }), true);
  assert.equal(isWebGlContextUnavailable(false, {
    getContext: () => ({ isContextLost: () => false }),
  }), false);
  assert.equal(isWebGlContextUnavailable(false, {
    getContext() { throw new Error('driver unavailable'); },
  }), true);
});

function flightRecoveryOwner(mode = 'flight') {
  const recovery = { generation: 2, losses: 1 };
  const state = {
    mode, timeScale: 1, world: { enterSerial: 1 },
    render: { contextRecovery: recovery, admissionRunGeneration: 1, presentedContextGeneration: 2 },
  };
  const owner = { state, _contextRecovery: recovery, renderer: {} };
  return { state, owner, recovery };
}

test('an active flight takes no steps through loss or rebuild until its own first successful submit', async () => {
  const { state, owner, recovery } = flightRecoveryOwner();
  let steps = 0;
  const advance = () => advanceFixedTimestep(0, LOOP_FIXED_DT, state.timeScale, () => steps++);
  pauseSimForContextLoss(state);
  advance();
  assert.equal(steps, 0);
  assert.equal((await runWebGlContextRestoreRebuild(owner, recovery, async () => {})).ok, true);
  assert.equal(recovery.pending, false, 'the rebuilt world may be drawn at zero simulation scale');
  assert.equal(recovery.awaitingWorldSubmit, 3);
  assert.equal(state.render.presentedContextGeneration, 2);
  advance();
  assert.equal(steps, 0, 'successful prewarm is insufficient');
  const staleWorld = captureContextRecoverySubmission(owner);
  state.world.enterSerial++;
  assert.equal(commitContextRecoverySubmission(owner, staleWorld), false);
  assert.equal(state.timeScale, 0);
  const fresh = captureContextRecoverySubmission(owner);
  owner.renderer.getContext = () => ({ isContextLost: () => true });
  assert.equal(commitContextRecoverySubmission(owner, fresh), false, 'the GL driver may report a new loss first');
  delete owner.renderer.getContext;
  assert.equal(commitContextRecoverySubmission(owner, fresh), true);
  assert.equal(commitContextRecoverySubmission(owner, fresh), false, 'submit receipts are single-use');
  assert.equal(state.render.presentedContextGeneration, 3);
  advance();
  assert.equal(steps, 1);
});

test('a newer loss rejects both an old rebuild and an old draw, while retry respects a user pause', async () => {
  const { state, owner, recovery } = flightRecoveryOwner('paused');
  const timeEffects = createTimeEffects(state);
  timeEffects.set('user-pause', { scale: 0 });
  pauseSimForContextLoss(state);
  assert.equal((await runWebGlContextRestoreRebuild(owner, recovery, async () => {})).ok, true);
  const oldDraw = captureContextRecoverySubmission(owner);
  recovery.losses++;
  pauseSimForContextLoss(state);
  let resolve;
  const oldRebuild = runWebGlContextRestoreRebuild(owner, recovery, () => new Promise(done => { resolve = done; }));
  recovery.losses++;
  pauseSimForContextLoss(state);
  assert.equal((await runWebGlContextRestoreRebuild(owner, recovery, async () => {
    throw new Error('retry');
  })).ok, false);
  resolve({});
  assert.deepEqual(await oldRebuild, { ok: false, superseded: true });
  assert.equal(commitContextRecoverySubmission(owner, oldDraw), false);
  assert.equal(recovery.generation, 3);
  assert.equal(recovery.pending, true);
  assert.equal((await runWebGlContextRestoreRebuild(owner, recovery, async () => {})).ok, true);
  assert.equal(commitContextRecoverySubmission(owner, captureContextRecoverySubmission(owner)), true);
  assert.equal(state.timeScale, 0, 'first draw clears the context hold only');
  timeEffects.clear('user-pause');
  assert.equal(state.timeScale, 1);
});

test('title and loading recovery hand time back to the route without claiming a submitted world', async () => {
  for (const mode of ['menu', 'loading']) {
    const { state, owner, recovery } = flightRecoveryOwner(mode);
    const timeEffects = createTimeEffects(state);
    timeEffects.set('route-hold', { scale: 0 });
    pauseSimForContextLoss(state);
    assert.equal((await runWebGlContextRestoreRebuild(owner, recovery, async () => {})).ok, true);
    assert.equal(state.timeScale, 0);
    assert.equal(recovery.awaitingWorldSubmit, null);
    assert.equal(state.render.presentedContextGeneration, 2);
    timeEffects.clear('route-hold');
    assert.equal(state.timeScale, 1, 'the route can continue without waiting on a draw it intentionally skips');
  }
});

test('context loss halts the sim through the time-effects ledger, never a direct write', () => {
  const state = { timeScale: 1, render: { contextRecovery: {} } };
  const prior = pauseSimForContextLoss(state);
  assert.equal(prior, 1);
  assert.equal(state.timeScale, 0);
  assert.equal(state.render.contextRecovery.simPaused, true);
  // A repeated loss is idempotent — one ledger source, still halted.
  pauseSimForContextLoss(state);
  assert.equal(state.timeScale, 0);
  assert.equal(CONTEXT_LOSS_TIME_EFFECT_SOURCE, 'webgl-context-loss');
});

test('graphics flight hook observes the ledger transition once, including explicit teardown release', () => {
  const { state } = flightRecoveryOwner();
  const seen = [];
  state.render.onGraphicsFlightHoldChanged = held => seen.push([held, state.timeScale]);
  pauseSimForContextLoss(state);
  pauseSimForContextLoss(state);
  resumeSimAfterContextRestore(state);
  resumeSimAfterContextRestore(state);
  assert.deepEqual(seen, [[true, 0], [false, 1]]);
});

test('context loss never erases a surviving menu pause, and recovery never clears it', () => {
  const state = { timeScale: 1, render: { contextRecovery: {} } };
  createTimeEffects(state).set('menu', { scale: 0 });
  pauseSimForContextLoss(state);
  assert.equal(state.timeScale, 0);
  const after = resumeSimAfterContextRestore(state);
  assert.equal(after, 0, 'the menu hold must survive context recovery');
  assert.equal(state.timeScale, 0);
  assert.equal(state.render.contextRecovery.simPaused, false);
  createTimeEffects(state).clear('menu');
  assert.equal(state.timeScale, 1);
});

test('successful restore resumes the sim; failed states stay halted without a resume call', () => {
  const state = { timeScale: 1, render: { contextRecovery: {} } };
  pauseSimForContextLoss(state);
  assert.equal(state.timeScale, 0);
  const after = resumeSimAfterContextRestore(state);
  assert.equal(after, 1);
  assert.equal(state.timeScale, 1);
  assert.equal(state.render.contextRecovery.simPaused, false);
  // A second resume with no hold is a harmless no-op, never a timeScale write race.
  assert.equal(resumeSimAfterContextRestore(state), 1);
  assert.equal(resumeSimAfterContextRestore(null), 1);
  assert.equal(pauseSimForContextLoss(null), 0);
});

// The v6 Electron storm's residual: parked trees (procedural world-site fixtures on detached
// structures) kept the dying generation's dispose callbacks, and their later teardown fired
// them against dead handles — every delete logged as `object does not belong to this context`.
// The renderer stashes the dying generation's provenance at loss; the boundary-teardown
// chokepoint strips those exact identities before any dispose fires.
test('the loss stash is a no-op until a provenance is stashed, then strips only stashed identities from a parked tree', () => {
  // No loss has stashed anything yet: the teardown strip must touch nothing at all.
  assert.equal(detachStashedStaleWebGlDisposeListeners([]), null);

  const staleGeometryListener = opaqueListener('stale-onGeometryDispose');
  const staleMaterialListener = opaqueListener('stale-onMaterialDispose');
  const foreignListener = opaqueListener('app-owned-dispose');
  const unstashedGeometryListener = opaqueListener('unrelated-generation');

  const fixtureGeometry = resource({ isBufferGeometry: true }, [staleGeometryListener, unstashedGeometryListener]);
  const fixtureMaterial = resource({ isMaterial: true }, [staleMaterialListener, foreignListener]);
  // A parked world-site-shaped tree: root -> fixture mount -> fixture mesh (geometry + material).
  const fixtureMesh = resource({ geometry: fixtureGeometry, material: fixtureMaterial }, []);
  const parkedRoot = { traverse: (visitor) => visitor(fixtureMesh) };

  assert.equal(stashStaleWebGlDisposeProvenance({
    geometries: new Set([staleGeometryListener]),
    materials: new Set([staleMaterialListener]),
  }), true);

  const receipt = detachStashedStaleWebGlDisposeListeners([parkedRoot]);
  assert.ok(receipt, 'a stashed provenance must arm the strip');
  assert.equal(receipt.geometries, 1);
  assert.equal(receipt.materials, 1);
  assert.equal(receipt.listenersDetached, 2);
  // The stale identities are gone; every listener the stash does not name survives.
  assert.deepEqual(fixtureGeometry._listeners.dispose, [unstashedGeometryListener]);
  assert.deepEqual(fixtureMaterial._listeners.dispose, [foreignListener]);
  assert.equal(fixtureGeometry.hasEventListener('dispose', staleGeometryListener), false);
  assert.equal(fixtureMaterial.hasEventListener('dispose', staleMaterialListener), false);
});

test('repeated losses merge provenance into one stash; empty stashes are rejected without disturbance', () => {
  const firstLossListener = opaqueListener('gen1-onGeometryDispose');
  const secondLossListener = opaqueListener('gen2-onGeometryDispose');
  assert.equal(stashStaleWebGlDisposeProvenance({ geometries: new Set([firstLossListener]) }), true);
  assert.equal(stashStaleWebGlDisposeProvenance({ geometries: new Set([secondLossListener]) }), true);
  assert.equal(stashStaleWebGlDisposeProvenance(null), false);
  assert.equal(stashStaleWebGlDisposeProvenance({}), false);

  const geometry = resource({ isBufferGeometry: true }, [firstLossListener, secondLossListener]);
  // Residency hands raw resources as roots, so the strip sees the geometry itself.
  const receipt = detachStashedStaleWebGlDisposeListeners([geometry]);
  assert.equal(receipt.listenersDetached, 2);
  assert.deepEqual(geometry._listeners.dispose, []);
});

test('the renderer loss handler stashes the consumed provenance and includes detached resources', () => {
  const source = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const lostAt = source.indexOf('const onContextLost = (ev) =>');
  const lostEnd = source.indexOf('const onContextRestored = (source) =>', lostAt);
  const lostHandler = source.slice(lostAt, lostEnd);
  assert.ok(lostAt >= 0 && lostEnd > lostAt, 'the webglcontextlost listener must be inspectable');
  assert.match(source, /lifecycle\.listen\(surface, 'webglcontextlost', onContextLost, false\)/);
  assert.match(
    lostHandler,
    /stashStaleWebGlDisposeProvenance\(contextDisposeProvenance\);/,
    'the loss handler must stash the provenance the detach pass consumed',
  );
  assert.match(
    lostHandler,
    /collectVfxGpuResidencyRoots/,
    'the loss handler must include detached VFX owner roots in the stale-listener detach pass',
  );
  assert.match(
    lostHandler,
    /collectVfxContextLossResources/,
    'the loss handler must include detached raw VFX resources in the stale-listener detach pass',
  );
  assert.match(
    lostHandler,
    /contextRoots\.push\(this\._envMapTarget\)/,
    'the loss handler must retain the owned PMREM target before abandoning it',
  );
  assert.match(
    lostHandler,
    /contextRoots\.push\(this\._foundryEnvTexture\)/,
    'the loss handler must retain the owned foundry source before abandoning it',
  );
  assert.match(
    source,
    /equirectSourceDisposeListeners\s*=\s*snapshotWebGlDisposeListeners\(equirect\)[\s\S]*?captureWebGlDisposeListenerDelta\(/,
    'environment bake must retain the lazy equirectangular callback identity delta',
  );

});

test('renderer teardown strips parked listeners before a site controller can dispose its child', () => {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  const child = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  scene.add(root);
  root.add(child);
  const events = [];
  const stale = () => events.push('stale');
  child.geometry.addEventListener('dispose', stale);
  child.geometry.addEventListener('dispose', () => events.push('current'));
  stashStaleWebGlDisposeProvenance({ geometries: new Set([stale]) });
  // The controller owns the fixture. Its disposal runs on the parent, before
  // the tree walk would otherwise visit the child's geometry.
  child.userData.borrowedGeometryMaterial = true;
  root.userData.disposeWorldSitePresentation = () => {
    events.push('site');
    child.geometry.dispose();
    child.material.dispose();
  };
  disposeRendererOwnedResources({
    scene, state: { render: {}, entities: new Map() }, _meshes: new Map([[7, root]]),
  });
  assert.deepEqual(events, ['site', 'current']);
  assert.equal(child.geometry.hasEventListener('dispose', stale), false);
});

import { createResidencyPlanTable, RESOURCE_STATE } from '../src/render/residency/planTable.js';
import { createAppearanceHolds } from '../src/render/appearanceAdmissionReceipt.js';
import { captureGpuResidencyPass, prepareStartupGpuResidency } from '../src/render/residencyManager.js';
import { prepareFlightPrograms, warmScenePipelinesForRenderTarget } from '../src/render/pipelineReadiness.js';

test('a link completing after restore cannot admit or release the replacement fitted owner', async () => {
  const state = { render: { admissionRunGeneration: 1 }, entities: new Map() };
  const table = createResidencyPlanTable();
  table.notePlanKey('ship.glb', RESOURCE_STATE.DECODED);
  const target = new THREE.WebGLRenderTarget(2, 2);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const ship = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  scene.add(ship);
  ship.userData.presentationEntityId = 5;
  ship.userData.presentationOccupantGeneration = 1;
  state.entities.set(5, { id: 5, type: 'ship', occupantGeneration: 1, data: { fittings: ['a'] } });
  const gl = { isContextLost: () => false };
  let noticeLink, oldReady = false, output, issues = 0;
  const pending = new Promise(resolve => { noticeLink = resolve; });
  const oldProgram = { program: {}, isReady() { noticeLink(); return oldReady; },
    getUniforms() { assert.fail('retired handle reflected'); } };
  const renderer = {
    domElement: new EventTarget(), properties: new WeakMap(), info: { programs: [oldProgram] },
    getContext: () => gl, extensions: { get: () => ({}) },
    setRenderTarget(value) { output = value; }, getRenderTarget: () => output,
    initTexture() {}, initGeometryBuffers() {},
    compile(view, eye, lights, programs) { issues++; programs.add(this.info.programs[0]); },
    renderBufferDirect() { this.info.render.calls++; },
    render(lights, eye) { this.renderBufferDirect(eye, lights, ship.geometry, ship.material, ship, null); },
  };
  renderer.compile.collectsPrograms = true;
  const owner = { renderer, _residencyPlanTable: table, _meshes: new Map([[5, ship]]) };
  bindResidencyDevice(renderer, table, { state, rendererGeneration: 1, getTarget: () => target });
  const hold = createAppearanceHolds(new Set(), () => {});
  const oldPass = captureGpuResidencyPass(renderer);
  const oldLife = oldPass.life(ship);
  const releaseOld = hold(ship, true, 'old', () => oldPass.current() && oldLife.current());
  const old = prepareFlightPrograms(renderer, target, camera, scene, [ship], {
    gpuPass: oldPass, isActive: oldLife.current,
  }).finally(releaseOld);
  await pending;
  renderer.domElement.dispatchEvent(new Event('webglcontextlost'));
  retireAppearanceGpuGeneration(owner, 'webgl-context-lost');
  assert.equal(oldPass.current(), false);
  assert.equal(table.stateOf('ship.glb'), RESOURCE_STATE.DECODED);
  renderer.properties = new WeakMap();
  renderer.info = { programs: [{ program: {}, isReady: () => true, getUniforms() {} }], render: { calls: 0 } };
  renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
  state.entities.set(5, { id: 5, type: 'ship', occupantGeneration: 2, data: { fittings: ['b'] } });
  ship.userData.presentationOccupantGeneration = 2;
  const restored = captureGpuResidencyPass(renderer);
  const releaseNew = hold(ship, true, 'restored', restored.life(ship).current);
  oldReady = true;
  await assert.rejects(old, error => error.code === 'GPU_CONTEXT_LOST');
  assert.equal(ship.userData.pipelinesPendingBy, 'restored');
  assert.equal(ship.userData.pipelinesPendingHolds, 1);
  const upload = () => prepareStartupGpuResidency(renderer, scene, {
    gpuPass: restored, adoptCurrentTextureUploads: true, ignoreResidentStamps: true,
    includeEmpty: true, yieldToMain: async () => {},
  });
  await upload();
  assert.equal(restored.ready(ship), false, 'restored upload cannot combine with the lost link');
  await prepareFlightPrograms(renderer, target, camera, scene, [scene], { gpuPass: restored });
  assert.equal(restored.ready(ship), true);
  assert.equal(restored.attached(ship), false);
  const touch = await warmScenePipelinesForRenderTarget(renderer, target, scene, camera, scene, { gpuPass: restored });
  assert.equal(touch.drawn, 1);
  assert.equal(restored.attached(ship), true);
  assert.equal(oldPass.attached(ship), false);
  assert.equal(issues, 2);
  releaseNew();
  assert.equal(ship.userData.pipelinesPending, false);
});

function resource(fields, listeners) {
  return {
    ...fields,
    _listeners: { dispose: [...listeners] },
    hasEventListener(type, listener) {
      return this._listeners[type]?.includes(listener) === true;
    },
    removeEventListener(type, listener) {
      this._listeners[type] = this._listeners[type].filter((candidate) => candidate !== listener);
    },
  };
}

function opaqueListener(name = '') {
  const listener = () => {};
  Object.defineProperty(listener, 'name', { configurable: true, value: name });
  return listener;
}

function completeProvenance() {
  const provenance = createWebGlDisposeListenerProvenance();
  provenance.instancedMeshes.add(opaqueListener('a'));
  provenance.geometries.add(opaqueListener('b'));
  provenance.materials.add(opaqueListener('c'));
  provenance.materials.add(opaqueListener('d'));
  provenance.textures.add(opaqueListener('e'));
  provenance.renderTargets.add(opaqueListener('f'));
  return provenance;
}
