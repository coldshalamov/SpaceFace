// Time-budgeted GPU/CPU admission slices.
//
// Count budgets ("2 builds per frame") hide 1–2 orders of magnitude of cost: a procedural rock
// and a station merge-upload are both "one item". The drain always completes at least one item
// so work makes progress, then spills the rest once the target milliseconds are spent.

import { pacedFrameSpend, PACED_FRAME_BUDGET_MS } from './decodeTaskBudget.js';

export const ADMISSION_SLICE_TARGET_MS = 6;
export const ADMISSION_SLICE_HARD_MS = 12;
export const ADMISSION_SLICE_MIN_ITEMS = 1;

export function normalizeAdmissionSliceOptions(options = {}) {
  const targetMs = Number.isFinite(Number(options.targetMs))
    ? Math.max(0, Number(options.targetMs))
    : ADMISSION_SLICE_TARGET_MS;
  const hardMs = Number.isFinite(Number(options.hardMs))
    ? Math.max(targetMs, Number(options.hardMs))
    : Math.max(targetMs, ADMISSION_SLICE_HARD_MS);
  const minItems = Number.isFinite(Number(options.minItems))
    ? Math.max(0, Math.floor(Number(options.minItems)))
    : ADMISSION_SLICE_MIN_ITEMS;
  return { targetMs, hardMs, minItems };
}

/**
 * Whether another admission item may start on this turn.
 * Loading-mode Infinity budgets skip the clock entirely. `usePacedLedger` opts
 * the continue-check into the shared paced ledger — a frame whose paced budget
 * is already spent (compiles, residency slices, despawn drains) doesn't also get
 * this slicer's whole private wallet. Checked after minItems so nothing starves.
 */
export function shouldContinueAdmissionSlice(options = {}) {
  if (options.unlimited === true || options.buildBudget === Infinity) return true;
  const { targetMs, minItems } = normalizeAdmissionSliceOptions(options);
  const itemsDone = Math.max(0, Math.floor(Number(options.itemsDone) || 0));
  if (itemsDone < minItems) return true;
  if (options.usePacedLedger === true && pacedFrameSpend() >= PACED_FRAME_BUDGET_MS) return false;
  const startedAtMs = Number(options.startedAtMs);
  const nowMs = Number(options.nowMs);
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(nowMs)) return itemsDone < minItems;
  return (nowMs - startedAtMs) < targetMs;
}

export const HEAVY_ADMISSION_EVENTUAL_SKIP = 2;

export function shouldStartHeavyAdmission(lastPresentDtMs, lateMs = 22, baselineMs = null) {
  const last = Number(lastPresentDtMs);
  if (!Number.isFinite(last)) return true;
  // "Late" may be relative to this host's own cadence: pass baselineMs (smoothed present dt) and a
  // steady 10-20 fps host stops reading every beat as a spike. lateMs stays the floor.
  const base = Number(baselineMs);
  const threshold = Number.isFinite(base) && base > 0 ? Math.max(lateMs, base * 1.6) : lateMs;
  return last <= threshold;
}

/**
 * Keep late presents from starting another 100ms+ compose. After several
 * skipped beats, start exactly one item so 30 Hz cannot leave ships meshless.
 * Overlays still use the one-frame skip-then-force helper below.
 */
export function shouldStartHeavyAdmissionEventually(
  lastPresentDtMs,
  skippedCount,
  options = {},
) {
  if (shouldStartHeavyAdmission(lastPresentDtMs, options.lateMs, options.baselineMs)) {
    return { start: true, skippedCount: 0 };
  }
  const maxSkip = Number.isFinite(Number(options.maxSkip))
    ? Math.max(1, Math.floor(Number(options.maxSkip)))
    : HEAVY_ADMISSION_EVENTUAL_SKIP;
  const skipped = Math.max(0, Math.floor(Number(skippedCount) || 0));
  if (skipped + 1 >= maxSkip) return { start: true, skippedCount: 0 };
  return { start: false, skippedCount: skipped + 1 };
}

/** Skip one late frame, then force the next so 30 Hz cannot park work forever. */
export function shouldStartWorkAfterLatePresent(lastPresentDtMs, skippedLast, lateMs = 22) {
  if (skippedLast === true) return true;
  return shouldStartHeavyAdmission(lastPresentDtMs, lateMs);
}

/** After a missed vsync, keep last overlay pixels one frame so present can recover. */
export function shouldRedrawAfterLatePresent(lastPresentDtMs, skippedLast, lateMs = 22) {
  return shouldStartWorkAfterLatePresent(lastPresentDtMs, skippedLast, lateMs);
}

export function admissionSliceOverHardLimit(options = {}) {
  const { hardMs } = normalizeAdmissionSliceOptions(options);
  const startedAtMs = Number(options.startedAtMs);
  const nowMs = Number(options.nowMs);
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(nowMs)) return false;
  return (nowMs - startedAtMs) > hardMs;
}
