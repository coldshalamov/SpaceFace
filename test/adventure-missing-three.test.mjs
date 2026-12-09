// The missing-three rail is gone: no verb lecture holds the first job choice, an old save that
// carries the rail drops it, and the rail speaks one instruction at a time.
// Run: node --test test/adventure-missing-three.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { onboarding } from '../src/systems/onboarding.js';

function harness() {
  const state = createGameState(4242);
  const bus = createBus();
  const sys = Object.create(onboarding);
  sys.state = state;
  sys.bus = bus;
  const toasts = [];
  bus.on('toast', (p) => toasts.push(p));
  const said = [];
  bus.on('tutorial:say', (p) => said.push(p));
  return { state, bus, sys, toasts, said };
}

test('the missing-three module and its holds are deleted', () => {
  assert.equal(fs.existsSync(new URL('../src/onboarding/missingThree.js', import.meta.url)), false);
  const src = fs.readFileSync(new URL('../src/systems/onboarding.js', import.meta.url), 'utf8');
  assert.equal(/missingThree|MISSING_THREE/.test(src.replace(/d\.missingThree/g, '')), false,
    'the owner keeps no missing-three state, gate or waypoint');
  for (const name of ['_maybeAdvanceMissingThree', '_startMissingThreeBeat', '_missingThree', '_setMissingThreeWaypoint']) {
    assert.equal(onboarding[name], undefined, `${name} is gone`);
  }
});

test('a fresh rescue start never builds a verb rail in front of the job choice', () => {
  const h = harness();
  h.state.onboarding = { active: true, finished: false, currentBeat: -1, beatDoneAt: {}, firedFollowups: {} };
  assert.equal(h.state.onboarding.missingThree, undefined);
  assert.equal(h.sys.serialize()?.missingThree, undefined, 'a save never writes the deleted rail');
});

test('an old save that carries the rail drops it with its line and Range pointer', () => {
  const h = harness();
  h.sys.state.onboarding = { active: true, finished: false, currentBeat: 3, beatDoneAt: {}, firedFollowups: {} };
  const record = h.sys.serialize();
  record.missingThree = { active: true, completed: false, current: 'boost',
    beats: { boost: { state: 'current' } } };
  record.beatAction = 'Hold boost.';
  h.sys.deserialize(JSON.parse(JSON.stringify(record)));
  const ob = h.state.onboarding;
  assert.equal(ob.missingThree, undefined);
  assert.equal(ob.beatAction, '');
  assert.equal(ob.rangePromptActive, false);
});

test('one instruction at a time: the banner stays quiet when the tracker already says the line', () => {
  const h = harness();
  h.state.onboarding = { active: true, finished: false, currentBeat: 0, beatDoneAt: {}, firedFollowups: {} };
  h.state.nav = { waypoint: { onboarding: true, reason: 'Rope the rock.', markerId: 'onboarding:tether' } };
  h.sys._sayTutorial('Rope the rock.');
  assert.equal(h.said.length, 1, 'the tutorial event still fires for audio and audit');
  assert.equal(h.toasts.length, 0, 'no banner repeats the tracker line');
  h.sys._sayTutorial('Brake to a stop.');
  assert.equal(h.toasts.length, 1, 'a line with no live tracker step speaks as the banner');
});
