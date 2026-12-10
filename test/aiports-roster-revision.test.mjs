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
  state.spatialHash.rebuild(state.entityList);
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
