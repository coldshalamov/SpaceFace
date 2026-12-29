import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { forwardSeam, hullHalfFor } from '../src/data/hullHalves.js';
import { hullClassForMass } from '../src/data/hullFractureSeams.js';
import { SWARM_CHARACTER_SHEET } from '../src/data/swarmCharacter.js';
import { makeSwarmStockVisualSpec } from '../src/runtime/representativeCombatActors.js';
import { victimVisualFor } from '../src/systems/aftermathWrecks.js';
import { releaseOwnerInstances, swarmCharacterDrawSpec } from '../src/render/partsLibrary.js';
import { disposePresentedSceneMatrices, updatePresentedSceneMatrices } from '../src/render/presentedSceneMatrices.js';
import { createReadyPackagedBodyCache } from '../src/render/readyPackagedBodies.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';
import { captureReadyWreck, createVisualFactory, deadenPackagedHulkSteps, fitPackagedGroup,
  wreckPackagedFile } from '../src/render/visualFactory.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b);

function witness(id) {
  const ship = { ...makeSwarmStockVisualSpec(id), id: 7, occupantGeneration: 3, alive: true };
  const tracker = createShipMicroMotionTracker(), mesh = new THREE.Group();
  mesh.userData.hull = new THREE.Group();
  mesh.add(mesh.userData.hull);
  mesh.userData.hull.scale.setScalar(ship.radius * swarmCharacterDrawSpec(ship).scale);
  tracker.updateCraftMicroMotion(ship, mesh, 10, 1 / 60);
  tracker.onKilled(ship);
  tracker.prune(new Set());
  const visual = victimVisualFor(ship.data, ship.team);
  const entity = { id: 8, type: 'wreck', alive: true, pos: ship.pos, radius: ship.radius,
    data: { parentType: 'ship', killedAt: 10, aftermath: { victimId: ship.id }, hulkVisual: visual } };
  return { ship, tracker, entity, visual };
}

test('a witnessed Swarm kill follows the flight fit, then settles on the unchanged contact body', () => {
  for (const row of SWARM_CHARACTER_SHEET) {
    const { entity, tracker } = witness(row.enemyId);
    const mesh = new THREE.Group();
    mesh.userData.hull = new THREE.Group();
    mesh.userData.hull.userData.hulkDeadBody = true;
    mesh.scale.setScalar(2);
    const before = structuredClone(entity);
    tracker.updateDeathSpiral(entity, mesh, 10.05, .016);
    assert.equal(mesh.visible, false);
    tracker.updateDeathSpiral(entity, mesh, 10.1, .016);
    assert.equal(mesh.visible, true);
    near(mesh.scale.x, 2 * row.scale);
    let last = mesh.scale.x;
    for (let frame = 1; frame <= 40; frame++) {
      const now = 10.1 + frame / 60;
      tracker.updateDeathSpiral(entity, mesh, now, 1 / 60);
      const drawn = mesh.scale.x;
      assert.ok(Math.abs(drawn - 2) <= Math.abs(last - 2) && Math.abs(drawn - last) < .06);
      tracker.updateDeathSpiral(entity, mesh, now, 0);
      near(mesh.scale.x, drawn);
      last = drawn;
    }
    near(last, 2);
    assert.deepEqual(entity, before);
  }
});

test('an admitted body takes over the preview without replaying the cut, and a haul ends the fit', () => {
  const { entity, tracker } = witness('bruiser_brawler');
  const root = new THREE.Group();
  root.userData.resolvingMarker = new THREE.Group();
  root.userData.resolvingMarker.userData.admissionStandInHull = true;
  root.add(root.userData.resolvingMarker);
  tracker.updateDeathSpiral(entity, root, 10.1, .016);
  near(root.scale.x, 1.6);
  tracker.updateDeathSpiral(entity, root, 10.28, .016);
  const preview = root.scale.x;
  assert.ok(preview > 1 && preview < 1.6);
  root.remove(root.userData.resolvingMarker);
  delete root.userData.resolvingMarker;
  root.userData.hull = new THREE.Group();
  root.userData.hull.userData.hulkDeadBody = true;
  root.add(root.userData.hull);
  tracker.updateDeathSpiral(entity, root, 10.28, 0);
  near(root.scale.x, preview);
  tracker.showSlammedWreck(entity.id, 10.30);
  tracker.updateDeathSpiral(entity, root, 10.30, .016);
  near(root.scale.x, 1);
});

test('no scale transfer to generic debris, another crew, or reduced motion', () => {
  for (const mode of ['generic', 'other', 'reduced']) {
    const { entity, tracker, visual } = witness('bruiser_brawler');
    const root = new THREE.Group();
    root.userData.hull = new THREE.Group();
    root.userData.hull.userData.hulkDeadBody = mode !== 'generic';
    if (mode === 'other') visual.lootTableId = 'pd_screen_escort';
    tracker.updateDeathSpiral(entity, root, 10.1, .016, { reducedMotion: mode === 'reduced' });
    near(root.scale.x, 1);
  }
});

test('the Bruiser carriage and both cut pieces share the fitted root, including on a free floor', async () => {
  const cache = createReadyPackagedBodyCache({ residency: { retain: () => true, releaseOwner() {} } });
  const factory = createVisualFactory({ readyPackagedBodies: cache });
  for (const piece of [null, 'seam', 'remainder']) {
    const { ship, tracker, entity, visual } = witness('bruiser_brawler');
    const body = wreckPackagedFile(entity);
    if (piece) {
      entity.radius *= .8;
      delete entity.data.hulkVisual;
      Object.assign(entity.data, { fracturePiece: piece, fractureVictimRadius: ship.radius,
        fractureSeamId: forwardSeam(hullClassForMass(ship.mass)).id,
        fractureVisual: { ...visual, sourceId: ship.id, sourceGeneration: ship.occupantGeneration } });
    }
    const file = wreckPackagedFile(entity);
    const share = piece ? hullHalfFor(body, entity.data).share : 1;
    const geometry = new THREE.BoxGeometry(2, 1, 1), packaged = new THREE.Group();
    packaged.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()));
    for (const _ of deadenPackagedHulkSteps(packaged)) { /* finish the cold producer */ }
    fitPackagedGroup(packaged, .86 * ship.radius * share);
    const record = { assetId: file, residency: { key: file } };
    assert.ok(captureReadyWreck(cache, file, entity, packaged, record, cache.generation));
    const root = factory.build(entity);
    const scene = new THREE.Scene();
    scene.matrixAutoUpdate = scene.matrixWorldAutoUpdate = false;
    scene.add(root);
    try {
      root.userData.freeAttitude = !!piece;
      root.rotation.set(.4, .2, .8);
      const prior = root.quaternion.clone();
      const rig = root.getObjectByName('WreckCarriage_bruiser_brawler');
      assert.equal(!!rig, !piece);
      for (const [now, scale] of [[10.1, 1.6], [10.7, 1]]) {
        tracker.updateDeathSpiral(entity, root, now, .016);
        // The renderer commits moving roots after the final pose. Read the matrices
        // it would draw without letting a Three getter refresh any of them.
        updatePresentedSceneMatrices(scene);
        const hull = root.userData.hull;
        near(new THREE.Vector3().setFromMatrixScale(hull.matrixWorld).x * 2, 1.72 * ship.radius * share * scale);
        if (rig) near(new THREE.Vector3().setFromMatrixScale(rig.matrixWorld).x, .001 * ship.radius * scale);
        if (piece) assert.ok(root.quaternion.equals(prior));
      }
    } finally {
      disposePresentedSceneMatrices(scene);
      scene.remove(root);
      await releaseOwnerInstances(root);
    }
  }
  cache.clear();
});
