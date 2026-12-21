import assert from 'node:assert/strict';
import test from 'node:test';

import { campaignFlight } from './helpers/campaignStore.mjs';
import { AUTO_SLOTS } from '../src/save/saveSlots.js';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { SAVE_JOURNAL_EVENT } from '../src/save/saveDirtyJournal.js';
import { readTimeEffectsRequests } from '../src/core/timeEffects.js';

const PLAYER = SAVE_JOURNAL_EVENT.PLAYER;
const QUIT_SOURCE = 'save:quit';

// Gate the write seam; the original method is kept by reference.
function wrapWrites(save, t, handler) {
  const original = save._writeSnapshot;
  let calls = 0;
  save._writeSnapshot = async function (...args) {
    const index = ++calls;
    return handler(index, args, (...a) => original.apply(save, a));
  };
  t.after(() => { delete save._writeSnapshot; });
  return () => calls;
}

function countCaptures(save, t) {
  let captures = 0;
  const original = save.serializeData;
  save.serializeData = function (...args) { captures++; return original.apply(this, args); };
  t.after(() => { delete save.serializeData; });
  return () => captures;
}

function quitFrozen(state) {
  return readTimeEffectsRequests(state)[QUIT_SOURCE]?.scale === 0;
}

async function reopenedCredits(save, slot) {
  const candidates = slot === 'auto' ? AUTO_SLOTS : [slot];
  let newest = null;
  for (const id of candidates) {
    const text = await save.exportSlotAsync(id);
    if (!text) continue;
    const envelope = JSON.parse(text);
    if (!newest || envelope.savedAt >= newest.savedAt) newest = envelope;
  }
  return newest?.data.player.credits;
}

test('quit while flying freezes the world, writes once, and releases the freeze on success', async t => {
  const { save, state } = await campaignFlight(t);
  state.mode = 'flight';
  state.player.credits = 1111;
  save.recordDirty(PLAYER, { reason: 'before-quit' });
  const captures = countCaptures(save, t);
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  const writes = wrapWrites(save, t, async (index, args, delegate) => {
    started.resolve();
    await gate.promise;
    return delegate(...args);
  });
  const quit = save.prepareForQuit();
  assert.equal(quitFrozen(state), true, 'simulation time stops at the quit press');
  await started.promise;
  assert.equal(quitFrozen(state), true, 'and stays stopped while the exit save is in flight');
  gate.resolve();
  assert.equal((await quit).ok, true);
  assert.equal(writes(), 1, 'one exit write');
  assert.equal(captures(), 1, 'one capture');
  assert.equal(save._dirtyJournal.pending, 0);
  assert.equal(quitFrozen(state), false, 'the freeze is released once quit settles');
  assert.equal(await reopenedCredits(save, 'auto'), 1111);
});

test('a save:completed listener that always records a fact cannot loop quit: each attempt writes once and refuses', async t => {
  const { save, state, bus } = await campaignFlight(t);
  state.mode = 'flight';
  state.player.credits = 1111;
  const writes = wrapWrites(save, t, async (index, args, delegate) => delegate(...args));
  const off = bus.on('save:completed', () => {
    bus.emit('save:dirty', { kind: PLAYER, payload: { reason: 'echo' } });
  });
  t.after(() => { if (typeof off === 'function') off(); });
  for (let attempt = 1; attempt <= 2; attempt++) {
    assert.deepEqual(await save.prepareForQuit(), { ok: false, reason: 'changed-during-quit' });
    assert.equal(writes(), attempt, 'one write per quit attempt, never more');
    assert.equal(quitFrozen(state), false);
  }
  assert.ok(save._dirtyJournal.pending >= 1, 'the echoed facts stay queued, never silently acknowledged');
});

test('a refused exit write fails the quit, conserves the journal and releases the freeze', async t => {
  const { save, state, request, store } = await campaignFlight(t);
  state.mode = 'flight';
  state.player.credits = 3333;
  save.recordDirty(PLAYER, { reason: 'before-quit' });
  save.helpers.saveFileStore = createSaveFileStore(op => {
    if (op.op === 'write') throw new Error('quota exceeded');
    return request(op);
  });
  assert.deepEqual(await save.prepareForQuit(), { ok: false, reason: 'exit-save-failed' });
  assert.equal(save._dirtyJournal.pending, 1);
  assert.equal(quitFrozen(state), false, 'a failed quit never leaves the simulation frozen');
  save.helpers.saveFileStore = store;
  assert.equal((await save.prepareForQuit()).ok, true);
  assert.equal(await reopenedCredits(save, 'auto'), 3333);
});

test('repeat quit requests join the running preparation: one freeze, one write', async t => {
  const { save, state } = await campaignFlight(t);
  state.mode = 'flight';
  state.player.credits = 1111;
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  const writes = wrapWrites(save, t, async (index, args, delegate) => {
    started.resolve();
    await gate.promise;
    return delegate(...args);
  });
  const first = save.prepareForQuit();
  await started.promise;
  const second = save.prepareForQuit();
  assert.equal(second, first, 'a second close joins the first preparation');
  gate.resolve();
  assert.equal((await first).ok, true);
  assert.equal(writes(), 1);
  assert.equal(quitFrozen(state), false);
  const third = save.prepareForQuit();
  assert.notEqual(third, first, 'a settled preparation is not reused');
  assert.equal((await third).ok, true);
});

test('quit from the menu neither freezes nor writes', async t => {
  const { save, state } = await campaignFlight(t);
  state.mode = 'menu';
  const writes = wrapWrites(save, t, async (index, args, delegate) => delegate(...args));
  const quit = save.prepareForQuit();
  assert.equal(quitFrozen(state), false);
  assert.equal((await quit).ok, true);
  assert.equal(writes(), 0);
});

test('a dirty exit cannot replace its sealed save with a mid-jump capture', async t => {
  const { save, state } = await campaignFlight(t);
  state.mode = 'flight';
  save.recordDirty(PLAYER, { reason: 'before-save' });
  const captures = countCaptures(save, t);
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const writes = wrapWrites(save, t, async (_index, args, delegate) => {
    started.resolve();
    await release.promise;
    return delegate(...args);
  });
  const first = save.requestExitAutosave({ paced: true });
  await started.promise;
  state.jump = { state: 'CHARGING' };
  save.recordDirty(PLAYER, { reason: 'jump-started' });
  release.resolve();
  assert.equal(await first, false);
  assert.equal(captures(), 1);
  assert.equal(writes(), 1);
  assert.ok(save._dirtyJournal.pending > 0, 'leave the change for the next legal save');
});
