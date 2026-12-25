import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { measurePackage } from './engine/asset-cost.mjs';
import { WHOLE_SHIP_LOD_FAMILY_BY_FILE } from '../src/data/wholeShipVisualIdentity.js';

// Existing violations, keyed by source and tier. Values are the maximum existing distance
// from the permitted band; null records a missing tier. Remove entries as assets are fixed.
// Re-measured 2026-12-25: 4552a476f2 stripped collapsed faces from the LOD0 bodies, which raised
// these ratios. Against 243462c227 only the Kestrel's LOD1 grew (+322, under a LOD0 that grew +1156).
const RATCHET = Object.freeze({
  "wholeships/apron_shuttle.glb:lod1": 0.15151369,
  "wholeships/apron_shuttle.glb:lod2": 0.03041214,
  "wholeships/ashline_dart.glb:lod1": 0.10229511,
  "wholeships/ashline_dart.glb:lod2": 0.04065802,
  "wholeships/ashline_dart_choir.glb:lod1": 0.07890099,
  "wholeships/ashline_rig.glb:lod1": 0.09370968,
  "wholeships/ashline_rig.glb:lod2": 0.03669355,
  "wholeships/ashline_rig_corsair_blade.glb:lod1": 0.08672181,
  "wholeships/ashline_rig_hook.glb:lod1": 0.05683084,
  "wholeships/ashline_rig_hook.glb:lod2": 0.00066381,
  "wholeships/ashline_rig_quiet.glb:lod1": 0.05879032,
  "wholeships/atlas_production_v1.glb:lod1": 0.11431753,
  "wholeships/atlas_production_v1.glb:lod2": 0.02399924,
  "wholeships/bastion_production_v1.glb:lod1": 0.12143711,
  "wholeships/bastion_production_v1.glb:lod2": 0.02422504,
  "wholeships/ceres_breaker.glb:lod1": 0.02995682,
  "wholeships/ceres_breaker.glb:lod2": 0.02260584,
  "wholeships/colossus_production_v1.glb:lod1": 0.18595441,
  "wholeships/colossus_production_v1.glb:lod2": 0.04924506,
  "wholeships/drifter_production_v1.glb:lod1": 0.20959742,
  "wholeships/drifter_production_v1.glb:lod2": 0.06844743,
  "wholeships/helios_arclight.glb:lod1": 0.10669760,
  "wholeships/helios_arclight.glb:lod2": 0.02157555,
  "wholeships/helios_cradle.glb:lod1": 0.18246028,
  "wholeships/helios_cradle.glb:lod2": 0.05065999,
  "wholeships/helios_cradle_dmc.glb:lod1": 0.18246028,
  "wholeships/helios_cradle_dmc.glb:lod2": 0.05065999,
  "wholeships/helios_span.glb:lod1": 0.06763328,
  "wholeships/helios_span.glb:lod2": 0.00285864,
  "wholeships/helios_span_dmc.glb:lod1": 0.06763328,
  "wholeships/helios_span_dmc.glb:lod2": 0.00285864,
  "wholeships/helios_span_mts.glb:lod1": 0.06763328,
  "wholeships/helios_span_mts.glb:lod2": 0.00285864,
  "wholeships/helios_span_reach.glb:lod1": 0.06763328,
  "wholeships/helios_span_reach.glb:lod2": 0.00285864,
  "wholeships/ilex_ark.glb:lod1": 0.10779446,
  "wholeships/ilex_ark.glb:lod2": 0.03336147,
  "wholeships/ironback_production_v1.glb:lod1": 0.12566353,
  "wholeships/ironback_production_v1.glb:lod2": 0.02710806,
  "wholeships/kestrel.glb:lod1": 0.06730245,
  "wholeships/kilnback.glb:lod1": 0.09955534,
  "wholeships/kilnback.glb:lod2": 0.02960934,
  "wholeships/leviathan_production_v1.glb:lod1": 0.18244956,
  "wholeships/leviathan_production_v1.glb:lod2": 0.05578266,
  "wholeships/massline_express_liner_v1.glb:lod1": 0.07551672,
  "wholeships/massline_express_liner_v1.glb:lod2": 0.00012686,
  "wholeships/mothlight.glb:lod1": 0.09955986,
  "wholeships/mothlight.glb:lod2": 0.02825704,
  "wholeships/mule_production_v1.glb:lod1": 0.06330303,
  "wholeships/mule_production_v1.glb:lod2": 0.00040868,
  "wholeships/ore_barge.glb:lod1": 0.14363697,
  "wholeships/ore_barge.glb:lod2": 0.02111552,
  "wholeships/pelican_production_v1.glb:lod1": 0.07655660,
  "wholeships/prospector_skiff.glb:lod1": 0.09904930,
  "wholeships/prospector_skiff.glb:lod2": 0.01641397,
  "wholeships/ranger_production_v1.glb:lod1": 0.06270133,
  "wholeships/repair_tender.glb:lod1": 0.10293480,
  "wholeships/rescue_lifter.glb:lod1": 0.09033567,
  "wholeships/rescue_lifter.glb:lod2": 0.00307903,
  "wholeships/sable_patchwork.glb:lod1": 0.09991398,
  "wholeships/sable_patchwork.glb:lod2": 0.02969892,
  "wholeships/saucer_production_v1.glb:lod1": 0.39154493,
  "wholeships/saucer_production_v1.glb:lod2": 0.14219419,
  "wholeships/scrap_sweeper.glb:lod1": 0.09802332,
  "wholeships/survey_pin.glb:lod1": 0.15400378,
  "wholeships/survey_pin.glb:lod2": 0.03115100,
  "wholeships/volatiles_tanker.glb:lod1": 0.12918215,
  "wholeships/volatiles_tanker.glb:lod2": 0.03188443,
  "wholeships/warden_production_v1.glb:lod1": 0.28218637,
  "wholeships/warden_production_v1.glb:lod2": 0.05981231,
  "wholeships/wasp_production_v1.glb:lod1": 0.21451089,
  "wholeships/wasp_production_v1.glb:lod2": 0.06251739,
  "wholeships/wasp_free_militia.glb:lod1": 0.30720295,
  "wholeships/wasp_free_militia.glb:lod2": 0.11432177,
  "wholeships/wasp_mts_escort.glb:lod1": 0.30720295,
  "wholeships/wasp_mts_escort.glb:lod2": 0.11428171,
  "wholeships/wasp_quiet_ghost.glb:lod1": 0.30720295,
  "wholeships/wasp_quiet_ghost.glb:lod2": 0.11432177,
  "wholeships/wasp_scn_patrol.glb:lod1": 0.30728307,
  "wholeships/wasp_scn_patrol.glb:lod2": 0.11432177,
  "wholeships/yard_tug.glb:lod1": 0.20586953,
  "wholeships/drifter_helix_courier.glb:lod1": 0.12099215,
  "wholeships/drifter_helix_courier.glb:lod2": 0.05273894,
  "wholeships/drifter_archive_censor.glb:lod1": 0.12099215,
  "wholeships/drifter_archive_censor.glb:lod2": 0.05273894,
  "wholeships/mule_fulfillment_hauler.glb:lod1": 0.05115025,
  "wholeships/mule_fulfillment_hauler.glb:lod2": 0.00725403,
  "wholeships/mule_pitborn_junk.glb:lod1": 0.03203191,
  "wholeships/ironback_pitborn_junk.glb:lod1": 0.09817152,
  "wholeships/ironback_pitborn_junk.glb:lod2": 0.01526802,
  "wholeships/ranger_verge_surveyor.glb:lod1": 0.02401458,
  "wholeships/kestrel_understory_growth.glb:lod1": 0.03498945,
  "wholeships/ship_stormshift_receiver_v01.glb:lod1": 0.09399253,
  "wholeships/ship_stormshift_receiver_v01.glb:lod2": 0.01901731,
  "wholeships/manifold_warden.glb:lod1": 0.04636902,
  "wholeships/ashline_rig_corsair_blade.glb:lod2": 0.00028298,
  "wholeships/pelican_production_v1.glb:lod2": 0.00023700,
  "wholeships/yard_tug.glb:lod2": 0.04570294,
  "wholeships/ranger_archive_censor.glb:lod1": 0.02126393
});
const root = fileURLToPath(new URL('../', import.meta.url));
export function shipLodViolations() {
  const pilots = JSON.parse(readFileSync(resolve(root, 'assets/ships/render-packages/pilots.json'), 'utf8')).pilots;
  const prefix = 'assets/ships/release/parts/';
  const hulls = pilots.filter(p => p.kind === 'ship' && p.slot === 'hull' && p.sourceUrl?.startsWith(prefix));
  const bySource = new Map(hulls.map(p => [p.sourceUrl.slice(prefix.length), p]));
  const violations = {};
  for (const pilot of hulls) {
    const file = pilot.sourceUrl.slice(prefix.length);
    if (/_lod[12]\.glb$/i.test(file)) continue;
    const base = measurePackage(pilot);
    if (!base || base.tris.lod0 <= 20000) continue;
    const family = WHOLE_SHIP_LOD_FAMILY_BY_FILE[file];
    for (const [tier, min, max] of [['lod1', 0.12, 0.30], ['lod2', 0.05, 0.15]]) {
      const sibling = family && bySource.get(family[tier]);
      const count = sibling ? measurePackage(sibling)?.trisActive : base.tris[tier];
      const key = `${file}:${tier}`;
      if (!count) violations[key] = null;
      else {
        const ratio = count / base.tris.lod0;
        if (ratio < min || ratio > max) violations[key] = Number((ratio < min ? min - ratio : ratio - max).toFixed(8));
      }
    }
  }
  return violations;
}
export function checkShipLodRatchet(violations = shipLodViolations()) {
  const regressions = Object.entries(violations).filter(([key, delta]) => !(key in RATCHET)
    || (RATCHET[key] !== null && (delta === null || delta > RATCHET[key])));
  // A repaired tier must leave the exception list, so it cannot regress later.
  for (const key of Object.keys(RATCHET)) if (!(key in violations)) regressions.push([key, 'remove repaired exception']);
  return regressions;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const violations = shipLodViolations();
  if (process.argv.includes('--baseline')) console.log(JSON.stringify(violations, null, 2));
  else {
    const failures = checkShipLodRatchet(violations);
    console.log(`ship LOD ratchet: ${Object.keys(violations).length} existing violations, ${failures.length} regressions`);
    for (const [key, value] of failures) console.error(`  ${key}: ${value === null ? 'missing tier' : String(value)}`);
    if (failures.length) process.exitCode = 1;
  }
}
