import assert from 'node:assert/strict';
import test from 'node:test';

import * as THREE from 'three';
import {
  freezeHiddenSubtreeMatrices, freezeStaticChildMatrices, freezeStaticTransformRoot,
  BODY_HIDDEN, createBodyTable, isStaticPlacement, shouldFreezeStaticChild, updateBodyTable,
} from '../src/render/staticChildMatrices.js';

test('only a placement freeze can park a whole rigid tree', () => {
  const root = new THREE.Group();
  root.add(new THREE.Object3D());
  root.matrixAutoUpdate = false;
  root.updateMatrix();
  freezeHiddenSubtreeMatrices(root);
  assert.equal(isStaticPlacement(root), false, 'a cull freeze still needs a live re-entry path');
  const placed = new THREE.Group();
  placed.add(new THREE.Mesh());
  freezeStaticChildMatrices(placed);
  freezeStaticTransformRoot(placed);
  assert.equal(isStaticPlacement(placed), true);
  assert.equal(isStaticPlacement(placed.clone()), false, 'a clone must be placed by its own owner');
  const socket = new THREE.Object3D();
  socket.userData.spacefaceSocket = true;
  placed.add(socket);
  freezeStaticChildMatrices(placed);
  freezeStaticTransformRoot(placed);
  assert.equal(isStaticPlacement(placed), false);
});

function node(userData = {}, extras = {}) {
  return {
    userData,
    matrixAutoUpdate: true,
    updated: false,
    children: extras.children || [],
    isLight: extras.isLight === true,
    updateMatrix() { this.updated = true; },
    traverse(fn) {
      fn(this);
      for (const child of this.children) {
        if (typeof child.traverse === 'function') child.traverse(fn);
        else fn(child);
      }
    },
  };
}

test('static children freeze; sockets lights and animated nodes stay live', () => {
  const plate = node();
  const socket = node({ spacefaceSocket: true });
  const light = node({}, { isLight: true });
  const pulse = node({ animated: true, worldSitePresentationOwned: true });
  const root = node({}, { children: [plate, socket, light, pulse] });
  assert.equal(shouldFreezeStaticChild(plate, root), true);
  assert.equal(shouldFreezeStaticChild(socket, root), false);
  assert.equal(shouldFreezeStaticChild(light, root), false);
  assert.equal(shouldFreezeStaticChild(pulse, root), false);
  assert.equal(freezeStaticChildMatrices(root), 1);
  assert.equal(plate.matrixAutoUpdate, false);
  assert.equal(plate.updated, true);
  assert.equal(socket.matrixAutoUpdate, true);
  assert.equal(pulse.matrixAutoUpdate, true);
  assert.equal(root.matrixAutoUpdate, true);
});

test('world-site fixture mounts are tagged so place freeze cannot stop their pulse', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/render/worldSitePresentation.js', import.meta.url), 'utf8');
  assert.match(source, /userData\.animated = true/);
});

test('carrier handoffs preserve direct draw order and each part’s original group', () => {
  const root = new THREE.Group(), turret = new THREE.Group();
  const nodes = [root, new THREE.Mesh(), turret, new THREE.Mesh(), new THREE.Mesh(), new THREE.Mesh()];
  const body = createBodyTable(nodes, [0, 0, 0, 2, 2, 0]);
  assert.deepEqual(body.draws, [1, 3, 4, 5]);
  for (const i of [5, 3, 1, 3]) body.setDirect(i, false);
  assert.deepEqual(body.draws, [4]);
  assert.ok(body.orders[0] === turret);
  for (const i of [5, 1, 3]) body.setDirect(i, true);
  assert.ok(body.orders[0] === root && body.orders[1] === turret && body.orders[3] === root);
  assert.deepEqual(body.draws, [1, 3, 4, 5]);
});

test('a hidden mount skips its whole branch, keeps its sibling live and returns at its latest pose', () => {
  const root = new THREE.Group(), mount = new THREE.Group(), fitting = new THREE.Group();
  const lamp = new THREE.Mesh(), tip = new THREE.Mesh(), sister = new THREE.Mesh();
  root.add(mount, sister);
  mount.add(fitting, tip);
  fitting.add(lamp);
  const body = createBodyTable([root, mount, fitting, lamp, tip, sister], [0, 0, 1, 2, 1, 0]);
  root.position.x = 2;
  updateBodyTable(body, true);
  mount.visible = false;
  root.position.x = 7;
  lamp.position.x = 3;
  updateBodyTable(body, false);
  assert.equal(sister.matrixWorld.elements[12], 7);
  assert.equal(lamp.matrixWorld.elements[12], 2);
  for (const i of [1, 2, 3, 4]) assert.ok(body.state[i] & BODY_HIDDEN);
  mount.visible = true;
  fitting.visible = false;
  updateBodyTable(body, false);
  assert.equal(tip.matrixWorld.elements[12], 7);
  assert.equal(body.state[4] & BODY_HIDDEN, 0);
  assert.ok(body.state[3] & BODY_HIDDEN);
  fitting.visible = true;
  updateBodyTable(body, false);
  assert.equal(lamp.matrixWorld.elements[12], 10);
  assert.equal(body.state[3] & BODY_HIDDEN, 0);
});
