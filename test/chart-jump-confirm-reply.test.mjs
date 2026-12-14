// ROW 17 — "Set Course & Jump" on the chart confirms an ACCEPTED jump even when the answer
// arrives after the emitting call has returned.
//
// `world:requestJump` is a MAIN_TO_SIM event, so in production the world answers it from the
// worker on a later message: `jump:chargeStart` when the drive accepts, `jump:chargeAbort` when
// it refuses. The chart used to unsubscribe inside the same call, so it heard neither and only
// refusals were ever voiced. These tests drive the real bus and prove the reply window:
//   - a late acceptance toasts the sector name exactly once and releases both listeners;
//   - a late refusal stays silent and releases both listeners;
//   - a reply for another target is ignored until the matching one arrives;
//   - a second press replaces the first pair, so the stale press never answers;
//   - a repeated chargeStart after acceptance never toasts twice.
//
// Run: node --test test/chart-jump-confirm-reply.test.mjs

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { emitGalaxyMapPrimaryAction, dropPendingJumpReply } from '../src/ui/chart/chartScreen.js';

const TARGET = 'sector_ceres_belt';
const LABEL = 'Ceres Belt';
const TOAST_TEXT = 'Course set: jump to Ceres Belt';

function coursePayload(label = LABEL, sectorId = TARGET) {
  return { type: 'sector', sectorId, path: null, label };
}

function action(targetSectorId = TARGET, label = LABEL) {
  return {
    kind: 'jump',
    targetSectorId,
    coursePayload: coursePayload(label, targetSectorId),
  };
}

function listenerCount(bus, event) {
  return bus._listeners.get(event)?.size ?? 0;
}

function collectToasts(bus) {
  const toasts = [];
  bus.on('toast', (t) => toasts.push(t));
  return toasts;
}

test('late acceptance toasts the sector name once and releases the listeners', () => {
  const bus = createBus();
  const toasts = collectToasts(bus);

  assert.equal(emitGalaxyMapPrimaryAction(bus, action()), true);
  assert.equal(toasts.length, 0, 'nothing is promised before the world answers');
  assert.equal(listenerCount(bus, 'jump:chargeStart'), 1, 'the reply window is open');
  assert.equal(listenerCount(bus, 'jump:chargeAbort'), 1);

  bus.emit('jump:chargeStart', { targetSectorId: TARGET, via: 'gate' });

  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].text, TOAST_TEXT);
  assert.equal(listenerCount(bus, 'jump:chargeStart'), 0, 'the answered pair is released');
  assert.equal(listenerCount(bus, 'jump:chargeAbort'), 0);
  dropPendingJumpReply();
});

test('late abort stays silent and releases the listeners', () => {
  const bus = createBus();
  const toasts = collectToasts(bus);

  assert.equal(emitGalaxyMapPrimaryAction(bus, action()), true);
  bus.emit('jump:chargeAbort', { reason: 'busy' });

  assert.equal(toasts.length, 0, 'the receipt lane voices refusals, not this path');
  assert.equal(listenerCount(bus, 'jump:chargeStart'), 0);
  assert.equal(listenerCount(bus, 'jump:chargeAbort'), 0);
  dropPendingJumpReply();
});

test('a chargeStart for another target waits for the requested one', () => {
  const bus = createBus();
  const toasts = collectToasts(bus);

  assert.equal(emitGalaxyMapPrimaryAction(bus, action()), true);
  bus.emit('jump:chargeStart', { targetSectorId: 'sector_pallas_drift', via: 'gate' });
  assert.equal(toasts.length, 0, 'a different sector is not this request\'s answer');
  assert.equal(listenerCount(bus, 'jump:chargeStart'), 1, 'the pair is still waiting');

  bus.emit('jump:chargeStart', { targetSectorId: TARGET, via: 'gate' });
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].text, TOAST_TEXT);
  assert.equal(listenerCount(bus, 'jump:chargeStart'), 0);
  assert.equal(listenerCount(bus, 'jump:chargeAbort'), 0);
  dropPendingJumpReply();
});

test('two presses leave one pending pair, and only the latest press is voiced', () => {
  const bus = createBus();
  const toasts = collectToasts(bus);

  assert.equal(emitGalaxyMapPrimaryAction(bus, action('sector_ceres_belt', 'Ceres Belt')), true);
  assert.equal(emitGalaxyMapPrimaryAction(bus, action('sector_pallas_drift', 'Pallas Drift')), true);
  assert.equal(listenerCount(bus, 'jump:chargeStart'), 1, 'the older pair was dropped, not stacked');
  assert.equal(listenerCount(bus, 'jump:chargeAbort'), 1);

  bus.emit('jump:chargeStart', { targetSectorId: 'sector_ceres_belt', via: 'gate' });
  assert.equal(toasts.length, 0, 'the replaced press never answers');

  bus.emit('jump:chargeStart', { targetSectorId: 'sector_pallas_drift', via: 'gate' });
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].text, 'Course set: jump to Pallas Drift', 'the toast names the live press');
  assert.equal(listenerCount(bus, 'jump:chargeStart'), 0);
  assert.equal(listenerCount(bus, 'jump:chargeAbort'), 0);
  dropPendingJumpReply();
});

test('a repeated chargeStart after acceptance never toasts twice', () => {
  const bus = createBus();
  const toasts = collectToasts(bus);

  assert.equal(emitGalaxyMapPrimaryAction(bus, action()), true);
  bus.emit('jump:chargeStart', { targetSectorId: TARGET, via: 'gate' });
  bus.emit('jump:chargeStart', { targetSectorId: TARGET, via: 'gate' });
  bus.emit('jump:chargeStart', { targetSectorId: TARGET, via: 'gate' });

  assert.equal(toasts.length, 1, 'one acceptance is one line');
  assert.equal(toasts[0].text, TOAST_TEXT);
  dropPendingJumpReply();
});
