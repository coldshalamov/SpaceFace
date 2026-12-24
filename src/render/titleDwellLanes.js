// Lane bodies for the title dwell runner (titleDwellRunner.js). Each factory returns a plain lane
// object; the runner owns when it runs and the 4 ms ledger. Nothing here sets a timer or pages the
// main thread on its own: a lane does one bounded step per tick, or parks until the runner resumes it.
//
// Step A lanes: the canvas-texture drain, the screen prewarm (mount and paint as separate steps),
// and the global shader compile (a parked-generator driver around precompileGlobalPipelines).

/**
 * Screens a player reaches from the title doors (Play / Continue / Setup). Only these get the
 * forced-layout `paintWarm` during the title dwell; every other screen is mounted hidden and pays
 * its first layout at first open. A paintWarm is `void el.offsetHeight`, unsliceable, ~300 ms for
 * the first heavy screen, so the list is static: nothing is measured on the title to decide it.
 */
export const TITLE_PAINT_WARM_SCREENS = Object.freeze(['mainMenu', 'newGame', 'crucible', 'saveLoad', 'settings']);

/** True when `id` may run its paintWarm in `mode` (the static door-path table applies on the title only). */
export function paintWarmAllowed(id, mode) {
  if (mode !== 'menu') return true;
  return TITLE_PAINT_WARM_SCREENS.includes(id);
}

/**
 * Canvas texture drain: one PNG encode per tick, only where `allowed()` says a player cannot feel
 * it (canvasDrainAllowed: title once interactive, docked, paused; never loading or flight). The
 * encode is async, so a tick's measured cost is the toBlob start; it is never split.
 */
export function createCanvasDrainLane({ pending, drainOne, allowed }) {
  return {
    id: 'canvas-drain',
    door: null,
    priority: 90,
    persistent: true,
    hasWork: () => pending() > 0 && allowed() === true,
    step(_budgetMs, out) {
      drainOne();
      out.done = false;
    },
  };
}

/**
 * Screen prewarm: one operation per tick. A screen is mounted hidden (step 1); then, if the static
 * door-path table allows it for this mode, its forced layout runs as its own step (step 2).
 * Nothing runs while `canRun()` is false (flight, New Game form); the owner wakes the runner when
 * that changes.
 *
 * `peek()` returns the next screen id or null; `shift(id)` removes it; `mount(id)` / `paint(id)` call
 * the screen manager; `mode()` is the game mode for the paint table.
 */
export function createScreenPrewarmLane({ peek, shift, mount, paint, canRun, mode, onError }) {
  let mountedId = null;
  return {
    id: 'screen-prewarm',
    door: null,
    priority: 50,
    persistent: true,
    hasWork: () => peek() != null && canRun() === true,
    step(_budgetMs, out) {
      out.done = false;
      const id = peek();
      if (id == null) return;
      if (mountedId !== id) {
        try { mount(id); } catch (error) { if (onError) onError('mount', error); }
        mountedId = id;
        if (!paintWarmAllowed(id, mode())) { shift(id); mountedId = null; }
        return;
      }
      shift(id);
      mountedId = null;
      try { paint(id); } catch (error) { if (onError) onError('paint', error); }
    },
    reset() { mountedId = null; },
  };
}

/**
 * Global shader compile (precompileGlobalPipelines) driven as a parked generator. `run` receives
 * `{ yieldToMain }` and returns the promise of the whole async job; every `await yieldToMain()` in
 * it parks until the runner's next tick resumes it, once per tick. Work between two yields runs in
 * the microtasks after the tick returns, so the lane measures resume-to-park itself and charges it
 * to the runner as debt. `abort()` rejects a parked yield with an AbortError, which is exactly how
 * the old mode-change abort ended the job (retainWarmupOnEarlyExit keeps what already linked).
 * An unfinished compile has nothing to hand to the veil: the opening cook compiles its own exact scene.
 */
export function createParkedJobLane({ id, door = null, priority = 10, run, runner, now, shouldRun = () => true }) {
  let parked = null;      // { resolve, reject }
  let resumedAt = -1;
  let started = false;
  let finished = false;
  let aborted = false;

  const abortError = () => { const e = new Error('title dwell ended'); e.name = 'AbortError'; return e; };
  const park = () => {
    if (resumedAt >= 0) { runner.charge(Math.max(0, now() - resumedAt)); resumedAt = -1; }
    if (aborted) return Promise.reject(abortError());
    return new Promise((resolve, reject) => {
      parked = { resolve, reject };
      runner.wake();
    });
  };
  const settle = () => { finished = true; parked = null; resumedAt = -1; };

  return {
    id, door, priority,
    persistent: false,
    hasWork: () => !finished && !aborted && shouldRun() && (!started || parked !== null),
    step(_budgetMs, out) {
      out.done = false;
      if (!started) {
        started = true;
        resumedAt = now();
        let job;
        try { job = run({ yieldToMain: park }); } catch (error) { settle(); out.done = true; return; }
        Promise.resolve(job).then(() => {
          if (resumedAt >= 0) { runner.charge(Math.max(0, now() - resumedAt)); resumedAt = -1; }
          settle();
        }, () => { settle(); });
        return;
      }
      const p = parked;
      if (!p) return;
      parked = null;
      resumedAt = now();
      p.resolve();
      out.wait = true;
    },
    abort() {
      aborted = true;
      const p = parked;
      parked = null;
      if (p) p.reject(abortError());
    },
    handOver: () => [],
    reset() {
      // A later menu re-entry re-offers the warm: the module dedupes what is compiled already.
      parked = null; resumedAt = -1; started = false; finished = false; aborted = false;
    },
  };
}

/**
 * A yield gate: the lane a title warm family parks in at every internal wait. `yieldToMain()` returns
 * a promise that the runner resolves, one waiter per tick, in the lane's door order; the measured
 * time from that resume to the family's next wait is charged to the runner as debt. `gate()` holds
 * every waiter back (the stock reserve's lead over the other warms) without a timer. On abort every
 * waiter is released at once, so the family's own `active()` checks end it; it never hangs.
 */
export function createYieldGateLane({ id, door = null, priority = 0, runner, now, gate = () => true }) {
  const waiters = [];
  let resumedAt = -1;
  const release = () => { for (const resolve of waiters.splice(0)) resolve(); resumedAt = -1; };
  const lane = {
    id, door, priority, persistent: false,
    hasWork: () => waiters.length > 0 && gate() === true,
    step(_budgetMs, out) {
      out.done = false;
      const resolve = waiters.shift();
      if (!resolve) return;
      resumedAt = now();
      resolve();
      out.wait = true;
    },
    abort: release,
    handOver: () => [],
    reset: release,
  };
  const yieldToMain = () => {
    if (resumedAt >= 0) { runner.charge(Math.max(0, now() - resumedAt)); resumedAt = -1; }
    return new Promise((resolve) => { waiters.push(resolve); runner.wake(); });
  };
  return { lane, yieldToMain, size: () => waiters.length };
}

/**
 * The dwell's task intake: every self-scheduling title-time warmer (the shared background
 * dispatcher in compilePresentSlice.js, star prep, the floor-mark bake slicer, the type governor's
 * hidden backlog) hands its next slice here instead of posting a task or arming an idle callback.
 * The lane runs the queued slices inside the runner's 4 ms tick, FIFO, each told how much of the
 * tick is left through a deadline object (the same shape an idle callback gets). Only slices
 * queued when the tick began run in it, so a callback that re-arms itself waits for the next tick.
 *
 * `intake(callback, repost)` returns true when it took the callback (a dwell is running and the
 * page is visible); false means "post it the way you always did". On abort, starvation or reset,
 * every queued callback is handed back through its own `repost`, never dropped.
 */
export function createTaskIntakeLane({ runner, now, id = 'dwell-tasks', priority = 0 }) {
  const queue = [];
  let end = 0;
  const deadline = { didTimeout: false, timeRemaining: () => Math.max(0, end - now()) };
  const drain = () => {
    const items = queue.splice(0, queue.length);
    for (const entry of items) {
      try { entry.repost(); } catch (error) { if (typeof console !== 'undefined') console.warn('[title-dwell] repost failed', error); }
    }
  };
  const lane = {
    id, door: null, priority, persistent: false,
    hasWork: () => queue.length > 0,
    step(budgetMs, out) {
      out.done = false;
      end = now() + budgetMs;
      const count = queue.length;
      for (let i = 0; i < count && queue.length; i++) {
        const entry = queue.shift();
        try { entry.callback(deadline); } catch (error) {
          if (typeof console !== 'undefined') console.warn('[title-dwell] queued task failed', error);
        }
        if (now() >= end) break;
      }
    },
    abort: drain,
    handOver: () => [],
    reset: drain,
  };
  const intake = (callback, repost) => {
    if (typeof callback !== 'function' || typeof repost !== 'function') return false;
    if (!runner.isStarted() || runner.isAborted() || runner.isHidden()) return false;
    queue.push({ callback, repost });
    runner.wake();
    return true;
  };
  return { lane, intake, size: () => queue.length };
}
