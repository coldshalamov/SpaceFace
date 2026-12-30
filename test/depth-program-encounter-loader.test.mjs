import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { ENCOUNTERS as COMPAT_ENCOUNTERS } from '../src/data/encounters.js';
import {
  ENCOUNTERS,
  ENCOUNTER_MODULES,
} from '../src/data/encounters/index.generated.js';
import { zonesForSector } from '../src/data/sectorZones.js';
import { AUTHORED_PLACE_ZONES } from '../src/data/authoredPlaces.js';
import { HELIOS_PRACTICE_YARD } from '../src/data/heliosPracticeYard.js';
import { planEncounters, planEncountersDay } from '../src/systems/encounterDirector.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const fixture = JSON.parse(readFileSync(
  new URL('./fixtures/depth-program-encounters-v0.json', import.meta.url),
  'utf8',
));

function hash(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function migrationBaselineCatalog() {
  const catalog = structuredClone(Object.fromEntries(
    fixture.order.map((id) => [id, ENCOUNTERS[id]]),
  ));
  // The civilian-deck widening (INFERENCE 5/10, 489dce40) later taught salvage_signal and
  // anomaly_whisper the frontier zone types outlaw_zone / nebula_fog / radiation_field so
  // frontier-only sectors plan civilian ambient world-life. Reconstruct the migration-era
  // zone types here — the fixture remains an immutable proof of the module split, while the
  // intentionalDrift allowlist below documents the live evolution.
  catalog.salvage_signal.zoneTypes = ['derelict_field'];
  catalog.anomaly_whisper.zoneTypes = ['anomaly_deep'];
  // The anomaly-whisper discovery chain (INFERENCE U1) later gave the ambient
  // line a findable source: window, radii, pay, cache pool, choices. Strip
  // those live-evolution fields when reconstructing the migration baseline.
  for (const key of ['windowS', 'investigateR', 'scanTellR', 'identifyPay', 'identifyPayStep', 'brokenPay', 'cachePool', 'choices', 'timeoutChoice']) {
    delete catalog.anomaly_whisper[key];
  }
  // The named-kill aftermath (INFERENCE U2) later marked the captain's hulk
  // with a signature salvage pool. Strip it for the migration baseline.
  delete catalog.named_hunter.killCachePool;
  // The peel-the-screen toll (WF-02, aed4777736) later let the opening toll's third slot
  // deal a point-defense screen priority target. Restore the migration-era pair.
  catalog.pirate_toll.squad.archetypes = ['reaver_pirate', 'corsair_raider'];
  // The first-hour difficulty pass later kept elite and multi-squad ambient encounters out of the
  // tier-1 Helios neighborhood. Remove those live admission gates when reconstructing the earlier
  // module-split baseline; this test proves that migration, not that gameplay can never evolve.
  for (const id of ['pirate_toll', 'ambush_snare', 'named_hunter', 'distress_call']) {
    delete catalog[id].gates.minSectorTier;
  }
  // The live swarm-density pass later raised these ranges and split guaranteed anchors from light
  // pools. Remove the live anchor field when reconstructing the migration-era random pools.
  // Reconstruct the exact migration-era compositions here; the fixture remains an immutable proof
  // of the module split rather than becoming a golden for current gameplay tuning.
  catalog.ambush_snare.squad.archetypes = ['reaver_pirate', 'wasp_swarmer', 'corsair_raider'];
  delete catalog.ambush_snare.squad.anchorArchetype;
  catalog.ambush_snare.squad.size = [2, 4];
  // The WF-02 terrain-lee pass later let an authored squad declare `terrain: 'lee'` so its wing
  // spawns behind cover at spawn time. Strip it for the migration baseline like the other
  // post-migration live-evolution fields above.
  delete catalog.ambush_snare.squad.terrain;
  catalog.claim_threat.squad.archetypes = ['wasp_swarmer', 'reaver_pirate'];
  delete catalog.claim_threat.squad.anchorArchetype;
  catalog.claim_threat.squad.size = [2, 2];
  catalog.distress_call.genuine.threat.archetypes = ['reaver_pirate', 'wasp_swarmer'];
  delete catalog.distress_call.genuine.threat.anchorArchetype;
  catalog.distress_call.genuine.threat.size = [1, 2];
  catalog.distress_call.bait.squad.archetypes = ['reaver_pirate', 'corsair_raider', 'wasp_swarmer'];
  delete catalog.distress_call.bait.squad.anchorArchetype;
  catalog.distress_call.bait.squad.size = [3, 4];
  // Claim defense deliberately became an externally requested set piece after the F2 migration.
  // Reconstruct that one pre-feature definition when proving the migration itself remained lossless.
  delete catalog.claim_threat.gates.externalOnly;
  delete catalog.claim_threat.motive;
  delete catalog.claim_threat.engagementTrigger;
  catalog.claim_threat.squad.formation = 'loose';
  // Customs scans later stopped counting as fights and stopped flying in lawless space. Both are
  // read when the encounter is due; the planner never sees them.
  delete catalog.patrol_scan.hostileContact;
  delete catalog.patrol_scan.gates.policedOnly;
  // PQ-171 added four-axis grammar shape ({ situation, place, twist, actor }) to all encounter definitions.
  // Strip shape when reconstructing the migration-era baseline definitions.
  for (const id of fixture.order) {
    delete catalog[id].shape;
  }
  return catalog;
}

test('generated encounter index is fresh and exposes one self-describing module per archetype', () => {
  const check = spawnSync(process.execPath, ['scripts/build-encounter-index.mjs', '--check'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(check.status, 0, `${check.stdout}\n${check.stderr}`);
  assert.equal(ENCOUNTER_MODULES.length >= fixture.order.length, true);
  assert.deepEqual(
    Object.keys(ENCOUNTERS).slice(0, fixture.order.length),
    fixture.order,
    'the migration-era catalogue remains the stable prefix as direct-only authored entries append',
  );
  assert.equal(ENCOUNTERS, COMPAT_ENCOUNTERS, 'compatibility surface must re-export the generated catalogue');

  for (const module of ENCOUNTER_MODULES) {
    assert.equal(Number.isInteger(module.encounterOrder), true);
    assert.equal(typeof module.trigger, 'object');
    assert.equal(module.default.id, module.trigger.id);
    for (const key of ['tier', 'deck', 'weight', 'zoneTypes', 'script', 'pressureCost', 'cooldownS', 'proximity', 'gates']) {
      assert.deepEqual(module.default[key], module.trigger[key], `${module.default.id}.${key} must come from its trigger header`);
    }
  }
});

test('encounter migration preserves every definition byte-for-byte under JSON serialization', () => {
  const migrated = migrationBaselineCatalog();
  assert.equal(hash(migrated), fixture.catalogHash);
  assert.deepEqual(
    Object.fromEntries(Object.entries(migrated).map(([id, value]) => [id, hash(value)])),
    fixture.shapeHashes,
  );
  const intentionalDrift = fixture.order.filter((id) => {
    const copy = { ...ENCOUNTERS[id] };
    delete copy.shape;
    return hash(copy) !== fixture.shapeHashes[id];
  });
  assert.deepEqual(
    intentionalDrift,
    ['pirate_toll', 'ambush_snare', 'patrol_scan', 'claim_threat', 'named_hunter', 'distress_call', 'salvage_signal', 'anomaly_whisper'],
    'only the later claim-defense, customs-scan, first-hour admission, and civilian-deck frontier-widening gates may differ from the F2 migration baseline',
  );
  assert.equal(ENCOUNTERS.claim_threat.gates.externalOnly, true, 'claim defense is requested by the claims system, never ambient-scheduled');
});

// The schedule matrix is a proof about the MIGRATION — that splitting the encounter catalogue into
// authored modules did not move a single planned item. `planEncounters` takes its zone list as an
// argument, so the proof has to hold that argument at the migration-era value the same way
// `migrationBaselineCatalog()` holds the catalogue at its migration-era value; otherwise the hash
// silently absorbs world content and stops saying anything about the migration.
//
// It did absorb some. `src/data/sectorZones.js` now runs its authored map through
// `appendAuthoredZones` (added by 9462634f, PQ-013 "planetary sling, skim, harvest, reentry
// vertical"), which appends `zone_tethys_driftmark` (anomaly_deep) and `zone_tethys_anvil`
// (planetary_mass) to sector_tethys_junction. That is an intended content addition — a new place in
// the world, arriving through the additive seam built for it — and it changes what `pickZoneFor`
// can draw. Measured on master 2026-07-27: with the authored zones in, the matrix hashes
// eba685c5…; with them held out it hashes 332c517a…, the fixture value, exactly. 5 of the 60 rows
// moved and all 5 are sector_tethys_junction (seeds 7/47/1234 on day 0, seed 1 on days 1 and 2).
// PQ-020 later reshaped the existing `zone_ceres_belt` from center (300, -300), radius 1100
// to center (500, -700), radius 850 while adding its route-harness place. That is legitimate live
// world evolution too, but unlike an appended place it must be explicitly reconstructed here.
//
// Holding the authored places out is therefore reconstruction, not relaxation: the hash still pins
// the full planner output across all 60 sector-day-seed combinations, and a change to the core
// authored zones, to the planner, or to the catalogue still fails it. The list is derived from
// AUTHORED_PLACE_ZONES rather than hard-coded so the next authored place does not re-break it.
//
// Two later planner/enemy stamps also land on every planned item without moving the schedule
// identity (shape, zone, delay, archetypes, positions). Measured 2026-08-23: stripping them restores
// 332c517a… exactly, while live-vs-baseline still only moves Ceres (Throughline Weigh) and Tethys
// (Driftmark + Anvil). Reconstruct them here the same way the catalogue gates are reconstructed.
//
// A third post-migration change is the E6 shape budget (b6ed59676): `planEncounters` now replans
// the 6-sector-day bucket so a grammar key at ENCOUNTER_SHAPE_BUDGET_PER_HOUR sightings is skipped
// and the draw retried — a real live scheduling feature, but one that did not exist when the
// fixture was seeded. Worse, under the shape-stripped migration catalogue every grammar key
// degenerates to `unknown|<zoneType>|unknown|unknown`, so the budget behaves as "max 4 items per
// zone type per bucket" — semantics the live game never runs. The faithful reconstruction is the
// per-day planner seam itself: `planEncountersDay` with no carried shape counts is byte-identical
// to the migration-era planner for this catalogue (measured 2026-09-25: all 60 rows hash
// 332c517a…, matching the fixture and the fresh-root planner row-for-row). `planEncounters` keeps
// its live bucket semantics and stays on the movedSectors comparison so the hold-out still
// measures real zone drift end to end.
const AUTHORED_PLACE_ZONE_IDS = new Set([
  ...Object.values(AUTHORED_PLACE_ZONES).flat().map((zone) => zone.id),
  // 3a7acf0318 (fh2-d-practice-yard-place) added the Helios practice yard directly to
  // CORE_SECTOR_ZONES.sector_helios_prime — same additive-place class as AUTHORED_PLACE_ZONES.
  HELIOS_PRACTICE_YARD.zoneId,
]);

const MIGRATION_ZONE_OVERRIDES = Object.freeze({
  zone_ceres_belt: Object.freeze({
    sectorId: 'sector_ceres_belt',
    center: Object.freeze({ x: 300, z: -300 }),
    radius: 1100,
  }),
  // 6926e5d09c9 (2026-10-18) moved the Abandoned Driller's center west out of Belt Outpost's
  // ambient-spawn protection bubble — live world evolution of the same class as the belt
  // reshape above. The migration-era geometry is (240, -1180), radius 420.
  zone_ceres_derelict: Object.freeze({
    sectorId: 'sector_ceres_belt',
    center: Object.freeze({ x: 240, z: -1180 }),
    radius: 420,
  }),
});

const MIGRATION_ERA_SHIP_DOCTRINE = Object.freeze({
  reaver_pirate: 'tether_control_raider',
  corsair_raider: 'tether_control_raider',
});

function migrationBaselineZones(sectorId) {
  return zonesForSector(sectorId)
    .filter((zone) => !AUTHORED_PLACE_ZONE_IDS.has(zone.id))
    .map((zone) => {
      const override = MIGRATION_ZONE_OVERRIDES[zone.id];
      if (!override) return zone;
      return {
        ...zone,
        center: { ...override.center },
        radius: override.radius,
      };
    });
}

function migrationBaselinePlan(plan) {
  return plan.map((item) => {
    const copy = { ...item };
    delete copy.predation;
    // WF-02 terrain-lee stamp: a post-migration spawn-time field, never a schedule identity
    // (it moves no shape, zone, delay, archetype or position) — strip it like predation.
    delete copy.terrain;
    // warmAssets is a render-warm hint on the pending item — same post-migration class.
    delete copy.warmAssets;
    delete copy.warmShips;
    copy.ships = item.ships.map((ship) => {
      const next = { ...ship };
      const doctrine = MIGRATION_ERA_SHIP_DOCTRINE[ship.archetype];
      if (doctrine !== undefined) next.combatDoctrineId = doctrine;
      return next;
    });
    return copy;
  });
}

test('encounter migration preserves the seeded 60-schedule matrix', () => {
  const migrationCatalog = migrationBaselineCatalog();
  const rows = [];
  for (const sectorId of fixture.scheduleMatrix.sectors) {
    const zones = migrationBaselineZones(sectorId);
    for (const day of fixture.scheduleMatrix.days) {
      for (const seed of fixture.scheduleMatrix.seeds) {
        rows.push([sectorId, day, seed, migrationBaselinePlan(planEncountersDay(seed, sectorId, day, zones, null, migrationCatalog))]);
      }
    }
  }
  assert.equal(hash(rows), fixture.scheduleMatrix.hash);

  // The reconstruction above must stay honest: whatever the live world adds may only move rows in
  // sectors that actually received an authored place. If a core zone, the planner, or the catalogue
  // drifts, it moves a row somewhere else and this fails — the hold-out cannot hide it.
  const sectorsWithExpectedZoneDrift = new Set([
    ...Object.keys(AUTHORED_PLACE_ZONES),
    ...Object.values(MIGRATION_ZONE_OVERRIDES).map((override) => override.sectorId),
    'sector_helios_prime',
  ]);
  const movedSectors = new Set();
  for (const sectorId of fixture.scheduleMatrix.sectors) {
    const live = zonesForSector(sectorId);
    const baseline = migrationBaselineZones(sectorId);
    for (const day of fixture.scheduleMatrix.days) {
      for (const seed of fixture.scheduleMatrix.seeds) {
        const a = planEncounters(seed, sectorId, day, live, null, migrationCatalog);
        const b = planEncounters(seed, sectorId, day, baseline, null, migrationCatalog);
        if (hash(a) !== hash(b)) movedSectors.add(sectorId);
      }
    }
  }
  const unexplained = [...movedSectors].filter((id) => !sectorsWithExpectedZoneDrift.has(id));
  assert.deepEqual(unexplained, [],
    'only sectors with an authored place or explicit migration-era geometry may differ from live zones');
});
