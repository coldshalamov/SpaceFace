import test from 'node:test';
import assert from 'node:assert/strict';
import { createSectorArchetypeBank } from '../src/render/sectorArchetypeBank.js';

test('sector prefetch completes through its live file loader', async () => {
  const bank = createSectorArchetypeBank({ getPresetId: () => 'medium', warn: () => {} });
  const result = await bank.prefetchSector('sector_ceres_belt', { owner: 'charge', loadItem: async () => ({}) }).ready;
  assert.equal(result.aborted, false);
  assert.equal(bank.isSectorLoaded('sector_ceres_belt'), true);
});
