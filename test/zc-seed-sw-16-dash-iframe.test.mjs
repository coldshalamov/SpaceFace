// The roll's safety window (FND-PLAY-BREAK-ROLL): nothing hurts the pilot from 0.10 s to 0.35 s of a
// roll, and nothing else in flight gives any safety.
//
// A real simulation with the combat service, the player hull and the live damage router, stepped from a
// quiet fight with a full shield: the case where the combat walk has latched itself off.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { combat } from '../src/systems/combat.js';
import { ships, fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';

const DT = 1 / 60;
let sim;

beforeEach(() => {
  sim = createSimulation({
    seed: 4242,
    runtimeConfig: { profileId: 'production' },
    systems: [ships, combat],
    updateOrder: [combat],
  });
  sim.registry.get('ships').newGame();
});

afterEach(() => {
  sim.registry.get('combat').kernel?.dispose?.();
  sim.dispose();
});

function spawnPlayer() {
  const player = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, team: 0, pos: { x: 0, z: 0 }, rot: 0,
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules),
  }));
  sim.state.playerId = player.id;
  return player;
}

function quietPilot() {
  const player = spawnPlayer();
  for (let i = 0; i < 600 && !sim.registry.get('combat')._combatQuiet; i++) sim.step(DT);
  assert.ok(sim.registry.get('combat')._combatQuiet, 'setup: a calm fight latches the combat walk off');
  return player;
}

const step = (seconds) => { for (let i = 0; i < Math.round(seconds / DT); i++) sim.step(DT); };
const roll = (id) => sim.bus.emit('ship:breakRoll', { shipId: id, dir: 1, at: sim.state.simTime });

function hit(target) {
  return sim.helpers.routeCombatDamage({
    attackerId: null, targetId: target.id,
    packet: { channels: { kinetic: 5 }, statuses: [] },
    origin: { kind: 'test' },
  }).reason !== 'target_invulnerable';
}

test('a hit through the middle of a roll does nothing; before and after, it hurts', () => {
  for (const [at, hurts] of [[0.05, true], [0.2, false], [0.3, false], [0.4, true]]) {
    const player = quietPilot();
    roll(player.id);
    step(at);
    assert.equal(hit(player), hurts, `${at} s into the roll`);
  }
});

test('boost gives no safety', () => {
  const player = quietPilot();
  sim.bus.emit('ship:dash', { shipId: player.id, impulse: 40 });
  sim.bus.emit('ship:boostStart', { shipId: player.id });
  for (let i = 0; i < 24; i++) { sim.step(DT); assert.equal(player.flags.invuln, false); }
  assert.equal(hit(player), true);
});

test('a roll never shortens a longer grace, such as leaving a dock', () => {
  const player = quietPilot();
  player.flags.invuln = true;
  player._invulnUntil = sim.state.simTime + 5;
  const until = player._invulnUntil;
  roll(player.id);
  step(1);
  assert.equal(player._invulnUntil, until);
  assert.equal(hit(player), false);
});

test('an enemy roll gives nobody safety', () => {
  const player = quietPilot();
  const raider = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: false, team: 1, pos: { x: 60, z: 0 }, rot: 0,
  }));
  roll(raider.id);
  step(0.2);
  assert.equal(hit(raider), true);
  assert.equal(hit(player), true);
});
