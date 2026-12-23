// The Mule's blade as the pilot sees it: the shipped motion bank, driven by the contact event the
// collision owner emits ('blade:struck' in src/systems/collisionConsequences.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';

import { bindAuthoredMotion } from '../src/contracts/motionBank.js';
import { attachAuthoredMotionDriver, installAuthoredMotionBus } from '../src/render/authoredMotion.js';

const BANK = JSON.parse(readFileSync(new URL('../assets/ships/motions/mule-production-v1.motion.json', import.meta.url), 'utf8'));

function rig() {
  const root = new THREE.Group();
  const nodes = {};
  for (const binding of BANK.bindings) {
    const node = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    node.name = binding.node || `MOTION_${binding.id.toUpperCase()}`;
    node.position.fromArray(binding.restPose.translation);
    node.quaternion.fromArray(binding.restPose.rotation);
    root.add(node);
    nodes[binding.id] = node;
  }
  const controller = bindAuthoredMotion(root, structuredClone(BANK));
  attachAuthoredMotionDriver(new THREE.Object3D(), { id: 7 }, [controller]);
  const handlers = new Map();
  let now = 10;
  installAuthoredMotionBus({ on: (type, fn) => { handlers.set(type, fn); return () => handlers.delete(type); } }, { clock: () => now });
  const restX = BANK.bindings.find((b) => b.id === 'mule_blade').restPose.translation[0];
  return {
    emit: (type, payload) => handlers.get(type)?.({ shipId: 7, ...payload }),
    // Deepest push back and the final offset over the next `seconds`, sampled at the display rate.
    watch(seconds) {
      const from = now;
      let deepest = 0; let swing = 0;
      for (let t = 0; t <= seconds + 1e-9; t += 1 / 60) {
        now = from + t;
        controller.update(now);
        deepest = Math.min(deepest, nodes.mule_blade.position.x - restX);
        swing = Math.abs(nodes.mule_blade.rotation.y) > Math.abs(swing) ? nodes.mule_blade.rotation.y : swing;
      }
      return { deepest, swing, end: nodes.mule_blade.position.x - restX };
    },
  };
}

test('a contact sinks the blade 0.35 m and it is home again inside a quarter second', () => {
  const mule = rig();
  mule.emit('blade:struck', { side: 0, stopped: false });
  const seen = mule.watch(0.25);
  assert.ok(Math.abs(seen.deepest + 0.35) < 0.03, `sank ${seen.deepest}`);
  assert.ok(Math.abs(seen.end) < 0.005, `ended ${seen.end} from rest`);
  assert.ok(Math.abs(seen.swing) < 0.01, 'a hit on the centre tooth does not swing the blade');
});

test('a hit on one cheek swings the blade toward that cheek', () => {
  const port = rig(); port.emit('blade:struck', { side: -1, stopped: false });
  const starboard = rig(); starboard.emit('blade:struck', { side: 1, stopped: false });
  const a = port.watch(0.25).swing; const b = starboard.watch(0.25).swing;
  assert.ok(Math.abs(a) > 0.02 && Math.sign(a) === -Math.sign(b), `port ${a}, starboard ${b}`);
  // glTF: +Z is starboard. Turning about +Y by a carries the +Z cheek to +X by sin(a): starboard sinks when a < 0.
  assert.ok(b < 0, 'the struck starboard cheek goes back');
});

test('a body too heavy to throw bottoms the blade out, and another ship\'s contact does nothing', () => {
  const mule = rig();
  mule.emit('blade:struck', { shipId: 99, side: 0, stopped: true });
  assert.equal(mule.watch(0.1).deepest, 0);
  mule.emit('blade:struck', { side: 0, stopped: true });
  assert.ok(mule.watch(0.8).deepest < -0.5);
});
