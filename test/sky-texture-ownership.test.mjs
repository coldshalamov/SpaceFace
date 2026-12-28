import assert from 'node:assert/strict';
import test from 'node:test';
import { acquireSharedKtx2Loader, releaseSharedKtx2Loader } from '../src/render/assetLoader.js';
import { DeepSkyPlateResidency } from '../src/render/deepSkyPlates.js';
import { PaintedPlanets } from '../src/render/paintedPlanets.js';

test('retiring both skies during acquisition returns only their leases on the shared decoder', async () => {
  const renderer = { extensions: { has: () => false } };
  const live = await acquireSharedKtx2Loader(renderer);
  assert.ok(live);
  const sky = new DeepSkyPlateResidency({ loader: {}, renderer });
  const planets = new PaintedPlanets(null, { renderer });
  planets.loadAll();
  sky.dispose();
  planets.dispose();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sky._ktx2, null);
  assert.equal(planets._ktx2, null);
  const joined = await acquireSharedKtx2Loader(renderer);
  assert.ok(joined === live, 'the remaining live owner keeps the same pool');
  releaseSharedKtx2Loader(joined);
  releaseSharedKtx2Loader(live);
  const fresh = await acquireSharedKtx2Loader(renderer);
  assert.ok(fresh && fresh !== live, 'the last release retires the pool');
  releaseSharedKtx2Loader(fresh);
});

function texture() {
  return { releases: 0, dispose() { this.releases++; } };
}

function turnAround(compressed) {
  const jobs = [];
  const loader = {
    load(url, success, _, fail) {
      const map = texture();
      jobs.push({ success, fail, map });
      return map;
    },
  };
  const sky = new DeepSkyPlateResidency({ loader });
  if (compressed) sky._ktx2 = loader;
  for (const id of ['core-lantern-shelf', 'belt-ochre-shoal', 'core-lantern-shelf']) sky.request(id);
  return { sky, jobs };
}

test('a late shared KTX2 result cannot dispose the current plate', () => {
  const { sky, jobs } = turnAround(true);
  const shared = jobs[2].map;
  jobs[2].success(shared);
  jobs[0].success(shared);
  assert.equal(shared.releases, 0);
  sky.dispose();
  assert.equal(shared.releases, 1);
});

for (const compressed of [true, false]) {
  test(`return to the same sky ignores late ${compressed ? 'KTX2' : 'raster'} success and error`, () => {
    const { sky, jobs } = turnAround(compressed);
    const [old, cancelled, current] = jobs;
    cancelled.fail(new Error('obsolete sector'));
    old.success(old.map);
    assert.equal(old.map.releases, 1);
    assert.equal(sky.pendingDecoded, false);
    assert.equal(sky.failedIds.size, 0);
    current.success(current.map);
    assert.equal(sky.pendingTexture, current.map);
    assert.equal(sky.pendingDecoded, true);
    sky.dispose();
    assert.equal(current.map.releases, 1);

    const retry = turnAround(compressed);
    retry.jobs[2].success(retry.jobs[2].map);
    retry.jobs[0].fail(new Error('obsolete request for the same sector'));
    assert.equal(retry.jobs.length, 3, 'no late fallback load');
    assert.equal(retry.sky.pendingTexture, retry.jobs[2].map);
    assert.equal(retry.sky.failedIds.size, 0);
    retry.sky.dispose();
  });
}
