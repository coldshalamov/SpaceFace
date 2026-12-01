#!/usr/bin/env node
// Select H5 owners from a fresh, complete interleaved CPU session after H3/H4.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { distribution } from './lib/systemHotpathProfile.mjs';

const argv = Object.fromEntries(process.argv.slice(2).map(arg => {
  const match = arg.match(/^--([^=]+)(?:=(.*))?$/);
  return match ? [match[1], match[2] ?? true] : [arg, true];
}));
assert.ok(argv.manifest, '--manifest=<CPU profile manifest> is required');
const bytes = readFileSync(resolve(argv.manifest));
const manifest = JSON.parse(bytes);
assert.equal(manifest.pass, 'cpu');
const output = resolve(argv.out || 'docs/SIM_HOTPATH_H5_RANKING.md');
const dataOutput = output.replace(/\.md$/, '.json');
const report = { schema: 'spaceface.hotpathRanking.v1', baseline: manifest.baseline,
  candidate: manifest.candidate, node: manifest.node,
  manifestSha256: createHash('sha256').update(bytes).digest('hex'),
  throughputUnit: 'median and IQR of ten process CPU run means in ms per complete tick',
  ownerUnit: 'median and IQR of ten process.hrtime.bigint elapsed owner run means in ms per tick',
  scenarios: {}, measurements: [] };
let harness = null;
let counterAdapter = null;
const cpuRuns = manifest.runs.filter(row => row.kind === 'cpu');
for (const scene of new Set(cpuRuns.map(row => row.scene))) {
  const runs = cpuRuns.filter(row => row.scene === scene);
  assert.equal(runs.length, 20, `${scene} requires ten runs per arm`);
  const arms = { master: [], branch: [] };
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i];
    assert.equal(run.arm, i % 2 ? 'branch' : 'master');
    assert.equal(run.repetition, Math.floor(i / 2) + 1);
    assert.deepEqual(run.deterministic, runs[0].deterministic, `${run.identity} outcomes`);
    const rawBytes = readFileSync(run.rawPath);
    assert.equal(createHash('sha256').update(rawBytes).digest('hex'), run.rawSha256);
    const raw = JSON.parse(gunzipSync(rawBytes));
    assert.equal(raw.coverage.referenceCommit, run.arm === 'master' ? manifest.baseline
      : manifest.candidate === 'working-tree' ? null : manifest.candidate, `${run.identity} runtime reference`);
    assert.equal(raw.coverage.adapterCommit, run.arm === 'master' ? manifest.adapterCommit : null);
    assert.deepEqual(raw.coverage.adapterPaths,
      run.arm === 'master' ? ['src/core/authoritativeSimStep.js', 'src/core/sim.js'] : []);
    assert.equal(raw.hotpath.mode, 'cpu');
    assert.equal(raw.coverage.collectionProbesEnabled, false);
    assert.ok(raw.coverage.measurementSourceHashes);
    harness ||= raw.coverage.measurementSourceHashes;
    assert.deepEqual(raw.coverage.measurementSourceHashes, harness, `${run.identity} shared harness`);
    counterAdapter ||= raw.coverage.measurementAdapterSha256;
    assert.equal(raw.coverage.measurementAdapterSha256, counterAdapter, `${run.identity} shared H1 adapter`);
    assert.equal(raw.ticksMeasured, manifest.scenarios[scene].ticks);
    const sourceInventoryHash = createHash('sha256').update(JSON.stringify(Object.entries(raw.coverage.sourceHashes)
      .sort(([a], [b]) => a.localeCompare(b)))).digest('hex');
    const zeroSchedule = new Array(raw.ticksMeasured).fill(0);
    arms[run.arm].push({ identity: run.identity,
      sourceInventoryHash,
      cpu: raw.hotpath.processCpuMsPerTick, elapsed: raw.hotpath.elapsedMsPerTick,
      systems: raw.hotpath.systems.map(row => ({ id: row.id, invocations: row.invocations,
        invocationScheduleSha256: createHash('sha256').update(JSON.stringify(row.samples?.invocations || zeroSchedule)).digest('hex'),
        elapsedMsPerTick: row.elapsedMsPerTick })) });
    report.measurements.push({ identity: run.identity, rawSha256: run.rawSha256,
      runtimeCommit: raw.coverage.referenceCommit, adapterCommit: raw.coverage.adapterCommit,
      sourceManifestSha256: sourceInventoryHash,
      measurementSourceHashes: raw.coverage.measurementSourceHashes,
      flags: raw.hotpath.flags, command: run.command });
  }
  const rows = {};
  for (const arm of ['master', 'branch']) {
    const samples = arms[arm];
    assert.equal(new Set(samples.map(row => row.sourceInventoryHash)).size, 1, `${scene}/${arm} one source inventory`);
    const systems = samples[0].systems.map(owner => {
      const ownerRows = samples.map(sample => sample.systems.find(row => row.id === owner.id));
      assert.ok(ownerRows.every(row => row && row.invocations === owner.invocations
        && row.invocationScheduleSha256 === owner.invocationScheduleSha256));
      const runMeans = ownerRows.map(row => row.elapsedMsPerTick);
      return { id: owner.id, invocations: owner.invocations,
        invocationScheduleSha256: owner.invocationScheduleSha256,
        elapsedMsPerTick: distribution(runMeans), runMeans };
    }).sort((a, b) => b.elapsedMsPerTick.median - a.elapsedMsPerTick.median || a.id.localeCompare(b.id));
    rows[arm] = { processCpuMsPerTick: distribution(samples.map(row => row.cpu.mean)),
      elapsedMsPerTick: distribution(samples.map(row => row.elapsed.mean)), systems,
      runs: samples.map(({ systems, ...row }) => row) };
  }
  const schedule = arm => rows[arm].systems.map(row => [row.id, row.invocations, row.invocationScheduleSha256])
    .sort(([a], [b]) => a.localeCompare(b));
  assert.deepEqual(schedule('master'), schedule('branch'), `${scene} unchanged owner IDs and invocation schedule`);
  const pairedCpuRuns = arms.master.map((master, index) => {
    const branch = arms.branch[index];
    const differenceMsPerTick = branch.cpu.mean - master.cpu.mean;
    return { repetition: index + 1, master: master.identity, branch: branch.identity,
      masterMsPerTick: master.cpu.mean, branchMsPerTick: branch.cpu.mean,
      differenceMsPerTick, differencePercent: 100 * differenceMsPerTick / master.cpu.mean };
  });
  const pairedProcessCpu = {
    direction: 'branch minus master; positive values mean more CPU',
    differenceMsPerTick: distribution(pairedCpuRuns.map(row => row.differenceMsPerTick)),
    differencePercent: distribution(pairedCpuRuns.map(row => row.differencePercent)),
    branchSlowerPairs: pairedCpuRuns.filter(row => row.differenceMsPerTick > 0).length,
    runs: pairedCpuRuns,
  };
  report.scenarios[scene] = { ticks: manifest.scenarios[scene].ticks,
    deterministic: runs[0].deterministic, ...rows, pairedProcessCpu,
    selectedOwners: rows.branch.systems.slice(0, 3).map(row => row.id) };
}
const format = value => Number(value).toFixed(6);
const lines = ['# H5 owner selection after H3/H4', '',
  `Master runtime: \`${manifest.baseline}\`. Candidate runtime: \`${manifest.candidate}\`. Node: \`${manifest.node}\`.`, '',
  'Each workload uses ten alternating master/branch CPU runs in one serial session. Owner ranking uses the median of ten elapsed owner-cost means. Whole-step throughput uses process CPU means. Collection probes and forced-GC allocation passes are absent. No standalone timing sample is used to choose an owner.', ''];
for (const [scene, value] of Object.entries(report.scenarios)) {
  lines.push(`## ${scene}`, '',
    `Measured ticks per run: ${value.ticks}. Selected owners: **${value.selectedOwners.join(', ')}**. Fingerprint: \`${value.deterministic.hash || value.deterministic.sha256}\`.`, '',
    '| Arm | Median process CPU ms/tick | IQR process CPU ms/tick |', '|---|---:|---:|');
  for (const arm of ['master', 'branch']) lines.push(`| ${arm} | ${format(value[arm].processCpuMsPerTick.median)} | ${format(value[arm].processCpuMsPerTick.iqr)} |`);
  const paired = value.pairedProcessCpu;
  lines.push('', `Paired branch-minus-master process CPU difference: median ${format(paired.differenceMsPerTick.median)} ms/tick, IQR ${format(paired.differenceMsPerTick.iqr)} ms/tick; median relative difference ${format(paired.differencePercent.median)}%, IQR ${format(paired.differencePercent.iqr)}%. The branch uses more CPU in ${paired.branchSlowerPairs} of ten adjacent pairs. These paired differences are a diagnostic alongside the arm medians, not a separate acceptance metric.`, '',
    '| Pair | Master CPU ms/tick | Branch CPU ms/tick | Branch minus master ms/tick | Difference % |',
    '|---|---:|---:|---:|---:|');
  for (const row of paired.runs) lines.push(`| ${row.repetition} | ${format(row.masterMsPerTick)} | ${format(row.branchMsPerTick)} | ${format(row.differenceMsPerTick)} | ${format(row.differencePercent)} |`);
  lines.push('', '### Candidate owner ranking', '',
    '| System | Invocations | Median elapsed ms/tick | IQR elapsed ms/tick |', '|---|---:|---:|---:|');
  for (const row of value.branch.systems.slice(0, 15)) lines.push(`| ${row.id} | ${row.invocations} | ${format(row.elapsedMsPerTick.median)} | ${format(row.elapsedMsPerTick.iqr)} |`);
  lines.push('');
}
lines.push('## Reproduction', '', '```sh',
  `node scripts/fleet/game-lock.mjs run -- node scripts/profile-sim-hotpath.mjs --baseline-ref=${manifest.baseline} --candidate-ref=${manifest.candidate} --scenarios=swarm20 --pass=cpu --runs=10 --outdir=<output-dir>`,
  'node scripts/report-sim-hotpath-rank.mjs --manifest=<output-dir>/manifest-cpu.json --out=docs/SIM_HOTPATH_H5_RANKING.md',
  '```', '');
writeFileSync(dataOutput, JSON.stringify(report, null, 2) + '\n');
writeFileSync(output, lines.join('\n'));
console.log(JSON.stringify({ markdown: output, data: dataOutput,
  selectedOwners: Object.fromEntries(Object.entries(report.scenarios).map(([scene, value]) => [scene, value.selectedOwners])) }));
