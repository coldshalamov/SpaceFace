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
import { save } from '../../src/save/saveSystem.js';
import { validatePhysicsSavePayload } from '../../src/save/physicsSaveValidation.js';

test('a held raider saves only as a free pack member, never as a second native body at a reusable ID', async t => {
  await preloadBattleCore();
  const state = createGameState(47);
  state.mode = 'flight';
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
  const ctx = { state, bus: createBus(), helpers: { spawnEntity }, registry: { get: key => systems[key] } };
  const { battle: fight, physics: physicsOwner, save: campaign } = systems;
  fight.init(ctx);
  physicsOwner.init(ctx);
  campaign.init(ctx);
  t.after(() => { campaign.destroy(); physicsOwner.destroy(); fight.destroy(); });
  fight.deserialize({ v: 1, packs: [{ id: 'raid', factionId: 'faction_reach', share: 0.5, xp: 1,
    cleared: true, next: 1, left: 0, wave: 1, wait: 0,
    rows: [['reaver_pirate', 40, 0, 0, 0, 1, 0, 8, 0, 0, 0, 0]] }] });
  fight.placePacks();
  const table = fight._ensureTable();
  fight._birth(table, pilot);
  const { CLASS, GEN } = table.world.mark;
  const slot = CLASS.indexOf(ENEMY);
  const held = fight.bodies.take(`light:${slot}:${GEN[slot]}`);
  assert.ok(held?.data.lightRow);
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
