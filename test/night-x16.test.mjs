import test from 'node:test';
import assert from 'node:assert/strict';

// X16: berth, freight-original and seal lookups are shared within one
// transaction/pass only. No result is cached across a law or cargo change:
// every commit boundary re-reads live state. Expectations below are pinned
// from the base owners (dockingCorridor.update, resolveDockDeny as called by
// the dock gate/re-check in ui/input.js, cargoReservations claims, and
// captureAndTransfer's operation journal).

import { createBus } from '../src/core/eventBus.js';
import {
  COLLISION_PROXY_MANIFESTS,
  resolveCollisionProxyManifest,
  resolveCorridorAxisWorld,
} from '../src/data/collisionProxyManifests.js';
import { dockingCorridor } from '../src/systems/dockingCorridor.js';
import { resolveDockDeny } from '../src/core/dockAccess.js';
import { entityListWalkCount } from '../src/core/entityQuery.js';
import {
  markDroppedFreight,
  recoverDroppedFreight,
  reservedCargoQuantity,
  restoreDroppedFreight,
  sellableCargoQuantity,
} from '../src/systems/cargoReservations.js';
import { selectedJettisonLot } from '../src/systems/cargo.js';
import { createGameState } from '../src/core/gameState.js';
import { makeEntity } from '../src/core/entity.js';
import { makeShipEntitySpec, ships, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { cargo } from '../src/systems/cargo.js';

// ---------------------------------------------------------------------------
// Docking corridor: one station walk per update, interruption stands down,
// and a berth-scale (law) change is re-read on the next pass.
// ---------------------------------------------------------------------------

function heliosStation(id, pos = { x: 0, z: 0 }, stationId = 'station_helios') {
  return {
    id, type: 'station', alive: true, pos: { ...pos }, rot: 0, radius: 42,
    data: { stationId, dockRadius: 90, collisionProxy: 'helios_trade_hub', corridorBearingDeg: 135 },
  };
}

const SKIN = resolveCollisionProxyManifest(heliosStation('st-skin'));
const SKIN_AXIS = resolveCorridorAxisWorld(heliosStation('st-skin'), SKIN);
function skinPos(along, lat = 0) {
  return { x: SKIN_AXIS.x * along + -SKIN_AXIS.z * lat, z: SKIN_AXIS.z * along + SKIN_AXIS.x * lat };
}

function corridorFixture() {
  const owner = Object.create(dockingCorridor);
  owner.init({ bus: createBus() });
  const near = heliosStation('st-near');
  const far = heliosStation('st-far', { x: 5000, z: 5000 }, 'station_far');
  const player = {
    id: 'player', type: 'ship', alive: true, radius: 14, flags: {},
    pos: skinPos(100, 0), vel: { x: 0, z: 0 }, physicsBody: { mass: 10 },
  };
  const state = {
    mode: 'flight', playerId: player.id, tick: 0, input: {}, ui: {},
    entities: new Map([[player.id, player], [near.id, near], [far.id, far]]),
    entityIndex: { stations: [near, far] },
    entityList: [player, near, far],
  };
  let manifestCalls = 0;
  const original = owner._manifestFor;
  owner._manifestFor = (station) => { manifestCalls += 1; return original(station); };
  return { owner, state, player, near, far, calls: () => manifestCalls, resetCalls: () => { manifestCalls = 0; } };
}

test('corridor resolves each station manifest once per update pass, interruption stands down, retry re-walks', () => {
  const f = corridorFixture();
  f.owner.update(1 / 60, f.state);
  // One walk serves capture classification + proxy diagnostics. The old shape
  // walked the stations twice per update (4 manifest resolutions here).
  assert.equal(f.calls(), 2, 'one manifest resolution per station per pass');
  assert.equal(f.state.dockingCorridor.phase, 'capture');
  assert.equal(f.state.dockingCorridor.stationId, 'station_helios', 'nearest station still wins');
  assert.ok(f.state.dockingCorridor.assist, 'capture assist applied');
  const proxies1 = f.state.physicsRuntime.collisionProxies;
  assert.equal(proxies1.length, 2, 'diagnostics still cover every manifest station');
  const near1 = proxies1.find(p => p.stationId === 'station_helios');
  assert.ok(near1?.corridor?.mouthRadius > 0);

  // Interruption mid-approach: the docked stand-down publishes no engagement.
  f.state.ui.docked = true;
  f.owner.update(1 / 60, f.state);
  assert.equal(f.state.dockingCorridor.phase, 'none');
  assert.equal(f.state.dockingCorridor.stationId, null);
  assert.equal(f.state.dockingCorridor.berth, null);
  assert.equal(f.state.dockingCorridor.assist, null);

  // Retry after the interruption is a fresh pass, not a remembered engagement.
  f.state.ui.docked = false;
  f.resetCalls();
  f.owner.update(1 / 60, f.state);
  assert.equal(f.calls(), 2, 'retry walks the stations again');
  assert.equal(f.state.dockingCorridor.phase, 'capture');

  // Freshness: a berth-scale change between passes is re-read, never served
  // from the previous pass's rows.
  f.near.data.dockRadius *= 2;
  f.owner.update(1 / 60, f.state);
  const near2 = f.state.physicsRuntime.collisionProxies.find(p => p.stationId === 'station_helios');
  assert.equal(near2.corridor.mouthRadius, near1.corridor.mouthRadius * 2,
    'doubled dockRadius doubles the published mouth on the next pass');
  f.owner.destroy();
});

test('dock access re-reads live law between the gate check and the commit re-check', () => {
  // Same fixture law as dock-access-identity: a grudge note owed above the
  // floor refuses; paying the debt down clears it. The dock transaction in
  // ui/input.js evaluates resolveDockDeny at the gate and again inside
  // finishDock — the second read must see any law change since the first.
  const station = {
    id: 900, type: 'station', alive: true,
    data: { stationId: 'station_ceres', name: 'Ceres Refinery' },
  };
  const state = {
    player: { debt: 0 }, entityList: [station],
    economy: { stationConditions: { station_ceres: { grudge: { untilPaidCr: 0 } } } },
  };
  assert.equal(resolveDockDeny(state, 'station_ceres'), null, 'gate check allows at zero debt');
  state.player.debt = 450; // law changes between gate and commit
  const deny = resolveDockDeny(state, 'station_ceres');
  assert.equal(deny.reason, 'grudge', 'commit re-check refuses on the new law, not the cached allow');
  state.player.debt = 0;
  assert.equal(resolveDockDeny(state, station), null, 'clearing the debt allows again on a fresh read');
});

// ---------------------------------------------------------------------------
// Cargo seals: split-lot binding preserves identity/quantities, recovery
// never double-counts or resurrects, and one claim pass resolves all
// missions' outboard seals (counted entity walks).
// ---------------------------------------------------------------------------

const COMM = 'cmdty_microchips';

function sealedMission(id, sealedRemaining) {
  return {
    id, status: 'active', preloadedCargo: true,
    params: { cmdtyId: COMM, sealAccounted: true, sealedRemaining },
  };
}

function jettisonPod(id, amount, commodityId, seals = null, mirrored = null) {
  const data = {
    jettisonedCargo: true, kind: 'cargo', amount, commodityId, ownerId: 1,
    playerJettisonOrigin: { version: 1, ownerId: 1 },
  };
  if (seals) data.contractSeals = seals.map(s => ({ ...s }));
  const pod = { id, type: 'payload', alive: true, ownerId: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data };
  // The worker mirror publishes seals on the entity itself
  // (cargoReservations.readMirroredSeals reads pod.contractSealsPublic).
  if (mirrored) pod.contractSealsPublic = JSON.stringify(mirrored);
  return pod;
}

function reservationState(missions, pods, held = 10) {
  const entities = new Map(pods.map(p => [p.id, p]));
  return {
    player: { cargo: { items: { [COMM]: held } } },
    missions: { active: missions },
    story: { persistentCargo: [] },
    entities, entityList: [...pods],
    sessionEntityIdRemap: new Map(pods.map(p => [p.id, p.id])),
  };
}

test('split lots bind per mission identity and never invent units past the pod amount', () => {
  const m1 = sealedMission('m1', 2), m2 = sealedMission('m2', 3);
  const pod = jettisonPod(11, 5, COMM, [{ missionId: 'm1', qty: 2 }, { missionId: 'm2', qty: 3 }]);
  const state = reservationState([m1, m2], [pod]);
  const floating = restoreDroppedFreight(state);
  assert.deepEqual([...floating], [COMM]);
  assert.deepEqual(pod.data.contractSeals,
    [{ missionId: 'm1', qty: 2 }, { missionId: 'm2', qty: 3 }],
    'each split lot keeps its mission identity and quantity');
  // Both obligations now sit outboard: nothing remains reserved aboard.
  assert.equal(reservedCargoQuantity(state, COMM), 0);
  assert.equal(sellableCargoQuantity(state, COMM), 10);

  // Room law: a 4-unit pod carrying lots of 2+3 binds only 4 units total.
  const a = sealedMission('m1', 2), b = sealedMission('m2', 3);
  const short = jettisonPod(12, 4, COMM, [{ missionId: 'm1', qty: 2 }, { missionId: 'm2', qty: 3 }]);
  const state2 = reservationState([a, b], [short]);
  restoreDroppedFreight(state2);
  assert.deepEqual(short.data.contractSeals,
    [{ missionId: 'm1', qty: 2 }, { missionId: 'm2', qty: 2 }],
    'second lot is capped by the remaining pod room, in lot order');
  assert.equal(reservedCargoQuantity(state2, COMM), 1, 'one unplaced m2 unit stays reserved aboard');
  assert.equal(sellableCargoQuantity(state2, COMM), 9);
});

test('markDroppedFreight fills from the newest claim first and recovery drains seals exactly once', () => {
  const m1 = sealedMission('m1', 2), m2 = sealedMission('m2', 3);
  const pod = jettisonPod(21, 10, COMM);
  const state = reservationState([m1, m2], [pod]);
  markDroppedFreight(state, pod, 4);
  // Front-fill law: excess stock goes first, then the newest seal — m2 takes
  // 3 of the 4 sealed units, m1 takes the last 1.
  assert.deepEqual(pod.data.contractSeals,
    [{ missionId: 'm2', qty: 3 }, { missionId: 'm1', qty: 1 }]);
  assert.equal(reservedCargoQuantity(state, COMM), 1);
  assert.equal(sellableCargoQuantity(state, COMM), 9);

  // Recovery consumes seals front-to-back by the accepted amount only.
  assert.equal(recoverDroppedFreight(state, pod, COMM, 3), true);
  assert.deepEqual(pod.data.contractSeals, [{ missionId: 'm1', qty: 1 }]);
  assert.equal(reservedCargoQuantity(state, COMM), 4, 'recovered m2 units reserve aboard again');
  assert.equal(recoverDroppedFreight(state, pod, COMM, 1), true);
  assert.deepEqual(pod.data.contractSeals, []);
  assert.equal(reservedCargoQuantity(state, COMM), 5);
  // Retry on drained seals: no double-count, no resurrection.
  assert.equal(recoverDroppedFreight(state, pod, COMM, 5), false);
  assert.deepEqual(pod.data.contractSeals, []);
  assert.equal(reservedCargoQuantity(state, COMM), 5);
  assert.equal(sellableCargoQuantity(state, COMM), 5);
});

test('sealed-unit resolution walks the pods once per claim pass (counted), keyed by mission+commodity', () => {
  const m1 = sealedMission('m1', 5), m2 = sealedMission('m2', 5), m3 = sealedMission('m3', 5);
  const pods = [
    jettisonPod(31, 2, COMM, null, [{ missionId: 'm1', qty: 2 }]),
    jettisonPod(32, 2, COMM, null, [{ missionId: 'm2', qty: 2 }]),
    jettisonPod(33, 2, COMM, null, [{ missionId: 'm3', qty: 2 }]),
    jettisonPod(34, 2, COMM, null, [{ missionId: 'm1', qty: 1 }]),
    // Wrong-commodity carrier of an m1 seal: never counted for COMM.
    jettisonPod(35, 7, 'cmdty_water', null, [{ missionId: 'm1', qty: 7 }]),
  ];
  const state = reservationState([m1, m2, m3], pods);
  state.render = { scene: {} }; // main-thread mirror path: unbound missions read pod seals
  const before = entityListWalkCount();
  // Outboard COMM seals: m1=3, m2=2, m3=2 → remaining 2+3+3=8 reserved of 10 held.
  // The counted window is this one sellable pass: frozen code builds the
  // unbound-seal map once per claim context, base walked payloads per mission.
  assert.equal(sellableCargoQuantity(state, COMM), 2);
  assert.equal(entityListWalkCount() - before, 1,
    'one pod pass resolves every mission in the pass (base shape walked once per mission)');
  assert.equal(reservedCargoQuantity(state, COMM), 8);
});

test('claim law changes are re-read on the next call; sealed jettison selection refuses without substituting', () => {
  const m1 = sealedMission('m1', 2);
  const state = reservationState([m1], [], 5);
  assert.equal(sellableCargoQuantity(state, COMM), 3);
  m1.params.sealedRemaining = 5; // law/cargo change between calls
  assert.equal(sellableCargoQuantity(state, COMM), 0, 'fresh read sees the enlarged seal, no stale memo');
  m1.params.sealedRemaining = 2;
  assert.equal(sellableCargoQuantity(state, COMM), 3);
  m1.status = 'completed';
  assert.equal(sellableCargoQuantity(state, COMM), 5, 'settled contract releases on a fresh read');

  const sealed = sealedMission('m9', 4);
  const jettisonState = {
    player: { cargo: { selectedId: COMM, items: { [COMM]: 4, cmdty_water: 1 } } },
    missions: { active: [sealed] }, story: { persistentCargo: [] },
    entities: new Map(), entityList: [],
  };
  assert.equal(selectedJettisonLot(jettisonState), null,
    'explicit sealed focus refuses rather than dumping a neighbor lot');
  jettisonState.player.cargo.selectedId = '';
  assert.equal(selectedJettisonLot(jettisonState), 'cmdty_water',
    'with no focus the free lot is the dumpable one');
});

// ---------------------------------------------------------------------------
// Ship control transfer: custody chain across both hulls, repeated-ID replay
// returns the terminal receipt without a second switch, and a refusal does
// not burn the operation id — the retry is a fresh attempt.
// Runtime shape mirrors black-flag-handoff.test.mjs (real ships+cargo owners).
// ---------------------------------------------------------------------------

function transferRuntime() {
  const state = createGameState(4242);
  const bus = createBus();
  state.mode = 'flight';
  const fittings = fittingsFromDefaultModules('ship_kestrel', ['wpn_pulse_laser_s']);
  state.player.ownedShips = [{ defId: 'ship_kestrel', vesselId: 'vessel:starter', fittings, fittedInstances: {} }];
  state.player.activeShipIndex = 0;
  const from = makeEntity(makeShipEntitySpec('ship_kestrel', { isPlayer: true, player: state.player, fittings }));
  const to = makeEntity(makeShipEntitySpec('ship_wasp', { team: 1, fittings: [], ai: { fsm: 'surrender' }, pos: { x: 65, z: 0 } }));
  from.id = 1; to.id = 2;
  from.occupantGeneration = 1; to.occupantGeneration = 2;
  from.data.vesselId = 'vessel:starter'; from.data.shipjackGeneration = 'starter:1';
  to.data.vesselId = 'vessel:prize'; to.data.shipjackGeneration = 'prize:1';
  from.vel.set(3, 0, 1); to.vel.set(2, 0, 1); to.angVel = 0.2;
  from.hull = 65; to.hull = 12; to.shield = 0; to.armorHp = 0;
  to.data.fittedInstances = {};
  state.entities = new Map([[1, from], [2, to]]);
  state.entityList = [from, to]; state.playerId = 1;
  state.player.cargo = { items: { cmdty_ore_iron: 3 }, usedVolume: 3, usedMass: 3, capVolume: 40, capMass: 40 };
  const owner = Object.create(ships);
  owner.init({ state, bus, helpers: { getEntity: id => state.entities.get(id) } });
  const cargoOwner = Object.create(cargo);
  cargoOwner.init({ state, bus, helpers: {} });
  const request = { targetId: 2, targetGeneration: 'prize:1', vesselId: 'vessel:prize', operationId: 'bf:transfer:1' };
  return { state, bus, owner, cargoOwner, from, to, request };
}

test('transfer custody chain parks each hold on its hull and restores it on the way back', () => {
  const { state, owner, from, to, request } = transferRuntime();
  const result = owner.captureAndTransfer(request);
  assert.equal(result.ok, true, result.reason);
  assert.equal(state.playerId, 2);
  assert.equal(from.isPlayer, false);
  assert.equal(to.isPlayer, true);
  assert.equal(state.player.ownedShips.length, 2);
  assert.equal(state.player.cargo.items.cmdty_ore_iron, undefined, 'starter hold left the live hold');
  assert.equal(state.player.ownedShips[0].cargo.items.cmdty_ore_iron, 3, 'starter hold parked on its hull record');

  const reverse = owner.captureAndTransfer({
    targetId: 1, targetGeneration: 'starter:1', vesselId: 'vessel:starter', operationId: 'bf:transfer:2',
  });
  assert.equal(reverse.ok, true, reverse.reason);
  assert.equal(state.playerId, 1);
  assert.equal(state.player.activeShipIndex, 0);
  assert.equal(state.player.cargo.items.cmdty_ore_iron, 3, 'parked hold restored to the live hold');
  assert.equal(state.player.shipControlTransfers.receipts.length, 2);

  // Repeated ID: replaying the first operation returns its terminal receipt
  // and switches nothing (journal rule in captureAndTransfer).
  const replay = owner.captureAndTransfer(request);
  assert.equal(replay.ok, true);
  assert.equal(replay.replayed, true);
  assert.equal(state.playerId, 1, 'replay does not switch the helm again');
  assert.equal(state.player.ownedShips.length, 2);
  assert.equal(state.player.shipControlTransfers.receipts.length, 2);
  const conflict = owner.captureAndTransfer({ ...request, vesselId: 'vessel:other' });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.reason, 'operation_identity_conflict',
    'same operation id under a different vessel is refused, never replayed');
});

test('a refused transfer does not burn its operation id; the retry commits once', () => {
  const { state, owner, from, request } = transferRuntime();
  from.pos.x += 10000; // outside the handoff range
  const refused = owner.captureAndTransfer(request);
  assert.equal(refused.ok, false);
  assert.match(String(refused.reason), /115/);
  assert.equal(state.playerId, 1);
  assert.ok(!state.player.shipControlTransfers?.receipts?.length,
    'no terminal receipt exists for a refused attempt');

  from.pos.x -= 10000; // back in range: same id, fresh attempt
  const retry = owner.captureAndTransfer(request);
  assert.equal(retry.ok, true, retry.reason);
  assert.equal(retry.replayed, undefined, 'retry is a fresh commit, not a replay');
  assert.equal(state.playerId, 2);
  assert.equal(state.player.shipControlTransfers.receipts.length, 1);
});

test('tow admission is idempotent by vessel identity and leaves the pilot aboard', () => {
  const { state, owner, request } = transferRuntime();
  const first = owner.admitCapturedVessel(request);
  assert.equal(first.ok, true, first.reason);
  assert.equal(first.admitted, true);
  assert.equal(state.playerId, 1, 'admission alone never moves the pilot');
  const again = owner.admitCapturedVessel(request);
  assert.equal(again.ok, true);
  assert.equal(again.admitted, false, 'second admission finds the owned record, no duplicate hull');
  assert.equal(state.player.ownedShips.length, 2);
  // Admission does not consume the transfer operation: the helm switch still commits.
  assert.equal(owner.captureAndTransfer(request).ok, true);
  assert.equal(state.playerId, 2);
  assert.equal(state.player.shipControlTransfers.receipts.length, 1);
});

test('non-docking manifest station publishes a corridorless proxy and never engages capture', () => {
  const f = corridorFixture();
  // gate_jump_ring carries no docking block. The live resolver returns it for
  // a station declaring it (same bare station shape as heliosStation above),
  // and the corridor walk must still publish its row: stationRows feeds the
  // collisionProxies diagnostics, so dropping the row at the docking
  // continue would drop the station from collisionProxies entirely.
  const gate = {
    id: 'st-gate', type: 'station', alive: true, pos: { x: -4000, z: 3000 }, rot: 0, radius: 32,
    data: { stationId: 'station_gate', dockRadius: 70, collisionProxy: 'gate_jump_ring', corridorBearingDeg: 0 },
  };
  assert.equal(resolveCollisionProxyManifest(gate)?.docking, undefined,
    'fixture manifest is genuinely non-docking (pin premise)');
  f.state.entities.set(gate.id, gate);
  f.state.entityIndex.stations.push(gate);
  f.state.entityList.push(gate);
  f.owner.update(1 / 60, f.state);
  const proxies = f.state.physicsRuntime.collisionProxies;
  assert.equal(proxies.length, 3, 'diagnostics cover docking and non-docking manifest stations alike');
  const gateRow = proxies.find(p => p.stationId === 'station_gate');
  assert.ok(gateRow,
    'non-docking station appears in collisionProxies, not dropped by the docking continue');
  // gate_jump_ring is exempt from the declared-manifest early return
  // (collisionProxyManifests.js:637-638) and resolves to its measured skin:
  // stationRow maps it to place_gate_jump_ring (modelTruth.js:441-442), whose
  // proxy id is minted as `skin:${row.id}` (modelTruth.js:370) and published
  // verbatim as manifest.id / proxyId (dockingCorridor.js:317).
  assert.equal(gateRow.proxyId, 'skin:place_gate_jump_ring');
  assert.equal(gateRow.corridor, null, 'no docking block publishes a null corridor');
  assert.equal(gateRow.berth, null);
  const nearRow = proxies.find(p => p.stationId === 'station_helios');
  assert.ok(nearRow?.corridor?.mouthRadius > 0, 'docking neighbour still publishes its corridor');
  assert.equal(f.state.dockingCorridor.phase, 'capture', 'non-docking station never becomes the engagement');
  assert.equal(f.state.dockingCorridor.stationId, 'station_helios');
  f.owner.destroy();
});
