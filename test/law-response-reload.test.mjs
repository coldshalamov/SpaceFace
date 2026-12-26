import test from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { loadScenarioContract } from '../src/sim/runtime/simScenarioDriver.js';
import { isHostileForAI } from '../src/ai/hostility.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { fnv1a } from '../src/save/checksum.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { friendlyFireRefuses } from '../src/combat/damage.js';
import { projectileHitPayload } from '../src/core/physics.js';
import { PURSUIT_RESOLVE_S } from '../src/systems/encounterDirector.js';

test('witness selection cannot hand an old dispatch to a replacement patrol at the same ID', () => {
  const patrol = { id: 8, occupantGeneration: 2, type: 'ship', alive: true,
    factionId: 'faction_scn', data: { ai: { lawful: true } } };
  const state = { entities: new Map([[patrol.id, patrol]]) };
  const incident = { id: 'old', status: 'responding',
    responderIds: [8], responderGenerations: { 8: 1 } };
  lawSecurity._reconcileWitnessChoice.call({ state }, incident);
  assert.equal(patrol.data.ai.witnessIncidentId, undefined);
  incident.responderGenerations[8] = 2;
  lawSecurity._reconcileWitnessChoice.call({ state }, incident);
  assert.equal(patrol.data.ai.witnessIncidentId, 'old', 'the original occupant may take the assignment');
});

test('Continue rebinds a station chase with its original clock and rejects a different occupant', async t => {
  const host = await bootSimHost({
    seed: 47, boot: { kind: 'scenario47a' },
    scenarioContract: loadScenarioContract('src/data/scenarios/47a.scenario.json').document,
  });
  t.after(() => host.dispose());
  const { state, bus, registry } = host;
  await host.enterFlight({ steps: 24 });
  const attacker = () => state.entityList.find(e => e.alive && e.data?.ai?.role === 'target_dummy');
  const patrols = () => state.entityList.filter(e => e.alive && e.data?.ai?.spawnContext === 'security_response');
  const report = () => {
    bus.emit('combat:damage', { attackerId: attacker().id, targetId: state.playerId, applied: 20, amount: 20, kind: 'kinetic' });
    return Object.values(state.lawSecurity.incidents).find(row => row.attackerId === attacker().id);
  };
  const oldId = attacker().id;
  const incident = report();
  await host.step(Math.ceil(60 * (incident.dispatchDelayS + 0.25)));
  const responding = patrols();
  assert.ok(responding.length > 0);
  for (const hull of responding) {
    assert.equal(hull.data.ai.securityTargetId, oldId);
    assert.equal(hull.data.ai.witnessIncidentId, incident.id);
    assert.ok(isHostileForAI(state, hull, attacker()));
  }
  const envelope = JSON.parse(JSON.stringify(registry.get('save').serialize('station-response')));
  const clock = { startedAt: incident.startedAt, lastDamageAt: incident.lastDamageAt,
    dispatchedAt: incident.dispatchedAt, nextIncidentTick: state.lawSecurity.nextIncidentTick };
  const savedStart = responding[0].data.ai.activity.startedTick;
  assert.ok((await host.reload(envelope, 'station-response')).ok);
  const resumed = Object.values(state.lawSecurity.incidents).find(row => row.id === incident.id);
  assert.notEqual(attacker().id, oldId);
  assert.equal(resumed.attackerId, attacker().id);
  assert.equal(resumed.attackerGeneration, attacker().occupantGeneration);
  assert.deepEqual({ startedAt: resumed.startedAt, lastDamageAt: resumed.lastDamageAt,
    dispatchedAt: resumed.dispatchedAt, nextIncidentTick: state.lawSecurity.nextIncidentTick }, clock);
  assert.equal(patrols().length, responding.length);
  for (const hull of patrols()) {
    assert.equal(hull.data.ai.activity.startedTick, savedStart, 'the challenge timer has already run');
    assert.equal(hull.data.ai.activity.targetId, attacker().id);
    assert.equal(hull.data.ai.securityTargetId, attacker().id);
    assert.equal(hull.data.combat.targetId, attacker().id);
    assert.equal(resumed.responderGenerations[hull.id], hull.occupantGeneration);
    assert.ok(isHostileForAI(state, hull, attacker()));
  }
  // Leaving the station still ends the chase on the original damage clock.
  attacker().pos.x = resumed.ringPos.x + resumed.radius + 1000;
  state.simTime = clock.lastDamageAt + 6.1;
  registry.get('lawSecurity')._updateIncident(`${resumed.stationId}:${resumed.attackerId}`, resumed);
  assert.equal(resumed.outcome, 'disengaged');

  const stale = structuredClone(envelope);
  stale.data.lawSecurity.patrolPursuits.rows[0].attackerGeneration++;
  stale.checksum = fnv1a(JSON.stringify(stale.data));
  assert.ok((await host.reload(stale, 'lost-offender')).ok);
  assert.notEqual(attacker().id, oldId);
  const restored = patrols();
  assert.equal(restored.length, responding.length);
  assert.equal(Object.keys(state.lawSecurity.incidents).length, 0);
  const bystander = { id: oldId, team: 1, factionId: 'faction_scn', data: {} };
  for (const hull of restored) {
    assert.equal(isHostileForAI(state, hull, bystander), false);
    assert.notEqual(hull.data.combat?.targetId, oldId);
    assert.notEqual(hull.data.combat?.lockTarget, oldId);
    assert.ok(!hull.data.intent?.fire);
    const record = state.world.records.byId[hull.data.worldRecordId];
    for (const ai of [hull.data.ai, record.ai]) {
      assert.equal(ai.securityTargetId, null);
      assert.equal(ai.witnessIncidentId, null);
      assert.notEqual(ai.activity?.targetId, oldId);
      assert.equal(ai.engagementTrigger, 'wanted_status');
    }
  }
  const fresh = report();
  await host.step(Math.ceil(60 * (fresh.dispatchDelayS + 0.25)));
  assert.ok(patrols().some(hull => hull.data.ai.securityTargetId === attacker().id
    && hull.data.ai.witnessIncidentId === fresh.id), 'a new assault earns a fresh dispatch');
});

test('a dispatched patrol can damage its assigned pirate, only during the actual incident', async t => {
  const host = await bootSimHost({
    seed: 47, boot: { kind: 'scenario47a' },
    scenarioContract: loadScenarioContract('src/data/scenarios/47a.scenario.json').document,
  });
  t.after(() => host.dispose());
  const { state, bus, registry } = host;
  await host.enterFlight({ steps: 24 });
  const player = state.entities.get(state.playerId);
  const spec = makeEnemySpawnSpec('reaver_pirate', 1, { x: player.pos.x + 350, z: player.pos.z },
    { factionId: 'faction_vael', startedTick: state.tick });
  spec.data.ai.spawnContext = 'sg06_reinforcement';
  const target = host.runtime.getHelpers().spawnEntity(spec);
  bus.emit('combat:damage', { attackerId: target.id, targetId: state.playerId, applied: 20, amount: 20, kind: 'kinetic' });
  const [key, incident] = Object.entries(state.lawSecurity.incidents).find(([, row]) => row.attackerId === target.id);
  await host.step(Math.ceil(60 * (incident.dispatchDelayS + 0.25)));
  const patrol = incident.responderIds.map(id => state.entities.get(id))
    .find(e => e.data.defId === 'ship_hornet' && e.data.ai.securityTargetId === target.id);
  assert.ok(patrol);
  assert.equal(patrol.team, target.team);
  assert.ok(isHostileForAI(state, patrol, target));
  const origin = { kind: 'weapon', id: 'wpn_pulse_laser_m' };
  const bolt = host.runtime.getHelpers().spawnEntity({
    type: 'projectile', ownerId: patrol.id, team: patrol.team, radius: 1, ttl: 2,
    pos: { x: target.pos.x - 1, z: target.pos.z }, vel: { x: 100, z: 0 },
    data: { kind: 'bullet', weaponId: origin.id, damage: 12, damageType: 'kinetic' },
  });
  assert.equal(bolt.data.attackSource.life, patrol.occupantGeneration);
  const hit = () => registry.get('combat').onHit(projectileHitPayload(bolt, target, target.pos));
  bolt.data.attackSource.life--;
  assert.equal(hit().reason, 'friendly_fire', 'an old bolt cannot inherit its replacement pilot’s orders');
  bolt.data.attackSource.life++;
  const result = hit();
  assert.ok(result.totalApplied > 0, result.reason);
  const refused = (from, to, source = origin) => friendlyFireRefuses(state, from, to, source);
  assert.ok(refused(patrol, { ...target, id: target.id + 1 }), 'a bystander cannot take the assigned shot');
  assert.ok(refused(patrol, { ...target, occupantGeneration: target.occupantGeneration + 1 }));
  assert.ok(refused({ ...patrol, occupantGeneration: patrol.occupantGeneration + 1 }, target));
  assert.ok(refused(patrol, { ...target, data: { ...target.data, trafficRole: 'hauler' } }));
  assert.ok(refused(patrol, target, { kind: 'collision' }));
  const inFlight = { ...patrol, data: { ...patrol.data, ai: { ...patrol.data.ai } } };
  target.pos.x = incident.ringPos.x + incident.radius + 1000;
  incident.lastDamageAt = state.simTime - 7;
  registry.get('lawSecurity')._updateIncident(key, incident);
  assert.equal(incident.outcome, 'disengaged');
  assert.equal(state.lawSecurity.incidents[key], undefined);
  assert.ok(refused(inFlight, target), 'the old order is powerless after disengagement');
  assert.equal(hit().reason, 'friendly_fire');
});

test('the pursuit director keeps the dispatched pilot and does not hail or spawn another on Continue', async t => {
  const host = await bootSimHost({ seed: 47 });
  t.after(() => host.dispose());
  await host.enterFlight({ steps: 24 });
  const { state, bus, registry } = host;
  const player = () => state.entities.get(state.playerId);
  const spec = makeEnemySpawnSpec('reaver_pirate', 1, { x: player().pos.x + 350, z: player().pos.z },
    { factionId: 'faction_vael', startedTick: state.tick });
  spec.homeSectorId = state.world.currentSectorId;
  spec.data.ai.spawnContext = 'sg06_reinforcement';
  spec.data.ai.targetId = state.playerId;
  const pirate = host.runtime.getHelpers().spawnEntity(spec);
  const interventions = [];
  bus.on('encounter:patrolIntervened', p => interventions.push(p));
  const director = registry.get('encounterDirector');
  const observe = now => director._tickHostilePursuitResolution(state.encounterDirector, state, now);
  const reload = async () => {
    const envelope = JSON.parse(JSON.stringify(registry.get('save').serialize('pursuit')));
    assert.ok((await host.reload(envelope)).ok);
    return id => {
      const row = envelope.data.entities.persistent.find(e => e.id === id);
      assert.ok(row?.data.worldRecordId, 'a fielded ship has a saved world identity');
      return state.entityList.find(e => e.data?.worldRecordId === row.data.worldRecordId);
    };
  };
  // Reload one second before the intervention. The original clock still applies.
  observe(state.simTime);
  state.simTime += PURSUIT_RESOLVE_S - 1;
  const before = (await reload())(pirate.id);
  observe(state.simTime);
  assert.equal(interventions.length, 0);
  state.simTime += 1;
  observe(state.simTime);
  const event = interventions.find(p => p.attackerId === before.id);
  assert.ok(event, 'the original pursuit reaches its deadline');
  const first = state.entities.get(event.patrolId);
  assert.equal(friendlyFireRefuses(state, first, before, { kind: 'weapon' }), false);
  // Saving on the arrival tick cannot depend on the patrol taking a turn first.
  const live = await reload();
  const target = live(before.id);
  const restored = live(event.patrolId);
  assert.equal(restored.data.ai.securityTargetId, target.id);
  assert.equal(friendlyFireRefuses(state, restored, target, { kind: 'weapon' }), false);
  observe(state.simTime);
  observe(state.simTime + PURSUIT_RESOLVE_S + 1);
  assert.equal(interventions.filter(p => [before.id, target.id].includes(p.attackerId)).length, 1);
});
