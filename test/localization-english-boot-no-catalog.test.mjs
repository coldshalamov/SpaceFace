// FH1-TEXT-BOOT — an English player's boot never loads the 2 MB translation catalog.
//
// English is the source language: every English string is already in the code. The boot warm
// chain (warmLocalizationCatalogs, invoked the way the full keyed entry invokes it at eval)
// used to fetch en-US.generated.json, build the reverse English→key index, scan readiness for
// every shipped locale and machine-fill the four translated catalogs — all paid during title
// and loading by a player who never leaves English. The rule now: an English startup locale
// (no ?locale= token) does zero catalog work; a non-English pick (?locale=, saved profile or
// Settings) loads the catalog on demand and still translates.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const CATALOG_URL = new URL('../src/localization/catalogs/en-US.generated.json', import.meta.url);
const BARKS_URL = new URL('../src/localization/barks.generated.json', import.meta.url);
const GLOBAL_NAMES = ['process', 'fetch', 'window', 'document', 'self', '__SPACEFACE_PRODUCTION__'];

function saveGlobals() {
  return Object.fromEntries(GLOBAL_NAMES.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
}

function restoreGlobals(saved) {
  for (const [key, descriptor] of Object.entries(saved)) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
}

/** A browser-like realm where fetch is the only catalog source, and every load and timer is counted. */
function installBrowserRealm({ search }) {
  const catalogText = readFileSync(CATALOG_URL, 'utf8');
  const barkPayload = JSON.parse(readFileSync(BARKS_URL, 'utf8'));
  const loads = { catalogFetches: 0, catalogParses: 0, barkFetches: 0, otherFetches: 0 };
  let scheduledTimers = 0;
  Object.assign(globalThis, {
    process: undefined, __SPACEFACE_PRODUCTION__: false,
    window: { location: { search } },
    document: { baseURI: 'https://game.example/' },
    self: { location: { href: 'https://game.example/src/localization/sourceText.js' } },
    async fetch(url) {
      const href = String(url);
      if (href.endsWith('/en-US.generated.json')) {
        loads.catalogFetches += 1;
        return { ok: true, json: async () => { loads.catalogParses += 1; return JSON.parse(catalogText); } };
      }
      if (href.endsWith('/barks.generated.json')) {
        loads.barkFetches += 1;
        return { ok: true, json: async () => barkPayload };
      }
      loads.otherFetches += 1;
      return { ok: false, status: 404, json: async () => { throw new Error(`unexpected fetch ${href}`); } };
    },
  });
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...rest) => {
    scheduledTimers += 1;
    return realSetTimeout(fn, ms, ...rest);
  };
  const tick = async (count) => {
    for (let i = 0; i < count; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  return {
    loads,
    timersScheduled: () => scheduledTimers,
    tick,
    done: () => { globalThis.setTimeout = realSetTimeout; },
  };
}

const ZERO_LOADS = { catalogFetches: 0, catalogParses: 0, barkFetches: 0, otherFetches: 0 };

test('an English boot runs zero catalog work: no fetch, no parse, no reverse index, no warm timers', async () => {
  const saved = saveGlobals();
  const realm = installBrowserRealm({ search: '' });
  try {
    const en = await import(new URL('../src/localization/sourceText.js?english-boot-fh1', import.meta.url));
    // The same call the full keyed compatibility entry makes at eval — the boot warm chain.
    en.warmLocalizationCatalogs();
    // Drive the chain: anything it scheduled converges inside these ticks.
    await realm.tick(64);
    assert.deepEqual(realm.loads, ZERO_LOADS, 'an English boot fetches and parses no catalog');
    assert.equal(en.reverseIndexBuildCount(), 0, 'no reverse English→key index is built for English');
    assert.equal(realm.timersScheduled(), 0, 'the warm chain schedules no timers for English');
    // English copy resolves from source, and the picker labels build from the generated
    // readiness metadata without forcing the catalog.
    assert.equal(en.localizeText('Continue'), 'Continue');
    assert.equal(en.localizeText('Hello {name}', { name: 'pilot' }), 'Hello pilot');
    assert.equal(en.LANGUAGE_OPTIONS.filter((row) => en.SHIPPED_LOCALES.includes(row.id)).length, 5);
    assert.match(en.LANGUAGE_OPTIONS[1].label, /machine preview/);
    assert.equal(await en.ensureLocaleReady('en-US'), true);
    assert.deepEqual(realm.loads, ZERO_LOADS, 'still no catalog work after English readiness and labels');
    assert.equal(en.reverseIndexBuildCount(), 0);
    assert.equal(realm.timersScheduled(), 0);
  } finally {
    realm.done();
    restoreGlobals(saved);
  }
});

test('a French startup locale loads the catalog on demand and translates', async () => {
  const saved = saveGlobals();
  const realm = installBrowserRealm({ search: '?locale=fr-FR' });
  try {
    const fr = await import(new URL('../src/localization/sourceText.js?french-boot-fh1', import.meta.url));
    assert.equal(fr.currentGameLocale(), 'fr-FR');
    fr.warmLocalizationCatalogs();
    // Run the zero-delay part of the chain to completion (readiness, startup warm, phases).
    await realm.tick(512);
    assert.ok(realm.loads.catalogFetches >= 1, 'the English catalog is fetched for a French boot');
    assert.ok(realm.loads.catalogParses >= 1, 'the fetched catalog is parsed');
    assert.ok(realm.loads.barkFetches >= 1, 'the bark translations are fetched for a French boot');
    assert.equal(fr.reverseIndexBuildCount(), 1, 'the reverse index is built once for a French boot');
    assert.equal(fr.localizeText('Continue'), 'Continuer');
    assert.equal(fr.localizeText('New Game'), 'Nouvelle partie');
  } finally {
    realm.done();
    restoreGlobals(saved);
  }
});
