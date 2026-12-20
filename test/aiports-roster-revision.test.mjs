import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import assert from 'node:assert/strict';
import test from 'node:test';

import { setEntityDoctrine } from '../src/ai/doctrine.js';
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

test('the live roster retains unchanged ships, including ships with a team fallback faction', () => {
  const h = harness();
  const ship = h.attackers[0];
  const baseline = live(h);
  assert.equal(squadOf(baseline, ship.id).faction, 'team_1');
  assert.equal(live(h), baseline);

  setEntityDoctrine(ship, { activity: { kind: 'loiter', reason: 'test_hold' } });
  assert.equal(ship.data.ai.rosterRevision ?? 0, 0);
  assert.equal(live(h), baseline);
});

test('a moving formation keeps live poses, then releases a reassigned hull and admits it back once', () => {
  const h = harness();
  const [leader, wing] = h.attackers;
  const roster = live(h);
  const held = memberOf(roster, wing.id);
  wing.pos = { x: 8, z: 17 };
  h.player.pos = { x: 230, z: 2 };
  assert.equal(live(h), roster);
  assert.equal(held.pos, wing.pos);
  assert.equal(held.authorityOrigin, h.player.pos);

  wing.data.ai.coreOwned = true;
  const remaining = live(h);
  assert.deepEqual(squadOf(remaining, leader.id).members.map(m => m.id), [leader.id, h.attackers[2].id]);
  wing.data.ai.coreOwned = false;
  wing.data.ai.squadId = 'arrivals';
  const returned = live(h);
  assert.equal(squadOf(returned, wing.id).id, 'arrivals');
  assert.equal(returned.flatMap(row => row.members).filter(m => m.id === wing.id).length, 1);
  assert.equal(live(h), returned);
});

test('writes through setEntityDoctrine rebuild the live roster one field at a time', () => {
  const h = harness();
  const ship = h.attackers[0];
  let roster = live(h);

  function writeDoctrine(values) {
    const previousRevision = ship.data.ai.rosterRevision ?? 0;
    setEntityDoctrine(ship, values);
    assert.equal(ship.data.ai.rosterRevision, previousRevision + 1);
    const rebuilt = live(h);
    assert.notEqual(rebuilt, roster, Object.keys(values)[0]);
    assert.equal(live(h), rebuilt);
    roster = rebuilt;
    return squadOf(roster, ship.id);
  }

  assert.equal(writeDoctrine({ doctrine: 'official' }).doctrine, 'official');
  assert.equal(writeDoctrine({ formation: 'ring' }).formation, 'ring');
  assert.equal(writeDoctrine({ formationSpacing: 99 }).formationSpacing, 99);
  assert.equal(writeDoctrine({ formationBound: 321 }).formationBound, 321);
  assert.equal(writeDoctrine({ faction: 'faction_archive' }).faction, 'faction_archive');
  assert.equal(writeDoctrine({ squadId: 'reassigned_wing' }).id, 'reassigned_wing');

  writeDoctrine({ preferredRole: 'screen' });
  assert.equal(memberOf(roster, ship.id).preferredRole, 'screen');

  writeDoctrine({ combatDoctrineId: 'brawler_commit' });
  assert.equal(memberOf(roster, ship.id).combatDoctrineId, 'brawler_commit');

  writeDoctrine({ capabilities: ['tug'] });
  assert.ok(memberOf(roster, ship.id).capabilities.includes('tug'));

  writeDoctrine({
    factionBehavior: { ...PROFILE, disableChance: 0.9, firstFireAgainst: ['faction_archive'] },
  });
  const behavior = memberOf(roster, ship.id).factionBehavior;
  assert.equal(behavior.disableChance, 0.9);
  assert.deepEqual(behavior.firstFireAgainst, ['faction_archive']);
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
  buildStepSpatialQuery(state);
  return { state, bus, helpers, ports, attackers, player, tick: 60 };
}

function ship(id, team, x, z, ai) {
  return {
    id,
    type: 'ship',
    alive: true,
    team,
    factionId: team === 1 ? null : 'faction_free',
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

test('in-place AI capability list changes rebuild the retained roster, then restabilize', () => {
  const h = harness();
  const ship = h.attackers[0];
  const baseline = live(h);
  assert.deepEqual(memberOf(baseline, ship.id).capabilities, ['ranged']);
  assert.equal(live(h), baseline);

  ship.data.ai.capabilities.push('tug');
  const withTug = live(h);
  assert.notEqual(withTug, baseline);
  assert.deepEqual(memberOf(withTug, ship.id).capabilities, ['ranged', 'tug']);
  assert.equal(live(h), withTug);

  ship.data.ai.capabilities.splice(ship.data.ai.capabilities.indexOf('tug'), 1);
  const withoutTug = live(h);
  assert.notEqual(withoutTug, withTug);
  assert.deepEqual(memberOf(withoutTug, ship.id).capabilities, ['ranged']);
  assert.equal(live(h), withoutTug);
});

test('weapon damageType toggles EMP disable in place; ordinary types stay retained', () => {
  const h = harness();
  const ship = h.attackers[0];
  const weapon = ship.data.weapons[0];
  const baseline = live(h);
  assert.deepEqual(memberOf(baseline, ship.id).capabilities, ['ranged']);

  weapon.damageType = 'kinetic';
  assert.equal(live(h), baseline);
  weapon.damageType = 'energy';
  assert.equal(live(h), baseline);

  weapon.damageType = 'emp';
  const emp = live(h);
  assert.notEqual(emp, baseline);
  assert.deepEqual(memberOf(emp, ship.id).capabilities, ['disable', 'ranged']);

  weapon.damageType = 'energy';
  const ordinary = live(h);
  assert.notEqual(ordinary, emp);
  assert.deepEqual(memberOf(ordinary, ship.id).capabilities, ['ranged']);
  assert.equal(live(h), ordinary);
});

test('an existing disable capability survives EMP weapon toggles without a rebuild', () => {
  const h = harness();
  const ship = h.attackers[0];
  ship.data.ai.capabilities.push('disable');
  const baseline = live(h);
  assert.deepEqual(memberOf(baseline, ship.id).capabilities, ['disable', 'ranged']);

  ship.data.weapons[0].damageType = 'emp';
  assert.equal(live(h), baseline);
  assert.deepEqual(memberOf(baseline, ship.id).capabilities, ['disable', 'ranged']);

  ship.data.weapons[0].damageType = 'energy';
  assert.equal(live(h), baseline);
  assert.deepEqual(memberOf(baseline, ship.id).capabilities, ['disable', 'ranged']);
});

test('movement, activity and player authority refresh on the retained roster; entity team rebuilds it', () => {
  const h = harness();
  const ship = h.attackers[0];
  const baseline = live(h);
  const before = memberOf(baseline, ship.id);
  const radiusBefore = before.authorityRadius;
  assert.equal(before.playerId, h.player.id);
  assert.equal(before.playerTeam, h.player.team);

  ship.pos = { x: ship.pos.x + 25, z: ship.pos.z - 10 };
  ship.activity = { kind: 'screen', reason: 'roster_refresh_test' };
  h.player.pos = { x: ship.pos.x + 200, z: ship.pos.z + 40 };
  h.player.team = 3;
  h.state.camera.zoom = 72;

  assert.equal(live(h), baseline);
  const refreshed = memberOf(baseline, ship.id);
  assert.equal(refreshed.pos, ship.pos);
  assert.equal(refreshed.activity, ship.activity);
  assert.equal(refreshed.playerTeam, 3);
  assert.equal(refreshed.authorityOrigin, h.player.pos);
  assert.ok(refreshed.authorityRadius < radiusBefore);

  ship.team = 2;
  const teamed = live(h);
  assert.notEqual(teamed, baseline);
  assert.equal(memberOf(teamed, ship.id).team, 2);
  assert.equal(squadOf(teamed, ship.id).faction, 'team_2');
  assert.equal(live(h), teamed);
});
