import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Vector3 } from 'three';
import { defaultShipAppearance } from '../src/core/shipAppearance.js';
import { applyRepresentativeActorPose } from '../src/render/representativeCombatActors.js';
import { writeTetherVisualEndpoints } from '../src/render/vfx/handlers/shared.js';
import { createShipMicroMotionTracker, globalShipMicroMotion } from '../src/render/shipMicroMotion.js';
import { updateShipPitchPresentation } from '../src/render/shipPitchPresentation.js';
import { makeSwarmStockVisualSpec } from '../src/runtime/representativeCombatActors.js';
import { createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import { applyRenderTableRow } from '../src/sim/runtime/simFacade.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { createCombatTable } from './helpers/combatTableFeed.mjs';

// A new worker pose every picture. The controls arrive on the structural row,
// but the visible hull and sockets belong to the committed actor.
function picture(hz = 60, motionReduce = false, wasp = false, tracker = createShipMicroMotionTracker()) {
  const id = wasp ? 2 : 1, defId = 'ship_hornet', dt = 1 / hz;
  const source = {
    ...wasp ? makeSwarmStockVisualSpec('wasp_swarmer') : makeShipEntitySpec(defId, {
      isPlayer: true, team: 0, factionId: 'faction_free', appearance: defaultShipAppearance(defId),
      fittings: ['wpn_autocannon_s'], legacyWeaponFallback: false,
    }),
    id, occupantGeneration: 1, alive: true, flags: {}, pos: { x: 0, y: 0, z: 0 },
    vel: { x: 168, y: 0, z: 0 }, rot: 0, angVel: 0, pitch: 0, bank: 0.2,
  };
  const row = { ...source, pos: { ...source.pos }, vel: { ...source.vel }, flags: {} };
  const native = { tick: 0, playerId: 1, entities: new Map([[id, source]]), entityList: [source] };
  const table = createCombatTable();
  const frame = createCommittedCombatFrameView(), view = frame.actors;
  const state = {
    mode: 'flight', playerId: 1, settings: { video: { motionReduce } }, entities: new Map([[id, row]]), entityList: [row],
    render: { combatActors: {
      entities: view.byId, owns: view.owns, get active() { return view.active; },
    } },
  };
  const mesh = new Group(), hull = mesh.userData.hull = new Group();
  mesh.add(hull);
  const origin = { x: 0, y: 0, z: 0 };
  const fly = (throttle, boost, count = hz) => {
    for (let i = 0; i < count; i++) {
      const now = ++native.tick * dt;
      source._flightFrame = { commandedThrottle: throttle };
      source.flags.boosting = boost;
      source.pos.x += source.vel.x * dt;
      const slot = table.publish(native, { monotonicMs: now * 1000, simTime: now });
      assert.ok(frame.applyAccepted(slot.combat, 1));
      assert.ok(applyRenderTableRow(row, slot.rows, 0));
      state.tick = native.tick;
      state.simTime = now;
      updateShipPitchPresentation(state, dt, now);
      const actor = view.byId.get(id);
      applyRepresentativeActorPose(mesh, actor, origin);
      tracker.updateCraftMicroMotion(actor, mesh, now, dt, {
        playerId: 1, entities: state.entities, motionReduce, chase: state.camera?.zoomView === 'racing',
      });
      assert.equal(actor.pitch, source.pitch, 'the combat sample stays authoritative');
      if (!wasp) assert.equal(hull.rotation.y, 0, 'leaning never steers the ship');
      assert.equal(mesh.rotation.y, -source.rot, 'the submitted yaw stays on the root');
    }
    return hull.rotation.z;
  };
  return { fly, hull, row, state, source };
}

test('a fresh pose every picture preserves the powered lean, a boost and the coast back to level', () => {
  for (const hz of [30, 60, 120]) {
    const { fly, hull } = picture(hz);
    const atSpeed = fly(1, false);
    assert.ok(Math.abs(atSpeed + 0.055) < 0.001, `${hz} Hz cruise ${atSpeed}`);
    const burning = fly(1, true);
    assert.ok(Math.abs(burning + 0.13) < 0.001, `${hz} Hz boost ${burning}`);
    assert.ok(fly(0, false, 1) < -0.10, 'no snap on the first frame after release');
    assert.ok(Math.abs(fly(0, false, hz * 2)) < 0.001, 'coasting at cruise speed is still coasting');
    assert.ok(Math.abs(hull.rotation.x - 0.2) < 1e-5, 'the flight bank survives');
  }
});

test('the nose responds to a partial command, preserves reduced motion and yields to chase', () => {
  const f = picture();
  const half = f.fly(0.5, false);
  assert.ok(Math.abs(half + 0.0275) < 0.001);
  assert.ok(Math.abs(picture(60, true).fly(1, true)) < 0.05);
  f.state.camera = { zoomView: 'racing' };
  f.source.pitch = 0.25;
  assert.ok(Math.abs(f.fly(1, false, 1) - 0.25) < 0.001);
  f.state.camera = {};
  f.source.pitch = 0;
  assert.ok(Math.abs(f.fly(0, false, 1)) < 0.001, 'leaving chase cannot revive the old lean');
});

test('releasing or changing hulls clears the saved lean without touching a fresh bank', () => {
  const f = picture();
  f.fly(1, true);
  f.source.pos.x += 900;
  assert.ok(Math.abs(f.fly(0, false, 1)) < 0.001, 'a warp drops the old spring');
  f.fly(1, true);
  f.row.occupantGeneration = ++f.source.occupantGeneration;
  f.source.bank = -0.17;
  assert.ok(Math.abs(f.fly(0, false, 1)) < 0.001, 'a different life starts level');
  assert.ok(Math.abs(f.hull.rotation.x + 0.17) < 1e-5);
});

function throwWasp(hz, reduced = false) {
  const p = picture(hz, reduced, true);
  p.source.bank = 0;
  p.state.render.tumbleEvents = new Map([[p.source.id, {
    mode: 'tumbling', cause: 'thrown', attackerId: 1, startedAt: 0, until: 0.9,
    spin: 3, flipSpin: 5, dirX: 1, dirZ: 0, hitSide: 1, startSpeed: 180, leverArm: 0.9,
  }]]);
  return p;
}

test('a thrown Wasp turns end over end on the submitted picture, arrests the spin and returns to flight', () => {
  for (const hz of [30, 60, 120]) {
    const { fly, row, hull, source } = throwWasp(hz);
    const pitch = fly(0, false, hz * 0.8);
    assert.equal(row.presentation.tumble.mode, 'tumbling');
    assert.ok(row.presentation.thrownTrail.active);
    assert.ok(row.pitch < -2.5 && row.bank > 1.8);
    assert.ok(Math.abs(pitch - row.pitch) < 0.01, `${hz} Hz pitch ${pitch}, expected ${row.pitch}`);
    assert.ok(Math.abs(hull.rotation.x - row.bank) < 0.01, 'the wings follow the roll');
    const recovering = fly(0, false, hz * 0.4);
    assert.ok(row.presentation.tumble.recovering);
    assert.ok(recovering < -1 && recovering > pitch);
    assert.ok(Math.abs(hull.rotation.x - row.bank) < 0.01);
    source.bank = 0.07;
    assert.ok(Math.abs(fly(0, false, hz)) < 0.1);
    assert.equal(row.presentation.tumble.mode, 'idle');
    assert.equal(row.presentation.thrownTrail.active, false);
    assert.ok(Math.abs(hull.rotation.x) < 0.1);
  }
});

test('reduced motion gives a thrown Wasp one restrained tip instead of repeated flips', () => {
  const { fly, hull } = throwWasp(60, true);
  assert.ok(Math.abs(fly(0, false, 30)) < 0.08);
  assert.ok(hull.rotation.x > 0.1 && hull.rotation.x <= 0.17);
  assert.ok(Math.abs(fly(0, false, 90)) < 0.08);
  assert.ok(Math.abs(hull.rotation.x) < 0.01);
});

test('the Rope ends on the turning metal through a half flip with a fresh combat row on every frame', () => {
  const p = picture(60, false, true, globalShipMicroMotion);
  const { state, source, hull, fly } = p;
  const pilot = { id: 1, occupantGeneration: 1, pos: { x: -200, y: 0, z: 0 }, rot: 0, radius: 12 };
  const end = { id: 2, occupantGeneration: 1, packetLineEndpoint: true, lineRadius: 12, pos: {}, rot: 0 };
  const targetAnchor = {}, out = {};
  state.render.combatLine = { managed: true, tether: {
    active: true, targetId: 2, source: pilot, target: end, targetAnchor,
  } };
  const sample = { mode: 'tumbling', startedAt: 0, until: 2, cause: 'thrown', attackerId: 1,
    spin: 2, pitchVel: 3.1, rollVel: 1.5 };
  state.combat = { tumble: { 2: sample } };
  source.rot = 0.6;
  try {
    for (let i = 0; i <= 60; i++) {
      sample.updatedAt = (i + 1) / 60;
      sample.pitchAngle = Math.PI * i / 60;
      sample.rollAngle = sample.pitchAngle * 0.5;
      fly(0, false, 1);
      const { x, y, z } = hull.parent.position;
      Object.assign(end.pos, { x, y, z });
      end.rot = -hull.parent.rotation.y;
      const c = Math.cos(end.rot), s = Math.sin(end.rot);
      targetAnchor.x = x - 7 * c - 2 * s;
      targetAnchor.z = z - 7 * s + 2 * c;
      targetAnchor.y = y;
      assert.ok(writeTetherVisualEndpoints(pilot, end, false, out, 1, state));
      assert.equal(out.socket, true);
      const mount = hull.localToWorld(new Vector3(-7, 0, 2));
      assert.ok(mount.distanceTo(new Vector3(out.bx, out.by, out.bz)) < 1e-5, `frame ${i}`);
      if (i === 30) {
        const centre = hull.localToWorld(new Vector3());
        assert.ok(out.by < centre.y - 6, 'the socket swings under the lofted Wasp');
        assert.equal(source.pos.y, 0, 'the collision body remains on the flight plane');
      }
    }
  } finally {
    globalShipMicroMotion.prune(new Set());
  }
});

test('a disabled Wasp keeps its slow drift when all the motion springs go to sleep', () => {
  const { fly, row, source, hull, state } = picture(60, false, true);
  source.vel.x = 0;
  source.bank = 0;
  state.combat = { entities: { 2: { capabilities: { drive: false } } } };
  fly(0, false, 35);
  assert.equal(row.presentation.tumble.mode, 'drifting');
  assert.ok(Math.hypot(row.bank, row.pitch) > 0.01);
  assert.ok(Math.abs(row.bank - hull.rotation.x) < 1e-5);
  assert.ok(Math.abs(row.pitch - hull.rotation.z) < 1e-5);
});
