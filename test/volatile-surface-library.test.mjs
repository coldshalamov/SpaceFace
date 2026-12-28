import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { createVisualFactory, invalidateVisualFactoryCaches } from '../src/render/visualFactory.js';
import { getReadyVolatileSurface, preloadVolatileSurface, VOLATILE_SURFACE_URL } from '../src/render/volatileSurfaceLibrary.js';

function assertBottleHardware(shell, cage, expected) {
  assert.ok(shell.geometry.index.count + cage.geometry.index.count <= 1020 * 3,
    'the indexed pressure vessel and all fittings fit the original triangle budget');
  assert.equal(cage.material.vertexColors, true);
  const { position, color } = cage.geometry.attributes;
  const wanted = new THREE.Color(expected);
  const radius = shell.geometry.boundingSphere.radius;
  assert.ok(radius > 0.85, 'the pressure shell fills the cage');
  const straps = [new Set(), new Set(), new Set()];
  const poles = new Set();
  const valve = new Set();
  // Only count indexed vertices proud of the shell. Inspect the diagonal
  // runs away from the strap crossings so the pole caps cannot stand in for a band.
  const indexed = new Set(cage.geometry.index.array);
  for (let i = 0; i < position.count; i++) {
    const p = [position.getX(i), position.getY(i), position.getZ(i)];
    const r = Math.hypot(...p);
    assert.ok(r <= 1 + 1e-6, 'containment geometry stays inside the entity collision envelope');
    if (r <= radius || !indexed.has(i)) continue;
    const painted = Math.abs(color.getX(i) - wanted.r) < 1e-6
      && Math.abs(color.getY(i) - wanted.g) < 1e-6
      && Math.abs(color.getZ(i) - wanted.b) < 1e-6;
    if (painted && p[0] > 0.93 && Math.abs(p[1]) > 0.12) valve.add(Math.sign(p[1]));
    for (let axis = 0; axis < 3; axis++) {
      if (!painted && Math.abs(p[axis]) > 0.92) poles.add(Math.sign(p[axis]) * (axis + 1));
      const u = p[(axis + 1) % 3], v = p[(axis + 2) % 3];
      if (Math.abs(p[axis]) < 0.08 && Math.min(Math.abs(u), Math.abs(v)) > 0.6) {
        assert.equal(painted, axis === 1, 'only the equatorial strap carries the warning paint');
        straps[axis].add(Math.sign(u) * 2 + Math.sign(v));
      }
    }
  }
  assert.deepEqual(straps.map(quadrants => quadrants.size), [4, 4, 4], 'three raised bands wrap the bottle');
  assert.equal(poles.size, 6, 'collars and pads reinforce all six crossings');
  assert.equal(valve.size, 2, 'both ends of the valve handle carry the class color');
}

test('volatile surface bounds and shares retries, then upgrades existing bottles without a new shader', async () => {
  let disposed = 0;
  const failedTexture = new THREE.Texture();
  failedTexture.dispose = () => { disposed++; };
  let failures = 0;
  let releaseFailedRetry;
  let signalFailedRetry;
  const failedRetryScheduled = new Promise((resolve) => { signalFailedRetry = resolve; });
  const failed = preloadVolatileSurface({ initTexture() { throw new Error('upload failed'); } }, {
    loadTexture: async () => { failures++; return failedTexture; },
    retryDelay: () => {
      signalFailedRetry();
      return new Promise((resolve) => { releaseFailedRetry = resolve; });
    },
  });
  assert.equal(preloadVolatileSurface({}), failed, 'concurrent factories share the pending retry');
  await failedRetryScheduled;
  assert.equal(failures, 1, 'the second attempt waits for the retry delay');
  releaseFailedRetry();
  assert.equal(await failed, null);
  assert.equal(failures, 2, 'a failed wave has exactly one retry');
  assert.equal(getReadyVolatileSurface(), null);
  assert.equal(disposed, 2, 'each failed upload releases its decoded texture');

  let resolveTexture;
  let releaseRetry;
  let signalRetry;
  let signalSecondLoad;
  let attempts = 0;
  const retryScheduled = new Promise((resolve) => { signalRetry = resolve; });
  const secondLoadStarted = new Promise((resolve) => { signalSecondLoad = resolve; });
  const loaded = new THREE.Texture();
  const initialized = [];
  const renderer = { initTexture(texture) { initialized.push(texture); } };
  const pending = preloadVolatileSurface(renderer, {
    loadTexture: () => {
      attempts++;
      if (attempts === 1) return Promise.reject(new Error('temporary load failure'));
      signalSecondLoad();
      return new Promise((resolve) => { resolveTexture = resolve; });
    },
    retryDelay: () => {
      signalRetry();
      return new Promise((resolve) => { releaseRetry = resolve; });
    },
  });
  const factory = createVisualFactory({ renderer, readyPackagedBodies: {} });
  const entity = { id: 1, type: 'payload', radius: 3, data: { volatileClass: 'cryogenic' } };
  const oldBottle = factory.build(entity).getObjectByName('VolatilePod_Bottle');
  const oldMaterial = oldBottle.material;
  const oldPlaceholder = oldMaterial.map;
  // An invalidation while loading must not upgrade a retired material.
  invalidateVisualFactoryCaches();
  const bottle = factory.build(entity).getObjectByName('VolatilePod_Bottle');
  const otherBottle = factory.build({ ...entity, id: 2, data: { volatileClass: 'corrosive' } })
    .getObjectByName('VolatilePod_Bottle');
  const placeholder = bottle.material.map;
  const materialVersion = bottle.material.version;
  assert.equal(bottle.material.color.getHex(), 0x898f91, 'the fallback is neutral, not a glowing class color');
  assert.equal(bottle.material.emissiveIntensity, 0);
  assert.equal(otherBottle.material, bottle.material, 'hazard classes share the same pending shell material');
  assert.ok(placeholder?.isDataTexture, 'a white map keeps the map shader variant present');
  await retryScheduled;
  assert.equal(attempts, 1);
  releaseRetry();
  await secondLoadStarted;
  resolveTexture(loaded);
  assert.equal(await pending, loaded);
  await Promise.resolve();
  assert.deepEqual(initialized, [loaded]);
  assert.equal(oldMaterial.map, oldPlaceholder, 'invalidated material stays retired');
  assert.equal(bottle.material.map, loaded, 'the existing shared material receives the warmed texture');
  assert.equal(bottle.material.version, materialVersion, 'swapping an existing map does not request a new shader');
  assert.equal(bottle.material.color.getHex(), 0xffffff);
  assert.equal(bottle.material.emissiveIntensity, 0);
  assert.equal(loaded.colorSpace, THREE.SRGBColorSpace);
  assert.equal(loaded.wrapS, THREE.RepeatWrapping);
  assert.equal(getReadyVolatileSurface(), loaded);

  const classes = [
    ['explosive', 0xffb340], ['corrosive', 0x7dd66a],
    ['superdense', 0xa77dff], ['cryogenic', 0x8fe1fa],
  ];
  const cages = [];
  for (const [klass, expected] of classes) {
    for (const type of ['payload', 'pickup']) {
      const data = { volatileClass: klass };
      const before = JSON.stringify(data);
      const visual = factory.build({ id: `${klass}:${type}`, type, radius: 3, data });
      const shell = visual.getObjectByName('VolatilePod_Bottle');
      const cage = visual.getObjectByName('VolatilePod_ContainmentAndValve');
      assert.equal(visual.children[0], shell, 'pickup motion still owns child zero');
      assert.equal(cage.parent, shell);
      assert.equal(shell.material.map, loaded, 'classes share one surface texture');
      assert.equal(shell.material, bottle.material, 'all hazard classes share one shell material');
      assert.equal(JSON.stringify(data), before, 'render construction does not mutate simulation data');
      shell.geometry.computeBoundingSphere();
      cage.geometry.computeBoundingSphere();
      assert.ok(cage.geometry.boundingSphere.radius <= 1);
      assert.ok(shell.geometry.boundingSphere.radius <= 1);
      assertBottleHardware(shell, cage, expected);
      cages.push(cage);
    }
  }
  assert.equal(cages[0].geometry.getAttribute('position'), cages[2].geometry.getAttribute('position'),
    'class variants share the same geometry buffers');
  assert.notEqual(cages[0].geometry.getAttribute('color'), cages[2].geometry.getAttribute('color'));
  assert.equal(cages[0].geometry.index, cages[2].geometry.index, 'classes share the same topology');
  invalidateVisualFactoryCaches();
});

test('the shipped generated surface matches its provenance', async () => {
  const base = new URL('../assets/ships/release/surfaces/volatile-vessel/', import.meta.url);
  const manifest = JSON.parse(await readFile(new URL('manifest.json', base), 'utf8'));
  const bytes = await readFile(new URL('pressure-shell.webp', base));
  assert.equal(VOLATILE_SURFACE_URL, '/assets/ships/release/surfaces/volatile-vessel/pressure-shell.webp');
  assert.equal(createHash('sha256').update(bytes).digest('hex'), manifest.files['pressure-shell.webp'].sha256);
});
