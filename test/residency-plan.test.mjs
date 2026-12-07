import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  DEADLINE_CLASS,
  createFrameWallet,
} from '../src/render/residencyManager.js';
import { shouldContinueAdmissionSlice } from '../src/render/admissionSliceBudget.js';
import { PACED_FRAME_BUDGET_MS, FORCED_FRAME_BUDGET_MS, notePacedFrameSpend } from '../src/core/pacedSlice.js';

function fakeLedger({ paced = 0, forced = 0 } = {}) {
  const ledger = { paced, forced, notedPaced: [], notedForced: [] };
  ledger.api = {
    paced: () => ledger.paced,
    forced: () => ledger.forced,
    notePaced: (ms) => { ledger.notedPaced.push(ms); ledger.paced += ms; },
    noteForced: (ms) => { ledger.notedForced.push(ms); ledger.forced += ms; },
  };
  return ledger;
}

test('one frame wallet: each deadline class gets its own share of the one ledger, floored at zero', () => {
  const ledger = fakeLedger({ paced: 3, forced: 5 });
  const wallet = createFrameWallet(ledger.api);
  assert.equal(wallet.allowanceMs(DEADLINE_CLASS.BLOCKING), Infinity, 'the veil is up: the leg is not metered per turn');
  assert.equal(wallet.allowanceMs(DEADLINE_CLASS.GLASS), FORCED_FRAME_BUDGET_MS - 5);
  assert.equal(wallet.allowanceMs(DEADLINE_CLASS.RUNWAY), PACED_FRAME_BUDGET_MS - 3);
  assert.equal(wallet.allowanceMs(DEADLINE_CLASS.BACKGROUND), PACED_FRAME_BUDGET_MS - 3);
  ledger.paced = 40;
  ledger.forced = 40;
  assert.equal(wallet.allowanceMs(DEADLINE_CLASS.RUNWAY), 0, 'a spent frame gives a runway leg nothing, never a negative');
  assert.equal(wallet.allowanceMs(DEADLINE_CLASS.GLASS), 0);
  assert.equal(wallet.allowanceMs(DEADLINE_CLASS.BLOCKING), Infinity);
});

test('spending debits the ledger the class reads, and a veiled leg still debits the paced ledger', () => {
  const ledger = fakeLedger();
  const wallet = createFrameWallet(ledger.api);
  wallet.spend(2, DEADLINE_CLASS.BLOCKING);
  wallet.spend(1, DEADLINE_CLASS.RUNWAY);
  wallet.spend(4, DEADLINE_CLASS.GLASS);
  assert.deepEqual(ledger.notedPaced, [2, 1], 'later non-veiled lanes see what a veiled leg spent');
  assert.deepEqual(ledger.notedForced, [4]);
});

test('the admission slice always reads the shared paced ledger (no per-caller opt-in), after its minimum item', () => {
  const base = { startedAtMs: 0, nowMs: 1, targetMs: 6 };
  assert.equal(shouldContinueAdmissionSlice({ ...base, itemsDone: 1 }), true, 'a fresh frame continues inside its own cap');
  notePacedFrameSpend(PACED_FRAME_BUDGET_MS + 1);
  assert.equal(shouldContinueAdmissionSlice({ ...base, itemsDone: 0 }), true, 'the minimum item is never refused');
  assert.equal(shouldContinueAdmissionSlice({ ...base, itemsDone: 1 }), false,
    'one wallet: a frame whose paced budget is spent stops every lane after its minimum item');
});
