import test from 'node:test';
import assert from 'node:assert/strict';
import { installAchievements, resetAchievementsForTests } from '../src/systems/achievements.js';

import { contest } from './helpers/black-line-contest.mjs';

test('shadow latches the player-towed sample and awards a continuous stronger pull', () => {
  const h = contest();
  const tug = h.mission.params.blackLineTug;
  assert.equal(tug.phase, 'pulling');
  const line = h.state.combat.attachments.byId[tug.lineId];
  assert.equal(line.ownerId, h.escort.id);
  assert.equal(line.targetId, h.sample.id);
  assert.equal(h.escort.mass, h.player.mass * 1.4);
  resetAchievementsForTests();
  const ledger = installAchievements({ bus: h.bus, state: h.state, storage: null, shell: null, voice: false });
  const events = []; h.bus.on('tug:won', p => events.push(p));
  h.player.rot = Math.PI; h.escort.rot = Math.PI;
  h.state.simTime = 24; h.owner.update(1/60, h.state);
  assert.equal(tug.phase, 'won');
  assert.equal(line.state, 'broken');
  assert.equal(events.length, 1);
  assert.equal(ledger.isMasteryFeatEarned('tug_won'), true);
  h.state.simTime = 27; h.owner.update(1/60, h.state);
  assert.equal(h.state.entities.has(h.escort.id), false);
  h.owner.update(1/60, h.state);
  assert.equal(h.owner._blackLineEscortId, null);
  ledger.dispose();
});

test('shadow wins when the player does not hold the stronger angle for the whole contest', () => {
  const h = contest();
  const tug = h.mission.params.blackLineTug;
  assert.equal(tug.phase, 'pulling');
  const line = h.state.combat.attachments.byId[tug.lineId];
  const events = []; h.bus.on('tug:lost', p => events.push(p));
  h.player.rot = Math.PI; h.escort.rot = Math.PI;
  h.state.simTime = 14; h.owner.update(1/60, h.state);
  assert.equal(tug.leadingFor, 10);
  h.player.rot = 0; h.escort.rot = 0;
  h.state.simTime = 24; h.owner.update(1/60, h.state);
  assert.equal(tug.phase, 'lost');
  assert.equal(line.state, 'broken');
  assert.equal(events.length, 1);
  h.state.simTime = 27; h.owner.update(1/60, h.state);
  assert.equal(h.state.entities.has(h.escort.id), false);
  h.owner.update(1/60, h.state);
  assert.equal(h.owner._blackLineEscortId, null);
});
