export function adventureDeferredStockShellClear(state, entry = null) {
  const render = state?.render;
  if (state?.mode !== 'flight' || render?.sectorShellAdmission === true
      || render?.openingGraphPublicationFrozen === true || render?.flightVeilHoldsSim === true) return false;
  if (entry?.enterSerial != null && state.world?.enterSerial !== entry.enterSerial) return false;
  if (entry?.sectorId && state.world?.currentSectorId !== entry.sectorId) return false;
  return true;
}

export function adventureOpeningDeferredStockReady(state, now, settleMs = 2000, entry = null) {
  const firstPaint = state?.render?.firstPlayableFrameAt;
  if (!adventureDeferredStockShellClear(state, entry) || !Number.isFinite(firstPaint)
      || now < firstPaint + settleMs) return false;
  const keys = state?.input?.keys;
  const helmDown = keys && typeof keys === 'object' && Object.values(keys).some((down) => down === true);
  const render = state.render;
  if (helmDown && !Number.isFinite(render.adventureOpeningFirstHelmInputAt)) {
    render.adventureOpeningFirstHelmInputAt = now;
  }
  if (Number.isFinite(render.adventureOpeningFirstHelmInputAt)
      && now >= render.adventureOpeningFirstHelmInputAt + 600) return true;
  // A pilot who does not touch the helm still gets the stock after a bounded control window;
  // before that, optional hull preparation must not starve the first accepted thrust.
  return now >= firstPaint + Math.max(settleMs, 8000);
}

export function adventureJumpDeferredStockReady(state, entry) {
  return adventureDeferredStockShellClear(state, entry);
}

export async function waitForAdventureDeferredStockOpen(isReady, yieldToBrowser, {
  isActive = () => true,
  waitMs = 30000,
  now = () => performance.now(), // one-clock: load-wait deadline, not animation
} = {}) {
  const deadline = now() + waitMs;
  while (isActive() && now() < deadline && !isReady()) await yieldToBrowser();
  return isActive() && isReady();
}
