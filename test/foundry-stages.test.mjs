// The staged Foundry level: who gets the stamp, and which walls stand in a stamped run.
// Launches go the way a player's does: the door's request, the new-game request, the simulation's own preparation.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOUNDRY_BUILT_THROUGH_STAGE, FOUNDRY_SAFE_ROOMS, FOUNDRY_STAGE_PLACES, FOUNDRY_STAGES, FOUNDRY_WALLS,
  foundryLevelOf, foundryStageAt, foundryStagesOfRound, foundryWallStates, foundryWallsOf,
} from '../src/data/foundryStages.js';
import { FOUNDRY_FREIGHT_LANE_Z, FOUNDRY_HALL_HALF_X, FOUNDRY_PARTITION_GAPS, FOUNDRY_PARTITION_X,
  FOUNDRY_PORTAL_HALF_WIDTH, foundryHallDefinition } from '../src/data/foundryHall.js';
import { FOUNDRY_HAZARD_SPOTS } from '../src/data/hazardTotems.js';
import { ENEMY_BY_ID } from '../src/data/enemies.js';
import { SWARM_BOSS_ROTATION } from '../src/data/swarmMode.js';
import { swarmBroodFamily } from '../src/data/swarmBrood.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { crucibleHullSetupFor, foundryStagesForLaunch, requestCrucibleRun, swarmResumeSetup } from '../src/ui/crucibleLaunch.js';
import { applyPreparedCrucibleSetup } from '../src/ui/sandbox/sandboxSetup.js';
import { dailySeedForDateKey, resetCrucibleMetaForTests, swarmResumeFor, writeSwarmResume } from '../src/systems/survivalRecords.js';
import { preloadBattleCore } from '../src/core/battle/battleCore.js';

await preloadBattleCore();
const SEED = 4242;

/** Everything the page sends to the simulation, with `?foundryStages=N` in the address or without it. */
function send(setup, asked) {
  const sent = [];
  globalThis.location = { search: asked == null ? '' : `?foundryStages=${asked}` };
  try {
    assert.equal(requestCrucibleRun({ emit: (name, payload) => sent.push({ name, payload }) }, setup, 'swarm'), true);
  } finally { delete globalThis.location; }
  return structuredClone(sent.find((event) => event.name === 'game:new').payload.crucibleSetup);
}
const door = (extras = {}, { seed = SEED, ...setup } = {}) => (
  { ...crucibleHullSetupFor({ hullId: 'ship_kestrel', seed, ...setup }).value, ...extras });

/** Begin the carried run in the real simulation and hand it to `use`. */
function begin(carried, use, { bigSwarm = false } = {}) {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: carried.seed });
  const { state, bus } = runtime;
  try {
    state.mode = 'loading';
    state.ui.screenStack = [];
    if (bigSwarm) state.settings.gameplay.bigSwarmLaunch = true;
    const hullId = carried.survivalSetup.hullId;
    runtime.getSystem('ships').buyShip({ defId: hullId, setActive: true, grant: true });
    state.playerId = runtime.spawn(makeShipEntitySpec(hullId, { isPlayer: true, player: state.player, pos: { x: 0, z: 0 } })).id;
    const prepared = applyPreparedCrucibleSetup(
      { state, bus, registry: { get: (name) => runtime.getSystem(name) }, helpers: runtime.getHelpers() }, carried);
    assert.equal(prepared.ok, true, prepared.reason);
    return use({ state, bus, runtime, run: state.run });
  } finally { runtime.dispose(); }
}
const stampOf = (carried, options) => begin(carried, ({ run }) => run.telemetry.foundryLevel ?? null, options);

test('every ordinary player gets the level: a launch carries and stamps the stages that are built', () => {
  assert.equal(FOUNDRY_BUILT_THROUGH_STAGE, 4);
  assert.equal(foundryStagesForLaunch(''), 4);
  assert.equal(foundryStagesForLaunch('?foundryStages=all'), 4);
  assert.equal(foundryStagesForLaunch('?foundryStages=0'), 0);
  const carried = send(door());
  assert.equal(carried.foundryStages, 4);
  begin(carried, ({ run }) => {
    assert.deepEqual(run.telemetry.foundryLevel, { through: 4 });
    assert.deepEqual(foundryLevelOf(run), { through: 4 });
    assert.ok(Object.values(foundryWallsOf(run)).every((state) => state === 'sleeping'));
  });
});

test('the developer opt-out still plays the old rounds', () => {
  const carried = send(door(), 0);
  assert.equal('foundryStages' in carried, false);
  begin(carried, ({ run }) => {
    assert.equal('foundryLevel' in run.telemetry, false);
    assert.equal(foundryLevelOf(run), null);
    assert.ok(Object.values(foundryWallsOf(run)).every((state) => state === 'open'));
  });
});

test('the developer option stamps a Foundry run, in whole rounds only', () => {
  assert.deepEqual(stampOf(send(door(), 4)), { through: 4 });
  assert.deepEqual(stampOf(send(door(), 5)), { through: 4 }, 'round 5 also holds stage 6');
  assert.deepEqual(stampOf(send(door({}, { startWave: 4 }), 4)), { through: 4 }, 'a builder can start at stage 4');
});

test('every other way to play keeps the old rounds, even with the option on', () => {
  const plain = {
    practice: door({ practice: true }),
    daily: door({ dailyDateKey: '2026-12-30' }, { seed: dailySeedForDateKey('2026-12-30') }),
    weekly: door({ weeklyMutatorId: 'reef' }),
    ghost: door({ ghostHash: 77 }),
    'pasted code': door({ pastedCode: true }),
    'heavies only': door({ challengeMutators: ['heavies_only'] }),
    'another arena': door({}, { arenaId: 'cryo_drift' }),
    'a start at round 11': door({}, { startWave: 11 }),
  };
  for (const [name, setup] of Object.entries(plain)) assert.equal(stampOf(send(setup, 14)), null, name);
  assert.equal(stampOf(send(door(), 14), { bigSwarm: true }), null, 'big swarm');
});

test('a begin request that did not come from the play screen is never stamped', () => {
  begin(send(door(), 4), ({ state, bus }) => {
    bus.emit('game:exitToMenu', { source: 'test' });
    bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: 'helios_core' });
    assert.equal(state.run.phase, 'loadout');
    assert.equal(state.run.telemetry.foundryLevel, undefined);
  });
});

test('entering the Circuit gives the level back', () => {
  begin(send(door(), 4), ({ state, bus, runtime }) => {
    bus.emit('game:exitToMenu', { source: 'test' });
    bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: 'helios_core', foundryStages: 4 });
    assert.deepEqual(state.run.telemetry.foundryLevel, { through: 4 });
    runtime.getSystem('runSession').transition({ expectedPhase: 'loadout', nextPhase: 'draft' });
    bus.emit('run:circuitChoiceRequested', { offerId: 'circuit_start_w0_r1' });
    assert.ok(state.run.telemetry.circuit, 'the Circuit began');
    assert.equal('foundryLevel' in state.run.telemetry, false);
  });
});

test('a saved run comes back to its own level, and an old save to the old rounds', () => {
  const resume = (telemetry, asked) => {
    resetCrucibleMetaForTests();
    assert.ok(writeSwarmResume({
      wave: 4, seed: SEED, arenaId: 'helios_core', ruleset: 'swarm', ship: { defId: 'ship_kestrel', loadout: [] },
      run: { wave: 3, block: 0, act: 0, xp: 0, level: 1, score: 0, credits: 50, telemetry },
    }));
    return begin(send(swarmResumeSetup(swarmResumeFor(null)), asked), ({ run }) => (
      { wave: run.wave, stamp: run.telemetry.foundryLevel ?? null, walls: foundryWallsOf(run) }));
  };
  const back = resume({ foundryLevel: { through: 4 } });
  assert.deepEqual(back.stamp, { through: 4 }, 'kept from the save');
  assert.equal(back.walls.fuel_wall, 'open', 'round 3 is won');
  assert.equal(back.wave, 4, 'the round it left off at has begun');
  assert.equal(back.walls.west_freight, 'live', 'and that round is about this door');
  assert.equal(back.walls.west_middle, 'sleeping');
  const old = resume({}, 14);
  assert.equal(old.stamp, null);
  assert.equal(old.walls.west_freight, 'open');
});

test('walls open in the order of the plan, and nothing opens early', () => {
  const level = { through: 14 };
  const seen = [];
  for (const stage of FOUNDRY_STAGES) {
    const walls = foundryWallStates(level, stage.round, stage.part);
    assert.equal(foundryStageAt(level, stage.round, stage.part), stage);
    seen.push([stage.number, Object.keys(walls).filter((id) => walls[id] === 'live').join(), Object.keys(walls).filter((id) => walls[id] === 'open').length]);
  }
  assert.deepEqual(seen, [
    [1, '', 0], [2, '', 0], [3, 'fuel_wall', 0], [4, 'west_freight', 1], [5, '', 2], [6, 'west_middle', 2], [7, '', 3],
    [8, 'east_freight', 3], [9, '', 4], [10, '', 4], [11, '', 4], [12, 'west_tunnel', 4], [13, 'west_tunnel', 4], [14, 'west_tunnel', 4],
  ]);
  const breakAfterFour = foundryWallStates(level, 4, 1, true);
  assert.equal(breakAfterFour.west_freight, 'open');
  assert.equal(breakAfterFour.west_middle, 'sleeping');
  assert.ok(Object.values(foundryWallStates(level, 0)).every((state) => state === 'sleeping'));
  assert.ok(Object.values(foundryWallStates(level, 11)).every((state) => state === 'open'), 'staying on: every hole open');
});

test('a round past the built stages plays as today with the hall open', () => {
  const level = { through: 4 };
  assert.equal(foundryStageAt(level, 4).id, 'mind_the_gap');
  assert.equal(foundryStageAt(level, 5), null);
  assert.equal(foundryStagesOfRound(level, 5).length, 0);
  assert.ok(Object.values(foundryWallStates(level, 5)).every((state) => state === 'open'));
});

test('the table stands on the real hall and the real roster', () => {
  const at = (sign) => FOUNDRY_WALLS.filter((wall) => wall.x === sign * FOUNDRY_PARTITION_X).map((wall) => [wall.z, wall.half]).sort((a, b) => a[0] - b[0]);
  const gaps = FOUNDRY_PARTITION_GAPS.map((gap) => [gap.c, gap.h]).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(at(-1), gaps);
  assert.deepEqual(at(1), gaps);
  const tunnel = FOUNDRY_WALLS.find((wall) => wall.id === 'west_tunnel');
  assert.deepEqual([tunnel.x, tunnel.z, tunnel.half], [-FOUNDRY_HALL_HALF_X, FOUNDRY_FREIGHT_LANE_Z, FOUNDRY_PORTAL_HALF_WIDTH]);
  const hall = foundryHallDefinition();
  const stands = (rows, spot) => rows.some((row) => row.x === spot.x && row.z === spot.z);
  const { presses, press_pair: pair, columns, arc_coil: coil, yard } = FOUNDRY_STAGE_PLACES;
  for (const spot of [...presses, ...pair]) assert.ok(stands(hall.presses.map((row) => row.local), spot), `press ${spot.x} ${spot.z}`);
  for (const spot of columns) assert.ok(stands(hall.solids.map((row) => row.local), spot), `column ${spot.x} ${spot.z}`);
  assert.ok(stands(FOUNDRY_HAZARD_SPOTS.filter((row) => row.kind === 'arc'), coil));
  const fuel = FOUNDRY_WALLS.find((wall) => wall.id === 'fuel_wall');
  assert.deepEqual([fuel.z - fuel.half, fuel.z + fuel.half], [yard.z0, yard.z1], 'the fuel wall closes the whole yard');
  const walls = new Map(FOUNDRY_WALLS.map((wall) => [wall.id, wall]));
  const bosses = new Set(SWARM_BOSS_ROTATION.map((boss) => boss.id));
  for (const stage of FOUNDRY_STAGES) {
    for (const row of [...stage.cast, ...(stage.late?.cast ?? [])]) {
      if (row.enemyId) assert.ok(ENEMY_BY_ID.has(row.enemyId), `${stage.id}: ${row.enemyId}`);
      else if (row.broodId) assert.ok(swarmBroodFamily(row.broodId), `${stage.id}: ${row.broodId}`);
      else assert.ok(stage.number > 4, `${stage.id}: the slice leaves no ship undecided`);
    }
    if (stage.ending.wall) assert.equal(walls.get(stage.ending.wall)?.stage, stage.number, stage.id);
    if (stage.boss) assert.ok(bosses.has(stage.boss), stage.id);
    if (stage.safeRoom) assert.ok(FOUNDRY_SAFE_ROOMS[stage.safeRoom], stage.id);
  }
});
