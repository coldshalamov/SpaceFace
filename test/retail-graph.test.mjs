import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import * as esbuild from 'esbuild';
import { RUNTIME_WORKERS } from '../src/core/runtimeWorkerUrls.js';
import { linkFlightChunks } from '../scripts/lib/retailFlightChunks.mjs';
import { EAGER_COMPILE } from '../scripts/lib/eagerCompile.mjs';
import {
  assertRetailGraph, assertRetailGraphBytes, moduleWorkerEntryPoints, validateRetailModuleImports,
} from '../scripts/lib/retailRuntimeWorkers.mjs';
import { writeReleaseBuildReceipt } from '../scripts/lib/releasePackaging.mjs';

const firstLine = async file => (await readFile(file, 'utf8')).split('\n')[0];

// Use the real entry registry, link transforms and receipt walk, with tiny module bodies.
async function fixture(t, { lazy = '', page = '' } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'sf-retail-graph-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const outdir = join(root, 'stage');
  const entries = { main: join(root, 'src/ui/bootEntry.js'), ...moduleWorkerEntryPoints(root) };
  const sim = RUNTIME_WORKERS.find(worker => worker.id === 'simLane');
  for (const file of Object.values(entries)) {
    await mkdir(dirname(file), { recursive: true });
    const extra = file === entries.main ? page : file === join(root, sim.source)
      ? "self.fly = () => import('../flight.js');" : '';
    await writeFile(file, `import '../shared.js'; self.ready = true; ${extra}`);
  }
  await writeFile(join(root, 'src/shared.js'), 'self.shared = true;');
  await writeFile(join(root, 'src/flight.js'), 'self.flying = true; ' + lazy);
  await mkdir(join(root, 'src/testing'));
  await writeFile(join(root, 'src/testing/probe.js'), 'self.probe = true;');
  const result = await esbuild.build({
    absWorkingDir: root, entryPoints: entries, outdir, write: false, bundle: true, format: 'esm',
    splitting: true, chunkNames: '[name]-[hash]', metafile: true, logLevel: 'silent',
    define: { __SPACEFACE_DEV__: 'false' }, minify: true,
  });
  const options = { root, outdir, entries };
  await linkFlightChunks(result, { ...options, write: true });
  const shared = Object.entries(result.metafile.outputs).find(([, row]) => row.inputs['src/shared.js']);
  return {
    outdir, head: file => firstLine(join(outdir, file)), worker: sim.output, simSource: sim.source, shared: shared?.[0].slice('stage/'.length),
    flight: Object.entries(result.metafile.outputs).find(([, row]) => row.inputs['src/flight.js'])?.[0].slice('stage/'.length),
    outputs: result.metafile.outputs,
    graph: () => assertRetailGraph(result.metafile, options),
    receipt: () => writeReleaseBuildReceipt({ root, webRoot: outdir, mappings: [], pilots: [] }),
  };
}

test('one linked graph accepts shared chunks and independent realms, rejects stale workers and duplicate code', async t => {
  const f = await fixture(t, {
    page: "import '../flight.js'; if (__SPACEFACE_DEV__) import('../testing/probe.js');",
  });
  const linked = f.graph();
  const check = async () => assertRetailGraphBytes(linked, (await f.receipt()).output.files);
  await check();
  assert.ok(f.shared, 'worker and page share a linked dependency');
  const flightChunk = Object.entries(f.outputs).find(([, row]) => row.inputs['src/flight.js'])?.[0];
  assert.ok(flightChunk, 'the shared flight module is emitted once');
  const mainEntry = Object.keys(f.outputs).find(file => f.outputs[file].entryPoint === 'src/ui/bootEntry.js');
  const simEntry = Object.keys(f.outputs).find(file => f.outputs[file].entryPoint === f.simSource);
  const reachable = (entry) => {
    const seen = new Set([entry]);
    for (const file of seen) for (const edge of f.outputs[file].imports) seen.add(edge.path);
    return seen;
  };
  assert.ok(reachable(mainEntry).has(flightChunk), 'the page reaches the shared worker chunk');
  assert.ok(reachable(simEntry).has(flightChunk), 'the simulation worker reaches the same shared chunk');
  for (const path of [f.worker, f.shared]) {
    const file = join(f.outdir, path);
    const original = await readFile(file);
    const stale = Buffer.from(original);
    stale[0] ^= 1; // Same filename and size, but from a different link.
    await writeFile(file, stale);
    await assert.rejects(check, error => error.message.includes('digest mismatch') && error.message.includes(path));
    await writeFile(file, original);
  }
});

test('only files the simulation worker alone can load are compiled whole as they load', async t => {
  const alone = await fixture(t);
  assert.equal(await alone.head(alone.worker), EAGER_COMPILE, 'the worker entry');
  assert.equal(await alone.head(alone.flight), EAGER_COMPILE, 'what the worker loads later');
  assert.notEqual(await alone.head(alone.shared), EAGER_COMPILE, 'the page loads this one too');
  assert.notEqual(await alone.head('main.js'), EAGER_COMPILE, 'the page');
  for (const other of RUNTIME_WORKERS) {
    if (other.id !== 'simLane') assert.notEqual(await alone.head(other.output), EAGER_COMPILE, other.id);
  }
  const both = await fixture(t, { page: "import '../flight.js';" });
  assert.notEqual(await both.head(both.flight), EAGER_COMPILE, 'the page can reach it');
});

test('a second module identity on the same worker’s lazy path fails before promotion', async t => {
  const f = await fixture(t, { lazy: "import './shared.js?second';" });
  assert.throws(f.graph, /duplicate module src\/shared\.js/);
});

test('a gameplay module packaged separately on the page and the simulation worker fails before promotion', async t => {
  const f = await fixture(t, { page: "import '../flight.js?page';" });
  assert.throws(f.graph, (error) => {
    assert.match(error.message, /duplicate module src\/flight\.js/);
    assert.ok(error.message.includes('(page)'), error.message);
    assert.ok(error.message.includes('(worker:wholeSimBrowserWorker)'), error.message);
    return true;
  });
});

test('a test-only import inside a lazy worker chunk fails before promotion', async t => {
  const f = await fixture(t, { lazy: "import './testing/probe.js';" });
  assert.throws(f.graph, /tooling module src\/testing\/probe\.js/);
});

test('shipped modules resolve every import inside the bundle inventory', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sf-retail-imports-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const files = ['main.js', 'chunk.js', 'lib/worker.js'];
  await mkdir(join(dir, 'lib'), { recursive: true });
  await writeFile(join(dir, 'main.js'),
    'import "./chunk.js";\nimport("./lib/worker.js");\nconsole.warn(`colors from "srgb-linear" to working space`);\n');
  await writeFile(join(dir, 'chunk.js'), 'export const x = 1;\nimport("node:fs/promises");\n');
  await writeFile(join(dir, 'lib', 'worker.js'), 'import "../chunk.js";\n');
  await validateRetailModuleImports({ outdir: dir, files });
  await writeFile(join(dir, 'chunk.js'), 'import "three";\n');
  await assert.rejects(() => validateRetailModuleImports({ outdir: dir, files }),
    /imports 'three' — must resolve inside the bundle/);
  await writeFile(join(dir, 'chunk.js'), 'import "./nope.js";\n');
  await assert.rejects(() => validateRetailModuleImports({ outdir: dir, files }),
    /import misses the bundle: \.\/nope\.js/);
  await writeFile(join(dir, 'chunk.js'), 'import "node:fs";\n');
  await assert.rejects(() => validateRetailModuleImports({ outdir: dir, files }),
    /imports 'node:fs' — must resolve inside the bundle/);
  await writeFile(join(dir, 'chunk.js'), '');
  await assert.rejects(() => validateRetailModuleImports({ outdir: dir, files }),
    /Shipped module is empty: chunk\.js/);
});
