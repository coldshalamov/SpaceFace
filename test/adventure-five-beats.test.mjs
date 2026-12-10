// The Adventure opening is five named beats; the ticket is offered at first dock.
// Run: node --test test/adventure-five-beats.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { onboarding, BEATS, BEAT_IDS } from '../src/systems/onboarding.js';
import { STARTER_TICKET_OFFERED } from '../src/data/starterJobs.js';

function harness() {
  const state = createGameState(4242);
  const bus = createBus();
  const sys = Object.create(onboarding);
  sys.state = state;
  sys.bus = bus;
  sys._lastTextAtS = -Infinity;
  const boards = [];
  sys.registry = { get: (id) => (id === 'missions' ? { ensureBoard: (s) => boards.push(s), releaseOnboardingNavigation() {} } : null) };
  state.onboarding = { active: true, finished: false, currentBeat: -1, beatDoneAt: {}, firedFollowups: {} };
  state.simTime = 100;
  return { state, bus, sys, boards, ob: state.onboarding };
}

test('one table: rope, raider, dock, ticket, free', () => {
  assert.deepEqual(BEATS.map((b) => b.key), ['rope', 'raider', 'dock', 'ticket', 'free']);
  assert.deepEqual([...BEAT_IDS], ['rope', 'raider', 'dock', 'ticket', 'free']);
});

test('the drill files and the ticket wait are deleted', () => {
  for (const f of ['flightDrill.js', 'firstHalfHourPace.js']) {
    assert.equal(fs.existsSync(new URL(`../src/onboarding/${f}`, import.meta.url)), false, f);
  }
  const src = fs.readFileSync(new URL('../src/systems/onboarding.js', import.meta.url), 'utf8');
  assert.equal(/flightDrill|firstHalfHourPace|_spawnTrainer|_enterClaimedBeat/.test(src.replace(/^\s*\/\/.*$/gm, '')), false);
});

test('each beat transitions once, in order, and the ticket is offered at first dock', () => {
  const h = harness();
  const order = [];
  const advance = () => { h.state.simTime += 10; h.sys._tryAdvanceBeat(); order.push(BEATS[h.ob.currentBeat]?.key); };
  advance();
  assert.equal(order.at(-1), 'rope');
  h.sys._beatDone(BEATS[0]);
  advance();
  assert.equal(order.at(-1), 'raider');
  // the raider beat ends the moment the rope latches the raider (R16)
  h.sys._onBeatEvent('raid:latched', { targetId: 1 });
  assert.notEqual(h.ob.beatDoneAt.raider, undefined, 'rope-latched ends the raider beat');
  advance();
  assert.equal(order.at(-1), 'dock');
  assert.equal(h.ob.starterStep, undefined, 'no ticket before the dock');
  h.sys._onBeatEvent('dock:docked', { stationId: 'station_helios' });
  assert.equal(h.ob.beatDoneAt.dock != null, true);
  assert.equal(h.ob.starterStep, STARTER_TICKET_OFFERED, 'docking offers the hull ticket');
  assert.deepEqual(h.boards.at(-1), 'station_helios', 'the Helios board is built with the ticket on it');
  assert.equal(BEATS[h.ob.currentBeat].key, 'ticket', 'the ticket beat opens at the berth with no wait');
  h.sys._onMissionAccepted({ missionId: 7, source: 'starterJob' });
  assert.equal(h.ob.beatDoneAt.ticket != null, true);
  assert.equal(h.ob.finished, true, 'accepting the ticket frees the ship');
  assert.deepEqual(order, ['rope', 'raider', 'dock']);
});

test('an old save lands on a beat this table has', () => {
  const h = harness();
  h.sys.state.onboarding = { active: true, finished: false, currentBeat: 3, beatDoneAt: {}, firedFollowups: {} };
  const rec = h.sys.serialize();
  for (const [old, now] of [['burst', 'dock'], ['claimed', 'raider'], ['seam', 'dock'], ['choice', 'ticket'], ['tether', 'rope']]) {
    h.sys.deserialize({ ...JSON.parse(JSON.stringify(rec)), version: 2, currentBeatKey: old, beatDoneAt: { tether: 1, raid: 2, choice: 3 } });
    assert.equal(BEATS[h.state.onboarding.currentBeat]?.key, now, old);
    assert.deepEqual(Object.keys(h.state.onboarding.beatDoneAt).sort(), ['raider', 'rope', 'ticket']);
  }
});
