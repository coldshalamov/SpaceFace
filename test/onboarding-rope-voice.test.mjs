import assert from 'node:assert/strict';
import test from 'node:test';
import { MessageChannel, receiveMessageOnPort } from 'node:worker_threads';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { BEATS, onboarding } from '../src/systems/onboarding.js';
import { voiceArbiter } from '../src/ui/voiceArbiter.js';

function lesson(t) {
  const state = createGameState(7);
  state.playerId = 1;
  state.mode = 'flight';
  state.simTime = 10;
  const bus = createBus(), helpers = {};
  const voice = Object.create(voiceArbiter), rail = Object.create(onboarding);
  voice.init({ state, bus, helpers });
  rail.init({ state, bus, helpers });
  const rock = { id: 699, type: 'asteroid', occupantGeneration: 12, alive: true,
    pos: { x: 30, z: 0 }, data: { onboarding: true, rescueRole: 'rock' } };
  state.entities.set(1, { id: 1, pos: { x: 0, z: 0 } });
  state.entities.set(rock.id, rock);
  state.player.targetId = rock.id;
  rail._derelictId = rock.id;
  rail._derelictBody = rock;
  rail._derelictGeneration = rock.occupantGeneration;
  rail._refreshBeatPanel = () => {};
  state.onboarding = {
    active: true, currentBeat: BEATS.findIndex(b => b.key === 'rope'),
    openingCast: { rock: rock.id }, firedFollowups: {}, beatDoneAt: {},
  };
  // Compare local presentation with the same events after a worker message boundary.
  const { port1, port2 } = new MessageChannel();
  t.after(() => { port1.close(); port2.close(); });
  const events = [];
  for (const name of ['voice:surface', 'voice:clear', 'voice:floor', 'tutorial:say', 'toast']) {
    bus.on(name, payload => events.push({ name, payload }));
  }
  const step = () => {
    state.simTime += 0.1;
    voice.update(0.1, state);
    port1.postMessage(events);
    const wire = receiveMessageOnPort(port2).message;
    assert.deepEqual(wire, events);
    events.length = 0;
    return wire.filter(e => ['voice:surface', 'voice:clear'].includes(e.name));
  };
  const latch = () => {
    state.player.tether = { active: true, targetId: rock.id, attachmentId: 42 };
    bus.emit('tether:latched', { sourceId: 1, targetId: rock.id, attachmentId: 42 });
  };
  return { state, helpers, step, latch, rail };
}

test('the opening let-go instruction clears with the line before its six-second timeout', t => {
  const { state, step, latch } = lesson(t);
  latch();
  const [shown] = step();
  assert.equal(shown.name, 'voice:surface');
  assert.match(shown.payload.text, /again .*let go/i);
  assert.deepEqual(step(), []);
  state.player.tether = { active: false, targetId: null, attachmentId: null };
  assert.deepEqual(step(), [{ name: 'voice:clear', payload: { id: shown.payload.id } }]);
});

test('a queued instruction cannot resurface after a break and new grip on the same rock', t => {
  const { state, helpers, step, latch } = lesson(t);
  helpers.voice.say({ channel: 'alert', text: 'Danger', id: 'urgent', priority: 110, ttl: 1 });
  assert.equal(step()[0].payload.text, 'Danger');
  latch();
  assert.deepEqual(step(), []);
  state.player.tether.attachmentId = 43;
  state.simTime += 1;
  assert.deepEqual(step().map(e => e.name), ['voice:clear']);
});

test('the next lesson sharing the same voice slot survives release', t => {
  const { state, rail, step, latch } = lesson(t);
  latch();
  step();
  rail._sayTutorial('Return to Helios.');
  state.player.tether = null;
  assert.deepEqual(step().map(e => e.payload.text), ['Return to Helios.']);
});

test('a proximity check after latch cannot override let-go with Rope it', t => {
  const { rail, latch, step } = lesson(t);
  latch();
  rail._resolveProximityDone();
  assert.match(step()[0].payload.text, /again .*let go/i);
});

// Selecting the rock used to say "Rope it." The lesson now speaks at the catch (fafe343fa8), so the
// let-go cue is the one that has to leave with whatever it was about.
test('selecting the rock says nothing: the lesson speaks at the catch', t => {
  const { rail, step } = lesson(t);
  rail._resolveProximityDone();
  assert.deepEqual(step(), []);
});

for (const [reason, change] of [
  ['a grip on something else', s => { s.player.tether = { active: true, targetId: 700, attachmentId: 44 }; }],
  ['a completed lesson', s => { s.onboarding.beatDoneAt.rope = s.simTime; }],
  ['a new session', s => { s.onboarding = { ...s.onboarding }; }],
]) {
  test('the let-go instruction retires on ' + reason, t => {
    const { state, latch, step } = lesson(t);
    latch();
    const [shown] = step();
    assert.match(shown.payload.text, /again .*let go/i);
    change(state);
    assert.deepEqual(step(), [{ name: 'voice:clear', payload: { id: shown.payload.id } }]);
  });
}

test('a preempted let-go instruction cannot return over the dock objective', t => {
  const { state, helpers, step, latch } = lesson(t);
  latch();
  assert.match(step()[0].payload.text, /again .*let go/i);
  helpers.voice.say({ channel: 'alert', text: 'Collision', id: 'urgent', priority: 110, ttl: 1 });
  assert.equal(step().at(-1).payload.text, 'Collision');
  state.onboarding.beatDoneAt.rope = state.simTime;
  state.simTime += 1;
  assert.deepEqual(step().map(e => e.name), ['voice:clear']);
});
