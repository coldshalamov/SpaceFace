import test from 'node:test';
import assert from 'node:assert/strict';
import { openRound } from './helpers/swarm-pressure.mjs';

test('a hook, blackout or first pin keeps its own warning and an aggressive champion', () => {
  for (const wave of [9, 13, 14]) {
    for (const arenaId of ['helios_core', 'lagrange_crucible']) {
      const h = openRound({ wave, arenaId });
      try {
        const debut = h.plan.schedule.find(e => e.debut);
        assert.ok(h.live().some(e => e.data.ai.huntPlayer));
        assert.ok(!h.live().some(e => e.data.lootTableId === debut.enemyId));
        h.step(debut.atTick);
        const champion = h.live().find(e => e.data.swarmAffix);
        assert.equal(champion?.data.lootTableId, debut.enemyId, arenaId + ' round ' + wave);
        assert.ok(['hasted', 'volatile'].includes(champion.data.swarmAffix));
        assert.ok(!champion.data.swarmAffix2);
      } finally {
        h.dispose();
      }
    }
  }
});
