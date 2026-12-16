// The desktop CSP has no blob: in script-src, so WebRenderer's bundled Blob addModule route is
// refused and the Engine/Line beds stay silent. The game loads a static same-origin worklet
// module generated from the installed package instead. These tests pin both halves: the
// generated module body must equal the installed package's two source strings, and the live
// audio path must call addModule with the same-origin URL and never a blob: URL.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

import {
  ELEMENTARY_WORKLET_PATH,
  extractElementaryWorklet,
  renderElementaryWorklet,
  resolveInstalledElementaryRenderer,
  syncElementaryWorklet,
} from '../scripts/gen-audio-worklet.mjs';
import { RELEASE_COPY_MAPPINGS, copyReleaseRuntimeTrees } from '../scripts/lib/releasePackaging.mjs';
import { audio } from '../src/audio/audioSystem.js';
import {
  ELEMENTARY_WORKLET_VERSION,
  resolveElementaryWorkletUrl,
} from '../src/audio/elementaryVoices.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

async function settle() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

async function withElectronRelease(fn) {
  const previousProduction = globalThis.__SPACEFACE_PRODUCTION__;
  const previousDocument = globalThis.document;
  globalThis.__SPACEFACE_PRODUCTION__ = true;
  globalThis.document = { baseURI: 'http://127.0.0.1:41788/index.html' };
  try {
    await fn();
  } finally {
    if (previousProduction === undefined) delete globalThis.__SPACEFACE_PRODUCTION__;
    else globalThis.__SPACEFACE_PRODUCTION__ = previousProduction;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
}

function fakeContext() {
  const addModuleCalls = [];
  const ctx = {
    state: 'running',
    currentTime: 0,
    addModuleCalls,
    addModuleImpl: null,
    audioWorklet: {
      addModule(url) {
        addModuleCalls.push(String(url));
        return ctx.addModuleImpl ? ctx.addModuleImpl(url) : Promise.resolve();
      },
    },
    createChannelSplitter() { return { connect() {}, disconnect() {} }; },
  };
  return ctx;
}

function createHost(ctx, Renderer) {
  const host = Object.create(audio);
  host.state = { mode: 'menu', settings: { audio: { muted: false }, video: {} } };
  host.rt = {
    ctx,
    _contextEverRan: true,
    _lifecycleSuspended: false,
    _destroyed: false,
    stems: { A: null, B: null, C: null, D: null },
  };
  host._loadElementaryRenderer = async () => ({ default: Renderer });
  return host;
}

test('the checked-in worklet matches the installed @elemaudio/web-renderer strings', async () => {
  const { distPath, packageJsonPath } = resolveInstalledElementaryRenderer();
  const distSource = await readFile(distPath, 'utf8');
  const extracted = extractElementaryWorklet(distSource, distPath);
  const rendered = renderElementaryWorklet(distSource, distPath);
  const checkedIn = await readFile(join(ROOT, ...ELEMENTARY_WORKLET_PATH.split('/')), 'utf8');
  const packageJson = JSON.parse(await readFile(packageJsonPath, 'utf8'));

  assert.equal(extracted.version, packageJson.version);
  assert.equal(ELEMENTARY_WORKLET_VERSION, extracted.version,
    'ELEMENTARY_WORKLET_VERSION must match the installed renderer version');
  assert.equal(rendered.moduleSource, extracted.wasm + extracted.processor,
    'the generated module is exactly the two strings WebRenderer concatenates');
  assert.ok(checkedIn.includes('registerProcessor('));
  assert.equal(checkedIn.replaceAll('\r\n', '\n'), rendered.content,
    'checked-in worklet is stale; run node scripts/gen-audio-worklet.mjs');
  const synced = await syncElementaryWorklet({ root: ROOT, check: true });
  assert.equal(synced.version, extracted.version);

  const registered = [];
  class AudioWorkletProcessor {}
  runInNewContext(checkedIn, {
    AudioWorkletProcessor,
    registerProcessor(name, Processor) { registered.push({ name, Processor }); },
    sampleRate: 48000,
  });
  assert.deepEqual(registered.map((row) => row.name), [
    `ElementaryAudioWorkletProcessor@${ELEMENTARY_WORKLET_VERSION}`,
  ]);
  assert.ok(registered[0].Processor.prototype instanceof AudioWorkletProcessor);
});

test('release packaging ships the generated worklet beside the bundle', async () => {
  const mappings = RELEASE_COPY_MAPPINGS.filter((row) => row.source === ELEMENTARY_WORKLET_PATH);
  assert.equal(mappings.length, 1, 'the worklet must be a declared release runtime root');
  assert.equal(mappings[0].destination, ELEMENTARY_WORKLET_PATH);
  const webRoot = await mkdtemp(join(tmpdir(), 'sf-audio-worklet-release-'));
  try {
    await copyReleaseRuntimeTrees({ root: ROOT, webRoot, mappings, pilots: [] });
    assert.deepEqual(
      await readFile(join(webRoot, ...ELEMENTARY_WORKLET_PATH.split('/'))),
      await readFile(join(ROOT, ...ELEMENTARY_WORKLET_PATH.split('/'))),
    );
  } finally {
    await rm(webRoot, { recursive: true, force: true });
  }
});

test('worklet URL resolves same-origin in dev, release base and Electron', () => {
  assert.equal(
    resolveElementaryWorkletUrl('http://127.0.0.1:5173/src/audio/audioSystem.js', { production: false }),
    'http://127.0.0.1:5173/vendor/elemaudio-deps/elementary-worklet.generated.js',
  );
  assert.equal(
    resolveElementaryWorkletUrl('http://127.0.0.1:41788/chunk.js', {
      production: true, documentBase: 'http://127.0.0.1:41788/index.html',
    }),
    'http://127.0.0.1:41788/vendor/elemaudio-deps/elementary-worklet.generated.js',
  );
  assert.equal(
    resolveElementaryWorkletUrl('https://play.example/_releases/x/chunk.js', {
      production: true, documentBase: 'https://play.example/', releaseBase: '/_releases/x/',
    }),
    'https://play.example/_releases/x/vendor/elemaudio-deps/elementary-worklet.generated.js',
  );
});

test('the live audio path loads the same-origin worklet and sets the registry before initialize', async () => {
  await withElectronRelease(async () => {
    const ctx = fakeContext();
    const order = [];
    let registryDuringAddModule = 'unset';
    ctx.addModuleImpl = async () => {
      order.push('addModule');
      registryDuringAddModule = ctx._elemWorkletRegistry?.[ELEMENTARY_WORKLET_VERSION];
    };
    const renderer = {
      initializeCalls: 0,
      registryAtInitialize: null,
      async initialize(context) {
        order.push('initialize');
        renderer.initializeCalls++;
        renderer.registryAtInitialize = context._elemWorkletRegistry?.[ELEMENTARY_WORKLET_VERSION];
        return { connect() {}, disconnect() {} };
      },
      render() {
        renderer.renders = (renderer.renders || 0) + 1;
        return Promise.resolve();
      },
    };
    const host = createHost(ctx, class { constructor() { return renderer; } });
    host._onUnlockGesture();
    await settle();

    assert.deepEqual(ctx.addModuleCalls, [
      'http://127.0.0.1:41788/vendor/elemaudio-deps/elementary-worklet.generated.js',
    ]);
    assert.equal(/^blob:/i.test(ctx.addModuleCalls[0]), false, 'addModule must never receive a blob: URL');
    assert.deepEqual(order, ['addModule', 'initialize']);
    assert.equal(registryDuringAddModule, undefined, 'registry is set only after addModule resolves');
    assert.equal(renderer.registryAtInitialize, true,
      'initialize sees the registry entry and skips WebRenderer own Blob route');
    assert.ok(host.rt._elemNode, 'the worklet node mounted');

    host._retireElementaryMount();
    await host._prepareElementaryVoices();
    assert.equal(ctx.addModuleCalls.length, 1, 'the static module is added once per AudioContext');
    assert.equal(renderer.initializeCalls, 2, 'a remount updates the registry-guarded initialize');
  });
});

test('a failed static worklet load leaves the registry unset so WebRenderer own route still runs', async () => {
  await withElectronRelease(async () => {
    const ctx = fakeContext();
    ctx.addModuleImpl = async () => { throw new Error('static module blocked'); };
    let initializeCalls = 0;
    class Renderer {
      async initialize() {
        initializeCalls++;
        return { connect() {}, disconnect() {} };
      }
      render() { return Promise.resolve(); }
    }
    const host = createHost(ctx, Renderer);
    host._onUnlockGesture();
    await settle();

    assert.equal(ctx.addModuleCalls.length, 1);
    assert.equal(/^blob:/i.test(ctx.addModuleCalls[0]), false);
    assert.equal(ctx._elemWorkletRegistry?.[ELEMENTARY_WORKLET_VERSION], undefined,
      'a failed load must not mark the processor as registered');
    assert.equal(initializeCalls, 1, 'WebRenderer own initialize route still runs');
    assert.ok(host.rt._elemNode, 'the fallback mount completed');
  });
});
