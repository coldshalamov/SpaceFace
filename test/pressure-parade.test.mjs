import test from 'node:test';
import assert from 'node:assert/strict';
import { openRound } from './helpers/swarm-pressure.mjs';

test('the first Dart has a solo tell, followed by a file down its return bearing', () => {
  for (const arenaId of ['helios_core', 'lagrange_crucible', 'cryo_drift', 'the_hive']) {
    const h = openRound({ wave: 3, arenaId });
    try {
      const [lead] = h.live();
      assert.equal(lead.data.lootTableId, 'detonator_dart');
      const first = h.plan.schedule.find(e => e.enemyId === 'wasp_swarmer');
      assert.equal(first.gateGroup, h.plan.schedule[0].gateGroup);
      h.step(first.atTick - 1);
      assert.deepEqual(h.live().map(e => e.id), [lead.id]);
      h.step();
      const targets = h.live().filter(e => e.data.lootTableId === first.enemyId);
      assert.equal(targets.length, 3, arenaId);
      const [near, mid, far] = targets.map(e => e.pos);
      const dx = far.x - near.x, dz = far.z - near.z;
      const depth = Math.hypot(dx, dz);
      assert.ok(depth > 75, arenaId + ' has room for a piercing shot');
      for (const p of [lead.pos, mid]) {
        const offLine = Math.abs((p.x - near.x) * dz - (p.z - near.z) * dx) / depth;
        assert.ok(offLine < 1, arenaId + ' lateral offset ' + offLine);
      }
      assert.ok((lead.pos.x - near.x) * dx + (lead.pos.z - near.z) * dz < 0);
      for (let tick = 0; tick < 900 && !h.clears.length; tick++) {
        for (const e of h.live()) h.kill(e);
        h.step();
      }
      assert.equal(h.clears[0]?.killed, h.plan.swarm.killTarget);
    } finally {
      h.dispose();
    }
  }
});
