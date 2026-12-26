#!/usr/bin/env node
// check-station-tab-navigation-runtime.mjs — browser smoke for the docked station ("Orbital Command").
//
// Boots the canonical player URL, starts a real New Game through the UI, docks through the same
// dock:docked event path used by flight, then drives the Command Dock with pointer + keyboard.
// QA probe only: it does not change routes, assets, render settings, or gameplay defaults.
//
// DESIGN TRUTH (src/ui/station/): the station is four places plus Undock. The Command Dock carries
// Jobs, Market, Shipyard and People, in that order. Industry, Factions and the Ledger are not places:
// they open from links that name them (`station:navigate`). Inside a door a slim head shows credits,
// Hull, Fuel and Hold (the hold is a manifest popover); Undock is the launch control, and launching
// while not ready opens a Departure Check.
import { pressNewGame } from './lib/titleRoute.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { collectPageIssues } from './lib/browser-issues.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { installCspSafePlaywrightPolling, installFrameKeepalive } from './lib/playwrightCspPolling.mjs';
import { seedSettings } from './lib/probeSaves.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const START_TIMEOUT_MS = 90000;
// --layout dumps the initial dock geometry and exits through ordinary server cleanup.
const FIELD_ONLY = process.argv.includes('--field-only');
const PROBE_COMPLETE = Symbol('station dock probe complete');
// This check asserts the undock autosave mirror reaches the shared player store, so it is
// store-dependent: the store is mounted, but on an isolated temp dir (D178) — never the
// machine's real player save drawer.
const PLAYER_STORE_DIR = mkdtempSync(join(tmpdir(), 'sf-station-tab-'));
// Headless software GL stretches the pre-menu warmup (SF reports mode 'menu' early; the menu screen
// element itself measured ~9s on the reference machine, past the old 15s under load). Same
// environment rationale as START_TIMEOUT_MS: budget the environment, assert the behavior.
const MENU_TIMEOUT_MS = 60000;
const DOCK_TIMEOUT_MS = 15000;
const DESTINATIONS = ['contracts', 'market', 'shipworks', 'bar'];
const { chromium } = await loadPlaywright();

let server = null;
let browser = null;
let issues = null;
let immediateMarketField = null;
let stage = 'Adventure launch';

try {
  // Full is the shipped default, even on a reduced-motion desktop. The OS switch only
  // affects a player who chose System in Settings. Isolate that choice to this profile.
  await seedSettings(PLAYER_STORE_DIR, {
    version: 1, updatedAt: new Date().toISOString(),
    settings: { accessibility: { motionPreference: 'system', firstLightOffered: true, firstLightChoice: 'kept' } },
  });
  server = await startFreshServer();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1460, height: 900 }, deviceScaleFactor: 1 });
  // The game is event-rendered by design: once the main menu parks, the page produces no frames and
  // Playwright's default rAF polling never runs — the boot wait times out while its own predicate
  // is already true (verified by evaluate at the moment of timeout). The CSP-safe timer polling is
  // the established fix (see check-electron-new-game-launch.mjs); it also covers the post-dock
  // waits, since the docked station idles between interactions the same way.
  installCspSafePlaywrightPolling(page);
  // The docked station is event-rendered and produces no frames while idle; a pinned 1px
  // compositor animation keeps native selector waits/actionability polling alive (D33 pattern).
  await installFrameKeepalive(page);
  issues = collectPageIssues(page, { includeWarnings: true });
  await page.addInitScript(() => {
    try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {}
    window.dockSnapshot = () => {
      const tabs = [...document.querySelectorAll('[data-screen="station"] .sx-dock [data-nav]')];
      const active = tabs.find((t) => t.getAttribute('aria-selected') === 'true');
      return {
        activeNav: active ? active.getAttribute('data-nav') : null,
        focusedNav: document.activeElement && document.activeElement.getAttribute
          ? document.activeElement.getAttribute('data-nav') : null,
        selectedCount: tabs.filter((t) => t.getAttribute('aria-selected') === 'true').length,
        tabbableCount: tabs.filter((t) => t.getAttribute('tabindex') === '0').length,
      };
    };
  });

  // The navigation itself gets the same heavy allowance the boot wait below documents:
  // on a contended host the module-graph fetch that domcontentloaded waits on can exceed
  // Playwright's 30 s default even though nothing is wrong with the route.
  await page.goto(server.baseUrl, { waitUntil: 'domcontentloaded', timeout: START_TIMEOUT_MS });
  assert.equal(new URL(page.url()).search, '', 'station dock probe must use the canonical root URL with no query flags');
  // Headless boot is roughly TWICE as slow as a real GPU here, and not because the game is slow:
  // SwiftShader does not expose KHR_parallel_shader_compile, so THREE compiles every program
  // serially on the main thread. Measured on this machine: window.SF.ctx ready at 11,977 ms
  // headless against this 15,000 ms budget — an 80% margin that any load at all tips over, and
  // it did, intermittently, across five checks. A real GPU HAS the extension (verified), so
  // this is an environment allowance, not a behavioural assertion being loosened. Everything
  // these checks actually assert happens after boot and is untouched.
  await page.waitForFunction(() => window.SF && window.SF.state && window.SF.bus && window.SF.ctx, null, { timeout: 30000 });
  await waitForVisible(page, '[data-screen="mainMenu"]', MENU_TIMEOUT_MS, 'main menu');

  await pressNewGame(page);
  await page.locator('.sf-ng-launch').click({ timeout: 60000 });
  await page.waitForFunction(() => {
    const state = window.SF && window.SF.state;
    const player = state && state.entities && state.entities.get(state.playerId);
    return !!(state && state.mode === 'flight' && player && player.alive && player.hull > 0);
  }, null, { timeout: START_TIMEOUT_MS });

  stage = 'first dock and station stylesheet';
  const dockTarget = await page.evaluate(() => {
    const sf = window.SF;
    const station = sf.state.entityList && sf.state.entityList.find((e) =>
      e && e.alive !== false && e.type === 'station' && e.data && e.data.stationId && !e.data.isGate);
    if (!station) throw new Error('No dockable station entity found in first-session sector');
    sf.bus.emit('dock:docked', { stationId: station.data.stationId });
    return { stationId: station.data.stationId };
  });

  await waitForVisible(page, '[data-screen="station"] .sx-dock', DOCK_TIMEOUT_MS, 'command dock after dock');
  // The boot overlay owns the whole viewport until it is dismissed. A pointer navigation that
  // lands while the intro video is still up hits the video, not the dock (a real first-run race).
  await page.waitForFunction(() => {
    const overlay = document.getElementById('boot-overlay');
    if (!overlay) return true;
    if (overlay.classList.contains('hidden')) return true;
    const style = getComputedStyle(overlay);
    return style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) <= 0.01;
  }, null, { timeout: 30000 }).catch(() => {});
  // The station sheet is injected on first dock; measuring geometry before it applies would grade
  // the browser's default styles, not the shipped layout.
  await page.waitForFunction(() => {
    const link = document.getElementById('sx-station-orbital-css');
    return !!(link && link.sheet && link.sheet.cssRules && link.sheet.cssRules.length);
  }, null, { timeout: DOCK_TIMEOUT_MS });

  // ---- structure: one dock, four places, no actions, a labelled tabpanel ----
  if (process.argv.includes('--layout')) {
    console.log(JSON.stringify(await page.evaluate(readLayout), null, 2));
    throw PROBE_COMPLETE;
  }
  const shell = await page.evaluate(() => {
    const visible = (el) => {
      if (!el) return false;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.display !== 'none' && cs.visibility !== 'hidden' && !el.hidden && r.width > 20 && r.height > 10;
    };
    const dock = document.querySelector('[data-screen="station"] .sx-dock');
    const navGroup = document.querySelector('[data-screen="station"] .sx-dock__group--nav');
    const tabs = [...document.querySelectorAll('[data-screen="station"] .sx-dock [data-nav]')];
    const acts = [...document.querySelectorAll('[data-screen="station"] .sx-dock [data-act]')];
    const launch = document.querySelector('[data-screen="station"] .sxb-launch');
    const head = document.querySelector('[data-screen="station"] .sx-dh');
    const panel = document.querySelector('[data-screen="station"] #sx-panel');
    const first = tabs.find((t) => t.getAttribute('aria-selected') === 'true') || tabs[0];
    if (first) first.focus();
    return {
      dockRole: dock && dock.getAttribute('role'),
      navRole: navGroup && navGroup.getAttribute('role'),
      navs: tabs.map((t) => ({
        id: t.getAttribute('data-nav'),
        role: t.getAttribute('role'),
        selected: t.getAttribute('aria-selected'),
        tabIndex: t.getAttribute('tabindex'),
        controls: t.getAttribute('aria-controls'),
        label: (t.textContent || '').replace(/\s+/g, ' ').trim(),
      })),
      acts: acts.map((a) => ({
        id: a.getAttribute('data-act'),
        cost: (a.querySelector('[data-cost]') || {}).textContent || '',
        label: a.getAttribute('aria-label'),
      })),
      undock: launch ? {
        present: true,
        state: (launch.querySelector('.sxb-launch__state')?.textContent || '').trim(),
        label: (launch.getAttribute('aria-label') || launch.textContent || '').replace(/\s+/g, ' ').trim(),
      } : { present: false },
      panelVisible: visible(panel),
      panelRole: panel && panel.getAttribute('role'),
      panelLabelledBy: panel && panel.getAttribute('aria-labelledby'),
      // the slim head every door wears; the hold manifest opens from its Hold word (there is no Hold tab)
      headVisible: visible(head),
      readouts: head ? [...head.querySelectorAll('.sx-dh__vital')]
        .map((vital) => (vital.textContent || '').replace(/\s+/g, ' ').trim()) : [],
      holdButton: !!head?.querySelector('[data-hold]'),
    };
  });

  assert.equal(shell.dockRole, 'toolbar', 'the command dock should expose role=toolbar');
  assert.equal(shell.navRole, 'tablist', 'the destination group should expose role=tablist');
  assert.deepEqual(shell.navs.map((n) => n.id), DESTINATIONS, 'command dock should preserve the authored destination order');
  for (const nav of shell.navs) {
    assert.equal(nav.role, 'tab', 'destination should be a tab: ' + nav.id);
    assert.equal(nav.controls, 'sx-panel', 'destination should control the workspace panel: ' + nav.id);
    assert.ok(nav.label, 'destination should carry a visible label: ' + nav.id);
  }
  assert.equal(shell.navs.filter((n) => n.selected === 'true').length, 1, 'exactly one destination should be selected');
  assert.equal(shell.navs.filter((n) => n.tabIndex === '0').length, 1, 'exactly one destination should be tabbable (roving tab stop)');
  assert.equal(shell.panelVisible, true, 'the workspace panel should be visible');
  assert.equal(shell.panelRole, 'tabpanel', 'the workspace should expose role=tabpanel');
  assert.match(String(shell.panelLabelledBy || ''), /^sx-tab-/, 'the panel should be labelled by its owning tab');
  assert.equal(shell.headVisible, true, 'every door should wear the station head with the pilot status');
  assert.equal(shell.holdButton, true, 'the Hold readout should open the cargo manifest (there is no Hold tab)');
  const [hull, fuel, hold] = shell.readouts;
  assert.match(String(hull), /^Hull \d+%$/, 'the head should name the hull and its state: ' + JSON.stringify(shell.readouts));
  assert.match(String(fuel), /^Fuel \d+%$/, 'the head should name the fuel and its state: ' + JSON.stringify(shell.readouts));
  assert.match(String(hold), /^Hold \d+\/\d+$/, 'Hold should expose used and total capacity: ' + JSON.stringify(shell.readouts));

  assert.deepEqual(shell.acts.map((a) => a.id), [], 'the command dock is destinations only');
  assert.equal(shell.undock.present, true, 'Undock should be the fascia launch control');
  assert.ok(shell.undock.label.toLowerCase().includes('undock'), 'the launch control should name its verb');
  assert.match(shell.undock.state, /^(ready|check|risk)$/i,
    'Undock should surface departure readiness, got: ' + JSON.stringify(shell.undock));
  // ---- kinetic field: distance response, equilibrium selection, and reduced-motion parity ----
  stage = 'Market pointer response';
  const marketTile = page.locator('[data-screen="station"] .sx-tile[data-nav="market"]');
  const marketBox = await marketTile.boundingBox();
  assert.ok(marketBox, 'Market tile should expose a pointer target for the magnetic field');
  const pointerTarget = await marketTile.evaluate((tile) => {
    const dock = tile.closest('.sx-dock');
    const witness = window.__sfDockPointerWitness = { documentMoves: 0, dockMoves: 0, target: null };
    document.addEventListener('pointermove', (event) => {
      witness.documentMoves++;
      witness.target = event.target?.className?.baseVal || event.target?.className || event.target?.tagName || null;
    }, true);
    dock?.addEventListener('pointermove', () => { witness.dockMoves++; });
    return { x: tile.getBoundingClientRect().x, y: tile.getBoundingClientRect().y,
      width: tile.getBoundingClientRect().width, height: tile.getBoundingClientRect().height };
  });
  await page.mouse.move(marketBox.x + marketBox.width / 2, marketBox.y + marketBox.height / 2);
  immediateMarketField = await page.evaluate(async ({ x, y }) => {
    const hit = document.elementFromPoint(x, y);
    const tile = document.querySelector('[data-screen="station"] .sx-tile[data-nav="market"]');
    const state = window.SF?.state;
    const { stationMotionAllowed } = await import('/src/ui/station/stationEffects.js');
    return {
      at: { x, y },
      hit: hit ? { tag: hit.tagName, className: String(hit.className?.baseVal || hit.className || '').slice(0, 160),
        nav: hit.closest?.('[data-nav]')?.getAttribute('data-nav') || null } : null,
      pointerTarget: window.__sfDockPointerWitness || null,
      motionAllowed: stationMotionAllowed(state),
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      motionClass: document.documentElement.classList.contains('sf-reduce-motion'),
      marketScale: tile?.style.getPropertyValue('--dock-scale') || null,
      marketLift: tile?.style.getPropertyValue('--dock-lift') || null,
      dockMotion: document.querySelector('[data-screen="station"] .sx-dock')?.closest('[data-so-motion]')?.getAttribute('data-so-motion') || null,
    };
  }, { x: marketBox.x + marketBox.width / 2, y: marketBox.y + marketBox.height / 2 });
  // The dock's pointer field is coalesced onto one requested frame (dock.js), and the docked
  // station is event-rendered: on a starved host that frame lands behind any fixed sleep, so a
  // one-shot sample reads whichever field write last ran (e.g. the keyboard field from the
  // focus probe above) rather than the pointer response. Wait for the response itself — the
  // same convention as every other wait in this file; the assertions below are unchanged.
  await page.waitForFunction(() => {
    const tile = document.querySelector('[data-screen="station"] .sx-tile[data-nav="market"]');
    return !!tile
      && Number(tile.style.getPropertyValue('--dock-scale')) > 1.25
      && parseFloat(tile.style.getPropertyValue('--dock-lift')) <= -2;
  }, null, { timeout: DOCK_TIMEOUT_MS }).catch(async (err) => {
    const dump = await page.evaluate(() => {
      const state = window.SF?.state;
      const dock = document.querySelector('[data-screen="station"] .sx-dock');
      return {
        motion: {
          mediaReduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
          reduceMotionClass: document.documentElement.classList.contains('sf-reduce-motion'),
          reduceFlashClass: document.documentElement.classList.contains('sf-reduce-flash'),
          videoMotionReduce: !!state?.settings?.video?.motionReduce,
          accessibilityFlashReduce: !!state?.settings?.accessibility?.flashReduce,
          documentHidden: document.hidden,
        },
        dock: dock ? {
          connected: dock.isConnected,
          pointerEvents: getComputedStyle(dock).pointerEvents,
          rect: (() => { const r = dock.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })(),
        } : null,
        pointerTarget: window.__sfDockPointerWitness || null,
        marketRect: (() => { const r = document.querySelector('[data-screen="station"] .sx-tile[data-nav="market"]')?.getBoundingClientRect(); return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; })(),
        tiles: [...document.querySelectorAll('[data-screen="station"] .sx-tile')].map((tile) => ({
          id: tile.getAttribute('data-nav') || tile.getAttribute('data-act'),
          scale: tile.style.getPropertyValue('--dock-scale'),
          lift: tile.style.getPropertyValue('--dock-lift'),
          selected: tile.getAttribute('aria-selected'),
          focused: tile === document.activeElement,
        })),
      };
    });
    throw new Error('Timed out waiting for the Market pointer response: ' + err.message + ' :: ' + JSON.stringify({ pointerTarget, immediateMarketField, dump }));
  });
  const kinetic = await page.evaluate(() => [...document.querySelectorAll('[data-screen="station"] .sx-tile')].map((tile) => ({
    id: tile.getAttribute('data-nav') || tile.getAttribute('data-act'),
    scale: Number(tile.style.getPropertyValue('--dock-scale')),
    lift: tile.style.getPropertyValue('--dock-lift'),
  })));
  const marketMotion = kinetic.find((entry) => entry.id === 'market');
  const shipworksMotion = kinetic.find((entry) => entry.id === 'shipworks');
  const barMotion = kinetic.find((entry) => entry.id === 'bar'); // two places along from Market
  // The Orbital dock magnifies icon artwork only: labels read at a fixed size and hitboxes never
  // move, so the lift is a few pixels on the seat rather than the word-box travel of earlier shells.
  assert.ok(marketMotion.scale > 1.25 && parseFloat(marketMotion.lift) <= -2,
    'pointer target should respond physically, got: ' + JSON.stringify(marketMotion));
  assert.ok(marketMotion.scale <= 1.32 && parseFloat(marketMotion.lift) >= -5,
    'dock response should stay controlled rather than ballooning: ' + JSON.stringify(marketMotion));
  const marketBoxHover = await marketTile.boundingBox();
  assert.ok(marketBoxHover
    && Math.abs(marketBoxHover.width - marketBox.width) < 0.6
    && Math.abs(marketBoxHover.height - marketBox.height) < 0.6,
    'the magnetic field must not move or resize the destination hitbox: '
      + JSON.stringify({ rest: marketBox, hover: marketBoxHover }));
  assert.ok(shipworksMotion.scale > 1.01 && shipworksMotion.scale < marketMotion.scale,
    'magnetic response should yield through neighboring items, got: ' + JSON.stringify(shipworksMotion));
  assert.ok(barMotion && Math.abs(barMotion.scale - 1) < 0.01,
    'far destinations should remain seated, got: ' + JSON.stringify(barMotion));
  if (FIELD_ONLY) {
    assert.equal(immediateMarketField?.hit?.nav, 'market',
      'the real center of Market should hit its own tab: ' + JSON.stringify(immediateMarketField));
    assert.ok(immediateMarketField?.pointerTarget?.documentMoves > 0
      && immediateMarketField?.pointerTarget?.dockMoves > 0,
      'the real pointer event should reach both document and command dock: ' + JSON.stringify(immediateMarketField));
    assert.equal(immediateMarketField?.motionAllowed, true,
      'the production station motion policy should allow the field: ' + JSON.stringify(immediateMarketField));
    console.log('Station command dock production pointer field PASS:', JSON.stringify({ immediateMarketField, marketMotion, shipworksMotion, barMotion }));
    throw PROBE_COMPLETE;
  }
  await page.mouse.move(5, 5);
  // pointerleave resets the field synchronously, but the input event itself can sit behind a
  // pinned main thread — wait for equilibrium rather than a fixed 80ms.
  await page.waitForFunction(() => [...document.querySelectorAll('[data-screen="station"] .sx-tile')]
    .every((tile) => Math.abs(Number(tile.style.getPropertyValue('--dock-scale')) - 1) < 0.001),
    null, { timeout: DOCK_TIMEOUT_MS });
  const seated = await page.evaluate(() => [...document.querySelectorAll('[data-screen="station"] .sx-tile')].map((tile) => ({
    scale: Number(tile.style.getPropertyValue('--dock-scale')),
    selected: tile.getAttribute('aria-selected'),
    hasSeat: !!tile.querySelector('.sx-tile__seat'),
  })));
  assert.ok(seated.every((entry) => Math.abs(entry.scale - 1) < 0.001),
    'the field should return every tile to equilibrium after pointer leave: ' + JSON.stringify(seated));
  assert.ok(seated.find((entry) => entry.selected === 'true' && entry.hasSeat),
    'selection should be carried by a stable physical seat, not frozen hover magnification');

  stage = 'System reduced-motion response';
  const movesBeforeReduce = await page.evaluate(() => window.__sfDockPointerWitness.dockMoves);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.documentElement.classList.contains('sf-reduce-motion'),
    null, { timeout: DOCK_TIMEOUT_MS }).catch(error => {
    throw new Error('The System motion choice did not follow reduced motion', { cause: error });
  });
  await page.mouse.move(marketBox.x + marketBox.width / 2, marketBox.y + marketBox.height / 2);
  // Same starvation class: the reduced-motion field write is gated behind the next frame, so
  // poll for the composed state rather than sampling after a fixed sleep.
  await page.waitForFunction((before) => window.__sfDockPointerWitness.dockMoves > before
    && [...document.querySelectorAll('[data-screen="station"] .sx-tile')]
      .every((tile) => Math.abs(Number(tile.style.getPropertyValue('--dock-scale')) - 1) < 0.001),
    movesBeforeReduce, { timeout: DOCK_TIMEOUT_MS });
  const reducedScales = await page.evaluate(() => [...document.querySelectorAll('[data-screen="station"] .sx-tile')]
    .map((tile) => Number(tile.style.getPropertyValue('--dock-scale'))));
  assert.ok(reducedScales.every((scale) => Math.abs(scale - 1) < 0.001),
    'reduced motion should keep the command dock composed and static: ' + JSON.stringify(reducedScales));
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForFunction(() => !document.documentElement.classList.contains('sf-reduce-motion'),
    null, { timeout: DOCK_TIMEOUT_MS });
  await page.mouse.move(5, 5);

  // ---- first-dock handoff (the opening docked route guides a new player) ----
  // Onboarding is a lamp on the next thing to do (stationApp.js renderHandoff): ONE line naming the
  // first step not yet done, its destination lit on the rail, and a dismiss. (It was a strip of three
  // step chips until 2026-09-22.)
  stage = 'first-dock handoff and keyboard navigation';
  const handoff = await page.evaluate(() => {
    const strip = document.querySelector('[data-screen="station"] .sxb-handoff:not([hidden])');
    const next = strip && strip.querySelector('.sxb-next');
    const lit = [...document.querySelectorAll('[data-screen="station"] .sx-dock [data-dp-next]')].map((t) => t.getAttribute('data-nav'));
    return {
      visible: !!strip,
      text: strip ? (strip.textContent || '').replace(/\s+/g, ' ').trim() : '',
      next: next ? {
        step: next.getAttribute('data-handoff'),
        name: (next.getAttribute('aria-label') || next.textContent || '').replace(/\s+/g, ' ').trim(),
      } : null,
      lit,
      dismiss: !!(strip && strip.querySelector('[data-handoff-dismiss]')),
    };
  });
  assert.equal(handoff.visible, true, 'first dock should show the handoff guidance');
  assert.ok(handoff.next, 'first-dock handoff should name the next step: ' + JSON.stringify(handoff));
  assert.ok(handoff.next.step && handoff.next.name, 'the next step needs a key and a spoken name: ' + JSON.stringify(handoff));
  assert.equal(handoff.dismiss, true, 'the first-dock guidance should be dismissable');
  assert.equal(handoff.lit.length, 1, 'the next step should light one place on the rail: ' + JSON.stringify(handoff));
  assert.ok(DESTINATIONS.includes(handoff.lit[0]), 'the lit place should be on the rail: ' + JSON.stringify(handoff));
  // the next step actually navigates
  await clickAndExpectNav(page, '[data-screen="station"] .sxb-next[data-handoff]', handoff.lit[0]);

  // ---- keyboard: roving tabindex + arrows/Home/End, Enter/Space activate ----
  await focusNav(page, 'market');
  await pressAndExpectNav(page, 'End', 'bar');
  await pressAndExpectNav(page, 'Home', 'contracts');
  await pressAndExpectNav(page, 'ArrowRight', 'market');
  await pressAndExpectNav(page, 'ArrowRight', 'shipworks');
  await pressAndExpectNav(page, 'ArrowLeft', 'market');
  await focusNav(page, 'bar');
  await pressAndExpectNav(page, 'Enter', 'bar');
  await focusNav(page, 'contracts');
  await pressAndExpectNav(page, ' ', 'contracts');

  // ---- mini-game depth: object focus and task-preserving cross-system handoffs ----
  stage = 'Shipworks hardpoint and module tray';
  await clickAndExpectNav(page, '[data-screen="station"] .sx-tile[data-nav="shipworks"]', 'shipworks');
  // a hardpoint is a zero-size mount anchor; its callout card is the box (calloutLayout.js), so wait
  // for the mount to exist, not for the anchor itself to have an area
  await page.waitForSelector('[data-screen="station"] [data-spatial-slot]', { state: 'attached', timeout: 15000 });
  await page.locator('[data-screen="station"] [data-spatial-slot]').first().focus();
  await page.keyboard.press('Enter');
  await waitForVisible(page, '[data-screen="station"] .sx-sw__chooser.is-open', DOCK_TIMEOUT_MS, 'anchored compatible-module tray');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[data-screen="station"] .sx-sw__chooser.is-open'), null, { timeout: DOCK_TIMEOUT_MS });

  stage = 'Industry to Market commodity';
  await openRoom(page, 'industry', '[data-source-cmdty]');
  const missingCommodity = await page.evaluate(() => {
    const source = document.querySelector('[data-screen="station"] [data-source-cmdty]');
    return source && source.getAttribute('data-source-cmdty');
  });
  assert.ok(missingCommodity, 'Industry should expose a real missing-input source action in the empty starting hold');
  await domClick(page, `[data-screen="station"] [data-source-cmdty="${missingCommodity}"]`);
  await waitForNav(page, 'market', 'Industry missing-input source action');
  await page.waitForFunction((commodityId) => {
    const active = document.querySelector('[data-screen="station"] .sx-mkt-row.is-active');
    const buy = document.querySelector('[data-screen="station"] [data-mode="buy"].is-on');
    return !!(active && active.getAttribute('data-cmdty') === commodityId && buy);
  }, missingCommodity, { timeout: DOCK_TIMEOUT_MS });

  stage = 'faction relation';
  await openRoom(page, 'factions', '.sx-fac-node[data-fac]');
  const relationTarget = await page.evaluate(() => {
    const node = document.querySelector('[data-screen="station"] .sx-fac-node[data-fac]');
    return node && node.getAttribute('data-fac');
  });
  assert.ok(relationTarget, 'the selected station authority should expose consequential faction links');
  await domClick(page, `[data-screen="station"] .sx-fac-node[data-fac="${relationTarget}"]`);
  await page.waitForFunction((factionId) => {
    const active = document.querySelector('[data-screen="station"] .sx-fac-row.is-active');
    return !!(active && active.getAttribute('data-fac') === factionId);
  }, relationTarget, { timeout: DOCK_TIMEOUT_MS });

  stage = 'Bar to Jobs contract';
  await clickAndExpectNav(page, '[data-screen="station"] .sx-tile[data-nav="bar"]', 'bar');
  const leadId = await page.evaluate(() => {
    const lead = document.querySelector('[data-screen="station"] [data-inspect]');
    return lead && lead.getAttribute('data-inspect');
  });
  assert.ok(leadId, 'the contact table should expose at least one inspectable live contract lead');
  await domClick(page, `[data-screen="station"] [data-inspect="${leadId}"]`);
  await waitForNav(page, 'contracts', 'Bar lead inspection');
  await page.waitForFunction((missionId) => {
    const active = document.querySelector('[data-screen="station"] .sx-ct-row.is-active');
    return !!(active && active.getAttribute('data-mid') === missionId);
  }, leadId, { timeout: DOCK_TIMEOUT_MS });

  // ---- departure check: not-ready launch must surface the risks, never strand the player ----
  stage = 'low-fuel departure and undock save';
  // Drain and press in one turn: an update from the simulation between the two could refill the tank.
  await page.evaluate(() => {
    const f = window.SF.state.fuel;
    if (f && f.max) f.current = Math.max(1, Math.round(f.max * 0.08));
    document.querySelector('[data-screen="station"] .sxb-launch[data-act="undock"]').click();
  });
  await page.waitForFunction(() => !!document.querySelector('.sx-pop--dep'), null, { timeout: DOCK_TIMEOUT_MS });
  const gate = await page.evaluate(() => ({
    docked: window.SF.state.ui.docked,
    status: (document.querySelector('.sx-pop--dep .sx-pop__head em') || {}).textContent || '',
    chips: [...document.querySelectorAll('.sx-pop--dep .sx-depchip')].map((c) => ({
      text: (c.textContent || '').replace(/\s+/g, ' ').trim(),
      tag: c.tagName,
    })),
    launch: !!document.querySelector('.sx-pop--dep [data-pop-launch]'),
  }));
  assert.equal(gate.docked, true, 'a not-ready launch must NOT undock — it must surface the Departure Check first');
  assert.match(gate.status.trim(), /^(CHECK|RISK)$/, 'Departure Check should report CHECK or RISK, got: ' + gate.status);
  assert.ok(gate.chips.length >= 3, 'Departure Check should list route/track, hold and fuel: ' + JSON.stringify(gate.chips));
  assert.ok(gate.chips.some((c) => c.tag === 'BUTTON' && /fuel/i.test(c.text)),
    'the low-fuel risk should be a button that jumps to the fix: ' + JSON.stringify(gate.chips));
  assert.equal(gate.launch, true, 'Departure Check must still allow "Launch Anyway"');

  // The forced undock checkpoint must reach the campaign file host.
  const checkpoint = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/__spaceface_saves' && response.request().method() === 'POST'
      && url.searchParams.get('op') === '"write"' && url.searchParams.get('kind') === '"campaign"';
  }, { timeout: START_TIMEOUT_MS });
  await domClick(page, '.sx-pop--dep [data-pop-launch]');
  await page.waitForFunction(() => window.SF.state.ui.docked === false, null, { timeout: 30000 });
  const response = await checkpoint;
  assert.ok(response.ok(), 'the undock checkpoint must reach the campaign store, HTTP ' + response.status());
  assert.deepEqual(issues.errorIssues(), [],
    'station dock probe should not record page errors');
  console.log('Station command dock OK: New Game -> dock -> 4 places (pointer + keyboard) -> first-dock handoff -> Departure Check -> undock');
  console.log('Dock target:', dockTarget.stationId);
} catch (err) {
  if (err !== PROBE_COMPLETE) {
    if (typeof issues !== 'undefined' && issues) console.error('Captured page issues during run:', issues.issues);
    if (err.name === 'TimeoutError') throw new Error(`Station check timed out during ${stage}`, { cause: err });
    throw err;
  }
} finally {
  if (browser) await browser.close();
  if (server && server.kill) server.kill();
  try { rmSync(PLAYER_STORE_DIR, { recursive: true, force: true }); } catch (_) {}
}

// ---- helpers ----
function readLayout() {
  const pick = (el) => {
    if (!el) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      tag: el.tagName, cls: el.className, id: el.id,
      display: cs.display, visibility: cs.visibility, opacity: cs.opacity,
      hidden: !!el.hidden, rect: { x: r.x, y: r.y, w: r.width, h: r.height },
      gridArea: cs.gridArea, position: cs.position, overflow: cs.overflow,
    };
  };
  const screen = document.querySelector('[data-screen="station"]');
  const panel = document.querySelector('[data-screen="station"] #sx-panel');
  const app = document.querySelector('[data-screen="station"] .sx-app');
  const rootEl = panel ? panel.closest('.k-screen') : null;
  return {
    url: location.href,
    viewport: { w: innerWidth, h: innerHeight },
    screen: pick(screen), rootEl: pick(rootEl), app: pick(app), panel: pick(panel),
    appChildren: app ? [...app.children].map((c) => pick(c)) : null,
    screenParent: screen ? pick(screen.parentElement) : null,
    cs: app ? { display: getComputedStyle(app).display, gridTemplateRows: getComputedStyle(app).gridTemplateRows, height: getComputedStyle(app).height } : null,
    sheets: ['sx-fh-tokens', 'sx-fh-css', 'sx-station-css', 'sx-station-orbital-css'].map((id) => {
      const l = document.getElementById(id);
      let rules = -1;
      try { rules = l && l.sheet ? l.sheet.cssRules.length : -1; } catch (e) { rules = 'err'; }
      return { id, present: !!l, ready: !!(l && l.sheet), rules };
    }),
    vitals: [...document.querySelectorAll('[data-screen="station"] .sxb-vital')].map((v) => {
      const head = v.querySelector('.sxb-vital__head');
      const track = v.querySelector('.sxb-vital__track');
      const value = v.querySelector('.sxb-vital__value');
      return {
        kind: v.className,
        vitalW: v.getBoundingClientRect().width,
        headW: head ? head.getBoundingClientRect().width : 0,
        headMin: head ? getComputedStyle(head).minWidth : '',
        trackW: track ? track.getBoundingClientRect().width : 0,
        valueW: value ? value.getBoundingClientRect().width : 0,
      };
    }),
  };
}

async function domClick(page, selector) {
  const ok = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    el.click();
    return true;
  }, selector);
  assert.equal(ok, true, 'probe should be able to click: ' + selector);
}

async function clickAndExpectNav(page, selector, expected) {
  await domClick(page, selector);
  await waitForNav(page, expected, 'click ' + selector);
}

// Industry and Factions are not on the rail. This opens them the way a station link does
// (`station:navigate`); it does not prove a player has a link to either.
async function openRoom(page, destination, content) {
  await page.evaluate((id) => window.SF.bus.emit('station:navigate', { destination: id }), destination);
  await page.waitForSelector(`[data-screen="station"] .sx-app[data-operation="${destination}"] ${content}`,
    { state: 'attached', timeout: DOCK_TIMEOUT_MS });
}

async function focusNav(page, navId) {
  const ok = await page.evaluate((wanted) => {
    const tab = document.querySelector(`[data-screen="station"] .sx-dock [data-nav="${wanted}"]`);
    if (!tab) return false;
    tab.focus();
    return document.activeElement === tab;
  }, navId);
  assert.equal(ok, true, 'probe should be able to focus destination: ' + navId);
}

async function pressAndExpectNav(page, key, expected) {
  await page.keyboard.press(key === ' ' ? 'Space' : key);
  await waitForNav(page, expected, 'key ' + key);
}

async function waitForNav(page, expected, source) {
  await page.waitForFunction((wanted) => {
    const snap = window.dockSnapshot ? window.dockSnapshot() : null;
    return !!(snap && snap.activeNav === wanted && snap.selectedCount === 1 && snap.tabbableCount === 1);
  }, expected, { timeout: DOCK_TIMEOUT_MS }).catch(async (err) => {
    const snap = await page.evaluate(() => window.dockSnapshot());
    throw new Error(`Command dock ${source} did not select ${expected}: ${err.message}\n${JSON.stringify(snap, null, 2)}`);
  });
}

async function waitForVisible(page, selector, timeoutMs, label) {
  await page.waitForFunction((sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 20 && r.height > 10;
  }, selector, { timeout: timeoutMs }).catch((err) => {
    throw new Error('Timed out waiting for ' + label + ': ' + err.message);
  });
}

async function startFreshServer() {
  const port = await findFreePort(8150);
  const url = `http://127.0.0.1:${port}/`;
  const child = spawnProbeServer(port);
  await waitForReachable(url, child);
  return { baseUrl: url, kill: () => child.kill() };
}

function spawnProbeServer(port) {
  const child = spawn(process.execPath, ['server.js', String(port)], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    env: { ...process.env, SPACEFACE_PLAYER_STORE_DIR: PLAYER_STORE_DIR },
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
  throw new Error('No free local port found for the station dock runtime check');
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
