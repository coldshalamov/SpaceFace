import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { PRODUCTION_FEATURES } from '../src/runtime/runtimeProfiles.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { CRYO_LOCK_DURATION_TICKS } from '../src/combat/cryoLock.js';
import { CRYO_ARENA_ID, cryoZoneAt } from '../src/systems/cryoDriftArena.js';
import { FREIGHT_HOLD_TICKS } from '../src/systems/freightLane.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';

test('Cryo Delivery seats escorts behind the freight, then only late cuts spend a lock on a hot impact', t => {
  const sim = createSimulation({ seed: 4242, runtimeConfig: { features: PRODUCTION_FEATURES },
    systems: [spawnBudget, survivalArena, survivalWave, swarmCourseTwists] });
  const { state, bus, registry } = sim;
  const arena = registry.get('survivalArena');
  const wave = registry.get('survivalWave');
  const twists = registry.get('swarmCourseTwists');
  const kernel = getCombatKernel(registry.ctx);
  t.after(() => { twists.destroy(); wave.destroy(); arena.destroy(); kernel.dispose(); sim.dispose(); });
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 1, pos: { x: -820, z: 520 }, isPlayer: true,
    radius: 10, mass: 60, hull: 200, hullMax: 200, data: {} });
  state.playerId = pilot.id;
  const options = { seed: 4242, wave: 12, arenaId: CRYO_ARENA_ID, ruleset: SWARM_RULESET };
  state.run = Object.assign(createRunState({ ...options, kind: 'survival' }), options, { phase: 'active' });
  let departure;
  let riders;
  const shocks = [];
  bus.on('freight:departed', p => { departure = p; });
  bus.on('swarm:freightRiders', p => { riders = p.riders; });
  bus.on('swarm:cryoWeather', p => { if (p.cue === 'thermal_shock') shocks.push(p); });
  const plan = planWave(options);
  assert.ok(plan.schedule.some(row => row.rideFreight), JSON.stringify(plan.schedule));
  bus.emit('run:wavePlanned', { wave: 12, plan });
  bus.emit('run:waveStarted', { wave: 12, tick: 0 });
  const room = arena.cryoRoomForWave(12);
  assert.ok(room);
  for (let i = 0; i < 480; i++) {
    state.tick++;
    state.simTime = state.tick / 60;
    wave.update(1 / 60, state);
    if (wave._freightQueue?.length) break;
  }
  assert.ok(wave._freightQueue?.length, 'the wave requested a ride');
  state.simTime = arena._freight.diagnostics().nextDepartAt;
  state.tick = Math.round(state.simTime * 60);
  arena.update(1 / 60, state);
  assert.equal(departure.members.length, 5);
  const boxes = departure.members.map(m => state.entities.get(m.id));
  assert.deepEqual(riders.map(r => r.memberId), boxes.slice(2).map(e => e.id));
  const [early, late, expired] = boxes;
  assert.equal(cryoZoneAt(room, early.pos), 'insulated');
  late.pos.x = room.at.x + 475;
  expired.pos.x = room.at.x + 410;
  assert.equal(cryoZoneAt(room, late.pos), 'cold');
  assert.equal(cryoZoneAt(room, expired.pos), 'cold');
  for (const box of [early, late, expired]) {
    const id = 'line_' + box.id;
    state.combat.attachments.byId[id] = {
      id, defId: 'attachment_massline', ownerId: pilot.id, targetId: box.id, controllerId: pilot.id,
      state: 'active', createdTick: state.tick, lastTension: 1e9, lastImpulse: 0, lastYank: 0,
    };
  }
  for (let i = 0; i < FREIGHT_HOLD_TICKS; i++) {
    state.tick++;
    state.simTime = state.tick / 60;
    for (const line of Object.values(state.combat.attachments.byId)) line.lastReelTick = state.tick;
    arena._freight.update(1 / 60, state);
    twists.update(1 / 60);
  }
  assert.ok([early, late, expired].every(box => box.data.freightReleased));
  const target = sim.spawn({ type: 'ship', team: 2, pos: { x: room.at.x + 520, z: room.at.z + 240 },
    mass: 2, radius: 12, hull: 100, hullMax: 100, data: {} });
  assert.equal(cryoZoneAt(room, target.pos), 'hot');
  function contact(box, generation = box.occupantGeneration) {
    box.pos.x = target.pos.x - 28;
    box.pos.z = target.pos.z;
    bus.emit('physics:impact', { aId: target.id, aGeneration: target.occupantGeneration,
      bId: box.id, bGeneration: generation, tick: state.tick, preSolveClosingSpeed: 140 });
  }
  contact(early);
  contact(late, late.occupantGeneration + 1);
  assert.equal(shocks.length, 0);
  contact(late);
  assert.equal(shocks.length, 1);
  assert.equal(shocks[0].entityId, target.id);
  assert.ok(consumePhysicsCommand(target).impulses[0].x > 0);
  target.pos.x = room.at.x + 200;
  arena.update(1 / 60, state); // leave the hot exposure and clear its reaction latch
  target.pos.x = room.at.x + 520;
  contact(late);
  state.tick += CRYO_LOCK_DURATION_TICKS;
  contact(expired);
  assert.equal(shocks.length, 1);
  assert.equal(room.props.coolant.length, 1, 'the existing tank is the only portable cold field');
});
