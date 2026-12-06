import test from 'node:test';
import { IRON_MAW } from '../src/data/encounters/capital-boss/iron-maw.js';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ironMawFireFade, ironMawFirePulse, updateIronMawFirebox } from '../src/render/ironMawFirebox.js';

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
        'swarm:w3': {
          fightId: 'swarm:w3', encounterId: 'capital_boss_hulk', bossId: 1, phase: 'recovery', suspended: false,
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
  assert.equal(fx.core.position.x, 100 - 50 + IRON_MAW.swarmMouth.centerAhead + 6, 'W-2 2026-12-06: mouth x is frame-local plus the bow-lip offset, from the refit mouth (centre 58 ahead)');
  assert.equal(fx.core.position.z, 225, 'mouth z is frame-local');
  const diameter = IRON_MAW.swarmMouth.radius * 0.9 * 2;
  assert.ok(fx.core.scale.x >= diameter * 0.79 && fx.core.scale.x <= diameter * 1.01, `W-2 2026-12-06: core diameter follows the radius-30 mouth, got ${fx.core.scale.x}`);
  assert.equal(fx.core.scale.y, fx.core.scale.x, 'the hot core fills the round aperture');
  assert.equal(fx.ground.position.x, 100 - 50 + IRON_MAW.swarmMouth.centerAhead + 55, 'cookie reaches ahead along the bow heading');
  assert.equal(fx.ground.position.z, 225);
  assert.ok(Math.abs(fx.ground.rotation.y) < 1e-12);
  assert.equal(fx.ground.material.blending, THREE.AdditiveBlending);
  assert.equal(fx.ground.material.depthTest, true);
  assert.equal(fx.core.material.depthTest, false, 'the core glows in the jaw over the bow hull, not hidden under it');
  assert.equal(fx.core.material.transparent, false, 'the core draws in the opaque pass so draw order can layer it');
  assert.equal(fx.core.material.blending, THREE.CustomBlending, 'the core alpha-blends over the lamp-lit deck');
  assert.equal(fx.core.material.blendSrc, THREE.SrcAlphaFactor);
  assert.equal(fx.core.material.blendDst, THREE.OneMinusSrcAlphaFactor);
  assert.equal(fx.core.position.y, 0, 'the core sits at the height the bow flies');
  assert.equal(scene.children.length, 2, 'one persistent core plus one persistent ground quad');

  owner.state.capitalBossEncounters.fights['swarm:w3'].phase = 'attack';
  for (let i = 0; i < 25; i++) updateIronMawFirebox(owner, 1 / 60);
  assert.equal(fx.alpha, 0);
  assert.equal(fx.core.visible, false, 'closed jaw has no fire core');
  assert.equal(fx.ground.visible, false, 'closed jaw has no ground fire');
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

test('the jaw fire reads over the Maw hull and under the player ship', () => {
  mockCanvas();
  const state = mawState();
  state.playerId = 7;
  const hull = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true }));
  const player = new THREE.Group();
  player.add(hull);
  player.add(glow);
  const owner = { scene: new THREE.Scene(), state, _meshes: new Map([[7, player]]) };
  for (let i = 0; i < 13; i++) updateIronMawFirebox(owner, 1 / 60);
  const fx = owner._ironMawFirebox;
  assert.equal(fx.core.renderOrder, 1, 'the core draws after the opaque scene, boss hull included');
  assert.ok(fx.core.renderOrder < hull.renderOrder, 'the player ship draws after the fire');
  assert.equal(glow.renderOrder, 0, 'the ship\'s transparent glows keep their own order');
  const lateHull = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  player.add(lateHull);
  for (let i = 0; i < 40; i++) updateIronMawFirebox(owner, 1 / 60);
  assert.ok(fx.core.renderOrder < lateHull.renderOrder, 'a hull mesh swapped in later is lifted too');
});
