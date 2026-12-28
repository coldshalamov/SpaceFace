import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  createWorldObjectPicker,
  collectPresentedBodyLeaves,
  isSelectableWorldObject,
} from '../src/render/worldObjectPicking.js';
import { presentationAllowsTargetLock } from '../src/core/presentationAdmission.js';
import { insertAsteroidFieldRock } from '../src/world/asteroidField.js';
import { resolveWorldPresentationEntity } from '../src/world/presentationSources.js';
import {
  createAsteroidInstancePool, registerAsteroidBaseLeaf, releaseAsteroidInstancesForEntity,
  reserveAsteroidInstanceCapacity, resolveAsteroidInstanceEntityId, syncAsteroidInstancePool,
  translateAsteroidInstancePool,
} from '../src/render/instanceLayer/instanceLayer.js';
import { createWorldObjectHoverPresentation, readPresentedWorldPosition } from '../src/render/objectHoverFeedback.js';

const VP = { width: 1000, height: 800, left: 0, top: 0 };

test('a high hover anchor follows the presented hull, then falls back to the new occupant', () => {
  const root = new THREE.Group();
  root.position.set(-8, 31, 6);
  root.userData.presentationOccupantGeneration = 2;
  const entity = { id: 4, occupantGeneration: 2, pos: { x: 53, y: 35, z: -3 } };
  const state = { render: { meshes: new Map([[4, root]]) }, world: { frameOrigin: { x: 60, z: -10 } } };
  const out = {};
  assert.deepEqual(readPresentedWorldPosition(state, entity, out), { x: 52, y: 31, z: -4 });
  entity.occupantGeneration++;
  assert.deepEqual(readPresentedWorldPosition(state, entity, out), entity.pos);
});

function makeCamera() {
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 4000);
  camera.position.set(0, 100, 0.0001);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  return camera;
}

function bodyRoot(x, z, size = 10) {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshBasicMaterial());
  mesh.position.set(x, 0, z);
  root.add(mesh);
  root.updateMatrixWorld(true);
  return { root, mesh };
}

function makePicker(entities, extraMeshes, playerId = null) {
  const state = { entities, entityList: [...entities.values()], nextEntityId: 1000, playerId };
  const meshes = extraMeshes || new Map();
  const picker = createWorldObjectPicker({
    state,
    getCamera: () => makeCamera(),
    getMeshes: () => meshes,
    getViewport: () => VP,
  });
  return { state, meshes, picker };
}

test('pick and hover follow the drawn rock through slot compaction, origin shift and replacement', () => {
  const scene = new THREE.Scene();
  let delayGrowth = false;
  const pool = createAsteroidInstancePool(scene, {
    onMeshCreated(mesh) { mesh.userData.pipelinesPending = delayGrowth; },
  });
  const geometry = new THREE.IcosahedronGeometry(3, 1);
  const material = new THREE.MeshBasicMaterial();
  const entities = new Map();
  const meshes = new Map();
  for (let id = 1; id <= 300; id++) {
    const root = new THREE.Group();
    root.position.x = id === 300 ? 0 : id * 10 + 60;
    const body = new THREE.Mesh(geometry, material);
    body.userData.asteroidInstanceTypeId = 'ast_common_rock';
    body.userData.asteroidInstanceVariant = 0;
    root.userData.asteroidInstanceBody = body;
    root.add(body);
    scene.add(root);
    const entity = { id, type: 'asteroid', alive: true, occupantGeneration: 2, pos: { x: root.position.x, z: 0 } };
    entities.set(id, entity);
    meshes.set(id, root);
    registerAsteroidBaseLeaf(pool, entity, root);
  }
  const { state, picker } = makePicker(entities, meshes);
  state.render = { meshes, scene };
  state.world = { frameOrigin: { x: 0, z: 0 } };
  const target = entities.get(300);
  const pick = () => picker.pick(VP.width / 2, VP.height / 2)?.entity;
  assert.equal(syncAsteroidInstancePool(pool).submitted, 300);
  assert.equal(pick(), target);
  assert.equal(picker.diagnostics().scratchMeshes, 0, 'no triangle raycasts on instanced rocks');
  const hover = createWorldObjectHoverPresentation(state);
  hover.setEntity(target);
  const outline = scene.getObjectByName('worldObjectHover').children[0];
  const outgoing = pool.variants[0].mesh;
  delayGrowth = true;
  reserveAsteroidInstanceCapacity(pool, [pool.variants[0].capacity + 1]);
  meshes.get(300).position.x = 28;
  releaseAsteroidInstancesForEntity(pool, 1);
  meshes.delete(1);
  syncAsteroidInstancePool(pool);
  hover.update();
  assert.equal(resolveAsteroidInstanceEntityId(pool, outgoing, 0), target.id);
  assert.equal(outline.matrixWorld.elements[12], 0);
  assert.equal(pick(), target, 'the pending replacement is still off screen');
  translateAsteroidInstancePool(pool, -20, 0);
  state.world.frameOrigin.x = 20;
  hover.update();
  assert.equal(outline.matrixWorld.elements[12], -20);
  assert.equal(readPresentedWorldPosition(state, target, {}).x, 0);
  assert.equal(pick(), undefined);
  const next = pool.variants[0].mesh;
  next.userData.pipelinesPending = false;
  next.userData.sfAdmittedOnce = true;
  meshes.get(300).position.x = 0;
  syncAsteroidInstancePool(pool);
  assert.equal(pick(), target);
  assert.equal(resolveAsteroidInstanceEntityId(pool, outgoing, 0), null);
  const replacement = { ...target, occupantGeneration: 3 };
  entities.set(300, replacement);
  assert.equal(pick(), undefined, 'the old draw cannot select a replacement life');
  hover.setEntity(replacement);
  assert.equal(hover.subject, null);
  registerAsteroidBaseLeaf(pool, replacement, meshes.get(300));
  syncAsteroidInstancePool(pool);
  assert.equal(pick(), replacement);
  hover.dispose();
  pool.dispose();
  geometry.dispose();
  material.dispose();
});

test('the player hull never picks: no self hover card, no self target', () => {
  const player = { id: 7, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const rock = { id: 8, type: 'asteroid', alive: true, pos: { x: 12, z: 0 }, data: {} };
  const entities = new Map([[player.id, player], [rock.id, rock]]);
  const playerRoot = bodyRoot(0, 0, 20);
  const rockRoot = bodyRoot(12, 0, 20);
  const meshes = new Map([[player.id, playerRoot.root], [rock.id, rockRoot.root]]);
  const { picker } = makePicker(entities, meshes, player.id);

  // The player fills the centre of the frame under the cursor. A neighbour rock sits beside it.
  assert.equal(picker.pick(VP.width / 2, VP.height / 2), null,
    'the cursor over your own hull must not pick it');
  const rockHit = picker.pick(VP.width / 2 + 110, VP.height / 2);
  assert.ok(rockHit && rockHit.entity.id === rock.id, 'another body under the cursor still picks');
});

test('exact cursor ray picks the body entity under it', () => {
  const rock = { id: 42, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const entities = new Map([[rock.id, rock]]);
  const { root } = bodyRoot(0, 0);
  const meshes = new Map([[rock.id, root]]);
  const { picker } = makePicker(entities, meshes);

  const hit = picker.pick(VP.width / 2, VP.height / 2);
  assert.ok(hit, 'expected a pick at screen center over the rock');
  assert.equal(hit.entity.id, rock.id);
  assert.equal(hit.approx, false, 'a real surface hit is not the forgiveness path');
});

test('overlapping surfaces resolve to the nearest hit, not the nearest entity center', () => {
  const near = { id: 1, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const far = { id: 2, type: 'station', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const entities = new Map([[near.id, near], [far.id, far]]);
  const nearRoot = new THREE.Group();
  const nearMesh = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial());
  nearMesh.position.set(0, 40, 0);
  nearRoot.add(nearMesh);
  const farRoot = new THREE.Group();
  const farMesh = new THREE.Mesh(new THREE.BoxGeometry(30, 10, 30), new THREE.MeshBasicMaterial());
  farMesh.position.set(0, 0, 0);
  farRoot.add(farMesh);
  nearRoot.updateMatrixWorld(true);
  farRoot.updateMatrixWorld(true);
  const meshes = new Map([[near.id, nearRoot], [far.id, farRoot]]);
  const { picker } = makePicker(entities, meshes);

  const hit = picker.pick(VP.width / 2, VP.height / 2);
  assert.ok(hit);
  assert.equal(hit.entity.id, near.id, 'the surface the ray strikes first wins');
});

test('hidden, pending, body-less and transient subjects are never picked', () => {
  const hidden = { id: 1, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const pending = { id: 2, type: 'asteroid', alive: true, pending: true, pos: { x: 0, z: 0 }, data: {} };
  const entities = new Map([[hidden.id, hidden], [pending.id, pending]]);
  const hiddenRoot = bodyRoot(0, 0).root;
  hiddenRoot.visible = false;
  const pendingRoot = bodyRoot(0, 0).root;
  const emptyRoot = new THREE.Group();
  const meshes = new Map([
    [hidden.id, hiddenRoot],
    [pending.id, pendingRoot],
    [3, emptyRoot],
  ]);
  const { picker } = makePicker(entities, meshes);
  assert.equal(picker.pick(VP.width / 2, VP.height / 2), null);
  assert.equal(isSelectableWorldObject({ id: 9, type: 'projectile', alive: true, data: {} }), false);
  assert.equal(isSelectableWorldObject({ id: 9, type: 'vfx', alive: true, data: {} }), false);
});

test('a pooled isMesh=false proxy leaf picks its owning entity', () => {
  const ship = { id: 7, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const entities = new Map([[ship.id, ship]]);
  const root = new THREE.Group();
  const proxy = new THREE.Object3D();
  proxy.geometry = new THREE.BoxGeometry(10, 10, 10);
  proxy.material = new THREE.MeshBasicMaterial();
  proxy.userData.spacefaceInstanceProxy = true;
  proxy.userData.spacefaceRenderPackagePooled = true;
  proxy.visible = false;
  proxy.userData.poolLeafVisible = true;
  root.add(proxy);
  root.updateMatrixWorld(true);
  const meshes = new Map([[ship.id, root]]);
  const { picker } = makePicker(entities, meshes);

  const hit = picker.pick(VP.width / 2, VP.height / 2);
  assert.ok(hit, 'proxy leaf must pick');
  assert.equal(hit.entity.id, ship.id);
});

test('an adopted invisible instanced leaf is still a presented body', () => {
  const rock = { id: 5, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const entities = new Map([[rock.id, rock]]);
  const root = new THREE.Group();
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial());
  leaf.visible = false;
  leaf.userData.asteroidInstanceAdopted = true;
  root.add(leaf);
  root.updateMatrixWorld(true);
  const meshes = new Map([[rock.id, root]]);
  const { picker } = makePicker(entities, meshes);

  const hit = picker.pick(VP.width / 2, VP.height / 2);
  assert.ok(hit);
  assert.equal(hit.entity.id, rock.id);
});

test('nav lights, plumes and VFX leaves are not body geometry', () => {
  const ship = { id: 8, type: 'ship', alive: true, pos: { x: 30, z: 0 }, data: {} };
  const entities = new Map([[ship.id, ship]]);
  const root = new THREE.Group();
  const plume = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 8), new THREE.MeshBasicMaterial());
  plume.name = 'engine_plume';
  root.add(plume);
  const nav = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 8), new THREE.MeshBasicMaterial());
  nav.userData.navLight = true;
  root.add(nav);
  root.position.set(30, 0, 0);
  root.updateMatrixWorld(true);
  assert.equal(collectPresentedBodyLeaves(root).length, 0, 'no body leaves means no pick');
});

test('live effect tags veto a body without touching unrelated payloads or retaining old flags', () => {
  const { root, mesh } = bodyRoot(0, 0);
  const tags = { noHighlight: false };
  const data = mesh.userData = Object.create(tags);
  Object.defineProperty(data, 'payload', {
    enumerable: true, get() { assert.fail('irrelevant presentation metadata read'); },
  });
  const leaves = [];
  const count = () => collectPresentedBodyLeaves(root, leaves).length;
  assert.equal(count(), 1);
  tags.noHighlight = true;
  assert.equal(count(), 0);
  data.noHighlight = false;
  assert.equal(count(), 1, 'a local false overrides the inherited tag');
  for (const key of ['plume', 'engineGlow', 'spacefaceArcadeStructuralFx', 'tetherBeam']) {
    data[key] = {};
    assert.equal(count(), 0, key);
    data[key] = null;
    assert.equal(count(), 1, key);
  }
  delete data.noHighlight;
  assert.equal(count(), 0, 'inheritance resumes immediately');
});

test('a cursor ray behind the camera never picks', () => {
  const rock = { id: 1, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const entities = new Map([[rock.id, rock]]);
  const { root } = bodyRoot(0, 0);
  const meshes = new Map([[rock.id, root]]);
  const camera = makeCamera();
  camera.position.set(0, -100, 0.0001);
  camera.up.set(0, 0, 1);
  camera.lookAt(0, -200, 0);
  camera.updateMatrixWorld(true);
  const picker = createWorldObjectPicker({
    state: { entities, entityList: [rock] },
    getCamera: () => camera,
    getMeshes: () => meshes,
    getViewport: () => VP,
  });
  assert.equal(picker.pick(VP.width / 2, VP.height / 2), null);
});

test('tiny bodies get bounded forgiveness but never off-cursor lock', () => {
  const mote = { id: 3, type: 'mine', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const entities = new Map([[mote.id, mote]]);
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshBasicMaterial());
  root.add(mesh);
  root.updateMatrixWorld(true);
  const meshes = new Map([[mote.id, root]]);
  const { picker } = makePicker(entities, meshes);

  const near = picker.pick(VP.width / 2 + 3, VP.height / 2);
  assert.ok(near, 'a few px off a tiny body still finds it');
  assert.equal(near.entity.id, mote.id);
  const far = picker.pick(VP.width / 2 + 60, VP.height / 2);
  assert.equal(far, null, 'forgiveness is bounded — no off-cursor lock');

  const surfaces = createWorldObjectPicker({
    state: { entities }, getMeshes: () => meshes, getCamera: makeCamera, getViewport: () => VP,
    surfaceOnly: true,
  });
  const projected = new WeakMap([[root, collectPresentedBodyLeaves(root)]]);
  assert.equal(surfaces.pick(VP.width / 2, VP.height / 2, projected)?.entity.id, mote.id);
  assert.equal(surfaces.pick(VP.width / 2 + 3, VP.height / 2, projected), null,
    'the Line owns its own edge forgiveness after a surface miss');
});

test('the same screen point re-picks when the subject moves', () => {
  const rock = { id: 4, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const entities = new Map([[rock.id, rock]]);
  const { root } = bodyRoot(0, 0);
  const meshes = new Map([[rock.id, root]]);
  const { picker } = makePicker(entities, meshes);

  assert.ok(picker.pick(VP.width / 2, VP.height / 2));
  root.position.set(200, 0, 0);
  root.updateMatrixWorld(true);
  assert.equal(picker.pick(VP.width / 2, VP.height / 2), null, 'stale leaves must not ghost-pick');
});

test('a pending authored body picks while its real body is on screen; marker and empty roots never do', () => {
  const scene = new THREE.Scene();
  const pendingShip = {
    id: 11, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {},
    presentationAdmission: 'pending',
  };
  const pendingMarker = {
    id: 21, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {},
    presentationAdmission: 'pending',
  };
  const pendingHidden = {
    id: 22, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {},
    presentationAdmission: 'pending',
  };
  const entities = new Map([[pendingShip.id, pendingShip], [pendingMarker.id, pendingMarker],
    [pendingHidden.id, pendingHidden]]);
  const state = { entities, entityList: [...entities.values()], render: { scene } };
  const markerRoot = new THREE.Group();
  const marker = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial());
  marker.userData.authoredResolvingMarker = true;
  markerRoot.add(marker);
  markerRoot.updateMatrixWorld(true);
  const hiddenRoot = bodyRoot(0, 0).root;
  hiddenRoot.visible = false;
  // The live pending hull: a resident stand-in body — flagged leaves under an
  // AuthoredResolvingStandIn group — is presented geometry, not the abstract marker.
  const shipRoot = new THREE.Group();
  const standIn = new THREE.Group();
  standIn.name = 'AuthoredResolvingStandIn';
  const standInLeaf = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial());
  standInLeaf.name = 'StandIn_LOD0_Armor';
  standInLeaf.userData.authoredResolvingMarker = true;
  standIn.add(standInLeaf);
  shipRoot.add(standIn);
  shipRoot.updateMatrixWorld(true);
  const meshes = new Map([
    [pendingShip.id, shipRoot],
    [pendingMarker.id, markerRoot],
    [pendingHidden.id, hiddenRoot],
    [23, new THREE.Group()],
  ]);
  for (const root of meshes.values()) scene.add(root);
  scene.updateMatrixWorld(true);
  const picker = createWorldObjectPicker({
    state, getCamera: () => makeCamera(), getMeshes: () => meshes, getViewport: () => VP,
  });
  const hit = picker.pick(VP.width / 2, VP.height / 2);
  assert.equal(hit && hit.entity.id, pendingShip.id,
    'a visible pending hull is the object on screen — it inspects and selects');
  assert.equal(presentationAllowsTargetLock(pendingShip, state), false,
    'the shared combat gate still denies the pending ship — inspection does not grant lockability');
  assert.equal(pendingShip.presentationAdmission, 'pending',
    'inspection never mutates the readiness receipt');
  meshes.delete(pendingShip.id);
  assert.equal(picker.pick(VP.width / 2, VP.height / 2), null,
    'resolving markers, body-less and hidden pending roots still never pick');
});

test('a detached root is never picked even when a scene exists', () => {
  const scene = new THREE.Scene();
  const rock = { id: 13, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const entities = new Map([[rock.id, rock]]);
  const state = { entities, entityList: [rock], render: { scene } };
  const { root } = bodyRoot(0, 0);
  const meshes = new Map([[rock.id, root]]);
  const picker = createWorldObjectPicker({
    state, getCamera: () => makeCamera(), getMeshes: () => meshes, getViewport: () => VP,
  });
  assert.equal(picker.pick(VP.width / 2, VP.height / 2), null,
    'a root whose chain never reaches the scene is not presented');
  scene.add(root);
  scene.updateMatrixWorld(true);
  assert.ok(picker.pick(VP.width / 2, VP.height / 2), 'attaching the same root makes it pickable');
});

test('meaningful fx pick; a named transient particle does not', () => {
  assert.equal(isSelectableWorldObject({ id: 1, type: 'fx', alive: true, data: { name: 'sparkle_plume' } }), false);
  assert.equal(isSelectableWorldObject({ id: 1, type: 'fx', alive: true, data: {} }), false);
  assert.equal(isSelectableWorldObject({ id: 1, type: 'fx', alive: true, data: { placeId: 'ceres_dock' } }), true);
  assert.equal(isSelectableWorldObject({ id: 1, type: 'fx', alive: true, data: { landmarkGlb: 'landmark' } }), true);
  assert.equal(isSelectableWorldObject({ id: 1, type: 'fx', alive: true, data: { claimSpecId: 'claim_a' } }), true);
  assert.equal(isSelectableWorldObject({ id: 1, type: 'fx', alive: true, data: { worldSiteTargetable: true } }), true);
});

test('LOD visibility flips re-present immediately; swapped same-count children are re-read', () => {
  const rock = { id: 14, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const entities = new Map([[rock.id, rock]]);
  const root = new THREE.Group();
  const lodNear = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial());
  lodNear.position.set(0, 5, 0);
  const lodFar = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial());
  lodFar.position.set(0, -5, 0);
  lodFar.visible = false;
  root.add(lodNear);
  root.add(lodFar);
  root.updateMatrixWorld(true);
  const meshes = new Map([[rock.id, root]]);
  const { picker } = makePicker(entities, meshes);

  let hit = picker.pick(VP.width / 2, VP.height / 2);
  assert.equal(hit && hit.leaf, lodNear, 'the live LOD leaf wins');

  lodNear.visible = false;
  lodFar.visible = true;
  root.updateMatrixWorld(true);
  hit = picker.pick(VP.width / 2, VP.height / 2);
  assert.equal(hit && hit.leaf, lodFar, 'the hidden LOD stops ghosting on the very next pick');

  root.remove(lodFar);
  const lodSwap = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial());
  lodSwap.position.set(0, -5, 0);
  root.add(lodSwap);
  root.updateMatrixWorld(true);
  hit = picker.pick(VP.width / 2, VP.height / 2);
  assert.equal(hit && hit.leaf, lodSwap, 'a same-count child swap is not served from a stale leaf');
});

test('depth-only and zero-opacity leaves are not bodies; translucent ones are', () => {
  const rock = { id: 15, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const entities = new Map([[rock.id, rock]]);
  const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
  const rootA = new THREE.Group();
  rootA.add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), depthOnly));
  rootA.updateMatrixWorld(true);
  const meshes = new Map([[rock.id, rootA]]);
  const { picker } = makePicker(entities, meshes);
  assert.equal(picker.pick(VP.width / 2, VP.height / 2), null, 'a colorWrite:false leaf draws nothing');

  const faded = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 });
  rootA.children[0].material = faded;
  assert.equal(picker.pick(VP.width / 2, VP.height / 2), null, 'a fully transparent leaf draws nothing');

  const glass = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4 });
  rootA.children[0].material = glass;
  assert.ok(picker.pick(VP.width / 2, VP.height / 2), 'a genuinely translucent body still picks');
});

test('orthographic cameras get the same tiny-body forgiveness bound', () => {
  const mote = { id: 16, type: 'mine', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const entities = new Map([[mote.id, mote]]);
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshBasicMaterial()));
  root.updateMatrixWorld(true);
  const meshes = new Map([[mote.id, root]]);
  const camera = new THREE.OrthographicCamera(-500, 500, 400, -400, 0.1, 4000);
  camera.position.set(0, 100, 0.0001);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  const picker = createWorldObjectPicker({
    state: { entities, entityList: [mote] },
    getCamera: () => camera,
    getMeshes: () => meshes,
    getViewport: () => VP,
  });
  const near = picker.pick(VP.width / 2 + 3, VP.height / 2);
  assert.ok(near && near.entity.id === mote.id, 'a few px off a tiny body still finds it under ortho');
  assert.equal(picker.pick(VP.width / 2 + 60, VP.height / 2), null,
    'the forgiveness bound does not grow under ortho');
});

test('a presented static batch owns the pick; its suppressed proxies never double-pick', () => {
  const ship = { id: 17, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const entities = new Map([[ship.id, ship]]);
  const root = new THREE.Group();
  const lodA = new THREE.Group();
  const batch = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial());
  batch.userData.spacefaceStaticBatch = true;
  lodA.add(batch);
  const lodB = new THREE.Group();
  const proxy = new THREE.Object3D();
  proxy.geometry = new THREE.BoxGeometry(10, 10, 10);
  proxy.material = new THREE.MeshBasicMaterial();
  proxy.userData.spacefaceStaticBatchProxy = true;
  proxy.visible = false;
  proxy.userData.poolLeafVisible = true;
  lodB.add(proxy);
  root.add(lodA);
  root.add(lodB);
  root.updateMatrixWorld(true);
  const meshes = new Map([[ship.id, root]]);
  const { picker } = makePicker(entities, meshes);

  assert.equal(collectPresentedBodyLeaves(root).length, 1,
    'the drawn batch suppresses its proxy — a hover pass must not paint twice');
  const hit = picker.pick(VP.width / 2, VP.height / 2);
  assert.ok(hit && hit.entity.id === ship.id);

  lodA.visible = false;
  proxy.visible = true;
  root.updateMatrixWorld(true);
  const leaves = collectPresentedBodyLeaves(root);
  assert.equal(leaves.length, 1);
  assert.equal(leaves[0], proxy, 'a hidden batch releases the live LOD proxy to the pick');
});

test('a field-only rock is inspectable through presentation resolution', () => {
  const entities = new Map();
  const state = { entities, entityList: [], nextEntityId: 500 };
  const rec = insertAsteroidFieldRock(state, { pos: { x: 0, z: 0 }, radius: 8 });
  assert.equal(rec.liveEntityId, null, 'a shelved field rock has no entity row');
  const resolved = resolveWorldPresentationEntity(state, rec.id);
  assert.ok(resolved);
  assert.equal(resolved.type, 'asteroid');
  assert.equal(isSelectableWorldObject(resolved), true);

  const { root } = bodyRoot(0, 0);
  const meshes = new Map([[rec.id, root]]);
  const picker = createWorldObjectPicker({
    state,
    getCamera: () => makeCamera(),
    getMeshes: () => meshes,
    getViewport: () => VP,
  });
  const hit = picker.pick(VP.width / 2, VP.height / 2);
  assert.ok(hit);
  assert.equal(hit.entity.id, rec.id);
});

// Exact-pass pruning: a candidate whose bounding sphere's nearest ray contact already loses to
// the running best cannot win or tie, so its triangles must never run. Counted through the real
// Mesh.raycast path the picker drives.
function overlappedPair() {
  const near = { id: 1, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const far = { id: 2, type: 'station', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const entities = new Map([[near.id, near], [far.id, far]]);
  const nearRoot = new THREE.Group();
  const nearMesh = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial());
  nearMesh.position.set(0, 40, 0);
  nearRoot.add(nearMesh);
  const farRoot = new THREE.Group();
  const farMesh = new THREE.Mesh(new THREE.BoxGeometry(30, 10, 30), new THREE.MeshBasicMaterial());
  farMesh.position.set(0, 0, 0);
  farRoot.add(farMesh);
  nearRoot.updateMatrixWorld(true);
  farRoot.updateMatrixWorld(true);
  return { entities, near, far, nearMesh, farMesh, nearRoot, farRoot };
}

test('a nearer surface win skips raycasts a farther candidate cannot win', () => {
  const { entities, near, far, nearMesh, farMesh, nearRoot, farRoot } = overlappedPair();
  // Near leaf iterates first, wins, and prunes the far leaf's triangle pass.
  const meshes = new Map([[near.id, nearRoot], [far.id, farRoot]]);
  const { picker } = makePicker(entities, meshes);

  const realRaycast = THREE.Mesh.prototype.raycast;
  let nearCalls = 0;
  let farCalls = 0;
  THREE.Mesh.prototype.raycast = function (...args) {
    if (this.geometry === farMesh.geometry) farCalls += 1;
    if (this.geometry === nearMesh.geometry) nearCalls += 1;
    return realRaycast.apply(this, args);
  };
  try {
    const hit = picker.pick(VP.width / 2, VP.height / 2);
    assert.ok(hit);
    assert.equal(hit.entity.id, near.id, 'the surface the ray strikes first wins');
    assert.equal(nearCalls, 1, 'the winning candidate still ran its real geometry raycast');
    assert.equal(farCalls, 0, 'the far bounding sphere already loses — no triangle work');
  } finally {
    THREE.Mesh.prototype.raycast = realRaycast;
  }
});

test('reverse candidate order still selects the nearer surface', () => {
  const { entities, near, far, farMesh, nearRoot, farRoot } = overlappedPair();
  // Far leaf iterates first and must actually raycast — nothing is best yet — then loses.
  const meshes = new Map([[far.id, farRoot], [near.id, nearRoot]]);
  const { picker } = makePicker(entities, meshes);

  const realRaycast = THREE.Mesh.prototype.raycast;
  let farCalls = 0;
  THREE.Mesh.prototype.raycast = function (...args) {
    if (this.geometry === farMesh.geometry) farCalls += 1;
    return realRaycast.apply(this, args);
  };
  try {
    const hit = picker.pick(VP.width / 2, VP.height / 2);
    assert.ok(hit);
    assert.equal(hit.entity.id, near.id, 'iteration order must not decide the winner');
    assert.equal(farCalls, 1, 'the first-seen candidate still raycasts before a best exists');
  } finally {
    THREE.Mesh.prototype.raycast = realRaycast;
  }
});

test('equal-distance candidates still raycast and resolve by stable key', () => {
  const loser = { id: 3, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, stableKey: 'zz', data: {} };
  const winner = { id: 4, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, stableKey: 'aa', data: {} };
  const entities = new Map([[loser.id, loser], [winner.id, winner]]);
  const loserRoot = new THREE.Group();
  const loserMesh = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial());
  loserRoot.add(loserMesh);
  const winnerRoot = new THREE.Group();
  const winnerMesh = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial());
  winnerRoot.add(winnerMesh);
  loserRoot.updateMatrixWorld(true);
  winnerRoot.updateMatrixWorld(true);
  // The higher stable key iterates first and wins provisionally; the tie band must still run
  // the second candidate's triangles so the lower key can claim the pick.
  const meshes = new Map([[loser.id, loserRoot], [winner.id, winnerRoot]]);
  const { picker } = makePicker(entities, meshes);

  const realRaycast = THREE.Mesh.prototype.raycast;
  let loserCalls = 0;
  let winnerCalls = 0;
  THREE.Mesh.prototype.raycast = function (...args) {
    if (this.geometry === loserMesh.geometry) loserCalls += 1;
    if (this.geometry === winnerMesh.geometry) winnerCalls += 1;
    return realRaycast.apply(this, args);
  };
  try {
    const hit = picker.pick(VP.width / 2, VP.height / 2);
    assert.ok(hit);
    assert.equal(hit.entity.id, winner.id, 'equal hits resolve to the lower stable key');
    assert.equal(loserCalls, 1);
    assert.equal(winnerCalls, 1, 'a true tie is evaluated, never pruned');
  } finally {
    THREE.Mesh.prototype.raycast = realRaycast;
  }
});

test('nearby ray and edge forgiveness use one current, batch-aware surface list', () => {
  const { root, mesh: proxy } = bodyRoot(0, 0);
  proxy.userData.spacefaceStaticBatchProxy = true;
  const batch = proxy.clone();
  batch.userData = { spacefaceStaticBatch: true };
  const exhaust = proxy.clone();
  exhaust.userData = { plumeVolume: true };
  root.add(batch, exhaust);
  const entity = { id: 1, type: 'ship', alive: true, radius: 10 };
  const { picker } = makePicker(new Map([[1, entity]]), new Map([[1, root]]));
  const surfaces = [];
  const projected = new WeakMap([[root, surfaces]]);
  // Count the actual visits, including a second walk via a different tree API.
  let visits = 0;
  Object.defineProperty(root.children, 0, { get() { visits++; return proxy; } });
  const sample = () => {
    root.updateMatrixWorld(true);
    visits = 0;
    collectPresentedBodyLeaves(root, surfaces);
    const hit = picker.pick(500, 400, projected)?.leaf;
    assert.equal(visits, 1, 'one surface walk per submitted sample');
    return hit;
  };
  assert.equal(sample(), batch, 'a later static draw supersedes an earlier proxy');
  assert.deepEqual(surfaces, [batch]);
  batch.visible = false;
  assert.equal(sample(), proxy, 'a hidden batch hands its surface back to the proxy');
  proxy.position.x = 40;
  assert.equal(sample(), undefined, 'a moving proxy no longer under the mouse misses the ray');
  assert.deepEqual(surfaces, [proxy], 'off-ray surface still available for edge distance');
});

test('late combined draws skip proxy material work without losing individual surfaces on fallback', () => {
  const { root, mesh: first } = bodyRoot(0, 0);
  const left = first.clone(), middle = first.clone(), right = first.clone(), last = first.clone();
  const branch = new THREE.Group();
  const draw = first.clone();
  draw.userData.spacefaceStaticBatch = true;
  branch.add(draw);
  root.add(left, middle, right, last, branch);
  let reads = 0;
  for (const proxy of [left, right]) {
    proxy.isMesh = false;
    proxy.userData.spacefaceStaticBatchProxy = true;
    const material = proxy.material.clone();
    Object.defineProperty(proxy, 'material', { get() { reads++; return material; } });
  }
  const surfaces = [];
  const ids = () => collectPresentedBodyLeaves(root, surfaces).map(o => o.id);
  assert.deepEqual(ids(), [first.id, middle.id, last.id, draw.id]);
  assert.equal(reads, 0, 'a later combined draw makes both material tests unnecessary');
  branch.visible = false;
  assert.deepEqual(ids(), [first.id, left.id, middle.id, right.id, last.id]);
  assert.equal(reads, 2, 'a hidden draw restores each individual panel in traversal order');
  left.material.visible = false;
  right.userData.plumeVolume = true;
  assert.deepEqual(ids(), [first.id, middle.id, last.id], 'live material and effect tags still win');
  branch.visible = true;
  assert.deepEqual(ids(), [first.id, middle.id, last.id, draw.id]);
});

test('inactive LOD branches are skipped while their visible pooled siblings remain pickable', () => {
  const { root, mesh: proxy } = bodyRoot(0, 0);
  proxy.visible = false;
  proxy.userData = { spacefaceStaticBatchProxy: true, poolLeafVisible: true };
  const lod = new THREE.Group();
  const batch = new THREE.Mesh(proxy.geometry, proxy.material);
  batch.userData.spacefaceStaticBatch = true;
  lod.add(batch);
  root.add(lod);
  let reads = 0;
  Object.defineProperty(lod.children, 0, { get() { reads++; return batch; } });
  const surfaces = [];
  const ids = () => collectPresentedBodyLeaves(root, surfaces).map(leaf => leaf.id);
  lod.visible = false;
  assert.deepEqual(ids(), [proxy.id]);
  assert.equal(reads, 0, 'hidden subtree untouched');
  lod.visible = true;
  assert.deepEqual(ids(), [batch.id], 'the active draw supersedes its proxy in this sample');
  assert.equal(reads, 1);
  lod.visible = false;
  proxy.userData.poolLeafVisible = false;
  assert.deepEqual(ids(), [], 'retired pool slot cannot own a pick');
  assert.equal(reads, 1);
});
