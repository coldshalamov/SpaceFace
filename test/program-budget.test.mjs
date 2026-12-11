import test from 'node:test';
import assert from 'node:assert/strict';
import { lanternWardHardwareSpec } from '../src/data/lanternWardHardware.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import { collectOpeningSubmissionLeaves, createOpeningProducerCensus } from '../src/render/openingSubmissionPlan.js';
import { programKeyTable } from '../src/render/programCanon.js';

test('the real visual producer table contains every material in its opening census', (t) => {
  const factory = installVisualOverrides(createVisualFactory(), {
    releaseMode: true, directAuthoredMount: true, authoredWholeShipsOnly: true,
  });
  const entity = { ...lanternWardHardwareSpec('cradle'), id: 800, occupantGeneration: 3 };
  const root = factory.build(entity);
  assert.ok(root);
  t.after(() => root.userData.disposeLanternWardVisual?.());
  const subjects = collectOpeningSubmissionLeaves(root, { includeOffscreen: true });
  const census = createOpeningProducerCensus(root, { includeOffscreen: true });
  const table = new Set(programKeyTable({ subjects }));
  assert.ok(census.programKeys.length > 0);
  for (const entry of census.programKeys) assert.ok(table.has(entry.key), `missing ${entry.key}`);
  assert.equal(table.size, census.programKeys.length);
});
