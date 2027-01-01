// A respawned escort lead must still fail its mission when destroyed. `_escorteeGeneration` is a
// transient life token bound to one entity occupant. It leaked through save/load (serialize strips
// `_escorteeId` but not its generation) and the plain non-glass fresh spawn never refreshed it, so a
// lead respawned after reload carried a stale token and its destroyed receipt was dropped. The
// mission then sat `active` with a dead lead until the deadline. Drives the live missions system
// through the real serialize()/deserializeChunked() round trip and the real escort spawn seam.
import test from 'node:test';
import assert from 'node:assert/strict';

import { missions } from '../src/systems/missions.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { occupantGenerationOf, stampOccupantGeneration } from '../src/core/entity.js';
import { isGlassFreight } from '../src/missions/starterWorkday.js';
import { isSpineBreakOperation } from '../src/missions/spineBreakWorksite.js';
import { TYPE_BY_ID } from '../src/systems/missionShared.js';

const DEST_SECTOR = 'sector_helios_prime';
const DEST_STATION = 'station_helios';

class Bus {
  constructor() { this.handlers = new Map(); this.log = []; }
  on(name, fn) { const rows = this.handlers.get(name) || []; rows.push(fn); this.handlers.set(name, rows); }
  emit(name, payload) {
    this.log.push({ name, payload });
    for (const fn of [...(this.handlers.get(name) || [])]) fn(payload);
  }
}

// The plain authored escort type, not either special-cased subclass.
function authoredEscortRow(overrides = {}) {
  const def = TYPE_BY_ID.get('escort');
  assert.ok(def, 'escort is a real authored mission type');
  const m = {
    id: 'm_escort_restored',
    type: 'escort',
    status: 'active',
    factionId: 'faction_mts',
    riskTier: 1,
    stationId: DEST_STATION,
    destStationId: DEST_STATION,
    destSectorId: DEST_SECTOR,
    needsTargets: true,
    targetEntityIds: [],
    _escorteeId: null,
    _escorteeArrived: false,
    reward_cr: 900,
    params: { convoySize: 1, ambushSize: 0 },
    ...overrides,
  };
  assert.equal(isGlassFreight(m), false, 'not the glass freight subclass (which stamps its own token)');
  assert.equal(isSpineBreakOperation(m), false, 'not the spine-break tug (which has its own retry)');
  return m;
}

function makeHarness() {
  const state = {
    meta: { seed: 4242, playtimeS: 0 },
    seed: 4242,
    tick: 12,
    simTime: 120,
    mode: 'flight',
    playerId: 1,
    player: { credits: 50000, cargo: { items: {} }, stats: {}, researchedNodes: [] },
    missions: { boards: {}, active: [], completedLog: [], receipts: [], nextId: 1, config: null },
    story: { beatIndex: 2, branch: null, flags: {}, chainProgress: 0 },
    world: { currentSectorId: DEST_SECTOR },
    entities: new Map(),
    entityList: [],
    ui: { docked: false, dockedStationId: null },
    settings: { gameplay: { tutorialHints: false } },
    nextOccupantGeneration: 1,
  };
  const bus = new Bus();
  const station = { id: 900, alive: true, type: 'station', pos: { x: 3000, z: 0 },
    data: { stationId: DEST_STATION, dockRadius: 90 } };
  const player = { id: 1, alive: true, type: 'ship', team: 0, pos: { x: 0, z: 0 }, rot: 0, data: {} };
  state.entities.set(station.id, station);
  state.entities.set(player.id, player);
  state.entityIndex = {
    __spacefaceEntityIndexV1: true, ready: true,
    byStationId: new Map([[DEST_STATION, station]]), byRoomSolidId: new Map(),
    stations: [station], shipLike: [player], wrecks: [],
    fx: [], mines: [], vectorMines: [], charges: [], bombs: [],
    byWorldRecordId: new Map(), byWorldRecordIdCount: new Map(), bySectorId: new Map(),
    _indexedIds: new Set(),
  };
  let nextEntityId = 1000;
  const helpers = {
    hash32, mulberry32,
    player: () => player,
    // Mirrors the core spawn seam: every fresh occupant is stamped with a new non-enumerable
    // generation token, and the token is not kept by a for-in save of the body.
    spawnEntity(spec) {
      const ent = {
        id: nextEntityId++, alive: true, type: spec.type || 'ship', team: spec.team,
        pos: { x: spec.pos.x, z: spec.pos.z }, rot: 0, hull: spec.hull || 10, hullMax: spec.hullMax || 10,
        data: spec.data || {},
      };
      stampOccupantGeneration(state, ent);
      state.entities.set(ent.id, ent);
      state.entityIndex.shipLike.push(ent);
      return ent;
    },
  };
  missions.state = state;
  missions.bus = bus;
  missions.helpers = helpers;
  missions.registry = { get: () => null };
  missions._spawnSeq = 0;
  return { state, bus, player };
}

// A world rematerialization of the lead: same durable mission identity, brand-new life token.
function rematerializeLead(state, m) {
  const lead = { id: 5000, alive: true, type: 'ship', team: 0, pos: { x: 60, z: 0 }, rot: 0,
    hull: 10, hullMax: 10, data: { missionTag: m.id, escortee: 'lead' } };
  stampOccupantGeneration(state, lead);
  state.entities.set(lead.id, lead);
  state.entityIndex.shipLike.push(lead);
  return lead;
}

// Real save -> JSON -> real load. Returns the persisted missions section so the on-disk row
// can be inspected directly.
function reload(m, age) {
  const saved = JSON.parse(JSON.stringify(missions.serialize()));
  const written = { ...saved.active.find((r) => r.id === m.id) };
  age?.(saved.active.find((r) => r.id === m.id));
  for (const _ of missions.deserializeChunked(saved)) { /* drain the chunked restore */ }
  const row = missions.state.missions.active.find((r) => r.id === m.id);
  assert.ok(row, 'the escort row survives the round trip');
  return { saved, written, row };
}

// A body leaving the world (swept, or destroyed — the row is gone before the receipt flushes).
function despawn(state, ent) {
  ent.alive = false;
  state.entities.delete(ent.id);
  state.entityIndex.shipLike = state.entityIndex.shipLike.filter((e) => e !== ent);
}

// The destroy payload the receipt guard reads: `p.id`, `p.entity.occupantGeneration`.
function destroyReceipt(ent) {
  const corpse = { id: ent.id, type: ent.type, data: ent.data };
  corpse.occupantGeneration = occupantGenerationOf(ent);
  return { id: ent.id, entity: corpse, pos: { ...ent.pos }, data: ent.data };
}

function failedWith(bus, m, reason) {
  assert.equal(m.status, 'failed', 'the escort row is marked failed');
  const events = bus.log.filter((row) => row.name === 'mission:failed' && row.payload?.missionId === m.id);
  assert.equal(events.length, 1, 'exactly one failure is announced');
  assert.ok(JSON.stringify(events[0].payload).includes(reason), `failure reason is ${reason}`);
}

test('a lead respawned after reload still fails the mission when destroyed', () => {
  const { state, bus } = makeHarness();
  let m = authoredEscortRow();
  state.missions.active.push(m);

  // Session 1: fresh convoy, plain escort carries no token.
  missions._spawnTargetsFor(m);
  const lead1 = state.entities.get(m._escorteeId);
  assert.ok(lead1 && occupantGenerationOf(lead1) != null, 'lead is stamped by the spawn seam');
  assert.equal(m._escorteeGeneration, occupantGenerationOf(lead1), 'bind the fresh lead');

  // Reload #1: the lead rematerializes with a new token and adoption binds it.
  let out = reload(m);
  m = out.row; // deserialize installs fresh row objects; keep working on the restored one
  const lead2 = rematerializeLead(state, m);
  despawn(state, lead1);
  missions._spawnTargetsFor(m);
  assert.equal(m._escorteeId, lead2.id, 'adoption rebinds the rematerialized lead');
  assert.equal(m._escorteeGeneration, occupantGenerationOf(lead2), 'adoption stamps the live token');
  const stale = m._escorteeGeneration;

  // Reload #2: the save leaves the token out with its id. A save written before that still carries
  // one, and the reader must not hand a fresh lead the life of a hull that no longer exists.
  out = reload(m, (row) => { row._escorteeGeneration = stale; });
  m = out.row;
  assert.equal(out.saved.active.find((r) => r.id === m.id)._escorteeId, undefined,
    'serialize strips the transient id');
  assert.equal(out.written._escorteeGeneration, undefined, 'serialize strips its life token too');
  assert.equal(m._escorteeId, null, 'the id is reset on load');
  assert.equal(m._escorteeGeneration, null, 'the orphaned token is reset with its id');

  // Nothing adoptable this time: the lead respawns fresh through the ordinary escort branch.
  despawn(state, lead2);
  missions._spawnTargetsFor(m);
  const lead3 = state.entities.get(m._escorteeId);
  assert.ok(lead3 && lead3.id !== lead2.id, 'a fresh lead is bound');
  assert.notEqual(occupantGenerationOf(lead3), stale, 'the fresh lead has a different life token');
  assert.equal(m._escorteeGeneration, occupantGenerationOf(lead3));
  const old = destroyReceipt(lead2);
  old.id = lead3.id;
  old.entity.id = lead3.id;
  missions._onEntityDestroyed(old);
  assert.equal(m.status, 'active', 'a late loss for a former occupant cannot fail this escort');

  // Destroy the live lead: the mission must fail, not sit active with a dead lead.
  despawn(state, lead3);
  missions._onEntityDestroyed(destroyReceipt(lead3));
  failedWith(bus, m, 'escortee_lost');
});

test('an unrelated ship or a wing hauler never fails the escort by id or role', () => {
  const { state, bus } = makeHarness();
  const m = authoredEscortRow({ params: { convoySize: 2, ambushSize: 0 } });
  state.missions.active.push(m);
  missions._spawnTargetsFor(m);
  const lead = state.entities.get(m._escorteeId);

  // A wing hauler of this convoy (role `escortee === true`, different id): fee settles short only.
  const wing = state.entities.get(m.targetEntityIds.find((id) => id !== lead.id));
  assert.ok(wing && wing.data.escortee === true, 'a wing hauler exists');
  missions._onEntityDestroyed(destroyReceipt(wing));
  assert.equal(m.status, 'active', 'a wing loss keeps the job alive');
  assert.equal(m.params.convoyLost, 1, 'the wing loss is counted against the fee');

  // A stranger with no mission identity, even one recycling the lead's id number, is not the lead.
  const stranger = { id: lead.id + 500, alive: true, type: 'ship', team: 1, pos: { x: 9, z: 9 }, rot: 0,
    hull: 5, hullMax: 5, data: {} };
  stampOccupantGeneration(state, stranger);
  missions._onEntityDestroyed(destroyReceipt(stranger));
  assert.equal(m.status, 'active', 'an unrelated ship never fails the escort');
  assert.equal(m.params.convoyLost, 1, 'a stranger is not counted as a convoy loss');

  // The live lead still fails it: the guard is the bound id, not role alone.
  despawn(state, lead);
  missions._onEntityDestroyed(destroyReceipt(lead));
  failedWith(bus, m, 'escortee_lost');
});
