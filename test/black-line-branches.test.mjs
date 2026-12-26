import test from 'node:test';
import assert from 'node:assert/strict';
import { createDockIntent } from '../src/core/dockIntent.js';
import { STORY_BEATS } from '../src/data/missions.js';
import { missionNavReason } from '../src/systems/missionShared.js';

import { contest } from './helpers/black-line-contest.mjs';

test('winning the physical tug retains the sample and settles full pay at Helios', () => {
  const h = contest();
  const credits = []; h.bus.on('economy:grantCredits', p => credits.push(p));
  h.player.rot = Math.PI; h.escort.rot = Math.PI;
  h.state.simTime = 24; h.owner.update(1/60, h.state);
  assert.equal(h.mission.params.blackLineTug.phase, 'won');
  assert.equal(h.state.entities.has(h.sample.id), true);
  assert.match(missionNavReason(h.mission), /secured/);
  h.bus.emit('dock:docked', createDockIntent(h.state, { stationId: 'station_helios' }, h.player));
  assert.equal(h.mission.status, 'completed');
  assert.equal(h.state.story.beatIndex, 1);
  assert.equal(credits.find(p => p.reason === `mission:${h.mission.id}`)?.amount, STORY_BEATS[0].reward.credits);
});

test('losing the physical tug takes the sample and settles 60 percent while opening the lead', () => {
  const h = contest();
  const credits = []; h.bus.on('economy:grantCredits', p => credits.push(p));
  h.player.rot = 0; h.escort.rot = 0;
  h.state.simTime = 24; h.owner.update(1/60, h.state);
  assert.equal(h.mission.params.blackLineTug.phase, 'lost');
  assert.equal(h.state.entities.has(h.sample.id), false);
  assert.match(missionNavReason(h.mission), /trail/);
  h.owner.update(1/60, h.state);
  assert.match(h.state.nav.waypoint.reason, /trail/);
  assert.equal(h.owner._resolveContract47aSampleSource(h.mission), null);
  h.bus.emit('dock:docked', createDockIntent(h.state, { stationId: 'station_helios' }, h.player));
  assert.equal(h.mission.status, 'completed');
  assert.equal(h.state.story.beatIndex, 1);
  assert.equal(credits.find(p => p.reason === `mission:${h.mission.id}`)?.amount, Math.round(STORY_BEATS[0].reward.credits * 0.6));
});


test('docking with the sample during a live tug wins and releases the black ship', () => {
  const h = contest();
  const tug = h.mission.params.blackLineTug;
  assert.equal(tug.phase, 'pulling');
  const line = h.state.combat.attachments.byId[tug.lineId];
  assert.equal(line.state, 'active');
  const wins = [], credits = [];
  h.bus.on('tug:won', p => wins.push(p));
  h.bus.on('economy:grantCredits', p => credits.push(p));
  h.bus.emit('dock:docked', createDockIntent(h.state, { stationId: 'station_helios' }, h.player));
  assert.equal(tug.phase, 'won');
  assert.notEqual(line.state, 'active');
  assert.deepEqual(wins, [{ missionId: h.mission.id, playerId: h.player.id, escortId: h.escort.id, targetId: h.sample.id }]);
  assert.equal(h.state.story.flags.contract_47a_tug_outcome, 'won');
  assert.equal(h.mission.status, 'completed');
  assert.equal(h.state.story.beatIndex, 1);
  assert.equal(credits.find(p => p.reason === `mission:${h.mission.id}`)?.amount, STORY_BEATS[0].reward.credits);
  assert.equal(h.state.entities.has(h.escort.id), false);
});
