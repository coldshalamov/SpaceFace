// Four event seams emitted by the massline and never subscribed by a player sense.
// The seam still names each moment in handlineSenseLine, but the X3 Adventure glass admits only
// plain words: design/program/finish/swarm/README.md §4 lists "SNAG", "WINDOW" and "RIDE" as
// words that never draw, so the flight callout refuses them while a plain word still speaks.
// Seed 4242 is the script, not a sim roll.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createStuntCallout, calloutTextFor, handlineSenseLine } from '../src/ui/stuntCallout.js';
import { plainCallout } from '../src/ui/attentionGlass.js';
import { makeCalloutMount } from './helpers/calloutSeam.mjs';

const SEED = 4242;

test('snap grades are named by the seam; the X3 plain-glass rule keeps SNAG off the callout', () => {
  assert.deepEqual(
    handlineSenseLine('tether:snapCatch', { rating: 'clean', landTangentialSpeed: 120 }),
    { key: 'snap-catch', name: 'CLEAN SNAG', detail: '120' });
  assert.deepEqual(
    handlineSenseLine('tether:snapCatch', { rating: 'rough', landTangentialSpeed: 40 }),
    { key: 'snap-catch', name: 'ROUGH SNAG', detail: '40' });
  assert.equal(plainCallout('CLEAN SNAG'), null,
    'X3 plain-glass rule: SNAG is jargon, so the flight callout refuses the clean grade');
  assert.equal(plainCallout('ROUGH SNAG'), null,
    'X3 plain-glass rule: SNAG is jargon, so the flight callout refuses the rough grade');
  const { callout, bus } = mount();
  try {
    bus.emit('tether:snapCatch', { rating: 'clean', landTangentialSpeed: 120 });
    callout.update(0);
    assert.equal(calloutTextFor(callout.root), '',
      'CLEAN SNAG is seam language, never an Adventure callout line');
    bus.emit('tether:snapCatch', { rating: 'rough', landTangentialSpeed: 40 });
    callout.update(0);
    assert.equal(calloutTextFor(callout.root), '',
      'ROUGH SNAG is seam language, never an Adventure callout line');
    // Positive control on the same mount: a plain word still speaks, so the silence above is
    // the glass refusing jargon, not a dead callout lane.
    bus.emit('tether:snagCleared', { reason: 'cleared', tick: SEED });
    callout.update(0);
    assert.match(calloutTextFor(callout.root), /LINE CLEAR/);
  } finally { callout.destroy(); }
});

const mount = makeCalloutMount({ createStuntCallout, seed: SEED });

test('the release-window close is named by the seam; WINDOW CLOSED is jargon on the X3 glass', () => {
  assert.equal(handlineSenseLine('massline:releaseWindow', { open: true }), null);
  assert.deepEqual(
    handlineSenseLine('massline:releaseWindow', { open: false, tick: SEED }),
    { key: 'window-shut', name: 'WINDOW CLOSED', detail: '' });
  assert.equal(plainCallout('WINDOW CLOSED'), null,
    'X3 plain-glass rule: WINDOW is jargon, so the flight callout refuses the close');
  const { bus, callout } = mount();
  try {
    bus.emit('massline:releaseWindow', { open: false, tick: SEED });
    callout.update(0);
    assert.equal(calloutTextFor(callout.root), '',
      'WINDOW CLOSED is seam language, never an Adventure callout line');
    // Positive control on the same mount: the lane is alive, it just refuses jargon.
    bus.emit('tether:snagCleared', { reason: 'cleared', tick: SEED });
    callout.update(0);
    assert.match(calloutTextFor(callout.root), /LINE CLEAR/);
  } finally { callout.destroy(); }
});

test('the ride start is named by the seam; RIDE and its digits stay off the X3 glass', () => {
  assert.deepEqual(
    handlineSenseLine('massline:rideStarted', { anchorSpeed: 86.4, targetId: 2 }),
    { key: 'ride-started', name: 'RIDE', detail: '86' });
  assert.equal(plainCallout('RIDE'), null,
    'X3 plain-glass rule: RIDE is jargon, so the flight callout refuses it');
  const { bus, callout } = mount();
  try {
    bus.emit('massline:rideStarted', { anchorSpeed: 86.4, targetId: 2 });
    callout.update(0);
    assert.equal(calloutTextFor(callout.root), '',
      'RIDE and its anchor-speed digits are seam language, never an Adventure callout line');
    // Positive control on the same mount: the lane is alive, it just refuses jargon.
    bus.emit('tether:snagCleared', { reason: 'cleared', tick: SEED });
    callout.update(0);
    assert.match(calloutTextFor(callout.root), /LINE CLEAR/);
  } finally { callout.destroy(); }
});

test('tether:snagCleared reaches a callout that the line is clear', () => {
  const { bus, callout } = mount();
  bus.emit('tether:snagCleared', { reason: 'cleared', tick: SEED });
  callout.update(0);
  assert.match(calloutTextFor(callout.root), /LINE CLEAR/);
  callout.destroy();
});

test('massline:throw reaches a callout naming the throw speed', () => {
  const { bus, callout } = mount();
  const heard = [];
  bus.on('callout:firstBeat', (p) => heard.push(p.text));
  bus.emit('massline:throw', { releaseId: 'massline:throw:4242:9', payloadSpeed: 133.2 });
  callout.update(0);
  // The first throw of a run is a first beat: it speaks in the centre seat, once (the speed
  // figure belongs to the detail surfaces).
  assert.deepEqual(heard, ['THROWN']);
  callout.destroy();
});

test('snap catches are graded by the seam; SNAG stays off the X3 glass and unrated snaps stay quiet', () => {
  assert.equal(handlineSenseLine('tether:snapCatch', { rating: 'missed' }), null);
  assert.deepEqual(
    handlineSenseLine('tether:snapCatch', { rating: 'clean', landTangentialSpeed: 41.6, targetId: 2 }),
    { key: 'snap-catch', name: 'CLEAN SNAG', detail: '42' });
  assert.equal(plainCallout('CLEAN SNAG'), null,
    'X3 plain-glass rule: SNAG is jargon, so the flight callout refuses the grade and its digits');
  const { bus, callout } = mount();
  try {
    bus.emit('tether:snapCatch', { rating: 'clean', landTangentialSpeed: 41.6, targetId: 2 });
    callout.update(0);
    assert.equal(calloutTextFor(callout.root), '',
      'CLEAN SNAG and the kept-speed digits are seam language, never an Adventure callout line');
    // Positive control on the same mount: the lane is alive, it just refuses jargon.
    bus.emit('tether:snagCleared', { reason: 'cleared', tick: SEED });
    callout.update(0);
    assert.match(calloutTextFor(callout.root), /LINE CLEAR/);
  } finally { callout.destroy(); }
});

test('tether:reelPump warns only when the stroke is hot', () => {
  assert.equal(handlineSenseLine('tether:reelPump', { risk: 'low', strain: 0.2 }), null);
  assert.equal(handlineSenseLine('tether:reelPump', { risk: 'medium', strain: 0.5 }), null);
  const { bus, callout } = mount();
  bus.emit('tether:reelPump', { risk: 'medium', strain: 0.5, targetId: 2 });
  callout.update(0);
  assert.equal(calloutTextFor(callout.root), '');
  bus.emit('tether:reelPump', { risk: 'high', strain: 0.8, targetId: 2 });
  callout.update(0);
  assert.match(calloutTextFor(callout.root), /PUMP HOT/);
  callout.destroy();
});
