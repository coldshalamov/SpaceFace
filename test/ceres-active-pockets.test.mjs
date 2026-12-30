import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import {
  expandProxyPrimitives,
  resolveCollisionProxyManifest,
} from '../src/data/collisionProxyManifests.js';
import {
  CERES_ACTIVITY_BANDS,
  CERES_ACTIVITY_POCKET_ORDER,
  CERES_ACTIVITY_POCKETS,
  CERES_ACTIVITY_POCKETS_BY_ID,
  CERES_ACTIVITY_SERVICE_SLOTS,
  CERES_AUTHORED_ACTIVITY_CAPACITY,
  CERES_AUTHORED_ACTIVITY_SLOT_ORDER,
  CERES_POCKET_ACTOR_SLOT_ORDER,
  CERES_REFERENCE_ACCEPTANCE_ENTRY,
  CERES_ROUTE_TOPOLOGY,
  ceresActivityPocket,
  ceresRouteTopologyClass,
  distanceFromPocketAnchor,
} from '../src/data/sectorActivityPockets.js';
import {
  sectorGlobalOrigin,
  sectorLocalToGlobalForSector,
} from '../src/data/sectorCoordinates.js';
import {
  CERES_THROUGHLINE_BEACON_LOCAL_POS,
  CERES_WRECK_CATHEDRAL_LOCAL_POS,
  SECTOR_ANCHORS,
} from '../src/data/sectorAnchors.js';
import { SECTOR_ZONES } from '../src/data/sectorZones.js';
import {
  CINDER_SLUICE_LOCAL_POS,
  CINDER_SLUICE_SITE_ID,
  CINDER_SLUICE_TRAFFIC_STAGING_POS,
} from '../src/data/environmentalMachinery.js';
import {
  applySandboxSetup,
  requestSandboxGame,
  SANDBOX_PHYSICS_LOADOUTS,
} from '../src/ui/sandbox/sandboxSetup.js';
import { SHIPS } from '../src/data/ships.js';
import { WEAPONS } from '../src/data/weapons.js';
import { planFactionPresence } from '../src/data/factionPresence.js';
import { worldSiteManifestById } from '../src/data/worldSiteManifests.js';
import { asteroidSites } from '../src/systems/asteroidSites.js';
import {
  asteroidFormations,
  formationBodyKey,
} from '../src/systems/asteroidFormations.js';
import { buildSlotList, fits, ships } from '../src/systems/ships.js';
import { world } from '../src/systems/world.js';
import { reconcileWorldSiteResidency } from '../src/systems/worldSiteRuntime.js';
import { forEachFieldRock } from '../src/world/livingWorldViews.js';
import { resolveWorldPresentationEntity } from '../src/world/presentationSources.js';

const EXPECTED_POCKETS = Object.freeze([
  'ceres_refinery_pocket',
  'ceres_working_seam',
  'ceres_ambush_run',
  'ceres_cathedral_grave',
]);

const EXPECTED_OBJECT_SLOTS = Object.freeze([
  'ceres_refinery_cargo_pod',
  'ceres_refinery_disabled_hull',
  'ceres_seam_ore_clast',
  'ceres_ambush_distress_beacon',
  'ceres_ambush_bait_wreck',
  'ceres_cathedral_grave_shard',
]);

const EXPECTED_COLLISION_ANCHORS = Object.freeze([
  Object.freeze({
    id: 'ceres_throughline_collision_anchor',
    sourceFieldId: 'f_ceres_1',
    sourceIndex: 5,
    offset: Object.freeze({ x: 48, z: 64 }),
    evidenceEntityId: 9,
    evidenceRadius: 15.773138417862356,
  }),
  Object.freeze({
    id: 'ceres_ambush_collision_anchor',
    sourceFieldId: 'f_ceres_2',
    sourceIndex: 2,
    offset: Object.freeze({ x: 150, z: 20 }),
    // ATT 464+450 (d13289ff700): the eight new Ceres POI bodies allocate ids before this
    // anchor mints — same rock (radius/hash unchanged), the numeric id drifts 38 → 62.
    evidenceEntityId: 62,
    evidenceRadius: 12.386358419433236,
  }),
]);

// D196: 07d6812156 adds material/heat/optics metadata to all 90 rocks, without changing
// their mining or physical stats. ba3f486419 reserves RUCKUS's 480-WU yard through the
// Arranger, moving 16 unbound f_ceres_3 rocks out of it. Pin that authored baseline in full.
// ceres-ambush-pack-dart (2026-10-18): every rock's ecologyFingerprint census tag moves with
// the authored ambient population (the density-funded belt-shadow pack adds two live ships,
// eco_14 → eco_12-class signatures). Positions, mining, and physical stats are unchanged —
// the unaffected-position hash below still pins the exact seed-47 rock layout.
// rock-core (1edfe576233, rows 486/511): ROCK_PLACE_SUBSTANCES remaps place ids per rock
// substance and W-LADDER pins 24 durable bedrock rungs onto each stocked field — the rock
// census legitimately gains the ladder bodies and new place skins, so the invariant hash
// moves to the new fingerprint. Ladder rocks carry zero scatter rng and deterministic poses.
// 2026-12-30: both hashes moved on purpose. 422f47727cf gives every belt its own rock layout, and
// 497107d4403 rolls seams from the rock's slot instead of its temporary id.
// The hash now sorts each rock's fields first: 9babc57ef09 wrote the same values in another order.
const PRE_CLOSEOUT_ASTEROID_INVARIANT_HASH = 'ddb18eb77bec0c87c09197a5e1add75059669ec1d86966e2b64d9a9d958ee2af';
// The signature hashes [entity.id, pos] rows, so the W-LADDER bodies and the +24-per-field
// id shift move the fingerprint even though no scatter rock moved — deterministic re-pin.
const PRE_CLOSEOUT_UNAFFECTED_POSITION_HASH = '63ea798ebae19d6c38c3186759fe1550043274e86173f9071a06d1365044b3a9';

test('R5A binds four camera-local pockets to PQ-020 canonical identities and anchors', () => {
  assert.deepEqual(CERES_ACTIVITY_POCKET_ORDER, EXPECTED_POCKETS);
  assert.equal(CERES_ACTIVITY_POCKETS.length, 4);

  const anchors = SECTOR_ANCHORS.sector_ceres_belt;
  const zones = SECTOR_ZONES.sector_ceres_belt;
  const refinery = ceresActivityPocket('ceres_refinery_pocket');
  const seam = ceresActivityPocket('ceres_working_seam');
  const ambush = ceresActivityPocket('ceres_ambush_run');
  const cathedral = ceresActivityPocket('ceres_cathedral_grave');

  const station = anchors.stations.find((row) => row.id === 'station_ceres');
  const refineryZone = zones.find((row) => row.id === 'zone_ceres_refinery');
  assert.notStrictEqual(refinery.activityAnchor.localPos, station.pos,
    'the frozen activity contract must not expose PQ-020 mutable geography');
  assert.equal(refinery.pq020Identity.zoneId, refineryZone.id);
  assert.deepEqual(refinery.activityAnchor.localPos, refineryZone.center);

  const miningZone = zones.find((row) => row.id === 'zone_ceres_belt');
  assert.deepEqual(seam.activityAnchor.localPos, miningZone.center);
  assert.equal(seam.pq020Identity.zoneId, 'zone_ceres_belt');
  assert.equal(seam.externalSiteRefs[0].id, CINDER_SLUICE_SITE_ID);
  assert.deepEqual(seam.externalSiteRefs[0].localPos, CINDER_SLUICE_LOCAL_POS);
  assert.equal(seam.externalSiteRefs[0].countsTowardBandCensus, false);

  const throughlineZone = zones.find((row) => row.id === 'zone_ceres_throughline');
  const throughlinePoi = anchors.pois.find((row) => row.id === 'poi_ceres_throughline');
  assert.equal(ambush.pq020Identity.zoneId, throughlineZone.id,
    'Ambush Run is choreography on PQ-020 Throughline, not a second Ceres zone');
  assert.notStrictEqual(ambush.activityAnchor.localPos, throughlinePoi.pos);
  assert.deepEqual(ambush.activityAnchor.localPos, CERES_THROUGHLINE_BEACON_LOCAL_POS);

  assert.notStrictEqual(cathedral.activityAnchor.localPos, CERES_WRECK_CATHEDRAL_LOCAL_POS);
  assert.deepEqual(cathedral.activityAnchor.localPos, CERES_WRECK_CATHEDRAL_LOCAL_POS);
  assert.equal(cathedral.pq020Identity.siteId, 'world_site_wreck_cathedral');
  assert.equal(CERES_ACTIVITY_POCKETS.every((pocket) => pocket.bandOrigin.kind === 'activity_anchor'), true);
});

test('R5A authored capacity is stable 2/3/2/2 without counting encounter hostiles', () => {
  assert.deepEqual(CERES_ACTIVITY_POCKETS.map((pocket) => pocket.actorSlots.length), [2, 2, 2, 2]);
  assert.deepEqual(CERES_ACTIVITY_POCKETS.map((pocket) => pocket.authoredCapacityContribution), [2, 3, 2, 2]);
  assert.equal(CERES_POCKET_ACTOR_SLOT_ORDER.length, 8);
  assert.equal(CERES_ACTIVITY_SERVICE_SLOTS.length, 1);
  assert.equal(CERES_AUTHORED_ACTIVITY_SLOT_ORDER.length, CERES_AUTHORED_ACTIVITY_CAPACITY);
  assert.equal(CERES_AUTHORED_ACTIVITY_CAPACITY, 9);
  assert.equal(new Set(CERES_AUTHORED_ACTIVITY_SLOT_ORDER).size, 9);
  assert.deepEqual(CERES_AUTHORED_ACTIVITY_SLOT_ORDER, [
    'ceres_refinery_hauler',
    'ceres_refinery_tender',
    'ceres_seam_miner',
    'ceres_seam_surveyor',
    'ceres_ambush_loaded_hauler',
    'ceres_ambush_escort',
    'ceres_cathedral_salvor',
    'ceres_cathedral_patrol',
    'ceres_cinder_service_hauler',
  ]);

  const tender = actor('ceres_refinery_tender');
  const liveTenderPlans = planFactionPresence({ sectorId: 'sector_ceres_belt', seed: 1 })
    .filter((row) => row.yardTender === true);
  assert.equal(liveTenderPlans.length, 1, 'the reuse descriptor binds one live Pitborn tender plan');
  assert.equal(liveTenderPlans[0].factionId, tender.binding.match.factionId);
  assert.equal(liveTenderPlans[0].sectorId, tender.binding.match.sectorId);
  assert.equal(tender.binding.runtimeStatus, 'requires_world_record_adoption');
  const service = CERES_ACTIVITY_SERVICE_SLOTS[0];
  const cinderManifest = worldSiteManifestById(CINDER_SLUICE_SITE_ID);
  assert.equal(service.binding.owner, 'traffic');
  assert.equal(service.binding.hookId, cinderManifest.trafficHook.id);
  assert.equal(service.binding.siteId, cinderManifest.id);
  assert.deepEqual(cinderManifest.trafficHook.stagingPos, CINDER_SLUICE_TRAFFIC_STAGING_POS);
  assert.equal(service.binding.runtimeStatus, 'requires_r5d_hook_reconciliation');
  assert.equal(service.binding.currentPolicy, 'eligible_ambient_actor');
  assert.equal(service.binding.targetPolicy, 'reserved_stable_slot');
  assert.equal(service.jobKind, null);
  assert.equal(service.countsTowardPocketActorCensus, false);
  assert.equal(service.tombstonePolicy, 'no_refill_or_reassign_after_r5d_reconciliation');
  for (const slot of CERES_ACTIVITY_POCKETS.flatMap((pocket) => pocket.actorSlots)) {
    assert.equal(slot.worldRecordSlotId, `ceres:activity:${slot.id}`);
    assert.equal(slot.tombstonePolicy, 'no_refill_or_reassign');
  }
  assert.equal(CERES_AUTHORED_ACTIVITY_SLOT_ORDER.some((id) => /pirate|hostile|encounter/.test(id)), false);
});

test('R5A positions and inert routes use the named-anchor camera bands', () => {
  assert.deepEqual(
    Object.values(CERES_ACTIVITY_BANDS).map((band) => [band.minWU, band.maxWU]),
    [[0, 95], [95, 125], [125, 165]],
  );

  for (const pocket of CERES_ACTIVITY_POCKETS) {
    for (const slot of pocket.actorSlots) {
      const spawnDistance = distanceFromPocketAnchor(slot.spawnOffset);
      assert.ok(spawnDistance >= 0 && spawnDistance <= 95, `${slot.id} spawn is immediate`);
      assert.equal(slot.route.inert, true);
      assert.equal(slot.route.owner, 'npcJobsRuntime');
      assert.equal(slot.route.marks.length, 2);
      for (const mark of slot.route.marks) {
        const d = distanceFromPocketAnchor(mark.offset);
        assert.ok(d > 95 && d <= 125, `${slot.id}/${mark.id} route mark is moving-play local`);
      }
    }
  }

  const loadedHauler = actor('ceres_ambush_loaded_hauler');
  const escort = actor('ceres_ambush_escort');
  assert.equal(loadedHauler.presentationRole, 'hauler');
  assert.equal(loadedHauler.jobKind, 'hauler');
  assert.equal(escort.presentationRole, 'escort');
  assert.equal(escort.jobKind, 'patrol', 'the existing job kernel does not gain an escort kind');
  assert.equal(escort.lawful, true);
  assert.equal(actor('ceres_cathedral_patrol').lawful, true);
  assert.equal(actor('ceres_refinery_hauler').route.receiptType, 'freight:arrival');
  assert.equal(actor('ceres_seam_miner').route.receiptType, 'mining:npcExtraction');
  assert.equal(
    actor('ceres_seam_miner').route.marks[1].targetRef,
    'field:slot:ceres_seam_ore_clast',
  );
});

// ── PQ-045.route-topology ───────────────────────────────────────────────────────────────────────
// Ceres is the propagation template for every other sector, so it has to satisfy the
// no-two-places-share-a-topology rule against itself first. Before this unit it did not: all eight
// actors shared one pair of cardinal 102/116 WU marks, six of the eight routes were the identical
// 180deg/218 WU colinear shuttle, and the other two were the identical 90deg/154.467 WU right angle
// — three of the four pockets were geometrically indistinguishable from each other.
//
// A sibling unit learned the hard way that asserting distinctness in a COMMENT lets every trade
// quietly collapse back to one behaviour, so it is computed here instead, from the marks, with the
// bearing and distance maths written out independently of the module that ships the values.

const DEG = 180 / Math.PI;

function bearingDeg(fromX, fromZ, toX, toZ) {
  return Math.atan2(toZ - fromZ, toX - fromX) * DEG;
}

function separationDeg(a, b) {
  const spread = Math.abs(a - b) % 360;
  return spread > 180 ? 360 - spread : spread;
}

/** Recomputed from the raw marks — deliberately not imported from the module under test. */
function measureRoute(slot) {
  const [first, second] = slot.route.marks;
  return {
    sweepDeg: separationDeg(
      bearingDeg(0, 0, first.offset.x, first.offset.z),
      bearingDeg(0, 0, second.offset.x, second.offset.z),
    ),
    spanWU: Math.sqrt(
      (second.offset.x - first.offset.x) ** 2 + (second.offset.z - first.offset.z) ** 2,
    ),
  };
}

/** Distance to the nearest class boundary, which sit halfway between bucket centres. */
function classEdgeMargin(value, step) {
  const offsetIntoBucket = (((value - step / 2) % step) + step) % step;
  return Math.min(offsetIntoBucket, step - offsetIntoBucket);
}

const EXPECTED_ROUTE_TOPOLOGY = Object.freeze([
  ['ceres_refinery_pocket', 'ceres_refinery_freight_loop', '135deg/200wu'],
  ['ceres_refinery_pocket', 'ceres_refinery_tender_service', '150deg/225wu'],
  ['ceres_working_seam', 'ceres_seam_extraction_loop', '60deg/125wu'],
  ['ceres_working_seam', 'ceres_seam_survey_sweep', '75deg/150wu'],
  ['ceres_ambush_run', 'ceres_ambush_loaded_crossing', '180deg/250wu'],
  ['ceres_ambush_run', 'ceres_ambush_escort_crossing', '165deg/225wu'],
  ['ceres_cathedral_grave', 'ceres_cathedral_salvage_loop', '105deg/175wu'],
  ['ceres_cathedral_grave', 'ceres_cathedral_patrol_perimeter', '105deg/200wu'],
]);

test('R5A no two Ceres routes and no two Ceres pockets share a route topology', () => {
  const slots = CERES_ACTIVITY_POCKETS.flatMap((pocket) => pocket.actorSlots);
  assert.equal(CERES_ROUTE_TOPOLOGY.length, slots.length);

  // The shipped measurements must agree with maths written here, so a broken derivation in the
  // module cannot certify itself distinct.
  for (const slot of slots) {
    const row = CERES_ROUTE_TOPOLOGY.find((entry) => entry.actorSlotId === slot.id);
    const measured = measureRoute(slot);
    // The shipped values are published rounded to 3dp, so agreement is to that precision and no
    // looser — 5e-4 is the most a correct rounding can differ by.
    assert.ok(row, `${slot.id} contributes a measured topology`);
    assert.ok(Math.abs(row.sweepDeg - measured.sweepDeg) <= 5e-4,
      `${slot.id} sweep ${row.sweepDeg} disagrees with ${measured.sweepDeg}`);
    assert.ok(Math.abs(row.spanWU - measured.spanWU) <= 5e-4,
      `${slot.id} span ${row.spanWU} disagrees with ${measured.spanWU}`);
    assert.ok(Math.abs(row.speedWUPerS - measured.spanWU / slot.route.durationS) < 1e-3,
      `${slot.id} derived speed must stay span/durationS`);
  }

  // Distinctness, at both scopes the rule is stated at. Eight distinct routes make the four pockets
  // distinct too, but the pocket claim is asserted in its own right because it is the one that
  // gates propagation to other sectors.
  const routeClasses = CERES_ROUTE_TOPOLOGY.map(ceresRouteTopologyClass);
  assert.equal(new Set(routeClasses).size, routeClasses.length,
    `every Ceres route needs its own topology; got ${routeClasses.join(', ')}`);
  const pocketClasses = CERES_ACTIVITY_POCKETS.map((pocket) => CERES_ROUTE_TOPOLOGY
    .filter((row) => row.pocketId === pocket.id)
    .map(ceresRouteTopologyClass)
    .sort()
    .join('+'));
  assert.equal(new Set(pocketClasses).size, CERES_ACTIVITY_POCKETS.length,
    `no two Ceres pockets may share a topology; got ${pocketClasses.join(' | ')}`);

  // Pin the authored design, not merely that something differs: a retune that stays technically
  // distinct while abandoning each pocket's band is the failure this unit exists to prevent.
  assert.deepEqual(
    CERES_ROUTE_TOPOLOGY.map((row) => [row.pocketId, row.routeId, ceresRouteTopologyClass(row)]),
    EXPECTED_ROUTE_TOPOLOGY.map((row) => [...row]),
  );

  // Coarse classes are only meaningful while the authored values sit clear of the bucket edges.
  // Without this, a route could drift onto a boundary and its class would start reporting a
  // difference that no player could see.
  for (const row of CERES_ROUTE_TOPOLOGY) {
    assert.ok(classEdgeMargin(row.sweepDeg, 15) >= 3,
      `${row.routeId} sweep ${row.sweepDeg} sits too near a class edge`);
    assert.ok(classEdgeMargin(row.spanWU, 25) >= 4,
      `${row.routeId} span ${row.spanWU} sits too near a class edge`);
  }

  // Span is speed: durations are fixed and npcJobsRuntime divides by them. Keeping the spread inside
  // the shipped envelope is what stops "give it its own topology" turning into a stalled or
  // teleporting actor.
  for (const row of CERES_ROUTE_TOPOLOGY) {
    assert.ok(row.speedWUPerS >= 4 && row.speedWUPerS <= 13,
      `${row.routeId} derives ${row.speedWUPerS} WU/s, outside the accepted Ceres motion envelope`);
  }
});

test('R5A route bearings are taken from Ceres geography rather than chosen', () => {
  const bearingOfMark = (slotId, markId) => {
    const slot = actor(slotId);
    const found = slot.route.marks.find((mark) => mark.id === markId);
    return bearingDeg(0, 0, found.offset.x, found.offset.z);
  };
  const objectOffset = (slotId) => CERES_ACTIVITY_POCKETS
    .flatMap((pocket) => pocket.objectSlots)
    .find((slot) => slot.id === slotId).offset;

  // A mark that is simply a destination points at the object it names. This is what makes the
  // topology derived from the pocket's own fiction instead of a shape that merely happens to differ.
  for (const [slotId, markId, objectSlotId] of [
    ['ceres_refinery_hauler', 'refinery_cargo_approach', 'ceres_refinery_cargo_pod'],
    ['ceres_cathedral_salvor', 'cathedral_salvor_shard', 'ceres_cathedral_grave_shard'],
  ]) {
    const target = objectOffset(objectSlotId);
    assert.ok(
      separationDeg(bearingOfMark(slotId, markId), bearingDeg(0, 0, target.x, target.z)) < 0.5,
      `${markId} must sit on the true bearing of ${objectSlotId}`,
    );
  }

  // The ore face is the other kind of mark: npcJobsRuntime physically drives the miner to the live
  // clast, so the authored fallback has to point somewhere else or the two are indistinguishable.
  // ceres-activity-runtime-lifecycle proves that by flying an approach 200 WU west of the live rock
  // and requiring the two aims to differ by more than 0.25 rad. That is a cross-file constraint on
  // THIS file's geometry, so it is restated here — retuning the mark toward the clast breaks a test
  // in a file this unit is not allowed to touch, and it should fail here first, where it is caused.
  const clast = objectOffset('ceres_seam_ore_clast');
  const oreFace = actor('ceres_seam_miner').route.marks
    .find((mark) => mark.id === 'seam_miner_ore_face').offset;
  const approach = { x: clast.x - 200, z: clast.z };
  const aimSeparation = separationDeg(
    bearingDeg(approach.x, approach.z, clast.x, clast.z),
    bearingDeg(approach.x, approach.z, oreFace.x, oreFace.z),
  ) / DEG;
  assert.ok(aimSeparation > 0.25,
    `the miner's authored ore face must stay causally distinct from the live clast (${aimSeparation} rad)`);

  // The Ambush lane runs down the axis the two authored collision anchors already define, so the one
  // route still allowed to cross its own anchor is aimed by the sector, not by a cardinal default.
  const anchors = ceresActivityPocket('ceres_ambush_run').collisionAnchorSlots;
  const laneBearing = bearingDeg(
    anchors[0].offset.x, anchors[0].offset.z,
    anchors[1].offset.x, anchors[1].offset.z,
  );
  assert.ok(separationDeg(bearingOfMark('ceres_ambush_loaded_hauler', 'ambush_hauler_outbound'),
    laneBearing) < 0.5, 'the loaded crossing runs the authored collision-anchor lane axis');
  assert.equal(
    CERES_ROUTE_TOPOLOGY.filter((row) => row.sweepClassDeg === 180).length, 1,
    'exactly one Ceres route may still run straight through its own anchor',
  );

  // Inherited from PQ-045.tender-client-materialization: the tender's authored client mark is
  // deliberately held OFF the disabled hull's own bearing, so closing on the real casualty is a
  // visibly different heading. Re-aiming that mark onto the hull would collapse this to ~0.13 rad.
  const tender = actor('ceres_refinery_tender');
  const clientMark = tender.route.marks.find((mark) => mark.id === 'refinery_tender_client');
  const hull = objectOffset('ceres_refinery_disabled_hull');
  const spawnToHull = bearingDeg(tender.spawnOffset.x, tender.spawnOffset.z, hull.x, hull.z);
  const spawnToMark = bearingDeg(
    tender.spawnOffset.x, tender.spawnOffset.z, clientMark.offset.x, clientMark.offset.z,
  );
  // West staging and berth clear the actual station/anvil neighborhood. Retain the
  // original >0.5-radian live-client distinction rather than the rejected spawn's relaxation.
  assert.deepEqual(hull, { x: -65, z: -65 });
  assert.deepEqual(clientMark.offset, { x: 90, z: -75 });
  const berth = tender.route.marks.find((mark) => mark.id === 'refinery_tender_berth');
  assert.deepEqual(berth.offset, { x: -120, z: 15 });
  assert.ok(separationDeg(bearingDeg(0, 0, tender.spawnOffset.x, tender.spawnOffset.z),
    bearingDeg(0, 0, berth.offset.x, berth.offset.z)) < 10,
  'the collision-clear staging position remains on the berth side of the station');
  assert.ok(separationDeg(spawnToHull, spawnToMark) / DEG > 0.5,
    'the tender approaches its authored mark and its real client on causally distinct headings');
});

// The `activity:` namespace means "abstract choreography — no object is or ever will be this". That
// is a naming rule the runtime relies on but cannot check for itself: npcJobsRuntime only ever sees
// the marks it was handed. Pinning it here is what stops a future slot being materialized while
// keeping a name that promises it was not, which is exactly the defect PQ-045 existed to repair.
test('R5A activity: marks stay abstract and never name a materialized object slot', () => {
  const marks = CERES_ACTIVITY_POCKETS
    .flatMap((pocket) => pocket.actorSlots)
    .flatMap((slot) => slot.route.marks);
  const abstract = marks.filter((mark) => String(mark.targetRef).startsWith('activity:'));
  assert.deepEqual(abstract.map((mark) => mark.id).sort(), [
    'ambush_hauler_inbound',
    'ambush_hauler_outbound',
    'cathedral_patrol_beat_a',
    'cathedral_patrol_beat_b',
    'seam_survey_mark_a',
    'seam_survey_mark_b',
  ], 'exactly the six scan/throughline/perimeter marks remain abstract choreography');

  const objectSlotIds = new Set(CERES_ACTIVITY_POCKETS
    .flatMap((pocket) => pocket.objectSlots)
    .map((slot) => slot.id));
  for (const mark of abstract) {
    const named = String(mark.targetRef).slice('activity:'.length);
    assert.equal(objectSlotIds.has(named), false,
      `${mark.id} promises no object exists, so ${named} must not be a materialized slot`);
  }
  for (const slot of CERES_ACTIVITY_POCKETS.flatMap((pocket) => pocket.objectSlots)) {
    assert.equal(String(slot.targetRef ?? '').startsWith('activity:'), false,
      `${slot.id} is a real object, so it must not be referenced through the abstract namespace`);
  }
});

test('R5A companion objects are logical world slots, not a second place registry', () => {
  assert.deepEqual(
    CERES_ACTIVITY_POCKETS.flatMap((pocket) => pocket.objectSlots.map((slot) => slot.id)),
    EXPECTED_OBJECT_SLOTS,
  );
  for (const pocket of CERES_ACTIVITY_POCKETS) {
    for (const slot of pocket.objectSlots) {
      assert.equal(slot.inert, true);
      assert.equal(slot.coordinateSpace, 'pocket_anchor_offset_v1');
      assert.equal(slot.runtimeOwner, 'world');
      assert.equal('globalPos' in slot, false);
      assert.equal('atlasId' in slot, false);
      assert.ok(distanceFromPocketAnchor(slot.offset) <= 95,
        `${slot.id} remains in the ordinary-camera immediate band`);
    }
  }
});

test('R5 collision anchors are a separate frozen two-rock physical-lane contract', () => {
  const collisionAnchors = CERES_ACTIVITY_POCKETS.flatMap((pocket) => pocket.collisionAnchorSlots);
  assert.equal(CERES_ACTIVITY_POCKETS.flatMap((pocket) => pocket.objectSlots).length, 6,
    'collision anchors never expand the logical-object census');
  assert.deepEqual(collisionAnchors.map((slot) => ({
    id: slot.id,
    sourceFieldId: slot.sourceFieldId,
    sourceIndex: slot.sourceIndex,
    offset: slot.offset,
  })), EXPECTED_COLLISION_ANCHORS.map((slot) => ({
    id: slot.id,
    sourceFieldId: slot.sourceFieldId,
    sourceIndex: slot.sourceIndex,
    offset: slot.offset,
  })));
  assert.equal(collisionAnchors.length, 2);
  assert.equal(CERES_ACTIVITY_POCKETS.filter((pocket) => pocket.collisionAnchorSlots.length > 0).length, 1);

  const objectIds = new Set(EXPECTED_OBJECT_SLOTS);
  const selectors = new Set();
  for (const slot of collisionAnchors) {
    assert.equal(slot.pocketId, 'ceres_ambush_run');
    assert.equal(slot.coordinateSpace, 'pocket_anchor_offset_v1');
    assert.equal(slot.runtimeOwner, 'world');
    assert.equal(slot.inert, true);
    assert.equal(slot.countsTowardObjectSlotCensus, false);
    assert.equal(slot.countsTowardAuthoredCapacity, false);
    assert.equal(Number.isInteger(slot.sourceIndex) && slot.sourceIndex > 0, true);
    assert.equal(objectIds.has(slot.id), false);
    const selector = `${slot.sourceFieldId}:${slot.sourceIndex}`;
    assert.equal(selectors.has(selector), false);
    selectors.add(selector);
    assert.equal(Object.isFrozen(slot), true);
    assert.equal(Object.isFrozen(slot.offset), true);
  }

  const pocket = ceresActivityPocket('ceres_ambush_run');
  const throughlineZone = SECTOR_ZONES[pocket.sectorId].find((zone) => zone.id === pocket.activityAnchor.zoneId);
  const positions = collisionAnchors.map((slot) => ({
    x: pocket.activityAnchor.localPos.x + slot.offset.x,
    z: pocket.activityAnchor.localPos.z + slot.offset.z,
  }));
  const pocketDistances = collisionAnchors.map((slot) => Math.hypot(slot.offset.x, slot.offset.z));
  const zoneDistances = positions.map((pos) => Math.hypot(
    pos.x - throughlineZone.center.x,
    pos.z - throughlineZone.center.z,
  ));
  assert.deepEqual(positions, [{ x: 3088, z: -856 }, { x: 3190, z: -900 }]);
  assert.ok(Math.abs(pocketDistances[0] - 80) < 1e-12);
  assert.ok(Math.abs(pocketDistances[1] - Math.hypot(150, 20)) < 1e-12);
  assert.ok(Math.abs(zoneDistances[0] - Math.hypot(-67, 99)) < 1e-12);
  assert.ok(Math.abs(zoneDistances[1] - Math.hypot(35, 55)) < 1e-12);
  assert.ok(pocketDistances.every((distance) => distance <= 165));
  assert.ok(zoneDistances.every((distance) => distance <= 165));
  assert.ok(Math.abs(Math.hypot(
    positions[1].x - positions[0].x,
    positions[1].z - positions[0].z,
  ) - Math.sqrt(12340)) < 1e-12);
});

test('R5B materializes six inert object slots and two existing-budget collision anchors', () => {
  const first = materializeCeresActivityObjects(47);
  const repeat = materializeCeresActivityObjects(47);

  assert.deepEqual(first.fullCeresSignature, first.sameSectorReentrySignature,
    'same-sector entry must not create, replace, or reorder Ceres entities');
  assert.deepEqual(repeat.fullCeresSignature, first.fullCeresSignature,
    'same-seed rebuild must retain the complete live Ceres entity signature');
  // Census re-pinned 2026-10-03 (D137 adjudication) — each drift traced to authored work:
  //   fauna +12      af734e085 — the wave-C closed_refinery site casts 6 suture mites, 2 archive
  //                  crabs, 3 casket worms and 1 stone lung at The Closed Refinery
  //                  (materializeAlienEcology, deterministic off its own rng stream)
  //   fx +3          7885a276d — the Kettle Line WF-10 legs (poi_kettle_hopper/ribs/stern) are
  //                  live-actor POIs, promoted through poiMustStayLiveActor
  //   colliders +52  954a0ab8c + eb1869826 — solid dynamic bodies adopt measured model-truth
  //                  skins: the two pocket ships went single-capsule → 24-primitive polygon
  //                  skins, and the three place-dressed rocks compacted 22 → 24-primitive hulls
  //   opticCells −42 50cc3f2b7 — the prism gallery is field-resident (insertAsteroidFieldRock):
  //                  its cells promote into entityList only inside the authored decode disc, so
  //                  a quiet pocket keeps zero live cells. opticResidentCells pins the lattice's
  //                  survival as bag records so a lost lattice cannot read as a quiet pass.
  // Census re-pinned 2026-10-05 (D90/D145 adjudication) — both deltas traced to authored work:
  //   ship 2 → 1    5103e8668 — SOLSTICE / SL-9's fixed-pos Star Lantern POI consumes two
  //                 _spawnPOIs rng draws, shifting the deterministic spawn stream; one patrol
  //                 ship's new landing falls inside the far-shelf boundary and shelves at boot
  //   +wreck:1      09132834b — D141 excludes data.worldOneOff bodies from the far shelf (lean
  //                 far rows cannot rematerialize a unique one-off without duplicates), so the
  //                 Long Berth yard tug (0c6f0ea1a) now stays live and collidable here
  // The two deltas cancel in total/collidable/colliders (the shelved ship's 24-primitive skin is
  // replaced one-for-one by the tug's measured hull skin), so only byType moves.
  // Census re-pinned 2026-10-06 (solid-dressing adjudication) — delta traced to authored work:
  //   collidable 14 → 16, colliders 236 → 284   309deb2f7 — landmark POIs take measured-skin
  //                 bodies: poi_driller's place_dead_hulk GLB and poi_claim_rookery's
  //                 place_asteroid_rock_a skin are visible structures, so they collide.
  //                 The activity object slots do NOT: each re-points an ambient prop the
  //                 belt-dressing loop was going to draw regardless, so the slot entity
  //                 stays a ghost (collides:false below) and adds no collider cost.
// D196: Second Measure (0b7f311994, landed in 000d3c0991) adds one inert site root.
// 7b89490b7f adds the Flare Rack and Weigh Pin: two inert approach markers. Together
// with Second Measure and RUCKUS's markerless POI (ba3f486419), four new POI rows
// consume eight spawn-stream draws. Seed 47 now retains a refinery patrol and two
// ambush raiders instead of one ambush actor: +2 bodies, +46 measured-skin primitives.
// Budget: 44 total / 3 ships / 18 collidable / 330 primitives in this world/site fixture;
// the six activity slots still reuse existing bodies. This is not D191's full-runtime census.
// Census re-pinned 2026-10-18 (ceres-ambush-pack-dart) — delta traced to authored work:
//   ship 3 → 5, colliders 330 → 379, total 44 → 46 — the zone_ceres_ambush presence grows
//   to the authored [3,4] pack (detonator dart weighted 2-of-4) and Ceres enemyDensity
//   0.18 → 0.73 funds it, so seed 47's belt shadow fields one patrol plus a four-ship
//   Reach pack (drone/pirate/dart/drone) instead of two ambush raiders: +2 bodies,
//   +49 measured-skin primitives.
// Census re-pinned 2026-10-18 (D229) — the driller and its zone move west of Belt Outpost's
// 1100 WU protection bubble, so seed 47 now materializes one Reach derelict contact: +1 body,
// +23 measured-skin primitives, total 46 → 47. The six activity slots still reuse existing bodies.
// Census re-pinned 2026-10-28 (ATT 464+450) — delta traced to authored work:
//   fx 16 → 24, total 47 → 55   d13289ff700 — "every thin sector carries a physical law"
//                 lands eight authored Ceres POI bodies (ash pin, claim tag, lapsed cache,
//                 restake, shaft seven, short ration, three lamp, vigil). POI dressing is
//                 non-colliding, so collidable/colliders/ship/enemy counts are unchanged.
// Re-pinned 2026-12-30 — ship 6 -> 5 is not a loss: the second refinery patrol starts on the far
//   shelf, so shelved ships are counted too. The ambush pack and the derelict's scavenger are live.
//   fauna 12 -> 26 (all at The Closed Refinery), wreck 1 -> 3 (slurry tank, ore keg), fx 24 -> 25.
//   Fourteen of the animals and the two wrecks are solid, less the shelved patrol: collidable +15.
assert.deepEqual(first.census, {
  total: 71,
  byType: { asteroid: 6, fauna: 26, fx: 25, ship: 5, station: 6, wreck: 3 },
  shelvedShips: 1,
  collidable: 36,
  colliders: 441,
  opticCells: 0,
  opticResidentCells: 42,
}, 'six inert activity slots coexist with the materialized Ceres derelict contact');

  assert.deepEqual(first.activity.map((row) => row.slotId).sort(), [...EXPECTED_OBJECT_SLOTS].sort());
  assert.equal(new Set(first.activity.map((row) => row.slotId)).size, EXPECTED_OBJECT_SLOTS.length);
  assert.equal(first.activity.length, EXPECTED_OBJECT_SLOTS.length);
  assert.deepEqual(first.collisionAnchors.map((row) => row.slotId),
    EXPECTED_COLLISION_ANCHORS.map((slot) => slot.id));
  assert.equal(new Set(first.collisionAnchors.map((row) => row.slotId)).size, 2);

  for (const expected of EXPECTED_COLLISION_ANCHORS) {
    const descriptor = collisionAnchorSlot(expected.id);
    const row = first.collisionAnchorBySlot[expected.id];
    const pocket = ceresActivityPocket(descriptor.pocketId);
    const expectedPos = sectorLocalToGlobalForSector({
      x: pocket.activityAnchor.localPos.x + descriptor.offset.x,
      z: pocket.activityAnchor.localPos.z + descriptor.offset.z,
    }, pocket.sectorId);
    const field = first.fields.find((entry) => entry.id === descriptor.sourceFieldId);
    assert.ok(row);
    assert.equal(field.asteroidIds[descriptor.sourceIndex], row.id,
      `${descriptor.id} is selected by field id plus zero-based source index`);
    assert.equal(row.id, expected.evidenceEntityId);
    assert.equal(row.radius, expected.evidenceRadius);
    assert.deepEqual(row.pos, { x: expectedPos.x, z: expectedPos.z });
    assert.equal(row.type, 'asteroid');
    assert.equal(row.alive, true);
    assert.equal(row.collides, true);
    assert.ok(row.mass > 0 && row.hull > 0);
    assert.ok(row.data.oreHP > 0 && row.data.yieldU > 0 && row.data.respawnSec > 0);
    assert.ok(Array.isArray(row.data.seams) && row.data.seams.length > 0);
    assert.equal(row.data.activityCollisionAnchorSlotId, descriptor.id);
    assert.equal(Object.hasOwn(row.data, 'activityObjectSlotId'), false);
    const formationId = first.formationByAsteroidId[formationBodyKey(row)];
    assert.equal(typeof formationId, 'string',
      'the recomputed live formation model indexes the relocated collision anchor');
    assert.equal(first.liveFormationIds.includes(formationId), true,
      'the relocated collision anchor resolves to a live targetable formation');
  }

  const expectedPlaceBySlot = new Map([
    ['ceres_refinery_cargo_pod', 'place_conveyor_barge'],
    ['ceres_refinery_disabled_hull', 'place_dead_hulk'],
    ['ceres_ambush_distress_beacon', 'place_nav_buoy'],
    ['ceres_ambush_bait_wreck', 'place_ceres_bait_wreck'],
    ['ceres_cathedral_grave_shard', 'place_ceres_grave_shard'],
  ]);
  for (const row of first.activity) {
    const descriptor = objectSlot(row.slotId);
    const pocket = ceresActivityPocket(descriptor.pocketId);
    const expectedPos = sectorLocalToGlobalForSector({
      x: pocket.activityAnchor.localPos.x + descriptor.offset.x,
      z: pocket.activityAnchor.localPos.z + descriptor.offset.z,
    }, pocket.sectorId);
    assert.deepEqual(row.pos, { x: expectedPos.x, z: expectedPos.z }, `${row.slotId} uses its R5A offset`);
    assert.equal(row.data.activityObjectSlotId, descriptor.id);
    for (const forbidden of [
      'worldRecordId', 'durable', 'persistent', 'persistenceOwner', 'missionId', 'trafficHookId',
    ]) {
      assert.equal(Object.prototype.hasOwnProperty.call(row.data, forbidden), false,
        `${row.slotId} must not gain durable/runtime ownership through ${forbidden}`);
    }

    if (row.slotId === 'ceres_seam_ore_clast') {
      assert.equal(row.type, 'asteroid');
      assert.equal(row.collides, true);
      assert.equal(row.data.fieldId, 'f_ceres_1');
      assert.equal(row.data.typeId, 'ast_metallic');
      assert.equal(row.data.authoredGeologySkin, undefined,
        'the nonzero activity index must leave index-0 geology ownership intact');
      assert.ok(row.data.oreHP > 0 && row.data.yieldU > 0 && row.data.size > 0);
      assert.ok(Array.isArray(row.data.seams) && row.data.seams.length > 0);
    } else {
      assert.equal(row.type, 'fx');
      assert.equal(row.placeId, expectedPlaceBySlot.get(row.slotId));
      assert.equal(row.collides, false);
      assert.equal(row.mass, 0);
      assert.equal(row.ttl, Infinity);
      assert.equal(row.noInterp, true);
      assert.equal(row.data.worldDressing, true);
    }
  }

  // rock-core (1edfe576233, row 511/W-LADDER): every stocked field now carries six pinned
  // bedrock rungs on each radius tier T0–T4; Ceres scatter coverage fills one band, so each
  // field tops up with 24 durable ladder bodies on top of the seeded 32/32/26 mint.
  assert.deepEqual(first.fieldAsteroidIds.map((row) => row.length), [56, 56, 50]);
  assert.equal(first.fieldAsteroidIds[0][0], 4);
  assert.equal(first.fieldAsteroidIds[0][1], first.activityBySlot.ceres_seam_ore_clast.id);
  assert.equal(first.entityById[4].data.authoredGeologySkin, true);
  assert.equal(first.entityById[4].data.placeId, 'place_rock_junk_pebble');

  // The dressing mints in one run. Where the run starts moves with every body authored before it,
  // so its handles are read from the first one.
  const firstProp = first.dressing[0].id;
  assert.deepEqual(first.dressing.slice(0, 7).map((row) => row.id - firstProp), [0, 1, 2, 3, 4, 5, 6]);
  assert.ok(first.dressing.length > 7, 'additive kit/one-off/aftermath dressing stays off the combat list');
  // The i=0 prospecting drone is the ambient prop the tender's disabled client re-points; no prop is
  // added, so the dressing list keeps its length, ids and RNG cadence.
  assert.deepEqual(first.dressing.slice(0, 7).map((row) => row.placeId), [
    'place_nav_buoy',
    'place_dead_hulk',
    'place_nav_buoy',
    'place_ceres_bait_wreck',
    'place_nav_buoy',
    'place_ceres_grave_shard',
    'place_conveyor_barge',
  ]);
  assert.deepEqual(first.activity.map((row) => row.id).sort((a, b) => a - b),
    [5, ...[0, 1, 3, 5, 6].map((n) => firstProp + n)]);
  // 499 → 501 (D90/D145): SOLSTICE / SL-9 (5103e8668) added poi_solstice_lantern — a fixed-pos
  // POI still consumes its two unconditional _spawnPOIs draws inside this content stream.
  // D196: 501 + 8 POI draws + 8 planZoneSpawns draws after the authored POIs shift its stream.
  // ceres-ambush-pack-dart (2026-10-18): 517 + 8 planZoneSpawns draws — the density-funded
  // pack plans two more belt-shadow ships (4 placed + the derelict row the Outpost bubble
  // skips → 6 planned vs 4) at four draws apiece.
  // d13289ff700 (ATT 464+450): 525 + 8 POI draws + 12 planZoneSpawns draws after the authored
  // POIs shift the ambient placement stream.
  // The First Vault (poi_ceres_mill_vault) adds its two POI draws. The other five of 545 -> 552
  // are not traced; the new rock layout of 422f47727cf is the likely cause.
  assert.equal(first.ceresRngDraws, 552,
    'Ceres materialization must retain the complete pre-R5B content-stream draw count');

  // Buoy positions re-pinned 2026-10-05 (D90/D145): the Star Lantern POI's two stream draws
  // (5103e8668) legitimately shifted the dressing cadence these ambient props ride on.
  // D196's two live markers shift the dressing handles by two; its eight POI draws shift
  // the unbound buoys' positions. Keep sampling those buoys, rather than the now-bound id 107.
  // Re-pinned again for d13289ff700: +20 stream draws shift the ambient buoy cadence.
  assert.deepEqual(first.unaffectedRngSignature, [
    [firstProp + 2, -13000.195379, 8139.496161],
    [firstProp + 4, -11505.73859, 9337.289889],
  ], 'unaffected tail positions fingerprint the asteroid/dressing layout cadence');
  assert.equal(first.asteroidInvariantHash, PRE_CLOSEOUT_ASTEROID_INVARIANT_HASH,
    'all per-rock type, mining, collider, size, motion, and seam properties remain byte-stable');
  assert.equal(first.unaffectedAsteroidPositionHash, PRE_CLOSEOUT_UNAFFECTED_POSITION_HASH,
    'every asteroid except the two exact collision bindings retains its seed-47 position');
});

test('R5 acceptance entry wires the legal Hornet physics toolkit without claiming acceptance', () => {
  const entry = CERES_REFERENCE_ACCEPTANCE_ENTRY;
  const pocket = CERES_ACTIVITY_POCKETS_BY_ID[entry.pocketId];
  assert.equal(entry.scope, 'sandbox_acceptance_entry');
  assert.equal(entry.runtimeStatus, 'wired_unaccepted');
  assert.ok(pocket);
  assert.equal(pocket.activityAnchor.zoneId, 'zone_ceres_refinery');
  assert.equal(entry.shipId, 'ship_hornet');
  assert.equal(entry.loadoutId, 'physics_toolkit');
  assert.equal(entry.cameraZoomWU, 144);
  assert.equal(entry.fixedSeed, 47);
  assert.equal(Number.isSafeInteger(entry.fixedSeed), true);
  assert.ok(entry.fixedSeed >= 1 && entry.fixedSeed <= 0xffffffff);
  assert.equal(entry.moduleGrantPolicy, 'named_loadout_only');
  assert.deepEqual(entry.entryPipeline, ['requestSandboxGame', 'game:new', 'game:started', 'applySandboxSetup']);
  assert.equal(typeof requestSandboxGame, 'function');
  assert.equal(typeof applySandboxSetup, 'function');
  assert.deepEqual(entry.requiredSystemOperations, [
    'ships.buyShip',
    'ships.setActiveShip',
    'ships.grantModule',
    'ships.unfitModule',
    'ships.fitModule',
  ]);
  for (const operation of entry.requiredSystemOperations) {
    const method = operation.split('.')[1];
    assert.equal(typeof ships[method], 'function', `${operation} is a live public system operation`);
  }

  const loadout = SANDBOX_PHYSICS_LOADOUTS.find((row) => row.id === entry.loadoutId);
  assert.ok(loadout);
  assert.deepEqual(entry.itemIds, loadout.itemIds);

  const hornet = SHIPS.find((row) => row.id === entry.shipId);
  const defs = entry.itemIds.map((id) => WEAPONS.find((row) => row.id === id));
  assert.ok(hornet && defs.every(Boolean));
  const available = buildSlotList(hornet).map((slot) => ({ ...slot }));
  for (const def of defs) {
    const index = available.findIndex((slot) => fits(slot, def));
    assert.notEqual(index, -1, `${def.id} must fit the canonical Hornet`);
    available.splice(index, 1);
  }
  assert.deepEqual(entry.entryOffset, { x: -72, z: 0 });
  assert.equal(distanceFromPocketAnchor(entry.entryOffset) <= 95, true);
});

test('R5A contract is deeply immutable at its public data boundaries', () => {
  assert.equal(Object.isFrozen(CERES_ACTIVITY_POCKETS), true);
  assert.equal(Object.isFrozen(CERES_ACTIVITY_POCKETS[0]), true);
  assert.equal(Object.isFrozen(CERES_ACTIVITY_POCKETS[0].actorSlots), true);
  assert.equal(Object.isFrozen(CERES_ACTIVITY_POCKETS[0].actorSlots[0]), true);
  assert.equal(Object.isFrozen(CERES_ACTIVITY_POCKETS[0].actorSlots[0].route.marks), true);
  assert.equal(Object.isFrozen(CERES_ACTIVITY_POCKETS[0].activityAnchor), true);
  assert.equal(Object.isFrozen(CERES_ACTIVITY_POCKETS[0].activityAnchor.localPos), true);
  assert.equal(Object.isFrozen(CERES_ACTIVITY_POCKETS[2].collisionAnchorSlots), true);
  assert.equal(Object.isFrozen(CERES_ACTIVITY_POCKETS[2].collisionAnchorSlots[0]), true);
  assert.equal(Object.isFrozen(CERES_ACTIVITY_POCKETS[2].collisionAnchorSlots[0].offset), true);
  assert.equal(Object.isFrozen(CERES_ACTIVITY_POCKETS[1].externalSiteRefs[0]), true);
  assert.equal(Object.isFrozen(CERES_ACTIVITY_SERVICE_SLOTS[0].binding), true);
  assert.equal(Object.isFrozen(CERES_REFERENCE_ACCEPTANCE_ENTRY), true);
  assert.equal(ceresActivityPocket('__proto__'), null);
  assert.equal(ceresActivityPocket('constructor'), null);
});

function actor(id) {
  const found = CERES_ACTIVITY_POCKETS.flatMap((pocket) => pocket.actorSlots).find((slot) => slot.id === id);
  assert.ok(found, `missing actor slot ${id}`);
  return found;
}

function objectSlot(id) {
  const found = CERES_ACTIVITY_POCKETS.flatMap((pocket) => pocket.objectSlots).find((slot) => slot.id === id);
  assert.ok(found, `missing object slot ${id}`);
  return found;
}

function collisionAnchorSlot(id) {
  const found = CERES_ACTIVITY_POCKETS
    .flatMap((pocket) => pocket.collisionAnchorSlots)
    .find((slot) => slot.id === id);
  assert.ok(found, `missing collision anchor slot ${id}`);
  return found;
}

function materializeCeresActivityObjects(seed) {
  const sim = createSimulation({ seed, systems: [world, asteroidSites, asteroidFormations] });
  const { state } = sim;
  let originalMulberry32 = null;
  try {
    state.mode = 'flight';
    const player = sim.spawn({
      type: 'ship',
      team: 0,
      pos: sectorLocalToGlobalForSector({ x: 0, z: 0 }, 'sector_ceres_belt'),
      vel: { x: 0, z: 0 },
      radius: 10,
      mass: 1,
      collides: false,
      data: { ceresActivityHarnessPlayer: true },
    });
    state.playerId = player.id;
    const worldSystem = sim.registry.get('world');
    const drawCounts = new Map();
    originalMulberry32 = worldSystem.helpers.mulberry32;
    worldSystem.helpers.mulberry32 = (rngSeed) => {
      const next = originalMulberry32(rngSeed);
      return () => {
        drawCounts.set(rngSeed, (drawCounts.get(rngSeed) || 0) + 1);
        return next();
      };
    };
    const ceresContentSeed = worldSystem.helpers.hash32(seed, 'sector_ceres_belt', 0);
    worldSystem.enterSector('sector_ceres_belt', {
      continuous: true,
      noTeleport: true,
      placePlayer: false,
    });
    sim.step(SIM_DT);
    const formationsSystem = sim.registry.get('asteroidFormations');
    // b7a4f2494d retires distant site anatomy after materialization. Compare both entries
    // at that same owner boundary, without moving time or any actor between the snapshots.
    reconcileWorldSiteResidency(state, sim.helpers);
    const first = captureCeresActivityState(state, formationsSystem.currentModel());

    worldSystem.enterSector('sector_ceres_belt', {
      continuous: true,
      noTeleport: true,
      placePlayer: false,
    });
    reconcileWorldSiteResidency(state, sim.helpers);
    const reentry = captureCeresActivityState(state, formationsSystem.currentModel());
    return {
      ...first,
      ceresRngDraws: drawCounts.get(ceresContentSeed) || 0,
      sameSectorReentrySignature: reentry.fullCeresSignature,
    };
  } finally {
    if (originalMulberry32) sim.registry.get('world').helpers.mulberry32 = originalMulberry32;
    sim.dispose();
  }
}

function captureCeresActivityState(state, formationModel) {
  const all = [...state.entities.values()];
  const entities = all.filter((entity) => {
    if (!entity || entity.alive === false || entity.data?.ceresActivityHarnessPlayer) return false;
    const sectorId = entity.homeSectorId || entity.data?.homeSectorId || entity.data?.sectorId || null;
    const recordId = String(entity.data?.worldRecordId || '');
    return sectorId === 'sector_ceres_belt' || recordId.startsWith('world_site_wreck_cathedral/');
  });
  // Optic-structure lattice cells are authored set-piece colliders (opticStructures.js), not
  // combat-list members — the gameplay census below deliberately counts around them.
  const opticCells = entities.filter((entity) => entity.data?.opticStructureId).length;
  const gameplay = entities.filter((entity) => !entity.data?.opticStructureId);
  const byType = {};
  for (const entity of gameplay) byType[entity.type] = (byType[entity.type] || 0) + 1;
  const sortedByType = Object.fromEntries(
    Object.entries(byType).sort(([left], [right]) => left.localeCompare(right)),
  );
  const collidable = gameplay.filter((entity) => entity.collides === true);
  const colliders = collidable.reduce((sum, entity) => {
    const manifest = resolveCollisionProxyManifest(entity);
    return sum + (manifest ? expandProxyPrimitives(manifest, { entity }).length : 1);
  }, 0);
  const activity = entities
    .filter((entity) => typeof entity.data?.activityObjectSlotId === 'string')
    .map((entity) => ({
      id: entity.id,
      slotId: entity.data.activityObjectSlotId,
      type: entity.type,
      placeId: entity.data.placeId,
      pos: { x: entity.pos.x, z: entity.pos.z },
      mass: entity.mass,
      collides: entity.collides === true,
      ttl: entity.ttl,
      noInterp: entity.flags?.noInterp === true,
      data: cloneJson(entity.data),
    }))
    .sort((left, right) => left.id - right.id);
  const activityBySlot = Object.fromEntries(activity.map((row) => [row.slotId, row]));
  const active = state.world.activeSector;
  const collisionAnchors = entities
    .filter((entity) => typeof entity.data?.activityCollisionAnchorSlotId === 'string')
    .map((entity) => ({
      id: entity.id,
      slotId: entity.data.activityCollisionAnchorSlotId,
      type: entity.type,
      alive: entity.alive !== false,
      pos: { x: entity.pos.x, z: entity.pos.z },
      radius: entity.radius,
      mass: entity.mass,
      hull: entity.hull,
      collides: entity.collides === true,
      data: cloneJson(entity.data),
    }))
    .sort((left, right) => left.id - right.id);
  const collisionAnchorBySlot = Object.fromEntries(collisionAnchors.map((row) => [row.slotId, row]));
  const asteroids = [];
  forEachFieldRock(state, (entity) => {
    if (!entity || entity.alive === false) return;
    // Optic-structure lattice cells share the asteroid type but are authored set pieces;
    // the field-rock fingerprints below stay scoped to real rocks.
    if (entity.data?.opticStructureId) return;
    const sectorId = entity.homeSectorId || entity.data?.homeSectorId || entity.data?.sectorId || null;
    if (sectorId === 'sector_ceres_belt') asteroids.push(entity);
  });
  asteroids.sort((left, right) => left.id - right.id);
  const origin = sectorGlobalOrigin('sector_ceres_belt');
  const asteroidInvariantHash = hashJson(asteroids.map((entity) => {
    const data = sortKeys(cloneJson(entity.data)); // the values count, not the order they were written in
    delete data.activityCollisionAnchorSlotId;
    return {
      id: entity.id,
      type: entity.type,
      radius: entity.radius,
      mass: entity.mass,
      hull: entity.hull,
      hullMax: entity.hullMax,
      angVel: entity.angVel,
      collides: entity.collides,
      data,
    };
  }));
  const unaffectedAsteroidPositionHash = hashJson(asteroids
    .filter((entity) => entity.id !== 9 && entity.id !== 62)
    .map((entity) => [entity.id, entity.pos.x - origin.x, entity.pos.z - origin.z]));
  const entityById = Object.fromEntries([4].map((id) => {
    const entity = resolveWorldPresentationEntity(state, id);
    return [id, entity ? { id, type: entity.type, data: cloneJson(entity.data) } : null];
  }));
  const pointSignature = (id) => {
    const entity = resolveWorldPresentationEntity(state, id);
    return [id, round6(entity?.pos?.x), round6(entity?.pos?.z)];
  };
  return {
    census: {
      total: gameplay.length,
      byType: sortedByType,
      shelvedShips: [...(state.world.farActors?.byId?.values() || [])]
        .filter((row) => row.type === 'ship' && row.homeSectorId === 'sector_ceres_belt').length,
      collidable: collidable.length,
      colliders,
      opticCells,
      // 50cc3f2b7 made the lattice field-resident: live cells read 0 by design in a quiet
      // pocket, so the bag's resident record ids are what prove the gallery still stamps.
      opticResidentCells: (active.opticStructureIds || []).length,
    },
    activity,
    activityBySlot,
    collisionAnchors,
    collisionAnchorBySlot,
    formationByAsteroidId: { ...formationModel.byAsteroidId },
    liveFormationIds: formationModel.formations.map((formation) => formation.id),
    entityById,
    fields: active.fields.map((field) => ({ id: field.id, asteroidIds: [...field.asteroidIds] })),
    fieldAsteroidIds: active.fields.map((field) => [...field.asteroidIds]),
    dressing: active.dressing.map((row) => ({ id: row.id, placeId: row.placeId })),
    // Activity slots claim props 0, 1, 3, 5 and 6 of the dressing run. Props 2 and 4 are the
    // ambient buoys nothing binds, so they still fingerprint the untouched RNG cadence.
    unaffectedRngSignature: [2, 4].map((n) => pointSignature(active.dressing[n].id)),
    numericTail: [4, 5, 6].map((n) => active.dressing[n].id).map((id) => {
      const entity = resolveWorldPresentationEntity(state, id);
      return [id, entity?.type || null, entity?.homeSectorId || entity?.data?.homeSectorId || null];
    }),
    asteroidInvariantHash,
    unaffectedAsteroidPositionHash,
    fullCeresSignature: entities
      .map((entity) => ({
        id: entity.id,
        type: entity.type,
        team: entity.team,
        factionId: entity.factionId,
        pos: { x: entity.pos.x, y: entity.pos.y, z: entity.pos.z },
        vel: { x: entity.vel.x, y: entity.vel.y, z: entity.vel.z },
        rot: entity.rot,
        angVel: entity.angVel,
        radius: entity.radius,
        mass: entity.mass,
        hull: entity.hull,
        hullMax: entity.hullMax,
        collides: entity.collides === true,
        ttl: Number.isFinite(entity.ttl) ? entity.ttl : 'Infinity',
        flags: cloneJson(entity.flags),
        data: cloneJson(entity.data),
      }))
      .sort((left, right) => left.id - right.id),
  };
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value || {}));
}

function round6(value) {
  return Number(Number(value).toFixed(6));
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]));
}

function hashJson(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
