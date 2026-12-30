import test from 'node:test';
import assert from 'node:assert/strict';
import { createMiningDeparture } from '../src/ui/asteroid/miningDeparture.js';

function mine({ onTop = true } = {}) {
  const log = { ends: 0, closes: 0, reports: [] };
  const due = [];
  const departure = createMiningDeparture({
    close: () => { if (onTop) { log.closes++; departure.stop(() => { log.ends++; }); } return onTop; },
    schedule: (fn) => due.push(fn),
  });
  const leave = (owned = true) => departure.leave({
    owned, endSession: () => { log.ends++; }, report: (receipt) => log.reports.push(receipt),
  });
  return { departure, log, leave, fadeOut: () => due.splice(0).forEach((fn) => fn()) };
}

test('pressing leave twice ends, closes and reports once', () => {
  const { departure, log, leave, fadeOut } = mine();
  departure.begin('a');
  assert.equal(leave(), true);
  assert.equal(departure.leaving, true);
  assert.equal(leave(), false);
  departure.receive({ requestId: 'a', yieldLog: { iron: 2 } });
  assert.deepEqual(log.reports, [], 'the report waits for the screen to close');
  fadeOut();
  assert.deepEqual([log.ends, log.closes, log.reports.length], [1, 1, 1]);
  departure.receive({ requestId: 'a', yieldLog: { iron: 2 } });
  assert.equal(log.reports.length, 1);
});

test('a receipt that lands after the close still reports the final haul', () => {
  const { departure, log, leave, fadeOut } = mine();
  departure.begin('a');
  leave();
  fadeOut();
  assert.deepEqual(log.reports, []);
  departure.receive({ requestId: 'stale', yieldLog: { iron: 99 } });
  departure.receive({ yieldLog: { iron: 98 } });
  assert.deepEqual(log.reports, []);
  departure.receive({ requestId: 'a', yieldLog: { iron: 5 } });
  assert.deepEqual(log.reports, [{ requestId: 'a', yieldLog: { iron: 5 } }]);
});

test('another screen opened over the mine is left alone', () => {
  const { departure, log, leave, fadeOut } = mine({ onTop: false });
  departure.begin('a');
  leave();
  departure.receive({ requestId: 'a', yieldLog: {} });
  fadeOut();
  assert.deepEqual([log.closes, log.reports.length], [0, 0]);
});

test('leaving works with no session, and again on the next visit', () => {
  const { departure, log, leave, fadeOut } = mine();
  leave(false);
  fadeOut();
  assert.deepEqual([log.closes, log.reports], [1, [null]]);
  departure.begin('b');
  assert.equal(departure.leaving, false);
  assert.equal(leave(), true);
  fadeOut();
  departure.receive({ requestId: 'b', yieldLog: { iron: 1 } });
  assert.deepEqual([log.closes, log.reports.length], [2, 2]);
});
