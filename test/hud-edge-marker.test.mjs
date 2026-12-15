import test from 'node:test';
import assert from 'node:assert/strict';

import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';
import { resolveObjectiveEdgePlacement } from '../src/ui/hud.js';

// Real HUD layout (Chromium lays out the actual HUD DOM and CSS; no rects are hand-set).
// The flight fixture's Helios Relay waypoint is 4.6 km north-east, so its off-screen goal marker
// reaches the top edge beside the top-right utility row.
const FLIGHT_OBJECTIVE_URL = 'tools/ui-bench.html?screen=flight&hudState=fight&minimap=objective&chrome=0';
const PLAYER_AT_ORIGIN = { pos: { x: 0, z: 0 } };
const HELIOS_RELAY = { pos: { x: -3400, z: 3100 } };

async function openFlight(page, baseUrl, viewport) {
  await page.setViewportSize(viewport);
  await page.goto(`${baseUrl}${FLIGHT_OBJECTIVE_URL}`);
  await page.waitForFunction(() => window.__BENCH_READY === true && window.__benchHud);
  // The bench mounts the HUD then stops ticking; drive a few presented frames so the settled
  // layout reaches the marker through the live HUD frame path.
  await page.evaluate(async () => {
    for (let i = 0; i < 12; i += 1) {
      window.__benchHud?.frame?.(1 / 60);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
}

async function readMarker(page) {
  return page.evaluate(() => {
    const arrow = document.querySelector('.sf-objarrow');
    const label = arrow?.querySelector('.sf-objarrow__label');
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    if (!arrow || !label) return null;
    const buttons = [...document.querySelectorAll('#sf-visor-utility-row button, #sf-visor-utility-row .fb-pill-btn')]
      .filter((button) => {
        const r = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        return r.width > 0 && r.height > 0 && style.display !== 'none'
          && style.visibility !== 'hidden' && style.opacity !== '0';
      })
      .map((button) => ({ text: button.textContent.trim(), rect: box(button) }));
    const transform = arrow.style.transform || '';
    const match = /translate3d\(([-\d.]+)px,\s*([-\d.]+)px/.exec(transform);
    const glyph = arrow.querySelector('.sf-objarrow__glyph')?.style.transform || '';
    const rotate = /rotate\(([^)]+)rad\)/.exec(glyph);
    return {
      viewport: [innerWidth, innerHeight],
      className: arrow.className,
      display: getComputedStyle(arrow).display,
      edge: arrow.dataset.edge || null,
      x: match ? Number(match[1]) : null,
      y: match ? Number(match[2]) : null,
      angleRad: rotate ? Number(rotate[1]) : null,
      arrowRect: box(arrow),
      labelText: label.textContent,
      labelRect: box(label),
      labelDisplay: getComputedStyle(label).display,
      labelVisibility: getComputedStyle(label).visibility,
      labelClientWidth: label.clientWidth,
      labelScrollWidth: label.scrollWidth,
      buttons,
    };
  });
}

function rectsIntersect(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

test('an off-screen goal strip clears the top-right utility row and returns to the plain edge clamp without it', async (t) => {
  const { chromium } = await loadPlaywright();
  const server = await startBenchServer();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(90_000);

    // With the desktop utility row painted, the north-east goal marker is on the glass edge and
    // its whole strip sits in the free span left of the buttons.
    await openFlight(page, server.baseUrl, { width: 1280, height: 720 });
    const present = await readMarker(page);
    assert.ok(present, 'the flight HUD paints the goal marker');
    assert.match(present.className, /sf-objarrow--edge/, 'the north-east goal is an edge marker');
    assert.ok(present.buttons.length >= 3, 'the live utility row paints its buttons');
    assert.equal(present.labelVisibility, 'visible');
    assert.notEqual(present.labelDisplay, 'none');
    assert.ok(present.labelRect.width > 150 && present.labelRect.height > 10,
      'the goal strip is painted at readable size (never shrunk or hidden to fit)');
    assert.match(present.labelText, /GOAL · HELIOS RELAY · 4\.6 km/, 'the full goal strip remains readable');
    assert.ok(!present.labelText.includes('…'), 'the label is not truncated to fit');
    assert.ok(present.labelScrollWidth <= present.labelClientWidth + 1,
      'the rendered strip does not clip its text');
    for (const button of present.buttons) {
      assert.equal(rectsIntersect(present.labelRect, button.rect), false,
        `the goal strip must not sit under or touch the ${button.text} button`);
      assert.equal(rectsIntersect(present.arrowRect, button.rect), false,
        `the goal chevron must not sit under the ${button.text} button`);
    }
    const presentedBearing = resolveObjectiveEdgePlacement(1280, 720, PLAYER_AT_ORIGIN, HELIOS_RELAY, 34);
    assert.ok(present.angleRad != null && Math.abs(present.angleRad - presentedBearing.angleRad) < 1e-6,
      'the chevron still points along the true bearing');

    // Below 1100px wide the utility row is absent (its chips live on the comms tape). The goal
    // marker sits at the plain edge clamp with its whole bearing angle, as before the layout pass.
    await openFlight(page, server.baseUrl, { width: 1000, height: 576 });
    const absent = await readMarker(page);
    assert.ok(absent, 'the flight HUD paints the goal marker on the small window');
    assert.equal(absent.buttons.length, 0, 'the utility row is absent at 1000×576');
    const plain = resolveObjectiveEdgePlacement(1000, 576, PLAYER_AT_ORIGIN, HELIOS_RELAY, 34);
    assert.ok(Math.abs(absent.x - plain.x) < 0.01,
      `without the utility row the marker keeps the plain edge x clamp (got ${absent.x}, expected ${plain.x})`);
    assert.ok(Math.abs(absent.y - plain.y) < 0.01,
      `without the utility row the marker keeps the plain edge y clamp (got ${absent.y}, expected ${plain.y})`);
    assert.equal(absent.edge, plain.edge, 'the plain edge band is unchanged');
    assert.ok(absent.angleRad != null && Math.abs(absent.angleRad - plain.angleRad) < 1e-6,
      'the plain edge marker keeps the true bearing');
  } finally {
    await browser?.close();
    await server.close();
  }
});
