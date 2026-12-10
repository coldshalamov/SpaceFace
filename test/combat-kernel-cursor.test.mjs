import assert from 'node:assert/strict';
import test from 'node:test';
import { COMBAT_ENSURE_PER_TICK, COMBAT_RESCAN_SLICES } from '../src/combat/kernel.js';
import { trackPloughReleases } from '../src/combat/ploughFlight.js';
import { core } from '../src/core/coreSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { projectileHitPayload } from '../src/core/physics.js';
import { createRunState } from '../src/core/runState.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { SWARM_CHAIN_STEP, SWARM_CHAIN_WINDOW_S, swarmChain } from '../src/systems/swarmChain.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';

const DT = 1 / 60;

function setup() {
  const state = createGameState(48);
  state.mode = 'flight';
  state.tick = 1;
  state.simTime = DT;
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers };
  Object.create(core).init(ctx);
  const act = Object.create(actions);
  act.init(ctx);
  const combatSystem = Object.create(combat);
  combatSystem.init(ctx);
  const spawn = (extra = {}) => helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, hull: 100, hullMax: 100,
    cap: 100, capMax: 100, capRegen: 8, team: 2, ...extra,
  });
  const runSystems = () => {
    act.update(DT);
    combatSystem.update(DT, state);
    bus.flush();
  };
  const advanceClock = () => {
    state.tick++;
    state.simTime += DT;
  };
  const step = () => { runSystems(); advanceClock(); };
  return { state, bus, helpers, spawn, runSystems, advanceClock, step, combatSystem };
}

test('a fleet enters through the live budget and the quiet cursor visits it within 30 ticks', () => {
  const { state, spawn, step } = setup();
  assert.deepEqual([COMBAT_ENSURE_PER_TICK, COMBAT_RESCAN_SLICES], [8, 30]);
  const ships = Array.from({ length: 60 }, (_, i) => spawn({ id: 200 - i }));
  const player = spawn({ isPlayer: true, team: 0 });
  state.playerId = player.id;
  const ordered = ships.slice().sort((a, b) => a.id - b.id);
  const ready = () => ordered.filter(ship => state.combat.entities[ship.id]);
  assert.equal(ready().length, 0);
  assert.ok(state.combat.entities[player.id], 'the player bypasses the occupied budget');
  while (ready().length < ships.length) {
    const before = ready().length;
    step();
    assert.ok(Number.isInteger(state.combatRuntime.ensuredThisTick));
    assert.ok(state.combatRuntime.ensuredThisTick <= COMBAT_ENSURE_PER_TICK);
    const after = ready().length;
    assert.equal(after - before, Math.min(COMBAT_ENSURE_PER_TICK, ships.length - before));
    assert.deepEqual(ready(), ordered.slice(0, after));
  }

  const visited = new Set();
  for (const ship of [...ships, player]) {
    Object.defineProperty(state.combat.entities[ship.id], 'heat', {
      get() { visited.add(ship.id); return 0; },
    });
  }
  assert.equal(state.combatRuntime.quietLatched, true);
  for (let i = 0; i < COMBAT_RESCAN_SLICES; i++) {
    step();
    const touched = state.combatRuntime.rescanTouchedThisTick;
    assert.ok(touched > 0 && touched <= Math.ceil((ships.length + 1) / COMBAT_RESCAN_SLICES));
  }
  assert.equal(visited.size, ships.length + 1);
});

test('live status events follow fresh id order after 200 seeded spawns and deaths', () => {
  const { state, bus, helpers, spawn, step } = setup();
  const live = Array.from({ length: 6 }, () => spawn());
  for (let i = 0; i < 200; i++) {
    if (live.length < 2 || state.rng() < 0.54) live.push(spawn());
    else {
      const [dead] = live.splice(Math.floor(state.rng() * live.length), 1);
      helpers.removeEntity(dead.id, { immediate: true });
      if (i % 3 === 0) live.push(spawn()); // Recycle the slot before its destroy receipt flushes.
    }
    bus.flush();
    step();
  }
  const applied = [];
  bus.on('combat:statusApplied', ({ targetId }) => applied.push(targetId));
  for (const target of live) {
    bus.emit('combat:routeDamage', {
      targetId: target.id,
      packet: { flags: { allowAnyTarget: true }, statuses: [{ id: 'status_burning' }] },
    });
  }
  step();
  step();
  assert.deepEqual(applied, live.map(ship => ship.id).sort((a, b) => a - b));
});

test('held hits present contact immediately and settle damage, chain credit and throw payoff', () => {
  const { state, bus, spawn, runSystems, advanceClock, step, combatSystem } = setup();
  const player = spawn({ isPlayer: true, team: 0 });
  state.playerId = player.id;
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 48 });
  state.run.phase = 'active';
  state.run.wave = 2;
  noteSwarmPilotAction(state);
  const chain = Object.create(swarmChain);
  chain.init({ state, bus });
  const shot = spawn({ type: 'projectile', ownerId: player.id, team: 0,
    data: { damage: 200, damageType: 'kinetic' } });
  const cohort = { hull: 1, hullMax: 1, data: { runCohort: 'survival' } };
  const first = spawn(cohort);
  bus.emit('projectile:hit', projectileHitPayload(shot, first, { x: 1, z: 0 }));
  assert.equal(chain.chainState().chain, SWARM_CHAIN_STEP);
  // The contact lands inside the chain window, but its settlement tick is past it.
  advanceClock();
  state.simTime += SWARM_CHAIN_WINDOW_S - 1.5 * DT;
  const ships = Array.from({ length: 19 }, () => spawn());
  const target = spawn(cohort);
  const contactTick = state.tick;
  const contactTime = state.simTime;
  const feedback = [];
  const damage = [];
  const kills = [];
  bus.on('presentation:vfxCue', cue => feedback.push(['spark', state.tick, cue.tick]));
  bus.on('audio:cue', cue => {
    if (cue.id === 'combat.impact.generic') feedback.push(['sound', state.tick, cue.tick]);
  });
  bus.on('combat:damage', p => damage.push([p.targetId, state.tick, p.tick, p.reliableGameplayFact]));
  bus.on('entity:killed', p => kills.push([p.id, p.killerId, p.tick, p.simTime]));
  bus.emit('combat:requestAction', { actorId: target.id, actionId: 'action_burst', targetId: player.id });
  runSystems();
  bus.emit('projectile:hit', projectileHitPayload(shot, target, { x: 1, z: 0 }));
  assert.deepEqual(feedback, [['spark', contactTick, contactTick], ['sound', contactTick, contactTick]]);
  assert.equal(target.hull, 1);
  assert.deepEqual(damage, []);
  assert.equal(state.combat.actions.requests.length, 1, 'a cold hull cannot start an action');
  advanceClock();
  step();
  assert.equal(target.hull, 0);
  assert.equal(target.lastDamageT, contactTime);
  assert.deepEqual(damage, [[target.id, contactTick + 1, contactTick, true]]);
  assert.deepEqual(kills, [[target.id, player.id, contactTick, contactTime]]);
  assert.equal(chain.chainState().chain, 2 * SWARM_CHAIN_STEP);
  assert.equal(feedback.length, 2);
  assert.ok(!state.combat.entities[ships[15].id], 'the held hit takes priority over the id walk');

  const rock = spawn({ type: 'asteroid', mass: 60, vel: { x: 200, z: 0 } });
  state.player.tether = { active: true, targetId: rock.id };
  trackPloughReleases(state);
  state.player.tether = { active: false, targetId: null };
  trackPloughReleases(state);
  for (let i = 0; i < COMBAT_ENSURE_PER_TICK; i++) spawn();
  const impactTarget = spawn({ hull: 1, hullMax: 1, mass: 60 });
  runSystems();
  const owner = Object.assign(Object.create(collisionConsequences), {
    state, bus, registry: { get: name => name === 'combat' ? combatSystem : null },
  });
  const ploughKills = [];
  bus.on('combat:ploughKill', payload => ploughKills.push(payload.pos));
  const contact = { pos: { x: 8, z: 2 }, normal: { x: 1, z: 0 }, surface: 'craft',
    provenance: { actorId: player.id, appliedTick: state.tick, tag: 'tether_throw' } };
  assert.equal(owner._routeImpactDamage(impactTarget, rock, contact, 200).deferred, true);
  assert.deepEqual(ploughKills, []);
  advanceClock();
  step();
  assert.equal(impactTarget.hull, 0);
  assert.deepEqual(ploughKills, [contact.pos]);
  assert.equal(state.massline2.plough.speed[rock.id], 140);
});
