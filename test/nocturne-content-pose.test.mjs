import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Group, Scene, Vector3 } from '../vendor/three.module.js';
import { NocturneRegistry } from '../src/render/nocturne/registry.js';

// Exercise the game's explicit world queries, including frozen local matrices.
const contentUrl = new URL('../src/render/nocturne/content.js?lamp-pose', import.meta.url).href;
const vendor = new URL('../vendor/three.module.js', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'three' && context.parentURL === contentUrl) return { url: vendor, shortCircuit: true };
    return next(specifier, context);
  },
});
const { NocturneContent } = await import('../src/render/nocturne/content.js?lamp-pose').finally(() => hook.deregister());

function ship(t) {
  const scene = new Scene(), root = new Group(), mount = new Group();
  scene.add(root);
  root.add(mount);
  const sockets = ['SOCKET_Engine', 'HOOK_NAV_PORT', 'HOOK_NAV_STARBOARD'].map((name, i) => {
    const socket = new Group();
    socket.name = name;
    socket.position.set(i - 1, i, i * 2);
    mount.add(socket);
    return socket;
  });
  const pilot = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const state = { playerId: 1, entities: new Map([[1, pilot]]), entityList: [pilot], simTime: 0 };
  const meshes = new Map([[1, root]]);
  const registry = new NocturneRegistry();
  const content = new NocturneContent(registry);
  t.after(() => content.dispose());
  function update() {
    content.update(state, .016, null, { meshes });
    registry.tick(.016);
    assert.equal(registry.size, 3);
    return registry.sources;
  }
  return { scene, root, mount, sockets, update };
}

test('a drive and two wing lamps share the hull walk, including a hidden frozen mount', t => {
  const { scene, root, mount, sockets, update } = ship(t);
  mount.position.set(1, 2, 3);
  mount.updateMatrix();
  mount.matrixAutoUpdate = false;
  mount.sfOwnStaticWorld();
  update();
  // Count actual world products without replacing the query or animation hooks.
  const products = [0, 0, 0, 0, 0, 0];
  [scene, root, mount, ...sockets].forEach((node, index) => {
    const method = node === scene ? 'copy' : 'multiplyMatrices';
    const original = node.matrixWorld[method];
    node.matrixWorld[method] = function (...args) {
      products[index]++;
      return original.apply(this, args);
    };
  });
  for (const visible of [true, false, true]) {
    root.position.x += 30;
    root.rotation.z += .5;
    root.scale.set(2, .7, 1);
    mount.visible = visible;
    sockets[1].position.z -= .5;
    products.fill(0);
    const sources = update();
    assert.deepEqual(products, [1, 1, 1, 1, 1, 1]);
    assert.equal(mount.matrixWorldAutoUpdate, false);
    assert.equal(root.matrixWorldNeedsUpdate, true, 'explicit reads must leave scene dirt intact');
    products.fill(0);
    for (const [i, source] of sources.entries()) {
      assert.deepEqual(source.position.toArray(), sockets[i].localToWorld(new Vector3()).toArray());
      assert.equal(source.gain > 0, visible && i !== 0, 'the pilot drive stays off');
    }
    assert.deepEqual(products, [3, 3, 3, 1, 1, 1], 'independent socket reads');
  }
});

test('authored lamp offsets and root aims follow reparenting and manually controlled world matrices', t => {
  const { root, mount, sockets, update } = ship(t);
  root.userData.nocturne = { lights: sockets.map(({ name }, i) => ({
    id: name, profile: 'sodium', socket: name, offset: [0, i, -1], aim: [7, 0, i],
  })) };
  update();
  const joint = new Group();
  mount.add(joint);
  joint.add(sockets[1]);
  joint.matrixWorldAutoUpdate = false;
  joint.matrixWorld.makeTranslation(13, -19, 8);
  root.rotation.y = .43;
  root.position.set(22, 7, 8);
  for (const [i, source] of update().entries()) {
    assert.deepEqual(source.position.toArray(), sockets[i].localToWorld(new Vector3(0, i, -1)).toArray());
    assert.deepEqual(source.target.toArray(), root.localToWorld(new Vector3(7, 0, i)).toArray());
  }
});

test('an animated ancestor keeps its per-query callbacks and can invalidate earlier hull reads', t => {
  const { root, mount, sockets, update } = ship(t);
  const joint = new Group();
  mount.add(joint);
  joint.add(sockets[1]);
  const original = joint.updateWorldMatrix;
  let calls = 0;
  joint.updateWorldMatrix = function (parents, children) {
    assert.equal(parents, true);
    calls++;
    root.position.x += 10;
    original.call(this, parents, children);
  };
  assert.deepEqual(update().map(s => s.position.x), [-1, 10, 11]);
  joint.add(sockets[2]);
  assert.deepEqual(update().map(s => s.position.x), [9, 20, 31]);
  assert.equal(calls, 3);
});

test('a custom local compose runs per lamp even when the world query itself is native', t => {
  const { mount, update } = ship(t);
  const compose = mount.updateMatrix;
  mount.updateMatrix = function () {
    this.position.x += 10;
    compose.call(this);
  };
  assert.deepEqual(update().map(s => s.position.x), [9, 20, 31]);
});
