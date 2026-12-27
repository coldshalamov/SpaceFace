// Module workers cannot use the page's import map. One bare import prevents Swarm launching.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceGraph } from '../scripts/lib/sourceGraph.mjs';
import { copyReleaseRuntimeTrees, RELEASE_COPY_MAPPINGS } from '../scripts/lib/releasePackaging.mjs';
import { validateRetailPhysicsAssets } from '../scripts/lib/retailRuntimeWorkers.mjs';
import { compilePhysicsModules } from '../src/runtime/simWorkerChannel.js';

const graph = sourceGraph();

test('the simulation worker graph has no bare import specifiers', () => {
  const sim = graph.closures['worker:simLane'];
  assert.ok(sim.has('src/core/wholeSimBrowserWorker.js'));
  assert.ok(sim.has('src/runtime/laneSimulationService.js'));
  assert.deepEqual(graph.bareImports, [], 'a source-served module worker cannot resolve bare imports');
});

test('the sim worker only crosses named page boundaries, even when another edge disappears', () => {
  assert.deepEqual(graph.pageEdges, graph.baseline.pageEdges);
});

test('the sim worker gains no DOM dependencies outside the page directories either', () => {
  assert.deepEqual(graph.domEdges, graph.baseline.domEdges);
});

test('retail resolves every verified physics asset at the pinned release root and refuses stale bytes', async t => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const webRoot = await mkdtemp(join(tmpdir(), 'spaceface-physics-'));
  t.after(() => rm(webRoot, { recursive: true, force: true }));
  const mappings = RELEASE_COPY_MAPPINGS.filter(row => row.destination.endsWith('.wasm'));
  await copyReleaseRuntimeTrees({ root, webRoot, mappings, pilots: [] });
  await validateRetailPhysicsAssets(webRoot);
  const options = {
    production: true,
    moduleUrl: 'https://game.test/chunks/title.js',
    documentBase: 'https://game.test/app/index.html',
    releaseBase: 'https://release.test/build-1/',
  };
  const fetch = t.mock.method(globalThis, 'fetch', async url =>
    new Response(await readFile(join(webRoot, new URL(url).pathname.split('/').pop()))));
  const [a, b] = await Promise.all([compilePhysicsModules(options), compilePhysicsModules(options)]);
  assert.equal(a.rapier, b.rapier);
  assert.equal(a.crowd, b.crowd);
  assert.equal(a.battle, b.battle);
  assert.deepEqual(fetch.mock.calls.map(call => call.arguments[0]).sort(), [
    'https://release.test/build-1/battle.wasm', 'https://release.test/build-1/crowd_core.wasm',
    'https://release.test/build-1/rapier.wasm',
  ]);
  await writeFile(join(webRoot, 'rapier.wasm'), await readFile(join(webRoot, 'crowd_core.wasm')));
  await assert.rejects(validateRetailPhysicsAssets(webRoot), /Incompatible physics asset: rapier/);
  await assert.rejects(compilePhysicsModules({ ...options, releaseBase: '/build-2/' }), /Incompatible physics asset: rapier/);
});
