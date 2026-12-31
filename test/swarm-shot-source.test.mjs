import test from 'node:test';
import assert from 'node:assert/strict';
import { fight } from './helpers/swarmGunFight.mjs';
import * as L from '../src/core/battle/battleLayout.js';

for (const recycled of [false, true]) {
  test(`the pilot's shield identifies the ${recycled ? 'retired' : 'live'} Wasp without changing native kill credit`, async t => {
    const { sim, ship, fire } = await fight(t, { seed: 95, cards: 0, nodes: ['gunner_plus_shot', 'juggernaut_shield'] });
    const { state, bus } = sim;
    state.run.wave = 3;
    const damage = [];
    bus.on('combat:damage', p => {
      if (p.targetId === ship.id) damage.push({ attacker: p.attackerId, source: p.origin?.lightShooter, shield: p.shieldDamage });
    });
    assert.ok(sim.helpers.pack.spawn({ enemyId: 'wasp_swarmer', swarm: true, x: 290, z: 0 }));
    fire(1, -300, 0);
    const table = sim.registry.get('battle')._ensureTable();
    const { h, shot, mark } = table.world;
    for (let n = 0; n < 220 && h[L.H_QN] === 0; n++) sim.step();
    assert.equal(h[L.H_QN], 1);
    const slot = shot.Q_SHOOTER[0] - 1, life = mark.GEN[slot];
    assert.equal(shot.Q_SHOOTER_GEN[0], life);
    if (recycled) mark.GEN[slot]++;
    for (let n = 0; n < 25 && !damage.length; n++) sim.step();
    assert.equal(damage.length, 1);
    assert.equal(damage[0].attacker, null);
    assert.ok(damage[0].shield > 0);
    assert.equal(damage[0].source, recycled ? undefined : 'light:' + slot + ':' + life);
  });
}
