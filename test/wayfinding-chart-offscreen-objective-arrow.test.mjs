import assert from 'node:assert/strict';
import test from 'node:test';
import { drawObjectiveEdge } from '../src/ui/chart/chartScreen.js';
import { chartObjectiveRoute } from '../src/ui/chart/chartObjective.js';
import { buildChartLegend, chartLegendHtml, syncChartLegend } from '../src/ui/chart/chartLegend.js';

test('one goal at a diagonal keeps its true bearing and changes cost basis when the route becomes known', () => {
  const words = [];
  const g = new Proxy({ fillText: text => words.push(text) }, {
    get: (o, k) => o[k] ?? (() => {}),
  });
  const field = { x: 10, y: 20, width: 500, height: 300 };
  const ship = { x: 110, y: 100 }, goal = { x: 710, y: 310 };
  const route = { legs: [{ from: 'home', to: 'goal', fuel: 4 }] };
  const draw = (plan, plotted) => {
    const preview = chartObjectiveRoute({ currentSectorId: 'home', goal: { sectorId: 'goal' },
      shipPoint: ship, pointForSector: new Map([['goal', goal]]), missionLayer: true, routeLayer: true,
      routeSectorIds: plan && ['home', 'goal'], routePlan: plan, route: plotted });
    return drawObjectiveEdge(g, field, goal.x, goal.y, ship, 0.5, plotted, preview);
  };
  const pin = draw();
  assert.equal(pin.x, 494);
  assert.ok(Math.abs(pin.y - (100 + 384 * 210 / 600)) < 1e-6);
  assert.match(words[0], /[0-9].*Straight line · uncharted/);
  assert.doesNotMatch(words[0], /Jump|Fuel/);
  draw(route);
  assert.match(words[1], /Preview · 1 Jump .*4 Units/);
  draw(null, route);
  assert.match(words[2], /Plotted · 1 Jump .*4 Units/);
});

test('a hidden layer is different from one outside this zoom band', () => {
  const rows = [...chartLegendHtml(buildChartLegend()).matchAll(/data-chart-state="([^"]+)"/g)]
    .map(([, id]) => ({ id, getAttribute: () => id }));
  const word = id => rows.find(row => row.id === id).textContent;
  syncChartLegend(rows, { traffic: false, mission: true }, 'system');
  assert.equal(word('traffic'), 'Hidden');
  assert.equal(word('course'), 'On');
  syncChartLegend(rows, { traffic: true, mission: false, route: false }, 'system');
  assert.equal(word('traffic'), 'None visible here');
  assert.equal(word('course'), 'Hidden');
  syncChartLegend(rows, { traffic: true }, 'local');
  assert.equal(word('traffic'), 'On');
});
