// Contract test for the gate-reachability audit.
//
// The audit exists because fourteen green gates ran in no aggregate. A gate that cannot fail would
// reproduce exactly that problem one level up, so every failure mode is exercised here against
// synthetic script maps, and the real package.json is asserted to pass.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as ciReport from '../scripts/check-ci-report.mjs';
import {
  auditReachability,
  collectReachable,
  collectScriptCensus,
  directNpmDependencies,
} from '../scripts/check-gate-reachability.mjs';
import {
  buildScriptCensus,
  countGateInvocations,
  resolveAggregateCommand,
  resolveAggregateSource,
} from '../scripts/lib/ciGateGraph.mjs';

const BASE = {
  precheck: 'npm run check:alpha',
  check: 'npm run check:beta && node scripts/thing.mjs',
  'check:alpha': 'node scripts/alpha.mjs',
  'check:beta': 'npm run check:gamma',
  'check:gamma': 'node scripts/gamma.mjs',
  'check:lonely': 'node scripts/lonely.mjs',
};

const liveScripts = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts;
const liveBaseline = JSON.parse(readFileSync(new URL('./gate-reachability.baseline.json', import.meta.url), 'utf8'));

test('reachability follows nested npm run chains from both roots', () => {
  const reachable = collectReachable(BASE);
  assert.deepEqual([...reachable].sort(), ['check:alpha', 'check:beta', 'check:gamma']);
  assert.ok(!reachable.has('check:lonely'));
});

test('passes when must-gate checks are reachable and a manual exception is reasoned', () => {
  const report = auditReachability(BASE, {
    mustGate: ['check:beta', 'check:gamma'],
    manualGates: { 'check:lonely': 'This synthetic gate requires a headed manual runtime.' },
  });
  assert.equal(report.ok, true, report.failures.join('; '));
  assert.equal(report.orphans, 1);
});

test('FAILS when a pinned gate is dropped from its aggregate', () => {
  const scripts = { ...BASE, check: 'node scripts/thing.mjs' };
  const report = auditReachability(scripts, { mustGate: ['check:gamma'], manualGates: {} });
  assert.equal(report.ok, false);
  assert.match(report.failures.join('\n'), /mustGate "check:gamma" is UNREACHABLE/);
});

test('FAILS when a direct atlas member is reachable but not pinned', () => {
  const scripts = { ...BASE, 'check:atlas': 'npm run check:gamma && npm run check:sneaky', 'check:sneaky': 'node scripts/sneaky.mjs' };
  const report = auditReachability(scripts, { mustGate: ['check:gamma'], manualGates: {} });
  assert.equal(report.ok, false);
  assert.match(report.failures.join('\n'), /check:atlas member "check:sneaky" is reachable but not pinned/);
});

test('FAILS when a manual exception becomes reachable but is not pruned', () => {
  const scripts = { ...BASE, check: 'npm run check:beta && npm run check:lonely' };
  const report = auditReachability(scripts, {
    mustGate: ['check:beta'],
    manualGates: { 'check:lonely': 'This synthetic gate requires a headed manual runtime.' },
  });
  assert.equal(report.ok, false);
  assert.match(report.failures.join('\n'), /now reachable — remove the stale exception/);
});

test('FAILS when a manual exception references a deleted script', () => {
  const report = auditReachability(BASE, {
    mustGate: [],
    manualGates: { 'check:deleted': 'This synthetic gate requires a headed manual runtime.' },
  });
  assert.equal(report.ok, false);
  assert.match(report.failures.join('\n'), /"check:deleted", which is no longer a declared script/);
});

test('FAILS when a manual exception has no concrete reason', () => {
  const report = auditReachability(BASE, { mustGate: [], manualGates: { 'check:lonely': 'manual' } });
  assert.equal(report.ok, false);
  assert.match(report.failures.join('\n'), /needs a concrete reason/);
});

test('FAILS when a mustGate entry is not a declared script at all', () => {
  const report = auditReachability(BASE, { mustGate: ['check:imaginary'], manualGates: {} });
  assert.equal(report.ok, false);
  assert.match(report.failures.join('\n'), /is not a declared npm script/);
});

test('direct dependency parsing only treats npm run segments as aggregate members', () => {
  assert.deepEqual(
    directNpmDependencies('npm run check:alpha && node scripts/nope.mjs && npm run check:beta -- --flag'),
    ['check:alpha', 'check:beta'],
  );
});

test('the live package.json and baseline pass the audit', () => {
  const scripts = liveScripts;
  const baseline = liveBaseline;
  const report = auditReachability(scripts, baseline);
  assert.equal(report.ok, true, report.failures.join('\n'));
});

// The `check:ci` delegation is the thing that broke four gates at once: they each counted `npm run`
// strings inside `scripts['check:ci']`, which is a single `npm run check:ci:report` and therefore
// contains none of the links CI actually executes. scripts/lib/ciGateGraph.mjs is now the one place
// that resolves it, so its failure modes are exercised here rather than trusted.
const DELEGATING = {
  check: 'npm run check:alpha && npm run check:beta',
  'check:ci': 'npm run check:ci:report',
  'check:ci:report': 'node scripts/check-ci-report.mjs',
  'check:alpha': 'node scripts/alpha.mjs',
  'check:beta': 'npm run check:gamma',
  'check:gamma': 'node scripts/gamma.mjs',
};

test('check:ci resolves through the ci-report runner to the real check chain', () => {
  assert.equal(resolveAggregateCommand(DELEGATING, 'check:ci'), DELEGATING.check);
  assert.equal(resolveAggregateSource(DELEGATING, 'check:ci').name, 'check');
  assert.equal(resolveAggregateCommand(DELEGATING, 'check'), DELEGATING.check);
});

test('the delegating and direct aggregates agree on transitive gate counts', () => {
  for (const gate of ['check:alpha', 'check:beta', 'check:gamma']) {
    assert.equal(countGateInvocations(DELEGATING, 'check:ci', gate), 1, gate);
    assert.equal(countGateInvocations(DELEGATING, 'check', gate), 1, gate);
  }
  assert.equal(countGateInvocations(DELEGATING, 'check:ci', 'check:absent'), 0);
});

test('a gate wired twice is counted twice, so "exactly once" can still fail', () => {
  const doubled = { ...DELEGATING, check: 'npm run check:alpha && npm run check:beta && npm run check:gamma' };
  assert.equal(countGateInvocations(doubled, 'check:ci', 'check:gamma'), 2);
});

test('dropping a gate from check makes it unreachable from check:ci too', () => {
  const dropped = { ...DELEGATING, check: 'npm run check:alpha' };
  assert.equal(countGateInvocations(dropped, 'check:ci', 'check:gamma'), 0);
  assert.ok(!collectReachable(dropped, ['check:ci']).has('check:gamma'));
});

test('a --smoke runner is NOT the package matrix and does not resolve to check', () => {
  const smoke = { ...DELEGATING, 'check:ci:report': 'node scripts/check-ci-report.mjs --smoke' };
  assert.equal(resolveAggregateSource(smoke, 'check:ci').name, 'check:ci:report');
  assert.equal(countGateInvocations(smoke, 'check:ci', 'check:gamma'), 0);
});

test('resolution throws on a delegation cycle instead of hanging', () => {
  const cyclic = { check: 'npm run check:ci', 'check:ci': 'npm run check' };
  assert.throws(() => resolveAggregateCommand(cyclic, 'check:ci'), /delegation cycle/);
});

test('resolution throws when the root is not a declared script', () => {
  assert.throws(() => resolveAggregateCommand(DELEGATING, 'check:nope'), /does not declare a runnable script/);
});

test('CI runs both strict 47-A replays against the early and late reload envelopes', () => {
  const scripts = liveScripts;
  const gates = collectReachable(scripts);
  for (const [name, tick] of [['check:sim:v3', 60], ['check:sim', 600]]) {
    assert.ok(gates.has(name));
    const args = scripts[name].split(/\s+/);
    assert.equal(Number(args[args.indexOf('--reload-at') + 1]), tick);
    assert.match(args[args.indexOf('--expect') + 1], /^test\/47a\.telemetry.*\.expected\.json$/);
    assert.ok(Number(args[args.indexOf('--repeat') + 1]) >= 5);
  }
});

test('the live check and check:ci aggregates run the same gates', () => {
  const scripts = liveScripts;
  assert.equal(resolveAggregateCommand(scripts, 'check:ci'), resolveAggregateCommand(scripts, 'check'));
  for (const gate of collectReachable(scripts)) {
    assert.equal(
      countGateInvocations(scripts, 'check:ci', gate),
      countGateInvocations(scripts, 'check', gate),
      `${gate} must be executed the same number of times by check and check:ci`,
    );
  }
});

test('Chromium parity gate is a single pinned member of the real CI matrix', () => {
  const scripts = liveScripts;
  const baseline = liveBaseline;
  const gate = 'check:lab-chromium-parity';

  assert.equal(
    scripts[gate],
    'node --test test/lab-chromium-parity.test.mjs test/lab-browser-input-grammar.test.mjs',
  );
  assert.equal(directNpmDependencies(scripts.check).filter((name) => name === gate).length, 1);
  assert.equal(countGateInvocations(scripts, 'check', gate), 1);
  assert.equal(countGateInvocations(scripts, 'check:ci', gate), 1);
  assert.ok(baseline.mustGate.includes(gate), `${gate} must remain pinned in the baseline`);
});

test('the atlas program suite is pinned and reachable, not merely green', () => {
  const scripts = liveScripts;
  const baseline = liveBaseline;
  const reachable = collectReachable(scripts);
  const atlasGates = directNpmDependencies(scripts['check:atlas']);
  for (const gate of atlasGates) {
    assert.ok(reachable.has(gate), `${gate} must be reachable from the CI matrix roots`);
    assert.ok(baseline.mustGate.includes(gate), `${gate} must be pinned in the baseline`);
  }
});

// These quick Node acceptance files are independent matrix leaves, not a browser or broad-suite job.
test('CI reaches the combat query and station exit regressions exactly once in one static shard', () => {
  const packageScripts = liveScripts;
  const matrix = ciReport.buildCommandMatrix(
    resolveAggregateCommand(packageScripts, 'check:ci'), packageScripts,
  );
  for (const path of [
    'test/combat-table-query-scratch.test.mjs',
    'test/station-exit-confirmation.test.mjs',
  ]) {
    const matches = matrix.flatMap((def) => ciReport.resolveLeafCommands(def.command, packageScripts)
      .filter((leaf) => leaf.split(/\s+/).includes(path)).map((leaf) => ({ def, leaf })));
    assert.equal(matches.length, 1, `${path} must run exactly once through check:ci`);
    const { def, leaf } = matches[0];
    assert.equal(leaf, `node --test ${path}`, 'run the focused file without a duplicated broad batch');
    assert.equal(ciReport.classifyCommandGroup(def, packageScripts), 'static');
    const group = ciReport.selectGroup(matrix, 'static', packageScripts);
    const shards = [1, 2, 3].flatMap((index) => ciReport.selectShard(group, { index, total: 3 }));
    assert.equal(shards.filter((entry) => entry.id === def.id).length, 1);
  }
});

// GATE-21 script census fixtures. The pure core is buildScriptCensus (paths in, verdicts out);
// the collector's own-files exclusion lives in collectScriptCensus, so only that case needs a
// temp tree, in the mkdtempSync style the other contract tests use.
test('script census keeps a script named by repo-relative path', () => {
  const census = buildScriptCensus(['scripts/alpha.mjs'], [
    { path: 'package.json', text: '"check:alpha": "node scripts/alpha.mjs"' },
  ]);
  assert.equal(census.total, 1);
  assert.equal(census.referenced, 1);
  assert.deepEqual(census.unreferenced, []);
  assert.deepEqual(census.referencedBy, { 'scripts/alpha.mjs': ['package.json'] });
  assert.deepEqual(census.dynamicallyDiscovered, []);
});

test('script census keeps a script named by bare basename only', () => {
  const census = buildScriptCensus(['scripts/beta.mjs'], [
    { path: 'docs/runbook.md', text: 'Launch beta.mjs by hand when needed.' },
  ]);
  assert.deepEqual(census.unreferenced, []);
  assert.deepEqual(census.referencedBy, { 'scripts/beta.mjs': ['docs/runbook.md'] });
});

test('script census keeps a script named by a consumer-relative path', () => {
  const census = buildScriptCensus(['scripts/nested/gamma.mjs'], [
    { path: 'scripts/tools/runner.mjs', text: "export { thing } from '../nested/gamma.mjs';" },
  ]);
  assert.deepEqual(census.unreferenced, []);
  assert.deepEqual(census.referencedBy, { 'scripts/nested/gamma.mjs': ['scripts/tools/runner.mjs'] });
});

test('script census dynamically discovers scripts covered by a folder glob', () => {
  const recursive = buildScriptCensus(
    ['scripts/tools/a.mjs', 'scripts/tools/b.mjs', 'scripts/tools/c.py', 'scripts/other/d.mjs'],
    [{ path: 'scripts/scan.mjs', text: "scan('scripts/tools/**/*.mjs');" }],
  );
  assert.equal(recursive.total, 4);
  assert.equal(recursive.referenced, 2);
  assert.deepEqual(recursive.dynamicallyDiscovered, ['scripts/tools/a.mjs', 'scripts/tools/b.mjs']);
  assert.deepEqual(recursive.dynamicallyDiscoveredBy, {
    'scripts/tools/a.mjs': ['scripts/scan.mjs'],
    'scripts/tools/b.mjs': ['scripts/scan.mjs'],
  });
  assert.deepEqual(recursive.referencedBy, {});
  assert.deepEqual(recursive.unreferenced, ['scripts/other/d.mjs', 'scripts/tools/c.py']);

  const perFolder = buildScriptCensus(
    ['scripts/single/x.mjs', 'scripts/single/y.py'],
    [{ path: 'tools/scan.mjs', text: "scan('scripts/single/*.mjs');" }],
  );
  assert.deepEqual(perFolder.dynamicallyDiscovered, ['scripts/single/x.mjs']);
  assert.deepEqual(perFolder.dynamicallyDiscoveredBy, { 'scripts/single/x.mjs': ['tools/scan.mjs'] });
  assert.deepEqual(perFolder.unreferenced, ['scripts/single/y.py']);
});

test('script census dynamically discovers bare, brace and multi-dot glob families', () => {
  // Bare per-folder glob: no ext suffix, so ext is null and every file under the prefix is
  // kept (the err-safe over-keep). Before the fix `scripts/*` matched neither glob pattern,
  // so this case fails if the bare alternative regresses.
  const bare = buildScriptCensus(
    ['scripts/alpha.mjs', 'scripts/beta.py', 'scripts/gamma.js'],
    [{ path: 'tools/scan.mjs', text: "scan('scripts/*');" }],
  );
  assert.deepEqual(bare.dynamicallyDiscovered, ['scripts/alpha.mjs', 'scripts/beta.py', 'scripts/gamma.js']);
  assert.deepEqual(bare.dynamicallyDiscoveredBy, {
    'scripts/alpha.mjs': ['tools/scan.mjs'],
    'scripts/beta.py': ['tools/scan.mjs'],
    'scripts/gamma.js': ['tools/scan.mjs'],
  });
  assert.deepEqual(bare.referencedBy, {});
  assert.deepEqual(bare.unreferenced, []);

  // Per-folder brace glob: same ext-null over-keep, so even the .py file is evidenced.
  const perFolderBrace = buildScriptCensus(
    ['scripts/alpha.mjs', 'scripts/beta.js', 'scripts/gamma.py', 'scripts/sub/delta.mjs'],
    [{ path: 'tools/scan.mjs', text: "scan('scripts/*.{mjs,js}');" }],
  );
  assert.deepEqual(perFolderBrace.dynamicallyDiscovered, [
    'scripts/alpha.mjs', 'scripts/beta.js', 'scripts/gamma.py', 'scripts/sub/delta.mjs',
  ]);
  assert.deepEqual(perFolderBrace.dynamicallyDiscoveredBy, {
    'scripts/alpha.mjs': ['tools/scan.mjs'],
    'scripts/beta.js': ['tools/scan.mjs'],
    'scripts/gamma.py': ['tools/scan.mjs'],
    'scripts/sub/delta.mjs': ['tools/scan.mjs'],
  });
  assert.deepEqual(perFolderBrace.unreferenced, []);

  // Recursive brace glob: the DIR ext group does not fire on `.{...}`, so ext is null and
  // everything under the prefix is kept, at any depth.
  const recursiveBrace = buildScriptCensus(
    ['scripts/tools/a.mjs', 'scripts/tools/b.py', 'scripts/other/c.js'],
    [{ path: 'tools/scan.mjs', text: "scan('scripts/**/*.{mjs,js}');" }],
  );
  assert.deepEqual(recursiveBrace.dynamicallyDiscovered, [
    'scripts/other/c.js', 'scripts/tools/a.mjs', 'scripts/tools/b.py',
  ]);
  assert.deepEqual(recursiveBrace.dynamicallyDiscoveredBy, {
    'scripts/other/c.js': ['tools/scan.mjs'],
    'scripts/tools/a.mjs': ['tools/scan.mjs'],
    'scripts/tools/b.py': ['tools/scan.mjs'],
  });
  assert.deepEqual(recursiveBrace.unreferenced, []);

  // Recursive multi-dot ext, ending a sentence: the trailing period must stay out of the
  // ext capture, so only *.test.mjs files are evidenced and plain *.mjs is not.
  const multiDot = buildScriptCensus(
    ['scripts/a.test.mjs', 'scripts/b.mjs', 'scripts/c.py', 'scripts/nested/d.test.mjs'],
    [{ path: 'docs/run.md', text: 'Run scripts/**/*.test.mjs.' }],
  );
  assert.deepEqual(multiDot.dynamicallyDiscovered, ['scripts/a.test.mjs', 'scripts/nested/d.test.mjs']);
  assert.deepEqual(multiDot.dynamicallyDiscoveredBy, {
    'scripts/a.test.mjs': ['docs/run.md'],
    'scripts/nested/d.test.mjs': ['docs/run.md'],
  });
  assert.deepEqual(multiDot.unreferenced, ['scripts/b.mjs', 'scripts/c.py']);
});

test('block comments and ./ shell text never count as glob evidence', () => {
  // `{ /* ... */ }` comment text in a ROOT consumer: the glob prefix group is mandatory, so a
  // bare `/*` matches nothing. Before the fix it matched with the prefix undefined, resolved to
  // '', and read as repo-wide coverage that kept every script alive.
  const rootComment = buildScriptCensus(['scripts/alpha.mjs', 'scripts/beta.mjs'], [
    { path: 'index.html', text: '<script>try { /* storage gated */ } catch {}</script>' },
  ]);
  assert.deepEqual(rootComment.dynamicallyDiscovered, []);
  assert.deepEqual(rootComment.unreferenced, ['scripts/alpha.mjs', 'scripts/beta.mjs']);

  // The same comment text in a scripts/ consumer resolved to the scripts/ directory before the
  // fix, so it dynamically discovered every sibling. It must evidence nothing.
  const scriptsComment = buildScriptCensus(['scripts/orphan.mjs'], [
    { path: 'scripts/scanner.mjs', text: 'try { run(); } catch { /* ignore failure */ }' },
  ]);
  assert.deepEqual(scriptsComment.dynamicallyDiscovered, []);
  assert.deepEqual(scriptsComment.unreferenced, ['scripts/orphan.mjs']);

  // `./*` shell text (own-commit.sh shape: `while [[ $p == ./* ]]`): an all-dot prefix is
  // skipped outright, so it mints no consumer-directory evidence — the fleet sibling stays
  // UNREFERENCED, exactly like the top-level orphan. Before the fix '.' resolved to
  // scripts/fleet/ and evidenced the keeper.
  const dotSlash = buildScriptCensus(['scripts/fleet/keeper.mjs', 'scripts/orphan.mjs'], [
    { path: 'scripts/fleet/own-commit.sh', text: 'while [[ $p == ./* ]]; do continue; done' },
  ]);
  assert.deepEqual(dotSlash.dynamicallyDiscovered, []);
  assert.deepEqual(dotSlash.unreferenced, ['scripts/fleet/keeper.mjs', 'scripts/orphan.mjs']);

  // `../*.mjs` has the same all-dot form: a genuine parent scan loses its evidence too
  // (accepted trade-off — the two forms are indistinguishable). Before the fix '..'
  // resolved to scripts/ and evidenced the parent-directory keeper.
  const parentDot = buildScriptCensus(['scripts/keeper.mjs', 'scripts/fleet/orphan.mjs'], [
    { path: 'scripts/fleet/scan.mjs', text: "scan('../*.mjs');" },
  ]);
  assert.deepEqual(parentDot.dynamicallyDiscovered, []);
  assert.deepEqual(parentDot.unreferenced, ['scripts/fleet/orphan.mjs', 'scripts/keeper.mjs']);

  // A dot-prefixed REAL path is not all-dot and still counts: `./scripts/*.mjs` evidences
  // scripts/alpha.mjs. Guards against an over-broad skip of every '.'-leading prefix.
  const dotPrefixed = buildScriptCensus(['scripts/alpha.mjs', 'scripts/beta.py'], [
    { path: 'tools/scan.mjs', text: "scan('./scripts/*.mjs');" },
  ]);
  assert.deepEqual(dotPrefixed.dynamicallyDiscovered, ['scripts/alpha.mjs']);
  assert.deepEqual(dotPrefixed.dynamicallyDiscoveredBy, { 'scripts/alpha.mjs': ['tools/scan.mjs'] });
  assert.deepEqual(dotPrefixed.unreferenced, ['scripts/beta.py']);

  // Bare single-segment mirror of the dotSlash case: `lib/*` in a scripts/ consumer's
  // comment about a foreign staged tree (`{run-agent.mjs, lib/*}`, the
  // check-safe-agent-runner.mjs shape) must not resolve to scripts/lib/ — the orphan
  // stays UNREFERENCED. Before the fix the resolve candidate minted it, and with it
  // every file under scripts/lib/.
  const bareLib = buildScriptCensus(['scripts/lib/orphan.mjs'], [
    { path: 'scripts/check-safe-agent-runner.mjs', text: '<stage>/tools/production/{run-agent.mjs, lib/*}' },
  ]);
  assert.deepEqual(bareLib.dynamicallyDiscovered, []);
  assert.deepEqual(bareLib.dynamicallyDiscoveredBy, {});
  assert.deepEqual(bareLib.referencedBy, {});
  assert.deepEqual(bareLib.unreferenced, ['scripts/lib/orphan.mjs']);

  // The genuine ./-anchored form from the same scripts/ consumer still discovers:
  // `./lib/*.mjs` resolves to scripts/lib/. Guards against dropping resolve wholesale.
  const dotSlashLib = buildScriptCensus(['scripts/lib/discovered.mjs', 'scripts/lib/other.py'], [
    { path: 'scripts/check-safe-agent-runner.mjs', text: "scan('./lib/*.mjs');" },
  ]);
  assert.deepEqual(dotSlashLib.dynamicallyDiscovered, ['scripts/lib/discovered.mjs']);
  assert.deepEqual(dotSlashLib.dynamicallyDiscoveredBy, {
    'scripts/lib/discovered.mjs': ['scripts/check-safe-agent-runner.mjs'],
  });
  assert.deepEqual(dotSlashLib.unreferenced, ['scripts/lib/other.py']);
});

test('script census flags a truly unreferenced script, with evidence for the kept ones', () => {
  const census = buildScriptCensus(['scripts/alpha.mjs', 'scripts/orphan.mjs'], [
    { path: 'package.json', text: 'node scripts/alpha.mjs' },
  ]);
  assert.equal(census.total, 2);
  assert.equal(census.referenced, 1);
  assert.equal(census.unreferencedCount, 1);
  assert.deepEqual(census.unreferenced, ['scripts/orphan.mjs']);
  assert.deepEqual(census.referencedBy, { 'scripts/alpha.mjs': ['package.json'] });
  assert.deepEqual(census.dynamicallyDiscovered, []);
  assert.deepEqual(census.dynamicallyDiscoveredBy, {});
});

test('a script never counts as its own consumer, by name or by glob', () => {
  // Only self mentions anything: itself by name and by glob. Self is skipped as its own consumer,
  // so it stays unreferenced — but self's `scripts/**` glob dynamically discovers sibling.
  const selfOnly = buildScriptCensus(['scripts/self.mjs', 'scripts/sibling.mjs'], [
    { path: 'scripts/self.mjs', text: "see scripts/self.mjs; scan('scripts/**');" },
  ]);
  assert.deepEqual(selfOnly.unreferenced, ['scripts/self.mjs']);
  assert.deepEqual(selfOnly.referencedBy, {});
  assert.deepEqual(selfOnly.dynamicallyDiscovered, ['scripts/sibling.mjs']);
  assert.deepEqual(selfOnly.dynamicallyDiscoveredBy, { 'scripts/sibling.mjs': ['scripts/self.mjs'] });

  // The same glob from a different consumer (scan.mjs at the repo root) is legitimate evidence:
  // it covers the whole scripts/ prefix, so it dynamically discovers sibling — and self too,
  // since the exclusion only stops a file counting as its OWN consumer, never another's.
  const withScanner = buildScriptCensus(['scripts/self.mjs', 'scripts/sibling.mjs'], [
    { path: 'scripts/self.mjs', text: "see scripts/self.mjs; scan('scripts/**');" },
    { path: 'scan.mjs', text: "scan('scripts/**');" },
  ]);
  assert.deepEqual(withScanner.unreferenced, []);
  assert.deepEqual(withScanner.referencedBy, {});
  assert.deepEqual(withScanner.dynamicallyDiscovered, ['scripts/self.mjs', 'scripts/sibling.mjs']);
  assert.deepEqual(withScanner.dynamicallyDiscoveredBy, {
    'scripts/self.mjs': ['scan.mjs'],
    'scripts/sibling.mjs': ['scan.mjs', 'scripts/self.mjs'],
  });
});

test("the census collector excludes its own three files as consumers but keeps them in the universe", (t) => {
  const root = mkdtempSync(join(tmpdir(), 'sf-gate-census-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  put('package.json', JSON.stringify({
    scripts: {
      'check:fixture': 'node scripts/keeper.mjs && node scripts/lib/ciGateGraph.mjs && node scripts/check-gate-reachability.mjs',
    },
  }));
  put('scripts/keeper.mjs', '// keeper fixture\n');
  put('scripts/lib/ciGateGraph.mjs', '// mentions scripts/only-by-census-owner.mjs\n');
  put('scripts/check-gate-reachability.mjs', '// mentions scripts/also-only-by-census-owner.mjs\n');
  put('scripts/only-by-census-owner.mjs', '// orphan fixture\n');
  put('scripts/also-only-by-census-owner.mjs', '// orphan fixture\n');
  // The contract test file itself is a census consumer whose fixture literals
  // (`scripts/*`, `scripts/**`, a named orphan) would otherwise mint evidence for every
  // file it describes. It must be excluded too: if it leaves CENSUS_SELF_PATHS this
  // fixture's orphan is evidenced (by name and by glob) and the assertions below fail.
  put(
    'test/gate-reachability-contract.test.mjs',
    "// fixture literals: scripts/only-by-contract.mjs\nscan('scripts/*');\nscan('scripts/**');\n",
  );
  put('scripts/only-by-contract.mjs', '// orphan fixture\n');

  const census = collectScriptCensus(root);
  assert.equal(census.total, 6);
  assert.equal(census.referenced, 3);
  assert.deepEqual(census.unreferenced, [
    'scripts/also-only-by-census-owner.mjs',
    'scripts/only-by-census-owner.mjs',
    'scripts/only-by-contract.mjs',
  ]);
  assert.deepEqual(census.referencedBy, {
    'scripts/check-gate-reachability.mjs': ['package.json'],
    'scripts/keeper.mjs': ['package.json'],
    'scripts/lib/ciGateGraph.mjs': ['package.json'],
  });
  assert.deepEqual(census.dynamicallyDiscovered, []);
});

test('script census collector walks .github workflows and Python segmented consumers', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'sf-gate-census-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  put('package.json', JSON.stringify({ scripts: {} }));
  put('.github/workflows/ci.yml', 'jobs:\n  run: node scripts/workflow-only.mjs\n');
  put('scripts/workflow-only.mjs', '// workflow fixture\n');
  put('scripts/nested/py-target.mjs', '// python fixture target\n');
  put(
    'scripts/capture-fixture.py',
    'validator = subprocess.run([shutil.which("node") or "node", str(ROOT / "scripts" / "nested" / "py-target.mjs")], capture_output=True)\n',
  );

  const census = collectScriptCensus(root);
  assert.equal(census.total, 3);
  assert.equal(census.referenced, 2);
  assert.deepEqual(census.unreferenced, ['scripts/capture-fixture.py']);
  assert.deepEqual(census.referencedBy, {
    'scripts/workflow-only.mjs': ['.github/workflows/ci.yml'],
    'scripts/nested/py-target.mjs': ['scripts/capture-fixture.py'],
  });
  assert.deepEqual(census.dynamicallyDiscovered, []);
});

