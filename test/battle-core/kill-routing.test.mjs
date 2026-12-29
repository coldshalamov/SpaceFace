import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../../src/core/eventBus.js';
import { createGameState } from '../../src/core/gameState.js';
import * as L from '../../src/core/battle/battleLayout.js';
import { battle } from '../../src/systems/battle.js';
import { factions } from '../../src/systems/factions.js';
import { lootShards } from '../../src/systems/lootShards.js';
import { installAdventureXp } from '../../src/world/adventureXp.js';
import { createRunState } from '../../src/core/runState.js';
import { survivalRewards } from '../../src/systems/survivalRewards.js';

function crashFixture() {
  const state = createGameState(47), bus = createBus(), pilot = { id: 1, type: 'ship' };
  state.entities.set(1, pilot);
  state.playerId = 1;
  const meta = [{ id: 'ship', role: 'fighter', threat: { credits: 1, baseScore: 1 } }];
  const system = Object.assign(Object.create(battle), {
    state, bus, kinds: () => ({ meta, broodFirst: 1 }),
    packs: { adventure: () => true, died: () => null },
    _outside: [pilot, { id: 2, type: 'wreck' }], _how: new Map([['5:1', 'thrown']]),
  });
  let receipt;
  bus.on('light:killed', p => { receipt = p; });
  return { system, bus, receipt: () => receipt };
}

test('crash receipts use the last contact of the exact life, including a held-body fallback', () => {
  const { system, receipt } = crashFixture();
  system._drain({ origin: { x: 0, z: 0 }, world: { drain(tell) {
    const crash = (s, g, other) => tell(L.E_CRASH, s, g, 0, 0, other, 70, 8, 0);
    const death = (s, g, paid = 1) => tell(L.E_DIED, s, g, 0, 0, L.C_CRASH, paid, 0, 0);
    crash(3, 0xffffff, 1); crash(3, 0xffffff, 0); // the last hit was a ram
    crash(3, 0, 1); // same slot after the generation wraps
    crash(259, 0, 0); // same generation, cannot alias slot 3 through a 32-bit shift
    crash(4, 1, -1); // a wall or another row
    crash(7, 1, 0);
    death(3, 0xffffff); death(3, 0); death(259, 0); death(4, 1); death(5, 1); death(6, 1);
    death(7, 1, 0); // a pilot contact alone does not grant a kill
  } } });
  assert.deepEqual(receipt().rows.map(r => r.how), ['ram', 'thrown', 'ram', 'thrown', 'thrown', null, null]);
  assert.equal(receipt().count, 6);
});

test('a surviving replacement can burst a wreck without changing the old life’s ram credit', () => {
  const { system, bus, receipt } = crashFixture();
  system._outside[1] = { id: 2, type: 'payload', data: { broodRemain: { splashRadius: 30 } },
    pos: { x: 0, z: 0 }, vel: { x: 90, z: 0 } };
  const spent = [], examined = [];
  bus.on('swarm:broodRemainsSpent', p => spent.push(p.entityId));
  system._thrownWreck = function(table, body, speed, once) {
    examined.push(body.id);
    battle._thrownWreck.call(this, table, body, speed, once);
  };
  system._drain({ origin: { x: 0, z: 0 }, disc: () => [], world: {
    mark: { GEN: new Uint32Array(4) }, drain(tell) {
      tell(L.E_CRASH, 3, 0xffffff, 0, 0, 0, 70, 8, 0);
      tell(L.E_CRASH, 3, 0, 0, 0, 1, 70, 1, 0);
      tell(L.E_CRASH, 3, 0, 0, 0, 1, 70, 1, 0);
      tell(L.E_DIED, 3, 0xffffff, 0, 0, L.C_CRASH, 1, 0, 0);
    },
  } });
  assert.deepEqual(receipt().rows.map(r => r.how), ['ram']);
  assert.deepEqual(spent, [2]);
  assert.ok(examined.every(id => id === 2), 'ordinary hulls do not enter the wreck pass');
});

test('light kills keep the sector of the battle step and reach one live faction owner', t => {
  const bus = createBus(), state = createGameState(47);
  const from = 'sector_sker_haven';
  state.world.currentSectorId = from;
  const tension = [], witnesses = [];
  const owner = Object.assign(Object.create(factions), {
    _feedTensionForKill: (victim, sector) => tension.push([victim, sector]),
    _witnessed: () => { witnesses.push(state.world.currentSectorId); return true; }, applyRep() {},
  });
  const ctx = { bus, state, helpers: {} };
  t.after(() => owner.destroy());
  let receipt;
  bus.on('light:killed', p => { receipt = p; state.world.currentSectorId = 'sector_elsewhere'; });
  owner.init(ctx);
  owner.init(ctx);
  assert.equal(bus._listeners.get('light:killed').size, 2, 'observer and one faction owner');
  const meta = [{ id: 'ship', role: 'fighter', factionId: 'faction_reach', threat: { credits: 1, baseScore: 1 } }];
  const system = Object.assign(Object.create(battle), {
    state, bus, kinds: () => ({ meta, broodFirst: 1 }),
    packs: { adventure: () => true, died: () => null }, _how: new Map(),
  });
  system._drain({ origin: { x: 0, z: 0 }, world: { drain(tell) {
    tell(L.E_DIED, 3, 7, 0, 0, L.C_SHOT, 1, 0, 0);
    tell(L.E_DIED, 3, 8, 0, 0, L.C_CRASH, 0, 0, 0);
    tell(L.E_DIED, 4, 1, 0, 0, L.C_CLEAR, 1, 0, 0);
  } } });
  assert.deepEqual(receipt.rows.map(r => r.key), ['light:3:7', 'light:3:8']);
  assert.equal(receipt.count, 1);
  assert.deepEqual(tension, [['faction_reach', from]]);
  assert.deepEqual(witnesses, [], 'a new sector cannot witness a kill in the old one');
  bus.emit('light:killed', receipt);
  bus.emit('light:killed', structuredClone(receipt));
  assert.equal(tension.length, 1, 'a replay on the live bus cannot pay twice');
  state.run = { kind: 'lab', phase: 'active' };
  bus.emit('light:killed', receipt);
  state.run = { kind: 'survival', phase: 'active' };
  bus.emit('light:killed', receipt);
  state.run = null;
  const next = createBus();
  owner.init({ ...ctx, bus: next });
  assert.equal(bus._listeners.get('light:killed').size, 1);
  bus.emit('light:killed', receipt);
  owner.destroy();
  assert.equal(next._listeners.get('light:killed')?.size || 0, 0);
  next.emit('light:killed', receipt);
  assert.equal(tension.length, 1, 'sealed runs and stale buses cannot shift campaign fronts');
});

function rewards(t, before) {
  const state = createGameState(47), bus = createBus(), log = [];
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_sker_haven';
  const ctx = { state, bus, helpers: {} };
  let receipt;
  bus.on('light:killed', p => { receipt = p; before?.(state, p); });
  const owner = Object.assign(Object.create(factions), {
    _feedTensionForKill: () => log.push('front'), _witnessed: () => true,
    applyRep(id, value) { if (value < 0) log.push('standing'); },
  });
  const loot = Object.create(lootShards);
  owner.init(ctx);
  loot.init(ctx);
  const offs = installAdventureXp(ctx);
  t.after(() => { owner.destroy(); loot.destroy(); for (const off of offs) off(); });
  bus.on('economy:grantCredits', () => log.push('credits'));
  bus.on('pilot:xpEarned', () => log.push('xp'));
  const meta = [{ id: 'ship', role: 'fighter', shipClass: 'gunship', threat: { credits: 1, baseScore: 1 } }];
  const system = Object.assign(Object.create(battle), {
    state, bus, kinds: () => ({ meta, broodFirst: 1 }), _how: new Map(),
    packs: { adventure: () => true, died: (_, gen) => ({
      factionId: 'faction_reach', identity: 'light:raid#' + gen, xp: 10, share: 1, turn: .5,
    }) },
  });
  const kill = (...gens) => {
    system._drain({ origin: { x: 0, z: 0 }, world: { drain(tell) {
      for (const gen of gens) tell(L.E_DIED, 3, gen, 0, 0, L.C_SHOT, 1, 0, 0);
    } } });
    return receipt;
  };
  return { state, bus, log, kill };
}

test('one Adventure payment per light life across duplicate rows, copied receipts and slot reuse', t => {
  const { log, bus, kill } = rewards(t);
  const receipt = kill(7, 7);
  assert.equal(receipt.count, 1);
  const once = ['standing', 'front', 'credits', 'xp'];
  assert.deepEqual(log, once);
  bus.emit('light:killed', receipt);
  bus.emit('light:killed', structuredClone(receipt));
  bus.emit('light:killed', { rows: structuredClone(receipt.rows) });
  assert.deepEqual(log, once, 'repacking the rows without their wallet cannot replay a campaign payment');
  kill(7);
  assert.deepEqual(log, once);
  kill(8);
  kill(7);
  assert.deepEqual(log, [...once, ...once]);
});

test('a run pays its own purse once across replay and a wrapping generation', t => {
  const { state, bus, log, kill } = rewards(t);
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 47 }),
    { phase: 'active', wave: 2 });
  const owner = Object.create(survivalRewards);
  owner.init({ state, bus, helpers: {} });
  t.after(() => owner.destroy());
  bus.on('run:awardRequested', p => { if (p.reason === 'kill') log.push('run'); });
  const receipt = kill(0xffffff);
  bus.emit('light:killed', receipt);
  bus.emit('light:killed', structuredClone(receipt));
  bus.emit('light:killed', { rows: structuredClone(receipt.rows) });
  assert.deepEqual(log, ['run'], 'an unstamped copy cannot claim the run purse');
  kill(0);
  assert.deepEqual(log, ['run', 'run']);
});

test('a run ending in an earlier observer cannot pay the campaign for its last kill', t => {
  const { state, kill, log } = rewards(t, s => { s.run = null; });
  for (const kind of ['survival', 'lab']) {
    state.run = { kind, phase: 'active' };
    kill(kind === 'lab' ? 9 : 8);
    assert.deepEqual(log, []);
  }
});

test('a replacement world cannot collect an in-flight kill', t => {
  const { kill, log } = rewards(t, s => { s.world = { ...s.world }; });
  kill(9);
  assert.deepEqual(log, []);
});
