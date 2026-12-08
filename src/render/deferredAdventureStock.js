import { getLoadSession } from '../core/loadSession.js';

export function adventureDeferredStockShellClear(state, entry = null) {
  const render = state?.render;
  if (state?.mode !== 'flight' || getLoadSession(render)?.holds.sectorShellAdmission === true
      || getLoadSession(render)?.holds.graphPublicationFrozen === true || getLoadSession(render)?.veil.holdsSim === true) return false;
  if (entry?.enterSerial != null && state.world?.enterSerial !== entry.enterSerial) return false;
  if (entry?.sectorId && state.world?.currentSectorId !== entry.sectorId) return false;
  return true;
}

export function adventureOpeningDeferredStockReady(state, now, settleMs = 2000, entry = null) {
  const firstPaint = getLoadSession(state)?.paint.firstPlayableFrameAt;
  if (!adventureDeferredStockShellClear(state, entry) || !Number.isFinite(firstPaint)
      || now < firstPaint + settleMs) return false;
  const keys = state?.input?.keys;
  const helmDown = keys && typeof keys === 'object' && Object.values(keys).some((down) => down === true);
  const render = state.render;
  const activitySeq = Number(state?.input?._activitySeq);
  if (Number.isFinite(activitySeq)) {
    if (!Number.isFinite(render.adventureOpeningHelmActivityBase)) {
      render.adventureOpeningHelmActivityBase = activitySeq;
    } else if (activitySeq > render.adventureOpeningHelmActivityBase
        && !Number.isFinite(render.adventureOpeningFirstHelmInputAt)) {
      render.adventureOpeningFirstHelmInputAt = now;
    }
  }
  if (helmDown && !Number.isFinite(render.adventureOpeningFirstHelmInputAt)) {
    render.adventureOpeningFirstHelmInputAt = now;
  }
  if (Number.isFinite(render.adventureOpeningFirstHelmInputAt)
      && now >= render.adventureOpeningFirstHelmInputAt + 600) return true;
  // A pilot who does not touch the helm still gets the stock after a bounded control window;
  // before that, optional hull preparation must not starve the first accepted thrust. The
  // window starts at reveal, not first paint: input cannot reach a ship still behind the veil.
  const controlWindowStart = Number.isFinite(getLoadSession(render).veil.liftAt) ? getLoadSession(render).veil.liftAt : firstPaint;
  return now >= controlWindowStart + Math.max(settleMs, 8000);
}

export function adventureOpeningControlWindowHoldsStreaming(state, now) {
  const render = state?.render;
  if (state?.run?.kind !== 'adventure' || render?.adventureOpeningControlWindow !== true) return false;
  // The window protects revealed control; before the exact picture exists the opening
  // cooks still need the mesh lane, or this hold would wait on a paint it is blocking.
  if (!Number.isFinite(getLoadSession(render).paint.firstPlayableFrameAt)) return false;
  if (!adventureOpeningDeferredStockReady(state, now, 0)) return true;
  // One-shot: later gate arrivals reuse the ordinary first-flight residency policy rather
  // than reopening the New Game control window.
  render.adventureOpeningControlWindow = false;
  return false;
}

export function adventureJumpDeferredStockReady(state, entry) {
  return adventureDeferredStockShellClear(state, entry);
}

export async function waitForAdventureDeferredStockOpen(isReady, yieldToBrowser, {
  isActive = () => true,
  waitMs = 30000,
  pollMs = 50,
  now = () => performance.now(), // one-clock: load-wait deadline, not animation
} = {}) {
  const deadline = now() + waitMs;
  while (isActive() && now() < deadline && !isReady()) {
    await yieldToBrowser();
    if (isReady() || !isActive()) break;
    // These gates are time/input based, not frame-exact. A task-yield poll is a spin loop
    // here: it owns the first-control lane while waiting for the very input it gates on.
    await new Promise((resolve) => setTimeout(resolve, Math.max(1, Number(pollMs) || 1)));
  }
  return isActive() && isReady();
}
