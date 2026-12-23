// The release's long-cache rule. A chunk whose name carries its content hash can be cached for a year; any other
// file must revalidate, or a player keeps stale code after an update. On 12-13 the release check failed with
// "no content-hashed chunk found": the linker had become rollup (base64url hashes) while vercel.json and the
// checks still matched esbuild's uppercase base32, so no chunk was long-cached on the web any more. One
// definition (staticCachePolicy.cjs HASHED_CHUNK_SOURCE) now names the chunks, is vercel.json's rule and finds
// them in the checks. These tests run the live producer: a real esbuild split build relinked by linkFlightChunks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { linkFlightChunks, wavePlugin } from '../scripts/lib/retailFlightChunks.mjs';
import { headersForPath, loadVercelConfig } from '../scripts/lib/vercelHeaders.mjs';
import { RELEASE_COPY_MAPPINGS, RELEASE_RECEIPT_FILE } from '../scripts/lib/releasePackaging.mjs';
import { RUNTIME_WORKERS } from '../src/core/runtimeWorkerUrls.js';
import staticCachePolicy from '../scripts/lib/staticCachePolicy.cjs';

const { HASHED_CHUNK_SOURCE, isHashedChunkPath, resolveStaticCacheControl } = staticCachePolicy;
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const IMMUTABLE = 'public, max-age=31536000, immutable';

const GAME = {
  'src/ui/bootEntry.js': "import { GAME_GRAPH_WAVES } from './gameGraphWaves.js';\nimport { lang } from './kit.js';\n"
    + 'document.title = lang;\nGAME_GRAPH_WAVES.reduce((p, w) => p.then(() => w.load()), Promise.resolve());\n',
  'src/ui/gameGraphWaves.js': 'export const GAME_GRAPH_WAVES = Object.freeze([\n'
    + '  Object.freeze({ id: "src/systems/flight.js", load: () => import("../systems/flight.js") }),\n'
    + '  Object.freeze({ id: "src/main.js", load: () => import("../main.js") }),\n'
    + ']);\n',
  'src/ui/loadingTerminalArt.js': "import { lang } from './kit.js';\nexport const art = '>_ ' + lang;\n",
  'src/ui/kit.js': 'export const lang = document.documentElement.lang;\n',
  // Lazy screens and decoders become chunks named after their files, a dot included (the real meshopt decoder).
  'src/main.js': "import { thrust } from './systems/flight.js';\nglobalThis.sfShip = thrust({ speed: 0 });\n"
    + "import('./ui/screens/main-menu.js').then(m => m.open());\n"
    + "import('../vendor/meshopt_decoder.module.js').then(m => m.ready);\n",
  'src/ui/screens/main-menu.js': "export function open() { return 'menu'; }\n",
  'vendor/meshopt_decoder.module.js': 'export const ready = Promise.resolve(true);\n',
  'src/systems/flight.js': 'export function thrust(ship) { ship.speed += 1; return ship; }\n',
  'src/workers/simWorker.js': "import { thrust } from '../systems/flight.js';\n"
    + 'self.onmessage = (e) => self.postMessage(thrust(e.data));\n',
};
const ENTRIES = { main: 'src/ui/bootEntry.js', 'ui/loadingTerminalArt': 'src/ui/loadingTerminalArt.js',
  'workers/simWorker': 'src/workers/simWorker.js' };

/** The file names the retail linker emits for GAME, relative to the bundle root. */
async function linkedFileNames(entryNames = ENTRIES) {
  const root = mkdtempSync(join(tmpdir(), 'sf-chunk-cache-'));
  try {
    for (const [path, text] of Object.entries(GAME)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    const outdir = join(root, 'out');
    const entries = Object.fromEntries(Object.entries(entryNames).map(([name, path]) => [name, join(root, path)]));
    const result = await esbuild.build({
      absWorkingDir: root, entryPoints: entries, outdir, write: false, bundle: true, format: 'esm', splitting: true,
      chunkNames: '[name]-[hash]', metafile: true, logLevel: 'silent', plugins: [wavePlugin],
    });
    await linkFlightChunks(result, { root, outdir, entries, write: false });
    return Object.keys(result.metafile.outputs).map(file => file.slice('out/'.length));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('a release chunk holds no character that would double it in memory, and still means the same', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'sf-chunk-ascii-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'main.js'), 'export const words = "a \u2014 b \u00b7 c".split(/[\u2014\u00b7]/);\n');
  const outdir = join(root, 'out'), entries = { main: join(root, 'main.js') };
  const result = await esbuild.build({ absWorkingDir: root, entryPoints: entries, outdir, write: false, bundle: true,
    format: 'esm', splitting: true, minify: true, metafile: true, logLevel: 'silent' });
  assert.match(result.outputFiles[0].text, /[^\x00-\x7f]/, 'esbuild leaves a pattern as it was written');
  await linkFlightChunks(result, { root, outdir, entries, write: true });
  const code = readFileSync(join(outdir, 'main.js'), 'utf8');
  assert.match(code, /^[\x00-\x7f]*$/);
  assert.deepEqual((await import('data:text/javascript,' + encodeURIComponent(code))).words, ['a ', ' b ', ' c']);
});

test('every chunk the linker names is long-cached on the web and the desktop server; no stable-named file is', async () => {
  const names = await linkedFileNames();
  const entries = ['main.js', 'ui/loadingTerminalArt.js', 'workers/simWorker.js'];
  for (const entry of entries) assert.ok(names.includes(entry), `entry ${entry} keeps its stable name: ${names}`);
  const chunks = names.filter(name => !entries.includes(name));
  assert.ok(chunks.some(name => /^wave-\d+-/.test(name)), `the launch waves are chunks: ${chunks}`);
  assert.ok(chunks.some(name => name.startsWith('meshopt_decoder.module-')), `the dotted decoder is a chunk: ${chunks}`);

  const { rules } = loadVercelConfig(ROOT);
  const webCache = name => headersForPath(rules, '/' + name)['Cache-Control'] || '';
  for (const name of chunks) {
    assert.ok(isHashedChunkPath(name), `${name} has the hashed-chunk shape`);
    assert.equal(webCache(name), IMMUTABLE, `vercel.json long-caches ${name}`);
    assert.equal(resolveStaticCacheControl(name), IMMUTABLE, `the desktop server long-caches ${name}`);
  }
  // What a player must re-fetch after an update: the page, the build receipt, every entry and worker, the copied root files.
  const stable = [...entries, 'index.html', RELEASE_RECEIPT_FILE, 'ui/introSignalRemixBoot.js',
    ...RUNTIME_WORKERS.map(spec => spec.output),
    ...RELEASE_COPY_MAPPINGS.map(mapping => mapping.destination).filter(path => !path.includes('/') && /\.\w+$/.test(path))];
  assert.ok(stable.includes('crowd_core.wasm') && stable.some(path => path.startsWith('workers/')), String(stable));
  for (const name of stable) {
    assert.equal(isHashedChunkPath(name), false, `${name} is a stable name`);
    assert.doesNotMatch(webCache(name), /immutable/, `vercel.json must not pin ${name}`);
    assert.notEqual(resolveStaticCacheControl(name), IMMUTABLE, `the desktop server must not pin ${name}`);
  }
});

test('vercel.json long-caches scripts by exactly the shared hashed-chunk rule', () => {
  const config = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  const pinnedScripts = config.headers
    .filter(rule => rule.headers.some(header => header.key === 'Cache-Control' && /immutable/.test(header.value)))
    .map(rule => rule.source)
    .filter(source => /\.m?js\b/.test(source));
  assert.deepEqual(pinnedScripts, [`/:file(${HASHED_CHUNK_SOURCE})`]);
});

test('a stable entry name shaped like a hashed chunk fails the link instead of shipping pinned', async () => {
  await assert.rejects(
    linkedFileNames({ ...ENTRIES, 'boot-0123456789ab': 'src/ui/screens/main-menu.js' }),
    /disagree with the long-cache rule.*entry boot-0123456789ab\.js/,
  );
});
