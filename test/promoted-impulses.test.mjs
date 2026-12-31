import test from 'node:test';
import assert from 'node:assert/strict';
import { lineFight } from './helpers/swarmLineFight.mjs';
import { seedForHand } from './helpers/swarmPowerFight.mjs';
import { weapons } from '../src/systems/weapons.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { swarmElites } from '../src/systems/swarmElites.js';

const systems = { beforeContact: [swarmElites, tumbleStates], afterContact: [weapons] };
const ram = ['juggernaut_shield', 'juggernaut_plating'];

test('Battering Ram kicks a fighter promoted on the kill tick as hard as one already in Rapier', async t => {
  const seed = seedForHand(ram), delta = [];
  for (const fresh of [false, true]) {
    const h = await lineFight(t, seed, ram, systems);
    const { sim, state } = h;
    h.spawn(85, 0);
    assert.ok(sim.helpers.pack.spawn({ enemyId: 'reaver_pirate', swarm: true, x: 85, z: 85 }));
    let witness, before, killedAt;
    function promote() {
      witness = sim.registry.get('battle').bodies.take(`light:1:${sim.helpers.lightTable().world.mark.GEN[1]}`);
    }
    sim.bus.on('light:killed', e => {
      if (!e.rows.some(d => d.how === 'ram')) return;
      killedAt = state.tick;
      if (fresh) promote();
      before = witness.vel.z;
    });
    h.down('KeyW');
    h.down('ShiftLeft');
    sim.runTicks(20);
    if (!fresh) promote();
    for (let i = 0; i < 12 && !killedAt; i++) sim.step();
    assert.ok(killedAt && witness.alive);
    sim.step();
    assert.deepEqual(h.pairs.map(p => p.id), ['battering_ram']);
    assert.ok(witness.shield < 30 && witness.vel.z > 60);
    const dv = witness.vel.z - before;
    delta.push(dv);
    sim.runTicks(5);
    assert.ok(Math.abs(witness.vel.z - before - dv) < 2, 'no second push after the body joins Rapier');
  }
  assert.ok(Math.abs(delta[0] - delta[1]) < 1, delta.join(', '));
});

test('two first-step impulses belong only to the current promoted life', async t => {
  for (const route of ['new', 'live', 'replaced', 'regrab', 'killed']) {
    const h = await lineFight(t, 7, [], systems), { sim, player } = h;
    h.spawn(150, 0);
    sim.step();
    const bodies = sim.registry.get('battle').bodies, port = sim.helpers.combatPhysics;
    const key = `light:0:${sim.helpers.lightTable().world.mark.GEN[0]}`;
    let body = bodies.take(key);
    if (route === 'live' || route === 'regrab') sim.step();
    const gen = body.occupantGeneration, initial = body.vel.z;
    for (const speed of [15, 25]) {
      assert.ok(port.applyImpulse({ entityId: body.id, impulse: { x: 0, z: speed * body.mass }, tag: 'blast' }));
    }
    if (route === 'replaced' || route === 'regrab') {
      bodies.giveBack(body.id);
      body = bodies.take(key);
      assert.notEqual(body.occupantGeneration, gen);
      if (route === 'regrab') assert.ok(port.applyImpulse({ entityId: body.id, impulse: { x: 0, z: 10 * body.mass }, tag: 'next' }));
    } else if (route === 'killed') {
      sim.helpers.routeCombatDamage({ attackerId: player.id, targetId: body.id,
        packet: { channels: { kinetic: 1000 }, hit: { pos: body.pos } }, origin: { kind: 'weapon', id: 'test' } });
    }
    const expected = route === 'new' || route === 'live' ? 40 : route === 'regrab' ? 10 : 0;
    for (let i = 0; i < 4; i++) {
      sim.step();
      assert.ok(Math.abs(body.vel.z - initial - expected) < 1, `${route} tick ${i}, got ${body.vel.z - initial}`);
    }
    assert.equal(h.deaths.length, route === 'killed' ? 1 : 0);
  }
});
