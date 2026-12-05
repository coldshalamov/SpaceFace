// The version line never downloads the release receipt to paint (finding 14).
//
// spaceface-release-build.json lists every shipped file: over a megabyte of JSON, read for one
// 12-character build hash that only appears in the version line's hover title and in a diagnostics
// report. The title and pause paint from bundled credits; the receipt is read once, the first time
// a mouse/pen hovers the line (or it is focused, or a report asks), and it revalidates ('no-cache')
// instead of no-store re-downloading. The desktop shell answers over IPC, so it paints at once.
import assert from 'node:assert/strict';
import test from 'node:test';

import { CREDITS } from '../src/data/credits.js';
import {
  leftoverVersionDisplay,
  leftoverVersionLabel,
  loadLeftoverVersionPayload,
  paintLeftoverVersion,
  resetLeftoverVersionCache,
} from '../src/ui/releaseIdentity.js';

const RECEIPT_URL = 'spaceface-release-build.json';
const DIGEST = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
const DISPLAY = leftoverVersionDisplay(CREDITS);
const BUNDLED_TITLE = leftoverVersionLabel(CREDITS);
const HASHED_TITLE = leftoverVersionLabel({ version: CREDITS.version, build: DIGEST.slice(0, 12) });

function line() {
  const listeners = new Map();
  return {
    textContent: '',
    title: '',
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    listenerCount(type) { return listeners.get(type)?.size || 0; },
    dispatch(type, init = {}) {
      for (const fn of [...(listeners.get(type) || [])]) fn({ type, target: this, ...init });
    },
  };
}

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

function stubHost(t, { shell = null, respond = null } = {}) {
  const previous = { window: globalThis.window, fetch: globalThis.fetch };
  const fetched = [];
  globalThis.window = shell ? { spacefaceShell: shell } : {};
  globalThis.fetch = async (url, init) => {
    fetched.push({ url: String(url), cache: init && init.cache });
    if (respond) return respond();
    return { ok: true, status: 200, json: async () => ({ output: { digest: DIGEST, files: [] } }) };
  };
  resetLeftoverVersionCache();
  t.after(() => {
    resetLeftoverVersionCache();
    if (previous.window === undefined) delete globalThis.window; else globalThis.window = previous.window;
    if (previous.fetch === undefined) delete globalThis.fetch; else globalThis.fetch = previous.fetch;
  });
  return fetched;
}

test('painting the version line downloads nothing; the first mouse hover reads the receipt once', async (t) => {
  const fetched = stubHost(t);
  const title = line();
  const painted = await paintLeftoverVersion(title, () => true);
  await settle();
  assert.equal(painted, DISPLAY, 'paint resolves at once to the bundled display line');
  assert.equal(title.textContent, DISPLAY);
  assert.equal(title.title, BUNDLED_TITLE, 'before a hover the title carries the bundled version only');
  assert.deepEqual(fetched, [], 'the title screen costs no receipt download');

  title.dispatch('pointerenter', { pointerType: 'touch' });
  await settle();
  assert.deepEqual(fetched, [], 'a tap is not a hover: a finger never sees a title tooltip');

  title.dispatch('pointerenter', { pointerType: 'mouse' });
  await settle();
  assert.deepEqual(fetched, [{ url: RECEIPT_URL, cache: 'no-cache' }],
    'the first mouse hover reads the web-root receipt once, revalidating instead of no-store');
  assert.equal(title.title, HASHED_TITLE, 'the hover title gains the 12-character build hash');
  assert.equal(title.textContent, DISPLAY, 'the visible line is unchanged');
  assert.equal(title.listenerCount('pointerenter'), 0, 'the reveal disarms after it fires');

  title.dispatch('pointerenter', { pointerType: 'mouse' });
  await paintLeftoverVersion(title, () => true);
  const pause = line();
  await paintLeftoverVersion(pause, () => true);
  await settle();
  assert.equal(fetched.length, 1, 'later hovers and later screens never refetch');
  assert.equal(pause.title, HASHED_TITLE, 'a screen opened after the read paints the hash straight away');
  assert.equal(pause.listenerCount('pointerenter'), 0, 'nothing left to arm once the identity is known');
});

test('keyboard focus or a pen also asks for the hash', async (t) => {
  const fetched = stubHost(t);
  const focused = line();
  await paintLeftoverVersion(focused);
  focused.dispatch('focus');
  await settle();
  assert.equal(fetched.length, 1);
  assert.equal(focused.title, HASHED_TITLE);

  resetLeftoverVersionCache();
  const penned = line();
  await paintLeftoverVersion(penned);
  penned.dispatch('pointerenter', { pointerType: 'pen' });
  await settle();
  assert.equal(fetched.length, 2);
  assert.equal(penned.title, HASHED_TITLE);
});

test('repainting the same line on every show arms it once', async (t) => {
  stubHost(t);
  const title = line();
  for (let i = 0; i < 4; i += 1) await paintLeftoverVersion(title, () => true);
  assert.equal(title.listenerCount('pointerenter'), 1);
  assert.equal(title.listenerCount('focus'), 1);
});

test('a line replaced before the receipt lands is left alone', async (t) => {
  const fetched = stubHost(t);
  const stale = line();
  let current = true;
  await paintLeftoverVersion(stale, () => current);
  current = false;
  stale.dispatch('pointerenter', { pointerType: 'mouse' });
  await settle();
  assert.equal(fetched.length, 1);
  assert.equal(stale.title, BUNDLED_TITLE, 'a torn-down line is not repainted');
});

test('a screen painted while the read is in flight shares that one read', async (t) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const fetched = stubHost(t, {
    respond: async () => { await gate; return { ok: true, status: 200, json: async () => ({ output: { digest: DIGEST } }) }; },
  });
  const title = line();
  void paintLeftoverVersion(title);
  title.dispatch('pointerenter', { pointerType: 'mouse' });
  const pause = line();
  const pausePainted = paintLeftoverVersion(pause);
  assert.equal(pause.textContent, DISPLAY, 'the second line paints at once while the read is pending');
  release();
  assert.equal(await pausePainted, DISPLAY);
  await settle();
  assert.equal(fetched.length, 1, 'one read serves both screens');
  assert.equal(title.title, HASHED_TITLE);
  assert.equal(pause.title, HASHED_TITLE);
});

test('a diagnostics report still reads the receipt on its own, and screens reuse it', async (t) => {
  const fetched = stubHost(t);
  const payload = await loadLeftoverVersionPayload();
  assert.equal(payload.build, DIGEST.slice(0, 12), 'the report path loads the hash without any hover');
  assert.deepEqual(fetched, [{ url: RECEIPT_URL, cache: 'no-cache' }]);
  const title = line();
  await paintLeftoverVersion(title);
  assert.equal(fetched.length, 1);
  assert.equal(title.title, HASHED_TITLE);
});

test('a missing receipt keeps the bundled identity and is not retried every hover', async (t) => {
  const fetched = stubHost(t, { respond: async () => ({ ok: false, status: 404, json: async () => { throw new Error('404'); } }) });
  const title = line();
  await paintLeftoverVersion(title);
  title.dispatch('pointerenter', { pointerType: 'mouse' });
  await settle();
  title.dispatch('pointerenter', { pointerType: 'mouse' });
  await paintLeftoverVersion(line());
  await settle();
  assert.equal(fetched.length, 1);
  assert.equal(title.textContent, DISPLAY);
  assert.equal(title.title, BUNDLED_TITLE);
});

test('the desktop shell paints its build hash at once with no download', async (t) => {
  const fetched = stubHost(t, {
    shell: { buildInfo: async () => ({ version: CREDITS.version, build: 'deedbeef1234', packaged: true }) },
  });
  const title = line();
  const painted = await paintLeftoverVersion(title, () => true);
  assert.equal(painted, DISPLAY);
  assert.equal(title.title, leftoverVersionLabel({ version: CREDITS.version, build: 'deedbeef1234' }));
  assert.equal(title.listenerCount('pointerenter'), 0, 'the shell needs no hover');
  assert.deepEqual(fetched, [], 'the shell answers over IPC; the receipt is never fetched');
});
