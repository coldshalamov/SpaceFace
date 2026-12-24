import assert from 'node:assert/strict';
import test from 'node:test';

import {
  LANDMARK_QUEST_SOURCE,
  SHARD_SPHERE_SONG,
  buildLandmarkQuestOffers,
  validateLandmarkQuestOffer,
} from '../src/data/landmarkMissions.js';
import { explorationDiscoveryPlates } from '../src/world/explorationJournal.js';
import { SECTOR_ID, POI_ID, STATION_ID, SIGNAL_ID, sectorDefinition, boot, pulse } from './helpers/phoebeSongScenario.mjs';

test('Echo Shrine and the Shard Sphere share one physical center and expose the existing route', () => {
  const sector = sectorDefinition();
  const station = sector.stations.find((row) => row.id === STATION_ID);
  const poi = sector.pois.find((row) => row.id === POI_ID);
  assert.ok(station && poi);
  assert.deepEqual(poi.pos, station.pos);
  assert.equal(station.repGated, true);
  assert.ok(station.services.includes('missions'));
  assert.equal(poi.name, 'The Shard Sphere');
  assert.equal(poi.scannerSignalKind, 'archive');
  assert.equal(poi.repeatableScannerSignal, true);
  assert.equal(poi.flavorTargetRef, SHARD_SPHERE_SONG.targetRef);
  assert.equal(poi.discoveryPlate.title, 'The Shard Sphere');
});

test('four active scans recover four ordered fragments and preserve progress across Continue', () => {
  const h = boot();
  for (let index = 1; index <= SHARD_SPHERE_SONG.requiredSignalScans; index++) {
    pulse(h, index);
    assert.equal(h.state.signalInvestigation.records[SIGNAL_ID].scanCount, index);
  }
  const fragmentLines = h.spoken.filter((row) => /^SCHISM FRAGMENT/.test(row.text));
  assert.equal(fragmentLines.length, 4);
  assert.deepEqual(fragmentLines.map((row) => row.text.match(/FRAGMENT (\d\/4)/)[1]), ['1/4', '2/4', '3/4', '4/4']);

  const offers = buildLandmarkQuestOffers(h.state, { sectorId: SECTOR_ID });
  assert.equal(offers.length, 1);
  assert.equal(offers[0].id, SHARD_SPHERE_SONG.id);
  assert.equal(validateLandmarkQuestOffer(offers[0]), true);
  assert.equal(offers[0].minRep, 150);

  const restored = boot();
  restored.scanner.deserialize(h.scanner.serialize());
  restored.flavor.deserialize(h.flavor.serialize());
  assert.equal(restored.state.signalInvestigation.records[SIGNAL_ID].scanCount, 4);
  assert.deepEqual(buildLandmarkQuestOffers(restored.state, { sectorId: SECTOR_ID }).map((row) => row.id), [
    SHARD_SPHERE_SONG.id,
  ]);
  pulse(restored, 5);
  assert.equal(restored.spoken.filter((row) => /^SCHISM FRAGMENT/.test(row.text)).length, 0,
    'Continue does not replay already filed fragments');
});

test('the Trusted-Vael board contract gates acceptance and files one durable reconstructed song', () => {
  const h = boot(6910);
  for (let index = 1; index <= SHARD_SPHERE_SONG.requiredSignalScans; index++) pulse(h, index);
  const board = h.state.missions.boards[STATION_ID];
  const offer = board && board.slots.find((row) => row.source === LANDMARK_QUEST_SOURCE
    && row.id === SHARD_SPHERE_SONG.id);
  assert.ok(offer, 'the fourth fragment posts the reconstruction to the ordinary station board');
  assert.equal(h.missions.acceptMission(offer.id), false, 'neutral standing cannot accept a Trusted contract');
  assert.ok(board.slots.some((row) => row.id === offer.id), 'a denied acceptance leaves the offer visible');

  h.state.factions.faction_vael.rep = SHARD_SPHERE_SONG.minRep;
  assert.equal(h.missions.acceptMission(offer.id), true);
  const mission = h.state.missions.active.find((row) => row.sourceOfferId === offer.id);
  assert.ok(mission);
  assert.deepEqual(h.state.nav.waypoint.pos, h.sphere.pos);

  pulse(h, 5);
  assert.equal(h.state.missions.active.includes(mission), false);
  const artifact = h.state.world.discovery[SECTOR_ID].pois[POI_ID].landmarkArtifact;
  assert.equal(artifact.id, SHARD_SPHERE_SONG.artifact.id);
  assert.equal(artifact.sourceRef, SHARD_SPHERE_SONG.targetRef);
  assert.equal(h.events.filter((row) => row.event === 'economy:grantCredits'
    && row.payload.reason === `mission:${mission.id}`).length, 1);
  assert.equal(h.events.filter((row) => row.event === 'mission:completed'
    && row.payload.missionId === mission.id).length, 1);

  const plate = explorationDiscoveryPlates(h.state)
    .find((row) => row.poiId === POI_ID && row.sectorId === SECTOR_ID);
  assert.ok(plate);
  assert.match(plate.body, /Reconstructed Schism Song/);
  assert.match(plate.note, new RegExp(SHARD_SPHERE_SONG.artifact.id));

  const restored = boot(6910);
  restored.world.deserialize(h.world.serialize());
  assert.deepEqual(buildLandmarkQuestOffers(restored.state, { sectorId: SECTOR_ID }), []);
});
