import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ironMawCoreHeight, ironMawFireFade, ironMawFirePulse, updateIronMawFirebox } from '../src/render/ironMawFirebox.js';

function mockCanvas() {
  globalThis.document = {
    createElement() {
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            createRadialGradient() { return { addColorStop() {} }; },
            fillRect() {},
          };
        },
      };
    },
  };
}

function mawState() {
  return {
    mode: 'flight',
    run: { kind: 'survival', phase: 'active', wave: 5 },
    capitalBossEncounters: {
      fights: {
        'swarm:w5': {
          encounterId: 'capital_boss_hulk', bossId: 1, phase: 'recovery', suspended: false,
          clock: 10, recovery: { beatId: 'port_battery', startedAt: 0, durationTicks: 300 },
        },
      },
    },
    entities: new Map([[1, {
      id: 1, alive: true, radius: 100, pos: { x: 100, z: 200 }, rot: 0,
      data: { lootTableId: 'dreadnought_boss' },
    }]]),
  };
}

test('Iron Maw firebox pulse and fades stay inside their authored envelopes', () => {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < 240; i++) {
    const pulse = ironMawFirePulse(i / 60);
    min = Math.min(min, pulse);
    max = Math.max(max, pulse);
  }
  assert.ok(min >= 0.79 && min <= 0.81, `pulse floor ${min}`);
  assert.ok(max >= 0.99 && max <= 1.01, `pulse ceiling ${max}`);
  let alpha = 0;
  for (let i = 0; i < 12; i++) alpha = ironMawFireFade(alpha, true, 1 / 60);
  assert.equal(alpha, 1, 'fire fades in within 0.2 s');
  for (let i = 0; i < 24; i++) alpha = ironMawFireFade(alpha, false, 1 / 60);
  assert.equal(alpha, 0, 'fire fades out within 0.4 s');
});

test('Iron Maw firebox parks one hot core and one ground cookie at the open mouth', () => {
  mockCanvas();
  const scene = new THREE.Scene();
  const owner = {
    scene,
    state: mawState(),
    _frameMembrane: { toLocal: (p, out) => { out.x = p.x - 50; out.z = p.z + 25; return out; } },
  };
  for (let i = 0; i < 13; i++) updateIronMawFirebox(owner, 1 / 60);
  const fx = owner._ironMawFirebox;
  assert.equal(fx.alpha, 1);
  assert.equal(fx.core.visible, true);
  assert.equal(fx.ground.visible, true);
  assert.equal(fx.core.position.x, 126, 'mouth x is frame-local plus the bow-lip offset');
  assert.equal(fx.core.position.z, 225, 'mouth z is frame-local');
  assert.ok(fx.core.scale.x >= 57 && fx.core.scale.x <= 73, `core diameter ${fx.core.scale.x}`);
  assert.equal(fx.core.scale.y, fx.core.scale.x, 'the hot core fills the round aperture');
  assert.equal(fx.ground.position.x, 175, 'cookie reaches ahead along the bow heading');
  assert.equal(fx.ground.position.z, 225);
  assert.ok(Math.abs(fx.ground.rotation.y) < 1e-12);
  assert.equal(fx.ground.material.blending, THREE.AdditiveBlending);
  assert.equal(fx.ground.material.depthTest, true);
  assert.equal(fx.core.material.depthTest, true, 'the player hull can occlude the fire when it flies through the jaw');
  assert.equal(fx.core.material.blending, THREE.NormalBlending, 'the core stays visible over the lamp-lit deck');
  assert.equal(fx.core.position.y, -0.05, 'the unmeasured core sits just below the player flight plane');
  assert.equal(scene.children.length, 2, 'one persistent core plus one persistent ground quad');

  owner.state.capitalBossEncounters.fights['swarm:w5'].phase = 'attack';
  for (let i = 0; i < 25; i++) updateIronMawFirebox(owner, 1 / 60);
  assert.equal(fx.alpha, 0);
  assert.equal(fx.core.visible, false, 'closed jaw has no fire core');
  assert.equal(fx.ground.visible, false, 'closed jaw has no ground fire');
});

test('the Maw hull top seats the fire below flight but just over low hullwork', () => {
  assert.equal(ironMawCoreHeight(null), -0.05);
  assert.equal(ironMawCoreHeight(-4), -3.78);
  assert.equal(ironMawCoreHeight(2), -0.05, 'high hullwork never lifts the core into the flight plane');

  mockCanvas();
  const scene = new THREE.Scene();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(8, 2, 8));
  hull.position.set(176, -4, 200);
  const farHull = new THREE.Mesh(new THREE.BoxGeometry(8, 2, 8));
  farHull.position.set(0, 20, 0);
  scene.add(farHull);
  scene.add(hull);
  const owner = { scene, state: mawState(), _meshes: new Map([[1, hull]]) };
  for (let i = 0; i < 13; i++) updateIronMawFirebox(owner, 1 / 60);
  assert.equal(owner._ironMawFirebox.core.position.y, -2.78, 'measured low hull top plus the small fire lip');
});

test('a paused Iron Maw fight keeps its fire lit and still', () => {
  mockCanvas();
  const owner = { scene: new THREE.Scene(), state: mawState() };
  for (let i = 0; i < 13; i++) updateIronMawFirebox(owner, 1 / 60);
  const fx = owner._ironMawFirebox;
  const scale = fx.core.scale.x;
  owner.state.mode = 'paused';
  for (let i = 0; i < 30; i++) updateIronMawFirebox(owner, 0);
  assert.equal(fx.alpha, 1, 'pause does not put the fire out');
  assert.equal(fx.core.visible, true);
  assert.equal(fx.core.scale.x, scale, 'a held world does not pulse the fire');
});
