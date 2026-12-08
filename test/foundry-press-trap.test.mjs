// R13-6 — the start press is a trap. A hostile, or a body the pilot set moving, entering its
// bed at 30 WU/s or more trips a short stroke: a 0.35 s tell and a 0.6 s surge. The pilot never
// trips it. What the stroke crushes follows the freshest impulse record: a hull the pilot threw
// or whipped in is the pilot's kill and its receipt names the press; anything else is the arena's.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { restartedCyclePhase, FOUNDRY_PRESS_TIMING, foundryMachinePhase } from '../src/data/foundryMachineCycle.js';
import { crusherPhase, stepCrusher } from '../src/data/arenaModuleLibrary.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { planFoundryToys } from '../src/data/foundryArenaPlan.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { buildKillPresentationReceipt } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { killXpFor, survivalRewards } from '../src/systems/survivalRewards.js';

const PRESS_ID = 'foundry_start_press_ram';

function installToy() {
  const hall = planFoundryHall({ at: { x: 540, z: -300 } });
  const toy = planFoundryToys({ phase: 'idle', at: hall.at, lane: { x: 1, z: 0 },
    across: { x: 0, z: 1 }, spin: 0, wave: 1, seed: 4242, hall }).find(row => row.id === PRESS_ID);
  return { hall, toy };
}

test('the installed start press carries the trap the row calls for', () => {
  const { toy } = installToy();
  assert.ok(toy?.ram, 'the start press is installed');
  assert.ok(toy.trap, 'the press carries its trap record');
  assert.equal(toy.trap.minSpeedWuS, 30, 'the bed trips at 30 WU/s');
  assert.equal(toy.trap.tellS, 0.35, 'the trap tell is 0.35 s');
  assert.equal(toy.trap.surgeS, 0.6, 'the trap surge is 0.6 s');
  assert.ok(toy.trap.bedHalfX > 0 && toy.trap.bedHalfZ > 0, 'the bed has the machine footprint');
  assert.equal(toy.cycleOriginS, null);
});

test('the trap clock runs a 0.35 s tell into a 0.6 s surge, then rejoins the ordinary cycle', () => {
  // The pure clock the sim and the renderer both read (restartedCyclePhase under crusherPhase).
  const cycle = { tell: 1.5, surge: 1, calm: 4.5 };
  const first = { tell: 0.35, surge: 0.6 };
  assert.equal(restartedCyclePhase(0, cycle, first).phase, 'warning');
  assert.equal(restartedCyclePhase(0.349, cycle, first).phase, 'warning');
  assert.equal(restartedCyclePhase(0.35, cycle, first).phase, 'surge', 'the tell is exactly 0.35 s');
  assert.equal(restartedCyclePhase(0.949, cycle, first).phase, 'surge');
  assert.equal(restartedCyclePhase(0.95, cycle, first).phase, 'calm', 'the surge is exactly 0.6 s');
  assert.equal(restartedCyclePhase(0.5, cycle, first).trap, true, 'the first stroke is the trap stroke');
  // One ordinary calm after the trap surge, the ordinary cycle resumes: 1.5 s tells, 1 s surges.
  const secondTellStart = 0.35 + 0.6 + 4.5;
  assert.equal(restartedCyclePhase(secondTellStart, cycle, first).phase, 'warning');
  assert.equal(restartedCyclePhase(secondTellStart, cycle, first).trap, false, 'later strokes are the ambient cycle');
  assert.equal(restartedCyclePhase(secondTellStart + 1.5, cycle, first).phase, 'surge');
  assert.equal(restartedCyclePhase(secondTellStart + 2.5, cycle, first).phase, 'calm');
});

// --- the trap scanner, driven the way survivalArena's update drives it -------------------------

function trapHarness({ simTime = 20, tick = 1200 } = {}) {
  const { toy } = installToy();
  const state = createGameState(4242);
  state.simTime = simTime;
  state.tick = tick;
  state.entities = new Map();
  state.entityList = [];
  const bus = createBus();
  const arena = Object.create(survivalArena);
  arena.state = state;
  arena.bus = bus;
  const clocks = [];
  bus.on('foundry:machineClock', p => clocks.push({ ...p }));
  // The hall machine started at sim time 0, so `machineElapsed` is the live machine age.
  const foundry = { machineStartedAt: 0 };
  let nextId = 100;
  function addBody(spec) {
    const entity = {
      id: nextId++, alive: true, team: 1, radius: 4, mass: 10,
      pos: { x: toy.anvil.x, z: toy.anvil.z }, vel: { x: 0, z: 0 },
      type: 'ship', ...spec,
    };
    entity.pos = { ...spec.pos ?? { x: toy.anvil.x, z: toy.anvil.z } };
    entity.vel = { ...spec.vel ?? { x: 0, z: 0 } };
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
    return entity;
  }
  const player = addBody({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
  state.playerId = player.id;
  // survivalArena passes machineElapsed = state.simTime - foundry.machineStartedAt. Keep the
  // harness on that same clock instead of handing the scanner a machine age that disagrees with
  // the sim time the trap stamps onto the toy.
  function tickAt(machineElapsed) {
    state.simTime = foundry.machineStartedAt + machineElapsed;
    return arena._tickPressTrap(toy, foundry, state, machineElapsed);
  }
  return { state, bus, arena, toy, foundry, clocks, addBody, player, tickAt };
}

const inBed = (toy, dx = 0, dz = 0) => ({ x: toy.anvil.x + dx, z: toy.anvil.z + dz });

test('a hostile entering the bed at speed trips exactly one stroke; a loiterer cannot re-fire it', () => {
  const { state, toy, foundry, clocks, addBody, tickAt } = trapHarness();
  // machineElapsed past the arming floor, ambient phase calm (warmup 12 s: age 20 s is mid-cycle).
  const elapsed = 3.2; // first cycle: warning at 12+, so 3.2 s is inside the opening calm
  addBody({ pos: inBed(toy), vel: { x: 45, z: 0 } });
  const clock = tickAt(elapsed);
  assert.ok(clock, 'the fast hostile trips the trap');
  assert.equal(clock.tellS, 0.35);
  assert.equal(clock.surgeS, 0.6);
  assert.equal(clocks.length, 1, 'one machineClock receipt announces the restarted cycle');
  assert.equal(clocks[0].trapTellS, 0.35);
  assert.equal(clocks[0].trapSurgeS, 0.6);
  assert.equal(clocks[0].startedAt, state.simTime);
  assert.equal(clocks[0].machineStartedAt, foundry.machineStartedAt,
    'the receipt carries the untouched machine epoch so the renderer keeps the hall clock');
  assert.equal(toy.cycleOriginS, state.simTime, 'the trap stamps the cycle origin on the toy');
  assert.equal(toy.trapAttackerId, null, 'an uncaused hostile trip belongs to the arena');

  // The same hostile loitering in the bed (still fast, still qualifying) cannot fire a second
  // stroke: it never STOPPED qualifying, so there is no new edge.
  const again = tickAt(elapsed + 5.4);
  assert.equal(clocks.length, 1, 'no second stroke for the same continuous presence');
  assert.ok(again, 'the trap clock keeps driving the restarted cycle');
});

test('the pilot never trips the trap, even at speed inside the bed', () => {
  const { state, toy, clocks, player, tickAt } = trapHarness();
  player.pos.x = toy.anvil.x; player.pos.z = toy.anvil.z;
  player.vel.x = 80; player.vel.z = 0;
  const clock = tickAt(3.2);
  assert.equal(clock, undefined, 'no trap clock yet');
  assert.equal(clocks.length, 0, 'the pilot is never a trip');
});

test('a hostile slower than 30 WU/s drifts through without a stroke; a hostile wreck with no speed neither', () => {
  const { state, toy, foundry, clocks, addBody, tickAt } = trapHarness();
  addBody({ pos: inBed(toy), vel: { x: 29.9, z: 0 } });
  tickAt(3.2);
  assert.equal(clocks.length, 0, '29.9 WU/s is under the floor');
  addBody({ pos: inBed(toy, 5, 5), vel: { x: 0, z: 0 } });
  tickAt(3.2);
  assert.equal(clocks.length, 0, 'a resting hostile is the ambient cycle’s problem, not the trap’s');
});

test('a body the pilot threw trips the trap; the same body without the pilot’s mark does not', () => {
  const { state, toy, foundry, clocks, addBody, tickAt } = trapHarness();
  // A loose rock — not hostile, so only the freshest impulse record can qualify it.
  const rock = addBody({ type: 'asteroid', team: null, pos: inBed(toy), vel: { x: 40, z: 0 } });
  tickAt(3.2);
  assert.equal(clocks.length, 0, 'an uncaused rock is the room’s business');
  rock.pos.x += 500; // leaves the bed: the edge resets
  tickAt(3.3);
  recordImpulseProvenance(rock, {
    tag: 'massline_throw', actorId: state.playerId, appliedTick: state.tick, magnitude: 40,
  });
  rock.pos.x = toy.anvil.x; rock.pos.z = toy.anvil.z;
  const clock = tickAt(3.4);
  assert.ok(clock, 'the pilot’s throw trips the trap');
  assert.equal(clocks.length, 1);
  assert.equal(toy.trapAttackerId, state.playerId, 'the stroke carries the pilot’s throw credit');
});

test('a friendly ship is not hostile; the trap stays shut for it', () => {
  const { state, toy, foundry, clocks, addBody, tickAt } = trapHarness();
  addBody({ type: 'ship', team: 0, pos: inBed(toy), vel: { x: 50, z: 0 } });
  tickAt(3.2);
  assert.equal(clocks.length, 0, 'a friendly fast hull never trips the trap');
});

test('the trap respects its arming floor and never fires inside a running stroke', () => {
  const { state, toy, foundry, clocks, addBody, tickAt } = trapHarness();
  addBody({ pos: inBed(toy), vel: { x: 45, z: 0 } });
  tickAt(2.9);
  assert.equal(clocks.length, 0, 'before the 3 s arming floor there is no trap');
  // Past the floor with the same continuous presence the edge is gone, so clear the bed first.
  state.entityList.forEach(e => { if (e.type === 'ship' && e.team === 1) e.pos.x += 500; });
  tickAt(3.0);
  state.entityList.forEach(e => { if (e.type === 'ship' && e.team === 1) { e.pos.x = toy.anvil.x; e.pos.z = toy.anvil.z; } });
  tickAt(3.1);
  assert.equal(clocks.length, 1, 'armed and calm, the entering hostile trips');
  // During the trap's own warning the scanner cannot re-fire, even for a NEW entering body.
  addBody({ pos: inBed(toy, 3, 3), vel: { x: 60, z: 0 } });
  const machineNow = 3.1 + (0.35 / 2); // mid-tell of the trap stroke
  tickAt(machineNow);
  assert.equal(clocks.length, 1, 'a running stroke is never re-tripped');
});

test('the trap stroke’s surge verdict carries trap:true and the ambient one does not', () => {
  const { toy } = installToy();
  const clock = { originS: 20, tellS: 0.35, surgeS: 0.6 };
  // At age 0.4 of the trap clock the press is inside the trap surge.
  const verdict = stepCrusher(toy, { pos: { x: toy.anvil.x, z: toy.anvil.z }, vel: { x: 60, z: 0 }, mass: 11 }, 20.4, 1 / 60, clock);
  assert.equal(verdict.phase, 'surge');
  assert.equal(verdict.trap, true, 'the verdict marks the trap stroke so the pilot is spared it');
  // The same instant read without the trap clock is whatever the ambient cycle says — never trap.
  const ambient = stepCrusher(toy, { pos: { x: toy.anvil.x, z: toy.anvil.z }, vel: { x: 60, z: 0 }, mass: 11 }, 20.4, 1 / 60);
  assert.notEqual(ambient.trap, true);
});

// --- what the stroke crushes -----------------------------------------------------------------

test('a trap-fired stroke never bites the pilot; the ambient cycle still may', () => {
  const state = createGameState(4242);
  state.simTime = 30;
  state.tick = 1800;
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', arenaId: 'helios_core' };
  const bus = createBus();
  const arena = Object.create(survivalArena);
  arena.state = state;
  arena.bus = bus;
  arena.ctx = { state, bus, helpers: {} };
  const player = {
    id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 40, z: 0 },
    hull: 100, hullMax: 100, data: {},
  };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.entityList.push(player);
  const toy = { id: PRESS_ID, anvil: { x: 0, z: 0 }, cycle: { warningS: 1.5, surgeS: 1, calmS: 4.5 } };
  // Trap verdict at crumple speed: the pilot is spared entirely (no damage routed at all).
  arena._crushBody(player, toy, { speed: 80, trap: true, vel: { x: 40, z: 0 } }, state);
  assert.equal(player.hull, 100, 'the trap stroke is aimed at what tripped it, never the pilot');
  assert.equal(player.data.crusherCrushAt, undefined, 'no crush receipt was spent on the pilot');
});

test('what the press crushes follows the freshest impulse record and names the press on the receipt', async () => {
  const { combat } = await import('../src/systems/combat.js');
  const { applyFeatureConfigToMaps, PRODUCTION_FEATURES, restoreFeatureMaps, snapshotFeatureMaps } = await import('../src/data/featureFlags.js');
  const previousFlags = snapshotFeatureMaps();
  applyFeatureConfigToMaps(PRODUCTION_FEATURES);
  try {
    const state = createGameState(4242);
    state.simTime = 30;
    state.tick = 1800;
    state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', arenaId: 'helios_core' };
    const bus = createBus();
    const combatSystem = Object.create(combat);
    combatSystem.init({ state, bus, helpers: {} });
    const arena = Object.create(survivalArena);
    arena.state = state;
    arena.bus = bus;
    arena.ctx = { state, bus, helpers: {}, registry: { get: () => null } };
    const player = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: -500, z: 0 }, hull: 100, hullMax: 100, data: {} };
    state.playerId = player.id;
    state.entities.set(player.id, player);
    state.entityList.push(player);

    function hostileInBed(id, withPlayerMark) {
      const victim = {
        id, type: 'ship', team: 1, alive: true, radius: 4, mass: 11, pos: { x: 0, z: 0 }, vel: { x: 60, z: 0 },
        rot: 0, hull: 5, hullMax: 5, shield: 0, shieldMax: 0, armorHp: 0, armorMax: 0, flags: {},
        data: { level: 1, runCohort: 'survival', rewardEligible: true, threatClass: 'fodder' },
      };
      state.entities.set(victim.id, victim);
      state.entityList.push(victim);
      if (withPlayerMark) {
        recordImpulseProvenance(victim, {
          tag: 'massline_whip', actorId: state.playerId, appliedTick: state.tick, magnitude: 60,
        });
      }
      return victim;
    }

    const toy = { id: PRESS_ID, anvil: { x: 0, z: 0 }, cycle: { warningS: 1.5, surgeS: 1, calmS: 4.5 } };
    const kills = [];
    const damages = [];
    bus.on('entity:killed', p => kills.push({ ...p }));
    bus.on('combat:damage', p => damages.push({ ...p }));

    // A hostile the pilot whipped in: the crusher verdict names the pilot and the end is the press's.
    const thrown = hostileInBed(2, true);
    arena._crushBody(thrown, toy, { speed: 80, trap: true, vel: { x: 60, z: 0 } }, state);
    assert.equal(thrown.alive, false, 'a 5-hull hostile does not survive the press');
    const playerHit = damages.find(d => d.targetId === thrown.id && d.origin?.kind === 'crusher_jaws');
    assert.ok(playerHit, 'the crusher damage receipt exists');
    assert.equal(playerHit.attackerId, state.playerId, 'the freshest impulse record names the pilot');
    const playerKill = kills.find(k => k.id === thrown.id);
    assert.ok(playerKill, 'the kill receipt exists');
    assert.equal(playerKill.cause, 'crusher', 'the kill cause names the press end');

    // A hostile nobody threw: the same verdict is the arena's kill.
    const loose = hostileInBed(3, false);
    arena._crushBody(loose, toy, { speed: 80, trap: true, vel: { x: 60, z: 0 } }, state);
    const arenaHit = damages.find(d => d.targetId === loose.id && d.origin?.kind === 'crusher_jaws');
    assert.ok(arenaHit, 'the crusher damage receipt exists for the loose hostile');
    assert.notEqual(arenaHit.attackerId, state.playerId, 'no impulse record, no player credit');

    // The causal object need not be the victim: a rock the pilot threw into the bed springs the
    // trap, and the unmarked hostile already in the jaws is still the pilot's room kill.
    const trapToy = {
      id: PRESS_ID, anvil: { x: 0, z: 0 }, cycle: { warningS: 1.5, surgeS: 1, calmS: 4.5 },
      trap: { bedHalfX: 20, bedHalfZ: 20, armS: 3, minSpeedWuS: 30, tellS: 0.35, surgeS: 0.6, provenanceTicks: 180 },
    };
    state.simTime = 4;
    state.tick = 240;
    const sprungVictim = hostileInBed(4, false);
    sprungVictim.vel.x = 0;
    sprungVictim.vel.z = 0;
    const thrownRock = {
      id: 5, type: 'asteroid', team: null, alive: true, radius: 5, mass: 80,
      pos: { x: 0, z: 0 }, vel: { x: 45, z: 0 }, data: {},
    };
    state.entities.set(thrownRock.id, thrownRock);
    state.entityList.push(thrownRock);
    recordImpulseProvenance(thrownRock, {
      tag: 'massline_throw', actorId: state.playerId, appliedTick: state.tick, magnitude: 45,
    });
    const clock = arena._tickPressTrap(trapToy, { machineStartedAt: 0 }, state, 4);
    assert.ok(clock, 'the thrown rock springs the press');
    arena._crushBody(sprungVictim, trapToy, { speed: 80, trap: true, vel: { x: 0, z: 0 } }, state);
    const sprungHit = damages.find(d => d.targetId === sprungVictim.id && d.origin?.kind === 'crusher_jaws');
    assert.ok(sprungHit, 'the crusher damage receipt exists for the trap-sprung hostile');
    assert.equal(sprungHit.attackerId, state.playerId,
      'the separate player-thrown body in the bed carries the room-kill credit');
    combatSystem.kernel?.dispose();
  } finally {
    restoreFeatureMaps(previousFlags);
  }
});

// --- room level: the real install, the real tick, the real kill feed --------------------------
// The same trap driven end to end through survivalArena._tickToys on the installed hall toys:
// the stroke lands inside its 0.95 s window, the pilot's kill pays the room rate, and the
// ambient cycle the trap restarts still threatens the pilot on its own full tell.

const DT = 1 / 60;

function bootRoom(t) {
  const hall = planFoundryHall({ at: { x: 700, z: -650 } });
  const state = createGameState(4);
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const bus = createBus();
  const ctx = { state, bus, helpers: {} };
  const pilot = { ...makeShipEntitySpec('ship_kestrel', { team: 0, pos: hall.start }), id: 1, alive: true };
  state.entities.set(pilot.id, pilot);
  state.playerId = pilot.id;
  const awards = [];
  const kills = [];
  const bites = [];
  const clocks = [];
  const rewards = Object.create(survivalRewards);
  rewards.init(ctx);
  t.after(() => rewards.destroy());
  bus.on('run:awardRequested', payload => { if (payload.reason === 'kill') awards.push(payload); });
  bus.on('combat:crushed', receipt => bites.push({ ...receipt }));
  bus.on('foundry:machineClock', payload => clocks.push({ ...payload, tick: state.tick }));
  getCombatKernel(ctx).setKillHandler((victim, killerId, lethal) => {
    victim.alive = false;
    const receipt = { id: victim.id, killerId, tick: state.tick,
      presentation: buildKillPresentationReceipt(state, victim, killerId, lethal) };
    kills.push(receipt);
    bus.emit('entity:killed', receipt);
  });
  const toys = planFoundryToys({ phase: 'idle', at: hall.at,
    lane: { x: 1, z: 0 }, across: { x: 0, z: 1 }, spin: 0, wave: 1, seed: 4, hall });
  const room = Object.assign(Object.create(survivalArena), {
    ctx, bus, _hall: { hall, machineStartedAt: 0 }, _toys: toys, _installedAt: 0, _deferredFields: [],
  });
  const ram = toys.find(toy => toy.ram === true);
  assert.ok(ram, 'the start press installs its ram');
  // Calm, 5 s into the live round: past the trap's 3 s arm, well before the 12 s first tell.
  state.simTime = 5;
  state.tick = 300;
  noteSwarmPilotAction(state);
  // The pilot sits far from the press unless a test moves them.
  pilot.pos = { x: ram.anvil.x, z: ram.anvil.z - 260 };
  pilot.vel = { x: 0, z: 0 };
  return { hall, state, bus, pilot, room, ram, awards, kills, bites, clocks };
}

function waspIn(state, id, pos, vel) {
  const enemy = { ...makeEnemySpawnSpec('wasp_swarmer', 1, pos), id, alive: true };
  Object.assign(enemy.data, { runCohort: 'survival', runWave: 1 });
  enemy.pos = { ...pos };
  enemy.vel = { ...vel };
  state.entities.set(id, enemy);
  return enemy;
}

/** The harness has no physics owner: advance the clock and coast every listed body on its velocity. */
function runRoom({ state, room }, bodies, seconds) {
  const ticks = Math.round(seconds / DT);
  for (let i = 0; i < ticks; i++) {
    state.tick += 1;
    state.simTime += DT;
    for (const body of bodies) {
      if (body.alive === false) continue;
      body.pos.x += body.vel.x * DT;
      body.pos.z += body.vel.z * DT;
    }
    room._tickToys(DT, state);
  }
}

test('a Wasp the pilot shoves into the bed at 60 WU/s is crushed within 0.95 s and pays the pilot 2.5x', (t) => {
  const world = bootRoom(t);
  const { state, pilot, ram, awards, kills, bites, clocks } = world;
  assert.equal(ram.anvilRadius, 46, 'the trap press flattens the whole bed');
  // The pilot parks inside the bed: the trap stroke must spare them.
  pilot.pos = { x: ram.anvil.x + 30, z: ram.anvil.z };
  const thrown = waspIn(state, 2, { x: ram.anvil.x, z: ram.anvil.z - ram.trap.bedHalfZ - 10 }, { x: 0, z: 60 });
  recordImpulseProvenance(thrown, { actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900 });
  assert.equal(crusherPhase(ram, state.simTime).phase, 'calm');

  runRoom(world, [thrown], 1.5);

  assert.equal(clocks.length, 1, 'the trap trips once');
  assert.equal(clocks[0].trapTellS, 0.35);
  assert.equal(clocks[0].machineStartedAt, 0);
  assert.equal(thrown.alive, false, 'the Wasp is crushed');
  const kill = kills.find(row => row.id === thrown.id);
  assert.ok(kill.tick - clocks[0].tick <= Math.round(0.95 / DT),
    `crushed ${(kill.tick - clocks[0].tick) * DT}s after the trap tripped`);
  assert.equal(kill.killerId, pilot.id, 'the pilot owns the kill through the shove');
  assert.deepEqual(awards.map(row => row.xp), [Math.round(killXpFor(1) * 2.5)], 'the press kill pays 2.5x');
  assert.equal(bites.filter(row => row.entityId === pilot.id).length, 0, 'the trap stroke spares the pilot');
  assert.equal(pilot.hull, pilot.hullMax);
});

test('a hostile that flies into the bed alone does not trip the trap and survives, unpaid', (t) => {
  // R11: only player-moved hulls die in Swarm hazards, so the press must not slam on a hostile it will not kill.
  const world = bootRoom(t);
  const { state, pilot, ram, awards, kills, clocks } = world;
  const loose = waspIn(state, 3, { x: ram.anvil.x - ram.trap.bedHalfX - 6, z: ram.anvil.z }, { x: 60, z: 0 });
  runRoom(world, [loose], 1.5);
  assert.equal(clocks.length, 0, 'the press does not fire on a hostile nobody moved');
  assert.equal(loose.alive, true, 'the hostile is not flattened');
  assert.notEqual(kills.find(row => row.id === loose.id)?.killerId, pilot.id);
  assert.equal(awards.length, 0, 'nobody is paid for a hostile the room caught on its own');
});

test('a Wasp drifting into the bed at 10 WU/s does not trip it', (t) => {
  const world = bootRoom(t);
  const { state, pilot, ram, bites, clocks } = world;
  const drift = waspIn(state, 4, { x: ram.anvil.x, z: ram.anvil.z - ram.trap.bedHalfZ - 2 }, { x: 0, z: 10 });
  recordImpulseProvenance(drift, { actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900 });
  runRoom(world, [drift], 2);
  assert.ok(Math.abs(drift.pos.z - ram.anvil.z) < ram.trap.bedHalfZ, 'the Wasp is inside the bed');
  assert.equal(clocks.length, 0, 'no trap');
  assert.equal(bites.length, 0);
  assert.equal(drift.alive, true);
});

test('the pilot crossing the bed at 150 WU/s does not trip it', (t) => {
  const world = bootRoom(t);
  const { pilot, ram, bites, clocks } = world;
  pilot.pos = { x: ram.anvil.x - ram.trap.bedHalfX - 10, z: ram.anvil.z };
  pilot.vel = { x: 150, z: 0 };
  runRoom(world, [pilot], 1.2);
  assert.ok(pilot.pos.x > ram.anvil.x + ram.trap.bedHalfX, 'the pilot crossed the whole bed');
  assert.equal(clocks.length, 0, 'no trap');
  assert.equal(bites.length, 0);
});

test('the trap waits 3 s into the round and the ambient cycle restarts from the trap stamp', (t) => {
  const early = bootRoom(t);
  early.state.simTime = 1;
  early.state.tick = 60;
  const first = waspIn(early.state, 5, { x: early.ram.anvil.x, z: early.ram.anvil.z - early.ram.trap.bedHalfZ - 1 }, { x: 0, z: 60 });
  runRoom(early, [first], 0.5);
  assert.equal(early.clocks.length, 0, 'the trap is not armed in the first 3 s');
  assert.equal(first.alive, true);

  const ram = early.ram;
  const clock = { originS: 5, tellS: 0.35, surgeS: 0.6 };
  // Before the trap stamp the restarted cycle never reaches backwards: the press rests calm.
  assert.equal(crusherPhase(ram, 4.99, clock).phase, 'calm');
  assert.equal(crusherPhase(ram, 5.2, clock).phase, 'warning');
  assert.equal(crusherPhase(ram, 5.2, clock).trap, true);
  assert.equal(crusherPhase(ram, 5.5, clock).phase, 'surge');
  assert.equal(crusherPhase(ram, 6, clock).phase, 'calm');
  // Next ambient tell one calm (4.5 s) after the trap stroke ends, with the full 1.5 s tell.
  assert.equal(crusherPhase(ram, 10.44, clock).phase, 'calm');
  assert.equal(crusherPhase(ram, 10.46, clock).phase, 'warning');
  assert.equal(crusherPhase(ram, 10.46, clock).trap, false);
  assert.equal(crusherPhase(ram, 11.96, clock).phase, 'surge');
  const press = { ...FOUNDRY_PRESS_TIMING };
  assert.equal(foundryMachinePhase(press, 5.2, clock).phase, 'warning');
  assert.equal(foundryMachinePhase(press, 5.5, clock).phase, 'surge');
  assert.equal(foundryMachinePhase(press, 6, clock), null);
  assert.equal(foundryMachinePhase(press, 10.46, clock).phase, 'warning');
});


test('a stale vx/vz mirror does not hide a fast throw (native velocity is read first)', (t) => {
  const world = bootRoom(t);
  const { state, pilot, ram, clocks } = world;
  const thrown = waspIn(state, 8, { x: ram.anvil.x, z: ram.anvil.z - ram.trap.bedHalfZ - 4 }, { x: 0, z: 60 });
  thrown.vx = 0;
  thrown.vz = 0;
  recordImpulseProvenance(thrown, { actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900 });
  runRoom(world, [thrown], 1.2);
  assert.equal(clocks.length, 1, 'the trap trips on the native velocity');
  assert.equal(thrown.alive, false);
});

test('the ambient stroke still bites the pilot, before a trap and after one', (t) => {
  const before = bootRoom(t);
  before.pilot.pos = { ...before.ram.anvil };
  before.state.simTime = 13.4;
  before.state.tick = Math.round(13.4 * 60);
  runRoom(before, [], 0.3);
  assert.equal(before.clocks.length, 0);
  assert.equal(before.bites.filter(row => row.entityId === before.pilot.id).length, 1,
    'the first ambient stroke (12 s tell + 1.5 s) bites the pilot in the bed');

  const after = bootRoom(t);
  const { state, pilot, ram, bites, clocks } = after;
  const thrown = waspIn(state, 9, { x: ram.anvil.x, z: ram.anvil.z - ram.trap.bedHalfZ - 4 }, { x: 0, z: 60 });
  recordImpulseProvenance(thrown, { actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900 });
  runRoom(after, [thrown], 0.3);
  assert.equal(clocks.length, 1, 'the trap tripped');
  const stamp = clocks[0].tick;
  pilot.pos = { ...ram.anvil };
  pilot.vel = { x: 0, z: 0 };
  runRoom(after, [], 7.2);
  const pilotBites = bites.filter(row => row.entityId === pilot.id);
  assert.equal(pilotBites.length, 1, 'only the ambient stroke after the trap bites the pilot');
  const at = (pilotBites[0].tick - stamp) * DT;
  assert.ok(at >= 6.9 && at <= 7, `the ambient stroke lands one calm after the trap stroke (${at.toFixed(2)} s)`);
});
