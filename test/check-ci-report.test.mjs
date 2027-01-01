import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as ciReport from '../scripts/check-ci-report.mjs';
import { ciMatrixSourceCommand } from '../scripts/lib/ciGateGraph.mjs';

const { classifyCommandResult } = ciReport;

test('a retained camera dump cannot bury a ship admission failure in the queue', () => {
  const fault = 'Error: [authored-assets] authored ship admission / Runtime.evaluate: no CDP reply within 2652 ms';
  const snapshot = { tick: 3841, authoredShipCount: 2, presentedShipCount: 2,
    evidence: { assetStates: { 'awaiting-authored-admission': 7 }, queue: { activeAdmissionSlots: 2 } } };
  const result = (data, extra) => ciReport.createCommandResult({
    def: { id: 'check-assets-live' }, code: 1,
    stderr: `[authored-assets] retained coverage view ${'x'.repeat(25000)}\r\n[authored-assets] retained ship diagnostics ${data}\r\n${fault}`,
    ...extra,
  });
  const row = result(JSON.stringify({ lastGateReply: { snapshot } }));
  assert.equal(row.ok, false);
  assert.equal(row.reason, row.classification.evidence);
  assert.match(row.reason, /no CDP reply.*tick 3841.*2\/2 presented.*7 awaiting.*2 active slots/);
  assert.ok(row.reason.length < 260);
  assert.match(result(JSON.stringify({ lastGateReply: { snapshot }, queueMovement: '4 pictures, 0 build turns' })).reason,
    /2 active slots.*4 pictures, 0 build turns/);
  assert.equal(result('{truncated').reason, fault);
  assert.equal(result('null').reason, fault);
  assert.equal(result('{}', { timedOut: true }).reason, 'timed out');
});

const packageScripts = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).scripts || {};

/** The real thing CI partitions — not a fixture. These tests are worthless against a toy matrix. */
function realMatrix() {
  return ciReport.buildCommandMatrix(ciMatrixSourceCommand(packageScripts), packageScripts);
}

function classify(overrides = {}) {
  return classifyCommandResult({
    id: 'fixture',
    command: 'node fixture.mjs',
    code: 1,
    signal: null,
    timedOut: false,
    stdout: '',
    stderr: '',
    structured: null,
    ...overrides,
  });
}

test('classifies an assertion failure', () => {
  const result = classify({ stderr: 'AssertionError [ERR_ASSERTION]: expected true' });
  assert.equal(result.category, 'assertion_failure');
});

test('job summary names an uncaught error message instead of the Node source line', () => {
  const result = (stderr) => ciReport.createCommandResult({
    def: { id: 'check-station-egress', command: 'node scripts/check-station-egress-runtime.mjs' },
    code: 1,
    stderr,
  });
  const timedOut = [
    'file:///repo/scripts/check-station-egress-runtime.mjs:256',
    "    throw new Error('Timed out waiting for ' + label + ': ' + err.message);",
    '          ^',
    '',
    'Error: Timed out waiting for Market tab: locator.waitFor: Timeout 30000ms exceeded',
    '    at waitFor (file:///repo/scripts/check-station-egress-runtime.mjs:256:11)',
  ].join('\n');
  assert.equal(result(timedOut).reason,
    'Error: Timed out waiting for Market tab: locator.waitFor: Timeout 30000ms exceeded');
  const typeError = [
    'file:///repo/scripts/probe.mjs:12',
    "  throw new TypeError('bad state');",
    '        ^',
    '',
    'TypeError: bad state',
    '    at file:///repo/scripts/probe.mjs:12:9',
  ].join('\n');
  assert.equal(result(typeError).reason, 'TypeError: bad state');
});

test('classifies a deterministic candidate with expected-envelope diffs as a stale golden', () => {
  const result = classify({
    structured: {
      schema: 'spaceface.sfSimCompareResult.v1',
      comparison: {
        hashEqual: true,
        firstDivergentTick: null,
        diffs: [{ path: 'telemetry.projectileHits', expected: 1, actual: 2 }],
      },
    },
  });
  assert.equal(result.category, 'stale_golden');
});

test('treats a code-zero compare with expected-envelope diffs as non-passing verification debt', () => {
  const result = ciReport.createCommandResult({
    def: { id: 'sim-compare', command: 'npm run check:sim:compare' },
    code: 0,
    structured: {
      schema: 'spaceface.sfSimCompareResult.v1',
      comparison: {
        hashEqual: true,
        firstDivergentTick: null,
        diffs: [{ path: 'hash', expected: 'old', actual: 'current' }],
      },
    },
  });
  const report = ciReport.buildCiReport({ results: [result] });

  assert.equal(result.classification.category, 'stale_golden');
  assert.equal(result.ok, false);
  assert.match(result.reason, /stale expected envelope/);
  assert.equal(report.ok, false);
  assert.equal(report.failingCount, 1);
  assert.equal(report.failing[0].classification.category, 'stale_golden');
});

test('does not call an actual deterministic divergence a stale golden', () => {
  const result = classify({
    structured: {
      schema: 'spaceface.sfSimCompareResult.v1',
      comparison: {
        hashEqual: false,
        firstDivergentTick: 431,
        diffs: [{ path: 'hash', expected: 'a', actual: 'b' }],
      },
    },
  });
  assert.equal(result.category, 'generic_nonzero');
});

test('classifies a stale source pin', () => {
  const result = classify({ stderr: 'stale source pin: expected commit abc, found def' });
  assert.equal(result.category, 'stale_source_pin');
});

test('classifies an explicit browser launch failure', () => {
  const result = classify({ stderr: 'browserType.launch: Failed to launch the browser process' });
  assert.equal(result.category, 'browser_launch_failure');
});

test('classifies a connection reset as Electron-specific only with Electron context', () => {
  const electron = classify({
    command: 'node scripts/check-alpha-live-baseline-electron.mjs',
    stderr: 'Error: read ECONNRESET',
  });
  const browser = classify({
    command: 'node scripts/check-alpha-live-baseline-browser.mjs',
    stderr: 'Error: read ECONNRESET',
  });
  assert.equal(electron.category, 'electron_connection_reset');
  assert.equal(browser.category, 'generic_nonzero');
});

test('classifies runner-enforced timeouts ahead of their kill signal', () => {
  const result = classify({ timedOut: true, signal: 'SIGTERM', stderr: 'terminated' });
  assert.equal(result.category, 'timeout');
});

test('classifies a child signal and retains the specific signal', () => {
  const result = classify({ code: null, signal: 'SIGTERM' });
  assert.equal(result.category, 'child_signal');
  assert.equal(result.signal, 'SIGTERM');
});

test('classifies a performance budget regression', () => {
  const result = classify({ stderr: 'performance regression: frame p95 26ms exceeds budget 16.7ms' });
  assert.equal(result.category, 'performance_regression');
});

test('classifies missing required evidence', () => {
  const result = classify({ stderr: 'Missing required evidence: player-route.json' });
  assert.equal(result.category, 'missing_evidence');
});

test('classifies an explicitly detected orphan process', () => {
  const result = classify({ stderr: 'orphan process detected: electron.exe pid 4120' });
  assert.equal(result.category, 'orphan_process');
});

test('does not infer an orphan process from a port conflict alone', () => {
  const result = classify({ stderr: 'listen EADDRINUSE: address already in use :::8123' });
  assert.equal(result.category, 'generic_nonzero');
});

test('keeps an unrecognized nonzero exit honest', () => {
  const result = classify({ code: 9, stderr: 'fixture failed for an unknown reason' });
  assert.equal(result.category, 'generic_nonzero');
  assert.equal(result.flake.status, 'unknown');
  assert.equal(result.flake.attemptsObserved, 1);
});

test('reports a flake only when repeated attempts contain both pass and failure', () => {
  const result = classify({
    stderr: 'fixture failed for an unknown reason',
    attempts: [{ ok: false }, { ok: true }, { ok: true }],
  });
  assert.equal(result.category, 'flake');
  assert.equal(result.underlyingCategory, 'generic_nonzero');
  assert.equal(result.flake.status, 'observed');
  assert.equal(result.flake.attemptsObserved, 3);
});

test('expands the broad check chain into a complete independently runnable matrix', () => {
  assert.equal(typeof ciReport.buildCommandMatrix, 'function');
  const matrix = ciReport.buildCommandMatrix(
    'node scripts/check-data.mjs && npm run check:sim:long && npm run check:sim:long',
  );
  assert.deepEqual(matrix, [
    {
      id: 'check-data',
      command: 'node scripts/check-data.mjs',
      timeoutMs: 180000,
    },
    {
      id: 'check-sim-long',
      command: 'npm run check:sim:long',
      timeoutMs: 420000,
    },
    {
      id: 'check-sim-long-2',
      command: 'npm run check:sim:long',
      timeoutMs: 420000,
    },
  ]);
});

test('recursively expands composite npm scripts so nested failures do not hide sibling checks', () => {
  const matrix = ciReport.buildCommandMatrix(
    'npm run check:outer && node scripts/final.mjs',
    {
      'check:outer': 'npm run check:inner && node scripts/outer.mjs',
      'check:inner': 'node scripts/first.mjs && node scripts/second.mjs',
    },
  );
  assert.deepEqual(matrix.map(({ id, command }) => ({ id, command })), [
    { id: 'first', command: 'node scripts/first.mjs' },
    { id: 'second', command: 'node scripts/second.mjs' },
    { id: 'outer', command: 'node scripts/outer.mjs' },
    { id: 'final', command: 'node scripts/final.mjs' },
  ]);
});

test('matrix IDs use the Node test file after runner options', () => {
  const matrix = ciReport.buildCommandMatrix(
    'node --test --test-concurrency=2 test/save-restore-atomicity.test.mjs test/save-import-bounds.test.mjs'
      + ' && node --test-concurrency 3 --test test/crucible-thirty-wave-arc.test.mjs',
  );

  assert.deepEqual(matrix.map(({ id, command }) => ({ id, command })), [
    {
      id: 'save-restore-atomicity-test',
      command: 'node --test --test-concurrency=2 test/save-restore-atomicity.test.mjs test/save-import-bounds.test.mjs',
    },
    {
      id: 'crucible-thirty-wave-arc-test',
      command: 'node --test-concurrency 3 --test test/crucible-thirty-wave-arc.test.mjs',
    },
  ]);
  assert.equal(ciReport.classifyCommandGroup(matrix[0]), 'sim');
  assert.equal(ciReport.classifyCommandGroup(matrix[1]), 'feel');
});

test('builds a stable ignored artifact path from the run time and command id', () => {
  assert.equal(typeof ciReport.buildArtifactPath, 'function');
  assert.equal(
    ciReport.buildArtifactPath('2026-07-18T14:15:16.123Z', 'flight clean/special'),
    'scratch/check-ci-report/2026-07-18T14-15-16-123Z/flight-clean-special.log',
  );
});

test('builds a command result with classification, duration, and artifact path', () => {
  assert.equal(typeof ciReport.createCommandResult, 'function');
  const result = ciReport.createCommandResult({
    def: { id: 'save-schema', command: 'npm run check:save-schema' },
    code: 1,
    signal: null,
    timedOut: false,
    durationMs: 2345,
    stdout: '',
    stderr: 'AssertionError [ERR_ASSERTION]: invalid save',
    artifactPath: 'scratch/check-ci-report/run/save-schema.log',
  });

  assert.equal(result.durationMs, 2345);
  assert.equal(result.artifactPath, 'scratch/check-ci-report/run/save-schema.log');
  assert.equal(result.classification.category, 'assertion_failure');
  assert.equal(result.ok, false);
});

test('builds a schema-v2 complete diagnostic matrix with compact failing entries', () => {
  assert.equal(typeof ciReport.buildCiReport, 'function');
  const passed = ciReport.createCommandResult({
    def: { id: 'passed', command: 'node passed.mjs' },
    code: 0,
    durationMs: 12,
    artifactPath: 'scratch/check-ci-report/run/passed.log',
  });
  const failed = ciReport.createCommandResult({
    def: { id: 'failed', command: 'node failed.mjs' },
    code: 1,
    durationMs: 34,
    stderr: 'Missing required evidence: route.json',
    artifactPath: 'scratch/check-ci-report/run/failed.log',
  });
  const report = ciReport.buildCiReport({
    startedAt: '2026-07-18T14:15:16.123Z',
    finishedAt: '2026-07-18T14:15:17.123Z',
    artifactRoot: 'scratch/check-ci-report/2026-07-18T14-15-16-123Z',
    results: [passed, failed],
  });

  assert.equal(report.schema, 'spaceface.ciReport.v2');
  assert.equal(report.failFast, false);
  assert.equal(report.executionMode, 'complete_matrix');
  assert.equal(report.commandCount, 2);
  assert.equal(report.failingCount, 1);
  assert.equal(report.classificationCounts.passed, 1);
  assert.equal(report.classificationCounts.missing_evidence, 1);
  assert.deepEqual(report.failing[0], {
    id: 'failed',
    command: 'node failed.mjs',
    code: 1,
    signal: null,
    timedOut: false,
    durationMs: 34,
    reason: 'Missing required evidence: route.json',
    artifactPath: 'scratch/check-ci-report/run/failed.log',
    classification: failed.classification,
  });
});

// ---------------------------------------------------------------------------
// Partition: shards and groups
// ---------------------------------------------------------------------------
// CI runs the matrix in parallel. If the partition is not exact, a command either runs
// twice (wasted minutes) or — the failure that matters — runs in NO job while the gate goes green.

test('shards partition the whole matrix exactly: union is the matrix, and no two shards overlap', () => {
  const matrix = realMatrix();
  assert.ok(matrix.length > 50, 'the real check matrix should be large; a tiny one means expansion broke');

  for (const total of [1, 2, 3, 4, 7]) {
    const shards = [];
    for (let index = 1; index <= total; index++) {
      shards.push(ciReport.selectShard(matrix, { index, total }));
    }

    const union = shards.flat();
    assert.equal(union.length, matrix.length, `shards of ${total} must cover every command exactly once`);
    assert.deepEqual(
      union.map((c) => c.id).sort(),
      matrix.map((c) => c.id).sort(),
      `shards of ${total} must reconstruct the matrix`,
    );

    for (let a = 0; a < total; a++) {
      for (let b = a + 1; b < total; b++) {
        const left = new Set(shards[a].map((c) => c.id));
        const overlap = shards[b].filter((c) => left.has(c.id)).map((c) => c.id);
        assert.deepEqual(overlap, [], `shard ${a + 1} and shard ${b + 1} of ${total} must be disjoint`);
      }
    }
  }
});

test('shard selection is stable across calls and preserves matrix order', () => {
  const matrix = realMatrix();
  const first = ciReport.selectShard(matrix, { index: 2, total: 3 }).map((c) => c.id);
  const second = ciReport.selectShard(matrix, { index: 2, total: 3 }).map((c) => c.id);
  assert.deepEqual(first, second);

  const positions = first.map((id) => matrix.findIndex((c) => c.id === id));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
});

test('rejects a shard argument that cannot name a partition', () => {
  assert.equal(ciReport.parseShardArg(null), null);
  assert.deepEqual(ciReport.parseShardArg('2/4'), { index: 2, total: 4 });
  assert.throws(() => ciReport.parseShardArg('0/4'), /between 1 and 4/);
  assert.throws(() => ciReport.parseShardArg('5/4'), /between 1 and 4/);
  assert.throws(() => ciReport.parseShardArg('2'), /expected <index>\/<total>/);
  assert.throws(() => ciReport.parseShardArg('a/b'), /expected <index>\/<total>/);
});

test('groups partition the whole matrix exactly, and every command is classified', () => {
  const matrix = realMatrix();

  // Fails closed the moment someone adds a check the classifier cannot place. That is the point: an
  // unplaced command would run in none of the parallel jobs while the gate still went green.
  assert.deepEqual(
    ciReport.findUnclassifiedCommands(matrix, packageScripts).map((c) => `${c.id}: ${c.command}`),
    [],
    'every check matrix command must belong to exactly one group',
  );

  const groups = ciReport.COMMAND_GROUPS.map(
    (group) => ciReport.selectGroup(matrix, group, packageScripts),
  );
  const union = groups.flat();
  assert.equal(union.length, matrix.length, 'the groups must cover every command exactly once');
  assert.deepEqual(
    union.map((c) => c.id).sort(),
    matrix.map((c) => c.id).sort(),
    'the groups must reconstruct the matrix',
  );

  for (let a = 0; a < groups.length; a++) {
    for (let b = a + 1; b < groups.length; b++) {
      const left = new Set(groups[a].map((c) => c.id));
      const overlap = groups[b].filter((c) => left.has(c.id)).map((c) => c.id);
      assert.deepEqual(
        overlap,
        [],
        `${ciReport.COMMAND_GROUPS[a]} and ${ciReport.COMMAND_GROUPS[b]} must be disjoint`,
      );
    }
  }

  // Every group must be non-empty, or its CI job is a green box that proves nothing. Deliberately no
  // hardcoded counts — those rot on the first added check.
  for (const [index, members] of groups.entries()) {
    assert.ok(members.length > 0, `group ${ciReport.COMMAND_GROUPS[index]} must not be empty`);
  }
});

test('an unrecognized command shape fails closed instead of defaulting into static', () => {
  const rogue = { id: 'rogue', command: 'npx some-thing --do-it' };
  assert.equal(ciReport.classifyCommandGroup(rogue, {}), null);
  assert.deepEqual(
    ciReport.findUnclassifiedCommands([rogue], {}).map((c) => c.id),
    ['rogue'],
  );
  assert.match(ciReport.formatGroupTable([rogue], {}), /unclassified — FAIL/);
});

test('classifies by what a command actually runs, not by what its name suggests', () => {
  const scripts = {
    'check:looks-live': 'node scripts/probe-flight-visual.mjs --no-write',
    'check:live-shadow': 'node scripts/check-sg06-live-shadow.mjs',
  };
  // "live" in the name proves nothing; the leaf script is what launches a browser.
  assert.equal(
    ciReport.classifyCommandGroup({ id: 'check-looks-live', command: 'npm run check:looks-live' }, scripts),
    'browser',
  );
  assert.equal(
    ciReport.classifyCommandGroup({ id: 'check-live-shadow', command: 'npm run check:live-shadow' }, scripts),
    'static',
  );
  // A brand-new browser check nobody has added to the leaf list is still caught by its command text.
  assert.equal(
    ciReport.classifyCommandGroup(
      { id: 'check-ui-grammar-matrix-headed', command: 'node scripts/check-ui-grammar-matrix.mjs --headed' },
      {},
    ),
    'browser',
  );
});

test('the browser group holds the whole Playwright/Chromium surface and resolves to real leaves', () => {
  const matrix = realMatrix();
  const browser = ciReport.selectGroup(matrix, 'browser', packageScripts);

  // This group is the only CI job that installs Chromium and the only one that needs the browser
  // cache, so a member that leaks into another group makes that job fail for a missing browser.
  for (const def of browser) {
    const leaves = ciReport.resolveLeafCommands(def.command, packageScripts).join(' ');
    assert.match(leaves, /\.(?:m|c)?js/, `${def.id} should resolve to a runnable leaf script, got: ${leaves}`);
  }
  assert.ok(browser.length >= 10, 'the browser group should hold the whole Playwright/Chromium surface');
});

test('--list-groups output is stable and orders groups canonically', () => {
  const matrix = realMatrix();
  const first = ciReport.formatGroupTable(matrix, packageScripts);
  const second = ciReport.formatGroupTable(matrix, packageScripts);
  assert.equal(first, second, 'the group table is committed evidence; identical input must give identical bytes');

  const headings = [...first.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
  assert.deepEqual(headings, [...ciReport.COMMAND_GROUPS]);
  assert.match(first, /\| \(unclassified\) \| 0 \|/, 'a clean matrix reports zero unclassified commands');
});

test('job summaries keep one useful line per failure and leave full output in the artifact', () => {
  const full = 'not ok 1 - refused a stale sector\n' + 'details'.repeat(5000);
  const result = { group: 'sim', shard: { index: 1, total: 4 }, results: [
    { ok: true, id: 'fine', durationMs: 2 },
    { ok: false, id: 'jump', durationMs: 5500, failureLines: full },
    { ok: false, id: 'late', durationMs: 60000, timedOut: true },
  ] };
  const brief = ciReport.formatCheckSummary(result);
  assert.match(brief, /sim 1\/4.*1\/3 passed/);
  assert.match(brief, /jump.*5\.5s.*refused a stale sector/);
  assert.match(brief, /late.*timed out/);
  assert.doesNotMatch(brief, /details|fine/);
  assert.ok(ciReport.formatCiReportMarkdown(result).includes(full));
});

test('a named group and shard are recorded in the report so a failure names its job', () => {
  const result = ciReport.createCommandResult({
    def: { id: 'passed', command: 'node passed.mjs' },
    code: 0,
    durationMs: 5,
  });
  const report = ciReport.buildCiReport({
    startedAt: '2026-09-05T00:00:00.000Z',
    finishedAt: '2026-09-05T00:01:00.000Z',
    group: 'browser',
    shard: { index: 2, total: 3 },
    matrixCommandCount: 280,
    results: [result],
  });

  assert.equal(report.schema, 'spaceface.ciReport.v2');
  assert.equal(report.group, 'browser');
  assert.deepEqual(report.shard, { index: 2, total: 3 });
  assert.equal(report.matrixCommandCount, 280);
  assert.equal(report.commandCount, 1);

  const markdown = ciReport.formatCiReportMarkdown(report);
  assert.match(markdown, /- Group: `browser`/);
  assert.match(markdown, /- Shard: `2\/3`/);
  assert.match(markdown, /Selected: \*\*1\*\* of \*\*280\*\*/);

  // The whole-matrix run keeps its old shape: no group, no shard, nothing extra in the header.
  const whole = ciReport.buildCiReport({ results: [result] });
  assert.equal(whole.group, null);
  assert.equal(whole.shard, null);
  assert.doesNotMatch(ciReport.formatCiReportMarkdown(whole), /- (?:Group|Shard):/);
});

test('rejects an unknown group name rather than silently running nothing', () => {
  assert.throws(
    () => ciReport.selectGroup(realMatrix(), 'graphics', packageScripts),
    /unknown --group "graphics"/,
  );
});


for (const code of [0, 1]) test(`TAP stale-snapshot labels do not manufacture golden debt (exit ${code})`, () => {
  const stdout = 'TAP version 13\n# Subtest: reentrant canonical removal cannot act on stale snapshot after reuse-id\nok 1 - reentrant canonical removal cannot act on stale snapshot after reuse-id\n';
  const result = ciReport.createCommandResult({
    def: { id: 'check-runtime-maturity', command: 'npm run check:runtime-maturity' },
    code, stdout, stderr: code ? 'AssertionError: unrelated owner assertion failed' : '',
  });
  assert.equal(result.structured, null);
  assert.equal(result.code, code);
  assert.equal(result.ok, code === 0);
  assert.equal(result.classification.category, code ? 'assertion_failure' : 'passed');
  assert.equal(ciReport.buildCiReport({ results: [result] }).ok, code === 0);
  assert.equal(result.stdoutTail, stdout);
});

for (const code of [0, 1]) test(`text-only stale expected envelope retains debt without structured JSON (exit ${code})`, () => {
  const result = ciReport.createCommandResult({
    def: { id: 'compare', command: 'node compare.mjs' }, code,
    stdout: '# Subtest: stale snapshot is rejected\nok 1 - stale snapshot is rejected\n',
    stderr: 'stale expected envelope: expected old, actual current',
  });
  assert.equal(result.structured, null);
  assert.equal(result.code, code);
  assert.equal(result.ok, false);
  assert.equal(result.classification.category, 'stale_golden');
  assert.match(result.reason, /expected old, actual current/);
  assert.equal(ciReport.buildCiReport({ results: [result] }).ok, false);
});

test('nested failing TAP labels retain nonzero failure without claiming golden evidence', () => {
  const result = ciReport.createCommandResult({
    def: { id: 'fixture', command: 'node --test fixture.mjs' }, code: 1,
    stdout: '    # Subtest: stale snapshot rejection\n    not ok 2 - stale snapshot rejection\n',
    stderr: 'AssertionError: expected live body',
  });
  assert.equal(result.ok, false);
  assert.equal(result.classification.category, 'assertion_failure');
  assert.match(result.reason, /expected live body/);
});

test('mission-accept handoff leaf budgets the LONG class like station-tabs', () => {
  // The leaf filename has no playwright/chromium/probe token, so without an override it would
  // inherit the 180s DEFAULT and SIGKILL a healthy software-GL run after accept+track OK.
  const matrix = ciReport.buildCommandMatrix(
    'npm run check:mission-handoff',
    {
      'check:mission-handoff':
        'node scripts/check-mission-accept-handoff-runtime.mjs && node --test test/post-ending-replay-preview-choice.test.mjs',
    },
  );
  const handoff = matrix.find((entry) => entry.id === 'check-mission-accept-handoff-runtime');
  assert.ok(handoff, 'mission-accept handoff leaf must be in the expanded matrix');
  assert.equal(handoff.timeoutMs, 420000);
  assert.equal(
    handoff.command,
    'node scripts/check-mission-accept-handoff-runtime.mjs',
  );
});

test('optional Charon flag keeps matrix cold-open timeout at its existing180s class',()=>{
 const matrix=ciReport.buildCommandMatrix('npm run check:47a:live-cold-open',{
  'check:47a:live-cold-open':'node scripts/check-47a-live-cold-open.mjs --charon-camera-diagnostic',
 });
 assert.equal(matrix[0].id,'check-47a-live-cold-open');assert.equal(matrix[0].timeoutMs,180000);
});

for (const code of [0, 1]) test(`spec reporter case names cannot manufacture stale golden debt (exit ${code})`, () => {
  const result = ciReport.createCommandResult({
    def: { id: 'orchard-worker-recovery', command: 'node --test fixture.mjs' }, code,
    stdout: '✔ reentrant canonical removal cannot act on stale snapshot after reuse-id (2ms)\n',
    stderr: code ? 'AssertionError: unrelated owner failure' : '',
  });
  assert.equal(result.ok, code === 0);
  assert.equal(result.classification.category, code ? 'assertion_failure' : 'passed');
});

test('visual verdicts identify failed controls and unresolved hulls ahead of stderr progress', () => {
  const result = (id, payload, extra) => ciReport.createCommandResult({
    def: { id }, code: 1, stderr: '[ship-stability] title\n[ship-stability] sampling',
    stdout: JSON.stringify({ ok: false, ...payload }, null, 2), ...extra,
  });
  const failures = Array.from({ length: 9 }, (_, id) => ({ reason: 'ship-never-resolved-past-window',
    frame: 165, ship: { id, defId: 'ship_drifter' }, detail: { authoredState: 'compiling-pipelines' } }));
  const ship = result('probe-ship-visual-stability', { stability: { failures } });
  assert.match(ship.reason, /9 visual findings: ship-never-resolved-past-window .*ship_drifter #0 frame 165 compiling-pipelines/);
  assert.equal(ship.classification.evidence, ship.reason);
  assert.equal(ship.ok, false);
  const refused = 'Request failed http://127.0.0.1/hull.glb: net::ERR_CONNECTION_REFUSED';
  assert.equal(result('probe-ship-visual-stability', { stability: { failures: [] },
    pageErrors: [{ type: 'error', text: refused }] }).reason, refused);
  const results = [
    { ok: false, viewport: 'desktop', error: 'No throttle response: {"before":{}}' },
    { ok: false, viewport: 'mobile', error: 'No boost response: {"before":{}}' },
  ];
  const flight = result('probe-flight-visual', { results });
  assert.equal(flight.reason, 'desktop: No throttle response / mobile: No boost response');
  assert.equal(result('probe-flight-visual', { results }, { timedOut: true }).reason, 'timed out');
});

test('the dock/trade campaign requires all 52 cycles and a passing exit', () => {
  const def = { id: 'check-save-growth-dock-trade' };
  const result = (stdout, code = 0) => ciReport.createCommandResult({ def, code, stdout });
  const complete = '[save-growth] verified 52 dock/trade cycles';
  const short = result('[save-growth] cycle  1 sells=6');
  assert.equal(short.ok, false);
  assert.match(short.reason, /52-cycle/);
  assert.equal(result('[save-growth] verified 51 dock/trade cycles').ok, false);
  assert.equal(result(complete, 1).ok, false);
  assert.equal(result(complete).ok, true);
});

test('campaign runners cover every pilot, both reloads, the world comparison and one dock/trade soak', async () => {
  const group = ciReport.selectGroup(realMatrix(), 'campaign', packageScripts);
  const runs = await ciReport.campaignFlights(group);
  const workflow = readFileSync(new URL('../.github/workflows/endurance.yml', import.meta.url), 'utf8');
  const lanes = Array.from(workflow.matchAll(/group: campaign, shard: (\d+\/\d+)/g),
    ([, shard]) => ciReport.selectShard(runs, ciReport.parseShardArg(shard)));
  assert.deepEqual(lanes.map(lane => lane.length), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(lanes.flat(), runs, 'no campaign is dropped or scheduled twice');
  assert.equal(runs.filter(r => r.command.endsWith('test/save-growth-dock-trade-flat.test.mjs --endurance')).length, 1);
  assert.ok(runs.includes(group.find(c => c.id === 'check-sim-long-compare')));
  const pilots = runs.filter(c => c.command.includes(' --case '));
  assert.deepEqual(pilots.map(c => c.command.split(' --case ')[1]).sort(), [
    'control_specialist --reload', 'covert_courier --reload', 'momentum_predator', 'precision_pilot',
  ]);
});
