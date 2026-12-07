// The translated-catalog idle warm must converge where requestIdleCallback does not exist.
//
// The fallback branch re-queued the same step with setTimeout(step, 0): it re-entered itself without ever
// taking a slice (the warm index only moved inside the idle callback), so Safari, older browsers and every
// Node test process spun a permanent zero-delay timer. The accessibility settings-parity test hung for
// that reason. The fallback now takes one slice per spaced tick, and none while the loading shell animates.
//
// FH1-TEXT-BOOT: the warm chain is a non-English-startup path now — an English boot (?locale= absent)
// does zero catalog work (see localization-english-boot-no-catalog.test.mjs), so the fallback spacing is
// exercised from a French startup locale, whose chain warms fr-FR ahead and es/de/pt in idle time.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import {
  FALLBACK_IDLE_WARM_DELAY_MS,
  FALLBACK_IDLE_WARM_LOADING_DELAY_MS,
  fallbackWarmDelayMs,
} from '../src/localization/idleWarmPolicy.js';

test('the fallback spacing is longer while the loading shell is on screen', () => {
  const visibleShell = { getElementById: () => ({ style: { display: 'block' }, classList: { contains: () => false } }) };
  const hiddenShell = { getElementById: () => ({ style: { display: 'none' }, classList: { contains: () => false } }) };
  assert.equal(fallbackWarmDelayMs(visibleShell), FALLBACK_IDLE_WARM_LOADING_DELAY_MS);
  assert.equal(fallbackWarmDelayMs(hiddenShell), FALLBACK_IDLE_WARM_DELAY_MS);
  assert.equal(fallbackWarmDelayMs(undefined), FALLBACK_IDLE_WARM_DELAY_MS, 'no document: spaced, never zero');
  assert.ok(FALLBACK_IDLE_WARM_DELAY_MS >= 16, 'a slice per frame or slower');
});

test('without requestIdleCallback a non-English startup warms idle locales in spaced slices, not a zero-delay spin', async () => {
  const delays = [];
  const realSetTimeout = globalThis.setTimeout;
  const realFetch = globalThis.fetch;
  globalThis.setTimeout = (fn, ms, ...rest) => { delays.push(ms ?? 0); return realSetTimeout(fn, ms, ...rest); };
  // A browser-like realm with no requestIdleCallback or document. It stays defined while
  // the background warm takes spaced slices after the assertions.
  globalThis.window = { location: { search: '?locale=fr-FR' } };
  globalThis.self = globalThis.window;
  const payload = JSON.parse(readFileSync(new URL('../src/localization/catalogs/en-US.generated.json', import.meta.url), 'utf8'));
  globalThis.fetch = async () => ({ ok: true, json: async () => payload });
  try {
    await import('../src/localization/gameLocalization.js');
    await new Promise((resolve) => realSetTimeout(resolve, 900));
  } finally {
    globalThis.setTimeout = realSetTimeout;
    globalThis.fetch = realFetch;
  }
  const zero = delays.filter((ms) => ms === 0).length;
  // Legitimate zero-delay timers are bounded: the fr-FR startup warm takes one tick per 400-row slice
  // (~18,700 inventory rows ≈ 47 ticks, mostly inside module eval) plus the ~10 phased warm steps. The
  // old fallback bug re-queued zero-delay timers without ever taking a slice — hundreds in 900 ms.
  assert.ok(zero <= 72, `${zero} zero-delay timers in 900 ms: the warm is spinning`);
  assert.ok(delays.length < 96, `${delays.length} timers scheduled in 900 ms`);
  assert.ok(delays.filter((ms) => ms === FALLBACK_IDLE_WARM_DELAY_MS).length >= 3,
    'idle locales are warmed one spaced slice at a time');
});
