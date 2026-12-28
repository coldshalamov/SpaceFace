import test from 'node:test';
import assert from 'node:assert/strict';
import { ECOLOGY_MISSIONS } from '../src/data/alienEcology.js';
import { slotFitFor } from '../src/systems/cargoHold.js';
import { missionCargoFootprint, missionPreflight } from '../src/ui/missionPreflight.js';
import { missionCommandBrief } from '../src/ui/screens/missionLog.js';
import { trackedCargoGuidance } from '../src/ui/station/screens/market.js';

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

test('preflight gives a single freight unit and a mining quota the right count and gate', () => {
  const state = fullHold();
  const params = { cmdtyId: 'cmdty_ore_iron', qty: 1 };
  const freight = missionPreflight({ type: 'cargo_delivery', params }, state);
  assert.equal(freight.blocker, 'Need 1 unit of hold space for this contract');
  assert.ok(freight.chips.some(c => c.kind === 'bad' && c.text === 'Hold required · 1 unit'));
  for (const [qty, text] of [[1, 'Quota · 1 unit'], [2000, 'Quota · 2,000 units']]) {
    const quota = missionPreflight({ type: 'mining_quota', params: { ...params, qty } }, state);
    assert.equal(quota.blocker, null);
    assert.ok(quota.chips.some(c => c.kind === 'info' && c.text === text));
  }
});

test('field retrievals use ship stores while classified salvage still needs a freight slot', () => {
  const state = fullHold();
  for (const id of ['cmdty_filament_sample', 'cmdty_spore_chimney_core', 'cmdty_sterile_shell', 'cmdty_glass_back_scale']) {
    const offer = retrieval(id);
    assert.ok(slotFitFor(state, id) >= offer.params.qty);
    assert.equal(missionCargoFootprint(offer).volume, 0);
    const preflight = missionPreflight(offer, state);
    assert.equal(preflight.blocker, null);
    assert.ok(preflight.chips.some(chip => chip.kind === 'ok' && /no hold space needed/.test(chip.text)), id);
  }
  const salvage = retrieval('cmdty_classified_salvage');
  assert.ok(missionCargoFootprint(salvage).volume > 0);
  assert.equal(slotFitFor(state, salvage.params.cmdtyId), 0);
  assert.match(missionPreflight(salvage, state).blocker, /hold space/);
});

test('a custody return accepts partial freight without promising a payout or requiring an empty hold', () => {
  const state = fullHold();
  const offer = {
    id: 'return', type: 'cargo_delivery', source: 'custodyRecovery', preloadedCargo: false,
    stationId: 'station_helios', destStationId: 'station_helios', reward_cr: 0,
    params: { cmdtyId: 'cmdty_food', qty: 21 },
  };
  const preflight = missionPreflight(offer, state);
  assert.equal(preflight.blocker, null);
  assert.ok(preflight.chips.some(chip => /Provisions.*partial returns accepted/.test(chip.text)));
  assert.match(missionPreflight({ ...offer, source: 'economyContract', preloadedCargo: true }, state).blocker,
    /hold space/, 'a sealed one-load delivery still needs room');
  const mission = { ...offer, status: 'active' };
  state.missions.active.push(mission);
  state.ui = { trackedMissionId: offer.id };
  assert.equal(missionCommandBrief(mission, state).how, 'return Provisions ×2 at Helios Station. 19 still owed.');
  assert.deepEqual(trackedCargoGuidance(state, 'cmdty_food', 'Provisions'),
    { state: 'partial', text: 'Return Provisions ×2 at Helios Station. 19 still owed.' });
  mission.params = { cmdtyId: 'cmdty_ore_iron', qty: 4 };
  assert.equal(slotFitFor(state, 'cmdty_ore_iron'), 0);
  assert.equal(missionPreflight(mission, state).blocker, null);
  assert.equal(missionCommandBrief(mission, state).how, 'recover or buy Iron Ore for Helios Station. Partial returns accepted.');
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
