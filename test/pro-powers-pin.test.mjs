import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PowerFx, createPowerFxPrecompileGroup } from '../src/render/vfx/kit/powerFx.js';
import { PIN_COLOR, PIN_LANDING_LIGHT_SECONDS, pinEngineDrive } from '../src/render/vfx/kit/powerPinBomb.js';
import { SPARK_SHAPE } from '../src/render/vfx/kit/sparkLook.js';

function fixture() {
  const body = { id: 7, type: 'ship', alive: true, radius: 14, rot: 0, pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 } };
  const state = { tick: 0, simTime: 0, settings: {}, entities: new Map([[7, body]]), entityList: [body],
    fields: { active: [] }, massSeedStakes: { list: [] } };
  const lights = new Map(), scene = new THREE.Scene();
  const fx = new PowerFx(scene, { setPowerLight(key, spec) { lights.set(key, { ...spec }); return true; },
    releasePowerLight(key) { lights.delete(key); } });
  fx.update(0, state);
  return { fx, scene, body, state, lights };
}
function advance(f, ticks) {
  for (let i = 0; i < ticks; i++) { f.state.tick++; f.state.simTime = f.state.tick / 60; f.fx.update(1 / 60, f.state); }
}

test('P6 Pin builds and prewarms existing pooled geometry without a GPU', () => {
  const f = fixture();
  const before = JSON.stringify(f.body);
  f.fx.stakeCast({ targetId: 7, from: { x: 0, z: 0 }, to: f.body.pos, startAt: 0.1, endAt: 4.1 }, f.state);
  const mockRenderer = { compile(root) { const programs = new Set(); root.traverse(node => {
    if (!node.isMesh) return;
    assert.ok(node.isInstancedMesh || node.geometry.isInstancedBufferGeometry);
    assert.equal(node.material.depthTest, true);
    programs.add(node.material.vertexShader + node.material.fragmentShader);
  }); return programs.size; } };
  assert.equal(mockRenderer.compile(f.scene), 2);
  assert.equal(mockRenderer.compile(createPowerFxPrecompileGroup()), 3);
  assert.equal(JSON.stringify(f.body), before);
  assert.equal(PIN_COLOR, '#9ff7ff');
  for (let i = 0; i < f.fx.sparks.highWater; i++) assert.notEqual(f.fx.sparks.attrs[3].getW(i), SPARK_SHAPE.GLOW);
  assert.equal(f.fx.sparks.emitted, 0, 'the dart is the friend (friendPin.js), and the kit only lights it');
  assert.ok(Math.abs(f.lights.get('pin:7').until - 0.1) < 1e-6, 'for as long as it really flies');
  f.fx.dispose();
});

test('P6 Pin has one source light and draws no sheet: the friend holds the body', () => {
  const f = fixture();
  f.fx.staked({ targetId: 7, pos: { ...f.body.pos }, endAt: 4 }, f.state);
  f.state.massSeedStakes.list = [{ targetId: 7, pos: { ...f.body.pos }, started: true, endAt: 4 }];
  advance(f, 1);
  assert.equal(f.lights.size, 1);
  assert.equal(f.lights.get('pin:7').color, PIN_COLOR);
  assert.equal(PIN_LANDING_LIGHT_SECONDS, 0.1);
  const initial = f.lights.get('pin:7').intensity;
  assert.equal(f.fx.sheets.sustainedCursor, 0);
  advance(f, 15);
  const slack = f.lights.get('pin:7').intensity;
  f.body.pos.x += f.body.radius;
  advance(f, 1);
  assert.ok(f.lights.get('pin:7').intensity > slack, 'it brightens as the hull leans on the hold');
  advance(f, 6);
  assert.ok(f.lights.get('pin:7').intensity < initial);
  assert.equal(f.lights.size, 1);
  f.fx.dispose();
});

test('P6 engine flare reads the actual stake and expires without touching flight data', () => {
  const f = fixture();
  f.state.massSeedStakes.list = [{ targetId: 7, pos: { ...f.body.pos }, started: true, endAt: 4 }];
  const before = JSON.stringify(f.body);
  const first = pinEngineDrive(f.state, f.body, 0.1);
  assert.ok(first >= 0.28 && first <= 1.35);
  assert.equal(pinEngineDrive(f.state, f.body, 1.35), first, 'a full-throttle engine still strains under the stake');
  assert.equal(first, pinEngineDrive(f.state, f.body, 0.1));
  f.state.simTime = 0.1;
  assert.notEqual(first, pinEngineDrive(f.state, f.body, 0.1));
  f.state.settings = { accessibility: { reducedMotion: true } };
  assert.equal(pinEngineDrive(f.state, f.body, 0.1), 0.92);
  f.state.simTime = 4;
  assert.equal(pinEngineDrive(f.state, f.body, 0.1), 0.1);
  assert.equal(JSON.stringify(f.body), before);
  f.fx.dispose();
});

test('P6 release removes the stake light and leaves nothing behind', () => {
  const f = fixture();
  f.fx.staked({ targetId: 7, pos: { ...f.body.pos }, endAt: 4 }, f.state);
  f.fx.stakeReleased({ targetId: 7, pos: { ...f.body.pos } }, f.state);
  assert.equal(f.lights.size, 0);
  assert.equal(f.fx.activeStakes.size, 0);
  assert.equal(f.fx.sheets.highWater, 0);
  f.fx.dispose();
});
