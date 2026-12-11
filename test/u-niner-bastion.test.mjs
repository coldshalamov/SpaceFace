// fh2-u-niner-bastion — a finite standing army at a known place.
// Drives the real seams: factions' own spawn path (makeEnemySpawnSpec patrol specs handed to
// the core spawnEntity helper), the ordinary 'entity:killed' payload damage.js emits, the
// reinforcement timer on state.simTime, and the same readout the chart Threat tab renders.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { NINER_BASTION } from '../src/data/sectorVisualProfiles.js';
import { factions, ninerBastionReadout } from '../src/systems/factions.js';
import { SECTORS } from '../src/data/sectors.js';
import { galaxyMapScreen } from '../src/ui/galaxyMap.js';

function boot() {
  const state = createGameState(11);
  if (!state.entities || typeof state.entities.set !== 'function') state.entities = new Map();
  const bus = createBus();
  const spawned = [];
  let nextId = 9000;
  const helpers = {
    spawnEntity(spec) {
      const entity = {
        id: ++nextId, type: spec.type, alive: true,
        factionId: spec.factionId, pos: { ...spec.pos }, data: spec.data,
      };
      state.entities.set(entity.id, entity);
      spawned.push({ spec, entity });
      return entity;
    },
    spawnBudget: {
      request: (n) => n,
      bindEntity: () => true,
      release: () => 0,
      releaseEntity: () => 0,
    },
  };
  factions.init({ state, bus, helpers });
  bus.emit('game:started', {});
  return { state, bus, helpers, spawned };
}

function poolOf(state) {
  return state.factions[NINER_BASTION.factionId].bastion;
}

function killThroughTheRealPath(h, entity) {
  // damage.js flips alive before it emits; the factions pool reads the tagged body back
  // out of the entity index on the same dispatch, exactly as in the live game.
  entity.alive = false;
  h.bus.emit('entity:killed', {
    id: entity.id,
    killerId: h.state.playerId,
    type: 'ship',
    factionId: NINER_BASTION.factionId,
    victimClass: 'gunship',
    pos: { ...entity.pos },
  });
}

test('the bastion musters a finite picket at Lane Customs, and nowhere else', () => {
  const h = boot();
  assert.equal(poolOf(h.state).strength, NINER_BASTION.maxStrength, 'a new game starts at full strength');

  // Outside Dione Lane the corps stays a roster, not bodies.
  h.state.world.currentSectorId = 'sector_helios_prime';
  factions.update(1 / 60, h.state);
  assert.equal(h.spawned.length, 0);

  h.state.world.currentSectorId = NINER_BASTION.sectorId;
  factions.update(1 / 60, h.state);
  assert.equal(h.spawned.length, NINER_BASTION.maxStrength);
  const slots = new Set();
  for (const { spec, entity } of h.spawned) {
    assert.equal(spec.type, 'ship');
    assert.equal(spec.factionId, NINER_BASTION.factionId);
    assert.equal(spec.data.lootTableId, 'patrol_lawman', 'garrison ships ride the ordinary patrol factory');
    assert.equal(entity.data.bastion.bastionId, NINER_BASTION.id);
    slots.add(entity.data.bastion.slotId);
  }
  assert.equal(slots.size, NINER_BASTION.maxStrength, 'one tagged body per slot');

  // Standing in the sector does not re-mint what already stands.
  factions.update(1 / 60, h.state);
  assert.equal(h.spawned.length, NINER_BASTION.maxStrength);

  const readout = ninerBastionReadout(h.state, NINER_BASTION.sectorId);
  assert.equal(readout.strength, NINER_BASTION.maxStrength);
  assert.equal(readout.maxStrength, NINER_BASTION.maxStrength);
  assert.equal(ninerBastionReadout(h.state, 'sector_helios_prime'), null, 'other sectors carry no bastion row');
});

test('a killed picket stays dead until one relief arrives through the gate an hour later', () => {
  const h = boot();
  h.state.world.currentSectorId = NINER_BASTION.sectorId;
  h.state.simTime = 1000;
  factions.update(1 / 60, h.state);
  assert.equal(h.spawned.length, NINER_BASTION.maxStrength);

  killThroughTheRealPath(h, h.spawned[0].entity);
  killThroughTheRealPath(h, h.spawned[0].entity); // a duplicate receipt for one body
  assert.equal(poolOf(h.state).strength, NINER_BASTION.maxStrength - 1, 'one body, one subtraction');
  assert.equal(ninerBastionReadout(h.state, NINER_BASTION.sectorId).strength, NINER_BASTION.maxStrength - 1);
  assert.equal(h.spawned.length, NINER_BASTION.maxStrength, 'no instant refill');

  // Just short of the hourly relief: still down a ship.
  h.state.simTime = 1000 + NINER_BASTION.reinforcementIntervalS - 1;
  factions.update(1 / 60, h.state);
  assert.equal(poolOf(h.state).strength, NINER_BASTION.maxStrength - 1);

  // The hour lapses: strength returns and the body arrives at the Tethys gate, tagged and
  // flying the lane in — a player camped on the gate can meet it on the way in.
  h.state.simTime = 1000 + NINER_BASTION.reinforcementIntervalS + 1;
  factions.update(1 / 60, h.state);
  assert.equal(poolOf(h.state).strength, NINER_BASTION.maxStrength);
  assert.equal(h.spawned.length, NINER_BASTION.maxStrength + 1);
  const relief = h.spawned[h.spawned.length - 1];
  assert.equal(relief.entity.data.bastion.mode, 'gate');
  assert.equal(relief.entity.data.bastion.slotId, h.spawned[0].entity.data.bastion.slotId, 'the dead slot is the one revived');
  const gate = sectorLocalToGlobalForSector(NINER_BASTION.gateLocal, NINER_BASTION.sectorId);
  const flown = Math.hypot(relief.entity.pos.x - gate.x, relief.entity.pos.z - gate.z);
  assert.ok(flown < 400, `relief materializes at the gate, not on the bastion (flown=${Math.round(flown)} wu)`);
});

test('reinforcement is rationed: two losses take two gate arrivals', () => {
  const h = boot();
  h.state.world.currentSectorId = NINER_BASTION.sectorId;
  h.state.simTime = 5000;
  factions.update(1 / 60, h.state);

  killThroughTheRealPath(h, h.spawned[1].entity);
  killThroughTheRealPath(h, h.spawned[2].entity);
  assert.equal(poolOf(h.state).strength, NINER_BASTION.maxStrength - 2);

  h.state.simTime = 5000 + NINER_BASTION.reinforcementIntervalS + 1;
  factions.update(1 / 60, h.state);
  assert.equal(poolOf(h.state).strength, NINER_BASTION.maxStrength - 1, 'one relief per game hour, not per loss');
  assert.ok(poolOf(h.state).nextReinforcementAt > h.state.simTime, 'the next relief is already counting down');

  h.state.simTime += NINER_BASTION.reinforcementIntervalS + 1;
  factions.update(1 / 60, h.state);
  assert.equal(poolOf(h.state).strength, NINER_BASTION.maxStrength);
  assert.equal(poolOf(h.state).nextReinforcementAt, null);
});

test('the chart Threat tab renders the count a player can plan around', () => {
  const h = boot();
  h.state.world.currentSectorId = NINER_BASTION.sectorId;
  h.state.simTime = 2000;
  factions.update(1 / 60, h.state);
  killThroughTheRealPath(h, h.spawned[0].entity);
  killThroughTheRealPath(h, h.spawned[1].entity);
  assert.equal(poolOf(h.state).strength, NINER_BASTION.maxStrength - 2);

  // The real chart screen methods over the live sim state (the galaxy-map test idiom).
  const sectors = {};
  for (const s of SECTORS) sectors[s.id] = { ...s, neighbors: (s.neighbors || []).slice() };
  const chartState = {
    ...h.state,
    world: { ...h.state.world, sectors },
  };
  const chart = Object.create(galaxyMapScreen);
  chart._ctx = { state: chartState, bus: { emit() {} } };
  chart._visible = true;
  chart._selectedTarget = { kind: 'sector', id: NINER_BASTION.sectorId, sectorId: NINER_BASTION.sectorId };
  const html = chart._threatTabHtml(chartState);
  assert.match(html, /Niner Bastion/);
  assert.match(html, new RegExp(`${NINER_BASTION.maxStrength - 2}/${NINER_BASTION.maxStrength} ships left`));
  assert.match(html, /relief in 1 h/, 'the next hourly relief is named on the same row');

  // Any other sector's Threat tab carries no bastion row.
  chart._selectedTarget = { kind: 'sector', id: 'sector_helios_prime', sectorId: 'sector_helios_prime' };
  chartState.world.currentSectorId = 'sector_helios_prime';
  assert.doesNotMatch(chart._threatTabHtml(chartState), /Niner Bastion/);
});

test('old saves start at full strength; a saved pool keeps its count and its timer', () => {
  const h = boot();
  // A pre-bastion save: the Concord record exists, the pool does not.
  factions.deserialize({ factions: { faction_scn: { rep: 40 } }, conflicts: {} });
  const healed = poolOf(h.state);
  assert.equal(healed.strength, NINER_BASTION.maxStrength, 'no pool in the save means a full bastion');
  assert.equal(healed.nextReinforcementAt, null);

  // A worn-down bastion round-trips through serialize/deserialize untouched.
  healed.slots[0].alive = false;
  healed.slots[1].alive = false;
  healed.strength = healed.slots.filter((s) => s.alive).length;
  healed.nextReinforcementAt = 7777;
  const saved = factions.serialize();
  const h2 = boot();
  factions.deserialize(saved);
  const restored = poolOf(h2.state);
  assert.equal(restored.strength, NINER_BASTION.maxStrength - 2);
  assert.equal(restored.nextReinforcementAt, 7777);
});
