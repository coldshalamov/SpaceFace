// W-2 2026-12-06 — whatever the player puts in the Iron Maw's open mouth is swallowed, wherever
// the Maw appears, and a Swarm capital fight never silently pauses at range.
// The boss, its fight record and its mouth come from the real wave-5 spawn path (the same
// seed-4242 harness rc-02 uses); only the wave number and the fight key are moved afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { isSwarmIronMawFight, liveSwarmIronMaw, readIronMawMouth } from '../src/combat/capitalBossGeometry.js';
import { stampAssistChain } from '../src/combat/impulseKernel.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { capitalBossInRange } from '../src/systems/capitalBossEncounters.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { IRON_MAW } from '../src/data/encounters/capital-boss/iron-maw.js';
import { validateRows } from '../scripts/content/check.mjs';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';

const DT = 1 / 60;
const SEED = 4242;
const ARENA = 'helios_core';
const SPEC_WAVE = 5;

function boot() {
  const state = createGameState(SEED);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw), off: raw.off.bind(raw), once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const budget = makeBudgetApi(state);
  const spawned = [];
  const helpers = {
    spawnBudget: budget,
    routeCombatDamage(request) { helpers.routed.push(request); return { hullDamage: request.packet.channels.kinetic }; },
    routed: [],
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (!entity || entity.alive === false) return false;
      entity.alive = false;
      state.entities.delete(id);
      return true;
    },
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true, pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      spawned.push(entity);
      return entity;
    },
  };
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship', team: 0 };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED });
  Object.assign(state.run, { arenaId: ARENA, phase: 'active', wave: SPEC_WAVE });
  const ctx = { state, bus, helpers };
  survivalWave.init(ctx);
  const capSys = createProductionCapitalBossEncounters();
  capSys.init(ctx);
  return { state, bus, emitted, spawned, capSys, ctx, helpers };
}

function openMawOnWave(wave) {
  const h = boot();
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave: SPEC_WAVE, ruleset: SWARM_RULESET });
  h.bus.emit('run:wavePlanned', { wave: SPEC_WAVE, plan });
  h.bus.emit('run:waveStarted', { wave: SPEC_WAVE });
  for (let i = 0; i < 2; i++) {
    h.state.tick += 1; h.state.simTime += DT;
    survivalWave.update(DT); h.capSys.update(DT);
  }
  const boss = h.spawned.find((e) => e.data?.runCohort === SURVIVAL_COHORT_TAG && e.data.missionTag === 'capital_boss');
  assert.ok(boss, 'the real spawn path fields the Maw hull');
  const store = h.state.capitalBossEncounters.fights;
  const fight = store[`swarm:w${SPEC_WAVE}`];
  assert.ok(fight && fight.encounterId === IRON_MAW.id, 'the real spawn path opens the Maw fight');
  if (wave !== SPEC_WAVE) {
    // The rotation fields the Maw again later: the same fight under another round's key.
    delete store[fight.fightId];
    fight.fightId = `swarm:w${wave}`;
    fight.wave = wave;
    fight.wave = wave;
    fight.wave = wave;
    store[fight.fightId] = fight;
    h.state.run.wave = wave;
  }
  fight.mawStunUntil = fight.clock + 400; // the jaw is open
  boss.prevPos = boss.prevPos || { x: boss.pos.x, z: boss.pos.z };
  boss.prevPos.x = boss.pos.x; boss.prevPos.z = boss.pos.z; boss.prevRot = boss.rot;
  return { ...h, boss, fight };
}

// A rock at the mouth's centre, drifting `speed` WU/s toward the boss, as the real spawn helper makes bodies.
function rockInMouth(h, speed) {
  const mouth = readIronMawMouth(h.state);
  assert.ok(mouth, 'the jaw is open');
  const step = speed * DT;
  const body = h.helpers.spawnEntity({
    type: 'asteroid', team: 1, mass: 20, radius: 8, occupantGeneration: 1,
    pos: { x: mouth.x - mouth.forwardX * step, z: mouth.z - mouth.forwardZ * step },
    vel: { x: -mouth.forwardX * speed, z: -mouth.forwardZ * speed }, data: {},
  });
  body.prevPos = { x: mouth.x, z: mouth.z };
  return body;
}

test('a Maw on a wave other than 5 reports a mouth when the jaw is open', () => {
  for (const wave of [SPEC_WAVE, 3, 7, 12]) {
    const h = openMawOnWave(wave);
    assert.equal(isSwarmIronMawFight(h.fight), true, `W-2 2026-12-06: the Swarm Maw is known by its record on wave ${wave}`);
    assert.equal(liveSwarmIronMaw(h.state), h.fight);
    const mouth = readIronMawMouth(h.state);
    assert.ok(mouth, `W-2 2026-12-06: a wave-${wave} Maw has a mouth`);
    assert.equal(mouth.radius, 30);
    assert.ok(Math.abs(Math.hypot(mouth.x - h.boss.pos.x, mouth.z - h.boss.pos.z) - 58) < 1e-8);
  }
  assert.equal(isSwarmIronMawFight({ fightId: 'contract:x', encounterId: IRON_MAW.id }), false, 'an Adventure Maw is not a Swarm Maw');
  assert.equal(isSwarmIronMawFight({ fightId: 'swarm:w3', encounterId: 'something_else' }), false);
});

test('a rock on the player\'s Line, moving 10 WU/s into the open mouth, is swallowed', () => {
  const h = openMawOnWave(3);
  const rock = rockInMouth(h, 10);
  h.state.player = h.state.player || {};
  h.state.player.tether = { active: true, targetId: rock.id, attachmentId: 'w2-line' };
  h.capSys.scanSwarmMawIntake(DT);
  assert.equal(rock.alive, false, 'W-2 2026-12-06: a payload the player delivered has no speed floor');
  const meal = h.emitted.filter((e) => e.event === 'capitalBoss:mawSwallowed').at(-1)?.payload;
  assert.equal(meal?.credit, 'full');
});

test('a rock carrying the player\'s assist chain is swallowed at 10 WU/s, credited as a shot', () => {
  const h = openMawOnWave(3);
  const rock = rockInMouth(h, 10);
  stampAssistChain(rock, { rootActorId: h.state.playerId, rootVerb: 'weapon_hit',
    startedAt: h.state.simTime, startedTick: h.state.tick, hops: 0 });
  h.capSys.scanSwarmMawIntake(DT);
  assert.equal(rock.alive, false, 'W-2 2026-12-06: the player\'s assist chain has no speed floor either');
});

test('a rock with no player chain drifting at 10 WU/s through the mouth is not swallowed', () => {
  const h = openMawOnWave(3);
  const rock = rockInMouth(h, 10);
  h.capSys.scanSwarmMawIntake(DT);
  assert.equal(rock.alive, true, 'W-2 2026-12-06: drift under 80 WU/s is never vacuumed; the boss does not eat its own debris');
  const fast = rockInMouth(h, 200);
  h.capSys.scanSwarmMawIntake(DT);
  assert.equal(fast.alive, false, 'drift above the floor is still eaten (at credit none)');
});

test('a Swarm Maw fight with the pilot 1,500 WU away is not suspended', () => {
  const h = openMawOnWave(3);
  const far = { pos: { x: h.boss.pos.x + 1500, z: h.boss.pos.z } };
  assert.equal(capitalBossInRange(h.fight, h.boss, far), true, 'W-2 2026-12-06: a Swarm capital fight never goes quiet at range');
  h.fight.started = true; h.fight.suspended = false;
  assert.equal(capitalBossInRange(h.fight, h.boss, far), true);
  const contract = { ...h.fight, fightId: 'contract:capital', mode: 'adventure', started: true, suspended: false };
  assert.equal(capitalBossInRange(contract, h.boss, far), false, 'Adventure and missions keep the 900 WU hysteresis');
});

test('the real systems keep a Swarm Maw fight running with the pilot 1,500 WU away', () => {
  const h = openMawOnWave(3);
  const player = h.state.entities.get(h.state.playerId);
  player.pos.x = h.boss.pos.x + 1500; player.pos.z = h.boss.pos.z;
  const before = h.fight.clock;
  for (let i = 0; i < 400; i++) {
    h.state.tick += 1; h.state.simTime += DT;
    survivalWave.update(DT); h.capSys.update(DT);
  }
  assert.notEqual(h.fight.suspended, true, 'W-2 2026-12-06: a far pilot finds a live boss, not a frozen one');
  assert.ok(h.fight.clock > before, 'the score clock kept running at 1,500 WU');
});

test('the validator rejects a mouth whose near edge is inside the hull', async () => {
  const shipped = await validateRows('boss', [IRON_MAW]);
  assert.deepEqual(shipped.filter((e) => e.severity !== 'warning'), [],
    'the shipped 58/30 mouth (near edge 28 on a 28 hull) is lawful');
  const bad = { ...IRON_MAW, swarmMouth: { ...IRON_MAW.swarmMouth, centerAhead: 70 - 30, radius: 40 } };
  const result = await validateRows('boss', [bad]);
  assert.ok(result.some((e) => e.severity !== 'warning'), 'an overlapping mouth fails the score');
  assert.ok(result.some((e) => /near edge is inside the hull/.test(e.message)),
    'W-2 2026-12-06: a mouth that overlaps the hull is refused');
});
