// fh2-u-switchyard — the Tethys Switchyard: real freight bodies circulating on
// two rail loops in sector_tethys_junction, a crew that flies to a fault, and a
// queue behind a derailed car. Driven on the real runtime (bootRealPath): the
// saved clock advances through host.step, bodies move under the real physics
// owner, the derail is caused by real damage routed through the combat kernel,
// the robbery is judged by the real lawSecurity payload-theft door from the
// real pickup:collected seam physics emits, and save/load + sector leave/return
// are exercised against the durable discovery ledger (bodies remint from it).
import assert from 'node:assert/strict';
import test from 'node:test';

import { environmentalMachinery } from '../src/systems/environmentalMachinery.js';
import { fields } from '../src/systems/fields.js';
import { combat } from '../src/systems/combat.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { FIELD_FLAGS } from '../src/data/fields.js';
import {
  TETHYS_SWITCHYARD,
  TETHYS_SWITCHYARD_SECTOR_ID,
  SWITCHYARD_CARS,
  normalizeSwitchyardRecord,
  freshSwitchyardRecord,
  switchyardLoopPoint,
} from '../src/data/environmentalMachinery.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { save } from '../src/save/saveSystem.js';
import { bootRealPath } from '../scripts/lib/bench/realPath.mjs';

const LONG = { timeout: 300_000 };
const SECTOR = TETHYS_SWITCHYARD_SECTOR_ID;
const SYSTEMS = [
  'actions', 'flightV3', environmentalMachinery, fields, 'physics',
  'collisionConsequences', combat, lawSecurity,
];
const STATION_LOCAL = { x: 1050, z: 380 }; // station_tethys anchor (sectorAnchors.js)
const stationGlobal = sectorLocalToGlobalForSector(STATION_LOCAL, SECTOR);
const playerGlobal = sectorLocalToGlobalForSector({ x: -500, z: -500 }, SECTOR);

const carsOf = (state) => state.entityList.filter((e) => e.data && e.data.switchyardCarId && e.alive !== false);
const crewOf = (state) => state.entityList.filter((e) => e.data && e.data.switchyardCrewId && e.alive !== false);
const carById = (state, id) => carsOf(state).find((e) => e.data.switchyardCarId === id) || null;
const ledgerOf = (state) => state.world.discovery[SECTOR].switchyard;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function primeClock(state, simTime) {
  state.world.currentSectorId = SECTOR;
  state.simTime = simTime;
  state.tick = Math.round(simTime * 60);
}

function addYardStation(host) {
  // The real sector entry spawns station_tethys through the world owner; the
  // curated harness has no world system, so the test places the same station
  // body the lawful-ring read (protectedStationAt) and witness census use.
  return host.runtime.spawn({
    type: 'station',
    pos: { x: stationGlobal.x, z: stationGlobal.z },
    radius: 90,
    factionId: 'faction_mts',
    data: { stationId: 'station_tethys', dockRadius: 110, factionId: 'faction_mts' },
  });
}

async function bootYard(seed, simTime) {
  const host = await bootRealPath({
    seed,
    systems: SYSTEMS,
    hulls: [{ hullId: 'ship_kestrel', pos: playerGlobal, rot: 0, isPlayer: true, factionId: 'faction_free' }],
  });
  addYardStation(host);
  primeClock(host.state, simTime);
  return host;
}

test('the yard runs: freight bodies circulate on both loops with a crew on station', LONG, async () => {
  const previous = FIELD_FLAGS.enabled;
  FIELD_FLAGS.enabled = true;
  let host;
  try {
    host = await bootYard(7101, 120);
    const state = host.state;
    const events = { derailed: [], rerailed: [], toast: [], law: [] };
    host.bus.on('tethysSwitchyard:derailed', (p) => events.derailed.push(p));
    host.bus.on('tethysSwitchyard:rerailed', (p) => events.rerailed.push(p));
    host.bus.on('toast', (p) => events.toast.push(p));
    host.bus.on('law:reportIncidentReceipt', (p) => events.law.push(p));

    host.step(120); // 2 s: the yard materializes on sector entry
    const cars0 = carsOf(state);
    assert.equal(cars0.length, SWITCHYARD_CARS.length, 'five freight bodies live on the loops');
    assert.equal(crewOf(state).length, 2, 'two crew ships on station');
    assert.ok(cars0.every((e) => e.type === 'payload' && e.data.payloadType === 'switchyard_freight'),
      'freight bodies are real payload-type physics bodies');
    const pose0 = new Map(cars0.map((e) => [e.data.switchyardCarId, { x: e.pos.x, z: e.pos.z }]));

    host.step(600); // 10 s of circulation
    const cars1 = carsOf(state);
    assert.equal(cars1.length, SWITCHYARD_CARS.length, 'no bodies duplicated while circulating');
    for (const car of cars1) {
      const before = pose0.get(car.data.switchyardCarId);
      const moved = dist(car.pos, before);
      assert.ok(moved > 120, `${car.data.switchyardCarId} circulated (${moved.toFixed(1)} WU in 10 s)`);
      // On its rail: the body sits on its loop's rectangle at its ledger slot.
      const loop = TETHYS_SWITCHYARD.loopById?.[car.data.switchyardLoopId];
      const row = ledgerOf(state).cars[car.data.switchyardCarId];
      assert.equal(row.state, 'railed', `${car.data.switchyardCarId} stays railed while working`);
      const pt = switchyardLoopPoint(TETHYS_SWITCHYARD.loops.find((l) => l.id === car.data.switchyardLoopId), row.s, {});
      assert.ok(dist(car.pos, pt) < 1, `${car.data.switchyardCarId} sits on the rail line`);
      void loop;
    }
    const diag = host.runtime.getSystem('environmentalMachinery').diagnostics(state);
    assert.ok(diag.switchyard, 'diagnostics publish the yard');
    assert.equal(diag.switchyard.cars.filter((c) => c.live).length, SWITCHYARD_CARS.length);

    // Shoot main_car_0 through the real combat kernel — the live producer whose
    // combat:damage receipt our derail door listens to.
    const target = carById(state, 'main_car_0');
    assert.ok(target, 'main_car_0 found on the loop');
    const combatSys = host.runtime.getSystem('combat');
    const kernel = combatSys && (combatSys.kernel || (typeof combatSys.ensureKernel === 'function' ? combatSys.ensureKernel() : null));
    assert.ok(kernel && typeof kernel.routeDamage === 'function', 'live combat kernel available');
    const hullBefore = target.hull;
    const shot = scalarHitToDamagePacket({
      damage: 5, damageType: 'kinetic', pos: { x: target.pos.x, z: target.pos.z },
      source: { kind: 'weapon_hit' },
    });
    shot.flags = { allowAnyTarget: true, ignoreFriendlyFire: true };
    const routed = kernel.routeDamage({
      attackerId: host.player.id, targetId: target.id, packet: shot,
      origin: { kind: 'weapon', weaponId: null },
    });
    assert.ok(routed && routed.ok !== false, `shot routed: ${JSON.stringify(routed && routed.reason)}`);
    assert.ok(target.hull < hullBefore, `the shot hurt the car (${hullBefore} -> ${target.hull})`);
    host.step(30);
    assert.equal(events.derailed.length, 1, 'the yard derailed the car on the shot');
    assert.equal(events.derailed[0].carId, 'main_car_0');
    assert.equal(events.derailed[0].cause, 'shot');
    const row0 = ledgerOf(state).cars.main_car_0;
    assert.equal(row0.state, 'derailed', 'ledger records the derail');
    assert.ok(events.toast.some((p) => p.text.includes('Switchyard crew') && p.text.includes('main_car_0')),
      'the crew hails the player about the fault');

    // Cargo spilled as an ordinary owned jettison pod (the robbery body).
    const pod = state.entityList.find((e) => e.alive !== false && e.type === 'payload'
      && e.data && e.data.payloadType === 'jettisoned_cargo' && String(e.data.ownerId) === 'station_tethys');
    assert.ok(pod, `derail spilled an owned cargo pod beside the car (pod=${JSON.stringify(pod && pod.data)})`);
    assert.ok(dist(pod.pos, target.pos) < 120, 'the pod lies beside the derailed car');

    // Crew flies to the fault.
    host.step(600); // 10 s
    const faultCrew = crewOf(state).find((e) => e.data.intent && e.data.intent.switchyardFaultId === 'main_car_0');
    assert.ok(faultCrew, 'a crew ship took the fault intent');
    assert.ok(dist(faultCrew.pos, target.pos) < 200,
      `crew reached the fault (dist ${dist(faultCrew.pos, target.pos).toFixed(1)})`);

    // Robbery through the existing crime door: scooping the owned pod is a
    // witnessed payload theft, judged by lawSecurity — no new rule.
    const lawBefore = events.law.length;
    host.bus.emit('pickup:collected', {
      pickupId: pod.id,
      collectorId: host.player.id,
      kind: pod.data.kind,
      amount: pod.data.amount,
      commodityId: pod.data.commodityId,
      pos: { x: pod.pos.x, z: pod.pos.z },
    });
    host.step(5);
    const receipt = events.law.slice(lawBefore).find((p) => p.kind === 'payload_theft');
    assert.ok(receipt, `law judged the scoop: ${JSON.stringify(events.law.slice(lawBefore))}`);
    assert.equal(receipt.accepted, true, 'witnessed theft accepted as a crime');
    assert.equal(receipt.validatedWitnessedTheft, true);
    assert.equal(receipt.stationId, 'station_tethys');

    // The queue: the car behind the derailed slot stops at the gap while the
    // spur loop keeps circulating.
    host.step(480); // ~8 more seconds: follower closes to the gap and queues
    const qCar = carById(state, 'main_car_2');
    const qSpur = carById(state, 'spur_car_0');
    const qPose = { car: { x: qCar.pos.x, z: qCar.pos.z }, spur: { x: qSpur.pos.x, z: qSpur.pos.z } };
    host.step(180); // 3 s window
    assert.ok(dist(qCar.pos, qPose.car) < 3,
      `queued car holds behind the blockage (moved ${dist(qCar.pos, qPose.car).toFixed(2)} WU)`);
    assert.ok(dist(qSpur.pos, qPose.spur) > 30,
      `the other loop keeps working (spur moved ${dist(qSpur.pos, qPose.spur).toFixed(1)} WU)`);

    // Save gate: the live bodies are visit residents, never serialized whole;
    // the ledger in the discovery bucket is what a load restores from.
    const saver = Object.create(save);
    saver.state = state;
    const slice = saver._serializeEntities();
    const persisted = JSON.stringify((slice && slice.persistent) || []);
    assert.ok(!persisted.includes('switchyardCarId'), 'freight bodies are not persisted as entities');
    const savedLedger = JSON.parse(JSON.stringify(ledgerOf(state)));
    const savedAt = state.simTime;
    assert.equal(savedLedger.cars.main_car_0.state, 'derailed', 'save caught the yard mid-derail');

    // Re-rail arrives on schedule (derailedAt + reRailAfterS, crew tow).
    host.step(60 * 140, {
      after: () => (ledgerOf(state).cars.main_car_0.state === 'railed' ? false : undefined),
    });
    assert.equal(events.rerailed.length, 1, 'the crew re-railed the car');
    assert.equal(ledgerOf(state).cars.main_car_0.state, 'railed');
    assert.ok(events.toast.some((p) => p.text.includes('back on the main loop')), 're-rail toast speaks');

    // Sector leave retires every yard body; return remints from the ledger.
    state.world.currentSectorId = 'sector_veil_nebula';
    host.step(30);
    assert.equal(carsOf(state).length, 0, 'sector exit leaves no freight bodies');
    assert.equal(crewOf(state).length, 0, 'sector exit leaves no crew bodies');
    const sBeforeReturn = ledgerOf(state).cars.main_car_1.s;
    const updatedBeforeReturn = ledgerOf(state).updatedAtS;
    state.world.currentSectorId = SECTOR;
    host.step(120);
    assert.equal(carsOf(state).length, SWITCHYARD_CARS.length, 'return remints exactly the yard, no duplicates');
    assert.equal(new Set(carsOf(state).map((e) => e.data.switchyardCarId)).size, SWITCHYARD_CARS.length);
    assert.ok(state.simTime > updatedBeforeReturn, 'the clock kept moving while away');
    void sBeforeReturn;
    host.dispose();
    host = null;

    // Load at the saved hour from the ledger alone: mid-derail restores exactly,
    // then re-rails on the same schedule.
    host = await bootYard(7101, savedAt);
    const state2 = host.state;
    const bucket = state2.world.discovery[SECTOR] || (state2.world.discovery[SECTOR] = {
      discovered: false, visitedCount: 0, pois: {}, fieldsDepleted: {},
    });
    bucket.switchyard = savedLedger;
    const events2 = { rerailed: [] };
    host.bus.on('tethysSwitchyard:rerailed', (p) => events2.rerailed.push(p));
    host.step(120);
    const reminted = carsOf(state2);
    assert.equal(reminted.length, SWITCHYARD_CARS.length, 'load remints the yard whole');
    assert.equal(new Set(reminted.map((e) => e.data.switchyardCarId)).size, SWITCHYARD_CARS.length, 'no duplicate bodies after load');
    const restored0 = carById(state2, 'main_car_0');
    assert.ok(restored0, 'derailed car restored as a body');
    assert.equal(ledgerOf(state2).cars.main_car_0.state, 'derailed', 'mid-derail state survives save/load');
    assert.ok(dist(restored0.pos, savedLedger.cars.main_car_0.pos) < 90,
      `restored beside its drift pose (dist ${dist(restored0.pos, savedLedger.cars.main_car_0.pos).toFixed(1)})`);
    host.step(60 * 160, {
      after: () => (ledgerOf(state2).cars.main_car_0.state === 'railed' ? false : undefined),
    });
    assert.equal(ledgerOf(state2).cars.main_car_0.state, 'railed', 'restored car re-rails on schedule');
    assert.equal(events2.rerailed.length, 1);

    // Ramming head-on tears the car off its loop too (the physics-impact door).
    const ramEvents = [];
    host.bus.on('tethysSwitchyard:derailed', (p) => ramEvents.push(p));
    const ramTarget = carById(state2, 'main_car_0');
    const mainLoop = TETHYS_SWITCHYARD.loops.find((l) => l.id === 'main');
    const ramPt = switchyardLoopPoint(mainLoop, ledgerOf(state2).cars.main_car_0.s, {});
    const player2 = host.player;
    player2.pos = { x: ramPt.x + ramPt.dirX * 140, z: ramPt.z + ramPt.dirZ * 140 };
    player2.vel = { x: -ramPt.dirX * 90, z: -ramPt.dirZ * 90 };
    player2.rot = Math.atan2(-ramPt.dirZ, -ramPt.dirX);
    host.step(60 * 12, {
      after: () => (ledgerOf(state2).cars.main_car_0.state === 'derailed' ? false : undefined),
    });
    assert.equal(ledgerOf(state2).cars.main_car_0.state, 'derailed', 'head-on ram derailed the car');
    assert.ok(ramEvents.some((p) => p.carId === 'main_car_0' && p.cause === 'ram'),
      `ram derail receipt: ${JSON.stringify(ramEvents)}`);
    host.dispose();
    host = null;
  } finally {
    host?.dispose();
    FIELD_FLAGS.enabled = previous;
  }
});

test('old saves load with the yard in its default state', () => {
  for (const raw of [undefined, null, {}, { version: 99 }, { version: 1, cars: { main_car_0: { state: 'bogus', s: 'x' } } }]) {
    const record = normalizeSwitchyardRecord(raw);
    assert.equal(record.version, 1);
    assert.equal(Object.keys(record.cars).length, SWITCHYARD_CARS.length, 'full census restored');
    assert.ok(Object.values(record.cars).every((row) => row.state === 'railed'), 'default state is railed');
  }
  const fresh = freshSwitchyardRecord();
  const round = normalizeSwitchyardRecord(JSON.parse(JSON.stringify({
    ...fresh,
    cars: {
      ...fresh.cars,
      main_car_1: {
        ...fresh.cars.main_car_1, state: 'derailed', s: 123.5, hull: 80,
        derailedAtS: 50, reRailAtS: 150, pos: { x: 10, z: 20 }, vel: { x: 3, z: -2 }, spilled: true,
      },
    },
  })));
  assert.equal(round.cars.main_car_1.state, 'derailed');
  assert.equal(round.cars.main_car_1.s, 123.5);
  assert.equal(round.cars.main_car_1.spilled, true);
  assert.deepEqual(round.cars.main_car_1.pos, { x: 10, z: 20 });
});
