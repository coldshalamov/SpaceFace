// S04 — conserve dirty state through a second mutation during paced capture/flush.
// Live producer routes: save.recordDirty (journal.record moves the stamped triple:
// accepted sequence or cap-drop dropped) + live state fields read by serializeData
// at capture. Writes are gated
// at the _writeSnapshot seam (deferred backend, pattern from save-capture-detached)
// or refused by a quota-throwing file store (pattern from save-exit-quota); reopened
// state is read back through the real envelope export/decode route.
//
// Derived before-code behaviour (from saveDirtyJournal/saveSystem at the before-hash):
// - Journal facts recorded during a write flight survive it: acknowledgeThrough only
//   removes sequences <= the captured throughSequence, and a failed publish skips the
//   acknowledge entirely. Tests (a1)/(b)/(c) pin that conservation (they pass before).
// - BUT a paced write that awaits (prior write, reconnect, or the exit worker-failure
//   retry) writes the snapshot sealed BEFORE the await. A mutation recorded during
//   that await is not in the sealed data, yet the write then succeeds and (for quit)
//   the game leaves: the reopened bytes lose the mutation while the in-memory journal
//   entry is discarded with the session. Tests (a2)/(a3) fail on before-code there.
// - captureSaveSnapshotBoundary stamps the (generation, throughSequence, dropped)
//   triple; test (d) pins a fresh wrapper per call with triple-equal fields.

import assert from 'node:assert/strict';
import test from 'node:test';

import { campaignFlight } from './helpers/campaignStore.mjs';
import { AUTO_SLOTS } from '../src/save/saveSlots.js';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { decodeSaveEnvelopeText } from '../src/save/saveWorker.js';
import {
  SAVE_JOURNAL_EVENT,
  acknowledgeSaveSnapshotBoundary,
  captureSaveSnapshotBoundary,
  createSaveDirtyJournal,
} from '../src/save/saveDirtyJournal.js';

const PLAYER = SAVE_JOURNAL_EVENT.PLAYER;

// Replace the write seam; handler(index, args, delegate) decides each call.
// Returns a restore function that drops the own-property override.
function gateWrites(save, handler) {
  const original = save._writeSnapshot;
  let calls = 0;
  save._writeSnapshot = async function (...args) {
    const index = ++calls;
    return handler(index, args, (...a) => original.apply(save, a));
  };
  return () => { delete save._writeSnapshot; };
}

async function reopenedCredits(save, slot) {
  // 'auto' is a ring (AUTO_SLOTS): the store rotates each distinct-bytes autosave to
  // the first free ring slot, and Continue reopens the newest savedAt among them.
  // A literal 'auto' read therefore sees the FIRST flight's bytes, not the latest
  // autosave — resolve the ring the way reopen does (newest savedAt wins).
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

test('(a1) mutation during a successful paced write stays dirty; second flush writes both facts', async t => {
  const { save, state, store } = await campaignFlight(t);
  state.player.credits = 1111;
  save.recordDirty(PLAYER, { reason: 'before-capture' });
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  const restore = gateWrites(save, async (index, args, delegate) => {
    started.resolve();
    await gate.promise;
    return delegate(...args);
  });
  t.after(restore);
  const writing = save.saveAsync('quick');
  await started.promise;
  // Second mutation while the write is in flight (live field + dirty fact).
  state.player.credits = 2222;
  save.recordDirty(PLAYER, { reason: 'during-flight' });
  assert.equal(save._dirtyJournal.pending, 2);
  gate.resolve();
  assert.equal(await writing, true);
  assert.equal(save._dirtyJournal.pending, 1,
    'only the captured generation is acknowledged; the during-flight fact stays queued');
  assert.equal(await reopenedCredits(save, 'quick'), 1111,
    'the sealed snapshot is the pre-flight tick by construction');
  restore();
  assert.equal(await save.saveAsync('quick'), true);
  assert.equal(save._dirtyJournal.pending, 0);
  // Reopened bytes through the real store envelope + decode round-trip carry the latest fact.
  const raw = await store.campaign(save._campaignId).read('quick');
  const decoded = await decodeSaveEnvelopeText(new TextDecoder().decode(raw.payload));
  assert.ok(decoded.ok);
  assert.equal(JSON.parse(decoded.text).data.player.credits, 2222);
});

test('(a2) exit retry after worker failure recaptures a mutation made during the failed flight', async t => {
  const { save, state } = await campaignFlight(t);
  state.player.credits = 1111;
  save.recordDirty(PLAYER, { reason: 'before-capture' });
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  let captures = 0;
  const originalSerialize = save.serializeData;
  save.serializeData = function (...args) { captures++; return originalSerialize.apply(this, args); };
  t.after(() => { delete save.serializeData; });
  const restore = gateWrites(save, async (index, args, delegate) => {
    if (index === 1) {
      started.resolve();
      await gate.promise;
      return { ok: false, reason: 'save_worker_failed' };
    }
    return delegate(...args);
  });
  t.after(restore);
  const writing = save.requestExitAutosave({ paced: true });
  await started.promise;
  state.player.credits = 2222;
  save.recordDirty(PLAYER, { reason: 'during-failed-flight' });
  gate.resolve();
  assert.equal(await writing, true, 'the exit retry succeeds');
  assert.equal(captures, 2, 'generation moved during the flight, so the retry recaptures instead of rewriting the sealed snapshot');
  assert.equal(save._dirtyJournal.pending, 0, 'the recaptured generation is acknowledged whole');
  assert.equal(await reopenedCredits(save, 'auto'), 2222,
    'reopened state carries the mutation made during the failed exit flight');
});

test('(a3) a paced write queued behind a prior write recaptures mutations made while it awaited', async t => {
  const { save, state } = await campaignFlight(t);
  state.player.credits = 1111;
  save.recordDirty(PLAYER, { reason: 'before-capture' });
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  const restore = gateWrites(save, async (index, args, delegate) => {
    if (index === 1) {
      started.resolve();
      await gate.promise;
    }
    return delegate(...args);
  });
  t.after(restore);
  const first = save.saveAsync('quick');
  await started.promise;
  // Exit job captures synchronously now, then awaits the prior write before dispatch.
  const second = save.saveAsync('auto', { reason: 'exit_to_menu' });
  state.player.credits = 2222;
  save.recordDirty(PLAYER, { reason: 'during-prior-flight' });
  gate.resolve();
  assert.equal(await first, true);
  assert.equal(await second, true);
  assert.equal(save._dirtyJournal.pending, 0);
  assert.equal(await reopenedCredits(save, 'auto'), 2222,
    'the queued exit write carries the mutation made while it awaited its prior');
  assert.equal(await reopenedCredits(save, 'quick'), 1111,
    'the prior write keeps its own sealed snapshot');
});

test('(b) a quota-refused flush conserves dirty state; the retry writes the latest fact', async t => {
  const { save, state, request, store, events } = await campaignFlight(t);
  assert.equal(await save.saveAsync('quick'), true);
  state.player.credits = 3333;
  save.recordDirty(PLAYER, { reason: 'quota-flight' });
  save.helpers.saveFileStore = createSaveFileStore(op => {
    if (op.op === 'write') throw new Error('quota exceeded');
    return request(op);
  });
  assert.equal(await save.saveAsync('quick'), false);
  assert.equal(save._dirtyJournal.pending, 1, 'a failed flush acknowledges nothing');
  assert.ok(events.some(e => e.name === 'save:error' && e.payload.failure === 'quota'));
  save.helpers.saveFileStore = store;
  assert.equal(await save.saveAsync('quick'), true);
  assert.equal(save._dirtyJournal.pending, 0);
  assert.equal(await reopenedCredits(save, 'quick'), 3333);
});

test('(c) quota refusal racing quit conserves dirty state and surfaces exit-save-failed', async t => {
  const { save, state, events } = await campaignFlight(t);
  assert.equal(await save.saveAsync('quick'), true);
  const quickBefore = await save.exportBrokenSlot('quick');
  events.length = 0;
  state.player.credits = 4444;
  save.recordDirty(PLAYER, { reason: 'before-quit' });
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  const restore = gateWrites(save, async () => {
    started.resolve();
    await gate.promise;
    return { ok: false, reason: 'quota' };
  });
  t.after(restore);
  const quit = save.prepareForQuit();
  await started.promise;
  state.player.credits = 5555;
  save.recordDirty(PLAYER, { reason: 'during-quit-flight' });
  gate.resolve();
  assert.deepEqual(await quit, { ok: false, reason: 'exit-save-failed' },
    'current contract: a refused exit write blocks quit with exit-save-failed');
  assert.equal(save._dirtyJournal.pending, 2,
    'neither the pre-quit nor the during-flight fact is cleared before durable success');
  assert.ok(events.some(e => e.name === 'save:error' && e.payload.failure === 'quota' && e.payload.slot === 'auto'));
  assert.deepEqual(await save.exportBrokenSlot('quick'), quickBefore);
  restore();
  assert.ok((await save.prepareForQuit()).ok, 'quit succeeds once the refusal clears');
  assert.equal(save._dirtyJournal.pending, 0);
  assert.equal(await reopenedCredits(save, 'auto'), 5555);
  assert.deepEqual(await save.exportBrokenSlot('quick'), quickBefore);
});

test('(d) boundary() returns a fresh wrapper per call; the stamped triple pins each mutation', async t => {
  const journal = createSaveDirtyJournal(16);
  journal.record(PLAYER, { id: 'fact-1' });
  const first = captureSaveSnapshotBoundary(journal, { tick: 8, simTime: 2.5 });
  const second = captureSaveSnapshotBoundary(journal, { tick: 8, simTime: 2.5 });
  assert.notStrictEqual(second, first, 'fresh wrapper per call — no identity memo');
  assert.deepStrictEqual(second, first, 'same state, same stamped fields');
  assert.equal(first.generation, 0);
  assert.equal(first.throughSequence, 1, 'accepted record moves throughSequence');
  assert.equal(first.dropped, 0);
  journal.record(PLAYER, { id: 'fact-2' });
  const third = captureSaveSnapshotBoundary(journal, { tick: 8, simTime: 2.5 });
  assert.notStrictEqual(third, first);
  assert.equal(third.generation, 0);
  assert.equal(third.throughSequence, 2);
  assert.equal(third.dropped, 0);
  assert.equal(third.entries.length, 2);
  // Acknowledging the first boundary clears only its facts; fact 2 stays dirty.
  assert.equal(acknowledgeSaveSnapshotBoundary(journal, first), 1);
  assert.equal(journal.pending, 1);
  // Cap-drop pin: fill the 16-cap journal, one more attempt drops (dropped moves,
  // throughSequence and pending do not).
  for (let i = 0; i < 15; i++) journal.record(PLAYER, { id: 'fill-' + i });
  assert.equal(journal.pending, 16);
  const preCap = captureSaveSnapshotBoundary(journal, { tick: 8, simTime: 2.5 });
  assert.equal(journal.record(PLAYER, { id: 'overflow' }), false, 'cap-drop is refused, not queued');
  const postCap = captureSaveSnapshotBoundary(journal, { tick: 8, simTime: 2.5 });
  assert.equal(postCap.dropped, preCap.dropped + 1, 'cap-drop moves dropped');
  assert.equal(postCap.throughSequence, preCap.throughSequence, 'cap-drop leaves throughSequence');
  assert.equal(postCap.entries.length, 16, 'the dropped fact is not in the page; pending conserved at cap');
  // Reset pin: generation (epoch) moves even though sequence/dropped restart at 0.
  journal.reset();
  const postReset = captureSaveSnapshotBoundary(journal, { tick: 8, simTime: 2.5 });
  assert.equal(postReset.generation, preCap.generation + 1, 'reset moves generation');
  assert.equal(postReset.throughSequence, 0);
  assert.equal(postReset.dropped, 0);
  assert.equal(journal.pending, 0);
});

test('(d) exit retry with no mutation between attempts reuses the sealed capture (capture count 1)', async t => {
  const { save, state } = await campaignFlight(t);
  state.player.credits = 1111;
  save.recordDirty(PLAYER, { reason: 'sealed' });
  let captures = 0;
  const originalSerialize = save.serializeData;
  save.serializeData = function (...args) { captures++; return originalSerialize.apply(this, args); };
  t.after(() => { delete save.serializeData; });
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  const restore = gateWrites(save, async (index, args, delegate) => {
    if (index === 1) {
      started.resolve();
      await gate.promise;
      return { ok: false, reason: 'save_worker_failed' };
    }
    return delegate(...args);
  });
  t.after(restore);
  const writing = save.requestExitAutosave({ paced: true });
  await started.promise;
  gate.resolve();
  assert.equal(await writing, true);
  assert.equal(captures, 1, 'identical immutable work is not recaptured when the journal triple did not move');
  assert.equal(save._dirtyJournal.pending, 0);
  assert.equal(await reopenedCredits(save, 'auto'), 1111);
});

test('(d) independent flushes recapture live state: journal generation alone cannot prove data identity', async t => {
  // The journal triple tracks journal facts only. Live fields (credits, tick) mutate
  // without recording, so reusing sealed data across independent flushes keyed on the
  // triple would lose writes (the save-exit-quota credits route). Two flushes over
  // unchanged state still produce canonically equal reopened data.
  const { save, state } = await campaignFlight(t);
  state.player.credits = 7777;
  assert.equal(await save.saveAsync('quick'), true);
  const first = JSON.parse(await save.exportSlotAsync('quick'));
  assert.equal(await save.saveAsync('quick'), true);
  const second = JSON.parse(await save.exportSlotAsync('quick'));
  for (const env of [first, second]) {
    delete env.savedAt;
    env.data.meta.lastSavedAt = '';
  }
  assert.deepEqual(second.data, first.data);
  assert.equal(second.data.player.credits, 7777);
});

// (e) Fix-round regression: a mutation recorded during a SUCCESSFUL exit flight.
// Before-trace on frozen code (rev 62846bff): _runPacedSaveChain recaptured for the
// failed-flight retry and for awaits before dispatch, but after a successful
// _writeSnapshot it published and acked the sealed boundary (:1320-1321) with no
// staleness recheck. Quit does not quiesce the sim, so a producer firing during
// the final flight left its fact only in the in-memory journal: prepareForQuit
// returned ok, pending stayed 1 in memory (ack scoped to the old boundary), the
// session was discarded, and reopened bytes held the pre-flight value. On frozen
// code (e1) therefore sees one write, one capture, pending 1 and stale bytes;
// (e2) sees the retry's 2222, never the retry-flight 3333. The fix loops
// recapture+rewrite inside the same paced exit job until the written boundary is
// current, publishing/acking only the final one. (e3) is the clean-exit control:
// it passes before and after, pinning that the loop adds no spurious rewrite.

function countExitCompletions(events) {
  return events.filter(e => e.name === 'save:completed' && e.payload.slot === 'auto'
    && e.payload.trigger === 'exit_to_menu').length;
}

function countCaptures(save, t) {
  let captures = 0;
  const originalSerialize = save.serializeData;
  save.serializeData = function (...args) { captures++; return originalSerialize.apply(this, args); };
  t.after(() => { delete save.serializeData; });
  return () => captures;
}

test('(e) mutation during a successful exit flight is recaptured and rewritten before quit succeeds', async t => {
  const { save, state, events } = await campaignFlight(t);
  state.player.credits = 1111;
  save.recordDirty(PLAYER, { reason: 'before-capture' });
  const captures = countCaptures(save, t);
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  let writes = 0;
  const restore = gateWrites(save, async (index, args, delegate) => {
    writes++;
    if (index === 1) {
      started.resolve();
      await gate.promise;
    }
    return delegate(...args);
  });
  t.after(restore);
  events.length = 0;
  const quit = save.prepareForQuit();
  await started.promise;
  state.player.credits = 2222;
  save.recordDirty(PLAYER, { reason: 'during-successful-exit-flight' });
  gate.resolve();
  assert.ok((await quit).ok, 'quit succeeds once the final flush is durable');
  assert.equal(writes, 2, 'the stale successful flight is recaptured and rewritten');
  assert.equal(captures(), 2, 'the rewrite recaptures at the latest generation, not the sealed snapshot');
  assert.equal(countExitCompletions(events), 1, 'only the final boundary is published');
  assert.equal(save._dirtyJournal.pending, 0, 'only the final boundary is acknowledged');
  assert.equal(await reopenedCredits(save, 'auto'), 2222,
    'reopened state carries the mutation made during the successful exit flight');
});

test('(e) mutation during the exit retry flight loops again to the latest generation', async t => {
  const { save, state, events } = await campaignFlight(t);
  state.player.credits = 1111;
  save.recordDirty(PLAYER, { reason: 'before-capture' });
  const captures = countCaptures(save, t);
  const gate1 = Promise.withResolvers();
  const started1 = Promise.withResolvers();
  const gate2 = Promise.withResolvers();
  const started2 = Promise.withResolvers();
  let writes = 0;
  const restore = gateWrites(save, async (index, args, delegate) => {
    writes++;
    if (index === 1) {
      started1.resolve();
      await gate1.promise;
      return { ok: false, reason: 'save_worker_failed' };
    }
    if (index === 2) {
      started2.resolve();
      await gate2.promise;
    }
    return delegate(...args);
  });
  t.after(restore);
  events.length = 0;
  const quit = save.prepareForQuit();
  await started1.promise;
  state.player.credits = 2222;
  save.recordDirty(PLAYER, { reason: 'during-failed-exit-flight' });
  gate1.resolve();
  await started2.promise;
  state.player.credits = 3333;
  save.recordDirty(PLAYER, { reason: 'during-retry-flight' });
  gate2.resolve();
  assert.ok((await quit).ok, 'quit succeeds once the final flush is durable');
  assert.equal(writes, 3, 'failed flight, retry, then the stale-success rewrite');
  assert.equal(captures(), 3, 'retry recaptures the first mutation; the loop recaptures the second');
  assert.equal(countExitCompletions(events), 1, 'only the final boundary is published');
  assert.equal(save._dirtyJournal.pending, 0, 'only the final boundary is acknowledged');
  assert.equal(await reopenedCredits(save, 'auto'), 3333,
    'reopened state carries the mutation made during the retry flight');
});

// (e) Loop-again pin: (e) above mutates during the first successful flight and
// (e2) during the retry flight — each needs exactly one loop iteration, so a
// while->if mutant at the stale-success loop survives both. Mutating during
// the REWRITE flight itself forces a second iteration: a once-only loop
// publishes the 3333 boundary with the 4444 fact still pending.
test('(e) mutation during the stale-success rewrite flight loops again to the latest generation', async t => {
  const { save, state, events } = await campaignFlight(t);
  state.player.credits = 1111;
  save.recordDirty(PLAYER, { reason: 'before-capture' });
  const captures = countCaptures(save, t);
  const gate1 = Promise.withResolvers(); const started1 = Promise.withResolvers();
  const gate2 = Promise.withResolvers(); const started2 = Promise.withResolvers();
  const gate3 = Promise.withResolvers(); const started3 = Promise.withResolvers();
  let writes = 0;
  const restore = gateWrites(save, async (index, args, delegate) => {
    writes++;
    if (index === 1) {
      started1.resolve();
      await gate1.promise;
      return { ok: false, reason: 'save_worker_failed' };
    }
    if (index === 2) { started2.resolve(); await gate2.promise; }
    if (index === 3) { started3.resolve(); await gate3.promise; }
    return delegate(...args);
  });
  t.after(restore);
  events.length = 0;
  const quit = save.prepareForQuit();
  await started1.promise;
  state.player.credits = 2222;
  save.recordDirty(PLAYER, { reason: 'during-failed-flight' });
  gate1.resolve();
  await started2.promise;
  state.player.credits = 3333;
  save.recordDirty(PLAYER, { reason: 'during-retry-flight' });
  gate2.resolve();
  await started3.promise;
  state.player.credits = 4444;
  save.recordDirty(PLAYER, { reason: 'during-rewrite-flight' });
  gate3.resolve();
  assert.ok((await quit).ok, 'quit succeeds once the final flush is durable');
  assert.equal(writes, 4, 'failed flight, retry, rewrite, then the second rewrite');
  assert.equal(captures(), 4, 'each stale flight recaptures at the latest generation');
  assert.equal(countExitCompletions(events), 1, 'only the final boundary is published');
  assert.equal(save._dirtyJournal.pending, 0, 'only the final boundary is acknowledged');
  assert.equal(await reopenedCredits(save, 'auto'), 4444,
    'reopened state carries the mutation made during the rewrite flight');
});

test('(e) clean exit flight writes exactly once (generation unchanged, no spurious rewrite)', async t => {
  const { save, state, events } = await campaignFlight(t);
  state.player.credits = 1111;
  save.recordDirty(PLAYER, { reason: 'before-capture' });
  const captures = countCaptures(save, t);
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  let writes = 0;
  const restore = gateWrites(save, async (index, args, delegate) => {
    writes++;
    if (index === 1) {
      started.resolve();
      await gate.promise;
    }
    return delegate(...args);
  });
  t.after(restore);
  events.length = 0;
  const quit = save.prepareForQuit();
  await started.promise;
  const tripleDuringFlight = [save._dirtyJournal.generation, save._dirtyJournal.sequence, save._dirtyJournal.dropped];
  gate.resolve();
  assert.ok((await quit).ok);
  assert.equal(writes, 1, 'no mutation during the flight, so no rewrite');
  assert.equal(captures(), 1, 'the sealed capture is written as-is');
  assert.deepEqual([save._dirtyJournal.generation, save._dirtyJournal.sequence, save._dirtyJournal.dropped],
    tripleDuringFlight, 'the journal triple never moved during the flight');
  assert.equal(countExitCompletions(events), 1);
  assert.equal(save._dirtyJournal.pending, 0);
  assert.equal(await reopenedCredits(save, 'auto'), 1111);
});

// Cap-drop exercise (reviewer-3 gap): the dropped counter is the ONLY triple field
// a cap-hit attempt moves, so a dropped-only mutation during a paced exit flight
// must still recapture — and a clean redispatch after ack must not.
test('(d) cap-drop during a paced exit flight recaptures; clean redispatch after ack does not', async t => {
  const { save, state, events } = await campaignFlight(t);
  // Journal capacity is the createSaveDirtyJournal default (256): fill pending to
  // the cap so the during-flight attempt is a cap-drop (dropped++), not an accept.
  state.player.credits = 1111;
  for (let i = 0; i < 256; i++) save.recordDirty(PLAYER, { reason: 'fill-' + i });
  assert.equal(save._dirtyJournal.pending, 256, 'journal filled to its pending cap');
  assert.equal(save._dirtyJournal.dropped, 0);
  const captures = countCaptures(save, t);
  const gate1 = Promise.withResolvers();
  const started1 = Promise.withResolvers();
  const gate2 = Promise.withResolvers();
  const started2 = Promise.withResolvers();
  let writes = 0;
  const restore = gateWrites(save, async (index, args, delegate) => {
    writes++;
    if (index === 1) {
      started1.resolve();
      await gate1.promise;
      return { ok: false, reason: 'save_worker_failed' };
    }
    if (index === 3) {
      started2.resolve();
      await gate2.promise;
      return { ok: false, reason: 'save_worker_failed' };
    }
    return delegate(...args);
  });
  t.after(restore);
  events.length = 0;
  const firstExit = save.requestExitAutosave({ paced: true });
  await started1.promise;
  // During the flight: a real mutation whose dirty fact hits the full journal.
  state.player.credits = 2222;
  assert.equal(save.recordDirty(PLAYER, { reason: 'cap-drop-during-flight' }), false,
    'the over-cap attempt is dropped, not queued');
  assert.equal(save._dirtyJournal.dropped, 1, 'cap-drop moved the dropped counter');
  assert.equal(save._dirtyJournal.pending, 256, 'pending conserved at cap while the flight is sealed');
  gate1.resolve();
  assert.equal(await firstExit, true, 'the exit retry succeeds');
  assert.equal(writes, 2, 'failed flight plus the recaptured retry');
  assert.equal(captures(), 2, 'dropped moved during the flight, so the retry recaptures');
  assert.equal(save._dirtyJournal.pending, 0, 'the recaptured boundary acknowledges the conserved facts');
  assert.equal(save._dirtyJournal.dropped, 1, 'ack does not reset the dropped counter');
  assert.equal(await reopenedCredits(save, 'auto'), 2222,
    'reopened state carries the mutation whose fact was cap-dropped');
  // Clean redispatch after ack: a failed first write with NO mutation during the
  // flight reuses the sealed capture on retry — capture count does not grow.
  state.player.credits = 3333;
  save.recordDirty(PLAYER, { reason: 'clean-redispatch' });
  const capturesBeforeClean = captures();
  const secondExit = save.requestExitAutosave({ paced: true });
  await started2.promise;
  gate2.resolve();
  assert.equal(await secondExit, true, 'the clean retry succeeds');
  assert.equal(writes, 4, 'failed flight plus the reused-seal retry');
  assert.equal(captures() - capturesBeforeClean, 1,
    'clean dispatch captures once; the retry reuses the seal (no triple movement, no recapture)');
  assert.equal(save._dirtyJournal.pending, 0);
  assert.equal(await reopenedCredits(save, 'auto'), 3333);
});

// (f) Per-claim press-stamp fences for the restore failure tail. The session
// singleton (_restoreSessionPressSeq, stamped at session open and never
// cleared) must not decide a later claim's fate: stamped claims (loadAsync /
// import lane) fence on the acceptPressSeq they noted at entry. Mutant map:
// reading the singleton in _beginLoadFailure/_deferredCaptureFailure makes
// (f1) suppress a genuine failure and (f2) publish a superseded one;
// dropping the locale-leg stale return makes (f2) publish; dropping the
// capture/deferred fences makes (f3)/(f4) publish restore_prepare_failed /
// load_failed over a successor; dropping the rollback-bump rebase makes
// (f5) lose the successor (restore calls stuck at 2, veil stranded).

function saveErrorEvents(events, reason) {
  return events.filter(e => e.name === 'save:error' && (!reason || e.payload.reason === reason));
}

// Loads read a real file store, so the budget is wall time: a count of event-loop turns
// runs out in a fraction of a second on a slow disk while the load is still reading.
async function untilTrue(predicate, label) {
  const deadline = performance.now() + 30_000;
  while (performance.now() < deadline) {
    if (predicate()) return;
    await new Promise(r => setImmediate(r));
  }
  assert.fail('timed out waiting for ' + label);
}

async function flushTicks(n = 60) {
  for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r));
}

// helpers.prepareLocale is the production seam (ensureLocaleReady); stub it
// per test and remove the own-property stub afterwards.
function stubPrepareLocale(save, t, handler) {
  const had = Object.prototype.hasOwnProperty.call(save.helpers, 'prepareLocale');
  const prev = save.helpers.prepareLocale;
  save.helpers.prepareLocale = handler;
  t.after(() => { if (had) save.helpers.prepareLocale = prev; else delete save.helpers.prepareLocale; });
}

// Park every listSlots call after the first (the claim under test) until the
// returned gate resolves: a successor press lands (and stamps) but cannot
// reach its restore lane.
function gateListSlotsAfter(save, t) {
  const original = save.listSlots;
  const gate = Promise.withResolvers();
  let calls = 0;
  save.listSlots = async function (...args) {
    calls++;
    if (calls > 1) await gate.promise;
    return original.apply(save, args);
  };
  t.after(() => { delete save.listSlots; });
  return { gate, calls: () => calls };
}

test('(f) genuine locale rejection after a completed load still publishes (per-claim press stamp)', async t => {
  const { save, state, bus, events } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  let localeCalls = 0;
  stubPrepareLocale(save, t, async () => {
    localeCalls++;
    if (localeCalls === 1) return;
    // Stage the chunk-level loading flip exactly where _restoreChunks makes
    // it, then reject pre-open like ensureLocaleReady does.
    state.mode = 'loading';
    save._restoreModeBeforeLoading = 'flight';
    throw new Error('locale boom');
  });
  assert.equal(await save.loadAsync('quick'), true, 'first load completes');
  assert.equal(save._restoreSessionPressSeq, save._loadPressSeq,
    'premise: the session singleton holds the completed load press and is never cleared');
  state.mode = 'flight';
  const modeEvents = [];
  bus.on('mode:changed', p => modeEvents.push(p));
  events.length = 0;
  bus.emit('game:load', { slot: 'quick' });
  await untilTrue(() => saveErrorEvents(events, 'load_failed').length === 1, 'genuine load_failed');
  assert.equal(saveErrorEvents(events, 'load_failed')[0].payload.slot, 'quick');
  assert.equal(state.mode, 'flight', 'stranded loading mode handed back');
  assert.deepEqual(modeEvents.filter(e => e.previousMode === 'loading'),
    [{ mode: 'flight', previousMode: 'loading' }]);
});

test('(f) locale rejection of a superseded claim emits nothing after its successor completed', async t => {
  const { save, state, bus, events } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  state.player.credits = 9999;
  const entered = Promise.withResolvers();
  const gate = Promise.withResolvers();
  let localeCalls = 0;
  stubPrepareLocale(save, t, async () => {
    localeCalls++;
    if (localeCalls === 1) { entered.resolve(); await gate.promise; }
  });
  bus.emit('game:load', { slot: 'quick' }); // B parks inside prepareLocale
  await entered.promise;
  bus.emit('game:load', { slot: 'quick' }); // C presses and completes
  await untilTrue(() => events.some(e => e.name === 'save:loaded'), 'successor load');
  assert.equal(state.player.credits, 1111, 'successor restored its world');
  events.length = 0;
  gate.reject(new Error('locale boom'));
  await flushTicks();
  assert.deepEqual(saveErrorEvents(events), [],
    'superseded B publishes nothing: no forged load_failed for the presenter to latch against C');
  assert.equal(state.player.credits, 1111, 'B does not roll back over C');
});

// (f3) The eager async rollback capture (_captureRollbackSnapshotAsync)
// yields at frame boundaries; a successor press landing during the yield
// must fence the restore_prepare_failed emit at the capture site. The real
// capture runs; its refusal is forced by corrupting the captured graph
// during the parked yield (and throwing at the second yield as backstop).
// Yield counting starts after the claim's _prepareValidatedEnvelope leg,
// which spends the first two _restoreFrameYield calls (1598/1602) before
// the capture's own yields (2841/2846) — parking/throwing at #1/#2 would
// abort the load in that pre-restore lane instead of inside the capture.
function armRollbackCaptureFailure(save, t) {
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  let yields = 0;
  let captured = null;
  const originalSerialize = save.serializeData;
  save.serializeData = function (...args) {
    captured = originalSerialize.apply(this, args);
    return captured;
  };
  save._restoreFrameYield = async function () {
    yields++;
    // #1/#2 are _prepareValidatedEnvelope's pre-restore yields; the capture
    // parks at its first yield (#3) and refuses at its second (#4).
    if (yields === 3) { entered.resolve(); await gate.promise; }
    if (yields === 4) throw new Error('capture yield boom');
  };
  t.after(() => { delete save.serializeData; delete save._restoreFrameYield; });
  return {
    gate,
    entered,
    corrupt() {
      if (!captured) return;
      captured.player = null;
      captured.entities = null;
      captured.meta = null;
    },
  };
}

test('(f) successor press during the async rollback-capture yield fences restore_prepare_failed', async t => {
  const { save, state, bus, events } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  state.mode = 'paused'; // frozen boundary: eager async capture lane
  const rig = armRollbackCaptureFailure(save, t);
  gateListSlotsAfter(save, t);
  const claim = save.loadAsync('quick');
  await rig.entered.promise;
  bus.emit('game:load', { slot: 'quick' }); // successor press; its scan parks
  rig.corrupt();
  rig.gate.resolve();
  assert.equal(await claim, false);
  assert.deepEqual(saveErrorEvents(events, 'restore_prepare_failed'), [],
    'no restore_prepare_failed is published over the successor press');
  assert.deepEqual(saveErrorEvents(events, 'load_failed'), []);
});

test('(f) unpressed async rollback-capture failure still publishes restore_prepare_failed', async t => {
  const { save, state, events } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  state.mode = 'paused';
  const rig = armRollbackCaptureFailure(save, t);
  const claim = save.loadAsync('quick');
  await rig.entered.promise;
  rig.corrupt();
  rig.gate.resolve();
  assert.equal(await claim, false);
  const failures = saveErrorEvents(events, 'restore_prepare_failed');
  assert.equal(failures.length, 1, 'sequence equality still owns its receipt');
  assert.equal(failures[0].payload.slot, 'quick');
  assert.equal(failures[0].payload.rollback, 'unavailable');
});

// (f4) A deferred-wrapper catch is the last emit site: it fires only for a
// throw escaping _handleLoadFailureAsync during the deferred re-run.
// _beginLoadFailure is stubbed to throw that escape (the documented seam
// _restorePreparedEnvelopeAsync prefers is stubbed for the restore itself);
// the claim, the deferral queue and the successor press are all live.
function stubRestoreAsync(save, t, onCall) {
  let calls = 0;
  save._restoreAsync = async function (data, slot, options) {
    calls++;
    const session = save._openRestoreSession(data, slot, options);
    return onCall(calls, session, options);
  };
  t.after(() => { delete save._restoreAsync; });
  return () => calls;
}

function deferredWrapperFixture(save, t, pressSuccessor) {
  const aGate = Promise.withResolvers();
  const aEntered = Promise.withResolvers();
  const calls = stubRestoreAsync(save, t, async (call, session) => {
    if (call === 1) {
      aEntered.resolve();
      await aGate.promise;
      return save._closeRestoreSession(session, null);
    }
    if (pressSuccessor) save.bus.emit('game:load', { slot: 'quick' });
    return save._closeRestoreSession(session, new Error('restore boom'));
  });
  save._beginLoadFailure = () => { throw new Error('begin boom'); };
  t.after(() => { delete save._beginLoadFailure; });
  // Successor scans (3rd listSlots) park forever; claim A is 1st, D is 2nd.
  const originalListSlots = save.listSlots;
  let listCalls = 0;
  save.listSlots = async function (...args) {
    listCalls++;
    if (listCalls >= 3) await new Promise(() => {});
    return originalListSlots.apply(save, args);
  };
  t.after(() => { delete save.listSlots; });
  return { aGate, aEntered, calls };
}

test('(f) deferred-wrapper failure after a successor press publishes nothing', async t => {
  const { save, state, events } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  const rig = deferredWrapperFixture(save, t, true);
  const a = save.loadAsync('quick');
  await rig.aEntered.promise;
  assert.equal(await save.loadAsync('quick'), true, 'D defers whole behind A session');
  rig.aGate.resolve();
  assert.equal(await a, true);
  await flushTicks();
  assert.equal(rig.calls(), 2, 'the deferred claim re-ran exactly once');
  assert.deepEqual(saveErrorEvents(events, 'load_failed'), [],
    'the wrapper catch stays silent over the successor press');
});

test('(f) deferred-wrapper failure with no successor press still publishes load_failed', async t => {
  const { save, state, events } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  const rig = deferredWrapperFixture(save, t, false);
  const a = save.loadAsync('quick');
  await rig.aEntered.promise;
  assert.equal(await save.loadAsync('quick'), true, 'D defers whole behind A session');
  rig.aGate.resolve();
  assert.equal(await a, true);
  await untilTrue(() => saveErrorEvents(events, 'load_failed').length === 1, 'wrapper load_failed');
  assert.equal(rig.calls(), 2, 'the deferred claim re-ran exactly once');
  const failure = saveErrorEvents(events, 'load_failed')[0];
  assert.equal(failure.payload.slot, 'quick');
  assert.equal('rollback' in failure.payload, false,
    'the receipt is the wrapper catch emit, not a _begin/_end tail emit');
});

// (f5) Race-6c mirror through stamped claims: a press landing during a
// failing outer restore supersedes its tail, the rollback session bumps
// _restoreSequence, and the successor must rebase across that bump and run
// exactly once. Pre-fix the successor settled handled at the stale check
// with the veil stranded (restore calls stuck at 2).
test('(f) press-successor of a rolled-back failure rebases across the rollback bump and restores once', async t => {
  const { save, state, bus, events } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  state.mode = 'paused'; // frozen boundary: real rollback snapshot captured
  const calls = stubRestoreAsync(save, t, async (call, session) => {
    if (call === 1) {
      state.mode = 'loading';
      save._restoreModeBeforeLoading = 'flight';
      bus.emit('game:load', { slot: 'quick' }); // B press; its scan parks
      return save._closeRestoreSession(session, new Error('A restore boom'));
    }
    return save._closeRestoreSession(session, null); // rollback, then B
  });
  const slots = gateListSlotsAfter(save, t);
  const a = save.loadAsync('quick');
  assert.equal(await a, false, 'A settles failed');
  assert.equal(calls(), 2, 'A failed and its rollback ran');
  assert.deepEqual(saveErrorEvents(events, 'load_failed'), [],
    'A tail is fenced by the B press');
  slots.gate.resolve();
  await untilTrue(() => calls() === 3, 'successor restore');
  await flushTicks(30);
  assert.equal(calls(), 3, 'successor restore ran exactly once after the rollback');
  assert.deepEqual(saveErrorEvents(events), [], 'no failure receipt from A or B');
  assert.equal(save._restoring, false);
});

test('(f) genuine unpressed rolled-back failure still publishes load_failed', async t => {
  const { save, state, events } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  state.mode = 'paused';
  const calls = stubRestoreAsync(save, t, async (call, session) => {
    if (call === 1) {
      state.mode = 'loading';
      save._restoreModeBeforeLoading = 'flight';
      return save._closeRestoreSession(session, new Error('A restore boom'));
    }
    return save._closeRestoreSession(session, null);
  });
  assert.equal(await save.loadAsync('quick'), false);
  assert.equal(calls(), 2, 'the rollback restore ran');
  const failures = saveErrorEvents(events, 'load_failed');
  assert.equal(failures.length, 1, 'with no successor press the receipt still publishes');
  assert.equal(failures[0].payload.slot, 'quick');
  assert.equal(failures[0].payload.rollback, 'restored');
});

// (f6) Secondary quit window: a mutation recorded after the final exit
// flight settled, during prepareForQuit's profile drain, must re-fly the
// exit save before quit succeeds (same loop semantics as the paced chain's
// stale-success loop). Pre-fix: pending stays 1 and reopened bytes are stale.
test('(f) mutation during the quit profile drain re-flies the exit save', async t => {
  const { save, state } = await campaignFlight(t);
  state.player.credits = 1111;
  save.recordDirty(PLAYER, { reason: 'before-quit' });
  let writes = 0;
  const restore = gateWrites(save, async (index, args, delegate) => {
    writes++;
    return delegate(...args);
  });
  t.after(restore);
  const originalDrain = save.drainProfileWrites;
  let drains = 0;
  save.drainProfileWrites = async function () {
    drains++;
    if (drains === 1) {
      state.player.credits = 2222;
      save.recordDirty(PLAYER, { reason: 'during-profile-drain' });
      return { ok: true };
    }
    return originalDrain.apply(save);
  };
  t.after(() => { delete save.drainProfileWrites; });
  assert.ok((await save.prepareForQuit()).ok, 'quit succeeds once the drain mutation is durable');
  assert.equal(writes, 2, 'exit flight plus the post-drain re-fly');
  assert.equal(save._dirtyJournal.pending, 0);
  assert.equal(await reopenedCredits(save, 'auto'), 2222,
    'reopened state carries the mutation made during the profile drain');
});

// (f) Loop-again pin for the quit re-fly loop: the (f) pin above mutates
// during the FIRST profile drain only, so one re-fly completes quit and a
// while->if mutant at prepareForQuit's loop survives it. Mutating during the
// SECOND drain forces a second re-fly: a once-only loop exits with the
// second fact pending and stale reopened bytes.
test('(f) mutation during the second quit profile drain re-flies again', async t => {
  const { save, state } = await campaignFlight(t);
  state.player.credits = 1111;
  save.recordDirty(PLAYER, { reason: 'before-quit' });
  let writes = 0;
  const restore = gateWrites(save, async (index, args, delegate) => {
    writes++;
    return delegate(...args);
  });
  t.after(restore);
  const originalDrain = save.drainProfileWrites;
  let drains = 0;
  save.drainProfileWrites = async function () {
    drains++;
    if (drains === 1) {
      state.player.credits = 2222;
      save.recordDirty(PLAYER, { reason: 'during-first-drain' });
      return { ok: true };
    }
    if (drains === 2) {
      state.player.credits = 3333;
      save.recordDirty(PLAYER, { reason: 'during-second-drain' });
      return { ok: true };
    }
    return originalDrain.apply(save);
  };
  t.after(() => { delete save.drainProfileWrites; });
  assert.ok((await save.prepareForQuit()).ok, 'quit succeeds once both drain mutations are durable');
  assert.equal(writes, 3, 'exit flight plus one re-fly per mutated drain');
  assert.equal(drains, 3, 'each re-fly drains again; the last drain is clean');
  assert.equal(save._dirtyJournal.pending, 0);
  assert.equal(await reopenedCredits(save, 'auto'), 3333,
    'reopened state carries the mutation made during the second drain');
});

// (g) Capture-time recapture: the boundary stamps before serializeData reads
// state, so a fact recorded by a producer firing inside serialize itself has
// moved the triple before dispatch. The pre-dispatch refresh must recapture
// so the single write carries it (deleting _recaptureIfStale at :1290 leaves
// one capture, stale bytes, pending 1). Complements (a3), whose mutation lands
// during the prior-write await rather than inside the capture.
test('(g) mutation recorded during paced capture itself recaptures before dispatch (one write, latest bytes)', async t => {
  const { save, state } = await campaignFlight(t);
  state.player.credits = 1111;
  save.recordDirty(PLAYER, { reason: 'before-capture' });
  let captures = 0;
  const originalSerialize = save.serializeData;
  save.serializeData = function (...args) {
    const data = originalSerialize.apply(this, args);
    captures++;
    if (captures === 1) {
      state.player.credits = 2222;
      save.recordDirty(PLAYER, { reason: 'during-capture' });
    }
    return data;
  };
  t.after(() => { delete save.serializeData; });
  let writes = 0;
  const restore = gateWrites(save, async (index, args, delegate) => {
    writes++;
    return delegate(...args);
  });
  t.after(restore);
  assert.equal(await save.saveAsync('quick'), true);
  assert.equal(captures, 2, 'the during-capture fact moved the triple, so dispatch recaptures');
  assert.equal(writes, 1, 'recapture lands before the single dispatch, not as a rewrite');
  assert.equal(save._dirtyJournal.pending, 0);
  assert.equal(await reopenedCredits(save, 'quick'), 2222,
    'the single dispatched write carries the during-capture mutation');
});

// (g) Shared-batch recapture pin: finishSaveStep seals ONE batch for a manual
// save and the same-turn exit save. The exit job reuses the batch seal, awaits
// the manual flight, and must recapture when a during-flight fact moves the
// triple — _recaptureIfStale first deletes the batch fields so the recapture
// reseals instead of reusing them. Deleting those deletes leaves the exit
// write on the sealed 1111 data with the 2222 fact still pending (the
// unbatched (g)/(a3) pins cannot see it: batch is null there).
test('(g) shared-batch exit recapture reseals after a during-manual-flight mutation', async t => {
  const { save, state } = await campaignFlight(t);
  state.player.credits = 1111;
  save.recordDirty(PLAYER, { reason: 'before-step' });
  const captures = countCaptures(save, t);
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  let writes = 0;
  const restore = gateWrites(save, async (index, args, delegate) => {
    writes++;
    if (index === 1) { started.resolve(); await gate.promise; }
    return delegate(...args);
  });
  t.after(restore);
  save.beginSaveStep();
  const manual = save.saveAsync('quick', { reason: 'manual' });
  const exit = save.requestExitAutosave({ paced: true });
  save.finishSaveStep();
  await started.promise;
  state.player.credits = 2222;
  save.recordDirty(PLAYER, { reason: 'during-manual-flight' });
  gate.resolve();
  assert.equal(await manual, true);
  assert.equal(await exit, true);
  assert.equal(writes, 2, 'one write per save; the exit recapture is not a third flight');
  assert.equal(captures(), 2, 'manual capture plus the exit recapture after the during-flight fact');
  assert.equal(save._dirtyJournal.pending, 0, 'the recaptured boundary acknowledges both facts');
  assert.equal(await reopenedCredits(save, 'auto'), 2222,
    'the exit write carries the mutation made during the manual flight');
  assert.equal(await reopenedCredits(save, 'quick'), 1111,
    'the manual write keeps its own sealed snapshot');
});

// (g) Cap-drop through the stale-SUCCESS loop: dropped is the only triple
// field the during-flight attempt moves (journal at cap). A loop keyed on
// pending/sequence alone would publish the sealed 1111 bytes and ack them;
// the triple compare must rewrite with 2222 (the failed-flight retry variant
// is pinned in (d) above).
test('(g) cap-drop during a successful exit flight re-flies through the stale-success loop', async t => {
  const { save, state, events } = await campaignFlight(t);
  state.player.credits = 1111;
  for (let i = 0; i < 256; i++) save.recordDirty(PLAYER, { reason: 'fill-' + i });
  assert.equal(save._dirtyJournal.pending, 256, 'journal filled to its pending cap');
  const captures = countCaptures(save, t);
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  let writes = 0;
  const restore = gateWrites(save, async (index, args, delegate) => {
    writes++;
    if (index === 1) {
      started.resolve();
      await gate.promise;
    }
    return delegate(...args);
  });
  t.after(restore);
  events.length = 0;
  const quit = save.prepareForQuit();
  await started.promise;
  state.player.credits = 2222;
  assert.equal(save.recordDirty(PLAYER, { reason: 'cap-drop-during-success-flight' }), false,
    'the over-cap attempt is dropped, not queued');
  assert.equal(save._dirtyJournal.dropped, 1, 'cap-drop moved the dropped counter');
  gate.resolve();
  assert.ok((await quit).ok, 'quit succeeds once the final flush is durable');
  assert.equal(writes, 2, 'dropped moved during the successful flight, so the loop rewrites');
  assert.equal(captures(), 2, 'the rewrite recaptures at the latest generation');
  assert.equal(countExitCompletions(events), 1, 'only the final boundary is published');
  assert.equal(save._dirtyJournal.pending, 0, 'only the final boundary is acknowledged');
  assert.equal(save._dirtyJournal.dropped, 1, 'ack does not reset the dropped counter');
  assert.equal(await reopenedCredits(save, 'auto'), 2222,
    'reopened state carries the mutation whose fact was cap-dropped');
});

// (h) Defect-1 regression: the rollback-rebase record must hold the rollback
// session's OWN open bump. The rollback close drains the deferred successor
// synchronously and that successor opens (bumping again) inside the drain;
// correcting the record from live _restoreSequence after _restore returns
// therefore poisons throughSequence with the successor's bump, and the
// rebase then accepts a later claim stamped after the rollback but before
// the successor opened — overwriting the successor's committed world.
// Mutant map: unfixed post-return correction makes (h) see throughSequence
// one past the rollback bump, the later claim commit, and its credits win.
test('(h) rebase fence holds the rollback bump when rollback close drains its successor (sync lane)', async t => {
  const { save, state } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  state.player.credits = 2222;
  assert.equal(await save.saveAsync('w2'), true);
  state.player.credits = 3333;
  assert.equal(await save.saveAsync('w3'), true);
  const preparedA = save._prepareEnvelope(JSON.parse(await save.exportSlotAsync('quick')));
  const preparedB = save._prepareEnvelope(JSON.parse(await save.exportSlotAsync('w2')));
  assert.ok(preparedA.ok && preparedB.ok);
  // Park every listSlots scan (only the later claim scans in this pin).
  const dGate = Promise.withResolvers();
  const originalListSlots = save.listSlots;
  save.listSlots = async function (...args) {
    await dGate.promise;
    return originalListSlots.apply(save, args);
  };
  t.after(() => { delete save.listSlots; });
  let asyncCalls = 0;
  save._restoreAsync = async function (data, slot) {
    asyncCalls++;
    state.player.credits = data.player.credits;
    return { restored: true, slot };
  };
  t.after(() => { delete save._restoreAsync; });
  let syncCalls = 0;
  let seqR = null;
  let queuedB = null;
  let dPromise = null;
  save._restore = function (data, slot, options) {
    syncCalls++;
    const session = save._openRestoreSession(data, slot, options);
    if (options.rollback === true) {
      seqR = save._restoreSequence;
      const pB = save._noteLoadPress();
      queuedB = save._restorePreparedEnvelope(preparedB, 'w2', {
        acceptSeq: seqR, acceptEpoch: save._runEpoch, acceptPressSeq: pB,
      });
      dPromise = save.loadAsync('w3'); // stamps acceptSeq=seqR, parks at its scan
      return save._closeRestoreSession(session, null);
    }
    if (syncCalls === 1) {
      state.player.credits = 9999;
      return save._closeRestoreSession(session, new Error('A boom'));
    }
    state.player.credits = data.player.credits;
    return save._closeRestoreSession(session, null);
  };
  t.after(() => { delete save._restore; });
  const pA = save._noteLoadPress();
  const result = save._restorePreparedEnvelope(preparedA, 'quick', {
    acceptSeq: save._restoreSequence, acceptEpoch: save._runEpoch, acceptPressSeq: pA,
  });
  assert.equal(result, false, 'A settles failed after its rollback');
  assert.equal(queuedB, true, 'successor deferred whole behind the rollback session');
  assert.equal(syncCalls, 3, 'A, rollback, then the successor drained by rollback close');
  assert.equal(state.player.credits, 2222, 'successor committed W2 inside the rollback close drain');
  assert.equal(save._lastSupersededRollback.throughSequence, seqR,
    'the record holds the rollback bump, not the drained successor bump');
  dGate.resolve();
  assert.equal(await dPromise, true, 'later claim settles handled (stale), never commits');
  await flushTicks(20);
  assert.equal(asyncCalls, 0, 'later claim is rejected by the rebase fence');
  assert.equal(state.player.credits, 2222, 'W2 intact');
  assert.equal(syncCalls, 3);
});

// (h) Async twin of the defect-1 regression. The fixture stub opens its
// session synchronously when called — the same synchronous prefix the real
// _restoreAsync runs when no locale helper awaits first (the real lane's
// prepareLocale await between stale check and open makes the production
// ordering microtask-dependent; the handler fix stamps at open in both
// lanes regardless).
test('(h) rebase fence holds the rollback bump when rollback close drains its successor (async lane)', async t => {
  const { save, state } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  state.player.credits = 2222;
  assert.equal(await save.saveAsync('w2'), true);
  state.player.credits = 3333;
  assert.equal(await save.saveAsync('w3'), true);
  state.mode = 'paused'; // frozen boundary: eager async rollback capture for A
  const gateRB = Promise.withResolvers();
  const enteredRB = Promise.withResolvers();
  const dGate = Promise.withResolvers();
  const originalListSlots = save.listSlots;
  let listCalls = 0;
  save.listSlots = async function (...args) {
    listCalls++;
    if (listCalls >= 3) await dGate.promise; // A=1, successor=2, later claim=3 parks
    return originalListSlots.apply(save, args);
  };
  t.after(() => { delete save.listSlots; });
  let seqR = null;
  let dPromise = null;
  let asyncCalls = 0;
  save._restoreAsync = async function (data, slot, options) {
    asyncCalls++;
    const session = save._openRestoreSession(data, slot, options);
    if (options.rollback === true) {
      seqR = save._restoreSequence;
      save.loadAsync('w2'); // successor press; defers whole behind the rollback session
      enteredRB.resolve();
      await gateRB.promise;
      return save._closeRestoreSession(session, null);
    }
    if (asyncCalls === 1) {
      state.mode = 'loading';
      save._restoreModeBeforeLoading = 'flight';
      return save._closeRestoreSession(session, new Error('A boom'));
    }
    state.player.credits = data.player.credits;
    return save._closeRestoreSession(session, null);
  };
  t.after(() => { delete save._restoreAsync; });
  const a = save.loadAsync('quick');
  await enteredRB.promise;
  await untilTrue(() => save._pendingRunTransition != null, 'successor deferred behind rollback');
  // The successor has secured the deferral queue — the sync twin's ordering.
  // Only now press the later claim: it stamps acceptSeq=seqR (after the
  // rollback, before the successor opens in the drain) and parks at its
  // scan. Pressing it before the successor queued would make the successor
  // a scan-tail-superseded finishing op (the race-11 fence in loadAsync),
  // not the queued successor this pin is about.
  dPromise = save.loadAsync('w3');
  state.mode = 'flight'; // successor re-run takes the deferred-capture lane; stub opens in-drain
  gateRB.resolve();
  assert.equal(await a, false, 'A settles failed after its rollback');
  assert.equal(asyncCalls, 3, 'A, rollback, then the successor drained by rollback close');
  assert.equal(state.player.credits, 2222, 'successor committed W2 inside the rollback close drain');
  assert.equal(save._lastSupersededRollback.throughSequence, seqR,
    'the record holds the rollback bump, not the drained successor bump');
  dGate.resolve();
  assert.equal(await dPromise, true, 'later claim settles handled (stale), never commits');
  await flushTicks(20);
  assert.equal(asyncCalls, 3, 'later claim is rejected by the rebase fence');
  assert.equal(state.player.credits, 2222, 'W2 intact');
});
