import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { BARK_LINE_REPEAT_S, BARK_TELEGRAPH_LULL_S } from '../src/data/barkPolicy.js';
import { barkDirector } from '../src/systems/barkDirector.js';
import { economy } from '../src/systems/economy.js';

function setup(entity, withEconomy = false) {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.playerId = 1;
  state.player.credits = 1000;
  state.player.bounty = 73;
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} };
  state.entities.set(1, player);
  state.entities.set(entity.id, entity);
  state.entityList = [player, entity];
  const bus = createBus();
  const spoken = [], receipts = [], logs = [];
  bus.on('barkDirector:voice', (event) => receipts.push(event));
  bus.on('comms:log', (event) => logs.push(event));
  const money = withEconomy ? Object.assign({}, economy) : null;
  if (money) money.init({ state, bus, helpers: {} });
  const director = Object.assign({}, barkDirector);
  director.init({ state, bus, helpers: { voice: { say: (event) => { spoken.push(event); return true; } } } });
  return { state, bus, spoken, receipts, logs, director };
}

function body(id, type, label, manifest = null) {
  return { id, type, alive: false, pos: { x: 10, z: 0 }, factionId: 'faction_free',
    data: { name: label, displayName: label, label, scanLabel: label,
      ...(manifest ? { cargoManifest: manifest } : {}) } };
}

function kill(h, entity, killerId = h.state.playerId) {
  h.bus.emit('entity:killed', { id: entity.id, type: entity.type, killerId, pos: entity.pos });
}

function advance(h, seconds) {
  h.state.simTime += seconds;
  h.state.tick += Math.round(seconds * 60);
}

test('a live named cargo owner retains its bounty voice and identity', () => {
  const victim = body(7, 'ship', 'Mira Bluepack', {
    ownerId: 'lane_mira_bluepack', ownerName: 'Mira Bluepack', originId: 'station_ceres',
    destStationId: 'station_helios_prime',
  });
  const h = setup(victim);
  try {
    kill(h, victim);
    assert.equal(h.spoken[0].text, 'Mira Bluepack posted a bounty. That cargo had a name.');
    assert.equal(h.receipts[0].ownerId, 'lane_mira_bluepack');
    assert.equal(h.receipts[0].ownerName, 'Mira Bluepack');
    assert.equal(h.receipts[0].reaction, 'bounty');
    assert.equal(h.receipts[0].originId, 'station_ceres');
    assert.equal(h.receipts[0].destinationId, 'station_helios_prime');
    assert.equal(h.logs[0].from, 'Mira Bluepack');
  } finally { h.director.destroy(); }
});

for (const label of ['Hull Debris', 'Salvage Wreck', 'Starboard Stabilizer Break']) {
  test(`${label} is a recovery notice, while the existing bounty citation remains`, () => {
    const wreck = body(42, 'wreck', label);
    const h = setup(wreck);
    try {
      kill(h, wreck);
      assert.equal(h.spoken[0].text, 'Cargo spilled out there — bounty for fetching it.');
      assert.equal(h.logs[0].from, 'Cargo recovery notice');
      assert.equal(h.logs[0].text, h.spoken[0].text);
      assert.equal(h.receipts[0].reaction, 'bounty');
      assert.equal(h.receipts[0].ownerId, '42');
      assert.equal(h.receipts[0].ownerName, label);
      assert.equal(h.state.player.bounty, 73);
    } finally { h.director.destroy(); }
  });
}

test('a genuine named claimant on a wreck remains named', () => {
  const wreck = body(42, 'wreck', 'Salvage Wreck', {
    ownerId: 42, ownerName: 'Mira Bluepack', originId: 'station_ceres',
  });
  const h = setup(wreck);
  try {
    kill(h, wreck);
    assert.equal(h.spoken[0].text, 'Mira Bluepack posted a bounty. That cargo had a name.');
    assert.equal(h.logs[0].ownerName, 'Mira Bluepack');
    assert.equal(h.receipts[0].reaction, 'bounty');
  } finally { h.director.destroy(); }
});

test('a wreck fallback on a freight spill keeps the real restitution debit and receipt', () => {
  const wreck = body(42, 'wreck', 'Hull Debris');
  const h = setup(wreck, true);
  try {
    h.bus.emit('freight:cargoSpilled', {
      carrierId: 42, attackerId: 1, playerCaused: true, levyCr: 180,
      commodityId: 'cmdty_ore_iron', qty: 4, cause: 'combat_fire',
    });
    assert.equal(h.spoken[0].text, 'Owner pays to get the spill back.');
    assert.equal(h.receipts[0].reaction, 'restitution');
    assert.equal(h.logs[0].reaction, 'restitution');
    assert.equal(h.state.player.credits, 820);
    assert.equal(h.state.player.bounty, 73);
    assert.ok(h.state.player.sessionSinks.some((receipt) => receipt.kind === 'restitution' && receipt.amount === 180));
  } finally { h.director.destroy(); }
});

test('custody dedupe outlasts the radio repeat window and a new custody can speak', () => {
  const wreck = body(42, 'wreck', 'Hull Debris');
  const h = setup(wreck);
  try {
    const spill = {
      carrierId: 42, manifestId: 'manifest_42', attackerId: 1, playerCaused: true,
      commodityId: 'cmdty_ore_iron', qty: 4, cause: 'combat_fire',
    };
    h.bus.emit('freight:cargoSpilled', spill);
    assert.equal(h.spoken.length, 1, 'the incident speaks once');
    const nextCustody = { ...spill, custodyId: 'custody_77' };
    advance(h, BARK_LINE_REPEAT_S - 1);
    h.bus.emit('freight:cargoSpilled', nextCustody);
    assert.equal(h.spoken.length, 1, 'the same spoken text still waits for the radio repeat window');
    advance(h, 1);
    h.bus.emit('freight:cargoSpilled', { ...spill, qty: 2 });
    assert.equal(h.spoken.length, 1, 'the same carrier and manifest stay consumed after the radio window');
    h.bus.emit('freight:cargoSpilled', nextCustody);
    assert.equal(h.spoken.length, 2, 'a new custody speaks once the radio window opens');
    advance(h, BARK_LINE_REPEAT_S);
    h.bus.emit('freight:cargoSpilled', { ...nextCustody, qty: 1 });
    assert.equal(h.spoken.length, 2, 'the new custody also stays consumed');
    assert.equal(h.logs.length, 2, 'each admitted event writes one matching log line');
  } finally { h.director.destroy(); }
});

test('NPC and uncredited kills do not post a player cargo bounty', () => {
  const wreck = body(42, 'wreck', 'Hull Debris');
  const h = setup(wreck);
  try {
    kill(h, wreck, 99);
    kill(h, wreck, null);
    assert.equal(h.spoken.length, 0);
    assert.equal(h.logs.length, 0);
    kill(h, wreck);
    assert.equal(h.spoken.length, 1, 'a player-attributed kill can still post the cargo bounty');
    assert.equal(h.logs[0].reaction, 'bounty');
  } finally { h.director.destroy(); }
});

test('a cargo bounty yields to an attack tell before admission and at voice playback', () => {
  const wreck = body(42, 'wreck', 'Hull Debris');
  const h = setup(wreck);
  try {
    h.state.entities.set(33, { id: 33, type: 'ship', team: 2, alive: true, pos: { x: 110, z: 0 }, data: {} });
    const telegraph = { entityId: 33, kind: 'weapon_charge' };
    h.bus.emit('ai:telegraph', telegraph);
    kill(h, wreck);
    assert.equal(h.spoken.length, 0);
    advance(h, BARK_TELEGRAPH_LULL_S);
    kill(h, wreck);
    assert.equal(h.spoken.length, 1, 'a refused request did not consume this incident');
    assert.equal(h.spoken[0].valid(), true);
    h.bus.emit('ai:telegraph', telegraph);
    assert.equal(h.spoken[0].valid(), false, 'a fresh tell also takes priority over a queued line');
  } finally { h.director.destroy(); }
});

test('a Swarm run never posts cargo recovery notices for arena wrecks', () => {
  const wreck = body(42, 'wreck', 'Hull Debris');
  const h = setup(wreck);
  h.state.run = { kind: 'survival', ruleset: 'swarm', wave: 3, phase: 'fight' };
  try {
    kill(h, wreck);
    assert.equal(h.spoken.length, 0, 'no spoken notice');
    assert.equal(h.logs.length, 0, 'no comms line');
  } finally { h.director.destroy(); }
});
