import assert from 'node:assert/strict';
import { readdir, readFile, access } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {
  admitOpeningUnitsAcrossSlices, createAssetResidencyRegistry, createLiveGeometryAdmissionQueue,
  createResidencyManager, createSectorEnterMaterializer, createShadowDepthStagingSession, leanFlightAdmission, prepareStartupGpuResidency,
} from '../src/render/residencyManager.js';

test('residency and admission decisions have one render owner', async () => {
  for (const decision of [admitOpeningUnitsAcrossSlices, createAssetResidencyRegistry,
    createLiveGeometryAdmissionQueue, createResidencyManager, createSectorEnterMaterializer, createShadowDepthStagingSession,
    leanFlightAdmission, prepareStartupGpuResidency]) assert.equal(typeof decision, 'function');
  assert.deepEqual(leanFlightAdmission({}, { lean: false }), { owed: true, reason: 'legacy' });

  const renderer = await readFile('src/render/renderer.js', 'utf8');
  assert.match(renderer, /runArrivalMaterialization\s*=\s*createSectorEnterMaterializer\.call\(this/);
  assert.doesNotMatch(renderer, /runArrivalMaterialization\s*=\s*async\s*\(/);

  const removed = ['assetResidency', 'startupGpuResidency', 'openingGpuAdmission',
    'shadowDepthAdmission', 'liveGeometryAdmission', 'latePipelineAdmission'];
  for (const name of removed) await assert.rejects(access(path.join('src/render', `${name}.js`)));
  const pending = ['src/render'];
  while (pending.length) {
    const dir = pending.pop();
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) pending.push(file);
      else if (entry.name.endsWith('.js')) {
        const source = await readFile(file, 'utf8');
        for (const name of removed) assert.ok(!source.includes(`${name}.js`), `${file} references ${name}`);
        if (file.replaceAll('\\', '/') !== 'src/render/residencyManager.js') {
          for (const name of ['admitOpeningUnitsAcrossSlices', 'createAssetResidencyRegistry',
            'createLiveGeometryAdmissionQueue', 'createResidencyManager', 'createSectorEnterMaterializer', 'createShadowDepthStagingSession',
            'leanFlightAdmission', 'prepareStartupGpuResidency']) {
            assert.doesNotMatch(source, new RegExp(`export\\s+(?:async\\s+)?(?:function|const|class)\\s+${name}\\b`), `${file} exports ${name}`);
          }
        }
      }
    }
  }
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
