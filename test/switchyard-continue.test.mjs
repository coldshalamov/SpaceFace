import assert from 'node:assert/strict';
import test from 'node:test';
import { bootRealPath, writeRealPathInput } from '../scripts/lib/bench/realPath.mjs';
import { serializeCombatState } from '../src/combat/persistence.js';
import { SWITCHYARD_CARS, TETHYS_SWITCHYARD as yard, TETHYS_SWITCHYARD_SECTOR_ID as sector } from '../src/data/environmentalMachinery.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { save } from '../src/save/saveSystem.js';
import { combat } from '../src/systems/combat.js';
import { environmentalMachinery } from '../src/systems/environmentalMachinery.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { world } from '../src/systems/world.js';

const cars = list => list.filter(e => e.alive !== false && e.data?.switchyardCarId);
function census(list) {
  const bodies = cars(list);
  assert.deepEqual(bodies.map(e => e.data.switchyardCarId).sort(), SWITCHYARD_CARS.map(s => s.id).sort());
  return new Map(bodies.map(e => [e.data.switchyardCarId, e]));
}

test('Continue adopts the moving train and the tethered derailment through repair', async () => {
  const pos = sectorLocalToGlobalForSector({ x: -500, z: -500 }, sector);
  const host = await bootRealPath({
    seed: 7101,
    systems: ['actions', 'flightV3', environmentalMachinery, 'physics', combat, tetherGameplay, world, save],
    hulls: [{ hullId: 'ship_kestrel', pos, isPlayer: true, factionId: 'faction_free' }],
  });
  try {
    const { state, runtime, bus, player } = host;
    const saver = runtime.getSystem('save');
    const ledger = () => state.world.discovery[sector].switchyard;
    const spills = () => state.entityList.filter(e => e.alive && e.type === 'payload'
      && e.data?.payloadType === 'jettisoned_cargo' && e.data.ownerId === yard.ownerId);
    runtime.getSystem('world').enterSector(sector);
    player.pos = { ...pos };
    host.step(3);
    const fault = 'main_car_0';
    const target = census(state.entityList).get(fault);
    target.hull -= 15;
    bus.emit('combat:damage', { targetId: target.id, attackerId: player.id });
    assert.equal(ledger().cars[fault].state, 'derailed');
    const input = writeRealPathInput(state);
    player.pos = { x: target.pos.x - 72, z: target.pos.z };
    player.vel = { x: 0, z: 0 };
    host.step(2);
    input.tetherMode = 'cursor';
    input.aimIntentActive = true;
    input.aimWorld = { ...target.pos };
    input.actions.tetherFire = true;
    host.step(1);
    input.actions.tetherFire = false;
    host.step(1);
    assert.equal(state.player.tether.targetId, target.id, 'latched before save');
    assert.equal(spills().length, 1);
    const data = JSON.parse(JSON.stringify(saver.serializeData()));
    const saved = census(data.entities.persistent);
    const lineId = state.player.tether.attachmentId;
    assert.deepEqual(data.combat.attachments.byId[lineId].targetRef, { kind: 'persistent', saveId: String(target.id) });
    // A missing row (including an exhausted transient budget) or recycled id cannot bind.
    const cargo = saved.get(fault);
    for (const rows of [[], [{ ...cargo, occupantGeneration: cargo.occupantGeneration + 1 }]]) {
      assert.equal(serializeCombatState(state, null, rows).attachments.byId[lineId], undefined);
    }
    const result = saver._restore(data, 'quick');
    assert.equal(result.restored, true);
    const restored = census(state.entityList);
    assert.ok(restored.get(fault) !== target);
    for (const [key, body] of restored) {
      const row = saved.get(key);
      assert.equal(body.id, row.id);
      assert.equal(body.hull, row.hull);
      for (const axis of ['x', 'z']) {
        assert.equal(body.pos[axis], row.pos[axis]);
        assert.equal(body.vel[axis], row.vel[axis]);
      }
    }
    const rolling = 'main_car_1';
    const s = ledger().cars[rolling].s;
    host.step(2);
    assert.ok(ledger().cars[rolling].s > s);
    for (const key of [fault, rolling]) {
      const before = saved.get(key).pos, after = restored.get(key).pos;
      assert.ok(Math.hypot(after.x - before.x, after.z - before.z) > 0.01, key + ' keeps moving');
    }
    assert.equal(state.player.tether.targetId, restored.get(fault).id, 'still attached after Continue');
    assert.equal(ledger().cars[fault].state, 'derailed');
    const adopted = census(state.entityList);
    for (const [key, body] of restored) assert.ok(adopted.get(key) === body);
    const again = JSON.parse(JSON.stringify(saver.serializeData()));
    assert.equal(saver._restore(again, 'quick').restored, true);
    host.step(2);
    const resumed = census(state.entityList);
    const car = resumed.get(fault);
    assert.equal(state.player.tether.targetId, car.id);
    assert.equal(state.combat.attachments.byId[lineId].targetGeneration, car.occupantGeneration);
    assert.equal(car.hull, yard.carHull - 15);
    assert.equal(spills().length, 1, 'repeated Continue neither loses nor duplicates the spill');
    // Stage the assigned ship beside the fault and bring the deadline forward.
    // The ordinary fixed steps must start the tow and complete it exactly once.
    const repairs = [];
    bus.on('tethysSwitchyard:rerailed', event => repairs.push(event.carId));
    const crew = state.entityList.find(e => e.alive && e.data?.switchyardCrewId
      && ledger().crew[e.data.switchyardCrewId].targetCarId === fault);
    assert.ok(crew);
    crew.pos = { x: car.pos.x + 80, z: car.pos.z };
    ledger().cars[fault].reRailAtS = state.simTime;
    host.step(1);
    assert.equal(ledger().cars[fault].state, 'rerailling');
    host.step(Math.ceil(yard.reRailTowS / host.dt) + 3);
    assert.deepEqual(repairs, [fault]);
    assert.equal(ledger().cars[fault].state, 'railed');
    assert.equal(car.hull, yard.carHull);
    assert.ok(!car.data.switchyardDerailed);
    assert.equal(state.player.tether.targetId, car.id, 'the repaired car is still on the line');
    const repaired = census(state.entityList);
    for (const [key, body] of resumed) assert.ok(repaired.get(key) === body);
  } finally {
    host.dispose();
  }
});
