import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import {
  createAutoTargetRuntime,
  tickAutoTarget,
  toggleAutoTarget,
} from '../src/combat/autoTargetMode.js';
import { resolveAimPoint } from '../src/combat/aimPoint.js';
import * as flightV3 from '../src/systems/flightV3.js';

test('G activates auto-target weapon lead', () => {
  const state = createGameState(0x507007);
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 };
  const target = { id: 2, type: 'ship', alive: true, team: 1, pos: { x: 220, z: 0 }, vel: { x: 0, z: 30 }, rot: 0, data: { ai: { huntPlayer: true } } };
  state.playerId = player.id;
  state.player.targetId = target.id;
  state.entities.set(player.id, player);
  state.entities.set(target.id, target);
  state.entityList.push(player, target);
  state.mode = 'flight';
  state.input.aimAngle = 0.73;
  state.input.aimWorld = { x: 42, z: -19 };
  const bus = createBus();

  const runtime = createAutoTargetRuntime();
  const enabled = toggleAutoTarget(state, bus, runtime);
  assert.equal(enabled, true);
  assert.equal(state.input.autoFire, true);
  tickAutoTarget(state, 1 / 60, bus, runtime);
  assert(resolveAimPoint(state).z > target.pos.z,
    'auto-target must lead a moving enemy instead of aiming at its current position');
});

test('the shipped route uses the dynamic combat stick while removing pursuit impulses and HUD', () => {
  const inputSource = readFileSync(new URL('../src/systems/input.js', import.meta.url), 'utf8');
  const flightSource = readFileSync(new URL('../src/systems/flightV3.js', import.meta.url), 'utf8');
  const weaponsSource = readFileSync(new URL('../src/systems/weapons.js', import.meta.url), 'utf8');
  const assistSource = readFileSync(new URL('../src/systems/autoTargetAssist.js', import.meta.url), 'utf8');
  const modeSource = readFileSync(new URL('../src/combat/autoTargetMode.js', import.meta.url), 'utf8');
  const mainSource = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const uiRootSource = readFileSync(new URL('../src/ui/uiRoot.js', import.meta.url), 'utf8');
  const hudSource = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');

  assert.match(inputSource, /recordAutoTargetStick|publishAutoTargetStick|recordDynamicFlightStick/);
  // Nothing steers the ship onto a firing slot for the pilot.
  assert.doesNotMatch(flightSource, /pursuitSlot/i);
  assert.doesNotMatch(flightSource, /pursuitFollowPoint|AUTOPURSUIT_FOLLOW_DIST/);
  assert.match(uiRootSource, /requestPointerLock|exitPointerLock|pointerlockchange/,
    'the page pointer-lock watchdog owns the canvas lock');
  assert.doesNotMatch(assistSource, /requestPointerLock|exitPointerLock|pointerlockchange/,
    'the worker auto-target assist owns no pointer-lock API');
  assert.match(modeSource, /inp\.aimAngle\s*=|inp\.aimWorld\.[xz]\s*=|followAutoTargetPath/);
  assert.doesNotMatch(weaponsSource, /if \(state\.input\.autoFire\)|_autoFireTarget|_selectedAutoFireTarget/,
    'weapon aim is owned by auto-target mode; weapons must not choose another target');
  assert.match(uiRootSource, /auto-target-flight-stick|sf-combat-stick__knob/);
  assert.doesNotMatch(hudSource, /sf-pursuit-slot|PURSUIT ASSIST|Pursuit assist/);
});

test('auto-target restores responsive helm authority without pursuit impulses (draw-to-fly path profile removed by the owner 12-07)', () => {
  assert.equal(typeof flightV3.applyAutoTargetHelmProfile, 'function');
  assert.equal(flightV3.applyAutoTargetPathProfile, undefined, 'draw-to-fly was removed by the owner 12-07');

  const base = {
    maxYawRate: 2,
    yawAccel: 4,
    yawBrake: 6,
    mainAccel: 10,
    strafeAccel: 8,
    reverseAccel: 5,
    maxSpeed: 100,
    combatSpeed: 80,
    precisionSpeed: 40,
  };
  const helm = flightV3.applyAutoTargetHelmProfile(base);
  assert.equal(helm.maxYawRate, 3);
  assert.equal(helm.yawAccel, 6);
  assert.equal(helm.yawBrake, 9);

});

test('auto-target acceptance tools exercise the shipped control instead of retired pursuit slots', () => {
  const registryCheck = readFileSync(new URL('../scripts/check-auto-target-registry.mjs', import.meta.url), 'utf8');
  const sourceCheck = readFileSync(new URL('../scripts/check-autopursuit.mjs', import.meta.url), 'utf8');
  const steeringProbe = readFileSync(new URL('../scripts/probe-auto-target-steering.mjs', import.meta.url), 'utf8');

  for (const [name, source] of [
    ['registry check', registryCheck],
    ['source check', sourceCheck],
    ['steering probe', steeringProbe],
  ]) {
    assert.doesNotMatch(source,
      /import .*pursuitSlotAssist|state\.input\.pursuitSlot|exercisePursuitSlot|queuePhysicsImpulse\(entity,\s*pursuitSlot/,
      `${name} must not validate the retired pursuit/orbit implementation`);
    assert.match(source, /autoFire|autoTargetVector|dynamic combat stick|combat stick/i,
      `${name} must exercise the current auto-target contract`);
  }
});
