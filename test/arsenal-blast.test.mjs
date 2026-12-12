// Arsenal blast: an armed enemy mine caught by a real telekinesis cast and thrown back
// at the enemy who laid it turns against its layer — player credit, original owner kept,
// exactly one detonation. No faked throw event, no mutated mine data: edges go through
// telekinesis.update, the blast through mines.update and the helpers damage seam.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { mines, MINE_HANDLING_FUSE_S } from '../src/systems/mines.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { combat } from '../src/systems/combat.js';
import { telekinesis } from '../src/systems/telekinesis.js';

function setup(t, { x = 65, speed = 0, enemyX = 245 } = {}) {
  const sim = createSimulation({ seed: 55, systems: [mines, telekinesis, masslineImpacts, combat] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  state.run = { ...(state.run || {}), ruleset: SWARM_RULESET };

  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12,
    hull: 200, hullMax: 200, shield: 0, shieldMax: 0, armorHp: 0, armorMax: 0, data: {},
  });
  state.playerId = player.id;
  const enemy = sim.spawn({
    type: 'ship', team: 1, pos: { x: enemyX, z: 0 }, radius: 12,
    hull: 100, hullMax: 100, data: {},
  });

  const minesSys = sim.registry.get('mines');
  const mine = minesSys.placeMine({
    ownerId: enemy.id, pos: { x, z: 0 }, vel: { x: speed, z: 0 }, armDelayS: 0, triggerRadius: 40,
  });
  assert.ok(mine, 'mine placed');
  assert.equal(mine.data.armed, true, 'regular armed mine');
  assert.equal(mine.data.ownerId, enemy.id);
  assert.equal(mine.data.playerThrown, undefined, 'loyal until the pilot throws it');

  // Capture the actual requests mines sends: the detonated receipt and the damage request.
  const detonated = [];
  const routed = [];
  bus.on('mines:detonated', (p) => detonated.push(p));
  const kernel = sim.registry.get('combat').ensureKernel();
  sim.helpers.routeCombatDamage = request => { routed.push(request); return kernel.routeDamage(request); };

  const tk = sim.registry.get('telekinesis');
  const R = (pressed, x, z) => ({ kind: 'right', pressed, x, z });
  const L = (pressed, x, z) => ({ kind: 'left', pressed, x, z });
  const edge = (...edges) => {
    (state.input ||= {}).telekinesisEdges = edges;
    tk.update(SIM_DT, state);
  };
  const catchMine = () => edge(R(true, x - 12, -10), R(false, x + 12, 10));
  const release = () => edge(L(true, 0, 0), L(false, 100, 0));
  const step = () => minesSys.update(SIM_DT, state);
  return { sim, state, bus, player, enemy, mine, detonated, routed, edge, catchMine, release, step, kernel };
}

test('a TK throw flies into the layer and detonates once with pilot credit', async t => {
  const { sim, state, player, enemy, mine, detonated, routed, catchMine, release, step } = setup(t);
  const second = sim.spawn({ type: 'ship', team: 1, pos: { x: 310, z: 0 }, radius: 12,
    hull: 100, hullMax: 100, data: {} });
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  t.after(() => owner.dispose());
  owner.syncFromEntities(state.entityList);
  catchMine();
  release();

  assert.equal(mine.data.playerThrown, true, 'the TK throw turned the mine');
  assert.equal(mine.data.ownerId, enemy.id, 'ownership itself is unchanged');
  assert.equal(detonated.length, 0, 'the cast alone does not spend the mine');
  assert.equal(routed.length, 0);

  for (let i = 0; i < 60 && mine.alive; i++) {
    state.tick++;
    state.simTime += SIM_DT;
    owner.step(SIM_DT, state.tick);
    step();
  }
  step();

  assert.equal(detonated.length, 1);
  assert.ok(mine.pos.x > 195, 'physics carried the live round into range');
  assert.ok(enemy.hull < enemy.hullMax);
  assert.equal(second.hull, second.hullMax);
  assert.equal(detonated[0].mineId, mine.id);
  assert.equal(detonated[0].ownerId, enemy.id);
  assert.equal(detonated[0].targetId, enemy.id);
  assert.equal(mine.alive, false, 'the charge is spent');

  assert.equal(routed.length, 1, 'exactly one routed damage request');
  assert.equal(routed[0].attackerId, player.id, 'the pilot is credited, not the layer');
  assert.equal(routed[0].targetId, enemy.id, 'the enemy who placed it takes the blast');
  assert.equal(routed[0].origin.kind, 'mine');
});

test('dropping and catching again cannot reset the clock or spare a nearby pilot', t => {
  const { state, mine, player, enemy, detonated, routed, catchMine, edge, step } = setup(t);
  catchMine();
  const deadline = state.simTime + MINE_HANDLING_FUSE_S;
  assert.equal(mine.data.fuseAt, deadline);
  edge({ kind: 'cancel' });
  state.simTime += 0.3;
  catchMine();
  assert.equal(mine.data.fuseAt, deadline);
  state.simTime = deadline - SIM_DT;
  step();
  assert.equal(detonated.length, 0);
  state.simTime = deadline;
  step(); step();
  assert.equal(detonated.length, 1);
  assert.equal(detonated[0].expired, true);
  assert.equal(detonated[0].targetId, player.id);
  assert.equal(routed[0].attackerId, enemy.id);
  assert.ok(player.hull < player.hullMax);
});

test('a Line cut uses the same fuse and the pilot has no handoff grace or duplicate whip hit', t => {
  const { sim, state, bus, mine, player, detonated, routed, step } = setup(t, { x: 14, speed: 70 });
  const impacts = sim.registry.get('masslineImpacts');
  const whip = [];
  bus.on('tether:whipImpact', e => whip.push(e));
  state.player.tether = { active: true, targetId: mine.id };
  impacts.update(SIM_DT, state);
  const deadline = state.simTime + MINE_HANDLING_FUSE_S;
  assert.equal(mine.data.fuseAt, deadline);
  bus.emit('massline:throw', { payloadId: mine.id, payloadGeneration: mine.occupantGeneration + 1 });
  assert.equal(mine.data.playerThrown, undefined, 'a stale release cannot turn a new occupant');
  state.simTime += SIM_DT;
  state.player.tether.active = false;
  impacts.update(SIM_DT, state);
  assert.equal(mine.data.playerThrown, true);
  assert.equal(mine.data.fuseAt, deadline);
  step(); step();
  assert.equal(detonated.length, 1);
  assert.equal(routed[0].targetId, player.id);
  assert.ok(player.hull < player.hullMax);
  assert.deepEqual(whip, []);
});

test('shooting the boxed mine spends the body and cancels its pending blast', t => {
  const { state, player, mine, kernel, catchMine, release, step, detonated } = setup(t);
  catchMine();
  kernel.routeDamage({ attackerId: player.id, targetId: mine.id,
    packet: { channels: { kinetic: 999, thermal: 0, ion: 0, plasma: 0, phase: 0 },
      penetration: 1, flags: {}, source: { kind: 'weapon', id: 'shot' } },
    origin: { kind: 'weapon', id: 'shot' } });
  assert.ok(mine.hull <= 0 || !mine.alive);
  release();
  assert.deepEqual(state.player.telekinesis.lastCast.ids, []);
  state.simTime = mine.data.fuseAt;
  step();
  assert.equal(detonated.length, 0);
  assert.equal(state.player.telekinesis.readyAt, 0);
});

test('a held mine expiring in empty space still explodes once with no phantom target', t => {
  const { state, mine, catchMine, step, detonated, routed } = setup(t, { x: 125 });
  catchMine();
  state.simTime = mine.data.fuseAt;
  step(); step();
  assert.equal(detonated.length, 1);
  assert.equal(detonated[0].targetId, null);
  assert.equal(routed.length, 0);
});

test('a held mine striking rock spends its one blast before the deadline', t => {
  const { sim, mine, catchMine, step, detonated } = setup(t);
  const rock = sim.spawn({ type: 'asteroid', pos: { x: 77, z: 0 }, radius: 7, mass: 40,
    hull: 100, hullMax: 100, collides: true, data: {} });
  catchMine();
  step(); step();
  assert.equal(detonated.length, 1);
  assert.equal(detonated[0].targetId, rock.id);
  assert.equal(detonated[0].expired, undefined);
  assert.equal(mine.alive, false);
});
