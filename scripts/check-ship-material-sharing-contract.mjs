#!/usr/bin/env node
// Run the authored material pool without WebGL. The crowded-flight ceiling also
// needs an actual profile. --live makes that profile mandatory.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runMaterialSharingContractProbe } from '../test/helpers/partsLibraryProbes.mjs';

const DEFAULT_PROFILE = fileURLToPath(new URL('../.devshots/perf/performance-profile.json', import.meta.url));

function checkMaterials() {
  const probe = runMaterialSharingContractProbe();
  assert.equal(probe.hullShareMerged, true, 'negligible hull emissive deltas should share a material');
  // DRAW-12 keeps an unmapped finish distinct. Sharing the textured sibling here
  // would apply the wrong paint to the hull.
  assert.equal(probe.maplessHullCanonicalized, false, 'a plain hull must keep its own finish');
  assert.equal(probe.canopyShareMerged, true, 'canopy glass should stay on one shared variant');
  assert.equal(probe.readabilityShellMerged, true, 'shells using the same palette should share a material');
  assert.equal(probe.geologyPreservesAuthoredColor, true, 'geology keeps its color and emissive channels');
  assert.equal(probe.warningPreservesAuthoredColor, true, 'warning paint keeps its color');
  assert.equal(probe.mechanicalUsesDarkPalette, true, 'machinery uses the structural dark palette');
  assert.equal(probe.hullProgramFamilyShared, true, 'different hull colors should share a program family');
  assert.equal(probe.mechanicalProgramFamilyShared, true, 'different machinery colors should share a program family');
  assert.equal(probe.authoredHullRoleStamped, true, 'the authored hull keeps its role');
  assert.equal(probe.authoredPaintSharesProgramFamily, true, 'another paint must reuse the program family');
  assert.ok(probe.sharedVariantCount <= 10, `expected at most 10 variants, got ${probe.sharedVariantCount}`);
  console.log(`ok    authored hull, canopy, shell and paint sharing (${probe.sharedVariantCount} variants)`);
}

export function checkCrowdedMaterialKeys(sceneStats) {
  // performanceSceneMetrics already groups by program family. visibleMaterialKeys
  // is only the 32 most common names. Counting it hid every breach of the 49-key limit.
  const count = sceneStats?.visibleMaterialKeyCount;
  if (!Number.isSafeInteger(count) || count <= 0) return null;
  assert.ok(count <= 49, `crowded-flight visible material keys ${count} exceed the ceiling of 49`);
  return count;
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] || '')).href) {
  const args = process.argv.slice(2);
  const required = args.includes('--live') || args.includes('--require-live-profile');
  const index = args.indexOf('--profile');
  const profile = index < 0 ? DEFAULT_PROFILE : args[index + 1];
  assert.ok(profile && !profile.startsWith('--'), '--profile requires a path');
  checkMaterials();

  const report = existsSync(profile) ? JSON.parse(readFileSync(profile, 'utf8')) : null;
  const scenario = report?.scenarios?.find(row => row.name === 'crowded-flight');
  const count = checkCrowdedMaterialKeys(scenario?.sceneStats);
  if (count == null) {
    const reason = !report ? 'no performance profile' : !scenario ? 'missing crowded-flight scenario'
      : 'missing total visibleMaterialKeyCount';
    if (required) assert.fail(`Live material-key check needs a fresh profile at ${profile} (${reason})`);
    console.log(`SKIP  crowded-flight ceiling (${reason}). Use --live --profile <path> to require it.`);
  } else {
    console.log(`ok    crowded-flight material keys ${count} <= 49`);
  }
  console.log('half  synthetic-contract: ran');
  console.log(`half  live-ceiling: ${count == null ? 'skipped' : 'ran'}`);
  console.log(`PASS  check:ship-material-sharing [${count == null ? 'synthetic only, live skipped' : 'synthetic + live'}]`);
}
