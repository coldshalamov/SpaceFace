import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { projectedShipDiameterPx, createShipLodState, shipLodMatrixSnapshot, shipLodSphereRadius } from '../src/render/lod.js';
import { shipMayStepDown, resolveLiveWholeShipLodTransition, selectSpawnLodLevel } from '../src/render/wholeShipLodPolicy.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { wholeShipVisualForEntity, wholeShipLodFileForEntity, initialWholeShipLodForBoundary,
  initialWholeShipLodPublicationSafe, authoredPrewarmRequestsForEntities,
  installWholeShipLodFamilyController, primeAuthoredState } from '../src/render/partsLibrary.js';

function cameraAtOrigin(camera) { camera.position.set(0, 0, 0); camera.lookAt(0, 0, -1); camera.updateMatrixWorld(); camera.updateProjectionMatrix(); return camera; }

test('ship projection uses diameter and conservatively handles off-axis and near-plane spheres', () => {
  const camera = cameraAtOrigin(new THREE.PerspectiveCamera(90, 2, 1, 1000));
  const viewport = { width: 1600, height: 800 };
  const centered = projectedShipDiameterPx({ x: 0, y: 0, z: -100 }, 10, camera, viewport);
  assert.ok(centered >= 80 && centered < 90, String(centered));
  assert.ok(projectedShipDiameterPx({ x: 90, y: 0, z: -100 }, 10, camera, viewport) >= centered);
  assert.equal(projectedShipDiameterPx({ x: 0, y: 0, z: -10 }, 10, camera, viewport), Infinity);
  assert.equal(projectedShipDiameterPx({ x: 0, y: 0, z: -100 }, 10, null, viewport), Infinity);
  const ortho = cameraAtOrigin(new THREE.OrthographicCamera(-100, 100, 50, -50, 1, 1000));
  assert.equal(projectedShipDiameterPx({ x: 0, y: 0, z: -100 }, 10, ortho, viewport), 160);
});

// The flight camera: 74 degrees down, 50 degree lens, 1280x720, `zoom` world units from the focus.
function flightCamera(zoom) {
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 20000);
  const tilt = 74 * Math.PI / 180;
  camera.position.set(0, zoom * Math.sin(tilt), -zoom * Math.cos(tilt));
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  return camera;
}
const frame = { width: 1280, height: 720 };
// The world point on the flight plane that draws at this normalised screen position.
function onScreen(camera, ndcX, ndcY) {
  const ray = new THREE.Vector3(ndcX, ndcY, 0.5).unproject(camera).sub(camera.position);
  return camera.position.clone().addScaledVector(ray, -camera.position.y / ray.y);
}
function shipPx(camera, collisionRadius, ndcX, ndcY) {
  return projectedShipDiameterPx(onScreen(camera, ndcX, ndcY), shipLodSphereRadius(collisionRadius, 0), camera, frame);
}

test('projected size covers the drawn sphere without inflating it toward the screen edge', () => {
  const camera = flightCamera(160);
  const radius = 28.8;
  for (const [ndcX, ndcY] of [[0, 0], [0.9, 0], [0, 0.9], [-0.9, -0.9]]) {
    const at = onScreen(camera, ndcX, ndcY);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i <= 90; i++) {
      for (let j = 0; j < 180; j++) {
        const lat = Math.PI * (i / 90 - 0.5), lon = Math.PI * j / 90;
        const p = new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon))
          .multiplyScalar(radius).add(at).project(camera);
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
      }
    }
    const outline = Math.max((maxX - minX) * frame.width / 2, (maxY - minY) * frame.height / 2);
    const px = projectedShipDiameterPx(at, radius, camera, frame);
    assert.ok(px >= outline - 0.01 && px <= outline * 1.02, `${ndcX},${ndcY}: ${px} for a ${outline}px sphere`);
  }
});

test('fight-distance tiers follow the size of the ship, not where it is on screen', () => {
  const tier = (zoom, radius, ndcX) => selectSpawnLodLevel(shipPx(flightCamera(zoom), radius, ndcX, 0));
  for (const ndcX of [0, 0.3]) {
    assert.equal(tier(160, 14, ndcX), 'lod1', `lancer at ${ndcX}`);
    assert.equal(tier(200, 18, ndcX), 'lod1', `reaver at ${ndcX}`);
  }
  assert.equal(tier(160, 12, 0.9), 'lod1', 'wasp at the screen edge');
  assert.equal(tier(90, 14, 0), 'lod0', 'a close ship keeps full detail');
  assert.equal(tier(144, 18, 0), 'lod0', 'a big hull at the Adventure chase keeps full detail');
});

test('a hull crossing the screen at one zoom keeps one tier', () => {
  const camera = flightCamera(200);
  const lod = createShipLodState('lod1');
  for (let step = -90; step <= 90; step++) {
    assert.equal(lod.resolve(shipPx(camera, 18, step / 100, 0), step + 90), 'lod1', `screen x ${step / 100}`);
  }
});

test('ordinary ship policy dwells ~0.5 s, uses hysteresis, and immediately restores protected or near hulls', () => {
  const lod = createShipLodState();
  assert.equal(lod.resolve(200, 0), 'lod0');        // crossed into the lod1 band: dwell starts
  assert.equal(lod.resolve(200, 0.49), 'lod0');     // still dwelling (~0.5 s required)
  assert.equal(lod.resolve(200, 0.5), 'lod1');      // held the band -> presents lod1
  assert.equal(lod.resolve(300, 1), 'lod1');        // inside the 240-400 dead band: holds
  assert.equal(lod.resolve(200, 1.1), 'lod1');      // back under the demote boundary: stays
  assert.equal(lod.resolve(70, 1.6), 'lod1');       // crossed into the lod2 band: dwell restarts
  assert.equal(lod.resolve(70, 2.1), 'lod2');       // held -> lod2
  // The swap cap counts non-lod0 transitions: two in the window already, so the lod2->lod1
  // promotion past 190 px must wait for the window to roll even though the dwell elapsed.
  assert.equal(lod.resolve(200, 3), 'lod2');
  assert.equal(lod.resolve(200, 3.6), 'lod2', 'capped: two swaps inside 10 s');
  assert.equal(lod.resolve(200, 11), 'lod1', 'oldest swap aged out of the window');
  assert.equal(lod.resolve(450, 12), 'lod0');       // near: urgent promote past 400 px, no dwell
  assert.equal(lod.resolve(70, 12.5, true), 'lod0');// protected body pins lod0 at once
  assert.equal(lod.resolve(Infinity, 13), 'lod0');  // invalid projection: fail-safe lod0
});

test('a dead-band hover never moves the presented tier in either direction', () => {
  const low = createShipLodState('lod1');
  for (const px of [241, 270, 300, 345, 399]) assert.equal(low.resolve(px, px / 100), 'lod1');
  const high = createShipLodState();
  for (const px of [241, 270, 300, 345, 399]) assert.equal(high.resolve(px, px / 100 + 20), 'lod0');
  const deep = createShipLodState('lod2');
  assert.equal(deep.resolve(140, 1), 'lod2');       // inside the 110-190 band: holds lod2
  assert.equal(deep.resolve(200, 1.1), 'lod2');     // crossed up: dwells before promoting
  assert.equal(deep.resolve(200, 1.7), 'lod1');
});

test('aces, allies and traffic can step down while player, bosses and interactive ships stay full', () => {
  const npc = { type: 'ship', team: 1, data: { defId: 'ship_wasp' } };
  for (const ship of [npc, { ...npc, team: 2 },
    { ...npc, data: { champion: true, namedAceId: 'ace', callsign: 'Ace' } },
    { ...npc, data: { trafficRole: 'hauler', name: 'Trader' } }]) {
    assert.equal(shipMayStepDown(ship), true, 'named ace, ally or trader must be eligible');
  }
  for (const ship of [{ ...npc, isPlayer: true }, { ...npc, data: { boss: { kind: 'sector' } } },
    { ...npc, data: { encounterBoss: true } }, { ...npc, data: { interactive: true } },
    { ...npc, flags: { hero: true } }]) {
    assert.equal(shipMayStepDown(ship), false, 'player, boss or framed/interactive contact must stay full');
  }
  assert.equal(resolveLiveWholeShipLodTransition('lod0', 'lod1', { allowLoad: true }).action, 'load');
  assert.equal(resolveLiveWholeShipLodTransition('lod0', 'lod1', {}).action, 'keep');
});

test('real combat specs select their exact available visual families', () => {
  const lancer = makeEnemySpawnSpec('lancer_sniper', 2, { x: 0, z: 0 });
  const dart = makeEnemySpawnSpec('wasp_swarmer', 2, { x: 0, z: 0 });
  const waspVisual = wholeShipVisualForEntity(lancer, { requiredWholeShip: true });
  const dartVisual = wholeShipVisualForEntity(dart, { requiredWholeShip: true });
  assert.equal(shipMayStepDown(lancer), true);
  assert.equal(waspVisual.lodFamily.lod1, 'wholeships/wasp_production_v1_lod1.glb');
  assert.equal(dartVisual.file, 'wholeships/ashline_dart.glb');
  assert.equal(dartVisual.lodFamily, undefined,
    'the Dart package carries all three tiers in-file and keeps no external family reference');
  assert.equal(wholeShipLodFileForEntity(dart, 'lod1'), 'wholeships/ashline_dart.glb');
  assert.equal(wholeShipLodFileForEntity(dart, 'lod2'), 'wholeships/ashline_dart.glb');
});

test('first admission and prewarm use a fresh exact-family projection, and reject stale or protected results', () => {
  const entity = makeEnemySpawnSpec('lancer_sniper', 2, { x: 0, z: 0 });
  entity.id = 71;
  const camera = cameraAtOrigin(new THREE.PerspectiveCamera(90, 2, 1, 1000));
  const viewport = { width: 1600, height: 800 };
  const sample = { entity, px: 24, at: 1000, protectedBody: false, camera, viewport,
    width: viewport.width, height: viewport.height, view: shipLodMatrixSnapshot(camera.matrixWorldInverse),
    projection: shipLodMatrixSnapshot(camera.projectionMatrix) };
  assert.equal(shipLodMatrixSnapshot(camera.projectionMatrix, sample.projection), sample.projection);
  const boundary = { userData: { initialShipLodSample: sample } };
  const file = 'wholeships/wasp_production_v1_lod2.glb';
  assert.equal(initialWholeShipLodForBoundary(entity, boundary, 1100), 'lod2');
  entity.data.champion = true; entity.data.namedAceId = 'ace'; sample.px = 60;
  assert.equal(initialWholeShipLodForBoundary(entity, boundary, 1100), 'lod2', 'champion ace at 60 px steps down');
  entity.team = 2; entity.data.trafficRole = 'hauler'; sample.px = 150;
  assert.equal(initialWholeShipLodForBoundary(entity, boundary, 1100), 'lod1', 'friendly trader admits the mid tier');
  entity.isPlayer = true;
  assert.equal(initialWholeShipLodForBoundary(entity, boundary, 1100), 'lod0', 'player never steps down');
  entity.isPlayer = false; sample.px = 24;
  assert.equal(initialWholeShipLodPublicationSafe(entity, boundary, 'lod2', file, 1100), true);
  sample.px = 150;
  assert.equal(initialWholeShipLodForBoundary(entity, boundary, 1100), 'lod1',
    'a 150 px contact admits the silhouette-preserving mid tier, not the full body');
  sample.px = 280;
  assert.equal(initialWholeShipLodForBoundary(entity, boundary, 1100), 'lod0',
    'the 240-400 px dead band spawns at full detail — below the promote boundary but not small');
  sample.px = 24;
  const requests = authoredPrewarmRequestsForEntities([entity], { includeSpawnableArchetypes: false,
    initialLodForEntity: e => initialWholeShipLodForBoundary(e, boundary, 1100) });
  assert.ok(requests.some(r => r.slot === 'hull' && r.url.endsWith(file)));
  assert.equal(initialWholeShipLodForBoundary(entity, boundary, 1251), 'lod0');
  assert.equal(initialWholeShipLodPublicationSafe(entity, boundary, 'lod2', file, 1251), false);
  sample.px = 200;
  assert.equal(initialWholeShipLodPublicationSafe(entity, boundary, 'lod2', file, 1100), false,
    'the ship grew past the lod2 promote band during admission — the stale pick must not publish');
  sample.px = Infinity;
  assert.equal(initialWholeShipLodForBoundary(entity, boundary, 1100), 'lod0');
  sample.px = 24;
  sample.protectedBody = true;
  assert.equal(initialWholeShipLodPublicationSafe(entity, boundary, 'lod2', file, 1100), false);
  sample.protectedBody = false;
  assert.equal(initialWholeShipLodForBoundary({ ...entity }, boundary, 1100), 'lod0');
  assert.equal(initialWholeShipLodPublicationSafe(entity, boundary, 'lod2', 'wholeships/other.glb', 1100), false);
  camera.fov = 70; camera.updateProjectionMatrix();
  assert.notEqual(shipLodMatrixSnapshot(camera.projectionMatrix, sample.projection), sample.projection);
  assert.equal(initialWholeShipLodPublicationSafe(entity, boundary, 'lod2', file, 1100), false);
  entity.data.boss = { kind: 'sector' };
  assert.equal(initialWholeShipLodForBoundary(entity, boundary, 1100), 'lod0');
});

test('first authored tier survives priming and can promote when lod0 was not initially resident', () => {
  const entity = makeEnemySpawnSpec('lancer_sniper', 2, { x: 0, z: 0 });
  const scene = new THREE.Group(), boundary = new THREE.Group(), coarse = new THREE.Group();
  scene.add(boundary); boundary.add(coarse);
  coarse.userData.lod = createShipLodState();
  let primed;
  coarse.userData.updateLod = level => { primed = level; };
  const fallback = new THREE.Group();
  primeAuthoredState(coarse, fallback, entity, 'lod2');
  assert.equal(primed, 'lod2');
  boundary.userData.lod = coarse.userData.lod;
  assert.equal(installWholeShipLodFamilyController(boundary, entity, next => { boundary.userData.lod = next.userData.lod; }, { lodLevel: 'lod2' }), true);
  assert.equal(boundary.userData.wholeShipLodRoots.lod2, coarse);
  boundary.userData.updateLod('lod0'); // missing renderer: current visible body must survive
  assert.equal(boundary.userData.wholeShipLodActiveLevel, 'lod2');
  assert.equal(coarse.parent, boundary);
  const fine = new THREE.Group(); fine.userData.lod = createShipLodState();
  boundary.userData.wholeShipLodRoots.lod0 = fine;
  boundary.userData.updateLod('lod0');
  assert.equal(boundary.userData.wholeShipLodActiveLevel, 'lod0');
  assert.equal(fine.parent, boundary);
  assert.equal(coarse.parent, null);
  // A fresh partial-package identity rebinds the existing controller and cannot expose old Wasp roots.
  boundary.remove(fine);
  const replacement = new THREE.Group(); boundary.add(replacement);
  entity.data = { defId: 'ship_hornet', sectorId: 'sector_helios_prime' };
  installWholeShipLodFamilyController(boundary, entity, () => {}, { committedAuthored: { root: replacement } });
  assert.equal(boundary.userData.wholeShipLodFamilyInstalled, true);
  assert.equal(boundary.userData.wholeShipLodFamily.lod1, 'wholeships/hornet_production_v1_lod1.glb');
  assert.equal(boundary.userData.wholeShipLodRoots.lod0, replacement);
  assert.equal(replacement.parent, boundary);
  assert.deepEqual(Object.keys(boundary.userData.wholeShipLodRoots), ['lod0']);
  // An ineligible boss still uninstalls the controller instead of retaining old tiers.
  boundary.remove(replacement);
  const bossRoot = new THREE.Group(); boundary.add(bossRoot);
  entity.data.boss = { kind: 'sector' };
  installWholeShipLodFamilyController(boundary, entity, () => {}, { committedAuthored: { root: bossRoot } });
  assert.equal(boundary.userData.wholeShipLodFamilyInstalled, false);
  assert.equal(boundary.userData.wholeShipLodActiveLevel, null);
  assert.equal(bossRoot.parent, boundary);
  assert.equal(Object.keys(boundary.userData.wholeShipLodRoots).length, 0);
});
