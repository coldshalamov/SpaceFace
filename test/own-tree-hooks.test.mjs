// Proves scripts/test-kit/ownTreeHooks.mjs: load() serves mapped source under the unchanged URL, resolve()
// recovers a file deleted in the tree. Builds a throwaway tree in os.tmpdir(); touches no repo file.
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { focusedTestArgs } from '../scripts/test-kit/focused.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as hooks from '../scripts/test-kit/ownTreeHooks.mjs';

test('own-tree hooks serve HEAD source and recover deleted files', async () => {
  const base = mkdtempSync(join(tmpdir(), 'owntree-test-'));
  try {
    const root = join(base, 'repo');
    const dir = join(base, 'served');
    mkdirSync(join(root, 'src'), { recursive: true });
    mkdirSync(dir);
    writeFileSync(join(root, 'src', 'a.mjs'), 'export const v = "working-tree";\n');
    const a = Buffer.from('export const v = "head 🚀";\n');
    const gone = Buffer.from('export const g = 1;\n');
    writeFileSync(join(dir, 'sources'), Buffer.concat([a, gone]));
    writeFileSync(join(dir, 'files.json'), JSON.stringify([
      ['src/a.mjs', 0, a.length], ['src/gone.mjs', a.length, gone.length],
    ]));
    hooks.initialize({ dir: dir.split('\\').join('/'), root: root.split('\\').join('/') });

    const aUrl = pathToFileURL(join(root, 'src', 'a.mjs')).href;
    const r = await hooks.load(aUrl, {}, async () => assert.fail('mapped file must not fall through'));
    assert.deepEqual(r.source, a);
    assert.equal(r.format, 'module');

    const other = pathToFileURL(join(root, 'src', 'other.mjs')).href;
    const passed = await hooks.load(other, {}, async (u) => ({ passed: u }));
    assert.equal(passed.passed, other);

    const notFound = () => Object.assign(new Error('nope'), { code: 'ERR_MODULE_NOT_FOUND' });
    const res = await hooks.resolve('./gone.mjs', { parentURL: aUrl }, async () => { throw notFound(); });
    assert.equal(res.url, pathToFileURL(join(root, 'src', 'gone.mjs')).href);
    assert.deepEqual((await hooks.load(res.url, {})).source, gone);
    await assert.rejects(
      hooks.resolve('./missing.mjs', { parentURL: aUrl }, async () => { throw notFound(); }),
      { code: 'ERR_MODULE_NOT_FOUND' },
    );
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('focused runs own staged and unstaged deletions but only execute live tests', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'focused-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, windowsHide: true });
  const owner = 'src/old.js', retired = 'test/old.test.mjs', live = 'test/live.test.mjs';
  git('init', '-q');
  for (const dir of ['src', 'test']) mkdirSync(join(cwd, dir));
  for (const file of [owner, retired, live]) writeFileSync(join(cwd, file), '');
  git('add', '--', owner, retired, live);
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', '-c', 'core.hooksPath=none',
    'commit', '--no-gpg-sign', '-qm', 'fixture', '--', owner, retired, live);
  rmSync(join(cwd, owner));
  git('rm', '-q', '--', retired);

  const args = await focusedTestArgs(['src\\old.js', retired, live, live], cwd);
  assert.equal(args[0], `--own=${owner},${retired},${live}`);
  assert.deepEqual(args.slice(args.indexOf('--test-concurrency=1') + 1), [live]);
  await assert.rejects(focusedTestArgs([owner, retired], cwd), /live test path/);
  await assert.rejects(focusedTestArgs([owner, 'src/typo.js', live], cwd), /in HEAD: src\/typo\.js/);
  await assert.rejects(focusedTestArgs(['test/typo.test.mjs', live], cwd), /in HEAD: test\/typo\.test\.mjs/);
});
