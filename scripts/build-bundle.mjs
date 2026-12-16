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
import { existsSync, readFileSync } from 'node:fs';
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
import {
  assertRetailGraph, assertRetailGraphBytes, moduleWorkerEntryPoints,
  validateRetailModuleWorkers, validateRetailPhysicsAssets, RETAIL_BROWSER_TARGETS,
} from './lib/retailRuntimeWorkers.mjs';
import { assertWorkerRealm, linkFlightChunks, wavePlugin } from './lib/retailFlightChunks.mjs';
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
// The startup boot-timeline instrumentation (window.__SF_BOOT_TIMELINE__ probe writers) is a
// probe surface, not player runtime work: the player build replaces the module with inert
// no-ops so no probe code ships. Errors, loading, controls and saves never read it.
const PLAYER_BOOT_TIMELINE_STUB = [
  'const INERT = Object.freeze({ version: 1, timeOrigin: 0, epochWall: 0, marks: [],',
  '  mark() { return null; }, table() { return []; }, line() { return ""; } });',
  'export function ensureBootTimeline() { return INERT; }',
  'export function bootMark() { return null; }',
  'export function bootMarkOnce() { return null; }',
  'export function bootMarkAt() { return null; }',
  'export function bootTimelineTable() { return []; }',
  'export function bootTimelineLine() { return ""; }',
].join('\n');

export const playerDevFlagPlugin = {
  name: 'player-dev-flag-fold',
  setup(esbuildBuild) {
    esbuildBuild.onLoad({ filter: /[\\/]src[\\/].*\.js$/ }, async (args) => {
      if (/[\\/]src[\\/]core[\\/]bootTimeline\.js$/.test(args.path)) {
        return { contents: PLAYER_BOOT_TIMELINE_STUB, loader: 'js' };
      }
      const text = await readFile(args.path, 'utf8');
      if (/[\\/]src[\\/]core[\\/]devMode\.js$/.test(args.path)) {
        return { contents: playerDevModeStubSource(text, args.path), loader: 'js' };
      }
      return { contents: foldDevFlagImports(text, args.path), loader: 'js' };
    });
  },
};

async function build() {
  await recoverPublishedOutput();
  await cleanOutputDir();
  return packageRelease(await bundleScripts(true));
}

// A focused build uses the production graph and gates without copying the asset tree.
async function bundleScripts(write) {
  const releaseBase = vercelReleaseBase(process.env.VERCEL_URL);
  const screens = await screenEntries();
  // bootEntry is the bundled entry: it paints the boot instrument, then imports the game graph.
  // loadingTerminalArt and introSignalRemixBoot stay stable-named entry chunks so the dynamic
  // imports inside bootEntry resolve to the same names in dev and retail.
  const entryPoints = { main: join(SRC, 'ui/bootEntry.js'), 'ui/loadingTerminalArt': join(SRC, 'ui/loadingTerminalArt.js'),
    'ui/introSignalRemixBoot': join(SRC, 'ui/introSignalRemixBoot.js'),
    // Module Workers join the main build as entries so code splitting dedupes
    // their vendored deps and gameplay modules into one shared graph instead of
    // re-bundling them or emitting a second worker-only build.
    ...moduleWorkerEntryPoints(ROOT) };

  console.log('[bundle] entry points:', Object.keys(entryPoints).length, '(bootEntry -> game + loadingTerminalArt + intro remix optics; ' + screens.length + ' screens via dynamic imports)');
  const result = await esbuild.build({
    write: false,
    chunkNames: '[name]-[hash]',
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
    // Resolve bare specifiers to npm packages. Rapier imports its vendored glue directly.
    // The exact bare `three` specifier is redirected to the same vendor core the import map uses.
    mainFields: ['browser', 'module', 'main'],
    conditions: ['browser', 'import'],
    // ...and the existing GLTFLoader alias remains pinned to its vendor copy.
    alias: retailBundleAliases(ROOT),
    plugins: [retailThreeCorePlugin(ROOT), wavePlugin, playerDevFlagPlugin],
    metafile: true,
    logLevel: 'warning',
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
  // The outputs now live in this process. The esbuild service (a Go process) still holds the whole
  // graph, about 3.2 GB, and counts against the same memory limit as the rollup link below: stop it.
  await esbuild.stop();

  await linkFlightChunks(result, { root: ROOT, outdir: OUT, entries: entryPoints, write });
  const linked = assertRetailGraph(result.metafile, { root: ROOT, outdir: OUT, entries: entryPoints });
  // Worker realm gate: no worker may load a chunk that holds the page boot, a screen, or a module
  // that reads document/window while it evaluates. Checked on the linked graph, both edge kinds.
  assertWorkerRealm(result.metafile, { readSource: input => readFileSync(resolve(ROOT, input), 'utf8') });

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
  const files = Object.keys(result.metafile.outputs).filter(name => name.endsWith('.js'));
  console.log('[bundle] ' + files.length + ' ESM files, ' + launchPlan(result.metafile).preloads.length + ' ahead of flight');
  if (!write) await buildBundledHtml(result.metafile);
  // The linked files are on disk; packaging needs only the graph and the diagnostics.
  return { metafile: result.metafile, linked, errors: result.errors, warnings: result.warnings };
}

async function packageRelease(result) {

  // Copy every URL-fetched runtime root from one canonical map. Ship authoring sources, Blender
  // files, evidence, rejected candidates, and previous exports are intentionally excluded: normal
  // play is release-authored and reads only assets/ships/release/. This preserves visual quality
  // byte-for-byte while preventing gigabytes of non-runtime production files from entering retail.
  await mkdir(OUT, { recursive: true });
  await copyReleaseRuntimeTrees({ root: ROOT, webRoot: OUT });
  // The desktop audio worklet is fetched by URL and must ship byte-identical to its source.
  const workletRel = 'vendor/elemaudio-deps/elementary-worklet.generated.js';
  const workletSource = join(ROOT, ...workletRel.split('/'));
  const workletShipped = join(OUT, ...workletRel.split('/'));
  if (!existsSync(workletSource)) {
    throw new Error(`[bundle] generated audio worklet is missing: ${workletRel}; run node scripts/gen-audio-worklet.mjs`);
  }
  if (!existsSync(workletShipped) || !readFileSync(workletShipped).equals(readFileSync(workletSource))) {
    throw new Error(`[bundle] release did not ship the generated audio worklet: ${workletRel}`);
  }
  await validateRetailPhysicsAssets(OUT);
  await runNodeGate('scripts/check-render-package-instance-plan.mjs', [
    '--package-dir', join(OUT, 'assets', 'ships', 'release', 'render-packages'),
  ]);

  // Classic workers are gone: every runtime worker is a module entry of the one
  // build above. Validate their emitted files resolve inside the deployment root.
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
  assertRetailGraphBytes(result.linked, releaseReceipt.output.files);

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

// The same closure drives the budget and the browser hints. Only the title
// dispatches flight waves. Following another dynamic hop here would eagerly
// fetch every station panel, settings dialog and optional decoder.
function launchPlan({ outputs }) {
  const keyFor = input => {
    const path = Object.keys(outputs).find(file => outputs[file].inputs?.[input]);
    if (!path) throw new Error('[bundle] missing launch input ' + input);
    return path;
  };
  const title = keyFor('src/ui/titleEntry.js');
  const boot = keyFor('src/ui/bootEntry.js');
  const prefix = boot.slice(0, boot.lastIndexOf('/') + 1);
  const startup = new Set(), flight = new Set();
  function include(file, set) {
    if (set.has(file) || startup.has(file)) return;
    if (!outputs[file]) throw new Error('[bundle] missing launch dependency ' + file);
    set.add(file);
    for (const edge of outputs[file].imports) {
      if (edge.kind === 'import-statement') include(edge.path, set);
    }
  }
  include(boot, startup);
  include(title, startup);
  for (const file of new Set([keyFor('src/ui/gameGraphWaves.js'), title])) {
    for (const edge of outputs[file].imports) {
      if (edge.kind === 'dynamic-import') include(edge.path, flight);
    }
  }
  if (!flight.has(keyFor('src/runtime/presentationRegistry.js'))) throw new Error('Missing flight presentation wave');
  const sources = files => new Set([...files].flatMap(file => Object.keys(outputs[file].inputs)));
  return {
    title: './' + title.slice(prefix.length),
    titleOffenders: [...sources(startup)].filter(input => BOOT_DIET_TITLE_BANNED_PREFIXES.some(p => input.startsWith(p))),
    simInputs: [...sources(flight)].filter(input => !BOOT_DIET_ALLOWLIST.test(input) && BOOT_DIET_SIM_PREFIXES.some(p => input.startsWith(p))),
    preloads: [...flight].map(file => './' + file.slice(prefix.length)),
  };
}

function assertBootDietBudget(metafile) {
  const count = Object.keys(metafile.outputs).filter(name => name.endsWith('.js')).length;
  if (count > 150) throw new Error('[bundle] ' + count + ' launch and lazy ESM files exceed the 150-file budget');
  const { titleOffenders, simInputs: offenders } = launchPlan(metafile);
  console.log(`[bundle] boot-diet gate: ${titleOffenders.length} sim/render/vendor inputs in the title closure (budget 0)`);
  if (titleOffenders.length) {
    throw new Error(
      `[bundle] boot-diet gate FAILED: ${titleOffenders.length} inputs from src/{sim,systems,ai,combat,render}, vendor or node_modules in the title closure.\n`
      + 'The title chunk (bootEntry.js + titleEntry.js) imports no game graph: it streams in behind the title (gameGraphWaves.js).\n'
      + `  ${titleOffenders.sort().slice(0, 12).join('\n  ')}`);
  }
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
export async function buildBundledHtml(metafile, read = readFile) {
  const devHtml = await read(join(ROOT, 'index.html'), 'utf8');
  // The dev html has an importmap script + a module script pointing at ./src/main.js. Replace both
  // with a single module script pointing at the bundled ./main.js (esbuild names it after the first
  // entry point). Keep the CSS links, the DOM shell, the meta, the icon.
  const html = devHtml
    // Boot timeline instrumentation exists only so probes can read parse-time startup marks.
    // The retail route strips both inline writers; the player build also stubs
    // src/core/bootTimeline.js to inert no-ops (playerDevFlagPlugin), so no probe code ships.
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
  if (/__SF_BOOT_TIMELINE__|boot timeline/i.test(html)) {
    throw new Error('index.html rewrite left the boot-timeline probe writer in place; update buildBundledHtml');
  }
  return pinVercelReleaseHtml(withGamePreloadList(html, metafile), process.env.VERCEL_URL);
}

function withGamePreloadList(html, metafile) {
  const { title, preloads: list } = launchPlan(metafile);
  const tag = '<script type="application/json" id="sf-game-preloads">' + JSON.stringify(list) + '</script>';
  if (!html.includes('</head>')) throw new Error('index.html has no head to carry the game preload list');
  return html.replace('</head>', () => '<link rel="modulepreload" href="' + title + '">\n' + tag + '\n</head>');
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

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await runNodeGate('scripts/generated.mjs', ['--check']);
    if (process.argv.includes('--scripts-only')) await bundleScripts(false);
    else await runLockedBuild();
  } catch (error) {
    console.error('[bundle] FAILED:', error);
    process.exitCode = 1;
  }
}
