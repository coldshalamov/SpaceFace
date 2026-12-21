import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import assert from 'node:assert/strict';

import { ActivityKind, RulesOfEngagement, normalizeActivity } from '../src/ai/doctrine.js';
import { CombatDoctrineId } from '../src/ai/combatDoctrine.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';

const DT = 1 / 60;


const harness = await makeLiveRegistryHarness();
try {
  const { state, bus, helpers, registry } = harness;

  const player = helpers.spawnEntity(makeShipSpec({
    team: 0,
    x: 2780,
    factionId: 'faction_free',
    role: 'player_probe_target',
  }));
  const actor = helpers.spawnEntity(makeShipSpec({
    team: 1,
    x: 2600,
    factionId: 'faction_vael',
    ai: {
      squadId: 'sg06_live_registry_wing',
      archetype: 'pirate',
      doctrine: 'scavenger',
      preferredRole: 'leader',
      capabilities: ['drive', 'sensor', 'weapon', 'ranged'],
      combatDoctrineId: CombatDoctrineId.INTERCEPTOR_FLYBY,
      hostileTeams: [0],
      motive: 'assigned_interdiction',
      engagementTrigger: 'authorized_hostile_spawn',
      zoneId: 'zone_live_registry_probe',
      approachTelegraph: 'engine_flare',
      noFireResponseWindowS: 1,
      activity: normalizeActivity({
        kind: ActivityKind.ATTACK_RUN,
        reason: 'live_registry:attack_probe',
        anchor: { x: 2600, z: 0 },
        leashRadius: 1200,
      }),
      roe: RulesOfEngagement.WEAPONS_FREE,
    },
  }));
  state.playerId = player.id;
  buildStepSpatialQuery(state);

  const legacyIntent = Object.freeze({ fire: false, sentinel: 'live-registry-must-not-touch-legacy-intent' });
  actor.data.intent = legacyIntent;

  const armedIntentTicks = [];
  // Cross the authoritative one-second no-fire response window and the complete interceptor
  // strike. The SG-03 request is an exact tick, while the physical weapon intent deliberately
  // remains armed for the bounded doctrine fire window and must close during egress.
  for (let i = 0; i < 122; i++) {
    registry.step(DT);
    if (actor.data.intent.fire === true) armedIntentTicks.push(state.tick);
  }

  const events = state.combat.trace.events;
  const aiRequest = events.find((event) =>
    event.kind === 'action.requested' &&
    event.actorId === actor.id &&
    event.actionId === 'action_burst' &&
    event.source &&
    event.source.kind === 'ai' &&
    event.source.controllerId === 'sg06');
  const aiStart = events.find((event) =>
    event.kind === 'action.started' &&
    event.actorId === actor.id &&
    event.actionId === 'action_burst' &&
    event.source &&
    event.source.kind === 'ai' &&
    event.source.controllerId === 'sg06');
  const aiEffect = events.find((event) =>
    event.kind === 'action.effect' &&
    event.actorId === actor.id &&
    event.actionId === 'action_burst');
  const portDiagnostics = helpers.inspectAIPorts();
  const physicsDiagnostics = state.physicsRuntime && state.physicsRuntime.diagnostics;

  assert.equal(registry.getSystem('ai'), registry.getSystem('tacticalAI'), 'AI slot should resolve to tacticalAI when SG-06 backend is opted in');
  assert.equal(registry.getSystem('ai').name, 'tacticalAI', 'production AI slot should run the SG-06 system');
  assert.equal(physicsDiagnostics && physicsDiagnostics.sg02Ready, true, 'live SG-06 registry gate should run against SG-02 dynamic authority');
  assert(aiRequest, 'live registry tacticalAI should submit canonical action_burst through SG-03');
  assert(aiStart, 'SG-03 should start the live-registry AI action through the canonical queue');
  assert(aiEffect, 'SG-03 should own the live-registry AI action effect');
  assert.equal(aiRequest.target.entityId, player.id, 'live registry AI action should target the hostile ship through SG-03');
  assert.notEqual(actor.data.intent, legacyIntent, 'fire adapter should replace frozen legacy intent snapshots after doctrine permits fire');
  assert.equal(legacyIntent.fire, false, 'frozen legacy intent fixture must remain untouched');
  assert.equal(actor.data.intent.sentinel, 'live-registry-must-not-touch-legacy-intent',
    'fire adapter should preserve non-firing intent fields');
  assert.equal(armedIntentTicks[0], aiRequest.tick,
    'visible weapon intent should not arm before the canonical SG-03 request tick');
  assert(armedIntentTicks.length > 1,
    'physical weapon intent should remain armed across the doctrine fire window');
  assert.equal(armedIntentTicks.every((tick, index) => index === 0 || tick === armedIntentTicks[index - 1] + 1), true,
    'visible weapon intent should form one contiguous doctrine-authorized window');
  assert(armedIntentTicks.at(-1) < state.tick,
    'visible weapon intent should close before the completed-strike observation tick');
  assert.equal(aiEffect.tick, aiRequest.tick + 1,
    'canonical SG-03 burst effect should follow the doctrine-authorized request on the next tick');
  assert.equal(actor.data.intent.fire, false,
    'visible weapon intent should close after the canonical effect instead of remaining sticky');
  assert(portDiagnostics.acceptedManeuvers > 0, 'live registry tacticalAI should bind the production maneuver port');
  assert(portDiagnostics.flushedManeuvers > 0, 'production registry aiPorts should flush SG-06 maneuvers into SG-02');
  assert.equal(portDiagnostics.lastDropReason, null, 'live registry SG-06 maneuvers should not be dropped after SG-02 is ready');

  state.tick = 0;
  state.simTime = 0;
  bus.emit('game:started', {});
  assert.doesNotThrow(() => registry.step(DT),
    'default tacticalAI should reset its tick ledger after a new-game lifecycle reset');

} finally {
  harness.dispose();
}

console.log('SG-06 live production-registry checks OK');

async function makeLiveRegistryHarness() {
  const state = createGameState(0x4706c0df);
  state.mode = 'flight';
  assert.equal(state.settings.gameplay.physicsBackend, 'rapier-dynamic');
  assert.equal(state.settings.gameplay.aiBackend, 'sg06-tactical');
  state.settings.gameplay.tutorialHints = false;
  const bus = createBus();
  const helpers = {};
  const registry = createAuthoritativeRuntime({ state, bus, helpers, nodeSafeOnly: true, stepMode: 'worker' });
  assert.equal(registry.getSystem('ai'), registry.getSystem('tacticalAI'), 'opted-in registry should alias ai to tacticalAI');
  await ensureSg02Ready(registry, state);

  return {
    state,
    bus,
    helpers,
    registry,
    dispose: registry.dispose,
  };
}

async function ensureSg02Ready(registry, state) {
  for (let i = 0; i < 8; i++) {
    registry.step(DT);
    const physics = registry.getSystem('physics');
    if (physics && physics._sg02Init) await physics._sg02Init;
    const diag = state.physicsRuntime && state.physicsRuntime.diagnostics;
    if (diag && diag.backend === 'rapier-dynamic' && diag.sg02Ready === true) return;
  }
  assert.fail('SG-02 dynamic owner should initialize before live SG-06 registry fixture starts combat');
}

function makeShipSpec({ team, x, factionId, role = 'ship', ai = null }) {
  return {
    type: 'ship',
    alive: true,
    collides: true,
    radius: 12,
    mass: 32,
    thrust: 90,
    turnRate: 3,
    drag: 1.2,
    maxSpeed: 140,
    pos: { x, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    team,
    factionId,
    hull: 150,
    hullMax: 150,
    armorHp: 40,
    armorMax: 40,
    armorFlat: 2,
    shield: 60,
    shieldMax: 60,
    cap: 100,
    capMax: 100,
    capRegen: 8,
    flightModel: { inertia: 88 },
    data: {
      role,
      combatProfileId: 'combat_profile_standard_ship',
      ...(ai ? { ai } : {}),
    },
  };
}
