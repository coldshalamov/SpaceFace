// X58 — encounter teardown keeps the next fight intact. A recycled attacker id must not
// inherit the dead occupant's pacing engagement, custody teardown must release sweeper
// stamps, and recomposing a formation (same-sector re-entry) must reproduce it exactly.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { occupantGenerationOf, stampOccupantGeneration } from '../src/core/entity.js';
import { difficultyDirector } from '../src/systems/difficultyDirector.js';
import { composeEncounter, ENCOUNTER_FORMATIONS } from '../src/systems/encounterComposer.js';
import { swarmCastFor } from '../src/data/swarmCourseCast.js';
import { ENCOUNTER_SCRIPTS } from '../src/systems/encounterScripts.js';

function ship(id, state) {
  const e = {
    id, type: 'ship', alive: true,
    pos: { x: 80, z: 0 }, vel: { x: 0, z: 0 },
    hull: 100, hullMax: 100, shield: 0, shieldMax: 0,
    flags: {}, data: { ai: {} },
  };
  stampOccupantGeneration(state, e);   // the core stamps every spawn; ids recycle LIFO
  return e;
}

test('X58: a recycled attacker id does not inherit the previous occupant engagement', () => {
  const state = {
    playerId: 'player',
    player: { credits: 10000, flags: {}, heat: 0, defeatStreak: { count: 0, lastDefeatSimTime: null } },
    entities: new Map(),
    entityList: [],
    simTime: 0,
    tick: 0,
  };
  const player = {
    id: 'player', type: 'ship', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    hull: 140, hullMax: 140, shield: 0, shieldMax: 0, flags: {},
  };
  stampOccupantGeneration(state, player);
  const first = ship(42, state);
  state.entities.set('player', player);
  state.entities.set(42, first);
  state.entityList = [player, first];

  const bus = createBus();
  const dir = Object.create(difficultyDirector);
  dir.init({ state, bus, registry: { get: () => null }, helpers: {} });
  const releases = [];
  bus.on('difficulty:pinReleased', (p) => releases.push(p));

  // First occupant: a two-sided fight for 200 s (short of the 240 s pin-engage span).
  for (let t = 1; t <= 200; t++) {
    state.simTime = t;
    bus.emit('combat:damage', { targetId: 'player', attackerId: 42, applied: 1, isPlayer: true });
    bus.emit('combat:damage', {
      targetId: 42, attackerId: 'player', applied: 3, isPlayer: false,
      targetGeneration: occupantGenerationOf(first),
    });
    dir.update(1, state);
  }
  assert.notEqual(first.data.ai.forceFlee, true, 'first occupant is never pin-released inside its own span');

  // Retreat: the first occupant leaves the world (its id returns to freeIds), the player
  // re-enters the same sector and the next formation's lead attacker draws id 42 again.
  state.entities.delete(42);
  state.entityList = [player];
  state.simTime = 205;
  const second = ship(42, state);
  assert.notEqual(occupantGenerationOf(second), occupantGenerationOf(first),
    'the recycled id carries a fresh occupant generation');
  state.entities.set(42, second);
  state.entityList = [player, second];

  // Second occupant presses the player one-sidedly. Its pin release is earned by its own
  // engagement (240 s from its first hit at t=206), not inherited from the first occupant:
  // inherited firstAt would fire at ~t=241, inherited outgoing credit would hold it to ~t=321.
  let fledAt = null;
  for (let t = 206; t <= 470 && fledAt == null; t++) {
    state.simTime = t;
    bus.emit('combat:damage', { targetId: 'player', attackerId: 42, applied: 1, isPlayer: true });
    dir.update(1, state);
    if (second.data.ai.forceFlee === true) fledAt = t;
  }
  assert.ok(fledAt != null, 'the second occupant is pin-released on its own engagement');
  assert.ok(fledAt >= 440 && fledAt <= 455,
    `pin released at ${fledAt}s — its own 240 s span from t=206, not the recycled forebear's`);
  assert.equal(releases.length, 1, 'exactly one pin release, for the recycled occupant only');
  assert.ok(releases[0].engagedForS >= 238, `engagedForS ${releases[0].engagedForS} counts the new occupant only`);
  state.simTime = fledAt + 1;
  dir.update(1, state);
  assert.equal(state.difficulty.pacing.stress, 0.4, 'breaking off the fight does not undo the damage taken');
  dir.destroy();
});

test('X58: damage to the player survives id reuse and quiet flight resumes when both windows expire', t => {
  const state = { playerId: 1, player: { credits: 1000 }, entities: new Map(), simTime: 1 };
  state.entities.set(1, ship(1, state));
  state.entities.set(42, ship(42, state));
  const bus = createBus();
  const dir = Object.create(difficultyDirector);
  dir.init({ state, bus });
  t.after(() => dir.destroy());
  bus.emit('combat:damage', { targetId: 1, attackerId: 42, applied: 7 });
  dir.update(1, state);
  const oneHit = state.difficulty.pacing.stress;
  assert.ok(oneHit > 0);
  state.simTime = 10;
  state.entities.set(42, ship(42, state));
  bus.emit('combat:damage', { targetId: 1, attackerId: 42, applied: 7 });
  bus.emit('combat:damage', { targetId: 42, attackerId: 1, applied: 20 });
  dir.update(9, state);
  assert.equal(state.difficulty.pacing.stress, 2 * oneHit);
  state.simTime = 122;
  dir.update(112, state);
  assert.equal(state.difficulty.pacing.stress, oneHit);
  state.simTime = 140;
  dir.update(18, state);
  assert.equal(state.difficulty.pacing.stress, 0);
  assert.equal(state.difficultyRuntime.quietLatched, true);
});

test('X58: custody teardown releases sweeper stamps and holder persistence', () => {
  const custodyId = 'x58:manifest:custody:enc_x58:hauler:0';
  const record = {
    version: 1, custodyId, receiptId: `${custodyId}:receipt`, encounterId: 'enc_x58',
    carrierId: 7, carrierIdentityKey: 'enc_x58:hauler:0', raiderId: 9,
    raiderIdentityKey: 'enc_x58:raider:0', manifestId: 'man_x58',
    freighterKey: 'enc_x58:hauler:0', commodityId: 'cmdty_food',
    legalOwnerKind: 'civilian', legalOwnerStableId: 'enc_x58:hauler:0',
    lawTheftIncidentReceiptId: null, initialQty: 10, carrierQty: 4,
    playerCollectedQty: 0, raiderSecuredQty: 0, stationRecoveredQty: 0,
    deliveredQty: 0, lostQty: 0, lossAccountedQty: 0,
    pods: [], carrierDead: true, carrierRecovered: false, carrierArrived: false,
    carrierAbandoned: false, raiderDead: false, raiderEscaped: false,
    sweepStartedAt: 10, sweepEscapees: {}, sweepPersistenceOwned: { 11: true },
    carrierPersistenceOwned: false, raiderPersistenceOwned: false,
    terminal: false, receiptEmitted: false, transitionSeq: 0,
    startedAt: 0, deadlineAt: 9999,
  };
  const holder = {
    id: 11, type: 'ship', alive: true, pos: { x: 0, z: 0 }, flags: { persistent: true },
    data: {
      ai: {},
      freightSweeperCustodyId: custodyId,
      freightSweeperKey: `${custodyId}:sweep:11`,
      freightSweepEscape: { origin: { x: 0, z: 0 }, target: { x: 600, z: 0 }, radius: 600, startedAt: 20 },
      freightCustodyPersistence: { custodyId, role: 'sweep_raider' },
    },
  };
  const plain = {
    id: 12, type: 'ship', alive: true, pos: { x: 10, z: 0 }, flags: {},
    data: {
      ai: {},
      freightSweeperCustodyId: custodyId,
      freightSweeperKey: `${custodyId}:sweep:12`,
    },
  };
  const state = { playerId: 999, entities: new Map([[11, holder], [12, plain]]) };
  const live = {
    id: 'enc_x58', shapeId: 'curtain_convoy', script: 'convoy',
    ids: [11, 12], roles: { 11: 'raider', 12: 'raider' },
    data: { freightCargoCustody: record },
  };
  const emitted = [];
  const d = {
    state,
    now: () => 500,
    emit: (name, payload) => emitted.push({ name, payload }),
    clearOpenFreightCustody: () => {},
    freightLoss: () => true,
    retireFreightPickup: () => {},
  };

  // The director routes exactly this event on sector exit (retreat out of the sector).
  ENCOUNTER_SCRIPTS.convoy.event(d, live, state, 'lifecycle', { reason: 'sector_exit' });

  assert.equal(record.terminal, true, 'custody closes at teardown');
  assert.equal(holder.data.freightCustodyPersistence, undefined, 'holder persistence marker released');
  assert.equal(holder.flags.persistent, undefined, 'holder persistence flag released');
  for (const sweeper of [holder, plain]) {
    assert.equal(sweeper.data.freightSweeperCustodyId, undefined, 'sweeper custody stamp released');
    assert.equal(sweeper.data.freightSweeperKey, undefined, 'sweeper identity key released');
    assert.equal(sweeper.data.freightSweepEscape, undefined, 'sweeper escape leg released');
  }
  assert.ok(emitted.some((e) => e.name === 'freight:custodyReceipt' && e.payload.outcome === 'sector_exit'),
    'the teardown still books its custody receipt exactly once');
});

test('X58: recomposing a formation on re-entry preserves formation, entrance and cast', () => {
  const recipe = {
    id: 'x58_wave', name: 'X58 Wave',
    groups: [
      { cast: [{ enemyId: 'bruiser_brawler', count: 1 }, { enemyId: 'wasp_swarmer', count: 4 }],
        entrance: { gateIndex: 2, atTick: 30 }, formation: 'escort' },
      { cast: [{ enemyId: 'mine_layer_jackal', count: 1 }],
        entrance: { gateIndex: 0, atTick: 5 }, formation: 'line' },
    ],
  };
  const recipeBefore = structuredClone(recipe);
  const first = composeEncounter(recipe);
  const second = composeEncounter(recipe);
  assert.deepEqual(second, first, 'same recipe recomposes to the identical plan');
  assert.deepEqual(recipe, recipeBefore, 'composition never mutates the authored recipe');
  assert.equal(first.groups[0].formation, 'escort');
  assert.equal(first.groups[1].formation, 'line');
  assert.ok(first.groups.every((g) => ENCOUNTER_FORMATIONS.includes(g.formation)));
  assert.equal(first.packages[1].gate, 'same', 'the pack still follows its heavy on the same bearing');
  assert.equal(first.packages[1].atTick, 42, 'the follow beat is preserved');
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.packages) && Object.isFrozen(first.groups),
    'plans stay frozen against later contamination');

  // The ordinary wave route (Swarm cast recipes) recomposes identically too.
  assert.deepEqual(swarmCastFor(6).plan, swarmCastFor(6).plan,
    'a Swarm round re-composed on re-entry keeps its authored cast, line and cost');
});
