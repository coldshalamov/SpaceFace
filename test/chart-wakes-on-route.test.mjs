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

// A course set from the open chart drops the plotted route and arms a fix; the sector owner says so
// only on nav:waypoint, and that answer lands after the click too.
test('a course set on the open chart, which drops the route, repaints it', () => {
  const bus = createBus();
  let paints = 0;
  const { refresh, _wake, _ctx } = chartScreen;
  chartScreen.refresh = () => { paints += 1; };
  chartScreen._wake = () => {};
  chartScreen._ctx = { bus };
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    chartScreen._subscribeKills();
    const state = { nav: { waypoint: null, route: { legs: [{}] }, autoTravel: true },
      world: { currentSectorId: 'sector_helios_span' }, entities: new Map() };
    world._onSetCourse.call({ bus, state }, { pos: { x: 40, z: 60 }, label: 'Fix' });
    assert.equal(state.nav.route, null);
    mock.timers.tick(250);
    assert.equal(paints, 1);
    // A mark that follows a drifting hull speaks every tick; the chart must not paint per message.
    for (let i = 0; i < 30; i++) bus.emit('nav:waypoint', state.nav.waypoint);
    mock.timers.tick(250);
    assert.equal(paints, 2);
    bus.emit('nav:waypoint', null);
    chartScreen._unsubscribeKills();
    mock.timers.tick(250);
    assert.equal(paints, 2, 'a closed chart drops its pending paint');
  } finally {
    mock.timers.reset();
    chartScreen._unsubscribeKills();
    Object.assign(chartScreen, { refresh, _wake, _ctx });
  }
});
