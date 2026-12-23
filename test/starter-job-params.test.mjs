import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { SECTORS } from '../src/data/sectors.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { missions } from '../src/systems/missions.js';
import { buildKillPresentationReceipt } from '../src/systems/combat.js';
import { buildCollisionPresentationProvenance, playerRamPlateImpact } from '../src/systems/collisionConsequences.js';
import { getDerivedStats } from '../src/systems/ships.js';

function board(shipId, moduleId, step) {
  const sim = createSimulation({ seed: 4242, systems: [missions], updateOrder: [] });
  const { state } = sim;
  state.mode = 'flight'; state.player.credits = 5000;
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 8 });
  state.playerId = player.id;
  state.player.ownedShips = [{ defId: shipId, fittings: [moduleId] }];
  const sector = SECTORS.find(s => s.id === 'sector_helios_prime');
  state.world.currentSectorId = sector.id;
  const job = shipId === 'ship_mule' ? 'starter_mule' : 'starter_pelican';
  state.missions.starterJobStep = { [job]: step - 1 };
  const system = sim.registry.get('missions');
  const offer = system.ensureBoard('station_helios').slots.find(o => o.params?.starterJobId === job && o.params.starterStep === step);
  assert.ok(offer); assert.equal(system.acceptMission(offer.id), true);
  const mission = state.missions.active.find(m => m.params?.starterJobId === job);
  return { sim, state, sector, mission };
}

test('Mule board writ settles only after three runner ram kills', () => {
  const h = board('ship_mule', 'mod_ram_plate', 1);
  try {
    const { mission, state, sim } = h;
    assert.equal(mission.objectiveTarget, 3);
    assert.equal(mission.targetEntityIds.length, 3);
    const ids = [...mission.targetEntityIds];
    // One Snarl web reaches 120 WU: the three come in close enough to be tied together.
    const at = ids.map((id) => state.entities.get(id).pos);
    for (const p of at) {
      assert.ok(Math.hypot(p.x - at[0].x, p.z - at[0].z) < 120, `the runners fly as a pack ${JSON.stringify(at)}`);
    }
    const player = state.entities.get(state.playerId);
    player.data = player.data || {};
    player.data.derived = getDerivedStats('ship_mule', ['mod_ram_plate']);
    player.vel.x = 40;
    for (const [index, id] of ids.entries()) {
      const target = state.entities.get(id);
      const impact = playerRamPlateImpact(player, state.playerId, 12,
        { actorId: state.playerId, tag: 'direct_contact', appliedTick: 12 }, state);
      const collisionPresentation = buildCollisionPresentationProvenance(target, player, {
        pos: { ...target.pos }, normal: { x: 1, z: 0 }, surface: 'craft', deltaV: 40,
        exchangedMomentum: 800, impactDamage: 50, provenance: impact.provenance,
      });
      const presentation = buildKillPresentationReceipt(state, target, state.playerId, {
        origin: { kind: 'collision', id: 'craft', weaponId: 'mod_ram_plate' },
        packet: { source: { kind: 'collision_craft', weaponId: 'mod_ram_plate',
          impulseProvenance: impact.provenance, collisionPresentation } },
      });
      // The second flies into your plate by itself: still a ram, and never a lost mark.
      if (index === 1) {
        sim.bus.emit('entity:killed', { id, killerId: id, impactorId: state.playerId, type: target.type,
          pos: { ...target.pos } });
        assert.equal(mission.objectiveProgress, 2);
        continue;
      }
      // The last one is broken by the ship you rammed, not by your own bow.
      if (index === 2) {
        const thrown = { ...presentation, impactLink: { ...presentation.impactLink, tag: 'chain_impact' } };
        sim.bus.emit('entity:killed', { id, killerId: state.playerId, type: target.type,
          pos: { ...target.pos }, presentation: thrown });
        assert.equal(state.missions.active.includes(mission), false);
        continue;
      }
      sim.bus.emit('entity:killed', { id, killerId: state.playerId, type: target.type,
        pos: { ...target.pos }, presentation });
      assert.equal(state.missions.active.includes(mission), index < 2);
    }
  } finally { h.sim.dispose(); }
});

test('Pelican board spawns its drifting second buoy in the existing claim field', () => {
  const h = board('ship_pelican', 'mod_winch_hd', 2);
  try {
    assert.equal(h.mission.params.hazardLane, true);
    const buoy = h.state.entities.get(h.mission.targetEntityIds[0]);
    assert.ok(buoy);
    const field = h.sector.fields.find(f => f.id === 'f_helios_starter');
    const center = sectorLocalToGlobalForSector(field.center, h.sector.id);
    assert.ok(Math.hypot(buoy.pos.x - center.x, buoy.pos.z - center.z) < field.clusterRadius);
    assert.ok(Math.hypot(buoy.vel.x, buoy.vel.z) > 0);
  } finally { h.sim.dispose(); }
});

