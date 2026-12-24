import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  createLandingChecker, deleteSyntaxProblem, findTestTodos, jobTagLanded, landedTagsFromSubjects, parseDelete,
} from '../scripts/lib/landingDeletes.mjs';
import {
  jobForPacket, lintJobs, packetKeysForJob, packetTextForJob, parallelBatches, readFoundationJobs, reservations, retirePacketPaths,
} from '../plans/first-hour/fh2-status.mjs';
import { deletesStage } from '../scripts/fleet/gate.mjs';
import { callersOf } from '../scripts/fleet/fnd-packet.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function tempRepo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'fnd-gate-10-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', [
    '-c', 'user.name=Gate Test', '-c', 'user.email=gate@example.invalid',
    '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args,
  ], { cwd: dir, encoding: 'utf8', windowsHide: true }).trim();
  git('init', '--quiet', '--template=');
  git('config', 'core.autocrlf', 'false');
  const write = (path, content) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  };
  const commit = (message, paths) => {
    git('add', '--', ...paths);
    git('commit', '--quiet', '-m', message, '--', ...paths);
    return git('rev-parse', 'HEAD');
  };
  return { dir, git, write, commit };
}

test('a tagged job whose deleted file or symbol survives reads claimed, not landed', (t) => {
  const f = tempRepo(t);
  f.write('src/dead.js', 'export const dead = 1;\n');
  f.write('src/keep.js', 'export function oldGuard() {}\nexport function keepMe() {}\n');
  const first = f.commit('Land the widget [fh2:fh2-test-delete]', ['src/dead.js', 'src/keep.js']);
  const job = { id: 'fh2-test-delete', deletes: ['src/dead.js', 'src/keep.js:function oldGuard'] };

  const surviving = createLandingChecker({
    root: f.dir, ref: first, landedTags: landedTagsFromSubjects(['Land the widget [fh2:fh2-test-delete]']),
  });
  const open = surviving.status(job);
  assert.equal(open.claimed, true);
  assert.equal(open.landed, false);
  assert.equal(open.state, 'claimed-not-landed');
  assert.match(open.text, /^claimed, not landed:/);
  assert.deepEqual(open.survivingDeletes, ['src/dead.js', 'src/keep.js:function oldGuard']);

  rmSync(join(f.dir, 'src/dead.js'));
  f.write('src/keep.js', 'export function keepMe() {}\n');
  const second = f.commit('Delete the old path and guard [fh2:fh2-test-delete]', ['src/dead.js', 'src/keep.js']);
  const gone = createLandingChecker({
    root: f.dir, ref: second,
    landedTags: landedTagsFromSubjects(['Delete the old path and guard [fh2:fh2-test-delete]', 'Land the widget [fh2:fh2-test-delete]']),
  });
  const landed = gone.status(job);
  assert.equal(landed.landed, true);
  assert.equal(landed.state, 'landed');
  assert.deepEqual(landed.survivingDeletes, []);
  assert.equal(f.git('rev-parse', '--verify', `${second}^{commit}`), second);
});

test('a deleted symbol is survived while the file still contains it and absent after removal', (t) => {
  const f = tempRepo(t);
  f.write('src/guard.js', 'export function installUnreadyDrawGuard(renderer) {}\n');
  const first = f.commit('Keep guard [FND:GATE-10]', ['src/guard.js']);
  const tags = landedTagsFromSubjects(['Keep guard [FND:GATE-10]']);
  assert.equal(jobTagLanded({ id: 'GATE-10' }, tags), true);
  const job = { id: 'GATE-10', deletes: ['src/guard.js:function installUnreadyDrawGuard'] };
  assert.deepEqual(parseDelete(job.deletes[0]), {
    raw: 'src/guard.js:function installUnreadyDrawGuard',
    path: 'src/guard.js', symbol: 'function installUnreadyDrawGuard',
  });
  const live = createLandingChecker({ root: f.dir, ref: first, landedTags: tags }).status(job);
  assert.equal(live.landed, false);
  assert.deepEqual(live.survivingDeletes, ['src/guard.js:function installUnreadyDrawGuard']);

  f.write('src/guard.js', 'export function drawDirect() {}\n');
  const second = f.commit('Remove the guard [FND:GATE-10]', ['src/guard.js']);
  const clean = createLandingChecker({
    root: f.dir, ref: second, landedTags: landedTagsFromSubjects(['Remove the guard [FND:GATE-10]', 'Keep guard [FND:GATE-10]']),
  }).status(job);
  assert.equal(clean.landed, true);
});

test('a reverted tag reads open until a later re-landing', () => {
  const reverted = landedTagsFromSubjects([
    'Revert "Land the widget [fh2:fh2-test-delete]"',
    'Land the widget [fh2:fh2-test-delete]',
  ]);
  assert.equal(jobTagLanded({ id: 'fh2-test-delete' }, reverted), false);
  const relanded = landedTagsFromSubjects([
    'Land the widget again [fh2:fh2-test-delete]',
    'Revert "Land the widget [fh2:fh2-test-delete]"',
    'Land the widget [fh2:fh2-test-delete]',
  ]);
  assert.equal(jobTagLanded({ id: 'fh2-test-delete' }, relanded), true);
});

test('the gate resolves registered bare packet tags and checks each symbol only in its own file', async t => {
  const f = tempRepo(t);
  const job = { id: 'LOAD-5B', tagAliases: ['FND:LOAD-5B', 'LOAD-5B'],
    deletes: ['src/keep.js:legacy', 'src/other.js:unrelated'] };
  f.write('plans/first-hour/fh2-jobs.json', JSON.stringify({ briefs: [job] }));
  f.write('src/keep.js', 'const unrelated = 1;\n');
  f.write('src/other.js', 'const legacy = 2;\n');
  const commit = f.commit('Record one timeout [LOAD-5B] [ignored]', [
    'plans/first-hour/fh2-jobs.json', 'src/keep.js', 'src/other.js',
  ]);
  const result = await deletesStage({ root: f.dir, commit, base: null, deadline: Date.now() + 30000 });
  assert.deepEqual(result.verified.map(row => row.id), [job.id]);
  const tags = landedTagsFromSubjects(['Revert "Timeout [FND:LOAD-5B]"', 'Timeout [LOAD-5B]'], [job]);
  assert.equal(jobTagLanded(job, tags), false);
  f.write('src/keep.js', 'const legacy = 1;\n');
  const bad = f.commit('Restore old path [LOAD-5B]', ['src/keep.js']);
  await assert.rejects(() => deletesStage({ root: f.dir, commit: bad, base: commit, deadline: Date.now() + 30000 }),
    /src\/keep.js:legacy/);
});

test('the shared work list provides lintable inline packets and serializes replay writers', () => {
  const jobs = readFoundationJobs();
  assert.deepEqual(lintJobs(jobs, () => null), []);
  const tags = landedTagsFromSubjects(['Base [FND:FND-W1-gate-base]', 'Floors [FND:W1-replay-floors]'], jobs);
  assert.deepEqual([...tags], ['GATE-1', 'GATE-2']);
  const writers = jobs.filter(j => j.movesReplays && !j.absorbedInto);
  assert.ok(writers.length > 1);
  assert.ok(writers.every(j => reservations(j).includes('replays')));
  const rows = writers.slice(0, 2).map(j => ({ ...j, files: [j.id + '.js'], dependsOn: [], serialOn: [] }));
  assert.equal(parallelBatches(rows, []).batches.length, 2);
});

test('a line-range or prose delete is a lint error', () => {
  const briefs = { 'briefs/clean.md': '- **Files:** src/a.js. **Lane:** render\n' };
  const base = {
    id: 'fh2-bad-delete', title: 'bad delete', brief: 'briefs/clean.md', files: ['src/a.js'],
    lane: 'render', kind: 'delete',
  };
  const jobs = [
    { ...base, id: 'fh2-line-range', deletes: ['src/a.js:12-30'] },
    { ...base, id: 'fh2-single-line', deletes: ['src/a.js:12'] },
    { ...base, id: 'fh2-prose', deletes: ['src/a.js:remove the old guard and its callers'] },
    { ...base, id: 'fh2-good', deletes: ['src/a.js:function oldGuard', 'src/dead.js'] },
    { ...base, id: 'fh2-bad-ratchet', ratchets: [''] },
  ];
  const findings = lintJobs(jobs, (p) => briefs[p] ?? null);
  const rules = (id) => findings.filter((f) => f.job === id).map((f) => f.rule);
  assert.deepEqual(rules('fh2-line-range'), ['delete-line-range']);
  assert.deepEqual(rules('fh2-single-line'), ['delete-line-range']);
  assert.deepEqual(rules('fh2-prose'), ['delete-prose']);
  assert.deepEqual(rules('fh2-good'), []);
  assert.deepEqual(rules('fh2-bad-ratchet'), ['ratchet-invalid']);
  assert.equal(deleteSyntaxProblem('src/a.js:12-30').rule, 'delete-line-range');

  const dir = mkdtempSync(join(tmpdir(), 'fh2-delete-lint-'));
  try {
    mkdirSync(join(dir, 'briefs'));
    writeFileSync(join(dir, 'briefs', 'clean.md'), briefs['briefs/clean.md']);
    const jobsPath = join(dir, 'fh2-jobs.json');
    writeFileSync(jobsPath, JSON.stringify(jobs.slice(0, 3), null, 2));
    const script = join(ROOT, 'plans', 'first-hour', 'fh2-status.mjs');
    const run = spawnSync(process.execPath, [script, '--lint', `--jobs=${jobsPath}`], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stdout, /delete-line-range/);
    assert.match(run.stdout, /delete-prose/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a todo naming a tagged job fails the gate deletes stage', async (t) => {
  const withTestTodo = tempRepo(t);
  withTestTodo.write('plans/first-hour/fh2-jobs.json', JSON.stringify({
    assignments: [], briefs: [{ id: 'fh2-todo-job', title: 'todo job', deletes: ['src/gone.js'] }],
  }, null, 2));
  // Split the fixture text in source so the scanner over this committed test tree cannot match it.
  const testTodoText = 'fh2-todo' + '-job: old guard still wired';
  withTestTodo.write('test/example.test.mjs', [
    "import test from 'node:test';",
    `test('the old path returns', { todo: ${JSON.stringify(testTodoText)} }, () => {});`,
    '',
  ].join('\n'));
  const todoCommit = withTestTodo.commit(
    'Land the widget [fh2:fh2-todo-job]', ['plans/first-hour/fh2-jobs.json', 'test/example.test.mjs'],
  );
  await assert.rejects(
    () => deletesStage({ root: withTestTodo.dir, commit: todoCommit, base: null, deadline: Date.now() + 30000 }),
    (error) => /todo/i.test(error.message) && /fh2-todo-job/.test(error.message),
  );

  const withManifestTodo = tempRepo(t);
  withManifestTodo.write('plans/first-hour/fh2-jobs.json', JSON.stringify({
    assignments: [], briefs: [{ id: 'GATE-10', title: 'todo job', deletes: ['src/gone.js'] }],
  }, null, 2));
  const manifestTodoText = 'GATE' + '-10 waits for the settled reload';
  withManifestTodo.write('design/program/engine/replays/manifest.json', JSON.stringify({
    schema: 'spaceface.replayManifest.v1',
    replays: [{ id: 'adv-47a', todo: manifestTodoText }],
  }, null, 2));
  const manifestCommit = withManifestTodo.commit(
    'Land GATE-10 [FND:GATE-10]', ['plans/first-hour/fh2-jobs.json', 'design/program/engine/replays/manifest.json'],
  );
  await assert.rejects(
    () => deletesStage({ root: withManifestTodo.dir, commit: manifestCommit, base: null, deadline: Date.now() + 30000 }),
    (error) => /manifest todo/i.test(error.message) && /GATE-10/.test(error.message),
  );

  const clean = tempRepo(t);
  clean.write('plans/first-hour/fh2-jobs.json', JSON.stringify({
    assignments: [], briefs: [{ id: 'fh2-clean-job', title: 'clean job', deletes: ['src/gone.js'] }],
  }, null, 2));
  clean.write('src/kept.js', 'export const kept = 1;\n');
  const cleanCommit = clean.commit('Land the clean job [fh2:fh2-clean-job]', ['plans/first-hour/fh2-jobs.json', 'src/kept.js']);
  const result = await deletesStage({ root: clean.dir, commit: cleanCommit, base: null, deadline: Date.now() + 30000 });
  assert.equal(result.verified.length, 1);
  assert.equal(result.verified[0].id, 'fh2-clean-job');
  assert.equal(result.verified[0].landed, true);
  assert.equal(result.todos, 0);

  const surviving = tempRepo(t);
  surviving.write('plans/first-hour/fh2-jobs.json', JSON.stringify({
    assignments: [], briefs: [{ id: 'fh2-clean-job', title: 'clean job', deletes: ['src/still-here.js'] }],
  }, null, 2));
  surviving.write('src/still-here.js', 'export const still = 1;\n');
  const survivingCommit = surviving.commit(
    'Land the widget [fh2:fh2-clean-job]', ['plans/first-hour/fh2-jobs.json', 'src/still-here.js'],
  );
  await assert.rejects(
    () => deletesStage({ root: surviving.dir, commit: survivingCommit, base: null, deadline: Date.now() + 30000 }),
    /deletions survive: src\/still-here\.js/,
  );
});

test('the todo scanner does not report this test file\'s own fixture strings', (t) => {
  const f = tempRepo(t);
  f.write('test/fh2-status-deletes.test.mjs', readFileSync(fileURLToPath(import.meta.url), 'utf8'));
  const commit = f.commit('Commit the delete fixtures', ['test/fh2-status-deletes.test.mjs']);
  assert.deepEqual(findTestTodos({ root: f.dir, commit, deadline: Date.now() + 30000 }), []);
});

test('a job whose ratchet names an absent row fails while any entry in entries survives', async (t) => {
  const f = tempRepo(t);
  f.write('plans/first-hour/fh2-jobs.json', JSON.stringify({
    assignments: [],
    briefs: [{ id: 'fh2-absent-row-job', title: 'absent row job', ratchets: ['gate5-cleanup'] }],
  }, null, 2));
  f.write('scripts/engine/ratchets.json', JSON.stringify({
    rows: {
      'gate5-cleanup': { kind: 'absent', entries: ['src/legacy.js', 'src/keep.js:OLD_SYMBOL'] },
    },
  }, null, 2));
  f.write('src/legacy.js', 'export const legacy = 1;\n');
  f.write('src/keep.js', 'export const OLD_SYMBOL = 1;\nexport const KEPT = 2;\n');
  const claimed = f.commit('Land the absent-row job [fh2:fh2-absent-row-job]', [
    'plans/first-hour/fh2-jobs.json', 'scripts/engine/ratchets.json', 'src/legacy.js', 'src/keep.js',
  ]);
  await assert.rejects(
    () => deletesStage({ root: f.dir, commit: claimed, base: null, deadline: Date.now() + 30000 }),
    (error) => /gate5-cleanup/.test(error.message)
      && /src\/legacy\.js/.test(error.message) && /src\/keep\.js:OLD_SYMBOL/.test(error.message),
  );

  rmSync(join(f.dir, 'src/legacy.js'));
  f.write('src/keep.js', 'export const KEPT = 2;\n');
  const cleaned = f.commit('Remove the ratchet entries [fh2:fh2-absent-row-job]', ['src/legacy.js', 'src/keep.js']);
  const landed = await deletesStage({ root: f.dir, commit: cleaned, base: null, deadline: Date.now() + 30000 });
  assert.equal(landed.verified.length, 1);
  assert.equal(landed.verified[0].id, 'fh2-absent-row-job');
  assert.equal(landed.verified[0].landed, true);
});

test('the gate fails a landed FND tag that names no row while legacy fh2 tags stay notes', async (t) => {
  const unknown = tempRepo(t);
  unknown.write('plans/first-hour/fh2-jobs.json', JSON.stringify({ assignments: [], briefs: [] }, null, 2));
  const unknownCommit = unknown.commit('Land the phantom [FND:NO-SUCH-404]', ['plans/first-hour/fh2-jobs.json']);
  await assert.rejects(
    () => deletesStage({ root: unknown.dir, commit: unknownCommit, base: null, deadline: Date.now() + 30000 }),
    (error) => /FND:NO-SUCH-404/.test(error.message) && /names no row/.test(error.message),
  );

  const legacy = tempRepo(t);
  legacy.write('plans/first-hour/fh2-jobs.json', JSON.stringify({ assignments: [], briefs: [] }, null, 2));
  const legacyCommit = legacy.commit('Legacy cleanup [fh2:x-orphan-triage]', ['plans/first-hour/fh2-jobs.json']);
  const result = await deletesStage({ root: legacy.dir, commit: legacyCommit, base: null, deadline: Date.now() + 30000 });
  assert.ok(result.unmatchedTags.includes('x-orphan-triage'));
});

test('committed blob checks preserve binary boundaries, shared content and absent files', (t) => {
  const f = tempRepo(t);
  f.write('src/a.js', '// café\0legacy');
  f.write('src/b.js', '// café\0legacy');
  f.write('src/c.js', 'fresh');
  const ref = f.commit('[FND:PACK]', ['src/a.js', 'src/b.js', 'src/c.js']);
  f.write('src/a.js', 'fresh');
  const job = { id: 'fh2-PACK', deletes: ['src/a.js:legacy', 'src/b.js:fresh', 'src/c.js:fresh', 'src/d.js:legacy'] };
  const checker = createLandingChecker({ root: f.dir, ref, landedTags: ['PACK'], jobs: [job] });
  assert.deepEqual(checker.status(job).survivingDeletes, ['src/a.js:legacy', 'src/c.js:fresh']);
});

test('a directory does not inherit a symbol from a file below it', (t) => {
  const f = tempRepo(t);
  f.write('src/folder/kept.js', 'export const legacy = 1;\n');
  const commit = f.commit('Keep the folder [FND:DIR-TEST]', ['src/folder/kept.js']);
  const job = { id: 'DIR-TEST', deletes: ['src/folder:legacy'] };
  const tags = landedTagsFromSubjects(['Keep the folder [FND:DIR-TEST]'], [job]);
  let checker;
  assert.doesNotThrow(() => {
    checker = createLandingChecker({ root: f.dir, ref: commit, landedTags: tags, jobs: [job] });
  });
  const state = checker.status(job);
  assert.equal(state.entries[0].state, 'absent');
  assert.equal(state.landed, true);
});

test('fnd-packet callersOf reports an invalid delete instead of throwing', () => {
  assert.deepEqual(callersOf('src/a.js:12-30'), { del: 'src/a.js:12-30', files: [], note: 'invalid delete' });
  assert.deepEqual(callersOf('not a path'), { del: 'not a path', files: [], note: 'invalid delete' });
});

test('the five backfilled rows read open at HEAD and the open work list is lint-clean', () => {
  const plan = JSON.parse(readFileSync(join(ROOT, 'plans', 'first-hour', 'fh2-jobs.json'), 'utf8'));
  const subjects = execFileSync('git', ['log', '--since=2026-11-25', '--format=%s'], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 256 << 20,
  });
  const checker = createLandingChecker({
    root: ROOT, ref: 'HEAD', landedTags: landedTagsFromSubjects(subjects.split(/\r?\n/)), jobs: plan.briefs,
  });
  const expected = {
    'fh2-engine-render-draw-guards-delete': [
      'src/render/pipelineReadiness.js:function installUnreadyDrawGuard', 'src/render/leanDrawProof.js',
    ],
    'fh2-engine-render-worker-single-publish': [
      'src/runtime/combatDrawPacket.js', 'src/runtime/committedCombatFrame.js',
    ],
    'fh2-engine-render-facade-copy-delete': ['src/render/presentationWorld.js'],
    'fh2-engine-render-fence-delete': [
      'src/render/snapshotFence.js', 'src/render/presentationBindMemo.js', 'src/render/presentationPublisher.js',
    ],
    'fh2-engine-render-residency-fold': ['src/core/sectorEnterDefer.js'],
  };
  for (const [id, mustSurvive] of Object.entries(expected)) {
    const job = plan.briefs.find((row) => row.id === id);
    assert.ok(job, `${id} is missing from fh2-jobs.json`);
    assert.ok(Array.isArray(job.deletes) && job.deletes.length > 0, `${id} has no deletes backfilled`);
    const state = checker.status(job);
    assert.equal(state.state, 'claimed-not-landed', `${id} should read claimed, not landed: ${state.text}`);
    assert.equal(state.landed, false);
    for (const entry of mustSurvive) assert.ok(state.survivingDeletes.includes(entry), `${id} did not report ${entry} surviving`);
  }
  const script = join(ROOT, 'plans', 'first-hour', 'fh2-status.mjs');
  const parts = spawnSync(process.execPath, [script, '--parts', '--json'], { cwd: ROOT, encoding: 'utf8', windowsHide: true, maxBuffer: 64 << 20 });
  assert.equal(parts.status, 0, parts.stderr);
  const view = JSON.parse(parts.stdout);
  for (const id of Object.keys(expected)) assert.ok(view.open.includes(id), `${id} reads landed in --parts --json`);
  for (const row of view.claimedNotLanded.filter(r => expected[r.id] && !r.id.endsWith('-fence-delete'))) {
    assert.ok(plan.briefs.some(p => p.domain && p.id === row.supersededBy), `Missing successor for ${row.id}`);
  }
  const openLint = spawnSync(process.execPath, [script, '--lint', '--open'], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  assert.equal(openLint.status, 0, openLint.stdout + openLint.stderr);
  assert.match(openLint.stdout, /0 findings/);
});

test('a reference packet leads with the outcome and leaves the verification script in the plan', () => {
  const job = {
    id: 'STRUCT-7', title: 'Fleet packets are generated from rows',
    design: 'Generate the packet from the row.',
    files: ['plans/first-hour/fh2-status.mjs', 'scripts/fleet/run.mjs'],
    deletes: ['design/program/fleet/packets/OLD-1.md'],
    check: 'node --test test/fh2-status-deletes.test.mjs',
    budgetMin: 90, dependsOn: ['GATE-19'],
  };
  const text = packetTextForJob(job, { packetId: 'FND-STRUCT-7' });
  assert.match(text, /^# FND-STRUCT-7 · Fleet packets are generated from rows$/m);
  assert.match(text, /^Budget: 90 minutes$/m);
  assert.match(text, /^Changes: plans\/first-hour\/fh2-status\.mjs, scripts\/fleet\/run\.mjs$/m);
  assert.match(text, /^Number: Fleet packets are generated from rows$/m);
  assert.match(text, /## Brief\nGenerate the packet from the row\./);
  assert.match(text, /^DependsOn: GATE-19$/m);
  assert.match(text, /## Remove in the same change\n- design\/program\/fleet\/packets\/OLD-1\.md/);
  assert.ok(!text.includes(job.check));
});

test('packetTextForJob defaults the budget, reads the brief file, and still emits every header', () => {
  const job = { id: 'fh2-brief-only', title: 'brief only job', brief: 'briefs/only.md', files: ['src/only.js'] };
  const withBrief = packetTextForJob(job, { readBrief: (p) => (p === 'briefs/only.md' ? 'Brief body text.' : null) });
  assert.match(withBrief, /^Budget: 90 minutes$/m);
  assert.match(withBrief, /^Changes: src\/only\.js$/m);
  assert.match(withBrief, /^Number: .+$/m);
  assert.match(withBrief, /Brief body text\./);
  const noBrief = packetTextForJob({ ...job, files: [] });
  assert.match(noBrief, /^Changes: briefs\/only\.md$/m);
  assert.match(noBrief, /brief only job/);
});

test('jobForPacket resolves row id, FND- prefix and packetId forms', () => {
  const jobs = [
    { id: 'STRUCT-7' },
    { id: 'CAM-1', packetId: 'CAM-1-ship-stays-clear-of-hud' },
    { id: 'fh2-rope', packetId: 'rope-packet' },
  ];
  assert.equal(jobForPacket(jobs, 'STRUCT-7').id, 'STRUCT-7');
  assert.equal(jobForPacket(jobs, 'FND-STRUCT-7').id, 'STRUCT-7');
  assert.equal(jobForPacket(jobs, 'STRUCT-7.md').id, 'STRUCT-7');
  assert.equal(jobForPacket(jobs, 'CAM-1-ship-stays-clear-of-hud').id, 'CAM-1');
  assert.equal(jobForPacket(jobs, 'CAM-1').id, 'CAM-1');
  assert.equal(jobForPacket(jobs, 'rope-packet').id, 'fh2-rope');
  assert.equal(jobForPacket(jobs, 'NOPE-404'), null);
  assert.deepEqual(packetKeysForJob(jobs[1]), ['CAM-1-ship-stays-clear-of-hud', 'FND-CAM-1', 'CAM-1', 'fh2-CAM-1']);
});

test('retirePacketPaths keeps dirty, open-row, active and linked packets', () => {
  const dir = 'design/program/fleet/packets/';
  const retire = retirePacketPaths({
    trackedPackets: [
      `${dir}OPEN-1.md`, `${dir}DIRTY-1.md`, `${dir}ACTIVE-1.md`, `${dir}LINKED-1.md`, `${dir}TERM-2.md`, `${dir}TERM-1.md`,
    ],
    dirtyFiles: [`${dir}DIRTY-1.md`, 'src/other.js'],
    openPacketKeys: ['FND-OPEN-1', 'OPEN-1'],
    activePacketIds: ['ACTIVE-1'],
    linkedPacketIds: ['LINKED-1'],
  });
  assert.deepEqual(retire, [`${dir}TERM-1.md`, `${dir}TERM-2.md`]);
});

test('--packet writes a generated packet for an open row and refuses to clobber differing content', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fh2-packet-'));
  try {
    const packetsDir = join(dir, 'packets');
    const jobsPath = join(dir, 'fh2-jobs.json');
    const job = {
      id: 'TEST-1', title: 'generated packet fixture', design: 'Build the fixture thing.',
      files: ['src/example.js'], deletes: ['design/program/fleet/packets/OLD-1.md'],
      check: 'node --test test/example.test.mjs', budgetMin: 45, dependsOn: [], lane: 'struct',
    };
    writeFileSync(jobsPath, JSON.stringify({ assignments: [], briefs: [job] }, null, 2));
    const script = join(ROOT, 'plans', 'first-hour', 'fh2-status.mjs');
    const runPacket = (id) => spawnSync(process.execPath,
      [script, `--jobs=${jobsPath}`, `--packets-dir=${packetsDir}`, `--packet=${id}`],
      { cwd: ROOT, encoding: 'utf8', windowsHide: true });

    const first = runPacket('TEST-1');
    assert.equal(first.status, 0, first.stdout + first.stderr);
    const written = readFileSync(join(packetsDir, 'TEST-1.md'), 'utf8');
    assert.match(written, /^# TEST-1 · generated packet fixture$/m);
    assert.match(written, /^Budget: 45 minutes$/m);
    assert.match(written, /^Changes: src\/example\.js$/m);

    const again = runPacket('TEST-1');
    assert.equal(again.status, 0, again.stdout + again.stderr);
    assert.match(again.stdout, /already current/);

    writeFileSync(join(packetsDir, 'TEST-1.md'), 'hand-written packet\n');
    const clobber = runPacket('TEST-1');
    assert.equal(clobber.status, 1);
    assert.equal(readFileSync(join(packetsDir, 'TEST-1.md'), 'utf8'), 'hand-written packet\n');

    const unknown = runPacket('NOPE-404');
    assert.equal(unknown.status, 1);
    assert.match(unknown.stderr, /no job row/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
