import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { forEachFieldRock } from '../src/world/livingWorldViews.js';
import { forEachDressingRow } from '../src/world/dressingTable.js';
import {
  PQ019_HEIST_SECTOR_ID, HOT_RETURN_MONITORS, PQ019_FACILITIES, PQ019_CAPSULE, projectPq019FacilitySocket,
} from '../src/data/heistFacilities.js';
import { sectorLocalToGlobalForSector, globalToSectorLocalForSector } from '../src/data/sectorCoordinates.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { physics } from '../src/core/physics.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { world } from '../src/systems/world.js';
import { input } from '../src/systems/input.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { combat } from '../src/systems/combat.js';
import { heistFacilities, berthWorkerRecordId } from '../src/systems/heistFacilities.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { heat } from '../src/systems/heat.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';
import { missions } from '../src/systems/missions.js';
import { PQ019C_HEIST_STATION_ID, PQ019C_HEIST_TYPE, PQ019C_HEIST_TUNING } from '../src/data/heistMission.js';
import { modelTruthRow } from '../src/data/modelTruth.js';
import { placeDrawScaleFromRow } from '../src/data/modelTruthMounts.js';
import { resolvePlaceDrawScale } from '../src/render/partsLibrary.js';

const SYSTEMS = [input, physics, world, heistFacilities, flightV3, tetherGameplay, combat, lawSecurity, heat,
  npcJobsRuntime, missions];
const local = pos => globalToSectorLocalForSector(pos, PQ019_HEIST_SECTOR_ID);
const worldPos = pos => sectorLocalToGlobalForSector(pos, PQ019_HEIST_SECTOR_ID);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
const end = projectPq019FacilitySocket(PQ019_FACILITIES.fence_receiver);
const routes = {
  shortcut: [{ x: -380, z: -600 }, { x: -670, z: -330 }, { x: -1070, z: 45 }, end],
  // Between the scan field and the berth worker parked at (-400, -1080), with a bend
  // gentle enough that the load does not swing into the pilot's own hull and shed a pod.
  outside: [{ x: 260, z: -1500 }, { x: -350, z: -1016 }, { x: -560, z: -915 }, { x: -1370, z: -505 }, end],
};

function separation(a, b, p) {
  const x = b.x - a.x, z = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.z - a.z) * z) / (x * x + z * z)));
  return Math.hypot(a.x + x * t - p.x, a.z + z * t - p.z);
}

test('Tethys marks the actual scan fields and leaves two physical approaches past the yard', async t => {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 47 });
  t.after(() => runtime.dispose());
  const { state } = runtime;
  state.mode = 'flight';
  state.ui.screenStack = [];
  state.playerId = runtime.spawn(makeShipEntitySpec('ship_kestrel', {
    isPlayer: true, player: state.player, team: 0, pos: { x: 0, z: 0 }
  })).id;
  runtime.getSystem('world').enterSector(PQ019_HEIST_SECTOR_ID);
  assert.ok(await runtime.getSystem('physics').prepareBackend(state));
  runtime.step(SIM_DT);
  const facilities = runtime.getSystem('heistFacilities');
  facilities.materializeForSector(PQ019_HEIST_SECTOR_ID);
  const markers = [], solids = [];
  function collect(e) {
    if (!e?.pos || e.alive === false || !e.collides) return;
    if (e.data?.heistFacilityRole === 'fence_receiver_head') return;
    if (e.type === 'station' || e.type === 'fx' || e.type === 'asteroid') {
      solids.push({ ...local(e.pos), radius: e.radius, name: e.data?.name || e.id });
    }
  }
  forEachDressingRow(state, row => {
    if (row.data?.heistFacilityRole === 'monitor_post') markers.push(row);
    collect(row);
  });
  state.entityList.forEach(collect);
  forEachFieldRock(state, collect);
  assert.ok(solids.some(e => e.name === 'Yard Gate Door'));
  assert.equal(markers.length, 3);
  for (const post of HOT_RETURN_MONITORS.posts) {
    const marker = markers.find(row => row.data.heistMonitorId === post.id);
    assert.ok(marker && !marker.collides && dist(marker.pos, worldPos(post.localPos)) < 0.01);
    const truth = modelTruthRow(marker.data.placeId);
    const envelope = Math.max(...truth.bounds.size);
    const size = envelope * resolvePlaceDrawScale(marker.data, {
      entity: marker, authoredEnvelope: envelope, censusScale: placeDrawScaleFromRow(truth, marker),
    });
    assert.ok(size >= 35 && size <= marker.radius * 2, post.name);
  }
  const launch = projectPq019FacilitySocket(PQ019_FACILITIES.heist_launcher);
  const catcher = projectPq019FacilitySocket(PQ019_FACILITIES.lawful_catcher);
  const radius = HOT_RETURN_MONITORS.radiusWu;
  for (const post of HOT_RETURN_MONITORS.posts) {
    assert.ok(separation(launch, catcher, post.localPos) > radius + 45, 'ordinary freight stays clear');
  }
  for (const [name, path] of Object.entries(routes)) {
    let from = { x: 850, z: -1754 };
    for (const to of path) {
      for (const solid of solids) {
        assert.ok(separation(from, to, solid) > solid.radius + 30, `${name} blocked by ${solid.name}`);
      }
      if (name === 'outside') for (const post of HOT_RETURN_MONITORS.posts) {
        assert.ok(separation(from, to, post.localPos) > radius + 40, post.name);
      }
      from = to;
    }
  }
});

async function theft() {
  const bus = createBus();
  const sim = createSimulation({ seed: 19085, bus, systems: SYSTEMS });
  const { state } = sim;
  state.mode = 'flight';
  state.ui.screenStack = [];
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  assert.ok(await sim.registry.get('physics').prepareBackend(state));
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', {
    isPlayer: true, player: state.player, team: 0, pos: { x: 0, z: 0 }
  }));
  state.playerId = player.id;
  const space = sim.registry.get('world');
  space.enterSector(PQ019_HEIST_SECTOR_ID);
  const step = () => sim.step(SIM_DT);
  step();
  const mb = sim.registry.get('missions');
  const board = mb.ensureBoard(PQ019C_HEIST_STATION_ID);
  const offer = board.slots.find(o => o?.type === PQ019C_HEIST_TYPE);
  assert.ok(offer);
  offer.params.launchWindowS = 1; // shorten the fixture's wait only
  assert.ok(mb.acceptMission(offer.id));
  const mission = state.missions.active.find(m => m.heist);
  const scans = [], receipts = [], grants = [];
  bus.on('heist:monitorScan', e => scans.push(e));
  bus.on('heist:facilityCandidate', e => receipts.push(e));
  bus.on('economy:grantCredits', e => {
    if (String(e.reason).startsWith('mission:')) grants.push(e);
  });
  const send = e => sim.registry.get('input').ingestLaneDomEvent(e);
  const keys = new Set();
  const key = (code, down, p) => {
    if (keys.has(code) === down) return;
    send(down ? flightKeyDownDescriptor(state, { code }, () => p) : flightKeyUpDescriptor({ code }));
    if (down) keys.add(code); else keys.delete(code);
  };
  send({ type: 'viewport', width: 1280, height: 720 });
  let capsule;
  for (let i = 0; i < 240 && !capsule; i++) {
    step();
    capsule = state.entityList.find(e => e.alive && e.data?.heistFacilityRole === 'cargo_capsule');
  }
  assert.ok(capsule);
  // The berth worker is shelved while the pilot is away; the launch must not build it again.
  const worker = berthWorkerRecordId(state.meta.seed);
  const copies = [...state.entityList, ...state.world.farActors.rows]
    .filter(e => e.alive !== false && e.data?.worldRecordId === worker);
  assert.equal(copies.length, 1, 'one berth worker, near or far');
  return { sim, state, space, player, capsule, mission, scans, receipts, grants, step, send, key };
}

function latch({ player, capsule, step, send, key, state }) {
  const point = {
    ...capsule.pos, active: true,
    screenX: 640 + 2 * (capsule.pos.x - player.pos.x),
    screenY: 360 + 2 * (capsule.pos.z - player.pos.z),
  };
  send({ type: 'pointermove', clientX: point.screenX, clientY: point.screenY, overFlightCanvas: true });
  send({ type: 'cursorProjection', ...capsule.pos, tetherPointer: point });
  step();
  key('KeyF', true, point);
  step();
  key('KeyF', false);
  step();
  assert.equal(state.player.tether.active, true);
  assert.equal(state.player.tether.targetId, capsule.id);
}

// Fly by the load, with W, A and D only. Ten times the ship's weight takes a while to turn, so
// point the nose where the pair still needs speed, push once it is there, and stay ahead of the load.
function guide({ player, key, capsule }, dest) {
  const pos = local(capsule.pos);
  const dx = dest.x - pos.x, dz = dest.z - pos.z, range = Math.max(1, Math.hypot(dx, dz));
  const speed = Math.min(85, Math.sqrt(15 * range + 900));
  const ax = dx / range * speed - 0.25 * player.vel.x - 0.75 * capsule.vel.x;
  const az = dz / range * speed - 0.25 * player.vel.z - 0.75 * capsule.vel.z;
  const short = Math.hypot(ax, az);
  const heading = short > 6 ? Math.atan2(az, ax) : Math.atan2(dz, dx);
  const off = wrapAngle(heading - player.rot);
  const settling = wrapAngle(off - player.angVel * 0.12);
  key('KeyD', settling > 0.06);
  key('KeyA', settling < -0.06);
  key('KeyW', Math.abs(off) < 0.15 && short > 5);
}

for (const [name, lane] of Object.entries(routes)) test('Tethys live fence delivery via ' + name, async t => {
  const run = await theft();
  const { space, state, player, capsule, mission, scans, grants, receipts, step, key } = run;
  // Stage the idle pilot ahead of a moving shipment. From here both approaches
  // use identical keys through the intercept. Never move or aim the cargo.
  space.relocatePlayerInSector({
    ...worldPos({ x: 1100, z: -1851 }), heading: Math.atan2(36, -93),
  }, { reason: 'launch-arc' });
  for (let i = 0; local(capsule.pos).x > 850 && i < 620; i++) {
    key('KeyW', local(capsule.pos).x < 1220 && player.vel.x > -93);
    step();
  }
  key('KeyW', false);
  latch(run);
  let leg = 0, ticks = 0;
  for (; ticks < 4200 && mission.status === 'active'; ticks++) {
    if (dist(local(capsule.pos), lane[leg]) < 90 && leg < lane.length - 1) leg++;
    guide(run, lane[leg]);
    step();
    if (!state.player.tether.active) break;
  }
  const crossed = name === 'outside' ? [] : ['monitor_ridge', 'monitor_hollow', 'monitor_shoal'];
  assert.deepEqual(scans.filter(e => e.payloadEntityId === capsule.id).map(e => e.monitorId), crossed);
  assert.deepEqual(mission.heist.monitorScans, crossed);
  assert.equal(mission.heist.possessionEver, true);
  assert.equal(mission.status, 'completed');
  assert.equal(mission.heist.arbiter.receipt.outcome, 'fenced_success');
  assert.ok(receipts.some(e => e.payloadEntityId === capsule.id && e.kind === 'fence_contact'
    && e.source === 'physics:impact' && e.physicsImpactDp > 0));
  assert.equal(grants.length, 1);
  assert.equal(grants[0].amount, PQ019C_HEIST_TUNING.payoutCr);
  t.diagnostic(`${name} · ${ticks} ticks in tow, ${crossed.length} monitors, ${grants[0].amount} cr`);
});

test('a real collision ejects one pod clear of both bodies without a self-impact', async () => {
  const { sim, state, capsule, step, space } = await theft();
  space.relocatePlayerInSector({
    x: capsule.pos.x, z: capsule.pos.z + 180, heading: 0,
  }, { reason: 'watch-arc' });
  const ship = sim.spawn(makeShipEntitySpec('ship_hornet', {
    team: 2, pos: { x: capsule.pos.x + capsule.vel.x * 0.7, z: capsule.pos.z + capsule.vel.z * 0.7 + 10 },
  }));
  const released = [], strikes = [];
  sim.bus.on('physics:impact', impact => {
    if (impact.aId === capsule.id) strikes.push(impact.bId);
    if (impact.bId === capsule.id) strikes.push(impact.aId);
  });
  sim.bus.on('heist:shipmentUnit', event => {
    const pod = state.entities.get(event.unitEntityId);
    released.push({
      id: event.unitEntityId,
      gap: dist(event.pos, capsule.pos) - pod.radius - capsule.radius,
      shipGap: dist(event.pos, ship.pos) - pod.radius - ship.radius,
    });
  });
  for (let i = 0; i < 80; i++) step();
  assert.deepEqual(strikes, [ship.id]);
  assert.equal(released.length, 1);
  assert.ok(released[0].gap > 1 && released[0].shipGap > 0);
  assert.equal(capsule.data.shipmentUnits, PQ019_CAPSULE.shipmentUnits - 1);
  const unit = state.entities.get(released[0].id);
  assert.equal(unit.data.heistUnitOf, capsule.data.heistPayloadStableId);
});
