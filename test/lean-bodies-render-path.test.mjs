// SF_RENDER_PATH switch (src/runtime/renderPath.js): source order, garbage handling, the
// leanEnabled truth table, memoisation and reset.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  leanEnabled, normalizeRenderPath, renderPathForWorker, renderPathMode, resetRenderPathForTests,
  resolveRenderPath, setRenderPathFromInit,
} from '../src/runtime/renderPath.js';

function storage(value) {
  return { getItem: (key) => (key === 'sf.renderPath' ? value : null) };
}

function realm({ url, rfx, stored, env } = {}) {
  const root = {};
  if (url !== undefined) root.location = { search: `?SF_RENDER_PATH=${encodeURIComponent(url)}&other=1` };
  if (rfx !== undefined) root.__sfRfx = { renderPath: rfx };
  if (stored !== undefined) root.localStorage = storage(stored);
  if (env !== undefined) root.process = { env: { SF_RENDER_PATH: env } };
  return root;
}

// Install a realm's sources on globalThis for the memoised API, restoring afterwards.
function withGlobals(sources, fn) {
  const keys = ['location', '__sfRfx', 'localStorage'];
  const saved = Object.fromEntries(keys.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  const savedEnv = process.env.SF_RENDER_PATH;
  const root = realm(sources);
  try {
    for (const k of keys) {
      if (k in root) Object.defineProperty(globalThis, k, { value: root[k], configurable: true, writable: true });
      else if (saved[k]) delete globalThis[k];
    }
    if (sources.env === undefined) delete process.env.SF_RENDER_PATH;
    else process.env.SF_RENDER_PATH = sources.env;
    resetRenderPathForTests();
    return fn();
  } finally {
    for (const k of keys) {
      if (saved[k]) Object.defineProperty(globalThis, k, saved[k]);
      else delete globalThis[k];
    }
    if (savedEnv === undefined) delete process.env.SF_RENDER_PATH;
    else process.env.SF_RENDER_PATH = savedEnv;
    resetRenderPathForTests();
  }
}

test('each source wins in order: URL, __sfRfx, localStorage, process.env, worker init', () => {
  resetRenderPathForTests();
  const all = { url: 'lean', rfx: 'legacy', stored: 'lean', env: 'legacy' };
  assert.equal(resolveRenderPath(realm(all)), 'lean', 'the URL param wins over everything');
  assert.equal(resolveRenderPath(realm({ ...all, url: undefined })), 'legacy', '__sfRfx is second');
  assert.equal(resolveRenderPath(realm({ stored: 'lean', env: 'legacy' })), 'lean', 'localStorage is third');
  assert.equal(resolveRenderPath(realm({ env: 'legacy' })), 'legacy', 'process.env is fourth');
  assert.equal(resolveRenderPath(realm({})), 'default', 'nothing set is default');
  setRenderPathFromInit('lean');
  assert.equal(resolveRenderPath(realm({})), 'lean', 'the worker init value is last');
  assert.equal(resolveRenderPath(realm({ env: 'legacy' })), 'legacy', 'a realm source beats the init value');
  resetRenderPathForTests();
});

test('empty values count as not defined and fall through to the next source', () => {
  assert.equal(resolveRenderPath(realm({ url: '', rfx: 'lean' })), 'lean');
  assert.equal(resolveRenderPath(realm({ rfx: '  ', stored: 'legacy' })), 'legacy');
  assert.equal(resolveRenderPath(realm({ stored: null, env: 'lean' })), 'lean');
});

test('garbage resolves to default (the first defined source decides)', () => {
  assert.equal(resolveRenderPath(realm({ url: 'fast' })), 'default');
  assert.equal(resolveRenderPath(realm({ rfx: 'yes', env: 'lean' })), 'default');
  assert.equal(resolveRenderPath(realm({ rfx: true })), 'default');
  assert.equal(normalizeRenderPath('LEAN'), 'default', 'exact values only, like perf-crowd and the probe');
  assert.equal(normalizeRenderPath(' legacy '), 'legacy');
  assert.equal(normalizeRenderPath('default'), 'default');
  assert.equal(normalizeRenderPath(undefined), 'default');
  assert.equal(normalizeRenderPath(42), 'default');
});

test('a throwing localStorage is skipped, not fatal', () => {
  const root = { localStorage: { getItem() { throw new Error('SecurityError'); } }, process: { env: { SF_RENDER_PATH: 'lean' } } };
  assert.equal(resolveRenderPath(root), 'lean');
  const getter = {};
  Object.defineProperty(getter, 'localStorage', { get() { throw new Error('denied'); } });
  assert.equal(resolveRenderPath(getter), 'default');
});

test('leanEnabled truth table', () => {
  const table = [
    ['lean', true, true], ['lean', false, true], ['lean', undefined, true],
    ['legacy', true, false], ['legacy', false, false], ['legacy', undefined, false],
    [undefined, true, true], [undefined, false, false], [undefined, undefined, false], [undefined, 'yes', false],
  ];
  for (const [env, trackDefault, expected] of table) {
    withGlobals({ env }, () => {
      assert.equal(leanEnabled(trackDefault), expected, `mode ${env ?? 'default'} with track default ${trackDefault}`);
    });
  }
});

test('the mode is memoised per realm until reset; renderPathForWorker sends the resolved string', () => {
  withGlobals({ env: 'lean' }, () => {
    assert.equal(renderPathMode(), 'lean');
    assert.equal(renderPathForWorker(), 'lean');
    process.env.SF_RENDER_PATH = 'legacy';
    assert.equal(renderPathMode(), 'lean', 'memoised: a later change does not move the mode');
    resetRenderPathForTests();
    assert.equal(renderPathMode(), 'legacy', 'reset re-resolves');
  });
});

test('a worker realm takes the main lane value from init, even after an early read', () => {
  withGlobals({}, () => {
    assert.equal(renderPathMode(), 'default');
    assert.equal(setRenderPathFromInit('lean'), 'lean', 'init clears the memo');
    assert.equal(leanEnabled(false), true);
    assert.equal(setRenderPathFromInit('default'), 'default', 'the main lane forwarding default keeps track defaults');
    assert.equal(leanEnabled(true), true);
    assert.equal(leanEnabled(false), false);
    resetRenderPathForTests();
    assert.equal(renderPathMode(), 'default', 'reset forgets the init value');
  });
});
