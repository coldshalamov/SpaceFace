import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const ROOT = resolve(import.meta.dirname, '..');
const RUNNER = resolve(ROOT, 'scripts/run-vm-lane.mjs');

function dryRun(args) {
  const result = spawnSync(process.execPath, [RUNNER, ...args, '--dry-run'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 10_000,
  });
  return result;
}

function plan(args) {
  const result = dryRun(args);
  assert.equal(result.status, 0, result.stderr || 'dry-run should succeed');
  let value;
  try { value = JSON.parse(result.stdout); }
  catch (error) { assert.fail(`dry-run must print JSON only: ${error.message}\n${result.stdout}\n${result.stderr}`); }
  assert.ok(Array.isArray(value.steps));
  for (const row of value.steps) {
    assert.equal(typeof row.name, 'string');
    assert.equal(typeof row.script, 'string');
    assert.ok(Array.isArray(row.args));
    assert.ok(Object.hasOwn(row, 'game'));
    if (row.report !== undefined) {
      assert.equal(typeof row.report, 'string');
      const receiptDirectory = row.script === 'scripts/probe-player-build.mjs' ? 'play-route' : 'vm-lanes';
      assert.ok(row.report.startsWith(`.devshots/${receiptDirectory}/${value.label}`), row.report);
    }
  }
  return value;
}

test('CX-002 dry-run plans the requested pair and the extra zero-dwell dash pair', () => {
  const value = plan([
    '--job=cx-002-foundry-launch-pair', '--backend=d3d11', '--pairs=1', '--label=vm-lane-launch-test',
  ]);
  assert.equal(value.job, 'cx-002-foundry-launch-pair');
  assert.equal(value.backend, 'd3d11');
  assert.deepEqual(value.steps.map((row) => row.name), [
    'baseline-source', 'candidate-source',
    'dwell-1-baseline', 'dwell-1-candidate',
    'dash-baseline', 'dash-candidate',
  ]);

  const byName = new Map(value.steps.map((row) => [row.name, row]));
  for (const name of ['dwell-1-baseline', 'dwell-1-candidate']) {
    assert.ok(byName.get(name).args.includes('--title-dwell-ms=6000'), `${name} keeps the title dwell`);
    assert.ok(byName.get(name).args.includes('--setup-dwell-ms=4000'), `${name} keeps the setup dwell`);
  }
  for (const name of ['dash-baseline', 'dash-candidate']) {
    assert.ok(byName.get(name).args.includes('--title-dwell-ms=0'), `${name} has zero title dwell`);
    assert.ok(byName.get(name).args.includes('--setup-dwell-ms=0'), `${name} has zero setup dwell`);
  }
});

test('CX-002 even timed pairs reverse order, while odd pairs keep baseline first', () => {
  const value = plan([
    '--job=cx-002-foundry-launch-pair', '--backend=d3d11', '--pairs=2', '--label=vm-lane-order-test',
  ]);
  const names = value.steps.map((row) => row.name);
  const pair1 = names.filter((name) => name.startsWith('dwell-1-'));
  const pair2 = names.filter((name) => name.startsWith('dwell-2-'));
  assert.deepEqual(pair1, ['dwell-1-baseline', 'dwell-1-candidate']);
  assert.deepEqual(pair2, ['dwell-2-candidate', 'dwell-2-baseline']);
});

test('CX-001 dry-run pins the Round 12 tape and includes both live and headless authority steps', () => {
  const value = plan([
    '--job=cx-001-round12-flight-pair', '--backend=d3d11', '--pairs=1', '--label=vm-lane-frame-test',
  ]);
  assert.equal(value.job, 'cx-001-round12-flight-pair');
  assert.equal(value.backend, 'd3d11');
  const round = value.steps.find((row) => row.name === 'round12-1');
  assert.ok(round, 'the pinned Round 12 flight pair is included');
  assert.ok(round.args.some((arg) => arg.startsWith('--tape=')), 'the tracked tape is explicit');
  assert.ok(round.args.includes('--transfer'));
  assert.ok(round.args.includes('--delivery-trace'));
  assert.ok(round.args.includes('--hardware'), 'D3D11 selects the native hardware path');
  assert.ok(!round.args.includes('--full-buffer'));
  assert.ok(value.steps.some((row) => row.name === 'ordinary-foundry'));
  assert.ok(value.steps.some((row) => row.name === 'adventure-authority' && row.game === false));
});

test('invalid lane selectors fail before planning', () => {
  for (const args of [
    ['--job=cx-002-foundry-launch-pair', '--backend=d3d11', '--pairs=1', '--label=not a slug'],
    ['--job=cx-002-foundry-launch-pair', '--backend=swiftshader-ish', '--pairs=1', '--label=valid-slug'],
    ['--job=cx-001-round12-flight-pair', '--lane=1', '--backend=d3d11', '--pairs=1', '--label=valid-slug'],
  ]) {
    const result = dryRun(args);
    assert.notEqual(result.status, 0, 'invalid CLI values must be rejected');
  }
});

test('a lane selects its assigned first job and rejects the other job', () => {
  const launch = plan(['--lane=1', '--backend=d3d11', '--pairs=1', '--label=vm-lane-1-test']);
  assert.equal(launch.job, 'cx-002-foundry-launch-pair');
  const flight = plan(['--lane=2', '--backend=d3d11', '--pairs=1', '--label=vm-lane-2-test']);
  assert.equal(flight.job, 'cx-001-round12-flight-pair');

  const result = dryRun([
    '--lane=1', '--job=cx-001-round12-flight-pair', '--backend=d3d11', '--pairs=1', '--label=vm-lane-mismatch-test',
  ]);
  assert.notEqual(result.status, 0, 'lane/job conflicts must be rejected');
});

test('the software smoke defaults to one pair and leaves out the hardware dash', () => {
  const value = plan(['--lane=1', '--backend=software', '--label=vm-lane-software-test']);
  assert.equal(value.pairs, 1);
  const gameSteps = value.steps.filter(row => row.game);
  assert.deepEqual(gameSteps.map(row => row.name), ['dwell-1-baseline', 'dwell-1-candidate']);
  assert.ok(gameSteps.every(row => row.args.includes('--chromium-software')));
});

test('Again uses a single game session on the current checkout, with two cycles for software smoke', () => {
  for (const [backend, cycles] of [['d3d11', 10], ['software', 2]]) {
    const value = plan(['--lane=1', '--job=cx-024-again-soak', `--backend=${backend}`, '--label=again-test']);
    assert.equal(value.againCycles, cycles);
    assert.equal(value.baseline, undefined);
    assert.equal(value.steps.length, 1);
    const [step] = value.steps;
    assert.equal(step.game, true);
    assert.deepEqual(step.args.slice(0, 3), ['--route-only', '--swarm-again-only', `--again-cycles=${cycles}`]);
  }
});

test('resume dry-run requires an explicit label and plans without writing', () => {
  const result = dryRun([
    '--job=cx-002-foundry-launch-pair', '--backend=d3d11', '--pairs=1', '--resume',
  ]);
  assert.notEqual(result.status, 0, 'resume without a label must be rejected');

  const value = plan([
    '--job=cx-002-foundry-launch-pair', '--backend=d3d11', '--pairs=1',
    '--label=vm-lane-resume-test', '--resume',
  ]);
  assert.equal(value.resume, true);
});


test('the transfer fight probe bypasses only the first-run isolation refusal', () => {
  const source = readFileSync(resolve(ROOT, 'scripts/probe-adaptive-combat-pace.mjs'), 'utf8');
  assert.ok(source.includes("if (transfer) launchUrl.searchParams.set('tryAnyway', '1');"));
  assert.ok(source.indexOf("launchUrl.searchParams.set('tryAnyway', '1')") < source.indexOf('page.route(launchUrl.href'));
  assert.ok(!source.includes('if (deepPicture)'), 'the measured fight path must not reference the undeclared deepPicture binding');
});
