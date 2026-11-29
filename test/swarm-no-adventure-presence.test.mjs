// Nothing in a Swarm fight appears late (doc 23 R11/R14). The Foundry arena borrows the
// Adventure sector id 'sector_helios_prime', and that sector's faction presence (a Fulfillment
// convoy hauler, a Concord patrol) is Adventure content: no Swarm owner drives it and its hulls are
// not in the run's prepared set, so one that is planned into a run composes mid-fight.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { createGameState } from '../src/core/gameState.js';
import { factionPresence } from '../src/systems/factionPresence.js';
import { lossLedger } from '../src/systems/lossLedger.js';

const ARENA_SECTOR = 'sector_helios_prime';

function runtime(run = null) {
  const state = createGameState(0x47a);
  state.mode = 'flight';
  state.world.currentSectorId = ARENA_SECTOR;
  state.world.sectors = { [ARENA_SECTOR]: { id: ARENA_SECTOR, name: 'Helios Prime', owner: 'faction_scn' } };
  if (run) state.run = run;
  const bus = createBus();
  const spawned = [];
  let nextId = 100;
  const helpers = {
    spawnEntity(spec) {
      const entity = makeEntity(spec);
      entity.id = nextId++;
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      spawned.push(entity);
      return entity;
    },
  };
  const registry = { get() { return null; } };
  const ledger = Object.create(lossLedger);
  const presence = Object.create(factionPresence);
  ledger.init({ state, bus, helpers, registry });
  presence.init({ state, bus, helpers, registry });
  // A freight stowaway: a Swarm body with a real hull id and no run cohort, so its death is the
  // one kill in a fight that the campaign loss ledger still records.
  const killStowaway = () => {
    const stowaway = makeEntity({
      type: 'ship', team: 2, radius: 6, pos: { x: 40, z: 0 }, vel: { x: 0, z: 0 },
      data: { defId: 'ship_wasp', pl61Stowaway: true },
    });
    stowaway.id = nextId++;
    state.entities.set(stowaway.id, stowaway);
    state.entityList.push(stowaway);
    bus.emit('entity:killed', { id: stowaway.id, type: 'ship', killerId: state.playerId });
  };
  const presenceShips = () => spawned.filter((entity) => entity.data && entity.data.factionPresence);
  return { state, bus, helpers, presence, presenceShips, killStowaway };
}

test('Adventure: entering Helios Prime materializes its faction presence', () => {
  const rt = runtime();
  rt.bus.emit('sector:enter', { sectorId: ARENA_SECTOR });
  assert.ok(rt.presenceShips().length > 0, 'the Adventure sector keeps its patrols and convoys');
});

test('Swarm: no faction presence ship is planned into the arena on entry, from the cook, or after a recorded loss', () => {
  const rt = runtime({ kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 6 });
  rt.bus.emit('sector:enter', { sectorId: ARENA_SECTOR });
  assert.deepEqual(rt.presenceShips().map((e) => e.data.defId), [],
    'a Swarm arena entry must not spawn the borrowed sector\'s faction ships');

  for (const provider of rt.helpers.sectorCookProviders || []) {
    const steps = provider({ id: ARENA_SECTOR });
    if (steps) for (const _ of steps) { /* drain */ }
  }
  assert.deepEqual(rt.presenceShips().map((e) => e.data.defId), [],
    'the sector cook must not spawn faction ships into a Swarm run');

  // The route the reference capture caught: a kill the loss ledger records in the arena's sector
  // re-plans presence (lossLedger:recorded -> _onLossRecorded), 99 s into the fight.
  rt.killStowaway();
  assert.deepEqual(rt.presenceShips().map((e) => e.data.defId), [],
    'a loss recorded mid-fight must not bring Adventure faction ships into a Swarm run');
  assert.deepEqual(rt.state.factionPresence.active, {}, 'no presence is claimed for the arena');
});

test('Adventure presence returns once the run is over', () => {
  const rt = runtime({ kind: 'survival', ruleset: 'swarm', phase: 'inactive', wave: 0 });
  rt.bus.emit('sector:enter', { sectorId: ARENA_SECTOR });
  assert.ok(rt.presenceShips().length > 0, 'an inactive run does not gate the Adventure sector');
});
