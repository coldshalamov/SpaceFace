// A first visit opens setup directly. A saved game adds a chooser and confirmation.
//
//   await pressNewGame(page);                      // Playwright page
//   await pressTitleAction(page, 'circuits');      // a lab verb (hidden on a player's title)

/** Practice and test modes: kept off a player's title (dev switch `?titleLab=1` shows them), still in the
 *  DOM with their own click handlers, so tooling reaches them through the same button. */
const LAB_ACTIONS = new Set(['swarmSetup', 'crucible', 'archive', 'circuits', 'sandbox']);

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
