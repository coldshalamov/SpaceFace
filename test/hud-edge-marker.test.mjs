import test from 'node:test';
import assert from 'node:assert/strict';

import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';
import { resolveFlightEdgePlacement } from '../src/ui/flightViewProjection.js';

// Real HUD layout (Chromium lays out the actual HUD DOM and CSS; no rects are hand-set).
// The flight fixture's Helios Relay waypoint is 4.6 km north-east, so its off-screen goal marker
// reaches the top edge beside the top-right utility row.
const FLIGHT_OBJECTIVE_URL = 'tools/ui-bench.html?screen=flight&hudState=fight&minimap=objective&chrome=0';
const LARGE_TEXT_FLIGHT_OBJECTIVE_URL = 'tools/ui-bench.html?screen=flight-large-text&hudState=fight&minimap=objective&chrome=0';
const PLAYER_AT_ORIGIN = { pos: { x: 0, z: 0 } };
// Since 5fb64eb12f the goal marker seats from the live camera projection
// (resolveFlightEdgePlacement), not the fixed-axes pure placement. The bench's top-down
// stand-in projects world +X to screen right and +Z to screen down (tools/ui-bench.js
// mountFlightHud), so the goals below sit in the world hemisphere that lands on the
// intended screen edge through that projection; distances are unchanged by the flips.
const HELIOS_RELAY = { pos: { x: 3400, z: -3100 } };
const EAST_LOW = { pos: { x: 4000, z: 1300 } };
const SOUTH_WEST = { pos: { x: -1600, z: 4000 } };
const NORTH_BESIDE_UTILITY = { pos: { x: 2208, z: -4000 } };

// The bench stand-in's worldToScreen (tools/ui-bench.js:2229), replicated for expectations.
function benchProj(width, height, target) {
  return { x: width / 2 + target.pos.x * 0.4, y: height * 0.62 + target.pos.z * 0.4 };
}
function expectedPlacement(width, height, target) {
  return resolveFlightEdgePlacement(width, height, benchProj(width, height, target), 34);
}

async function openFlight(page, baseUrl, viewport, { waypoint = null, largeText = false } = {}) {
  await page.setViewportSize(viewport);
  await page.goto(`${baseUrl}${largeText ? LARGE_TEXT_FLIGHT_OBJECTIVE_URL : FLIGHT_OBJECTIVE_URL}`);
  await page.waitForFunction(() => window.__BENCH_READY === true && window.__benchHud && window.__BENCH_STATE);
  // The bench mounts the HUD then stops ticking; drive a few presented frames so the settled
  // layout reaches the marker through the live HUD frame path. A requested goal is written to the
  // bench's live nav state, the same field the game's own navigation owner feeds.
  await page.evaluate(async (target) => {
    if (target) {
      window.__BENCH_STATE.nav.waypoint = {
        label: 'Helios Relay', pos: target.pos, sectorId: 'sector_helios_prime',
      };
    }
    for (let i = 0; i < 12; i += 1) {
      window.__benchHud?.frame?.(1 / 60);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    // The label's laid-out box is read once after paint through the HUD geometry cache; give that
    // post-paint callback and the re-seat it triggers a beat before judging the settled frame.
    await new Promise((resolve) => setTimeout(resolve, 50));
    for (let i = 0; i < 4; i += 1) {
      window.__benchHud?.frame?.(1 / 60);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  }, waypoint);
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
    const panelSelectors = [
      ['left context', '#hud .sf-leftcontext'],
      ['utility row', '#sf-visor-utility-row'],
      ['overview', '.sf-overview'],
      ['right dock', '.sf-rightdock'],
      ['bottom-left cluster', '.orr-cluster'],
      ['helm', '.sf-helm-mode:not([hidden])'],
      ['warning', '.sf-tell.is-on'],
    ];
    const panels = panelSelectors.flatMap(([name, selector]) => {
      const el = document.querySelector(selector);
      if (!el) return [];
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (!(r.width > 0 && r.height > 0) || style.display === 'none'
        || style.visibility === 'hidden' || Number(style.opacity) === 0) return [];
      return [{ name, rect: box(el) }];
    });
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
      nameFits: label.firstElementChild.scrollWidth <= label.firstElementChild.clientWidth + 1
        && label.firstElementChild.scrollHeight <= label.firstElementChild.clientHeight + 1,
      fontSize: parseFloat(getComputedStyle(label.firstElementChild).fontSize),
      aria: arrow.getAttribute('aria-label'),
      fight: document.getElementById('hud').dataset.hudAttention === 'fight',
      labelRect: box(label),
      labelDisplay: getComputedStyle(label).display,
      labelVisibility: getComputedStyle(label).visibility,
      labelClientWidth: label.clientWidth,
      labelScrollWidth: label.scrollWidth,
      buttons,
      panels,
      textScale: getComputedStyle(document.documentElement).getPropertyValue('--sf-text-scale').trim(),
    };
  });
}

function rectsIntersect(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function assertGoalReadable(present, distance, tag) {
  const [width, height] = present.viewport;
  assert.equal(present.labelText, 'GOAL · HELIOS RELAY', `${tag}: the bearing leaves duplicate readings off the glass`);
  const spoken = 'Current objective: HELIOS RELAY' + (present.fight ? '' : `, ${distance}`);
  assert.ok(present.aria === spoken || (!present.fight && present.aria.startsWith(spoken + ', ETA ')),
    `${tag}: the spoken bearing follows the active HUD mode (${present.aria})`);
  assert.ok(present.fontSize >= 12 && present.labelRect.height > 10 && present.labelRect.width > 0,
    `${tag}: the goal keeps the flight text floor`);
  assert.ok(present.nameFits && present.labelScrollWidth <= present.labelClientWidth + 1,
    `${tag}: both the name and the complete strip fit without clipping`);
  for (const rect of [present.labelRect, present.arrowRect]) {
    assert.ok(rect.left >= 0 && rect.right <= width && rect.top >= 0 && rect.bottom <= height,
      `${tag}: the whole goal stays on the glass`);
  }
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
    await openFlight(page, server.baseUrl, { width: 1280, height: 720 }, { waypoint: HELIOS_RELAY });
    const present = await readMarker(page);
    assert.ok(present, 'the flight HUD paints the goal marker');
    assert.match(present.className, /sf-objarrow--edge/, 'the north-east goal is an edge marker');
    assert.ok(present.buttons.length >= 3, 'the live utility row paints its buttons');
    assert.equal(present.labelVisibility, 'visible');
    assert.notEqual(present.labelDisplay, 'none');
    assertGoalReadable(present, '4.6 km', '1280x720');
    for (const button of present.buttons) {
      assert.equal(rectsIntersect(present.labelRect, button.rect), false,
        `the goal strip must not sit under or touch the ${button.text} button`);
      assert.equal(rectsIntersect(present.arrowRect, button.rect), false,
        `the goal chevron must not sit under the ${button.text} button`);
    }
    const presentedBearing = expectedPlacement(1280, 720, HELIOS_RELAY);
    assert.ok(present.angleRad != null && Math.abs(present.angleRad - presentedBearing.angleRad) < 1e-6,
      'the chevron still points along the true bearing');

    // Below 1100px wide the utility row is absent (its chips live on the comms tape). The goal
    // marker sits at the plain edge clamp with its whole bearing angle, as before the layout pass.
    await openFlight(page, server.baseUrl, { width: 1000, height: 576 }, { waypoint: HELIOS_RELAY });
    const absent = await readMarker(page);
    assert.ok(absent, 'the flight HUD paints the goal marker on the small window');
    assertGoalReadable(absent, '4.6 km', '1000x576');
    assert.equal(absent.buttons.length, 0, 'the utility row is absent at 1000×576');
    const plain = expectedPlacement(1000, 576, HELIOS_RELAY);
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

function assertStripClearsPanels(present, label) {
  for (const panel of present.panels) {
    assert.equal(rectsIntersect(present.labelRect, panel.rect), false,
      `${label}: the goal caption must clear the ${panel.name}`);
    assert.equal(rectsIntersect(present.arrowRect, panel.rect), false,
      `${label}: the goal chevron must clear the ${panel.name}`);
  }
  for (const button of present.buttons) {
    assert.equal(rectsIntersect(present.labelRect, button.rect), false,
      `${label}: the goal caption must clear the ${button.text} button`);
    assert.equal(rectsIntersect(present.arrowRect, button.rect), false,
      `${label}: the goal chevron must clear the ${button.text} button`);
  }
}

test('an off-screen goal strip steps above the bottom-right dock on the right edge at 1920x1080 and 1280x720', async () => {
  const { chromium } = await loadPlaywright();
  const server = await startBenchServer();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(90_000);
    for (const viewport of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }]) {
      const tag = `${viewport.width}x${viewport.height}`;
      await openFlight(page, server.baseUrl, viewport, { waypoint: EAST_LOW });
      const present = await readMarker(page);
      assert.ok(present, `${tag}: the flight HUD paints the goal marker`);
      assert.match(present.className, /sf-objarrow--edge/, `${tag}: the east-low goal is an edge marker`);
      assert.equal(present.edge, 'right', `${tag}: the east-low goal sits on the right edge`);
      assert.equal(present.labelVisibility, 'visible');
      assertGoalReadable(present, '4.2 km', tag);
      const dock = present.panels.find((panel) => panel.name === 'right dock');
      assert.ok(dock && dock.rect.height > 100, `${tag}: the bottom-right contacts/controls dock is painted`);
      assert.equal(rectsIntersect(present.labelRect, dock.rect), false,
        `${tag}: the goal caption must not sit on the bottom-right dock`);
      assert.equal(rectsIntersect(present.arrowRect, dock.rect), false,
        `${tag}: the goal chevron must not sit on the bottom-right dock`);
      assert.ok(present.labelRect.bottom <= dock.rect.top - 11,
        `${tag}: the caption steps above the dock with the 12px panel gap (bottom ${present.labelRect.bottom}, dock top ${dock.rect.top})`);
      assertStripClearsPanels(present, tag);
      const bearing = expectedPlacement(viewport.width, viewport.height, EAST_LOW);
      assert.ok(present.angleRad != null && Math.abs(present.angleRad - bearing.angleRad) < 1e-4,
        `${tag}: the chevron still points along the true bearing`);
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('an off-screen goal strip steps right of the bottom-left cluster on the bottom edge at 1920x1080 and 1280x720', async () => {
  const { chromium } = await loadPlaywright();
  const server = await startBenchServer();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(90_000);
    for (const viewport of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }]) {
      const tag = `${viewport.width}x${viewport.height}`;
      await openFlight(page, server.baseUrl, viewport, { waypoint: SOUTH_WEST });
      const present = await readMarker(page);
      assert.ok(present, `${tag}: the flight HUD paints the goal marker`);
      assert.match(present.className, /sf-objarrow--edge/, `${tag}: the south-west goal is an edge marker`);
      assert.equal(present.edge, 'bottom', `${tag}: the south-west goal sits on the bottom edge`);
      assert.equal(present.labelVisibility, 'visible');
      assertGoalReadable(present, '4.3 km', tag);
      const cluster = present.panels.find((panel) => panel.name === 'bottom-left cluster');
      assert.ok(cluster && cluster.rect.height > 100, `${tag}: the bottom-left instrument cluster is painted`);
      assert.equal(rectsIntersect(present.labelRect, cluster.rect), false,
        `${tag}: the goal caption must not sit on the bottom-left cluster`);
      assert.equal(rectsIntersect(present.arrowRect, cluster.rect), false,
        `${tag}: the goal chevron must not sit on the bottom-left cluster`);
      assert.ok(present.labelRect.left >= cluster.rect.right + 11,
        `${tag}: the caption steps right of the cluster with the 12px panel gap (left ${present.labelRect.left}, cluster right ${cluster.rect.right})`);
      assertStripClearsPanels(present, tag);
      const bearing = expectedPlacement(viewport.width, viewport.height, SOUTH_WEST);
      assert.ok(present.angleRad != null && Math.abs(present.angleRad - bearing.angleRad) < 1e-4,
        `${tag}: the chevron still points along the true bearing`);
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('at Large text the goal reserves its measured caption across compact and wide flight windows', async () => {
  const { chromium } = await loadPlaywright();
  const server = await startBenchServer();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(90_000);
    for (const viewport of [{ width: 1920, height: 1080 }, { width: 1366, height: 768 },
      { width: 1280, height: 720 }, { width: 960, height: 540 }]) {
      const tag = `${viewport.width}x${viewport.height}`;
      await openFlight(page, server.baseUrl, viewport, { waypoint: NORTH_BESIDE_UTILITY, largeText: true });
      const present = await readMarker(page);
      assert.ok(present, `${tag}: the flight HUD paints the goal marker`);
      assert.equal(present.textScale, '1.3', `${tag}: Large text is applied`);
      assert.match(present.className, /sf-objarrow--edge/, `${tag}: the north goal is an edge marker`);
      assert.equal(present.edge, 'top', `${tag}: the north goal sits on the top edge`);
      assert.equal(present.labelVisibility, 'visible');
      assertGoalReadable(present, '4.6 km', tag);
      assertStripClearsPanels(present, tag);
      const bearing = expectedPlacement(viewport.width, viewport.height, NORTH_BESIDE_UTILITY);
      assert.ok(present.angleRad != null && Math.abs(present.angleRad - bearing.angleRad) < 1e-4,
        `${tag}: the chevron still points along the true bearing`);
      if (viewport.width < 1100) {
        assert.equal(present.buttons.length, 0, 'the compact layout moves utilities off the flight row');
        continue;
      }
      assert.ok(present.buttons.length >= 3, `${tag}: the live utility row paints its buttons`);
      if (viewport.width >= 1920) {
        assert.ok(present.labelRect.width > present.labelText.length * 8,
          `${tag}: Large text widens the laid-out caption past the old 8px-per-character guess (${present.labelRect.width}px)`);
        assert.ok(present.labelRect.height > 30,
          `${tag}: Large text grows the caption height past the old 26px constant (${present.labelRect.height}px)`);
      }
      const utility = present.panels.find((panel) => panel.name === 'utility row');
      assert.ok(utility && utility.rect.width > 300, `${tag}: the utility row is painted`);
      assert.equal(rectsIntersect(present.labelRect, utility.rect), false,
        `${tag}: the goal caption must not sit on the utility row`);
      assert.equal(rectsIntersect(present.arrowRect, utility.rect), false,
        `${tag}: the goal chevron must not sit on the utility row`);
      assert.ok(present.labelRect.right <= utility.rect.left - 11,
        `${tag}: the caption reserves its measured width beside the utility row (caption right ${present.labelRect.right}, row left ${utility.rect.left})`);
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});
