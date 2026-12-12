// SHIFT-63 — the Map key tells a known lane (solid) from the dashed course to an objective.
//
// The key printed "Lane" and nothing for the dashed amber line the Map draws to a tracked
// objective, so a player could not tell a travelled lane from the way the autopilot would fly.
// The rows come from the one layer table (`buildChartLegend`) and render through the same
// `chartLegendHtml` the Map screen uses.
import assert from 'node:assert/strict';
import test from 'node:test';

import { assertChartLegendComplete, buildChartLegend, chartLegendHtml, chartLegendRowsForBand } from '../src/ui/chart/chartLegend.js';

const row = (kind) => buildChartLegend().find((r) => r.markKind === kind);

test('lane is the solid key and course is the dashed key, the same line otherwise', () => {
  const lane = row('lane');
  const course = row('course');
  assert.ok(lane && course, 'both route keys are in the Map key');
  assert.doesNotMatch(lane.svg, /stroke-dasharray/, 'a known lane is solid');
  assert.match(course.svg, /stroke-dasharray="[\d. ]+"/, 'the course to an objective is dashed');
  const path = (svg) => svg.match(/<path d="([^"]+)"/)[1];
  assert.equal(path(course.svg), path(lane.svg), 'only the dash tells them apart');
  assert.equal(course.layerId, 'terrain', 'no new layer: the key sits with the lanes');
  assert.match(lane.meaning, /solid/i);
  assert.match(course.meaning, /dashed/i);
});

test('the table is still consistent and the Map screen renders both keys', () => {
  assert.equal(assertChartLegendComplete(), true);
  const html = chartLegendHtml(buildChartLegend());
  assert.ok(html.includes('data-chart-mark="lane"') && html.includes('>Lane<'));
  assert.ok(html.includes('data-chart-mark="course"') && html.includes('>Course to objective<'));
  // Both keys are visible from the widest zoom, where the lanes themselves are.
  const system = chartLegendRowsForBand('system').map((r) => r.markKind);
  assert.ok(system.includes('lane') && system.includes('course'));
});
