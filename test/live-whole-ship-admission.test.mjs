import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import * as THREE from 'three';

import {
  authoredPreloadPlanForEntity,
  getFlightRootTemplateCacheDiagnostics,
  invalidatePartsLibraryCaches,
  isPackagedLiveWholeShipFile,
  markAuthoredBoundaryForReadmission,
  preloadAuthoredAssetsForEntity,
  preloadAuthoredPartLibrary,
  registerOwnerRelease,
  requiresProductionWholeShipForEntity,
  resolveRequiredWholeShipRecord,
  spawnableShipArchetypePrewarmUrls,
  wholeShipVisualForEntity,
  wrapShipWithAuthoredParts,
} from '../src/render/partsLibrary.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { hasBoundRigidMotionNode, motionBindDiagnostics } from '../src/contracts/motionBank.js';
import { loadMotionBank } from '../src/render/authoredMotion.js';
import { createResidencyPlanTable } from '../src/render/residency/planTable.js';
import { bindResidencyDevice, residencyDevice, retireResidencyDevice } from '../src/render/contextResourceLifecycle.js';
import { assembleRenderPackageRecord, prepareRenderPackageBlueprint, loadAuthoredPart } from '../src/render/assetLoader.js';
import { getAssetResidency } from '../src/render/residencyManager.js';
import { shouldSubmitEntityMesh } from '../src/render/entityMeshVisibility.js';
import { presentationAllowsTargetLock } from '../src/core/presentationAdmission.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import { deriveShipTierContract } from '../src/render/wholeShipLodPolicy.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';

function makeStubCanvas() {
  const context = {
    canvas: { width: 256, height: 256 }, fillRect() {}, strokeRect() {}, clearRect() {}, fillText() {}, strokeText() {},
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, setTransform() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, rect() {},
    bezierCurveTo() {}, quadraticCurveTo() {}, fill() {}, stroke() {}, drawImage() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
    getImageData(_x, _y, width, height) { return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
    putImageData() {}, measureText() { return { width: 10 }; },
    fillStyle: '', strokeStyle: '', font: '', lineWidth: 1, globalAlpha: 1,
  };
  return { width: 256, height: 256, getContext: () => context, style: {}, addEventListener() {} };
}

globalThis.document = {
  createElement: (tag) => tag === 'canvas' ? makeStubCanvas() : { style: {}, appendChild() {}, addEventListener() {} },
};

const RELEASE_ROOT = 'assets/ships/release/parts/';
const ASSET_ID_BY_FILE = Object.freeze({
  'wholeships/kestrel.glb': 'SF_K0_KESTREL_BORROWED_TIME_V4',
  'wholeships/wasp_production_v1.glb': 'SF_WASP_PRODUCTION_V1',
  'wholeships/ashline_dart.glb': 'SF_WHOLESHIP_ASHLINE_DART',
  'wholeships/ashline_lode.glb': 'SF_WHOLESHIP_ASHLINE_LODE',
  'wholeships/ashline_rig.glb': 'SF_WHOLESHIP_ASHLINE_RIG',
  'wholeships/helios_lark.glb': 'SF_WHOLESHIP_HELIOS_LARK',
  'wholeships/helios_cradle.glb': 'SF_WHOLESHIP_HELIOS_CRADLE',
  'wholeships/helios_span.glb': 'SF_WHOLESHIP_HELIOS_SPAN',
  'wholeships/ore_barge.glb': 'SF_WHOLESHIP_ORE_BARGE',
  'wholeships/repair_tender.glb': 'SF_WHOLESHIP_REPAIR_TENDER',
  'wholeships/salvage_cutter.glb': 'SF_WHOLESHIP_SALVAGE_CUTTER',
  'wholeships/survey_pin.glb': 'SF_WHOLESHIP_SURVEY_PIN',
  'wholeships/pelican_production_v1.glb': 'SF_PELICAN_PRODUCTION_V1',
  'wholeships/mule_production_v1.glb': 'SF_MULE_PRODUCTION_V1',
  'wholeships/drifter_production_v1.glb': 'SF_DRIFTER_PRODUCTION_V1',
  'wholeships/hornet_production_v1.glb': 'SF_HORNET_PRODUCTION_V1',
  'wholeships/ironback_production_v1.glb': 'SF_IRONBACK_PRODUCTION_V1',
  'wholeships/bastion_production_v1.glb': 'SF_BASTION_PRODUCTION_V1',
  'wholeships/atlas_production_v1.glb': 'SF_ATLAS_PRODUCTION_V1',
  'wholeships/ranger_production_v1.glb': 'SF_RANGER_PRODUCTION_V1',
  'wholeships/warden_production_v1.glb': 'SF_WARDEN_PRODUCTION_V1',
  'wholeships/colossus_production_v1.glb': 'SF_COLOSSUS_PRODUCTION_V1',
  'wholeships/leviathan_production_v1.glb': 'SF_LEVIATHAN_PRODUCTION_V1',
  'wholeships/massline_express_liner_v1.glb': 'SF_WHOLESHIP_MASSLINE_EXPRESS_LINER_V1',
  'wholeships/yard_tug.glb': 'SF_WHOLESHIP_YARD_TUG',
});

function relativeFile(url) {
  return String(url || '').replace(/\\/g, '/').replace(RELEASE_ROOT, '');
}

function makeRecord(url) {
  const file = relativeFile(url);
  const geometry = new THREE.BoxGeometry(1, 0.5, 0.5);
  const material = new THREE.MeshStandardMaterial({ color: 0x8090a0, roughness: 0.7, metalness: 0.3 });
  return {
    url,
    assetId: ASSET_ID_BY_FILE[file] || `FIXTURE_${file}`,
    bounds: { min: [-0.5, -0.25, -0.25], max: [0.5, 0.25, 0.25], size: [1, 0.5, 0.5], center: [0, 0, 0] },
    primitives: [{
      key: `${url}#fixture`,
      name: 'LOD0_Body',
      geometry,
      material,
      matrix: new THREE.Matrix4(),
      tags: Object.freeze({ lod: 'lod0', tint: 'hull' }),
    }],
    markers: [],
    residency: { key: `${url}::hull`, generation: 1, state: 'resident' },
  };
}

function emptySubstrate() {
  const root = new THREE.Group();
  root.visible = false;
  root.userData.authoredAdmissionSubstrate = true;
  return root;
}

const SOCKET_MATRIX = new THREE.Matrix4().makeTranslation(1.5, 0, 0).toArray();

function makeTieredRecord(url) {
  const base = makeRecord(url);
  const primitives = [];
  const markers = [{
    name: 'SOCKET_Weapon_Front',
    matrix: new THREE.Matrix4().fromArray(SOCKET_MATRIX),
    tags: Object.freeze({ socket: true, socketRole: 'weapon' }),
    userData: Object.freeze({ name: 'SOCKET_Weapon_Front' }),
  }];
  const nodes = [];
  const geometry = [];
  const dynamicGroups = [];
  const hash = (n) => n.toString(16).padStart(64, '0');
  for (const tier of [0, 1, 2]) {
    const bodyGeometry = new THREE.BoxGeometry(1.2 - tier * 0.1, 0.5, 0.5);
    const bodyMaterial = new THREE.MeshStandardMaterial({ color: 0x8090a0, roughness: 0.7, metalness: 0.3 });
    primitives.push({
      key: `${url}#lod${tier}-body`,
      name: `LOD${tier}_Body`,
      geometry: bodyGeometry,
      material: bodyMaterial,
      matrix: new THREE.Matrix4().makeTranslation(tier * 2, 0, 0),
      tags: Object.freeze({ lod: `lod${tier}`, tint: 'hull' }),
    });
    const hookGeometry = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    const hookMaterial = new THREE.MeshStandardMaterial({ color: 0xc06040, roughness: 0.6, metalness: 0.2 });
    primitives.push({
      key: `${url}#lod${tier}-hook`,
      name: `LOD${tier}_HOOK_DRIVE_CORE`,
      geometry: hookGeometry,
      material: hookMaterial,
      matrix: new THREE.Matrix4().makeTranslation(0.5, 0.2 * tier, 0),
      tags: Object.freeze({ lod: `lod${tier}`, drive: 'core' }),
    });
    const bodyId = `fixture.tier${tier}.body`;
    const hookId = `fixture.tier${tier}.hook`;
    nodes.push({
      id: bodyId, nodeName: `LOD${tier}_Body`, role: 'immutable', parentId: null,
      materialPipelineKey: 'opaque', mergeBoundary: `LOD${tier}_Body`, spatialClusterId: 'body',
      localTransform: [...new THREE.Matrix4().makeTranslation(tier * 2, 0, 0).toArray()],
      worldTransform: [...new THREE.Matrix4().makeTranslation(tier * 2, 0, 0).toArray()],
    });
    nodes.push({
      id: hookId, nodeName: `LOD${tier}_HOOK_DRIVE_CORE`, role: 'dynamic', parentId: null,
      materialPipelineKey: 'opaque', mergeBoundary: `LOD${tier}_HOOK_DRIVE_CORE`, spatialClusterId: 'body',
      localTransform: [...new THREE.Matrix4().makeTranslation(0.5, 0.2 * tier, 0).toArray()],
      worldTransform: [...new THREE.Matrix4().makeTranslation(0.5, 0.2 * tier, 0).toArray()],
    });
    dynamicGroups.push({ id: `${hookId}.dynamic`, nodeId: hookId, kind: 'moving-part' });
    geometry.push({
      id: `${bodyId}.primitive.0`, nodeId: bodyId, meshName: `LOD${tier}_Body`, primitiveIndex: 0,
      indexed: true, vertexCount: 24, indexCount: 36, drawMode: 4,
      geometryHash: hash(0x100 + tier), materialHash: hash(0x200), materialPipelineKey: 'opaque',
      bounds: { min: [tier * 2 - 0.6 + tier * 0.05, -0.25, -0.25], max: [tier * 2 + 0.6 - tier * 0.05, 0.25, 0.25] },
    });
    geometry.push({
      id: `${hookId}.primitive.0`, nodeId: hookId, meshName: `LOD${tier}_HOOK_DRIVE_CORE`, primitiveIndex: 0,
      indexed: true, vertexCount: 24, indexCount: 36, drawMode: 4,
      geometryHash: hash(0x300 + tier), materialHash: hash(0x400), materialPipelineKey: 'opaque',
      bounds: { min: [0.4 + tier * 2, 0.2 * tier - 0.1, -0.1], max: [0.6 + tier * 2, 0.2 * tier + 0.1, 0.1] },
    });
  }
  nodes.push({
    id: 'fixture.socket.weapon', nodeName: 'SOCKET_Weapon_Front', role: 'immutable', parentId: null,
    materialPipelineKey: 'root', mergeBoundary: 'socket', spatialClusterId: 'body',
    localTransform: [...SOCKET_MATRIX], worldTransform: [...SOCKET_MATRIX],
  });
  const contract = deriveShipTierContract({
    nodes,
    anchors: [{
      id: 'fixture.anchor.weapon', nodeName: 'SOCKET_Weapon_Front', kind: 'socket',
      parentNodeId: 'fixture.socket.weapon', localTransform: [...SOCKET_MATRIX], worldTransform: [...SOCKET_MATRIX],
    }],
    geometry,
    dynamicGroups,
    materials: [],
  });
  assert.equal(contract.complete, true);
  return {
    ...base,
    primitives,
    markers,
    renderPackage: Object.freeze({
      assetId: base.assetId,
      contentHash: 'fixture-tier-hash',
      shipTiers: contract,
    }),
  };
}

function makeWasp(id, extraData = {}) {
  return {
    id,
    type: 'ship',
    alive: true,
    team: 1,
    factionId: 'faction_reach',
    radius: 12,
    pos: { x: 0, z: 0 },
    data: { defId: 'ship_wasp', sectorId: 'sector_helios_prime', ...extraData },
  };
}

async function drainQueuedUpgrade(scheduledFrames, boundary, timeoutTurns = 80) {
  for (let i = 0; i < 8 && scheduledFrames.length; i++) scheduledFrames.shift()();
  for (let turn = 0; turn < timeoutTurns; turn++) {
    const state = boundary.userData && boundary.userData.authoredAssetState;
    if (state === 'authored' || state === 'unavailable' || state === 'fallback-after-error'
      || state === 'none-build-failed') {
      return state;
    }
    await Promise.resolve();
    if (scheduledFrames.length) scheduledFrames.shift()();
  }
  return boundary.userData && boundary.userData.authoredAssetState;
}

function installFlightQueueHarness(scene) {
  const scheduledFrames = [];
  const priorWindow = globalThis.window;
  const priorRaf = globalThis.requestAnimationFrame;
  const priorScheduler = globalThis.scheduler;
  globalThis.requestAnimationFrame = (callback) => {
    scheduledFrames.push(callback);
    return scheduledFrames.length;
  };
  // The pump never yields to the real event loop, so production's background-priority resume
  // must queue through the same pumped channel as the rAF stub or a composeYield hangs forever.
  globalThis.scheduler = {
    postTask: (callback) => { scheduledFrames.push(callback); return scheduledFrames.length; },
  };
  globalThis.window = {
    SF: {
      state: {
        mode: 'loading',
        player: null,
        world: { currentSectorId: 'sector_helios_prime' },
        render: {
          scene,
          compileObjectPipelines() { return Promise.resolve({ skipped: true }); },
          prepareAuthoredGpuResidency() { return Promise.resolve({ skipped: true }); },
        },
      },
    },
  };
  return {
    scheduledFrames,
    restore() {
      if (priorRaf === undefined) delete globalThis.requestAnimationFrame;
      else globalThis.requestAnimationFrame = priorRaf;
      if (priorScheduler === undefined) delete globalThis.scheduler;
      else globalThis.scheduler = priorScheduler;
      if (priorWindow === undefined) delete globalThis.window;
      else globalThis.window = priorWindow;
    },
  };
}

test('the direct-authored Dart admits a private dorsal fuse with the exact Line life', async () => {
  const file = 'wholeships/wasp_production_v1.glb';
  const glb = readFileSync(new URL('../' + RELEASE_ROOT + file, import.meta.url));
  const gltf = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)));
  const marker = gltf.nodes.find(node => node.name === 'SOCKET_Utility_Dorsal');
  assert.ok(marker?.translation);
  const loaded = [];
  const loadAuthoredPart = async url => {
    const record = makeRecord(url);
    loaded.push(relativeFile(url));
    if (relativeFile(url) === file) {
      record.markers.push({ name: marker.name,
        matrix: new THREE.Matrix4().makeTranslation(...marker.translation.map(value => value / 20)),
        tags: { socket: true }, userData: {} });
    }
    return record;
  };
  const renderer = {};
  const scene = new THREE.Scene();
  const harness = installFlightQueueHarness(scene);
  const state = globalThis.window.SF.state;
  let compiledFuse;
  state.render.compileObjectPipelines = async subject => {
    const lamp = subject.getObjectByName('Detonator Dart fuse');
    if (lamp) compiledFuse = lamp;
    return { skipped: true };
  };
  const factory = installVisualOverrides({ build() { assert.fail('must use the direct authored mount'); } }, {
    releaseMode: true, directAuthoredMount: true,
  });

  async function admit(entity) {
    const boundary = factory.build(entity);
    entity.mesh = boundary;
    scene.add(boundary);
    boundary.userData.requestAuthoredUpgrade(renderer, scene, { loadAuthoredPart });
    assert.equal(await drainQueuedUpgrade(harness.scheduledFrames, boundary, 260), 'authored');
    return boundary;
  }

  try {
    await preloadAuthoredPartLibrary(renderer, { releaseMode: true, loadAuthoredPart });
    const dart = { ...makeEnemySpawnSpec('detonator_dart', 1, { x: 0, z: 0 }), id: 11, occupantGeneration: 3 };
    const boundary = await admit(dart);
    const lens = boundary.getObjectByName('Detonator Dart fuse');
    const socket = boundary.getObjectByName(marker.name);
    assert.ok(loaded.includes(file));
    assert.equal(compiledFuse, lens, 'the visible lamp is part of the pre-publication pipeline subject');
    assert.ok(lens && socket);
    const socketPosition = lens.parent.parent.worldToLocal(socket.getWorldPosition(new THREE.Vector3()));
    assert.ok(lens.parent.position.y > socketPosition.y, 'the fuse rises off the released dorsal socket');
    assert.equal(lens.parent.position.x, socketPosition.x);
    assert.equal(lens.material.emissive.getHex(), 0xff5030);
    const steady = lens.material.emissiveIntensity;

    const otherDart = { ...dart, id: 12, occupantGeneration: 4, mesh: undefined };
    const other = await admit(otherDart);
    const otherLens = other.getObjectByName('Detonator Dart fuse');
    assert.notEqual(otherLens.material, lens.material);
    const wasp = await admit(makeWasp(13));
    assert.equal(wasp.getObjectByName('Detonator Dart fuse'), undefined);

    state.player = { tether: { active: true, targetId: dart.id, targetGeneration: 2 } };
    state.render.combatLine = { managed: true,
      tether: { active: true, targetId: dart.id, targetGeneration: dart.occupantGeneration } };
    state.run = { wave: 3 };
    state.tick = 100;
    state.entities = new Map([[dart.id, { ...dart, data: { ...dart.data, dartLessonUntilTick: 130 } }]]);
    boundary.userData.updateAuthoredMotion(dart, 0, {}, state);
    assert.equal(lens.material.emissive.getHex(), 0x39d0ff);
    assert.equal(lens.material.emissiveIntensity, steady);
    assert.equal(otherLens.material.emissive.getHex(), 0xff5030);

    lens.material.emissive.setHex(0xff5030);
    boundary.userData.updateAuthoredMotion(dart, 0, {}, state);
    assert.equal(lens.material.emissive.getHex(), 0x39d0ff, 'reset material state follows the current held life');
    state.render.combatLine.tether.targetGeneration = 2;
    boundary.userData.updateAuthoredMotion(dart, 0, {}, state);
    assert.equal(lens.material.emissive.getHex(), 0xff5030);
    assert.ok(lens.material.emissiveIntensity < steady, 'the debut lesson still pulses on the matching live record');
    boundary.userData.updateAuthoredMotion(dart, 0, { reducedFlash: true }, state);
    assert.equal(lens.material.emissiveIntensity, steady);
  } finally {
    harness.restore();
    invalidatePartsLibraryCaches(renderer);
  }
});

test('spawnable prewarm URLs include the Ashline rig body', () => {
  const urls = spawnableShipArchetypePrewarmUrls();
  assert.ok(urls.includes('wholeships/ashline_rig.glb'),
    'sector prewarm must name the rig body used by live reaver-family hostiles');
});

test('stale hull records omit the rig and the error lists every loaded whole-ship', () => {
  const entity = makeWasp('stale-hull-wasp', { lootTableId: 'reaver_pirate' });
  const hulls = [
    makeRecord(`${RELEASE_ROOT}wholeships/kestrel.glb`),
    makeRecord(`${RELEASE_ROOT}wholeships/wasp_production_v1.glb`),
  ];
  const selection = wholeShipVisualForEntity(entity, { requiredWholeShip: true });
  assert.equal(selection.file, 'wholeships/ashline_rig.glb');

  let message = '';
  assert.throws(() => {
    try {
      resolveRequiredWholeShipRecord(entity, hulls, { releaseMode: true, requiredWholeShip: true });
    } catch (error) {
      message = error && error.message ? error.message : String(error);
      throw error;
    }
  }, /did not pass the live authored-asset loader/);

  console.log('UNTRUNCATED whole-ship hull records:\n' + message);
  assert.match(message, /Loaded whole-ship hull records:/);
  assert.match(message, /wholeships\/kestrel\.glb/);
  assert.match(message, /wholeships\/wasp_production_v1\.glb/);
  assert.equal(/ashline_rig\.glb \(/.test(message), false,
    'the stale slot must not claim the rig was loaded');
});

test('a required ship without an allowed body cannot fall through to modular assembly', () => {
  const entity = makeWasp('unpackaged-required-hull', { defId: 'ship_unpackaged' });
  const options = { releaseMode: true, requiredWholeShip: true };
  assert.deepEqual(authoredPreloadPlanForEntity(entity, options), {},
    'do not request modular accessories for a required body with no live selection');
  assert.throws(() => resolveRequiredWholeShipRecord(entity, [
    makeRecord(`${RELEASE_ROOT}hulls/hull_light.glb`),
    makeRecord(`${RELEASE_ROOT}engines/engine_small.glb`),
  ], options), /required packaged whole-ship selection/i);
});

test('admission re-reads the live whole-ship plan after identity lands during decode', async () => {
  const renderer = {};
  const entity = makeWasp('prefetch-identity-wasp');
  const loads = [];
  const loadAuthoredPart = async (url) => {
    loads.push(relativeFile(url));
    if (String(url).includes('wasp_production_v1.glb')) {
      entity.data.lootTableId = 'reaver_pirate';
    }
    return makeRecord(url);
  };
  const options = { releaseMode: true, loadAuthoredPart, requiredWholeShip: true };

  await preloadAuthoredPartLibrary(renderer, options);
  const library = await preloadAuthoredAssetsForEntity(renderer, entity, options);
  const hulls = library.get('hull') || [];
  const selection = wholeShipVisualForEntity(entity, options);

  assert.equal(selection.file, 'wholeships/ashline_rig.glb');
  assert.equal(entity.data.lootTableId, 'reaver_pirate');
  assert.ok(loads.includes('wholeships/wasp_production_v1.glb'),
    'the first captured plan still decodes the Wasp production body');
  assert.ok(loads.includes('wholeships/ashline_rig.glb'),
    'admission must request the rig once lootTableId lands during that decode');
  assert.ok(hulls.some((record) => String(record.url || '').includes('ashline_rig.glb')),
    'the hull slot must contain the live rig record before compose');
  assert.equal(
    resolveRequiredWholeShipRecord(entity, hulls, options).assetId,
    'SF_WHOLESHIP_ASHLINE_RIG',
  );

  invalidatePartsLibraryCaches(renderer);
});

describe('live authored publication', { concurrency: 1 }, () => {
for (const detached of [false, true]) {
  test(`canceled ship readmission ${detached ? 'releases a detached' : 'preserves a mounted'} hull`, async () => {
    const renderer = {};
    const scene = new THREE.Scene();
    const container = new THREE.Group();
    scene.add(container);
    const entity = makeWasp('retained-wasp');
    const harness = installFlightQueueHarness(scene);
    const { scheduledFrames } = harness;
    const coldDecode = Promise.withResolvers();
    let readmitting = false;
    let decodeStarted = false;
    let ownerActive = true;
    const options = {
      releaseMode: true,
      requiredWholeShip: true,
      libraryScope: 'initial-retained-wasp',
      bootstrapPlan: {},
      loadAuthoredPart: async (url, loadOptions) => {
        if (!readmitting) return makeRecord(url);
        decodeStarted = true;
        await coldDecode.promise;
        return loadAuthoredPart(url, loadOptions);
      },
    };
    try {
      const boundary = wrapShipWithAuthoredParts(entity, emptySubstrate(), options);
      entity.mesh = container;
      container.add(boundary);
      const initial = boundary.userData.requestAuthoredUpgrade(renderer, scene);
      assert.equal(await drainQueuedUpgrade(scheduledFrames, boundary), 'authored');
      await initial;
      const hull = boundary.userData.hull;
      let released = false;
      registerOwnerRelease(boundary, () => { released = true; });
      const submitsOnGlass = () => scene.getObjectById(hull.id) === hull
        && shouldSubmitEntityMesh({ onLiveGlass: true, alreadyDrawn: true });

      markAuthoredBoundaryForReadmission(boundary, 'test-owner-rebind');
      assert.equal(submitsOnGlass(), true, 'readmission keeps the exact published hull eligible to draw');
      readmitting = true;
      let completion;
      boundary.userData.requestAuthoredUpgrade(renderer, scene, {
        libraryScope: 'cold-retained-wasp',
        isResidencyOwnerActive: () => ownerActive,
      }).then((value) => { completion = value; });
      for (let turn = 0; turn < 80 && !decodeStarted; turn++) {
        await Promise.resolve();
        if (scheduledFrames.length) scheduledFrames.shift()();
      }
      assert.equal(decodeStarted, true, 'the exact replacement body is loading on the ordinary queue');
      ownerActive = false;
      if (detached) container.removeFromParent();
      coldDecode.resolve();
      for (let turn = 0; turn < 80 && !completion; turn++) {
        await Promise.resolve();
        if (scheduledFrames.length) scheduledFrames.shift()();
      }
      assert.equal(completion?.status, 'awaiting-authored-admission');
      assert.equal(boundary.userData.hull, hull);
      assert.equal(released, detached, 'the published hull releases its slots only after scene detach');
      assert.equal(getAssetResidency(renderer).isOwnerReleased(boundary), detached);
      assert.equal(submitsOnGlass(), !detached, 'only the still-mounted hull can keep its pending draw admission');
    } finally {
      coldDecode.resolve();
      harness.restore();
      invalidatePartsLibraryCaches(renderer);
    }
  });
}

test('a live reaver-family Wasp publishes its rig body after identity lands during prefetch', async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const entity = makeWasp('live-reaver-wasp');
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => {
    warnings.push(args.map((arg) => (
      arg instanceof Error ? `${arg.name}: ${arg.message}` : String(arg)
    )).join('\n'));
    origWarn.apply(console, args);
  };
  const loads = [];
  const loadAuthoredPart = async (url) => {
    loads.push(relativeFile(url));
    if (String(url).includes('wasp_production_v1.glb')) {
      entity.data.lootTableId = 'reaver_pirate';
    }
    return makeRecord(url);
  };
  const options = { releaseMode: true, loadAuthoredPart, requiredWholeShip: true };
  const harness = installFlightQueueHarness(scene);

  try {
    await preloadAuthoredPartLibrary(renderer, options);
    const boundary = wrapShipWithAuthoredParts(entity, emptySubstrate(), options);
    entity.mesh = boundary;
    scene.add(boundary);
    boundary.userData.requestAuthoredUpgrade(renderer, scene);
    const state = await drainQueuedUpgrade(harness.scheduledFrames, boundary);

    const substituteWarnings = warnings.filter((text) => /no substitute visual published/i.test(text));
    assert.deepEqual(substituteWarnings, [],
      `a loadable required whole-ship must not fail closed as an invisible hull; loads=${JSON.stringify(loads)} lootTableId=${entity.data.lootTableId}`);
    assert.equal(state, 'authored',
      'the live entity must publish the rig once its current whole-ship identity is known');
    assert.equal(boundary.userData.authoredVisualRoot === 'none-build-failed', false);
  } finally {
    console.warn = origWarn;
    harness.restore();
    invalidatePartsLibraryCaches(renderer);
  }
});

test('a 47-A Reaver interceptor Wasp publishes the rig when assetRef is present at wrap', async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const entity = makeWasp('47a-interceptor', { assetRef: 'enemy_reaver_interceptor' });
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => {
    warnings.push(args.map((arg) => (
      arg instanceof Error ? `${arg.name}: ${arg.message}` : String(arg)
    )).join('\n'));
  };
  const loads = [];
  const loadAuthoredPart = async (url) => {
    loads.push(relativeFile(url));
    return makeRecord(url);
  };
  const options = { releaseMode: true, loadAuthoredPart, requiredWholeShip: true };
  const harness = installFlightQueueHarness(scene);

  try {
    await preloadAuthoredPartLibrary(renderer, options);
    const boundary = wrapShipWithAuthoredParts(entity, emptySubstrate(), options);
    entity.mesh = boundary;
    scene.add(boundary);
    boundary.userData.requestAuthoredUpgrade(renderer, scene);
    const state = await drainQueuedUpgrade(harness.scheduledFrames, boundary);
    assert.ok(loads.includes('wholeships/ashline_rig.glb'), `loads=${JSON.stringify(loads)}`);
    assert.deepEqual(warnings.filter((text) => /no substitute visual published/i.test(text)), []);
    assert.equal(state, 'authored');
  } finally {
    console.warn = origWarn;
    harness.restore();
    invalidatePartsLibraryCaches(renderer);
  }
});

test('whole-ship admission charges synchronous slices without charging time spent waiting for frames', async (t) => {
  const renderer = {};
  const scene = new THREE.Scene();
  const entity = makeWasp('admission-cpu-receipt');
  const harness = installFlightQueueHarness(scene);
  const samples = [];
  const fallbackTimers = new Set();
  let now = performance.now();
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  t.mock.method(performance, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, delay, ...args) => {
    if (delay !== 48) return originalSetTimeout(callback, delay, ...args);
    const timer = { unref() {} };
    fallbackTimers.add(timer);
    return timer;
  });
  t.mock.method(globalThis, 'clearTimeout', timer => {
    if (!fallbackTimers.delete(timer)) originalClearTimeout(timer);
  });
  globalThis.window.SF.state.perfRuntime = { recordAdmissionWork: ms => samples.push(ms) };
  const options = { releaseMode: true, loadAuthoredPart: async url => makeRecord(url), requiredWholeShip: true,
    onSwap: () => { now += 3; } };
  try {
    await preloadAuthoredPartLibrary(renderer, options);
    const boundary = wrapShipWithAuthoredParts(entity, emptySubstrate(), options);
    entity.mesh = boundary;
    scene.add(boundary);
    boundary.userData.requestAuthoredUpgrade(renderer, scene);
    for (let turn = 0; turn < 200; turn++) {
      await Promise.resolve();
      if (harness.scheduledFrames.length) {
        now += 1000;
        harness.scheduledFrames.shift()();
      }
    }
    assert.equal(boundary.userData.authoredAssetState, 'authored');
    assert.equal(fallbackTimers.size, 0, 'successful frame and task callbacks cancel their losing timers');
    assert.equal(samples.reduce((total, ms) => total + ms, 0), 3, 'only the injected swap cost is charged');
  } finally {
    t.mock.restoreAll();
    harness.restore();
    invalidatePartsLibraryCaches(renderer);
  }
});

test('a required whole-ship that does not load is a failed check, not a passing warning', async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const entity = makeWasp('missing-rig-wasp', { lootTableId: 'reaver_pirate' });
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => {
    warnings.push(args.map((arg) => (
      arg instanceof Error ? `${arg.name}: ${arg.message}` : String(arg)
    )).join('\n'));
  };
  const loadAuthoredPart = async (url) => {
    if (String(url).includes('ashline_rig.glb')) return null;
    return makeRecord(url);
  };
  const options = { releaseMode: true, loadAuthoredPart, requiredWholeShip: true };
  const harness = installFlightQueueHarness(scene);

  try {
    await preloadAuthoredPartLibrary(renderer, options);
    const boundary = wrapShipWithAuthoredParts(entity, emptySubstrate(), options);
    entity.mesh = boundary;
    scene.add(boundary);
    boundary.userData.requestAuthoredUpgrade(renderer, scene);
    const state = await drainQueuedUpgrade(harness.scheduledFrames, boundary);
    const published = state === 'authored';
    const silentPass = warnings.some((text) => /no substitute visual published/i.test(text)) && published;
    assert.equal(silentPass, false);
    assert.equal(published, false,
      'when the required GLB does not load, admission must not claim a published ship');
    assert.ok(
      state === 'unavailable' || state === 'fallback-after-error' || warnings.some((text) => /no substitute|incomplete/i.test(text)),
      'the missing required body must remain unpublished',
    );
    assert.equal(
      warnings.some((text) => /no substitute visual published|incomplete/i.test(text)) && published !== true,
      true,
      'the live-admission check must go red when a required whole-ship is unpublished',
    );
  } finally {
    console.warn = origWarn;
    harness.restore();
    invalidatePartsLibraryCaches(renderer);
  }
});
});

describe('package-carried ship tiers in Adventure traffic and Swarm', { concurrency: 1 }, () => {
  for (const scenario of [
    {
      label: 'Adventure hauler traffic',
      runKind: 'adventure',
      entity: () => {
        const entity = makeWasp('tier-adventure-hauler', { defId: 'ship_mule', trafficRole: 'hauler' });
        entity.factionId = 'faction_free';
        return entity;
      },
      file: 'wholeships/helios_span.glb',
    },
    {
      label: 'Swarm Dart',
      runKind: 'survival',
      entity: () => makeWasp('tier-swarm-dart', { lootTableId: 'wasp_swarmer' }),
      file: 'wholeships/ashline_dart.glb',
    },
  ]) {
    test(`complete ${scenario.label} package flips LOD0/1/2 leaves with no sibling fetch`, async () => {
      const renderer = {};
      const scene = new THREE.Scene();
      const entity = scenario.entity();
      const loads = [];
      const loadAuthoredPart = async (url) => {
        const file = relativeFile(url);
        loads.push(file);
        return file === scenario.file ? makeTieredRecord(url) : makeRecord(url);
      };
      const options = {
        releaseMode: true,
        loadAuthoredPart,
        requiredWholeShip: true,
        libraryScope: `tier-complete-${scenario.runKind}`,
        bootstrapPlan: {},
      };
      const harness = installFlightQueueHarness(scene);
      globalThis.window.SF.state.run = { kind: scenario.runKind };
      try {
        await preloadAuthoredPartLibrary(renderer, options);
        loads.length = 0;
        const boundary = wrapShipWithAuthoredParts(entity, emptySubstrate(), options);
        entity.mesh = boundary;
        scene.add(boundary);
        boundary.userData.requestAuthoredUpgrade(renderer, scene);
        assert.equal(await drainQueuedUpgrade(harness.scheduledFrames, boundary), 'authored');
        // The controller install runs after the commit yield; pump that tail before inspecting it.
        for (let turn = 0; turn < 30; turn++) {
          await Promise.resolve();
          if (harness.scheduledFrames.length) harness.scheduledFrames.shift()();
        }
        assert.equal(boundary.userData.inFileShipTiers, true,
          'verified complete package capability selects in-file tiers in both modes');
        assert.notEqual(boundary.userData.wholeShipLodFamilyInstalled, true,
          'a complete in-file package never installs the external family controller');
        assert.equal(loads.some((file) => /_lod[12]\.glb$/.test(file)), false,
          `complete package fetched no external tier sibling: ${JSON.stringify(loads)}`);
        assert.equal(loads.includes(scenario.file), true);

        const tiersVisible = (level) => {
          const found = new Set();
          boundary.traverse((object) => {
            const tag = object.userData?.spacefaceTags?.lod;
            if (tag && object.visible !== false) found.add(tag);
          });
          return found;
        };
        boundary.userData.updateLod('lod0');
        assert.deepEqual([...tiersVisible('lod0')], ['lod0']);
        boundary.userData.updateLod('lod1');
        assert.deepEqual([...tiersVisible('lod1')], ['lod1']);
        boundary.userData.updateLod('lod2');
        assert.deepEqual([...tiersVisible('lod2')], ['lod2']);
        // Socket transforms survive every tier flip and driven parts stay bound per tier.
        const socket = boundary.getObjectByName('SOCKET_Weapon_Front');
        assert.ok(socket, 'socket marker survives tier switching');
        assert.equal(socket.userData.spacefaceSocket, true);
        assert.ok(Math.abs(socket.position.x - 1.5) < 1e-6);
        for (const tier of [0, 1, 2]) {
          const found = [];
          boundary.traverse((object) => {
            if (object.userData?.spacefaceTags?.lod === `lod${tier}`) found.push(object);
          });
          assert.ok(found.some((object) => object.name.includes('LOD' + tier + '_HOOK_DRIVE_CORE')),
            `LOD${tier} driven part remains bound`);
        }
        assert.equal(loads.some((file) => /_lod[12]\.glb$/.test(file)), false,
          'tier changes never fetch another package');
      } finally {
        harness.restore();
        invalidatePartsLibraryCaches(renderer);
      }
    });
  }
});

describe('PQ-193 required roster, liner, and opening kitbash', { concurrency: 1 }, () => {
  const SLOTS = Object.freeze([
    // The production whole-ship requirement for the Kestrel is player-scoped by design —
    // an NPC Kestrel stays on the modular authored path, so the slot's entity must be the player.
    { label: 'ship_kestrel', data: { defId: 'ship_kestrel' }, file: 'wholeships/kestrel.glb', player: true },
    { label: 'ship_wasp', data: { defId: 'ship_wasp' }, file: 'wholeships/wasp_production_v1.glb' },
    { label: 'ship_pelican', data: { defId: 'ship_pelican' }, file: 'wholeships/pelican_production_v1.glb' },
    { label: 'ship_mule', data: { defId: 'ship_mule' }, file: 'wholeships/mule_production_v1.glb' },
    { label: 'ship_drifter', data: { defId: 'ship_drifter' }, file: 'wholeships/drifter_production_v1.glb' },
    { label: 'ship_hornet', data: { defId: 'ship_hornet' }, file: 'wholeships/hornet_production_v1.glb' },
    { label: 'ship_ironback', data: { defId: 'ship_ironback' }, file: 'wholeships/ironback_production_v1.glb' },
    { label: 'ship_bastion', data: { defId: 'ship_bastion' }, file: 'wholeships/bastion_production_v1.glb' },
    { label: 'ship_atlas', data: { defId: 'ship_atlas' }, file: 'wholeships/atlas_production_v1.glb' },
    { label: 'ship_ranger', data: { defId: 'ship_ranger' }, file: 'wholeships/ranger_production_v1.glb' },
    { label: 'ship_warden', data: { defId: 'ship_warden' }, file: 'wholeships/warden_production_v1.glb' },
    { label: 'ship_colossus', data: { defId: 'ship_colossus' }, file: 'wholeships/colossus_production_v1.glb' },
    { label: 'ship_leviathan', data: { defId: 'ship_leviathan' }, file: 'wholeships/leviathan_production_v1.glb' },
    { label: 'ship_hawser', data: { defId: 'ship_hawser' }, file: 'wholeships/yard_tug.glb' },
    { label: 'express-liner', data: { defId: 'ship_mule', trafficRole: 'express' }, file: 'wholeships/massline_express_liner_v1.glb' },
    { label: 'smuggler', data: { defId: 'ship_drifter', trafficRole: 'smuggler' }, file: 'wholeships/drifter_production_v1.glb' },
    { label: 'pirate', data: { defId: 'ship_hornet', trafficRole: 'pirate' }, file: 'wholeships/wasp_production_v1.glb' },
    { label: 'recovery-tug', data: { defId: 'ship_mule', assetRef: 'asset.slice.meridian_recovery_tug' }, file: 'wholeships/yard_tug.glb' },
  ]);

  for (const slot of SLOTS) {
    test(`${slot.label} empty substrate publishes the packaged complete body`, async () => {
      const renderer = {};
      const scene = new THREE.Scene();
      const entity = {
        id: `pq193-${slot.label}`,
        type: 'ship',
        alive: true,
        team: 1,
        radius: 12,
        pos: { x: 0, z: 0 },
        isPlayer: slot.player === true,
        data: { sectorId: 'sector_helios_prime', ...slot.data },
      };
      const loads = [];
      const loadAuthoredPart = async (url) => {
        loads.push(relativeFile(url));
        return makeRecord(url);
      };
      const options = {
        releaseMode: true,
        loadAuthoredPart,
      };
      const harness = installFlightQueueHarness(scene);
      try {
        assert.equal(requiresProductionWholeShipForEntity(entity), true, slot.label);
        const selection = wholeShipVisualForEntity(entity, options);
        assert.equal(selection && selection.file, slot.file, slot.label);
        assert.equal(isPackagedLiveWholeShipFile(selection.file), true, slot.label);
        await preloadAuthoredPartLibrary(renderer, options);
        const substrate = emptySubstrate();
        assert.equal(substrate.visible, false);
        const boundary = wrapShipWithAuthoredParts(entity, substrate, options);
        assert.equal(substrate.visible, false);
        entity.mesh = boundary;
        scene.add(boundary);
        boundary.userData.requestAuthoredUpgrade(renderer, scene);
        const state = await drainQueuedUpgrade(harness.scheduledFrames, boundary);
        assert.ok(loads.includes(slot.file), `${slot.label} loads=${JSON.stringify(loads)}`);
        assert.equal(state, 'authored', `${slot.label} must publish the complete body`);
        assert.equal(boundary.userData.authoredVisualRoot === 'procedural-fallback', false);
        assert.equal(substrate.visible, false, 'the substrate is never a visible stand-in');
        assert.equal(presentationAllowsTargetLock(entity, window.SF.state), true, 'the published body can be locked');
      } finally {
        harness.restore();
        invalidatePartsLibraryCaches(renderer);
      }
    });

    test(`${slot.label} missing body leaves an empty, untargetable substrate`, async () => {
      const renderer = {};
      const scene = new THREE.Scene();
      const entity = makeWasp(`missing-${slot.label}`, slot.data);
      if (slot.player === true) entity.isPlayer = true; // Kestrel's whole-ship requirement is player-scoped
      const substrate = emptySubstrate();
      const loads = [];
      const warnings = [];
      const priorWarn = console.warn;
      console.warn = (...args) => warnings.push(args.map(String).join(' '));
      const options = {
        releaseMode: true,
        libraryScope: `missing-${slot.label}`,
        // Even with modular records resident, they cannot stand in for the missing body.
        bootstrapPlan: { hull: ['hulls/hull_light.glb'], engine: ['engines/engine_small.glb'] },
        loadAuthoredPart: async (url) => {
          loads.push(relativeFile(url));
          return relativeFile(url) === slot.file ? null : makeRecord(url);
        },
      };
      const harness = installFlightQueueHarness(scene);
      try {
        await preloadAuthoredPartLibrary(renderer, options);
        const boundary = wrapShipWithAuthoredParts(entity, substrate, options);
        entity.mesh = boundary;
        scene.add(boundary);
        boundary.userData.requestAuthoredUpgrade(renderer, scene);
        assert.equal(await drainQueuedUpgrade(harness.scheduledFrames, boundary), 'unavailable');
        assert.ok(loads.includes(slot.file), 'the exact body was requested');
        assert.equal(substrate.visible, false);
        let visibleMeshes = 0;
        boundary.traverseVisible((node) => { if (node.isMesh) visibleMeshes++; });
        assert.equal(visibleMeshes, 0, 'no modular hull, engine, or other stand-in is published');
        assert.equal(presentationAllowsTargetLock(entity, window.SF.state), false);
        assert.ok(warnings.some((message) => /no substitute visual published/.test(message)));
      } finally {
        console.warn = priorWarn;
        harness.restore();
        invalidatePartsLibraryCaches(renderer);
      }
    });
  }

  test('a delayed Drifter stays empty until that same complete body publishes', async () => {
    const renderer = {};
    const scene = new THREE.Scene();
    const entity = makeWasp('delayed-drifter', { defId: 'ship_drifter' });
    const file = 'wholeships/drifter_production_v1.glb';
    const loads = [];
    let releaseBody;
    const bodyReady = new Promise((resolve) => { releaseBody = resolve; });
    const options = {
      releaseMode: true,
      libraryScope: 'delayed-drifter',
      bootstrapPlan: {},
      loadAuthoredPart: async (url) => {
        loads.push(relativeFile(url));
        await bodyReady;
        return makeRecord(url);
      },
    };
    const harness = installFlightQueueHarness(scene);
    try {
      const substrate = emptySubstrate();
      const boundary = wrapShipWithAuthoredParts(entity, substrate, options);
      entity.mesh = boundary;
      scene.add(boundary);
      boundary.userData.requestAuthoredUpgrade(renderer, scene);
      await drainQueuedUpgrade(harness.scheduledFrames, boundary, 40);
      assert.deepEqual(loads, [file], 'only the complete body is requested');
      assert.equal(substrate.visible, false);
      assert.equal(presentationAllowsTargetLock(entity, window.SF.state), false);
      let visibleMeshes = 0;
      boundary.traverseVisible((node) => { if (node.isMesh) visibleMeshes++; });
      assert.equal(visibleMeshes, 0, 'decode never exposes a temporary drawable');
      releaseBody();
      assert.equal(await drainQueuedUpgrade(harness.scheduledFrames, boundary), 'authored');
      assert.deepEqual(loads, [file], 'publication keeps the original body identity');
      assert.equal(substrate.visible, false);
      assert.equal(presentationAllowsTargetLock(entity, window.SF.state), true);
    } finally {
      releaseBody();
      harness.restore();
      invalidatePartsLibraryCaches(renderer);
    }
  });
});


test('one cooked Rig binds independent lives and keeps the outgoing fit mounted through restore', async () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url));
  const pilot = JSON.parse(read('assets/ships/render-packages/pilots.json')).pilots
    .find(row => row.key === 'ashline-rig');
  const metadata = JSON.parse(read(pilot.metadataUrl));
  const canvas = new EventTarget();
  const gl = { canvas };
  const renderer = { domElement: canvas, getContext: () => gl };
  const table = createResidencyPlanTable({ registry: getAssetResidency(renderer) });
  bindResidencyDevice(renderer, table, { rendererGeneration: 1 });
  const originalDevice = residencyDevice(renderer);
  let decodes = 0;
  const loader = createRenderPackageLoader({
    renderer,
    async loadGlb() {
      decodes++;
      await MeshoptDecoder.ready;
      const decoder = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      // Keep the shipped mesh, transforms, semantic ids and material slots. Only
      // the texture transcode needs a GPU stand-in in this headless harness.
      decoder.register(parser => ({
        name: 'KHR_texture_basisu',
        async loadTexture(index) {
          const texture = new THREE.Texture({ width: 1024, height: 1024 });
          parser.associations.set(texture, { textures: index });
          return texture;
        },
      }));
      const bytes = read(pilot.outputDir + '/render.glb');
      return decoder.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    },
    async prepareDecoded(decoded, doc, url, plan) {
      const blueprint = prepareRenderPackageBlueprint(pilot, decoded, doc, { plan });
      const motionBank = await loadMotionBank(doc.runtime.motionBank, async uri => new Response(read(uri)));
      return Object.freeze({ ...blueprint, motionBank });
    },
  });
  const scene = new THREE.Scene();
  let harness;
  const roots = new Map();
  try {
    const pkg = await loader.load(metadata);
    assert.equal(pkg.shipTiers.complete, true);
    const record = assembleRenderPackageRecord(pkg, pilot.sourceUrl);
    harness = installFlightQueueHarness(scene);
    const options = {
      releaseMode: true, requiredWholeShip: true, bootstrapPlan: {}, libraryScope: 'cooked-rig',
      loadAuthoredPart: async url => url === pilot.sourceUrl ? record : makeRecord(url),
      onSwap({ entity, root }) { roots.set(entity.id, root); },
    };
    const spawn = id => {
      const entity = makeWasp(id, { lootTableId: 'reaver_pirate', fittings: [] });
      entity.mesh = wrapShipWithAuthoredParts(entity, emptySubstrate(), options);
      scene.add(entity.mesh);
      return entity;
    };
    const pump = async (done, check = () => {}) => {
      for (let turn = 0; turn < 1200 && !done(); turn++) {
        await Promise.resolve();
        harness.scheduledFrames.shift()?.();
        check();
        if (turn % 50 === 49) await new Promise(resolve => setImmediate(resolve));
      }
      assert.ok(done(), 'admission settled within the frame pump');
    };
    const admit = async (entity, overrides = {}, check) => {
      let settled = false;
      const result = entity.mesh.userData.requestAuthoredUpgrade(renderer, scene, overrides)
        .finally(() => { settled = true; });
      await pump(() => settled, check);
      await result;
      assert.equal(entity.mesh.userData.authoredAssetState, 'authored');
    };
    const before = motionBindDiagnostics();
    const assertCompiledOnce = () => assert.deepEqual(motionBindDiagnostics(), {
      validations: before.validations + 1, collections: before.collections + 1,
    });
    const a = spawn('rig-life-one');
    await admit(a);
    const plan = pkg.hullBindings;
    assertCompiledOnce();
    assert.ok(plan.motion && Object.isFrozen(plan.motion));
    const [target] = plan.motion.targets;
    assert.ok(Object.isFrozen(target.nodes) && target.nodes.length > 0);
    for (const index of target.nodes) assert.equal(plan.rows[index].name, 'MOTION_HULL_CORE');
    assert.ok(plan && Object.isFrozen(plan) && Object.isFrozen(plan.rows));
    const templateRefs = getFlightRootTemplateCacheDiagnostics().liveInstanceRefs;
    const b = spawn('rig-life-two');
    await admit(b);
    assert.equal(getFlightRootTemplateCacheDiagnostics().liveInstanceRefs, templateRefs + 1,
      'second life must use the existing fit template, without a second composition');
    const first = roots.get(a.id);
    const second = roots.get(b.id);
    const meshName = 'LOD0_MOTION_HULL_CORE_Hull';
    const mesh = root => root.getObjectByName(meshName);
    assert.equal(pkg.hullBindings, plan);
    assert.notEqual(mesh(first), mesh(second));
    assert.equal(mesh(first).geometry, mesh(second).geometry);
    assert.equal(mesh(first).geometry, record.primitives.find(p => p.name === meshName).geometry);
    assert.equal(first.userData.authoredMotionControllers.length, 1);
    assert.equal(second.userData.authoredMotionControllers.length, 1);
    const peer = second.userData.authoredMotionControllers[0];
    const assertIndependent = root => {
      assertCompiledOnce();
      assert.equal(mesh(root).geometry, mesh(second).geometry);
      const [driver] = root.userData.authoredMotionControllers;
      assert.notEqual(driver, peer);
      assert.equal(driver.groupNodeCount('hull_core'), target.nodes.length);
      const pivot = root.getObjectByName('MOTION_HULL_CORE');
      assert.equal(hasBoundRigidMotionNode(driver, pivot, 'hull_core'), true);
      assert.equal(hasBoundRigidMotionNode(peer, pivot, 'hull_core'), false);
      const peerState = peer.activeClipNames();
      assert.equal(driver.setState({ state: 'hull_brace', startTimeS: 0, noBridge: true }), true);
      assert.equal(driver.clipActive('hull_brace'), true);
      assert.deepEqual(peer.activeClipNames(), peerState);
    };
    assertIndependent(first);
    assert.equal(peer.setState({ state: 'hull_kick', startTimeS: 0, noBridge: true }), true);
    assert.equal(peer.clipActive('hull_kick'), true);
    assert.equal(first.userData.authoredMotionControllers[0].clipActive('hull_brace'), true);
    first.userData.updateLod('lod2');
    assert.equal(mesh(first).visible, false);
    assert.equal(mesh(second).visible, true);
    first.userData.updateLod('lod0');
    const socket = 'SOCKET_Utility_Dorsal';
    const mount = 'GLTFKit_Module_mod_winch_hd_' + socket + '_FIXTURE_pods/pod_utility.glb';
    assert.equal(first.getObjectByName(mount), undefined);
    a.data.fittings.push('mod_winch_hd');
    markAuthoredBoundaryForReadmission(a.mesh, 'refit');
    const gate = Promise.withResolvers();
    let waiting = false, gateReleased = false;
    const checkFrame = () => {
      const mounted = a.mesh.getObjectsByProperty('name', meshName);
      assert.equal(mounted.length, 1);
      assert.equal(mounted[0].visible, true);
      assert.ok(mounted[0].isMesh || mounted[0].userData.spacefaceInstanceProxy);
      assert.equal(second.parent, b.mesh);
    };
    await admit(a, {
      prepareAuthoredGpuResidency() { waiting = true; return gate.promise; },
    }, () => {
      checkFrame();
      if (waiting && !gateReleased) {
        assert.equal(first.parent, a.mesh);
        assert.equal(roots.get(a.id), first);
        gateReleased = true;
        gate.resolve({ skipped: false });
      }
    });
    assert.equal(gateReleased, true);
    const fitted = roots.get(a.id);
    assertIndependent(fitted);
    assert.equal(first.parent, null);
    assert.equal(fitted.parent, a.mesh);
    assert.equal(fitted.getObjectsByProperty('name', socket).length, 1);
    const anchor = fitted.getObjectByName(socket);
    assert.equal(plan.rows[plan.sockets[socket]].name, socket);
    assert.equal(plan.sockets[socket], record.markers.find(marker => marker.name === socket).planIndex);
    assert.equal(anchor.userData.role, 'utility');
    const local = fitted.userData.hull.worldToLocal(anchor.getWorldPosition(new THREE.Vector3()));
    assert.ok(fitted.getObjectByName(mount).position.distanceTo(local) < 1e-6);
    assert.equal(second.getObjectByName(mount), undefined);
    assert.equal(pkg.hullBindings, plan);
    canvas.dispatchEvent(new Event('webglcontextlost'));
    assert.equal(originalDevice.current(), false);
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    const restored = residencyDevice(renderer);
    assert.notEqual(restored.gpu, originalDevice.gpu);
    assert.equal(originalDevice.gpu.live, false);
    markAuthoredBoundaryForReadmission(a.mesh, 'context-restored');
    await admit(a, {}, checkFrame);
    const rebound = roots.get(a.id);
    assert.notEqual(rebound, fitted);
    assertIndependent(rebound);
    assert.ok(rebound.getObjectByName(mount));
    assert.equal(mesh(rebound).geometry, mesh(second).geometry);
    assert.equal(pkg.hullBindings, plan);
    assert.equal(decodes, 1);
  } finally {
    for (const root of roots.values()) {
      root.userData.detachAuthoredMotion?.();
      root.userData.releaseAuthoredAssetResidency?.();
      root.parent?.userData.releaseAuthoredAssetResidency?.();
    }
    harness?.restore();
    retireResidencyDevice(renderer, true);
    invalidatePartsLibraryCaches(renderer);
    loader.dispose();
  }
});
