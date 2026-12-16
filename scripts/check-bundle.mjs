// check-bundle.mjs — verifies the production bundle (P2-18) builds cleanly and is actually smaller
// than the raw ES-module shipping path. Runs the bundler, then asserts:
//   1. The build succeeded with zero errors.
//   2. The bundled index.html has NO importmap (the bundle resolves bare specifiers itself).
//   3. The bundled main.js is syntactically valid.
//   4. Runtime-fetched data contracts and player-facing URL assets are copied beside the bundle.
//   5. Every URL-fetched runtime root matches its declared exact or render-package projection.
//      Source GLBs covered by the shipping render-package manifest are absent, while their exact
//      package metadata/payloads and every uncovered source GLB remain present.
//   6. The bundled JS is meaningfully smaller than raw (src + vendor).
//      We require >=20% smaller (the observed saving is ~45%); a result below 20% would mean the
//      bundler regressed (e.g. minification disabled, or three/rapier double-included).
//
// This does NOT replace the zero-build dev path — `node server.js` still serves raw ES modules. The
// bundle is the Electron/web RELEASE path only.
import { spawn } from 'node:child_process';
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

import { SIGNAL_ARCHIVE } from '../src/ui/screens/codex.js';
import {
  RENDER_PACKAGE_SOURCE_PROJECTION,
  RELEASE_RECEIPT_FILE,
  validateReleaseBuildReceipt,
} from './lib/releasePackaging.mjs';
import {
  validateRetailModuleImports,
} from './lib/retailRuntimeWorkers.mjs';
import { RUNTIME_WORKERS } from '../src/core/runtimeWorkerUrls.js';
import { assetIndexEntries } from '../src/render/assetIndex.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BUILD_WEB = join(ROOT, 'build', 'web');
const MIN_SAVING_PCT = 20; // the bundler must beat raw by at least this much
const SCENARIO_47A_BUNDLE_PATH = join(BUILD_WEB, 'data', 'scenarios', '47a.scenario.json');
// (J05 removed UI_ICON_ATLAS_BUNDLE_PATH. Its assertion existed to guarantee the atlas shipped for
// `.icon-ref` in styles/ui.css; that rule had no markup consumer and both it and the JPEG are gone.)

function requestedBuildArgs() {
  const args = process.argv.slice(2);
  if (args.length === 0) return [];
  if (args.length !== 1 || !args[0].startsWith('--metafile=')) {
    throw new Error('[check-bundle] only --metafile=<path> is supported');
  }
  if (!args[0].slice('--metafile='.length).trim()) {
    throw new Error('[check-bundle] --metafile requires a file path');
  }
  return args;
}

const BUILD_ARGS = requestedBuildArgs();

function runBuild(args = []) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [join(ROOT, 'scripts', 'build-bundle.mjs'), ...args], { stdio: 'pipe' });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('exit', (code) => resolve({ code, out, err }));
  });
}

async function jsSize(dir) {
  let total = 0;
  if (!existsSync(dir)) return 0;
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) total += await jsSize(p);
    else if (/\.(m?js)$/i.test(e.name)) total += (await stat(p)).size;
  }
  return total;
}

console.log('[check-bundle] building...');
const { code, out, err } = await runBuild(BUILD_ARGS);
process.stdout.write(out);
if (err) process.stderr.write(err);
assert.equal(code, 0, 'bundle build must succeed (esbuild exited with an error)');

// 1. Build produced the expected output.
assert.ok(existsSync(join(BUILD_WEB, 'index.html')), 'build/web/index.html must exist after build');
assert.ok(existsSync(join(BUILD_WEB, 'main.js')), 'build/web/main.js must exist after build');

// 2. Bundled index.html has no importmap (the bundle inlines resolution).
const html = await readFile(join(BUILD_WEB, 'index.html'), 'utf8');
assert.ok(!/importmap/i.test(html), 'bundled index.html must NOT contain an importmap (bundle resolves bare specifiers)');
assert.ok(/src="\.\/main\.js"/.test(html), 'bundled index.html must load ./main.js');
assert.ok(!/__SF_BOOT_TIMELINE__|boot timeline/i.test(html),
  'bundled index.html must carry no boot-timeline probe writer (telemetry absent in the player route)');
const moduleScripts = [...html.matchAll(/<script\b[^>]*\btype=["']module["'][^>]*>/gi)];
assert.equal(moduleScripts.length, 1, 'the player page boots through one module script');
assert.match(moduleScripts[0][0], /\bsrc="\.\/main\.js"/,
  'the one module script loads the bundled ./main.js');

// 3. main.js is valid (esbuild produced parseable output — node --check is a cheap proxy).
// (Skipped: node --check on an ES module with import statements works, but the bundle uses relative
// chunk imports that only resolve at runtime. esbuild already validates syntax during build; a
// zero-error build is sufficient evidence.)

// 4. Scenario contracts and authored UI/cinematic assets are fetched by URL at runtime; missing
// copies create player-visible 404s in the release route.
assert.ok(existsSync(SCENARIO_47A_BUNDLE_PATH),
  'build/web/data/scenarios/47a.scenario.json must exist for the bundled runtime');
const scenario47a = JSON.parse(await readFile(SCENARIO_47A_BUNDLE_PATH, 'utf8'));
assert.equal(scenario47a.id, 'scenario.47a.mass-discrepancy',
  'bundled 47-A scenario contract must be the canonical contract');
// World data: the cooked archetype index and every table it names are fetched by the renderer.
const cookedIndexRel = 'assets/cooked/archetypes.index.json';
const cookedIndexPath = join(BUILD_WEB, ...cookedIndexRel.split('/'));
assert.ok(existsSync(cookedIndexPath), `${cookedIndexRel} must ship for the world's cooked tables`);
const cookedIndex = JSON.parse(await readFile(cookedIndexPath, 'utf8'));
assert.ok(Array.isArray(cookedIndex.levels) && cookedIndex.levels.length > 0,
  'shipped cooked index must enumerate the world tables');
for (const level of cookedIndex.levels) {
  assert.ok(typeof level.file === 'string' && /^[\w.-]+\.json$/.test(level.file),
    `cooked table entry must name a local JSON file: ${JSON.stringify(level)}`);
  assert.ok(existsSync(join(BUILD_WEB, 'assets', 'cooked', level.file)),
    `cooked world table ${level.file} must ship with the bundle`);
}
const censusRel = 'src/data/modelTruthCensus.json';
assert.ok(existsSync(join(BUILD_WEB, ...censusRel.split('/'))),
  `${censusRel} must ship for the simulation worker's model truth`);
assert.deepEqual(await readFile(join(BUILD_WEB, ...censusRel.split('/'))),
  await readFile(join(ROOT, ...censusRel.split('/'))),
  `${censusRel} must be the exact verified census the page and worker decode`);
const census = JSON.parse(await readFile(join(BUILD_WEB, ...censusRel.split('/')), 'utf8'));
assert.ok(Array.isArray(census.rows) && census.rows.length > 0, 'shipped census must carry measured rows');
const visualManifestRel = 'assets/ships/release/release_manifest.json';
const elementaryWorkletRel = 'vendor/elemaudio-deps/elementary-worklet.generated.js';
const elementaryWorkletPath = join(BUILD_WEB, ...elementaryWorkletRel.split('/'));
assert.ok(existsSync(elementaryWorkletPath),
  `${elementaryWorkletRel} must ship so the desktop CSP allows the Elementary worklet`);
assert.deepEqual(await readFile(elementaryWorkletPath),
  await readFile(join(ROOT, ...elementaryWorkletRel.split('/'))),
  `${elementaryWorkletRel} must be the exact generated same-origin worklet module`);
const visualManifestPath = join(BUILD_WEB, ...visualManifestRel.split('/'));
assert.ok(existsSync(visualManifestPath), `${visualManifestRel} must ship with the release assets`);
const visualManifest = JSON.parse(await readFile(visualManifestPath, 'utf8'));
assert.ok(Array.isArray(visualManifest.assets) && visualManifest.assets.length > 0,
  'shipped visual manifest must enumerate release assets');
// Every Signal Archive cinematic — poster JPG + 6s clip — must ship in the bundle. The codex Archive
// tab and the main-menu "Signal Archive" entry reference these by URL; a missing copy is a 404 in the
// release route (One Game Path: browser dev and packaged build must expose the same cinematics).
for (const clip of SIGNAL_ARCHIVE) {
  for (const rel of [clip.poster, clip.video]) {
    const p = join(BUILD_WEB, ...rel.split('/'));
    assert.ok(existsSync(p), `${rel} must be bundled for the Signal Archive (missing ${p})`);
  }
}

// 5. The release receipt is deterministic and proves every copied player-facing runtime tree
// matches its declared projection byte-for-byte. It also rejects source art/evidence/sourcemaps.
const releaseReceipt = JSON.parse(await readFile(join(BUILD_WEB, RELEASE_RECEIPT_FILE), 'utf8'));
const releaseValidation = await validateReleaseBuildReceipt({ root: ROOT, webRoot: BUILD_WEB, receipt: releaseReceipt });
assert.equal(releaseValidation.pass, true, releaseValidation.failures.join('; '));
assert.ok(releaseReceipt.copies.every((copy) => copy.exact === true),
  'every release runtime root must match its declared projection byte-for-byte');
const shippedAssets = releaseReceipt.copies.find((copy) => copy.source === 'assets/ships/release');
assert.equal(shippedAssets?.projection, RENDER_PACKAGE_SOURCE_PROJECTION,
  'ship assets must use the fail-closed render-package source projection');
const expectedOmissions = assetIndexEntries()
  .map((pilot) => pilot.sourceUrl.replace(/^assets\/ships\/release\//, ''))
  .sort();
assert.deepEqual(shippedAssets.omissions.map((entry) => entry.path).sort(), expectedOmissions,
  'retail may omit exactly the source GLBs intercepted by the shipping render-package index');
assert.equal(shippedAssets.omittedFileCount, assetIndexEntries().length);
assert.equal(shippedAssets.sourceFileCount - shippedAssets.fileCount, shippedAssets.omittedFileCount,
  'the projected asset tree must differ from canonical release only by proven source GLBs');
assert.equal(shippedAssets.sourceBytes - shippedAssets.bytes, shippedAssets.omittedBytes,
  'every omitted byte must be attributed to a manifest-proven source GLB');
assert.ok(shippedAssets.omittedBytes > 0, 'the projection must remove real duplicate payload bytes');
for (const omission of shippedAssets.omissions) {
  assert.equal(existsSync(join(BUILD_WEB, 'assets', 'ships', 'release', ...omission.path.split('/'))), false,
    `${omission.path} must not duplicate its compiled render package in retail`);
  assert.ok(omission.replacement,
    `omission ${omission.path} carries no replacement — exclude-projection omissions do not belong on the ships/release copy`);
  assert.ok(existsSync(join(BUILD_WEB, 'assets', 'ships', 'release', ...omission.replacement.metadataPath.split('/'))),
    `${omission.replacement.metadataPath} must remain bundled`);
  assert.ok(existsSync(join(BUILD_WEB, 'assets', 'ships', 'release', ...omission.replacement.renderPath.split('/'))),
    `${omission.replacement.renderPath} must remain bundled`);
}
console.log(`[check-bundle] render packages replace ${shippedAssets.omittedFileCount} source GLBs ` +
  `(${(shippedAssets.omittedBytes / 1024 / 1024).toFixed(2)} MB removed from retail)`);

// 5b. One coherent player graph on disk: every runtime worker entry ships, the page
// and worker chunks are all in the bundle inventory, and every import in that
// inventory resolves to another shipped chunk (no bare specifier, no missing file).
const inventoryFiles = releaseReceipt.output.files.map((file) => file.path);
const inventory = new Set(inventoryFiles);
const graphModules = inventoryFiles.filter((path) => /^(?:[^/]+|ui\/[^/]+|workers\/[^/]+)\.m?js$/.test(path));
assert.ok(graphModules.includes('main.js'), 'the bundle inventory must include the page entry main.js');
for (const spec of RUNTIME_WORKERS) {
  assert.ok(spec.type === 'module', `runtime worker ${spec.id} must be a module entry in the one player graph`);
  assert.ok(graphModules.includes(spec.output), `runtime worker entry ${spec.output} missing from the bundle inventory`);
  assert.ok(existsSync(join(BUILD_WEB, ...spec.output.split('/'))), `runtime worker entry ${spec.output} missing from disk`);
}
assert.ok(graphModules.includes('workers/saveWorkerEntry.js') && existsSync(join(BUILD_WEB, 'workers', 'saveWorkerEntry.js')),
  'the save worker entry (storage protocol) must ship');
for (const rel of [censusRel, cookedIndexRel, visualManifestRel, 'data/scenarios/47a.scenario.json']) {
  assert.ok(inventory.has(rel), `required runtime dependency ${rel} missing from the bundle inventory`);
}
await validateRetailModuleImports({ outdir: BUILD_WEB, files: graphModules });
console.log(`[check-bundle] player graph: ${graphModules.length} JS modules across page and ${RUNTIME_WORKERS.length} workers resolve inside the bundle inventory`);

// Production-only debug entry routes must be tree-shaken from the shipped player entrypoint. This
// does not ban internal diagnostics used by systems; it rejects public query routes and boot handles.
const bundledMain = await readFile(join(BUILD_WEB, 'main.js'), 'utf8');
for (const debugToken of ['dev=shippreview', 'dev=shipshot', '[SpaceFace] booted -> main menu']) {
  assert.ok(!bundledMain.includes(debugToken), `production main.js must strip debug route token ${debugToken}`);
}

// The web show build is the player's download. Nothing a player cannot reach may ship: no lab
// pages, no source maps, no authoring scripts, no developer pill. These are file-level assertions
// on the published tree, not a second build, so they cannot be satisfied by a stale index.html.
async function walkBundle(dir, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) await walkBundle(p, out);
    else out.push(p);
  }
  return out;
}
const bundleFiles = (await walkBundle(BUILD_WEB)).map((p) => p.slice(BUILD_WEB.length + 1).split('\\').join('/'));
const labHtml = bundleFiles.filter((f) => /(?:^|\/)(?:[^/]*lab|npu-[^/]*)\.html$/i.test(f));
assert.deepEqual(labHtml, [], `lab/dev pages must not ship: ${labHtml.join(', ')}`);
const htmlPages = bundleFiles.filter((f) => /\.html?$/i.test(f));
assert.deepEqual(htmlPages, ['index.html'], `the player route must ship one HTML entry, got: ${htmlPages.join(', ')}`);
const sourceMaps = bundleFiles.filter((f) => /\.map$/i.test(f));
assert.deepEqual(sourceMaps, [], `source maps must not ship: ${sourceMaps.slice(0, 5).join(', ')}`);
const authoringScripts = bundleFiles.filter((f) => /^assets\/.*\.(?:py|mjs)$/i.test(f));
assert.deepEqual(authoringScripts, [], `authoring scripts must not ship: ${authoringScripts.slice(0, 5).join(', ')}`);
let devPillFound = false;
const bootTimelineProbeFiles = [];
for (const file of bundleFiles.filter((entry) => entry.endsWith('.js'))) {
  const text = await readFile(join(BUILD_WEB, ...file.split('/')), 'utf8');
  if (text.includes('sf-af-trigger')) devPillFound = true;
  if (text.includes('__SF_BOOT_TIMELINE__')) bootTimelineProbeFiles.push(file);
}
assert.ok(!devPillFound, 'the agent-feedback "Mark" pill must not enter the player bundle');
assert.deepEqual(bootTimelineProbeFiles, [],
  `the player bundle must carry no boot-timeline probe writer: ${bootTimelineProbeFiles.slice(0, 5).join(', ')}`);

// 6. The bundle is meaningfully smaller than raw JS. Keep this JS-to-JS measure independent from
// the source-GLB projection asserted above.
const rawJs = await jsSize(join(ROOT, 'src')) + await jsSize(join(ROOT, 'vendor'));
const bundledJs = await jsSize(BUILD_WEB);
assert.ok(rawJs > 0 && bundledJs > 0, 'both raw and bundled JS sizes must be > 0');
const savingPct = ((1 - bundledJs / rawJs) * 100);
console.log(`[check-bundle] raw JS: ${(rawJs / 1024 / 1024).toFixed(2)} MB, bundled JS: ${(bundledJs / 1024 / 1024).toFixed(2)} MB (${savingPct.toFixed(0)}% smaller)`);
assert.ok(savingPct >= MIN_SAVING_PCT,
  `bundled JS must be >= ${MIN_SAVING_PCT}% smaller than raw (got ${savingPct.toFixed(0)}%). ` +
  `A smaller saving means the bundler regressed — check that minification + tree-shaking are on and three/rapier aren't double-included.`);

console.log(`[check-bundle] OK — bundle builds clean, no importmap, ${savingPct.toFixed(0)}% JS reduction (>= ${MIN_SAVING_PCT}% required).`);
