import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FLIPBOOK_SHEETS, flipbookSheetPath } from '../src/render/combat/flipbookSprites.js';
import { WORLD_SITE_ASSET_BINDINGS } from '../src/data/worldSiteAssetBindings.js';

test('packaging parity gate owns the dynamic asset reachability contract', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(
    pkg.scripts['check:m6:packaging'],
    /test\/asset-reachability-dynamic-assets\.test\.mjs/,
    'the packaging gate must run the dynamic-registry regression test before its bundle probe',
  );
});

test('asset reachability reports every dynamic runtime media registry', () => {
  const result = spawnSync(
    process.execPath,
    ['scripts/check-asset-reachability.mjs', '--json'],
    { cwd: new URL('..', import.meta.url), encoding: 'utf8' },
  );

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(
    result.stdout.trimStart(),
    /^\{/,
    '--json must emit a machine-readable report instead of the human summary',
  );

  const report = JSON.parse(result.stdout);
  assert.equal(report.pass, true, JSON.stringify(report.issues));
  assert.ok(report.dynamicRegistries.modelTruthRuntime.includes(
    'assets/ships/release/parts/places/place_ceres_section_cradle.glb'));
  // World-site pins are generated from the release manifest (ASSET-BIND-2): the
  // literal GLB path left src, so the binding pins carry source/release paths now.
  assert.equal(WORLD_SITE_ASSET_BINDINGS.place_ceres_second_measure.release.path,
    'assets/ships/release/parts/places/place_ceres_second_measure.glb');
  assert.equal(WORLD_SITE_ASSET_BINDINGS.place_ceres_second_measure.source.path,
    'assets/ships/parts/places/place_ceres_second_measure.glb');
  assert.equal(report.references.find(({ path }) => path.endsWith('/tile.arena.cryo-drift@2x.webp'))?.physicallyBundled, true);
  assert.ok(!report.dynamicRegistries.modelTruthRuntime.includes(
    'assets/ships/parts/parts_manifest.json'));
  assert.equal(report.dynamicRegistries.portraits.length, 52);
  assert.ok(report.dynamicRegistries.portraits.includes('assets/portraits/portrait_concord_docket_officer.jpg'));
  assert.ok(report.dynamicRegistries.portraits.includes('assets/portraits/portrait_provost_march.jpg'));
  assert.ok(report.dynamicRegistries.portraits.includes('assets/portraits/portrait_wex.jpg'));
  assert.ok(report.dynamicRegistries.portraits.includes('assets/portraits/portrait_next_run_courier.jpg'));
  assert.ok(report.dynamicRegistries.localPortraits.includes('assets/portraits/locals/barkeep_16.jpg'));
  assert.ok(report.dynamicRegistries.localPortraits.includes('assets/portraits/locals/pilot_08.jpg'));
  assert.equal(report.dynamicRegistries.wreckCathedralEvidence.length, 5);
  assert.equal(report.dynamicRegistries.thrusterTextures.length, 9);
  assert.deepEqual(report.dynamicRegistries.flipbookSprites, Object.keys(FLIPBOOK_SHEETS).map(flipbookSheetPath));
  assert.ok(
    report.dynamicRegistries.thrusterTextures.includes('assets/fx/thruster/plume_core_flow_v1.png'),
  );
  assert.ok(
    report.dynamicRegistries.portraits.includes('assets/portraits/portrait_kessler.jpg'),
  );
  assert.ok(
    report.dynamicRegistries.portraits.includes('assets/portraits/portrait_mara_children.jpg'),
  );
  assert.ok(
    report.dynamicRegistries.wreckCathedralEvidence.includes(
      'assets/ships/release/media/wreck-cathedral/neutral_gameplay_distance.png',
    ),
  );
});
