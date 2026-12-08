import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { resolveVfxAccessibilityProfile } from '../src/render/vfxAccessibility.js';
import { buildFireBrazierVisual, updateFireBrazierVisuals } from '../src/render/vfx/hazardFireVfx.js';

test('the one gate reads the keys the Settings screen writes', () => {
  const rows = [
    [{}, false, false],
    [{ video: { motionReduce: true } }, true, false],
    [{ accessibility: { flashReduce: true } }, false, true],
    [{ video: { motionReduce: true }, accessibility: { flashReduce: true } }, true, true],
    [{ accessibility: { reducedMotion: true, reduceMotion: true } }, false, false],
  ];
  for (const [settings, motionReduced, flashReduced] of rows) {
    const p = resolveVfxAccessibilityProfile(settings);
    assert.equal(p.motionReduced, motionReduced, JSON.stringify(settings));
    assert.equal(p.flashReduced, flashReduced, JSON.stringify(settings));
  }
});

function flameTimeAfter(a11y) {
  const entity = { id: 901, type: 'prop', radius: 24, pos: { x: 0, z: 0 }, data: { hazardTotem: 'fire' } };
  const root = buildFireBrazierVisual(entity);
  const scene = new THREE.Scene();
  scene.add(root);
  const host = { scene, bus: createBus(), state: { tick: 6 }, _frameMembrane: { origin: { x: 0, z: 0 } } };
  updateFireBrazierVisuals(host, 0.1, 1 / 60, a11y);
  updateFireBrazierVisuals(host, 0.4, 1 / 60, a11y);
  const t = root.userData.hazardFire.flameTime;
  root.userData.disposeOwned();
  return t;
}

test('reduce-flashing keeps the flames moving; reduce-motion stills them', () => {
  assert.equal(flameTimeAfter({ reducedFlash: true }), 0.4);
  assert.equal(flameTimeAfter({}), 0.4);
  assert.equal(flameTimeAfter({ reducedMotion: true }), 0);
});

test('no private accessibility copies remain in the six consumers', () => {
  for (const f of [
    'src/render/actionVfx.js', 'src/render/forceLanguage/emergentPrimitivePools.js',
    'src/render/forceLanguage/fieldForcePresentation.js', 'src/render/vfx/bombDetonationVfx.js',
    'src/render/vfx/statusMatterVfx.js', 'src/render/vfx/stationOperationVfx.js',
  ]) {
    const src = readFileSync(f, 'utf8');
    assert.ok(!src.includes('?.motionReduce||'), f);
    assert.ok(!src.includes('a11y?.reducedFlash'), f);
    assert.ok(!src.includes('reduceMotion'), f);
    assert.ok(src.includes('resolveVfxAccessibilityProfile'), f);
  }
});
