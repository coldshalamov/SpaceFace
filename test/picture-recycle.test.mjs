import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { render } from '../src/render/renderer.js';
import { createAsteroidInstancePool, disposeAsteroidInstancePool, registerAsteroidBaseLeaf,
  releaseAsteroidInstancesForEntity, resolveAsteroidInstanceEntityId } from '../src/render/instanceLayer/instanceLayer.js';
import { markPlowRim } from '../src/render/forceLanguage/plowRim.js';
import { hullHitFlashBook, syncHullHitFlash, warmHullHitFlash } from '../src/render/hullHitFlash.js';
import { StatusMatterVfx } from '../src/render/vfx/statusMatterVfx.js';

function rocks() {
  const scene = new THREE.Scene();
  const material = new THREE.MeshStandardMaterial();
  const geometry = new THREE.IcosahedronGeometry(1);
  const pool = createAsteroidInstancePool(scene, { onMeshCreated(mesh) {
    if (mesh.instanceMatrix.count > 64) mesh.userData.pipelinesPending = true;
  } });
  const state = { tick: 60, simTime: 1, entities: new Map(), render: { meshes: new Map() } };
  const owner = { state, cam: {}, _asteroidInstancePool: pool, _asteroidInstanceSyncOptions: {},
    _entityFrame: { asteroids: [] }, _presentationWorld: { consumeAsteroidDirty: () => false },
    _syncWorldPresentationTableMeshes() {} };
  function add(id, generation = 1) {
    const rock = { type: 'asteroid', id, alive: true, occupantGeneration: generation,
      radius: 2, pos: { x: id, z: 0 } };
    const root = new THREE.Group();
    root.position.x = rock.pos.x;
    const leaf = new THREE.Mesh(geometry, material);
    leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
    root.userData.asteroidInstanceBody = leaf;
    root.userData.presentationOccupantGeneration = generation;
    state.entities.set(id, rock);
    state.render.meshes.set(id, root);
    scene.add(root);
    root.add(leaf);
    assert.ok(registerAsteroidBaseLeaf(pool, rock, root));
    return { rock, root, leaf };
  }
  return { scene, material, pool, state, add, sync: () => render._syncAsteroidInstanceSubmission.call(owner) };
}

test('a hit and cryo lock follow exactly the adopted rock, with no private material or inherited status', () => {
  const { add, scene, state, sync, pool, material } = rocks();
  const { rock, root, leaf } = add(1);
  add(2);
  sync();
  assert.equal(leaf.visible, false);
  assert.equal(warmHullHitFlash(root), 0);
  hullHitFlashBook.noteHit(1, 1, 1, 1);
  assert.ok(syncHullHitFlash(1, root, 1) > 0);
  sync();
  const mesh = pool.variants[0].mesh;
  assert.equal(mesh.material, material);
  assert.ok(mesh.instanceColor.getY(0) < 0);
  assert.equal(mesh.instanceColor.getY(1), 1);
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /totalEmissiveRadiance.*vRockFlash/);
  const fx = new StatusMatterVfx(scene);
  state.combat = { entities: { 1: { statuses: { status_cryo_lock: { expiresTick: 90 } } } } };
  assert.ok(fx.touchStatus({ entityId: 1, statusId: 'status_cryo_lock' }, state));
  fx.update(state);
  sync();
  assert.ok(mesh.instanceColor.getZ(0) < 0, 'frost reaches the drawn rock');
  assert.equal(mesh.instanceColor.getZ(1), 1);
  assert.equal(fx.slots[0].detail, null, 'no clone of the hidden source leaf');
  markPlowRim(root);
  root.userData.presentationOccupantGeneration = ++rock.occupantGeneration;
  assert.ok(registerAsteroidBaseLeaf(pool, rock, root));
  assert.equal(syncHullHitFlash(1, root, 1.01), 0);
  fx.update(state);
  assert.equal(fx.stats.powered, 0);
  sync();
  assert.equal(mesh.count, 2);
  assert.deepEqual(Array.from(mesh.instanceColor.array.slice(0, 6)), [1, 1, 1, 1, 1, 1]);
  fx.dispose();
  disposeAsteroidInstancePool(pool);
});

test('a growing pool moves the surviving id, transform and rim to the same bridge slot', () => {
  const { add, pool, sync } = rocks();
  const old = add(1);
  markPlowRim(old.root);
  for (let id = 2; id <= 64; id++) add(id);
  sync();
  const bridge = pool.variants[0].mesh;
  assert.ok(bridge.instanceColor.getX(0) > 1);
  add(65);
  assert.ok(releaseAsteroidInstancesForEntity(pool, 1, old.root));
  assert.equal(resolveAsteroidInstanceEntityId(pool, bridge, 0), 64);
  assert.equal(bridge.instanceMatrix.array[12], 64);
  assert.equal(bridge.instanceColor.getX(0), 1);
  disposeAsteroidInstancePool(pool);
});

test('switching pilot life restores the original authored paint immediately', () => {
  const root = new THREE.Group();
  const original = new THREE.MeshStandardMaterial({ color: 0x135acd });
  const hull = new THREE.Mesh(new THREE.BoxGeometry(), original);
  root.add(hull);
  root.userData.presentationOccupantGeneration = 5;
  hullHitFlashBook.noteHit(12, 1, 1, 5);
  assert.ok(syncHullHitFlash(12, root, 1) > 0);
  assert.notEqual(hull.material, original);
  root.userData.presentationOccupantGeneration = 6;
  assert.equal(syncHullHitFlash(12, root, 1.005), 0);
  assert.equal(hull.material, original);
});
