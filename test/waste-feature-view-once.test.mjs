// Towjaw builds its view once per tick; Breakwater Spur rebuilds its view only when something it
// shows changed. Results stay identical: same view contents, fewer builds.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { combat } from '../src/systems/combat.js';
import { physics } from '../src/core/physics.js';
import { ships, makeShipEntitySpec } from '../src/systems/ships.js';
import { cargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { stationServices } from '../src/systems/stationServices.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';
import { traffic } from '../src/systems/traffic.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { TOWJAW } from '../src/features/towjaw/catalog.js';
import { createTowjawRuntime, createTowjawSystem, getActiveTowjawRuntime } from '../src/features/towjaw/runtime.js';
import { createBreakwaterSpurSystem } from '../src/features/breakwaterSpur/runtime.js';
import { createBreakwaterRow } from '../src/features/breakwaterSpur/project.js';
import { getBreakwaterSpurStatus, breakwaterViewStamp } from '../src/features/breakwaterSpur/readModel.js';
import { BREAKWATER_SECTOR_ID, BREAKWATER_SITE_LOCAL } from '../src/features/breakwaterSpur/definition.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';

const DT = 1 / 60;

test('towjaw: the view built for the tick is the one presentation, the step result and the published view share', () => {
  const sim = createSimulation({ seed: 4242, systems: [combat], updateOrder: [] });
  const { state, bus, helpers, registry } = sim;
  state.mode = 'flight'; state.simTime = 9000; state.world.currentSectorId = TOWJAW.sectorId;
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 10000, hullMax: 10000, radius: 8, mass: 24 });
  state.playerId = player.id;
  const runtime = createTowjawRuntime({ state, bus, helpers, registry });
  const system = createTowjawSystem();
  try {
    assert.equal(runtime.start({ encounterId: 'waste-view-once', sectorId: TOWJAW.sectorId, origin: { x: 300, z: 0 }, seed: 4242 }).ok, true);
    system.init(registry.ctx);
    const seen = [];
    runtime.setPresentation({ onEvents(events, view) { seen.push(view); }, destroy() {} });
    for (let i = 0; i < 5; i++) {
      state.tick++; state.simTime += DT;
      const result = system.update(DT, state);
      assert.equal(seen.length, i + 1, 'presentation saw one view for the tick');
      assert.strictEqual(seen[i], result.state, 'presentation and step result share one view');
      assert.strictEqual(state.towjawView, result.state, 'published view is that same object');
      assert.ok(result.state.world, 'the view carries the world observation');
    }
    // A repeat call inside the same tick (calendar or render callback) still publishes a view.
    const again = system.update(DT, state);
    assert.deepEqual(again.commands, []);
    assert.strictEqual(state.towjawView, again.state);
    // A tick that disposes the runtime publishes no view, as before.
    state.world.currentSectorId = "waste-elsewhere";
    state.tick++; state.simTime += DT;
    system.update(DT, state);
    assert.equal(state.towjawView, null);
    assert.equal(getActiveTowjawRuntime(state), null);
  } finally { system.destroy(); runtime.dispose(); sim.dispose(); }
});

test('breakwater: the view stamp changes whenever the status the view shows changes', () => {
  const state = { world: { breakwaterSpur: createBreakwaterRow() } };
  const row = state.world.breakwaterSpur;
  row.charter = 'cooperative';
  row.commission.status = 'paid';
  row.looseLoad = { kind: 'supply', status: 'waiting' };
  row.freight.hauler = { phase: 'approach', purpose: 'supply' };
  const mutations = {
    phase: () => { row.phase = row.phase === 'operating' ? 'degraded' : 'operating'; },
    stage: () => { row.stage = (row.stage + 1) % 4; },
    charter: () => { row.charter = row.charter === 'cooperative' ? 'bonded' : 'cooperative'; },
    surveyDrive: () => { row.surveyed.socket_drive = !row.surveyed.socket_drive; },
    surveyDrum: () => { row.surveyed.socket_drum = !row.surveyed.socket_drum; },
    surveyConsole: () => { row.surveyed.console = !row.surveyed.console; },
    commissionStatus: () => { row.commission.status = row.commission.status === 'paid' ? 'none' : 'paid'; },
    commissionPaidAt: () => { row.commission.paidAt = (row.commission.paidAt || 0) + 1; },
    socketSeat: () => { row.sockets.drive.status = row.sockets.drive.status === 'seated' ? 'empty' : 'seated'; },
    driveStatus: () => { row.cartridges.drive.status = row.cartridges.drive.status === 'seated' ? 'loose' : 'seated'; },
    drumStatus: () => { row.cartridges.drum.status = row.cartridges.drum.status === 'seated' ? 'loose' : 'seated'; },
    driveDamaged: () => { row.cartridges.drive.damaged = !row.cartridges.drive.damaged; },
    driveHull: () => { row.cartridges.drive.hull = (row.cartridges.drive.hull || 0) - 1; },
    drumHull: () => { row.cartridges.drum.hull = (row.cartridges.drum.hull || 0) - 1; },
    driveHullMax: () => { row.cartridges.drive.hullMax = (row.cartridges.drive.hullMax || 0) + 1; },
    stockRepair: () => { row.coop.stock.repair = (row.coop.stock.repair || 0) + 1; },
    stockFuel: () => { row.coop.stock.fuel = (row.coop.stock.fuel || 0) + 1; },
    jobScrap: () => { row.coop.jobs.scrap.status = row.coop.jobs.scrap.status === 'open' ? 'done' : 'open'; },
    jobSupply: () => { row.coop.jobs.supply.status = row.coop.jobs.supply.status === 'open' ? 'done' : 'open'; },
    jobDefend: () => { row.coop.jobs.defend.status = row.coop.jobs.defend.status === 'open' ? 'done' : 'open'; },
    looseKind: () => { row.looseLoad.kind = row.looseLoad.kind === 'supply' ? 'consignment' : 'supply'; },
    looseStatus: () => { row.looseLoad.status = row.looseLoad.status === 'waiting' ? 'delivered' : 'waiting'; },
    haulerPhase: () => { row.freight.hauler.phase = row.freight.hauler.phase === 'approach' ? 'docked' : 'approach'; },
    haulerPurpose: () => { row.freight.hauler.purpose = row.freight.hauler.purpose === 'supply' ? 'defend' : 'supply'; },
    raider: () => { row.raider = row.raider ? null : { id: 1 }; },
    receipt: () => { row.receipts.push({ at: row.receipts.length + 1, kind: 'scrap', text: 'r' + row.receipts.length }); },
    itinerary: () => { row.freight.itinerary.push({ at: row.freight.itinerary.length + 1, text: 'i' }); },
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    const beforeStatus = getBreakwaterSpurStatus(state);
    const beforeStamp = breakwaterViewStamp(row);
    mutate();
    const afterStatus = getBreakwaterSpurStatus(state);
    const afterStamp = breakwaterViewStamp(row);
    let differs = true;
    try { assert.deepEqual(beforeStatus, afterStatus); differs = false; } catch { /* differs */ }
    if (differs) assert.notEqual(beforeStamp, afterStamp, `stamp must move with ${name}`);
    mutate(); // flip back and run once more so both directions are covered
    const back = getBreakwaterSpurStatus(state);
    let backDiffers = true;
    try { assert.deepEqual(afterStatus, back); backDiffers = false; } catch { /* differs */ }
    if (backDiffers) assert.notEqual(afterStamp, breakwaterViewStamp(row), `stamp must move back with ${name}`);
  }
  // Unchanged row, unchanged stamp.
  assert.equal(breakwaterViewStamp(row), breakwaterViewStamp(row));
});

test('breakwater: idle ticks keep the same view object; a real change rebuilds it', async () => {
  const breakwaterSpur = createBreakwaterSpurSystem();
  const sim = createSimulation({
    seed: 42,
    systems: [ships, cargo, economy, stationServices, npcJobsRuntime, traffic, flightV3, combat, physics, breakwaterSpur],
  });
  const s = sim.state;
  try {
    s.mode = 'flight';
    s.world.currentSectorId = BREAKWATER_SECTOR_ID;
    s.settings.gameplay.physicsBackend = 'rapier-dynamic';
    s.ui.docked = false;
    sim.registry.get('ships').newGame();
    const site = sectorLocalToGlobalForSector({ x: BREAKWATER_SITE_LOCAL.x, z: BREAKWATER_SITE_LOCAL.z + 40 }, BREAKWATER_SECTOR_ID);
    const player = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, player: s.player, pos: site, fittings: [] }));
    s.playerId = player.id;
    const owner = sim.registry.get('breakwaterSpur');
    const native = sim.registry.get('physics');
    await native.prepareBackend(s);
    const tick = (n) => { for (let i = 0; i < n; i++) { s.tick++; s.simTime = s.tick * DT; owner.update(DT, s); native.update(DT, s); } };
    tick(3);
    const row = s.world.breakwaterSpur;
    owner._sync(row);
    const view = s.breakwaterSpurView;
    assert.ok(view);
    for (let i = 0; i < 60; i++) owner._sync(row);
    assert.strictEqual(s.breakwaterSpurView, view, '60 idle syncs keep one view object');
    row.surveyed.console = !row.surveyed.console;
    owner._sync(row);
    assert.notStrictEqual(s.breakwaterSpurView, view, 'a changed field rebuilds the view');
    assert.deepEqual(s.breakwaterSpurView, getBreakwaterSpurStatus(s));
    s.breakwaterSpurView = null;
    owner._sync(row);
    assert.ok(s.breakwaterSpurView, 'a cleared view is rebuilt even with an unchanged stamp');
  } finally { sim.dispose(); }
});
