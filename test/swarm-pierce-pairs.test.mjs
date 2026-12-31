import assert from 'node:assert/strict';
import test from 'node:test';
import { actions } from '../src/systems/actions.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { weapons } from '../src/systems/weapons.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { physics } from '../src/core/physics.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { swarmDoorFittings } from '../src/ui/swarmDoorTraits.js';
import { combatantRuntimeForEntity } from '../src/combat/runtime.js';
import { fight } from './helpers/swarmPowerFight.mjs';
import { swarmChain, swarmHotStreakLive } from '../src/systems/swarmChain.js';
import { runXpForLevel } from '../src/core/runState.js';

const SHOT = 'gunner_plus_shot', FLAME = 'gunner_flame', PIERCE = 'gunner_pierce';
const starter = NEW_GAME_STARTERS.find(s => s.shipId === 'ship_kestrel');
const REAVER = 'reaver_pirate';
async function room(t, seed, cards) {
  const h = fight(t, cards, { seed, beforeArena: [actions, flightV3, tumbleStates, collisionConsequences, weapons],
    beforeBattle: [physics], afterCombat: [swarmChain], fittings: swarmDoorFittings(starter) });
  const { state, sim } = h;
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  assert.ok(await sim.registry.get('physics').prepareBackend(state, { reset: true }));
  const passes = [], wakes = [];
  sim.bus.on('projectile:pierced', p => passes.push({ ...p, tick: state.tick }));
  sim.bus.on('hazard:fireWake', e => wakes.push({ tick: state.tick, ...e }));
  const reaver = (x, z) => assert.ok(sim.helpers.pack.spawn({ enemyId: REAVER, swarm: true, x, z }));
  function fire(x = 300) {
    const input = sim.registry.get('input');
    input.ingestLaneDomEvent({ type: 'cursorProjection', x, z: 0, active: true });
    input.ingestLaneDomEvent({ type: 'mousedown', button: 0 });
    sim.step();
    input.ingestLaneDomEvent({ type: 'mouseup', button: 0 });
    return state.entityIndex.projectiles.filter(p => p.ownerId === h.player.id);
  }
  return Object.assign(h, { fire, reaver, passes, wakes });
}

for (const full of [true, false]) {
  test(`LANCE WALL: two piercing lanes hit a ${full ? 'full' : 'light'} Reaver for a third time`, async t => {
    const h = await room(t, 1, [SHOT, PIERCE]);
    const target = full ? h.fullEnemy(REAVER, 110, 0) : h.reaver(110, 0);
    h.sim.step();
    h.fire();
    h.sim.runTicks(26);
    assert.equal(h.passes.length, 2);
    const [a, b] = h.passes;
    assert.equal(a.targetId, b.targetId);
    assert.equal(a.rootAttackId, b.rootAttackId);
    assert.notDeepEqual([a.projectileId, a.projectileGeneration], [b.projectileId, b.projectileGeneration]);
    assert.deepEqual(h.pairs.map(p => p.id), ['lance_wall']);
    if (target) {
      assert.equal(h.hits.filter(([id, owner, kind]) =>
        id === target.id && owner === h.player.id && kind === 'pair_lance_wall').length, 1);
      assert.ok(combatantRuntimeForEntity(h.state, target)?.statuses?.status_tumbling);
    } else {
      const { body } = h.sim.helpers.lightTable().world;
      assert.equal(body.SHIELD[0], 50 - 3 * a.damage);
      assert.ok(body.TUMBLE[0] > 0.6 && body.TUMBLE[0] < 1);
      assert.ok(body.CREDIT[0] > 0);
    }
    assert.equal(h.wakes.length, 0);
  });

  test(`BURN THROUGH: fire exits the back of a ${full ? 'full' : 'light'} Reaver and hits both kinds of ship`, async t => {
    const h = await room(t, 7, [PIERCE, FLAME]);
    const first = full ? h.fullEnemy(REAVER, 110, 0) : h.reaver(110, 0);
    const inside = full ? 0 : 1, outside = inside + 1;
    h.reaver(190, 32);
    h.reaver(190, -64);
    const flank = h.fullEnemy(REAVER, 200, -27);
    h.sim.step();
    const { body } = h.sim.helpers.lightTable().world;
    h.fire();
    h.sim.runTicks(26);
    assert.equal(h.passes.length, 1);
    assert.deepEqual(h.wakes.map(e => e.kind), ['fire']);
    assert.deepEqual(h.pairs.map(p => p.id), ['burn_through']);
    assert.equal(flank.shield, 38);
    assert.ok(combatantRuntimeForEntity(h.state, flank)?.statuses?.status_burning);
    assert.equal(body.SHIELD[inside], 38);
    assert.ok(body.BURN[inside] > 2.5 && body.BURN[inside] < 3);
    assert.equal(body.SHIELD[outside], 50);
    assert.equal(body.BURN[outside], 0);
    if (full) assert.equal(h.hits.filter(([id]) => id === first.id).length, 1);
    else assert.equal(body.SHIELD[0], 50 - h.passes[0].damage, 'the pierced hull cannot take its own fire cone');
  });
}

for (const paired of [false, true]) {
  test(`a lone Reaver cannot earn its own BURN THROUGH ${paired ? 'with' : 'without'} Flame`, async t => {
    const h = await room(t, 7, paired ? [PIERCE, FLAME] : [PIERCE]);
    h.reaver(110, 0);
    h.sim.step();
    h.fire();
    h.sim.runTicks(24);
    assert.equal(h.passes.length, 1);
    assert.equal(h.pairs.length, 0);
    assert.equal(h.wakes.length, paired ? 1 : 0);
    const { body } = h.sim.helpers.lightTable().world;
    assert.equal(body.SHIELD[0], 50 - h.passes[0].damage);
    assert.equal(body.TUMBLE[0], 0);
  });
}

test('Hot Streak fans through four lives, earning each pair at most once per life from one trigger', async t => {
  const h = await room(t, 429, [SHOT, SHOT, PIERCE, FLAME]);
  const { sim, state } = h, { bus } = sim;
  const enter = nextPhase => bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase, reason: 'test', tick: state.tick });
  state.run.wave = 5;
  bus.emit('run:awardRequested', { xp: runXpForLevel(state.run.level + 1) - state.run.xp, reason: 'kill' });
  bus.emit('swarm:bossDown', { wave: 5 });
  enter('cleanup'); enter('draft');
  const index = state.run.pilot.offer.cards.indexOf('legendary_chain_feeder');
  assert.ok(index >= 0);
  bus.emit('run:pilotCardRequested', { index });
  enter('wave_intro'); enter('active');

  // Earn the chain with the starter gun. Then shoot in the opposite direction, clear of the wrecks.
  h.spawn(95, 0);
  for (const [x, z] of [[145, 14], [170, 28], [185, 55], [206, 16], [210, 46], [228, 37]]) {
    h.spawn(x, z); h.spawn(x, -z);
  }
  sim.step();
  h.fire();
  sim.runTicks(40);
  assert.ok(h.deaths.length >= 10 && h.deaths.every(d => d.credited));
  assert.ok(swarmHotStreakLive(state));

  for (const x of [-95, -144, -193, -242]) h.reaver(x, 0);
  sim.step();
  h.wakes.length = h.passes.length = h.pairs.length = 0;
  const hot = h.fire(-300).filter(p => p.data.hotStreak);
  assert.equal(hot.length, 3);
  sim.runTicks(34);
  const lives = new Set(h.passes.map(p => p.targetId));
  assert.equal(lives.size, 4);
  assert.ok(h.passes.length >= 10);
  assert.equal(new Set(h.passes.map(p => p.rootAttackId)).size, 1);
  assert.equal(new Set(h.passes.map(p => p.projectileId)).size, 3);
  assert.equal(h.wakes.length, lives.size, 'one wake per pierced fighter');
  assert.equal(h.pairs.filter(p => p.id === 'burn_through').length, 3, 'the fourth wake hit nothing');
  assert.equal(h.pairs.filter(p => p.id === 'lance_wall').length, lives.size, 'no bonus can start a new volley');
});
