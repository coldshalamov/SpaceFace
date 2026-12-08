// One dying body takes the same single-pass removal as many (waste register #38): the index
// strip, version bump, id recycle, receipt, swap-pop and stale-pointer clearing all hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';

const LANES = ['ships', 'shipLike', 'asteroids', 'projectiles', 'collidables', 'damageables', 'movables'];

function laneHolds(state, id) {
  return LANES.filter((lane) => (state.entityIndex[lane] || []).some((e) => e && e.id === id));
}

function build() {
  const sim = createSimulation({ seed: 6, systems: [] });
  const ship = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 4, data: { combat: {} } });
  const rock = sim.spawn({ type: 'asteroid', pos: { x: 120, z: 0 }, radius: 8, data: {} });
  const shot = sim.spawn({ type: 'projectile', pos: { x: 30, z: 30 }, radius: 1, data: {} });
  const tail = sim.spawn({ type: 'asteroid', pos: { x: 200, z: 0 }, radius: 8, data: {} });
  return { sim, ship, rock, shot, tail };
}

function drainReceipts(sim) {
  const seen = [];
  sim.bus.on('entity:destroyed', (d) => seen.push(d));
  return seen;
}

for (const which of ['ship', 'rock', 'shot']) {
  test(`removing one ${which} immediately strips every lane, recycles the id and swap-pops`, () => {
    const { sim, ship, rock, shot, tail } = build();
    const state = sim.state;
    const target = { ship, rock, shot }[which];
    const holder = sim.spawn({ type: 'ship', pos: { x: 5, z: 5 }, radius: 4, ownerId: target.id, data: { combat: { targetId: target.id } } });
    const received = drainReceipts(sim);
    assert.ok(laneHolds(state, target.id).length > 0, 'indexed before removal');
    const before = state.entityIndex.version;
    const slot = state.entityList.indexOf(target);
    const lastBefore = state.entityList[state.entityList.length - 1];

    sim.helpers.removeEntity(target.id, { immediate: true, reason: 'test' });

    assert.equal(state.entities.get(target.id), undefined);
    assert.equal(state.entityList.includes(target), false);
    assert.deepEqual(laneHolds(state, target.id), []);
    assert.equal(state.entityIndex.version, before + 1);
    assert.ok(state.freeIds.includes(target.id), 'id is recycled');
    if (lastBefore !== target) assert.equal(state.entityList[slot], lastBefore, 'last member took the freed slot');
    assert.equal(holder.ownerId == null, true, 'ownerId cleared');
    assert.equal(holder.data.combat.targetId == null, true, 'combat target cleared');
    sim.bus.flush?.();
    sim.step?.(1 / 60);
    const receipt = received.find((r) => r.id === target.id);
    assert.ok(receipt, 'entity:destroyed receipt delivered');
    assert.equal(receipt.reason, 'test');
    assert.equal(receipt.entity, target);
    assert.ok(tail.alive !== false);
  });
}

test('lifetimeSweep removing exactly one dead body leaves the same index state', () => {
  const { sim, rock } = build();
  const state = sim.state;
  const before = state.entityIndex.version;
  rock.alive = false;
  sim.step(1 / 60);
  assert.equal(state.entities.get(rock.id), undefined);
  assert.deepEqual(laneHolds(state, rock.id), []);
  assert.ok(state.entityIndex.version >= before + 1);
  assert.ok(state.freeIds.includes(rock.id));
});
