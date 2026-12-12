// SHIFT-54 — a save with no known date is not described as a brand-new one.
//
// A kept or restored previous generation used to read "(an earlier generation)" when its stamp was
// missing, and "filed earlier today" for any stamp at or after now (so a clock that had moved
// claimed the save was fresh). A missing, unreadable or future stamp is now "date unknown", and a
// real same-day stamp still says "filed earlier today". The receipt shapes are the ones saveSystem
// emits: `save:backup {slot, source, savedAt}` where savedAt is `previousPrepared.env.savedAt ||
// null` (saveSystem.js `backupSavedAt`), and `save:recovered` with `recoveredSavedAt`.
import assert from 'node:assert/strict';
import test from 'node:test';

import { backupKeptLine, generationAge, recoveryNotice } from '../src/ui/screens/saveNotices.js';

const NOW = Date.parse('2026-10-08T12:00:00.000Z');

test('a missing, unreadable or future stamp is date unknown, never today', () => {
  for (const stamp of [null, undefined, '', 'not a date', '2027-01-01T00:00:00.000Z']) {
    assert.equal(generationAge(stamp, NOW), 'date unknown', String(stamp));
  }
  const kept = backupKeptLine({ slot: 'quick', source: 'previous_generation', savedAt: null }, NOW);
  assert.equal(kept.text, 'Previous generation kept (date unknown).');
  const restored = recoveryNotice({ slot: '2', failedReason: 'checksum', recoveredSavedAt: null, recoveredVersion: 12 }, NOW);
  assert.match(restored.text, /previous generation \(date unknown, version 12\)/);
  assert.doesNotMatch(`${kept.text} ${restored.text}`, /today|just now|earlier generation/);
});

test('a real stamp still reads as its age, and a stamp a moment ahead of the clock is today', () => {
  assert.equal(generationAge('2026-10-08T09:00:00.000Z', NOW), 'filed earlier today');
  assert.equal(generationAge('2026-10-07T09:00:00.000Z', NOW), '1 day older');
  assert.equal(generationAge('2026-10-05T12:00:00.000Z', NOW), '3 days older');
  // Within five minutes of the clock is the same machine's rounding, not a foreign stamp.
  assert.equal(generationAge('2026-10-08T12:02:00.000Z', NOW), 'filed earlier today');
});
