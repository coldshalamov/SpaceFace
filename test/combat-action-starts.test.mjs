import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectiveKind } from '../src/ai/contracts.js';
import { COMBAT_ACTION_STARTS_PER_TICK } from '../src/combat/kernel.js';
import { core } from '../src/core/coreSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { actions } from '../src/systems/actions.js';
import { applyAIFiringIntent } from '../src/systems/aiFireIntent.js';
import { weapons } from '../src/systems/weapons.js';

const DT = 1 / 60;
const ACTION = 'action_burst';
const NPC_COUNT = 40;

test('the action system starts 40 NPC requests in FIFO batches of 16, 16, and 8, with the player first', () => {
  assert.equal(COMBAT_ACTION_STARTS_PER_TICK, 16);
  const state = createGameState(48);
  state.mode = 'flight';
  // Hit-stop can put the tick counter ahead of the simulation clock.
  state.tick = 61;
  state.simTime = 1;
  state.run.kind = 'survival';
  state.run.phase = 'active';
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers };
  Object.create(core).init(ctx);
  const actionSystem = Object.create(actions);
  actionSystem.init(ctx);
  const weaponSystem = Object.create(weapons);
  weaponSystem.init(ctx);
  const spawn = (extra) => helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, hull: 100, hullMax: 100,
    cap: 100, capMax: 100, team: 1, ...extra,
  });
  const armedSpec = {
    pos: { x: 0, z: 40 },
    data: {
      weapons: [{ defId: 'wpn_pulse_laser_s', slotIndex: 0, range: 300 }],
      runCohort: 'survival',
      ai: {
        motive: 'assigned_interdiction', engagementTrigger: 'authorized_hostile_spawn',
        zoneId: 'arena', approachTelegraph: 'engine_flare', noFireResponseWindowS: 1,
        combatDoctrineId: 'interceptor_flyby', roe: 'weapons_free', forcePlayerTarget: true,
        activity: { kind: 'attack_run', startedTick: 0 },
      },
    },
  };
  const mountedSlot = NPC_COUNT - 1 - COMBAT_ACTION_STARTS_PER_TICK;
  const actors = Array.from({ length: NPC_COUNT }, (_, index) => spawn(index === mountedSlot ? armedSpec : {})).reverse();
  const player = spawn({ isPlayer: true, team: 0, hull: 10_000, hullMax: 10_000, pos: { x: 80, z: 40 } });
  state.playerId = player.id;
  const victim = spawn({ team: 0, hull: 1, hullMax: 1 });
  const runActions = () => {
    actionSystem.update(DT);
    bus.flush();
  };
  const advanceClock = () => {
    state.tick++;
    state.simTime += DT;
  };
  // Finish combatant admission before queueing the burst so only the start cap controls it.
  for (let i = 0; i < 6; i++) {
    runActions();
    advanceClock();
  }

  const starts = [];
  const fire = [];
  const kills = [];
  const mountedFire = [];
  bus.on('combat:actionStarted', event => starts.push([event.actorId, event.startedTick]));
  bus.on('combat:actionPhase', event => {
    if (event.cueId === 'combat.action.burst.fire') fire.push([event.actorId, state.tick]);
  });
  bus.on('entity:killed', event => kills.push([event.id, event.killerId, event.tick, event.simTime]));
  bus.on('combat:fire', event => mountedFire.push([event.ownerId, state.tick]));

  const requestTick = state.tick;
  const requestTime = state.simTime;
  const lastActor = actors.at(-1);
  const armedActor = actors[COMBAT_ACTION_STARTS_PER_TICK];
  for (const actor of actors) {
    assert.ok(helpers.requestCombatAction({
      actorId: actor.id, actionId: ACTION,
      targetId: actor === lastActor ? victim.id : player.id,
      source: { kind: 'ai', controllerId: 'sg06' },
    }).ok);
  }
  assert.ok(helpers.requestCombatAction({
    actorId: player.id, actionId: ACTION, targetId: actors[0].id,
    source: { kind: 'player', controllerId: 'local' },
  }).ok);
  buildStepSpatialQuery(state);
  applyAIFiringIntent({
    entityId: armedActor.id,
    directive: { objective: { kind: ObjectiveKind.FOCUS, targetId: player.id, reason: 'combat_doctrine:interceptor_flyby:strike' } },
    action: { actionId: ACTION },
    combatDoctrine: { fireWindow: true },
  }, state);
  assert.equal(armedActor.data.intent.fire, true, armedActor.data.intent.fireBlockReason);

  for (const [index, count] of [16, 16, 8].entries()) {
    runActions();
    weaponSystem.update(DT, state);
    bus.flush();
    assert.equal(state.combatRuntime.actionStartsThisTick, count + (index === 0 ? 1 : 0));
    const batch = actors.slice(index * COMBAT_ACTION_STARTS_PER_TICK, index * COMBAT_ACTION_STARTS_PER_TICK + count);
    if (index === 0) batch.unshift(player);
    assert.deepEqual(starts.splice(0), batch.map(actor => [actor.id, state.tick]));
    assert.equal(fire.some(([actorId]) => actorId === lastActor.id), false);
    if (index === 0) {
      assert.deepEqual(mountedFire, [], 'the held burst must not fire its mounted gun');
      const pending = helpers.inspectCombat({ entityId: lastActor.id }).entity.actions.queued[0];
      assert.equal(pending.requestedTick, requestTick);
    }
    if (index === 1) assert.deepEqual(mountedFire, [[armedActor.id, state.tick]]);
    advanceClock();
  }

  assert.equal(state.combat.actions.requests.length, 0);
  assert.equal(state.combat.actions.cooldownReadyTickByActor[lastActor.id][ACTION], requestTick + 12);
  runActions();
  assert.equal(state.combatRuntime.actionStartsThisTick, 0);
  assert.deepEqual(fire.find(([actorId]) => actorId === lastActor.id), [lastActor.id, requestTick + 3]);
  assert.deepEqual(kills.map(([id, killerId, tick]) => [id, killerId, tick]), [[victim.id, lastActor.id, requestTick]]);
  assert.equal(kills[0][3], requestTime);
});
