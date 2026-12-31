#!/usr/bin/env node
// Accept one job, buy its cargo and fly toward its buyer. Only the returning-pilot
// profile, first dock and offer are fixtures. The worker owns all mission and cargo state.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { collectPageIssues, summarizeIssues } from './lib/browser-issues.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { seedSettings } from './lib/probeSaves.mjs';
import { finalizeVisualProbeResources } from './lib/visualProbeCleanup.mjs';
import { launchVisualBrowser, openVisualFlight } from './lib/visualProbeFlight.mjs';
import { acquireVisualProbeServer } from './lib/visualProbeServer.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const WAIT = { timeout: 30_000 };
const STATION = '[data-screen="station"]';
const log = step => console.error('[mission-cargo]', step);

export const cargoProfile = {
  version: 1,
  settings: { completedFirstHour: true, accessibility: { firstLightOffered: true, firstLightChoice: 'kept' } },
};

// Both Helios and Coalition list provisions, and the starter ship can buy one without a grant.
export const cargoOffer = {
  id: 'cargo_loading_probe_bulk_trade', type: 'bulk_trade',
  stationId: 'station_helios', factionId: 'faction_scn',
  destStationId: 'station_coalition', destSectorId: 'sector_helios_prime',
  title: 'Supply Coalition HQ', reward_cr: 300, time_limit_s: 900, collateral_cr: 0, riskTier: 0,
  params: { cmdtyId: 'cmdty_food', qty: 1, fValue: 1, taskTime: 30, cargoValue: 63 },
};

export function missionCourse(wp) {
  return { type: 'waypoint', waypointKind: 'mission', missionId: wp.missionId,
    pos: wp.pos, label: wp.label, targetEntityId: wp.targetEntityId, stable: wp.stable, autopilot: true };
}

async function openRoom(page, room, content) {
  const app = `${STATION} .sx-app[data-operation="${room}"]`;
  if (!await page.locator(app).isVisible()) {
    // A returning pilot arrives in the concourse. The rail is mounted but
    // hidden there. Let Playwright resolve the visible door at click time.
    await page.locator(`${STATION} :is([data-cc-door="${room}"], .sx-dock [data-nav="${room}"]):visible`).click(WAIT);
  }
  // The app uses display: contents. The room is ready when its row has a box.
  const target = `${app} ${content}`;
  await page.waitForSelector(target, { state: 'visible', ...WAIT });
  return page.locator(target);
}

async function runCargoProbe() {
  const { chromium } = await loadPlaywright();
  const server = await acquireVisualProbeServer({
    root: ROOT, seedDrawer: drawer => seedSettings(drawer, { ...cargoProfile, updatedAt: new Date().toISOString() }),
  });
  let browser, page, issues;
  try {
    browser = await launchVisualBrowser(chromium);
    page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    issues = collectPageIssues(page);
    await openVisualFlight(page, server.baseUrl, { log });
    const { id, stationId, destStationId, params: { cmdtyId } } = cargoOffer;
    log('dock returning pilot');
    await page.waitForFunction(() => {
      const ob = window.SF.state.onboarding;
      return ob?.finished === true && !ob.active;
    }, null, WAIT);
    await page.evaluate(stationId => window.SF.bus.emit('dock:docked', { stationId }), stationId);
    await page.waitForFunction(id => {
      const state = window.SF.state;
      return state.ui.docked && state.ui.dockedStationId === id && !!state.economy?.markets?.[id];
    }, stationId, WAIT);

    log('post offer on the worker');
    const posted = await page.evaluate(offer =>
      window.SF.laneRpc('missionsCall', { method: 'postBoardOffer', offer }), cargoOffer);
    assert.ok(posted?.ok && posted.result?.ok && posted.result.result?.ok
      && posted.result.result.offerId === id, JSON.stringify(posted));
    await page.waitForFunction(({ stationId, id }) =>
      window.SF.state.missions.boards[stationId]?.slots.some(row => row.id === id), cargoOffer, WAIT);
    const offer = await openRoom(page, 'contracts', `.sx-ct-row[data-mid="${id}"]`);
    await offer.click(WAIT);
    log('hold Accept and bind route');
    // A click alone cannot commit. The longest authored hold is 720 ms.
    await page.locator(`${STATION} .sx-dossier [data-accept="${id}"]`).click({ delay: 900, ...WAIT });
    const tracked = await page.waitForFunction(({ id, destStationId }) => {
      const { missions, ui, nav } = window.SF.state;
      const active = missions.active.find(m => m.sourceOfferId === id && m.status === 'active');
      return active && active.id === ui.trackedMissionId && nav.waypoint?.missionId === active.id
        && nav.waypoint.stationId === destStationId && active.id;
    }, cargoOffer, WAIT);

    log('buy the tracked commodity');
    const row = await openRoom(page, 'market', `.sx-mkt-row[data-cmdty="${cmdtyId}"].is-tracked`);
    await row.click(WAIT);
    const guidance = state => page.locator(`${STATION} .sx-mkt-tracked[data-tracked-state="${state}"]`);
    const missing = guidance('missing');
    await missing.waitFor({ state: 'visible', ...WAIT });
    assert.match(await missing.innerText(), /tracked contract.*load\s+1\s*units?.*before undocking/is);
    const buy = page.locator(`${STATION} .sx-trade__go[data-mode="buy"][data-go]`);
    assert.match((await buy.innerText()).trim(), /^buy\s+1\b/i);
    const credits = await page.evaluate(() => window.SF.state.player.credits);
    await buy.click(WAIT);
    await page.waitForFunction(({ cmdtyId, credits }) => {
      const { player } = window.SF.state;
      return player.cargo.items[cmdtyId] === 1 && player.credits < credits;
    }, { cmdtyId, credits }, WAIT);
    const aboard = guidance('aboard');
    await aboard.waitFor({ state: 'visible', ...WAIT });
    assert.match(await aboard.innerText(), /cargo is aboard.*undock.*follow nav/is);
    const checkRoute = async () => {
      const status = await page.evaluate(({ tracked, cmdtyId }) => {
        const { missions, ui, nav, player } = window.SF.state;
        const mission = missions.active.find(m => m.id === tracked && m.status === 'active');
        return { tracked: ui.trackedMissionId, waypoint: nav.waypoint?.missionId,
          destination: nav.waypoint?.stationId, sold: mission?.objectiveProgress, aboard: player.cargo.items[cmdtyId] };
      }, { tracked, cmdtyId });
      assert.deepEqual(status, { tracked, waypoint: tracked, destination: destStationId, sold: 0, aboard: 1 });
    };
    await checkRoute();

    log('undock and check the visible destination');
    await page.locator(`${STATION} .sxb-launch[data-act="undock"]`).click(WAIT);
    const confirm = page.locator(`${STATION} .sx-pop--dep:not([hidden]) [data-pop-launch]`);
    if (await confirm.isVisible()) await confirm.click(WAIT);
    const waypoint = await page.waitForFunction(tracked => {
      const state = window.SF.state;
      const wp = state.nav?.waypoint;
      if (state.mode !== 'flight' || state.ui.docked || wp?.missionId !== tracked || !wp.pos) return false;
      const tracker = document.querySelector('.sf-mission-tracker');
      const line = tracker?.innerText || '';
      const marker = document.querySelector('.sf-objarrow:not(.sf-target-edge)[role="img"]');
      // A named station uses the world diamond or edge chevron as its bearing.
      return tracker?.getBoundingClientRect().width > 20 && /sell/i.test(line) && line.includes(wp.label)
        && /\d+(?:[.,]\d+)?\s*k?m\b/i.test(line) && marker?.getClientRects().length
        && marker.title === wp.label && /sf-objarrow--(?:onscreen|edge)/.test(marker.className) && wp;
    }, tracked, WAIT);
    await checkRoute();
    log('fly the same waypoint and verify closing ETA');
    const setAt = await page.evaluate(course => {
      window.SF.bus.emit('ui:setCourse', course);
      return window.SF.state.simTime;
    }, missionCourse(waypoint));
    // Thirty seconds of flight, not of a slow runner's clock.
    const closing = await page.waitForFunction(setAt => {
      const { nav, simTime } = window.SF.state;
      const text = document.querySelector('.sf-mission-tracker')?.innerText || '';
      const eta = !!nav.autopilot?.active && /ETA\s*\d/i.test(text);
      return (eta || simTime - setAt > 30) && { eta, autopilot: !!nav.autopilot?.active, flown: simTime - setAt, text };
    }, setAt, { timeout: 120_000 });
    assert.ok(closing.eta, `the tracker must show a closing ETA within 30 s of flight: ${JSON.stringify(closing)}`);
    await checkRoute();
    // The loader calls off a hull's package when that ship leaves the scene mid-download.
    const calledOff = issue => /^Request failed \S+\/render-packages\/[^/]+\/render\.glb: net::ERR_ABORTED$/.test(issue.text);
    assert.deepEqual(issues.errorIssues().filter(issue => !calledOff(issue)), []);
    console.log('Mission cargo loading passed. The purchase, hold, sell objective and course agree after undocking.');
  } catch (error) {
    const context = await page?.evaluate(() => {
      const state = window.SF?.state;
      return { mode: state?.mode, dock: state?.ui?.dockedStationId, tracked: state?.ui?.trackedMissionId,
        room: document.querySelector('[data-screen="station"] .sx-app')?.dataset.operation,
        tutorial: state?.onboarding?.active, waypoint: state?.nav?.waypoint?.label,
        simTime: state?.simTime, autopilot: state?.nav?.autopilot?.active,
        tracker: document.querySelector('.sf-mission-tracker')?.innerText?.slice(0, 180) };
    }).catch(() => null);
    console.error('[mission-cargo]', context, summarizeIssues(issues?.errorIssues().slice(-3) || []));
    throw error;
  } finally {
    await finalizeVisualProbeResources({ browser, server });
  }
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] || '')).href) await runCargoProbe();
