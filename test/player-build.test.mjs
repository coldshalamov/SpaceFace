import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import * as esbuild from 'esbuild';
import { SF_DEV, IS_DEV } from '../src/core/devMode.js';
import { RELEASE_COPY_MAPPINGS } from '../scripts/lib/releasePackaging.mjs';
import { buildBundledHtml, playerDevFlagPlugin } from '../scripts/build-bundle.mjs';
import * as retailWorkers from '../scripts/lib/retailRuntimeWorkers.mjs';
import { RUNTIME_WORKERS } from '../src/core/runtimeWorkerUrls.js';

test('dev flag is the single dev-mode constant in the zero-build dev path', () => {
  assert.equal(SF_DEV, true);
  assert.equal(IS_DEV, SF_DEV);
});

test('player bundle copies the runtime texture tree', () => {
  assert.ok(RELEASE_COPY_MAPPINGS.some((row) => row.source === 'assets/textures'
    && row.destination === 'assets/textures'));
});

test('player bundle ships the crowd core Wasm beside the bundle root', () => {
  assert.ok(RELEASE_COPY_MAPPINGS.some((row) => row.source === 'src/core/crowdCore/crowd_core.wasm'
    && row.destination === 'crowd_core.wasm'));
  assert.ok(RELEASE_COPY_MAPPINGS.some((row) => row.source === 'src/core/battle/battle.wasm'
    && row.destination === 'battle.wasm'));
});

test('player bundle build defines the one dev flag false and strips debug-only labels', () => {
  const build = readFileSync('scripts/build-bundle.mjs', 'utf8');
  assert.match(build, /__SPACEFACE_DEV__:\s*'false'/);
  assert.match(build, /dropLabels:\s*\['SF_DEBUG_ONLY'\]/);
});

test('the desktop shell reads the evidence opt-in for serving a player web root', () => {
  const electronMain = readFileSync('electron/main.cjs', 'utf8');
  assert.match(electronMain, /SPACEFACE_EVIDENCE_PLAYER_WEB_ROOT/);
});

test('player bundle strips boot-timeline probe writers and makes module boot marks inert', () => {
  const build = readFileSync('scripts/build-bundle.mjs', 'utf8');
  const timeline = readFileSync('src/core/bootTimeline.js', 'utf8');
  assert.match(build, /boot timeline/i);
  assert.match(build, /__SF_BOOT_TIMELINE__/);
  assert.match(timeline, /typeof __SPACEFACE_DEV__ === 'undefined' \|\| __SPACEFACE_DEV__/);
  assert.match(timeline, /PLAYER_INERT_TIMELINE/);
});

test('the bundled player page has no boot-timeline writer and keeps its loading controls', async () => {
  const edge = (path, kind = 'import-statement') => ({ path, kind });
  const chunk = (paths, ...imports) => ({ inputs: Object.fromEntries(paths.map(p => [p, {}])), imports });
  const graph = { outputs: {
    'main.js': chunk(['src/ui/bootEntry.js']),
    'title-HASH.js': chunk(['src/ui/titleEntry.js', 'src/ui/gameGraphWaves.js'], edge('wave.js', 'dynamic-import')),
    'wave.js': chunk(['src/runtime/presentationRegistry.js']),
  } };
  const html = await buildBundledHtml(graph, async () => readFileSync('index.html', 'utf8'));
  assert.ok(!html.includes('__SF_BOOT_TIMELINE__') && !/boot timeline/i.test(html),
    'telemetry probe writers are stripped from the player page');
  const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map(match => match[0]);
  assert.equal(scripts.filter(tag => /\btype=["']module["']/i.test(tag)).length, 1,
    'one module script boots the graph');
  assert.ok(html.includes('<script type="module" src="./main.js"></script>'));
  assert.ok(html.includes('data-loading-scene-line') && html.includes('data-loading-progress'));
  assert.doesNotMatch(html, /<video|\.mp4|data-loading-bytes/);
});

test('the player build replaces the boot-timeline instrumentation module with inert no-ops', async () => {
  const result = await esbuild.build({
    stdin: {
      contents: "import { bootMark, bootMarkOnce, ensureBootTimeline } from './src/core/bootTimeline.js';\n"
        + "globalThis.__fndGate24Timeline = [bootMark('x'), bootMarkOnce('y'), ensureBootTimeline().table().length];\n",
      resolveDir: process.cwd(), sourcefile: 'boot-timeline-probe-entry.js',
    },
    bundle: true, write: false, format: 'esm', platform: 'browser', minify: true,
    define: { __SPACEFACE_DEV__: 'false', __SPACEFACE_PRODUCTION__: 'true' },
    plugins: [playerDevFlagPlugin], logLevel: 'silent',
  });
  const output = result.outputFiles[0].text;
  assert.ok(!output.includes('__SF_BOOT_TIMELINE__'), 'no probe key ships in the page');
  assert.ok(!output.includes('performance.mark'), 'no boot probe writer ships in the page');
  await import('data:text/javascript;base64,' + Buffer.from(output).toString('base64'));
  assert.deepEqual(globalThis.__fndGate24Timeline, [null, null, 0]);
  delete globalThis.__fndGate24Timeline;
});

test('every runtime worker is an entry in the one player build; the classic worker emitter is gone', () => {
  assert.equal(typeof retailWorkers.buildRetailRuntimeWorkers, 'undefined');
  const entries = retailWorkers.moduleWorkerEntryPoints(process.cwd());
  const expected = Object.fromEntries(RUNTIME_WORKERS.map(spec => [
    spec.output.replace(/\.m?js$/i, ''), join(process.cwd(), spec.source),
  ]));
  assert.deepEqual(entries, expected, 'each runtime worker is a module entry of the one build');
  const build = readFileSync('scripts/build-bundle.mjs', 'utf8');
  assert.match(build, /\.\.\.moduleWorkerEntryPoints\(ROOT\)/);
  assert.doesNotMatch(build, /buildRetailRuntimeWorkers/);
});

test('Mark loads on demand in dev and has no player UI or startup wave import', async () => {
  // Keep dependencies external so the actual import edges are visible without a full build.
  async function feedbackEdges(plugins) {
    const { metafile } = await esbuild.build({
      entryPoints: ['src/ui/uiRoot.js', 'src/ui/gameGraphWaves.js'], outdir: 'out',
      bundle: true, write: false, format: 'esm', minify: true, external: ['*'], metafile: true,
      define: { __SPACEFACE_DEV__: String(!plugins.length) }, plugins,
    });
    return Object.values(metafile.outputs).flatMap(output => output.imports
      .filter(edge => edge.path.endsWith('/agentFeedback.js'))
      .map(edge => [output.entryPoint, edge.kind]));
  }
  assert.deepEqual(await feedbackEdges([]), [['src/ui/uiRoot.js', 'dynamic-import']]);
  assert.deepEqual(await feedbackEdges([playerDevFlagPlugin]), []);
});
