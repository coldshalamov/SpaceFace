import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { AUTHORED_SET_PIECE_ENCOUNTERS } from '../src/data/encounters/set-piece-authored.js';
import { RACK_BOWL_TUNING, rackBowlBonusCr } from '../src/missions/rackBowl.js';
import { missions } from '../src/systems/missions.js';

function start(sector = 'sector_ceres_belt') {
  const sim = createSimulation({ seed: 15210, systems: [missions], updateOrder: [] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.player.credits = 250000;
  state.world.currentSectorId = sector;
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 8 });
  state.playerId = player.id;
  const system = sim.registry.get('missions');
  const offer = system.ensureBoard('station_ceres').slots.find(row => row?.params?.authoredSetPieceId === 'rack_bowl');
  assert.ok(offer, 'Ceres board offers the rack');
  offer.collateral_cr = 0;
  const grants = [];
  bus.on('economy:grantCredits', p => grants.push(p));
  assert.equal(system.acceptMission(offer.id), true);
  const mission = state.missions.active.find(row => row.params?.authoredSetPieceId === 'rack_bowl');
  assert.ok(mission);
  const step = () => system.update(1 / 60, state);
  const bodies = role => mission.targetEntityIds.map(id => state.entities.get(id)).filter(e => e?.alive !== false && e?.data?.physicalRole === role);
  return { sim, state, bus, system, mission, step, bodies, grants };
}

test('Ceres rack stages once and settles a rock strike or guns for the right pay', () => {
  const encounter = AUTHORED_SET_PIECE_ENCOUNTERS.rack_bowl;
  assert.equal(encounter.lane, true);
  for (const actor of encounter.actors) assert.equal(actor.stagingByIndex.length, actor.count);
  for (const rock of [true, false]) {
    const h = start();
    try {
      h.step();
      const pins = h.bodies('rack_raider');
      const balls = h.bodies('bowl_iron');
      assert.equal(pins.length, 5);
      assert.equal(balls.length, 3);
      const lane = structuredClone(h.mission.params.laneStage.lane);
      const cast = [...h.mission.targetEntityIds];
      h.system._ensureMissionTargets(h.mission);
      assert.deepEqual(h.mission.targetEntityIds, cast, 'the cast is issued once');
      assert.deepEqual(h.mission.params.laneStage.lane, lane);
      if (rock) h.bus.emit('tether:whipImpact', {
        targetId: balls[0].id, victimId: pins[0].id, rating: 'solid', relSpeed: 80,
        massSpeed: 80, mass: balls[0].mass, momentum: balls[0].mass * 80, slung: true,
        severity: 1, tick: h.state.tick, time: h.state.simTime,
      });
      pins[0].alive = false;
      h.step();
      h.system._ensureMissionTargets(h.mission);
      assert.equal(h.bodies('rack_raider').length, 4, 'a fallen pin is not replaced');
      for (const pin of pins.slice(1)) { pin.alive = false; h.step(); }
      assert.equal(h.mission.status, 'completed');
      const grant = h.grants.find(p => p.reason === `mission:${h.mission.id}`);
      assert.ok(grant, 'completion pays the contract');
      assert.equal(rackBowlBonusCr(h.mission), rock ? RACK_BOWL_TUNING.strikeCr : 0);
      assert.equal(grant.amount, h.mission.reward_cr + (rock ? RACK_BOWL_TUNING.strikeCr : 0));
    } finally { h.sim.dispose(); }
  }
});


test('an older active mission without a lane stage stages on arrival', () => {
  const h = start('sector_helios');
  try {
    const saved = JSON.parse(JSON.stringify(h.mission));
    delete saved.params.laneStage;
    h.state.missions.active[0] = saved;
    h.state.world.currentSectorId = 'sector_ceres_belt';
    h.system._ensureMissionTargets(saved);
    assert.ok(saved.params.laneStage?.lane);
    assert.equal(saved.targetEntityIds.length, 15);
    h.step();
    assert.equal(saved.status, 'active');
  } finally { h.sim.dispose(); }
});
