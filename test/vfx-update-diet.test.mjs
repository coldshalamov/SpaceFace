// perf:vfx-update-diet — the effects update does per-frame work only for effects that are live
// and on the table. Everything here runs through the real vfx.update over a real core entity
// index (helpers.spawnEntity), with the real presentation producer (updateShipPitchPresentation)
// writing the tumble body language the effects read.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import '../src/core/renderUpdatePhase.js';
import { vfx } from '../src/render/vfx.js';
import { updateShipPitchPresentation } from '../src/render/shipPitchPresentation.js';
import { collectStatusAttachedVictims } from '../src/render/statusAttachedVfx.js';

const DT = 1 / 60;

function boot() {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.tick = 0;
  state.simTime = 0;
  const bus = createBus();
  const helpers = {};
  core.init({ state, bus, helpers, registry: null });
  const ship = (x, z, throttle, extra = {}) => helpers.spawnEntity({
    type: 'ship', pos: { x, z }, vel: { x: throttle > 0 ? 30 : 0, z: 0 }, rot: 0,
    radius: 8, mass: 12, hull: 100, hullMax: 100, maxSpeed: 120, collides: true, team: 1, data: {},
    ...extra,
  });
  const player = ship(0, 0, 1, { team: 0 });
  state.playerId = player.id;
  player._flightFrame = { throttle: 1, maxSpeed: 120 };
  state.render.scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 5000);
  camera.position.set(0, 140, 80);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  state.render.camera = camera;
  vfx.init({ state, bus, helpers: { player: () => state.entities.get(state.playerId) } });
  return { state, bus, helpers, player, ship };
}

function frame(h) {
  h.state.tick += 1;
  h.state.simTime += DT;
  updateShipPitchPresentation(h.state, DT, h.state.simTime);
  vfx.update(DT);
}

// Records every drive read made during vfx.update: entity id -> the rows it was handed.
function spyDriveReads() {
  const reads = new Map();
  const original = vfx._engineDriveFor;
  vfx._engineDriveFor = function spied(e, out) {
    const result = original.call(this, e, out);
    if (e && this._driveFrame > 0) {
      let list = reads.get(e.id);
      if (!list) reads.set(e.id, (list = []));
      list.push({ frame: this._driveFrame, drive: result.drive, throttle: result.throttle, speed: result.speed });
    }
    return result;
  };
  return { reads, restore: () => { vfx._engineDriveFor = original; } };
}

test('one drive row per hull per drawn frame; far hulls are never read; rows never outlive the frame', () => {
  const h = boot();
  const near = h.ship(60, 0, 1);
  near._flightFrame = { throttle: 0.8, maxSpeed: 120 };
  const far = h.ship(60000, 0, 1);
  far._flightFrame = { throttle: 0.9, maxSpeed: 120 };
  frame(h);
  const spy = spyDriveReads();
  try {
    for (let i = 0; i < 4; i++) frame(h);
    assert.equal(spy.reads.get(far.id), undefined,
      'a hull beyond the table draw range costs no drive read in any effect family');
    const nearReads = spy.reads.get(near.id) || [];
    const playerReads = spy.reads.get(h.player.id) || [];
    assert.ok(nearReads.length >= 4, `the near thrusting hull is read every frame (${nearReads.length})`);
    assert.ok(playerReads.length >= 8, `the player drive is read by several families each frame (${playerReads.length})`);
    for (const list of [nearReads, playerReads]) {
      const byFrame = new Map();
      for (const r of list) {
        const first = byFrame.get(r.frame);
        if (!first) { byFrame.set(r.frame, r); continue; }
        assert.deepEqual(r, first, 'every family reads the same drive row within one frame');
      }
    }
    const row = vfx._driveRows.get(near);
    assert.ok(row && row.frame > 0, 'the near hull carries this frame\'s shared row');
    assert.equal(vfx._driveRows.has(far), false, 'no row is ever derived for the far hull');
    assert.equal(vfx._driveFrame, 0, 'rows are closed once the frame is drawn');

    // A changed hull is read fresh on the next frame (no row survives the frame it was derived in).
    spy.reads.clear();
    near._flightFrame = { throttle: 0, maxSpeed: 120 };
    near.vel = { x: 0, z: 0 };
    frame(h);
    const after = spy.reads.get(near.id) || [];
    assert.ok(after.length > 0 && after.every((r) => r.throttle === 0 && r.speed === 0),
      'the next frame reads the coasting hull, not last frame\'s burn');
  } finally {
    spy.restore();
  }
  // Outside a drawn frame every read derives from the hull as it stands.
  near._flightFrame = { throttle: 0.6, maxSpeed: 120 };
  assert.equal(vfx._engineDriveFor(near, {}).throttle, 0.6);
});

test('the Ceres workfleet and Latch Nine plume batches are not walked with nothing bound', () => {
  const h = boot();
  frame(h);
  const energy = vfx._energy;
  assert.ok(energy && energy.fleet, 'the thrusting player wakes the production plume');
  let ceresWalks = 0;
  let latchWalks = 0;
  if (energy.ceresWorkfleet) {
    const original = energy.ceresWorkfleet.update;
    energy.ceresWorkfleet.update = function walked(...args) { ceresWalks++; return original.apply(this, args); };
  }
  if (energy.latchNine) {
    const original = energy.latchNine.update;
    energy.latchNine.update = function walked(...args) { latchWalks++; return original.apply(this, args); };
  }
  for (let i = 0; i < 5; i++) frame(h);
  assert.ok(vfx._energy.fleetDiag && vfx._energy.fleetDiag.shipsActive >= 1, 'the player plume still runs');
  assert.equal(ceresWalks, 0, 'no Ceres hull is bound: its batch is not walked');
  assert.equal(latchWalks, 0, 'no Latch is bound: its batch is not walked');
});

test('a drifting hull lets the tumble walk sleep; a real tumble wakes it the same frame', () => {
  const h = boot();
  const drifter = h.ship(50, 20, 0);
  h.state.combat ||= {};
  h.state.combat.entities ||= {};
  h.state.combat.entities[String(drifter.id)] = { capabilities: { drive: false }, statuses: {} };
  const registry = vfx._wakeRegistry;
  assert.ok(registry && registry.has('tumbleBodyLanguage'));
  for (let i = 0; i < 6; i++) frame(h);
  assert.equal(drifter.presentation.tumble.mode, 'drifting', 'the live producer presents the drift');
  const sleptRuns = registry.runsOf('tumbleBodyLanguage');
  for (let i = 0; i < 6; i++) frame(h);
  assert.equal(registry.runsOf('tumbleBodyLanguage'), sleptRuns,
    'a passive drift sheds nothing, so the tumble walk sleeps instead of running every frame');
  assert.equal(registry.isAwake('tumbleBodyLanguage'), false);

  // The sim announces a tumble (tumbleStates.js publishes this receipt): the bus wakes the walk
  // and the presentation producer reads the bridged event as a tumble on the same frame.
  const now = h.state.simTime;
  h.bus.emit('combat:tumbled', {
    victimId: drifter.id, attackerId: h.player.id, cause: 'impact', hitSide: 1, leverArm: 4,
    dirX: 1, dirZ: 0, spin: 6, flipSpin: 6, inDurationS: 0.133, durationS: 1.2,
    startedAt: now, until: now + 1.2, tick: h.state.tick, time: now,
  });
  frame(h);
  assert.equal(drifter.presentation.tumble.mode, 'tumbling');
  assert.ok(registry.runsOf('tumbleBodyLanguage') > sleptRuns, 'the tumble wakes the walk on its first frame');
});

test('status victims are collected only from rows that carry a drawn status', () => {
  const h = boot();
  const burning = h.ship(30, 0, 0);
  const calm = h.ship(-30, 0, 0);
  h.state.tick = 100;
  h.state.combat ||= {};
  h.state.combat.entities ||= {};
  h.state.combat.entities[String(calm.id)] = { statuses: {} };
  h.state.combat.entities[String(burning.id)] = {
    statuses: { status_burning: { id: 'status_burning', stacks: 2, expiresTick: 400 } },
  };
  const out = collectStatusAttachedVictims(h.state, []);
  assert.equal(out.length, 1);
  assert.equal(out[0].entityId, burning.id);
  assert.equal(out[0].stacks, 2);
  assert.equal(out[0].remainingS, 5);
});
