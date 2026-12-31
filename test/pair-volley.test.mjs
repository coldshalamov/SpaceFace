import assert from 'node:assert/strict';
import test from 'node:test';
import { withBankStone } from '../src/core/surfaceContact.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { fight } from './helpers/swarmGunFight.mjs';

test('a white-hot Ricochet twin keeps piercing after its last bounce', async t => {
  const { sim, kill, fire } = await fight(t, { seed: 5, nodes: ['gunner_plus_shot', 'gunner_bounce'] });
  kill(10);
  const { state } = sim;
  sim.spawn({ type: 'asteroid', collides: true, radius: 38, mass: 4000,
    pos: { x: 270, z: 8 }, hull: 400, data: withBankStone({}) });
  const [shot] = fire(1);
  const originals = shot.shots.map(b => b.id);
  let twin;
  for (let tick = 0; tick < 40 && !twin; tick++) {
    sim.step();
    twin = state.entityIndex.projectiles.find(p => p.data.splitOnce && !originals.includes(p.id));
  }
  assert.ok(twin?.data.hotStreak);
  const twinId = twin.id, hits = [];
  sim.bus.on('projectile:hit', p => { if (p.projectileId === twinId) hits.push(p.targetId); });
  const speed = Math.hypot(twin.vel.x, twin.vel.z);
  const targets = [60, 118].map(d => {
    const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: twin.pos.x + d * twin.vel.x / speed, z: twin.pos.z + d * twin.vel.z / speed });
    spec.data.ai.huntPlayer = true;
    return sim.spawn(spec);
  });
  sim.runTicks(30);
  assert.deepEqual(hits, targets.map(b => b.id));
});
