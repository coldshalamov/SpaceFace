import test from 'node:test';
import assert from 'node:assert/strict';
import { FOUNDRY_DOOR_NEAR_WU } from '../src/data/foundryHall.js';
import { SWARM_SPAWN_RETRY_TICKS } from '../src/systems/swarmSafety.js';
import { openRound } from './helpers/swarm-pressure.mjs';

test('a hook, blackout or first pin keeps its own warning and an aggressive champion', () => {
  for (const wave of [9, 13, 14]) {
    for (const arenaId of ['helios_core', 'lagrange_crucible']) {
      const h = openRound({ wave, arenaId });
      try {
        const debut = h.plan.schedule.find(e => e.debut);
        assert.ok(h.live().some(e => e.data.ai.huntPlayer));
        // No flight system moves the opening Wasps out of the gatehouse here.
        // Take the fight toward the east partition so the next pack has a clear door.
        if (arenaId === 'helios_core') h.pilot.pos.x += FOUNDRY_DOOR_NEAR_WU;
        h.step(debut.atTick - 1);
        assert.ok(!h.live().some(e => e.data.lootTableId === debut.enemyId));
        assert.ok(!h.live().some(e => e.data.swarmAffix));
        h.step();
        const arrivals = h.live().filter(e => e.data.lootTableId === debut.enemyId);
        assert.equal(arrivals.length, 1, arenaId + ' solo debut on round ' + wave);
        const [champion] = arrivals;
        assert.deepEqual(h.live().filter(e => e.data.swarmAffix).map(e => e.id), [champion.id]);
        assert.ok(['hasted', 'volatile'].includes(champion.data.swarmAffix));
        assert.ok(!champion.data.swarmAffix2);
      } finally {
        h.dispose();
      }
    }
  }
});

test('a full Foundry gatehouse delays the first Ghost without spending its affix', t => {
  const h = openRound({ wave: 13, arenaId: 'helios_core' });
  t.after(h.dispose);
  const debut = h.plan.schedule.find(e => e.debut);
  const attempts = [];
  h.bus.on('run:waveMaterialized', e => {
    if (e.enemyId === 'quiet_ghost') attempts.push(e.admitted);
  });
  h.step(debut.atTick);
  assert.deepEqual(attempts, [0]);
  assert.ok(!h.live().some(e => e.data.swarmAffix));
  h.pilot.pos.x += FOUNDRY_DOOR_NEAR_WU;
  h.step(SWARM_SPAWN_RETRY_TICKS);
  assert.deepEqual(attempts, [0, 1]);
  const [ghost] = h.live().filter(e => e.data.lootTableId === 'quiet_ghost');
  assert.ok(['hasted', 'volatile'].includes(ghost.data.swarmAffix));
});
