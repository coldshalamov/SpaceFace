import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { measurePackage } from './engine/asset-cost.mjs';
import { WHOLE_SHIP_LOD_FAMILY_BY_FILE } from '../src/data/wholeShipVisualIdentity.js';

// Existing violations, keyed by source and tier. Values are the maximum existing distance
// from the permitted band; null records a missing tier. Remove entries as assets are fixed.
const RATCHET = Object.freeze({
  "wholeships/apron_shuttle.glb:lod1": 0.09296367,
  "wholeships/apron_shuttle.glb:lod2": 0.00701721,
  "wholeships/ashline_dart.glb:lod1": 0.10270847,
  "wholeships/ashline_dart.glb:lod2": 0.04087613,
  "wholeships/ashline_dart_choir.glb:lod1": 0.07117017,
  "wholeships/ashline_lode.glb:lod1": 0.0456016,
  "wholeships/ashline_lode_vael.glb:lod1": 0.0456016,
  "wholeships/ashline_rig.glb:lod1": 0.09387716,
  "wholeships/ashline_rig.glb:lod2": 0.03677832,
  "wholeships/ashline_rig_corsair_blade.glb:lod1": 0.05747402,
  "wholeships/ashline_rig_hook.glb:lod1": 0.05683084,
  "wholeships/ashline_rig_hook.glb:lod2": 0.00066381,
  "wholeships/ashline_rig_quiet.glb:lod1": 0.05846789,
  "wholeships/atlas_production_v1.glb:lod1": 0.08510821,
  "wholeships/atlas_production_v1.glb:lod2": 0.01195833,
  "wholeships/bastion_production_v1.glb:lod1": 0.07911435,
  "wholeships/bastion_production_v1.glb:lod2": 0.0070339,
  "wholeships/ceres_breaker.glb:lod1": 0.02961097,
  "wholeships/ceres_breaker.glb:lod2": 0.02242491,
  "wholeships/colossus_production_v1.glb:lod1": 0.0991062,
  "wholeships/colossus_production_v1.glb:lod2": 0.01460274,
  "wholeships/drifter_production_v1.glb:lod1": 0.08694038,
  "wholeships/drifter_production_v1.glb:lod2": 0.01592738,
  "wholeships/helios_arclight.glb:lod1": 0.09379149,
  "wholeships/helios_arclight.glb:lod2": 0.01624365,
  "wholeships/helios_cradle.glb:lod1": 0.09653916,
  "wholeships/helios_cradle.glb:lod2": 0.0147541,
  "wholeships/helios_cradle_dmc.glb:lod1": 0.09653916,
  "wholeships/helios_cradle_dmc.glb:lod2": 0.0147541,
  "wholeships/helios_span.glb:lod1": 0.06663362,
  "wholeships/helios_span.glb:lod2": 0.002443,
  "wholeships/helios_span_dmc.glb:lod1": 0.06663362,
  "wholeships/helios_span_dmc.glb:lod2": 0.002443,
  "wholeships/helios_span_mts.glb:lod1": 0.06663362,
  "wholeships/helios_span_mts.glb:lod2": 0.002443,
  "wholeships/helios_span_reach.glb:lod1": 0.06663362,
  "wholeships/helios_span_reach.glb:lod2": 0.002443,
  "wholeships/ilex_ark.glb:lod1": 0.09978525,
  "wholeships/ilex_ark.glb:lod2": 0.0297602,
  "wholeships/inspection_cutter.glb:lod1": 0.0930081,
  "wholeships/inspection_cutter.glb:lod2": 0.01154452,
  "wholeships/ironback_production_v1.glb:lod1": 0.09999099,
  "wholeships/ironback_production_v1.glb:lod2": 0.01647896,
  "wholeships/kestrel.glb:lod1": 0.06991891,
  "wholeships/kilnback.glb:lod1": 0.09955534,
  "wholeships/kilnback.glb:lod2": 0.02960934,
  "wholeships/leviathan_production_v1.glb:lod1": 0.18254055,
  "wholeships/leviathan_production_v1.glb:lod2": 0.05587365,
  "wholeships/massline_express_liner_v1.glb:lod1": 0.07535621,
  "wholeships/massline_express_liner_v1.glb:lod2": 0.00006269,
  "wholeships/mothlight.glb:lod1": 0.09955986,
  "wholeships/mothlight.glb:lod2": 0.02825704,
  "wholeships/mule_production_v1.glb:lod1": 0.07255793,
  "wholeships/mule_production_v1.glb:lod2": 0.00258216,
  "wholeships/ore_barge.glb:lod1": 0.09455782,
  "wholeships/ore_barge.glb:lod2": 0.00199364,
  "wholeships/pelican_production_v1.glb:lod1": 0.06861974,
  "wholeships/prospector_skiff.glb:lod1": 0.09661141,
  "wholeships/prospector_skiff.glb:lod2": 0.0153973,
  "wholeships/ranger_production_v1.glb:lod1": 0.03549057,
  "wholeships/repair_tender.glb:lod1": 0.09406865,
  "wholeships/rescue_lifter.glb:lod1": 0.08940014,
  "wholeships/rescue_lifter.glb:lod2": 0.00271214,
  "wholeships/sable_patchwork.glb:lod1": 0.09984519,
  "wholeships/sable_patchwork.glb:lod2": 0.02966801,
  "wholeships/salvage_cutter.glb:lod1": 0.09361081,
  "wholeships/saucer_production_v1.glb:lod1": 0.41040283,
  "wholeships/saucer_production_v1.glb:lod2": 0.15314298,
  "wholeships/scrap_sweeper.glb:lod1": 0.09371959,
  "wholeships/survey_pin.glb:lod1": 0.09252805,
  "wholeships/survey_pin.glb:lod2": 0.00702376,
  "wholeships/volatiles_tanker.glb:lod1": 0.09218198,
  "wholeships/volatiles_tanker.glb:lod2": 0.0165636,
  "wholeships/warden_production_v1.glb:lod1": 0.09796891,
  "wholeships/warden_production_v1.glb:lod2": 0.00308995,
  "wholeships/wasp_production_v1.glb:lod1": 0.09810054,
  "wholeships/wasp_production_v1.glb:lod2": 0.01438161,
  "wholeships/wasp_free_militia.glb:lod1": 0.08703537,
  "wholeships/wasp_free_militia.glb:lod2": 0.01646629,
  "wholeships/wasp_mts_escort.glb:lod1": 0.08703537,
  "wholeships/wasp_mts_escort.glb:lod2": 0.01646629,
  "wholeships/wasp_quiet_ghost.glb:lod1": 0.08703537,
  "wholeships/wasp_quiet_ghost.glb:lod2": 0.01646629,
  "wholeships/wasp_scn_patrol.glb:lod1": 0.08703537,
  "wholeships/wasp_scn_patrol.glb:lod2": 0.01646629,
  "wholeships/yard_tug.glb:lod1": 0.08102604,
  "wholeships/drifter_helix_courier.glb:lod1": 0.02439078,
  "wholeships/drifter_helix_courier.glb:lod2": 0.00626921,
  "wholeships/drifter_archive_censor.glb:lod1": 0.02439078,
  "wholeships/drifter_archive_censor.glb:lod2": 0.00626921,
  "wholeships/mule_fulfillment_hauler.glb:lod1": 0.04856176,
  "wholeships/mule_fulfillment_hauler.glb:lod2": 0.00644187,
  "wholeships/mule_pitborn_junk.glb:lod1": 0.02868539,
  "wholeships/ironback_pitborn_junk.glb:lod1": 0.07532685,
  "wholeships/ironback_pitborn_junk.glb:lod2": 0.00583608,
  "wholeships/ranger_verge_surveyor.glb:lod1": 0.00126386,
  "wholeships/kestrel_understory_growth.glb:lod1": 0.03404542,
  "wholeships/ship_stormshift_receiver_v01.glb:lod1": 0.09473083,
  "wholeships/ship_stormshift_receiver_v01.glb:lod2": 0.0200297,
  "wholeships/manifold_warden.glb:lod1": 0.04636902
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
