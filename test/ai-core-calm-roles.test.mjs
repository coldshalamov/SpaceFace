import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { systemCadenceTicks } from '../src/sim/schedule.js';
import { traffic } from '../src/systems/traffic.js';

test('one traffic turn steers both haulers, clears a blocked lane and keeps a patrol on station', t => {
  const sim = createSimulation({ seed: 42, systems: [traffic], runtimeConfig: { profileId: 'production' } });
  t.after(() => sim.dispose());
  const state = sim.state;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_test';
  state.playerId = sim.spawn({ type: 'ship', isPlayer: true, pos: { x: 55, z: 60 }, radius: 9 }).id;
  const depot = sim.spawn({ type: 'station', pos: { x: 155, z: 0 }, radius: 36, collides: true,
    data: { stationId: 'station_test', dockRadius: 38 } });
  function pilot(role, x, z) {
    const entity = sim.spawn({ type: 'ship', team: 2, pos: { x, z }, radius: 12, collides: true,
      data: { trafficRole: role, pilotPersonality: 'cocky', ai: { passive: true } } });
    state.traffic.freighters.push({ id: entity.id, role, targetId: depot.id, waitT: 0, nextTradeT: 10,
      orbitPhase: Math.PI / 2 });
    return entity;
  }
  const blocked = pilot('hauler', 0, 0);
  const clear = pilot('hauler', 0, 158);
  const guard = pilot('patrol', 155, 180);
  const rock = sim.spawn({ type: 'asteroid', pos: { x: 76, z: 6 }, radius: 23, collides: true });
  const period = systemCadenceTicks('traffic');
  sim.runTicks(period);
  assert.ok(blocked.data.intent.moveX < 0 && blocked.data.intent.aimAngle < 0);
  assert.equal(blocked.data.intent.boost, false);
  assert.ok(clear.data.intent.moveZ > 0 && clear.data.intent.aimAngle < 0);
  assert.equal(clear.data.intent.moveX, 0);
  assert.ok(Math.abs(guard.data.intent.aimAngle) > Math.PI / 2);
  assert.ok(guard.data.intent.moveZ > 0 && guard.data.intent.moveZ < 1);
  rock.pos.z = -190;
  sim.runTicks(period);
  assert.equal(blocked.data.intent.moveX, 0);
  assert.equal(blocked.data.intent.aimAngle, 0);
  assert.equal(blocked.data.intent.moveZ, 1);
});
