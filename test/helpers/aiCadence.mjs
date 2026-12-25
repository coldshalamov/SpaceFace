// The same injected sensor and maneuver ports exercise both the legacy
// three-tick window and the live six-tick schedule.
import { ActivityKind, RulesOfEngagement, normalizeActivity } from '../../src/ai/doctrine.js';
import { createTacticalAISystem } from '../../src/systems/tacticalAI.js';

export function observeCadence({
  squadId, interval = 3, ticks = 30, count = 4, farX = null, authorityRadius = 5000,
  doctrine = true, batch = false,
}) {
  const player = ship(100, 0, 0);
  const hulls = Array.from({ length: count }, (_, i) => ship(30 + i, 1, farX ?? 200 + i * 40,
    doctrine ? combatAI() : { passive: false, roe: RulesOfEngagement.HOLD_FIRE, activity: null }));
  const actors = new Map([player, ...hulls].map((entity) => [entity.id, entity]));
  const refreshTicks = new Map(hulls.map((entity) => [entity.id, []]));
  const requestTicks = [];
  const frameFor = (entityId, tick) => {
    refreshTicks.get(entityId).push(tick);
    return frame(actors.get(entityId), player, tick, doctrine);
  };
  const tactical = createTacticalAISystem({
    seed: 47,
    config: {
      runtime: { decisionIntervalTicks: interval, memberBatchSize: 3, memberBatchSpreadTicks: 3 },
      trace: { enabled: false },
    },
    sensors: {
      frameFor,
      ...(batch ? {
        liveFramesFor(ids, tick) {
          // A missing batch result must still refresh through the single-frame port.
          return new Map(ids.slice(1).map(id => [id, frameFor(id, tick)]));
        },
      } : {}),
    },
    roster: {
      listSquads(tick) {
        return [{
          id: squadId, doctrine: 'patrol', faction: 'fixture', tick,
          members: hulls.map((entity) => ({
            id: entity.id,
            capabilities: ['drive', 'sensor', 'weapon', 'ranged'],
            combatDoctrineId: doctrine ? 'interceptor_flyby' : null,
            team: entity.team,
            alive: true,
            pos: entity.pos,
            passive: false,
            playerId: player.id,
            playerTeam: player.team,
            authorityOrigin: player.pos,
            authorityRadius,
          })),
        }];
      },
    },
    maneuver: { request(request) { if (request) requestTicks.push(request.tick ?? state.tick); return true; } },
    actionPortFactory: () => idleActionPort(),
  });
  const state = {
    tick: 0,
    playerId: player.id,
    player: { heat: 0 },
    world: { currentSectorId: 'sector_ceres_belt' },
    entities: actors,
    entityList: [player, ...hulls],
    combat: { trace: { events: [] } },
  };
  tactical.init({ state, bus: null, helpers: {} });
  for (let tick = 0; tick < ticks; tick++) {
    state.tick = tick;
    tactical.update(1 / 60, state);
  }
  return { refreshTicks, requestTicks, hulls: hulls.length, period: tactical.brain.thinkPeriodTicks };
}

export function longestGap(ticks, end) {
  let gap = 0;
  let last = null;
  for (const tick of ticks) {
    if (last != null) gap = Math.max(gap, tick - last);
    last = tick;
  }
  return Math.max(gap, end - (last ?? 0));
}

export function frame(entity, player, tick, doctrine = true) {
  return {
    tick,
    self: {
      id: entity.id, team: entity.team, pos: entity.pos, vel: entity.vel, rot: entity.rot,
      radius: entity.radius, hullFraction: 1, energyFraction: 1, heatFraction: 0,
      disabled: false, tethered: false, capabilities: ['drive', 'sensor', 'weapon', 'ranged'],
      subsystemFractions: {}, activity: entity.data.ai.activity || null, roe: entity.data.ai.roe,
      combatDoctrineId: doctrine ? 'interceptor_flyby' : null,
    },
    contacts: [{
      id: player.id, kind: 'ship', team: player.team, classification: 'live_hostile',
      pos: player.pos, vel: player.vel, radius: player.radius, confidence: 1, threat: 0.9,
      hostile: true, alive: true, valid: true, visible: true, tags: ['armed'],
    }],
    events: [],
  };
}

export function idleActionPort() {
  return {
    list() { return []; },
    canStart() { return { ok: false, reason: 'idle_fixture' }; },
    start() { return null; },
    status() { return 'idle'; },
    interrupt() { return true; },
  };
}

export function ship(id, team, x, ai = null) {
  return {
    id, type: 'ship', alive: true, team,
    factionId: team === 1 ? 'faction_reach' : 'faction_free',
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12,
    data: { ...(ai ? { ai } : {}), intent: { fire: false }, combat: {}, weapons: [{ projSpeed: 420 }] },
  };
}

export function combatAI() {
  return {
    passive: false, lawful: false, forcePlayerTarget: true, hostileTeams: [0],
    motive: 'assigned_interdiction', engagementTrigger: 'authorized_hostile_spawn',
    zoneId: 'zone_ceres_belt', combatDoctrineId: 'interceptor_flyby',
    activity: normalizeActivity({
      kind: ActivityKind.ATTACK_RUN, reason: 'test_attack_run', anchor: { x: 0, z: 0 },
      leashRadius: 2200, startedTick: 0,
    }),
    roe: RulesOfEngagement.WEAPONS_FREE,
  };
}
