// The two visual probes sample the same Adventure through the shipped title door.
import { existsSync } from 'node:fs';
import { installCspSafePlaywrightPolling, installFrameKeepalive } from './playwrightCspPolling.mjs';
import { pressNewGame } from './titleRoute.mjs';

export async function launchVisualBrowser(chromium) {
  const executablePath = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].find(existsSync);
  if (executablePath) {
    try { return await chromium.launch({ headless: true, executablePath }); }
    catch (error) { console.warn('System browser failed, using bundled Chromium', error.message); }
  }
  return chromium.launch({ headless: true });
}

export function readVisualFlight() {
  const state = window.SF?.state;
  const render = state?.render;
  const session = render?.loadSession;
  const player = state?.entities?.get(state.playerId);
  const failure = document.querySelector('#boot-overlay:not(.hidden) [data-startup-failure="true"]');
  if (failure) return { failed: failure.getAttribute('data-startup-diagnostic') || 'Startup failed' };
  const veil = document.getElementById('boot-overlay');
  if (veil && !veil.classList.contains('hidden') && getComputedStyle(veil).display !== 'none') return false;
  if (state?.mode !== 'flight' || !player?.alive || !(player.hull > 0)
    || !(player.mesh || player.view?.root) || !(render?.worldSubmittedFrames > 0)
    || !(session?.paint?.firstPlayableFrameAt > 0) || session.veil?.holdsSim === true
    || document.getElementById('screens')?.getAttribute('aria-hidden') !== 'true') return false;
  return { frame: render.worldSubmittedFrames, tick: state.tick, playerId: state.playerId };
}

export async function openVisualFlight(page, baseUrl, { bootTimeout = 90_000, flightTimeout = 180_000, log, onLaunch }) {
  installCspSafePlaywrightPolling(page);
  await installFrameKeepalive(page);
  await page.addInitScript(() => sessionStorage.setItem('sf.cinematicSeen', '1'));
  log('title');
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: bootTimeout });
  await pressNewGame(page, { timeout: bootTimeout });
  // The real input can be under the collapsed options section. Its input event updates
  // the same embark preview as typing, including on the narrow layout.
  await page.locator('#sf-ng-seed').evaluate(input => {
    input.value = '47';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  log('launch');
  onLaunch?.();
  await page.locator('.sf-ng-launch').click({ timeout: bootTimeout });
  const flight = await page.waitForFunction(readVisualFlight, null, { timeout: flightTimeout });
  if (flight.failed) throw new Error(flight.failed);
  log(`playable at frame ${flight.frame}, tick ${flight.tick}`);
  return flight;
}
