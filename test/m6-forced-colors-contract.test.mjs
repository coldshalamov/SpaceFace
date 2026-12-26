import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('applyAccessibility bridges live forced-colors media without mutating settings', async () => {
  const queries = new Map();
  const originalWindow = globalThis.window;
  globalThis.window = {
    matchMedia(query) {
      if (!queries.has(query)) {
        const listeners = [];
        queries.set(query, {
          media: query,
          matches: query === '(forced-colors: active)',
          listeners,
          addEventListener(type, fn) { if (type === 'change') listeners.push(fn); },
          removeEventListener(type, fn) {
            if (type !== 'change') return;
            const i = listeners.indexOf(fn);
            if (i >= 0) listeners.splice(i, 1);
          },
        });
      }
      return queries.get(query);
    },
  };
  const names = new Set();
  const root = {
    classList: {
      add(name) { names.add(name); },
      remove(name) { names.delete(name); },
      toggle(name, force) { force ? names.add(name) : names.delete(name); },
      contains(name) { return names.has(name); },
    },
    style: { setProperty() {} },
  };
  const settings = {
    video: { motionReduce: false },
    accessibility: { motionPreference: 'full', captions: true },
  };
  const before = structuredClone(settings);
  try {
    const module = await import(`../src/ui/accessibility.js?m6-forced-colors=${Date.now()}`);
    const first = module.applyAccessibility(settings, root);
    const second = module.applyAccessibility(settings, root);
    assert.equal(first.forcedColorsActive, true);
    assert.equal(second.forcedColorsActive, true);
    assert.equal(module.getForcedColorsActive(), true);
    assert.equal(names.has('sf-forced-colors'), true);
    assert.equal(queries.get('(forced-colors: active)').listeners.length, 1, 'listener binding is idempotent');
    assert.deepEqual(settings, { ...before, accessibility: { ...before.accessibility, flashReduce: false } },
      'forced-colors bridge writes only the derived flash boolean');

    const forcedQuery = queries.get('(forced-colors: active)');
    forcedQuery.matches = false;
    for (const listener of [...forcedQuery.listeners]) listener({ matches: false });
    assert.equal(module.getForcedColorsActive(), false);
    assert.equal(names.has('sf-forced-colors'), false);
    assert.deepEqual(settings, { ...before, accessibility: { ...before.accessibility, flashReduce: false } });
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test('forced-colors CSS uses opaque system colors and preserves only the world canvas', () => {
  const css = readFileSync(new URL('../styles/accessibility.css', import.meta.url), 'utf8');
  const mediaAt = css.indexOf('@media (forced-colors: active)');
  assert.ok(mediaAt >= 0, 'forced-colors media block missing');
  const nextSection = css.indexOf('   UI SCALE —', mediaAt);
  const block = css.slice(mediaAt, nextSection > mediaAt ? nextSection : undefined);
  for (const token of ['Canvas', 'CanvasText', 'ButtonFace', 'ButtonText', 'Highlight', 'HighlightText', 'GrayText']) {
    assert.match(block, new RegExp(`\\b${token}\\b`), token);
  }
  assert.match(block, /:focus-visible[\s\S]*outline:\s*3px\s+solid\s+Highlight/i);
  assert.doesNotMatch(block, /rgba\(|hsla\(|transparent|gradient\(|backdrop-filter:\s*blur|box-shadow:(?!\s*none)/i);
  const adjustments = [...css.matchAll(/forced-color-adjust\s*:\s*none/g)];
  assert.equal(adjustments.length, 1, 'only the world canvas may opt out of forced colors');
  assert.match(block, /#gl-canvas\s*\{[^}]*forced-color-adjust:\s*none/i);
});
