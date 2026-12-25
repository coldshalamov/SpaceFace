// PRO-10: an export that falls back to the previous copy says which slot.
// Autosave events do not. The export does not write another file.
//
// Rewired to the campaign file store (f736857731): slots are files under a campaign
// folder, the sync exportSlot is gone, and exportSlotAsync(slotKey) is the export path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { campaignFlight } from './helpers/campaignStore.mjs';
import {
  bindExportRecoveryToasts,
  exportRecoveryToast,
} from '../src/ui/toasts.js';

test('a recovery export toasts the slot once and autosave events do not', async (t) => {
  assert.equal(exportRecoveryToast(null), null);
  assert.equal(exportRecoveryToast({ slot: '   ' }), null);

  const h = await campaignFlight(t);
  const toasts = [];
  h.bus.on('toast', (payload) => toasts.push(payload));
  bindExportRecoveryToasts(h.bus);

  h.state.player.credits = 4200;
  assert.ok(await h.save.saveAsync('quick'));
  h.state.player.credits = 9100;
  assert.ok(await h.save.saveAsync('quick'));
  const [id] = await h.store.campaignIds();
  const slot = id + ':quick';
  const primaryPath = join(h.root, 'campaigns', id, 'quick.sfs');
  const broken = '{corrupt-primary';
  await writeFile(primaryPath, broken);

  const exported = await h.save.exportSlotAsync(slot);
  assert.equal(typeof exported, 'string');
  assert.equal(JSON.parse(exported).data.player.credits, 4200,
    'the previous-generation copy is the one that went out');
  assert.equal(toasts.length, 1, 'a recovery export toasts exactly once');
  const spec = exportRecoveryToast({ slot });
  assert.equal(toasts.at(-1).text, spec.text);
  assert.equal(toasts.at(-1).kind, spec.kind);
  assert.equal(toasts.at(-1).text.includes(slot), true);
  assert.equal(await readFile(primaryPath, 'utf8'), broken,
    'exporting the recovery copy does not rewrite the slot');

  assert.ok(await h.save.saveAsync('auto'));
  const beforeHealthy = toasts.length;
  assert.ok(await h.save.exportSlotAsync(id + ':auto'));
  assert.equal(toasts.length, beforeHealthy, 'a healthy export stays quiet');

  h.bus.emit('save:completed', { autosave: true, slot: 'auto' });
  h.bus.emit('save:backup', { slot: 'auto', source: 'previous_generation' });
  h.bus.emit('save:written', { slot: 'auto' });
  h.bus.emit('save:saved', { slot: 'auto' });
  assert.equal(toasts.length, beforeHealthy, 'autosave events do not toast');
});
