import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { insertAsteroidFieldRock } from '../src/world/asteroidField.js';
import {
  CONTRACT_47A_B0_TAG,
  CONTRACT_47A_SAMPLE_ID,
  missions as missionsProto,
} from '../src/systems/missions.js';
import { CONTRACT_47A_REWARD_CR } from '../src/systems/missionShared.js';

// ad61020c66 "Tow the 47-A sample to Helios": recovery is latching the physical sample
// body beside the marked rock and towing it in — mining the rock mints no cargo sample.
// The Skim (W-BOOKS-0-2) then resolves inline at the Helios dock before the dock step.

function harness(seed = 47) {
  const state = createGameState(seed);
  state.world.currentSectorId = 'sector_helios_prime';
  state.mode = 'flight';
  state.simTime = 10;
  state.playerId = 1;
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40, capMass: 200 };
  state.entities.set(1, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } });
  const asteroid = { id: 2, type: 'asteroid', alive: true, pos: { x: 180, z: -60 }, data: { typeId: 'ast_common_rock', fieldId: 'f_helios_starter', asteroidSlotId: 'fixture-47a-slot' } };
  const station = { id: 3, type: 'station', alive: true, pos: { x: -420, z: 100 }, data: { stationId: 'station_helios', name: 'Helios Station' } };
  state.entities.set(2, asteroid);
  state.entities.set(3, station);
  state.entityList.push(asteroid, station);
  state.onboarding = { active: false, finished: true };
  state.settings.gameplay.tutorialHints = false;

  const bus = createBus();
  const credits = [];
  const rep = [];
  const toasts = [];
  bus.on('economy:grantCredits', (payload) => credits.push(payload));
  bus.on('faction:repDelta', (payload) => rep.push(payload));
  bus.on('toast', (payload) => toasts.push(payload));
  let nextId = 50;
  const helpers = {
    voice: { say: () => true },
    mulberry32: (value) => {
      let a = value >>> 0;
      return () => ((a = (a + 0x6D2B79F5) >>> 0) / 4294967296);
    },
    spawnEntity: (spec) => {
      const ent = { ...spec, id: nextId++, alive: true, vel: spec.vel || { x: 0, z: 0 } };
      state.entities.set(ent.id, ent);
      state.entityList.push(ent);
      return ent;
    },
  };
  const missions = Object.assign({}, missionsProto);
  missions.init({ state, bus, helpers, registry: { get: () => null } });
  missions.newGame();
  return { state, bus, missions, asteroid, station, credits, rep, toasts };
}

function contract(h) {
  return h.state.missions.active.find((mission) => mission.storyTag === CONTRACT_47A_B0_TAG);
}

// The sample body the contract spawns beside the marked rock; latching it as the player
// is the recovery act the tow redesign uses.
function latchSample(h) {
  const body = h.missions.promoteContract47aSample();
  assert.ok(body, 'the sample body materializes');
  h.state.player.tether = { active: true, targetId: body.id };
  h.bus.emit('tether:latched', { targetId: body.id, sourceId: h.state.playerId });
  return body;
}

test('Contract 47-A is received, located, recovered, delivered and settled once', () => {
  const h = harness();
  const mission = contract(h);
  assert.ok(mission, 'new game receives one active 47-A recovery order');
  assert.equal(h.state.ui.trackedMissionId, mission.id);
  assert.equal(h.state.nav.waypoint.label, '47-A sample');
  const body = h.missions.contract47aSampleEntity();
  assert.ok(body, 'the sample body is live at the marked rock');
  assert.deepEqual(h.state.nav.waypoint.pos, body.pos);
  assert.match(h.state.nav.waypoint.reason, /Bring the 47-A sample to/);

  h.bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.equal(h.state.story.beatIndex, 0, 'dock-before-recovery cannot skip the contract');
  assert.ok(contract(h), 'failed delivery remains recoverable');

  // Latching any other rock is not recovery, and mining the unmarked rock mints nothing.
  h.bus.emit('tether:latched', { targetId: h.asteroid.id, sourceId: h.state.playerId });
  assert.notEqual(mission.params.sampleRecovered, true, 'an unmarked rock cannot be the sample');
  h.bus.emit('mining:yield', { commodityId: 'cmdty_ore_iron', qty: 1, minerId: 1, pos: { ...h.asteroid.pos } });
  assert.equal(h.state.player.cargo.items[CONTRACT_47A_SAMPLE_ID], undefined, 'mining cannot mint the assay cargo');

  latchSample(h);
  assert.equal(mission.params.sampleRecovered, true, 'latching the sample body recovers it');
  assert.equal(h.state.player.cargo.items[CONTRACT_47A_SAMPLE_ID], undefined,
    'the sample is the towed body, not cargo');
  assert.match(h.state.nav.waypoint.reason, /Bring the 47-A sample to/);
  assert.equal(h.state.nav.waypoint.stationId, 'station_helios');

  h.bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.equal(h.state.story.beatIndex, 1);
  assert.equal(contract(h), undefined);
  assert.equal(h.credits.filter((row) => row.amount === CONTRACT_47A_REWARD_CR).length, 1, 'canonical story reward lands once');
  assert.ok(h.rep.some((row) => row.factionId === 'faction_scn' && row.delta === 5));
  const receipt = h.state.missions.receipts.find((row) => row.missionId === mission.id);
  assert.equal(receipt.outcome, 'completed');
  assert.equal(receipt.rewardCr, CONTRACT_47A_REWARD_CR);
  assert.ok(h.toasts.some((row) => new RegExp(`Mission complete: Bring back the 47-A sample \\+${CONTRACT_47A_REWARD_CR} cr`).test(row.text)));
  h.bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.equal(h.credits.filter((row) => row.amount === CONTRACT_47A_REWARD_CR).length, 1, 'repeat dock cannot duplicate settlement');
});

test('recovery site fix survives the bound body shelving to its field record', () => {
  const h = harness();
  const mission = contract(h);
  assert.ok(mission, 'new game receives one active 47-A recovery order');
  const site = h.missions.contract47aSampleSite();
  assert.ok(site && site.live === true && site.pos, 'bound body is the live site while materialized');
  assert.deepEqual(site.pos, mission.params.sampleBodyPos);

  // The far-actor regime shelves the bodies: entities removed, durable record takes identity.
  insertAsteroidFieldRock(h.state, {
    id: h.asteroid.id,
    pos: { x: h.asteroid.pos.x, z: h.asteroid.pos.z },
    radius: 8, mass: 400, hull: 100, hullMax: 100,
    data: { ...h.asteroid.data },
  });
  const liveBody = h.missions.contract47aSampleEntity();
  if (liveBody) h.state.entities.delete(liveBody.id);
  h.state.entities.delete(h.asteroid.id);
  h.state.entityList.length = 0;
  assert.equal(h.missions.contract47aSampleEntity(), null, 'live read must not fake a shelved body');

  const shelved = h.missions.contract47aSampleSite();
  assert.ok(shelved && shelved.live === false, 'the recorded fix keeps the site while shelved');
  assert.deepEqual(shelved.pos, mission.params.sampleBodyPos,
    'the display fix is the recorded site, never a substitute body');

  // The seam lesson promotes the durable record back rather than staging a substitute rock.
  const promoted = h.missions.promoteContract47aSample();
  assert.ok(promoted, 'promote re-mints the bound body');
  assert.deepEqual(promoted.pos, mission.params.sampleBodyPos, 'at the recorded site');
  assert.equal(h.missions.contract47aSampleEntity(), promoted, 'the promoted body is the live source again');
});

test('the first visit to Helios before the sample is cut says nothing about a missing sample', () => {
  const h = harness(48);
  h.bus.emit('dock:docked', { stationId: 'station_helios' });
  const mission = contract(h);
  assert.ok(mission, 'the 47-A contract stays active');
  assert.notEqual(mission.params.sampleRecovered, true);
  assert.ok(!h.toasts.some((row) => /sample missing|re-marked/i.test(row.text)),
    'docking before the seam is not a loss');
  // ...and the contract still closes the ordinary way: latch the sample, dock, story moves on.
  latchSample(h);
  h.bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.equal(h.state.story.beatIndex, 1, 'the 47-A delivery completes after an early visit');
});

test('a sample cut loose before the dock can be re-latched and delivered', () => {
  const h = harness(48);
  const body = latchSample(h);
  h.state.player.tether.active = false;
  h.bus.emit('dock:docked', { stationId: 'station_helios' });
  const mission = contract(h);
  assert.ok(mission, 'cutting the sample loose does not dead-end the contract');
  assert.equal(h.state.story.beatIndex, 0, 'dock without the tow aboard does not settle');
  assert.equal(h.credits.length, 0, 'no payment for a sample left behind');

  h.state.player.tether.active = true;
  h.bus.emit('tether:latched', { targetId: body.id, sourceId: h.state.playerId });
  h.bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.equal(h.state.story.beatIndex, 1, 're-latching and docking towing settles the contract');
});
