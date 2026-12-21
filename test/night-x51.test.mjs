// X51 — rebind the right people after a rescue, through a second visit.
//
// Trace summary (worker -> pickup -> return/crew -> second visit, traffic present):
//   · Person identity in rescuedWorkerReturn was minted from the bare victim sim id.
//     Sim ids recycle through freeIds and remap across Continue, so a second worker
//     who ever held the same id merged into the first worker's durable record (loss +
//     double ownership). Identity now mints from the casualty's durable worldRecordId
//     (occupant generation as fallback — survivorPod's memoryId law), and the pod's
//     memoryId is learned at eject so receipts join by durable key, not victim id.
//   · killed() fell back to the persisted numeric returnedEntityId when no live body
//     could be verified — a recycled decoy with that id closed the wrong person.
//     Deaths now bind only by stamp+worldRecordId or durable worldRecordId; stamped
//     return bodies never re-capture (pruned/migrated records included), and sync()'s
//     adoption refuses foreign-stamped holders for unmigrated records too.
//   · hailOffered latched the one thank-you without the same-durable-hull check the
//     contactHail memory reader applies.
//   · crew deserialize adopted duplicated roster entries on rebind (double payroll /
//     perk for one person); duplicate stable ids now drop before the cap applies.
// Ceres workfleet recovery was traced no-change: its native-record joins verify
// entity identity (`record.entity === e`), blockers prefer worldRecordId and are
// never resolved back to a body, and its scans run inside the owner's bounded
// step query. The tiny crew roster (<=4) and people list (<=8) scans stay unindexed.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { uniqueWrecks } from '../src/systems/uniqueWrecks.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';
import { crew } from '../src/systems/crew.js';
import { CREW_CANDIDATES, CREW_LAW, CREW_ROLES } from '../src/data/crew.js';
import { LONG_BERTH_STATION_ID } from '../src/data/longBerth.js';

const SEED = 51051;
const DT = 1 / 60;
const SECTOR = 'sector_a';
const ROUTE = [{ id: 'home', pos: { x: 0, z: 0 } }, { id: 'field', pos: { x: 600, z: 0 } }];
const ALT_ROUTE = [{ id: 'depot', pos: { x: 100, z: 0 } }, { id: 'face', pos: { x: 700, z: 0 } }];
const SHORT = { speed: 100, commissionS: 1, departS: 1, approachS: 1, workS: 30, loadS: 1, unloadS: 1, dwellS: 1 };

function boot() {
  const sim = createSimulation({ seed: SEED, systems: [uniqueWrecks, npcJobsRuntime] });
  sim.state.mode = 'flight';
  sim.state.world = sim.state.world || {};
  sim.state.world.currentSectorId = SECTOR;
  return sim;
}
function steps(sim, n) { for (let i = 0; i < n; i++) sim.step(DT); }
function stepSeconds(sim, s) { steps(sim, Math.round(s / DT)); }
function tick(sim) { sim.bus.emit('economy:tick'); }
function hull(sim, worldRecordId, pos = { x: 0, z: 0 }, extraData = {}) {
  const e = sim.spawn({ type: 'ship', team: 2, pos, vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, radius: 6 });
  e.data = e.data || {};
  e.data.worldRecordId = worldRecordId;
  e.data.sectorId = SECTOR;
  Object.assign(e.data, extraData);
  return e;
}
function despawn(sim, e) {
  e.alive = false;
  sim.state.entities.delete(e.id);
  const i = sim.state.entityList.indexOf(e);
  if (i >= 0) sim.state.entityList.splice(i, 1);
}
// The allocator recycles sim ids through freeIds (core/entity.js): put a fresh
// body's numeric id onto a dead worker's old id, keeping its own occupant token.
function recycleIdOnto(sim, target, id) {
  sim.state.entities.delete(target.id);
  target.id = id;
  sim.state.entities.set(id, target);
}
function killWorker(sim, worker, podEntityId) {
  sim.bus.emit('entity:killed', { id: worker.id });
  sim.bus.emit('survivorPod:ejected', {
    entityId: podEntityId, victimId: worker.id, sectorId: SECTOR,
    factionId: 'faction_free', expireAt: sim.state.simTime + 180,
    phase: 'adrift', source: 'causal_eject',
  });
}
function rescue(sim, worker, receiptId) {
  sim.bus.emit('survivorPod:resolved', {
    id: receiptId, outcome: 'rescued', victimId: worker.id,
    sectorId: SECTOR, t: sim.state.simTime,
  });
}
const people = (sim) => sim.registry.get('uniqueWrecks')._ensureState().rescuedWorkers.people;
const recOf = (sim, wid) => Object.values(people(sim)).find((r) => r.worldRecordId === wid) || null;
const hullsByRecord = (sim, wid) => [...sim.state.entities.values()]
  .filter((e) => e && e.data && e.data.worldRecordId === wid && e.alive !== false);
// Full real-producer prelude: job -> death -> pod -> rescue -> timed return on tick.
function returnWorker(sim, wid, podEntityId, receiptId, kind = 'miner', route = ROUTE) {
  const worker = hull(sim, wid, { x: 0, z: 0 }, { defId: 'ship_wasp' });
  sim.helpers.npcJobs.assign(worker, { kind, route, sectorId: SECTOR, ...SHORT });
  stepSeconds(sim, 2);
  killWorker(sim, worker, podEntityId);
  rescue(sim, worker, receiptId);
  stepSeconds(sim, 90);
  tick(sim);
  steps(sim, 5);
  const rec = recOf(sim, wid);
  assert.equal(rec && rec.outcome, 'returned', `${wid} returned before the sabotage`);
  return { worker, rec, hull: hullsByRecord(sim, wid)[0] };
}

test('x51 recycled victim sim id mints a second person; both return to their own jobs on the second visit', () => {
  const sim = boot();
  const seen = [];
  sim.bus.on('rescuedWorker:returned', (p) => seen.push(p));
  try {
    const a = hull(sim, 'wr-x51-a', { x: 0, z: 0 }, { defId: 'ship_wasp' });
    sim.helpers.npcJobs.assign(a, { kind: 'miner', route: ROUTE, sectorId: SECTOR, ...SHORT });
    stepSeconds(sim, 2);
    const aId = a.id;
    killWorker(sim, a, 999001);
    rescue(sim, a, 'survivor:x51:a');
    const recA = recOf(sim, 'wr-x51-a');
    assert.equal(recA.outcome, 'rescued');
    assert.equal(recA.memoryId, 'survivor:x51:a');

    // A's slot is freed; the allocator hands the same numeric id to the next worker.
    despawn(sim, a);
    if (Array.isArray(sim.state.freeIds)) sim.state.freeIds.push(aId);
    const b = hull(sim, 'wr-x51-b', { x: 100, z: 0 }, { defId: 'ship_wasp' });
    if (b.id !== aId) recycleIdOnto(sim, b, aId);
    assert.equal(b.id, aId, 'decoy premise: same sim id, different occupant');
    sim.helpers.npcJobs.assign(b, { kind: 'hauler', route: ALT_ROUTE, sectorId: SECTOR, ...SHORT });
    stepSeconds(sim, 2);

    killWorker(sim, b, 999002);
    assert.equal(Object.keys(people(sim)).length, 2,
      'the recycled id must mint a second person, not merge into the first');
    const recB = recOf(sim, 'wr-x51-b');
    assert.ok(recB, 'second worker has their own durable record');
    assert.notEqual(recB.personKey, recA.personKey);
    assert.equal(recB.outcome, 'adrift');
    assert.deepEqual(recB.workplace.route.map((w) => w.id), ['depot', 'face'],
      'the second record carries the second workplace, not the first');

    rescue(sim, b, 'survivor:x51:b');
    assert.equal(recB.outcome, 'rescued');
    assert.equal(recB.memoryId, 'survivor:x51:b', 'receipt joins the second person by memoryId');
    assert.equal(recA.outcome, 'rescued', 'first person untouched by the second receipt');
    assert.equal(recA.memoryId, 'survivor:x51:a');

    // Second visit: leave the sector (no return lands), come back, both due workers return once.
    // Leaving shelves the workers' hull bodies out of the entity store (world residency does
    // this on a real sector exit; the harness despawn path modeled it for A's slot above).
    // Flipping currentSectorId alone leaves B's killed hull resident: present while away,
    // and adoptable as its own return body on re-entry instead of a fresh rebind spawn.
    for (const wid of ['wr-x51-a', 'wr-x51-b']) {
      for (const stale of hullsByRecord(sim, wid)) despawn(sim, stale);
    }
    sim.state.world.currentSectorId = 'sector_elsewhere';
    tick(sim);
    assert.equal(hullsByRecord(sim, 'wr-x51-a').length, 0);
    assert.equal(hullsByRecord(sim, 'wr-x51-b').length, 0);
    sim.state.world.currentSectorId = SECTOR;
    stepSeconds(sim, 90);
    tick(sim);
    steps(sim, 5);

    const hullsA = hullsByRecord(sim, 'wr-x51-a');
    const hullsB = hullsByRecord(sim, 'wr-x51-b');
    assert.equal(hullsA.length, 1, 'first worker owned by exactly one hull');
    assert.equal(hullsB.length, 1, 'second worker owned by exactly one hull');
    assert.equal(hullsA[0].data.rescuedWorkerPerson, recA.personKey);
    assert.equal(hullsB[0].data.rescuedWorkerPerson, recB.personKey);
    const jobA = sim.helpers.npcJobs.get(hullsA[0].data.jobId).job;
    const jobB = sim.helpers.npcJobs.get(hullsB[0].data.jobId).job;
    assert.equal(jobA.kind, 'miner');
    assert.deepEqual(jobA.route.map((w) => w.id), ['home', 'field'], 'first job history survives rebind');
    assert.equal(jobB.kind, 'hauler');
    assert.deepEqual(jobB.route.map((w) => w.id), ['depot', 'face'], 'second job history survives rebind');
    assert.equal(seen.length, 2, 'one return announcement per person');
    assert.deepEqual(seen.map((p) => p.worldRecordId).sort(), ['wr-x51-a', 'wr-x51-b']);
  } finally { sim.dispose(); }
});

test('x51 absent-entity kill fact with a recycled id never binds by sim id; the live stamped death still closes lost once', () => {
  const sim = boot();
  try {
    const { rec, hull: returned } = returnWorker(sim, 'wr-x51-c', 999011, 'survivor:x51:c');
    const rid = returned.id;
    assert.equal(rec.returnedEntityId, rid, 'the stale numeric id is still on the durable record');

    despawn(sim, returned);
    const decoy = hull(sim, 'wr-x51-decoy', { x: 400, z: 40 }, { defId: 'ship_wasp' });
    if (decoy.id !== rid) recycleIdOnto(sim, decoy, rid);
    despawn(sim, decoy); // the kill fact arrives with no live body left to verify against
    sim.bus.emit('entity:killed', { id: rid });
    assert.equal(rec.outcome, 'returned', 'a recycled sim id alone must not close the wrong person');
    assert.equal(rec.lostAtS, null);
    assert.equal(Object.keys(people(sim)).length, 1);

    // Positive control: the genuine stamped body, present, closes the loss exactly once.
    returned.alive = true;
    sim.state.entities.set(rid, returned);
    sim.state.entityList.push(returned);
    sim.bus.emit('entity:killed', { id: rid });
    assert.equal(rec.outcome, 'lost');
    assert.ok(rec.lostAtS != null);
    assert.equal(Object.keys(people(sim)).length, 1);
  } finally { sim.dispose(); }
});

test('x51 unstamped rematerialized return body resolves by durable worldRecordId, never re-captures', () => {
  const sim = boot();
  try {
    const { rec, hull: returned } = returnWorker(sim, 'wr-x51-d', 999031, 'survivor:x51:d');
    // Rematerialization dropped both stamp locations before sync() could heal them.
    delete returned.data.rescuedWorkerPerson;
    if (returned.data.ai) delete returned.data.ai.rescuedWorkerPerson;
    sim.bus.emit('entity:killed', { id: returned.id });
    assert.equal(rec.outcome, 'lost', 'durable worldRecordId still names the return body');
    assert.ok(rec.lostAtS != null);
    assert.equal(Object.keys(people(sim)).length, 1, 'no second person captured from the return body');

    // Even a later pod/rescue replay for that body cannot resurrect or duplicate them.
    despawn(sim, returned);
    sim.bus.emit('survivorPod:ejected', {
      entityId: 999032, victimId: returned.id, sectorId: SECTOR,
      factionId: 'faction_free', phase: 'adrift', source: 'causal_eject',
    });
    sim.bus.emit('survivorPod:resolved', {
      id: 'survivor:x51:d2', outcome: 'rescued', victimId: returned.id, sectorId: SECTOR, t: sim.state.simTime,
    });
    stepSeconds(sim, 90);
    tick(sim);
    steps(sim, 5);
    assert.equal(Object.keys(people(sim)).length, 1);
    assert.equal(rec.outcome, 'lost');
    assert.equal(hullsByRecord(sim, 'wr-x51-d').length, 0);
  } finally { sim.dispose(); }
});

test('x51 stamped return body whose durable record was pruned never captures a new person', () => {
  const sim = boot();
  try {
    const { rec, hull: returned } = returnWorker(sim, 'wr-x51-e', 999041, 'survivor:x51:e');
    // Bounded-cast recycling (pruneRecords) drops the closed record while the
    // stamped hull is still flying: its death is final, not a fresh rescue.
    delete people(sim)[rec.personKey];
    sim.bus.emit('entity:killed', { id: returned.id });
    despawn(sim, returned);
    sim.bus.emit('survivorPod:ejected', {
      entityId: 999042, victimId: returned.id, sectorId: SECTOR,
      factionId: 'faction_free', phase: 'adrift', source: 'causal_eject',
    });
    sim.bus.emit('survivorPod:resolved', {
      id: 'survivor:x51:e2', outcome: 'rescued', victimId: returned.id, sectorId: SECTOR, t: sim.state.simTime,
    });
    stepSeconds(sim, 90);
    tick(sim);
    steps(sim, 5);
    assert.equal(Object.keys(people(sim)).length, 0, 'a stamped return body mints no replacement person');
    assert.equal(hullsByRecord(sim, 'wr-x51-e').length, 0, 'and no second hull is returned for them');
  } finally { sim.dispose(); }
});

test('x51 foreign stamped holder at a returned record id is never relabelled or job-assigned', () => {
  const sim = boot();
  try {
    const { rec, hull: returned } = returnWorker(sim, 'wr-x51-f', 999051, 'survivor:x51:f');
    const returnedAt = rec.returnedAtS;
    // Reload-style transient clear, genuine hull despawned by the world, foreign
    // traffic hull now holding the same durable record id with another person's stamp.
    sim.registry.get('uniqueWrecks')._clearRuntime();
    despawn(sim, returned);
    const foreign = hull(sim, 'wr-x51-f', { x: 50, z: 50 }, {
      defId: 'ship_wasp', rescuedWorkerPerson: 'rescued-worker:foreign-x51',
    });
    tick(sim);
    steps(sim, 5);
    assert.equal(foreign.data.rescuedWorkerPerson, 'rescued-worker:foreign-x51',
      'sync must not relabel another person\'s hull as the returned worker');
    assert.equal(foreign.data.jobId, undefined, 'no job from the rescued record may land on the foreign hull');
    assert.equal(rec.outcome, 'returned');
    assert.equal(rec.returnedAtS, returnedAt, 'the person record is not re-charged by the foreign holder');
    assert.deepEqual(hullsByRecord(sim, 'wr-x51-f').map((e) => e.id), [foreign.id],
      'exactly the foreign hull stands there — no duplicate own hull spawned');
  } finally { sim.dispose(); }
});

test('x51 hail acknowledgement latches only on the same durable hull', () => {
  const sim = boot();
  try {
    const { rec, hull: returned } = returnWorker(sim, 'wr-x51-g', 999061, 'survivor:x51:g');
    sim.bus.emit('contactHail:offer', { targetId: returned.id });
    assert.ok(rec.hailAcknowledgedAtS != null, 'genuine hail latches the one thank-you');
  } finally { sim.dispose(); }

  const sim2 = boot();
  try {
    const { rec } = returnWorker(sim2, 'wr-x51-h', 999071, 'survivor:x51:h');
    // A stale stamp riding a body whose durable record id is not this person's:
    // contactHail would never speak the memory for it, so it must not latch either.
    const mismatch = hull(sim2, 'wr-x51-other', { x: 10, z: 10 }, {
      defId: 'ship_wasp', rescuedWorkerPerson: rec.personKey,
    });
    sim2.bus.emit('contactHail:offer', { targetId: mismatch.id });
    assert.equal(rec.hailAcknowledgedAtS, null, 'mismatched hull cannot spend the one thank-you');
  } finally { sim2.dispose(); }
});

// ---- crew rebind (crew-446/expansion harness shape) -------------------------------------------

function makeBus() {
  const emitted = [];
  const handlers = new Map();
  return {
    emitted,
    emit(evt, p) { emitted.push({ evt, p }); (handlers.get(evt) || []).forEach((fn) => fn(p)); },
    on(evt, fn) { const l = handlers.get(evt) || []; l.push(fn); handlers.set(evt, l); return () => {}; },
  };
}
function makeCrewState() {
  const entities = new Map();
  const entityList = [];
  const player = { id: 'player', type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8 };
  entities.set(player.id, player);
  entityList.push(player);
  const stations = [];
  for (const [i, c] of CREW_CANDIDATES.entries()) {
    const st = {
      id: 100 + i, type: 'station', alive: true,
      pos: { x: 50 + i * 2000, z: 5000 }, radius: 40,
      data: { stationId: c.homeStationId },
    };
    entities.set(st.id, st);
    entityList.push(st);
    stations.push(st);
  }
  return {
    simTime: 1000, tick: 60000, days: 1,
    playerId: 'player',
    entities, entityList,
    entityIndex: { stations, collidables: entityList },
    player: {
      credits: 50000,
      efficiencyMods: { shieldRegenMult: 1, energyRegenMult: 1, cargoCapMult: 1, jumpCooldownMult: 1 },
    },
    ui: { docked: false },
    longBerth: { claimed: true, stage: 3, trophies: [], towedIds: [] },
    world: { currentSectorId: 'sector_ceres_belt' },
  };
}
function wireCrew(state) {
  const bus = makeBus();
  const sys = Object.create(crew);
  const ships = { recomputed: 0, recomputeActiveShip() { this.recomputed += 1; } };
  sys.init({ state, bus, registry: { get: (id) => (id === 'ships' ? ships : null) } });
  return { bus, sys, ships };
}
const crewMember = (state, id) => state.crew.members.find((m) => m.id === id) || null;
const wageOf = (id) => CREW_CANDIDATES.find((c) => c.id === id).wageCr;

test('x51 crew rebind owns each person once; rank, loyalty-job progress and wage ledger survive, payroll charges once', () => {
  const state = makeCrewState();
  const { bus, sys } = wireCrew(state);
  bus.emit('crew:hire', { candidateId: 'crew_bram' });
  bus.emit('crew:hire', { candidateId: 'crew_marko' });
  assert.equal(state.crew.members.length, 2);
  // Real producers: berth homecoming (loyalty progress + 1 xp), witnessed kills (xp -> vet 2).
  bus.emit('dock:docked', { stationId: LONG_BERTH_STATION_ID });
  for (let i = 0; i < CREW_LAW.VET_XP[1] - 1; i++) {
    bus.emit('entity:killed', { id: 9200 + i, killerId: 'player' });
  }
  const bram = crewMember(state, 'crew_bram');
  assert.equal(bram.vet, 2);
  assert.equal(bram.xp, CREW_LAW.VET_XP[1]);
  assert.equal(bram.loyaltyJob.progress, 1);
  // One missed payday on a short purse: the tab accrues, no strike yet.
  state.player.credits = 0;
  bus.emit('day:tick', { days: 2, elapsed: 1 });
  const backPayBefore = state.crew.backPay;
  assert.equal(backPayBefore, wageOf('crew_bram') + wageOf('crew_marko'));
  assert.equal(state.crew.unpaidDays, 1);

  // Serialize through the real envelope, duplicate Bram's entry on the rebind
  // write, and restore into a cold state.
  const snapshot = JSON.parse(JSON.stringify(sys.serialize()));
  snapshot.members.push({ ...snapshot.members.find((m) => m.id === 'crew_bram') });
  const cold = makeCrewState();
  const { bus: bus2, sys: sys2 } = wireCrew(cold);
  sys2.deserialize(snapshot);

  assert.equal(cold.crew.members.length, 2, 'one seat per person after rebind');
  assert.equal(cold.crew.members.filter((m) => m.id === 'crew_bram').length, 1,
    'Bram is owned once, not twice');
  const bram2 = crewMember(cold, 'crew_bram');
  assert.equal(bram2.vet, 2, 'rank survives rebind');
  assert.equal(bram2.xp, CREW_LAW.VET_XP[1], 'xp survives rebind');
  assert.equal(bram2.loyaltyJob.progress, 1, 'loyalty-job history survives rebind');
  assert.equal(cold.crew.backPay, backPayBefore, 'payment owed survives rebind');
  assert.equal(cold.crew.unpaidDays, 1);
  const expectedPerk = CREW_ROLES.engineer.perk.delta * (1 + CREW_LAW.VET_PERK_STEP * 2);
  assert.ok(Math.abs(bram2.perkDelta - expectedPerk) < 1e-9, 'perk contribution recomputes once');

  // The next payday charges the live payroll (each person once) plus the tab.
  cold.player.credits = 50000;
  bus2.emit('day:tick', { days: 3, elapsed: 1 });
  const charges = bus2.emitted.filter((e) => e.evt === 'economy:chargeCredits').map((e) => e.p);
  assert.equal(charges.length, 1);
  assert.equal(charges[0].reason, 'crew:wages:3');
  assert.equal(charges[0].amount, wageOf('crew_bram') + wageOf('crew_marko') + backPayBefore,
    'no duplicated wage for the duplicated entry');
  assert.equal(cold.crew.backPay, 0);
});

test('a different pod using the same victim slot cannot claim a worker still adrift', () => {
  const sim = boot();
  try {
    const worker = hull(sim, 'wr-x51-waiting', { x: 0, z: 0 }, { defId: 'ship_wasp' });
    sim.helpers.npcJobs.assign(worker, { kind: 'miner', route: ROUTE, sectorId: SECTOR, ...SHORT });
    stepSeconds(sim, 2);
    sim.bus.emit('entity:killed', { id: worker.id });
    sim.bus.emit('survivorPod:ejected', { victimId: worker.id, memoryId: 'survivor:first', source: 'causal_eject' });
    const record = recOf(sim, 'wr-x51-waiting');
    assert.equal(record.memoryId, 'survivor:first');
    // An unrelated pilot without an NPC job ejects after the numeric id is reused.
    rescue(sim, worker, 'survivor:other');
    assert.equal(record.outcome, 'adrift');
    assert.equal(record.memoryId, 'survivor:first');
    rescue(sim, worker, 'survivor:first');
    assert.equal(record.outcome, 'rescued');
  } finally {
    sim.dispose();
  }
});
