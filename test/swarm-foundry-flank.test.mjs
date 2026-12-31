import assert from 'node:assert/strict';
import test from 'node:test';
import { foundryGatehouseBay, foundryHallJoined } from '../src/data/foundryHall.js';
import { SWARM_MIN_ARRIVAL_WU } from '../src/data/swarmMode.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { findSwarmArrival } from '../src/systems/swarmSafety.js';
import { ARENA, room, tick, liveHostiles } from './helpers/swarmCourse.mjs';

function hearth(wave, seed, origin) {
  const h = room(seed, wave);
  Object.assign(h.player.pos, origin);
  const hall = ensureFoundryHall(h.state);
  const plan = planWave({ seed, arenaId: ARENA, wave, ruleset: 'swarm' });
  h.bus.emit('run:wavePlanned', { wave, plan });
  h.bus.emit('run:waveStarted', { wave });
  return { h, hall, plan };
}

for (const wave of [2, 3]) {
  test(`Foundry round ${wave} puts its rear Wasps on the other side while keeping the opening gate`, () => {
    for (const [seed, start] of [[7, { x: 0, z: 0 }], [73311, { x: -1900, z: -2200 }]]) {
      const { h, hall, plan } = hearth(wave, seed, start);
      const expected = plan.schedule.find(e => e.gateGroup === 'rear' && e.enemyId === 'wasp_swarmer');
      assert.equal(expected.count, wave === 2 ? 5 : 3);
      const lead = liveHostiles(h);
      assert.equal(lead.length, wave === 2 ? 5 : 1);
      assert.ok(lead.every(e => e.pos.x < start.x), 'the opening group still uses the gatehouse');
      if (wave === 3) assert.equal(lead[0].data.lootTableId, 'detonator_dart');
      const rear = () => liveHostiles(h).filter(e => e.data.swarmGateGroup === 'rear'
        && e.data.lootTableId === 'wasp_swarmer');
      for (let i = 0; i < 300 && rear().length < expected.count; i++) tick(h);
      const pack = rear();
      assert.equal(pack.length, expected.count);
      assert.ok(h.state.tick >= expected.atTick);
      for (const { pos, radius } of pack) {
        const dx = pos.x - start.x, dz = pos.z - start.z;
        assert.ok(dx > Math.abs(dz), 'the pack cannot feed the same firing lane');
        assert.ok(Math.hypot(dx, dz) > SWARM_MIN_ARRIVAL_WU + radius);
        assert.ok(foundryHallJoined(hall, start.x, start.z, pos.x, pos.z));
        assert.ok(hall.doors.some(door => Math.hypot(pos.x - door.pos.x, pos.z - door.pos.z) < 170));
      }
      for (const axis of ['x', 'z']) {
        const span = Math.max(...pack.map(e => e.pos[axis] + e.radius))
          - Math.min(...pack.map(e => e.pos[axis] - e.radius));
        assert.ok(span <= 121, 'a single Shove can catch the group');
      }
      const flare = h.state.entityList.find(e => e.data?.swarmGateFlare && e.data.gateGroup === 'rear');
      assert.ok(flare && pack.some(e => e.pos.x === flare.pos.x && e.pos.z === flare.pos.z),
        'the lamp marks the actual entrance');
    }
  });
}

test('a blocked flank keeps the ordinary safe door and never moves the pilot', () => {
  const start = { x: 0, z: 0 };
  const { h, hall } = hearth(2, 42, start);
  const proposed = { x: 0, z: 320 };
  let checked = 0;
  const opts = { ingress: true, flank: true, require: p => {
    if (p.x > 0) checked++;
    return p.x < 0;
  } };
  const seat = findSwarmArrival(h.state, proposed, 12, opts);
  assert.ok(checked > 0, 'tried the other side first');
  assert.ok(seat && foundryGatehouseBay(hall, seat.x, seat.z));
  assert.equal(h.player.pos.x, start.x);
  assert.equal(h.player.pos.z, start.z);
});
