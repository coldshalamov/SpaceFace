import assert from 'node:assert/strict';
import test from 'node:test';
import { create47aEncounter } from '../scripts/lib/47a-handoff.mjs';
import { planNpcFieldDeploy } from '../src/ai/npcFieldDeploy.js';
import { createBus } from '../src/core/eventBus.js';
import { FIELD_DEFS } from '../src/data/fields.js';

// Pilot and spindle positions just before the gunner enters the long and
// reeled tow runs. The old station-relative approach plowed both loads.
for (const [tow, px, pz, sx, sz] of [
  ['long', -44.42, 25.25, -145.96, 17.77],
  ['reeled', -26.4, 34.18, -50.94, 8.84],
]) {
  test(`47-A ${tow} tow faces an armed approach without starting inside the plow`, () => {
    const pilot = { id: 1, type: 'ship', alive: true, pos: { x: px, z: pz } };
    const load = { id: 2, type: 'payload', alive: true, pos: { x: sx, z: sz },
      data: { scenarioActorId: 'evidence_spindle_47a' } };
    const guard = { id: 3, type: 'ship', team: 1, alive: true, pos: { x: 1900, z: 760 }, radius: 10,
      data: { scenarioActorId: 'scavenger_harasser', _liveColdStartActivated: true,
        weapons: [{ range: 240 }], ai: { doctrine: 'scavenger' } } };
    const station = { id: 4, type: 'station', data: { stationId: 'station_helios' }, pos: { x: 1280, z: -420 } };
    const entityList = [pilot, load, guard, station];
    const state = { playerId: pilot.id, entityList, entities: new Map(entityList.map(e => [e.id, e])), story: {} };
    const route = create47aEncounter({ state, bus: createBus() }, null, {});
    route.stage();
    const dx = px - guard.pos.x, dz = pz - guard.pos.z;
    assert(Math.hypot(dx, dz) <= guard.data.weapons[0].range);
    assert.equal(guard.rot, Math.atan2(dz, dx));
    assert(Math.hypot(sx - guard.pos.x, sz - guard.pos.z) > FIELD_DEFS.cone.radius + FIELD_DEFS.cone.originGap);
    assert.equal(planNpcFieldDeploy(guard, state).action, 'off');
    assert.deepEqual(pilot.pos, { x: px, z: pz });
    assert.deepEqual(load.pos, { x: sx, z: sz });

    // The approach sets only the entry. A gunner that closes on the load
    // retains control of its movement and the real combat cone.
    guard.pos = { x: px - dx / 4, z: pz - dz / 4 };
    route.stage();
    assert.equal(planNpcFieldDeploy(guard, state).massId, load.id);
  });
}

test('47-A pilot sidesteps a belt crossing and resumes once the rock recedes', () => {
  // The two ends straddle the path of rock 65. Its 17 WU/s drift reaches
  // the tow in seven seconds. The pilot should take both ends to one side.
  const pilot = { id: 1, type: 'ship', alive: true, radius: 12, pos: { x: 337, z: 71 }, vel: { x: 0, z: 0 } };
  const load = { id: 310, type: 'payload', alive: true, radius: 10, pos: { x: 333, z: 99 },
    vel: { x: 0, z: 0 }, data: { scenarioActorId: 'evidence_spindle_47a' } };
  const rock = { id: 65, type: 'asteroid', alive: true, radius: 40, pos: { x: 453, z: 79 }, vel: { x: -17, z: 0 } };
  const station = { id: 4, type: 'station', data: { stationId: 'station_helios' }, pos: { x: 1280, z: -420 } };
  const entityList = [pilot, load, rock, station];
  const state = { playerId: pilot.id, entityList, entities: new Map(entityList.map(e => [e.id, e])),
    story: {}, combat: {}, simTime: 169 };
  const route = create47aEncounter({ state, bus: createBus() }, null, { hostileCombatFire: 2 }, { snapshot: () => [] });
  const avoid = route.steer(10140, {});
  assert(Math.abs(avoid.moveX) < 1e-6 && avoid.moveZ > 0);
  rock.vel.x = 17;
  assert(route.steer(10152, {}).moveX > 0);
});
