import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runChild, floorGaps } from '../scripts/engine/behaviour-lock.mjs';

const { replays } = JSON.parse(readFileSync(new URL('../design/program/engine/replays/manifest.json', import.meta.url)));

// Fly the actual manifest launch with its unmodified pilot. The longer replays
// also cover recovery and later acts, which cannot satisfy these early promises.
for (const [boss, ticks] of [['iron_maw', 800], ['mirrorjaw_foreman', 500], ['yardmaster', 500], ['forge_regent', 500]]) {
  test(`${boss} builds pressure inside ${ticks} ticks on its Swarm replay`, async t => {
    const spec = replays.find(r => r.id === 'boss-' + boss);
    const { eventsByName: events } = await runChild({ ...spec, ticks });
    const mustHappen = { 'ai:encounterPhase': 1, 'ai:encounterCommand': 1 };
    if (boss === 'iron_maw' || boss === 'yardmaster') {
      mustHappen['ai:encounterCommand'] = 2;
    }
    if (boss === 'yardmaster') {
      mustHappen['ai:reinforcementScheduled'] = 1;
      mustHappen['ai:reinforcementSpawned'] = 2;
      assert.equal(events['capitalBoss:wingRequested'], 1, 'the score owns one wing across pressure and act changes');
    }
    // SIM-MAW-THIRDS: in Swarm the Maw comes alone (its screen stayed in Adventure, and its
    // reinforcement package is refused with it), so the pressure replay must never ask the
    // score for a wing or schedule a reinforcement.
    if (boss === 'iron_maw') {
      assert.equal(events['capitalBoss:wingRequested'] ?? 0, 0, 'the Maw comes alone in Swarm: no wing is requested');
      assert.equal(events['ai:reinforcementScheduled'] ?? 0, 0, 'the Maw comes alone in Swarm: no reinforcement is scheduled');
    }
    t.diagnostic(JSON.stringify(Object.fromEntries(Object.entries(events).filter(([k]) =>
      k.startsWith('ai:encounter') || k.startsWith('ai:reinforcement') || k === 'entity:killed' || k === 'capitalBoss:actChanged'))));
    assert.deepEqual(floorGaps({ mustHappen }, events), []);
  });
}
