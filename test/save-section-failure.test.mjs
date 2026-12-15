import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignFlight } from './helpers/campaignStore.mjs';

test('failed live serializer aborts a save and reports its section', async t => {
  const { save, bus } = await campaignFlight(t);
  assert.ok(await save.saveAsync('quick'));
  const previous = await save.exportBrokenSlot('quick');
  const failures = [];
  bus.on('save:failed', event => failures.push(event));
  const registry = save.registry;
  save.registry = { get: name => name === 'morrow'
    ? { serialize() { throw Error('broken'); } } : registry.get(name) };
  assert.deepEqual(save.capture(), { ok: false, failedSections: ['morrow'] });
  assert.equal(await save.saveAsync('quick'), false);
  assert.deepEqual(await save.exportBrokenSlot('quick'), previous);
  assert.equal(failures[0].section, 'morrow');
  assert.equal(failures[0].textKey, 'save.sectionFailed');
});
