import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

import {
  assertBundleBytes, candidatePreviewReceiptPath, promotablePreview, readPromotionPreview,
  RELEASE_CANDIDATE_SCHEMA, verifiedPreviewForBundle, webReleaseVerificationSteps,
} from '../scripts/deploy-web.mjs';
import { digestTree, RELEASE_BUILD_RECEIPT, RELEASE_RECEIPT_FILE } from '../scripts/lib/releasePackaging.mjs';

test('the prebuilt copy must contain the verified bundle, even when its receipt looks intact', async t => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-deploy-identity-'));
  assert.equal(dirname(root), resolve(tmpdir()));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'bundle');
  const staged = join(root, 'static');
  await mkdir(source);
  await writeFile(join(source, 'index.html'), '<script src="main.js"></script>');
  await writeFile(join(source, 'main.js'), 'export const revision = 1;');
  const { digest } = await digestTree(source);
  const receipt = { schema: RELEASE_BUILD_RECEIPT, output: { digest } };
  await writeFile(join(source, RELEASE_RECEIPT_FILE), JSON.stringify(receipt));
  await cp(source, staged, { recursive: true });
  assert.equal((await assertBundleBytes(staged, digest)).digest, digest);

  await writeFile(join(staged, 'main.js'), 'export const revision = 2;');
  await assert.rejects(assertBundleBytes(staged, digest), /bytes do not match/);
  await writeFile(join(staged, RELEASE_RECEIPT_FILE), JSON.stringify({ ...receipt, output: { digest: 'a'.repeat(64) } }));
  await assert.rejects(assertBundleBytes(staged, digest), /receipt changed/);
});

test('show links and promotion accept only digest-bound previews with the full smoke', () => {
  const digest = 'a'.repeat(64);
  const preview = { schema: 'spaceface.webPreview.v2', url: 'https://show.vercel.app/', buildDigest: digest, smokeVerified: true };
  assert.equal(verifiedPreviewForBundle(preview, digest), preview);
  assert.equal(verifiedPreviewForBundle(preview, 'b'.repeat(64)), null);
  assert.equal(verifiedPreviewForBundle({ ...preview, smokeVerified: false }), null);
  assert.equal(verifiedPreviewForBundle({ ...preview, schema: 'spaceface.webPreview.v1' }), null);
  assert.equal(promotablePreview(preview), null);
  const candidatePreview = { ...preview, sourceCommit: 'e'.repeat(40), vercelConfigDigest: 'b'.repeat(64) };
  assert.equal(promotablePreview(candidatePreview), candidatePreview);
  assert.equal(promotablePreview({ ...candidatePreview, url: 'https://example.com/' }), null);
  assert.equal(promotablePreview({ ...candidatePreview, url: 'https://show.vercel.app/elsewhere' }), null);
});

test('production promotion requires the matching preview history, policy and packaged bytes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-promotion-identity-'));
  assert.equal(dirname(root), resolve(tmpdir()));
  t.after(() => rm(root, { recursive: true, force: true }));
  const sourceCommit = 'ee'.repeat(20);
  const candidateRoot = join(root, 'build', `rc-${sourceCommit.slice(0, 12)}`);
  const webRoot = join(candidateRoot, 'web');
  const bundle = join(webRoot, 'index.html');
  const policy = join(candidateRoot, 'vercel.json');
  const headers = '{"headers":[]}';
  const latest = join(root, 'build', 'web-preview.json');
  const history = candidatePreviewReceiptPath(root, sourceCommit);
  const json = (file, value) => writeFile(file, JSON.stringify(value), 'utf8');
  await mkdir(webRoot, { recursive: true });
  await mkdir(dirname(history), { recursive: true });
  await writeFile(bundle, '<p>Verified release.</p>');
  await writeFile(policy, headers);
  const { digest: buildDigest } = await digestTree(webRoot);
  const vercelConfigDigest = createHash('sha256').update(headers).digest('hex');
  await json(join(webRoot, RELEASE_RECEIPT_FILE), { schema: RELEASE_BUILD_RECEIPT, output: { digest: buildDigest } });
  await json(join(candidateRoot, 'release.json'), {
    schema: RELEASE_CANDIDATE_SCHEMA, sourceCommit, buildDigest, vercelConfigDigest, webRoot: 'web',
    checks: ['clean bundle', ...webReleaseVerificationSteps().map(step => step.name), 'bundle digest']
      .map(name => ({ name, outcome: 'passed' })),
  });
  const preview = { schema: 'spaceface.webPreview.v2', url: 'https://verified-preview.vercel.app/',
    sourceCommit, buildDigest, vercelConfigDigest, smokeVerified: true };
  await json(history, preview);
  await json(latest, preview);
  assert.deepEqual(await readPromotionPreview(root), preview);

  await json(latest, { ...preview, url: 'https://some-other-preview.vercel.app/' });
  await assert.rejects(readPromotionPreview(root), /does not match its candidate preview history/);
  await json(latest, preview);

  await writeFile(policy, `${headers}\n`);
  await assert.rejects(readPromotionPreview(root), /Vercel policy changed/);
  await writeFile(policy, headers);

  await writeFile(bundle, '<p>Unverified replacement.</p>');
  await assert.rejects(readPromotionPreview(root), /bytes do not match the verified digest/);
});
