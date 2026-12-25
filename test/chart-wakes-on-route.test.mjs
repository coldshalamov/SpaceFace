// The open chart sleeps between inputs, and route changes land from the simulation after the
// click that asked for them. It must hear the names the route owners really send.
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { chartScreen } from '../src/ui/chart/chartScreen.js';
import { routeFollower } from '../src/systems/routeFollower.js';
import { world } from '../src/systems/world.js';

test('a plotted, engaged, dropped or completed route repaints the open chart', () => {
  const bus = createBus();
  let paints = 0;
  const { refresh, _wake, _ctx } = chartScreen;
  chartScreen.refresh = () => { paints += 1; };
  chartScreen._wake = () => {};
  chartScreen._ctx = { bus };
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    chartScreen._subscribeKills();
    const owner = { bus, state: { nav: { executor: null } }, _emit: routeFollower._emit,
      computeRoute: () => ({ legs: [{}] }) };
    world._onRequestRoute.call(owner, { targetSectorId: 'sector_ceres_belt' });
    assert.equal(paints, 1, 'plotted');
    mock.timers.tick(250);
    assert.equal(paints, 2, 'and once more for a route that mirrors late');
    paints = 1;
    routeFollower._publish.call(owner, 'engaged');
    assert.equal(paints, 2, 'engaged');
    bus.emit('nav:routeInvalidated', {});
    bus.emit('encounter:spawned', {});
    assert.equal(paints, 4);
    chartScreen._unsubscribeKills();
    routeFollower._publish.call(owner, 'arrived');
    mock.timers.tick(250);
    assert.equal(paints, 4, 'a closed chart stays asleep, pending repaint included');
  } finally {
    mock.timers.reset();
    chartScreen._unsubscribeKills();
    Object.assign(chartScreen, { refresh, _wake, _ctx });
  }
});
