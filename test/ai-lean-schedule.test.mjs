import assert from 'node:assert/strict';
import test from 'node:test';

import { ActivityKind, RulesOfEngagement, normalizeActivity } from '../src/ai/doctrine.js';
import { TacticalAIStack } from '../src/ai/stack.js';
import { resetSimCoreFlags, setSimCoreFlags, simCoreFlag, simLean } from '../src/core/simCoreFlags.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';

// LEAN-SIM A1 (2026-12-04): under SF_SIM_LEAN the tactical stack decides at 10 Hz per hull
// (slot id % 6) instead of 20 Hz (id % 3), hulls beyond FAR_DOCTRINE_WU decide on alternate
// 12-tick windows, and steering still lands every step. Flag off is the shipped schedule.

function withEnv(value, fn) {
  const before = process.env.SF_SIM_LEAN;
  const beforeCore = process.env.SF_SIM_CORE;
  const beforeGlobal = globalThis.__SF_SIM_CORE_FLAGS__;
  try {
    if (value == null) delete process.env.SF_SIM_LEAN;
    else process.env.SF_SIM_LEAN = value;
    resetSimCoreFlags();
    return fn();
  } finally {
    if (before === undefined) delete process.env.SF_SIM_LEAN; else process.env.SF_SIM_LEAN = before;
    if (beforeCore === undefined) delete process.env.SF_SIM_CORE; else process.env.SF_SIM_CORE = beforeCore;
    if (beforeGlobal === undefined) delete globalThis.__SF_SIM_CORE_FLAGS__;
    else globalThis.__SF_SIM_CORE_FLAGS__ = beforeGlobal;
    resetSimCoreFlags();
  }
}

test('simLean is off by default and listed (unknown flags default on)', () => {
  withEnv(null, () => {
    delete globalThis.__SF_SIM_CORE_FLAGS__;
    delete process.env.SF_SIM_CORE;
    resetSimCoreFlags();
    assert.equal(simLean(), false);
    assert.equal(simCoreFlag('simLean'), false);
  });
});

test('SF_SIM_LEAN=1 turns simLean on unless the override source names it', () => {
  withEnv('1', () => {
    delete globalThis.__SF_SIM_CORE_FLAGS__;
    delete process.env.SF_SIM_CORE;
    resetSimCoreFlags();
    assert.equal(simLean(), true, 'env alone turns it on');

    // An override global that does not name simLean: env still applies, global untouched.
    const global = { economySlicing: false };
    globalThis.__SF_SIM_CORE_FLAGS__ = global;
    resetSimCoreFlags();
    assert.equal(simLean(), true);
    assert.equal(simCoreFlag('economySlicing'), false, 'the other overrides still read');
    assert.equal('simLean' in global, false, 'the env merge never mutates the global');

    // The bench --ab lane names it explicitly per arm: explicit wins over the env.
    setSimCoreFlags({ simLean: false });
    assert.equal(simLean(), false);
    setSimCoreFlags({ simLean: true });
    assert.equal(simLean(), true);
    setSimCoreFlags({});
    assert.equal(simLean(), true, 'an empty override set leaves the env in charge');

    // The SF_SIM_CORE JSON source behaves the same way.
    delete globalThis.__SF_SIM_CORE_FLAGS__;
    process.env.SF_SIM_CORE = '{"simLean":false}';
    resetSimCoreFlags();
    assert.equal(simLean(), false, 'SF_SIM_CORE naming simLean beats SF_SIM_LEAN');
    process.env.SF_SIM_CORE = '{"economySlicing":false}';
    resetSimCoreFlags();
    assert.equal(simLean(), true);
    assert.equal(simCoreFlag('economySlicing'), false);
  });
  withEnv('0', () => {
    delete globalThis.__SF_SIM_CORE_FLAGS__;
    delete process.env.SF_SIM_CORE;
    resetSimCoreFlags();
    assert.equal(simLean(), false, 'only SF_SIM_LEAN=1 switches it on');
  });
});

test('the production system decides every 6 ticks under lean, 3 without; explicit intervals win', () => {
  withEnv(null, () => {
    setSimCoreFlags({ simLean: false });
    assert.equal(createTacticalAISystem().decisionIntervalTicks, 3);
    setSimCoreFlags({ simLean: true });
    assert.equal(createTacticalAISystem().decisionIntervalTicks, 6);
    assert.equal(createTacticalAISystem({ config: { runtime: { decisionIntervalTicks: 3 } } }).decisionIntervalTicks, 3,
      'an explicit runtime interval still wins under lean');
    assert.equal(createTacticalAISystem({ sensors: { frameFor() { return null; } } }).decisionIntervalTicks, 1,
      'injected-port fixtures keep their every-tick cadence under lean');
  });
});

test('the stack refresh period and batch spread follow the think interval only under lean', () => {
  withEnv(null, () => {
    const ports = fixturePorts([]);
    const build = (interval, spread = 3) => new TacticalAIStack({
      seed: 1, ports,
      config: { trace: { enabled: false }, runtime: { decisionIntervalTicks: interval, memberBatchSize: 3, memberBatchSpreadTicks: spread } },
    });
    setSimCoreFlags({ simLean: false });
    let stack = build(6);
    assert.equal(stack.refreshPeriodTicks, 3);
    assert.equal(stack.memberBatchSpreadTicks, 3);
    setSimCoreFlags({ simLean: true });
    stack = build(6);
    assert.equal(stack.thinkPeriodTicks, 6);
    assert.equal(stack.refreshPeriodTicks, 6);
    assert.equal(stack.memberBatchSpreadTicks, 6);
    stack = build(1, 1);
    assert.equal(stack.refreshPeriodTicks, 3, 'a stack pinned below the legacy period keeps 3');
    assert.equal(stack.memberBatchSpreadTicks, 1, 'an unspread batch stays unspread');
    stack = build(3);
    assert.equal(stack.refreshPeriodTicks, 3);
    assert.equal(stack.memberBatchSpreadTicks, 3);
  });
});

function runSchedule({ lean, interval, ticks = 72, farX = null }) {
  setSimCoreFlags({ aiPhasedThink: true, aiRefreshCadence: true, simLean: lean });
  try {
    const player = ship(100, 0, 0);
    const hulls = [30, 31, 32, 33, 34, 35, 36].map((id, index) => ship(id, 1, 200 + index * 40, combatAI()));
    if (farX != null) for (const hull of hulls) hull.pos.x = farX;
    const actors = new Map([player, ...hulls].map((entity) => [entity.id, entity]));
    const refreshTicks = new Map(hulls.map((entity) => [entity.id, []]));
    let requests = 0;
    const tactical = createTacticalAISystem({
      seed: 47,
      config: {
        runtime: { decisionIntervalTicks: interval, memberBatchSize: 3, memberBatchSpreadTicks: 3 },
        trace: { enabled: false },
      },
      sensors: {
        frameFor(entityId, tick) {
          refreshTicks.get(entityId).push(tick);
          return frame(actors.get(entityId), player, tick);
        },
      },
      roster: {
        listSquads(tick) {
          return [{
            id: 'lean_fixture', doctrine: 'patrol', faction: 'fixture', tick,
            members: hulls.map((entity) => ({
              id: entity.id,
              capabilities: ['drive', 'sensor', 'weapon', 'ranged'],
              combatDoctrineId: 'interceptor_flyby',
              team: entity.team, alive: true, pos: entity.pos, passive: false,
              playerId: player.id, playerTeam: player.team,
              authorityOrigin: player.pos, authorityRadius: 50000,
            })),
          }];
        },
      },
      maneuver: { request(request) { if (request) requests++; return true; } },
      actionPortFactory: () => idleActionPort(),
    });
    const state = {
      tick: 0, playerId: player.id, player: { heat: 0 },
      world: { currentSectorId: 'sector_ceres_belt' },
      entities: actors, entityList: [player, ...hulls], combat: { trace: { events: [] } },
    };
    tactical.init({ state, bus: null, helpers: {} });
    for (let tick = 0; tick < ticks; tick++) {
      state.tick = tick;
      tactical.update(1 / 60, state);
    }
    assert.equal(tactical.stack.thinkPeriodTicks, interval, 'the system interval and the stack period agree');
    return { refreshTicks, requests, hulls: hulls.length };
  } finally {
    setSimCoreFlags({});
  }
}

function gaps(ticks, end) {
  let max = 0;
  for (let index = 1; index < ticks.length; index++) max = Math.max(max, ticks[index] - ticks[index - 1]);
  return Math.max(max, end - ticks.at(-1));
}

test('lean: every near doctrine hull thinks on its own id % 6 slot, steering every tick', () => {
  withEnv(null, () => {
    const ticks = 72;
    const { refreshTicks, requests, hulls } = runSchedule({ lean: true, interval: 6, ticks });
    const perTick = new Map();
    for (const [id, list] of refreshTicks) {
      // Tick 0 seeds every hull (no cached picture yet); from then on only its own slot.
      for (const tick of list.slice(1)) {
        assert.equal(tick % 6, id % 6, `hull ${id} refreshed off its 6-tick slot at ${tick}`);
        perTick.set(tick, (perTick.get(tick) || 0) + 1);
      }
      assert.ok(list.length >= 12 && list.length <= 13, `hull ${id} refreshed ${list.length} times in ${ticks} ticks`);
      assert.ok(gaps(list, ticks - 1) <= 6, `hull ${id} went ${gaps(list, ticks - 1)} ticks without a picture`);
    }
    // Ids 30..36 bucket 0..5,0: at most two hulls on any one step.
    assert.ok(Math.max(...perTick.values()) <= 2);
    assert.ok(requests >= hulls * ticks, `steering requests ${requests} < ${hulls * ticks}`);
  });
});

test('lean: hulls beyond FAR_DOCTRINE_WU think on alternate 12-tick windows (5 Hz)', () => {
  withEnv(null, () => {
    const ticks = 96;
    const { refreshTicks } = runSchedule({ lean: true, interval: 6, ticks, farX: 2400 });
    for (const [id, list] of refreshTicks) {
      for (const tick of list.slice(1)) {
        assert.equal(tick % 6, id % 6, `far hull ${id} refreshed off its slot at ${tick}`);
        assert.equal(Math.floor(tick / 12) & 1, (id % 6) & 1, `far hull ${id} refreshed in the wrong window at ${tick}`);
      }
      // Two slots per 24 ticks: 5 Hz on average, two refreshes 6 ticks apart then an 18-tick gap.
      assert.ok(list.length >= 8 && list.length <= 9, `far hull ${id} refreshed ${list.length} times in ${ticks} ticks`);
      assert.ok(gaps(list, ticks - 1) <= 18, `far hull ${id} went ${gaps(list, ticks - 1)} ticks without a picture`);
    }
  });
});

test('lean schedule is deterministic run to run', () => {
  withEnv(null, () => {
    const first = runSchedule({ lean: true, interval: 6, ticks: 48 });
    const second = runSchedule({ lean: true, interval: 6, ticks: 48 });
    assert.deepEqual([...second.refreshTicks], [...first.refreshTicks]);
  });
});

test('flag off keeps the shipped 3-tick slot even when the interval is 6', () => {
  withEnv(null, () => {
    const ticks = 36;
    const { refreshTicks } = runSchedule({ lean: false, interval: 6, ticks });
    for (const [id, list] of refreshTicks) {
      for (const tick of list.slice(1)) assert.equal(tick % 3, id % 3, `hull ${id} left its 3-tick slot at ${tick}`);
      assert.ok(gaps(list, ticks - 1) <= 3);
    }
    // And the far rule stays dead without a world port, exactly as shipped.
    const far = runSchedule({ lean: false, interval: 3, ticks, farX: 2400 });
    for (const [id, list] of far.refreshTicks) assert.ok(gaps(list, ticks - 1) <= 3, `far hull ${id} slowed with the flag off`);
  });
});

function fixturePorts(members) {
  return {
    sensors: { frameFor() { return null; } },
    roster: { listSquads() { return members; } },
    maneuver: { request() { return true; } },
    actions: idleActionPort(),
  };
}

function frame(entity, player, tick) {
  return {
    tick,
    self: {
      id: entity.id, team: entity.team, pos: entity.pos, vel: entity.vel, rot: entity.rot,
      radius: entity.radius, hullFraction: 1, energyFraction: 1, heatFraction: 0,
      disabled: false, tethered: false, capabilities: ['drive', 'sensor', 'weapon', 'ranged'],
      subsystemFractions: {}, activity: entity.data.ai.activity || null, roe: entity.data.ai.roe,
      combatDoctrineId: 'interceptor_flyby',
    },
    contacts: [{
      id: player.id, kind: 'ship', team: player.team, classification: 'live_hostile',
      pos: player.pos, vel: player.vel, radius: player.radius, confidence: 1, threat: 0.9,
      hostile: true, alive: true, valid: true, visible: true, tags: ['armed'],
    }],
    events: [],
  };
}

function idleActionPort() {
  return {
    list() { return []; },
    canStart() { return { ok: false, reason: 'idle_fixture' }; },
    start() { return null; },
    status() { return 'idle'; },
    interrupt() { return true; },
  };
}

function ship(id, team, x, ai = null) {
  return {
    id, type: 'ship', alive: true, team,
    factionId: team === 1 ? 'faction_reach' : 'faction_free',
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12,
    data: { ...(ai ? { ai } : {}), intent: { fire: false }, combat: {}, weapons: [{ projSpeed: 420 }] },
  };
}

function combatAI() {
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

test('lean keeps the director, commander and mind on the 3-tick period, so tempo holds in seconds', () => {
  withEnv(null, () => {
    // EncounterDirector paces in calls (phaseTick++, cooldowns, pressure ramp per call against
    // call-count windows such as buildMinTicks 180). At 6 it would run at half speed in real time.
    // The squad commander (formation slew per call) and the enemy mind (think cap per call) share
    // the same period.
    const directorCalls = (lean, interval) => {
      setSimCoreFlags({ aiPhasedThink: true, aiRefreshCadence: true, simLean: lean });
      try {
        const stack = new TacticalAIStack({
          seed: 1, ports: fixturePorts([]),
          config: { trace: { enabled: false }, runtime: { decisionIntervalTicks: interval, memberBatchSize: 3, memberBatchSpreadTicks: 3 } },
        });
        const ticks = [];
        const commanderTicks = [];
        const update = stack.director.update.bind(stack.director);
        stack.director.update = (tick, ...rest) => { ticks.push(tick); return update(tick, ...rest); };
        for (let tick = 0; tick < 60; tick++) {
          stack.update(tick, {});
          if (stack.lastCommanderTick === tick) commanderTicks.push(tick);
        }
        return { ticks, commanderTicks, stack };
      } finally {
        setSimCoreFlags({});
      }
    };
    const lean = directorCalls(true, 6);
    assert.equal(lean.stack.thinkPeriodTicks, 6);
    assert.equal(lean.stack.pacedPeriodTicks, 3);
    assert.equal(lean.ticks.length, 20, 'twenty director calls a second under lean, as shipped');
    const legacy = directorCalls(false, 3);
    assert.deepEqual(lean.ticks, legacy.ticks, 'lean and shipped director schedules match');
    assert.equal(lean.commanderTicks.length, 20, 'twenty commander calls a second under lean');
    assert.deepEqual(lean.commanderTicks, legacy.commanderTicks, 'lean and shipped commander schedules match');
    // Flag off the director follows the configured interval exactly as before.
    assert.equal(directorCalls(false, 6).ticks.length, 10);
    assert.equal(directorCalls(true, 1).ticks.length, 60, 'an every-tick stack keeps an every-tick director');
  });
});

test('lean spreads the non-doctrine member batch evenly over the 6-tick window', () => {
  withEnv(null, () => {
    const members = Array.from({ length: 9 }, (_, index) => ({ id: 200 + index }));
    const selections = (lean) => {
      setSimCoreFlags({ simLean: lean });
      try {
        const stack = new TacticalAIStack({
          seed: 1, ports: fixturePorts([]),
          config: { trace: { enabled: false }, runtime: { decisionIntervalTicks: 6, memberBatchSize: 3, memberBatchSpreadTicks: 3 } },
        });
        const perTick = [];
        for (let tick = 0; tick < 36; tick++) {
          stack.refreshFromTick = tick;
          perTick.push([...stack._activeDecisionMembers(members, tick)]);
        }
        return perTick;
      } finally {
        setSimCoreFlags({});
      }
    };
    const lean = selections(true);
    for (let tick = 0; tick < lean.length; tick++) {
      assert.equal(lean[tick].length, tick % 2 === 0 ? 1 : 0, `tick ${tick}: one member every second phase`);
    }
    // Three per 6-tick window, the cursor walking the roster: each member once per 18 ticks.
    const counts = new Map();
    for (const ids of lean) for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
    assert.equal(counts.size, 9);
    for (const n of counts.values()) assert.equal(n, 2);
    // Flag off keeps the shipped 3-phase batch (phases 0..2 of each 3-tick window).
    const legacy = selections(false);
    for (let tick = 0; tick < legacy.length; tick++) assert.equal(legacy[tick].length, 1);
  });
});
