// scripts/fleet/own-commit.sh keeps each agent's snapshot apart and commits a batch of paths at once.
// Every test builds a throwaway git repo under the OS temp folder and runs the real script there;
// nothing here touches this checkout.
//
// The commit formula is HEAD + (now − this owner's snapshot). What per-owner snapshots separate:
//   exact:  A begin, A edit, B begin, B edit, B commit, A commit  (the f6f38a6ddb3 sequence; the old
//           shared slot dropped A's edit)
//   exact:  A begin, A edit, B begin, A commit, B edit, B commit, A edit, A commit  (the old slot
//           found "nothing of yours" for A and lost A's edit)
//   shared: A begin, B begin, A edit, B edit, A commit. B's edit came after A's begin, so no snapshot
//           can tell it from A's: it rides along in A's commit, lands exactly once, and B's commit then
//           has nothing left to add. Nothing is dropped or doubled.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../scripts/fleet/own-commit.sh', import.meta.url)).replace(/\\/g, '/');

function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_COMMON_DIR', 'GIT_PREFIX', 'OWN_COMMIT_AS']) delete env[k];
  return { ...env, ...extra };
}

// On Windows `bash` on PATH can be WSL's; use the bash that ships with Git.
function gitBash() {
  if (process.platform !== 'win32') return 'bash';
  const exec = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim();
  for (const rel of ['../../../bin/bash.exe', '../../../usr/bin/bash.exe']) {
    const candidate = path.resolve(exec, rel);
    if (existsSync(candidate)) return candidate;
  }
  return 'bash';
}
const BASH = gitBash();

const git = (repo, args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', env: cleanEnv(), stdio: 'pipe' });
const blob = (repo, rev, file) => git(repo, ['cat-file', 'blob', `${rev}:${file}`]);
const head = (repo) => git(repo, ['rev-parse', 'HEAD']).trim();
const changedIn = (repo, rev) => git(repo, ['diff-tree', '--no-commit-id', '--name-only', '-r', rev]).trim().split('\n').filter(Boolean).sort();

// Run the script as `owner` (through OWN_COMMIT_AS, so the call shape is the same with or without an owner).
function attempt(repo, owner, ...args) {
  return spawnSync(BASH, [SCRIPT, ...args], { cwd: repo, encoding: 'utf8', env: cleanEnv(owner ? { OWN_COMMIT_AS: owner } : {}) });
}
function oc(repo, owner, ...args) {
  const r = attempt(repo, owner, ...args);
  assert.equal(r.status, 0, `own-commit ${args.join(' ')} as ${owner || '(shared)'} exited ${r.status}\n${r.stdout}\n${r.stderr}`);
  return r;
}

const BASE = Array.from({ length: 30 }, (_, i) => `line ${String(i + 1).padStart(2, '0')}`);
function lines(changes = {}, { eol = '\n', finalNewline = true } = {}) {
  const out = BASE.map((l, i) => changes[i + 1] ?? l);
  return out.join(eol) + (finalNewline ? eol : '');
}
const FIXTURES = {
  'shared.txt': {},
  'win/crlf.txt': { eol: '\r\n' },
  'tail.txt': { finalNewline: false },
};

function makeRepo(files) {
  const repo = mkdtempSync(path.join(tmpdir(), 'own-commit-'));
  git(repo, ['init', '-q']);
  for (const [k, v] of [['user.name', 'own-commit test'], ['user.email', 'own-commit@test.invalid'],
    ['core.autocrlf', 'false'], ['commit.gpgsign', 'false'], ['core.hooksPath', '.git/no-hooks']]) git(repo, ['config', k, v]);
  for (const [file, text] of Object.entries(files)) write(repo, file, text);
  git(repo, ['add', '--', ...Object.keys(files)]);
  git(repo, ['commit', '-q', '--no-verify', '-m', 'base']);
  return repo;
}
function write(repo, file, text) {
  mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  writeFileSync(path.join(repo, file), text);
}
const read = (repo, file) => readFileSync(path.join(repo, file), 'utf8');
// Replace one line (1-based) in place, keeping the file's line endings and final newline.
function edit(repo, file, n, value) {
  const raw = read(repo, file);
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const parts = raw.split(eol);
  parts[n - 1] = value;
  writeFileSync(path.join(repo, file), parts.join(eol));
}
function fixtureRepo() {
  return makeRepo(Object.fromEntries(Object.entries(FIXTURES).map(([f, o]) => [f, lines({}, o)])));
}
function assertSettled(repo, files) {
  for (const f of files) assert.equal(read(repo, f), blob(repo, 'HEAD', f), `${f}: working tree matches HEAD`);
  assert.equal(git(repo, ['status', '--porcelain', '--', ...files]), '', 'index and working tree both match HEAD');
}
function withRepo(fn) {
  return () => {
    const repo = fixtureRepo();
    try { fn(repo); } finally { rmSync(repo, { recursive: true, force: true, maxRetries: 3 }); }
  };
}

const FILES = Object.keys(FIXTURES);

test('touching changes keep the old formatting, mixed EOLs and missing final newline (5714333678)', withRepo(repo => {
  const file = 'commands.txt';
  const base = 'description \\u2014\r\nreplay old\r\nbudget\nspacer\r\nclean 5\r\nend';
  const foreign = 'description —\r\nreplay old\r\nbudget\r\nspacer\r\nclean 5\nend';
  const editCommands = text => text.replace('replay old', 'replay new')
    .replace(/clean 5(\r?\n)/, 'clean 1$1endurance 5\r\n');
  write(repo, file, base);
  git(repo, ['add', '--', file]);
  git(repo, ['commit', '-q', '-m', 'original endings']);
  write(repo, file, foreign);
  oc(repo, 'pilot', 'begin', file);
  write(repo, file, editCommands(foreign));
  oc(repo, 'pilot', 'commit', 'two commands', file);
  assert.equal(blob(repo, 'HEAD', file), editCommands(base));
  assert.equal(read(repo, file), editCommands(foreign));
  assert.equal(read(repo, '.devshots/fleet/own-commit-as/pilot/' + file), editCommands(foreign));
  assert.equal(git(repo, ['diff', '--cached', '--name-only']), '');
}));

test('a real overlap rejects the whole batch, keeps staged work and permits a separated retry', withRepo(repo => {
  const f = 'shared.txt', other = 'tail.txt';
  edit(repo, f, 4, 'foreign text');
  edit(repo, other, 15, 'staged separately');
  git(repo, ['add', '--', other]);
  oc(repo, 'pilot', 'begin', f, other);
  edit(repo, other, 22, 'my separate change');
  edit(repo, f, 4, 'edit based on foreign text');
  const snapshot = '.devshots/fleet/own-commit-as/pilot/';
  const observe = () => [head(repo), readFileSync(path.join(repo, '.git/index')),
    read(repo, f), read(repo, other), read(repo, snapshot + f), read(repo, snapshot + other)];
  const prior = observe();
  const result = attempt(repo, 'pilot', 'commit', 'ambiguous batch', other, f);
  assert.equal(result.status, 3, result.stdout + result.stderr);
  assert.match(result.stderr, /overlap in shared\.txt.*Nothing committed.*separate.*retry/);
  assert.deepEqual(observe(), prior);
  edit(repo, f, 4, 'foreign text');
  edit(repo, f, 5, 'my adjacent change');
  oc(repo, 'pilot', 'commit', 'separated', f);
  assert.equal(blob(repo, 'HEAD', f), lines({ 5: 'my adjacent change' }));
  assert.equal(read(repo, f), lines({ 4: 'foreign text', 5: 'my adjacent change' }));
  assert.equal(git(repo, ['diff', '--cached', '--name-only']).trim(), other);
}));

test('deleting a file containing pre-existing edits is an overlap', withRepo(repo => {
  const file = 'shared.txt';
  edit(repo, file, 2, 'not mine');
  oc(repo, 'pilot', 'begin', file);
  const original = head(repo);
  unlinkSync(path.join(repo, file));
  const result = attempt(repo, 'pilot', 'commit', 'unsafe deletion', file);
  assert.equal(result.status, 3, result.stdout + result.stderr);
  assert.equal(head(repo), original);
  assert.equal(read(repo, '.devshots/fleet/own-commit-as/pilot/' + file), lines({ 2: 'not mine' }));
  assert.ok(!existsSync(path.join(repo, file)));
}));

test('a concurrent deletion in HEAD cannot resurrect a snapshot as a new file', withRepo(repo => {
  const file = 'shared.txt';
  oc(repo, 'pilot', 'begin', file, 'fresh.txt');
  git(repo, ['rm', '--cached', '--', file]);
  git(repo, ['commit', '-q', '-m', 'remove old file']);
  const removed = head(repo);
  edit(repo, file, 8, 'my work');
  write(repo, 'fresh.txt', 'intentional new file\n');
  const result = attempt(repo, 'pilot', 'commit', 'overlapping batch', 'fresh.txt', file);
  assert.equal(result.status, 3, result.stdout + result.stderr);
  assert.equal(head(repo), removed);
  assert.equal(read(repo, file), lines({ 8: 'my work' }));
  oc(repo, 'pilot', 'commit', 'add only the new file', 'fresh.txt');
  assert.deepEqual(changedIn(repo, 'HEAD'), ['fresh.txt']);
}));

test('B begins over A\'s edit and commits first: each commit holds exactly its owner\'s hunks (f6f38a6ddb3 sequence)', withRepo((repo) => {
  oc(repo, 'job-a', 'begin', ...FILES);
  for (const f of FILES) edit(repo, f, 3, `A three ${f}`);
  oc(repo, 'job-b', 'begin', ...FILES);
  for (const f of FILES) edit(repo, f, 30, `B thirty ${f}`);

  oc(repo, 'job-b', 'commit', 'B lands line 30', ...FILES);
  const c1 = head(repo);
  for (const f of FILES) assert.equal(blob(repo, c1, f), lines({ 30: `B thirty ${f}` }, FIXTURES[f]), `B's commit: ${f} holds only B's hunk`);

  oc(repo, 'job-a', 'commit', 'A lands line 3', ...FILES);
  const c2 = head(repo);
  assert.notEqual(c2, c1, 'A\'s commit landed instead of "nothing of yours"');
  assert.equal(git(repo, ['rev-parse', `${c2}^`]).trim(), c1);
  for (const f of FILES) {
    assert.equal(blob(repo, c2, f), lines({ 3: `A three ${f}`, 30: `B thirty ${f}` }, FIXTURES[f]), `A's commit: ${f} adds only A's hunk`);
  }
  assertSettled(repo, FILES);
}));

test('A commits between B\'s begin and B\'s edit: both owners keep exact commits, and A commits again later', withRepo((repo) => {
  const f = 'shared.txt';
  oc(repo, 'job-a', 'begin', f);
  edit(repo, f, 3, 'A three');
  oc(repo, 'job-b', 'begin', f);
  const bSnap = readFileSync(path.join(repo, '.devshots/fleet/own-commit-as/job-b/shared.txt'));

  oc(repo, 'job-a', 'commit', 'A one', f);
  const c1 = head(repo);
  assert.equal(blob(repo, c1, f), lines({ 3: 'A three' }), 'A\'s first commit holds A\'s hunk');
  assert.deepEqual(readFileSync(path.join(repo, '.devshots/fleet/own-commit-as/job-b/shared.txt')), bSnap,
    'A\'s commit re-snapshots only A\'s copy; B\'s snapshot is untouched');

  edit(repo, f, 20, 'B twenty');
  oc(repo, 'job-b', 'commit', 'B one', f);
  const c2 = head(repo);
  assert.equal(blob(repo, c2, f), lines({ 3: 'A three', 20: 'B twenty' }), 'B\'s commit adds only B\'s hunk');

  edit(repo, f, 10, 'A ten');
  oc(repo, 'job-a', 'commit', 'A two', f);
  const c3 = head(repo);
  assert.equal(git(repo, ['rev-parse', `${c3}^`]).trim(), c2);
  assert.equal(blob(repo, c3, f), lines({ 3: 'A three', 10: 'A ten', 20: 'B twenty' }), 'A\'s second commit adds only A\'s new hunk');
  assertSettled(repo, [f]);
}));

test('both begin before either edits: B\'s edit rides along in A\'s commit once and is never dropped', withRepo((repo) => {
  const f = 'win/crlf.txt';
  oc(repo, 'job-a', 'begin', f);
  oc(repo, 'job-b', 'begin', f);
  edit(repo, f, 3, 'A three');
  edit(repo, f, 20, 'B twenty');
  oc(repo, 'job-a', 'commit', 'A one', f);
  const both = lines({ 3: 'A three', 20: 'B twenty' }, FIXTURES[f]);
  assert.equal(blob(repo, 'HEAD', f), both);
  const before = head(repo);
  const r = oc(repo, 'job-b', 'commit', 'B one', f);
  assert.match(r.stdout, /nothing of yours/);
  assert.equal(head(repo), before, 'B adds no second copy');
  assertSettled(repo, [f]);
}));

test('one commit carries a merged, a deleted, a new, an unchanged and an eol=lf path; another agent\'s earlier edit stays uncommitted', withRepo((repo) => {
  write(repo, '.gitattributes', '*.gen.js text eol=lf\n');
  write(repo, 'gen/x.gen.js', 'one\ntwo\n');
  write(repo, 'gone.txt', 'bye\n');
  git(repo, ['add', '--', '.gitattributes', 'gen/x.gen.js', 'gone.txt']);
  git(repo, ['commit', '-q', '--no-verify', '-m', 'more']);

  edit(repo, 'shared.txt', 5, 'other agent five');               // before A's begin: not A's
  const abs = (f) => (process.platform === 'win32' ? path.join(repo, f) : path.join(repo, f).replace(/\\/g, '/'));
  oc(repo, 'job-a', 'begin', abs('shared.txt'), abs('tail.txt'), abs('gone.txt'), abs('gen/x.gen.js'));
  edit(repo, 'shared.txt', 25, 'A twenty-five');
  unlinkSync(path.join(repo, 'gone.txt'));
  write(repo, 'new.txt', 'fresh\n');
  write(repo, 'gen/x.gen.js', 'one\r\ntwo\r\nthree\r\n');           // CRLF on disk, LF in the commit

  const paths = ['shared.txt', 'tail.txt', 'gone.txt', 'gen/x.gen.js', 'new.txt'];
  oc(repo, 'job-a', 'commit', 'A batch', ...paths);
  const c = head(repo);
  assert.deepEqual(changedIn(repo, c), ['gen/x.gen.js', 'gone.txt', 'new.txt', 'shared.txt']);
  assert.equal(blob(repo, c, 'shared.txt'), lines({ 25: 'A twenty-five' }), 'only A\'s hunk; the earlier edit stays out');
  assert.equal(blob(repo, c, 'tail.txt'), lines({}, FIXTURES['tail.txt']));
  assert.equal(blob(repo, c, 'new.txt'), 'fresh\n');
  assert.equal(blob(repo, c, 'gen/x.gen.js'), 'one\ntwo\nthree\n', 'the eol=lf attribute still normalises the commit');
  assert.throws(() => blob(repo, c, 'gone.txt'));
  assert.equal(git(repo, ['diff', '--cached', '--name-only', '--', ...paths]), '', 'shared index synced to the new HEAD');
  assert.equal(read(repo, 'shared.txt'), lines({ 5: 'other agent five', 25: 'A twenty-five' }), 'working tree untouched');
  assert.equal(git(repo, ['diff', '--name-only', '--', 'shared.txt']).trim(), 'shared.txt', 'the other edit is still uncommitted');
  assert.ok(!existsSync(path.join(repo, '.devshots/fleet/own-commit-as/job-a/gone.txt')), 'a deleted path drops its snapshot');
}));

test('--as=<job> and OWN_COMMIT_AS name the same slot; no owner keeps the old shared slot and says so', withRepo((repo) => {
  const r = spawnSync(BASH, [SCRIPT, 'begin', '--as=fh2-x/job one', 'shared.txt'], { cwd: repo, encoding: 'utf8', env: cleanEnv() });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '', 'an owner gets no shared-slot notice');
  assert.ok(existsSync(path.join(repo, '.devshots/fleet/own-commit-as/fh2-x_job_one/shared.txt')), 'owner names are made file-safe');
  edit(repo, 'shared.txt', 7, 'owned seven');
  oc(repo, 'fh2-x/job one', 'commit', 'owned', 'shared.txt');
  assert.equal(blob(repo, 'HEAD', 'shared.txt'), lines({ 7: 'owned seven' }));

  const legacy = spawnSync(BASH, [SCRIPT, 'begin', 'win/crlf.txt'], { cwd: repo, encoding: 'utf8', env: cleanEnv() });
  assert.equal(legacy.status, 0, legacy.stderr);
  assert.match(legacy.stderr, /--as=<job>/, 'the shared slot warns');
  assert.ok(existsSync(path.join(repo, '.devshots/fleet/own-commit/win__crlf.txt')), 'the old slot and key are unchanged');
  edit(repo, 'win/crlf.txt', 9, 'shared nine');
  oc(repo, '', 'commit', 'shared', 'win/crlf.txt');
  assert.equal(blob(repo, 'HEAD', 'win/crlf.txt'), lines({ 9: 'shared nine' }, FIXTURES['win/crlf.txt']));

  edit(repo, 'tail.txt', 2, 'someone else two');                 // job-c never ran begin on tail.txt
  const whole = oc(repo, 'job-c', 'commit', 'c', 'tail.txt');
  assert.match(whole.stdout, /tail\.txt: no begin snapshot \(as job-c\) — committed whole/, 'a commit without a begin says it took the whole file');
  assert.equal(blob(repo, 'HEAD', 'tail.txt'), lines({ 2: 'someone else two' }, FIXTURES['tail.txt']));
  assertSettled(repo, FILES);
}));

test('sync brings the shared index back to HEAD for exactly the named paths', withRepo((repo) => {
  const junk = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: repo, input: 'junk\n', encoding: 'utf8', env: cleanEnv() }).trim();
  git(repo, ['update-index', '--cacheinfo', `100644,${junk},shared.txt`]);
  git(repo, ['update-index', '--add', '--cacheinfo', `100644,${junk},stray.txt`]);
  git(repo, ['update-index', '--cacheinfo', `100644,${junk},tail.txt`]);
  oc(repo, 'job-a', 'sync', 'shared.txt', 'stray.txt');
  assert.equal(git(repo, ['diff', '--cached', '--name-only']).trim(), 'tail.txt', 'named paths match HEAD; tail.txt was not named');
}));
