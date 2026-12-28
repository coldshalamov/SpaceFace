// A first visit opens setup directly. A saved game adds a chooser and confirmation.
//
//   await pressNewGame(page);                      // Playwright page
//   await pressTitleAction(page, 'circuits');      // a lab verb (hidden on a player's title)

/** Practice and test modes: kept off a player's title (dev switch `?titleLab=1` shows them), still in the
 *  DOM with their own click handlers, so tooling reaches them through the same button. */
const LAB_ACTIONS = new Set(['swarmSetup', 'crucible', 'archive', 'circuits', 'sandbox']);

// Executed in the browser by the keyboard route. Keep this function self-contained.
export function readTitleFlight({ swarm, from, moving, backing }) {
  const failure = document.querySelector('#boot-overlay:not(.hidden) [data-startup-failure="true"]');
  if (failure) return { failed: failure.getAttribute('data-startup-diagnostic') || failure.textContent.trim().slice(0, 300) };
  const state = window.SF?.state;
  // Round one can end between any two observations on a slow runner. Taking the
  // first perk launches round two. A stamped hand is waiting for its receipt.
  if (swarm && state?.run?.ruleset === 'swarm' && state.run.wave === 1 && state.run.phase === 'draft') {
    const hand = document.querySelector('#screens [data-screen="pilotCards"]');
    if (hand?.getClientRects().length && getComputedStyle(hand).visibility === 'visible') {
      if (hand.querySelector('[data-chosen]')) return false;
      return { pick: true };
    }
  }
  const player = state?.entities?.get(state.playerId);
  if (state?.mode !== 'flight' || !player?.alive || !(player.hull > 0)) return false;
  if (document.getElementById('screens')?.getAttribute('aria-hidden') !== 'true') return false;
  const veil = document.getElementById('boot-overlay');
  if (veil && !veil.classList.contains('hidden') && getComputedStyle(veil).display !== 'none') return false;
  // Swarm is combat: a live round with somebody else's ship in it.
  if (swarm && !(state.run?.ruleset === 'swarm' && state.run.phase === 'active'
    && [...state.entities.values()].some((e) => e !== player && e.alive && e.type === 'ship'))) return false;
  const { x, z } = player.pos;
  const simTime = state.simTime;
  if (!moving) return !from || simTime > from.simTime + 1 ? { simTime, x, z } : false;
  const dz = state.input?.moveZ || 0;
  const throttle = state.input?.throttle || 0;
  const distance = Math.hypot(x - from.x, z - from.z);
  if (backing) {
    return Math.min(dz, throttle) < -0.05 && distance > 32
      ? { simTime, x, z, stop: { x: from.x, z: from.z, distance } } : false;
  }
  if (Math.max(dz, throttle) <= 0.05) return false;
  // A held W can reach the gatehouse wall while a slow browser presents the
  // first perk. Reverse once, then require W to actually drive back toward
  // the stop. A key alone, a stationary ship or residual reverse drift fails.
  if (from.stop) return Math.hypot(x - from.stop.x, z - from.stop.z) < from.stop.distance - 1;
  if (distance > 1) return true;
  if (swarm && simTime > from.simTime + 2 && dz > 0.05) return { backAway: true, simTime, x, z };
  return false;
}

// The first Swarm break has no Later button. Only click a live hand, never its
// stamped receipt or a card illustration elsewhere on the screen.
export async function takeFirstSwarmPerk(page, deadline) {
  const hand = page.locator('#screens [data-screen="pilotCards"]:visible');
  const card = hand.locator('button.pc__card[data-index="0"]:not([data-chosen])');
  if (!await card.count()) throw new Error('pilotCards opened without a first perk');
  const timeout = deadline - Date.now();
  if (timeout <= 0) throw new Error('Flight wait expired during the first Swarm draft');
  await card.click({ timeout });
}

/** Press a title action by its data-action hook. A hidden lab verb is pressed through its own handler. */
export async function pressTitleAction(page, action, { timeout = 60000 } = {}) {
  const sel = `[data-screen="mainMenu"] [data-action="${action}"]`;
  const button = page.locator(sel).first();
  if (LAB_ACTIONS.has(action) && !(await button.isVisible().catch(() => false))) {
    await page.waitForSelector(sel, { state: 'attached', timeout });
    await button.evaluate((b) => b.click());
    return;
  }
  await button.click({ timeout });
}

/**
 * Press New Game and wait for the New Game screen. With a save on disk the title asks "Start a new game?"
 * first; this answers it (the same press a player makes), so a script runs the same in both states.
 */
export async function pressNewGame(page, { timeout = 60000 } = {}) {
  await pressTitleAction(page, 'newGame', { timeout });
  const choices = '#sf-confirm-root.sf-confirm--in .sf-confirm__keys--choices';
  await page.waitForSelector(`.sf-ng-launch:visible, ${choices}`, { state: 'visible', timeout });
  if (await page.locator(choices).isVisible()) {
    await page.locator(choices).getByRole('button', { name: 'New adventure', exact: true }).click({ timeout });
  }
  const confirmOk = '#sf-confirm-root.sf-confirm--in .sf-confirm__ok';
  // The setup is found by its Launch button (newGame.js keeps .sf-ng-launch as its stable hook). Waits go
  // through page.waitForSelector, which the probes route through timer polling: menus are event-rendered,
  // so a native locator wait (rAF-polled) can starve while the screen sits idle.
  await page.waitForSelector(`.sf-ng-launch:visible, ${confirmOk}`, { state: 'visible', timeout });
  const ask = page.locator(confirmOk).first();
  if (await ask.isVisible().catch(() => false)) await ask.click({ timeout });
  await page.waitForSelector('.sf-ng-launch', { state: 'visible', timeout });
}
