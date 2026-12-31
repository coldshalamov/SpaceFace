// Stages 1 to 4 of the staged Foundry: who comes, when, through which door, that what is made ready to draw is
// what arrives, and that no other run is dealt anything new. The live cases are the real game with real physics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOUNDRY_STAGE_CAST, foundryEarlyDoorOpen, foundryStageCastFor, ringFoundryGate } from '../src/data/foundryStageCast.js';
import { FOUNDRY_STAGES } from '../src/data/foundryStages.js';
import { foundryGatehouseBay, foundryHallDefinition, foundryHallJoined } from '../src/data/foundryHall.js';
import { SWARM_STAKES } from '../src/data/swarmStakes.js';
import { SURVIVAL_ARENAS } from '../src/data/survivalArenas.js';
import { plannedSwarmCourse, swarmCourseFor, swarmCourseWords } from '../src/data/swarmCourse.js';
import { planOrdinarySwarmRound, planSurvivalRound } from '../src/runtime/survivalRoundPlan.js';
import { hullWindow, roundHulls } from '../src/render/load/warmPaths.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { survivalAnnounce } from '../src/systems/survivalAnnounce.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { DT, bootFoundrySwarm, steer } from './helpers/foundryHallRuntime.mjs';

const SEED = 4242;
const run = (telemetry = {}, extra = {}) => ({ kind: 'survival', ruleset: 'swarm', arenaId: 'helios_core', seed: SEED, wave: 1,
  retireToken: 7, modifiers: [], arenaMutators: [], telemetry, ...extra });
const STAMP = { foundryLevel: { through: 4 } };
const tally = (rows) => rows.reduce((sum, { enemyId, count }) => ({ ...sum, [enemyId]: (sum[enemyId] ?? 0) + count }), {});
const written = (round) => FOUNDRY_STAGES.find((stage) => stage.round === round);

test('each stage deals exactly the ships the level says, at every stake and for every build', () => {
  assert.deepEqual(Object.keys(FOUNDRY_STAGE_CAST), ['ten_wasps', 'second_helpings', 'hot_potato', 'mind_the_gap']);
  const doors = foundryHallDefinition().doors.map((door) => door.id);
  for (const round of [1, 2, 3, 4]) {
    const cast = tally(written(round).cast);
    const count = Object.values(cast).reduce((a, b) => a + b);
    const row = foundryStageCastFor(written(round).id);
    for (const { door } of [...row.packages, ...row.late]) assert.ok(door === undefined || doors.includes(door), door);
    const plans = Object.keys(SWARM_STAKES).flatMap((key) => [[], ['thick_pack']].flatMap((threats) => [[], [{ verb: 'Carom' }]].map((modifiers) => (
      planOrdinarySwarmRound(run({ ...STAMP, swarmStake: SWARM_STAKES[key].id, threats }, { modifiers }), round)))));
    for (const plan of plans) {
      assert.notEqual(plan.ok, false, JSON.stringify(plan.issues));
      assert.equal(plan.swarm.foundryStage, written(round).id);
      assert.deepEqual(tally(plan.schedule), cast);
      assert.equal(plan.swarm.killTarget, count);
      assert.ok(plan.swarm.concurrent >= count, 'the room holds nobody back');
      assert.deepEqual(plan.swarm.roster, [], 'and the stream has nobody to send');
      assert.deepEqual(plan.swarm.late, written(round).late?.cast.map((ship) => ({ ...ship })));
      assert.deepEqual(plan.schedule.map((entry) => entry.atTick), plans[0].schedule.map((entry) => entry.atTick));
      // The wave owner pushes closer times than this apart, and the written times would drift.
      const ticks = [...new Set(plan.schedule.map((entry) => entry.atTick))];
      ticks.forEach((tick, i) => assert.ok(!i || tick - ticks[i - 1] >= 80));
    }
  }
});

test('no ship is made ready to draw for a freight string that a staged round never sends', () => {
  const ready = (telemetry, round) => Object.fromEntries([...hullWindow(run(telemetry), round)].map(([id, fit]) => [id, fit.count]));
  const most = (rounds, telemetry) => {
    const peak = {};
    for (const round of rounds) for (const [id, { count }] of roundHulls(run(telemetry), planOrdinarySwarmRound(run(telemetry), round))) {
      peak[id] = Math.max(peak[id] ?? 0, count);
    }
    return peak;
  };
  for (const round of [1, 2, 3]) assert.deepEqual(ready(STAMP, round), most([round, round + 1], STAMP), `round ${round}`);
  // Round 5 of the slice has the timetable, and its two riders, as today.
  for (const [telemetry, round] of [[STAMP, 4], [{}, 1], [{}, 4]]) {
    const peak = most([round, round + 1], telemetry);
    assert.deepEqual(ready(telemetry, round), { ...peak, wasp_swarmer: (peak.wasp_swarmer ?? 0) + 2 });
  }
});

test('a stage\'s killer comes while there is still something else to do', () => {
  const at = (id, enemyId) => foundryStageCastFor(id).packages.filter((pkg) => pkg.enemyId === enemyId).map((pkg) => pkg.atTick / 60);
  const [reaver] = at('second_helpings', 'reaver_pirate');
  const packs = at('second_helpings', 'wasp_swarmer');
  assert.equal(packs.length, 3);
  assert.ok(reaver > packs[2] && reaver < 35 * 0.6, 'after the third pack, well inside the 35 s');
  for (const [id, killer, chaff] of [['hot_potato', 'reaver_pirate', 'detonator_dart'], ['mind_the_gap', 'bruiser_brawler', 'wasp_swarmer']]) {
    const [t] = at(id, killer);
    assert.ok(at(id, chaff).some((x) => x > t) && at(id, chaff).some((x) => x < t), id);
  }
});

test('without the stamp, in any other arena and in every round past the stages, the plan is today\'s', () => {
  const same = (a, b, round, why) => assert.deepEqual(planSurvivalRound(a, round, { teachOpening: true }), planSurvivalRound(b, round, { teachOpening: true }), why);
  for (const seed of [1, SEED]) {
    for (let round = 1; round <= 12; round++) {
      for (const { id: arenaId } of SURVIVAL_ARENAS) {
        const plain = run({}, { seed, arenaId });
        if (arenaId !== 'helios_core' || round > 4) same(run(STAMP, { seed, arenaId }), plain, round, `${arenaId} round ${round}`);
        assert.equal(planSurvivalRound(plain, round).plan.swarm.foundryStage, undefined);
      }
      same(run(STAMP, { seed, practice: true }), run({}, { seed, practice: true }), round, 'practice');
      same(run(STAMP, { seed, arenaMutators: ['heavies_only'] }), run({}, { seed, arenaMutators: ['heavies_only'] }), round, 'heavies only');
    }
  }
  assert.deepEqual(tally(planOrdinarySwarmRound(run(), 1).schedule), { wasp_swarmer: 10 });
  assert.equal(planOrdinarySwarmRound(run(), 2).swarm.roster.length, 1);
});

test('a staged round speaks its stage\'s words, also across the bridge, and today\'s plan is still taken', () => {
  for (const round of [1, 2, 3, 4]) {
    const staged = run(STAMP, { wave: round });
    const plan = planOrdinarySwarmRound(staged, round);
    const today = swarmCourseFor(round, 'helios_core');
    const words = swarmCourseWords(today, {}, staged);
    assert.equal(words.foundryStage, written(round).id);
    assert.equal(plannedSwarmCourse(staged, { wave: round, plan, runToken: 7 }), words);
    assert.equal(swarmCourseWords(today, {}, run()), today);
    assert.equal(plannedSwarmCourse(staged, { wave: round, plan: planOrdinarySwarmRound(run(), round) }), today);
    const { swarm } = projectBridgeEvent('run:wavePlanned', { wave: round, tick: 1, plan }).flat.plan;
    assert.equal(swarm.foundryStage, words.foundryStage);
    assert.deepEqual(swarm.late && tally(swarm.late), plan.swarm.late && tally(plan.swarm.late));
  }
  const state = createGameState(SEED);
  state.run = Object.assign(createRunState({ kind: 'survival', seed: SEED }), { ruleset: 'swarm', arenaId: 'helios_core', phase: 'active', wave: 2 });
  state.run.telemetry.foundryLevel = STAMP.foundryLevel;
  const bus = createBus();
  const said = [];
  bus.on('voice:say', (p) => said.push(p.text));
  survivalAnnounce.init({ state, bus, helpers: {} });
  bus.emit('run:wavePlanned', { wave: 2, plan: planOrdinarySwarmRound(state.run, 2) });
  bus.emit('run:waveStarted', { wave: 2, tick: 1 });
  survivalAnnounce.destroy();
  assert.ok(said.includes('Catch three. Let go at the Reaver.') && said.includes('Catch three, then let go.'), said.join(' | '));
  assert.doesNotMatch(said.join(' '), /Corsair/, 'nobody is named who does not come');
});

test('ringing the gate brings every Wasp still owed, once', () => {
  const { schedule } = planOrdinarySwarmRound(run(STAMP), 1);
  const pending = schedule.slice(1).map((entry) => ({ entry: { ...entry } }));
  assert.equal(ringFoundryGate(pending, 90), 7);
  assert.deepEqual(pending.map(({ entry }) => [entry.atTick, entry.afterOpeningBeat]), [[90, undefined], [90, undefined]]);
  assert.equal(ringFoundryGate(pending, 91), 0);
  assert.equal(foundryEarlyDoorOpen(run(STAMP)), false);
});

async function boot(t, startWave, place = null) {
  const game = await bootFoundrySwarm({ startWave, seed: SEED, request: { foundryStages: 4 } });
  t.after(() => game.runtime.dispose());
  const { runtime, state, bus, player } = game;
  const hall = activeFoundryHall(state);
  const ships = () => state.entityList.filter((e) => e.type === 'ship' && e.alive !== false && e.data?.runCohort === 'survival' && e.data.lootTableId);
  const landed = ships().map((e) => ({ enemyId: e.data.lootTableId, count: 1, s: 0 }));
  const start = state.simTime;
  const now = () => state.simTime - start;
  bus.on('run:waveMaterialized', (p) => { if (p.admitted) landed.push({ enemyId: p.enemyId, count: p.admitted, s: now(), at: p.arrival }); });
  if (place) {
    Object.assign(player.pos, { x: hall.at.x + place[0], z: hall.at.z + place[1] });
    Object.assign(player.prevPos ?? {}, player.pos);
    (player.flags ??= {}).noInterp = true;
    runtime.getSystem('physics').seatRelocatedPlayerBody?.();
  }
  // Nothing can be hurt until the pilot has touched the stick.
  steer(state, player, 1, 0);
  runtime.step(DT);
  Object.assign(state.input, { moveX: 0, moveZ: 0, turnIntent: 0 });
  const step = (seconds, each = null) => { for (let i = 0; i < seconds * 60; i++) { player.hull = player.hullMax; runtime.step(DT); each?.(); } };
  return { ...game, hall, landed, ships, step, now };
}

for (const [round, place] of [[1, null], [2, [200, 200]], [3, [-440, 710]], [4, [0, 300]]]) {
  test(`round ${round}: what is made ready to draw is what arrives, where the pilot can be reached`, async (t) => {
    const h = await boot(t, round, place);
    const { state, player, hall } = h;
    const stage = written(round);
    const seen = new WeakSet();
    const guards = [];
    h.step(36, () => {
      for (const ship of h.ships()) {
        if (seen.has(ship)) continue;
        seen.add(ship);
        assert.ok(foundryHallJoined(hall, ship.pos.x, ship.pos.z, player.pos.x, player.pos.z), `${ship.data.lootTableId} behind a wall`);
        assert.equal(ship.data.reinforcements, undefined, 'it calls nobody');
        if (ship.data.foundryGuard) guards.push(ship);
      }
    });
    const arrived = tally(h.landed);
    assert.deepEqual(arrived, tally(stage.cast));
    const ready = Object.fromEntries([...roundHulls(state.run, planOrdinarySwarmRound(state.run, round))].map(([id, fit]) => [id, fit.count]));
    assert.deepEqual(ready, tally([...stage.cast, ...(stage.late?.cast ?? [])]), 'the spare ships are ready as well');
    if (round === 4) {
      assert.deepEqual(tally(guards.map((e) => ({ enemyId: e.data.lootTableId, count: 1 }))), { bruiser_brawler: 1, wasp_swarmer: 5 });
      const door = hall.doors.find(({ id }) => id === 'door_pw_s_main').pos;
      for (const { at } of h.landed.filter(({ s }) => Math.abs(s - 18) < 0.5)) assert.ok(Math.hypot(at.x - door.x, at.z - door.z) < 200, 'by the freight door');
    }
    if (round === 3) {
      const files = h.landed.filter(({ enemyId, at }) => enemyId === 'detonator_dart' && at);
      assert.equal(files.length, 6);
      for (const { at } of files) assert.ok(foundryGatehouseBay(hall, at.x, at.z, 8), 'out of the gatehouse, not the sealed yard');
    }
    if (round === 2) {
      const reaver = h.ships().find((e) => e.data.lootTableId === 'reaver_pirate');
      reaver.hull = reaver.hullMax * 0.1;
      h.step(8);
      assert.deepEqual(tally(h.landed), arrived, 'a hurt Reaver changes no count');
    }
  });
}

test('the first Dart leaves time to rope it, and thrown from the stick it brings the fuel wall down', async (t) => {
  const h = await boot(t, 3, [-300, 710]);
  const { state, player, hall, bus } = h;
  const wall = [];
  const blasts = [];
  bus.on('foundry:wall', (p) => wall.push(p));
  bus.on('detonator:detonated', (p) => blasts.push({ ...p, s: h.now() }));
  const x = () => player.pos.x - hall.at.x, z = () => player.pos.z - hall.at.z;
  const [dart] = h.ships();
  assert.equal(dart.data.lootTableId, 'detonator_dart');
  const press = () => { state.input.actions.tetherFire = true; h.step(DT); state.input.actions.tetherFire = false; state.input.tetherPointer = null; };
  const far = () => Math.hypot(dart.pos.x - player.pos.x, dart.pos.z - player.pos.z);
  for (let i = 0; i < 600 && far() > 200; i++) h.step(DT);
  assert.ok(h.now() > 3, `it was ${h.now().toFixed(1)} s away`);
  state.input.tetherPointer = { x: dart.pos.x, z: dart.pos.z, active: true, screenX: 545, screenY: 348 };
  press();
  h.step(DT);
  assert.equal(state.player.tether.active && state.player.tether.targetId, dart.id);
  for (let i = 0; i < 600 && x() > -535; i++) { steer(state, player, -1, (710 - z()) / 200); h.step(DT); }
  press();
  for (let i = 0; i < 180 && !wall.length; i++) { steer(state, player, 1, -1); h.step(DT); }
  assert.deepEqual(wall.map((p) => [p.wallId, p.to, p.bodyId, p.byPilot]), [['fuel_wall', 'open', dart.id, true]]);
  assert.equal(blasts.length <= 1, true, 'no other Dart got to him first');
});

test('late ships join the round, out of a door that reaches the pilot, and pay nothing', async (t) => {
  for (const [round, enemyId, count] of [[3, 'detonator_dart', 2], [4, 'bruiser_brawler', 1]]) {
    const h = await boot(t, round, [-440, 710]);
    const { state, bus, runtime, player } = h;
    const ask = (over) => bus.emit('foundry:lateShips', { stageId: written(round).id, wallId: 'fuel_wall', cast: written(round).late.cast,
      serial: 0, pays: false, wave: round, t: state.simTime, ...over });
    const told = [];
    bus.on('foundry:lateArrived', (p) => told.push(p));
    h.step(1);
    const before = new Set(h.ships());
    const owed = state.run.threatBudget;
    ask({ wave: round + 1 });
    ask({ stageId: 'ten_wasps' });
    assert.equal(told.length, 0);
    ask();
    assert.deepEqual(told.map((p) => [p.enemyId, p.ids.length, p.serial]), [[enemyId, count, 0]]);
    const late = h.ships().filter((e) => !before.has(e));
    assert.deepEqual(late.map((e) => [e.data.lootTableId, e.data.paysNothing]), Array(count).fill([enemyId, true]));
    for (const ship of late) assert.ok(foundryHallJoined(h.hall, ship.pos.x, ship.pos.z, player.pos.x, player.pos.z));
    h.step(DT);
    assert.equal(state.run.threatBudget, owed + count, 'the round waits for them');
    const paid = [];
    bus.on('run:awardRequested', (p) => paid.push(p));
    const kill = (ship) => {
      runtime.getSystem('combat').kernel.routeDamage({ attackerId: player.id, targetId: ship.id, origin: { kind: 'charge', id: 'test' },
        packet: scalarHitToDamagePacket({ damage: 9e5, damageType: 'kinetic', pos: { ...ship.pos } }) });
      h.step(4 * DT);
      assert.equal(ship.alive, false);
    };
    const [chain, drops] = ['swarmChain', 'swarmDrops'].map((name) => runtime.getSystem(name));
    const got = () => [paid.length, chain._chain, drops._sinceDrop, state.entityList.filter((e) => e.type === 'pickup').length];
    const none = got();
    kill(late[0]);
    // A Dart takes its neighbours in the gatehouse with it, and they do pay.
    if (round === 4) {
      assert.deepEqual(got(), none, 'no award of any kind, no step of the chain, nothing towards a power-up');
      kill([...before].find((e) => e.alive));
      const [awards, links, tally] = got();
      assert.ok(awards > none[0] && links > none[1] && tally > none[2], 'as one of the stage\'s own gives');
    }
    for (const ship of before) if (ship.alive) kill(ship);
    const paidFor = paid.filter((p) => p.reason === 'kill').map((p) => p.killReward.victimId);
    assert.deepEqual(new Set(paidFor), new Set([...before].map((e) => e.id)), 'the stage\'s own pay, and the late ones do not');
    const { waveTotalKills, waveCreditedKills } = runtime.getSystem('survivalRewards')._ensure();
    assert.deepEqual([waveTotalKills, waveCreditedKills], [before.size, before.size], 'nor do they thin the share of the clear');
  }
});
