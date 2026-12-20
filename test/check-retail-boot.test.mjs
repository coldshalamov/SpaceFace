// Retail boot adapter: CLI plan, bundle-shape isolation checks, and the verdict
// translation over the shared player journey (GATE-15: this script keeps no browser
// route of its own; scripts/probe-player-build.mjs flies and
// scripts/lib/playerJourney.mjs judges). No browser, no build, no network in tests:
// --dry-run must never launch anything, and the journey verdict is exercised with
// report fixtures through the real shared judge.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  CHECK_NAMES, UsageError, buildPlan, bundleShapeProblems, judgePlayerJourneyReport, parseArgs,
} from '../scripts/check-retail-boot.mjs';
import { PLAYER_JOURNEY_ROWS, validatePlayerJourneyReport } from '../scripts/lib/playerJourney.mjs';

const SCRIPT = fileURLToPath(new URL('../scripts/check-retail-boot.mjs', import.meta.url));
const PLAYER_PROBE = fileURLToPath(new URL('../scripts/probe-player-build.mjs', import.meta.url));

function run(...args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', timeout: 30_000 });
}

test('--dry-run prints the whole plan and exits 0 without a bundle on disk', () => {
  const result = run('--dry-run');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /plan mode: build then fly/);
  assert.match(result.stdout, /plan build: node scripts\/build-bundle\.mjs -> build\/web/);
  assert.match(result.stdout, /plan bundle-shape:/);
  // The plan names the Chromium flag this platform's spawn actually uses.
  const expectedChromiumFlag = process.platform === 'win32' ? '--chromium-hardware' : '--chromium-software';
  assert.ok(result.stdout.includes(`--root=<bundle> ${expectedChromiumFlag}) on build/web`),
    'plan journey line names the spawn Chromium flag');
  assert.doesNotMatch(result.stdout,
    new RegExp(process.platform === 'win32' ? '--chromium-software' : '--chromium-hardware'),
    'plan must not name the Chromium flag the spawn does not use');
  assert.match(result.stdout, /title -> Swarm \(starter yard, pause\/resume, focus, graphics recovery, Again\) -> title return -> Adventure/);
  assert.match(result.stdout, /covers the requested adventure door and the other/);
  assert.match(result.stdout, /scripts\/lib\/playerJourney\.mjs/);
  for (const name of CHECK_NAMES) assert.ok(result.stdout.includes(name), `plan lists check ${name}`);
  assert.deepEqual([...CHECK_NAMES], ['build', 'bundle-shape', 'player-journey']);
  assert.match(result.stdout, /dry-run OK/);
  assert.doesNotMatch(result.stdout, /PASS|FAIL/, 'a dry run must not report check verdicts');
});

test('--dry-run --use-existing skips the build and honours --dir', () => {
  const dir = mkdtempSync(join(tmpdir(), 'retail-boot-test-'));
  try {
    writeFileSync(join(dir, 'index.html'), '<!doctype html>');
    const result = run('--dry-run', '--use-existing', `--dir=${dir}`);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /plan mode: fly an existing bundle \(no build\)/);
    assert.match(result.stdout, /plan build: skipped/);
    assert.ok(result.stdout.includes(dir.split(sep).join('/')), 'plan names the served bundle root');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--mode=swarm plans the shared journey covering both doors', () => {
  const result = run('--dry-run', '--mode=swarm');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /covers the requested swarm door and the other/);
  assert.match(result.stdout, /dry-run OK/);
});

test('an unknown flag or a bad number is a usage error (exit 2), not a run', () => {
  for (const args of [['--bogus'], ['--dry-run', '--build-timeout-ms=abc'], ['--build-timeout-ms=5'],
    ['--dry-run=1'], ['--mode=gauntlet']]) {
    const result = run(...args);
    assert.equal(result.status, 2, `${args.join(' ')} -> ${result.status}`);
    assert.match(result.stderr, /\[retail-boot\]/);
    assert.doesNotMatch(result.stdout, /PASS|FAIL/);
  }
});

// GATE-15 retired this script's own menu/flight timeouts with its private browser
// route; the journey probe owns its budgets now. The old flags refuse as unknown
// arguments instead of being silently ignored.
test('the retired per-route timeout flags refuse instead of being ignored', () => {
  for (const args of [['--dry-run', '--menu-timeout-ms=90000'], ['--dry-run', '--flight-timeout-ms=180000']]) {
    const result = run(...args);
    assert.equal(result.status, 2, `${args.join(' ')} -> ${result.status}`);
    assert.match(result.stderr, /unknown argument/);
  }
});

test('parseArgs and buildPlan are pure and agree with each other', () => {
  const options = parseArgs([]);
  assert.equal(options.build, true);
  assert.equal(options.dryRun, false);
  assert.equal(options.mode, 'adventure');
  assert.equal(parseArgs(['--use-existing']).build, false);
  assert.equal(parseArgs([`--dir=${resolve('x')}`]).build, false, '--dir flies a prebuilt folder, so it never builds');
  assert.throws(() => parseArgs(['--nope']), UsageError);
  assert.ok(buildPlan(options).some((line) => line.startsWith('checks: ')));
  assert.ok(buildPlan(options).some((line) => line.startsWith('journey: shared player journey')));
});

test('--use-existing with no bundle on disk is a usage error that says how to get one', () => {
  const missing = join(tmpdir(), 'retail-boot-definitely-missing-dir');
  const result = run('--dry-run', `--dir=${missing}`);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /no retail bundle/);
  assert.match(result.stderr, /build:bundle/);
});

function fakeBundle(t, { indexExtra = '', receipt = true, hashedChunk = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'retail-boot-bundle-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'index.html'),
    `<!doctype html><script type="module" src="./main.js"></script>${indexExtra}`);
  writeFileSync(join(dir, 'main.js'), '// bundle entry fixture\n');
  if (receipt) writeFileSync(join(dir, 'spaceface-release-build.json'), '{"schema":"fixture"}\n');
  if (hashedChunk) writeFileSync(join(dir, 'chunk-abcdef012345.js'), '// hashed chunk fixture\n');
  return dir;
}

test('bundle-shape passes a well-formed retail folder', async (t) => {
  assert.deepEqual(await bundleShapeProblems(fakeBundle(t)), []);
});

test('bundle-shape names each isolation break: importmap, raw src refs, missing receipt, unhashed-only chunks', async (t) => {
  assert.match((await bundleShapeProblems(fakeBundle(t, { indexExtra: '<script type="importmap">{}</script>' }))).join('; '), /importmap/);
  assert.match((await bundleShapeProblems(fakeBundle(t, { indexExtra: '<script src="./src/main.js"></script>' }))).join('; '), /raw \.\/src\/ tree/);
  assert.match((await bundleShapeProblems(fakeBundle(t, { receipt: false }))).join('; '), /release receipt.*missing/);
  assert.match((await bundleShapeProblems(fakeBundle(t, { hashedChunk: false }))).join('; '), /content-hashed chunk/);
  const empty = mkdtempSync(join(tmpdir(), 'retail-boot-bundle-empty-'));
  t.after(() => rmSync(empty, { recursive: true, force: true }));
  assert.match((await bundleShapeProblems(empty)).join('; '), /is missing/);
});

function journeyReport(overrides = {}) {
  return {
    ok: true, scope: 'player-route', webRoot: '/fixture/build/web', sourceRoot: false,
    chromiumHardware: true, chromiumSoftware: false,
    results: PLAYER_JOURNEY_ROWS.map(name => ({ name, pass: true })),
    ...overrides,
  };
}

test('the adapter judges a complete journey report through the shared contract', () => {
  const judged = judgePlayerJourneyReport(journeyReport(), '/fixture/build/web', 0);
  assert.equal(judged.ok, true);
  assert.match(judged.detail, /shared player journey passed/);
  assert.deepEqual(judged.journey.rows, [...PLAYER_JOURNEY_ROWS]);
  // The same judge the fleet gate runs, unchanged:
  assert.deepEqual(
    validatePlayerJourneyReport(journeyReport(), { webRoot: '/fixture/build/web' }).rows,
    [...PLAYER_JOURNEY_ROWS]);
});

test('a passing-looking report with a nonzero probe exit still refuses (stale report guard)', () => {
  for (const exitCode of [1, -1]) {
    const judged = judgePlayerJourneyReport(journeyReport(), '/fixture/build/web', exitCode);
    assert.equal(judged.ok, false, `exit ${exitCode}`);
    assert.match(judged.detail, new RegExp(`journey probe exited ${exitCode} without a clean run`));
  }
});

test('the adapter names failed journey rows instead of a generic refusal', () => {
  const report = journeyReport({
    ok: false,
    results: PLAYER_JOURNEY_ROWS.map(row => ({ name: row, pass: row !== 'SWARM_THRUST' })),
  });
  const judged = judgePlayerJourneyReport(report, '/fixture/build/web', 1);
  assert.equal(judged.ok, false);
  assert.match(judged.detail, /journey failed rows: SWARM_THRUST/);
});

test('the adapter refuses a missing row, a wrong root, and a missing report', () => {
  const missing = judgePlayerJourneyReport(
    journeyReport({ results: journeyReport().results.slice(0, -1) }), '/fixture/build/web', 0);
  assert.equal(missing.ok, false);
  assert.match(missing.detail, /Missing or duplicate player check ADVENTURE_CONTROL/);
  const wrongRoot = judgePlayerJourneyReport(journeyReport(), 'build/show-other', 0);
  assert.equal(wrongRoot.ok, false);
  assert.match(wrongRoot.detail, /Invalid player-bundle report or wrong retail root/);
  const noReport = judgePlayerJourneyReport(null, '/fixture/build/web', 1);
  assert.equal(noReport.ok, false);
  assert.match(noReport.detail, /produced no report \(exit 1\)/);
});

test('the journey runner and the live HUD producer share the one speed attribute name', () => {
  // The retired retail reader once read a Speed meter Field Hardware deleted. The
  // journey probe is now the only reader; producer and reader must name the same
  // attribute (#hud[data-speed], published by src/ui/hud.js).
  const hud = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  assert.match(hud, /setAttr\(root, 'data-speed',/,
    'src/ui/hud.js publishes the ship speed as #hud[data-speed]');
  const probe = readFileSync(new URL('../scripts/probe-player-build.mjs', import.meta.url), 'utf8');
  assert.match(probe, /getAttribute\('data-speed'\)/,
    'scripts/probe-player-build.mjs reads the published #hud[data-speed] speed');
});

test('the player runner prints usage and refuses bad arguments without launching or writing output', () => {
  const help = spawnSync(process.execPath, [PLAYER_PROBE, '--help'], { encoding: 'utf8', timeout: 20_000 });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Usage: node scripts\/probe-player-build\.mjs/);
  const refused = spawnSync(process.execPath, [PLAYER_PROBE, '--swarm-launch-only'], { encoding: 'utf8', timeout: 20_000 });
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /--swarm-launch-only requires --route-only/);
  assert.doesNotMatch(refused.stderr, /game-lock spawned|spawning game-lock/);
});
