import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { gzipSync } from 'node:zlib';

const ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const dist = value => ({ count: 2, mean: value, median: value, q1: value, q3: value, iqr: 0, p99: value, max: value });
const childPaths = ['scripts/lib/systemHotpathProfile.mjs', 'scripts/lib/systemWorkInstrumentation.mjs',
  'scripts/bench-sim-fight.mjs', 'scripts/sf-sim.mjs', 'scripts/sf-sim-cli.mjs'];

function fixtureManifest(directory, { after = false, invalid = false } = {}) {
  mkdirSync(directory, { recursive: true });
  const manifest = { baseline: 'base', candidate: 'candidate', adapterCommit: 'adapter', node: 'v24.22.3',
    pass: 'all', scenarios: {}, runs: [] };
  for (const scene of ['swarm20', 'adventure', '47a']) {
    manifest.scenarios[scene] = { seed: 1, ticks: 2 };
    for (const kind of ['work', 'allocation', 'cpu']) {
      for (let repetition = 1; repetition <= (kind === 'cpu' ? 10 : 1); repetition++) {
        for (const arm of ['master', 'branch']) {
          const identity = `${scene}-${kind}-${arm}-${repetition}`;
          const bad = invalid && scene === 'swarm20' && kind === 'allocation' && arm === 'branch';
          const changed = after && arm === 'branch';
          const heap = changed ? 10 : 1000;
          const ownerSamples = bad ? [-1368, 1384] : [heap - 2, heap - 2];
          const cpu = changed ? 5 : 10;
          const coverage = { referenceCommit: arm === 'master' ? 'base' : 'candidate',
            adapterCommit: arm === 'master' ? 'adapter' : null,
            adapterPaths: arm === 'master' ? ['src/core/authoritativeSimStep.js', 'src/core/sim.js'] : [],
            sourceHashes: { 'src/fixture.js': 'same-source' },
            measurementSourceHashes: Object.fromEntries(childPaths.map(path => [path, 'same-probe'])),
            measurementAdapterSha256: 'same-adapter', collectionProbesEnabled: kind === 'work' };
          const raw = { coverage, ticksMeasured: 2, totalRecords: 4,
            systems: [{ id: 'fixture', invocations: 2, totalRecords: 4, recordsPerTick: 2 }],
            ticks: [{ systems: { fixture: { invocations: 1 } } }, { systems: { fixture: { invocations: 1 } } }] };
          if (kind !== 'work') raw.hotpath = {
            mode: kind, ticksMeasured: 2, allocationMethod: 'synthetic signed net heap occupancy',
            externalMethod: 'synthetic net external occupancy', flags: kind === 'allocation' ? ['--fixture'] : [],
            calibration: dist(1), validAllocationWindow: !bad,
            gcEvents: [], gcCrossedTickOrdinals: [], gcCrossedInvocations: [],
            negativeHeapTickOrdinals: [], negativeHeapInvocations: bad ? [0] : [],
            processCpuMsPerTick: dist(cpu), elapsedMsPerTick: dist(cpu),
            rawHeapBytesPerTick: dist(heap), steadyRawHeapBytesPerTick: dist(heap),
            rawUnattributedHeapBytesPerTick: dist(2),
            systems: [{ id: 'fixture', invocations: 2, elapsedMsPerTick: cpu / 2,
              rawHeapBytes: ownerSamples[0] + ownerSamples[1],
              adjustedOwnerHeapBytes: ownerSamples[0] + ownerSamples[1] - 2, externalBytes: 0,
              samples: { invocations: [1, 1], rawHeapBytes: ownerSamples } }],
            samples: { tick: [100, 101], startMs: [0, 1], endMs: [0.9, 1.9],
              rawHeapBytes: [heap, heap], rawUnattributedHeapBytes: ownerSamples.map(value => heap - value),
              externalBytes: [0, 0], invocations: { ownerIds: ['fixture'], owner: [0, 0], tick: [0, 1],
                startMs: [0.1, 1.1], endMs: [0.8, 1.8], rawHeapBytes: ownerSamples } },
          };
          const rawPath = join(directory, `${identity}.json.gz`);
          const bytes = gzipSync(JSON.stringify(raw));
          writeFileSync(rawPath, bytes);
          manifest.runs.push({ identity, scene, kind, arm, repetition, rawPath, rawSha256: sha(bytes),
            deterministic: { hash: 'unchanged-state' }, command: ['synthetic-capture'], populationSamples: null });
        }
      }
    }
  }
  const path = join(directory, 'manifest.json');
  writeFileSync(path, JSON.stringify(manifest));
  return path;
}

function render(manifest, output, extras = []) {
  return spawnSync(process.execPath, ['scripts/report-sim-hotpath.mjs', `--manifest=${manifest}`,
    `--out=${output}`, ...extras], { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
}

test('report rejects invalid heap by default and never promotes a positive aggregate in diagnostic mode', () => {
  const directory = mkdtempSync(join(tmpdir(), 'sf-hotpath-report-'));
  try {
    const beforePath = join(directory, 'before.md');
    const before = render(fixtureManifest(join(directory, 'before-captures')), beforePath);
    assert.equal(before.status, 0, before.stderr);
    const baselinePath = beforePath.replace(/\.md$/, '.json');
    const baselineBytes = readFileSync(baselinePath);
    const manifest = fixtureManifest(join(directory, 'invalid-captures'), { after: true, invalid: true });
    const strictPath = join(directory, 'strict.md');
    const args = ['--phase=after', `--before=${baselinePath}`];
    const strict = render(manifest, strictPath, args);
    assert.notEqual(strict.status, 0);
    assert.match(strict.stderr, /allocation invalid/);
    assert.equal(existsSync(strictPath), false);
    const diagnosticPath = join(directory, 'diagnostic.md');
    const diagnostic = render(manifest, diagnosticPath, [...args, '--include-invalid-heap-diagnostics']);
    assert.equal(diagnostic.status, 0, diagnostic.stderr);
    const report = JSON.parse(readFileSync(diagnosticPath.replace(/\.md$/, '.json')));
    const swarm = report.scenarios.swarm20;
    assert.equal(swarm.allocationProxyTargetStatus, 'UNVERIFIED');
    assert.equal(swarm.rawHeapReductionPercent, null);
    assert.equal(swarm.freshControlRawHeapReductionPercent, null);
    assert.equal(swarm.signedHeapDeltaDiagnostics.h2ToAfterPercent, 99);
    assert.equal(swarm.signedHeapDeltaDiagnostics.acceptanceEligible, false);
    assert.equal(swarm.branch.allocation.invalidOwnerWindows[0].rawHeapBytes, -1368);
    assert.deepEqual(swarm.branch.allocation.rawHeapBytesByTick, [10, 10]);
    assert.deepEqual(swarm.branch.allocation.rawUnattributedHeapBytesByTick, [1378, -1374]);
    assert.equal(swarm.cpuReductionPercent, 50);
    assert.equal(swarm.allocationTargetBaselineBytesPerTick, 1000);
    assert.equal(report.allocationBaseline.sha256, sha(baselineBytes));
    assert.deepEqual(readFileSync(baselinePath), baselineBytes);
    const markdown = readFileSync(diagnosticPath, 'utf8');
    assert.match(markdown, /signed owner used-heap delta — DIAGNOSTIC/);
    assert.match(markdown, /requested used-heap proxy reduction ≥80%: \*\*UNVERIFIED\*\*/);
    const validPath = join(directory, 'valid.md');
    const valid = render(fixtureManifest(join(directory, 'valid-captures'), { after: true }), validPath, args);
    assert.equal(valid.status, 0, valid.stderr);
    const validReport = JSON.parse(readFileSync(validPath.replace(/\.md$/, '.json')));
    assert.equal(validReport.scenarios.swarm20.allocationProxyTargetStatus, 'PASS');
    assert.equal(validReport.scenarios.swarm20.rawHeapReductionPercent, 99);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('profile pass ordering validates all scenes before CPU and retains invalid arms without retry', () => {
  const directory = mkdtempSync(join(tmpdir(), 'sf-hotpath-parent-'));
  try {
    const preload = join(directory, 'synthetic-children.mjs');
    writeFileSync(preload, `
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { appendFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
childProcess.spawnSync = (_command, args, options) => {
  const value = name => { const entry = args.find(arg => arg.startsWith(name + '=')); return entry?.slice(name.length + 1); };
  const scene = value('--scene') || '47a';
  const ticks = Number(value('--steps') || args[args.indexOf('--ticks') + 1]);
  const rawPath = value('--work-counters') || args[args.indexOf('--work-counters') + 1];
  const kind = options.env.SPACEFACE_SIM_HOTPATH || 'work';
  const arm = rawPath.includes('-branch-') ? 'branch' : 'master';
  appendFileSync(process.env.SF_HOTPATH_SYNTHETIC_CALLS, JSON.stringify({scene, kind, arm}) + '\\n');
  const invalid = kind === 'allocation' && arm === 'branch';
  const raw = { ticksMeasured: ticks, totalRecords: 0, systems: [], coverage: { sourceHashes: {}, collectionProbesEnabled: kind === 'work' } };
  if (kind !== 'work') raw.hotpath = { systems: [], validAllocationWindow: !invalid, processCpuMsPerTick: {mean: 1},
    gcCrossedTickOrdinals: [], gcCrossedInvocations: [], negativeHeapInvocations: invalid ? [0] : [] };
  writeFileSync(rawPath, gzipSync(JSON.stringify(raw)));
  const result = scene === '47a' ? {sha256:'unchanged', metrics:{}, traceSummary:{}} : {hash:'unchanged', ticks};
  const output = value('--out');
  if (output) writeFileSync(output, JSON.stringify([result]));
  return {status:0, stdout:JSON.stringify(result), stderr:''};
};
syncBuiltinESMExports();
`);
    const log = join(directory, 'calls.jsonl');
    const output = join(directory, 'captures');
    const run = extras => spawnSync(process.execPath, ['--import', preload, 'scripts/profile-sim-hotpath.mjs',
      '--baseline-ref=HEAD', '--candidate-ref=HEAD', '--runs=10', '--pass=all', `--outdir=${output}`, ...extras],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, SF_HOTPATH_SYNTHETIC_CALLS: log } });
    const first = run(['--capture-order=pass', '--keep-invalid-allocation']);
    assert.equal(first.status, 0, first.stderr);
    const calls = readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(calls.length, 72);
    assert.deepEqual(calls.slice(0, 6).map(row => row.kind), new Array(6).fill('work'));
    assert.deepEqual(calls.slice(6, 12).map(row => row.kind), new Array(6).fill('allocation'));
    assert.ok(calls.slice(12).every(row => row.kind === 'cpu'));
    for (let i = 0; i < calls.length; i++) assert.equal(calls[i].arm, i % 2 ? 'branch' : 'master');
    const manifest = JSON.parse(readFileSync(join(output, 'manifest-all.json')));
    assert.equal(manifest.runs.filter(row => row.kind === 'allocation' && !row.profile.validAllocationWindow).length, 3);
    const resumed = run(['--capture-order=pass', '--keep-invalid-allocation', '--resume']);
    assert.equal(resumed.status, 0, resumed.stderr);
    assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 72, 'no invalid capture is retried');
    rmSync(output, { recursive: true, force: true });
    writeFileSync(log, '');
    const strict = run([]);
    assert.notEqual(strict.status, 0);
    assert.match(strict.stderr, /allocation invalid/);
    const strictCalls = readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse);
    assert.deepEqual(strictCalls.map(row => row.kind), ['work', 'work', 'allocation', 'allocation']);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
