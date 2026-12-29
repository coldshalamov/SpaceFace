import assert from 'node:assert/strict';
import test from 'node:test';
import { COMBAT_ENSURE_PER_TICK, COMBAT_RESCAN_SLICES } from '../src/combat/kernel.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { CRYO_LOCK_STATUS_ID } from '../src/combat/cryoLock.js';
import { SHATTER_SHARD_COUNT } from '../src/combat/emergentPrimitives.js';
import { livePiecesFit, peekPendingSlam, PHYSICAL_BREAKUP_LAW, reserveFracture } from '../src/systems/hullFracture.js';
import { stampOccupantGeneration } from '../src/core/entity.js';
import { SG02_SYNC_NATIVE_MINT_BUDGET } from '../src/core/physics/nativeBudgets.js';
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

function lateImpact({ frozen = false, staleLock = false, hull = 4 } = {}) {
  const h = setup();
  const { state, bus, helpers, spawn, runSystems, combatSystem } = h;
  const player = spawn({ isPlayer: true, team: 0 });
  state.playerId = player.id;
  const rock = spawn({ type: 'asteroid', pos: { x: 150, z: 0 }, mass: 500, radius: 24 });
  for (let i = 0; i < COMBAT_ENSURE_PER_TICK; i++) spawn();
  const victim = spawn({ hull, hullMax: hull, mass: 16, radius: 12, pos: { x: 100, z: 0 } });
  runSystems();
  assert.equal(state.combat.entities[victim.id], undefined);
  const owner = Object.create(collisionConsequences);
  owner.init({ state, bus, helpers, registry: { get: name => name === 'combat' ? combatSystem : null } });
  const kernel = combatSystem.kernel;
  if (frozen) {
    // A previous packet is ahead of the freeze. Warming this hull cannot let
    // the shattering contact jump the queue.
    const tiny = scalarHitToDamagePacket({ damage: 1, damageType: 'kinetic', source: { kind: 'weapon' } });
    assert.equal(kernel.routeDamage({ targetId: victim.id, attackerId: player.id, packet: tiny }).deferred, true);
    kernel.capabilities(victim.id);
    state.combat.entities[victim.id].statuses[CRYO_LOCK_STATUS_ID] = { stacks: 1, expiresTick: state.tick + 60 };
    if (staleLock) stampOccupantGeneration(state, victim);
  }
  const kills = [], shards = [];
  bus.on('entity:killed', p => {
    if (p.id === victim.id) kills.push({ ...p, slam: peekPendingSlam(state, victim.id, state.tick) });
  });
  bus.on('combat:shattered', p => shards.push(p.count));
  const tick = state.tick;
  owner._resolveContact(victim, rock, {
    pos: { x: 105, z: 0 }, normal: { x: 1, z: 0 }, preSolveClosingSpeed: 50,
    tick, kind: 'contact', aId: victim.id, bId: rock.id,
  }, 4000, tick, { actorId: player.id, weaponId: null, tag: 'telekinesis', appliedTick: tick }, false);
  assert.equal(victim.alive, true);
  assert.equal(kills.length, 0);
  assert.equal(peekPendingSlam(state, victim.id), null, 'no note for unrelated damage while the contact waits');
  assert.ok(livePiecesFit(state, PHYSICAL_BREAKUP_LAW.livePieceCap), 'nothing reserved across a tick');
  return { ...h, player, victim, kills, shards, tick };
}

test('held collision arms its own slam at the lethal packet and preserves the original pose and credit', () => {
  const h = lateImpact();
  h.victim.pos.x += 25;
  h.advanceClock(); h.step();
  assert.equal(h.kills.length, 1);
  assert.equal(h.kills[0].killerId, h.player.id);
  assert.equal(h.kills[0].tick, h.tick);
  assert.equal(h.kills[0].slam?.pos.x, 100);
  assert.equal(h.kills[0].slam?.closingSpeed, 50);
});

test('held frozen impact pays for the shards when the killing packet lands', () => {
  const h = lateImpact({ frozen: true });
  h.advanceClock(); h.step();
  assert.equal(h.kills.length, 1);
  assert.equal(h.kills[0].shattered, true);
  assert.deepEqual(h.shards, [SHATTER_SHARD_COUNT]);
  assert.equal(h.state.entityList.filter(p => p.data?.shatterOf === h.victim.id).length, SHATTER_SHARD_COUNT);
});

test('a refused ring falls back to a normal lethal slam without suppressing wreckage', () => {
  const h = lateImpact({ frozen: true });
  h.advanceClock();
  const full = reserveFracture(h.state, SG02_SYNC_NATIVE_MINT_BUDGET);
  assert.ok(full);
  h.step();
  full.cancel();
  assert.equal(h.kills.length, 1);
  assert.notEqual(h.kills[0].shattered, true);
  assert.equal(h.kills[0].slam?.closingSpeed, 50);
  assert.deepEqual(h.shards, []);
});

test('a recycled slot does not freeze its new occupant with the previous lock', () => {
  const h = lateImpact({ frozen: true, staleLock: true });
  h.advanceClock(); h.step();
  assert.equal(h.kills.length, 1);
  assert.notEqual(h.kills[0].shattered, true);
  assert.equal(h.kills[0].slam?.closingSpeed, 50);
  assert.deepEqual(h.shards, []);
});

test('load and target reuse drop held effects, source reuse cannot inherit the earlier credit', () => {
  for (const change of ['load', 'target', 'attacker']) {
    const h = lateImpact({ frozen: true });
    if (change === 'load') h.bus.emit('save:loaded', {});
    else stampOccupantGeneration(h.state, change === 'target' ? h.victim : h.player);
    h.advanceClock(); h.step();
    if (change === 'attacker') {
      assert.equal(h.kills.length, 1);
      assert.equal(h.kills[0].killerId, null);
    } else {
      assert.equal(h.victim.hull, 4);
      assert.deepEqual(h.kills, []);
      assert.deepEqual(h.shards, []);
      assert.ok(livePiecesFit(h.state, PHYSICAL_BREAKUP_LAW.livePieceCap));
    }
  }
});

test('a surviving held impact cannot arm a later unrelated fracture', () => {
  const h = lateImpact({ hull: 10000 });
  h.advanceClock(); h.step();
  assert.ok(h.victim.hull > 0 && h.victim.hull < 10000);
  assert.equal(peekPendingSlam(h.state, h.victim.id), null);
});
