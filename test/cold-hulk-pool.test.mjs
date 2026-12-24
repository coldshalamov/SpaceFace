// Every wreck of a hull rides the same draws, from the moment it breaks: its paint and its heat are its own row.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createReadyPackagedBodyCache } from '../src/render/readyPackagedBodies.js';
import { deadenPackagedHulkSteps, updateHulkEmber, HULK_EMBER_SECONDS } from '../src/render/visualFactory.js';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';

const liveHull = new THREE.MeshStandardMaterial({ name: 'Material_Hull', color: 0x8899aa, roughness: 0.4 });
// Its own plate texture keeps it from sharing the hull's draw.
const liveArmor = new THREE.MeshStandardMaterial({ name: 'Material_Armor', color: 0x667788, roughness: 0.5, map: new THREE.Texture() });
const hullGeo = new THREE.BoxGeometry(2, 1, 1);
const armorGeo = new THREE.BoxGeometry(1, 1, 3);

function deadenPackagedHulk(group, options) {
  const steps = deadenPackagedHulkSteps(group, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

function deadHulk(killedAt = 0) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  body.add(new THREE.Mesh(hullGeo, liveHull), new THREE.Mesh(armorGeo, liveArmor));
  const mats = deadenPackagedHulk(body);
  root.userData.hulkEmber = { mats, killedAt };
  return root;
}
const leaves = (root) => { const out = []; root.traverse((o) => { if (o.geometry) out.push(o); }); return out; };

const swept = (hulks) => hulks.flatMap(leaves).filter((leaf) => leaf.layers.mask & 1).length;

test('three wrecks are two draws while they burn, on a haul and cold, and nothing about them is rebuilt', () => {
  const scene = new THREE.Scene();
  const hulks = [deadHulk(0), deadHulk(2), deadHulk(4)];
  const crowd = createCrowdDraw(scene);
  hulks.forEach((root, i) => {
    root.position.x = i * 10;
    scene.add(root);
    crowd.bind(root, null, i, 1, 'wreck', null);
  });
  const materials = hulks.flatMap(leaves).map((leaf) => leaf.material);
  const draw = () => { scene.updateMatrixWorld(true); const { drawCalls, instances } = crowd.sync(hulks); return { drawCalls, instances }; };
  const carriers = () => scene.children.filter((child) => child.isInstancedMesh || child.isBatchedMesh);
  const lights = () => {
    const [mesh] = carriers(), row = mesh.geometry.attributes.sfBodyLight;
    return hulks.map((_, i) => row.getX(i)).sort((a, b) => a - b);
  };

  for (const h of hulks) assert.equal(updateHulkEmber(h.userData.hulkEmber, 5), false, 'still hot');
  assert.deepEqual(draw(), { drawCalls: 2, instances: 6 }, 'one draw a surface, however many wrecks');
  assert.equal(swept(hulks), 0, 'and no wreck draws itself as well');
  const before = carriers();
  const [oldest, middle, newest] = lights();
  assert.ok(oldest < middle && middle < newest, 'each still cools on its own clock');
  crowd.end();

  assert.equal(updateHulkEmber(hulks[1].userData.hulkEmber, Infinity), true, 'jammed on the ball: out for good');
  assert.deepEqual(draw(), { drawCalls: 2, instances: 6 });
  assert.equal(lights()[0], 0, 'its own row went dark');
  assert.ok(lights()[1] > 0, 'the loose ones still burn');
  crowd.end();

  for (const h of hulks) assert.equal(updateHulkEmber(h.userData.hulkEmber, 4.1 + HULK_EMBER_SECONDS), true, 'spent');
  assert.deepEqual(draw(), { drawCalls: 2, instances: 6 });
  assert.deepEqual(lights(), [0, 0, 0], 'cold is dark');
  assert.deepEqual(carriers(), before, 'the same carriers from the break to the cold wreck');
  assert.deepEqual(hulks.flatMap(leaves).map((leaf) => leaf.material), materials, 'and the same paint on every leaf');
  crowd.end();

  crowd.release(hulks[1], 1);
  hulks[1].removeFromParent();
  assert.equal(crowd.sync([hulks[0], hulks[2]]).instances, 4, 'one wreck gone leaves the others sharing');
  crowd.end();
  crowd.dispose();
});

test('a wreck from the ready-body cache shares the draws of one deadened on the spot, and leaves the far copies behind', () => {
  const residency = { retain() { return true; }, releaseOwner() {} };
  const cache = createReadyPackagedBodyCache({ residency });
  const exemplar = deadHulk();
  for (const name of ['LOD1_Hull', 'COLLISION_HULL']) {
    const far = new THREE.Mesh(hullGeo, liveHull);
    far.name = name;
    far.visible = false;
    exemplar.children[0].add(far);
  }
  const record = { assetId: 'cold-hulk-fixture', residency: { key: 'fixture' },
    renderPackage: { released: false, evicted: false, onStale() { return () => {}; } } };
  assert.equal(cache.capture('hulk', exemplar.children[0], { record, fitRadius: 4, gpuAdmitted: true, admissionGeneration: cache.generation }), true);
  const ready = cache.acquire('hulk', { fitRadius: 4 });
  const root = new THREE.Group(); root.add(ready.root);
  assert.deepEqual(leaves(root).map((leaf) => leaf.material.name), ['Material_Hull', 'Material_Armor']);
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene), hulks = [root, deadHulk()];
  hulks.forEach((hulk, i) => { hulk.position.x = i * 10; scene.add(hulk); crowd.bind(hulk, null, i, 1, 'wreck', null); });
  scene.updateMatrixWorld(true);
  const { drawCalls, instances } = crowd.sync(hulks);
  assert.deepEqual({ drawCalls, instances }, { drawCalls: 2, instances: 4 });
  crowd.end();
  crowd.dispose();
  ready.release();
  cache.clear();
});

test('the cockpits of a pack of wrecks burn black and are one draw between them', () => {
  const glass = new THREE.MeshPhysicalMaterial({ name: 'Material_Glass_Canopy', color: 0x3388cc, transparent: true, opacity: 0.78 });
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
  const wrecks = [0, 1, 2].map((i) => {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(hullGeo, glass));
    root.position.x = i * 10;
    const mats = [...deadenPackagedHulkSteps(root)];
    assert.equal(mats.length, 0, 'one slice');
    scene.add(root);
    crowd.bind(root, null, i, 1, 'wreck', null);
    return root;
  });
  scene.updateMatrixWorld(true);
  const { drawCalls, instances } = crowd.sync(wrecks);
  assert.deepEqual({ drawCalls, instances }, { drawCalls: 1, instances: 3 });
  assert.equal(swept(wrecks), 0);
  assert.equal(glass.transparent, true, 'the flying ships keep their glass');
  crowd.end();
  crowd.dispose();
});
