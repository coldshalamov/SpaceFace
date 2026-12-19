// X48 — captured crew/ships transfer exactly once.
// Sequence: surrender (or civilian drive-disable) -> recovery offer -> secure ->
// station custody/dock -> second tick, with a released captive and a recycled
// numeric ship id. Pins: once-only payout across repeat ticks and boundary
// events, a released civilian never re-opens, a stale/recycled body never
// receives custody or annotations meant for the original hull, the custody
// dock offer goes quiet once accepted and delivery settles once, and a
// captured hull rematerializing for the fleet keeps its actual hull, crew,
// damage and subsystems (a stale fleet spec or stale berth body is refused
// instead of overwriting the captured record).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { ensureCombatState } from '../src/combat/runtime.js';
import { SURRENDER_SECURE_REEL_WU, surrenderRecovery } from '../src/systems/surrenderRecovery.js';
import { custodyConsequences } from '../src/systems/custodyConsequences.js';
import { shipjack } from '../src/systems/shipjack.js';
import { admitVessel } from '../src/shipjack/model.js';

function bootHostile() {
  const sim = createSimulation({ seed: 4801, systems: [surrenderRecovery], helpers: {} });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_tethys_junction';
  const station = sim.spawn({
    type: 'station', team: 2, factionId: 'faction_scn', pos: { x: 0, z: 0 }, radius: 90,
    data: { stationId: 'station_custody_test', factionId: 'faction_scn', sectorId: 'sector_tethys_junction', size: 'M' },
  });
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 1200, z: 0 }, hull: 200, hullMax: 200 });
  state.playerId = player.id;
  const hostile = sim.spawn({
    type: 'ship', team: 1, factionId: 'faction_reach', pos: { x: 1240, z: 0 },
    hull: 12, hullMax: 100, mass: 80,
    data: {
      name: 'Reach Cutter', bountyCr: 300,
      ai: { squadId: 'sq_x48', archetype: 'pirate_raider', fsm: 'surrender', passive: true, roe: 'hold_fire' },
      intent: { fire: false, fireGroup: null, moveX: 0, moveZ: 0 },
      combat: { targetId: null, lockTarget: null },
    },
  });
  const events = { option: [], custody: [], credits: [], recoveryLost: [], freight: [], abandoned: [] };
  bus.on('surrender:option', (p) => events.option.push(structuredClone(p)));
  bus.on('law:custodyTransfer', (p) => events.custody.push(structuredClone(p)));
  bus.on('economy:grantCredits', (p) => events.credits.push(structuredClone(p)));
  bus.on('surrender:recoveryLost', (p) => events.recoveryLost.push(structuredClone(p)));
  bus.on('freight:recovery', (p) => events.freight.push(structuredClone(p)));
  bus.on('freight:recoveryAbandoned', (p) => events.abandoned.push(structuredClone(p)));
  return { sim, state, bus, station, player, hostile, events };
}

function attachAndReel(t, target, attachmentId) {
  const combat = ensureCombatState(t.state);
  combat.attachments.byId[attachmentId] = {
    id: attachmentId, defId: 'tether_standard', ownerId: t.player.id, targetId: target.id,
    state: 'active', restLength: SURRENDER_SECURE_REEL_WU,
    lastTension: 0, lastImpulse: 0, physicsHandle: null,
  };
  t.state.player.tether = {
    active: true, targetId: target.id, attachmentId,
    restLength: SURRENDER_SECURE_REEL_WU, strain: 0.1, phase: 'loaded',
  };
  t.bus.emit('tether:latched', { actorId: t.player.id, targetId: target.id, attachmentId });
  t.bus.emit('tether:reel', {
    actorId: t.player.id, targetId: target.id, attachmentId,
    before: SURRENDER_SECURE_REEL_WU + 10, after: SURRENDER_SECURE_REEL_WU,
  });
}

function civilianManifest() {
  return {
    manifestId: 'fm_x48', freighterKey: 'curtain-convoy:hauler:x48', role: 'hauler',
    lines: [{ commodityId: 'cmdty_food', qty: 5 }, { commodityId: 'cmdty_fuel_cells', qty: 3 }],
    totalQty: 8,
  };
}

function bootCivilian() {
  const sim = createSimulation({ seed: 47030, systems: [surrenderRecovery], helpers: {} });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_tethys_junction';
  const station = sim.spawn({
    type: 'station', team: 2, factionId: 'faction_scn', pos: { x: 0, z: 0 }, radius: 90,
    data: { stationId: 'station_custody_test', factionId: 'faction_scn', sectorId: 'sector_tethys_junction', size: 'M' },
  });
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 1200, z: 0 }, vel: { x: 0, z: 0 }, hull: 200, hullMax: 200,
  });
  state.playerId = player.id;
  const raider = sim.spawn({
    type: 'ship', team: 1, factionId: 'faction_reach', pos: { x: 1300, z: 40 },
    data: { ai: { archetype: 'reaver_pirate', passive: false } },
  });
  const freighter = sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_mts', pos: { x: 1240, z: 0 }, vel: { x: 0, z: 0 },
    hull: 52, hullMax: 110, mass: 140,
    data: {
      name: 'MTS Relief Mule', role: 'hauler', trafficRole: 'hauler',
      cargoManifest: civilianManifest(),
      ai: { archetype: 'mule_trader', encounterRole: 'hauler', spawnContext: 'convoy_civilian', fsm: 'travel', passive: true },
      intent: { fire: false, fireGroup: null, moveX: 0, moveZ: 0, boost: false },
      combat: { targetId: null, lockTarget: null },
    },
  });
  freighter.data.predationIdentityKey = `curtain-convoy:hauler:${freighter.id}`;
  freighter.data.freightCustody = {
    status: 'carrier', carrierId: freighter.id,
    carrierIdentityKey: freighter.data.predationIdentityKey,
    encounterId: 'curtain-convoy:47', manifestId: 'fm_x48',
  };
  const events = { option: [], custody: [], credits: [], recoveryLost: [], freight: [], abandoned: [] };
  bus.on('surrender:option', (p) => events.option.push(structuredClone(p)));
  bus.on('law:custodyTransfer', (p) => events.custody.push(structuredClone(p)));
  bus.on('economy:grantCredits', (p) => events.credits.push(structuredClone(p)));
  bus.on('surrender:recoveryLost', (p) => events.recoveryLost.push(structuredClone(p)));
  bus.on('freight:recovery', (p) => events.freight.push(structuredClone(p)));
  bus.on('freight:recoveryAbandoned', (p) => events.abandoned.push(structuredClone(p)));
  return { sim, state, bus, station, player, raider, freighter, events };
}

function installDisabledDrive(t, target) {
  if (!t.state.combat || typeof t.state.combat !== 'object') t.state.combat = {};
  if (!t.state.combat.entities || typeof t.state.combat.entities !== 'object') t.state.combat.entities = {};
  t.state.combat.entities[String(target.id)] = {
    entityId: target.id,
    capabilities: { drive: false, weapon: false },
    subsystems: { subsystem_drive: { id: 'subsystem_drive', destroyed: true, effectiveDisabled: true } },
  };
}

function disableCivilian(t) {
  installDisabledDrive(t, t.freighter);
  t.bus.emit('combat:subsystemDisabled', {
    attackerId: t.raider.id, targetId: t.freighter.id, subsystemId: 'subsystem_drive',
  });
}

test('civilian recovery pays once at the station ring and stays paid on later ticks', () => {
  const t = bootCivilian();
  disableCivilian(t);
  assert.equal(t.events.option.length, 1);
  attachAndReel(t, t.freighter, 'att_x48_civilian');
  assert.equal(t.freighter.data.surrenderRecovery.phase, 'secured');

  t.player.pos.x = 100;
  t.freighter.pos.x = 140;
  t.sim.step();
  assert.equal(t.events.freight.length, 1);
  assert.equal(t.events.freight[0].outcome, 'recovered');
  assert.equal(t.events.credits.length, 1);
  assert.equal(t.events.credits[0].amount, 138);

  // Second ticks, a late release and a sector boundary must not pay or close twice.
  t.sim.runTicks(30);
  t.bus.emit('tether:released', { targetId: t.freighter.id, reason: 'player_release' });
  t.bus.emit('sector:exit', {});
  t.sim.step();
  assert.equal(t.events.freight.length, 1);
  assert.equal(t.events.credits.length, 1);
  assert.equal(t.events.abandoned.length, 0);
});

test('a released civilian captive is not re-claimed by a fresh disable, tow or boundary', () => {
  const t = bootCivilian();
  disableCivilian(t);
  attachAndReel(t, t.freighter, 'att_x48_released');
  t.bus.emit('tether:released', { targetId: t.freighter.id, reason: 'player_release' });
  assert.equal(t.events.abandoned.length, 1);
  assert.equal(t.events.abandoned[0].outcome, 'released');
  assert.equal(t.freighter.data.surrenderRecovery.phase, 'lost');

  // The same live hull driving-disabled again reopens nothing: the retired
  // recovery identity is still bound to this body instance.
  disableCivilian(t);
  assert.equal(t.events.option.length, 1);
  attachAndReel(t, t.freighter, 'att_x48_released');
  t.player.pos.x = 100;
  t.freighter.pos.x = 140;
  t.sim.step();
  t.bus.emit('sector:exit', {});
  assert.equal(t.events.freight.length, 0);
  assert.equal(t.events.credits.length, 0);
  assert.equal(t.events.abandoned.length, 1, 'boundary resolution is once-only');
});

test('a recycled numeric id at the station receives no custody for the original prisoner', () => {
  const t = bootHostile();
  t.bus.emit('combat:surrendered', {
    entityId: t.hostile.id, squadId: 'sq_x48', reason: 'damage-critical',
    factionId: t.hostile.factionId, type: 'ship',
  });
  attachAndReel(t, t.hostile, 'att_x48_stale');
  assert.equal(t.hostile.data.surrenderRecovery.phase, 'secured');

  // A different body now occupies the numeric id (the allocator recycled it
  // after the original was swept between ticks). It carries a copied
  // annotation but not the recovery instance stamp.
  const foreign = {
    ...t.hostile,
    occupantGeneration: (t.hostile.occupantGeneration || 0) + 1,
    pos: { x: 140, z: 0 }, vel: { x: 0, z: 0 },
    data: structuredClone(t.hostile.data),
  };
  t.state.entities.set(t.hostile.id, foreign);
  const listIndex = t.state.entityList.indexOf(t.hostile);
  if (listIndex >= 0) t.state.entityList[listIndex] = foreign;
  t.player.pos.x = 100;

  t.sim.step();
  t.sim.step();
  const record = t.state.surrenderRecovery.records[`surrender:${t.hostile.id}`];
  assert.equal(record.resolved, true);
  assert.equal(record.phase, 'lost');
  assert.equal(t.events.custody.length, 0);
  assert.equal(t.events.credits.length, 0);
  assert.equal(foreign.data.surrenderRecovery.phase, 'secured', 'foreign hull annotation untouched');
});

function makeFakeBus() {
  const handlers = new Map();
  const log = [];
  return {
    handlers, log,
    on(evt, fn) {
      if (!handlers.has(evt)) handlers.set(evt, []);
      handlers.get(evt).push(fn);
    },
    off(evt, fn) {
      const list = handlers.get(evt) || [];
      handlers.set(evt, list.filter((h) => h !== fn));
    },
    emit(evt, payload) {
      log.push({ evt, payload });
      for (const fn of handlers.get(evt) || []) fn(payload);
      return true;
    },
  };
}

test('custody dock offer quiets once accepted and raid delivery settles once', () => {
  const bus = makeFakeBus();
  const state = {
    meta: { seed: 4242 }, simTime: 10, tick: 100, mode: 'flight', playerId: 1,
    player: {}, world: { currentSectorId: 'sector_helios_prime' },
    entities: new Map([[1, { id: 1, type: 'ship', data: {} }]]),
    missions: { active: [] }, lawSecurity: { composed: {} }, ui: {},
  };
  const custody = Object.create(custodyConsequences);
  custody.init({
    state, bus, helpers: { voice: { say() { return true; } } },
    registry: { get() { return null; } },
  });
  const offers = () => bus.log.filter((e) => e.evt === 'mission:offered');

  // Real producer: the raid freight record opens the custody project.
  bus.emit('aftermath:custodyFreight', {
    fingerprint: 'fp-x48', sectorId: 'sector_helios_prime', forPerson: 'the X48 hauler',
    commodityId: 'cmdty_food', manifestId: 'mf-x48', scatteredQty: 10, stationRecoveredQty: 0,
  });
  bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.equal(offers().length, 1);
  assert.equal(offers()[0].payload.cause.fingerprint, 'raid:fp-x48');
  assert.equal(offers()[0].payload.params.qty, 10);

  // Accepting the offer (an active custodyRecovery mission) quiets later docks.
  state.missions.active.push({
    id: 'm-x48', source: 'custodyRecovery', status: 'active',
    destStationId: 'station_helios',
    cause: { fingerprint: 'raid:fp-x48', manifestId: 'mf-x48' },
    params: { cmdtyId: 'cmdty_food', qty: 10 },
  });
  bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.equal(offers().length, 1, 'second dock does not re-offer an accepted recovery');

  const payload = { missionId: 'm-x48', stationId: 'station_helios', commodityId: 'cmdty_food', qty: 10 };
  assert.equal(custody._deliverRecovery(payload), 10);
  assert.equal(custody._deliverRecovery(payload), 0, 'repeat delivery event settles nothing twice');
  const row = state.player.custodyLedger.raidAftermath['raid:fp-x48'];
  assert.equal(row.lines[0].returnedQty, 10);
  assert.deepEqual(row.deliveries, ['m-x48']);
  assert.equal(row.status, 'settled');
  bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.equal(offers().length, 1, 'a settled project is never re-offered');
});

function bootShipjack() {
  const bus = makeFakeBus();
  const state = {
    meta: { seed: 4242 }, simTime: 5, tick: 100, mode: 'flight', playerId: 1,
    world: { currentSectorId: 'sector_helios_prime' },
    player: { ownedShips: [], activeShipIndex: 0 },
    entities: new Map(), entityList: [], ui: {}, combat: { entities: {} },
  };
  const spawned = [];
  const removed = [];
  const restored = [];
  const register = (e) => { state.entities.set(e.id, e); state.entityList.push(e); return e; };
  const unregister = (id) => {
    state.entities.delete(id);
    const i = state.entityList.findIndex((e) => e.id === id);
    if (i >= 0) state.entityList.splice(i, 1);
  };
  const helpers = {
    spawnEntity(spec) {
      const e = {
        id: 1000 + spawned.length, type: spec.type || 'ship', alive: true,
        pos: { ...spec.pos }, vel: { ...(spec.vel || { x: 0, z: 0 }) }, rot: spec.rot || 0, angVel: 0,
        hull: spec.hull, hullMax: spec.hullMax, armorHp: spec.armorHp, armorMax: spec.armorMax,
        shield: spec.shield, shieldMax: spec.shieldMax, cap: spec.cap, capMax: spec.capMax,
        mass: spec.mass || 80, radius: spec.radius || 15,
        data: structuredClone(spec.data || {}), flags: {},
      };
      spawned.push(e);
      return register(e);
    },
    removeEntity(id) { removed.push(id); unregister(id); return true; },
    restoreShipjackSubsystems(payload) { restored.push(structuredClone(payload)); },
  };
  // Mirrors ships.fleetOwnedHull's unique-match rule; configureFleetHull's
  // recompute resets live condition, exactly what spawnFleetVessel must repair.
  const shipsFake = {
    fleetOwnedHull(id) {
      const matches = state.player.ownedShips.filter((s) => s && s.fleetAssignmentId === id);
      return matches.length === 1 ? matches[0] : null;
    },
    configureFleetHull(e) {
      e.hull = e.hullMax; e.armorHp = e.armorMax; e.shield = e.shieldMax; e.cap = e.capMax;
      return true;
    },
  };
  const jack = Object.create(shipjack);
  jack.init({ state, bus, helpers, registry: { get: (n) => (n === 'ships' ? shipsFake : null) } });
  return { bus, state, jack, spawned, removed, restored, register, unregister };
}

function makeCaptured(t, { fittedInstances = {} } = {}) {
  const captured = t.register({
    id: 50, type: 'ship', alive: true, team: 1, factionId: 'faction_reach',
    pos: { x: 300, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    hull: 80, hullMax: 100, mass: 80, radius: 15,
    data: { defId: 'ship_kestrel', name: 'Captured Kestrel' },
  });
  const v = admitVessel(t.state, captured);
  assert.ok(v, 'captured hull admitted to the shipjack registry');
  v.custodian = 'player';
  v.crew = 'crew aboard';
  v.crewSafe = false;
  v.condition = { hull: 0.12 };
  v.location = {
    kind: 'berth', sectorId: 'sector_helios_prime', entityId: null, stationId: 'station_helios',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, at: 5,
  };
  v.parkedBody = {
    hull: 12, armorHp: 3, armorMax: 40, shield: 7, cap: 9, fittings: ['mod_x'],
    subsystems: { subsystem_drive: { health: 5, maxHealth: 45, destroyed: true, effectiveDisabled: true } },
  };
  t.state.player.ownedShips.push({
    defId: 'ship_kestrel', vesselId: v.vesselId, fleetAssignmentId: 'fleet-x48',
    fittings: ['mod_x'], fittedInstances,
  });
  // The captured body berths (is physically removed) before any fleet respawn.
  t.unregister(captured.id);
  return v;
}

function fleetSpec(defId = 'ship_kestrel') {
  return {
    type: 'ship', hull: 100, hullMax: 100, armorHp: 40, armorMax: 40,
    shield: 60, shieldMax: 60, cap: 50, capMax: 50,
    pos: { x: 500, z: 0 }, vel: { x: 1, z: 2 }, rot: 0.3, mass: 80, radius: 15,
    data: { defId },
  };
}

test('spawnFleetVessel rematerializes the actual captured hull, crew and damage exactly once', () => {
  const t = bootShipjack();
  const fitted = { 0: { instanceId: 'inst-x48', defId: 'mod_x', condition: 0.4 } };
  const v = makeCaptured(t, { fittedInstances: fitted });
  const foreign = t.register({
    id: 555, type: 'ship', alive: true, pos: { x: 900, z: 0 }, vel: { x: 0, z: 0 },
    hull: 90, hullMax: 90, data: { name: 'Foreign Hull' },
  });
  const row = { id: 'fleet-x48', _liveId: 555 };

  const e = t.jack.spawnFleetVessel(row, fleetSpec());
  assert.ok(e, 'fleet spawn returns the captured body');
  assert.equal(t.spawned.length, 1);
  assert.equal(row._liveId, e.id);
  assert.equal(t.state.entities.get(555), foreign, 'stale fleet row id never claims the foreign body');
  assert.equal(e.data.vesselId, v.vesselId);
  assert.equal(e.data.shipjackGeneration, v.generation);
  assert.equal(e.hull, 12, 'captured hull damage intact through configure recompute');
  assert.equal(e.armorHp, 3);
  assert.equal(e.shield, 7);
  assert.equal(e.cap, 9);
  assert.equal(v.crew, 'crew aboard');
  assert.equal(e.data.shipjackUncrewed, false, 'crew-aboard capture is not silently uncrewed');
  assert.equal(e.data.fittedInstances, fitted);
  assert.equal(t.restored.length, 1);
  assert.equal(t.restored[0].subsystems.subsystem_drive.health, 5);
  assert.equal(t.restored[0].subsystems.subsystem_drive.destroyed, true);

  assert.equal(t.jack.spawnFleetVessel(row, fleetSpec()), null, 'second spawn while live refuses');
  assert.equal(t.spawned.length, 1);

  // A stale fleet spec naming a different hull def must not spawn a wrong hull
  // wearing the captured vessel's identity and damage.
  t.unregister(e.id);
  v.location.kind = 'berth';
  v.location.entityId = null;
  row._liveId = 555;
  assert.equal(t.jack.spawnFleetVessel(row, fleetSpec('ship_wasp')), null);
  assert.equal(t.spawned.length, 1);
});

test('berthAt refuses a stale body id instead of snapshotting and deleting a foreign hull', () => {
  const t = bootShipjack();
  const v = makeCaptured(t);
  t.register({
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    hull: 100, hullMax: 100, data: {},
  });
  t.register({
    id: 701, type: 'station', alive: true, pos: { x: 0, z: 0 }, radius: 90,
    data: { stationId: 'station_helios' },
  });
  const foreign = t.register({
    id: 700, type: 'ship', alive: true, pos: { x: 10, z: 0 }, vel: { x: 0, z: 0 },
    hull: 77, hullMax: 100, armorHp: 40, armorMax: 40, shield: 0, cap: 0,
    data: { vesselId: 'vessel:foreign', shipjackGeneration: 'vessel:foreign:1', fittings: [] },
  });
  v.location.kind = 'field';
  v.location.entityId = 700;

  t.jack.berthAt('station_helios');
  assert.equal(t.state.entities.get(700), foreign, 'foreign hull survives the stale berth');
  assert.ok(!t.removed.includes(700));
  assert.equal(v.parkedBody.hull, 12, 'captured damage not overwritten by the foreign hull');
  assert.equal(v.location.kind, 'field');

  // The real captured body at the same cradle berths normally.
  t.register({
    id: 702, type: 'ship', alive: true, pos: { x: 20, z: 0 }, vel: { x: 0, z: 0 },
    hull: 12, hullMax: 100, armorHp: 3, armorMax: 40, shield: 7, cap: 9,
    data: { vesselId: v.vesselId, shipjackGeneration: v.generation, fittings: ['mod_x'] },
  });
  v.location.entityId = 702;
  t.jack.berthAt('station_helios');
  assert.ok(t.removed.includes(702));
  assert.equal(v.location.kind, 'berth');
  assert.equal(v.location.stationId, 'station_helios');
});

test('sector entry rebinds the saved hull without letting a stale body rewrite its generation', () => {
  const t = bootShipjack();
  const v = makeCaptured(t, {});
  const generation = v.generation;
  for (const id of [720, 721]) {
    t.register({ ...fleetSpec(), id, alive: true, data: {
      vesselId: v.vesselId, shipjackGeneration: id === 720 ? generation : 'old',
    } });
  }
  t.jack.enterSector();
  assert.equal(v.generation, generation);
  assert.equal(v.location.entityId, 720);
});
