import assert from 'node:assert/strict';
import test from 'node:test';

import { setEntityDoctrine, stampRosterRevision } from '../src/ai/doctrine.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { aiPorts } from '../src/systems/aiPorts.js';

const PROFILE = Object.freeze({
  pursuitCommitment: 0.5,
  preferredRange: 300,
  liveFormation: 'wedge',
  retreatHullFraction: 0.3,
  combatDoctrineId: 'interceptor_flyby',
  disableThenRun: false,
  firstFire: false,
  firstFireAgainst: Object.freeze(['faction_free']),
  firstFireCondition: null,
  stationDefenseAggression: 0,
  disableChance: 0.4,
  destroyTarget: false,
  fixedRoute: false,
});

test('live roster retains its object when nothing roster-identity changed, refreshing mutable fields', () => {
  const h = harness();
  const first = live(h);
  const second = live(h);
  assert.equal(second, first, 'an unchanged roster must be retained, not rebuilt');

  const ship0 = h.attackers[0];
  const movedPos = { x: 999, z: -999 };
  ship0.pos = movedPos;
  ship0.activity = { kind: 'loiter' };
  const third = live(h);
  assert.equal(third, first, 'pos/activity are mutable refresh fields, not roster identity');
  const member = memberOf(third, ship0.id);
  assert.equal(member.pos, movedPos);
  assert.equal(member.activity, ship0.activity);
});

test('mutating any covered roster field rebuilds the live roster with the new value', () => {
  const cases = [
    {
      name: 'doctrine',
      mutate: (h) => { h.attackers[0].data.ai.doctrine = 'official'; },
      check: (roster, h) => assert.equal(squadOf(roster, h.attackers[0].id).doctrine, 'official'),
    },
    {
      name: 'formation',
      mutate: (h) => { h.attackers[0].data.ai.formation = 'line'; },
      check: (roster, h) => assert.equal(squadOf(roster, h.attackers[0].id).formation, 'line'),
    },
    {
      name: 'formationSpacing',
      mutate: (h) => { h.attackers[0].data.ai.formationSpacing = 99; },
      check: (roster, h) => assert.equal(squadOf(roster, h.attackers[0].id).formationSpacing, 99),
    },
    {
      name: 'formationBound',
      mutate: (h) => { h.attackers[0].data.ai.formationBound = 321; },
      check: (roster, h) => assert.equal(squadOf(roster, h.attackers[0].id).formationBound, 321),
    },
    {
      name: 'preferredRole',
      mutate: (h) => { h.attackers[1].data.ai.preferredRole = 'leader'; },
      check: (roster, h) => assert.equal(memberOf(roster, h.attackers[1].id).preferredRole, 'leader'),
    },
    {
      name: 'combatDoctrineId',
      mutate: (h) => { h.attackers[1].data.ai.combatDoctrineId = 'brawler_commit'; },
      check: (roster, h) => assert.equal(memberOf(roster, h.attackers[1].id).combatDoctrineId, 'brawler_commit'),
    },
    {
      name: 'capabilities replaced',
      mutate: (h) => { h.attackers[1].data.ai.capabilities = ['tug']; },
      check: (roster, h) => assert.ok(memberOf(roster, h.attackers[1].id).capabilities.includes('tug')),
    },
    {
      name: 'capabilities mutated in place',
      mutate: (h) => { h.attackers[1].data.ai.capabilities.push('tug'); },
      check: (roster, h) => assert.ok(memberOf(roster, h.attackers[1].id).capabilities.includes('tug')),
    },
    {
      name: 'factionBehavior replaced',
      mutate: (h) => {
        h.attackers[2].data.ai.factionPresenceDoctrine = Object.freeze({
          ...PROFILE,
          disableChance: 0.9,
          firstFireAgainst: Object.freeze(['faction_archive']),
        });
      },
      check: (roster, h) => {
        const behavior = memberOf(roster, h.attackers[2].id).factionBehavior;
        assert.equal(behavior.disableChance, 0.9);
        assert.deepEqual([...behavior.firstFireAgainst], ['faction_archive']);
      },
    },
    {
      name: 'factionBehavior mutated in place on a mutable profile',
      prepare: (h) => {
        h.attackers[2].data.ai.factionPresenceDoctrine = {
          ...PROFILE,
          firstFireAgainst: ['faction_free'],
        };
      },
      mutate: (h) => { h.attackers[2].data.ai.factionPresenceDoctrine.disableChance = 0.91; },
      check: (roster, h) => assert.equal(memberOf(roster, h.attackers[2].id).factionBehavior.disableChance, 0.91),
    },
    {
      name: 'squadId',
      mutate: (h) => { h.attackers[0].data.ai.squadId = 'reassigned_wing'; },
      check: (roster, h) => {
        assert.equal(roster.length, 2);
        assert.equal(squadOf(roster, h.attackers[0].id).id, 'reassigned_wing');
      },
    },
    {
      name: 'team',
      mutate: (h) => { h.attackers[1].team = 7; },
      check: (roster, h) => assert.equal(memberOf(roster, h.attackers[1].id).team, 7),
    },
    {
      name: 'faction',
      mutate: (h) => { h.attackers[0].factionId = 'faction_archive'; },
      check: (roster, h) => assert.equal(squadOf(roster, h.attackers[0].id).faction, 'faction_archive'),
    },
  ];

  for (const entry of cases) {
    const h = harness();
    if (entry.prepare) entry.prepare(h);
    const baseline = live(h);
    assert.equal(live(h), baseline, `${entry.name}: unchanged roster must retain before the mutation`);
    entry.mutate(h);
    const rebuilt = live(h);
    assert.notEqual(rebuilt, baseline, `${entry.name}: roster must rebuild after the mutation`);
    entry.check(rebuilt, h);
  }
});

test('setEntityDoctrine stamps rosterRevision only for roster-identity fields', () => {
  const h = harness();
  const ship1 = h.attackers[1];
  const baseline = live(h);

  setEntityDoctrine(ship1, { activity: { kind: 'loiter', reason: 'test_hold' } });
  assert.equal(ship1.data.ai.rosterRevision || 0, 0, 'an activity-only write must not stamp a revision');
  assert.equal(live(h), baseline, 'an activity-only write must not rebuild the roster');

  setEntityDoctrine(ship1, { preferredRole: 'screen' });
  assert.equal(ship1.data.ai.rosterRevision, 1, 'a covered-field write through setEntityDoctrine stamps once');
  const rebuilt = live(h);
  assert.notEqual(rebuilt, baseline, 'a stamped revision must rebuild the roster');
  assert.equal(memberOf(rebuilt, ship1.id).preferredRole, 'screen');
  assert.equal(live(h), rebuilt, 'the rebuilt roster retains again once the snapshot is refreshed');

  // The exported stamper covers direct writers outside setEntityDoctrine.
  const ship2 = h.attackers[2];
  ship2.data.ai.preferredRole = 'leader';
  stampRosterRevision(ship2);
  const restamped = live(h);
  assert.notEqual(restamped, rebuilt, 'stampRosterRevision must rebuild the roster');
  assert.equal(memberOf(restamped, ship2.id).preferredRole, 'leader');
});

function live(h) {
  h.tick += 1;
  h.state.tick = h.tick;
  return h.helpers.aiRoster.liveListSquads(h.tick);
}

function memberOf(roster, entityId) {
  for (const squad of roster) {
    const member = squad.members.find((row) => row.id === entityId);
    if (member) return member;
  }
  assert.fail(`entity ${entityId} missing from roster`);
}

function squadOf(roster, entityId) {
  const squad = roster.find((row) => row.members.some((member) => member.id === entityId));
  assert.ok(squad, `entity ${entityId} missing from roster`);
  return squad;
}

function harness() {
  const state = createGameState(47);
  state.mode = 'flight';
  state.tick = 60;
  state.world.currentSectorId = 'sector_ceres_belt';
  state.world.sectors.sector_ceres_belt = { id: 'sector_ceres_belt', tier: 2, security: 0.35 };
  const bus = createBus();
  const helpers = {};
  const ports = Object.create(aiPorts);
  ports.init({ state, bus, helpers, registry: { get() { return null; } } });

  const attackers = [];
  for (let index = 0; index < 3; index++) {
    attackers.push(ship(100 + index, 1, index * -18, (index - 1) * 42, {
      squadId: 'allocation_wing',
      doctrine: 'scavenger',
      preferredRole: index === 0 ? 'leader' : 'striker',
      passive: false,
      combatDoctrineId: 'interceptor_flyby',
      capabilities: ['ranged'],
      factionPresenceDoctrine: PROFILE,
      roe: 'weapons_free',
    }));
  }
  const player = ship(200, 0, 520, -90, null);
  state.playerId = player.id;
  const entities = [...attackers, player];
  state.entities = new Map(entities.map((entity) => [entity.id, entity]));
  state.entityList = entities.slice();
  state.spatialHash.rebuild(state.entityList);
  return { state, bus, helpers, ports, attackers, player, tick: 60 };
}

function ship(id, team, x, z, ai) {
  return {
    id,
    type: 'ship',
    alive: true,
    team,
    factionId: team === 1 ? 'faction_reach' : 'faction_free',
    pos: { x, z },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 12,
    mass: 32,
    maxSpeed: 140,
    turnRate: 2.4,
    hull: 100,
    hullMax: 100,
    cap: 100,
    capMax: 100,
    data: {
      ...(ai ? { ai } : {}),
      intent: { fire: false },
      combat: {},
      weapons: [{ defId: 'wpn_pulse_laser_s', projSpeed: 420 }],
    },
  };
}
