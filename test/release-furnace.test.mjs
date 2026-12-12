import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { pendingYawImpulse } from '../src/core/physicsAuthority.js';
import { missions } from '../src/systems/missions.js';
import { scanner } from '../src/systems/scanner.js';
import { world } from '../src/systems/world.js';
import { createFurnaceIntake } from '../src/systems/furnaceIntake.js';
import { buildMissionBoardContract } from '../src/story/campaign47a/embodiedMissions.js';
import { createCampaign47aState } from '../src/story/campaign47a/campaignSchema.js';
import { furnaceMouthGlobal, FURNACE_MITE_KEYS } from '../src/missions/furnaceWorksite.js';

function shift(t, saved = null) {
  const sim = createSimulation({ seed: 23, systems: [Object.create(world), Object.create(missions), createFurnaceIntake(), Object.create(scanner)], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  const owner = sim.registry.get('missions');
  const intake = sim.registry.get('furnaceIntake');
  const mouth = furnaceMouthGlobal();
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_ceres_belt';
  state.run.kind = 'adventure';
  state.story = { beatIndex: 1, flags: {}, campaign47a: createCampaign47aState() };
  state.story.campaign47a.stepProgress['1'] = { completed: ['alloy_run', 'scale_4'] };
  const player = sim.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { x: mouth.x + 360, z: mouth.z },
    radius: 12, mass: 18, hull: 100 });
  state.playerId = player.id;
  if (saved) owner.deserialize(saved);
  else {
    const offer = buildMissionBoardContract(1, { seed: 23, epoch: 0, state });
    state.missions.active = [owner._instanceFromOffer(offer)];
  }
  const mission = state.missions.active[0];
  const lines = [];
  bus.on('comms:popup', p => lines.push(p));
  owner.spawnTargetsForSector(state.world.currentSectorId);
  intake._sync();
  const pod = i => state.entities.get(mission.params.furnaceLots[i].entityId);
  const move = (i, x) => {
    pod(i).pos = { x: mouth.x + x, z: mouth.z };
    intake.update(1 / 60);
  };
  function scan() {
    state.tick += 600;
    state.simTime += 10;
    state.input.actions = { scanPulse: true };
    sim.registry.get('scanner').update(1 / 60, state);
  }
  function clearMites() {
    for (const faunaKey of FURNACE_MITE_KEYS) {
      const mite = sim.spawn({ type: 'fauna', pos: { ...player.pos }, data: { ecology: {
        siteId: 'closed_refinery', speciesId: 'suture_mite', faunaKey } } });
      mite.alive = false;
      bus.emit('entity:killed', { id: mite.id });
    }
    state.tick += 15;
    owner.update(1 / 60, state);
  }
  return { state, player, pod, mission, owner, lines, move, scan, clearMites,
    notes: () => lines.filter(p => p.id === 'furnace_cable_scanned'),
    cables: () => state.world.dressing?.rows?.filter(row => row.data?.moduleId === 'false_cable') || [] };
}

test('the first disposal lot flinches once in furnace heat, then a real scan can identify living tissue', t => {
  const h = shift(t);
  h.move(0, 280);
  h.scan();
  assert.equal(h.notes().length, 0);
  const pod = h.pod(0);
  assert.equal(pendingYawImpulse(pod), 0);
  h.move(0, 195);
  const impulse = pendingYawImpulse(pod);
  assert.ok(impulse > 0);
  assert.equal(h.cables().length, 1);
  h.move(0, 155);
  assert.equal(pendingYawImpulse(pod), impulse);
  const saved = JSON.parse(JSON.stringify(h.owner.serialize()));
  const loaded = shift(t, saved);
  loaded.move(0, 150);
  assert.equal(pendingYawImpulse(loaded.pod(0)), 0, 'restoring the warm pod never delivers a second kick');
  loaded.player.pos.z += 8000;
  loaded.scan();
  assert.equal(loaded.notes().length, 0);
  loaded.player.pos.z -= 8000;
  loaded.scan();
  loaded.scan();
  assert.equal(loaded.notes().length, 1);
  assert.equal(loaded.notes()[0].persist, true);
  assert.match(loaded.pod(0).data.scanLabel, /living filament/);
  assert.ok(loaded.state.world.alienEcology.mapKnowledge.sector_ceres_belt.notes.includes(loaded.notes()[0].text));
  loaded.clearMites();
  for (let slot = 0; slot < 3; slot++) loaded.move(slot, 0);
  assert.equal(loaded.cables().length, 0);
  assert.equal(loaded.mission.status, 'completed');
  assert.equal(loaded.mission.params.completionMethod, 'mites_then_furnace');
  assert.equal(loaded.mission.reward_cr, 480);
});

test('burn first, clear later still pays the shift without filing an unobserved biological fact', t => {
  const h = shift(t);
  h.move(0, 170);
  for (let slot = 0; slot < 3; slot++) h.move(slot, 0);
  h.scan();
  assert.equal(h.notes().length, 0);
  assert.equal(h.cables().length, 0);
  assert.equal(h.mission.status, 'active');
  h.clearMites();
  assert.equal(h.mission.status, 'completed');
  assert.equal(h.mission.params.completionMethod, 'furnace_then_mites');
  assert.equal(h.mission.reward_cr, 480);
  assert.equal(h.state.story.beatIndex, 2);
});
