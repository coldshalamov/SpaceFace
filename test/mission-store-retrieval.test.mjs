import test from 'node:test';
import assert from 'node:assert/strict';
import { ECOLOGY_MISSIONS } from '../src/data/alienEcology.js';
import { slotFitFor } from '../src/systems/cargoHold.js';
import { missionPreflight } from '../src/ui/missionPreflight.js';
import { missionCommandBrief } from '../src/ui/screens/missionLog.js';

function fullHold() {
  return {
    player: { credits: 10000, cargo: {
      slotCount: 1, slots: [{ commodityId: 'cmdty_food', qty: 2 }], items: { cmdty_food: 2 },
    } },
    missions: { active: [] },
  };
}

function retrieval(id) {
  const row = ECOLOGY_MISSIONS.find(m => m.type === 'salvage_retrieval' && m.params.cmdtyId === id);
  assert.ok(row, id);
  return { ...row, source: 'ecology', destStationId: 'station_helios' };
}

test('field retrievals use ship stores while classified salvage still needs a freight slot', () => {
  const state = fullHold();
  for (const id of ['cmdty_filament_sample', 'cmdty_spore_chimney_core', 'cmdty_sterile_shell', 'cmdty_glass_back_scale']) {
    const offer = retrieval(id);
    assert.ok(slotFitFor(state, id) >= offer.params.qty);
    const preflight = missionPreflight(offer, state);
    assert.equal(preflight.blocker, null);
    assert.ok(preflight.chips.some(chip => chip.kind === 'ok' && /no hold space needed/.test(chip.text)), id);
  }
  const salvage = retrieval('cmdty_classified_salvage');
  assert.equal(slotFitFor(state, salvage.params.cmdtyId), 0);
  assert.match(missionPreflight(salvage, state).blocker, /hold space/);
});

test('the field log asks only for missing samples and sends a complete set to the desk', () => {
  const state = fullHold();
  const mission = { ...retrieval('cmdty_filament_sample'), status: 'active' };
  state.missions.active.push(mission);
  const items = state.player.cargo.items;
  items.cmdty_filament_sample = mission.params.qty - 1;
  assert.match(missionCommandBrief(mission, state).how, /recover Living Filament Sample ×1 .*No hold space needed/);
  items.cmdty_filament_sample++;
  assert.equal(missionCommandBrief(mission, state).how, 'deliver Living Filament Sample to Helios Station.');
});
