// Death to Again is fast: the plate opens at 0.6 sim seconds, Enter and R fire Again once, a
// same-arena Again goes through the one launch route (the engine reuses the resident arena), and
// the Again veil's pre-roll is capped at 300 ms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESULTS_DEATH_DELAY_S } from '../src/systems/survivalResults.js';
import { AGAIN_PREROLL } from '../src/ui/loadingPresenter.js';
import { mountRunOverKeys } from '../src/ui/screens/crucible.js';
import { swarmPlaySetup, buildSwarmAgainRequest, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';

test('the Run Over plate is due 0.6 sim seconds after the death', () => {
  assert.equal(RESULTS_DEATH_DELAY_S, 0.6);
});

test('the Again veil pre-roll is 300 ms at most', () => {
  assert.ok(AGAIN_PREROLL.capMs <= 300);
});

function pressKeys(keys) {
  const listeners = [];
  const doc = {
    addEventListener: (t, fn) => { if (t === 'keydown') listeners.push(fn); },
    removeEventListener: () => {},
  };
  const screenDef = {};
  let presses = 0;
  mountRunOverKeys(screenDef, doc, () => true, { owns: () => false, press: () => { presses += 1; } });
  screenDef._runOverOpenedAt = -1e9; // past the mash guard
  for (const key of keys) for (const fn of listeners) fn({ key, code: key === 'r' ? 'KeyR' : key, target: null });
  return presses;
}

test('Enter and R each fire Again once; Space never does', () => {
  assert.equal(pressKeys(['Enter']), 1);
  assert.equal(pressKeys(['r']), 1);
  assert.equal(pressKeys([' ']), 0);
});

test('a same-arena Again is one game:new through the ordinary route, same room', () => {
  const first = swarmPlaySetup({});
  assert.ok(first);
  const events = [];
  const bus = { emit: (event, payload) => events.push({ event, payload }) };
  assert.equal(requestCrucibleRun(bus, first, first.ruleset), true);
  const again = buildSwarmAgainRequest(null);
  assert.ok(again);
  assert.equal(again.setup.arenaId, first.arenaId, 'same arena, so the resident room is reused');
  events.length = 0;
  assert.equal(requestCrucibleRun(bus, again.setup, again.ruleset), true);
  assert.equal(events.filter((e) => e.event === 'game:new').length, 1);
});

test('holding Enter through defeat never reactivates the focused button after the guard expires', () => {
  const plate = {};
  const target = { tagName: 'BUTTON' };
  let calls = 0, prevented = false;
  mountRunOverKeys(plate, null, () => true, {
    owns: node => node === target, press: () => calls++,
  });
  plate._runOverOpenedAt = -1e9;
  plate._runOverKey({ key: 'Enter', repeat: true, target, preventDefault() { prevented = true; } });
  assert.ok(prevented, 'native key repeat would click the button');
  assert.equal(calls, 0);
  plate._runOverKey({ key: 'Enter', repeat: false, target });
  assert.equal(calls, 1);
});
