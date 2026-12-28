import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import * as THREE from '../vendor/three.module.js';

// Match the browser's Three realm, including its local compose cache and
// ownership of frozen matrices. Restrict the redirect to this fixture.
const vendor = new URL('../vendor/three.module.js', import.meta.url).href;
const moduleUrl = new URL('../src/render/staticChildMatrices.js?mesh-runs', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'three' && context.parentURL === moduleUrl) return { url: vendor, shortCircuit: true };
    return next(specifier, context);
  },
});
let matrices;
try {
  matrices = await import('../src/render/staticChildMatrices.js?mesh-runs');
} finally {
  hook.deregister();
}

function compile(root) {
  const nodes = [], parents = [];
  function visit(node, parent) {
    const index = nodes.push(node) - 1;
    parents.push(parent);
    for (const child of node.children) visit(child, index);
  }
  visit(root, 0);
  root.sfBody = matrices.createBodyTable(nodes, parents);
  return root.sfBody;
}

function checkWorld(node) {
  const expected = new THREE.Matrix4().multiplyMatrices(node.parent.matrixWorld, node.matrix);
  assert.deepEqual(node.matrixWorld.elements, expected.elements, node.name || node.type);
}

test('manual station depth shell stays on its surface through freeze, articulation and rebase', () => {
  const root = new THREE.Group(), mount = new THREE.Group(), frame = new THREE.Group();
  const surface = new THREE.Mesh(), depth = new THREE.Mesh();
  root.add(mount);
  mount.userData.animated = true;
  mount.add(frame, depth);
  frame.add(surface);
  frame.position.set(12, 3, -4);
  frame.scale.set(3, 2, 1);
  surface.rotation.y = 0.42;
  surface.position.x = 7;
  frame.updateMatrix();
  surface.updateMatrix();
  // installStationOpaqueDepthPrepass hoists the shell to the moving mount.
  const local = new THREE.Matrix4().multiplyMatrices(frame.matrix, surface.matrix);
  depth.name = 'Station_OpaqueDepthPrepass';
  depth.matrixAutoUpdate = false;
  depth.matrix.copy(local);
  depth.matrixWorldNeedsUpdate = true;
  depth.userData.spacefaceDepthPrepass = true;
  function checkSurface() {
    assert.deepEqual(depth.matrix.elements, local.elements);
    assert.ok(surface.matrixWorld.elements.every((v, i) => Math.abs(v - depth.matrixWorld.elements[i]) < 1e-10));
  }
  Array.from(matrices.freezeStaticChildMatricesSteps(root));
  matrices.updatePresentedObjectMatrices([root], true);
  checkSurface();
  compile(root);
  mount.rotation.z = 0.63;
  matrices.updatePresentedObjectMatrices([root], false);
  checkSurface();
  matrices.freezeStaticChildMatrices(root);
  root.position.x = -430;
  matrices.updatePresentedObjectMatrices([root], false);
  checkSurface();
  const replacement = root.clone();
  matrices.freezeStaticChildMatrices(replacement);
  assert.deepEqual(replacement.getObjectByName(depth.name).matrix.elements, local.elements);
  frame.position.x += 5;
  matrices.freezeStaticChildMatrices(root);
  assert.equal(frame.matrix.elements[12], frame.position.x, 're-freeze picks up a newly authored pose');
});

test('sibling plates retain independent pose, LOD debt and local/world ownership through a rebase', () => {
  const scene = new THREE.Scene(), root = new THREE.Group(), mount = new THREE.Group();
  scene.add(root);
  root.add(mount);
  const [plate, tier, pivot, authored, external] = Array.from({ length: 5 }, () => new THREE.Mesh());
  mount.add(plate, tier, pivot, authored, external);
  mount.rotation.y = 0.63;
  mount.scale.set(-2, 3, 0.5);
  tier.userData.spacefaceTags = { lod: 'lod1' };
  matrices.installStaticLodLeafMatrixUpdate(tier);
  pivot.userData.animated = true;
  external.matrixWorldAutoUpdate = false;
  const absolute = external.matrixWorld.makeTranslation(10, 2, 4).clone();
  matrices.freezeStaticChildMatrices(root);
  authored.matrix.makeShear(0.3, 0.4, 0.1, 0, -0.7, 0.8);
  const body = compile(root);
  const row = node => body.nodes.indexOf(node);
  const hidden = node => !!(body.state[row(node)] & matrices.BODY_HIDDEN);
  const draw = force => matrices.updatePresentedObjectMatrices([root], force);
  draw(true);
  for (const node of [mount, plate, tier, pivot, authored]) checkWorld(node);
  const before = tier.matrixWorld.clone();
  tier.visible = false;
  root.position.x = 12;
  pivot.rotation.x = 0.7;
  draw(false);
  assert.ok(hidden(tier));
  assert.ok(tier.matrixWorld.equals(before));
  assert.equal(tier.matrixWorldNeedsUpdate, true);
  checkWorld(pivot);
  draw(false);
  tier.visible = true;
  authored.matrix.setPosition(9, 4, -2);
  authored.matrixWorldNeedsUpdate = true;
  plate.matrixAutoUpdate = true;
  plate.position.x = 17;
  draw(false);
  assert.equal(hidden(tier), false);
  assert.equal(plate.matrix.elements[12], 17);
  for (const node of [plate, tier, authored]) checkWorld(node);
  mount.visible = false;
  scene.matrixWorld.makeTranslation(-400, 8, 0);
  draw(true);
  draw(false);
  assert.ok(mount.children.every(hidden));
  mount.visible = true;
  draw(false);
  assert.ok(!mount.children.some(hidden));
  for (const node of [root, mount, plate, tier, pivot, authored]) checkWorld(node);
  assert.ok(external.matrixWorld.equals(absolute));
});

test('runs stop at live branches and custom owners and survive direct draw handoffs and a refit', () => {
  const root = new THREE.Group(), socket = new THREE.Object3D(), light = new THREE.PointLight();
  const plates = Array.from({ length: 9 }, () => new THREE.Mesh());
  const custom = new THREE.Mesh();
  let updates = 0;
  custom.updateMatrixWorld = () => { updates++; };
  light.visible = false;
  socket.userData.spacefaceSocket = true;
  root.add(...plates.slice(0, 3), custom, ...plates.slice(3, 6), light, ...plates.slice(6));
  matrices.freezeStaticChildMatrices(root);
  const body = compile(root);
  const order = body.draws.slice();
  body.setDirect(1, false);
  assert.deepEqual(body.draws, order.slice(1));
  matrices.updateBodyTable(body, true);
  assert.equal(updates, 1);
  body.setDirect(1, true);
  assert.deepEqual(body.draws, order);
  root.position.y = 7;
  light.position.y = 2;
  matrices.updateBodyTable(body, false);
  assert.equal(light.matrixWorld.elements[13], 9);
  assert.equal(updates, 2);
  for (const plate of plates) checkWorld(plate);

  // BodyArchetypes drops the old table as soon as a child is grafted.
  matrices.releaseBodyTable(root);
  plates[1].add(socket);
  socket.position.z = 14;
  const refit = compile(root);
  matrices.updateBodyTable(refit, false);
  assert.equal(socket.matrixWorld.elements[14], 14);
  plates[1].visible = false;
  root.position.y = 10;
  matrices.updateBodyTable(refit, false);
  assert.ok(refit.state[refit.nodes.indexOf(socket)] & matrices.BODY_HIDDEN);
  assert.equal(socket.matrixWorld.elements[13], 7);
  assert.equal(plates[2].matrixWorld.elements[13], 10);
  plates[1].visible = true;
  matrices.updateBodyTable(refit, false);
  assert.equal(socket.matrixWorld.elements[13], 10);
});
