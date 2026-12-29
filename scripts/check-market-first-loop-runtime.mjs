#!/usr/bin/env node
// check-market-first-loop-runtime.mjs — browser smoke for first-session economy readability.
//
// DESIGN TRUTH (src/ui/station/screens/market.js): the Market is an instrument, not a table — a
// commodity list with live buy and sell prices, a central price chart, a BUY/SELL console, and a Trade
// Routes panel that shows the best known runs (profit) with one-click "Set Course". First-loop bar:
// a new player can read prices, actually trade (credits move), and plot a profitable route.
import { pressNewGame } from './lib/titleRoute.mjs';
import { openStationDestination } from './lib/stationProbe.mjs';
import { inShipStores } from '../src/systems/shipStores.js';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createServer as createNetServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { collectPageIssues } from './lib/browser-issues.mjs';
import { installMarketBuyObservation } from './lib/marketBuyDiagnostics.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { installFrameKeepalive } from './lib/playwrightCspPolling.mjs';
import { reportStationHandoffFailure, installStationHandoffTimingObserver, startStationHandoffTrace, startMarketBuyCpuProfile } from './lib/stationHandoffDiagnostics.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const MARKET_CAPTURE = process.env.SF_MARKET_CAPTURE || '';
const START_TIMEOUT_MS = 90000;
const DOCK_TIMEOUT_MS = 15000;
// D224 serial-route allowance: on the software-GL CI runner (SwiftShader — no
// KHR_parallel_shader_compile) the page's main thread sits inside multi-second synchronous
// shader compiles, so a station screen mount that is instant on a real GPU can outlast an 8 s
// poll budget. Same environment-allowance class as the mission-handoff boot allowance — this
// budgets liveness only; every assertion after the wait is unchanged.
const MARKET_TIMEOUT_MS = 45000;
const { chromium } = await loadPlaywright();

let server = null;
let browser = null;
let issues = null;
let dockTrace = null;
let buyTrace = null;
let buyCpuProfile = null;

try {
  server = await startFreshServer();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1460, height: 900 }, deviceScaleFactor: 1 });
  await page.addInitScript(installStationHandoffTimingObserver);
  issues = collectPageIssues(page, { includeWarnings: true, playerStoreMounted: false });
  await page.addInitScript(() => { try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {} });

  // Boots the worker lane — the only simulation that ships.
  await installFrameKeepalive(page);
  await page.goto(server.baseUrl + '?simLane=worker', { waitUntil: 'domcontentloaded' });
  assert.equal(new URL(page.url()).search, '?simLane=worker', 'market first-loop probe must use the canonical root URL with only the lane pin');
  // Headless boot is roughly TWICE as slow as a real GPU here, and not because the game is slow:
  // SwiftShader does not expose KHR_parallel_shader_compile, so THREE compiles every program
  // serially on the main thread. Measured on this machine: window.SF.ctx ready at 11,977 ms
  // headless against this 15,000 ms budget — an 80% margin that any load at all tips over, and
  // it did, intermittently, across five checks. A real GPU HAS the extension (verified), so
  // this is an environment allowance, not a behavioural assertion being loosened. Everything
  // these checks actually assert happens after boot and is untouched.
  await page.waitForFunction(() => window.SF && window.SF.state && window.SF.bus && window.SF.ctx, null, { timeout: START_TIMEOUT_MS });
  await waitForVisible(page, '[data-screen="mainMenu"]', 15000, 'main menu');
  await pressNewGame(page);
  await page.locator('.sf-ng-launch').click({ timeout: 60000 });
  await page.waitForFunction(() => {
    const state = window.SF && window.SF.state;
    const player = state && state.entities && state.entities.get(state.playerId);
    const session = state?.render?.loadSession;
    return !!(state && state.mode === 'flight' && player && player.alive && player.hull > 0
      && session?.veil?.holdsSim !== true && Number.isFinite(session?.paint?.firstPlayableFrameAt));
  }, null, { timeout: START_TIMEOUT_MS, polling: 250 });

  dockTrace = await startStationHandoffTrace(browser);
  const dockTarget = await page.evaluate(() => {
    const sf = window.SF;
    const station = sf.state.entityList && sf.state.entityList.find((e) =>
      e && e.alive !== false && e.type === 'station' && e.data && e.data.stationId && !e.data.isGate);
    if (!station) throw new Error('No dockable station entity found in first-session sector');
    sf.bus.emit('dock:docked', { stationId: station.data.stationId });
    return { stationId: station.data.stationId };
  });
  await openStationDestination(page, dockTarget.stationId, 'market', DOCK_TIMEOUT_MS)
    .catch((error) => reportStationHandoffFailure(page, { boundary: 'market dock visibility', dockTarget }, issues, error)).finally(() => dockTrace.stop());

  // Open Market so its live market initialises (onShow emits economy:marketOpened), then seed a
  // known higher-priced buyer elsewhere so the Trade Routes panel has a profitable run to show.
  await waitForVisible(page, '[data-screen="station"] .sx-mkt', MARKET_TIMEOUT_MS, 'Market instrument')
    .catch((error) => reportStationHandoffFailure(page, { boundary: 'market instrument visibility', dockTarget }, issues, error));
  await waitForVisible(page, '[data-screen="station"] .sx-mkt-row[data-cmdty]', MARKET_TIMEOUT_MS, 'Market stock');
  const available = await page.evaluate(() => {
    const held = window.SF.state.player.cargo.items;
    return [...document.querySelectorAll('[data-screen="station"] .sx-mkt-row[data-cmdty]')]
      .filter(row => !row.querySelector('.sx-mkt-row__none') && !held[row.dataset.cmdty])
      .map(row => row.dataset.cmdty);
  });
  const freightId = available.find(id => !inShipStores(id));
  assert.ok(freightId, 'the first market should offer new freight for the hold');
  const seeded = await page.evaluate((cmdtyId) => {
    const state = window.SF.state;
    const stationId = state.ui.dockedStationId;
    const here = (state.economy.markets && state.economy.markets[stationId]) || {};
    if (!here[cmdtyId]) return null;
    const buyHere = here[cmdtyId].lastBuy || here[cmdtyId].buy || 50;
    state.economy.marketIntel = state.economy.marketIntel || {};
    state.economy.marketIntel.__probe_trade_dest = {
      seenAtT: state.simTime || 0,
      snapshot: { [cmdtyId]: { sell: Math.ceil(buyHere * 1.8), demand: 100 } },
    };
    state.world = state.world || {};
    state.world.sectors = state.world.sectors || {};
    state.world.sectors.__probe_trade_sector = {
      id: '__probe_trade_sector', name: 'Probe Trade Sector',
      stations: [{ id: '__probe_trade_dest', name: 'Probe Buyer', type: 'trade_hub' }],
    };
    return { stationId, cmdtyId, buyHere };
  }, freightId);
  assert.ok(seeded && seeded.cmdtyId, 'probe should find a live commodity to seed route intel');

  // Return to the hub, then reopen Market to read the seeded intel.
  await domClick(page, '[data-screen="station"] [data-dock-back]');
  await waitForVisible(page, '[data-screen="station"] [data-cc-door="market"]', DOCK_TIMEOUT_MS, 'Market door after Back');
  await openStationDestination(page, dockTarget.stationId, 'market', DOCK_TIMEOUT_MS);
  const row = `[data-screen="station"] .sx-mkt-row[data-cmdty="${freightId}"]`;
  await waitForVisible(page, row, MARKET_TIMEOUT_MS, 'Market rows after Back');
  await domClick(page, row);
  // Selection, worker quote and price history arrive independently.
  await page.waitForFunction(selector => document.querySelector(selector)?.classList.contains('is-active')
    && !!document.querySelector('[data-screen="station"] [data-go][data-mode="buy"]:enabled'),
    row, { timeout: MARKET_TIMEOUT_MS, polling: 250 });
  const history = '[data-screen="station"] .sx-market-history > summary';
  await waitForVisible(page, history, MARKET_TIMEOUT_MS, 'Price history disclosure');
  await domClick(page, history);
  await waitForVisible(page, '[data-screen="station"] .sx-mkt-chart', MARKET_TIMEOUT_MS, 'selected price history');

  // ---- readability: list rows with buy and sell prices, a price chart, stats ----
  const readable = await page.evaluate(() => {
    const text = (el) => (el && el.textContent || '').replace(/\s+/g, ' ').trim();
    const rows = [...document.querySelectorAll('[data-screen="station"] .sx-mkt-row[data-cmdty]')];
    return {
      rowCount: rows.length,
      sampled: rows.slice(0, 5).map((r) => ({
        id: r.getAttribute('data-cmdty'),
        name: text(r.querySelector('.sx-mkt-row__name')),
        price: text(r.querySelector('.sx-mkt-row__price')),
        sell: text(r.querySelector('.sx-mkt-row__sell')),
      })),
      chart: !!document.querySelector('[data-screen="station"] .sx-mkt-chart'),
      // the four readings under the price trace (marketPresentation.js readoutsHtml): Buy, Sell,
      // Galactic average, Demand -- each a dt with its mark
      stats: [...document.querySelectorAll('[data-screen="station"] .sx-mkt-readouts dt')].map((k) => text(k)),
      // Inside a door the credits a pilot reads are in the station head.
      credits: text(document.querySelector('[data-screen="station"] .sx-dh__credits-v')),
    };
  });
  assert.ok(readable.rowCount > 0, 'Market should list at least one traded commodity at the first dockable station');
  for (const row of readable.sampled) {
    assert.ok(row.name, 'commodity row should show a name: ' + JSON.stringify(row));
    assert.match(row.price, /\d/, 'commodity row should show a numeric price: ' + JSON.stringify(row));
    assert.notEqual(row.price.replace(/[^\d]/g, ''), '0', 'commodity price should not read as zero: ' + JSON.stringify(row));
    assert.ok(row.sell, 'commodity row should show what the station pays (or a dash): ' + JSON.stringify(row));
  }
  assert.equal(readable.chart, true, 'Market should render a price chart for the selected commodity');
  for (const stat of ['Buy', 'Sell', 'Demand']) {
    assert.ok(readable.stats.some((s) => new RegExp(stat, 'i').test(s)), 'Market stats should include ' + stat + ': ' + JSON.stringify(readable.stats));
  }
  assert.match(readable.credits, /\d/, 'the docked view should show current credits');
  await domClick(page, history);

  // ---- trade: a real BUY moves credits (the loop actually works) ----
  const { credits: c0, held } = await page.evaluate(id => {
    const player = window.SF.state.player;
    return { credits: player.credits, held: player.cargo.items[id] || 0 };
  }, freightId);
  // A separate bounded span retains BUY CPU stacks rather than evicting them with dock/setup work.
  buyTrace = await startStationHandoffTrace(browser, 'market-buy', { compact: true });
  buyCpuProfile = await startMarketBuyCpuProfile(page);
  const buyObservation = await startMarketBuyObservation(page);
  const buyHostStart = performance.now();
  const buyTiming = { baselineCredits: c0, timeoutMs: DOCK_TIMEOUT_MS, outcome: 'pending' };
  try {
    buyTiming.clickStartedMs = performance.now() - buyHostStart;
    await domClick(page, '[data-screen="station"] .sx-trade__go[data-go]');
    buyTiming.clickReturnedMs = performance.now() - buyHostStart;
    buyTiming.waitStartedMs = performance.now() - buyHostStart;
    await page.waitForFunction((prev) => window.SF.state.player.credits !== prev, c0, { timeout: DOCK_TIMEOUT_MS })
      .catch((error) => {
        buyTiming.failure = {
          name: String(error?.name || 'Error').slice(0, 80),
          message: String(error?.message || error).slice(0, 512),
        };
        throw new Error('a Market BUY should move the player\'s credits (trade must actually execute)');
      });
    buyTiming.outcome = 'fulfilled';
  } finally {
    buyTiming.waitEndedMs = performance.now() - buyHostStart;
    if (buyTiming.outcome === 'pending') buyTiming.outcome = 'rejected';
    try { await endMarketBuyObservation(buyObservation, buyTiming); }
    finally { await Promise.all([buyTrace?.stop(), buyCpuProfile?.stop()]); }
  }
  const c1 = await page.evaluate(() => window.SF.state.player.credits);
  assert.ok(c1 < c0, 'buying should spend credits: ' + c0 + ' -> ' + c1);
  await page.waitForFunction(({ id, held }) => window.SF.state.player.cargo.items[id] > held,
    { id: freightId, held }, { timeout: DOCK_TIMEOUT_MS });

  // ---- cargo handoff: the common "sell what I hauled" action (Hold on the door head, then the good in
  // the manifest) must open the same Market in sell mode and focus its list on what is actually in the
  // hold, even when Market is already open.
  await domClick(page, '[data-screen="station"] .sx-dh [data-hold]');
  const manifest = await page.locator('[data-screen="station"] .sx-pop--hold [data-hold-item]')
    .evaluateAll(rows => rows.map(row => row.dataset.holdItem));
  assert.ok(!manifest.some(inShipStores), 'personal stores must not appear as freight');
  await domClick(page, `[data-screen="station"] .sx-pop--hold [data-hold-item="${freightId}"]`);
  await page.waitForFunction(() => {
    const active = document.querySelector('[data-screen="station"] .sx-seg__btn.is-on');
    return active && active.getAttribute('data-mode') === 'sell';
  }, null, { timeout: DOCK_TIMEOUT_MS });
  const sellHandoff = await page.evaluate(() => {
    const state = window.SF.state;
    const rows = [...document.querySelectorAll('[data-screen="station"] .sx-mkt-row[data-cmdty]')]
      .map((row) => row.getAttribute('data-cmdty'));
    const selected = document.querySelector('[data-screen="station"] .sx-mkt-row.is-active');
    const selectedId = selected && selected.getAttribute('data-cmdty');
    return {
      rows,
      rowHeld: rows.map((id) => Number(state.player.cargo.items[id] || 0)),
      selectedId,
      held: selectedId && Number(state.player.cargo.items[selectedId] || 0),
      mode: document.querySelector('[data-screen="station"] .sx-seg__btn.is-on')?.getAttribute('data-mode'),
    };
  });
  assert.equal(sellHandoff.mode, 'sell', 'cargo handoff should open the sell console');
  assert.equal(sellHandoff.selectedId, freightId, 'Sell should select the freight just bought');
  assert.ok(sellHandoff.rows.length > 0, 'cargo handoff should retain sellable cargo rows');
  assert.ok(sellHandoff.rowHeld.every((qty) => qty > 0),
    'cargo handoff should focus an item that is actually in the player hold: ' + JSON.stringify(sellHandoff));
  assert.ok(sellHandoff.held > 0, 'cargo handoff should select a hauled item ready to sell: ' + JSON.stringify(sellHandoff));
  if (MARKET_CAPTURE) {
    const file = join(ROOT, MARKET_CAPTURE);
    await mkdir(dirname(file), { recursive: true });
    await page.screenshot({ path: file, type: 'png' });
    console.log('Market screenshot:', file);
  }

  // ---- routes: best-run panel shows a profitable run + Set Course plots a trade waypoint ----
  const routes = await page.evaluate(() => {
    const text = (el) => (el && el.textContent || '').replace(/\s+/g, ' ').trim();
    const panel = document.querySelector('[data-screen="station"] .sx-mkt__routes');
    const rows = [...document.querySelectorAll('[data-screen="station"] .sx-route-row')];
    return {
      panel: !!panel,
      rows: rows.map((r) => ({
        text: text(r),
        profit: text(r.querySelector('.sx-route-row__s')),
        hasCourse: !!r.querySelector('[data-course]'),
        dest: (r.querySelector('[data-course]') || {}).getAttribute && r.querySelector('[data-course]').getAttribute('data-dest'),
      })),
    };
  });
  assert.equal(routes.panel, true, 'Market should show a Trade Routes panel');
  assert.ok(routes.rows.length > 0, 'seeded route intel should produce at least one trade route');
  assert.ok(routes.rows.some((r) => /\+\d/.test(r.profit)), 'a trade route should disclose expected profit: ' + JSON.stringify(routes.rows));
  assert.ok(routes.rows.every((r) => r.hasCourse), 'each trade route should expose a Set Course action: ' + JSON.stringify(routes.rows));

  const probeRow = routes.rows.find((r) => r.dest === '__probe_trade_dest');
  assert.ok(probeRow, 'the seeded buyer should appear as a route destination: ' + JSON.stringify(routes.rows));
  const course = page.locator('[data-screen="station"] .sx-route-row [data-course][data-dest="__probe_trade_dest"]').first();
  const commodityId = await course.getAttribute('data-course');
  await course.click({ timeout: DOCK_TIMEOUT_MS });
  // The click queues a nav command. Read the worker's published waypoint,
  // including the buyer and commodity selected by this particular row.
  const waypoint = await page.waitForFunction((commodity) => {
    const wp = window.SF.state.nav?.waypoint;
    return wp?.kind === 'trade' && wp.stationId === '__probe_trade_dest'
      && wp.commodityId === commodity ? wp : false;
  }, commodityId, { timeout: DOCK_TIMEOUT_MS });
  const plotted = await waypoint.jsonValue();
  assert.equal(plotted.kind, 'trade', 'Set Course should plot a trade waypoint');
  assert.equal(plotted.stationId, '__probe_trade_dest', 'Set Course should target the seeded buyer station');
  assert.equal(plotted.commodityId, seeded.cmdtyId, 'Set Course should keep the traded commodity');

  // Close the loop with a real sale. No starter cargo can be mistaken for this purchase.
  const sell = '[data-screen="station"] [data-go][data-mode="sell"]:enabled';
  await waitForVisible(page, sell, DOCK_TIMEOUT_MS, 'sell the purchased freight');
  await domClick(page, sell);
  await page.waitForFunction(({ id, paid }) => {
    const player = window.SF.state.player;
    return player.credits > paid && !player.cargo.items[id];
  }, { id: freightId, paid: c1 }, { timeout: DOCK_TIMEOUT_MS, polling: 250 });
  assert.ok(await page.evaluate(() => window.SF.state.player.credits) <= c0,
    'buying and reselling at the same berth must not mint credits');

  assert.deepEqual(issues.errorIssues(), [], 'market first-loop probe should not record page errors');
  console.log('Market first loop OK: readable prices + chart -> BUY moves credits -> Trade Routes profit + Set Course plots a trade waypoint');
  console.log('Dock target:', dockTarget.stationId, 'commodity:', seeded.cmdtyId);
} catch (err) {
  if (typeof issues !== 'undefined' && issues) console.error('Captured page issues during run:', issues.issues);
  throw err;
} finally {
  await Promise.all([buyTrace?.stop(), buyCpuProfile?.stop()]);
  if (dockTrace) await dockTrace.stop();
  if (browser) await browser.close();
  if (server && server.kill) server.kill();
}

async function domClick(page, selector) {
  const ok = await page.evaluate((sel) => { const el = document.querySelector(sel); if (!el) return false; el.click(); return true; }, selector);
  assert.equal(ok, true, 'probe should be able to click: ' + selector);
}

async function waitForVisible(page, selector, timeoutMs, label) {
  await page.waitForFunction((sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 20 && r.height > 10;
  }, selector, { timeout: timeoutMs }).catch((err) => { throw new Error('Timed out waiting for ' + label + ': ' + err.message); });
}

async function startFreshServer() {
  const port = await findFreePort(8390);
  const url = `http://127.0.0.1:${port}/`;
  const child = spawnProbeServer(port);
  await waitForReachable(url, child);
  return { baseUrl: url, kill: () => child.kill() };
}

function spawnProbeServer(port) {
  // An unset store env mounts the real shared save drawer — browser checks run isolated.
  const child = spawn(process.execPath, ['server.js', String(port)], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    env: { ...process.env, SPACEFACE_PLAYER_STORE_DIR: '', SPACEFACE_USER_CONTENT_DIR: '' },
  });
  let output = '';
  const capture = (chunk) => { output = (output + String(chunk)).slice(-4000); };
  child.stdout.on('data', capture);
  child.stderr.on('data', capture);
  child.probeOutput = () => output.trim();
  return child;
}

async function waitForReachable(url, child) {
  for (let i = 0; i < 80; i++) {
    if (child.exitCode != null) throw new Error(`Dev server exited before becoming reachable at ${url}\n${child.probeOutput ? child.probeOutput() : ''}`);
    if (await reachable(url)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  child.kill();
  throw new Error('Dev server did not become reachable at ' + url);
}

async function findFreePort(start) {
  for (let port = start; port < start + 80; port++) if (await isPortFree(port)) return port;
  throw new Error('No free local port found for the market first-loop runtime check');
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const s = createNetServer();
    s.once('error', () => resolve(false));
    s.once('listening', () => s.close(() => resolve(true)));
    s.listen(port, '127.0.0.1');
  });
}

async function reachable(url) {
  try { const res = await fetch(url, { method: 'GET' }); return !!res.ok; } catch (_) { return false; }
}

// Read-only evidence for the existing BUY assertion. No quote/execute calls, retries or timers.
async function startMarketBuyObservation(page) {
  try {
    return await page.evaluateHandle(installMarketBuyObservation);
  } catch (error) {
    console.error('Market BUY observation unavailable:', error?.message || String(error));
    return null;
  }
}

async function endMarketBuyObservation(handle, timing) {
  if (!handle) return;
  try {
    const evidence = await handle.evaluate((observer, hostTiming) => observer.finish(hostTiming), timing);
    console.error('Market BUY observation:', JSON.stringify(evidence));
  } catch (error) {
    console.error('Market BUY observation unavailable:', error?.message || String(error));
  } finally {
    try { await handle.dispose(); } catch (_) {}
  }
}
