// Row 16: the Decant vital names the same fuel on both sides of the wire. The worker reads the
// real yard queue in pendingRefuelUnits; the main thread holds only the stationYard projection,
// which ships no job list. Without the booked total in that projection the dock button promised
// "+24/+48" while the paid pump still owned the tank, and the press disagreed with the label.
// The projection now carries summary.refuelBooked, so decantQuote refuses (and counts cells) by
// the same number the worker does. This test crosses the real differ and compares the two quotes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { factionPresence } from '../src/systems/factionPresence.js';
import { stationServices, decantQuote } from '../src/systems/stationServices.js';
import { economy } from '../src/systems/economy.js';
import { missions } from '../src/systems/missions.js';
import { economyContracts } from '../src/systems/economyContracts.js';
import { masslineTelemetry } from '../src/systems/masslineTelemetry.js';
import { configureDomainMirroring, createDomainMirroringProfile, createDomainDiffer, applyDomainPathUpdate } from '../src/sim/runtime/simReadModel.js';

function boot() {
  const state = createGameState(4242), bus = createBus(), systems = {};
  const registry = { get: name => systems[name] || null };
  const ctx = { state, bus, registry, helpers: {} };
  Object.create(core).init(ctx);
  for (const owner of [stationServices, factionPresence, missions, economyContracts, masslineTelemetry]) {
    const instance = Object.create(owner); instance.init(ctx); systems[owner.name] = instance;
  }
  const econ = Object.create(economy); econ.state = state; econ.bus = bus; econ._registry = registry; econ._lastDockedStation = null;
  systems.economy = econ;
  const player = ctx.helpers.spawnEntity({ type: 'ship', isPlayer: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, hull: 60, hullMax: 100,
    armorHp: 0, armorMax: 0, flags: { docked: true } });
  state.playerId = player.id; state.player.credits = 100000;
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 100, capMass: 100 };
  state.mode = 'flight'; state.onboarding = { active: false, finished: true };
  configureDomainMirroring(createDomainMirroringProfile('station'));
  const differ = createDomainDiffer({ probe: false }), facade = createGameState(4242);
  let clock = 0;
  function sync(n = 12) {
    for (let i = 0; i < n; i++) for (const update of differ.diff(state, ++clock).updates) {
      const segs = update.segs.length === 1 && update.segs[0].includes('.') ? update.segs[0].split('.') : update.segs;
      const holder = new Map([[segs[0], facade[segs[0]]]]);
      applyDomainPathUpdate(holder, { ...structuredClone(update), segs }, new Set());
      facade[segs[0]] = holder.get(segs[0]);
    }
  }
  return { state, bus, systems, player, facade, sync };
}

function dockAtHelios(h) {
  const { state, bus } = h;
  state.world.currentSectorId = 'sector_helios_prime';
  state.ui.docked = true; state.ui.dockedStationId = 'station_helios';
  bus.emit('dock:docked', { stationId: 'station_helios' });
}

// Advance the real yard until the head refuel job has pumped something, but nowhere near its
// total (the pump owns the rest of the tank). Bounded so a stuck yard fails loudly, not forever.
function pumpSome(state, systems, expectUnder) {
  for (let i = 0; i < 30; i++) {
    const job = state.stationServices.player.jobs[0];
    if (job.applied > 0) break;
    state.simTime++; systems.stationServices.update(1, state);
  }
  const job = state.stationServices.player.jobs[0];
  assert.ok(job.applied > 0, 'the real yard started the paid refuel');
  assert.ok(job.applied < expectUnder, 'the job is still far from delivered');
  return job;
}

test('a paid refuel owning the tank refuses Decant on the main thread with the worker number', () => {
  const h = boot(), { state, systems, facade, sync } = h;
  dockAtHelios(h);
  state.player.cargo.items = { cmdty_fuel_cells: 10 };
  state.fuel.current = 95; state.fuel.max = 100;
  assert.equal(systems.stationServices.enqueuePlayerJob({ type: 'refuel', units: 100, stationId: 'station_helios' }), true);
  pumpSome(state, systems, 50);

  const workerQuote = decantQuote(state);
  assert.equal(workerQuote.ok, false);
  assert.equal(workerQuote.reason, 'pump_owns_tank');
  assert.ok(workerQuote.booked > 0);

  sync(); sync(65);
  assert.equal(facade.stationServices.player.jobs, undefined, 'the unbounded queue did not cross the wire');
  assert.equal(facade.stationServices.player.summary.refuelBooked, workerQuote.booked,
    'the projection carries the worker\'s booked refuel units');

  facade.fuel.current = 95; facade.fuel.max = 100;
  facade.player.cargo.items = { cmdty_fuel_cells: 10 };
  if (facade.ui.docked !== true) facade.ui.docked = true;
  if (facade.ui.dockedStationId !== 'station_helios') facade.ui.dockedStationId = 'station_helios';

  const mainQuote = decantQuote(facade);
  assert.equal(mainQuote.ok, false);
  assert.equal(mainQuote.reason, 'pump_owns_tank');
  assert.equal(mainQuote.booked, workerQuote.booked, 'the dock key refuses on the same booked room');
});

test('with tank room, both quotes pour the same cells after the booked room is taken out', () => {
  const h = boot(), { state, systems, facade, sync } = h;
  dockAtHelios(h);
  state.player.cargo.items = { cmdty_fuel_cells: 10 };
  state.fuel.current = 0; state.fuel.max = 100;
  assert.equal(systems.stationServices.enqueuePlayerJob({ type: 'refuel', units: 40, stationId: 'station_helios' }), true);
  pumpSome(state, systems, 40);

  const workerQuote = decantQuote(state);
  assert.equal(workerQuote.ok, true);
  assert.equal(workerQuote.cells, 2, 'room 100 minus the booked 40 leaves two whole cells');

  // The successful quote names cells, not the booked number — read it from the worker's queue,
  // the same sum the projection's summary carries.
  const workerBooked = state.stationServices.player.jobs
    .filter(job => job && job.type === 'refuel')
    .reduce((n, job) => n + Math.max(0, (Number(job.total) || 0) - (Number(job.applied) || 0)), 0);
  sync(); sync(65);
  assert.equal(facade.stationServices.player.jobs, undefined, 'the unbounded queue did not cross the wire');
  assert.equal(facade.stationServices.player.summary.refuelBooked, workerBooked,
    'the projection carries the worker\'s booked refuel units');

  facade.fuel.current = state.fuel.current; facade.fuel.max = state.fuel.max;
  facade.player.cargo.items = { cmdty_fuel_cells: 10 };
  if (facade.ui.docked !== true) facade.ui.docked = true;
  if (facade.ui.dockedStationId !== 'station_helios') facade.ui.dockedStationId = 'station_helios';

  const mainQuote = decantQuote(facade);
  assert.equal(mainQuote.ok, workerQuote.ok);
  assert.equal(mainQuote.cells, workerQuote.cells, 'the projected booked room caps the pour identically');
  assert.equal(mainQuote.units, workerQuote.units);
  assert.equal(mainQuote.cells, 2, 'an unbooked tank would have poured three cells');
});
