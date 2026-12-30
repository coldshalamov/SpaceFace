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
