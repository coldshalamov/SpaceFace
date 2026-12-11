import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { createPracticeYard } from '../src/systems/practiceYard.js';
import { HELIOS_PRACTICE_YARD as YARD } from '../src/data/heliosPracticeYard.js';
import { save, runMigrations } from '../src/save/saveSystem.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';

test('drone drill records survive the normal save and Continue path', () => {
  const yard = createPracticeYard();
  const sim = createSimulation({ seed: 127, systems: [yard, save], updateOrder: [yard] });
  try {
    const s = sim.state;
    const liveYard = sim.registry.get('practiceYard');
    s.mode = 'flight'; s.run = { kind: 'adventure' }; s.world.currentSectorId = YARD.sectorId;
    const player = sim.spawn({ type: 'ship', team: 0, pos: { ...YARD.center }, vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, radius: 8, flags: { persistent: true } });
    s.playerId = player.id;
    const popups = []; sim.bus.on('comms:popup', p => popups.push(p));
    const kernel = getCombatKernel({ state: s, bus: sim.bus, helpers: sim.helpers });
    for (let i = 0; i < 3; i++) {
      s.simTime = 10 + i * 3; liveYard.update(1 / 60, s);
      const drone = s.entityList.find(e => e.alive && e.data?.practiceYardTarget === 'slow');
      assert.ok(drone, 'live target appears again after each hit');
      const result = kernel.routeDamage({ attackerId: player.id, targetId: drone.id,
        packet: scalarHitToDamagePacket({ damage: 1000, damageType: 'kinetic', pos: { ...drone.pos } }) });
      assert.equal(result.ok, true);
    }
    assert.deepEqual(s.player.practiceYard.best.slow, { seconds: 6, count: 3 });
    assert.ok(popups.some(p => p.text.includes('Slow course: 3 targets')));
    for (let i = 0; i < 3; i++) {
      s.simTime = 20 + i * 4; liveYard.update(1 / 60, s);
      const drone = s.entityList.find(e => e.alive && e.data?.practiceYardTarget === 'slow');
      assert.equal(kernel.routeDamage({ attackerId: player.id, targetId: drone.id,
        packet: scalarHitToDamagePacket({ damage: 1000, damageType: 'kinetic', pos: { ...drone.pos } }) }).ok, true);
    }
    assert.deepEqual(s.player.practiceYard.best.slow, { seconds: 6, count: 3 }, 'a slower run cannot replace the best');
    player.pos.x = YARD.center.x + YARD.board.offset.x;
    player.pos.z = YARD.center.z + YARD.board.offset.z;
    liveYard.update(1 / 60, s);
    assert.ok(popups.some(p => p.sender === 'Practice Records Board' && p.text.includes('Slow course: 3 in 6.0s')));
    const saveSystem = sim.registry.get('save');
    const envelope = saveSystem.serialize('practice-yard');
    assert.deepEqual(envelope.data.player.practiceYard.best.slow, { seconds: 6, count: 3 });
    s.player.practiceYard.best = {};
    assert.equal(saveSystem.loadEnvelope(JSON.parse(JSON.stringify(envelope)), 'practice-yard'), true);
    assert.deepEqual(s.player.practiceYard.best.slow, { seconds: 6, count: 3 });
  } finally { sim.dispose(); }
});

test('a pre-board save migrates to an empty board', () => {
  const oldSave = { player: { credits: 123 } };
  assert.equal(runMigrations(oldSave, 30), true);
  assert.deepEqual(oldSave.player.practiceYard, { best: {} });
  assert.equal(oldSave.player.credits, 123);
});

 test('production physics moves harmless targets along their courses', async () => {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 129 });
  try {
    const state = runtime.state; state.mode = 'flight';
    const player = runtime.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { ...YARD.center }, vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, radius: 8 });
    state.playerId = player.id; state.world.currentSectorId = YARD.sectorId;
    const physics = runtime.getSystem('physics');
    assert.equal(await physics.prepareBackend(state, { reset: true }), true);
    for (let i = 0; i < 120; i++) runtime.step(1 / 60);
    const drones = state.entityList.filter(e => e.alive && e.data?.kind === 'practice_target');
    assert.equal(drones.length, 3);
    assert.ok(drones.every(e => Math.hypot(e.vel.x, e.vel.z) > 1), 'all three courses move through the native body owner');
    const drops = []; runtime.bus.on('loot:drop', p => drops.push(p));
    const combat = getCombatKernel({ state, bus: runtime.bus, helpers: runtime.helpers });
    assert.equal(combat.routeDamage({ attackerId: player.id, targetId: drones[0].id,
      packet: scalarHitToDamagePacket({ damage: 1000, damageType: 'kinetic', pos: { ...drones[0].pos } }) }).ok, true);
    assert.equal(drops.length, 0, 'practice targets do not pay loot');
  } finally { runtime.dispose(); }
});
