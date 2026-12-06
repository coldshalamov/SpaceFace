// LOAD-2 — the title has one admission/compile lane and four warms. The round-1 stock is the
// only one the veil cannot lift without; the hall and arena-rock warms are long GPU-link bursts.
// This pins the hand-off that keeps the stock first: the secondary warms wait for a bounded lead
// (the stock's opening ships, or the stock walk finishing/cancelling) instead of racing it.
//
// The measured failure this guards: with all four warms offered from one screen mount, the stock's
// first body queued 24 s and the 41-body walk took 39 s — longer than the guarantee the title has.
import { getTitleDwellRunner, resetTitleDwellRunnerForTests } from '../src/render/titleDwellRunner.js';
import assert from 'node:assert/strict';
import test from 'node:test';

import { render } from '../src/render/renderer.js';

function ownerWith({ offered = false, warm = null, report = null } = {}) {
  return {
    _titleStockWarmOffered: offered,
    _titleSwarmWarm: warm,
    state: { mode: 'menu', render: report ? { titleFlightReserve: report } : {} },
  };
}

test('no offered stock warm means the secondary warms never wait', () => {
  const owner = ownerWith({ offered: false, warm: null });
  assert.equal(render._stockLeadStaged.call(owner), true);
});

test('the offer flag covers the window before the stock walk mints its report', () => {
  const owner = ownerWith({ offered: true, warm: null });
  assert.equal(render._stockLeadStaged.call(owner), false,
    'the arena warm armed in the same microtask must not race ahead of the stock timer');
});

test('the lead releases once the stock opening ships are staged, or the walk finishes', () => {
  const owner = ownerWith({
    offered: true,
    warm: { pending: true },
    report: { shipTarget: 12, shipStaged: 3, finishedPhase: null },
  });
  assert.equal(render._stockLeadStaged.call(owner), false);
  owner.state.render.titleFlightReserve.shipStaged = 4;
  assert.equal(render._stockLeadStaged.call(owner), true,
    'four opening hulls are the lead: the picture no longer waits behind the hall');
  owner.state.render.titleFlightReserve.shipStaged = 0;
  owner.state.render.titleFlightReserve.finishedPhase = 'active';
  assert.equal(render._stockLeadStaged.call(owner), true,
    'a walk that finished (or ran out of stock) never blocks the hall');
});

test('a shorter ship target releases on that target, and a cancelled walk never holds the hall', () => {
  const owner = ownerWith({
    offered: true,
    warm: { pending: true },
    report: { shipTarget: 2, shipStaged: 2, finishedPhase: null },
  });
  assert.equal(render._stockLeadStaged.call(owner), true);
  const cancelled = ownerWith({ offered: true, warm: { pending: true, cancelled: true }, report: null });
  assert.equal(render._stockLeadStaged.call(cancelled), true,
    'a launch cancels the title walk; waiting warms must stop waiting at once');
});

// New rule (title dwell runner): the offer is still marked synchronously at the title mount, but the
// warms themselves start from runner lanes, one start per tick, ordered by door. There is no 600 ms timer.
test('the stock offer marks itself synchronously at the mount, and the warms are runner lanes', () => {
  resetTitleDwellRunnerForTests();
  const owner = {
    _titleStockWarmOffered: false,
    _titleSwarmWarm: null,
    state: { mode: 'menu' },
  };
  render._offerTitleWarmLanes.call(owner);
  assert.equal(owner._titleStockWarmOffered, true);
  const runner = getTitleDwellRunner();
  const warmIds = runner.laneIds().filter((id) => !id.startsWith('title-yield-')).sort();
  assert.deepEqual(warmIds, ['title-adventure-opening', 'title-roster', 'title-stock-reserve']);
  assert.deepEqual(runner.order().filter((id) => !id.startsWith('title-yield-')), ['title-stock-reserve', 'title-roster', 'title-adventure-opening'],
    'the default door is Swarm: the stock reserve first, then the roster, then the Continue door');
  resetTitleDwellRunnerForTests();
});
