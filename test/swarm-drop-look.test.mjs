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
  assert.equal(body.geometry.groups.length, 4, 'hex slab, lens and two clamps');
  const triangles = (body.geometry.index ? body.geometry.index.count : body.geometry.attributes.position.count) / 3;
  assert.ok(triangles < 200, `cartridge stays under 200 triangles, got ${triangles}`);

  const shell = body.material[0];
  assert.equal(shell.color.getHexString(), '3a3530');
  assert.equal(shell.metalness, 0.8);
  assert.equal(shell.roughness, 0.35);
  assert.equal(shell.emissiveIntensity, 0, 'the metal body never glows');
  assert.equal(body.material[2], shell, 'both clamps share the dark metal');
  assert.equal(body.material[3], shell, 'both clamps share the dark metal');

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
