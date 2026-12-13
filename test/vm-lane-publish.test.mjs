import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { formatVmLaneReport } from '../scripts/lib/vmLaneReport.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const REPORT = '.devshots/vm-results/synthetic-vm-run.md';
const LABEL = 'synthetic-vm-run';
const BRANCH = `vm/cx-002-foundry-launch-pair-${LABEL}`;

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr || `git ${args.join(' ')}`);
  return result.stdout.trim();
}

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'spaceface-vm-publish-'));
  const checkout = join(base, 'checkout');
  const remote = join(base, 'coldshalamov', 'SpaceFace.git');
  await mkdir(join(checkout, 'scripts', 'lib'), { recursive: true });
  await mkdir(dirname(remote), { recursive: true });
  await cp(join(ROOT, 'scripts', 'publish-vm-lane.mjs'), join(checkout, 'scripts', 'publish-vm-lane.mjs'));
  await cp(join(ROOT, 'scripts', 'lib', 'vmLaneReport.mjs'), join(checkout, 'scripts', 'lib', 'vmLaneReport.mjs'));

  const reportPath = 'artifacts/capture.json';
  await mkdir(join(checkout, '.devshots', 'vm-lanes', LABEL), { recursive: true });
  await mkdir(dirname(join(checkout, reportPath)), { recursive: true });
  await writeFile(join(checkout, reportPath), '{}\n');
  const run = {
    plan: {
      schema: 'spaceface.vm-lane.v1', label: LABEL, lane: '1',
      job: 'cx-002-foundry-launch-pair', backend: 'd3d11',
      baseline: 'a'.repeat(40), candidate: 'b'.repeat(40), paths: ['src/render/renderer.js'],
      steps: [{ name: 'dwell-1-baseline', game: true, report: reportPath }],
    },
    checkout: 'c'.repeat(40),
    host: { platform: 'win32', osRelease: 'synthetic', cpu: 'test CPU', cores: 1, ramGiB: 1, node: 'v24', adapters: [] },
    steps: { 'dwell-1-baseline': { status: 'running', report: reportPath } },
  };
  await writeFile(join(checkout, '.devshots', 'vm-lanes', LABEL, 'run.json'), `${JSON.stringify(run, null, 2)}\n`);
  // The real checkout ignores .devshots/: the run checkpoint stays untracked and the report must still publish.
  await writeFile(join(checkout, '.gitignore'), '.devshots/\n');

  git(base, ['init', '--bare', remote]);
  git(checkout, ['init', '--initial-branch=master']);
  git(checkout, ['config', 'user.name', 'VM Lane Test']);
  git(checkout, ['config', 'user.email', 'vm-lane-test@example.invalid']);
  git(checkout, ['remote', 'add', 'origin', remote.replaceAll('\\', '/')]);
  git(checkout, ['add', '--', '.gitignore', 'scripts/publish-vm-lane.mjs', 'scripts/lib/vmLaneReport.mjs', reportPath]);
  git(checkout, ['commit', '-m', 'synthetic checkpoint']);
  git(checkout, ['push', '--set-upstream', 'origin', 'master']);

  t.after(async () => rm(base, { recursive: true, force: true }));
  return { checkout, remote, publisher: join(checkout, 'scripts', 'publish-vm-lane.mjs') };
}

function invoke(checkout, publisher, args) {
  return spawnSync(process.execPath, [publisher, `--label=${LABEL}`, ...args], {
    cwd: checkout,
    encoding: 'utf8',
    timeout: 15_000,
    windowsHide: true,
    env: { ...process.env, GH_TOKEN: '', GITHUB_TOKEN: '' },
  });
}

test('default publisher invocation prints a draft and makes no Git or file changes', async (t) => {
  const { checkout, publisher } = await fixture(t);
  const beforeHead = git(checkout, ['rev-parse', 'HEAD']);
  const result = invoke(checkout, publisher, []);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /# cx-002-foundry-launch-pair/);
  assert.equal(git(checkout, ['rev-parse', 'HEAD']), beforeHead);
  assert.equal(git(checkout, ['branch', '--show-current']), 'master');
  assert.equal(git(checkout, ['status', '--porcelain']), '');
  assert.equal(git(checkout, ['ls-remote', '--heads', 'origin', BRANCH]), '');
});

test('the Again handoff includes completed and failed attempts from a partial capture', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-vm-again-report-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'again.json'), JSON.stringify({ swarmAgainSoak: {
    requested: 10, runs: [
      { cycle: 1, capture: 'slow.png', evidence: { status: 'submitted', againToFirstControlMs: 4100 } },
      { cycle: 2, capture: 'fast.png', evidence: { status: 'submitted', againToFirstControlMs: 2100 } },
      { cycle: 3, error: 'Launch veil did not lift' },
    ],
  } }));
  const report = await formatVmLaneReport({
    plan: { job: 'cx-024-again-soak', lane: '1', backend: 'd3d11', againCycles: 10 },
    checkout: 'c'.repeat(40), host: { platform: 'win32', adapters: [] },
    steps: { 'again-soak': { status: 'failed', error: 'Loop ended at 3', report: 'again.json' } },
  }, root);
  assert.match(report, /2 of 10 restarts reached submitted thrust\. Median 3100 ms, worst 4100 ms, 1 within 3,000 ms\./);
  assert.match(report, /fastest frame \(fast\.png\) and the slowest \(slow\.png\)/);
  assert.match(report, /Launch veil did not lift/);
  assert.doesNotMatch(report, /Baseline|Cold launch/);
});

test('--publish pushes only the summary, prints a comparison URL without a token, and is idempotent', async (t) => {
  const { checkout, remote, publisher } = await fixture(t);
  const first = invoke(checkout, publisher, ['--publish']);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, new RegExp(`https://github\\.com/coldshalamov/SpaceFace/compare/master\\.\\.\\.${encodeURIComponent(BRANCH)}\\?expand=1`));

  const publishedHead = git(checkout, ['rev-parse', 'HEAD']);
  assert.equal(git(checkout, ['branch', '--show-current']), BRANCH);
  assert.equal(git(checkout, ['diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD']), REPORT);
  assert.match(git(checkout, ['--git-dir', remote, 'show', `refs/heads/${BRANCH}:${REPORT}`]), /# cx-002-foundry-launch-pair/);
  assert.equal(git(checkout, ['status', '--porcelain']), '');

  git(checkout, ['switch', 'master']);
  const second = invoke(checkout, publisher, ['--publish']);
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /Open its PR at https:\/\/github\.com\/coldshalamov\/SpaceFace\/compare\//);
  assert.equal(git(checkout, ['rev-parse', 'HEAD']), publishedHead);
  assert.equal(git(checkout, ['--git-dir', remote, 'rev-parse', `refs/heads/${BRANCH}`]), publishedHead);
  assert.equal((await readFile(join(checkout, REPORT), 'utf8')).replaceAll('\r\n', '\n').trimEnd(),
    git(checkout, ['show', `HEAD:${REPORT}`]));
});

test('publishing resumes an interrupted branch with only the same report staged', async (t) => {
  const { checkout, publisher } = await fixture(t);
  const draft = invoke(checkout, publisher, []);
  assert.equal(draft.status, 0, draft.stderr);
  git(checkout, ['switch', '-c', BRANCH]);
  await mkdir(dirname(join(checkout, REPORT)), { recursive: true });
  await writeFile(join(checkout, REPORT), `${draft.stdout.trimEnd()}\n`);
  git(checkout, ['add', '-f', '--', REPORT]);

  const resumed = invoke(checkout, publisher, ['--publish']);
  assert.equal(resumed.status, 0, resumed.stderr);
  assert.equal(git(checkout, ['diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD']), REPORT);
  assert.equal(git(checkout, ['status', '--porcelain']), '');
});
