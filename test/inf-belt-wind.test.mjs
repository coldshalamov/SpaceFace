// inf-belt-wind — the belt has weather, and the weather says where you are.
//
// The player story: sitting still in a belt, the near-field dust used to hang dead in the
// vacuum — it only moved when YOU moved (camera parallax) or when a chip spun in place. Now
// the drift sheet rides a slow wind keyed to the sector's own palette class: the inhabited
// core breathes a near-still drift, the belts run a brisk dusty flow, the fringe pulls cold,
// and the anomaly shears fast on a wrong-heading vector. Each grain carries its own phase so
// the sheet shears instead of marching in lockstep, and reduced motion freezes the weather
// clock (the sheet stays on screen — animation, not membership).
//
// These tests pin the pure decision layer in src/render/sectorWind.js — the same formulas the
// drift-band shader subtracts inside its wrap (see parallaxLayers.js configureParallaxBandGpuMotion).
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { fallbackSectorWind, lerpedWindUniforms, resolveSectorWind } from '../src/render/sectorWind.js';
import * as parallaxLayers from '../src/render/parallaxLayers.js';

// Palette-class lookalikes carrying the authored tint identities the renderer resolves.
const CORE = { nebulaTint: 0x2450a0, dust: 0x8ec0e8 };
const BELT = { nebulaTint: 0x8a4a1e, dust: 0xc0793d };
const FRINGE = { nebulaTint: 0x8a1e1e, dust: 0xc15032 };
const ANOMALY = { nebulaTint: 0x5a1e8a, dust: 0x79ffc8 };
const VISCERA = { nebulaTint: 0x2a0810, dust: 0x8a4038 };

test('every authored sky has its own wind — direction and strength say where you are', () => {
  const winds = [CORE, BELT, FRINGE, ANOMALY, VISCERA].map(resolveSectorWind);
  for (const wind of winds) {
    assert.ok(Number.isFinite(wind.dirX) && Number.isFinite(wind.dirZ), 'wind direction is finite');
    assert.ok(Math.abs(Math.hypot(wind.dirX, wind.dirZ) - 1) < 1e-6, 'wind direction is a unit vector');
    assert.ok(wind.speedWuPerS > 0 && wind.speedWuPerS < 30, 'wind speed is a plausible dust wind');
  }
  const directions = new Set(winds.map((w) => `${w.dirX.toFixed(3)},${w.dirZ.toFixed(3)}`));
  assert.equal(directions.size, winds.length, 'no two skies share the same wind heading');
  const core = resolveSectorWind(CORE);
  const belt = resolveSectorWind(BELT);
  const anomaly = resolveSectorWind(ANOMALY);
  const viscera = resolveSectorWind(VISCERA);
  assert.ok(belt.speedWuPerS > core.speedWuPerS * 2, 'the belt runs visibly brisker weather than the core');
  assert.ok(anomaly.speedWuPerS > belt.speedWuPerS, 'the anomaly shears fastest — wrong-heading weather');
  assert.ok(viscera.speedWuPerS < core.speedWuPerS, 'the wet interior is near-still');
});

test('an unlisted palette still gets deterministic weather, and a null palette never explodes', () => {
  const odd = { nebulaTint: 0x123456, dust: 0x654321 };
  const a = resolveSectorWind(odd);
  const b = resolveSectorWind({ nebulaTint: 0x123456 });
  assert.deepEqual(a, b, 'the fallback hashes only the authored tint, not extra fields');
  assert.notDeepEqual(resolveSectorWind({ nebulaTint: 0x123457 }), a, 'a different sky gets different weather');
  const none = resolveSectorWind(null);
  assert.ok(Number.isFinite(none.speedWuPerS) && Number.isFinite(none.dirX), 'null palette reads the deterministic fallback');
  // The raw fallback carries {angle, speed}; the resolver carries the unit vector form. Same hash.
  const raw = fallbackSectorWind(null);
  assert.ok(Math.abs(none.speedWuPerS - raw.speed) < 1e-9, 'resolver speed is the fallback speed');
  assert.ok(Math.abs(none.dirX - Math.cos(raw.angle)) < 1e-9, 'resolver direction is the fallback angle');
});

test('a sector hand-off swings the weather on the short arc and settles on the new sky', () => {
  const core = resolveSectorWind(CORE);
  const belt = resolveSectorWind(BELT);
  const start = lerpedWindUniforms(core, belt, 0);
  assert.ok(Math.abs(start.speedWuPerS - core.speedWuPerS) < 1e-9, 't=0 is the outgoing wind');
  const end = lerpedWindUniforms(core, belt, 1);
  assert.ok(Math.abs(end.speedWuPerS - belt.speedWuPerS) < 1e-9, 't=1 is the incoming wind');
  const mid = lerpedWindUniforms(core, belt, 0.5);
  assert.ok(mid.speedWuPerS > core.speedWuPerS && mid.speedWuPerS < belt.speedWuPerS,
    'the hand-off eases through intermediate strength');
  // Short arc: the anomaly->core heading delta must take the short way round, not spin 300 deg.
  const anomaly = resolveSectorWind(ANOMALY);
  const swing = lerpedWindUniforms(anomaly, core, 0.5);
  const fromAngle = Math.atan2(anomaly.dirZ, anomaly.dirX);
  const toAngle = Math.atan2(core.dirZ, core.dirX);
  let shortDelta = toAngle - fromAngle;
  while (shortDelta > Math.PI) shortDelta -= Math.PI * 2;
  while (shortDelta < -Math.PI) shortDelta += Math.PI * 2;
  const midAngle = Math.atan2(swing.z, swing.x);
  let walked = midAngle - fromAngle;
  while (walked > Math.PI) walked -= Math.PI * 2;
  while (walked < -Math.PI) walked += Math.PI * 2;
  assert.ok(Math.sign(walked) === Math.sign(shortDelta) || Math.abs(walked) < 1e-6,
    'the hand-off walks the short way around the compass');
});

// --- Drift-band wiring (mirrors the mid-debris GPU animation test's fail-closed approach). ---

function installCanvasStub() {
  const gradient = { addColorStop() {} };
  const context = {
    fillStyle: null,
    globalCompositeOperation: 'source-over',
    clearRect() {},
    createRadialGradient() { return gradient; },
    createLinearGradient() { return gradient; },
    fillRect() {},
    getImageData() { return { data: new Uint8ClampedArray(4) }; },
    putImageData() {},
    drawImage() {},
  };
  globalThis.document = globalThis.document || {};
  globalThis.document.createElement = globalThis.document.createElement || ((tag) => (
    tag === 'canvas' ? { width: 0, height: 0, getContext: () => context } : {}
  ));
}
installCanvasStub();

function makeState(video, palette) {
  return {
    settings: { video },
    render: { sectorPalette: palette },
    camera: { focus: { x: 320, y: 0, z: -180 } },
    playerId: 1,
    entities: new Map(),
  };
}

function findDriftMesh(stack) {
  for (const group of stack.groups) {
    if (group.userData.layer !== 'driftSheet') continue;
    const mesh = group.children.find((child) => child && child.isInstancedMesh);
    if (mesh) return mesh;
  }
  return null;
}

test('only the drift sheet carries the wind: attribute, uniforms, shader terms, and its own program key', () => {
  const scene = new THREE.Scene();
  const state = makeState({ particleQuality: 'medium', motionReduce: false }, BELT);
  const stack = parallaxLayers.init(scene, state, null, BELT);
  try {
    const drift = findDriftMesh(stack);
    assert.ok(drift, 'the drift sheet exists');
    const wind = drift.material.userData.spacefaceParallaxDriftWind;
    assert.ok(wind, 'the drift material exposes the wind contract');
    const phase = drift.geometry.getAttribute('aParallaxWindPhase');
    assert.equal(phase.count, drift.count, 'every grain carries its shear phase');
    for (let i = 0; i < phase.count; i++) {
      assert.ok(phase.array[i] >= 0 && phase.array[i] < 1, 'shear phases live in [0,1)');
    }
    const shader = {
      uniforms: {},
      vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n#include <project_vertex>\n}',
      fragmentShader: 'void main() {}',
    };
    drift.material.onBeforeCompile(shader, {});
    assert.equal(shader.uniforms.uParallaxWindTravel, wind.uniforms.travel);
    assert.match(shader.vertexShader, /attribute float aParallaxWindPhase;/);
    assert.match(shader.vertexShader, /uParallaxWindTravel \* \(0\.6 \+ 0\.8 \* aParallaxWindPhase\)/,
      'the wrap subtracts the staggered wind drift');
    assert.match(shader.vertexShader, /sfParallaxBaseCenter -= sfParallaxWindDrift;/);
    assert.match(shader.vertexShader, /sfParallaxDelta = sfParallaxWrappedCenter - instanceMatrix\[3\]\.xz;/,
      'subtract the original instance centre so wind still moves a grain between seams');
    assert.match(drift.material.customProgramCacheKey(), /drift-wind-v2/,
      'the drift sheet carries its own wind program key');
    // No other band carries weather: the geology chips stay put.
    for (const group of stack.groups) {
      if (group.userData.layer === 'driftSheet') continue;
      const mesh = group.children.find((child) => child && child.isInstancedMesh);
      assert.ok(mesh, 'every band exposes its instanced mesh');
      assert.ok(!mesh.geometry.getAttribute('aParallaxWindPhase'),
        `${group.userData.layer} is geology, not weather — no wind attribute`);
      assert.equal(mesh.material.userData.spacefaceParallaxDriftWind, undefined);
    }
  } finally {
    parallaxLayers.dispose();
  }
});

test('a late wind change only affects new travel and reduced motion freezes the sheet through a handoff', () => {
  const scene = new THREE.Scene();
  const state = makeState({ particleQuality: 'medium', motionReduce: false }, BELT);
  const stack = parallaxLayers.init(scene, state, null, BELT);
  try {
    const drift = findDriftMesh(stack);
    const travel = drift.material.userData.spacefaceParallaxDriftWind.uniforms.travel.value;
    const belt = resolveSectorWind(BELT);
    const core = resolveSectorWind(CORE);
    const dt = 0.1;
    const beltVelocity = new THREE.Vector2(belt.dirX, belt.dirZ).multiplyScalar(belt.speedWuPerS);
    parallaxLayers.update(dt);
    assert.ok(travel.distanceTo(beltVelocity.clone().multiplyScalar(dt)) < 1e-9, 'initial sky has wind immediately');
    travel.copy(beltVelocity).multiplyScalar(3600);
    const start = travel.clone();
    state.render.sectorPalette = CORE;
    parallaxLayers.update(dt);
    assert.ok(travel.distanceTo(start) > dt * core.speedWuPerS && travel.distanceTo(start) < dt * belt.speedWuPerS,
      'the first transitional step eases between winds without redirecting the previous hour');
    state.settings.video.motionReduce = true;
    const frozen = travel.clone();
    for (let i = 0; i < 16; i++) parallaxLayers.update(dt);
    assert.deepEqual(travel, frozen);
    state.settings.video.motionReduce = false;
    parallaxLayers.update(dt);
    const expected = frozen.addScaledVector(new THREE.Vector2(core.dirX, core.dirZ), dt * core.speedWuPerS);
    assert.ok(travel.distanceTo(expected) < 1e-9, 'resumes with one step in the new wind');
  } finally {
    parallaxLayers.dispose();
  }
});

test('the drift draw follows signed wind shear across tile wraps, camera motion and origin rebases', () => {
  const state = makeState({ particleQuality: 'medium' }, BELT);
  const eye = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 1500);
  state.camera.obj = eye;
  state.world = { frameOrigin: { x: 0, z: 0 } };
  const origin = state.world.frameOrigin;
  const stack = parallaxLayers.init(new THREE.Scene(), state, null, BELT);
  try {
    const drift = findDriftMesh(stack);
    const { tile, factor } = parallaxLayers.PARALLAX_BANDS.drift;
    const travel = drift.material.userData.spacefaceParallaxDriftWind.uniforms.travel.value;
    const phase = drift.geometry.getAttribute('aParallaxWindPhase');
    const matrix = drift.instanceMatrix;
    const last = matrix.count - 1;
    const shear = 0.6 + 0.8 * phase.getX(last);
    const versions = [matrix.version, phase.version, drift.instanceColor.version];
    const focusAt = x => {
      state.camera.focus = { x, y: 0, z: 0 };
      eye.position.set(x, 240, -0.001);
      eye.lookAt(x, 0, 0);
      parallaxLayers.update(0);
    };
    for (const period of [tile, -tile]) {
      // Aim at the last grain after several positive and negative tile crossings.
      travel.set(4 * period, -3 * period);
      origin.x = (matrix.array[last * 16 + 12] - travel.x * shear - 2 * period) / factor;
      origin.z = (matrix.array[last * 16 + 14] - travel.y * shear + 3 * period) / factor;
      focusAt(0);
      assert.equal(drift.count, matrix.count);
      focusAt(680);
      assert.ok(drift.count < matrix.count, 'moving past that grain trims the draw');
      assert.equal(drift.visible, drift.count !== 0);
      origin.x -= 680;
      focusAt(680);
      assert.equal(drift.count, matrix.count, 'same world focus restores the whole prefix');
      assert.ok(drift.visible);
    }
    // Put the last grain one unit outside a narrow view. Its stretched bounds
    // must still be submitted at speed, even immediately after a hidden frame.
    travel.set(0, 0);
    origin.x = (matrix.array[last * 16 + 12] - 11) / factor;
    origin.z = matrix.array[last * 16 + 14] / factor;
    const narrow = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 1500);
    narrow.position.set(0, 240, 0);
    narrow.up.set(0, 0, -1);
    narrow.lookAt(0, 0, 0);
    state.camera.obj = narrow;
    state.camera.focus = { x: 0, y: 0, z: 0 };
    state.entities.set(1, { vel: { x: 100, z: 0 }, maxSpeed: 64 });
    state.settings.video.motionReduce = true;
    parallaxLayers.update(0);
    assert.equal(drift.visible, false);
    state.settings.video.motionReduce = false;
    parallaxLayers.update(0);
    assert.ok(drift.visible);
    assert.equal(drift.count, matrix.count);
    assert.deepEqual([matrix.version, phase.version, drift.instanceColor.version], versions);
  } finally {
    parallaxLayers.dispose();
  }
});
