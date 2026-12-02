import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

import { candidatePreviewReceiptPath, RELEASE_CANDIDATE_SCHEMA, webReleaseVerificationSteps } from '../scripts/deploy-web.mjs';
import { resolvePlayerLaunchRoot } from '../scripts/launch-player.mjs';
import { digestTree, RELEASE_BUILD_RECEIPT, RELEASE_RECEIPT_FILE } from '../scripts/lib/releasePackaging.mjs';
import { selectDesktopRelease } from '../scripts/release-rollback.mjs';

const first = '1234567890ab' + '1'.repeat(28);
const second = 'abcdef012345' + '2'.repeat(28);

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'sf-release-rollback-'));
  assert.equal(dirname(root), resolve(tmpdir()));
  t.after(() => rm(root, { recursive: true, force: true }));
  const json = (file, data) => writeFile(file, JSON.stringify(data), 'utf8');
  async function candidate(commit) {
    const parent = join(root, 'build', `rc-${commit.slice(0, 12)}`);
    const webRoot = join(parent, 'web');
    const vercel = '{"headers":[]}';
    await mkdir(webRoot, { recursive: true });
    await writeFile(join(webRoot, 'index.html'), commit);
    await writeFile(join(parent, 'vercel.json'), vercel);
    const { digest: buildDigest } = await digestTree(webRoot);
    await json(join(webRoot, RELEASE_RECEIPT_FILE), { schema: RELEASE_BUILD_RECEIPT, output: { digest: buildDigest } });
    const vercelConfigDigest = createHash('sha256').update(vercel).digest('hex');
    const checks = ['clean bundle', ...webReleaseVerificationSteps().map(step => step.name), 'bundle digest'];
    await json(join(parent, 'release.json'), { schema: RELEASE_CANDIDATE_SCHEMA, sourceCommit: commit,
      buildDigest, vercelConfigDigest, webRoot: 'web', checks: checks.map(name => ({ name, outcome: 'passed' })) });
    return { sourceCommit: commit, buildDigest, vercelConfigDigest, webRoot };
  }
  const preview = ({ webRoot, ...identity }, url) => ({ schema: 'spaceface.webPreview.v2', ...identity, url, smokeVerified: true });
  await mkdir(join(root, 'build', 'web-previews'), { recursive: true });
  return { root, json, candidate, preview };
}

test('rollback selects a prior verified candidate while an explicit frozen root wins', async t => {
  const { root, json, candidate, preview } = await fixture(t);
  assert.equal(await resolvePlayerLaunchRoot({ root, argv: [] }), null);
  const earlier = await candidate(first);
  const recent = await candidate(second);
  await json(candidatePreviewReceiptPath(root, first), preview(earlier, 'https://earlier.vercel.app/'));
  await json(join(root, 'build', 'web-preview.json'), preview(recent, 'https://recent.vercel.app/'));

  await selectDesktopRelease(second, root);
  assert.equal(await resolvePlayerLaunchRoot({ root, argv: [] }), recent.webRoot);
  const rollback = await selectDesktopRelease('1234567', root);
  assert.equal(rollback.webRoot, earlier.webRoot);
  assert.equal(rollback.webCommand, 'vercel promote https://earlier.vercel.app');
  assert.equal(await resolvePlayerLaunchRoot({ root, argv: [] }), earlier.webRoot);
  assert.equal(await resolvePlayerLaunchRoot({ root, argv: [`--web-root=${recent.webRoot}`] }), recent.webRoot);
  assert.equal((await readdir(join(root, 'build'))).some(name => name.includes('.staging-')), false);
});

test('digest or header policy mismatch leaves no web rollback command', async t => {
  const { root, json, candidate, preview } = await fixture(t);
  const earlier = await candidate(first);
  const good = preview(earlier, 'https://earlier.vercel.app/');
  const history = candidatePreviewReceiptPath(root, first);
  await json(history, { ...good, buildDigest: '0'.repeat(64) });
  await json(join(root, 'build', 'web-preview.json'), { ...good, vercelConfigDigest: '0'.repeat(64) });
  await json(join(root, 'build', 'web-production.json'), { ...good, url: 'https://elsewhere.example/?command=promote' });
  assert.equal((await selectDesktopRelease(first, root)).webCommand, null);
  await json(history, good);
  assert.equal((await selectDesktopRelease(first, root)).webCommand, 'vercel promote https://earlier.vercel.app');
});

test('corrupt candidates cannot replace a selection, and a stale selection refuses to launch', async t => {
  const { root, json, candidate } = await fixture(t);
  const earlier = await candidate(first);
  const recent = await candidate(second);
  await selectDesktopRelease(first, root);
  const selectionFile = join(root, 'build', 'player-release.json');
  const old = await readFile(selectionFile, 'utf8');
  await writeFile(join(recent.webRoot, 'index.html'), 'changed');
  await assert.rejects(selectDesktopRelease(second, root), /bytes do not match/);
  assert.equal(await readFile(selectionFile, 'utf8'), old);
  const selected = JSON.parse(old);
  await json(selectionFile, { ...selected, buildDigest: '0'.repeat(64) });
  await assert.rejects(resolvePlayerLaunchRoot({ root, argv: [] }), /selection no longer matches/);
  assert.equal(await resolvePlayerLaunchRoot({ root, argv: ['--web-root', earlier.webRoot] }), earlier.webRoot);
});
