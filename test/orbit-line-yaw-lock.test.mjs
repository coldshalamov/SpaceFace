import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as flightV3Module from '../src/systems/flightV3.js';
import {
  ORBIT_LINE_YAW_LOCK,
  orbitSwingThrottleScale,
  stepAnchorRelativeOrbitAssist,
} from '../src/core/flight/orbitAssist.js';
import { SWING_COMMAND } from '../src/core/flight/swingCommand.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { SANE_MAX_YAW_RATE } from '../src/core/physics/bodyRecord.js';
import { resolvePropulsionProfile } from '../src/core/flight/propulsionCatalog.js';

const DT = 1 / 60;

// Ship at +x of the anchor on a line of `radius`, moving +z (counter-clockwise) at `speed`, nose
// on the CCW tangent unless `rot` is given.
function orbitStep({ radius = 36, speed = 200, lateral = 0, rot = Math.PI / 2,
  hullYaw = 2.646, hostMass = 20, anchorMass = 2000 } = {}) {
  return stepAnchorRelativeOrbitAssist({
    dt: DT,
    host: { pos: { x: radius, z: 0 }, vel: { x: 0, z: speed }, rot, mass: hostMass },
    anchor: { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, mass: anchorMass, alive: true },
    tether: { active: true, targetId: 'anchor', restLength: radius, phase: 'loaded' },
    swinging: true,
    input: { throttle: 1, strafe: 0, turn: lateral, boost: false, brake: false },
    profile: { maxYawRate: hullYaw },
    strength: 'standard',
  });
}

test('the line-lock ceiling mirrors the physics owner absolute yaw clamp', () => {
  // SANE_MAX_YAW_RATE now lives in bodyRecord.js (0cb994f1d5); sg02 imports it from there.
  assert.equal(ORBIT_LINE_YAW_LOCK.absoluteYawCap, SANE_MAX_YAW_RATE);
});

test('a taut line hauls the nose round a little faster than the hull turns alone', () => {
  const r = orbitStep({ radius: 36, speed: 200 });     // 5.56 rad/s, far past a 2.65 rad/s hull
  assert.equal(r.active, true);
  const omega = 200 / 36;
  assert.ok(Math.abs(r.telemetry.orbitalYawRate - omega) < 1e-9);
  assert.equal(r.telemetry.hullMaxYawRate, 2.646, 'the hull itself is unchanged');
  assert.equal(r.telemetry.yawCeiling, Math.max(ORBIT_LINE_YAW_LOCK.floor, 2.646 * ORBIT_LINE_YAW_LOCK.hullShare));
  assert.equal(r.telemetry.maxYawRate, r.telemetry.yawCeiling);
  assert.equal(r.telemetry.desiredYawRate, r.telemetry.yawCeiling, 'orbital feed-forward stays bounded');
  assert.equal(r.telemetry.saturated, true);
});

test('a swing the hull can already follow asks for no more than it needs', () => {
  const r = orbitStep({ radius: 220, speed: 150 });    // 0.68 rad/s
  assert.ok(Math.abs(r.telemetry.desiredYawRate) < 2.646);
});

test('a fast hull still respects the absolute physics yaw ceiling', () => {
  const r = orbitStep({ radius: 36, speed: 350, hullYaw: 7.192 });
  assert.equal(r.input.orbitYawRate, ORBIT_LINE_YAW_LOCK.absoluteYawCap);
  assert.equal(r.telemetry.yawCeiling, ORBIT_LINE_YAW_LOCK.absoluteYawCap);
  assert.ok(orbitSwingThrottleScale(r.telemetry, 487.2) < 1);
});

test('the yaw helper still never touches thrust', () => {
  const r = orbitStep({ radius: 36, speed: 200, rot: 0 }); // nose 90 deg off the tangent
  assert.equal(r.input.throttle, 1);
  assert.equal(r.input.strafe, 0);
});

test('line-locked swing governor holds the orbit under the physics ceiling in the COM frame', () => {
  const t = { yawCeiling: 6, radius: 36, armShare: 0.5, tangentialSpeed: 300 };
  const trackable = 6 * 36 * ORBIT_LINE_YAW_LOCK.governorMargin * 0.5;
  assert.equal(orbitSwingThrottleScale(t, 0), trackable / (300 * 0.5));
  assert.equal(orbitSwingThrottleScale({ ...t, tangentialSpeed: 100 }, 0), 1, 'trackable swings keep full thrust');
  assert.equal(orbitSwingThrottleScale({ ...t, radius: 0 }, 300), 1, 'fails open');
});

test('forward and matching turn track a fast swing, countersteering releases it', () => {
  assert.equal(orbitStep({ lateral: 1 }).active, true);
  const result = orbitStep({ lateral: -1 });
  assert.equal(result.active, false);
  assert.equal(result.telemetry.reason, 'manual-override');
  assert.equal(result.input.turn, -1);
});

function harness() {
  const player = {
    id: 'player', type: 'ship', pos: { x: 120, z: 0 }, vel: { x: 0, z: 30 }, rot: Math.PI / 2, angVel: 0,
    mass: 20, radius: 10, maxSpeed: 180, flags: {}, data: {}, physicsBody: { mass: 20, inertiaY: 100, radius: 10 },
    boost: { energy: 220, max: 220, drainRate: 36, regenRate: 28, dashImpulse: 170, topSpeedPct: 0, burnDurS: 0, burnCdS: 0 },
  };
  const anchor = { id: 'anchor', type: 'asteroid', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, mass: 2000, radius: 40, alive: true };
  const state = {
    mode: 'flight', tick: 20, simTime: 1, playerId: player.id,
    player: { tether: { active: true, targetId: anchor.id, restLength: 120, phase: 'loaded' } },
    settings: { gameplay: { physicsBackend: 'rapier-dynamic', orbitAssistStrength: 'standard' }, controls: { flightMode: 'assisted' } },
    input: { moveX: 0, moveZ: 1, turnIntent: 0, boost: false, brake: false,
      actions: { massline: { lineControl: false, lineLength: 0, orbitDirection: 0 }, throwArm: false } },
    ui: { screenStack: [] }, world: {}, nav: {}, flight: { mode: 'manual' },
    entities: new Map([[player.id, player], [anchor.id, anchor]]), entityList: [player, anchor],
  };
  const bus = { on() { return () => {}; }, emit() {} };
  return { state, player, anchor, bus };
}

/** Press Shift with `keys` on a tight rope the ship is not yet swinging on. */
function pressOnRope(h, keys = {}) {
  const system = Object.create(flightV3Module.flightV3), told = [];
  system.init({ state: h.state, bus: { on() { return () => {}; }, emit: (type, payload) => told.push({ type, ...payload }) } });
  Object.assign(h.state.input, { boost: true }, keys);
  system.update(DT, h.state);
  const [push = { x: 0, z: 0 }] = consumePhysicsCommand(h.player).impulses, m = h.player.physicsBody.mass;
  return { x: push.x / m, z: push.z / m, told };
}

/** Hold a turn until the swing starts, let go of it, then press Shift. */
function swingThenDash(h) {
  const system = Object.create(flightV3Module.flightV3);
  system.init({ state: h.state, bus: h.bus });
  h.state.input.turnIntent = 1;
  for (let i = 0; i < SWING_COMMAND.holdSteps; i++) {
    system.update(DT, h.state);
    consumePhysicsCommand(h.player);
  }
  h.state.input.turnIntent = 0;
  h.state.input.boost = true;
  system.update(DT, h.state);
  return consumePhysicsCommand(h.player);
}

function dashImpulseAlongNose(h) {
  const command = swingThenDash(h);
  assert.equal(command.impulses.length, 1, 'the press still fires the dash verb');
  const i = command.impulses[0];
  return (i.x * Math.cos(h.player.rot) + i.z * Math.sin(h.player.rot)) / h.player.physicsBody.mass;
}

test('a dash on a live line fires full at low swing speed and caps to tracking room at high speed', () => {
  // Powered-swing steering (267fdd02b7): the kick caps the shove to the room the nose can
  // still track (.95*yawCeiling - orbitalYawRate)*radius and spends no charge on a zero shove.
  const slow = harness();
  const slowDv = dashImpulseAlongNose(slow);
  assert.ok(Math.abs(slowDv - 170) < 1e-6, `a slow tethered dash is full strength, got ${slowDv}`);

  const fast = harness();
  const cap = resolvePropulsionProfile(fast.player, fast.state);
  fast.player.vel = { x: 0, z: cap.combatSpeed * cap.boostSpeedMult + 100 };
  const command = swingThenDash(fast);
  assert.ok(command.impulses.every((i) => Math.hypot(i.x, i.z) < 1e-6),
    'a swing already past tracking room spends no dash charge');
  assert.ok(fast.player.boost.energy > 219, 'the refused dash keeps its charge; only the held boost burns');
});

test('without a live line the dash adds its whole push, up to what one boost may lend', () => {
  const free = harness();
  free.state.player.tether.active = false;
  const cap = resolvePropulsionProfile(free.player, free.state);
  free.player.vel = { x: 0, z: cap.combatSpeed * cap.boostSpeedMult - 40 };
  const dv = dashImpulseAlongNose(free);
  const allowance = cap.combatSpeed * (cap.boostSpeedMult - 1);
  assert.ok(Math.abs(dv - Math.min(170, allowance)) < 1e-6, `the free-flight dash lends its push, got ${dv}`);
});

test('a Swing Drive throws any press on a tight rope round the load, 1.35 times as hard', () => {
  const fitted = harness(), plain = harness();
  for (const h of [fitted, plain]) { h.player.rot = 0; h.player.data = { derived: { swingDrive: h === fitted } }; }
  const round = pressOnRope(fitted), ahead = pressOnRope(plain);
  assert.ok(round.z > 1.3 * 170 && Math.abs(round.x) < 1, `round the load, not off the nose: ${round.x}, ${round.z}`);
  assert.ok(ahead.x > 100 && Math.abs(ahead.z) < ahead.x, `without it the nose has the press: ${ahead.x}, ${ahead.z}`);
  assert.ok(round.told.some((e) => e.type === 'ship:swingDash') && round.told.some((e) => e.type === 'ship:dash' && e.kind === 'line'));
  assert.ok(!ahead.told.some((e) => e.type === 'ship:swingDash'));
});

test('with a Swing Drive the held key picks the way round, and a slack rope leaves the press to the nose', () => {
  const left = harness(), slack = harness();
  for (const h of [left, slack]) { h.player.vel = { x: 0, z: 0 }; h.player.rot = 0; h.player.data = { derived: { swingDrive: true } }; }
  slack.state.player.tether.phase = 'slack';
  assert.ok(pressOnRope(left, { turnIntent: -1 }).z < -200, 'left round the load');
  const free = pressOnRope(slack);
  assert.ok(free.x > 100 && Math.abs(free.z) < 1, `slack: ${free.x}, ${free.z}`);
});

test('a hull with one locked burn gives its helm to the swing, and keeps it in free flight', () => {
  const roped = harness(), free = harness();
  free.state.player.tether.active = false;
  for (const h of [roped, free]) {
    h.player.data = { derived: { signature: { lockThrust: true } } };
    Object.assign(h.player.boost, { topSpeedPct: 0.6, burnDurS: 1.5, burnCdS: 6 });
    swingThenDash(h);
  }
  assert.equal(roped.player.boost._burnActive, true, 'the burner lights on the rope');
  assert.equal(roped.player.boost._burnDir ?? null, null, 'and goes where the swing goes');
  assert.ok(Number.isFinite(free.player.boost._burnDir), 'off it the burn holds its line');
});
