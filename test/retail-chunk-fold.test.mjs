// The retail bundle's file budget (scripts/build-bundle.mjs fails past 150 launch and lazy ESM files). On 12-13 the
// player build stopped building at 152: grouping by exact loader set left launch-wave stubs, esbuild's re-export
// files for lazy entries and tiny groups as files of a few hundred bytes. The linker (scripts/lib/retailFlightChunks.mjs)
// now folds them. These tests run the live producers: a real esbuild split build with the flight-wave plugin, relinked
// by linkFlightChunks, then read back through the worker realm gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as esbuild from 'esbuild';
import { linkFlightChunks, wavePlugin, workerRealmLeaks } from '../scripts/lib/retailFlightChunks.mjs';

const GAME = {
  'src/ui/bootEntry.js': "import { GAME_GRAPH_WAVES } from './gameGraphWaves.js';\n"
    + "import { KEYS } from '../data/keys.js';\nimport { RULES } from '../data/rules.js';\nimport { confirm, lang } from './kit.js';\n"
    + 'document.title = lang + KEYS.save + RULES.length + confirm();\n'
    + 'GAME_GRAPH_WAVES.reduce((p, w) => p.then(() => w.load()), Promise.resolve());\n',
  // Wave 0 imports one module a worker also needs; wave 1 imports two that live with different workers.
  'src/ui/gameGraphWaves.js': 'export const GAME_GRAPH_WAVES = Object.freeze([\n'
    + '  Object.freeze({ id: "src/systems/flight.js", load: () => import("../systems/flight.js") }),\n'
    + '  Object.freeze({ id: "src/systems/ledger.js", load: async () => { await import("../systems/cargo.js"); await import("../systems/ledger.js"); } }),\n'
    + '  Object.freeze({ id: "src/main.js", load: () => import("../main.js") }),\n'
    + ']);\n',
  // main.js asks for the kit lazily, but the title already holds it: esbuild emits a file that only re-exports.
  'src/main.js': "import { thrust } from './systems/flight.js';\n"
    + "globalThis.sfShip = thrust({ speed: 0 });\nimport('./ui/kit.js').then(kit => { globalThis.sfReady = kit.confirm(); });\n",
  // The kit is a tiny page-only chunk that reads the document as it loads.
  'src/ui/kit.js': "export const lang = document.documentElement.lang;\nexport function confirm() { return 'ok'; }\n",
  'src/data/keys.js': "export const KEYS = { save: 'sf.save.' };\n",
  'src/data/rules.js': "export const RULES = ['no towing in the lanes', 'dock slow'];\n",
  'src/systems/flight.js': "import { RULES } from '../data/rules.js';\nexport function thrust(ship) { ship.speed += RULES.length; return ship; }\n",
  'src/systems/cargo.js': 'export const cargo = { hold: [] };\n',
  'src/systems/ledger.js': 'export const ledger = { lines: [] };\n',
  'src/workers/simWorker.js': "import { thrust } from '../systems/flight.js';\nimport { cargo } from '../systems/cargo.js';\n"
    + "import { KEYS } from '../data/keys.js';\n"
    + 'self.onmessage = (e) => self.postMessage({ ship: thrust(e.data), cargo, key: KEYS.save });\n',
  'src/workers/saveWorker.js': "import { RULES } from '../data/rules.js';\nimport { ledger } from '../systems/ledger.js';\n"
    + 'self.onmessage = () => self.postMessage({ rules: RULES, ledger });\n',
};

async function linkGame(files) {
  const root = mkdtempSync(join(tmpdir(), 'sf-chunk-fold-'));
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    const outdir = join(root, 'out');
    const entries = { main: join(root, 'src/ui/bootEntry.js'), 'workers/simWorker': join(root, 'src/workers/simWorker.js'),
      'workers/saveWorker': join(root, 'src/workers/saveWorker.js') };
    const result = await esbuild.build({
      absWorkingDir: root, entryPoints: entries, outdir, write: false, bundle: true, format: 'esm', splitting: true,
      chunkNames: '[name]-[hash]', metafile: true, logLevel: 'silent', plugins: [wavePlugin],
    });
    await linkFlightChunks(result, { root, outdir, entries, write: false });
    const outputs = result.metafile.outputs;
    const leaks = workerRealmLeaks(outputs, { readSource: input => readFileSync(join(root, input), 'utf8') });
    const fileOf = (input) => Object.keys(outputs).find(file => outputs[file].inputs[input]);
    return { outputs, leaks, fileOf };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('retail worker chunks keep opposite-door plants out of each static import closure', async () => {
  const { outputs, fileOf } = await linkGame({
    ...GAME,
    'src/workers/simWorker.js': GAME['src/workers/simWorker.js']
      + "self.flight = () => import('../runtime/flightPlants.js');\n"
      + "self.swarm = () => import('../runtime/swarmPlants.js');\n"
      + "self.lab = () => import('../runtime/lab.js');\n",
    'src/runtime/flightPlants.js': "export { tug } from './tug.js';\n",
    'src/runtime/swarmPlants.js': "export { wasp } from './wasp.js';\n",
    'src/runtime/lab.js': "export { tug } from './tug.js'; export { wasp } from './wasp.js';\n",
    'src/runtime/tug.js': 'export const tug = { door: "flight" };\n',
    'src/runtime/wasp.js': 'export const wasp = { door: "swarm" };\n',
  });
  function closure(file) {
    const files = new Set([file]);
    for (const path of files) {
      for (const edge of outputs[path].imports) if (edge.kind === 'import-statement') files.add(edge.path);
    }
    return files;
  }
  const worker = closure('out/workers/simWorker.js');
  const flight = closure(fileOf('src/runtime/flightPlants.js'));
  const swarm = closure(fileOf('src/runtime/swarmPlants.js'));
  for (const [file, own, other] of [['tug', flight, swarm], ['wasp', swarm, flight]]) {
    const chunk = fileOf('src/runtime/' + file + '.js');
    assert.ok(own.has(chunk));
    assert.ok(!other.has(chunk) && !worker.has(chunk), file + ' must stay behind its own door');
  }
});

test('the page and every worker share one link: each gameplay module is emitted in exactly one file', async () => {
  const { outputs } = await linkGame(GAME);
  const owners = new Map();
  for (const [file, row] of Object.entries(outputs)) {
    for (const [input, part] of Object.entries(row.inputs)) {
      if (!part?.bytesInOutput || input.startsWith('<') || input.startsWith('flight-wave:')) continue;
      assert.equal(owners.get(input), undefined, `${input} is emitted twice: ${owners.get(input)} and ${file}`);
      owners.set(input, file);
    }
  }
  const closure = (file) => {
    const seen = new Set([file]);
    for (const path of seen) for (const edge of outputs[path].imports) seen.add(edge.path);
    return seen;
  };
  const page = closure('out/main.js');
  const sim = closure('out/workers/simWorker.js');
  const save = closure('out/workers/saveWorker.js');
  for (const [input, reach] of [
    ['src/systems/flight.js', [page, sim]],
    ['src/systems/ledger.js', [page, save]],
    ['src/data/rules.js', [page, sim, save]],
  ]) {
    const chunk = owners.get(input);
    assert.ok(chunk, `${input} is linked`);
    for (const side of reach) assert.ok(side.has(chunk), `${input} is one chunk every realm imports: ${chunk}`);
  }
});

test('files that only list imports fold into a chunk that already loads them; the rest of the graph keeps its shape', async () => {
  const { outputs, leaks, fileOf } = await linkGame(GAME);
  assert.deepEqual(leaks, [], 'no worker can load page code');
  // The true entries keep the names the page and the worker URLs use.
  for (const name of ['out/main.js', 'out/workers/simWorker.js', 'out/workers/saveWorker.js']) assert.ok(outputs[name], name);
  // Wave 0's stub rides in the chunk holding the one module it lists, and the wave table imports that chunk.
  const wave0 = fileOf('flight-wave:sf-wave-0');
  assert.ok(outputs[wave0].inputs['src/systems/flight.js'], 'wave 0 stub shares a file with flight.js: ' + Object.keys(outputs[wave0].inputs));
  const table = fileOf('src/ui/gameGraphWaves.js');
  assert.ok(outputs[table].imports.some(e => e.kind === 'dynamic-import' && e.path === wave0), 'the wave table imports the folded wave');
  // Wave 1 lists modules of two different workers: no chunk loads both, so its stub keeps its own file.
  assert.deepEqual(Object.keys(outputs[fileOf('flight-wave:sf-wave-1')].inputs), ['flight-wave:sf-wave-1']);
  // Wave 2 carries main.js's code: a stub with code stays where it is.
  assert.ok(outputs[fileOf('flight-wave:sf-wave-2')].inputs['src/main.js']);
  // esbuild's re-export file for the lazy kit import is gone: every linked file carries some source.
  assert.deepEqual(Object.keys(outputs).filter(file => !Object.keys(outputs[file].inputs).length), []);
});

test('a tiny group joins a host every one of its loaders already loads, and page code never joins a worker chunk', async () => {
  const { outputs, leaks, fileOf } = await linkGame(GAME);
  assert.deepEqual(leaks, []);
  // keys.js (title + sim worker) joins rules.js (title + both workers): the save worker now evaluates a tiny table.
  assert.equal(fileOf('src/data/keys.js'), fileOf('src/data/rules.js'));
  // The kit is tiny, title-only and reads the document as it loads. The keys/rules chunk is the one host every
  // loader of the kit already loads, but both workers load it too, so the kit stays in a file of its own.
  const kit = fileOf('src/ui/kit.js');
  assert.ok(kit !== 'out/main.js', 'the kit is a chunk of its own, not inlined into the entry');
  assert.notEqual(kit, fileOf('src/data/rules.js'));
  for (const worker of ['out/workers/simWorker.js', 'out/workers/saveWorker.js']) {
    assert.ok(!outputs[worker].imports.some(e => e.path === kit), worker + ' does not import the page chunk');
  }
});
