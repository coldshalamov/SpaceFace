import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as flightV3Module from '../src/systems/flightV3.js';
import { createGameState } from '../src/core/gameState.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { masslineTetherStatus } from '../src/ui/hud.js';

const DT = 1 / 60;

test('new games default to Standard orbit steering and expose an Off switch', () => {
  const state = createGameState(47);
  assert.equal(state.settings.gameplay.orbitAssistStrength, 'standard');
  const source = readFileSync(new URL('../src/ui/screens/settings.js', import.meta.url), 'utf8');
  assert.match(source, /rowSelect\('Line orbit assist',[\s\S]*orbitAssistStrength[\s\S]*\['full', 'Full'\][\s\S]*\['standard', 'Standard'\][\s\S]*\['light', 'Light'\][\s\S]*\['off', 'Off'\]/);
});

test('orbit steering stays invisible in the player-facing tether HUD', () => {
  const status = masslineTetherStatus({
    active: true,
    phase: 'loaded',
    strain: 0.7,
    automaticBreakAllowed: false,
  }, true);
  assert.equal(status.text, 'LOADED');
  const source = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /['"`]ORBIT ASSIST['"`]/);
});

const DEG = Math.PI / 180;

function swing({ direction = 1, error = 0, speed = 30, radial = 0, strength, ...overrides } = {}) {
  const rot = direction * 86 * DEG - error;
  return flightV3Module.stepAnchorRelativeOrbitAssist({
    host: { pos: { x: 100, z: -20 }, vel: { x: 23 + radial, z: 50 + direction * speed }, rot, mass: 20 },
    anchor: { pos: { x: -20, z: -20 }, vel: { x: 23, z: 50 }, mass: 100 },
    tether: { active: true, targetId: 2, phase: 'loaded' },
    input: { throttle: 1, turn: 0, strafe: 0, boost: false, brake: false },
    profile: { maxYawRate: 2 },
    strength,
    ...overrides,
  });
}

test('the moving anchor sets both tangent sign and feed-forward on the first thrust frame', () => {
  for (const direction of [-1, 1]) {
    const result = swing({ direction });
    assert.ok(result.active);
    assert.equal(result.telemetry.direction, direction);
    assert.equal(result.telemetry.radius, 120);
    assert.equal(result.telemetry.radialSpeed, 0);
    assert.equal(result.telemetry.orbitalYawRate, direction * 0.25);
    assert.ok(Math.abs(result.input.orbitYawRate - direction * 0.25) < 1e-12);
    assert.equal(result.input.throttle, 1);
    assert.equal(result.input.strafe, 0);
    assert.equal(swing({ direction, speed: 60 }).telemetry.orbitalYawRate, direction * 0.5);
    for (const radial of [-100, -3, 0, 3, 100]) {
      const { desiredHeading } = swing({ direction, radial }).telemetry;
      const outward = Math.max(0, Math.min(15 * DEG, 4 * DEG - 0.1 * radial / 30));
      assert.ok(Math.abs(desiredHeading - direction * (Math.PI / 2 - outward)) < 1e-12);
    }
  }
});

test('the signed exponential closes even sub-degree and backwards errors with the requested strength', () => {
  for (const direction of [-1, 1]) {
    for (const angle of [-179, -10, -0.25, 0.25, 10, 179]) {
      const error = angle * DEG;
      for (const strength of ['light', 'standard', 'full']) {
        const { active, input, telemetry } = swing({ direction, error: error + 2 * Math.PI, strength });
        const correction = (strength === 'light' ? 0.5 : 1) * telemetry.yawCeiling * Math.sign(error)
          * Math.expm1(-3.5 * Math.abs(error)) / Math.expm1(-3.5 * Math.PI);
        assert.equal(active, true);
        assert.ok(Math.abs(telemetry.alignmentYawRate - correction) < 1e-12);
        const expected = Math.max(-telemetry.yawCeiling, Math.min(telemetry.yawCeiling, direction * 0.25 + correction));
        assert.ok(Math.abs(input.orbitYawRate - expected) < 1e-12);
      }
    }
  }
});

test('only a taut swing under forward thrust without countersteering engages', () => {
  for (const phase of ['capture', 'loaded', 'overload']) {
    assert.equal(swing({ tether: { active: true, targetId: 2, phase } }).active, true);
  }
  for (const options of [
    { strength: 'off' }, { controlsBlocked: true }, { speed: 0, radial: 80 }, { speed: 0.5 },
    { tether: { active: false } }, { tether: { active: true, targetId: 2, phase: 'slack' } },
    { input: { throttle: 0 } }, { input: { throttle: -1 } }, { input: { throttle: 1, brake: true } },
    { input: { throttle: 1, turn: -0.1 } }, { input: { throttle: 1, turn: 1, aimSteered: true } },
  ]) {
    const result = swing(options);
    assert.equal(result.active, false);
    assert.equal(result.input.orbitYawRate, undefined);
    if (options.input) assert.deepEqual(result.input, options.input);
  }
});

test('Flight V3 wires the orbit hold without adding a tether impulse', () => {
  const harness = makeFlightHarness();
  const system = Object.create(flightV3Module.flightV3);
  system.init({ state: harness.state, bus: harness.bus });
  system.update(DT, harness.state);
  const command = consumePhysicsCommand(harness.player);

  assert.ok(command && command.control);
  assert.equal(command.control.source, 'player-flight-v3');
  assert.equal(command.impulses.length, 0);
  assert.equal(harness.player._flightFrame.orbitAssist.active, true);
  assert.equal(harness.player._flightFrame.targetYawRate, harness.player._flightFrame.orbitAssist.desiredYawRate);
});


test('a nose pointed straight away hauls: full thrust, and the swing never takes the helm', () => {
  const { player, state, bus } = makeFlightHarness();
  player.rot = 0;
  const flight = Object.create(flightV3Module.flightV3);
  flight.init({ state, bus });
  flight.update(DT, state);
  const { control } = consumePhysicsCommand(player);
  assert.equal(player._flightFrame.orbitAssist.active, false);
  assert.equal(player._flightFrame.orbitAssist.reason, 'hauling');
  assert.ok(control.force.x > 0);
  assert.equal(control.torque.y, 0);
});

test('a stick a hair off centre trims a tow; a held stick starts a swing', () => {
  const towing = { speed: 0, error: 0 };
  for (const turn of [1e-6, 0.05, -0.1]) {
    const nudge = swing({ ...towing, input: { throttle: 0.4, turn } });
    assert.equal(nudge.active, false, `turn ${turn} leaves the helm alone`);
    assert.equal(nudge.input.turn, turn);
  }
  assert.equal(swing({ ...towing, input: { throttle: 0.4, turn: 0.6 } }).active, true);
});

test('Flight V3 trims excess swing speed when a tight orbit outruns yaw authority', () => {
  const trackable = makeFlightHarness();
  const saturated = makeFlightHarness();
  trackable.player.vel = { x: 0, z: 150 };
  saturated.player.vel = { x: 0, z: 150 };
  saturated.anchor.pos = { x: 100, z: 0 };
  saturated.state.player.tether.restLength = 20;
  const forwardForce = (harness) => {
    const system = Object.create(flightV3Module.flightV3);
    system.init({ state: harness.state, bus: harness.bus });
    system.update(DT, harness.state);
    const command = consumePhysicsCommand(harness.player);
    const force = command.control.force;
    return force.x * Math.cos(harness.player.rot) + force.z * Math.sin(harness.player.rot);
  };
  const trackableForce = forwardForce(trackable);
  const saturatedForce = forwardForce(saturated);
  const trackableFrame = trackable.player._flightFrame.orbitAssist;
  const saturatedFrame = saturated.player._flightFrame.orbitAssist;
  assert.equal(trackableFrame.active, true);
  assert.equal(saturatedFrame.active, true);
  assert.equal(trackableFrame.swingThrottleScale, 1);
  assert.ok(saturatedFrame.swingThrottleScale < 1);
  assert.ok(saturatedFrame.orbitalYawRate > saturatedFrame.yawCeiling);
  assert.ok(saturatedForce < trackableForce, 'excess swing speed eases throttle');
});

test('a boost tap during the assisted swing always dashes, even on a tight line', () => {
  const harness = makeFlightHarness();
  harness.anchor.pos = { x: 90, z: 0 }; // 30 WU live radius from the player at x=120.
  harness.state.player.tether.restLength = 30;
  harness.state.input.boost = true;
  harness.player.boost = {
    energy: 220,
    max: 220,
    drainRate: 36,
    regenRate: 28,
    dashImpulse: 170,
    dashCost: 28,
    dashCd: 1.8,
    dashCdT: 0,
    topSpeedPct: 0,
    burnDurS: 0,
    burnCdS: 0,
  };

  const system = Object.create(flightV3Module.flightV3);
  system.init({ state: harness.state, bus: harness.bus });
  system.update(DT, harness.state);
  const command = consumePhysicsCommand(harness.player);
  const frame = harness.player._flightFrame.orbitAssist;

  assert.equal(frame.active, true, 'forward thrust on the taut swing owns yaw');
  assert.ok(frame.swingThrottleScale < 1,
    `short-line boosted demand must be shaped to finite yaw authority; got ${frame.swingThrottleScale}`);
  assert.equal(harness.player.flags.boosting, true,
    'the fix must keep continuous boost alive rather than swallowing the boost key');
  assert.equal(command.impulses.length, 1, 'the tap dashes during a swing, wherever the pilot is');
  assert.ok(harness.player.boost.dashCdT > 0, 'the dash arms its cooldown');
});

test('releasing the orbit contract restores the ordinary boost dash immediately', () => {
  const harness = makeFlightHarness();
  harness.state.settings.gameplay.orbitAssistStrength = 'off';
  harness.state.input.boost = true;
  harness.player.boost = {
    energy: 220,
    max: 220,
    drainRate: 36,
    regenRate: 28,
    dashImpulse: 170,
    dashCost: 28,
    dashCd: 1.8,
    dashCdT: 0,
    topSpeedPct: 0,
    burnDurS: 0,
    burnCdS: 0,
  };

  const system = Object.create(flightV3Module.flightV3);
  system.init({ state: harness.state, bus: harness.bus });
  system.update(DT, harness.state);
  const command = consumePhysicsCommand(harness.player);

  assert.equal(harness.player._flightFrame.orbitAssist.active, false);
  assert.equal(command.impulses.length, 1,
    'Orbit Assist Off must preserve the normal press-edge dash verb');
  assert.ok(harness.player.boost.dashCdT > 0, 'ordinary dash cooldown still arms');
  assert.ok(harness.player.boost.energy < 200, 'ordinary dash still pays its energy cost');
});

test('an unusable orbit geometry leaves the boost press with the normal dash', () => {
  for (const invalid of ['coincident-anchor', 'non-finite-anchor']) {
    const harness = makeFlightHarness();
    if (invalid === 'coincident-anchor') harness.anchor.pos = { ...harness.player.pos };
    else harness.anchor.vel.z = NaN;
    harness.state.input.boost = true;
    harness.player.boost = {
      energy: 220, max: 220, drainRate: 36, regenRate: 28,
      dashImpulse: 170, dashCost: 28, dashCd: 1.8, dashCdT: 0,
      topSpeedPct: 0, burnDurS: 0, burnCdS: 0,
    };
    const system = Object.create(flightV3Module.flightV3);
    system.init({ state: harness.state, bus: harness.bus });
    system.update(DT, harness.state);
    const command = consumePhysicsCommand(harness.player);
    assert.equal(harness.player._flightFrame.orbitAssist.active, false, invalid);
    assert.equal(command.impulses.length, 1, `${invalid}: input alone must not suppress a dash`);
    assert.ok(harness.player.boost.dashCdT > 0);
  }
});


function makeFlightHarness() {
  const player = {
    id: 'player',
    type: 'ship',
    pos: { x: 120, z: 0 },
    vel: { x: 0, z: 30 },
    rot: Math.PI / 2,
    angVel: 0,
    mass: 20,
    radius: 10,
    maxSpeed: 180,
    flags: {},
    data: {},
    physicsBody: { mass: 20, inertiaY: 100, radius: 10 },
  };
  const anchor = {
    id: 'anchor',
    type: 'asteroid',
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    mass: 2000,
    radius: 40,
    alive: true,
  };
  const state = {
    mode: 'flight',
    tick: 20,
    simTime: 1,
    playerId: player.id,
    player: {
      tether: { active: true, targetId: anchor.id, restLength: 120, phase: 'loaded' },
    },
    settings: {
      gameplay: { physicsBackend: 'rapier-dynamic', orbitAssistStrength: 'standard' },
      controls: { flightMode: 'assisted' },
    },
    input: {
      moveX: 0,
      moveZ: 1,
      turnIntent: 0,
      boost: false,
      brake: false,
      actions: {
        massline: { lineControl: false, lineLength: 0, orbitDirection: 0 },
        throwArm: false,
      },
    },
    ui: { screenStack: [] },
    world: {},
    nav: {},
    flight: { mode: 'manual' },
    entities: new Map([[player.id, player], [anchor.id, anchor]]),
    entityList: [player, anchor],
  };
  const listeners = new Map();
  const emitted = [];
  const bus = {
    on(type, fn) { listeners.set(type, fn); return () => listeners.delete(type); },
    emit(type, payload) { emitted.push({ type, payload }); },
  };
  return { state, player, anchor, listeners, emitted, bus };
}
