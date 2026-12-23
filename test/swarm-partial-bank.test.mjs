// Old runs can still have a secured balance. Only the remainder is at risk.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resetCrucibleMetaForTests, settleCrucibleRun, useCrucibleMetaClock } from '../src/systems/survivalRecords.js';

const SEED = 4242;

function memoryStorage() {
  const map = new Map();
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(key); },
  };
}

function settle(storage, fields) {
  return settleCrucibleRun({
    result: {
      seed: SEED,
      arenaId: 'helios_core',
      wave: fields.wavesCleared,
      wavesCleared: fields.wavesCleared,
      credits: fields.credits,
      securedCredits: fields.resultSecured,
      outcome: fields.outcome,
      cashOut: fields.cashOut === true,
      runId: fields.runId,
      score: 0,
      kills: 0,
      xp: 0,
      picks: [],
    },
    run: {
      kind: 'survival',
      ruleset: 'swarm',
      seed: SEED,
      wave: fields.wavesCleared,
      telemetry: fields.secured != null ? { securedBounty: fields.secured } : {},
    },
    storage,
  });
}

test('settlement composes secured salvage with whatever the ending pays on the remainder', () => {
  resetCrucibleMetaForTests();
  useCrucibleMetaClock(() => '2026-10-28T00:00:00.000Z');
  const storage = memoryStorage();

  // Death after banking half: the stamp comes home whole, the remainder pays the death law.
  const died = settle(storage, {
    outcome: 'defeat', wavesCleared: 10, credits: 110, secured: 50, runId: 'died-after-bank',
  });
  assert.equal(died.result.bankedBounty, 105);
  assert.equal(died.result.cashOut, false);

  // Walking away after a boss: secured + the whole remainder.
  const walked = settle(storage, {
    outcome: 'extracted', cashOut: true, wavesCleared: 10, credits: 200, secured: 50,
    runId: 'walked-after-bank',
  });
  assert.equal(walked.result.bankedBounty, 250);
  assert.equal(walked.result.cashOut, true);

  // An early cash-out (no boss cleared) halves only the remainder — the stamp is untouched.
  // C01-01/C01-03 cadence: a champion rides every fifth round through the win, so nine
  // cleared waves DO include a boss — "early" means below the wave-5 champion.
  const early = settle(storage, {
    outcome: 'extracted', cashOut: true, wavesCleared: 4, credits: 200, secured: 50,
    runId: 'early-walk-after-bank',
  });
  assert.equal(early.result.bankedBounty, 150);

  // An ending that pays nothing on the purse still cannot lose what was already banked.
  const aborted = settle(storage, {
    outcome: 'aborted', wavesCleared: 14, credits: 300, secured: 50, runId: 'aborted-after-bank',
  });
  assert.equal(aborted.result.bankedBounty, 50);

  // And a result that carries the figure flat — no live run in hand — banks it the same.
  const flat = settle(storage, {
    outcome: 'defeat', wavesCleared: 10, credits: 40, resultSecured: 30, runId: 'flat-stamp',
  });
  assert.equal(flat.result.bankedBounty, 50);
});
