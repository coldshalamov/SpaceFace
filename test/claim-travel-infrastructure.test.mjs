import test from 'node:test';
import assert from 'node:assert/strict';

import { BODY_MODULE_BY_ID, BODY_SPECIALIZATION_BY_ID } from '../src/data/claimableBodies.js';
import {
  claims as claimsBase,
  CLAIM_TRAVEL_INFRASTRUCTURE_SCHEMA,
} from '../src/systems/claims.js';
import {
  travelLanes as travelLanesBase,
  buildManufacturedLaneGeometry,
  resolveLaneSegmentInto,
} from '../src/systems/travelLanes.js';
import { traffic as trafficBase } from '../src/systems/traffic.js';
import { addCargo } from '../src/systems/cargo.js';
import {
  applyConfirmedBaseInvestment,
  describeBaseBuildAction,
  describeBaseInvestmentConfirm,
} from '../src/ui/screens/base.js';
import {
  buildClaimOwnershipMarkers,
  buildSystemModel,
  describeClaimMapMarker,
  resolveCourseTarget,
} from '../src/ui/chart/chartScreen.js';
import { resolveTravelCeiling } from '../src/core/flight/propulsionKernel.js';
import { resolvePropulsionProfile } from '../src/core/flight/propulsionCatalog.js';
import {
  buildStepSpatialQuery,
  hasStepSpatialQuery,
  syncStepSpatialQuery,
} from '../src/core/spatialQuery.js';
import { sectorGlobalOrigin } from '../src/data/sectorCoordinates.js';

const SECTOR_ID = 'sector_io_reach';
const STATION_ID = 'station_io_harbor';
const SECTOR_ORIGIN = sectorGlobalOrigin(SECTOR_ID);

function makeBus() {
  const handlers = new Map();
  const events = [];
  return {
    events,
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
    },
    emit(name, payload) {
      events.push({ name, payload });
      for (const fn of handlers.get(name) || []) fn(payload);
    },
    of(name) { return events.filter((event) => event.name === name); },
  };
}

function makeStation() {
  return {
    id: 90,
    type: 'station',
    alive: true,
    collides: true,
    pos: { x: SECTOR_ORIGIN.x + 2200, z: SECTOR_ORIGIN.z },
    radius: 50,
    data: { stationId: STATION_ID, name: 'Io Harbor', sectorId: SECTOR_ID },
  };
}

function makeState() {
  const station = makeStation();
  return {
    simTime: 100,
    tick: 1,
    mode: 'flight',
    meta: { seed: 47 },
    playerId: 1,
    player: {
      credits: 200000,
      heat: 0,
      researchedNodes: ['tech_outpost_charter', 'tech_deep_core_mining', 'tech_graviton_drives'],
      cargo: {
        items: {},
        usedVolume: 0,
        usedMass: 0,
        capVolume: 500,
        capMass: 500,
      },
      ownedShips: [],
    },
    world: { currentSectorId: SECTOR_ID },
    claims: null,
    entities: new Map([[station.id, station]]),
    entityList: [station],
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      dockStations: [station],
      stations: [station],
      byStationId: new Map([[STATION_ID, station]]),
    },
  };
}

function bootClaims() {
  const state = makeState();
  const bus = makeBus();
  bus.on('economy:chargeCredits', ({ amount }) => {
    state.player.credits -= Math.max(0, Number(amount) || 0);
  });
  const registry = { get: () => null };
  const sys = Object.create(claimsBase);
  sys.init({ state, bus, helpers: {}, registry });
  const poi = {
    id: 'poi_claim_pallas',
    name: 'Pallas Industrial Moon',
    size: 'M',
    pos: { x: SECTOR_ORIGIN.x, z: SECTOR_ORIGIN.z },
  };
  assert.equal(sys.claim(poi), true);
  const body = state.claims.bodies[0];
  assert.equal(sys.buildModule(body.id, 'mod_refinery'), true);
  assert.equal(sys.specialize(body.id, 'spec_refinery'), true);
  return { state, bus, sys, body, station: state.entityIndex.dockStations[0] };
}

function loadSlingMaterials(state) {
  state.player.cargo.items = {
    cmdty_alloys: 12,
    cmdty_comp_circuitry: 6,
    cmdty_fuel_cells: 4,
  };
  state.player.cargo.usedVolume = 30;
  state.player.cargo.usedMass = 30;
}

function addStaticObstacle(harness, id, x, z, radius = 24) {
  const obstacle = {
    id,
    type: 'asteroid',
    alive: true,
    collides: true,
    pos: { x, z },
    radius,
    data: {},
  };
  harness.state.entities.set(id, obstacle);
  harness.state.entityList.push(obstacle);
  return obstacle;
}

function bootActiveInfrastructure() {
  const harness = bootClaims();
  loadSlingMaterials(harness.state);
  assert.equal(harness.sys.buildModule(harness.body.id, 'mod_throughline_sling'), true);
  harness.state.simTime = harness.body.infrastructure.alignUntil;
  harness.sys.update(0, harness.state);
  assert.equal(harness.body.infrastructure.operational, true);
  return harness;
}

function validTravelInfrastructureRaw(overrides = {}) {
  return {
    from: { x: 0, z: 0 },
    to: { x: 800, z: 0 },
    support: { x: 400, z: 80 },
    stationId: STATION_ID,
    stage: 'aligning',
    ...overrides,
  };
}

test('_normalizeTravelInfrastructure keeps only a sling with a complete from/to/support record', () => {
  const raw = validTravelInfrastructureRaw();
  const withoutModule = { id: 'claim_1', name: 'Pallas', sectorId: SECTOR_ID, modules: ['mod_depot'] };
  assert.equal(claimsBase._normalizeTravelInfrastructure(raw, withoutModule), null);

  const withSling = { id: 'claim_1', name: 'Pallas', sectorId: SECTOR_ID, modules: ['mod_throughline_sling'] };
  assert.equal(claimsBase._normalizeTravelInfrastructure({ ...raw, from: null }, withSling), null);
  assert.equal(claimsBase._normalizeTravelInfrastructure({ ...raw, to: { x: NaN, z: 0 } }, withSling), null);
  assert.equal(claimsBase._normalizeTravelInfrastructure({ ...raw, support: undefined }, withSling), null);

  const aligning = claimsBase._normalizeTravelInfrastructure(raw, withSling);
  assert.equal(aligning.schema, CLAIM_TRAVEL_INFRASTRUCTURE_SCHEMA);
  assert.equal(aligning.stage, 'aligning');

  const active = claimsBase._normalizeTravelInfrastructure(validTravelInfrastructureRaw({ stage: 'active' }), withSling);
  assert.equal(active.schema, CLAIM_TRAVEL_INFRASTRUCTURE_SCHEMA);
  assert.equal(active.stage, 'active');
});

test('Throughline Sling is a material-built Industrial Refinery route, not a credit-only teleport', () => {
  const def = BODY_MODULE_BY_ID.get('mod_throughline_sling');
  assert.ok(def, 'Throughline Sling module is registered');
  assert.equal(def.effect, 'travel_sling');
  assert.equal(def.requiresSpec, 'spec_refinery');
  assert.deepEqual(def.materials, {
    cmdty_alloys: 12,
    cmdty_comp_circuitry: 6,
    cmdty_fuel_cells: 4,
  });
  assert.equal(typeof claimsBase.activeTravelInfrastructure, 'function');

  const h = bootClaims();
  const blocked = describeBaseBuildAction(def, h.state.player, h.body);
  assert.equal(blocked.state, 'materials');
  assert.equal(blocked.disabled, true);
  const creditsBefore = h.state.player.credits;
  assert.equal(h.sys.buildModule(h.body.id, def.id), false, 'missing materials fail before spend');
  assert.equal(h.state.player.credits, creditsBefore);

  loadSlingMaterials(h.state);
  h.body.spec.status = 'cold';
  assert.equal(describeBaseBuildAction(def, h.state.player, h.body).state, 'requires');
  assert.equal(h.sys.buildModule(h.body.id, def.id), false, 'a cold industrial claim cannot fabricate the route');
  assert.equal(h.state.player.credits, creditsBefore);
  assert.equal(h.state.player.cargo.items.cmdty_alloys, 12);
  h.body.spec.status = 'active';
  assert.equal(describeBaseBuildAction(def, h.state.player, h.body).state, 'available');
  assert.equal(h.sys.buildModule(h.body.id, def.id), true);
  assert.deepEqual(h.state.player.cargo.items, {}, 'exact fabrication recipe is consumed');
  assert.equal(h.state.player.credits, creditsBefore - def.cost);
  assert.equal(h.body.infrastructure.schema, CLAIM_TRAVEL_INFRASTRUCTURE_SCHEMA);
  assert.equal(h.body.infrastructure.stationId, STATION_ID);
  assert.equal(h.body.infrastructure.stage, 'aligning');
  assert.equal(h.body.infrastructure.operational, false);
  assert.ok(h.body.infrastructure.distanceWU > 1000, 'a real route, not a decorative ring offset');
  assert.deepEqual(h.body.infrastructure.fabricationReceipt.materials, def.materials);
  assert.equal(h.body.infrastructure.fabricationReceipt.costCr, def.cost);
  assert.equal(h.sys.buildModule(h.body.id, def.id), false, 'construction is idempotent');
  assert.equal(h.state.player.credits, creditsBefore - def.cost, 'retry spends nothing');

  h.state.simTime = h.body.infrastructure.alignUntil - 0.01;
  h.sys.update(0, h.state);
  assert.equal(h.body.infrastructure.stage, 'aligning');
  h.state.simTime = h.body.infrastructure.alignUntil;
  h.sys.update(0, h.state);
  assert.equal(h.body.infrastructure.stage, 'active');
  assert.equal(h.body.infrastructure.operational, true);
  assert.equal(h.bus.of('claim:infrastructureActive').length, 1);
  assert.equal(h.sys.activeTravelInfrastructure(SECTOR_ID).length, 1);
  assert.equal(h.sys.travelInfrastructureHooks(SECTOR_ID)[0].stationId, STATION_ID);
});

test('Throughline surveys the whole physical tube and never spends into an obstructed route', () => {
  const alternate = bootClaims();
  const midpointX = (alternate.body.x + alternate.station.pos.x) * 0.5;
  addStaticObstacle(alternate, 300, midpointX, alternate.body.z);
  loadSlingMaterials(alternate.state);
  assert.equal(alternate.sys.buildModule(alternate.body.id, 'mod_throughline_sling'), true,
    'a bounded clear lateral route remains buildable');
  assert.equal(alternate.body.infrastructure.from.z - alternate.body.z, 280);
  assert.equal(alternate.body.infrastructure.to.z - alternate.station.pos.z, 280,
    'both endpoints share the surveyed clear corridor instead of crossing back through the obstacle');

  const blocked = bootClaims();
  for (const [index, lateral] of [0, 160, -160, 280, -280].entries()) {
    addStaticObstacle(blocked, 400 + index, midpointX, blocked.body.z + lateral);
  }
  loadSlingMaterials(blocked.state);
  const creditsBefore = blocked.state.player.credits;
  const materialsBefore = { ...blocked.state.player.cargo.items };
  assert.equal(blocked.sys.buildModule(blocked.body.id, 'mod_throughline_sling'), false);
  assert.equal(blocked.state.player.credits, creditsBefore, 'failed course validation charges no credits');
  assert.deepEqual(blocked.state.player.cargo.items, materialsBefore, 'failed course validation consumes no materials');
  assert.equal(blocked.body.modules.includes('mod_throughline_sling'), false);
  assert.equal(blocked.body.infrastructure, undefined);
  assert.match(blocked.bus.of('toast').at(-1).payload.text, /No clear Throughline corridor/);
});

test('Throughline fabrication only spends loose cargo and leaves a sealed manifest aboard', () => {
  const h = bootClaims();
  const module = BODY_MODULE_BY_ID.get('mod_throughline_sling');
  for (const [id, qty] of Object.entries(module.materials)) {
    assert.equal(addCargo(h.state, id, qty), qty);
  }
  h.state.missions = { active: [{
    id: 'alloy-run', status: 'active', preloadedCargo: true,
    params: { cmdtyId: 'cmdty_alloys', qty: 6 },
  }] };
  const credits = h.state.player.credits;
  const cargo = structuredClone(h.state.player.cargo);
  const charges = h.bus.of('economy:chargeCredits').length;

  assert.equal(h.sys.buildModule(h.body.id, module.id), false);
  assert.equal(h.state.player.credits, credits);
  assert.deepEqual(h.state.player.cargo, cargo);
  assert.equal(h.body.modules.includes(module.id), false);
  assert.equal(h.body.infrastructure, undefined);
  assert.equal(h.bus.of('economy:chargeCredits').length, charges);

  assert.equal(addCargo(h.state, 'cmdty_alloys', 6), 6);
  assert.equal(h.sys.buildModule(h.body.id, module.id), true);
  assert.deepEqual(h.state.player.cargo.items, { cmdty_alloys: 6 });
  assert.equal(h.state.player.credits, credits - module.cost);
  assert.equal(h.body.infrastructure.stage, 'aligning');
  assert.equal(h.sys.buildModule(h.body.id, module.id), false);
  assert.equal(h.bus.of('economy:chargeCredits').length, charges + 1);
  assert.equal(h.state.player.cargo.items.cmdty_alloys, 6);
});

test('a close endpoint pair is refused before any ring is built (NXI-142)', () => {
  // Station moved inside the minimum route window — the throughline must refuse up front
  // rather than fabricate a ring whose corridor runs through the station hull.
  const h = bootClaims();
  const nearX = h.body.x + 400; // < SLING_MIN_ROUTE_WU (520)
  h.station.pos.x = nearX;
  h.station.pos.z = h.body.z;
  loadSlingMaterials(h.state);
  const creditsBefore = h.state.player.credits;
  const materialsBefore = { ...h.state.player.cargo.items };
  assert.equal(h.sys.buildModule(h.body.id, 'mod_throughline_sling'), false,
    'a close endpoint pair must be refused');
  assert.equal(h.body.infrastructure, undefined, 'no ring is built through the station hull');
  assert.equal(h.state.player.credits, creditsBefore, 'refusal charges no credits');
  assert.deepEqual(h.state.player.cargo.items, materialsBefore, 'refusal consumes no materials');
  assert.match(h.bus.of('toast').at(-1).payload.text, /too close for a safe acceleration corridor/);
});

test('claim construction and commissioning stay behind an explicit player confirmation', async () => {
  const module = BODY_MODULE_BY_ID.get('mod_throughline_sling');
  const specialization = BODY_SPECIALIZATION_BY_ID.get('spec_refinery');
  const player = {
    credits: 20_000,
    cargo: {
      items: {
        cmdty_alloys: 12,
        cmdty_comp_circuitry: 6,
        cmdty_fuel_cells: 4,
      },
    },
  };
  const body = { name: 'Pallas Industrial Moon', spec: null };
  const buildConfirm = describeBaseInvestmentConfirm(module, player, body);
  assert.equal(buildConfirm.title, 'Build Throughline Sling?');
  assert.equal(buildConfirm.confirmLabel, 'Build');
  assert.match(buildConfirm.body, /Cost: 18,000 CR\./);
  // Materials read by their commodity names (src/data/commodities.js), not the id stems.
  assert.match(buildConfirm.body, /Uses 12 Composite Alloys, 6 Circuitry, 4 Fuel Cells from your hold\./);
  assert.match(buildConfirm.body, /Adds Throughline Sling to Pallas Industrial Moon/);
  assert.equal(buildConfirm.danger, true, 'a route consuming 90% of available credits is danger');

  let ownerCalls = 0;
  const cancelled = await applyConfirmedBaseInvestment(
    buildConfirm,
    () => { ownerCalls++; return true; },
    async () => false,
  );
  assert.equal(cancelled, false);
  assert.equal(ownerCalls, 0, 'cancel cannot reach the claims owner or consume resources');

  const accepted = await applyConfirmedBaseInvestment(
    buildConfirm,
    () => { ownerCalls++; return true; },
    async (options) => options === buildConfirm,
  );
  assert.equal(accepted, true);
  assert.equal(ownerCalls, 1, 'accept reaches the claims owner exactly once');

  const commissionConfirm = describeBaseInvestmentConfirm(
    specialization,
    { credits: 100_000 },
    body,
    { kind: 'specialization' },
  );
  assert.equal(commissionConfirm.title, 'Commission Industrial Refinery?');
  assert.equal(commissionConfirm.confirmLabel, 'Commission');
  assert.match(commissionConfirm.body, /Sets Pallas Industrial Moon to Industrial Refinery/);
});

test('Throughline identity, placement and active stage survive save/Continue exactly', () => {
  const first = bootActiveInfrastructure();
  const expected = JSON.parse(JSON.stringify(first.body.infrastructure));
  const snapshot = first.sys.serialize();

  const state = makeState();
  const bus = makeBus();
  const restored = Object.create(claimsBase);
  restored.init({ state, bus, helpers: {}, registry: { get: () => null } });
  restored.deserialize(snapshot);
  const body = state.claims.bodies[0];
  assert.deepEqual(body.infrastructure, expected);
  assert.equal(restored.activeTravelInfrastructure(SECTOR_ID).length, 1);
  const marker = describeClaimMapMarker(body, restored.ledger(body.id));
  assert.equal(marker.infrastructure.id, expected.id);
  assert.match(marker.statusLine, /Throughline online/);
  assert.match(marker.statusLine, /Io Harbor/);
  const ownership = buildClaimOwnershipMarkers(state, SECTOR_ID, restored);
  assert.equal(ownership.length, 3, 'claim, acceleration ring and nav relay are all Atlas-visible');
  const ring = ownership.find((entry) => entry.infrastructure && entry.infrastructure.part === 'ring');
  assert.ok(ring);
  assert.deepEqual(ring.travelRoute.from, expected.from);
  assert.deepEqual(ring.travelRoute.support, expected.support);
  assert.deepEqual(ring.travelRoute.to, expected.to);
  assert.equal(ring.travelRoute.lineStyle, 'solid');
  const systemRoute = buildSystemModel(state, SECTOR_ID, { claimsSystem: restored }).ownership
    .find((entry) => entry.infrastructure && entry.infrastructure.part === 'ring').travelRoute;
  assert.deepEqual(systemRoute.drawFrom, {
    x: expected.from.x - SECTOR_ORIGIN.x,
    z: expected.from.z - SECTOR_ORIGIN.z,
  }, 'the SYSTEM draw path projects the saved global route into the sector-local frame');
  const course = resolveCourseTarget(ring);
  assert.deepEqual(course.pos, expected.from, 'the Atlas course resolves the same saved physical ring');

  body.spec.status = 'cold';
  restored.update(0, state);
  assert.equal(body.infrastructure.operational, false, 'existing site status disables only the boost');
  body.spec.status = 'active';
  restored.update(0, state);
  assert.equal(body.infrastructure.operational, true, 'existing recovery path restores the route');
});

test('Travel Burn gains only inside the active physical corridor and structures admit once', () => {
  const h = bootActiveInfrastructure();
  const infrastructure = h.body.infrastructure;
  const geometry = buildManufacturedLaneGeometry(infrastructure);
  const midpoint = geometry.segments[0].midpoint;
  const playerEntity = {
    id: 1,
    type: 'ship',
    alive: true,
    pos: { x: midpoint.x, z: midpoint.z },
    vel: { x: 19, z: -4 },
    rot: 0,
    mass: 1000,
    inertia: 1000,
    propulsion: { id: 'drive_reaction_m' },
    data: {},
  };
  h.state.entities.set(1, playerEntity);
  h.state.entityList.push(playerEntity);
  h.state.playerId = 1;
  h.state.input = { travelDrive: { state: 'engaged', cap: 0 } };
  const spawned = [];
  let nextId = 500;
  const travel = Object.create(travelLanesBase);
  travel.init({
    state: h.state,
    bus: h.bus,
    helpers: {
      spawnEntity(spec) {
        const entity = { id: nextId++, alive: true, ...spec, pos: { ...spec.pos } };
        h.state.entities.set(entity.id, entity);
        h.state.entityList.push(entity);
        spawned.push(entity);
        return entity;
      },
    },
    registry: { get: (name) => name === 'claims' ? h.sys : null },
  });
  const base = resolveTravelCeiling(resolvePropulsionProfile(playerEntity, h.state));
  const baselineRouteSeconds = infrastructure.distanceWU / base;
  const throughlineRouteSeconds = infrastructure.distanceWU / (base * infrastructure.ceilingMult);
  assert.equal(baselineRouteSeconds / throughlineRouteSeconds, infrastructure.ceilingMult);
  assert.ok(throughlineRouteSeconds < baselineRouteSeconds, 'the saved route has a measured traversal gain');
  const originalPos = { ...playerEntity.pos };
  const originalVel = { ...playerEntity.vel };
  travel.update(1 / 60, h.state);
  travel.update(1 / 60, h.state);
  travel.update(1 / 60, h.state);
  assert.equal(h.state.input.travelDrive.ceiling, base * infrastructure.ceilingMult);
  assert.equal(h.state.input.travelDrive.rampMult, infrastructure.rampMult);
  assert.equal(h.state.travelLanes.manufactured, true);
  assert.equal(h.state.travelLanes.infrastructureOperational, true);
  assert.deepEqual(playerEntity.pos, originalPos, 'lane never moves the player');
  assert.deepEqual(playerEntity.vel, originalVel, 'lane never writes player velocity');
  const structures = spawned.filter((entity) => entity.data && entity.data.claimTravelInfrastructureId === infrastructure.id);
  assert.equal(structures.length, 2, 'one ring and one relay, with no repeated admission');
  assert.deepEqual(structures.map((entity) => entity.data.placeId).sort(), ['place_gate_jump_ring', 'place_nav_buoy']);
  assert.ok(structures.every((entity) => entity.collides === true), 'manufactured structures are solid world bodies');
  assert.ok(structures.every((entity) => entity.flags && entity.flags.invuln === true), 'damage policy is inherited claim status, not local hull attrition');

  const fixScratch = {};
  assert.strictEqual(resolveLaneSegmentInto(geometry, midpoint, fixScratch), fixScratch);
  assert.equal(fixScratch.inLane, true);
  playerEntity.pos.x = midpoint.x - geometry.axis.z * (geometry.radiusWU + 1);
  playerEntity.pos.z = midpoint.z + geometry.axis.x * (geometry.radiusWU + 1);
  travel.update(1 / 60, h.state);
  assert.equal(h.state.input.travelDrive.ceiling, base, 'leaving the tube restores the unmodified drive');
  assert.equal(h.state.input.travelDrive.rampMult, 1);
});

test('one existing ambient hauler physically flies the same route under normal NPC intent', () => {
  const h = bootActiveInfrastructure();
  const hauler = {
    id: 200,
    type: 'ship',
    alive: true,
    pos: { x: h.station.pos.x, z: h.station.pos.z },
    vel: { x: 7, z: 3 },
    rot: 0,
    data: { worldRecordId: 'traffic:io:200' },
  };
  h.state.entities.set(hauler.id, hauler);
  h.state.entityList.push(hauler);
  h.state.traffic = {
    freighters: [{ id: hauler.id, role: 'hauler', targetId: h.station.id, waitT: 0, nextTradeT: 10 }],
    appliedArrivalIds: [],
    appliedLossIds: [],
    rngSeed: 1,
  };
  const traffic = Object.create(trafficBase);
  traffic.init({
    state: h.state,
    bus: h.bus,
    helpers: {},
    registry: { get: (name) => name === 'claims' ? h.sys : null },
  });
  assert.equal(traffic._applyClaimTravelHooks(SECTOR_ID), 1);
  const rec = h.state.traffic.freighters[0];
  assert.equal(rec.claimTravelRoute.hookId, h.body.infrastructure.id);
  const posBefore = { ...hauler.pos };
  const velBefore = { ...hauler.vel };
  traffic.update(1 / 60, h.state);
  assert.equal(hauler.data.intent.moveZ, 1);
  assert.equal(hauler.data.intent.boost, true);
  assert.deepEqual(hauler.pos, posBefore, 'traffic supplies thrust intent, not position');
  assert.deepEqual(hauler.vel, velBefore, 'traffic supplies thrust intent, not velocity');

  h.body.spec.status = 'cold';
  h.sys.update(0, h.state);
  assert.equal(rec.claimTravelRoute, undefined, 'cold-site status event releases the ambient hull');
  assert.equal(hauler.data.claimTravelTrafficHookId, undefined);
});

// Q02 (SIM-13a): travel hardpoint/corridor clearance reads the published step grid
// (guarded by _travelInfrastructureIndexCovers) instead of the legacy spatial hash.
// Drives the real claims consumer (_travelInfrastructurePointClear /
// _travelInfrastructureCorridorClear) cold vs published at identical geometry:
// a blocker overlapping the corridor only by its rim, a passing ship, an exempt
// station, and an uncovered static (collides undefined, so it stays on the
// _travelInfrastructureStaticsUncovered path).
test('published grid: travel clearance agrees with the unindexed route at the rim boundary', () => {
  const harness = bootClaims();
  const { state, sys } = harness;
  const body = harness.body;
  const station = harness.station;
  const ox = SECTOR_ORIGIN.x;
  const oz = SECTOR_ORIGIN.z;
  const from = { x: ox, z: oz };
  const to = { x: ox + 800, z: oz };
  const mid = { x: ox + 400, z: oz };
  const corridorRadiusWU = 120;

  // Real roster first, index covering every member, then publish.
  station._physicsPartition = 1;
  station.pos.x = mid.x;
  station.pos.z = mid.z;
  const rimBlocker = addStaticObstacle(harness, 701, mid.x, oz + corridorRadiusWU + 24, 24);
  rimBlocker._physicsPartition = 1;
  const passingShip = {
    id: 702,
    type: 'ship',
    alive: true,
    collides: true,
    _physicsPartition: 1,
    radius: 12,
    pos: { x: mid.x, z: mid.z },
    vel: { x: 0, z: 0 },
    data: {},
  };
  state.entities.set(passingShip.id, passingShip);
  state.entityList.push(passingShip);
  const uncoveredStatic = addStaticObstacle(harness, 703, mid.x, oz + 10000, 20);
  uncoveredStatic.collides = undefined;

  state.entityIndex.ready = true;
  state.entityIndex.version = 3;
  state.entityIndex.spatialStaticVersion = 1;
  state.entityIndex.spatialStatics = [];
  state.entityIndex._indexedIds = new Set(state.entities.keys());
  const rosterRef = state.entityList;
  const rosterIds = state.entityList.map((row) => row.id);
  assert.equal(sys._travelInfrastructureIndexCovers(), true, 'index provably covers the roster');
  assert.ok(sys._travelInfrastructureStaticsUncovered().includes(uncoveredStatic),
    'collides-undefined static is in the uncovered domain');
  assert.equal(sys._travelInfrastructureStaticsUncovered().includes(rimBlocker), false,
    'collides-truthy partitioned blocker is grid-covered, not uncovered');

  const decide = (pointPos = mid) => ({
    point: sys._travelInfrastructurePointClear(pointPos, body, station),
    corridor: sys._travelInfrastructureCorridorClear(from, to, corridorRadiusWU, body, station),
  });
  // Cold decision first (tick bump unpublishes the grid, so the explicit
  // entityList fallback runs), then publish with the same roster in place and
  // require the identical point/corridor decisions on the published grid.
  const assertPublishedAgrees = (label, pointPos = mid) => {
    state.tick += 1;
    assert.equal(hasStepSpatialQuery(state), false, `${label}: no published grid on the unindexed route`);
    const cold = decide(pointPos);
    buildStepSpatialQuery(state);
    assert.equal(hasStepSpatialQuery(state), true, `${label}: grid published after the real roster is in place`);
    assert.equal(sys._travelInfrastructureIndexCovers(), true, `${label}: index-covers guard holds`);
    const published = decide(pointPos);
    assert.deepEqual(published, cold, `${label}: published point/corridor decisions agree with the unindexed route`);
    assert.equal(state.entityList, rosterRef, `${label}: borrowed roster array is never replaced`);
    assert.deepEqual(state.entityList.map((row) => row.id), rosterIds,
      `${label}: borrowed roster is never mutated or reordered by the gather`);
    return published;
  };

  // Exact rim: blocker centre is corridorRadius+radius from the segment and
  // 72+radius from rimPoint. Strict-< predicates clear both; exempt station
  // and passing ship sit on the segment/midpoint without blocking.
  const rimPoint = { x: mid.x, z: oz + 48 };
  assert.deepEqual(assertPublishedAgrees('exact corridor rim'), { point: true, corridor: true });
  assert.deepEqual(assertPublishedAgrees('exact point rim', rimPoint), { point: true, corridor: true });
  assert.equal(sys._travelInfrastructureCorridorClear(from, to, corridorRadiusWU, body, station), true);
  assert.ok(sys._infraCorridorScratch.includes(rimBlocker),
    'published corridor gather enumerated the rim blocker from the grid scratch');
  assert.ok(sys._infraCorridorScratch.includes(station),
    'published corridor gather enumerated the exempt station, rejected by the exact predicate');
  assert.equal(sys._travelInfrastructurePointClear(mid, body, station), true);
  assert.ok(sys._infraPointScratch.includes(station) && sys._infraPointScratch.includes(passingShip),
    'published point gather enumerated the exempt station and passing ship, both rejected by the exact predicate');

  // Same-step motion: 1 WU inside both rims, synced before the consumer runs.
  rimBlocker.pos.z -= 1;
  syncStepSpatialQuery(state, 1 / 60);
  assert.equal(hasStepSpatialQuery(state), true, 'still published in the same step after motion');
  assert.equal(sys._travelInfrastructureCorridorClear(from, to, corridorRadiusWU, body, station), false,
    'blocker 1 WU inside the corridor rim blocks on the published grid');
  assert.equal(sys._travelInfrastructurePointClear(rimPoint, body, station), false,
    'blocker 1 WU inside the point rim blocks on the published grid');
  assert.deepEqual(assertPublishedAgrees('1 WU inside both rims', rimPoint), { point: false, corridor: false });

  // Uncovered static on the segment blocks the corridor (and a point on it),
  // with the rim blocker parked far away.
  rimBlocker.pos.z = oz + 10000;
  uncoveredStatic.pos.x = ox + 200;
  uncoveredStatic.pos.z = oz;
  assert.deepEqual(assertPublishedAgrees('uncovered static on the segment'), { point: true, corridor: false });
  assert.deepEqual(
    assertPublishedAgrees('point on the uncovered static', { x: ox + 200, z: oz }),
    { point: false, corridor: false },
  );

  // Blockers clear again: exempt station and passing ship alone never block.
  uncoveredStatic.pos.z = oz + 10000;
  assert.deepEqual(assertPublishedAgrees('blockers clear'), { point: true, corridor: true });

  // Post-physics snap, no caller sync: rockCore's flail solve
  // (_tickFlail) writes a link's pos directly after physics' syncStepSpatialQuery
  // and before claims runs, far past the grid's displacement pad. The rim
  // blocker is binned at oz+10000 by the rebuild above; this direct write lands
  // it 1 WU inside the point rim at the midpoint (72+24-1=95 from mid) and well
  // inside the corridor rim (95 < 120+24), with no rebuild/sync in between.
  // The published branches must refit live poses themselves: the snapped row is
  // beyond one 160 cell from its bin, so it goes exceptional and is always
  // scanned. Without the refit it sits outside the padded query box and the
  // corridor would read clear. Cold control is the tick-bumped entityList walk
  // on the identical geometry, taken after the published decision.
  rimBlocker.pos.x = mid.x;
  rimBlocker.pos.z = oz + 95;
  assert.equal(hasStepSpatialQuery(state), true,
    'snap lands on the still-published grid, with no rebuild or caller sync');
  const snapPublished = decide();
  assert.deepEqual(snapPublished, { point: false, corridor: false },
    'snapped blocker blocks point and corridor on the published grid without a caller sync');
  assert.ok(sys._infraCorridorScratch.includes(rimBlocker),
    'published corridor gather enumerated the snapped blocker from the grid scratch');
  assert.ok(sys._infraPointScratch.includes(rimBlocker),
    'published point gather enumerated the snapped blocker from the grid scratch');
  state.tick += 1;
  assert.equal(hasStepSpatialQuery(state), false,
    'tick bump drops to the unindexed route for the cold control');
  assert.deepEqual(decide(), snapPublished,
    'published snap decision agrees with the unindexed route at identical geometry');

  // A flail can also snap a fixed obstacle out of the cached cover layer.
  const coverBlocker = addStaticObstacle(harness, 704, mid.x, oz + 10000, 24);
  coverBlocker._physicsPartition = 1;
  state.entityIndex.spatialStatics.push(coverBlocker);
  state.entityIndex.spatialStaticVersion += 1;
  state.entityIndex._indexedIds.add(coverBlocker.id);
  rimBlocker.pos.z = oz + 10000;
  assert.equal(sys._travelInfrastructureIndexCovers(), true, 'index still covers the roster with the cover static');
  assert.equal(sys._travelInfrastructureStaticsUncovered().includes(coverBlocker), false,
    'partitioned cover static is grid-covered, not in the uncovered probe');
  buildStepSpatialQuery(state);
  assert.equal(hasStepSpatialQuery(state), true, 'cover static published into the cover layer');
  coverBlocker.pos.z = oz + 95;
  const coverSnapPublished = decide();
  assert.deepEqual(coverSnapPublished, { point: false, corridor: false },
    'snapped cover blocker blocks point and corridor on the published grid');
  assert.ok(sys._infraCorridorScratch.includes(coverBlocker),
    'published corridor gather enumerated the snapped cover blocker from the grid scratch');
  assert.ok(sys._infraPointScratch.includes(coverBlocker),
    'published point gather enumerated the snapped cover blocker from the grid scratch');
  state.tick += 1;
  assert.equal(hasStepSpatialQuery(state), false,
    'tick bump drops to the unindexed route for the cold control');
  assert.deepEqual(decide(), coverSnapPublished,
    'published cover-snap decision agrees with the unindexed route at identical geometry');
});
