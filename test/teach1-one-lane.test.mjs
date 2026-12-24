// TEACH-1 — one teaching lane for both doors (lane 2 queue, 2026-12-05).
//
// The rule: the Swarm teaching lane is the ONLY teaching owner. Adventure's first-use hints
// (hud:firstUse, emitted by onboarding and the tether heads after their once-per-save
// player.hints gate) feed the same one-card margin lane instead of the hud.js floating string
// and toast fallback that used to race it. Seen cards persist: the sim marks player.hints[key]
// at speak time and the save restore shallow-merges the hints bag over fresh defaults, so a
// save round trip keeps them and an old save missing the bag still loads.
//
// Run: node --test test/teach1-one-lane.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  mountSwarmTeaching,
  liveTeachingCardIds,
  resetSwarmTeachingSession,
} from '../src/ui/swarmTeaching.js';
import { installDom } from './helpers/swarmTeachingDom.mjs';

// A doc shaped for the lane's host, copied from test/swarm-one-teaching-card.test.mjs.

function createBus() {
  const handlers = new Map();
  return {
    on(name, fn) { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(fn); return () => {}; },
    emit(name, payload) { for (const fn of handlers.get(name) || []) fn(payload); },
    count(name) { return (handlers.get(name) || []).length; },
  };
}

test('the lane subscribes to hud:firstUse and queues Adventure first-use hints in offer order', () => {
  const dom = installDom();
  try {
    resetSwarmTeachingSession();
    const bus = createBus();
    mountSwarmTeaching({ bus, state: { playerId: 1, entities: { get: () => null }, simTime: 0 } });
    assert.ok(bus.count('hud:firstUse') > 0, 'no hud:firstUse subscription on the lane');
    bus.emit('hud:firstUse', { verbId: 'cargo', text: 'Cargo aboard.', entityId: null });
    bus.emit('hud:firstUse', { verbId: 'firstGate', text: 'Gates jump you between sectors.', entityId: null });
    assert.deepEqual(liveTeachingCardIds(), ['firstuse:cargo', 'firstuse:firstGate']);
  } finally {
    resetSwarmTeachingSession();
    dom.restore();
  }
});

test('a hud:firstUse without verb or text never enters the queue', () => {
  const dom = installDom();
  try {
    resetSwarmTeachingSession();
    const bus = createBus();
    mountSwarmTeaching({ bus, state: { playerId: 1, entities: { get: () => null }, simTime: 0 } });
    bus.emit('hud:firstUse', null);
    bus.emit('hud:firstUse', { verbId: '', text: 'no verb' });
    bus.emit('hud:firstUse', { verbId: 'x', text: '' });
    assert.deepEqual(liveTeachingCardIds(), []);
  } finally {
    resetSwarmTeachingSession();
    dom.restore();
  }
});
