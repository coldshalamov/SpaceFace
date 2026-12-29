import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { vfx } from '../src/render/vfx.js';

// 20 hulls, each with eight sockets on four separate mounts.
function fleet(scene) {
  return Array.from({ length: 20 }, (_, i) => {
    const root = new THREE.Group();
    const hull = new THREE.Group();
    root.position.set(i * 13.7 - 90, 0.4, i * -7.3);
    root.rotation.y = i * 0.37;
    root.scale.setScalar(1.3);
    hull.rotation.set(0.11 * i, 0.02, -0.07 * i);
    hull.scale.set(1, 0.8, 1.2);
    root.add(hull);
    const sockets = [];
    for (let m = 0; m < 4; m++) {
      const mount = new THREE.Group();
      mount.position.set(m - 1.5, 0.1 * m, -m);
      mount.rotation.set(0.3 * m, -0.2 * m, 0.1);
      hull.add(mount);
      for (let k = 0; k < 2; k++) {
        const socket = new THREE.Object3D();
        socket.position.set(k ? 0.6 : -0.6, 0, -1.1);
        socket.rotation.y = 0.4 * k - 0.2;
        mount.add(socket);
        sockets.push(socket);
      }
    }
    root.userData = { sfPoseWriteSeq: 1 };
    scene.add(root);
    return { view: { root }, sockets };
  });
}

const context = () => ({
  _socketWorldPos: new THREE.Vector3(), _socketWorldQuat: new THREE.Quaternion(),
  _socketWorldScale: new THREE.Vector3(), _vfxFrameSeq: 1, _inVfxFrame: true,
  _socketWorldPoseCached: vfx._socketWorldPoseCached, _socketPoseCacheFor: vfx._socketPoseCacheFor,
});

test('each node of a hull is solved once a frame, to the pose of a full walk', () => {
  const scene = new THREE.Scene();
  const ships = fleet(scene);
  const truth = new THREE.Scene();
  const full = fleet(truth);
  const ctx = context();
  const composed = THREE.Object3D.prototype.updateWorldMatrix;
  for (let frame = 1; frame <= 2; frame++) {
    ctx._vfxFrameSeq = frame;
    for (const list of [ships, full]) for (const [i, ship] of list.entries()) {
      ship.view.root.position.x += 0.25 * i;
      ship.view.root.userData.sfPoseWriteSeq = frame + 1;
    }
    let solves = 0;
    for (const ship of ships) ship.view.root.traverse(node => {
      node.updateWorldMatrix = function (parents, children) { solves++; return composed.call(this, parents, children); };
    });
    truth.updateMatrixWorld(true);
    for (const [i, ship] of ships.entries()) {
      for (const [s, socket] of ship.sockets.entries()) {
        const pose = ctx._socketWorldPoseCached(socket, ship.view);
        const position = new THREE.Vector3(), rotation = new THREE.Quaternion();
        full[i].sockets[s].matrixWorld.decompose(position, rotation, new THREE.Vector3());
        for (const [got, want] of [[pose.x, position.x], [pose.y, position.y], [pose.z, position.z],
          [pose.qx, rotation.x], [pose.qy, rotation.y], [pose.qz, rotation.z], [pose.qw, rotation.w]]) {
          assert.ok(Math.abs(got - want) < 1e-6, `ship ${i} socket ${s}: ${got} != ${want}`);
        }
      }
    }
    // Root, hull, four mounts and eight sockets: 14 a ship.
    assert.equal(solves, 20 * 14, `frame ${frame}`);
  }
});
