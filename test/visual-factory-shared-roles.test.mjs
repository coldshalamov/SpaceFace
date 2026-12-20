import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { SHARED_MATERIAL_ROLE } from '../src/render/sharedMaterialRoles.js';
import { createVisualFactory, invalidateVisualFactoryCaches, setEnvMapForShips } from '../src/render/visualFactory.js';

import { sharedMaterialForProbe } from '../src/render/partsLibrary.js';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';

const SHARED_ROLES = new Set(Object.values(SHARED_MATERIAL_ROLE));

function stubCanvas() {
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
    fillStyle: '',
    strokeStyle: '',
    font: '',
    textAlign: 'left',
    lineWidth: 1,
    globalAlpha: 1,
  };
  return { width: 256, height: 256, getContext: () => context, style: {}, addEventListener() {} };
}

globalThis.document = {
  createElement: (tag) => (tag === 'canvas' ? stubCanvas() : { style: {}, appendChild() {}, addEventListener() {} }),
};

test.before(() => {
  globalThis.__SF_VISUAL_FACTORY_THROW__ = true;
});
test.after(() => {
  delete globalThis.__SF_VISUAL_FACTORY_THROW__;
});

function collectLitMaterials(root) {
  const materials = [];
  root.traverse((object) => {
    if (!object.isMesh) return;
    const list = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of list) {
      if (!material) continue;
      if (material.isMeshStandardMaterial || material.isMeshPhysicalMaterial) {
        materials.push({ material, name: object.name || object.type });
      }
    }
  });
  return materials;
}

test('same-realm factory chrome keeps independent scene maps, shader hooks and retirement', () => {
  const nativeMap = new THREE.Texture();
  const firstMap = new THREE.Texture();
  const secondMap = new THREE.Texture();
  const replacement = new THREE.Texture();
  const first = createVisualFactory({ ownChromeMaterials: true });
  const second = createVisualFactory({ ownChromeMaterials: true });
  const player = { id: 15, type: 'ship', factionId: 'faction_scn', radius: 12,
    data: { defId: 'ship_kestrel' } };
  const chrome = (factory, entity = player, intensity = 0.85) => collectLitMaterials(factory.build(entity))
    .map(({ material }) => material).find(material => material.transparent && material.envMapIntensity === intensity);
  try {
    setEnvMapForShips(nativeMap);
    const native = chrome(createVisualFactory());
    const early = chrome(first);
    assert.equal(early.envMap, null);
    first.setChromeEnvironment(firstMap);
    second.setChromeEnvironment(secondMap);
    const later = chrome(second);
    const corporate = chrome(first, { ...player, factionId: 'faction_mts' }, 0.70);
    assert.equal(early.envMap, firstMap);
    assert.equal(later.envMap, secondMap);
    assert.equal(native.envMap, nativeMap);
    assert.equal(corporate.envMap, firstMap);
    assert.equal(chrome(first), early);
    assert.equal(early.customProgramCacheKey(), native.customProgramCacheKey());
    first.setChromeEnvironment(replacement);
    assert.equal(early.envMap, replacement);
    assert.equal(corporate.envMap, replacement);
    let retired = 0;
    early.addEventListener('dispose', () => retired++);
    first.disposeOwnedChromeMaterials();
    assert.equal(retired, 1);
    assert.equal(later.envMap, secondMap);
    assert.equal(native.envMap, nativeMap);
  } finally {
    first.disposeOwnedChromeMaterials();
    second.disposeOwnedChromeMaterials();
    setEnvMapForShips(null);
    for (const texture of [nativeMap, firstMap, secondMap, replacement]) texture.dispose();
  }
});

function assertFactoryRoles(root, label) {
  const lit = collectLitMaterials(root);
  assert.ok(lit.length > 0, `${label} must create at least one Standard/Physical material`);
  for (const { material, name } of lit) {
    const role = material.userData && material.userData.spacefaceSharedMaterialRole;
    assert.ok(
      SHARED_ROLES.has(role),
      `${label} ${name} missing shared role (got ${role})`,
    );
    assert.equal(
      material.userData.spacefaceBatchKey,
      undefined,
      `${label} ${name} must not collapse unlike hulls into one BatchedMesh`,
    );
  }
  return lit;
}

test.afterEach(() => invalidateVisualFactoryCaches());

test('only the Dart held by the presented Line changes its fuse lamp to cyan', () => {
  const factory = createVisualFactory();
  const dart = { id: 23, occupantGeneration: 17, type: 'ship', radius: 8,
    data: { silhouette: 'detonator_dart' } };
  const peer = { ...dart, id: 24, occupantGeneration: 18 };
  const body = factory.build(dart);
  const colorOf = root => root.getObjectByName('Detonator Dart fuse').material.emissive.getHex();
  const otherBody = factory.build(peer);
  const tether = { active: true, targetId: peer.id, targetGeneration: peer.occupantGeneration };
  const committed = { active: true, targetId: dart.id, targetGeneration: dart.occupantGeneration };
  const state = { player: { tether }, render: { combatLine: { managed: true, tether: committed } } };
  body.userData.updateAuthoredMotion(dart, 0, {}, state);
  assert.equal(colorOf(body), 0x39d0ff);
  assert.equal(colorOf(otherBody), 0xff5030);
  committed.targetGeneration++;
  body.userData.updateAuthoredMotion(dart, 1, {}, state);
  assert.equal(colorOf(body), 0xff5030);
});

test('the lead Dart fuse breathes through the lesson and stays steady when flashing is reduced', () => {
  const factory = createVisualFactory();
  const dart = { id: 23, occupantGeneration: 17, type: 'ship', radius: 8,
    data: { silhouette: 'detonator_dart' } };
  const spawned = { ...dart, data: { ...dart.data, dartLessonUntilTick: 440 } };
  const state = { tick: 230, run: { wave: 3 }, entities: new Map([[dart.id, spawned]]) };
  const body = factory.build(dart);
  const lamp = body.getObjectByName('Detonator Dart fuse').material;
  const steady = lamp.emissiveIntensity;
  body.userData.updateAuthoredMotion(dart, 3.83, {}, state);
  assert.ok(lamp.emissiveIntensity < steady, 'the packet actor reads the date from its exact spawn life');
  spawned.occupantGeneration++;
  body.userData.updateAuthoredMotion(dart, 3.83, {}, state);
  assert.equal(lamp.emissiveIntensity, steady, 'a recycled id cannot lend its pulse to an older actor');
  spawned.occupantGeneration--;
  body.userData.updateAuthoredMotion(dart, 3.83, { reducedFlash: true }, state);
  assert.equal(lamp.emissiveIntensity, steady);
  const tether = { active: true, targetId: dart.id, targetGeneration: dart.occupantGeneration };
  body.userData.updateAuthoredMotion(dart, 3.83, {}, { ...state, player: { tether } });
  assert.equal(lamp.emissive.getHex(), 0x39d0ff);
  assert.equal(lamp.emissiveIntensity, steady);
  body.userData.updateAuthoredMotion(dart, 7.33, {}, { ...state, tick: 440 });
  assert.equal(lamp.emissive.getHex(), 0xff5030);
  assert.equal(lamp.emissiveIntensity, steady);
});

test('factory ship and rock materials join an existing shader family', () => {
  const factory = createVisualFactory();
  const ship = factory.build({
    id: 11,
    type: 'ship',
    radius: 8,
    team: 0,
    isPlayer: true,
    data: { defId: 'ship_kestrel' },
  });
  const rock = factory.build({
    id: 21,
    type: 'asteroid',
    radius: 12,
    data: { typeId: 'ast_common_rock' },
  });

  const shipLit = assertFactoryRoles(ship, 'ship');
  const rockLit = assertFactoryRoles(rock, 'rock');

  assert.ok(
    shipLit.some((entry) => entry.material.userData.spacefaceSharedMaterialRole === SHARED_MATERIAL_ROLE.HULL),
    'a factory ship must stamp at least one hull family material',
  );
  assert.ok(
    shipLit.some((entry) => entry.material.userData.spacefaceSharedMaterialRole === SHARED_MATERIAL_ROLE.CANOPY),
    'a factory ship must stamp canopy glass onto the shared canopy family',
  );
  assert.ok(
    rockLit.every((entry) => entry.material.userData.spacefaceSharedMaterialRole === SHARED_MATERIAL_ROLE.ROCK),
    'a factory rock must stay on the rock family',
  );
});

test('a new factory hull reuses the hull program family instead of minting one', () => {
  const factory = createVisualFactory();
  const player = factory.build({
    id: 31,
    type: 'ship',
    radius: 8,
    team: 0,
    isPlayer: true,
    data: { defId: 'ship_kestrel' },
  });
  const hostile = factory.build({
    id: 32,
    type: 'ship',
    radius: 8,
    team: 1,
    data: { defId: 'ship_kestrel' },
  });

  const paintedHull = (root) => collectLitMaterials(root)
    .map((entry) => entry.material)
    .find((material) => material.userData.spacefaceSharedMaterialRole === SHARED_MATERIAL_ROLE.HULL
      && material.map && material.roughnessMap && material.normalMap
      && material.transparent !== true);
  const playerHull = paintedHull(player);
  const hostileHull = paintedHull(hostile);

  assert.ok(playerHull && hostileHull, 'both ships need a painted hull');
  assert.notEqual(playerHull.uuid, hostileHull.uuid, 'each hull keeps its own material instance');
  assert.notEqual(playerHull.map, hostileHull.map, 'paint stays a per-hull texture bind');
  assert.equal(
    playerHull.userData.spacefaceProgramFamily,
    hostileHull.userData.spacefaceProgramFamily,
    'a new hull must reuse the existing hull shader family',
  );
});

test('DRAW13 B close physical clearcoat values stay exact on direct hulls', t => {
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
  const root = new THREE.Group(), geometry = new THREE.BoxGeometry();
  scene.add(root);
  t.after(() => { crowd.dispose(); scene.clear(); geometry.dispose(); });
  for (const clearcoat of [.321, .322]) {
    const base = new THREE.MeshPhysicalMaterial({ clearcoat });
    const m = sharedMaterialForProbe(base, { tint: 'hull' }, { hull: '#918273' });
    root.add(new THREE.Mesh(geometry, m));
    base.dispose();
  }
  crowd.bind(root, null, 51, 1, 'ship');
  assert.equal(crowd.sync([root]).instances, 0);
  assert.deepEqual(root.children.map(l => l.material.clearcoat), [.321, .322]);
});
