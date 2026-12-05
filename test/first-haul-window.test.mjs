// L2-14 — the first haul has one fight. While story beat 1 (honest_work: the Ceres delivery
// is its closing step) is live, no hostile but the scripted first-haul ambush cast may be
// authorized on the player; lawful enforcement is exempt; after delivery the lane is dangerous
// again. Fixture shape mirrors test/ai-engagement-authority.test.mjs.

import assert from 'node:assert/strict';
import test from 'node:test';

import { authorizeAIEngagement } from '../src/ai/engagementAuthority.js';
import { ActivityKind, RulesOfEngagement, normalizeActivity } from '../src/ai/doctrine.js';
import { firstHaulInProgress, isFirstHaulAmbushCast } from '../src/systems/firstHaulWindow.js';

function ship(id, team, pos, ai = {}) {
  return {
    id,
    type: 'ship',
    alive: true,
    team,
    pos: { ...pos },
    vel: { x: 0, z: 0 },
    rot: 0,
    data: { ai: { ...ai }, intent: { fire: false }, combat: {} },
  };
}

function hunterAI(overrides = {}) {
  return {
    passive: false,
    lawful: false,
    forcePlayerTarget: true,
    hostileTeams: [0],
    motive: 'assigned_interdiction',
    engagementTrigger: 'authorized_hostile_spawn',
    zoneId: 'sector_hostile_zone',
    approachTelegraph: 'engine_flare',
    noFireResponseWindowS: 1,
    combatDoctrineId: 'interceptor_flyby',
    activity: normalizeActivity({
      kind: ActivityKind.ATTACK_RUN,
      reason: 'interdiction:player',
      anchor: { x: 1400, z: 0 },
      leashRadius: 2200,
      startedTick: 39840,
    }),
    roe: RulesOfEngagement.WEAPONS_FREE,
    ...overrides,
  };
}

function stateWith(ai, { beatIndex = 1, tick = 40000 } = {}) {
  const player = ship(1, 0, { x: 1600, z: 0 });
  const enemy = ship(2, 1, { x: 1400, z: 0 }, ai);
  const entities = new Map([[1, player], [2, enemy]]);
  return {
    tick,
    playerId: 1,
    player: { heat: 0 },
    story: { beatIndex },
    world: { currentSectorId: 'sector_helios_prime' },
    entities,
    entityList: [...entities.values()],
    combat: { trace: { events: [] } },
  };
}

function authorize(state) {
  return authorizeAIEngagement({
    state,
    self: state.entities.get(2),
    target: state.entities.get(1),
    tick: state.tick,
    objectiveReason: 'combat_doctrine:interceptor_flyby:strike',
    hostile: true,
  });
}

test('the window is keyed on the job state: beat 1 only', () => {
  assert.equal(firstHaulInProgress({ story: { beatIndex: 1 } }), true);
  assert.equal(firstHaulInProgress({ story: { beatIndex: 0 } }), false);
  assert.equal(firstHaulInProgress({ story: { beatIndex: 2 } }), false);
  assert.equal(firstHaulInProgress({}), false);
  assert.equal(firstHaulInProgress(null), false);
});

test('the scripted ambush cast is the one exemption by encounter kind', () => {
  assert.equal(isFirstHaulAmbushCast({ encounterKind: 'first_haul_ambush' }), true);
  assert.equal(isFirstHaulAmbushCast({ encounterKind: 'ambush_snare' }), false);
  assert.equal(isFirstHaulAmbushCast({}), false);
  assert.equal(isFirstHaulAmbushCast(null), false);
});

test('an interdiction hunter is denied on the player mid-first-haul', () => {
  const state = stateWith(hunterAI(), { beatIndex: 1 });
  const verdict = authorize(state);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.reason, 'first_haul_window');
});

test('the scripted first-haul ambush cast stays authorized in the window', () => {
  const state = stateWith(hunterAI({ encounterKind: 'first_haul_ambush' }), { beatIndex: 1 });
  const verdict = authorize(state);
  assert.equal(verdict.ok, true, `expected ok, got: ${JSON.stringify(verdict)}`);
});

test('lawful enforcement is exempt — a wanted pilot gets no free crime lane', () => {
  const state = stateWith(hunterAI({ lawful: true }), { beatIndex: 1 });
  const verdict = authorize(state);
  assert.equal(verdict.ok, true, `expected ok, got: ${JSON.stringify(verdict)}`);
});

test('the same hunter is authorized again once the haul is delivered', () => {
  const state = stateWith(hunterAI(), { beatIndex: 2 });
  const verdict = authorize(state);
  assert.equal(verdict.ok, true, `expected ok, got: ${JSON.stringify(verdict)}`);
});

test('beat 0 cold start is outside the window', () => {
  const state = stateWith(hunterAI(), { beatIndex: 0 });
  const verdict = authorize(state);
  assert.equal(verdict.ok, true, `expected ok, got: ${JSON.stringify(verdict)}`);
});
