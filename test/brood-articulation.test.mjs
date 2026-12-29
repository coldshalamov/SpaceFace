import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { createBroodPresentation } from '../src/render/broodPresentation.js';
import { SWARM_BROOD_FAMILIES } from '../src/data/swarmBrood.js';

function swarm(t) {
  const scene = new Scene();
  const rig = createBroodPresentation(scene, 4);
  t.after(() => rig.dispose());
  const view = { cap: 4, aliveCount: 2, alive: [1, 0, 1, 0], px: [1, 0, 3, 0], pz: [2, 0, 4, 0],
    heading: [0, 0, .35, 0], phase: [0, 0, 1, 0], seedPhase: [1, 2, 3, 4], timer: [0, 0, .3, 0],
    teleX: [0, 0, 60, 0], teleZ: [0, 0, 4, 0], family: [0, 0, SWARM_BROOD_FAMILIES.findIndex(x => x.id === 'charger'), 0] };
  const frame = (simTime, reducedMotion = false) => rig.update(view, 1/60, { simTime, reducedMotion });
  return { rig, view, frame, texture: rig.mesh.morphTexture };
}

test('armour stays on the instanced body, winds up, sweeps back and follows its packed slot', t => {
  const { rig, view, frame, texture } = swarm(t);
  const data = texture.image.data;
  const original = JSON.stringify(view);
  frame(1);
  assert.equal(JSON.stringify(view), original);
  assert.equal(rig.mesh.count, 2);
  assert.equal(texture.image.height, 4);
  assert.ok(data[4] > .5 && data[5] === 0 && rig.lanes.count === 1);
  const held = texture.version;
  frame(1);
  assert.equal(texture.version, held);
  view.alive[0] = 0;
  view.aliveCount = 1;
  frame(1);
  assert.equal(data[1], data[4]);
  view.phase[2] = 2;
  frame(1.1);
  assert.ok(data[2] > .95 && data[1] === 0 && rig.lanes.count === 0);
  assert.equal(rig.mesh.instanceMatrix.array[12], 3);
  assert.equal(rig.mesh.instanceMatrix.array[14], 4);
  view.phase[2] = 3;
  frame(1.25);
  assert.ok(data[2] < .5);
  view.seedPhase[2] = 47;
  view.phase[2] = 4;
  frame(1.25);
  assert.ok(Math.abs(data[2] - .62) < .001, 'replacement does not inherit the old pose');
});

test('reduced motion keeps a steady attack silhouette, and neither shape deforms the nose or belly keel', t => {
  const { rig, frame, texture } = swarm(t);
  frame(1, true);
  const version = texture.version;
  frame(1.1, true);
  assert.equal(texture.version, version);
  assert.ok(texture.image.data[4] > .6);
  const g = rig.mesh.geometry, pos = g.attributes.position;
  for (const delta of g.morphAttributes.position) {
    for (let i = 0; i < pos.count; i++) {
      if (pos.getX(i) === Math.fround(3.1) || pos.getY(i) === -.75) {
        assert.equal(Math.hypot(delta.getX(i), delta.getY(i), delta.getZ(i)), 0);
      }
    }
  }
  assert.equal(rig.segs.geometry.morphAttributes.position, undefined);
});
