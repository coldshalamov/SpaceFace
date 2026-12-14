// Shared by the crowd builder's fast test and the release table tests.
// Run the same read-only cook as the release gate, including orphan detection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildArchetypeTables } from '../scripts/build-archetype-table.mjs';

test('the committed tables are fresh and no key is a stand-in', async () => {
  const result = await buildArchetypeTables({ check: true });
  assert.equal(result.action, 'fresh');
});
