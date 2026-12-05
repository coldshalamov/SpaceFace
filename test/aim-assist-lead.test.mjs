import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAimAssist,
  coneAimAssistTarget,
  solveAimLeadPoint,
} from '../src/combat/aimAssist.js';
import { createAutoTargetRuntime, tickAutoTarget } from '../src/combat/autoTargetMode.js';
import { projectTargetTruth } from '../src/combat/targetTruth.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';

function fixture() {
  const player = { id: 1, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: { weapons: [{ projSpeed: 120 }] } };
  const target = {
    id: 2,
    type: 'ship',
    team: 1,
    pos: { x: 0, z: 180 },
    vel: { x: 60, z: 0 },
    data: { encounter: true },
  };
  const state = {
    playerId: player.id,
    entities: new Map([[player.id, player], [target.id, target]]),
  };
  return { state, player, target };
}

test('crossing target pad magnetism pulls toward the intercept point, not behind it', () => {
  const { state, player, target } = fixture();
  const angle = Math.atan2(target.pos.z - player.pos.z, target.pos.x - player.pos.x);
  assert.equal(coneAimAssistTarget(state, player, angle), target);
  const lead = solveAimLeadPoint(player, target, 120);
  assert.ok(lead.x > 0, `lead must be ahead of the crossing target, got ${lead.x}`);
  const aimWorld = { x: target.pos.x, z: target.pos.z };
  const assisted = applyAimAssist({
    state,
    player,
    target,
    device: 'pad',
    aimWorld,
    projSpeed: 120,
  });
  assert.ok(assisted.x > target.pos.x, 'assist must lead the crossing direction');
  assert.ok(assisted.x < lead.x, 'pad magnetism is partial, not a snap');
  assert.ok(Math.abs(assisted.x - lead.x * 0.35) < 1e-9);
});

test('touch magnetism is strongest and mouse without target lock is unassisted', () => {
  const { state, player, target } = fixture();
  const aimWorld = { x: target.pos.x, z: target.pos.z };
  const pad = applyAimAssist({ state, player, target, device: 'pad', aimWorld, projSpeed: 120 });
  const touch = applyAimAssist({ state, player, target, device: 'touch', aimWorld, projSpeed: 120 });
  assert.ok(touch.x > pad.x);
  assert.equal(applyAimAssist({ state, player, target, device: 'mouse', targetLockOn: false, aimWorld, projSpeed: 120 }), null);
  assert.ok(applyAimAssist({ state, player, target, device: 'mouse', targetLockOn: true, aimWorld, projSpeed: 120 }));
});

test('inside-cone friction cuts aim angular rate by about forty percent', () => {
  const { state, player, target } = fixture();
  const aimWorld = { x: 10, z: 180 };
  const free = applyAimAssist({ state, player, target, device: 'pad', aimWorld, projSpeed: 120 });
  const damped = applyAimAssist({ state, player, target, device: 'pad', aimWorld, previousAngle: 0, projSpeed: 120 });
  assert.ok(Math.abs((damped.angle / free.angle) - 0.6) < 1e-9);
});


test('stick aim is not silently replaced by a selected target', () => {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.entities.clear();
  state.entityList.length = 0;
  const player = {
    id: 1, type: 'ship', alive: true, flags: {}, team: 0, radius: 14,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, mass: 1,
    data: { weapons: [{ defId: 'wpn_pulse_laser_s', projSpeed: 320 }] },
  };
  const target = {
    id: 2, type: 'ship', alive: true, flags: {}, team: 1, radius: 6,
    pos: { x: -180, z: 90 }, vel: { x: 35, z: 65 }, rot: 0, mass: 1,
    data: { combat: { targetId: 1 } },
  };
  state.entities.set(1, player);
  state.entities.set(2, target);
  state.entityList.push(player, target);
  state.playerId = 1;
  state.player.targetId = 2;
  state.input.aimFromStick = true;
  state.input.aimWorld = { x: 40, z: 120 };
  state.input.aimAngle = Math.atan2(120, 40);
  const before = state.input.aimAngle;
  tickAutoTarget(state, 1 / 60, createBus(), createAutoTargetRuntime());
  assert.equal(state.input.aimAngle, before, 'selected target must not replace the stick solution');
  assert.ok(!state.input.autoAim, 'weapons must not re-lead a hand-held stick aim');
  const truth = projectTargetTruth(state);
  assert.equal(truth.effectiveGunTargetId, null, 'target truth does not claim the guns for a hand-held stick aim');
  assert.equal(truth.manualAimAuthoritative, true);
});
