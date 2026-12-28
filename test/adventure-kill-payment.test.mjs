import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { combat } from '../src/systems/combat.js';
import { economy } from '../src/systems/economy.js';
import { lootShards } from '../src/systems/lootShards.js';
import { runSession } from '../src/systems/runSession.js';
import { installAdventureXp } from '../src/world/adventureXp.js';

function hostile() {
  return { id: 2, type: 'ship', alive: true, team: 1, hullMax: 150,
    pos: { x: 9000, y: 17, z: 0 }, data: {} };
}

function flight() {
  const bus = createBus();
  const state = {
    mode: 'flight', playerId: 1, run: { kind: 'adventure', phase: 'active' },
    player: { credits: 0, cargo: { capacity: 1, slots: [{ kind: 'commodity', qty: 1 }] } },
    entities: new Map([[1, { id: 1, team: 0 }], [2, hostile()]]),
  };
  const ctx = { state, bus };
  const wallet = Object.assign(Object.create(economy), ctx);
  const pilot = Object.assign(Object.create(runSession), ctx);
  const damage = Object.assign(Object.create(combat), ctx);
  const paid = [];
  let death;
  bus.on('entity:killed', p => { death = p; });
  bus.on('combat:rewardPaid', p => paid.push(p));
  bus.on('pilot:xpEarned', p => pilot.awardAdventureXp(p));
  bus.on('economy:grantCredits', p => wallet.grantCredits(p.amount, p.reason, p.killReward));
  return { ...ctx, paid, kill() {
    damage.kill(state.entities.get(2), state.playerId, { targetHostileToPlayer: true });
    return death;
  } };
}

test('Adventure banks recovery and XP once through replay, reinstall, removal and id reuse', () => {
  const shards = Object.create(lootShards);
  const ctx = flight();
  const { state, bus, paid } = ctx;
  shards.init(ctx);
  const off = installAdventureXp(ctx);
  const receipt = ctx.kill();
  const balance = () => [state.player.credits, state.player.pilot.xp, paid.length];
  const fee = state.player.credits;
  assert.ok(fee > 0);
  assert.deepEqual(balance(), [fee, 10, 1]);
  assert.equal(paid[0].pos.y, 17);
  bus.emit('entity:killed', { ...receipt });
  assert.deepEqual(balance(), [fee, 10, 1]);
  for (const stop of off) stop();
  installAdventureXp(ctx);
  shards.init(ctx);
  bus.emit('entity:killed', { ...receipt });
  state.entities.delete(2);
  bus.emit('entity:killed', { ...receipt });
  state.entities.set(2, hostile());
  bus.emit('entity:killed', { ...receipt });
  assert.deepEqual(balance(), [fee, 10, 1]);
  ctx.kill();
  assert.deepEqual(balance(), [2 * fee, 20, 2]);
  shards.destroy();
});

test('an old flight cannot pay a new flight through a rebound loot listener', () => {
  const shards = Object.create(lootShards);
  const old = flight(), next = flight();
  shards.init(old);
  shards.init(next);
  next.state.entities.get(2).alive = false;
  old.kill();
  assert.equal(next.state.player.credits, 0);
  assert.equal(next.paid.length, 0);
  next.bus.emit('entity:killed', { id: 2, killerId: 1, targetHostileToPlayer: true });
  assert.equal(next.paid.length, 1);
  shards.destroy();
});
