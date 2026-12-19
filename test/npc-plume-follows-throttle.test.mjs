// NPC plumes follow the burn, not the glide. A worker-fed facade row carries no
// _flightFrame, so the render-table row's throttle column (sourced worker-side from
// the slewed cmdThrottle the remote-engine audio reads) is copied onto the facade
// as presentationThrottle, and _engineDriveFor drives the plume from it. Glide
// speed only stands in when a row carries no throttle truth at all.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createRenderTable, createRenderTableReader, createRenderTableWriter,
} from '../src/core/renderTable.js';
import { createLeanTransport } from '../src/core/leanTransport.js';
import { SimEventRingConsumer } from '../src/core/simEventRing.js';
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
    consumer: new SimEventRingConsumer(null), tableReader: reader, journal, entities,
    lane: stubLane(), now: () => 0,
  });
  transport.adoptJournalRange(0, 1);
  transport.readTable();
  const copied = transport.copyTableToFacade();
  return { facade, copied };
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
