import assert from 'node:assert/strict';
import test from 'node:test';
import { lightGrabOf } from '../../src/core/battle/lightGrab.js';
import { consumePhysicsCommand } from '../../src/core/physicsAuthority.js';
import { SWARM_RULESET } from '../../src/data/swarmRuleset.js';
import { battle, LIGHT_LAW } from '../../src/systems/battle.js';
import { swarmArena } from '../../src/systems/swarmArena.js';

const round = () => ({ kind: 'survival', ruleset: SWARM_RULESET, phase: 'active', wave: 7 });

test('a new Brood plan starts with the same kick allowance as a resumed round', () => {
  const state = { tick: 60, simTime: 1, run: round() };
  const pilot = { id: 1, type: 'ship', alive: true, mass: 2, physicsBody: { dynamic: true } };
  const system = Object.create(battle);
  system.init({ state });
  const kick = () => {
    system._shove(pilot, { x: 1, z: 0 }, LIGHT_LAW.kick, true);
    return consumePhysicsCommand(pilot)?.impulses[0]?.x;
  };
  assert.equal(kick(), pilot.mass * LIGHT_LAW.kick);
  state.tick += 45;
  state.simTime += 0.75;
  assert.equal(kick(), undefined, 'one pass still braces the pilot against a second');
  system.brood.clear();
  assert.equal(kick(), pilot.mass * LIGHT_LAW.kick, 'the old round no longer braces the pilot');
  system.destroy();
});

test('the Rope sees only the current battle owner of each state', () => {
  const old = {}, next = {};
  const first = Object.create(battle), second = Object.create(battle);
  first.init({ state: old });
  assert.equal(lightGrabOf(old), first.bodies);
  first.init({ state: next });
  assert.equal(lightGrabOf(old), null);
  assert.equal(lightGrabOf(next), first.bodies);
  second.init({ state: next });
  first.destroy();
  assert.equal(lightGrabOf(next), second.bodies, 'an older teardown cannot unbind a replacement');
  second.destroy();
  assert.equal(lightGrabOf(next), null);
});

test('only Swarm credits the pilot for a living ally even with both systems registered', () => {
  const state = { playerId: 1, entities: new Map([
    [1, { id: 1, type: 'ship', alive: true, team: 0 }],
    [2, { id: 2, type: 'ship', alive: true, team: 0 }],
    [3, { id: 3, type: 'ship', alive: true, team: 1 }],
  ]) };
  const arena = Object.assign(Object.create(swarmArena), { state });
  const system = Object.create(battle);
  system.init({ state, registry: new Map([['swarmArena', arena]]) });
  const credit = () => [1, 2, 3].map(id => system._credited(id));
  assert.equal(arena.creditsBroodHit(2), true);
  assert.deepEqual(credit(), [true, false, false]);
  state.run = round();
  assert.deepEqual(credit(), [true, true, false]);
  system.destroy();
});
