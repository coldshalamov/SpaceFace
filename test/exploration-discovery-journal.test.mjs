import test from 'node:test';
import assert from 'node:assert/strict';

import { world } from '../src/systems/world.js';
import {
  explorationDiscoveryPlates,
  isAuthoredExplorationSite,
  sectorExplorationProgress,
} from '../src/world/explorationJournal.js';
import { SECTORS } from '../src/data/sectors.js';
import { buildSystemModel } from '../src/ui/chart/chartScreen.js';

// The census grows with authored content (beacons, derelicts, claim sites with discovery plates),
// so each sector's total is read from the authored rows the census rule admits — never a frozen count.
function authoredSites(sectorId, floor) {
  const sector = SECTORS.find((row) => row.id === sectorId);
  const total = (sector.pois || []).filter(isAuthoredExplorationSite).length;
  assert.ok(total >= floor, `${sectorId} keeps at least its ${floor} original authored sites`);
  return total;
}
const pct = (found, total) => Math.round((found / total) * 100);

function harness() {
  const events = [];
  const state = {
    simTime: 20,
    entities: new Map(),
    world: {
      currentSectorId: 'sector_veil_nebula',
      sectors: {},
      discovery: {},
      activeSector: { id: 'sector_veil_nebula', pois: [] },
    },
  };
  world.state = state;
  world.bus = { emit: (name, payload) => events.push({ name, payload }) };
  return { state, events };
}

test('a triangulated fix does not count as a physical discovery', () => {
  const t = harness();
  world._onAnomalyTriangulated({
    sectorId: 'sector_veil_nebula',
    poiId: 'poi_anomaly',
    sampleCount: 3,
    completedAt: 20,
  });

  const veilTotal = authoredSites('sector_veil_nebula', 3);
  assert.deepEqual(sectorExplorationProgress(t.state, 'sector_veil_nebula'), {
    sectorId: 'sector_veil_nebula',
    found: 0,
    total: veilTotal,
    remaining: veilTotal,
    value: 0,
    percent: 0,
  });
  assert.deepEqual(explorationDiscoveryPlates(t.state), []);
});

test('flying down an anomaly source unlocks one durable find-story and sector progress', () => {
  const t = harness();
  world._onAnomalyTriangulated({
    sectorId: 'sector_veil_nebula',
    poiId: 'poi_anomaly',
    sampleCount: 3,
    completedAt: 20,
  });
  t.state.simTime = 26;
  assert.equal(world._onSignalInvestigated({
    sectorId: 'sector_veil_nebula',
    sourceKind: 'anomaly',
    sourceId: 'poi_anomaly',
    completedAt: 26,
  }), true);

  const progress = sectorExplorationProgress(t.state, 'sector_veil_nebula');
  const veilTotal = authoredSites('sector_veil_nebula', 3);
  assert.equal(progress.found, 1);
  assert.equal(progress.total, veilTotal);
  assert.equal(progress.percent, pct(1, veilTotal));

  const plates = explorationDiscoveryPlates(t.state);
  assert.equal(plates.length, 1);
  assert.equal(plates[0].title, 'The Resonance Obelisk');
  // The authored discovery plate wins over the generated triangulation narrative (61181719d);
  // the find context still rides on the plate's meta line.
  assert.match(plates[0].body, /nothing recognized as matter/);
  assert.match(plates[0].body, /dark companion/);
  assert.match(plates[0].meta, /Veil Nebula · SOURCE INVESTIGATED/);
  assert.ok(plates[0].note.includes(`1/${veilTotal} authored sites found · ${pct(1, veilTotal)}% sector exploration`));
  assert.equal(t.events.filter((event) => event.name === 'discovery:plateUnlocked').length, 1);

  const restored = {
    ...t.state,
    world: {
      ...t.state.world,
      discovery: JSON.parse(JSON.stringify(t.state.world.discovery)),
    },
  };
  assert.deepEqual(explorationDiscoveryPlates(restored), plates);

  world._onSignalInvestigated({
    sectorId: 'sector_veil_nebula',
    sourceKind: 'anomaly',
    sourceId: 'poi_anomaly',
    completedAt: 30,
  });
  assert.equal(t.events.filter((event) => event.name === 'discovery:plateUnlocked').length, 1,
    'duplicate receipts do not unlock duplicate plates');
});

test('physically approaching the Quiessence unlocks its durable census story', () => {
  const t = harness();
  t.state.world.currentSectorId = 'sector_pallas_drift';
  t.state.world.activeSector = {
    id: 'sector_pallas_drift',
    pois: [{ id: 201, poiId: 'poi_quiessence', type: 'anomaly' }],
  };
  t.state.playerId = 1;
  t.state.entities.set(1, {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 },
    data: { derived: { scannerTier: 0 } },
  });
  t.state.entities.set(201, {
    id: 201, type: 'fx', alive: true, pos: { x: 20, z: 0 },
    data: { poi: true, poiId: 'poi_quiessence', name: 'The Quiessence', scanRange: 900 },
  });

  world._tickPOIScan(t.state);

  const record = t.state.world.discovery.sector_pallas_drift.pois.poi_quiessence;
  assert.equal(record.discovered, true);
  assert.equal(record.identified, true);
  const plate = explorationDiscoveryPlates(t.state)
    .find((entry) => entry.poiId === 'poi_quiessence');
  assert.ok(plate);
  assert.equal(plate.title, 'The Quiessence Census');
  assert.match(plate.body, /Seventeen intact freighters/);
  assert.match(plate.body, /every bunk is warm/i);
  assert.ok(plate.note.includes(`1/${authoredSites('sector_pallas_drift', 4)} authored sites found`));
  assert.equal(
    t.events.filter((event) => event.name === 'discovery:plateUnlocked'
      && event.payload.poiId === 'poi_quiessence').length,
    1,
  );

  world._tickPOIScan(t.state);
  assert.equal(
    t.events.filter((event) => event.name === 'discovery:plateUnlocked'
      && event.payload.poiId === 'poi_quiessence').length,
    1,
    'the same physical landmark cannot create duplicate journal plates',
  );
});

test('defeating Iron Maw records a durable exploration trophy', () => {
  const t = harness();
  t.state.simTime = 90;
  t.state.world.currentSectorId = 'sector_ashfall_reach';
  t.state.world.activeSector = {
    id: 'sector_ashfall_reach',
    pois: [{ id: 100, poiId: 'poi_vault', type: 'cache', hidden: true }],
    hazards: [{
      id: 'hazard_ashfall_burn', type: 'radiation', center: { x: 0, z: 0 },
      radius: 2000, intensity: 0.8, moving: true,
    }],
    boss: { entityId: 99, poiId: 'poi_boss' },
  };
  t.state.entities.set(99, {
    id: 99,
    type: 'ship',
    alive: false,
    pos: { x: 240, z: 1180 },
    data: {
      boss: { kind: 'sector' },
      bossSectorId: 'sector_ashfall_reach',
      bossPoiId: 'poi_boss',
    },
  });
  t.state.entities.set(100, {
    id: 100,
    type: 'fx',
    alive: true,
    pos: { x: -1480, z: 320 },
    data: { poi: true, poiId: 'poi_vault', hidden: true, name: 'Ancient Vault' },
  });

  assert.equal(
    buildSystemModel(t.state, 'sector_ashfall_reach').points.some((point) => point.id === 'poi_vault'),
    false,
    'the hidden vault is not a navigable map point before the boss falls',
  );

  world._onBossKilled({ id: 99, killerId: 1 });

  const record = t.state.world.discovery.sector_ashfall_reach.pois.poi_boss;
  assert.equal(record.bossDefeated, true);
  assert.equal(record.defeated, true);
  assert.equal(record.defeatedAt, 90);
  assert.equal(t.state.world.activeSector.boss, undefined);
  assert.equal(t.state.world.activeSector.hazards[0].intensity, 0.35,
    'killing the Deep-Mother calms the live Ashfall radiation burn without removing it');
  const hazardChange = t.events.find((event) => event.name === 'hazard:changed');
  assert.deepEqual(hazardChange && hazardChange.payload, {
    sectorId: 'sector_ashfall_reach',
    poiId: 'poi_boss',
    reason: 'boss_defeated',
    hazardId: 'hazard_ashfall_burn',
    type: 'radiation',
    previousIntensity: 0.8,
    intensity: 0.35,
  });
  const vault = t.state.world.discovery.sector_ashfall_reach.pois.poi_vault;
  assert.equal(vault.discovered, true);
  assert.equal(vault.identified, false, 'coordinates reveal the destination without claiming the visit');
  assert.equal(vault.revealedByBossDefeat, true);
  assert.equal(vault.revealedAt, 90);
  assert.equal(t.state.world.activeSector.pois[0].hidden, false);
  assert.equal(t.state.entities.get(100).data.hidden, false);
  const vaultPoint = buildSystemModel(t.state, 'sector_ashfall_reach').points
    .find((point) => point.id === 'poi_vault');
  assert.ok(vaultPoint, 'the recovered coordinates become a navigable system-map point');
  assert.deepEqual(vaultPoint.drawPos, { x: -1480, z: 320 });
  assert.equal(
    t.events.filter((event) => event.name === 'poi:discovered' && event.payload.poiId === 'poi_vault').length,
    1,
  );
  assert.equal(
    t.events.filter((event) => event.name === 'toast' && /Ancient Vault coordinates recovered/.test(event.payload.text)).length,
    1,
  );

  const progress = sectorExplorationProgress(t.state, 'sector_ashfall_reach');
  const ashTotal = authoredSites('sector_ashfall_reach', 3);
  assert.equal(progress.found, 1);
  assert.equal(progress.total, ashTotal);
  assert.equal(progress.percent, pct(1, ashTotal));

  const plate = explorationDiscoveryPlates(t.state)
    .find((entry) => entry.poiId === 'poi_boss');
  assert.ok(plate);
  assert.equal(plate.title, 'Iron Maw Defeated');
  assert.match(plate.meta, /SITE RESOLVED/);
  assert.match(plate.body, /Vael-grown Deep-Mother/);
  const headline = t.events.find((event) => event.name === 'news:publish');
  assert.ok(headline);
  assert.equal(headline.payload.id, 'boss-defeated:sector_ashfall_reach:poi_boss');
  assert.equal(headline.payload.kind, 'combat-aftermath');
  assert.match(headline.payload.text, /Iron Maw is dead/);
  assert.match(headline.payload.text, /vault coordinates/);
  assert.ok(plate.note.includes(`1/${ashTotal} authored sites found · ${pct(1, ashTotal)}% sector exploration`));
  assert.equal(t.events.filter((event) => event.name === 'discovery:plateUnlocked').length, 1);

  const restored = {
    ...t.state,
    world: {
      ...t.state.world,
      discovery: JSON.parse(JSON.stringify(t.state.world.discovery)),
    },
  };
  assert.deepEqual(
    explorationDiscoveryPlates(restored).find((entry) => entry.poiId === 'poi_boss'),
    plate,
  );

  t.state.simTime = 120;
  world._onBossKilled({ id: 99, killerId: 1 });
  assert.equal(record.defeatedAt, 90, 'the first defeat remains the durable completion time');
  assert.equal(t.events.filter((event) => event.name === 'discovery:plateUnlocked').length, 1,
    'duplicate kill receipts do not unlock duplicate plates');
  assert.equal(
    t.events.filter((event) => event.name === 'poi:discovered' && event.payload.poiId === 'poi_vault').length,
    1,
    'duplicate kill receipts do not repeat the coordinate reveal',
  );
  assert.equal(t.events.filter((event) => event.name === 'news:publish').length, 1,
    'duplicate kill receipts do not repeat the breaking-news item');
  assert.equal(t.events.filter((event) => event.name === 'hazard:changed').length, 1,
    'duplicate kill receipts do not repeat the radiation aftermath');
});

test('a recovered hidden POI rematerializes as a visible destination', () => {
  const t = harness();
  t.state.world.currentSectorId = 'sector_ashfall_reach';
  const active = { id: 'sector_ashfall_reach', pois: [], hazards: [] };
  t.state.world.activeSector = active;
  const discovery = {
    pois: {
      poi_boss: { discovered: true, identified: true, bossDefeated: true },
      poi_vault: { discovered: true, identified: false, revealedByBossDefeat: true },
    },
  };
  t.state.world.discovery.sector_ashfall_reach = discovery;
  let nextId = 200;
  world.helpers = {
    spawnEntity(definition) {
      const entity = { id: nextId++, alive: true, ...definition };
      t.state.entities.set(entity.id, entity);
      return entity;
    },
  };

  world._spawnPOIs({
    id: 'sector_ashfall_reach',
    worldRadius: 5500,
    pois: [{ id: 'poi_vault', type: 'cache', name: 'Ancient Vault', hidden: true, pos: { x: -1480, z: 320 } }],
  }, active, discovery, () => 0.5);
  world._spawnHazards({
    id: 'sector_ashfall_reach',
    hazards: [{
      id: 'hazard_ashfall_burn', type: 'radiation', center: { x: 0, z: 0 },
      radius: 2000, intensity: 0.8, moving: true,
      afterBossDefeat: { poiId: 'poi_boss', intensity: 0.35 },
    }],
  }, active);

  assert.equal(active.pois.length, 1);
  assert.equal(active.pois[0].hidden, false);
  assert.equal(t.state.entities.get(active.pois[0].id).data.hidden, false);
  assert.equal(active.hazards[0].intensity, 0.35,
    'the calmer radiation intensity rematerializes from the durable boss record');
});

test('investigating the Ancient Vault unlocks its authored aftermath story', () => {
  const t = harness();
  t.state.simTime = 140;
  t.state.world.currentSectorId = 'sector_ashfall_reach';
  t.state.world.activeSector = { id: 'sector_ashfall_reach', pois: [] };
  t.state.world.discovery.sector_ashfall_reach = {
    discovered: true,
    pois: {
      poi_boss: { discovered: true, identified: true, defeated: true, defeatedAt: 90 },
      poi_vault: { discovered: true, identified: false, revealedByBossDefeat: true, revealedAt: 90 },
    },
  };

  assert.equal(world._onSignalInvestigated({
    sectorId: 'sector_ashfall_reach',
    sourceKind: 'salvage',
    sourceId: 'poi_vault',
    completedAt: 140,
  }), true);

  const vault = t.state.world.discovery.sector_ashfall_reach.pois.poi_vault;
  assert.equal(vault.investigated, true);
  assert.equal(vault.investigatedAt, 140);
  const plate = explorationDiscoveryPlates(t.state)
    .find((entry) => entry.poiId === 'poi_vault');
  assert.ok(plate);
  assert.equal(plate.title, 'The Deep-Mother Vault');
  assert.match(plate.body, /growth archive/);
  assert.match(plate.body, /empty cradle/);
  assert.ok(plate.note.includes(`2/${authoredSites('sector_ashfall_reach', 3)} authored sites found`));
  assert.equal(
    t.events.filter((event) => event.name === 'discovery:plateUnlocked' && event.payload.poiId === 'poi_vault').length,
    1,
  );
});
