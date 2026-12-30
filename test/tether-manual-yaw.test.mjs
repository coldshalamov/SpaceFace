import { ORBIT_LINE_YAW_LOCK } from '../src/core/flight/orbitAssist.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { SWING_COMMAND } from '../src/core/flight/swingCommand.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';

const DT = 1 / 60;

function fixture({ direction = 1, radius = 120, speed = 30, rot = Math.PI / 2,
  forward = 1, turn = 0 } = {}) {
  const player = { id: 'player', type: 'ship', alive: true,
    pos: { x: radius, z: 0 }, vel: { x: 0, z: speed * direction }, rot, angVel: 0,
    mass: 20, radius: 10, maxSpeed: 180, flags: {}, data: {},
    physicsBody: { mass: 20, inertiaY: 100, radius: 10 },
  };
  const anchor = { id: 'anchor', type: 'asteroid', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, mass: 2000, radius: 40 };
  const state = { mode: 'flight', tick: 20, simTime: 1, playerId: player.id,
    player: { tether: { active: true, targetId: anchor.id, restLength: radius, phase: 'loaded' } },
    settings: { gameplay: { physicsBackend: 'rapier-dynamic', orbitAssistStrength: 'standard' },
      controls: { flightMode: 'assisted' } },
    input: { moveX: 0, moveZ: forward, turnIntent: turn, boost: false, brake: false,
      actions: { massline: { lineControl: false, lineLength: 0, orbitDirection: 0 }, throwArm: false } },
    ui: { screenStack: [] }, world: {}, nav: {}, flight: { mode: 'manual' },
    entities: new Map([[player.id, player], [anchor.id, anchor]]), entityList: [player, anchor] };
  const system = Object.create(flightV3);
  system.init({ state, bus: { on() { return () => {}; }, emit() {} } });
  const step = () => {
    system.update(DT, state);
    state.tick++;
    state.simTime += DT;
    return { command: consumePhysicsCommand(player), assist: player._flightFrame.orbitAssist };
  };
  // A held turn starts the swing; thrust alone keeps it.
  const swing = () => {
    const was = state.input.turnIntent;
    state.input.turnIntent = direction;
    for (let i = 0; i < SWING_COMMAND.holdSteps; i++) step();
    state.input.turnIntent = was;
  };
  return { state, player, step, swing };
}

test('live forward-plus-turn reversal immediately obeys the held key across the heading wrap', () => {
  for (const direction of [-1, 1]) {
    const run = fixture({ direction, rot: direction * Math.PI / 2, radius: 30, speed: 150, turn: direction });
    run.swing();
    assert.equal(run.step().assist.active, true);
    run.state.input.turnIntent = -direction;
    const reversed = run.step();
    assert.equal(Math.sign(reversed.command.control.torque.y), -direction,
      'the next physics command must turn toward the reversed key, not the old orbit');
    assert.equal(reversed.assist.active, false, 'countersteering belongs to the pilot');
  }
});

test('a backwards-facing tethered swing trims onto the tangent, bounded and the short way', () => {
  for (const direction of [-1, 1]) {
    const run = fixture({ direction, rot: direction * Math.PI / 2 });
    run.swing();
    assert.equal(run.step().assist.active, true);
    run.player.rot = -direction * Math.PI / 2;
    const result = run.step();
    assert.equal(result.assist.active, true,
      'a real swing keeps tracking at any heading error — no cone can drop it');
    assert.ok(Math.abs(result.assist.headingError) <= Math.PI + 1e-9,
      'the wrapped error never opens past a half turn');
    assert.equal(Math.sign(result.assist.alignmentYawRate), Math.sign(result.assist.headingError));
    assert.ok(Math.abs(result.assist.alignmentYawRate) <= result.assist.yawCeiling);
  }
});

test('near-tangent orbital trim remains useful and inside what the taut line lends', () => {
  for (const direction of [-1, 1]) {
    const run = fixture({ direction, rot: direction * (Math.PI / 2 - 0.15) });
    run.swing();
    const { assist } = run.step();
    assert.equal(assist.active, true);
    assert.equal(Math.sign(assist.desiredYawRate), direction);
    assert.ok(Math.abs(assist.alignmentYawRate) <= assist.yawCeiling);
    const quick = fixture({ direction, rot: direction * Math.PI / 2, radius: 30, speed: 150 });
    quick.swing();
    const fast = quick.step();
    assert.equal(fast.assist.active, true);
    assert.ok(Math.abs(fast.assist.desiredYawRate) <= fast.assist.yawCeiling + 1e-9);
    assert.ok(fast.assist.yawCeiling <= ORBIT_LINE_YAW_LOCK.absoluteYawCap);
  }
});

test('turning without thrust never arms a hold, even after an assisted swing', () => {
  for (const direction of [-1, 1]) {
    const run = fixture({ direction, rot: direction * Math.PI / 2 });
    run.swing();
    assert.equal(run.step().assist.active, true);
    run.state.input.moveZ = 0;
    for (const turn of [-direction, direction, 0]) {
      run.state.input.turnIntent = turn;
      const { assist, command } = run.step();
      assert.equal(assist.active, false);
      assert.equal(Math.sign(command.control.torque.y), turn);
    }
    run.state.input.moveZ = 0.5;
    assert.equal(run.step().assist.active, false, 'letting go of thrust ended the swing');
  }
});
