#!/usr/bin/env node
// Publish one staged place release GLB when full build is blocked on lock.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectReleaseAssetPair } from '../src/contracts/assetReleaseValidation.js';
import { assertOrdinaryPlaceRelease } from './lib/packReleaseCatalog.mjs';
import { publishFileSetTransaction } from '../tools/art/lib/multiFileTransaction.mjs';
import {
  parseReleaseGlbPayload,
  validateKtx2MaterialRolePayloads,
} from '../tools/art/lib/ktx2MaterialRoleValidation.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(JSON.stringify(await publishStagedPlace(process.argv[2]), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

export async function publishStagedPlace(partId, root = ROOT) {
  if (!/^place_[a-z0-9_]+$/.test(partId || '')) {
    throw new Error('usage: patch-single-release-place.mjs <place_part_id>');
  }

  const source = `assets/ships/parts/places/${partId}.glb`;
  const release = `assets/ships/release/parts/places/${partId}.glb`;
  const staged = `assets/ships/release.__building/parts/places/${partId}.glb`;
  const manifestPath = resolve(root, 'assets/ships/release/release_manifest.json');
  assertOrdinaryPlaceRelease(partId, release);

  if (!existsSync(resolve(root, staged))) {
    throw new Error(`missing staged release: ${staged}`);
  }

  // A place part staged through the generic sg04 pipeline encodes every texture slot UASTC;
  // place releases require per-role profiles (albedo/emissive ETC1S+sRGB, ORM ETC1S+linear,
  // normals UASTC). Refuse wrong-tool staging before it reaches the published tree — stage
  // places exclusively through scripts/build-place-release-assets.mjs.
  const stagedBytes = readFileSync(resolve(root, staged));
  try {
    const parsed = parseReleaseGlbPayload(stagedBytes, `staged release ${partId}`);
    validateKtx2MaterialRolePayloads(parsed.gltf, parsed.binary, `staged release ${partId}`);
  } catch (err) {
    throw new Error(`${err.message} — stage places via scripts/build-place-release-assets.mjs`);
  }

  const sourceBytes = readFileSync(resolve(root, source));
  const pair = inspectReleaseAssetPair(source, staged, { root });
  if (!pair.ok) {
    throw new Error(JSON.stringify(pair.issues, null, 2));
  }

  const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
  const manifestBytes = readFileSync(manifestPath);
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  const releasePath = resolve(root, release);
  const entry = {
    id: partId,
    kind: 'part:places',
    source,
    release,
    sourceSha256: sha256(sourceBytes),
    releaseSha256: sha256(stagedBytes),
    sourceBytes: sourceBytes.length,
    releaseBytes: stagedBytes.length,
    textures: pair.release.metrics.textureCount,
    ktx2Textures: pair.release.metrics.ktx2TextureCount,
    meshoptBufferViews: pair.release.metrics.meshoptBufferViewCount,
    contractNodeCount: pair.release.metrics.contractNodeNames.length,
  };
  if (!Array.isArray(manifest.assets)) throw new Error('release manifest requires an assets array');
  const matches = manifest.assets.filter((a) => a.id === partId || a.release === release);
  if (matches.length > 1 || matches.some((a) => a.id !== partId || a.release !== release || a.source !== source)) {
    throw new Error(`conflicting release manifest binding for ${partId}`);
  }
  if (matches.length) manifest.assets[manifest.assets.indexOf(matches[0])] = entry;
  else manifest.assets.push(entry);
  const nextManifest = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);

  // Recheck the exact validated payloads under the same transaction as the
  // ledger. A failed validation or a concurrent edit must leave both intact.
  await publishFileSetTransaction({
    files: [
      {
        path: releasePath, bytes: stagedBytes,
        expectedCurrentSha256: existsSync(releasePath) ? sha256(readFileSync(releasePath)) : null,
        validate(path, bytes) {
          if (!bytes.equals(stagedBytes)) throw new Error(`staged release changed for ${partId}`);
          const checked = inspectReleaseAssetPair(source, path, { root });
          if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
        },
      },
      {
        path: manifestPath, bytes: nextManifest, expectedCurrentSha256: sha256(manifestBytes),
        validate(_path, bytes) {
          if (!bytes.equals(nextManifest)) throw new Error(`staged manifest changed for ${partId}`);
        },
      },
    ],
    guards: [
      { path: resolve(root, source), expectedCurrentSha256: entry.sourceSha256 },
      { path: resolve(root, staged), expectedCurrentSha256: entry.releaseSha256 },
    ],
  });
  return { partId, releaseBytes: entry.releaseBytes, pairOk: pair.ok };
}
