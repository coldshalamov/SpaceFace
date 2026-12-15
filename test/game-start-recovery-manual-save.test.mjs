import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { trackWorkerRecoverySlot } from '../src/core/gameStartRecovery.js';
async function harness(t) {
  const { save: owner, bus } = await campaignFlight(t);
  const recoverySlot = trackWorkerRecoverySlot(bus);
  const completed = [];
  bus.on('save:completed', receipt => completed.push(receipt));
  return { owner, bus, recoverySlot, completed };
}

async function durableSave(h, slot) {
  assert.equal(await h.owner.saveAsync(slot), true);
  const receipt = h.completed.at(-1);
  return receipt.campaignId + ':' + receipt.fileSlot;
}

test('worker recovery returns to the manual save just made, over the slot that was loaded', async (t) => {
  const h = await harness(t);
  // Pilot came in through Load on an older slot, then made a durable manual save.
  h.bus.emit('save:restoreCommitted', { slot: 'manual-2' });
  assert.equal(h.recoverySlot(), 'manual-2');

  const quick = await durableSave(h, 'quick');

  const receipt = h.completed.find((r) => r?.slot === 'quick');
  assert.ok(receipt, 'the live save owner emitted a quick completion');
  assert.equal(receipt.savedAt, JSON.parse(await h.owner.exportSlotAsync(quick)).savedAt,
    'the completion carries the stored envelope stamp');
  assert.equal(h.recoverySlot(), quick, 'recovery now targets the save the player just made');
});

test('a fresh pilot with only a manual save has a recovery slot, and a late older receipt cannot revert it', async (t) => {
  const h = await harness(t);
  h.bus.emit('game:new', {});
  assert.equal(h.recoverySlot(), null);

  const quick = await durableSave(h, 'quick');
  assert.equal(h.recoverySlot(), quick, 'manual save alone is enough to recover to');

  const receipt = h.completed.find((r) => r?.slot === 'quick');
  const stampMs = Date.parse(receipt.savedAt);
  assert.ok(Number.isFinite(stampMs), 'completion stamp parses');

  // A slower durability receipt for an older capture arrives after the newer one.
  h.bus.emit('save:completed', { slot: 'auto', savedAt: new Date(stampMs - 1000).toISOString() });
  assert.equal(h.recoverySlot(), quick, 'older stamp does not replace newer progress');

  // A genuinely newer durable completion does take over, autosave included.
  h.bus.emit('save:completed', { slot: 'auto', savedAt: new Date(stampMs + 1000).toISOString() });
  assert.equal(h.recoverySlot(), 'auto');
});

test('deleting the newest save falls back to the loaded slot that still survives', async (t) => {
  const h = await harness(t);
  // Pilot loaded slot 1, then saved the same run to slot 2.
  h.bus.emit('save:restoreCommitted', { slot: 'manual-1' });
  assert.equal(h.recoverySlot(), 'manual-1');

  const manual = await durableSave(h, 'manual-2');
  assert.equal(h.recoverySlot(), manual, 'recovery targets the save just made');

  // The pause menu's save screen deletes slot 2 through the real save owner.
  assert.equal(await h.owner.deleteSlot(manual), true);
  assert.equal(h.recoverySlot(), 'manual-1',
    'recovery falls back to the surviving slot of the same campaign, not the title');
});

test('a Continue press recovers its slot before the restore receipt, until the load settles', () => {
  // Bare bus + tracker (no save owner answering game:load itself): payloads are
  // exactly the real emitters' shapes — game:load {slot} (mainMenu Continue,
  // saveLoad pick), save:error {slot, reason} (saveSystem load failures),
  // save:restoreCommitted {slot} and save:deleted {slot} (saveSystem).
  const bus = createBus();
  const recoverySlot = trackWorkerRecoverySlot(bus);
  bus.emit('save:restoreCommitted', { slot: 'manual-1' });

  // Continue emits game:load with the concrete slot; the worker can die at
  // any point before save:restoreCommitted lands.
  bus.emit('game:load', { slot: 'manual-2' });
  assert.equal(recoverySlot(), 'manual-2', 'the pressed slot is held before the restore receipt');

  // The restore fails instead: the pending slot drops back to the durable choice.
  bus.emit('save:error', { slot: 'manual-2', reason: 'load_failed' });
  assert.equal(recoverySlot(), 'manual-1', 'a failed pending load falls back to the surviving save');

  // Pressed again and committed this time: the slot is durable, not pending,
  // so deleting it afterwards does not resurrect it.
  bus.emit('game:load', { slot: 'manual-2' });
  bus.emit('save:restoreCommitted', { slot: 'manual-2' });
  assert.equal(recoverySlot(), 'manual-2');
  bus.emit('save:deleted', { slot: 'manual-2' });
  assert.equal(recoverySlot(), null, 'a committed-then-deleted slot leaves no pending ghost');

  // Exiting to the menu cancels any held load intent.
  bus.emit('game:new', {});
  bus.emit('save:completed', { slot: 'quick', savedAt: new Date().toISOString() });
  bus.emit('game:load', { slot: 'manual-1' });
  bus.emit('game:exitToMenu');
  assert.equal(recoverySlot(), null);
});
