// Leave-page guard for browser Swarm runs.
//
// A stray mouse thumb "Back", a trackpad back-swipe or Alt+Left must not throw
// the pilot out of the page mid-round and lose it, and closing the tab mid-round
// should meet the browser's own leave prompt. This module is the browser build's
// owner for both decisions; the Electron shell already blocks navigation in its
// main process, so when `window.spacefaceShell` is present this guard installs
// nothing at all.
//
// The guard only ever reads the run through liveSurvivalRun(): Adventure runs
// never match, and a finished run (ended/victory phases, i.e. Run Over) is
// treated as no live run again. The 10-second grace at the start of a round
// exists so an accidental swipe in the first moments — while the round is still
// being set up — is not argued with; the run's start is stamped from
// `state.simTime` the first time the live run is seen, keyed by its retire
// token so a later round never inherits an earlier round's stamp.
//
// History trap: on install one sentinel entry is pushed. A Back landing on the
// sentinel while a run is live re-pushes it, so the pilot stays in the page;
// with no run live, Back steps past the sentinel to the browser's ordinary
// previous page, exactly as before this guard existed.

import { liveSurvivalRun } from './runState.js';

const SENTINEL_STATE = Object.freeze({ __sfLeaveGuardSentinel: 1 });
const PROMPT_AFTER_SECONDS = 10;
const OBSERVE_INTERVAL_MS = 250;

export function createLeaveGuard({ win, getState } = {}) {
  const winObj = win ?? (typeof window !== 'undefined' ? window : undefined);

  let disposed = false;
  let installed = false;
  let intervalId = null;
  let seenKey = null;
  let seenAtSimTime = null;
  let trapConsumed = false;

  const historyObj = () => {
    try { return winObj && winObj.history ? winObj.history : null; } catch { return null; }
  };

  function isShellBuild() {
    try { return !!(winObj && winObj.spacefaceShell); } catch { return false; }
  }

  function liveRunNow(state) {
    const run = liveSurvivalRun(state);
    if (!run) return null;
    // Run Over is finished business: closing or pressing Back behaves as
    // before the round ever started.
    if (run.phase === 'ended' || run.phase === 'victory') return null;
    return run;
  }

  function runKey(run) {
    if (Number.isSafeInteger(run.retireToken)) return `token:${run.retireToken}`;
    return `seed:${run.seed}:${run.kind}`;
  }

  // Note the run currently on the state (if any) and return it. Called on a
  // short timer, at run start (via the timer noticing), and inside both
  // navigation handlers, so the first-seen stamp is never later than the
  // event that needs it by more than one poll.
  function observe() {
    if (disposed || installed === false && winObj && isShellBuild()) return null;
    let state = null;
    try { state = typeof getState === 'function' ? getState() : null; } catch { state = null; }
    const run = liveRunNow(state);
    if (!run) {
      seenKey = null;
      seenAtSimTime = null;
      return null;
    }
    const key = runKey(run);
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    // A tokenless envelope (keyed by seed) can repeat across two runs, and a
    // new boot resets simTime to 0 — a backward clock under the same key is a
    // new run, never this run's elapsed grace. Restamp instead of inheriting
    // the dead run's first-seen time.
    if (key !== seenKey || seenAtSimTime == null || now < seenAtSimTime) {
      seenKey = key;
      seenAtSimTime = now;
    }
    return run;
  }

  function currentSimTime() {
    try {
      const state = typeof getState === 'function' ? getState() : null;
      return state && Number.isFinite(state.simTime) ? state.simTime : 0;
    } catch {
      return 0;
    }
  }

  function shouldPromptOnUnload() {
    const run = observe();
    if (!run || seenAtSimTime == null) return false;
    return currentSimTime() - seenAtSimTime >= PROMPT_AFTER_SECONDS;
  }

  function pushSentinel() {
    const history = historyObj();
    if (!history || typeof history.pushState !== 'function') return;
    try {
      const url = winObj.location && typeof winObj.location.href === 'string' ? winObj.location.href : '';
      history.pushState(SENTINEL_STATE, '', url);
    } catch {
      // A history that refuses (sandboxed frame) simply means no trap.
    }
  }

  function onBeforeUnload(event) {
    if (disposed) return;
    if (!shouldPromptOnUnload()) return;
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    if (event) event.returnValue = '';
  }

  function onPopState(event) {
    if (disposed) return;
    const run = observe();
    if (run) {
      trapConsumed = false;
      pushSentinel();
      return;
    }
    // No live run: Back keeps its ordinary meaning. Only step back past our
    // own sentinel, and only once per landing on it, so the browser's own
    // Back from the title still leaves the page normally.
    const landed = event && event.state;
    if (!landed || !landed.__sfLeaveGuardSentinel) return;
    if (trapConsumed) return;
    trapConsumed = true;
    const history = historyObj();
    if (history && typeof history.back === 'function') {
      try { history.back(); } catch { /* leaving is the browser's business */ }
    }
  }

  function install() {
    if (installed || disposed) return;
    if (!winObj || typeof winObj.addEventListener !== 'function') return;
    if (isShellBuild()) return;
    installed = true;
    try {
      const history = historyObj();
      if (history && typeof history.replaceState === 'function') {
        const url = winObj.location && typeof winObj.location.href === 'string' ? winObj.location.href : '';
        try { history.replaceState(SENTINEL_STATE, '', url); }
        catch { /* no trap if the current entry cannot be stamped */ }
      }
    } catch { /* history is best-effort */ }
    pushSentinel();
    try { winObj.addEventListener('beforeunload', onBeforeUnload); } catch { /* inert */ }
    try { winObj.addEventListener('popstate', onPopState); } catch { /* inert */ }
    const setIntervalFn = typeof winObj.setInterval === 'function'
      ? winObj.setInterval.bind(winObj)
      : (typeof setInterval === 'function' ? setInterval : null);
    if (setIntervalFn) {
      try { intervalId = setIntervalFn(observe, OBSERVE_INTERVAL_MS); } catch { intervalId = null; }
      // A Node test process must never be kept alive by this timer.
      try { if (intervalId && typeof intervalId.unref === 'function') intervalId.unref(); } catch { /* ignore */ }
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (intervalId != null) {
      const clearIntervalFn = winObj && typeof winObj.clearInterval === 'function'
        ? winObj.clearInterval.bind(winObj)
        : (typeof clearInterval === 'function' ? clearInterval : null);
      if (clearIntervalFn) {
        try { clearIntervalFn(intervalId); } catch { /* never break teardown */ }
      }
      intervalId = null;
    }
    if (installed && winObj && typeof winObj.removeEventListener === 'function') {
      try { winObj.removeEventListener('beforeunload', onBeforeUnload); } catch { /* never break teardown */ }
      try { winObj.removeEventListener('popstate', onPopState); } catch { /* never break teardown */ }
    }
    installed = false;
  }

  install();

  // The main beforeunload teardown asks this before destroying the runtime:
  // every beforeunload handler runs before the browser shows its prompt, so a
  // torn-down runtime would leave a cancelled prompt sitting on a dead page.
  // Re-evaluating is idempotent — observe() keeps the first-seen stamp.
  return { observe, willPromptOnUnload: shouldPromptOnUnload, dispose, stop: dispose };
}
