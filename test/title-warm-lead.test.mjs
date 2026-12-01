// LOAD-2 — the title has one admission/compile lane and four warms. The round-1 stock is the
// only one the veil cannot lift without; the hall and arena-rock warms are long GPU-link bursts.
// This pins the hand-off that keeps the stock first: the secondary warms wait for a bounded lead
// (the stock's opening ships, or the stock walk finishing/cancelling) instead of racing it.
//
// The measured failure this guards: with all four warms offered from one screen mount, the stock's
// first body queued 24 s and the 41-body walk took 39 s — longer than the guarantee the title has.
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
  assert.equal(render._titleStockLeadReady.call(owner), true);
});

test('the offer flag covers the window before the stock walk mints its report', () => {
  const owner = ownerWith({ offered: true, warm: null });
  assert.equal(render._titleStockLeadReady.call(owner), false,
    'the arena warm armed in the same microtask must not race ahead of the stock timer');
});

test('the lead releases once the stock opening ships are staged, or the walk finishes', () => {
  const owner = ownerWith({
    offered: true,
    warm: { pending: true },
    report: { shipTarget: 12, shipStaged: 3, finishedPhase: null },
  });
  assert.equal(render._titleStockLeadReady.call(owner), false);
  owner.state.render.titleFlightReserve.shipStaged = 4;
  assert.equal(render._titleStockLeadReady.call(owner), true,
    'four opening hulls are the lead: the picture no longer waits behind the hall');
  owner.state.render.titleFlightReserve.shipStaged = 0;
  owner.state.render.titleFlightReserve.finishedPhase = 'active';
  assert.equal(render._titleStockLeadReady.call(owner), true,
    'a walk that finished (or ran out of stock) never blocks the hall');
});

test('a shorter ship target releases on that target, and a cancelled walk never holds the hall', () => {
  const owner = ownerWith({
    offered: true,
    warm: { pending: true },
    report: { shipTarget: 2, shipStaged: 2, finishedPhase: null },
  });
  assert.equal(render._titleStockLeadReady.call(owner), true);
  const cancelled = ownerWith({ offered: true, warm: { pending: true, cancelled: true }, report: null });
  assert.equal(render._titleStockLeadReady.call(cancelled), true,
    'a launch cancels the title walk; waiting warms must stop waiting at once');
});

test('the stock offer marks itself synchronously so same-microtask warms see it', () => {
  const owner = {
    _titleStockWarmOffered: false,
    _titleSwarmWarm: null,
    _titleSwarmWarmTimer: null,
    state: { mode: 'menu' },
  };
  render._scheduleTitleSwarmWarm.call(owner);
  assert.equal(owner._titleStockWarmOffered, true);
  if (owner._titleSwarmWarmTimer) clearTimeout(owner._titleSwarmWarmTimer);
});
