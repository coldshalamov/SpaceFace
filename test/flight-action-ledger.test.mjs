import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFlightActionLedger } from '../src/runtime/flightActionLedger.js';
import { createLiveFlightStep } from '../src/runtime/liveFlightStep.js';

const sample = (pressed) => ({ action: 'tether', pressed, source: 'keyboard' });

test('accepted press and release resolve at their distinct committed ticks', () => {
  const ledger = createFlightActionLedger();
  const press = ledger.issue(sample(true));
  const release = ledger.issue(sample(false));
  let tick = 7;
  let published;
  const flight = createLiveFlightStep({
    step() { ledger.take(tick === 7 ? press : release, tick); return 'gameplay'; },
    currentTick: () => tick,
    nativeCompleted: () => true,
    onCommit: ledger.commit,
    publish(watermarks) { published = watermarks.resolvedInputSequence; return true; },
  });
  flight.advance(1 / 60);
  assert.equal(published, 1);
  assert.deepEqual(ledger.pull().map(r => [r.sequence, r.pressed, r.tick, r.status]), [[press, true, 7, 'applied']]);
  tick++;
  flight.advance(1 / 60);
  assert.equal(published, 2);
  assert.deepEqual(ledger.pull().map(r => [r.sequence, r.pressed, r.tick, r.status]), [[release, false, 8, 'applied']]);
});

test('an early rejection waits behind unfinished physics and a context reset resolves both', () => {
  const ledger = createFlightActionLedger(2);
  const press = ledger.issue(sample(true));
  const release = ledger.issue(sample(false));
  const flight = createLiveFlightStep({
    step() { ledger.take(press, 10); return 'gameplay'; },
    currentTick: () => 10,
    nativeCompleted: () => false,
    onCommit: ledger.commit,
    publish() { assert.fail('faulted physics cannot publish'); },
  });
  ledger.reject(release, 10, 'paused');
  assert.throws(() => flight.advance(1 / 60), /Native physics did not complete/);
  assert.equal(ledger.resolved, 0);
  assert.equal(ledger.peek(), null);
  ledger.reset(1, 10, 'input-context-changed');
  assert.equal(ledger.resolved, 2);
  assert.equal(ledger.issue(sample(true)), 0, 'delivery capacity remains bounded');
  assert.deepEqual(ledger.peek().map(r => [r.context, r.status, r.reason]), [
    [0, 'rejected', 'input-context-changed'], [0, 'rejected', 'paused'],
  ]);
  ledger.acknowledge(release);
  assert.equal(ledger.issue(sample(true)), 3);
});
