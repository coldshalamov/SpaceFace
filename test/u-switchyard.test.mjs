// fh2-u-switchyard — the Tethys Switchyard: real freight bodies circulating on
// two rail loops in sector_tethys_junction, a crew that flies to a fault, and a
// queue behind a derailed car. Driven on the real runtime (bootRealPath): the
// saved clock advances through host.step, bodies move under the real physics
// owner, the derail is caused by real damage routed through the combat kernel,
// the robbery is judged by the real lawSecurity payload-theft door from the
// real pickup:collected seam physics emits on a real scoop, the crew hail
// crosses the real barkDirector admission, save/load round-trips through the
// real world serializer/deserializer, and sector entry/leave/return go
// through the real world system on the manifest-derived system list.
import assert from 'node:assert/strict';
import test from 'node:test';

import { environmentalMachinery } from '../src/systems/environmentalMachinery.js';
import { fields } from '../src/systems/fields.js';
import { combat } from '../src/systems/combat.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { barkDirector } from '../src/systems/barkDirector.js';
import { voiceArbiter } from '../src/ui/voiceArbiter.js';
import { world } from '../src/systems/world.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { mining } from '../src/systems/mining.js';
import { PRODUCTION_UPDATE_ORDER } from '../src/runtime/authoritativeSystemManifest.js';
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
import { bootRealPath, writeRealPathInput } from '../scripts/lib/bench/realPath.mjs';
import * as THREE from 'three';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { render } from '../src/render/renderer.js';
import { createRenderEntityFrame } from '../src/render/renderEntityFrame.js';
import { stageLoadSession } from '../src/core/loadSession.js';
import { entityVisualCullRadius } from '../src/render/visualCullRadius.js';
import { entityPresenceRadius } from '../src/world/activityClassification.js';
import { collectJournalPresentationEntities } from '../src/world/presentationSources.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { createDisplaySample, applySnapshotPoseToMesh } from '../src/render/snapshotFence.js';
import { shouldSubmitEntityMesh } from '../src/render/entityMeshVisibility.js';
import * as entityMeshVisibility from '../src/render/entityMeshVisibility.js';
import { rootOnLiveGlass } from '../src/render/cameraClearanceGuard.js';
import {
  createLiveGeometryAdmissionQueue, hasUnresidentGeometry, invalidateResidencyContextGeneration,
  stampGeometryGpuResident,
} from '../src/render/residencyManager.js';
import { packagedPropSpec } from '../src/render/visualOverrides.js';

const LONG = { timeout: 300_000 };
const SECTOR = TETHYS_SWITCHYARD_SECTOR_ID;
// The real manifest list (fh2-u-switchyard-F item 7): the systems this harness
// boots are picked out of PRODUCTION_UPDATE_ORDER in manifest order, so a
// manifest reorder or a missing registration fails here instead of passing on
// a hand-curated list that cannot prove the production route.
const SYSTEM_ENTRIES = {
  actions: 'actions',
  flightSlot: 'flightV3', // manifest update id for the flightV3 system object
  environmentalMachinery,
  fields,
  physics: 'physics',
  collisionConsequences: 'collisionConsequences',
  combat,
  tetherGameplay,
  lawSecurity,
  barkDirector,
  voiceArbiter,
  world,
  mining, // the real payload scoop owner: overlap -> _collectPayload -> pickup:collected
};
const SYSTEMS = PRODUCTION_UPDATE_ORDER
  .filter((id) => Object.prototype.hasOwnProperty.call(SYSTEM_ENTRIES, id))
  .map((id) => SYSTEM_ENTRIES[id]);
const playerGlobal = sectorLocalToGlobalForSector({ x: -500, z: -500 }, SECTOR);
const tugsOf = (state) => state.entityList.filter((e) => e.data && e.data.switchyardTugId && e.alive !== false);

const carsOf = (state) => state.entityList.filter((e) => e.data && e.data.switchyardCarId && e.alive !== false);
const crewOf = (state) => state.entityList.filter((e) => e.data && e.data.switchyardCrewId && e.alive !== false);
const carById = (state, id) => carsOf(state).find((e) => e.data.switchyardCarId === id) || null;
const ledgerOf = (state) => state.world.discovery[SECTOR].switchyard;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function takeSpilledPod(host, pod) {
  const { state, player } = host;
  player.pos = { x: pod.pos.x - 12, z: pod.pos.z };
  player.vel = { x: 0, z: 0 };
  player.rot = 0;
  writeRealPathInput(state, { moveZ: 1 });
  host.step(30);
  assert.notEqual(pod.alive, false, 'passing through the spill cannot take titled cargo');
  const input = writeRealPathInput(state);
  player.pos = { x: pod.pos.x - 72, z: pod.pos.z };
  player.vel = { x: 0, z: 0 };
  host.step(2);
  input.tetherMode = 'cursor';
  input.aimIntentActive = true;
  input.aimWorld = { ...pod.pos };
  input.actions.tetherFire = true;
  host.step(1);
  input.actions.tetherFire = false;
  host.step(1);
  const denial = host.runtime.getSystem('tetherGameplay')._lastLatchDenial;
  assert.equal(state.player.tether.targetId, pod.id,
    'the pilot ropes the titled pod (' + (denial?.reason ?? state.player.tether.phase) + ', ' +
    Math.round(dist(player.pos, pod.pos)) + ' m)');
  player.pos = { x: pod.pos.x - 18, z: pod.pos.z };
  host.step(2);
  if (state.player.tether.active) {
    input.actions.tetherFire = true;
    host.step(1);
    input.actions.tetherFire = false;
  }
  host.step(2);
}

// A real saver on a host, wired the way saveSystem wires itself: its
// _callSerialize/_callDeserialize resolve systems through the registry.
function saverFor(host) {
  const saver = Object.create(save);
  saver.state = host.state;
  saver.registry = { get: (name) => host.runtime.getSystem(name) };
  return saver;
}

async function bootYard(seed, { simTime = null, savedWorld = null } = {}) {
  const host = await bootRealPath({
    seed,
    systems: SYSTEMS,
    hulls: [{ hullId: 'ship_kestrel', pos: playerGlobal, rot: 0, isPlayer: true, factionId: 'faction_free' }],
  });
  const state = host.state;
  if (simTime != null) {
    state.simTime = simTime;
    state.tick = Math.round(simTime * 60);
  }
  if (savedWorld) {
    // Real load chain: saveSystem's world deserialize restores the discovery
    // ledger wholesale, then the real sector entry rematerializes the yard.
    saverFor(host)._callDeserialize('world', JSON.parse(JSON.stringify(savedWorld)));
  }
  // Real sector entry through the world owner: station_tethys and the yard
  // mint from the sector catalog, no hand-set sector or hand-spawned station.
  host.runtime.getSystem('world').enterSector(SECTOR);
  assert.equal(state.world.currentSectorId, SECTOR, 'real sector entry lands in Tethys Junction');
  assert.ok(state.entityList.some((e) => e.type === 'station' && e.data && e.data.stationId === 'station_tethys'),
    'real sector entry spawned station_tethys');
  // Stage the pilot at the test's start pose (staging only; the entry was real).
  host.player.pos = { ...playerGlobal };
  host.player.vel = { x: 0, z: 0 };
  return host;
}

test('the yard runs: freight bodies circulate on both loops with a crew on station', LONG, async () => {
  let host;
  try {
    host = await bootYard(7101, { simTime: 120 });
    const state = host.state;
    const events = { derailed: [], rerailed: [], toast: [], law: [], voiceSurface: [] };
    host.bus.on('tethysSwitchyard:derailed', (p) => events.derailed.push(p));
    host.bus.on('tethysSwitchyard:rerailed', (p) => events.rerailed.push(p));
    host.bus.on('toast', (p) => events.toast.push(p));
    host.bus.on('law:reportIncidentReceipt', (p) => events.law.push(p));
    host.bus.on('voice:surface', (p) => events.voiceSurface.push(p));

    host.step(120); // 2 s: the yard materializes on sector entry
    const cars0 = carsOf(state);
    assert.equal(cars0.length, SWITCHYARD_CARS.length, 'five freight bodies live on the loops');
    assert.equal(crewOf(state).length, 2, 'two crew ships on station');
    assert.ok(cars0.every((e) => e.type === 'payload' && e.data.payloadType === 'switchyard_freight'),
      'freight bodies are real payload-type physics bodies');
    assert.equal(tugsOf(state).length, 2, 'two real freight tugs shuttle the yard lane');
    assert.equal(state.entityList.filter((e) => e.data && e.data.payloadType === 'switchyard_rail').length, 8,
      'lit rail strips minted along both loops');
    // Manifest order proof: the yard system is registered ahead of fields/physics.
    const order = PRODUCTION_UPDATE_ORDER;
    assert.ok(order.indexOf('environmentalMachinery') > -1
      && order.indexOf('environmentalMachinery') < order.indexOf('fields')
      && order.indexOf('fields') < order.indexOf('physics')
      && order.includes('world') && order.includes('barkDirector') && order.includes('voiceArbiter'),
      'manifest carries the yard route in production order');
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

    // Inert impactors never derail (item 3): a rock attacker routed through
    // the real combat kernel hurts the spur car but names no ship attacker.
    const combatSys0 = host.runtime.getSystem('combat');
    const kernel0 = combatSys0 && (combatSys0.kernel || (typeof combatSys0.ensureKernel === 'function' ? combatSys0.ensureKernel() : null));
    assert.ok(kernel0 && typeof kernel0.routeDamage === 'function', 'live combat kernel available for inert check');
    const spurTarget = carById(state, 'spur_car_0');
    const rock = host.runtime.spawn({
      type: 'payload', pos: { x: spurTarget.pos.x + 40, z: spurTarget.pos.z },
      radius: 8, hull: 80, hullMax: 80, data: { payloadType: 'rock' },
    });
    assert.ok(rock, 'rock body spawned for inert-impact check');
    const rockShot = scalarHitToDamagePacket({
      damage: 9, damageType: 'kinetic', pos: { x: spurTarget.pos.x, z: spurTarget.pos.z },
      source: { kind: 'collision' },
    });
    rockShot.flags = { allowAnyTarget: true, ignoreFriendlyFire: true };
    const rockRouted = kernel0.routeDamage({
      attackerId: rock.id, targetId: spurTarget.id, packet: rockShot,
      origin: { kind: 'collision' },
    });
    assert.ok(rockRouted && rockRouted.ok !== false, `rock hit routed: ${JSON.stringify(rockRouted && rockRouted.reason)}`);
    host.step(60);
    assert.equal(ledgerOf(state).cars.spur_car_0.state, 'railed', 'rock impact did NOT derail the spur car');
    assert.equal(events.derailed.length, 0, 'no derail receipt from an inert impactor');
    // Bare hull loss (the old poll path) also never derails.
    spurTarget.hull = Math.max(2, (Number(spurTarget.hull) || 100) - 25);
    host.step(60);
    assert.equal(ledgerOf(state).cars.spur_car_0.state, 'railed', 'inert hull loss did NOT derail (poll tracks only)');

    // Stage tug_a on the west approach, 220 WU short of its stop line, headed in.
    const tugA0 = tugsOf(state).find((e) => e.data.switchyardTugId === 'tug_a');
    assert.ok(tugA0, 'tug_a live');
    tugA0.pos = { x: 12558 - 220, z: 8792 };
    tugA0.vel = { x: 40, z: 0 };
    tugA0.data.switchyardTugDir = 1;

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
    // The hail is also spoken: it crossed the real bark director admission onto
    // the voice arbiter (surfaced voice or a queued/active arbiter line).
    host.step(30);
    const arbiter = host.runtime.getSystem('voiceArbiter');
    const queued = arbiter && arbiter.queue
      ? [arbiter.queue.active, ...(arbiter.queue.pending || [])].filter(Boolean).map((q) => String(q.id || ''))
      : [];
    const barkRuntime = state.barkDirector || {};
    const barkTextLogged = JSON.stringify(barkRuntime).includes('main_car_0');
    assert.ok(events.voiceSurface.some((p) => String(p.id || '').startsWith('switchyardHail:main_car_0'))
      || queued.some((id) => id.startsWith('switchyardHail:main_car_0'))
      || barkTextLogged,
      `crew hail admitted through barkDirector (surface=${events.voiceSurface.length} queued=${queued.join(',')} logged=${barkTextLogged})`);

    // Cargo spilled as an ordinary owned jettison pod (the robbery body).
    const pod = state.entityList.find((e) => e.alive !== false && e.type === 'payload'
      && e.data && e.data.payloadType === 'jettisoned_cargo' && String(e.data.ownerId) === 'station_tethys');
    assert.ok(pod, `derail spilled an owned cargo pod beside the car (pod=${JSON.stringify(pod && pod.data)})`);
    assert.ok(dist(pod.pos, target.pos) < 120, 'the pod lies beside the derailed car');

    // Crew flies to the fault (bounded wait: arrival time is flight-model
    // dependent, the assertion is that it gets there and holds station).
    host.step(60 * 45, {
      after: () => {
        const c = crewOf(state).find((e) => e.data.intent && e.data.intent.switchyardFaultId === 'main_car_0');
        return c && dist(c.pos, target.pos) < 200 ? false : undefined;
      },
    });
    const faultCrew = crewOf(state).find((e) => e.data.intent && e.data.intent.switchyardFaultId === 'main_car_0');
    assert.ok(faultCrew, 'a crew ship took the fault intent');
    assert.ok(dist(faultCrew.pos, target.pos) < 200,
      `crew reached the fault (dist ${dist(faultCrew.pos, target.pos).toFixed(1)})`);

    const lawBefore = events.law.length;
    takeSpilledPod(host, pod);
    const receipt = events.law.slice(lawBefore).find((p) => p.kind === 'payload_theft');
    assert.ok(receipt, `law judged the scoop: ${JSON.stringify(events.law.slice(lawBefore))}`);
    assert.equal(receipt.accepted, true, 'witnessed theft accepted as a crime');
    assert.equal(receipt.validatedWitnessedTheft, true);
    assert.equal(receipt.stationId, 'station_tethys');

    // The queue: the car behind the derailed slot stops at the gap while the
    // spur loop keeps circulating. Bounded wait until the follower closes.
    const qCar = carById(state, 'main_car_2');
    const qSpur = carById(state, 'spur_car_0');
    let qPose = null;
    for (let attempt = 0; attempt < 12; attempt++) {
      host.step(300); // 5 s chunks until the follower stops advancing
      const before = { x: qCar.pos.x, z: qCar.pos.z };
      host.step(120);
      if (dist(qCar.pos, before) < 3) break;
      if (attempt === 11) qPose = before;
    }
    qPose = { car: { x: qCar.pos.x, z: qCar.pos.z }, spur: { x: qSpur.pos.x, z: qSpur.pos.z } };
    host.step(180); // 3 s window
    assert.ok(dist(qCar.pos, qPose.car) < 3,
      `queued car holds behind the blockage (moved ${dist(qCar.pos, qPose.car).toFixed(2)} WU)`);
    assert.ok(dist(qSpur.pos, qPose.spur) > 30,
      `the other loop keeps working (spur moved ${dist(qSpur.pos, qPose.spur).toFixed(1)} WU)`);

    // Real ships queue (item 2): tug_a holds short of the west stop line while
    // the main loop is blocked, and stays held while the blockage lasts.
    const tugHolding = () => tugsOf(state).find((e) => e.data.switchyardHold === true);
    let heldTug = tugHolding();
    if (!heldTug) {
      host.step(60 * 120, {
        after: () => (tugHolding() ? false : undefined),
      });
      heldTug = tugHolding();
    }
    assert.ok(heldTug, `a real freight tug holds short of the blocked rail (tugs=${JSON.stringify(tugsOf(state).map((e) => [e.data.switchyardTugId, Math.round(e.pos.x), Math.round(e.pos.z), e.data.switchyardHold]))})`);
    const holdPose = { x: heldTug.pos.x, z: heldTug.pos.z };
    host.step(180);
    assert.ok(dist(heldTug.pos, holdPose) < 14,
      `held tug stays at the stop line (moved ${dist(heldTug.pos, holdPose).toFixed(1)} WU in 3 s)`);
    assert.equal(heldTug.data.switchyardHold, true, 'held tug still flagged held');

    // Continue carries each live, owner-tagged payload for this visit. The
    // discovery ledger below is still the authority when returning to the sector.
    const saver = saverFor(host);
    const slice = saver._serializeEntities();
    const freightRows = slice.persistent.filter(row => row.data?.switchyardCarId);
    assert.equal(freightRows.length, SWITCHYARD_CARS.length);
    for (const car of carsOf(state)) {
      const row = freightRows.find(r => r.data.switchyardCarId === car.data.switchyardCarId);
      assert.equal(row?.id, car.id, 'the visit row retains the current body id');
      assert.notEqual(row.flags?.persistent, true, 'no permanent copies of rail cars');
      assert.equal(row.data.ownerId, TETHYS_SWITCHYARD.ownerId);
      assert.equal(row.data.switchyardDerailed, car.data.switchyardDerailed);
      assert.deepEqual(row.pos, { x: car.pos.x, z: car.pos.z });
      assert.deepEqual(row.vel, { x: car.vel.x, z: car.vel.z });
    }
    // Real save round trip: saveSystem's own world serializer clones the
    // discovery ledger (with the yard row) into the envelope slice.
    const savedWorld = saver._callSerialize('world');
    assert.ok(savedWorld && savedWorld.discovery && savedWorld.discovery[SECTOR],
      'real world save slice carries the discovery bucket');
    const savedLedger = savedWorld.discovery[SECTOR].switchyard;
    const savedAt = state.simTime;
    const responderId = faultCrew.data.switchyardCrewId;
    const responder = savedLedger.crew[responderId];
    assert.ok(Number.isFinite(responder?.pos?.x) && Number.isFinite(responder?.pos?.z),
      'the active repair crew has a saved position');
    assert.ok(dist(responder.pos, faultCrew.pos) < 5, 'the save keeps progress along the repair flight');
    assert.equal(savedLedger.cars.main_car_0.state, 'derailed', 'save caught the yard mid-derail');

    // Re-rail arrives on schedule (derailedAt + reRailAfterS, crew tow).
    host.step(60 * 140, {
      after: () => (ledgerOf(state).cars.main_car_0.state === 'railed' ? false : undefined),
    });
    assert.equal(events.rerailed.length, 1, 'the crew re-railed the car');
    assert.equal(ledgerOf(state).cars.main_car_0.state, 'railed');
    assert.ok(events.toast.some((p) => p.text.includes('back on the main loop')), 're-rail toast speaks');
    // Item 4: a re-railed car is whole again — full hull in ledger and body,
    // even though the shot that derailed it took hull off both. (A tick or
    // two of grace: a body reminting on a later tick still reads whole.)
    host.step(60);
    assert.equal(ledgerOf(state).cars.main_car_0.hull, TETHYS_SWITCHYARD.carHull, 'ledger hull restored on re-rail');
    const rerailedBody = carById(state, 'main_car_0');
    assert.ok(rerailedBody, 're-railed car body live');
    assert.equal(rerailedBody.hull, TETHYS_SWITCHYARD.carHull, 'body hull restored on re-rail');
    assert.deepEqual(events.derailed.map(event => event.carId), ['main_car_0'],
      'approaching freight tugs stop without ramming the next car off the rail');
    // Item 2 resume: the held tug pulls away from the stop line once clear.
    const resumePose = { x: heldTug.pos.x, z: heldTug.pos.z };
    host.step(600);
    assert.ok(dist(heldTug.pos, resumePose) > 30,
      `held tug resumed after re-rail (moved ${dist(heldTug.pos, resumePose).toFixed(1)} WU in 10 s)`);
    assert.notEqual(heldTug.data.switchyardHold, true, 'resumed tug no longer held');

    // Sector leave through the real world entry retires every yard body;
    // return remints from the ledger.
    host.runtime.getSystem('world').enterSector('sector_helios_prime');
    host.step(60);
    assert.equal(carsOf(state).length, 0, 'sector exit leaves no freight bodies');
    assert.equal(crewOf(state).length, 0, 'sector exit leaves no crew bodies');
    assert.equal(tugsOf(state).length, 0, 'sector exit leaves no tug bodies');
    const updatedBeforeReturn = ledgerOf(state).updatedAtS;
    host.runtime.getSystem('world').enterSector(SECTOR);
    host.step(120);
    assert.equal(carsOf(state).length, SWITCHYARD_CARS.length, 'return remints exactly the yard, no duplicates');
    assert.equal(new Set(carsOf(state).map((e) => e.data.switchyardCarId)).size, SWITCHYARD_CARS.length);
    assert.ok(state.simTime > updatedBeforeReturn, 'the clock kept moving while away');
    host.dispose();
    host = null;

    // Load at the saved hour through the real world deserialize + sector
    // entry (bootYard does both): mid-derail restores exactly, then re-rails
    // on the same schedule.
    host = await bootYard(7101, { simTime: savedAt, savedWorld });
    const state2 = host.state;
    // With the freight car no longer vacuumed during the robbery it stays
    // derailed and drifts to its saved far pose; stage the pilot at the yard so
    // the crew ship runs at active flight range to reach the fault and re-rail it.
    if (savedLedger.cars.main_car_0.pos) {
      // Stay in sensor range without spawning the pilot inside the car being repaired.
      const fault = savedLedger.cars.main_car_0.pos;
      host.player.pos = { x: fault.x + 120, z: fault.z };
      host.player.vel = { x: 0, z: 0 };
    }
    const events2 = { rerailed: [] };
    host.bus.on('tethysSwitchyard:rerailed', (p) => events2.rerailed.push(p));
    const findResponder = () => crewOf(state2).find(e => e.data.switchyardCrewId === responderId);
    host.step(1);
    const restoredCrew = findResponder();
    // The ledger records the exact spawn pose before contact resolution moves the hull.
    assert.deepEqual(ledgerOf(state2).crew[responderId].pos, responder.pos);
    assert.ok(restoredCrew && dist(restoredCrew.pos, responder.pos) <= restoredCrew.radius + 1,
      'the assigned crew resumes within one hull radius of the saved position');
    host.step(119);
    const reminted = carsOf(state2);
    assert.equal(reminted.length, SWITCHYARD_CARS.length, 'load remints the yard whole');
    assert.equal(new Set(reminted.map((e) => e.data.switchyardCarId)).size, SWITCHYARD_CARS.length, 'no duplicate bodies after load');
    const restored0 = carById(state2, 'main_car_0');
    assert.ok(restored0, 'derailed car restored as a body');
    assert.equal(ledgerOf(state2).cars.main_car_0.state, 'derailed', 'mid-derail state survives save/load');
    assert.ok(dist(restored0.pos, savedLedger.cars.main_car_0.pos) < 90,
      `restored beside its drift pose (dist ${dist(restored0.pos, savedLedger.cars.main_car_0.pos).toFixed(1)})`);
    // Item 4 respawn: the reminted derailed body is whole, not the saved
    // shot-damaged hull.
    assert.equal(restored0.hull, TETHYS_SWITCHYARD.carHull, 'respawned car body at full hull');
    assert.equal(ledgerOf(state2).cars.main_car_0.hull, TETHYS_SWITCHYARD.carHull, 'respawned ledger hull whole');
    host.step(60 * 160, {
      after: () => (ledgerOf(state2).cars.main_car_0.state === 'railed' ? false : undefined),
    });
    assert.equal(ledgerOf(state2).cars.main_car_0.state, 'railed', 'restored car re-rails on schedule ' + JSON.stringify({car: restored0.pos, pilot: host.player.pos, crew: findResponder()?.pos, duty: ledgerOf(state2).crew[responderId]}));
    assert.equal(events2.rerailed.length, 1);

    // Kill-respawn hull (item 4): a spur car killed outright remints whole.
    const killTarget = carById(state2, 'spur_car_1');
    assert.ok(killTarget, 'spur_car_1 live for kill check');
    killTarget.hull = 1;
    const killKernel = host.runtime.getSystem('combat');
    const kk = killKernel && (killKernel.kernel || (typeof killKernel.ensureKernel === 'function' ? killKernel.ensureKernel() : null));
    const killShot = scalarHitToDamagePacket({
      damage: 999, damageType: 'kinetic', pos: { x: killTarget.pos.x, z: killTarget.pos.z },
      source: { kind: 'weapon_hit' },
    });
    killShot.flags = { allowAnyTarget: true, ignoreFriendlyFire: true };
    kk.routeDamage({ attackerId: host.player.id, targetId: killTarget.id, packet: killShot, origin: { kind: 'weapon', weaponId: null } });
    host.step(120);
    const remintedSpur = carById(state2, 'spur_car_1');
    assert.ok(remintedSpur, 'killed spur car reminted as a body');
    assert.equal(remintedSpur.hull, TETHYS_SWITCHYARD.carHull, 'kill-respawned car at full hull');

    // Ramming head-on tears the car off its loop too (the physics-impact door).
    const ramEvents = [];
    host.bus.on('tethysSwitchyard:derailed', (p) => ramEvents.push(p));
    const mainLoop = TETHYS_SWITCHYARD.loops.find((l) => l.id === 'main');
    const player2 = host.player;
    // Re-aim each chunk: the flight owner brakes a coasting hull, so staging
    // is renewed until the head-on contact lands (the contact itself is real).
    for (let attempt = 0; attempt < 24 && ledgerOf(state2).cars.main_car_0.state !== 'derailed'; attempt++) {
      const ramPt = switchyardLoopPoint(mainLoop, ledgerOf(state2).cars.main_car_0.s, {});
      player2.pos = { x: ramPt.x + ramPt.dirX * 130, z: ramPt.z + ramPt.dirZ * 130 };
      player2.vel = { x: -ramPt.dirX * 110, z: -ramPt.dirZ * 110 };
      player2.rot = Math.atan2(-ramPt.dirZ, -ramPt.dirX);
      host.step(45);
    }
    assert.equal(ledgerOf(state2).cars.main_car_0.state, 'derailed', 'head-on ram derailed the car');
    assert.ok(ramEvents.some((p) => p.carId === 'main_car_0' && p.cause === 'ram'),
      `ram derail receipt: ${JSON.stringify(ramEvents)}`);
    host.dispose();
    host = null;
  } finally {
    host?.dispose();
  }
});

// CX-fh2-u-switchyard-rails: the rail entities the yard system mints must reach
// the renderer draw-ready with their TRUE drawn envelope. Before the fix the
// entity carried only its 13 WU collision radius, so activity classification
// and every render cull gate (presence, live glass, residency) saw a dot at
// the segment midpoint and never submitted the 560 WU strip.
test('rail entities reach the renderer draw list with their true envelope', LONG, async () => {
  const host = await bootYard(7101, { simTime: 120 });
  try {
    host.step(120);
    const state = host.state;
    const rails = state.entityList.filter((e) => e.data && e.data.payloadType === 'switchyard_rail' && e.alive !== false);
    assert.equal(rails.length, 8, 'eight real rail entities minted by the yard system');
    const vf = createVisualFactory();
    for (const rail of rails) {
      const half = rail.data.railLength / 2;
      assert.ok(rail.data.visualRadius >= half - 0.001,
        `${rail.data.switchyardRailId} declares presence half-length (${rail.data.visualRadius} >= ${half})`);
      assert.ok(entityPresenceRadius(rail) >= half - 0.001,
        `${rail.data.switchyardRailId} presence radius covers its drawn strip`);
      const root = vf.build(rail);
      assert.ok(root, `${rail.data.switchyardRailId} builds a visual through the real producer entity`);
      const bounds = root.userData && root.userData.visualBounds;
      assert.ok(bounds && Math.abs(bounds.size[0] - rail.data.railLength) < 0.01,
        `${rail.data.switchyardRailId} visualBounds span the segment (${JSON.stringify(bounds && bounds.size)})`);
      assert.ok(entityVisualCullRadius(rail, root) >= half - 0.01,
        `${rail.data.switchyardRailId} cull radius covers its drawn strip`);
      const lines = [], ties = [];
      root.updateMatrixWorld(true);
      root.traverseVisible((o) => {
        if (!o.isMesh) return;
        assert.equal(o.frustumCulled, false, 'no rail leaf can be culled at the midpoint');
        assert.equal(o.material.isMeshStandardMaterial, true);
        const { attributes, index, userData } = o.geometry;
        const lit = o.material.emissive.r > 0 && o.material.emissiveIntensity > 0;
        for (const { name, start, count } of userData.parts) {
          if (name !== 'SwitchyardRailLine' && name !== 'SwitchyardRailTie') continue;
          const box = new THREE.Box3(), p = new THREE.Vector3();
          for (let i = start; i < start + count; i++) {
            box.expandByPoint(p.fromBufferAttribute(attributes.position, index.getX(i)).applyMatrix4(o.matrixWorld));
          }
          const center = box.getCenter(new THREE.Vector3());
          const size = box.getSize(new THREE.Vector3()).toArray().map(n => +n.toFixed(3));
          (name === 'SwitchyardRailLine' ? lines : ties).push({ center, size, lit });
        }
      });
      assert.deepEqual(lines.map(l => l.center.z).sort((a,b) => a-b), [-6.5,6.5]);
      for (const line of lines) {
        assert.equal(line.lit, true);
        assert.deepEqual(line.size, [rail.data.railLength, .9, 1.4]);
      }
      assert.equal(ties.length, 16);
      ties.sort((a,b) => a.center.x - b.center.x).forEach(({ center, size, lit }, i) => {
        assert.deepEqual(size, [3, .7, 20]);
        assert.ok(Math.abs(center.x - rail.data.railLength * (-.46 + i*.06)) < .001);
        assert.equal(lit, i % 4 === 3, 'every fourth tie carries the amber gear-tick');
      });
    }
  } finally {
    host.dispose();
  }
});

// CX-fh2-u-switchyard-rails-2: a real yard rail entity must reach a DRAWN mesh
// through the renderer's own path, not just the builder. The browser probe
// (scene-dump.json in the rails-2 run) proved the still's rail roots bind
// on-glass and stay submitted but NEVER enter live geometry admission: not
// latched geometryPending (on-glass binds skip the latch), never resident,
// hasAdmission=false after 1562 settle frames — while cars that bound
// off-glass latched, enqueued and drew. The sweep only enqueued latched
// roots, so on-glass rails stranded with unuploaded geometry forever.
test('rail entities reach the renderer draw path: posed, submitted, admission-due until resident', LONG, async () => {
  const host = await bootYard(7101, { simTime: 120 });
  try {
    host.step(120);
    const state = host.state;
    const rails = state.entityList.filter((e) => e.data && e.data.payloadType === 'switchyard_rail' && e.alive !== false);
    assert.equal(rails.length, 8, 'eight real rail entities minted by the yard system');
    // Root-cause pin (browser probe): the generic payload packaged override
    // swapped both rails and freight cars for a cargo pod and suppressed the
    // factory leaves at swap. Both must retain their own running gear.
    for (const rail of rails) {
      assert.equal(packagedPropSpec(rail), null,
        `${rail.data.switchyardRailId} keeps its factory rail strip (no generic pod swap)`);
    }
    const cars = state.entityList.filter((e) => e.data && e.data.payloadType === 'switchyard_freight' && e.alive !== false);
    assert.ok(cars.length > 0 && cars.every((c) => packagedPropSpec(c) === null),
      'freight cars keep their lights and running gear through package admission');
    // The renderer's presentation route: journal collect -> presentation
    // world -> fence pack -> snapshot pose onto the factory-built root.
    const world = createPresentationWorld();
    world.rebuildFromEntities(collectJournalPresentationEntities(state));
    const fence = createDisplaySample();
    fence.publish(world, state.simTime || 120, 1);
    const snapshot = fence.latestSnapshot();
    assert.ok(snapshot, 'fence committed a snapshot');
    const vf = createVisualFactory();
    const due = entityMeshVisibility.liveGeometryAdmissionDue;
    assert.equal(typeof due, 'function',
      'renderer sweep exposes the live-geometry admission predicate (missing before the rails-2 fix)');
    // Build every root BEFORE any residency stamping: segments share cached
    // geometries by length, so stamping one rail's lane prepare would mark its
    // same-length twin resident too (exactly how the real lane behaves).
    const built = rails.map((rail) => {
      const root = vf.build(rail);
      assert.ok(root, `${rail.data.switchyardRailId} builds through the factory dispatch`);
      const posed = applySnapshotPoseToMesh(root, snapshot, rail.id, { x: 0, y: 0, z: 0 });
      assert.equal(posed, true, `${rail.data.switchyardRailId} is posed from the fence snapshot`);
      const onGlass = rootOnLiveGlass(
        { x: root.position.x, z: root.position.z, glassHalfX: 400, glassHalfZ: 300 },
        null, root.position, entityVisualCullRadius(rail, root));
      assert.equal(onGlass, true, `${rail.data.switchyardRailId} sits on the live glass at its drawn envelope`);
      assert.equal(shouldSubmitEntityMesh({
        entityId: rail.id, snapshotMissing: !posed, onLiveGlass: onGlass, hidden: false,
        presentationTier: rail.activity && rail.activity.presentationTier,
      }), true, `${rail.data.switchyardRailId} submits in the sweep`);
      return { rail, root };
    });
    for (const { rail, root } of built) {
      // The stranded still state, measured on the real root: fresh factory
      // geometry is unresident and the root carries no pending latch.
      assert.equal(hasUnresidentGeometry(root), true,
        `${rail.data.switchyardRailId} fresh geometry starts unresident`);
      assert.equal(root.userData.geometryPending === true, false,
        `${rail.data.switchyardRailId} on-glass build carries no geometryPending latch`);
      assert.equal(due({
        mode: 'flight', firstPlayableFinite: true,
        geometryPending: root.userData.geometryPending === true,
        resident: root.userData.spacefaceGeometryResident === true,
        unresidentGeometry: hasUnresidentGeometry(root),
      }), true, `${rail.data.switchyardRailId} is due for live geometry admission in the sweep (the missing arm)`);
    }
    // Lane prepare stamps the geometries resident (renderer onReady); after
    // that the roots leave the admission queue and their leaves draw.
    for (const { rail, root } of built) {
      root.traverse((o) => { if (o.isMesh) stampGeometryGpuResident(o.geometry); });
      root.userData.spacefaceGeometryResident = true;
      assert.equal(hasUnresidentGeometry(root), false,
        `${rail.data.switchyardRailId} geometry resident after lane prepare`);
      assert.equal(due({
        mode: 'flight', firstPlayableFinite: true,
        geometryPending: root.userData.geometryPending === true,
        resident: root.userData.spacefaceGeometryResident === true,
        unresidentGeometry: hasUnresidentGeometry(root),
      }), false, `${rail.data.switchyardRailId} leaves the admission queue once resident`);
    }
  } finally {
    host.dispose();
  }
});

// CX-fh2-u-switchyard-rails-F (D2): the admission arm must be proven through
// the REAL renderer sweep, not by calling the predicate with hand-built
// inputs. Boot the yard through its producer, build the real rail roots,
// bind them in a presentation world, run render.syncEntityViews, and assert
// the roots reach the live-geometry admission lane and become resident —
// with no hand-set residency flag and no hand-built unresident verdict.
test('rail roots enter live geometry admission through the renderer submit sweep and become resident', LONG, async () => {
  const host = await bootYard(7101, { simTime: 120 });
  try {
    host.step(120);
    const state = host.state;
    const rails = state.entityList.filter((e) => e.data && e.data.payloadType === 'switchyard_rail' && e.alive !== false);
    assert.equal(rails.length, 8, 'eight real rail entities minted by the yard system');
    // Factory geometries are cached module-wide and the draw-path test above
    // stamped its own roots resident; a fresh residency context makes the
    // shared stamps stale again, exactly like a context loss before flight.
    invalidateResidencyContextGeneration();
    const world = createPresentationWorld();
    world.rebuildFromEntities(collectJournalPresentationEntities(state));
    const fence = createDisplaySample();
    fence.publish(world, state.simTime || 120, 1);
    const snapshot = fence.latestSnapshot();
    assert.ok(snapshot, 'fence committed a snapshot');
    const vf = createVisualFactory();
    const scene = new THREE.Scene();
    const meshes = new Map();
    const built = rails.map((rail) => {
      const root = vf.build(rail);
      assert.ok(root, `${rail.data.switchyardRailId} builds through the factory dispatch`);
      assert.equal(root.userData.geometryPending === true, false,
        `${rail.data.switchyardRailId} carries no pending latch (on-glass build)`);
      assert.equal(root.userData.spacefaceGeometryResident === true, false,
        `${rail.data.switchyardRailId} starts with no hand-set resident flag`);
      assert.equal(hasUnresidentGeometry(root), true,
        `${rail.data.switchyardRailId} fresh geometry is unresident on the real root`);
      const handle = world.handleForEntityId(rail.id);
      assert.ok(handle, `${rail.data.switchyardRailId} is in the presentation world`);
      const posed = applySnapshotPoseToMesh(root, snapshot, rail.id, { x: 0, y: 0, z: 0 });
      assert.equal(posed, true, `${rail.data.switchyardRailId} is posed from the fence snapshot`);
      scene.add(root);
      world.bindMesh(handle, root, rail);
      meshes.set(rail.id, root);
      return { rail, root, handle };
    });
    // The admission lane with the renderer's wiring shape: prepare uploads
    // (stamps leaf geometries), onReady clears pending and sets resident.
    // The sweep only enqueues; residency below is the lane's doing.
    const completions = [];
    const readyIds = [];
    const admissions = createLiveGeometryAdmissionQueue({
      compile: async () => {},
      prepare: async (root) => {
        root.traverse((o) => { if (o.isMesh) stampGeometryGpuResident(o.geometry); });
      },
      yieldToMain: () => new Promise((resolve) => setImmediate(resolve)),
      isActive: (entity, root) => !!entity && entity.alive !== false && meshes.get(entity.id) === root,
      onReady: (entity, root) => {
        root.userData.geometryPending = false;
        root.userData.spacefaceGeometryResident = true;
        readyIds.push(entity.id);
      },
      onError: (error, entity) => assert.fail(`admission lane failed for ${entity && entity.id}: ${error && error.stack || error}`),
    });
    const visible = built.map((b) => b.handle);
    const query = {
      visibleCount: visible.length,
      visibleSlots: visible.map((h) => h.slot),
      visibleGenerations: visible.map((h) => h.generation),
      hiddenCount: 0, hiddenSlots: [], hiddenGenerations: [],
      candidateCount: visible.length, culledCount: 0,
    };
    const anchor = built[0].rail;
    const renderState = stageLoadSession({ 'paint.firstPlayableFrameAt': 1 });
    const owner = Object.assign(Object.create(render), {
      state: {
        mode: 'flight',
        simTime: state.simTime || 120,
        playerId: host.player.id,
        world: state.world,
        camera: state.camera,
        settings: state.settings,
        render: renderState,
        entities: new Map([[host.player.id, host.player], ...built.map((b) => [b.rail.id, b.rail])]),
      },
      scene,
      _meshes: meshes,
      _frameMembrane: { origin: { x: 0, z: 0 }, toLocal: (pos, out) => Object.assign(out, pos) },
      _snapshotFence: fence,
      _snapshotPresentationSequence: fence.sequence,
      _snapshotPresentationAlpha: 0.25,
      _presentationWorld: world,
      _presentationQueryOptions: {},
      _presentationQueries: { query: () => query },
      _entityViewCullBounds: () => ({
        x: anchor.pos.x, z: anchor.pos.z, halfX: 1e9, halfZ: 1e9, glassHalfX: 1e9, glassHalfZ: 1e9,
      }),
      _entityFrame: createRenderEntityFrame(),
      _entityViewDiagnostics: {},
      _hlodDiagnostics: {},
      _syncShadowCasterPolicyChecked: () => null,
      _liveGeometryAdmissions: {
        enqueue: (entity, root) => {
          const completion = admissions.enqueue(entity, root);
          completions.push(completion);
          return completion;
        },
      },
    });
    // The real submit sweep: pose, submit verdict, admission arm, one pass.
    owner.syncEntityViews(1);
    assert.equal(completions.length, built.length,
      `every rail root reached the admission lane from the sweep (${completions.length}/${built.length})`);
    const settled = await Promise.all(completions);
    assert.deepEqual(settled, built.map(() => true), 'every rail admission settled ready');
    assert.deepEqual(
      [...readyIds].sort((a, b) => a - b),
      built.map((b) => b.rail.id).sort((a, b) => a - b),
      'the lane readied every rail root',
    );
    for (const { rail, root } of built) {
      assert.equal(root.visible, true, `${rail.data.switchyardRailId} submits in the sweep`);
      assert.equal(root.userData.spacefaceGeometryResident === true, true,
        `${rail.data.switchyardRailId} became resident through the lane`);
      assert.equal(hasUnresidentGeometry(root), false,
        `${rail.data.switchyardRailId} geometry resident after lane prepare`);
    }
    // Resident roots cost one flag read: a second sweep enqueues nothing.
    completions.length = 0;
    owner.syncEntityViews(1);
    assert.equal(completions.length, 0, 'resident rail roots do not re-enter the admission lane');
  } finally {
    host.dispose();
  }
});

// SWITCHYARD-SCOOP-1: a freight car is a heavy rail body — towed with the
// rope or robbed through its spilled pods, never vacuumed whole by the scoop
// or pickup magnet. Parked on a derailed car for 120 ticks the pilot gets
// nothing; a deliberate run into the spilled pod still collects and is judged.
test('a derailed freight car is never vacuumed; its spilled pod is still deliberate theft', LONG, async () => {
  const host = await bootYard(7101, { simTime: 120 });
  try {
    const state = host.state;
    const events = { collected: [], law: [], derailed: [] };
    host.bus.on('pickup:collected', (p) => events.collected.push(p));
    host.bus.on('law:reportIncidentReceipt', (p) => events.law.push(p));
    host.bus.on('tethysSwitchyard:derailed', (p) => events.derailed.push(p));
    host.step(120);
    const station = state.entityList.find((e) => e.data && e.data.stationId === 'station_tethys');
    assert.ok(station, 'station_tethys is live');
    // Pick the main-loop car nearest the station so the extra parked ticks keep
    // its spilled pod inside Tethys jurisdiction for the theft judgement.
    const car = carsOf(state)
      .filter((e) => e.data.switchyardCarId.startsWith('main_car_'))
      .sort((a, b) => dist(a.pos, station.pos) - dist(b.pos, station.pos))[0];
    assert.ok(car, 'a main-loop freight car found on the loop');
    const carId = car.data.switchyardCarId;
    const payloadBefore = { ...car.data.salvagePool };
    assert.ok(Object.keys(payloadBefore).length > 0, 'freight car carries its payload before derail');

    // Derail through the real combat kernel: the live producer the yard listens to.
    const combatSys = host.runtime.getSystem('combat');
    const kernel = combatSys && (combatSys.kernel || (typeof combatSys.ensureKernel === 'function' ? combatSys.ensureKernel() : null));
    assert.ok(kernel && typeof kernel.routeDamage === 'function', 'live combat kernel available');
    const shot = scalarHitToDamagePacket({
      damage: 5, damageType: 'kinetic', pos: { x: car.pos.x, z: car.pos.z },
      source: { kind: 'weapon_hit' },
    });
    shot.flags = { allowAnyTarget: true, ignoreFriendlyFire: true };
    const routed = kernel.routeDamage({
      attackerId: host.player.id, targetId: car.id, packet: shot,
      origin: { kind: 'weapon', weaponId: null },
    });
    assert.ok(routed && routed.ok !== false, `shot routed: ${JSON.stringify(routed && routed.reason)}`);
    host.step(30);
    assert.equal(events.derailed.length, 1, 'the yard derailed the car on the shot');
    const pod = state.entityList.find((e) => e.alive !== false && e.type === 'payload'
      && e.data && e.data.payloadType === 'jettisoned_cargo' && String(e.data.ownerId) === 'station_tethys');
    assert.ok(pod, 'derail spilled an owned cargo pod beside the car');

    // Park the pilot on the derailed car for 120 ticks with no input: the
    // pickup pass runs every tick but must skip the car body entirely. Stay on
    // the far side of the car from the spilled pod so the deliberate-run test
    // below still has a pod to scoop.
    const parkingCollected = events.collected.length;
    const parkingLaw = events.law.length;
    writeRealPathInput(state, {});
    for (let i = 0; i < 120; i++) {
      const awayX = car.pos.x - pod.pos.x;
      const awayZ = car.pos.z - pod.pos.z;
      const awayLen = Math.hypot(awayX, awayZ) || 1;
      host.player.pos = { x: car.pos.x + (awayX / awayLen) * 30, z: car.pos.z + (awayZ / awayLen) * 30 };
      host.player.vel = { x: 0, z: 0 };
      host.step(1);
    }
    const carPickups = events.collected.slice(parkingCollected).filter((p) => p.pickupId === car.id);
    assert.equal(carPickups.length, 0, `no pickup:collected for the freight car (${JSON.stringify(carPickups)})`);
    assert.equal(events.collected.slice(parkingCollected).filter((p) => p.pickupId === pod.id).length, 0,
      'the spilled pod stays in the world until the deliberate run');
    assert.notEqual(car.alive, false, 'freight car is still alive after sitting under the pilot');
    assert.deepEqual(car.data.salvagePool, payloadBefore, 'freight car keeps its whole payload');
    const parkingThefts = events.law.slice(parkingLaw).filter((p) => p.kind === 'payload_theft');
    assert.equal(parkingThefts.length, 0,
      `parking on the car is not judged as theft (collected=${JSON.stringify(events.collected.slice(parkingCollected))} law=${JSON.stringify(parkingThefts)})`);

    // The yard crew reaches the fault and becomes the authored witness the
    // law door needs to judge the theft (same bounded wait as the main fixture).
    host.step(60 * 45, {
      after: () => {
        const c = crewOf(state).find((e) => e.data.intent && e.data.intent.switchyardFaultId === carId);
        return c && dist(c.pos, car.pos) < 200 ? false : undefined;
      },
    });
    const witness = crewOf(state).find((e) => e.data.intent && e.data.intent.switchyardFaultId === carId);
    assert.ok(witness && dist(witness.pos, car.pos) < 200, 'a crew ship reached the fault as witness');

    const collectedBefore = events.collected.length;
    takeSpilledPod(host, pod);
    const podPickup = events.collected.slice(collectedBefore).find((p) => p.pickupId === pod.id);
    assert.ok(podPickup, `the deliberate tow collected the spilled pod (${JSON.stringify(events.collected.slice(collectedBefore))})`);
    const receipt = events.law.find((p) => p.kind === 'payload_theft');
    assert.ok(receipt, `law judged the scoop: ${JSON.stringify(events.law)}`);
    assert.equal(receipt.accepted, true, `witnessed theft accepted as a crime: ${JSON.stringify(receipt)}`);
    assert.equal(receipt.validatedWitnessedTheft, true);
    assert.equal(receipt.stationId, 'station_tethys');
  } finally {
    host.dispose();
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
