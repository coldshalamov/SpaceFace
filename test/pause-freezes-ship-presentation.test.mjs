// Pause freeze: world-anchored ship presentation rides the sim clock and the
// time-effects-scaled frame delta — a held world holds still instead of animating
// on wall time (kill-cam hard freeze, bullet-time, restore latch, lab holds).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import { finalizeShip } from '../src/render/ships/shipKit.js';
import { factoryPresentationNow, setFactoryPresentationNow } from '../src/render/visualFactory.js';
import { beginWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';

const RENDERER = new URL('../src/render/renderer.js', import.meta.url);
const FACTORY = new URL('../src/render/visualFactory.js', import.meta.url);

function kitFanShip() {
  const root = new THREE.Group();
  const hull = new THREE.Group();
  root.add(hull);
  const fan = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
  hull.add(fan);
  finalizeShip({
    root, hull, decals: [], driveParts: { fan },
    entity: { radius: 10, vel: { x: 60, z: 0 } }, designRadius: 10,
  });
  return { root, fan };
}

test('the drive-fan closure is a pure function of the clock it is fed', () => {
  const { root, fan } = kitFanShip();
  assert.equal(typeof root.userData.updateDriveState, 'function');
  root.userData.updateDriveState(null, 10);
  const parked = fan.rotation.x;
  root.userData.updateDriveState(null, 20);
  const spinning = fan.rotation.x;
  assert.notEqual(spinning, parked, 'a moving sim clock spins the fan');
  // The freeze case: the same clock fed again must leave the picture identical.
  root.userData.updateDriveState(null, 20);
  assert.equal(fan.rotation.x, spinning, 'a held clock holds the picture still');
});

test('syncEntityViews feeds simNow to the world-anchored closures', () => {
  const src = readFileSync(RENDERER, 'utf8');
  // ONE WORLD CLOCK: the closures read the frame's presented moment, not the state mirror.
  assert.match(src, /const worldFrame = getWorldFrame\(\);/);
  assert.match(src, /const simNow = !headless \? worldFrame\.t/);
  const motion = readFileSync(new URL('./entityViewMotion.js', RENDERER), 'utf8');
  assert.match(src, /updateEntityViewMotion\(motion, entity, mesh,/);
  assert.match(motion, /updateRuntimeState\(entity, simNow\)/);
  assert.match(motion, /updateDamageState\(entity, simNow\)/);
  assert.match(motion, /updateDriveState\(entity, simNow\)/);
  // The shield clock lives in the pooled helper and reads the same world moment, so a pause or a
  // held world holds the shell with the rest of the picture.
  assert.match(src, /tickShieldShellClock\(this\._shipAuxPool, this\.state\)/);
  const effects = readFileSync(new URL('./shipEffectPools.js', RENDERER), 'utf8');
  assert.match(effects, /setShieldShellClock\(material, worldTime\(\), motionReduce\)/);
});

test('the per-entity motion block and flash decay ride the scaled presentation delta', () => {
  const src = readFileSync(RENDERER, 'utf8');
  // ONE WORLD CLOCK (perf-prepare-spine, 12-12): the flash-decay delta is the WorldFrame's
  // game delta, not a separately scaled wall delta. gameDt already carries the time-effects
  // rate and is exactly 0 while the world is held, so a pause freezes the flash decay.
  assert.match(src, /const clock = presentationFrame\?\.worldFrame \?\? getWorldFrame\(\);/);
  assert.match(src, /this\._presentationFrameDt = clock\.gameDt;/);
  const motion = readFileSync(new URL('./entityViewMotion.js', RENDERER), 'utf8');
  assert.match(motion, /if \(!farSpeck && presFrameDt > 0\)/);
  // The motion block and ship tilt take the WorldFrame's delta: what the hulls advanced by.
  assert.match(src, /const presFrameDt = !headless \? worldFrame\.dt/);
  assert.match(src, /tryPresentedCall\(this, 'ship-pitch', tailShipPitch, undefined, worldFrame\.dt, worldFrame\.t\)/);
  // No wall-clock dt feeds the micro-motion block: the old fallback would force a
  // motion step during the restore latch that is supposed to publish a held picture.
  assert.doesNotMatch(motion, /const frameDt = this\._lastFrameDt \|\| 0\.016667/);
});

test('the WorldFrame game delta the renderer reads is zero while the world is held', () => {
  resetWorldFrame();
  const tick = (n, simTime) => ({ tick: n, simTime, rate: 1, epoch: 1, publish: n });
  const history = (newest) => ({ count: 2, ticks: [tick(newest, newest / 60), tick(newest - 1, (newest - 1) / 60)] });
  beginWorldFrame({ frame: 1, wallNowMs: 0, wallDt: 1 / 60, history: history(10) });
  const running = beginWorldFrame({ frame: 2, wallNowMs: 16, wallDt: 1 / 60, history: history(11) });
  assert.ok(running.gameDt > 0, 'a running world advances the presentation delta');
  const held = beginWorldFrame({ frame: 3, wallNowMs: 33, wallDt: 1 / 60, history: history(11), worldState: 'held' });
  assert.equal(held.gameDt, 0, 'a held world hands the flash decay and motion block a zero delta');
  resetWorldFrame();
});

test('the factory self-animation lane follows the pushed presentation clock', () => {
  setFactoryPresentationNow(42);
  assert.equal(factoryPresentationNow(), 42, 'the pushed sim clock drives self-animation time');
  setFactoryPresentationNow(42); // a held world re-pushes the same instant
  assert.equal(factoryPresentationNow(), 42, 'a held sim clock holds the lane');
  setFactoryPresentationNow(null);
  assert.equal(factoryPresentationNow(), null, 'an un-driven lane keeps the wall-clock fallback');
});

test('prepareFrame publishes sim time to the factory lane the onBeforeRender drivers read', () => {
  const src = readFileSync(RENDERER, 'utf8');
  assert.match(src, /setFactoryPresentationNow\(worldFrame\.free \? worldFrame\.phase : worldFrame\.t\)/);
  const factory = readFileSync(FACTORY, 'utf8');
  // The wall-clock consumers (nav blinkers, spinning gems, engine flicker) go through nowSec(),
  // which the presentation lane overrides when the renderer drives it.
  assert.match(factory, /if \(_presentationNow != null\) return _presentationNow/);
  assert.match(factory, /const t = nowSec\(\)/);
});
