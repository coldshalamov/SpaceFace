import { createHash } from 'node:crypto';

import { buildAtlasIndex } from '../../src/core/atlasIndex.js';
import {
  presentationOwnerAdmissionForWorldRecord,
} from '../../src/core/presentationAdmission.js';
import { createSimulation, SIM_DT } from '../../src/core/sim.js';
import { buildStepSpatialQuery } from '../../src/core/spatialQuery.js';
import {
  expandProxyPrimitives,
  resolveCollisionProxyManifest,
} from '../../src/data/collisionProxyManifests.js';
import {
  CERES_THROUGHLINE_BEACON_LOCAL_POS,
  CERES_WRECK_CATHEDRAL_LOCAL_POS,
} from '../../src/data/sectorAnchors.js';
import {
  globalToSectorLocalForSector,
  sectorLocalToGlobalForSector,
} from '../../src/data/sectorCoordinates.js';
import { SECTORS } from '../../src/data/sectors.js';
import { zonesForSector } from '../../src/data/sectorZones.js';
import { worldSiteAssetBinding } from '../../src/data/worldSiteAssetBindings.js';
import {
  WORLD_SITE_MANIFESTS,
  worldSiteManifestById,
} from '../../src/data/worldSiteManifests.js';
import { CINDER_SLUICE_SITE_ID } from '../../src/data/environmentalMachinery.js';
import { CERES_SHIPBREAK_SITE_ID } from '../../src/data/ceresShipbreak.js';
import { forEachDressingRow } from '../../src/world/dressingTable.js';
import { asteroidSites } from '../../src/systems/asteroidSites.js';
import { trafficRoleMixForSector } from '../../src/systems/traffic.js';
import { world } from '../../src/systems/world.js';
import {
  createWorldSiteRecord,
  planWorldSiteMaterialization,
} from '../../src/systems/worldSiteKernel.js';
import { syncWorldSiteMaterialization } from '../../src/systems/worldSiteRuntime.js';
import {
  buildSystemModel,
  resolveCourseTarget,
} from '../../src/ui/chart/chartScreen.js';
import {
  embodimentDigest,
  projectSectorEmbodiment,
} from '../../src/sim/sector/embodiment.js';
import {
  evaluatePq018CoordinateReservation,
  PQ018_COORDINATE_ENVELOPE_RADIUS_WU,
  PQ018_LANE_HALF_WIDTH_WU,
} from './pq018CoordinateReservation.mjs';
import {
  buildExactAgreementReport,
  buildMapLayoutRecord,
  buildMatchedBaselineRecord,
  buildMechanicalConditionReport,
  buildNaturalJobCensusReport,
  buildOffscreenProjectionReport,
  buildReentryIdempotenceReport,
  buildRoutingHonestyReport,
  PQ020_HELD_OUT_SEEDS,
  PQ020_MATCHED_BASELINE_HEADED_GROUPS,
} from './pq020CeresProofs.mjs';

export const PQ020_CERES_TOPOLOGY_SCHEMA = 'spaceface.pq020-ceres-topology.v1';
export const PQ020_CERES_SECTOR_ID = 'sector_ceres_belt';
export const PQ020_CATHEDRAL_SITE_ID = 'world_site_wreck_cathedral';
export const PQ020_CATHEDRAL_PLACE_ID = 'place_landmark_wreck_cathedral';
export const PQ020_CERES_ADDITIVE_WORLD_SITES_SCHEMA =
  'spaceface.pq020-ceres-additive-world-sites.v2';
export const PQ020_CERES_ADDITIVE_DRESSING_SCHEMA =
  'spaceface.pq020-ceres-additive-dressing.v1';
// Re-pinned 2026-09-09 after dormant belt rocks left the combat list for the compact field.
// Additive dressing still exists (presenter table); the digest now records 6 live asteroids
// (activity/geology) instead of the former sector-wide entityList belt. Prior digest was
// a6ea5a9622566ddfd9894b857eb34495fcdd7ad81dd4004ce3d2eaac5a070c83.
// Re-pinned 2026-09-12 after the far shelf (9c4509ff1 "Shelve far ships and wrecks until the
// player approaches", b8cce1567) started parking 14 of the cathedral's 15 planned bodies and the
// sluice's 4 wrecks as far-actor rows at boot. The census now counts live + shelved against the
// plan (cathedral 15/15, 14 shelved; sluice 5/5, 4 shelved) and records `shelvedEntities`. The
// core live cost is unchanged. Prior digest was
// f09251bb6637c48f264551a386a30ffc76d33b5d4a42fee87867e1f6243ec5a1.
// Re-pinned for the optic-structure lane: world.js now stamps the authored Ceres prism gallery
// (zone_ceres_prism_gallery) — a lattice of live collidable asteroid bodies — into
// sector_ceres_belt, so zones 5 → 6, the asteroid/entity census and collider count grow
// (66 → 108 colliders), and authored counts are otherwise unchanged. Prior digest was
// efa15466778447cf900b74fee7fa4f483168f7ce1bd826468139e289ffbe5cd0.
// 2026-09-26: the sanctioned release rebuild rewrote the cathedral GLB (serialization only —
// every pinned socket transform verified unmoved), so worldSite.releaseSha256 moved
// 32094bcd… → 6de8743a…. Only the embedded hash changed; all shape/census assertions still
// pass. Prior digest was 78a37d85d07aa6be57bcf885cd94e0e327246edea1a29b5d0dc46a119d63b38b.
// 2026-09-28: re-pinned after the Forge place/hull rebuild wave and the merge churn that carried
// it. Bisected to 863fede8f (2026-09-26, the re-pin above) as the last commit where this canary
// was green, then forward: the digest oscillated 78a37d85… / ee36315a… / db16cacc… purely because
// `worldSite.releaseSha256` and the collider count are rewritten by sanctioned asset rebuilds —
// this digest folds an asset-build hash into an authored-topology canary, so every rebuild
// invalidates it. Nothing about the Ceres topology changed: cathedral 15/15 materialized
// (14 shelved), sluice 5/5 (4 shelved), all exact-agreement and additive-census assertions pass,
// and the structural census is unchanged at 23 entities / 184 colliders. Only the embedded hash
// moved. Prior digest was ee36315ae7010ee127d17f10432c08ee8bbfc5a8737e3663f897a0d2b8827aa9.
// 2026-09-28 (packet 8): re-pinned after the Forge place/pod/ore rebuild wave — the pack release
// now carries forge provenance and the republished GLBs moved collision-proxy manifests
// (colliders 184 → 190) plus embedded release hashes. Every authored-topology, exact-agreement and
// additive-census assertion still passes; cathedral 15/15 materialized (14 shelved), sluice 5/5.
// Prior digest was db16cacc9f0af7a764c4be8157c9fc0db3d60839a545deb99ed4f8e2fa24cd08.
// 2026-09-28: re-pinned for the alien-ecology additive seam (PR #170): the Closed Refinery
// (closed_refinery, zone_ceres_closed_refinery) casts a 12-fauna colony into the structural
// census and adds one authored POI + one appended zone (pois 5→6, zones 6→7, entities
// 23→35, colliders unchanged at 190). No cathedral/route/pocket geometry moved.
// Prior digest was daac8aa195abf9517f8b5a2036824894080e4fcad68f823b03bdb3425bdfc188.
// 2026-09-29: re-pinned for the Kettle Line (WF-10, 7885a276d): three authored drift-trail POIs
// (poi_kettle_hopper / poi_kettle_ribs / poi_kettle_stern) each stand a live fx marker in the
// sector, so authored pois 6 → 9, entities 35 → 38, byType fx 9 → 12; colliders unchanged at 190.
// No cathedral/route/pocket geometry moved and every other assertion still passes. Prior digest
// was 1e19a7cfa232d4842c5bf8d440432dd3ffa39983c7f4fa5ca47a005c34c461db.
// 2026-09-29: re-pinned for Solid-World Package E (b7b499263): non-landmark rocks ≤ 90 WU became
// dynamic bodies, and dynamic bodies are not compound-skin eligible, so the six live Ceres
// asteroids dropped their measured `skin:` manifests for single ball colliders (colliders
// 190 → 68: the 128 skin primitives on asteroids 4/5/9/36/38/68 became 6 balls). Entity/type
// census, cathedral census, releaseSha256 and every other assertion are unchanged. Prior digest
// was c4c49314e678ae40bb122dd2f53edd17b2841d3bcf81f4894d6f351a8e7f3faa.
// 2026-09-30: re-pinned for solid contact dynamics (eb1869826 "make contacts solid and keep
// player heading true"): dynamic bodies now adopt measured solid skins via SKIN_DYNAMIC_TYPES,
// restoring compound collision proxies to the 6 live asteroids (128 primitives) and 2 live ships
// (48 primitives), growing colliders from 68 (single balls/capsules) to 236 (60 station/gate +
// 128 asteroid + 48 ship). Entity/type census, cathedral census, releaseSha256 and every other
// topology assertion are unchanged. Prior digest was 718d39d8123d511762ea7f84901c359088fe1372c55abae632271c8e2eb32544.
// 2026-10-05: re-pinned after adjudicating D90/D145 — every delta traced to authored work.
// SOLSTICE / SL-9 (5103e8668) added the Star Lantern (poi_solstice_lantern) → authored pois
// 9 → 10. _spawnPOIs() draws two rng values per POI even for authored fixed `pos`, so the new
// POI shifts the deterministic spawn stream: one patrol ship's new landing falls inside the
// far-shelf boundary, so the live core census drops ship 2 → 1 (entities 38 → 37, collidable
// 14 → 13, colliders 236 → 212 as its 24-primitive solid skin leaves the live list). The
// Long Berth yard tug now stays live too — D141 (09132834b) excludes physical worldOneOff
// bodies from the far shelf because lean far rows strip the identity fields needed to
// rematerialize them without duplicates — but additive-dressing entities are excluded from
// this core census, so it moves only the dressing pin below, not this digest's entity counts.
// Cathedral census 15/15 (14 shelved), all topology/exact-agreement assertions unchanged.
// Prior digest was b0627637f6ac3f120dc67fb2197c0817165bf3d002dcaf8ca1fcacf9af9028c0.
// 2026-10-03: re-pinned for the solid-dressing lane (D161 adjudication): Ceres activity
// objects that re-point dressing props (disabled refinery hull → dead-hulk draw, bait wreck,
// grave shard, cargo staging pod → barge draw) now take fixed measured-skin bodies, so their
// census rows gained real colliders. The transit weigh beacon keeps its authored no-presence
// contract (explicit `collides:false` on poi_ceres_throughline — it stays a non-colliding
// route marker mid-lane). Entity/type census, cathedral census, releaseSha256 and every
// topology/exact-agreement assertion are unchanged. Prior digest was
// 8404e62c8acaa5e75feca22c173c32ee3597254df16ab0f4db176d516cf77e1b.
//
// 2026-10-05 (7f6f048ef): the four Ceres activity-object slots (dead hulk, bait wreck, grave
// shard, conveyor barge) repoint ambient props the pocket loop was going to draw anyway — the
// pocket contract says a slot is free of entity, collider, and draw cost, so the slot entities
// take the ghost branch instead of measured-skin bodies. Census moves 19→15 collidable and
// 329→260 colliders; the remaining solids are the legit dressing targets. Prior digest was
// 1e245a850b53c10a7de1cda7ce4caf7cf97685e39f5e1b39e30529c4b15e68a6.
// 2026-10-12 (D186): far residency (b7a4f2494, d51aba898) shelves the Cathedral's fourteen
// static wrecks at boot and keeps Second Measure's compound payload sections approach-dormant,
// so the one-tick core census reads 38 entities / 16 solids / 284 primitives with 14 shelved
// site bodies. Every exact pin already matched; the additive census now proves approach
// materialization (schema v2, `approachDormant` == structural sections). Prior digest was
// f3ddedcef9d4992fcf9a7c39c983fe967ab1f4906e72a4302e148fd203b5d333.
// 2026-10-13 (first-session lane): Ceres authored POIs 12→14 — poi_ceres_flare_rack and
// poi_ceres_weigh_pin furnish the bare 4,700 wu arrival leg from the Helios gate (plain
// beacon rows: two entities, no colliders, no pocket intrusion — the corridor a new player
// crosses after the first jump). Prior digest was
// 8f38ca9502b927fce2a250462f209a4a91238bf32b9c384b35f07839f3abaf6e.
// 2026-10-18 (ceres-ambush-pack-dart): Ceres enemyDensity 0.18 → 0.73 funds the authored
// belt-shadow pack, and the density dial is a direct wreckAftermathDressingForSector input
// (world.js passes sector.enemyDensity), so the Reach-heavy belt authors two more aftermath
// solids (fx 4→6, colliders 38→68) plus the two live squad ships. Causality-proved by
// neutralization: HEAD data passes, the authored data fails, the re-pin passes. Prior digest
// was d0f9f1328761b4515fb95d96be9796198454f9c1d074e5c338540eccfed5b4cd.
// 2026-10-18 (6926e5d09c9, Ceres derelict scavenger fix): zone_ceres_derelict and poi_driller
// moved west ({240,-1180} → {-840,-1180}) out of Belt Outpost's ambient-spawn protection
// bubble, so the zone's authored scavenger presence materializes one live reaver hull in the
// one-tick core — 44 entities { ship 5 → 6 } / 20 collidable / 378 colliders (+23 for the
// hull's measured skin). Causality-proved by entity inspection: the sixth live ship is
// data.ai.zoneId 'zone_ceres_derelict'. Prior digest was
// 2c8f6fcee520650cb055d02f08f44b9070d5e40506c671a1030c64d4622f0eed.
// 2026-10-19 (c8eec27a272, D226): the wreck-cathedral LOD1 re-author rebuilt the release GLB
// (6de8743a… → 163ae512…), which moves the embedded worldSite.releaseSha256 inside the digest.
// Entity/type census (44/20), colliders (378), cathedral census (15/15, 14 shelved), authored
// counts, residency tier and presentation admission are all unchanged — verified against the
// live receipt, which passes with only this digest moved. Prior digest was
// cd33a6853a0c32d493efaf80d12c8eb4a412596c821811f00c759f0c95793acc.
// 2026-10-25 (ATT S-01..S-15, 1312cc53bb): ~95 authored POIs shifted the sector spawn stream;
// the aftermath RNG now selects aft_engine_section (19-prim skin) where it used to pick
// aft_cargo_module (24-prim) — wreckAftermath colliders 68 → 63 on both fields. The vigil
// beacon's authored approach placement also encroached the cathedral reservation and was
// moved 850 wu down-approach (sectors.js). Causality-proved by paired census dumps on
// golden-vs-HEAD exports: only the two aftermath picks and entity-id renumbering differ.
// Prior digest was ef111a91e4f2aceb637f368104df3e90f1db8006af77ba6f54ff05f399e6dea7.
export const PQ020_EXPECTED_STRUCTURAL_COST_DIGEST =
  '285f56f22fd08af58dd1fe9c62700cfff2a864742d285b0fcdb0ada2c042faa8';

// PR221 preserves static site anatomy under its canonical owner: the Cathedral's fourteen
// wrecks stay live instead of losing fixed/compound geometry on the generic far shelf. Ceres
// also gains Second Measure and RU-7's work-yard POIs; the seeded patrol moves into live range.
// The seed47 one-tick core is 52 entities / 23 solids / 291 primitives, with no geometry moved.
const EXPECTED_ADDITIVE_WORLD_SITE_IDS = Object.freeze([CINDER_SLUICE_SITE_ID, CERES_SHIPBREAK_SITE_ID]);
// 2026-10-03 (solid-dressing lane, D161 adjudication): dressing structures the player can see
// now take fixed measured-skin bodies — the census collider equals the drawn model, sized from
// modelTruthCensus. Pieces under the craft-scale floor (frag scraps, small pins) stay ghosts.
// 2026-11 (crusher re-author): place_crusher_module source+release GLBs were re-authored in the
// everyday_space_kit incubator lane; the regenerated modelTruthCensus skin decomposes to 12
// capsules instead of 10 — live skid 24 + crusher 12 + rack 24, so 58 → 60.
const EXPECTED_ADDITIVE_DRESSING_CENSUSES = Object.freeze({
  everydaySpaceKit: Object.freeze({
    entities: 6,
    byType: Object.freeze({ fx: 6 }),
    collidable: 3,
    colliders: 60,
  }),
  wreckAftermath: Object.freeze({
    entities: 6,
    byType: Object.freeze({ fx: 6 }),
    collidable: 5,
    // Second Measure adds a wreck-field anchor. The same isolated aftermath RNG now selects
    // a different ordinary field (pre-PR221 sectors alone restore the old 58 primitives).
    // ceres-ambush-pack-dart (2026-10-18): enemyDensity is a direct aftermath dressing input,
    // so funding the belt-shadow pack (0.18 → 0.73) authors two more Reach-wreck solids.
    // 2026-10-25 (1312cc53bb): the ATT S-row spawn-stream shift picks aft_engine_section
    // (19-prim skin) over aft_cargo_module (24-prim) — 68 → 63.
    colliders: 63,
  }),
  // PQ-143.02: the Long Berth yard tug is an authored physical wreck (0c6f0ea1a). It used to
  // leave this census whenever the far-actor shelf took it; D141 (09132834b) deliberately
  // excludes data.worldOneOff bodies from shelving — lean far rows strip the identity fields
  // needed to rematerialize a unique one-off and re-minted duplicates — so it stays live,
  // collidable, and carries its 24-primitive measured skin. The strut shrine, the pirate ram,
  // and the pod-field shells above the craft-scale floor join it as measured-skin solids under
  // the solid-dressing lane. Still excluded from the core structural census.
  // 2026-10-27 (d29c8a41f8e, Ceres furnace opening): the quarantined ore hauler
  // (oneoff_refinery_quarantine_hauler, place_dead_hulk beside the refinery worksite) joins as one
  // more measured-skin solid — 11 → 12 entities, fx 10 → 11, collidable 9 → 10, colliders 183 → 207
  // (its 24-primitive skin). No pocket, route or cathedral geometry moved.
  worldOneOff: Object.freeze({
    entities: 12,
    byType: Object.freeze({ fx: 11, wreck: 1 }),
    collidable: 10,
    colliders: 207,
  }),
});

const EXPECTED_POCKETS = Object.freeze({
  civic: Object.freeze({
    sourceId: 'station_ceres',
    center: Object.freeze({ x: -1100, z: 620 }),
    radius: 720,
  }),
  production: Object.freeze({
    sourceId: 'zone_ceres_belt',
    center: Object.freeze({ x: 500, z: -700 }),
    radius: 850,
  }),
  transit: Object.freeze({
    sourceId: 'zone_ceres_throughline',
    center: Object.freeze({ x: 3155, z: -955 }),
    radius: 500,
  }),
  cathedral: Object.freeze({
    sourceId: PQ020_CATHEDRAL_SITE_ID,
    center: CERES_WRECK_CATHEDRAL_LOCAL_POS,
    radius: PQ018_COORDINATE_ENVELOPE_RADIUS_WU,
  }),
});

const STALE_CATHEDRAL_PROPOSAL = Object.freeze({ x: -720, z: -2120 });
const ROUTE_ORDER = Object.freeze(['civic', 'production', 'transit', 'cathedral']);
const REQUIRED_HEADED_STUB_FIELDS = Object.freeze({
  routePerformance: Object.freeze(['p95Ms', 'p99Ms', 'hitchCount']),
  assetLifecycle: Object.freeze(['renderAdmissionMs', 'gpuResidencyBytes']),
  visualStates: Object.freeze(['close', 'default', 'far', 'motion', 'appliedLod']),
  rendererStructure: Object.freeze(['drawCalls', 'shaderPrograms']),
});

export async function buildPq020CeresTopologySnapshot() {
  const sector = SECTORS.find((candidate) => candidate.id === PQ020_CERES_SECTOR_ID);
  if (!sector) throw new Error(`${PQ020_CERES_SECTOR_ID} missing`);

  const cathedralManifest = worldSiteManifestById(PQ020_CATHEDRAL_SITE_ID);
  if (!cathedralManifest) throw new Error(`${PQ020_CATHEDRAL_SITE_ID} manifest missing`);
  const cathedralBinding = worldSiteAssetBinding(PQ020_CATHEDRAL_PLACE_ID);
  if (!cathedralBinding) throw new Error(`${PQ020_CATHEDRAL_PLACE_ID} binding missing`);

  const zones = zonesForSector(PQ020_CERES_SECTOR_ID);
  const civicStation = sector.stations?.find((candidate) => candidate.id === 'station_ceres');
  const civicZone = zones.find((candidate) => candidate.id === 'zone_ceres_refinery');
  const productionZone = zones.find((candidate) => candidate.id === 'zone_ceres_belt');
  const transitZone = zones.find((candidate) => candidate.id === 'zone_ceres_throughline');
  const transitPoi = sector.pois?.find((candidate) => candidate.id === 'poi_ceres_throughline');
  if (!civicStation || !civicZone || !productionZone || !transitZone || !transitPoi) {
    throw new Error('PQ-020 authored Ceres pocket data is incomplete');
  }

  const cathedralLocal = globalToSectorLocalForSector(
    cathedralManifest.placement.pos,
    PQ020_CERES_SECTOR_ID,
  );
  const coordinateReservation = evaluatePq018CoordinateReservation();
  const pockets = [
    pocketRow('civic', civicStation.id, civicStation.pos, civicZone.radius),
    pocketRow('production', productionZone.id, productionZone.center, productionZone.radius),
    pocketRow('transit', transitZone.id, transitZone.center, transitZone.radius),
    pocketRow(
      'cathedral',
      cathedralManifest.id,
      cathedralLocal,
      cathedralManifest.debug?.reservationEnvelope,
    ),
  ];

  const harness = await buildHeadlessCeresHarness({
    sector,
    cathedralManifest,
    cathedralBinding,
  });
  const atlasNode = buildAtlasIndex().nodes.find((node) => node.id === transitPoi.id);
  const systemMarker = harness.systemModel.points.find((point) => point.id === transitPoi.id);
  const denseAsteroid = (sector.hazards || []).find((candidate) => candidate.type === 'dense_asteroid');
  const primaryField = (sector.fields || []).find((candidate) => candidate.id === 'f_ceres_1');
  const beltOutpost = sector.stations?.find((candidate) => candidate.id === 'station_beltout');
  const heliosGate = sector.gates?.find((candidate) => candidate.to === 'sector_helios_prime');
  const tethysGate = sector.gates?.find((candidate) => candidate.to === 'sector_tethys_junction');
  const approachMidpoint = heliosGate?.pos && tethysGate?.pos
    ? {
      x: (heliosGate.pos.x + tethysGate.pos.x) / 2,
      z: (heliosGate.pos.z + tethysGate.pos.z) / 2,
    }
    : null;
  const trafficMix = trafficRoleMixForSector(sector);
  const embodimentIntents = projectSectorEmbodiment({
    sectorId: sector.id,
    sector,
    node: {
      danger: 0.35,
      pricePressure: 0,
      influence: { faction_dmc: 1 },
      dominantFactionId: 'faction_dmc',
      contestMargin: 1,
    },
    seed: 47,
    epochDays: 0,
    baseDanger: 0.35,
  });
  const densityIntent = embodimentIntents.find((intent) => intent.kind === 'traffic_density');
  const beaconCourse = systemMarker ? resolveCourseTarget(systemMarker) : null;

  const snapshot = {
    schema: PQ020_CERES_TOPOLOGY_SCHEMA,
    sectorId: sector.id,
    cathedral: {
      siteId: cathedralManifest.id,
      placeId: cathedralManifest.visualRoot?.placeId || null,
      local: roundPoint(cathedralLocal),
      global: roundPoint(cathedralManifest.placement.pos),
      reservationRadius: Number(cathedralManifest.debug?.reservationEnvelope),
      coordinateReservation: {
        pass: coordinateReservation.pass,
        minimumClearance: coordinateReservation.minimumClearance,
        receiptDigest: coordinateReservation.receiptDigest,
      },
      releaseSha256: cathedralBinding.release.sha256,
    },
    topology: {
      pockets,
      worldRadius: Number(sector.worldRadius),
    },
    transit: {
      zoneId: transitZone.id,
      noPresenceBudget: transitZone.presence == null,
      approachGates: {
        helios: heliosGate?.pos ? roundPoint(heliosGate.pos) : null,
        tethys: tethysGate?.pos ? roundPoint(tethysGate.pos) : null,
      },
      approachMidpoint: roundPoint(approachMidpoint),
      zoneCenteredOnApproachMidpoint: samePoint(transitZone.center, approachMidpoint),
      beacon: {
        id: transitPoi.id,
        placeId: transitPoi.landmarkGlb || null,
        local: roundPoint(transitPoi.pos),
        global: atlasNode?.globalPos ? roundPoint(atlasNode.globalPos) : null,
        physicalGlobal: harness.beaconPhysicalGlobal,
        physicalPlaceId: harness.beaconPhysicalPlaceId,
        systemMapDrawPos: systemMarker?.drawPos ? roundPoint(systemMarker.drawPos) : null,
        courseGlobal: beaconCourse?.pos ? roundPoint(beaconCourse.pos) : null,
        courseAutopilot: beaconCourse?.autopilot === true,
        positionAliasesCanonicalPos: transitPoi.position === transitPoi.pos,
        insideTransitPocket: pointInsideDisc(transitPoi.pos, transitZone.center, transitZone.radius),
        materialized: harness.beaconMaterialized,
      },
    },
    production: {
      zoneId: productionZone.id,
      beltOutpostId: beltOutpost?.id || null,
      beltOutpostInsideProduction: pointInsideDisc(
        beltOutpost?.pos,
        productionZone.center,
        productionZone.radius,
      ),
      civicZoneCenteredOnStation: samePoint(civicZone.center, civicStation.pos),
      primaryFieldId: primaryField?.id || null,
      primaryFieldInsideProduction: pointInsideDisc(
        primaryField?.center,
        productionZone.center,
        productionZone.radius,
      ),
      mechanicalCondition: {
        type: denseAsteroid?.type || null,
        owner: denseAsteroid ? 'world.hazards' : null,
        center: denseAsteroid?.center ? roundPoint(denseAsteroid.center) : null,
        radius: Number(denseAsteroid?.radius) || null,
        centerInsideProduction: pointInsideDisc(
          denseAsteroid?.center,
          productionZone.center,
          productionZone.radius,
        ),
      },
    },
    deterministicEffects: {
      industries: {
        mining: sector.industries?.mining === true,
        refinery: sector.industries?.refinery === true,
      },
      trafficRoleWeights: {
        hauler: trafficMix.hauler,
        miner: trafficMix.miner,
        patrol: trafficMix.patrol,
        escort: trafficMix.escort,
        pirate: trafficMix.pirate,
      },
      offscreenEmbodiment: {
        intentCount: embodimentIntents.length,
        digest: embodimentDigest(embodimentIntents),
        roleMixBias: densityIntent?.payload?.roleMixBias || null,
      },
    },
    rejectedStaleProposal: {
      local: { ...STALE_CATHEDRAL_PROPOSAL },
      radius: PQ018_COORDINATE_ENVELOPE_RADIUS_WU,
      ...evaluateConservativeLaneReservation(
        sector,
        STALE_CATHEDRAL_PROPOSAL,
        PQ018_COORDINATE_ENVELOPE_RADIUS_WU,
      ),
    },
    structuralCost: harness.structuralCost,
    additiveWorldSites: harness.additiveWorldSites,
    additiveDressing: harness.additiveDressing,
    requiresHeaded: headedEvidenceStubs(),
  };

  // ── PQ-020 continuation proofs ───────────────────────────────────────────────────────────────
  // Every row below, including additiveWorldSites and additiveDressing above, is a SIBLING of
  // `structuralCost`.
  // `structuralCost` deliberately remains the Cathedral-inclusive PQ-020 core: its digest
  // b2232d1d… is pinned, while manifest-identified later World Sites fail closed in their own
  // live-versus-planned census instead of silently moving or weakening that core.
  snapshot.naturalJobs = buildNaturalJobCensusReport();
  snapshot.offscreenProjection = buildOffscreenProjectionReport();
  snapshot.mechanicalCondition = buildMechanicalConditionReport();
  snapshot.reentryIdempotence = buildReentryIdempotenceReport();
  snapshot.exactAgreement = buildExactAgreementReport();
  snapshot.routing = buildRoutingHonestyReport();
  snapshot.matchedBaseline = buildMatchedBaselineRecord({
    structuralCost: harness.structuralCost,
    route: buildRoute(pockets),
    mapLayout: buildMapLayoutRecord(),
    naturalJobs: snapshot.naturalJobs,
    offscreen: snapshot.offscreenProjection,
    routing: snapshot.routing,
  });
  return snapshot;
}

export function validatePq020CeresTopologySnapshot(snapshot) {
  const failures = [];
  if (!snapshot || snapshot.schema !== PQ020_CERES_TOPOLOGY_SCHEMA) {
    failures.push(`schema:${snapshot?.schema || 'missing'}`);
  }
  if (snapshot?.sectorId !== PQ020_CERES_SECTOR_ID) {
    failures.push(`sectorId:${snapshot?.sectorId || 'missing'}`);
  }

  const cathedral = snapshot?.cathedral || {};
  exact(failures, 'cathedral.siteId', cathedral.siteId, PQ020_CATHEDRAL_SITE_ID);
  exact(failures, 'cathedral.placeId', cathedral.placeId, PQ020_CATHEDRAL_PLACE_ID);
  exactPoint(failures, 'cathedral.local', cathedral.local, CERES_WRECK_CATHEDRAL_LOCAL_POS);
  exactPoint(
    failures,
    'cathedral.global',
    cathedral.global,
    sectorLocalToGlobalForSector(CERES_WRECK_CATHEDRAL_LOCAL_POS, PQ020_CERES_SECTOR_ID),
  );
  exact(
    failures,
    'cathedral.reservationRadius',
    cathedral.reservationRadius,
    PQ018_COORDINATE_ENVELOPE_RADIUS_WU,
  );
  if (cathedral.coordinateReservation?.pass !== true) {
    failures.push('cathedral.coordinateReservation:not-pass');
  }

  const pockets = Array.isArray(snapshot?.topology?.pockets)
    ? snapshot.topology.pockets.map((candidate) => ({
      id: candidate.id,
      sourceId: candidate.sourceId,
      center: roundPoint(candidate.center),
      radius: Number(candidate.radius),
    }))
    : [];
  for (const [id, expected] of Object.entries(EXPECTED_POCKETS)) {
    const actual = pockets.find((candidate) => candidate.id === id);
    if (!actual) {
      failures.push(`pocket:${id}:missing`);
      continue;
    }
    exact(failures, `pocket:${id}:sourceId`, actual.sourceId, expected.sourceId);
    exactPoint(failures, `pocket:${id}:center`, actual.center, expected.center);
    exact(failures, `pocket:${id}:radius`, actual.radius, expected.radius);
  }

  const overlaps = buildOverlapRows(pockets);
  for (const row of overlaps) {
    if (!Number.isFinite(row.clearance) || row.clearance < 0) {
      failures.push(`overlap:${row.pair}:${row.clearance}`);
    }
  }
  const boundaryRows = pockets.map((candidate) => ({
    id: candidate.id,
    clearance: round(
      Number(snapshot?.topology?.worldRadius)
        - Math.hypot(candidate.center.x, candidate.center.z)
        - candidate.radius,
    ),
  })).sort((left, right) => left.clearance - right.clearance || left.id.localeCompare(right.id));
  for (const row of boundaryRows) {
    if (!Number.isFinite(row.clearance) || row.clearance < 0) {
      failures.push(`boundary:${row.id}:${row.clearance}`);
    }
  }

  const route = buildRoute(pockets);
  for (const leg of route.legs) {
    if (!Number.isFinite(leg.distance) || leg.distance <= 0
        || samePoint(leg.start, leg.end)) {
      failures.push(`route:${leg.id}:degenerate`);
    }
  }

  const transit = snapshot?.transit || {};
  exactPoint(
    failures,
    'transit.beacon.local',
    transit.beacon?.local,
    CERES_THROUGHLINE_BEACON_LOCAL_POS,
  );
  exactPoint(
    failures,
    'transit.beacon.global',
    transit.beacon?.global,
    sectorLocalToGlobalForSector(CERES_THROUGHLINE_BEACON_LOCAL_POS, PQ020_CERES_SECTOR_ID),
  );
  exactPoint(
    failures,
    'transit.beacon.physicalGlobal',
    transit.beacon?.physicalGlobal,
    sectorLocalToGlobalForSector(CERES_THROUGHLINE_BEACON_LOCAL_POS, PQ020_CERES_SECTOR_ID),
  );
  exactPoint(
    failures,
    'transit.beacon.systemMapDrawPos',
    transit.beacon?.systemMapDrawPos,
    CERES_THROUGHLINE_BEACON_LOCAL_POS,
  );
  exact(
    failures,
    'transit.beacon.physicalPlaceId',
    transit.beacon?.physicalPlaceId,
    'place_lane_beacon',
  );
  exactPoint(
    failures,
    'transit.beacon.courseGlobal',
    transit.beacon?.courseGlobal,
    sectorLocalToGlobalForSector(CERES_THROUGHLINE_BEACON_LOCAL_POS, PQ020_CERES_SECTOR_ID),
  );
  if (transit.beacon?.courseAutopilot !== true) failures.push('transit:course-not-routable');
  if (transit.noPresenceBudget !== true) failures.push('transit:presence-budget');
  if (transit.zoneCenteredOnApproachMidpoint !== true
      || !samePoint(transit.approachMidpoint, EXPECTED_POCKETS.transit.center)) {
    failures.push('transit:not-live-gate-midpoint');
  }
  if (transit.beacon?.positionAliasesCanonicalPos !== true) failures.push('transit:position-alias');
  if (transit.beacon?.insideTransitPocket !== true) failures.push('transit:beacon-outside-zone');
  if (transit.beacon?.materialized !== true) failures.push('transit:beacon-not-materialized');

  const production = snapshot?.production || {};
  if (production.civicZoneCenteredOnStation !== true) failures.push('civic:zone-station-drift');
  if (production.beltOutpostId !== 'station_beltout'
      || production.beltOutpostInsideProduction !== true) {
    failures.push('production:belt-outpost-outside');
  }
  if (production.primaryFieldInsideProduction !== true) failures.push('production:field-outside');
  if (production.mechanicalCondition?.type !== 'dense_asteroid'
      || production.mechanicalCondition?.owner !== 'world.hazards'
      || production.mechanicalCondition?.centerInsideProduction !== true) {
    failures.push('production:mechanical-condition');
  }
  if (snapshot?.deterministicEffects?.industries?.mining !== true
      || snapshot?.deterministicEffects?.industries?.refinery !== true) {
    failures.push('industries:missing');
  }
  exact(
    failures,
    'trafficRoleWeights.hauler',
    snapshot?.deterministicEffects?.trafficRoleWeights?.hauler,
    45,
  );
  exact(
    failures,
    'trafficRoleWeights.miner',
    snapshot?.deterministicEffects?.trafficRoleWeights?.miner,
    40,
  );
  exact(
    failures,
    'offscreenEmbodiment.intentCount',
    snapshot?.deterministicEffects?.offscreenEmbodiment?.intentCount,
    3,
  );
  exact(
    failures,
    'offscreenEmbodiment.digest',
    snapshot?.deterministicEffects?.offscreenEmbodiment?.digest,
    // ceres-ambush-pack-dart (2026-10-18): the density-funded belt-shadow squad (two more
    // live ships) joins the offscreen embodiment mix. Prior digest was 2416862514.
    3217214187,
  );
  exact(
    failures,
    'offscreenEmbodiment.roleMixBias.hauler',
    snapshot?.deterministicEffects?.offscreenEmbodiment?.roleMixBias?.hauler,
    1.4,
  );
  exact(
    failures,
    'offscreenEmbodiment.roleMixBias.miner',
    snapshot?.deterministicEffects?.offscreenEmbodiment?.roleMixBias?.miner,
    2.2,
  );

  const stale = snapshot?.rejectedStaleProposal || {};
  if (stale.accepted !== false || !(Number(stale.minimumLaneClearance) < 0)) {
    failures.push('stale-cathedral-proposal:not-rejected');
  }

  validateStructuralCost(snapshot?.structuralCost, failures);
  validateAdditiveWorldSites(snapshot?.additiveWorldSites, failures);
  validateAdditiveDressing(snapshot?.additiveDressing, failures);
  validateHeadedStubs(snapshot?.requiresHeaded, failures);
  validateContinuationProofs(snapshot, failures);

  const structuralCostDigest = digest(snapshot?.structuralCost || null);
  exact(
    failures,
    'structuralCostDigest',
    structuralCostDigest,
    PQ020_EXPECTED_STRUCTURAL_COST_DIGEST,
  );
  const receiptCore = {
    schema: PQ020_CERES_TOPOLOGY_SCHEMA,
    sectorId: snapshot?.sectorId || null,
    cathedral,
    topology: {
      pockets,
      overlaps,
      boundaryClearances: boundaryRows,
      minimumBoundaryClearance: boundaryRows[0]?.clearance ?? null,
      worldRadius: Number(snapshot?.topology?.worldRadius) || null,
    },
    route,
    transit,
    production,
    deterministicEffects: snapshot?.deterministicEffects || null,
    rejectedStaleProposal: stale,
    structuralCost: snapshot?.structuralCost || null,
    additiveWorldSites: snapshot?.additiveWorldSites || null,
    additiveDressing: snapshot?.additiveDressing || null,
    requiresHeaded: snapshot?.requiresHeaded || null,
    naturalJobs: snapshot?.naturalJobs || null,
    offscreenProjection: snapshot?.offscreenProjection || null,
    mechanicalCondition: snapshot?.mechanicalCondition || null,
    reentryIdempotence: snapshot?.reentryIdempotence || null,
    exactAgreement: snapshot?.exactAgreement || null,
    routing: snapshot?.routing || null,
    matchedBaseline: snapshot?.matchedBaseline || null,
    structuralCostDigest,
    pass: failures.length === 0,
    failures,
  };
  return {
    ...receiptCore,
    receiptDigest: digest(receiptCore),
  };
}

export async function evaluatePq020CeresTopology() {
  try {
    return validatePq020CeresTopologySnapshot(await buildPq020CeresTopologySnapshot());
  } catch (error) {
    return {
      schema: PQ020_CERES_TOPOLOGY_SCHEMA,
      sectorId: PQ020_CERES_SECTOR_ID,
      pass: false,
      failures: [`harness:${error instanceof Error ? error.message : String(error)}`],
    };
  }
}

async function buildHeadlessCeresHarness({ sector, cathedralManifest, cathedralBinding }) {
  const sim = createSimulation({
    seed: 47,
    systems: [world, asteroidSites],
  });
  const { state } = sim;
  try {
    state.mode = 'flight';
    const origin = sectorLocalToGlobalForSector({ x: 0, z: 0 }, sector.id);
    const player = sim.spawn({
      type: 'ship',
      team: 0,
      pos: origin,
      vel: { x: 0, z: 0 },
      radius: 10,
      mass: 1,
      collides: false,
      data: { pq020HarnessPlayer: true },
    });
    state.playerId = player.id;
    sim.registry.get('world').enterSector(sector.id, {
      continuous: true,
      noTeleport: true,
      placePlayer: false,
    });
    sim.step(SIM_DT);

    const liveCeresEntities = [...state.entities.values()]
      .filter((entity) => entity && entity.alive !== false && !entity.data?.pq020HarnessPlayer)
      .filter((entity) => entitySectorId(entity) === sector.id
        || worldRecordId(entity).startsWith(`${PQ020_CATHEDRAL_SITE_ID}/`));
    // Since 2026-09-09 (9c4509ff1, b8cce1567) ships and wrecks beyond the player's bubble are
    // shelved as far-actor rows (src/world/farActorTable.js) until the player approaches. A shelved
    // row is still the planned materialization of its world site — it keeps its worldRecordId,
    // pose, mass and collides flag and is promoted back to a live body on approach — so the site
    // census counts live + shelved against the plan and records how many were shelved. The core
    // structural-cost census stays live-only: that is the real per-tick cost of the sector.
    const farTable = state.world && state.world.farActors;
    const farCeresRows = ((farTable && Array.isArray(farTable.rows)) ? farTable.rows : [])
      .filter((row) => row && row.alive !== false)
      .filter((row) => entitySectorId(row) === sector.id
        || worldRecordId(row).startsWith(`${PQ020_CATHEDRAL_SITE_ID}/`));
    const materializedCeresEntities = [...liveCeresEntities, ...farCeresRows];
    const dressingRows = [];
    forEachDressingRow(state, (row) => {
      if (!row || row.alive === false) return;
      if (entitySectorId(row) === sector.id) dressingRows.push(row);
    });
    const additiveManifests = WORLD_SITE_MANIFESTS.filter((manifest) => (
      manifest.sectorId === sector.id && manifest.id !== PQ020_CATHEDRAL_SITE_ID
    ));
    const additiveDressing = buildAdditiveDressingCensus([...liveCeresEntities, ...dressingRows]);
    const additiveWorldObjectIds = new Set(additiveManifests.map((manifest) => manifest.worldObjectId));
    const entities = liveCeresEntities.filter((entity) => (
      !worldSiteOwnerIdForEntity(entity, additiveWorldObjectIds)
    )).filter((entity) => !isAdditiveDressingEntity(entity));
    const coreCensus = censusLiveEntities(entities);
    const siteEntities = materializedCeresEntities.filter((entity) => (
      worldRecordId(entity).startsWith(`${PQ020_CATHEDRAL_SITE_ID}/`)
    ));
    const shelvedSiteEntities = farCeresRows.filter((row) => (
      worldRecordId(row).startsWith(`${PQ020_CATHEDRAL_SITE_ID}/`)
    ));
    const cathedralPlan = planWorldSiteMaterialization(
      cathedralManifest,
      createWorldSiteRecord(cathedralManifest, { tick: 0 }),
    );
    const spatial = state.perfRuntime?.getReport?.()?.counters?.spatialQuery
      || buildStepSpatialQuery(state).counts;
    const beacon = entities.find((entity) => entity.data?.poiId === 'poi_ceres_throughline');
    const systemModel = buildSystemModel(state, sector.id);
    const structuralCost = {
      schema: 'spaceface.pq020-ceres-structural-cost.v1',
      scope: `${sector.id}:seed47:one-fixed-tick`,
      harness: {
        evidenceClass: sim.evidenceClassification.class,
        systems: [...sim.evidenceClassification.systemIds],
        seed: 47,
        ticks: 1,
        physicsBackend: 'not-initialized-headless',
      },
      authored: {
        stations: sector.stations?.length || 0,
        gates: sector.gates?.length || 0,
        fields: sector.fields?.length || 0,
        hazards: sector.hazards?.length || 0,
        pois: sector.pois?.length || 0,
        zones: zonesForSector(sector.id).length,
      },
      entities: {
        total: entities.length,
        byType: coreCensus.byType,
        collidable: coreCensus.collidable,
      },
      colliders: coreCensus.colliders,
      spatial: {
        queries: Number(spatial.queries) || 0,
        candidates: Number(spatial.candidates) || 0,
      },
      worldSite: {
        siteId: cathedralManifest.id,
        materializedEntities: siteEntities.length,
        shelvedEntities: shelvedSiteEntities.length,
        plannedEntities: cathedralPlan.entities.length,
        interactionProxies: cathedralPlan.components.length,
        collisionProxies: cathedralPlan.collisionProxies.length,
        operations: cathedralManifest.operations?.length || 0,
        releaseSha256: cathedralBinding.release.sha256,
      },
      residencyTier: state.world.residentSectors?.[sector.id]?.tier || null,
      presentationAdmission: presentationOwnerAdmissionForWorldRecord(
        `${cathedralManifest.worldObjectId}/root`,
        state,
      ),
    };
    // Far residency keeps a far site's structural payload sections dormant until approach —
    // a lean far row cannot rebuild their compound bodies — so the boot census above cannot
    // see them (D186: second_measure planned 12/16, boot 9/5). Walk each additive site once
    // with the player inside its approach envelope and census what rematerializes; that is
    // the site a player who flies in actually stands in, and the proof the compound sections
    // rebuild from the manifest rather than from a shelf row.
    const additiveApproach = {};
    for (const manifest of additiveManifests) {
      const siteOrigin = manifest.placement && manifest.placement.pos;
      if (!siteOrigin) continue;
      player.pos.x = siteOrigin.x;
      player.pos.z = siteOrigin.z;
      sim.step(SIM_DT);
      sim.step(SIM_DT);
      const ownerId = manifest.worldObjectId;
      const ownedBySite = (entity) => worldSiteOwnerIdForEntity(entity, new Set([ownerId])) === ownerId;
      const approachRows = [...state.entities.values()]
        .filter((entity) => entity && entity.alive !== false && !entity.data?.pq020HarnessPlayer)
        .filter(ownedBySite);
      const approachFarRows = ((farTable && Array.isArray(farTable.rows)) ? farTable.rows : [])
        .filter((row) => row && row.alive !== false && ownedBySite(row));
      additiveApproach[manifest.id] = {
        live: censusLiveEntities([...approachRows, ...approachFarRows]),
        shelved: approachFarRows.length,
      };
    }
    const additiveWorldSites = buildAdditiveWorldSiteCensus(
      materializedCeresEntities,
      additiveManifests,
      farCeresRows,
      additiveApproach,
    );
    return {
      structuralCost,
      additiveWorldSites,
      additiveDressing,
      systemModel,
      beaconPhysicalGlobal: beacon?.pos ? roundPoint(beacon.pos) : null,
      beaconPhysicalPlaceId: beacon?.data?.placeId || null,
      beaconMaterialized: !!beacon
        && beacon.type === 'fx'
        && beacon.data?.placeId === 'place_lane_beacon'
        && beacon.mass === 0
        && beacon.collides === false,
    };
  } finally {
    sim.dispose();
  }
}

function buildAdditiveWorldSiteCensus(materializedEntities, manifests, farRows = [], approach = {}) {
  const sites = [...manifests]
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((manifest) => {
      const ownerIds = new Set([manifest.worldObjectId]);
      const owned = (entity) => worldSiteOwnerIdForEntity(entity, ownerIds) === manifest.worldObjectId;
      // `boot` is what stands at sector entry: live bodies plus far-shelved rows (which keep
      // pose, mass, collides and worldRecordId and promote on approach). Since far residency
      // (b7a4f2494, d51aba898) a far site's structural payload sections are absent by design —
      // a lean far row cannot rebuild their compound bodies, so they are reauthored from the
      // manifest on approach. `live` is therefore the site as materialized against its plan
      // for a player who flies in: the approach census proves every shelved row promotes and
      // every dormant compound section rematerializes. `approachDormant` counts the rows only
      // approach standing materializes and must equal the manifest's structural sections.
      const boot = censusLiveEntities(materializedEntities.filter(owned));
      const shelved = farRows.filter(owned).length;
      const planned = censusPlannedWorldSite(manifest);
      const approached = approach[manifest.id] || null;
      const live = approached ? approached.live : boot;
      const approachDormant = approached
        ? Math.max(0, (Number(approached.live?.entities) || 0) - boot.entities)
        : null;
      return {
        siteId: manifest.id,
        worldObjectId: manifest.worldObjectId,
        manifestSchemaVersion: manifest.schemaVersion,
        producerKind: manifest.producer?.kind || null,
        live,
        boot,
        shelved,
        approachDormant,
        planned,
        exactAgreement: stableStringify(live) === stableStringify(planned),
      };
    });
  const totals = {
    live: sumEntityCensuses(sites.map((site) => site.live)),
    boot: sumEntityCensuses(sites.map((site) => site.boot)),
    planned: sumEntityCensuses(sites.map((site) => site.planned)),
  };
  return {
    schema: PQ020_CERES_ADDITIVE_WORLD_SITES_SCHEMA,
    sectorId: PQ020_CERES_SECTOR_ID,
    coreWorldSiteId: PQ020_CATHEDRAL_SITE_ID,
    exclusionPolicy: 'manifest_identified_non_cathedral_world_records',
    siteIds: sites.map((site) => site.siteId),
    sites,
    totals,
    allMaterializedExactlyAsPlanned: sites.every((site) => site.exactAgreement),
  };
}

function buildAdditiveDressingCensus(liveEntities) {
  const groupIds = Object.keys(EXPECTED_ADDITIVE_DRESSING_CENSUSES).sort();
  const groups = groupIds.map((id) => ({
    id,
    dataFlag: id,
    live: censusLiveEntities(liveEntities.filter((entity) => entity.data?.[id] === true)),
  }));
  const tagged = liveEntities.filter((entity) => isAdditiveDressingEntity(entity));
  const ambiguousEntities = tagged.filter((entity) => (
    groupIds.filter((id) => entity.data?.[id] === true).length !== 1
  )).length;
  return {
    schema: PQ020_CERES_ADDITIVE_DRESSING_SCHEMA,
    sectorId: PQ020_CERES_SECTOR_ID,
    exclusionPolicy: 'explicit_world_dressing_data_flags',
    groupIds,
    groups,
    totals: censusLiveEntities(tagged),
    ambiguousEntities,
  };
}

function isAdditiveDressingEntity(entity) {
  return Object.keys(EXPECTED_ADDITIVE_DRESSING_CENSUSES)
    .some((id) => entity?.data?.[id] === true);
}

function censusLiveEntities(entities) {
  const collidable = entities.filter((entity) => entity.collides === true);
  const colliders = collidable.reduce((sum, entity) => {
    const manifest = resolveCollisionProxyManifest(entity);
    return sum + (manifest ? expandProxyPrimitives(manifest, { entity }).length : 1);
  }, 0);
  return {
    entities: entities.length,
    byType: countTypes(entities),
    collidable: collidable.length,
    colliders,
  };
}

function censusPlannedWorldSite(manifest) {
  // A plan's `payload` is an abstract operation result: structural payloads materialize as
  // finite collidable wreck sections, including their authored compound boxes. Project with
  // the existing runtime owner, rather than duplicating its body/type rules in this checker.
  const sim = createSimulation({ seed: 47, systems: [] });
  try {
    const result = syncWorldSiteMaterialization({
      state: sim.state,
      helpers: sim.helpers,
      manifest,
      record: createWorldSiteRecord(manifest, { tick: 0 }),
    });
    return censusLiveEntities(result.entities);
  } finally {
    sim.dispose();
  }
}

function countTypes(entities) {
  const byType = {};
  for (const entity of entities) byType[entity.type] = (byType[entity.type] || 0) + 1;
  return Object.fromEntries(
    Object.entries(byType).sort(([left], [right]) => left.localeCompare(right)),
  );
}

function sumEntityCensuses(censuses) {
  const byType = {};
  let entities = 0;
  let collidable = 0;
  let colliders = 0;
  for (const census of censuses) {
    entities += Number(census?.entities) || 0;
    collidable += Number(census?.collidable) || 0;
    colliders += Number(census?.colliders) || 0;
    for (const [type, count] of Object.entries(census?.byType || {})) {
      byType[type] = (byType[type] || 0) + (Number(count) || 0);
    }
  }
  return {
    entities,
    byType: Object.fromEntries(
      Object.entries(byType).sort(([left], [right]) => left.localeCompare(right)),
    ),
    collidable,
    colliders,
  };
}

function worldSiteOwnerIdForEntity(entity, worldObjectIds) {
  const recordId = worldRecordId(entity);
  for (const worldObjectId of worldObjectIds) {
    if (recordId === worldObjectId || recordId.startsWith(`${worldObjectId}/`)) return worldObjectId;
  }
  return null;
}

function validateStructuralCost(value, failures) {
  if (!value || value.schema !== 'spaceface.pq020-ceres-structural-cost.v1') {
    failures.push('structuralCost:schema');
    return;
  }
  const integerFields = [
    ['entities.total', value.entities?.total],
    ['entities.collidable', value.entities?.collidable],
    ['colliders', value.colliders],
    ['spatial.queries', value.spatial?.queries],
    ['spatial.candidates', value.spatial?.candidates],
    ['worldSite.materializedEntities', value.worldSite?.materializedEntities],
  ];
  for (const [label, field] of integerFields) {
    if (!Number.isInteger(field) || field < 0) failures.push(`structuralCost:${label}`);
  }
  if (!(value.entities?.total > 0)) failures.push('structuralCost:entities-empty');
  if (!(value.entities?.collidable > 0)) failures.push('structuralCost:collidables-empty');
  if (!(value.colliders > 0)) failures.push('structuralCost:colliders-empty');
  exact(
    failures,
    'structuralCost.worldSite.siteId',
    value.worldSite?.siteId,
    PQ020_CATHEDRAL_SITE_ID,
  );
  exact(failures, 'structuralCost.worldSite.materializedEntities', value.worldSite?.materializedEntities, 15);
  exact(failures, 'structuralCost.worldSite.plannedEntities', value.worldSite?.plannedEntities, 15);
  exact(failures, 'structuralCost.residencyTier', value.residencyTier, 'FULL');
  exact(failures, 'structuralCost.presentationAdmission', value.presentationAdmission, 'headless');
}

function validateAdditiveWorldSites(value, failures) {
  if (!value || value.schema !== PQ020_CERES_ADDITIVE_WORLD_SITES_SCHEMA) {
    failures.push('additiveWorldSites:schema');
    return;
  }
  exact(failures, 'additiveWorldSites.sectorId', value.sectorId, PQ020_CERES_SECTOR_ID);
  exact(
    failures,
    'additiveWorldSites.coreWorldSiteId',
    value.coreWorldSiteId,
    PQ020_CATHEDRAL_SITE_ID,
  );
  exact(
    failures,
    'additiveWorldSites.exclusionPolicy',
    value.exclusionPolicy,
    'manifest_identified_non_cathedral_world_records',
  );

  const manifests = WORLD_SITE_MANIFESTS
    .filter((manifest) => (
      manifest.sectorId === PQ020_CERES_SECTOR_ID && manifest.id !== PQ020_CATHEDRAL_SITE_ID
    ))
    .sort((left, right) => left.id.localeCompare(right.id));
  const manifestIds = manifests.map((manifest) => manifest.id);
  if (stableStringify(manifestIds) !== stableStringify(EXPECTED_ADDITIVE_WORLD_SITE_IDS)) {
    failures.push(
      `additiveWorldSites:manifest-set:${stableStringify(manifestIds)}`
      + `!=${stableStringify(EXPECTED_ADDITIVE_WORLD_SITE_IDS)}`,
    );
  }
  if (stableStringify(value.siteIds) !== stableStringify(manifestIds)) {
    failures.push(`additiveWorldSites:siteIds:${stableStringify(value.siteIds || null)}`);
  }

  const sites = Array.isArray(value.sites) ? value.sites : [];
  exact(failures, 'additiveWorldSites.siteCount', sites.length, manifests.length);
  const expectedCensuses = [];
  for (const manifest of manifests) {
    const row = sites.find((candidate) => candidate?.siteId === manifest.id);
    if (!row) {
      failures.push(`additiveWorldSites:${manifest.id}:missing`);
      continue;
    }
    const expected = censusPlannedWorldSite(manifest);
    expectedCensuses.push(expected);
    exact(failures, `additiveWorldSites.${manifest.id}.worldObjectId`, row.worldObjectId, manifest.worldObjectId);
    exact(
      failures,
      `additiveWorldSites.${manifest.id}.manifestSchemaVersion`,
      row.manifestSchemaVersion,
      manifest.schemaVersion,
    );
    exact(
      failures,
      `additiveWorldSites.${manifest.id}.producerKind`,
      row.producerKind,
      manifest.producer?.kind || null,
    );
    if (stableStringify(row.planned) !== stableStringify(expected)) {
      failures.push(
        `additiveWorldSites.${manifest.id}.planned:${stableStringify(row.planned || null)}`
        + `!=${stableStringify(expected)}`,
      );
    }
    if (stableStringify(row.live) !== stableStringify(expected)) {
      failures.push(
        `additiveWorldSites.${manifest.id}.live:${stableStringify(row.live || null)}`
        + `!=${stableStringify(expected)}`,
      );
    }
    // Only a manifest's structural sections may stand approach-dormant at boot; anything else
    // missing from the approach census is a real materialization gap, not residency policy.
    const structuralSections = (manifest.payloads || [])
      .filter((payload) => payload && payload.structural).length;
    exact(
      failures,
      `additiveWorldSites.${manifest.id}.approachDormant`,
      row.approachDormant,
      structuralSections,
    );
    exact(failures, `additiveWorldSites.${manifest.id}.exactAgreement`, row.exactAgreement, true);
  }

  const expectedTotals = sumEntityCensuses(expectedCensuses);
  if (stableStringify(value.totals?.planned) !== stableStringify(expectedTotals)) {
    failures.push('additiveWorldSites.totals.planned');
  }
  if (stableStringify(value.totals?.live) !== stableStringify(expectedTotals)) {
    failures.push('additiveWorldSites.totals.live');
  }
  exact(
    failures,
    'additiveWorldSites.allMaterializedExactlyAsPlanned',
    value.allMaterializedExactlyAsPlanned,
    true,
  );

  const cinder = sites.find((site) => site?.siteId === CINDER_SLUICE_SITE_ID);
  const expectedCinder = {
    entities: 5,
    byType: { fx: 1, wreck: 4 },
    collidable: 2,
    colliders: 2,
  };
  if (stableStringify(cinder?.planned) !== stableStringify(expectedCinder)) {
    failures.push(`additiveWorldSites.${CINDER_SLUICE_SITE_ID}:contract-drift`);
  }
  const secondMeasure = sites.find((site) => site?.siteId === CERES_SHIPBREAK_SITE_ID);
  const expectedSecondMeasure = {
    entities: 12,
    byType: { fx: 1, wreck: 11 },
    collidable: 8,
    colliders: 16,
  };
  if (stableStringify(secondMeasure?.planned) !== stableStringify(expectedSecondMeasure)) {
    failures.push(`additiveWorldSites.${CERES_SHIPBREAK_SITE_ID}:contract-drift`);
  }
}

function validateAdditiveDressing(value, failures) {
  if (!value || value.schema !== PQ020_CERES_ADDITIVE_DRESSING_SCHEMA) {
    failures.push('additiveDressing:schema');
    return;
  }
  exact(failures, 'additiveDressing.sectorId', value.sectorId, PQ020_CERES_SECTOR_ID);
  exact(
    failures,
    'additiveDressing.exclusionPolicy',
    value.exclusionPolicy,
    'explicit_world_dressing_data_flags',
  );
  const expectedIds = Object.keys(EXPECTED_ADDITIVE_DRESSING_CENSUSES).sort();
  if (stableStringify(value.groupIds) !== stableStringify(expectedIds)) {
    failures.push(`additiveDressing:groupIds:${stableStringify(value.groupIds || null)}`);
  }
  const groups = Array.isArray(value.groups) ? value.groups : [];
  exact(failures, 'additiveDressing.groupCount', groups.length, expectedIds.length);
  for (const id of expectedIds) {
    const row = groups.find((candidate) => candidate?.id === id);
    if (!row) {
      failures.push(`additiveDressing:${id}:missing`);
      continue;
    }
    exact(failures, `additiveDressing.${id}.dataFlag`, row.dataFlag, id);
    const expected = EXPECTED_ADDITIVE_DRESSING_CENSUSES[id];
    if (stableStringify(row.live) !== stableStringify(expected)) {
      failures.push(
        `additiveDressing.${id}.live:${stableStringify(row.live || null)}`
        + `!=${stableStringify(expected)}`,
      );
    }
  }
  const expectedTotals = sumEntityCensuses(Object.values(EXPECTED_ADDITIVE_DRESSING_CENSUSES));
  if (stableStringify(value.totals) !== stableStringify(expectedTotals)) {
    failures.push('additiveDressing.totals');
  }
  exact(failures, 'additiveDressing.ambiguousEntities', value.ambiguousEntities, 0);
}

/**
 * Gates for the PQ-020 continuation proofs. Each row fails CLOSED: a missing report is a failure,
 * not a silent skip. Routing is the deliberate exception — the generic router's verdict is RECORDED
 * rather than gated, because "does Helios↔Tethys traverse Ceres" is a fact to report honestly, not a
 * condition PQ-020 is entitled to force.
 */
function validateContinuationProofs(snapshot, failures) {
  // ── natural jobs: live, held-out seeds, zero injection ──
  const jobs = snapshot?.naturalJobs;
  if (jobs?.schema !== 'spaceface.pq020-ceres-natural-jobs.v1') {
    failures.push('naturalJobs:schema');
  } else {
    exact(failures, 'naturalJobs.seedCount', jobs.seedCount, PQ020_HELD_OUT_SEEDS.length);
    if (stableStringify(jobs.heldOutSeeds) !== stableStringify([...PQ020_HELD_OUT_SEEDS])) {
      failures.push(`naturalJobs.heldOutSeeds:${stableStringify(jobs.heldOutSeeds)}`);
    }
    exact(failures, 'naturalJobs.seedsWithIndustrialJob', jobs.seedsWithIndustrialJob, jobs.seedCount);
    for (const row of jobs.perSeed || []) {
      // Some natural job must exist on EVERY held-out seed — the producer, not a fixture, made it.
      const jobCount = Object.values(row.withMetadata?.jobKinds || {})
        .reduce((sum, count) => sum + count, 0);
      if (!(jobCount > 0)) failures.push(`naturalJobs:${row.seed}:no-natural-job`);
      // THE REAL A/B GATE: what the producer was actually handed on `sector:enter`. The weight
      // deltas are NOT gated — the harness re-derives both arms' weights from the same records, so
      // gating them would only assert that a pure function is pure. This gates an observation.
      exact(
        failures,
        `naturalJobs:${row.seed}:observedIndustriesMining`,
        row.withMetadata?.observedIndustriesMining,
        true,
      );
      exact(
        failures,
        `naturalJobs:${row.seed}:observedIndustriesRefinery`,
        row.withMetadata?.observedIndustriesRefinery,
        true,
      );
      exact(
        failures,
        `naturalJobs:${row.seed}:counterfactualIndustriesMining`,
        row.withoutMetadata?.observedIndustriesMining,
        false,
      );
      exact(
        failures,
        `naturalJobs:${row.seed}:counterfactualIndustriesRefinery`,
        row.withoutMetadata?.observedIndustriesRefinery,
        false,
      );
    }
    if ((jobs.aggregateJobKinds?.miner || 0) <= 0) failures.push('naturalJobs:no-natural-miner');
    if ((jobs.aggregateJobKinds?.hauler || 0) <= 0) failures.push('naturalJobs:no-natural-hauler');
    if (jobs.advancementClaim?.claimed !== false) failures.push('naturalJobs:advancement-overclaim');
  }

  // ── offscreen projection determinism, reported separately from live traffic ──
  const offscreen = snapshot?.offscreenProjection;
  if (offscreen?.schema !== 'spaceface.pq020-ceres-offscreen-projection.v1') {
    failures.push('offscreenProjection:schema');
  } else {
    if (offscreen.allStable !== true) failures.push('offscreenProjection:not-deterministic');
    if (offscreen.allChangedByIndustries !== true) failures.push('offscreenProjection:metadata-inert');
    for (const row of offscreen.perSeed || []) {
      if (row.digest !== row.repeatDigest) failures.push(`offscreenProjection:${row.seed}:unstable`);
    }
  }

  // ── one bounded mechanical condition through an existing owner ──
  const condition = snapshot?.mechanicalCondition;
  if (condition?.schema !== 'spaceface.pq020-ceres-mechanical-condition.v1') {
    failures.push('mechanicalCondition:schema');
  } else if (condition.bound !== true) {
    failures.push(`mechanicalCondition:unbound:${condition.blocker || 'unknown'}`);
  } else {
    if (condition.authoredNewCondition !== false) failures.push('mechanicalCondition:new-system');
    if (condition.movedExistingContent !== false) failures.push('mechanicalCondition:moved-content');
    if (condition.geometry?.centerInsideProductionPocket !== true) {
      failures.push('mechanicalCondition:not-in-pocket');
    }
    if (condition.geometry?.bounded !== true) failures.push('mechanicalCondition:unbounded');
    if (condition.changesObservablePlayerDecision !== true) {
      failures.push('mechanicalCondition:no-observable-change');
    }
    if (!(condition.counterplay?.length > 0)) failures.push('mechanicalCondition:no-counterplay');
    if (condition.accessibility?.nonColorSemantics !== true) {
      failures.push('mechanicalCondition:color-only-semantics');
    }
    if (condition.routeExposure?.density?.pocketIsDenser !== true) {
      failures.push('mechanicalCondition:pocket-not-denser');
    }
    const enters = (condition.observedEvents || []).filter(
      (row) => row.event === 'hazard:enter' && row.zoneType === condition.conditionType,
    ).length;
    const exits = (condition.observedEvents || []).filter(
      (row) => row.event === 'hazard:exit' && row.zoneType === condition.conditionType,
    ).length;
    if (enters !== 1 || exits !== 1) {
      failures.push(`mechanicalCondition:events:${enters}enter/${exits}exit`);
    }
  }

  // ── save / materialization / re-entry idempotence ──
  const idempotence = snapshot?.reentryIdempotence;
  if (idempotence?.schema !== 'spaceface.pq020-ceres-idempotence.v1') {
    failures.push('reentryIdempotence:schema');
  } else {
    if (idempotence.saveAvailable !== true) failures.push('reentryIdempotence:save-unavailable');
    if (idempotence.continueAccepted !== true) failures.push('reentryIdempotence:continue-rejected');
    if (idempotence.secondContinueAccepted !== true) {
      failures.push('reentryIdempotence:second-continue-rejected');
    }
    if (idempotence.staticContentMaterializesExactlyOnce !== true) {
      failures.push('reentryIdempotence:duplicate-static-content');
    }
    if (idempotence.topologyStableAcrossReentryAndContinue !== true) {
      failures.push('reentryIdempotence:topology-drift');
    }
    // The projection row must keep saying it is invariance-by-construction, not a survived-save claim.
    if (idempotence.offscreenProjectionPersistence?.claimed !== false) {
      failures.push('reentryIdempotence:projection-persistence-overclaim');
    }
    exact(failures, 'reentryIdempotence.beaconEntities', idempotence.afterContinue?.beaconEntities, 1);
  }

  // ── exact agreement across every coordinate consumer, both frames ──
  const agreement = snapshot?.exactAgreement;
  if (agreement?.schema !== 'spaceface.pq020-ceres-exact-agreement.v1') {
    failures.push('exactAgreement:schema');
  } else {
    if (agreement.allAgree !== true) failures.push('exactAgreement:disagreement');
    const expectedRows = ['beacon', 'pocket:civic', 'pocket:production', 'pocket:transit', 'cathedral'];
    const actualRows = (agreement.rows || []).map((row) => row.id).sort();
    if (stableStringify(actualRows) !== stableStringify([...expectedRows].sort())) {
      failures.push(`exactAgreement:rows:${stableStringify(actualRows)}`);
    }
    for (const row of agreement.rows || []) {
      if (row.missing?.length) failures.push(`exactAgreement:${row.id}:missing:${row.missing.join(',')}`);
      if (row.mismatches?.length) failures.push(`exactAgreement:${row.id}:${row.mismatches.join(',')}`);
    }
    validateCathedralAgreementRow(failures, agreement.rows);
  }

  // ── routing honesty: the itinerary is gated, the generic verdict is only RECORDED ──
  const routing = snapshot?.routing;
  if (routing?.schema !== 'spaceface.pq020-ceres-routing.v1') {
    failures.push('routing:schema');
  } else {
    if (!(routing.generic?.heliosToTethys?.length > 0)) failures.push('routing:no-generic-route');
    if (typeof routing.generic?.traversesCeres !== 'boolean') failures.push('routing:verdict-missing');
    if (routing.throughCeresItinerary?.allWaypointsMatchAuthored !== true) {
      failures.push('routing:itinerary-drift');
    }
    if (!(routing.throughCeresItinerary?.legs?.length === 3)) failures.push('routing:itinerary-legs');
    if (!(routing.throughCeresItinerary?.totalDistanceWu > 0)) failures.push('routing:itinerary-distance');
    exact(
      failures,
      'routing.itinerary.siteId',
      routing.throughCeresItinerary?.siteId,
      PQ020_CATHEDRAL_SITE_ID,
    );
  }

  // ── matched baseline: headless rows populated, every headed row null and marked ──
  const baseline = snapshot?.matchedBaseline;
  if (baseline?.schema !== 'spaceface.pq020-ceres-matched-baseline.v1') {
    failures.push('matchedBaseline:schema');
  } else {
    if (!baseline.digest) failures.push('matchedBaseline:digest-missing');
    if (!baseline.headless?.mapLayout?.digest) failures.push('matchedBaseline:map-layout-missing');
    if (!(baseline.headless?.structural?.entities > 0)) failures.push('matchedBaseline:structural-empty');
    if (!(baseline.headless?.naturalJobCensus?.perSeed?.length === PQ020_HELD_OUT_SEEDS.length)) {
      failures.push('matchedBaseline:census-missing');
    }
    const expectedGroups = Object.keys(PQ020_MATCHED_BASELINE_HEADED_GROUPS).sort();
    const actualGroups = Object.keys(baseline.requiresHeaded || {}).sort();
    if (stableStringify(actualGroups) !== stableStringify(expectedGroups)) {
      failures.push(`matchedBaseline:headed-groups:${stableStringify(actualGroups)}`);
    }
    for (const [groupId, fields] of Object.entries(PQ020_MATCHED_BASELINE_HEADED_GROUPS)) {
      const group = baseline.requiresHeaded?.[groupId];
      if (group?.requiresHeaded !== true) {
        failures.push(`matchedBaseline:${groupId}:marker`);
        continue;
      }
      for (const field of fields) {
        if (!Object.hasOwn(group.fields || {}, field)) {
          failures.push(`matchedBaseline:${groupId}.${field}:missing`);
        } else if (group.fields[field] !== null) {
          // A non-null headed row would be fabricated evidence: PQ-034 holds those leases.
          failures.push(`matchedBaseline:${groupId}.${field}:fabricated`);
        }
      }
    }
  }
}

function headedEvidenceStubs() {
  return {
    routePerformance: {
      requiresHeaded: true,
      fields: { p95Ms: null, p99Ms: null, hitchCount: null },
    },
    assetLifecycle: {
      requiresHeaded: true,
      fields: { renderAdmissionMs: null, gpuResidencyBytes: null },
    },
    visualStates: {
      requiresHeaded: true,
      fields: {
        close: null,
        default: null,
        far: null,
        motion: null,
        appliedLod: null,
      },
    },
    rendererStructure: {
      requiresHeaded: true,
      fields: { drawCalls: null, shaderPrograms: null },
    },
  };
}

function validateHeadedStubs(groups, failures) {
  if (!groups || typeof groups !== 'object') {
    failures.push('requiresHeaded:missing');
    return;
  }
  const expectedGroupIds = Object.keys(REQUIRED_HEADED_STUB_FIELDS).sort();
  const actualGroupIds = Object.keys(groups).sort();
  if (stableStringify(actualGroupIds) !== stableStringify(expectedGroupIds)) {
    failures.push(
      `requiresHeaded:groups:${stableStringify(actualGroupIds)}!=${stableStringify(expectedGroupIds)}`,
    );
  }
  for (const [groupId, requiredFields] of Object.entries(REQUIRED_HEADED_STUB_FIELDS)) {
    const group = groups[groupId];
    if (group?.requiresHeaded !== true || !group.fields || typeof group.fields !== 'object') {
      failures.push(`requiresHeaded:${groupId}:marker`);
      continue;
    }
    const expectedFieldIds = [...requiredFields].sort();
    const actualFieldIds = Object.keys(group.fields).sort();
    if (stableStringify(actualFieldIds) !== stableStringify(expectedFieldIds)) {
      failures.push(
        `requiresHeaded:${groupId}:fields:`
          + `${stableStringify(actualFieldIds)}!=${stableStringify(expectedFieldIds)}`,
      );
    }
    for (const fieldId of requiredFields) {
      if (!Object.hasOwn(group.fields, fieldId)) {
        failures.push(`requiresHeaded:${groupId}.${fieldId}:missing`);
      } else if (group.fields[fieldId] !== null) {
        failures.push(`requiresHeaded:${groupId}.${fieldId}:fabricated`);
      }
    }
  }
}

function evaluateConservativeLaneReservation(sector, center, radius) {
  const nodes = [
    ...(sector.stations || []).map((station) => ({
      id: `station:${station.id}`,
      kind: 'station',
      pos: station.pos,
    })),
    ...(sector.gates || []).map((gate) => ({
      id: `gate:${gate.to}`,
      kind: 'gate',
      pos: gate.pos,
    })),
  ];
  const rows = [];
  for (let left = 0; left < nodes.length; left += 1) {
    for (let right = left + 1; right < nodes.length; right += 1) {
      const a = nodes[left];
      const b = nodes[right];
      if (!(a.kind === 'station' && b.kind === 'station' || a.kind === 'gate' || b.kind === 'gate')) {
        continue;
      }
      const clearance = round(
        pointSegmentDistance(center, a.pos, b.pos) - radius - PQ018_LANE_HALF_WIDTH_WU,
      );
      rows.push({ id: `${a.id}>${b.id}`, clearance });
    }
  }
  rows.sort((left, right) => left.clearance - right.clearance || left.id.localeCompare(right.id));
  return {
    accepted: rows.length > 0 && rows.every((row) => row.clearance >= 0),
    minimumLaneClearance: rows[0]?.clearance ?? null,
    minimumLane: rows[0]?.id ?? null,
  };
}

function buildRoute(pockets) {
  const byId = new Map(pockets.map((candidate) => [candidate.id, candidate]));
  const legs = [];
  for (let index = 1; index < ROUTE_ORDER.length; index += 1) {
    const from = byId.get(ROUTE_ORDER[index - 1]);
    const to = byId.get(ROUTE_ORDER[index]);
    const start = from?.center ? roundPoint(from.center) : null;
    const end = to?.center ? roundPoint(to.center) : null;
    legs.push({
      id: `${ROUTE_ORDER[index - 1]}->${ROUTE_ORDER[index]}`,
      from: ROUTE_ORDER[index - 1],
      to: ROUTE_ORDER[index],
      start,
      end,
      distance: start && end ? round(Math.hypot(end.x - start.x, end.z - start.z)) : null,
    });
  }
  return {
    id: 'pq020-ceres-pocket-route-v1',
    siteId: PQ020_CATHEDRAL_SITE_ID,
    order: [...ROUTE_ORDER],
    legs,
    totalDistance: round(legs.reduce((sum, leg) => sum + (Number(leg.distance) || 0), 0)),
  };
}

function buildOverlapRows(pockets) {
  const rows = [];
  for (let left = 0; left < pockets.length; left += 1) {
    for (let right = left + 1; right < pockets.length; right += 1) {
      const a = pockets[left];
      const b = pockets[right];
      rows.push({
        pair: `${a.id}:${b.id}`,
        centerDistance: round(Math.hypot(
          b.center.x - a.center.x,
          b.center.z - a.center.z,
        )),
        clearance: round(
          Math.hypot(b.center.x - a.center.x, b.center.z - a.center.z)
            - a.radius
            - b.radius,
        ),
      });
    }
  }
  return rows.sort((left, right) => left.pair.localeCompare(right.pair));
}

function pocketRow(id, sourceId, center, radius) {
  return {
    id,
    sourceId,
    center: roundPoint(center),
    radius: Number(radius),
  };
}

function entitySectorId(entity) {
  return entity?.homeSectorId
    || entity?.data?.homeSectorId
    || entity?.data?.sectorId
    || null;
}

function worldRecordId(entity) {
  return String(entity?.data?.worldRecordId || '');
}

function pointInsideDisc(point, center, radius) {
  if (!finitePoint(point) || !finitePoint(center) || !(Number(radius) >= 0)) return false;
  return Math.hypot(point.x - center.x, point.z - center.z) <= Number(radius);
}

function pointSegmentDistance(point, start, end) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const lengthSquared = dx * dx + dz * dz;
  const t = lengthSquared > 0
    ? Math.max(0, Math.min(1, (
      (point.x - start.x) * dx + (point.z - start.z) * dz
    ) / lengthSquared))
    : 0;
  return Math.hypot(
    point.x - (start.x + dx * t),
    point.z - (start.z + dz * t),
  );
}

function exact(failures, label, actual, expected) {
  if (actual !== expected) failures.push(`${label}:${String(actual)}!=${String(expected)}`);
}

function exactPoint(failures, label, actual, expected) {
  if (!samePoint(actual, expected)) {
    failures.push(`${label}:${stableStringify(actual || null)}!=${stableStringify(expected)}`);
  }
}

function validateCathedralAgreementRow(failures, rows) {
  const row = Array.isArray(rows)
    ? rows.find((candidate) => candidate?.id === 'cathedral')
    : null;
  if (!row) return;
  const cathedralManifest = worldSiteManifestById(PQ020_CATHEDRAL_SITE_ID);
  const label = 'exactAgreement:cathedral';
  const canonicalGlobal = roundPoint(cathedralManifest?.placement?.pos);
  const canonicalLocal = canonicalGlobal
    ? roundPoint(globalToSectorLocalForSector(canonicalGlobal, PQ020_CERES_SECTOR_ID))
    : null;
  exact(failures, `${label}:sourceId`, row.sourceId, PQ020_CATHEDRAL_SITE_ID);
  exactPoint(failures, `${label}:authoredLocal`, row.authoredLocal, canonicalLocal);
  exactPoint(failures, `${label}:expectedGlobal`, row.expectedGlobal, canonicalGlobal);
  for (const field of ['atlasGlobal', 'mapPointGlobal', 'physicalGlobal', 'manifestGlobal']) {
    exactPoint(failures, `${label}:${field}`, row[field], canonicalGlobal);
  }
  exactPoint(failures, `${label}:mapDrawLocal`, row.mapDrawLocal, canonicalLocal);
  exact(failures, `${label}:agrees`, row.agrees, true);

  const annotation = cathedralManifest?.mapAnnotation || {};
  const courseTarget = roundPoint(annotation.coursePos);
  exactPoint(failures, `${label}:courseTarget`, row.courseGlobal, courseTarget);
  exactPoint(failures, `${label}:expectedCourseTarget`, row.expectedCourseGlobal, courseTarget);
  exact(failures, `${label}:courseLabel`, row.courseLabel, annotation.courseLabel);
  exact(failures, `${label}:expectedCourseLabel`, row.expectedCourseLabel, annotation.courseLabel);
  exact(failures, `${label}:courseRadius`, row.courseArrivalRadius, annotation.courseArrivalRadius);
  exact(
    failures,
    `${label}:expectedCourseRadius`,
    row.expectedCourseArrivalRadius,
    annotation.courseArrivalRadius,
  );
  const courseIntent = {
    type: 'poi',
    reason: annotation.courseLabel,
    waypointKind: 'local',
    autopilot: true,
  };
  if (stableStringify(row.courseIntent) !== stableStringify(courseIntent)) {
    failures.push(`${label}:courseIntent`);
  }
  if (stableStringify(row.expectedCourseIntent) !== stableStringify(courseIntent)) {
    failures.push(`${label}:expectedCourseIntent`);
  }
}

function samePoint(left, right) {
  return finitePoint(left) && finitePoint(right) && left.x === right.x && left.z === right.z;
}

function finitePoint(value) {
  return !!value && Number.isFinite(value.x) && Number.isFinite(value.z);
}

function roundPoint(value) {
  return finitePoint(value) ? { x: round(value.x), z: round(value.z) } : null;
}

function round(value) {
  return Math.round(Number(value) * 1000) / 1000;
}

function digest(value) {
  return createHash('sha256').update(stableStringify(value)).digest('hex');
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}
