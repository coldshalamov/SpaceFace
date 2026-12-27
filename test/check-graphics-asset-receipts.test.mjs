import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileRecord, glbMetrics, verifyAssetReceipt } from '../scripts/lib/graphics-asset-receipts.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SRC_GLB = 'assets/ships/parts/hulls/hull_starter.glb';
const REL_GLB = 'assets/ships/release/parts/hulls/hull_starter.glb';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'receipts-cov-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const path of [SRC_GLB, REL_GLB]) {
    mkdirSync(resolve(root, path, '..'), { recursive: true });
    copyFileSync(join(ROOT, path), join(root, path));
  }
  const src = fileRecord(root, SRC_GLB), rel = fileRecord(root, REL_GLB);
  const release = {
    id: 'hull_starter', source: SRC_GLB, release: REL_GLB,
    sourceSha256: src.sha256, sourceBytes: src.bytes,
    releaseSha256: rel.sha256, releaseBytes: rel.bytes,
  };
  const part = {
    id: release.id, file: 'hulls/hull_starter.glb', bytes: src.bytes,
    tris: glbMetrics(root, SRC_GLB).triangles,
  };
  const verify = () => verifyAssetReceipt(root, release, part);
  return { root, release, part, verify };
}

test('matching source, part and release records pass', t => {
  const result = fixture(t).verify();
  assert.deepEqual(result.failures, []);
  assert.equal(result.ok, true);
});

for (const field of ['source', 'release']) {
  test('a single corrupted ' + field + ' byte identifies the asset and both hashes', t => {
    const { root, release, verify } = fixture(t);
    const path = release[field];
    const bytes = readFileSync(join(root, path));
    bytes[bytes.length - 1] ^= 0xff;
    writeFileSync(join(root, path), bytes);
    const corrupt = fileRecord(root, path);
    assert.equal(corrupt.bytes, release[field + 'Bytes']);
    assert.notEqual(corrupt.sha256, release[field + 'Sha256']);
    const result = verify();
    assert.equal(result.ok, false);
    const failure = result.failures.find(f => f.field === field + 'Sha256');
    assert.equal(failure.asset, 'hull_starter');
    assert.equal(failure.manifest, 'release_manifest.json');
    assert.equal(failure.path, path);
    assert.equal(failure.expected, release[field + 'Sha256']);
    assert.equal(failure.actual, corrupt.sha256);
  });
}

test('the parts manifest is checked against its declared file, even when the release uses other art', t => {
  const { root, part, verify } = fixture(t);
  const alternate = 'assets/ships/parts/hulls/alternate.glb';
  copyFileSync(join(root, REL_GLB), join(root, alternate));
  part.file = 'hulls/alternate.glb';
  const { bytes } = fileRecord(root, alternate);
  part.bytes = bytes;
  part.tris = glbMetrics(root, alternate).triangles;
  assert.deepEqual(verify().failures, []);
  part.bytes++;
  const result = verify();
  assert.equal(result.ok, false);
  const mismatch = result.failures.find(f => f.field === 'bytes' && f.manifest === 'parts_manifest.json');
  assert.equal(mismatch.asset, part.id);
  assert.equal(mismatch.path, alternate);
  assert.equal(mismatch.expected, bytes);
  assert.equal(mismatch.actual, bytes + 1);
});
