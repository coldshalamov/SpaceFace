// The hub hides the rail, and first dock can go straight to Jobs. Use the
// visible control on the active surface, only after the worker names our berth.
export async function openStationDestination(page, stationId, destination, timeout) {
  // Polling can finish on the page after the host has already timed out.
  // Keep it read-only. Only an acknowledged, visible door may receive a click.
  const door = await page.waitForFunction(({ stationId, destination }) => {
    const sf = window.SF;
    const ui = sf?.state?.ui;
    if (!ui?.docked || ui.dockedStationId !== stationId || sf.ctx.screenManager.top() !== 'station') return false;
    const app = document.querySelector('[data-screen="station"] .sx-app');
    const operation = app?.dataset.operation;
    if (!operation) return false;
    const selector = operation === 'concourse'
      ? `[data-cc-door="${destination}"]` : `.sx-dock [data-nav="${destination}"]`;
    const button = app.querySelector(selector);
    if (!button || button.disabled || button.closest('[inert], [aria-hidden="true"]')) return false;
    const box = button.getBoundingClientRect();
    if (box.width <= 20 || box.height <= 10 || getComputedStyle(button).visibility !== 'visible') return false;
    return button;
  }, { stationId, destination }, { timeout, polling: 250 });
  try {
    await door.asElement().click({ timeout });
  } finally {
    await door.dispose();
  }
}

// Both the blocked and the ready offer must exist on the accepting worker.
export async function postBarBounty(page, ready, timeout) {
  const offer = {
    stationId: 'station_coalition', type: 'bounty_hunt', factionId: 'faction_scn',
    destSectorId: 'sector_ceres', time_limit_s: 900,
    id: ready ? 'bar_probe_ready_bounty' : 'bar_probe_bounty',
    title: ready ? 'Ready Bar Bounty' : 'Probe Bounty',
    reward_cr: ready ? 1500 : 1200, collateral_cr: ready ? 0 : 500,
    riskTier: ready ? 0 : 1, distance: 800,
    params: { targetName: ready ? 'Ready Probe Target' : 'Probe Target' },
  };
  const reply = await page.evaluate(offer => window.SF.laneRpc('missionsCall', { method: 'postBoardOffer', offer }), offer);
  const posted = reply?.result?.result;
  if (!reply?.ok || !reply.result?.ok || !posted?.ok || posted.offerId !== offer.id) {
    throw new Error(`Bar board rejected ${offer.id}: ${JSON.stringify(reply)?.slice(0, 300)}`);
  }
  await page.waitForFunction(({ stationId, id }) =>
    window.SF.state.missions.boards[stationId]?.slots?.[0]?.id === id, offer, { timeout, polling: 250 });
}
