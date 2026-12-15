import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createRunState, validateRunState, validateRunStateForTick } from '../src/core/runState.js';
import { SWARM_FLOOR_PLANS } from '../src/data/swarmFloor.js';
import { activeFoundryHall, ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { runSession } from '../src/systems/runSession.js';
import { plantsRuntime } from '../src/systems/plants/plantsRuntime.js';
import { loadPlants } from '../src/runtime/plantRuntime.js';
import { pl64TheHeckler } from '../src/systems/plants/pl64TheHeckler.js';
import { pl69KilnsTip, PL69_CAUGHT_EVENT } from '../src/systems/plants/pl69KilnsTip.js';
import { pl70HadEnough } from '../src/systems/plants/pl70HadEnough.js';
import { pl93KilnSeven } from '../src/systems/plants/pl93KilnSeven.js';

function activeSwarm(t, plant, wave = 2) {
  const seed = 4242;
  const sim = createSimulation({ seed, systems: [runSession, plant] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  state.playerId = sim.spawn({ type: 'ship', team: 1, pos: { x: 0, z: 0 } }).id;
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
  Object.assign(state.run, { arenaId: 'helios_core', phase: 'wave_intro', wave, retireToken: 1 });
  bus.emit('run:transitionRequested', { expectedPhase: 'wave_intro', nextPhase: 'active', tick: state.tick });
  assert.equal(state.run.phase, 'active');
  ensureFoundryHall(state);
  return sim;
}

function assertPlayable({ state, bus }) {
  const { run, tick } = state;
  const full = validateRunState(run);
  assert.equal(full.ok, true, full.issues.join(', '));
  const current = validateRunStateForTick(run, tick);
  assert.equal(current.ok, true, current.issues.join(', '));
  bus.emit('run:awardRequested', { credits: 10, xp: 1, reason: 'wave_clear' });
  assert.equal(state.run.credits, 10);
  bus.emit('run:retireRequested', { token: run.retireToken });
  assert.equal(state.run.phase, 'ended');
  assert.equal(state.run.result.reason, 'player_retired');
}

test('Swarm worker and unsplit fixtures pay identical wave and gold Wasp rewards', async t => {
  function rewards(definition) {
    const sim = activeSwarm(t, definition, 7);
    const { state, bus } = sim;
    const catches = [];
    bus.on(PL69_CAUGHT_EVENT, p => catches.push(p));
    try {
      sim.step();
      const wasp = state.entityList.find(e => e.data?.goldTipWasp);
      assert.ok(wasp);
      bus.emit('tether:latched', { sourceId: state.playerId, targetId: wasp.id });
      assert.equal(catches.length, 1);
      assert.equal(state.run.telemetry.freeForgeCharges, 1);
      assertPlayable(sim);
      return { catches, credits: state.run.credits, xp: state.run.xp, result: state.run.result };
    } finally {
      sim.registry.get('plants').destroy();
    }
  }
  assert.deepEqual(rewards(await loadPlants('swarm')), rewards(plantsRuntime));
});

test('PL-64: an enemy knocking the heckler off the rail keeps the run playable', (t) => {
  const sim = activeSwarm(t, pl64TheHeckler);
  const { state, bus } = sim;
  sim.step();
  const drone = state.entityList.find(e => e.data?.pl64Heckler);
  assert.ok(drone);
  const enemy = sim.spawn({ type: 'ship', team: 2, pos: { ...drone.pos } });
  bus.emit('physics:impact', { aId: drone.id, bId: enemy.id, preSolveClosingSpeed: 6 });
  assert.equal(drone.alive, false);
  assert.equal(state.run.telemetry.pl64TapedUp, true);
  assertPlayable(sim);
});

test('PL-69: only the pilot catching the gold Wasp earns a token and the run stays playable', (t) => {
  const sim = activeSwarm(t, pl69KilnsTip, 7);
  const { state, bus } = sim;
  const caught = [];
  bus.on(PL69_CAUGHT_EVENT, p => caught.push(p));
  sim.step();
  const wasp = state.entityList.find(e => e.data?.goldTipWasp);
  assert.ok(wasp);
  bus.emit('tether:latched', { sourceId: 99, targetId: wasp.id });
  assert.equal(caught.length, 0);
  assert.equal(state.run.telemetry.freeForgeCharges, undefined);
  bus.emit('tether:latched', { sourceId: state.playerId, targetId: wasp.id });
  assert.equal(caught.length, 1);
  assert.equal(caught[0].freeForgeCharges, 1);
  assert.equal(state.run.telemetry.freeForgeCharges, 1);
  assertPlayable(sim);
});

test('PL-70: the wounded last ship escaping through the gate keeps the run playable', (t) => {
  const sim = activeSwarm(t, pl70HadEnough);
  const { state } = sim;
  const { at } = activeFoundryHall(state);
  const last = sim.spawn({
    type: 'ship', team: 2, mass: 30, hull: 20, hullMax: 60,
    pos: { x: at.x, z: at.z - 430 }, vel: { x: 0, z: 0 },
  });
  sim.step();
  assert.equal(last.alive, false);
  const survivor = state.run.telemetry.pl70ScarfSurvivor;
  assert.equal(survivor.scarf, true);
  assert.equal(survivor.escapedWave, 2);
  assertPlayable(sim);
});

test('PL-93: towing KILN 7 to the Forge keeps the run playable', (t) => {
  const sim = activeSwarm(t, pl93KilnSeven);
  const { state } = sim;
  const { at } = activeFoundryHall(state);
  sim.step();
  const wreck = state.entityList.find(e => e.data?.pl93KilnSeven);
  assert.ok(wreck);
  const forge = SWARM_FLOOR_PLANS.helios_core.forge;
  wreck.pos.x = at.x + forge.dx;
  wreck.pos.z = at.z + forge.dz;
  sim.step();
  assert.equal(wreck.data.deliveredToForge, true);
  assert.equal(state.run.telemetry.kilnSilentUntilWave, 3);
  assertPlayable(sim);
});
