// PQ-022 Phase H1 — static readiness for the one-use headed corridor-asset presentation cell.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import manifest, {
  createPq022CorridorAssetLeavesManifest,
  PQ022_CORRIDOR_ASSET_LEAVES_FIXED_SEED,
} from '../scripts/validation-manifests/pq022-corridor-asset-leaves.mjs';
import { loadValidationManifestById } from '../scripts/lib/validationManifestRegistry.mjs';

const ROOT = new URL('../', import.meta.url);
const read = (relative) => readFileSync(new URL(relative, ROOT), 'utf8');
const abs = (relative) => fileURLToPath(new URL(relative, ROOT));
const probe = () => read('scripts/probe-pq022-corridor-asset-leaves.mjs');

test('pq022-corridor-asset-leaves is a one-use fixed-seed Browser acceptance manifest', () => {
  assert.equal(manifest.id, 'pq022-corridor-asset-leaves');
  assert.equal(manifest.runtimeKind, 'browser');
  assert.equal(manifest.mode, 'acceptance');
  assert.deepEqual(manifest.commandArgs, ['scripts/probe-pq022-corridor-asset-leaves.mjs']);
  assert.equal(manifest.requireBrokerClaim, true);
  assert.equal(manifest.maxLaunchesPerCandidate, 1);
  assert.equal(manifest.fixedSeed, PQ022_CORRIDOR_ASSET_LEAVES_FIXED_SEED);
  assert.equal(PQ022_CORRIDOR_ASSET_LEAVES_FIXED_SEED, 47);
  assert.equal(manifest.timeoutMs, 540_000);
  assert.match(manifest.artifactRoot.replace(/\\/g, '/'), /^\.devshots\/pq022-corridor-asset-leaves$/);
  assert.equal(createPq022CorridorAssetLeavesManifest({ timeoutMs: 1234 }).timeoutMs, 1234);
});

test('every source path declared by the manifest exists', () => {
  const missing = [];
  for (const group of ['regressionSourcePaths', 'productionSourcePaths', 'harnessSourcePaths']) {
    assert.ok(manifest[group].length > 0, `${group} must not be empty`);
    for (const relative of manifest[group]) {
      if (!existsSync(abs(relative))) missing.push(`${group}: ${relative}`);
    }
  }
  assert.deepEqual(missing, [], `manifest declares missing paths: ${missing.join(', ')}`);
});

test('deterministic asset, relay, static, and sim gates precede claim issue', () => {
  assert.deepEqual(manifest.fastGateCommands, [
    'npm run check:pq022:corridor-assets',
    'npm run check:pq022:relay-collar',
    'node --test test/pq022-corridor-asset-set-contract.test.mjs test/pq022-corridor-asset-leaves-h1-manifest.test.mjs',
    'npm run check:sim:compare',
  ]);
});

test('the tracked registry resolves pq022-corridor-asset-leaves', async () => {
  const registered = await loadValidationManifestById({
    root: fileURLToPath(ROOT),
    id: 'pq022-corridor-asset-leaves',
  });
  assert.equal(registered.id, manifest.id);
  assert.match(registered.__trackedManifest.relativePath, /pq022-corridor-asset-leaves\.mjs$/);
});

test('relay, sector, and traffic fixtures retain their shipped production owners', () => {
  const source = probe();
  for (const required of [
    "sf.registry.get('world')",
    'world.enterSector(wantedSectorId',
    "import('/src/systems/asteroidSites.js')",
    'asteroidSites._ensureBeacon(site)',
    "import('/src/systems/ships.js')",
    'makeShipEntitySpec(def.ship',
    "sf.registry.get('traffic')",
    'owner._stampTrafficDurableIdentity(entity',
    'owner._assignManifest(entity',
    'wholeShipVisualForEntity(entity)',
    "for (const role of ['courier', 'hauler', 'miner'])",
    'distributionClaim: false',
  ]) assert.ok(source.includes(required), `missing production-owner contract: ${required}`);
  assert.doesNotMatch(source, /entity\.data\.trafficRole\s*=/,
    'the harness must ask the traffic owner to stamp the role');
  assert.doesNotMatch(source, /(?:entity|player)\.presentationAdmission\s*=(?!=)/,
    'the harness must not assign authored admission state');
});

test('the report carries exact manifest hashes, bounded fixture disclosure, failure artifacts, and no H1 performance claim', () => {
  const source = probe();
  for (const required of [
    "assets', 'ships', 'parts', 'parts_manifest.json'",
    "assets', 'ships', 'release', 'release_manifest.json'",
    'sourceSha256: releaseRow.sourceSha256',
    'releaseSha256: releaseRow.releaseSha256',
    "path.join(ARTIFACT_ROOT, 'failure-row7.png')",
    "path.join(ARTIFACT_ROOT, 'report.json')",
    'informational_contended: true',
    'noPerformanceEvidence: true',
    'Matched performance remains Phase H3',
  ]) assert.ok(source.includes(required), `missing evidence boundary: ${required}`);
  assert.doesNotMatch(source, /renderer\.info(?:\.|\[)|performance\.now\(|requestAnimationFrame\(/,
    'H1 must not collect a renderer/per-frame performance sample');
});
