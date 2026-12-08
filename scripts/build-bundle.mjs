// scripts/build-bundle.mjs — production bundle for the Electron/web release (P2-18).
//
// The dev path (node server.js → browser) is ZERO-BUILD: raw ES modules + an importmap resolve
// three/rapier from vendor/. This production build keeps Three on that vendor core and resolves
// Rapier from node_modules. It adds a SEPARATE production
// build: esbuild bundles src/main.js + every dynamically-imported screen into a tree-shaken,
// minified output in build/web/. The Electron
// builder ships build/web/ instead of the raw src/ tree, cutting load size substantially.
//
// Dynamic imports: src/ui/uiRoot.js imports screens through literal import() call sites,
// and src/core/* + src/render/assetLoader.js conditionally import
// rapier/three-addons. esbuild code-splits these into separate chunks automatically (each dynamic
// import becomes its own file loaded on demand).
import * as esbuild from 'esbuild';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir, readdir, stat, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  acquireReleaseBuildLock,
  assertReleasePathSafe,
  copyReleaseRuntimeTrees,
  renameReleasePathWithRetry,
  validateReleaseBuildReceipt,
  writeReleaseBuildReceipt,
} from './lib/releasePackaging.mjs';
import { BOOT_DIET_TITLE_BANNED_PREFIXES } from './lib/bootDietPrefixes.mjs';
import { retailBundleAliases, retailThreeCorePlugin } from './lib/retailBundleAliases.mjs';
import { pinVercelReleaseHtml, vercelReleaseBase } from './lib/vercelReleaseBase.mjs';
import { buildRetailRuntimeWorkers, moduleWorkerEntryPoints, validateRetailModuleWorkers, RETAIL_BROWSER_TARGETS } from './lib/retailRuntimeWorkers.mjs';
import { buildUiCssSidecars } from './lib/buildUiCssSidecars.mjs';
import { playerDevModeStubSource, foldDevFlagImports } from './lib/playerDevModeStub.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SRC = join(ROOT, 'src');
// Build outside the final tree, validate it completely, then swap it into build/web. Electron
// Builder globs only build/web, so an interrupted build cannot package a partial candidate.
const FINAL_OUT = join(ROOT, 'build', 'web');
const OUT = join(ROOT, 'build', 'web.__building');
const PREVIOUS_OUT = join(ROOT, 'build', 'web.__previous');

function requestedMetafilePath() {
  const args = process.argv.slice(2);
  const option = args.find((arg) => arg.startsWith('--metafile='));
  if (args.includes('--metafile') && !option) {
    throw new Error('[bundle] use --metafile=<path> to write the optional esbuild graph');
  }
  if (!option) return null;
  const value = option.slice('--metafile='.length).trim();
  if (!value) throw new Error('[bundle] --metafile requires a file path');
  const target = resolve(ROOT, value);
  for (const releaseDir of [OUT, FINAL_OUT, PREVIOUS_OUT]) {
    const withinReleaseDir = relative(resolve(releaseDir), target);
    if (withinReleaseDir === '' || (withinReleaseDir !== '..'
      && !withinReleaseDir.startsWith(`..${sep}`) && !isAbsolute(withinReleaseDir))) {
      throw new Error(`[bundle] metafile must be outside retail output trees: ${target}`);
    }
  }
  return target;
}

const METAFILE_OUT = requestedMetafilePath();

// Count screen modules for the build log. They are imported from uiRoot.js through literal dynamic
// import call sites, so main.js is the only entry point; adding screens here as independent entries
// would duplicate shared chunks.
async function screenEntries() {
  const dir = join(SRC, 'ui', 'screens');
  const files = await readdir(dir);
  return files.filter((f) => f.endsWith('.js')).map((f) => join(dir, f));
}

// Total size of a directory tree.
async function dirSize(dir) {
  let total = 0;
  if (!existsSync(dir)) return 0;
  const entries = await readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const s = join(dir, e.name);
    if (e.isDirectory()) total += await dirSize(s);
    else total += (await stat(s)).size;
  }
  return total;
}

// Total size of only the JS files in a directory tree. JS compression/tree-shaking and the
// separately receipted render-package source projection are reported as independent savings.
async function jsSize(dir) {
  let total = 0;
  if (!existsSync(dir)) return 0;
  const entries = await readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const s = join(dir, e.name);
    if (e.isDirectory()) total += await jsSize(s);
    else if (/\.(m?js)$/i.test(e.name)) total += (await stat(s)).size;
  }
  return total;
}

// The player bundle ships no dev-only code (FH1-DEV-FLAG-BUILD-TIME). Two load-time passes:
// 1. src/core/devMode.js is rewritten so SF_DEV is the literal `false`, which folds the module's
//    own body (devSurfacesOpen collapses to `return false`).
// 2. Modules that import SF_DEV/IS_DEV get the binding folded to the literal at their import,
//    making the gate a parse-time literal. This is what kills the dev screen chunks: esbuild
//    assigns dynamic imports to chunks BEFORE dead-code elimination, so an imported-literal
//    branch (`Ld && push(...import('./screens/sandbox.js')...)`) still emits its chunk even
//    once the value inlines; only a literal condition removes the call site. No file on disk
//    is touched — the zero-build dev path keeps every tool.
const playerDevFlagPlugin = {
  name: 'player-dev-flag-fold',
  setup(esbuildBuild) {
    esbuildBuild.onLoad({ filter: /[\\/]src[\\/].*\.js$/ }, async (args) => {
      const text = await readFile(args.path, 'utf8');
      if (/[\\/]src[\\/]core[\\/]devMode\.js$/.test(args.path)) {
        return { contents: playerDevModeStubSource(text, args.path), loader: 'js' };
      }
      return { contents: foldDevFlagImports(text, args.path), loader: 'js' };
    });
  },
};

async function build() {
  const releaseBase = vercelReleaseBase(process.env.VERCEL_URL);
  await buildUiCssSidecars({ root: ROOT });
  await recoverPublishedOutput();
  // The archetype tables are a build step, not a courtesy: the release bundle refuses to build when a
  // table is stale against the asset index or any authored key resolves to a stand-in. The check reads
  // JSON only (no GLB load); it names each stale table or stand-in key and exits nonzero.
  await runNodeGate('scripts/build-archetype-table.mjs', ['--check']);
  const screens = await screenEntries();
  // bootEntry is the bundled entry: it paints the boot instrument, then imports the game graph.
  // loadingTerminalArt and introSignalRemixBoot stay stable-named entry chunks so the dynamic
  // imports inside bootEntry resolve to the same names in dev and retail.
  const entryPoints = { main: join(SRC, 'ui/bootEntry.js'), 'ui/loadingTerminalArt': join(SRC, 'ui/loadingTerminalArt.js'),
    'ui/introSignalRemixBoot': join(SRC, 'ui/introSignalRemixBoot.js'),
    // Module Workers join the main build as entries so code splitting dedupes
    // their vendored deps into shared chunks instead of re-bundling them
    // (~14 MB on the sim lane). Classic workers stay separate below.
    ...moduleWorkerEntryPoints(ROOT) };

  console.log('[bundle] entry points:', Object.keys(entryPoints).length, '(bootEntry -> game + loadingTerminalArt + intro remix optics; ' + screens.length + ' screens via dynamic imports)');
  await cleanOutputDir();

  const result = await esbuild.build({
    entryPoints,
    bundle: true,
    format: 'esm',
    splitting: true,          // code-split dynamic imports into separate chunks
    outdir: OUT,
    minify: true,             // minify JS
    treeShaking: true,
    dropLabels: ['SF_DEBUG_ONLY'], // raw source keeps dev tools; production removes the statements
    sourcemap: false,         // ship without sourcemaps (smaller; dev uses raw modules)
    target: [...RETAIL_BROWSER_TARGETS], // Include Safari rather than assuming Chromium syntax
    platform: 'browser',
    // Resolve bare specifiers to npm packages (Rapier ships ESM in node_modules).
    // The exact bare `three` specifier is redirected to the same vendor core the import map uses.
    mainFields: ['browser', 'module', 'main'],
    conditions: ['browser', 'import'],
    // ...and the existing GLTFLoader alias remains pinned to its vendor copy.
    alias: retailBundleAliases(ROOT),
    plugins: [retailThreeCorePlugin(ROOT), playerDevFlagPlugin],
    metafile: true,
    logLevel: 'info',
    // Treat dynamic imports of literal strings as code-splittable chunks (default).
    legalComments: 'none',
    define: {
      // Define the browser-facing process object too: guards test `typeof process` first.
      process: JSON.stringify({ env: { NODE_ENV: 'production' }, versions: {}, argv: [] }),
      __SPACEFACE_PRODUCTION__: 'true',
      // The one dev flag (src/core/devMode.js): false in the player bundle so
      // every dev-gated recorder/ring/census/hook is dead-code-eliminated.
      __SPACEFACE_DEV__: 'false',
      // Main and module-worker entries share this build, so every worker/chunk chain
      // follows the same immutable release while the page keeps its canonical origin.
      __SPACEFACE_RELEASE_BASE__: JSON.stringify(releaseBase),
    },
  });

  // Keep the optional graph outside the staged/published retail tree. It is diagnostic build
  // metadata, never a packaged runtime file or an input to the release receipt.
  if (METAFILE_OUT) {
    await mkdir(dirname(METAFILE_OUT), { recursive: true });
    await writeFile(METAFILE_OUT, `${JSON.stringify(result.metafile, null, 2)}\n`, 'utf8');
    console.log('[bundle] esbuild metafile → ' + METAFILE_OUT);
  }

  // L1-16 boot-diet gate: the title's main thread must not evaluate the simulation. The TITLE closure
  // (the entry plus the titleEntry chunk and what they import statically) must hold ZERO inputs from
  // src/{sim,systems,ai,combat,render}/, vendor/ or node_modules/. The GAME closure (the chunk titleEntry
  // imports behind the title, plus the presentationRegistry chunk) keeps the old ratchet: the count only
  // goes down as presentation helpers move leafward, and the build fails when it rises above it.
  assertBootDietBudget(result.metafile);

  // Copy every URL-fetched runtime root from one canonical map. Ship authoring sources, Blender
  // files, evidence, rejected candidates, and previous exports are intentionally excluded: normal
  // play is release-authored and reads only assets/ships/release/. This preserves visual quality
  // byte-for-byte while preventing gigabytes of non-runtime production files from entering retail.
  await mkdir(OUT, { recursive: true });
  await copyReleaseRuntimeTrees({ root: ROOT, webRoot: OUT });
  await runNodeGate('scripts/check-render-package-instance-plan.mjs', [
    '--package-dir', join(OUT, 'assets', 'ships', 'release', 'render-packages'),
  ]);

  // URL-created workers are separate programs, not dependencies of the main bundle.
  // Classic workers emit here; module workers already emitted inside the main
  // build — validate their import graph resolves inside the deployment root.
  await buildRetailRuntimeWorkers({ esbuild, root: ROOT, outdir: OUT });
  await validateRetailModuleWorkers({ outdir: OUT });

  // Write a bundled index.html (no importmap — the bundle resolves everything).
  const bundledHtml = await buildBundledHtml(result.metafile);
  await writeFile(join(OUT, 'index.html'), bundledHtml, 'utf8');

  // Deterministic, hash-bound receipt: no timestamps, sorted file records, exact declared
  // projection parity for every copied runtime root. Identical inputs reproduce the same digest.
  const releaseReceipt = await writeReleaseBuildReceipt({
    root: ROOT,
    webRoot: OUT,
  });

  // Report JS savings independently from the receipt's render-package source projection. Raw JS =
  // src/ + vendor/three+rapier+addons; bundled JS is minified, tree-shaken, and code-split. Asset
  // byte savings are recorded separately because they remove only package-covered source GLBs.
  const rawJsSize = (await jsSize(SRC)) + (await jsSize(join(ROOT, 'vendor')));
  const outJsSize = await jsSize(OUT);
  const saving = rawJsSize > 0 ? ((1 - outJsSize / rawJsSize) * 100) : 0;
  console.log('[bundle] raw JS (src + vendor/three+rapier): ' + (rawJsSize / 1024 / 1024).toFixed(2) + ' MB');
  console.log('[bundle] bundled JS (minified + tree-shaken): ' + (outJsSize / 1024 / 1024).toFixed(2) + ' MB (' +
    saving.toFixed(0) + '% smaller)');

  if (result.errors.length) throw new Error(`[bundle] esbuild returned ${result.errors.length} errors`);
  if (result.warnings.length) console.warn('[bundle] warnings:', result.warnings.length);
  // Re-read every staged byte at the final publication boundary. Nothing asynchronous may inspect
  // or transform OUT after this point; a mismatched source/output generation never reaches the
  // atomic rename into build/web.
  const releaseValidation = await validateReleaseBuildReceipt({
    root: ROOT,
    webRoot: OUT,
    receipt: releaseReceipt,
  });
  if (!releaseValidation.pass) {
    throw new Error(`[bundle] invalid release receipt: ${releaseValidation.failures.join('; ')}`);
  }
  console.log(`[bundle] receipt ${releaseReceipt.output.digest} (${releaseReceipt.output.fileCount} files)`);
  await publishOutputDir();
  console.log('[bundle] OK → build/web/');
  return { outJsSize, rawJsSize };
}

async function runNodeGate(relativeScript, args = []) {
  const script = resolve(ROOT, ...relativeScript.split('/'));
  await new Promise((resolveGate, rejectGate) => {
    const child = spawn(process.execPath, [script, ...args], { cwd: ROOT, stdio: 'inherit' });
    child.once('error', rejectGate);
    child.once('exit', (code, signal) => {
      if (code === 0) resolveGate();
      else rejectGate(new Error(
        `[bundle] prerequisite ${relativeScript} failed (${signal ? `signal ${signal}` : `exit ${code}`})`,
      ));
    });
  });
}

async function recoverPublishedOutput() {
  await assertReleasePathSafe({ root: ROOT, path: FINAL_OUT, label: 'release output', allowMissing: true });
  await assertReleasePathSafe({ root: ROOT, path: PREVIOUS_OUT, label: 'release backup', allowMissing: true });
  if (!existsSync(FINAL_OUT) && existsSync(PREVIOUS_OUT)) await renameReleasePathWithRetry(PREVIOUS_OUT, FINAL_OUT);
  if (existsSync(FINAL_OUT) && existsSync(PREVIOUS_OUT)) {
    await rm(PREVIOUS_OUT, { recursive: true, force: true });
  }
}

async function cleanOutputDir() {
  const expected = resolve(ROOT, 'build', 'web.__building');
  const actual = resolve(OUT);
  if (actual !== expected) throw new Error(`[bundle] refused to clean unexpected output dir: ${actual}`);
  await assertReleasePathSafe({ root: ROOT, path: actual, label: 'release staging output', allowMissing: true });
  await rm(actual, { recursive: true, force: true });
  await mkdir(actual, { recursive: true });
}

async function publishOutputDir() {
  const expectedFinal = resolve(ROOT, 'build', 'web');
  const expectedStaging = resolve(ROOT, 'build', 'web.__building');
  const expectedPrevious = resolve(ROOT, 'build', 'web.__previous');
  if (resolve(FINAL_OUT) !== expectedFinal || resolve(OUT) !== expectedStaging
    || resolve(PREVIOUS_OUT) !== expectedPrevious) {
    throw new Error('[bundle] refused to publish unexpected output directories');
  }

  // Recover a prior interrupted swap before beginning a new one. The old validated tree remains
  // authoritative until the new staging tree has been fully built and receipt-validated.
  await recoverPublishedOutput();

  let previousMoved = false;
  try {
    if (existsSync(FINAL_OUT)) {
      await renameReleasePathWithRetry(FINAL_OUT, PREVIOUS_OUT);
      previousMoved = true;
    }
    await renameReleasePathWithRetry(OUT, FINAL_OUT);
  } catch (error) {
    if (previousMoved && !existsSync(FINAL_OUT) && existsSync(PREVIOUS_OUT)) {
      try { await renameReleasePathWithRetry(PREVIOUS_OUT, FINAL_OUT); }
      catch (restoreError) {
        throw new AggregateError([error, restoreError], '[bundle] publish failed and prior output restoration failed');
      }
    }
    throw error;
  }
  if (existsSync(PREVIOUS_OUT)) await rm(PREVIOUS_OUT, { recursive: true, force: true });
}

// ---- L1-16 boot-diet gate ---------------------------------------------------
// Sim domains that belong in the worker, never on the title's main thread. The short allowlist is
// the row's own: input devices, telemetry and achievements read sim shape but are main-thread
// citizens by design.
const BOOT_DIET_SIM_PREFIXES = ['src/systems/', 'src/sim/', 'src/ai/', 'src/combat/'];
const BOOT_DIET_ALLOWLIST = /src\/(systems\/(gamepad|telemetry|achievements)(\/|\.|$)|systems\/mobile\/)/;
// Ratchet: the measured ceiling at gate introduction. Only ever lower this number.
const BOOT_DIET_MAX_SIM_INPUTS = 260;

function bootDietClosureChunkNames(metafile, entryKey, includeEntryDynamicHop = true) {
  const outputs = metafile && metafile.outputs ? metafile.outputs : {};
  const allKeys = Object.keys(outputs).filter((name) => name.endsWith('.js'));
  let prefix = '';
  if (allKeys.length) {
    prefix = allKeys[0].slice(0, allKeys[0].lastIndexOf('/') + 1);
    for (const name of allKeys) {
      while (prefix && !name.startsWith(prefix)) {
        prefix = prefix.slice(0, prefix.lastIndexOf('/', prefix.length - 2) + 1);
      }
    }
  }
  const files = new Map();
  for (const name of allKeys) files.set(name.slice(prefix.length), outputs[name]);
  const seen = new Set();
  const walk = (name, includeDynamicHop) => {
    const info = files.get(name);
    if (!info) return;
    for (const imp of info.imports || []) {
      if (!imp.path) continue;
      const target = imp.path.startsWith(prefix) ? imp.path.slice(prefix.length) : imp.path;
      if (!files.has(target)) continue;
      if (imp.kind === 'import-statement' || (includeDynamicHop && imp.kind === 'dynamic-import')) {
        if (!seen.has(target)) {
          seen.add(target);
          walk(target, false);
        }
      }
    }
  };
  seen.add(entryKey);
  walk(entryKey, includeEntryDynamicHop);
  return { chunks: seen, files, prefix };
}

// The title chunk may import none of these (engine.boot-chunk-split): the page is interactive before the
// game graph exists, and the graph streams in behind it.
// (the banned list lives in ./lib/bootDietPrefixes.mjs)

/**
 * Banned inputs inside the title closure: the entry chunk and the titleEntry chunk with everything they import
 * STATICALLY. Their dynamic imports are the game graph (the waves and main.js) and are deliberately not followed.
 */
function bootDietTitleOffenders(metafile) {
  const outputs = metafile && metafile.outputs ? metafile.outputs : {};
  const entry = bootDietClosureChunkNames(metafile, 'main.js', false);
  const titleKey = [...entry.files.keys()].find((name) => entry.files.get(name).inputs && 'src/ui/titleEntry.js' in entry.files.get(name).inputs);
  if (!titleKey) throw new Error('[bundle] boot-diet gate: no chunk contains src/ui/titleEntry.js');
  const title = bootDietClosureChunkNames(metafile, titleKey, false);
  const offenders = new Map();
  for (const closure of [entry, title]) {
    for (const chunk of closure.chunks) {
      const info = closure.files.get(chunk) || outputs[closure.prefix + chunk];
      if (!info) continue;
      for (const inputName of Object.keys(info.inputs || {})) {
        if (BOOT_DIET_TITLE_BANNED_PREFIXES.some((p) => inputName.startsWith(p))) offenders.set(inputName, true);
      }
    }
  }
  return { offenders: [...offenders.keys()], titleKey };
}

function bootDietSimInputs(metafile) {
  const outputs = metafile && metafile.outputs ? metafile.outputs : {};
  const offenders = new Map();
  const closures = [];
  const main = bootDietClosureChunkNames(metafile, 'main.js');
  const titleKey = [...main.files.keys()].find((name) => main.files.get(name).inputs && 'src/ui/titleEntry.js' in main.files.get(name).inputs);
  // The game closure is what the title chunk imports (one dynamic hop) behind the title.
  closures.push(titleKey ? bootDietClosureChunkNames(metafile, titleKey) : main);
  const pregKey = [...main.files.keys()].find((name) => name.startsWith('presentationRegistry-'));
  if (pregKey) closures.push(bootDietClosureChunkNames(metafile, pregKey));
  for (const { chunks, files, prefix } of closures) {
    for (const chunk of chunks) {
      const info = files.get(chunk) || outputs[prefix + chunk];
      if (!info) continue;
      for (const inputName of Object.keys(info.inputs || {})) {
        if (!BOOT_DIET_SIM_PREFIXES.some((p) => inputName.startsWith(p))) continue;
        if (BOOT_DIET_ALLOWLIST.test(inputName)) continue;
        offenders.set(inputName, true);
      }
    }
  }
  return [...offenders.keys()];
}

function assertBootDietBudget(metafile) {
  const title = bootDietTitleOffenders(metafile);
  console.log(`[bundle] boot-diet gate: ${title.offenders.length} sim/render/vendor inputs in the title closure (budget 0)`);
  if (title.offenders.length) {
    throw new Error(
      `[bundle] boot-diet gate FAILED: ${title.offenders.length} inputs from src/{sim,systems,ai,combat,render}, vendor or node_modules in the title closure.\n`
      + 'The title chunk (bootEntry.js + titleEntry.js) imports no game graph: it streams in behind the title (gameGraphWaves.js).\n'
      + `  ${title.offenders.sort().slice(0, 12).join('\n  ')}`);
  }
  const offenders = bootDietSimInputs(metafile);
  console.log(`[bundle] boot-diet gate: ${offenders.length} sim-domain inputs on the title's main thread (budget ${BOOT_DIET_MAX_SIM_INPUTS})`);
  if (offenders.length > BOOT_DIET_MAX_SIM_INPUTS) {
    const sample = offenders.sort().slice(0, 12).join('\n  ');
    throw new Error(
      `[bundle] boot-diet gate FAILED: ${offenders.length} sim-domain inputs in the title closures, over the ${BOOT_DIET_MAX_SIM_INPUTS} ratchet.\n`
      + 'The title must not evaluate the simulation — move the read-only helper the presentation side needs into a leaf module instead of importing the sim system.\n'
      + `  ${sample}\n  …and ${offenders.length - 12} more`);
  }
}

// Build the production index.html: same DOM shell as the dev index.html, but loads the bundled
// main.js (no importmap — the bundle inlines three/rapier) and the copied CSS.
async function buildBundledHtml(metafile) {
  const devHtml = await readFile(join(ROOT, 'index.html'), 'utf8');
  // The dev html has an importmap script + a module script pointing at ./src/main.js. Replace both
  // with a single module script pointing at the bundled ./main.js (esbuild names it after the first
  // entry point). Keep the CSS links, the DOM shell, the meta, the icon.
  const html = devHtml
    // Boot timeline instrumentation exists only so probes can read parse-time startup marks.
    // The retail route strips both inline writers; src/core/bootTimeline.js additionally returns
    // an inert table under the dev define, so module-side bootMark calls publish nothing either.
    .replace(/\s*<!--[^>]*boot timeline[^>]*-->\s*<script>\s*\(function \(\) \{[\s\S]*?window\.__SF_BOOT_TIMELINE__[\s\S]*?\)\(\);\s*<\/script>/i, '')
    .replace(/\s*<script>\s*\/\/ Whole document parsed[\s\S]*?__SF_BOOT_TIMELINE__[\s\S]*?<\/script>/i, '')
    // strip the importmap block (the bundle resolves bare specifiers itself), including the
    // dev-only comment that explains it — check-bundle fails on any 'importmap' text left behind
    .replace(/(<!--[^>]*importmap[^>]*-->\s*)?<script type="importmap">[\s\S]*?<\/script>\s*/, '')
    // dev warmup links resolve through the importmap and have no meaning in the bundle:
    // the bundled main.js covers src/, and the vendor/ tree it points at is not shipped.
    .replace(/<link rel="modulepreload"[^>]*>\s*/g, '')
    // src/-scoped preload/prefetch hints are equally dev-only — the bundle does
    // not ship the src/ tree they point at.
    .replace(/<link\b(?=[^>]*\brel=["'](?:preload|prefetch)["'])(?=[^>]*\bhref=["']\.\/src\/)[^>]*>\s*/gi, '')
    // point the module script at the bundled output
    .replace('<script type="module" src="./src/ui/bootEntry.js"></script>', '<script type="module" src="./main.js"></script>');
  // A drifted index.html must fail the build here — a silently missed rewrite ships a
  // bundle whose script tag still points at the raw src/ tree and 404s at packaged boot.
  // Assert the rewrites actually landed (not just that no leftovers survive): if the
  // entry tag drifts so the pattern no longer matches, the replace no-ops and only
  // the presence check below can catch it.
  if (!html.includes('<script type="module" src="./main.js"></script>')) {
    throw new Error('index.html rewrite produced no bundled entry reference; update buildBundledHtml');
  }
  if (/["'(]\s*\.\/src\//.test(html) || /from\s+['"]\.\/src\//.test(html)) {
    throw new Error('index.html rewrite missed a source-module reference; update buildBundledHtml');
  }
  return pinVercelReleaseHtml(withGamePreloadList(html, metafile), process.env.VERCEL_URL);
}

/**
 * The chunks the title fetches ahead while the player looks at it (gameGraphWaves.js
 * fetchGameGraphAhead reads them from #sf-game-preloads): everything the titleEntry chunk reaches, statically
 * or dynamically, that is not already part of the title itself. Derived from the build graph, never listed by hand.
 */
function gameChunkPreloadList(metafile) {
  const entry = bootDietClosureChunkNames(metafile, 'main.js', false);
  const titleKey = [...entry.files.keys()].find((name) => entry.files.get(name).inputs && 'src/ui/titleEntry.js' in entry.files.get(name).inputs);
  if (!titleKey) throw new Error('[bundle] no chunk contains src/ui/titleEntry.js');
  const title = bootDietClosureChunkNames(metafile, titleKey, false);
  const titleSet = new Set([...entry.chunks, ...title.chunks]);
  // Discovery order of the build graph, which follows the wave order: the chunk the first wave needs is first in
  // the page's fetch queue, so the player's own press never waits behind the rest.
  const seen = new Set();
  const visit = (name) => {
    for (const imp of entry.files.get(name)?.imports || []) {
      if (!imp.path || (imp.kind !== 'import-statement' && imp.kind !== 'dynamic-import')) continue;
      const target = imp.path.startsWith(entry.prefix) ? imp.path.slice(entry.prefix.length) : imp.path;
      if (!entry.files.has(target) || seen.has(target) || titleSet.has(target)) continue;
      seen.add(target);
      visit(target);
    }
  };
  // The waves may sit in a shared chunk the title chunk imports statically, so every title chunk is a start.
  for (const name of [...titleSet].reverse()) visit(name);
  // A facade chunk (a dynamic import of a module that lives in a shared chunk) has no inputs of its own and is a real hop.
  const sourceOnly = (name) => { const inputs = Object.keys(entry.files.get(name).inputs || {}); return inputs.length > 0 && inputs.every((input) => input === 'src/ui/gameGraphModules.js'); };
  return [...seen].filter((name) => !sourceOnly(name)).map((name) => './' + name);
}

function withGamePreloadList(html, metafile) {
  const list = gameChunkPreloadList(metafile);
  const tag = '<script type="application/json" id="sf-game-preloads">' + JSON.stringify(list) + '</script>';
  if (!html.includes('</head>')) throw new Error('index.html has no head to carry the game preload list');
  return html.replace('</head>', () => tag + '\n</head>');
}

async function runLockedBuild() {
  const lock = await acquireReleaseBuildLock({ projectRoot: ROOT, buildRoot: join(ROOT, 'build') });
  let result = null;
  let failure = null;
  try {
    result = await build();
  } catch (error) {
    failure = error;
    try {
      await assertReleasePathSafe({ root: ROOT, path: OUT, label: 'release staging output', allowMissing: true });
      await rm(OUT, { recursive: true, force: true });
    }
    catch (cleanupError) {
      failure = new AggregateError([error, cleanupError], '[bundle] build failed and staging cleanup failed');
    }
  }
  try {
    await lock.release();
  } catch (releaseError) {
    failure = failure
      ? new AggregateError([failure, releaseError], '[bundle] build failed and its lock could not be released')
      : releaseError;
  }
  if (failure) throw failure;
  return result;
}

runLockedBuild().catch((err) => {
  console.error('[bundle] FAILED:', err);
  process.exit(1);
});
