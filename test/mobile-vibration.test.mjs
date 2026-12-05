import test from 'node:test';
import assert from 'node:assert/strict';
import { enhanceMobileTouch, mobileVibrationPattern, MOBILE_VIBRATE_MIN_GAP_S } from '../src/systems/mobile/bridge.js';

function patternPeak(spec, level) {
  const pattern = mobileVibrationPattern(spec, level);
  return Array.isArray(pattern) ? pattern[0] + pattern[2] : pattern;
}

test('Android vibration patterns are feature-safe, scaled by haptics, and shaped by pulse family', () => {
  const strong = { strong: 0.8, weak: 0.2, ms: 100 };
  const weak = { strong: 0.2, weak: 0.8, ms: 100 };
  assert.equal(typeof mobileVibrationPattern(strong, 'full'), 'number');
  assert.ok(Array.isArray(mobileVibrationPattern(weak, 'full')), 'weak/high pulses read as a double tap');
  assert.ok(patternPeak(strong, 'low') < patternPeak(strong, 'full'), 'low haptics scale the pulse down');
  assert.equal(mobileVibrationPattern(strong, 'off'), null);
  assert.equal(mobileVibrationPattern(null, 'full'), null);
});

test('the mobile bridge vibrates player beats through navigator.vibrate at most once per 80 ms', () => {
  const calls = [];
  const win = {
    innerWidth: 390, innerHeight: 844,
    navigator: { vibrate(pattern) { calls.push(pattern); return true; } },
    matchMedia: () => ({ matches: true }),
  };
  const doc = { body: {}, documentElement: { dataset: {} }, hidden: false };
  const listeners = new Map();
  const bus = { on(event, fn) { listeners.set(event, fn); return () => listeners.delete(event); }, emit(event, payload) { listeners.get(event)?.(payload); } };
  const state = {
    tick: 0, simTime: 10, mode: 'flight', playerId: 1,
    player: { alive: true }, ui: { screenStack: [] }, input: {}, entities: new Map(),
    settings: { controls: { touch: {} }, accessibility: { haptics: 'full' } },
  };
  const touch = {
    active: false, axes: {}, actions: {}, _btnHeld: {},
    tick() {}, _clearTouchState() {},
  };
  enhanceMobileTouch(touch, { state, bus }, {
    win, doc,
    mountView: () => ({ root: {}, destroy() {}, render() {} }),
  });
  touch.setEnabled(true);
  assert.equal(touch.active, true);

  bus.emit('ship:dash', { shipId: 1 });
  assert.equal(calls.length, 1, 'a player dash reaches Android vibration');
  bus.emit('ship:dash', { shipId: 1 });
  assert.equal(calls.length, 1, 'the second pulse inside 80 ms is throttled');
  state.simTime += MOBILE_VIBRATE_MIN_GAP_S + 0.01;
  bus.emit('ship:dash', { shipId: 1 });
  assert.equal(calls.length, 2, 'the next pulse fires after the throttle window');
  bus.emit('ship:dash', { shipId: 9 });
  state.simTime += 0.1;
  bus.emit('entity:killed', { killerId: 9 });
  assert.equal(calls.length, 2, 'NPC beats stay silent');
  state.simTime += 0.1;
  state.settings.accessibility.haptics = 'off';
  bus.emit('ship:dash', { shipId: 1 });
  assert.equal(calls.length, 2, 'the haptics setting owns the phone motor');

  delete win.navigator.vibrate;
  state.settings.accessibility.haptics = 'full';
  state.simTime += 0.1;
  assert.doesNotThrow(() => bus.emit('ship:dash', { shipId: 1 }), 'missing vibrate support is feature-detected');
  touch.destroy();
});
