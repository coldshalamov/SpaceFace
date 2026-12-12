import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import * as VendorThree from '../vendor/three.module.js';

import {
  captureOpeningAdmissionIdentity,
  describeOpeningAdmissionIdentityDelta,
} from '../src/render/residencyManager.js';
import {
  collectStartupGeometryDrawables,
  collectUnresidentInstancedDrawables,
  hasUnresidentGeometry,
  prepareStartupGeometryResidency,
  prepareStartupGpuResidency,
  textureGpuResident,
} from '../src/render/residencyManager.js';
import { stampInstanceResidency } from '../src/render/residencyManager.js';
import { getLoadSession } from '../src/core/loadSession.js';
// Source-slice tests evaluate renderer code with `new Function`; the slice reads this global.
globalThis.getLoadSession = getLoadSession;

const RENDERER_SOURCE = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');

test('readiness ignores retired fallback layers and includes swappable quality geometry', () => {
  const root = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  hull.geometry.userData.spacefaceGpuResident = true;
  const fallback = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  fallback.visible = false;
  fallback.userData.authoredReadableFallbackLayer = true;
  root.add(hull, fallback);
  assert.equal(hasUnresidentGeometry(root), false, 'a retired fallback cannot hide the resident hull');
  assert.deepEqual(collectStartupGeometryDrawables([root]), [hull]);

  const alternate = new THREE.BoxGeometry();
  hull.userData.spacefaceQualityTierGeometries = [hull.geometry, alternate];
  assert.equal(hasUnresidentGeometry(root), true, 'a future quality swap still needs admission');
  assert.equal(collectStartupGeometryDrawables([root]).length, 2);
  alternate.userData.spacefaceGpuResident = true;
  assert.equal(hasUnresidentGeometry(root), false);
});

test('first-visible admission identity names late roots, leaves, materials, and program families', () => {
  const scene = new THREE.Scene();
  const planned = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  planned.name = 'planned-player-hull';
  const lateRoot = new THREE.Group();
  lateRoot.name = 'Civilian_Pod_47A';
  const lateMaterial = new THREE.MeshStandardMaterial();
  lateMaterial.name = 'CivilianPod_White_Ceramic';
  const lateLeaf = new THREE.Mesh(new THREE.BoxGeometry(), lateMaterial);
  lateLeaf.name = 'CivilianPod_Pressure_Capsule';
  lateRoot.add(lateLeaf);
  scene.add(planned, lateRoot);

  const materialProperties = new WeakMap();
  materialProperties.set(planned.material, { programs: new Map([['physical,STANDARD,PLANNED', {}]]) });
  materialProperties.set(lateMaterial, { programs: new Map() });
  const renderer = {
    info: { programs: [{ cacheKey: 'physical,STANDARD,PLANNED' }] },
    properties: { get: (material) => materialProperties.get(material) || {} },
  };
  const before = captureOpeningAdmissionIdentity(renderer, scene, {
    compileSubjects: [planned],
  });
  lateLeaf.geometry.addEventListener('dispose', () => {});
  materialProperties.get(lateMaterial).programs.set('physical,STANDARD,LATE', {});
  renderer.info.programs.push({ cacheKey: 'physical,STANDARD,LATE' }, { cacheKey: 'depth,LATE' });

  const delta = describeOpeningAdmissionIdentityDelta(before, renderer, scene, {
    compileSubjects: [planned],
  });
  assert.deepEqual(delta.newProgramFamilyKeys, ['depth', 'physical,STANDARD']);
  assert.equal(delta.lateAdmissions.length, 1);
  assert.deepEqual(delta.lateAdmissions[0], {
    root: 'Civilian_Pod_47A',
    object: 'CivilianPod_Pressure_Capsule',
    material: 'CivilianPod_White_Ceramic',
    materialType: 'MeshStandardMaterial',
    geometryAdmitted: true,
    programFamilyKeys: ['physical,STANDARD'],
    programKeys: ['physical,STANDARD,LATE'],
    planned: false,
    exempted: false,
    exemptionReason: null,
  });
  assert.deepEqual(delta.unattributedProgramFamilyKeys, ['depth']);
  assert.equal(delta.unexplained, true);

  const exempted = describeOpeningAdmissionIdentityDelta(before, renderer, scene, {
    compileSubjects: [planned],
  }, {
    exemptions: [{ root: 'Civilian_Pod_47A', reason: 'deliberate diagnostic fixture' }],
  });
  assert.equal(exempted.lateAdmissions[0].exempted, true);
  assert.equal(exempted.lateAdmissions[0].exemptionReason, 'deliberate diagnostic fixture');
  assert.equal(exempted.unexplained, true,
    'a named root exemption cannot silently accept an unattributed depth-program admission');
});

function setVector(target, x, y, z, w) {
  if (x && x.isVector4) target.copy(x);
  else target.set(x, y, z, w);
}

function createRendererHarness({ render } = {}) {
  const previousTarget = { name: 'previous-target' };
  let activeTarget = previousTarget;
  const viewport = new THREE.Vector4(7, 9, 640, 360);
  const scissor = new THREE.Vector4(11, 13, 320, 180);
  let scissorTest = false;
  const renderer = {
    autoClear: true,
    xr: { enabled: true },
    shadowMap: { autoUpdate: true, needsUpdate: true },
    info: { memory: { geometries: 5 } },
    initTexture() {},
    getRenderTarget: () => activeTarget,
    setRenderTarget(target) { activeTarget = target; },
    getViewport(out) { return out.copy(viewport); },
    setViewport(x, y, z, w) { setVector(viewport, x, y, z, w); },
    getScissor(out) { return out.copy(scissor); },
    setScissor(x, y, z, w) { setVector(scissor, x, y, z, w); },
    getScissorTest: () => scissorTest,
    setScissorTest(value) { scissorTest = !!value; },
    render(scene, camera) {
      if (render) render({ scene, camera, renderer, activeTarget, viewport, scissor, scissorTest });
    },
  };
  return {
    renderer,
    previousTarget,
    activeTarget: () => activeTarget,
    viewport,
    scissor,
    scissorTest: () => scissorTest,
  };
}

test('direct upload loads shared indices and every pool without drawing or compiling a placeholder', async () => {
  const { renderer, previousTarget, activeTarget } = createRendererHarness();
  renderer.render = renderer.compileAsync = () => assert.fail('buffer upload cannot invoke a shader');
  const geometry = new THREE.BoxGeometry();
  const a = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 3);
  const b = new THREE.InstancedMesh(geometry, a.material, 2);
  b.count = 0;
  let calls = 0;
  renderer.initGeometryBuffers = (buffers, work) => {
    assert.equal(activeTarget(), previousTarget);
    assert.deepEqual(buffers, [geometry]);
    assert.deepEqual(work.map(entry => entry.object), [a, b]);
    assert.equal(b.count, 0);
    calls++;
  };
  const report = await prepareStartupGeometryResidency(renderer, [a, b], {
    includeEmpty: true, yieldToMain() {},
  });
  assert.equal(calls, 1);
  assert.equal(report.mode, 'buffer-upload');
  assert.equal(report.geometries, 1);
  assert.equal(report.batches[0].success, true);
  assert.equal(geometry.userData.spacefaceGpuResident, true);
  assert.equal(b.count, 0);
  assert.equal(activeTarget(), previousTarget);
  const other = new THREE.Mesh(new THREE.BoxGeometry(), a.material);
  renderer.initGeometryBuffers = () => { throw new Error('failed upload'); };
  await assert.rejects(prepareStartupGeometryResidency(renderer, [other], { yieldToMain() {} }), /failed upload/);
  assert.notEqual(other.geometry.userData.spacefaceGpuResident, true);
});

test('startup geometry census keeps every live instanced buffer owner sharing one geometry', () => {
  const root = new THREE.Group();
  const sharedGeometry = new THREE.BoxGeometry();
  const mesh = new THREE.Mesh(sharedGeometry, new THREE.MeshBasicMaterial());
  const firstInstances = new THREE.InstancedMesh(
    sharedGeometry, new THREE.MeshBasicMaterial(), 2,
  );
  const secondInstances = new THREE.InstancedMesh(
    sharedGeometry, new THREE.MeshBasicMaterial(), 3,
  );
  const line = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial());
  line.geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3));
  const emptyInstances = new THREE.InstancedMesh(
    new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 1,
  );
  emptyInstances.count = 0;
  const emptyRange = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  emptyRange.geometry.setDrawRange(0, 0);
  root.add(mesh, firstInstances, secondInstances, line, emptyInstances, emptyRange);

  assert.deepEqual(
    collectStartupGeometryDrawables([root, mesh]),
    [mesh, firstInstances, secondInstances, line],
    'duplicate roots are deduped, every live instance owner survives, and empty pools stay out',
  );
});

test('opening geometry admission uses the shared startup proxy pass', () => {
  const start = RENDERER_SOURCE.indexOf('state.render.prepareOpeningGpuResources = async');
  const end = RENDERER_SOURCE.indexOf('// Collision/socket/landing debug toggle', start);
  assert.ok(start >= 0 && end > start, 'the opening GPU resource boundary must remain present');
  const openingAdmission = RENDERER_SOURCE.slice(start, end);
  assert.match(openingAdmission, /openingAdmissionSubjects\([\s\S]*?plan\.pooledResourceSubjects[\s\S]*?collectOpeningResidencySubjects\(/,
    'the required residency pass includes the opening-owned zero-count pools under the authored policy');
  assert.match(openingAdmission, /prepareStartupGpuResidency\(renderer, openingResidencySubjects/);
  assert.doesNotMatch(openingAdmission, /includeGeometry:\s*false/,
    'OPENING cannot opt out of the buffer-class contract used by Continue');
  assert.doesNotMatch(openingAdmission, /result\.geometries\s*=\s*await admitOpeningUnitsAcrossSlices/,
    'OPENING cannot substitute geometry-deduped production-object touches for proxy admission');
  assert.equal(
    (openingAdmission.match(/createOpeningSubmissionReceipt(?:Steps)?\(/g) || []).length,
    1,
    'the admission-time GPU baseline must not be reset after yielding toward handoff',
  );

  const drawStart = RENDERER_SOURCE.indexOf('drawPreparedFrame() {');
  const drawEnd = RENDERER_SOURCE.indexOf('renderFrame(alpha', drawStart);
  const firstDraw = RENDERER_SOURCE.slice(drawStart, drawEnd);
  // The rehearsal sweep may refresh the receipt before the first submit, but only while a prior
  // receipt and frozen plan exist — the first visible submit itself never mints the baseline.
  const receiptCreations = firstDraw.match(/createOpeningSubmissionReceipt\(/g) || [];
  if (receiptCreations.length > 0) {
    assert.match(firstDraw, /const priorReceipt = getLoadSession\(this\.state\)\.picture\.receipt/,
      'an in-submit receipt recapture must require a pre-existing receipt');
    assert.match(firstDraw, /if \(priorReceipt && plan\)/,
      'an in-submit receipt recapture must stay gated on the frozen plan');
  }
  assert.match(firstDraw, /&& !getLoadSession\(this\.state\)\.picture\.firstVisibleGpuCounts/,
    'the unconditional first-visible count line must emit exactly once per opening');
  assert.match(firstDraw, /reason:\s*'first-visible-geometry-delta'/,
    'the post-submit gate must fail when the visible pass creates GPU geometries');
  assert.match(firstDraw, /first-visible-program-delta/,
    'the post-submit gate must also fail on unexplained first-visible programs');
  assert.match(firstDraw, /lateAdmissions/,
    'the first-visible failure payload must name owning roots, objects, materials, and program families');
  assert.match(
    firstDraw,
    /first-visible-pass-residency geometries=\$\{countsBefore\.geometries\}->\$\{after\.geometries\} programs=\$\{countsBefore\.programs\}->\$\{after\.programs\} geometry-only-brick=\$\{geometryOnlyBrick\}/,
    'the first visible pass must always name geometry-only bricks from cheap renderer counts',
  );
});

test('startup residency uploads exact geometry through an isolated 1x1 pass and restores renderer state', async () => {
  const sharedGeometry = new THREE.BoxGeometry();
  const otherGeometry = new THREE.SphereGeometry(1, 8, 6);
  const first = new THREE.Mesh(sharedGeometry, new THREE.MeshStandardMaterial());
  const duplicate = new THREE.Mesh(sharedGeometry, new THREE.MeshStandardMaterial());
  const instanced = new THREE.InstancedMesh(sharedGeometry, new THREE.MeshStandardMaterial(), 3);
  const secondInstanced = new THREE.InstancedMesh(
    sharedGeometry, new THREE.MeshStandardMaterial(), 2,
  );
  const other = new THREE.Points(otherGeometry, new THREE.PointsMaterial());
  const productionMaterials = new Set([
    first.material,
    duplicate.material,
    instanced.material,
    secondInstanced.material,
    other.material,
  ]);
  const productionInstanceMatrices = new Set([
    instanced.instanceMatrix,
    secondInstanced.instanceMatrix,
  ]);
  const renderCalls = [];
  const resident = new Set();
  const harness = createRendererHarness({
    render({ scene, camera, renderer, activeTarget, viewport, scissor, scissorTest }) {
      renderCalls.push(scene.children.slice());
      assert.equal(activeTarget.isWebGLRenderTarget, true);
      assert.equal(activeTarget.width, 1);
      assert.equal(activeTarget.height, 1);
      assert.deepEqual(viewport.toArray(), [0, 0, 1, 1]);
      assert.deepEqual(scissor.toArray(), [0, 0, 1, 1]);
      assert.equal(scissorTest, true);
      assert.equal(renderer.autoClear, false);
      assert.equal(renderer.xr.enabled, false);
      assert.equal(renderer.shadowMap.autoUpdate, false);
      assert.equal(renderer.shadowMap.needsUpdate, false);
      assert.equal(camera.layers.mask >>> 0, 0xffffffff);
      assert.ok(scene.children.every((proxy) => proxy.frustumCulled === false));
      assert.ok(scene.children.every((proxy) => !productionMaterials.has(proxy.material)),
        'the upload pass cannot perturb or compile production materials');
      const proxyInstances = scene.children.filter((proxy) => proxy.isInstancedMesh);
      assert.equal(proxyInstances.length, 2,
        'both instanced owners sharing one BufferGeometry remain upload work');
      assert.deepEqual(
        new Set(proxyInstances.map((proxy) => proxy.instanceMatrix)),
        productionInstanceMatrices,
        'the production instance buffers are the buffers admitted by the proxies',
      );
      for (const proxy of scene.children) {
        if (!resident.has(proxy.geometry)) {
          resident.add(proxy.geometry);
          renderer.info.memory.geometries++;
        }
      }
    },
  });
  const timeline = [];
  const slices = [];
  harness.renderer.initTexture = () => { timeline.push('texture'); };

  const result = await prepareStartupGpuResidency(
    harness.renderer,
    [first, duplicate, instanced, secondInstanced, other],
    {
      textures: [new THREE.Texture()],
      yieldToMain: async () => { timeline.push('yield'); },
      onBlockingSlice: (slice) => { slices.push(slice); },
    },
  );

  assert.equal(renderCalls.length, 1);
  assert.equal(result.geometryResidency.skipped, false);
  assert.equal(result.geometryResidency.mode, 'bounded-1x1-render');
  assert.equal(result.geometryResidency.drawables, 5);
  assert.equal(result.geometryResidency.geometryWorkItems, 4,
    'one ordinary duplicate is removed while both shared instanced buffers remain work');
  assert.equal(result.geometryResidency.geometries, 2);
  assert.equal(result.geometryResidency.newGeometries, 2);
  // The geometry leg's work-mint and partition boundary yields sit between the
  // texture leg and the batch drive.
  assert.deepEqual(timeline, ['yield', 'texture', 'yield', 'yield', 'yield', 'yield']);
  assert.deepEqual(slices.map((slice) => slice.kind), [
    'gpuResidencyUpload',
    'gpuGeometryResidency',
  ]);
  assert.equal(slices[1].success, true);
  assert.strictEqual(harness.activeTarget(), harness.previousTarget);
  assert.deepEqual(harness.viewport.toArray(), [7, 9, 640, 360]);
  assert.deepEqual(harness.scissor.toArray(), [11, 13, 320, 180]);
  assert.equal(harness.scissorTest(), false);
  assert.equal(harness.renderer.autoClear, true);
  assert.equal(harness.renderer.xr.enabled, true);
  assert.equal(harness.renderer.shadowMap.autoUpdate, true);
  assert.equal(harness.renderer.shadowMap.needsUpdate, true);
});

// Mid-flight GPU brick regression: continuous plume / RCS layers swap mesh.geometry
// across prebuilt quality tiers on a live frame. Only the active geometry used to be
// admission work, so a tier switch uploaded an unstamped buffer inside the presented pass.
test('quality-tier alternate geometries join residency work and are stamped resident', async () => {
  const activeGeometry = new THREE.BoxGeometry();
  const tierLow = new THREE.BoxGeometry();
  const tierMedium = new THREE.SphereGeometry(1, 4, 3);
  const mesh = new THREE.Mesh(activeGeometry, new THREE.MeshBasicMaterial());
  mesh.name = 'plume-layer:core';
  mesh.userData.spacefaceQualityTierGeometries = [activeGeometry, tierLow, tierMedium];
  const root = new THREE.Group();
  root.add(mesh);

  const drawables = collectStartupGeometryDrawables(root);
  assert.equal(drawables.length, 3, 'the live drawable plus one facade per alternate tier');
  const collected = new Set(drawables.map((d) => d.geometry));
  assert.ok(collected.has(activeGeometry));
  assert.ok(collected.has(tierLow), 'inactive tier geometry must be upload work');
  assert.ok(collected.has(tierMedium));

  const uploaded = new Set();
  const harness = createRendererHarness({
    render({ scene }) {
      for (const proxy of scene.children) uploaded.add(proxy.geometry);
    },
  });
  const result = await prepareStartupGeometryResidency(harness.renderer, root, {
    yieldToMain: async () => {},
  });
  assert.equal(result.skipped, false);
  assert.equal(result.geometries, 3);
  for (const geo of [activeGeometry, tierLow, tierMedium]) {
    assert.ok(uploaded.has(geo), 'every tier geometry reaches the upload pass');
    assert.equal(geo.userData.spacefaceGpuResident, true,
      'every tier geometry is stamped resident so a tier swap is not a first upload');
  }
});

// Late-admitted roots carry dormant pools: plume/RCS layers are InstancedMesh at count 0 with
// full-capacity instance buffers. Without includeEmpty the admission walk skips them, so the
// first 0->N activation uploads inside a presented frame (the mid-flight GPU brick).
test('late admission uploads count-0 instanced pool buffers before activation', async () => {
  const poolGeometry = new THREE.BoxGeometry();
  const dormantPool = new THREE.InstancedMesh(poolGeometry, new THREE.MeshBasicMaterial(), 8);
  dormantPool.count = 0;
  dormantPool.name = 'plume-layer:core';
  const root = new THREE.Group();
  root.name = 'plume-system:family_industrial_main_plume';
  root.add(dormantPool);

  const drawables = collectStartupGeometryDrawables(root, { includeEmpty: true });
  assert.ok(drawables.includes(dormantPool),
    'includeEmpty admits the dormant instanced pool into residency work');

  const submitted = [];
  const harness = createRendererHarness({
    render({ scene }) {
      for (const proxy of scene.children) {
        submitted.push({
          isInstancedMesh: proxy.isInstancedMesh === true,
          geometry: proxy.geometry,
          instanceMatrix: proxy.instanceMatrix,
          count: proxy.count,
        });
      }
    },
  });
  const result = await prepareStartupGpuResidency(harness.renderer, root, {
    includeGeometry: true,
    includeEmpty: true,
    yieldToMain: async () => {},
  });
  assert.equal(result.skipped, false);
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].isInstancedMesh, true);
  assert.equal(submitted[0].geometry, poolGeometry);
  assert.equal(submitted[0].instanceMatrix, dormantPool.instanceMatrix,
    'the proxy submits the production capacity-sized instance buffer, not a throwaway');
  assert.equal(submitted[0].count, 1, 'the scratch proxy reaches Three’s actual upload branch');
  assert.equal(dormantPool.count, 0, 'the live pool stays dormant');
  assert.equal(poolGeometry.userData.spacefaceGpuResident, true,
    'the dormant pool geometry is stamped so first activation is not a first upload');
});

test('zero-capacity instanced geometry is not falsely sealed as uploaded', async () => {
  const geometry = new THREE.BoxGeometry();
  const pool = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 0);
  const harness = createRendererHarness();
  await prepareStartupGeometryResidency(harness.renderer, pool, {
    includeEmpty: true, yieldToMain: async () => {}, paceQueue: async () => {},
  });
  assert.notEqual(geometry.userData.spacefaceGpuResident, true);
});

test('scratch residency uploads exact hidden indices and instance buffers without a live reveal', async () => {
  const uploads = new Map();
  const canvas = { width: 8, height: 8, style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {} };
  const constants = new Map();
  const context = new Proxy({
    canvas, drawingBufferWidth: 8, drawingBufferHeight: 8,
    getContextAttributes: () => ({ alpha: true, depth: true }),
    getExtension: () => null,
    getParameter(value) {
      if (value === context.VERSION) return 'WebGL 2.0 stub';
      return value === context.ALIASED_LINE_WIDTH_RANGE ? [1, 1] : 16;
    },
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getProgramParameter(_program, value) {
      return value === context.ACTIVE_UNIFORMS || value === context.ACTIVE_ATTRIBUTES ? 0 : true;
    },
    getProgramInfoLog: () => '', getShaderInfoLog: () => '', getShaderParameter: () => true,
    isContextLost: () => false,
    bufferData(target, data) { uploads.set(data, target); },
  }, {
    get(target, key) {
      if (key in target) return target[key];
      if (/^[A-Z0-9_]+$/.test(key)) {
        if (!constants.has(key)) constants.set(key, 0x1000 + constants.size);
        return constants.get(key);
      }
      return key.startsWith('create') ? () => ({}) : () => {};
    },
  });
  const renderer = new VendorThree.WebGLRenderer({ canvas, context });
  renderer.compileAsync = undefined;
  const root = new VendorThree.Group();
  root.visible = false;
  const material = new VendorThree.MeshBasicMaterial();
  const dormant = new VendorThree.Mesh(new VendorThree.BoxGeometry(), material);
  const range = dormant.geometry.drawRange;
  dormant.geometry.setDrawRange(dormant.geometry.index.count + 1, 0);
  const untouchedRange = { ...range };
  const pool = new VendorThree.InstancedMesh(new VendorThree.PlaneGeometry(), material, 4);
  pool.count = 0;
  pool.setColorAt(0, new VendorThree.Color(1, 1, 1));
  const batchGeometry = new VendorThree.InstancedBufferGeometry().copy(new VendorThree.PlaneGeometry());
  const offsets = new VendorThree.InstancedBufferAttribute(new Float32Array(12), 3);
  batchGeometry.setAttribute('offset', offsets);
  batchGeometry.instanceCount = 0;
  const sprite = new VendorThree.Sprite();
  root.add(dormant, pool, new VendorThree.Mesh(batchGeometry, material), sprite);

  const assertDormant = () => {
    assert.equal(root.visible, false);
    assert.strictEqual(dormant.geometry.drawRange, range);
    assert.deepEqual(dormant.geometry.drawRange, untouchedRange);
    assert.equal(pool.count, 0);
    assert.equal(batchGeometry.instanceCount, 0);
  };
  const receipt = await prepareStartupGeometryResidency(renderer, root, {
    includeEmpty: true, yieldToMain: async () => assertDormant(),
  });
  assertDormant();
  assert.equal(receipt.skipped, false);
  for (const geometry of [dormant.geometry, pool.geometry, batchGeometry, sprite.geometry]) {
    assert.equal(uploads.get(geometry.index.array), context.ELEMENT_ARRAY_BUFFER);
    assert.equal(geometry.userData.spacefaceGpuResident, true);
  }
  for (const attribute of [offsets, pool.instanceMatrix, pool.instanceColor]) {
    assert.equal(uploads.get(attribute.array), context.ARRAY_BUFFER);
  }
});

test('scratch residency restores an invalid span on error and cannot stamp a retired owner', async () => {
  for (const retireInsteadOfThrow of [false, true]) {
    let active = true;
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4);
    mesh.count = 0;
    mesh.geometry.setDrawRange(71, 0);
    const { renderer, previousTarget, activeTarget } = createRendererHarness({
      render({ scene }) {
        const proxy = scene.children[0];
        assert.deepEqual(proxy.geometry.drawRange, { start: 0, count: 0 });
        assert.equal(mesh.count, 0);
        if (retireInsteadOfThrow) active = false;
        else throw new Error('scratch render failed');
      },
    });
    await assert.rejects(prepareStartupGpuResidency(renderer, mesh, {
      includeGeometry: true, includeEmpty: true, isActive: () => active, yieldToMain: async () => {},
    }), retireInsteadOfThrow ? /superseded/ : /scratch render failed/);
    assert.deepEqual(mesh.geometry.drawRange, { start: 71, count: 0 });
    assert.equal(mesh.count, 0);
    assert.equal(activeTarget(), previousTarget);
    assert.equal(mesh.geometry.userData.spacefaceGpuResident, undefined);
    assert.equal(mesh.__sfInstanceResidentAttribute, undefined);
  }
});

test('every residency admission lane admits dormant instanced pools', () => {
  const trackerStart = RENDERER_SOURCE.indexOf('createGpuResidencyAdmissionTracker(');
  assert.ok(trackerStart >= 0, 'the late-admission tracker must exist');
  const tracker = RENDERER_SOURCE.slice(trackerStart, trackerStart + 3200);
  assert.match(tracker, /includeEmpty:\s*true/,
    'the late-admission lane must upload count-0 pool buffers behind the pending latch');

  const restoreStart = RENDERER_SOURCE.indexOf('ignoreResidentStamps: true');
  assert.ok(restoreStart >= 0, 'the context-restore re-admission must exist');
  const restore = RENDERER_SOURCE.slice(Math.max(0, restoreStart - 400), restoreStart + 400);
  assert.match(restore, /includeEmpty:\s*true/,
    'context restore must re-upload dormant pool buffers, not only stamped drawables');
});

test('restore adopts exact live texture uploads and re-admits stale and missing copies', async () => {
  const { renderer } = createRendererHarness();
  let lost = false;
  const gl = { isContextLost: () => lost };
  renderer.getContext = () => gl;
  const [warm, stale, missing] = Array.from({ length: 3 }, () => {
    const texture = new THREE.Texture();
    texture.needsUpdate = true;
    return texture;
  });
  const textures = [warm, stale, missing];
  const options = { includeGeometry: false, yieldToMain: async () => {} };
  await prepareStartupGpuResidency(renderer, textures, options);
  const records = new WeakMap([
    [warm, { __webglTexture: {}, __version: warm.version }],
    [stale, { __webglTexture: {}, __version: stale.version - 1 }],
    [missing, { __version: missing.version }],
  ]);
  renderer.properties = records;
  const uploads = [];
  renderer.initTexture = (texture) => {
    uploads.push(texture);
    records.set(texture, { __webglTexture: {}, __version: texture.version });
  };
  const restoreOptions = { ...options, ignoreResidentStamps: true, adoptCurrentTextureUploads: true };
  const receipt = await prepareStartupGpuResidency(renderer, textures, restoreOptions);
  assert.equal(receipt.residentTextures, 1);
  assert.deepEqual(uploads, [stale, missing]);
  assert.ok(textures.every(texture => textureGpuResident(texture, renderer)));

  lost = true;
  await assert.rejects(prepareStartupGpuResidency(renderer, textures, restoreOptions), /restore was superseded/);
  lost = false;
  const cold = new THREE.Texture();
  await assert.rejects(prepareStartupGpuResidency(renderer, [warm, cold], {
    ...restoreOptions,
    yieldToMain: async () => { renderer.properties = new WeakMap(); },
  }), /restore was superseded/);
  assert.deepEqual(uploads, [stale, missing]);
  assert.equal(textureGpuResident(warm, renderer), false);
  assert.equal(textureGpuResident(cold, renderer), false);
});

test('opening adopts exact texture uploads and preserves same-context stamps after owner cancellation', async () => {
  const { renderer } = createRendererHarness();
  let gl = { isContextLost: () => false };
  renderer.getContext = () => gl;
  const [warm, stale, missing, unrelated, cold] = Array.from({ length: 5 }, () => {
    const texture = new THREE.Texture();
    texture.needsUpdate = true;
    return texture;
  });
  const records = new WeakMap();
  renderer.properties = records;
  const uploads = [];
  renderer.initTexture = (texture) => {
    uploads.push(texture);
    records.set(texture, { __webglTexture: {}, __version: texture.version });
  };
  const options = { includeGeometry: false, yieldToMain: async () => {} };
  await prepareStartupGpuResidency(renderer, [stale, unrelated], options);
  records.set(warm, { __webglTexture: {}, __version: warm.version });
  records.get(stale).__version -= 1;
  uploads.length = 0;

  const openingOptions = { ...options, adoptCurrentTextureUploads: true };
  const receipt = await prepareStartupGpuResidency(renderer, [warm, stale, missing], openingOptions);
  assert.equal(receipt.residentTextures, 1);
  assert.deepEqual(uploads, [stale, missing]);
  assert.equal(textureGpuResident(unrelated, renderer), true);

  let ownerActive = true;
  await assert.rejects(prepareStartupGpuResidency(renderer, [warm, cold], {
    ...openingOptions,
    isActive: () => ownerActive,
    yieldToMain: async () => { ownerActive = false; },
  }), /residency .*superseded/);
  assert.deepEqual(uploads, [stale, missing]);
  assert.equal(textureGpuResident(warm, renderer), true);
  assert.equal(textureGpuResident(unrelated, renderer), true);

  await assert.rejects(prepareStartupGpuResidency(renderer, [warm, cold], {
    ...openingOptions,
    yieldToMain: async () => { gl = { isContextLost: () => false }; },
  }), /residency .*superseded/);
  assert.deepEqual(uploads, [stale, missing]);
  assert.equal(textureGpuResident(warm, renderer), false);
  assert.equal(textureGpuResident(unrelated, renderer), false);
});

test('already-resident ordinary geometry is not 1x1 uploaded again', async () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  mesh.geometry.userData.spacefaceGpuResident = true;
  const harness = createRendererHarness({
    render() { throw new Error('must not re-upload resident geometry'); },
  });
  const result = await prepareStartupGeometryResidency(harness.renderer, mesh, {
    yieldToMain: async () => {},
  });
  assert.equal(result.skipped, true);
  assert.equal(result.reason, 'no drawable geometry');
});

test('startup geometry residency slices admission into bounded batches with a browser yield before each', async () => {
  const subjects = Array.from({ length: 5 }, (_, index) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    mesh.name = `mesh-${index}`;
    return mesh;
  });
  const batchSizes = [];
  const timeline = [];
  const slices = [];
  let clock = 0;
  const harness = createRendererHarness({
    render({ scene, renderer }) {
      timeline.push('render');
      batchSizes.push(scene.children.length);
      clock += scene.children.length * 3;
      renderer.info.memory.geometries += scene.children.length;
    },
  });

  const result = await prepareStartupGeometryResidency(harness.renderer, subjects, {
    geometryBatchDrawables: 2,
    geometryBatchBytes: Number.MAX_SAFE_INTEGER,
    yieldToMain: async () => { timeline.push('yield'); },
    now: () => clock,
    onBlockingSlice: (slice) => { slices.push(slice); },
  });

  assert.deepEqual(batchSizes, [2, 2, 1]);
  // The work-mint + partition boundary yields precede the first batch drive.
  assert.deepEqual(timeline, ['yield', 'yield', 'yield', 'render', 'yield', 'render', 'yield', 'render']);
  assert.equal(result.batches.length, 3);
  assert.deepEqual(result.batches.map((batch) => batch.durationMs), [6, 6, 3]);
  assert.deepEqual(slices.map((slice) => slice.success), [true, true, true]);
  assert.equal(result.newGeometries, 5);
});

test('a failed geometry batch restores every renderer owner before rejecting', async () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const slices = [];
  let clock = 20;
  const harness = createRendererHarness({
    render() {
      clock += 7;
      throw new Error('driver upload failed');
    },
  });

  await assert.rejects(
    prepareStartupGeometryResidency(harness.renderer, mesh, {
      yieldToMain: async () => {},
      now: () => clock,
      onBlockingSlice: (slice) => { slices.push(slice); },
    }),
    /driver upload failed/,
  );

  assert.equal(slices.length, 1);
  assert.equal(slices[0].kind, 'gpuGeometryResidency');
  assert.equal(slices[0].durationMs, 7);
  assert.equal(slices[0].success, false);
  assert.strictEqual(harness.activeTarget(), harness.previousTarget);
  assert.deepEqual(harness.viewport.toArray(), [7, 9, 640, 360]);
  assert.deepEqual(harness.scissor.toArray(), [11, 13, 320, 180]);
  assert.equal(harness.scissorTest(), false);
  assert.equal(harness.renderer.autoClear, true);
  assert.equal(harness.renderer.xr.enabled, true);
  assert.equal(harness.renderer.shadowMap.autoUpdate, true);
  assert.equal(harness.renderer.shadowMap.needsUpdate, true);
});

// Scene-level instance pools have no per-subject admission owner — the only stamp they ever get
// comes from a whole-scene seal. The bounded post-cook seal collects exactly the unstamped set.
test('unresident instanced census picks out only unstamped instanced drawables', () => {
  const stampedGeometry = new THREE.BoxGeometry();
  stampedGeometry.userData.spacefaceGpuResident = true;
  const unstampedGeometry = new THREE.BoxGeometry();
  const stampedPool = new THREE.InstancedMesh(stampedGeometry, new THREE.MeshBasicMaterial(), 4);
  const unresidentPool = new THREE.InstancedMesh(unstampedGeometry, new THREE.MeshBasicMaterial(), 4);
  const ordinary = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const root = new THREE.Group();
  root.add(stampedPool, unresidentPool, ordinary);

  assert.deepEqual(collectUnresidentInstancedDrawables(root), [unresidentPool],
    'stamped instanced owners and ordinary meshes stay out of the seal work list');
  assert.deepEqual(collectUnresidentInstancedDrawables([unresidentPool]), [unresidentPool],
    'a bare instanced subject works without a traversable root');
});

// The 116 ms first-flight bloomScene brick on Intel/ANGLE: shouldAwaitOpeningGpuCook is false
// without KHR_parallel_shader_compile, so the old guard skipped the pool/buffer seal on exactly
// the hardware that bricks worst, and the prepare budget made the same skip silent. The seal is
// the last barrier before flight — it must run on every non-recook cook.
test('the first-frame pool census seal is not gated on KHR or the prepare budget', () => {
  const prepareStart = RENDERER_SOURCE.indexOf('state.render.prepareLiveSectorBeforeFlight = async');
  const receiptStart = RENDERER_SOURCE.indexOf('buildOpeningSubmissionPlanSteps', prepareStart);
  assert.ok(prepareStart >= 0 && receiptStart > prepareStart,
    'the live-sector prepare body must exist');
  const body = RENDERER_SOURCE.slice(prepareStart, receiptStart);
  const sealIndex = body.indexOf('firstFrameResidency = await prepareStartupGpuResidency');
  assert.ok(sealIndex >= 0, 'the pool/buffer seal call must exist');
  const barrierIndex = body.indexOf('ownsFirstPictureBarrier');
  assert.ok(barrierIndex >= 0, 'the KHR first-picture barrier must still exist');
  assert.ok(sealIndex > barrierIndex,
    'the seal must run after the barrier decision, not inside it');
  const between = body.slice(barrierIndex, sealIndex)
    .split('\n').map((line) => line.replace(/\/\/.*/, '')).join('\n');
  assert.doesNotMatch(between, /PREPARE_BUDGET_MS/,
    'no prepare-budget gate may sit between the barrier decision and the seal');
});

// Sector jumps publish pool chunks inside liveSectorGpuAdmission while cook.buffers stays
// skipped for the run70 TDR. Without a seal those chunks first upload inside a presented
// post-jump bloomScene — the same brick class, at every sector arrival.
test('the jump cook seals unstamped instance pools inside its admission window', () => {
  assert.match(RENDERER_SOURCE, /state\.render\.runArrivalMaterialization = createSectorEnterMaterializer\.call\(/);
  const source = readFileSync(new URL('../src/render/residencyManager.js', import.meta.url), 'utf8');
  const jumpStart = source.indexOf('export function createSectorEnterMaterializer(');
  assert.ok(jumpStart >= 0, 'the jump cook must exist');
  const body = source.slice(jumpStart).split(/\nexport function /)[0];
  assert.match(body, /collectUnresidentInstancedDrawables\(scene\)/,
    'the jump cook must collect the unstamped instanced set');
  assert.match(body, /prepareStartupGpuResidency\(renderer, unresidentPools/,
    'the jump cook must upload only the unresident pools, not re-run the full buffer pass');
  assert.match(body, /jump\.instancePoolSeal/,
    'the jump seal must land in the cook ledger');
  const sealIndex = body.indexOf('collectUnresidentInstancedDrawables(scene)');
  const flagReset = body.indexOf("state.render.liveSectorGpuAdmission = false");
  assert.ok(sealIndex >= 0 && flagReset > sealIndex,
    'the seal must run while liveSectorGpuAdmission is still true');
});

// Compile and touch consume programSubjects front-to-back under one shared budget, and a
// timed-out pass used to leave first-picture leaves unwarmed in census order — their first
// draws then created D3D11 pipeline state inside early presented frames (~78–155 ms bloomScene
// residuals after the 772 ms link brick closed). Order the list by the opening submission plan
// so a capped pass warms exactly the leaves the first frames will draw.
test('the cook warms first-picture subjects before beyond-runway subjects', () => {
  const cookStart = RENDERER_SOURCE.indexOf('state.render.cookLiveSceneGpu = async');
  assert.ok(cookStart >= 0, 'the live cook must exist');
  const unitsIndex = RENDERER_SOURCE.indexOf('const units = {', cookStart);
  assert.ok(unitsIndex >= 0, 'the cook admission units must exist');
  const compileLoopIndex = RENDERER_SOURCE.indexOf('openingColorCompileUnit(units.programSubjects, index)', unitsIndex);
  assert.ok(compileLoopIndex > unitsIndex, 'the compile cohort loop must exist');
  const between = RENDERER_SOURCE.slice(unitsIndex, compileLoopIndex);
  assert.match(between, /openingSubjects\.map\(\(subject, index\) => \[subject, index\]\)/,
    'the ordering key must come from the first-picture census order');
  assert.match(between, /units\.programSubjects\.sort\(/,
    'programSubjects must be sorted before the compile and touch loops consume it');
  const touchLoopIndex = RENDERER_SOURCE.indexOf('const subject = units.programSubjects[index];', compileLoopIndex);
  assert.ok(touchLoopIndex > compileLoopIndex, 'the touch loop must consume the same ordered list');
  const cohort = RENDERER_SOURCE.slice(compileLoopIndex, touchLoopIndex);
  assert.match(cohort, /subject: units\.programSubjects\[index\], end: index \+ 1/,
    'single-subject compile must use the same ordered list');
  assert.match(cohort, /index = end;/, 'the compile cohort must advance to the next ordered subject');
});

// compile() never uploads vertex buffers: a live-built mesh with unuploaded geometry used to
// attach drawable-immediately and pay its upload inside the presented bloomScene (the 129 ms
// multi-primitive structure brick). Shared cached geometries carry the stamp from their first
// admission, so only meshes that would pay a real upload report unready.
test('hasUnresidentGeometry reports only meshes that would upload inside a presented pass', () => {
  const shared = new THREE.BoxGeometry();
  shared.userData.spacefaceGpuResident = true;
  const fresh = new THREE.BoxGeometry();
  const stamped = new THREE.Group();
  stamped.add(new THREE.Mesh(shared), new THREE.Mesh(shared));
  const unready = new THREE.Group();
  unready.add(new THREE.Mesh(shared), new THREE.Mesh(fresh));
  assert.equal(hasUnresidentGeometry(stamped), false,
    'a mesh built entirely from stamped shared geometry must stay instantly drawable');
  assert.equal(hasUnresidentGeometry(unready), true,
    'one unuploaded leaf geometry makes the whole build unready');
  assert.equal(hasUnresidentGeometry(new THREE.Mesh(fresh)), true,
    'a bare unstamped mesh reports unready');
  assert.equal(hasUnresidentGeometry(new THREE.Group()), false,
    'a geometry-less group has nothing to upload');
});

test('detached package pools can prepare capacity before their first live matrix version', () => {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 3);
  mesh.geometry.userData.spacefaceGpuResident = true;
  mesh.userData.spacefacePackageAdmissionPending = true;
  mesh.count = 0;
  const opts = { allowPendingInstanceUpdates: true };
  assert.equal(hasUnresidentGeometry(mesh, opts), true, 'an unproved buffer capacity still needs upload');
  stampInstanceResidency(mesh);
  mesh.instanceMatrix.needsUpdate = true;
  assert.equal(hasUnresidentGeometry(mesh), true);
  assert.equal(hasUnresidentGeometry(mesh, opts), false);
  new THREE.Scene().add(mesh);
  assert.equal(hasUnresidentGeometry(mesh, opts), true, 'a published pool owns its active version');
});

// The build queue used to flag geometryPending only for first-flight asteroids and payloads —
// every other live build attached drawable-immediately, and a multi-primitive structure's ~24
// unstamped leaves paid 129 ms inside one bloomScene. Any live build with unuploaded geometry
// must hold the same latch until the per-entity residency queue stamps it.
test('live mesh builds hold unready geometry behind the residency latch', () => {
  const buildStart = RENDERER_SOURCE.indexOf('const m = this.vf.build(e);');
  assert.ok(buildStart >= 0, 'the live mesh build must exist');
  const body = RENDERER_SOURCE.slice(buildStart, buildStart + 4000);
  const flagIndex = body.indexOf('.geometryPending = true');
  assert.ok(flagIndex >= 0, 'the pending latch must still be armed');
  const before = body.slice(0, flagIndex);
  assert.match(before, /hasUnresidentGeometry\(m\)/,
    'the latch must test the build for unuploaded geometry, not just its entity type');
  assert.match(before, /mode === 'flight'/,
    'the live-build latch must be scoped to flight — loading builds are sealed by the census');
});

// getLoadSession(state).picture.plan is null at cook time on KHR runners (the warmup never
// publishes there; prepareOpeningGpuResources self-builds into a local) and stale on jump
// cooks (it is the opening picture, not the arrival picture). The cook must census the
// picture itself rather than read the stored manifest.
test('the cook censuses the presented picture instead of reading the stored opening plan', () => {
  const cookStart = RENDERER_SOURCE.indexOf('state.render.cookLiveSceneGpu = async');
  assert.ok(cookStart >= 0, 'the live cook must exist');
  const unitsIndex = RENDERER_SOURCE.indexOf('const units = {', cookStart);
  assert.ok(unitsIndex > cookStart, 'the cook admission units must exist');
  const between = RENDERER_SOURCE.slice(cookStart, unitsIndex);
  assert.match(between, /buildOpeningSubmissionPlanSteps\.call\(this\)/,
    'the cook must census the picture it is about to present');
  assert.doesNotMatch(between, /state\.render\.openingSubmissionPlan/,
    'the cook must not depend on the stored opening manifest');
});

// A per-item yield to the next present cost one frame per texture and per geometry batch —
// a 20-map hull waited ~20 presents hidden behind the pending latch. Flight residency slices
// several small uploads into one frame gap instead.
test('flight GPU residency admission slices yields instead of yielding per item', () => {
  const trackerStart = RENDERER_SOURCE.indexOf('const gpuResidencyAdmissions = createGpuResidencyAdmissionTracker(');
  assert.ok(trackerStart >= 0, 'the GPU residency admission tracker must exist');
  const tracker = RENDERER_SOURCE.slice(trackerStart, trackerStart + 2600);
  assert.match(tracker, /createSlicedYield\(/,
    'the residency lane must share one frame gap across several small uploads');
  assert.match(tracker, /sliceMs:\s*unSliced\s*\?\s*Number\.POSITIVE_INFINITY\s*:\s*ADMISSION_SLICE_TARGET_MS/,
    'the slice window stays at the admission slice target; the on-glass burst yields on ledger spend, not a per-item present');
});

// Exact plan leaves and declared first-flight pools seal the first picture. Other authored roots
// and later-use pools stay with their own admission owners instead of blocking this census.
test('the first-frame census seals plan-owned resources on a sliced yield', () => {
  const censusCall = RENDERER_SOURCE.indexOf(
    'firstFrameResidency = await prepareStartupGpuResidency(renderer, firstPictureResidencySubjects, {');
  assert.ok(censusCall >= 0, 'the end-of-cook plan-owned seal must exist');
  const block = RENDERER_SOURCE.slice(censusCall, censusCall + 700);
  assert.match(block, /yieldToMain:\s*createSlicedYield\(yieldToBrowser/,
    'the seal must share a frame gap across items instead of yielding per item');
  assert.match(RENDERER_SOURCE.slice(censusCall - 500, censusCall),
    /collectOpeningResidencySubjects\(firstPicturePlan\)/,
    'the seal must use the exact first-picture and declared pool refs');
  assert.match(RENDERER_SOURCE.slice(censusCall, censusCall + 1800),
    /exact opening admission and first-flight cook own residency/,
    'a not-yet-captured plan must leave work with the later required owners');
  const planCall = RENDERER_SOURCE.indexOf(
    'prepareStartupGpuResidency(renderer, openingResidencySubjects');
  assert.ok(planCall >= 0, 'the opening-plan residency pass must exist');
  const planBlock = RENDERER_SOURCE.slice(planCall, planCall + 700);
  assert.match(planBlock, /yieldToMain:\s*createSlicedYield\(yieldToBrowser/,
    'the opening-plan residency pass slices the same way');
});

// A latched root is invisible until admitted, so it is deadline work. Ambient roots retain the
// explicit lane, while the urgent queue carries its classification into the renderer port instead
// of silently joining that ambient cohort.
test('latched geometry roots preserve urgent versus ambient compile lanes', () => {
  const queueStart = RENDERER_SOURCE.indexOf('this._liveGeometryAdmissions = createLiveGeometryAdmissionQueue({');
  assert.ok(queueStart >= 0, 'the live geometry admission queue must exist');
  const queueBlock = RENDERER_SOURCE.slice(queueStart, queueStart + 2600);
  assert.match(queueBlock, /compile:\s*\(root,\s*options\s*=\s*\{\}\)\s*=>\s*\{[\s\S]*?state\.render\.compileObjectPipelines\(/,
    'live geometry must pass lane options into the renderer compile port');
  assert.match(queueBlock, /options\.urgent\s*===\s*true/,
    'the urgent lane must select the urgent renderer admission');
  assert.match(queueBlock, /explicit:\s*true/,
    'ambient roots must retain the explicit sliced admission lane');
  const admitStart = RENDERER_SOURCE.indexOf('const admitSubjectPipelines = (subject');
  assert.ok(admitStart >= 0, 'the subject admission must exist');
  const admitEnd = RENDERER_SOURCE.indexOf('state.render.compileObjectPipelines =', admitStart);
  assert.ok(admitEnd > admitStart, 'the compile port follows the subject admission');
  const admitBlock = RENDERER_SOURCE.slice(admitStart, admitEnd);
  assert.match(admitBlock, /compilePipelineSubject\(\s*pipelineAdmissions,\s*subject,\s*admissionOptions,\s*urgent,?\s*\)/,
    'the admission must route compiles through the explicit/urgent helper');
  const routeStart = RENDERER_SOURCE.indexOf('export function compilePipelineSubject(tracker, subject');
  assert.ok(routeStart >= 0, 'the compile routing helper must exist');
  const routeBlock = RENDERER_SOURCE.slice(routeStart, routeStart + 700);
  assert.match(routeBlock, /explicit === true\)\s*return tracker\.compileExplicit\(subject,\s*options\)/,
    'the explicit flag must route to compileExplicit, not the quiet-window queue');
});

// One root per present is the GPU-pacing contract; WHICH root drains next is a deadline choice.
// A hull crossing the screen edge must not sit behind a background prop that merely enqueued
// first — the queue re-grades the pending set on every pick by explicit focus then
// predicted time-to-glass.
test('the live geometry admission queue drains nearest-deadline-first', () => {
  const queueStart = RENDERER_SOURCE.indexOf('this._liveGeometryAdmissions = createLiveGeometryAdmissionQueue({');
  assert.ok(queueStart >= 0, 'the live geometry admission queue must exist');
  const queueBlock = RENDERER_SOURCE.slice(queueStart, queueStart + 3800);
  assert.match(queueBlock, /priorityOf:\s*\(entity/,
    'the queue must grade pending roots instead of draining strict FIFO');
  assert.match(queueBlock, /entityIsExplicitRenderFocus\(entity, state\)/,
    'explicit focus (player, target, forced roots) must outrank every deadline');
  assert.match(queueBlock, /entityTimeToGlassSeconds\(entity, env, state/,
    'ordinary roots must be graded by predicted time-to-glass');
  const queueSource = readFileSync(new URL('../src/render/residencyManager.js', import.meta.url), 'utf8');
  assert.match(queueSource, /priorityOf/,
    'the queue itself must accept a grading function');
  assert.match(queueSource, /pending\.splice\(pending\.indexOf\(best\), 1\)/,
    'each drain round must pick the best pending entry, not the oldest');
  // D231 / F-LOAD-05: priorityOf keeps a default env arg, so dropping the renderer's
  // priorityContext wiring would silently fall back to one renderAdmissionEnv per entry per pick.
  assert.match(queueBlock, /priorityContext:\s*\(\)\s*=>\s*renderAdmissionEnv\(state\)/,
    'the renderer must hand the queue its pick-stable admission env once per pick');
  assert.match(queueBlock, /priorityOf:\s*\(entity, root, env\b/,
    'priorityOf must take the per-pick env the queue passes as its third argument');
});

// Within each build tier the drain used to be FIFO, so collection order — not the deadline —
// decided which of several same-tier candidates spent the bounded per-frame build budget.
test('mesh build candidates drain nearest-deadline-first inside each tier', () => {
  const pollStart = RENDERER_SOURCE.indexOf('_reconcileMeshResidencySteps() {');
  assert.ok(pollStart >= 0, 'the residency poll must exist');
  const drainIndex = pollStart + RENDERER_SOURCE.slice(pollStart)
    .search(/stats\.built = (?:typeof this\._drainMeshBuildQueueSteps === 'function'|this\._drainMeshBuildQueue)/);
  assert.ok(drainIndex > pollStart, 'the poll must drain builds after enqueueing');
  const between = RENDERER_SOURCE.slice(pollStart, drainIndex);
  assert.match(between, /tGlass\(a\) - tGlass\(b\)/,
    'each tier must be sorted by predicted time-to-glass before enqueue');
  const reconcileStart = RENDERER_SOURCE.search(/enqueueMissingMeshBuildsSteps\(\r?\n\s+presentationList/);
  assert.ok(reconcileStart >= 0, 'the full reconcile enqueue must exist');
  const reconcileCall = RENDERER_SOURCE.slice(reconcileStart, reconcileStart + 900);
  assert.match(reconcileCall, /\(entity\) => tGlass\(entity\)/,
    'the full reconcile must pass the same deadline ordering');
});

// Enqueue order is captured once; an entity admitted at the prefetch rim can still accelerate
// toward the glass while older far entries sit ahead of it. The poll must re-hoist already-queued
// ids whose deadline moved inside the urgent window, not only sort new candidates.
test('the poll re-hoists queued builds whose deadline moved inside the urgent window', () => {
  const pollStart = RENDERER_SOURCE.indexOf('_reconcileMeshResidencySteps() {');
  assert.ok(pollStart >= 0, 'the residency poll must exist');
  const drainIndex = pollStart + RENDERER_SOURCE.slice(pollStart)
    .search(/stats\.built = (?:typeof this\._drainMeshBuildQueueSteps === 'function'|this\._drainMeshBuildQueue)/);
  assert.ok(drainIndex > pollStart, 'the poll must drain builds after enqueueing');
  const between = RENDERER_SOURCE.slice(pollStart, drainIndex);
  assert.match(between, /liveQueue\.length = liveHead/,
    'the already-queued tail must be repartitioned, not just newly enqueued candidates');
  assert.match(between, /liveQueue\.push\(id\)/,
    'the repartitioned tail must write classified survivors back at the live queue head');
  assert.match(between, /seconds <= TABLE_BUILD_URGENT_SECONDS/,
    'the hoist must re-grade on fresh verdicts at the same urgent deadline as the enqueue tiers');
  assert.match(between, /urgentNow\.sort\(\(a, b\) => a\.seconds - b\.seconds\)/,
    'the urgent prefix must drain nearest-deadline-first, not enqueue FIFO');
});

// The exempt set only changes on sim ticks and spawn events; a full entity scan every display
// frame is wasted work through the whole 20 s first-flight hold — the busiest window the game
// has. The first frame of the hold still collects immediately.
test('the first-flight hold collects the exempt build set on a cadence, not every frame', () => {
  const holdStart = RENDERER_SOURCE.indexOf('if (holdFirstFlightStreaming(owner.state)) {');
  assert.ok(holdStart >= 0, 'the first-flight streaming hold must exist');
  const holdEnd = RENDERER_SOURCE.indexOf("return 'held-first-flight';", holdStart);
  assert.ok(holdEnd > holdStart, 'the hold branch must return');
  const holdBlock = RENDERER_SOURCE.slice(holdStart, holdEnd);
  assert.match(holdBlock, /_holdExemptCollectS\s*<=\s*0/,
    'the exempt collection must be gated on a countdown');
  assert.match(holdBlock, /HOLD_EXEMPT_COLLECT_SECONDS/,
    'the cadence must be a named constant, not a magic number');
  const afterHold = RENDERER_SOURCE.slice(holdEnd, holdEnd + 300);
  assert.match(afterHold, /_holdExemptCollectS\s*=\s*0/,
    'the cadence must reset when the hold releases so the next hold starts fresh');
});

test('residency batches skip the program compile unit once the shared raw proxy program is linked', async () => {
  // The residency proxy is a RawShaderMaterial: three's program cache key for a raw material is only
  // its shader source + defines, so mesh/instanced/points proxies all share one program. After the
  // first batch links it, a per-batch compile unit is a serial round trip with nothing to compile.
  const subjects = [
    ...Array.from({ length: 4 }, () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())),
    new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2),
    new THREE.Points(new THREE.SphereGeometry(1, 4, 3), new THREE.PointsMaterial()),
  ];
  const materialProperties = new Map();
  const units = [];
  const harness = createRendererHarness({
    render({ scene, renderer }) {
      units.push('draw');
      for (const proxy of scene.children) {
        assert.equal(proxy.material.isRawShaderMaterial, true);
        materialProperties.set(proxy.material, { programs: new Map([['raw', {}]]), currentProgram: {} });
      }
      renderer.info.memory.geometries += scene.children.length;
    },
  });
  harness.renderer.properties = { get: (material) => materialProperties.get(material) || {} };
  harness.renderer.compileAsync = async () => { units.push('compile'); };
  // The skip is the serial route's (no KHR_parallel_shader_compile); see startup-residency-khr-link-wait.
  const serialGl = { finish() {}, isContextLost: () => false, getExtension: () => null };
  harness.renderer.getContext = () => serialGl;
  harness.renderer.extensions = { get: () => null };

  const result = await prepareStartupGeometryResidency(harness.renderer, subjects, {
    geometryBatchDrawables: 2,
    geometryBatchBytes: Number.MAX_SAFE_INTEGER,
    paceQueue: async () => {},
    yieldToMain: async () => {},
  });

  assert.equal(result.batches.length, 3);
  assert.deepEqual(units, ['compile', 'draw', 'draw', 'draw'],
    'only the first batch pays the compile unit; later batches draw on the linked program');
});

test('opening policy preserves geometry batches and the composition settle on every route', async () => {
  const { openingLoadPolicy } = await import('../src/render/openingLoadPolicy.js');
  for (const shouldAwaitGpuCook of [true, false]) {
    for (const mode of ['loading', 'flight', 'restore']) {
      const policy = openingLoadPolicy({ shouldAwaitGpuCook, mode });
      const subjects = Array.from({ length: 35 }, () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
      const draws = [];
      const harness = createRendererHarness({ render({ scene }) { draws.push(scene.children.length); } });
      const result = await prepareStartupGeometryResidency(harness.renderer, subjects, {
        geometryBatchDrawables: policy.geometryBatchDrawables,
        paceQueue: async () => {}, yieldToMain: async () => {},
      });
      const expected = !shouldAwaitGpuCook && mode === 'loading' ? [32, 3] : [...Array(8).fill(4), 3];
      assert.deepEqual(draws, expected, policy.routeName);
      assert.equal(result.batches.length, expected.length);
      assert.equal(policy.compositionSettleMs, 12000);
    }
  }
  // The harness above owns batching behavior; these narrow assertions pin the actual caller wiring.
  const start = RENDERER_SOURCE.indexOf('state.render.prepareLiveSectorBeforeFlight = async');
  const end = RENDERER_SOURCE.indexOf('state.render.cookLiveSceneGpu = async', start);
  const preflight = RENDERER_SOURCE.slice(start, end);
  assert.match(preflight, /const residencyPolicy = \(\) => openingLoadPolicy\(/);
  assert.match(preflight, /timeoutMs: loadPolicy\.compositionSettleMs/);
  assert.match(preflight, /warmResidency = await prepareStartupGeometryResidency\(renderer, warmRoots, \{\s*geometryBatchDrawables: residencyPolicy\(\)\.geometryBatchDrawables,/);
  assert.match(preflight, /const firstPicturePlan = getLoadSession\(state\)\.picture\.plan;[\s\S]*?collectOpeningResidencySubjects\(firstPicturePlan\)[\s\S]*?firstFrameResidency = await prepareStartupGpuResidency\(renderer, firstPictureResidencySubjects, \{\s*geometryBatchDrawables: residencyPolicy\(\)\.geometryBatchDrawables,/);
});

test('a silent initTexture miss cannot publish a required static map or poison retry', async () => {
  const { renderer } = createRendererHarness();
  const gl = { isContextLost: () => false };
  renderer.getContext = () => gl;
  renderer.properties = new WeakMap();
  const texture = new THREE.Texture({ width: 8, height: 8 });
  texture.name = 'pelican-paint';
  texture.needsUpdate = true;
  const prepare = () => prepareStartupGpuResidency(renderer, [texture], {
    includeGeometry: false, adoptCurrentTextureUploads: true, yieldToMain: async () => {},
  });
  renderer.initTexture = () => {};
  await assert.rejects(prepare(), /pelican-paint.*not-uploaded/);
  assert.equal(textureGpuResident(texture, renderer), false);
  renderer.initTexture = map => renderer.properties.set(map, {
    __webglTexture: {}, __version: map.version,
  });
  assert.equal((await prepare()).uploads.length, 1);
  assert.equal(textureGpuResident(texture, renderer), true);
});
