import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { combat } from '../src/systems/combat.js';
import { economy } from '../src/systems/economy.js';
import { aftermathWrecks, playerWreckMarker } from '../src/systems/aftermathWrecks.js';
import { survivorPod, isPlayerWreckPod } from '../src/systems/survivorPod.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { missions } from '../src/systems/missions.js';
import { save } from '../src/save/saveSystem.js';
import { buildFirstTradeOffer, FIRST_TRADE_CONTRACT_DEST_STATION_ID, FIRST_TRADE_CONTRACT_DEST_SECTOR_ID } from '../src/data/economyContractTemplates.js';
import { addCargo } from '../src/systems/cargo.js';
import { campaignStore } from './helpers/campaignStore.mjs';

function flight(t, { credits = 2000, pods = true } = {}) {
  const storage = new Map();
  globalThis.localStorage = {
    get length() { return storage.size; }, key: i => [...storage.keys()][i] ?? null,
    getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k),
  };
  const sim = createSimulation({ seed: 4242,
    systems: [economy, combat, aftermathWrecks, ...(pods ? [survivorPod] : []), tetherGameplay, missions, save],
    helpers: { combatPhysics: { createAttachment: () => ({ id: 'rope' }), cutAttachment: () => true,
      setAttachmentReel: ({ restLength }) => ({ restLength }) } },
  });
  t.after(() => { sim.dispose(); delete globalThis.localStorage; });
  const { state, bus, registry } = sim;
  const owner = registry.get('missions');
  state.mode = 'flight';
  state.tick = 60;
  state.simTime = 1;
  state.world.currentSectorId = 'sector_helios_prime';
  state.world.activeSector = { stations: [{ stationId: 'station_helios', pos: { x: 320, z: -80 } }] };
  state.onboarding = { active: false, finished: true };
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: { x: 1450, z: 120 } }));
  state.playerId = player.id;
  Object.assign(state.player.cargo, { capVolume: 100, capMass: 100 });
  state.player.credits = credits;
  state.player.insurance.lastStationId = 'station_helios';
  const outcomes = [];
  bus.on('comms:popup', p => { if (p.id === 'wreck_claim') outcomes.push(p.text); });
  const claim = () => state.missions.active.find(m => m.type === 'wreck_recovery');
  const die = () => {
    registry.get('combat').kill(state.entities.get(state.playerId), 9, {
      origin: { kind: 'weapon', id: 'wpn_autocannon_s' },
      packet: { source: { weaponId: 'wpn_autocannon_s' } }, result: { dominantLayer: 'hull' },
    });
    bus.emit('player:recoveryRequested', { source: 'after_action' });
    bus.emit('player:recoveryRequested', { source: 'duplicate' });
    assert.equal(state.entities.get(state.playerId)?.alive, true);
    return claim();
  };
  const step = () => { ++state.tick; state.simTime += 1 / 60; owner.update(1 / 60, state); };
  const pod = () => state.entityList.find(isPlayerWreckPod);
  const rival = () => state.entities.get(claim().targetEntityIds[0]);
  return { sim, state, bus, registry, owner, player, outcomes, claim, die, step, pod, rival };
}

test('a penniless pilot wakes up without debt or an empty claim against later income', t => {
  const f = flight(t, { credits: 0 });
  assert.equal(f.die(), undefined);
  assert.equal(f.state.player.credits, 0);
  f.bus.emit('economy:grantCredits', { amount: 800, reason: 'trade' });
  f.state.simTime += 181;
  f.step();
  assert.equal(f.state.player.credits, 800);
  assert.deepEqual(f.outcomes, []);
});

test('plain berth recovery is still available without a pod service', t => {
  const f = flight(t, { pods: false });
  assert.equal(f.die(), undefined);
  assert.equal(f.state.player.credits, 1500);
});

test('ordinary rope admission and a short live reel recover only the stake, once', t => {
  const f = flight(t);
  const { state, player, registry } = f;
  const job = f.die(), pod = f.pod();
  assert.equal(job.reward_cr, 300);
  assert.equal(job.deadline_s, 181);
  assert.equal(state.player.credits, 1500);
  assert.equal(state.nav.waypoint.missionId, job.id);
  assert.equal(state.nav.waypoint.targetEntityId, pod.id);
  assert.equal(f.rival().maxSpeed, player.maxSpeed * 0.9);
  assert.ok(f.rival().data.intent.moveZ || f.rival().data.intent.moveX);
  assert.equal(playerWreckMarker(state).pos.x, 1450);
  state.simTime += 10; // Fly back from the berth after the broken line's cooldown.
  player.pos.x = pod.pos.x - 48;
  player.pos.z = pod.pos.z;
  state.input = { tetherMode: 'nearest', aimWorld: { ...pod.pos }, aimAngle: 0, aimIntentActive: true,
    pointerScreen: { x: 0, y: 0, active: true },
    actions: { tetherFire: true, tetherCut: false, reelDelta: 0, massline: null } };
  state.player.targetId = pod.id;
  const denied = [];
  f.bus.on('tether:latchDenied', e => denied.push(e.reason));
  registry.get('tetherGameplay').update(1 / 60, state);
  state.input.actions.tetherFire = false;
  assert.deepEqual(denied, []);
  f.step();
  registry.get('tetherGameplay').update(1 / 60, state);
  assert.equal(state.player.tether.targetId, pod.id);
  assert.equal(f.claim(), job, 'latching alone does not recover a pod');
  const reel = registry.get('combat').kernel.attachments.reel(state.player.tether.attachmentId, -2);
  assert.equal(reel.ok, true);
  f.step();
  f.step();
  assert.equal(f.claim(), undefined);
  assert.equal(state.player.credits, 1800);
  assert.match(f.outcomes[0], /300 cr.*returned/);
});

test('salvor reaches the pod first, keeps no new earnings, and the sealed job still pays', t => {
  const f = flight(t, { credits: 20000 });
  const { state, bus, owner } = f;
  Object.assign(state.ui, { docked: true, dockedStationId: 'station_helios' });
  const offer = buildFirstTradeOffer(4242);
  state.missions.boards.station_helios = { slots: [offer] };
  assert.equal(owner.acceptMission(offer.id), true);
  const freight = state.missions.active.find(m => m.sourceOfferId === offer.id);
  owner.trackMission(freight.id);
  const commodity = freight.params.cmdtyId;
  addCargo(state, commodity, 4);
  state.ui.docked = false;
  const before = state.player.credits;
  const claim = f.die();
  assert.equal(claim.reward_cr, 500, 'the fee itself caps the claim');
  assert.equal(state.player.cargo.items[commodity], 10);
  bus.emit('economy:grantCredits', { amount: 750, reason: 'trade' });
  Object.assign(f.rival().pos, f.pod().pos);
  f.step();
  assert.equal(claim.status, 'failed');
  assert.match(f.outcomes[0], /Salvor beat/);
  assert.equal(state.player.credits, before - 500 + 750);
  assert.equal(state.ui.trackedMissionId, freight.id);
  assert.equal(freight.status, 'active');
  state.world.currentSectorId = FIRST_TRADE_CONTRACT_DEST_SECTOR_ID;
  Object.assign(state.ui, { docked: true, dockedStationId: FIRST_TRADE_CONTRACT_DEST_STATION_ID });
  bus.emit('dock:docked', { stationId: FIRST_TRADE_CONTRACT_DEST_STATION_ID });
  assert.equal(freight.status, 'completed');
  assert.equal(state.player.cargo.items[commodity], 2);
});

test('Continue restores one marked pod, the moving rival and the original deadline without another charge', async t => {
  const f = flight(t);
  const job = f.die(), saver = f.registry.get('save');
  f.rival().pos.x += 140;
  const x = f.rival().pos.x;
  f.state.simTime += 32;
  // f736857731 moved saves to per-campaign file storage: provide the shared headless store.
  saver.helpers.saveFileStore = (await campaignStore(t)).store;
  assert.equal(await saver.saveAsync('quick'), true);
  assert.equal(await saver.load('latest'), true);
  f.step();
  assert.equal(f.claim().deadline_s, job.deadline_s);
  assert.equal(f.state.entityList.filter(isPlayerWreckPod).length, 1);
  assert.equal(f.rival().pos.x, x);
  assert.equal(f.state.entityList.filter(e => e.alive && e.data?.wreckClaim === job.id).length, 1);
  assert.equal(f.state.nav.waypoint.targetEntityId, f.pod().id);
  f.state.simTime = job.deadline_s;
  f.step();
  assert.equal(f.claim(), undefined);
  assert.equal(f.state.player.credits, 1500);
  assert.match(f.outcomes[0], /expired/);
});

test('a second death replaces the old pod and claim at the new wreck only', t => {
  const f = flight(t);
  const first = f.die(), old = f.pod();
  f.player.pos.x += 740;
  const nextX = f.player.pos.x;
  const second = f.die();
  assert.equal(first.status, 'failed');
  assert.equal(second.reward_cr, 225);
  assert.equal(f.pod().pos.x, nextX + 6);
  assert.notEqual(f.pod(), old);
  assert.equal(f.state.entityList.filter(isPlayerWreckPod).length, 1);
  assert.equal(f.state.player.credits, 1000);
});
