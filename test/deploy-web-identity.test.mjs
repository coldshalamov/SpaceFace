import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

import { assertBundleBytes, promotablePreview, verifiedPreviewForBundle } from '../scripts/deploy-web.mjs';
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
});
