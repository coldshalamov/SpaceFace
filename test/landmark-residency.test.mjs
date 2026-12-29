import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import * as quests from '../src/data/landmarkMissions.js';
import { missions } from '../src/systems/missions.js';
import { scanner } from '../src/systems/scanner.js';
import { world } from '../src/systems/world.js';

const landmarks = new Set(Object.values(quests).filter(q => q?.poiId));
for (const q of landmarks) {
  test(q.poiLabel + ' guides and files only at the live landmark after real sector entry', t => {
    const sim = createSimulation({ seed: 741, systems: [world, missions, scanner], updateOrder: [] });
    t.after(() => sim.dispose());
    const { state, bus, registry } = sim;
    const owner = registry.get('world'), jobs = registry.get('missions');
    state.mode = 'flight';
    state.simTime = 15;
    state.factions[q.factionId] = { ...state.factions[q.factionId], rep: 400 };
    if (q.requiredSurveyedHulls) {
      // The seventeen named hulls were filed in an earlier visit.
      state.v2Flavor = { presentedReceipts:
        Array.from({ length: q.requiredSurveyedHulls }, (_, i) => 'quiessence:hull:' + (i + 1)) };
    }
    owner.enterSector(q.sectorId);
    const w = state.world, active = w.activeSector;
    assert.equal(w.currentSectorId, q.sectorId);
    assert.ok(active === w.sectorContents[q.sectorId]);
    const row = active.pois.find(poi => poi.poiId === q.poiId);
    const target = jobs._livePoiEntity(q.sectorId, q.poiId);
    assert.equal(target?.id, row.id);
    const pilot = sim.spawn({ type: 'ship', team: 0, flags: {}, radius: 10, hull: 100, hullMax: 100,
      pos: { x: target.pos.x - 178, z: target.pos.z }, vel: { x: 0, z: 0 }, data: {} });
    state.playerId = pilot.id;
    function scan(distance) {
      state.simTime += 10;
      pilot.pos.x = target.pos.x - distance;
      registry.get('scanner')._pulse(state, pilot, state.simTime);
      bus.flush();
    }
    owner._tickPOIScan(state);
    const signalId = 'signal:poi:' + q.poiId;
    const reader = registry.get('scanner');
    if (q.requiresPhysicalInvestigation) {
      scan(490);
      pilot.pos.z = target.pos.z - 470;
      scan(0);
      pilot.pos.z = target.pos.z;
      scan(-460);
      assert.ok(w.discovery[q.sectorId].pois[q.poiId].triangulated);
    }
    for (let i = 0; i < (q.requiredSignalScans || 1); i++) scan(110);
    if (target.data?.manualInvestigation) assert.ok(reader._investigateSignal({ signalId }));
    if (q.requiresPhysicalInvestigation) assert.ok(reader._trackSignal({ signalId }));
    reader._updateTrackedSignal(state);
    jobs._reconcileLandmarkQuestOffers({ sectorId: q.sectorId });
    bus.flush();
    const entry = w.discovery[q.sectorId].pois[q.poiId];
    assert.ok(entry.identified);
    assert.equal(entry.landmarkArtifact, undefined);
    assert.equal(quests.activeLandmarkProbe(state.missions.active, q.sectorId, q.poiId), null);
    const ledger = q === quests.EUNOMIA_LICENSED_PLATE;
    const lastPulse = () => state.signalInvestigation.records?.[signalId]?.lastScanAt;
    if (ledger) assert.equal(lastPulse(), undefined, 'identifying a plate alone does not equip a survey');
    assert.ok(jobs.acceptMission(q.id));
    // Rehydrate the actual mission section, including the saved office
    // number, before asking the scanner to identify the active survey.
    jobs.deserialize(JSON.parse(JSON.stringify(jobs.serialize())));
    bus.emit('save:loaded', { slot: 'test' });
    bus.flush();
    const job = state.missions.active.find(m => m.params?.landmarkProbe?.poiId === q.poiId);
    assert.equal(job?.sourceOfferId, q.id);
    assert.equal(quests.activeLandmarkProbe([job], q.sectorId, q.poiId)?.targetRef, q.targetRef);
    assert.equal(quests.activeLandmarkProbe([job], q.sectorId, 'unrelated'), null);
    assert.equal(quests.activeLandmarkProbe([{ ...job, status: 'failed' }], q.sectorId, q.poiId), null);
    const marker = jobs._missionWaypoint(job);
    assert.deepEqual(marker.pos, { x: target.pos.x, z: target.pos.z });
    assert.equal(marker.presentationEntityId, row.id);
    const other = q.sectorId === 'sector_helios_prime' ? 'sector_sedna_dark' : 'sector_helios_prime';
    assert.equal(quests.activeLandmarkProbe([job], other, q.poiId), null);
    assert.equal(jobs._livePoiEntity(other, q.poiId), null);
    w.activeSector = { ...active };
    assert.equal(jobs._missionWaypoint(job).presentationEntityId, null);
    if (ledger) {
      scan(178);
      assert.equal(lastPulse(), undefined, 'a copied bag cannot host the probe');
    }
    w.activeSector.id = q.sectorId;
    assert.equal(jobs._livePoiEntity(q.sectorId, q.poiId), null);
    w.activeSector.id = other;
    assert.equal(jobs._livePoiEntity(q.sectorId, q.poiId), null);
    w.activeSector = active;
    w.currentSectorId = other;
    assert.equal(jobs._livePoiEntity(q.sectorId, q.poiId), null);
    w.currentSectorId = q.sectorId;
    const grants = [];
    let shown = [];
    bus.on('signal:scanResults', e => { shown = e.signals.map(s => s.id); });
    bus.on('economy:grantCredits', e => { if (e.reason === 'mission:' + job.id) grants.push(e.amount); });
    scan(321);
    assert.equal(entry.landmarkArtifact, undefined);
    assert.deepEqual(grants, []);
    if (ledger) assert.equal(lastPulse(), undefined, 'the hired receiver only responds at close range');
    if (q.requiredSurveyedHulls) {
      sim.spawn({ type: 'ship', team: 0, radius: 5, hull: 80, hullMax: 80, vel: { x: 0, z: 0 },
        pos: { x: target.pos.x - 155, z: target.pos.z }, data: { scannerSignalKind: 'distress' } });
    }
    scan(178);
    assert.ok(shown.includes(signalId) && shown.length <= 6, 'the probe fits in the six live returns');
    if (q.requiredSurveyedHulls) {
      assert.equal(shown.length, 6);
      assert.equal(state.signalInvestigation.records[shown[0]].sourceKind, 'distress');
    }
    assert.equal(entry.landmarkArtifact?.id, q.artifact.id);
    assert.equal(entry.landmarkArtifact.sourceRef, target.data.flavorTargetRef || q.targetRef);
    assert.equal(quests.activeLandmarkProbe(state.missions.active, q.sectorId, q.poiId), null);
    assert.deepEqual(quests.buildLandmarkQuestOffers(state, { poiId: q.poiId }), []);
    assert.deepEqual(grants, q.rewardCr ? [q.rewardCr] : []);
    const filed = entry.landmarkArtifact.returnedAt;
    if (ledger) assert.equal(lastPulse(), filed);
    scan(178);
    if (ledger) assert.equal(lastPulse(), filed, 'the special signal stops when the job closes');
    assert.equal(entry.landmarkArtifact.returnedAt, filed);
    assert.deepEqual(grants, q.rewardCr ? [q.rewardCr] : []);
  });
}

test('only the accepted office and matching artifact can translate a local catalogue number', () => {
  for (const q of [quests.PROTEUS_WELL_SOUNDING, quests.KEPLER_SURPLUS_MOVE]) {
    const probe = { ...q, questId: q.id, signalKind: 'archive' };
    assert.ok(quests.landmarkRecoveryRef(probe) !== q.targetRef);
    for (const bad of [{ poiId: 'elsewhere' }, { sectorId: null }, { questId: 'wrong' }, { artifact: {} }]) {
      assert.equal(quests.landmarkRecoveryRef({ ...probe, ...bad }), q.targetRef);
    }
  }
});
