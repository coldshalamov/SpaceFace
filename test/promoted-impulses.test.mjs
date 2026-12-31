import test from 'node:test';
import assert from 'node:assert/strict';
import { lineFight } from './helpers/swarmLineFight.mjs';
import { seedForHand } from './helpers/swarmPowerFight.mjs';
import { weapons } from '../src/systems/weapons.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { swarmElites } from '../src/systems/swarmElites.js';

const systems = { beforeContact: [swarmElites, tumbleStates], afterContact: [weapons] };
const ram = ['juggernaut_shield', 'juggernaut_plating'];

test('Battering Ram gives the same kick before, on and after a fighter changes physics', async t => {
  const seed = seedForHand(ram), delta = [];
  let referenceTick;
  for (const route of ['on contact', 'already flying', 'still in the pack']) {
    const h = await lineFight(t, seed, ram, systems);
    const { sim, state } = h;
    h.spawn(85, 0);
    assert.ok(sim.helpers.pack.spawn({ enemyId: 'reaver_pirate', swarm: true, x: 85, z: 85 }));
    let witness, before, killedAt;
    const table = () => sim.helpers.lightTable().world;
    function promote() {
      witness = sim.registry.get('battle').bodies.take(`light:1:${table().mark.GEN[1]}`);
      assert.ok(witness?.alive, route);
    }
    sim.bus.on('light:killed', e => {
      if (!e.rows.some(d => d.how === 'ram')) return;
      killedAt = state.tick;
      if (route === 'on contact') promote();
      before = witness ? witness.vel.z : table().body.VZ[1];
    });
    h.down('KeyW');
    h.down('ShiftLeft');
    // Measure the contact once. A faster launch can already have killed
    // the Wasp by the old fixed time for taking the Reaver out of the pack.
    if (route === 'already flying') {
      sim.runTicks(referenceTick - state.tick - 1);
      assert.equal(killedAt, undefined);
      promote();
    }
    for (let i = 0; i < 45 && !killedAt; i++) sim.step();
    assert.ok(killedAt, route);
    referenceTick ??= killedAt;
    assert.equal(killedAt, referenceTick);
    sim.step();
    assert.deepEqual(h.pairs.map(p => p.id), ['battering_ram']);
    if (route === 'still in the pack') {
      assert.ok(table().body.SHIELD[1] < 30, 'the shock reached the row before promotion');
      promote();
    }
    const dv = witness.vel.z - before;
    t.diagnostic(JSON.stringify({ route, killedAt, before, dv, shield: witness.shield }));
    assert.ok(witness.shield < 30 && witness.vel.z > 60, route);
    delta.push(dv);
    sim.runTicks(5);
    assert.ok(Math.abs(witness.vel.z - before - dv) < 2, 'no second push after the body joins Rapier');
  }
  assert.ok(Math.max(...delta) - Math.min(...delta) < 1, delta.join(', '));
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
