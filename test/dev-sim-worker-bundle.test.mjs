import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import test from 'node:test';
import esbuild from 'esbuild';
import { createDevSimWorkerBundleProvider } from '../scripts/lib/devSimWorkerBundle.mjs';
import { rewriteSourceModuleUrls } from '../scripts/lib/sourceModuleUrlRewrite.mjs';
import { EAGER_COMPILE } from '../scripts/lib/eagerCompile.mjs';

async function writeFixture(root, audioSource = `export function workletUrl() {
  return new URL('./replayAudioWorklet.js', import.meta.url).href;
}
`) {
  await mkdir(join(root, 'src', 'core'), { recursive: true });
  await mkdir(join(root, 'src', 'audio'), { recursive: true });
  await mkdir(join(root, 'src', 'shared'), { recursive: true });
  await mkdir(join(root, 'src', 'prefix'), { recursive: true });
  await mkdir(join(root, 'vendor', 'rapier3d-compat'), { recursive: true });
  await writeFile(join(root, 'index.html'), `<script type="importmap">\n{
    "imports": {
      "fixture-alias": "./src/shared/alias.js",
      "fixture-prefix/": "./src/prefix/"
    }
  }\n</script>`);
  await writeFile(join(root, 'src', 'core', 'wholeSimBrowserWorker.js'), `
    import { rapierUrl, moduleUrl } from './rapierCompatRuntime.js';
    import { workletUrl } from '../audio/replayAudioTape.js';
    import { aliasValue } from 'fixture-alias';
    import { prefixValue } from 'fixture-prefix/value.js';
    SF_DEBUG_ONLY: { self.debugLabel = 'source-debug-kept'; }
    if (typeof __SPACEFACE_PRODUCTION__ === 'undefined') self.productionBranch = 'undefined';
    else self.productionBranch = __SPACEFACE_PRODUCTION__;
    self.guardedNodeImport = () => import('node:fs/promises');
    self.observed = {
      rapier: rapierUrl(),
      rapierSource: moduleUrl({ location: { href: 'https://wrong.test/' } }, () => {}),
      worklet: workletUrl(), aliasValue, prefixValue
    };
    export const ready = true;
  `);
  await writeFile(join(root, 'src', 'core', 'rapierCompatRuntime.js'), `
    export function rapierUrl() {
      return new URL('../../vendor/rapier3d-compat/rapier.mjs', import.meta.url).href;
    }
    export function moduleUrl(self, URL) { return import.meta.url; }
  `);
  await writeFile(join(root, 'src', 'audio', 'replayAudioTape.js'), audioSource);
  await writeFile(join(root, 'src', 'shared', 'alias.js'), `import data from './data.json';\nexport const aliasValue = data.value;\n`);
  await writeFile(join(root, 'src', 'shared', 'data.json'), `{"value":"importmap-resolved"}\n`);
  await writeFile(join(root, 'src', 'prefix', 'value.js'), `export const prefixValue = 'prefix-importmap-resolved';\n`);
  await writeFile(join(root, 'src', 'audio', 'replayAudioWorklet.js'), `/* fixture asset */\n`);
  await writeFile(join(root, 'src', 'audio', 'alternateWorklet.js'), `/* fixture asset */\n`);
  await writeFile(join(root, 'vendor', 'rapier3d-compat', 'rapier.mjs'), `/* fixture asset */\n`);
}

test('dev worker bundle preserves source URLs, debug defaults, import-map resolution, and freshness', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-dev-worker-'));
  const previousSelf = globalThis.self;
  try {
    await writeFixture(root);
    const provider = createDevSimWorkerBundleProvider({ root });
    const warmed = await provider.prewarm();
    const first = await provider.getBundle();
    assert.equal(warmed.digest, first.digest);
    assert.match(first.code, /SF_DEBUG_ONLY/);
    assert.ok(first.code.startsWith(EAGER_COMPILE + '\n'), 'the whole simulation is compiled as it loads');
    assert.match(first.code, /node:fs\/promises/, 'guarded dynamic Node builtins remain external');

    globalThis.self = { location: { href: 'https://game.test/workers/wholeSimBrowserWorker.js' } };
    await import(`data:text/javascript;base64,${first.bytes.toString('base64')}#first`);
    assert.equal(globalThis.self.debugLabel, 'source-debug-kept');
    assert.equal(globalThis.self.productionBranch, 'undefined', 'source default keeps undefined production-flag semantics');
    assert.deepEqual(globalThis.self.observed, {
      rapier: 'https://game.test/vendor/rapier3d-compat/rapier.mjs',
      rapierSource: 'https://game.test/src/core/rapierCompatRuntime.js',
      worklet: 'https://game.test/src/audio/replayAudioWorklet.js',
      aliasValue: 'importmap-resolved',
      prefixValue: 'prefix-importmap-resolved',
    });

    const changedAudio = `export function workletUrl() {
      return new URL('./alternateWorklet.js', import.meta.url).href;
    }\n`;
    await writeFile(join(root, 'src', 'audio', 'replayAudioTape.js'), changedAudio);
    const second = await provider.getBundle();
    assert.notEqual(second.digest, first.digest, 'changed imported source must invalidate the in-memory artifact');
    await writeFile(join(root, 'src', 'shared', 'data.json'), `{"value":"changed-json-input"}\n`);
    const third = await provider.getBundle();
    assert.notEqual(third.digest, second.digest, 'changed bundled JSON input must invalidate the artifact');

    await writeFile(join(root, 'src', 'audio', 'replayAudioTape.js'), 'export function {\n');
    await assert.rejects(provider.getBundle(), /Build failed|Unexpected token|Expected/);
    await writeFile(join(root, 'src', 'audio', 'replayAudioTape.js'), changedAudio);
    const repaired = await provider.getBundle();
    assert.equal(repaired.digest, third.digest, 'repaired current inputs may reuse the matching rebuilt artifact');
  } finally {
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
    await rm(root, { recursive: true, force: true });
  }
});

test('dev worker bundle retries a mid-build import map change and rejects once retries are spent', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-dev-worker-map-race-'));
  try {
    await writeFixture(root);
    await writeFile(join(root, 'src', 'shared', 'aliasUpdated.js'), `export const aliasValue = 'updated-importmap-resolved';\n`);
    const importMapFile = join(root, 'index.html');
    const { readFile } = await import('node:fs/promises');

    // STAB-04 (fbf372581f6): a single mid-build import-map edit discards the stale build and
    // retries until the settled import map is verified, rather than failing on the first race.
    let singleBuilds = 0;
    let changedOnce = false;
    const retryProvider = createDevSimWorkerBundleProvider({
      root,
      retryDelayMs: 1,
      buildApi: {
        async build(options) {
          const result = await esbuild.build(options);
          singleBuilds += 1;
          if (!changedOnce) {
            changedOnce = true;
            const html = await readFile(importMapFile, 'utf8');
            await writeFile(importMapFile, html.replace('./src/shared/alias.js', './src/shared/aliasUpdated.js'));
          }
          return result;
        },
      },
    });
    const settled = await retryProvider.getBundle();
    assert.equal(singleBuilds, 2, 'STAB-04: one mid-build import-map edit retries instead of failing the first attempt');
    assert.match(settled.code, /updated-importmap-resolved/, 'the retried bundle uses the settled import map, never the stale build');

    // When the import map keeps moving across all bounded attempts with no prior verified bundle,
    // getBundle() still rejects and names the import-map race.
    let churnBuilds = 0;
    const churnProvider = createDevSimWorkerBundleProvider({
      root,
      retryDelayMs: 1,
      buildApi: {
        async build(options) {
          const result = await esbuild.build(options);
          churnBuilds += 1;
          const html = await readFile(importMapFile, 'utf8');
          await writeFile(importMapFile, `${html}<!-- churn-${churnBuilds} -->`);
          return result;
        },
      },
    });
    await assert.rejects(
      churnProvider.getBundle(),
      /import map changed during build/,
      'STAB-04: an import map that keeps changing across all retry attempts with no prior bundle still rejects',
    );
    assert.equal(churnBuilds, 5, 'STAB-04: persistent import-map churn exhausts the default 5 build attempts');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('dev worker bundle retries a mid-build JSON input change and rejects once retries are spent', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-dev-worker-input-race-'));
  try {
    await writeFixture(root);
    const jsonFile = join(root, 'src', 'shared', 'data.json');

    // STAB-04 (fbf372581f6): a single mid-build JSON edit discards the stale build and retries
    // so the returned artifact reflects the settled input instead of failing the first race.
    let singleBuilds = 0;
    let changedOnce = false;
    const retryProvider = createDevSimWorkerBundleProvider({
      root,
      retryDelayMs: 1,
      buildApi: {
        async build(options) {
          const result = await esbuild.build(options);
          singleBuilds += 1;
          if (!changedOnce) {
            changedOnce = true;
            await writeFile(jsonFile, `{"value":"changed-during-build"}\n`);
          }
          return result;
        },
      },
    });
    const settled = await retryProvider.getBundle();
    assert.equal(singleBuilds, 2, 'STAB-04: one mid-build JSON edit retries instead of failing the first attempt');
    assert.match(settled.code, /changed-during-build/, 'the retried bundle contains the settled JSON input');
    assert.doesNotMatch(settled.code, /"importmap-resolved"/, 'the stale attempt-1 build is never served');

    // When a JSON input keeps changing across all bounded attempts with no prior verified bundle,
    // getBundle() still rejects and names the input race.
    let churnBuilds = 0;
    const churnProvider = createDevSimWorkerBundleProvider({
      root,
      retryDelayMs: 1,
      buildApi: {
        async build(options) {
          const result = await esbuild.build(options);
          churnBuilds += 1;
          await writeFile(jsonFile, `{"value":"changed-during-build-${churnBuilds}"}\n`);
          return result;
        },
      },
    });
    await assert.rejects(
      churnProvider.getBundle(),
      /input changed during build/,
      'STAB-04: a JSON input that keeps changing across all retry attempts with no prior bundle still rejects',
    );
    assert.equal(churnBuilds, 5, 'STAB-04: persistent JSON input churn exhausts the default 5 build attempts');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('source URL AST rewrite keeps a native import.meta.url branch for non-worker execution', async () => {
  const root = 'C:/fixture';
  const file = 'C:/fixture/src/example.js';
  assert.throws(() => rewriteSourceModuleUrls('export const url = import.meta.url;', 'D:/outside/example.js', root), /outside the served project root/);
  const rewritten = rewriteSourceModuleUrls('export const url = import.meta.url;', file, root);
  assert.equal(rewritten.changed, true);
  assert.match(rewritten.contents, /globalThis/);
  assert.match(rewritten.contents, /import\.meta\.url/);
  assert.match(rewritten.contents, /\/src\/example\.js/);
  const previousSelf = globalThis.self;
  try {
    delete globalThis.self;
    const loaded = await import(`data:text/javascript;base64,${Buffer.from(rewritten.contents).toString('base64')}#node-fallback`);
    assert.match(loaded.url, /^data:text\/javascript;base64,/);
  } finally {
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  }
});

test('rewritten source URLs resolve same-origin in a worker despite nested shadowing and decoys', async () => {
  const source = [
    `'use strict';`,
    `// import.meta.url in a line comment is not code`,
    `/* import.meta["url"] in a block comment is not code */`,
    `export const decoyString = "import.meta.url";`,
    'export const decoyTemplate = `import.meta["url"]`;',
    `export function nestedUrls() {`,
    `  const self = { location: { href: 'https://decoy.test/' } };`,
    `  class URL { constructor() { this.href = 'https://decoy.test/wrong.js'; } }`,
    `  const _sfSourceGlobal = {`,
    `    self: { location: { href: 'https://decoy.test/' } },`,
    `    URL: class { constructor() { this.href = 'https://decoy.test/wrong-global.js'; } },`,
    `  };`,
    `  return {`,
    `    plain: import.meta.url,`,
    `    computed: import.meta["url"],`,
    '    templated: `${import.meta.url}|${import.meta["url"]}`,',
    `  };`,
    `}`,
    `export const resolved = import.meta.resolve('https://example.test/asset.js');`,
  ].join('\n');
  const rewritten = rewriteSourceModuleUrls(source, 'C:/fixture/src/example.js', 'C:/fixture');
  const expected = 'https://game.test/src/example.js';
  const previousSelf = globalThis.self;
  try {
    globalThis.self = { location: { href: 'https://game.test/workers/wholeSimBrowserWorker.js' } };
    const loaded = await import(`data:text/javascript;base64,${Buffer.from(rewritten.contents).toString('base64')}#worker-urls`);
    assert.deepEqual(loaded.nestedUrls(), {
      plain: expected,
      computed: expected,
      templated: `${expected}|${expected}`,
    });
    assert.equal(loaded.decoyString, 'import.meta.url');
    assert.equal(loaded.decoyTemplate, 'import.meta["url"]');
    assert.equal(loaded.resolved, 'https://example.test/asset.js', 'import.meta.resolve stays untouched');
  } finally {
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  }
});

test('dev worker resolves retail door entries lazily and flight never imports Swarm-only owners', async () => {
  const { workerDoorEntries } = await import('../scripts/lib/retailFlightChunks.mjs');
  let inputs;
  const provider = createDevSimWorkerBundleProvider({ root: process.cwd(), buildApi: {
    async build(options) {
      const result = await esbuild.build(options);
      inputs = result.metafile.inputs;
      return result;
    },
  } });
  await provider.getBundle();
  const dynamic = new Set(inputs['src/runtime/workerSystemFactoryTable.js'].imports
    .filter(edge => edge.kind === 'dynamic-import').map(edge => edge.path));
  assert.deepEqual(dynamic, new Set(workerDoorEntries.keys()));
  const flight = new Set(['src/core/wholeSimBrowserWorker.js']);
  for (const [path, door] of workerDoorEntries) if (door === 'flight') flight.add(path);
  for (const file of flight) {
    for (const edge of inputs[file].imports) {
      if (!edge.external && edge.kind === 'import-statement') flight.add(edge.path);
    }
  }
  assert.deepEqual([...flight].filter(path => workerDoorEntries.get(path) === 'swarm'), []);
  const { SYSTEM_DECLARATIONS } = await import('../src/sim/schedule.js');
  for (const { id, lane, door, binding } of SYSTEM_DECLARATIONS) {
    if (lane !== 'worker' || !door) continue;
    const path = posix.join('src/runtime', binding.module);
    assert.equal(flight.has(path), door === 'flight', id);
  }
});
