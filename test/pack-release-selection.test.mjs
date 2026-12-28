import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { resolveSelectedPlaceAssets } from '../scripts/build-place-release-assets.mjs';
import { packReleaseForPlace } from '../scripts/lib/packReleaseCatalog.mjs';
import { publishStagedPlace } from '../scripts/patch-single-release-place.mjs';
import { inspectReleaseAssetPair } from '../src/contracts/assetReleaseValidation.js';
import {
  PACK_RELEASE_ASSETS,
  buildPackReleaseAssets,
  parsePackReleaseArgs,
  patchPackManifestRows,
  selectPackReleaseAssets,
  validateCompletePackBuild,
  validatePatchedPackManifest,
} from '../scripts/build-pack-release-assets.mjs';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const repoBytes = (path) => readFileSync(new URL('../' + path, import.meta.url));

test('registered pack bodies retain their authored maps and cannot be overwritten by a dev copy', async () => {
  const manifest = JSON.parse(repoBytes('assets/ships/parts/parts_manifest.json'));
  const slots = {
    place_comms_array: 8, place_customs_pylon: 6, place_drill_platform_cold: 12,
    place_pirate_sensor_mast: 14, place_aftermath_wreck_liner_bow_authored_down: 5,
  };
  for (const [id, expected] of Object.entries(slots)) {
    const part = manifest.parts.find((row) => row.id === id);
    const release = 'assets/ships/release/parts/' + part.file;
    const pack = packReleaseForPlace(id, release);
    assert.equal(pack, selectPackReleaseAssets([id])[0]);
    assert.match(pack.source, /^assets\/incubator\//);
    const pair = inspectReleaseAssetPair(pack.source, release);
    assert.ok(pair.ok, id + ' ' + JSON.stringify(pair.issues));
    assert.equal(pair.release.metrics.materialTextureSlotCount, expected, id);
    assert.throws(() => resolveSelectedPlaceAssets(manifest, ['place_lane_pin', id]), /build-pack-release-assets/);
    await assert.rejects(publishStagedPlace(id, 'no-staging-expected'), /build-pack-release-assets/);
    assert.throws(() => packReleaseForPlace('place_alias', release), /id\/path conflict/);
    assert.throws(() => packReleaseForPlace(id, 'other.glb'), /id\/path conflict/);
  }
  assert.equal(resolveSelectedPlaceAssets(manifest, ['place_lane_pin'])[0].source,
    'assets/ships/parts/places/place_lane_pin.glb');
});

test('liners use one complete, packed surface per level, including inside the cut', () => {
  for (const stem of ['deb_liner_hull_panel', 'wreck_liner_boatbay', 'wreck_liner_bow']) {
    for (const tail of ['', '_authored_down']) {
      const id = 'place_aftermath_' + stem + tail;
      const bytes = repoBytes('assets/ships/release/parts/places/' + id + '.glb');
      const model = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
      assert.equal(model.meshes.length, tail ? 3 : 1, id);
      assert.equal(model.materials.length, 1, id);
      const [material] = model.materials;
      const pbr = material.pbrMetallicRoughness;
      assert.equal(material.extras.spacefaceMaterialRole, 'mechanical', id);
      const maps = [pbr.baseColorTexture, material.emissiveTexture, material.normalTexture, pbr.metallicRoughnessTexture];
      assert.equal(new Set(maps.map(map => map.index)).size, 4, id);
      assert.equal(material.occlusionTexture.index, pbr.metallicRoughnessTexture.index, id);
      for (const mesh of model.meshes) {
        assert.equal(mesh.primitives.length, 1, id);
        const [body] = mesh.primitives;
        assert.equal(body.material, 0, id);
        for (const attribute of ['TANGENT', 'NORMAL', 'TEXCOORD_0']) {
          assert.ok(Number.isInteger(body.attributes[attribute]), id + ' ' + attribute);
        }
      }
    }
  }
});

test('single-place promotion leaves live bytes and manifest alone on a mismatched body', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'sf-ordinary-place-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, bytes) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
    return file;
  };
  const source = 'assets/ships/parts/places/place_lane_pin.glb';
  const release = 'assets/ships/release/parts/places/place_lane_pin.glb';
  const staged = release.replace('/release/', '/release.__building/');
  put(source, repoBytes(source));
  const live = put(release, 'previous');
  const ledger = put('assets/ships/release/release_manifest.json', '{"assets":[]}');
  put(staged, repoBytes('assets/ships/release/parts/places/place_pirate_sensor_mast.glb'));
  await assert.rejects(publishStagedPlace('place_lane_pin', root), /release\.primitiveTopology/);
  assert.equal(readFileSync(live, 'utf8'), 'previous');
  assert.equal(readFileSync(ledger, 'utf8'), '{"assets":[]}');
  const valid = repoBytes(release);
  put(staged, valid);
  await publishStagedPlace('place_lane_pin', root);
  assert.equal(hash(readFileSync(live)), hash(valid));
  assert.equal(JSON.parse(readFileSync(ledger)).assets[0].releaseSha256, hash(valid));
});

function builtEntry(asset) {
  const sourcePayload = Buffer.from(`source:${asset.id}`);
  const releasePayload = Buffer.from(`release:${asset.id}`);
  return {
    ...asset, sourcePayload, releasePayload,
    sourceBytes: sourcePayload.length, releaseBytes: releasePayload.length,
    sourceSha256: hash(sourcePayload), releaseSha256: hash(releasePayload),
    textures: 1, ktx2Textures: 1, meshoptBufferViews: 1, contractNodeCount: 1,
    materialContractSignature: hash(Buffer.from('material contract')),
    ktx2PayloadValidation: { textureCount: 1 },
  };
}

test('default retains the full pack; explicit selection uses canonical order', () => {
  assert.equal(selectPackReleaseAssets(), PACK_RELEASE_ASSETS);
  assert.equal(selectPackReleaseAssets().length, 75);
  const ids = [PACK_RELEASE_ASSETS[8].id, PACK_RELEASE_ASSETS[2].id];
  assert.deepEqual(selectPackReleaseAssets(ids), [PACK_RELEASE_ASSETS[2], PACK_RELEASE_ASSETS[8]]);
  assert.deepEqual(parsePackReleaseArgs([]), {});
  assert.deepEqual(parsePackReleaseArgs([`--only=${ids.join(',')}`]), { onlyIds: [...ids].reverse() });
  assert.deepEqual(parsePackReleaseArgs(['--only', ids.join(',')]), { onlyIds: [...ids].reverse() });
});

test('invalid selections fail before manifests or build outputs are touched', async () => {
  const id = PACK_RELEASE_ASSETS[0].id;
  for (const onlyIds of [[], [''], [' '], ['missing-pack-asset'], [id, id], [id, ` ${id} `], [id, ''], null, id]) {
    assert.throws(() => selectPackReleaseAssets(onlyIds));
    await assert.rejects(buildPackReleaseAssets({ onlyIds, root: 'this-path-must-never-be-opened' }),
      /asset ID|onlyIds/);
  }
  for (const args of [['--only='], ['--only'], [`--only=${id},`], [`--only=${id}`, `--only=${id}`], ['--other']]) {
    assert.throws(() => parsePackReleaseArgs(args));
  }
});

test('partial publication changes selected rows only and preserves unrelated order/content', () => {
  const selected = [PACK_RELEASE_ASSETS[1], PACK_RELEASE_ASSETS[4]];
  const built = selected.map(builtEntry);
  const untouched = { ...PACK_RELEASE_ASSETS[2], releaseSha256: 'old-hash', nested: { preserve: true } };
  const before = { version: 1, assets: [untouched, { ...selected[1], releaseSha256: 'old-selected' }] };
  const snapshot = structuredClone(before);
  const after = patchPackManifestRows(before, built, selected);
  assert.deepEqual(before, snapshot, 'input manifest is immutable');
  assert.deepEqual(after.assets[0], untouched);
  assert.deepEqual(after.assets.map((row) => row.id), [untouched.id, selected[1].id, selected[0].id]);
  assert.equal(validatePatchedPackManifest(before, after, built, selected), true);
  const foreignEdit = structuredClone(after);
  foreignEdit.assets[0].nested.preserve = false;
  assert.throws(() => validatePatchedPackManifest(before, foreignEdit, built, selected), /untouched row/);
  const removedRow = structuredClone(after);
  removedRow.assets.shift();
  assert.throws(() => validatePatchedPackManifest(before, removedRow, built, selected), /order|membership/);
});

test('subset validation cannot silently replace the full-build default or alter canonical bindings', () => {
  const selected = [PACK_RELEASE_ASSETS[1], PACK_RELEASE_ASSETS[4]];
  const built = selected.map(builtEntry);
  assert.equal(validateCompletePackBuild(built, selected), true);
  assert.throws(() => validateCompletePackBuild(built), /75 selected assets/);
  assert.throws(() => validateCompletePackBuild(built.slice(0, 1), selected), /2 selected assets/);
  assert.throws(() => validateCompletePackBuild([...built].reverse(), selected), /order|membership/);
  assert.throws(() => validateCompletePackBuild(built, [...selected].reverse()), /canonical order/);
  assert.throws(() => validateCompletePackBuild(built, [{ ...selected[0], release: 'other.glb' }, selected[1]]), /bindings/);
});
