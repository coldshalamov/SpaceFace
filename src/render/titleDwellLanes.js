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
 * `peek()` returns the next screen id or null; `shift()` removes it; `mount(id)` / `paint(id)` call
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
        if (!paintWarmAllowed(id, mode())) { shift(); mountedId = null; }
        return;
      }
      shift();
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
