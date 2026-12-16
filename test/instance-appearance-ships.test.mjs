import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { vfx } from '../src/render/vfx.js';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';
import { warmHullHitFlash, syncHullHitFlash, hullHitFlashBook, HULL_COOLING_S }
  from '../src/render/hullHitFlash.js';

function hull(base) {
  const root = new THREE.Group(), geo = new THREE.BoxGeometry();
  root.userData.presentationOccupantGeneration = 2;
  root.add(new THREE.Mesh(geo, base), new THREE.Mesh(geo, base));
  return root;
}

test('late admission in a lost context cannot retire the new surface material', async t => {
  const scene = new THREE.Scene(), carriers = [];
  let complete;
  const crowd = createCrowdDraw(scene, { onMeshCreated(mesh) {
    carriers.push(mesh);
    if (carriers.length === 1) return new Promise(resolve => { complete = resolve; });
  } });
  t.after(() => crowd.dispose());
  const a = hull(new THREE.MeshStandardMaterial({ color: 0xff3300 }));
  const b = hull(new THREE.MeshStandardMaterial({ color: 0x00aaff }));
  scene.add(a, b);
  crowd.bind(a, null, 10, 1, 'ship');
  assert.equal(crowd.sync([a]).instances, 0);
  crowd.contextLost();
  assert.equal(crowd.sync([a]).instances, 2);
  const [pending, restored] = carriers;
  assert.notEqual(restored.material, pending.material);
  let retired = 0;
  restored.material.addEventListener('dispose', () => retired++);
  complete();
  await Promise.resolve();
  crowd.bind(b, null, 11, 1, 'ship');
  assert.equal(crowd.sync([a, b]).instances, 4);
  assert.equal(carriers[2].material, restored.material);
  crowd.end();
  crowd.release(a, 10);
  crowd.release(b, 11);
  for (let i = 0; i < 128; i++) crowd.sync([]);
  assert.equal(retired, 1, 'the last retired range frees the shared material once');
  crowd.bind(b, null, 11, 1, 'ship');
  assert.equal(crowd.sync([b]).instances, 2);
  assert.notEqual(carriers[3].material, restored.material);
});

test('rigid copies share resource checks but still follow individual paint, LOD and socket edits', t => {
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
  t.after(() => crowd.dispose());
  const base = new THREE.MeshStandardMaterial({ color: 0x4488bb });
  const root = hull(base);
  const [plate, wing] = root.children;
  plate.matrixAutoUpdate = wing.matrixAutoUpdate = false;
  scene.add(root);
  crowd.bind(root, null, 20, 2, 'ship');
  assert.equal(crowd.sync([root]).instances, 2);
  let reads = 0, version = base.version;
  Object.defineProperty(base, 'version', {
    get() { reads++; return version; }, set(value) { version = value; },
  });
  assert.equal(crowd.sync([root]).instances, 2);
  assert.equal(reads, 1, 'one shared paint version check covers both rigid copies');
  wing.material = base.clone();
  wing.material.color.setHex(0xff0000);
  assert.equal(crowd.sync([root]).instances, 2);
  const repeated = scene.children.find(m => m.isInstancedMesh && m.visible);
  assert.equal(repeated.geometry.attributes.sfBodyPaint.getX(1), 1);
  wing.geometry = new THREE.BoxGeometry(2, 3, 4);
  assert.equal(crowd.sync([root]).instances, 2);
  assert.equal(repeated.count, 0);
  const batch = scene.children.find(m => m.isBatchedMesh && m.visible);
  const versions = [batch._matricesTexture.version, batch._finishTexture.version];
  crowd.sync([root]);
  assert.deepEqual([batch._matricesTexture.version, batch._finishTexture.version], versions);
  const joint = new THREE.Group();
  root.add(joint);
  joint.add(wing);
  assert.equal(wing.layers.mask, 1);
  assert.equal(crowd.sync([root]).instances, 2);
  joint.position.x = 7;
  crowd.sync([root]);
  const pose = new THREE.Matrix4();
  batch.getMatrixAt(1, pose);
  assert.equal(pose.elements[12], 7, 'a frozen child still moves with its socket');
  wing.material.map = new THREE.Texture();
  wing.material.needsUpdate = true;
  crowd.sync([root]);
  assert.equal(wing.layers.mask, 1, 'the new private finish leaves the old batch');
  assert.equal(batch.visible, false);
});

test('a warm shelf is per ship paint, including repeated plates, late fittings and tint changes', () => {
  const base = new THREE.MeshStandardMaterial({ color: 0x834105, emissive: 0x052544, emissiveIntensity: 2 });
  const first = hull(base), other = hull(base);
  let copies = 0;
  const clone = base.clone.bind(base);
  base.clone = () => { copies++; return clone(); };
  assert.equal(warmHullHitFlash(first), 2);
  assert.equal(copies, 1);
  first.add(new THREE.Mesh(first.children[0].geometry, base));
  base.color.setHex(0x157e3e);
  hullHitFlashBook.noteHit(7, 2, 1, 2);
  syncHullHitFlash(7, first, 2);
  assert.equal(copies, 1);
  const lit = first.children[0].material;
  assert.notEqual(lit, base);
  assert.ok(first.children.every(part => part.material === lit));
  assert.ok(lit.color.equals(base.color));
  assert.ok(other.children.every(part => part.material === base));
  syncHullHitFlash(7, first, 3);
  assert.ok(first.children.every(part => part.material === base));
});

test('the dying trail heats its real wreck, then sheds the glow without losing the salvage body', () => {
  const base = new THREE.MeshStandardMaterial();
  const root = hull(base);
  const wreck = { id: 50, type: 'wreck', alive: true, occupantGeneration: 2, pos: { x: 1, z: 0 } };
  const system = Object.create(vfx);
  system._scene = new THREE.Scene();
  const state = system.state = { simTime: 1, entities: new Map([[50, wreck]]),
    render: { meshes: new Map([[50, root]]) } };
  const trail = { wreckId: 50, killedAt: 1, ruptureAt: 2, windowS: 1, tier: 'medium' };
  system._onDyingHullBegin(trail);
  state.simTime = 1.75;
  system._updateDyingHulls(0);
  syncHullHitFlash(50, root, state.simTime);
  const hot = root.children[0].material.emissive.r;
  assert.ok(hot > 0);
  assert.equal(base.emissive.r, 0);
  system._onDyingHullRuptured(trail);
  syncHullHitFlash(50, root, 2 + HULL_COOLING_S / 3);
  assert.ok(root.children[0].material.emissive.r < hot);
  syncHullHitFlash(50, root, 2 + HULL_COOLING_S);
  assert.ok(root.children.every(part => part.visible && part.material === base));
  system._onDyingHullBegin(trail);
  system._updateDyingHulls(0);
  syncHullHitFlash(50, root, state.simTime);
  root.userData.presentationOccupantGeneration = ++wreck.occupantGeneration;
  system._updateDyingHulls(0);
  assert.equal(system._dyingHulls.length, 0);
  warmHullHitFlash(root);
  assert.ok(root.children.every(part => part.material === base), 'reuse reclaims an active paint');
});
