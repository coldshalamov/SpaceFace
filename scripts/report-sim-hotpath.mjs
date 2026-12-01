#!/usr/bin/env node
// Produce the reviewable tables from retained, validated interleaved captures.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { arch, cpus, platform, release } from 'node:os';
import { distribution, auditGcWindows } from './lib/systemHotpathProfile.mjs';

const argv = Object.fromEntries(process.argv.slice(2).map(arg => {
  const match = arg.match(/^--([^=]+)(?:=(.*))?$/);
  return match ? [match[1], match[2] ?? true] : [arg, true];
}));
assert.ok(argv.manifest, '--manifest=<profile-sim-hotpath manifest> is required');
const input = resolve(argv.manifest);
const source = JSON.parse(readFileSync(input, 'utf8'));
const phase = argv.phase || 'before';
assert.ok(['before', 'after'].includes(phase));
const beforeBytes = argv.before ? readFileSync(resolve(argv.before)) : null;
const beforeReport = beforeBytes ? JSON.parse(beforeBytes) : null;
if (phase === 'after') {
  assert.ok(beforeReport, '--before=<H2 compact JSON> is required for the allocation target');
  assert.equal(beforeReport.phase, 'before');
  assert.equal(beforeReport.baseline, source.baseline, 'H2 and H7 must use the same pinned master');
}
const output = resolve(argv.out || `docs/SIM_HOTPATH_${phase.toUpperCase()}.md`);
const jsonOutput = output.replace(/\.md$/, '.json');
const report = { schema: 'spaceface.hotpathReport.v1', phase, baseline: source.baseline,
  candidate: source.candidate, adapterCommit: source.adapterCommit, node: source.node,
  environment: { platform: platform(), release: release(), arch: arch(),
    logicalCpuCount: cpus().length, cpuModel: cpus()[0]?.model || null },
  sourceManifestSha256: createHash('sha256').update(readFileSync(input)).digest('hex'),
  throughputUnit: 'mean process.cpuUsage user+system ms per complete authoritative tick, per run',
  ownerClockUnit: 'process.hrtime.bigint elapsed ms per registered owner invocation',
  quantiles: 'linear interpolation at (n-1)*q; median and IQR across ten independent run means',
  steadyWindow: 'measured ordinal ticks 600 through 3600 inclusive (3001 ticks)',
  scenarios: {}, measurements: [], captureReplacements: source.captureReplacements || [] };
if (beforeReport) report.allocationBaseline = { file: basename(argv.before),
  sha256: createHash('sha256').update(beforeBytes).digest('hex'), runtimeCommit: beforeReport.baseline };
const sourceInventories = new Map();

function readRaw(run) {
  const bytes = readFileSync(run.rawPath);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), run.rawSha256, `${run.identity} raw hash`);
  const raw = JSON.parse(gunzipSync(bytes));
  const expectedRef = run.arm === 'master' ? source.baseline
    : source.candidate === 'working-tree' ? null : source.candidate;
  assert.equal(raw.coverage.referenceCommit, expectedRef, `${run.identity} runtime reference`);
  assert.equal(raw.coverage.adapterCommit, run.arm === 'master' ? source.adapterCommit : null,
    `${run.identity} measurement seam reference`);
  assert.deepEqual(raw.coverage.adapterPaths,
    run.arm === 'master' ? ['src/core/authoritativeSimStep.js', 'src/core/sim.js'] : [],
    `${run.identity} measurement seam paths`);
  if (raw.hotpath?.mode === 'allocation') {
    const samples = raw.hotpath.samples;
    assert.deepEqual(auditGcWindows(samples.startMs, samples.endMs, raw.hotpath.gcEvents), []);
    assert.deepEqual(auditGcWindows(samples.invocations.startMs, samples.invocations.endMs, raw.hotpath.gcEvents), []);
    assert.ok(samples.rawHeapBytes.every(value => value >= 0));
    assert.ok(samples.invocations.rawHeapBytes.every(value => value >= 0));
    assert.equal(raw.hotpath.validAllocationWindow, true);
  }
  if (raw.hotpath) assert.equal(raw.coverage.collectionProbesEnabled, false);
  const inventory = Object.entries(raw.coverage.sourceHashes).sort(([a], [b]) => a.localeCompare(b));
  const inventoryHash = createHash('sha256').update(JSON.stringify(inventory)).digest('hex');
  const provenance = { referenceCommit: raw.coverage.referenceCommit,
    adapterCommit: raw.coverage.adapterCommit, adapterPaths: raw.coverage.adapterPaths };
  if (!sourceInventories.has(inventoryHash)) sourceInventories.set(inventoryHash,
    { sourceCount: inventory.length, hashes: Object.fromEntries(inventory), contexts: [] });
  const contexts = sourceInventories.get(inventoryHash).contexts;
  if (!contexts.some(value => JSON.stringify(value) === JSON.stringify(provenance))) contexts.push(provenance);
  report.measurements.push({ identity: run.identity, scene: run.scene, arm: run.arm,
    kind: run.kind, repetition: run.repetition, rawSha256: run.rawSha256,
    sourceManifestSha256: inventoryHash, sourceCount: inventory.length,
    ...provenance,
    measurementSourceHashes: raw.coverage.measurementSourceHashes || null,
    measurementAdapterSha256: raw.coverage.measurementAdapterSha256,
    collectionProbesEnabled: raw.coverage.collectionProbesEnabled,
    flags: raw.hotpath?.flags || [], command: run.command });
  return raw;
}

function armReport(scene, arm) {
  const runs = source.runs.filter(run => run.scene === scene && run.arm === arm);
  const workRun = runs.find(run => run.kind === 'work');
  const allocationRun = runs.find(run => run.kind === 'allocation');
  const cpuRuns = runs.filter(run => run.kind === 'cpu').sort((a, b) => a.repetition - b.repetition);
  assert.ok(workRun && allocationRun, `${scene}/${arm} needs work and allocation captures`);
  assert.equal(cpuRuns.length, 10, `${scene}/${arm} requires exactly ten CPU captures`);
  const work = readRaw(workRun);
  const allocation = readRaw(allocationRun).hotpath;
  const cpu = cpuRuns.map(run => ({ run, profile: readRaw(run).hotpath }));
  for (const run of runs) assert.deepEqual(run.deterministic, workRun.deterministic, `${run.identity} outcomes`);
  const ids = work.systems.map(row => row.id);
  const zeroSchedule = new Array(work.ticksMeasured).fill(0);
  const scheduleHash = values => createHash('sha256').update(JSON.stringify(values)).digest('hex');
  const systems = ids.map(id => {
    const visits = work.systems.find(row => row.id === id);
    const memory = allocation.systems.find(row => row.id === id);
    const elapsed = cpu.map(({ profile }) => profile.systems.find(row => row.id === id));
    for (const row of elapsed) assert.equal(row.invocations, visits.invocations, `${id} invocation equality`);
    assert.equal(memory.invocations, visits.invocations, `${id} allocation invocation equality`);
    const invocationScheduleSha256 = scheduleHash(work.ticks.map(tick => tick.systems[id]?.invocations || 0));
    for (const row of [...elapsed, memory]) assert.equal(scheduleHash(row.samples?.invocations || zeroSchedule),
      invocationScheduleSha256, `${id} per-tick invocation schedule`);
    const values = elapsed.map(row => row.elapsedMsPerTick);
    return { id, invocations: visits.invocations, invocationScheduleSha256,
      totalRecords: visits.totalRecords, recordsPerTick: visits.recordsPerTick,
      elapsedMsPerTick: distribution(values), elapsedRunMeans: values,
      rawHeapBytes: memory.rawHeapBytes, rawHeapBytesPerTick: memory.rawHeapBytes / allocation.ticksMeasured,
      adjustedOwnerHeapBytesPerTick: memory.adjustedOwnerHeapBytes / allocation.ticksMeasured,
      externalBytes: memory.externalBytes };
  });
  const cpuValues = cpu.map(({ profile }) => profile.processCpuMsPerTick.mean);
  const elapsedValues = cpu.map(({ profile }) => profile.elapsedMsPerTick.mean);
  const gcKinds = {};
  for (const gc of allocation.gcEvents) gcKinds[gc.kind] = (gcKinds[gc.kind] || 0) + 1;
  const adjustedOwnerTotal = systems.reduce((sum, row) => sum + row.adjustedOwnerHeapBytesPerTick, 0);
  return { seed: source.scenarios[scene].seed, ticks: source.scenarios[scene].ticks, registeredOwners: ids.length,
    sourceInventoryHashes: [...new Set(report.measurements.filter(row => row.scene === scene && row.arm === arm)
      .map(row => row.sourceManifestSha256))],
    deterministic: workRun.deterministic, populationSamples: workRun.populationSamples,
    totalRecords: work.totalRecords, systems,
    processCpuMsPerTick: distribution(cpuValues), elapsedMsPerTick: distribution(elapsedValues),
    cpuRuns: cpu.map(({ run, profile }) => ({ identity: run.identity, rawSha256: run.rawSha256,
      processCpuMsPerTick: profile.processCpuMsPerTick, elapsedMsPerTick: profile.elapsedMsPerTick })),
    naturalGcTickTails: {
      elapsedP99AcrossRuns: distribution(cpu.map(({ profile }) => profile.elapsedMsPerTick.p99)),
      processCpuP99AcrossRuns: distribution(cpu.map(({ profile }) => profile.processCpuMsPerTick.p99)),
      elapsedMax: Math.max(...cpu.map(({ profile }) => profile.elapsedMsPerTick.max)),
      processCpuMax: Math.max(...cpu.map(({ profile }) => profile.processCpuMsPerTick.max)),
    },
    allocation: { method: allocation.allocationMethod, externalMethod: allocation.externalMethod,
      valid: allocation.validAllocationWindow, flags: allocation.flags, calibration: allocation.calibration,
      rawHeapBytesPerTick: allocation.rawHeapBytesPerTick, steadyRawHeapBytesPerTick: allocation.steadyRawHeapBytesPerTick,
      adjustedOwnerHeapBytesPerTick: adjustedOwnerTotal,
      rawUnattributedHeapBytesPerTick: allocation.rawUnattributedHeapBytesPerTick,
      gcKinds, gcCrossedTickOrdinals: allocation.gcCrossedTickOrdinals,
      gcCrossedInvocations: allocation.gcCrossedInvocations,
      negativeHeapTickOrdinals: allocation.negativeHeapTickOrdinals,
      negativeHeapInvocations: allocation.negativeHeapInvocations,
      rawHeapBytesByTick: allocation.samples.rawHeapBytes,
      rawUnattributedHeapBytesByTick: allocation.samples.rawUnattributedHeapBytes,
      externalBytesByTick: allocation.samples.externalBytes,
    } };
}

for (const scene of Object.keys(source.scenarios)) {
  const interleaved = source.runs.filter(run => run.scene === scene && run.kind === 'cpu');
  assert.equal(interleaved.length, 20, `${scene} requires twenty interleaved CPU captures`);
  for (let i = 0; i < interleaved.length; i++) {
    assert.equal(interleaved[i].arm, i % 2 ? 'branch' : 'master', `${scene} CPU arm order at ${i}`);
    assert.equal(interleaved[i].repetition, Math.floor(i / 2) + 1, `${scene} CPU repetition order at ${i}`);
  }
  const master = armReport(scene, 'master');
  const branch = armReport(scene, 'branch');
  assert.deepEqual(master.deterministic, branch.deterministic, `${scene} master/branch outcome equality`);
  const schedule = arm => arm.systems.map(row => [row.id, row.invocations, row.invocationScheduleSha256])
    .sort(([a], [b]) => a.localeCompare(b));
  assert.deepEqual(schedule(master), schedule(branch), `${scene} unchanged owner IDs and invocation schedule`);
  assert.equal(master.sourceInventoryHashes.length, 1, `${scene} one master source inventory`);
  assert.equal(branch.sourceInventoryHashes.length, 1, `${scene} one branch source inventory`);
  if (phase === 'before') {
    assert.deepEqual(master.systems.map(row => [row.id, row.invocations, row.totalRecords]),
      branch.systems.map(row => [row.id, row.invocations, row.totalRecords]), `${scene} before work equality`);
    assert.deepEqual(master.sourceInventoryHashes, branch.sourceInventoryHashes, `${scene} before source-byte equality`);
  }
  const cpuReduction = 100 * (1 - branch.processCpuMsPerTick.median / master.processCpuMsPerTick.median);
  const heapBefore = scene === 'swarm20' ? master.allocation.steadyRawHeapBytesPerTick.mean : master.allocation.rawHeapBytesPerTick.mean;
  const heapAfter = scene === 'swarm20' ? branch.allocation.steadyRawHeapBytesPerTick.mean : branch.allocation.rawHeapBytesPerTick.mean;
  const targetBefore = beforeReport?.scenarios[scene].master.allocation;
  if (targetBefore) {
    assert.deepEqual(targetBefore.flags, branch.allocation.flags, `${scene} H2/after allocation flags`);
    assert.equal(targetBefore.method, branch.allocation.method, `${scene} H2/after allocation method`);
  }
  const targetHeap = targetBefore
    ? (scene === 'swarm20' ? targetBefore.steadyRawHeapBytesPerTick.mean : targetBefore.rawHeapBytesPerTick.mean) : heapBefore;
  report.scenarios[scene] = { master, branch, cpuReductionPercent: cpuReduction,
    allocationTargetBaselineBytesPerTick: targetHeap,
    rawHeapReductionPercent: 100 * (1 - heapAfter / targetHeap),
    freshControlRawHeapReductionPercent: 100 * (1 - heapAfter / heapBefore) };
}
report.sourceInventories = Object.fromEntries(sourceInventories);
const cpuHarness = report.measurements.find(row => row.kind === 'cpu').measurementSourceHashes;
assert.ok(cpuHarness, 'CPU captures must record the measurement harness source hashes');
for (const row of report.measurements.filter(row => row.kind === 'cpu')) {
  assert.deepEqual(row.measurementSourceHashes, cpuHarness, `${row.identity} shared measurement harness`);
}
const allocations = report.measurements.filter(row => row.kind === 'allocation');
const allocationHarness = allocations[0].measurementSourceHashes;
assert.ok(allocationHarness, 'Allocation captures must record the measurement harness source hashes');
for (const row of allocations) {
  assert.deepEqual(row.measurementSourceHashes, allocationHarness, `${row.identity} shared allocation harness`);
  assert.deepEqual(row.flags, allocations[0].flags, `${row.identity} shared allocation flags`);
}
for (const row of report.measurements) assert.equal(row.measurementAdapterSha256,
  report.measurements[0].measurementAdapterSha256, `${row.identity} shared H1 counter adapter`);
if (argv.rejected) {
  const rejectedPath = resolve(argv.rejected);
  const rejected = JSON.parse(readFileSync(rejectedPath, 'utf8'));
  report.rejectedAllocationCaptures = [];
  for (const run of rejected.runs.filter(row => row.kind === 'allocation' && !row.profile.validAllocationWindow)) {
    // The failed capture is archived separately before its original name is retried.
    const bytes = readFileSync(resolve(dirname(rejectedPath), basename(run.rawPath)));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), run.rawSha256);
    const profile = JSON.parse(gunzipSync(bytes)).hotpath;
    report.rejectedAllocationCaptures.push({ identity: run.identity, rawSha256: run.rawSha256,
      method: profile.allocationMethod, flags: profile.flags,
      gcCrossedTickOrdinals: auditGcWindows(profile.samples.startMs, profile.samples.endMs, profile.gcEvents).map(i => i + 1),
      gcCrossedInvocationCount: auditGcWindows(profile.samples.invocations.startMs, profile.samples.invocations.endMs, profile.gcEvents).length,
      negativeHeapTickOrdinals: profile.negativeHeapTickOrdinals,
      negativeHeapInvocationCount: profile.negativeHeapInvocations.length });
  }
}

const fmt = (value, digits = 3) => Number(value).toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
const medIqr = row => `${fmt(row.median)} / ${fmt(row.iqr)}`;
const labels = { swarm20: 'Swarm round 20', adventure: 'Busy Adventure, Helios', '47a': '47a input replay' };
const lines = [`# Simulation hotpath — ${phase === 'before' ? 'before changes' : 'after changes'}`, '',
  `Runtime baseline: \`${source.baseline}\`. Candidate: \`${source.candidate}\`. Node: \`${source.node}\`.`, '',
  `Environment: ${report.environment.platform} ${report.environment.release}, ${report.environment.arch}; ${report.environment.logicalCpuCount} logical CPUs, ${report.environment.cpuModel}. CPUs are shared and noisy.`, '',
  '## Method and boundaries', '',
  '- Three fixed workloads: Swarm round 20, seed 73311, 3,600 measured ticks; busy Helios Adventure, seed 4242, 720 ticks; 47a seed 47 with test/47a.inputs.json, 7,200 ticks.',
  '- The fight harness uses its existing swarmStartAtRound/requestCrucibleRun path with --scene=swarm20 and --warm=0. Ordinary asynchronous physics/startup preparation precedes the measured window. The separate default benchmark remains round 6 with 900 warm ticks.',
  '- Each scenario alternates master then branch ten times in one serial session. Throughput is the median and IQR of ten run means: summed process.cpuUsage user+system time divided by measured ticks. Per-owner tables use process.hrtime.bigint elapsed intervals; these are elapsed cost attribution, not per-thread CPU counters.',
  '- CPU passes use natural GC. All per-tick p99/max values below come from those CPU passes. Collection-loop probes are disabled in CPU and allocation passes. Deterministic visits come from a separate identical-state pass and are joined by owner ID.',
  '- Visits retain the audited declared-collection scope in SIM_WORK_COUNTERS.md. They are deterministic work counters, not a count of every body traversal or all native work; excluded modules and unsupported collection forms remain outside that scope.',
  '- Allocation passes use signed v8.getHeapStatistics().used_heap_size deltas. Full GC runs before capture and every 64 tick boundaries; minor GC runs at the other boundaries. GC remains outside measured brackets. Flags: --expose-gc --single-threaded --no-allocation-buffer-parking --max-semi-space-size=256 --no-incremental-marking --no-concurrent-marking --no-concurrent-sweeping.',
  '- These are collection-free JavaScript heap-growth estimates, not exact object-allocation counts. Whole-tick raw growth includes fixed measurement getter/clock/dispatch overhead. It is the conservative allocation target denominator. Owner tables separately show raw and empty-bracket-adjusted estimates; residual allocation outside owner brackets is retained. External-memory deltas are net retention, not native/Wasm allocation totals.',
  '- Small-owner bracket-adjusted estimates can be negative because the empty bracket does not perfectly reproduce optimized getter/clock overhead. Those signed estimates are retained as calibration noise, not interpreted as negative allocations. The target always uses raw whole-tick growth.',
  '- Every signed sample is retained; negative deltas and any overlapping GC invalidate allocation evidence. GC entries are drained asynchronously before capture. Typed sample buffers are allocated before measurement. Steady state means measured ordinal ticks 600–3,600 inclusive (3,001 ticks).',
  `- Master runtime source is read from git in memory. Only the existing H1 measurement seams in authoritativeSimStep.js and sim.js come from \`${source.adapterCommit}\`; the same opt-in counter module and measurement harness serve both arms. No extra checkout is created. Source hashes, flags and raw-report hashes are in ${jsonOutput.split('/').at(-1)}.`, '',
  phase === 'before' ? 'The two arms have identical gameplay source. Their timing difference is calibration noise, not a speed improvement. No performance target is claimed at H2.'
    : 'Performance comparisons below use the fresh interleaved master/branch session in this report. The earlier H2 timing session is not reused as the timing control.', ''];

if (report.rejectedAllocationCaptures?.length) {
  lines.push('### Allocation method validation', '',
    'The first full-length allocation attempt forced only minor collections at tick boundaries. It was rejected because automatic major collections crossed measured brackets. The retained invalid capture is excluded from every table. Full collections every 64 boundaries then produced valid captures in both arms. A focused test also forces collection inside an owner while allocating enough retained objects to leave a positive net heap delta; the overlap audit still rejects it.', '',
    '| Rejected capture | GC-crossed measured tick ordinals | GC-crossed owner calls | Negative tick/call deltas |',
    '|---|---|---:|---:|');
  for (const row of report.rejectedAllocationCaptures) lines.push(`| ${row.identity} | ${row.gcCrossedTickOrdinals.join(', ')} | ${row.gcCrossedInvocationCount} | ${row.negativeHeapTickOrdinals.length}/${row.negativeHeapInvocationCount} |`);
  lines.push('', 'The compact JSON records the rejected capture hash and flags so the rejection can be audited independently.', '');
}
if (report.captureReplacements.length) {
  lines.push('The first otherwise-valid Swarm master allocation capture preceded measurement-harness hash metadata. It was preserved and repeated after the CPU session with complete provenance, unchanged measurement logic and identical flags. Both raw hashes and steady byte means remain in the compact JSON. The repeated capture supplies the allocation table; no CPU sample was replaced.', '');
}

if (phase === 'before') {
  const swarmBefore = report.scenarios.swarm20.master;
  const heapLeaders = swarmBefore.systems.slice().sort((a, b) => b.rawHeapBytesPerTick - a.rawHeapBytesPerTick).slice(0, 3);
  const clockLeaders = swarmBefore.systems.slice().sort((a, b) => b.elapsedMsPerTick.median - a.elapsedMsPerTick.median).slice(0, 3);
  const heapShare = 100 * heapLeaders.reduce((sum, row) => sum + row.rawHeapBytesPerTick, 0) / swarmBefore.allocation.rawHeapBytesPerTick.mean;
  lines.push('## What the baseline identifies', '',
    `Swarm’s largest measured allocation owners are ${heapLeaders.map(row => row.id).join(', ')}. Together they account for ${fmt(heapShare, 1)}% of raw whole-window heap growth. The largest elapsed-cost owners are ${clockLeaders.map(row => row.id).join(', ')}. These measurements determine the optimization candidates; an owner’s figures include synchronous work it calls.`, '');
}

for (const [scene, data] of Object.entries(report.scenarios)) {
  const arm = phase === 'before' ? data.master : data.branch;
  lines.push(`## ${labels[scene]}`, '',
    `Seed ${arm.seed}; ${arm.ticks.toLocaleString('en-US')} measured ticks; ${arm.registeredOwners} registered owners; fingerprint \`${arm.deterministic.hash || arm.deterministic.sha256}\`.`, '');
  if (arm.populationSamples) {
    const phases = [...new Set(arm.populationSamples.map(row => row.phase || 'no active run'))];
    lines.push(`All ${arm.populationSamples.length} sampled player states are ${arm.populationSamples.every(row => row.playerAlive) ? 'alive' : 'not uniformly alive'}; phases: ${phases.join(', ')}. Sampled ships range ${Math.min(...arm.populationSamples.map(row => row.ships))}–${Math.max(...arm.populationSamples.map(row => row.ships))}; sampled entities range ${Math.min(...arm.populationSamples.map(row => row.entities))}–${Math.max(...arm.populationSamples.map(row => row.entities))}. Population is sampled every 30 ticks. The scripted pilot retains the existing hull/shield refill used by this benchmark.`, '');
  }
  lines.push(`### Top ${Math.min(15, arm.registeredOwners)} by elapsed owner cost`, '',
    '| System | Invocations | Visits/tick | Median ms/tick | IQR ms/tick |',
    '|---|---:|---:|---:|---:|');
  for (const row of arm.systems.slice().sort((a, b) => b.elapsedMsPerTick.median - a.elapsedMsPerTick.median || a.id.localeCompare(b.id)).slice(0, 15)) {
    lines.push(`| ${row.id} | ${row.invocations} | ${fmt(row.recordsPerTick)} | ${fmt(row.elapsedMsPerTick.median, 6)} | ${fmt(row.elapsedMsPerTick.iqr, 6)} |`);
  }
  lines.push('', `### Top ${Math.min(15, arm.registeredOwners)} by observed owner heap growth`, '',
    '| System | Invocations | Raw bytes/tick | Bracket-adjusted bytes/tick |', '|---|---:|---:|---:|');
  for (const row of arm.systems.slice().sort((a, b) => b.rawHeapBytesPerTick - a.rawHeapBytesPerTick || a.id.localeCompare(b.id)).slice(0, 15)) {
    lines.push(`| ${row.id} | ${row.invocations} | ${fmt(row.rawHeapBytesPerTick, 1)} | ${fmt(row.adjustedOwnerHeapBytesPerTick, 1)} |`);
  }
  lines.push('', `Allocation valid: **${arm.allocation.valid}**. GC-overlap ticks/invocations: ${arm.allocation.gcCrossedTickOrdinals.length}/${arm.allocation.gcCrossedInvocations.length}; negative ticks/invocations: ${arm.allocation.negativeHeapTickOrdinals.length}/${arm.allocation.negativeHeapInvocations.length}. Empty-bracket median/IQR: ${fmt(arm.allocation.calibration.median, 0)}/${fmt(arm.allocation.calibration.iqr, 0)} bytes.`, '');
}

lines.push('## Interleaved CPU medians and IQR', '', 'Values are **median / IQR**, milliseconds per tick, across ten run means per arm.', '',
  '| Scenario | Master process CPU | Branch process CPU | Process CPU reduction | Master elapsed | Branch elapsed |',
  '|---|---:|---:|---:|---:|---:|');
for (const [scene, data] of Object.entries(report.scenarios)) lines.push(`| ${labels[scene]} | ${medIqr(data.master.processCpuMsPerTick)} | ${medIqr(data.branch.processCpuMsPerTick)} | ${fmt(data.cpuReductionPercent, 2)}% | ${medIqr(data.master.elapsedMsPerTick)} | ${medIqr(data.branch.elapsedMsPerTick)} |`);
lines.push('', '## Allocation per tick', '',
  '| Scenario/window | Master raw bytes | Branch raw bytes | Reduction | Master adjusted owner sum | Branch adjusted owner sum | Master raw unattributed | Branch raw unattributed |',
  '|---|---:|---:|---:|---:|---:|---:|---:|');
for (const [scene, data] of Object.entries(report.scenarios)) {
  const a = data.master.allocation; const b = data.branch.allocation;
  const aHeap = scene === 'swarm20' ? a.steadyRawHeapBytesPerTick.mean : a.rawHeapBytesPerTick.mean;
  const bHeap = scene === 'swarm20' ? b.steadyRawHeapBytesPerTick.mean : b.rawHeapBytesPerTick.mean;
  lines.push(`| ${labels[scene]} / ${scene === 'swarm20' ? '600–3600' : 'all ticks'} | ${fmt(aHeap, 1)} | ${fmt(bHeap, 1)} | ${fmt(data.freshControlRawHeapReductionPercent, 2)}% | ${fmt(a.adjustedOwnerHeapBytesPerTick, 1)} | ${fmt(b.adjustedOwnerHeapBytesPerTick, 1)} | ${fmt(a.rawUnattributedHeapBytesPerTick.mean, 1)} | ${fmt(b.rawUnattributedHeapBytesPerTick.mean, 1)} |`);
}
lines.push('', 'Owner sums/residue are whole-window means; the Swarm target raw column uses the stated steady window. The compact JSON retains every whole-tick raw and residue sample so the steady subset is reproducible.', '');
if (beforeReport) {
  lines.push('### Allocation target against the pinned H2 capture', '',
    `The 80% target uses the original H2 allocation denominator in ${report.allocationBaseline.file} (SHA-256 \`${report.allocationBaseline.sha256}\`). The fresh-control comparison above is reported separately.`, '',
    '| Scenario/window | H2 raw bytes/tick | After raw bytes/tick | H2-to-after reduction |', '|---|---:|---:|---:|');
  for (const [scene, data] of Object.entries(report.scenarios)) {
    const allocation = data.branch.allocation;
    const afterHeap = scene === 'swarm20' ? allocation.steadyRawHeapBytesPerTick.mean : allocation.rawHeapBytesPerTick.mean;
    lines.push(`| ${labels[scene]} / ${scene === 'swarm20' ? '600–3600' : 'all ticks'} | ${fmt(data.allocationTargetBaselineBytesPerTick, 1)} | ${fmt(afterHeap, 1)} | ${fmt(data.rawHeapReductionPercent, 2)}% |`);
  }
  lines.push('');
}
lines.push(
  '## Swarm single-tick tails', '',
  '| Clock | Master p99 median / IQR | Branch p99 median / IQR | Master maximum | Branch maximum |', '|---|---:|---:|---:|---:|');
const swarm = report.scenarios.swarm20;
for (const [label, p99, max] of [['Process CPU', 'processCpuP99AcrossRuns', 'processCpuMax'], ['Elapsed', 'elapsedP99AcrossRuns', 'elapsedMax']]) {
  lines.push(`| ${label} (ms) | ${medIqr(swarm.master.naturalGcTickTails[p99])} | ${medIqr(swarm.branch.naturalGcTickTails[p99])} | ${fmt(swarm.master.naturalGcTickTails[max])} | ${fmt(swarm.branch.naturalGcTickTails[max])} |`);
}
lines.push('', 'p99 is calculated within each natural-GC run and summarized across runs. Maximum is the largest observed single tick across all ten runs in that arm. Individual run summaries remain in the JSON.', '');
if (phase === 'after') lines.push('## Targets', '',
  `- Swarm process CPU reduction ≥35%: **${swarm.cpuReductionPercent >= 35 ? 'PASS' : 'NOT MET'}** (${fmt(swarm.cpuReductionPercent, 2)}%).`,
  `- Swarm steady observed heap reduction ≥80%: **${swarm.rawHeapReductionPercent >= 80 ? 'PASS' : 'NOT MET'}** (${fmt(swarm.rawHeapReductionPercent, 2)}%).`,
  `- Natural-GC Swarm process-CPU p99 lower: **${swarm.branch.naturalGcTickTails.processCpuP99AcrossRuns.median < swarm.master.naturalGcTickTails.processCpuP99AcrossRuns.median ? 'PASS' : 'NOT MET'}**.`,
  '- State fingerprints and captured benchmark outcome counters: identical in all matched arms. Work-visit counts may fall because an optimization removes scans; these are reported separately.', '');
lines.push('## Limits', '',
  '- No GPU was available. Actual frame delivery and input responsiveness on the owner’s laptop remain unverified.',
  '- The 47a runner has 14 registered owners and uses the curated legacy profile. It is a replay equivalence route, not the full production scene.',
  '- Node heap statistics do not count all native/Wasm allocations. The allocation target is evaluated only against the stated collection-free JavaScript heap-growth method.',
  '- Per-owner elapsed time includes synchronous handlers called by that owner. Whole-tick process CPU also includes uncategorized step work; it remains the primary throughput comparison.', '',
  '## Reproduction', '', 'Run the profile parent under the existing game lock; use a fresh output directory for each after session.', '',
  '```sh', `node scripts/fleet/game-lock.mjs run -- node scripts/profile-sim-hotpath.mjs --baseline-ref=${source.baseline} --candidate-ref=${source.candidate} --runs=10 --pass=all --outdir=<output-dir>`,
  `node scripts/report-sim-hotpath.mjs --manifest=<output-dir>/manifest-all.json --phase=${phase}${phase === 'after' ? ' --before=docs/SIM_HOTPATH_BEFORE.json' : ''} --out=${output.split('/docs/').length > 1 ? 'docs/' + output.split('/docs/').at(-1) : output}`, '```', '');
writeFileSync(jsonOutput, JSON.stringify(report, null, 2) + '\n');
writeFileSync(output, lines.join('\n'));
console.log(JSON.stringify({ markdown: output, data: jsonOutput,
  cpuReduction: report.scenarios.swarm20.cpuReductionPercent, heapReduction: report.scenarios.swarm20.rawHeapReductionPercent }));
