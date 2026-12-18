import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';

import { readVerifiedCandidate, webReleaseVerificationSteps } from '../scripts/deploy-web.mjs';
import { buildCommittedHead } from '../scripts/release-candidate.mjs';
import { resolvePlayerLaunch } from '../scripts/launch.mjs';
import { selectDesktopRelease } from '../scripts/release-rollback.mjs';
import { HOST_FILES } from '../scripts/lib/desktopReleaseHost.mjs';
import { acquireReleaseBuildLock, digestTree } from '../scripts/lib/releasePackaging.mjs';

test('Windows desktop releases verify native graphics on the same player route', () => {
  const smoke = options => webReleaseVerificationSteps(options).find(s => s.name === 'player smoke').argv;
  const desktop = smoke({ hostCommit: '1234567890ab' });
  assert.ok(desktop.includes('--host-commit=1234567890ab'));
  assert.equal(desktop.includes('--chromium-hardware'), process.platform === 'win32');
  assert.ok(!smoke({}).includes('--chromium-hardware'));
  assert.ok(!desktop.includes('--route-only'));
});

const packagingUrl = new URL('../scripts/lib/releasePackaging.mjs', import.meta.url).href;

async function tinyRepo(t) {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-release-candidate-'));
  assert.equal(dirname(root), resolve(tmpdir()));
  t.after(() => rm(root, { recursive: true, force: true }));
  const write = (name, contents) => writeFile(join(root, name), contents);
  const git = (...args) => execFileSync('git', [
    '-c', 'user.name=Release Fixture', '-c', 'user.email=release-fixture@example.invalid',
    '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${join(root, 'hooks')}`, ...args,
  ], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();
  await mkdir(join(root, 'scripts'));
  await mkdir(join(root, 'hooks'));
  git('init', '--quiet', '--template=');
  for (const file of HOST_FILES) {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await write(file, await readFile(new URL('../' + file, import.meta.url)));
  }
  await write('revision.mjs', 'export const revision = "committed";');
  await write('vercel.json', '{"headers":[]}');
  await write('scripts/build-bundle.mjs', `
    import { mkdir, writeFile } from 'node:fs/promises';
    import { revision } from '../revision.mjs';
    import { digestTree, RELEASE_BUILD_RECEIPT, RELEASE_RECEIPT_FILE } from ${JSON.stringify(packagingUrl)};
    const bundle = 'build/web';
    await mkdir(bundle, { recursive: true });
    await writeFile(bundle + '/index.html', revision);
    const { digest } = await digestTree(bundle);
    await writeFile(bundle + '/' + RELEASE_RECEIPT_FILE, JSON.stringify({ schema: RELEASE_BUILD_RECEIPT, output: { digest } }));
  `);
  const staticCheck = `
    import assert from 'node:assert/strict';
    import { revision } from '../revision.mjs';
    assert.equal(revision, 'committed');
  `;
  await write('scripts/check-asset-reachability.mjs', staticCheck);
  await write('scripts/report-web-bundle-reachability.mjs', staticCheck);
  const browserCheck = `
    import assert from 'node:assert/strict';
    import { readFile, appendFile } from 'node:fs/promises';
    import { basename, join } from 'node:path';
    import { revision } from '../revision.mjs';
    const flag = name => process.argv.find(arg => arg.startsWith(name + '='))?.split('=').slice(1).join('=');
    assert.equal(revision, 'dirty working tree', 'browser checks belong to primary checkout');
    const bundle = flag('--root');
    assert.equal(await readFile(join(bundle, 'index.html'), 'utf8'), 'committed');
    if (basename(process.argv[1]).startsWith('check-web')) {
      assert.equal(await readFile(join(flag('--config-root'), 'vercel.json'), 'utf8'), '{"headers":[]}');
    } else {
      const { stagedProbeHost } = await import(${JSON.stringify(new URL('../scripts/lib/desktopReleaseHost.mjs', import.meta.url).href)});
      const host = await stagedProbeHost(process.cwd(), bundle, flag('--host-commit'));
      assert.equal(basename(host.hostRoot), 'host');
    }
    await appendFile('browser-checks.txt', basename(process.argv[1]) + '\\n');
  `;
  await write('scripts/check-web-release-headers.mjs', browserCheck);
  await write('scripts/probe-player-build.mjs', browserCheck);
  git('add', '--', 'scripts', 'revision.mjs', 'vercel.json', ...HOST_FILES);
  git('commit', '--quiet', '-m', 'Committed bundle fixture');
  return { root, write, git, commit: git('rev-parse', 'HEAD') };
}

test('the primary checkout build lock rejects both clean routes before staging', async t => {
  const { root } = await tinyRepo(t);
  const buildRoot = join(root, 'build');
  const lock = await acquireReleaseBuildLock({ projectRoot: root, buildRoot });
  try {
    for (const publish of [false, true]) {
      await assert.rejects(buildCommittedHead({ projectRoot: root, publish }), /release build already active/);
      assert.deepEqual(await readdir(buildRoot), [basename(lock.lockDir)]);
    }
  } finally { await lock.release(); }
});

test('clean build and candidate export the same HEAD, and only the candidate verifies and publishes', async t => {
  const { root, write, commit } = await tinyRepo(t);
  await write('revision.mjs', 'export const revision = "dirty working tree";');
  await write('electron/main.cjs', 'throw new Error("dirty shell")');
  await write('scripts/lib/saveFileHost.cjs', 'throw new Error("dirty store")');
  await write('vercel.json', '{"headers":["dirty"]}');

  const guard = await buildCommittedHead({ projectRoot: root });
  assert.equal(guard.commit, commit);
  assert.deepEqual(await readdir(join(root, 'build')), []);
  await assert.rejects(readFile(join(root, 'browser-checks.txt')), { code: 'ENOENT' });

  const candidate = await buildCommittedHead({ projectRoot: root, publish: true });
  assert.equal(candidate.sourceCommit, commit);
  assert.equal(candidate.buildDigest, guard.digest);
  assert.equal(basename(candidate.target), `rc-${commit.slice(0, 12)}`);
  assert.equal(await readFile(join(candidate.target, 'web', 'index.html'), 'utf8'), 'committed');
  const receiptFile = join(candidate.target, 'release.json');
  const receipt = JSON.parse(await readFile(receiptFile, 'utf8'));
  assert.equal(receipt.sourceCommit, commit);
  assert.equal(receipt.buildDigest, guard.digest);
  assert.equal(await readFile(join(candidate.target, 'vercel.json'), 'utf8'), '{"headers":[]}');
  const verified = await readVerifiedCandidate(root, candidate.target);
  assert.equal(verified.webRoot, join(candidate.target, 'web'));
  assert.equal(verified.sourceCommit, commit);
  assert.equal(verified.buildDigest, guard.digest);
  assert.equal(verified.vercelConfigDigest, receipt.vercelConfigDigest);
  assert.equal(verified.hostRoot, join(candidate.target, 'host'));
  assert.equal(verified.hostDigest, receipt.hostDigest);
  assert.match(receipt.hostDigest, /^[a-f0-9]{64}$/);
  const requireHost = createRequire(join(verified.hostRoot, 'server.js'));
  assert.equal(requireHost('./scripts/lib/saveFileHost.cjs').SAVE_ROUTE, '/__spaceface_saves');
  assert.equal(typeof requireHost('./scripts/lib/gameServer.cjs').createGameServer, 'function');
  assert.deepEqual(verified.rules, []);
  assert.deepEqual(receipt.checks.map(check => check.name), [
    'clean bundle', 'asset reachability', 'bundle reachability', 'production headers', 'player smoke', 'bundle digest',
  ]);
  assert.deepEqual((await readFile(join(root, 'browser-checks.txt'), 'utf8')).trim().split('\n'), [
    'check-web-release-headers.mjs', 'probe-player-build.mjs',
  ]);
  await assert.rejects(buildCommittedHead({ projectRoot: root, publish: true }), /candidate: .* already exists/);
  assert.deepEqual(JSON.parse(await readFile(receiptFile, 'utf8')), receipt);
  await writeFile(join(candidate.target, 'vercel.json'), '{"headers":[]}\n');
  await assert.rejects(readVerifiedCandidate(root, candidate.target), /Vercel policy changed/);
  assert.deepEqual(await readdir(join(root, 'build')), [basename(candidate.target)]);
});

test('Play and rollback bind the same host, reject tampering and never execute web-root siblings', async t => {
  const { root, commit, write } = await tinyRepo(t);
  await write('revision.mjs', 'export const revision = "dirty working tree";');
  const candidate = await buildCommittedHead({ projectRoot: root, publish: true });
  const selected = await selectDesktopRelease(commit, root);
  const webRoot = join(candidate.target, 'web');
  const hostRoot = join(candidate.target, 'host');
  assert.equal(selected.hostRoot, hostRoot);
  const saveHost = createRequire(import.meta.url)(join(hostRoot, 'scripts/lib/saveFileHost.cjs'));
  assert.equal(typeof saveHost.createSaveFileHost, 'function', 'the packaged save host loads with its runtime dependencies');
  for (const argv of [[], ['--web-root', webRoot]]) {
    const launch = await resolvePlayerLaunch({ root, argv });
    assert.equal(launch.webRoot, webRoot);
    assert.equal(launch.hostRoot, hostRoot);
    assert.equal(launch.hostDigest, candidate.hostDigest);
  }
  await mkdir(join(root, 'other', 'web'), { recursive: true });
  await mkdir(join(root, 'other', 'host'));
  await writeFile(join(root, 'other', 'web', 'index.html'), 'custom');
  assert.equal((await resolvePlayerLaunch({ root, argv: ['--web-root=other/web'] })).hostRoot, root);
  const pin = join(root, 'build', 'player-release.json');
  const original = await readFile(pin, 'utf8');
  const entry = join(hostRoot, 'electron', 'main.cjs');
  await writeFile(entry, 'throw new Error("untrusted")');
  await assert.rejects(resolvePlayerLaunch({ root, argv: [] }), /host files or digest changed/);
  const receipt = join(candidate.target, 'release.json');
  const forged = { ...JSON.parse(await readFile(receipt, 'utf8')), hostDigest: (await digestTree(hostRoot)).digest };
  await writeFile(receipt, JSON.stringify(forged));
  await assert.rejects(resolvePlayerLaunch({ root, argv: [] }), /selection no longer matches/);
  await assert.rejects(selectDesktopRelease(commit, root), /does not match commit/);
  await assert.rejects(resolvePlayerLaunch({ root, argv: ['--web-root', webRoot] }), /does not match commit/);
  assert.equal(await readFile(pin, 'utf8'), original);
});

test('the clean build rejects a committed import supplied only by the working tree', async t => {
  const { root, write, git } = await tinyRepo(t);
  await write('revision.mjs', 'export { revision } from "./uncommitted.mjs";');
  await write('uncommitted.mjs', 'export const revision = "not checked in";');
  git('add', '--', 'revision.mjs');
  git('commit', '--quiet', '-m', 'Committed broken import');

  await assert.rejects(buildCommittedHead({ projectRoot: root, publish: true }), /Build clean bundle/);
  const buildRoot = join(root, 'build');
  assert.deepEqual(await readdir(buildRoot), []);
  const lock = await acquireReleaseBuildLock({ projectRoot: root, buildRoot });
  await lock.release();
  assert.equal(await readFile(join(root, 'uncommitted.mjs'), 'utf8'), 'export const revision = "not checked in";');
});

test('the clean build stops a timed-out child and clears only its own staging', async t => {
  const { root, write, git } = await tinyRepo(t);
  await write('scripts/build-bundle.mjs', 'setInterval(() => {}, 10_000);');
  git('add', '--', 'scripts/build-bundle.mjs');
  git('commit', '--quiet', '-m', 'Fixture build waits forever');
  const prior = join(root, 'build', 'rc-earlier');
  await mkdir(prior, { recursive: true });
  await writeFile(join(prior, 'release.json'), 'earlier');

  await assert.rejects(buildCommittedHead({ projectRoot: root, buildTimeoutMs: 2_500 }), /Build clean bundle: exceeded/);
  assert.deepEqual(await readdir(join(root, 'build')), ['rc-earlier']);
  assert.equal(await readFile(join(prior, 'release.json'), 'utf8'), 'earlier');
});
