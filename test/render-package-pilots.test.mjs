import { stageLoadSession } from '../src/core/loadSession.js';
import test from 'node:test';
import { readCookedPlace } from '../scripts/lib/cookedPlaces.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { build, transform } from 'esbuild';

import * as THREE from 'three';
import * as RetailTHREE from '../vendor/three.module.js';
import { applyAuthoredMaterialProfile } from '../src/render/authoredMaterialProfiles.js';
import { markPlowRim } from '../src/render/forceLanguage/plowRim.js';
import { render } from '../src/render/renderer.js';
import { beginRenderEntityFrame, classifyRenderEntity, createRenderEntityFrame, endRenderEntityFrame } from '../src/render/renderEntityFrame.js';
import { createUnreadyDrawableGuard, admitOpeningPicture, retireScenePipelineReadinessPrograms } from '../src/render/pipelineReadiness.js';

import {
  derivePilotSemanticManifest,
  parseRenderPackagePilotArgs,
  validateSharedKtx2Hashes,
} from '../scripts/build-render-package-pilots.mjs';
import { sceneFromGlbJson } from '../scripts/lib/renderPackageRuntimeTable.mjs';
import { validateShipPackageAgainstDefinition } from '../scripts/lib/renderPackageCompiler.mjs';
import { SHIPS, shipDefinitionFor, shipDefinitionForPackageFile } from '../src/data/ships.js';
import {
  deriveAuthoredRuntimeTable,
  prepareRenderPackageBlueprint,
} from '../src/render/assetLoader.js';
import {
  buildAuthoredPlaceProp,
  createFoundryFlightPreparationEntity,
  disposePreparedAuthoredBoundary,
  describeFoundryFlightStock,
  disposeRejectedFoundryFlightBoundary,
  dumpAuthoredInstancePoolState,
  inspectAuthoredBoundaryRegistrations,
  getFlightRootTemplateCacheDiagnostics,
  invalidatePartsLibraryCaches,
  parkFoundryFlightBoundary,
  pendingAuthoredInstancePoolPromotions,
  reconcileFoundryFlightBoundaries,
  preloadAuthoredPartLibrary,
  prepareAuthoredInstancePoolsForContextLoss,
  prepareAuthoredVisualPipelines,
  publishPreparedAuthoredBoundary,
  syncAuthoredInstancePools,
  stageFoundryFlightBoundary,
  takeFoundryFlightBoundary,
  upgradeAuthoredPlaceBoundaryForProbe,
  visitAuthoredInstancePoolOwnerSlots,
  wrapShipWithAuthoredParts,
} from '../src/render/partsLibrary.js';
import { makeSwarmStockVisualSpec, representativeCombatRecipeForEntity } from '../src/runtime/representativeCombatActors.js';
import { bindAuthoredMotion, validateMotionBank } from '../src/contracts/motionBank.js';
import { attachAuthoredMotionDriver, authoredMotionControllersFor } from '../src/render/authoredMotion.js';
import { createDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';
import { createInstancedSpriteBuckets } from '../src/render/combat/instancedSpritePool.js';
import { detachStaleWebGlDisposeListeners } from '../src/render/contextResourceLifecycle.js';
import { freezeStaticChildMatrices } from '../src/render/staticChildMatrices.js';
import { touchSubjectOnExactTarget } from '../src/render/residencyManager.js';
import { assetIndexEntries, lookupAsset } from '../src/render/assetIndex.js';

test('render-package pilot builder keeps external KTX2 opt-in and scopes candidate outputs', () => {
  assert.deepEqual(parseRenderPackagePilotArgs(['--externalize-ktx2', '--only=kestrel,atlas-production-v1', '--output-root=.devshots/candidate']), {
    check: false,
    externalizeKtx2: true,
    outputRoot: '.devshots/candidate',
    onlyKeys: ['kestrel', 'atlas-production-v1'],
  });
  assert.equal(parseRenderPackagePilotArgs([]).externalizeKtx2, false, 'normal compiler output remains embedded');
  assert.throws(() => parseRenderPackagePilotArgs(['--externalize-ktx2=no']), /Unknown render-package pilot option/);
  assert.deepEqual(parseRenderPackagePilotArgs([
    '--manifest=.devshots/pilots.json', '--only=kestrel', '--output-root=.devshots/candidate', '--check',
  ]), {
    check: true,
    externalizeKtx2: false,
    outputRoot: '.devshots/candidate',
    manifestPath: '.devshots/pilots.json',
    onlyKeys: ['kestrel'],
  });
});

test('manifest KTX2 policy is optional, exact, lowercase, sorted, and unique', () => {
  const a = 'a'.repeat(64), b = 'b'.repeat(64);
  assert.equal(validateSharedKtx2Hashes({ key: 'plain' }), null, 'old pilots retain embedded output');
  assert.deepEqual(validateSharedKtx2Hashes({ key: 'shared', sharedKtx2Hashes: [a, b] }), [a, b]);
  assert.throws(() => validateSharedKtx2Hashes({ key: 'empty', sharedKtx2Hashes: [] }), /non-empty sorted array/);
  assert.throws(() => validateSharedKtx2Hashes({ key: 'upper', sharedKtx2Hashes: ['A'.repeat(64)] }), /lowercase SHA-256/);
  assert.throws(() => validateSharedKtx2Hashes({ key: 'unsorted', sharedKtx2Hashes: [b, a] }), /sorted and unique/);
  assert.throws(() => validateSharedKtx2Hashes({ key: 'duplicate', sharedKtx2Hashes: [a, a] }), /sorted and unique/);
});

if (!globalThis.document) {
  globalThis.document = {
    createElement(tag) {
      if (tag !== 'canvas') return { style: {}, appendChild() {}, addEventListener() {} };
      const context = {
        canvas: { width: 256, height: 256 },
        fillRect() {}, strokeRect() {}, clearRect() {}, fillText() {}, strokeText() {},
        save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, setTransform() {},
        beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, rect() {},
        bezierCurveTo() {}, quadraticCurveTo() {}, fill() {}, stroke() {}, drawImage() {},
        createLinearGradient() { return { addColorStop() {} }; },
        createRadialGradient() { return { addColorStop() {} }; },
        createImageData(width, height) {
          return { data: new Uint8ClampedArray(width * height * 4), width, height };
        },
        getImageData(_x, _y, width, height) {
          return { data: new Uint8ClampedArray(width * height * 4), width, height };
        },
        putImageData() {},
        measureText() { return { width: 10 }; },
        fillStyle: '', strokeStyle: '', font: '', lineWidth: 1, globalAlpha: 1,
      };
      return {
        width: 256,
        height: 256,
        style: {},
        addEventListener() {},
        getContext: () => context,
      };
    },
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

let minifiedThreeRendererModulePromise = null;

function createEventCanvas() {
  const listeners = new Map();
  return {
    width: 4,
    height: 4,
    style: {},
    addEventListener(type, listener) {
      let bucket = listeners.get(type);
      if (!bucket) listeners.set(type, (bucket = new Set()));
      bucket.add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    setAttribute() {},
    emit(type, event = {}) {
      for (const listener of [...(listeners.get(type) || [])]) listener.call(this, event);
    },
  };
}

function createDeterministicWebGl2Context(canvas, activeAttributes = []) {
  let nextConstant = 1;
  const constants = new Map([['SAMPLER_2D', 0x8b5e]]);
  const namesByConstant = new Map([[0x8b5e, 'SAMPLER_2D']]);
  const constant = (name) => {
    if (!constants.has(name)) {
      while (namesByConstant.has(nextConstant)) nextConstant++;
      constants.set(name, nextConstant);
      namesByConstant.set(nextConstant, name);
      nextConstant++;
    }
    return constants.get(name);
  };
  const parameterValues = {
    ALIASED_LINE_WIDTH_RANGE: new Float32Array([1, 1]),
    ALIASED_POINT_SIZE_RANGE: new Float32Array([1, 64]),
    IMPLEMENTATION_COLOR_READ_FORMAT: 0x1908,
    IMPLEMENTATION_COLOR_READ_TYPE: 0x1401,
    MAX_COMBINED_TEXTURE_IMAGE_UNITS: 32,
    MAX_CUBE_MAP_TEXTURE_SIZE: 4096,
    MAX_FRAGMENT_UNIFORM_VECTORS: 1024,
    MAX_SAMPLES: 4,
    MAX_TEXTURE_IMAGE_UNITS: 16,
    MAX_TEXTURE_SIZE: 4096,
    MAX_UNIFORM_BUFFER_BINDINGS: 24,
    MAX_VARYING_VECTORS: 16,
    MAX_VERTEX_ATTRIBS: 16,
    MAX_VERTEX_TEXTURE_IMAGE_UNITS: 16,
    MAX_VERTEX_UNIFORM_VECTORS: 1024,
    RENDERER: 'SpaceFace deterministic WebGL2 probe',
    SHADING_LANGUAGE_VERSION: 'WebGL GLSL ES 3.00 deterministic',
    VENDOR: 'SpaceFace',
    VERSION: 'WebGL 2.0 deterministic',
  };
  const context = {
    canvas,
    drawingBufferHeight: canvas.height,
    drawingBufferWidth: canvas.width,
    checkFramebufferStatus: () => constant('FRAMEBUFFER_COMPLETE'),
    clientWaitSync: () => constant('CONDITION_SATISFIED'),
    createBuffer: () => ({}),
    createFramebuffer: () => ({}),
    createProgram: () => ({}),
    createQuery: () => ({}),
    createRenderbuffer: () => ({}),
    createSampler: () => ({}),
    createShader: () => ({}),
    createTexture: () => ({}),
    createVertexArray: () => ({}),
    fenceSync: () => ({}),
    getActiveAttrib: (_program, index) => activeAttributes[index],
    getActiveUniform: () => ({ name: 'map', type: 0x8b5e, size: 1 }),
    getAttribLocation: (_program, name) => activeAttributes.find((attribute) => attribute.name === name).location,
    getContextAttributes: () => ({
      alpha: true,
      antialias: false,
      depth: true,
      failIfMajorPerformanceCaveat: false,
      powerPreference: 'default',
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      stencil: false,
    }),
    getError: () => constant('NO_ERROR'),
    getExtension: () => null,
    getParameter(value) {
      return parameterValues[namesByConstant.get(value)] ?? 0;
    },
    getProgramInfoLog: () => '',
    getProgramParameter(_program, value) {
      const name = namesByConstant.get(value);
      if (name === 'ACTIVE_ATTRIBUTES') return activeAttributes.length;
      if (name === 'ACTIVE_UNIFORMS') return 1;
      if (name === 'LINK_STATUS' || name === 'VALIDATE_STATUS') return true;
      return true;
    },
    getQueryParameter: () => true,
    getShaderInfoLog: () => '',
    getShaderParameter: () => true,
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMax: 127, rangeMin: 127 }),
    getSupportedExtensions: () => [],
    getUniformLocation: () => ({}),
    isContextLost: () => false,
  };
  return new Proxy(context, {
    get(target, property) {
      if (property in target) return target[property];
      if (typeof property === 'string' && /^[A-Z0-9_]+$/.test(property)) return constant(property);
      if (typeof property === 'string') {
        const noop = () => {};
        target[property] = noop;
        return noop;
      }
      return undefined;
    },
  });
}

test('retail Three keeps warm vertex bindings and rebinds changed buffers', () => {
  const canvas = createEventCanvas();
  const activeAttributes = [
    { name: 'position', location: 0 },
    { name: 'normal', location: 1 },
    { name: 'instanceMatrix', location: 2 },
    { name: 'instanceColor', location: 6 },
    { name: 'inactiveAttribute', location: -1 },
  ];
  const context = createDeterministicWebGl2Context(canvas, activeAttributes);
  for (const attribute of activeAttributes) {
    attribute.type = attribute.name === 'instanceMatrix' ? context.FLOAT_MAT4 : context.FLOAT_VEC3;
  }
  const bindings = [];
  let indexBinds = 0;
  let uploads = 0;
  context.vertexAttribPointer = (location) => bindings.push(location);
  context.bindBuffer = (target) => {
    if (target === context.ELEMENT_ARRAY_BUFFER) indexBinds++;
  };
  context.bufferSubData = () => uploads++;
  const renderer = new RetailTHREE.WebGLRenderer({ canvas, context });
  const geometry = new THREE.BufferGeometry();
  const makePosition = () => new THREE.Float32BufferAttribute([
    -0.5, -0.5, 0, 0.5, -0.5, 0, 0, 0.5, 0,
  ], 3);
  const makeNormals = () => new THREE.InterleavedBuffer(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3);
  const normals = new THREE.InterleavedBufferAttribute(makeNormals(), 3, 0);
  geometry.setAttribute('position', makePosition());
  geometry.setAttribute('normal', normals);
  geometry.setIndex([0, 1, 2]);

  const material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.InstancedMesh(geometry, material, 1);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 10);
  camera.position.z = 2;
  scene.add(mesh);

  function draw(expectedBindings, expectedIndexBinds, expectedUploads = 0) {
    bindings.length = 0;
    indexBinds = 0;
    uploads = 0;
    renderer.render(scene, camera);
    assert.equal(renderer.info.render.calls, 1);
    assert.deepEqual(bindings, expectedBindings);
    assert.equal(indexBinds, expectedIndexBinds);
    assert.equal(uploads, expectedUploads);
  }

  const allLocations = [0, 1, 2, 3, 4, 5, 6];
  draw(allLocations, 2);
  draw([], 0);
  geometry.setAttribute('inactiveAttribute', makePosition());
  draw([], 0);
  normals.data.needsUpdate = true;
  draw([], 0, 1);
  normals.data = makeNormals();
  draw(allLocations, 1);
  geometry.setAttribute('position', makePosition());
  draw(allLocations, 1);
  mesh.instanceMatrix = mesh.instanceMatrix.clone();
  mesh.instanceColor = mesh.instanceColor.clone();
  draw(allLocations, 1);
  geometry.setIndex([2, 1, 0]);
  draw(allLocations, 2);
  draw([], 0);
  renderer.resetState();
  draw(allLocations, 1);
  draw([], 0);

  mesh.dispose();
  geometry.dispose();
  material.dispose();
  renderer.dispose();
});

test('retail Three refreshes shared environment rotations on Euler edits and cube handedness changes', () => {
  const canvas = createEventCanvas();
  const renderer = new RetailTHREE.WebGLRenderer({ canvas, context: createDeterministicWebGl2Context(canvas) });
  const geometry = new RetailTHREE.PlaneGeometry();
  const scene = new RetailTHREE.Scene(), camera = new RetailTHREE.PerspectiveCamera();
  const cube = new RetailTHREE.CubeTexture();
  const materials = [new RetailTHREE.MeshBasicMaterial({ envMap: cube }), new RetailTHREE.MeshPhongMaterial({ envMap: cube })];
  for (const material of materials) scene.add(new RetailTHREE.Mesh(geometry, material));
  camera.position.z = 3;
  const flip = new RetailTHREE.Matrix3().set(-1,0,0, 0,1,0, 0,0,1);
  try {
    for (const [order, rendered] of [['XYZ', false], ['ZYX', false], ['ZYX', true]]) {
      cube.isRenderTargetTexture = rendered;
      for (const material of materials) material.envMapRotation.set(0.2, 0.3, -0.5, order);
      renderer.render(scene, camera);
      for (const material of materials) {
        const basis = new RetailTHREE.Matrix4().makeRotationFromEuler(material.envMapRotation);
        const expected = new RetailTHREE.Matrix3().setFromMatrix4(basis).transpose();
        if (!rendered) expected.premultiply(flip);
        const uniforms = renderer.properties.get(material).uniforms;
        assert.deepEqual(uniforms.envMapRotation.value.elements, expected.elements);
      }
    }
  } finally {
    for (const material of materials) material.dispose();
    geometry.dispose(); cube.dispose(); renderer.dispose();
  }
});

test('retail Three keeps clip-depth ordering for meshes, instance bounds and sprites', () => {
  const canvas = createEventCanvas();
  const renderer = new RetailTHREE.WebGLRenderer({ canvas, context: createDeterministicWebGl2Context(canvas) });
  renderer.setOpaqueSort((a, b) => a.z - b.z);
  renderer.setTransparentSort((a, b) => b.z - a.z);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
  camera.position.set(2, 3, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const material = new THREE.MeshBasicMaterial();
  const spriteMaterial = new THREE.SpriteMaterial();
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.Float32BufferAttribute([0, 0, 0, 2, 0, 0, 0, 2, 0], 3);
  geometry.setAttribute('position', positions);
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, material);
  const instanced = new THREE.InstancedMesh(geometry, material, 1);
  instanced.setMatrixAt(0, new THREE.Matrix4().makeTranslation(4, -3, -6));
  instanced.computeBoundingSphere();
  const sprite = new THREE.Sprite(spriteMaterial);
  const nearSprite = new THREE.Sprite(spriteMaterial);
  mesh.position.set(1, 2, -1);
  mesh.rotation.set(0.4, 1, 0.2);
  mesh.scale.set(2, 0.5, 1.5);
  instanced.position.set(-3, 2, -2);
  sprite.position.set(2, 1, -3);
  nearSprite.position.set(-1, 1, 3);
  for (const object of [mesh, instanced, sprite, nearSprite]) object.frustumCulled = false;
  scene.add(instanced, nearSprite, sprite, mesh);
  // Upload callbacks can change the bounds between frustum rejection and sorting.
  positions.onUpload(() => geometry.boundingSphere.center.set(2, 3, 4));

  const draws = [];
  for (const object of [mesh, instanced, sprite, nearSprite]) object.onBeforeRender = () => draws.push(object);
  const frame = renderer.info.render.frame;
  renderer.render(scene, camera);
  const rendered = renderer.renderLists.get(scene, 0);
  const meshDepth = (object, center) => new THREE.Vector4().copy(center)
    .applyMatrix4(object.matrixWorld).applyMatrix4(projection).z;
  const spriteDepth = (object) => new THREE.Vector4().setFromMatrixPosition(object.matrixWorld)
    .applyMatrix4(projection).z;
  const depthOf = new Map([
    [mesh, meshDepth(mesh, geometry.boundingSphere.center)],
    [instanced, meshDepth(instanced, instanced.boundingSphere.center)],
    [sprite, spriteDepth(sprite)],
    [nearSprite, spriteDepth(nearSprite)],
  ]);
  assert.deepEqual(rendered.opaque.map(({ object }) => object), [mesh, instanced]);
  assert.deepEqual(rendered.transparent.map(({ object }) => object), [sprite, nearSprite]);
  for (const { object, z } of [...rendered.opaque, ...rendered.transparent]) {
    assert.equal(z, depthOf.get(object));
  }
  assert.deepEqual(draws, [mesh, instanced, sprite, nearSprite]);
  // A new frame sees the live hierarchy, including a hidden parent and an emptied pool.
  const parent = new THREE.Group();
  parent.add(mesh);
  parent.visible = false;
  scene.add(parent);
  instanced.count = 0;
  draws.length = 0;
  renderer.render(scene, camera);
  assert.deepEqual(draws, [sprite, nearSprite]);
  parent.visible = true;
  parent.position.x = 2;
  draws.length = 0;
  renderer.render(scene, camera);
  assert.deepEqual(draws, [mesh, sprite, nearSprite]);
  assert.equal(renderer.info.render.frame, frame + 3);
  assert.equal(mesh.matrixWorld.elements[12], mesh.position.x + parent.position.x);
  instanced.dispose();
  geometry.dispose();
  material.dispose();
  spriteMaterial.dispose();
  renderer.dispose();
});

test('retail presented draws preserve ordered passes, material swaps and context recovery', () => {
  const canvas = createEventCanvas();
  const context = createDeterministicWebGl2Context(canvas);
  let links = 0;
  let programOrdinal = 0;
  let activeProgram;
  let activeDraw;
  let drawLog = [];
  context.linkProgram = () => { links++; };
  context.createProgram = () => ({ ordinal: ++programOrdinal });
  context.useProgram = (program) => { activeProgram = program; };
  context.drawElements = () => { drawLog.push([...activeDraw, activeProgram.ordinal]); };
  const renderer = new RetailTHREE.WebGLRenderer({ canvas, context });
  const scene = new RetailTHREE.Scene();
  const camera = new RetailTHREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.z = 5;
  const light = new RetailTHREE.DirectionalLight();
  light.position.z = 4;
  light.castShadow = true;
  light.shadow.mapSize.set(4, 4);
  renderer.shadowMap.enabled = true;
  scene.add(light, light.target);
  const geometry = new RetailTHREE.BoxGeometry();
  const oldMaterial = new RetailTHREE.MeshStandardMaterial();
  const nextMaterial = new RetailTHREE.MeshLambertMaterial();
  const newActorMaterial = new RetailTHREE.MeshBasicMaterial();
  const normalMaterial = new RetailTHREE.MeshNormalMaterial();
  const colorTarget = new RetailTHREE.WebGLRenderTarget(8, 8);
  const normalTarget = new RetailTHREE.WebGLRenderTarget(8, 8);
  const mesh = (name, material, x) => {
    const object = new RetailTHREE.Mesh(geometry, material);
    object.position.x = x;
    object.onBeforeRender = () => { activeDraw = [renderer.__sfGraphNormalPass ? 'normal' : 'color', name]; };
    object.onBeforeShadow = () => { activeDraw = ['shadow', name]; };
    return object;
  };
  const pilot = mesh('pilot', oldMaterial, -1);
  const escort = mesh('escort', oldMaterial, 1);
  const arrival = mesh('arrival', newActorMaterial, 0);
  pilot.userData.authoredAssetState = 'authored';
  arrival.userData.authoredAssetState = 'authored';
  pilot.renderOrder = 1;
  escort.renderOrder = 2;
  arrival.renderOrder = 3;
  pilot.castShadow = true;
  scene.add(pilot, escort);
  let now = 0;
  const queued = [];
  renderer.__sfDrawGuardNow = () => now;
  renderer.userData = { spacefaceQueuePipelineAdmission: object => { queued.push(object); } };
  const guard = createUnreadyDrawableGuard(renderer);
  function frame({ presented = true, mutate, normals = true } = {}) {
    drawLog = [];
    renderer.setRenderTarget(colorTarget);
    if (presented) guard.hide(scene, colorTarget);
    try {
      mutate?.();
      // Flight refreshes shadows on the color pass only.
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
      if (normals) {
        scene.overrideMaterial = normalMaterial;
        renderer.__sfGraphNormalPass = true;
        renderer.setRenderTarget(normalTarget);
        renderer.render(scene, camera);
      }
      return drawLog;
    } finally {
      scene.overrideMaterial = null;
      renderer.__sfGraphNormalPass = false;
      if (presented) guard.restore();
    }
  }

  try {
    frame({ presented: false });
    frame();
    const steady = frame();
    assert.deepEqual(steady.map(([pass, name]) => [pass, name]), [
      ['shadow', 'pilot'], ['color', 'pilot'], ['color', 'escort'], ['normal', 'pilot'], ['normal', 'escort'],
    ]);

    const beforeSwap = links;
    const handback = frame({ mutate: () => { pilot.material = nextMaterial; }, normals: false });
    assert.deepEqual(handback.map(([pass, name]) => [pass, name]), steady.slice(0, 3).map(([pass, name]) => [pass, name]),
      'a pending fit still draws the body in place');
    assert.equal(links, beforeSwap + 1, 'a manifest miss links the correct material once and is counted');
    assert.notEqual(handback[1][2], steady[1][2], 'the draw uses the new correct material, not the old fallback');
    assert.deepEqual(queued, [pilot]);
    frame({ presented: false });
    const fitted = frame();
    assert.equal(fitted.find(([pass, name]) => pass === 'color' && name === 'pilot')[2], handback[1][2]);

    const beforeArrival = links;
    // Add after the scene readiness scan to exercise the real late-draw assertion.
    let refused, released;
    renderer.setRenderTarget(colorTarget);
    guard.hide(scene, colorTarget);
    try {
      scene.add(arrival);
      refused = frame({ presented: false, normals: false });
      assert.equal(refused.some(([, name]) => name === 'arrival'), true,
        'a near body is never blanked while its missed program links');
      assert.equal(links, beforeArrival + 1);
      now = 1600;
      released = frame({ presented: false, normals: false });
    } finally {
      scene.remove(arrival);
      guard.restore();
    }
    assert.equal(released.some(([pass, name]) => pass === 'color' && name === 'arrival'), true);
    assert.equal(renderer.__sfCompileFailOpen | 0, 0, 'there is no delayed fail-open path');
    assert.equal(links, beforeArrival + 1);

    retireScenePipelineReadinessPrograms(renderer);
    canvas.emit('webglcontextlost', { preventDefault() {} });
    assert.deepEqual(frame(), [], 'a lost context still refuses the draw');
    canvas.emit('webglcontextrestored');
    const beforeRecovery = links;
    assert.deepEqual(frame().map(([pass, name]) => [pass, name]), steady.map(([pass, name]) => [pass, name]));
    assert.ok(links > beforeRecovery, 'restored missing variants link once rather than blanking the body');
    frame({ presented: false });
    const recovered = frame();
    assert.deepEqual(recovered.map(([pass, name]) => [pass, name]), steady.map(([pass, name]) => [pass, name]));
    assert.ok(recovered.every(([, , program]) => program > fitted.at(-1)[2]));
  } finally {
    for (const resource of [geometry, oldMaterial, nextMaterial, newActorMaterial, normalMaterial, colorTarget, normalTarget]) {
      resource.dispose();
    }
    renderer.dispose();
  }
});

test('retail Three reuses reflected programs across material disposal with bounded retention', () => {
  const canvas = createEventCanvas();
  const context = createDeterministicWebGl2Context(canvas);
  let links = 0;
  let reflections = 0;
  let deletions = 0;
  let linkFails = false;
  const getProgramParameter = context.getProgramParameter;
  context.getProgramParameter = (program, parameter) => {
    if (parameter === context.ACTIVE_UNIFORMS) reflections++;
    if (linkFails && parameter === context.ACTIVE_UNIFORMS) return 0;
    if (linkFails && parameter === context.LINK_STATUS) return false;
    return getProgramParameter(program, parameter);
  };
  context.linkProgram = () => { links++; };
  context.deleteProgram = () => { deletions++; };
  const renderer = new RetailTHREE.WebGLRenderer({ canvas, context, idleProgramLimit: 1 });
  const scene = new RetailTHREE.Scene();
  const camera = new RetailTHREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.z = 5;
  const geometry = new RetailTHREE.BoxGeometry();
  const draw = (material) => {
    const mesh = new RetailTHREE.Mesh(geometry, material);
    scene.add(mesh);
    renderer.render(scene, camera);
    scene.remove(mesh);
    const [active] = renderer.info.programs;
    material.dispose();
    assert.equal(renderer.info.programs.length, 0, 'the idle shader does not enter readiness scans');
    return active;
  };

  const first = draw(new RetailTHREE.MeshBasicMaterial());
  const reused = draw(new RetailTHREE.MeshBasicMaterial());
  assert.equal(reused, first);
  assert.deepEqual([links, reflections, deletions], [1, 1, 0]);
  draw(new RetailTHREE.MeshLambertMaterial());
  assert.deepEqual([links, reflections, deletions], [2, 2, 1], 'the oldest idle program is evicted');
  assert.notEqual(draw(new RetailTHREE.MeshBasicMaterial()), first);
  assert.deepEqual([links, reflections, deletions], [3, 3, 2]);

  renderer.debug.checkShaderErrors = false;
  linkFails = true;
  draw(new RetailTHREE.MeshNormalMaterial());
  assert.deepEqual([links, reflections, deletions], [4, 4, 3], 'discard a failed link immediately');
  linkFails = false;
  draw(new RetailTHREE.MeshNormalMaterial());
  assert.deepEqual([links, reflections, deletions], [5, 5, 4], 'the next material can link successfully');
  geometry.dispose();
  renderer.dispose();
  assert.equal(deletions, 5, 'renderer disposal releases the last idle program');
});

test('a credit chip draw with a running glow pool does not resubmit the live fight', (t) => {
  const canvas = createEventCanvas();
  const renderer = new RetailTHREE.WebGLRenderer({ canvas, context: createDeterministicWebGl2Context(canvas) });
  const camera = new RetailTHREE.PerspectiveCamera(60, 1, .1, 200);
  const material = new RetailTHREE.MeshBasicMaterial();
  const hull = new RetailTHREE.BoxGeometry();
  const texture = new THREE.Texture();
  t.after(() => { material.dispose(); hull.dispose(); texture.dispose(); renderer.dispose(); });
  function withPool(prior) {
    const scene = new RetailTHREE.Scene();
    scene.matrixWorldAutoUpdate = false;
    if (prior) scene.onBeforeRender = prior;
    const coordinator = createDynamicBufferCoordinator(scene);
    const pool = createInstancedSpriteBuckets(scene, 4, texture, texture);
    const meshes = scene.children.slice();
    t.after(() => {
      coordinator.dispose();
      for (const mesh of meshes) { mesh.dispose(); mesh.geometry.dispose(); }
      for (const mat of new Set(meshes.map(o => o.material))) mat.dispose();
      pool.smoke.texture.dispose();
    });
    return scene;
  }
  const scene = withPool();
  assert.equal(renderer.canFilterExactTargetDrawables(scene, camera), true);
  const chip = new RetailTHREE.Mesh(hull, material);
  chip.position.z = -10;
  scene.add(chip);
  const drawableSession = { scene, drawables: scene.children.slice() };
  const reinforcement = new RetailTHREE.Mesh(hull, material);
  reinforcement.position.z = -20;
  let chipDraws = 0, otherDraws = 0;
  chip.onBeforeRender = () => chipDraws++;
  reinforcement.onBeforeRender = () => otherDraws++;
  scene.add(reinforcement);
  scene.updateMatrixWorld(true);
  const receipt = touchSubjectOnExactTarget(renderer, null, chip, camera, scene, { drawableSession });
  assert.equal(receipt.skipped, false);
  assert.deepEqual([chipDraws, otherDraws], [1, 0]);
  renderer.render(scene, camera);
  assert.deepEqual([chipDraws, otherDraws], [2, 1]);
  assert.equal(renderer.canFilterExactTargetDrawables(withPool(() => {}), camera), false,
    'the pool cannot vouch for an unrelated wrapped hook');
});

test('a parked cargo pod receives its first color draw even when the camera faces away', () => {
  const canvas = createEventCanvas();
  const context = createDeterministicWebGl2Context(canvas);
  const renderer = new RetailTHREE.WebGLRenderer({ canvas, context });
  const scene = new RetailTHREE.Scene();
  // Independent scene hooks and automatic world updates use the fallback pass.
  scene.onBeforeRender = () => {};
  const camera = new RetailTHREE.PerspectiveCamera(50, 1, .1, 120);
  const body = new RetailTHREE.Group();
  const geometry = new RetailTHREE.BoxGeometry();
  const material = new RetailTHREE.MeshBasicMaterial();
  body.add(new RetailTHREE.Mesh(geometry,material),new RetailTHREE.Mesh(geometry,material));
  body.children[1].position.x = 2;
  body.position.z = 87;
  scene.add(body);
  freezeStaticChildMatrices(body);
  try {
    assert.ok(body.sfRigidGroup);
    assert.equal(renderer.canFilterExactTargetDrawables(scene,camera),false);
    const result = touchSubjectOnExactTarget(renderer,null,body,camera,scene);
    assert.equal(result.incomplete,false,result.reason);
    assert.deepEqual(new Set(result.drawnLeafIds),new Set(body.children.map(c=>c.uuid)));
    assert.ok(body.children.every(c=>c.frustumCulled));
    renderer.render(scene,camera);
    assert.equal(renderer.info.render.calls,0,'the actual flight camera still culls the whole body');
  } finally {
    geometry.dispose();
    material.dispose();
    renderer.dispose();
  }
});

test('retail exact-target admission filters color and shadow draws for a single render', () => {
  const canvas = createEventCanvas();
  const context = createDeterministicWebGl2Context(canvas);
  const renderer = new RetailTHREE.WebGLRenderer({ canvas, context });
  const target = new RetailTHREE.WebGLRenderTarget(128, 64);
  target.scissor.set(4, 3, 100, 56);
  target.scissorTest = true;
  let scissor;
  context.scissor = (x, y, width, height) => { scissor = [x, y, width, height]; };
  renderer.setRenderTarget(target);
  const scene = new RetailTHREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  const camera = new RetailTHREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.z = 5;
  const light = new RetailTHREE.DirectionalLight(0xffffff, 1);
  light.position.z = 4;
  light.castShadow = true;
  light.shadow.mapSize.set(4, 4);
  const lightHolder = new RetailTHREE.Group();
  lightHolder.add(light, light.target);
  const geometry = new RetailTHREE.BoxGeometry();
  const excludedGeometry = new RetailTHREE.BoxGeometry();
  const material = new RetailTHREE.MeshStandardMaterial();
  const selected = new RetailTHREE.Mesh(geometry, material);
  const parent = new RetailTHREE.Mesh(geometry, material);
  const excluded = new RetailTHREE.Mesh(excludedGeometry, material);
  const excludedChild = new RetailTHREE.Mesh(excludedGeometry, material);
  const unrelated = new RetailTHREE.Group();
  unrelated.add(new RetailTHREE.Group());
  const lodHolder = new RetailTHREE.Group();
  const lod = new RetailTHREE.LOD();
  let lodUpdates = 0;
  lod.update = () => lodUpdates++;
  lodHolder.add(lod);
  excluded.add(excludedChild);
  parent.add(selected);
  scene.add(parent, excluded, lightHolder, unrelated, lodHolder);
  scene.updateMatrixWorld(true);
  let unrelatedVisits = 0;
  const unrelatedChildren = unrelated.children;
  Object.defineProperty(unrelated, 'children', {
    get() { unrelatedVisits++; return unrelatedChildren; },
  });
  renderer.shadowMap.enabled = true;
  const color = [];
  const depth = [];
  let excludedUploads = 0;
  excludedGeometry.attributes.position.onUpload(() => excludedUploads++);
  for (const [name, object] of Object.entries({ parent, selected, excluded, excludedChild })) {
    object.castShadow = true;
    object.frustumCulled = false;
    object.onBeforeShadow = () => depth.push(name);
    object.onBeforeRender = () => color.push(name);
  }
  selected.onBeforeRender = () => {
    color.push('selected');
    // The subset belongs to the exact touch. No visibility change on unrelated objects.
    if (renderer.__sfExactTargetTouch === true) {
      assert.equal(excluded.visible, true);
      assert.deepEqual(scissor, [46, 23, 16, 16]);
      assert.equal(renderer.getRenderTarget(), target);
    }
  };
  let calls = 0;
  const render = renderer.render.bind(renderer);
  renderer.render = (activeScene, activeCamera) => {
    calls++;
    return render(activeScene, activeCamera);
  };
  assert.equal(renderer.canFilterExactTargetDrawables(scene, camera), true);
  assert.equal(touchSubjectOnExactTarget(renderer, target, selected, camera, scene).skipped, false);
  assert.equal(calls, 1, 'the ordinary renderer wrapper handles the exact touch');
  assert.deepEqual([...color].sort(), ['parent', 'selected']);
  assert.deepEqual([...depth].sort(), ['parent', 'selected'], 'visible lights outside the selected root still light the touch');
  assert.equal(lodUpdates, 1, 'unselected LOD branches still update');
  assert.equal(unrelatedVisits, 0, 'exact touches skip branches without selected drawables, lights, or LOD');
  assert.equal(excludedUploads, 0);
  assert.equal(excluded.visible, true);
  assert.deepEqual(scissor, [4, 3, 100, 56], 'the presented target keeps its original scissor');

  unrelated.attach(lightHolder);
  unrelatedVisits = 0;
  color.length = 0;
  depth.length = 0;
  touchSubjectOnExactTarget(renderer, target, selected, camera, scene);
  assert.ok(unrelatedVisits > 0, 'an attached light makes its new branch relevant');
  assert.deepEqual([...depth].sort(), ['parent', 'selected']);
  scene.add(lightHolder);
  unrelatedVisits = 0;
  assert.ok(renderer.compile(selected, camera, scene).has(material));
  assert.equal(unrelatedVisits, 0, 'compile skips branches after their lights move away');
  const compiledPrograms = renderer.info.programs.length;
  scene.traverseVisible = scene.traverseVisible.bind(scene);
  renderer.compile(selected, camera, scene);
  assert.ok(unrelatedVisits > 0, 'the ordinary compile traversal still visits all visible branches');
  assert.equal(renderer.info.programs.length, compiledPrograms, 'both compile paths use the same lighting variant');
  delete scene.traverseVisible;

  color.length = 0;
  depth.length = 0;
  renderer.render(scene, camera);
  assert.deepEqual([...color].sort(), ['excluded', 'excludedChild', 'parent', 'selected']);
  assert.deepEqual([...depth].sort(), ['excluded', 'excludedChild', 'parent', 'selected']);
  assert.equal(excludedUploads, 1);

  const session = { scene, drawables: [] };
  scene.traverse((object) => {
    if (object.isMesh === true || object.isSkinnedMesh === true || object.isInstancedMesh === true
      || object.isPoints === true || object.isLine === true || object.isSprite === true) session.drawables.push(object);
  });
  const laterPeer = new RetailTHREE.Mesh(geometry, material);
  laterPeer.frustumCulled = false;
  let laterPeerDraws = 0;
  laterPeer.onBeforeRender = () => laterPeerDraws++;
  scene.add(laterPeer);
  selected.onBeforeRender = () => assert.equal(excluded.visible, true,
    'the native drawable filter never mutates another branch, even with a reusable session');
  touchSubjectOnExactTarget(renderer, null, selected, camera, scene, { drawableSession: session });
  assert.equal(laterPeerDraws, 0, 'the exact filter also excludes peers added since the session was minted');

  // An independent scene hook sees the compatibility path's physically hidden objects.
  let visibilityInHook;
  scene.onBeforeRender = () => { visibilityInHook = excluded.visible; };
  selected.onBeforeRender = () => {};
  assert.equal(renderer.canFilterExactTargetDrawables(scene, camera), false);
  touchSubjectOnExactTarget(renderer, null, selected, camera, scene);
  assert.equal(visibilityInHook, false);
  assert.equal(excluded.visible, true);

  light.shadow.dispose();
  target.dispose();
  geometry.dispose();
  excludedGeometry.dispose();
  material.dispose();
  renderer.dispose();
});

async function createActualMinifiedThreeRenderer() {
  if (!minifiedThreeRendererModulePromise) {
    minifiedThreeRendererModulePromise = build({
      bundle: true,
      format: 'esm',
      legalComments: 'none',
      minify: true,
      platform: 'browser',
      stdin: {
        contents: "export { WebGLRenderer, Scene, DataTexture, MeshBasicMaterial, BufferGeometry, Float32BufferAttribute, WebGLRenderTarget, InstancedMesh, PerspectiveCamera, DirectionalLight } from './vendor/three.module.js';",
        loader: 'js',
        resolveDir: process.cwd(),
        sourcefile: 'spaceface-minified-three-probe.mjs',
      },
      target: 'es2022',
      treeShaking: true,
      write: false,
    }).then(async (result) => {
      const code = result.outputFiles[0].text;
      const url = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}#three-r184-minified`;
      return import(url);
    });
  }
  const THREE = await minifiedThreeRendererModulePromise;
  const canvas = createEventCanvas();
  const context = createDeterministicWebGl2Context(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.setSize(4, 4, false);
  return { canvas, renderer, THREE };
}

function captureSimulatedRendererInstancedMeshDisposeRegistration(
  renderer,
  scene,
  listener,
  resourceListeners = {},
) {
  const listeners = (...callbacks) => new Set(callbacks.filter(Boolean));
  renderer.properties = { spacefaceDisposeListeners: {
    instancedMeshes: listeners(listener),
    geometries: listeners(resourceListeners.geometry),
    materials: listeners(resourceListeners.material, resourceListeners.shadowMaterial),
    textures: listeners(resourceListeners.texture),
    renderTargets: listeners(resourceListeners.renderTarget),
  } };
}

function detachPreparedContextLossResources(scene, renderer) {
  const prepared = prepareAuthoredInstancePoolsForContextLoss(scene, renderer);
  const detached = detachStaleWebGlDisposeListeners(prepared.roots, prepared.provenance);
  return { ...prepared, ...detached };
}

test('one-root runtime metadata mirrors GLTFLoader wrapper, name ordering, mesh cache, and binding', () => {
  const assetContract = { assetId: 'fixture_single_root', slot: 'hull' };
  const json = {
    asset: { version: '2.0', extras: { spacefaceAsset: assetContract } },
    scene: 0,
    scenes: [{
      name: 'Single Root',
      extras: { spacefaceAsset: assetContract },
      nodes: [0],
    }],
    nodes: [
      {
        name: 'Parent Root',
        mesh: 0,
        extras: { name: 'extras-overrode-parent', authored: 'parent' },
        children: [1, 2],
      },
      { name: 'SOCKET Collision', extras: { authored: 'named-child' } },
      {
        name: 'Single Parent',
        mesh: 1,
        children: [3, 4, 5, 6],
      },
      { name: 'Single Mesh', extras: { authored: 'single-named-child' } },
      { mesh: 2 },
      { mesh: 2 },
      {
        name: 'MOUNT Engine Left',
        extras: { name: 'extras-overrode-marker', authored: 'override-marker' },
      },
    ],
    meshes: [
      {
        name: 'SOCKET Collision',
        primitives: [
          { attributes: { POSITION: 0 }, material: 0 },
          { attributes: { POSITION: 0 }, material: 0 },
        ],
      },
      {
        name: 'Single Mesh',
        primitives: [{ attributes: { POSITION: 0 }, material: 0 }],
      },
      {
        name: 'Single Mesh',
        primitives: [{ attributes: { POSITION: 0 }, material: 0 }],
      },
    ],
    materials: [{ name: 'Material_Hull' }],
  };

  const scene = sceneFromGlbJson(json);
  assert.equal(scene.isGroup, true, 'GLTFLoader always returns a scene Group');
  assert.equal(scene.name, 'Single_Root', 'scene names are sanitised and reserved before node names');
  assert.deepEqual(scene.userData, { spacefaceAsset: assetContract }, 'scene extras reach userData');
  assert.equal(scene.children.length, 1);
  const parent = scene.children[0];
  assert.equal(parent.name, 'Parent_Root');
  assert.equal(parent.userData.name, 'extras-overrode-parent',
    'node extras override the raw authored userData.name injected by GLTFLoader');
  assert.deepEqual(parent.children.slice(0, 2).map((mesh) => mesh.name), ['SOCKET_Collision_1', 'SOCKET_Collision_2'],
    'named child reserves the unsuffixed name before parent multi-primitive mesh materialisation');
  assert.equal(parent.children[2].name, 'SOCKET_Collision');
  assert.equal(parent.children[2].userData.name, 'SOCKET Collision',
    'named nodes retain the unsanitised authored name in userData when extras do not override it');

  const singleParent = parent.children[3];
  assert.equal(singleParent.name, 'Single_Parent');
  assert.equal(singleParent.userData.name, 'Single Parent');
  assert.equal(singleParent.children[0].name, 'Single_Mesh');
  assert.equal(singleParent.children[0].userData.name, 'Single Mesh');
  assert.equal(singleParent.children[1].name, 'Single_Mesh_2_instance_0',
    'a named single-primitive parent still reserves and discards Single_Mesh_1');
  assert.equal(singleParent.children[2].name, 'Single_Mesh_2_instance_1',
    'shared mesh clones use r184 per-dependency instance suffixes without claiming another unique name');
  assert.notEqual(singleParent.children[1], singleParent.children[2]);
  assert.equal(singleParent.children[1].geometry, singleParent.children[2].geometry);
  assert.equal(singleParent.children[1].material, singleParent.children[2].material);
  assert.equal(singleParent.children[3].name, 'MOUNT_Engine_Left');
  assert.equal(singleParent.children[3].userData.name, 'extras-overrode-marker');

  const sourceUrl = 'assets/ships/release/parts/hulls/fixture_single_root.glb';
  const table = deriveAuthoredRuntimeTable(scene, {
    url: sourceUrl,
    slot: 'hull',
    assetId: assetContract.assetId,
  });
  assert.equal(table.nodeCount, 10, 'runtime table includes scene Group, mesh wrappers, and authored nodes');
  assert.deepEqual(table.primitives.map((entry) => entry.planIndex), [2, 3, 5, 7, 8]);
  assert.deepEqual(table.primitives.map((entry) => entry.name), [
    'SOCKET_Collision_1',
    'SOCKET_Collision_2',
    'Single_Parent',
    'Single_Mesh_2_instance_0',
    'Single_Mesh_2_instance_1',
  ]);
  assert.deepEqual(table.markers.map((entry) => entry.planIndex), [4, 9]);
  assert.equal(table.markers[0].userData.name, 'SOCKET Collision',
    'derived marker metadata retains normal authored node userData.name');
  assert.equal(table.markers[0].userData.authored, 'named-child');
  assert.equal(table.markers[1].userData.name, 'extras-overrode-marker',
    'derived marker metadata retains the node-extras override order');
  assert.equal(table.markers[1].userData.authored, 'override-marker');

  const entries = [];
  const appendPlan = (source, parentIndex = -1) => {
    const planIndex = entries.length;
    entries.push({ source, parentIndex });
    for (const child of source.children) appendPlan(child, planIndex);
  };
  appendPlan(scene);
  const plan = { entries };
  const blueprint = prepareRenderPackageBlueprint({
    assetId: 'sf.render.fixture-single-root',
    runtimeAssetId: assetContract.assetId,
    sourceUrl,
    slot: 'hull',
  }, { scene, asset: json.asset }, { runtime: table }, { plan });
  assert.equal(blueprint.primitives.length, 5);
  assert.deepEqual(blueprint.primitives.map((entry) => entry.name), table.primitives.map((entry) => entry.name));
  assert.equal(blueprint.primitives[0].geometry, parent.children[0].geometry,
    'shipping preparation binds wrapper-shifted runtime indices to the real primitive meshes');
  assert.deepEqual(blueprint.markers.map((entry) => entry.userData.name), [
    'SOCKET Collision',
    'extras-overrode-marker',
  ], 'shipping preparation preserves normal and extras-overridden marker userData.name');
});

test('production package build rejects runtime asset identity drift', async () => {
  await assert.rejects(
    derivePilotSemanticManifest({
      key: 'identity-drift',
      assetId: 'sf.render.identity-drift',
      runtimeAssetId: 'wrong-runtime-id',
      kind: 'place',
      rootNode: 'place_debris_chunk',
      dynamicNameIncludes: [],
    }, 'assets/ships/release/parts/places/place_debris_chunk.glb'),
    /runtime assetId wrong-runtime-id does not match source place_debris_chunk/,
  );
});

test('production manifest packages every live whole-ship family and admitted authored place', async () => {
  // Coverage is derived from the release manifest by scripts/generate-render-package-pilots.mjs, so
  // a frozen key list would defeat the point — it could only prove that someone remembered to add an
  // asset. Assert instead that the originally-admitted families are all still packaged, and let
  // `npm run check:render-package-coverage` own the "nothing is missing" half.
  const keys = new Set(assetIndexEntries().map((entry) => entry.key));
  for (const key of [
    'kestrel',
    'ashline-dart',
    'ashline-lode',
    'ashline-rig',
    'helios-lark',
    'helios-cradle',
    'helios-span',
    'helios-trade-hub',
    'ceres-refinery',
    'jump-ring',
    'helios-rock-a',
    'helios-rock-b',
    'helios-rock-c',
    'seamed-asteroid',
    'conveyor-barge',
    'claim-outpost-base',
    'claim-outpost-refinery',
    'claim-outpost-relay',
    'nav-buoy',
    'lane-beacon',
    'station-billboard',
    'memorial-array',
    'debris-chunk',
    'dead-hulk',
    'dock-interior',
    'wasp',
  ]) assert.ok(keys.has(key), `${key} is still packaged`);
  assert.ok(assetIndexEntries().length >= 26, 'coverage never shrinks below the admitted set');

  const wasp = lookupAsset(
    'assets/ships/release/parts/wholeships/wasp_production_v1.glb',
  );
  assert.equal(wasp?.runtimeAssetId, 'SF_WASP_PRODUCTION_V1');
  const tradeHub = lookupAsset(
    'assets/ships/release/parts/places/place_station_trade_hub.glb',
  );
  assert.equal(tradeHub?.runtimeAssetId, 'SF_PLACE_STATION_TRADE_HUB');
  const refinery = lookupAsset(
    'assets/ships/release/parts/places/place_station_refinery.glb',
  );
  assert.equal(refinery?.runtimeAssetId, 'SF_PLACE_STATION_REFINERY');
  const jumpRing = lookupAsset(
    'assets/ships/release/parts/places/place_gate_jump_ring.glb',
  );
  assert.equal(jumpRing?.runtimeAssetId, 'SF_PLACE_GATE_JUMP_RING');
  for (const suffix of ['a', 'b', 'c']) {
    const geology = lookupAsset(
      `assets/ships/release/parts/places/place_asteroid_rock_${suffix}.glb`,
    );
    assert.equal(geology?.runtimeAssetId, `SF_PLACE_HELIOS_ROCK_${suffix.toUpperCase()}`);
  }
  for (const [sourceId, runtimeAssetId] of [
    ['place_asteroid_seamed', 'SF_PLACE_ASTEROID_SEAMED_GEOLOGY_V3'],
    ['place_conveyor_barge', 'SF_PLACE_CONVEYOR_BARGE'],
    ['place_claim_outpost_base', 'SF_PLACE_CLAIM_OUTPOST_BASE'],
    ['place_claim_outpost_refinery', 'SF_PLACE_CLAIM_OUTPOST_REFINERY'],
    ['place_claim_outpost_relay', 'SF_PLACE_CLAIM_OUTPOST_RELAY'],
  ]) {
    const worksite = lookupAsset(
      `assets/ships/release/parts/places/${sourceId}.glb`,
    );
    assert.equal(worksite?.runtimeAssetId, runtimeAssetId);
  }
  for (const [sourceId, runtimeAssetId] of [
    ['place_nav_buoy', 'SF_PLACE_HELIOS_NAV_SPIRE'],
    ['place_lane_beacon', 'SF_PLACE_HELIOS_SUPPORT_GANTRY'],
    ['place_station_billboard', 'SF_PLACE_HELIOS_SUPPORT_DOCK_ARM'],
    ['place_memorial_array', 'SF_PLACE_MEMORIAL_ARRAY'],
  ]) {
    const marker = lookupAsset(
      `assets/ships/release/parts/places/${sourceId}.glb`,
    );
    assert.equal(marker?.runtimeAssetId, runtimeAssetId);
  }

  for (const binding of assetIndexEntries()) {
    assert.strictEqual(lookupAsset(binding.sourceUrl), binding);
    assert.strictEqual(lookupAsset(`${binding.sourceUrl}?cache=1`), binding);
    assert.strictEqual(lookupAsset(binding.assetId), binding);
    const [sourceBytes, metadataBytes] = await Promise.all([
      readFile(binding.sourceUrl),
      readFile(binding.metadataUrl),
    ]);
    const metadata = JSON.parse(metadataBytes.toString('utf8'));
    assert.equal(createHash('sha256').update(sourceBytes).digest('hex'), binding.sourceSha256);
    assert.equal(metadata.assetId, binding.assetId);
    assert.equal(metadata.contentHash, binding.hash, binding.key);
    assert.equal(metadata.provenance.sourceGlb.sha256, binding.sourceSha256);
    assert.ok(metadata.geometry.every((geometry) => geometry.indexed === true),
      `${binding.key} preserves indexed production geometry`);
    if (binding.key === 'helios-trade-hub') {
      const sourceJson = JSON.parse(
        sourceBytes.subarray(20, 20 + sourceBytes.readUInt32LE(12)).toString('utf8'),
      );
      const authoredRoots = (sourceJson.scenes?.[sourceJson.scene ?? 0]?.nodes || []).length;
      assert.equal(
        metadata.nodes.filter((node) => node.parentId === null).length,
        authoredRoots,
        'scene-root package preserves the authored root hierarchy',
      );
      assert.ok(metadata.anchors.some((anchor) => anchor.nodeName === 'SOCKET_Structure_Core'));
      assert.ok(metadata.collisions.some((collision) => collision.reference === 'COLLISION_HULL'));
    }
  }

  assert.equal(lookupAsset('assets/ships/release/parts/wholeships/pelican.glb'), null);
  assert.equal(lookupAsset('sf.render.unclaimed'), null);
});

test('flight-static bindings follow the configured eligible packages and retain their semantic owners', async () => {
  const config = JSON.parse(await readFile('assets/ships/render-packages/flight-static-v3.json', 'utf8'));
  const pilots = JSON.parse(await readFile('assets/ships/render-packages/pilots.json', 'utf8'));
  assert.equal(config.schema, 'spaceface.flightRenderPackagePilots.v1');
  assert.equal(new Set(config.packages).size, config.packages.length, 'configured keys are unique');
  const flightStaticBindings = assetIndexEntries().filter((binding) => binding.flightStaticV3 === true);
  assert.deepEqual(
    flightStaticBindings.map((binding) => binding.key).sort(),
    [...config.packages].sort(),
  );
  for (const binding of flightStaticBindings) {
    const pilot = pilots.pilots.find((row) => row.key === binding.key);
    assert.ok(pilot && pilot.kind === 'place' && pilot.sceneRoot === true, binding.key);
    assert.deepEqual(pilot.dynamicNameIncludes || [], [], `${binding.key}: static admission excludes dynamic-name groups`);
    const semantic = await derivePilotSemanticManifest({ ...pilot, flightStaticV3: true }, pilot.sourceUrl);
    const metadata = JSON.parse(await readFile(binding.metadataUrl, 'utf8'));
    assert.deepEqual(metadata.dynamicGroups, [], `${binding.key}: static package has no dynamic owners`);
    assert.ok(metadata.runtime && metadata.runtimeHash, `${binding.key}: sealed runtime table`);
    assert.deepEqual(metadata.anchors.map((row) => row.id).sort(), semantic.anchors.map((row) => row.id).sort(),
      `${binding.key}: source anchor identities survive compilation`);
    assert.deepEqual(metadata.collisions.map((row) => row.id).sort(), semantic.collisions.map((row) => row.id).sort(),
      `${binding.key}: source collision identities survive compilation`);
  }
});

test('selected places cook fixed place structures flat and leave dynamic places on their own route', async () => {
  const placeIds = ['title', 'asteroid_mill', 'cinder_sluice', 'cryo_drift', 'helios_core',
    'lagrange_crucible', 'storm_lattice', 'the_hive'];
  const selectedPackages = new Set();
  for (const id of placeIds) {
    const place = readCookedPlace(id);
    for (const [key, pkg] of Object.entries(place.packages)) {
      selectedPackages.add(key);
      const binding = lookupAsset(key);
      if (binding?.flightStaticV3) {
        assert.equal(pkg.hash, binding.hash, id + ' must use the current flat package for ' + key);
      }
    }
  }
  const pilots = JSON.parse(await readFile('assets/ships/render-packages/pilots.json', 'utf8')).pilots;
  const pilotByKey = new Map(pilots.map((pilot) => [pilot.key, pilot]));
  const config = JSON.parse(await readFile('assets/ships/render-packages/flight-static-v3.json', 'utf8'));
  const configured = new Set(config.packages);

  for (const key of [
    'aftermath-aft-armor-slab',
    'aftermath-aft-radiator-panel',
    'aftermath-wreck-corvette-forward',
    'aftermath-wreck-liner-drum--derelict',
    'aftermath-wreck-ore-freighter-bow--derelict',
    'wasp-frag-aft',
    'wasp-frag-bow',
  ]) {
    // 8d567514bf (FX-HAUL-LOOK): a broken Wasp stays a Wasp hull, so wasp-frag packages
    // no longer cook into the selected places; their pilot/flight-static checks below stand.
    if (!key.startsWith('wasp-frag-'))
      assert.ok(selectedPackages.has(key), `${key} is a package of the selected places`);
    assert.ok(configured.has(key), `${key} joins the flight-static set`);
    const pilot = pilotByKey.get(key);
    assert.equal(pilot.kind, 'place', key);
    assert.equal(pilot.sceneRoot, true, `${key}: equivalent single-root place uses the scene-root route`);
    assert.equal(pilot.rootNode, undefined, key);
    assert.deepEqual(pilot.dynamicNameIncludes, [], key);
    const semantic = await derivePilotSemanticManifest({ ...pilot, flightStaticV3: true }, pilot.sourceUrl);
    assert.deepEqual(semantic.dynamicGroups, [], `${key}: no dynamic owners are admitted`);
    for (const node of semantic.semanticNodes) {
      if (node.role !== 'immutable' || node.pipelineKey === 'root' || node.pipelineKey === 'non-render') continue;
      assert.match(node.pipelineKey, /^flight-static:(?:opaque|blend):lod/, `${key}: ${node.node} uses a flight lane`);
    }
    const binding = lookupAsset(key);
    assert.equal(binding.flightStaticV3, true, `${key} index row carries the static route`);
    assert.match(binding.runtimeHash, /^[a-f0-9]{64}$/, `${key} pins its runtime table hash`);
    const metadata = JSON.parse(await readFile(binding.metadataUrl, 'utf8'));
    assert.equal(metadata.runtime.nodeCount > 0, true, `${key} sealed runtime plan exists`);
    for (const anchor of semantic.anchors) {
      assert.ok(metadata.anchors.some((row) => row.id === anchor.id), `${key}: anchor ${anchor.id} survives`);
      assert.ok(metadata.runtime.markers.some((row) => row.name === anchor.node), `${key}: socket ${anchor.node} is a flat marker`);
    }
  }

  for (const key of ['wasp-frag-aft', 'wasp-frag-bow']) {
    const pilot = pilotByKey.get(key);
    const semantic = await derivePilotSemanticManifest({ ...pilot, flightStaticV3: true }, pilot.sourceUrl);
    const merged = new Set(semantic.mergeGroups.flatMap((group) => group.nodeIds));
    const motionNodes = semantic.semanticNodes.filter((node) => /(?:^|_)MOTION_/.test(node.node));
    assert.ok(motionNodes.length > 0, `${key}: carries driven motion pivots`);
    for (const node of motionNodes) {
      assert.equal(merged.has(node.id), false, `${key}: ${node.node} stays independent of static lanes`);
    }
    const metadata = JSON.parse(await readFile(lookupAsset(key).metadataUrl, 'utf8'));
    assert.ok(metadata.runtime.motionBank, `${key}: keeps its authored motion bank reference`);
    assert.ok(metadata.runtime.markers.some((marker) => marker.tags?.motionGroup === true),
      `${key}: the flat plan exposes the motion pivots as markers`);
  }
  const aftSemantic = await derivePilotSemanticManifest(
    { ...pilotByKey.get('wasp-frag-aft'), flightStaticV3: true },
    pilotByKey.get('wasp-frag-aft').sourceUrl,
  );
  const aftMerged = new Set(aftSemantic.mergeGroups.flatMap((group) => group.nodeIds));
  for (const node of aftSemantic.semanticNodes.filter((entry) => entry.node.includes('HOOK_DRIVE_CORE'))) {
    assert.equal(aftMerged.has(node.id), false, 'the driven core keeps its own tagged primitive');
  }
  const aftMetadata = JSON.parse(await readFile(lookupAsset('wasp-frag-aft').metadataUrl, 'utf8'));
  assert.ok(aftMetadata.runtime.primitives.some((primitive) => primitive.tags?.drive === 'core'),
    'the driven core primitive survives with its authored drive tag');

  for (const key of ['dead-hulk', 'ceres-grave-shard', 'graffiti', 'helios-rock-a',
    'helios-rock-b', 'helios-rock-c', 'seamed-asteroid']) {
    assert.ok(selectedPackages.has(key), `${key} belongs to a selected place`);
    assert.equal(configured.has(key), false, `${key} stays on the ordinary package route`);
    const pilot = pilotByKey.get(key);
    assert.ok(pilot && (pilot.dynamicNameIncludes || []).length > 0, `${key} declares dynamic-name groups`);
    const binding = lookupAsset(key);
    assert.equal(binding.flightStaticV3, undefined, `${key} has no flat flight route`);
    const metadata = JSON.parse(await readFile(binding.metadataUrl, 'utf8'));
    const semantic = await derivePilotSemanticManifest(pilot, pilot.sourceUrl);
    assert.equal(metadata.dynamicGroups.length, semantic.dynamicGroups.length, `${key}: dynamic groups survive`);
    if (semantic.dynamicGroups.length > 0) {
      assert.ok(metadata.dynamicGroups.length > 0, `${key}: dynamic owners remain package-owned`);
      assert.ok(metadata.runtime && metadata.runtimeHash, `${key}: ordinary package retains its runtime table`);
    }
  }
});

test('production render-package instances bypass runtime geometry preparation on the place route', async () => {
  const entity = {
    id: 'pilot_debris',
    type: 'fx',
    alive: true,
    radius: 12,
    data: {
      placeId: 'place_debris_chunk',
      placeScale: 1,
    },
  };
  const boundary = buildAuthoredPlaceProp(entity, { releaseMode: true });
  const fallbackRoot = boundary.children[0];
  const scene = new THREE.Scene();
  scene.add(boundary);

  const geometry = new THREE.BoxGeometry(4, 2, 3);
  geometry.clone = () => {
    throw new Error('production package geometry must not be cloned at runtime');
  };
  const material = new THREE.MeshStandardMaterial({ color: 0x7a7168 });
  // instance:false is the authored opt-out a real package uses for surfaces that must stay
  // direct meshes — batch-eligible primitives legitimately go through the static-batch merge now,
  // so the immutable-decoded-buffer contract is pinned on a surface production keeps direct.
  const tags = Object.freeze({ lod: 'lod0', tint: 'none', instance: false });
  let instances = 0;
  const record = {
    url: 'assets/ships/release/parts/places/place_debris_chunk.glb',
    assetId: 'place_debris_chunk',
    slot: 'place',
    bounds: { size: [4, 2, 3], center: [0, 0, 0] },
    primitives: [{
      key: 'debris:lod0',
      name: 'LOD0_Debris_Material_Hull',
      geometry,
      material,
      matrix: new THREE.Matrix4(),
      tags,
    }],
    markers: [],
    renderPackage: {
      assetId: 'pilot.debris_chunk',
      contentHash: '1'.repeat(64),
      createInstance() {
        instances++;
        const root = new THREE.Group();
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = 'LOD0_Debris_Material_Hull';
        mesh.userData.spacefaceTags = tags;
        root.add(mesh);
        // planNodes is part of the loader's instance contract: the flat instance plan in
        // depth-first pre-order with the root at index 0. partsLibrary specialises by iterating
        // this instead of root.traverse(), which is what keeps per-instance recursive traversal at
        // zero, so a stub that omits it is not a faithful stand-in for a real package instance.
        return { root, planNodes: [root, mesh], dispose() { return true; } };
      },
    },
  };

  const swapped = await upgradeAuthoredPlaceBoundaryForProbe(
    boundary,
    fallbackRoot,
    entity,
    'places/place_debris_chunk.glb',
    {},
    scene,
    { releaseMode: true, loadAuthoredPart: async () => record },
  );

  assert.equal(swapped, true);
  assert.equal(instances, 1);
  const directMeshes = [];
  boundary.traverse((object) => {
    if (object.isMesh && object.userData?.spacefaceRenderPackageDirect === true) directMeshes.push(object);
    assert.notEqual(object.userData?.spacefaceStaticBatch, true);
  });
  assert.equal(directMeshes.length, 1);
  assert.strictEqual(directMeshes[0].geometry, geometry, 'package instance shares its immutable decoded buffer');

  const gatedEntity = { ...entity, id: 'pilot_debris_gated', data: { ...entity.data } };
  const gatedBoundary = buildAuthoredPlaceProp(gatedEntity, { releaseMode: true });
  const gatedFallback = gatedBoundary.children[0];
  const pipelineGate = deferred();
  scene.add(gatedBoundary);
  let gatedSettled = false;
  const gatedAdmission = upgradeAuthoredPlaceBoundaryForProbe(
    gatedBoundary,
    gatedFallback,
    gatedEntity,
    'places/place_debris_chunk.glb',
    {},
    scene,
    {
      releaseMode: true,
      loadAuthoredPart: async () => record,
      overlapAuthoredPipelineCompile: true,
      prepareAuthoredPipelines: async () => pipelineGate.promise,
    },
  );
  gatedAdmission.then(() => { gatedSettled = true; });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(gatedSettled, false,
    'overlapped place admission does not report completion while exact GPU work is pending');
  pipelineGate.resolve({ skipped: false });
  assert.equal(await gatedAdmission, true);
  assert.equal(gatedSettled, true);
});

test('prepared place cleanup failure cannot publish the same-semantic fallback', async () => {
  const entity = {
    id: 'prepared-geology-cleanup-failure',
    type: 'asteroid',
    alive: true,
    radius: 12,
    data: {
      placeId: 'place_debris_chunk',
      placeTargetRadius: 12,
      authoredGeologySkin: true,
    },
  };
  const fallbackRoot = new THREE.Group();
  const boundary = buildAuthoredPlaceProp(entity, { fallbackRoot, releaseMode: true });
  const scene = new THREE.Scene();
  scene.add(boundary);
  const sourceGeometry = new THREE.BoxGeometry(4, 2, 3);
  const sourceMaterial = new THREE.MeshStandardMaterial({ color: 0x7a7168 });
  const record = {
    url: 'assets/ships/release/parts/places/place_debris_chunk.glb',
    assetId: 'place_debris_chunk',
    slot: 'place',
    bounds: { size: [4, 2, 3], center: [0, 0, 0] },
    primitives: [{
      key: 'debris:cleanup-failure',
      name: 'LOD0_Debris_Material_Hull',
      geometry: sourceGeometry,
      material: sourceMaterial,
      matrix: new THREE.Matrix4(),
      tags: Object.freeze({ lod: 'lod0', tint: 'none', instance: true }),
    }],
    markers: [],
  };
  let stagedRoot = null;
  let failingGeometry = null;
  let restoreDispose = null;

  const admission = upgradeAuthoredPlaceBoundaryForProbe(
    boundary,
    fallbackRoot,
    entity,
    'places/place_debris_chunk.glb',
    {},
    scene,
    {
      releaseMode: true,
      deferBoundaryPublication: true,
      loadAuthoredPart: async () => record,
      prepareAuthoredPipelines: async (root) => {
        stagedRoot = root;
        // Compile preparation may acquire an owner-local resource; shared package buffers
        // and the resident bounds proxy must never be the cleanup-refusal fixture.
        failingGeometry = new THREE.BoxGeometry(1, 1, 1);
        root.add(new THREE.Mesh(failingGeometry, sourceMaterial));
        assert.ok(failingGeometry);
        restoreDispose = failingGeometry.dispose;
        failingGeometry.dispose = () => { throw new Error('injected prepared-place cleanup refusal'); };
        throw new Error('injected prepared-place pipeline failure');
      },
    },
  );

  await assert.rejects(admission, /Prepared authored place cleanup failed/);
  assert.ok(stagedRoot);
  assert.equal(boundary.userData.authoredAssetState, 'compiling-pipelines');
  assert.notEqual(boundary.userData.authoredAssetState, 'same-semantic-fallback-prepared');
  assert.equal(typeof boundary.userData.__disposePreparedAuthoredBoundary, 'function',
    'the failed cleanup remains retryable for the generation manager');

  failingGeometry.dispose = restoreDispose;
  assert.equal(await disposePreparedAuthoredBoundary(boundary), true);
  assert.equal(stagedRoot.children.length, 0);
  assert.equal(boundary.userData.__disposePreparedAuthoredBoundary, undefined);
  scene.remove(boundary);
  sourceGeometry.dispose();
  sourceMaterial.dispose();
});

test('repeated package-backed ship roots promote only eligible rigid surfaces into scene pools', async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const dynamicBuffers = createDynamicBufferCoordinator(scene);
  const fixture = await packageShipFixture();
  const preparedPoolTargets = [];
  const residentPoolTargets = [];
  const options = {
    releaseMode: true,
    libraryScope: 'render-package-ship-pool-test',
    bootstrapPlan: {},
    loadAuthoredPart: async (url) => {
      assert.match(url, /wholeships\/helios_span\.glb$/);
      return fixture.record;
    },
    prepareAuthoredPipelines: async (subject) => {
      if (subject?.isInstancedMesh) {
        assert.equal(subject.parent, null, 'the exact pool target compiles before scene publication');
        assert.equal(subject.count, 0, 'no pool slot is submitted before exact program admission');
        preparedPoolTargets.push(subject);
      }
      return { skipped: false };
    },
    prepareAuthoredGpuResidency: async (subject) => {
      if (subject?.isInstancedMesh) {
        assert.equal(subject.parent, null, 'the exact pool target remains unpublished through GPU residency');
        assert.equal(subject.count, 0, 'GPU residency precedes every visible pool slot');
        residentPoolTargets.push(subject);
      }
      return { skipped: false };
    },
  };
  const restoreRuntime = installAuthoredAdmissionRuntime(scene, options);
  await preloadAuthoredPartLibrary(renderer, options);

  try {
    const first = await admitPackageShip('package-hauler-a', 0, renderer, scene, options);
    const firstInstance = authoredPackageInstance(first);
    const firstEligible = firstInstance.nodes.get('eligible');
    assert.equal(firstEligible.isMesh, true, 'a unique package surface stays a direct mesh');
    assert.equal(firstEligible.visible, true);
    assert.equal(scene.children.some((object) => object.userData?.spacefaceInstancePool), false,
      'one package root creates no singleton GPU pool');

    const second = await admitPackageShip('package-hauler-b', 40, renderer, scene, options);
    const secondInstance = authoredPackageInstance(second);
    const secondEligible = secondInstance.nodes.get('eligible');
    syncAuthoredInstancePools(scene);
    const pools = scene.children.filter((object) => object.userData?.spacefaceInstancePool);

    assert.equal(pools.length, 1);
    assert.equal(pools[0].count, 2, 'one existing pool owns both repeated authored-root surfaces');
    assert.equal(pools[0].matrixAutoUpdate, false,
      'the static identity chunk transform does not recompose in the per-frame walk');
    assert.equal(preparedPoolTargets.length, 1);
    assert.strictEqual(preparedPoolTargets[0], pools[0], 'pipeline admission receives the exact live pool target');
    assert.equal(residentPoolTargets.length, 1);
    assert.strictEqual(residentPoolTargets[0], pools[0], 'GPU residency receives the exact live pool target');
    for (let index = 0; index < 2; index++) {
      const submittedMatrix = new THREE.Matrix4();
      pools[0].getMatrixAt(index, submittedMatrix);
      assert.notEqual(submittedMatrix.determinant(), 0,
        `production pool sync submits repeated authored root slot ${index}`);
    }
    const ownerSlots = (owner) => {
      const results = [];
      const count = visitAuthoredInstancePoolOwnerSlots(scene, owner, (...slot) => results.push(slot));
      assert.equal(count, results.length);
      for (const slot of results) assert.equal(slot[5]?.mesh, slot[0], 'the owning chunk is named with the slot');
      return results.map(slot => slot.slice(0, 5));
    };
    const [[firstMesh, firstProxy, firstIndex, firstSubmitted, firstEligibleForDraw]] = ownerSlots(first);
    assert.deepEqual([firstMesh, firstProxy, firstSubmitted, firstEligibleForDraw], [pools[0], firstEligible, true, true]);
    assert.deepEqual(ownerSlots(second), [[pools[0], secondEligible, 1 - firstIndex, true, true]]);
    const matrix = new THREE.Matrix4();
    firstMesh.getMatrixAt(firstIndex, matrix);
    assert.deepEqual(matrix.elements, firstProxy.matrixWorld.elements.map(Math.fround));
    const worldX = firstProxy.matrixWorld.elements[12];
    firstProxy.matrixWorld.elements[12] += 0.000005;
    assert.notDeepEqual(matrix.elements, firstProxy.matrixWorld.elements.map(Math.fround),
      'the authored pose moved within the pool matrix reuse tolerance');
    assert.deepEqual(ownerSlots(first), [[pools[0], firstEligible, firstIndex, true, true]]);
    firstProxy.matrixWorld.elements[12] = 512.00002;
    firstProxy.updateWorldMatrix = () => {};
    syncAuthoredInstancePools(scene);
    firstMesh.getMatrixAt(firstIndex, matrix);
    assert.equal(firstProxy.matrixWorld.elements[12], 512.00002);
    assert.equal(matrix.elements[12], Math.fround(firstProxy.matrixWorld.elements[12]));
    assert.deepEqual(ownerSlots(first), [[pools[0], firstEligible, firstIndex, true, true]]);
    const settledVersion = firstMesh.instanceMatrix.version;
    syncAuthoredInstancePools(scene);
    assert.equal(firstMesh.instanceMatrix.version, settledVersion,
      'a stationary ship with a Float32-rounded translation does not upload again');
    const bounded = (frameId, viewCulled) => syncAuthoredInstancePools(scene, {
      entityFrame: { frameId, authored: [{ mesh: first, viewCulled, renderDirty: false }] },
    });
    assert.equal(bounded(1, false).submittedInstanceSlots, 1, 'omitted sibling leaves the draw after fallback');
    assert.equal(bounded(2, true).submittedInstanceSlots, 0, 'cull change needs no transform dirtiness');
    assert.equal(bounded(3, false).submittedInstanceSlots, 1, 'the same fitted hull re-enters immediately');
    delete firstProxy.updateWorldMatrix;
    firstProxy.matrixWorld.elements[12] = worldX;
    second.visible = false;
    syncAuthoredInstancePools(scene);
    assert.deepEqual(ownerSlots(second), [[pools[0], secondEligible, -1, false, false]]);
    assert.deepEqual(ownerSlots(first), [[pools[0], firstEligible, 0, true, true]]);
    second.visible = true;
    syncAuthoredInstancePools(scene);
    assert.deepEqual(ownerSlots(first), [[pools[0], firstEligible, firstIndex, true, true]]);
    assert.deepEqual(ownerSlots(second), [[pools[0], secondEligible, 1 - firstIndex, true, true]]);

    const pairs = firstIndex === 0
      ? [[first, firstProxy], [second, secondEligible]]
      : [[second, secondEligible], [first, firstProxy]];
    const [[hiddenOwner, hiddenProxy], [survivorOwner, survivorProxy]] = pairs;
    hiddenOwner.visible = false;
    syncAuthoredInstancePools(scene);
    assert.equal(firstMesh.count, 1, 'a leading hole costs no color or shadow vertices');
    assert.deepEqual(ownerSlots(hiddenOwner), [[firstMesh, hiddenProxy, -1, false, false]]);
    assert.deepEqual(ownerSlots(survivorOwner), [[firstMesh, survivorProxy, 0, true, true]]);
    firstMesh.getMatrixAt(0, matrix);
    assert.deepEqual(matrix.elements, survivorProxy.matrixWorld.elements.map(Math.fround));
    assert.deepEqual(pairs.map(([, proxy]) => proxy.userData.spacefaceInstancePoolSlot), [0, 1],
      'compaction keeps the authored allocation IDs stable');
    hiddenOwner.visible = true;
    syncAuthoredInstancePools(scene);
    assert.equal(firstMesh.count, 2);
    for (const [index, [hull, proxy]] of pairs.entries()) {
      assert.deepEqual(ownerSlots(hull), [[firstMesh, proxy, index, true, true]]);
      firstMesh.getMatrixAt(index, matrix);
      assert.deepEqual(matrix.elements, proxy.matrixWorld.elements.map(Math.fround));
    }
    assert.equal(firstInstance.nodes.get('eligible'), firstEligible,
      'promotion preserves the first package semantic-map object identity');
    assert.equal(firstInstance.planNodes.includes(firstEligible), true,
      'promotion preserves first planNodes indexing');
    assert.equal(secondInstance.nodes.get('eligible'), secondEligible);
    assert.equal(secondInstance.planNodes.includes(secondEligible), true);
    for (const proxy of [firstEligible, secondEligible]) {
      assert.equal(proxy.isMesh, false, 'only direct renderer submission is suppressed');
      assert.equal(proxy.visible, true, 'pool visibility retains the authored/LOD-visible proxy state');
      assert.equal(proxy.userData.spacefaceInstanceProxy, true);
      assert.strictEqual(proxy.geometry, fixture.geometry);
      assert.ok(proxy.material, 'proxy retains its final shared material for bounds and texture residency');
      assert.equal(proxy.userData.spacefaceInstancePoolKey, pools[0].userData.spacefaceInstancePoolKey);
    }

    for (const id of fixture.excludedIds) {
      assert.equal(firstInstance.nodes.get(id).isMesh, true, `${id} stays direct on the first root`);
      assert.equal(secondInstance.nodes.get(id).isMesh, true, `${id} stays direct on the repeated root`);
      assert.notEqual(firstInstance.nodes.get(id).userData.spacefaceInstanceProxy, true);
      assert.notEqual(secondInstance.nodes.get(id).userData.spacefaceInstanceProxy, true);
    }
    const secondary = secondInstance.nodes.get(fixture.secondaryId);
    secondary.visible = false;
    syncAuthoredInstancePools(scene);
    assert.equal(secondary.visible, false, 'the real Helios Span damage-secondary transition remains direct');
    assert.equal(secondary.isMesh, true);

    let retiredPoolDisposals = 0;
    pools[0].addEventListener('dispose', () => { retiredPoolDisposals++; });
    scene.remove(second);
    assert.deepEqual(ownerSlots(second), []);
    assert.deepEqual(ownerSlots(first), [], 'promotion collapse retires the survivor slot too');
    assert.equal(scene.children.some((object) => object.userData?.spacefaceInstancePool), false,
      'dropping below two package owners demotes the survivor and retires its pool');
    assert.equal(firstEligible.isMesh, true);
    assert.equal(firstEligible.visible, true);
    assert.equal(firstEligible.userData.spacefacePackagePoolCandidate, true,
      'the surviving direct mesh becomes the next cross-root candidate');
    assert.equal(dynamicBuffers.getDiagnostics().registeredOwners, 0,
      'unique-owner collapse unregisters the pool dynamic-buffer owner');
    assert.equal(retiredPoolDisposals, 1,
      'empty-pool teardown disposes InstancedMesh-specific GPU state exactly once');
    scene.remove(first);

    const third = await admitPackageShip('package-hauler-c', 80, renderer, scene, options);
    assert.equal(scene.children.some((object) => object.userData?.spacefaceInstancePool), false,
      'same-key re-admission starts direct without reviving a dead singleton pool');
    const fourth = await admitPackageShip('package-hauler-d', 120, renderer, scene, options);
    syncAuthoredInstancePools(scene);
    const readmittedPools = scene.children.filter((object) => object.userData?.spacefaceInstancePool);
    assert.equal(readmittedPools.length, 1, 'same-key repetition creates one clean replacement pool');
    assert.notStrictEqual(readmittedPools[0], pools[0]);
    assert.equal(readmittedPools[0].count, 2);
    assert.equal(dynamicBuffers.getDiagnostics().registeredOwners, 1);
    scene.remove(third, fourth);
    assert.equal(dynamicBuffers.getDiagnostics().registeredOwners, 0);
  } finally {
    for (const child of [...scene.children]) scene.remove(child);
    invalidatePartsLibraryCaches(renderer);
    restoreRuntime();
  }
});

test('destroying a ship with repeated pooled fittings moves each surviving draw row once', async () => {
  const scene = new THREE.Scene(), renderer = {};
  const fixture = await packageShipFixture({ repeatedFitting: true });
  const options = {
    releaseMode: true, libraryScope: 'package-release-repeated-fittings', bootstrapPlan: {},
    loadAuthoredPart: async () => fixture.record,
    prepareAuthoredPipelines: async () => ({ skipped: false }),
    prepareAuthoredGpuResidency: async () => ({ skipped: false }),
  };
  const restoreRuntime = installAuthoredAdmissionRuntime(scene, options);
  try {
    await preloadAuthoredPartLibrary(renderer, options);
    const first = await admitPackageShip('first-hull', 0, renderer, scene, options);
    const victim = await admitPackageShip('lost-hull', 40, renderer, scene, options);
    const last = await admitPackageShip('last-hull', 80, renderer, scene, options);
    syncAuthoredInstancePools(scene);
    const pool = scene.children.find(mesh => mesh.userData.spacefaceInstancePool);
    const rowsOf = owner => {
      const rows = [];
      visitAuthoredInstancePoolOwnerSlots(scene, owner, (mesh, proxy, row, submitted) => {
        if (mesh === pool && submitted) rows.push(row);
      });
      return rows.sort((a, b) => a - b);
    };
    const removed = rowsOf(victim);
    assert.equal(removed.length, 2, 'both fittings occupy one chunk');
    const before = rowsOf(first), after = rowsOf(last);
    assert.ok(before.length && after.length && before.at(-1) < removed[0] && removed[1] < after[0]);
    const expected = pool.instanceMatrix.array.slice(0, pool.count * 16)
      .filter((_, i) => !removed.includes(i >> 4));
    const writes = [];
    const setMatrixAt = pool.setMatrixAt;
    pool.setMatrixAt = function (index, matrix) {
      writes.push(index);
      return setMatrixAt.call(this, index, matrix);
    };
    const queue = [];
    render._detachDestroyedEntityMesh.call({
      scene, renderer, state: window.SF.state, _meshes: new Map([['lost-hull', victim]]), _meshesVersion: 0,
      _despawnDisposeQueue: queue, _unbindPresentationMesh() {}, _queueAssetResidencyDiagnosticsPublish() {},
    }, 'lost-hull', victim, { type: 'ship', reason: 'destroyed' });
    pool.setMatrixAt = setMatrixAt;
    assert.equal(victim.parent, null);
    assert.strictEqual(queue[0], victim, 'the packed draw is already current before queued GPU disposal');
    assert.deepEqual(rowsOf(victim), []);
    assert.deepEqual(rowsOf(first), before);
    assert.deepEqual(rowsOf(last), after.map(i => i - removed.length));
    assert.deepEqual(writes, rowsOf(last));
    assert.deepEqual(pool.instanceMatrix.array.slice(0, pool.count * 16), expected);
    scene.remove(last);
    assert.equal(pool.parent, null, 'the unique survivor still returns to its direct draw immediately');
    assert.equal(authoredPackageInstance(first).nodes.get('eligible').isMesh, true);
  } finally {
    for (const child of [...scene.children]) scene.remove(child);
    invalidatePartsLibraryCaches(renderer);
    restoreRuntime();
  }
});

test('package pool carries independent Forge navigation lights and moving damage parts', async () => {
  const scene = new THREE.Scene(), renderer = {};
  const fixture = await packageShipFixture({ forgeStatus: true });
  const options = {
    releaseMode: true, libraryScope: 'package-status', bootstrapPlan: {},
    loadAuthoredPart: async () => fixture.record,
    prepareAuthoredPipelines: async () => ({ skipped: false }),
    prepareAuthoredGpuResidency: async () => ({ skipped: false }),
  };
  const restoreRuntime = installAuthoredAdmissionRuntime(scene, options);
  const buffers = createDynamicBufferCoordinator(scene);
  try {
    await preloadAuthoredPartLibrary(renderer, options);
    const a = await admitPackageShip(2201, 0, renderer, scene, options);
    const b = await admitPackageShip(2202, 48, renderer, scene, options);
    const lamp = authoredPackageInstance(a).nodes.get('nav');
    const peer = authoredPackageInstance(b).nodes.get('nav');
    const panel = authoredPackageInstance(a).nodes.get(fixture.secondaryId);
    const batch = leaf => scene.children.find(m => m.userData.spacefaceInstancePool &&
      m.userData.spacefaceInstancePoolKey === leaf.userData.spacefaceInstancePoolKey);
    const lights = batch(lamp), panels = batch(panel);
    assert.ok(lights?.instanceColor && panels?.instanceColor, 'both parts use the authored pool');
    assert.notEqual(lamp.material, peer.material);
    // The held camera has stopped moving. Drive the real feed gate with
    // classified hulls so damage and repair must wake their own fittings.
    const owner = Object.assign(Object.create(render), {
      scene, state: window.SF.state, cam: { obj: null }, _flightPose: {},
      _frameShadowCastRadius: 100, _authoredInstanceSyncOptions: {},
      _entityFrame: createRenderEntityFrame(),
    });
    const frame = () => {
      const rows = beginRenderEntityFrame(owner._entityFrame);
      classifyRenderEntity(rows, { id: 2201, type: 'ship' }, a);
      classifyRenderEntity(rows, { id: 2202, type: 'ship' }, b);
      endRenderEntityFrame(rows);
      owner._prepareInstanceFeed(0, true);
      assert.deepEqual(Object.keys(owner._presentedFaults ?? {}), []);
    };
    frame();
    assert.equal(lights.count, 2);
    const i = lamp.userData.spacefaceInstancePoolSlot, j = peer.userData.spacefaceInstancePoolSlot;
    const k = panel.userData.spacefaceInstancePoolSlot;
    const phase = leaf => {
      const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
      leaf.material.onBeforeCompile(shader);
      return Math.fround(shader.uniforms.sfLampShape.value.w);
    };
    assert.equal(lights.instanceColor.getX(i), phase(lamp));
    assert.equal(lights.instanceColor.getX(j), phase(peer));
    const otherGain = lights.instanceColor.getZ(j);
    const priorMatrix = lights.instanceMatrix.version;
    const hit = hull => a.userData.updateDamageState({ id: 2201, hull, hullMax: 100, data: { _reducedFlash: true } }, 2);
    hit(5);
    frame();
    assert.equal(lights.instanceColor.getZ(i), Math.fround(lamp.material.emissiveIntensity / lights.material.emissiveIntensity));
    assert.ok(lights.instanceColor.getZ(i) < otherGain);
    assert.equal(lights.instanceColor.getZ(j), otherGain, 'damage cannot dim the sister ship');
    assert.equal(lights.instanceMatrix.version, priorMatrix, 'a signal change leaves the pose buffer alone');
    const matrix = new THREE.Matrix4();
    assert.equal(panels.count, 1, 'only the sister ship still has a plate');
    panels.getMatrixAt(0, matrix);
    const peerPanel = authoredPackageInstance(b).nodes.get(fixture.secondaryId);
    assert.deepEqual(matrix.elements, peerPanel.matrixWorld.elements.map(Math.fround));
    assert.equal(panels.instanceColor.getX(0), 1, 'the remaining plate carries its own rim');
    hit(100);
    markPlowRim(a, 0.6);
    frame();
    panels.getMatrixAt(k, matrix);
    assert.ok(matrix.determinant() > 0, 'repair brings back the same fitted part');
    assert.equal(panels.instanceColor.getX(k), Math.fround(1.6));
    assert.equal(lights.instanceColor.getZ(i), otherGain);
    const leading = i === 0 ? a : b;
    leading.visible = false;
    syncAuthoredInstancePools(scene);
    assert.equal(lights.count, 1);
    assert.equal(lights.instanceColor.getX(0), phase(i === 0 ? peer : lamp),
      'lamp phase follows the ship into the compacted draw');
    assert.equal(panels.instanceColor.getX(0), i === 0 ? 1 : Math.fround(1.6));
    leading.visible = true;
    syncAuthoredInstancePools(scene);
    scene.remove(b);
    assert.equal(lamp.isMesh, true, 'collapse restores the private lamp');
    scene.remove(a);
    assert.equal(buffers.getDiagnostics().registeredOwners, 0);
  } finally {
    scene.clear();
    invalidatePartsLibraryCaches(renderer);
    restoreRuntime();
  }
});

test('retained package pools refresh the far visibility boundary when zoom changes', async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const fixture = await packageShipFixture();
  const options = {
    releaseMode: true,
    libraryScope: 'render-package-live-zoom-cull-test',
    bootstrapPlan: {},
    loadAuthoredPart: async () => fixture.record,
    prepareAuthoredPipelines: async () => ({ skipped: false }),
    prepareAuthoredGpuResidency: async () => ({ skipped: false }),
  };
  const restoreRuntime = installAuthoredAdmissionRuntime(scene, options);
  await preloadAuthoredPartLibrary(renderer, options);
  try {
    const near = await admitPackageShip('zoom-near', 100, renderer, scene, options);
    const boundary = await admitPackageShip('zoom-boundary', 690, renderer, scene, options);
    const distant = await admitPackageShip('zoom-distant', 1000, renderer, scene, options);
    const camera = new THREE.PerspectiveCamera(90, 16 / 9, 0.1, 5000);
    camera.lookAt(1000, 0, 0);
    camera.updateMatrixWorld(true);
    const authored = [near, boundary, distant].map((mesh) => ({
      mesh, visible: true, viewCulled: false, renderDirty: false,
    }));
    let frameId = 0;
    const sync = (liveZoom, zoom = 330) => ({ ...syncAuthoredInstancePools(scene, {
      camera, liveZoom, zoom, fov: 90, aspect: 16 / 9, tilt: 60,
      entityFrame: { frameId: ++frameId, authored }, authoredRecords: authored,
    }) });

    assert.equal(sync(NaN, 20).submittedInstanceSlots, 2,
      'an unavailable live zoom falls back to the requested zoom, culling the distant owner');
    assert.equal(sync(20).ownersVisited, 0, 'an unchanged boundary retains the cheap stable-frame path');
    const tinyChange = sync(20.05);
    assert.equal(tinyChange.ownersVisited, 0, 'small zoom movement inside a cull bin avoids a full resync');
    assert.equal(tinyChange.submittedInstanceSlots, 2, 'the outward-rounded boundary avoids premature culling');
    const expanded = sync(330);
    assert.equal(expanded.submittedInstanceSlots, 3, 'an expanded boundary brings the distant owner back');
    assert.equal(expanded.ownersVisited, 1, 'only the hull crossing the boundary needs its parts refreshed');
    const contracted = sync(20);
    assert.equal(contracted.submittedInstanceSlots, 2, 'a contracted boundary removes the distant owner');
    assert.equal(contracted.ownersVisited, 1, 'the two visible hulls keep their fitted matrices');
    camera.position.z += 2;
    const pan = sync(20);
    assert.equal(pan.ownersVisited, 0, 'a pan within the same visible set reuses every stationary hull');
    assert.equal(pan.submittedInstanceSlots, 2);
    camera.lookAt(-1000, 0, 0);
    assert.equal(sync(20).submittedInstanceSlots, 1, 'only the near hull overlaps the frustum padding');
    camera.position.x = -500;
    assert.equal(sync(20).submittedInstanceSlots, 0, 'moving beyond the padded hull clears its parts');
    camera.position.x = 0;
    camera.lookAt(1000, 0, 0);
    assert.equal(sync(20).submittedInstanceSlots, 2, 'the first frame back restores both hulls');
  } finally {
    for (const child of [...scene.children]) scene.remove(child);
    invalidatePartsLibraryCaches(renderer);
    restoreRuntime();
  }
});

test('hidden sector preparation defers package-pool promotion until exact boundary publication', async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const dynamicBuffers = createDynamicBufferCoordinator(scene);
  const fixture = await packageShipFixture();
  const preparedPoolTargets = [];
  const options = {
    releaseMode: true,
    libraryScope: 'render-package-hidden-sector-preparation-test',
    bootstrapPlan: {},
    loadAuthoredPart: async () => fixture.record,
    prepareAuthoredPipelines: async (subject) => {
      if (subject?.isInstancedMesh) {
        assert.equal(subject.parent, null);
        assert.equal(subject.count, 0);
        preparedPoolTargets.push(subject);
      }
      return { skipped: false };
    },
    prepareAuthoredGpuResidency: async () => ({ skipped: false }),
  };
  const restoreRuntime = installAuthoredAdmissionRuntime(scene, options);
  await preloadAuthoredPartLibrary(renderer, options);

  try {
    const current = await admitPackageShip('package-current-sector-owner', 0, renderer, scene, options);
    const currentInstance = authoredPackageInstance(current);
    const currentEligible = currentInstance.nodes.get('eligible');
    assert.equal(currentEligible.isMesh, true);

    const incoming = startPackageShip(
      'package-incoming-sector-owner',
      40,
      renderer,
      scene,
      options,
      {
        deferPackagePoolActivation: true,
        deferBoundaryPublication: true,
        overlapAuthoredPipelineCompile: false,
      },
    );
    incoming.visible = false;
    const completion = incoming.userData.authoredUpgradePromise;
    assert.ok(completion && typeof completion.then === 'function');
    assert.strictEqual(
      incoming.userData.requestAuthoredUpgrade(renderer, scene, {
        deferPackagePoolActivation: true,
        deferBoundaryPublication: true,
      }),
      completion,
      'one boundary exposes one stable admission settlement promise',
    );
    const receipt = await completion;
    assert.equal(receipt.error, null);
    assert.equal(receipt.result, true);
    assert.equal(incoming.userData.authoredAssetState, 'authored-prepared');

    const incomingInstance = authoredPackageInstance(incoming);
    const incomingEligible = incomingInstance.nodes.get('eligible');
    assert.equal(currentEligible.isMesh, true,
      'hidden preparation cannot promote the already-live direct candidate');
    assert.equal(incomingEligible.isMesh, true,
      'the prepared owner stays direct until publication activates the pool transaction');
    assert.equal(scene.children.some((object) => object.userData?.spacefaceInstancePool), false);
    assert.equal(dynamicBuffers.getDiagnostics().registeredOwners, 1,
      'the detached GPU backing is range-owned before publication without submitting a draw');
    assert.equal(preparedPoolTargets.length, 1, 'the exact eventual pool target is GPU-prepared once');
    assert.equal(preparedPoolTargets[0].parent, null);
    assert.equal(preparedPoolTargets[0].count, 0);

    assert.equal(publishPreparedAuthoredBoundary(incoming), true);
    assert.equal(incoming.userData.authoredAssetState, 'authored');
    syncAuthoredInstancePools(scene);
    const pools = scene.children.filter((object) => object.userData?.spacefaceInstancePool);
    assert.deepEqual(pools, preparedPoolTargets,
      'publication activates the same prepared target rather than rebuilding it');
    assert.equal(pools[0].count, 1,
      'the hidden incoming owner submits no slot before the final reveal');
    incoming.visible = true;
    syncAuthoredInstancePools(scene);
    assert.equal(pools[0].count, 2);
    assert.equal(dynamicBuffers.getDiagnostics().registeredOwners, 1);
    assert.strictEqual(currentInstance.nodes.get('eligible'), currentEligible);
    assert.strictEqual(incomingInstance.nodes.get('eligible'), incomingEligible);
    assert.equal(currentEligible.isMesh, false);
    assert.equal(incomingEligible.isMesh, false);

    assert.equal(publishPreparedAuthoredBoundary(incoming), true,
      'prepared-boundary publication is idempotent');
    assert.equal(scene.children.filter((object) => object.userData?.spacefaceInstancePool).length, 1);
    scene.remove(incoming);
    assert.equal(currentEligible.isMesh, true,
      'owner removal collapses the pool back to the surviving live direct candidate');
    assert.equal(scene.children.some((object) => object.userData?.spacefaceInstancePool), false);
    scene.remove(current);
  } finally {
    for (const child of [...scene.children]) scene.remove(child);
    invalidatePartsLibraryCaches(renderer);
    restoreRuntime();
  }
});

test('preparing ship cleanup failure remains journaled for generation quarantine and retry', async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const fixture = await packageShipFixture({ includeAuthoredNavLights: false });
  let stagedRoot = null;
  let failingMaterial = null;
  let restoreMaterialDispose = null;
  let failingInstance = null;
  let restoreInstanceDispose = null;
  let navLightMaterial = null;
  let instanceDisposeAttempts = 0;
  let fallbackNavMaterialDisposals = 0;
  let navMaterialDisposeListenerCalls = 0;
  let failedMaterialDisposeListenerCalls = 0;
  let detachedContextListeners = 0;
  const contextDisposeListener = () => {};
  const failedMaterialContextDisposeListener = (event) => {
    if (event.target === failingMaterial) failedMaterialDisposeListenerCalls++;
  };
  const navMaterialContextDisposeListener = (event) => {
    if (event.target === navLightMaterial) navMaterialDisposeListenerCalls++;
  };
  captureSimulatedRendererInstancedMeshDisposeRegistration(
    renderer,
    scene,
    contextDisposeListener,
    { material: navMaterialContextDisposeListener },
  );
  const options = {
    releaseMode: true,
    libraryScope: 'render-package-preparing-cleanup-retry-test',
    bootstrapPlan: {},
    loadAuthoredPart: async () => fixture.record,
    prepareAuthoredPipelines: async (subject) => {
      if (!subject?.isGroup || stagedRoot) return { skipped: false };
      stagedRoot = subject;
      const boundsProxy = subject.getObjectByName('GLTFKit_BoundsProxy');
      // Bounds geometry is fleet-shared and deliberately undisposable; its material is
      // owner-local and already belongs to the composition's strict cleanup journal.
      failingMaterial = boundsProxy?.material || null;
      assert.ok(failingMaterial && failingMaterial.userData?.spacefaceSharedAsset !== true);
      // Fallback nav lights are two plain meshes on the shared resident sphere geometry — a
      // per-ship InstancedMesh would owe a fresh instanceMatrix upload inside the round. The
      // owner-local leg they contribute is the shared cloned accent material; the disposable
      // object leg is the render-package instance itself.
      const fallbackNavLights = subject.getObjectByName('GLTFKit_Nav_Lights');
      assert.ok(
        fallbackNavLights?.isGroup
          && fallbackNavLights.children.length === 2
          && fallbackNavLights.children.every((light) => (
            light.isMesh && light.userData?.damageRole === 'navLight'
          )),
        'a whole-ship package without authored nav tags uses the owner-local fallback light material',
      );
      navLightMaterial = fallbackNavLights.children[0].material;
      assert.ok(fallbackNavLights.children.every((light) => light.material === navLightMaterial),
        'both fallback nav lights share one owner-local material');
      subject.traverse((object) => {
        const instance = object.userData?.renderPackageInstance;
        if (instance && !failingInstance) failingInstance = instance;
      });
      assert.ok(failingInstance, 'the prepared whole-ship owns its render-package instance');
      failingMaterial.addEventListener('dispose', failedMaterialContextDisposeListener);
      navLightMaterial.addEventListener('dispose', navMaterialContextDisposeListener);
      restoreInstanceDispose = failingInstance.dispose.bind(failingInstance);
      failingInstance.dispose = () => {
        instanceDisposeAttempts++;
        if (instanceDisposeAttempts === 1) {
          throw new Error('injected preparing ship instance cleanup refusal');
        }
        return restoreInstanceDispose();
      };
      const originalNavMaterialDispose = navLightMaterial.dispose.bind(navLightMaterial);
      navLightMaterial.dispose = () => {
        fallbackNavMaterialDisposals++;
        originalNavMaterialDispose();
      };
      restoreMaterialDispose = failingMaterial.dispose;
      failingMaterial.dispose = () => { throw new Error('injected preparing ship cleanup refusal'); };
      throw new Error('injected preparing ship pipeline failure');
    },
    prepareAuthoredGpuResidency: async () => ({ skipped: false }),
  };
  const restoreRuntime = installAuthoredAdmissionRuntime(scene, options);
  await preloadAuthoredPartLibrary(renderer, options);

  try {
    const boundary = startPackageShip(
      'package-preparing-cleanup-retry',
      0,
      renderer,
      scene,
      options,
      {
        deferPackagePoolActivation: true,
        deferBoundaryPublication: true,
        overlapAuthoredPipelineCompile: false,
      },
    );
    const receipt = await boundary.userData.authoredUpgradePromise;

    assert.ok(stagedRoot);
    assert.ok(receipt.error instanceof AggregateError);
    assert.match(receipt.error.message, /cleanup failed/i);
    assert.equal(typeof boundary.userData.__disposePreparedAuthoredBoundary, 'function',
      'a failed PREPARING cleanup remains owned by the boundary journal');
    assert.equal(stagedRoot.children.length, 0,
      'cleanup exhausts later graph teardown even though one resource disposer failed');
    // Registry detachment is unconditional on cleanup failure (PQ-033.02): a throwing dispose
    // must not pin the boundary and its whole prepared tree in preparedAuthoredRoots forever.
    // The boundary's parked disposer — not the context-loss registry — carries the retry journal.
    assert.equal(inspectAuthoredBoundaryRegistrations(scene, boundary).preparedRoots, 0,
      'the cleanup-blocked prepared ship still releases its prepared-roots registry entry');
    const contextReceipt = detachPreparedContextLossResources(scene, renderer);
    detachedContextListeners = contextReceipt.listenersDetached;
    assert.equal(contextReceipt.roots.includes(stagedRoot), false,
      'the released prepared root is no longer a context-loss discovery root');
    assert.equal(detachedContextListeners, 0,
      'no stale callbacks are detached once the failed prepared tree leaves the registry');
    assert.equal(instanceDisposeAttempts, 1);
    assert.equal(fallbackNavMaterialDisposals, 1,
      'owner-local fallback material cleanup is not skipped by an earlier resource failure');
    assert.equal(navMaterialDisposeListenerCalls, 1,
      'the owner-local material still delivers its live dispose listener');
    assert.equal(failedMaterialDisposeListenerCalls, 0,
      'the refused owner-local material disposal never dispatched');

    failingMaterial.dispose = restoreMaterialDispose;
    assert.equal(await disposePreparedAuthoredBoundary(boundary), true);
    assert.equal(stagedRoot.children.length, 0);
    assert.equal(instanceDisposeAttempts, 2,
      'the journaled cleanup retries only the legs that failed');
    assert.equal(fallbackNavMaterialDisposals, 1,
      'retrying the failed journal does not redispose resources that already completed cleanup');
    assert.equal(navMaterialDisposeListenerCalls, 1);
    assert.equal(failedMaterialDisposeListenerCalls, 1,
      'the restored owner-local material dispose still delivers its live listener once');
    assert.equal(boundary.userData.__disposePreparedAuthoredBoundary, undefined);
    scene.remove(boundary);
  } finally {
    for (const child of [...scene.children]) scene.remove(child);
    invalidatePartsLibraryCaches(renderer);
    restoreRuntime();
  }
});

test('context loss detaches the exact minified Three InstancedMesh listener even with a same-name foreign callback', async () => {
  const webglObjectsSource = await readFile(new URL(
    '../node_modules/three/src/renderers/webgl/WebGLObjects.js',
    import.meta.url,
  ), 'utf8');
  const transformed = await transform(webglObjectsSource, {
    format: 'esm',
    minify: true,
    target: 'es2022',
  });
  const minifiedModuleUrl = `data:text/javascript;base64,${Buffer.from(transformed.code).toString('base64')}`;
  const { WebGLObjects: MinifiedWebGLObjects } = await import(minifiedModuleUrl);

  const renderer = {};
  const scene = new THREE.Scene();
  const geometry = new THREE.SphereGeometry(0.1, 6, 4);
  const material = new THREE.MeshBasicMaterial();
  const navLights = new THREE.InstancedMesh(geometry, material, 2);
  navLights.name = 'GLTFKit_Nav_Lights';
  scene.add(navLights);

  let anonymousForeignDisposals = 0;
  let sameNamedForeignDisposals = 0;
  let asyncForeignDisposals = 0;
  const anonymousForeign = () => { anonymousForeignDisposals++; };
  Object.defineProperty(anonymousForeign, 'name', { configurable: true, value: '' });
  const sameNamedForeign = () => { sameNamedForeignDisposals++; };
  navLights.addEventListener('dispose', anonymousForeign);
  navLights.addEventListener('dispose', sameNamedForeign);

  const releasedObjects = [];
  const removedAttributes = [];
  let frame = 0;
  const createMinifiedObjects = () => MinifiedWebGLObjects(
    { ARRAY_BUFFER: 0x8892 },
    { get: (_object, objectGeometry) => objectGeometry, update() {} },
    {
      update() {},
      remove(attribute) { removedAttributes.push(attribute); },
    },
    { releaseStatesOfObject(object) { releasedObjects.push(object); } },
    { render: { frame: ++frame } },
  );

  const firstObjects = createMinifiedObjects();
  firstObjects.update(navLights);
  const firstExactListener = navLights._listeners.dispose.find((listener) => (
    listener !== anonymousForeign && listener !== sameNamedForeign
  ));
  assert.equal(typeof firstExactListener, 'function');
  assert.notEqual(firstExactListener.name, 'onInstancedMeshDispose',
    'the real esbuild-minified Three registration no longer retains its source function name');
  Object.defineProperty(sameNamedForeign, 'name', {
    configurable: true,
    value: firstExactListener.name,
  });
  assert.equal(sameNamedForeign.name, firstExactListener.name,
    'a foreign listener may share the minified callback name without sharing provenance');
  captureSimulatedRendererInstancedMeshDisposeRegistration(renderer, scene, firstExactListener);
  releasedObjects.length = 0;
  removedAttributes.length = 0;

  const firstReceipt = detachPreparedContextLossResources(scene, renderer);
  assert.ok(firstReceipt.roots.includes(scene));
  assert.equal(firstReceipt.listenersDetached, 1);
  assert.equal(navLights.hasEventListener('dispose', anonymousForeign), true);
  assert.equal(navLights.hasEventListener('dispose', sameNamedForeign), true);
  navLights.dispose();
  assert.equal(anonymousForeignDisposals, 1);
  assert.equal(sameNamedForeignDisposals, 1);
  assert.equal(releasedObjects.includes(navLights), false,
    'the old renderer-context callback cannot run during later target disposal');

  const secondObjects = createMinifiedObjects();
  secondObjects.update(navLights);
  const secondExactListener = navLights._listeners.dispose.find((listener) => (
    listener !== anonymousForeign && listener !== sameNamedForeign
  ));
  assert.equal(typeof secondExactListener, 'function');
  assert.notStrictEqual(secondExactListener, firstExactListener,
    'a restored renderer generation owns a distinct exact callback identity');
  captureSimulatedRendererInstancedMeshDisposeRegistration(renderer, scene, secondExactListener);
  releasedObjects.length = 0;
  removedAttributes.length = 0;

  assert.equal(detachPreparedContextLossResources(scene, renderer).listenersDetached, 1);
  navLights.dispose();
  assert.equal(anonymousForeignDisposals, 2);
  assert.equal(sameNamedForeignDisposals, 2);
  assert.equal(releasedObjects.includes(navLights), false);

  const asyncForeign = () => { asyncForeignDisposals++; };
  await prepareAuthoredVisualPipelines(scene, {
    prepareAuthoredPipelines: async () => {
      await Promise.resolve();
      navLights.addEventListener('dispose', asyncForeign);
      return { skipped: false };
    },
  });
  assert.equal(detachPreparedContextLossResources(scene, renderer).listenersDetached, 0,
    'foreign listeners added during asynchronous admission are never renderer provenance');
  navLights.dispose();
  assert.equal(anonymousForeignDisposals, 3);
  assert.equal(sameNamedForeignDisposals, 3);
  assert.equal(asyncForeignDisposals, 1);
  geometry.dispose();
  material.dispose();
});

test('minified retail Three exposes its exact disposal callbacks before drawing and replaces them on restore', async () => {
  const { canvas, renderer, THREE } = await createActualMinifiedThreeRenderer();
  const scene = new THREE.Scene();
  const draws = renderer.info.render.calls;
  const firstCapture = prepareAuthoredInstancePoolsForContextLoss(scene, renderer);
  assert.equal(renderer.info.render.calls, draws);
  assert.equal(renderer.getRenderTarget(), null);
  assert.equal(firstCapture.provenanceStatus.complete, true);
  assert.deepEqual(firstCapture.provenanceStatus.listenerCounts, {
    instancedMeshes: 1,
    geometries: 1,
    materials: 2,
    textures: 1,
    renderTargets: 1,
  });
  const listenerSets = (registration) => ({
    instancedMeshes: [...registration.instancedMeshes],
    geometries: [...registration.geometries],
    materials: [...registration.materials],
    textures: [...registration.textures],
    renderTargets: [...registration.renderTargets],
  });
  const firstListeners = listenerSets(firstCapture.provenance);
  const sourceCallbackNames = new Set([
    'onGeometryDispose',
    'onInstancedMeshDispose',
    'onMaterialDispose',
    'onRenderTargetDispose',
    'onTextureDispose',
  ]);
  for (const [kind, listeners] of Object.entries(firstListeners)) {
    for (const listener of listeners) {
      assert.equal(sourceCallbackNames.has(listener.name), false,
        `${kind} uses an opaque identity emitted by the actual minified Three producer`);
    }
  }

  const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  texture.needsUpdate = true;
  const material = new THREE.MeshBasicMaterial({ map: texture, alphaTest: 0.5 });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.5, -0.5, 0,
    0.5, -0.5, 0,
    0, 0.5, 0,
  ], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([
    0, 0,
    1, 0,
    0.5, 1,
  ], 2));
  const target = new THREE.WebGLRenderTarget(1, 1);
  const mesh = new THREE.InstancedMesh(geometry, material, 1);
  mesh.count = 1;
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 10);
  camera.position.set(0, 0, 2);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const light = new THREE.DirectionalLight(0xffffff, 0);
  light.castShadow = true;
  light.position.set(0, 0, 2);
  light.shadow.mapSize.set(1, 1);
  scene.add(mesh, light, light.target);
  let foreignDisposals = 0;
  const foreign = () => { foreignDisposals++; };
  Object.defineProperty(foreign, 'name', {
    configurable: true,
    value: firstListeners.instancedMeshes[0].name,
  });
  const attachForeign = () => {
    for (const resource of [mesh, geometry, material, texture, target]) {
      resource.addEventListener('dispose', foreign);
    }
  };
  attachForeign();
  renderer.shadowMap.enabled = true;
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);

  const exactResources = (listeners) => [
    [mesh, listeners.instancedMeshes],
    [geometry, listeners.geometries],
    [material, listeners.materials],
    [texture, listeners.textures],
    [target, listeners.renderTargets],
  ];
  for (const [resource, exactListeners] of exactResources(firstListeners)) {
    assert.equal(resource.hasEventListener('dispose', foreign), true);
    for (const listener of exactListeners) {
      assert.equal(resource.hasEventListener('dispose', listener), true,
        'the same actual renderer generation owns the live resource registration');
    }
  }

  const firstPrepared = prepareAuthoredInstancePoolsForContextLoss(scene, renderer);
  const firstDetach = detachStaleWebGlDisposeListeners(
    [...firstPrepared.roots, target],
    firstPrepared.provenance,
  );
  assert.equal(firstDetach.provenanceComplete, true);
  assert.equal(firstDetach.listenersDetached, 6);
  for (const [resource, exactListeners] of exactResources(firstListeners)) {
    assert.equal(resource.hasEventListener('dispose', foreign), true);
    for (const listener of exactListeners) {
      assert.equal(resource.hasEventListener('dispose', listener), false);
    }
  }

  canvas.emit('webglcontextlost', { preventDefault() {} });
  canvas.emit('webglcontextrestored');
  const secondCapture = prepareAuthoredInstancePoolsForContextLoss(scene, renderer);
  assert.equal(secondCapture.provenanceStatus.complete, true);
  assert.notEqual([...secondCapture.provenance.geometries][0], firstListeners.geometries[0]);
  assert.deepEqual(secondCapture.provenanceStatus.listenerCounts, {
    instancedMeshes: 1,
    geometries: 1,
    materials: 2,
    textures: 1,
    renderTargets: 1,
  });
  const secondListeners = listenerSets(secondCapture.provenance);
  renderer.shadowMap.enabled = true;
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  for (const [resource, exactListeners] of exactResources(secondListeners)) {
    assert.equal(resource.hasEventListener('dispose', foreign), true);
    for (const listener of exactListeners) {
      assert.equal(resource.hasEventListener('dispose', listener), true,
        'the restored generation re-registers every callback it owns');
    }
  }

  const secondPrepared = prepareAuthoredInstancePoolsForContextLoss(scene, renderer);
  const secondDetach = detachStaleWebGlDisposeListeners(
    [...secondPrepared.roots, target],
    secondPrepared.provenance,
  );
  assert.equal(secondDetach.provenanceComplete, true);
  assert.equal(secondDetach.listenersDetached, 6);
  for (const resource of [mesh, geometry, material, texture, target]) {
    assert.equal(resource.hasEventListener('dispose', foreign), true);
  }

  scene.remove(mesh);
  scene.remove(light, light.target);
  mesh.dispose();
  geometry.dispose();
  material.dispose();
  texture.dispose();
  target.dispose();
  light.shadow.dispose();
  renderer.dispose();
  assert.equal(foreignDisposals, 5,
    'only the same-named foreign callbacks remain when live resources are finally disposed');
});

test('discarding a prepared hidden owner retires its detached pool without touching the live candidate', async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const dynamicBuffers = createDynamicBufferCoordinator(scene);
  const fixture = await packageShipFixture();
  let preparedTarget = null;
  const options = {
    releaseMode: true,
    libraryScope: 'render-package-hidden-sector-abort-test',
    bootstrapPlan: {},
    loadAuthoredPart: async () => fixture.record,
    prepareAuthoredPipelines: async (subject) => {
      if (subject?.isInstancedMesh) preparedTarget = subject;
      return { skipped: false };
    },
    prepareAuthoredGpuResidency: async () => ({ skipped: false }),
  };
  const restoreRuntime = installAuthoredAdmissionRuntime(scene, options);
  await preloadAuthoredPartLibrary(renderer, options);

  try {
    const current = await admitPackageShip('package-abort-current', 0, renderer, scene, options);
    const currentEligible = authoredPackageInstance(current).nodes.get('eligible');
    const incoming = startPackageShip(
      'package-abort-incoming',
      40,
      renderer,
      scene,
      options,
      {
        deferPackagePoolActivation: true,
        deferBoundaryPublication: true,
        overlapAuthoredPipelineCompile: false,
      },
    );
    incoming.visible = false;
    await incoming.userData.authoredUpgradePromise;
    assert.equal(incoming.userData.authoredAssetState, 'authored-prepared');
    assert.ok(preparedTarget);
    assert.equal(preparedTarget.parent, null);
    assert.equal(preparedTarget.count, 0);
    assert.equal(dynamicBuffers.getDiagnostics().registeredOwners, 1);
    let disposals = 0;
    preparedTarget.addEventListener('dispose', () => { disposals++; });

    scene.remove(incoming);
    assert.equal(disposals, 1, 'the unpublished detached target retires with its hidden owner');
    assert.equal(dynamicBuffers.getDiagnostics().registeredOwners, 0);
    assert.equal(scene.children.some((object) => object.userData?.spacefaceInstancePool), false);
    assert.equal(currentEligible.isMesh, true);
    assert.equal(currentEligible.visible, true);
    assert.equal(currentEligible.userData.spacefacePackagePoolCandidate, true);
    scene.remove(current);
  } finally {
    for (const child of [...scene.children]) scene.remove(child);
    invalidatePartsLibraryCaches(renderer);
    restoreRuntime();
  }
});

test('package pool allocation failure leaves the accepted first surface direct and retryable', async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const dynamicBuffers = createDynamicBufferCoordinator(scene);
  const fixture = await packageShipFixture();
  const options = {
    releaseMode: true,
    libraryScope: 'render-package-ship-pool-failure-test',
    bootstrapPlan: {},
    loadAuthoredPart: async () => fixture.record,
  };
  await preloadAuthoredPartLibrary(renderer, options);

  try {
    const first = await admitPackageShip('package-failure-a', 0, renderer, scene, options);
    const firstEligible = authoredPackageInstance(first).nodes.get('eligible');
    // Refuse the second owner's 'removed' release registration — the last commit inside
    // allocateInstance, after its slot and zero matrix are already written. The promotion
    // transaction must roll back the detached chunk it just created (and the first owner's
    // committed slot) without suppressing the accepted direct mesh.
    const failed = startPackageShip('package-failure-b', 40, renderer, scene, options);
    let releaseRegistrationRefused = false;
    const boundaryAddEventListener = failed.addEventListener.bind(failed);
    failed.addEventListener = (type, listener) => {
      if (type === 'removed' && !releaseRegistrationRefused) {
        releaseRegistrationRefused = true;
        throw new Error('injected second-slot allocation failure');
      }
      return boundaryAddEventListener(type, listener);
    };
    for (let turn = 0; turn < 80
      && !['authored', 'unavailable'].includes(failed.userData.authoredAssetState); turn++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    failed.addEventListener = boundaryAddEventListener;

    assert.equal(releaseRegistrationRefused, true,
      'the second owner reached pool-slot release registration');
    assert.equal(failed.userData.authoredAssetState, 'unavailable');
    assert.equal(firstEligible.isMesh, true, 'failed repetition never suppresses the accepted direct mesh');
    assert.equal(firstEligible.visible, true);
    assert.equal(firstEligible.userData.spacefacePackagePoolCandidate, true);
    assert.equal(scene.children.some((object) => object.userData?.spacefaceInstancePool), false,
      'partial allocation rolls back its detached chunk');
    assert.equal(dynamicBuffers.getDiagnostics().registeredOwners, 0);

    scene.remove(failed);
    const retry = await admitPackageShip('package-failure-c', 80, renderer, scene, options);
    syncAuthoredInstancePools(scene);
    const pool = scene.children.find((object) => object.userData?.spacefaceInstancePool);
    assert.ok(pool, 'the retained first candidate admits cleanly after the injected failure');
    assert.equal(pool.count, 2);
    scene.remove(first, retry);
    assert.equal(dynamicBuffers.getDiagnostics().registeredOwners, 0);
  } finally {
    for (const child of [...scene.children]) scene.remove(child);
    invalidatePartsLibraryCaches(renderer);
  }
});

test('package pool activation failure rolls back committed matrices and direct mesh identity', async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const dynamicBuffers = createDynamicBufferCoordinator(scene);
  const fixture = await packageShipFixture();
  let exactTarget = null;
  let injected = false;
  let activationMatrixWrites = 0;
  const options = {
    releaseMode: true,
    libraryScope: 'render-package-ship-pool-activation-failure-test',
    bootstrapPlan: {},
    loadAuthoredPart: async () => fixture.record,
    prepareAuthoredPipelines: async () => ({ skipped: false }),
    prepareAuthoredGpuResidency: async (subject) => {
      if (subject?.isInstancedMesh && !injected) {
        exactTarget = subject;
        injected = true;
        const setMatrixAt = subject.setMatrixAt.bind(subject);
        let failNext = true;
        subject.setMatrixAt = (...args) => {
          activationMatrixWrites++;
          if (failNext) {
            failNext = false;
            throw new Error('injected detached activation matrix commit failure');
          }
          return setMatrixAt(...args);
        };
      }
      return { skipped: false };
    },
  };
  const restoreRuntime = installAuthoredAdmissionRuntime(scene, options);
  await preloadAuthoredPartLibrary(renderer, options);

  try {
    const first = await admitPackageShip('package-activation-a', 0, renderer, scene, options);
    const firstEligible = authoredPackageInstance(first).nodes.get('eligible');
    let sharedGeometryDisposeCalls = 0;
    let sharedMaterialDisposeCalls = 0;
    const sharedGeometryDispose = firstEligible.geometry.dispose;
    const sharedMaterialDispose = firstEligible.material.dispose;
    firstEligible.geometry.dispose = function countedSharedGeometryDispose() {
      sharedGeometryDisposeCalls++;
      return sharedGeometryDispose.call(this);
    };
    firstEligible.material.dispose = function countedSharedMaterialDispose() {
      sharedMaterialDisposeCalls++;
      return sharedMaterialDispose.call(this);
    };
    const failed = await requestPackageShip('package-activation-b', 40, renderer, scene, options);

    assert.equal(failed.userData.authoredAssetState, 'unavailable');
    assert.ok(exactTarget);
    assert.equal(exactTarget.parent, null, 'failed activation never publishes its exact pool target');
    assert.equal(activationMatrixWrites, 1, 'rollback has no surviving draw rows to rewrite');
    assert.equal(exactTarget.count, 0, 'no failed activation can leak a submitted instance');
    assert.equal(exactTarget.visible, false);
    assert.equal(firstEligible.isMesh, true, 'activation failure restores the accepted direct renderer identity');
    assert.equal(firstEligible.visible, true);
    assert.equal(firstEligible.userData.spacefacePackagePoolCandidate, true);
    assert.equal(firstEligible.userData.spacefaceInstancePoolChunk, undefined);
    assert.equal(firstEligible.userData.spacefaceInstancePoolSlot, undefined);
    assert.equal(dynamicBuffers.getDiagnostics().registeredOwners, 0);
    assert.equal(sharedGeometryDisposeCalls, 0,
      'failed sibling preparation never disposes canonical geometry owned by the live ship');
    assert.equal(sharedMaterialDisposeCalls, 0,
      'failed sibling preparation never disposes a shared live material');
    firstEligible.geometry.dispose = sharedGeometryDispose;
    firstEligible.material.dispose = sharedMaterialDispose;

    const source = await readFile(new URL('../src/render/partsLibrary.js', import.meta.url), 'utf8');
    const admissionBody = source.slice(
      source.indexOf('function activateRenderPackagePoolAdmission'),
      source.indexOf('function activatePackageSlotsTransaction'),
    );
    assert.equal((admissionBody.match(/commitInstanceChunkMatrix\(chunk\)/g) || []).length, 0,
      'no unguarded final commit remains after proxy transfer/publication');

    scene.remove(failed);
    const retry = await admitPackageShip('package-activation-c', 80, renderer, scene, options);
    syncAuthoredInstancePools(scene);
    assert.equal(scene.children.filter((object) => object.userData?.spacefaceInstancePool).length, 1,
      'the restored direct candidate remains retryable after activation failure');
    scene.remove(first, retry);
  } finally {
    for (const child of [...scene.children]) scene.remove(child);
    invalidatePartsLibraryCaches(renderer);
    restoreRuntime();
  }
});

test('removing one owner during package pool admission restores the live direct candidate', async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const dynamicBuffers = createDynamicBufferCoordinator(scene);
  const fixture = await packageShipFixture();
  let exactTarget = null;
  let releasePoolPreparation;
  let gpuResidencyCalls = 0;
  let integratedPoolUploads = 0;
  let ownsPool;
  let staleObjectDisposals = 0;
  const contextDisposeListener = (event) => {
    if (event.target === exactTarget) staleObjectDisposals++;
  };
  captureSimulatedRendererInstancedMeshDisposeRegistration(
    renderer,
    scene,
    contextDisposeListener,
  );
  const poolPreparation = new Promise((resolve) => { releasePoolPreparation = resolve; });
  const options = {
    releaseMode: true,
    libraryScope: 'render-package-ship-pool-pending-removal-test',
    bootstrapPlan: {},
    loadAuthoredPart: async () => fixture.record,
    prepareAuthoredPipelines: async (subject, { isActive }) => {
      if (subject?.isInstancedMesh) {
        exactTarget = subject;
        ownsPool = isActive;
        await poolPreparation;
        // Flight can submit the upload inside the compile port, before returning to the
        // between-stage owner check in the parts library.
        if (isActive()) integratedPoolUploads++;
      }
      return { skipped: false };
    },
    prepareAuthoredGpuResidency: async () => {
      gpuResidencyCalls++;
      return { skipped: false };
    },
  };
  const restoreRuntime = installAuthoredAdmissionRuntime(scene, options);
  await preloadAuthoredPartLibrary(renderer, options);

  try {
    const first = await admitPackageShip('package-pending-a', 0, renderer, scene, options);
    const gpuResidencyCallsBeforeIncoming = gpuResidencyCalls;
    const firstEligible = authoredPackageInstance(first).nodes.get('eligible');
    const pending = startPackageShip('package-pending-b', 40, renderer, scene, options);
    for (let turn = 0; turn < 80 && !exactTarget; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.ok(exactTarget, 'the second root reaches exact detached pool admission');
    assert.equal(exactTarget.parent, null);
    assert.equal(exactTarget.count, 0);
    let disposals = 0;
    const disposeExactTarget = exactTarget.dispose.bind(exactTarget);
    exactTarget.dispose = () => {
      disposals++;
      return disposeExactTarget();
    };
    exactTarget.addEventListener('dispose', contextDisposeListener);

    assert.equal(ownsPool(), true);
    scene.remove(pending);
    assert.equal(firstEligible.isMesh, true);
    assert.equal(firstEligible.visible, true);
    assert.equal(firstEligible.userData.spacefacePackagePoolCandidate, true);
    assert.equal(firstEligible.userData.spacefaceInstancePoolChunk, undefined);
    assert.equal(firstEligible.userData.spacefaceInstancePoolSlot, undefined);
    assert.equal(exactTarget.parent, null);
    assert.equal(disposals, 0, 'logical cancellation cannot dispose a target still owned by GPU prep');
    assert.equal(dynamicBuffers.getDiagnostics().registeredOwners, 1,
      'the backing owner remains valid through the admitted preparation barrier');
    const contextReceipt = detachPreparedContextLossResources(scene, renderer);
    assert.ok(contextReceipt.roots.includes(exactTarget),
      'context loss retains visibility of a logically retired target until its prep barrier settles');
    assert.equal(contextReceipt.listenersDetached, 1);

    releasePoolPreparation();
    await pending.userData.authoredUpgradePromise;
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(disposals, 1, 'the cancelled detached target retires once after GPU prep settles');
    assert.equal(staleObjectDisposals, 0, 'old-context InstancedMesh cleanup was detached before disposal');
    assert.equal(dynamicBuffers.getDiagnostics().registeredOwners, 0);
    assert.equal(integratedPoolUploads, 0, 'the retired target cannot start an upload inside the compile port');
    assert.equal(gpuResidencyCalls, gpuResidencyCallsBeforeIncoming + 1,
      'owner cancellation after root compile prevents the detached pool from starting residency upload');
    assert.equal(firstEligible.isMesh, true, 'late preparation completion cannot re-promote the survivor');
    assert.equal(scene.children.some((object) => object.userData?.spacefaceInstancePool), false);
    scene.remove(first);
  } finally {
    releasePoolPreparation();
    for (const child of [...scene.children]) scene.remove(child);
    invalidatePartsLibraryCaches(renderer);
    restoreRuntime();
  }
});

test('pool residency names explicit empty-chunk retirement while its requesting boundary stays live', async () => {
  const renderer = {}, scene = new THREE.Scene();
  const fixture = await packageShipFixture();
  const gate = deferred();
  let poolOwner, compileOwner, snapshot;
  const options = {
    releaseMode: true, libraryScope: 'package-pool-retired-owner-snapshot', bootstrapPlan: {},
    loadAuthoredPart: async () => fixture.record,
    prepareAuthoredPipelines: async (subject, { isActive }) => {
      if (subject.isInstancedMesh) compileOwner = isActive;
      return { skipped: false };
    },
    prepareAuthoredGpuResidency: async (subject, admissionOptions) => {
      if (subject.isInstancedMesh) {
        poolOwner = admissionOptions.isActive;
        await gate.promise;
        snapshot = poolOwner.ownerSnapshot().nestedAdmissionOwner;
        assert.equal(poolOwner(), false);
        const error = new Error('Authored GPU residency owner became inactive before texture upload');
        error.name = 'AbortError';
        error.code = 'GPU_RESIDENCY_OWNER_INACTIVE';
        throw error;
      }
      return { skipped: false };
    },
  };
  const restoreRuntime = installAuthoredAdmissionRuntime(scene, options);
  await preloadAuthoredPartLibrary(renderer, options);
  let pending;
  try {
    const first = await admitPackageShip('pool-retired-first', 0, renderer, scene, options);
    pending = startPackageShip('pool-retired-requester', 40, renderer, scene, options);
    for (let turn = 0; turn < 80 && !poolOwner; turn++) await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(typeof poolOwner, 'function');
    assert.equal(poolOwner(), true);
    assert.equal(compileOwner(), true);
    assert.ok(compileOwner.ownerKey === poolOwner.ownerKey);
    assert.equal(poolOwner.ownerSnapshot().nestedAdmissionOwner.liveOwnerCount, 2);
    scene.remove(first);
    assert.equal(pending.parent, scene, 'the requesting boundary is still mounted');
    assert.equal(compileOwner(), false, 'the integrated port also sees independent retirement of the empty pool');
    assert.equal(compileOwner.ownerSnapshot().nestedAdmissionOwner.cancelled, true);
    gate.resolve();
    await pending.userData.authoredUpgradePromise;
    assert.equal(snapshot.ownerType, 'render-package-pool-admission');
    assert.equal(snapshot.cancelled, true);
    assert.equal(snapshot.poolRetiring, true);
    assert.equal(snapshot.liveSlotCount, 0);
    assert.equal(snapshot.liveOwnerCount, 0);
    assert.equal(snapshot.requestedOwnerActive, true, 'the pool retired independently of its live caller');
    assert.equal(pending.userData.authoredAssetState, 'authored');
    assert.equal(authoredPackageInstance(pending).nodes.get('eligible').isMesh, true,
      'the surviving caller publishes its ordinary direct authored surface');
  } finally {
    gate.resolve();
    if (pending) await pending.userData.authoredUpgradePromise;
    for (const child of [...scene.children]) scene.remove(child);
    invalidatePartsLibraryCaches(renderer);
    restoreRuntime();
  }
});

test('deferred pool retirement drains clean after object cleanup refusal', async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const dynamicBuffers = createDynamicBufferCoordinator(scene);
  const fixture = await packageShipFixture();
  const poolPreparation = deferred();
  let exactTarget = null;
  const options = {
    releaseMode: true,
    libraryScope: 'render-package-retirement-cleanup-retry-test',
    bootstrapPlan: {},
    loadAuthoredPart: async () => fixture.record,
    prepareAuthoredPipelines: async (subject) => {
      if (subject?.isInstancedMesh) {
        exactTarget = subject;
        await poolPreparation.promise;
      }
      return { skipped: false };
    },
    prepareAuthoredGpuResidency: async () => ({ skipped: false }),
  };
  const restoreRuntime = installAuthoredAdmissionRuntime(scene, options);
  await preloadAuthoredPartLibrary(renderer, options);

  try {
    const current = await admitPackageShip('package-retirement-current', 0, renderer, scene, options);
    const pending = startPackageShip(
      'package-retirement-pending',
      40,
      renderer,
      scene,
      options,
      {
        deferPackagePoolActivation: true,
        deferBoundaryPublication: true,
        overlapAuthoredPipelineCompile: false,
      },
    );
    pending.visible = false;
    for (let turn = 0; turn < 80 && !exactTarget; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.ok(exactTarget);
    const realDispose = exactTarget.dispose.bind(exactTarget);
    let disposeAttempts = 0;
    exactTarget.dispose = () => {
      disposeAttempts++;
      if (disposeAttempts === 1) throw new Error('injected retired target dispose refusal');
      return realDispose();
    };

    scene.remove(pending);
    poolPreparation.resolve();
    const receipt = await pending.userData.authoredUpgradePromise;
    // The detached-owner commit runs the parked disposer once and reports its cleanup refusal on
    // the warning channel; the admission error handler then drains the same journal, finds no
    // retryable leg left (the chunk is already retired), and lets the job settle as 'unavailable'.
    assert.equal(receipt.status, 'unavailable');
    assert.equal(pending.userData.authoredAssetState, 'unavailable');
    assert.equal(disposeAttempts, 1);
    // Chunk retirement is deliberately unconditional (PQ-033.02): a failed GPU-side dispose must
    // still release retiringChunks, or a half-finalized chunk pins itself — and the boundary that
    // owns it — forever. The retired chunk can never be re-finalized, so no journal remains parked.
    assert.equal(detachPreparedContextLossResources(scene, renderer).roots.includes(exactTarget), false,
      'a cleanup-blocked retired chunk still leaves the context-loss registry');
    assert.equal(dynamicBuffers.getDiagnostics().registeredOwners, 0,
      'successful earlier cleanup steps are retained while only the failed object disposal is refused');
    assert.equal(pending.userData.__disposePreparedAuthoredBoundary, undefined,
      'the drained journal self-deletes once no retryable cleanup leg remains');

    assert.equal(await disposePreparedAuthoredBoundary(pending), false,
      'no parked disposer survives a drain that left nothing to retry');
    assert.equal(disposeAttempts, 1,
      'a registry-released retired chunk is never re-finalized');
    assert.equal(detachPreparedContextLossResources(scene, renderer).roots.includes(exactTarget), false);
    assert.equal(pending.userData.__disposePreparedAuthoredBoundary, undefined);
    scene.remove(current);
  } finally {
    poolPreparation.resolve();
    for (const child of [...scene.children]) scene.remove(child);
    invalidatePartsLibraryCaches(renderer);
    restoreRuntime();
  }
});

test('removing the current owner during hidden preparation leaves the incoming root direct', async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const dynamicBuffers = createDynamicBufferCoordinator(scene);
  const fixture = await packageShipFixture();
  const poolPreparation = deferred();
  let exactTarget = null;
  const options = {
    releaseMode: true,
    libraryScope: 'render-package-current-owner-pending-removal-test',
    bootstrapPlan: {},
    loadAuthoredPart: async () => fixture.record,
    prepareAuthoredPipelines: async (subject) => {
      if (subject?.isInstancedMesh) {
        exactTarget = subject;
        await poolPreparation.promise;
      }
      return { skipped: false };
    },
    prepareAuthoredGpuResidency: async () => ({ skipped: false }),
  };
  const restoreRuntime = installAuthoredAdmissionRuntime(scene, options);
  await preloadAuthoredPartLibrary(renderer, options);

  try {
    const current = await admitPackageShip('package-current-pending-remove', 0, renderer, scene, options);
    const incoming = startPackageShip('package-incoming-pending-survivor', 40, renderer, scene, options);
    for (let turn = 0; turn < 80 && !exactTarget; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.ok(exactTarget);
    let disposals = 0;
    exactTarget.addEventListener('dispose', () => { disposals++; });

    scene.remove(current);
    assert.strictEqual(incoming.parent, scene);
    assert.equal(disposals, 0);
    assert.equal(dynamicBuffers.getDiagnostics().registeredOwners, 1);

    poolPreparation.resolve();
    await incoming.userData.authoredUpgradePromise;
    await new Promise((resolve) => setTimeout(resolve, 0));
    const incomingEligible = authoredPackageInstance(incoming).nodes.get('eligible');
    assert.equal(disposals, 1);
    assert.equal(dynamicBuffers.getDiagnostics().registeredOwners, 0);
    assert.equal(incomingEligible.isMesh, true, 'late settlement cannot promote the sole survivor');
    assert.equal(incomingEligible.userData.spacefacePackagePoolCandidate, true);
    assert.equal(scene.children.some((object) => object.userData?.spacefaceInstancePool), false);
    scene.remove(incoming);
  } finally {
    poolPreparation.resolve();
    for (const child of [...scene.children]) scene.remove(child);
    invalidatePartsLibraryCaches(renderer);
    restoreRuntime();
  }
});

test('an authored hull publishes before its pending package pool and attaches it on settle', async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const fixture = await packageShipFixture();
  const poolPreparation = deferred();
  let poolTarget = null;
  const options = {
    releaseMode: true,
    libraryScope: 'render-package-hull-before-pools-test',
    bootstrapPlan: {},
    loadAuthoredPart: async () => fixture.record,
    prepareAuthoredPipelines: async (subject) => {
      if (subject?.isInstancedMesh) {
        poolTarget = subject;
        await poolPreparation.promise;
      }
      return { skipped: false };
    },
    prepareAuthoredGpuResidency: async () => ({ skipped: false }),
  };
  const restoreRuntime = installAuthoredAdmissionRuntime(scene, options);
  await preloadAuthoredPartLibrary(renderer, options);

  try {
    const current = await admitPackageShip('hull-publish-current', 0, renderer, scene, options);
    const currentEligible = authoredPackageInstance(current).nodes.get('eligible');
    const incoming = startPackageShip('hull-publish-incoming', 40, renderer, scene, options);
    for (let turn = 0; turn < 80 && !poolTarget; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.ok(poolTarget, 'the repeated authored part parks in a detached pool admission');
    for (let turn = 0; turn < 80 && incoming.userData.authoredAssetState !== 'authored'; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    // The hull publishes on its own root compile+residency — the still-draining pool
    // sibling can no longer hold the graft (INV-11).
    assert.equal(incoming.userData.authoredAssetState, 'authored',
      'the ship publishes while its package pool is still admitting');
    const incomingEligible = authoredPackageInstance(incoming).nodes.get('eligible');
    assert.equal(poolTarget.parent, null, 'an unready pool chunk never enters the drawn scene');
    assert.equal(poolTarget.userData.spacefacePackageAdmissionPending, true);
    assert.equal(poolTarget.count, 0, 'no unlinked instance slot is submitted');
    assert.equal(incomingEligible.isMesh, true,
      'a pool-owned part keeps its accepted direct surface until the instanced draw is armed');
    assert.equal(currentEligible.isMesh, true,
      'the already-published sibling part keeps drawing direct through the wait — no pop');

    poolPreparation.resolve();
    for (let turn = 0; turn < 80 && poolTarget.parent !== scene; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.equal(poolTarget.parent, scene,
      'the settled admission attaches its pooled draw to the published scene');
    assert.equal(poolTarget.userData.spacefacePackageAdmissionPending, undefined);
    assert.equal(poolTarget.count, 2, 'both live owners submit their instance slot');
    assert.equal(incomingEligible.isMesh, false,
      'the pooled part swaps onto the linked instanced draw once armed');
    assert.equal(currentEligible.isMesh, false);
    assert.equal(incoming.userData.authoredAssetState, 'authored');
    scene.remove(current, incoming);
  } finally {
    poolPreparation.resolve();
    for (const child of [...scene.children]) scene.remove(child);
    invalidatePartsLibraryCaches(renderer);
    restoreRuntime();
  }
});

test('an opening captures its plan only after every in-flight pool promotion has landed', async () => {
  // Again reuses the cooked arena: the new cast's hulls publish on root readiness while their
  // pooled parts are still preparing. A promotion that lands inside the capture swaps a direct
  // leaf for a scene chunk between the plan's walk and its census, and the launch fails.
  const renderer = {};
  const scene = new THREE.Scene();
  const fixture = await packageShipFixture();
  const poolPreparation = deferred();
  let poolTarget = null;
  const options = {
    releaseMode: true,
    libraryScope: 'render-package-opening-pool-promotion-test',
    bootstrapPlan: {},
    loadAuthoredPart: async () => fixture.record,
    prepareAuthoredPipelines: async (subject) => {
      if (subject?.isInstancedMesh) {
        poolTarget = subject;
        await poolPreparation.promise;
      }
      return { skipped: false };
    },
    prepareAuthoredGpuResidency: async () => ({ skipped: false }),
  };
  const restoreRuntime = installAuthoredAdmissionRuntime(scene, options);
  await preloadAuthoredPartLibrary(renderer, options);

  try {
    const current = await admitPackageShip('opening-pool-current', 0, renderer, scene, options);
    const incoming = startPackageShip('opening-pool-incoming', 40, renderer, scene, options);
    for (let turn = 0; turn < 80 && !(poolTarget && incoming.userData.authoredAssetState === 'authored'); turn++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.equal(incoming.userData.authoredAssetState, 'authored', 'the hull is published, so the ship gate passes it');
    assert.ok(poolTarget && poolTarget.parent === null, 'its pooled part is still preparing off the scene');
    assert.equal(pendingAuthoredInstancePoolPromotions(scene).length, 1, 'the in-flight promotion is visible');
    const incomingEligible = authoredPackageInstance(incoming).nodes.get('eligible');

    const plan = { complete: true, firstPlayablePipelineSet: { complete: true }, drawLeaves: [] };
    const seen = [];
    const look = () => ({ chunkDrawn: poolTarget.parent === scene, leafDirect: incomingEligible.isMesh });
    const render = {
      // The renderer's own port: state.render.pendingPoolPromotions.
      pendingPoolPromotions: () => pendingAuthoredInstancePoolPromotions(scene),
      async prepareOpeningFirstPicture() {
        // The promotion lands a few turns into the opening, as it does on the probe's Again.
        setTimeout(() => poolPreparation.resolve(), 0);
        return true;
      },
      *captureOpeningSubmissionPlanSteps() {
        seen.push(look());
        yield;
        seen.push(look());
        return plan;
      },
      async drainOpeningSubmissionPlan() { return { materials: 1 }; },
      async prepareOpeningGpuResources() { return { skipped: false, openingSubmissionPlan: plan }; },
    };
    const result = await admitOpeningPicture(render, {
      yieldToMain: () => new Promise((resolve) => setTimeout(resolve, 0)),
    });
    assert.equal(result.plan, plan);
    assert.deepEqual(seen, [
      { chunkDrawn: true, leafDirect: false },
      { chunkDrawn: true, leafDirect: false },
    ], 'the capture walks one settled draw form from its first step to its last');
    assert.equal(pendingAuthoredInstancePoolPromotions(scene).length, 0);
    scene.remove(current, incoming);
  } finally {
    poolPreparation.resolve();
    for (const child of [...scene.children]) scene.remove(child);
    invalidatePartsLibraryCaches(renderer);
    restoreRuntime();
  }
});

test('removing the current owner from a READY hidden pool keeps later publication direct', async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const dynamicBuffers = createDynamicBufferCoordinator(scene);
  const fixture = await packageShipFixture();
  let exactTarget = null;
  let staleObjectDisposals = 0;
  const minifiedObjectDispose = (event) => {
    if (event.target === exactTarget) staleObjectDisposals++;
  };
  captureSimulatedRendererInstancedMeshDisposeRegistration(
    renderer,
    scene,
    minifiedObjectDispose,
  );
  const options = {
    releaseMode: true,
    libraryScope: 'render-package-ready-current-owner-removal-test',
    bootstrapPlan: {},
    loadAuthoredPart: async () => fixture.record,
    prepareAuthoredPipelines: async (subject) => {
      if (subject?.isInstancedMesh) {
        exactTarget = subject;
        subject.addEventListener('dispose', minifiedObjectDispose);
      }
      return { skipped: false };
    },
    prepareAuthoredGpuResidency: async () => ({ skipped: false }),
  };
  const restoreRuntime = installAuthoredAdmissionRuntime(scene, options);
  await preloadAuthoredPartLibrary(renderer, options);

  try {
    const current = await admitPackageShip('package-ready-current-remove', 0, renderer, scene, options);
    const incoming = startPackageShip(
      'package-ready-incoming-survivor',
      40,
      renderer,
      scene,
      options,
      {
        deferPackagePoolActivation: true,
        deferBoundaryPublication: true,
        overlapAuthoredPipelineCompile: false,
      },
    );
    incoming.visible = false;
    await incoming.userData.authoredUpgradePromise;
    assert.equal(incoming.userData.authoredAssetState, 'authored-prepared');
    assert.ok(exactTarget);
    const incomingEligible = authoredPackageInstance(incoming).nodes.get('eligible');
    assert.equal(detachPreparedContextLossResources(scene, renderer).listenersDetached, 1);

    scene.remove(current);
    assert.equal(dynamicBuffers.getDiagnostics().registeredOwners, 0);
    assert.equal(staleObjectDisposals, 0);
    assert.equal(incomingEligible.isMesh, true);
    assert.equal(publishPreparedAuthoredBoundary(incoming), true);
    incoming.visible = true;
    syncAuthoredInstancePools(scene);
    assert.equal(incoming.userData.authoredAssetState, 'authored');
    assert.equal(incomingEligible.isMesh, true);
    assert.equal(scene.children.some((object) => object.userData?.spacefaceInstancePool), false);
    scene.remove(incoming);
  } finally {
    for (const child of [...scene.children]) scene.remove(child);
    invalidatePartsLibraryCaches(renderer);
    restoreRuntime();
  }
});

async function admitPackageShip(id, x, renderer, scene, options) {
  const boundary = await requestPackageShip(id, x, renderer, scene, options);
  assert.equal(boundary.userData.authoredAssetState, 'authored');
  return boundary;
}

async function requestPackageShip(id, x, renderer, scene, options) {
  const boundary = startPackageShip(id, x, renderer, scene, options);
  for (let turn = 0; turn < 80 && !['authored', 'unavailable'].includes(boundary.userData.authoredAssetState); turn++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return boundary;
}

// Mirrors directAuthoredAdmissionSubstrate() in src/render/visualOverrides.js — the mount a real
// render-package pilot receives: a zero-draw ownership slot plus one shared abstract resolving
// marker. The live compose gate (mayComposeAuthoredShipLive) deliberately refuses a readable
// procedural hull — a second authored identity must never pop over a body the player is already
// reading — so a fixture that mounts a visible box hull settles 'procedural-settled' before the
// package pipeline runs, while the real substrate admits the authored body directly.
const PACKAGE_SUBSTRATE_MARKER_GEOMETRY = new THREE.OctahedronGeometry(1, 0);
PACKAGE_SUBSTRATE_MARKER_GEOMETRY.userData.spacefaceSharedAsset = true;
const PACKAGE_SUBSTRATE_MARKER_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0x39496b,
  emissive: 0x2b4a72,
  emissiveIntensity: 0.6,
  roughness: 0.9,
  metalness: 0.05,
  transparent: true,
  opacity: 0.5,
  depthWrite: false,
});
PACKAGE_SUBSTRATE_MARKER_MATERIAL.userData.spacefaceSharedAsset = true;

function directAdmissionSubstrateFor(entity) {
  const root = new THREE.Group();
  root.name = `${entity.data.defId}_DirectAuthoredAdmission`;
  root.visible = false;
  root.userData.kind = 'ship';
  root.userData.authoredAdmissionSubstrate = true;
  const marker = new THREE.Mesh(PACKAGE_SUBSTRATE_MARKER_GEOMETRY, PACKAGE_SUBSTRATE_MARKER_MATERIAL);
  marker.name = 'AuthoredResolvingMarker';
  const radius = Math.max(4, Number.isFinite(entity.radius) ? entity.radius : 6);
  marker.scale.set(radius * 1.7, radius * 0.3, radius * 0.85);
  marker.userData.spacefaceSharedAsset = true;
  marker.userData.authoredResolvingMarker = true;
  root.add(marker);
  root.userData.resolvingMarker = marker;
  root.userData.authoredResolvingMarker = true;
  root.userData.authoredAdmissionTemporaryDrawables = 1;
  root.userData.shipConstruction = 'authored-direct';
  root.userData.assetId = 'DIRECT_AUTHORED_ADMISSION';
  root.userData.renderContract = {
    assetBoundary: 'resident authored identity admission substrate',
    gracefulFallback: false,
    temporaryDrawables: 1,
  };
  return root;
}

function startPackageShip(id, x, renderer, scene, options, requestOptions = {}) {
  const entity = {
    id,
    type: 'ship',
    alive: true,
    team: 2,
    factionId: 'faction_union',
    radius: 20,
    pos: { x, z: 0 },
    data: {
      defId: 'ship_mule',
      trafficRole: 'hauler',
      sectorId: 'sector_helios_prime',
    },
  };
  const fallback = directAdmissionSubstrateFor(entity);
  const boundary = wrapShipWithAuthoredParts(entity, fallback, options);
  entity.mesh = boundary;
  boundary.position.x = x;
  scene.add(boundary);
  boundary.userData.requestAuthoredUpgrade(renderer, scene, requestOptions);
  return boundary;
}

function authoredPackageInstance(boundary) {
  let instance = null;
  boundary.traverse((object) => {
    if (!instance && object.userData?.renderPackageInstance) instance = object.userData.renderPackageInstance;
  });
  assert.ok(instance, 'admitted authored ship exposes its retained package instance');
  return instance;
}

function installAuthoredAdmissionRuntime(scene, options) {
  const previousWindow = globalThis.window;
  globalThis.window = {
    ...(previousWindow || {}),
    SF: {
      state: {
        mode: 'flight',
        render: {
          scene,
          compileObjectPipelines: options.prepareAuthoredPipelines,
          prepareAuthoredGpuResidency: options.prepareAuthoredGpuResidency,
        },
        world: { currentSectorId: 'sector_helios_prime' },
      },
    },
  };
  return () => {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  };
}

async function packageShipFixture({ includeAuthoredNavLights = true, forgeStatus = false, repeatedFitting = false } = {}) {
  const heliosMetadata = JSON.parse(await readFile(new URL(
    '../assets/ships/release/render-packages/helios-span/render-package.json', import.meta.url,
  ), 'utf8'));
  // Forge Span (tools/blender/forge/ships/helios_span.py) sheds a roof point-defence mount.
  const realSecondary = heliosMetadata.runtime.primitives.find((primitive) => (
    /^LOD0_/.test(primitive.name) && primitive.tags?.damageRole === 'secondary'
  ));
  assert.ok(realSecondary, 'the production Helios Span package exposes its damage-secondary gun assembly');
  const geometry = new THREE.BoxGeometry(4, 2, 3);
  const opaque = new THREE.MeshStandardMaterial({ color: 0x8090a0, roughness: 0.7, metalness: 0.3 });
  const entries = [{ id: 'eligible', tags: Object.freeze({ lod: 'lod0', tint: 'hull', instance: true }) }];
  const add = (id, tags = {}, configure = null) => entries.push({ id, tags: Object.freeze(tags), configure });
  if (repeatedFitting) add('eligible-sibling', entries[0].tags, mesh => { mesh.position.z = 2; });
  add('transparent', {}, (mesh) => { mesh.material = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5 }); });
  add('canopy', { canopy: true });
  add('drive', { drive: 'core' });
  if (forgeStatus) {
    const nav = heliosMetadata.runtime.primitives.find(p => p.name.startsWith('LOD0_') && p.tags.damageRole === 'navLight');
    add('nav', nav.tags, mesh => {
      mesh.geometry = geometry.clone();
      mesh.material = new THREE.MeshStandardMaterial({ emissive: 0xff392a, emissiveIntensity: 3 });
      mesh.material.name = 'Material_Emissive_NavRed';
      mesh.material.userData = { spacefaceFinish: 'forge-v1', spacefaceMaterialRole: 'signal', forgeFinish: 'glow_red' };
      applyAuthoredMaterialProfile(mesh.material, 'signal', { assetId: 'SF_WHOLESHIP_HELIOS_SPAN', slot: 'hull' });
    });
  } else if (includeAuthoredNavLights) add('nav', { damageRole: 'navLight' });
  add('sensor', { damageRole: 'sensor' });
  add('armor', { damageRole: 'armor' });
  add(realSecondary.name, realSecondary.tags, forgeStatus ? mesh => {
    mesh.geometry = geometry.clone();
    mesh.material = new THREE.MeshStandardMaterial({ color: 0x46635a });
    mesh.material.name = 'Material_Armor';
    mesh.material.userData = { spacefaceFinish: 'forge-v1', spacefaceMaterialRole: 'hull', forgeFinish: 'paint' };
    applyAuthoredMaterialProfile(mesh.material, 'hull', { assetId: 'SF_WHOLESHIP_HELIOS_SPAN', slot: 'hull' });
  } : null);
  add('decal', { decal: true });
  add('layers', {}, (mesh) => { mesh.layers.set(2); });
  add('renderOrder', {}, (mesh) => { mesh.renderOrder = 3; });
  add('customDepth', {}, (mesh) => { mesh.customDepthMaterial = new THREE.MeshDepthMaterial(); });
  add('customDistance', {}, (mesh) => { mesh.customDistanceMaterial = new THREE.MeshDistanceMaterial(); });
  add('morph', {}, (mesh) => { mesh.morphTargetInfluences = [0]; mesh.morphTargetDictionary = { pose: 0 }; });

  const template = new THREE.Group();
  template.name = 'PackageShipRoot';
  const sources = [];
  for (const entry of entries) {
    const mesh = new THREE.Mesh(geometry, opaque);
    mesh.name = entry.id;
    mesh.userData.spacefaceTags = entry.tags;
    if (entry.configure) entry.configure(mesh);
    template.add(mesh);
    sources.push(mesh);
  }
  const renderPackage = {
    assetId: 'sf.render.fixture.helios-span',
    contentHash: '2'.repeat(64),
    createInstance(instanceOptions = {}) {
      const planSources = [template, ...sources];
      const objects = new Array(planSources.length);
      for (let i = 0; i < planSources.length; i++) {
        const source = planSources[i];
        const parentIndex = i === 0 ? -1 : 0;
        const created = instanceOptions.createNode?.({ source, planIndex: i, parentIndex });
        const object = created == null ? source.clone(false) : created;
        objects[i] = object;
        if (parentIndex >= 0) objects[parentIndex].add(object);
      }
      return {
        root: objects[0],
        planNodes: objects,
        nodes: new Map(entries.map((entry, index) => [entry.id, objects[index + 1]])),
        anchors: new Map(),
        dynamicGroups: new Map(),
        dispose() { return true; },
      };
    },
  };
  return {
    geometry,
    secondaryId: realSecondary.name,
    excludedIds: entries.slice(1).map((entry) => entry.id),
    record: {
      url: 'assets/ships/release/parts/wholeships/helios_span.glb',
      assetId: 'SF_WHOLESHIP_HELIOS_SPAN',
      slot: 'hull',
      bounds: { min: [-2, -1, -1.5], max: [2, 1, 1.5], size: [4, 2, 3], center: [0, 0, 0] },
      primitives: entries.map((entry) => ({
        key: `helios-span:${entry.id}`,
        name: entry.id,
        geometry,
        material: sources[entries.indexOf(entry)].material,
        matrix: new THREE.Matrix4(),
        tags: entry.tags,
      })),
      markers: [],
      renderPackage,
    },
  };
}

test('Foundry reserve transfers promoted slots and rejected roots release held template references', async () => {
  const scene = new THREE.Scene(), renderer = {}, fixture = await packageShipFixture();
  let touches = 0;
  const state = { mode: 'flight', entities: new Map(), world: { currentSectorId: 'sector_helios_prime' },
    run: { kind: 'survival', arenaId: 'helios_core' }, render: stageLoadSession({
      renderer, scene, 'paint.firstPlayableFrameAt': 1,
      compileObjectPipelines: async root => { root.userData.sfAdmittedOnce = true; return { skipped: false }; },
      prepareAuthoredGpuResidency: async () => ({ skipped: false }),
      touchSubjectExactTarget: async () => { touches++; return { skipped: false }; },
    }) };
  const previousWindow = globalThis.window;
  globalThis.window = { ...(previousWindow || {}), SF: { state } };
  const options = { releaseMode: true, libraryScope: 'foundry-reserve-pool-lifetime', bootstrapPlan: {},
    loadAuthoredPart: async url => ({ ...fixture.record, url, assetId: 'SF_WHOLESHIP_ASHLINE_DART' }) };
  const build = async id => {
    const spec = createFoundryFlightPreparationEntity({ ...makeSwarmStockVisualSpec('wasp_swarmer'), id });
    const root = wrapShipWithAuthoredParts(spec, directAdmissionSubstrateFor(spec), options);
    root.visible = false;
    scene.add(root);
    await root.userData.requestAuthoredUpgrade(renderer, scene, {
      ...options, deferBoundaryPublication: true, deferPackagePoolActivation: true,
    });
    return { spec, root };
  };
  const roots = [];
  try {
    await preloadAuthoredPartLibrary(renderer, options);
    const templateRefs = () => getFlightRootTemplateCacheDiagnostics().liveInstanceRefs;
    const seed = await build(1000); roots.push(seed.root);
    await disposeRejectedFoundryFlightBoundary(seed.root, state);
    const first = await build(1001); roots.push(first.root);
    const second = await build(1002); roots.push(second.root);
    const pivot = authoredPackageInstance(first.root).nodes.get('nav');
    let motionRoot = pivot;
    while (motionRoot.parent !== first.root) motionRoot = motionRoot.parent;
    pivot.visible = true;
    const restPosition = pivot.position.toArray();
    const restQuaternion = pivot.quaternion.toArray();
    pivot.name = 'MOTION_REUSE_RETRO';
    const motionBank = validateMotionBank({
      schema: 'spaceface.rigidMotionBank.v1', rigId: 'reuse_retro', sourceAssetId: 'SF_REUSE_RETRO',
      sourceGlbSha256: '0'.repeat(64), fps: 60,
      bindings: [{ id: 'reuse_retro', node: pivot.name, parent: null,
        restPose: { translation: restPosition, rotation: restQuaternion, scale: pivot.scale.toArray() }, requiredAtLod: [0] }],
      clips: [{ name: 'sweep', durationS: 1, loop: false, endMode: 'rest',
        channels: [{ group: 'reuse_retro', path: 'translation', times: [0, 0.5, 1], values: [0, 0, 0, 0, 1, 0, 0, 0, 0] }] }],
    });
    const controller = bindAuthoredMotion(motionRoot, motionBank);
    attachAuthoredMotionDriver(motionRoot, first.spec, [controller]);
    assert.equal(first.root.userData.authoredAssetState, 'authored-prepared');
    assert.equal(second.root.userData.authoredAssetState, 'authored-prepared');
    const slots = () => (dumpAuthoredInstancePoolState(scene)?.pools || []).flatMap(pool => pool.chunks)
      .reduce((total, chunk) => total + chunk.slots, 0);
    assert(slots() >= 2, 'the two same-family package candidates reserve active pool slots');
    const key = representativeCombatRecipeForEntity(first.spec).key;
    assert.equal(await stageFoundryFlightBoundary(first.spec, first.root, renderer, scene, { state, capacity: 1 }), true);
    reconcileFoundryFlightBoundaries(renderer, scene, state, [{ key, capacity: 2, warmCount: 2 }]);
    assert.equal(await stageFoundryFlightBoundary(second.spec, second.root, renderer, scene, { state, capacity: 2 }), true);
    assert.equal(touches, 2, 'each final attached root was verified');
    for (const { root } of [first, second]) {
      const retro = root.getObjectByName('Retro_Bow_Assembly');
      let promoted = 0;
      retro?.traverse(node => { if (node.userData.spacefaceInstanceProxy === true) promoted++; });
      assert(promoted > 0, 'stock retro hardware is among the transferred slots');
    }
    assert.equal(authoredPackageInstance(first.root).nodes.get('eligible').isMesh, false);
    assert.equal(authoredPackageInstance(second.root).nodes.get('eligible').isMesh, false);
    assert(slots() >= 2, 'moving the prepared owners off-scene preserves both promoted slots');
    const beforeRejected = templateRefs();
    const rejected = await build(1003); roots.push(rejected.root);
    assert.equal(templateRefs(), beforeRejected + 1);
    assert.equal(await stageFoundryFlightBoundary(rejected.spec, rejected.root, renderer, scene, { state, capacity: 2 }), false);
    await disposeRejectedFoundryFlightBoundary(rejected.root, state);
    assert.equal(templateRefs(), beforeRejected, 'rejected clone releases its template pin');
    assert(slots() >= 2, 'rejection preserves both staged siblings');
    // A freight stowaway reaches the claim as its packet row: the Wasp recipe's own data (no
    // stowaway flag), at the stowaway's radius and team. The flag is on the mirrored entity of the
    // same life. Reading it there is what lets the stowaway take a prepared hull instead of
    // composing one mid-fight and appearing late (reference capture: 'late ship_wasp never').
    const waspRecipe = representativeCombatRecipeForEntity(first.spec);
    const stowawayRow = { id: 1900, type: 'ship', alive: true, isPlayer: false, team: 2, radius: 6,
      factionId: waspRecipe.factionId, occupantGeneration: 7, visualRecipe: waspRecipe, data: { ...waspRecipe.data },
      pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, rot: 0 };
    assert.equal(describeFoundryFlightStock(stowawayRow, renderer, scene, state).key, null,
      'an off-size neutral Wasp row with no stowaway behind it is not stock');
    state.entities.set(1900, { id: 1900, type: 'ship', alive: true, team: 2, radius: 6, occupantGeneration: 6,
      data: { defId: 'ship_wasp', pl61Stowaway: true, ridingContainerId: 44 } });
    assert.equal(describeFoundryFlightStock(stowawayRow, renderer, scene, state).key, null,
      'an earlier life in the same id does not lend its stowaway flag');
    state.entities.get(1900).occupantGeneration = 7;
    const stowawayStock = describeFoundryFlightStock(stowawayRow, renderer, scene, state);
    assert.equal(stowawayStock.key, key, 'a stowaway packet row claims the prepared Wasp family');
    assert.equal(stowawayStock.reusable, 2, 'both prepared Wasp hulls fit the stowaway packet row');
    assert.equal(describeFoundryFlightStock(state.entities.get(1900), renderer, scene, state).key, key,
      'the mirrored stowaway itself names the same family');
    state.entities.delete(1900);
    const live = { ...makeSwarmStockVisualSpec('wasp_swarmer'), id: 2001, occupantGeneration: 8 };
    const claimed = takeFoundryFlightBoundary(live, renderer, scene, state);
    assert(claimed === first.root, 'the first live ship claims its prepared root');
    assert(Number.isSafeInteger(claimed.userData.foundryPreparedRecipeKey));
    assert.equal(touches, 2, 'claim makes no graphics calls');
    scene.add(claimed);
    syncAuthoredInstancePools(scene);
    claimed.userData.presentationOccupantGeneration = live.occupantGeneration;
    const firstControllers = authoredMotionControllersFor(live.id);
    assert(firstControllers.length === 1 && firstControllers[0] === controller, 'the first life owns the prepared motion');
    assert(controller.setState({ state: 'sweep', startTimeS: 0, generation: 9, noBridge: true }));
    controller.update(0.5);
    assert.notDeepEqual(pivot.position.toArray(), restPosition);
    const siblingLife = { ...live, id: 2002, occupantGeneration: 9 };
    assert(takeFoundryFlightBoundary(siblingLife, renderer, scene, state) === second.root, 'a concurrent life owns a different root');
    scene.add(second.root);
    second.root.userData.presentationOccupantGeneration = siblingLife.occupantGeneration;
    reconcileFoundryFlightBoundaries(renderer, scene, state, [{ key, capacity: 2, warmCount: 0 }]);
    assert.equal(parkFoundryFlightBoundary(second.root, renderer, scene, state, 5), true);
    assert.equal(parkFoundryFlightBoundary(claimed, renderer, scene, state, 5), true);
    assert.equal(authoredMotionControllersFor(live.id).length, 0);
    assert.deepEqual(pivot.position.toArray(), restPosition);
    assert.equal(controller.generation, -1);
    const next = { ...live, id: 2003, occupantGeneration: 10 };
    state.render.worldSubmittedFrames = 5;
    assert(takeFoundryFlightBoundary(next, renderer, scene, state) === null, 'a returned root waits for the next submission');
    state.render.worldSubmittedFrames = 6;
    const siblingNext = { ...live, id: 2004, occupantGeneration: 11 };
    assert(takeFoundryFlightBoundary(siblingNext, renderer, scene, state) === second.root,
      'the second response reuses the stock added at the larger capacity');
    scene.add(second.root);
    assert(takeFoundryFlightBoundary(next, renderer, scene, state) === claimed, 'the next life claims the retained root');
    const nextControllers = authoredMotionControllersFor(next.id);
    assert(nextControllers.length === 1 && nextControllers[0] === controller, 'the next life owns the reset motion');
    assert(controller.setState({ state: 'sweep', startTimeS: 20, generation: 1 }));
    assert.equal(touches, 2, 'return and second claim never trigger another link or upload');
    scene.add(claimed);
    scene.remove(claimed);
    const idleMesh = authoredPackageInstance(second.root).nodes.get('eligible');
    assert(idleMesh.isMesh || slots() >= 1, 'ordinary retirement preserves the other hull as a direct draw or pool slot');
    const beforeIdle = templateRefs();
    scene.remove(second.root);
    await disposePreparedAuthoredBoundary(second.root);
    assert.equal(templateRefs(), beforeIdle - 1, 'idle cleanup releases its template pin');
    assert.equal(slots(), 0);
    await disposePreparedAuthoredBoundary(claimed);
    assert.equal(authoredMotionControllersFor(next.id).length, 0);
  } finally {
    for (const root of roots) await disposeRejectedFoundryFlightBoundary(root, state);
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

// The sibling is composed through the ordinary package createNode/pool route. Its releases
// must not drain other levels or another boundary when an async demotion is refused.
for (const scenario of ['approach', 'protection', 'failure', 'stale', 'parked']) test(`ordinary LOD ${scenario} drains only its own package pool registrations`, async () => {
  const renderer = {}, scene = new THREE.Scene(), fixture = await packageShipFixture(), siblingFixture = await packageShipFixture();
  const camera = new THREE.PerspectiveCamera(60, 2, 1, 1000); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const viewport = { width: 1600, height: 800 }, entities = new Map();
  let gate = null, entered = null;
  const options = { releaseMode: true, libraryScope: 'lod-sibling-pool-lifetime', bootstrapPlan: {},
    loadAuthoredPart: async url => ({ ...(url.includes('_lod') ? siblingFixture.record : fixture.record), url, assetId: 'SF_WASP_PRODUCTION_V1' }),
    prepareAuthoredPipelines: async subject => {
      if (gate && !subject?.isInstancedMesh) { const pending = gate; gate = null; entered(); await pending; }
      return { skipped: false };
    },
    prepareAuthoredGpuResidency: async () => ({ skipped: false }),
  };
  const previousWindow = globalThis.window;
  globalThis.window = { ...(previousWindow || {}), SF: { state: { mode: 'flight', entities, camera: { obj: camera },
    world: { currentSectorId: 'sector_helios_prime' },
    render: stageLoadSession({ scene, viewport, 'paint.firstPlayableFrameAt': 1, compileObjectPipelines: options.prepareAuthoredPipelines,
      prepareAuthoredGpuResidency: options.prepareAuthoredGpuResidency }) } } };
  const waitUntil = async (fn, message) => { for (let i=0; i<500 && !fn(); i++) await new Promise(resolve => setTimeout(resolve, 0)); assert.ok(fn(), message); };
  const spawn = async id => {
    const entity = { id, type: 'ship', alive: true, team: 1, radius: 12, pos: {x:0,z:0}, data: { defId:'ship_wasp', lootTableId:'lancer_sniper' } };
    entities.set(id, entity);
    const boundary = wrapShipWithAuthoredParts(entity, directAdmissionSubstrateFor(entity), options);
    entity.mesh = boundary; scene.add(boundary);
    await boundary.userData.requestAuthoredUpgrade(renderer, scene);
    assert.equal(boundary.userData.authoredAssetState, 'authored');
    return { entity, boundary };
  };
  const slots = () => (dumpAuthoredInstancePoolState(scene)?.pools || []).flatMap(p => p.chunks).reduce((n, c) => n + c.slots, 0);
  const sample = ({entity, boundary}, px) => { boundary.userData.initialShipLodSample = { entity, px, at: performance.now(), protectedBody: false,
    camera, viewport, width: viewport.width, height: viewport.height, view: camera.matrixWorldInverse.elements.slice(), projection: camera.projectionMatrix.elements.slice() }; };
  try {
    await preloadAuthoredPartLibrary(renderer, options);
    const current = await spawn('lod-owner'), witness = await spawn('lod-witness'), siblingWitness = await spawn('lod-tier-witness');
    if (scenario !== 'parked') {
      sample(siblingWitness, 80); siblingWitness.boundary.userData.updateLod('lod1');
      const witnessTransition = siblingWitness.boundary.userData.wholeShipLodTransitionPromise; assert.ok(witnessTransition); await witnessTransition;
      assert.equal(siblingWitness.boundary.userData.wholeShipLodActiveLevel, 'lod1');
    }
    syncAuthoredInstancePools(scene);
    const active = current.boundary.userData.wholeShipLodRoots.lod0;
    const witnessLeaf = authoredPackageInstance(witness.boundary).nodes.get('eligible');
    assert.equal(slots(), 3, 'base tier slots stay retained while the other tier is a parked candidate');
    let release, reject; gate = new Promise((resolve, rejectGate) => { release = resolve; reject = rejectGate; });
    const started = new Promise(resolve => { entered = resolve; });
    sample(current, 80); current.boundary.userData.updateLod('lod1');
    const pending = current.boundary.userData.wholeShipLodTransitionPromise;
    assert.ok(pending); await started;
    assert.equal(slots(), scenario === 'parked' ? 3 : 5, 'the pending sibling owns a parked candidate or tier-specific pool slot');
    if (scenario === 'protection') { current.entity.data.boss = { kind: 'sector' }; current.boundary.userData.updateLod('lod1'); }
    else if (scenario !== 'failure') { sample(current, 160); current.boundary.userData.updateLod('lod0'); }
    if (scenario === 'stale') {
      sample(current, 80); current.boundary.userData.updateLod('lod1');
      const newer = current.boundary.userData.wholeShipLodTransitionPromise; assert.notEqual(newer, pending);
      await newer;
      assert.equal(current.boundary.userData.wholeShipLodActiveLevel, 'lod1');
      assert.equal(slots(), 6, 'new sibling survives while old preparation is still in flight');
      release(); await pending;
      await waitUntil(() => slots() === 5, 'stale completion releases its slot only');
      assert.equal(current.boundary.userData.wholeShipLodActiveLevel, 'lod1');
    } else {
      if (scenario === 'failure') reject(new Error('injected sibling prepare failure')); else release();
      await pending;
      await waitUntil(() => slots() === 3, 'abandoned sibling pool collapses back to its surviving candidate');
      assert.equal(active.parent, current.boundary);
      assert.equal(current.boundary.userData.wholeShipLodActiveLevel, 'lod0');
      assert.equal(witnessLeaf.isMesh, false, 'other live boundary keeps its pooled surface');
      delete current.entity.data.boss;
      if (scenario === 'parked') {
        sample(siblingWitness, 80); siblingWitness.boundary.userData.updateLod('lod1');
        const transition = siblingWitness.boundary.userData.wholeShipLodTransitionPromise; assert.ok(transition); await transition;
        assert.equal(slots(), 3, 'abandoned parked candidate cannot promote against the next owner');
        assert.equal(authoredPackageInstance(siblingWitness.boundary).nodes.get('eligible').isMesh, true);
      }
      sample(current, 80); current.boundary.userData.updateLod('lod1');
      const retry = current.boundary.userData.wholeShipLodTransitionPromise; assert.ok(retry); await retry;
      assert.equal(current.boundary.userData.wholeShipLodActiveLevel, 'lod1');
      assert.equal(slots(), 5);
    }
    sample(current, 160); current.boundary.userData.updateLod('lod0');
    assert.equal(current.boundary.userData.wholeShipLodActiveLevel, 'lod0');
    assert.equal(slots(), 5, 'the intentionally retained sibling remains reusable');
    const pools = scene.children.filter(o => o.userData?.spacefaceInstancePool);
    assert.equal(pools.length, 2, 'different LOD geometries never alias into one pool');
    assert.deepEqual(new Set(pools.map(p => p.geometry)), new Set([fixture.geometry, siblingFixture.geometry]));
    assert.equal(witnessLeaf.isMesh, false);
  } finally {
    for (const child of [...scene.children]) scene.remove(child);
    invalidatePartsLibraryCaches(renderer);
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});


test('retail Three shares one linked program across plain, instanced, and vertex-color shapes', () => {
  const canvas = createEventCanvas();
  const activeAttributes = [
    { name: 'position', location: 0, type: 0x8b52 },
    { name: 'normal', location: 1, type: 0x8b52 },
    { name: 'uv', location: 2, type: 0x8b51 },
    { name: 'color', location: 3, type: 0x8b52 },
    { name: 'instanceMatrix', location: 4, type: 0x8b5b },
    { name: 'instanceColor', location: 8, type: 0x8b52 },
  ];
  const context = createDeterministicWebGl2Context(canvas, activeAttributes);
  let created = 0;
  const createProgram = context.createProgram.bind(context);
  context.createProgram = () => { created += 1; return createProgram(); };
  const renderer = new RetailTHREE.WebGLRenderer({ canvas, context });
  const scene = new RetailTHREE.Scene();
  const camera = new RetailTHREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.z = 2;
  const geometry = new RetailTHREE.BufferGeometry();
  geometry.setAttribute('position', new RetailTHREE.BufferAttribute(new Float32Array([
    0, 0, 0, 1, 0, 0, 0, 1, 0,
  ]), 3));
  geometry.setAttribute('normal', new RetailTHREE.BufferAttribute(new Float32Array([
    0, 0, 1, 0, 0, 1, 0, 0, 1,
  ]), 3));
  const colored = geometry.clone();
  colored.setAttribute('color', new RetailTHREE.BufferAttribute(new Float32Array([
    1, 0, 0, 1, 0, 0, 1, 0, 0,
  ]), 3));
  const material = new RetailTHREE.MeshBasicMaterial({ vertexColors: true });
  const plain = new RetailTHREE.Mesh(geometry, material);
  const instanced = new RetailTHREE.InstancedMesh(geometry, material, 1);
  const coloredPlain = new RetailTHREE.Mesh(colored, material);
  scene.add(plain, instanced, coloredPlain);
  try {
    renderer.render(scene, camera);
    assert.equal(renderer.info.render.calls, 3);
    assert.equal(created, 1, 'object-shape spellings alias to one final shader before GL program creation');
  } finally {
    material.dispose();
    geometry.dispose();
    colored.dispose();
    renderer.dispose();
  }
});

test('attribute-heavy custom programs fall back instead of crossing MAX_VERTEX_ATTRIBS', async () => {
  const source = await readFile(new URL('../src/render/vfx/actionPrimitives.js', import.meta.url), 'utf8');
  const vertex = source.match(/const VERTEX = \/\* glsl \*\/`([\s\S]*?)`;/)?.[1];
  assert.ok(vertex, 'SF_ActionPrimitiveMatter vertex source is present');
  assert.equal((vertex.match(/attribute vec4 i/g) || []).length, 9);
  const activeAttributes = [
    { name: 'position', location: 0, type: 0x8b52 },
    ...['iOrigin', 'iPath', 'iShape', 'iTint', 'iMotion', 'iFinish', 'iLife', 'iBehavior', 'iPivot']
      .map((name, i) => ({ name, location: i + 1, type: 0x8b52 })),
  ];
  const canvas = createEventCanvas();
  const context = createDeterministicWebGl2Context(canvas, activeAttributes);
  const shaderSources = [];
  context.shaderSource = (_shader, text) => shaderSources.push(text);
  const renderer = new RetailTHREE.WebGLRenderer({ canvas, context });
  const scene = new RetailTHREE.Scene();
  const camera = new RetailTHREE.PerspectiveCamera(50, 1, 0.1, 100);
  const geometry = new RetailTHREE.BufferGeometry();
  geometry.setAttribute('position', new RetailTHREE.BufferAttribute(new Float32Array([
    0, 0, 0, 1, 0, 0, 0, 1, 0,
  ]), 3));
  const material = new RetailTHREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: 'void main(){gl_FragColor=vec4(1.0);}',
  });
  scene.add(new RetailTHREE.Mesh(geometry, material));
  try {
    renderer.render(scene, camera);
    const program = renderer.properties.get(material).currentProgram;
    assert.equal(program.spacefaceCanonicalVertexFeatures, false,
      'the nine-attribute action primitive never receives canonical instance/color attributes');
    assert.equal(shaderSources.some(text => text.includes('attribute mat4 instanceMatrix;') &&
      text.includes('uniform vec4 sfVertexFeatureFlags;')), false);
    assert.equal(shaderSources.filter(text => text.includes('attribute vec4 iBehavior;')).length, 1);
  } finally {
    material.dispose(); geometry.dispose(); renderer.dispose();
  }
});

test('a built-in material with injected attributes keeps shape-specific fallback programs', () => {
  const canvas = createEventCanvas();
  const activeAttributes = [
    { name: 'position', location: 0, type: 0x8b52 },
    { name: 'normal', location: 1, type: 0x8b52 },
    { name: 'uv', location: 2, type: 0x8b51 },
    { name: 'color', location: 3, type: 0x8b52 },
    { name: 'instanceMatrix', location: 4, type: 0x8b5b },
    { name: 'instanceColor', location: 8, type: 0x8b52 },
  ];
  const context = createDeterministicWebGl2Context(canvas, activeAttributes);
  const shaderSources = [];
  context.shaderSource = (_shader, text) => shaderSources.push(text);
  let created = 0;
  const createProgram = context.createProgram.bind(context);
  context.createProgram = () => { created += 1; return createProgram(); };
  const renderer = new RetailTHREE.WebGLRenderer({ canvas, context });
  const scene = new RetailTHREE.Scene();
  const camera = new RetailTHREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.z = 2;
  const geometry = new RetailTHREE.BufferGeometry();
  geometry.setAttribute('position', new RetailTHREE.BufferAttribute(new Float32Array([
    0, 0, 0, 1, 0, 0, 0, 1, 0,
  ]), 3));
  const material = new RetailTHREE.MeshBasicMaterial();
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>',
      '#include <common>\nattribute vec4 iHeavy;');
  };
  material.customProgramCacheKey = () => 'memory3-heavy-hook';
  scene.add(new RetailTHREE.Mesh(geometry, material), new RetailTHREE.InstancedMesh(geometry, material, 1));
  try {
    renderer.render(scene, camera);
    const program = renderer.properties.get(material).currentProgram;
    assert.equal(program.spacefaceCanonicalVertexFeatures, false);
    assert.equal(created, 2, 'plain and instanced fallback shapes cannot share one program');
    assert.equal(shaderSources.some(text => text.includes('sfVertexFeatureFlags')), false,
      'fallback programs use stock compile-time shape chunks');
  } finally {
    material.dispose(); geometry.dispose(); renderer.dispose();
  }
});


test('define-driven particle color fallback declares the stock vec4 color attribute', () => {
  const canvas = createEventCanvas();
  const activeAttributes = [
    { name: 'position', location: 0, type: 0x8b52 },
    { name: 'color', location: 1, type: 0x8b53 },
  ];
  const context = createDeterministicWebGl2Context(canvas, activeAttributes);
  const shaderSources = [];
  context.shaderSource = (_shader, text) => shaderSources.push(text);
  const renderer = new RetailTHREE.WebGLRenderer({ canvas, context });
  const scene = new RetailTHREE.Scene();
  const camera = new RetailTHREE.PerspectiveCamera(50, 1, 0.1, 100);
  const geometry = new RetailTHREE.BufferGeometry();
  geometry.setAttribute('position', new RetailTHREE.BufferAttribute(new Float32Array([
    0, 0, 0, 1, 0, 0, 0, 1, 0,
  ]), 3));
  geometry.setAttribute('color', new RetailTHREE.BufferAttribute(new Float32Array([
    1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
  ]), 4));
  const material = new RetailTHREE.ShaderMaterial({
    defines: { USE_COLOR_ALPHA: '' },
    vertexShader: '#include <color_pars_vertex>\nvoid main(){vColor=color;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: 'void main(){gl_FragColor=vec4(1.0);}',
  });
  scene.add(new RetailTHREE.Mesh(geometry, material));
  try {
    renderer.render(scene, camera);
    const vertex = shaderSources.find(text => text.includes('vColor=color'));
    assert.ok(vertex);
    assert.equal(vertex.includes('attribute vec4 color;'), true,
      'custom USE_COLOR_ALPHA defines keep the stock vec4 color attribute');
    assert.equal(vertex.includes('sfVertexFeatureFlags'), false);
  } finally {
    material.dispose(); geometry.dispose(); renderer.dispose();
  }
});

test('every player hull package validates its definition, sockets and referenced ids before cooking', async () => {
  const pilots = JSON.parse(await readFile('assets/ships/render-packages/pilots.json', 'utf8')).pilots;
  for (const ship of SHIPS) {
    const definition = shipDefinitionFor(ship.id);
    assert.equal(definition, ship);
    const { file: base, lod1, lod2 } = ship.package;
    for (const file of [base, lod1, lod2].filter(Boolean)) {
      const resolved = shipDefinitionForPackageFile(`assets/ships/release/parts/${file}`);
      assert.equal(resolved && resolved.id, ship.id, `${ship.id} owns ${file}`);
      const pilot = pilots.find((entry) => entry.sourceUrl.endsWith(`/${file.split('/').pop()}`));
      assert.ok(pilot, `${ship.id} package pilot exists for ${file}`);
      assert.equal(pilot.runtimeAssetId, definition.package.runtimeAssetId, `${ship.id} runtime identity for ${file}`);
      const metadata = JSON.parse(await readFile(pilot.metadataUrl, 'utf8'));
      assert.equal(validateShipPackageAgainstDefinition(metadata, definition), true);
    }
    assert.equal(shipDefinitionForPackageFile('assets/ships/release/parts/wholeships/unknown_hull.glb'), null);
  }

  const kestrel = shipDefinitionFor('ship_kestrel');
  const pilot = pilots.find((entry) => entry.key === kestrel.package.key);
  const metadata = JSON.parse(await readFile(pilot.metadataUrl, 'utf8'));
  assert.throws(() => validateShipPackageAgainstDefinition(metadata, null), /Missing ship definition/);

  const missingSocket = structuredClone(metadata);
  missingSocket.anchors = missingSocket.anchors.filter((anchor) => !String(anchor.nodeName).startsWith('SOCKET_Weapon_'));
  assert.throws(
    () => validateShipPackageAgainstDefinition(missingSocket, kestrel),
    /has weapon slots but package is missing a SOCKET_Weapon_\* socket/,
  );

  const missingEngineSocket = structuredClone(metadata);
  missingEngineSocket.anchors = missingEngineSocket.anchors.filter((anchor) => !String(anchor.nodeName).startsWith('SOCKET_Engine_'));
  assert.throws(
    () => validateShipPackageAgainstDefinition(missingEngineSocket, kestrel),
    /missing a SOCKET_Engine_\* socket/,
  );

  const danglingAnchor = structuredClone(metadata);
  danglingAnchor.anchors[0].parentNodeId = 'node_that_does_not_exist';
  assert.throws(
    () => validateShipPackageAgainstDefinition(danglingAnchor, kestrel),
    /references missing node node_that_does_not_exist/,
  );

  const danglingGroup = structuredClone(metadata);
  if (danglingGroup.dynamicGroups.length) {
    danglingGroup.dynamicGroups[0].nodeId = 'node_that_does_not_exist';
  } else {
    danglingGroup.dynamicGroups.push({ id: 'fixture.dynamic', nodeId: 'node_that_does_not_exist', kind: 'dynamic-surface' });
  }
  assert.throws(
    () => validateShipPackageAgainstDefinition(danglingGroup, kestrel),
    /dynamicGroup .* references missing node node_that_does_not_exist/,
  );
});
