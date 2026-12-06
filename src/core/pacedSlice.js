// The cross-lane paced-work ledger: one wallet every frame-paced slicer reports its slice spend into,
// keyed on the present boundary. Pure, no imports: the event bus and the title dwell runner read it
// without pulling the render graph (src/render/decodeTaskBudget.js re-exports it for the render callers).
export const PACED_FRAME_BUDGET_MS = 8;

// Cross-lane pace ledger: the frame-paced slicers (compose driver, compile drain) each guard
// only their own budget — a busy frame would otherwise carry the SUM of every slicer's budget
// in paced main-thread JS. Slicers report their measured slice spend here; a slicer that runs
// later in the same frame window can read what the frame has already spent and stand down for
// the frame instead of stacking its budget on top.
//
// The wallet is keyed on the present boundary, not a wall-clock window: an 8ms
// anchor re-mints a fresh wallet per >8ms frame, so the effective budget scaled
// with frame length — worst exactly on the heavy frames the ledger exists for.
// A lazily-armed rAF pump bumps the epoch each displayed frame; spend minted
// under an older epoch is invisible to this frame's readers. Headless hosts
// (no rAF) keep the legacy 8ms wall-clock window — there are no presents to key.
const PACE_FRAME_WINDOW_MS = 8;
const paceNow = (typeof performance !== 'undefined' && typeof performance.now === 'function')
  ? () => performance.now()
  : () => Date.now();
let paceFrameStartedAt = -Infinity;
let paceFrameSpentMs = 0;
let paceFrameEpoch = 0;
let paceSpentEpoch = -1;
let pacePumpArmed = false;
// Last pump fire in wall-clock ms: a hidden/occluded window freezes the epoch
// while paced spend keeps accumulating — beyond this age the wallet re-keys on
// the 8ms window instead of reading permanently over-budget. 250ms sits above
// the worst honest presented frame (a 4fps hitch) so ordinary slow frames keep
// epoch-keyed isolation while a genuinely starved pump still falls back.
let pacePumpFiredAt = 0;
const PACE_EPOCH_STALE_MS = 250;

export function paceEpochNow() {
  // Only a real browser frame loop keys the epoch — headless/test hosts that stub
  // globalThis.requestAnimationFrame (often microtask-driven) would either hang the
  // pump's self-re-arm chain or freeze the epoch and livelock paced drains. No
  // `window` means no presents, so the wall-clock window below is the right key.
  if (typeof window !== 'object' || typeof window.requestAnimationFrame !== 'function') return -1;
  if (!pacePumpArmed) {
    pacePumpArmed = true;
    const pump = () => {
      paceFrameEpoch += 1;
      pacePumpFiredAt = paceNow();
      window.requestAnimationFrame(pump);
    };
    window.requestAnimationFrame(pump);
  }
  if (paceNow() - pacePumpFiredAt > PACE_EPOCH_STALE_MS) return -1;
  return paceFrameEpoch;
}

export function notePacedFrameSpend(ms) {
  const epoch = paceEpochNow();
  if (epoch >= 0) {
    if (paceSpentEpoch !== epoch) {
      paceSpentEpoch = epoch;
      paceFrameSpentMs = 0;
    }
    paceFrameSpentMs += Math.max(0, Number(ms) || 0);
    return;
  }
  const t = paceNow();
  if (t - paceFrameStartedAt >= PACE_FRAME_WINDOW_MS) {
    paceFrameStartedAt = t;
    paceFrameSpentMs = 0;
  }
  paceFrameSpentMs += Math.max(0, Number(ms) || 0);
}

export function pacedFrameSpend() {
  const epoch = paceEpochNow();
  if (epoch >= 0) return paceSpentEpoch === epoch ? paceFrameSpentMs : 0;
  const t = paceNow();
  return (t - paceFrameStartedAt < PACE_FRAME_WINDOW_MS) ? paceFrameSpentMs : 0;
}

// Shared forced-spend wallet: skip-cap lanes (dispose drains, release flush,
// env rebind, drawnCull floor) each carry an independent aging cap, so under a
// sustained storm every cap can trip on the SAME presented frame and stack
// ~25-60 ms of "forced" work. A lane about to run only because its cap fired
// consults this wallet first — over-cap lanes defer a frame (their counter
// stays at cap, so they still force next frame in arrival order). Not a
// strict one-unit serialization: forced units carry real debt.
export const FORCED_FRAME_BUDGET_MS = 14;
let forcedSpentEpoch = -1;
let forcedFrameSpentMs = 0;
let forcedFrameStartedAt = -Infinity;

export function noteForcedFrameSpend(ms) {
  const epoch = paceEpochNow();
  if (epoch >= 0) {
    if (forcedSpentEpoch !== epoch) {
      forcedSpentEpoch = epoch;
      forcedFrameSpentMs = 0;
    }
    forcedFrameSpentMs += Math.max(0, Number(ms) || 0);
    return;
  }
  const t = paceNow();
  if (t - forcedFrameStartedAt >= PACE_FRAME_WINDOW_MS) {
    forcedFrameStartedAt = t;
    forcedFrameSpentMs = 0;
  }
  forcedFrameSpentMs += Math.max(0, Number(ms) || 0);
}

export function forcedFrameSpend() {
  const epoch = paceEpochNow();
  if (epoch >= 0) return forcedSpentEpoch === epoch ? forcedFrameSpentMs : 0;
  const t = paceNow();
  return (t - forcedFrameStartedAt < PACE_FRAME_WINDOW_MS) ? forcedFrameSpentMs : 0;
}
