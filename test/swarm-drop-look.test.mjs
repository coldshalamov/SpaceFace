import test from 'node:test';
import assert from 'node:assert/strict';
import { createVisualFactory, invalidateVisualFactoryCaches, setFactoryPresentationNow } from '../src/render/visualFactory.js';
import { SWARM_DROP_DEFS } from '../src/data/swarmDrops.js';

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
  assert.ok(Math.abs(body.geometry.boundingBox.max.x - .69) < 1e-5);

  const shell = body.material[0];
  assert.equal(shell.color.getHexString(), '49443d', 'the casing catches light on the deck');
  assert.equal(shell.metalness, 0.8);
  assert.equal(shell.roughness, 0.35);
  assert.equal(shell.emissiveIntensity, 0, 'the metal body never glows');
  assert.equal(body.material.length, 2);

  const lens = root.userData.lensMaterial;
  assert.equal(body.material[1], lens, 'only the recessed lens owns the drop hue');
  assert.equal(lens.emissive.getHexString(), '9fe8ff', 'Free Forge uses the cyan forge hue');
});

test('all eight cartridges show a different recessed symbol and a colour window on every side', () => {
  const factory = createVisualFactory();
  const faces = new Set();
  for (const { id } of SWARM_DROP_DEFS) {
    const geometry = factory.build(drop(id)).userData.gem.geometry;
    assert.equal(factory.build(drop(id, 8)).userData.gem.geometry.id, geometry.id, id);
    const { groups, index, attributes: { position, normal } } = geometry;
    assert.deepEqual(groups.map(g => g.materialIndex), [0,1]);
    assert.equal(groups[0].start, 0);
    assert.equal(groups[1].start, groups[0].count);
    assert.equal(groups[1].start + groups[1].count, index.count);
    assert.ok(index.count <= 180 * 3);
    const face = [], sides = new Set();
    let area = 0;
    for (let i=groups[1].start; i<index.count; i+=3) {
      const a = index.getX(i), b = index.getX(i+1), c = index.getX(i+2);
      if (position.getY(a) < .1) {
        sides.add([normal.getX(a), normal.getZ(a)].join(','));
        assert.ok(position.getX(a)*normal.getX(a) + position.getZ(a)*normal.getZ(a) > .56);
        continue;
      }
      for (const v of [a,b,c]) {
        const x = position.getX(v), z = position.getZ(v);
        assert.ok(normal.getY(v) > .99 && position.getY(v) > .195 && position.getY(v) < .25, id);
        assert.ok(Math.abs(x)+Math.abs(z) < .79 && Math.abs(z) < .47, 'inside the bevel');
        face.push(x,z);
      }
      area += ((position.getZ(b)-position.getZ(a))*(position.getX(c)-position.getX(a))
        - (position.getX(b)-position.getX(a))*(position.getZ(c)-position.getZ(a))) / 2;
    }
    assert.ok(area > .25 && area < .5, id);
    assert.equal(sides.size, 4);
    faces.add(face.join(','));
  }
  assert.equal(faces.size, 8);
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
