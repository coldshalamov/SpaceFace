import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { contactHailAvailability } from '../src/data/contactHail.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import {
  YARD_SECTOR_ID, YARD_BOARD_STATION_ID, YARD_SINK_STATION_ID, SPLIT_MANIFEST_TYPE, QUIET_BERTH_TYPE,
  QUIET_BERTH_TUNING, SPLIT_MANIFEST_TUNING, yardSinkPos,
} from '../src/data/yardContracts.js';

async function yard(t, type, seed = 47) {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed });
  t.after(() => runtime.dispose());
  const { state } = runtime;
  state.mode = 'flight';
  state.ui.screenStack = [];
  const player = runtime.spawn(makeShipEntitySpec('ship_kestrel', {
    isPlayer: true, player: state.player, team: 0, pos: { x: 0, z: 0 }
  }));
  state.playerId = player.id;
  const world = runtime.getSystem('world'), missions = runtime.getSystem('missions');
  const physics = runtime.getSystem('physics');
  const step = () => runtime.step(1 / 60);
  world.enterSector(YARD_SECTOR_ID);
  const sink = state.entityList.find(e => e.data?.stationId === YARD_SINK_STATION_ID);
  assert.ok(sink && dist(sink.pos, yardSinkPos()) < 0.1);
  const board = missions.ensureBoard(YARD_BOARD_STATION_ID);
  const offer = board.slots.find(o => o?.type === type);
  assert.ok(offer);
  assert.equal(missions.acceptMission(offer.id), true);
  const active = () => state.missions.active.find(m => m.type === type && m.status === 'active');
  const mission = active();
  missions.trackMission(mission.id);
  // Accept during arrival, before the sector-enter pass revisits the cast.
  const initial = mission.targetEntityIds.slice();
  assert.ok(await physics.prepareBackend(state));
  step();
  assert.deepEqual(mission.targetEntityIds, initial, 'sector entry must adopt the original cargo');
  const get = slot => active().targetEntityIds.map(id => state.entities.get(id)).find(e => e?.data?.yardSlotKey === slot);
  return { runtime, state, world, missions, mission, active, player, sink, get, step, physics };
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function latch({ state, player, step, runtime, world }, body, dest) {
  const heading = Math.atan2(dest.z - body.pos.z, dest.x - body.pos.x);
  world.relocatePlayerInSector({
    x: body.pos.x + 100 * Math.cos(heading),
    z: body.pos.z + 100 * Math.sin(heading),
    heading,
  }, { reason: 'yard-approach' });
  const send = event => runtime.getSystem('input').ingestLaneDomEvent(event);
  send({ type: 'viewport', width: 1280, height: 720 });
  step();
  const point = {
    ...body.pos, active: true,
    screenX: 640 + 2 * (body.pos.x - player.pos.x),
    screenY: 360 + 2 * (body.pos.z - player.pos.z),
  };
  send({ type: 'pointermove', clientX: point.screenX, clientY: point.screenY, overFlightCanvas: true });
  send({ type: 'cursorProjection', ...body.pos, tetherPointer: point });
  step();
  const tap = () => {
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    step();
  };
  tap();
  assert.equal(state.player.tether.active, true);
  assert.equal(state.player.tether.targetId, body.id);
  return { send, tap };
}

function waitForGuide({ state, step, mission }, targetId) {
  // The production mission lane refreshes on its next pulse.
  for (let i = 0; i < 36 && state.nav.waypoint?.targetEntityId !== targetId; i++) step();
  const wp = state.nav.waypoint;
  assert.equal(wp.missionId, mission.id);
  assert.equal(wp.targetEntityId, targetId);
  assert.equal(wp.stationId, null);
  return wp;
}

async function continueAndReturn({ runtime, state, world, physics, step, active, get }, slots) {
  const manifest = () => slots.map(slot => {
    const e = get(slot);
    assert.ok(e?.alive && e.data.yardWorkOf === active().id, slot);
    return [slot, e.data.worldRecordId, e.data.missionTargetSlot, { ...e.data.salvagePool }];
  });
  const original = manifest();
  function uniqueCargo() {
    assert.deepEqual(manifest(), original);
    const ids = state.entityList.filter(e => e.alive
      && (e.data?.missionId === active().id || e.data?.payloadType === 'yard_net')).map(e => e.id);
    assert.equal(ids.length, slots.length);
    assert.deepEqual(new Set(ids), new Set(active().targetEntityIds));
  }
  uniqueCargo();
  const save = runtime.getSystem('save');
  const wire = JSON.parse(JSON.stringify(save.serialize('yard-cargo-test')));
  assert.equal(save.loadEnvelope(wire, 'yard-cargo-test'), true);
  state.mode = 'flight';
  state.ui.docked = false;
  state.ui.screenStack = [];
  assert.ok(await physics.prepareBackend(state));
  step();
  uniqueCargo();
  world.enterSector('sector_helios_prime', { fromJump: true });
  step();
  world.enterSector(YARD_SECTOR_ID, { fromJump: true });
  assert.ok(await physics.prepareBackend(state));
  step();
  uniqueCargo();
}

for (const slot of ['urgent', 'heavy', 'lighter']) test('Vesta yard pilot lands the ' + slot, async t => {
  const job = await yard(t, slot === 'lighter' ? QUIET_BERTH_TYPE : SPLIT_MANIFEST_TYPE);
  const { state, mission, missions, get, player, sink, step } = job;
  const body = get(slot);
  const dest = slot === 'lighter' ? missions.towAssistDestFor(body.id).pos : sink.pos;
  const ring = slot === 'lighter' ? QUIET_BERTH_TUNING.berthRange : SPLIT_MANIFEST_TUNING.dockRange;
  const { send, tap } = latch(job, body, dest);
  const onPad = () => slot === 'lighter' ? mission.params.yardLighterState === 'berthed'
    : mission.params.yardLotStates[slot] === 'delivered';
  const wp = waitForGuide(job, null);
  assert.ok(dist(wp.pos, dest) <= ring - 120, 'room for a 100-unit tow beyond the ship');
  assert.ok(!onPad());
  if (slot === 'urgent') {
    tap();
    assert.equal(state.player.tether.active, false);
    waitForGuide(job, body.id);
    tap();
    assert.equal(state.player.tether.targetId, body.id);
    waitForGuide(job, null);
  }
  let gap = Infinity, ticks = 0;
  send(flightKeyDownDescriptor(state, { code: 'KeyW' }));
  for (; ticks < 900 && !onPad(); ticks++) {
    step();
    gap = Math.min(gap, dist(player.pos, sink.pos) - player.radius - sink.radius);
    if (body.alive === false || state.player.tether.active === false) break;
  }
  send(flightKeyUpDescriptor({ code: 'KeyW' }));
  t.diagnostic(`${slot} at tick ${ticks}, closest dock clearance ${gap.toFixed(1)} WU`);
  assert.ok(onPad());
  assert.ok(gap > 30);
  if (slot === 'lighter') {
    assert.equal(mission.status, 'completed');
    assert.equal(mission.reward_cr, QUIET_BERTH_TUNING.rewardCr);
  } else {
    const other = slot === 'urgent' ? 'heavy' : 'urgent';
    assert.equal(mission.status, 'active');
    assert.equal(mission.params.yardLotStates[other], 'pending');
    waitForGuide(job, get(other).id);
    if (slot === 'urgent') {
      await continueAndReturn(job, [other, 'wreck']);
      assert.equal(job.active().params.yardLotStates.urgent, 'delivered');
    }
  }
});

test('the same two nets and broken freighter survive Continue and return', async t => {
  const job = await yard(t, SPLIT_MANIFEST_TYPE, 8686);
  await continueAndReturn(job, ['urgent', 'heavy', 'wreck']);
});

test('hauling the broken freighter is optional and earns no net delivery', async t => {
  const job = await yard(t, SPLIT_MANIFEST_TYPE);
  const { state, step, get, sink, mission } = job;
  const wreck = get('wreck');
  assert.ok(dist(wreck.pos, get('urgent').pos) > 120);
  const { send } = latch(job, wreck, sink.pos);
  const start = { ...wreck.pos };
  send(flightKeyDownDescriptor(state, { code: 'KeyW' }));
  for (let i = 0; i < 240 && dist(start, wreck.pos) < 50; i++) step();
  send(flightKeyUpDescriptor({ code: 'KeyW' }));
  assert.ok(dist(start, wreck.pos) >= 50);
  assert.equal(state.player.tether.targetId, wreck.id);
  assert.ok(['urgent', 'heavy'].some(slot => get(slot).id === state.nav.waypoint.targetEntityId));
  assert.equal(wreck.data.salvagePool.cmdty_scrap_metal, 3);
  assert.equal(mission.params.yardLotStates.urgent, 'pending');
  assert.equal(mission.params.yardLotStates.heavy, 'pending');
});

test('the single returning tug still offers to haul the lighter', async t => {
  const job = await yard(t, QUIET_BERTH_TYPE);
  await continueAndReturn(job, ['lighter', 'tug']);
  const { state, get } = job;
  const tug = get('tug');
  assert.equal(state.npcJobs.byId[tug.data.jobId].entityId, tug.id);
  assert.equal(tug.data.scanLabel, 'YARD TUG');
  state.player.targetId = tug.id;
  assert.equal(contactHailAvailability(state)?.towAssistBodyId, get('lighter').id);
});
