// A raider that attacked the pilot and then runs is still the pilot's to shoot: it pays, and nobody
// charges them for it. One that yielded, or never fired, is protected. The target panel, the first
// hit, the law and the purse all have to give the same answer.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { orderRun, settleFight } from '../src/ai/breakOff.js';
import { makeEnemySpawnSpec, combat } from '../src/systems/combat.js';
import { createImpactHit } from '../src/combat/damage.js';
import { heat } from '../src/systems/heat.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { lootShards } from '../src/systems/lootShards.js';
import { contactStateWord, isFairGame } from '../src/systems/scannerReadModel.js';

const SECTOR = 'sector_helios_prime';

function boot() {
  const sim = createSimulation({ seed: 611, systems: [lawSecurity, combat, heat, lootShards] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.player.heat = 0;
  state.world.currentSectorId = SECTOR;
  state.world.sectors = { ...state.world.sectors, [SECTOR]: { id: SECTOR, factionId: 'faction_scn', security: 0.9, tier: 0 } };
  const player = sim.spawn({
    type: 'ship', team: 0, factionId: 'faction_free', pos: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 8,
  });
  state.playerId = player.id;
  // Somebody has to see a crime for it to be one.
  const witness = sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_scn', pos: { x: 120, z: 60 }, hull: 80, hullMax: 80, radius: 8,
    data: { ai: { lawful: true } },
  });
  const paid = [], charges = [], unprovoked = [];
  bus.on('economy:grantCredits', (p) => paid.push(p.amount));
  bus.on('law:reportIncidentReceipt', (p) => charges.push(p.kind));
  bus.on('heat:changed', (p) => { if (/unprovoked/.test(String(p.reason))) unprovoked.push(p.reason); });
  const hit = (attacker, target, damage) => sim.registry.get('combat').onHit(createImpactHit({
    targetId: target.id, ownerId: attacker.id, damage, damageType: 'kinetic',
    pos: { ...target.pos }, weaponId: 'wpn_pulse_laser_s',
  }));
  // An ambient raider in safe space: nothing about it reads hostile until it does something.
  const raider = sim.spawn(makeEnemySpawnSpec('wasp_swarmer', 1, { x: 80, z: 0 }, { startedTick: 0 }));
  raider.data.ai.spawnContext = 'ambient';
  raider.data.ai.encounterId = 'enc_test';
  state.encounterDirector = { ...state.encounterDirector, live: { enc_test: { id: 'enc_test', phase: 'conflict', roles: {} } } };
  const run = () => { orderRun(raider, state, { x: 1, z: 0 }, { reason: 'test', leashRadius: 1800 }); raider.data.ai.fsm = 'flee'; };
  const word = () => contactStateWord(raider, 0, state);
  const fair = () => isFairGame(raider, 0, state);
  return { sim, state, player, witness, raider, hit, run, word, fair, paid, charges, unprovoked };
}

test('a raider that shot the pilot and runs reads FLEEING, pays, and is no crime', () => {
  const t = boot();
  t.hit(t.raider, t.player, 2);
  t.run();
  assert.equal(t.fair(), true);
  assert.equal(t.word(), 'FLEEING');
  t.hit(t.player, t.raider, 1);
  t.hit(t.player, t.raider, 9999);
  assert.equal(t.raider.alive, false);
  assert.ok(t.paid.some((cr) => cr > 0), 'the kill pays');
  assert.deepEqual(t.charges.filter((kind) => kind !== 'lawful_force'), []);
  assert.deepEqual(t.unprovoked, []);
  assert.equal(t.state.player.heat, 0);
  t.sim.dispose();
});

test('a raider that never fired on anyone reads WITHDRAWN, pays nothing, and is a crime', () => {
  const t = boot();
  t.run();
  assert.equal(t.fair(), false);
  assert.equal(t.word(), 'WITHDRAWN');
  t.hit(t.player, t.raider, 9999);
  assert.equal(t.raider.alive, false);
  assert.deepEqual(t.paid.filter((cr) => cr > 0), [], 'no bounty for a murder');
  assert.ok(t.state.player.heat > 0, 'the law charges it');
  t.sim.dispose();
});

test('a raider that yields is protected, even if the pilot hit it during the fight', () => {
  const t = boot();
  t.hit(t.raider, t.player, 2);
  t.run();
  t.hit(t.player, t.raider, 1);
  t.raider.data.ai.fsm = 'surrender';
  settleFight(t.raider.data.ai, t.state.simTime);
  assert.equal(t.fair(), false);
  assert.equal(t.word(), 'SURRENDERED');
  // A bolt already in the air when it yielded is still part of the fight.
  t.hit(t.player, t.raider, 1);
  assert.equal(t.state.player.heat, 0);
  t.state.simTime += 2;
  t.hit(t.player, t.raider, 9999);
  assert.equal(t.raider.alive, false);
  assert.deepEqual(t.paid.filter((cr) => cr > 0), []);
  assert.ok(t.state.player.heat > 0);
  t.sim.dispose();
});

test('a raider stays fair game only until its encounter is over and it has got away', () => {
  const t = boot();
  t.hit(t.raider, t.player, 2);
  t.run();
  t.raider.pos.x = 2000;
  assert.equal(t.fair(), true, 'the fight is still on, however far it has run');
  delete t.state.encounterDirector.live.enc_test;
  assert.equal(t.fair(), false, 'over, and it got clean away');
  t.raider.pos.x = 400;
  assert.equal(t.fair(), true, 'over, but the pilot is still on its tail');
  t.sim.dispose();
});

test('a raider caught robbing a hauler may be stopped before it has hurt anybody', () => {
  const t = boot();
  const hauler = t.sim.spawn({ type: 'ship', team: 2, factionId: 'faction_mts', pos: { x: 90, z: 40 }, hull: 80, hullMax: 80, radius: 8, data: { ai: { passive: true } } });
  assert.equal(t.fair(), false, 'a raider only passing through has done nothing');
  Object.assign(t.raider.data.ai, { encounterRole: 'raider', roe: 'weapons_free', passive: false,
    activity: { ...t.raider.data.ai.activity, kind: 'attack_run', targetId: hauler.id } });
  assert.equal(t.fair(), true);
  t.hit(t.player, t.raider, 9999);
  assert.equal(t.state.player.heat, 0);
  assert.ok(t.paid.some((cr) => cr > 0));
  t.sim.dispose();
});

test('a neutral the pilot shot first does not become fair game by shooting back', () => {
  const t = boot();
  t.hit(t.player, t.raider, 1);
  t.hit(t.raider, t.player, 2);
  assert.equal(t.raider.data.ai.foughtPilot, undefined);
  t.sim.dispose();
});

test('killing a patrol that is hunting the pilot pays nothing', () => {
  const t = boot();
  t.witness.data.ai.securityTargetId = t.player.id;
  t.witness.data.bountyCr = 300;
  t.hit(t.player, t.witness, 9999);
  assert.equal(t.witness.alive, false);
  assert.deepEqual(t.paid.filter((cr) => cr > 0), []);
  t.sim.dispose();
});
