// SHIFT-63 — the Map key tells a known lane (solid) from the dashed course to an objective.
//
// The key printed "Lane" and nothing for the dashed amber line the Map draws to a tracked
// objective, so a player could not tell a travelled lane from the way the autopilot would fly.
// The rows come from the one layer table (`buildChartLegend`) and render through the same
// `chartLegendHtml` the Map screen uses.
import assert from 'node:assert/strict';
import test from 'node:test';

import { assertChartLegendComplete, buildChartLegend, chartLegendHtml, chartLegendRowsForBand } from '../src/ui/chart/chartLegend.js';

// The Map key paints these at 16 px (navigationStyles.js .gm-legend-ico svg); deckplate paints 18 px.
const KEY_ICON_PX = 16;
const row = (kind) => buildChartLegend().find((r) => r.markKind === kind);

test('lane is the solid key and course is the dashed key, the same line otherwise', () => {
  const lane = row('lane');
  const course = row('course');
  assert.ok(lane && course, 'both route keys are in the Map key');
  assert.doesNotMatch(lane.svg, /stroke-dasharray/, 'a known lane is solid');
  assert.match(course.svg, /stroke-dasharray="[\d. ]+"/, 'the course to an objective is dashed');
  // Round caps and a 1.8 stroke fill a gap narrower than the stroke: the first cut (dash 3.4, gap 2.6)
  // shipped with a 0.8-unit visible gap, about half a pixel at the key's size, and read as a solid
  // lane. Measure the gap the player sees at the real icon size (.gm-legend-ico svg is 16 px).
  const [dash, gap] = course.svg.match(/stroke-dasharray="([\d. ]+)"/)[1].trim().split(/\s+/).map(Number);
  const stroke = Number(course.svg.match(/stroke-width="([\d.]+)"/)[1]);
  const round = /stroke-linecap="round"/.test(course.svg);
  const unitsToPx = KEY_ICON_PX / Number(course.svg.match(/viewBox="0 0 (\d+) /)[1]);
  const gapPx = (gap - (round ? stroke : 0)) * unitsToPx;
  const dashPx = (dash + (round ? stroke : 0)) * unitsToPx;
  assert.ok(gapPx >= 1.3 && gapPx <= 2.5, `the visible gap between dashes is ${gapPx.toFixed(2)} px at ${KEY_ICON_PX} px; it must read as a gap (1.3 to 2.5 px)`);
  assert.ok(dashPx >= 2 && dashPx <= 4.5, `the visible dash is ${dashPx.toFixed(2)} px; it must read as a dash, not a dot or a line`);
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
