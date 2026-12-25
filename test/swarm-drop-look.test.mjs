import test from 'node:test';
import assert from 'node:assert/strict';
import { createVisualFactory, invalidateVisualFactoryCaches, setFactoryPresentationNow } from '../src/render/visualFactory.js';

globalThis.__SF_VISUAL_FACTORY_THROW__ = true;
test.afterEach(() => {
  setFactoryPresentationNow(null);
  invalidateVisualFactoryCaches();
});

const drop = (dropId = 'free_forge', id = 7) => ({
  id, alive: true, type: 'pickup', radius: 5, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
  data: { kind: 'swarm_drop', dropId, swarmDrop: true, amount: 1 },
});

test('Swarm drops are merged dark-metal cartridges with only the lens emissive', () => {
  const root = createVisualFactory().build(drop());
  const body = root.userData.gem;
  assert.equal(body.name, 'SwarmDropCartridge');
  assert.equal(body.scale.x, 7, 'visual scale is 1.4× the collect-radius scale');
  assert.ok(Array.isArray(body.material), 'one merged cartridge uses material groups');
  const { groups, index, attributes } = body.geometry;
  assert.deepEqual(groups, [
    { start: 0, count: 48 * 3, materialIndex: 0 },
    { start: 48 * 3, count: 72 * 3, materialIndex: 1 },
  ], 'one metal draw for the hex slab and clamps, then the recessed lens');
  assert.equal(index.count, 120 * 3);
  // The shell spans both clamp tips, while the raised lens stays in its recess.
  const xAt = i => attributes.position.getX(index.getX(i));
  const shellX = Array.from({ length: groups[0].count }, (_, i) => xAt(i));
  // Clamp tips are authored at ±(0.61 + 0.16/2) = ±0.69 (visualFactory swarmDropCartridgeGeometry);
  // the earlier ±0.77 bound added the full clamp width and was never true of the geometry.
  assert.ok(Math.min(...shellX) < -0.68 && Math.max(...shellX) > 0.68);
  for (let i = groups[1].start; i < index.count; i++) {
    assert.ok(Math.abs(xAt(i)) < 0.421 && attributes.position.getY(index.getX(i)) > 0.17);
  }

  const shell = body.material[0];
  assert.equal(shell.color.getHexString(), '3a3530');
  assert.equal(shell.metalness, 0.8);
  assert.equal(shell.roughness, 0.35);
  assert.equal(shell.emissiveIntensity, 0, 'the metal body never glows');
  assert.equal(body.material.length, 2);

  const lens = root.userData.lensMaterial;
  assert.equal(body.material[1], lens, 'only the recessed lens owns the drop hue');
  assert.equal(lens.emissive.getHexString(), '9fe8ff', 'Free Forge uses the cyan forge hue');
});

test('Swarm drop lens pulse is ±30 percent and flattened for reduced flash', () => {
  const root = createVisualFactory().build(drop('magnet', 8));
  const body = root.userData.gem;
  const lens = root.userData.lensMaterial;
  const intensityAt = (time, reduced = false) => {
    root.userData.pickupFlashReduced = reduced;
    root.userData.swarmDropMotionReduced = reduced;
    setFactoryPresentationNow(time);
    body.onBeforeRender();
    return lens.emissiveIntensity;
  };
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < 200; i++) {
    const value = intensityAt(i / 30);
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  assert.ok(min >= 1.25 && min <= 1.27, `pulse floor ${min}`);
  assert.ok(max >= 2.33 && max <= 2.35, `pulse ceiling ${max}`);
  assert.equal(intensityAt(2.5, true), 1.8);
  assert.equal(intensityAt(3.5, true), 1.8, 'reduced flash holds the lens flat');
});
