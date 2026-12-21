// X56 — one berth owner through save → Continue → entry → leave → entry.
// Pins ride the real producers: stationServices (dock events + serialize/deserialize
// section restore), stationParts._sync (save:loaded / sector:enter placements), and
// stationContacts + stationContactLoadBoundary (talk claim → player blob → Continue).

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { save } from '../src/save/saveSystem.js';
import { SECTORS } from '../src/data/sectors.js';
import { sectorGlobalOrigin, sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { stationContactMemoryFor } from '../src/data/stationContacts.js';
import { stationContactLoadBoundary } from '../src/systems/stationContactLoadBoundary.js';
import { stationContacts } from '../src/systems/stationContacts.js';
import {
  stationServices, planYardClients, yardOccupancy, yardPadsFor, yardCrewsFor,
} from '../src/systems/stationServices.js';
import { createStationParts } from '../src/systems/stationParts.js';
import { makeCatalogStationSpawnSpec } from '../src/systems/catalogStationSpawnSpec.js';
import { STATION_PART_DEFS, STATION_PART_FLAGS_KEY, stationPartRow } from '../src/data/stationLife.js';

const SECTOR_ID = 'sector_helios_prime';
const STATION_ID = 'station_helios';
const DEF = STATION_PART_DEFS.fuelTank;

// ── stationParts: one tank owner across Continue + sector re-entry ────────────────────────

function bootParts(seed = 4242) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.meta.seed = seed;
  if (state.run && typeof state.run === 'object') state.run.kind = 'adventure';
  state.world.currentSectorId = SECTOR_ID;
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: { get() { return null; } } };
  core.init(ctx);
  const parts = createStationParts();
  parts.init(ctx);
  const sector = SECTORS.find((s) => s.id === SECTOR_ID);
  const stRow = sector.stations.find((s) => s.id === STATION_ID);
  const pos = sectorLocalToGlobalForSector({ x: 1280, z: -420 }, SECTOR_ID);
  const station = helpers.spawnEntity(
    makeCatalogStationSpawnSpec(stRow, sector, pos, sectorGlobalOrigin(SECTOR_ID)));
  assert.ok(station, 'catalog Helios station spawns through the real spawn spec');
  return { state, bus, helpers, parts, station };
}

function partBodies(state, pred) {
  return (state.entityList || []).filter(
    (e) => e && e.alive !== false && e.data && pred(e.data));
}
const tanksOf = (state) => partBodies(state,
  (d) => d.stationPartId === 'fuelTank' && d.stationPartWreck !== true && d.stationId === STATION_ID);
const wrecksOf = (state) => partBodies(state,
  (d) => d.stationPartId === 'fuelTank' && d.stationPartWreck === true && d.stationId === STATION_ID);
const weldersOf = (state) => partBodies(state,
  (d) => d.stationPartWelder === true && d.welderForStationId === STATION_ID);

test('one tank body owns the berth after Continue and a second sector entry', () => {
  const { state, bus, parts } = bootParts();
  try {
    parts.update(0, state);
    assert.equal(tanksOf(state).length, 1, 'the intact tank materializes exactly once');
    assert.equal(tanksOf(state)[0].hull, DEF.hp);
    const seated = { ...tanksOf(state)[0].pos };

    // Continue (save:loaded placement) then a second entry (sector:enter placement):
    // neither placement may stack a second tank on the same berth.
    bus.emit('save:loaded', {});
    assert.equal(tanksOf(state).length, 1, 'Continue keeps one tank owner');
    bus.emit('sector:enter', {});
    parts.update(0, state);
    assert.equal(tanksOf(state).length, 1, 're-entry keeps one tank owner');
    assert.deepEqual({ ...tanksOf(state)[0].pos }, seated, 'the tank keeps its cradle seat');
    assert.equal(wrecksOf(state).length, 0);
    assert.equal(weldersOf(state).length, 0);
    assert.equal(stationPartRow(state, STATION_ID, 'fuelTank'), null, 'no phantom repair row');
  } finally {
    parts.destroy();
  }
});

test('a recycled body id cannot stamp the repair crew down, but a retired welder still can', () => {
  const { state, bus, helpers, parts } = bootParts(4243);
  try {
    // Mid-repair save mirror → save:loaded placement spawns wreck + welder crew.
    state.simTime = 20;
    state.story.flags[STATION_PART_FLAGS_KEY] = {
      [STATION_ID]: {
        fuelTank: {
          hp: 0, state: 'repairing', destroyedAt: 10, repairUntil: 610,
          welderDownAt: null, nextWelderAt: null, lastSyncAt: 10,
        },
      },
    };
    delete state.stationParts;
    bus.emit('save:loaded', {});
    const row0 = stationPartRow(state, STATION_ID, 'fuelTank');
    assert.ok(row0 && row0.state === 'repairing', 'the saved repair restores');
    assert.equal(wrecksOf(state).length, 1, 'one wreck body for the down tank');
    assert.equal(weldersOf(state).length, 1, 'one welder crew on the job');
    assert.equal(tanksOf(state).length, 0, 'no intact tank beside the wreck');

    // The welder's slot is recycled: retire the welder body and put an ordinary ship
    // in its place (the allocator hands retired ids to the next spawn — the exact
    // hazard coreSystem documents for queued receipts). Its kill receipt must not be
    // read as the crew falling.
    const welder = weldersOf(state)[0];
    const welderId = welder.id;
    assert.ok(parts._welderBodyIds.has(welderId), 'precondition: the welder id is registered');
    helpers.removeEntity(welderId, { immediate: true });
    const ship = helpers.spawnEntity({
      type: 'ship', pos: { x: 0, z: 0 }, radius: 6, mass: 12, hull: 10, hullMax: 10,
      collides: true, team: 1, rot: 0, data: {},
    });
    assert.ok(ship);
    if (ship.id !== welderId) { state.entities.set(welderId, ship); ship.id = welderId; }
    bus.emit('entity:killed', { id: welderId, type: 'ship', killerId: 9999 });
    const row1 = stationPartRow(state, STATION_ID, 'fuelTank');
    assert.equal(row1.nextWelderAt, null,
      'a recycled-id ship death must not stamp the crew down');

    // Control: the crew musters again on the next placement, and a welder that truly
    // falls (body retired from the scans first) still stamps the muster time.
    bus.emit('sector:enter', {});
    assert.equal(weldersOf(state).length, 1, 'the replacement crew musters');
    const relief = weldersOf(state)[0];
    state.entities.delete(relief.id);
    const idx = state.entityList.indexOf(relief);
    if (idx >= 0) state.entityList.splice(idx, 1);
    relief.alive = false;
    bus.emit('entity:killed', { id: relief.id, type: 'drone', killerId: 9999 });
    const row2 = stationPartRow(state, STATION_ID, 'fuelTank');
    assert.ok(Number.isFinite(Number(row2.nextWelderAt)),
      'a genuinely retired welder still stamps the muster time');
  } finally {
    parts.destroy();
  }
});

// ── stationServices: one player pad owner through Continue, leave, and re-entry ──────────

function bootYard() {
  // A day-0 moment with a genuinely free pad for the player (seeded schedule read):
  // the assertions below are about ownership/order, not about a saturated yard.
  const visits = planYardClients(42, SECTOR_ID, 0, STATION_ID, 'L');
  const pads = yardPadsFor('L');
  let freeT = -1;
  for (let t = 0; t < 600 && freeT < 0; t += 1) {
    if (yardOccupancy(visits, pads, yardCrewsFor('L'), t).berthed.length <= pads - 2) freeT = t;
  }
  assert.ok(freeT >= 0, 'the seeded Helios day needs a moment with a free pad');
  const player = {
    id: 'player', type: 'ship', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8,
    hull: 60, hullMax: 140, armorHp: 0, armorMax: 0,
    flags: { docked: false },
  };
  const state = {
    playerId: 'player',
    player: { credits: 100000, flags: { docked: false } },
    entities: new Map([[player.id, player]]),
    entityList: [player],
    fuel: { current: 20, max: 100 },
    meta: { seed: 42 },
    factions: { faction_scn: { rep: 0 } },
    ui: { docked: false, dockedStationId: null },
    world: { currentSectorId: SECTOR_ID },
    content: {},
    simTime: freeT,
    tick: 0,
  };
  const bus = createBus();
  const yard = Object.create(stationServices);
  yard.init({ state, bus, registry: { get: () => null }, helpers: {} });
  const dock = () => {
    state.ui.docked = true;
    state.ui.dockedStationId = STATION_ID;
    player.flags.docked = true;
    bus.emit('dock:docked', { stationId: STATION_ID });
  };
  const undock = () => {
    state.ui.docked = false;
    state.ui.dockedStationId = null;
    player.flags.docked = false;
    bus.emit('dock:undocked', {});
  };
  // Frozen-clock ticks: pad assignment + materialize run at the same simTime, so the
  // seeded client order is directly comparable across entries.
  const tick = (n = 2) => { for (let i = 0; i < n; i++) yard.update(0.25, state); };
  return { state, bus, yard, player, dock, undock, tick };
}

const padsOf = (state) => state.stationServices.stations[STATION_ID]?.pads || [];
const clientOrder = (state) => padsOf(state)
  .map((p) => p.occupant).filter((o) => o && o !== 'player');

test('Continue + two entries keep one player pad, one job, and the client berth order', () => {
  const h = bootYard();
  try {
    h.dock();
    h.tick(3);
    const booked = h.yard.enqueuePlayerJob({
      type: 'repair', units: 20, stationId: STATION_ID, meta: { cost: 100 },
    });
    assert.equal(booked, true, 'the yard books the repair on the production dock latch');
    h.tick(2);
    const beforeSave = padsOf(h.state);
    assert.equal(beforeSave.filter((p) => p.occupant === 'player').length, 1,
      'exactly one player pad while docked');
    const clientsBefore = clientOrder(h.state);
    const padIndexBefore = beforeSave.findIndex((p) => p.occupant === 'player');
    assert.equal(h.state.stationServices.player.padIdx, padIndexBefore);

    // Continue: the save layer clears the dock latch, the section owner restores the
    // parked player block (pad + job), and the materialized views reset.
    const snapshot = h.yard.serialize();
    h.state.ui.docked = false;
    h.state.ui.dockedStationId = null;
    h.player.flags.docked = false;
    h.yard.deserialize(snapshot);

    // Entry 1 after Continue: same-yard re-dock keeps the pad and the parked job.
    h.dock();
    h.tick(3);
    assert.equal(h.state.stationServices.player.jobs.length, 1,
      'the parked job survives Continue exactly once');
    assert.equal(padsOf(h.state).filter((p) => p.occupant === 'player').length, 1,
      'one player pad owner after Continue + entry');
    assert.equal(h.state.stationServices.player.padIdx, padIndexBefore,
      'the restored padIdx is preserved through re-entry');
    assert.deepEqual(clientOrder(h.state), clientsBefore,
      'client berth order preserved across Continue + entry');

    // Leave, then entry 2: the job was discharged at undock and must not resurrect;
    // the seeded clients keep their order and the player takes exactly one pad.
    h.undock();
    assert.equal(h.state.stationServices.player, null, 'undock releases the berth record');
    h.dock();
    h.tick(3);
    assert.equal(h.state.stationServices.player.jobs.length, 0,
      'the discharged job does not reappear on re-entry');
    assert.equal(padsOf(h.state).filter((p) => p.occupant === 'player').length, 1,
      'one player pad owner on the second entry');
    assert.deepEqual(clientOrder(h.state), clientsBefore,
      'client berth order preserved across leave + re-entry');
    const occupants = padsOf(h.state).map((p) => p.occupant).filter(Boolean);
    assert.equal(new Set(occupants).size, occupants.length,
      'no pad occupant is owned twice');
  } finally {
    h.yard.destroy();
  }
});

// ── contact notes: a claimed (discharged) rescue notice stays discharged ─────────────────

test('a claimed rescue notice does not reappear after Continue or a repeated load edge', () => {
  const bus = createBus();
  const grants = [];
  bus.on('economy:grantCredits', (p) => grants.push(p));
  const state = {
    simTime: 42,
    meta: { seed: 4242 },
    player: { credits: 1000, heat: 0, cargo: { items: {} }, stationContacts: {} },
    stationLife: { traffic: [], rescueNotices: {}, deeds: {} },
  };
  const talk = {
    contactId: 'barkeep_helios', role: 'barkeep',
    stationId: 'station_helios', name: 'Helios Bar', choiceId: 'routes',
  };
  stationContactLoadBoundary.init({ state, bus });
  stationContacts.init({ state, bus });
  save.state = state;
  try {
    bus.emit('recovery:completed', {
      outcome: 'rescue', recoveryId: 'x56-rec', sectorId: 'sector_helios_prime',
    });
    assert.ok(state.stationLife.rescueNotices.sector_helios_prime,
      'the rescue posts its bar notice');

    // Discharge: first talk claims the notice onto the barkeep record (the notice
    // leaves the stationLife bag), second talk acknowledges the memory.
    bus.emit('ui:talkContact', talk);
    assert.equal(state.stationLife.rescueNotices.sector_helios_prime, undefined,
      'claiming discharges the notice from the bag');
    bus.emit('ui:talkContact', talk);
    const claimed = stationContactMemoryFor(state, talk.contactId);
    assert.equal(claimed.rescueMemory.acknowledged, true);
    assert.equal(claimed.rescueMemory.recordId, 'x56-rec');

    // Save → Continue: the discharged notice must stay discharged, the memory intact.
    const blob = save._serializePlayer();
    bus.emit('save:restoring', {});
    save._restorePlayer(JSON.parse(JSON.stringify(blob)));
    bus.emit('save:loaded', {});
    assert.deepEqual(state.stationLife.rescueNotices, {},
      'the discharged notice does not reappear after Continue');
    assert.deepEqual(stationContactMemoryFor(state, talk.contactId).rescueMemory,
      claimed.rescueMemory, 'the acknowledged memory survives Continue unchanged');
    assert.equal(Object.hasOwn(state.player, 'stationLife'), false,
      'the transport bag ends at the native owner');

    // A repeated load edge (rollback-style second save:loaded without transport)
    // re-projects the live bag only — it cannot resurrect the discharged notice.
    bus.emit('save:loaded', {});
    assert.deepEqual(state.stationLife.rescueNotices, {},
      'a second load edge does not resurrect the notice');

    // Talking again still pays nothing and keeps the same memory record.
    bus.emit('ui:talkContact', talk);
    assert.deepEqual(stationContactMemoryFor(state, talk.contactId).rescueMemory,
      claimed.rescueMemory);
    assert.equal(state.player.credits, 1000);
    assert.equal(grants.length, 0);
  } finally {
    stationContacts.destroy();
    stationContactLoadBoundary.destroy();
  }
});
