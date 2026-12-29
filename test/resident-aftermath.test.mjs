import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { world } from '../src/systems/world.js';

const ashfall = 'sector_ashfall_reach';
const veil = 'sector_veil_nebula';
function visit(t, sectorId, saved) {
  const sim = createSimulation({ seed: 741, systems: [world], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.simTime = 90;
  const owner = registry.get('world');
  if (saved) owner.deserialize(saved);
  owner.enterSector(sectorId);
  if (saved) bus.emit('save:loaded', { slot: 'test' });
  bus.flush();
  const w = state.world;
  const bag = w.activeSector;
  assert.equal(w.currentSectorId, sectorId);
  assert.ok(w.sectorContents[sectorId] === bag);
  const row = id => bag.pois.find(p => p.poiId === id);
  const marker = id => owner._poiCarrier(row(id).id);
  const burn = bag.hazards.find(h => h.id === 'hazard_ashfall_burn');
  return { state, bus, owner, w, bag, row, marker, burn };
}

test('Iron Maw defeat opens the active Vault and calms the radiation now and on return', t => {
  const { state, w, bus, owner, bag, row, marker, burn } = visit(t, ashfall);
  const boss = state.entities.get(bag.boss?.entityId);
  assert.equal(boss?.data?.bossPoiId, 'poi_boss');
  assert.equal(burn.intensity, 0.8);
  assert.equal(row('poi_vault').hidden, true);
  assert.equal(marker('poi_vault').data.hidden, true);
  const changes = [];
  bus.on('hazard:changed', e => changes.push(e));
  boss.alive = false;
  bus.emit('entity:killed', { id: boss.id, killerId: 1 });
  bus.flush();
  assert.ok(w.discovery[ashfall].pois.poi_boss.bossDefeated);
  assert.equal(bag.boss, undefined);
  assert.equal(burn.intensity, 0.35);
  assert.equal(row('poi_vault').hidden, false);
  assert.equal(marker('poi_vault').data.hidden, false);
  const revealed = w.discovery[ashfall].pois.poi_vault;
  assert.ok(revealed.revealedByBossDefeat && !revealed.identified);
  bus.emit('entity:killed', { id: boss.id, killerId: 1 });
  bus.flush();
  assert.deepEqual(changes.map(e => [e.hazardId, e.previousIntensity, e.intensity]), [[burn.id, 0.8, 0.35]]);
  const restored = visit(t, ashfall, JSON.parse(JSON.stringify(owner.serialize())));
  assert.equal(restored.bag.boss?.entityId, undefined);
  assert.equal(restored.burn.intensity, 0.35);
  assert.equal(restored.row('poi_vault').hidden, false);
  assert.equal(restored.marker('poi_vault').data.hidden, false);
  assert.ok(!restored.w.discovery[ashfall].pois.poi_vault.identified);
});

test('a late defeat cannot clear another sector’s boss, unhide its markers or change its burn', t => {
  const { w, state, bus, bag, burn, row } = visit(t, ashfall);
  const boss = state.entities.get(bag.boss.entityId);
  const neighbor = { boss: { entityId: 8100 }, hazards: [{ ...burn }], pois: [{ ...row('poi_vault') }] };
  w.currentSectorId = veil;
  w.activeSector = w.sectorContents[veil] = neighbor;
  boss.alive = false;
  bus.emit('entity:killed', { id: boss.id, killerId: 1 });
  bus.flush();
  assert.ok(w.discovery[ashfall].pois.poi_boss.bossDefeated);
  assert.equal(neighbor.boss?.entityId, 8100);
  assert.equal(neighbor.hazards[0].intensity, 0.8);
  assert.equal(neighbor.pois[0].hidden, true);
});

test('the Obelisk fix reaches only the live Veil marker without claiming an investigation', t => {
  const { w, bus, row, marker } = visit(t, veil);
  const poiId = 'poi_anomaly';
  const poi = row(poiId), target = marker(poiId);
  assert.equal(poi.requiresTriangulation, true);
  assert.ok(!poi.anomalyTriangulated && !target.data.anomalyTriangulated);
  bus.emit('anomaly:triangulated', { poiId, sectorId: veil, sampleCount: 3, completedAt: 90 });
  bus.flush();
  assert.ok(w.discovery[veil].pois[poiId].triangulated);
  assert.ok(poi.anomalyTriangulated && target.data.anomalyTriangulated);
  assert.ok(!w.discovery[veil].pois[poiId].investigated);
});
