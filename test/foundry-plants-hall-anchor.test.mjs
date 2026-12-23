import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { SWARM_FLOOR_PLANS } from '../src/data/swarmFloor.js';
import { planOrdinarySwarmRound } from '../src/runtime/survivalRoundPlan.js';
import { stampPlayerThrow } from '../src/systems/collisionConsequences.js';
import { activeFoundryHall, ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { pl15BoxSeat, PL15_BOX_SEAT_EVENT } from '../src/systems/plants/pl15BoxSeat.js';
import { pl69KilnsTip, PL69_CAUGHT_EVENT, PL69_WASTED_EVENT } from '../src/systems/plants/pl69KilnsTip.js';
import { PL70_ESCAPED_EVENT } from '../src/systems/plants/pl70HadEnough.js';
import { foundryHallFieldSpot } from '../src/data/foundryHall.js';
import { pl93KilnSeven, PL93_SILENCED_EVENT, PL93_TUNING } from '../src/systems/plants/pl93KilnSeven.js';
import plantsRuntime from '../src/systems/plants/plantsRuntime.js';
import { runSession } from '../src/systems/runSession.js';
import { CRYO_ARENA_ID, survivalArena } from '../src/systems/survivalArena.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { clearanceFootprint, swarmPlacementIsClear } from '../src/systems/swarmSafety.js';

const seed = 4242;
const foundry = { kind: 'survival', ruleset: 'swarm', arenaId: 'helios_core', seed };

function setup(t, systems) {
  const sim = createSimulation({ seed, systems: [runSession, ...systems] });
  t.after(() => {
    sim.registry.get('plants')?.destroy();
    sim.dispose();
  });
  const { state } = sim;
  state.mode = 'flight';
  state.run = createRunState();
  state.playerId = sim.spawn({ type: 'ship', team: 1, pos: { x: 720, z: -980 }, radius: 8, mass: 60 }).id;
  return sim;
}

function startRound(sim) {
  for (const event of ['run:loadoutReady', 'run:arenaIntroComplete', 'run:waveIntroComplete']) {
    sim.bus.emit(event, {});
    sim.step();
  }
  assert.equal(sim.state.run.phase, 'active');
}

function tagged(state, key) {
  return state.entityList.filter(e => e.data?.[key]);
}

function offset(at, x, z) {
  return { x: at.x + x, z: at.z + z };
}

test('the first round planner fixes the hall before the Foundry plants take their places', (t) => {
  const sim = setup(t, [survivalRun, survivalArena, plantsRuntime]);
  const { state, bus } = sim;
  const glass = [];
  const escapes = [];
  bus.on(PL15_BOX_SEAT_EVENT, p => glass.push(p));
  bus.on(PL70_ESCAPED_EVENT, p => escapes.push(p));
  bus.emit('run:beginRequested', foundry);
  assert.equal(state.run.phase, 'loadout');
  sim.step();
  const enemy = sim.spawn({
    type: 'ship', team: 2, mass: 30, hull: 20, hullMax: 60,
    pos: { x: 0, z: -340 }, vel: { x: 0, z: 0 },
  });
  stampPlayerThrow(state, enemy);
  const impact = () => bus.emit('physics:impact', { aId: enemy.id, bId: 999, preSolveClosingSpeed: 12 });
  impact();
  assert.equal(glass.length, 0, 'no box seat at the old world position during loadout');
  bus.emit('run:loadoutReady', {});
  sim.step();
  assert.equal(state.run.phase, 'arena_intro');
  assert.equal(activeFoundryHall(state), null);
  for (const key of ['isTheGong', 'pl64Heckler', 'pl93KilnSeven']) {
    assert.equal(tagged(state, key).length, 0, key + ' waits for the first plan');
  }

  bus.emit('run:arenaIntroComplete', {});
  sim.step();
  const hall = activeFoundryHall(state);
  assert.ok(hall, 'survivalRun planned round one and survivalArena installed the hall');
  const { at } = hall;
  assert.deepEqual(at, { x: 720, z: -1240 });
  bus.emit('run:waveIntroComplete', {});
  sim.step();
  assert.equal(state.run.phase, 'active');
  const { wreckOffset } = PL93_TUNING;
  for (const [key, x, z] of [
    ['isTheGong', 0, -240], ['pl64Heckler', 240, -330], ['pl93KilnSeven', wreckOffset.x, wreckOffset.z],
  ]) {
    const bodies = tagged(state, key);
    assert.equal(bodies.length, 1, key + ' spawned once');
    assert.equal(bodies[0].pos.x, at.x + x, key + ' x');
    assert.equal(bodies[0].pos.z, at.z + z, key + ' z');
  }
  const [wreck] = tagged(state, 'pl93KilnSeven');
  const solids = tagged(state, 'foundryHallPiece');
  assert.ok(solids.some(e => e.data.foundryHallPiece === 'obstacle'));
  assert.ok(solids.some(e => e.data.foundryHallPiece === 'gatehouse'));
  assert.ok(swarmPlacementIsClear({ entityList: solids }, wreck.pos, clearanceFootprint(wreck)),
    'KILN 7 clears machines and walls by the Swarm arrival margin');
  assert.ok(foundryHallFieldSpot(hall, wreck.pos.x, wreck.pos.z, wreck.radius), 'and stands in no door');

  impact();
  assert.equal(glass.length, 0, 'the world-origin box seat stays empty');
  Object.assign(enemy.pos, offset(at, 0, -340));
  impact();
  assert.equal(glass.length, 1);
  assert.equal(glass[0].victimId, enemy.id);
  Object.assign(enemy.pos, { x: 0, z: -430 });
  sim.step();
  assert.equal(escapes.length, 0, 'the old gate does not retire a ship');
  assert.equal(enemy.data.pl70Fleeing, true);
  Object.assign(enemy.pos, offset(at, 0, -430));
  sim.step();
  assert.equal(escapes.length, 1);
  assert.equal(escapes[0].entityId, enemy.id);
});

test('KILN 7 and its Forge delivery happen once per Foundry run, including a same-seed retry', (t) => {
  const sim = setup(t, [survivalRun, survivalArena, pl93KilnSeven]);
  const { state, bus } = sim;
  const wrecks = [];
  bus.on('entity:spawned', ({ entity }) => {
    if (entity.data?.pl93KilnSeven) wrecks.push(entity);
  });
  const silences = [];
  bus.on(PL93_SILENCED_EVENT, p => silences.push(p));
  for (let attempt = 1; attempt <= 2; attempt++) {
    bus.emit('run:beginRequested', foundry);
    startRound(sim);
    const hall = activeFoundryHall(state);
    assert.equal(wrecks.length, attempt);
    const wreck = wrecks.at(-1);
    const { dx, dz } = SWARM_FLOOR_PLANS.helios_core.forge;
    const pad = offset(hall.at, dx, dz);
    Object.assign(wreck.pos, offset(pad, PL93_TUNING.forgeRangeWu + 1, 0));
    sim.step();
    assert.equal(silences.length, attempt - 1);
    Object.assign(wreck.pos, pad);
    sim.runTicks(2);
    assert.equal(wreck.data.deliveredToForge, true);
    assert.equal(silences.length, attempt);
    assert.equal(silences.at(-1).untilWave, 2);
    assert.equal(state.run.telemetry.kilnSilentUntilWave, 2);
    bus.emit('run:retireRequested', { token: state.run.retireToken });
    assert.equal(state.run.phase, 'ended');
    sim.step();
    assert.equal(wrecks.length, attempt, 'no respawn behind Run Over');
    bus.emit('game:exitToMenu', {});
  }
});

for (const catchTip of [true, false]) {
  test(`KILN 7 silences crane, box seat and ${catchTip ? 'caught' : 'lost'} Wasp without cancelling their events`, t => {
    const sim = setup(t, [survivalRun, survivalArena, pl93KilnSeven, pl15BoxSeat, pl69KilnsTip]);
    const { state, bus } = sim;
    bus.emit('run:beginRequested', foundry);
    startRound(sim);
    const { at } = activeFoundryHall(state);
    const { dx, dz } = SWARM_FLOOR_PLANS.helios_core.forge;
    state.run.wave = 6;
    Object.assign(tagged(state, 'pl93KilnSeven')[0].pos, offset(at, dx, dz));
    sim.step();
    assert.equal(state.run.telemetry.kilnSilentUntilWave, 7);
    const lines = [], actions = [];
    bus.on('voice:say', p => { if (p.id === 'foundry:crane:first') lines.push(p.text); });
    bus.on('comms:popup', p => { if (p.sender === 'KILN') lines.push(p.text); });
    for (const event of [PL15_BOX_SEAT_EVENT, PL69_CAUGHT_EVENT, PL69_WASTED_EVENT, 'foundry:craneWarning']) {
      bus.on(event, () => actions.push(event));
    }
    state.run.wave = 7;
    bus.emit('run:wavePlanned', { wave: 7, plan: planOrdinarySwarmRound(state.run, 7) });
    sim.step();
    const enemy = sim.spawn({ type: 'ship', team: 2, pos: offset(at, 0, -340), mass: 30 });
    stampPlayerThrow(state, enemy);
    bus.emit('physics:impact', { aId: enemy.id, bId: 999, preSolveClosingSpeed: 12 });
    const [wasp] = tagged(state, 'goldTipWasp');
    if (catchTip) bus.emit('tether:latched', { sourceId: state.playerId, targetId: wasp.id });
    else bus.emit('entity:killed', { id: wasp.id, type: wasp.type, killerId: state.playerId, pos: wasp.pos });
    if (catchTip) assert.equal(state.run.telemetry.freeForgeCharges, 1);
    const arena = sim.registry.get('survivalArena');
    for (const elapsed of [6.1, 4]) {
      state.simTime += elapsed;
      arena.update(1 / 60, state);
    }
    assert.deepEqual(actions, [PL15_BOX_SEAT_EVENT, catchTip ? PL69_CAUGHT_EVENT : PL69_WASTED_EVENT,
      'foundry:craneWarning']);
    assert.deepEqual(lines, []);
  });
}

test('KILN 7 never spawns outside Foundry Swarm', (t) => {
  const sim = setup(t, [survivalRun, pl93KilnSeven]);
  for (const run of [{ ...foundry, arenaId: CRYO_ARENA_ID }, { ...foundry, ruleset: 'gauntlet' }]) {
    sim.bus.emit('run:beginRequested', run);
    startRound(sim);
    assert.equal(ensureFoundryHall(sim.state), null);
    sim.step();
    assert.equal(tagged(sim.state, 'pl93KilnSeven').length, 0);
    sim.bus.emit('game:exitToMenu', {});
  }
});
