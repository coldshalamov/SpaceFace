import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import {
  buildFirstTradeOffer, FIRST_TRADE_CONTRACT_DEST_SECTOR_ID, FIRST_TRADE_CONTRACT_DEST_STATION_ID,
} from '../src/data/economyContractTemplates.js';
import { save } from '../src/save/saveSystem.js';
import { LONG_BERTH_STATION_ID, berthStageDef } from '../src/data/longBerth.js';
import { cargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { buildConcourseDoors } from '../src/ui/station/concourseModel.js';
import { missions } from '../src/systems/missions.js';
import { makeShipEntitySpec, ships } from '../src/systems/ships.js';
import {
  stationServices,
  planYardClients,
  yardOccupancy,
  yardPadsFor,
  yardCrewsFor,
  serviceRatePerS,
  ensureStationServicesState,
} from '../src/systems/stationServices.js';

const STATION = 'station_helios';       // size L, faction_scn, services include repair+refuel
const SECTOR = 'sector_helios_prime';

function makeHarness({
  stationId = STATION,
  seed = 42,
  rep = 0,
  hullMax = 140,
  hull = 100,
  armorMax = 0,
  armorHp = 0,
  fuelCurrent = 20,
  fuelMax = 100,
  credits = 100000,
  simTime = 0,
} = {}) {
  const player = {
    id: 'player', type: 'ship', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8,
    hull, hullMax, armorHp, armorMax,
    flags: { docked: false },
  };
  const entities = new Map([[player.id, player]]);
  const state = {
    playerId: 'player',
    player: { credits, flags: { docked: false } },
    entities,
    entityList: [player],
    fuel: { current: fuelCurrent, max: fuelMax },
    meta: { seed },
    factions: { faction_scn: { rep } },
    ui: { docked: false, dockedStationId: null },
    world: { currentSectorId: SECTOR },
    content: {},
    simTime,
    tick: 0,
  };
  const bus = createBus();
  const systems = {};
  const registry = { get: (n) => systems[n] || null };
  const yard = Object.create(stationServices);
  yard.init({ state, bus, registry, helpers: {} });
  systems.stationServices = yard;
  // economy is heavy to init; handleService only needs state/bus/registry on `this`.
  const econ = Object.create(economy);
  econ.state = state;
  econ.bus = bus;
  econ._registry = registry;
  econ._lastDockedStation = null;
  systems.economy = econ;
  const events = [];
  for (const ev of ['service:queued', 'service:started', 'service:progress', 'service:completed',
    'service:aborted', 'station:berthAssigned', 'station:holding', 'station:yardChanged', 'fuel:changed']) {
    bus.on(ev, (p) => events.push({ ev, t: state.simTime, p }));
  }
  return { state, bus, yard, econ, player, events, systems, registry };
}

/** Dock the player at the harness station through the production latch + event. */
function dock(h) {
  h.state.ui.docked = true;
  h.state.ui.dockedStationId = STATION;
  h.player.flags.docked = true;
  h.bus.emit('dock:docked', { stationId: STATION });
}

function undock(h) {
  h.state.ui.docked = false;
  h.state.ui.dockedStationId = null;
  h.player.flags.docked = false;
  h.bus.emit('dock:undocked', {});
}

/** Advance the yard by `seconds` of sim time in `step` increments. */
function step(h, seconds, step = 0.25) {
  for (let t = 0; t < seconds - 1e-9; t += step) {
    h.state.simTime += step;
    h.yard.update(step, h.state);
  }
}

function eventsOf(h, ev) { return h.events.filter((e) => e.ev === ev); }

/** Seconds from job start (or now) until `predicate` holds, stepping the yard. */
function runUntil(h, predicate, capS = 600) {
  let t = 0;
  while (!predicate() && t < capS) { step(h, 1); t += 1; }
  return t;
}

test('dock → repair → undock duration scales with hull damage', () => {
  const durations = [];
  for (const missing of [30, 120]) {
    const h = makeHarness({ hull: 140 - missing, simTime: 0 });
    dock(h);
    step(h, 2); // settle onto the pad
    const creditsBefore = h.state.player.credits;
    h.econ.handleService({ type: 'repair' });
    assert.ok(h.state.player.credits < creditsBefore, 'yard service is paid at booking');
    assert.ok(h.player.hull < h.player.hullMax, 'repair is not instant');
    assert.equal(eventsOf(h, 'service:completed').length, 0, 'no early completion receipt');
    const t = runUntil(h, () => eventsOf(h, 'service:completed').length > 0);
    durations.push(t);
    assert.ok(Math.abs(h.player.hull - h.player.hullMax) < 1e-6,
      `hull reaches max after the job (${h.player.hull}/${h.player.hullMax})`);
    undock(h);
    h.yard.destroy();
  }
  const ratio = durations[1] / durations[0];
  assert.ok(ratio > 2.5 && ratio < 5,
    `4x damage should take roughly 4x time under the same rate (got ${durations[0]}s vs ${durations[1]}s)`);
});

test('repair waits behind yard traffic — queue congestion delays completion', () => {
  // Scan seeds for a day that has both a saturated-crew window and a quiet window after it.
  const pads = yardPadsFor('L');
  const crews = yardCrewsFor('L');
  let seed = null;
  let busyT = null;
  let freeT = null;
  for (let s = 1; s <= 60 && freeT == null; s++) {
    const visits = planYardClients(s, SECTOR, 0, STATION, 'L');
    let sat = null;
    let quiet = null;
    for (let t = 0; t < 600; t += 0.5) {
      const occ = yardOccupancy(visits, pads, crews, t);
      if (sat == null && occ.busyCrews >= crews) sat = t;
      if (sat != null && quiet == null && occ.busyCrews === 0) quiet = t;
    }
    if (sat != null && quiet != null && quiet > sat + 20) {
      seed = s; busyT = sat; freeT = quiet;
    }
  }
  assert.ok(busyT != null, 'some seed needs a saturated-crew window (crews=' + crews + ')');
  assert.ok(freeT != null, `seed ${seed} needs a quiet window after the busy one`);

  const durations = [];
  for (const t0 of [freeT, busyT]) {
    const h = makeHarness({ hull: 20, simTime: t0, seed });
    dock(h);
    h.econ.handleService({ type: 'repair' });
    const t = runUntil(h, () => eventsOf(h, 'service:completed').length > 0, 1200);
    durations.push(t);
    undock(h);
    h.yard.destroy();
  }
  assert.ok(durations[1] > durations[0] + 5,
    `congested yard (${durations[1]}s) should beat the quiet yard (${durations[0]}s) by a real queue delay`);
});

test('a seeded client occupies a service pad the player can read as taken', () => {
  const seed = 42;
  const visits = planYardClients(seed, SECTOR, 0, STATION, 'L');
  assert.ok(visits.length > 0, 'the yard must actually schedule clients');
  const first = visits[0];
  const h = makeHarness({ simTime: first.arriveAt + 1, seed });
  dock(h);
  step(h, 1.5);
  const view = h.state.stationServices.stations[STATION];
  assert.ok(view && Array.isArray(view.pads), 'yard view materializes for the docked station');
  const occupied = view.pads.filter((p) => p.occupant && p.occupant !== 'player');
  assert.ok(occupied.length > 0, 'at least one pad shows an NPC client occupant');
  assert.ok(occupied.every((p) => p.occupant.startsWith(STATION + '#')),
    `client occupant ids identify the yard client (${occupied.map((p) => p.occupant)})`);
  const playerPad = view.pads.find((p) => p.occupant === 'player');
  assert.ok(playerPad, 'player has a visible pad while clients hold theirs');
});

test('refuel is a pump: tank fills over seconds, not on click', () => {
  const h = makeHarness({ fuelCurrent: 20, fuelMax: 100, simTime: 0 });
  dock(h);
  step(h, 2);
  h.econ.handleService({ type: 'refuel' });
  assert.equal(h.state.fuel.current, 20, 'fuel does not jump on click');
  step(h, 5);
  assert.ok(h.state.fuel.current > 20 && h.state.fuel.current < 100,
    `pump mid-transfer (${h.state.fuel.current}u)`);
  runUntil(h, () => h.state.fuel.current >= 100);
  assert.equal(h.state.fuel.current, 100);
  h.yard.destroy();
});

test('bigger hulls service slower; standing tilts the rate', () => {
  assert.ok(serviceRatePerS('repair', 400, 0) < serviceRatePerS('repair', 100, 0),
    'heavy frame takes the crew longer per hull point');
  assert.ok(serviceRatePerS('refuel', 200, 0) < serviceRatePerS('refuel', 50, 0));
  assert.ok(serviceRatePerS('repair', 140, 150) > serviceRatePerS('repair', 140, 0),
    'a friendly yard works quicker');
  assert.ok(serviceRatePerS('repair', 140, -60) < serviceRatePerS('repair', 140, 0),
    'a hostile-market yard drags its feet');
});

test('high standing squeezes the player job past a saturated crew list', () => {
  const seed = 42;
  const pads = yardPadsFor('L');
  const crews = yardCrewsFor('L');
  const visits = planYardClients(seed, SECTOR, 0, STATION, 'L');
  let busyT = null;
  for (let t = 0; t < 600; t += 0.5) {
    if (yardOccupancy(visits, pads, crews, t).busyCrews >= crews) { busyT = t; break; }
  }
  assert.ok(busyT != null);
  const h = makeHarness({ hull: 20, simTime: busyT, seed, rep: 150 });
  dock(h);
  h.econ.handleService({ type: 'repair' });
  const started = runUntil(h, () => eventsOf(h, 'service:started').length > 0, 30);
  assert.ok(started < 20, 'priority standing gets the job a crew even while the yard is full');
  h.yard.destroy();
});

test('undock aborts the job with partial work kept and service:aborted fired', () => {
  const h = makeHarness({ hull: 20, simTime: 0 });
  dock(h);
  step(h, 2);
  h.econ.handleService({ type: 'repair' });
  runUntil(h, () => h.player.hull > 40);
  const midHull = h.player.hull;
  undock(h);
  const aborted = eventsOf(h, 'service:aborted');
  assert.equal(aborted.length, 1);
  assert.ok(aborted[0].p.applied > 0 && aborted[0].p.applied < aborted[0].p.total);
  step(h, 5);
  assert.ok(Math.abs(h.player.hull - midHull) < 1e-6, 'no yard work continues after undock');
  assert.equal(eventsOf(h, 'service:completed').length, 0);
  h.yard.destroy();
});

test('save/reload mid-repair parks the job, then resumes on re-dock', () => {
  const h = makeHarness({ hull: 20, simTime: 0 });
  dock(h);
  step(h, 2);
  h.econ.handleService({ type: 'repair' });
  runUntil(h, () => h.player.hull > 50);
  const applied = h.player.hull - 20;
  const snapshot = h.yard.serialize();
  assert.ok(snapshot.player && snapshot.player.jobs.length === 1, 'live job serializes');
  assert.ok(snapshot.player.jobs[0].applied > 0);

  // Load semantics: the save layer clears the dock latch WITHOUT emitting dock:undocked — the
  // entity is rebuilt, flags reset, ui.docked nulled. The yard keeps the parked job.
  h.state.ui.docked = false;
  h.state.ui.dockedStationId = null;
  h.player.flags.docked = false;
  h.yard.deserialize(snapshot);
  const parkedApplied = h.state.stationServices.player.jobs[0].applied;
  step(h, 10);
  assert.equal(h.state.stationServices.player.jobs[0].applied, parkedApplied,
    'parked job does not weld a ship nobody is holding');
  const parkedHull = h.player.hull;
  step(h, 3);
  assert.equal(h.player.hull, parkedHull);

  dock(h);  // re-dock at the same yard: the parked job resumes.
  step(h, 2);
  runUntil(h, () => eventsOf(h, 'service:completed').length > 0);
  assert.ok(Math.abs(h.player.hull - h.player.hullMax) < 1e-6,
    'resumed job finishes the full quoted repair');
  h.yard.destroy();
});

test('yard is inert off the dock path — no writes, no client traffic simulation', () => {
  const h = makeHarness({ simTime: 0 });
  step(h, 60);
  const s = h.state.stationServices;
  assert.equal(s.player, null);
  assert.deepEqual(s.stations, {});
  assert.equal(s.seq, 0);
  assert.equal(h.events.length, 0, 'no yard events fire while flying');
  h.yard.destroy();
});

test('harness docks without the production latch keep the instant apply', () => {
  // Career/sandbox callers emit dock:docked + ui:service without uiRoot ever latching ui.docked.
  const h = makeHarness({ hull: 20, simTime: 0 });
  h.bus.emit('dock:docked', { stationId: STATION });   // no ui.docked, no dockedStationId
  h.econ._stationServiceBerth = STATION;               // what economy's own dock listener stamps
  h.econ.handleService({ type: 'repair' });
  assert.equal(h.player.hull, h.player.hullMax, 'instant legacy path still applies');
  assert.equal(eventsOf(h, 'service:queued').length, 0);
  h.yard.destroy();
});

// ── paid-work delivery accounting ────────────────────────────────────────────────────────────
// `applied` is the yard's work meter; it advances at ratePerS whether or not the destination
// pool still had room. The money settles against DELIVERED units, or a pool that fills (self-
// serve decant) or shrinks (a tank/armor refit) mid-job eats paid work nobody received.

test('decant cannot burn cells into tank space a paid pump job already owns', () => {
  const h = makeHarness({ fuelCurrent: 20, fuelMax: 100, simTime: 0 });
  h.state.player.cargo = { items: { cmdty_fuel_cells: 8 }, usedVolume: 6.4, usedMass: 4.8, capVolume: 50 };
  dock(h);
  step(h, 2);
  h.econ.handleService({ type: 'refuel' });            // books the whole 80u gap
  assert.equal(eventsOf(h, 'service:queued').length, 1, 'the pump job was sold');
  const res = h.yard.decantFuelCells();
  assert.equal(res.ok, false, `decant must refuse (${JSON.stringify(res)})`);
  assert.equal(res.cells, 0, 'no cell spent into space the paid job was sold to fill');
  assert.equal(h.state.player.cargo.items.cmdty_fuel_cells, 8, 'hold untouched by the refusal');
  h.yard.destroy();
});

test('a refuel job that outlives its tank space refunds the undelivered share at completion', () => {
  const h = makeHarness({ fuelCurrent: 20, fuelMax: 100, credits: 100000, simTime: 0 });
  const grants = [];
  h.bus.on('economy:grantCredits', (p) => {
    grants.push(Number(p && p.amount) || 0);
    h.econ.grantCredits(p && p.amount, p && p.reason);
  });
  dock(h);
  step(h, 2);
  const before = h.state.player.credits;
  h.econ.handleService({ type: 'refuel' });
  const charged = before - h.state.player.credits;
  assert.ok(charged > 0, 'the pump was paid up front');
  runUntil(h, () => h.state.fuel.current > 30);
  const job = h.state.stationServices.player.jobs[0];
  const delivered = job.deliveredFuel;
  assert.ok(delivered > 0 && delivered < job.total, `fixture needs a partial delivery (${delivered})`);
  // Another hand tops the tank mid-job (decant before the booked-space guard, a refit shrink —
  // any writer the yard does not own). The rest of the paid pump has nowhere to land.
  h.state.fuel.current = h.state.fuel.max;
  runUntil(h, () => eventsOf(h, 'service:completed').length > 0);
  const receipt = eventsOf(h, 'service:completed')[0].p;
  assert.ok(Math.abs(receipt.units - delivered) < 1e-9,
    `the receipt reports units actually delivered (${receipt.units} vs ${delivered})`);
  const refund = grants.reduce((a, b) => a + b, 0);
  assert.equal(refund, Math.round(charged * (job.total - delivered) / job.total),
    'the paid-but-undelivered share returns through the sole writer');
  assert.equal(h.state.player.credits, before - charged + refund);
  h.yard.destroy();
});

test('an undock abort refunds by delivered units, not by the work meter', () => {
  const h = makeHarness({ fuelCurrent: 20, fuelMax: 100, credits: 100000, simTime: 0 });
  const grants = [];
  h.bus.on('economy:grantCredits', (p) => {
    grants.push(Number(p && p.amount) || 0);
    h.econ.grantCredits(p && p.amount, p && p.reason);
  });
  dock(h);
  step(h, 2);
  const before = h.state.player.credits;
  h.econ.handleService({ type: 'refuel' });
  const charged = before - h.state.player.credits;
  runUntil(h, () => h.state.fuel.current > 40);
  const job = h.state.stationServices.player.jobs[0];
  const delivered = job.deliveredFuel;
  h.state.fuel.current = h.state.fuel.max;             // the tank fills behind the yard's back
  step(h, 3);                                        // the meter keeps billing into a full tank
  assert.ok(job.applied > delivered + 5,
    `fixture needs the meter (${job.applied}) clear of delivered (${delivered})`);
  undock(h);
  const refund = grants.reduce((a, b) => a + b, 0);
  assert.equal(refund, Math.round(charged * (job.total - delivered) / job.total),
    'the refund covers every paid unit that never landed');
  assert.ok(refund > Math.round(charged * (job.total - job.applied) / job.total),
    'delivered-based accounting must refund more than the old work-meter accounting here');
  h.yard.destroy();
});

test('a mid-job save keeps the delivered-fuel counter for honest settle after restore', () => {
  const h = makeHarness({ fuelCurrent: 20, fuelMax: 100, simTime: 0 });
  dock(h);
  step(h, 2);
  h.econ.handleService({ type: 'refuel' });
  runUntil(h, () => h.state.fuel.current > 30);
  const job = h.state.stationServices.player.jobs[0];
  assert.ok(job.deliveredFuel > 0);
  const snap = h.yard.serialize();
  assert.ok(snap.player.jobs[0].deliveredFuel > 0, 'the delivered counter serializes');
  h.yard.deserialize(snap);
  const restored = h.state.stationServices.player.jobs[0];
  assert.equal(restored.deliveredFuel, job.deliveredFuel,
    'restore keeps delivered-unit accounting rather than re-deriving from the meter');
  h.yard.destroy();
});

function firstTradeAtHelios(t) {
  const sim = createSimulation({ seed: 4242, systems: [ships, cargo, economy, stationServices, missions, save], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  const dockAt = (stationId, sectorId) => {
    state.world.currentSectorId = sectorId;
    Object.assign(state.ui, { docked: true, dockedStationId: stationId });
    bus.emit('dock:docked', { stationId });
  };
  state.mode = 'flight';
  registry.get('ships').newGame();
  const hullId = state.player.ownedShips[0].defId;
  state.playerId = sim.spawn(makeShipEntitySpec(hullId, { isPlayer: true, player: state.player, pos: { x: 0, z: 0 } })).id;
  state.player.credits = 5000;
  state.fuel = { current: 20, max: 100 };
  dockAt(STATION, SECTOR);
  const offer = buildFirstTradeOffer(4242);
  state.missions.boards[STATION] = { slots: [offer] };
  bus.emit('ui:acceptMission', { missionId: offer.id });
  const contract = state.missions.active.find(row => row.sourceOfferId === offer.id);
  assert.ok(contract);
  const aborts = [];
  bus.on('service:aborted', event => aborts.push(event));
  return { state, bus, dockAt, contract, aborts, saveOwner: registry.get('save') };
}

test('loading an earlier save replaces an outgoing paid pump without crediting its refund', t => {
  const { state, bus, dockAt, contract, aborts, saveOwner } = firstTradeAtHelios(t);
  const savedCredits = state.player.credits;
  const beforeBooking = structuredClone(saveOwner.serialize('before-booking'));
  bus.emit('ui:service', { type: 'refuel' });
  const [job] = state.stationServices.player.jobs;
  assert.ok(job.meta.cost > 0);
  assert.equal(state.player.credits, savedCredits - job.meta.cost);

  assert.equal(saveOwner.loadEnvelope(beforeBooking, 'before-booking'), true);
  assert.equal(state.player.credits, savedCredits);
  assert.equal(state.stationServices.player.jobs.length, 0);
  assert.deepEqual(aborts, []);
  assert.equal(state.missions.active.find(row => row.id === contract.id)?.params.sealedRemaining, 8);

  dockAt(FIRST_TRADE_CONTRACT_DEST_STATION_ID, FIRST_TRADE_CONTRACT_DEST_SECTOR_ID);
  assert.equal(state.player.credits, savedCredits + contract.reward_cr);
  assert.equal(state.player.cargo.items.cmdty_fuel_cells || 0, 0);
  assert.equal(state.missions.receipts.filter(row => row.missionId === contract.id).length, 1);
});

test('a late load failure rolls back the paid pump, which refunds once on a live hull switch', t => {
  const { state, bus, dockAt, contract, aborts, saveOwner } = firstTradeAtHelios(t);
  state.player.ownedShips.push(structuredClone(state.player.ownedShips[0]));
  const savedCredits = state.player.credits;
  const beforeBooking = structuredClone(saveOwner.serialize('before-booking'));
  bus.emit('ui:service', { type: 'refuel' });
  const [job] = state.stationServices.player.jobs;
  assert.ok(job.meta.cost > 0);
  const errors = [];
  bus.on('save:error', event => errors.push(event));
  const applySavedVitals = saveOwner._applySavedVitals;
  saveOwner._applySavedVitals = function (...args) {
    this._applySavedVitals = applySavedVitals;
    throw new Error('fixture failure after restored hull stats');
  };

  assert.equal(saveOwner.loadEnvelope(beforeBooking, 'before-booking'), false);
  assert.equal(errors.at(-1)?.rollback, 'restored');
  assert.equal(state.player.credits, savedCredits - job.meta.cost);
  assert.equal(state.stationServices.player.jobs[0]?.id, job.id);
  assert.deepEqual(aborts, []);

  dockAt(STATION, SECTOR);
  bus.emit('ui:setActiveShip', { index: 1 });
  assert.equal(state.player.activeShipIndex, 1);
  assert.equal(state.player.credits, savedCredits);
  assert.equal(state.stationServices.player.jobs.length, 0);
  assert.deepEqual(aborts.map(event => [event.jobId, event.reason]), [[job.id, 'ship_changed']]);
  assert.equal(state.missions.active.find(row => row.id === contract.id)?.params.sealedRemaining, 8);
  assert.equal(state.player.cargo.items.cmdty_fuel_cells, 8);
});

// ── the undock-commit gap ────────────────────────────────────────────────────────────────────
// Production order: dock:undocked fires while uiRoot's fade still leaves ui.docked true (~400ms
// later the latch clears). A service verb landing in that window must not book a paid job that
// then parks at a yard the pilot already left.

test('a service request in the undock fade cannot book a parked paid job', () => {
  const h = makeHarness({ fuelCurrent: 20, fuelMax: 100, credits: 100000, simTime: 0 });
  dock(h);
  step(h, 2);
  h.bus.emit('dock:undocked', { committed: true });   // the latch still reads docked (the fade)
  assert.equal(h.state.ui.docked, true, 'the gap window keeps the production latch set');
  assert.equal(h.state.stationServices.player, null, 'the yard already released the berth');
  const fuelBefore = h.state.fuel.current;
  h.econ.handleService({ type: 'refuel' });
  assert.equal(eventsOf(h, 'service:queued').length, 0, 'no job queues at a departed berth');
  assert.equal(h.state.stationServices.player, null, 'no parked berth record lingers');
  assert.ok(h.state.fuel.current > fuelBefore,
    "the caller's instant path settles the sale honestly instead of parking it");
  // A real re-dock reopens the booking window.
  dock(h);
  h.state.fuel.current = 40;
  h.econ.handleService({ type: 'refuel' });
  assert.equal(eventsOf(h, 'service:queued').length, 1, 'booking reopens on the next dock');
  h.yard.destroy();
});

test('the yard queue uses the one service rule: an empty services list offers nothing, the Long Berth offers its stage grants', () => {
  const tryJob = (h, id, type) => {
    h.state.ui.docked = true;
    h.state.ui.dockedStationId = id;
    h.state.stationServices = undefined;
    return h.yard.enqueuePlayerJob({ type, units: 10, stationId: id });
  };
  const berth = (services) => ({ id: 'berth_runtime_x', name: 'X', size: 'M', factionId: 'faction_scn', services });
  const rows = [
    { services: [], refuel: false, repair: false },
    { services: ['repair'], refuel: false, repair: true },
    { services: ['refuel', 'repair'], refuel: true, repair: true },
  ];
  for (const row of rows) {
    for (const type of ['refuel', 'repair']) {
      const h = makeHarness();
      h.state.content = { sectors: [{ id: 'sector_runtime_x', factionId: 'faction_scn', stations: [berth(row.services)] }] };
      assert.equal(tryJob(h, 'berth_runtime_x', type), row[type],
        `berth listing [${row.services}] ${row[type] ? 'accepts' : 'refuses'} ${type} (stationOffersService is the one rule)`);
      h.yard.destroy();
    }
  }
  for (const stage of [0, 3]) {
    const granted = (berthStageDef(stage) || {}).services || [];
    for (const type of ['refuel', 'repair']) {
      const h = makeHarness();
      h.state.longBerth = { stage };
      assert.equal(tryJob(h, LONG_BERTH_STATION_ID, type), granted.includes(type),
        `Long Berth stage ${stage} ${granted.includes(type) ? 'accepts' : 'refuses'} ${type}`);
      h.yard.destroy();
    }
  }
});

test('shipyard door follows the one offer rule: no listed services means no yard', () => {
  const door = (services) => buildConcourseDoors({}, 'berth_runtime_x', { id: 'berth_runtime_x', services })
    .find((d) => d.id === 'shipworks').summary;
  assert.equal(door([]), 'Fitting inspection only', 'a berth listing no services runs no yard (stationOffersService rule)');
  assert.notEqual(door(['repair']), 'Fitting inspection only', 'a berth listing repair keeps the stock summary');
});
