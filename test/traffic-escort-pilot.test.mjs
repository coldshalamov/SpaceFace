import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { traffic, CIVILIAN_ALARM_TTL_S } from '../src/systems/traffic.js';

test('a convoy follows its turning ward, changes sides at the crossing and hears a shot on the next turn', t => {
  const sim = createSimulation({ seed: 47, systems: [traffic] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_a';
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 105 } });
  state.playerId = pilot.id;
  const station = sim.spawn({ type: 'station', pos: { x: 1800, z: 0 }, radius: 75, data: { role: 'hub' } });
  const trafficHull = (role, x, z) => {
    const e = sim.spawn({ type: 'ship', team: 2, pos: { x, z }, radius: 9,
      data: { trafficRole: role, role, ai: { passive: true } } });
    state.traffic.freighters.push({ id: e.id, role, targetId: station.id, waitT: 0, nextTradeT: 1 });
    return e;
  };
  const left = trafficHull('hauler', -180, 0);
  const right = trafficHull('hauler', 360, 0);
  const escort = trafficHull('escort', 0, 0);
  trafficHull('patrol', 0, -40);
  const step = () => sim.runTicks(8);
  const follows = ward => {
    step();
    const intent = escort.data.intent;
    assert.ok(intent, 'an active escort should have a flight order');
    assert.equal(intent.moveZ, 1);
    const aim = Math.atan2(ward.pos.z - Math.sin(ward.rot) * 80, ward.pos.x - Math.cos(ward.rot) * 80);
    assert.ok(Math.abs(Math.sin(intent.aimAngle - aim)) < 1e-6 && Math.cos(intent.aimAngle - aim) > 0);
  };
  follows(left);
  left.rot = Math.PI / 2;
  follows(left);
  right.pos.x = 180;
  follows(left); // original roster order wins the tie
  right.pos.x = 175;
  follows(right);
  sim.bus.emit('combat:damage', { applied: 25, attackerId: 999, targetId: right.id, pos: { x: 174, z: 0 } });
  sim.step();
  assert.equal(right.data.violenceAlarmed, true);
  assert.ok(!left.data.violenceAlarmed);
  state.simTime += CIVILIAN_ALARM_TTL_S + 1;
  step();
  assert.equal(right.data.violenceAlarmed, false);
  sim.helpers.removeEntity(right.id, { immediate: true });
  follows(left);
});

test('a convoy screens the reported flank, hands off on dispatch, then returns to its ward', t => {
  const sim = createSimulation({ seed: 47, systems: [traffic, lawSecurity] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_test';
  state.playerId = sim.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { x: 250, z: 30 } }).id;
  const station = sim.spawn({ type: 'station', pos: { x: 1700, z: 0 }, radius: 65 });
  const hull = (role, x) => {
    const entity = sim.spawn({ type: 'ship', team: 2, pos: { x, z: 0 }, radius: 10,
      data: { trafficRole: role, ai: { passive: true, lawful: role === 'escort' } } });
    state.traffic.freighters.push({ id: entity.id, role, targetId: station.id, waitT: 0, nextTradeT: 8 });
    return entity;
  };
  const trader = hull('hauler', 0), escort = hull('escort', -80);
  const raider = sim.spawn({ type: 'ship', team: 1, pos: { x: 200, z: 0 }, data: { ai: { passive: false } } });
  const step = () => sim.runTicks(8);
  step();
  const fire = { ownerId: raider.id, origin: { ...raider.pos } };
  bus.emit('combat:fire', fire);
  step();
  assert.equal(escort.data.intent.aimAngle, 0, 'untargeted fire does not scatter the convoy');
  bus.emit('combat:fire', { ...fire, targetId: trader.id });
  step();
  assert.equal(trader.data.violenceAlarmed, true);
  const bearing = escort.data.intent.aimAngle;
  assert.ok(bearing > 0.5 && bearing < 1, 'round the shoulder instead of ramming through the trader');
  assert.equal(escort.data.intent.fire, false);
  raider.pos.z = -200;
  step();
  assert.equal(escort.data.intent.aimAngle, bearing, 'no tracking through cover');
  const law = sim.registry.get('lawSecurity');
  law._authorizeResponder(escort, raider, null, 'security_response');
  const dispatched = { ...escort.data.intent };
  step();
  assert.deepEqual(escort.data.intent, dispatched, 'ambient flight yields to the dispatched pilot');
  law._clearResponder(escort, raider.id);
  state.simTime += CIVILIAN_ALARM_TTL_S + 1;
  step();
  assert.equal(escort.data.intent.aimAngle, 0);
  assert.equal(escort.data.intent.fire, false);
});
