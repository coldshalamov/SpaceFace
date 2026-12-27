// NPC plumes follow the burn, not the glide. A worker-fed facade row carries no
// _flightFrame, so the render-table row's throttle column (sourced worker-side from
// the slewed cmdThrottle the remote-engine audio reads) is copied onto the facade
// as presentationThrottle, and _engineDriveFor drives the plume from it. Glide
// speed only stands in when a row carries no throttle truth at all.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import {
  createRenderTable, createRenderTableReader, createRenderTableWriter,
} from '../src/core/renderTable.js';
import { createLeanTransport } from '../src/core/leanTransport.js';
import { createSimEventRing } from '../src/core/simEventRing.js';
import { PRESENTATION_JOURNAL_KINDS } from '../src/core/presentationJournal.js';
import { vfx } from '../src/render/vfx.js';
import { resolveActuatorScale } from '../src/render/rcsJets.js';

const DT = 1 / 60;

// The worker-side ship exactly as flightV3 leaves a kernel-flown NPC: a frame with
// applied acceleration but no throttle key, and the slewed command on
// data.propulsionRuntime.cmdThrottle.
function simShip(cmdThrottle, vel) {
  return {
    id: 7, type: 'ship', alive: true,
    pos: { x: 0, y: 0, z: 0 }, vel: { ...vel },
    rot: 0, bank: 0, pitch: 0, angVel: 0,
    hull: 100, hullMax: 100, shield: 0, shieldMax: 0, team: 1,
    maxSpeed: 120, flags: {}, occupantGeneration: 3,
    _flightFrame: { acceleration: { x: 0, z: 0 }, forwardSpeed: vel.x },
    data: { propulsionRuntime: { cmdThrottle } },
  };
}

function stubLane() {
  return {
    lifecycleGeneration: () => 0,
    applyOpen() {}, applySpawnInfo() {}, destroyEntities() {}, retireMissingFullRebuild() {},
    applyWeaponVfx() {}, applyVitals() {}, applyPre() {}, reconcile() {},
    takeEventBatch: () => ({ skip: null, stale: 0 }), beginEvents() {}, endEvents() {},
    replayEvent() {}, applyPost() {}, closePost() {}, pushCompletedTick() {},
  };
}

// Worker sim -> render table -> lean transport copy -> facade row -> vfx resolver.
function liveFacade(cmdThrottle, vel) {
  const ship = simShip(cmdThrottle, vel);
  const state = { entities: new Map([[ship.id, ship]]), tick: 1, simTime: DT, playerId: 1 };
  const table = createRenderTable({ capacity: 16, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  writer.writeTick(state, 1, DT, 0);

  const facade = {
    id: 7, type: 'ship', alive: true,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    hull: 100, hullMax: 100, shield: 0, shieldMax: 0, maxSpeed: 120, flags: {},
  };
  const journal = {
    applyPack() {}, applyRebuildPack() { return []; },
    getWriteSequence: () => 0, getRebuildGeneration: () => 1,
    visitRange(start, end, scratch, visit) {
      visit({ kind: PRESENTATION_JOURNAL_KINDS.SPAWN, entityId: 7, generation: 3, revision: 1 });
    },
  };
  const entities = new Map([[7, facade]]);
  const transport = createLeanTransport({
    consumer: createSimEventRing({ capacity: 1024, shared: false }).consumer, tableReader: reader, journal, entities,
    lane: stubLane(), now: () => 0,
  });
  transport.adoptJournalRange(0, 1);
  transport.readTable();
  const copied = transport.copyTableToFacade();
  return { facade, copied, burn(active) {
    ship.flags.boosting = active;
    state.tick++;
    state.simTime += DT;
    writer.writeTick(state, state.tick, state.simTime, 0);
    transport.readTable();
    return transport.copyTableToFacade();
  } };
}

function driveSystem(facade) {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, flags: {} };
  const system = Object.create(vfx);
  system.state = {
    playerId: 1, player: { cruise: null },
    entities: new Map([[1, player], [facade.id, facade]]),
    entityList: [player, facade], input: {}, settings: { video: {} }, flightRuntime: {},
  };
  system._actuatorScratch = {};
  system._rcsScaleCache = new Map();
  system._rcsDefaultScale = resolveActuatorScale(null);
  system._plumeDashPending = false;
  return system;
}

test('the worker burn lights and cuts the pilot jet even at unchanged throttle and speed', () => {
  const { facade, burn } = liveFacade(1, { x: 180, z: 0 });
  const system = driveSystem(facade);
  system.state.playerId = facade.id;
  facade.isPlayer = true;
  facade.flags.invuln = true;
  const drive = () => system._engineDriveFor(facade).boost;
  assert.equal(drive(), 0);
  assert.ok(burn(true));
  assert.equal(facade.flags.boosting, true);
  assert.equal(drive(), 1);
  system.state.input.boost = true;
  assert.ok(burn(false));
  assert.equal(facade.flags.boosting, false);
  assert.equal(drive(), 0, 'an empty drive cuts despite a held button');
  assert.equal(facade.flags.invuln, true);
});

test('an NPC under throttle at low speed gets a full plume drive off the worker row', () => {
  const { facade, copied } = liveFacade(1, { x: 5, z: 0 });
  assert.ok(copied >= 1, 'the table row was copied onto the facade');
  assert.equal(facade._flightFrame, undefined, 'a worker facade row has no flight frame');
  assert.equal(facade.presentationThrottle, 1, 'the slewed command reached the facade row');
  const drive = driveSystem(facade)._engineDriveFor(facade);
  assert.equal(drive.throttle, 1);
  assert.ok(drive.drive >= 0.95, `full burn at low speed lights the plume fully (drive=${drive.drive})`);
});

test('a coasting NPC at high speed gets a low plume drive', () => {
  const { facade } = liveFacade(0, { x: 120, z: 0 });
  assert.equal(facade.presentationThrottle, 0, 'a known coast reaches the facade row as zero');
  const drive = driveSystem(facade)._engineDriveFor(facade);
  assert.ok(drive.speedDrive > 0.9, 'the ship really is gliding at full speed');
  assert.ok(drive.drive < 0.1, `coasting at speed must not glow (drive=${drive.drive})`);
});

test('a row with no throttle truth at all keeps the speed stand-in', () => {
  const bare = {
    id: 9, type: 'ship', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 120, z: 0 }, rot: 0, maxSpeed: 120, flags: {},
  };
  const drive = driveSystem(bare)._engineDriveFor(bare);
  assert.ok(drive.drive > 0.3, `speed fallback still answers telemetry-free rows (drive=${drive.drive})`);
});

// The NPC fleet through the live writer: flight frame -> presented row -> family plume slots.
function liveFleet() {
  const ship = (id, x, z) => ({
    id, type: 'ship', alive: true, pos: { x, z }, vel: { x: 40, z: 0 }, rot: 0, radius: 12,
    maxSpeed: 150, flags: { boosting: false }, data: { defId: 'ship_wasp' },
    _flightFrame: { throttle: 1, maxSpeed: 150, actuators: { main: 40, reverse: 0, lateral: 0, yaw: 0 } },
    presentation: {},
  });
  const scene = new THREE.Scene();
  const player = ship(1, 0, 0);
  const npc = ship(2, 90, 30);
  npc.mesh = new THREE.Group();
  scene.add(npc.mesh);
  const state = {
    playerId: 1, mode: 'flight', player: { cruise: { phase: 'idle' } },
    entities: new Map([[1, player], [2, npc]]), entityList: [player, npc],
    input: { moveZ: 1, turnIntent: 0 },
    settings: {
      video: { particleQuality: 'high', engineTrails: true, energyMaterials: false, motionReduce: false, bloom: false },
      accessibility: { flashReduce: false },
    },
    camera: { zoom: 180 }, render: { scene }, combat: { attachments: { byId: {} } },
  };
  const bus = createBus();
  const system = Object.create(vfx);
  system.init({ state, bus, helpers: {} });
  system._initEnergy();
  const step = (ticks) => {
    for (let i = 0; i < ticks; i++) {
      for (const e of [player, npc]) {
        e.pos.x += e.vel.x * DT;
        e.pos.z += e.vel.z * DT;
      }
      system._updateEnergyPlume(DT);
    }
  };
  const record = () => system._energy.fleet.findShip(2);
  const slots = () => system._energy.fleet.familyPlume(record().profileId).pool.slots
    .filter((s) => s.alive && s.hullId === 2);
  return { system, bus, npc, step, record, slots };
}

/** How far down its own jet a card's root sits from the bell it belongs to. */
function rootGap(slot, ship) {
  const bell = ship.sockets[slot.socketIndex];
  return -((slot.offset[0] - bell.x) * bell.ax + (slot.offset[1] - bell.y) * bell.ay
    + (slot.offset[2] - bell.z) * bell.az);
}

test('an NPC jet sits on its fitted bell through a turn, then lets go at the source', () => {
  const f = liveFleet();
  try {
    f.step(45);
    f.npc.rot = 1.2;
    f.step(15);
    const bell = f.record().sockets[0];
    assert.ok(bell.ax * Math.cos(1.2) + bell.az * Math.sin(1.2) > 0.9, 'the bell turned with the hull');
    assert.ok(f.slots().length > 0, 'the NPC burns');
    for (const slot of f.slots()) {
      assert.ok(Math.abs(rootGap(slot, f.record())) < 1e-3, 'a fired jet is rooted in the bell');
    }

    Object.assign(f.npc._flightFrame, { throttle: 0, actuators: { main: 0, reverse: 0, lateral: 0, yaw: 0 } });
    let gap = 0;
    for (let i = 0; i < 18; i++) {
      f.step(1);
      for (const slot of f.slots()) gap = Math.max(gap, rootGap(slot, f.record()));
    }
    assert.ok(gap > 0.1, `the root leaves the bell on release (${gap.toFixed(2)} WU)`);
    f.step(240);
    assert.equal(f.record().driveState.sourceLift, 0, 'and the spent drive settles back');
  } finally { f.system._disposeEnergy(); }
});

test('crossing a sector drops every jet and every recorded wake', () => {
  const f = liveFleet();
  try {
    f.step(30);
    const stream = f.system._energy.plasmaStream;
    assert.ok(stream._trails[0].liveSampleCount() > 2 && f.record()?.alive);
    f.bus.emit('sector:enter', {});
    assert.ok(stream._trails.every((trail) => trail.liveSampleCount() === 0), 'no stale player wake');
    assert.equal(stream.isDrawingJet(), false);
    assert.equal(f.record(), null, 'no stale NPC drive');
  } finally { f.system._disposeEnergy(); }
});
