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
const includeInvalidHeapDiagnostics = argv['include-invalid-heap-diagnostics'] === true;
assert.ok(!includeInvalidHeapDiagnostics || phase === 'after', 'Invalid heap diagnostics are only available in an after report');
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
  captureOrder: source.captureOrder || 'scenario', retainedInvalidAllocation: !!source.keepInvalidAllocation,
  environment: { platform: platform(), release: release(), arch: arch(),
    logicalCpuCount: cpus().length, cpuModel: cpus()[0]?.model || null },
  sourceManifestSha256: createHash('sha256').update(readFileSync(input)).digest('hex'),
  throughputUnit: 'mean process.cpuUsage user+system ms per complete authoritative tick, per run',
  ownerClockUnit: 'process.hrtime.bigint elapsed ms per registered owner invocation',
  quantiles: 'linear interpolation at (n-1)*q; median and IQR across ten independent run means',
  steadyWindow: 'measured ordinal ticks 600 through 3600 inclusive (3001 ticks)',
  includeInvalidHeapDiagnostics,
  heapMetricInterpretation: 'signed V8 used_heap_size net-occupancy deltas; operational GC/sign audit does not prove gross bytes allocated or exclude delayed accounting',
  workCounterInterpretation: 'syntax-selected collection probes; changed callback or loop syntax can change coverage without removing logical body visits',
  scenarios: {}, measurements: [], captureReplacements: source.captureReplacements || [] };
if (beforeReport) report.allocationBaseline = { file: basename(argv.before),
  sha256: createHash('sha256').update(beforeBytes).digest('hex'), runtimeCommit: beforeReport.baseline };
const heapInterpretationSources = [
  { claim: 'used_heap_size reports current occupied heap',
    url: 'https://nodejs.org/download/release/v24.22.3/docs/api/v8.html#v8getheapstatistics' },
  { claim: 'GetHeapStatistics frees main-thread linear allocation areas and reads SizeOfObjects',
    url: 'https://github.com/nodejs/node/blob/v24.22.3/deps/v8/src/api/api.cc#L10331-L10348' },
  { claim: 'allocation can perform lazy sweeping outside a GC call and then refill a free list',
    url: 'https://github.com/nodejs/node/blob/v24.22.3/deps/v8/src/heap/main-allocator.cc#L778-L807' },
  { claim: 'post-sweep accounting refinement can decrease allocated bytes',
    url: 'https://github.com/nodejs/node/blob/v24.22.3/deps/v8/src/heap/paged-spaces.cc#L198-L216' },
  { claim: 'Node records GC intervals through GC prologue/epilogue callbacks',
    url: 'https://github.com/nodejs/node/blob/v24.22.3/src/node_perf.cc#L151-L226' },
];
report.heapInterpretationSourceAudit = { nodeVersion: 'v24.22.3', sources: heapInterpretationSources,
  inference: 'No recorded GC overlap does not prove that used-heap accounting stayed free of prior reclamation; this is a mechanism caveat, not attribution for any observed negative sample' };
if (phase === 'after') report.heapInterpretationErratum = {
  h2NumbersAndHashPreserved: true,
  correction: 'H2 collection-free heap-growth language was too strong. Retain the numbers as signed used-heap occupancy estimates under the unchanged operational GC/sign audit.',
  priorH3NegativeOwnerDelta: { bytes: -1368, owner: 'impulseCharges', ordinal: 2062,
    stateTick: 2155, invocationIndex: 114472, recordedGcOverlaps: 0,
    status: 'rejected; cause not established' },
};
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
    const gcTicks = auditGcWindows(samples.startMs, samples.endMs, raw.hotpath.gcEvents).map(index => index + 1);
    const gcCalls = auditGcWindows(samples.invocations.startMs, samples.invocations.endMs, raw.hotpath.gcEvents);
    const negativeTicks = samples.rawHeapBytes.flatMap((value, index) => value < 0 ? [index + 1] : []);
    const negativeCalls = samples.invocations.rawHeapBytes.flatMap((value, index) => value < 0 ? [index] : []);
    assert.deepEqual(raw.hotpath.gcCrossedTickOrdinals, gcTicks, `${run.identity} GC tick audit`);
    assert.deepEqual(raw.hotpath.gcCrossedInvocations, gcCalls, `${run.identity} GC owner audit`);
    assert.deepEqual(raw.hotpath.negativeHeapTickOrdinals, negativeTicks, `${run.identity} signed tick audit`);
    assert.deepEqual(raw.hotpath.negativeHeapInvocations, negativeCalls, `${run.identity} signed owner audit`);
    const valid = !gcTicks.length && !gcCalls.length && !negativeTicks.length && !negativeCalls.length;
    assert.equal(raw.hotpath.validAllocationWindow, valid, `${run.identity} captured validity agrees with raw audit`);
    assert.ok(valid || includeInvalidHeapDiagnostics,
      `${run.identity} allocation invalid; --include-invalid-heap-diagnostics retains signed diagnostic tables without validating the allocation target`);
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
  const calls = allocation.samples.invocations;
  const gcCalls = new Set(allocation.gcCrossedInvocations);
  const invalidCalls = [...new Set([...allocation.negativeHeapInvocations, ...allocation.gcCrossedInvocations])].sort((a, b) => a - b);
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
      invalidOwnerWindows: invalidCalls.map(index => ({ invocationIndex: index,
        owner: calls.ownerIds[calls.owner[index]], ordinal: calls.tick[index] + 1,
        stateTick: allocation.samples.tick[calls.tick[index]], rawHeapBytes: calls.rawHeapBytes[index],
        startMs: calls.startMs[index], endMs: calls.endMs[index], gcOverlap: gcCalls.has(index) })),
      gcEvents: allocation.gcEvents,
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
  const heapAuditValid = master.allocation.valid && branch.allocation.valid && (!targetBefore || targetBefore.valid);
  const targetReduction = targetHeap === 0 ? null : 100 * (1 - heapAfter / targetHeap);
  const controlReduction = heapBefore === 0 ? null : 100 * (1 - heapAfter / heapBefore);
  report.scenarios[scene] = { master, branch, cpuReductionPercent: cpuReduction,
    allocationTargetBaselineBytesPerTick: targetHeap,
    allocationProxyAuditValid: heapAuditValid,
    allocationProxyTargetStatus: !heapAuditValid || targetReduction === null ? 'UNVERIFIED'
      : targetReduction >= 80 ? 'PASS' : 'NOT MET',
    rawHeapReductionPercent: heapAuditValid ? targetReduction : null,
    freshControlRawHeapReductionPercent: heapAuditValid ? controlReduction : null,
    signedHeapDeltaDiagnostics: { h2ToAfterPercent: targetReduction, freshControlToBranchPercent: controlReduction,
      acceptanceEligible: heapAuditValid,
      interpretation: 'arithmetic comparison of signed net-occupancy aggregates; invalid captures cannot satisfy a proxy target' } };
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
assert.deepEqual(cpuHarness, allocationHarness, 'CPU and heap passes use one unchanged measurement harness');
if (beforeReport) {
  const previous = beforeReport.measurements.find(row => row.kind === 'allocation');
  const childPaths = ['scripts/lib/systemHotpathProfile.mjs', 'scripts/lib/systemWorkInstrumentation.mjs',
    'scripts/bench-sim-fight.mjs', 'scripts/sf-sim.mjs', 'scripts/sf-sim-cli.mjs'];
  for (const path of childPaths) {
    assert.ok(previous.measurementSourceHashes[path], `H2 records child measurement source ${path}`);
    assert.equal(allocationHarness[path], previous.measurementSourceHashes[path], `unchanged H2/H7 child measurement source ${path}`);
  }
  assert.equal(allocations[0].measurementAdapterSha256, previous.measurementAdapterSha256,
    'unchanged H2/H7 H1 counter adapter');
  report.allocationBaseline.childMeasurementSourceHashes = Object.fromEntries(childPaths.map(path => [path, allocationHarness[path]]));
  report.allocationBaseline.measurementAdapterSha256 = previous.measurementAdapterSha256;
  report.allocationBaseline.parentChange = 'profile-sim-hotpath.mjs adds opt-in retention and pass ordering; child probe, flags, GC/sign audit and H2 denominator remain unchanged';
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
const proxyReduction = value => value === null ? 'UNVERIFIED' : `${fmt(value, 2)}%`;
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
  ...(phase === 'after' ? ['- H1 visit deltas also depend on syntax-probe coverage: two hoisted AI callbacks lose inline callback probes, the fields dense for(;;) loops still visit the same bodies outside the former loop shape, and the AI cached-gap loop can add newly visible indexed visits. These changes are not interpreted as removed logical scans. Explicit operation and body-visit evidence is recorded in SIM_HOTPATH_H5_WORK.md.'] : []),
  '- Allocation passes use signed v8.getHeapStatistics().used_heap_size deltas. Full GC is requested before capture and every 64 tick boundaries; minor GC is requested at the other boundaries. Recorded overlaps still invalidate a capture. Flags: --expose-gc --single-threaded --no-allocation-buffer-parking --max-semi-space-size=256 --no-incremental-marking --no-concurrent-marking --no-concurrent-sweeping.',
  '- The statistic measures net used-heap occupancy. Delayed lazy-sweep accounting can reduce it outside a recorded perf_hooks GC interval; positive brackets can also contain such accounting. A positive delta with no recorded overlap is therefore not guaranteed gross allocated bytes or collection-free growth. The requested threshold is evaluated only as this used-heap proxy when both arms pass the unchanged operational audit.',
  '- Raw whole-tick deltas include measurement getter/clock/dispatch overhead. Owner tables separately show raw and empty-bracket-adjusted signed deltas, and the unassigned whole-tick residue is retained. External-memory deltas measure net retention and do not establish native/Wasm allocation totals.',
  '- Small-owner bracket-adjusted values can be negative because empty-bracket calibration does not exactly reproduce owner overhead. This is distinct from a negative raw sample, which invalidates the operational audit. No signed value is clipped or replaced.',
  '- Negative raw deltas and any recorded GC overlap still invalidate a capture. Opt-in invalid captures appear only as DIAGNOSTIC heap tables and cannot satisfy an allocation proxy target, even when their aggregate whole-tick delta is positive. GC entries are drained asynchronously before capture. Typed sample buffers are allocated before measurement. Steady state means measured ordinal ticks 600–3,600 inclusive (3,001 ticks).',
  `- Master runtime source is read from git in memory. Only the existing H1 measurement seams in authoritativeSimStep.js and sim.js come from \`${source.adapterCommit}\`; the same opt-in counter module and measurement harness serve both arms. No extra checkout is created. Source hashes, flags and raw-report hashes are in ${jsonOutput.split('/').at(-1)}.`, '',
  phase === 'before' ? 'The two arms have identical gameplay source. Their timing difference is calibration noise, not a speed improvement. No performance target is claimed at H2.'
    : 'Performance comparisons below use the fresh interleaved master/branch session in this report. The earlier H2 timing session is not reused as the timing control.', ''];

lines.push('### Used-heap interpretation and version-matched sources', '',
  `Node v24.22.3 documents [used_heap_size as current occupancy](${heapInterpretationSources[0].url}); its [V8 binding reads SizeOfObjects after freeing main-thread linear allocation areas](${heapInterpretationSources[1].url}). The allocation path can perform [lazy sweeping outside a GC call](${heapInterpretationSources[2].url}), and [post-sweep accounting can decrease allocated bytes](${heapInterpretationSources[3].url}). Node's [GC interval reporting is tied to prologue/epilogue callbacks](${heapInterpretationSources[4].url}).`, '',
  'This source audit supports a limitation of the proxy: reclamation/accounting need not be confined to an observed GC interval, and a positive net sample does not rule it out. It does not establish the cause of any particular negative sample. The current child probe, GC flags and validity rule are unchanged; no supported cheap complete-sweep barrier was established.', '');
if (phase === 'after') lines.push('### Interpretation erratum for H2', '',
  `The original H2 denominator and file hash are preserved in the target table and JSON. H2's collection-free heap-growth wording was too strong: these are signed net used-heap occupancy estimates under the stated operational audit. The earlier H3 impulseCharges sample of −1,368 bytes at measured ordinal 2,062 (state tick 2,155; invocation index 114,472) remains rejected despite having no recorded GC overlap. The source mechanism above is not a cause attribution for that sample. Positive captures retain the same interpretation limitation.`, '');

if (report.rejectedAllocationCaptures?.length) {
  lines.push('### Allocation method validation', '',
    'These retained historical captures failed the unchanged GC/sign audit and remain rejected. Their hashes, flags and failure counts are preserved; no retry, clipping or accounting-cause inference is performed by this report. A focused test separately forces collection inside an owner while leaving a positive net heap delta and verifies that overlap still rejects the capture.', '',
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
    `Swarm’s largest observed used-heap-delta owners are ${heapLeaders.map(row => row.id).join(', ')}. Together they account for ${fmt(heapShare, 1)}% of the raw whole-window net delta. The largest elapsed-cost owners are ${clockLeaders.map(row => row.id).join(', ')}. These measurements determine the optimization candidates; an owner’s figures include synchronous work it calls.`, '');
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
  lines.push('', `### Top ${Math.min(15, arm.registeredOwners)} by signed owner used-heap delta${data.allocationProxyAuditValid ? '' : ' — DIAGNOSTIC'}`, '',
    '| System | Invocations | Signed raw heap Δ bytes/tick | Bracket-adjusted Δ bytes/tick |', '|---|---:|---:|---:|');
  for (const row of arm.systems.slice().sort((a, b) => b.rawHeapBytesPerTick - a.rawHeapBytesPerTick || a.id.localeCompare(b.id)).slice(0, 15)) {
    lines.push(`| ${row.id} | ${row.invocations} | ${fmt(row.rawHeapBytesPerTick, 1)} | ${fmt(row.adjustedOwnerHeapBytesPerTick, 1)} |`);
  }
  lines.push('', `Operational heap audit valid for this arm: **${arm.allocation.valid}**. GC-overlap ticks/invocations: ${arm.allocation.gcCrossedTickOrdinals.length}/${arm.allocation.gcCrossedInvocations.length}; negative ticks/invocations: ${arm.allocation.negativeHeapTickOrdinals.length}/${arm.allocation.negativeHeapInvocations.length}. Empty-bracket median/IQR: ${fmt(arm.allocation.calibration.median, 0)}/${fmt(arm.allocation.calibration.iqr, 0)} bytes.`, '');
  if (!data.allocationProxyAuditValid) lines.push('**DIAGNOSTIC:** at least one comparison capture failed the unchanged audit. These signed owner totals do not validate an allocation reduction. The JSON retains every invalid owner window with its exact signed delta, owner, measured ordinal and GC-overlap flag.', '');
}

lines.push('## Interleaved CPU medians and IQR', '', 'Values are **median / IQR**, milliseconds per tick, across ten run means per arm.', '',
  '| Scenario | Master process CPU | Branch process CPU | Process CPU reduction | Master elapsed | Branch elapsed |',
  '|---|---:|---:|---:|---:|---:|');
for (const [scene, data] of Object.entries(report.scenarios)) lines.push(`| ${labels[scene]} | ${medIqr(data.master.processCpuMsPerTick)} | ${medIqr(data.branch.processCpuMsPerTick)} | ${fmt(data.cpuReductionPercent, 2)}% | ${medIqr(data.master.elapsedMsPerTick)} | ${medIqr(data.branch.elapsedMsPerTick)} |`);
lines.push('', '## Used-heap proxy per tick', '',
  'All byte values below are signed net-occupancy deltas. A DIAGNOSTIC row retains rejected measurements for inspection; its aggregate sign cannot override an invalid owner or tick window.', '',
  '| Scenario/window | Audit master/branch | Master raw Δ bytes | Branch raw Δ bytes | Valid proxy reduction | Master adjusted owner sum | Branch adjusted owner sum | Master raw residue | Branch raw residue |',
  '|---|---|---:|---:|---:|---:|---:|---:|---:|');
for (const [scene, data] of Object.entries(report.scenarios)) {
  const a = data.master.allocation; const b = data.branch.allocation;
  const aHeap = scene === 'swarm20' ? a.steadyRawHeapBytesPerTick.mean : a.rawHeapBytesPerTick.mean;
  const bHeap = scene === 'swarm20' ? b.steadyRawHeapBytesPerTick.mean : b.rawHeapBytesPerTick.mean;
  lines.push(`| ${labels[scene]} / ${scene === 'swarm20' ? '600–3600' : 'all ticks'}${data.allocationProxyAuditValid ? '' : ' **DIAGNOSTIC**'} | ${a.valid ? 'valid' : 'INVALID'} / ${b.valid ? 'valid' : 'INVALID'} | ${fmt(aHeap, 1)} | ${fmt(bHeap, 1)} | ${proxyReduction(data.freshControlRawHeapReductionPercent)} | ${fmt(a.adjustedOwnerHeapBytesPerTick, 1)} | ${fmt(b.adjustedOwnerHeapBytesPerTick, 1)} | ${fmt(a.rawUnattributedHeapBytesPerTick.mean, 1)} | ${fmt(b.rawUnattributedHeapBytesPerTick.mean, 1)} |`);
}
lines.push('', 'Owner sums/residue are whole-window means; the Swarm target raw column uses the stated steady window. The compact JSON retains every whole-tick raw and residue sample so the steady subset is reproducible.', '');
if (beforeReport) {
  lines.push('### Requested used-heap proxy target against the pinned H2 capture', '',
    `The 80% proxy threshold retains the exact original H2 denominator in ${report.allocationBaseline.file} (SHA-256 \`${report.allocationBaseline.sha256}\`). The baseline numbers and file are not rewritten. Both fresh arms must pass the unchanged operational audit before this comparison is eligible; positive aggregate deltas cannot validate a rejected capture.`, '',
    '| Scenario/window | H2 raw heap Δ bytes/tick | After signed heap Δ bytes/tick | Valid H2-to-after proxy reduction |', '|---|---:|---:|---:|');
  for (const [scene, data] of Object.entries(report.scenarios)) {
    const allocation = data.branch.allocation;
    const afterHeap = scene === 'swarm20' ? allocation.steadyRawHeapBytesPerTick.mean : allocation.rawHeapBytesPerTick.mean;
    lines.push(`| ${labels[scene]} / ${scene === 'swarm20' ? '600–3600' : 'all ticks'}${data.allocationProxyAuditValid ? '' : ' **DIAGNOSTIC**'} | ${fmt(data.allocationTargetBaselineBytesPerTick, 1)} | ${fmt(afterHeap, 1)} | ${proxyReduction(data.rawHeapReductionPercent)} |`);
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
  `- Swarm steady requested used-heap proxy reduction ≥80%: **${swarm.allocationProxyTargetStatus}**${swarm.allocationProxyTargetStatus === 'UNVERIFIED' ? ' (a required capture failed the operational audit)' : ` (${proxyReduction(swarm.rawHeapReductionPercent)})`}. This evaluates the stated V8-delta proxy, not a guarantee of gross bytes allocated.`,
  `- Natural-GC Swarm process-CPU p99 lower: **${swarm.branch.naturalGcTickTails.processCpuP99AcrossRuns.median < swarm.master.naturalGcTickTails.processCpuP99AcrossRuns.median ? 'PASS' : 'NOT MET'}**.`,
  '- State fingerprints and captured benchmark outcome counters: identical in all matched arms. H1 syntax-probe visit counts are reported separately and are not evidence of removed logical scans when callback/loop coverage changes.', '');
lines.push('## Limits', '',
  '- No GPU was available. Actual frame delivery and input responsiveness on the owner’s laptop remain unverified.',
  '- The 47a runner has 14 registered owners and uses the curated legacy profile. It is a replay equivalence route, not the full production scene.',
  '- Node heap statistics report net occupancy, omit some native/Wasm allocations, and can reflect delayed accounting outside recorded GC intervals. Positive audited captures remain estimates; invalid captures cannot establish the requested proxy threshold.',
  '- Per-owner elapsed time includes synchronous handlers called by that owner. Whole-tick process CPU also includes uncategorized step work; it remains the primary throughput comparison.', '',
  '## Reproduction', '', 'Run the profile parent under the existing game lock; use a fresh output directory for each after session.', '',
  '```sh', `node scripts/fleet/game-lock.mjs run -- node scripts/profile-sim-hotpath.mjs --baseline-ref=${source.baseline} --candidate-ref=${source.candidate} --runs=10 --pass=all${phase === 'after' ? ' --capture-order=pass --keep-invalid-allocation' : ''} --outdir=<output-dir>`,
  `node scripts/report-sim-hotpath.mjs --manifest=<output-dir>/manifest-all.json --phase=${phase}${phase === 'after' ? ' --before=docs/SIM_HOTPATH_BEFORE.json' : ''}${includeInvalidHeapDiagnostics ? ' --include-invalid-heap-diagnostics' : ''} --out=${output.split('/docs/').length > 1 ? 'docs/' + output.split('/docs/').at(-1) : output}`, '```', '');
writeFileSync(jsonOutput, JSON.stringify(report, null, 2) + '\n');
writeFileSync(output, lines.join('\n'));
console.log(JSON.stringify({ markdown: output, data: jsonOutput,
  cpuReduction: report.scenarios.swarm20.cpuReductionPercent, heapReduction: report.scenarios.swarm20.rawHeapReductionPercent }));
