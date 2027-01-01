import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assignmentsFor, availableAssignments, sharedChecks, lintJobs, parallelBatches, parseBriefFiles } from '../plans/first-hour/fh2-status.mjs';
import { jobTagLanded, landedTagsFromSubjects } from '../scripts/lib/landingDeletes.mjs';

test('a group shares one check, orders producers and releases completed files without losing revert history', () => {
  const part = (id, dependsOn = []) => ({ id, dependsOn, files: ['src/' + id + '.js', 'test/live.test.mjs'] });
  const group = (id, ...parts) => ({ id, parts, direction: 'Fly out', scope: 'foundation' });
  const plan = {
    assignments: [group('exit', 'b', 'a', 'c'), group('flight', 'd')],
    briefs: [part('a'), part('b', ['a']), part('c'), part('d', ['b']), part('legacy')],
  };
  const work = assignmentsFor(plan, new Set(['legacy']));
  assert.deepEqual(work[0].pending.map(p => p.id), ['a', 'b', 'c']);
  assert.deepEqual(work[1].dependsOn, ['exit']);
  assert.deepEqual(sharedChecks(work, () => true).tests, ['test/live.test.mjs']);
  const { ready, blocked } = availableAssignments(work, ['src/A.js']);
  assert.deepEqual(ready.map(g => g.pending.map(p => p.id)), [['c']]);
  assert.deepEqual(blocked.map(p => p.part), ['a', 'b', 'd']);
  const after = assignmentsFor(plan, new Set(['a', 'b']));
  assert.deepEqual(after[0].files, ['src/c.js', 'test/live.test.mjs']);
  assert.deepEqual(after[1].dependsOn, []);
  assert.equal(after[2].id, 'legacy');
  assert.equal(after[2].pending.length, 1);
  plan.assignments.push(group('bad', 'b'));
  assert.throws(() => assignmentsFor(plan), /belongs/);
  plan.assignments.pop();
  plan.briefs[0].dependsOn = ['d'];
  assert.throws(() => assignmentsFor(plan), /cycle/);
});

test('mixed assignments keep parked work searchable without giving it a say in foundation dispatch', () => {
  const row = (id, priority, dependsOn = []) => ({ id, title: id, priority, files: [id + '.js'], dependsOn });
  const plan = {
    briefs: [row('engine', 99), row('sale', 97), row('round35', 100, ['station']), row('station', 1)],
    assignments: [
      { id: 'swing', scope: 'foundation', direction: 'engine and round35', parts: ['engine', 'sale', 'round35'] },
      { id: 'world', scope: 'later', direction: 'more places', parts: ['station'] },
    ],
  };
  const groups = assignmentsFor(plan);
  const active = groups.filter(g => g.scope !== 'later');
  assert.deepEqual(active.map(g => g.id), ['swing']);
  assert.deepEqual(active[0].files, ['engine.js']);
  assert.deepEqual(active[0].dependsOn, []);
  assert.doesNotMatch(active[0].title, /round35/);
  assert.deepEqual(groups.filter(g => g.scope === 'later').flatMap(g => g.members), ['sale', 'round35', 'station']);
  plan.briefs[0].dependsOn = ['round35'];
  assert.throws(() => assignmentsFor(plan), /needs deferred work/);
});

test('parallel work respects predecessors, Windows path aliases, directory ownership and dirty dependencies', () => {
  const job = (id, files, dependsOn = []) => ({ id, files, dependsOn });
  const open = [
    job('actor', ['src/actor']), job('same', ['src\\Actor\\model.js']), job('other', ['src/actors.js']),
    job('child', ['src/a.js'], ['actor']), job('busy', ['src/b.js']), job('blocked', ['src/c.js'], ['busy']),
    job('manual', []), job('group', ['src/*.js']),
  ];
  const { batches, blocked } = parallelBatches(open, ['src/B.js'], 2);
  assert.deepEqual(batches, [['actor', 'other'], ['same', 'child']]);
  assert.deepEqual(blocked.map(j => [j.id, j.reason]), [
    ['busy', 'dirty'], ['manual', 'scope'], ['group', 'scope'], ['blocked', 'dependency'],
  ]);
  assert.equal(parallelBatches(open.slice(0, 4), [], 1).batches.length, 4);
  assert.throws(() => parallelBatches(open, [], 0), /positive integer/);
});

test('parallel work puts the first playable wave and its highest impact first without jumping prerequisites', () => {
  const job = (id, wave, playerValue, dependsOn = []) => ({ id, files: [id + '.js'], wave, playerValue, dependsOn });
  const open = [
    job('credits', 4, 5), job('paint', 1, 2), job('launch', 1, 5, ['worker']),
    job('berth', 1, 5), job('worker', 1, 5),
  ];
  assert.deepEqual(parallelBatches(open, [], 2).batches, [
    ['berth', 'worker'], ['launch', 'paint'], ['credits'],
  ]);
  assert.equal(open[0].id, 'credits');
});

const briefs = {
  'briefs/clean.md': '- **Files:** src/clean.js. **Lane:** sim\n',
  'briefs/no-bench.md': '- **Files:** src/no-bench.js. **Lane:** sim\n',
  'briefs/half-bench.md': '- **Files:** src/half.js. **Lane:** render\n',
  'briefs/ghost.md': '- **Files:** src/ghost.js. **Lane:** screens\n',
  'briefs/omits.md': '- **Files:** `src/kept.js`, `src/dropped.js`, `test/fixtures`. Read only: `src/read-only.js`. **Lane:** sim\n',
  'briefs/plain.md': '# A brief with no files line\n\nJust prose.\n',
  'briefs/pr-a.md': '- **Files:** src/pr-a.js. **Lane:** sim\n',
  'briefs/pr-b.md': '- **Files:** src/pr-b.js. **Lane:** sim\n',
  'briefs/pr-grid.md': '- **Files:** src/pr-grid.js. **Lane:** sim\n',
  'briefs/pr-core.md': '- **Files:** src/pr-core.js. **Lane:** sim\n',
  'briefs/plain-job.md': '- **Files:** src/plain-job.js. **Lane:** screens\n',
};
const readBrief = (p) => briefs[p] ?? null;

const job = (over) => ({
  id: 'fh2-fixture', title: 'fixture', area: 'engine-sim', side: 'backend', kind: 'build',
  brief: 'briefs/clean.md', lane: 'sim', seat: 'lane', files: ['src/clean.js'],
  dependsOn: [], budgetMin: 60, wave: 0, playerValue: 1, risk: 1, ...over,
});

const fixture = [
  job({ id: 'fh2-perf-clean-piece', lane: 'sim', kind: 'rebuild', perfStage: 2, bench: { cmd: 'node bench.mjs', row: 'sim step', target: 'falls' } }),
  job({ id: 'fh2-fix-no-bench', kind: 'fix', perfStage: 3, brief: 'briefs/no-bench.md', files: ['src/no-bench.js'] }),
  job({ id: 'fh2-render-half-bench', lane: 'render', kind: 'rebuild', perfStage: 4, bench: { cmd: 'node bench.mjs' }, brief: 'briefs/half-bench.md', files: ['src/half.js'] }),
  job({ id: 'fh2-needs-ghost', lane: 'screens', brief: 'briefs/ghost.md', files: ['src/ghost.js'], dependsOn: ['fh2-ghost-job'] }),
  job({ id: 'fh2-omits-file', brief: 'briefs/omits.md', files: ['src/kept.js', 'test/fixtures/x.json'] }),
  job({ id: 'fh2-no-brief', brief: 'briefs/absent.md', files: ['src/clean.js'] }),
  job({ id: 'fh2-plain-brief', brief: 'briefs/plain.md', files: ['src/clean.js'] }),
  job({ id: 'fh2-land-pr999-a', title: 'Widge lands from PR 999', brief: 'briefs/pr-a.md', files: ['src/pr-a.js'] }),
  job({ id: 'fh2-land-pr999-b', title: 'Widget lands from PR 999', brief: 'briefs/pr-b.md', files: ['src/pr-b.js'] }),
  job({ id: 'fh2-land-pr998-grid', title: 'grid lands first from PR 998', brief: 'briefs/pr-grid.md', files: ['src/pr-grid.js'] }),
  job({ id: 'fh2-land-pr998-core', title: 'core lands from PR 998', brief: 'briefs/pr-core.md', files: ['src/pr-core.js'], dependsOn: ['fh2-land-pr998-grid'] }),
  job({ id: 'fh2-plain-rebuild', kind: 'rebuild', brief: 'briefs/plain-job.md', files: ['src/plain-job.js'] }),
];

test('lint lists every defect once and nothing clean', () => {
  const findings = lintJobs(fixture, readBrief);
  const byRule = {};
  for (const f of findings) byRule[f.rule] = (byRule[f.rule] || 0) + 1;
  assert.deepEqual(byRule, {
    'bench-missing': 2,
    'depends-unknown': 1,
    'brief-file-omitted': 1,
    'brief-missing': 1,
    'brief-files-line-missing': 1,
    'duplicate-pr': 1,
  });
  const flagged = new Set(findings.map((f) => f.job));
  for (const clean of ['fh2-perf-clean-piece', 'fh2-land-pr998-grid', 'fh2-land-pr998-core', 'fh2-plain-rebuild']) {
    assert.equal(flagged.has(clean), false, `${clean} must not be flagged`);
  }
  const omitted = findings.find((f) => f.rule === 'brief-file-omitted');
  assert.match(omitted.detail, /src\/dropped\.js/);
  const halfBench = findings.find((f) => f.job === 'fh2-render-half-bench');
  assert.match(halfBench.detail, /missing: row, target/);
});

test('lint names a craft field the packet could not print', () => {
  const findings = lintJobs([job({ id: 'good', craft: { moment: 'It swings.', level: 'any' } }), job({ id: 'bad', craft: { moment: ' ' } })], readBrief);
  assert.deepEqual(findings, [{ rule: 'craft-invalid', job: 'bad', detail: 'craft.moment must be text or a list of texts' }]);
});

test('parseBriefFiles stops at Lane and at Read only', () => {
  assert.deepEqual(parseBriefFiles(briefs['briefs/omits.md']), ['src/kept.js', 'src/dropped.js', 'test/fixtures']);
  assert.equal(parseBriefFiles(briefs['briefs/plain.md']), null);
});

test('a revert subject subtracts the landing until a re-landing', () => {
  const landed = landedTagsFromSubjects([
    'Revert "Widge lands [fh2:fh2-x]"',
    'Widge lands [fh2:fh2-x]',
    'Other work [fh2:fh2-y]',
    'Untagged subject',
  ]);
  assert.equal(jobTagLanded({ id: 'fh2-x' }, landed), false);
  assert.equal(jobTagLanded({ id: 'fh2-y' }, landed), true);
  assert.equal(jobTagLanded({ id: 'fh2-y' }, landedTagsFromSubjects(['Other [fh2:y]'])), true);

  const relanded = landedTagsFromSubjects([
    'Widge lands again [fh2:fh2-x]',
    'Revert "Widge lands [fh2:fh2-x]"',
    'Widge lands [fh2:fh2-x]',
  ]);
  assert.equal(jobTagLanded({ id: 'fh2-x' }, relanded), true);
});

test('lint rejects an open row whose delete entry is already absent at HEAD', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fh2-lint-absent-'));
  try {
    mkdirSync(join(dir, 'briefs'));
    writeFileSync(join(dir, 'briefs', 'clean.md'), briefs['briefs/clean.md']);
    const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'plans', 'first-hour', 'fh2-status.mjs');
    const jobsPath = join(dir, 'fh2-jobs.json');
    const run = (rows) => {
      writeFileSync(jobsPath, JSON.stringify(rows, null, 2));
      return spawnSync(process.execPath, [script, '--lint', `--jobs=${jobsPath}`], { encoding: 'utf8', windowsHide: true });
    };
    const absentPath = job({ id: 'fh2-open-absent-path', deletes: ['src/this-path-is-absent-at-head.js'] });
    const bad = run([absentPath]);
    assert.equal(bad.status, 1, bad.stdout + bad.stderr);
    assert.match(bad.stdout, /delete-already-absent/);
    assert.match(bad.stdout, /src\/this-path-is-absent-at-head\.js/);

    const absentSymbol = job({ id: 'fh2-open-absent-symbol', deletes: ['package.json:function noSuchExportedSymbolAtHead'] });
    const badSymbol = run([absentSymbol]);
    assert.equal(badSymbol.status, 1, badSymbol.stdout + badSymbol.stderr);
    assert.match(badSymbol.stdout, /delete-already-absent/);

    const present = job({ id: 'fh2-open-present', deletes: ['package.json:name'] });
    const ok = run([present]);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /0 findings/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the CLI lints a fixture jobs file and exits 1, then 0 when clean', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fh2-lint-'));
  try {
    mkdirSync(join(dir, 'briefs'));
    writeFileSync(join(dir, 'briefs', 'clean.md'), briefs['briefs/clean.md']);
    writeFileSync(join(dir, 'briefs', 'no-bench.md'), briefs['briefs/no-bench.md']);
    const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'plans', 'first-hour', 'fh2-status.mjs');
    const run = (jobs) => {
      const jobsPath = join(dir, 'fh2-jobs.json');
      writeFileSync(jobsPath, JSON.stringify(jobs, null, 2));
      return spawnSync(process.execPath, [script, '--lint', `--jobs=${jobsPath}`], { encoding: 'utf8' });
    };
    const clean = job({ id: 'fh2-perf-clean-piece', kind: 'rebuild', perfStage: 2, bench: { cmd: 'c', row: 'r', target: 't' } });
    const ok = run([clean]);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /0 findings/);

    const dirty = run([clean, job({ id: 'fh2-fix-no-bench', kind: 'fix', perfStage: 3, brief: 'briefs/no-bench.md', files: ['src/no-bench.js'] })]);
    assert.equal(dirty.status, 1, dirty.stdout + dirty.stderr);
    assert.match(dirty.stdout, /bench-missing/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
