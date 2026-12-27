import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { measurePackage } from './engine/asset-cost.mjs';
import { WHOLE_SHIP_LOD_FAMILY_BY_FILE, wholeShipCarriesInFileTiers } from '../src/data/wholeShipVisualIdentity.js';

// Existing violations, keyed by source and tier. Values are the maximum existing distance
// from the permitted band; null records a missing tier. Remove entries as assets are fixed.
// Existing caps include the unnamed children of each tier's named pivots.
// Do not count a far lamp, drive or breakaway against the near hull.
const RATCHET = Object.freeze({
  "wholeships/apron_shuttle.glb:lod1": 0.15999911,
  "wholeships/apron_shuttle.glb:lod2": 0.03435383,
  "wholeships/ashline_rig_corsair_blade.glb:lod1": 0.13376399,
  "wholeships/ashline_rig_hook.glb:lod1": 0.09983974,
  "wholeships/ashline_rig_hook.glb:lod2": 0.01711182,
  "wholeships/atlas_production_v1.glb:lod1": 0.11431753,
  "wholeships/atlas_production_v1.glb:lod2": 0.02399924,
  "wholeships/bastion_production_v1.glb:lod1": 0.12143711,
  "wholeships/bastion_production_v1.glb:lod2": 0.02422504,
  "wholeships/ceres_breaker.glb:lod1": 0.13697817,
  "wholeships/ceres_breaker.glb:lod2": 0.07538733,
  "wholeships/colossus_production_v1.glb:lod1": 0.18595441,
  "wholeships/colossus_production_v1.glb:lod2": 0.04924506,
  "wholeships/drifter_production_v1.glb:lod1": 0.20959742,
  "wholeships/drifter_production_v1.glb:lod2": 0.06844743,
  "wholeships/helios_arclight.glb:lod1": 0.11368806,
  "wholeships/helios_arclight.glb:lod2": 0.02516247,
  "wholeships/helios_cradle.glb:lod1": 0.18714878,
  "wholeships/helios_cradle.glb:lod2": 0.05300187,
  "wholeships/helios_cradle_dmc.glb:lod1": 0.18714878,
  "wholeships/helios_cradle_dmc.glb:lod2": 0.05300187,
  "wholeships/helios_span.glb:lod1": 0.09940318,
  "wholeships/helios_span.glb:lod2": 0.01681782,
  "wholeships/helios_span_dmc.glb:lod1": 0.09940318,
  "wholeships/helios_span_dmc.glb:lod2": 0.01681782,
  "wholeships/helios_span_mts.glb:lod1": 0.09940318,
  "wholeships/helios_span_mts.glb:lod2": 0.01681782,
  "wholeships/helios_span_reach.glb:lod1": 0.09940318,
  "wholeships/helios_span_reach.glb:lod2": 0.01681782,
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
  "wholeships/ore_barge.glb:lod1": 0.15053307,
  "wholeships/ore_barge.glb:lod2": 0.02457594,
  "wholeships/pelican_production_v1.glb:lod1": 0.07655660,
  "wholeships/prospector_skiff.glb:lod1": 0.10276407,
  "wholeships/prospector_skiff.glb:lod2": 0.01855874,
  "wholeships/ranger_production_v1.glb:lod1": 0.06270133,
  "wholeships/repair_tender.glb:lod1": 0.10883245,
  "wholeships/rescue_lifter.glb:lod1": 0.10093432,
  "wholeships/rescue_lifter.glb:lod2": 0.00849134,
  "wholeships/sable_patchwork.glb:lod1": 0.09991398,
  "wholeships/sable_patchwork.glb:lod2": 0.02969892,
  "wholeships/saucer_production_v1.glb:lod1": 0.39154493,
  "wholeships/saucer_production_v1.glb:lod2": 0.14219419,
  "wholeships/scrap_sweeper.glb:lod1": 0.10438010,
  "wholeships/survey_pin.glb:lod1": 0.16230972,
  "wholeships/survey_pin.glb:lod2": 0.03457260,
  "wholeships/volatiles_tanker.glb:lod1": 0.13796712,
  "wholeships/volatiles_tanker.glb:lod2": 0.03731162,
  "wholeships/warden_production_v1.glb:lod1": 0.28218637,
  "wholeships/warden_production_v1.glb:lod2": 0.05981231,
  "wholeships/wasp_production_v1.glb:lod1": 0.21451089,
  "wholeships/wasp_production_v1.glb:lod2": 0.06251739,
  "wholeships/wasp_free_militia.glb:lod1": 0.33124236,
  "wholeships/wasp_free_militia.glb:lod2": 0.12169043,
  "wholeships/wasp_mts_escort.glb:lod1": 0.33124236,
  "wholeships/wasp_mts_escort.glb:lod2": 0.12164969,
  "wholeships/wasp_quiet_ghost.glb:lod1": 0.33124236,
  "wholeships/wasp_quiet_ghost.glb:lod2": 0.12169043,
  "wholeships/wasp_scn_patrol.glb:lod1": 0.33132383,
  "wholeships/wasp_scn_patrol.glb:lod2": 0.12169043,
  "wholeships/yard_tug.glb:lod1": 0.23351973,
  "wholeships/drifter_helix_courier.glb:lod1": 0.20959742,
  "wholeships/drifter_helix_courier.glb:lod2": 0.06844743,
  "wholeships/drifter_archive_censor.glb:lod1": 0.20959742,
  "wholeships/drifter_archive_censor.glb:lod2": 0.06844743,
  "wholeships/mule_fulfillment_hauler.glb:lod1": 0.08497935,
  "wholeships/mule_fulfillment_hauler.glb:lod2": 0.01292402,
  "wholeships/mule_pitborn_junk.glb:lod1": 0.07889401,
  "wholeships/ironback_pitborn_junk.glb:lod1": 0.12494582,
  "wholeships/ironback_pitborn_junk.glb:lod2": 0.02718893,
  "wholeships/ranger_verge_surveyor.glb:lod1": 0.06403914,
  "wholeships/kestrel_understory_growth.glb:lod1": 0.06975116,
  "wholeships/ship_stormshift_receiver_v01.glb:lod1": 0.09842315,
  "wholeships/ship_stormshift_receiver_v01.glb:lod2": 0.02092774,
  "wholeships/manifold_warden.glb:lod1": 0.04636902,
  "wholeships/ashline_rig_corsair_blade.glb:lod2": 0.02232281,
  "wholeships/pelican_production_v1.glb:lod2": 0.00023700,
  "wholeships/yard_tug.glb:lod2": 0.05270700,
  "wholeships/ranger_archive_censor.glb:lod1": 0.06270133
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
    const family = wholeShipCarriesInFileTiers(file) ? null : WHOLE_SHIP_LOD_FAMILY_BY_FILE[file];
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
