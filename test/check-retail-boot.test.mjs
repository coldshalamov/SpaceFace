// Retail smoke CLI, static-server helpers, and gameplay picture assessment.
// No browser, no build, no network: --dry-run must never launch anything.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

import {
  CHECK_NAMES, NEW_GAME_SELECTOR, SWARM_SELECTOR, UsageError, buildPlan, isCancelledAssetRequest, launchSwarm, mimeTypeFor, parseArgs, parseRange,
  inspectFlight, isRetailFlightReady, resolveStaticFile, summarizeWorldPicture,
} from '../scripts/check-retail-boot.mjs';
import { formatSwarmRoundKicker } from '../src/ui/swarmHudLayer.js';
import { PLAYER_JOURNEY_ROWS, validatePlayerJourneyReport } from '../scripts/lib/playerJourney.mjs';

const SCRIPT = fileURLToPath(new URL('../scripts/check-retail-boot.mjs', import.meta.url));
const PLAYER_PROBE = fileURLToPath(new URL('../scripts/probe-player-build.mjs', import.meta.url));

function run(...args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', timeout: 30_000 });
}

test('--dry-run prints the whole plan and exits 0 without a bundle on disk', () => {
  const result = run('--dry-run');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /plan mode: build then boot/);
  assert.match(result.stdout, /plan build: node scripts\/build-bundle\.mjs -> build\/web/);
  assert.match(result.stdout, /plan serve: build\/web on an ephemeral 127\.0\.0\.1 port/);
  assert.match(result.stdout, /plan browser: headless chromium on software GL/);
  assert.ok(result.stdout.includes(NEW_GAME_SELECTOR), 'names the menu marker it waits for');
  assert.match(result.stdout, /New Game -> Launch -> first playable picture/);
  assert.match(result.stdout, /window\.SF defined/);
  for (const name of CHECK_NAMES) assert.ok(result.stdout.includes(name), `plan lists check ${name}`);
  assert.match(result.stdout, /dry-run OK/);
  assert.doesNotMatch(result.stdout, /PASS|FAIL/, 'a dry run must not report check verdicts');
});

test('--dry-run --use-existing skips the build and honours --dir and route timeouts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'retail-boot-test-'));
  try {
    writeFileSync(join(dir, 'index.html'), '<!doctype html>');
    const result = run('--dry-run', '--use-existing', `--dir=${dir}`, '--menu-timeout-ms=90000', '--flight-timeout-ms=180000');
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /plan mode: boot an existing bundle \(no build\)/);
    assert.match(result.stdout, /plan build: skipped/);
    assert.match(result.stdout, /within 90000 ms/);
    assert.match(result.stdout, /first playable picture within 180000 ms/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--mode=swarm plans the ordinary Hitch and starting-gun route', () => {
  const result = run('--dry-run', '--mode=swarm');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Swarm -> Choose ship \(Hitch\) -> Select starting gun -> Launch round 1 -> first playable picture/);
  assert.match(result.stdout, /check speed and world pixels under W/);
  assert.match(result.stdout, /dry-run OK/);
});

test('Swarm selects Hitch through the starter yard before choosing a gun and launching', async () => {
  let starterId = 'starter_wasp';
  let gunDefId = 'wpn_autocannon_s';
  const actions = [];
  const hitch = 'button[data-starter-id="starter_hitch"]';
  const shipControls = new Map([
    [hitch, {
      click: async () => { starterId = 'starter_hitch'; actions.push('click Hitch'); },
      press: async (key) => {
        assert.deepEqual([key, starterId], ['Enter', 'starter_mule']);
        starterId = 'starter_hitch'; actions.push('press Hitch');
      },
    }],
    [`${hitch}[aria-pressed="true"]`, { waitFor: async () => assert.equal(starterId, 'starter_hitch') }],
    ['button[data-starter-id][aria-pressed="true"]', {
      press: async (key) => {
        assert.deepEqual([key, starterId], ['ArrowRight', 'starter_hitch']);
        starterId = 'starter_mule'; actions.push('step yard');
      },
      getAttribute: async (name) => { assert.equal(name, 'data-starter-id'); return starterId; },
    }],
  ]);
  const gunRow = {
    locator(selector) {
      assert.equal(selector, '[role="radio"][aria-checked="true"]');
      return { getAttribute: async (name) => { assert.equal(name, 'data-value'); return gunDefId; } };
    },
    getByRole(role, { name }) {
      assert.deepEqual([role, name], ['button', 'Next starting gun']);
      return { click: async () => { gunDefId = 'wpn_pulse_laser_s'; actions.push('pick gun'); } };
    },
  };
  const front = {
    waitFor: async ({ state }) => assert.equal(state, 'visible'),
    locator(selector) { assert.equal(selector, '[data-pick="gun"]'); return gunRow; },
    getByRole(role, { name }) {
      if (role === 'region' && name === 'Choose your ship') return { locator: selector => shipControls.get(selector) };
      assert.deepEqual([role, name], ['button', 'Launch round 1']);
      return { click: async () => actions.push('launch') };
    },
  };
  const page = { locator(selector) {
    if (selector === SWARM_SELECTOR) return { click: async () => actions.push('open Swarm') };
    assert.equal(selector, '[data-screen="crucible"][data-door-view="play"] .sf-play');
    return front;
  } };

  const flight = {};
  await launchSwarm(page, { menuTimeoutMs: 1_000 }, flight);
  assert.deepEqual(actions, ['open Swarm', 'click Hitch', 'step yard', 'press Hitch', 'pick gun', 'launch']);
  assert.deepEqual(flight.setup, { starterId: 'starter_hitch', hullId: 'ship_kestrel', gunDefId: 'wpn_pulse_laser_s' });
});

test('Swarm retail readiness uses the current round-one fight plate and the unveiled picture', () => {
  function observe({ wave = 1, phase = 'fight', covered = false, firstPicture = '100', speed = '0', legacyDial = false } = {}) {
    const box = (options = {}) => ({
      getClientRects: () => [{}], getAttribute: () => null, ...options,
    });
    // The live HUD publishes speed as #hud[data-speed]; a pre-Field-Hardware bundle still has the
    // dial's Speed meter. Both shapes must satisfy the same readiness contract.
    const dial = box({ getAttribute: (name) => (name === 'aria-valuenow' ? speed : null) });
    const elements = new Map([
      ['#hud', box({
        querySelector: () => dial,
        getAttribute: (name) => (name === 'data-speed' ? (legacyDial ? null : speed) : null),
      })],
      ['#screens', box({ hidden: true, getAttribute: () => 'true', querySelector: () => null })],
      ['#gl-canvas', box({ clientWidth: 1280, clientHeight: 720 })],
      ['#boot-overlay', box({ hidden: !covered, dataset: { firstPlayableFrameAt: firstPicture } })],
    ]);
    if (phase === 'fight') {
      elements.set('.sf-swhud__round[data-mode="fight"] .sf-swhud__round-kicker',
        box({ textContent: formatSwarmRoundKicker({ wave }) }));
    }
    return runInNewContext(`(${inspectFlight.toString()})()`, {
      document: {
        querySelector: (selector) => elements.get(selector), querySelectorAll: () => [],
        body: { classList: { contains: (name) => name === 'sf-swarm-flight' } },
      },
      getComputedStyle: () => ({ visibility: 'visible', opacity: '1' }),
    });
  }

  const firstRound = observe();
  assert.equal(firstRound.speed, 0, 'a level ship reads 0 m/s from #hud[data-speed]');
  assert.equal(firstRound.swarmRound, 'ROUND 1');
  assert.equal(isRetailFlightReady(firstRound, 'swarm'), true);
  assert.equal(firstRound.firstPictureAt, 100);
  assert.equal(observe({ speed: '212' }).speed, 212,
    'the ship speed comes from the live #hud[data-speed] attribute, not the retired dial');
  assert.equal(observe({ speed: '212', legacyDial: true }).speed, 212,
    'a bundle built before Field Hardware falls back to the dial meter only while data-speed is absent');
  assert.equal(observe({ speed: '' }).speed, null, 'a blank published speed is not a reading');
  for (const state of [{ wave: 2 }, { phase: 'between' }, { covered: true }, { firstPicture: '' }, { firstPicture: 'NaN' }, { speed: '' }]) {
    assert.equal(isRetailFlightReady(observe(state), 'swarm'), false, JSON.stringify(state));
  }
});

test('an unknown flag or a bad number is a usage error (exit 2), not a run', () => {
  for (const args of [['--bogus'], ['--dry-run', '--menu-timeout-ms=abc'], ['--menu-timeout-ms=5'],
    ['--flight-timeout-ms=5'], ['--dry-run=1'], ['--mode=gauntlet']]) {
    const result = run(...args);
    assert.equal(result.status, 2, `${args.join(' ')} -> ${result.status}`);
    assert.match(result.stderr, /\[retail-boot\]/);
    assert.doesNotMatch(result.stdout, /PASS|FAIL/);
  }
});

test('world picture assessment rejects blank, static, and dimension-mismatched canvas captures', () => {
  const width = 16;
  const height = 16;
  const picture = (colorAt) => {
    const data = Buffer.alloc(width * height * 4);
    for (let pixel = 0; pixel < width * height; pixel++) {
      data.fill(colorAt(pixel), pixel * 4, pixel * 4 + 3);
      data[pixel * 4 + 3] = 255;
    }
    return { width, height, data };
  };
  const before = picture((pixel) => (pixel % 4) * 64);
  const after = picture((pixel) => ((pixel + 1) % 4) * 64);
  assert.equal(summarizeWorldPicture(before, after).ok, true);
  assert.equal(summarizeWorldPicture(before, before).ok, false);
  assert.equal(summarizeWorldPicture(before, picture(() => 0)).ok, false);
  assert.throws(() => summarizeWorldPicture(before, { ...after, width: 32 }), /different sizes/);
});

test('the retail speed read shares its one attribute name with the live HUD producer', () => {
  // This gate once read a Speed meter that Field Hardware deleted, so it would have failed every
  // retail boot with "no speed". The producer and this reader must name the same attribute.
  const hud = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  assert.match(hud, /setAttr\(root, 'data-speed',/,
    'src/ui/hud.js publishes the ship speed as #hud[data-speed]; scripts/check-retail-boot.mjs reads it');
});

test('--use-existing with no bundle on disk is a usage error that says how to get one', () => {
  const missing = join(tmpdir(), 'retail-boot-definitely-missing-dir');
  const result = run('--dry-run', `--dir=${missing}`);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /no retail bundle/);
  assert.match(result.stderr, /build:bundle/);
});

test('parseArgs and buildPlan are pure and agree with each other', () => {
  const options = parseArgs([]);
  assert.equal(options.build, true);
  assert.equal(options.dryRun, false);
  assert.equal(options.mode, 'adventure');
  assert.equal(parseArgs(['--use-existing']).build, false);
  assert.equal(parseArgs([`--dir=${resolve('x')}`]).build, false, '--dir serves a prebuilt folder, so it never builds');
  assert.throws(() => parseArgs(['--nope']), UsageError);
  assert.ok(buildPlan(options).some((line) => line.startsWith('checks: ')));
});

test('static server helpers: MIME types the retail bundle needs, Range parsing, no traversal', () => {
  assert.match(mimeTypeFor('chunk-ABCD1234.js'), /^text\/javascript/);
  assert.equal(mimeTypeFor('rapier.wasm'), 'application/wasm');
  assert.equal(mimeTypeFor('ship.GLB'), 'model/gltf-binary');
  assert.equal(mimeTypeFor('intro.mp4'), 'video/mp4');
  assert.equal(mimeTypeFor('mystery.xyz'), 'application/octet-stream');

  assert.deepEqual(parseRange('bytes=0-9', 100), { start: 0, end: 9 });
  assert.deepEqual(parseRange('bytes=90-', 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=-10', 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=50-5000', 100), { start: 50, end: 99 });
  assert.equal(parseRange('bytes=100-', 100), 'bad');
  assert.equal(parseRange('bytes=abc', 100), 'bad');
  assert.equal(parseRange(undefined, 100), null);

  const dir = mkdtempSync(join(tmpdir(), 'retail-boot-static-'));
  try {
    mkdirSync(join(dir, 'sub'));
    writeFileSync(join(dir, 'index.html'), 'root');
    writeFileSync(join(dir, 'sub', 'index.html'), 'sub');
    writeFileSync(join(dir, 'a b.js'), 'x');
    assert.equal(resolveStaticFile(dir, '/'), join(dir, 'index.html'));
    assert.equal(resolveStaticFile(dir, '/sub/?x=1'), join(dir, 'sub', 'index.html'));
    assert.equal(resolveStaticFile(dir, '/a%20b.js#frag'), join(dir, 'a b.js'));
    assert.equal(resolveStaticFile(dir, '/missing.js'), null);
    assert.equal(resolveStaticFile(dir, '/../secret'), null);
    assert.equal(resolveStaticFile(dir, '/%2e%2e/secret'), null);
    assert.equal(resolveStaticFile(dir, '/%E0%A4%A'), null, 'malformed escape is a miss, not a throw');
    assert.equal(resolveStaticFile(dir, '/a%00.js'), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a game-cancelled asset load is a note; a cancelled chunk, a 404, or any other failure still fails', () => {
  const base = 'http://127.0.0.1:63286';
  // The two exact lines the first real run produced on a clean boot.
  assert.equal(isCancelledAssetRequest({ type: 'error', text: `Request failed ${base}/assets/ships/release/render-packages/pod-repair-patch/render.glb: net::ERR_ABORTED` }), true);
  assert.equal(isCancelledAssetRequest({ type: 'error', text: `Request failed ${base}/assets/ships/release/render-packages/works-massline-core/render.glb: net::ERR_ABORTED` }), true);
  // Aborted code is never excused: a half-loaded chunk or worker is a broken boot.
  assert.equal(isCancelledAssetRequest({ type: 'error', text: `Request failed ${base}/chunk-ABCD1234.js: net::ERR_ABORTED` }), false);
  assert.equal(isCancelledAssetRequest({ type: 'error', text: `Request failed ${base}/workers/sim.js: net::ERR_ABORTED` }), false);
  // Other failure classes and missing files are never excused.
  assert.equal(isCancelledAssetRequest({ type: 'error', text: `Request failed ${base}/assets/x.glb: net::ERR_CONNECTION_RESET` }), false);
  assert.equal(isCancelledAssetRequest({ type: 'error', text: `HTTP 404 ${base}/assets/x.glb` }), false);
  assert.equal(isCancelledAssetRequest({ type: 'pageerror', text: `Request failed ${base}/assets/x.glb: net::ERR_ABORTED` }), false);
  assert.equal(isCancelledAssetRequest(null), false);
});

test('the release smoke judges the shared player journey rows, not a private list', () => {
  const webRoot = '/fixture/build/web';
  const report = {
    ok: true, scope: 'player-route', webRoot, sourceRoot: false,
    chromiumHardware: true, chromiumSoftware: false,
    results: PLAYER_JOURNEY_ROWS.map(name => ({ name, pass: true })),
  };
  const judged = validatePlayerJourneyReport(report, { webRoot });
  assert.deepEqual(judged.rows, [...PLAYER_JOURNEY_ROWS]);
  for (const name of ['SWARM_FOCUS', 'SWARM_GRAPHICS_RECOVERY', 'SWARM_AGAIN_FRESH', 'TITLE_RETURN', 'SWARM_RESUME']) {
    assert.ok(PLAYER_JOURNEY_ROWS.includes(name), name);
  }
  assert.throws(() => validatePlayerJourneyReport({ ...report, results: report.results.slice(0, -1) }, { webRoot }),
    /Missing or duplicate player check ADVENTURE_CONTROL/);
  assert.throws(() => validatePlayerJourneyReport({ ...report, webRoot: 'build/show-other' }, { webRoot }),
    /Invalid player-bundle report or wrong retail root/);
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
