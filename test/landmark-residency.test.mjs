import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import {
  CAVED_SHAFT_PROBE, METRONOME_OFFBEAT_WINDOW, RINGWORLD_GRID_READING,
} from '../src/data/landmarkMissions.js';
import { missions } from '../src/systems/missions.js';
import { scanner } from '../src/systems/scanner.js';
import { world } from '../src/systems/world.js';

for (const q of [CAVED_SHAFT_PROBE, METRONOME_OFFBEAT_WINDOW, RINGWORLD_GRID_READING]) {
  test(q.poiLabel + ' guides and files only at the live landmark after real sector entry', t => {
    const sim = createSimulation({ seed: 741, systems: [world, missions, scanner], updateOrder: [] });
    t.after(() => sim.dispose());
    const { state, bus, registry } = sim;
    const owner = registry.get('world'), jobs = registry.get('missions');
    state.mode = 'flight';
    state.simTime = 15;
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
    bus.flush();
    const entry = w.discovery[q.sectorId].pois[q.poiId];
    assert.ok(entry.identified);
    assert.ok(jobs.acceptMission(q.id));
    const job = state.missions.active.find(m => m.params?.landmarkProbe?.poiId === q.poiId);
    const marker = jobs._missionWaypoint(job);
    assert.deepEqual(marker.pos, { x: target.pos.x, z: target.pos.z });
    assert.equal(marker.presentationEntityId, row.id);
    assert.equal(jobs._livePoiEntity('sector_helios_prime', q.poiId), null);
    w.activeSector = { ...active };
    assert.equal(jobs._missionWaypoint(job).presentationEntityId, null);
    w.activeSector.id = q.sectorId;
    assert.equal(jobs._livePoiEntity(q.sectorId, q.poiId), null);
    w.activeSector.id = 'sector_helios_prime';
    assert.equal(jobs._livePoiEntity(q.sectorId, q.poiId), null);
    w.activeSector = active;
    w.currentSectorId = 'sector_helios_prime';
    assert.equal(jobs._livePoiEntity(q.sectorId, q.poiId), null);
    w.currentSectorId = q.sectorId;
    const grants = [];
    bus.on('economy:grantCredits', e => { if (e.reason === 'mission:' + job.id) grants.push(e.amount); });
    scan(321);
    assert.equal(entry.landmarkArtifact, undefined);
    assert.deepEqual(grants, []);
    scan(178);
    assert.equal(entry.landmarkArtifact?.id, q.artifact.id);
    assert.deepEqual(grants, [q.rewardCr]);
    const filed = entry.landmarkArtifact.returnedAt;
    scan(178);
    assert.equal(entry.landmarkArtifact.returnedAt, filed);
    assert.deepEqual(grants, [q.rewardCr]);
  });
}
