// The save and offer keep the original Echo IDs.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { weapons } from '../src/systems/weapons.js';
import { WEAPON_BY_ID } from '../src/data/weapons.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { ownedSwarmLegendaryIds, swarmLegendaryById } from '../src/data/swarmDraft.js';
import { swarmRunOwnsLegendary } from '../src/systems/swarmChain.js';

const SEED = 4242;

function echoRun({ legendaryId = 'echo', phase = 'active' } = {}) {
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED });
  run.phase = phase;
  run.arenaId = 'helios_core';
  run.modifiers = legendaryId
    ? [{ kind: 'swarm_legendary', legendaryId, atWave: 4, price: 105 }]
    : [];
  return run;
}

test('echo is a catalogued service-counter legendary', () => {
  const row = swarmLegendaryById('echo');
  assert.equal(row.name, 'Drumfire');
  assert.equal(row.offerId, 'legendary_echo');
  assert.deepEqual(ownedSwarmLegendaryIds(echoRun()), ['echo']);
});

test('ownership reads the live run ledger only', () => {
  const state = createGameState(SEED);
  state.run = echoRun();
  assert.equal(swarmRunOwnsLegendary(state, 'echo'), true);
  assert.equal(swarmRunOwnsLegendary(state, 'chain_feeder'), false);
  state.run = echoRun({ legendaryId: 'domino' });
  assert.equal(swarmRunOwnsLegendary(state, 'echo'), false);
  state.run = echoRun({ phase: 'ended' });
  assert.equal(swarmRunOwnsLegendary(state, 'echo'), false);
  state.run = null;
  assert.equal(swarmRunOwnsLegendary(state, 'echo'), false);
});

function guns(t, adventure = false) {
  const sim = createSimulation({ seed: SEED, systems: [weapons] });
  const { state, registry } = sim;
  t.after(() => sim.dispose());
  state.mode = 'flight';
  if (adventure) state.player.pilot = { nodes: ['gunner_drum'] };
  else state.run = echoRun();
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 }, radius: 8, hull: 100, mass: 20 });
  state.playerId = pilot.id;
  const gun = registry.get('weapons');
  const pulse = WEAPON_BY_ID.get('wpn_pulse_laser_s');
  const mount = slotIndex => ({ ...pulse, defId: pulse.id, slotIndex, _heat: 0 });
  const pull = w => {
    const before = state.entityIndex.projectiles.length;
    const left = gun._serviceProjectileWeapon(pilot, w, pulse, true, 17, SIM_DT, state, 0, null);
    assert.equal(left, 17);
    assert.equal(w._heat, 0);
    return state.entityIndex.projectiles.length - before;
  };
  return { sim, pilot, gun, mount, pulse, pull };
}

test('each mount counts accepted volleys only, even when held into cooldown', t => {
  const { pull, mount } = guns(t);
  const a = mount(0), b = mount(1);
  for (let n = 0; n < 4; n++) {
    a._cooldown = 0;
    assert.equal(pull(a), 1);
    assert.equal(pull(a), 0, 'blocked trigger');
  }
  assert.equal(pull(b), 1);
  a._cooldown = 0;
  assert.equal(pull(a), 13);
  assert.equal(a._cooldown, b._cooldown);
});

test('Adventure Drum still earns one extra central bolt and the same cooldown', t => {
  const { sim, pull, mount } = guns(t, true);
  const w = mount(0);
  const pulls = Array.from({ length: 5 }, () => { w._cooldown = 0; return pull(w); });
  assert.deepEqual(pulls, [1, 1, 1, 1, 2]);
  const shots = sim.state.entityIndex.projectiles;
  assert.equal(shots.at(-2).rot, shots.at(-1).rot);
});

test('neither an enemy mount nor player ordnance earns a ring', t => {
  const { sim, pilot, gun, pulse, mount } = guns(t);
  const { state } = sim;
  const enemy = sim.spawn({ type: 'ship', team: 1, pos: { x: 60, z: 0 }, radius: 8, hull: 100, mass: 16 });
  const rack = WEAPON_BY_ID.get('wpn_missile_rack_m');
  for (const [body, def, missile] of [[enemy, pulse, false], [pilot, rack, true]]) {
    const w = missile ? { ...rack, defId: rack.id, slotIndex: 0 } : mount(0);
    const spec = gun._attackSpecFor(w, def, state, body);
    for (let n = 0; n < 5; n++) gun._emitProjectileVolley(body, w, def, 0, missile ? enemy : pilot, missile, state, spec);
    assert.equal(state.entityIndex.projectiles.filter(p => p.ownerId === body.id).length, 5);
  }
});
