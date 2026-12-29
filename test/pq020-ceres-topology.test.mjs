import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildPq020CeresTopologySnapshot,
  evaluatePq020CeresTopology,
  validatePq020CeresTopologySnapshot,
} from '../scripts/lib/pq020CeresTopology.mjs';

const SITE_ID = 'world_site_wreck_cathedral';
const PLACE_ID = 'place_landmark_wreck_cathedral';
const EXPECTED_STRUCTURAL_COST_DIGEST =
  '1f0b78599d6bd06cad92d1ec7faa7a223a7701c287d843c9c150f74651eb53e8';
const PRIOR_DERELICT_STRUCTURAL_COST_DIGEST =
  '5da3a278cff522586f44ef06c67fe861f1a2ef108cc1c854d78cd38c5217986e';
const PRIOR_VIGIL_STRUCTURAL_COST_DIGEST =
  'bbbaa92bc34892cb7011bf95eea76a937eeb07a83936a712710e83180f1abcde';

function pocket(receipt, id) {
  const value = receipt.topology.pockets.find((candidate) => candidate.id === id);
  assert.ok(value, `missing ${id} pocket`);
  return value;
}

test('PQ-020 authors four separated Ceres pockets around the immutable Cathedral reservation', async () => {
  const receipt = await evaluatePq020CeresTopology();

  assert.equal(receipt.pass, true, receipt.failures.join('\n'));
  assert.equal(receipt.sectorId, 'sector_ceres_belt');
  assert.equal(receipt.cathedral.siteId, SITE_ID);
  assert.equal(receipt.cathedral.placeId, PLACE_ID);
  assert.deepEqual(receipt.cathedral.local, { x: 300, z: 2700 });
  assert.deepEqual(receipt.cathedral.global, { x: -11988, z: 10892 });
  assert.equal(receipt.cathedral.reservationRadius, 620);
  assert.equal(receipt.cathedral.coordinateReservation.pass, true);

  assert.deepEqual(pocket(receipt, 'civic'), {
    id: 'civic',
    sourceId: 'station_ceres',
    center: { x: -1100, z: 620 },
    radius: 720,
  });
  assert.deepEqual(pocket(receipt, 'production'), {
    id: 'production',
    sourceId: 'zone_ceres_belt',
    center: { x: 500, z: -700 },
    radius: 850,
  });
  assert.deepEqual(pocket(receipt, 'transit'), {
    id: 'transit',
    sourceId: 'zone_ceres_throughline',
    center: { x: 3155, z: -955 },
    radius: 500,
  });
  assert.deepEqual(pocket(receipt, 'cathedral'), {
    id: 'cathedral',
    sourceId: SITE_ID,
    center: { x: 300, z: 2700 },
    radius: 620,
  });

  assert.equal(receipt.topology.overlaps.length, 6);
  for (const row of receipt.topology.overlaps) {
    assert.ok(Number.isFinite(row.clearance), `${row.pair} clearance must be finite`);
    assert.ok(row.clearance >= 0, `${row.pair} overlaps by ${-row.clearance} WU`);
  }
  assert.ok(receipt.topology.minimumBoundaryClearance >= 0);

  assert.equal(receipt.route.siteId, SITE_ID);
  assert.equal(receipt.route.legs.length, 3);
  for (const leg of receipt.route.legs) {
    assert.notDeepEqual(leg.start, leg.end, `${leg.id} must not collapse`);
    assert.ok(Number.isFinite(leg.distance) && leg.distance > 0, `${leg.id} distance`);
  }
  assert.ok(Number.isFinite(receipt.route.totalDistance) && receipt.route.totalDistance > 0);

  assert.deepEqual(receipt.transit.beacon.local, { x: 3040, z: -920 });
  assert.deepEqual(receipt.transit.beacon.global, { x: -9248, z: 7272 });
  assert.deepEqual(receipt.transit.beacon.physicalGlobal, { x: -9248, z: 7272 });
  assert.equal(receipt.transit.beacon.physicalPlaceId, 'place_lane_beacon');
  assert.deepEqual(receipt.transit.beacon.systemMapDrawPos, { x: 3040, z: -920 });
  assert.deepEqual(receipt.transit.beacon.courseGlobal, { x: -9248, z: 7272 });
  assert.equal(receipt.transit.beacon.courseAutopilot, true);
  assert.equal(receipt.transit.beacon.positionAliasesCanonicalPos, true);
  assert.equal(receipt.transit.beacon.insideTransitPocket, true);
  assert.equal(receipt.transit.noPresenceBudget, true);
  assert.deepEqual(receipt.transit.approachMidpoint, { x: 1955, z: -620 });
  assert.equal(receipt.transit.zoneCenteredOnApproachMidpoint, false);

  assert.equal(receipt.production.mechanicalCondition.type, 'dense_asteroid');
  assert.equal(receipt.production.mechanicalCondition.owner, 'world.hazards');
  assert.equal(receipt.production.mechanicalCondition.centerInsideProduction, true);
  assert.equal(receipt.production.primaryFieldInsideProduction, true);
  assert.equal(receipt.production.civicZoneCenteredOnStation, true);
  assert.equal(receipt.production.beltOutpostInsideProduction, true);
  assert.deepEqual(receipt.deterministicEffects.offscreenEmbodiment, {
    intentCount: 3,
    // ceres-ambush-pack-dart (2026-10-18): two more live belt-shadow ships join the mix.
    digest: 3217214187,
    roleMixBias: {
      hauler: 1.4,
      miner: 2.2,
      courier: 1,
      escort: 1.4,
      patrol: 1.8,
      pirate: 1,
      smuggler: 1,
      rescue: 1,
    },
  });

  assert.deepEqual(receipt.rejectedStaleProposal.local, receipt.transit.approachMidpoint);
  assert.equal(receipt.rejectedStaleProposal.accepted, false);
  assert.ok(receipt.rejectedStaleProposal.minimumLaneClearance < 0);
});

test('PQ-020 structural-cost fingerprint is deterministic and headed-only fields stay honest', async () => {
  const first = await evaluatePq020CeresTopology();
  const second = await evaluatePq020CeresTopology();

  assert.equal(first.pass, true, first.failures.join('\n'));
  assert.equal(second.pass, true, second.failures.join('\n'));
  assert.equal(first.structuralCostDigest, EXPECTED_STRUCTURAL_COST_DIGEST);
  assert.equal(second.structuralCostDigest, EXPECTED_STRUCTURAL_COST_DIGEST);
  assert.equal(first.receiptDigest, second.receiptDigest);

  assert.equal(first.structuralCost.scope, 'sector_ceres_belt:seed47:one-fixed-tick');
  assert.deepEqual(first.structuralCost.entities, {
    total: 68,
    byType: { asteroid: 6, fauna: 26, fx: 23, ship: 7, station: 6 },
    collidable: 35,
  });
  assert.equal(first.structuralCost.colliders, 416);
  assert.equal(first.structuralCost.worldSite.siteId, SITE_ID);
  assert.equal(first.structuralCost.worldSite.materializedEntities, 15);
  assert.equal(first.structuralCost.worldSite.shelvedEntities, 14);
  assert.equal(first.structuralCost.residencyTier, 'FULL');
  assert.equal(first.structuralCost.presentationAdmission, 'headless');
  assert.ok(Number.isInteger(first.structuralCost.spatial.queries));
  assert.ok(Number.isInteger(first.structuralCost.spatial.candidates));

  assert.deepEqual(first.additiveWorldSites, second.additiveWorldSites);
  assert.equal(
    first.additiveWorldSites.schema,
    'spaceface.pq020-ceres-additive-world-sites.v2',
  );
  assert.equal(first.additiveWorldSites.coreWorldSiteId, SITE_ID);
  assert.equal(
    first.additiveWorldSites.exclusionPolicy,
    'manifest_identified_non_cathedral_world_records',
  );
  assert.deepEqual(first.additiveWorldSites.siteIds, [
    'world_site_ceres_cinder_sluice', 'world_site_ceres_second_measure',
  ]);
  assert.equal(first.additiveWorldSites.allMaterializedExactlyAsPlanned, true);
  // `live` is the approach census — the site as it stands for a player who flies in. `boot` is
  // the sector-entry census: Second Measure's three compound payload sections are approach-
  // dormant by far-residency design (a lean far row cannot rebuild their compound bodies).
  assert.deepEqual(first.additiveWorldSites.totals, {
    live: { entities: 17, byType: { fx: 2, wreck: 15 }, collidable: 10, colliders: 18 },
    boot: { entities: 14, byType: { fx: 2, wreck: 12 }, collidable: 7, colliders: 7 },
    planned: { entities: 17, byType: { fx: 2, wreck: 15 }, collidable: 10, colliders: 18 },
  });
  const cinder = first.additiveWorldSites.sites[0];
  assert.equal(cinder.siteId, 'world_site_ceres_cinder_sluice');
  assert.equal(cinder.exactAgreement, true);
  assert.deepEqual(cinder.live, cinder.planned);
  assert.deepEqual(cinder.live, cinder.boot);
  assert.equal(cinder.approachDormant, 0);
  const secondMeasure = first.additiveWorldSites.sites[1];
  assert.equal(secondMeasure.siteId, 'world_site_ceres_second_measure');
  assert.equal(secondMeasure.exactAgreement, true);
  // Five shell solids plus three whole finite sections (5+5+1 boxes), six interaction
  // components and one non-solid visual root. Structural sections are real wrecks, not loot.
  assert.deepEqual(secondMeasure.live, {
    entities: 12, byType: { fx: 1, wreck: 11 }, collidable: 8, colliders: 16,
  });
  assert.deepEqual(secondMeasure.live, secondMeasure.planned);
  // At sector entry the three compound sections are dormant (boot 9/5); flying into the
  // site's approach envelope must reauthor them from the manifest with their web boxes.
  assert.deepEqual(secondMeasure.boot, {
    entities: 9, byType: { fx: 1, wreck: 8 }, collidable: 5, colliders: 5,
  });
  assert.equal(secondMeasure.approachDormant, 3);

  assert.deepEqual(first.additiveDressing, second.additiveDressing);
  assert.equal(
    first.additiveDressing.schema,
    'spaceface.pq020-ceres-additive-dressing.v1',
  );
  assert.equal(
    first.additiveDressing.exclusionPolicy,
    'explicit_world_dressing_data_flags',
  );
  assert.deepEqual(first.additiveDressing.groupIds, [
    'everydaySpaceKit', 'worldOneOff', 'wreckAftermath',
  ]);
  assert.deepEqual(first.additiveDressing.totals, {
    entities: 36, byType: { fx: 33, wreck: 3 }, collidable: 30, colliders: 427,
  });
  assert.equal(first.additiveDressing.ambiguousEntities, 0);
  assert.deepEqual(first.additiveDressing.groups, [
    {
      id: 'everydaySpaceKit',
      dataFlag: 'everydaySpaceKit',
      live: { entities: 16, byType: { fx: 16 }, collidable: 13, colliders: 99 },
    },
    {
      id: 'worldOneOff',
      dataFlag: 'worldOneOff',
      live: { entities: 14, byType: { fx: 11, wreck: 3 }, collidable: 12, colliders: 265 },
    },
    {
      id: 'wreckAftermath',
      dataFlag: 'wreckAftermath',
      // ceres-ambush-pack-dart (2026-10-18): the density dial feeds aftermath dressing volume.
      live: { entities: 6, byType: { fx: 6 }, collidable: 5, colliders: 63 },
    },
  ]);

  for (const group of Object.values(first.requiresHeaded)) {
    assert.equal(group.requiresHeaded, true);
    for (const value of Object.values(group.fields)) assert.equal(value, null);
  }
});

test('PQ-020 validator fails closed on topology, structural, map, and evidence-schema drift', async () => {
  const snapshot = await buildPq020CeresTopologySnapshot();

  // The opposite flank now admits this one scavenger. Its actual collision
  // shape must explain the entire increase over the previous census.
  const prior = structuredClone(snapshot);
  assert.deepEqual(prior.derelictShips, [
    { id: 'wr_npc_d28f17c', hull: 'ship_drifter', entities: 1, byType: { ship: 1 }, collidable: 1, colliders: 23 },
    { id: 'wr_npc_5860aaa8', hull: 'ship_drifter', entities: 1, byType: { ship: 1 }, collidable: 1, colliders: 23 },
  ]);
  // The prior era seated one Wasp scavenger; the vault cache shifted the seating stream.
  const ship = { entities: 1, byType: { ship: 1 }, collidable: 1, colliders: 24 };
  const cost = prior.structuralCost;
  // Reverse CONTENT-MILL-VAULT first: the First Vault cache materializes one
  // landmark body and its payoff pod (fx 1, ship 2, collidable 2, 47 colliders).
  cost.authored.pois -= 1;
  cost.entities.total -= 3;
  cost.entities.byType.fx -= 1;
  cost.entities.byType.ship -= 2;
  cost.entities.collidable -= 2;
  cost.colliders -= 47;
  cost.entities.total -= ship.entities;
  cost.entities.byType.ship -= ship.byType.ship;
  cost.entities.collidable -= ship.collidable;
  cost.colliders -= ship.colliders;
  const oldSeat = validatePq020CeresTopologySnapshot(prior);
  assert.equal(oldSeat.pass, false);
  assert.equal(oldSeat.structuralCostDigest, PRIOR_DERELICT_STRUCTURAL_COST_DIGEST);

  // Reverse b55215d54a as well to verify the original VIGIL fingerprint.
  assert.equal(prior.structuralCost.worldSite.releaseSha256,
    'd9443531bb672cf47aef05ff1b61bbc9e1c03eb470516a976ebcf29d26b79dab');
  prior.structuralCost.worldSite.releaseSha256 = '677f7751c16382871715288524834bed4161cce3a377df9c3c9899bfd828f1fe';
  const oldRelease = validatePq020CeresTopologySnapshot(prior);
  assert.equal(oldRelease.pass, false);
  assert.equal(oldRelease.structuralCostDigest, PRIOR_VIGIL_STRUCTURAL_COST_DIGEST);

  const cathedralDrift = structuredClone(snapshot);
  cathedralDrift.cathedral.local.x += 1;
  assert.equal(validatePq020CeresTopologySnapshot(cathedralDrift).pass, false);

  const overlap = structuredClone(snapshot);
  overlap.topology.pockets.find((candidate) => candidate.id === 'transit').center =
    { ...overlap.topology.pockets.find((candidate) => candidate.id === 'production').center };
  assert.equal(validatePq020CeresTopologySnapshot(overlap).pass, false);

  const structuralDrift = structuredClone(snapshot);
  structuralDrift.structuralCost.entities.total += 1;
  const changed = validatePq020CeresTopologySnapshot(structuralDrift);
  assert.equal(changed.pass, false);
  assert.ok(changed.failures.some((failure) => failure.startsWith('structuralCostDigest:')));

  for (const type of ['asteroid', 'fx', 'wreck']) {
    const ordinaryCeresDrift = structuredClone(snapshot);
    ordinaryCeresDrift.structuralCost.entities.total += 1;
    ordinaryCeresDrift.structuralCost.entities.byType[type] += 1;
    const result = validatePq020CeresTopologySnapshot(ordinaryCeresDrift);
    assert.equal(result.pass, false, `${type} growth must remain inside the pinned core gate`);
    assert.ok(result.failures.some((failure) => failure.startsWith('structuralCostDigest:')));
  }

  const cinderLiveDrift = structuredClone(snapshot);
  cinderLiveDrift.additiveWorldSites.sites[0].live.entities += 1;
  const cinderLiveResult = validatePq020CeresTopologySnapshot(cinderLiveDrift);
  assert.equal(cinderLiveResult.pass, false);
  assert.ok(cinderLiveResult.failures.some((failure) => (
    failure.startsWith('additiveWorldSites.world_site_ceres_cinder_sluice.live:')
  )));

  const cinderPlannedDrift = structuredClone(snapshot);
  cinderPlannedDrift.additiveWorldSites.sites[0].planned.collidable += 1;
  const cinderPlannedResult = validatePq020CeresTopologySnapshot(cinderPlannedDrift);
  assert.equal(cinderPlannedResult.pass, false);
  assert.ok(cinderPlannedResult.failures.some((failure) => (
    failure.startsWith('additiveWorldSites.world_site_ceres_cinder_sluice.planned:')
  )));

  const secondMeasureDrift = structuredClone(snapshot);
  // Matching a bad live/planned census must not hide a lost section collider.
  const secondMeasure = secondMeasureDrift.additiveWorldSites.sites[1];
  secondMeasure.live.colliders -= 1;
  secondMeasure.planned.colliders -= 1;
  const secondMeasureResult = validatePq020CeresTopologySnapshot(secondMeasureDrift);
  assert.equal(secondMeasureResult.pass, false);
  assert.ok(secondMeasureResult.failures.some((failure) => (
    failure.startsWith('additiveWorldSites.world_site_ceres_second_measure.planned:')
  )));

  const additiveDressingDrift = structuredClone(snapshot);
  additiveDressingDrift.additiveDressing.groups[0].live.entities -= 1;
  const additiveDressingResult = validatePq020CeresTopologySnapshot(additiveDressingDrift);
  assert.equal(additiveDressingResult.pass, false);
  assert.ok(additiveDressingResult.failures.some((failure) => (
    failure.startsWith('additiveDressing.everydaySpaceKit.live:')
  )));

  const ambiguousDressing = structuredClone(snapshot);
  ambiguousDressing.additiveDressing.ambiguousEntities = 1;
  const ambiguousDressingResult = validatePq020CeresTopologySnapshot(ambiguousDressing);
  assert.equal(ambiguousDressingResult.pass, false);
  assert.ok(ambiguousDressingResult.failures.includes(
    'additiveDressing.ambiguousEntities:1!=0',
  ));

  const mapDrift = structuredClone(snapshot);
  mapDrift.transit.beacon.systemMapDrawPos.x += 1;
  assert.equal(validatePq020CeresTopologySnapshot(mapDrift).pass, false);

  const missingGroup = structuredClone(snapshot);
  delete missingGroup.requiresHeaded.routePerformance;
  const missingGroupReceipt = validatePq020CeresTopologySnapshot(missingGroup);
  assert.equal(missingGroupReceipt.pass, false);
  assert.ok(missingGroupReceipt.failures.includes('requiresHeaded:routePerformance:marker'));

  const missingField = structuredClone(snapshot);
  delete missingField.requiresHeaded.visualStates.fields.appliedLod;
  const missingFieldReceipt = validatePq020CeresTopologySnapshot(missingField);
  assert.equal(missingFieldReceipt.pass, false);
  assert.ok(missingFieldReceipt.failures.includes('requiresHeaded:visualStates.appliedLod:missing'));

  const extraGroup = structuredClone(snapshot);
  extraGroup.requiresHeaded.fabricatedAcceptance = {
    requiresHeaded: true,
    fields: { passed: true },
  };
  assert.equal(validatePq020CeresTopologySnapshot(extraGroup).pass, false);

  const extraField = structuredClone(snapshot);
  extraField.requiresHeaded.routePerformance.fields.fabricatedGpuPass = 16.7;
  assert.equal(validatePq020CeresTopologySnapshot(extraField).pass, false);
});

test('PQ-020 matched baseline is a SIBLING of the pinned structural cost, not a re-pin of it', async () => {
  const receipt = await evaluatePq020CeresTopology();

  assert.equal(receipt.pass, true, receipt.failures.join('\n'));
  // The load-bearing invariant: adding the matched-baseline record must not move the pinned digest.
  assert.equal(receipt.structuralCostDigest, EXPECTED_STRUCTURAL_COST_DIGEST);

  const baseline = receipt.matchedBaseline;
  assert.equal(baseline.schema, 'spaceface.pq020-ceres-matched-baseline.v1');
  assert.ok(baseline.digest);
  assert.notEqual(baseline.digest, receipt.structuralCostDigest);

  // Headless rows carry real numbers …
  assert.equal(baseline.headless.structural.entities, receipt.structuralCost.entities.total);
  assert.equal(baseline.headless.structural.colliders, receipt.structuralCost.colliders);
  assert.equal(baseline.headless.structural.worldSiteEntities, 15);
  assert.ok(baseline.headless.mapLayout.digest);
  assert.equal(baseline.headless.naturalJobCensus.perSeed.length, 3);
  assert.equal(baseline.headless.offscreenRoleMix.perSeed.length, 3);
  assert.ok(baseline.headless.routeLegs.throughCeresItinerary.totalDistanceWu > 0);

  // … and every headed row stays null and marked, because PQ-034 holds those leases.
  for (const group of Object.values(baseline.requiresHeaded)) {
    assert.equal(group.requiresHeaded, true);
    assert.match(group.blockedBy, /PQ-034/);
    for (const value of Object.values(group.fields)) assert.equal(value, null);
  }
});

test('PQ-020 receipt carries the continuation proofs and reports routing honestly', async () => {
  const receipt = await evaluatePq020CeresTopology();

  assert.equal(receipt.pass, true, receipt.failures.join('\n'));
  assert.equal(receipt.naturalJobs.seedsWithIndustrialJob, 3);
  assert.deepEqual(receipt.naturalJobs.heldOutSeeds, [90731, 90737, 90743]);
  assert.equal(receipt.naturalJobs.advancementClaim.claimed, false);
  assert.equal(receipt.offscreenProjection.allStable, true);
  assert.equal(receipt.mechanicalCondition.bound, true);
  assert.equal(receipt.mechanicalCondition.changesObservablePlayerDecision, true);
  assert.equal(receipt.mechanicalCondition.laneDangerConsumer.fires, false);
  assert.equal(receipt.reentryIdempotence.staticContentMaterializesExactlyOnce, true);
  assert.equal(receipt.exactAgreement.allAgree, true);
  // The generic router bypasses Ceres. The receipt must say so rather than imply a through-route.
  assert.equal(receipt.routing.generic.traversesCeres, false);
  assert.match(receipt.routing.generic.verdict, /BYPASSES Ceres/);
});

test('PQ-020 validator fails closed on continuation-proof drift', async () => {
  const snapshot = await buildPq020CeresTopologySnapshot();

  // A fabricated headed row is the exact failure this packet exists to prevent.
  const fabricatedHeaded = structuredClone(snapshot);
  fabricatedHeaded.matchedBaseline.requiresHeaded.frame.fields.p95Ms = 16.7;
  const fabricatedReceipt = validatePq020CeresTopologySnapshot(fabricatedHeaded);
  assert.equal(fabricatedReceipt.pass, false);
  assert.ok(fabricatedReceipt.failures.includes('matchedBaseline:frame.p95Ms:fabricated'));

  // A seed that produced no natural job must fail, not be quietly dropped.
  const noJobs = structuredClone(snapshot);
  noJobs.naturalJobs.perSeed[0].withMetadata.jobKinds = {};
  assert.equal(validatePq020CeresTopologySnapshot(noJobs).pass, false);

  // Claiming lifecycle advancement this harness did not observe must fail.
  const overclaim = structuredClone(snapshot);
  overclaim.naturalJobs.advancementClaim.claimed = true;
  const overclaimReceipt = validatePq020CeresTopologySnapshot(overclaim);
  assert.equal(overclaimReceipt.pass, false);
  assert.ok(overclaimReceipt.failures.includes('naturalJobs:advancement-overclaim'));

  // A mechanical condition that stopped changing anything observable must fail.
  const inertCondition = structuredClone(snapshot);
  inertCondition.mechanicalCondition.changesObservablePlayerDecision = false;
  assert.equal(validatePq020CeresTopologySnapshot(inertCondition).pass, false);

  // Duplicated static content after Continue must fail.
  const duplicated = structuredClone(snapshot);
  duplicated.reentryIdempotence.afterContinue.beaconEntities = 2;
  assert.equal(validatePq020CeresTopologySnapshot(duplicated).pass, false);

  // A coordinate consumer that silently went missing must fail, not pass vacuously.
  const missingConsumer = structuredClone(snapshot);
  missingConsumer.exactAgreement.rows[0].missing = ['courseGlobal'];
  missingConsumer.exactAgreement.allAgree = false;
  assert.equal(validatePq020CeresTopologySnapshot(missingConsumer).pass, false);

  // Cathedral navigation deliberately targets the manifest-authored safe course rather than the
  // wreck centre. The validator must recompute that binding instead of trusting the row's cached
  // mismatch metadata.
  const baselineCathedralRow = snapshot.exactAgreement.rows
    .find((row) => row.id === 'cathedral');
  assert.notDeepEqual(baselineCathedralRow.courseGlobal, baselineCathedralRow.expectedGlobal);
  assert.deepEqual(baselineCathedralRow.courseGlobal, baselineCathedralRow.expectedCourseGlobal);
  assert.equal(baselineCathedralRow.courseLabel, 'Wreck Cathedral');
  assert.equal(baselineCathedralRow.courseArrivalRadius, 48);
  assert.deepEqual(baselineCathedralRow.courseIntent, {
    type: 'poi', reason: 'Wreck Cathedral', waypointKind: 'local', autopilot: true,
  });
  for (const [label, failureLabel, mutate] of [
    ['target', 'courseTarget', (row) => { row.courseGlobal.x += 1; }],
    ['label', 'courseLabel', (row) => { row.courseLabel = 'Unsafe Cathedral centre'; }],
    ['radius', 'courseRadius', (row) => { row.courseArrivalRadius += 1; }],
    ['intent', 'courseIntent', (row) => { row.courseIntent.autopilot = false; }],
  ]) {
    const courseDrift = structuredClone(snapshot);
    const cathedralRow = courseDrift.exactAgreement.rows
      .find((row) => row.id === 'cathedral');
    mutate(cathedralRow);
    const courseDriftReceipt = validatePq020CeresTopologySnapshot(courseDrift);
    assert.equal(courseDriftReceipt.pass, false, `Cathedral course ${label} drift must fail`);
    assert.ok(courseDriftReceipt.failures.some((failure) => (
      failure.startsWith(`exactAgreement:cathedral:${failureLabel}`)
    )), `Cathedral course ${label} drift must identify the recomputed binding`);
  }

  // An itinerary waypoint drifting off its authored anchor must fail.
  const itineraryDrift = structuredClone(snapshot);
  itineraryDrift.routing.throughCeresItinerary.allWaypointsMatchAuthored = false;
  assert.equal(validatePq020CeresTopologySnapshot(itineraryDrift).pass, false);

  // Offscreen projection losing determinism must fail.
  const unstableProjection = structuredClone(snapshot);
  unstableProjection.offscreenProjection.allStable = false;
  assert.equal(validatePq020CeresTopologySnapshot(unstableProjection).pass, false);

  // If the counterfactual arm stopped actually reaching the producer, the A/B would be theatre —
  // the arms would be identical and the census would still look green. That must fail.
  const brokenAb = structuredClone(snapshot);
  brokenAb.naturalJobs.perSeed[0].withoutMetadata.observedIndustriesMining = true;
  const brokenAbReceipt = validatePq020CeresTopologySnapshot(brokenAb);
  assert.equal(brokenAbReceipt.pass, false);
  assert.ok(brokenAbReceipt.failures.some(
    (failure) => failure.includes('counterfactualIndustriesMining'),
  ));

  // Likewise if the WITH arm's metadata never reached the producer.
  const unseenMetadata = structuredClone(snapshot);
  unseenMetadata.naturalJobs.perSeed[0].withMetadata.observedIndustriesMining = false;
  assert.equal(validatePq020CeresTopologySnapshot(unseenMetadata).pass, false);

  // Re-labelling the recomputed projection as a survived-save claim must fail.
  const projectionOverclaim = structuredClone(snapshot);
  projectionOverclaim.reentryIdempotence.offscreenProjectionPersistence.claimed = true;
  const projectionReceipt = validatePq020CeresTopologySnapshot(projectionOverclaim);
  assert.equal(projectionReceipt.pass, false);
  assert.ok(projectionReceipt.failures.includes('reentryIdempotence:projection-persistence-overclaim'));
});
