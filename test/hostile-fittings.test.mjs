import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { makeSwarmStockVisualSpec } from '../src/runtime/representativeCombatActors.js';
import { snapshotDoctrineTell } from '../src/runtime/requiredCombatOutcomes.js';
import { buildComposedShip, wholeShipVisualForEntity } from '../src/render/partsLibrary.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';

function assemble(id, overrides = {}) {
  const entity = { ...makeSwarmStockVisualSpec(id), id: 7, alive: true, ...overrides };
  const options = { requiredWholeShip: true };
  const { file, assetId } = wholeShipVisualForEntity(entity, options);
  const record = { slot: 'hull', url: 'assets/ships/release/parts/' + file, assetId,
    markers: [{ name: 'SOCKET_Utility_Dorsal', matrix: new THREE.Matrix4(), tags: { socket: true }, userData: {} }],
    bounds: { size: [2, 1, 1], center: [0, 0, 0] }, metadata: { integratedHardpoints: true },
    primitives: [{ key: 'LOD0_Hull', name: 'LOD0_Hull', tags: { lod: 'lod0' },
      matrix: new THREE.Matrix4(), material: new THREE.MeshStandardMaterial(), geometry: new THREE.BoxGeometry() }] };
  const scene = new THREE.Scene(), owner = new THREE.Group();
  scene.add(owner);
  const { root } = buildComposedShip(entity, new Map([['hull', [record]]]), scene, owner, options);
  return { entity, root, carriage: root.getObjectByName('AttackCarriage_' + id) };
}

test('stock hostiles keep their different hardware and the Dart retains its live fuse', () => {
  for (const id of ['wasp_swarmer', 'detonator_dart', 'corsair_raider', 'bruiser_brawler',
    'load_tug', 'reaver_pirate', 'lancer_sniper']) {
    const { root, carriage } = assemble(id);
    assert.ok(carriage?.isMesh, id);
    assert.equal(carriage.parent, root.userData.hull);
    assert.ok(carriage.geometry.index.count <= 125 * 3);
    if (id === 'detonator_dart') assert.ok(root.getObjectByName('Detonator Dart fuse'));
  }
  assert.equal(assemble('wasp_swarmer', { team: 0 }).carriage, undefined);
  assert.equal(assemble('wasp_swarmer', { isPlayer: true }).carriage, undefined);
});

test('a Wasp winds back on the attack clock, closes on capture and sheds only its own corners', () => {
  const { entity, root, carriage } = assemble('wasp_swarmer');
  const wingman = assemble('wasp_swarmer').carriage;
  assert.equal(carriage.geometry, wingman.geometry);
  const tracker = createShipMicroMotionTracker(), bus = createBus();
  tracker.bindEvents(bus);
  function show(time, options) {
    tracker.updateCraftMicroMotion(entity, root, time, 1 / 60, { playerId: 1, ...options });
  }
  show(1);
  bus.emit('ai:telegraph', snapshotDoctrineTell({ playerId: 1, entities: new Map([[7, entity]]) },
    { entityId: 7, targetId: 1, durationTicks: 60, kind: 'engine_flare', phase: 'engine_flare' }));
  show(1.5);
  assert.ok(carriage.position.x < -.1);
  assert.equal(wingman.position.x, 0);
  show(1.52, { tetherActive: true, tetherTargetId: 7 });
  assert.equal(carriage.position.length(), 0);
  let count = wingman.geometry.drawRange.count;
  for (const hull of [50, 20, 7]) {
    root.userData.updateDamageState({ ...entity, hull, hullMax: 100 }, 2);
    assert.equal(carriage.geometry.index, wingman.geometry.index);
    assert.ok(carriage.geometry.drawRange.count < count);
    count = carriage.geometry.drawRange.count;
  }
  assert.ok(count > wingman.geometry.drawRange.count / 2);
});
