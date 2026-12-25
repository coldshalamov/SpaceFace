import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {
  admitOpeningUnitsAcrossSlices, createAssetResidencyRegistry, createLiveGeometryAdmissionQueue,
  createResidencyManager, prepareStartupGpuResidency,
} from '../src/render/residencyManager.js';
import { createSectorEnterMaterializer } from '../src/render/sectorArrival.js';
import { createShadowDepthStagingSession } from '../src/render/shadowAdmission.js';
import { leanFlightAdmission } from '../src/render/contentManifest.js';

test('residency and admission decisions have one render owner', async () => {
  for (const decision of [admitOpeningUnitsAcrossSlices, createAssetResidencyRegistry,
    createLiveGeometryAdmissionQueue, createResidencyManager, createSectorEnterMaterializer, createShadowDepthStagingSession,
    leanFlightAdmission, prepareStartupGpuResidency]) assert.equal(typeof decision, 'function');
  assert.deepEqual(leanFlightAdmission({}, { lean: false }), { owed: true, reason: 'legacy' });

  const renderer = await readFile('src/render/renderer.js', 'utf8');
  assert.match(renderer, /runArrivalMaterialization\s*=\s*createSectorEnterMaterializer\.call\(this/);
  assert.equal((renderer.match(/createSectorEnterMaterializer\.call\(this/g) || []).length, 1,
    'exactly one materializer is created');
  // LOAD-18 (3de964c655) wrapped that single materializer in an async receipt
  // gate that releases deferred arrivals on the owning submission. The wrapper
  // must delegate to the captured materializer, never re-decide residency.
  assert.match(renderer, /const materializeArrival = state\.render\.runArrivalMaterialization;/);
  const wrapperStart = renderer.indexOf('runArrivalMaterialization = async');
  assert.ok(wrapperStart > 0, 'the LOAD-18 receipt wrapper exists');
  const wrapper = renderer.slice(wrapperStart, wrapperStart + 3000);
  assert.match(wrapper, /materializeArrival\(\.\.\.args\)/, 'the wrapper delegates to the sole materializer');
  assert.doesNotMatch(wrapper, /createSectorEnterMaterializer/);

  const removed = ['assetResidency', 'startupGpuResidency', 'openingGpuAdmission',
    'shadowDepthAdmission', 'liveGeometryAdmission', 'latePipelineAdmission'];
  for (const name of removed) await assert.rejects(access(path.join('src/render', `${name}.js`)));
  // Scene catalog and image decoding pull in the full presentation graph.
  // Neither belongs in the low-level texture, shadow or context helpers.
  for (const name of ['gpuResidency', 'shadowAdmission', 'textureBank']) {
    const source = await readFile(`src/render/${name}.js`, 'utf8');
    assert.doesNotMatch(source, /from ['"][^'"]*\/(?:residencyManager|contentManifest|openingImages)\.js['"]/, name);
  }
  const manager = await import('../src/render/residencyManager.js');
  assert.equal(manager.createShadowDepthStagingSession, createShadowDepthStagingSession);
  assert.equal(manager.geometryGpuResident, (await import('../src/render/gpuResidency.js')).geometryGpuResident);
});

test('sector-enter materializer rejects a retired renderer before touching the arrival', async () => {
  const state = {};
  const owner = { state };
  const materialize = createSectorEnterMaterializer.call(owner, {
    state, rendererGenerationIsActive: () => false,
  });
  assert.deepEqual(await materialize({ id: 'helios' }, 1),
    { skipped: true, reason: 'sector-superseded' });
});


test('recurring frame tasks debit the same budget as residency work', async () => {
  const budget = await import('../src/core/pacedSlice.js?one-owner-test');
  let clock = 0;
  const tasks = budget.createFrameTaskScheduler({ now: () => clock });
  tasks.register('residency-service', () => { clock += 3; budget.notePacedFrameSpend(1); });
  tasks.run();
  assert.equal(budget.pacedFrameSpend(), 3);
  assert.equal(budget.forcedFrameSpend(), 3);
  budget.noteForcedFrameSpend(2);
  assert.equal(budget.pacedFrameSpend(), 5);
  await assert.rejects(access('src/core/frameTaskScheduler.js'));
  await assert.rejects(access('src/render/decodeTaskBudget.js'));
  const source = await readFile('src/core/pacedSlice.js', 'utf8');
  assert.doesNotMatch(source, /let forcedFrameSpentMs/);
});
