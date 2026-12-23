// The centre callout asks the one arbiter, on the sim clock (STRUCT-ONE-VOICE-CENTRE).
// One shared bus for both modules — the ordinary same-realm bus — with the arbiter's state
// simTime advanced by hand: a tutorial floor refuses a centre claim, a granted claim holds
// barks behind it until its sim-clock ttl passes, a danger arrival cuts in at once, and a
// lower centre claim waits for the higher one's ttl instead of drawing over it.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import {
  CENTRE_PRIORITY_BASE, voiceArbiter,
} from '../src/ui/voiceArbiter.js';
import {
  bindCalloutVoice, claimCalloutVoice, claimVoice, releaseVoice, voiceFloorIsDanger, unbindCalloutVoice,
} from '../src/ui/calloutVoice.js';

function harness() {
  const bus = createBus();
  const state = { simTime: 0, tick: 0 };
  const helpers = {};
  const arbiter = Object.create(voiceArbiter);
  arbiter.init({ bus, state, helpers });
  bindCalloutVoice({ bus, state });
  const surfaces = [];
  const floors = [];
  const centreClaims = [];
  bus.on('voice:surface', (p) => surfaces.push(p));
  bus.on('voice:floor', (p) => floors.push(p));
  bus.on('voice:centre', (p) => centreClaims.push(p));
  return {
    bus, state, arbiter, surfaces, floors, centreClaims,
    say(msg) { helpers.voice.say(msg); },
    step() { arbiter.update(1 / 60, state); },
    advance(s) { state.simTime += s; state.tick = Math.round(state.simTime * 60); },
    teardown() { unbindCalloutVoice(); arbiter.destroy(); },
  };
}

test('(a) a tutorial line holding the floor refuses a centre claim', () => {
  const h = harness();
  try {
    h.say({ channel: 'tutorial', text: 'FIRE THE GUN', ttl: 5 });
    h.step();
    assert.deepEqual(h.surfaces.map((p) => p.text), ['FIRE THE GUN']);
    assert.equal(h.floors.at(-1).priority, 70, 'the arbiter reports the tutorial floor');
    assert.equal(claimCalloutVoice('sj:x', 3, 1500), false,
      'a stunt/Swarm centre word never draws over a danger-or-lesson floor');
    assert.equal(h.centreClaims.length, 0, 'a refused claim never reaches the arbiter');
  } finally { h.teardown(); }
});

test('(b) on an empty floor the claim is granted and a same-tick bark waits out its sim-clock ttl', () => {
  const h = harness();
  try {
    assert.equal(claimCalloutVoice('sj:x', 3, 1500), true);
    assert.deepEqual(h.centreClaims, [
      { key: 'sj:x', priority: CENTRE_PRIORITY_BASE + 3, ttlS: 1.5 },
    ]);
    assert.deepEqual(h.floors.at(-1), { priority: CENTRE_PRIORITY_BASE + 3, untilS: 1.5 },
      'the arbiter now reports the centre claim as the floor');
    h.say({ channel: 'bark', text: 'Got one!', ttl: 4 });
    h.step();
    assert.deepEqual(h.surfaces, [], 'the bark queues behind the live centre claim');
    h.advance(1.4);
    h.step();
    assert.deepEqual(h.surfaces, [], 'still inside the 1.5 s sim-clock claim');
    h.advance(0.2);
    h.step();
    assert.deepEqual(h.surfaces.map((p) => p.text), ['Got one!'],
      'the bark surfaces once the claim ttl passes on the sim clock');
  } finally { h.teardown(); }
});

test('(c) an alert said during a centre claim surfaces at once', () => {
  const h = harness();
  try {
    assert.equal(claimCalloutVoice('sj:x', 3, 1500), true);
    h.advance(0.5);
    h.say({ channel: 'alert', text: 'HULL CRITICAL', ttl: 3 });
    h.step();
    assert.deepEqual(h.surfaces.map((p) => p.text), ['HULL CRITICAL'],
      'danger outranks the centre claim and cuts in on the same tick');
    assert.equal(h.floors.at(-1).priority, 80, 'the floor reports the alert, not the claim');
  } finally { h.teardown(); }
});

test('(d) a lower centre claim is refused while a higher one lives, granted after its sim-clock ttl', () => {
  const h = harness();
  try {
    assert.equal(claimCalloutVoice('sj:boss', 5, 1500), true);
    assert.equal(claimCalloutVoice('sj:boss', 5, 1500), true, 'the same key merges in place');
    assert.equal(claimCalloutVoice('sj:x', 2, 1500), false,
      'a lower claim with a new key waits behind the higher one');
    h.advance(1.6);
    h.step();
    assert.equal(h.floors.at(-1).priority, 0, 'the floor is empty again after the ttl');
    assert.equal(claimCalloutVoice('sj:x', 2, 1500), true,
      'granted once the higher claim has expired on the sim clock');
  } finally { h.teardown(); }
});

test('unbound (headless single-module use) every claim is granted and nothing is emitted', () => {
  const h = harness();
  try {
    unbindCalloutVoice();
    const before = h.centreClaims.length;
    assert.equal(claimCalloutVoice('sj:x', 1, 1000), true);
    assert.equal(claimCalloutVoice('sj:y', 1, 1000), true);
    assert.equal(h.centreClaims.length, before, 'no voice:centre leaves an unbound lane');
  } finally { h.teardown(); }
});

test('Swarm lessons hold chatter, yield to an alert and release the floor on completion', t => {
  const h = harness();
  t.after(h.teardown);
  h.state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
  const claim = () => claimVoice('teach:rope', 70, 6000);
  assert.ok(claim());
  h.say({ channel: 'bark', text: 'Kiln', ttl: 8 });
  h.say({ channel: 'info', text: 'Scrap', ttl: 8 });
  h.step();
  assert.deepEqual(h.surfaces, []);
  h.advance(.1);
  h.say({ channel: 'alert', text: 'Incoming', ttl: 1 });
  h.step();
  assert.ok(voiceFloorIsDanger());
  assert.equal(claim(), false);
  h.advance(1.1);
  h.step();
  assert.ok(claim());
  releaseVoice('teach:rope');
  h.step();
  assert.deepEqual(h.surfaces.map(p => p.text), ['Incoming', 'Kiln']);
});
