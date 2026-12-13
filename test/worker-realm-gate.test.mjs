// The retail bundle's worker realm gate (scripts/lib/retailFlightChunks.mjs, run by scripts/build-bundle.mjs).
// On 12-13 the sim worker's AutomationSystem import()ed a UI summary; the chunk linker had folded src/main.js
// into the chunk that summary needed, so the page boot ran inside the sim worker ("document is not defined")
// and the ship could not thrust. These tests feed the gate what the live producers emit: a real esbuild split
// build with the flight-wave plugin, relinked by linkFlightChunks, on a fixture graph with that exact shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as esbuild from 'esbuild';
import { linkFlightChunks, topLevelPageGlobal, wavePlugin, workerRealmLeaks } from '../scripts/lib/retailFlightChunks.mjs';

async function linkedFixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'sf-worker-realm-'));
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    const outdir = join(root, 'out');
    const entries = { main: join(root, 'src/ui/bootEntry.js'), 'workers/simWorker': join(root, 'src/workers/simWorker.js') };
    const result = await esbuild.build({
      absWorkingDir: root, entryPoints: entries, outdir, write: false, bundle: true, format: 'esm', splitting: true,
      chunkNames: '[name]-[hash]', metafile: true, logLevel: 'silent', plugins: [wavePlugin],
    });
    await linkFlightChunks(result, { root, outdir, entries, write: false });
    return workerRealmLeaks(result.metafile.outputs, { readSource: input => readFileSync(join(root, input), 'utf8') });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// The page: boot streams the game graph in waves; main.js boots against the document as it evaluates.
const PAGE = {
  'src/ui/bootEntry.js': "import { GAME_GRAPH_WAVES } from './gameGraphWaves.js';\n"
    + 'GAME_GRAPH_WAVES.reduce((p, w) => p.then(() => w.load()), Promise.resolve());\n',
  'src/ui/gameGraphWaves.js': 'export const GAME_GRAPH_WAVES = Object.freeze([\n'
    + '  Object.freeze({ id: "src/main.js", load: () => import("../main.js") }),\n'
    + ']);\n',
  'src/main.js': "import { SECTOR_NAMES } from './data/sectors.js';\n"
    + 'document.title = SECTOR_NAMES.join(" ");\n',
  'src/data/sectors.js': "export const SECTOR_NAMES = ['helios', 'foundry'];\n",
  'src/systems/flight.js': 'export function thrust(ship) { ship.speed += 1; return ship; }\n',
};

const SIM_WORKER = "import { thrust } from '../systems/flight.js';\nimport { automation } from '../systems/automation.js';\n"
  + 'self.onmessage = (e) => { automation.tick(); self.postMessage(thrust(e.data)); };\n';

test('a sim system that import()s a UI module reaching a screen fails the gate, naming the chain', async () => {
  // The 12-13 source shape: automation.js import()ed ui/automationSummary.js, which imported the screen.
  const leaks = await linkedFixture({
    ...PAGE,
    'src/ui/screens/opsBoard.js': "import { SECTOR_NAMES } from '../../data/sectors.js';\n"
      + 'export const opsBoard = { refresh() { return SECTOR_NAMES.length; } };\n',
    'src/ui/lostSummary.js': "import { opsBoard } from './screens/opsBoard.js';\n"
      + 'export function install() { return opsBoard.refresh(); }\n',
    'src/systems/automation.js': "import('../ui/lostSummary.js').then(m => m.install());\n"
      + 'export const automation = { tick() {} };\n',
    'src/workers/simWorker.js': SIM_WORKER,
  });
  assert.deepEqual(leaks.map(l => [l.worker, l.module, l.reason]), [['simWorker.js', 'src/ui/screens/opsBoard.js', 'page module']]);
  assert.equal(leaks[0].chain[0], 'simWorker.js', 'the chain starts at the worker entry: ' + leaks[0].chain.join(' -> '));
});

test('a pure module a worker import()s never shares a chunk with the boot wave that also needs it', async () => {
  // Before the lazy worker tag, the linker grouped sectors.js by main.js's wave, so the worker's import() of a
  // pure data table loaded the chunk holding main.js and ran the page boot in the worker.
  for (const lazyImporter of [
    { 'src/systems/automation.js': 'export const automation = { tick() {} };\n',
      'src/workers/simWorker.js': SIM_WORKER + "import('../data/sectors.js');\n" },
    { 'src/ui/lostSummary.js': "import { SECTOR_NAMES } from '../data/sectors.js';\nexport const lostLine = (id) => SECTOR_NAMES.includes(id) ? id : '';\n",
      'src/systems/automation.js': "import('../ui/lostSummary.js').then(m => m.lostLine('helios'));\nexport const automation = { tick() {} };\n",
      'src/workers/simWorker.js': SIM_WORKER },
  ]) {
    assert.deepEqual(await linkedFixture({ ...PAGE, ...lazyImporter }), []);
  }
});

test('a worker module that reads window while it evaluates is caught; guarded and deferred reads are not', async () => {
  const leaks = await linkedFixture({
    ...PAGE,
    'src/systems/automation.js': 'export const automation = { tick() {} };\n',
    'src/core/viewport.js': 'export const wide = window.innerWidth > 1280;\n',
    'src/core/guarded.js': "export const dpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1;\n"
      + 'export function bodyOf() { return document.body; }\n',
    'src/workers/simWorker.js': "import { wide } from '../core/viewport.js';\nimport { dpr, bodyOf } from '../core/guarded.js';\n"
      + 'self.postMessage({ wide, dpr, has: typeof bodyOf });\n',
  });
  assert.deepEqual(leaks.map(l => [l.module, l.reason]), [['src/core/viewport.js', 'reads window while it evaluates']]);
});

test('topLevelPageGlobal only counts reads that run while the module evaluates', () => {
  const flags = (src) => topLevelPageGlobal(src) >= 0;
  assert.equal(flags('document.body.append(x);'), true);
  assert.equal(flags('export const w = window;'), true);
  assert.equal(flags('const o = { root: document };'), true);
  assert.equal(flags('class A { static el = document.body; }'), true);
  assert.equal(flags('function f() { return document; }'), false);
  assert.equal(flags('const f = () => window.innerWidth;'), false);
  assert.equal(flags('class A { el = document.body; m() { return window; } }'), false);
  assert.equal(flags("if (typeof document !== 'undefined') document.body.dataset.x = '1';"), false);
  assert.equal(flags("typeof window === 'object' && window.addEventListener('x', f);"), false);
  assert.equal(flags('try { document.title = "x"; } catch {}'), false);
  assert.equal(flags('globalThis.document?.title; const o = { document: 1 }; o.window = 2;'), false);
});
