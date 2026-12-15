import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import * as esbuild from 'esbuild';
import { RUNTIME_WORKERS } from '../src/core/runtimeWorkerUrls.js';
import { linkFlightChunks } from '../scripts/lib/retailFlightChunks.mjs';
import {
  assertRetailGraph, assertRetailGraphBytes, moduleWorkerEntryPoints,
} from '../scripts/lib/retailRuntimeWorkers.mjs';
import { writeReleaseBuildReceipt } from '../scripts/lib/releasePackaging.mjs';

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
    outdir, worker: sim.output, shared: shared?.[0].slice('stage/'.length),
    graph: () => assertRetailGraph(result.metafile, options),
    receipt: () => writeReleaseBuildReceipt({ root, webRoot: outdir, mappings: [], pilots: [] }),
  };
}

test('one linked graph accepts shared chunks and independent realms, rejects stale workers and shared code', async t => {
  const f = await fixture(t, {
    page: "import '../flight.js?page'; if (__SPACEFACE_DEV__) import('../testing/probe.js');",
  });
  const linked = f.graph();
  const check = async () => assertRetailGraphBytes(linked, (await f.receipt()).output.files);
  await check();
  assert.ok(f.shared, 'worker and page share a linked dependency');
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

test('a second module identity on the same worker’s lazy path fails before promotion', async t => {
  const f = await fixture(t, { lazy: "import './shared.js?second';" });
  assert.throws(f.graph, /duplicate module src\/shared\.js/);
});

test('a test-only import inside a lazy worker chunk fails before promotion', async t => {
  const f = await fixture(t, { lazy: "import './testing/probe.js';" });
  assert.throws(f.graph, /tooling module src\/testing\/probe\.js/);
});
