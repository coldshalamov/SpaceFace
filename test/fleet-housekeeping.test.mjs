import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dailyNotice, inventory, piles, retire, scratch } from '../scripts/fleet/housekeeping.mjs';
import { sweepTemp } from '../scripts/fleet/temp-sweep.mjs';
import { execFileSync } from 'node:child_process';

test('retiring a checkout keeps the shared dependencies and refuses unsaved work', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sf-retire-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const repo = join(dir, 'main'), tree = join(dir, 'linked tree'), deps = join(repo, 'node_modules');
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { windowsHide: true });
  await mkdir(deps, { recursive: true });
  // A trailing slash matches a Windows directory junction but misses a POSIX symlink.
  await writeFile(join(repo, '.gitignore'), 'node_modules\n');
  await writeFile(join(deps, 'marker'), 'shared');
  git('init', '-q');
  git('add', '.gitignore');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.org', 'commit', '-qm', 'fixture');
  git('worktree', 'add', '-q', '--detach', tree, 'HEAD');
  await symlink(deps, join(tree, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(retire(repo, repo), /another unlocked/);
  const note = join(tree, 'unsaved');
  await writeFile(note, 'keep');
  await assert.rejects(retire(repo, tree), /unsaved/);
  assert.equal(await readFile(join(tree, 'node_modules', 'marker'), 'utf8'), 'shared');
  await rm(note);
  await retire(repo, tree);
  await assert.rejects(readFile(join(tree, '.git')), { code: 'ENOENT' });
  assert.equal(await readFile(join(deps, 'marker'), 'utf8'), 'shared');
});

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'housekeeping-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('flags stale temporary packs once a day without touching any pack', async t => {
  const root = await fixture(t);
  const dir = join(root, '.git/objects/pack');
  await mkdir(dir, { recursive: true });
  for (const name of ['tmp_pack_abcdef', 'tmp_pack_recent', 'normal.pack']) {
    const path = join(dir, name);
    await writeFile(path, 'data');
    if (!name.endsWith('recent')) await utimes(path, 1, 1);
  }
  await mkdir(join(root, '.git/worktrees/builder'), { recursive: true });
  const messages = [];
  for (let i = 0; i < 2; i++) await dailyNotice(root, msg => messages.push(msg), { temp: join(root, 'temp') });
  assert.equal(messages.length, 1);
  assert.match(messages[0], /1 temporary Git pack/);
  assert.deepEqual((await inventory(root)).worktrees, ['builder']);
  assert.equal(await readFile(join(dir, 'tmp_pack_abcdef'), 'utf8'), 'data');
});

test('a failed probe keeps its exit status and only its scratch directory disappears', async t => {
  const root = await fixture(t);
  const marker = join(root, 'path');
  const code = await scratch(process.execPath, ['-e', `
    const fs = require('node:fs');
    fs.writeFileSync(process.argv[1], process.env.SF_SCRATCH);
    fs.writeFileSync(require('node:path').join(process.env.SF_SCRATCH, 'test'), 'ok');
    process.exitCode = 7;
  `, marker]);
  assert.equal(code, 7);
  const path = await readFile(marker, 'utf8');
  await assert.rejects(readFile(join(path, 'test')), { code: 'ENOENT' });
});

test('an interrupted probe ages out while live and unrelated directories remain', async t => {
  const dir = await fixture(t);
  const exited = execFileSync(process.execPath, ['-p', 'process.pid'], { encoding: 'utf8' }).trim();
  const live = join(dir, `SpaceFaceScratch-${process.pid}-ABC123`);
  const stale = join(dir, `SpaceFaceScratch-${exited}-ABC123`);
  const other = join(dir, 'SpaceFaceScratch-other-ABC123');
  for (const path of [live, stale, other]) await mkdir(path);
  assert.equal(await sweepTemp({ dir }), 0);
  for (const path of [live, stale, other]) await utimes(path, 1, 1);
  assert.equal(await sweepTemp({ dir }), 1);
  await assert.rejects(mkdir(live), { code: 'EEXIST' });
  await assert.rejects(mkdir(other), { code: 'EEXIST' });
  await mkdir(stale);
});

test('the report finds hand-named copies by what is in them, weighs them without following links, and removes nothing', async t => {
  const dir = await fixture(t);
  const repo = join(dir, 'Game'), temp = join(dir, 'temp');
  const put = async (bytes, ...path) => {
    const file = join(dir, ...path);
    await mkdir(join(file, '..'), { recursive: true });
    await writeFile(file, Buffer.alloc(bytes));
  };
  await put(5000, 'Game', 'node_modules', 'big');
  await put(300, 'Game', '.devshots', 'film', '0001.jpg');
  await put(200, 'Game-race', 'build', 'tree', 'a');
  await put(100, 'temp', 'sf-v3-8f4b1f31', '.devshots', 'old.jpg');
  await put(50, 'temp', 'fx23v3', 'tree', 'src', 'systems', 'a.js');
  await put(900, 'temp', 'somebody-else', 'photo.jpg');
  await symlink(join(repo, 'node_modules'), join(temp, 'fx23v3', 'tree', 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  const found = await piles(repo, { temp });
  assert.deepEqual(found.map(p => [p.kind, p.path.slice(dir.length + 1).replaceAll('\\', '/'), p.bytes]), [
    ['recording', 'Game/.devshots/film', 300], ['beside', 'Game-race', 200],
    ['copy', 'temp/sf-v3-8f4b1f31', 100], ['copy', 'temp/fx23v3', 50],
  ]);
  assert.equal((await readFile(join(temp, 'sf-v3-8f4b1f31', '.devshots', 'old.jpg'))).length, 100);
  const capped = await piles(repo, { temp, cap: 0 });
  assert.equal(capped.length, 4, 'a pile past the cap never hides the others');
  assert.ok(capped.every(p => p.bytes > 0));
});

test('the daily notice names a pile it had no time to finish weighing', async t => {
  const root = await fixture(t);
  await mkdir(join(root, '.git/objects/pack'), { recursive: true });
  for (let i = 0; i < 40; i++) await mkdir(join(root, '.devshots', 'film', String(i)), { recursive: true });
  const messages = [];
  await dailyNotice(root, msg => messages.push(msg), { temp: join(root, 'temp'), eachMs: -1 });
  assert.match(messages[0] ?? '', /Large leftovers: .*film \(over 0\.0 GiB\)/);
});

test('a half-finished repack counts as a temporary Git pack', async t => {
  const root = await fixture(t);
  const pack = join(root, '.git/objects/pack', `.tmp-18608-pack-${'b'.repeat(40)}.pack`);
  await mkdir(join(pack, '..'), { recursive: true });
  await writeFile(pack, 'data');
  await utimes(pack, 1, 1);
  assert.match((await inventory(root)).warnings[0], /1 temporary Git pack/);
});
