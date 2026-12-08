import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PowerFx, createPowerFxPrecompileGroup } from '../src/render/vfx/kit/powerFx.js';
import { PIN_COLOR, PIN_LANDING_LIGHT_SECONDS, PIN_WHIP_SECONDS, pinEngineDrive } from '../src/render/vfx/kit/powerPinBomb.js';
import { SHEET_KIND } from '../src/render/vfx/kit/forceSheets.js';
import { SPARK_SHAPE } from '../src/render/vfx/kit/sparkPoolAdapter.js';
import { beforeEach, afterEach } from 'node:test';
import { publishSparkPool, unpublishSparkPool } from './sparkPoolHarness.mjs';

// F4-VFX: the powers kit rides the shared particle pool now — publish one per test,
// exactly as the vfx owner does at boot, and drop it after so suites never leak.
beforeEach(() => { publishSparkPool(); });
afterEach(() => { unpublishSparkPool(); });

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
  // F4-VFX: the spark mesh left both scenes — it is scene-resident in the shared pool from boot
  // and compiles with the other pool families, so only the sheets and shells programs count here.
  assert.equal(mockRenderer.compile(f.scene), 2);
  // Scan before the precompile warm: the one shared pool means the warm's shove emissions
  // land in the same family — the pin rule scans pin's own records.
  for (let i = 0; i < f.fx.sparks.highWater; i++) assert.notEqual(f.fx.sparks.arrays[3][i * 4 + 3], SPARK_SHAPE.GLOW);
  assert.equal(mockRenderer.compile(createPowerFxPrecompileGroup()), 3);
  assert.equal(JSON.stringify(f.body), before);
  assert.equal(PIN_COLOR, '#9ff7ff');
  const last = Math.max(...Array.from({ length: f.fx.sparks.highWater }, (_, i) => f.fx.sparks.arrays[0][i * 4 + 3]));
  assert.ok(Math.abs(last - 0.1) < 1e-6, 'the bolt terminates on the authoritative arrival tick');
  f.fx.dispose();
});

test('P6 Pin has one source light, a compact spike and a taut cable even at zero body displacement', () => {
  const f = fixture();
  f.fx.staked({ targetId: 7, pos: { ...f.body.pos }, endAt: 4 }, f.state);
  f.state.massSeedStakes.list = [{ targetId: 7, pos: { ...f.body.pos }, started: true, endAt: 4 }];
  advance(f, 1);
  assert.equal(f.lights.size, 1);
  assert.equal(f.lights.get('pin:7').color, PIN_COLOR);
  assert.equal(PIN_LANDING_LIGHT_SECONDS, 0.1);
  const initial = f.lights.get('pin:7').intensity;
  const [, B, C, D] = f.fx.sheets.arrays;
  let cables = 0, spikes = 0;
  for (let i = 0; i < f.fx.sheets.sustainedCursor; i++) {
    const o = i * 4;
    if (D[o + 3] === SHEET_KIND.TENSION_CABLE) {
      cables++; assert.equal(C[o + 2], 0, 'the held cable does not sag or crackle away from its endpoints');
      assert.ok(Math.hypot(B[o] - f.fx.sheets.arrays[0][o], B[o + 2] - f.fx.sheets.arrays[0][o + 2]) > 0);
    }
    if (D[o + 3] === SHEET_KIND.CLAMP_VANE) { spikes++; assert.ok(C[o] <= 10); }
  }
  assert.equal(cables, 1); assert.equal(spikes, 1);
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

test('P6 release removes the stake light and whips the existing cable for exactly 0.2 s', () => {
  const f = fixture();
  f.fx.staked({ targetId: 7, pos: { ...f.body.pos }, endAt: 4 }, f.state);
  f.fx.stakeReleased({ targetId: 7, pos: { ...f.body.pos } }, f.state);
  assert.equal(f.lights.size, 0);
  assert.equal(f.fx.activeStakes.size, 0);
  const [, B, , D] = f.fx.sheets.arrays;
  let whips = 0;
  for (let i = 0; i < f.fx.sheets.capacity; i++) if (D[i * 4 + 3] === SHEET_KIND.TENSION_CABLE && B[i * 4 + 3] > 0) {
    assert.ok(Math.abs(B[i * 4 + 3] - PIN_WHIP_SECONDS) < 1e-6); whips++;
  }
  assert.equal(whips, 1);
  f.fx.dispose();
});
