// Boot-shell presentation pacing. The intro visualizer is a natively decoded, compositor-owned
// movie, but its frames still need GPU and compositor time: the boot GPU cook (shader links,
// uniform-table first use, texture/geometry residency) used to run as unpliced bursts, and a
// 3.1 s long-task storm plus driver-side link saturation froze the movie for seconds (33 of 91
// decoded frames dropped on a real GPU, `waiting` stalls, progress needle jumping 0→60→100).
//
// While the boot overlay is the picture, every cook yield hands a frame back to the compositor
// before the next slice: small main-thread slices, and GL submissions spaced so the video
// decoder and the compositor keep their GPU time. Once the shell is gone the yields are exactly
// what they were — flight-time behavior is untouched.
import { postTaskAtBackgroundPriorityBounded } from './backgroundPost.js';
import { noteLoadTimerExpired } from './loadSession.js';

// Work per compositor frame before handing off. During boot a ~6–7 ms
// slice leaves the rest of every 60 Hz frame to the compositor. When the
// compositor is slow (software GL, contended host) each handoff waits longer, and the budget
// doubles (bounded) so the cook keeps a healthy duty cycle instead of serializing on waits.
const MIN_SLICE_BUDGET_MS = 6;
const MAX_SLICE_BUDGET_MS = 40;
const START_SLICE_BUDGET_MS = 7;
const PRESENT_HANDOFF_BOUND_MS = 100;
const SLOW_HANDOFF_MS = 48;
// World loads run behind the native 24 fps film. Leave a display beat
// for the compositor, progress words and any indivisible last upload.
const WORLD_LOAD_SLICE_MS = 1000 / 24 - 1000 / 60;
let worldHandoff = null;

const clockNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
  ? performance.now()
  : Date.now());

function titleCinematicVisible(doc) {
  const cinematic = doc.getElementById('cinematic-splash');
  return !!cinematic && !cinematic.hidden && cinematic.style?.display !== 'none';
}

/** True while either startup film owns the visible picture and motion is enabled. */
export function bootShellPacingActive() {
  const doc = globalThis.document;
  if (!doc || typeof doc.getElementById !== 'function') return false;
  if (doc.hidden === true) return false; // occluded window: nothing visible to protect
  if (doc.documentElement?.classList?.contains?.('sf-reduce-motion')) return false;
  const overlay = doc.getElementById('boot-overlay');
  const overlayVisible = !!overlay && !overlay.classList.contains('hidden') && overlay.style?.display !== 'none';
  if (!overlayVisible) return titleCinematicVisible(doc);
  // The loading presenter reuses this overlay for world loads (dataset.loadingStage set to a
  // non-boot stage). Compositor pacing exists to hand frames to the boot film and the title
  // cinematic. The world load has its own movie-rate budget below.
  const stage = overlay.dataset?.loadingStage;
  if (stage && !stage.startsWith('boot-')) return titleCinematicVisible(doc);
  return true;
}

/** True while the overlay is up for a world load rather than the boot film: the cooks behind it
 * are duty-cycled by plain task-queue slices instead of compositor frame handoffs. */
export function worldLoadingVeilActive() {
  const doc = globalThis.document;
  if (!doc || typeof doc.getElementById !== 'function') return false;
  if (doc.hidden === true) return false;
  const overlay = doc.getElementById('boot-overlay');
  if (!overlay || overlay.classList.contains('hidden') || overlay.style?.display === 'none') return false;
  const stage = overlay.dataset?.loadingStage;
  return !!stage && !stage.startsWith('boot-');
}

/** Resume in a background task after the compositor asked for a frame (bounded: a starved
 * compositor must never park the cook — the bound keeps slices draining at a degraded cadence,
 * exactly like the starved-rAF unstick in startupGpuResidency's yieldToNextPresent). */
function yieldUntilPresentHandoff() {
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    let frame = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      // Disarm the loser: a timeout win must not leave a queued frame to post a
      // settled background task next frame, and a frame win must not leave the
      // bound timer armed to fire the settled promise again. First-wins timing
      // is unchanged; only the orphaned callback is removed.
      if (timer !== null) clearTimeout(timer);
      if (frame !== null && typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(frame);
      }
      resolve();
    };
    if (typeof globalThis.requestAnimationFrame === 'function') {
      frame = globalThis.requestAnimationFrame(() => postTaskAtBackgroundPriorityBounded(finish));
      timer = setTimeout(finish, PRESENT_HANDOFF_BOUND_MS);
    } else timer = setTimeout(finish, 0);
  });
}

let sliceBudgetMs = START_SLICE_BUDGET_MS;
let lastHandoffAt = -Infinity;

/** The native boot veil and the title cinematic each own the picture through their fade.
 * The title film mounts as the native veil starts fading, so the veil alone cannot release
 * a one-shot PMREM convolve or nebula bake. */
export function startupPictureRetired({ allowWorldLoadingVeil = false } = {}) {
  const doc = globalThis.document;
  if (!doc || typeof doc.getElementById !== 'function') return true;
  const overlay = doc.getElementById('boot-overlay');
  const stage = overlay?.dataset?.loadingStage;
  // The loading presenter reuses the boot overlay for every world transition.
  const worldLoadingVeil = allowWorldLoadingVeil && stage && !stage.startsWith('boot-');
  return (!overlay || overlay.style?.display === 'none' || worldLoadingVeil === true)
    && !titleCinematicVisible(doc);
}

/** Wait for the startup picture to retire, with a bounded wake for callers to recheck ownership. */
export function whenStartupPictureRetired({ timeoutMs = 15000, pollMs = 150, host = globalThis,
  allowWorldLoadingVeil = false } = {}) {
  const pictureRetired = () => startupPictureRetired({ allowWorldLoadingVeil });
  if (pictureRetired()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const startedAt = clockNow();
    const timer = host.setInterval(() => {
      const retired = pictureRetired();
      if (retired || clockNow() - startedAt >= timeoutMs) {
        host.clearInterval(timer);
        if (retired) { resolve(); return; }
        // A timeout retires the startup picture without the picture's own verdict: report the stage
        // that gave up waiting, then hand today's continuation. In loud mode the note's throw
        // rejects the wait instead of leaving it hanging.
        try {
          noteLoadTimerExpired('startup-picture', { retired: false }, timeoutMs);
        } catch (error) {
          reject(error);
          return;
        }
        resolve();
      }
    }, Math.max(16, pollMs));
  });
}

/** Wrap a plain task-queue yield (`fastYield`) with boot-shell pacing. While the boot overlay
 * is live: bursts of work up to the current budget continue in microtask hops, and once the
 * budget is spent the next yield waits for a compositor frame before resuming. Otherwise it is
 * the wrapped yield, unchanged. */
export function pacedBootShellYield(fastYield) {
  if (worldLoadingVeilActive()) {
    // All concurrent cooks spend one slice. Once spent, a second caller
    // must join the task handoff instead of starting another microtask
    // burst while the previous caller is still waiting for the film.
    if (worldHandoff) return worldHandoff;
    if (clockNow() - lastHandoffAt < WORLD_LOAD_SLICE_MS) return Promise.resolve();
    worldHandoff = new Promise((resolve) => {
      setTimeout(() => {
        lastHandoffAt = clockNow();
        worldHandoff = null;
        resolve();
      }, 0);
    });
    return worldHandoff;
  }
  if (!bootShellPacingActive()) {
    sliceBudgetMs = START_SLICE_BUDGET_MS;
    lastHandoffAt = clockNow();
    return fastYield();
  }
  if (clockNow() - lastHandoffAt < sliceBudgetMs) return Promise.resolve();
  const started = clockNow();
  return yieldUntilPresentHandoff().then(() => {
    const waited = clockNow() - started;
    sliceBudgetMs = waited > SLOW_HANDOFF_MS
      ? Math.min(MAX_SLICE_BUDGET_MS, sliceBudgetMs * 2)
      : Math.max(MIN_SLICE_BUDGET_MS, Math.floor(sliceBudgetMs * 0.75));
    lastHandoffAt = clockNow();
  });
}
