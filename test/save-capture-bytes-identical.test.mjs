// The pre-drill fixture pins the order of the existing sections. All live
// capture lanes must produce identical bytes including the new drill section.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { captureScenarios } from './fixtures/save-capture-scenarios.mjs';

const expected = JSON.parse(readFileSync(new URL('./fixtures/save-capture-bytes.expected.json', import.meta.url), 'utf8')).scenarios;
const actual = captureScenarios();

test('F5, an automatic checkpoint and quit send the same ordered bytes as the tool driver', async t => {
  const { save, bus, events } = await campaignFlight(t);
  const canonical = data => JSON.stringify({ ...data, meta: { ...data.meta, lastSavedAt: '' } });
  const expected = canonical(save.serializeData());
  const tasks = [];
  save._scheduleAutosaveWork = callback => tasks.push(callback);
  bus.emit('game:save', { slot: 'quick' });
  assert.equal(await save._activePacedSave.promise, true);
  bus.emit('tutorial:finished', {});
  // The tutorial release changes mission navigation before autosave admission.
  const afterOpening = canonical(save.serializeData());
  while (tasks.length) await tasks.shift()();
  assert.equal((await save.prepareForQuit()).ok, true);
  const completed = events.filter(e => e.name === 'save:completed').map(e => e.payload);
  assert.deepEqual(completed.map(e => e.trigger), ['manual', 'opening', 'exit_to_menu']);
  for (const { fileSlot } of completed) {
    const stored = JSON.parse(await save.exportSlotAsync(fileSlot));
    assert.equal(canonical(stored.data) === (fileSlot === 'quick' ? expected : afterOpening), true, fileSlot);
  }
});

for (const name of Object.keys(expected)) {
  test(`capture bytes agree across the live save lanes: ${name}`, () => {
    const want = expected[name], got = actual[name];
    // The two doorless venue sections left the save; older files may still carry them.
    const keys = want.keys.filter(key => !['orbitalGalleryLedger', 'kineticLeague'].includes(key));
    keys.splice(keys.indexOf('world') + 1, 0, 'drill');
    // Pirate parley/disengage/rumour sections joined the v34 chain (9e40cc5ec6).
    keys.splice(keys.indexOf('combat') + 1, 0, 'pirateParley', 'pirateDisengage');
    // A raid's light enemies are their own section; nothing is written for it while no raid is alive.
    keys.splice(keys.indexOf('encounterDirector') + 1, 0, 'lightPacks', 'pirateRumor');
    keys.splice(keys.indexOf('entropy'), 0, 'runIds', 'barkDirector');
    assert.deepEqual(got.keys, keys, 'envelope key order (the checksum order)');
    assert.equal(got.planSha256, got.sha256, 'the ordered readers match synchronous capture');
    assert.equal(got.stepsSha256, got.sha256, 'tool phase inspection returns the same bytes');
    assert.deepEqual(
      got.yieldLabels.filter(label => !['serialize:drill', 'serialize:pirateParley',
        'serialize:pirateDisengage', 'serialize:pirateRumor', 'serialize:lightPacks'].includes(label)),
      want.yieldLabels);
  });
}
