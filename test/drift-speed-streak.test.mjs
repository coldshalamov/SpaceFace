import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { init, update, dispose, driftStreakAmount } from '../src/render/parallaxLayers.js';

test('drift follows the hull wake ramp and caps at six times the grain length', () => {
  for (const [speed, amount] of [[0, 0], [55, 0], [80, 0.5], [105, 1], [200, 1]]) {
    assert.equal(driftStreakAmount(speed, 100, false), amount);
    assert.equal(driftStreakAmount(speed, 100, true), 0);
  }
  assert.equal(driftStreakAmount(80, 0, false), 0);
});

test('the drift vertex shader follows live hull velocity and clears on reduced motion or hull loss', () => {
  const hull = { vel: { x: -48, z: 64 }, maxSpeed: 100 };
  const video = { motionReduce: false };
  const state = { playerId: 7, entities: new Map([[7, hull]]), settings: { video } };
  const stack = init(new THREE.Scene(), state);
  try {
    const group = stack.groups.find(g => g.userData.layer === 'driftSheet');
    const mesh = group.children.find(child => child.isInstancedMesh);
    const shader = {
      uniforms: {},
      vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n#include <project_vertex>\n}',
      fragmentShader: 'void main() {}',
    };
    mesh.material.onBeforeCompile(shader, {});
    const { uParallaxStreakDirection: direction, uParallaxStreakAmount: amount } = shader.uniforms;
    assert.match(shader.vertexShader, /5\.0 \* uParallaxStreakAmount \* dot\(sfGrainOffset, uParallaxStreakDirection\)/);
    assert.doesNotMatch(shader.fragmentShader, /uParallaxStreak/);
    update(1 / 60);
    assert.deepEqual(direction.value.toArray(), [-0.6, 0.8]);
    assert.equal(amount.value, 0.5);
    hull.vel = { x: 0, z: -120 };
    update(1 / 60);
    assert.deepEqual(direction.value.toArray(), [0, -1]);
    assert.equal(amount.value, 1);
    video.motionReduce = true;
    update(1 / 60);
    assert.equal(amount.value, 0);
    video.motionReduce = false;
    state.entities.clear();
    update(1 / 60);
    assert.deepEqual(direction.value.toArray(), [0, 0]);
    assert.equal(amount.value, 0);
  } finally {
    dispose();
  }
});
