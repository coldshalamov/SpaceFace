#!/usr/bin/env node
// Serial interleaved measurements through the existing production fight and 47a
// runners. Run this parent under scripts/fleet/game-lock.mjs.
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = Object.fromEntries(process.argv.slice(2).map(arg => {
  const match = arg.match(/^--([^=]+)(?:=(.*))?$/);
  return match ? [match[1], match[2] ?? true] : [arg, true];
}));
const baseline = execFileSync('git', ['rev-parse', `${argv['baseline-ref'] || 'origin/master'}^{commit}`], { cwd: ROOT, encoding: 'utf8' }).trim();
const candidate = argv['candidate-ref'] === 'working-tree' ? null
  : execFileSync('git', ['rev-parse', `${argv['candidate-ref'] || 'HEAD'}^{commit}`], { cwd: ROOT, encoding: 'utf8' }).trim();
const adapter = '6f0e6c906d0e2931fe38c2d4f5023062c9797555';
const output = resolve(ROOT, argv.outdir || '.devshots/pro-sim-hotpath');
const runs = Number(argv.runs || 10);
const pass = argv.pass || 'all';
const captureOrder = argv['capture-order'] || 'scenario';
const keepInvalidAllocation = argv['keep-invalid-allocation'] === true;
const selected = String(argv.scenarios || 'swarm20,adventure,47a').split(',');
assert.ok(['all', 'cpu', 'allocation', 'work'].includes(pass));
assert.ok(['scenario', 'pass'].includes(captureOrder));
assert.ok(Number.isSafeInteger(runs) && runs >= 1);
const scenarios = { swarm20: { seed: 73311, ticks: 3600 }, adventure: { seed: 4242, ticks: 720 }, '47a': { seed: 47, ticks: 7200 } };
const keys = ['ticks', 'impactDiag', 'activityDiag', 'aiDiag', 'domainPaths', 'fieldAffected', 'fieldCount',
  'entsMean', 'entsMax', 'shipsMean', 'shipsMax', 'deaths', 'spawned', 'census', 'run', 'simTime', 'physics', 'dockingProxyCache'];
mkdirSync(output, { recursive: true });
const manifest = { schema: 'spaceface.hotpathRuns.v1', baseline, candidate: candidate || 'working-tree',
  adapterCommit: adapter, runsPerCpuArm: runs, node: process.version, pass,
  captureOrder, keepInvalidAllocation, scenarios, runs: [] };
const manifestPath = resolve(output, `manifest-${pass}.json`);
const expected = new Map();
if (argv.resume && existsSync(manifestPath)) {
  const previous = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(previous.baseline, manifest.baseline);
  assert.equal(previous.candidate, manifest.candidate);
  manifest.runs = previous.runs.filter(run => keepInvalidAllocation || !run.profile
    || run.kind !== 'allocation' || run.profile.validAllocationWindow);
  for (const run of manifest.runs) expected.set(run.scene, run.deterministic);
}

function capture(scene, arm, kind, repetition) {
  const identity = `${scene}-${kind}-${arm}-${String(repetition).padStart(2, '0')}`;
  if (manifest.runs.some(run => run.identity === identity)) {
    process.stdout.write(`RETAIN ${identity}\n`);
    return;
  }
  const rawPath = resolve(output, `${identity}.json.gz`);
  const resultPath = resolve(output, `${identity}-result.json`);
  const logPath = resolve(output, `${identity}.log`);
  const flags = kind === 'allocation' ? ['--expose-gc', '--single-threaded', '--no-allocation-buffer-parking', '--max-semi-space-size=256', '--no-incremental-marking',
    '--no-concurrent-marking', '--no-concurrent-sweeping'] : [];
  const config = scenarios[scene];
  assert.ok(config, `Unknown scenario: ${scene}`);
  const command = scene === '47a'
    ? ['scripts/sf-sim.mjs', 'run', '47a', '--seed', String(config.seed), '--ticks', String(config.ticks),
      '--inputs', 'test/47a.inputs.json', '--hash', '--work-counters', rawPath]
    : ['scripts/bench-sim-fight.mjs', `--scene=${scene}`, `--steps=${config.ticks}`, '--warm=0', '--hash',
      `--work-counters=${rawPath}`, `--out=${resultPath}`];
  const env = { ...process.env, SPACEFACE_SIM_HOTPATH: kind === 'work' ? '' : kind,
    SPACEFACE_SIM_WORK_SOURCE_REF: arm === 'master' ? baseline : candidate || '',
    SPACEFACE_SIM_WORK_ADAPTER_REF: arm === 'master' ? adapter : '',
    SPACEFACE_SIM_PROFILE_CAPACITY: String(Math.max(8192, config.ticks + 512)), SPACEFACE_PLAYER_STORE_DIR: '' };
  process.stdout.write(`START ${identity}\n`);
  const run = spawnSync(process.execPath, [...flags, ...command], { cwd: ROOT, env,
    encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  writeFileSync(logPath, run.stdout + '\n' + run.stderr);
  assert.equal(run.status, 0, `${identity} failed: ${run.error?.message || run.stderr.slice(-4000)}`);
  if (scene === '47a') writeFileSync(resultPath, run.stdout);
  const parsed = JSON.parse(readFileSync(resultPath, 'utf8'));
  const result = scene === '47a' ? parsed : parsed[0];
  const rawBuffer = readFileSync(rawPath);
  const raw = JSON.parse(gunzipSync(rawBuffer));
  assert.equal(raw.ticksMeasured, config.ticks, `${identity} tick count`);
  const deterministic = scene === '47a' ? { sha256: result.sha256, metrics: result.metrics, traceSummary: result.traceSummary }
    : { hash: result.hash, ...Object.fromEntries(keys.map(key => [key, result[key] ?? null])) };
  if (!expected.has(scene)) expected.set(scene, deterministic);
  assert.deepEqual(deterministic, expected.get(scene), `${identity} changed deterministic outcomes`);
  const hotpath = raw.hotpath;
  if (hotpath) assert.equal(raw.coverage.collectionProbesEnabled, false);
  const entry = { identity, scene, arm, kind, repetition, rawPath, resultPath, logPath,
    command: [process.execPath, ...flags, ...command], deterministic,
    rawSha256: createHash('sha256').update(rawBuffer).digest('hex'),
    sourceCount: Object.keys(raw.coverage.sourceHashes).length,
    sourceManifestSha256: createHash('sha256').update(JSON.stringify(Object.entries(raw.coverage.sourceHashes).sort(([a], [b]) => a.localeCompare(b)))).digest('hex'),
    ...(hotpath ? { profile: { ...hotpath, systems: hotpath.systems.map(({ samples, ...row }) => row), samples: undefined } }
      : { work: { systems: raw.systems, totalRecords: raw.totalRecords } }),
    populationSamples: result.populationSamples || null };
  manifest.runs.push(entry);
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  process.stdout.write(`DONE ${identity} fingerprint=${result.hash || result.sha256}`
    + (hotpath ? ` cpuMean=${hotpath.processCpuMsPerTick.mean.toFixed(4)} heapValid=${hotpath.validAllocationWindow}` : ` records=${raw.totalRecords}`) + '\n');
  if (kind === 'allocation' && !hotpath.validAllocationWindow) {
    const reason = `${identity} allocation invalid: GC tick=${hotpath.gcCrossedTickOrdinals.length}, call=${hotpath.gcCrossedInvocations.length}, negative=${hotpath.negativeHeapInvocations.length}`;
    if (keepInvalidAllocation) process.stdout.write(`DIAGNOSTIC retained unchanged: ${reason}\n`);
    else assert.equal(hotpath.validAllocationWindow, true, reason);
  }
}

function capturePass(scene, kind) {
  if (kind !== 'cpu') for (const arm of ['master', 'branch']) capture(scene, arm, kind, 1);
  else for (let run = 1; run <= runs; run++) {
    // The required order is master, branch, master, branch, in one parent session.
    capture(scene, 'master', 'cpu', run);
    capture(scene, 'branch', 'cpu', run);
  }
}
const passes = pass === 'all' ? ['work', 'allocation', 'cpu'] : [pass];
if (captureOrder === 'pass') {
  // H7 validates every scene before any long CPU batch. The same expected-state
  // map and manifest cover all passes; retained invalid heap captures stay invalid.
  for (const kind of passes) for (const scene of selected) capturePass(scene, kind);
} else {
  for (const scene of selected) for (const kind of passes) capturePass(scene, kind);
}
process.stdout.write(`MANIFEST ${manifestPath}\n`);
