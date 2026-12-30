import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { STORY_BEATS } from '../src/data/missionsData.js';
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
