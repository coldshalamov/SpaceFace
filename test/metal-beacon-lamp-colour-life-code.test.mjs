// metal-beacon-lamp-colour-life-code: hazard beacons double-pulse with an unlit gap,
// the safe state is steady, and neither consumes a real light per lamp.
// Fed through the live producers: resolveBeaconLampPlan and BeaconLampLayer
// (the layer vfx.js drives every frame), plus installLampBus for authored lamps.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  BEACON_LAMP_COLORS, BEACON_LAMP_WARN_S, BEACON_RUNNING_FLOOR, BEACON_SAFE_STEADY_GLOW,
  BeaconLampLayer, resolveBeaconLampPlan,
} from '../src/render/beaconLampLife.js';
import {
  BEACON_HAZARD_LAMP_CHANNEL, BEACON_HAZARD_LAMP_CHANNEL_ID,
  beaconHazardLampGain, installLampBus,
} from '../src/render/lampBus.js';

const NOW = 995;
function buoy(overrides = {}) {
  return {
    id: 'beacon-1', type: 'beacon', alive: true, pos: { x: 120, z: -60 }, radius: 5,
    data: { storyPropKind: 'claim_beacon', expireAt: NOW + 30 },
    view: { root: null }, ...overrides,
  };
}
const hazard = () => buoy({ data: { storyPropKind: 'claim_beacon', expireAt: NOW + BEACON_LAMP_WARN_S - 0.5 } });

function sample(entity, from, to, reduced = false) {
  const out = [];
  for (let t = from; t <= to; t += 0.005) out.push(resolveBeaconLampPlan(entity, t, reduced, {}).glow01);
  return out;
}
function countPeaks(values, threshold = 0.5) {
  let peaks = 0; let hot = false;
  for (const v of values) { if (v > threshold && !hot) peaks++; hot = v > threshold; }
  return peaks;
}

test('hazard warning: recognisable double pulse with a genuinely unlit gap', () => {
  const values = sample(hazard(), NOW, NOW + 3);
  for (const v of values) assert.ok(v >= 0 && v <= 1);
  assert.ok(countPeaks(values) >= 5, `two flashes per period (saw ${countPeaks(values)})`);
  assert.ok(Math.min(...values) < 0.02, 'the gap between warnings is unlit, not a dim floor');
  let longestGap = 0; let gap = 0;
  for (const v of values) { gap = v < 0.02 ? gap + 0.005 : 0; longestGap = Math.max(longestGap, gap); }
  assert.ok(longestGap >= 0.25, `unlit gap is a readable pause (saw ${longestGap.toFixed(2)}s)`);
  const plan = resolveBeaconLampPlan(hazard(), NOW, false, {});
  assert.equal(plan.mode, 'warn');
  assert.equal(plan.colorHex, BEACON_LAMP_COLORS.warn);
});

test('safe state is steady and greyscale-distinct from the hazard pulse', () => {
  const safe = sample(buoy(), NOW, NOW + 5);
  assert.ok(safe.every((v) => v === BEACON_SAFE_STEADY_GLOW), 'working claim beacon holds one steady level');
  const plan = resolveBeaconLampPlan(buoy(), NOW, false, {});
  assert.equal(plan.mode, 'working');
  assert.equal(plan.colorHex, BEACON_LAMP_COLORS.working);
  assert.notEqual(plan.colorHex, BEACON_LAMP_COLORS.warn);
  const haz = sample(hazard(), NOW, NOW + 3);
  const mean = haz.reduce((a, b) => a + b, 0) / haz.length;
  assert.ok(mean < BEACON_SAFE_STEADY_GLOW - 0.2, 'in greyscale the flashing lamp averages well below the steady safe lamp');
  assert.ok(Math.max(...haz) - Math.min(...haz) > 0.9, 'hazard swings dark-to-full; safe does not move');
});

test('reduced motion stretches the hazard pulse but never silences it', () => {
  const full = sample(hazard(), NOW, NOW + 10);
  const reduced = sample(hazard(), NOW, NOW + 10, true);
  assert.ok(countPeaks(reduced) >= 4 && countPeaks(reduced) < countPeaks(full) / 2);
  assert.ok(Math.max(...reduced) > 0.8 && Math.min(...reduced) < 0.02);
});

test('unchanged default path: permanent buoy still breathes, non-beacons carry no lamp', () => {
  const lane = buoy({ data: {} });
  let min = 2; let max = 0;
  for (let t = 0; t < 12; t += 0.05) {
    const plan = resolveBeaconLampPlan(lane, t, false, {});
    assert.equal(plan.mode, 'running');
    assert.equal(plan.colorHex, BEACON_LAMP_COLORS.running);
    min = Math.min(min, plan.glow01); max = Math.max(max, plan.glow01);
  }
  assert.ok(min >= BEACON_RUNNING_FLOOR - 1e-9 && max - min > 0.2, 'running light unchanged: breathing, never dark');
  const out = {};
  assert.equal(resolveBeaconLampPlan(null, NOW, false, out).live, false);
  assert.equal(resolveBeaconLampPlan(buoy({ alive: false }), NOW, false, out).live, false);
  assert.equal(resolveBeaconLampPlan(buoy({ type: 'mine' }), NOW, false, out).live, false);
  assert.equal(resolveBeaconLampPlan(buoy({ pos: { x: NaN, z: 0 } }), NOW, false, out).live, false);
});

test('the hazard pattern is owned by the lamp bus, for authored lamps too', () => {
  const c = BEACON_HAZARD_LAMP_CHANNEL;
  assert.equal(c.floor, 0, 'hazard floor is zero: the unlit gap is contractual');
  assert.ok(c.tapAmp > 0 && c.tapAt > 0 && c.tapAt < c.period, 'second tap inside the cycle: a double pulse');
  assert.equal((2 / c.period) <= 3, true, 'two flashes per second stays under the 3 Hz ceiling');
  const values = [];
  for (let t = 0; t < 3; t += 0.005) values.push(beaconHazardLampGain(t, 0.2));
  assert.ok(countPeaks(values) >= 5 && Math.min(...values) < 0.02);

  const material = new THREE.MeshStandardMaterial({ emissive: new THREE.Color('#ff8a4a') });
  assert.equal(installLampBus(material, BEACON_HAZARD_LAMP_CHANNEL_ID), true);
  assert.equal(material.userData.spacefaceLampChannel, BEACON_HAZARD_LAMP_CHANNEL_ID);
  const lib = THREE.ShaderLib.standard;
  const shader = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: {} };
  material.onBeforeCompile(shader, {});
  const shape = shader.uniforms.sfLampShape.value;
  assert.deepEqual([shape.x, shape.y, shape.z], [c.period, c.floor, c.steady]);
  assert.deepEqual(
    [shader.uniforms.sfLampFlash.value.z, shader.uniforms.sfLampFlash.value.w], [c.tapAt, c.tapAmp],
    'the GPU envelope carries the same double tap as the JS mirror');
});

test('live layer: beads only — no real light is consumed per beacon lamp', () => {
  const layer = new BeaconLampLayer();
  try {
    const root = new THREE.Group();
    const warnBeacon = hazard();
    warnBeacon.view = { root };
    const safeRoot = new THREE.Group();
    const safeBeacon = buoy({ id: 'beacon-safe' });
    safeBeacon.view = { root: safeRoot };

    // Find a hazard peak through the same plan the layer draws from.
    let peakT = NOW;
    for (let t = NOW; t < NOW + 1; t += 0.01) {
      if (resolveBeaconLampPlan(warnBeacon, t, false, {}).glow01 > 0.9) { peakT = t; break; }
    }
    layer.update([warnBeacon, safeBeacon], peakT, false);
    const warnSlot = layer.slots.get(warnBeacon.id);
    const safeSlot = layer.slots.get(safeBeacon.id);
    assert.ok(warnSlot && safeSlot);
    assert.ok(warnSlot.material.opacity > 0.8, 'hazard bead flares at the tap');
    assert.equal(warnSlot.material.color.getHex(), BEACON_LAMP_COLORS.warn);
    assert.equal(safeSlot.material.opacity, BEACON_SAFE_STEADY_GLOW * 0.95);
    assert.equal(safeSlot.material.color.getHex(), BEACON_LAMP_COLORS.working);

    // Half a period later the hazard bead is in its unlit gap; the safe bead is unchanged.
    layer.update([warnBeacon, safeBeacon], peakT + 0.65, false);
    assert.ok(layer.slots.get(warnBeacon.id).material.opacity < 0.05, 'hazard bead goes dark in the gap');
    assert.equal(layer.slots.get(safeBeacon.id).material.opacity, BEACON_SAFE_STEADY_GLOW * 0.95);

    let pointLights = 0; let meshes = 0;
    root.traverse((o) => { if (o.isPointLight) pointLights++; if (o.isMesh) meshes++; });
    safeRoot.traverse((o) => { if (o.isPointLight) pointLights++; });
    assert.equal(pointLights, 0, 'beacon lamps never consume a pooled PointLight');
    assert.equal(meshes, 1, 'one bead mesh per beacon, the existing presentation');
  } finally { layer.dispose(); }
});
