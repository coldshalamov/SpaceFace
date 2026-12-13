import test from 'node:test';
import assert from 'node:assert/strict';
import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';

test('the minimap objective key retains its text node when the reading changes', async () => {
  const server = await startBenchServer();
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${server.baseUrl}tools/ui-bench.html?screen=flight&chrome=0`);
    await page.waitForFunction(() => window.__BENCH_READY === true);
    const result = await page.evaluate(async () => {
      const { createFlightMinimap } = await import('/src/ui/chart/chartMinimap.js');
      const state = window.__BENCH_STATE;
      state.nav.waypoint.sectorId = state.world.currentSectorId;
      state.nav.waypoint.sectorName = 'Host Sector';
      const radar = createFlightMinimap({ state, bus: window.__BENCH_BUS });
      document.body.appendChild(radar.el);
      radar.draw(true);
      const readout = radar.el.querySelector('.sf-radar-objective-key');
      const firstRadarNode = readout.firstChild;
      const firstText = readout.textContent;
      state.nav.waypoint.label = 'Second beacon';
      radar.draw(true);
      const objective = { retained: !!firstRadarNode && readout.firstChild === firstRadarNode,
        changed: firstText !== readout.textContent, text: readout.textContent };
      radar.destroy();
      return { objective };
    });
    assert.equal(result.objective.changed, true, 'the real minimap follows the changed waypoint');
    assert.match(result.objective.text, /SECOND BEACON/, 'a named local fix wins on the minimap objective key');
    assert.equal(result.objective.retained, true);
  } finally {
    await browser.close();
    await server.close();
  }
});
