export function adventureDeferredStockShellClear(state, entry = null) {
  const render = state?.render;
  if (state?.mode !== 'flight' || render?.sectorShellAdmission === true
      || render?.openingGraphPublicationFrozen === true) return false;
  if (entry?.enterSerial != null && state.world?.enterSerial !== entry.enterSerial) return false;
  if (entry?.sectorId && state.world?.currentSectorId !== entry.sectorId) return false;
  return true;
}

export function adventureOpeningDeferredStockReady(state, now, settleMs = 2000, entry = null) {
  const firstPaint = state?.render?.firstPlayableFrameAt;
  return adventureDeferredStockShellClear(state, entry)
    && Number.isFinite(firstPaint)
    && now >= firstPaint + settleMs;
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
