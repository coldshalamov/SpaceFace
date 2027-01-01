// SIM-ROUND-LEDGER — the round fact sheet and the turn, driven through the
// real swarmCourseTwists system on a bus: wave planned/started arm the ledger,
// live combat events feed it, wave clear publishes `swarm:roundFacts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { openLightKillReceipt } from '../src/combat/rewardEligibility.js';
import { noteHaulHit, stampHaulWreck } from '../src/combat/haulState.js';
import { resolveKillCauseLabel } from '../src/ui/killFeed.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { swarmRoundBudget } from '../src/data/swarmCourseCast.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';

const SEED = 4242;

function boot(wave, pay = false) {
  const state = createGameState(SEED);
  const rawBus = createBus();
  const emitted = [];
  const bus = {
    on: rawBus.on.bind(rawBus),
    off: rawBus.off.bind(rawBus),
    once: rawBus.once.bind(rawBus),
    emit(event, payload) {
      emitted.push({ event, payload });
      rawBus.emit(event, payload);
    },
  };
  const player = {
    id: state.nextEntityId++, alive: true, type: 'ship', team: 1,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 60, hull: 200, hullMax: 200, data: {},
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;

  const run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED });
  run.arenaId = FOUNDRY_ARENA_ID;
  run.wave = wave;
  run.phase = 'active';
  state.run = run;
  state.simTime = 0;
  state.tick = 0;

  const ctx = { state, bus, helpers: {}, registry: { get: () => null } };
  if (pay) { runSession.init(ctx); survivalRewards.init(ctx); }
  swarmCourseTwists.init(ctx);

  const factsList = [];
  const turns = [];
  bus.on('swarm:roundFacts', (p) => factsList.push(p));
  bus.on('swarm:roundTurn', (p) => turns.push(p));

  function addShip(lootTableId, dataExtra = {}) {
    const e = {
      id: state.nextEntityId++, alive: true, type: 'ship', team: 2,
      pos: { x: 100, z: 100 }, vel: { x: 0, z: 0 }, radius: 10, mass: 40, hull: 50, hullMax: 50,
      data: { runCohort: 'survival', lootTableId, ...dataExtra },
    };
    state.entities.set(e.id, e);
    state.entityList.push(e);
    return e;
  }

  function setClock(atS) {
    state.simTime = atS;
    state.tick = Math.round(atS * 60);
  }

  function start(atS, plan = {}) {
    setClock(atS);
    bus.emit('run:wavePlanned', { wave, plan });
    bus.emit('run:waveStarted', { wave });
    rawBus.flush();
  }

  function kill(victim, atS, payloadExtra = {}) {
    setClock(atS);
    bus.emit('entity:killed', { id: victim.id, targetHostileToPlayer: true, ...payloadExtra });
    rawBus.flush();
  }

  function clear(atS, overrides = {}) {
    setClock(atS);
    bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', starved: false, admitted: 1, ...overrides });
    rawBus.flush();
  }

  return {
    state, bus, emitted, factsList, turns, player, addShip, setClock, start, kill, clear,
    destroy() { swarmCourseTwists.destroy(); if (pay) { survivalRewards.destroy(); runSession.destroy(); } },
  };
}

test('round 16 facts: room, gun and freight kills, a hull hit and a pad buy land on the fact sheet', () => {
  const h = boot(16);
  try {
    h.start(10);
    const roomVictim = h.addShip('wasp_swarmer');
    const gunVictim = h.addShip('lancer_sniper');
    const freightVictim = h.addShip('wasp_swarmer', { freightCrushedBy: 'string-1' });
    const container = h.addShip(null, { freightString: 'string-1' });
    container.data.runCohort = undefined;

    h.kill(roomVictim, 12, { killerId: h.player.id, presentation: { cause: 'body_collision' } });
    h.kill(gunVictim, 13, { killerId: h.player.id, cause: 'player_gun' });
    h.kill(freightVictim, 14, { provenance: { kind: 'collision', id: 'string-1' } });

    // Not counted: a body outside the survival cohort, and a survival body
    // that was not hostile to the pilot.
    const stray = h.addShip('wasp_swarmer');
    stray.data.runCohort = undefined;
    h.kill(stray, 14.5, { killerId: h.player.id, cause: 'player_gun' });
    const bystander = h.addShip('wasp_swarmer');
    h.setClock(14.6);
    h.bus.emit('entity:killed', { id: bystander.id, killerId: h.player.id, targetHostileToPlayer: false });

    h.setClock(15);
    h.bus.emit('combat:damage', { targetId: h.player.id, attackerId: roomVictim.id, applied: 5 });
    h.bus.emit('combat:damage', { targetId: container.id, attackerId: h.player.id, applied: 3 });
    h.bus.emit('combat:damage', { targetId: h.player.id, attackerId: roomVictim.id, applied: 0 });
    h.bus.emit('swarm:floorPadBought', { padId: 'pad-1', kind: 'gun' });

    h.clear(20);
    assert.equal(h.factsList.length, 1, 'wave clear publishes the facts once');
    const { wave, arenaId, facts } = h.factsList[0];
    assert.equal(wave, 16);
    assert.equal(arenaId, FOUNDRY_ARENA_ID);
    assert.equal(facts.budget, swarmRoundBudget(16));
    assert.equal(facts.kills, 3, 'only owed hostile kills count');
    assert.equal(facts.roomKills, 1);
    assert.equal(facts.gunKills, 1);
    assert.equal(facts.hullHits, 1, 'the zero-applied hit does not count');
    assert.equal(facts.freightStruck, 1, 'the pilot struck the freight container once');
    assert.equal(facts.freightKills, 1, 'the freight-crushed victim counts once, with no contact receipt');
    assert.equal(facts.padsBought, 1);
    assert.equal(facts.timeS, 10, 'clear at 20, started at 10');
    assert.equal(facts.turnAtS, null, 'round 16 turns on its twist module, which never fired here');
    assert.equal(h.turns.length, 0);
    assert.ok(Object.isFrozen(facts), 'the published facts are a frozen copy');
    assert.equal(facts.killOrder.length, 3);
    assert.equal(facts.killOrder[0].loot, 'wasp_swarmer');
    assert.equal(facts.killOrder[0].cls, 'room');
    assert.equal(facts.killOrder[0].t, 2);
    assert.equal(facts.killOrder[1].loot, 'lancer_sniper');
    assert.equal(facts.killOrder[1].cls, 'gun');
    assert.equal(facts.killOrder[2].by, 'freight');
    assert.deepEqual(facts.module, {});

    // The ledger is dropped at the boundary: a late kill publishes nothing more.
    const late = h.addShip('wasp_swarmer');
    h.kill(late, 21, { killerId: h.player.id, cause: 'player_gun' });
    assert.equal(h.factsList.length, 1);
  } finally { h.destroy(); }
});


test('round 1 turns at the halfway kill, not before, and only once', () => {
  const h = boot(1);
  try {
    const halfAt = Math.ceil(swarmRoundBudget(1) / 2);
    h.start(0);
    for (let i = 1; i < halfAt; i++) {
      h.kill(h.addShip('wasp_swarmer'), i, { killerId: h.player.id, cause: 'player_gun' });
      assert.equal(h.turns.length, 0, `no turn at kill ${i} of ${halfAt}-to-turn`);
    }
    h.kill(h.addShip('wasp_swarmer'), halfAt, { killerId: h.player.id, cause: 'player_gun' });
    assert.equal(h.turns.length, 1, 'the halfway kill turns the round');
    assert.equal(h.turns[0].wave, 1);
    assert.equal(h.turns[0].turnOn, 'half');
    assert.equal(h.turns[0].atS, halfAt);

    h.kill(h.addShip('wasp_swarmer'), halfAt + 1, { killerId: h.player.id, cause: 'player_gun' });
    h.kill(h.addShip('wasp_swarmer'), halfAt + 2, { killerId: h.player.id, cause: 'player_gun' });
    assert.equal(h.turns.length, 1, 'the turn fires once per round');

    h.clear(30);
    assert.equal(h.factsList.length, 1);
    assert.equal(h.factsList[0].facts.kills, halfAt + 2);
    assert.equal(h.factsList[0].facts.turnAtS, halfAt, 'the fact sheet remembers when it turned');
    assert.equal(h.factsList[0].facts.timeS, 30);
  } finally { h.destroy(); }
});

test('enemy ordnance: a detonator-dart blast counts a same-tick kill and not a late one', () => {
  const h = boot(16);
  try {
    h.start(0);
    const waspA = h.addShip('wasp_swarmer');
    const waspB = h.addShip('wasp_swarmer');

    h.state.tick = 1000;
    h.state.simTime = 1000 / 60;
    h.bus.emit('charge:detonated', {
      trigger: 'detonator_dart', hits: [waspA.id, waspB.id], hostId: 999999, pos: { x: 0, z: 0 },
    });
    h.bus.emit('entity:killed', {
      id: waspA.id, targetHostileToPlayer: true, killerId: h.player.id, cause: 'player_gun',
    });
    h.state.tick = 1002;
    h.state.simTime = 1002 / 60;
    h.bus.emit('entity:killed', {
      id: waspB.id, targetHostileToPlayer: true, killerId: h.player.id, cause: 'player_gun',
    });

    h.clear(0);
    assert.equal(h.factsList.length, 1);
    assert.equal(h.factsList[0].facts.kills, 2);
    assert.equal(h.factsList[0].facts.ordnanceKills, 1,
      'the same-tick dart kill counts; the kill two ticks later does not');
  } finally { h.destroy(); }
});

test('round facts separate Picket saves and extra ships from kills, even when a slot flies twice', t => {
  const h = boot(12);
  t.after(() => h.destroy());
  h.start(0);
  const missile = { missileId: 88, missileGeneration: 1 };
  h.bus.emit('seeker:turned', missile);
  h.bus.emit('seeker:turned', missile);
  h.bus.emit('seeker:intercepted', missile);
  h.bus.emit('seeker:intercepted', { ...missile, missileGeneration: 2 });
  h.bus.emit('foundry:lateArrived', { wave: 11, serial: 0, ids: [48] });
  h.bus.emit('foundry:lateArrived', { wave: 12, serial: 0, ids: [49, 50] });
  h.bus.emit('foundry:lateArrived', { wave: 12, serial: 0, ids: [50] });
  h.bus.emit('foundry:lateArrived', { wave: 12, serial: 1, ids: [49] });
  h.state.run.phase = 'draft';
  h.bus.emit('seeker:turned', { missileId: 99 });
  h.clear(3);
  const { facts } = h.factsList[0];
  assert.equal(facts.module.seekersTurned, 1);
  assert.equal(facts.module.seekersIntercepted, 1);
  assert.equal(facts.module.lateShips, 3);
  assert.equal(facts.kills, 0);
  assert.equal(facts.ordnanceKills, 0);
  h.state.run.phase = 'active';
  h.start(4);
  h.bus.emit('seeker:turned', missile);
  h.clear(6);
  assert.equal(h.factsList[1].facts.module.seekersTurned, 1);
  assert.equal(h.factsList[1].facts.module.lateShips, undefined);
});

test('crusher receipts, return-to-sender and freight contact feed the fact sheet', () => {
  const h = boot(16);
  try {
    h.start(0);
    // Lethal crush receipt lands before the kill: the entry is born 'crusher'.
    const crushedFirst = h.addShip('wasp_swarmer');
    h.setClock(1);
    h.bus.emit('combat:crushed', { entityId: crushedFirst.id, lethal: true });
    h.kill(crushedFirst, 2, {});
    // Lethal crush receipt lands after a gun kill: the entry's by flips to 'crusher'.
    const crushedAfter = h.addShip('wasp_swarmer');
    h.kill(crushedAfter, 3, { killerId: h.player.id, cause: 'player_gun' });
    h.setClock(4);
    h.bus.emit('combat:crushed', { entityId: crushedAfter.id, lethal: true });
    h.bus.emit('swarm:returnToSender', { victimId: crushedAfter.id, missileId: 424242 });

    // The lane stamps freightCrushedBy, publishes the contact, then the hull dies:
    // both receipts name the same kill, so freightKills rises once.
    const freightVictim = h.addShip('wasp_swarmer', { freightCrushedBy: 'string-1' });
    h.setClock(5);
    h.bus.emit('freight:contact', { targetId: freightVictim.id, killed: true, player: false });
    h.kill(freightVictim, 6, { provenance: { kind: 'collision', id: 'string-1' } });
    h.setClock(7);
    h.bus.emit('freight:contact', { targetId: h.player.id, killed: false, player: true });

    h.clear(10);
    assert.equal(h.factsList.length, 1);
    const { facts } = h.factsList[0];
    assert.equal(facts.crusherKills, 2, 'both crusher victims count');
    assert.equal(facts.killOrder[0].by, 'crusher');
    assert.equal(facts.killOrder[1].by, 'crusher', 'the late crush receipt rewrites the gun kill');
    assert.equal(facts.kills, 3);
    assert.equal(facts.ordnanceKills, 1, 'the returned seeker counts as ordnance');
    assert.equal(facts.freightKills, 1, 'crush stamp plus contact receipt is one freight kill');
    assert.equal(facts.freightStruck, 1, 'the pilot was struck by freight once');
  } finally { h.destroy(); }
});

test('the twist turn fires once through the host seam, and never on a row without one', () => {
  const h = boot(16);
  try {
    h.start(10);
    h.setClock(14);
    swarmCourseTwists.turn();
    assert.equal(h.turns.length, 1, 'round 16 turns on its twist moment');
    assert.equal(h.turns[0].turnOn, 'twist');
    assert.equal(h.turns[0].atS, 4, 'four seconds after the round started');
    swarmCourseTwists.turn();
    assert.equal(h.turns.length, 1, 'the turn fires once per round');
    h.clear(20);
    assert.equal(h.factsList[0].facts.turnAtS, 4, 'the fact sheet remembers the turn');
  } finally { h.destroy(); }

  const bare = boot(2);
  try {
    bare.start(0);
    swarmCourseTwists.turn();
    assert.equal(bare.turns.length, 0, 'a halfway turn ignores a twist signal');
    bare.clear(5);
    assert.equal(bare.factsList[0].facts.turnAtS, null);
  } finally { bare.destroy(); }
});

const tricks = h => h.emitted
  .filter(e => e.event === 'run:awarded' && e.payload.reason === 'swarm:flourish')
  .map(e => [e.payload.causePhrase, e.payload.credits]);

function sink(h, victim, cause = {}) {
  victim.alive = false;
  const hit = { killerId: h.player.id, ...cause };
  h.kill(victim, h.state.simTime + 1 / 60, hit);
  return hit;
}

function lightBatch(h, count, config = {}) {
  const rows = Array.from({ length: count }, (_, i) => ({
    credited: true, cause: 'direct', kind: 'wasp_swarmer',
    level: 1, threat: { baseScore: 20, credits: 10 }, x: i, z: 0, ...config,
  }));
  const batch = { wave: h.state.run.wave, rewardWallet: 'run', rows, removedCount: count };
  const close = openLightKillReceipt({ state: h.state }, batch);
  try {
    h.bus.emit('light:killed', batch);
    h.bus.emit('light:killed', batch);
  } finally { close(); }
  h.bus.emit('light:killed', batch);
  h.bus.emit('light:killed', { ...batch });
}

test('Big swarm turns at 30 of 60 and the same light receipt counts once for pay and order', t => {
  const h = boot(1, true);
  t.after(h.destroy);
  h.start(20, { swarm: { killTarget: 10 } });
  const progress = { wave: 1, completionKind: 'cohort', total: 60, remaining: 60 };
  h.bus.emit('run:waveProgress', progress);
  h.bus.emit('run:waveProgress', { ...progress, wave: 2, total: 16 });
  h.bus.emit('run:waveProgress', { ...progress, completionKind: 'duration', total: 3600 });
  h.bus.emit('run:waveProgress', { ...progress, circuit: { kind: 'nodes' }, total: 3 });
  h.setClock(22);
  lightBatch(h, 1, { cause: 'terrain', how: 'ram' });
  lightBatch(h, 28);
  assert.equal(h.turns.length, 0);
  h.setClock(25);
  lightBatch(h, 2, { cause: 'terrain', how: 'thrown' });
  assert.deepEqual(h.turns.map(p => p.atS), [5]);
  h.setClock(28);
  lightBatch(h, 28);
  lightBatch(h, 1, { cause: 'self', credited: false });
  h.clear(29);
  const f = h.factsList[0].facts;
  assert.deepEqual([f.budget, f.kills, f.creditedKills, f.gunKills, f.roomKills], [60, 60, 59, 56, 3]);
  assert.equal(f.killOrder.length, 60);
  assert.equal(f.killOrder[0].t, 2);
  assert.equal(f.killOrder[29].t, 5);
  assert.equal(f.killOrder[59].cls, 'unowned');
  assert.deepEqual(tricks(h), [['The room drew first blood.', 5]]);
});

test('a new run with the same seed cannot inherit an in-flight light batch', t => {
  const h = boot(1, true);
  t.after(h.destroy);
  h.start(0);
  const oldRun = h.state.run;
  let replaced = false;
  h.bus.on('run:awarded', p => {
    if (p?.reason !== 'kill' || replaced) return;
    assert.notEqual(h.state.run, oldRun, 'payment installed a new envelope');
    replaced = true;
    h.state.run = structuredClone(h.state.run);
  });
  lightBatch(h, 1, { cause: 'terrain' });
  assert.equal(replaced, true);
  assert.equal(swarmCourseTwists._ledger.facts.kills, 0);
  assert.equal(swarmCourseTwists._ledger.facts.killOrder.length, 0);
});

test('a real ship and the crowd share one order and a carried quota', t => {
  const h = boot(1, true);
  t.after(h.destroy);
  h.start(0, { swarm: { killTarget: 10 } });
  h.bus.emit('run:waveProgress', { wave: 1, completionKind: 'cohort', total: 61, remaining: 61 });
  h.setClock(1);
  lightBatch(h, 30);
  assert.equal(h.turns.length, 0);
  h.kill(h.addShip('wasp_swarmer'), 2, { killerId: h.player.id, presentation: { cause: 'body_collision' } });
  assert.deepEqual(h.turns.map(p => p.atS), [2]);
  lightBatch(h, 30, { cause: 'terrain', how: 'returned_missile' });
  h.clear(8);
  const f = h.factsList[0].facts;
  assert.equal(f.budget, 61);
  assert.deepEqual([f.kills, f.roomKills, f.gunKills], [61, 31, 30]);
  assert.equal(f.killOrder[30].cls, 'room');
  assert.equal(f.killOrder[31].by, 'missile');
  assert.deepEqual(tricks(h), [], 'a later collision cannot replace the first direct shot');
});

test('Second Helpings listens to the pilot’s barrel, including a miss, and requires a paid kill', () => {
  for (const move of ['quiet', 'miss', 'beam', 'idle', 'light', 'stage', 'circuit']) {
    const h = boot(2, true);
    try {
      const swarm = move === 'stage' ? { foundryStage: 'stage' } : move === 'circuit' ? { circuit: {} } : {};
      h.start(0, { swarm });
      h.bus.emit('combat:fire', { ownerId: 456, weaponId: 'allied_cannon' });
      h.bus.emit('combat:fire', { ownerId: h.player.id, detonation: true });
      if (move === 'miss' || move === 'beam') {
        h.bus.emit('combat:fire', { ownerId: h.player.id, weaponId: 'wpn_test', continuous: move === 'beam' });
      }
      if (move === 'light') {
        const receipt = { wave: 2, rewardWallet: 'run', rows: [
          { credited: true, cause: 'terrain', level: 1, threat: { baseScore: 20, credits: 10 }, x: 10, z: 0 },
        ] };
        const close = openLightKillReceipt({ state: h.state }, receipt);
        try { h.bus.emit('light:killed', receipt); } finally { close(); }
      } else if (move !== 'idle') {
        sink(h, h.addShip('wasp_swarmer'), { presentation: { cause: 'body_collision' } });
      }
      h.clear(10);
      h.clear(11);
      assert.equal(h.factsList[0].facts.pilotFired, move === 'miss' || move === 'beam', move);
      assert.deepEqual(tricks(h), move === 'quiet' || move === 'light' ? [['Never fired a shot.', 10]] : [], move);
    } finally { h.destroy(); }
  }
});

test('an earned Dart return pays on the actual lethal packet, even before the blast report', () => {
  for (const verb of ['power_field', 'tether_throw', 'weapon_hit', null]) {
    const h = boot(3, true);
    try {
      h.start(0);
      const victim = h.addShip('wasp_swarmer');
      const hit = sink(h, victim, { provenance: { kind: 'impulse_charge', chargeId: 'detonator_dart',
        id: 392, actorId: h.player.id, rootVerb: verb } });
      h.bus.emit('charge:detonated', { trigger: 'detonator_dart', hostId: 392, ownerId: h.player.id, hits: [victim.id] });
      h.clear(5);
      const returned = verb === 'power_field' || verb === 'tether_throw';
      const facts = h.factsList[0].facts;
      assert.equal(facts.ordnanceKills, 1);
      assert.equal(facts.returnedDartKills, Number(returned));
      assert.equal(facts.roomKills, Number(returned));
      assert.equal(resolveKillCauseLabel(hit, h.player.id) === 'Returned Dart', returned);
      const pay = h.emitted.find(e => e.event === 'run:awardRequested' && e.payload.reason === 'kill')?.payload;
      assert.equal(pay?.roomPay, returned ? 2.5 : 1);
      assert.deepEqual(tricks(h), returned ? [['Returned their own bomb.', 15]] : []);
    } finally { h.destroy(); }
  }
});

test('one shoved Dart can kill by contact before exploding, with no credit for a reused id', () => {
  for (const age of ['current', 'reused', 'passive']) {
    const h = boot(3, true);
    try {
      h.start(0);
      const dart = h.addShip('detonator_dart');
      dart.occupantGeneration = age === 'reused' ? 2 : 1;
      sink(h, h.addShip('wasp_swarmer'), {
        impactorId: dart.id, impactorGeneration: 1,
        presentation: { cause: 'ship_collision',
          impactLink: { actorId: h.player.id, tag: age === 'passive' ? 'weapon_hit' : 'field_repulsor' } },
      });
      h.clear(1);
      assert.equal(h.factsList[0].facts.returnedDartKills, Number(age === 'current'), age);
      assert.equal(tricks(h).length, Number(age === 'current'), age);
    } finally { h.destroy(); }
  }
});

test('a charge splashing a previous occupant cannot turn its successor’s death into an ordnance kill', t => {
  const h = boot(3);
  t.after(h.destroy);
  h.start(0);
  const hit = h.addShip('wasp_swarmer');
  hit.occupantGeneration = 5;
  h.bus.emit('charge:detonated', { trigger: 'detonator_dart', hostId: 19, hits: [hit.id] });
  hit.occupantGeneration++;
  sink(h, hit, { cause: 'player_gun' });
  h.clear(10);
  assert.equal(h.factsList[0].facts.ordnanceKills, 0);
});

test('Mind the Gap rewards a physical Bruiser kill and turns at the actual quota midpoint', () => {
  for (const move of ['ram', 'gun', 'wasp']) {
    const h = boot(4, true);
    try {
      h.start(0, { swarm: { killTarget: 4 } });
      sink(h, h.addShip('wasp_swarmer'));
      assert.equal(h.turns.length, 0);
      sink(h, h.addShip(move === 'wasp' ? 'wasp_swarmer' : 'bruiser_brawler'),
        move === 'gun' ? { cause: 'player_gun' } : { presentation: { cause: 'body_collision' } });
      assert.equal(h.turns.length, 1);
      h.clear(4);
      assert.deepEqual(tricks(h), move === 'ram' ? [['Moved the immovable.', 20]] : []);
    } finally { h.destroy(); }
  }
});

test('two bowling rounds pay only for the right pair and a pilot-driven blow', () => {
  for (const [wave, kind, line] of [[6, 'bruiser_brawler', 'Bowled one Bruiser with another.'],
    [9, 'tether_control_raider', 'Bowled a Bruiser with a Raider.']]) {
    for (const play of ['throw', 'shove', 'wreck', 'recycled wreck', 'stray wreck', 'ball', 'stray', 'reused', 'other weight', 'other victim', 'gun']) {
      const h = boot(wave, true);
      try {
        h.start(0);
        const body = h.addShip(play === 'other weight' ? 'wasp_swarmer' : kind);
        body.occupantGeneration = play === 'reused' ? 2 : 1;
        if (play.endsWith('wreck')) {
          body.type = 'wreck';
          delete body.data.lootTableId;
          if (play === 'recycled wreck') body.occupantGeneration = 0;
          stampHaulWreck(h.state, body, { victimId: 300, victimKind: kind, mass: wave === 6 ? 150 : 78 });
          body.occupantGeneration = 1;
        }
        const victim = h.addShip(play === 'other victim' ? 'wasp_swarmer' : 'bruiser_brawler');
        const tag = play === 'shove' ? 'field_repulsor' : 'line_throw';
        const link = { tag, actorId: play.startsWith('stray') ? body.id : h.player.id };
        sink(h, victim, { impactorId: body.id, impactorGeneration: 1,
          provenance: play === 'ball' ? { tag: 'haul_ball' } : null,
          presentation: { cause: play === 'gun' ? 'player_gun' : 'body_collision',
            impactLink: play === 'ball' ? null : link } });
        h.clear(3);
        assert.deepEqual(tricks(h), ['throw', 'shove', 'wreck'].includes(play) ? [[line, wave * 5]] : [], wave + ' ' + play);
      } finally { h.destroy(); }
    }
  }
});

test('Long Shots needs a pilot-owned rock against a Lancer, full or light', () => {
  for (const play of ['rock', 'light', 'debris', 'gun', 'other', 'stale', 'unclaimed', 'wall']) {
    const h = boot(7, true);
    try {
      h.start(0);
      if (['light', 'wall', 'unclaimed'].includes(play)) {
        lightBatch(h, 1, { kind: 'lancer_sniper', credited: play !== 'unclaimed', cause: 'terrain', hitRock: play !== 'wall' });
      } else {
        const stone = h.addShip(null);
        stone.type = play === 'debris' ? 'wreck' : 'asteroid';
        stone.occupantGeneration = 3;
        sink(h, h.addShip(play === 'other' ? 'wasp_swarmer' : 'lancer_sniper'), {
          impactorId: stone.id, impactorGeneration: play === 'stale' ? 2 : 3,
          presentation: { cause: play === 'gun' ? 'player_gun' : 'body_collision' },
        });
      }
      h.clear(4);
      assert.deepEqual(tricks(h), ['rock', 'light'].includes(play) ? [['Fed the sniper a rock.', 35]] : [], play);
    } finally { h.destroy(); }
  }
});

test('Breadcrumbs counts spent fuses, including reused light slots, without inventing kills', () => {
  for (const play of ['sweep', 'repeat', 'loose', 'unclaimed', 'missing']) {
    const h = boot(8, true);
    try {
      h.start(0);
      const sweep = (mineId, custody = 'line', sweptByHaul = true) =>
        h.bus.emit('mines:struck', { mineId, bodyId: 21, custody, sweptByHaul });
      sweep(101);
      sweep('light:14:1', 'throw');
      sweep('light:14:1', 'line');
      sweep(play === 'missing' ? null : play === 'repeat' ? 101 : 'light:14:2',
        play === 'unclaimed' ? 'drift' : 'throw', play !== 'loose');
      h.clear(4);
      const facts = h.factsList[0].facts;
      assert.equal(facts.module.minesSwept, play === 'sweep' ? 3 : 2, play);
      assert.equal(facts.kills, 0);
      assert.deepEqual(tricks(h), play === 'sweep' ? [['Swept three mines.', 40]] : [], play);
    } finally { h.destroy(); }
  }
});

test('a later Jackal salvo can reuse the id of a spent mine on the same floor', t => {
  const h = boot(8, true);
  t.after(() => h.destroy());
  h.start(0);
  for (const generation of [4, 4, 5, 5, 6]) {
    h.bus.emit('mines:struck', { mineId: 394, mineGeneration: generation, sweptByHaul: true, custody: 'line' });
  }
  h.clear(60);
  assert.equal(h.factsList[0].facts.module.minesSwept, 3);
  assert.deepEqual(tricks(h), [['Swept three mines.', 40]]);
});

test('the press bonus belongs to a pilot-fed Corsair ace on a floor with a press', () => {
  for (const play of ['press', 'wall', 'gun', 'loose', 'other wing', 'other wave', 'wrong boss', 'cryo_drift', 'lagrange_crucible']) {
    const wave = play === 'wrong boss' ? 15 : 10;
    const h = boot(wave, true);
    try {
      if (play.includes('_')) h.state.run.arenaId = play;
      h.start(0);
      const ace = h.addShip('corsair_raider', {
        swarmBossWing: play === 'other wing' ? 'wingmate' : 'corsair_wing',
        swarmBossWingWave: play === 'other wave' ? 15 : wave,
      });
      sink(h, ace, { killerId: play === 'loose' ? null : h.player.id,
        provenance: { kind: play === 'wall' ? 'wall' : 'crusher_jaws' },
        presentation: { cause: play === 'gun' ? 'player_gun' : 'body_collision' } });
      h.clear(4);
      if (play === 'wrong boss') assert.ok(!h.factsList[0].facts.module.pressedAce, 'a matching stamp cannot turn the Foreman into a Wing');
      assert.deepEqual(tricks(h), play === 'press' ? [['Put an ace through the press.', 50]] : [], play);
    } finally { h.destroy(); }
  }
});

test('Maw supper goes to the pilot who fed the live jaw, even if guns finish the boss', () => {
  for (const play of ['throw', 'lethal', 'held', 'drift', 'shot', 'blocked', 'another boss', 'another round', 'other room', 'tidal', 'wrong hull', 'stage', 'circuit']) {
    const h = boot(5, true);
    try {
      if (play === 'other room') h.state.run.arenaId = 'cryo_drift';
      if (play === 'tidal' || play === 'wrong hull') h.state.run.arenaId = 'lagrange_crucible';
      const boss = h.addShip('dreadnought_boss', { boss: { kind: 'swarm', wave: 5 } });
      if (play === 'tidal') boss.data.bossDressing = { kind: 'tidal_engine' };
      if (play === 'wrong hull') boss.data.bossDressing = { kind: 'manifold_warden' };
      const fight = { fightId: 'swarm:w5', mode: 'swarm', wave: play === 'another round' ? 15 : 5,
        encounterId: 'capital_boss_hulk', bossId: boss.id, terminal: play === 'lethal' ? 'won' : null };
      h.state.capitalBossEncounters = { fights: { [fight.fightId]: fight } };
      const swarm = play === 'stage' ? { foundryStage: 'stage' } : play === 'circuit' ? { circuit: {} } : { wave: 5 };
      h.start(0, { swarm });
      const credit = play === 'drift' ? 'none' : play === 'shot' ? 'shot' : 'full';
      const event = { fightId: fight.fightId, bossId: play === 'another boss' ? 799 : boss.id,
        bodyId: 234, occupantGeneration: 4, bite: 'liveDart',
        damage: play === 'drift' || play === 'blocked' ? 0 : 85, credit,
        rootVerb: play === 'throw' ? 'tether_throw' : play === 'shot' ? 'weapon_hit' : null };
      if (play === 'lethal') sink(h, boss, { presentation: { cause: 'body_collision' } });
      h.bus.emit('capitalBoss:mawSwallowed', event);
      h.bus.emit('capitalBoss:mawSwallowed', event);
      if (play !== 'lethal') sink(h, boss, { cause: 'player_gun' });
      h.clear(25);
      h.clear(26);
      const fed = ['throw', 'lethal', 'held'].includes(play);
      const expected = play === 'tidal' ? [['Sent supper back.', 25]] : fed ? [['Fed the Maw its supper.', 25]] : [];
      assert.deepEqual(tricks(h), expected, play);
      assert.equal(h.factsList[0].facts.kills, 1, 'a bite is not an extra kill');
    } finally { h.destroy(); }
  }
});

test('The Umbrella counts the first three casualties and needs a credited Warden', () => {
  for (const move of ['third', 'fourth', 'unowned', 'light']) {
    const h = boot(11, true);
    try {
      h.start(0);
      lightBatch(h, move === 'fourth' ? 3 : 2);
      if (move === 'light') lightBatch(h, 1, { kind: 'warden_escort' });
      else sink(h, h.addShip('warden_escort'), { cause: 'player_gun', killerId: move === 'unowned' ? null : h.player.id });
      h.clear(20);
      assert.deepEqual(tricks(h), ['third', 'light'].includes(move) ? [['Closed the umbrella early.', 55]] : [], move);
    } finally { h.destroy(); }
  }
});

test('Delivery pays once on exit, never on departure, a stalled box, another pilot or a reused seat', () => {
  for (const play of ['exit', 'unreleased', 'stalled', 'other', 'replaced', 'newBox', 'dead', 'wrongString', 'riderLife', 'boxLife']) {
    const h = boot(12, true);
    try {
      h.start(10);
      const box = h.addShip(null, { freightString: 'west' });
      const rider = h.addShip('reaver_pirate');
      const manifest = { wave: 12, stringId: 'west', members: [{ id: box.id }] };
      h.bus.emit('freight:departed', { ...manifest, wave: 11 });
      h.setClock(13);
      h.bus.emit('freight:departed', manifest);
      h.bus.emit('freight:departed', manifest);
      assert.deepEqual(h.turns.map(p => [p.turnOn, p.atS]), [['twist', 3]]);
      h.bus.emit('swarm:freightRiders', { ...manifest, lane: { x0: -400, x1: 400, dir: 1 },
        riders: [{ id: rider.id, memberId: box.id }] });
      if (play !== 'unreleased') {
        box.data.freightString = null;
        box.data.freightReleased = true;
        h.bus.emit('freight:released', { stringId: play === 'wrongString' ? 'old' : 'west',
          entityId: box.id, actorId: play === 'other' ? 91 : h.player.id, reason: 'line_tension' });
      }
      if (play === 'dead') rider.alive = false;
      if (play === 'riderLife') rider.occupantGeneration = 2;
      if (play === 'boxLife') box.occupantGeneration = 2;
      if (play === 'replaced') h.state.entities.set(rider.id, { ...rider, data: {} });
      if (play === 'newBox') h.state.entities.set(box.id, { ...box });
      box.pos.x = play === 'stalled' ? 0 : 560;
      box.vel.x = play === 'stalled' ? 0 : 400;
      for (let i = 0; i < 64; i++) swarmCourseTwists.update(1 / 60);
      h.clear(20);
      h.clear(21);
      assert.equal(h.factsList[0].facts.module.ridersCarried ?? 0, Number(play === 'exit'), play);
      assert.deepEqual(tricks(h), play === 'exit' ? [['Returned the parcel unopened.', 60]] : [], play);
    } finally { h.destroy(); }
  }
});

test('Lights Out rewards the first Ghost within fifteen seconds, without relying on a random affix', () => {
  for (const play of ['early', 'light', 'late', 'unowned', 'empty']) {
    const h = boot(13, true);
    try {
      h.start(80);
      h.setClock(play === 'late' ? 95.01 : 95);
      if (play === 'light') lightBatch(h, 1, { kind: 'quiet_ghost' });
      else if (play !== 'empty') h.kill(h.addShip('quiet_ghost'), h.state.simTime,
        { killerId: play === 'unowned' ? null : h.player.id, cause: 'player_gun' });
      if (play === 'unowned') sink(h, h.addShip('quiet_ghost'), { cause: 'player_gun' });
      h.clear(101);
      assert.deepEqual(tricks(h), ['early', 'light'].includes(play) ? [['Caught the first Ghost early.', 65]] : [], play);
    } finally { h.destroy(); }
  }
});

test('Pinned Down needs an early physical kill and pays a tenth of the actual clock purse', () => {
  for (const move of ['body', 'late', 'gun', 'other', 'unowned']) {
    const h = boot(14, true);
    try {
      h.start(0, { schedule: [{ count: 2 }] });
      const target = h.addShip(move === 'other' ? 'wasp_swarmer' : 'field_anchor_controller');
      const rock = h.addShip(null);
      rock.type = 'asteroid';
      target.alive = false;
      h.kill(target, move === 'late' ? 30.1 : 30, {
        killerId: move === 'unowned' ? null : h.player.id,
        impactorId: move === 'gun' ? null : rock.id,
        presentation: { cause: move === 'gun' ? 'player_gun' : 'body_collision' },
      });
      h.clear(60, { completionKind: 'duration', admitted: 2 });
      assert.deepEqual(tricks(h), move === 'body' ? [['Dropped an Anchor early.', 35]] : [], move);
    } finally { h.destroy(); }
  }
});

test('the Foreman needs the actual rock and the current boss for the closing stroke', () => {
  for (const move of ['rock', 'wreck', 'gun', 'escort', 'stale', 'reused']) {
    const h = boot(15, true);
    try {
      h.start(0);
      const stone = h.addShip(null);
      stone.type = move === 'wreck' ? 'wreck' : 'asteroid';
      const target = h.addShip('mirrorjaw_foreman',
        move === 'escort' ? {} : { boss: { kind: 'swarm', wave: move === 'stale' ? 5 : 15 } });
      stone.occupantGeneration = move === 'reused' ? 8 : 7;
      sink(h, target, { impactorId: stone.id, impactorGeneration: 7,
        presentation: { cause: move === 'gun' ? 'player_gun' : 'body_collision' } });
      h.clear(38);
      assert.deepEqual(tricks(h), move === 'rock' ? [['Rocked the Foreman to sleep.', 75]] : [], move);
    } finally { h.destroy(); }
  }
});

test('Rush Hour calls the first loaded departure once and needs a clean crossing', () => {
  for (const move of ['clean', 'struck', 'empty']) {
    const h = boot(16, true);
    try {
      h.start(10);
      h.bus.emit('freight:departed', { wave: 15, stringId: 'old', count: 5 });
      h.bus.emit('freight:departed', { wave: 16, stringId: 'empty', count: 0 });
      h.setClock(15);
      if (move !== 'empty') {
        h.bus.emit('freight:departed', { wave: 16, stringId: 'west', count: 5 });
        h.bus.emit('freight:departed', { wave: 16, stringId: 'east', count: 5 });
      }
      if (move === 'struck') h.bus.emit('freight:contact', { targetId: h.player.id, player: true });
      h.clear(40);
      assert.deepEqual(h.turns.map(p => p.atS), move === 'empty' ? [] : [5], move);
      assert.deepEqual(tricks(h), move === 'clean' ? [['Clean through traffic.', 80]] : [], move);
    } finally { h.destroy(); }
  }
});

test('a released haul can break a screen with a heavy or punch the wall with a Wasp', () => {
  for (const [wave, kind, target, line] of [
    [17, 'bruiser_brawler', 'pd_screen_escort', 'Paid in large bills.'],
    [17, 'field_anchor_controller', 'pd_screen_escort', 'Paid in large bills.'],
    [21, 'wasp_swarmer', 'field_anchor_controller', 'Punched through with a Wasp.'],
    [21, 'wasp_swarmer', 'bruiser_brawler', 'Punched through with a Wasp.'],
  ]) {
    for (const move of ['released', 'held', 'oldHit', 'wrongCore', 'newWreck', 'unowned']) {
      const h = boot(wave, true);
      try {
        h.start(0);
        const core = h.addShip(null);
        core.type = 'asteroid';
        core.occupantGeneration = 7;
        const wreck = h.addShip(null);
        wreck.type = 'wreck';
        wreck.occupantGeneration = 3;
        stampHaulWreck(h.state, wreck, { victimId: 300, victimKind: kind, mass: 150 });
        const victim = h.addShip(target);
        victim.occupantGeneration = 1;
        if (move !== 'held') h.state.haulFlying = { coreId: core.id, coreGen: 7, ships: [{ id: wreck.id, gen: 3 }] };
        if (move === 'newWreck') wreck.occupantGeneration++;
        h.setClock(1);
        noteHaulHit(h.state, { victimId: victim.id, victimGen: 1, coreId: core.id, coreGen: 7,
          tick: h.state.tick - Number(move === 'oldHit'), x: 0, z: 0 });
        h.kill(victim, 1, { killerId: move === 'unowned' ? null : h.player.id,
          impactorId: move === 'wrongCore' ? h.addShip(null).id : core.id, impactorGeneration: 7,
          presentation: { cause: 'body_collision' } });
        h.clear(2);
        if (move === 'released') assert.equal(h.factsList[0].facts.killOrder[0].by, 'rock');
        assert.deepEqual(tricks(h), move === 'released' ? [[line, wave * 5]] : [], kind + ' ' + move);
      } finally { h.destroy(); }
    }
  }
});

test('No Small Change pays for a heavy hull killing a screen, not a gun or a recycled hull', () => {
  for (const move of ['bruiser_brawler', 'field_anchor_controller', 'wasp_swarmer', 'gun', 'stale', 'other']) {
    const h = boot(17, true);
    try {
      h.start(0);
      const load = h.addShip(move.includes('_') ? move : 'bruiser_brawler');
      load.occupantGeneration = 2;
      sink(h, h.addShip('pd_screen_escort'), { impactorId: load.id, impactorGeneration: move === 'stale' ? 1 : 2,
        killerId: move === 'other' ? null : h.player.id,
        presentation: { cause: move === 'gun' ? 'player_gun' : 'body_collision' } });
      h.clear(50);
      assert.deepEqual(tricks(h), ['bruiser_brawler', 'field_anchor_controller'].includes(move)
        ? [['Paid in large bills.', 85]] : [], move);
    } finally { h.destroy(); }
  }
});

test('Highway Robbery needs a real debit and every stolen credit back before the bell', () => {
  for (const move of ['returned', 'empty', 'fled', 'still running']) {
    const h = boot(18, true);
    try {
      h.start(0, { schedule: [{ count: 2 }] });
      h.state.run.credits = move === 'empty' ? 0 : 1000;
      h.setClock(2);
      const steal = () => {
        const thief = h.addShip('reaver_pirate');
        h.bus.emit('physics:impact', { aId: h.player.id, bId: thief.id });
        return thief;
      };
      const first = steal();
      const second = move !== 'empty' && steal();
      sink(h, first, { cause: 'player_gun' });
      if (move === 'returned') sink(h, second, { cause: 'player_gun' });
      if (move === 'fled') h.bus.emit('entity:retired', { id: second.id });
      h.clear(60, { completionKind: 'duration', admitted: 2 });
      const f = h.factsList[0].facts.module;
      assert.deepEqual(h.turns.map(p => p.atS), move === 'empty' ? [] : [2], move);
      assert.equal(f.scrapStolen ?? 0, move === 'empty' ? 0 : 277);
      assert.equal(f.scrapReturned ?? 0, move === 'returned' ? 277 : move === 'empty' ? 0 : 150);
      assert.deepEqual(tricks(h), move === 'returned' ? [['Robbed the robbers.', 90]] : [], move);
    } finally { h.destroy(); }
  }
});

test('The Law requires the actual lethal string, even if an earlier car touched the ship', () => {
  for (const move of ['patrol_lawman', 'customs_cutter', 'wasp_swarmer', 'gun', 'stale', 'unowned']) {
    const h = boot(19, true);
    try {
      h.start(0);
      const victim = h.addShip(move.includes('_') ? move : 'patrol_lawman', { freightCrushedBy: 'west' });
      sink(h, victim, { killerId: move === 'unowned' ? null : h.player.id,
        provenance: { kind: move === 'gun' ? 'weapon' : 'collision', id: move === 'stale' ? 'east' : 'west' } });
      h.clear(35);
      const missed = move === 'gun' || move === 'stale';
      assert.equal(h.factsList[0].facts.freightKills, missed ? 0 : 1, move);
      assert.equal(h.factsList[0].facts.killOrder[0].by === 'freight', !missed, move);
      assert.deepEqual(tricks(h), ['patrol_lawman', 'customs_cutter'].includes(move)
        ? [['Booked the law under freight.', 95]] : [], move);
    } finally { h.destroy(); }
  }
});

test('The Yardmaster turns on a confirmed reversal and pays for a lethal train or a finish in the stagger', () => {
  for (const move of ['freight', 'stagger', 'late', 'escort', 'old', 'other', 'normal recovery']) {
    const h = boot(20, true);
    try {
      h.start(0);
      h.bus.emit('freight:warning', { wave: 20 });
      h.bus.emit('freight:warning', { wave: 19, reversal: true });
      h.setClock(25);
      h.bus.emit('freight:warning', { wave: 20, reversal: true });
      h.setClock(26);
      h.bus.emit('freight:warning', { wave: 20, reversal: true });
      const boss = h.addShip('yardmaster', { boss: { kind: 'swarm', wave: move === 'old' ? 19 : 20 },
        swarmBossTrick: 'yardmaster', freightCrushedBy: 'west', swarmWeakSpotUntil: move === 'freight' ? 0 : 29 });
      if (move !== 'normal recovery' && move !== 'freight') h.bus.emit('swarmBoss:stagger',
        { wave: 20, bossId: 'yardmaster', cause: 'container', untilSim: 29 });
      if (move === 'escort') delete boss.data.boss;
      if (move === 'late') h.setClock(29);
      sink(h, boss, { killerId: move === 'other' ? null : h.player.id,
        provenance: { kind: move === 'freight' ? 'collision' : 'weapon', id: 'west' } });
      h.clear(40);
      assert.deepEqual(h.turns.map(p => p.atS), [25], move);
      assert.deepEqual(tricks(h), ['freight', 'stagger'].includes(move) ? [['Delivered the Yardmaster.', 100]] : [], move);
    } finally { h.destroy(); }
  }
});

test('two credited Wardens can fall ten seconds apart across the full and light fleets', () => {
  for (const play of ['pair', 'late', 'unowned']) {
    const h = boot(26, true);
    try {
      h.start(0);
      sink(h, h.addShip('warden_escort'), { cause: 'player_gun' });
      h.setClock(h.state.simTime + (play === 'late' ? 10.1 : 10));
      lightBatch(h, 1, { kind: 'warden_escort', credited: play !== 'unowned' });
      h.clear(20);
      assert.deepEqual(tricks(h), play === 'pair' ? [['Two Wardens in ten seconds.', 130]] : [], play);
    } finally { h.destroy(); }
  }
});

test('Tailgate needs the pilot to sink the heavy before it loses its seat', () => {
  for (const play of ['hit', 'unowned', 'lost', 'other', 'boxLife', 'riderLife']) {
    const h = boot(27, true);
    try {
      h.start(0);
      const box = h.addShip(null, { freightString: 'east' });
      const rider = h.addShip('bruiser_brawler');
      h.setClock(3);
      h.bus.emit('swarm:freightRiders', { wave: 27, stringId: 'east', lane: { x0: -400, x1: 400 },
        riders: [{ id: rider.id, memberId: box.id }] });
      assert.deepEqual(h.turns.map(p => p.atS), [3]);
      if (play === 'lost') sink(h, box);
      if (play === 'boxLife') box.occupantGeneration = 2;
      if (play === 'riderLife') rider.occupantGeneration = 2;
      sink(h, play === 'other' ? h.addShip('bruiser_brawler') : rider,
        { cause: 'player_gun', killerId: play === 'unowned' ? null : h.player.id });
      h.clear(15);
      assert.deepEqual(tricks(h), play === 'hit' ? [['Caught him in his seat.', 135]] : [], play);
    } finally { h.destroy(); }
  }
});

test('Black Friday counts different hulls destroyed by the room under pilot credit', () => {
  for (const play of ['trio', 'repeat', 'gun', 'unowned']) {
    const h = boot(28, true);
    try {
      h.start(0);
      for (const kind of ['warden_escort', 'wasp_swarmer', play === 'repeat' ? 'wasp_swarmer' : 'corsair_raider']) {
        const last = kind === 'corsair_raider';
        sink(h, h.addShip(kind), last && play === 'gun' ? { cause: 'player_gun' }
          : { presentation: { cause: 'body_collision' }, killerId: last && play === 'unowned' ? null : h.player.id });
      }
      h.clear(20);
      assert.deepEqual(tricks(h), play === 'trio' ? [['Three kinds of scrap.', 140]] : [], play);
    } finally { h.destroy(); }
  }
});

test('Quiet needs an actual turn and ten credited kills inside its window', () => {
  for (const play of ['null', 'unowned', 'late', 'ten']) {
    const h = boot(29, true);
    try {
      h.start(0);
      if (play !== 'null') {
        h.setClock(40);
        swarmCourseTwists.update(1 / 60);
      }
      lightBatch(h, 9);
      if (play !== 'null') h.setClock(play === 'late' ? 50.1 : 50);
      lightBatch(h, 1, { credited: play !== 'unowned' });
      h.clear(55);
      assert.deepEqual(tricks(h), play === 'ten' ? [['Dropped ten in ten seconds.', 145]] : [], play);
    } finally { h.destroy(); }
  }
});

test('the Regent pays once on accepted crown damage, never on feeding, blocked or stale hits', () => {
  for (const play of ['return', 'feed', 'blocked', 'stale', 'unowned', 'other']) {
    const h = boot(30, true);
    try {
      h.start(0);
      const boss = h.addShip('forge_regent', { boss: { kind: 'swarm', wave: 30 }, swarmBossTrick: 'forge_regent' });
      boss.occupantGeneration = 5;
      const hit = { attackerId: play === 'unowned' ? null : h.player.id,
        targetId: play === 'other' ? h.addShip('wasp_swarmer').id : boss.id,
        targetGeneration: play === 'stale' ? 4 : 5, applied: play === 'blocked' ? 0 : 20,
        origin: { kind: 'thrown_mass', id: 91, crownReturn: play !== 'feed' } };
      h.bus.emit('combat:damage', hit);
      h.bus.emit('combat:damage', hit);
      h.clear(60);
      assert.deepEqual(tricks(h), play === 'return' ? [['Returned the crown.', 150]] : [], play);
    } finally { h.destroy(); }
  }
});

test('the first boss turns on the live half-strength bar, never on zero or a stale bar', t => {
  const h = boot(5);
  t.after(h.destroy);
  h.start(8);
  const bar = (frac, extra) => h.bus.emit('swarm:bossHp', { wave: 5, frac, alive: 1, total: 1, ...extra });
  bar(0.35, { wave: 4 });
  bar(0.51);
  bar(0);
  bar(null);
  bar(0.4, { alive: 0 });
  assert.equal(h.turns.length, 0);
  h.setClock(17);
  bar(0.5);
  bar(0.23);
  assert.deepEqual(h.turns.map(p => [p.turnOn, p.atS]), [['bossHalf', 9]]);
});

for (const [wave, line] of [[1, 'The room drew first blood.'], [16, 'Clean through traffic.'],
  [23, 'Shot the conductor.'], [29, 'Dropped ten in ten seconds.']]) {
  test('PLAY-TRICK-RECEIPT pays a tenth once for ' + line, t => {
    const h = boot(wave, true);
    t.after(h.destroy);
    const singer = wave === 23 && h.addShip('choir_zealot');
    h.start(0);
    if (wave === 1) h.kill(h.addShip('wasp_swarmer'), 1, { killerId: h.player.id, presentation: { cause: 'body_collision' } });
    if (wave === 16) h.bus.emit('freight:departed', { wave, stringId: 'one', count: 5 });
    if (wave === 23) h.kill(singer, 1, { killerId: h.player.id, cause: 'player_gun' });
    if (wave === 29) {
      h.setClock(40);
      swarmCourseTwists.update(1 / 60);
      for (let i = 0; i < 10; i++) h.kill(h.addShip('wasp_swarmer'), 41 + i / 2, { killerId: h.player.id, cause: 'player_gun' });
    }
    h.clear(50);
    h.clear(51);
    const paid = h.emitted.filter(e => e.event === 'run:awarded' && e.payload.reason === 'swarm:flourish');
    assert.deepEqual(paid.map(e => [e.payload.causePhrase, e.payload.credits]), [[line, wave * 5]]);
  });
}

for (const wave of [21, 22, 23, 24, 25]) {
  for (const earn of [false, true]) {
    test('R' + wave + (earn ? ' pays once for the move' : ' withholds the bonus on a near miss'), t => {
      const h = boot(wave, true);
      t.after(h.destroy);
      const singer = wave === 23 && h.addShip('choir_zealot');
      h.start(0);
      if (wave === 21 || wave === 22) {
        const body = h.addShip('wasp_swarmer');
        body.occupantGeneration = 3;
        const victim = wave === 21 ? h.addShip(earn ? 'field_anchor_controller' : 'patrol_lawman')
          : h.addShip('reaver_pirate', { swarmGangPartner: body.id, swarmGangPartnerGeneration: earn ? 3 : 2 });
        h.kill(victim, 2, { killerId: h.player.id, impactorId: body.id, impactorGeneration: 3,
          presentation: { cause: 'body_collision' } });
      }
      if (wave === 23) {
        h.kill(singer, 3, earn ? { killerId: h.player.id, cause: 'player_gun' } : {});
      }
      if (wave === 24) {
        const buy = (padId, price) => h.bus.emit('swarm:floorPadBought', { padId, price });
        buy('before', 10);
        h.bus.emit('swarm:floorRepriced', { factor: 0.5 });
        buy('tap', 10);
        buy('tap', 15);
        buy('swap', 0);
        h.setClock(earn ? 89 : 90);
        buy('repair', 20);
      }
      if (wave === 25) {
        const hit = { wave, bossId: 'the_anvil', seam: true, applied: 30, playerThrown: true };
        for (const change of [{ applied: 0 }, { seam: false }, { wave: 20 }, { playerThrown: earn }]) {
          h.bus.emit('swarmBoss:anvilHit', { ...hit, ...change });
        }
      }
      h.clear(91);
      const paid = h.emitted.filter(e => e.event === 'run:awarded' && e.payload.reason === 'swarm:flourish');
      assert.deepEqual(paid.map(e => e.payload.credits), earn ? [wave * 5] : []);
    });
  }
}
