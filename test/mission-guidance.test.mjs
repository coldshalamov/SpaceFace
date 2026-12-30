import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { REPEATABLE_CAREER_CONTRACTS } from '../src/data/careerContracts.js';
import { POST_ENDING_REPLAY_CHAINS } from '../src/data/postEndingReplayChains.js';
import { STORY_BEATS } from '../src/data/missionsData.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { generateDrillField, resolveBoreLayout, tileIndex } from '../src/systems/drillFieldModel.js';
import { surveySitesFor } from '../src/missions/surveySites.js';
import { missions as missionsProto } from '../src/systems/missions.js';
import { storyActionForBeat } from '../src/ui/screens/missionLog.js';

function harness(sectorId = 'sector_tethys_junction') {
  const state = createGameState(473);
  state.mode = 'flight';
  state.simTime = 40;
  state.playerId = 1;
  state.settings.gameplay.tutorialHints = false;
  state.onboarding = { active: false, finished: true };
  state.world.currentSectorId = sectorId;
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  state.entities.set(1, player);
  const bus = createBus();
  const missions = Object.assign({}, missionsProto);
  missions.init({
    state,
    bus,
    helpers: { hash32, mulberry32, voice: { say: () => true } },
    registry: { get: () => null },
  });
  missions.newGame();
  state.missions.active = [];
  state.ui.trackedMissionId = null;
  state.nav.waypoint = null;
  return { state, bus, missions, player };
}

test('Book 3: the Journal and the marker name the next posted job and its desk', () => {
  const h = harness();
  h.state.story.beatIndex = 3;
  h.missions._syncCampaignSidecarAfterAdvance();
  const progress = h.state.story.campaign47a.stepProgress;
  for (const [completed, title] of [
    [[], 'Tow the slag core'],
    [['delivery'], 'Feed the Maw'],
    [['delivery', 'feed_the_maw'], 'The Foreman'],
  ]) {
    progress['3'] = { ...progress['3'], completed };
    const card = storyActionForBeat(STORY_BEATS[3], h.state);
    const mark = h.missions._storyWaypointForBeat(STORY_BEATS[3]);
    assert.equal(card.title, title);
    assert.match(card.body, /^Take it at Tethys/);
    assert.equal(card.mapAction.stationId, 'station_tethys');
    assert.equal(mark.label, title);
    assert.equal(mark.stationId, 'station_tethys');
    assert.equal(mark.sectorId, 'sector_tethys_junction');
  }
});

test('Book 0 fallbacks ask for the towed sample, not for mining a passing rock', () => {
  const h = harness('sector_helios_prime');
  h.state.entityList.push({ id: 9, type: 'asteroid', alive: true, pos: { x: 50, z: 0 }, data: {} });
  const card = storyActionForBeat(STORY_BEATS[0], h.state);
  const mark = h.missions._storyWaypointForBeat(STORY_BEATS[0]);
  assert.match(card.body, /Rope the sample/);
  assert.match(mark.reason, /Rope the sample/);
  assert.equal(mark.pos, undefined, 'no stray rock is marked as the story objective');
});

function rock(h, id, typeId, x, z, oreHP = 100) {
  const entity = { id, type: 'asteroid', alive: true, pos: { x, z }, radius: 10, mass: 100, data: { typeId, oreHP } };
  h.state.entities.set(id, entity);
  h.state.entityList.push(entity);
  return entity;
}

function mine(h, params = {}, destSectorId = 'sector_ceres_belt') {
  const m = { id: 'm_ore', type: 'mining_quota', status: 'active', title: 'Mine 8 Iron Ore',
    destStationId: 'station_ceres', destSectorId, objectiveProgress: 0, objectiveTarget: 8,
    params: { cmdtyId: 'cmdty_ore_iron', qty: 8, ...params } };
  h.state.missions.active = [m];
  h.state.ui.trackedMissionId = m.id;
  h.missions._refreshTrackedMissionNav(m);
  return m;
}

test('a mining quota marks a rock that holds its ore, names the ore, and stays on it', () => {
  const h = harness('sector_ceres_belt');
  rock(h, 20, 'ast_icy', 40, 0);
  const near = rock(h, 21, 'ast_metallic', 300, 0);
  const far = rock(h, 22, 'ast_metallic', 0, 700);
  const m = mine(h);
  assert.deepEqual(h.state.nav.waypoint.pos, { x: 300, z: 0 });
  assert.equal(h.state.nav.waypoint.label, 'Iron Ore');
  assert.equal(h.state.nav.waypoint.stationId, null);

  h.player.pos = { x: 0, z: 650 };
  h.missions._refreshTrackedMissionNav(m);
  assert.deepEqual(h.state.nav.waypoint.pos, near.pos, 'flying past another rock does not move the mark');

  h.bus.emit('asteroid:destroyed', { id: near.id }); // sent while the body still reads alive
  assert.deepEqual(h.state.nav.waypoint.pos, far.pos, 'a broken rock hands the mark on at once');

  near.alive = false;
  far.data.oreHP = 0;
  h.missions._refreshTrackedMissionNav(m);
  assert.notDeepEqual(h.state.nav.waypoint.pos, far.pos);
  assert.match(h.state.nav.waypoint.reason, /Look for Iron Ore/);
});

test('an ore found only in a rock\'s heart marks a rock to drill, and every authored quota has one', () => {
  const h = harness('sector_charon_expanse');
  rock(h, 20, 'ast_metallic', 40, 0);
  // The heart's ores are drawn by lot. Find two rocks that drew stellarite and one that did not.
  const cellsOf = (id) => generateDrillField(id, resolveBoreLayout({ typeId: 'ast_rare_exotic' }))
    .flatMap((column, col) => column.flatMap((tile, row) => (tile.ore === 'cmdty_ore_einsteinium' ? [tileIndex(col, row)] : [])));
  const ids = Array.from({ length: 40 }, (_, i) => i + 21);
  const [first, second] = ids.filter((id) => cellsOf(id).length);
  rock(h, ids.find((id) => !cellsOf(id).length), 'ast_rare_exotic', 100, 0);
  const exotic = rock(h, first, 'ast_rare_exotic', 300, 0);
  const next = rock(h, second, 'ast_rare_exotic', 900, 0);
  mine(h, { cmdtyId: 'cmdty_ore_einsteinium' }, 'sector_charon_expanse');
  assert.deepEqual(h.state.nav.waypoint.pos, exotic.pos, 'the nearer rock has none in it');
  assert.equal(h.state.nav.waypoint.reason, 'Drill into this rock for Stellarite Ore');
  exotic.data.drillCleared = cellsOf(first);
  h.bus.emit('drill:end', { asteroidId: first });
  assert.deepEqual(h.state.nav.waypoint.pos, next.pos, 'a rock dug out by the rover hands the mark on');

  const quotas = [...REPEATABLE_CAREER_CONTRACTS.flatMap((row) => row.stages),
    ...POST_ENDING_REPLAY_CHAINS.flatMap((row) => row.branches.flatMap((branch) => [branch.mission, branch.finale]))]
    .filter((stage) => stage.type === 'mining_quota');
  assert.ok(quotas.length >= 4);
  for (const stage of quotas) {
    const empty = harness(stage.destSectorId);
    mine(empty, stage.params, stage.destSectorId);
    assert.ok(empty.state.nav.waypoint.pos, `${stage.id}: a field holds this ore`);
  }
});

test('with no matching rock here, a mining quota points at the sector that posted it', () => {
  const h = harness('sector_tethys_junction');
  rock(h, 20, 'ast_icy', 40, 0);
  mine(h);
  assert.equal(h.state.nav.waypoint.sectorId, 'sector_ceres_belt');
  assert.equal(h.state.nav.waypoint.pos ?? null, null, 'no coordinates from another sector');
  assert.match(h.state.nav.waypoint.reason, /Fly to Ceres/);

  rock(h, 21, 'ast_metallic', 90, 0);
  h.missions._refreshTrackedMissionNav(h.state.missions.active[0]);
  assert.equal(h.state.nav.waypoint.sectorId, 'sector_tethys_junction', 'ore cut here counts, so a rock here wins');
});

test('the origin survey marks a seam with its sample ore, in its own sector only', () => {
  const h = harness('sector_tethys_junction');
  rock(h, 21, 'ast_metallic', 90, 0);
  const m = mine(h);
  Object.assign(m, { type: 'recon_scan',
    params: { originSurveySample: true, scanTargets: 1, sampleCmdtyId: 'cmdty_ore_iron', sampleQty: 3 } });
  h.missions._refreshTrackedMissionNav(m);
  assert.equal(h.state.nav.waypoint.sectorId, 'sector_ceres_belt');
  h.state.world.currentSectorId = 'sector_ceres_belt';
  h.missions._refreshTrackedMissionNav(m);
  assert.deepEqual(h.state.nav.waypoint.pos, { x: 90, z: 0 });
  assert.match(h.state.nav.waypoint.reason, /Scan this field/);
});

const TETHYS = 'sector_tethys_junction';

function accept(h, offer) {
  const m = h.missions._instanceFromOffer({ id: 'mo_survey', type: 'recon_scan', stationId: 'station_tethys',
    destStationId: 'station_tethys', destSectorId: TETHYS, title: 'Survey', reward_cr: 0, ...offer });
  h.state.missions.active = [m];
  h.state.ui.trackedMissionId = m.id;
  h.missions._refreshTrackedMissionNav(m);
  return m;
}

function pulse(h) {
  h.bus.emit('scan:completed', { targetId: null, sectorId: h.state.world.currentSectorId, found: {}, signalCount: 0 });
}

test('a survey job sends the player to real named places and reads each one once', () => {
  const h = harness(TETHYS);
  let finished = 0;
  h.bus.on('mission:completed', () => { finished += 1; });
  const m = accept(h, { params: { scanTargets: 3 } });
  const sites = m.params.surveySites;
  const names = SECTORS.find((row) => row.id === TETHYS).pois.map((poi) => poi.name);
  assert.equal(new Set(sites.map((site) => site.name)).size, 3);
  for (const site of sites) assert.ok(names.includes(site.name), site.name);

  h.player.pos = { x: sites[0].pos.x + 5000, z: sites[0].pos.z };
  pulse(h);
  assert.equal(m.objectiveProgress, 0, 'a pulse in empty space reads nothing');
  assert.equal(h.state.nav.waypoint.label, sites[0].name);
  assert.deepEqual(h.state.nav.waypoint.pos, sites[0].pos);
  assert.match(h.state.nav.waypoint.reason, /^Scan .+ from within \d+ m \(1 of 3\)$/);

  h.player.pos = { ...sites[0].pos };
  pulse(h);
  pulse(h);
  assert.equal(m.objectiveProgress, 1, 'the same place does not count twice');
  assert.equal(h.state.nav.waypoint.label, sites[1].name, 'the marker moves on');

  // A saved job carries its places and what it has read.
  h.missions.deserialize(JSON.parse(JSON.stringify(h.missions.serialize())));
  const [loaded] = h.state.missions.active;
  assert.notEqual(loaded, m);
  assert.deepEqual(loaded.params.surveySites, m.params.surveySites);
  for (const site of [...loaded.params.surveySites].slice(1)) {
    h.player.pos = { ...site.pos };
    pulse(h);
  }
  assert.equal(loaded.objectiveProgress, 3);
  assert.equal(finished, 1);
});

test('a survey job accepted before it had places still finishes on pulses', () => {
  const h = harness(TETHYS);
  const m = accept(h, { params: { scanTargets: 2 } });
  delete m.params.surveySites;
  pulse(h);
  pulse(h);
  assert.equal(m.objectiveProgress, 2);
});

test('every sector gives the largest board survey places that have a body in the world', () => {
  for (const sector of SECTORS) {
    for (let draw = 0; draw < 12; draw += 1) {
      const sites = surveySitesFor(473, { id: `mo_${draw}`, type: 'recon_scan', destSectorId: sector.id, params: { scanTargets: 3 } });
      const bodies = sites.map((site) => sector.pois.find((poi) => poi.name === site.name));
      assert.ok(bodies.every((poi) => poi.landmarkGlb && !poi.hidden), sector.id);
      assert.equal(new Set(bodies).size, sector.id === 'sector_the_bolus' ? 2 : 3, sector.id);
      assert.equal(sites.reduce((sum, site) => sum + site.reads, 0), 3, sector.id);
    }
  }
});

test('surveys about fields, one creature site or one wreck use those places', () => {
  const gas = surveySitesFor(1, { id: 'a', type: 'recon_scan', destSectorId: 'sector_veil_nebula',
    params: { scanTargets: 5, surveyFields: true } });
  assert.equal(gas.length, 5);
  const field = SECTORS.find((row) => row.id === 'sector_veil_nebula').fields[0];
  const centre = sectorLocalToGlobalForSector(field.center, 'sector_veil_nebula');
  for (const site of gas) assert.ok(Math.hypot(site.pos.x - centre.x, site.pos.z - centre.z) < field.clusterRadius);

  const ecology = surveySitesFor(1, { id: 'b', type: 'recon_scan', source: 'ecology', destSectorId: 'sector_charon_expanse',
    title: 'The Organizing Pulse', params: { scanTargets: 2, wreckPos: { x: 800, z: 2400 }, ecologyPoiId: 'poi_charon_hull_garden' } });
  assert.deepEqual(ecology.map((site) => [site.reads, site.pos]),
    [[2, sectorLocalToGlobalForSector({ x: 800, z: 2400 }, 'sector_charon_expanse')]]);

  const coils = surveySitesFor(1, { id: 'c', type: 'recon_scan', source: 'uniqueWreck', wreckId: 'wreck_lanebreaker_pale_coil',
    destSectorId: 'sector_phoebe_echo', params: { scanTargets: 1 } });
  assert.equal(coils[0].name, 'Lanebreaker Pale-Coil bearing');
});

test('jobs aimed at one signal or one wreck mark that signal or bearing', () => {
  const h = harness(TETHYS);
  accept(h, { params: { scanTargets: 1, poiSignalFollowup: { targetLabel: 'Linked derelict', targetType: 'wreck',
    targetPos: { x: 40, z: 70 }, destSectorId: TETHYS } } });
  assert.equal(h.state.nav.waypoint.label, 'Linked derelict');
  assert.deepEqual(h.state.nav.waypoint.pos, { x: 40, z: 70 });

  h.state.player.uniqueWrecks = { bearings: { wreck_isc_double_entry: { sectorId: TETHYS, phase: 'rumored',
    bearingCenter: { x: 900, z: -300 } } } };
  const m = accept(h, { params: { scanTargets: 3, setPieceObjective: 'witness_compare_aliases', wreckId: 'wreck_isc_double_entry' } });
  assert.equal(m.params.surveySites, undefined, 'only the wreck itself finishes this job');
  assert.deepEqual(h.state.nav.waypoint.pos, { x: 900, z: -300 });
});
