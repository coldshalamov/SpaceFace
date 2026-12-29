import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { ADVENTURE_EPISODES } from '../src/data/adventureEpisodes.js';
import { ADVENTURE_ARENA_WORLD_SITES } from '../src/data/adventureArenaSites.js';
import { adventureFittedRank } from '../src/data/pilotAdventure.js';
import { updateAdventureEpisodes } from '../src/systems/adventureEpisodes.js';
import { addCargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { runSession } from '../src/systems/runSession.js';

const raid = ADVENTURE_EPISODES.find(row => row.id === 'episode_yard_raid');
const rank = s => adventureFittedRank(s.player.pilot, 'gunner_plus_shot');
function clear(h) {
  const { sim, state } = h;
  const site = ADVENTURE_ARENA_WORLD_SITES.find(site => site.siteId === raid.siteId);
  state.world.currentSectorId = raid.sectorId;
  state.entities.get(state.playerId).pos = { ...site.center };
  const tick = () => updateAdventureEpisodes(state, sim.bus, 1 / 60, { spawnEntity: spec => sim.spawn(spec) });
  tick();
  const cast = state.entityList.filter(e => e.data?.episodeId === raid.id);
  assert.ok(cast.length);
  for (const enemy of cast) enemy.alive = false;
  tick();
}

test('a mass or volume ceiling alone cannot defer a pilot rank', () => {
  for (const cargo of [{ capMass: 1, usedMass: 1 }, { capVolume: 1, usedVolume: 1 }]) {
    const owner = Object.create(runSession);
    const receipt = { clearedAt: 0, rankRewarded: false };
    owner.state = { player: { cargo }, missions: { episodes: { [raid.id]: receipt } } };
    const event = { id: raid.id, clearedAt: 0 };
    assert.equal(owner.grantEpisodeRank(event), true);
    assert.equal(owner.grantEpisodeRank(event), false);
    assert.equal(rank(owner.state), 1);
  }
});

test('a packed hold fits the raid rank immediately and keeps one rank and purse across death and Continue', async t => {
  // f736857731 (SAVE-S2) routes slot writes through the campaign file store;
  // a bare checkpointFlight now fails every write with 'Campaign storage unavailable'.
  const h = await campaignFlight(t, [economy, runSession]);
  const { sim, state, save } = h;
  const initial = state.player.credits;
  assert.ok(addCargo(state, 'cmdty_food', 10000) > 0);
  const hold = state.player.cargo;
  assert.ok(hold.slotCount > 0 && hold.slots.length >= hold.slotCount);
  const alerts = [];
  sim.bus.on('toast', p => alerts.push(p.text));
  let replayed = false;
  sim.bus.on('economy:grantCredits', p => {
    if (replayed || p.reason !== 'episode:' + raid.id) return;
    replayed = true;
    sim.bus.emit('episode:cleared', raid);
  });
  clear(h);
  assert.ok(replayed);
  assert.equal(state.player.credits, initial + raid.rewardCr);
  assert.equal(rank(state), 1);
  assert.equal(state.missions.episodes[raid.id].rankRewarded, true);
  assert.ok(!alerts.some(text => /Hold full|Dock anywhere to fit/i.test(text)));
  assert.ok(await save.save('quick'));
  sim.bus.emit('player:death', { entityId: state.playerId });
  assert.ok(await save.load('quick'));
  assert.equal(rank(state), 1);
  const dock = () => sim.bus.emit('dock:docked', { stationId: 'station_helios' });
  dock();
  assert.equal(rank(state), 1);
  // A long-running career ages the public receipt out without losing the claim.
  state.missions.receipts = [];
  assert.ok(await save.save('quick'));
  assert.ok(await save.load('quick'));
  dock();
  sim.bus.emit('episode:cleared', raid);
  assert.equal(rank(state), 1);
  assert.equal(state.player.credits, initial + raid.rewardCr);
});

test('Continue preserves an explicit unpaid legacy rank until dock, without paying the purse again', async t => {
  const h = await campaignFlight(t, [economy, runSession]);
  const { sim, state, save } = h;
  assert.ok(addCargo(state, 'cmdty_food', 10000) > 0);
  const credits = state.player.credits;
  state.missions.episodes = { [raid.id]: { clearedAt: 3, rankRewarded: false, purseClaimed: true } };
  assert.ok(await save.save('deferred'));
  sim.bus.emit('player:death', { entityId: state.playerId });
  assert.ok(await save.load('deferred'));
  assert.equal(rank(state), 0);
  assert.equal(state.missions.episodes[raid.id].rankRewarded, false);
  const alerts = [];
  sim.bus.on('toast', p => alerts.push(p.text));
  const dock = () => sim.bus.emit('dock:docked', { stationId: 'station_helios' });
  dock();
  assert.equal(rank(state), 1);
  assert.equal(state.missions.episodes[raid.id].rankRewarded, true);
  dock();
  sim.bus.emit('episode:cleared', { ...raid, clearedAt: 3 });
  assert.equal(alerts.filter(text => /reward fitted at the berth/.test(text)).length, 1);
  assert.equal(rank(state), 1);
  assert.equal(state.player.credits, credits);
});

test('pre-stamp saves keep an installed rank and a paid purse after the receipt ages out', async t => {
  const h = await campaignFlight(t, [economy, runSession]);
  const { sim, state, save } = h;
  clear(h);
  assert.equal(rank(state), 1);
  const credits = state.player.credits;
  delete state.missions.episodes[raid.id].purseClaimed;
  delete state.missions.episodes[raid.id].rankRewarded;
  state.missions.receipts = [];
  assert.ok(await save.save('old'));
  assert.ok(await save.load('old'));
  sim.bus.emit('episode:cleared', { ...raid, clearedAt: state.missions.episodes[raid.id].clearedAt });
  sim.bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.equal(state.missions.episodes[raid.id].rankRewarded, undefined);
  assert.equal(rank(state), 1);
  assert.equal(state.player.credits, credits);
});
