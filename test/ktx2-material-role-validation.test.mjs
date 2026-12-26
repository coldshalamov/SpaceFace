import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  expectedKtx2ProfileForRole,
  parseReleaseGlbPayload,
  validateKtx2MaterialRolePayloads,
} from '../tools/art/lib/ktx2MaterialRoleValidation.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('material roles require explicit codec and transfer-function profiles', () => {
  assert.equal(expectedKtx2ProfileForRole('baseColorTexture').profile, 'ETC1S-sRGB');
  assert.equal(expectedKtx2ProfileForRole('normalTexture').profile, 'UASTC-linear');
  assert.equal(expectedKtx2ProfileForRole('metallicRoughnessTexture').profile, 'ETC1S-linear');
  assert.equal(expectedKtx2ProfileForRole('occlusionTexture').profile, 'ETC1S-linear');
  assert.throws(() => expectedKtx2ProfileForRole('unknownTexture'), /unsupported/);
});

test('the SG-04 fighter has UASTC textures, role-correct transfer functions and complete mip chains', () => {
  const parsed = parseReleaseGlbPayload(
    readFileSync(resolve(ROOT, 'assets/ships/release/parts/hulls/hull_fighter.glb')),
    'fighter release fixture',
  );
  const report = validateKtx2MaterialRolePayloads(
    parsed.gltf,
    parsed.binary,
    'fighter release fixture',
    { uastcOnly: true },
  );
  assert.equal(report.textureCount, parsed.gltf.textures.length);
  assert.ok(report.textures.every((texture) => texture.levels > 1));
  for (const [role, profile] of Object.entries({
    baseColorTexture: 'UASTC-sRGB', normalTexture: 'UASTC-linear',
    metallicRoughnessTexture: 'UASTC-linear', occlusionTexture: 'UASTC-linear',
  })) {
    assert.equal(report.textures.find(t => t.roles.includes(role))?.profile, profile, role);
  }
  assert.throws(() => validateKtx2MaterialRolePayloads(parsed.gltf, parsed.binary), /require ETC1S-sRGB/,
    'the mixed-codec builder must still reject this UASTC-only release');
});
