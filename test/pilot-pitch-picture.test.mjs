import assert from 'node:assert/strict';
import test from 'node:test';
import { Group } from 'three';
import { defaultShipAppearance } from '../src/core/shipAppearance.js';
import { applyRepresentativeActorPose } from '../src/render/representativeCombatActors.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';
import { updateShipPitchPresentation } from '../src/render/shipPitchPresentation.js';
import { createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import { applyRenderTableRow } from '../src/sim/runtime/simFacade.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { createCombatTable } from './helpers/combatTableFeed.mjs';

// A new worker pose every picture. The controls arrive on the structural row,
// but the visible hull and sockets belong to the committed actor.
function picture(hz = 60, motionReduce = false) {
  const id = 1, defId = 'ship_hornet', dt = 1 / hz;
  const source = {
    ...makeShipEntitySpec(defId, {
      isPlayer: true, team: 0, factionId: 'faction_free', appearance: defaultShipAppearance(defId),
      fittings: ['wpn_autocannon_s'], legacyWeaponFallback: false,
    }),
    id, occupantGeneration: 1, alive: true, flags: {}, pos: { x: 0, y: 0, z: 0 },
    vel: { x: 168, y: 0, z: 0 }, rot: 0, angVel: 0, pitch: 0, bank: 0.2,
  };
  const row = { ...source, pos: { ...source.pos }, vel: { ...source.vel }, flags: {} };
  const native = { tick: 0, playerId: id, entities: new Map([[id, source]]), entityList: [source] };
  const table = createCombatTable();
  const frame = createCommittedCombatFrameView(), view = frame.actors;
  const state = {
    mode: 'flight', playerId: id, entities: new Map([[id, row]]), entityList: [row],
    render: { combatActors: {
      entities: view.byId, owns: view.owns, get active() { return view.active; },
    } },
  };
  const mesh = new Group(), hull = mesh.userData.hull = new Group();
  mesh.add(hull);
  const origin = { x: 0, y: 0, z: 0 }, tracker = createShipMicroMotionTracker();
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
        playerId: id, entities: state.entities, motionReduce, chase: state.camera?.zoomView === 'racing',
      });
      assert.equal(actor.pitch, source.pitch, 'the combat sample stays authoritative');
      assert.equal(hull.rotation.y, 0, 'leaning never steers the ship');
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
