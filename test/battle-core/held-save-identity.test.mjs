import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../../src/core/eventBus.js';
import { createGameState } from '../../src/core/gameState.js';
import { makeEntity } from '../../src/core/entity.js';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';
import { ENEMY } from '../../src/core/battle/battleLayout.js';
import { createSg02DynamicBodyOwner } from '../../src/core/sg02DynamicBodyOwner.js';
import { physics } from '../../src/core/physics.js';
import { battle } from '../../src/systems/battle.js';
import { combat } from '../../src/systems/combat.js';
import { save } from '../../src/save/saveSystem.js';
import { validatePhysicsSavePayload } from '../../src/save/physicsSaveValidation.js';

async function heldRaider(t, credit = 0, count = 1) {
  await preloadBattleCore();
  const state = createGameState(47);
  state.mode = 'flight';
  state.settings.gameplay.bigSwarmLaunch = true;
  state.world.currentSectorId = 'sector_sker_haven';
  const spawnEntity = spec => {
    const body = makeEntity({ ...spec, id: state.entityList.length + 1 });
    body.occupantGeneration = 1;
    state.entities.set(body.id, body);
    state.entityList.push(body);
    return body;
  };
  const ship = x => spawnEntity({ type: 'ship', pos: { x, z: 0 }, radius: 5, mass: 30,
    isPlayer: !x, flags: { persistent: true }, data: { defId: 'ship_kestrel' } });
  const pilot = ship(0);
  state.playerId = pilot.id;
  const systems = { battle: Object.create(battle), physics: Object.create(physics), save: Object.create(save) };
  const removeEntity = id => {
    state.entities.delete(id);
    state.entityList = state.entityList.filter(e => e.id !== id);
  };
  const ctx = { state, bus: createBus(), helpers: { spawnEntity, removeEntity }, registry: { get: key => systems[key] } };
  const { battle: fight, physics: physicsOwner, save: campaign } = systems;
  fight.init(ctx);
  physicsOwner.init(ctx);
  campaign.init(ctx);
  t.after(() => { campaign.destroy(); physicsOwner.destroy(); fight.destroy(); });
  fight.deserialize({ v: 1, packs: [{ id: 'raid', factionId: 'faction_reach', share: 0.5, xp: 1,
    cleared: true, next: count, left: 0, wave: 1, wait: 0,
    rows: Array.from({ length: count }, (_, n) => ['reaver_pirate', 40 + 40 * n, 0, 0, 0, 1, 0, 8, 0, 0, credit, n]) }] });
  fight.placePacks();
  const table = fight._ensureTable();
  fight._birth(table, pilot);
  const { CLASS, GEN } = table.world.mark;
  const slot = CLASS.indexOf(ENEMY);
  const held = fight.bodies.take(`light:${slot}:${GEN[slot]}`);
  assert.ok(held?.data.lightRow);
  return { state, ship, pilot, fight, campaign, physicsOwner, held, table, slot, bus: ctx.bus };
}

test('a reused ship number cannot inherit a grip, a kill or an abandoned Blood slot', async t => {
  const { state, fight, held, ship, table, slot, pilot, bus } = await heldRaider(t, 0, 2);
  const { CLASS, GEN } = table.world.mark;
  const old = `light:${slot}:${GEN[slot]}`;
  fight.helpers.removeEntity(held.id);
  const replacement = ship(80);
  replacement.occupantGeneration++;
  assert.equal(replacement.id, held.id);
  assert.equal(fight.bodies.isHeld(replacement.id), false);
  assert.equal(fight.bodies.take(old), null);
  fight.bodies.giveBack(replacement.id);
  assert.equal(state.entities.get(replacement.id), replacement);
  fight.helpers.removeEntity(replacement.id);
  const next = CLASS.indexOf(ENEMY);
  const taken = fight.bodies.take(`light:${next}:${GEN[next]}`);
  assert.equal(taken.id, held.id);
  assert.notEqual(GEN[slot], held.data.lightRow.gen);
  bus.emit('combat:damage', { targetId: taken.id, targetGeneration: replacement.occupantGeneration, attackerId: pilot.id });
  assert.equal(fight.serialize().packs[0].rows[0][10], 0);
  assert.ok(fight.bodies.died(taken, null));
  assert.equal(table.claimed(next), false);
});

test('a spawn listener can kill a grabbed raider before take returns', async t => {
  const { fight, held, table, pilot, bus, state } = await heldRaider(t, 0, 3);
  const { CLASS, GEN } = table.world.mark;
  const slot = CLASS.indexOf(ENEMY);
  let paid = 0, nested;
  bus.on('light:killed', p => { paid += p.count; });
  fight.helpers.spawnEntityBatch = (specs, settle) => {
    const bodies = specs.map(fight.helpers.spawnEntity);
    settle(bodies);
    if (bodies[0].data.lightRow.slot === slot) {
      combat.kill.call({ state, bus, helpers: fight.helpers }, bodies[0], pilot.id);
      const next = CLASS.indexOf(ENEMY);
      nested = fight.bodies.take(`light:${next}:${GEN[next]}`);
      assert.equal(nested.id, bodies[0].id);
    }
    return bodies;
  };
  assert.equal(fight.bodies.take(`light:${slot}:${GEN[slot]}`), null);
  assert.equal(paid, 1);
  assert.equal(fight.bodies.heldEnemies(), 2);
  assert.ok(fight.bodies.isHeld(nested.id));
  assert.ok(fight.bodies.isHeld(held.id));
});

test('a retired Blood slot cannot turn a temporary hull into a full ship kill', async t => {
  const { state, fight, held, table, slot, pilot, bus } = await heldRaider(t);
  let kills = 0;
  bus.on('entity:killed', () => kills++);
  table.free(slot);
  combat.kill.call({ state, bus, helpers: fight.helpers }, held, pilot.id);
  fight.bodies.settle();
  assert.equal(kills, 0);
  assert.equal(state.entities.has(held.id), false);
});

test('a held raider saves only as a free pack member, never as a second native body at a reusable ID', async t => {
  const { state, ship, pilot, fight, campaign, physicsOwner, held } = await heldRaider(t);
  // The next persistent ship can receive the held body's number on reload.
  const ordinary = ship(80);
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: 1 / 60 });
  physicsOwner._sg02 = owner;
  t.after(() => owner.dispose());
  owner.syncFromEntities(state.entityList);
  physicsOwner._impactContactWorld = owner.world;
  // The temporary hull can occupy either end of an attachment or contact.
  for (const [key, a, b] of [['tow', pilot, held], ['bridle', held, ordinary], ['normal', pilot, ordinary]]) {
    assert.ok(owner.createAttachment({ attachmentId: key, ownerId: a.id, targetId: b.id, restLength: b.pos.x - a.pos.x }));
    physicsOwner._impactContacts.set(key, { aId: a.id, bId: b.id, tick: state.tick, closingSpeed: 17,
      a: owner.records.get(a.id), b: owner.records.get(b.id) });
  }
  const liveBody = owner.records.get(held.id), liveLine = owner.attachments.get('tow');
  const data = campaign.serialize('held').data;
  assert.equal(owner.records.get(held.id), liveBody);
  assert.equal(owner.attachments.get('tow'), liveLine);
  assert.equal(liveLine.targetId, held.id);
  assert.equal(owner.attachments.get('bridle').ownerId, held.id);
  assert.equal(physicsOwner._impactContacts.size, 3);
  assert.equal(fight.bodies.isHeld(held.id), true);
  assert.equal(state.entities.get(held.id), held);
  assert.deepEqual(data.entities.persistent.map(e => e.id), [ordinary.id]);
  assert.deepEqual(data.lightPacks.packs[0].rows.map(row => [row[0], row[1], row[7]]), [['reaver_pirate', 40, 8]]);
  const native = data.physics;
  assert.ok(validatePhysicsSavePayload(native).ok);
  const remaining = [String(pilot.id), String(ordinary.id)];
  assert.deepEqual({ bodies: native.bodyOrder, lines: native.attachmentOrder, contacts: native.impactContacts },
    { bodies: remaining, lines: ['normal'], contacts: [[...remaining, 17]] });
  assert.equal(Object.hasOwn(native.bodies, held.id), false);
  assert.deepEqual(Object.keys(native.attachments), ['normal']);
});

test('a held raider killed after the battle step pays before a same-tick save, exactly once', async t => {
  const { fight, held, pilot, bus, table } = await heldRaider(t, 0, 2);
  const { CLASS, GEN } = table.world.mark;
  const slot = CLASS.indexOf(ENEMY);
  const second = fight.bodies.take(`light:${slot}:${GEN[slot]}`);
  assert.ok(second?.data.lightRow);
  const receipts = [];
  bus.on('light:killed', p => {
    receipts.push([p.removedCount, p.count, p.rows[0].share]);
    if (receipts.length === 1) fight.bodies.died(second, pilot.id);
  });
  assert.ok(fight.bodies.died(held, pilot.id));
  assert.equal(fight.serialize(), undefined);
  assert.deepEqual(receipts, [[1, 1, 0.5], [1, 1, 0.5]], 'both kills paid before either row leaves the save');
  fight.update(1 / 60);
  assert.equal(receipts.length, 2);
});

test('a held raider keeps only unspent kill credit through a second Continue', async t => {
  const { state, fight, held, pilot, bus, table } = await heldRaider(t, 0.1);
  const deaths = [];
  bus.on('light:killed', p => deaths.push([p.removedCount, p.count]));
  const step = () => {
    state.simTime = ++state.tick / 60;
    fight.update(1 / 60);
  };
  for (let i = 0; i < 3; i++) step();
  assert.equal(fight.serialize().packs[0].rows[0][10], 0.05);
  for (let i = 0; i < 9; i++) step();
  assert.equal(fight.bodies.isHeld(held.id), true, 'the body is still settling after release');
  for (let load = 0; load < 2; load++) {
    const section = fight.serialize();
    assert.equal(section.packs[0].rows[0][10], 0);
    fight.deserialize(structuredClone(section));
    bus.emit('save:loaded', {});
    assert.deepEqual(state.entityList.map(e => e.id), [pilot.id]);
  }
  fight._birth(table, pilot);
  const slot = table.world.mark.CLASS.indexOf(ENEMY);
  assert.ok(slot >= 0, 'the damaged raider is still present');
  assert.equal(table.claimed(slot), false, 'expired credit cannot pay a later accident');
  const again = fight.bodies.take(`light:${slot}:${table.world.mark.GEN[slot]}`);
  assert.equal(again.hull, 8);
  assert.ok(fight.bodies.died(again, null, { origin: { kind: 'collision' } }));
  step();
  step();
  assert.deepEqual(deaths, [[1, 0]], 'one removal and no reward');
  assert.equal(fight.serialize(), undefined);
});

test('a live Rope claim survives as a free row, while a retired hull stays gone', async t => {
  const { state, fight, held } = await heldRaider(t);
  state.player.tether = { active: true, targetId: held.id };
  assert.equal(fight.serialize().packs[0].rows[0][10], 5);
  state.player.tether.active = false;
  assert.equal(fight.serialize().packs[0].rows[0][10], 0, 'serializing did not claim the live body');
  held.alive = false;
  assert.equal(fight.serialize(), undefined, 'the holder was retired before the next settle pass');
});

test('only the pilot can refresh Adventure credit during a hold', async t => {
  const { state, fight, held, ship, bus, table, slot } = await heldRaider(t);
  const ally = ship(80);
  bus.emit('combat:damage', { targetId: held.id, attackerId: state.playerId });
  state.simTime += 3;
  bus.emit('combat:damage', { targetId: held.id, attackerId: ally.id });
  assert.equal(fight.serialize().packs[0].rows[0][10], 2);
  fight.bodies.giveBack(held.id);
  assert.equal(table.world.body.CREDIT[slot], 2, 'free and saved bodies keep the same remaining time');
});

test('a delayed accident cannot cash an expired hit while the body is still settling', async t => {
  const { state, fight, held, table, slot } = await heldRaider(t, 0.1);
  state.simTime += 0.2;
  assert.ok(fight.bodies.died(held, null, { origin: { kind: 'collision' } }));
  assert.equal(table.claimed(slot), false);
});
