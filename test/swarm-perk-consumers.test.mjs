// SWARM-06 perk consumers — the audit's proof half. Every pick on the Hangar's two-slot loadout
// must do what its card says once the run is live; a launch pick the game never honors is a
// sticker, not a decision. Each test drives the real owner end-to-end — swarmElites owns the
// kill/impact effects, survivalDraft owns the re-roll bench, survivalRewards owns the run wallet
// every chip pays into — and pins the same path ON (the perk stamped on run.telemetry.perks, the
// field runSession writes at begin) and OFF (the stamp absent).
// Deterministic: seeded state, manual phase transitions, no wall clock.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { isPilotCardEligible, getPilotCard } from '../src/data/pilotTree.js';
import { swarmRankCapFor, partnersOf } from '../src/data/swarmRanks.js';
import { rerollPrice } from '../src/data/survivalDraft.js';
import { migrateHangar } from '../src/data/swarmHangar.js';
import { TECH_NODES } from '../src/data/tech.js';
import { economy } from '../src/systems/economy.js';
import { combat } from '../src/systems/combat.js';
import { runSession } from '../src/systems/runSession.js';
import { ships } from '../src/systems/ships.js';
import {
  CRUCIBLE_REROLL_SPEND_REASON,
  survivalDraft,
} from '../src/systems/survivalDraft.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import {
  resetCrucibleMetaForTests,
  saveCrucibleMeta,
  loadCrucibleMeta, swarmResumeFor, useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { swarmElites } from '../src/systems/swarmElites.js';
import { weapons } from '../src/systems/weapons.js';
import { createDamageRouter, scalarHitToDamagePacket } from '../src/combat/damage.js';
import { createCombatCatalog } from '../src/combat/runtime.js';

const SEED = 90210;
const ARENA = 'helios_core';
const SWARM = 'swarm';

function named(h, event) {
  return h.emitted.filter((entry) => entry.event === event);
}

/* ---- the field harness: the live run plus the kill/impact owners ------------- */

function fieldHarness({ perks = [], wave = 5, seed = SEED } = {}) {
  const state = createGameState(seed);
  state.run = {
    // validateRunState holds the closed-key contract — spread the real shape, never hand-roll it.
    ...createRunState({ kind: 'survival', ruleset: SWARM, seed: SEED }),
    phase: 'active',
    wave,
    arenaId: ARENA,
    telemetry: { perks: perks.slice() },
  };
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const routed = [];
  const ctx = {
    state, bus,
    helpers: {
      routeCombatDamage: (call) => { routed.push(call); },
      spawnBudget: { request: () => 0, bindEntity: () => true, releaseSome: () => {} },
      spawnEntity: () => null,
    },
    registry: { get: () => null },
  };
  swarmElites.init(ctx);
  survivalRewards.init(ctx);
  return { state, bus, emitted, routed, helpers: ctx.helpers };
}

function cohortBody(id, wave, { champion = false, role = 'fodder' } = {}) {
  return {
    id, alive: true, type: 'ship', pos: { x: 0, z: 0 },
    hull: 100, hullMax: 100, maxSpeed: 60, combatSpeed: 50, thrust: 40,
    data: { runCohort: 'survival', runWave: wave, runRole: role, ...(champion ? { boss: { kind: 'swarm', wave } } : {}) },
  };
}

/** A real kill receipt: the body is dead before the owners hear about it. */
function killBody(h, body) {
  body.alive = false;
  h.state.entities.set(body.id, body);
  h.bus.emit('entity:killed', { id: body.id, killerId: h.state.playerId });
}

function channelTotal(packet) {
  return Object.values((packet && packet.channels) || {}).reduce((a, b) => a + b, 0);
}

/* ---- scavenger: every tenth kill drops a bonus credit chip ------------------- */

test('scavenger: kills 10 and 20 mint a bonus chip that sweeps into the run wallet', () => {
  const h = fieldHarness({ perks: ['scavenger'] });
  for (let i = 0; i < 20; i++) killBody(h, cohortBody(100 + i, 5));
  const asks = named(h, 'swarm:bonusChip');
  assert.equal(asks.length, 2, 'every tenth kill — and only those — asked for the bonus');
  assert.match(asks[0].payload.reason, /scavenger/);
  // The wallet's own mint answered the intent: a run-wallet chip, priced like the perk says.
  const drops = named(h, 'loot:drop')
    .filter((e) => /scavenger/.test(e.payload?.items?.[0]?.grantReason || ''));
  assert.equal(drops.length, 2);
  assert.equal(drops[0].payload.items[0].credits, 25);
  assert.equal(drops[0].payload.items[0].wallet, 'run');
  // Honest pay, not a rounding path: the entitlement settles into the wallet at round clear,
  // on top of the cohort chips the same kills earned (20 fodder x 10 + 2 x 25).
  const paid = survivalRewards.sweepChips('test');
  assert.equal(paid, 250);
  const settled = named(h, 'run:awardRequested')
    .filter((e) => e.payload?.reason === 'sweep:test' && e.payload?.credits === 25);
  assert.equal(settled.length, 2, 'each bonus chip paid the run wallet once');

  const off = fieldHarness({ perks: [] });
  for (let i = 0; i < 20; i++) killBody(off, cohortBody(100 + i, 5));
  assert.equal(named(off, 'swarm:bonusChip').length, 0, 'unperked kills mint nothing extra');
  assert.equal(
    named(off, 'loot:drop')
      .filter((e) => /scavenger/.test(e.payload?.items?.[0]?.grantReason || '')).length,
    0,
  );
});

// Earn a pick, enter the normal draft, and choose the actual dealt wild card.
function cardHarness(id) {
  for (let seed = 1; seed <= 500; seed += 1) {
    const h = fieldHarness({ seed });
    runSession.init({ state: h.state, bus: h.bus, helpers: {}, registry: { get: () => null } });
    h.bus.emit('run:awardRequested', { xp: 1000, reason: 'test' });
    h.bus.emit('run:transitionRequested', { expectedPhase: 'active', nextPhase: 'cleanup', reason: 'test', tick: 0 });
    h.bus.emit('run:transitionRequested', { expectedPhase: 'cleanup', nextPhase: 'draft', reason: 'test', tick: 0 });
    const cards = h.state.run.pilot.offer?.cards || [];
    const index = cards.indexOf(id);
    if (index >= 0) {
      assert.equal(index, 2, 'single cards use the wild slot');
      h.bus.emit('run:pilotCardRequested', { index });
      assert.ok(h.state.run.pilot.nodes.includes(id), 'the actual pick enters the run');
      assert.equal(swarmRankCapFor(id), 1);
      assert.deepEqual(partnersOf(id), []);
      assert.equal(isPilotCardEligible(getPilotCard(id), h.state.run.pilot, 'swarm'), false);
      return h;
    }
  }
  assert.fail(`${id} was never dealt`);
}

/* ---- overclock: kills grant a burst of faster, cooler fire ------------------- */

test('overclock: a kill refreshes faster, cooler player fire for three seconds', () => {
  const h = cardHarness('overclock');
  const player = { id: h.state.playerId, alive: true, type: 'ship', team: 1,
    pos: { x: 0, z: 0 }, rot: 0, data: {} };
  h.state.entities.set(player.id, player);
  const sys = Object.assign(Object.create(weapons), { bus: h.bus, _emitProjectileVolley: () => {} });
  const fire = () => {
    const gun = { _cooldown: 0, _heat: 0, heat: 8, heatMax: 100, energyCost: 0, rof: 2 };
    sys._serviceProjectileWeapon(player, gun, { heatPerShot: 8, heatMax: 100, rof: 2 }, true, 50, 1 / 60, h.state, 0, null);
    return gun;
  };
  const normal = fire();
  h.state.simTime = 10;
  killBody(h, cohortBody(1, 5));
  const boosted = fire();
  assert.ok(Math.abs(boosted._cooldown - normal._cooldown / 1.35) < 1e-9);
  assert.equal(boosted._heat, normal._heat / 2);
  h.state.simTime = 12;
  killBody(h, cohortBody(2, 5));
  h.state.simTime = 14;
  assert.equal(fire()._heat, boosted._heat, 'another kill refreshed the burst');
  h.state.simTime = 15;
  const expired = fire();
  assert.equal(expired._cooldown, normal._cooldown);
  assert.equal(expired._heat, normal._heat);
});

/* ---- chain_reactor: each kill jumps to the nearest hostile hull -------------- */

test('chain_reactor: a real kill chains through nearest hostiles at most four links', () => {
  const h = cardHarness('chain_reactor');
  const player = { id: h.state.playerId, alive: true, type: 'ship', team: 1, pos: { x: -50, z: 0 }, data: {} };
  h.state.entities.set(player.id, player);
  const enemies = Array.from({ length: 6 }, (_, i) => {
    const body = cohortBody(10 + i, 5);
    body.team = 3;
    body.pos = { x: i * 40, z: 0 };
    body.hull = 20;
    body.data.ai = { huntPlayer: true };
    h.state.entities.set(body.id, body);
    return body;
  });
  const friend = { ...cohortBody(99, 5), team: 1, pos: { x: 2, z: 0 } };
  h.state.entities.set(friend.id, friend);
  const owner = Object.assign(Object.create(combat), { state: h.state, bus: h.bus, helpers: {} });
  const router = createDamageRouter({ state: h.state, bus: h.bus, catalog: createCombatCatalog(), helpers: {} }, { schedule: () => {} },
    { onKill: (target, killerId, lethal) => owner.kill(target, killerId, lethal) });
  h.helpers.routeCombatDamage = (call) => { h.routed.push(call); return router(call); };
  router({ attackerId: player.id, targetId: enemies[0].id,
    packet: scalarHitToDamagePacket({ damage: 100, damageType: 'explosive', source: { kind: 'test' } }),
    origin: { kind: 'weapon', id: 'test' } });
  assert.deepEqual(h.routed.map((call) => call.targetId), [11, 12, 13, 14]);
  assert.ok(h.routed.every((call) => call.attackerId === player.id && channelTotal(call.packet) === 40));
  assert.equal(enemies[4].alive, false, 'the fourth link died');
  assert.equal(enemies[5].alive, true, 'the chain stops at four links');
  assert.equal(friend.hull, 100, 'friendly hulls are skipped');
  const cues = named(h, 'charge:detonated').filter((e) => e.payload.trigger === 'chain_reactor');
  assert.deepEqual(cues.map((e) => e.payload.pos.x), [40, 80, 120, 160]);
});

test('chain_reactor: deferred hits retain the four-link limit across ticks', () => {
  const h = cardHarness('chain_reactor');
  const player = { id: h.state.playerId, alive: true, type: 'ship', team: 1, pos: { x: -50, z: 0 }, data: {} };
  h.state.entities.set(player.id, player);
  const enemies = Array.from({ length: 7 }, (_, i) => {
    const body = cohortBody(10 + i, 5);
    Object.assign(body, { team: 3, pos: { x: i * 40, z: 0 }, hull: 20 });
    body.data.ai = { huntPlayer: true };
    h.state.entities.set(body.id, body);
    return body;
  });
  const owner = Object.assign(Object.create(combat), { state: h.state, bus: h.bus, helpers: {} });
  const router = createDamageRouter({ state: h.state, bus: h.bus, catalog: createCombatCatalog(), helpers: {} },
    { schedule: () => {} }, { onKill: (target, killerId, lethal) => owner.kill(target, killerId, lethal) });
  const pending = [];
  h.helpers.routeCombatDamage = (call) => { h.routed.push(call); pending.push(call); };
  router({ attackerId: player.id, targetId: enemies[0].id,
    packet: scalarHitToDamagePacket({ damage: 100, damageType: 'explosive', source: { kind: 'test' } }),
    origin: { kind: 'weapon', id: 'test' } });
  while (pending.length) { h.state.tick += 1; router(pending.shift()); }
  assert.deepEqual(h.routed.map((call) => call.origin.links), [1, 2, 3, 4]);
  assert.deepEqual(enemies.map((e) => e.alive), [false, false, false, false, false, true, true]);
});

test('overclock: a saved active burst is cleared by resume', () => {
  const bag = new Map();
  const storage = { getItem: (key) => bag.get(key) ?? null, setItem: (key, value) => bag.set(key, String(value)),
    removeItem: (key) => bag.delete(key) };
  useCrucibleMetaStorage(storage);
  const h = cardHarness('overclock');
  h.state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [] }];
  h.state.player.activeShipIndex = 0;
  h.state.simTime = 10;
  killBody(h, cohortBody(101, 5));
  assert.equal(h.state.run.telemetry.overclockUntil, 13);
  survivalRun.init({ state: h.state, bus: h.bus, helpers: {}, registry: { get: () => null } });
  survivalRun._writeSwarmResume(h.state.run);
  const resume = swarmResumeFor(loadCrucibleMeta(storage), storage);
  assert.equal(resume.run.telemetry.overclockUntil, 13, 'the checkpoint captured the active burst');
  h.state.simTime = 0;
  h.state.run = createRunState();
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM, seed: SEED, arenaId: ARENA, resume });
  assert.equal(h.state.run.telemetry.overclockUntil, undefined);
  const player = { id: h.state.playerId, alive: true, type: 'ship', team: 1, pos: { x: 0, z: 0 }, rot: 0, data: {} };
  const sys = Object.assign(Object.create(weapons), { bus: h.bus, _emitProjectileVolley: () => {} });
  const gun = { _cooldown: 0, _heat: 0, heat: 8, heatMax: 100, energyCost: 0, rof: 2 };
  sys._serviceProjectileWeapon(player, gun, { heatPerShot: 8, heatMax: 100, rof: 2 }, true, 50, 1 / 60, h.state, 0, null);
  assert.equal(gun._heat, 8, 'resumed fire has no burst');
  survivalRun.destroy();
  useCrucibleMetaStorage(null);
});

/* ---- ram_plate: the hull hits like the plated module --------------------------- */

test('ram_plate: a measured player impact routes contact damage once a beat', () => {
  const h = fieldHarness({ perks: ['ram_plate'] });
  h.state.entities.set(7, cohortBody(7, 5));
  const impact = { aId: h.state.playerId, bId: 7, playerInvolved: true, dp: 440, pos: { x: 5, z: 5 } };
  h.state.tick = 100;
  h.bus.emit('physics:impact', impact);
  assert.equal(h.routed.length, 1, 'the contact dealt damage');
  assert.equal(h.routed[0].attackerId, h.state.playerId);
  assert.equal(h.routed[0].targetId, 7);
  assert.equal(h.routed[0].packet.source.kind, 'ram_plate');
  assert.equal(channelTotal(h.routed[0].packet), 68, 'the receipt\'s dp scales the hit');
  // One ram per pair per window: the grinding contact pays once a beat, not per tick.
  h.state.tick = 110;
  h.bus.emit('physics:impact', impact);
  assert.equal(h.routed.length, 1, 'the same pair inside the window is one hit');
  h.state.tick = 131;
  h.bus.emit('physics:impact', impact);
  assert.equal(h.routed.length, 2, 'the window passed, the contact pays again');
  // A scrape under the measured bar is not a ram.
  h.state.tick = 200;
  h.bus.emit('physics:impact', { ...impact, dp: 100 });
  assert.equal(h.routed.length, 2, 'a light scrape never fires the plate');

  const off = fieldHarness({ perks: [] });
  off.state.entities.set(7, cohortBody(7, 5));
  off.state.tick = 100;
  off.bus.emit('physics:impact', impact);
  assert.equal(off.routed.length, 0, 'unperked, the hull is just a hull');
});

/* ---- bounty_hunter: champions pay three times the run credits ----------------- */

test('bounty_hunter: a champion\'s chip pays triple; a plain elite and an unperked champion pay base', () => {
  const h = fieldHarness({ perks: ['bounty_hunter'] });
  killBody(h, cohortBody(1, 5, { champion: true, role: 'elite' }));
  killBody(h, cohortBody(2, 5, { role: 'elite' }));
  const drops = named(h, 'loot:drop').map((e) => e.payload.items[0].credits);
  // Elite threat pays 60; a champion pays like a boss (x5, release list 2026-11-19) and the perk
  // triples that on the same chip: 60 x 5 x 3 = 900.
  assert.deepEqual(drops, [900, 60], 'only the marked hull pays the bounty');
  assert.equal(survivalRewards.sweepChips('test'), 960);
  // The perk pays credits, not score — the award row stays the threat table's.
  const score = named(h, 'run:awardRequested').find((e) => e.payload?.score > 0);
  assert.equal(score.payload.score, 600);

  const off = fieldHarness({ perks: [] });
  killBody(off, cohortBody(1, 5, { champion: true, role: 'elite' }));
  assert.equal(named(off, 'loot:drop')[0].payload.items[0].credits, 300,
    'a champion without the perk pays the boss price (x5)');
});

/* ---- gambler: two more re-rolls on the bench, then paid draws at half --------- */

function draftBoot({ hullId = 'ship_hornet' } = {}) {
  resetCrucibleMetaForTests();
  const state = createGameState(SEED);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const registry = { get: (name) => ({ ships, economy, survivalDraft })[name] || null };
  const ctx = { state, bus, helpers: {}, registry };
  economy.init(ctx);
  ships.init(ctx);
  economy.newGame();
  ships.newGame();
  // The public Crucible launch supplies the complete arsenal to this ephemeral run.
  state.player.researchedNodes = TECH_NODES.map((node) => node.id);
  ships.buyShip({ defId: hullId, grant: true, setActive: true });
  runSession.init(ctx);
  survivalRun.init(ctx);
  survivalDraft.init(ctx);
  return { state, bus, emitted };
}

function ladderWithStars(n) {
  // Zone rows carry up to 3 stars each; spread n stars across the zones honestly.
  const zones = {};
  let left = Math.max(0, n);
  let idx = 0;
  while (left > 0) {
    const stars = Math.min(3, left);
    zones[String(idx)] = { stars, bestChain: 0 };
    left -= stars;
    idx += 1;
  }
  return { arenas: { [ARENA]: { zones, bestWave: 0, checkpoint: 0 } } };
}

function transition(h, expectedPhase, nextPhase) {
  h.bus.emit('run:transitionRequested', { expectedPhase, nextPhase, reason: 't', tick: 0 });
}

/** A between-rounds armory: begin stamped with the pick, fight, clean up, shelf opens on `wave`. */
function waveArmory(h, perks, wave) {
  h.bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: SWARM, seed: SEED, arenaId: ARENA,
    perks: perks && perks.length ? perks : undefined,
  });
  transition(h, 'loadout', 'arena_intro');
  transition(h, 'arena_intro', 'wave_intro');
  transition(h, 'wave_intro', 'active');
  transition(h, 'active', 'cleanup');
  h.state.run.wave = wave;
  h.bus.emit('run:awardRequested', { credits: 4000, reason: 'round_loot' });
  transition(h, 'cleanup', 'draft');
  assert.equal(h.state.run.phase, 'draft');
}

test('gambler no longer reaches the run: the earned pick stays on the profile (director 2026-11-20: stars unlock options, never stats - a perk pick no longer reaches the run)', () => {
  // The Warden's hull is big enough that the armory's hundred-card shelf cannot show the whole
  // legal pool at once — so a re-deal always has fresh cards to sell, and the paid bench opens.
  const h = draftBoot({ hullId: 'ship_warden' });
  // 8 stars earns Gambler; the Hangar carries one free draw of its own to stack under. The save
  // lands after the boot's meta reset and before begin reads it.
  saveCrucibleMeta({ ladder: ladderWithStars(8), hangar: migrateHangar({ ranks: { rerolls: 1 } }) });
  waveArmory(h, ['gambler'], 5);
  assert.equal(h.state.run.telemetry.perks, undefined, 'the earned pick is not stamped on the run');
  assert.equal(survivalDraft.rerollState().open, false, 'no free or half-price draws');
  return;

  let info = survivalDraft.rerollState();
  assert.equal(info.available, true);
  assert.equal(info.reason, 'hangar_reroll');
  // Nothing carries power into a run (release list 2026-11-19): the Hangar's re-roll rank no longer
  // reaches the run, so only the perk's two free draws remain.
  assert.equal(info.freeRerolls, 2, 'the perk\'s two, and no Hangar draw');
  assert.equal(info.gambler, true);
  assert.equal(survivalDraft.requestReroll(), true);
  assert.equal(survivalDraft.requestReroll(), true);
  const freeDeals = named(h, 'run:draftRerolled');
  assert.equal(freeDeals.length, 2);
  assert.ok(freeDeals.every((e) => e.payload.price === 0), 'both rode free');

  info = survivalDraft.rerollState();
  assert.equal(info.reason, 'gambler_paid');
  assert.equal(info.available, true);
  const full = rerollPrice(info.wave, info.rerolls);
  assert.equal(info.price, Math.max(1, Math.round(full * 0.5)), 'half price, never free');
  const credits = h.state.run.credits;
  assert.equal(survivalDraft.requestReroll(), true);
  const charge = named(h, 'run:spendRequested')
    .find((e) => e.payload?.reason === CRUCIBLE_REROLL_SPEND_REASON);
  assert.equal(charge.payload.credits, info.price, 'the wallet was asked the halved figure');
  assert.equal(h.state.run.credits, credits - info.price, 'the draw was bought, not given');
  assert.equal(survivalDraft.rerollCount(), 3);
});

test('without gambler the swarm armory has no free draw: a Hangar rank no longer reaches the run', () => {
  const h = draftBoot();
  saveCrucibleMeta({ ladder: ladderWithStars(8), hangar: migrateHangar({ ranks: { rerolls: 1 } }) });
  waveArmory(h, null, 5);
  assert.equal(h.state.run.telemetry.perks, undefined, 'no pick was stamped');

  const after = survivalDraft.rerollState();
  assert.ok(!after.gambler, 'no gambler flag rides an unperked bench');
  assert.equal(after.open, false, 'the swarm armory has no paid bench without the perk');
  assert.equal(survivalDraft.requestReroll(), false);
  assert.equal(named(h, 'run:draftRerolled').length, 0, 'no deal happened');
  assert.equal(
    named(h, 'run:spendRequested')
      .filter((e) => e.payload?.reason === CRUCIBLE_REROLL_SPEND_REASON).length,
    0, 'no price was ever asked',
  );
});
